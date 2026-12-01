/**
 * ConversationService — SERVICES.md §2.
 *
 * ============================================================================
 * DUAS CAMADAS DE RECORTE, NAO UMA
 * ============================================================================
 * O RLS (`db.withTenant`) resolve o isolamento ENTRE laboratorios. Ele nao diz
 * nada sobre quem, DENTRO do laboratorio, pode ver o que. Essa segunda camada e
 * regra de negocio e mora aqui:
 *
 *   atendente  -> as conversas atribuidas a ele + a fila nao atribuida
 *   gestor/adm -> todas as conversas do tenant
 *
 * LER conversa de outro ATENDENTE do mesmo tenant devolve `NOT_FOUND`, nao
 * `FORBIDDEN`: 403 confirmaria que aquele id existe (CLAUDE.md regra 8).
 *
 * A unica excecao e `assign`: quem clicou "Assumir" um segundo tarde demais
 * recebe `CONVERSATION_ALREADY_ASSIGNED` com o nome de quem pegou, porque essa
 * e a informacao que a tela precisa mostrar — e a conversa estava visivel para
 * ele (na fila livre) ate o instante anterior.
 *
 * ============================================================================
 * COUNTS DOS CHIPS (BUSINESS_RULES §5)
 * ============================================================================
 * `counts.mine` e `counts.unassigned` sao os numeros de "Minhas N" e "Nao
 * atribuidas N" da tela de Atendimento. Saem do MESMO `SELECT` da listagem, via
 * `COUNT(*) FILTER (...)` — nunca de contador mantido a parte, que e exatamente
 * o que "um numero, uma origem" proibe.
 *
 * ============================================================================
 * CORRIDA DE ATRIBUICAO
 * ============================================================================
 * Duas pessoas clicam "Assumir" no mesmo instante. Quem decide e o banco:
 * `UPDATE ... WHERE assigned_to IS NULL`. Quem afetar 0 linhas perdeu e recebe
 * `CONVERSATION_ALREADY_ASSIGNED` (409) com `details: { assignedTo,
 * assignedToName }` — o frontend mostra "Ana ja assumiu esta conversa".
 *
 * Isso e mais forte que o lock otimista por `updated_at` sugerido em
 * SERVICES.md §2: nao existe leitura previa cujo valor possa envelhecer entre o
 * SELECT e o UPDATE. A condicao esta na propria escrita.
 *
 * ============================================================================
 * TRANSFERENCIA (WORKFLOWS §5)
 * ============================================================================
 * Reatribuir uma conversa JA atribuida gera a mensagem de sistema "Conversa
 * transferida de A para B" e nao apaga nada: o historico inteiro continua
 * visivel para quem recebe.
 *
 * ============================================================================
 * ENCERRAR / REABRIR (D-174)
 * ============================================================================
 * `active | closed`. Encerrar e reativar pelo PATCH: so a dona, gestor ou
 * admin — `FORBIDDEN` para quem enxerga a conversa mas nao e dona (fila livre
 * inclusive). Encerrar mantem a dona e grava "Atendimento encerrado por X".
 * Reabre sozinha: paciente escreveu (`MessageService.createFromPatient`, fila
 * livre) ou atendimento manual no mesmo telefone (`createManual`, para quem
 * cadastrou).
 *
 * ============================================================================
 * PARTICIPANTES (D-263)
 * ============================================================================
 * Colega chamada para dentro da conversa sem virar dona. Ela VE a conversa
 * (`canSee`) mesmo sendo atendente, e responder nao transfere. Adicionar e
 * remover: dona, gestor ou admin; a participante sai sozinha. Enquanto houver
 * participante, a conversa nao encerra nem volta para a fila: a dona transfere
 * para a participante, que vira dona e sai da lista (`setAssignee`).
 */
import type {
  Conversation,
  ConversationAssignee,
  ConversationDetail,
  CreateConversationRequest,
  ConversationStatus,
  ListConversationsQuery,
  ListConversationsResponse,
  ConversationUnreadCountResponse,
  Message,
  PaginationMeta,
  SearchMessagesQuery,
  SearchMessagesResponse,
  OpenWhatsAppConversationRequest,
  StartWhatsAppConversationRequest,
  StartWhatsAppConversationResponse,
  UpdateConversationRequest,
} from '@crm-lab/shared';
import { normalizeBrazilianPhone } from '@crm-lab/shared';
import type { DbClient } from '../db/types.js';
import type { TenantContext } from '../http/context.js';
import { BusinessError, isBusinessError, notFound } from '../http/errors.js';
import type { AuditService } from './audit.service.js';
import { claimFreeConversation } from './conversation-claim.js';
import type { MessageService } from './message.service.js';
import { toSearchTsQuery } from '../repositories/message.repository.js';
import {
  isConversationSortBy,
  phoneDigits,
  type ConversationListCriteria,
  type ConversationRepository,
  type ConversationSortBy,
  type SortOrder,
} from '../repositories/conversation.repository.js';
import * as userRepo from '../repositories/user.repository.js';

