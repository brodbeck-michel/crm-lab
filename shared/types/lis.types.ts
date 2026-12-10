/**
 * Domínio "Orçamentos do LIS" (Onda 9 — fusão CRM Lab + FluxoLab). Espelha
 * `docs/api/API_CONTRACTS.md` §10 (LIS Budgets & Imports) e §12 (Attendants),
 * `docs/database/SCHEMA.md` §24-26.
 *
 * Todos os shapes do domínio (imports, attendants, budgets, commission
 * settings, sales, relatório executivo) vivem neste ÚNICO arquivo — não crie
 * um segundo `lis*.types.ts`.
 */
import type { IsoDate, IsoDateTime, PaginationMeta, PaginationQuery } from './api.types.js';
import type { Message } from './conversation.types.js';

// ---------------------------------------------------------------------------
// LIS Imports (API_CONTRACTS.md §10.1)
// ---------------------------------------------------------------------------

export type LisImportKind = 'import' | 'purge' | 'sync';
export type LisImportStatus = 'processing' | 'completed' | 'failed';

export interface LisImport {
  id: string;
  kind: LisImportKind;
  fileName: string | null;
  rowsInFile: number | null;
  rowsAccepted: number | null;
  rowsRejected: number | null;
  proposalsWon: number | null;
  /** Propostas de origem `bitlab` que a rodada criou (CRMLAB-57, D-196 item 4). `null` nas antigas. */
  proposalsCreated: number | null;
  status: LisImportStatus;
  errorMessage: string | null;
  createdBy: string | null;
  createdAt: IsoDateTime;
  finishedAt: IsoDateTime | null;
}

export interface ImportLisSpreadsheetRequest {
  fileName: string;
  contentBase64: string;
}

export interface PurgeLisBudgetsRequest {
  confirm: string;
}

export type ListLisImportsQuery = PaginationQuery;

export interface ListLisImportsResponse {
  imports: LisImport[];
  pagination: PaginationMeta;
}

/** `details.reason` de `VALIDATION_ERROR` em `POST /lis-imports`. */
export type LisImportInvalidReason = 'pdf_disguised' | 'missing_column' | 'empty';

// ---------------------------------------------------------------------------
// Integração LIS pela API do Bitlab (API_CONTRACTS.md §10.3 — CRMLAB-52, D-185)
// ---------------------------------------------------------------------------

/** `GET`/`PATCH /settings/lis-integration`. A chave NUNCA vem — só mascarada. */
export interface LisIntegrationSettings {
  enabled: boolean;
  apiKeySet: boolean;
  /** `'••••••••' + últimos 4`, ou `null` sem chave. */
  apiKeyMasked: string | null;
  /** Maior `marcaDagua` já gravada, crua como o Bitlab devolve (D-187). */
  watermark: string | null;
  lastRunAt: IsoDateTime | null;
  lastSuccessAt: IsoDateTime | null;
  /** Mensagem em português pronta para a tela. `null` depois de uma rodada ok. */
  lastError: string | null;
  running: boolean;
  /** Intervalo do agendador em segundos (`LIS_SYNC_INTERVAL_MS / 1000`, D-249). `0` = agendador desligado. */
  intervalSeconds: number;
  /** Sincronização das requisições (CRMLAB-200, D-338). Mesma chave e mesmo `enabled`. */
  requisitions: LisRequisitionsSyncStatus;
}

/** Situação da sincronização de requisições (API_CONTRACTS §10.3, D-338). */
export interface LisRequisitionsSyncStatus {
  /** `YYYY-MM-DD HH:mm:ss`, horário de Brasília. `null` = carga inicial não terminou. */
  watermark: string | null;
  initialLoad: {
    /** Primeiro dia da carga (`LIS_REQUISITIONS_SINCE`). */
    since: IsoDate;
    /** Próximo dia que a carga vai ler; `null` se não começou ou terminou. */
    nextDay: IsoDate | null;
    done: boolean;
  };
  lastRunAt: IsoDateTime | null;
  lastSuccessAt: IsoDateTime | null;
  /** Mensagem pronta para a tela. Não desliga a sincronização de orçamentos. */
  lastError: string | null;
  running: boolean;
  /** Horários do agendador (`HH:mm`, Brasília). `[]` = agendador desligado neste servidor. */
  scheduleTimes: string[];
  /** Requisições gravadas no tenant. */
  total: number;
}

