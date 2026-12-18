/**
 * MessageService — SERVICES.md §3.
 *
 * ============================================================================
 * INFRAESTRUTURA COMPARTILHADA — outros services criam EVENTOS DE SISTEMA aqui
 * ============================================================================
 *
 * `createSystemEvent` e a bolha cinza da conversa ("Orcamento #123 enviado",
 * "Conversa transferida de A para B", "Proposta ganha"). Quem dispara e o dono
 * do fato — ProposalService, ApprovalService, ConversationService.
 *
 * Assinatura (a de SERVICES.md §3, sem contexto autenticado — o autor e o
 * SISTEMA, nao um usuario):
 *
 *     createSystemEvent(
 *       tenantId: string,
 *       conversationId: string,
 *       content: string,
 *     ): Promise<Message>
 *
 * Como instanciar dentro do seu `ApiModuleFactory`:
 *
 *     import { createMessageService } from '../services/message.service.js';
 *
 *     export function proposalModule(deps: ApiModuleDeps): ApiModule {
 *       const messages = createMessageService(deps);
 *       // ... await messages.createSystemEvent(ctx.tenantId, conversationId, texto);
 *     }
 *
 * O evento ja emite `conversation.new_message` no WebSocket e ja sobe o
 * `last_message_at` da conversa. Ele NAO incrementa `unread_count` (o contador
 * conta mensagem de paciente) e NAO passa pelo canal externo — o paciente nao
 * recebe eventos internos (BUSINESS_RULES §7: interno nunca vaza para o
 * paciente). Conversa encerrada ACEITA evento de sistema: o fato aconteceu e o
 * historico precisa registra-lo; o que a conversa encerrada recusa e mensagem
 * NOVA do atendente (`CONVERSATION_ARCHIVED`, nome mantido — D-174).
 *
 * ============================================================================
 * Regras
 * ============================================================================
 * - TODA criacao emite `conversation.new_message` na room do tenant — e so na
 *   dela (`emitToTenant(tenantId, ...)`, com o tenantId do token, nunca do
 *   cliente). O payload leva so ids: o evento e notificacao, nao transporte
 *   (FRONTEND_BACKEND.md "Real-time").
 * - `createFromAgent` envia pelo canal externo e reflete o resultado em
 *   `status`. Esgotado o retry: `status = 'failed'` e `MESSAGE_SEND_FAILED`
 *   (502) — a mensagem FICA gravada como falha, para o atendente ver e
 *   reenviar, em vez de sumir.
 * - `createFromPatient` incrementa `unread_count` e sobe `last_message_at` na
 *   MESMA transacao do INSERT (ver `MessageRepository.insert`). Conversa
 *   encerrada REABRE antes, na fila livre (D-174).
 */
import {
  CLOUD_API_ACCEPTED_FORMATS,
  MAX_CAPTION_LENGTH,
  cloudApiMediaRule,
  messageAuthorActionBlock,
  normalizeMediaMimeType,
} from '@crm-lab/shared';
import type {
  Conversation,
  CreateMessageRequest,
  Message,
  MessageStatus,
  PatientPresence,
  MessageCursors,
  MessageSearchHit,
  PaginationMeta,
  MessageTemplateInfo,
  SendTemplateRequest,
  WhatsAppPricingCategory,
  WhatsAppWindowStatus,
} from '@crm-lab/shared';
import type { ApiModuleDeps } from '../http/api-module.js';
import { BusinessError, notFound } from '../http/errors.js';
import { logger } from '../lib/logger.js';
import type { WsHub } from '../lib/ws-hub.js';
import { ConversationRepository } from '../repositories/conversation.repository.js';
import {
  MessageRepository,
  type MessageAutomation,
  type MessageMetadata,
  type MessageRef,
  type MessageSearchCriteria,
} from '../repositories/message.repository.js';
import { messageTypeFromMime } from './media.service.js';
import { isUniqueViolation } from '../repositories/quick-reply.repository.js';
import { createAuditService, type AuditService } from './audit.service.js';
import type { AutoReplyService } from './auto-reply.service.js';
import { claimFreeConversation } from './conversation-claim.js';
import { createFirstContactGuard, type FirstContactGuard } from './first-contact.service.js';
import { createWhatsAppWindowGuard, type WhatsAppWindowGuard } from './whatsapp-window.service.js';
import { isAnimatedPng } from './image-to-jpeg.js';
import { fillTemplate } from './whatsapp-templates.js';
import {
  createWhatsAppService,
  type OutboundPresence,
  type QuotedRef,
  type SendOptions,
  type SendResult,
  type WhatsAppService,
} from './whatsapp.service.js';


/** Anexo do atendente — o mesmo DTO que `MediaService.storeOutbound` produziu. */
/** Pre-checagem do canal (controller): `template` = envio por modelo, que nao depende da janela. */
export interface ChannelPrecheckOptions {
  template?: SendTemplateRequest | null;
}

/** Teto do corpo do modelo JA preenchido: o limite de corpo da Meta (D-309). */
export const TEMPLATE_FILLED_MAX = 1024;

/** Modelo conferido contra a lista aprovada (D-309). */
interface ResolvedTemplate {
  info: MessageTemplateInfo;
  variables: string[];
  /** Corpo com as variaveis no lugar — o que fica em `messages.content`. */
  content: string;
}

export interface OutboundAttachmentInput {
  fileName: string;
  mimeType: string;
  attachmentUrl: string;
  buffer: Buffer;
  /** Responder citando (CRMLAB-66, D-221). */
  quotedMessageId?: string | null;
  /** Legenda (CRMLAB-69, D-231) — ja aparada; áudio descarta. */
  caption?: string | null;
}

/**
 * Resultado de reacao/edicao/apagamento vindo do webhook (CRMLAB-66).
 * `alvo_desconhecido` = a mensagem nao esta no CRM (vira descarte contavel);
 * `sem_efeito` = achou, mas nao muda nada (reentrega, sistema, ja apagada).
 */
export type TargetOutcome = 'aplicado' | 'alvo_desconhecido' | 'sem_efeito';

export const DEFAULT_MESSAGE_PAGE = 1;
export const DEFAULT_MESSAGE_LIMIT = 50;
export const MAX_MESSAGE_LIMIT = 100;

export interface MessagePagination {
  page?: number;
  limit?: number;
  /** Cursor (D-237) — excludente com `page`, `after` e `around` (o controller valida). */
  before?: string;
  /** Cursor (D-230): as mais novas que a mensagem. */
  after?: string;
  /** Cursor (D-230): a janela em volta da mensagem. */
  around?: string;
}

export interface ListMessagesResult {
  messages: Message[];
  pagination: PaginationMeta;
  cursors: MessageCursors;
}

/** Mensagem que chega do canal externo (webhook). */
export interface InboundMessageInput {
  content: string;
  messageType?: Message['messageType'];
  attachmentUrl?: string | null;
  /** Id do canal — dedupe de reentrega (SECURITY.md "Webhooks"). */
  externalId?: string | null;
  patientName?: string | null;
  /** `contextInfo.stanzaId` — a mensagem que o remetente citou (D-221). */
  quotedExternalId?: string | null;
  /** Duracao, paginas, miniatura, localizacao, contatos (D-234/D-235). */
  metadata?: MessageMetadata | null;
  /** Webhook de origem (D-310, emenda de 05/11): so `cloud_api` abre a janela de 24 h. */
  receivedVia?: 'cloud_api' | 'evolution' | null;
}

/**
 * Resposta de PARTICIPANTE (CRMLAB-93, D-263): quem envia participa da conversa
 * e nao e a dona. Devolve o nome que vai em negrito para o paciente e a dona do
 * momento, que leva o tempo de resposta (D-257). `null` = mensagem comum (dona,
 * fila livre, gestor que nao foi adicionado).
 */
export function participantReplyOf(
  conversation: Conversation,
  senderId: string,
): { name: string; ownerId: string } | null {
  if (conversation.assignedTo === null || conversation.assignedTo === senderId) return null;
  const participant = conversation.participants?.find((p) => p.id === senderId);
  return participant ? { name: participant.name, ownerId: conversation.assignedTo } : null;
}