export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;
/**
 * Teto de `page` (Onda 7, pendencia mecanica — mesmo motivo de
 * `proposal.service.ts`). Sem ele, `?page=9007199254740991` produz um
 * `OFFSET` absurdo na consulta.
 */
export const MAX_PAGE = 10_000;
/** Teto da lista de `GET /conversations/assignees` — equipe de laboratorio. */
export const MAX_ASSIGNEES = 200;
/** Busca nas mensagens (D-228): padrao e teto de `limit`. */
export const DEFAULT_SEARCH_LIMIT = 20;
export const MAX_SEARCH_LIMIT = 100;
export const DEFAULT_SORT_BY: ConversationSortBy = 'lastMessageAt';
export const DEFAULT_ORDER: SortOrder = 'desc';

/**
 * Telefone digitado a mao -> o mesmo formato que o webhook grava (`+5548...`).
 *
 * Sem isto o dedupe por telefone erraria justamente onde ele importa: o
 * atendente digita "(48) 99999-1234" (11 digitos) para um paciente que ja
 * conversa pelo WhatsApp como "+5548999991234" (13) — `selectByPhone` compara
 * digito a digito e criaria uma SEGUNDA conversa e um segundo paciente.
 * rangel: +55 fixo — produto pt-BR, tenant unico pais. Vira coluna do tenant
 * quando existir laboratorio fora do Brasil.
 */
function toE164(phone: string): string {
  const digits = phoneDigits(phone);
  return digits.length <= 11 ? `+55${digits}` : `+${digits}`;
}

/** Papeis que enxergam TODAS as conversas do laboratorio. */
const SUPERVISOR_ROLES = ['manager', 'admin'] as const;

function isSupervisor(ctx: TenantContext): boolean {
  return ctx.role === 'manager' || ctx.role === 'admin';
}

/** `userId` participa da conversa (D-263)? */
export function isParticipant(conversation: Conversation, userId: string): boolean {
  return conversation.participants?.some((p) => p.id === userId) ?? false;
}

/**
 * Encerrar e devolver para a fila exigem conversa sem participante (D-263
 * itens 3 e 8): a dona transfere para a participante antes.
 */
function assertNoParticipants(conversation: Conversation): void {
  if ((conversation.participants?.length ?? 0) > 0) {
    throw new BusinessError('CONFLICT', { reason: 'has_participants' });
  }
}

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(Number(value))) return fallback;
  return Math.min(Math.max(Math.trunc(Number(value)), min), max);
}

/** Query string -> criterio normalizado (com a visibilidade ja resolvida). */
export function toCriteria(
  ctx: TenantContext,
  filters: ListConversationsQuery,
): ConversationListCriteria {
  const sortBy =
    filters.sortBy !== undefined && isConversationSortBy(filters.sortBy)
      ? filters.sortBy
      : DEFAULT_SORT_BY;
  const search = filters.search?.trim();
  return {
    visibleTo: isSupervisor(ctx) ? null : ctx.userId,
    userId: ctx.userId,
    scope: filters.scope ?? 'all',
    ...(filters.unread === true ? { unread: true } : {}),
    ...(filters.status !== undefined ? { status: filters.status } : {}),
    ...(search !== undefined && search.length > 0 ? { search } : {}),
    page: clampInt(filters.page, DEFAULT_PAGE, 1, MAX_PAGE),
    limit: clampInt(filters.limit, DEFAULT_LIMIT, 1, MAX_LIMIT),
    sortBy,
    order: filters.order === 'asc' ? 'asc' : DEFAULT_ORDER,
  };
}

function paginationOf(criteria: ConversationListCriteria, total: number): PaginationMeta {
  return {
    page: criteria.page,
    limit: criteria.limit,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / criteria.limit),
  };
}

export interface ConversationServiceDeps {
  db: DbClient;
  conversations: ConversationRepository;
  messages: MessageService;
  audit: AuditService;
}

/** Recusas da pre-checagem do envio que levam `conversationId` na Nova conversa. */
const PRECHECK_CODES: ReadonlySet<string> = new Set([
  'CHANNEL_CLOUD_API_NOT_CONFIGURED',
  'CHANNEL_CLOUD_API_UNAVAILABLE',
  'WHATSAPP_WINDOW_CLOSED',
]);

export class ConversationService {
  private readonly db: DbClient;
  private readonly repository: ConversationRepository;
  private readonly messages: MessageService;
  private readonly audit: AuditService;

  constructor(deps: ConversationServiceDeps) {
    this.db = deps.db;
    this.repository = deps.conversations;
    this.messages = deps.messages;
    this.audit = deps.audit;
  }

  /** Listagem paginada + os counts dos chips, do mesmo `SELECT`. */
  async list(
    ctx: TenantContext,
    filters: ListConversationsQuery = {},
  ): Promise<ListConversationsResponse> {
    const criteria = toCriteria(ctx, filters);
    const page = await this.repository.list(ctx.tenantId, criteria);
    return {
      conversations: page.rows,
      pagination: paginationOf(criteria, page.total),
      counts: page.counts,
    };
  }

