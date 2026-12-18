/**
 * Eventos WebSocket. FRONTEND_BACKEND.md "Real-time".
 * Regra: evento e NOTIFICACAO, nao transporte de dados — payload carrega so IDs.
 */

import type { MessageStatus, PatientPresence } from './conversation.types.js';

export type WsEventName =
  | 'conversation.new_message'
  | 'conversation.message_updated'
  | 'conversation.presence'
  | 'message.status_updated'
  | 'proposal.created'
  | 'proposal.status_changed'
  | 'proposal.updated'
  | 'approval.requested'
  | 'approval.decided'
  | 'internal_chat.new_message'
  | 'internal_chat.message_updated'
  | 'internal_chat.channel_read'
  | 'channel.connection_changed'
  | 'proposal.stale_alert'
  | 'proposal.reminder_due'
  | 'user.presence_changed';

export interface WsEventPayloads {
  /**
   * `fromTeam` so quando a mensagem e de PESSOA do laboratorio (CRM ou celular):
   * e o que muda a "ultima mensagem" das propostas (CRMLAB-217, D-348).
   */
  'conversation.new_message': { conversationId: string; messageId: string; fromTeam?: true };
  /**
   * Reacao, edicao ou apagamento de uma mensagem que ja existia (CRMLAB-66, D-223).
   * Separado de `new_message` de proposito: nao e mensagem nova (sem aviso/som/badge).
   */
  'conversation.message_updated': { conversationId: string; messageId: string };
  /**
   * Presenca do paciente (D-226). EXCECAO declarada a regra "so ids": nada e
   * gravado, entao nao ha o que refazer por fetch — o valor vai no payload.
   * `lastSeenAt` so com `offline` e quando o paciente nao esconde o "visto por ultimo".
   */
  'conversation.presence': {
    conversationId: string;
    presence: PatientPresence;
    lastSeenAt: string | null;
  };
  /** Tique da mensagem subiu (D-225) — o frontend invalida so `['conversation', id]`. */
  'message.status_updated': { conversationId: string; messageId: string; status: MessageStatus };
  /** Proposta nova que o usuario nao criou pela tela — hoje so a origem `bitlab` (CRMLAB-57, D-196). */
  'proposal.created': { proposalId: string };
  'proposal.status_changed': { proposalId: string; status: string };
  /** Itens, desconto ou medico solicitante mudaram (CRMLAB-12, D-132). */
  'proposal.updated': { proposalId: string };
  'approval.requested': { proposalId: string };
  'approval.decided': { proposalId: string; decision: 'approved' | 'rejected' };
  'internal_chat.new_message': { channelId: string; messageId: string };
  /**
   * A autora editou ou apagou para todos uma mensagem interna (CRMLAB-117, D-282).
   * Separado de `new_message` de proposito: nao e mensagem nova (sem aviso/badge).
   */
  'internal_chat.message_updated': { channelId: string; messageId: string };
  /**
   * `userId` abriu o canal e passou de mensagem de outra pessoa (CRMLAB-123, D-301):
   * o ✓✓ de quem escreveu pode ter virado. DM: so para o outro participante; canal:
   * tenant inteiro. Traz o "lido ate" desse leitor (mesmos campos de
   * `InternalChannelReader`): a tela atualiza o `readState` SEM refazer GET — num canal,
   * cada leitura de qualquer pessoa chega a todas as abas do laboratorio (CRMLAB-122).
   */
  'internal_chat.channel_read': {
    channelId: string;
    userId: string;
    /** `created_at` da mensagem mais recente ate esta leitura; `null` = canal vazio ao ler. */
    readUpTo: string | null;
    /** `channel_reads.last_read_at` gravado nesta leitura. */
    lastReadAt: string;
  };
  /**
   * Conexao do canal externo mudou (hoje: WhatsApp por QR). `connected: false`
   * e o caso que motivou o evento — ver a nota em `docs/ARCHITECTURE.md`.
   * `requiresNewQr` (D-184): `true` quando o gateway informou `statusReason: 401`
   * — a sessao foi apagada e so um QR novo reconecta. Ausente = `false`.
   */
  'channel.connection_changed': { channel: string; connected: boolean; requiresNewQr?: boolean };
  /**
   * Cartão parado em "Novo orçamento" há `hours` h (CRMLAB-59, D-207). Só para o
   * responsável — ou, sem responsável, gestores e admins —, uma vez por entrada.
   */
  /** D-267: `minutes` desde a entrada; `hours` (inteiras) mantido por compatibilidade. */
  'proposal.stale_alert': { proposalId: string; minutes: number; hours: number };
  /** Lembrete de contato venceu (CRMLAB-102, D-272). Uma vez por lembrete, só para quem cuida do cartão. */
  'proposal.reminder_due': { proposalId: string; reminderId: string; dueDate: string };
  /**
   * O status de uma pessoa da equipe pode ter mudado (CRMLAB-120, D-286): entrou,
   * saiu (20 s depois da última aba), trocou o status ou ficou parada/voltou.
   * Só o ID — o cliente refaz `GET /users/presence`.
   */
  'user.presence_changed': { userId: string };
}

export interface WsEvent<E extends WsEventName = WsEventName> {
  event: E;
  data: WsEventPayloads[E];
}

/**
 * Codigo de close do WebSocket quando o cookie de sessao (CRMLAB-33, D-151)
 * falta, e invalido ou expirou no momento do handshake. Faixa 4000-4999 e de
 * uso livre da aplicacao (RFC 6455 §7.4.2) — o servidor SEMPRE completa o
 * handshake (101) antes de fechar com este codigo, porque um upgrade
 * recusado a nivel HTTP (4xx cru) nao expoe o status para o JavaScript do
 * browser (limitacao da API `WebSocket`, nao um detalhe deste projeto) e o
 * cliente perderia o unico sinal que usa para decidir "tento refresh antes
 * de reconectar" em vez de so cair no backoff generico.
 */
export const WS_CLOSE_UNAUTHORIZED = 4401;

/**
 * Codigo de close usado quando o servidor derruba o socket MAIS ANTIGO do
 * mesmo usuario por causa do teto de sockets por usuario (CRMLAB-33).
 *
 * Existe porque `terminate()` chega no browser como 1006 (queda anormal), que
 * o cliente trata como perda de rede e reconecta na hora: com 6 abas abertas,
 * cada reconexao estourava o teto de novo e evictava a proxima mais velha,
 * para sempre — e cada reconexao dispara `invalidateQueries()` naquela aba.
 * Com um codigo proprio, o cliente sabe que a decisao foi do servidor e NAO
 * tenta de novo.
 */
export const WS_CLOSE_TOO_MANY_SOCKETS = 4409;
