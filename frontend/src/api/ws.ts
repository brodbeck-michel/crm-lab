import type { InvalidateQueryFilters, QueryClient, QueryKey } from '@tanstack/react-query';
import {
  WS_CLOSE_TOO_MANY_SOCKETS,
  WS_CLOSE_UNAUTHORIZED,
  formatStaleDuration,
  type ListProposalsQuery,
  type WsEvent,
  type WsEventName,
  type WsEventPayloads,
} from '@crm-lab/shared';
import { refreshAccessToken as refreshAccessTokenDefault } from './client';
import { queryKeys, queryScopes } from './query-keys';
import { usePresenceStore } from '@/stores/presence.store';
import { getTabPresence } from '@/lib/tab-presence';
import { useInternalChatReadsStore } from '@/stores/internal-chat-reads.store';

/**
 * Cliente WebSocket (docs/contracts/FRONTEND_BACKEND.md — "Real-time").
 *
 * REGRA: evento WS é NOTIFICAÇÃO, não transporte de dados. O payload carrega
 * só IDs; ao receber, o cliente invalida a query certa e o TanStack Query
 * refaz o fetch. NUNCA se faz patch manual no cache aqui.
 *
 * Reconexão com backoff exponencial. Ao (re)conectar depois de uma queda,
 * invalida TODAS as queries ativas — pode ter havido evento perdido durante
 * a desconexão.
 *
 * CRMLAB-33 — autenticação por cookie, não mais `?token=` na URL: o cookie
 * httpOnly `crm_refresh` (CRMLAB-32) vai sozinho no handshake (mesmo origin).
 * Se o servidor recusa (cookie ausente/expirado), fecha com o código
 * `WS_CLOSE_UNAUTHORIZED` — o único sinal que este cliente tem para decidir
 * "tento renovar a sessão antes de reconectar" em vez de só cair no backoff
 * genérico (rede instável, deploy em andamento, etc).
 */

