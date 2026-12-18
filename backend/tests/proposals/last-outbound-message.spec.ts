/**
 * Última mensagem enviada ao paciente na proposta (CRMLAB-217, D-348).
 *
 * `lastOutboundMessage` em `GET /proposals` e `GET /proposals/:id`: só mensagem
 * de pessoa do laboratório, entregue ao canal e posterior à proposta.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { ListProposalsResponse, Proposal, ProposalDetail } from '@crm-lab/shared';
import { proposalModule } from '../../src/controllers/proposal.routes.js';
import type { DbClient } from '../../src/db/types.js';
import {
  createConversation,
  createProposal,
  createTenant,
  createUser,
  type TenantRecord,
  type UserRecord,
} from '../helpers/factories.js';
import { createTestApp, type TestApp } from '../helpers/test-app.js';
import { getTestDb, resetDatabase } from '../helpers/test-db.js';

let db: DbClient;
let app: TestApp;
let tenant: TenantRecord;
let ana: UserRecord;
let gestora: UserRecord;
let conversationId: string;
let proposalId: string;

interface MessageInput {
  at: string;
  senderType?: 'agent' | 'patient' | 'system';
  senderId?: string | null;
  automation?: string | null;
  status?: string;
  deleted?: boolean;
  conversation?: string;
  tenantId?: string;
}

async function message(input: MessageInput): Promise<void> {
  await db.withoutTenant((tx) =>
    tx.query(
      `INSERT INTO messages (tenant_id, conversation_id, sender_type, sender_id, content,
                             message_type, status, automation, deleted_at, created_at)
       VALUES ($1, $2, $3, $4, 'oi', 'text', $5, $6, $7, $8::timestamp)`,
      [
        input.tenantId ?? tenant.id,
        input.conversation ?? conversationId,
        input.senderType ?? 'agent',
        input.senderId === undefined ? ana.id : input.senderId,
        input.status ?? 'sent',
        input.automation ?? null,
        input.deleted ? '2026-12-12T20:00:00Z' : null,
        input.at,
      ],
    ),
  );
}

async function listed(user: UserRecord = gestora): Promise<Proposal[]> {
  const res = await app.agent.get('/api/v1/proposals').set(app.auth(user)).expect(200);
  return (res.body as ListProposalsResponse).proposals;
}

async function last(): Promise<Proposal['lastOutboundMessage']> {
  const fromList = (await listed()).find((p) => p.id === proposalId)?.lastOutboundMessage;
  const res = await app.agent
    .get(`/api/v1/proposals/${proposalId}`)
    .set(app.auth(gestora))
    .expect(200);
  // Lista e detalhe nunca divergem.
  expect((res.body as ProposalDetail).lastOutboundMessage).toEqual(fromList);
  return fromList;
}

beforeEach(async () => {
  db = await getTestDb();
  await resetDatabase(db);
  app = await createTestApp({ db, modules: [proposalModule] });
  tenant = await createTenant({ db });
  ana = await createUser({ tenantId: tenant.id, role: 'attendant', name: 'Ana', db });
  gestora = await createUser({ tenantId: tenant.id, role: 'manager', name: 'Gestora', db });
  conversationId = (await createConversation({ tenantId: tenant.id, assignedTo: ana.id, db })).id;
  proposalId = (
    await createProposal({ tenantId: tenant.id, conversationId, createdBy: ana.id, db })
  ).id;
  await db.withoutTenant((tx) =>
    tx.query(`UPDATE proposals SET created_at = '2026-12-10 12:00:00' WHERE id = $1`, [proposalId]),
  );
});

describe('lastOutboundMessage (D-348)', () => {
  it('traz a mais recente, com a hora em UTC e o nome de quem enviou', async () => {
    await message({ at: '2026-12-11 10:00:00' });
    await message({ at: '2026-12-12 17:32:00', senderId: gestora.id });
    expect(await last()).toEqual({ sentAt: '2026-12-12T17:32:00.000Z', sentByName: 'Gestora' });
  });

  it('sem mensagem: null', async () => {
    expect(await last()).toBeNull();
  });

  it('enviada pelo celular do laboratório: sentByName null', async () => {
    await message({ at: '2026-12-12 17:32:00', senderId: null });
    expect(await last()).toEqual({ sentAt: '2026-12-12T17:32:00.000Z', sentByName: null });
  });

  it('automática, de sistema, do paciente, com falha e apagada não contam: vale a anterior', async () => {
    await message({ at: '2026-12-11 10:00:00' });
    await message({ at: '2026-12-12 10:00:00', senderId: null, automation: 'reengagement' });
    await message({ at: '2026-12-12 11:00:00', senderId: null, senderType: 'system' });
    await message({ at: '2026-12-12 12:00:00', senderId: null, senderType: 'patient' });
    await message({ at: '2026-12-12 13:00:00', status: 'failed' });
    await message({ at: '2026-12-12 14:00:00', deleted: true });
    expect(await last()).toEqual({ sentAt: '2026-12-11T10:00:00.000Z', sentByName: 'Ana' });
  });

  it('anterior à criação da proposta não conta', async () => {
    await message({ at: '2026-12-10 11:59:59' });
    expect(await last()).toBeNull();
  });

  it('mensagem de outra conversa não conta', async () => {
    const outra = await createConversation({ tenantId: tenant.id, db });
    await message({ at: '2026-12-12 10:00:00', conversation: outra.id });
    expect(await last()).toBeNull();
  });

  it('proposta sem conversa (Bitlab): null', async () => {
    await message({ at: '2026-12-12 10:00:00' });
    await db.withoutTenant((tx) =>
      tx.query(`UPDATE proposals SET origin = 'bitlab', conversation_id = NULL WHERE id = $1`, [
        proposalId,
      ]),
    );
    expect(await last()).toBeNull();
  });

  it('isolamento: cada laboratório só vê as próprias mensagens', async () => {
    const outro = await createTenant({ db });
    const bia = await createUser({ tenantId: outro.id, role: 'manager', name: 'Bia', db });
    const conversa = await createConversation({ tenantId: outro.id, db });
    await createProposal({ tenantId: outro.id, conversationId: conversa.id, createdBy: bia.id, db });
    await message({
      at: '2099-01-01 10:00:00',
      tenantId: outro.id,
      conversation: conversa.id,
      senderId: bia.id,
    });
    // Linha corrompida: tenant de fora apontando para a conversa deste laboratório.
    await message({ at: '2099-01-02 10:00:00', tenantId: outro.id, senderId: bia.id });

    expect(await last()).toBeNull();
    expect((await listed(bia)).map((p) => p.lastOutboundMessage)).toEqual([
      { sentAt: '2099-01-01T10:00:00.000Z', sentByName: 'Bia' },
    ]);
  });
});
