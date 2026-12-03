import { useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type {
  GetPatientTimelineDayQuery,
  ListPatientTimelineDaysQuery,
  Message,
  MessageType,
  PatientTimelineDay,
} from '@crm-lab/shared';
import { PATIENT_TIMELINE_DAY_MAX_ENTRIES } from '@crm-lab/shared';
import { patientsApi } from '@/api/patients';
import { queryKeys } from '@/api/query-keys';
import { showsMessageText } from '@/components/conversation/message-content';
import { Button, cn } from '@/components/ui';
import { timelineDayCount, timelineDayLabel } from './PatientTimeline';

/**
 * Histórico compacto do contato, por dia — coluna 3 do Atendimento
 * (CRMLAB-208, PAGES.md §2 "Coluna 3").
 *
 * Usa os endpoints do CRMLAB-203 (D-341) sempre com `kind=message`: a lista
 * de dias (10 por vez, todos fechados) e, ao abrir um dia, as mensagens dele.
 * Balões tipo SMS: paciente à esquerda, atendente à direita, sistema
 * centralizado. Mídia vira rótulo — sem miniatura nem player. Somente leitura.
 */

const DAYS_PAGE_SIZE = 10;

const DAYS_FILTERS: ListPatientTimelineDaysQuery = {
  kind: 'message',
  order: 'desc',
  limit: DAYS_PAGE_SIZE,
};

const DAY_FILTERS: GetPatientTimelineDayQuery = { kind: 'message', order: 'asc' };

/** Rótulo da mídia no lugar da miniatura/player (CRMLAB-208). */
const MEDIA_LABEL: Readonly<Partial<Record<MessageType, string>>> = {
  image: '📷 Foto',
  audio: '🎤 Áudio',
  pdf: '📄 PDF',
  doc: '📄 Documento',
  video: '🎬 Vídeo',
  sticker: 'Figurinha',
  location: '📍 Localização',
  contact: '👤 Contato',
};

function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

/** Texto do balão: rótulo da mídia + legenda, ou só o texto. */
export function compactMessageText(message: Message): string {
  if (message.deletedAt) return '🚫 Mensagem apagada';
  const label = MEDIA_LABEL[message.messageType];
  const text = showsMessageText(message) ? message.content : '';
  if (label) return text ? `${label} · ${text}` : label;
  return text;
}

export interface PatientHistoryCompactProps {
  patientId: string;
}

export function PatientHistoryCompact({ patientId }: PatientHistoryCompactProps) {
  const [openDays, setOpenDays] = useState<ReadonlySet<string>>(() => new Set());

  const daysQuery = useInfiniteQuery({
    queryKey: queryKeys.patientTimelineDays(patientId, DAYS_FILTERS),
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      patientsApi.timelineDays(patientId, { ...DAYS_FILTERS, page: pageParam }),
    getNextPageParam: (last) =>
      last.pagination.page < last.pagination.totalPages ? last.pagination.page + 1 : undefined,
  });

  const days = useMemo(
    () => daysQuery.data?.pages.flatMap((page) => page.days) ?? [],
    [daysQuery.data],
  );

  function toggleDay(day: string) {
    setOpenDays((current) => {
      const next = new Set(current);
      if (next.has(day)) next.delete(day);
      else next.add(day);
      return next;
    });
  }

  return (
    <section aria-labelledby="context-history-heading" className="flex flex-col gap-sm">
      <h2 id="context-history-heading" className="m-0 font-heading text-section text-text">
        Histórico
      </h2>

      {daysQuery.isPending ? (
        <p role="status" className="m-0 text-caption text-neutral-600">
          Carregando histórico…
        </p>
      ) : daysQuery.isError ? (
        <div className="flex flex-col items-start gap-sm">
          <p role="alert" className="m-0 text-caption text-accent-700">
            Não foi possível carregar o histórico.
          </p>
          <Button variant="secondary" size="sm" onClick={() => void daysQuery.refetch()}>
            Tentar novamente
          </Button>
        </div>
      ) : days.length === 0 ? (
        <p className="m-0 text-caption text-neutral-600">Nenhuma mensagem registrada.</p>
      ) : (
        <>
          <ol className="m-0 flex list-none flex-col gap-xs p-0">
            {days.map((day) => (
              <HistoryDay
                key={day.day}
                patientId={patientId}
                day={day}
                open={openDays.has(day.day)}
                onToggle={() => toggleDay(day.day)}
              />
            ))}
          </ol>
          {daysQuery.hasNextPage && (
            <Button
              variant="secondary"
              size="sm"
              disabled={daysQuery.isFetchingNextPage}
              onClick={() => void daysQuery.fetchNextPage()}
            >
              {daysQuery.isFetchingNextPage ? 'Carregando…' : 'Ver mais dias'}
            </Button>
          )}
        </>
      )}
    </section>
  );
}

interface HistoryDayProps {
  patientId: string;
  day: PatientTimelineDay;
  open: boolean;
  onToggle: () => void;
}

function HistoryDay({ patientId, day, open, onToggle }: HistoryDayProps) {
  const panelId = `context-history-day-${day.day}`;
  return (
    <li
      data-testid="context-history-day"
      className="flex flex-col rounded-md border border-neutral-300"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggle}
        className="flex w-full cursor-pointer items-center gap-xs rounded-md border-none bg-transparent px-sm py-xs text-left font-body text-text hover:bg-neutral-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span aria-hidden="true" className="text-micro text-neutral-600">
          {open ? '▼' : '▶'}
        </span>
        <span className="text-caption font-semibold">{timelineDayLabel(day.day)}</span>
        <span className="text-caption text-neutral-600">· {timelineDayCount(day)}</span>
      </button>
      {open && (
        <div id={panelId} className="border-0 border-t border-solid border-neutral-300">
          <HistoryDayContent patientId={patientId} day={day.day} />
        </div>
      )}
    </li>
  );
}

