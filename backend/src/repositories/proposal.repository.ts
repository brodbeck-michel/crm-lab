/**
 * Acesso a dados de `proposals`, `proposal_items` e `proposal_status_history`.
 *
 * SEM regra de negocio (CONVENTIONS.md "Backend"): alcada, matriz de transicoes
 * e calculo vivem no `ProposalService`. Aqui so ha SQL.
 *
 * Todos os metodos recebem um `DbTx` — o escopo (`db.withTenant`) e decidido
 * pelo service, que precisa gravar proposta + itens + historico na MESMA
 * transacao. Nenhum caminho usa `withoutTenant()`: proposta e dado de
 * laboratorio e o RLS falha fechado sem contexto de tenant.
 *
 * `proposal_items.tenant_id` e NOT NULL (pedido do Agent-DB em STATUS.md): todo
 * insert de item repete o tenant da proposta pai.
 */
import { TIMER_STEPS } from '@crm-lab/shared';
import type {
  ApprovalStatus,
  LisBudgetValues,
  LossReason,
  StageAutomation,
  ProposalOrigin,
  Proposal,
  ProposalDetail,
  ProposalItem,
  ProposalLastOutboundMessage,
  ProposalReminder,
  ProposalReminderEntry,
  ProposalReminderFilter,
  ProposalReminderOrigin,
  ProposalStageHistoryEntry,
  ProposalStatus,
} from '@crm-lab/shared';
import type { DbTx } from '../db/types.js';
import { principalSlot } from '../lib/lis-spreadsheet.js';
import { toIso, toIsoOrNull, toNumber } from './row-mappers.js';

// ---------------------------------------------------------------------------
// Linhas e mapeamento
// ---------------------------------------------------------------------------

export interface ProposalRow {
  id: string;
  /** Numero sequencial POR TENANT (migracao 011) — rastreamento citavel. */
  proposal_number: unknown;
  tenant_id: string;
  /** Origem (CRMLAB-57, D-195). */
  origin: string;
  /** `null` so na origem `bitlab` sem conversa (D-195 item 1, CHECK da migracao 028). */
  conversation_id: string | null;
  /** `null` so na origem `bitlab` sem responsavel (D-195 item 5). */
  created_by: string | null;
  created_by_name: string | null;
  patient_name: string | null;
  patient_phone: string | null;
  status: string;
  discount_percent: unknown;
  total_price: unknown;
  reason_lost: string | null;
  approval_status: string;
  approved_by: string | null;
  approved_by_name: string | null;
  approved_at: unknown;
  sent_at: unknown;
  closed_at: unknown;
  created_at: unknown;
  updated_at: unknown;
  /** Convenio da proposta. `null` = particular (Onda 7). Imutavel apos a criacao. */
  insurance_id: string | null;
  /** Medico solicitante, texto livre (CRMLAB-9). `null` = nao informado. Imutavel apos a criacao. */
  requesting_doctor: string | null;
  /** Medico do cadastro (CRMLAB-188, D-328) e o nome dele (JOIN). Ausentes em SELECTs parciais. */
  doctor_id?: string | null;
  doctor_name?: string | null;
  /** Conciliacao com o LIS (CRMLAB-52, D-118/D-119). Escritas so por `setLisBudgetNumber` e pelo LisReconcileService. */
  lis_budget_number: string | null;
  lis_requisition_number: string | null;
  lis_paid_value: unknown;
  /** `DATE` pura (D-110) — `to_char` no SELECT evita o driver devolver `Date`. */
  lis_paid_on: string | null;
  lis_reconciled_at: unknown;
  /** JOIN com `lis_budgets` (D-195 item 3) — nunca copiados para `proposals`. */
  lis_issued_on: string | null;
  lis_attendant_name: string | null;
  /**
   * Entrada no estagio atual (CRMLAB-59, D-207): MAX(changed_at) do historico
   * com o estagio atual, ja em ISO UTC pelo `to_char` (a coluna e TIMESTAMP em
   * UTC, D-078). Opcional: so o SELECT canonico traz.
   */
  stage_entered_at?: string | null;
  /** `{ sentAt, sentByName }` montado no banco (CRMLAB-217, D-348). So o SELECT canonico traz. */
  last_outbound_message?: unknown;
  /**
   * Lembrete ABERTO (CRMLAB-102, D-272) — LEFT JOIN, no maximo um por proposta
   * (indice unico parcial). `reminder_id` nulo = sem lembrete aberto.
   */
  reminder_id?: string | null;
  reminder_origin?: string | null;
  reminder_due_date?: string | null;
  reminder_note?: string | null;
  reminder_created_by?: string | null;
  reminder_created_by_name?: string | null;
  reminder_created_at?: string | null;
}

interface ProposalItemRow {
  id: string;
  exam_id: string;
  exam_name: string;
  quantity: unknown;
  unit_price: unknown;
  /** Origem do snapshot de preco (Onda 7). */
  price_source: string;
}

interface HistoryRow {
  status: string;
  changed_at: unknown;
  changed_by: string | null;
  changed_by_name: string | null;
  /** Motor de tempo (CRMLAB-59, D-208). JSONB: o driver devolve objeto. */
  automation?: unknown;
}

const TIMER_RULE_KEYS: readonly string[] = TIMER_STEPS.map((step) => step.rule);

