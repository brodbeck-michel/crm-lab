/**
 * Webhooks do canal externo — PUBLICOS, sem JWT.
 *
 *   GET  /api/v1/webhooks/whatsapp/:tenant          verificacao da URL pela Meta (CRMLAB-139)
 *   POST /api/v1/webhooks/whatsapp/:tenant          mensagens, status e reacoes (a Meta usa so esta)
 *   POST /api/v1/webhooks/whatsapp/:tenant/status   callback de status (compatibilidade)
 *   POST /api/v1/webhooks/whatsapp                  idem, tenant no corpo
 *
 * ============================================================================
 * O que substitui o JWT aqui
 * ============================================================================
 * A assinatura HMAC. Ela e verificada ANTES de qualquer leitura util do payload
 * e ANTES de qualquer toque no banco (SECURITY.md "Webhooks"). Assinatura
 * ausente/errada: log e ponto final — nenhuma conversa criada, nenhuma mensagem
 * gravada.
 *
 * A comparacao usa `crypto.timingSafeEqual` (ver `whatsapp.service.ts`), nao
 * `===`: comparacao de string para no primeiro byte diferente, e essa diferenca
 * de tempo permite descobrir a assinatura byte a byte.
 *
 * ============================================================================
 * Por que a resposta e SEMPRE 200 `{ received: true }`
 * ============================================================================
 * SECURITY.md: "Payload invalido -> 200 vazio (nao dar oraculo a atacante)".
 * Se a resposta variasse entre assinatura boa e ruim, entre tenant existente e
 * inexistente, ou entre payload conhecido e lixo, ela viraria um oraculo de
 * enumeracao. Entao nao varia. O que aconteceu de verdade fica no log
 * estruturado, com `correlationId`.
 *
 * Excecao: o `GET` de verificacao da Meta (D-311 item 1) devolve o
 * `hub.challenge` em texto puro com o token certo e 403 sem corpo em qualquer
 * outro caso — a Meta so aceita a URL assim. O 403 e igual para todos os
 * motivos, e o token e conferido antes de buscar o laboratorio.
 *
 * ============================================================================
 * Tenant sem sessao
 * ============================================================================
 * O webhook chega sem usuario logado, entao o tenant e resolvido pela
 * IDENTIDADE do canal (o slug/uuid na URL ou no corpo) via
 * `WhatsAppService.resolveWebhookTenant`. So DEPOIS de resolvido, toda escrita
 * acontece dentro de `db.withTenant(tenantId, ...)`, com o RLS ligado. Nenhum
 * caminho deste arquivo grava com `withoutTenant()`.
 */
import { createHash } from 'node:crypto';
import { fileNameWithExtension, type MessageStatus, type MessageType, type PatientPresence } from '@crm-lab/shared';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { env } from '../config/env.js';
import type { DbClient } from '../db/types.js';
import type { ApiModule, ApiModuleDeps } from '../http/api-module.js';
import { rateLimit } from '../http/middleware/rate-limit.js';
import type { CacheService } from '../lib/cache.js';
import { cloudApiMockAllowed } from '../lib/cloud-api-mock.js';
import type { WsHub } from '../lib/ws-hub.js';
import {
  EVOLUTION_QR_TTL_SECONDS,
  evolutionInstanceName,
  evolutionQrCacheKey,
} from '../lib/evolution-client.js';
import { logger } from '../lib/logger.js';
import * as channelSettingsRepo from '../repositories/channel-settings.repository.js';
import { ConversationRepository } from '../repositories/conversation.repository.js';
import { MediaRepository } from '../repositories/media.repository.js';
import { MessageRepository, type MessageMetadata } from '../repositories/message.repository.js';
import {
  contactsFallbackText,
  contactsOf,
  locationFallbackText,
  locationOf,
  mediaMetadataOf,
} from '../lib/whatsapp-message-parts.js';
import { createAuditService } from '../services/audit.service.js';
import { createAutoReplyService } from '../services/auto-reply.service.js';
import { ConversationService } from '../services/conversation.service.js';
import { MediaService, messageTypeFromMime, type StoredMedia } from '../services/media.service.js';
import { MessageService } from '../services/message.service.js';
import {
  createWhatsAppService,
  isMetaShaped,
  metaNoticeFor,
  safeEquals,
  verifyWebhookSignature,
  type InboundCloudMedia,
  type WhatsAppCredentials,
  type WhatsAppService,
} from '../services/whatsapp.service.js';

/** Cabecalhos que carregam a assinatura, em ordem de preferencia. */
const SIGNATURE_HEADERS = ['x-hub-signature-256', 'x-signature-256', 'x-webhook-signature'];

