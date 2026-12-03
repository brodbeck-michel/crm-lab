/**
 * PatientService — SERVICES.md §12 (Onda 6, D-059..D-063).
 *
 * Dono da tabela `patients` e da coluna `conversations.patient_id`.
 *
 * ============================================================================
 * DUAS CAMADAS DE RECORTE, NAO UMA
 * ============================================================================
 * O RLS (`db.withTenant`) resolve o isolamento ENTRE laboratorios. Quem, DENTRO
 * do laboratorio, enxerga qual paciente e regra de negocio e mora aqui (D-060):
 *
 *   atendente  -> pacientes com AO MENOS UMA conversa dele ou na fila livre
 *   gestor/adm -> todos os pacientes do laboratorio
 *
 * Paciente fora da visibilidade responde `NOT_FOUND`, nunca `FORBIDDEN`: 403
 * confirmaria que aquele id existe (CLAUDE.md regra 8).
 *
 * O recorte NAO para na porta da ficha: `conversationCount`, `proposalCount`,
 * `lastInteractionAt` e as entradas da timeline usam o MESMO filtro. Sem isso a
 * ficha seria um caminho lateral para o atendente ler a conversa de outro
 * atendente — dois usuarios verem numeros diferentes na mesma ficha e o
 * comportamento correto.
 *
 * ============================================================================
 * OS DOIS CAMINHOS DE LGPD
 * ============================================================================
 * `exportData` (D-062) e o UNICO metodo que ignora o recorte por papel — e por
 * isso e `admin`: exportacao filtrada pela visibilidade de quem clicou seria
 * uma resposta INCOMPLETA a um pedido de titular, pior do que negar. A defesa e
 * papel + auditoria.
 *
 * `anonymize` (D-063) roda tudo em UMA transacao e e idempotente. Escreve nas
 * colunas denormalizadas de `conversations` — a unica escrita deste service
 * fora da sua tabela, excecao de ownership registrada em SERVICES.md §12:
 * enquanto essas colunas existirem elas sao copia da IDENTIDADE do paciente, e
 * o dono da identidade e este service. Nao passa pelo ConversationService
 * porque a escrita precisa estar na mesma transacao da anonimizacao.
 */
import type {
  AnonymizePatientRequest,
  AnonymizePatientResponse,
  CreatePatientRequest,
  GetPatientTimelineDayQuery,
  GetPatientTimelineDayResponse,
  InactivatePatientRequest,
  ListPatientTimelineDaysQuery,
  ListPatientTimelineDaysResponse,
  ListPatientTimelineQuery,
  ListPatientTimelineResponse,
  ListPatientsQuery,
  ListPatientsResponse,
  PaginationMeta,
  PatientDetail,
  PatientExport,
  ReactivatePatientRequest,
  UpdatePatientRequest,
} from '@crm-lab/shared';
import { PATIENT_TIMELINE_DAY_MAX_ENTRIES, normalizeBrazilianPhone } from '@crm-lab/shared';
import type { TenantContext } from '../http/context.js';
import { BusinessError, notFound } from '../http/errors.js';
import {
  isPatientSortBy,
  isUniqueViolation,
  phoneDigits,
  type PatientListCriteria,
  type PatientRepository,
  type PatientSortBy,
  type PatientTimelineCriteria,
  type PatientUpdate,
  type PatientVisibility,
  type SortOrder,
} from '../repositories/patient.repository.js';
import type { AuditService } from './audit.service.js';

export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;
export const DEFAULT_TIMELINE_LIMIT = 50;
export const MAX_TIMELINE_LIMIT = 100;
/** Timeline por dia (D-341): `limit` conta DIAS. */
export const DEFAULT_TIMELINE_DAYS_LIMIT = 30;
export const MAX_TIMELINE_DAYS_LIMIT = 100;

/**
 * Teto de `page`. Sem ele, `?page=9007199254740991&limit=100` faz o `COUNT(*)`
 * completo e um scan com OFFSET absurdo — trabalho caro no banco por um
 * parametro de query. Com o teto de `limit` em 100, 10.000 paginas cobrem
 * 1.000.000 de linhas: muito alem de qualquer navegacao real, e o excedente e
 * grampeado (nao e erro) para seguir a mesma convencao do resto do clamp.
 */
export const MAX_PAGE = 10_000;

export const DEFAULT_SORT_BY: PatientSortBy = 'lastInteractionAt';
export const DEFAULT_ORDER: SortOrder = 'desc';