/** `automation` gravado -> `StageAutomation`, ou `null` se ausente/fora do shape. */
function parseAutomation(raw: unknown): StageAutomation | null {
  const value: unknown = typeof raw === 'string' ? safeJson(raw) : raw;
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.rule !== 'string' || !TIMER_RULE_KEYS.includes(v.rule)) return null;
  if (typeof v.days !== 'number') return null;
  if (v.dayCounting !== 'calendar' && v.dayCounting !== 'business') return null;
  return { rule: v.rule as StageAutomation['rule'], days: v.days, dayCounting: v.dayCounting };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/**
 * FROM + JOINs comuns ao SELECT canonico e ao COUNT da listagem.
 *
 * `conversations` e LEFT JOIN desde o CRMLAB-57: a proposta de origem `bitlab`
 * nasce sem conversa (D-195). `lis_budgets` entra pelo numero do orcamento
 * vinculado — de la vem o nome do paciente quando nao ha conversa, a data e o
 * atendente do Bitlab, sem copiar nada para `proposals` (D-195 item 3).
 */
const FROM_PROPOSAL = `
    FROM proposals p
    LEFT JOIN conversations c ON c.id = p.conversation_id
    LEFT JOIN lis_budgets lb ON lb.tenant_id = p.tenant_id AND lb.number = p.lis_budget_number
    LEFT JOIN proposal_reminders pr ON pr.proposal_id = p.id AND pr.resolved_at IS NULL`;

/** Nome do paciente: o da conversa; sem conversa, o do orcamento do LIS. */
const PATIENT_NAME = 'CASE WHEN c.id IS NULL THEN lb.patient_name ELSE c.patient_name END';

/**
 * Ultima mensagem enviada por PESSOA do laboratorio na conversa, depois da
 * criacao da proposta (CRMLAB-217, D-348). Automatica, de sistema, com falha e
 * apagada nao contam. `sentByName` nulo = celular do laboratorio (D-173).
 *
 * `sender_type = 'agent' AND automation IS NULL` repete LITERALMENTE o predicado
 * do indice parcial `idx_messages_human_reply` (046). Subconsulta no SELECT, e
 * nao JOIN, para rodar so nas linhas da pagina, depois do LIMIT.
 */
const LAST_OUTBOUND_MESSAGE = `(
         SELECT json_build_object(
                  'sentAt', to_char(m.created_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                  'sentByName', mu.name)
           FROM messages m
           LEFT JOIN users mu ON mu.id = m.sender_id
          WHERE m.conversation_id = p.conversation_id
            AND m.tenant_id = p.tenant_id
            AND m.sender_type = 'agent' AND m.automation IS NULL
            AND m.status <> 'failed' AND m.deleted_at IS NULL
            AND m.created_at >= p.created_at
          ORDER BY m.created_at DESC
          LIMIT 1)`;

/**
 * SELECT canonico. Os nomes de paciente e de autor vem por JOIN — nunca sao
 * duplicados em `proposals` (BUSINESS_RULES §5: um numero, uma origem).
 */
const SELECT_PROPOSAL = `
  SELECT p.id, p.proposal_number, p.tenant_id, p.origin, p.conversation_id, p.created_by,
         u.name AS created_by_name,
         ${PATIENT_NAME} AS patient_name, c.patient_phone,
         p.status, p.discount_percent, p.total_price, p.reason_lost,
         p.approval_status, p.approved_by, a.name AS approved_by_name,
         p.approved_at, p.sent_at, p.closed_at, p.created_at, p.updated_at,
         p.insurance_id, p.requesting_doctor, p.doctor_id, dr.name AS doctor_name,
         p.lis_budget_number, p.lis_requisition_number, p.lis_paid_value,
         to_char(p.lis_paid_on, 'YYYY-MM-DD') AS lis_paid_on, p.lis_reconciled_at,
         to_char(lb.issued_on, 'YYYY-MM-DD') AS lis_issued_on, lb.attendant_name AS lis_attendant_name,
         (SELECT to_char(MAX(h.changed_at), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
            FROM proposal_status_history h
           WHERE h.proposal_id = p.id AND h.status = p.status) AS stage_entered_at,
         ${LAST_OUTBOUND_MESSAGE} AS last_outbound_message,
         pr.id AS reminder_id, pr.origin AS reminder_origin,
         to_char(pr.due_date, 'YYYY-MM-DD') AS reminder_due_date, pr.note AS reminder_note,
         pr.created_by AS reminder_created_by, pru.name AS reminder_created_by_name,
         to_char(pr.created_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS reminder_created_at
    ${FROM_PROPOSAL}
    LEFT JOIN users pru ON pru.id = pr.created_by
    LEFT JOIN users u ON u.id = p.created_by
    LEFT JOIN users a ON a.id = p.approved_by
    LEFT JOIN doctors dr ON dr.id = p.doctor_id`;

function mapLastOutboundMessage(raw: unknown): ProposalLastOutboundMessage | null {
  const value: unknown = typeof raw === 'string' ? safeJson(raw) : raw;
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.sentAt !== 'string') return null;
  return { sentAt: v.sentAt, sentByName: typeof v.sentByName === 'string' ? v.sentByName : null };
}

function mapOpenReminder(row: ProposalRow): ProposalReminder | null {
  if (!row.reminder_id) return null;
  return {
    id: row.reminder_id,
    origin: row.reminder_origin as ProposalReminderOrigin,
    dueDate: row.reminder_due_date ?? '',
    note: row.reminder_note ?? null,
    createdBy: row.reminder_created_by ?? null,
    createdByName: row.reminder_created_by_name ?? null,
    createdAt: row.reminder_created_at ?? '',
  };
}