/**
 * `*Nome*` na primeira linha, padrao de negrito do WhatsApp (D-263 item 5). So
 * o que vai para o canal: a bolha do CRM guarda o texto sem o prefixo. Asterisco
 * no nome quebraria o negrito e sai.
 */
export function withSenderName(name: string, text: string | null): string {
  const bold = `*${name.replace(/\*/g, '').trim()}*`;
  return text ? `${bold}\n${text}` : bold;
}

/**
 * Desfaz `withSenderName` (D-263 item 5): o eco de uma edicao de resposta de
 * participante chega com `*Nome*` na primeira linha, e o CRM guarda sem.
 */
export function stripSenderName(text: string): string {
  return text.replace(/^\*[^*\n]*\*(?:\n|$)/, '');
}

function clampPage(value: number | undefined): number {
  const n = Number(value ?? DEFAULT_MESSAGE_PAGE);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : DEFAULT_MESSAGE_PAGE;
}

function clampLimit(value: number | undefined): number {
  const n = Number(value ?? DEFAULT_MESSAGE_LIMIT);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_MESSAGE_LIMIT;
  return Math.min(Math.floor(n), MAX_MESSAGE_LIMIT);
}

/**
 * Espera pelo envio em voo antes de decidir que um `fromMe` desconhecido veio
 * do celular (D-173). 8 s cobre o envio normal com folga (o eco costuma chegar
 * centenas de ms antes do `sendText` responder); o que passar disso cai na rede
 * de seguranca de `MessageRepository.confirmSent`. Injetavel para o teste da
 * corrida rodar em milissegundos.
 */
export interface EchoWaitOptions {
  timeoutMs: number;
  pollMs: number;
  sleep: (ms: number) => Promise<void>;
}