function isSupervisor(ctx: TenantContext): boolean {
  return ctx.role === 'manager' || ctx.role === 'admin';
}

/** Papel -> recorte. `null` = ve tudo do laboratorio. */
export function visibilityOf(ctx: TenantContext): PatientVisibility {
  return { visibleTo: isSupervisor(ctx) ? null : ctx.userId };
}

/**
 * Recorte de LEITURA da ficha (D-273): o de `visibilityOf` mais as conversas
 * encerradas de qualquer atendente — quem le a encerrada no atendimento abre
 * a ficha do paciente dela. Editar/inativar seguem `visibilityOf`.
 */
export function readVisibilityOf(ctx: TenantContext): PatientVisibility {
  return { ...visibilityOf(ctx), closedConversations: true };
}

/**
 * Telefone digitado a mao -> o mesmo formato que o webhook grava (D-106).
 * Mesma logica de `toE164` em conversation.service.ts — sem isto o dedupe
 * criaria um segundo cadastro para o paciente que ja fala pelo WhatsApp.
 */
function toE164(phone: string): string {
  const digits = phoneDigits(phone);
  return digits.length <= 11 ? `+55${digits}` : `+${digits}`;
}

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(Number(value))) return fallback;
  return Math.min(Math.max(Math.trunc(Number(value)), min), max);
}

function paginationOf(page: number, limit: number, total: number): PaginationMeta {
  return { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) };
}

export interface PatientServiceDeps {
  patients: PatientRepository;
  audit: AuditService;
  /** Fuso IANA do laboratorio (`businessHours.timezone`) — agrupa a timeline por dia (D-341). */
  timezoneOf: (tenantId: string) => Promise<string>;
}

export class PatientService {
  private readonly repository: PatientRepository;
  private readonly audit: AuditService;
  private readonly timezoneOf: (tenantId: string) => Promise<string>;

  constructor(deps: PatientServiceDeps) {
    this.repository = deps.patients;
    this.audit = deps.audit;
    this.timezoneOf = deps.timezoneOf;
  }

  async list(ctx: TenantContext, filters: ListPatientsQuery = {}): Promise<ListPatientsResponse> {
    const criteria = this.toListCriteria(ctx, filters);
    const page = await this.repository.list(ctx.tenantId, criteria);
    return {
      patients: page.rows,
      pagination: paginationOf(criteria.page, criteria.limit, page.total),
    };
  }

  /**
   * Cadastro a mao do contato (CRMLAB-121, D-287) — qualquer papel de
   * laboratorio. O telefone sai no formato da Nova conversa
   * (`normalizeBrazilianPhone`, E.164), e quando o contato escrever o webhook
   * o acha pelo `upsertPatientByPhone`, com ou sem o nono digito.
   *
   * Telefone ja cadastrado -> 409 `phone_already_in_use`, nunca dois cadastros
   * (D-106). `patientId` so vai junto quando quem pediu ENXERGA o existente —
   * senao o 409 viraria caminho lateral para a ficha de outra atendente.
   */
  async create(ctx: TenantContext, dto: CreatePatientRequest): Promise<PatientDetail> {
    const phone = normalizeBrazilianPhone(dto.phone);
    if (phone === null) {
      throw new BusinessError('VALIDATION_ERROR', {
        fields: { phone: 'Telefone invalido: informe DDD + numero' },
      });
    }
    const result = await this.repository.create(
      ctx.tenantId,
      {
        phone,
        name: dto.name,
        email: dto.email ?? null,
        document: dto.document ?? null,
      },
      visibilityOf(ctx),
    );
    if (!result.patient) {
      // Numero que ja chegou SEM nome (webhook/Nova conversa) e quem cadastra
      // pode edita-lo: o cadastro completa os campos vazios em vez de perder o
      // nome digitado num 409 (D-293). Nunca sobrescreve o que ja existe.
      const completed =
        result.existingId !== null
          ? await this.completeNameless(ctx, result.existingId, dto)
          : null;
      if (completed) return completed;
      const visible =
        result.existingId !== null
          ? await this.repository.findDetail(ctx.tenantId, result.existingId, readVisibilityOf(ctx))
          : null;
      throw new BusinessError('CONFLICT', {
        reason: 'phone_already_in_use',
        ...(visible ? { patientId: visible.id } : {}),
      });
    }
    await this.audit.record(ctx, {
      action: 'create_patient',
      entityType: 'patient',
      entityId: result.patient.id,
      newValues: { name: result.patient.name, phone: result.patient.phone },
    });
    return result.patient;
  }