  /**
   * Conversas ativas com mensagem nao lida que o usuario enxerga — o numero do
   * item "Atendimento" da barra lateral (CRMLAB-112, D-277; conta conversas
   * desde o CRMLAB-202, D-339). O campo segue `unreadMessages` por compatibilidade.
   */
  async unreadCount(ctx: TenantContext): Promise<ConversationUnreadCountResponse> {
    const unreadMessages = await this.repository.countUnreadConversations(
      ctx.tenantId,
      isSupervisor(ctx) ? null : ctx.userId,
    );
    return { unreadMessages };
  }

  /**
   * Uma conversa. Inexistente, de outro tenant OU nao encerrada de outro
   * atendente => 404. Os tres casos respondem igual de proposito: a resposta
   * nao pode diferenciar "nao existe" de "existe e nao e sua". Encerrada e
   * visivel para todas (D-273).
   */
  async getById(ctx: TenantContext, id: string): Promise<ConversationDetail> {
    const conversation = await this.repository.findById(ctx.tenantId, id);
    if (!conversation || !this.canSee(ctx, conversation)) {
      throw notFound({ resource: 'conversation', id });
    }
    return conversation;
  }

  /**
   * Recorte das rotas de ENVIO (mensagem e anexo). Igual a `getById`, mas a
   * conversa ENCERRADA reabre antes, atribuida a quem vai enviar — de quem quer
   * que fosse (D-273, revisa o 409 `CONVERSATION_ARCHIVED` do D-174). Mesma
   * reabertura do atendimento manual (`reopenManually`): audit + "Atendimento
   * reaberto por <nome>".
   *
   * Perdeu a corrida (o paciente ou outra atendente reabriu no mesmo instante)
   * e a conversa ficou fora do recorte de quem envia: o 409 do D-215, como na
   * fila livre — nada sai para o paciente.
   */
  async openForReply(ctx: TenantContext, id: string): Promise<ConversationDetail> {
    const conversation = await this.getById(ctx, id);
    if (conversation.status !== 'closed') return conversation;
    const reopened = await this.reopenManually(ctx, conversation);
    if (!this.canWork(ctx, reopened)) {
      throw new BusinessError('CONVERSATION_ALREADY_ASSIGNED', {
        assignedTo: reopened.assignedTo,
        assignedToName: reopened.assignedToName,
      });
    }
    return reopened;
  }

  /**
   * Ponto de entrada do webhook (WORKFLOWS §1): acha a conversa do telefone ou
   * cria uma nova, ja na fila nao atribuida.
   *
   * A conversa nasce JA LIGADA ao paciente (`conversations.patient_id`, D-059):
   * o repositorio cria/reaproveita a linha de `patients` dentro da MESMA
   * transacao. Chamar o `PatientService` daqui abriria uma segunda transacao
   * (D-008: o driver de teste tem uma conexao so), entao a ligacao mora no
   * repositorio — ver `conversation.repository.findOrCreateByPhone`.
   *
   * Recebe `tenantId` e nao `TenantContext` porque quem chama e o canal
   * externo, sem usuario logado — a assinatura de SERVICES.md §2.
   */
  async findOrCreateByPhone(
    tenantId: string,
    phone: string,
    patientName?: string | null,
  ): Promise<ConversationDetail> {
    const found = await this.repository.findOrCreateByPhone(tenantId, {
      patientPhone: phone,
      patientName: patientName ?? null,
      channel: 'whatsapp',
    });
    const { created } = found;
    let conversation = found.conversation;
    if (created) {
      await this.audit.log({
        tenantId,
        userId: null,
        action: 'create_conversation',
        entityType: 'conversation',
        entityId: conversation.id,
        newValues: { patientPhone: conversation.patientPhone, channel: conversation.channel },
      });
    } else if (conversation.channel !== 'whatsapp') {
      // CRMLAB-148 (D-320): o numero ja tinha conversa `direct`/`web`/`sms`.
      // A mensagem chegou pelo WhatsApp, entao a conversa PASSA a `whatsapp`
      // (como a Nova conversa, D-175) — senao a resposta nao sairia para o
      // gateway. Um telefone continua com uma conversa so (D-072/D-176).
      const previous = conversation.channel;
      conversation =
        (await this.repository.setChannel(tenantId, conversation.id, 'whatsapp')) ?? conversation;
      await this.audit.log({
        tenantId,
        userId: null,
        action: 'update_conversation_channel',
        entityType: 'conversation',
        entityId: conversation.id,
        oldValues: { channel: previous },
        newValues: { channel: 'whatsapp' },
      });
    }
    return conversation;
  }