export const DEFAULT_ECHO_WAIT: EchoWaitOptions = {
  timeoutMs: 8_000,
  pollMs: 250,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export interface MessageServiceDeps {
  messages: MessageRepository;
  conversations: ConversationRepository;
  wsHub: WsHub;
  /** Ausente => nenhum envio externo (usado por testes de unidade). */
  whatsapp?: WhatsAppService;
  echoWait?: Partial<EchoWaitOptions>;
  /**
   * Registra a reabertura pelo paciente (D-174) e a conversa assumida ao
   * responder (D-215). Ausente => sem audit (testes de unidade).
   */
  audit?: AuditService;
  /**
   * Resposta fora do horario / boas-vindas (D-264), chamada sem `await` depois
   * de cada mensagem NOVA do paciente. Ausente => nada e respondido sozinho.
   */
  autoReply?: AutoReplyService;
  /**
   * Teto de primeiros contatos por hora no WhatsApp por QR (CRMLAB-134,
   * D-306). Ausente => sem teto (testes de unidade e o webhook).
   */
  firstContact?: FirstContactGuard;
  /**
   * Janela de 24 h da Cloud API (CRMLAB-137, D-310). Ausente => sem checagem
   * (testes de unidade e o webhook).
   */
  windowGuard?: WhatsAppWindowGuard;
}

export class MessageService {
  private readonly messages: MessageRepository;
  private readonly conversations: ConversationRepository;
  private readonly wsHub: WsHub;
  private readonly whatsapp: WhatsAppService | undefined;
  private readonly echoWait: EchoWaitOptions;
  private readonly audit: AuditService | undefined;
  private readonly autoReply: AutoReplyService | undefined;
  private readonly firstContact: FirstContactGuard | undefined;
  private readonly windowGuard: WhatsAppWindowGuard | undefined;

  constructor(deps: MessageServiceDeps) {
    this.messages = deps.messages;
    this.conversations = deps.conversations;
    this.wsHub = deps.wsHub;
    this.whatsapp = deps.whatsapp;
    this.echoWait = { ...DEFAULT_ECHO_WAIT, ...deps.echoWait };
    this.audit = deps.audit;
    this.autoReply = deps.autoReply;
    this.firstContact = deps.firstContact;
    this.windowGuard = deps.windowGuard;
  }

  /**
   * D-310: texto livre/anexo na Cloud API so com o paciente tendo escrito nas
   * ultimas 24 h. Recusa ANTES de gravar; o modo QR nao passa por aqui.
   */
  private async assertWindowOpen(tenantId: string, conversation: Conversation): Promise<void> {
    if (!this.windowGuard || !this.whatsapp || conversation.channel !== 'whatsapp') return;
    await this.windowGuard.assertOpen(tenantId, conversation.id);
  }

  /** Estado da janela para a tela (D-310); `null` = sem restricao. */
  async windowStatus(
    tenantId: string,
    conversationId: string,
    channel: string,
  ): Promise<WhatsAppWindowStatus | null> {
    if (!this.windowGuard || !this.whatsapp || channel !== 'whatsapp') return null;
    return this.windowGuard.status(tenantId, conversationId);
  }

  /**
   * Anexo pela Cloud API (CRMLAB-140, D-314 item 2): o arquivo JA preparado
   * (imagem em JPEG) tem de ser um formato que a Meta aceita. Recusa antes de
   * reabrir/assumir/gravar. Fora de `cloud_api`, nada a conferir.
   */
  async assertCloudMediaAccepted(
    tenantId: string,
    conversationId: string,
    media: { mimeType: string; buffer: Buffer },
  ): Promise<void> {
    if (!this.whatsapp) return;
    const conversation = await this.conversations.findById(tenantId, conversationId);
    if (!conversation || conversation.channel !== 'whatsapp') return;
    if ((await this.whatsapp.connectionMode(tenantId)) !== 'cloud_api') return;
    const rule = cloudApiMediaRule(media.mimeType);
    // PNG animado chega como `image/png` (o sniff junta APNG e PNG) e nao vira
    // JPEG (D-290 mantem animacao): a Meta so aceita imagem parada.
    const animated = normalizeMediaMimeType(media.mimeType) === 'image/png' && isAnimatedPng(media.buffer);
    if (!rule || animated) {
      throw new BusinessError('VALIDATION_ERROR', {
        reason: 'cloud_api_media_type',
        fields: { mimeType: CLOUD_API_ACCEPTED_FORMATS },
      });
    }
    if (media.buffer.byteLength > rule.maxBytes) {
      throw new BusinessError('MEDIA_TOO_LARGE', {
        reason: rule.kind === 'image' ? 'cloud_api_image_limit' : 'cloud_api_media_limit',
        byteSize: media.buffer.byteLength,
        max: rule.maxBytes,
      });
    }
  }

  /**
   * Pre-checagem do canal para o controller, ANTES de reabrir a encerrada,
   * assumir a fila ou guardar midia (D-273): credencial (D-308) e janela de
   * 24 h (D-310), nesta ordem. A recusa nao deixa efeito.
   */
  async assertChannelReadyFor(
    tenantId: string,
    conversationId: string,
    options: ChannelPrecheckOptions = {},
  ): Promise<void> {
    const conversation = await this.conversations.findById(tenantId, conversationId);
    if (!conversation) throw notFound({ resource: 'conversation', id: conversationId });
    await this.assertChannelReady(tenantId, conversation);
    // Modelo aprovado sai dentro e fora da janela (D-309 item 4). O modelo e
    // conferido AQUI, antes de reabrir ou assumir (D-273): recusa sem efeito.
    if (options.template) {
      await this.resolveTemplate(tenantId, conversation.channel, options.template);
      return;
    }
    await this.assertWindowOpen(tenantId, conversation);
  }

  /**
   * A mesma pre-checagem para uma conversa que VAI virar WhatsApp (Nova
   * conversa sobre conversa existente de outro canal ou encerrada): roda antes
   * de reabrir ou trocar o canal, para a recusa nao deixar efeito (D-310 item 2).
   */
  async assertSendableAsWhatsApp(
    tenantId: string,
    conversation: Conversation,
    options: ChannelPrecheckOptions = {},
  ): Promise<void> {
    const asWhatsApp: Conversation = { ...conversation, channel: 'whatsapp' };
    await this.assertChannelReady(tenantId, asWhatsApp);
    if (options.template) {
      await this.resolveTemplate(tenantId, 'whatsapp', options.template);
      return;
    }
    await this.assertWindowOpen(tenantId, asWhatsApp);
  }

  /**
   * Nova conversa por modelo (D-309): credencial e modelo conferidos ANTES de
   * criar a conversa do numero novo — recusa sem deixar conversa vazia.
   */
  async assertTemplateSendable(tenantId: string, template: SendTemplateRequest): Promise<void> {
    if (this.whatsapp) await this.whatsapp.assertCloudApiConfigured(tenantId);
    await this.resolveTemplate(tenantId, 'whatsapp', template);
  }

  /**
   * Confere o modelo pedido (D-309) e devolve o corpo preenchido. Ordem do
   * contrato: so roda DEPOIS da credencial (NOT_CONFIGURED vem antes).
   * - fora do WhatsApp ou em `qr` -> `VALIDATION_ERROR` (`fields.template`);
   * - nome+idioma fora da lista aprovada -> `NOT_FOUND` (`whatsapp_template`);
   * - variaveis != uma por `{{n}}`, ou vazia -> `VALIDATION_ERROR`
   *   (`fields["template.variables"]`).
   */
  private async resolveTemplate(
    tenantId: string,
    channel: Conversation['channel'],
    request: SendTemplateRequest,
  ): Promise<ResolvedTemplate> {
    const whatsapp = this.whatsapp;
    if (
      !whatsapp ||
      channel !== 'whatsapp' ||
      (await whatsapp.connectionMode(tenantId)) !== 'cloud_api'
    ) {
      throw new BusinessError('VALIDATION_ERROR', {
        fields: { template: 'Modelo da Meta so no WhatsApp pela API oficial (cloud_api)' },
      });
    }
    const approved = await whatsapp.listTemplates(tenantId);
    const found = approved.find((t) => t.name === request.name && t.language === request.language);
    if (!found) {
      throw notFound({ resource: 'whatsapp_template', id: `${request.name}:${request.language}` });
    }
    const variables = request.variables.map((v) => v.trim());
    if (variables.length !== found.variables.length || variables.some((v) => v.length === 0)) {
      throw new BusinessError('VALIDATION_ERROR', {
        fields: {
          'template.variables': `O modelo pede ${found.variables.length} variavel(is), todas preenchidas`,
        },
      });
    }
    const content = fillTemplate(found.body, variables);
    if (content.length > TEMPLATE_FILLED_MAX) {
      throw new BusinessError('VALIDATION_ERROR', {
        fields: {
          'template.variables': `O texto do modelo preenchido passa de ${TEMPLATE_FILLED_MAX} caracteres`,
        },
      });
    }
    return {
      info: { name: found.name, language: found.language, category: found.category },
      variables,
      content,
    };
  }

  /**
   * D-308: `cloud_api` sem `phone_number_id`/`waba_id`/token recusa com
   * `CHANNEL_CLOUD_API_NOT_CONFIGURED` ANTES de gravar — nada fica `failed`
   * (API_CONTRACTS §2, ordem NOT_CONFIGURED -> WINDOW_CLOSED -> SEND_FAILED).
   */
  private async assertChannelReady(tenantId: string, conversation: Conversation): Promise<void> {
    if (!this.whatsapp) return;
    if (conversation.channel !== 'whatsapp') {
      // CRMLAB-148 (D-320): conversa de outro canal que JA recebeu mensagem do
      // paciente pelo WhatsApp. Responder aqui gravaria `sent` sem nada sair —
      // recusa antes de gravar, com o motivo.
      if (await this.messages.hasInboundFromGateway(tenantId, conversation.id)) {
        throw new BusinessError('CONFLICT', {
          reason: 'channel_not_whatsapp',
          channel: conversation.channel,
        });
      }
      return;
    }
    await this.whatsapp.assertCloudApiConfigured(tenantId);
  }

  /**
   * D-306: primeiro contato acima do teto da hora e recusado ANTES de gravar.
   * So o canal WhatsApp tem o que proteger; o guard confere o modo QR.
   */
  private async assertFirstContactAllowed(
    tenantId: string,
    conversation: Conversation,
  ): Promise<void> {
    if (!this.firstContact || !this.whatsapp || conversation.channel !== 'whatsapp') return;
    await this.firstContact.assertAllowed(tenantId, conversation.id);
  }

  async listByConversation(
    tenantId: string,
    conversationId: string,
    page: MessagePagination = {},
  ): Promise<ListMessagesResult> {
    // Conversa de outro tenant e invisivel pelo RLS -> 404, nunca 403
    // (CLAUDE.md regra 8: nao vazar existencia).
    const exists = await this.conversations.exists(tenantId, conversationId);
    if (!exists) throw notFound({ resource: 'conversation', id: conversationId });

    // Com cursor, `page` nao se aplica: volta 1 (D-237 item 5). Um cursor so:
    // o controller ja recusou dois juntos (D-230 item 1).
    const cursor = page.before ?? page.after ?? page.around;
    const criteria = {
      page: cursor !== undefined ? DEFAULT_MESSAGE_PAGE : clampPage(page.page),
      limit: clampLimit(page.limit),
      ...(page.before !== undefined
        ? { before: page.before }
        : page.after !== undefined
          ? { after: page.after }
          : page.around !== undefined
            ? { around: page.around }
            : {}),
    };
    const result = await this.messages.listByConversation(tenantId, conversationId, criteria);
    // Cursor de outra conversa/tenant ou inexistente: 404, nunca lista vazia —
    // a tela leria "fim do historico" (D-237 item 3).
    if (!result) throw notFound({ resource: 'message', id: cursor });

    return {
      messages: result.rows,
      pagination: {
        page: criteria.page,
        limit: criteria.limit,
        total: result.total,
        totalPages: result.total === 0 ? 0 : Math.ceil(result.total / criteria.limit),
      },
      cursors: {
        before: result.hasOlder ? (result.rows[0]?.id ?? null) : null,
        after: result.hasNewer ? (result.rows.at(-1)?.id ?? null) : null,
      },
    };
  }

  /**
   * Busca pelo conteudo (D-228). O recorte por papel (`visibleTo`) chega pronto
   * do `ConversationService`, que e quem sabe quem esta perguntando.
   */
  async search(
    tenantId: string,
    criteria: MessageSearchCriteria,
  ): Promise<{ results: MessageSearchHit[]; pagination: PaginationMeta }> {
    const found = await this.messages.search(tenantId, criteria);
    return {
      results: found.rows,
      pagination: {
        page: criteria.page,
        limit: criteria.limit,
        total: found.total,
        totalPages: found.total === 0 ? 0 : Math.ceil(found.total / criteria.limit),
      },
    };
  }

  /**
   * Mensagem do atendente. Persiste, notifica e SO ENTAO tenta o canal externo:
   * assim uma falha de rede nunca faz a mensagem desaparecer da tela.
   */
  async createFromAgent(
    tenantId: string,
    conversationId: string,
    senderId: string,
    dto: CreateMessageRequest,
  ): Promise<Message> {
    const conversation = await this.conversations.findById(tenantId, conversationId);
    if (!conversation) throw notFound({ resource: 'conversation', id: conversationId });
    if (conversation.status !== 'active') {
      throw new BusinessError('CONVERSATION_ARCHIVED', { status: conversation.status });
    }
    const quote = await this.resolveQuote(tenantId, conversationId, dto.quotedMessageId);
    // Ordem do contrato (API_CONTRACTS §2): NOT_CONFIGURED -> modelo -> WINDOW_CLOSED.
    await this.assertChannelReady(tenantId, conversation);
    const template = dto.template
      ? await this.resolveTemplate(tenantId, conversation.channel, dto.template)
      : null;
    const content = template ? template.content : (dto.content ?? '');
    if (content.trim() === '') {
      throw new BusinessError('VALIDATION_ERROR', { fields: { content: 'Informe o texto ou um modelo' } });
    }
    if (!template) {
      // Modelo sai fora da janela (D-309 item 4); o teto de D-306 e so do QR.
      await this.assertWindowOpen(tenantId, conversation);
      await this.assertFirstContactAllowed(tenantId, conversation);
    }
    // Antes do INSERT: quem perde a corrida nao grava nem envia nada (D-215).
    await this.claimIfFree(tenantId, conversation, senderId);
    // Resposta de participante (D-263): o tempo de resposta continua da dona
    // (`attributedTo`) tambem por modelo; so o `*Nome*` fica de fora — o texto
    // do modelo e o aprovado pela Meta.
    const participant = participantReplyOf(conversation, senderId);

    const message = await this.messages.insert(tenantId, {
      conversationId,
      senderType: 'agent',
      senderId,
      content,
      messageType: dto.messageType ?? 'text',
      attachmentUrl: dto.attachmentUrl ?? null,
      status: this.initialStatus(conversation.channel),
      quotedMessageId: quote?.id ?? null,
      quotedExternalId: quote?.externalMessageId ?? null,
      attributedTo: participant?.ownerId ?? null,
      template: template ? { ...template.info, variables: template.variables } : null,
    });
    this.emitNewMessage(tenantId, conversationId, message.id, { fromTeam: true });

    // Canal `direct`/`web` nao tem gateway externo: nada a enviar.
    if (!this.whatsapp || conversation.channel !== 'whatsapp') return message;

    try {
      const sent = template
        ? await this.whatsapp.sendTemplate(tenantId, conversation.patientPhone, {
            name: template.info.name,
            language: template.info.language,
            variables: template.variables,
          })
        : await this.whatsapp.send(
            tenantId,
            conversation.patientPhone,
            participant ? withSenderName(participant.name, content) : content,
            sendOptionsFor(quote),
          );
      return await this.confirmSent(tenantId, conversationId, message, sent);
    } catch (err) {
      // Retry ja esgotado dentro do adapter (3 tentativas, backoff exponencial).
      await this.markFailed(tenantId, conversationId, message.id);
      logger.error('whatsapp.send_failed', {
        tenantId,
        conversationId,
        messageId: message.id,
        reason: err instanceof Error ? err.message : String(err),
      });
      throw new BusinessError('MESSAGE_SEND_FAILED', { messageId: message.id });
    }
  }

  /**
   * Anexo do atendente (Onda 8 §4.3) — mesma disciplina de `createFromAgent`,
   * mas o corpo enviado ao canal é o BUFFER da mídia, não texto.
   */
  async createAttachmentFromAgent(
    tenantId: string,
    conversationId: string,
    senderId: string,
    dto: OutboundAttachmentInput,
  ): Promise<Message> {
    const conversation = await this.conversations.findById(tenantId, conversationId);
    if (!conversation) throw notFound({ resource: 'conversation', id: conversationId });
    if (conversation.status !== 'active') {
      throw new BusinessError('CONVERSATION_ARCHIVED', { status: conversation.status });
    }
    const quote = await this.resolveQuote(tenantId, conversationId, dto.quotedMessageId);
    const messageType = messageTypeFromMime(dto.mimeType);
    // D-231: áudio não tem legenda no WhatsApp — descarta, senão o CRM
    // mostraria um texto que o paciente nunca recebeu.
    const caption = messageType === 'audio' ? null : dto.caption || null;
    // Ordem do contrato (API_CONTRACTS §2): NOT_CONFIGURED -> WINDOW_CLOSED.
    await this.assertChannelReady(tenantId, conversation);
    await this.assertWindowOpen(tenantId, conversation);
    await this.assertFirstContactAllowed(tenantId, conversation);
    await this.claimIfFree(tenantId, conversation, senderId);
    const participant = participantReplyOf(conversation, senderId);
    // D-263 item 5: o nome vai na legenda (sem legenda, so o nome). Áudio não tem.
    const sentCaption =
      participant && messageType !== 'audio' ? withSenderName(participant.name, caption) : caption;

    const message = await this.messages.insert(tenantId, {
      conversationId,
      senderType: 'agent',
      senderId,
      content: caption ?? dto.fileName,
      messageType,
      attachmentUrl: dto.attachmentUrl,
      status: this.initialStatus(conversation.channel),
      quotedMessageId: quote?.id ?? null,
      quotedExternalId: quote?.externalMessageId ?? null,
      attributedTo: participant?.ownerId ?? null,
    });
    this.emitNewMessage(tenantId, conversationId, message.id, { fromTeam: true });

    if (!this.whatsapp || conversation.channel !== 'whatsapp') return message;

    try {
      const sent = await this.whatsapp.sendMedia(
        tenantId,
        conversation.patientPhone,
        {
          buffer: dto.buffer,
          mimeType: dto.mimeType,
          fileName: dto.fileName,
          caption: sentCaption,
        },
        sendOptionsFor(quote),
      );
      return await this.confirmSent(tenantId, conversationId, message, sent);
    } catch (err) {
      await this.markFailed(tenantId, conversationId, message.id);
      logger.error('whatsapp.send_media_failed', {
        tenantId,
        conversationId,
        messageId: message.id,
        reason: err instanceof Error ? err.message : String(err),
      });
      throw new BusinessError('MESSAGE_SEND_FAILED', { messageId: message.id });
    }
  }

  /**
   * Valida a citacao sem gravar nada (`NOT_FOUND` se invalida). A rota de
   * mensagem roda isto ANTES de reabrir uma encerrada (D-273).
   */
  async assertQuotable(
    tenantId: string,
    conversationId: string,
    quotedMessageId: string | null | undefined,
  ): Promise<void> {
    await this.resolveQuote(tenantId, conversationId, quotedMessageId);
  }

  /**
   * Responder assume a conversa (CRMLAB-75, D-215): conversa da fila livre
   * passa a ser de quem vai escrever nela. A rota de anexo chama isto ANTES de
   * gravar a midia — perdeu a corrida, nao sobra arquivo orfao em disco.
   * Conversa ja atribuida (a quem envia ou a outra pessoa) nao muda de dona.
   */
  async claimForAgent(tenantId: string, conversationId: string, senderId: string): Promise<void> {
    const conversation = await this.conversations.findById(tenantId, conversationId);
    if (!conversation) throw notFound({ resource: 'conversation', id: conversationId });
    if (conversation.status !== 'active') {
      throw new BusinessError('CONVERSATION_ARCHIVED', { status: conversation.status });
    }
    await this.claimIfFree(tenantId, conversation, senderId);
  }

  /**
   * O claim do botao "Assumir" (`claimFreeConversation`), com o mesmo audit
   * `assign_conversation`. So mensagem de ATENDENTE com autor passa aqui:
   * automatica, sistema, paciente e eco do celular nunca atribuem.
   */
  private async claimIfFree(
    tenantId: string,
    conversation: Conversation,
    senderId: string,
  ): Promise<void> {
    if (conversation.assignedTo !== null) return;
    const { conversation: after, claimed } = await claimFreeConversation(
      this.conversations,
      tenantId,
      conversation.id,
      senderId,
    );
    if (!claimed) return;
    await this.audit?.log({
      tenantId,
      userId: senderId,
      action: 'assign_conversation',
      entityType: 'conversation',
      entityId: conversation.id,
      oldValues: { assignedTo: null },
      newValues: { assignedTo: after.assignedTo },
    });
  }

  /** A mensagem com este id externo ja foi gravada? (CRMLAB-140: nao baixa a midia de novo.) */
  async isKnownExternalId(tenantId: string, externalId: string): Promise<boolean> {
    return (await this.messages.findByExternalId(tenantId, externalId)) !== null;
  }

  /**
   * Mensagem do paciente (webhook). Incrementa `unread_count` e sobe
   * `last_message_at` — feito na mesma transacao do INSERT pelo repositorio.
   *
   * Dedupe: se o `externalId` ja existe neste tenant, devolve a mensagem
   * existente SEM inserir e SEM emitir de novo. O canal reentrega o mesmo POST
   * quando nao recebe 200 a tempo (SECURITY.md "Webhooks").
   */
  async createFromPatient(
    tenantId: string,
    conversationId: string,
    dto: InboundMessageInput,
  ): Promise<Message> {
    const exists = await this.conversations.exists(tenantId, conversationId);
    if (!exists) throw notFound({ resource: 'conversation', id: conversationId });

    if (dto.externalId) {
      const known = await this.messages.findByExternalId(tenantId, dto.externalId);
      if (known) return known;
    }

    await this.reopenForPatient(tenantId, conversationId);

    const insert = (): Promise<Message> =>
      this.messages.insert(tenantId, {
        conversationId,
        senderType: 'patient',
        senderId: null,
        content: dto.content,
        messageType: dto.messageType ?? 'text',
        attachmentUrl: dto.attachmentUrl ?? null,
        // Entrou no sistema: para o paciente, ja foi entregue.
        status: 'delivered',
        externalMessageId: dto.externalId ?? null,
        quotedExternalId: dto.quotedExternalId ?? null,
        metadata: dto.metadata ?? null,
        receivedVia: dto.receivedVia ?? null,
      });

    let message: Message;
    try {
      message = await insert();
    } catch (err) {
      // A leitura acima nao segura nada entre o SELECT e o INSERT, e o gateway
      // reentrega o MESMO evento ate 10 vezes (migracao 019). Duas reentregas
      // concorrentes passam as duas pela leitura; quem perder a corrida cai
      // aqui. Isso e sucesso idempotente, nao falha: a mensagem do paciente
      // esta gravada, e propagar o erro faria o webhook logar
      // `erro_no_processamento` para algo que deu certo.
      if (!isUniqueViolation(err) || !dto.externalId) throw err;
      const known = await this.messages.findByExternalId(tenantId, dto.externalId);
      if (!known) throw err;
      return known;
    }
    this.emitNewMessage(tenantId, conversationId, message.id);
    // Fire-and-forget (D-264 item 1): o servico nunca lanca, e o envio nao
    // pode segurar o webhook nem derrubar a mensagem ja gravada.
    if (this.autoReply) void this.autoReply.afterPatientMessage(tenantId, conversationId, message, this);
    return message;
  }

  /**
   * Mensagem que o laboratorio mandou pelo PROPRIO celular (webhook `fromMe`,
   * D-173). Aparece do lado do atendimento, sem autor, e nao conta como nao
   * lida (`insert` so incrementa `unread_count` para paciente).
   *
   * `null` = era o ECO de um envio do CRM (ou reentrega): o `externalId` ja
   * esta gravado, ou foi gravado enquanto esperavamos o envio em voo nesta
   * conversa terminar. Nada e inserido nem emitido.
   *
   * `echoChecked: true` = o chamador ja rodou `isOutboundEcho` — o webhook faz
   * isso ANTES de gravar a midia, senao o eco de um anexo do CRM deixaria
   * arquivo orfao. Evita esperar o envio em voo duas vezes.
   */
  async createFromPhone(
    tenantId: string,
    conversationId: string,
    dto: InboundMessageInput,
    options: { echoChecked?: boolean } = {},
  ): Promise<Message | null> {
    const exists = await this.conversations.exists(tenantId, conversationId);
    if (!exists) throw notFound({ resource: 'conversation', id: conversationId });

    const externalId = dto.externalId ?? null;
    if (
      externalId &&
      !options.echoChecked &&
      (await this.isOutboundEcho(tenantId, conversationId, externalId))
    ) {
      return null;
    }

    try {
      const message = await this.messages.insert(tenantId, {
        conversationId,
        senderType: 'agent',
        senderId: null,
        content: dto.content,
        messageType: dto.messageType ?? 'text',
        attachmentUrl: dto.attachmentUrl ?? null,
        status: 'sent',
        externalMessageId: externalId,
        quotedExternalId: dto.quotedExternalId ?? null,
        metadata: dto.metadata ?? null,
      });
      this.emitNewMessage(tenantId, conversationId, message.id, { fromTeam: true });
      return message;
    } catch (err) {
      // Reentrega concorrente, ou o envio do CRM gravou o id entre a ultima
      // checagem e o INSERT: nos dois casos a linha certa ja existe.
      if (!isUniqueViolation(err) || !externalId) throw err;
      return null;
    }
  }

  /**
   * `true` quando `externalId` ja e de uma mensagem gravada — agora, ou depois
   * de esperar o envio em voo desta conversa gravar o id que o gateway
   * devolveu. O eco do `sendText` pode chegar ANTES da resposta do proprio
   * `sendText`; sem a espera, ele viraria mensagem do celular duplicada.
   */
  async isOutboundEcho(
    tenantId: string,
    conversationId: string,
    externalId: string,
  ): Promise<boolean> {
    const deadline = Date.now() + this.echoWait.timeoutMs;
    for (;;) {
      if (await this.messages.findByExternalId(tenantId, externalId)) return true;
      if (!(await this.messages.hasPendingOutbound(tenantId, conversationId))) return false;
      if (Date.now() >= deadline) {
        logger.warn('whatsapp.echo_wait_timeout', { tenantId, conversationId, externalId });
        return false;
      }
      await this.echoWait.sleep(this.echoWait.pollMs);
    }
  }

  /**
   * Grava o id externo do envio. Se o eco ja tinha virado copia "do celular"
   * (envio mais lento que a espera de `isOutboundEcho`), o repositorio apaga a copia e
   * o WS e reemitido para a tela refazer a lista sem ela.
   */
  private async confirmSent(
    tenantId: string,
    conversationId: string,
    message: Message,
    sent: SendResult,
  ): Promise<Message> {
    const { message: updated, removedPhoneCopy } = await this.messages.confirmSent(
      tenantId,
      message.id,
      sent.externalId,
      sent.via === 'cloud_api',
    );
    if (removedPhoneCopy) {
      logger.warn('whatsapp.echo_copy_removed', {
        tenantId,
        conversationId,
        messageId: message.id,
      });
      this.emitNewMessage(tenantId, conversationId, message.id, { fromTeam: true });
    }
    // pending -> sent (D-225): as OUTRAS abas so sabem pelo WS.
    this.emitStatusUpdated(tenantId, conversationId, message.id, 'sent');
    return updated ?? message;
  }

  /**
   * Status de nascimento da mensagem do atendimento (D-225): `pending` quando
   * vai sair por um gateway (o relogio da tela), `sent` quando nao ha gateway.
   */
  private initialStatus(channel: string): MessageStatus {
    return this.whatsapp && channel === 'whatsapp' ? 'pending' : 'sent';
  }

  private async markFailed(tenantId: string, conversationId: string, messageId: string): Promise<void> {
    await this.messages.setStatus(tenantId, messageId, 'failed');
    this.emitStatusUpdated(tenantId, conversationId, messageId, 'failed');
  }

  /**
   * "Tentar de novo" (D-227): reenvia a MESMA linha — `failed` -> `pending` ->
   * `sent`/`failed`, sem mensagem nova. So mensagem do atendimento em `failed`,
   * em conversa `active` (senao `CONFLICT`). Anexo rele a midia guardada;
   * arquivo sumido = falha de novo (`MESSAGE_SEND_FAILED`).
   */
  async retryFailed(
    tenantId: string,
    conversationId: string,
    messageId: string,
    readMedia: (mediaId: string) => Promise<{ buffer: Buffer; mimeType: string; fileName: string } | null>,
  ): Promise<Message> {
    const conversation = await this.conversations.findById(tenantId, conversationId);
    if (!conversation) throw notFound({ resource: 'conversation', id: conversationId });
    const message = await this.messages.findById(tenantId, messageId);
    if (!message || message.conversationId !== conversationId) {
      throw notFound({ resource: 'message', id: messageId });
    }
    if (message.senderType !== 'agent' || message.status !== 'failed' || conversation.status !== 'active') {
      throw new BusinessError('CONFLICT', {
        reason: conversation.status !== 'active' ? 'conversation_closed' : 'not_retryable',
        status: message.status,
      });
    }
    if (!this.whatsapp || conversation.channel !== 'whatsapp') {
      // Sem gateway nao ha o que reenviar: a mensagem ja esta no CRM.
      const updated = await this.messages.setStatus(tenantId, messageId, 'sent');
      this.emitStatusUpdated(tenantId, conversationId, messageId, 'sent');
      return updated ?? message;
    }

    // Ordem do contrato (API_CONTRACTS §2): NOT_CONFIGURED -> WINDOW_CLOSED.
    await this.assertChannelReady(tenantId, conversation);
    // Mensagem por modelo (D-309) reenvia o MESMO modelo e nao depende da janela.
    const templateSend = await this.messages.findTemplateSend(tenantId, messageId);
    if (templateSend && (await this.whatsapp.connectionMode(tenantId)) !== 'cloud_api') {
      // O canal voltou para QR depois da falha: modelo nao existe la (contrato §2).
      throw new BusinessError('VALIDATION_ERROR', {
        fields: { template: 'Modelo da Meta so no WhatsApp pela API oficial (cloud_api)' },
      });
    }
    // Anexo gravado no QR e reenviado depois da troca para a API oficial: o
    // formato e conferido ANTES (400 com o motivo), nao na fila (D-314).
    const retryMediaId = templateSend ? null : mediaIdOf(message.attachmentUrl);
    if (retryMediaId) {
      const media = await readMedia(retryMediaId);
      if (media) await this.assertCloudMediaAccepted(tenantId, conversationId, media);
    }
    if (!templateSend) {
      await this.assertWindowOpen(tenantId, conversation);
      await this.assertFirstContactAllowed(tenantId, conversation);
    }
    await this.messages.setStatus(tenantId, messageId, 'pending');
    this.emitStatusUpdated(tenantId, conversationId, messageId, 'pending');

    const quote = message.quotedMessageId
      ? await this.messages.findRef(tenantId, message.quotedMessageId)
      : null;
    const whatsapp = this.whatsapp;
    try {
      const mediaId = mediaIdOf(message.attachmentUrl);
      let sent: SendResult;
      if (templateSend) {
        sent = await whatsapp.sendTemplate(tenantId, conversation.patientPhone, templateSend);
      } else if (mediaId) {
        const media = await readMedia(mediaId);
        if (!media) throw new Error('midia do anexo nao encontrada para o reenvio');
        sent = await whatsapp.sendMedia(tenantId, conversation.patientPhone, media, sendOptionsFor(quote));
      } else {
        // Resposta de participante sai de novo com o nome (D-263 item 5).
        const named =
          message.senderName !== null &&
          (await this.messages.isParticipantReply(tenantId, messageId));
        sent = await whatsapp.send(
          tenantId,
          conversation.patientPhone,
          named && message.senderName !== null
            ? withSenderName(message.senderName, message.content)
            : message.content,
          sendOptionsFor(quote),
        );
      }
      return await this.confirmSent(tenantId, conversationId, message, sent);
    } catch (err) {
      await this.markFailed(tenantId, conversationId, messageId);
      logger.error('whatsapp.retry_failed', {
        tenantId,
        conversationId,
        messageId,
        reason: err instanceof Error ? err.message : String(err),
      });
      throw new BusinessError('MESSAGE_SEND_FAILED', { messageId });
    }
  }

  /**
   * Presenca da atendente para o paciente (D-226/D-227). Best-effort: NAO
   * espera o gateway (que segura a resposta pelo `delay`) e erro vira log.
   * `NOT_FOUND` so para conversa inexistente/de outro tenant.
   */
  async sendAgentPresence(
    tenantId: string,
    conversationId: string,
    presence: OutboundPresence,
  ): Promise<void> {
    const conversation = await this.conversations.findById(tenantId, conversationId);
    if (!conversation) throw notFound({ resource: 'conversation', id: conversationId });
    if (!this.whatsapp || conversation.channel !== 'whatsapp' || conversation.status !== 'active') return;
    void this.whatsapp
      .sendPresence(tenantId, conversation.patientPhone, presence)
      .catch((err: unknown) => {
        logger.warn('whatsapp.presence_failed', {
          tenantId,
          conversationId,
          presence,
          reason: err instanceof Error ? err.message : String(err),
        });
      });
  }

  /**
   * Presenca do paciente vinda do webhook (D-226): acha a conversa pelo
   * telefone SEM criar e so emite o WS — nada e gravado. `false` = telefone
   * sem conversa neste laboratorio.
   */
  async emitPatientPresence(
    tenantId: string,
    phone: string,
    presence: PatientPresence,
    lastSeenAt: string | null,
  ): Promise<boolean> {
    const conversation = await this.conversations.findByPhone(tenantId, phone);
    if (!conversation) return false;
    this.wsHub.emitToTenant(tenantId, 'conversation.presence', {
      conversationId: conversation.id,
      presence,
      lastSeenAt,
    });
    return true;
  }

  /**
   * Mensagem que o SISTEMA manda sozinho ao paciente — reingajamento
   * (CRMLAB-62, D-211 item 5), fora do horario e boas-vindas (CRMLAB-94,
   * D-264). Mesmo caminho de `createFromAgent` (grava, notifica, so entao
   * tenta o canal), sem autor e com `automation`: a tela mostra "Mensagem
   * automatica". Falha do canal: `status = 'failed'` e `MESSAGE_SEND_FAILED`,
   * como no Composer.
   */
  async createAutomated(
    tenantId: string,
    conversationId: string,
    content: string,
    automation: MessageAutomation = 'reengagement',
  ): Promise<Message> {
    const conversation = await this.conversations.findById(tenantId, conversationId);
    if (!conversation) throw notFound({ resource: 'conversation', id: conversationId });
    if (conversation.status !== 'active') {
      throw new BusinessError('CONVERSATION_ARCHIVED', { status: conversation.status });
    }
    // D-310: automacao nao fura a janela da Cloud API (nada gravado nem enviado).
    await this.assertWindowOpen(tenantId, conversation);

    const message = await this.messages.insert(tenantId, {
      conversationId,
      senderType: 'agent',
      senderId: null,
      content,
      messageType: 'text',
      status: this.initialStatus(conversation.channel),
      automation,
    });
    this.emitNewMessage(tenantId, conversationId, message.id);

    if (!this.whatsapp || conversation.channel !== 'whatsapp') return message;

    try {
      const sent = await this.whatsapp.send(tenantId, conversation.patientPhone, content);
      return await this.confirmSent(tenantId, conversationId, message, sent);
    } catch (err) {
      await this.markFailed(tenantId, conversationId, message.id);
      logger.error('whatsapp.send_failed', {
        tenantId,
        conversationId,
        messageId: message.id,
        automation,
        reason: err instanceof Error ? err.message : String(err),
      });
      throw new BusinessError('MESSAGE_SEND_FAILED', { messageId: message.id });
    }
  }

  /**
   * Evento de sistema — a interface que ProposalService/ApprovalService usam.
   * Ver o cabecalho deste arquivo.
   */
  async createSystemEvent(
    tenantId: string,
    conversationId: string,
    content: string,
  ): Promise<Message> {
    const exists = await this.conversations.exists(tenantId, conversationId);
    if (!exists) throw notFound({ resource: 'conversation', id: conversationId });

    const message = await this.messages.insert(tenantId, {
      conversationId,
      senderType: 'system',
      senderId: null,
      content,
      messageType: 'text',
      status: 'delivered',
    });
    this.emitNewMessage(tenantId, conversationId, message.id);
    return message;
  }

  /**
   * Paciente escreveu numa conversa ENCERRADA (D-174): volta para a fila livre,
   * sem dona, com o evento de sistema ANTES da mensagem dele — quem abrir a
   * conversa le "reaberto" e logo abaixo o que o paciente mandou.
   *
   * Depois do dedupe de `createFromPatient`: reentrega nao reabre. Conversa
   * ativa e no-op (o `UPDATE ... WHERE status = 'closed'` afeta 0 linhas).
   */
  private async reopenForPatient(tenantId: string, conversationId: string): Promise<void> {
    const reopened = await this.conversations.reopenIfClosed(tenantId, conversationId, null);
    if (!reopened) return;
    await this.createSystemEvent(tenantId, conversationId, 'Atendimento reaberto pelo paciente');
    await this.audit?.log({
      tenantId,
      userId: null,
      action: 'update_conversation_status',
      entityType: 'conversation',
      entityId: conversationId,
      oldValues: { status: 'closed' },
      newValues: { status: 'active', assignedTo: null },
    });
  }

  // -------------------------------------------------------------------------
  // CRMLAB-66 — citacao, reacao, apagada/editada pelo remetente
  // -------------------------------------------------------------------------

  /**
   * Citada pelo atendente (D-221): mensagem DESTA conversa, nao apagada e nao
   * de sistema. Qualquer outro caso e `NOT_FOUND` — de outro tenant o RLS ja
   * devolve `null`, e de outra conversa nao se distingue de inexistente.
   */
  private async resolveQuote(
    tenantId: string,
    conversationId: string,
    quotedMessageId: string | null | undefined,
  ): Promise<MessageRef | null> {
    if (!quotedMessageId) return null;
    const ref = await this.messages.findRef(tenantId, quotedMessageId);
    if (!ref || ref.conversationId !== conversationId || ref.deleted || ref.senderType === 'system') {
      throw notFound({ resource: 'message', id: quotedMessageId });
    }
    return ref;
  }

  /**
   * Reacao do laboratorio pelo CRM (D-222). `emoji: null` remove. Sai para o
   * WhatsApp ANTES de gravar: falhou, nada muda e a tela recebe
   * `MESSAGE_SEND_FAILED`. Devolve a mensagem atualizada.
   */
  async setAgentReaction(
    tenantId: string,
    conversationId: string,
    messageId: string,
    userId: string,
    emoji: string | null,
  ): Promise<Message | null> {
    const conversation = await this.conversations.findById(tenantId, conversationId);
    if (!conversation) throw notFound({ resource: 'conversation', id: conversationId });
    if (conversation.status !== 'active') {
      throw new BusinessError('CONVERSATION_ARCHIVED', { status: conversation.status });
    }
    const ref = await this.messages.findRef(tenantId, messageId);
    if (!ref || ref.conversationId !== conversationId || ref.deleted || ref.senderType === 'system') {
      throw notFound({ resource: 'message', id: messageId });
    }

    // Remover o que nao existe e no-op: nem vai ao canal.
    if (emoji === null && !(await this.messages.hasReaction(tenantId, messageId, 'agent'))) {
      return this.messages.findById(tenantId, messageId);
    }

    if (this.whatsapp && conversation.channel === 'whatsapp' && ref.externalMessageId) {
      try {
        await this.whatsapp.sendReaction(
          tenantId,
          conversation.patientPhone,
          { externalId: ref.externalMessageId, fromMe: ref.senderType === 'agent' },
          emoji ?? '',
        );
      } catch (err) {
        logger.error('whatsapp.send_reaction_failed', {
          tenantId,
          conversationId,
          messageId,
          reason: err instanceof Error ? err.message : String(err),
        });
        throw new BusinessError('MESSAGE_SEND_FAILED', { messageId });
      }
    }

    if (emoji === null) {
      await this.messages.deleteReaction(tenantId, messageId, 'agent');
    } else {
      await this.messages.upsertReaction(tenantId, {
        messageId,
        reactorType: 'agent',
        userId,
        emoji,
      });
    }
    this.emitMessageUpdated(tenantId, conversationId, messageId);
    return this.messages.findById(tenantId, messageId);
  }

  /**
   * Reacao que chegou pelo webhook (D-222). `fromMe` = celular do laboratorio
   * (ou o eco da reacao feita pelo CRM, que preserva o autor se o emoji e o
   * mesmo). `emoji: ''` remove.
   */
  async applyInboundReaction(
    tenantId: string,
    input: { targetExternalId: string; fromMe: boolean; emoji: string },
  ): Promise<TargetOutcome> {
    const ref = await this.messages.findRefByExternalId(tenantId, input.targetExternalId);
    if (!ref) return 'alvo_desconhecido';
    if (ref.deleted || ref.senderType === 'system') return 'sem_efeito';

    const reactorType = input.fromMe ? 'agent' : 'patient';
    if (input.emoji.length === 0) {
      const removed = await this.messages.deleteReaction(tenantId, ref.id, reactorType);
      if (!removed) return 'sem_efeito';
    } else {
      await this.messages.upsertReaction(tenantId, {
        messageId: ref.id,
        reactorType,
        userId: null,
        emoji: input.emoji,
        keepUserOnSameEmoji: input.fromMe,
      });
    }
    this.emitMessageUpdated(tenantId, ref.conversationId, ref.id);
    return 'aplicado';
  }

  /**
   * "Apagar para todos" pelo remetente (D-220): ESCONDE (`deleted_at`), nunca
   * apaga. `deleted_by` e o lado da original — no WhatsApp so o autor apaga para
   * todos. Audit log sem o texto.
   */
  async applySenderDelete(tenantId: string, targetExternalId: string): Promise<TargetOutcome> {
    const ref = await this.messages.findRefByExternalId(tenantId, targetExternalId);
    if (!ref) return 'alvo_desconhecido';
    if (ref.senderType === 'system') return 'sem_efeito';
    const deletedBy = ref.senderType === 'patient' ? 'patient' : 'agent';

    const deletedAt = await this.messages.markDeleted(tenantId, ref.id, deletedBy);
    if (!deletedAt) return 'sem_efeito';

    await this.audit?.log({
      tenantId,
      userId: null,
      action: 'message_deleted_by_sender',
      entityType: 'message',
      entityId: ref.id,
      oldValues: { deletedAt: null },
      newValues: { deletedAt, deletedBy, externalId: targetExternalId },
    });
    this.emitMessageUpdated(tenantId, ref.conversationId, ref.id);
    return 'aplicado';
  }

  /**
   * Edicao pelo remetente (D-220): texto novo em `content`, o anterior em
   * `message_edits`. Audit log sem o texto (so o id da versao guardada).
   */
  async applySenderEdit(
    tenantId: string,
    targetExternalId: string,
    newContent: string,
  ): Promise<TargetOutcome> {
    const ref = await this.messages.findRefByExternalId(tenantId, targetExternalId);
    if (!ref) return 'alvo_desconhecido';
    if (ref.senderType === 'system') return 'sem_efeito';
    const editedBy = ref.senderType === 'patient' ? 'patient' : 'agent';
    // Resposta de participante sai com `*Nome*` (D-263); a bolha guarda sem.
    // Sem isto o eco da edicao feita pelo CRM (D-280) viraria uma 2a edicao.
    const content =
      ref.senderType === 'agent' && (await this.messages.isParticipantReply(tenantId, ref.id))
        ? stripSenderName(newContent)
        : newContent;

    const edit = await this.messages.applyEdit(tenantId, ref.id, content, editedBy);
    if (!edit) return 'sem_efeito';

    await this.audit?.log({
      tenantId,
      userId: null,
      action: 'message_edited_by_sender',
      entityType: 'message',
      entityId: ref.id,
      newValues: { editedAt: edit.editedAt, editedBy, editId: edit.editId, externalId: targetExternalId },
    });
    this.emitMessageUpdated(tenantId, ref.conversationId, ref.id);
    return 'aplicado';
  }

  // -------------------------------------------------------------------------
  // CRMLAB-105 — a autora edita / apaga para todos pelo CRM (D-280)
  // -------------------------------------------------------------------------

  /**
   * Edita texto/legenda de mensagem que a PROPRIA atendente mandou pelo CRM.
   * Ordem (D-280 item 4): valida -> gateway -> so entao grava (`message_edits`
   * + `edited_at`) + audit com o `userId` + WS. Gateway recusou: nada muda e
   * a API responde `MESSAGE_SEND_FAILED`.
   */
  async editByAuthor(
    tenantId: string,
    conversationId: string,
    messageId: string,
    userId: string,
    content: string,
  ): Promise<Message> {
    const target = await this.authorTarget(tenantId, conversationId, messageId, userId, 'edit');
    const { message } = target;
    if (message.messageType !== 'text' && content.length > MAX_CAPTION_LENGTH) {
      throw new BusinessError('VALIDATION_ERROR', { field: 'content', max: MAX_CAPTION_LENGTH });
    }
    // Mesmo texto: nada a corrigir, nem vai ao canal.
    if (content === message.content) return message;

    // Resposta de participante sai de novo com o nome (D-263 item 5).
    const named =
      message.senderName !== null && (await this.messages.isParticipantReply(tenantId, messageId));
    const outbound = named && message.senderName !== null ? withSenderName(message.senderName, content) : content;
    await this.callGateway(target, messageId, 'edit', (whatsapp) =>
      whatsapp.editMessage(tenantId, target.phone, target.externalId, outbound),
    );

    // `null` = o eco do webhook chegou antes e ja gravou (idempotente): o
    // audit da atendente sai do mesmo jeito.
    const edit = await this.messages.applyEdit(tenantId, messageId, content, 'agent');
    await this.audit?.log({
      tenantId,
      userId,
      action: 'edit_message',
      entityType: 'message',
      entityId: messageId,
      oldValues: { content: message.content },
      newValues: { content, editedAt: edit?.editedAt ?? null, editId: edit?.editId ?? null },
    });
    this.emitMessageUpdated(tenantId, conversationId, messageId);
    return (await this.messages.findById(tenantId, messageId)) ?? message;
  }

  /**
   * "Apagar para todos" da autora (D-280): ESCONDE (`deleted_at`,
   * `deleted_by = 'agent'`), nunca apaga — o texto fica na linha e no audit.
   */
  async deleteByAuthor(
    tenantId: string,
    conversationId: string,
    messageId: string,
    userId: string,
  ): Promise<void> {
    const target = await this.authorTarget(tenantId, conversationId, messageId, userId, 'delete');
    await this.callGateway(target, messageId, 'delete', (whatsapp) =>
      whatsapp.deleteMessage(tenantId, target.phone, target.externalId),
    );

    const deletedAt = await this.messages.markDeleted(tenantId, messageId, 'agent');
    await this.audit?.log({
      tenantId,
      userId,
      action: 'delete_message',
      entityType: 'message',
      entityId: messageId,
      oldValues: { content: target.message.content, deletedAt: null },
      newValues: { deletedAt, deletedBy: 'agent' },
    });
    this.emitMessageUpdated(tenantId, conversationId, messageId);
  }

  /**
   * O canal da conversa deixa a autora editar/apagar (D-280)? Vai no
   * `GET /conversations/:id` como `canEditMessages` — a tela esconde os itens.
   */
  async canEditMessages(tenantId: string, channel: string): Promise<boolean> {
    if (!this.whatsapp || channel !== 'whatsapp') return false;
    return this.whatsapp.canEditMessages(tenantId);
  }

  /**
   * Regras de D-280 itens 1-3 (`messageAuthorActionBlock`, a mesma da tela) +
   * o que so o backend sabe: id externo e canal. Outra autora = `FORBIDDEN`;
   * prazo/estado = `CONFLICT` com `details.reason`.
   */
  private async authorTarget(
    tenantId: string,
    conversationId: string,
    messageId: string,
    userId: string,
    action: 'edit' | 'delete',
  ): Promise<{
    tenantId: string;
    message: Message;
    phone: string;
    externalId: string;
    whatsapp: WhatsAppService;
  }> {
    const conversation = await this.conversations.findById(tenantId, conversationId);
    if (!conversation) throw notFound({ resource: 'conversation', id: conversationId });
    const message = await this.messages.findById(tenantId, messageId);
    if (!message || message.conversationId !== conversationId) {
      throw notFound({ resource: 'message', id: messageId });
    }
    const block = messageAuthorActionBlock(message, action, userId);
    if (block === 'not_author') throw new BusinessError('FORBIDDEN', { reason: block });
    if (block) throw new BusinessError('CONFLICT', { reason: block });

    const ref = await this.messages.findRef(tenantId, messageId);
    if (!ref?.externalMessageId) throw new BusinessError('CONFLICT', { reason: 'not_sent' });
    if (!this.whatsapp || !(await this.canEditMessages(tenantId, conversation.channel))) {
      throw new BusinessError('CONFLICT', { reason: 'channel_unsupported' });
    }
    return {
      tenantId,
      message,
      phone: conversation.patientPhone,
      externalId: ref.externalMessageId,
      whatsapp: this.whatsapp,
    };
  }

  /** Gateway falhou/recusou => log + `MESSAGE_SEND_FAILED`, antes de gravar qualquer coisa. */
  private async callGateway(
    target: { tenantId: string; message: Message; whatsapp: WhatsAppService },
    messageId: string,
    kind: 'edit' | 'delete',
    call: (whatsapp: WhatsAppService) => Promise<void>,
  ): Promise<void> {
    try {
      await call(target.whatsapp);
    } catch (err) {
      logger.error(kind === 'edit' ? 'whatsapp.edit_failed' : 'whatsapp.delete_failed', {
        tenantId: target.tenantId,
        conversationId: target.message.conversationId,
        messageId,
        reason: err instanceof Error ? err.message : String(err),
      });
      throw new BusinessError('MESSAGE_SEND_FAILED', { messageId });
    }
  }

  /**
   * Status vindo do callback do canal (Cloud API) ou do ack do Evolution.
   * `null` = id externo de outro tenant OU status que nao sobe (D-225: nunca
   * rebaixa). Mudou -> `message.status_updated`.
   */
  async applyExternalStatus(
    tenantId: string,
    externalId: string,
    status: MessageStatus,
  ): Promise<Message | null> {
    const updated = await this.messages.setStatusByExternalId(tenantId, externalId, status);
    if (updated) this.emitStatusUpdated(tenantId, updated.conversationId, updated.id, updated.status);
    return updated;
  }

  /** `pricing.category` do status da Meta (D-312 item 1). Sem WS: nao muda nada na tela. */
  async applyExternalPricing(
    tenantId: string,
    externalId: string,
    category: WhatsAppPricingCategory,
  ): Promise<boolean> {
    return this.messages.setPricingCategoryByExternalId(tenantId, externalId, category);
  }

  /** Tique mudou (D-225). O front invalida so a conversa — nao e mensagem nova. */
  private emitStatusUpdated(
    tenantId: string,
    conversationId: string,
    messageId: string,
    status: MessageStatus,
  ): void {
    this.wsHub.emitToTenant(tenantId, 'message.status_updated', { conversationId, messageId, status });
  }

  /**
   * Room = tenantId, SEMPRE. Emitir para outra room seria vazar a existencia de
   * uma conversa para um laboratorio que nao e o dono dela.
   */
  private emitNewMessage(
    tenantId: string,
    conversationId: string,
    messageId: string,
    /** Mensagem de pessoa do laboratorio: muda a "ultima mensagem" das propostas (D-348). */
    extra: { fromTeam?: true } = {},
  ): void {
    this.wsHub.emitToTenant(tenantId, 'conversation.new_message', {
      conversationId,
      messageId,
      ...extra,
    });
  }

  /** Reacao/edicao/apagamento (D-223) — nunca `new_message`, que conta como nova. */
  private emitMessageUpdated(tenantId: string, conversationId: string, messageId: string): void {
    this.wsHub.emitToTenant(tenantId, 'conversation.message_updated', { conversationId, messageId });
  }
}

/** `/api/v1/media/<id>` -> `<id>`. Outra URL (ou nenhuma) = mensagem sem midia nossa. */
function mediaIdOf(attachmentUrl: string | null): string | null {
  const match = attachmentUrl ? /^\/api\/v1\/media\/([0-9a-f-]{36})$/i.exec(attachmentUrl) : null;
  return match?.[1] ?? null;
}

/** Citada -> opcoes do driver. Sem id externo, sai sem citacao para o canal (D-221 item 4). */
function sendOptionsFor(quote: MessageRef | null): SendOptions {
  if (!quote?.externalMessageId) return {};
  const quoted: QuotedRef = {
    externalId: quote.externalMessageId,
    fromMe: quote.senderType !== 'patient',
    content: quote.content,
  };
  return { quoted };
}

/**
 * Monta o MessageService a partir das dependencias do kernel — o caminho que
 * os outros modulos de API usam para conseguir `createSystemEvent`.
 *
 *   const messages = createMessageService(deps);
 *   await messages.createSystemEvent(ctx.tenantId, conversationId, 'Orcamento enviado');
 *
 * `whatsapp` e opcional: quem so precisa de evento de sistema nao carrega o
 * adapter do canal externo.
 */
export function createMessageService(
  deps: ApiModuleDeps,
  overrides: { whatsapp?: WhatsAppService } = {},
): MessageService {
  return new MessageService({
    messages: new MessageRepository(deps.db),
    conversations: new ConversationRepository(deps.db),
    wsHub: deps.wsHub,
    whatsapp: overrides.whatsapp ?? createWhatsAppService(deps.db),
    audit: createAuditService(deps.db),
    firstContact: createFirstContactGuard({ db: deps.db }),
    windowGuard: createWhatsAppWindowGuard({ db: deps.db }),
  });
}
