import type { IsoDate, IsoDateTime, PaginationMeta, PaginationQuery } from './api.types.js';
import type { StageAutomation } from './funnel-timer.types.js';
import type { LisBudgetValues } from './lis.types.js';
import type {
  ProposalReminder,
  ProposalReminderEntry,
  ProposalReminderFilter,
} from './proposal-reminder.types.js';

/** Os 6 estagios. BUSINESS_RULES.md §3. */
export type ProposalStatus =
  | 'novo_contato'
  | 'orcamento_enviado'
  | 'follow_up'
  | 'negociacao'
  | 'ganho'
  | 'perdido';

/** Motivos de perda. `horario_atendimento` entrou no CRMLAB-98 (D-268); `outro` fica por último. */
export type LossReason =
  | 'preco'
  | 'silencio'
  | 'exame_indisponivel'
  | 'prazo'
  | 'horario_atendimento'
  | 'outro';

export type ApprovalStatus = 'none' | 'pending' | 'approved' | 'rejected';

/**
 * De onde a proposta nasceu (CRMLAB-57, D-195). `crm`: montada pela atendente
 * a partir de uma conversa, com itens do catalogo. `bitlab`: nasceu sozinha do
 * orcamento do LIS (D-196) — sem conversa, sem itens, total = o do Bitlab.
 */
export type ProposalOrigin = 'crm' | 'bitlab';

export const PROPOSAL_ORIGINS: readonly ProposalOrigin[] = ['crm', 'bitlab'] as const;

export const PROPOSAL_STATUSES: readonly ProposalStatus[] = [
  'novo_contato',
  'orcamento_enviado',
  'follow_up',
  'negociacao',
  'ganho',
  'perdido',
] as const;

export const LOSS_REASONS: readonly LossReason[] = [
  'preco',
  'silencio',
  'exame_indisponivel',
  'prazo',
  'horario_atendimento',
  'outro',
] as const;

/** Estagios terminais: nenhuma transicao posterior (SERVICES.md §4). */
export const TERMINAL_STATUSES: readonly ProposalStatus[] = ['ganho', 'perdido'] as const;

/**
 * Estagios em que itens/desconto/medico solicitante podem ser editados via
 * `PATCH /proposals/:id/items` (CRMLAB-12, D-132). Fora daqui:
 * `PROPOSAL_EDIT_NOT_ALLOWED` (409). Front e back leem esta MESMA constante,
 * mesmo espirito de `ALLOWED_TRANSITIONS`.
 */
export const EDITABLE_STATUSES: readonly ProposalStatus[] = [
  'novo_contato',
  'orcamento_enviado',
] as const;

export function isProposalEditable(status: ProposalStatus): boolean {
  return EDITABLE_STATUSES.includes(status);
}

/**
 * Matriz de transicoes validas. WORKFLOWS.md §4.
 * Front e back leem DESTA constante — divergencia e impossivel por construcao.
 *
 * `orcamento_enviado`/`follow_up`/`negociacao` tambem voltam UM passo (D-105):
 * atendente clicou "Enviar orçamento" errado, ou a negociação esfriou e
 * precisa voltar para follow-up. `ganho`/`perdido` continuam TERMINAIS —
 * `ProposalService.updateStatus` recusa qualquer transição a partir deles
 * ANTES de consultar esta matriz (`isTerminal`), voltar não reabre proposta
 * fechada.
 */
export const ALLOWED_TRANSITIONS: Readonly<Record<ProposalStatus, readonly ProposalStatus[]>> = {
  novo_contato: ['orcamento_enviado', 'perdido'],
  orcamento_enviado: ['novo_contato', 'follow_up', 'negociacao', 'ganho', 'perdido'],
  follow_up: ['orcamento_enviado', 'negociacao', 'ganho', 'perdido'],
  negociacao: ['follow_up', 'ganho', 'perdido'],
  ganho: [],
  perdido: [],
} as const;

