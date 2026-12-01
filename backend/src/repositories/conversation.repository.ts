/**
 * Acesso a dados de `conversations`. SEM regra de negocio (CONVENTIONS.md):
 * quem decide permissao, conflito de atribuicao e mensagem de sistema e o
 * `ConversationService`.
 *
 * Todo metodo abre `db.withTenant(tenantId, ...)` — camada 3 do isolamento
 * (SECURITY.md). Nenhum caminho usa `withoutTenant()`: conversa e dado de
 * laboratorio e o RLS falha fechado sem contexto de tenant.
 *
 * ---------------------------------------------------------------------------
 * BUSCA — pedaco do nome, sem acento e sem caixa (D-296)
 * ---------------------------------------------------------------------------
 * Cada palavra digitada casa um pedaco de `patient_name` (AND), via
 * `name-search.ts`, na mesma expressao do indice trigram
 * `idx_conversations_patient_name_trgm` (061). Expressao diferente = a busca
 * continua correta mas varre a tabela. Telefone segue por LIKE de digitos.
 *
 * ---------------------------------------------------------------------------
 * COUNTS — derivados da MESMA query (BUSINESS_RULES §5)
 * ---------------------------------------------------------------------------
 * `counts.mine` e `counts.unassigned` sao os numeros dos chips de filtro da
 * tela de Atendimento. Eles saem de `COUNT(*) FILTER (...)` sobre exatamente o
 * mesmo `WHERE` da listagem — nunca de contador mantido a parte. Assim e
 * impossivel o chip dizer "Minhas 5" e a lista mostrar 4. `counts.unread`
 * (chip "Nao lidas", D-229) sai do mesmo SELECT.
 */
import type {
  Conversation,
  ConversationChannel,
  ConversationDetail,
  ConversationParticipant,
  ConversationStatus,
} from '@crm-lab/shared';
import type { DbClient, DbTx } from '../db/types.js';
import { nameSearchRank, nameSearchWhere } from './name-search.js';
import {
  phoneMatchKeys,
  syncConversationNames,
  upsertPatientByPhone,
} from './patient.repository.js';
import { toIso, toIsoOrNull, toNumber } from './row-mappers.js';

/** Colunas ordenaveis expostas na query string -> coluna real (whitelist). */
const SORTABLE_COLUMNS = {
  lastMessageAt: 'c.last_message_at',
  createdAt: 'c.created_at',
  unreadCount: 'c.unread_count',
  patientName: 'c.patient_name',
} as const;

export type ConversationSortBy = keyof typeof SORTABLE_COLUMNS;
export type SortOrder = 'asc' | 'desc';

export function isConversationSortBy(value: string): value is ConversationSortBy {
  return Object.prototype.hasOwnProperty.call(SORTABLE_COLUMNS, value);
}

/** Nome na busca por pedaco (D-296) — ver `name-search.ts` e a migracao 061. */
const SEARCH_NAME_COLUMN = 'c.patient_name';

/** So digitos: o usuario digita "(11) 98765-4321", o banco guarda "+5511987654321". */
export function phoneDigits(value: string): string {
  return value.replace(/\D/g, '');
}

/** Normalizacao de telefone em SQL — precisa casar com `phoneDigits`. */
const phoneDigitsSql = (column: string): string => `regexp_replace(${column}, '[^0-9]', '', 'g')`;

// `phoneMatchKeys` (D-176) mora no repositorio de pacientes desde o CRMLAB-121
// (D-287): o cadastro de paciente casa pela MESMA regra. Reexportado aqui para
// quem ja importava daqui.
export { phoneMatchKeys };

interface ConversationRow {
  id: string;
  patient_id: string | null;
  patient_name: string | null;
  patient_phone: string;
  patient_email: string | null;
  assigned_to: string | null;
  assigned_to_name: string | null;
  channel: string | null;
  status: string;
  unread_count: number | string | null;
  last_message_at: Date | string | null;
  last_message_preview: string | null;
  tags: unknown;
  custom_fields: unknown;
  created_at: Date | string;
  /** So a LISTAGEM traz (o pin depende de QUEM pediu) — ver `list`. */
  pinned?: boolean | null;
  /** Ja em ISO UTC (`to_char`, como o reingajamento): nao depende do fuso do processo. */
  awaiting_reply_since: string | null;
  /** Ausente nos SELECTs que nao usam `LIST_COLUMNS`. */
  patient_has_written?: boolean | null;
  /** `json_agg` de `{ id, name }` (D-263); string no PGlite, objeto no `pg`. */
  participants: unknown;
}

