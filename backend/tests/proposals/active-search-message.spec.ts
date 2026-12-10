/**
 * Mensagem de busca ativa (CRMLAB-213, D-345).
 *
 * `POST /proposals/:id/active-search-message` manda o modelo
 * `pesquisa_motivo_pre_cadastro` ao telefone da conversa da proposta, pelo
 * caminho da Nova conversa, e marca a proposta. `GET /lis-budgets/pending`
 * traz `proposalId`, `whatsappBlocker` e a marca do último envio.
 *
 * Banco real (PGlite); o único dublê é o driver do canal (MockWhatsAppDriver).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type {
  ListPendingLisBudgetsResponse,
  PendingLisBudget,
  SendActiveSearchMessageResponse,
} from '@crm-lab/shared';
import { ACTIVE_SEARCH_TEMPLATE, activeSearchTemplateVariables } from '@crm-lab/shared';
import { lisAnalyticsModule } from '../../src/controllers/lis-analytics.routes.js';
import { makeProposalModule } from '../../src/controllers/proposal.routes.js';
import type { DbClient } from '../../src/db/types.js';
import { createInMemoryQueue } from '../../src/lib/queue.js';
import {
  MOCK_META_TEMPLATES,
  MockWhatsAppDriver,
  WhatsAppService,
  type WhatsAppCredentials,
  type WhatsAppCredentialsResolver,
} from '../../src/services/whatsapp.service.js';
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
import { TEST_WEBHOOK_SECRET } from '../whatsapp/fixtures.js';

const PESQUISA = {
  name: ACTIVE_SEARCH_TEMPLATE.name,
  language: ACTIVE_SEARCH_TEMPLATE.language,
  status: 'APPROVED',
  category: 'UTILITY',
  components: [
    {
      type: 'BODY',
      text: 'Olá! Aqui é {{1}}, do Laboratório Santé! Hoje fazem 15 dias que realizamos seu pré-cadastro.',
      example: { body_text: [['Thaisy']] },
    },
  ],
};

let db: DbClient;
let app: TestApp;
let driver: MockWhatsAppDriver;
let tenant: TenantRecord;
let ana: UserRecord;
let bia: UserRecord;
let importId: string;

function resolver(): WhatsAppCredentialsResolver {
  const build = (tenantId: string): WhatsAppCredentials => ({
    tenantId,
    phoneNumberId: 'numero-do-lab',
    apiUrl: '',
    wabaId: '',
    apiToken: '',
    webhookSecret: TEST_WEBHOOK_SECRET,
    isActive: true,
    apiTokenRevoked: false,
    connectionMode: 'cloud_api',
    qrInstanceApiKey: null,
  });
  return { forTenant: async (id) => build(id), byWebhookIdentity: async () => null };
}

async function exec<T extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const result = await db.withoutTenant((tx) => tx.query<T>(sql, params));
  return result.rows;
}

async function cloudApiLab(t: TenantRecord): Promise<void> {
  await exec(
    `INSERT INTO tenant_channels (tenant_id, channel, is_active, connection_mode, cloud_api_since)
     VALUES ($1, 'whatsapp', TRUE, 'cloud_api', NOW() - interval '30 days')`,
    [t.id],
  );
}

/** Orçamento com requisição sem pagamento (entra na Busca Ativa), opcionalmente vinculado. */
async function pendingBudget(number: string, proposalId: string | null): Promise<void> {
  await exec(
    `INSERT INTO lis_budgets (tenant_id, number, issued_on, patient_name, insurance_1, value_1,
                              requisition_number, requisition_value, paid_value, import_id, proposal_id)
     VALUES ($1, $2, CURRENT_DATE - 20, 'Paciente', 'Unimed', 100, $3, 100, 0, $4, $5)`,
    [tenant.id, number, `REQ-${number}`, importId, proposalId],
  );
}

async function pending(user: UserRecord): Promise<PendingLisBudget[]> {
  const res = await app.agent.get('/api/v1/lis-budgets/pending').set(app.auth(user)).expect(200);
  return (res.body as ListPendingLisBudgetsResponse).budgets;
}

