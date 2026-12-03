/**
 * Timeline por dia — CRMLAB-203, D-341 (API_CONTRACTS.md §2c):
 *   GET /api/v1/patients/:id/timeline/days
 *   GET /api/v1/patients/:id/timeline/days/:day
 *
 * O que estes testes provam:
 *   - o dia e a data LOCAL do laboratorio (22h30 de Brasilia nao vira o dia
 *     seguinte), e o fuso vem de `businessHours.timezone`;
 *   - contagem de mensagens e de entradas por dia, paginacao por DIA;
 *   - o dia traz o `Message` completo (texto inteiro, sem o corte de 160) e as
 *     linhas de evento (conversa, orcamento, estagio) na ordem da conversa;
 *   - o mesmo recorte por papel da timeline (D-060);
 *   - `day` invalido e 400; paciente de outro laboratorio e 404.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { patientModule } from '../../src/controllers/patient.routes.js';
import type { DbClient } from '../../src/db/types.js';
import {
  createConversation,
  createExam,
  createProposal,
  createTenant,
  createUser,
  type ExamRecord,
  type TenantRecord,
  type UserRecord,
} from '../helpers/factories.js';
import { createTestApp, type TestApp } from '../helpers/test-app.js';
import { getTestDb, resetDatabase } from '../helpers/test-db.js';
import {
  createMessage,
  createPatient,
  createStatusHistory,
  linkConversation,
  setProposalCreatedAt,
  type PatientRecord,
} from './helpers.js';

const BASE = '/api/v1/patients';

interface DayEntry {
  id: string;
  kind: string;
  at: string;
  message?: { id: string; content: string; senderType: string; senderName: string | null };
  [key: string]: unknown;
}

let db: DbClient;
let app: TestApp;
let tenantA: TenantRecord;
let tenantB: TenantRecord;
let managerA: UserRecord;
let ana: UserRecord;
let bia: UserRecord;
let exam: ExamRecord;
let patient: PatientRecord;

beforeAll(async () => {
  db = await getTestDb();
});

beforeEach(async () => {
  await resetDatabase(db);
  app = await createTestApp({ db, modules: [patientModule] });
  tenantA = await createTenant({ name: 'Lab A', slug: 'lab-a', db });
  tenantB = await createTenant({ name: 'Lab B', slug: 'lab-b', db });
  managerA = await createUser({ tenantId: tenantA.id, role: 'manager', name: 'Gestora', db });
  ana = await createUser({ tenantId: tenantA.id, role: 'attendant', name: 'Ana', db });
  bia = await createUser({ tenantId: tenantA.id, role: 'attendant', name: 'Bia', db });
  exam = await createExam({ tenantId: tenantA.id, db });
  patient = await createPatient({ tenantId: tenantA.id, name: 'Joao Santos', db });
});

async function setTimezone(tenantId: string, timezone: string): Promise<void> {
  const hours = { timezone, days: { mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null } };
  await db.withoutTenant((tx) =>
    tx.query(
      `INSERT INTO tenant_settings (tenant_id, business_hours) VALUES ($1, $2::jsonb)
       ON CONFLICT (tenant_id) DO UPDATE SET business_hours = $2::jsonb`,
      [tenantId, JSON.stringify(hours)],
    ),
  );
}

/** Conversa da Ana ligada ao paciente, aberta em `createdAt` (UTC). */
async function conversaDaAna(createdAt: string): Promise<string> {
  const conversa = await createConversation({
    tenantId: tenantA.id,
    assignedTo: ana.id,
    patientName: 'Joao Santos',
    channel: 'whatsapp',
    db,
  });
  await linkConversation(conversa.id, patient.id, { db });
  await db.withoutTenant((tx) =>
    tx.query(`UPDATE conversations SET created_at = $2::timestamp WHERE id = $1`, [conversa.id, createdAt]),
  );
  return conversa.id;
}

/**
 * Datas em UTC (como o banco guarda). Em Brasilia (UTC-3):
 *   2026-12-01 15:00Z -> 01/12 12:00
 *   2026-12-02 13:00Z -> 02/12 10:00
 *   2026-12-03 01:30Z -> 02/12 22:30  (no dia 02 local, nao no 03)
 */
async function tresMensagens(conversationId: string): Promise<void> {
  await createMessage({
    tenantId: tenantA.id,
    conversationId,
    content: 'primeiro dia',
    createdAt: '2026-12-01T15:00:00',
    db,
  });
  await createMessage({
    tenantId: tenantA.id,
    conversationId,
    content: 'manha do dia 2',
    createdAt: '2026-12-02T13:00:00',
    db,
  });
  await createMessage({
    tenantId: tenantA.id,
    conversationId,
    senderType: 'agent',
    senderId: ana.id,
    content: 'noite do dia 2',
    createdAt: '2026-12-03T01:30:00',
    db,
  });
}

