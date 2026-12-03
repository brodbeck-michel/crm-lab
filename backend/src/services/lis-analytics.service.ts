/**
 * LisAnalyticsService — SERVICES.md §20 (Onda 9). Só leitura, como
 * `AnalyticsService` (§9) e `OperationService` (§14). Repositório
 * `lis-analytics.repository.ts` concentra o SQL.
 */
import type {
  LisBudgetAgeBand,
  LisBudgetsFilters,
  LisBudgetsSummary,
  LisBudgetsSummaryQuery,
  LisDoctorRevenueQuery,
  LisDoctorRevenueResponse,
  LisIssuedTotals,
  ListLisBudgetsQuery,
  ListLisBudgetsResponse,
  ListPendingLisBudgetsQuery,
  ListPendingLisBudgetsResponse,
  PendingLisBudgetsSummary,
  PendingLisBudgetsSummaryQuery,
} from '@crm-lab/shared';
import { LIS_BUDGET_AGE_BANDS } from '@crm-lab/shared';
import type { DbClient } from '../db/types.js';
import type { TenantContext } from '../http/context.js';
import { BusinessError } from '../http/errors.js';
import type { CacheService } from '../lib/cache.js';
import { average, percent, resolvePeriod, toMoney } from './analytics.service.js';
import * as lisAnalyticsRepo from '../repositories/lis-analytics.repository.js';
import { getDoctorRevenue } from '../repositories/lis-doctor-revenue.repository.js';

export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;
export const MAX_PAGE = 10_000;

/** Amostra mínima para rankings qualitativos (BUSINESS_RULES.md §11.5). */
export const MIN_ORC_RANKING = 20;

/** TTL do cache de KPIs do LIS — mesmo valor de `AnalyticsService` (§9/§20). */
export const LIS_ANALYTICS_CACHE_TTL_SECONDS = 300;

export const cachePrefix = (tenantId: string): string => `lis:${tenantId}:`;

const MANAGER_ROLES = ['manager', 'admin'] as const;

/**
 * Busca Ativa (CRMLAB-207, D-343): a atendente trabalha a fila de cobrança com a carteira
 * inteira do tenant, como a gestão. Vale para `listPending`, `getPendingSummary` e
 * `getFilters` (o seletor de atendente da tela). O representante fica de fora.
 */
export const ACTIVE_SEARCH_ROLES = ['attendant', 'manager', 'admin'] as const;

export interface LisAnalyticsService {
  list(ctx: TenantContext, query: ListLisBudgetsQuery): Promise<ListLisBudgetsResponse>;
  getSummary(ctx: TenantContext, query: LisBudgetsSummaryQuery): Promise<LisBudgetsSummary>;
  listPending(
    ctx: TenantContext,
    query: ListPendingLisBudgetsQuery,
  ): Promise<ListPendingLisBudgetsResponse>;
  getPendingSummary(
    ctx: TenantContext,
    query: PendingLisBudgetsSummaryQuery,
  ): Promise<PendingLisBudgetsSummary>;
  getFilters(ctx: TenantContext): Promise<LisBudgetsFilters>;
  /** Faturamento por médico solicitante (CRMLAB-198, D-336). Sem cache. */
  getByDoctor(ctx: TenantContext, query: LisDoctorRevenueQuery): Promise<LisDoctorRevenueResponse>;
}

/**
 * "Orçamentos emitidos" no contrato (D-278 item 4): bruto e ticket bruto como
 * eram, mais líquido, desconto (`bruto − líquido`, já abatido o acréscimo) e
 * ticket líquido. Usado também pelo relatório executivo.
 */
export function toIssuedTotals(row: lisAnalyticsRepo.IssuedTotalsRow): LisIssuedTotals {
  const totalValue = toMoney(row.totalValue);
  const netValue = toMoney(row.netValue);
  return {
    count: row.count,
    totalValue,
    averageTicket: average(row.totalValue, row.count),
    netValue,
    discountValue: toMoney(totalValue - netValue),
    netAverageTicket: average(row.netValue, row.count),
  };
}

export interface LisAnalyticsServiceDeps {
  db: DbClient;
  cache: CacheService;
  now?: () => Date;
}

function assertManagerOrAdmin(ctx: TenantContext): void {
  if (ctx.role !== 'manager' && ctx.role !== 'admin') {
    throw new BusinessError('FORBIDDEN', { requiredRoles: [...MANAGER_ROLES] });
  }
}

function assertActiveSearchRole(ctx: TenantContext): void {
  if (!(ACTIVE_SEARCH_ROLES as readonly string[]).includes(ctx.role)) {
    throw new BusinessError('FORBIDDEN', { requiredRoles: [...ACTIVE_SEARCH_ROLES] });
  }
}

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.trunc(value), min), max);
}