function send(user: UserRecord, proposalId: string) {
  return app.agent
    .post(`/api/v1/proposals/${proposalId}/active-search-message`)
    .set(app.auth(user))
    .send({});
}

async function markOf(proposalId: string) {
  const [row] = await exec<{ at: Date | null; by: string | null }>(
    `SELECT active_search_message_at AS at, active_search_message_by AS by FROM proposals WHERE id = $1`,
    [proposalId],
  );
  return row;
}

beforeEach(async () => {
  db = await getTestDb();
  await resetDatabase(db);
  driver = new MockWhatsAppDriver();
  driver.templates = [
    ...MOCK_META_TEMPLATES.filter((t) => (t as { name: string }).name !== PESQUISA.name),
    PESQUISA,
  ];
  const whatsapp = new WhatsAppService({
    credentials: resolver(),
    driver,
    queue: createInMemoryQueue({ sleep: async () => undefined }),
    attempts: 1,
  });
  app = await createTestApp({ db, modules: [makeProposalModule({ whatsapp }), lisAnalyticsModule] });
  tenant = await createTenant({ db });
  await cloudApiLab(tenant);
  ana = await createUser({ tenantId: tenant.id, role: 'attendant', name: 'Ana Paula Souza', db });
  bia = await createUser({ tenantId: tenant.id, role: 'attendant', name: 'Bia', db });
  const [imp] = await exec<{ id: string }>(
    `INSERT INTO lis_imports (tenant_id, kind, file_name, status)
     VALUES ($1, 'import', 'seed.xlsx', 'completed') RETURNING id`,
    [tenant.id],
  );
  importId = imp!.id;
});

describe('activeSearchTemplateVariables', () => {
  it('usa o primeiro nome de quem envia', () => {
    expect(activeSearchTemplateVariables('  Thaisy  Souza ')).toEqual(['Thaisy']);
    expect(activeSearchTemplateVariables('Bia')).toEqual(['Bia']);
  });
});

describe('GET /lis-budgets/pending — campos da mensagem de busca ativa', () => {
  it('sem proposta → no_proposal; telefone inválido → no_phone; com conversa → null', async () => {
    const ok = await createConversation({ tenantId: tenant.id, patientPhone: '+5548999990001', db });
    const bad = await createConversation({ tenantId: tenant.id, patientPhone: '123', db });
    const withPhone = await createProposal({ tenantId: tenant.id, conversationId: ok.id, db });
    const badPhone = await createProposal({ tenantId: tenant.id, conversationId: bad.id, db });
    await pendingBudget('1001', null);
    await pendingBudget('1002', withPhone.id);
    await pendingBudget('1003', badPhone.id);

    const rows = await pending(ana);
    const byNumber = new Map(rows.map((r) => [r.number, r]));
    expect(byNumber.get('1001')).toMatchObject({
      proposalId: null,
      whatsappBlocker: 'no_proposal',
      activeSearchMessage: null,
    });
    expect(byNumber.get('1002')).toMatchObject({ proposalId: withPhone.id, whatsappBlocker: null });
    expect(byNumber.get('1003')).toMatchObject({ proposalId: badPhone.id, whatsappBlocker: 'no_phone' });
  });
});