  /**
   * Atendimento que NAO veio do WhatsApp: ligacao, balcao, site
   * (API_CONTRACTS.md §2, PAGES.md §5).
   *
   * Mesmo caminho do webhook — `findOrCreateByPhone` dedupe por telefone e liga
   * o cadastro de `patients` na MESMA transacao (D-059) —, com duas diferencas:
   * o canal vem do formulario e a conversa nasce ATRIBUIDA a quem cadastrou.
   */
  async createManual(
    ctx: TenantContext,
    dto: CreateConversationRequest,
  ): Promise<ConversationDetail> {
    const found = await this.repository.findOrCreateByPhone(ctx.tenantId, {
      patientPhone: toE164(dto.patientPhone),
      patientName: dto.patientName ?? null,
      patientEmail: dto.patientEmail ?? null,
      channel: dto.channel,
      assignedTo: ctx.userId,
    });
    const { created } = found;
    let conversation = found.conversation;

    // Conversa ENCERRADA naquele telefone (D-174): o atendimento novo reabre e
    // e de quem cadastrou, qualquer que fosse a dona antiga. Perdeu a corrida
    // (o paciente reabriu no mesmo instante)? Segue com o estado relido.
    if (!created && conversation.status === 'closed') {
      conversation = await this.reopenManually(ctx, conversation);
    }

    // Telefone que ja e de OUTRO atendente. Nao rouba a conversa, e tambem nao
    // devolve 404 como `getById`: aqui o 404 mandaria o atendente montar um
    // orcamento numa conversa que ele nao consegue abrir. O 409 diz de quem e —
    // a mesma informacao que a corrida de "Assumir" mostra.
    if (!created && !this.canWork(ctx, conversation)) {
      throw new BusinessError('CONVERSATION_ALREADY_ASSIGNED', {
        assignedTo: conversation.assignedTo,
        assignedToName: conversation.assignedToName,
      });
    }

    if (created) {
      await this.audit.record(ctx, {
        action: 'create_conversation',
        entityType: 'conversation',
        entityId: conversation.id,
        newValues: { patientPhone: conversation.patientPhone, channel: conversation.channel },
      });
    }
    return conversation;
  }

  /**
   * "Conversar" do cartao de contato (`POST /conversations/whatsapp/open`,
   * CRMLAB-70, D-236 item 7): abre a conversa que JA existe com o numero, sem
   * enviar nada e sem criar. Mesmo casamento de telefone do
   * `findOrCreateByPhone` (D-176), recortado pelo tenant (RLS).
   *
   * Encerrada reabre para quem pediu — o que `createManual` e `startWhatsApp`
   * ja fazem com numero encerrado (D-174). De outra atendente: o mesmo 409 da
   * Nova conversa. Fila livre abre sem mudar de dona (nao ha resposta, D-215).
   */
  async openWhatsApp(
    ctx: TenantContext,
    dto: OpenWhatsAppConversationRequest,
  ): Promise<ConversationDetail> {
    const phone = normalizeBrazilianPhone(dto.phone);
    if (phone === null) {
      throw new BusinessError('VALIDATION_ERROR', {
        fields: { phone: 'Telefone invalido: informe DDD + numero' },
      });
    }
    const found = await this.repository.findByPhone(ctx.tenantId, phone);
    if (!found) throw notFound({ resource: 'conversation' });

    let conversation = found;
    if (conversation.status === 'closed') {
      conversation = await this.reopenManually(ctx, conversation);
    }
    if (!this.canWork(ctx, conversation)) {
      throw new BusinessError('CONVERSATION_ALREADY_ASSIGNED', {
        assignedTo: conversation.assignedTo,
        assignedToName: conversation.assignedToName,
      });
    }
    return conversation;
  }