/**
 * Participantes da conversa (CRMLAB-93, D-263), em ordem de entrada. Subconsulta
 * por linha: a lista tem no maximo 100 conversas e a PK `(conversation_id,
 * user_id)` acha as linhas de cada uma.
 */
const PARTICIPANTS_COLUMN = `COALESCE((
         SELECT json_agg(json_build_object('id', pu.id, 'name', pu.name)
                         ORDER BY cp.added_at, cp.user_id)
         FROM conversation_participants cp
         JOIN users pu ON pu.id = cp.user_id
         WHERE cp.conversation_id = c.id
       ), '[]'::json) AS participants`;

/** `c` tem `userParam` como participante (D-263). */
function participatesSql(userParam: string): string {
  return `EXISTS (SELECT 1 FROM conversation_participants vp
                  WHERE vp.conversation_id = c.id AND vp.user_id = ${userParam})`;
}

/** Recorte da atendente nas nao encerradas: propria, livre ou participa (D-263). */
function ownedSql(userParam: string): string {
  return `(c.assigned_to = ${userParam} OR c.assigned_to IS NULL OR ${participatesSql(userParam)})`;
}

/**
 * O paciente ja escreveu nesta conversa? (CRMLAB-134, D-305). Predicado literal
 * de `idx_messages_patient_conversation` (062).
 */
const PATIENT_HAS_WRITTEN_COLUMN = `EXISTS (
         SELECT 1 FROM messages pw
         WHERE pw.conversation_id = c.id AND pw.sender_type = 'patient'
       ) AS patient_has_written`;

const LIST_COLUMNS = `c.id, c.patient_id, c.patient_name, c.patient_phone, c.patient_email, c.assigned_to,
       u.name AS assigned_to_name, c.channel, c.status, c.unread_count, c.last_message_at,
       c.tags, c.custom_fields, c.created_at, lm.content AS last_message_preview,
       to_char(aw.created_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS awaiting_reply_since,
       ${PATIENT_HAS_WRITTEN_COLUMN},
       ${PARTICIPANTS_COLUMN}`;

/**
 * Alerta de tempo de resposta (CRMLAB-84, D-254): a PRIMEIRA mensagem do
 * paciente depois da ultima resposta de pessoa do laboratorio — e ai que a
 * espera comeca. A resposta e `sender_type = 'agent'` com `automation` nulo
 * (CRM ou celular, a ancora do reingajamento): mensagem automatica e de
 * sistema NAO tiram do alerta. Sem resposta nenhuma ainda, vale a primeira
 * mensagem do paciente. Conversa encerrada nao espera ninguem (`NULL`).
 *
 * Encerrar tambem zera a espera (CRMLAB-90, D-259): a fronteira e a MAIS
 * RECENTE entre a ultima resposta humana e o ultimo evento "Atendimento
 * encerrado por X" (D-174) — a mesma fronteira `C` do relatorio de tempo de
 * resposta (D-257, `response-time.repository.ts`). Sem isso, o "obrigado" de
 * antes do encerramento faria a conversa reaberta nascer vermelha.
 * `GREATEST` ignora `NULL`; sem nenhuma das duas, `-infinity`.
 *
 * Cada subconsulta repete LITERALMENTE o predicado do seu indice parcial —
 * `idx_messages_human_reply` (046) e `idx_messages_closed_event` (051) — so
 * assim o planner acha a ultima entrada na primeira posicao do indice.
 */
const AWAITING_REPLY_LATERAL = `LEFT JOIN LATERAL (
       SELECT p.created_at
       FROM messages p
       WHERE c.status = 'active'
         AND p.conversation_id = c.id
         AND p.sender_type = 'patient'
         AND p.created_at > COALESCE(GREATEST((
               SELECT h.created_at
               FROM messages h
               WHERE h.conversation_id = c.id
                 AND h.sender_type = 'agent' AND h.automation IS NULL
               ORDER BY h.created_at DESC
               LIMIT 1
             ), (
               SELECT e.created_at
               FROM messages e
               WHERE e.conversation_id = c.id
                 AND e.sender_type = 'system' AND e.content LIKE 'Atendimento encerrado%'
               ORDER BY e.created_at DESC
               LIMIT 1
             )), '-infinity'::timestamp)
       ORDER BY p.created_at ASC, p.id ASC
       LIMIT 1
     ) aw ON TRUE`;