/** Linha -> `Proposal` (shape de listagem/pipeline de `@crm-lab/shared`). */
export function mapProposal(row: ProposalRow): Proposal {
  return {
    id: row.id,
    proposalNumber: toNumber(row.proposal_number),
    origin: row.origin as ProposalOrigin,
    conversationId: row.conversation_id,
    patientName: row.patient_name,
    status: row.status as ProposalStatus,
    discountPercent: toNumber(row.discount_percent),
    totalPrice: toNumber(row.total_price),
    createdBy: row.created_by,
    createdByName: row.created_by_name ?? '',
    approvalStatus: row.approval_status as ApprovalStatus,
    reasonLost: (row.reason_lost as LossReason | null) ?? null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    closedAt: toIsoOrNull(row.closed_at),
    insuranceId: row.insurance_id,
    lisBudgetNumber: row.lis_budget_number,
    lisReconciledAt: toIsoOrNull(row.lis_reconciled_at),
    lisRequisitionNumber: row.lis_requisition_number,
    lisIssuedOn: row.lis_issued_on,
    lisAttendantName: row.lis_attendant_name,
    stageEnteredAt: row.stage_entered_at ?? null,
    reminder: mapOpenReminder(row),
    lastOutboundMessage: mapLastOutboundMessage(row.last_outbound_message),
  };
}

export function mapItem(row: ProposalItemRow): ProposalItem {
  return {
    id: row.id,
    examId: row.exam_id,
    examName: row.exam_name,
    quantity: toNumber(row.quantity, 1),
    unitPrice: toNumber(row.unit_price),
    priceSource: row.price_source as ProposalItem['priceSource'],
  };
}

export function mapHistory(row: HistoryRow): ProposalStageHistoryEntry {
  return {
    status: row.status as ProposalStatus,
    changedAt: toIso(row.changed_at),
    changedBy: row.changed_by,
    changedByName: row.changed_by_name,
    automation: parseAutomation(row.automation),
  };
}

/** Monta o `ProposalDetail` completo a partir das tres consultas. */
export function mapDetail(
  row: ProposalRow,
  items: ProposalItem[],
  history: ProposalStageHistoryEntry[],
  extra: {
    subtotal: number;
    rejectionReason: string | null;
    reminders: ProposalReminderEntry[];
    /** D-278: `findLisBudgetValues`. Ausente = `null`. */
    lisBudgetValues?: LisBudgetValues | null;
  },
): ProposalDetail {
  return {
    ...mapProposal(row),
    patientPhone: row.patient_phone ?? '',
    items,
    subtotal: extra.subtotal,
    approvedBy: row.approved_by,
    approvedByName: row.approved_by_name,
    approvedAt: toIsoOrNull(row.approved_at),
    rejectionReason: extra.rejectionReason,
    sentAt: toIsoOrNull(row.sent_at),
    history,
    requestingDoctor: row.requesting_doctor,
    doctorId: row.doctor_id ?? null,
    doctorName: row.doctor_name ?? null,
    lisPaidValue: row.lis_paid_value === null ? null : toNumber(row.lis_paid_value),
    lisPaidOn: row.lis_paid_on,
    reminders: extra.reminders,
    lisBudgetValues: extra.lisBudgetValues ?? null,
  };
}

interface LisBudgetValuesRow {
  insurance_1: string | null;
  value_1: unknown;
  insurance_2: string | null;
  value_2: unknown;
  insurance_3: string | null;
  value_3: unknown;
  total_value: unknown;
  net_value: unknown;
  discount_percent_1: unknown;
  discount_value_1: unknown;
  surcharge_value_1: unknown;
  discount_percent_2: unknown;
  discount_value_2: unknown;
  surcharge_value_2: unknown;
  discount_percent_3: unknown;
  discount_value_3: unknown;
  surcharge_value_3: unknown;
}

function nullableNumber(value: unknown): number | null {
  return value === null || value === undefined ? null : toNumber(value);
}

/**
 * Bruto, desconto, acrescimo e liquido do orcamento do LIS vinculado, no
 * convenio PRINCIPAL (CRMLAB-114, D-278 item 6). Bruto e liquido vem das
 * colunas geradas (`total_value`/`net_value`); desconto, percentual e
 * acrescimo, do mesmo convenio, escolhido por `principalSlot` (o espelho em
 * TS do CASE da 014/057). `null` = sem vinculo ou orcamento nao importado.
 */
export async function findLisBudgetValues(
  tx: DbTx,
  tenantId: string,
  lisBudgetNumber: string | null,
): Promise<LisBudgetValues | null> {
  if (lisBudgetNumber === null) return null;
  const result = await tx.query<LisBudgetValuesRow>(
    `SELECT insurance_1, value_1, insurance_2, value_2, insurance_3, value_3,
            total_value, net_value,
            discount_percent_1, discount_value_1, surcharge_value_1,
            discount_percent_2, discount_value_2, surcharge_value_2,
            discount_percent_3, discount_value_3, surcharge_value_3
       FROM lis_budgets
      WHERE tenant_id = $1 AND number = $2`,
    [tenantId, lisBudgetNumber],
  );
  const row = result.rows[0];
  if (!row) return null;
  const slot = principalSlot({
    insurance1: row.insurance_1,
    value1: nullableNumber(row.value_1),
    insurance2: row.insurance_2,
    value2: nullableNumber(row.value_2),
    insurance3: row.insurance_3,
    value3: nullableNumber(row.value_3),
  });
  const pick = (prefix: 'discount_percent' | 'discount_value' | 'surcharge_value'): number | null =>
    slot === null ? null : nullableNumber(row[`${prefix}_${slot}`]);
  return {
    grossValue: toNumber(row.total_value),
    discountValue: pick('discount_value') ?? 0,
    discountPercent: pick('discount_percent'),
    surchargeValue: pick('surcharge_value') ?? 0,
    netValue: toNumber(row.net_value),
  };
}

