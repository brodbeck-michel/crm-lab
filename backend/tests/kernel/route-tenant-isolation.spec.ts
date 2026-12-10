/**
 * VARREDURA DE ISOLAMENTO — todas as rotas de dado de laboratorio, dois tenants
 * reais, um app so. Bloqueante de release (docs/guides/TESTING.md).
 *
 * `tests/kernel/tenant-isolation.spec.ts` prova a camada 3 (RLS no banco).
 * ESTA suite prova a camada de cima: o que a API HTTP realmente devolve quando
 * um usuario do tenant A aponta para um id do tenant B, rota por rota.
 *
 * Tres invariantes, e nenhum deles admite excecao:
 *
 *   1. Recurso de outro tenant -> 404 `NOT_FOUND`. Nunca 403, nunca 200 com
 *      dado, nunca 500 (CLAUDE.md §8 / API_ERRORS.md).
 *   2. Listagem/relatorio nunca cruza tenant — nem por id na query string.
 *   3. `platform_operator` nao tem caminho para NENHUMA rota de laboratorio
 *      (PAGES.md §11 — requisito, nao configuracao).
 *
 * A lista `LAB_ROUTES` e a fonte unica: rota nova entra ali e passa a ser
 * varrida pelos tres invariantes de uma vez.
 */
import { whatsappTemplateModule } from '../../src/controllers/whatsapp-template.routes.js';
import { captureDeviceModule } from '../../src/controllers/capture-device.routes.js';
import { scanModule } from '../../src/controllers/scan.routes.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { saoPauloToday } from '@crm-lab/shared';
import type {
  ApiErrorBody,
  Channel,
  FunnelReport,
  ListAuditResponse,
  ListChannelsResponse,
  ListConversationsResponse,
  ListExamsResponse,
  ChannelSettingsResponse,
  ListPatientsResponse,
  ListProposalsResponse,
  ListUsersResponse,
  OperationOverviewResponse,
  PipelineSnapshot,
  ProposalReminderReport,
  ResponseTimeReport,
  TeamReport,
} from '@crm-lab/shared';
import { analyticsModule } from '../../src/controllers/analytics.routes.js';
import { auditModule } from '../../src/controllers/audit.routes.js';
import { makeChannelSettingsModule } from '../../src/controllers/channel-settings.routes.js';
import { conversationModule } from '../../src/controllers/conversation.routes.js';
import { doctorModule } from '../../src/controllers/doctor.routes.js';
import { examModule } from '../../src/controllers/exam.routes.js';
import { visitModule } from '../../src/controllers/visit.routes.js';
import { visitPurposeModule } from '../../src/controllers/visit-purpose.routes.js';
import { visitationReportModule } from '../../src/controllers/visitation-report.routes.js';
import { funnelRulesModule } from '../../src/controllers/funnel-rules.routes.js';
import { insuranceModule } from '../../src/controllers/insurance.routes.js';
import { internalChatModule } from '../../src/controllers/internal-chat.routes.js';
import { mediaModule } from '../../src/controllers/media.routes.js';
import { operationModule } from '../../src/controllers/operation.routes.js';
import { patientModule } from '../../src/controllers/patient.routes.js';
import { proposalModule } from '../../src/controllers/proposal.routes.js';
import { quickReplyModule } from '../../src/controllers/quick-reply.routes.js';
import { themeModule } from '../../src/controllers/theme.routes.js';
import { userModule } from '../../src/controllers/user.routes.js';
import type { DbClient } from '../../src/db/types.js';
import type { EvolutionClient } from '../../src/lib/evolution-client.js';
import {
  createConversation,
  createExam,
  createProposal,
  createTenant,
  createUser,
  visitPurposeId,
  type ConversationRecord,
  type ExamRecord,
  type ProposalRecord,
  type TenantRecord,
  type UserRecord,
} from '../helpers/factories.js';
import {
  createPatient,
  linkConversation,
  type PatientRecord,
} from '../patients/helpers.js';
import { MemoryCache } from '../../src/lib/cache.js';
import { writeMediaFile, writeScanFile } from '../../src/lib/media-storage.js';
import { FakeWsHub } from '../helpers/fake-ws.js';
import { createTestApp, type AuthenticatableUser, type TestApp } from '../helpers/test-app.js';
import { getTestDb, resetDatabase } from '../helpers/test-db.js';

/**
 * Gateway Evolution de mentira (Onda 7, Bloco B) — so o suficiente para as 4
 * rotas de `/settings/channels/whatsapp/*` responderem 200/204 sem rede real.
 * Inline de proposito (pre-flight da Onda 7): a extracao para um helper
 * compartilhado fica para a Task 11 (E2E), que ja usa um gateway fake maior.
 */
function fakeEvolutionClient(): EvolutionClient {
  return {
    async createInstance(instanceName: string) {
      return { instanceName, apikey: `apikey-${instanceName}` };
    },
    async getQr() {
      return { qrcode: 'data:image/png;base64,QR', status: 'pairing' };
    },
    async getStatus() {
      return { status: 'disconnected', phoneNumber: null };
    },
    async logout() {
      return undefined;
    },
    async sendText() {
      return { externalId: 'evo-sonda' };
    },
    async sendMedia() {
      return { externalId: 'evo-sonda-media' };
    },
    async setWebhook() {
      return undefined;
    },
    async sendReaction() {
      return undefined;
    },
    async sendPresence() {
      return undefined;
    },
    async updateMessage() {
      return undefined;
    },
    async deleteMessageForEveryone() {
      return undefined;
    },
  };
}

/** Todos os modulos que servem dado de laboratorio, montados de uma vez. */
const LAB_MODULES = [
  analyticsModule,
  auditModule,
  makeChannelSettingsModule({ evolutionClient: fakeEvolutionClient() }),
  conversationModule,
  whatsappTemplateModule, // CRMLAB-136
  doctorModule,
  visitModule,
  visitPurposeModule, // CRMLAB-190
  visitationReportModule, // CRMLAB-193
  examModule,
  funnelRulesModule,
  insuranceModule,
  internalChatModule,
  mediaModule,
  operationModule,
  patientModule,
  proposalModule,
  quickReplyModule,
  themeModule,
  userModule,
  // CRMLAB-184 (D-327). `captureModule` (`/capture/*`) fica de fora: e PUBLICO
  // (cookie do dispositivo, sem Bearer) — o isolamento dele esta em
  // `tests/scans/capture-devices.spec.ts` e `tests/scans/scans.spec.ts`.
  captureDeviceModule,
  scanModule,
];

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
type Actor = 'admin' | 'manager' | 'attendant';

/** Um laboratorio completo: tudo que uma rota de laboratorio consegue endereçar. */
interface Lab {
  tenant: TenantRecord;
  admin: UserRecord;
  manager: UserRecord;
  attendant: UserRecord;
  conversation: ConversationRecord;
  /** Cadastro do paciente (D-059), ligado a `conversation`. */
  patient: PatientRecord;
  exam: ExamRecord;
  /** Proposta GANHA (terminal) — e a que carrega a receita nos relatorios. */
  proposal: ProposalRecord;
  /**
   * Proposta ABERTA e ja aprovada. Existe para que a varredura "id proprio
   * devolve o status de SUCESSO" tenha um alvo em que mudar de estagio e
   * mexer no desconto sao operacoes legitimas — na proposta terminal acima,
   * as duas devolvem `409 PROPOSAL_ALREADY_CLOSED`, que nao e sucesso.
   */
  openProposal: ProposalRecord;
  /** Proposta aberta AGUARDANDO alcada — alvo legitimo de approve/reject. */
  pendingProposal: ProposalRecord;
  /** Cartao do Bitlab em "Novo orcamento", sem conversa (CRMLAB-58) — alvo de `/send`. */
  bitlabCard: { id: string };
  /** Cartao do Bitlab ja enviado, ligado a `conversation` — alvo de `/resend` e `/conversation`. */
  sentBitlabCard: { id: string };
  /** `#geral` — criado sob demanda pelo InternalChatService no primeiro GET. */
  channel: Channel;
  /** Convenio do laboratorio (Onda 7 — D-081/D-082). */
  insurance: { id: string; name: string };
  /** Resposta rapida do laboratorio (Onda 8 §3). */
  quickReply: { id: string; content: string };
  /** Medico solicitante (CRMLAB-86, D-255). */
  doctor: { id: string };
  /** Visita agendada ao medico (CRMLAB-87, D-256). */
  visit: { id: string };
  /** Finalidade "Visita" do laboratorio (semente da 073 — CRMLAB-190, D-330). */
  visitPurpose: { id: string };
  /** Visita com check-in feito — alvo legitimo do check-out (CRMLAB-88, D-258). */
  checkedInVisit: { id: string };
  /** Anexo (PDF) de `visit`, com o arquivo no disco (CRMLAB-88). */
  visitAttachment: { id: string };
  /** Registro manual (ligacao) na linha do tempo de `doctor` (CRMLAB-89, D-261). */
  doctorInteraction: { id: string };
  /** Comentario do gestor em `visit` na linha do tempo de `doctor` (CRMLAB-192, D-332). */
  doctorComment: { id: string };
  /** Especialidade da lista do laboratorio (CRMLAB-188, D-328). */
  doctorSpecialty: { id: string };
  /** Mídia de mensagem (Onda 8 §4). */
  media: { id: string };
  /** Mensagem do paciente na `conversation` — alvo de reação (CRMLAB-66). */
  message: { id: string };
  /** Anexo (PDF) de uma mensagem em `channel`, com o arquivo no disco (CRMLAB-101). */
  internalAttachment: { id: string };
  /** Mensagem interna da atendente que carrega `internalAttachment` (CRMLAB-117). */
  internalMessage: { id: string };
  /** Dispositivo de captura (CRMLAB-184, D-327). */
  captureDevice: { id: string };
  /** Foto na fila Digitalizacoes, com o arquivo no disco (CRMLAB-184). */
  scan: { id: string };
}

interface LabRoute {
  /** Nome legivel — vira o titulo do caso de teste. */
  readonly name: string;
  readonly method: Method;
  /** Caminho completo, montado com os ids do laboratorio informado. */
  readonly path: (lab: Lab) => string;
  readonly body?: (lab: Lab) => Record<string, unknown>;
  /** Papel do tenant A que faz a chamada. */
  readonly actor: Actor;
  /**
   * `true` quando o caminho carrega um id de recurso: so essas rotas entram na
   * varredura "id do outro tenant -> 404".
   */
  readonly addressable: boolean;
  /**
   * Status que a rota devolve quando o id e do PROPRIO tenant — o controle
   * positivo do 404.
   *
   * Antes daqui a asserção era `not.toMatchObject({ status: 404 })`, e por isso
   * um `500` passava: qualquer explosao interna satisfaz "nao e 404" e o
   * isolamento parecia provado (defeito D4 da Onda 5). Agora cada rota declara
   * o SEU status de sucesso, e ele e conferido exatamente.
   *
   * So faz sentido em rota enderecavel; as demais ja sao exercitadas com 200
   * na varredura de listagens.
   */
  readonly ownStatus?: number;
  /** Preparo do laboratorio antes do controle positivo (ex.: canal em `cloud_api`). */
  readonly before?: (lab: Lab) => Promise<void>;
}

/**
 * INVENTARIO DE ROTAS DE LABORATORIO.
 *
 * Confere com `src/http/modules.ts` menos `authModule` (publico),
 * `webhookModule` (publico, autenticado por HMAC) e `platformModule` (console
 * da plataforma, que e o oposto disto).
 */
