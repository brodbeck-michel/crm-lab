/**
 * Rotas do chat interno — WORKFLOWS.md §6, SERVICES.md §7.
 *
 *   GET  /api/v1/internal-chat/channels
 *   POST /api/v1/internal-chat/channels/:id/read      marca lido (204, D-068)
 *   GET  /api/v1/internal-chat/channels/:id/messages
 *   POST /api/v1/internal-chat/channels/:id/messages
 *   GET  /api/v1/internal-chat/users                  diretorio de DM (D-101)
 *   POST /api/v1/internal-chat/dms                     get-or-create DM (200, D-101)
 *   POST /api/v1/internal-chat/channels/:id/attachments                 anexo (base64, 201, D-271)
 *   GET  /api/v1/internal-chat/channels/:id/attachments/:attachmentId   baixa (D-271)
 *   PATCH  /api/v1/internal-chat/channels/:id/messages/:messageId  a autora edita (200, D-282)
 *   DELETE /api/v1/internal-chat/channels/:id/messages/:messageId  a autora apaga para todos (204, D-282)
 *
 * `denyPlatformOperator()` em todas: o console de plataforma tem chat PROPRIO e
 * nao acessa canais de laboratorio (PAGES.md §11). O service recusa de novo.
 */
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import type {
  Channel,
  EditInternalMessageRequest,
  InternalMessage,
  ListChannelsResponse,
  ListChatDirectoryResponse,
  ListInternalMessagesResponse,
  SendInternalAttachmentBody,
} from '@crm-lab/shared';
import type { ApiModule, ApiModuleDeps } from '../http/api-module.js';
import { getContext } from '../http/context.js';
import { denyPlatformOperator, requireAuth } from '../http/middleware/auth.js';
import { validate, validated } from '../http/middleware/validate.js';
import {
  MAX_CONTENT_LENGTH,
  MAX_LIMIT,
  createInternalChatService,
} from '../services/internal-chat.service.js';
import type { InternalChatService } from '../services/internal-chat.service.js';
import { createAuditService } from '../services/audit.service.js';
import { dispositionFor, servedMimeType } from './media.routes.js';
import { createScanServiceFromDeps } from './scan.routes.js';

export const channelIdParamSchema = z.object({ id: z.uuid() });

export const listMessagesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).optional(),
});

export const sendMessageSchema = z
  .object({
    content: z.string().min(1).max(MAX_CONTENT_LENGTH),
    attachedProposalId: z.uuid().nullish(),
  })
  .strict();

type SendMessageBody = z.infer<typeof sendMessageSchema>;

export const createDirectChannelSchema = z.object({ userId: z.uuid() }).strict();

type CreateDirectChannelBody = z.infer<typeof createDirectChannelSchema>;

export const attachmentParamSchema = z.object({
  id: z.uuid(),
  attachmentId: z.uuid(),
});

export const messageParamSchema = z.object({
  id: z.uuid(),
  messageId: z.uuid(),
});

/** `PATCH .../messages/:messageId` (D-282): mesmo teto do envio. */
export const editMessageSchema = z
  .object({ content: z.string().min(1).max(MAX_CONTENT_LENGTH) })
  .strict();

/**
 * Base64 em JSON, como `POST /conversations/:id/attachments` (D-271). Tipo,
 * teto e magic bytes ficam no service — o zod so garante formato.
 *
 * Arquivo OU `scanId` da fila Digitalizacoes (CRMLAB-216, D-346): os dois
 * juntos, ou nenhum, e 400 — mesma regra do anexo do atendimento.
 */
const ATTACHMENT_FILE_FIELDS = ['fileName', 'mimeType', 'contentBase64'] as const;

export const createAttachmentSchema = z
  .object({
    fileName: z.string().trim().min(1).max(255).optional(),
    mimeType: z.string().trim().min(1).max(127).optional(),
    contentBase64: z.string().min(1).optional(),
    scanId: z.uuid().optional(),
    content: z.string().max(MAX_CONTENT_LENGTH).nullish(),
  })
  .strict()
  .superRefine((value, ctx) => {
    for (const field of ATTACHMENT_FILE_FIELDS) {
      if (value.scanId !== undefined && value[field] !== undefined) {
        ctx.addIssue({ code: 'custom', path: [field], message: 'Envie scanId OU o arquivo, nao os dois' });
      }
      if (value.scanId === undefined && value[field] === undefined) {
        ctx.addIssue({ code: 'custom', path: [field], message: 'Campo obrigatorio' });
      }
    }
  });

function handle(fn: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return (req, res, next) => {
    fn(req, res).catch(next);
  };
}

export function listChannels(service: InternalChatService): RequestHandler {
  return handle(async (req, res) => {
    const ctx = getContext(req);
    const channels = await service.listChannels(ctx);
    const body: ListChannelsResponse = { channels };
    res.status(200).json(body);
  });
}

export function listMessages(service: InternalChatService): RequestHandler {
  return handle(async (req, res) => {
    const ctx = getContext(req);
    const { id } = validated<{ id: string }>(req, 'params');
    const page = validated<{ page?: number; limit?: number }>(req, 'query');
    const body: ListInternalMessagesResponse = await service.listMessages(ctx, id, page);
    res.status(200).json(body);
  });
}

/** `204 No Content` — sem corpo, idempotente (D-068 / regra de envelope D-070). */
export function markChannelRead(service: InternalChatService): RequestHandler {
  return handle(async (req, res) => {
    const ctx = getContext(req);
    const { id } = validated<{ id: string }>(req, 'params');
    await service.markChannelRead(ctx, id);
    res.status(204).end();
  });
}

