/**
 * Migracoes 077/078 — conselho do medico e carga unica dos solicitantes das
 * requisicoes particulares (CRMLAB-211, D-344). Roda o proprio arquivo da 078
 * sobre requisicoes que reproduzem o Bitlab e confere: so particular, so
 * identificado, conselho normalizado, nome mais recente, quem ja existe nao
 * muda, Nutricionista semeada, isolamento por tenant e idempotencia.
 */
import { readFile } from 'node:fs/promises';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DbClient } from '../../src/db/types.js';
import { createTenant, type TenantRecord } from '../helpers/factories.js';
import { getTestDb, resetDatabase } from '../helpers/test-db.js';

const SQL_URL = new URL('../../migrations/078_doctor_particular_load.sql', import.meta.url);

let db: DbClient;
let tenantA: TenantRecord;
let tenantB: TenantRecord;
let seq = 0;

beforeAll(async () => {
  db = await getTestDb();
});

beforeEach(async () => {
  await resetDatabase(db);
  tenantA = await createTenant({ name: 'Lab A', slug: 'lab-a', db });
  tenantB = await createTenant({ name: 'Lab B', slug: 'lab-b', db });
});

async function runMigration(): Promise<void> {
  const sql = await readFile(SQL_URL, 'utf8');
  await db.withoutTenant((tx) => tx.exec(sql));
}

interface Req {
  type?: string | null;
  name?: string | null;
  council?: string | null;
  crm?: string | null;
  uf?: string | null;
  at?: string;
}