const LAB_ROUTES: readonly LabRoute[] = [
  // --- conversas ---
  { name: 'GET /conversations', method: 'get', path: () => '/api/v1/conversations', actor: 'attendant', addressable: false },
  {
    name: 'POST /conversations',
    method: 'post',
    path: () => '/api/v1/conversations',
    body: () => ({
      patientPhone: '+5548988887777',
      patientName: 'Paciente do balcao',
      channel: 'direct',
    }),
    actor: 'attendant',
    addressable: false,
  },
  {
    name: 'POST /conversations/whatsapp',
    method: 'post',
    path: () => '/api/v1/conversations/whatsapp',
    body: () => ({ phone: '(48) 98888-6666', content: 'sonda de isolamento' }),
    actor: 'attendant',
    addressable: false,
  },
  // CRMLAB-70 (D-236): acha por telefone — o isolamento por tenant tem teste proprio em
  // `tests/conversations/open-whatsapp.spec.ts` (numero de outro laboratorio -> 404).
  {
    name: 'POST /conversations/whatsapp/open',
    method: 'post',
    path: () => '/api/v1/conversations/whatsapp/open',
    body: () => ({ phone: '(48) 98888-6666' }),
    actor: 'attendant',
    addressable: false,
  },
  { name: 'GET /conversations/assignees', method: 'get', path: () => '/api/v1/conversations/assignees', actor: 'attendant', addressable: false },
  { name: 'GET /conversations/unread-count', method: 'get', path: () => '/api/v1/conversations/unread-count', actor: 'attendant', addressable: false },
  // CRMLAB-68 (D-228): o `q` vai no caminho — sem ele a rota responde 400, nao 404.
  { name: 'GET /conversations/search/messages', method: 'get', path: () => '/api/v1/conversations/search/messages?q=sonda', actor: 'attendant', addressable: false },
  { name: 'GET /conversations/:id/messages', method: 'get', path: (l) => `/api/v1/conversations/${l.conversation.id}/messages?q=sonda`, actor: 'attendant', addressable: true, ownStatus: 200 },
  { name: 'GET /conversations/:id', method: 'get', path: (l) => `/api/v1/conversations/${l.conversation.id}`, actor: 'attendant', addressable: true, ownStatus: 200 },
  { name: 'POST /conversations/:id/pin', method: 'post', path: (l) => `/api/v1/conversations/${l.conversation.id}/pin`, actor: 'attendant', addressable: true, ownStatus: 204 },
  { name: 'DELETE /conversations/:id/pin', method: 'delete', path: (l) => `/api/v1/conversations/${l.conversation.id}/pin`, actor: 'attendant', addressable: true, ownStatus: 204 },
  // CRMLAB-93 (D-263): a dona chama a gestora; remover quem nao participa e no-op (204).
  {
    name: 'POST /conversations/:id/participants',
    method: 'post',
    path: (l) => `/api/v1/conversations/${l.conversation.id}/participants`,
    body: (l) => ({ userId: l.manager.id }),
    actor: 'attendant',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'DELETE /conversations/:id/participants/:userId',
    method: 'delete',
    path: (l) => `/api/v1/conversations/${l.conversation.id}/participants/${l.manager.id}`,
    actor: 'attendant',
    addressable: true,
    ownStatus: 204,
  },
  {
    name: 'PATCH /conversations/:id',
    method: 'patch',
    path: (l) => `/api/v1/conversations/${l.conversation.id}`,
    body: () => ({ status: 'closed' }),
    actor: 'admin',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'POST /conversations/:id/messages',
    method: 'post',
    path: (l) => `/api/v1/conversations/${l.conversation.id}/messages`,
    body: () => ({ content: 'sonda de isolamento' }),
    actor: 'attendant',
    addressable: true,
    ownStatus: 201,
  },
  {
    name: 'PUT /conversations/:id/messages/:messageId/reaction',
    method: 'put',
    path: (l) => `/api/v1/conversations/${l.conversation.id}/messages/${l.message.id}/reaction`,
    body: () => ({ emoji: '👍' }),
    actor: 'attendant',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'DELETE /conversations/:id/messages/:messageId/reaction',
    method: 'delete',
    path: (l) => `/api/v1/conversations/${l.conversation.id}/messages/${l.message.id}/reaction`,
    actor: 'attendant',
    addressable: true,
    ownStatus: 204,
  },
  {
    // D-280: a sonda e mensagem do paciente — do proprio tenant, `FORBIDDEN` (so a autora edita).
    name: 'PATCH /conversations/:id/messages/:messageId',
    method: 'patch',
    path: (l) => `/api/v1/conversations/${l.conversation.id}/messages/${l.message.id}`,
    body: () => ({ content: 'sonda de isolamento' }),
    actor: 'attendant',
    addressable: true,
    ownStatus: 403,
  },
  {
    // D-280: idem — so a autora apaga para todos.
    name: 'DELETE /conversations/:id/messages/:messageId',
    method: 'delete',
    path: (l) => `/api/v1/conversations/${l.conversation.id}/messages/${l.message.id}`,
    actor: 'attendant',
    addressable: true,
    ownStatus: 403,
  },
  {
    // D-227: a sonda e mensagem do paciente — do proprio tenant, `CONFLICT` (nao e do atendimento).
    name: 'POST /conversations/:id/messages/:messageId/retry',
    method: 'post',
    path: (l) => `/api/v1/conversations/${l.conversation.id}/messages/${l.message.id}/retry`,
    actor: 'attendant',
    addressable: true,
    ownStatus: 409,
  },
  {
    name: 'POST /conversations/:id/presence',
    method: 'post',
    path: (l) => `/api/v1/conversations/${l.conversation.id}/presence`,
    body: () => ({ presence: 'paused' }),
    actor: 'attendant',
    addressable: true,
    ownStatus: 204,
  },
  { name: 'POST /conversations/:id/read', method: 'post', path: (l) => `/api/v1/conversations/${l.conversation.id}/read`, actor: 'attendant', addressable: true, ownStatus: 204 },
  { name: 'POST /conversations/:id/unread', method: 'post', path: (l) => `/api/v1/conversations/${l.conversation.id}/unread`, actor: 'attendant', addressable: true, ownStatus: 204 },
  {
    name: 'POST /conversations/:id/attachments',
    method: 'post',
    path: (l) => `/api/v1/conversations/${l.conversation.id}/attachments`,
    body: () => ({ fileName: 'sonda.txt', mimeType: 'text/plain', contentBase64: 'eA==' }),
    actor: 'attendant',
    addressable: true,
    ownStatus: 201,
  },

  // --- propostas ---
  { name: 'GET /proposals', method: 'get', path: () => '/api/v1/proposals', actor: 'admin', addressable: false },
  { name: 'GET /proposals/:id', method: 'get', path: (l) => `/api/v1/proposals/${l.proposal.id}`, actor: 'admin', addressable: true, ownStatus: 200 },
  {
    name: 'POST /proposals',
    method: 'post',
    path: () => '/api/v1/proposals',
    body: (l) => ({ conversationId: l.conversation.id, items: [{ examId: l.exam.id, quantity: 1 }] }),
    actor: 'attendant',
    addressable: false,
  },
  {
    // Alvo aberto e ja aprovado: `novo_contato -> orcamento_enviado` e uma
    // transicao legitima, entao o sucesso e 200 de verdade. Na proposta
    // GANHA (terminal) esta rota devolve 409 PROPOSAL_ALREADY_CLOSED, que
    // passaria no antigo `not.toMatchObject({ status: 404 })` sem provar nada.
    name: 'PATCH /proposals/:id/status',
    method: 'patch',
    path: (l) => `/api/v1/proposals/${l.openProposal.id}/status`,
    body: () => ({ status: 'orcamento_enviado' }),
    actor: 'admin',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'PATCH /proposals/:id/discount',
    method: 'patch',
    path: (l) => `/api/v1/proposals/${l.openProposal.id}/discount`,
    body: () => ({ discountPercent: 5 }),
    actor: 'admin',
    addressable: true,
    ownStatus: 200,
  },
  {
    // CRMLAB-12/D-132 — so aceita em novo_contato/orcamento_enviado, dai o
    // alvo ser `openProposal` (mesma razao do `/discount` acima).
    name: 'PATCH /proposals/:id/items',
    method: 'patch',
    path: (l) => `/api/v1/proposals/${l.openProposal.id}/items`,
    body: (l) => ({ items: [{ examId: l.exam.id, quantity: 1 }] }),
    actor: 'admin',
    addressable: true,
    ownStatus: 200,
  },
  {
    // CRMLAB-52/D-119 — numero de orcamento que nao existe no LIS: grava o
    // vinculo e nao concilia nada, entao o 200 nao muda o estagio da sonda.
    name: 'PATCH /proposals/:id/lis-reference',
    method: 'patch',
    path: (l) => `/api/v1/proposals/${l.openProposal.id}/lis-reference`,
    body: () => ({ lisBudgetNumber: '999999' }),
    actor: 'admin',
    addressable: true,
    ownStatus: 200,
  },
  {
    // CRMLAB-58/D-200 — o envio sai pelo driver mock do canal (sem URL de API).
    name: 'POST /proposals/:id/send',
    method: 'post',
    path: (l) => `/api/v1/proposals/${l.bitlabCard.id}/send`,
    body: (l) => ({ conversationId: l.conversation.id, message: 'sonda de isolamento' }),
    actor: 'admin',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'POST /proposals/:id/resend',
    method: 'post',
    path: (l) => `/api/v1/proposals/${l.sentBitlabCard.id}/resend`,
    body: () => ({ message: 'sonda de isolamento' }),
    actor: 'admin',
    addressable: true,
    ownStatus: 201,
  },
  {
    // CRMLAB-213/D-345 — modelo da busca ativa pelo driver mock, com o canal em `cloud_api`.
    name: 'POST /proposals/:id/active-search-message',
    method: 'post',
    path: (l) => `/api/v1/proposals/${l.openProposal.id}/active-search-message`,
    body: () => ({}),
    actor: 'admin',
    addressable: true,
    ownStatus: 201,
    before: async (l) => {
      await db.withoutTenant((tx) =>
        tx.query(
          `INSERT INTO tenant_channels (tenant_id, channel, is_active, connection_mode, cloud_api_since)
           VALUES ($1, 'whatsapp', TRUE, 'cloud_api', NOW() - interval '30 days')
           ON CONFLICT (tenant_id, channel) DO UPDATE
             SET connection_mode = 'cloud_api', is_active = TRUE`,
          [l.tenant.id],
        ),
      );
    },
  },
  {
    // A mesma conversa ja vinculada: 200 sem gravar.
    name: 'PATCH /proposals/:id/conversation',
    method: 'patch',
    path: (l) => `/api/v1/proposals/${l.sentBitlabCard.id}/conversation`,
    body: (l) => ({ conversationId: l.conversation.id }),
    actor: 'admin',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'PATCH /proposals/:id/responsible',
    method: 'patch',
    path: (l) => `/api/v1/proposals/${l.openProposal.id}/responsible`,
    body: (l) => ({ userId: l.attendant.id }),
    actor: 'admin',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'PUT /proposals/:id/reminder',
    method: 'put',
    path: (l) => `/api/v1/proposals/${l.openProposal.id}/reminder`,
    body: () => ({ dueDate: saoPauloToday(new Date()), note: 'sonda' }),
    actor: 'admin',
    addressable: true,
    ownStatus: 200,
  },
  {
    // Sem lembrete aberto no proprio tenant: `CONFLICT no_open_reminder` (D-272).
    name: 'POST /proposals/:id/reminder/resolve',
    method: 'post',
    path: (l) => `/api/v1/proposals/${l.openProposal.id}/reminder/resolve`,
    body: () => ({ outcome: 'won' }),
    actor: 'admin',
    addressable: true,
    ownStatus: 409,
  },
  {
    // Aprovar/rejeitar exige `approvalStatus: 'pending'` e um decisor que nao
    // seja o autor (D-046) — dai o alvo ser a proposta pendente e o ator, o gestor.
    name: 'PATCH /proposals/:id/approve',
    method: 'patch',
    path: (l) => `/api/v1/proposals/${l.pendingProposal.id}/approve`,
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'PATCH /proposals/:id/reject',
    method: 'patch',
    path: (l) => `/api/v1/proposals/${l.pendingProposal.id}/reject`,
    body: () => ({ reason: 'sonda de isolamento' }),
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },

  // --- catalogo ---
  { name: 'GET /exams', method: 'get', path: () => '/api/v1/exams', actor: 'attendant', addressable: false },
  {
    name: 'POST /exams',
    method: 'post',
    path: () => '/api/v1/exams',
    body: () => ({ name: 'Exame sonda', code: 'SONDA1', pricePrivate: 10, priceInsurance: 5 }),
    actor: 'manager',
    addressable: false,
  },
  {
    name: 'PATCH /exams/:id',
    method: 'patch',
    path: (l) => `/api/v1/exams/${l.exam.id}`,
    // Desativacao e PATCH { isActive: false } — nao existe DELETE /exams/:id.
    body: () => ({ isActive: false }),
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'GET /exams/:id/prices',
    method: 'get',
    path: (l) => `/api/v1/exams/${l.exam.id}/prices`,
    actor: 'attendant',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'PUT /exams/:id/prices',
    method: 'put',
    path: (l) => `/api/v1/exams/${l.exam.id}/prices`,
    body: (l) => ({ prices: [{ insuranceId: l.insurance.id, price: 10 }] }),
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },

  // CRMLAB-23 — importacao por CSV (admin). Sem `:id`: o isolamento e o do
  // `db.withTenant` (codigo igual em outro tenant e outro exame), provado em
  // tests/catalog/exam-import.spec.ts.
  {
    name: 'POST /exams/import/preview',
    method: 'post',
    path: () => '/api/v1/exams/import/preview',
    body: () => ({
      fileName: 'sonda.csv',
      contentBase64: Buffer.from('nome;codigo;preco_convenio;preco_particular\nSonda;SONDA2;1;2\n').toString('base64'),
    }),
    actor: 'admin',
    addressable: false,
  },
  {
    name: 'POST /exams/import',
    method: 'post',
    path: () => '/api/v1/exams/import',
    body: () => ({
      fileName: 'sonda.csv',
      contentBase64: Buffer.from('nome;codigo;preco_convenio;preco_particular\nSonda;SONDA3;1;2\n').toString('base64'),
    }),
    actor: 'admin',
    addressable: false,
  },

  // --- convenios (Onda 7 — D-081/D-082) ---
  { name: 'GET /insurances', method: 'get', path: () => '/api/v1/insurances', actor: 'attendant', addressable: false },
  {
    name: 'POST /insurances',
    method: 'post',
    path: () => '/api/v1/insurances',
    body: () => ({ name: 'Convênio sonda', type: 'seguradora' }),
    actor: 'manager',
    addressable: false,
  },
  {
    name: 'PATCH /insurances/:id',
    method: 'patch',
    path: (l) => `/api/v1/insurances/${l.insurance.id}`,
    body: () => ({ isActive: false }),
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },

  // --- medicos solicitantes (CRMLAB-86, D-255): representante/gestor/admin (D-329) ---
  // Carteiras e transferencia (CRMLAB-189, D-329): gestor/admin. A transferencia
  // carrega os ids no corpo (nao no caminho); o 404 de medico alheio e de doctors.spec.
  // Busca do formulario de proposta (D-329 item 12): todo papel, sem carteira.
  { name: 'GET /doctors/lookup', method: 'get', path: () => '/api/v1/doctors/lookup?search=sonda', actor: 'attendant', addressable: false },
  { name: 'GET /doctors/portfolios', method: 'get', path: () => '/api/v1/doctors/portfolios', actor: 'manager', addressable: false },
  {
    name: 'POST /doctors/transfer',
    method: 'post',
    path: () => '/api/v1/doctors/transfer',
    body: (l) => ({ doctorIds: [l.doctor.id], toUserId: l.admin.id }),
    actor: 'manager',
    addressable: false,
  },
  { name: 'GET /doctors', method: 'get', path: () => '/api/v1/doctors', actor: 'manager', addressable: false },
  {
    name: 'POST /doctors',
    method: 'post',
    path: () => '/api/v1/doctors',
    body: (l) => ({ name: 'Dr. Sonda', crm: '99999', crmUf: 'SC', responsibleId: l.manager.id }),
    actor: 'manager',
    addressable: false,
  },
  {
    name: 'GET /doctors/:id',
    method: 'get',
    path: (l) => `/api/v1/doctors/${l.doctor.id}`,
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'PATCH /doctors/:id',
    method: 'patch',
    path: (l) => `/api/v1/doctors/${l.doctor.id}`,
    body: () => ({ clinic: 'Sonda' }),
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'POST /doctors/:id/inactivate',
    method: 'post',
    path: (l) => `/api/v1/doctors/${l.doctor.id}/inactivate`,
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'POST /doctors/:id/reactivate',
    method: 'post',
    path: (l) => `/api/v1/doctors/${l.doctor.id}/reactivate`,
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  // --- linha do tempo do medico (CRMLAB-89, D-261): representante/gestor/admin (D-329) ---
  {
    name: 'GET /doctors/:id/timeline',
    method: 'get',
    path: (l) => `/api/v1/doctors/${l.doctor.id}/timeline`,
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  // CRMLAB-198 (D-336): faturamento do medico no LIS, mesmo escopo da ficha.
  {
    name: 'GET /doctors/:id/revenue',
    method: 'get',
    path: (l) => `/api/v1/doctors/${l.doctor.id}/revenue`,
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'POST /doctors/:id/interactions',
    method: 'post',
    path: (l) => `/api/v1/doctors/${l.doctor.id}/interactions`,
    body: () => ({ type: 'ligacao', occurredAt: '2026-10-01T12:00:00.000Z', description: 'Sonda de isolamento' }),
    actor: 'manager',
    addressable: true,
    ownStatus: 201,
  },
  {
    name: 'PATCH /doctors/:id/interactions/:interactionId',
    method: 'patch',
    path: (l) => `/api/v1/doctors/${l.doctor.id}/interactions/${l.doctorInteraction.id}`,
    body: () => ({ description: 'Sonda de isolamento' }),
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'DELETE /doctors/:id/interactions/:interactionId',
    method: 'delete',
    path: (l) => `/api/v1/doctors/${l.doctor.id}/interactions/${l.doctorInteraction.id}`,
    actor: 'manager',
    addressable: true,
    ownStatus: 204,
  },
  // --- feed do medico (CRMLAB-192, D-332): comentarios; a sonda e do gestor (autor) ---
  {
    name: 'POST /doctors/:id/comments',
    method: 'post',
    path: (l) => `/api/v1/doctors/${l.doctor.id}/comments`,
    body: (l) => ({ itemKind: 'visit', itemId: l.visit.id, body: 'Sonda de isolamento' }),
    actor: 'manager',
    addressable: true,
    ownStatus: 201,
  },
  {
    name: 'PATCH /doctors/:id/comments/:commentId',
    method: 'patch',
    path: (l) => `/api/v1/doctors/${l.doctor.id}/comments/${l.doctorComment.id}`,
    body: () => ({ body: 'Sonda de isolamento' }),
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'DELETE /doctors/:id/comments/:commentId',
    method: 'delete',
    path: (l) => `/api/v1/doctors/${l.doctor.id}/comments/${l.doctorComment.id}`,
    actor: 'manager',
    addressable: true,
    ownStatus: 204,
  },
  // --- cadastro ampliado (CRMLAB-188, D-328): lista de especialidades e curva ABC ---
  {
    name: 'GET /doctors/specialties',
    method: 'get',
    path: () => '/api/v1/doctors/specialties',
    actor: 'manager',
    addressable: false,
  },
  {
    name: 'POST /doctors/specialties',
    method: 'post',
    path: () => '/api/v1/doctors/specialties',
    body: () => ({ name: 'Sonda de isolamento' }),
    actor: 'manager',
    addressable: false,
  },
  {
    name: 'PATCH /doctors/specialties/:id',
    method: 'patch',
    path: (l) => `/api/v1/doctors/specialties/${l.doctorSpecialty.id}`,
    body: () => ({ isActive: false }),
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'POST /doctors/abc/recalculate',
    method: 'post',
    path: () => '/api/v1/doctors/abc/recalculate',
    actor: 'manager',
    addressable: false,
  },

  // --- agenda de visitas (CRMLAB-87, D-256): representante/gestor/admin (D-329) ---
  {
    name: 'GET /visits',
    method: 'get',
    path: () => '/api/v1/visits?from=2026-10-01T00:00:00.000Z&to=2026-11-01T00:00:00.000Z',
    actor: 'manager',
    addressable: false,
  },
  {
    name: 'POST /visits',
    method: 'post',
    path: () => '/api/v1/visits',
    body: (l) => ({
      doctorId: l.doctor.id,
      responsibleId: l.manager.id,
      scheduledAt: '2026-10-06T13:00:00.000Z',
      type: 'presencial',
      purposeId: l.visitPurpose.id,
    }),
    actor: 'manager',
    addressable: false,
  },
  {
    name: 'GET /visits/:id',
    method: 'get',
    path: (l) => `/api/v1/visits/${l.visit.id}`,
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'PATCH /visits/:id',
    method: 'patch',
    path: (l) => `/api/v1/visits/${l.visit.id}`,
    body: () => ({ agenda: 'Sonda' }),
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'POST /visits/:id/reschedule',
    method: 'post',
    path: (l) => `/api/v1/visits/${l.visit.id}/reschedule`,
    body: () => ({ scheduledAt: '2026-10-07T13:00:00.000Z' }),
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'POST /visits/:id/cancel',
    method: 'post',
    path: (l) => `/api/v1/visits/${l.visit.id}/cancel`,
    body: () => ({ reason: 'Sonda' }),
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'POST /visits/:id/not-received',
    method: 'post',
    path: (l) => `/api/v1/visits/${l.visit.id}/not-received`,
    body: () => ({ reason: 'Sonda' }),
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },

  // --- relatório de visitação (CRMLAB-193, D-333): representante/gestor/admin ---
  {
    name: 'GET /visitation-reports/summary',
    method: 'get',
    path: () => '/api/v1/visitation-reports/summary?from=2026-10-01&to=2026-10-31',
    actor: 'manager',
    addressable: false,
  },
  {
    name: 'GET /visitation-reports/stale-doctors',
    method: 'get',
    path: () => '/api/v1/visitation-reports/stale-doctors',
    actor: 'manager',
    addressable: false,
  },
  // --- finalidades da visita (CRMLAB-190, D-330): todos leem, gestor+ escreve ---
  {
    name: 'GET /settings/visit-purposes',
    method: 'get',
    path: () => '/api/v1/settings/visit-purposes',
    actor: 'attendant',
    addressable: false,
  },
  {
    name: 'POST /settings/visit-purposes',
    method: 'post',
    path: () => '/api/v1/settings/visit-purposes',
    body: () => ({ name: `Sonda ${Math.random().toString(36).slice(2, 8)}`, color: 'rosa' }),
    actor: 'manager',
    addressable: false,
  },
  {
    name: 'PATCH /settings/visit-purposes/:id',
    method: 'patch',
    path: (l) => `/api/v1/settings/visit-purposes/${l.visitPurpose.id}`,
    body: () => ({ sortOrder: 7 }),
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },

  // --- registro da visita (CRMLAB-88, D-258): representante/gestor/admin (D-329) ---
  {
    name: 'POST /visits/:id/check-in',
    method: 'post',
    path: (l) => `/api/v1/visits/${l.visit.id}/check-in`,
    body: () => ({}),
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'POST /visits/:id/check-out',
    method: 'post',
    path: (l) => `/api/v1/visits/${l.checkedInVisit.id}/check-out`,
    body: () => ({}),
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'PATCH /visits/:id/report',
    method: 'patch',
    path: (l) => `/api/v1/visits/${l.visit.id}/report`,
    body: () => ({ presented: 'Sonda' }),
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'POST /visits/:id/attachments',
    method: 'post',
    path: (l) => `/api/v1/visits/${l.visit.id}/attachments`,
    body: () => ({
      fileName: 'sonda.pdf',
      mimeType: 'application/pdf',
      contentBase64: Buffer.from('%PDF-1.4 sonda').toString('base64'),
    }),
    actor: 'manager',
    addressable: true,
    ownStatus: 201,
  },
  {
    name: 'GET /visits/:id/attachments/:attachmentId',
    method: 'get',
    path: (l) => `/api/v1/visits/${l.visit.id}/attachments/${l.visitAttachment.id}`,
    actor: 'manager',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'DELETE /visits/:id/attachments/:attachmentId',
    method: 'delete',
    path: (l) => `/api/v1/visits/${l.visit.id}/attachments/${l.visitAttachment.id}`,
    actor: 'manager',
    addressable: true,
    ownStatus: 204,
  },

  // --- respostas rapidas (Onda 8 §3) ---
  { name: 'GET /quick-replies', method: 'get', path: () => '/api/v1/quick-replies', actor: 'attendant', addressable: false },
  {
    name: 'POST /quick-replies',
    method: 'post',
    path: () => '/api/v1/quick-replies',
    body: () => ({ shortcut: 'sonda-isolamento', title: 'Sonda', content: 'Sonda de isolamento' }),
    actor: 'attendant',
    addressable: false,
  },
  {
    name: 'PATCH /quick-replies/:id',
    method: 'patch',
    path: (l) => `/api/v1/quick-replies/${l.quickReply.id}`,
    body: () => ({ title: 'sonda de isolamento' }),
    actor: 'attendant',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'DELETE /quick-replies/:id',
    method: 'delete',
    path: (l) => `/api/v1/quick-replies/${l.quickReply.id}`,
    actor: 'attendant',
    addressable: true,
    ownStatus: 204,
  },

  // --- mídia (Onda 8 §4) ---
  {
    name: 'GET /media/:id',
    method: 'get',
    path: (l) => `/api/v1/media/${l.media.id}`,
    actor: 'attendant',
    addressable: true,
    ownStatus: 200,
  },

  // --- pacientes (Onda 6 — D-059..D-063) ---
  { name: 'GET /patients', method: 'get', path: () => '/api/v1/patients', actor: 'admin', addressable: false },
  // CRMLAB-121 (D-287): cadastro a mao. Telefone de outro laboratorio nao conflita — teste
  // proprio em `tests/patients/patients-create.spec.ts`.
  {
    name: 'POST /patients',
    method: 'post',
    path: () => '/api/v1/patients',
    body: () => ({ name: 'Sonda de isolamento', phone: '(48) 98888-7777' }),
    actor: 'attendant',
    addressable: false,
  },
  { name: 'GET /patients/:id', method: 'get', path: (l) => `/api/v1/patients/${l.patient.id}`, actor: 'admin', addressable: true, ownStatus: 200 },
  {
    name: 'PATCH /patients/:id',
    method: 'patch',
    path: (l) => `/api/v1/patients/${l.patient.id}`,
    body: () => ({ notes: 'sonda de isolamento' }),
    actor: 'admin',
    addressable: true,
    ownStatus: 200,
  },
  { name: 'GET /patients/:id/timeline', method: 'get', path: (l) => `/api/v1/patients/${l.patient.id}/timeline`, actor: 'admin', addressable: true, ownStatus: 200 },
  // CRMLAB-203/D-341: timeline por dia — mesmo 404 de paciente alheio.
  { name: 'GET /patients/:id/timeline/days', method: 'get', path: (l) => `/api/v1/patients/${l.patient.id}/timeline/days`, actor: 'admin', addressable: true, ownStatus: 200 },
  { name: 'GET /patients/:id/timeline/days/:day', method: 'get', path: (l) => `/api/v1/patients/${l.patient.id}/timeline/days/2026-12-02`, actor: 'admin', addressable: true, ownStatus: 200 },
  // Exportar e anonimizar sao ADMIN (D-062/D-063): o papel e checado no
  // service, o guard de plataforma e da rota.
  { name: 'GET /patients/:id/export', method: 'get', path: (l) => `/api/v1/patients/${l.patient.id}/export`, actor: 'admin', addressable: true, ownStatus: 200 },
  {
    name: 'POST /patients/:id/anonymize',
    method: 'post',
    path: (l) => `/api/v1/patients/${l.patient.id}/anonymize`,
    body: () => ({ reason: 'sonda de isolamento' }),
    actor: 'admin',
    addressable: true,
    ownStatus: 200,
  },
  {
    // Inativar/reativar (CRMLAB-11/D-132) e qualquer papel de laboratorio,
    // ao contrario do bloco LGPD acima que e admin-only.
    name: 'POST /patients/:id/inactivate',
    method: 'post',
    path: (l) => `/api/v1/patients/${l.patient.id}/inactivate`,
    body: () => ({ reason: 'sonda de isolamento' }),
    actor: 'admin',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'POST /patients/:id/reactivate',
    method: 'post',
    path: (l) => `/api/v1/patients/${l.patient.id}/reactivate`,
    body: () => ({ reason: 'sonda de isolamento' }),
    actor: 'admin',
    addressable: true,
    ownStatus: 200,
  },

  // --- canais & equipe (Onda 6 — D-064..D-066) ---
  { name: 'GET /settings/channels', method: 'get', path: () => '/api/v1/settings/channels', actor: 'manager', addressable: false },
  {
    name: 'PATCH /settings/channels',
    method: 'patch',
    path: () => '/api/v1/settings/channels',
    body: () => ({ distributionMode: 'manual' }),
    actor: 'admin',
    addressable: false,
  },

  // --- conexao WhatsApp por QR (Onda 7, Bloco B) ---
  {
    name: 'POST /settings/channels/whatsapp/connect',
    method: 'post',
    path: () => '/api/v1/settings/channels/whatsapp/connect',
    body: () => ({ acceptTerms: true }),
    actor: 'admin',
    addressable: false,
  },
  {
    name: 'GET /settings/channels/whatsapp/qr',
    method: 'get',
    path: () => '/api/v1/settings/channels/whatsapp/qr',
    actor: 'admin',
    addressable: false,
  },
  {
    name: 'GET /settings/channels/whatsapp/status',
    method: 'get',
    path: () => '/api/v1/settings/channels/whatsapp/status',
    actor: 'admin',
    addressable: false,
  },
  {
    name: 'POST /settings/channels/whatsapp/disconnect',
    method: 'post',
    path: () => '/api/v1/settings/channels/whatsapp/disconnect',
    actor: 'admin',
    addressable: false,
  },
  // CRMLAB-138 (D-308): troca do modo do canal, so do proprio laboratorio.
  {
    name: 'PUT /settings/channels/whatsapp/mode',
    method: 'put',
    path: () => '/api/v1/settings/channels/whatsapp/mode',
    body: () => ({ mode: 'cloud_api' }),
    actor: 'admin',
    addressable: false,
  },
  // CRMLAB-141 (D-312): uso e custo estimado do PROPRIO laboratorio (tenant do token).
  {
    name: 'GET /settings/channels/whatsapp/usage',
    method: 'get',
    path: () => '/api/v1/settings/channels/whatsapp/usage',
    actor: 'manager',
    addressable: false,
  },
  // CRMLAB-136 (D-309): modelos aprovados do proprio laboratorio (tenant do token).
  {
    name: 'GET /whatsapp/templates',
    method: 'get',
    path: () => '/api/v1/whatsapp/templates',
    actor: 'attendant',
    addressable: false,
  },

  // --- regras do funil (CRMLAB-56 — D-190) ---
  { name: 'GET /settings/funnel-rules', method: 'get', path: () => '/api/v1/settings/funnel-rules', actor: 'attendant', addressable: false },
  {
    name: 'PATCH /settings/funnel-rules',
    method: 'patch',
    path: () => '/api/v1/settings/funnel-rules',
    body: () => ({ automation: { sentToFollowUp: { days: 4 } } }),
    actor: 'manager',
    addressable: false,
  },

  // --- gestao da operacao (Onda 6 — D-067) ---
  { name: 'GET /operations/overview', method: 'get', path: () => '/api/v1/operations/overview', actor: 'manager', addressable: false },

  // --- usuarios & auditoria ---
  { name: 'GET /users/me', method: 'get', path: () => '/api/v1/users/me', actor: 'attendant', addressable: false },
  // CRMLAB-120/D-286: status da equipe — o tenant vem do token, nao ha id na URL.
  { name: 'GET /users/presence', method: 'get', path: () => '/api/v1/users/presence', actor: 'attendant', addressable: false },
  {
    name: 'PATCH /users/me/presence',
    method: 'patch',
    path: () => '/api/v1/users/me/presence',
    body: () => ({ status: 'busy' }),
    actor: 'attendant',
    addressable: false,
  },
  { name: 'GET /users', method: 'get', path: () => '/api/v1/users', actor: 'admin', addressable: false },
  {
    name: 'POST /users',
    method: 'post',
    path: () => '/api/v1/users',
    body: () => ({
      email: `sonda-${Date.now()}@lab.local`,
      name: 'Usuario Sonda',
      password: 'senha-de-teste-123',
      role: 'attendant',
    }),
    actor: 'admin',
    addressable: false,
  },
  {
    // CRMLAB-35: `/me/password` age no usuario do TOKEN, nao num id da URL —
    // nao ha recurso de outro tenant para enderecar, logo `addressable: false`.
    name: 'PATCH /users/me/password',
    method: 'patch',
    path: () => '/api/v1/users/me/password',
    body: () => ({
      currentPassword: 'senha-de-teste-123',
      newPassword: `sonda-${Date.now()}-troca`,
    }),
    actor: 'attendant',
    addressable: false,
  },
  {
    name: 'PATCH /users/:id',
    method: 'patch',
    path: (l) => `/api/v1/users/${l.attendant.id}`,
    body: () => ({ isActive: false }),
    actor: 'admin',
    addressable: true,
    ownStatus: 200,
  },
  {
    // CRMLAB-186 (D-326): usuario de outro tenant → 404, nunca 403.
    name: 'POST /users/:id/reset-password',
    method: 'post',
    path: (l) => `/api/v1/users/${l.attendant.id}/reset-password`,
    actor: 'admin',
    addressable: true,
    ownStatus: 200,
  },
  { name: 'GET /audit', method: 'get', path: () => '/api/v1/audit', actor: 'admin', addressable: false },

  // --- tema ---
  { name: 'GET /themes/current', method: 'get', path: () => '/api/v1/themes/current', actor: 'attendant', addressable: false },
  { name: 'GET /themes/presets', method: 'get', path: () => '/api/v1/themes/presets', actor: 'attendant', addressable: false },
  {
    name: 'PATCH /themes/current',
    method: 'patch',
    path: () => '/api/v1/themes/current',
    body: () => ({ accent: '#123456' }),
    actor: 'admin',
    addressable: false,
  },

  // --- analytics ---
  { name: 'GET /analytics/conversion', method: 'get', path: () => '/api/v1/analytics/conversion', actor: 'manager', addressable: false },
  { name: 'GET /analytics/pipeline', method: 'get', path: () => '/api/v1/analytics/pipeline', actor: 'manager', addressable: false },
  { name: 'GET /analytics/team', method: 'get', path: () => '/api/v1/analytics/team', actor: 'manager', addressable: false },
  { name: 'GET /analytics/response-time', method: 'get', path: () => '/api/v1/analytics/response-time', actor: 'manager', addressable: false },
  { name: 'GET /analytics/reminders', method: 'get', path: () => '/api/v1/analytics/reminders', actor: 'manager', addressable: false },

  // --- chat interno ---
  { name: 'GET /internal-chat/channels', method: 'get', path: () => '/api/v1/internal-chat/channels', actor: 'attendant', addressable: false },
  {
    name: 'GET /internal-chat/channels/:id/messages',
    method: 'get',
    path: (l) => `/api/v1/internal-chat/channels/${l.channel.id}/messages`,
    actor: 'attendant',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'POST /internal-chat/channels/:id/read',
    method: 'post',
    path: (l) => `/api/v1/internal-chat/channels/${l.channel.id}/read`,
    actor: 'attendant',
    addressable: true,
    ownStatus: 204,
  },
  {
    name: 'POST /internal-chat/channels/:id/messages',
    method: 'post',
    path: (l) => `/api/v1/internal-chat/channels/${l.channel.id}/messages`,
    body: () => ({ content: 'sonda de isolamento' }),
    actor: 'attendant',
    addressable: true,
    ownStatus: 201,
  },
  // CRMLAB-101/D-271: anexo de arquivo no canal.
  {
    name: 'POST /internal-chat/channels/:id/attachments',
    method: 'post',
    path: (l) => `/api/v1/internal-chat/channels/${l.channel.id}/attachments`,
    body: () => ({
      fileName: 'sonda.pdf',
      mimeType: 'application/pdf',
      contentBase64: Buffer.from('%PDF-1.4 sonda').toString('base64'),
    }),
    actor: 'attendant',
    addressable: true,
    ownStatus: 201,
  },
  {
    name: 'GET /internal-chat/channels/:id/attachments/:attachmentId',
    method: 'get',
    path: (l) => `/api/v1/internal-chat/channels/${l.channel.id}/attachments/${l.internalAttachment.id}`,
    actor: 'attendant',
    addressable: true,
    ownStatus: 200,
  },
  {
    // D-282: a sonda e mensagem da atendente; o admin do proprio tenant nao e
    // a autora -> `FORBIDDEN` (gestao nao mexe em mensagem de colega).
    name: 'PATCH /internal-chat/channels/:id/messages/:messageId',
    method: 'patch',
    path: (l) => `/api/v1/internal-chat/channels/${l.channel.id}/messages/${l.internalMessage.id}`,
    body: () => ({ content: 'sonda de isolamento' }),
    actor: 'admin',
    addressable: true,
    ownStatus: 403,
  },
  {
    // D-282: idem — so a autora apaga para todos.
    name: 'DELETE /internal-chat/channels/:id/messages/:messageId',
    method: 'delete',
    path: (l) => `/api/v1/internal-chat/channels/${l.channel.id}/messages/${l.internalMessage.id}`,
    actor: 'admin',
    addressable: true,
    ownStatus: 403,
  },
  // D-101: DM — diretorio de usuarios e get-or-create do canal.
  { name: 'GET /internal-chat/users', method: 'get', path: () => '/api/v1/internal-chat/users', actor: 'attendant', addressable: false },
  {
    name: 'POST /internal-chat/dms',
    method: 'post',
    path: () => '/api/v1/internal-chat/dms',
    // Atendente inicia DM com o admin do MESMO tenant — par valido em qualquer lab.
    body: (l) => ({ userId: l.admin.id }),
    actor: 'attendant',
    addressable: false,
  },
  // --- Digitalizacoes (CRMLAB-184, D-327) ---
  { name: 'GET /settings/capture-devices', method: 'get', path: () => '/api/v1/settings/capture-devices', actor: 'manager', addressable: false },
  {
    name: 'POST /settings/capture-devices',
    method: 'post',
    path: () => '/api/v1/settings/capture-devices',
    body: () => ({ name: 'Celular sonda' }),
    actor: 'admin',
    addressable: false,
  },
  {
    name: 'POST /settings/capture-devices/:id/pairing-code',
    method: 'post',
    path: (l) => `/api/v1/settings/capture-devices/${l.captureDevice.id}/pairing-code`,
    actor: 'admin',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'DELETE /settings/capture-devices/:id',
    method: 'delete',
    path: (l) => `/api/v1/settings/capture-devices/${l.captureDevice.id}`,
    actor: 'admin',
    addressable: true,
    ownStatus: 204,
  },
  { name: 'GET /scans', method: 'get', path: () => '/api/v1/scans', actor: 'attendant', addressable: false },
  {
    name: 'GET /scans/:id/content',
    method: 'get',
    path: (l) => `/api/v1/scans/${l.scan.id}/content`,
    actor: 'attendant',
    addressable: true,
    ownStatus: 200,
  },
  {
    name: 'DELETE /scans/:id',
    method: 'delete',
    path: (l) => `/api/v1/scans/${l.scan.id}`,
    actor: 'attendant',
    addressable: true,
    ownStatus: 204,
  },
] as const;

let db: DbClient;
let app: TestApp;
let alfa: Lab;
let beta: Lab;
let operator: UserRecord;

/** Marcadores que jamais podem aparecer numa resposta do outro tenant. */
const BETA_SECRETS = {
  patient: 'Paciente Confidencial Beta',
  /** Anotacao interna do cadastro (D-059): so a ficha do Beta pode mostrar. */
  notes: 'Anotacao Confidencial Beta',
  exam: 'Exame Confidencial Beta',
  user: 'Bruno Confidencial Beta',
  revenue: 4321.99,
  insurance: 'Convênio Confidencial Beta',
  quickReply: 'Macro Confidencial Beta',
  doctor: 'Dr. Confidencial Beta',
  visit: 'Pauta Confidencial Beta',
  device: 'Celular Confidencial Beta',
} as const;

async function buildLab(prefix: string, secret: boolean): Promise<Lab> {
  const tenant = await createTenant({ name: `Lab ${prefix}`, slug: `lab-${prefix}`, db });
  const admin = await createUser({ tenantId: tenant.id, role: 'admin', email: `admin@${prefix}.local`, db });
  const manager = await createUser({ tenantId: tenant.id, role: 'manager', email: `gestor@${prefix}.local`, discountLimit: 30, db });
  const attendant = await createUser({
    tenantId: tenant.id,
    role: 'attendant',
    email: `atendente@${prefix}.local`,
    name: secret ? BETA_SECRETS.user : `Atendente ${prefix}`,
    discountLimit: 15,
    db,
  });
  const conversation = await createConversation({
    tenantId: tenant.id,
    assignedTo: attendant.id,
    patientName: secret ? BETA_SECRETS.patient : `Paciente ${prefix}`,
    db,
  });
  const exam = await createExam({
    tenantId: tenant.id,
    name: secret ? BETA_SECRETS.exam : `Exame ${prefix}`,
    code: `EX-${prefix.toUpperCase()}`,
    pricePrivate: secret ? BETA_SECRETS.revenue : 100,
    db,
  });
  // O cadastro do paciente (D-059) e a conversa apontando para ele — e o que
  // a migracao 003 faz no backfill, e o que a ficha e a timeline leem.
  const patient = await createPatient({
    tenantId: tenant.id,
    phone: conversation.patientPhone,
    name: secret ? BETA_SECRETS.patient : `Paciente ${prefix}`,
    notes: secret ? BETA_SECRETS.notes : null,
    db,
  });
  await linkConversation(conversation.id, patient.id, { db });

  const proposal = await createProposal({
    tenantId: tenant.id,
    conversationId: conversation.id,
    createdBy: attendant.id,
    status: 'ganho',
    approvalStatus: 'pending',
    totalPrice: secret ? BETA_SECRETS.revenue : 100,
    items: [{ examId: exam.id, examName: exam.name, unitPrice: secret ? BETA_SECRETS.revenue : 100 }],
    db,
  });

  // Alvos do controle positivo do 404 (ver `LabRoute.ownStatus`): a proposta
  // ganha acima e terminal, e mudar estagio ou desconto nela devolve 409.
  const openProposal = await createProposal({
    tenantId: tenant.id,
    conversationId: conversation.id,
    createdBy: attendant.id,
    status: 'novo_contato',
    approvalStatus: 'approved',
    totalPrice: secret ? BETA_SECRETS.revenue : 100,
    items: [{ examId: exam.id, examName: exam.name, unitPrice: secret ? BETA_SECRETS.revenue : 100 }],
    db,
  });
  const pendingProposal = await createProposal({
    tenantId: tenant.id,
    conversationId: conversation.id,
    createdBy: attendant.id,
    status: 'novo_contato',
    discountPercent: 25,
    approvalStatus: 'pending',
    totalPrice: secret ? BETA_SECRETS.revenue : 75,
    items: [{ examId: exam.id, examName: exam.name, unitPrice: secret ? BETA_SECRETS.revenue : 100 }],
    db,
  });

  // Cartoes do Bitlab (CRMLAB-58): numeros altos para nao colidir com a factory.
  const bitlabRows = await db.withoutTenant((tx) =>
    tx.query<{ id: string }>(
      `INSERT INTO proposals (tenant_id, origin, conversation_id, created_by, status, total_price,
                              approval_status, proposal_number, lis_budget_number, sent_at)
       VALUES ($1, 'bitlab', NULL, NULL, 'novo_contato', 150, 'none', 900, '90001', NULL),
              ($1, 'bitlab', $2, $3, 'orcamento_enviado', 150, 'none', 901, '90002', NOW())
       RETURNING id`,
      [tenant.id, conversation.id, attendant.id],
    ),
  );
  const bitlabCard = { id: bitlabRows.rows[0]?.id as string };
  const sentBitlabCard = { id: bitlabRows.rows[1]?.id as string };

  const insuranceRow = await db.withoutTenant((tx) =>
    tx.query<{ id: string }>(
      `INSERT INTO insurances (tenant_id, name, type) VALUES ($1, $2, 'cooperativa') RETURNING id`,
      [tenant.id, secret ? BETA_SECRETS.insurance : `Convênio ${prefix}`],
    ),
  );
  const insurance = {
    id: insuranceRow.rows[0]?.id as string,
    name: secret ? BETA_SECRETS.insurance : `Convênio ${prefix}`,
  };

  const quickReplyRow = await db.withoutTenant((tx) =>
    tx.query<{ id: string }>(
      `INSERT INTO quick_replies (tenant_id, shortcut, title, content, created_by)
       VALUES ($1, 'coleta', 'Coleta', $2, $3) RETURNING id`,
      [tenant.id, secret ? BETA_SECRETS.quickReply : `Coleta ${prefix}`, attendant.id],
    ),
  );
  const quickReply = {
    id: quickReplyRow.rows[0]?.id as string,
    content: secret ? BETA_SECRETS.quickReply : `Coleta ${prefix}`,
  };

  const doctorRow = await db.withoutTenant((tx) =>
    tx.query<{ id: string }>(
      `INSERT INTO doctors (tenant_id, name, council, crm, crm_uf, responsible_user_id)
       VALUES ($1, $2, 'CRM', '12345', 'SC', $3) RETURNING id`,
      [tenant.id, secret ? BETA_SECRETS.doctor : `Dr. ${prefix}`, manager.id],
    ),
  );
  const doctor = { id: doctorRow.rows[0]?.id as string };

  const doctorSpecialtyRow = await db.withoutTenant((tx) =>
    tx.query<{ id: string }>(
      `INSERT INTO doctor_specialties (tenant_id, name, normalized_name) VALUES ($1, $2, $3) RETURNING id`,
      [tenant.id, `Especialidade ${prefix}`, `especialidade ${prefix.toLowerCase()}`],
    ),
  );
  const doctorSpecialty = { id: doctorSpecialtyRow.rows[0]?.id as string };

  const doctorInteractionRow = await db.withoutTenant((tx) =>
    tx.query<{ id: string }>(
      `INSERT INTO doctor_interactions (tenant_id, doctor_id, type, occurred_at, description, created_by)
       VALUES ($1, $2, 'ligacao', '2026-10-01T12:00:00Z', $3, $4) RETURNING id`,
      [tenant.id, doctor.id, secret ? BETA_SECRETS.doctor : `Ligacao ${prefix}`, attendant.id],
    ),
  );
  const doctorInteraction = { id: doctorInteractionRow.rows[0]?.id as string };

  const visitRow = await db.withoutTenant((tx) =>
    tx.query<{ id: string }>(
      `INSERT INTO doctor_visits (tenant_id, doctor_id, responsible_user_id, scheduled_at, type, agenda, purpose_id)
       VALUES ($1, $2, $3, '2026-10-06T13:00:00Z', 'presencial', $4,
               (SELECT id FROM visit_purposes WHERE tenant_id = $1 AND name = 'Visita')) RETURNING id`,
      [tenant.id, doctor.id, attendant.id, secret ? BETA_SECRETS.visit : `Pauta ${prefix}`],
    ),
  );
  const visit = { id: visitRow.rows[0]?.id as string };

  const doctorCommentRow = await db.withoutTenant((tx) =>
    tx.query<{ id: string }>(
      `INSERT INTO doctor_timeline_comments (tenant_id, visit_id, author_id, body)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenant.id, visit.id, manager.id, secret ? BETA_SECRETS.visit : `Comentario ${prefix}`],
    ),
  );
  const doctorComment = { id: doctorCommentRow.rows[0]?.id as string };
  const visitPurpose = { id: await visitPurposeId(tenant.id, 'Visita', db) };

  const checkedInRow = await db.withoutTenant((tx) =>
    tx.query<{ id: string }>(
      `INSERT INTO doctor_visits (tenant_id, doctor_id, responsible_user_id, scheduled_at, type, check_in_at, check_in_by, purpose_id)
       VALUES ($1, $2, $3, '2026-10-06T15:00:00Z', 'presencial', now(), $3,
               (SELECT id FROM visit_purposes WHERE tenant_id = $1 AND name = 'Visita')) RETURNING id`,
      [tenant.id, doctor.id, attendant.id],
    ),
  );
  const checkedInVisit = { id: checkedInRow.rows[0]?.id as string };

  const visitAttachmentRow = await db.withoutTenant((tx) =>
    tx.query<{ id: string }>(
      `INSERT INTO doctor_visit_attachments (tenant_id, visit_id, mime_type, file_name, byte_size)
       VALUES ($1, $2, 'application/pdf', 'sonda.pdf', 14) RETURNING id`,
      [tenant.id, visit.id],
    ),
  );
  const visitAttachment = { id: visitAttachmentRow.rows[0]?.id as string };
  await writeMediaFile(visitAttachment.id, Buffer.from('%PDF-1.4 sonda'));

  const mediaRow = await db.withoutTenant((tx) =>
    tx.query<{ id: string }>(
      `INSERT INTO message_media (tenant_id, mime_type, file_name, byte_size)
       VALUES ($1, 'text/plain', 'sonda.txt', 5) RETURNING id`,
      [tenant.id],
    ),
  );
  const media = { id: mediaRow.rows[0]?.id as string };

  // Alvo das rotas de reação (CRMLAB-66). Sem id externo: reage só no CRM.
  const messageRow = await db.withoutTenant((tx) =>
    tx.query<{ id: string }>(
      `INSERT INTO messages (tenant_id, conversation_id, sender_type, content, status)
       VALUES ($1, $2, 'patient', $3, 'delivered') RETURNING id`,
      [tenant.id, conversation.id, secret ? BETA_SECRETS.patient : `Oi ${prefix}`],
    ),
  );
  const message = { id: messageRow.rows[0]?.id as string };
  await writeMediaFile(media.id, Buffer.from('sonda'));

  // O primeiro GET cria `#geral`/`#aprovacoes` do tenant (InternalChatService).
  const channels = await app.agent
    .get('/api/v1/internal-chat/channels')
    .set(app.auth(admin))
    .expect(200);
  const list = (channels.body as ListChannelsResponse).channels;
  const channel = list[0];
  if (!channel) throw new Error(`Nenhum canal interno criado para ${prefix}`);

  // Anexo do chat interno (CRMLAB-101): mensagem + linha + arquivo no disco.
  const internalAttachmentRow = await db.withoutTenant(async (tx) => {
    const msg = await tx.query<{ id: string }>(
      `INSERT INTO internal_messages (tenant_id, channel_id, sender_id, content)
       VALUES ($1, $2, $3, '') RETURNING id`,
      [tenant.id, channel.id, attendant.id],
    );
    const att = await tx.query<{ id: string }>(
      `INSERT INTO internal_message_attachments (tenant_id, message_id, mime_type, file_name, byte_size)
       VALUES ($1, $2, 'application/pdf', 'sonda.pdf', 14) RETURNING id`,
      [tenant.id, msg.rows[0]?.id],
    );
    return { attachmentId: att.rows[0]?.id as string, messageId: msg.rows[0]?.id as string };
  });
  const internalAttachment = { id: internalAttachmentRow.attachmentId };
  const internalMessage = { id: internalAttachmentRow.messageId };
  await writeMediaFile(internalAttachment.id, Buffer.from('%PDF-1.4 sonda'));

  // Digitalizacoes (CRMLAB-184): dispositivo pareado + uma foto na fila.
  const scanRows = await db.withoutTenant(async (tx) => {
    const dev = await tx.query<{ id: string }>(
      `INSERT INTO capture_devices (tenant_id, name) VALUES ($1, $2) RETURNING id`,
      [tenant.id, secret ? BETA_SECRETS.device : `Celular ${prefix}`],
    );
    const sc = await tx.query<{ id: string }>(
      `INSERT INTO scans (tenant_id, device_id, mime_type, byte_size, expires_at)
       VALUES ($1, $2, 'image/jpeg', 5, now() + interval '2 days') RETURNING id`,
      [tenant.id, dev.rows[0]?.id],
    );
    return { deviceId: dev.rows[0]?.id as string, scanId: sc.rows[0]?.id as string };
  });
  const captureDevice = { id: scanRows.deviceId };
  const scan = { id: scanRows.scanId };
  await writeScanFile(scan.id, Buffer.from('sonda'));

  return {
    tenant,
    admin,
    manager,
    attendant,
    conversation,
    patient,
    exam,
    proposal,
    openProposal,
    pendingProposal,
    bitlabCard,
    sentBitlabCard,
    channel,
    insurance,
    quickReply,
    doctor,
    visit,
    visitPurpose,
    checkedInVisit,
    visitAttachment,
    doctorInteraction,
    doctorComment,
    doctorSpecialty,
    media,
    message,
    internalAttachment,
    internalMessage,
    captureDevice,
    scan,
  };
}

function actorOf(lab: Lab, actor: Actor): AuthenticatableUser {
  return lab[actor];
}

/** Dispara a rota com o corpo certo para o metodo. */
function call(route: LabRoute, target: Lab, headers: Record<string, string>, bodyLab: Lab = target) {
  const request = app.agent[route.method](route.path(target)).set(headers);
  return route.body ? request.send(route.body(bodyLab)) : request;
}

beforeAll(async () => {
  db = await getTestDb();
  // As rotas de /settings/channels/whatsapp/* tambem exigem
  // EVOLUTION_WEBHOOK_TOKEN configurado (Important 3 da revisao da Task 5) —
  // sem ele `requireEvolutionClient` recusa com 503 mesmo com o
  // `evolutionClient` de mentira injetado, e o sweep generico desta suite
  // (que so declara comportamento, nunca segredo especifico de uma rota)
  // esperaria 200.
  process.env.EVOLUTION_WEBHOOK_TOKEN = 'evolution-webhook-token-de-teste';
});

afterAll(() => {
  delete process.env.EVOLUTION_WEBHOOK_TOKEN;
});

beforeEach(async () => {
  await resetDatabase(db);
  app = await createTestApp({ db, modules: LAB_MODULES });
  alfa = await buildLab('alfa', false);
  beta = await buildLab('beta', true);

  const plataforma = await createTenant({ name: 'Plataforma', slug: 'plataforma', db });
  operator = await createUser({ tenantId: plataforma.id, role: 'platform_operator', db });
});

// ---------------------------------------------------------------------------
// 0. GUARDA-CORPO DO INVENTARIO
//
// `LAB_ROUTES` so vale como fonte unica se ela for provadamente igual ao que os
// routers expoem. Antes daqui havia uma contagem magica
// (`toBeGreaterThanOrEqual(11)`) que passava mesmo se duas rotas sumissem do
// inventario — exatamente o cenario que o comentario prometia detectar. Agora
// a comparacao caminha o `router.stack` de cada modulo de laboratorio.
// ---------------------------------------------------------------------------

/** Camada de `Router.stack` que corresponde a uma rota (e nao a middleware). */
interface RouteLayer {
  route?: { path: string | string[]; methods: Record<string, boolean> };
}

/** Nomes das rotas realmente registradas, no formato de `LabRoute.name`. */
function declaredRoutes(): string[] {
  const deps = { db, cache: new MemoryCache(), wsHub: new FakeWsHub() };
  const names: string[] = [];
  for (const factory of LAB_MODULES) {
    const mod = factory(deps);
    const { stack } = mod.router as unknown as { stack: RouteLayer[] };
    for (const layer of stack) {
      if (!layer.route) continue;
      const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
      for (const path of paths) {
        for (const [method, enabled] of Object.entries(layer.route.methods)) {
          if (!enabled || method === '_all') continue;
          names.push(`${method.toUpperCase()} ${mod.basePath}${path === '/' ? '' : path}`);
        }
      }
    }
  }
  return names.sort();
}

describe('inventario de rotas de laboratorio', () => {
  it('LAB_ROUTES bate EXATAMENTE com o que os routers expoem', () => {
    // Igualdade de conjuntos, nao contagem: rota nova sem entrada aqui falha,
    // e rota que sumiu do inventario tambem.
    expect(declaredRoutes()).toEqual([...LAB_ROUTES].map((r) => r.name).sort());
  });

  it('sao 147 rotas de laboratorio e toda rota com `:id` entra na varredura de 404', () => {
    // Onda 6 somou 9: as 6 de `/patients`, `GET|PATCH /settings/channels` e
    // `GET /operations/overview`. Onda 7 soma 9: as 3 de `/insurances`, as 2
    // de `GET|PUT /exams/:id/prices` (preco por convenio) e as 4 de
    // `/settings/channels/whatsapp/*` (conexao por QR, Bloco B). Depois veio
    // `POST /conversations` (atendimento manual, fora do WhatsApp): +1. A Onda 8
    // soma 4: as 3 de `/conversations/assignees|:id/pin` e, na segunda onda, as
    // 4 de `/quick-replies` (macros do Composer). A terceira onda soma 2:
    // `POST /conversations/:id/attachments` e `GET /media/:id`. D-101 soma 2:
    // `GET /internal-chat/users` e `POST /internal-chat/dms` (faltavam neste
    // inventario desde a implementacao da feature — corrigido junto com D-102).
    // CRMLAB-11/D-133 soma 2: `POST /patients/:id/inactivate|reactivate`.
    // CRMLAB-12/D-134 soma 1: `PATCH /proposals/:id/items`.
    // CRMLAB-50/D-175 soma 1: `POST /conversations/whatsapp` (Nova conversa).
    // CRMLAB-23/D-177 soma 2: `POST /exams/import/preview` e `POST /exams/import`.
    // CRMLAB-52/D-119 soma 1: `PATCH /proposals/:id/lis-reference`.
    // CRMLAB-56/D-190 soma 2: `GET|PATCH /settings/funnel-rules`.
    // CRMLAB-58/D-200..D-202 soma 4: `POST /proposals/:id/send|resend` e
    // `PATCH /proposals/:id/conversation|responsible`.
    // CRMLAB-66/D-222 soma 2: `PUT|DELETE /conversations/:id/messages/:messageId/reaction`.
    // CRMLAB-67/D-227 soma 2: `POST /conversations/:id/messages/:messageId/retry` e
    // `POST /conversations/:id/presence`. CRMLAB-68/D-228/D-229 soma 3:
    // `GET /conversations/search/messages`, `GET /conversations/:id/messages` (busca) e
    // `POST /conversations/:id/unread`. CRMLAB-70/D-236 soma 1: `POST /conversations/whatsapp/open`.
    // CRMLAB-86/D-255 soma 6: `GET|POST /doctors`, `GET|PATCH /doctors/:id` e
    // `POST /doctors/:id/inactivate|reactivate`.
    // CRMLAB-87/D-256 soma 7: `GET|POST /visits`, `GET|PATCH /visits/:id` e
    // `POST /visits/:id/reschedule|cancel|not-received`.
    // CRMLAB-83/D-257 soma 1: `GET /analytics/response-time`.
    // CRMLAB-88/D-258 soma 6: `POST /visits/:id/check-in|check-out|attachments`,
    // `PATCH /visits/:id/report` e `GET|DELETE /visits/:id/attachments/:attachmentId`.
    // CRMLAB-89/D-261 soma 4: `GET /doctors/:id/timeline`, `POST /doctors/:id/interactions` e
    // `PATCH|DELETE /doctors/:id/interactions/:interactionId`.
    // CRMLAB-93/D-263 soma 2: `POST /conversations/:id/participants` e
    // `DELETE /conversations/:id/participants/:userId`.
    // CRMLAB-101/D-271 soma 2: `POST /internal-chat/channels/:id/attachments` e
    // `GET /internal-chat/channels/:id/attachments/:attachmentId`.
    // CRMLAB-102/D-272 soma 2: `PUT /proposals/:id/reminder` e
    // `POST /proposals/:id/reminder/resolve`.
    // CRMLAB-112/D-277 soma 1: `GET /conversations/unread-count`.
    // CRMLAB-103/D-279 soma 1: `GET /analytics/reminders`.
    // CRMLAB-105/D-280 soma 2: `PATCH|DELETE /conversations/:id/messages/:messageId`.
    // CRMLAB-117/D-282 soma 2: `PATCH|DELETE /internal-chat/channels/:id/messages/:messageId`.
    // CRMLAB-120/D-286 soma 2: `GET /users/presence` e `PATCH /users/me/presence`.
    // CRMLAB-121/D-287 soma 1: `POST /patients`.
    // CRMLAB-138/D-308 soma 1: `PUT /settings/channels/whatsapp/mode`.
    // CRMLAB-136/D-309 soma 1: `GET /whatsapp/templates`.
    // CRMLAB-141/D-312 soma 1: `GET /settings/channels/whatsapp/usage`.
    // CRMLAB-184/D-327 soma 7: `GET|POST /settings/capture-devices`,
    // `POST /settings/capture-devices/:id/pairing-code`, `DELETE /settings/capture-devices/:id`,
    // `GET /scans`, `GET /scans/:id/content` e `DELETE /scans/:id`.
    // CRMLAB-186/D-326 soma 1: `POST /users/:id/reset-password`.
    // CRMLAB-188/D-328 soma 4: `GET|POST /doctors/specialties`,
    // `PATCH /doctors/specialties/:id` e `POST /doctors/abc/recalculate`.
    // CRMLAB-190/D-330 soma 3: `GET|POST /settings/visit-purposes` e
    // `PATCH /settings/visit-purposes/:id`.
    // CRMLAB-189/D-329 soma 3: `GET /doctors/portfolios`, `POST /doctors/transfer` e `GET /doctors/lookup`.
    // CRMLAB-192/D-332 soma 3: `POST /doctors/:id/comments` e `PATCH|DELETE /doctors/:id/comments/:commentId`.
    // CRMLAB-193/D-333 soma 2: `GET /visitation-reports/summary` e `GET /visitation-reports/stale-doctors`.
    // CRMLAB-198/D-336 soma 1: `GET /doctors/:id/revenue`.
    // CRMLAB-203/D-341 soma 2: `GET /patients/:id/timeline/days` e `GET /patients/:id/timeline/days/:day`.
    // CRMLAB-213/D-345 soma 1: `POST /proposals/:id/active-search-message`.
    expect(LAB_ROUTES).toHaveLength(151);

    const comId = LAB_ROUTES.filter((route) => route.name.includes('/:'))
      .map((route) => route.name)
      .sort();
    const marcadas = LAB_ROUTES.filter((route) => route.addressable)
      .map((route) => route.name)
      .sort();
    expect(marcadas).toEqual(comId);
  });
});

// ---------------------------------------------------------------------------
// 1. Recurso de outro tenant -> 404
// ---------------------------------------------------------------------------

describe('recurso do tenant B enderecado por um usuario do tenant A', () => {
  const addressable = LAB_ROUTES.filter((route) => route.addressable);

  for (const route of addressable) {
    it(`${route.name} devolve 404 NOT_FOUND (nunca FORBIDDEN)`, async () => {
      const headers = app.auth(actorOf(alfa, route.actor));
      // Caminho aponta para B; corpo (quando ha) usa ids de A, para que o
      // unico motivo possivel de falha seja o recurso alheio.
      const response = await call(route, beta, headers, alfa);

      expect(response.status).toBe(404);
      const body = response.body as ApiErrorBody;
      expect(body.error.code).toBe('NOT_FOUND');
      expect(body.error.statusCode).toBe(404);

      // Nem o nome, nem o preco, nem o total do tenant B aparecem no erro.
      const serialized = JSON.stringify(response.body);
      expect(serialized).not.toContain(BETA_SECRETS.patient);
      expect(serialized).not.toContain(BETA_SECRETS.notes);
      expect(serialized).not.toContain(BETA_SECRETS.exam);
      expect(serialized).not.toContain(BETA_SECRETS.user);
      expect(serialized).not.toContain(String(BETA_SECRETS.revenue));
      expect(serialized).not.toContain(BETA_SECRETS.insurance);
      expect(serialized).not.toContain(BETA_SECRETS.quickReply);
      expect(serialized).not.toContain(BETA_SECRETS.doctor);
      expect(serialized).not.toContain(BETA_SECRETS.visit);
    });
  }

  /*
   * CONTROLE POSITIVO DO 404 (defeito D4 da Onda 5).
   *
   * A versao anterior era um laco unico com
   * `expect({ status }).not.toMatchObject({ status: 404 })`. Duas falhas:
   *  (a) "nao e 404" aceita QUALQUER coisa — um 500 passava, e a suite dizia
   *      que o 404 vinha do isolamento quando na verdade a rota estava quebrada;
   *  (b) o laco reusava o MESMO laboratorio, entao aprovar antes de rejeitar
   *      deixava a segunda chamada com o estado ja consumido.
   *
   * Agora cada rota e um caso proprio (portanto um `beforeEach` proprio, com
   * laboratorio novo) e afirma o SEU status de sucesso, declarado em
   * `ownStatus`.
   */
  for (const route of addressable) {
    it(`${route.name} com o id do PROPRIO tenant devolve ${route.ownStatus} — o 404 e do isolamento, nao da rota`, async () => {
      await route.before?.(alfa);
      const headers = app.auth(actorOf(alfa, route.actor));
      const response = await call(route, alfa, headers, alfa);

      expect(
        { route: route.name, status: response.status, body: response.body as unknown },
      ).toMatchObject({ route: route.name, status: route.ownStatus });
    });
  }

  it('toda rota enderecavel declara o status de sucesso que espera', () => {
    // Sem isto, uma rota nova sem `ownStatus` cairia em
    // `toMatchObject({ status: undefined })`, que passa com qualquer status.
    const semDeclaracao = addressable
      .filter((route) => route.ownStatus === undefined)
      .map((route) => route.name);
    expect(semDeclaracao).toEqual([]);
  });

  it('POST /proposals com conversa do tenant B devolve 404', async () => {
    const response = await app.agent
      .post('/api/v1/proposals')
      .set(app.auth(alfa.attendant))
      .send({ conversationId: beta.conversation.id, items: [{ examId: alfa.exam.id, quantity: 1 }] });

    expect(response.status).toBe(404);
    expect((response.body as ApiErrorBody).error.code).toBe('NOT_FOUND');
  });

  it('POST /proposals com exame do tenant B nao cria nada nem vaza o preco', async () => {
    const response = await app.agent
      .post('/api/v1/proposals')
      .set(app.auth(alfa.attendant))
      .send({ conversationId: alfa.conversation.id, items: [{ examId: beta.exam.id, quantity: 1 }] });

    // O exame alheio e indistinguivel de um inexistente: 400
    // EXAM_NOT_FOUND_OR_INACTIVE (API_ERRORS.md, secao Propostas).
    expect(response.status).toBe(400);
    expect((response.body as ApiErrorBody).error.code).toBe('EXAM_NOT_FOUND_OR_INACTIVE');
    expect(JSON.stringify(response.body)).not.toContain(BETA_SECRETS.exam);
    expect(JSON.stringify(response.body)).not.toContain(String(BETA_SECRETS.revenue));
  });

  it('escrita recusada nao altera a linha do tenant B', async () => {
    await app.agent
      .patch(`/api/v1/exams/${beta.exam.id}`)
      .set(app.auth(alfa.manager))
      .send({ isActive: false, name: 'Sequestrado' })
      .expect(404);

    const row = await db.withoutTenant((tx) =>
      tx.query<{ name: string; is_active: boolean }>(
        'SELECT name, is_active FROM exam_catalog WHERE id = $1',
        [beta.exam.id],
      ),
    );
    expect(row.rows[0]).toMatchObject({ name: BETA_SECRETS.exam, is_active: true });
  });
});

// ---------------------------------------------------------------------------
// 2. Listagens e relatorios nunca cruzam o tenant
// ---------------------------------------------------------------------------

describe('listagens e relatorios do tenant A', () => {
  it('nenhuma rota de listagem devolve string do tenant B', async () => {
    const listRoutes = LAB_ROUTES.filter((route) => route.method === 'get' && !route.addressable);
    for (const route of listRoutes) {
      const response = await call(route, alfa, app.auth(actorOf(alfa, route.actor)));
      expect({ route: route.name, status: response.status }).toMatchObject({
        route: route.name,
        status: 200,
      });
      const serialized = JSON.stringify(response.body);
      for (const secret of [
        BETA_SECRETS.patient,
        BETA_SECRETS.exam,
        BETA_SECRETS.user,
        BETA_SECRETS.insurance,
        BETA_SECRETS.quickReply,
        BETA_SECRETS.doctor,
        BETA_SECRETS.visit,
        BETA_SECRETS.device,
      ]) {
        expect({ route: route.name, leaked: serialized.includes(secret) }).toMatchObject({
          route: route.name,
          leaked: false,
        });
      }
    }
  });

  it('GET /conversations lista so as conversas de A', async () => {
    const response = await app.agent
      .get('/api/v1/conversations?scope=all')
      .set(app.auth(alfa.admin))
      .expect(200);
    const body = response.body as ListConversationsResponse;
    expect(body.conversations.map((c) => c.id)).toEqual([alfa.conversation.id]);
  });

  it('GET /proposals lista so as propostas de A', async () => {
    const response = await app.agent.get('/api/v1/proposals').set(app.auth(alfa.admin)).expect(200);
    const body = response.body as ListProposalsResponse;
    expect(body.proposals.map((p) => p.id).sort()).toEqual(
      [
        alfa.proposal.id,
        alfa.openProposal.id,
        alfa.pendingProposal.id,
        alfa.bitlabCard.id,
        alfa.sentBitlabCard.id,
      ].sort(),
    );
  });

  it('GET /patients lista so os pacientes de A', async () => {
    const response = await app.agent.get('/api/v1/patients').set(app.auth(alfa.admin)).expect(200);
    const body = response.body as ListPatientsResponse;
    expect(body.patients.map((p) => p.id)).toEqual([alfa.patient.id]);
    expect(JSON.stringify(body)).not.toContain(BETA_SECRETS.notes);
  });

  it('busca de paciente pelo telefone do outro tenant nao acha nada', async () => {
    const response = await app.agent
      .get(`/api/v1/patients?search=${encodeURIComponent(beta.patient.phone)}`)
      .set(app.auth(alfa.admin))
      .expect(200);
    expect((response.body as ListPatientsResponse).patients).toHaveLength(0);
  });

  it('GET /settings/channels e GET /operations/overview so enxergam A', async () => {
    const canais = await app.agent
      .get('/api/v1/settings/channels')
      .set(app.auth(alfa.admin))
      .expect(200);
    const equipe = (canais.body as ChannelSettingsResponse).team.map((m) => m.id).sort();
    expect(equipe).toEqual([alfa.admin.id, alfa.manager.id, alfa.attendant.id].sort());

    const operacao = await app.agent
      .get('/api/v1/operations/overview')
      .set(app.auth(alfa.manager))
      .expect(200);
    const overview = operacao.body as OperationOverviewResponse;
    expect(overview.workload.map((row) => row.userId)).not.toContain(beta.attendant.id);
    expect(overview.queue.items.map((item) => item.conversationId)).not.toContain(
      beta.conversation.id,
    );
    expect(overview.pendingDecisions.items.map((item) => item.proposalId)).not.toContain(
      beta.pendingProposal.id,
    );
    expect(JSON.stringify(overview)).not.toContain(BETA_SECRETS.patient);
  });

  it('GET /exams lista so o catalogo de A', async () => {
    const response = await app.agent.get('/api/v1/exams').set(app.auth(alfa.attendant)).expect(200);
    const body = response.body as ListExamsResponse;
    expect(body.exams.map((e) => e.id)).toEqual([alfa.exam.id]);
  });

  it('GET /insurances lista so os convenios de A', async () => {
    const response = await app.agent.get('/api/v1/insurances').set(app.auth(alfa.attendant)).expect(200);
    const body = response.body as { insurances: Array<{ id: string }> };
    expect(body.insurances.map((i) => i.id)).toEqual([alfa.insurance.id]);
  });

  it('GET /users lista so os usuarios de A', async () => {
    const response = await app.agent.get('/api/v1/users').set(app.auth(alfa.admin)).expect(200);
    const body = response.body as ListUsersResponse;
    expect(body.users.map((u) => u.id).sort()).toEqual(
      [alfa.admin.id, alfa.manager.id, alfa.attendant.id].sort(),
    );
  });

  it('GET /internal-chat/channels lista so os canais de A', async () => {
    const response = await app.agent
      .get('/api/v1/internal-chat/channels')
      .set(app.auth(alfa.attendant))
      .expect(200);
    const body = response.body as ListChannelsResponse;
    expect(body.channels.length).toBeGreaterThan(0);
    expect(body.channels.some((c) => c.id === beta.channel.id)).toBe(false);
  });

  it('filtro por id de recurso do tenant B volta vazio, nao 403', async () => {
    const porConversa = await app.agent
      .get(`/api/v1/proposals?conversationId=${beta.conversation.id}`)
      .set(app.auth(alfa.admin))
      .expect(200);
    expect((porConversa.body as ListProposalsResponse).proposals).toHaveLength(0);

    const porAutor = await app.agent
      .get(`/api/v1/proposals?createdBy=${beta.attendant.id}`)
      .set(app.auth(alfa.admin))
      .expect(200);
    expect((porAutor.body as ListProposalsResponse).proposals).toHaveLength(0);

    const auditoria = await app.agent
      .get(`/api/v1/audit?entityId=${beta.proposal.id}`)
      .set(app.auth(alfa.admin))
      .expect(200);
    expect((auditoria.body as ListAuditResponse).entries).toHaveLength(0);
  });

  it('busca textual pelo nome do paciente/exame de B nao acha nada', async () => {
    const exames = await app.agent
      .get(`/api/v1/exams?search=${encodeURIComponent(BETA_SECRETS.exam)}`)
      .set(app.auth(alfa.attendant))
      .expect(200);
    expect((exames.body as ListExamsResponse).exams).toHaveLength(0);

    const usuarios = await app.agent
      .get(`/api/v1/users?search=${encodeURIComponent(BETA_SECRETS.user)}`)
      .set(app.auth(alfa.admin))
      .expect(200);
    expect((usuarios.body as ListUsersResponse).users).toHaveLength(0);
  });

  it('analytics de A nao soma a receita de B', async () => {
    const headers = app.auth(alfa.manager);

    const conversao = await app.agent.get('/api/v1/analytics/conversion').set(headers).expect(200);
    const funil = conversao.body as FunnelReport;
    expect(funil.revenue).not.toBe(BETA_SECRETS.revenue);
    expect(funil.topPerformers.map((p) => p.userId)).not.toContain(beta.attendant.id);

    const pipeline = await app.agent.get('/api/v1/analytics/pipeline').set(headers).expect(200);
    expect((pipeline.body as PipelineSnapshot).totalValue).not.toBe(BETA_SECRETS.revenue);

    const time = await app.agent.get('/api/v1/analytics/team').set(headers).expect(200);
    const equipe = time.body as TeamReport;
    expect(equipe.members.map((m) => m.userId)).not.toContain(beta.attendant.id);
    expect(equipe.totals.revenue).not.toBe(BETA_SECRETS.revenue);

    // CRMLAB-83 (D-257): quem respondeu no Beta nao entra no ranking do Alfa.
    await db.withoutTenant((tx) =>
      tx.query(
        `INSERT INTO messages (tenant_id, conversation_id, sender_type, sender_id, content, status)
         VALUES ($1, $2, 'agent', $3, 'resposta beta', 'sent')`,
        [beta.tenant.id, beta.conversation.id, beta.attendant.id],
      ),
    );
    const resposta = await app.agent.get('/api/v1/analytics/response-time').set(headers).expect(200);
    const tempos = resposta.body as ResponseTimeReport;
    expect(tempos.responders.map((r) => r.responderId)).not.toContain(beta.attendant.id);
    expect(JSON.stringify(tempos)).not.toContain(BETA_SECRETS.user);
    // Controle positivo: no proprio Beta a resposta aparece.
    const doBeta = await app.agent
      .get('/api/v1/analytics/response-time')
      .set(app.auth(beta.manager))
      .expect(200);
    expect((doBeta.body as ResponseTimeReport).responders.map((r) => r.responderId)).toContain(beta.attendant.id);

    // CRMLAB-103 (D-279): lembrete vencido de proposta do Beta nao entra no Alfa.
    await db.withoutTenant((tx) =>
      tx.query(
        `INSERT INTO proposal_reminders (tenant_id, proposal_id, origin, due_date)
         VALUES ($1, $2, 'manual', DATE '2026-01-01')`,
        [beta.tenant.id, beta.proposal.id],
      ),
    );
    const lembretes = await app.agent.get('/api/v1/analytics/reminders').set(headers).expect(200);
    const doAlfa = lembretes.body as ProposalReminderReport;
    expect(doAlfa.rows.map((r) => r.userId)).not.toContain(beta.attendant.id);
    expect(doAlfa.total.overdueOpen).toBe(0);
    const lembretesBeta = await app.agent
      .get('/api/v1/analytics/reminders')
      .set(app.auth(beta.manager))
      .expect(200);
    expect((lembretesBeta.body as ProposalReminderReport).total.overdueOpen).toBe(1);
  });

  it('GET /themes/current devolve o tema do proprio tenant apos o admin de A trocar a cor', async () => {
    await app.agent
      .patch('/api/v1/themes/current')
      .set(app.auth(alfa.admin))
      .send({ accent: '#abcdef' })
      .expect(200);

    const deA = await app.agent.get('/api/v1/themes/current').set(app.auth(alfa.attendant)).expect(200);
    const deB = await app.agent.get('/api/v1/themes/current').set(app.auth(beta.attendant)).expect(200);

    const temaA = (deA.body as { theme: { accent: string } }).theme;
    const temaB = (deB.body as { theme: { accent: string } }).theme;
    expect(temaA.accent.toLowerCase()).toBe('#abcdef');
    expect(temaB.accent.toLowerCase()).not.toBe('#abcdef');
  });
});

// ---------------------------------------------------------------------------
// 3. platform_operator sem caminho para dado de laboratorio
// ---------------------------------------------------------------------------

describe('platform_operator nas rotas de laboratorio', () => {
  for (const route of LAB_ROUTES) {
    it(`${route.name} recusa o operador da plataforma`, async () => {
      const response = await call(route, alfa, app.auth(operator), alfa);

      expect(response.status).toBe(403);
      expect((response.body as ApiErrorBody).error.code).toBe('FORBIDDEN');
      // Nenhum dado de laboratorio no corpo do 403.
      expect(JSON.stringify(response.body)).not.toContain(alfa.conversation.patientName);
    });
  }

  it('o operador nao passa nem com id de recurso valido de um laboratorio', async () => {
    const headers = app.auth(operator);
    const alvos = [
      `/api/v1/conversations/${alfa.conversation.id}`,
      `/api/v1/proposals/${alfa.proposal.id}`,
      `/api/v1/internal-chat/channels/${alfa.channel.id}/messages`,
      `/api/v1/users/me`,
      `/api/v1/audit`,
    ];
    for (const alvo of alvos) {
      const response = await app.agent.get(alvo).set(headers);
      expect({ alvo, status: response.status }).toMatchObject({ alvo, status: 403 });
    }
  });
});

// ---------------------------------------------------------------------------
// 4. Sem token / token de tenant inexistente
// ---------------------------------------------------------------------------

describe('token', () => {
  it('toda rota de laboratorio exige token', async () => {
    for (const route of LAB_ROUTES) {
      // Sem token o limitador conta por IP (100/min): com mais de 100 rotas a
      // 101a chamada levava 429. Este caso prova autenticacao, nao o limite,
      // entao zera o contador antes de cada chamada (CRMLAB-89: 106 rotas).
      await app.cache.close();
      const request = app.agent[route.method](route.path(alfa));
      const response = await (route.body ? request.send(route.body(alfa)) : request);
      expect({ route: route.name, status: response.status }).toMatchObject({
        route: route.name,
        status: 401,
      });
    }
  });

  it('token assinado com tenant_id de B nao alcança dado de A', async () => {
    // O tenantId vem SEMPRE do token assinado (auth middleware): forjar o
    // header/query nao muda nada — quem manda e a claim.
    const comoB = app.auth({
      id: beta.attendant.id,
      tenantId: beta.tenant.id,
      role: 'admin',
      discountLimit: 100,
    });

    await app.agent.get(`/api/v1/conversations/${alfa.conversation.id}`).set(comoB).expect(404);
    await app.agent.get(`/api/v1/proposals/${alfa.proposal.id}`).set(comoB).expect(404);

    const lista = await app.agent.get('/api/v1/conversations?scope=all').set(comoB).expect(200);
    expect((lista.body as ListConversationsResponse).conversations.map((c) => c.id)).toEqual([
      beta.conversation.id,
    ]);
  });
});