  /**
   * D-293: cadastro sem nome (so o telefone) e editavel por quem pede ganha
   * nome — e e-mail/CPF quando vazios — pelo mesmo `update` do PATCH (audita
   * `update_patient` e propaga o nome as conversas, D-292). `null` = segue o 409.
   */
  private async completeNameless(
    ctx: TenantContext,
    id: string,
    dto: CreatePatientRequest,
  ): Promise<PatientDetail | null> {
    const existing = await this.repository.findDetail(ctx.tenantId, id, visibilityOf(ctx));
    if (!existing || existing.anonymizedAt !== null) return null;
    if (existing.name !== null && existing.name.trim() !== '') return null;
    const fill: UpdatePatientRequest = { name: dto.name };
    if (existing.email === null && dto.email) fill.email = dto.email;
    if (existing.document === null && dto.document) fill.document = dto.document;
    return this.update(ctx, id, fill);
  }

  /**
   * Inexistente, de outro tenant OU fora da visibilidade => o MESMO 404.
   * Leitura: inclui o paciente de conversa encerrada de outra atendente (D-273).
   */
  async getById(ctx: TenantContext, id: string): Promise<PatientDetail> {
    const patient = await this.repository.findDetail(ctx.tenantId, id, readVisibilityOf(ctx));
    if (!patient) throw notFound({ resource: 'patient', id });
    return patient;
  }

  /** Recorte de escrita: o de antes do D-273 (so pela encerrada alheia, 404). */
  private async getForWrite(ctx: TenantContext, id: string): Promise<PatientDetail> {
    const patient = await this.repository.findDetail(ctx.tenantId, id, visibilityOf(ctx));
    if (!patient) throw notFound({ resource: 'patient', id });
    return patient;
  }

  /**
   * PATCH parcial. Qualquer papel de laboratorio que ENXERGUE o paciente edita
   * (a ficha e a tela de trabalho do atendente).
   *
   * Telefone/e-mail de `conversations` ficam como o canal informou (D-059); o
   * nome editado chega a todas as conversas do paciente (D-292).
   */
  async update(
    ctx: TenantContext,
    id: string,
    dto: UpdatePatientRequest,
  ): Promise<PatientDetail> {
    const current = await this.getForWrite(ctx, id);
    if (current.anonymizedAt !== null) {
      // Reabrir o cadastro apagado desfaria a anonimizacao (D-063).
      throw new BusinessError('CONFLICT', { reason: 'patient_anonymized' });
    }

    // D-106: mesmo formato que o webhook grava — sem isto o dedupe por
    // telefone erraria (ver `toE164` de conversation.service.ts).
    const normalizedDto: UpdatePatientRequest =
      dto.phone === undefined ? dto : { ...dto, phone: toE164(dto.phone) };

    const patch: PatientUpdate = {};
    const oldValues: Record<string, unknown> = {};
    const newValues: Record<string, unknown> = {};

    for (const key of Object.keys(normalizedDto) as Array<keyof UpdatePatientRequest>) {
      const next = normalizedDto[key];
      if (next === undefined) continue;
      const previous = current[key];
      // Auditoria so dos campos que MUDARAM (contrato de §2c).
      if (!sameValue(previous, next)) {
        oldValues[key] = previous;
        newValues[key] = next;
      }
      assignPatch(patch, key, next);
    }

    let updated: PatientDetail | null;
    try {
      updated = await this.repository.update(ctx.tenantId, id, patch, visibilityOf(ctx));
    } catch (err) {
      // Numero ja usado por outro paciente do tenant — nunca funde cadastros (D-106).
      if (isUniqueViolation(err)) {
        throw new BusinessError('CONFLICT', { reason: 'phone_already_in_use' });
      }
      throw err;
    }
    if (!updated) throw notFound({ resource: 'patient', id });

    if (Object.keys(newValues).length > 0) {
      await this.audit.record(ctx, {
        action: 'update_patient',
        entityType: 'patient',
        entityId: id,
        oldValues,
        newValues,
      });
    }
    return updated;
  }

