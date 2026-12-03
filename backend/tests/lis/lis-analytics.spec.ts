/**
 * `/api/v1/lis-budgets/*` — API_CONTRACTS.md §10.2 (Onda 9). Foco nas regras
 * mais arriscadas de BUSINESS_RULES.md §11: `MIN_ORC_RANKING` (rankings so com
 * amostra >= 20), conversao capada em 100% e dedupe por requisicao (maior
 * `paid_value` vence).
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  LisBudgetsSummary,
  ListPendingLisBudgetsResponse,
  PendingLisBudgetsSummary,
  LisBudgetsFilters,
} from '@crm-lab/shared';
import { lisAnalyticsModule } from '../../src/controllers/lis-analytics.routes.js';
import type { DbClient } from '../../src/db/types.js';
import { createTenant, createUser, type TenantRecord, type UserRecord } from '../helpers/factories.js';
import { createTestApp, type TestApp } from '../helpers/test-app.js';
import { getTestDb, resetDatabase } from '../helpers/test-db.js';

const BASE = '/api/v1/lis-budgets';

let db: DbClient;
let app: TestApp;
let tenantA: TenantRecord;
let managerA: UserRecord;
let importId: string;

async function insertImport(tenantId: string): Promise<string> {
  const result = await db.withoutTenant((tx) =>
    tx.query<{ id: string }>(
      `INSERT INTO lis_imports (tenant_id, kind, file_name, status)
       VALUES ($1, 'import', 'seed.xlsx', 'completed') RETURNING id`,
      [tenantId],
    ),
  );
  const id = result.rows[0]?.id;
  if (!id) throw new Error('falha ao inserir lis_imports de teste');
  return id;
}

async function insertAttendant(tenantId: string, name: string): Promise<string> {
  const result = await db.withoutTenant((tx) =>
    tx.query<{ id: string }>(
      `INSERT INTO attendants (tenant_id, name) VALUES ($1, $2) RETURNING id`,
      [tenantId, name],
    ),
  );
  const id = result.rows[0]?.id;
  if (!id) throw new Error('falha ao inserir attendants de teste');
  return id;
}

interface BudgetSeed {
  number: string;
  issuedOn: string;
  insurance1?: string;
  value1?: number;
  attendantId?: string | null;
  attendantName?: string | null;
  requisitionNumber?: string | null;
  requisitionValue?: number | null;
  paidValue?: number | null;
  paidOn?: string | null;
  /** `VL_APAGAR1` (D-278). Ausente = sem o campo, liquido = bruto. */
  payableValue1?: number | null;
}