function HistoryDayContent({ patientId, day }: { patientId: string; day: string }) {
  const dayQuery = useQuery({
    queryKey: queryKeys.patientTimelineDay(patientId, day, DAY_FILTERS),
    queryFn: () => patientsApi.timelineDay(patientId, day, DAY_FILTERS),
  });

  if (dayQuery.isPending) {
    return (
      <p role="status" className="m-0 px-sm py-xs text-caption text-neutral-600">
        Carregando conversa…
      </p>
    );
  }
  if (dayQuery.isError) {
    return (
      <div className="flex flex-wrap items-center gap-sm px-sm py-xs">
        <span className="text-caption text-neutral-600">Não foi possível carregar este dia.</span>
        <Button variant="secondary" size="sm" onClick={() => void dayQuery.refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
  }

  // Só mensagens: orçamento e estágio já estão em Propostas (CRMLAB-208).
  const messages = dayQuery.data.entries.flatMap((entry) =>
    entry.kind === 'message' ? [entry.message] : [],
  );

  return (
    <div className="flex flex-col gap-xs rounded-b-md bg-chat-bg px-sm py-sm">
      {dayQuery.data.truncated && (
        <p className="m-0 text-micro text-neutral-700">
          Mostrando as primeiras {PATIENT_TIMELINE_DAY_MAX_ENTRIES} mensagens deste dia.
        </p>
      )}
      {messages.length === 0 ? (
        <p className="m-0 text-caption text-neutral-600">Nada neste dia.</p>
      ) : (
        messages.map((message) => <CompactBubble key={message.id} message={message} />)
      )}
    </div>
  );
}

function CompactBubble({ message }: { message: Message }) {
  const text = compactMessageText(message);

  if (message.senderType === 'system') {
    return (
      <p
        data-testid="compact-bubble"
        data-side="system"
        className="m-0 self-center text-center text-micro text-chat-meta"
      >
        {text} · {timeOf(message.createdAt)}
      </p>
    );
  }

  const fromPatient = message.senderType === 'patient';
  return (
    <div
      data-testid="compact-bubble"
      data-side={fromPatient ? 'patient' : 'agent'}
      className={cn(
        'flex min-w-0 max-w-[85%] flex-col rounded-md px-sm py-xs font-body text-caption text-chat-text shadow-sm',
        fromPatient
          ? 'self-start rounded-tl-none bg-chat-received'
          : 'self-end rounded-tr-none bg-chat-sent',
      )}
    >
      <span className={cn('whitespace-pre-wrap break-words', message.deletedAt && 'italic')}>
        {text}
      </span>
      <span className="self-end text-micro text-chat-meta">
        {!fromPatient && message.senderName ? `${message.senderName} · ` : ''}
        {timeOf(message.createdAt)}
      </span>
    </div>
  );
}

export default PatientHistoryCompact;