  async timeline(
    ctx: TenantContext,
    id: string,
    query: ListPatientTimelineQuery = {},
  ): Promise<ListPatientTimelineResponse> {
    // 404 antes de qualquer leitura de historico: sem isso a timeline seria um
    // oraculo de existencia para paciente que o solicitante nao enxerga.
    await this.getById(ctx, id);

    const criteria: PatientTimelineCriteria = {
      ...readVisibilityOf(ctx),
      ...(query.kind !== undefined ? { kind: query.kind } : {}),
      page: clampInt(query.page, DEFAULT_PAGE, 1, MAX_PAGE),
      limit: clampInt(query.limit, DEFAULT_TIMELINE_LIMIT, 1, MAX_TIMELINE_LIMIT),
      order: query.order === 'asc' ? 'asc' : DEFAULT_ORDER,
    };
    const page = await this.repository.timeline(ctx.tenantId, id, criteria);
    return {
      entries: page.entries,
      pagination: paginationOf(criteria.page, criteria.limit, page.total),
    };
  }

  /**
   * Dias com interacao (CRMLAB-203, D-341). Mesmo 404 e mesmo recorte de
   * `timeline`; o dia e o do fuso do laboratorio.
   */
  async timelineDays(
    ctx: TenantContext,
    id: string,
    query: ListPatientTimelineDaysQuery = {},
  ): Promise<ListPatientTimelineDaysResponse> {
    await this.getById(ctx, id);
    const timezone = await this.timezoneOf(ctx.tenantId);
    const page = clampInt(query.page, DEFAULT_PAGE, 1, MAX_PAGE);
    const limit = clampInt(query.limit, DEFAULT_TIMELINE_DAYS_LIMIT, 1, MAX_TIMELINE_DAYS_LIMIT);
    const result = await this.repository.timelineDays(ctx.tenantId, id, {
      ...readVisibilityOf(ctx),
      ...(query.kind !== undefined ? { kind: query.kind } : {}),
      page,
      limit,
      order: query.order === 'asc' ? 'asc' : DEFAULT_ORDER,
      timezone,
    });
    return { days: result.days, timezone, pagination: paginationOf(page, limit, result.total) };
  }

  /**
   * Entradas de um dia local (CRMLAB-203, D-341), com o `Message` completo.
   * `day` chega validado (`YYYY-MM-DD` e data real) pela rota.
   */
  async timelineDay(
    ctx: TenantContext,
    id: string,
    day: string,
    query: GetPatientTimelineDayQuery = {},
  ): Promise<GetPatientTimelineDayResponse> {
    await this.getById(ctx, id);
    const timezone = await this.timezoneOf(ctx.tenantId);
    const result = await this.repository.timelineDay(ctx.tenantId, id, {
      ...readVisibilityOf(ctx),
      ...(query.kind !== undefined ? { kind: query.kind } : {}),
      order: query.order === 'desc' ? 'desc' : 'asc',
      timezone,
      day,
      maxEntries: PATIENT_TIMELINE_DAY_MAX_ENTRIES,
    });
    return { day, entries: result.entries, truncated: result.truncated };
  }

  /**
   * Dump do titular (D-062). `admin` — a checagem vive aqui tambem, nao so no
   * `requireRoles` da rota ("a UI esconde, o servidor recusa").
   *
   * SEM recorte por papel de proposito, e por isso mesmo auditado.
   */
  async exportData(ctx: TenantContext, id: string): Promise<PatientExport> {
    this.assertAdmin(ctx);
    const patient = await this.repository.findAnyById(ctx.tenantId, id);
    if (!patient) throw notFound({ resource: 'patient', id });

    const dump = await this.repository.exportData(ctx.tenantId, patient);
    // SECURITY.md exige registro da exportacao — ela junta num arquivo so tudo
    // que o laboratorio tem sobre a pessoa.
    await this.audit.record(ctx, {
      action: 'export_patient_data',
      entityType: 'patient',
      entityId: id,
      newValues: {
        conversations: dump.conversations.length,
        proposals: dump.proposals.length,
      },
    });
    return dump;
  }

  /**
   * Apagamento a pedido do titular (D-063). NAO deleta linha: anonimiza.
   *
   * Idempotente: repetir devolve 200 com o mesmo estado e
   * `conversationsAffected: 0`. Repetir o pedido do titular nao e conflito, e
   * um erro aqui empurraria o operador a procurar outro caminho.
   */
  async anonymize(
    ctx: TenantContext,
    id: string,
    dto: AnonymizePatientRequest,
  ): Promise<AnonymizePatientResponse> {
    this.assertAdmin(ctx);
    const existing = await this.repository.findAnyById(ctx.tenantId, id);
    if (!existing) throw notFound({ resource: 'patient', id });

    const result = await this.repository.anonymize(ctx.tenantId, id);
    if (!result) throw notFound({ resource: 'patient', id });

    if (result.changed) {
      // SO o motivo. Gravar os valores antigos seria desfazer a anonimizacao
      // em outra tabela (D-063).
      await this.audit.record(ctx, {
        action: 'anonymize_patient',
        entityType: 'patient',
        entityId: id,
        newValues: { reason: dto.reason },
      });
    }

    return {
      patient: result.patient,
      conversationsAffected: result.conversationsAffected,
    };
  }