// ---------------------------------------------------------------------------
// Conversa (leitura minima)
// ---------------------------------------------------------------------------

export interface ConversationRef {
  id: string;
  patientName: string | null;
  patientPhone: string;
  status: string;
  /** Dona da conversa; `null` = fila livre. Decide a visibilidade no envio pelo cartao (D-200 item 3). */
  assignedTo: string | null;
  /** Participantes (D-263): tambem enxergam a conversa no envio pelo cartao. */
  participantIds: string[];
}

/**
 * Existencia da conversa NESTE tenant. Dentro de `withTenant`, o RLS ja esconde
 * a conversa de outro laboratorio: `null` significa "inexistente OU de outro
 * tenant", e o service converte para `NOT_FOUND` (CLAUDE.md regra 8).
 *
 * NOTA DE FRONTEIRA: a leitura pertenceria ao `ConversationService`, que ainda
 * nao existe (Onda 3). Enquanto nao existir, esta funcao e a UNICA porta do
 * dominio de propostas para `conversations`, e e so leitura. Pedido registrado
 * em `docs/STATUS.md`.
 */
export async function findConversation(
  tx: DbTx,
  conversationId: string,
): Promise<ConversationRef | null> {
  const result = await tx.query<{
    id: string;
    patient_name: string | null;
    patient_phone: string;
    status: string;
    assigned_to: string | null;
    participant_ids: string[] | null;
  }>(
    `SELECT c.id, c.patient_name, c.patient_phone, c.status, c.assigned_to,
            ARRAY(SELECT cp.user_id::text FROM conversation_participants cp
                   WHERE cp.conversation_id = c.id) AS participant_ids
       FROM conversations c WHERE c.id = $1`,
    [conversationId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    patientName: row.patient_name,
    patientPhone: row.patient_phone,
    status: row.status,
    assignedTo: row.assigned_to,
    participantIds: row.participant_ids ?? [],
  };
}

/**
 * Mensagem de sistema na conversa (WORKFLOWS §2 passo 6 e §4).
 * Equivale a `MessageService.createSystemEvent` (SERVICES.md §3), que ainda nao
 * existe; quando existir, o ProposalService passa a chama-lo e esta funcao sai.
 */
export async function insertSystemMessage(
  tx: DbTx,
  input: { tenantId: string; conversationId: string; content: string },
): Promise<string> {
  const result = await tx.query<{ id: string }>(
    `INSERT INTO messages (tenant_id, conversation_id, sender_type, sender_id,
                           content, message_type, status)
     VALUES ($1, $2, 'system', NULL, $3, 'text', 'sent')
     RETURNING id`,
    [input.tenantId, input.conversationId, input.content],
  );
  const row = result.rows[0];
  if (!row) throw new Error('INSERT em messages nao retornou linha');
  return row.id;
}

// ---------------------------------------------------------------------------
// Escrita
// ---------------------------------------------------------------------------

export interface ProposalInsert {
  tenantId: string;
  conversationId: string;
  createdBy: string;
  status: ProposalStatus;
  discountPercent: number;
  totalPrice: number;
  approvalStatus: ApprovalStatus;
  approvedBy: string | null;
  approvedAt: string | null;
  /** Convenio da proposta. `null` = particular (Onda 7). Imutavel apos a criacao. */
  insuranceId: string | null;
  /** Medico solicitante, texto livre (CRMLAB-9). `null` = nao informado. Imutavel apos a criacao. */
  requestingDoctor: string | null;
  /** Medico do cadastro (CRMLAB-188, D-328), ja validado pelo service. */
  doctorId?: string | null;
}

export interface ProposalItemInsert {
  examId: string;
  examName: string;
  quantity: number;
  unitPrice: number;
  /** Origem do snapshot de preco (Onda 7 — fallback nunca bloqueia). */
  priceSource: ProposalItem['priceSource'];
}

/**
 * Proximo `proposal_number` DESTE tenant (migracao 011). `pg_advisory_xact_lock`
 * serializa concorrentes na MESMA transacao do INSERT que segue — a trava
 * some sozinha no COMMIT/ROLLBACK, sem tabela de contador dedicada. O hash e
 * de texto (nao de UUID) para nao depender de nenhuma extensao alem da ja
 * usada em `gen_random_uuid()`.
 */
async function nextProposalNumber(tx: DbTx, tenantId: string): Promise<number> {
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1)::bigint)', [tenantId]);
  const result = await tx.query<{ next: unknown }>(
    'SELECT COALESCE(MAX(proposal_number), 0) + 1 AS next FROM proposals WHERE tenant_id = $1',
    [tenantId],
  );
  return toNumber(result.rows[0]?.next, 1);
}

/**
 * Medico do cadastro para vincular a proposta (CRMLAB-188, D-328). Leitura de
 * apoio: o RLS de `doctors` ja esconde o de outro tenant (-> `null`).
 */
export async function findDoctorRef(
  tx: DbTx,
  id: string,
): Promise<{ id: string; name: string; isActive: boolean } | null> {
  const result = await tx.query<{ id: string; name: string; is_active: boolean }>(
    'SELECT id, name, is_active FROM doctors WHERE id = $1',
    [id],
  );
  const row = result.rows[0];
  return row ? { id: row.id, name: row.name, isActive: row.is_active } : null;
}

