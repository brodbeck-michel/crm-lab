import { useState } from 'react';
import type { ReactNode } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import {
  DOCTOR_INTERACTION_DESCRIPTION_MAX_LENGTH,
  DOCTOR_INTERACTION_TYPES,
  DOCTOR_INTERACTION_TYPE_LABELS,
  DOCTOR_INTERACTION_VISIT_TITLE,
  type CreateDoctorInteractionRequest,
  type Doctor,
  type DoctorInteractionType,
  type DoctorTimelineInteraction,
  type DoctorTimelineItem,
} from '@crm-lab/shared';
import { doctorsApi } from '@/api/doctors';
import { useVisitationResponsibles } from './visitation-access';
import { isApiError } from '@/api/client';
import { mapFieldErrors } from '@/api/error-handler';
import { queryKeys } from '@/api/query-keys';
import { useApiErrorHandler } from '@/hooks';
import { PageContainer, PageHeader } from '@/components/layout';
import { EmptyState, Modal, MoneyDisplay } from '@/components/shared';
import { Button, Chip, Input, Select, TextArea, useToast } from '@/components/ui';
import { formatDateTime, fromDateTimeInputs, toDateInput, toTimeInput } from './agenda-dates';
import { FeedComments, FeedFilter, VisitFeedItem, type FeedFilterValue } from './DoctorFeed';
import { DoctorModal, crmLabel } from './Doctors';
import {
  AbcBadge,
  PhoneWithWhatsApp,
  acceptsPrivateLabel,
  formatBirthday,
  formatFee,
  formatVisitHours,
  structuredAddress,
} from './doctor-ui';
import { formatIsoDay } from '@/lib/format';

const PAGE_SIZE = 20;

/** Registro aberto no modal: novo ou edição de um existente. */
type InteractionModalState = { kind: 'new' } | { kind: 'edit'; interaction: DoctorTimelineInteraction } | null;

/**
 * Ficha do médico — `/visitation/doctors/:id` (PAGES.md §22b · API_CONTRACTS.md
 * §13 · CRMLAB-89, D-261). Dados do cadastro no topo (editar reaproveita o
 * modal da lista) e a linha do tempo embaixo: as visitas do médico e os
 * registros lançados à mão (ligação, e-mail, WhatsApp), do mais novo para o
 * mais antigo, com "Carregar mais". Desde o CRMLAB-192 (D-332) é um feed: a
 * visita completa, comentários em cada item e filtro por tipo (`DoctorFeed.tsx`).
 *
 * Todo papel do laboratório vê, lança, edita e exclui (resposta 2A do épico).
 * Médico de outro laboratório responde `404` e a tela diz "não encontrado".
 */
export default function DoctorProfile() {
  const { id } = useParams<{ id: string }>();
  const doctorId = id ?? '';
  const [editing, setEditing] = useState(false);

  const doctorQuery = useQuery({
    queryKey: queryKeys.doctor(doctorId),
    queryFn: () => doctorsApi.get(doctorId),
    enabled: doctorId.length > 0,
  });

  // Responsáveis elegíveis (D-329) — o modal de edição escolhe o responsável.
  const { responsibles } = useVisitationResponsibles();

  const breadcrumb = [{ label: 'Médicos', to: '/visitation/doctors' }, { label: 'Ficha do médico' }];

  if (doctorQuery.isLoading) {
    return (
      <PageContainer>
        <PageHeader title="Ficha do médico" breadcrumb={breadcrumb} />
        <p className="m-0 font-body text-body text-neutral-600">Carregando ficha...</p>
      </PageContainer>
    );
  }

  if (doctorQuery.isError || !doctorQuery.data) {
    const notFound = isApiError(doctorQuery.error) && doctorQuery.error.code === 'NOT_FOUND';
    return (
      <PageContainer>
        <PageHeader title="Ficha do médico" breadcrumb={breadcrumb} />
        <EmptyState
          message={notFound ? 'Médico não encontrado' : 'Não foi possível carregar a ficha'}
          hint={notFound ? 'Confira o endereço ou volte para a lista de médicos.' : 'Verifique a conexão e tente novamente.'}
          action={
            notFound ? undefined : (
              <Button variant="secondary" onClick={() => void doctorQuery.refetch()}>
                Tentar novamente
              </Button>
            )
          }
        />
      </PageContainer>
    );
  }

  const doctor = doctorQuery.data;
  const subtitle = [doctor.crm ? crmLabel(doctor) : null, doctor.specialty].filter(Boolean).join(' · ');

  return (
    <PageContainer>
      <PageHeader
        title={doctor.name}
        breadcrumb={breadcrumb}
        description={subtitle || undefined}
        actions={
          <div className="flex items-center gap-sm">
            <AbcBadge doctor={doctor} />
            {!doctor.isActive && <Chip tone="inactive">Inativo</Chip>}
            <Button variant="secondary" onClick={() => setEditing(true)}>
              Editar
            </Button>
          </div>
        }
      />

      <DoctorDetails doctor={doctor} />

      <DoctorRevenueSection doctorId={doctor.id} onEdit={() => setEditing(true)} />

      <DoctorTimeline doctorId={doctor.id} />

      {editing && (
        <DoctorModal doctor={doctor} assignees={responsibles} onClose={() => setEditing(false)} />
      )}
    </PageContainer>
  );
}