describe('GET /patients/:id/timeline/days', () => {
  it('agrupa pelo dia LOCAL do laboratorio, mais recente primeiro', async () => {
    const conversationId = await conversaDaAna('2026-12-01T14:00:00');
    await tresMensagens(conversationId);

    const res = await app.agent
      .get(`${BASE}/${patient.id}/timeline/days`)
      .set(app.auth(managerA))
      .expect(200);

    expect(res.body.timezone).toBe('America/Sao_Paulo');
    expect(res.body.days).toEqual([
      { day: '2026-12-02', messageCount: 2, entryCount: 2 },
      // A abertura da conversa conta em `entryCount`, nao em `messageCount`.
      { day: '2026-12-01', messageCount: 1, entryCount: 2 },
    ]);
    expect(res.body.pagination).toMatchObject({ page: 1, limit: 30, total: 2, totalPages: 1 });
  });

  it('usa o fuso configurado no laboratorio', async () => {
    await setTimezone(tenantA.id, 'UTC');
    const conversationId = await conversaDaAna('2026-12-01T14:00:00');
    await tresMensagens(conversationId);

    const res = await app.agent
      .get(`${BASE}/${patient.id}/timeline/days?kind=message`)
      .set(app.auth(managerA))
      .expect(200);

    expect(res.body.timezone).toBe('UTC');
    expect(res.body.days.map((d: { day: string }) => d.day)).toEqual([
      '2026-12-03',
      '2026-12-02',
      '2026-12-01',
    ]);
  });

  it('pagina por dia e respeita order=asc', async () => {
    const conversationId = await conversaDaAna('2026-11-20T14:00:00');
    for (const dia of ['21', '22', '23']) {
      await createMessage({
        tenantId: tenantA.id,
        conversationId,
        content: `dia ${dia}`,
        createdAt: `2026-11-${dia}T15:00:00`,
        db,
      });
    }
    const headers = app.auth(managerA);

    const p1 = await app.agent
      .get(`${BASE}/${patient.id}/timeline/days?kind=message&limit=2&page=1`)
      .set(headers)
      .expect(200);
    const p2 = await app.agent
      .get(`${BASE}/${patient.id}/timeline/days?kind=message&limit=2&page=2`)
      .set(headers)
      .expect(200);
    expect(p1.body.days.map((d: { day: string }) => d.day)).toEqual(['2026-11-23', '2026-11-22']);
    expect(p2.body.days.map((d: { day: string }) => d.day)).toEqual(['2026-11-21']);
    expect(p1.body.pagination).toMatchObject({ total: 3, totalPages: 2 });

    const asc = await app.agent
      .get(`${BASE}/${patient.id}/timeline/days?kind=message&order=asc`)
      .set(headers)
      .expect(200);
    expect(asc.body.days[0].day).toBe('2026-11-21');
  });

  it('limit acima de 100 e 400', async () => {
    await app.agent
      .get(`${BASE}/${patient.id}/timeline/days?limit=101`)
      .set(app.auth(managerA))
      .expect(400);
  });
});