export async function insertProposal(tx: DbTx, input: ProposalInsert): Promise<string> {
  const proposalNumber = await nextProposalNumber(tx, input.tenantId);

  const result = await tx.query<{ id: string }>(
    `INSERT INTO proposals (tenant_id, conversation_id, created_by, status,
                            discount_percent, total_price, approval_status,
                            approved_by, approved_at, insurance_id, proposal_number,
                            requesting_doctor, doctor_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     RETURNING id`,
    [
      input.tenantId,
      input.conversationId,
      input.createdBy,
      input.status,
      input.discountPercent,
      input.totalPrice,
      input.approvalStatus,
      input.approvedBy,
      input.approvedAt,
      input.insuranceId,
      proposalNumber,
      input.requestingDoctor,
      input.doctorId ?? null,
    ],
  );
  const row = result.rows[0];
  if (!row) throw new Error('INSERT em proposals nao retornou linha');
  return row.id;
}

export interface BitlabProposalInsert {
  tenantId: string;
  lisBudgetNumber: string;
  /** Login do atendente do Bitlab, ou `null` (D-195 item 5). */
  createdBy: string | null;
  /** `lis_budgets.net_value` — liquido do convenio principal (D-195 item 2, D-278 item 3). */
  totalPrice: number;
  insuranceId: string | null;
}

/**
 * Proposta de origem `bitlab` (CRMLAB-57, D-196): `novo_contato`, sem conversa,
 * sem itens, sem desconto, `approval_status 'none'`. `ON CONFLICT DO NOTHING`
 * no indice unico parcial de D-118: se outra transacao (planilha x
 * sincronizacao) ja criou a proposta desse orcamento, devolve `null` e nada e
 * gravado. O `pg_advisory_xact_lock` de `nextProposalNumber` serializa as
 * duas, entao a segunda ve a linha ja commitada.
 */
export async function insertBitlabProposal(
  tx: DbTx,
  input: BitlabProposalInsert,
): Promise<string | null> {
  const proposalNumber = await nextProposalNumber(tx, input.tenantId);
  const result = await tx.query<{ id: string }>(
    `INSERT INTO proposals (tenant_id, origin, conversation_id, created_by, status,
                            discount_percent, total_price, approval_status,
                            insurance_id, proposal_number, lis_budget_number)
     VALUES ($1, 'bitlab', NULL, $2, 'novo_contato', 0, $3, 'none', $4, $5, $6)
     ON CONFLICT (tenant_id, lis_budget_number) WHERE lis_budget_number IS NOT NULL
     DO NOTHING
     RETURNING id`,
    [
      input.tenantId,
      input.createdBy,
      input.totalPrice,
      input.insuranceId,
      proposalNumber,
      input.lisBudgetNumber,
    ],
  );
  return result.rows[0]?.id ?? null;
}

/**
 * Snapshot de nome e preco (D-004). `tenant_id` repetido por exigencia do schema.
 *
 * A ordem em que o atendente montou o orcamento vive em `position` (D-071,
 * migracao 003): o indice do item no array do request, base 0. O deslocamento
 * de 1 microssegundo em `created_at` que existia aqui foi removido — ele usava
 * uma coluna de tempo como coluna de ordem, e `position` agora e o criterio
 * primario de toda leitura (`position ASC, created_at ASC`).
 */