function isAgeBand(value: string | undefined): value is LisBudgetAgeBand {
  return value !== undefined && (LIS_BUDGET_AGE_BANDS as readonly string[]).includes(value);
}

/**
 * Recorte da Busca Ativa (D-334): sem nenhuma data, fila inteira; com pelo
 * menos uma, o período resolve como nas outras rotas do LIS.
 */
function pendingFilter(
  query: { attendantId?: string; startDate?: string; endDate?: string },
  today: Date,
): lisAnalyticsRepo.PendingFilter {
  const hasPeriod = Boolean(query.startDate) || Boolean(query.endDate);
  const period = hasPeriod
    ? resolvePeriod({ startDate: query.startDate, endDate: query.endDate }, today)
    : undefined;
  return {
    ...(query.attendantId !== undefined ? { attendantId: query.attendantId } : {}),
    ...(period !== undefined
      ? { period: { startDate: period.startDate, endDate: period.endDate } }
      : {}),
  };
}

export function createLisAnalyticsService(deps: LisAnalyticsServiceDeps): LisAnalyticsService {
  const { db, cache } = deps;
  const now = deps.now ?? ((): Date => new Date());

  const cached = async <T>(key: string, compute: () => Promise<T>): Promise<T> => {
    const hit = await cache.get<T>(key);
    if (hit) return hit;
    const value = await compute();
    await cache.set(key, value, LIS_ANALYTICS_CACHE_TTL_SECONDS);
    return value;
  };

  return {
    async list(ctx: TenantContext, query: ListLisBudgetsQuery): Promise<ListLisBudgetsResponse> {
      assertManagerOrAdmin(ctx);
      const period = resolvePeriod(
        { startDate: query.startDate, endDate: query.endDate },
        now(),
      );
      const criteria: lisAnalyticsRepo.BudgetListCriteria = {
        startDate: period.startDate,
        endDate: period.endDate,
        ...(query.attendantId !== undefined ? { attendantId: query.attendantId } : {}),
        ...(query.insuranceId !== undefined ? { insuranceId: query.insuranceId } : {}),
        ...(query.search !== undefined && query.search.trim().length > 0
          ? { search: query.search.trim() }
          : {}),
        sortBy: query.sortBy ?? 'issuedOn',
        order: query.order ?? 'desc',
        page: clampInt(query.page, DEFAULT_PAGE, 1, MAX_PAGE),
        limit: clampInt(query.limit, DEFAULT_LIMIT, 1, MAX_LIMIT),
      };
      const page = await db.withTenant(ctx.tenantId, (tx) =>
        lisAnalyticsRepo.listBudgets(tx, ctx.tenantId, criteria),
      );
      return {
        budgets: page.rows,
        pagination: {
          page: criteria.page,
          limit: criteria.limit,
          total: page.total,
          totalPages: page.total === 0 ? 0 : Math.ceil(page.total / criteria.limit),
        },
      };
    },

    async getSummary(
      ctx: TenantContext,
      query: LisBudgetsSummaryQuery,
    ): Promise<LisBudgetsSummary> {
      assertManagerOrAdmin(ctx);
      const period = resolvePeriod(
        { startDate: query.startDate, endDate: query.endDate },
        now(),
      );
      const filters: lisAnalyticsRepo.SummaryFilters = {
        startDate: period.startDate,
        endDate: period.endDate,
        ...(query.attendantId !== undefined ? { attendantId: query.attendantId } : {}),
        ...(query.insuranceId !== undefined ? { insuranceId: query.insuranceId } : {}),
      };

      // `v2:` desde o D-278 (campos líquidos no `issued`): o Redis não é limpo no
      // deploy, e o resumo antigo, sem `netValue`, mostraria "Total Orçado" R$ 0,00
      // até o TTL vencer. Ainda sob `cachePrefix`, que o import limpa.
      const key = `${cachePrefix(ctx.tenantId)}v2:summary:${period.startDate}:${period.endDate}:${filters.attendantId ?? '-'}:${filters.insuranceId ?? '-'}`;
      return cached(key, async () => {
        const { issued, requisition, paid, byAttendant, byInsurance } = await db.withTenant(
          ctx.tenantId,
          async (tx) => {
            const [issuedTotals, requisitionTotals, paidTotals, attendantAgg, insuranceAgg] =
              await Promise.all([
                lisAnalyticsRepo.getIssuedTotals(tx, ctx.tenantId, filters),
                lisAnalyticsRepo.getRequisitionTotals(tx, ctx.tenantId, filters),
                lisAnalyticsRepo.getPaidTotals(tx, ctx.tenantId, filters),
                lisAnalyticsRepo.getAttendantAgg(tx, ctx.tenantId, filters),
                lisAnalyticsRepo.getInsuranceAgg(tx, ctx.tenantId, filters),
              ]);
            return {
              issued: issuedTotals,
              requisition: requisitionTotals,
              paid: paidTotals,
              byAttendant: attendantAgg,
              byInsurance: insuranceAgg,
            };
          },
        );

        const qualifies = issued.count >= MIN_ORC_RANKING;
        return {
          period: { startDate: period.startDate, endDate: period.endDate },
          issued: toIssuedTotals(issued),
          requisition: {
            count: requisition.count,
            totalValue: toMoney(requisition.totalValue),
          },
          paid: {
            count: paid.count,
            totalValue: toMoney(paid.totalValue),
            averageTicket: average(paid.totalValue, paid.count),
            // Capado em 100% (BUSINESS_RULES.md §11.5): duas requisicoes de
            // periodos de emissao diferentes podem ser pagas no mesmo mes.
            conversionQty: Math.min(100, percent(paid.count, issued.count)),
          },
          byAttendant: qualifies
            ? [...byAttendant].sort((a, b) => b.paidValue - a.paidValue).slice(0, 6)
            : [],
          // D-122: SEM corte de MIN_ORC_RANKING e SEM top-6 — é relatório de
          // comissão (contábil), não ranking qualitativo. Todo atendente com
          // orçamento no período aparece, mesmo com volume baixo.
          byAttendantDetail: [...byAttendant].sort((a, b) => b.paidValue - a.paidValue),
          byInsurance: qualifies ? byInsurance : [],
        };
      });
    },

    async getByDoctor(
      ctx: TenantContext,
      query: LisDoctorRevenueQuery,
    ): Promise<LisDoctorRevenueResponse> {
      assertManagerOrAdmin(ctx);
      const period = resolvePeriod({ startDate: query.startDate, endDate: query.endDate }, now());
      // Sem cache (D-336 item 4): o vínculo depende de `doctors`, que o import não invalida.
      const rows = await db.withTenant(ctx.tenantId, (tx) =>
        getDoctorRevenue(tx, ctx.tenantId, {
          startDate: period.startDate,
          endDate: period.endDate,
          ...(query.attendantId !== undefined ? { attendantId: query.attendantId } : {}),
          ...(query.insuranceId !== undefined ? { insuranceId: query.insuranceId } : {}),
          ...(query.responsibleId !== undefined ? { responsibleId: query.responsibleId } : {}),
        }),
      );
      const money = rows.map((row) => ({
        ...row,
        requisitionValue: toMoney(row.requisitionValue),
        paidValue: toMoney(row.paidValue),
      }));
      return {
        period: { startDate: period.startDate, endDate: period.endDate },
        rows: money,
        totals: {
          requisitionCount: money.reduce((sum, r) => sum + r.requisitionCount, 0),
          requisitionValue: toMoney(money.reduce((sum, r) => sum + r.requisitionValue, 0)),
          paidCount: money.reduce((sum, r) => sum + r.paidCount, 0),
          paidValue: toMoney(money.reduce((sum, r) => sum + r.paidValue, 0)),
        },
      };
    },

    async listPending(
      ctx: TenantContext,
      query: ListPendingLisBudgetsQuery,
    ): Promise<ListPendingLisBudgetsResponse> {
      assertActiveSearchRole(ctx);
      if (query.ageBand !== undefined && !isAgeBand(query.ageBand)) {
        throw new BusinessError('VALIDATION_ERROR', {
          fields: { ageBand: `Deve ser um de: ${LIS_BUDGET_AGE_BANDS.join(', ')}` },
        });
      }
      const criteria: lisAnalyticsRepo.PendingListCriteria = {
        ...pendingFilter(query, now()),
        ...(query.ageBand !== undefined ? { ageBand: query.ageBand } : {}),
        page: clampInt(query.page, DEFAULT_PAGE, 1, MAX_PAGE),
        limit: clampInt(query.limit, DEFAULT_LIMIT, 1, MAX_LIMIT),
      };
      const page = await db.withTenant(ctx.tenantId, (tx) =>
        lisAnalyticsRepo.listPendingBudgets(tx, ctx.tenantId, criteria),
      );
      return {
        budgets: page.rows,
        pagination: {
          page: criteria.page,
          limit: criteria.limit,
          total: page.total,
          totalPages: page.total === 0 ? 0 : Math.ceil(page.total / criteria.limit),
        },
      };
    },

    async getPendingSummary(
      ctx: TenantContext,
      query: PendingLisBudgetsSummaryQuery,
    ): Promise<PendingLisBudgetsSummary> {
      assertActiveSearchRole(ctx);
      return db.withTenant(ctx.tenantId, (tx) =>
        lisAnalyticsRepo.getPendingSummary(tx, ctx.tenantId, pendingFilter(query, now())),
      );
    },

    async getFilters(ctx: TenantContext): Promise<LisBudgetsFilters> {
      assertActiveSearchRole(ctx);
      return db.withTenant(ctx.tenantId, (tx) => lisAnalyticsRepo.getFilters(tx, ctx.tenantId));
    },
  };
}