describe('POST /proposals/:id/active-search-message', () => {
  it('envia o modelo com o primeiro nome de quem envia, marca a proposta e grava audit', async () => {
    const conversation = await createConversation({
      tenantId: tenant.id,
      patientPhone: '+5548999990001',
      db,
    });
    const proposal = await createProposal({ tenantId: tenant.id, conversationId: conversation.id, db });
    await pendingBudget('2001', proposal.id);

    const res = await send(ana, proposal.id).expect(201);
    const body = res.body as SendActiveSearchMessageResponse;
    expect(body.conversationId).toBe(conversation.id);
    expect(body.activeSearchMessage.sentByName).toBe('Ana Paula Souza');
    expect(driver.sent).toHaveLength(1);
    expect(driver.sent[0]?.template).toEqual({
      name: 'pesquisa_motivo_pre_cadastro',
      language: 'pt_BR',
      variables: ['Ana'],
    });

    const mark = await markOf(proposal.id);
    expect(mark?.by).toBe(ana.id);
    expect(mark?.at).not.toBeNull();

    const audits = await exec<{ action: string; entity_id: string }>(
      `SELECT action, entity_id FROM audit_logs WHERE action = 'send_active_search_message'`,
    );
    expect(audits).toEqual([{ action: 'send_active_search_message', entity_id: proposal.id }]);

    const [row] = await pending(bia);
    expect(row?.activeSearchMessage?.sentByName).toBe('Ana Paula Souza');
  });

  it('reenvio é livre para quem já está com a conversa; o gestor reenvia e a marca passa para ele', async () => {
    const manager = await createUser({ tenantId: tenant.id, role: 'manager', name: 'Gil', db });
    const conversation = await createConversation({ tenantId: tenant.id, db });
    const proposal = await createProposal({ tenantId: tenant.id, conversationId: conversation.id, db });

    await send(ana, proposal.id).expect(201);
    await send(ana, proposal.id).expect(201);
    await send(manager, proposal.id).expect(201);
    expect(driver.sent).toHaveLength(3);
    expect((await markOf(proposal.id))?.by).toBe(manager.id);
  });

  it('o envio assume a conversa da fila (D-215): outra atendente depois recebe CONVERSATION_ALREADY_ASSIGNED', async () => {
    const conversation = await createConversation({ tenantId: tenant.id, db });
    const proposal = await createProposal({ tenantId: tenant.id, conversationId: conversation.id, db });

    await send(ana, proposal.id).expect(201);
    const res = await send(bia, proposal.id).expect(409);
    expect(res.body.error.code).toBe('CONVERSATION_ALREADY_ASSIGNED');
    expect((await markOf(proposal.id))?.by).toBe(ana.id);
  });

  it('telefone inválido → 409 no_phone, nada enviado nem marcado', async () => {
    const conversation = await createConversation({ tenantId: tenant.id, patientPhone: '123', db });
    const proposal = await createProposal({ tenantId: tenant.id, conversationId: conversation.id, db });

    const res = await send(ana, proposal.id).expect(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(res.body.error.details).toMatchObject({ reason: 'no_phone' });
    expect(driver.sent).toHaveLength(0);
    expect((await markOf(proposal.id))?.at).toBeNull();
  });

  it('proposta de outro laboratório → 404', async () => {
    const other = await createTenant({ db });
    const conversation = await createConversation({ tenantId: other.id, db });
    const proposal = await createProposal({ tenantId: other.id, conversationId: conversation.id, db });

    await send(ana, proposal.id).expect(404);
    expect(driver.sent).toHaveLength(0);
  });

  it('modelo ainda não aprovado → 404 whatsapp_template, sem marca', async () => {
    driver.templates = MOCK_META_TEMPLATES.filter(
      (t) => (t as { name: string }).name !== ACTIVE_SEARCH_TEMPLATE.name,
    );
    const conversation = await createConversation({ tenantId: tenant.id, db });
    const proposal = await createProposal({ tenantId: tenant.id, conversationId: conversation.id, db });

    const res = await send(ana, proposal.id).expect(404);
    expect(res.body.error.details).toMatchObject({ resource: 'whatsapp_template' });
    expect((await markOf(proposal.id))?.at).toBeNull();
  });

  it('conversa ativa de outra atendente → 409 CONVERSATION_ALREADY_ASSIGNED, sem marca', async () => {
    const conversation = await createConversation({ tenantId: tenant.id, assignedTo: bia.id, db });
    const proposal = await createProposal({ tenantId: tenant.id, conversationId: conversation.id, db });

    const res = await send(ana, proposal.id).expect(409);
    expect(res.body.error.code).toBe('CONVERSATION_ALREADY_ASSIGNED');
    expect(driver.sent).toHaveLength(0);
    expect((await markOf(proposal.id))?.at).toBeNull();
  });

  it('representante → 403', async () => {
    const rep = await createUser({ tenantId: tenant.id, role: 'representative', db });
    const conversation = await createConversation({ tenantId: tenant.id, db });
    const proposal = await createProposal({ tenantId: tenant.id, conversationId: conversation.id, db });

    await send(rep, proposal.id).expect(403);
    expect(driver.sent).toHaveLength(0);
  });
});