export async function insertItems(
  tx: DbTx,
  tenantId: string,
  proposalId: string,
  items: ProposalItemInsert[],
): Promise<void> {
  let position = 0;
  for (const item of items) {
    await tx.query(
      `INSERT INTO proposal_items (tenant_id, proposal_id, exam_id, quantity,
                                   unit_price, exam_name, "position", price_source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        tenantId,
        proposalId,
        item.examId,
        item.quantity,
        item.unitPrice,
        item.examName,
        position,
        item.priceSource,
      ],
    );
    position += 1;
  }
}

/**
 * Apaga todos os itens da proposta — usado por `updateItems` (CRMLAB-12,
 * D-132) para substituir a lista inteira dentro da MESMA transacao do
 * `insertItems` que segue. Sem regra de negocio aqui (so SQL); a checagem de
 * estagio editavel e do service.
 */
export async function deleteItems(tx: DbTx, proposalId: string): Promise<void> {
  await tx.query('DELETE FROM proposal_items WHERE proposal_id = $1', [proposalId]);
}

/**
 * Uma linha por transicao ACEITA, inclusive a criacao (`novo_contato`).
 * Invariante combinado com o seed (STATUS.md, pedido do Agent-DB-Seeds).
 */
export async function insertHistory(
  tx: DbTx,
  input: {
    tenantId: string;
    proposalId: string;
    status: ProposalStatus;
    changedBy: string | null;
    /** Motor de tempo (CRMLAB-59, D-208): a regra que moveu. */
    automation?: StageAutomation | null;
    /** Instante da transicao; ausente = `NOW()` do banco. O motor passa o `now` injetado. */
    changedAt?: Date;
  },
): Promise<void> {
  await tx.query(
    `INSERT INTO proposal_status_history (tenant_id, proposal_id, status, changed_by, automation, changed_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, COALESCE($6::timestamp, NOW()))`,
    [
      input.tenantId,
      input.proposalId,
      input.status,
      input.changedBy,
      input.automation ? JSON.stringify(input.automation) : null,
      input.changedAt ? input.changedAt.toISOString() : null,
    ],
  );
}

export interface ProposalPatch {
  status?: ProposalStatus;
  discountPercent?: number;
  totalPrice?: number;
  reasonLost?: LossReason | null;
  approvalStatus?: ApprovalStatus;
  approvedBy?: string | null;
  approvedAt?: string | null;
  sentAt?: string | null;
  closedAt?: string | null;
  /** So gravado por `updateItems` (CRMLAB-12, D-132). */
  requestingDoctor?: string | null;
  /** Idem (CRMLAB-188, D-328). `null` desvincula. */
  doctorId?: string | null;
}

const PATCH_COLUMNS: Record<keyof ProposalPatch, string> = {
  status: 'status',
  discountPercent: 'discount_percent',
  totalPrice: 'total_price',
  reasonLost: 'reason_lost',
  approvalStatus: 'approval_status',
  approvedBy: 'approved_by',
  approvedAt: 'approved_at',
  sentAt: 'sent_at',
  closedAt: 'closed_at',
  requestingDoctor: 'requesting_doctor',
  doctorId: 'doctor_id',
};

/**
 * Aplica o patch e devolve a linha ja com os JOINs. `null` = id inexistente
 * NESTE tenant (o RLS escondeu a linha) -> o service responde `NOT_FOUND`.
 */
export async function updateProposal(
  tx: DbTx,
  id: string,
  patch: ProposalPatch,
): Promise<ProposalRow | null> {
  const assignments: string[] = [];
  const params: unknown[] = [];

  for (const key of Object.keys(PATCH_COLUMNS) as Array<keyof ProposalPatch>) {
    const value = patch[key];
    if (value === undefined) continue;
    params.push(value);
    assignments.push(`${PATCH_COLUMNS[key]} = $${params.length}`);
  }

  if (assignments.length > 0) {
    params.push(id);
    const updated = await tx.query<{ id: string }>(
      `UPDATE proposals SET ${assignments.join(', ')}, updated_at = NOW()
        WHERE id = $${params.length} RETURNING id`,
      params,
    );
    if (updated.rows.length === 0) return null;
  }

  return findRowById(tx, id);
}

/**
 * Grava (ou limpa, com `null`) o nº do orcamento do LIS (CRMLAB-52, D-119).
 * Trocar ou limpar o numero solta o vinculo antigo: zera o espelho do
 * orcamento em `proposals` e o `lis_budgets.proposal_id` que apontava para
 * ca. `lis_reconciled_at` fica, porque proposta `ganho` nem chega aqui (o
 * service recusa antes). Mesmo numero = nenhuma escrita. A violacao do indice
 * unico parcial (`idx_proposals_tenant_lis_budget_number`) sobe crua para o
 * service traduzir.
 */
export async function setLisBudgetNumber(
  tx: DbTx,
  id: string,
  lisBudgetNumber: string | null,
): Promise<void> {
  await tx.query(
    `UPDATE lis_budgets SET proposal_id = NULL
      WHERE proposal_id = $1 AND number IS DISTINCT FROM $2::text`,
    [id, lisBudgetNumber],
  );
  await tx.query(
    `UPDATE proposals
        SET lis_budget_number = $2::text, lis_requisition_number = NULL,
            lis_paid_value = NULL, lis_paid_on = NULL, updated_at = NOW()
      WHERE id = $1 AND lis_budget_number IS DISTINCT FROM $2::text`,
    [id, lisBudgetNumber],
  );
}

export interface LisBudgetHolder {
  id: string;
  proposalNumber: number;
  origin: ProposalOrigin;
  status: ProposalStatus;
  conversationId: string | null;
  sentAt: string | null;
  totalPrice: number;
}

/**
 * A proposta que ja usa esse orcamento do LIS (para `details.proposalNumber`
 * e para a absorcao do cartao automatico, D-198). `FOR UPDATE`: quem chama
 * pode apaga-la na mesma transacao.
 */
export async function findLisBudgetHolder(
  tx: DbTx,
  lisBudgetNumber: string,
): Promise<LisBudgetHolder | null> {
  const result = await tx.query<{
    id: string;
    proposal_number: unknown;
    origin: string;
    status: string;
    conversation_id: string | null;
    sent_at: unknown;
    total_price: unknown;
  }>(
    `SELECT id, proposal_number, origin, status, conversation_id, sent_at, total_price
       FROM proposals WHERE lis_budget_number = $1 FOR UPDATE`,
    [lisBudgetNumber],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    proposalNumber: toNumber(row.proposal_number),
    origin: row.origin as ProposalOrigin,
    status: row.status as ProposalStatus,
    conversationId: row.conversation_id,
    sentAt: toIsoOrNull(row.sent_at),
    totalPrice: toNumber(row.total_price),
  };
}

/**
 * Apaga a proposta (so a absorcao do cartao `bitlab`, D-198). Itens e
 * historico vao em cascata; `lis_budgets.proposal_id` e
 * `messages.attached_proposal_id` viram NULL (FKs da 001/012).
 */
export async function deleteProposal(tx: DbTx, id: string): Promise<void> {
  await tx.query('DELETE FROM proposals WHERE id = $1', [id]);
}

// ---------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------

export async function findRowById(tx: DbTx, id: string): Promise<ProposalRow | null> {
  const result = await tx.query<ProposalRow>(`${SELECT_PROPOSAL} WHERE p.id = $1`, [id]);
  return result.rows[0] ?? null;
}

export async function findItems(tx: DbTx, proposalId: string): Promise<ProposalItem[]> {
  const result = await tx.query<ProposalItemRow>(
    `SELECT id, exam_id, exam_name, quantity, unit_price, price_source
       FROM proposal_items WHERE proposal_id = $1
      ORDER BY "position" ASC, created_at ASC, id ASC`,
    [proposalId],
  );
  return result.rows.map(mapItem);
}

export async function findHistory(
  tx: DbTx,
  proposalId: string,
): Promise<ProposalStageHistoryEntry[]> {
  const result = await tx.query<HistoryRow>(
    `SELECT h.status, h.changed_at, h.changed_by, u.name AS changed_by_name, h.automation
       FROM proposal_status_history h
       LEFT JOIN users u ON u.id = h.changed_by
      WHERE h.proposal_id = $1
      ORDER BY h.changed_at ASC, h.id ASC`,
    [proposalId],
  );
  return result.rows.map(mapHistory);
}

/**
 * Motivo da ultima rejeicao de desconto.
 *
 * `proposals` nao tem coluna para isso (migracao 001, dominio do Agent-DB), mas
 * `ProposalDetail.rejectionReason` faz parte do contrato compartilhado. A
 * origem unica e o audit log da decisao (BUSINESS_RULES §5 e §9) — ver D-041.
 */
export async function findRejectionReason(
  tx: DbTx,
  proposalId: string,
): Promise<string | null> {
  const result = await tx.query<{ reason: string | null }>(
    `SELECT new_values ->> 'rejectionReason' AS reason
       FROM audit_logs
      WHERE entity_type = 'proposal' AND entity_id = $1 AND action = $2
      ORDER BY timestamp DESC
      LIMIT 1`,
    [proposalId, REJECT_ACTION],
  );
  return result.rows[0]?.reason ?? null;
}

/** Acao de auditoria que carrega o motivo da rejeicao. */
export const REJECT_ACTION = 'reject_proposal_discount';

export type ProposalSortBy = 'createdAt' | 'updatedAt' | 'totalPrice' | 'status';

const SORTABLE_COLUMNS: Record<ProposalSortBy, string> = {
  createdAt: 'p.created_at',
  updatedAt: 'p.updated_at',
  totalPrice: 'p.total_price',
  status: 'p.status',
};

export function isProposalSortBy(value: string): value is ProposalSortBy {
  return Object.prototype.hasOwnProperty.call(SORTABLE_COLUMNS, value);
}

export interface ProposalListCriteria {
  statuses?: ProposalStatus[];
  conversationId?: string;
  /** D-060: resolvido por `conversations.patient_id` — proposta nao tem coluna de paciente. */
  patientId?: string;
  createdBy?: string;
  /**
   * Junto com `createdBy`: inclui as propostas `bitlab` SEM responsavel, que
   * todo o tenant ve (D-195 item 6). E o recorte do atendente.
   */
  includeUnowned?: boolean;
  approvalStatus?: ApprovalStatus;
  startDate?: string;
  endDate?: string;
  /** Nome do paciente, case-insensitive. */
  search?: string;
  /**
   * Lembrete aberto (D-272): `open` = qualquer; `due` = vencido em `today`
   * (dia de Brasilia, calculado pelo service — nunca pelo fuso do banco).
   */
  reminder?: { filter: ProposalReminderFilter; today: string };
  /** So `conversation_id IS NULL` — cartoes do Bitlab nao enviados (CRMLAB-129, D-298). */
  withoutConversation?: boolean;
  page: number;
  limit: number;
  sortBy: ProposalSortBy;
  order: 'asc' | 'desc';
}

export interface ProposalPage {
  rows: Proposal[];
  total: number;
}

export async function list(tx: DbTx, criteria: ProposalListCriteria): Promise<ProposalPage> {
  const where: string[] = [];
  const params: unknown[] = [];

  if (criteria.statuses !== undefined && criteria.statuses.length > 0) {
    params.push(criteria.statuses);
    where.push(`p.status = ANY($${params.length}::text[])`);
  }
  if (criteria.conversationId !== undefined) {
    params.push(criteria.conversationId);
    where.push(`p.conversation_id = $${params.length}`);
  }
  if (criteria.withoutConversation === true) {
    where.push('p.conversation_id IS NULL');
  }
  if (criteria.patientId !== undefined) {
    // A proposta nasce de uma conversa; o paciente mora la (D-060). O JOIN com
    // `conversations` ja existe nas duas queries abaixo, entao o filtro nao
    // custa nada — e continua dentro do `withTenant`, ou seja, sob RLS.
    params.push(criteria.patientId);
    where.push(`c.patient_id = $${params.length}`);
  }
  if (criteria.createdBy !== undefined) {
    params.push(criteria.createdBy);
    where.push(
      criteria.includeUnowned === true
        ? `(p.created_by = $${params.length} OR (p.created_by IS NULL AND p.origin = 'bitlab'))`
        : `p.created_by = $${params.length}`,
    );
  }
  if (criteria.approvalStatus !== undefined) {
    params.push(criteria.approvalStatus);
    where.push(`p.approval_status = $${params.length}`);
  }
  if (criteria.startDate !== undefined) {
    params.push(criteria.startDate);
    where.push(`p.created_at >= $${params.length}::timestamp`);
  }
  if (criteria.endDate !== undefined) {
    params.push(criteria.endDate);
    where.push(`p.created_at <= $${params.length}::timestamp`);
  }
  if (criteria.search !== undefined && criteria.search.trim() !== '') {
    // rangel: ILIKE simples resolve o volume de um laboratorio. Se a tabela
    // crescer a ponto do seq scan doer, o upgrade e um indice trigram (pg_trgm).
    const term = criteria.search.trim();
    params.push(`%${term}%`);
    const byName = `${PATIENT_NAME} ILIKE $${params.length}`;
    // CRMLAB-129 (D-298): termo so de digitos casa tambem o no do orcamento do
    // Bitlab, na forma gravada (sem zeros a esquerda, D-119 item 1).
    if (/^\d+$/.test(term)) {
      params.push(term.replace(/^0+(?=\d)/, ''));
      where.push(`(${byName} OR p.lis_budget_number = $${params.length})`);
    } else {
      where.push(byName);
    }
  }

  if (criteria.reminder !== undefined) {
    where.push('pr.id IS NOT NULL');
    if (criteria.reminder.filter === 'due') {
      params.push(criteria.reminder.today);
      where.push(`pr.due_date <= $${params.length}::date`);
    }
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const direction = criteria.order === 'asc' ? 'ASC' : 'DESC';
  // `id` como desempate: sem ele a paginacao pode repetir ou pular linhas.
  const orderSql = `ORDER BY ${SORTABLE_COLUMNS[criteria.sortBy]} ${direction}, p.id ASC`;

  const counted = await tx.query<{ total: number | string }>(
    `SELECT COUNT(*)::int AS total
       ${FROM_PROPOSAL}
       ${whereSql}`,
    params,
  );
  const total = Number(counted.rows[0]?.total ?? 0);

  const offset = (criteria.page - 1) * criteria.limit;
  const paged = await tx.query<ProposalRow>(
    `${SELECT_PROPOSAL} ${whereSql} ${orderSql}
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, criteria.limit, offset],
  );

  return { rows: paged.rows.map(mapProposal), total };
}