/**
 * `LEFT JOIN LATERAL` traz a ultima mensagem em UMA passada. Sem isso a lista
 * de 20 conversas viraria 20 queries (N+1) so para a previa de 1 linha.
 */
const LIST_FROM = `FROM conversations c
     LEFT JOIN users u ON u.id = c.assigned_to
     LEFT JOIN LATERAL (
       -- Apagada pelo remetente: a previa nao devolve o conteudo escondido (D-220).
       SELECT CASE WHEN m.deleted_at IS NULL THEN m.content ELSE '' END AS content
       FROM messages m
       WHERE m.conversation_id = c.id
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT 1
     ) lm ON TRUE
     ${AWAITING_REPLY_LATERAL}`;

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function toStringArray(value: unknown): string[] {
  const parsed = typeof value === 'string' ? safeJson(value) : value;
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((item): item is string => typeof item === 'string');
}

function toStringRecord(value: unknown): Record<string, string> {
  const parsed = typeof value === 'string' ? safeJson(value) : value;
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof item === 'string') out[key] = item;
    else if (typeof item === 'number' || typeof item === 'boolean') out[key] = String(item);
  }
  return out;
}

const CHANNELS: ConversationChannel[] = ['whatsapp', 'sms', 'web', 'direct'];
const STATUSES: ConversationStatus[] = ['active', 'closed'];

function toParticipants(value: unknown): ConversationParticipant[] {
  const parsed = typeof value === 'string' ? safeJson(value) : value;
  if (!Array.isArray(parsed)) return [];
  const out: ConversationParticipant[] = [];
  for (const item of parsed as unknown[]) {
    if (typeof item !== 'object' || item === null) continue;
    const { id, name } = item as Record<string, unknown>;
    if (typeof id === 'string' && typeof name === 'string') out.push({ id, name });
  }
  return out;
}

function toChannel(value: string | null): ConversationChannel {
  return CHANNELS.includes(value as ConversationChannel)
    ? (value as ConversationChannel)
    : 'whatsapp';
}

function toStatus(value: string): ConversationStatus {
  return STATUSES.includes(value as ConversationStatus) ? (value as ConversationStatus) : 'active';
}

export function toConversation(row: ConversationRow): Conversation {
  return {
    id: row.id,
    // Porta de entrada da Ficha do Paciente (D-079). `null` em conversa anterior
    // ao backfill da 003 que ainda nao passou por `findOrCreateByPhone` (D-072).
    patientId: row.patient_id,
    patientName: row.patient_name,
    patientPhone: row.patient_phone,
    assignedTo: row.assigned_to,
    assignedToName: row.assigned_to_name,
    channel: toChannel(row.channel),
    status: toStatus(row.status),
    unreadCount: toNumber(row.unread_count, 0),
    lastMessagePreview: row.last_message_preview,
    lastMessageAt: toIsoOrNull(row.last_message_at),
    tags: toStringArray(row.tags),
    // rangel: `false` fora da listagem. O pin e por usuario e so a lista sabe
    // quem perguntou; o detalhe nao tem consumidor para o campo (Onda 8 §2.3).
    pinned: row.pinned === true,
    createdAt: toIso(row.created_at),
    awaitingReplySince: row.awaiting_reply_since,
    patientHasWritten: row.patient_has_written === true,
    participants: toParticipants(row.participants),
  };
}

export function toConversationDetail(row: ConversationRow): ConversationDetail {
  return {
    ...toConversation(row),
    patientEmail: row.patient_email,
    customFields: toStringRecord(row.custom_fields),
  };
}

/** Recorte de visibilidade + filtros. O service traduz papel -> `visibleTo`. */
export interface ConversationListCriteria {
  /**
   * `null` = ve todas (gestor/admin). String = as proprias + as livres + as em
   * que participa — e, com `status: 'closed'`, todas as encerradas (D-273).
   */
  visibleTo: string | null;
  /** Usuario logado — origem de `counts.mine`. */
  userId: string;
  scope: 'mine' | 'unassigned' | 'participating' | 'all';
  /** So `unread_count > 0` (D-229) — recorte de listagem como o `scope`, fora dos counts. */
  unread?: boolean;
  status?: ConversationStatus;
  search?: string;
  page: number;
  limit: number;
  sortBy: ConversationSortBy;
  order: SortOrder;
}

export interface ConversationPage {
  rows: Conversation[];
  total: number;
  counts: { mine: number; unassigned: number; unread: number; participating: number };
}

