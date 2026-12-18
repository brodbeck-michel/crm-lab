import type { Proposal } from '@crm-lab/shared';
import { formatDayTime } from '@/lib/format';

/**
 * "Última msg: 12/12 14:32 · Ana" (CRMLAB-217, D-348; PAGES.md §5 e §6).
 * Sem conversa vinculada não há o que mostrar.
 */
export function LastMessageLine({
  proposal,
}: {
  proposal: Pick<Proposal, 'conversationId' | 'lastOutboundMessage'>;
}) {
  if (proposal.conversationId === null) return null;
  const last = proposal.lastOutboundMessage;
  return (
    <p className="text-caption text-neutral-600">
      {last
        ? `Última msg: ${formatDayTime(last.sentAt)} · ${last.sentByName ?? 'Celular'}`
        : 'Nenhuma mensagem enviada'}
    </p>
  );
}