/**
 * Faturamento no LIS, últimos 12 meses (PAGES.md §22b, CRMLAB-198 · D-336 item 6). O vínculo é
 * pelo CRM + UF do cadastro; sem eles, a seção explica e oferece editar.
 */
function DoctorRevenueSection({ doctorId, onEdit }: { doctorId: string; onEdit: () => void }) {
  const { data } = useQuery({
    queryKey: queryKeys.doctorRevenue(doctorId),
    queryFn: () => doctorsApi.revenue(doctorId),
  });
  if (!data) return null;
  if (!data.matched) {
    return (
      <section aria-label="Faturamento (LIS)" className="rounded-lg border border-neutral-200 bg-surface p-lg">
        <h2 className="m-0 mb-md font-heading text-label font-semibold text-text">Faturamento (LIS)</h2>
        <div className="flex flex-wrap items-center justify-between gap-md">
          <p className="m-0 text-caption text-neutral-600">
            Sem número e UF do conselho no cadastro: o faturamento do LIS é ligado ao médico pelo conselho, número e UF.
          </p>
          <Button variant="secondary" size="sm" onClick={onEdit}>
            Editar
          </Button>
        </div>
      </section>
    );
  }
  return (
    <DetailSection
      title="Faturamento (LIS) — últimos 12 meses"
      fields={[
        ['Requisições', String(data.requisitionCount)],
        ['Em requisição', <MoneyDisplay key="req" value={data.requisitionValue} />],
        ['Recebido', <MoneyDisplay key="paid" value={data.paidValue} emphasis />],
      ]}
    >
      <p className="m-0 mt-md text-caption text-neutral-600">
        {data.lastRequisitionOn
          ? `Última requisição em ${formatIsoDay(data.lastRequisitionOn)}. `
          : 'Nenhuma requisição deste médico no LIS. '}
        Base da curva ABC: valor em requisição em 12 meses.
      </p>
    </DetailSection>
  );
}

type DetailField = [string, ReactNode];

