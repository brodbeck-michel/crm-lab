/**
 * Mensagem de busca ativa (CRMLAB-213, D-345) — `POST /proposals/:id/active-search-message`.
 *
 * Da Busca Ativa, manda ao paciente o modelo `ACTIVE_SEARCH_TEMPLATE` para o
 * telefone da conversa vinculada à proposta, pelo MESMO caminho da Nova
 * conversa (`ConversationService.startWhatsApp`, D-175) — não existe envio
 * paralelo. Envio aceito marca a proposta (último envio: quando e quem).
 */
import type { ActiveSearchMessageMark, SendActiveSearchMessageResponse } from '@crm-lab/shared';
import {
  ACTIVE_SEARCH_TEMPLATE,
  activeSearchTemplateVariables,
  normalizeBrazilianPhone,
} from '@crm-lab/shared';
import type { DbClient } from '../db/types.js';
import type { TenantContext } from '../http/context.js';
import { BusinessError, notFound } from '../http/errors.js';
import type { AuditService } from './audit.service.js';
import type { ConversationService } from './conversation.service.js';
import { ACTIVE_SEARCH_ROLES } from './lis-analytics.service.js';

export interface ActiveSearchMessageServiceDeps {
  db: DbClient;
  conversations: Pick<ConversationService, 'startWhatsApp'>;
  audit: AuditService;
}

export interface ActiveSearchMessageService {
  send(ctx: TenantContext, proposalId: string): Promise<SendActiveSearchMessageResponse>;
}

interface TargetRow {
  patient_phone: string | null;
  sender_name: string | null;
}

export function createActiveSearchMessageService(
  deps: ActiveSearchMessageServiceDeps,
): ActiveSearchMessageService {
  const { db, conversations, audit } = deps;

  return {
    async send(ctx, proposalId) {
      if (!(ACTIVE_SEARCH_ROLES as readonly string[]).includes(ctx.role)) {
        throw new BusinessError('FORBIDDEN', { requiredRoles: [...ACTIVE_SEARCH_ROLES] });
      }

      const target = await db.withTenant(ctx.tenantId, async (tx) => {
        const result = await tx.query<TargetRow>(
          `SELECT c.patient_phone,
                  (SELECT name FROM users WHERE id = $3) AS sender_name
             FROM proposals p
             LEFT JOIN conversations c ON c.id = p.conversation_id AND c.tenant_id = p.tenant_id
            WHERE p.id = $1 AND p.tenant_id = $2`,
          [proposalId, ctx.tenantId, ctx.userId],
        );
        return result.rows[0] ?? null;
      });
      if (target === null) throw notFound({ resource: 'proposal', id: proposalId });

      const phone = target.patient_phone === null ? null : normalizeBrazilianPhone(target.patient_phone);
      if (phone === null) throw new BusinessError('CONFLICT', { reason: 'no_phone' });

      const { conversation, message } = await conversations.startWhatsApp(ctx, {
        phone,
        template: {
          name: ACTIVE_SEARCH_TEMPLATE.name,
          language: ACTIVE_SEARCH_TEMPLATE.language,
          variables: activeSearchTemplateVariables(target.sender_name ?? ''),
        },
      });

      const sentAt = await db.withTenant(ctx.tenantId, async (tx) => {
        const result = await tx.query<{ active_search_message_at: Date | string }>(
          `UPDATE proposals
              SET active_search_message_at = NOW(), active_search_message_by = $3
            WHERE id = $1 AND tenant_id = $2
        RETURNING active_search_message_at`,
          [proposalId, ctx.tenantId, ctx.userId],
        );
        const value = result.rows[0]?.active_search_message_at;
        return value === undefined ? new Date() : new Date(value);
      });

      await audit.record(ctx, {
        action: 'send_active_search_message',
        entityType: 'proposal',
        entityId: proposalId,
        newValues: { conversationId: conversation.id, messageId: message.id },
      });

      const activeSearchMessage: ActiveSearchMessageMark = {
        sentAt: sentAt.toISOString(),
        sentByName: target.sender_name,
      };
      return { conversationId: conversation.id, message, activeSearchMessage };
    },
  };
}