  /**
   * Botao "Nova conversa" (`POST /conversations/whatsapp`, CRMLAB-50, D-175):
   * a PRIMEIRA mensagem de WhatsApp para um numero.
   *
   * Nao duplica: o mesmo `findOrCreateByPhone` do webhook e de `createManual`
   * reaproveita conversa e paciente do numero (com a variante do nono digito,
   * D-176). Numero novo nasce no canal `whatsapp`, atribuido a quem enviou e
   * sem nome — como o numero desconhecido que escreve sem nome de perfil.
   * Conversa existente segue as regras de `createManual` (reabre a encerrada,
   * 409 para a ativa de outro atendente) e, se for de outro canal, passa a
   * `whatsapp` — senao `createFromAgent` nao manda para o gateway.
   *
   * O envio e o de sempre (`MessageService.createFromAgent`): falha do canal
   * deixa a mensagem `failed` e a conversa criada; o 502 ganha
   * `conversationId` para a tela abrir a conversa mesmo assim.
   */
  async startWhatsApp(
    ctx: TenantContext,
    dto: StartWhatsAppConversationRequest,
  ): Promise<StartWhatsAppConversationResponse> {
    const phone = normalizeBrazilianPhone(dto.phone);
    if (phone === null) {
      throw new BusinessError('VALIDATION_ERROR', {
        fields: { phone: 'Telefone invalido: informe DDD + numero' },
      });
    }
    // D-309: modelo conferido antes de criar a conversa (numero novo nao fica vazio).
    if (dto.template) await this.messages.assertTemplateSendable(ctx.tenantId, dto.template);

    const found = await this.repository.findOrCreateByPhone(ctx.tenantId, {
      patientPhone: phone,
      patientName: null,
      channel: 'whatsapp',
      assignedTo: ctx.userId,
    });
    const { created } = found;
    let conversation = found.conversation;

    // Conversa que ja existia: credencial e janela ANTES de reabrir a encerrada
    // ou trocar o canal — recusa sem efeito (D-308, D-310 item 2). Numero novo
    // nasce aqui mesmo e cai no envio abaixo (a conversa fica criada, vazia).
    // Ativa de outro atendente: o 409 de dono vem primeiro (sem efeito) — quem
    // nao pode trabalhar a conversa nao recebe o `conversationId` dela.
    if (!created && conversation.status !== 'closed' && !this.canWork(ctx, conversation)) {
      throw new BusinessError('CONVERSATION_ALREADY_ASSIGNED', {
        assignedTo: conversation.assignedTo,
        assignedToName: conversation.assignedToName,
      });
    }
    if (!created) {
      try {
        await this.messages.assertSendableAsWhatsApp(ctx.tenantId, conversation, {
          template: dto.template ?? null,
        });
      } catch (err) {
        if (isBusinessError(err) && PRECHECK_CODES.has(err.code)) {
          throw new BusinessError(err.code, {
            ...err.details,
            conversationId: conversation.id,
            created: false,
          });
        }
        throw err;
      }
    }

    if (!created && conversation.status === 'closed') {
      conversation = await this.reopenManually(ctx, conversation);
    }
    if (!created && !this.canWork(ctx, conversation)) {
      throw new BusinessError('CONVERSATION_ALREADY_ASSIGNED', {
        assignedTo: conversation.assignedTo,
        assignedToName: conversation.assignedToName,
      });
    }

    if (created) {
      await this.audit.record(ctx, {
        action: 'create_conversation',
        entityType: 'conversation',
        entityId: conversation.id,
        newValues: { patientPhone: conversation.patientPhone, channel: conversation.channel },
      });
    } else if (conversation.channel !== 'whatsapp') {
      const previous = conversation.channel;
      conversation =
        (await this.repository.setChannel(ctx.tenantId, conversation.id, 'whatsapp')) ??
        conversation;
      await this.audit.record(ctx, {
        action: 'update_conversation_channel',
        entityType: 'conversation',
        entityId: conversation.id,
        oldValues: { channel: previous },
        newValues: { channel: 'whatsapp' },
      });
    }

    let message: Message;
    try {
      message = await this.messages.createFromAgent(
        ctx.tenantId,
        conversation.id,
        ctx.userId,
        dto.template ? { template: dto.template } : { content: dto.content ?? '', messageType: 'text' },
      );
    } catch (err) {
      // Limite de primeiros contatos (D-306 item 5): a conversa criada fica, e a
      // tela abre ela mesmo sem a mensagem.
      if (
        isBusinessError(err) &&
        (err.code === 'FIRST_CONTACT_LIMIT_REACHED' || err.code === 'WHATSAPP_WINDOW_CLOSED')
      ) {
        throw new BusinessError(err.code, {
          ...err.details,
          conversationId: conversation.id,
          created,
        });
      }
      // D-308: a conversa ja existe; a tela precisa do id para abri-la.
      if (
        isBusinessError(err) &&
        (err.code === 'CHANNEL_CLOUD_API_NOT_CONFIGURED' || err.code === 'CHANNEL_CLOUD_API_UNAVAILABLE')
      ) {
        throw new BusinessError(err.code, {
          ...err.details,
          conversationId: conversation.id,
          created,
        });
      }
      if (isBusinessError(err) && err.code === 'MESSAGE_SEND_FAILED') {
        throw new BusinessError('MESSAGE_SEND_FAILED', {
          ...err.details,
          conversationId: conversation.id,
        });
      }
      throw err;
    }

    // Relida depois do envio: a previa e o `lastMessageAt` ja trazem a mensagem.
    const fresh = await this.repository.findById(ctx.tenantId, conversation.id);
    return { conversation: fresh ?? conversation, message };
  }

  /**
   * Assume, transfere ou devolve a conversa para a fila.
   *
   * - fila livre  -> `UPDATE ... WHERE assigned_to IS NULL` decide a corrida
   * - ja atribuida -> so o proprio dono, gestor ou admin transferem; qualquer
   *   outro recebe `CONVERSATION_ALREADY_ASSIGNED`
   * - transferencia gera a mensagem de sistema de WORKFLOWS §5
   */
  async assign(
    ctx: TenantContext,
    id: string,
    userId: string | null,
  ): Promise<ConversationDetail> {
    const current = await this.repository.findById(ctx.tenantId, id);
    if (!current) throw notFound({ resource: 'conversation', id });

    // Aqui o recorte por papel NAO vira 404: quem tentou assumir uma conversa
    // que outra pessoa acabou de pegar precisa saber DE QUEM ela e — e o que
    // `CONVERSATION_ALREADY_ASSIGNED` carrega em `details`. Quem cuida disso e
    // `assertCanReassign`, chamado nos dois ramos que reatribuem.
    const target = userId === null ? null : await this.requireTenantUser(ctx.tenantId, userId);

    // --- devolver para a fila -------------------------------------------------
    if (target === null) {
      this.assertCanReassign(ctx, current);
      // Fila livre nao tem participante (D-263 item 8).
      assertNoParticipants(current);
      const released = await this.repository.setAssignee(ctx.tenantId, id, null);
      if (!released) throw notFound({ resource: 'conversation', id });
      await this.recordAssignment(ctx, current, released);
      if (current.assignedTo !== null) {
        await this.messages.createSystemEvent(
          ctx.tenantId,
          id,
          `Conversa devolvida para a fila por ${current.assignedToName ?? 'um atendente'}`,
        );
      }
      return released;
    }

    // --- ja e do proprio alvo: idempotente -----------------------------------
    if (current.assignedTo === target.id) return current;

    // --- fila livre: a corrida e decidida pelo banco -------------------------
    if (current.assignedTo === null) {
      // Mesmo claim de quem assume respondendo (CRMLAB-75, D-215).
      const { conversation, claimed } = await claimFreeConversation(
        this.repository,
        ctx.tenantId,
        id,
        target.id,
      );
      if (claimed) await this.recordAssignment(ctx, current, conversation);
      return conversation;
    }

    // --- transferencia (WORKFLOWS §5) ----------------------------------------
    this.assertCanReassign(ctx, current);
    const transferred = await this.repository.setAssignee(ctx.tenantId, id, target.id);
    if (!transferred) throw notFound({ resource: 'conversation', id });

    await this.recordAssignment(ctx, current, transferred);
    // O historico NAO e tocado: quem recebe ve a conversa inteira.
    await this.messages.createSystemEvent(
      ctx.tenantId,
      id,
      `Conversa transferida de ${current.assignedToName ?? 'fila'} para ${target.name}`,
    );
    return transferred;
  }