describe('GET /patients/:id/timeline/days/:day', () => {
  it('traz o dia inteiro em ordem de conversa, com o Message completo e os eventos', async () => {
    const conversationId = await conversaDaAna('2026-12-02T12:50:00');
    await tresMensagens(conversationId);
    const longo = 'y'.repeat(400);
    await createMessage({
      tenantId: tenantA.id,
      conversationId,
      content: longo,
      createdAt: '2026-12-02T14:00:00',
      db,
    });
    const proposta = await createProposal({
      tenantId: tenantA.id,
      conversationId,
      createdBy: ana.id,
      status: 'orcamento_enviado',
      items: [{ examId: exam.id, examName: exam.name, unitPrice: 89.9 }],
      db,
    });
    await setProposalCreatedAt(proposta.id, '2026-12-02T14:30:00', db);
    await createStatusHistory({
      tenantId: tenantA.id,
      proposalId: proposta.id,
      status: 'orcamento_enviado',
      changedBy: ana.id,
      changedAt: '2026-12-02T14:31:00',
      db,
    });

    const res = await app.agent
      .get(`${BASE}/${patient.id}/timeline/days/2026-12-02`)
      .set(app.auth(managerA))
      .expect(200);

    expect(res.body.day).toBe('2026-12-02');
    expect(res.body.truncated).toBe(false);
    const entries = res.body.entries as DayEntry[];
    expect(entries.map((e) => e.kind)).toEqual([
      'conversation_started',
      'message',
      'message',
      'proposal_created',
      'proposal_stage_changed',
      // 22h30 local (01:30Z do dia 3) fecha o dia 2.
      'message',
    ]);
    // A mensagem do dia 1 nao entra.
    expect(JSON.stringify(res.body)).not.toContain('primeiro dia');

    const [, manha, longa, , , noite] = entries;
    expect(manha?.message).toMatchObject({ content: 'manha do dia 2', senderType: 'patient' });
    expect(manha?.id).toBe(`message:${manha?.message?.id ?? ''}`);
    // Texto inteiro, sem o corte de 160 da timeline corrida.
    expect(longa?.message?.content).toBe(longo);
    expect(noite?.message).toMatchObject({ content: 'noite do dia 2', senderType: 'agent', senderName: 'Ana' });
    expect(noite?.at).toBe('2026-12-03T01:30:00.000Z');
    expect(entries[3]).toMatchObject({ proposalId: proposta.id, status: 'orcamento_enviado' });
  });

  it('order=desc inverte e kind filtra', async () => {
    const conversationId = await conversaDaAna('2026-12-02T12:50:00');
    await tresMensagens(conversationId);

    const res = await app.agent
      .get(`${BASE}/${patient.id}/timeline/days/2026-12-02?kind=message&order=desc`)
      .set(app.auth(managerA))
      .expect(200);
    const contents = (res.body.entries as DayEntry[]).map((e) => e.message?.content);
    expect(contents).toEqual(['noite do dia 2', 'manha do dia 2']);
  });

  it('dia sem nada devolve lista vazia', async () => {
    const res = await app.agent
      .get(`${BASE}/${patient.id}/timeline/days/2026-01-15`)
      .set(app.auth(managerA))
      .expect(200);
    expect(res.body).toEqual({ day: '2026-01-15', entries: [], truncated: false });
  });

  it.each(['2026-02-30', 'ontem', '2026-1-05'])('day invalido (%s) e 400', async (day) => {
    const res = await app.agent
      .get(`${BASE}/${patient.id}/timeline/days/${day}`)
      .set(app.auth(managerA))
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('recorte por papel (D-060)', () => {
  it('a atendente nao ve o dia nem a mensagem da conversa da colega', async () => {
    const minha = await conversaDaAna('2026-12-01T14:00:00');
    await createMessage({
      tenantId: tenantA.id,
      conversationId: minha,
      content: 'visivel para a Ana',
      createdAt: '2026-12-01T15:00:00',
      db,
    });
    const daColega = await createConversation({ tenantId: tenantA.id, assignedTo: bia.id, db });
    await linkConversation(daColega.id, patient.id, { db });
    await db.withoutTenant((tx) =>
      tx.query(`UPDATE conversations SET created_at = '2026-12-02T14:00:00' WHERE id = $1`, [daColega.id]),
    );
    await createMessage({
      tenantId: tenantA.id,
      conversationId: daColega.id,
      content: 'segredo da Bia',
      createdAt: '2026-12-02T15:00:00',
      db,
    });

    const dias = await app.agent
      .get(`${BASE}/${patient.id}/timeline/days`)
      .set(app.auth(ana))
      .expect(200);
    expect(dias.body.days.map((d: { day: string }) => d.day)).toEqual(['2026-12-01']);

    const dia = await app.agent
      .get(`${BASE}/${patient.id}/timeline/days/2026-12-02`)
      .set(app.auth(ana))
      .expect(200);
    expect(dia.body.entries).toEqual([]);

    const gestora = await app.agent
      .get(`${BASE}/${patient.id}/timeline/days/2026-12-02`)
      .set(app.auth(managerA))
      .expect(200);
    expect(JSON.stringify(gestora.body)).toContain('segredo da Bia');
  });
});

describe('isolamento multitenant', () => {
  it('paciente do tenant B responde 404 nos dois endpoints', async () => {
    const alheio = await createPatient({ tenantId: tenantB.id, db });
    const headers = app.auth(managerA);
    const dias = await app.agent.get(`${BASE}/${alheio.id}/timeline/days`).set(headers).expect(404);
    expect(dias.body.error.code).toBe('NOT_FOUND');
    const dia = await app.agent
      .get(`${BASE}/${alheio.id}/timeline/days/2026-12-02`)
      .set(headers)
      .expect(404);
    expect(dia.body.error.code).toBe('NOT_FOUND');
  });
});