  /**
   * Inativacao (D-132/CRMLAB-11). Qualquer papel que enxergue o paciente pode
   * inativar — nao e acao restrita a admin, ao contrario do bloco LGPD.
   *
   * Idempotente: paciente ja inativo devolve o mesmo estado sem novo audit
   * log (mesmo principio de `anonymize`).
   */
  async inactivate(
    ctx: TenantContext,
    id: string,
    dto: InactivatePatientRequest,
  ): Promise<PatientDetail> {
    const current = await this.getForWrite(ctx, id);
    if (current.anonymizedAt !== null) {
      throw new BusinessError('CONFLICT', { reason: 'patient_anonymized' });
    }

    const result = await this.repository.inactivate(ctx.tenantId, id, dto.reason, visibilityOf(ctx));
    if (!result) throw notFound({ resource: 'patient', id });

    if (result.changed) {
      await this.audit.record(ctx, {
        action: 'inactivate_patient',
        entityType: 'patient',
        entityId: id,
        newValues: { reason: dto.reason },
      });
    }
    return result.patient;
  }

  /**
   * Reativacao (D-132/CRMLAB-11). Exige justificativa igual a inativacao —
   * ela vai so para o audit log, a linha nao guarda o motivo (D-132).
   */
  async reactivate(
    ctx: TenantContext,
    id: string,
    dto: ReactivatePatientRequest,
  ): Promise<PatientDetail> {
    const current = await this.getForWrite(ctx, id);
    if (current.anonymizedAt !== null) {
      throw new BusinessError('CONFLICT', { reason: 'patient_anonymized' });
    }

    const result = await this.repository.reactivate(ctx.tenantId, id, visibilityOf(ctx));
    if (!result) throw notFound({ resource: 'patient', id });

    if (result.changed) {
      await this.audit.record(ctx, {
        action: 'reactivate_patient',
        entityType: 'patient',
        entityId: id,
        newValues: { reason: dto.reason },
      });
    }
    return result.patient;
  }

  // -------------------------------------------------------------------------
  // internos
  // -------------------------------------------------------------------------

  private assertAdmin(ctx: TenantContext): void {
    if (ctx.role !== 'admin') {
      throw new BusinessError('FORBIDDEN', { requiredRoles: ['admin'] });
    }
  }

  private toListCriteria(ctx: TenantContext, filters: ListPatientsQuery): PatientListCriteria {
    const sortBy =
      filters.sortBy !== undefined && isPatientSortBy(filters.sortBy)
        ? filters.sortBy
        : DEFAULT_SORT_BY;
    const search = filters.search?.trim();
    return {
      ...visibilityOf(ctx),
      ...(search !== undefined && search.length > 0 ? { search } : {}),
      page: clampInt(filters.page, DEFAULT_PAGE, 1, MAX_PAGE),
      limit: clampInt(filters.limit, DEFAULT_LIMIT, 1, MAX_LIMIT),
      sortBy,
      order: filters.order === 'asc' ? 'asc' : DEFAULT_ORDER,
      includeInactive: filters.includeInactive === true,
    };
  }
}

/** Comparacao estrutural rasa — `tags`/`customFields` sao array/objeto. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => item === b[i]);
  }
  if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) {
    const left = a as Record<string, unknown>;
    const right = b as Record<string, unknown>;
    const keys = Object.keys(left);
    if (keys.length !== Object.keys(right).length) return false;
    return keys.every((key) => left[key] === right[key]);
  }
  return false;
}

/** Copia um campo do DTO para o patch preservando o tipo de cada chave. */
function assignPatch(
  patch: PatientUpdate,
  key: keyof UpdatePatientRequest,
  value: NonNullable<UpdatePatientRequest[keyof UpdatePatientRequest]> | null,
): void {
  switch (key) {
    case 'tags':
      if (Array.isArray(value)) patch.tags = value as string[];
      break;
    case 'customFields':
      if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        patch.customFields = value as Record<string, string>;
      }
      break;
    case 'phone':
      // Nunca null (D-106) — o schema ja recusa `phone: null` antes de chegar aqui.
      if (typeof value === 'string') patch.phone = value;
      break;
    default:
      patch[key] = typeof value === 'string' || value === null ? value : null;
  }
}