  /**
   * Quem pode receber uma conversa — a lista do menu "Transferir"
   * (API_CONTRACTS.md §2). Aberta a qualquer papel de tenant porque quem mais
   * transfere e a atendente, e `GET /users` e admin-only.
   *
   * Devolve so id/nome/papel: e-mail e alcada nao tem por que sair daqui.
   * rangel: reaproveita `userRepo.list` com um teto alto em vez de uma query
   * propria — equipe de laboratorio nao passa disso. Vira consulta paginada
   * quando algum tenant encostar no limite.
   */
  async listAssignees(ctx: TenantContext): Promise<ConversationAssignee[]> {
    const { users } = await this.db.withTenant(ctx.tenantId, (tx) =>
      userRepo.list(tx, { page: 1, limit: MAX_ASSIGNEES, isActive: true }),
    );
    return users
      .filter((user) => user.role !== 'platform_operator')
      .map((user) => ({
        id: user.id,
        name: user.name,
        role: user.role as ConversationAssignee['role'],
      }));
  }

  /**
   * Encerrar / reativar (D-174). A alcada vem DEPOIS do recorte por papel:
   * conversa ativa de outra atendente continua 404; o 403 so aparece em
   * conversa que o usuario ja enxerga (a da fila livre e, desde o D-273, a
   * encerrada de outra pessoa — reabrir ela e responder, `openForReply`).
   */
  async updateStatus(
    ctx: TenantContext,
    id: string,
    status: ConversationStatus,
  ): Promise<ConversationDetail> {
    const current = await this.repository.findById(ctx.tenantId, id);
    if (!current || !this.canSee(ctx, current)) {
      throw notFound({ resource: 'conversation', id });
    }
    if (!isSupervisor(ctx) && current.assignedTo !== ctx.userId) {
      throw new BusinessError('FORBIDDEN', { requiredRoles: [...SUPERVISOR_ROLES] });
    }
    if (current.status === status) return current;
    // Com participante, nao encerra: a dona transfere para ela antes (D-263 item 3).
    if (status === 'closed') assertNoParticipants(current);

    const updated = await this.repository.setStatus(ctx.tenantId, id, status);
    if (!updated) throw notFound({ resource: 'conversation', id });

    await this.audit.record(ctx, {
      action: 'update_conversation_status',
      entityType: 'conversation',
      entityId: id,
      oldValues: { status: current.status },
      newValues: { status: updated.status },
    });
    if (status === 'closed') {
      const name = await this.userName(ctx);
      await this.messages.createSystemEvent(
        ctx.tenantId,
        id,
        `Atendimento encerrado por ${name}`,
      );
    }
    return updated;
  }

  async updateTags(ctx: TenantContext, id: string, tags: string[]): Promise<ConversationDetail> {
    const current = await this.repository.findById(ctx.tenantId, id);
    if (!current || !this.canSee(ctx, current)) {
      throw notFound({ resource: 'conversation', id });
    }
    // Encerrada de outra pessoa: visivel (D-273), mas etiquetar e de quem atende.
    this.assertCanWork(ctx, current);
    const updated = await this.repository.setTags(ctx.tenantId, id, tags);
    if (!updated) throw notFound({ resource: 'conversation', id });
    return updated;
  }

  /**
   * `PATCH /conversations/:id` — aplica status, atribuicao e tags numa chamada,
   * cada campo pelo seu caminho (com as regras de cada um).
   */
  async update(
    ctx: TenantContext,
    id: string,
    patch: UpdateConversationRequest,
  ): Promise<ConversationDetail> {
    // Ordem proposital: status e tags ANTES da atribuicao. Um atendente que
    // transfere e encerra na mesma chamada deixaria de enxergar a conversa no
    // meio do caminho se a atribuicao viesse primeiro.
    let current: ConversationDetail | null = null;
    if (patch.status !== undefined) current = await this.updateStatus(ctx, id, patch.status);
    if (patch.tags !== undefined) current = await this.updateTags(ctx, id, patch.tags);
    if (patch.assignedTo !== undefined) current = await this.assign(ctx, id, patch.assignedTo);
    return current ?? (await this.getById(ctx, id));
  }