/** Superfície mínima do WebSocket — permite injetar um fake nos testes. */
export interface WebSocketLike {
  readyState: number;
  close: (code?: number, reason?: string) => void;
  onopen: ((event: unknown) => void) | null;
  onclose: ((event: { code?: number }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
}

export interface WsClientOptions {
  queryClient: QueryClient;
  /** Padrão: `VITE_WS_URL`. */
  url?: string;
  /** Padrão: `new WebSocket(url)`. */
  socketFactory?: (url: string) => WebSocketLike;
  /**
   * Toast dos eventos com feedback visível (`approval.decided`,
   * `channel.connection_changed`).
   *
   * `tone` existe porque nem todo evento e boa noticia: a queda do canal
   * (`channel.connection_changed`) precisa de `attention`, nao do `positive`
   * que servia a todos quando o unico toast era "proposta aprovada".
   */
  toast?: (message: string, tone?: WsToastTone) => unknown;
  /** Backoff: 1s, 2s, 4s… até o teto. */
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Depois de N tentativas seguidas falhando, desiste e avisa por toast. */
  maxAttempts?: number;
  /** Injetável nos testes. Padrão: `refreshAccessToken` de `./client`. */
  refreshAccessToken?: () => Promise<string>;
  /**
   * Aba oculta por mais que isto: reconexão pausa (não conta tentativa) até a
   * aba voltar a ficar visível, quando reconecta na hora. Evita gastar as
   * `maxAttempts` enquanto o usuário só trocou de aba.
   */
  visibilityHiddenPauseMs?: number;
  /**
   * CRMLAB-122 (D-288): junta as invalidações que chegam dentro desta janela
   * numa só (uma rajada de 3 mensagens do paciente + os tiques vira UM refetch
   * de cada lista, não três). `0` (padrão, usado nos testes) = imediato.
   */
  invalidateBatchMs?: number;
  /**
   * CRMLAB-122 (D-288): com a aba ESCONDIDA, evento WS só marca a query como
   * velha (`refetchType: 'none'`) — o refetch acontece quando a aba volta a
   * ficar visível. Exceção: as queries para as quais isto devolve `true`
   * (o aviso de mensagem nova) continuam vivas na aba eleita por
   * `keepsBackgroundAlive`. Padrão: nenhuma.
   */
  isBackgroundLive?: (queryKey: QueryKey) => boolean;
  /** Padrão: `getTabPresence().keepsBackgroundAlive()` (lib/tab-presence). */
  keepsBackgroundAlive?: () => boolean;
}

/**
 * O que `applyWsEvent` precisa do QueryClient. `QueryClient` satisfaz; o
 * cliente WS passa um invólucro que respeita aba escondida e lote (D-288).
 */
export interface WsQueryInvalidator {
  invalidateQueries: (filters: InvalidateQueryFilters) => Promise<void>;
}

let realtimeConnected = false;

/**
 * `true` com o WebSocket da aba aberto. Polling de rede de segurança usa para
 * esticar o intervalo quando o WS já traz os eventos (CRMLAB-122, D-288).
 */
export function isRealtimeConnected(): boolean {
  return realtimeConnected;
}

/** Contador de não lidas da barra lateral (D-277) — refeito à parte no `new_message`. */
function isUnreadCountKey(queryKey: QueryKey): boolean {
  const target = queryKeys.conversationUnreadCount();
  return queryKey.length === target.length && queryKey[0] === target[0] && queryKey[1] === target[1];
}

export interface WsClient {
  connect: () => void;
  disconnect: () => void;
  isConnected: () => boolean;
  /** Quantas tentativas de reconexão já falharam em sequência. */
  reconnectAttempts: () => number;
  /** Exposto para teste: o atraso que a próxima tentativa usaria. */
  nextDelayMs: () => number;
  /** `true` depois de esgotar `maxAttempts` — parou de tentar reconectar sozinho. */
  hasGivenUp: () => boolean;
}

export function wsBaseUrl(): string {
  const url = import.meta.env.VITE_WS_URL;
  return typeof url === 'string' && url.length > 0 ? url : 'ws://localhost:3000/ws';
}

export function parseWsEvent(raw: unknown): WsEvent | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Partial<WsEvent>;
    if (!parsed || typeof parsed.event !== 'string') return null;
    return parsed as WsEvent;
  } catch {
    return null;
  }
}

/**
 * Propostas que mostram a "última mensagem" (CRMLAB-217, D-348): pipeline, ficha
 * do contato e modal. As listas do Atendimento (por conversa e "sem conversa")
 * não mostram — ficam fora para não gastar requisição a cada envio (D-288).
 */
function invalidateLastMessage(queryClient: WsQueryInvalidator): void {
  void queryClient.invalidateQueries({
    queryKey: queryScopes.proposals,
    predicate: ({ queryKey: [, filters] }) => {
      const f = (filters ?? {}) as ListProposalsQuery;
      return !f.conversationId && !f.withoutConversation;
    },
  });
  void queryClient.invalidateQueries({ queryKey: queryScopes.proposal });
}

export type WsToastTone = 'positive' | 'attention';

/**
 * Mapa evento → invalidação. É a tabela de FRONTEND_BACKEND.md, literal.
 * Sempre `invalidateQueries`, nunca `setQueryData`. Única exceção:
 * `conversation.presence` (D-226), que vai para `usePresenceStore`.
 */
