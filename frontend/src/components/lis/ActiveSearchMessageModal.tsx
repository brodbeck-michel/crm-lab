import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { activeSearchTemplateVariables, type PendingLisBudget } from '@crm-lab/shared';
import {
  api,
  type ApiError,
  firstContactLimitMessage,
  isApiError,
  queryKeys,
  queryScopes,
  WINDOW_CLOSED_MESSAGE,
} from '@/api';
import { previewTemplate } from '@/components/conversation';
import { Modal } from '@/components/shared';
import { Button, useToast } from '@/components/ui';
import { useApiErrorHandler } from '@/hooks';
import { formatDateTime } from '@/lib/format';

/** Texto do `whatsappBlocker` e do modelo fora da lista (PAGES §16, D-345). */
export const NO_PHONE_MESSAGE = 'Proposta sem conversa de WhatsApp vinculada';
export const NO_PROPOSAL_MESSAGE = 'Orçamento sem proposta no CRM';
export const TEMPLATE_NOT_APPROVED_MESSAGE = 'Modelo de mensagem ainda não aprovado pela Meta';

/** Aviso do modal para os erros do envio; `null` = erro genérico (toast). */
export function activeSearchErrorMessage(error: ApiError): string | null {
  switch (error.code) {
    case 'CONFLICT':
      return error.details?.reason === 'no_phone' ? `${NO_PHONE_MESSAGE}.` : null;
    case 'CONVERSATION_ALREADY_ASSIGNED': {
      const owner = error.details?.assignedToName;
      return `A conversa deste paciente já está em atendimento com ${
        typeof owner === 'string' && owner.length > 0 ? owner : 'outra pessoa'
      }.`;
    }
    case 'NOT_FOUND':
      return error.details?.resource === 'whatsapp_template' ? `${TEMPLATE_NOT_APPROVED_MESSAGE}.` : null;
    case 'WHATSAPP_WINDOW_CLOSED':
      return WINDOW_CLOSED_MESSAGE;
    case 'FIRST_CONTACT_LIMIT_REACHED':
      return firstContactLimitMessage(error.details);
    case 'CHANNEL_CLOUD_API_NOT_CONFIGURED':
      return (
        'A API oficial do WhatsApp ainda não está configurada neste laboratório. ' +
        'Peça ao administrador para completar em Canais.'
      );
    case 'CHANNEL_CLOUD_API_UNAVAILABLE':
      return error.details?.reason === 'meta_unreachable'
        ? 'A Meta não respondeu agora. Tente de novo em instantes.'
        : 'A API oficial do WhatsApp não está disponível nesta instalação. Fale com o suporte.';
    case 'MESSAGE_SEND_FAILED':
      return 'O WhatsApp não enviou a mensagem. Confira a conexão do canal e tente de novo.';
    default:
      return null;
  }
}

export interface ActiveSearchMessageModalProps {
  budget: PendingLisBudget & { proposalId: string };
  /** Corpo do modelo aprovado (`GET /whatsapp/templates`). */
  templateBody: string;
  /** Nome de quem está logado — vira o `{{1}}` (primeiro nome). */
  senderName: string;
  onClose: () => void;
}

/**
 * Prévia + envio da mensagem de busca ativa (CRMLAB-213, D-345, PAGES §16).
 * A prévia usa a MESMA função do servidor (`activeSearchTemplateVariables`).
 */
export function ActiveSearchMessageModal({
  budget,
  templateBody,
  senderName,
  onClose,
}: ActiveSearchMessageModalProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const handleApiError = useApiErrorHandler();
  const [formError, setFormError] = useState<string | null>(null);

  const preview = previewTemplate(templateBody, activeSearchTemplateVariables(senderName));
  const last = budget.activeSearchMessage;

  const send = useMutation({
    mutationFn: () => api.proposals.activeSearchMessage(budget.proposalId),
    onSuccess: async () => {
      toast('Mensagem enviada.', { tone: 'positive' });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.lisBudgetsPending() }),
        queryClient.invalidateQueries({ queryKey: queryScopes.conversations }),
      ]);
      onClose();
    },
    onError: async (error) => {
      const message = isApiError(error) ? activeSearchErrorMessage(error) : null;
      if (message === null) {
        handleApiError(error);
        return;
      }
      setFormError(message);
      if (isApiError(error) && error.code === 'NOT_FOUND') {
        await queryClient.invalidateQueries({ queryKey: queryKeys.whatsappTemplates() });
      }
    },
  });

  return (
    <Modal
      open
      onClose={onClose}
      title="Enviar mensagem de busca ativa"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={send.isPending}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={() => send.mutate()} loading={send.isPending}>
            Enviar
          </Button>
        </>
      }
    >
      <div className="space-y-md font-body text-body text-text">
        <p>
          <span className="font-semibold">{budget.patientName ?? 'Paciente'}</span>
          <span className="text-neutral-600"> · orçamento {budget.number}</span>
        </p>
        {last && (
          <p className="text-caption text-neutral-600">
            Já enviada em {formatDateTime(last.sentAt)}
            {last.sentByName ? ` por ${last.sentByName}` : ''}.
          </p>
        )}
        <div
          aria-label="Prévia da mensagem"
          className="whitespace-pre-wrap rounded-md border border-neutral-300 bg-neutral-100 p-md"
        >
          {preview}
        </div>
        {formError && (
          <p role="alert" className="text-caption text-danger-ink">
            {formError}
          </p>
        )}
      </div>
    </Modal>
  );
}