  /**
   * `POST /conversations/:id/participants` (D-263). So a dona, gestor ou
   * admin; fila livre e encerrada recusam. A dona ou quem ja participa: no-op.
   */
  async addParticipant(
    ctx: TenantContext,
    id: string,
    userId: string,
  ): Promise<ConversationDetail> {
    const current = await this.getById(ctx, id);
    if (!isSupervisor(ctx) && current.assignedTo !== ctx.userId) {
      throw new BusinessError('FORBIDDEN', { requiredRoles: [...SUPERVISOR_ROLES] });
    }
    if (current.status !== 'active') {
      throw new BusinessError('CONFLICT', { reason: 'closed' });
    }
    if (current.assignedTo === null) {
      throw new BusinessError('CONFLICT', { reason: 'unassigned' });
    }
    const target = await this.requireTenantUser(ctx.tenantId, userId, 'userId');
    if (target.id === current.assignedTo) return current;

    const added = await this.repository.addParticipant(ctx.tenantId, id, target.id, ctx.userId);
    if (!added) return current;

    await this.audit.record(ctx, {
      action: 'add_conversation_participant',
      entityType: 'conversation',
      entityId: id,
      newValues: { participantId: target.id },
    });
    const actor = await this.userName(ctx);
    await this.messages.createSystemEvent(
      ctx.tenantId,
      id,
      `${actor} adicionou ${target.name} à conversa`,
    );
    return (await this.repository.findById(ctx.tenantId, id)) ?? current;
  }

  /**
   * `DELETE /conversations/:id/participants/:userId` (D-263). Com o proprio id,
   * a participante SAI; remover outra pessoa e da dona, gestor ou admin.
   * Quem nao participa: no-op (idempotente, como desafixar).
   */
  async removeParticipant(ctx: TenantContext, id: string, userId: string): Promise<void> {
    const current = await this.getById(ctx, id);
    const leaving = userId === ctx.userId;
    if (!leaving && !isSupervisor(ctx) && current.assignedTo !== ctx.userId) {
      throw new BusinessError('FORBIDDEN', { requiredRoles: [...SUPERVISOR_ROLES] });
    }
    const participant = current.participants?.find((p) => p.id === userId);
    if (!participant) return;

    const removed = await this.repository.removeParticipant(ctx.tenantId, id, userId);
    if (!removed) return;

    await this.audit.record(ctx, {
      action: 'remove_conversation_participant',
      entityType: 'conversation',
      entityId: id,
      oldValues: { participantId: userId },
    });
    const text = leaving
      ? `${participant.name} saiu da conversa`
      : `${await this.userName(ctx)} removeu ${participant.name} da conversa`;
    await this.messages.createSystemEvent(ctx.tenantId, id, text);
  }

  /**
   * Fixa/desafixa a conversa para o usuario logado (Onda 8 §2.3).
   *
   * O recorte por papel vem antes da escrita — `getById` ja converte conversa
   * inexistente, de outro tenant ou de outra atendente em 404. Sem audit log:
   * pin e preferencia de tela, nao ato sobre o atendimento.
   */
  async setPinned(ctx: TenantContext, id: string, pinned: boolean): Promise<void> {
    this.assertCanWork(ctx, await this.getById(ctx, id));
    if (pinned) await this.repository.pin(ctx.tenantId, id, ctx.userId);
    else await this.repository.unpin(ctx.tenantId, id, ctx.userId);
  }

  /** Zera `unread_count` e marca as mensagens do paciente como lidas. */
  async markAsRead(ctx: TenantContext, id: string): Promise<void> {
    const current = await this.repository.findById(ctx.tenantId, id);
    if (!current || !this.canSee(ctx, current)) {
      throw notFound({ resource: 'conversation', id });
    }
    // Quem so LE a encerrada alheia (D-273) nao mexe no estado de leitura da
    // dona — nem apaga o "marcar como nao lida" dela (D-229). No-op: o GET do
    // detalhe chama isto e precisa seguir abrindo.
    if (!this.canWork(ctx, current)) return;
    await this.repository.markAsRead(ctx.tenantId, id);
  }

  /**
   * "Marcar como nao lida" (D-229). Mesmo recorte do `markAsRead`: conversa
   * invisivel e 404. Sem audit e sem WS — preferencia de tela, como o pin.
   */
  async markAsUnread(ctx: TenantContext, id: string): Promise<void> {
    this.assertCanWork(ctx, await this.getById(ctx, id));
    await this.repository.markAsUnread(ctx.tenantId, id);
  }