export interface ConversationInsert {
  patientPhone: string;
  patientName?: string | null;
  patientEmail?: string | null;
  channel?: ConversationChannel;
  /**
   * Dono da conversa RECEM-CRIADA. O webhook nao manda (nasce na fila livre);
   * o atendimento manual manda quem cadastrou. Conversa PREEXISTENTE nunca e
   * reatribuida por aqui — trocar de dono e `assign`.
   */
  assignedTo?: string | null;
}

interface CountRow {
  total: number | string;
  mine: number | string;
  unassigned: number | string;
  unread: number | string;
  participating: number | string;
}

export class ConversationRepository {
  constructor(private readonly db: DbClient) {}

  /**
   * Uma pagina + o total + os counts dos chips. TUDO do mesmo `WHERE`:
   * o COUNT usa os mesmos filtros e a mesma clausula de visibilidade da
   * listagem, e o recorte de escopo entra como `FILTER` — nunca como uma
   * segunda query com condicoes proprias.
   */
  async list(tenantId: string, criteria: ConversationListCriteria): Promise<ConversationPage> {
    const params: unknown[] = [];
    const where: string[] = [];

    // Visibilidade por papel: atendente ve as proprias + a fila livre + as em
    // que participa (D-263). Pedindo `status = closed`, ve as encerradas de
    // TODAS (D-273) — so nesse filtro: sem status, a lista continua sem as
    // encerradas alheias. O recorte antigo segue valendo no count de nao lidas
    // (encerrada alheia nao entra no badge) — ver `unreadSql` abaixo.
    const allClosed = criteria.visibleTo !== null && criteria.status === 'closed';
    if (criteria.visibleTo !== null && !allClosed) {
      params.push(criteria.visibleTo);
      where.push(ownedSql(`$${params.length}`));
    }
    if (criteria.status !== undefined) {
      params.push(criteria.status);
      where.push(`c.status = $${params.length}`);
    }
    if (criteria.search !== undefined && criteria.search.length > 0) {
      const digits = phoneDigits(criteria.search);
      const nameClause = nameSearchWhere(SEARCH_NAME_COLUMN, criteria.search, (v) => {
        params.push(v);
        return `$${params.length}`;
      });
      const clauses = nameClause !== null ? [nameClause] : [];
      if (digits.length >= 3) {
        params.push(`%${digits}%`);
        clauses.push(`${phoneDigitsSql('c.patient_phone')} LIKE $${params.length}`);
      }
      where.push(clauses.length > 0 ? `(${clauses.join(' OR ')})` : 'FALSE');
    }

    // Ate aqui `where` tem so os filtros comuns as duas queries (visibilidade,
    // status, busca). Os counts usam EXATAMENTE este recorte — e por isso que
    // o chip e a lista nao podem divergir.
    const countsWhereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const countsParams = [...params, criteria.userId];
    const me = `$${countsParams.length}`;
    // `visibleTo` e o proprio `userId` quando nao e nulo: `me` serve de recorte.
    const unreadSql = allClosed ? `c.unread_count > 0 AND ${ownedSql(me)}` : 'c.unread_count > 0';

    // O escopo entra so na listagem (e, como FILTER, no `total`): o chip nao
    // clicado precisa continuar mostrando o proprio numero.
    if (criteria.scope === 'mine') {
      params.push(criteria.userId);
      where.push(`c.assigned_to = $${params.length}`);
    } else if (criteria.scope === 'unassigned') {
      where.push('c.assigned_to IS NULL');
    } else if (criteria.scope === 'participating') {
      params.push(criteria.userId);
      where.push(participatesSql(`$${params.length}`));
    }
    const scopeConditions = [
      criteria.scope === 'mine'
        ? `c.assigned_to = ${me}`
        : criteria.scope === 'unassigned'
          ? 'c.assigned_to IS NULL'
          : criteria.scope === 'participating'
            ? participatesSql(me)
            : 'TRUE',
    ];
    // "Nao lidas" (D-229) e recorte como o escopo: listagem + `total`, nunca os counts.
    // Nas encerradas de todas (D-273), o mesmo recorte do count `unread`: chip e
    // lista nao divergem e encerrada alheia nao entra em "nao lidas".
    if (criteria.unread === true) {
      if (allClosed) {
        params.push(criteria.userId);
        where.push(`c.unread_count > 0 AND ${ownedSql(`$${params.length}`)}`);
      } else {
        where.push('c.unread_count > 0');
      }
      scopeConditions.push(unreadSql);
    }
    const scopeCondition = scopeConditions.join(' AND ');

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    const direction = criteria.order === 'desc' ? 'DESC' : 'ASC';
    const nulls = direction === 'DESC' ? 'NULLS LAST' : 'NULLS FIRST';
    // `id` como desempate: sem ele a paginacao pode repetir/pular linhas.
    const orderSql = `ORDER BY ${SORTABLE_COLUMNS[criteria.sortBy]} ${direction} ${nulls}, c.id ASC`;

    return this.db.withTenant(tenantId, async (tx) => {
      const counted = await tx.query<CountRow>(
        `SELECT COUNT(*) FILTER (WHERE ${scopeCondition})::int AS total,
                COUNT(*) FILTER (WHERE c.assigned_to = ${me})::int AS mine,
                COUNT(*) FILTER (WHERE c.assigned_to IS NULL)::int AS unassigned,
                COUNT(*) FILTER (WHERE ${unreadSql})::int AS unread,
                COUNT(*) FILTER (WHERE ${participatesSql(me)})::int AS participating
         FROM conversations c ${countsWhereSql}`,
        countsParams,
      );
      const counts = counted.rows[0];

      const offset = (criteria.page - 1) * criteria.limit;
      // O pin e PESSOAL: o JOIN casa so os pins de quem pediu, e por isso a
      // MESMA conversa sai `pinned: true` para uma atendente e `false` para as
      // outras. Fixadas primeiro; dentro de cada grupo vale a ordenacao pedida.
      const pinParam = `$${params.length + 1}`;
      // Com busca, quem COMECA pelo termo vem antes de quem so o contem
      // (D-296), abaixo das fixadas. Parametros proprios, depois do OFFSET.
      const rankParams: unknown[] = [];
      const rank =
        criteria.search !== undefined && criteria.search.length > 0
          ? nameSearchRank(SEARCH_NAME_COLUMN, criteria.search, (v) => {
              rankParams.push(v);
              return `$${params.length + 3 + rankParams.length}`;
            })
          : null;
      const pagedOrder = orderSql.replace(
        'ORDER BY',
        `ORDER BY pinned DESC,${rank !== null ? ` ${rank},` : ''}`,
      );
      const paged = await tx.query<ConversationRow>(
        `SELECT ${LIST_COLUMNS}, (pin.user_id IS NOT NULL) AS pinned
         ${LIST_FROM}
         LEFT JOIN conversation_pins pin
                ON pin.conversation_id = c.id AND pin.user_id = ${pinParam}
         ${whereSql} ${pagedOrder}
         LIMIT $${params.length + 2} OFFSET $${params.length + 3}`,
        [...params, criteria.userId, criteria.limit, offset, ...rankParams],
      );

      return {
        rows: paged.rows.map(toConversation),
        total: toNumber(counts?.total, 0),
        counts: {
          mine: toNumber(counts?.mine, 0),
          unassigned: toNumber(counts?.unassigned, 0),
          unread: toNumber(counts?.unread, 0),
          participating: toNumber(counts?.participating, 0),
        },
      };
    });
  }