export function signatureOf(req: Request): string | undefined {
  for (const name of SIGNATURE_HEADERS) {
    const value = req.headers[name];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return undefined;
}

/**
 * Corpo cru sobre o qual o HMAC foi calculado.
 *
 * O kernel aplica `express.json()` globalmente, entao o stream ja foi
 * consumido quando a requisicao chega aqui: reserializamos o objeto ja
 * parseado. Se o kernel um dia guardar os bytes originais em `req.rawBody`
 * (pedido registrado em STATUS.md), este ponto passa a preferi-los sem que
 * mais nada mude.
 */
export function rawBodyOf(req: Request): string {
  const candidate = (req as Request & { rawBody?: unknown }).rawBody;
  if (typeof candidate === 'string') return candidate;
  if (Buffer.isBuffer(candidate)) return candidate.toString('utf8');
  return JSON.stringify(req.body ?? {});
}

/** Identidade do tenant: `/:tenant` na URL ou `tenantSlug`/`tenantId` no corpo. */
export function tenantIdentityOf(req: Request): string {
  const fromPath = req.params.tenant;
  if (typeof fromPath === 'string' && fromPath.length > 0) return fromPath;
  const body: unknown = req.body;
  if (typeof body === 'object' && body !== null) {
    const record = body as Record<string, unknown>;
    for (const key of ['tenantSlug', 'tenantId', 'tenant']) {
      const value = record[key];
      if (typeof value === 'string' && value.length > 0) return value;
    }
  }
  return '';
}

/**
 * Anti-replay (CRMLAB-38 item 5, D-149). HMAC/token provam que o REMETENTE e
 * legitimo, nao que a requisicao e NOVA — um corpo capturado (proxy, log,
 * MITM antes do TLS) e reenviavel indefinidamente com assinatura valida.
 * `messages.external_id` (019_messages_external_id_unique.sql) ja impede
 * duplicar a MENSAGEM; isto cobre o que sobra: callbacks de status/conexao
 * repetidos, que nao tem `external_id` nenhum pra colidir contra.
 *
 * TTL curto (10 min): o objetivo e recusar um replay LOGO em seguida
 * (a janela realista de um MITM ou de um proxy reentregando), nao guardar
 * hash pra sempre — isso so cresceria o Redis sem beneficio adicional.
 */
const REPLAY_TTL_SECONDS = 600;

export function replayKey(tenantId: string, rawBody: string): string {
  const digest = createHash('sha256').update(rawBody).digest('hex');
  return `webhook:replay:${tenantId}:${digest}`;
}

/**
 * `true` = corpo ja visto para este tenant nos ultimos 10 min. Marca como visto
 * de qualquer forma.
 *
 * `incr` e nao get-entao-set (correcao da revisao deste card): `get` seguido de
 * `set` nao e atomico e dois replays identicos chegando juntos passavam os DOIS
 * pelo `get` antes de qualquer `set`. `incr` e atomico nas duas implementacoes
 * de `CacheService` (`INCR` no Redis, um contador so no `MemoryCache`) e ja
 * renova o TTL: quem recebe `1` e o primeiro, o resto e replay.
 */
export async function isReplay(
  cache: CacheService,
  tenantId: string,
  rawBody: string,
): Promise<boolean> {
  const key = replayKey(tenantId, rawBody);
  return (await cache.incr(key, REPLAY_TTL_SECONDS)) > 1;
}

/**
 * Eventos cujo corpo se REPETE de forma legitima e cuja aplicacao e idempotente
 * (correcao da revisao deste card).
 *
 * `CONNECTION_UPDATE` nao tem id nem timestamp: o corpo de um `state: 'open'` e
 * byte a byte igual ao do `open` anterior. Num flap open -> close -> open dentro
 * de 10 min, o segundo `open` cairia como replay e o canal ficaria marcado como
 * desconectado no banco, na tela e no WS ate o proximo flap — pior do que o
 * replay que a guarda evita, porque aqui reaplicar o estado nao causa dano
 * nenhum (`markWhatsAppConnected/Disconnected` e idempotente).
 */
export function replayExempt(req: Request): boolean {
  const body = asRecord(req.body);
  const event = normalizeEvolutionEvent(body ? asNonEmptyString(body.event) : null);
  // `PRESENCE_UPDATE` (D-226 item 6): um `composing` repete o corpo byte a byte
  // e seria descartado como replay; e efemero e nao grava nada.
  return event === 'CONNECTION_UPDATE' || event === 'PRESENCE_UPDATE';
}

/** Resposta unica de todos os caminhos — nao e oraculo de nada. */
function acknowledge(res: Response): void {
  res.status(200).json({ received: true });
}

export interface WebhookServices {
  whatsapp: WhatsAppService;
  conversations: ConversationService;
  messages: MessageService;
  media: MediaService;
}

export function createWebhookServices(
  deps: ApiModuleDeps,
  overrides: { whatsapp?: WhatsAppService } = {},
): WebhookServices {
  const whatsapp = overrides.whatsapp ?? createWhatsAppService(deps.db);
  const conversationRepository = new ConversationRepository(deps.db);
  const audit = createAuditService(deps.db);
  const messages = new MessageService({
    messages: new MessageRepository(deps.db),
    conversations: conversationRepository,
    wsHub: deps.wsHub,
    whatsapp,
    audit,
    // Fora do horario / boas-vindas (D-264): so o webhook grava mensagem do paciente.
    autoReply: createAutoReplyService({ db: deps.db }),
  });
  const conversations = new ConversationService({
    db: deps.db,
    conversations: conversationRepository,
    messages,
    audit,
  });
  const media = new MediaService(new MediaRepository(deps.db));
  return { whatsapp, conversations, messages, media };
}

/**
 * Autentica o webhook: resolve o tenant e confere o HMAC.
 * `null` = requisicao recusada; o chamador responde 200 e para.
 */
async function authenticate(
  req: Request,
  services: WebhookServices,
  cache: CacheService,
): Promise<{ tenantId: string; phoneNumberId: string; mock: boolean; credentials: WhatsAppCredentials } | null> {
  const identity = tenantIdentityOf(req);
  const credentials = await services.whatsapp.resolveWebhookTenant(identity);
  if (!credentials) {
    logger.warn('whatsapp.webhook_unknown_tenant', { path: req.originalUrl });
    return null;
  }

  // KILL SWITCH (D-074). `isActive: false` e o unico jeito de desligar um canal
  // pelo contrato (nao existe remocao em `PATCH /settings/channels`), entao ele
  // precisa desligar a ENTRADA tambem: um admin que descobre que o segredo
  // vazou desliga o canal e a partir dai assinatura valida nao entra mais.
  // Antes do HMAC de proposito — canal desligado nem chega a usar o segredo.
  if (!credentials.isActive) {
    logger.warn('whatsapp.webhook_channel_disabled', { tenantId: credentials.tenantId });
    return null;
  }

  // HMAC ANTES de olhar o conteudo. Nada foi escrito ate aqui.
  const valid = verifyWebhookSignature(rawBodyOf(req), signatureOf(req), credentials.webhookSecret);
  if (!valid) {
    logger.warn('whatsapp.webhook_invalid_signature', { tenantId: credentials.tenantId });
    return null;
  }

  const metaFormat = isMetaShaped(req.body);
  // D-311 item 6, falha FECHADO: aviso da Meta para laboratorio sem numero
  // configurado nao tem como provar que e dele (o segredo pode ser o da instalacao).
  if (metaFormat && credentials.phoneNumberId === '') {
    logger.warn('whatsapp.webhook_no_phone_number', { tenantId: credentials.tenantId });
    return null;
  }

  // Anti-replay (CRMLAB-38 item 5, D-149) — ver comentario de `isReplay` acima.
  // Aviso da Meta fica de fora: mensagem e idempotente por `external_message_id`
  // e status nunca regride, e a Meta REENTREGA o mesmo corpo quando nao recebeu
  // o 200 (ex.: restart no meio) — marcar como replay perderia a mensagem.
  if (!metaFormat && (await isReplay(cache, credentials.tenantId, rawBodyOf(req)))) {
    logger.warn('whatsapp.webhook_replay', { tenantId: credentials.tenantId });
    return null;
  }
  return {
    tenantId: credentials.tenantId,
    phoneNumberId: credentials.phoneNumberId,
    // Mesma regra do envio (D-308 item 5): em producao, so com WHATSAPP_CLOUD_API_MOCK=true.
    mock: cloudApiMockAllowed(credentials.apiUrl),
    credentials,
  };
}

/**
 * Midia recebida pela Cloud API (CRMLAB-140, D-314 item 4): baixa da Meta e
 * grava como no QR. `null` = nao deu (log com o motivo); quem chama usa o
 * aviso de texto (item 5) e a mensagem nunca se perde.
 */
async function storeCloudMedia(
  services: WebhookServices,
  credentials: WhatsAppCredentials,
  media: InboundCloudMedia,
  externalId: string | null,
): Promise<StoredMedia | null> {
  const tenantId = credentials.tenantId;
  const downloaded = await services.whatsapp.downloadInboundMedia(credentials, media.id);
  if ('failure' in downloaded) {
    logger.warn('whatsapp.inbound_media_fallback', { tenantId, externalId, mediaId: media.id, ...downloaded.failure });
    return null;
  }
  if (downloaded.attempts > 1) {
    logger.info('whatsapp.inbound_media_recovered', { tenantId, externalId, attempts: downloaded.attempts });
  }
  const mimeType = media.mimeType ?? downloaded.media.mimeType;
  const stored = await services.media.storeInbound(
    tenantId,
    {
      fileName: fileNameWithExtension(media.fileName ?? 'arquivo', mimeType),
      mimeType,
      base64: downloaded.media.buffer.toString('base64'),
    },
    { keepFormat: media.sticker },
  );
  if (!stored) {
    logger.warn('whatsapp.inbound_media_fallback', { tenantId, externalId, mediaId: media.id, reason: 'rejected' });
    return null;
  }
  return stored;
}

/**
 * O que do corpo vale para ESTE laboratorio (D-311 item 6): no formato da
 * Meta, so os `value` com o `phone_number_id` dele; o formato plano so com o
 * driver mock (dev/hml sem URL da Meta). `null` = nada a processar.
 */
function scopedNotice(
  body: unknown,
  auth: { tenantId: string; phoneNumberId: string; mock: boolean },
): unknown | null {
  const notice = metaNoticeFor(body, auth.phoneNumberId);
  if (notice.dropped > 0) {
    // `phone_number_id` nao e PII: e o id do numero na Meta.
    logger.warn('whatsapp.webhook_phone_number_mismatch', {
      tenantId: auth.tenantId,
      dropped: notice.dropped,
      received: notice.received.filter((id) => id !== auth.phoneNumberId),
    });
  }
  if (!notice.meta && !auth.mock) {
    logger.warn('whatsapp.webhook_flat_refused', { tenantId: auth.tenantId });
    return null;
  }
  return notice.payload;
}

/**
 * `GET /webhooks/whatsapp/:tenant` — verificacao da URL pela Meta (CRMLAB-139,
 * D-311 item 1). `hub.mode=subscribe` + `hub.verify_token` igual (tempo
 * constante) a `WHATSAPP_WEBHOOK_VERIFY_TOKEN` + laboratorio conhecido e com o
 * canal ligado => 200 com o `hub.challenge` em texto puro. Qualquer outra coisa
 * => 403 sem corpo. Unica excecao ao "200 sempre" do webhook, e so no GET.
 */
export function whatsappVerify(services: WebhookServices): RequestHandler {
  return (req, res) => {
    const forbid = (reason: string): void => {
      logger.warn('whatsapp.webhook_verify_refused', { reason });
      res.status(403).end();
    };
    const query = req.query as Record<string, unknown>;
    const mode = typeof query['hub.mode'] === 'string' ? query['hub.mode'] : '';
    const token = typeof query['hub.verify_token'] === 'string' ? query['hub.verify_token'] : '';
    const challenge = typeof query['hub.challenge'] === 'string' ? query['hub.challenge'] : '';
    const expected = env.WHATSAPP_WEBHOOK_VERIFY_TOKEN ?? '';
    // A Meta manda so digitos; nada alem de [A-Za-z0-9._-] e refletido na resposta.
    if (mode !== 'subscribe' || !/^[A-Za-z0-9._-]{1,256}$/.test(challenge)) {
      forbid('bad_request');
      return;
    }
    // Hash dos dois lados: o `safeEquals` cru sai cedo por tamanho e vazaria o
    // comprimento do token.
    const digest = (value: string) => createHash('sha256').update(value).digest('hex');
    if (expected === '' || !safeEquals(digest(token), digest(expected))) {
      forbid('token');
      return;
    }
    services.whatsapp
      .resolveWebhookTenant(tenantIdentityOf(req))
      .then((credentials) => {
        if (!credentials) return forbid('unknown_tenant');
        if (!credentials.isActive) return forbid('channel_disabled');
        res.status(200).type('text/plain').send(challenge);
      })
      .catch(() => forbid('error'));
  };
}

/**
 * Status de um aviso da Meta (D-311 itens 3 e 5). A Meta manda status e
 * mensagens para a MESMA URL; esta funcao serve as duas rotas. Status de
 * mensagem desconhecida (ou que nao avancaria) e ignorado — so log.
 */
async function applyMetaStatuses(
  services: WebhookServices,
  tenantId: string,
  payload: unknown,
): Promise<number> {
  const updates = await services.whatsapp.handleStatusCallback(payload);
  let applied = 0;
  for (const update of updates) {
    if (update.status === 'failed') {
      // So o codigo da Meta: sem telefone, sem texto (D-311 item 5).
      logger.warn('whatsapp.message_failed', {
        tenantId,
        externalId: update.externalId,
        errorCode: update.errorCode ?? null,
      });
    }
    if (update.pricingCategory) {
      // A Meta e quem cobra: o `pricing.category` vence a estimativa (D-312 item 1),
      // mesmo quando o status em si e repetido ou nao sobe.
      await services.messages.applyExternalPricing(tenantId, update.externalId, update.pricingCategory);
    }
    const changed = await services.messages.applyExternalStatus(tenantId, update.externalId, update.status);
    if (changed) applied += 1;
    // D-311 item 3: desconhecida (ou que regrediria) e ignorada COM log.
    else logger.info('whatsapp.status_ignored', { tenantId, externalId: update.externalId, status: update.status });
  }
  return applied;
}

/** Reacoes do paciente pela Meta (D-222): mesmo caminho das do QR. */
async function applyMetaReactions(services: WebhookServices, tenantId: string, payload: unknown): Promise<void> {
  for (const reaction of services.whatsapp.handleReactions(payload)) {
    const outcome = await services.messages.applyInboundReaction(tenantId, {
      targetExternalId: reaction.targetExternalId,
      fromMe: false,
      emoji: reaction.emoji,
    });
    if (outcome !== 'aplicado') {
      logger.info('whatsapp.reaction_ignored', { tenantId, targetExternalId: reaction.targetExternalId, outcome });
    }
  }
}

/** Handler async cujo erro nunca pode virar 500 vazado para o canal. */
function safeHandle(fn: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return (req, res) => {
    fn(req, res).catch((err: unknown) => {
      // Payload malformado nao pode derrubar o servidor nem virar 500 no canal:
      // o canal reentregaria em loop. Loga e reconhece.
      logger.error('whatsapp.webhook_failed', {
        path: req.originalUrl,
        message: err instanceof Error ? err.message : String(err),
      });
      if (!res.headersSent) acknowledge(res);
    });
  };
}

export function whatsappInbound(services: WebhookServices, cache: CacheService): RequestHandler {
  /**
   * Mensagens com midia sendo baixadas agora (CRMLAB-218). A Meta reentrega
   * quando o 200 demora: sem isto, a reentrega baixaria o mesmo arquivo em
   * paralelo e o perdedor da corrida do INSERT deixaria midia sem mensagem.
   * Em memoria basta: o backend e um processo so, e depois de um restart a
   * reentrega comeca do zero.
   */
  const downloading = new Map<string, Promise<void>>();
  return safeHandle(async (req, res) => {
    const authenticated = await authenticate(req, services, cache);
    if (!authenticated) {
      acknowledge(res);
      return;
    }
    const { tenantId } = authenticated;
    const body = scopedNotice(req.body, authenticated);
    if (body === null) {
      acknowledge(res);
      return;
    }

    const inbound = await services.whatsapp.handleWebhook(body);
    let processed = 0;
    let rejected = 0;
    for (const dto of inbound) {
      const key = dto.cloudMedia && dto.externalId ? `${tenantId}:${dto.externalId}` : null;
      let release = (): void => undefined;
      if (key) {
        // Espera a entrega em curso; depois segue o caminho normal, que acha a
        // mensagem gravada (ou a grava, se a primeira entrega falhou).
        for (let current = downloading.get(key); current; current = downloading.get(key)) await current;
        downloading.set(key, new Promise<void>((resolve) => (release = resolve)));
      }
      // A Meta entrega LOTE. Uma mensagem ruim (telefone fora do formato,
      // por exemplo) nao pode derrubar o lote inteiro: sem este `try`, o erro
      // subiria ate `safeHandle` e as mensagens SEGUINTES — validas — seriam
      // descartadas junto, sem reentrega pelo canal.
      try {
        // WORKFLOWS §1: acha/cria a conversa, grava a mensagem, emite o WS.
        const conversation = await services.conversations.findOrCreateByPhone(
          tenantId,
          dto.phone,
          dto.patientName,
        );
        // Midia (D-314): reentrega de mensagem ja gravada nao baixa de novo.
        const known = dto.externalId ? await services.messages.isKnownExternalId(tenantId, dto.externalId) : false;
        const stored =
          dto.cloudMedia && !known
            ? await storeCloudMedia(services, authenticated.credentials, dto.cloudMedia, dto.externalId)
            : null;
        const message = await services.messages.createFromPatient(tenantId, conversation.id, {
          ...(stored
            ? {
                // Como no QR: sem legenda, `content` = nome do arquivo (D-236 item 8).
                content: dto.cloudMedia?.caption ?? stored.fileName,
                messageType:
                  dto.cloudMedia?.sticker && messageTypeFromMime(stored.mimeType) === 'image'
                    ? 'sticker'
                    : messageTypeFromMime(stored.mimeType),
                attachmentUrl: `/api/v1/media/${stored.id}`,
              }
            : { content: dto.content, messageType: dto.messageType, attachmentUrl: dto.attachmentUrl }),
          externalId: dto.externalId,
          quotedExternalId: dto.quotedExternalId ?? null,
          receivedVia: 'cloud_api',
        });
        if (stored) await services.media.attachToMessage(tenantId, stored.id, message.id);
        processed += 1;
      } catch (err) {
        rejected += 1;
        // Telefone/nome do paciente NUNCA vao para o log (SECURITY.md): so o
        // motivo e o id do canal, que ja e um identificador do proprio canal.
        logger.error('whatsapp.inbound_message_rejected', {
          tenantId,
          externalId: dto.externalId,
          reason: err instanceof Error ? err.message : String(err),
        });
      } finally {
        if (key) downloading.delete(key);
        release();
      }
    }

    // A Meta manda status e reacoes na MESMA URL das mensagens (D-311).
    const statuses = await applyMetaStatuses(services, tenantId, body);
    await applyMetaReactions(services, tenantId, body);

    logger.info('whatsapp.webhook_processed', {
      tenantId,
      messages: processed,
      rejected,
      statuses,
    });
    acknowledge(res);
  });
}

export function whatsappStatus(services: WebhookServices, cache: CacheService): RequestHandler {
  return safeHandle(async (req, res) => {
    const authenticated = await authenticate(req, services, cache);
    if (!authenticated) {
      acknowledge(res);
      return;
    }
    const { tenantId } = authenticated;
    const body = scopedNotice(req.body, authenticated);
    if (body === null) {
      acknowledge(res);
      return;
    }

    const updates = await applyMetaStatuses(services, tenantId, body);

    logger.info('whatsapp.status_processed', { tenantId, updates });
    acknowledge(res);
  });
}

// ---------------------------------------------------------------------------
// Evolution API — WhatsApp por QR (Onda 7, Bloco B)
//
//   POST /api/v1/webhooks/evolution/:tenant           mensagem/estado
//   POST /api/v1/webhooks/evolution/:tenant/status     variante so de estado
//
// Autentica por `EVOLUTION_WEBHOOK_TOKEN` (segredo UNICO da instalacao, header
// `apikey`, comparado em tempo constante — mesma logica de `safeEquals` do HMAC
// acima), NAO por assinatura HMAC do corpo: o gateway Evolution nao assina, ele
// manda a chave configurada. O kill switch (`isActive`) e a resolucao do
// tenant continuam vindo de `WhatsAppService.resolveWebhookTenant`, que ja le
// `tenant_channels` — reuso total do que a Meta ja usa (D-024).
//
// Eventos traduzidos para os MESMOS caminhos internos do webhook da Meta
// (`findOrCreateByPhone` -> `createFromPatient`, dedupe por `externalId`):
//   MESSAGES_UPSERT    -> mensagem do paciente; `fromMe` -> resposta enviada
//                         pelo celular do laboratorio, ou eco do CRM (D-173)
//   MESSAGES_UPSERT com reactionMessage/protocolMessage -> reacao, apagamento ou
//                         edicao de mensagem que ja existe (CRMLAB-66)
//   MESSAGES_EDITED    -> `protocolMessage` de edicao (e REVOKE) — CRMLAB-66
//   MESSAGES_DELETE    -> "apagar para todos": esconde, nunca apaga (D-220)
//   CONNECTION_UPDATE  -> estado do canal (conectado/desconectado), SEM mensagem
//   QRCODE_UPDATED     -> sem efeito (o QR e servido por polling em
//                         GET /settings/channels/whatsapp/qr, nao pelo webhook)
// ---------------------------------------------------------------------------

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** `"5548999998888@s.whatsapp.net"` -> `"5548999998888"`. `null` sem telefone. */
function phoneFromJid(jid: unknown): string | null {
  const raw = asNonEmptyString(jid);
  if (!raw) return null;
  const [phone] = raw.split('@');
  return phone && phone.length > 0 ? phone : null;
}

/**
 * Header que carrega o segredo do webhook Evolution.
 *
 * `x-evolution-webhook-token` e o header DOCUMENTADO (API_CONTRACTS.md:729-735
 * — Regra Zero, e o que a infra configura no gateway self-hosted). `apikey` e
 * TOLERADO como alternativa (ruling do coordenador na revisao da Task 5,
 * Critical 2): mesmo segredo, mesma comparacao em tempo constante, entao
 * aceitar os dois nao enfraquece nada — mas o header documentado tem que
 * funcionar, e antes so `apikey` funcionava.
 */
/**
 * O gateway v2.3.7 manda `messages.upsert`/`connection.update` — MINUSCULO e
 * separado por PONTO. A documentacao (API_CONTRACTS.md) e esta rota assumiam
 * `MESSAGES_UPSERT`/`CONNECTION_UPDATE`, entao a comparacao exata nunca batia
 * contra um gateway de verdade: mensagem recebida sumia em silencio, estado da
 * conexao nunca era gravado e a guarda de `instance` (substituicao de slug)
 * virava codigo morto. Normalizar num lugar so aceita as DUAS grafias.
 */
function normalizeEvolutionEvent(raw: string | null): string | null {
  return raw ? raw.toUpperCase().replace(/\./g, '_') : null;
}

function evolutionTokenOf(req: Request): string | undefined {
  const documented = req.headers['x-evolution-webhook-token'];
  if (typeof documented === 'string' && documented.length > 0) return documented;
  const tolerated = req.headers.apikey;
  return typeof tolerated === 'string' && tolerated.length > 0 ? tolerated : undefined;
}

function evolutionTokenValid(req: Request): boolean {
  // `process.env` primeiro, igual a `secret-box.ts`: le NO MOMENTO DA CHAMADA
  // (nao congelado no import), o que permite ao teste trocar o token no mesmo
  // processo sem recarregar `env`.
  const expected = process.env.EVOLUTION_WEBHOOK_TOKEN ?? env.EVOLUTION_WEBHOOK_TOKEN;
  if (!expected || expected.length === 0) return false;
  const token = evolutionTokenOf(req);
  if (!token) return false;
  return safeEquals(token, expected);
}

/**
 * Autentica o webhook Evolution: resolve o tenant (mesma identidade da URL do
 * webhook da Meta), confere o kill switch (D-074) e o token — nesta ordem, por
 * consistencia com `authenticate()` acima. `null` = recusado; o chamador
 * responde 200 e para (nunca vira oraculo).
 */
async function authenticateEvolution(
  req: Request,
  services: WebhookServices,
  cache: CacheService,
): Promise<{ tenantId: string } | null> {
  const identity = tenantIdentityOf(req);
  const credentials = await services.whatsapp.resolveWebhookTenant(identity);
  if (!credentials) {
    logger.warn('evolution.webhook_unknown_tenant', { path: req.originalUrl });
    return null;
  }
  if (!credentials.isActive) {
    logger.warn('evolution.webhook_channel_disabled', { tenantId: credentials.tenantId });
    return null;
  }
  if (!evolutionTokenValid(req)) {
    logger.warn('evolution.webhook_invalid_token', { tenantId: credentials.tenantId });
    return null;
  }
  // Anti-replay (CRMLAB-38 item 5, D-149) — mesma logica de `authenticate()`
  // acima; sem checagem de timestamp (payload do Evolution nao tem campo
  // equivalente ao da Meta). `CONNECTION_UPDATE` fica de fora (`replayExempt`).
  if (!replayExempt(req) && (await isReplay(cache, credentials.tenantId, rawBodyOf(req)))) {
    logger.warn('evolution.webhook_replay', { tenantId: credentials.tenantId });
    return null;
  }
  return { tenantId: credentials.tenantId };
}

/** Mídia reconhecida em `message.<key>Message` (Onda 8 §4.2). */
interface EvolutionInboundMedia {
  mimeType: string;
  fileName: string;
  base64: string;
  /** Submensagem de origem — `stickerMessage` vira `sticker` (D-235 item 2). */
  key: (typeof MEDIA_MESSAGE_KEYS)[number];
}

interface EvolutionInboundMessage {
  phone: string;
  text: string;
  media: EvolutionInboundMedia | null;
  name: string | null;
  externalId: string | null;
  /** Enviada pelo proprio numero do laboratorio (celular ou eco do CRM, D-173). */
  fromMe: boolean;
  /** `contextInfo.stanzaId` — resposta citando (CRMLAB-66, D-221). */
  quotedExternalId: string | null;
  /** Sem midia: `location`/`contact` estruturados, ou `text` (D-235). */
  messageType: 'text' | 'location' | 'contact';
  /** Duracao, paginas, miniatura, localizacao, contatos (D-234). */
  metadata: MessageMetadata | null;
}

/**
 * Submensagens que carregam arquivo. `video` e `sticker` entraram na auditoria
 * de 2026-09-17: o parser so conhecia imagem/audio/documento, entao um video
 * de paciente era DESCARTADO em silencio — o pior desfecho possivel, porque o
 * atendente nunca fica sabendo que recebeu algo.
 *
 * Desde o CRMLAB-70 (D-235) o video gravado como `video/*` vira `video` e a
 * figurinha com arquivo de imagem vira `sticker` — ver `ingestEvolutionMessage`.
 */
const MEDIA_MESSAGE_KEYS = [
  'imageMessage',
  'audioMessage',
  'documentMessage',
  'videoMessage',
  'stickerMessage',
] as const;

const DEFAULT_MEDIA_NAME: Record<(typeof MEDIA_MESSAGE_KEYS)[number], string> = {
  imageMessage: 'imagem',
  audioMessage: 'audio',
  documentMessage: 'documento',
  videoMessage: 'video',
  // Vira o `content` da figurinha (D-234 item 5) — ela nunca tem nome nem legenda.
  stickerMessage: 'Figurinha',
};

/**
 * Tipos SEM arquivo que viravam descarte silencioso: localizacao e contato
 * compartilhado. Desde o CRMLAB-70 (D-235) viram `location`/`contact`
 * estruturados (`structuredNonMediaOf`); esta linha de texto sobra para o que
 * nao da para estruturar (localizacao sem coordenada valida, contato sem nome)
 * — o atendente ainda ve que o paciente mandou algo.
 */
function describeNonMedia(message: Record<string, unknown>): string | null {
  const location = asRecord(message.locationMessage) ?? asRecord(message.liveLocationMessage);
  if (location) {
    const lat = location.degreesLatitude;
    const lng = location.degreesLongitude;
    const name = asNonEmptyString(location.name);
    const coords =
      typeof lat === 'number' && typeof lng === 'number' ? `${lat}, ${lng}` : 'sem coordenadas';
    return name ? `[Localizacao] ${name} (${coords})` : `[Localizacao] ${coords}`;
  }

  const contact = asRecord(message.contactMessage);
  if (contact) {
    return `[Contato] ${asNonEmptyString(contact.displayName) ?? 'sem nome'}`;
  }

  const contacts = message.contactsArrayMessage;
  if (asRecord(contacts)) {
    const list = asRecord(contacts)?.contacts;
    const count = Array.isArray(list) ? list.length : 0;
    return `[Contatos] ${count} contato(s) compartilhado(s)`;
  }
  return null;
}

/** Localizacao/contato estruturados (D-235 itens 4 e 5), ou `null`. */
function structuredNonMediaOf(
  message: Record<string, unknown>,
): { messageType: 'location' | 'contact'; text: string; metadata: MessageMetadata } | null {
  const location = locationOf(message);
  if (location) {
    return { messageType: 'location', text: locationFallbackText(location), metadata: { location } };
  }
  const contacts = contactsOf(message);
  if (contacts.length > 0) {
    return { messageType: 'contact', text: contactsFallbackText(contacts), metadata: { contacts } };
  }
  return null;
}

/** Duracao/paginas/miniatura da submensagem que trouxe o arquivo (D-235). */
function inboundMediaMetadata(
  message: Record<string, unknown> | null,
  media: EvolutionInboundMedia | null,
): MessageMetadata | null {
  const submessage = media && message ? asRecord(message[media.key]) : null;
  return submessage && media ? mediaMetadataOf(media.key, submessage) : null;
}

/**
 * `message.imageMessage`/`audioMessage`/`documentMessage`, com o base64
 * habilitado no webhook (`base64: true`, `evolution-client.ts`). O CAMPO exato
 * onde o gateway v2.3.7 coloca o base64 nao foi confirmado contra um payload
 * real (spec Onda 8 §7.4 exige essa verificacao antes de fechar a onda) —
 * este parser tolera as duas posicoes mais prováveis (`base64` dentro do
 * proprio submessage, ou no nivel do `message`) para nao ficar preso a uma
 * suposicao unica.
 */
function evolutionInboundMediaOf(
  message: Record<string, unknown> | null,
): EvolutionInboundMedia | null {
  if (!message) return null;
  const topLevelBase64 = asNonEmptyString(message.base64);

  for (const key of MEDIA_MESSAGE_KEYS) {
    const media = asRecord(message[key]);
    if (!media) continue;
    const base64 = asNonEmptyString(media.base64) ?? topLevelBase64;
    if (!base64) continue;
    const mimeType = asNonEmptyString(media.mimetype) ?? 'application/octet-stream';
    const fileName = asNonEmptyString(media.fileName) ?? DEFAULT_MEDIA_NAME[key];
    return { mimeType, fileName, base64, key };
  }
  return null;
}

function mediaCaption(message: Record<string, unknown> | null): string | null {
  if (!message) return null;
  for (const key of MEDIA_MESSAGE_KEYS) {
    const caption = asNonEmptyString(asRecord(message[key])?.caption);
    if (caption) return caption;
  }
  return null;
}

/**
 * Telefone do PACIENTE a partir do `key` da mensagem. Um unico ponto de decisao
 * — `remoteJid` nem sempre e um telefone, e tratar como se fosse cria paciente
 * fantasma que ninguem consegue responder:
 *
 * - `fromMe: true` -> mesmo telefone, com `fromMe` marcado. `remoteJid` e o
 *   DESTINATARIO, ou seja o paciente; quem decide se e eco do CRM ou resposta
 *   digitada no celular e `MessageService.isOutboundEcho` (D-173). Ate o
 *   CRMLAB-46 isto era descartado, e o atendimento pelo celular sumia do CRM.
 * - `@g.us` -> `null`. Id de GRUPO nao e paciente.
 * - `@lid` -> o telefone vem em `remoteJidAlt`. O WhatsApp passou a enderecar
 *   por LID (identificador privado, ex. `128999376343081@lid`); o LID nao e
 *   discavel, nao casa com o cadastro do paciente e nao serve para responder.
 *   Sem `remoteJidAlt` a mensagem e DESCARTADA de proposito (com log): uma
 *   conversa presa a um LID seria pior que nenhuma — sem resposta e sem dedupe.
 */
function inboundPhoneOf(key: Record<string, unknown> | null): PhoneResult {
  if (!key) return { ok: false, reason: 'payload_sem_key' };
  const jid = asNonEmptyString(key.remoteJid);
  if (!jid) return { ok: false, reason: 'sem_remote_jid' };
  if (jid.endsWith('@g.us')) return { ok: false, reason: 'grupo' };
  const phone = jid.endsWith('@lid') ? phoneFromJid(key.remoteJidAlt) : phoneFromJid(jid);
  if (!phone) {
    return {
      ok: false,
      reason: jid.endsWith('@lid') ? 'lid_sem_remote_jid_alt' : 'jid_sem_telefone',
    };
  }
  return { ok: true, phone, fromMe: key.fromMe === true };
}

type PhoneResult =
  { ok: true; phone: string; fromMe: boolean } | { ok: false; reason: DiscardReason };

/**
 * Por que uma mensagem recebida NAO virou mensagem no CRM.
 *
 * Nem todo motivo e defeito: `eco_do_crm` e `grupo` sao descarte correto e
 * esperado (a volta do que o proprio CRM enviou, conversa de grupo). O que
 * a auditoria de 2026-09-17 mostrou e que ate o descarte CORRETO precisa ser
 * contavel — sem isso nao da para distinguir "nao chegou nada" de "chegou e o
 * parser jogou fora", e 17% do movimento de um dia sumiu sem ninguem notar.
 */
export type DiscardReason =
  | 'payload_sem_key'
  | 'eco_do_crm'
  | 'grupo'
  | 'sem_remote_jid'
  | 'jid_sem_telefone'
  | 'lid_sem_remote_jid_alt'
  | 'tipo_nao_suportado'
  | 'sem_texto_nem_midia'
  | 'midia_recusada'
  | 'erro_no_processamento'
  /** Reacao/edicao/apagamento de mensagem que nao esta no CRM (CRMLAB-66). */
  | 'mensagem_alvo_desconhecida';

export type EvolutionInboundResult =
  | { ok: true; message: EvolutionInboundMessage }
  | { ok: false; reason: DiscardReason; messageType: string | null };

function evolutionInboundOf(data: unknown): EvolutionInboundResult {
  const record = asRecord(data);
  const messageType = record ? asNonEmptyString(record.messageType) : null;
  if (!record) return { ok: false, reason: 'payload_sem_key', messageType };
  const key = asRecord(record.key);
  const phone = inboundPhoneOf(key);
  if (!phone.ok) return { ok: false, reason: phone.reason, messageType };

  const message = asRecord(record.message);
  const media = evolutionInboundMediaOf(message);
  const structured = !media && message ? structuredNonMediaOf(message) : null;
  const text =
    (message && asNonEmptyString(message.conversation)) ??
    (message && asNonEmptyString(asRecord(message.extendedTextMessage)?.text)) ??
    structured?.text ??
    (message && describeNonMedia(message)) ??
    mediaCaption(message);
  if (!text && !media) {
    // Distingue "tipo que este parser nao entende" de "payload vazio": o
    // primeiro e uma lacuna NOSSA que da para fechar, o segundo e lixo.
    const known = message !== null && Object.keys(message).length > 0;
    return { ok: false, reason: known ? 'tipo_nao_suportado' : 'sem_texto_nem_midia', messageType };
  }

  return {
    ok: true,
    message: {
      phone: phone.phone,
      // Sem legenda: o nome do arquivo vira o preview da conversa em vez de "".
      text: text ?? media?.fileName ?? '',
      media,
      // `pushName` de `fromMe` e o nome do LABORATORIO: usado como nome do
      // paciente, batizaria a conversa nova com o nome da empresa.
      name: phone.fromMe ? null : asNonEmptyString(record.pushName),
      externalId: key ? asNonEmptyString(key.id) : null,
      fromMe: phone.fromMe,
      quotedExternalId: quotedExternalIdOf(record, message),
      messageType: structured?.messageType ?? 'text',
      metadata: structured?.metadata ?? inboundMediaMetadata(message, media),
    },
  };
}

/**
 * `stanzaId` da mensagem citada (D-221 item 5). O Evolution v2 sobe o
 * `contextInfo` para o topo do `data`; o Baileys cru deixa dentro da
 * submensagem (`extendedTextMessage.contextInfo`, `imageMessage.contextInfo`…).
 * Aceita os dois.
 */
function quotedExternalIdOf(
  record: Record<string, unknown>,
  message: Record<string, unknown> | null,
): string | null {
  const top = asNonEmptyString(asRecord(record.contextInfo)?.stanzaId);
  if (top) return top;
  if (!message) return null;
  for (const value of Object.values(message)) {
    const stanzaId = asNonEmptyString(asRecord(asRecord(value)?.contextInfo)?.stanzaId);
    if (stanzaId) return stanzaId;
  }
  return null;
}

// ---------------------------------------------------------------------------
// CRMLAB-66 — acoes sobre mensagem que JA existe: reacao, apagamento, edicao
// ---------------------------------------------------------------------------

export type EvolutionMessageAction =
  | { kind: 'reaction'; targetExternalId: string; fromMe: boolean; emoji: string }
  | { kind: 'revoke'; targetExternalId: string }
  | { kind: 'edit'; targetExternalId: string; newContent: string };

/** `REVOKE` e `MESSAGE_EDIT` do `proto.Message.ProtocolMessage.Type` — nome ou numero. */
function protocolTypeOf(value: unknown): 'revoke' | 'edit' | null {
  if (value === 'REVOKE' || value === 0) return 'revoke';
  if (value === 'MESSAGE_EDIT' || value === 14) return 'edit';
  return null;
}

/** Texto de uma submensagem: `conversation`, `extendedTextMessage.text` ou legenda. */
function textOf(message: Record<string, unknown> | null): string | null {
  if (!message) return null;
  return (
    asNonEmptyString(message.conversation) ??
    asNonEmptyString(asRecord(message.extendedTextMessage)?.text) ??
    mediaCaption(message)
  );
}

/**
 * `protocolMessage` -> acao. E o `data` do `MESSAGES_EDITED` e o que vem dentro
 * do `message` de um upsert. `key.id` aponta para a mensagem ORIGINAL.
 */
function protocolActionOf(protocol: Record<string, unknown> | null): EvolutionMessageAction | null {
  if (!protocol) return null;
  const targetExternalId = asNonEmptyString(asRecord(protocol.key)?.id);
  const type = protocolTypeOf(protocol.type);
  if (!targetExternalId || !type) return null;
  if (type === 'revoke') return { kind: 'revoke', targetExternalId };
  const newContent = textOf(asRecord(protocol.editedMessage));
  return newContent ? { kind: 'edit', targetExternalId, newContent } : null;
}

function isGroupJid(jid: unknown): boolean {
  return typeof jid === 'string' && jid.endsWith('@g.us');
}

/**
 * `data` de um `MESSAGES_UPSERT` que NAO e mensagem nova: reacao
 * (`reactionMessage`) ou `protocolMessage` (apagar/editar — direto ou dentro de
 * `editedMessage.message`). `null` = mensagem comum, segue o caminho de sempre.
 * Grupo e ignorado, como na mensagem comum.
 */
export function evolutionUpsertActionOf(data: unknown): EvolutionMessageAction | null {
  const record = asRecord(data);
  if (!record) return null;
  const key = asRecord(record.key);
  if (isGroupJid(key?.remoteJid)) return null;
  const message = asRecord(record.message);
  if (!message) return null;

  const reaction = asRecord(message.reactionMessage);
  if (reaction) {
    const targetExternalId = asNonEmptyString(asRecord(reaction.key)?.id);
    if (!targetExternalId) return null;
    return {
      kind: 'reaction',
      targetExternalId,
      // Quem REAGIU e o autor desta mensagem (`key` de fora), nao o da reagida.
      fromMe: key?.fromMe === true,
      // `''` (ou ausente) = reacao removida.
      emoji: typeof reaction.text === 'string' ? reaction.text : '',
    };
  }

  const protocol =
    asRecord(message.protocolMessage) ??
    asRecord(asRecord(asRecord(message.editedMessage)?.message)?.protocolMessage);
  return protocolActionOf(protocol);
}

/** `data` do `MESSAGES_EDITED`: o proprio `protocolMessage` (ou um upsert que o embrulha). */
export function evolutionEditedActionOf(data: unknown): EvolutionMessageAction | null {
  const record = asRecord(data);
  if (!record) return null;
  if (isGroupJid(asRecord(record.key)?.remoteJid)) return null;
  return protocolActionOf(record) ?? evolutionUpsertActionOf(record);
}

/**
 * `data` do `MESSAGES_DELETE`: a `key` achatada (`{ remoteJid, fromMe, id,
 * status: 'DELETED' }`) — ou `{ key: {...} }`, tolerado.
 */
export function evolutionDeleteActionOf(data: unknown): EvolutionMessageAction | null {
  const record = asRecord(data);
  if (!record) return null;
  const key = asRecord(record.key) ?? record;
  if (isGroupJid(key.remoteJid)) return null;
  const targetExternalId = asNonEmptyString(key.id);
  return targetExternalId ? { kind: 'revoke', targetExternalId } : null;
}

async function applyEvolutionAction(
  services: WebhookServices,
  tenantId: string,
  action: EvolutionMessageAction,
): Promise<void> {
  try {
    const outcome =
      action.kind === 'reaction'
        ? await services.messages.applyInboundReaction(tenantId, action)
        : action.kind === 'revoke'
          ? await services.messages.applySenderDelete(tenantId, action.targetExternalId)
          : await services.messages.applySenderEdit(tenantId, action.targetExternalId, action.newContent);
    if (outcome === 'alvo_desconhecido') {
      logger.warn('evolution.inbound_discarded', {
        tenantId,
        reason: 'mensagem_alvo_desconhecida' satisfies DiscardReason,
        messageType: action.kind,
      });
    }
  } catch (err) {
    logger.error('evolution.inbound_message_rejected', {
      tenantId,
      externalId: action.targetExternalId,
      discardReason: 'erro_no_processamento' satisfies DiscardReason,
      reason: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * QR de um evento `QRCODE_UPDATED`. O gateway v2.3.7 manda
 * `{ qrcode: { base64, code, pairingCode } }`; toleramos tambem o `base64` no
 * nivel do `data`, pela mesma razao do parser de midia — nao ficar preso a uma
 * unica suposicao sobre a forma do payload.
 */
function evolutionQrOf(data: unknown): string | null {
  const record = asRecord(data);
  if (!record) return null;
  const qrcode = asRecord(record.qrcode);
  return asNonEmptyString(qrcode?.base64) ?? asNonEmptyString(record.base64);
}

interface EvolutionConnectionState {
  connected: boolean;
  phoneNumber: string | null;
  /** Codigo do Baileys que o gateway manda em `data.statusReason` no `close` (D-184). */
  statusReason: number | null;
}

/**
 * `DisconnectReason.loggedOut` do Baileys. Com ele o Evolution trata a queda
 * como LOGOUT e APAGA a sessao — o celular desvinculou, o WhatsApp removeu o
 * aparelho (`conflict device_removed`) ou alguem pediu logout pela API. Nao ha
 * reconexao automatica possivel: so um QR novo (D-184).
 */
const EVOLUTION_LOGGED_OUT = 401;

function statusReasonOf(value: unknown): number | null {
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof parsed === 'number' && Number.isInteger(parsed) ? parsed : null;
}

/**
 * `data` de um evento `CONNECTION_UPDATE`. `state: 'open'` -> conectado
 * (`owner`/`wuid` carrega o numero pareado, quando o gateway manda);
 * `'close'` -> desconectado (logout no celular ou banimento — a UI nao
 * distingue, spec §4.2). `'connecting'`/estado desconhecido -> `null`
 * (sem efeito: nem conectado nem desconectado ainda).
 */
function evolutionConnectionStateOf(data: unknown): EvolutionConnectionState | null {
  const record = asRecord(data);
  if (!record) return null;
  if (record.state === 'open') {
    return {
      connected: true,
      phoneNumber: phoneFromJid(record.owner ?? record.wuid),
      statusReason: null,
    };
  }
  if (record.state === 'close') {
    return { connected: false, phoneNumber: null, statusReason: statusReasonOf(record.statusReason) };
  }
  return null;
}

async function applyEvolutionConnectionUpdate(
  db: DbClient,
  tenantId: string,
  data: unknown,
  wsHub: WsHub,
): Promise<void> {
  const state = evolutionConnectionStateOf(data);
  if (!state) return;
  const requiresNewQr = !state.connected && state.statusReason === EVOLUTION_LOGGED_OUT;
  await db.withTenant(tenantId, (tx) =>
    state.connected
      ? channelSettingsRepo.markWhatsAppConnected(tx, tenantId, state.phoneNumber)
      : // O motivo fica gravado para a tela de Canais (CRMLAB-134, D-307).
        channelSettingsRepo.markWhatsAppDisconnected(tx, tenantId, {
          reason: requiresNewQr ? 'logged_out' : 'other',
          statusCode: state.statusReason,
        }),
  );

  // A queda PRECISA sair do banco e chegar em alguem. Na auditoria de
  // 2026-09-17 a sessao caiu as 16:17 e o estado so foi gravado: quem estava
  // atendendo continuou achando que o canal respondia, e a descoberta so
  // aconteceu horas depois, por acaso. `error` (nao `info`) porque canal de
  // atendimento caido e incidente, nao rotina — e e o nivel que um alerta de
  // infra consegue filtrar.
  //
  // CRMLAB-17 (D-184): o MOTIVO vai junto. Sem ele, "caiu sozinho" nao se
  // distingue de logout pedido pela tela nem de o WhatsApp ter removido o
  // aparelho — e o log do backend some a cada deploy (container recriado),
  // entao a linha precisa se explicar sozinha enquanto existe.
  if (state.connected) {
    logger.info('channel.whatsapp_connected', { tenantId });
    wsHub.emitToTenant(tenantId, 'channel.connection_changed', {
      channel: 'whatsapp',
      connected: true,
    });
    return;
  }
  logger.error('channel.whatsapp_disconnected', {
    tenantId,
    statusReason: state.statusReason,
    requiresNewQr,
  });
  wsHub.emitToTenant(tenantId, 'channel.connection_changed', {
    channel: 'whatsapp',
    connected: false,
    requiresNewQr,
  });
}

/**
 * `true` quando o payload afirma vir da instancia CERTA para este tenant.
 *
 * I4 da revisao da Task 5 (fechada na rodada 1, estendida na rodada 2): o
 * `:tenant` da URL e um SLUG PUBLICO, e o token e UNICO PARA A INSTALACAO
 * INTEIRA (D-073 emendada, mesmo risco de `whatsapp.service.ts` — ver o
 * comentario de `mergeCredentials`) — quem conhece o token pode POSTar em
 * QUALQUER slug. O payload documentado (API_CONTRACTS.md) carrega o nome real
 * da instancia que o gerou (`instance: "tenant-<uuid>"`, exemplo em
 * API_CONTRACTS.md:743); EXIGIR e conferir esse campo contra
 * `evolutionInstanceName(tenantId)` fecha a substituicao de slug de verdade —
 * um payload SEM o campo ou que afirma vir de OUTRA instancia e recusado
 * antes de qualquer escrita, mesmo com token valido (quem so tem o token e o
 * slug publico nao sabe o uuid interno do tenant alheio, que e o que
 * `evolutionInstanceName` usa).
 *
 * NAO e so `evolutionInbound`: `evolutionStatus` (`/status`) grava exatamente
 * o mesmo efeito (`markWhatsAppConnected`/`Disconnected`) por um caminho
 * SEPARADO, inclusive no formato achatado (sem envelope de evento) — a
 * rodada 1 checou so a rota principal e deixou este bypass de um segmento de
 * URL (achado da re-revisao). As DUAS rotas chamam esta MESMA funcao, sobre o
 * MESMO corpo (`body`, nunca so `body.data`), porque o campo `instance` vive
 * no nivel do envelope, nao dentro de `data`.
 */
/**
 * Eventos que ESCREVEM no banco e por isso exigem `instance` certo (I4). Os de
 * mensagem do CRMLAB-66 entram aqui pelo mesmo motivo do `MESSAGES_UPSERT`.
 */
const INSTANCE_CHECKED_EVENTS: ReadonlySet<string> = new Set([
  'MESSAGES_UPSERT',
  'MESSAGES_EDITED',
  'MESSAGES_DELETE',
  'MESSAGES_UPDATE',
  'PRESENCE_UPDATE',
  'CONNECTION_UPDATE',
]);

/**
 * Ack do Evolution v2 (`renderStatus.ts`) -> tique (D-225 item 3). Chega como
 * texto ou como o numero do enum do Baileys. `PENDING` fica de fora: e o
 * estado de antes do servidor, nunca sobe nada.
 */
const EVOLUTION_ACK_STATUS: Readonly<Record<string, MessageStatus>> = {
  ERROR: 'failed',
  '0': 'failed',
  SERVER_ACK: 'sent',
  '2': 'sent',
  DELIVERY_ACK: 'delivered',
  '3': 'delivered',
  READ: 'read',
  '4': 'read',
  PLAYED: 'read',
  '5': 'read',
};

export interface EvolutionAck {
  externalId: string;
  status: MessageStatus;
}

/**
 * `data` do `MESSAGES_UPDATE` (`{ keyId, remoteJid, fromMe, status }`; aceita
 * tambem `key.id`). `null` = sem efeito: ack de mensagem do PACIENTE
 * (`fromMe: false`), status do WhatsApp (`status@broadcast`), status
 * desconhecido ou `PENDING`.
 */
export function evolutionAckOf(data: unknown): EvolutionAck | null {
  const record = asRecord(data);
  if (!record) return null;
  const key = asRecord(record.key);
  if ((record.fromMe ?? key?.fromMe) === false) return null;
  const remoteJid = asNonEmptyString(record.remoteJid) ?? asNonEmptyString(key?.remoteJid);
  if (remoteJid === 'status@broadcast') return null;
  const externalId = asNonEmptyString(record.keyId) ?? asNonEmptyString(key?.id);
  const raw = record.status;
  const code = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.toUpperCase() : null;
  const status = code !== null ? EVOLUTION_ACK_STATUS[code] : undefined;
  return externalId && status ? { externalId, status } : null;
}

export interface EvolutionPresence {
  phone: string;
  presence: PatientPresence;
  lastSeenAt: string | null;
}

const BAILEYS_PRESENCE: Readonly<Record<string, PatientPresence>> = {
  composing: 'typing',
  recording: 'recording',
  available: 'online',
  paused: 'online',
  unavailable: 'offline',
};

/**
 * `data` do `PRESENCE_UPDATE` — o payload cru do Baileys:
 * `{ id: '<jid>', presences: { '<jid>': { lastKnownPresence, lastSeen? } } }`
 * (D-226 item 2). So `@s.whatsapp.net`: grupo e `@lid` nao dao telefone.
 * `lastSeen` vem em segundos; so vale com `offline`.
 */
export function evolutionPresenceOf(data: unknown): EvolutionPresence | null {
  const record = asRecord(data);
  const jid = record ? asNonEmptyString(record.id) : null;
  if (!record || !jid || !jid.endsWith('@s.whatsapp.net')) return null;
  const presences = asRecord(record.presences);
  const entry = asRecord(presences?.[jid]) ?? asRecord(Object.values(presences ?? {})[0]);
  const raw = entry ? asNonEmptyString(entry.lastKnownPresence) : null;
  const presence = raw ? BAILEYS_PRESENCE[raw] : undefined;
  const phone = phoneFromJid(jid);
  if (!presence || !phone) return null;
  const lastSeen = entry?.lastSeen;
  const lastSeenAt =
    presence === 'offline' && typeof lastSeen === 'number' && Number.isFinite(lastSeen) && lastSeen > 0
      ? new Date(lastSeen * 1000).toISOString()
      : null;
  return { phone, presence, lastSeenAt };
}

function instanceClaimMatches(body: Record<string, unknown> | null, tenantId: string): boolean {
  const instanceClaim = body ? asNonEmptyString(body.instance) : null;
  return instanceClaim === evolutionInstanceName(tenantId);
}

/**
 * Grava uma mensagem do `MESSAGES_UPSERT`. WORKFLOWS §1, mesmo caminho do
 * webhook da Meta: acha/cria a conversa, grava a midia, cria a mensagem.
 *
 * `fromMe` (D-173) passa pelo MESMO caminho com duas diferencas: o eco do CRM
 * e descartado ANTES de gravar a midia (senao o eco de um anexo enviado pelo
 * CRM deixaria arquivo orfao), e a mensagem entra como resposta do atendimento
 * (`createFromPhone`), nao como mensagem do paciente. Numero sem conversa
 * ganha conversa nova (decisao do usuario no card) — `name` ja vem `null`.
 */
async function ingestEvolutionMessage(
  services: WebhookServices,
  tenantId: string,
  inbound: EvolutionInboundMessage,
): Promise<void> {
  const conversation = await services.conversations.findOrCreateByPhone(
    tenantId,
    inbound.phone,
    inbound.name,
  );

  if (
    inbound.fromMe &&
    inbound.externalId &&
    (await services.messages.isOutboundEcho(tenantId, conversation.id, inbound.externalId))
  ) {
    logger.info('evolution.inbound_discarded', {
      tenantId,
      reason: 'eco_do_crm' satisfies DiscardReason,
      messageType: null,
    });
    return;
  }

  const create = (dto: {
    content: string;
    messageType: MessageType;
    attachmentUrl: string | null;
  }) =>
    inbound.fromMe
      ? services.messages.createFromPhone(
          tenantId,
          conversation.id,
          {
            ...dto,
            externalId: inbound.externalId,
            quotedExternalId: inbound.quotedExternalId,
            metadata: inbound.metadata,
          },
          { echoChecked: true },
        )
      : services.messages.createFromPatient(tenantId, conversation.id, {
          ...dto,
          externalId: inbound.externalId,
          quotedExternalId: inbound.quotedExternalId,
          metadata: inbound.metadata,
          receivedVia: 'evolution',
        });

  if (!inbound.media) {
    await create({ content: inbound.text, messageType: inbound.messageType, attachmentUrl: null });
    return;
  }

  // Mídia recusada (tamanho, §4.2 "recusa com log explicito"): a mensagem NAO
  // e criada — nao ha o que mostrar sem o arquivo, mas o webhook responde 200
  // do mesmo jeito (`acknowledge` no fim).
  // Figurinha fica no formato original (WebP, as vezes animada); o resto das
  // imagens vira JPEG ao gravar (CRMLAB-128, D-290).
  const stored = await services.media.storeInbound(tenantId, inbound.media, {
    keepFormat: inbound.media.key === 'stickerMessage',
  });
  if (!stored) {
    // Continua sem criar mensagem (spec Onda 8 §4.2), mas DEIXA RASTRO: antes o
    // arquivo recusado sumia junto com a mensagem e ninguem conseguia saber que
    // o paciente tentou mandar algo.
    logger.warn('evolution.inbound_discarded', {
      tenantId,
      reason: 'midia_recusada' satisfies DiscardReason,
      messageType: inbound.media.mimeType,
    });
    return;
  }
  // `stored.mimeType` (nao `inbound.media.mimeType`): allow-list e sniff de
  // magic bytes (CRMLAB-31) podem rebaixar o MIME declarado para
  // `application/octet-stream` — o `messageType` precisa refletir o que foi
  // REALMENTE gravado e servido, senao a bolha tenta abrir como imagem/pdf um
  // anexo generico.
  // Figurinha com arquivo de imagem e tipo proprio (D-235 item 2): fora do
  // lightbox e da navegacao de imagens. Rebaixada, segue o MIME como tudo.
  const byMime = messageTypeFromMime(stored.mimeType);
  const message = await create({
    // Sem legenda o `content` e o nome do arquivo, e o balao esconde o texto
    // quando `content === media.fileName` (D-236 item 8). Imagem convertida
    // ganhou `.jpg` (CRMLAB-128): o `content` acompanha o nome GRAVADO, senao
    // "pedido.png" apareceria como legenda embaixo da foto.
    content: inbound.text === inbound.media.fileName ? stored.fileName : inbound.text,
    messageType: inbound.media.key === 'stickerMessage' && byMime === 'image' ? 'sticker' : byMime,
    attachmentUrl: `/api/v1/media/${stored.id}`,
  });
  // `null` = reentrega concorrente de `fromMe` que perdeu a corrida: a midia
  // desta tentativa fica sem mensagem, como qualquer upload nao vinculado.
  if (message) await services.media.attachToMessage(tenantId, stored.id, message.id);
}

export function evolutionInbound(
  services: WebhookServices,
  db: DbClient,
  cache: CacheService,
  wsHub: WsHub,
): RequestHandler {
  return safeHandle(async (req, res) => {
    const authenticated = await authenticateEvolution(req, services, cache);
    if (!authenticated) {
      acknowledge(res);
      return;
    }
    const { tenantId } = authenticated;

    const body = asRecord(req.body);
    const event = normalizeEvolutionEvent(body ? asNonEmptyString(body.event) : null);

    if (event !== null && INSTANCE_CHECKED_EVENTS.has(event) && !instanceClaimMatches(body, tenantId)) {
      logger.warn('evolution.webhook_instance_mismatch', { tenantId, event });
      acknowledge(res);
      return;
    }

    const upsertAction = event === 'MESSAGES_UPSERT' ? evolutionUpsertActionOf(body?.data) : null;

    if (upsertAction) {
      // Reacao/apagar/editar embrulhados num upsert (CRMLAB-66): nao e mensagem nova.
      await applyEvolutionAction(services, tenantId, upsertAction);
    } else if (event === 'MESSAGES_EDITED' || event === 'MESSAGES_DELETE') {
      const action =
        event === 'MESSAGES_EDITED'
          ? evolutionEditedActionOf(body?.data)
          : evolutionDeleteActionOf(body?.data);
      if (action) await applyEvolutionAction(services, tenantId, action);
    } else if (event === 'MESSAGES_UPSERT') {
      const parsed = evolutionInboundOf(body?.data);
      if (!parsed.ok) {
        // Este log e a UNICA prova de que a mensagem existiu. Sem ele (o
        // comportamento ate 2026-09-17) o webhook respondia 200 e a mensagem
        // sumia sem deixar rastro — e o gateway nao reentrega, porque 200
        // significa "entregue". Ver `DiscardReason`.
        logger.warn('evolution.inbound_discarded', {
          tenantId,
          reason: parsed.reason,
          messageType: parsed.messageType,
        });
      }
      const inbound = parsed.ok ? parsed.message : null;
      if (inbound) {
        try {
          await ingestEvolutionMessage(services, tenantId, inbound);
        } catch (err) {
          logger.error('evolution.inbound_message_rejected', {
            tenantId,
            externalId: inbound.externalId,
            discardReason: 'erro_no_processamento' satisfies DiscardReason,
            reason: err instanceof Error ? err.message : String(err),
          });
        }
      }
    } else if (event === 'MESSAGES_UPDATE') {
      // Tique (D-225). O gateway pode mandar um lote (array) ou um item.
      const data: unknown = body?.data;
      const items: unknown[] = Array.isArray(data) ? data : [data];
      for (const item of items) {
        const ack = evolutionAckOf(item);
        if (ack) await services.messages.applyExternalStatus(tenantId, ack.externalId, ack.status);
      }
    } else if (event === 'PRESENCE_UPDATE') {
      // Presenca (D-226): so WS, nada gravado.
      const presence = evolutionPresenceOf(body?.data);
      if (presence) {
        await services.messages.emitPatientPresence(
          tenantId,
          presence.phone,
          presence.presence,
          presence.lastSeenAt,
        );
      }
    } else if (event === 'CONNECTION_UPDATE') {
      await applyEvolutionConnectionUpdate(db, tenantId, body?.data, wsHub);
    } else if (event === 'QRCODE_UPDATED') {
      // O QR passa a chegar POR AQUI em vez de ser buscado a cada polling.
      // `GET /settings/channels/whatsapp/qr` le desta chave; sem isso, cada
      // polling do modal chamava `/instance/connect`, que recria a conexao
      // Baileys — 169 sockets em 3 minutos na auditoria de 2026-09-17.
      const qrcode = evolutionQrOf(body?.data);
      if (qrcode) {
        await cache.set(evolutionQrCacheKey(tenantId), qrcode, EVOLUTION_QR_TTL_SECONDS);
      }
    }
    // Eventos desconhecidos: sem efeito no banco de proposito.

    logger.info('evolution.webhook_processed', { tenantId, event: event ?? 'desconhecido' });
    acknowledge(res);
  });
}

/**
 * Variante so de estado — mesmo padrao de `/whatsapp/status`. Aceita tanto o
 * envelope `{ event: 'CONNECTION_UPDATE', data }` quanto um payload ja achatado
 * (`{ state, owner }`), porque o gateway pode ser configurado com uma URL de
 * webhook dedicada por evento (`webhookByEvents`).
 */
export function evolutionStatus(
  services: WebhookServices,
  db: DbClient,
  cache: CacheService,
  wsHub: WsHub,
): RequestHandler {
  return safeHandle(async (req, res) => {
    const authenticated = await authenticateEvolution(req, services, cache);
    if (!authenticated) {
      acknowledge(res);
      return;
    }
    const { tenantId } = authenticated;
    const body = asRecord(req.body);

    // Mesma checagem de `evolutionInbound` (I4, re-revisao da Task 5): esta
    // rota grava o MESMO efeito (`markWhatsAppConnected`/`Disconnected`) por
    // um caminho SEPARADO — sem isto, um payload recusado em
    // `/webhooks/evolution/:tenant` por `instance` errado passava batido so
    // por adicionar `/status` na URL. O campo `instance` e exigido tambem no
    // formato achatado (sem envelope): o gateway real inclui `instance` no
    // corpo independente de `webhookByEvents`, entao a tolerancia de formato
    // (deviation 4 da revisao) continua valendo so para a AUSENCIA do
    // envelope `{event, data}`, nunca para a ausencia do `instance`.
    if (!instanceClaimMatches(body, tenantId)) {
      logger.warn('evolution.webhook_instance_mismatch', { tenantId, event: 'status' });
      acknowledge(res);
      return;
    }

    const data = body && asNonEmptyString(body.event) === 'CONNECTION_UPDATE' ? body.data : body;
    await applyEvolutionConnectionUpdate(db, tenantId, data, wsHub);

    logger.info('evolution.status_processed', { tenantId });
    acknowledge(res);
  });
}

/**
 * Rotas publicas: NAO usam `requireAuth`. Quem autentica e o HMAC (Meta) ou o
 * token (Evolution).
 * `requiresAuth: false` deixa isso explicito no registro de modulos.
 */
export function makeWebhookModule(
  overrides: { whatsapp?: WhatsAppService } = {},
): (deps: ApiModuleDeps) => ApiModule {
  return (deps) => buildWebhookModule(deps, overrides);
}

export function webhookModule(deps: ApiModuleDeps): ApiModule {
  return buildWebhookModule(deps, {});
}

function buildWebhookModule(
  deps: ApiModuleDeps,
  overrides: { whatsapp?: WhatsAppService },
): ApiModule {
  const services = createWebhookServices(deps, overrides);
  const router = Router();

  // Balde PROPRIO do webhook. O limitador global pula estas rotas
  // (`isChannelWebhook`), mas rota publica sem teto nenhum seria amplificador:
  // o que muda e que o teto passa a ser o de uma maquina que reentrega, nao o
  // de uma pessoa navegando.
  router.use(rateLimit({ cache: deps.cache, limit: env.RATE_LIMIT_WEBHOOK_PER_MINUTE }));

  router.post('/whatsapp', whatsappInbound(services, deps.cache));
  router.post('/whatsapp/status', whatsappStatus(services, deps.cache));
  router.get('/whatsapp/:tenant', whatsappVerify(services));
  router.post('/whatsapp/:tenant', whatsappInbound(services, deps.cache));
  router.post('/whatsapp/:tenant/status', whatsappStatus(services, deps.cache));

  router.post('/evolution/:tenant', evolutionInbound(services, deps.db, deps.cache, deps.wsHub));
  router.post(
    '/evolution/:tenant/status',
    evolutionStatus(services, deps.db, deps.cache, deps.wsHub),
  );

  return { basePath: '/webhooks', router, requiresAuth: false };
}