export function isTransitionAllowed(from: ProposalStatus, to: ProposalStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/**
 * Próximo estágio da sequência PRINCIPAL, sem pular (D-105) — o que o botão
 * "Avançar para X" do modal usa. Diferente de `ALLOWED_TRANSITIONS`, que
 * também permite pular estágios (ex: `orcamento_enviado` -> `ganho` direto,
 * pelo seletor "Mudar estágio"). Sem entrada para `novo_contato` (a
 * transição de saída dele é "Enviar orçamento", que já é seu próprio botão)
 * nem para `negociacao`/`ganho`/`perdido` (dali a decisão é Ganho ou
 * Perdido, com motivo — não um "próximo passo" automático).
 */
export const NEXT_STAGE: Readonly<Partial<Record<ProposalStatus, ProposalStatus>>> = {
  orcamento_enviado: 'follow_up',
  follow_up: 'negociacao',
};

/** Rotulos pt-BR dos estagios — unico lugar que os define. */
export const PROPOSAL_STATUS_LABELS: Readonly<Record<ProposalStatus, string>> = {
  novo_contato: 'Novo orçamento',
  orcamento_enviado: 'Orçamento enviado',
  follow_up: 'Follow-up',
  negociacao: 'Negociação',
  ganho: 'Ganho',
  perdido: 'Perdido',
};

export const LOSS_REASON_LABELS: Readonly<Record<LossReason, string>> = {
  preco: 'Preço',
  silencio: 'Silêncio',
  exame_indisponivel: 'Exame indisponível',
  prazo: 'Prazo',
  horario_atendimento: 'Horário de atendimento',
  outro: 'Outro',
};

export interface ProposalItem {
  id: string;
  examId: string;
  /** Snapshot do nome no momento da criacao (D-004). */
  examName: string;
  quantity: number;
  /** Snapshot do preco no momento da criacao (D-004). */
  unitPrice: number;
  /** Origem do `unitPrice`, snapshot no momento da criacao (Onda 7 — fallback nunca bloqueia). */
  priceSource: 'insurance' | 'private';
}

/** Última mensagem enviada por pessoa do laboratório na conversa da proposta (CRMLAB-217, D-348). */
export interface ProposalLastOutboundMessage {
  sentAt: IsoDateTime;
  /** Quem enviou. `null` = pelo celular do laboratório. */
  sentByName: string | null;
}

/** Proposta na listagem / pipeline. */
export interface Proposal {
  id: string;
  /** Numero sequencial POR TENANT, para rastreamento (citavel por telefone/WhatsApp). */
  proposalNumber: number;
  /** Origem (CRMLAB-57, D-195). Toda proposta anterior e `crm`. */
  origin: ProposalOrigin;
  /** `null` so na origem `bitlab` ainda sem conversa vinculada (D-195 item 1). */
  conversationId: string | null;
  /**
   * Nome do paciente: o da conversa; na origem `bitlab` sem conversa, o
   * `NM_PACIENTE` do orcamento do LIS (JOIN, nunca copiado — D-195 item 3).
   */
  patientName: string | null;
  status: ProposalStatus;
  discountPercent: number;
  /**
   * SEMPRE calculado pelo backend: de items + desconto na origem `crm` (D-003);
   * na origem `bitlab`, o total do orcamento do LIS (D-195 item 2).
   */
  totalPrice: number;
  /**
   * Responsavel. `null` so na origem `bitlab` sem atendente do LIS ligado a um
   * login (D-195 item 5) — e ai a proposta e visivel a todo o tenant (item 6).
   */
  createdBy: string | null;
  /** `''` quando `createdBy` e `null`. */
  createdByName: string;
  approvalStatus: ApprovalStatus;
  reasonLost: LossReason | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  closedAt: IsoDateTime | null;
  /** Convênio da proposta. `null` = particular (Onda 7). Imutável após a criação. */
  insuranceId: string | null;
  /**
   * Nº do orçamento no LIS, sem zeros à esquerda (CRMLAB-52, D-119). `null` = sem vínculo.
   * Escrito só por `PATCH /proposals/:id/lis-reference`.
   */
  lisBudgetNumber: string | null;
  /** Quando o LIS confirmou a requisição e isso fechou a proposta (selo "Conciliado"). */
  lisReconciledAt: IsoDateTime | null;
  /**
   * Requisição do orçamento vinculado (D-119 item 6). Na origem `bitlab` em
   * `novo_contato` e o selo "Pré-cadastro feito" (D-197). Subiu de
   * `ProposalDetail` para ca no CRMLAB-57.
   */
  lisRequisitionNumber: string | null;
  /** Data de emissão do orçamento vinculado no LIS, `YYYY-MM-DD` (D-110). JOIN com `lis_budgets`. */
  lisIssuedOn: IsoDate | null;
  /** `USUÁRIO` do orçamento vinculado no LIS, cru. JOIN com `lis_budgets`. */
  lisAttendantName: string | null;
  /**
   * Entrada no estágio atual: a última linha do histórico com esse estágio
   * (CRMLAB-59, D-207). Relógio do motor de tempo e do selo "Parado há N h".
   * Opcional no tipo (campo novo), sempre presente na resposta; `null` sem linha.
   */
  stageEnteredAt?: IsoDateTime | null;
  /**
   * Lembrete de contato ABERTO (CRMLAB-102, D-272), ou `null`. Opcional no
   * tipo (campo novo), sempre presente na resposta. Vencido = `isReminderDue`.
   */
  reminder?: ProposalReminder | null;
  /**
   * Última mensagem enviada ao paciente depois da criação da proposta
   * (CRMLAB-217, D-348). `null` = nenhuma, ou sem conversa vinculada.
   * Opcional no tipo (campo novo), sempre presente na resposta.
   */
  lastOutboundMessage?: ProposalLastOutboundMessage | null;
}

export interface ProposalStageHistoryEntry {
  status: ProposalStatus;
  changedAt: IsoDateTime;
  changedBy: string | null;
  changedByName: string | null;
  /**
   * Preenchido quando o motor de tempo moveu o cartão (CRMLAB-59, D-208) — e
   * então `changedBy` é `null`. Opcional no tipo, sempre presente na resposta.
   */
  automation?: StageAutomation | null;
}

export interface ProposalDetail extends Proposal {
  /** `''` quando nao ha conversa (origem `bitlab`, D-195). */
  patientPhone: string;
  items: ProposalItem[];
  /** Soma dos itens antes do desconto — derivado, exposto por conveniencia de exibicao. */
  subtotal: number;
  approvedBy: string | null;
  approvedByName: string | null;
  approvedAt: IsoDateTime | null;
  rejectionReason: string | null;
  sentAt: IsoDateTime | null;
  history: ProposalStageHistoryEntry[];
  /**
   * Medico solicitante (indicacao clinica), texto livre (CRMLAB-9). `null` =
   * nenhum medico informado — inclusive em toda proposta criada antes desta
   * mudanca. Sem cadastro/autocomplete de medicos. Editavel via
   * `PATCH /proposals/:id/items` enquanto a proposta estiver em
   * `novo_contato`/`orcamento_enviado` (CRMLAB-12, D-132) — `insuranceId`
   * continua imutavel.
   */
  requestingDoctor: string | null;
  /**
   * Médico do cadastro (CRMLAB-188, D-328) — base da curva ABC. `null` = sem
   * vínculo (o texto `requestingDoctor` continua valendo para exibição).
   * Opcional no tipo (campo novo), sempre presente na resposta.
   */
  doctorId?: string | null;
  /** Nome do médico vinculado (JOIN). `null` sem vínculo. */
  doctorName?: string | null;
  /** Espelho do orçamento do LIS vinculado (CRMLAB-52, D-119 item 6). `null` até existir. */
  lisPaidValue: number | null;
  /** `YYYY-MM-DD` (D-110). */
  lisPaidOn: IsoDate | null;
  /**
   * Bruto, desconto, acréscimo e líquido do orçamento do LIS vinculado, no
   * convênio principal (CRMLAB-114, D-278). `null` sem vínculo ou com o
   * orçamento ainda não importado. Opcional no tipo, sempre presente na resposta.
   */
  lisBudgetValues?: LisBudgetValues | null;
  /**
   * Todos os lembretes da proposta, do mais antigo para o mais novo
   * (CRMLAB-102, D-272). Opcional no tipo, sempre presente na resposta.
   */
  reminders?: ProposalReminderEntry[];
}

export interface CreateProposalItemInput {
  examId: string;
  quantity: number;
}

/** O cliente NUNCA envia precos nem totalPrice (FRONTEND_BACKEND.md §5). */
export interface CreateProposalRequest {
  conversationId: string;
  items: CreateProposalItemInput[];
  discountPercent?: number;
  /** Convênio da proposta. `null`/ausente = particular (Onda 7). Imutável após a criação —
   * `PATCH` não permite trocar (re-precificaria itens com snapshot, D-004). */
  insuranceId?: string | null;
  /**
   * Médico solicitante, texto livre (CRMLAB-9). Opcional — `null`/ausente/string
   * vazia = nenhum médico informado. Sem cadastro/autocomplete de médicos.
   * Imutável após a criação, mesma convenção de `insuranceId`.
   */
  requestingDoctor?: string | null;
  /**
   * Médico do cadastro (CRMLAB-188, D-328): ATIVO e do mesmo laboratório, senão
   * `VALIDATION_ERROR` em `doctorId`. Com `doctorId` e sem `requestingDoctor`,
   * o texto recebe o nome do médico.
   */
  doctorId?: string | null;
}

/**
 * `POST /proposals` devolve `ProposalDetail` cru. Onda 7 removeu o campo
 * `message` opcional (texto de UX pt-BR do backend) — i18n é do frontend, e
 * `approvalStatus` já diz o que houve (mesma razão de `PATCH .../approve` e
 * `.../reject`, Onda 6).
 */
export type CreateProposalResponse = ProposalDetail;

export interface UpdateProposalStatusRequest {
  status: ProposalStatus;
  reasonLost?: LossReason;
}

/** `PATCH /proposals/:id/lis-reference` (CRMLAB-52, D-119). `null` desfaz o vínculo. */
export interface UpdateProposalLisReferenceRequest {
  lisBudgetNumber: string | null;
}

export interface UpdateProposalDiscountRequest {
  discountPercent: number;
}

/**
 * `PATCH /proposals/:id/items` (CRMLAB-12, D-132). Substitui a lista de itens
 * inteira (mesmo shape de `POST /proposals` — precos sempre resolvidos pelo
 * catalogo, nunca recebidos do cliente) e, opcionalmente, desconto e medico
 * solicitante na mesma chamada. `insuranceId` NAO entra aqui: continua
 * imutavel apos a criacao (D-082).
 *
 * So aceito com a proposta em `novo_contato`/`orcamento_enviado` —
 * `PROPOSAL_EDIT_NOT_ALLOWED` (409) fora disso.
 */
export interface UpdateProposalItemsRequest {
  items: CreateProposalItemInput[];
  discountPercent?: number;
  requestingDoctor?: string | null;
  /** Ausente = mantém; `null` = desvincula (CRMLAB-188). Trocar exige médico ATIVO. */
  doctorId?: string | null;
}

/**
 * Devolve o `ProposalDetail` inteiro (nao projecao parcial): itens, total,
 * desconto, alcada e medico solicitante podem mudar juntos nesta chamada.
 */
export type UpdateProposalItemsResponse = ProposalDetail;

/**
 * `POST /proposals/:id/send` (CRMLAB-58, D-200/D-201) — "Enviar orçamento" do
 * cartão de origem `bitlab`. `message` e o texto que a atendente revisou (a
 * tela monta pelo modelo das Regras). Resposta: `ProposalDetail`.
 */
export interface SendProposalRequest {
  conversationId: string;
  /** 1..4000 depois do `trim`. */
  message: string;
}

/** `POST /proposals/:id/resend` (D-202 item 1). Resposta `201`: a `Message` criada. */
export interface ResendProposalMessageRequest {
  message: string;
}

/** `PATCH /proposals/:id/conversation` (D-202 item 2). Resposta: `ProposalDetail`. */
export interface UpdateProposalConversationRequest {
  conversationId: string;
}

/** `PATCH /proposals/:id/responsible` (D-202 item 3). Resposta: `ProposalDetail`. */
export interface UpdateProposalResponsibleRequest {
  userId: string;
}

/** Tamanho maximo da mensagem de envio — o mesmo de `POST /conversations/:id/messages`. */
export const SEND_PROPOSAL_MESSAGE_MAX = 4000;

/** Estagios em que "Reenviar mensagem" existe (D-202 item 1). */
export const RESEND_PROPOSAL_STATUSES: readonly ProposalStatus[] = [
  'orcamento_enviado',
  'follow_up',
  'negociacao',
] as const;

export interface RejectProposalRequest {
  reason: string;
}

export interface ListProposalsQuery extends PaginationQuery {
  /** Lista separada por virgula na query string. */
  status?: string;
  conversationId?: string;
  /**
   * Propostas do paciente (via `conversations.patient_id`). E como a ficha do
   * paciente lista as propostas dele — sem endpoint proprio, reusando a
   * visibilidade por papel de D-042 (D-060).
   */
  patientId?: string;
  createdBy?: string;
  startDate?: string;
  endDate?: string;
  /** Busca por nome do paciente (`conversations.patient_name`), case-insensitive. */
  search?: string;
  /**
   * Lembrete de contato (CRMLAB-102, D-272): `due` = aberto e vencido (o filtro
   * "Com lembrete"); `open` = qualquer lembrete aberto.
   */
  reminder?: ProposalReminderFilter;
  /**
   * `true` = so propostas sem conversa vinculada (cartoes do Bitlab ainda nao
   * enviados). Lista do "Vincular orcamento" do Atendimento (CRMLAB-129, D-298).
   */
  withoutConversation?: boolean;
}

export interface ListProposalsResponse {
  proposals: Proposal[];
  pagination: PaginationMeta;
}

/**
 * Calculo canonico do total. BUSINESS_RULES.md §1.
 * Backend e frontend chamam ESTA funcao — um numero, uma origem.
 */
export function calculateSubtotal(items: Array<{ unitPrice: number; quantity: number }>): number {
  const cents = items.reduce(
    (sum, item) => sum + Math.round(item.unitPrice * 100) * item.quantity,
    0,
  );
  return cents / 100;
}

/**
 * `123` -> `"#000123"` — 6 digitos com zero a esquerda: citavel por telefone
 * sem ambiguidade, e do mesmo jeito que numero de nota/pedido.
 */
export function formatProposalNumber(proposalNumber: number): string {
  return `#${String(proposalNumber).padStart(6, '0')}`;
}

export function calculateTotal(
  items: Array<{ unitPrice: number; quantity: number }>,
  discountPercent: number,
): number {
  const subtotalCents = Math.round(calculateSubtotal(items) * 100);
  const totalCents = Math.round(subtotalCents * (1 - discountPercent / 100));
  return totalCents / 100;
}