export function applyWsEvent(
  queryClient: WsQueryInvalidator,
  event: WsEvent,
  toast?: (message: string, tone?: WsToastTone) => unknown,
): void {
  const name: WsEventName = event.event;

  switch (name) {
    // CRMLAB-66/D-223: reação, edição ou apagamento — mesma invalidação, sem
    // contar como mensagem nova (o aviso do CRMLAB-72 escuta só `new_message`).
    case 'conversation.message_updated':
    case 'conversation.new_message': {
      const data = event.data as WsEventPayloads['conversation.new_message'];
      // Enviada por pessoa do laboratório, ou apagada/editada: a última mudou (D-348).
      if (data.fromTeam || name === 'conversation.message_updated') {
        invalidateLastMessage(queryClient);
      }
      // CRMLAB-122: o contador fica FORA desta invalidação — ele é refeito logo
      // abaixo, depois do detalhe. Antes saía duas vezes por mensagem.
      void queryClient.invalidateQueries({
        queryKey: queryScopes.conversations,
        predicate: (query) => !isUnreadCountKey(query.queryKey),
      });
      // Conversa ABERTA: o refetch do detalhe zera `unread_count` no servidor
      // (GET = markAsRead); o contador da barra lateral (D-277) e refeito
      // DEPOIS dele, senao mostraria "1" enquanto a atendente le a mensagem.
      void queryClient
        .invalidateQueries({ queryKey: queryKeys.conversation(data.conversationId) })
        .then(() =>
          queryClient.invalidateQueries({ queryKey: queryKeys.conversationUnreadCount() }),
        );
      return;
    }

    // CRMLAB-67/D-225: tique subiu. Só a conversa — a lista não muda por um tique
    // e o aviso de mensagem nova (CRMLAB-72) não escuta este evento.
    case 'message.status_updated': {
      const data = event.data as WsEventPayloads['message.status_updated'];
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversation(data.conversationId) });
      // Envio que falhou não conta; a nova tentativa volta a contar (D-348).
      if (data.status === 'failed' || data.status === 'pending') invalidateLastMessage(queryClient);
      return;
    }

    // CRMLAB-67/D-226: presença do paciente. Exceção declarada ao "sempre
    // invalidate": não existe no servidor, então vai direto para o store.
    case 'conversation.presence': {
      const data = event.data as WsEventPayloads['conversation.presence'];
      usePresenceStore.getState().setPresence(data.conversationId, data.presence, data.lastSeenAt);
      return;
    }

    // CRMLAB-57/D-196: proposta nasceu do orçamento do Bitlab — o cartão aparece no Kanban.
    case 'proposal.created': {
      void queryClient.invalidateQueries({ queryKey: queryScopes.proposals });
      return;
    }

    case 'proposal.status_changed': {
      const data = event.data as { proposalId: string };
      void queryClient.invalidateQueries({ queryKey: queryScopes.proposals });
      void queryClient.invalidateQueries({ queryKey: queryKeys.proposal(data.proposalId) });
      return;
    }

    // CRMLAB-12/D-132: itens, desconto ou médico solicitante mudaram.
    case 'proposal.updated': {
      const data = event.data as { proposalId: string };
      void queryClient.invalidateQueries({ queryKey: queryScopes.proposals });
      void queryClient.invalidateQueries({ queryKey: queryKeys.proposal(data.proposalId) });
      return;
    }

    case 'approval.requested': {
      const data = event.data as { proposalId: string };
      // A lista de pendentes + o contador de Decisões e o aviso ao gestor (CRMLAB-146).
      void queryClient.invalidateQueries({ queryKey: queryScopes.proposals });
      void queryClient.invalidateQueries({ queryKey: queryKeys.proposal(data.proposalId) });
      void queryClient.invalidateQueries({ queryKey: queryScopes.operations });
      return;
    }

    case 'approval.decided': {
      const data = event.data as { proposalId: string; decision: 'approved' | 'rejected' };
      toast?.(
        data.decision === 'approved'
          ? 'Proposta aprovada pelo gestor.'
          : 'Proposta rejeitada pelo gestor.',
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.proposal(data.proposalId) });
      void queryClient.invalidateQueries({ queryKey: queryScopes.proposals });
      void queryClient.invalidateQueries({ queryKey: queryScopes.operations });
      return;
    }

    // CRMLAB-59/D-207: cartão parado em "Novo orçamento" — uma vez por entrada na coluna.
    case 'proposal.stale_alert': {
      const data = event.data as WsEventPayloads['proposal.stale_alert'];
      toast?.(
        `Um cartão está parado em "Novo orçamento" há ${formatStaleDuration(data.minutes)} sem envio.`,
        'attention',
      );
      void queryClient.invalidateQueries({ queryKey: queryScopes.proposals });
      return;
    }

    // CRMLAB-102/D-272: lembrete de contato venceu — uma vez por lembrete, só para quem cuida.
    case 'proposal.reminder_due': {
      const data = event.data as WsEventPayloads['proposal.reminder_due'];
      toast?.('Um lembrete de contato de proposta venceu hoje.', 'attention');
      void queryClient.invalidateQueries({ queryKey: queryScopes.proposals });
      void queryClient.invalidateQueries({ queryKey: queryKeys.proposal(data.proposalId) });
      return;
    }

    // CRMLAB-117/D-282: edição ou apagamento pela autora — mesma invalidação
    // (apagada sai do `unreadCount`), sem contar como mensagem nova.
    case 'internal_chat.message_updated':
    case 'internal_chat.new_message': {
      const data = event.data as { channelId: string };
      void queryClient.invalidateQueries({ queryKey: queryKeys.internalChannels() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.internalMessages(data.channelId) });
      return;
    }

    // CRMLAB-123/D-301: alguém leu o canal — o ✓✓ de quem escreveu pode ter
    // virado. Exceção ao "sempre invalidate", como a presença: o payload traz o
    // "lido até" e vai direto para o store, SEM GET. Num canal o evento vai para
    // o tenant inteiro a cada leitura; refazer as mensagens aqui, em cada aba,
    // traria de volta os 429 do CRMLAB-122.
    case 'internal_chat.channel_read': {
      const data = event.data as WsEventPayloads['internal_chat.channel_read'];
      useInternalChatReadsStore.getState().applyRead(data);
      return;
    }

    // CRMLAB-120/D-286: status de alguém da equipe pode ter mudado — refaz a lista.
    case 'user.presence_changed': {
      void queryClient.invalidateQueries({ queryKey: queryKeys.usersPresence() });
      return;
    }

    // Auditoria de 2026-09-17: a sessao do WhatsApp caiu e quem estava
    // atendendo continuou achando que o canal respondia. A queda avisa na
    // hora; a reconexao nao precisa de toast (o card ja muda sozinho).
    case 'channel.connection_changed': {
      const data = event.data as WsEventPayloads['channel.connection_changed'];
      // D-184: com `requiresNewQr` a sessão foi apagada no gateway e não volta
      // sozinha — o aviso diz o que fazer em vez de deixar esperar. O texto NAO
      // afirma quem desconectou: o mesmo 401 vem do celular, do WhatsApp
      // (`device_removed`) ou do logout pedido pela propria tela de Canais.
      if (!data.connected) {
        toast?.(
          data.requiresNewQr
            ? 'WhatsApp desconectado e a sessão foi encerrada — escaneie o QR de novo em Configurações › Canais.'
            : 'WhatsApp desconectado — mensagens novas não estão chegando.',
          'attention',
        );
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.whatsappStatus() });
      void queryClient.invalidateQueries({ queryKey: queryScopes.settings });
      return;
    }
  }
}

