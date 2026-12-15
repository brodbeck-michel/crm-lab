/**
 * Foto da fila Digitalizacoes no chat interno — CRMLAB-216, D-346, API_CONTRACTS §3b.
 *
 * O que os testes protegem:
 *   1. todo papel do chat interno lista a fila e usa a foto (canal e DM);
 *      `platform_operator` continua fora dos dois;
 *   2. usar tira a foto da fila e o anexo fica no chat, sem o prazo da fila;
 *   3. usada, vencida ou de outro tenant e 404 `scan_not_found`, nada gravado;
 *   4. recusa (DM alheia, corpo invalido) NAO consome a foto.
 */
import { existsSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TENANT_USER_ROLES } from '@crm-lab/shared';
import type { Channel, InternalMessage, ListChannelsResponse, ListScansResponse } from '@crm-lab/shared';
import type { DbClient } from '../../src/db/types.js';
import { internalChatModule } from '../../src/controllers/internal-chat.routes.js';
import { scanModule } from '../../src/controllers/scan.routes.js';
import { scanFilePath } from '../../src/lib/media-storage.js';
import { createAuditService } from '../../src/services/audit.service.js';
import { ScanService } from '../../src/services/scan.service.js';
import { createTenant, createUser, type TenantRecord, type UserRecord } from '../helpers/factories.js';
import { createTestApp, type TestApp } from '../helpers/test-app.js';
import { getTestDb, resetDatabase } from '../helpers/test-db.js';
import { jpegBase64, jpegBuffer, scanCount, seedPairedDevice, seedScan } from '../scans/helpers.js';