  /**
   * Contador da barra lateral (CRMLAB-112, D-277; CRMLAB-202, D-339): quantas
   * conversas ATIVAS no recorte de visibilidade tem mensagem nao lida — conta
   * conversas, nao soma mensagens. Mesma clausula da listagem
   * (`visibleTo` null = todas), sem paginar nem trazer linhas.
   */
  async countUnreadConversations(tenantId: string, visibleTo: string | null): Promise<number> {
    const params: unknown[] = [];
    const where = [`c.status = 'active'`, 'c.unread_count > 0'];
    if (visibleTo !== null) {
      params.push(visibleTo);
      where.push(`(c.assigned_to = $1 OR c.assigned_to IS NULL OR ${participatesSql('$1')})`);
    }
    return this.db.withTenant(tenantId, async (tx) => {
      const result = await tx.query<{ total: number | string | null }>(
        `SELECT COUNT(*)::int AS total
         FROM conversations c WHERE ${where.join(' AND ')}`,
        params,
      );
      return toNumber(result.rows[0]?.total, 0);
    });
  }

  /** `null` quando o id nao existe NESTE tenant — o service converte em 404. */
  async findById(tenantId: string, id: string): Promise<ConversationDetail | null> {
    return this.db.withTenant(tenantId, (tx) => selectDetail(tx, id));
  }

  async findByPhone(tenantId: string, phone: string): Promise<ConversationDetail | null> {
    return this.db.withTenant(tenantId, async (tx) => {
      const id = await selectIdByPhone(tx, phone);
      return id ? selectDetail(tx, id) : null;
    });
  }