/**
 * `PATCH /settings/lis-integration` (admin). Parcial. `apiKey`: string grava,
 * `null` apaga (e desliga), ausente preserva, `""` → VALIDATION_ERROR.
 */
export interface UpdateLisIntegrationRequest {
  enabled?: boolean;
  apiKey?: string | null;
}

export type LisSyncErrorKind = 'auth' | 'unavailable' | 'contract' | 'rejected';

/** `POST /settings/lis-integration/sync`. Falha do Bitlab é resultado, não erro HTTP. */
export interface LisSyncRunResult {
  status: 'completed' | 'failed';
  received: number;
  /** `null` quando `received === 0` — rodada vazia não grava `lis_imports`. */
  importId: string | null;
  rowsAccepted: number;
  proposalsWon: number;
  /** Propostas de origem `bitlab` criadas pela rodada (CRMLAB-57, D-196). */
  proposalsCreated: number;
  watermark: string | null;
  error: { kind: LisSyncErrorKind; message: string } | null;
  settings: LisIntegrationSettings;
}

/** `details.reason` de `CONFLICT` no domínio LIS (API_ERRORS.md). */
export type LisConflictReason =
  | 'lis_budget_number_taken'
  | 'lis_budgets_reconciled'
  | 'lis_sync_running'
  | 'lis_sync_not_configured'
  | 'lis_requisitions_sync_running';

// ---------------------------------------------------------------------------
// Attendants (API_CONTRACTS.md §12)
// ---------------------------------------------------------------------------

