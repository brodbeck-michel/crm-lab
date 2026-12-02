/**
 * Acesso a dados de `lis_imports`/`lis_budgets` (SCHEMA.md §25/§26, D-109/
 * D-110/D-111/D-114). SEM regra de negocio de alcada/parsing — isso vive no
 * `LisImportService`; aqui so SQL.
 *
 * `resolveInsuranceId`/`upsertBudget` recebem um `DbTx` diretamente (nao abrem
 * `withTenant` por conta propria) porque o service já esta dentro da
 * transacao do chunk (SERVICES.md §19: "upsert em chunks, dentro de uma
 * transacao por chunk").
 */
import type { LisImport, LisImportKind, LisImportStatus } from '@crm-lab/shared';
import type { DbClient, DbTx } from '../db/types.js';
import { findAttendantIdByFoldedName } from './attendant.repository.js';
import { toIso, toIsoOrNull } from './row-mappers.js';
import type { LisDiscountField, LisPayment, LisSpreadsheetRow } from '../lib/lis-spreadsheet.js';
import {
  hasRequestingDoctorFields,
  principalInsuranceName,
  type REQUESTING_DOCTOR_FIELDS,
} from '../lib/lis-spreadsheet.js';

// ---------------------------------------------------------------------------
// lis_imports
// ---------------------------------------------------------------------------

interface LisImportRow {
  id: string;
  kind: string;
  file_name: string | null;
  rows_in_file: number | null;
  rows_accepted: number | null;
  rows_rejected: number | null;
  proposals_won: number | null;
  proposals_created: number | null;
  status: string;
  error_message: string | null;
  created_by: string | null;
  created_at: Date | string;
  finished_at: Date | string | null;
}

const IMPORT_COLUMNS = `id, kind, file_name, rows_in_file, rows_accepted, rows_rejected,
                         proposals_won, proposals_created, status, error_message, created_by, created_at, finished_at`;

export function toLisImport(row: LisImportRow): LisImport {
  return {
    id: row.id,
    kind: row.kind as LisImportKind,
    fileName: row.file_name,
    rowsInFile: row.rows_in_file,
    rowsAccepted: row.rows_accepted,
    rowsRejected: row.rows_rejected,
    proposalsWon: row.proposals_won,
    proposalsCreated: row.proposals_created,
    status: row.status as LisImportStatus,
    errorMessage: row.error_message,
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
    finishedAt: toIsoOrNull(row.finished_at),
  };
}

export interface LisImportListCriteria {
  page: number;
  limit: number;
}

export interface LisImportPage {
  rows: LisImport[];
  total: number;
}

export class LisImportRepository {
  constructor(private readonly db: DbClient) {}

  /** Insere o registro inicial (`status: 'processing'`) ANTES de processar chunks. */
  async insertProcessing(
    tenantId: string,
    data: { kind: LisImportKind; fileName: string | null; rowsInFile: number | null; createdBy: string | null },
  ): Promise<LisImport> {
    return this.db.withTenant(tenantId, async (tx) => {
      const result = await tx.query<LisImportRow>(
        `INSERT INTO lis_imports (tenant_id, kind, file_name, rows_in_file, status, created_by)
         VALUES ($1, $2, $3, $4, 'processing', $5)
         RETURNING ${IMPORT_COLUMNS}`,
        [tenantId, data.kind, data.fileName, data.rowsInFile, data.createdBy],
      );
      const row = result.rows[0];
      if (!row) throw new Error('INSERT em lis_imports nao retornou linha');
      return toLisImport(row);
    });
  }

  /** `kind: 'purge'` nasce e fecha na mesma escrita — sempre `completed` (API_CONTRACTS.md §10.1). */
  async insertPurge(tenantId: string, createdBy: string | null): Promise<LisImport> {
    return this.db.withTenant(tenantId, async (tx) => {
      const result = await tx.query<LisImportRow>(
        `INSERT INTO lis_imports (tenant_id, kind, file_name, status, created_by, finished_at)
         VALUES ($1, 'purge', NULL, 'completed', $2, NOW())
         RETURNING ${IMPORT_COLUMNS}`,
        [tenantId, createdBy],
      );
      const row = result.rows[0];
      if (!row) throw new Error('INSERT em lis_imports (purge) nao retornou linha');
      return toLisImport(row);
    });
  }