  /**
   * Acha pelo telefone ou cria. Roda dentro de UMA transacao: entre o SELECT e
   * o INSERT nao ha janela para duas mensagens do mesmo paciente criarem duas
   * conversas.
   *
   * -------------------------------------------------------------------------
   * PACIENTE E CONVERSA NASCEM JUNTOS (D-059/D-072)
   * -------------------------------------------------------------------------
   * Antes desta mudanca so o backfill da migracao 003 preenchia
   * `conversations.patient_id`: toda conversa criada pelo webhook DEPOIS da
   * migracao ficava com `patient_id NULL` e o paciente nunca aparecia em
   * `/patients/:id`.
   *
   * A ligacao acontece na MESMA transacao que cria a conversa — por isso a
   * chamada e a `upsertPatientByPhone(tx, ...)` (funcao de repositorio sobre a
   * transacao aberta) e nao a `PatientService`/`PatientRepository`, que abririam
   * um segundo `withTenant`: transacao nao aninha e o driver de teste tem uma
   * conexao so (D-008). Mesmo caminho ja adotado em
   * `proposal.repository.findConversation`.
   *
   * Conversa PREEXISTENTE sem `patient_id` tambem e religada aqui: e o unico
   * ponto por onde o canal passa, e deixar a ligacao so no backfill repetiria o
   * bug para toda base migrada antes de um contato novo.
   */
  async findOrCreateByPhone(
    tenantId: string,
    data: ConversationInsert,
  ): Promise<{ conversation: ConversationDetail; created: boolean }> {
    return this.db.withTenant(tenantId, async (tx) => {
      const found = await selectByPhone(tx, data.patientPhone);
      if (found) {
        // O telefone do cadastro sai da PROPRIA conversa, nao do payload: a
        // busca casa por digitos ("+55 11 9..." acha "5511 9..."), e usar a
        // string crua do canal criaria um segundo paciente para o mesmo numero.
        const patient = await upsertPatientByPhone(
          tx,
          tenantId,
          found.patientPhone,
          data.patientName ?? null,
        );
        await tx.query(
          `UPDATE conversations SET patient_id = $1
            WHERE id = $2 AND patient_id IS DISTINCT FROM $1`,
          [patient.id, found.id],
        );
        // Conversa que ja existia antes do cadastro/edicao do nome (D-292).
        await syncConversationNames(tx, patient.id);
        const conversation = await selectDetail(tx, found.id);
        if (!conversation) throw new Error('conversa desapareceu dentro da transacao');
        return { conversation, created: false };
      }

      const patient = await upsertPatientByPhone(
        tx,
        tenantId,
        data.patientPhone,
        data.patientName ?? null,
      );

      const inserted = await tx.query<{ id: string }>(
        `INSERT INTO conversations
           (tenant_id, patient_id, patient_phone, patient_name, patient_email, channel, status,
            unread_count, last_message_at, assigned_to)
         VALUES ($1, $2, $3, $4, $5, $6, 'active', 0, NOW(), $7)
         RETURNING id`,
        [
          tenantId,
          patient.id,
          data.patientPhone,
          // Contato cadastrado a mao (D-287): a conversa nasce com o nome do
          // cadastro, nao com o apelido do perfil do WhatsApp (D-072).
          patient.name ?? data.patientName ?? null,
          data.patientEmail ?? null,
          data.channel ?? 'whatsapp',
          data.assignedTo ?? null,
        ],
      );
      const id = inserted.rows[0]?.id;
      if (!id) throw new Error('INSERT em conversations nao retornou linha');
      const conversation = await selectDetail(tx, id);
      if (!conversation) throw new Error('conversa recem-criada nao pode ser lida');
      return { conversation, created: true };
    });
  }

  /**
   * Atribuicao ATOMICA da fila livre: `WHERE assigned_to IS NULL` faz o banco
   * decidir a corrida. Duas chamadas simultaneas -> a segunda afeta 0 linhas e
   * recebe `null`, que o service traduz em `CONVERSATION_ALREADY_ASSIGNED`.
   *
   * Mais robusto que lock otimista por `updated_at`: nao existe leitura previa
   * cujo valor possa envelhecer entre o SELECT e o UPDATE.
   */
  async claimIfUnassigned(
    tenantId: string,
    id: string,
    userId: string,
  ): Promise<ConversationDetail | null> {
    return this.db.withTenant(tenantId, async (tx) => {
      const updated = await tx.query<{ id: string }>(
        `UPDATE conversations SET assigned_to = $1, updated_at = NOW()
         WHERE id = $2 AND assigned_to IS NULL
         RETURNING id`,
        [userId, id],
      );
      const claimedId = updated.rows[0]?.id;
      return claimedId ? selectDetail(tx, claimedId) : null;
    });
  }