export interface Attendant {
  id: string;
  name: string;
  isActive: boolean;
  userId: string | null;
  userName: string | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export interface ListAttendantsQuery extends PaginationQuery {
  active?: boolean;
  search?: string;
}

export interface ListAttendantsResponse {
  attendants: Attendant[];
  pagination: PaginationMeta;
}

export interface CreateAttendantRequest {
  name: string;
  userId?: string | null;
}

export interface UpdateAttendantRequest {
  name?: string;
  userId?: string | null;
  isActive?: boolean;
}

// ---------------------------------------------------------------------------
// LIS Budgets (API_CONTRACTS.md §10.2) — leitura, dono: LisAnalyticsService.
// ---------------------------------------------------------------------------

export interface LisBudget {
  id: string;
  number: string;
  issuedOn: IsoDate | null;
  patientName: string | null;
  principalInsuranceName: string | null;
  /** Bruto do convênio principal (`VL_TOTAL`, D-124). */
  totalValue: number;
  /**
   * Líquido do convênio principal (`VL_APAGAR`, CRMLAB-114, D-278). Sem os
   * campos de desconto (planilha, API antiga), igual a `totalValue`.
   */
  netValue: number;
  insuranceId: string | null;
  attendantName: string | null;
  attendantId: string | null;
  requisitionNumber: string | null;
  requisitionValue: number | null;
  paidValue: number | null;
  paidOn: IsoDate | null;
  proposalId: string | null;
  createdAt: IsoDateTime;
}

/**
 * Valores do orçamento do LIS no convênio principal (CRMLAB-114, D-278) —
 * `ProposalDetail.lisBudgetValues`. Sem os campos de desconto (planilha, API
 * antiga): desconto e acréscimo 0, percentual `null`, líquido = bruto.
 */
export interface LisBudgetValues {
  /** `VL_TOTAL` (`lis_budgets.total_value`). */
  grossValue: number;
  /** `VL_DESCONTO` em R$ — é a verdade do desconto. */
  discountValue: number;
  /** `PER_DESCONTO` — só informativo (pode vir 0 com desconto em R$). `null` = não veio. */
  discountPercent: number | null;
  /** `VL_ACRESCIMO` em R$. */
  surchargeValue: number;
  /** `VL_APAGAR` (`lis_budgets.net_value`) = bruto − desconto + acréscimo. */
  netValue: number;
}

export interface LisBudgetsPeriod {
  startDate: IsoDate;
  endDate: IsoDate;
}

/** Recorte "emissão" (BUSINESS_RULES.md §11.7) — orçamentos emitidos no período. */
export interface LisIssuedTotals {
  count: number;
  /** Bruto (`SUM(total_value)`). Mantido como era antes do D-278. */
  totalValue: number;
  /** Ticket médio BRUTO (`totalValue / count`). */
  averageTicket: number;
  /**
   * Líquido (`SUM(net_value)`, CRMLAB-114, D-278) — o número principal da tela
   * e do relatório. Sem os campos de desconto, igual a `totalValue`.
   */
  netValue: number;
  /** Desconto líquido de acréscimos: `totalValue − netValue`. */
  discountValue: number;
  /** Ticket médio LÍQUIDO (`netValue / count`). */
  netAverageTicket: number;
}

/** Recorte "pagamento" — requisições pagas no período (dedupe por requisição, §11.2). */
export interface LisPaidTotals {
  count: number;
  totalValue: number;
  averageTicket: number;
  conversionQty: number;
}

/**
 * "Em Requisição" (D-125) — orçamentos convertidos em requisição no período
 * (janela de EMISSÃO, dedupe por requisição), pagos ou não. Card "Em
 * Requisição" de `/results` — NÃO é o mesmo que Busca Ativa (§16, que é só a
 * fatia sem pagamento).
 */
export interface LisRequisitionTotals {
  count: number;
  totalValue: number;
}

export interface LisAttendantAgg {
  attendantId: string;
  attendantName: string;
  issuedCount: number;
  /** Requisições pagas do atendente no período (D-122) — base de `conversionQty` por linha. */
  paidCount: number;
  paidValue: number;
}

export interface LisInsuranceAgg {
  insuranceName: string;
  /** Orçamentos EMITIDOS no período com este convênio principal. */
  count: number;
  /** Valor ORÇADO (janela de emissão, `SUM(total_value)`). */
  totalValue: number;
  /**
   * Valor RECEBIDO (janela de pagamento, dedupe por requisição — mesma regra do
   * KPI "Recebido", BUSINESS_RULES.md §11.2). É por este valor que a lista vem
   * ordenada e cortada no top 6: a tela lê o dinheiro que ENTROU, não o que foi
   * orçado (o orçado de um convênio que nunca paga não diz nada sobre receita).
   */
  paidValue: number;
}

export interface ListLisBudgetsQuery extends PaginationQuery {
  startDate?: string;
  endDate?: string;
  attendantId?: string;
  insuranceId?: string;
  search?: string;
  sortBy?: 'issuedOn' | 'number' | 'totalValue';
  order?: 'asc' | 'desc';
}

export interface ListLisBudgetsResponse {
  budgets: LisBudget[];
  pagination: PaginationMeta;
}

export interface LisBudgetsSummaryQuery {
  startDate?: string;
  endDate?: string;
  attendantId?: string;
  insuranceId?: string;
}

export interface LisBudgetsSummary {
  period: LisBudgetsPeriod;
  issued: LisIssuedTotals;
  requisition: LisRequisitionTotals;
  paid: LisPaidTotals;
  /** Top 6 por `paidValue`, `[]` abaixo de `MIN_ORC_RANKING` (ranking qualitativo). */
  byAttendant: LisAttendantAgg[];
  /**
   * TODOS os atendentes do período, sem corte de `MIN_ORC_RANKING` (D-122) —
   * fonte do gráfico "Faturamento por atendente" e da tabela "Detalhe por
   * atendente" de `/results` (PAGES.md §14), que é relatório de comissão
   * (contábil), não ranking qualitativo: não pode sumir atendente por baixo
   * volume.
   */
  byAttendantDetail: LisAttendantAgg[];
  byInsurance: LisInsuranceAgg[];
}

// ---------------------------------------------------------------------------
// Faturamento por médico solicitante (CRMLAB-198, D-336) — GET /lis-budgets/by-doctor
// ---------------------------------------------------------------------------

/**
 * Mínimo de dígitos do CRM para o médico contar como identificado (D-336 item 2). Abaixo disso é o
 * coringa do Bitlab — CRM `1` quando não há médico ou quem pediu foi a enfermagem (confirmado pelo
 * laboratório em 24/11/2026) — e tudo vai para uma linha só, `doctorKey: 'no-doctor'`.
 */
export const LIS_DOCTOR_MIN_CRM_DIGITS = 3;

/** `doctorKey` da linha do coringa do Bitlab (CRM `1`). */
export const LIS_DOCTOR_NO_DOCTOR_KEY = 'no-doctor';

export interface LisDoctorRevenueQuery {
  startDate?: string;
  endDate?: string;
  attendantId?: string;
  insuranceId?: string;
  /** Só médicos cadastrados desta carteira (`doctors.responsible_user_id`). */
  responsibleId?: string;
}

export interface LisDoctorRevenueTotals {
  /**
   * Requisições com data da requisição no período (`lis_requisitions`, D-338). Valor = paciente
   * (líquido) + convênio.
   */
  requisitionCount: number;
  requisitionValue: number;
  /** Requisições com pagamento ativo do paciente no período; valor = soma desses pagamentos (D-338). */
  paidCount: number;
  paidValue: number;
}

export interface LisDoctorRevenueRow extends LisDoctorRevenueTotals {
  /**
   * `crm:<conselho>:<número>:<uf>` (médico identificado), `no-doctor` (coringa do Bitlab: CRM `1`,
   * sem médico ou pedido da enfermagem) ou `null` (requisição sem os campos do médico).
   */
  doctorKey: string | null;
  doctorName: string | null;
  council: string | null;
  crm: string | null;
  uf: string | null;
  /** CRM com `LIS_DOCTOR_MIN_CRM_DIGITS`+ dígitos e UF. */
  identified: boolean;
  /** Cadastro (CRMLAB-86) casado por CRM + UF, conselho `CRM` ou vazio. */
  doctorId: string | null;
  responsibleName: string | null;
}

export interface LisDoctorRevenueResponse {
  period: LisBudgetsPeriod;
  /** Todas as linhas do período: `requisitionValue` desc, `paidValue` desc, nome (D-338). */
  rows: LisDoctorRevenueRow[];
  /** Soma das linhas. */
  totals: LisDoctorRevenueTotals;
}

export type LisBudgetAgeBand = '0-7' | '8-15' | '16-30' | '30+';

export const LIS_BUDGET_AGE_BANDS: readonly LisBudgetAgeBand[] = ['0-7', '8-15', '16-30', '30+'];

export interface PendingLisBudget {
  id: string;
  number: string;
  patientName: string | null;
  principalInsuranceName: string | null;
  totalValue: number;
  attendantName: string | null;
  attendantId: string | null;
  requisitionNumber: string | null;
  requisitionValue: number | null;
  issuedOn: IsoDate | null;
  daysOpen: number;
  ageBand: LisBudgetAgeBand;
  /** Proposta do CRM vinculada (`lis_budgets.proposal_id`) — CRMLAB-213, D-345. */
  proposalId: string | null;
  /** Por que o ícone do WhatsApp fica desabilitado; `null` = dá para enviar. */
  whatsappBlocker: ActiveSearchWhatsAppBlocker | null;
  /** Último envio da mensagem de busca ativa; `null` = nunca enviada. */
  activeSearchMessage: ActiveSearchMessageMark | null;
}

// ---------------------------------------------------------------------------
// Mensagem de busca ativa (CRMLAB-213, D-345 — API_CONTRACTS §3 e §10.2)
// ---------------------------------------------------------------------------

/** `no_proposal`: orçamento sem proposta; `no_phone`: proposta sem conversa ou telefone inválido. */
export type ActiveSearchWhatsAppBlocker = 'no_proposal' | 'no_phone';

export interface ActiveSearchMessageMark {
  sentAt: IsoDateTime;
  /** `null` quando o usuário que enviou foi apagado. */
  sentByName: string | null;
}

/** Modelo aprovado da Meta que a Busca Ativa envia (D-345 item 1). */
export const ACTIVE_SEARCH_TEMPLATE = {
  name: 'pesquisa_motivo_pre_cadastro',
  language: 'pt_BR',
} as const;

/** `{{1}}` = primeiro nome de quem envia. Servidor e prévia da tela usam esta mesma função. */
export function activeSearchTemplateVariables(senderName: string): string[] {
  const trimmed = senderName.trim();
  const first = trimmed.split(/\s+/)[0] ?? '';
  return [first.length > 0 ? first : trimmed];
}

export interface SendActiveSearchMessageResponse {
  conversationId: string;
  message: Message;
  activeSearchMessage: ActiveSearchMessageMark;
}

export interface ListPendingLisBudgetsQuery extends PaginationQuery {
  attendantId?: string;
  ageBand?: LisBudgetAgeBand;
  /** D-334: sem nenhuma das duas datas, a fila inteira; com uma, recorta por `issuedOn`. */
  startDate?: string;
  endDate?: string;
}

export interface ListPendingLisBudgetsResponse {
  budgets: PendingLisBudget[];
  pagination: PaginationMeta;
}

export interface PendingLisBudgetsSummaryQuery {
  attendantId?: string;
  /** D-334: mesma regra de `ListPendingLisBudgetsQuery`. */
  startDate?: string;
  endDate?: string;
}

export interface PendingLisBudgetsSummary {
  total: { count: number; value: number };
  byAgeBand: Record<LisBudgetAgeBand, { count: number; value: number }>;
}

export interface LisBudgetsFilters {
  attendants: Array<{ id: string; name: string }>;
  insurances: Array<{ id: string; name: string }>;
  issuedOnRange: { min: IsoDate | null; max: IsoDate | null };
}

// ---------------------------------------------------------------------------
// Reports — Relatório Executivo do LIS (API_CONTRACTS.md §5c)
// ---------------------------------------------------------------------------

export interface ExecutiveReportMonthlyPoint {
  /** `YYYY-MM`. */
  month: string;
  /** Orçado BRUTO no mês — janela de EMISSÃO (`SUM(total_value)`). */
  issuedValue: number;
  /** Orçado LÍQUIDO no mês (`SUM(net_value)`, D-278) — a série que o gráfico desenha. */
  issuedNetValue: number;
  /**
   * Convertido em requisição no mês — janela de EMISSÃO, dedupe por requisição,
   * `SUM(requisition_value)`. Mesma definição do KPI "Em Requisição" (D-125).
   */
  requisitionValue: number;
  /** Recebido no mês — janela de PAGAMENTO, dedupe por requisição. */
  paidValue: number;
}

export interface ExecutiveReport {
  period: LisBudgetsPeriod;
  issued: LisIssuedTotals;
  requisition: LisRequisitionTotals;
  paid: LisPaidTotals;
  monthlySeries: ExecutiveReportMonthlyPoint[];
  byAttendant: LisAttendantAgg[];
  byInsurance: LisInsuranceAgg[];
  brandName: string;
  logoUrl: string | null;
}

// ---------------------------------------------------------------------------
// Commission Settings (API_CONTRACTS.md §6b)
// ---------------------------------------------------------------------------

export interface CommissionSettings {
  commissionBudgetPct: number;
  commissionExamsPct: number;
  commissionCheckupPct: number;
}

export interface UpdateCommissionSettingsRequest {
  commissionBudgetPct?: number;
  commissionExamsPct?: number;
  commissionCheckupPct?: number;
}

// ---------------------------------------------------------------------------
// Sales (API_CONTRACTS.md §11)
// ---------------------------------------------------------------------------

export type SaleKind = 'exams' | 'checkup';

export interface Sale {
  id: string;
  attendantId: string;
  attendantName: string;
  soldOn: IsoDate;
  code: string | null;
  value: number;
  exams: string | null;
  kind: SaleKind;
  createdBy: string | null;
  createdAt: IsoDateTime;
}

export interface CreateSaleRequest {
  /** Obrigatório para manager/admin; ignorado (resolvido pelo vínculo) para attendant. */
  attendantId?: string;
  soldOn: string;
  code?: string;
  value: number;
  exams?: string;
  kind: SaleKind;
}

export interface ListSalesQuery extends PaginationQuery {
  startDate?: string;
  endDate?: string;
  attendantId?: string;
  kind?: SaleKind;
}

export interface ListSalesResponse {
  sales: Sale[];
  pagination: PaginationMeta;
}

export interface SalesSummaryQuery {
  startDate?: string;
  endDate?: string;
  attendantId?: string;
}

export interface SaleKindSummary {
  count: number;
  value: number;
  commissionValue: number;
}

export interface SalesAttendantSummary {
  attendantId: string;
  attendantName: string;
  byKind: Record<SaleKind, SaleKindSummary>;
  totalValue: number;
  commissionTotal: number;
}

export interface SalesSummary {
  period: LisBudgetsPeriod;
  byKind: Record<SaleKind, SaleKindSummary>;
  totalValue: number;
  commissionTotal: number;
  /**
   * Detalhe por atendente (D-122) — só para manager/admin SEM `attendantId`
   * na query (visão do tenant inteiro); `attendant` e chamadas já filtradas
   * por um `attendantId` recebem `undefined`. Fonte da tabela "Detalhe por
   * atendente" de `/results` (PAGES.md §14), combinada no CLIENTE com
   * `LisBudgetsSummary.byAttendantDetail` e `commissionBudgetPct`.
   */
  byAttendant?: SalesAttendantSummary[];
}