describe('Digitalizacoes no chat interno (CRMLAB-216)', () => {
  let db: DbClient;
  let app: TestApp;
  let tenant: TenantRecord;
  let ana: UserRecord;
  let deviceId: string;

  beforeAll(async () => {
    db = await getTestDb();
  });

  beforeEach(async () => {
    await resetDatabase(db);
    app = await createTestApp({ db, modules: [internalChatModule, scanModule] });
    tenant = await createTenant({ db });
    ana = await createUser({ tenantId: tenant.id, role: 'attendant', name: 'Ana', db });
    deviceId = (await seedPairedDevice(db, tenant.id)).id;
  });

  async function avisosOf(user: UserRecord): Promise<string> {
    const res = await app.agent.get('/api/v1/internal-chat/channels').set(app.auth(user)).expect(200);
    const channel = (res.body as ListChannelsResponse).channels.find((c) => c.key === 'avisos');
    if (!channel) throw new Error('canal avisos nao criado');
    return channel.id;
  }

  async function dmBetween(from: UserRecord, to: UserRecord): Promise<string> {
    const res = await app.agent
      .post('/api/v1/internal-chat/dms')
      .set(app.auth(from))
      .send({ userId: to.id })
      .expect(200);
    return (res.body as Channel).id;
  }

  function send(user: UserRecord, channelId: string, body: object) {
    return app.agent
      .post(`/api/v1/internal-chat/channels/${channelId}/attachments`)
      .set(app.auth(user))
      .send(body);
  }

  async function count(table: 'internal_messages' | 'internal_message_attachments'): Promise<number> {
    const rows = await db.withoutTenant((tx) =>
      tx.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM ${table}`),
    );
    return Number(rows.rows[0]?.n ?? 0);
  }

  it.each(TENANT_USER_ROLES)('%s lista a fila, usa a foto no canal e ela sai da fila', async (role) => {
    const user = await createUser({ tenantId: tenant.id, role, db });
    const buffer = await jpegBuffer();
    const scanId = await seedScan(db, tenant.id, deviceId, { buffer });

    const listed = await app.agent.get('/api/v1/scans').set(app.auth(user)).expect(200);
    expect((listed.body as ListScansResponse).scans.map((s) => s.id)).toEqual([scanId]);
    await app.agent.get(`/api/v1/scans/${scanId}/content`).set(app.auth(user)).expect(200);

    const channelId = await avisosOf(user);
    const res = await send(user, channelId, { scanId, content: ' Pedido da sala 2 ' }).expect(201);
    const message = res.body as InternalMessage;
    expect(message.content).toBe('Pedido da sala 2');
    expect(message.attachment).toMatchObject({ mimeType: 'image/jpeg', byteSize: buffer.byteLength });
    expect(message.attachment?.fileName).toMatch(/^digitalizacao-\d{8}-\d{6}\.jpg$/);
    expect(app.wsHub.eventsFor(tenant.id, 'internal_chat.new_message').at(-1)?.data).toEqual({
      channelId,
      messageId: message.id,
    });

    expect(await scanCount(db)).toBe(0);
    expect(existsSync(scanFilePath(scanId))).toBe(false);
    const file = await app.agent.get(message.attachment?.url ?? '').set(app.auth(user)).expect(200);
    expect(Buffer.compare(file.body as Buffer, buffer)).toBe(0);
  });

  it('platform_operator continua fora: 403 na fila e no envio, foto intacta', async () => {
    const operator = await createUser({ tenantId: tenant.id, role: 'platform_operator', db });
    const scanId = await seedScan(db, tenant.id, deviceId);
    const channelId = await avisosOf(ana);
    await app.agent.get('/api/v1/scans').set(app.auth(operator)).expect(403);
    await send(operator, channelId, { scanId }).expect(403);
    expect(await scanCount(db)).toBe(1);
  });

  it('em DM: o outro participante ve a foto; o agendador da fila nao apaga o anexo', async () => {
    const bia = await createUser({ tenantId: tenant.id, role: 'representative', db });
    const dm = await dmBetween(ana, bia);
    const scanId = await seedScan(db, tenant.id, deviceId);
    const res = await send(ana, dm, { scanId }).expect(201);
    const url = (res.body as InternalMessage).attachment?.url ?? '';

    await new ScanService({ db, audit: createAuditService(db) }).expireDue();
    await app.agent.get(url).set(app.auth(bia)).expect(200);
  });

  it('ja usada ou vencida: 404 scan_not_found, sem mensagem nova', async () => {
    const channelId = await avisosOf(ana);
    const used = await seedScan(db, tenant.id, deviceId);
    await send(ana, channelId, { scanId: used }).expect(201);
    const expired = await seedScan(db, tenant.id, deviceId, { expiresInHours: -1 });

    for (const scanId of [used, expired]) {
      const res = await send(ana, channelId, { scanId }).expect(404);
      expect(res.body.error).toMatchObject({ code: 'NOT_FOUND', details: { reason: 'scan_not_found' } });
    }
    expect(await count('internal_messages')).toBe(1);
  });

  it('corrida pela mesma foto: um 201, outro 404 scan_not_found, uma mensagem so', async () => {
    const bia = await createUser({ tenantId: tenant.id, role: 'manager', db });
    const channelId = await avisosOf(ana);
    const scanId = await seedScan(db, tenant.id, deviceId);
    const results = await Promise.all([
      send(ana, channelId, { scanId }),
      send(bia, channelId, { scanId }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 404]);
    expect(results.find((r) => r.status === 404)?.body.error.details).toEqual({ reason: 'scan_not_found' });
    expect(await count('internal_messages')).toBe(1);
    expect(await count('internal_message_attachments')).toBe(1);
  });

  it('foto de outro laboratorio: fora da lista e 404 no envio, continua na fila de la', async () => {
    const other = await createTenant({ db });
    const foreign = await seedScan(db, other.id, (await seedPairedDevice(db, other.id)).id);
    const listed = await app.agent.get('/api/v1/scans').set(app.auth(ana)).expect(200);
    expect((listed.body as ListScansResponse).scans).toEqual([]);

    const res = await send(ana, await avisosOf(ana), { scanId: foreign }).expect(404);
    expect(res.body.error.details).toEqual({ reason: 'scan_not_found' });
    expect(await scanCount(db)).toBe(1);
    expect(existsSync(scanFilePath(foreign))).toBe(true);
  });

  it('DM alheia e canal de outro laboratorio: 404 e a foto NAO sai da fila', async () => {
    const bia = await createUser({ tenantId: tenant.id, role: 'attendant', db });
    const admin = await createUser({ tenantId: tenant.id, role: 'admin', db });
    const stranger = await createUser({ tenantId: (await createTenant({ db })).id, role: 'admin', db });
    const scanId = await seedScan(db, tenant.id, deviceId);

    for (const channelId of [await dmBetween(ana, bia), await avisosOf(stranger)]) {
      const res = await send(admin, channelId, { scanId }).expect(404);
      expect(res.body.error.details).toMatchObject({ resource: 'channel' });
    }
    expect(await scanCount(db)).toBe(1);
    expect(existsSync(scanFilePath(scanId))).toBe(true);
    expect(await count('internal_messages')).toBe(0);
  });

  it('scanId junto com arquivo, ou nenhum dos dois: 400 sem consumir', async () => {
    const channelId = await avisosOf(ana);
    const scanId = await seedScan(db, tenant.id, deviceId);
    await send(ana, channelId, {
      scanId,
      fileName: 'a.jpg',
      mimeType: 'image/jpeg',
      contentBase64: await jpegBase64(),
    }).expect(400);
    const none = await send(ana, channelId, { content: 'so texto' }).expect(400);
    expect(Object.keys(none.body.error.details.fields).sort()).toEqual(['contentBase64', 'fileName', 'mimeType']);
    expect(await scanCount(db)).toBe(1);
  });
});
