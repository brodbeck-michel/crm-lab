/**
 * Migração 080 — tipo `visita` no registro manual da ficha do médico (D-347).
 * Num banco isolado, volta o CHECK para o da 052, grava registros antigos, roda
 * o próprio arquivo (duas vezes: é idempotente) e confere que as linhas antigas
 * ficam idênticas, que `visita` passa a valer e que tipo desconhecido não.
 */
import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DbClient } from '../../src/db/types.js';
import { createTenant, createUser } from '../helpers/factories.js';
import { createIsolatedTestDb } from '../helpers/test-db.js';

const SQL_URL = new URL('../../migrations/080_doctor_interaction_visit_type.sql', import.meta.url);

let db: DbClient;
let before: Array<Record<string, unknown>>;
let insert: (type: string) => Promise<unknown>;

async function allRows(): Promise<Array<Record<string, unknown>>> {
  const result = await db.withoutTenant((tx) =>
    tx.query<Record<string, unknown>>('SELECT * FROM doctor_interactions ORDER BY type'),
  );
  return result.rows;
}

beforeAll(async () => {
  db = await createIsolatedTestDb();
  // Estado de antes da 080: o CHECK original da 052.
  await db.withoutTenant((tx) =>
    tx.exec(`ALTER TABLE doctor_interactions DROP CONSTRAINT doctor_interactions_type_check;
             ALTER TABLE doctor_interactions ADD CONSTRAINT doctor_interactions_type_check
               CHECK (type IN ('ligacao', 'email', 'whatsapp'));`),
  );
  const tenant = await createTenant({ name: 'Lab A', slug: 'lab-a', db });
  const user = await createUser({ tenantId: tenant.id, db });
  const doctor = await db.withoutTenant((tx) =>
    tx.query<{ id: string }>(`INSERT INTO doctors (tenant_id, name) VALUES ($1, 'Dra. Helena') RETURNING id`, [tenant.id]),
  );
  insert = (type) =>
    db.withoutTenant((tx) =>
      tx.query(
        `INSERT INTO doctor_interactions (tenant_id, doctor_id, type, occurred_at, description, created_by)
         VALUES ($1, $2, $3, '2026-10-01T12:00:00Z', 'Registro', $4)`,
        [tenant.id, doctor.rows[0]?.id, type, user.id],
      ),
    );
  for (const type of ['ligacao', 'email', 'whatsapp']) await insert(type);
  await expect(insert('visita')).rejects.toThrow();
  before = await allRows();

  const sql = await readFile(SQL_URL, 'utf8');
  await db.withoutTenant((tx) => tx.exec(sql));
  await db.withoutTenant((tx) => tx.exec(sql));
}, 60_000);

describe('migração 080', () => {
  it('não altera os registros antigos', async () => {
    expect(before).toHaveLength(3);
    expect(await allRows()).toEqual(before);
  });

  it('aceita `visita` e continua recusando tipo desconhecido', async () => {
    await expect(insert('visita')).resolves.toBeDefined();
    await expect(insert('sms')).rejects.toThrow();
  });
});