const OPEN = 1;
const DEFAULT_MAX_ATTEMPTS = 8;
const DEFAULT_VISIBILITY_HIDDEN_PAUSE_MS = 5 * 60 * 1000;

export function createWsClient(options: WsClientOptions): WsClient {
  const {
    queryClient,
    toast,
    baseDelayMs = 1_000,
    maxDelayMs = 30_000,
    maxAttempts = DEFAULT_MAX_ATTEMPTS,
    visibilityHiddenPauseMs = DEFAULT_VISIBILITY_HIDDEN_PAUSE_MS,
    refreshAccessToken = refreshAccessTokenDefault,
    socketFactory = (url: string) => new WebSocket(url) as unknown as WebSocketLike,
    invalidateBatchMs = 0,
    isBackgroundLive = () => false,
    keepsBackgroundAlive = () => getTabPresence().keepsBackgroundAlive(),
  } = options;

  /* ── Invalidação ciente de aba escondida e em lote (CRMLAB-122, D-288) ── */

  let staleWhileHidden = false;

  function isHidden(): boolean {
    return typeof document !== 'undefined' && document.visibilityState === 'hidden';
  }

  /** Sem `filters` = todas as queries (reconexão). Visível: chamada direta, sem tique extra. */
  function invalidateNow(filters?: InvalidateQueryFilters): Promise<void> {
    if (!isHidden()) {
      return filters ? queryClient.invalidateQueries(filters) : queryClient.invalidateQueries();
    }
    return invalidateWhileHidden(filters);
  }

  async function invalidateWhileHidden(filters?: InvalidateQueryFilters): Promise<void> {
    // Escondida: só marca. Quem está na tela é outra aba (ou ninguém) — refazer
    // aqui gastaria o balde do usuário com uma tela que ninguém vê.
    staleWhileHidden = true;
    await queryClient.invalidateQueries({ ...filters, refetchType: 'none' });
    if (!keepsBackgroundAlive()) return;
    // `cancelRefetch: false`: o mesmo evento invalida mais de uma chave; a
    // busca já em voo (disparada por ESTE evento) serve — não cancela e refaz.
    await queryClient.refetchQueries(
      {
        type: 'active',
        predicate: (query) => query.state.isInvalidated && isBackgroundLive(query.queryKey),
      },
      { cancelRefetch: false },
    );
  }

  interface PendingInvalidation {
    filters: InvalidateQueryFilters;
    waiters: Array<() => void>;
  }
  const pending = new Map<string, PendingInvalidation>();
  let batchTimer: ReturnType<typeof setTimeout> | null = null;

  function flushBatch(): void {
    batchTimer = null;
    const items = [...pending.values()];
    pending.clear();
    for (const item of items) {
      void invalidateNow(item.filters)
        .catch(() => undefined)
        .finally(() => item.waiters.forEach((resolve) => resolve()));
    }
  }

  const invalidator: WsQueryInvalidator = {
    invalidateQueries(filters) {
      if (invalidateBatchMs <= 0) return invalidateNow(filters);
      const key = `${JSON.stringify(filters.queryKey ?? null)}${filters.predicate ? '#p' : ''}`;
      return new Promise<void>((resolve) => {
        const existing = pending.get(key);
        if (existing) existing.waiters.push(resolve);
        else pending.set(key, { filters, waiters: [resolve] });
        if (batchTimer === null) batchTimer = setTimeout(flushBatch, invalidateBatchMs);
      });
    },
  };

  let socket: WebSocketLike | null = null;
  let attempts = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let intentionallyClosed = false;
  let hasConnectedBefore = false;
  let gaveUp = false;
  // Ja nasce marcado quando a pagina abre em aba de segundo plano (ctrl+clique,
  // restauracao de sessao): so `visibilitychange` setava isto, entao uma aba que
  // JA nasceu escondida nunca pausava — queimava as 8 tentativas e mostrava o
  // toast de "recarregue a pagina" que a pausa existe para evitar.
  let hiddenSince: number | null =
    typeof document !== 'undefined' && document.visibilityState === 'hidden' ? Date.now() : null;
  let pausedForVisibility = false;

  const delayFor = (attempt: number) => Math.min(baseDelayMs * 2 ** attempt, maxDelayMs);

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function tabHiddenTooLong(): boolean {
    return (
      typeof document !== 'undefined' &&
      document.visibilityState === 'hidden' &&
      hiddenSince !== null &&
      Date.now() - hiddenSince > visibilityHiddenPauseMs
    );
  }

  function scheduleReconnect(): void {
    if (intentionallyClosed) return;
    clearTimer();

    if (tabHiddenTooLong()) {
      // Não conta como tentativa: a aba só está em segundo plano, não é uma
      // falha de conexão. `onVisibilityChange` reconecta na hora quando
      // voltar a ficar visível.
      pausedForVisibility = true;
      return;
    }

    if (attempts >= maxAttempts) {
      if (!gaveUp) {
        gaveUp = true;
        toast?.('Conexão em tempo real perdida — recarregue a página.', 'attention');
      }
      return;
    }

    const delay = delayFor(attempts);
    attempts += 1;
    timer = setTimeout(() => {
      timer = null;
      open();
    }, delay);
  }

  function open(): void {
    const base = options.url ?? wsBaseUrl();
    const next = socketFactory(base);
    socket = next;

    next.onopen = () => {
      attempts = 0;
      gaveUp = false;
      realtimeConnected = true;
      if (hasConnectedBefore) {
        // Pode ter perdido evento durante a queda: refaz tudo que está ativo
        // (escondida: só marca — D-288).
        void invalidateNow();
      }
      hasConnectedBefore = true;
    };

    next.onmessage = (message) => {
      const event = parseWsEvent(message.data);
      if (event) applyWsEvent(invalidator, event, toast);
    };

    next.onclose = (event) => {
      socket = null;
      realtimeConnected = false;
      if (event?.code === WS_CLOSE_TOO_MANY_SOCKETS) {
        // Decisao do servidor (teto de sockets por usuario), nao falha: esta
        // aba e a mais antiga do usuario e foi cedida para a nova. Reconectar
        // so evictaria a proxima, em ciclo. Fica quieta; recarregar a pagina
        // reconecta.
        intentionallyClosed = true;
        return;
      }
      if (event?.code === WS_CLOSE_UNAUTHORIZED) {
        // Cookie de sessão ausente/expirado no handshake: tenta renovar ANTES
        // de reconectar. Se a sessão estiver mesmo morta, a próxima tentativa
        // recebe o mesmo código de novo — `maxAttempts` limita o total.
        refreshAccessToken()
          .catch(() => undefined)
          .finally(scheduleReconnect);
        return;
      }
      scheduleReconnect();
    };

    next.onerror = () => {
      // `onclose` sempre vem em seguida — o agendamento fica lá, um só lugar.
    };
  }

  function onVisibilityChange(): void {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      hiddenSince = Date.now();
      return;
    }
    hiddenSince = null;
    if (staleWhileHidden) {
      // D-288: a aba voltou — agora sim refaz o que ficou marcado como velho.
      staleWhileHidden = false;
      void queryClient.refetchQueries({
        type: 'active',
        predicate: (query) => query.state.isInvalidated,
      });
    }
    if (pausedForVisibility) {
      pausedForVisibility = false;
      clearTimer();
      open();
    }
  }

  return {
    connect() {
      intentionallyClosed = false;
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', onVisibilityChange);
      }
      if (socket) return;
      clearTimer();
      open();
    },

    disconnect() {
      intentionallyClosed = true;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      clearTimer();
      if (batchTimer !== null) clearTimeout(batchTimer);
      batchTimer = null;
      pending.clear();
      realtimeConnected = false;
      staleWhileHidden = false;
      attempts = 0;
      gaveUp = false;
      pausedForVisibility = false;
      hiddenSince = null;
      hasConnectedBefore = false;
      const current = socket;
      socket = null;
      current?.close();
    },

    isConnected: () => socket !== null && socket.readyState === OPEN,
    reconnectAttempts: () => attempts,
    nextDelayMs: () => delayFor(attempts),
    hasGivenUp: () => gaveUp,
  };
}