async function insertBudget(tenantId: string, seed: BudgetSeed): Promise<void> {
  await db.withoutTenant((tx) =>
    tx.query(
      `INSERT INTO lis_budgets (
         tenant_id, number, issued_on, patient_name, insurance_1, value_1,
         attendant_id, attendant_name, requisition_number, requisition_value, paid_value, paid_on, import_id,
         payable_value_1
       ) VALUES ($1, $2, $3, 'Paciente Teste', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        tenantId,
        seed.number,
        seed.issuedOn,
        seed.insurance1 ?? 'Unimed',
        seed.value1 ?? 100,
        seed.attendantId ?? null,
        seed.attendantName ?? null,
        seed.requisitionNumber ?? null,
        seed.requisitionValue ?? null,
        seed.paidValue ?? null,
        seed.paidOn ?? null,
        importId,
        seed.payableValue1 ?? null,
      ],
    ),
  );
}

beforeAll(async () => {
  db = await getTestDb();
});

beforeEach(async () => {
  await resetDatabase(db);
  app = await createTestApp({ db, modules: [lisAnalyticsModule] });
  tenantA = await createTenant({ name: 'Lab A', slug: 'lab-a', db });
  managerA = await createUser({ tenantId: tenantA.id, role: 'manager', db });
  importId = await insertImport(tenantA.id);
});

describe('GET /lis-budgets/summary — MIN_ORC_RANKING (§11.5)', () => {
  it('com menos de 20 orcamentos emitidos, byAttendant/byInsurance vem vazios', async () => {
    const attendantId = await insertAttendant(tenantA.id, 'Maria');
    for (let i = 0; i < 5; i += 1) {
      await insertBudget(tenantA.id, {
        number: `A${i}`,
        issuedOn: '2026-08-10',
        attendantId,
        attendantName: 'Maria',
      });
    }

    const res = await app.agent
      .get(`${BASE}/summary?startDate=2026-08-01&endDate=2026-08-31`)
      .set(app.auth(managerA));
    const body = res.body as LisBudgetsSummary;
    expect(body.issued.count).toBe(5);
    expect(body.byAttendant).toEqual([]);
    expect(body.byInsurance).toEqual([]);
    // D-122: byAttendantDetail é relatório de comissão, NUNCA gated por
    // MIN_ORC_RANKING — o atendente aparece mesmo com volume baixo.
    expect(body.byAttendantDetail).toEqual([
      { attendantId, attendantName: 'Maria', issuedCount: 5, paidCount: 0, paidValue: 0 },
    ]);
  });

  it('com 20+ orcamentos emitidos, rankings aparecem', async () => {
    const attendantId = await insertAttendant(tenantA.id, 'Maria');
    for (let i = 0; i < 20; i += 1) {
      await insertBudget(tenantA.id, {
        number: `B${i}`,
        issuedOn: '2026-08-10',
        attendantId,
        attendantName: 'Maria',
      });
    }

    const res = await app.agent
      .get(`${BASE}/summary?startDate=2026-08-01&endDate=2026-08-31`)
      .set(app.auth(managerA));
    const body = res.body as LisBudgetsSummary;
    expect(body.issued.count).toBe(20);
    expect(body.byAttendant).toEqual([
      { attendantId, attendantName: 'Maria', issuedCount: 20, paidCount: 0, paidValue: 0 },
    ]);
    expect(body.byInsurance).toEqual([
      { insuranceName: 'Unimed', count: 20, totalValue: 2000, paidValue: 0 },
    ]);
  });
});

describe('GET /lis-budgets/summary — byInsurance lê o RECEBIDO', () => {
  it('traz paidValue por convenio e ordena por ele, nao pelo orcado', async () => {
    // Unimed orça muito e não paga nada; Particular orça pouco e paga.
    for (let i = 0; i < 18; i += 1) {
      await insertBudget(tenantA.id, {
        number: `U${i}`,
        issuedOn: '2026-08-10',
        insurance1: 'Unimed',
        value1: 100,
      });
    }
    for (let i = 0; i < 4; i += 1) {
      await insertBudget(tenantA.id, {
        number: `P${i}`,
        issuedOn: '2026-08-10',
        insurance1: 'Particular',
        value1: 100,
        requisitionNumber: `R${i}`,
        requisitionValue: 500,
        paidValue: 500,
        paidOn: '2026-08-20',
      });
    }

    const res = await app.agent
      .get(`${BASE}/summary?startDate=2026-08-01&endDate=2026-08-31`)
      .set(app.auth(managerA));
    const body = res.body as LisBudgetsSummary;

    // Orçado: Unimed 1800 > Particular 400. Recebido: só Particular, 2000.
    // A ordem segue o RECEBIDO — é ele que a tela desenha.
    expect(body.byInsurance).toEqual([
      { insuranceName: 'Particular', count: 4, totalValue: 400, paidValue: 2000 },
      { insuranceName: 'Unimed', count: 18, totalValue: 1800, paidValue: 0 },
    ]);
    // A soma do recebido por convenio bate com o KPI "Recebido".
    expect(body.paid.totalValue).toBe(2000);
  });

  it('convenio pago no periodo sem emissao nele aparece com count 0 (FULL JOIN)', async () => {
    for (let i = 0; i < 20; i += 1) {
      await insertBudget(tenantA.id, {
        number: `U${i}`,
        issuedOn: '2026-08-10',
        insurance1: 'Unimed',
        value1: 100,
      });
    }
    // Emitido em julho, pago em agosto: entra no recebido de agosto, nao no orcado.
    await insertBudget(tenantA.id, {
      number: 'ANTIGO',
      issuedOn: '2026-07-02',
      insurance1: 'Bradesco',
      value1: 900,
      requisitionNumber: 'R-ANTIGO',
      requisitionValue: 900,
      paidValue: 900,
      paidOn: '2026-08-05',
    });

    const res = await app.agent
      .get(`${BASE}/summary?startDate=2026-08-01&endDate=2026-08-31`)
      .set(app.auth(managerA));
    const body = res.body as LisBudgetsSummary;

    expect(body.byInsurance).toEqual([
      { insuranceName: 'Bradesco', count: 0, totalValue: 0, paidValue: 900 },
      { insuranceName: 'Unimed', count: 20, totalValue: 2000, paidValue: 0 },
    ]);
  });
});

describe('GET /lis-budgets/summary — conversao capada em 100% (§11.5)', () => {
  it('mais pagamentos deduplicados do que emissoes no periodo: conversionQty = 100, nunca > 100', async () => {
    // 1 orcamento emitido no periodo, mas 2 requisicoes distintas pagas no
    // mesmo periodo (pagamento de orcamentos de janelas diferentes).
    await insertBudget(tenantA.id, {
      number: 'C1',
      issuedOn: '2026-08-10',
      requisitionNumber: 'REQ-1',
      paidValue: 100,
      paidOn: '2026-08-15',
    });
    await insertBudget(tenantA.id, {
      number: 'C2',
      issuedOn: '2026-01-01', // fora do periodo de emissao
      requisitionNumber: 'REQ-2',
      paidValue: 100,
      paidOn: '2026-08-16',
    });

    const res = await app.agent
      .get(`${BASE}/summary?startDate=2026-08-01&endDate=2026-08-31`)
      .set(app.auth(managerA));
    const body = res.body as LisBudgetsSummary;
    expect(body.issued.count).toBe(1);
    expect(body.paid.count).toBe(2);
    expect(body.paid.conversionQty).toBe(100);
  });
});

describe('GET /lis-budgets/summary — dedupe por requisicao (§11.2)', () => {
  it('duas linhas com a mesma requisicao: so a de maior paid_value conta', async () => {
    await insertBudget(tenantA.id, {
      number: 'D1',
      issuedOn: '2026-08-10',
      requisitionNumber: 'REQ-D',
      paidValue: 100,
      paidOn: '2026-08-12',
    });
    await insertBudget(tenantA.id, {
      number: 'D2',
      issuedOn: '2026-08-10',
      requisitionNumber: 'REQ-D',
      paidValue: 400,
      paidOn: '2026-08-12',
    });

    const res = await app.agent
      .get(`${BASE}/summary?startDate=2026-08-01&endDate=2026-08-31`)
      .set(app.auth(managerA));
    const body = res.body as LisBudgetsSummary;
    expect(body.paid.count).toBe(1);
    expect(body.paid.totalValue).toBe(400);
  });
});

describe('GET /lis-budgets/summary — "Em Requisição" (D-125)', () => {
  it('soma requisition_value de TODA requisição emitida no período, paga ou não', async () => {
    await insertBudget(tenantA.id, {
      number: 'R1',
      issuedOn: '2026-08-10',
      requisitionNumber: 'REQ-1',
      requisitionValue: 300,
      paidValue: 300,
      paidOn: '2026-08-12',
    });
    await insertBudget(tenantA.id, {
      number: 'R2',
      issuedOn: '2026-08-15',
      requisitionNumber: 'REQ-2',
      requisitionValue: 150,
      // sem pagamento — ainda assim entra em "Em Requisição" (não é Busca Ativa)
    });
    await insertBudget(tenantA.id, {
      number: 'R3',
      issuedOn: '2026-08-20',
      // sem requisição — nunca "convertido em venda", não entra na soma
      requisitionValue: 999,
    });

    const res = await app.agent
      .get(`${BASE}/summary?startDate=2026-08-01&endDate=2026-08-31`)
      .set(app.auth(managerA));
    const body = res.body as LisBudgetsSummary;
    expect(body.requisition).toEqual({ count: 2, totalValue: 450 });
  });

  it('dedupe por requisição: duas linhas da mesma requisição contam uma vez (maior paid_value vence)', async () => {
    await insertBudget(tenantA.id, {
      number: 'R4',
      issuedOn: '2026-08-10',
      requisitionNumber: 'REQ-DUP',
      requisitionValue: 100,
      paidValue: 50,
      paidOn: '2026-08-11',
    });
    await insertBudget(tenantA.id, {
      number: 'R5',
      issuedOn: '2026-08-10',
      requisitionNumber: 'REQ-DUP',
      requisitionValue: 100,
      paidValue: 400,
      paidOn: '2026-08-11',
    });

    const res = await app.agent
      .get(`${BASE}/summary?startDate=2026-08-01&endDate=2026-08-31`)
      .set(app.auth(managerA));
    const body = res.body as LisBudgetsSummary;
    expect(body.requisition).toEqual({ count: 1, totalValue: 100 });
  });
});

describe('GET /lis-budgets/pending — Busca Ativa', () => {
  it('so requisicoes SEM pagamento aparecem, com ageBand pela idade em dias', async () => {
    await insertBudget(tenantA.id, {
      number: 'P1',
      issuedOn: '2026-08-01',
      requisitionNumber: 'REQ-P1',
      paidValue: 0,
    });
    await insertBudget(tenantA.id, {
      number: 'P2',
      issuedOn: '2026-08-10',
      requisitionNumber: 'REQ-P2',
      paidValue: 500, // ja paga: nao entra na Busca Ativa
      paidOn: '2026-08-11',
    });

    const list = await app.agent.get(`${BASE}/pending`).set(app.auth(managerA));
    const listBody = list.body as ListPendingLisBudgetsResponse;
    expect(listBody.budgets).toHaveLength(1);
    expect(listBody.budgets[0]?.number).toBe('P1');

    const summary = await app.agent.get(`${BASE}/pending/summary`).set(app.auth(managerA));
    const summaryBody = summary.body as PendingLisBudgetsSummary;
    expect(summaryBody.total.count).toBe(1);
    // as 4 chaves sempre presentes, mesmo as zeradas (mesmo principio de lossReasons).
    expect(Object.keys(summaryBody.byAgeBand).sort()).toEqual(['0-7', '16-30', '30+', '8-15'].sort());
  });
});

describe('GET /lis-budgets/pending — periodo (D-334)', () => {
  async function seedPendingAcrossPeriod(): Promise<void> {
    await insertBudget(tenantA.id, { number: 'OLD', issuedOn: '2026-07-10', requisitionNumber: 'REQ-OLD', paidValue: 0 });
    await insertBudget(tenantA.id, { number: 'IN1', issuedOn: '2026-08-05', requisitionNumber: 'REQ-IN1', paidValue: 0, value1: 200 });
    await insertBudget(tenantA.id, { number: 'IN2', issuedOn: '2026-08-20', requisitionNumber: 'REQ-IN2', paidValue: 0, value1: 300 });
    await insertBudget(tenantA.id, { number: 'NEW', issuedOn: '2026-09-02', requisitionNumber: 'REQ-NEW', paidValue: 0 });
  }

  it('sem datas devolve a fila inteira, como antes', async () => {
    await seedPendingAcrossPeriod();

    const list = await app.agent.get(`${BASE}/pending`).set(app.auth(managerA));
    expect((list.body as ListPendingLisBudgetsResponse).budgets).toHaveLength(4);

    const summary = await app.agent.get(`${BASE}/pending/summary`).set(app.auth(managerA));
    expect((summary.body as PendingLisBudgetsSummary).total.count).toBe(4);
  });

  it('com startDate/endDate recorta por issuedOn, na lista e no summary', async () => {
    await seedPendingAcrossPeriod();
    const qs = '?startDate=2026-08-01&endDate=2026-08-31';

    const list = await app.agent.get(`${BASE}/pending${qs}`).set(app.auth(managerA));
    expect(list.status).toBe(200);
    const body = list.body as ListPendingLisBudgetsResponse;
    expect(body.budgets.map((b) => b.number).sort()).toEqual(['IN1', 'IN2']);
    expect(body.pagination.total).toBe(2);

    const summary = await app.agent.get(`${BASE}/pending/summary${qs}`).set(app.auth(managerA));
    const summaryBody = summary.body as PendingLisBudgetsSummary;
    expect(summaryBody.total).toEqual({ count: 2, value: 500 });
  });

  it('requisicao paga por um orcamento fora do periodo nao volta como pendente', async () => {
    // Mesmo REQ: o orcamento no periodo esta com 0, o "irmao" fora do periodo foi pago.
    await insertBudget(tenantA.id, { number: 'A1', issuedOn: '2026-08-10', requisitionNumber: 'REQ-X', paidValue: 0 });
    await insertBudget(tenantA.id, {
      number: 'A2', issuedOn: '2026-07-01', requisitionNumber: 'REQ-X', paidValue: 400, paidOn: '2026-07-02',
    });

    const list = await app.agent
      .get(`${BASE}/pending?startDate=2026-08-01&endDate=2026-08-31`)
      .set(app.auth(managerA));
    expect((list.body as ListPendingLisBudgetsResponse).budgets).toHaveLength(0);
  });

  it('endDate antes de startDate e VALIDATION_ERROR', async () => {
    const res = await app.agent
      .get(`${BASE}/pending?startDate=2026-08-31&endDate=2026-08-01`)
      .set(app.auth(managerA));
    expect(res.status).toBe(400);
    expect((res.body as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');

    const summary = await app.agent
      .get(`${BASE}/pending/summary?startDate=31-08-2026`)
      .set(app.auth(managerA));
    expect(summary.status).toBe(400);
  });
});

describe('GET /lis-budgets/filters', () => {
  it('so lista atendentes/convenios que aparecem em algum lis_budgets do tenant', async () => {
    const attendantId = await insertAttendant(tenantA.id, 'Maria');
    await insertAttendant(tenantA.id, 'Nunca usada'); // nao referenciada em lis_budgets
    await insertBudget(tenantA.id, {
      number: 'F1',
      issuedOn: '2026-08-01',
      attendantId,
      attendantName: 'Maria',
    });

    const res = await app.agent.get(`${BASE}/filters`).set(app.auth(managerA));
    const body = res.body as LisBudgetsFilters;
    expect(body.attendants).toEqual([{ id: attendantId, name: 'Maria' }]);
    expect(body.issuedOnRange).toEqual({ min: '2026-08-01', max: '2026-08-01' });
  });
});

describe('GET /lis-budgets/summary — bruto, desconto e liquido dos emitidos (CRMLAB-114, D-278)', () => {
  it('soma o liquido ao lado do bruto; orcamento sem VL_APAGAR entra com o bruto', async () => {
    await insertBudget(tenantA.id, { number: 'D1', issuedOn: '2026-08-10', value1: 200, payableValue1: 180 });
    await insertBudget(tenantA.id, { number: 'D2', issuedOn: '2026-08-11', value1: 100 });

    const res = await app.agent
      .get(`${BASE}/summary?startDate=2026-08-01&endDate=2026-08-31`)
      .set(app.auth(managerA));
    expect(res.status).toBe(200);
    const body = res.body as LisBudgetsSummary;
    expect(body.issued).toEqual({
      count: 2,
      totalValue: 300,
      averageTicket: 150,
      netValue: 280,
      discountValue: 20,
      netAverageTicket: 140,
    });
  });
});

describe('/lis-budgets — papéis da Busca Ativa (CRMLAB-207, D-343)', () => {
  const ACTIVE_SEARCH_PATHS = ['/pending', '/pending/summary', '/filters'];
  const MANAGER_ONLY_PATHS = ['', '/summary', '/by-doctor'];

  it('atendente le a Busca Ativa com a carteira inteira do tenant (de outras atendentes tambem)', async () => {
    const attendantUser = await createUser({ tenantId: tenantA.id, role: 'attendant', db });
    const outra = await insertAttendant(tenantA.id, 'Outra');
    await insertBudget(tenantA.id, {
      number: 'P1',
      issuedOn: '2026-08-01',
      requisitionNumber: 'REQ-P1',
      paidValue: 0,
      attendantId: outra,
      attendantName: 'Outra',
    });

    for (const path of ACTIVE_SEARCH_PATHS) {
      const res = await app.agent.get(`${BASE}${path}`).set(app.auth(attendantUser));
      expect(res.status, path).toBe(200);
    }
    const list = await app.agent.get(`${BASE}/pending`).set(app.auth(attendantUser));
    const body = list.body as ListPendingLisBudgetsResponse;
    expect(body.budgets.map((b) => b.number)).toEqual(['P1']);
  });

  it('atendente continua sem Conferencia, Resultados e por medico (403)', async () => {
    const attendantUser = await createUser({ tenantId: tenantA.id, role: 'attendant', db });
    for (const path of MANAGER_ONLY_PATHS) {
      const res = await app.agent.get(`${BASE}${path}`).set(app.auth(attendantUser));
      expect(res.status, path || '/').toBe(403);
      expect((res.body as { error: { code: string } }).error.code).toBe('FORBIDDEN');
    }
  });

  it('representante nao ve a Busca Ativa (403)', async () => {
    const rep = await createUser({ tenantId: tenantA.id, role: 'representative', db });
    for (const path of ACTIVE_SEARCH_PATHS) {
      const res = await app.agent.get(`${BASE}${path}`).set(app.auth(rep));
      expect(res.status, path).toBe(403);
    }
  });
});