  /** Fecha o registro (completed ou failed) com os contadores finais. */
  async finish(
    tenantId: string,
    id: string,
    data: {
      status: Exclude<LisImportStatus, 'processing'>;
      rowsAccepted: number | null;
      rowsRejected: number | null;
      errorMessage: string | null;
      /** Propostas que esta rodada levou a `ganho` pela conciliacao (D-119 item 9). */
      proposalsWon: number;
      proposalsCreated: number;
    },
  ): Promise<LisImport> {
    return this.db.withTenant(tenantId, async (tx) => {
      const result = await tx.query<LisImportRow>(
        `UPDATE lis_imports
            SET status = $2, rows_accepted = $3, rows_rejected = $4,
                error_message = $5, proposals_won = $6, proposals_created = $7, finished_at = NOW()
          WHERE id = $1
          RETURNING ${IMPORT_COLUMNS}`,
        [
          id,
          data.status,
          data.rowsAccepted,
          data.rowsRejected,
          data.errorMessage,
          data.proposalsWon,
          data.proposalsCreated,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error('lis_imports nao encontrado ao finalizar');
      return toLisImport(row);
    });
  }

  async list(tenantId: string, criteria: LisImportListCriteria): Promise<LisImportPage> {
    return this.db.withTenant(tenantId, async (tx) => {
      const counted = await tx.query<{ total: number | string }>(
        'SELECT COUNT(*)::int AS total FROM lis_imports',
      );
      const total = Number(counted.rows[0]?.total ?? 0);

      const offset = (criteria.page - 1) * criteria.limit;
      const paged = await tx.query<LisImportRow>(
        `SELECT ${IMPORT_COLUMNS} FROM lis_imports
          ORDER BY created_at DESC
          LIMIT $1 OFFSET $2`,
        [criteria.limit, offset],
      );
      return { rows: paged.rows.map(toLisImport), total };
    });
  }

  async getLatest(tenantId: string): Promise<LisImport | null> {
    return this.db.withTenant(tenantId, async (tx) => {
      const result = await tx.query<LisImportRow>(
        `SELECT ${IMPORT_COLUMNS} FROM lis_imports
          ORDER BY created_at DESC
          LIMIT 1`,
      );
      const row = result.rows[0];
      return row ? toLisImport(row) : null;
    });
  }
}

// ---------------------------------------------------------------------------
// lis_budgets — resolucao + upsert dentro da transacao do chunk
// ---------------------------------------------------------------------------

/** Grafias de "sem convenio" que NUNCA criam linha em `insurances` (BUSINESS_RULES.md §11.4). */
const PARTICULAR_PATTERN = /^PARTICULAR(\b.*)?$/i;

function isParticular(name: string | null): boolean {
  if (name === null) return true;
  const trimmed = name.trim();
  if (trimmed === '') return true;
  return PARTICULAR_PATTERN.test(trimmed);
}

function foldInsuranceName(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Resolve `insurance_id` a partir do nome principal do orcamento (D-114,
 * BUSINESS_RULES.md §11.4). `PARTICULAR`/variantes -> `null`, sem criar linha.
 * Inexistente -> CRIADO com `type: 'outro'`, `source: 'lis'`, na MESMA
 * transacao do chunk.
 */
export async function resolveInsuranceId(
  tx: DbTx,
  tenantId: string,
  row: LisSpreadsheetRow,
): Promise<string | null> {
  return resolveInsuranceIdByName(tx, tenantId, principalInsuranceName(row));
}

/**
 * Mesma resolucao por um nome solto (requisicoes do Bitlab, D-338 item 5): `PARTICULAR`/vazio ->
 * `null`; inexistente -> criado (D-114).
 */
export async function resolveInsuranceIdByName(
  tx: DbTx,
  tenantId: string,
  name: string | null,
): Promise<string | null> {
  if (isParticular(name)) return null;
  const trimmedName = (name as string).trim();

  const existing = await tx.query<{ id: string }>(
    `SELECT id FROM insurances WHERE tenant_id = $1 AND lower(name) = $2 LIMIT 1`,
    [tenantId, foldInsuranceName(trimmedName)],
  );
  const found = existing.rows[0]?.id;
  if (found) return found;

  const created = await tx.query<{ id: string }>(
    `INSERT INTO insurances (tenant_id, name, type, source, is_active)
     VALUES ($1, $2, 'outro', 'lis', TRUE)
     RETURNING id`,
    [tenantId, trimmedName],
  );
  const row0 = created.rows[0];
  if (!row0) throw new Error('INSERT em insurances (auto, D-114) nao retornou linha');
  return row0.id;
}

/** Resolve `attendant_id` por `folded_name` — nunca cria (BUSINESS_RULES.md §11.6). */
export async function resolveAttendantId(
  tx: DbTx,
  tenantId: string,
  row: LisSpreadsheetRow,
): Promise<string | null> {
  if (row.attendantName === null) return null;
  return findAttendantIdByFoldedName(tx, tenantId, row.attendantName);
}

/** Colunas de desconto/líquido por convênio (D-278), na ordem dos parâmetros. */
const DISCOUNT_COLUMNS: ReadonlyArray<{ column: string; slot: 1 | 2 | 3; field: LisDiscountField }> =
  ([1, 2, 3] as const).flatMap((slot) => [
    { column: `discount_percent_${slot}`, slot, field: `discountPercent${slot}` as LisDiscountField },
    { column: `discount_value_${slot}`, slot, field: `discountValue${slot}` as LisDiscountField },
    { column: `surcharge_value_${slot}`, slot, field: `surchargeValue${slot}` as LisDiscountField },
    { column: `payable_value_${slot}`, slot, field: `payableValue${slot}` as LisDiscountField },
  ]);

/** Colunas do médico solicitante (D-335), na ordem dos parâmetros. */
const DOCTOR_COLUMNS: ReadonlyArray<{ column: string; field: (typeof REQUESTING_DOCTOR_FIELDS)[number] }> = [
  { column: 'requesting_doctor_name', field: 'requestingDoctorName' },
  { column: 'requesting_doctor_council', field: 'requestingDoctorCouncil' },
  { column: 'requesting_doctor_crm', field: 'requestingDoctorCrm' },
  { column: 'requesting_doctor_uf', field: 'requestingDoctorUf' },
];

/** A linha veio da API com os campos de desconto (D-278)? A planilha não os tem. */
function hasDiscountFields(row: LisSpreadsheetRow): boolean {
  return DISCOUNT_COLUMNS.some(({ field }) => row[field] !== undefined);
}

/**
 * Upsert em `lis_budgets` — `ON CONFLICT (tenant_id, number)` só sobrescreve
 * quando o novo total é maior ou igual (BUSINESS_RULES.md §11.1). `EXCLUDED`
 * inclui as colunas GERADAS (`total_value`, `net_value`) computadas para a
 * linha proposta.
 *
 * `paid_value`/`paid_on` NÃO são gravados aqui (CRMLAB-53, D-188 item 5): são
 * derivados do extrato por `recomputePaidValues`.
 *
 * Desconto/líquido (D-278 item 6): a API sempre grava o que mandou (null
 * inclusive). A planilha não tem essas colunas — reimportar por ela não apaga
 * o que a API gravou, a não ser que o bruto daquele convênio tenha mudado (aí
 * o desconto antigo não vale mais e o líquido volta a ser o bruto).
 *
 * Médico solicitante (D-335 item 2): a API sempre grava o que mandou (null
 * inclusive); a planilha nunca mexe nele.
 */
export async function upsertBudget(
  tx: DbTx,
  tenantId: string,
  importId: string,
  row: LisSpreadsheetRow,
  insuranceId: string | null,
  attendantId: string | null,
): Promise<void> {
  const fromApi = hasDiscountFields(row);
  const discountParams = DISCOUNT_COLUMNS.map(({ field }) => row[field] ?? null);
  const firstDiscountParam = 18;
  const discountColumns = DISCOUNT_COLUMNS.map(({ column }) => column).join(', ');
  const discountPlaceholders = DISCOUNT_COLUMNS.map((_, i) => `$${firstDiscountParam + i}`).join(', ');
  const fromApiParam = `$${firstDiscountParam + DISCOUNT_COLUMNS.length}`;
  // Médico solicitante (D-335 item 2): só a linha da API escreve; a planilha mantém o gravado.
  const firstDoctorParam = firstDiscountParam + DISCOUNT_COLUMNS.length + 1;
  const doctorParams = DOCTOR_COLUMNS.map(({ field }) => row[field] ?? null);
  const doctorColumns = DOCTOR_COLUMNS.map(({ column }) => column).join(', ');
  const doctorPlaceholders = DOCTOR_COLUMNS.map((_, i) => `$${firstDoctorParam + i}`).join(', ');
  const doctorFromApiParam = `$${firstDoctorParam + DOCTOR_COLUMNS.length}`;
  const doctorUpdates = DOCTOR_COLUMNS.map(
    ({ column }) =>
      `${column} = CASE WHEN ${doctorFromApiParam}::boolean THEN EXCLUDED.${column} ELSE lis_budgets.${column} END,`,
  ).join('\n       ');
  const discountUpdates = DISCOUNT_COLUMNS.map(
    ({ column, slot }) =>
      `${column} = CASE WHEN ${fromApiParam}::boolean
                          OR EXCLUDED.value_${slot} IS DISTINCT FROM lis_budgets.value_${slot}
                        THEN EXCLUDED.${column} ELSE lis_budgets.${column} END,`,
  ).join('\n       ');

  await tx.query(
    `INSERT INTO lis_budgets (
       tenant_id, number, issued_on, patient_name,
       insurance_1, value_1, insurance_2, value_2, insurance_3, value_3,
       insurance_id, attendant_name, attendant_id, insurance_average,
       requisition_number, requisition_value, import_id, ${discountColumns}, ${doctorColumns}
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17,
       ${discountPlaceholders}, ${doctorPlaceholders}
     )
     ON CONFLICT (tenant_id, number) DO UPDATE SET
       issued_on = EXCLUDED.issued_on,
       patient_name = EXCLUDED.patient_name,
       ${discountUpdates}
       ${doctorUpdates}
       insurance_1 = EXCLUDED.insurance_1,
       value_1 = EXCLUDED.value_1,
       insurance_2 = EXCLUDED.insurance_2,
       value_2 = EXCLUDED.value_2,
       insurance_3 = EXCLUDED.insurance_3,
       value_3 = EXCLUDED.value_3,
       insurance_id = EXCLUDED.insurance_id,
       attendant_name = EXCLUDED.attendant_name,
       attendant_id = EXCLUDED.attendant_id,
       insurance_average = EXCLUDED.insurance_average,
       requisition_number = EXCLUDED.requisition_number,
       requisition_value = EXCLUDED.requisition_value,
       import_id = EXCLUDED.import_id,
       updated_at = NOW()
     WHERE EXCLUDED.total_value >= lis_budgets.total_value`,
    [
      tenantId,
      row.number.trim(),
      row.issuedOn,
      row.patientName,
      row.insurance1,
      row.value1,
      row.insurance2,
      row.value2,
      row.insurance3,
      row.value3,
      insuranceId,
      row.attendantName,
      attendantId,
      row.insuranceAverage,
      row.requisitionNumber,
      row.requisitionValue,
      importId,
      ...discountParams,
      fromApi,
      ...doctorParams,
      hasRequestingDoctorFields(row),
    ],
  );

  // Requisição e médico da API valem mesmo quando o total caiu (CRMLAB-204, D-340): o paciente
  // que fecha pela cotação mais barata volta com total menor, e o WHERE acima descartaria a linha
  // inteira. Se o upsert já gravou, nada difere e o UPDATE não toca a linha.
  if (!hasRequestingDoctorFields(row)) return;
  const doctorSets = DOCTOR_COLUMNS.map(({ column }, i) => `${column} = $${5 + i}::text`).join(', ');
  const doctorDiffers = DOCTOR_COLUMNS.map(({ column }, i) => `${column} IS DISTINCT FROM $${5 + i}::text`).join(
    ' OR ',
  );
  await tx.query(
    `UPDATE lis_budgets
        SET requisition_number = $3::text, requisition_value = $4::numeric, ${doctorSets},
            import_id = $${5 + DOCTOR_COLUMNS.length}::uuid, updated_at = NOW()
      WHERE tenant_id = $1 AND number = $2
        AND (requisition_number IS DISTINCT FROM $3::text
             OR requisition_value IS DISTINCT FROM $4::numeric
             OR ${doctorDiffers})`,
    [tenantId, row.number.trim(), row.requisitionNumber, row.requisitionValue, ...doctorParams, importId],
  );
}

/** Origem do pagamento no extrato: a API (tem ID e situação) ou a planilha (D-188). */
export type LisPaymentSource = 'api' | 'planilha';

/**
 * Grava os pagamentos de um orçamento no extrato (D-188 item 3). A chave é
 * `(tenant_id, budget_number, payment_key)`: a mesma carga duas vezes não
 * soma, e o estorno atualiza a linha que já estava lá (ativo -> estornado).
 * Valor e data não mudam depois de gravados (o LIS não altera um pagamento:
 * ele estorna e lança outro).
 */
export async function upsertPayments(
  tx: DbTx,
  tenantId: string,
  importId: string,
  source: LisPaymentSource,
  budgetNumber: string,
  payments: LisPayment[],
): Promise<void> {
  for (const payment of payments) {
    await tx.query(
      `INSERT INTO lis_budget_payments (
         tenant_id, budget_number, requisition_number, payment_key, source, paid_at,
         paid_value, status, reversed_at, payment_method, card_brand, import_id
       ) VALUES ($1, $2, $3, $4, $5, $6::timestamp, $7, $8, $9::timestamp, $10, $11, $12)
       ON CONFLICT (tenant_id, budget_number, payment_key) DO UPDATE SET
         requisition_number = COALESCE(EXCLUDED.requisition_number, lis_budget_payments.requisition_number),
         status = EXCLUDED.status,
         reversed_at = EXCLUDED.reversed_at,
         payment_method = COALESCE(EXCLUDED.payment_method, lis_budget_payments.payment_method),
         card_brand = COALESCE(EXCLUDED.card_brand, lis_budget_payments.card_brand),
         import_id = EXCLUDED.import_id
       WHERE lis_budget_payments.status IS DISTINCT FROM EXCLUDED.status
          OR lis_budget_payments.reversed_at IS DISTINCT FROM EXCLUDED.reversed_at
          OR lis_budget_payments.requisition_number IS DISTINCT FROM COALESCE(EXCLUDED.requisition_number, lis_budget_payments.requisition_number)
          OR lis_budget_payments.payment_method IS DISTINCT FROM COALESCE(EXCLUDED.payment_method, lis_budget_payments.payment_method)
          OR lis_budget_payments.card_brand IS DISTINCT FROM COALESCE(EXCLUDED.card_brand, lis_budget_payments.card_brand)`,
      [
        tenantId,
        budgetNumber,
        payment.requisitionNumber,
        payment.key,
        source,
        payment.paidAt,
        payment.value,
        payment.status,
        payment.reversedAt,
        payment.method,
        payment.brand,
        importId,
      ],
    );
  }
}

/**
 * Recalcula `lis_budgets.paid_value`/`paid_on` a partir do extrato, para os
 * orçamentos dados (D-188 item 4):
 * - com algum pagamento da API: soma dos ATIVOS da API (os da planilha desse
 *   orçamento são ignorados, para não contar o mesmo pagamento duas vezes);
 * - só com pagamentos da planilha: soma de todos (a planilha não tem situação);
 * - teto em `requisition_value` quando ele é > 0;
 * - `paid_on` = dia do último pagamento considerado, de QUALQUER valor (a régua
 *   de fatos da D-204 conta pagamento de R$ 0 como pagamento);
 * - orçamento SEM nenhuma linha no extrato (carga anterior ao card) não é tocado.
 * Só escreve quando o valor muda, para não mexer em `updated_at` à toa.
 */
export async function recomputePaidValues(tx: DbTx, tenantId: string, numbers: string[]): Promise<void> {
  if (numbers.length === 0) return;
  await tx.query(
    `WITH scoped AS (
       SELECT budget_number, source, status, paid_value, paid_at,
              bool_or(source = 'api') OVER (PARTITION BY budget_number) AS has_api
         FROM lis_budget_payments
        WHERE tenant_id = $1 AND budget_number = ANY($2::text[])
     ), agg AS (
       SELECT budget_number,
              COALESCE(SUM(paid_value) FILTER (WHERE counts), 0) AS total,
              MAX(paid_at) FILTER (WHERE counts) AS last_paid_at
         FROM (
           SELECT *, (status = 'ativo' AND (source = 'api' OR NOT has_api)) AS counts FROM scoped
         ) considered
        GROUP BY budget_number
     ), derived AS (
       SELECT b.id,
              CASE WHEN COALESCE(b.requisition_value, 0) > 0
                   THEN LEAST(agg.total, b.requisition_value)
                   ELSE agg.total END AS paid_value,
              agg.last_paid_at::date AS paid_on
         FROM agg
         JOIN lis_budgets b ON b.tenant_id = $1 AND b.number = agg.budget_number
     )
     UPDATE lis_budgets b
        SET paid_value = derived.paid_value, paid_on = derived.paid_on, updated_at = NOW()
       FROM derived
      WHERE b.id = derived.id
        AND (b.paid_value IS DISTINCT FROM derived.paid_value OR b.paid_on IS DISTINCT FROM derived.paid_on)`,
    [tenantId, numbers],
  );
}

/** Quantos `lis_budgets` do tenant estao vinculados a proposta (purge bloqueado, D-119 item 8). */
export async function countReconciledBudgets(tx: DbTx, tenantId: string): Promise<number> {
  const result = await tx.query<{ total: number | string }>(
    'SELECT COUNT(*)::int AS total FROM lis_budgets WHERE tenant_id = $1 AND proposal_id IS NOT NULL',
    [tenantId],
  );
  return Number(result.rows[0]?.total ?? 0);
}

/** `POST /lis-imports/purge` — apaga TODAS as linhas de `lis_budgets` do tenant. */
export async function purgeBudgets(tx: DbTx, tenantId: string): Promise<void> {
  await tx.query('DELETE FROM lis_budget_payments WHERE tenant_id = $1', [tenantId]);
  await tx.query('DELETE FROM lis_budgets WHERE tenant_id = $1', [tenantId]);
}