  /**
   * Busca pelo conteudo das mensagens (D-228) — todas as conversas visiveis
   * ou, com `conversationId`, so aquela (invisivel = 404). O recorte e o da
   * fila: o mesmo `visibleTo` de `toCriteria`.
   */
  async searchMessages(
    ctx: TenantContext,
    query: SearchMessagesQuery,
    conversationId?: string,
  ): Promise<SearchMessagesResponse> {
    if (conversationId !== undefined) await this.getById(ctx, conversationId);
    const page = clampInt(query.page, DEFAULT_PAGE, 1, MAX_PAGE);
    const limit = clampInt(query.limit, DEFAULT_SEARCH_LIMIT, 1, MAX_SEARCH_LIMIT);
    const tsQuery = toSearchTsQuery(query.q);
    if (tsQuery === null) {
      return { results: [], pagination: { page, limit, total: 0, totalPages: 0 } };
    }
    return this.messages.search(ctx.tenantId, {
      tsQuery,
      visibleTo: isSupervisor(ctx) ? null : ctx.userId,
      ...(conversationId !== undefined ? { conversationId } : {}),
      page,
      limit,
    });
  }

  // -------------------------------------------------------------------------
  // internos
  // -------------------------------------------------------------------------

  /** Reabre para quem cadastrou o atendimento manual (D-174). */
  private async reopenManually(
    ctx: TenantContext,
    closed: ConversationDetail,
  ): Promise<ConversationDetail> {
    const reopened = await this.repository.reopenIfClosed(ctx.tenantId, closed.id, ctx.userId);
    if (!reopened) {
      return (await this.repository.findById(ctx.tenantId, closed.id)) ?? closed;
    }
    await this.audit.record(ctx, {
      action: 'update_conversation_status',
      entityType: 'conversation',
      entityId: closed.id,
      oldValues: { status: closed.status, assignedTo: closed.assignedTo },
      newValues: { status: reopened.status, assignedTo: reopened.assignedTo },
    });
    await this.messages.createSystemEvent(
      ctx.tenantId,
      closed.id,
      `Atendimento reaberto por ${reopened.assignedToName ?? 'um atendente'}`,
    );
    return reopened;
  }

  /** Nome de quem esta logado, para o evento de sistema. */
  private async userName(ctx: TenantContext): Promise<string> {
    const user = await this.db.withTenant(ctx.tenantId, (tx) => userRepo.findById(tx, ctx.userId));
    return user?.name ?? 'um atendente';
  }

  /**
   * Leitura (D-273): toda ENCERRADA do laboratorio e visivel para qualquer
   * atendente; as nao encerradas seguem `canWork`.
   */
  private canSee(ctx: TenantContext, conversation: Conversation): boolean {
    return conversation.status === 'closed' || this.canWork(ctx, conversation);
  }

  /**
   * O recorte de antes do D-273, que continua valendo para mexer na conversa
   * (tags, por exemplo): atendente ve as proprias, as livres e as em que
   * participa (D-263); gestor/admin, todas.
   */
  private canWork(ctx: TenantContext, conversation: Conversation): boolean {
    if (isSupervisor(ctx)) return true;
    return (
      conversation.assignedTo === null ||
      conversation.assignedTo === ctx.userId ||
      isParticipant(conversation, ctx.userId)
    );
  }

  /**
   * Encerrada alheia e so leitura (D-273): tags, pin e "marcar como nao lida"
   * recusam com 403 — ela ja e visivel, entao 404 seria mentira.
   */
  private assertCanWork(ctx: TenantContext, conversation: Conversation): void {
    if (!this.canWork(ctx, conversation)) {
      throw new BusinessError('FORBIDDEN', { requiredRoles: [...SUPERVISOR_ROLES] });
    }
  }

  /** So o dono atual, gestor ou admin reatribuem uma conversa ja atribuida. */
  private assertCanReassign(ctx: TenantContext, current: Conversation): void {
    if (current.assignedTo === null) return;
    if (isSupervisor(ctx) || current.assignedTo === ctx.userId) return;
    throw new BusinessError('CONVERSATION_ALREADY_ASSIGNED', {
      assignedTo: current.assignedTo,
      assignedToName: current.assignedToName,
      requiredRoles: [...SUPERVISOR_ROLES],
    });
  }

  /** O alvo da atribuicao precisa ser um usuario ATIVO deste tenant. */
  private async requireTenantUser(
    tenantId: string,
    userId: string,
    field: 'assignedTo' | 'userId' = 'assignedTo',
  ): Promise<{ id: string; name: string }> {
    const user = await this.db.withTenant(tenantId, (tx) => userRepo.findById(tx, userId));
    if (!user || !user.isActive || user.role === 'platform_operator') {
      throw new BusinessError('VALIDATION_ERROR', {
        fields: { [field]: 'Usuario inexistente ou inativo neste laboratorio' },
      });
    }
    return { id: user.id, name: user.name };
  }

  private async recordAssignment(
    ctx: TenantContext,
    before: Conversation,
    after: Conversation,
  ): Promise<void> {
    await this.audit.record(ctx, {
      action: 'assign_conversation',
      entityType: 'conversation',
      entityId: after.id,
      oldValues: { assignedTo: before.assignedTo },
      newValues: { assignedTo: after.assignedTo },
    });
  }
}