async function requisition(tenantId: string, req: Req): Promise<void> {
  seq += 1;
  await db.withoutTenant((tx) =>
    tx.query(
      `INSERT INTO lis_requisitions (tenant_id, number, requested_at, insurance_type,
         requesting_doctor_name, requesting_doctor_council, requesting_doctor_crm, requesting_doctor_uf)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        tenantId,
        `01-${seq}`,
        req.at ?? '2026-11-01 10:00:00',
        req.type === undefined ? 'Particular' : req.type,
        req.name === undefined ? 'Dra. Ana' : req.name,
        req.council ?? null,
        req.crm === undefined ? '12345' : req.crm,
        req.uf === undefined ? 'SC' : req.uf,
      ],
    ),
  );
}

interface DoctorRowDb {
  name: string;
  council: string | null;
  crm: string | null;
  crm_uf: string | null;
  specialty_id: string | null;
  responsible_user_id: string | null;
  is_active: boolean;
  notes: string | null;
}

async function doctors(tenantId: string): Promise<DoctorRowDb[]> {
  const result = await db.withoutTenant((tx) =>
    tx.query<DoctorRowDb>(
      `SELECT name, council, crm, crm_uf, specialty_id, responsible_user_id, is_active, notes
         FROM doctors WHERE tenant_id = $1 ORDER BY council, crm`,
      [tenantId],
    ),
  );
  return result.rows;
}

describe('migração 078 — carga dos solicitantes particulares', () => {
  it('cria um médico por conselho/número/UF, só das requisições particulares identificadas', async () => {
    await requisition(tenantA.id, { name: 'Dra. Ana Antiga', at: '2026-01-10 09:00:00' });
    await requisition(tenantA.id, { name: 'Dra. Ana Souza', at: '2026-11-20 09:00:00' });
    await requisition(tenantA.id, { name: 'Nutri Bia', council: 'crn', crm: '12345' });
    await requisition(tenantA.id, { name: 'Dr. Dente', council: 'CRO', crm: '777' });
    await requisition(tenantA.id, { name: 'Dr. Fisio', council: 'CREFITO', crm: '888' });
    await requisition(tenantA.id, { type: 'Convenio', name: 'Dr. Convênio', crm: '5555' });
    await requisition(tenantA.id, { type: 'Hibrido', name: 'Dr. Híbrido', crm: '6666' });
    await requisition(tenantA.id, { name: 'Coringa', crm: '1' });
    await requisition(tenantA.id, { name: 'Sem UF', crm: '9999', uf: null });
    await requisition(tenantA.id, { name: null, crm: '4444' });
    await requisition(tenantA.id, { name: 'Longo', crm: '12345678901' });

    await runMigration();

    const rows = await doctors(tenantA.id);
    expect(rows.map((r) => [r.council, r.crm, r.crm_uf, r.name])).toEqual([
      ['CRM', '12345', 'SC', 'Dra. Ana Souza'],
      ['CRN', '12345', 'SC', 'Nutri Bia'],
      ['CRO', '777', 'SC', 'Dr. Dente'],
      ['OUTRO', '888', 'SC', 'Dr. Fisio'],
    ]);
    for (const row of rows) {
      expect(row.specialty_id).toBeNull();
      expect(row.responsible_user_id).toBeNull();
      expect(row.is_active).toBe(true);
      expect(row.notes).toContain('CRMLAB-211');
    }
  });

  it('não mexe em quem já está cadastrado (ativo ou inativo) e é idempotente', async () => {
    await db.withoutTenant((tx) =>
      tx.query(
        `INSERT INTO doctors (tenant_id, name, council, crm, crm_uf, is_active)
         VALUES ($1, 'Dra. Ana Cadastrada', 'CRM', '12345', 'SC', false)`,
        [tenantA.id],
      ),
    );
    await requisition(tenantA.id, { name: 'Dra. Ana Souza' });
    await requisition(tenantA.id, { name: 'Dr. Novo', crm: '2222' });

    await runMigration();
    await runMigration();

    const rows = await doctors(tenantA.id);
    expect(rows.map((r) => [r.crm, r.name, r.is_active])).toEqual([
      ['12345', 'Dra. Ana Cadastrada', false],
      ['2222', 'Dr. Novo', true],
    ]);
  });

  it('respeita o laboratório e semeia Nutricionista em todos', async () => {
    await requisition(tenantA.id, { name: 'Dra. Ana' });

    await runMigration();
    await runMigration();

    expect(await doctors(tenantB.id)).toHaveLength(0);
    const specialties = await db.withoutTenant((tx) =>
      tx.query<{ tenant_id: string }>(
        `SELECT tenant_id FROM doctor_specialties WHERE normalized_name = 'nutricionista'`,
      ),
    );
    expect(specialties.rows.map((r) => r.tenant_id).sort()).toEqual([tenantA.id, tenantB.id].sort());
  });
});

describe('migração 077 — conselho no cadastro', () => {
  it('exige conselho junto com o número e deixa CRN e CRM com o mesmo número', async () => {
    await db.withoutTenant((tx) =>
      tx.query(
        `INSERT INTO doctors (tenant_id, name, council, crm, crm_uf) VALUES
           ($1, 'Médico', 'CRM', '1234', 'SC'), ($1, 'Nutri', 'CRN', '1234', 'SC')`,
        [tenantA.id],
      ),
    );
    await expect(
      db.withoutTenant((tx) =>
        tx.query(`INSERT INTO doctors (tenant_id, name, council, crm, crm_uf) VALUES ($1, 'Dup', 'CRN', '1234', 'SC')`, [
          tenantA.id,
        ]),
      ),
    ).rejects.toThrow();
    await expect(
      db.withoutTenant((tx) =>
        tx.query(`INSERT INTO doctors (tenant_id, name, crm, crm_uf) VALUES ($1, 'Sem conselho', '99', 'SC')`, [
          tenantA.id,
        ]),
      ),
    ).rejects.toThrow();
    await expect(
      db.withoutTenant((tx) =>
        tx.query(`INSERT INTO doctors (tenant_id, name, council) VALUES ($1, 'Só conselho', 'CRM')`, [tenantA.id]),
      ),
    ).rejects.toThrow();
  });
});
