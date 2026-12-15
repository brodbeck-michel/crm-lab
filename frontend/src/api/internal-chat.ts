import type {
  Channel,
  CreateDirectChannelRequest,
  EditInternalMessageRequest,
  ListChannelsResponse,
  ListChatDirectoryResponse,
  ListInternalMessagesResponse,
  InternalMessage,
  PaginationQuery,
  SendInternalAttachmentBody,
  SendInternalMessageRequest,
} from '@crm-lab/shared';
import { http } from './client';
import type { QueryParams } from './client';

/**
 * docs/domain/WORKFLOWS.md §6 — Chat Interno.
 * Mensagem pode anexar `attachedProposalId`, que a tela renderiza como
 * `ProposalCard` clicável (abre o Modal da Proposta).
 */
/** Canais que existem no servidor mas a tela não mostra (D-321). */
const HIDDEN_CHANNEL_KEYS = new Set(['geral']);

export const internalChatApi = {
  /**
   * CRMLAB-151 (D-321): o canal `geral` fica oculto na tela — lista, contador da Sidebar e
   * avisos usam todos esta chamada. O canal e as mensagens continuam no servidor.
   */
  channels: async (): Promise<ListChannelsResponse> => {
    const response = await http.get<ListChannelsResponse>('/internal-chat/channels');
    return {
      ...response,
      channels: response.channels.filter((channel) => !HIDDEN_CHANNEL_KEYS.has(channel.key)),
    };
  },

  /**
   * `POST /internal-chat/channels/:id/read` — 204, sem corpo, idempotente.
   * É o que zera `Channel.unreadCount` (D-068). A tela chama ao ABRIR o canal:
   * `messages` abaixo NÃO marca como lido de propósito (ler página antiga do
   * histórico não é ter visto a mensagem nova).
   */
  markRead: (channelId: string) => http.post<void>(`/internal-chat/channels/${channelId}/read`),

  messages: (channelId: string, query: PaginationQuery = {}) =>
    http.get<ListInternalMessagesResponse>(
      `/internal-chat/channels/${channelId}/messages`,
      query as QueryParams,
    ),

  send: (channelId: string, body: SendInternalMessageRequest) =>
    http.post<InternalMessage>(`/internal-chat/channels/${channelId}/messages`, body),

  /**
   * `POST /internal-chat/channels/:id/attachments` (CRMLAB-101, D-271) — um arquivo
   * por mensagem, base64 em JSON; `content` é a legenda (opcional). `scanId` da fila
   * Digitalizações no lugar do arquivo (CRMLAB-216, D-346).
   */
  sendAttachment: (channelId: string, body: SendInternalAttachmentBody) =>
    http.post<InternalMessage>(`/internal-chat/channels/${channelId}/attachments`, body),

  /** A autora corrige o texto (CRMLAB-117, D-282). */
  editMessage: (channelId: string, messageId: string, body: EditInternalMessageRequest) =>
    http.patch<InternalMessage>(`/internal-chat/channels/${channelId}/messages/${messageId}`, body),

  /** A autora apaga para todos (CRMLAB-117, D-282). 204. */
  deleteMessage: (channelId: string, messageId: string) =>
    http.delete<void>(`/internal-chat/channels/${channelId}/messages/${messageId}`),

  /** Diretório de quem dá para abrir DM (D-101) — exclui o próprio usuário e inativos. */
  directory: () => http.get<ListChatDirectoryResponse>('/internal-chat/users'),

  /**
   * `POST /internal-chat/dms` — get-or-create idempotente (D-101, 200 não 201).
   * Clicar num usuário com quem já existe DM só devolve o mesmo canal de novo.
   */
  startDirectChannel: (body: CreateDirectChannelRequest) =>
    http.post<Channel>('/internal-chat/dms', body),
};