// ---------------------------------------------------------------------------
// Envio pelo cartao (CRMLAB-58, D-201)
// ---------------------------------------------------------------------------

/** Reserva com mais do que isto e considerada abandonada (D-201 item 1). */
export const SEND_CLAIM_TTL_SQL = "INTERVAL '2 minutes'";

/**
 * Trava a linha (`FOR UPDATE`) e diz se ha reserva de envio viva. `null` =
 * proposta inexistente NESTE tenant (o RLS escondeu). A trava vale ate o fim
 * da transacao de quem chama: e ela que serializa duas atendentes enviando o
 * mesmo cartao.
 */
export async function lockForSend(
  tx: DbTx,
  id: string,
): Promise<{ claimAlive: boolean } | null> {
  const result = await tx.query<{ claim_alive: boolean | null }>(
    `SELECT send_claim_id IS NOT NULL
              AND send_claimed_at > NOW() - ${SEND_CLAIM_TTL_SQL} AS claim_alive
       FROM proposals WHERE id = $1 FOR UPDATE`,
    [id],
  );
  const row = result.rows[0];
  if (!row) return null;
  return { claimAlive: row.claim_alive === true };
}

/** Grava a reserva. So chamar com a linha travada por `lockForSend`. */
export async function claimSend(tx: DbTx, id: string, claimId: string): Promise<void> {
  await tx.query(
    `UPDATE proposals SET send_claim_id = $2, send_claimed_at = NOW() WHERE id = $1`,
    [id, claimId],
  );
}

