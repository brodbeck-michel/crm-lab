import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type {
  ConversationChannel,
  GetPatientTimelineDayQuery,
  ListPatientTimelineDaysQuery,
  PatientTimelineDay,
  PatientTimelineDayEntry,
  PatientTimelineKind,
} from '@crm-lab/shared';
import { PROPOSAL_STATUS_LABELS } from '@crm-lab/shared';
import { patientsApi } from '@/api/patients';
import { queryKeys } from '@/api/query-keys';
import { MessageBubble, bubbleTypeFor } from '@/components/conversation';
import { EmptyState, MoneyDisplay, Pagination } from '@/components/shared';
import { Button, Select } from '@/components/ui';
import { useUIStore } from '@/stores/ui.store';

/**
 * Histórico de interações — agrupado por DIA (CRMLAB-203, D-341).
 *
 * `GET /patients/:id/timeline/days` dá a lista de dias (data LOCAL do
 * laboratório), paginada por dia; cada dia aberto busca o seu conteúdo em
 * `GET /patients/:id/timeline/days/:day`, que traz o `Message` completo. A
 * conversa do dia aparece em balões (o mesmo `MessageBubble` do Atendimento,
 * só leitura) e os eventos — abertura de conversa, orçamento, estágio — viram
 * uma linha centralizada na hora em que aconteceram.
 *
 * Ao carregar, o primeiro dia da lista vem aberto; vários podem ficar abertos.
 * A ordem escolhida vale para a lista de dias; dentro do dia é sempre a ordem
 * da conversa (mais antiga em cima).
 */

const DAYS_PAGE_SIZE = 30;

const KIND_FILTER_OPTIONS = [
  { value: 'all', label: 'Todas as interações' },
  { value: 'message', label: 'Mensagens' },
  { value: 'conversation_started', label: 'Conversas iniciadas' },
  { value: 'proposal_created', label: 'Orçamentos criados' },
  { value: 'proposal_stage_changed', label: 'Mudanças de estágio' },
];

const ORDER_OPTIONS = [
  { value: 'desc', label: 'Mais recentes primeiro' },
  { value: 'asc', label: 'Mais antigas primeiro' },
];

const CHANNEL_LABEL: Readonly<Record<ConversationChannel, string>> = {
  whatsapp: 'WhatsApp',
  sms: 'SMS',
  web: 'Web',
  direct: 'Direto',
};

const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const;

function isKind(value: string): value is PatientTimelineKind {
  return (
    value === 'message' ||
    value === 'conversation_started' ||
    value === 'proposal_created' ||
    value === 'proposal_stage_changed'
  );
}

/**
 * `YYYY-MM-DD` (já é a data local do laboratório) -> `Ter, 02/12/2026`. Lido
 * como data de calendário em UTC de propósito: o fuso do navegador não pode
 * empurrar o dia para trás.
 */