  /** Transferencia/liberacao: sobrescreve a atribuicao (o service ja autorizou). */
  async setAssignee(
    tenantId: string,
    id: string,
    userId: string | null,
  ): Promise<ConversationDetail | null> {
    return this.db.withTenant(tenantId, async (tx) => {
      const updated = await tx.query<{ id: string }>(
        `UPDATE conversations SET assigned_to = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING id`,
        [userId, id],
      );
      const changedId = updated.rows[0]?.id;
      if (!changedId) return null;
      // A participante que vira dona sai da lista (D-263 item 3): a dona nunca
      // e participante. Na mesma transacao, para a lista nunca mostrar as duas.
      if (userId !== null) {
        await tx.query(
          'DELETE FROM conversation_participants WHERE conversation_id = $1 AND user_id = $2',
          [changedId, userId],
        );
      }
      return selectDetail(tx, changedId);
    });
  }

  /**
   * Adiciona participante (D-263). Idempotente pela PK: `false` = ja estava.
   * O service ja autorizou e ja recusou a dona.
   */
  async addParticipant(
    tenantId: string,
    id: string,
    userId: string,
    addedBy: string,
  ): Promise<boolean> {
    return this.db.withTenant(tenantId, async (tx) => {
      const inserted = await tx.query<{ user_id: string }>(
        `INSERT INTO conversation_participants (tenant_id, conversation_id, user_id, added_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (conversation_id, user_id) DO NOTHING
         RETURNING user_id`,
        [tenantId, id, userId, addedBy],
      );
      return inserted.rows.length > 0;
    });
  }

  /** Remove participante (D-263). `false` = nao participava. */
  async removeParticipant(tenantId: string, id: string, userId: string): Promise<boolean> {
    return this.db.withTenant(tenantId, async (tx) => {
      const deleted = await tx.query<{ user_id: string }>(
        `DELETE FROM conversation_participants WHERE conversation_id = $1 AND user_id = $2
         RETURNING user_id`,
        [id, userId],
      );
      return deleted.rows.length > 0;
    });
  }

  /**
   * Troca o canal da conversa (D-175): atendimento manual que recebe a
   * "Nova conversa" passa a `whatsapp`, senao `createFromAgent` nao envia.
   */
  async setChannel(
    tenantId: string,
    id: string,
    channel: ConversationChannel,
  ): Promise<ConversationDetail | null> {
    return this.db.withTenant(tenantId, async (tx) => {
      const updated = await tx.query<{ id: string }>(
        `UPDATE conversations SET channel = $1, updated_at = NOW() WHERE id = $2 RETURNING id`,
        [channel, id],
      );
      const changedId = updated.rows[0]?.id;
      return changedId ? selectDetail(tx, changedId) : null;
    });
  }

  async setStatus(
    tenantId: string,
    id: string,
    status: ConversationStatus,
  ): Promise<ConversationDetail | null> {
    return this.db.withTenant(tenantId, async (tx) => {
      const updated = await tx.query<{ id: string }>(
        `UPDATE conversations SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING id`,
        [status, id],
      );
      const changedId = updated.rows[0]?.id;
      return changedId ? selectDetail(tx, changedId) : null;
    });
  }

  /**
   * Reabre conversa ENCERRADA (D-174) ja entregando para `assignedTo` — `null`
   * quando quem reabre e o paciente (fila livre), o usuario logado no
   * atendimento manual.
   *
   * `WHERE status = 'closed'` e a trava: duas mensagens simultaneas do paciente
   * reabrem uma vez so; a segunda recebe `null` e nao gera evento duplicado.
   */
  async reopenIfClosed(
    tenantId: string,
    id: string,
    assignedTo: string | null,
  ): Promise<ConversationDetail | null> {
    return this.db.withTenant(tenantId, async (tx) => {
      const updated = await tx.query<{ id: string }>(
        `UPDATE conversations SET status = 'active', assigned_to = $1, updated_at = NOW()
         WHERE id = $2 AND status = 'closed'
         RETURNING id`,
        [assignedTo, id],
      );
      const reopenedId = updated.rows[0]?.id;
      return reopenedId ? selectDetail(tx, reopenedId) : null;
    });
  }