function DetailSection({ title, fields, children }: { title: string; fields: DetailField[]; children?: ReactNode }) {
  const filled = fields.filter(([, value]) => value !== null && value !== undefined && value !== '');
  return (
    <section aria-label={title} className="rounded-lg border border-neutral-200 bg-surface p-lg">
      <h2 className="m-0 mb-md font-heading text-label font-semibold text-text">{title}</h2>
      {filled.length === 0 && !children ? (
        <p className="m-0 text-caption text-neutral-600">Não informado</p>
      ) : (
        <>
          {filled.length > 0 && (
            <dl className="m-0 grid grid-cols-1 gap-md sm:grid-cols-2 lg:grid-cols-3">
              {filled.map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-caption text-neutral-600">{label}</dt>
                  <dd className="m-0 whitespace-pre-wrap break-words font-body text-body text-text">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {children}
        </>
      )}
    </section>
  );
}

/** Dados do cadastro em seções (PAGES.md §22b, CRMLAB-188 · D-328). */
function DoctorDetails({ doctor }: { doctor: Doctor }) {
  const address = structuredAddress(doctor);
  const privateLabel =
    doctor.acceptsPrivate === null && doctor.monthlyPrivateConsultations === null
      ? null
      : acceptsPrivateLabel(doctor.acceptsPrivate);

  return (
    <div className="grid grid-cols-1 gap-md lg:grid-cols-2">
      <DetailSection
        title="Dados do médico"
        fields={[
          ['Especialidade', doctor.specialty],
          ['Aniversário', formatBirthday(doctor.birthDay, doctor.birthMonth, doctor.birthYear)],
          ['Telefone/WhatsApp', doctor.phone ? <PhoneWithWhatsApp phone={doctor.phone} label={doctor.name} /> : null],
          ['E-mail', doctor.email],
          ['Responsável pela carteira', doctor.responsible?.name ?? null],
          ['Observações', doctor.notes],
        ]}
      />
      <DetailSection
        title="Clínica"
        fields={[
          ['Clínica/consultório', doctor.clinic],
          ['Atende particular', privateLabel],
          ['Consultas/mês', doctor.monthlyConsultations],
          ['Particulares/mês', doctor.monthlyPrivateConsultations],
          ['Valor da consulta', formatFee(doctor.consultationFee)],
        ]}
      />
      <DetailSection
        title="Horário para representante"
        fields={[
          [
            'Faixas',
            doctor.visitHours.length > 0 ? (
              <ul className="m-0 list-none p-0">
                {doctor.visitHours.map((entry) => (
                  <li key={`${entry.weekdays.join('')}-${entry.start}-${entry.end}`} className="tabular-nums">
                    {formatVisitHours(entry)}
                  </li>
                ))}
              </ul>
            ) : null,
          ],
          ['Observação de horário', doctor.visitPreference],
        ]}
      />
      <DetailSection
        title="Parceria"
        fields={[
          ['Parceiro', doctor.isPartner ? 'Sim' : null],
          ['Parceiro desde', doctor.partnerSince ? formatIsoDay(doctor.partnerSince) : null],
          ['Anotações', doctor.partnershipNotes],
        ]}
      />
      <DetailSection
        title="Endereço"
        fields={[['Endereço', address ? address.join('\n') : doctor.address]]}
      />
      <DetailSection
        title="Secretária"
        fields={[
          ['Nome', doctor.secretaryName],
          [
            'Aniversário',
            formatBirthday(doctor.secretaryBirthDay, doctor.secretaryBirthMonth, doctor.secretaryBirthYear),
          ],
          [
            'Telefone/WhatsApp',
            doctor.secretaryPhone ? (
              <PhoneWithWhatsApp phone={doctor.secretaryPhone} label={doctor.secretaryName ?? 'secretária'} />
            ) : null,
          ],
          ['Anotações', doctor.secretaryNotes],
        ]}
      />
    </div>
  );
}

function DoctorTimeline({ doctorId }: { doctorId: string }) {
  const queryClient = useQueryClient();
  const handleApiError = useApiErrorHandler();
  const { toast } = useToast();
  const [modal, setModal] = useState<InteractionModalState>(null);
  const [filter, setFilter] = useState<FeedFilterValue>('tudo');

  const timelineQuery = useInfiniteQuery({
    queryKey: queryKeys.doctorTimelineFiltered(doctorId, filter),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      doctorsApi.timeline(doctorId, {
        limit: PAGE_SIZE,
        ...(pageParam ? { cursor: pageParam } : {}),
        ...(filter !== 'tudo' ? { types: [filter] } : {}),
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  const remove = useMutation({
    mutationFn: (interactionId: string) => doctorsApi.deleteInteraction(doctorId, interactionId),
    onSuccess: () => {
      toast('Registro excluído', { tone: 'positive' });
      void queryClient.invalidateQueries({ queryKey: queryKeys.doctorTimeline(doctorId) });
    },
    onError: handleApiError,
  });

  const items = timelineQuery.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <section aria-labelledby="doctor-timeline-heading" className="flex flex-col gap-md">
      <div className="flex flex-wrap items-center justify-between gap-md">
        <h2 id="doctor-timeline-heading" className="m-0 font-heading text-section text-text">
          Linha do tempo
        </h2>
        <Button variant="primary" onClick={() => setModal({ kind: 'new' })}>
          + Registrar interação
        </Button>
      </div>

      <FeedFilter value={filter} onChange={setFilter} />

      {timelineQuery.isLoading ? (
        <p className="m-0 font-body text-body text-neutral-600">Carregando linha do tempo...</p>
      ) : timelineQuery.isError ? (
        <EmptyState
          message="Não foi possível carregar a linha do tempo"
          hint="Verifique a conexão e tente novamente."
          action={
            <Button variant="secondary" onClick={() => void timelineQuery.refetch()}>
              Tentar novamente
            </Button>
          }
        />
      ) : items.length === 0 ? (
        filter === 'tudo' ? (
          <EmptyState
            message="Nenhuma interação ainda"
            hint="As visitas da Agenda aparecem aqui. Ligações, e-mails e mensagens você registra pelo botão acima."
          />
        ) : (
          <EmptyState message="Nada deste tipo" hint="Escolha outro filtro ou volte para Tudo." />
        )
      ) : (
        <>
          <ol className="m-0 flex list-none flex-col gap-sm p-0" data-testid="doctor-timeline">
            {items.map((item) => (
              <li
                key={`${item.kind}:${item.id}`}
                className="flex flex-col gap-xs rounded-md border border-neutral-300 bg-neutral-100 px-md py-sm"
              >
                <TimelineItem
                  item={item}
                  doctorId={doctorId}
                  onEdit={(interaction) => setModal({ kind: 'edit', interaction })}
                  onDelete={(interaction) => {
                    if (!window.confirm('Excluir este registro? Não dá para desfazer.')) return;
                    remove.mutate(interaction.id);
                  }}
                  deleting={remove.isPending && remove.variables === item.id}
                />
                <FeedComments item={item} doctorId={doctorId} />
              </li>
            ))}
          </ol>
          {timelineQuery.hasNextPage && (
            <div className="flex justify-center">
              <Button
                variant="secondary"
                onClick={() => void timelineQuery.fetchNextPage()}
                loading={timelineQuery.isFetchingNextPage}
              >
                Carregar mais
              </Button>
            </div>
          )}
        </>
      )}

      {modal && (
        <InteractionModal
          doctorId={doctorId}
          interaction={modal.kind === 'edit' ? modal.interaction : undefined}
          onClose={() => setModal(null)}
        />
      )}
    </section>
  );
}

interface TimelineItemProps {
  item: DoctorTimelineItem;
  doctorId: string;
  onEdit: (interaction: DoctorTimelineInteraction) => void;
  onDelete: (interaction: DoctorTimelineInteraction) => void;
  deleting: boolean;
}

/** Uma espécie, um corpo — o `switch` é em `kind`. */
function TimelineItem({ item, doctorId, onEdit, onDelete, deleting }: TimelineItemProps) {
  switch (item.kind) {
    case 'visit':
      return <VisitFeedItem visit={item} doctorId={doctorId} />;
    case 'interaction':
      return <InteractionItem interaction={item} onEdit={onEdit} onDelete={onDelete} deleting={deleting} />;
    default: {
      const never: never = item;
      return never;
    }
  }
}

interface InteractionItemProps {
  interaction: DoctorTimelineInteraction;
  onEdit: (interaction: DoctorTimelineInteraction) => void;
  onDelete: (interaction: DoctorTimelineInteraction) => void;
  deleting: boolean;
}

function InteractionItem({ interaction, onEdit, onDelete, deleting }: InteractionItemProps) {
  const label = DOCTOR_INTERACTION_TYPE_LABELS[interaction.type];
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div className="flex flex-wrap items-center gap-sm">
          <span className="font-heading text-label font-semibold text-text">
            {interaction.type === 'visita' ? DOCTOR_INTERACTION_VISIT_TITLE : label}
          </span>
          <span className="text-caption tabular-nums text-neutral-600">{formatDateTime(interaction.occurredAt)}</span>
        </div>
        <div className="flex gap-sm">
          <Button variant="secondary" size="sm" onClick={() => onEdit(interaction)} aria-label={`Editar registro de ${label}`}>
            Editar
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onDelete(interaction)}
            loading={deleting}
            aria-label={`Excluir registro de ${label}`}
          >
            Excluir
          </Button>
        </div>
      </div>
      <p className="m-0 whitespace-pre-wrap font-body text-body text-text">{interaction.description}</p>
      <p className="m-0 text-caption text-neutral-600">
        Registrado por {interaction.createdBy?.name ?? 'usuário removido'}
        {interaction.updatedBy ? ` · editado por ${interaction.updatedBy.name}` : ''}
      </p>
    </>
  );
}

interface InteractionModalProps {
  doctorId: string;
  /** Ausente = novo registro. */
  interaction?: DoctorTimelineInteraction;
  onClose: () => void;
}

function InteractionModal({ doctorId, interaction, onClose }: InteractionModalProps) {
  const queryClient = useQueryClient();
  const handleApiError = useApiErrorHandler();
  const { toast } = useToast();
  const isEdit = interaction !== undefined;

  const initial = interaction ? new Date(interaction.occurredAt) : new Date();
  const [type, setType] = useState<DoctorInteractionType>(interaction?.type ?? 'ligacao');
  const [day, setDay] = useState(toDateInput(initial));
  const [time, setTime] = useState(toTimeInput(initial));
  const [description, setDescription] = useState(interaction?.description ?? '');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: (body: CreateDoctorInteractionRequest) =>
      interaction
        ? doctorsApi.updateInteraction(doctorId, interaction.id, body)
        : doctorsApi.createInteraction(doctorId, body),
    onSuccess: () => {
      toast(isEdit ? 'Registro atualizado' : 'Interação registrada', { tone: 'positive' });
      void queryClient.invalidateQueries({ queryKey: queryKeys.doctorTimeline(doctorId) });
      onClose();
    },
    onError: (error) => {
      if (isApiError(error) && error.code === 'VALIDATION_ERROR') {
        const fields = mapFieldErrors(error.details);
        if (Object.keys(fields).length > 0) {
          setFieldErrors(fields);
          return;
        }
      }
      handleApiError(error);
    },
  });

  function handleSubmit(event?: React.FormEvent) {
    event?.preventDefault();
    const occurredAt = fromDateTimeInputs(day, time);
    // Mesma regra do servidor (D-261), só para não gastar a ida: o backend valida de novo.
    const errors: Record<string, string> = {};
    if (occurredAt === null) errors.occurredAt = 'Informe a data e a hora';
    if (description.trim().length === 0) errors.description = 'Descreva a interação';
    if (occurredAt === null || Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    save.mutate({ type, occurredAt, description: description.trim() });
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={isEdit ? 'Editar registro' : 'Registrar interação'}
      footer={
        <div className="ml-auto flex gap-md">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={() => handleSubmit()} loading={save.isPending}>
            {isEdit ? 'Salvar' : 'Registrar'}
          </Button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-md md:grid-cols-3" noValidate>
        <Select
          label="Tipo"
          value={type}
          onChange={(e) => setType(e.target.value as DoctorInteractionType)}
          options={DOCTOR_INTERACTION_TYPES.map((value) => ({ value, label: DOCTOR_INTERACTION_TYPE_LABELS[value] }))}
          error={fieldErrors.type}
        />
        <Input
          label="Data"
          type="date"
          value={day}
          onChange={(e) => setDay(e.target.value)}
          error={fieldErrors.occurredAt}
        />
        <Input label="Hora" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        <div className="md:col-span-3">
          <TextArea
            label="Descrição"
            placeholder="Ex.: ligou para confirmar a visita de terça"
            value={description}
            maxLength={DOCTOR_INTERACTION_DESCRIPTION_MAX_LENGTH}
            onChange={(e) => {
              setDescription(e.target.value);
              if (fieldErrors.description) setFieldErrors(({ description: _removed, ...rest }) => rest);
            }}
            error={fieldErrors.description}
            rows={4}
          />
        </div>
      </form>
    </Modal>
  );
}