export function sendMessage(service: InternalChatService): RequestHandler {
  return handle(async (req, res) => {
    const ctx = getContext(req);
    const { id } = validated<{ id: string }>(req, 'params');
    const dto = validated<SendMessageBody>(req, 'body');
    const message: InternalMessage = await service.send(ctx, id, {
      content: dto.content,
      attachedProposalId: dto.attachedProposalId ?? null,
    });
    res.status(201).json(message);
  });
}

export function sendAttachment(service: InternalChatService): RequestHandler {
  return handle(async (req, res) => {
    const ctx = getContext(req);
    const { id } = validated<{ id: string }>(req, 'params');
    const dto = validated<SendInternalAttachmentBody>(req, 'body');
    const message: InternalMessage = await service.sendAttachment(ctx, id, dto);
    res.status(201).json(message);
  });
}

/** Mesmos cabecalhos de `GET /media/:id` (CRMLAB-31): allow-list, nosniff, disposition. */
export function getAttachment(service: InternalChatService): RequestHandler {
  return handle(async (req, res) => {
    const ctx = getContext(req);
    const { id, attachmentId } = validated<{ id: string; attachmentId: string }>(req, 'params');
    const file = await service.readAttachment(ctx, id, attachmentId);
    const mimeType = servedMimeType(file.mimeType);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `${dispositionFor(mimeType)}; filename="${encodeURIComponent(file.fileName)}"`,
    );
    res.status(200).send(file.buffer);
  });
}

/**
 * `PATCH|DELETE /channels/:id/messages/:messageId` (CRMLAB-117, D-282): a autora
 * edita ou apaga para todos. Acesso ao canal e regra ficam no service.
 */
export function editOrDeleteMessage(
  service: InternalChatService,
  mode: 'edit' | 'delete',
): RequestHandler {
  return handle(async (req, res) => {
    const ctx = getContext(req);
    const { id, messageId } = validated<{ id: string; messageId: string }>(req, 'params');
    if (mode === 'delete') {
      await service.deleteByAuthor(ctx, id, messageId);
      res.status(204).end();
      return;
    }
    const { content } = validated<EditInternalMessageRequest>(req, 'body');
    const message: InternalMessage = await service.editByAuthor(ctx, id, messageId, content);
    res.status(200).json(message);
  });
}

export function listDirectory(service: InternalChatService): RequestHandler {
  return handle(async (req, res) => {
    const ctx = getContext(req);
    const users = await service.listDirectory(ctx);
    const body: ListChatDirectoryResponse = { users };
    res.status(200).json(body);
  });
}

/** `200`, nao `201`: get-or-create idempotente (D-101), mesmo padrao do connect do WhatsApp. */
export function createDirectChannel(service: InternalChatService): RequestHandler {
  return handle(async (req, res) => {
    const ctx = getContext(req);
    const dto = validated<CreateDirectChannelBody>(req, 'body');
    const channel: Channel = await service.getOrCreateDirectChannel(ctx, dto.userId);
    res.status(200).json(channel);
  });
}

export function internalChatModule(deps: ApiModuleDeps): ApiModule {
  const service = createInternalChatService(
    deps.db,
    deps.wsHub,
    createAuditService(deps.db),
    createScanServiceFromDeps(deps),
  );
  const router = Router();

  router.get('/channels', requireAuth(), denyPlatformOperator(), listChannels(service));

  router.post(
    '/channels/:id/read',
    requireAuth(),
    denyPlatformOperator(),
    validate(channelIdParamSchema, 'params'),
    markChannelRead(service),
  );

  router.get(
    '/channels/:id/messages',
    requireAuth(),
    denyPlatformOperator(),
    validate(channelIdParamSchema, 'params'),
    validate(listMessagesQuerySchema, 'query'),
    listMessages(service),
  );

  router.post(
    '/channels/:id/messages',
    requireAuth(),
    denyPlatformOperator(),
    validate(channelIdParamSchema, 'params'),
    validate(sendMessageSchema, 'body'),
    sendMessage(service),
  );

  router.patch(
    '/channels/:id/messages/:messageId',
    requireAuth(),
    denyPlatformOperator(),
    validate(messageParamSchema, 'params'),
    validate(editMessageSchema, 'body'),
    editOrDeleteMessage(service, 'edit'),
  );

  router.delete(
    '/channels/:id/messages/:messageId',
    requireAuth(),
    denyPlatformOperator(),
    validate(messageParamSchema, 'params'),
    editOrDeleteMessage(service, 'delete'),
  );

  router.post(
    '/channels/:id/attachments',
    requireAuth(),
    denyPlatformOperator(),
    validate(channelIdParamSchema, 'params'),
    validate(createAttachmentSchema, 'body'),
    sendAttachment(service),
  );

  router.get(
    '/channels/:id/attachments/:attachmentId',
    requireAuth(),
    denyPlatformOperator(),
    validate(attachmentParamSchema, 'params'),
    getAttachment(service),
  );

  router.get('/users', requireAuth(), denyPlatformOperator(), listDirectory(service));

  router.post(
    '/dms',
    requireAuth(),
    denyPlatformOperator(),
    validate(createDirectChannelSchema, 'body'),
    createDirectChannel(service),
  );

  return { basePath: '/internal-chat', router, requiresAuth: true };
}