  async setTags(tenantId: string, id: string, tags: string[]): Promise<ConversationDetail | null> {
    return this.db.withTenant(tenantId, async (tx) => {
      const updated = await tx.query<{ id: string }>(
        `UPDATE conversations SET tags = $1::jsonb, updated_at = NOW() WHERE id = $2 RETURNING id`,
        [JSON.stringify(tags), id],
      );
      const changedId = updated.rows[0]?.id;
      return changedId ? selectDetail(tx, changedId) : null;
    });
  }

  /**
   * Fixa a conversa para UM usuario. Idempotente pela chave natural
   * `(user_id, conversation_id)` — fixar o que ja esta fixado nao e erro.
   */
  async pin(tenantId: string, id: string, userId: string): Promise<void> {
    await this.db.withTenant(tenantId, (tx) =>
      tx.query(
        `INSERT INTO conversation_pins (tenant_id, user_id, conversation_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, conversation_id) DO NOTHING`,
        [tenantId, userId, id],
      ),
    );
  }

  /** Desafixar o que nao esta fixado tambem e no-op — o DELETE afeta 0 linhas. */
  async unpin(tenantId: string, id: string, userId: string): Promise<void> {
    await this.db.withTenant(tenantId, (tx) =>
      tx.query('DELETE FROM conversation_pins WHERE user_id = $1 AND conversation_id = $2', [
        userId,
        id,
      ]),
    );
  }

  /**
   * Zera `unread_count` e marca as mensagens do PACIENTE como lidas.
   * Devolve quantas mensagens mudaram (0 quando ja estava tudo lido).
   */
  async markAsRead(tenantId: string, id: string): Promise<number> {
    return this.db.withTenant(tenantId, async (tx) => {
      await tx.query(`UPDATE conversations SET unread_count = 0, updated_at = NOW() WHERE id = $1`, [
        id,
      ]);
      const marked = await tx.query<{ id: string }>(
        `UPDATE messages SET status = 'read', read_at = NOW()
         WHERE conversation_id = $1 AND sender_type = 'patient' AND status <> 'read'
         RETURNING id`,
        [id],
      );
      return marked.rows.length;
    });
  }

  /**
   * "Marcar como nao lida" (D-229): a conversa volta com pelo menos 1 e so zera
   * ao ser aberta de novo. NAO mexe em `last_message_at` — e isso que impede o
   * aviso de mensagem nova (D-241 item 2) de disparar — nem nas mensagens.
   */
  async markAsUnread(tenantId: string, id: string): Promise<void> {
    await this.db.withTenant(tenantId, (tx) =>
      tx.query(
        `UPDATE conversations SET unread_count = GREATEST(unread_count, 1), updated_at = NOW()
         WHERE id = $1`,
        [id],
      ),
    );
  }

  /** Existe neste tenant? Usado onde so o id importa. */
  async exists(tenantId: string, id: string): Promise<boolean> {
    return this.db.withTenant(tenantId, async (tx) => {
      const found = await tx.query<{ id: string }>(
        'SELECT id FROM conversations WHERE id = $1 LIMIT 1',
        [id],
      );
      return found.rows.length > 0;
    });
  }
}

async function selectByPhone(
  tx: DbTx,
  phone: string,
): Promise<{ id: string; patientPhone: string } | null> {
  // Exato primeiro; a variante do nono digito (D-176) so quando nao ha exato.
  const keys = phoneMatchKeys(phone);
  const placeholders = keys.map((_, index) => `$${index + 1}`).join(', ');
  const found = await tx.query<{ id: string; patient_phone: string }>(
    `SELECT id, patient_phone FROM conversations
     WHERE ${phoneDigitsSql('patient_phone')} IN (${placeholders})
     ORDER BY (${phoneDigitsSql('patient_phone')} = $1) DESC, created_at DESC, id ASC
     LIMIT 1`,
    keys,
  );
  const row = found.rows[0];
  return row ? { id: row.id, patientPhone: row.patient_phone } : null;
}

async function selectIdByPhone(tx: DbTx, phone: string): Promise<string | null> {
  return (await selectByPhone(tx, phone))?.id ?? null;
}

/** SELECT de uma conversa completa dentro de uma transacao ja com tenant. */
async function selectDetail(tx: DbTx, id: string): Promise<ConversationDetail | null> {
  const result = await tx.query<ConversationRow>(
    `SELECT ${LIST_COLUMNS} ${LIST_FROM} WHERE c.id = $1`,
    [id],
  );
  const row = result.rows[0];
  return row ? toConversationDetail(row) : null;
}