/** Desfaz a reserva — so a desta tentativa (`send_claim_id` confere). */
export async function releaseSend(tx: DbTx, id: string, claimId: string): Promise<void> {
  await tx.query(
    `UPDATE proposals SET send_claim_id = NULL, send_claimed_at = NULL
      WHERE id = $1 AND send_claim_id = $2`,
    [id, claimId],
  );
}

/**
 * Passo final do envio (D-201 item 3): vinculo, responsavel, `sent_at` e — se
 * o cartao ainda esta em `novo_contato` — o estagio. So escreve se a reserva
 * ainda e desta tentativa. Devolve o estagio anterior e o resultante, ou
 * `null` quando a reserva nao e mais dela.
 */
export async function finalizeSend(
  tx: DbTx,
  input: {
    id: string;
    claimId: string;
    conversationId: string;
    createdBy: string;
    status: ProposalStatus;
  },
): Promise<{ from: ProposalStatus; to: ProposalStatus } | null> {
  const current = await tx.query<{ status: string }>(
    'SELECT status FROM proposals WHERE id = $1 AND send_claim_id = $2 FOR UPDATE',
    [input.id, input.claimId],
  );
  const before = current.rows[0];
  if (!before) return null;
  const from = before.status as ProposalStatus;
  const to = from === 'novo_contato' ? input.status : from;
  await tx.query(
    `UPDATE proposals
        SET conversation_id = $2, created_by = $3, sent_at = NOW(), status = $4,
            send_claim_id = NULL, send_claimed_at = NULL, updated_at = NOW()
      WHERE id = $1`,
    [input.id, input.conversationId, input.createdBy, to],
  );
  return { from, to };
}

/** Troca a conversa vinculada (D-202 item 2). */
export async function setConversation(
  tx: DbTx,
  id: string,
  conversationId: string,
): Promise<void> {
  await tx.query(
    'UPDATE proposals SET conversation_id = $2, updated_at = NOW() WHERE id = $1',
    [id, conversationId],
  );
}

/** Troca o responsavel (D-202 item 3). */
export async function setResponsible(tx: DbTx, id: string, userId: string): Promise<void> {
  await tx.query('UPDATE proposals SET created_by = $2, updated_at = NOW() WHERE id = $1', [
    id,
    userId,
  ]);
}

/** Usuario do laboratorio para ser responsavel. `null` = inexistente neste tenant. */
export async function findTenantUser(
  tx: DbTx,
  tenantId: string,
  userId: string,
): Promise<{ id: string; role: string; isActive: boolean } | null> {
  const result = await tx.query<{ id: string; role: string; is_active: boolean }>(
    'SELECT id, role, is_active FROM users WHERE id = $1 AND tenant_id = $2',
    [userId, tenantId],
  );
  const row = result.rows[0];
  return row ? { id: row.id, role: row.role, isActive: row.is_active } : null;
}