export function timelineDayLabel(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  if (!year || !month || !date) return day;
  const weekday = WEEKDAY_SHORT[new Date(Date.UTC(year, month - 1, date)).getUTCDay()] ?? '';
  return `${weekday}, ${String(date).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}

/** `14 mensagens` / `1 mensagem`; com filtro sem mensagem, conta as interações. */
export function timelineDayCount(day: PatientTimelineDay): string {
  if (day.messageCount > 0) {
    return day.messageCount === 1 ? '1 mensagem' : `${day.messageCount} mensagens`;
  }
  return day.entryCount === 1 ? '1 interação' : `${day.entryCount} interações`;
}

function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export interface PatientTimelineProps {
  patientId: string;
}

export function PatientTimeline({ patientId }: PatientTimelineProps) {
  const [page, setPage] = useState(1);
  const [kindFilter, setKindFilter] = useState('all');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');
  /** `null` = ninguém mexeu ainda nesta página: vale o padrão (primeiro dia aberto). */
  const [openDays, setOpenDays] = useState<ReadonlySet<string> | null>(null);

  const kind = isKind(kindFilter) ? kindFilter : undefined;

  const filters = useMemo<ListPatientTimelineDaysQuery>(
    () => ({ page, limit: DAYS_PAGE_SIZE, order, ...(kind ? { kind } : {}) }),
    [page, order, kind],
  );

  const daysQuery = useQuery({
    queryKey: queryKeys.patientTimelineDays(patientId, filters),
    queryFn: () => patientsApi.timelineDays(patientId, filters),
    enabled: patientId.length > 0,
  });

  const pagination = daysQuery.data?.pagination;
  const days = daysQuery.data?.days ?? [];
  const firstDay = days[0]?.day;
  const effectiveOpen: ReadonlySet<string> =
    openDays ?? (firstDay !== undefined ? new Set([firstDay]) : new Set());

  function goTo(nextPage: number) {
    setPage(nextPage);
    setOpenDays(null);
  }

  function toggleDay(day: string) {
    const next = new Set(effectiveOpen);
    if (next.has(day)) next.delete(day);
    else next.add(day);
    setOpenDays(next);
  }

  return (
    <section aria-labelledby="patient-timeline-heading" className="flex flex-col gap-md">
      <div className="flex flex-wrap items-end justify-between gap-md">
        <h2 id="patient-timeline-heading" className="m-0 font-heading text-section text-text">
          Histórico de interações
        </h2>

        <div className="flex flex-wrap items-end gap-sm">
          <div className="w-[220px]">
            <Select
              aria-label="Filtrar tipo de interação"
              options={KIND_FILTER_OPTIONS}
              value={kindFilter}
              onChange={(event) => {
                setKindFilter(event.target.value);
                goTo(1);
              }}
            />
          </div>
          <div className="w-[220px]">
            <Select
              aria-label="Ordenar histórico"
              options={ORDER_OPTIONS}
              value={order}
              onChange={(event) => {
                setOrder(event.target.value === 'asc' ? 'asc' : 'desc');
                goTo(1);
              }}
            />
          </div>
        </div>
      </div>

      {daysQuery.isLoading ? (
        <p className="m-0 font-body text-body text-neutral-600">Carregando histórico...</p>
      ) : daysQuery.isError ? (
        <EmptyState
          message="Não foi possível carregar o histórico"
          hint="Verifique a conexão e tente novamente."
          action={
            <Button variant="secondary" onClick={() => void daysQuery.refetch()}>
              Tentar novamente
            </Button>
          }
        />
      ) : days.length === 0 ? (
        <EmptyState
          message="Nenhuma interação registrada"
          hint="Mensagens, orçamentos e mudanças de estágio aparecem aqui assim que acontecerem."
        />
      ) : (
        <>
          <ol className="m-0 flex list-none flex-col gap-sm p-0">
            {days.map((day) => (
              <TimelineDay
                key={day.day}
                patientId={patientId}
                day={day}
                kind={kind}
                open={effectiveOpen.has(day.day)}
                onToggle={() => toggleDay(day.day)}
              />
            ))}
          </ol>

          {pagination && <Pagination pagination={pagination} onPageChange={goTo} itemLabel="dias" />}
        </>
      )}

      <p className="m-0 font-body text-caption text-neutral-600">
        O histórico mostra apenas o que você já pode ver por outro caminho — outro atendente pode
        ver um número diferente de interações nesta mesma ficha.
      </p>
    </section>
  );
}

interface TimelineDayProps {
  patientId: string;
  day: PatientTimelineDay;
  kind: PatientTimelineKind | undefined;
  open: boolean;
  onToggle: () => void;
}

function TimelineDay({ patientId, day, kind, open, onToggle }: TimelineDayProps) {
  const panelId = `patient-timeline-day-${day.day}`;
  return (
    <li className="flex flex-col rounded-md border border-neutral-300 bg-neutral-100">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggle}
        className="flex w-full cursor-pointer items-center gap-sm rounded-md px-md py-sm text-left font-body text-text hover:bg-neutral-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span aria-hidden="true" className="text-caption text-neutral-600">
          {open ? '▼' : '▶'}
        </span>
        <span className="text-label font-semibold">{timelineDayLabel(day.day)}</span>
        <span className="text-caption text-neutral-600">· {timelineDayCount(day)}</span>
      </button>
      {open && (
        <div id={panelId} className="border-t border-neutral-300">
          <TimelineDayContent patientId={patientId} day={day.day} kind={kind} />
        </div>
      )}
    </li>
  );
}

interface TimelineDayContentProps {
  patientId: string;
  day: string;
  kind: PatientTimelineKind | undefined;
}

function TimelineDayContent({ patientId, day, kind }: TimelineDayContentProps) {
  const openModal = useUIStore((state) => state.openModal);
  const filters = useMemo<GetPatientTimelineDayQuery>(
    () => ({ order: 'asc', ...(kind ? { kind } : {}) }),
    [kind],
  );
  const dayQuery = useQuery({
    queryKey: queryKeys.patientTimelineDay(patientId, day, filters),
    queryFn: () => patientsApi.timelineDay(patientId, day, filters),
  });

  if (dayQuery.isLoading) {
    return (
      <p className="m-0 px-md py-sm font-body text-body text-neutral-600">Carregando conversa...</p>
    );
  }
  if (dayQuery.isError || !dayQuery.data) {
    return (
      <div className="flex flex-wrap items-center gap-sm px-md py-sm">
        <span className="font-body text-body text-neutral-600">
          Não foi possível carregar este dia.
        </span>
        <Button variant="secondary" size="sm" onClick={() => void dayQuery.refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
  }

  const { entries, truncated } = dayQuery.data;
  return (
    <div className="flex flex-col gap-sm rounded-b-md bg-chat-bg px-md py-md">
      {truncated && (
        <p className="m-0 font-body text-caption text-neutral-700">
          Mostrando as primeiras 500 interações deste dia.
        </p>
      )}
      {entries.length === 0 ? (
        <p className="m-0 font-body text-body text-neutral-600">Nada neste dia.</p>
      ) : (
        entries.map((entry) => (
          <DayEntry
            key={entry.id}
            entry={entry}
            onOpenProposal={(id) => openModal({ kind: 'proposal', id })}
          />
        ))
      )}
    </div>
  );
}

interface DayEntryProps {
  entry: PatientTimelineDayEntry;
  onOpenProposal: (proposalId: string) => void;
}

/** Uma espécie, um desenho. O `switch` é em `kind` — nunca em campo presente. */
function DayEntry({ entry, onOpenProposal }: DayEntryProps) {
  switch (entry.kind) {
    case 'message':
      // Sem handlers: o histórico é só leitura (nada de responder, reagir, apagar).
      return (
        <div className="flex min-w-0 flex-col">
          <MessageBubble type={bubbleTypeFor(entry.message.senderType)} message={entry.message} />
        </div>
      );

    case 'conversation_started':
      return <EventLine at={entry.at}>Conversa iniciada · {CHANNEL_LABEL[entry.channel]}</EventLine>;

    case 'proposal_created':
      return (
        <EventLine at={entry.at}>
          Orçamento criado · <MoneyDisplay value={entry.totalPrice} variant="full" /> ·{' '}
          {PROPOSAL_STATUS_LABELS[entry.status]}
          {entry.createdByName ? ` · por ${entry.createdByName}` : ''} ·{' '}
          <button
            type="button"
            onClick={() => onOpenProposal(entry.proposalId)}
            className="cursor-pointer font-semibold text-accent-700 underline hover:text-accent-800"
          >
            Abrir orçamento
          </button>
        </EventLine>
      );

    case 'proposal_stage_changed':
      return (
        <EventLine at={entry.at}>
          Estágio:{' '}
          {entry.from === null ? 'criado em ' : `${PROPOSAL_STATUS_LABELS[entry.from]} → `}
          {PROPOSAL_STATUS_LABELS[entry.to]}
          {entry.changedByName ? ` · por ${entry.changedByName}` : ' · automático'}
        </EventLine>
      );

    default: {
      // Exaustividade: espécie nova no contrato quebra o typecheck aqui.
      const exhaustive: never = entry;
      return exhaustive;
    }
  }
}

function EventLine({ at, children }: { at: string; children: ReactNode }) {
  return (
    <div role="note" className="flex justify-center py-xs">
      <span className="rounded-pill border border-neutral-200 bg-surface px-md py-xs text-center font-body text-caption text-neutral-700 shadow-sm">
        {children} · {timeOf(at)}
      </span>
    </div>
  );
}

export default PatientTimeline;
