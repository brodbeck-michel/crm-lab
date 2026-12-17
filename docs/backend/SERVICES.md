# ⚙️ Serviços do Backend

Especificação de cada serviço: responsabilidade, interface pública e dependências. O Agent-API implementa exatamente estas interfaces.

---

## Mapa de Serviços

```
AuthService ──────────┐
                      ├──→ (JWT context: userId, tenantId, role)
TenantContext ────────┘
        │
        ▼ (todos os serviços abaixo exigem contexto)
ConversationService ←→ MessageService ←→ WhatsAppService (externa)
        │
        ▼
ProposalService ←→ ExamCatalogService
        │
        ├──→ ApprovalService ──→ InternalChatService
        │
        ▼
AnalyticsService (read-only sobre proposals)
ThemeService
AuditService (write-only, chamado por todos)
QuickReplyService (macros do Composer, sem dependência de outro service)
```

---

## 1. AuthService

**Responsabilidade:** Login, tokens, refresh, contexto multitenant.

```typescript
interface AuthService {
  login(email: string, password: string): Promise<LoginResult>;
  refresh(refreshToken: string): Promise<{ accessToken: string; expiresIn: number }>;
  logout(refreshToken: string): Promise<void>;
  validateToken(token: string): Promise<JwtPayload>; // { userId, tenantId, role }
}
```

**Regras:**
- bcrypt para senhas (cost 12)
- accessToken 15 min, refreshToken 7 dias (armazenado hasheado no Redis)
- Login falho não revela se email existe ("credenciais inválidas")
- Verificar `user.isActive` E `tenant.isActive`

---

## 2. ConversationService

**Responsabilidade:** CRUD de conversas, atribuição, arquivamento.

```typescript
interface ConversationService {
  list(tenantId: string, filters: ConversationFilters): Promise<Paginated<Conversation>>;
  getById(tenantId: string, id: string): Promise<ConversationDetail>; // encerrada: visivel a todas (D-273)
  // D-273: recorte das rotas de envio; encerrada reabre atribuida a quem envia (reopenManually).
  openForReply(ctx: TenantContext, id: string): Promise<ConversationDetail>;
  findOrCreateByPhone(tenantId: string, phone: string): Promise<Conversation>;
  assign(tenantId: string, id: string, userId: string | null): Promise<Conversation>;
  // D-174: so dona/gestor/admin; 'closed' grava evento de sistema. Reabertura manual: createManual.
  updateStatus(tenantId: string, id: string, status: 'active' | 'closed'): Promise<Conversation>;
  markAsRead(tenantId: string, id: string, userId: string): Promise<void>;
  markAsUnread(ctx: TenantContext, id: string): Promise<void>; // CRMLAB-68, D-229
}
```

**Implementado (Agent-API-Conversations):** as assinaturas que precisam saber QUEM está
agindo recebem `TenantContext` no lugar de `tenantId` — `list(ctx, filters)`,
`getById(ctx, id)`, `assign(ctx, id, userId)`, `updateStatus(ctx, id, status)`,
`markAsRead(ctx, id)`, mais `update(ctx, id, patch)` (o `PATCH` do contrato) e
`updateTags(ctx, id, tags)`. `findOrCreateByPhone(tenantId, phone, patientName?)`
continua recebendo só `tenantId`: quem chama é o webhook, sem usuário logado.
Ver "Convenções Transversais" — o contexto é sempre o primeiro parâmetro.

**`awaitingReplySince` (CRMLAB-84, D-254):** a lista e o detalhe trazem a hora da primeira
mensagem do paciente depois da **mais recente** entre a última resposta humana (`agent` com
`automation` nulo) e o último encerramento ("Atendimento encerrado por X", D-259 — a fronteira do
relatório da D-257), por um `LEFT JOIN LATERAL` (`AWAITING_REPLY_LATERAL` em
`conversation.repository.ts`) que acha a última resposta pelo índice parcial
`idx_messages_human_reply` (migração 046) e o último encerramento por `idx_messages_closed_event`
(migração 051). Conversa encerrada: `null`. Sai já em ISO UTC (`to_char`), como as datas do reingajamento.

`createManual(ctx, dto)` é o `POST /conversations` (atendimento fora do WhatsApp,
API_CONTRACTS.md §2). Passa pelo mesmo `findOrCreateByPhone` — o canal vem do DTO e
`assignedTo` nasce com `ctx.userId`, em vez da fila livre. O telefone digitado é
normalizado para `+55…` antes da busca (o webhook grava com código do país; sem isso o
dedupe erraria justamente no paciente que já conversa pelo WhatsApp). Conversa
preexistente **não** troca de dono; se ela for de outro atendente, lança
`CONVERSATION_ALREADY_ASSIGNED` — o 404 do recorte por papel mandaria o atendente montar
orçamento numa conversa que ele não abre.

`startWhatsApp(ctx, { phone, content })` é o `POST /conversations/whatsapp` (botão "Nova
conversa", CRMLAB-50, D-175). Mesmo `findOrCreateByPhone` (canal `whatsapp`, `assignedTo =
ctx.userId`, sem nome), mesmas regras de `createManual` para conversa preexistente (reabre a
encerrada, 409 para a ativa de outro atendente), promove para `whatsapp` a conversa de outro
canal e então envia por `MessageService.createFromAgent` — o envio de sempre, com o mesmo
retry e o mesmo `failed` + `MESSAGE_SEND_FAILED`, agora com `conversationId` em `details`.
Devolve `{ conversation, message }`, com a conversa relida depois do envio.

**Regras:**
- `assign` com conflito simultâneo: primeira atribuição ganha. Implementado com
  `UPDATE ... WHERE assigned_to IS NULL` em vez do lock otimista por `updated_at`
  (D-023): a condição está na própria escrita, então não existe leitura prévia que
  possa envelhecer. Quem perde recebe `CONVERSATION_ALREADY_ASSIGNED` com
  `details: { assignedTo, assignedToName }`
- Atendente só lista as próprias + não atribuídas; gestor/admin listam todas.
  A mesma regra vale para LER uma conversa: a de outro atendente devolve `NOT_FOUND`
  (nunca `FORBIDDEN`). A exceção é `assign`, que devolve o 409 acima — quem clicou
  "Assumir" tarde demais precisa saber de quem a conversa é
- `ListConversationsResponse.counts` (`mine` / `unassigned`) sai do MESMO `SELECT` da
  listagem, via `COUNT(*) FILTER (...)` — nunca de contador separado (BUSINESS_RULES §5)
- Busca por nome por **pedaço** (D-296): cada palavra digitada vira
  `lower(crm_unaccent(patient_name)) LIKE '%palavra%'` (AND, qualquer ordem, `%`/`_` escapados),
  a mesma expressão do índice trigram da migração 061 (expressão diferente = índice não usado);
  quem começa pelo termo vem antes. Por telefone, comparando só dígitos. Helper único:
  `repositories/name-search.ts` (vale também para `patients.name`)
- Transferência gera mensagem de sistema "Conversa transferida de A para B" e preserva
  o histórico (WORKFLOWS §5)
- `markAsRead` zera `unread_count` e marca mensagens. `GET /conversations/:id` chama-o
  (PAGES.md §2 "Ao abrir: markAsRead"); `POST /conversations/:id/read` é o caminho
  explícito
- `markAsUnread` (D-229) grava `unread_count = GREATEST(unread_count, 1)` com o mesmo recorte
  do `markAsRead` (invisível → `NOT_FOUND`). Não mexe em `last_message_at`, não emite WS, sem
  audit. `list` aceita `unread: true` (recorte como o `scope`) e devolve `counts.unread`
- `searchMessages(ctx, query)` e `searchInConversation(ctx, id, query)` (D-228) resolvem o
  recorte por papel (`visibleTo` igual ao da listagem) e delegam a `MessageService.search`
- **`findOrCreateByPhone` cria ou reaproveita o paciente e grava `conversations.patient_id`
  na mesma transação (D-072).** A ligação mora no *repositório*, sobre a `DbTx` já aberta —
  chamar `PatientService` daqui abriria um segundo `withTenant` e travaria (D-008, uma
  conexão só). O nome vindo do perfil do canal **preenche** cadastro sem nome e **nunca**
  sobrescreve nome existente; paciente anonimizado (D-063) não é revivido. Conversa legada
  com `patient_id NULL` é religada no primeiro contato novo

---

## 3. MessageService

**Responsabilidade:** Mensagens de conversa, envio via canal externo, eventos WS.

```typescript
interface MessageService {
  listByConversation(tenantId: string, conversationId: string, page: Pagination & { before?: string; after?: string; around?: string }): Promise<Paginated<Message> & { cursors: MessageCursors }>; // cursor D-237, after/around D-230
  search(tenantId: string, criteria: { term: string; visibleTo: string | null; conversationId?: string; page: number; limit: number }): Promise<Paginated<MessageSearchHit>>; // D-228
  createFromAgent(tenantId: string, conversationId: string, senderId: string, dto: CreateMessageDTO): Promise<Message>;
  createFromPatient(tenantId: string, conversationId: string, dto: InboundMessageDTO): Promise<Message>; // via webhook
  createFromPhone(tenantId: string, conversationId: string, dto: InboundMessageDTO): Promise<Message | null>; // fromMe via webhook (D-173); null = eco do CRM
  createSystemEvent(tenantId: string, conversationId: string, content: string): Promise<Message>;
  // CRMLAB-66 (D-220..D-222)
  setAgentReaction(tenantId: string, conversationId: string, messageId: string, userId: string, emoji: string | null): Promise<Message | null>;
  applyInboundReaction(tenantId: string, input: { targetExternalId: string; fromMe: boolean; emoji: string }): Promise<boolean>;
  applySenderDelete(tenantId: string, targetExternalId: string): Promise<boolean>;
  applySenderEdit(tenantId: string, targetExternalId: string, newContent: string): Promise<boolean>;
}
```

**Implementado (Agent-API-Conversations):** `createSystemEvent(tenantId,
conversationId, content): Promise<Message>` — exatamente a assinatura acima; é a
interface que ProposalService/ApprovalService consomem. Instanciação:
`createMessageService(deps)` a partir de `ApiModuleDeps`. `createFromPatient` recebe
`InboundMessageInput` (`content`, `messageType?`, `attachmentUrl?`, `externalId?`).

**Regras:**
- `createFromAgent` / `createAttachmentFromAgent` em conversa **sem dona** assumem a conversa
  para `senderId` ANTES do INSERT (CRMLAB-75, D-215) — `claimForAgent`, sobre o mesmo
  `claimFreeConversation` (`services/conversation-claim.ts`) que `ConversationService.assign` usa
  na fila livre, com o mesmo audit `assign_conversation`. Perdeu a corrida →
  `CONVERSATION_ALREADY_ASSIGNED` e nada é gravado nem enviado. Conversa já atribuída não muda
  de dona. `createAutomated`, `createSystemEvent`, `createFromPatient` e `createFromPhone` não
  atribuem. A rota de anexo chama `claimForAgent` antes de gravar a mídia (sem arquivo órfão)
- `listByConversation` com `before` (D-237): as `limit` mensagens anteriores à mensagem
  `before`, na ordem `(created_at, id)`, lida no banco pelo id (nunca por um `createdAt` vindo
  do cliente — o fio tem milissegundos, a coluna tem microssegundos). `before` que não é desta
  conversa → `NOT_FOUND` (`resource: 'message'`). Busca `limit + 1` linhas para saber se ainda
  há histórico: `cursors.before` é o id da mais antiga devolvida, ou `null` no começo da conversa
- `after`/`around` (D-230): mesmo cursor por id, lido no banco. `cursors.after` é o id da mais
  nova devolvida quando existem mais novas, `null` na ponta da conversa
- `search` (D-228): full-text `portuguese` sobre `crm_unaccent(content)` com a expressão e o
  predicado do índice parcial da 043; sem apagadas, sem sistema; mais nova primeiro
- `createFromAgent` → chama WhatsAppService.send() → atualiza `status` conforme callback.
  A mensagem é persistida ANTES do envio: falha de canal deixa a linha com
  `status: 'failed'` e devolve `MESSAGE_SEND_FAILED` (502) — a bolha não some da tela
- Toda criação emite `conversation.new_message` no WebSocket (room = tenantId)
- `createSystemEvent` usado por: orçamento enviado, transferência, proposta ganha.
  Funciona em conversa encerrada (o fato aconteceu) e NÃO incrementa `unread_count`
- Enviar mensagem/anexo de agente em conversa encerrada: a rota chama
  `ConversationService.openForReply` antes, que reabre para quem envia (D-273). O guarda
  `CONVERSATION_ARCHIVED` (409, nome mantido — D-174) continua no `MessageService` para quem
  chega sem reabrir (reação, automática, orçamento)
- `createFromPatient` em conversa `closed` REABRE antes de gravar (D-174): `active`, sem dona,
  evento "Atendimento reaberto pelo paciente". `createFromPhone` (`fromMe`) não reabre
- `createFromPatient` incrementa `unread_count`, sobe `last_message_at` (mesma
  transação do INSERT) e é idempotente por `external_message_id` — a reentrega do
  canal não duplica mensagem nem evento
- `createFromPhone` (D-173, CRMLAB-46) é o `fromMe: true` do Evolution. Devolve `null` quando é
  **eco** do CRM: `externalId` já gravado, ou gravado durante a espera pelo envio em voo
  (`MessageRepository.hasPendingOutbound` — atendente com autor, `status: sent`, sem
  `externalId`, < 60 s; sondagem de 250 ms até 8 s, relógio injetável). Senão grava
  `sender_type: agent`, `sender_id: NULL`, `status: sent` — sem incrementar `unread_count`,
  subindo `last_message_at`, emitindo `conversation.new_message` — e é idempotente por
  `external_message_id` como `createFromPatient`
- `setStatus` com `externalId` que já é de uma cópia do celular (envio mais lento que a espera)
  apaga a cópia e grava o id na mensagem do CRM, na mesma transação; o service reemite
  `conversation.new_message`
- **Citação (D-221):** `createFromAgent`/`createAttachmentFromAgent` aceitam `quotedMessageId`
  (mesma conversa, não apagada — senão `NOT_FOUND`) e repassam ao driver `{ externalId, fromMe,
  content }` da original; `createFromPatient`/`createFromPhone` aceitam `quotedExternalId`
  (`stanzaId` do webhook)
- **Reação (D-222):** `setAgentReaction` envia pelo canal ANTES de gravar; `emoji: null` remove.
  `applyInboundReaction` é o webhook (`fromMe` decide o lado). Os dois emitem
  `conversation.message_updated`
- **Apagada/editada pelo remetente (D-220):** `applySenderDelete` grava `deleted_at` (nunca
  `DELETE`), `applySenderEdit` guarda a versão anterior em `message_edits`. Os dois gravam audit log
  sem o texto e emitem `conversation.message_updated`. `false` = alvo desconhecido/no-op
- **Tiques (CRMLAB-67, D-225):** mensagem do atendimento no canal `whatsapp` nasce `pending`;
  `confirmSent` → `sent`; falha → `failed`. `applyExternalStatus` (webhook Evolution
  `MESSAGES_UPDATE` e callback Cloud API) só sobe na ordem `pending < sent < delivered < read`
  (`failed` só de `pending`/`sent`) — a guarda está no `UPDATE` de `setStatusByExternalId` — e
  emite `message.status_updated` quando mudou
- **Reenvio (D-227):** `retryFailed(tenantId, conversationId, messageId)` reenvia a mesma linha
  (`failed` → `pending` → `sent`/`failed`), com a citação original; anexo relê a mídia por
  `MediaService.read`. Não é do atendimento, não está `failed` ou conversa encerrada → `CONFLICT`
- **Presença (D-226/D-227):** `sendAgentPresence` (best-effort, sem fila, sem esperar) e
  `emitPatientPresence` (webhook `PRESENCE_UPDATE` → WS `conversation.presence`, nada gravado)

---

## 4. ProposalService (CORAÇÃO DO SISTEMA)

**Responsabilidade:** Criação e ciclo de vida das propostas, cálculo de valores, alçada.

```typescript
interface ProposalService {
  create(ctx: TenantContext, dto: CreateProposalDTO): Promise<Proposal>;
  getById(ctx: TenantContext, id: string): Promise<ProposalDetail>;
  list(ctx: TenantContext, filters: ProposalFilters): Promise<Paginated<Proposal>>;
  updateStatus(ctx: TenantContext, id: string, status: ProposalStatus, reasonLost?: string): Promise<Proposal>;
  updateDiscount(ctx: TenantContext, id: string, discountPercent: number): Promise<Proposal>;
  /** CRMLAB-52 (D-119). Dona ou manager+. Grava o vínculo e concilia na mesma transação. */
  setLisReference(ctx: TenantContext, id: string, lisBudgetNumber: string | null): Promise<ProposalDetail>;
  /** CRMLAB-58 (D-200/D-201). Reserva -> envio pelo MessageService -> vínculo. */
  sendFromCard(ctx: TenantContext, id: string, dto: { conversationId: string; message: string }): Promise<ProposalDetail>;
  /** CRMLAB-58 (D-202). */
  resendFromCard(ctx: TenantContext, id: string, message: string): Promise<Message>;
  relinkConversation(ctx: TenantContext, id: string, conversationId: string): Promise<ProposalDetail>;
  setResponsible(ctx: TenantContext, id: string, userId: string): Promise<ProposalDetail>;
  // applySystemTransition(tx, tenantId, proposalId, { to, source, systemMessage, lisReconciled?,
  //   from?, guard?, reasonLost?, automation?, at?, auditExtra? })
  //   : Promise<SystemTransition | null> — transição de SISTEMA (D-204 item 5; LIS, D-252, e
  //   motor de tempo, D-210), e
  // announceSystemTransitions(deps, tenantId, transitions) depois do commit. Funções exportadas
  // de proposal.service.ts, não métodos: rodam na transação de quem chama (LisReconcileService,
  // §25; motor de tempo, §27) e não precisam das deps do service. O antigo `markWonFromLis`
  // (D-119) saiu na D-252.
}
```

**Regras (ver BUSINESS_RULES.md §1-3):**
- `create`: busca preços ATUAIS do catálogo (ignora preços vindos do cliente); snapshot em items
- `totalPrice = Σ(items.unitPrice × qty) × (1 − discount/100)` — recalculado a CADA escrita
- Se `discount > user.discountLimit` → `approvalStatus = 'pending'` + dispara ApprovalService
- `create`: recusa com `MANUAL_PROPOSAL_DISABLED` quando as Regras desligaram "Criar pelo CRM"
  (`origin.manualInCrm`, D-193)
- `updateStatus`: decide pela regra do laboratório — `checkTransition(readFunnelRules(...).manualMoves,
  from, to, actor)` (D-192, §26). Com os padrões: matriz de WORKFLOWS.md §4, `perdido` exige
  `reasonLost` válido, `ganho`/`perdido` terminais
- Proposta `pending` não pode ir para `orcamento_enviado`
- `ganho`/`perdido` setam `closedAt`; só saem dali se a regra "Reabrir" deixar (limpa `closedAt`
  e `reasonLost`; ganho conciliado pelo LIS nunca reabre)
- Toda mutação → AuditService
- **Transição de sistema (`applySystemTransition`; LIS pela D-252, antes `markWonFromLis` da
  D-119 item 4)** é a única que ignora `ALLOWED_TRANSITIONS`: vai de **qualquer** estágio não
  terminal para o destino, porque quem moveu foi o LIS (ou o motor de tempo). O texto abaixo é o
  histórico da D-119. Ela e o
  `updateStatus` compartilham um `transitionInTx(tx, …)` extraído do `updateStatus`: histórico,
  `closedAt`, mensagem de sistema ("Orçamento convertido em requisição no LIS"), invalidação de
  analytics, audit `update_proposal_status` com `newValues.source: "lis"` e `userId: null`, e WS
  `proposal.status_changed` **depois do commit**. O `UPDATE ... WHERE status NOT IN
  ('ganho','perdido') RETURNING` decide: 0 linhas → devolve `false` e não emite nada
  (idempotência, D-119 item 7). Proposta `pending` de aprovação também fecha: o LIS confirmou que
  o paciente pagou/requisitou, e a alçada era sobre o desconto oferecido, não sobre o fato.
- **`setLisReference`:** normaliza o número (D-119 item 1), recusa em `ganho`
  (`PROPOSAL_ALREADY_CLOSED`), traduz a violação do índice único para `CONFLICT
  lis_budget_number_taken` e chama `LisReconcileService.reconcileProposal` na mesma transação.
  Número de um cartão `bitlab` ainda em `novo_contato`, nunca enviado e sem conversa → absorve
  (apaga) o cartão e vincula aqui (D-198).
- **Origem `bitlab` (CRMLAB-57, D-195):** `updateDiscount`, `updateItems` e `setLisReference`
  recusam com `PROPOSAL_EDIT_NOT_ALLOWED` (`reason: "bitlab_origin"`). Sem conversa, a transição
  não grava mensagem de sistema. `canSeeProposal`: proposta `bitlab` sem responsável é visível a
  todo o tenant; `list` do atendente traz as dele **e** essas.
- **Envio pelo cartão (CRMLAB-58, D-200/D-201):** `sendFromCard` recebe um `MessageSender`
  (o `createFromAgent` do `MessageService`, injetado por `createProposalServices`; o teste troca o
  `WhatsAppService` por `makeProposalModule({ whatsapp })`). Três passos: (1) transação curta com
  `lockForSend` (`FOR UPDATE`), todas as checagens e a reserva `send_claim_id`; (2) envio **fora**
  da transação pelo caminho do Composer — falhou, `releaseSend` e o erro sobe; (3) transação curta
  com `finalizeSend` (confere a reserva), histórico, mensagem de sistema, audit
  `update_proposal_status` (`source: "send"`) na mesma transação; WS e analytics depois do
  commit. Falha no passo 3 é logada como `proposal.send_finalize_failed` (risco declarado, D-201).
- **Depois do envio (D-202):** `resendFromCard` (sem mudar estágio), `relinkConversation` e
  `setResponsible`, cada um com audit próprio (`resend_proposal_message`,
  `update_proposal_conversation`, `update_proposal_responsible`) e WS `proposal.updated`.

---

## 5. ExamCatalogService

**Responsabilidade:** Catálogo de exames do tenant.

```typescript
interface ExamCatalogService {
  /**
   * Onda 7: `filters.insuranceId?: string`. Quando presente, cada `Exam` do resultado vem
   * com `effectivePrice: number` e `priceSource: 'insurance' | 'private'` (fallback para
   * `pricePrivate` quando não há linha em `exam_prices` para o par exame/convênio).
   */
  list(tenantId: string, filters: ExamFilters): Promise<Paginated<Exam>>;

  /** Ativos E inativos, na ordem dos ids pedidos. Ids desconhecidos são omitidos. */
  getByIds(tenantId: string, ids: string[]): Promise<Exam[]>;

  /**
   * Versão estruturada de getByIds para quem precisa saber o que falhou.
   * Onda 7: 3º parâmetro `insuranceId?: string` — quando presente, cada entrada de `byId`
   * ganha `effectivePrice`/`priceSource` com a mesma lógica de fallback de `list`. **É esta
   * assinatura que o ProposalService (§4) consome** para precificar por convênio.
   */
  resolveActiveByIds(tenantId: string, ids: string[], insuranceId?: string): Promise<ExamResolution>;

  create(ctx: TenantContext, dto: CreateExamRequest): Promise<Exam>;     // manager/admin
  update(ctx: TenantContext, id: string, dto: UpdateExamRequest): Promise<Exam>; // manager/admin

  /** Onda 7. Uma linha por convênio COM preço cadastrado para este exame. Qualquer papel do tenant. */
  listPrices(ctx: TenantContext, examId: string): Promise<ExamPrice[]>;

  /**
   * Onda 7. Upsert em lote — semântica de PUT (estado completo): linha ausente do corpo é
   * removida. manager/admin. Valida que cada `insuranceId` do corpo existe e está ativo no
   * tenant, senão `NOT_FOUND`/`VALIDATION_ERROR`. Invalida `cache.delByPrefix('exams:<tenantId>:')`.
   */
  upsertPrices(ctx: TenantContext, examId: string, dto: UpdateExamPricesRequest): Promise<ExamPrice[]>;

  /**
   * CRMLAB-23 (D-177/D-178). Admin apenas. Parser puro em `lib/exam-csv.ts` (sem I/O).
   * `previewImport` lê, valida e classifica (create/update pelo `code` no tenant) — não grava.
   * `confirmImport` revalida do zero e, sem nenhum erro, grava tudo num único
   * `db.withTenant` (INSERT ... ON CONFLICT (tenant_id, code) DO UPDATE em lotes);
   * qualquer erro → `VALIDATION_ERROR` e nada gravado. Audit `import_exam_catalog`,
   * invalida `exams:<tenantId>:`.
   */
  previewImport(ctx: TenantContext, dto: ImportExamCatalogRequest): Promise<ExamImportPreview>;
  confirmImport(ctx: TenantContext, dto: ImportExamCatalogRequest): Promise<ExamImportResult>;
}
// Nota de camada: `listPrices`/`upsertPrices` devolvem ARRAY cru (`ExamPrice[]`), não
// `ListExamPricesResponse`. Cada forma está certa na sua camada — o service devolve o dado, e
// é `exam.routes.ts` (GET/PUT /exams/:id/prices) quem embrulha em `{ prices }` na resposta
// HTTP, obedecendo a regra de envelope de listagem (D-070, API_CONTRACTS.md §4). Não é
// divergência a "consertar": `ListExamPricesResponse` é forma de fio HTTP, não de retorno de
// service — o mesmo padrão de `list()` acima, que devolve `Paginated<Exam>` e não
// `ListExamsResponse`.

interface ExamResolution {
  found: Exam[];            // somente ATIVOS, na ordem dos ids pedidos
  byId: Map<string, Exam>;  // os mesmos de `found`, indexados — com effectivePrice/priceSource
                             // quando `insuranceId` foi passado (Onda 7)
  invalidIds: string[];     // missingIds + inactiveIds — vai direto em details.examIds
  missingIds: string[];     // não existem neste tenant (ou pertencem a outro)
  inactiveIds: string[];    // existem mas estão com isActive:false
}
```

**Regras:**
- `code` único por tenant → `CONFLICT` (409). Verificado antes do INSERT e, em corrida,
  pelo índice único (`23505` convertido para `CONFLICT`, nunca 500)
- Desativar (`isActive: false`) em vez de deletar — propostas históricas referenciam.
  **Não há endpoint DELETE**; `getByIds` continua devolvendo o exame desativado
- Cache 1h (`EXAM_CACHE_TTL_SECONDS = 3600`), invalidado em create/update **e em
  `upsertPrices`** (Onda 7)
- Busca (`?search=`) por **nome, código e sinônimo** (Onda 7), sem sensibilidade a caixa nem a
  acento (dobra via `translate` no SQL — `unaccent` não está disponível no PGlite dos testes).
  Sinônimo é o terceiro ramo do `OR`, sobre `exam_synonyms` (SCHEMA.md §20)
- Filtros: `?active=`, `?category=` (também sem acento/caixa), `?page`/`?limit`
  (default 1/20, máx. 100), `?sortBy`/`?order` (whitelist de colunas), `?insuranceId=` (Onda 7)
- **Onda 7 — TUSS/AMB/material/sinônimos:** `create`/`update` aceitam `tussCode`, `ambCode`,
  `material` (colunas simples) e `synonyms?: string[]` — regravado por
  delete-then-insert em `exam_synonyms`, **dentro da mesma transação** do create/update
  (semântica de PUT sobre a coleção filha: enviar `synonyms` substitui o conjunto inteiro).
  `list`/`getByIds` populam `synonyms: string[]` via `LEFT JOIN LATERAL` (`[]` quando nenhum).
  Código TUSS/AMB não confirmado é `null`, nunca inventado (D-081).
- **Onda 7 — preço por convênio:** `listPrices`/`upsertPrices` são donos de `exam_prices`
  (SCHEMA.md §19), com o mesmo padrão transacional de sinônimos (delete-then-insert). No `list`
  com `insuranceId`, o SQL faz `LEFT JOIN exam_prices ep ON ep.exam_id = e.id AND
  ep.insurance_id = $insuranceId` e projeta
  `COALESCE(ep.price, e.price_private) AS effective_price,
  CASE WHEN ep.price IS NOT NULL THEN 'insurance' ELSE 'private' END AS price_source`
  — **o fallback nunca bloqueia** (decisão 4 do spec da Onda 7). A chave de cache da listagem
  (`listCacheKey`) incorpora `insuranceId` no hash.

**Cache — chave e invalidação:**
- Chave: `exams:<tenantId>:list:<filtros normalizados>` (inclui `insuranceId` desde a Onda 7).
  O `tenantId` é o **primeiro segmento**: cache que vaza entre tenants é falha de isolamento
  igual a uma query sem `WHERE tenant_id`.
- Invalidação: `cache.delByPrefix('exams:<tenantId>:')` em create/update/`upsertPrices` —
  derruba todas as combinações de filtro daquele tenant e de nenhum outro.

**`getByIds` / `resolveActiveByIds` NÃO passam pelo cache** — de propósito. O ProposalService
lê por aqui o preço **atual** do catálogo (BUSINESS_RULES §1, WORKFLOWS §2 passo 5); servir esse
caminho de cache arriscaria gravar uma proposta com preço obsoleto. Custo: uma query por PK.
Vale também para o preço por convênio (Onda 7): `resolveActiveByIds(..., insuranceId)` não lê
`exams:<tenantId>:` — preço de convênio nunca sai obsoleto, mesma razão do preço particular.

Uso pelo ProposalService (Onda 7 — com convênio):

```typescript
const resolution = await examCatalog.resolveActiveByIds(ctx.tenantId, ids, dto.insuranceId ?? undefined);
if (resolution.invalidIds.length > 0) {
  throw new BusinessError('EXAM_NOT_FOUND_OR_INACTIVE', { examIds: resolution.invalidIds });
}
// resolution.byId[examId].effectivePrice / .priceSource viram o snapshot do item
// (unitPrice / priceSource em proposal_items, D-004 estendido)
```

---

## 6. ApprovalService

**Responsabilidade:** Fluxo de aprovação de descontos acima da alçada.

```typescript
interface ApprovalService {
  requestApproval(ctx: TenantContext, proposalId: string): Promise<void>;
  approve(ctx: TenantContext, proposalId: string): Promise<Proposal>;
  reject(ctx: TenantContext, proposalId: string, reason: string): Promise<Proposal>;
  listPending(ctx: TenantContext): Promise<Proposal[]>;
}
```

**Regras:**
- `requestApproval`: notifica gestores via WS (`approval.requested`) e audita. Não posta no chat interno desde o CRMLAB-146 (D-318) — o pedido aparece em Decisões
- `approve`: só manager/admin; e só se `discount <= approver.discountLimit`
- `reject`: motivo obrigatório; notifica criador
- Decisões auditadas

---

## 7. InternalChatService

**Responsabilidade:** Canais e DMs internos do laboratório.

```typescript
interface InternalChatService {
  listChannels(ctx: TenantContext): Promise<Channel[]>;
  listMessages(ctx: TenantContext, channelId: string, page: Pagination): Promise<Paginated<InternalMessage>>;
  send(ctx: TenantContext, channelId: string, dto: { content: string; attachedProposalId?: string }): Promise<InternalMessage>;
  createSystemPost(tenantId: string, channelKey: string, content: string, attachedProposalId?: string): Promise<void>;

  /** Onda 6 (D-068): zera o unreadCount do canal para o usuário do ctx. Idempotente. */
  markChannelRead(ctx: TenantContext, channelId: string): Promise<void>;

  /** D-101: diretório de usuários do tenant elegíveis a DM (exclui o próprio ctx.userId e inativos). */
  listDirectory(ctx: TenantContext): Promise<ChatDirectoryUser[]>;

  /** D-101: get-or-create idempotente da DM com otherUserId. Mesmo par → mesmo canal sempre. */
  getOrCreateDirectChannel(ctx: TenantContext, otherUserId: string): Promise<Channel>;

  /** CRMLAB-101 (D-271): mensagem com um arquivo (texto opcional); `scanId` no lugar do arquivo (D-346). */
  sendAttachment(ctx: TenantContext, channelId: string, dto: SendInternalAttachmentBody): Promise<InternalMessage>;

  /** CRMLAB-101 (D-271): bytes + nome original + MIME, só para quem vê o canal. */
  readAttachment(ctx: TenantContext, channelId: string, attachmentId: string): Promise<{ buffer: Buffer; mimeType: string; fileName: string }>;

  /** CRMLAB-117 (D-282): a autora corrige o texto da própria mensagem. */
  editByAuthor(ctx: TenantContext, channelId: string, messageId: string, content: string): Promise<InternalMessage>;

  /** CRMLAB-117 (D-282): a autora apaga para todos (esconde, nunca apaga). */
  deleteByAuthor(ctx: TenantContext, channelId: string, messageId: string): Promise<void>;
}
```

**Regras:**
- Canais padrão criados no onboarding: `Geral` (chave `geral`) e `Avisos gerais` (chave `avisos`) — CRMLAB-146, D-318
- Proposta anexada renderiza como cartão (frontend resolve via GET /proposals/:id)
- Console de plataforma tem chat PRÓPRIO, isolado (sem acesso aos canais de labs)
- **DM (D-101, migração `010_internal_chat_dm.sql`, SCHEMA.md §11):** `getOrCreateDirectChannel`
  rejeita `otherUserId === ctx.userId` (`VALIDATION_ERROR`) e exige que `otherUserId` exista,
  esteja ativo e no MESMO tenant (`NOT_FOUND` — RLS já esconde usuário de outro tenant). A chave
  é `dm:{menorId}:{maiorId}` (par ordenado, `dm_user_a_id < dm_user_b_id`); `INSERT ... ON
  CONFLICT (tenant_id, key) DO NOTHING` seguido de `SELECT` no conflito é o que torna a criação
  idempotente sem duas linhas para o mesmo par
- **Visibilidade de DM é por participante:** `listChannels` e `findChannelById` (usado por
  `listMessages`/`send`/`markChannelRead`) filtram `kind = 'channel' OR ctx.userId IN
  (dm_user_a_id, dm_user_b_id)` — uma DM alheia (mesmo tenant, mas o usuário não é um dos dois
  participantes) é `NOT_FOUND`, nunca aparece em `listChannels` nem é acessível por id adivinhado
- `Channel.otherUserId`/`otherUserName` só existem em `kind: "dm"` — é o OUTRO participante,
  resolvido por quem pergunta; o `name` gravado na linha da DM é interno e nunca é exibido
- `listDirectory` não pagina nem busca — laboratório pequeno o bastante para uma lista só
- **`unreadCount` é derivado de `channel_reads` (D-068, SCHEMA.md §17), não mais `0` fixo**
  (supera D-044): conta mensagens do canal com `created_at > last_read_at` cujo `sender_id` não
  é o do usuário. Mensagem de sistema conta. Sem linha de leitura, conta todas as de terceiros.
  `Channel.lastReadAt` acompanha, para a tela desenhar o divisor de "novas mensagens"
- `markChannelRead` é
  `INSERT ... ON CONFLICT (channel_id, user_id) DO UPDATE SET last_read_at = NOW()` — idempotente
  por construção, sem leitura prévia. Canal de outro tenant → `NOT_FOUND`. Não gera audit log
- **`listMessages` pagina do fim (D-069):** `page=1` é a fatia das mensagens **mais recentes**,
  com os itens em ordem cronológica crescente **dentro** da página; `page=2` é o bloco
  anterior. O `OFFSET` é `max(0, total - page * limit)` e o `LIMIT` da última página é o resto.
  Um chat abre no fim; paginar do começo obrigava a tela a fazer dois requests (um só para
  descobrir `totalPages`)
- `listMessages` **não** marca o canal como lido: ler página antiga do histórico não é ter
  visto a mensagem nova. É a diferença deliberada para `GET /conversations/:id` (D-035), onde
  a página 1 é literalmente o fim da conversa
- **Anexo (CRMLAB-101, D-271):** `sendAttachment` valida tipo (`ALLOWED_MEDIA_MIME_TYPES` →
  `VALIDATION_ERROR`), tamanho (`MAX_MEDIA_BYTES` → `MEDIA_TOO_LARGE`) e magic bytes
  (`resolveStoredMimeType`; divergente → `VALIDATION_ERROR`) ANTES de abrir a transação; dentro
  dela confere o canal (`findChannelById` com o usuário — DM alheia é `NOT_FOUND`), insere a
  mensagem, insere `internal_message_attachments` e grava o arquivo em disco com o `id` da linha
  (falha de disco desfaz tudo). Emite `internal_chat.new_message` (só ids) depois do commit.
  `readAttachment` exige o mesmo acesso ao canal e que o anexo seja de uma mensagem DESTE canal;
  arquivo fora do disco → `NOT_FOUND` com log. Sem audit log (mensagem do chat não é auditada)
- **Anexo com `scanId` (CRMLAB-216, D-346):** `ScanService.prepareForAttachment` lê a foto sem tirá-la da
  fila (já validada e em JPEG, não reconverte). Na mesma transação do canal + mensagem + anexo,
  `ScanService.consumeIn(tx, id)` faz o `DELETE ... RETURNING`; sem linha → `NOT_FOUND scan_not_found` e
  tudo é desfeito. O arquivo da fila é apagado depois do commit (`removeFile`)
- **Editar / apagar para todos (CRMLAB-117, D-282):** `editByAuthor`/`deleteByAuthor` conferem o
  canal (`findChannelById` com o usuário — DM alheia é `NOT_FOUND`), travam a linha (`FOR
  UPDATE`), exigem que a mensagem seja DESTE canal e aplicam `internalMessageAuthorActionBlock`
  (shared, a mesma da tela): não é a autora (sistema incluído) → `FORBIDDEN` `not_author`;
  apagada, com áudio/documento (só no editar — imagem/vídeo editam a legenda, nunca o arquivo)
  ou fora do prazo (15 min / 48 h) → `CONFLICT` com
  `details.reason`. Editar guarda a versão anterior em `internal_message_edits` e sobe
  `edited_at`; apagar grava `deleted_at`. Depois do commit: audit `edit_internal_message` /
  `delete_internal_message` (com `userId`; a exceção à regra "chat não é auditado", porque
  mexe em mensagem já lida por outros) e WS `internal_chat.message_updated` (só ids). Apagada
  some da API (`content: ""`, sem anexo/proposta; download `NOT_FOUND`) e do `unreadCount`
- **Confirmação de leitura (CRMLAB-123, D-300/D-301):** `listMessages` devolve também
  `readState` — `listChannelReaders` (uma consulta por canal: membros × `channel_reads` × `MAX(created_at)
  <= last_read_at` pelo índice do canal) e `channelReadUpTo` (shared, o menor entre eles). Membros:
  DM = o outro participante; canal = ativos do tenant sem `platform_operator`. `markChannelRead`
  devolve se a leitura passou de mensagem de outra pessoa (não apagada); só então emite
  `internal_chat.channel_read` `{ channelId, userId, readUpTo, lastReadAt }` — DM: `emitToUser` do outro; canal:
  `emitToTenant`

---

## 8. ThemeService

**Responsabilidade:** Personalização visual do tenant.

```typescript
interface ThemeService {
  getCurrent(tenantId: string): Promise<Theme>;
  update(ctx: TenantContext, dto: UpdateThemeDTO): Promise<Theme>; // admin only
  getPresets(): ThemePreset[]; // os 5 temas prontos (estático)
}
```

**Regras:**
- Armazena SÓ as 5 cores base + radiusId + fontId + brand (D-005)
- Validar formato hex das cores
- Theme retorna no payload de login (evita request extra)

---

## 9. AnalyticsService

**Responsabilidade:** Métricas de conversão e pipeline. READ-ONLY.

```typescript
interface AnalyticsService {
  getConversionFunnel(ctx: TenantContext, period: DateRange): Promise<FunnelReport>;
  getPipelineSnapshot(ctx: TenantContext): Promise<PipelineSnapshot>;
  getTeamPerformance(ctx: TenantContext, period: DateRange): Promise<TeamReport>; // gestor/admin
}
```

**Regras:**
- TODOS os números derivam de `proposals` (nunca contadores separados) — BUSINESS_RULES.md §5
- Cache Redis 5 min por (tenantId, período)
- Atendente vê apenas métricas próprias (conversão "parcial")

**Tempo de resposta (CRMLAB-83, D-257)** — `ResponseTimeService` (`response-time.service.ts`),
no mesmo módulo de rotas (`GET /analytics/response-time`), gestor/admin:

```typescript
interface ResponseTimeService {
  getReport(ctx: TenantContext, query: ResponseTimeQuery): Promise<ResponseTimeReport>;
}
```
- Valida o período com o `resolvePeriod` do Analytics e limita a 93 dias. As datas viram
  instantes UTC pela meia-noite **local** do fuso de `business_hours`.
- `response-time.repository.ts` (`listBlocks`) devolve um bloco por linha: uma query com função
  de janela sobre a sequência paciente / resposta humana / encerramento das conversas com
  mensagem do paciente no período (o bloco pode ter começado antes; a resposta pode vir depois).
- Minutos úteis em TS com `businessMinutesBetween` (o mesmo do alerta, D-254), com os feriados
  cadastrados do início do período até a resposta mais tardia. Agrega por quem respondeu
  (`sender_id`; nulo = "Celular"), mais o total e o dia a dia. Sem cache no servidor.

**Lembretes por atendente (CRMLAB-103, D-279)** — `ProposalReminderReportService`
(`proposal-reminder-report.service.ts`), no mesmo módulo de rotas (`GET /analytics/reminders`),
gestor/admin (atendente → `FORBIDDEN`). SÓ LEITURA, sem cache.

```typescript
interface ProposalReminderReportService {
  getReport(ctx: TenantContext, query: ProposalReminderReportQuery): Promise<ProposalReminderReport>;
}
```
- Período por `resolvePeriod` (padrão 30 dias, invertido → `VALIDATION_ERROR`), bordas nas
  meias-noites locais do fuso de `business_hours` (`localMidnight`/`nextDay` do tempo de
  resposta). Sem teto de dias.
- "Hoje" dos vencidos = `saoPauloToday(now)`, passado ao SQL (regra de `isReminderDue`).
- `proposal-reminder.repository.ts` (`countByOwner`): uma query agrupada por
  `proposals.created_by` com `COUNT … FILTER`, `FULL JOIN` com os usuários ativos do tenant
  (zerados aparecem); inativo e "sem responsável" só com número. Tudo dentro de `withTenant`.
- O service soma `resolved` e o total e ordena: mais vencidos, mais resolvidos, nome.

---

## 10. AuditService

**Responsabilidade:** Log imutável de ações críticas.

```typescript
interface AuditService {
  log(entry: {
    tenantId: string; userId: string | null;
    action: string; entityType: string; entityId: string;
    oldValues?: object; newValues?: object;
    ipAddress?: string; userAgent?: string;
  }): Promise<void>;
  query(ctx: TenantContext, filters: AuditFilters): Promise<Paginated<AuditEntry>>; // admin only
}
```

**Regras:**
- Append-only: sem update/delete
- `log()` nunca lança exceção que quebre a operação principal (fire-and-forget com retry em fila)

---

## 11. WhatsAppService (Integração Externa)

**Teto de primeiros contatos (CRMLAB-134, D-305/D-306):** `services/first-contact.service.ts`
(`createFirstContactGuard({ db })` → `assertAllowed(tenantId, conversationId)`), injetado no
`MessageService` (`firstContact`) por `createConversationServices` e `createMessageService`.
`createFromAgent`, `createAttachmentFromAgent` e `retryFailed` chamam antes de gravar/reenviar, só
em conversa `whatsapp`. O guard lê `firstContactLimit` (`readFunnelRules`), confere
`isQrWhatsAppActive`, `isFirstContact` e `countRecentFirstContacts`
(`repositories/first-contact.repository.ts`, janela móvel de 60 min) e lança
`FIRST_CONTACT_LIMIT_REACHED { limit, retryAt }` com log `whatsapp.first_contact_limited`.
`ConversationService.startWhatsApp` repassa o erro com `conversationId`. Automações
(`createAutomated`) não passam pelo guard.

**Motivo da queda (D-307):** `markWhatsAppDisconnected(tx, tenantId, { reason, statusCode })`
grava `disconnected_at/disconnect_reason/disconnect_status_code`; o webhook manda `logged_out`
(401) ou `other`, o "Desconectar" da tela manda `manual`; `markWhatsAppConnected` zera.
`findConnectionState` devolve `lastDisconnect`, que `getWhatsAppStatus` expõe quando não conectado.

**Responsabilidade:** Adapter para WhatsApp Business API.

```typescript
interface WhatsAppService {
  send(tenantId: string, phone: string, content: string): Promise<{ externalId: string }>;
  handleWebhook(payload: unknown): Promise<InboundMessageDTO>; // valida assinatura!
  handleStatusCallback(payload: unknown): Promise<{ externalId: string; status: MessageStatus }>;
}
```

**Implementado (Agent-API-Conversations):** `handleWebhook` e `handleStatusCallback`
devolvem **lista** (`InboundMessageDTO[]` / `StatusCallbackDTO[]`) — a Meta entrega
lote, e descartar as demais mensagens de um POST perderia mensagem de paciente (D-025).
Nenhum dos dois lança: payload malformado devolve lista vazia.

**Regras:**
- Credenciais por tenant (cada lab conecta seu número) — resolvidas por
  `WhatsAppCredentialsResolver`. **A tabela existe a partir da Onda 6**: o resolver passa a
  consultar `ChannelSettingsService.resolveCredentials(tenantId, 'whatsapp')`
  (`tenant_channels`, SCHEMA.md §15) e cai nas env vars **campo a campo** — linha ausente ou
  coluna nula (D-073), e não "linha existe ⇒ ignora env": um laboratório pode ter conectado o
  número sem ainda ter girado o segredo do webhook. É isso que mantém dev e CI funcionando sem
  nenhuma linha na tabela. Fecha o pedido de D-024; a identidade do tenant continua vindo do
  slug na URL do webhook. `apiUrl` fica fora da tabela: é endereço da API do canal (e decide
  driver mock × real), não credencial do laboratório
- **Aberto:** `findCredentials` não filtra `is_active` — um canal desativado na tela continua
  alimentando o webhook. Comportamento não definido em contrato; ver `docs/STATUS.md`
- Webhook: validar assinatura HMAC antes de processar, com `crypto.timingSafeEqual`
  (comparação de string vaza o dígito certo pelo tempo de resposta)
- Envio em fila com retry exponencial (3 tentativas) → status `failed` após esgotar.
  A fila é `src/lib/queue.ts` (`QueueService`, driver in-memory; Bull/Redis entra atrás
  da mesma interface — D-011). O relógio é injetável, então o retry é testável em
  milissegundos
- Em dev/teste: driver mock que ecoa mensagens (escolhido por `WHATSAPP_API_URL` vazia)

---

## 12. PatientService (Onda 6 — D-059)

**Responsabilidade:** cadastro do paciente, timeline de interações e os dois caminhos de LGPD.
Dono da tabela `patients` (SCHEMA.md §14) e da coluna `conversations.patient_id`.

```typescript
interface PatientService {
  list(ctx: TenantContext, filters: ListPatientsQuery): Promise<ListPatientsResponse>;
  getById(ctx: TenantContext, id: string): Promise<PatientDetail>;
  update(ctx: TenantContext, id: string, dto: UpdatePatientRequest): Promise<PatientDetail>;
  timeline(
    ctx: TenantContext,
    id: string,
    query: ListPatientTimelineQuery,
  ): Promise<ListPatientTimelineResponse>;

  /** LGPD — admin. Dump completo do titular, SEM recorte por papel (D-062). */
  exportData(ctx: TenantContext, id: string): Promise<PatientExport>;

  /** LGPD — admin. Anonimiza cadastro + cópias denormalizadas (D-063). Idempotente. */
  anonymize(
    ctx: TenantContext,
    id: string,
    dto: AnonymizePatientRequest,
  ): Promise<AnonymizePatientResponse>;

  /** Qualquer papel de laboratório (D-133, CRMLAB-11). Idempotente. */
  inactivate(
    ctx: TenantContext,
    id: string,
    dto: InactivatePatientRequest,
  ): Promise<PatientDetail>;

  /** Qualquer papel de laboratório (D-133). Idempotente. */
  reactivate(
    ctx: TenantContext,
    id: string,
    dto: ReactivatePatientRequest,
  ): Promise<PatientDetail>;
}
```

**Não existe `PatientService.findOrCreateByPhone`.** O paciente nasce do canal, e nasce dentro
da transação da conversa — ver a regra de nascimento abaixo.

**Regras:**
- **Visibilidade (D-060):** atendente enxerga apenas pacientes com ao menos uma conversa
  visível para ele (atribuída a ele **ou** não atribuída) — o mesmo recorte do
  ConversationService §2. Gestor/admin veem todos. Fora da visibilidade: `NOT_FOUND`, nunca
  `FORBIDDEN`. O recorte vale para `list`, `getById`, `update` e `timeline`, **e também para os
  contadores e as entradas da timeline** — senão a ficha viraria um caminho lateral para ler a
  conversa de outro atendente.
- **Leitura pela encerrada (D-273):** `getById` e `timeline` usam `readVisibilityOf(ctx)` —
  `visibilityOf` + `closedConversations: true`, que soma as conversas encerradas de qualquer
  atendente (as que o atendimento já abre para todas). `list` e as escritas (`update`,
  `inactivate`, `reactivate`, via `getForWrite`) seguem `visibilityOf`. O detalhe traz
  `canEdit` calculado na query com esse recorte de escrita.
- `MediaService.prepareOutbound` valida o anexo de saída sem gravar; `storePrepared` grava.
  `storeOutbound` = os dois (D-273: a rota de anexo valida antes de reabrir a encerrada).
  Imagem sai de `prepareOutbound` já em JPEG (`convertImageToJpeg`, `image-to-jpeg.ts`,
  CRMLAB-128/D-290); `storeInbound(tenantId, dto, { keepFormat })` faz o mesmo na entrada —
  `keepFormat` é a figurinha. `StoredMedia.fileName` traz o nome gravado (`.jpg`).
- `conversationCount`, `proposalCount` e `lastInteractionAt` são **derivados na query**, nunca
  colunas (BUSINESS_RULES §5).
- `update` não toca em `conversations.patient_name/phone/email`: são o registro do que o canal
  informou, e continuam servindo `/conversations` até a onda que as remover (D-059).
  `phone` não é editável (chave de deduplicação).
- `document` é normalizado para 11 dígitos e tem o DV validado antes de gravar.
- `timeline` é a união de 4 origens (`conversations`, `messages`, `proposals`,
  `proposal_status_history`) ordenada por `at DESC, id DESC`, paginada com o `PaginationMeta`
  padrão. `preview` da mensagem é truncado em 160 caracteres **no SQL** (`left(content, 160)`),
  não em memória: truncar depois de trazer 50 mensagens completas é trazer o que não se usa.
- **Nascimento do paciente (D-072):** quem cria é `upsertPatientByPhone(tx, ...)`, função de
  repositório em `patient.repository.ts`, chamada por
  **`ConversationRepository.findOrCreateByPhone`** — não por este service. A chamada é sobre a
  transação **já aberta** pela conversa, porque paciente e `conversations.patient_id` precisam
  nascer no mesmo commit; um método de service abriria um segundo `withTenant`, e transação não
  aninha (D-008). Um wrapper `findOrCreateByPhone` em `PatientService`/`PatientRepository` não
  teria consumidor de produção, e por isso **não existe**.
  A corrida entre duas mensagens simultâneas do mesmo telefone morre no banco:
  ```sql
  INSERT INTO patients AS p (tenant_id, phone, name) VALUES ($1, $2, $3)
  ON CONFLICT (tenant_id, phone) DO UPDATE
    SET name = CASE WHEN p.anonymized_at IS NOT NULL THEN p.name
                    ELSE COALESCE(p.name, EXCLUDED.name) END,
        updated_at = NOW()
  RETURNING <colunas>
  ```
  O `DO UPDATE` também escreve `name`, com as três regras de D-072: nunca sobrescreve nome já
  cadastrado, preenche quando o cadastro está sem nome, e paciente anonimizado (D-063) não
  recebe nome de volta. O `RETURNING` sai do próprio `INSERT` — um `WITH ... SELECT FROM
  patients` enxergaria o snapshot anterior ao statement e não acharia a linha recém-inserida.
- `exportData` é o **único** método que ignora o recorte por papel, e por isso é `admin`:
  exportação parcial seria uma resposta errada a um pedido de titular. Registra
  `export_patient_data` no AuditService.
- `anonymize` roda tudo em **uma transação**: limpa o cadastro, troca `phone` pelo placeholder
  `'anon-' || substring(id::text, 1, 8)` (preserva `NOT NULL` e a unicidade), limpa as cópias
  denormalizadas das conversas do paciente e grava `anonymized_at`. Não apaga proposta,
  mensagem nem audit log. Registra `anonymize_patient` com o `reason` — **nunca** com os
  valores antigos.
- Depois de anonimizado, `update` lança `BusinessError('CONFLICT', { reason:
  'patient_anonymized' })`; `getById` e `exportData` continuam funcionando.
- **`inactivate`/`reactivate` (D-133, CRMLAB-11):** ao contrário de `exportData`/`anonymize`,
  **não** são `admin` — qualquer papel que enxergue o paciente aciona (mesma alçada do
  `update`). `inactivate` grava `inactivated_at`/`inactivation_reason`; `reactivate` zera os
  dois. As duas são idempotentes (`WHERE inactivated_at IS [NOT] NULL` no repositório) e só
  gravam audit log (`inactivate_patient`/`reactivate_patient`, `newValues: { reason }`) quando o
  estado de fato muda. Paciente anonimizado recebe o mesmo `CONFLICT` de `update` — reabrir um
  cadastro apagado por qualquer caminho continua proibido.
- **Exceção de ownership registrada:** `anonymize` escreve nas colunas denormalizadas de
  `conversations` — é o único caminho que faz isso. Enquanto essas colunas existirem, elas são
  cópia da identidade do paciente, e o dono da identidade é este service. Não passa pelo
  `ConversationService` porque a escrita precisa estar na mesma transação da anonimização.
- **Exceção de ownership registrada (simétrica, Onda 6):** `ConversationRepository` escreve em
  `patients` — via `upsertPatientByPhone` — e em `conversations.patient_id`, ambas colunas cujo
  dono é este service. É a contrapartida da exceção acima: a identidade do paciente e a conversa
  do canal nascem no mesmo commit, e a única forma de garantir isso com transação que não aninha
  (D-008) é a conversa chamar a função de repositório do paciente sobre a `DbTx` já aberta.
  Fora deste ponto e do `anonymize` acima, continua valendo "nenhum service acessa tabela de
  outro domínio" (Convenções Transversais).

---

## 13. ChannelSettingsService (Onda 6 — D-064/D-065/D-066)

**Responsabilidade:** canais conectados do laboratório, modo de distribuição, mensagens
automáticas e horário de atendimento. Dono de `tenant_channels` (SCHEMA.md §15) e
`tenant_settings` (§16).

```typescript
interface ChannelSettingsService {
  /** manager/admin. NUNCA devolve segredo em claro. */
  get(ctx: TenantContext): Promise<ChannelSettingsResponse>;

  /** admin. Upsert de canais por `channel` + patch parcial das configurações. */
  update(ctx: TenantContext, dto: UpdateChannelSettingsRequest): Promise<ChannelSettingsResponse>;

  /** Consumido pelo WhatsAppCredentialsResolver — fecha D-024. */
  resolveCredentials(
    tenantId: string,
    channel: ConversationChannel,
  ): Promise<{ phoneNumberId: string | null; apiToken: string | null; webhookSecret: string | null } | null>;
}
```

**Regras:**
- **Segredo nunca sai pela API.** O repositório de leitura da tela projeta colunas
  explicitamente e já devolve `apiTokenMasked` (`'••••••••' + últimos 4`) e
  `webhookSecretSet: boolean`; `SELECT *` nesta tabela devolvendo a linha ao controller é bug
  de segurança, não estilo. `resolveCredentials` é o **único** método que lê os valores em
  claro, e o retorno dele não passa por controller nenhum — só pelo adapter do canal.
- Semântica de escrita de segredo: ausente preserva · `null` apaga · string grava.
  `""` → `VALIDATION_ERROR`.
- `update` faz `INSERT ... ON CONFLICT (tenant_id, channel) DO UPDATE` por canal e
  `INSERT ... ON CONFLICT (tenant_id) DO UPDATE` em `tenant_settings`. Canal fora do array
  **não** é removido: desligar é `isActive: false`.
- `get` responde os **defaults** quando não há linha em `tenant_settings`, sem gravar (D-065).
- `businessHours` é substituído inteiro, não mesclado por dia.
- `team` sai de `users` (papéis de laboratório, ativos e inativos, `name ASC`) com o recorte
  mínimo de D-066: id, nome, papel, status — sem e-mail e sem alçada. É leitura de tabela de
  outro domínio pela **projeção mais estreita possível**; qualquer campo além destes quatro
  passa a exigir `GET /users`, que é admin.
- Auditoria: `update_channel_settings`, com `"[REDACTED]"` no lugar de qualquer segredo em
  `oldValues`/`newValues`.
- `resolveCredentials` devolve `null` quando o tenant não tem o canal configurado — o resolver
  então cai nas env vars, que é o comportamento de hoje (D-024). Isso mantém dev e CI
  funcionando sem nenhuma linha em `tenant_channels`.

---

## 14. OperationService (Onda 6 — D-067)

**Responsabilidade:** o retrato "agora" da operação para `/settings/operation`. **READ-ONLY**,
como o AnalyticsService §9.

```typescript
interface OperationService {
  /** manager/admin. Um retrato, um instante, uma query por bloco. */
  getOverview(ctx: TenantContext, query: OperationOverviewQuery): Promise<OperationOverviewResponse>;
}
```

**Regras:**
- **Nenhuma tabela nova.** Fila, carga e decisões pendentes derivam de `conversations` e
  `proposals` (BUSINESS_RULES §5). Nada é digitado, nada é materializado.
- **Sem cache.** É um painel de "agora"; o TTL de 5 min do AnalyticsService mostraria uma fila
  que já não existe. Por isso também não invalida nada.
- **Todo tempo é calculado no SQL, em UTC** (D-021):
  `EXTRACT(EPOCH FROM (NOW() - COALESCE(last_message_at, created_at)))::int`. Nenhuma subtração
  de data em JavaScript — as colunas são `TIMESTAMP` sem timezone e o driver as devolveria no
  fuso da máquina.
- `generatedAt` sai do mesmo `NOW()` das contagens, formatado como UTC no SQL.
- Definições fixas (API_CONTRACTS.md §7 traz a tabela completa): `unassigned` = ativa sem
  `assigned_to`; `waiting` = ativa, atribuída e com `unread_count > 0` — o mesmo número do
  badge do inbox, deliberadamente, para não criar uma segunda definição de "esperando".
- `workload` lista **todo** usuário ativo de papel de laboratório, zerado inclusive — some da
  tabela é pior que aparecer com zero, porque esconde quem está ocioso.
- Papel: `manager`/`admin`. Atendente → `FORBIDDEN` com
  `details.requiredRoles: ["manager","admin"]`. `denyPlatformOperator()` no router, como toda
  rota de dado de laboratório.
- **Contrato de `oldestWaitSeconds` (Onda 7, pendência mecânica):** vem de
  `MAX(CONVERSATION_WAIT) AS oldest_wait_seconds` sobre a fila **inteira** (todas as
  conversas de `QUEUE_PREDICATE`), em `operation.repository.ts#queueTotals` — **não** dos itens
  paginados por `queueLimit` (esses são uma pergunta diferente: "o topo da fila", não "a maior
  espera"). Trocar esse `MAX()` por uma leitura do primeiro item de uma lista ordenada (ex.:
  `ORDER BY waiting_seconds DESC LIMIT 1`) quebra a semântica em silêncio assim que a fila
  passar do `queueLimit`: o número devolvido vira `Math.max` só dos itens **retornados**, que só
  bate com o `MAX()` real por acidente enquanto a fila couber no limite. Qualquer mudança na
  forma de calcular `oldestWaitSeconds` tem que preservar "maior espera de TODA a fila,
  independente de paginação" e atualizar este parágrafo no mesmo commit.

---

## 15. InsuranceService (Onda 7 — D-081/D-082)

**Responsabilidade:** cadastro dos convênios do laboratório. Dono da tabela `insurances`
(SCHEMA.md §18). **Não tem método de preço** — `listPrices`/`upsertPrices` (dono de
`exam_prices`, §19) e a resolução de preço por convênio vivem no `ExamCatalogService` (§5,
`resolveActiveByIds`/`list` com `insuranceId`), porque preço é dado do catálogo, não do
convênio: o mesmo repositório que já lê `exam_catalog` faz o `LEFT JOIN`/`COALESCE` contra
`exam_prices` numa query só, sem um segundo service no meio.

```typescript
// backend/src/services/insurance.service.ts
export const MAX_PAGE = 10_000;

export interface InsuranceService {
  list(ctx: TenantContext, query: ListInsurancesQuery): Promise<ListInsurancesResponse>;
  getById(ctx: TenantContext, id: string): Promise<Insurance>;
  create(ctx: TenantContext, dto: CreateInsuranceRequest): Promise<Insurance>;   // manager/admin
  update(ctx: TenantContext, id: string, dto: UpdateInsuranceRequest): Promise<Insurance>; // manager/admin
}

export function createInsuranceService(deps: { db: DbClient; audit: AuditService }): InsuranceService;
```

**Regras:**
- `name` único por tenant → `CONFLICT` (409), mesma disciplina de `code` em `/exams`
  (verificado antes do INSERT + `isUniqueViolation` na corrida).
- Não há `DELETE`: desativar é `PATCH { isActive: false }` — propostas históricas podem
  referenciar o convênio usado (mesmo padrão de `/exams`, D-004).
- **"Particular" nunca é uma linha desta tabela** (D-082) — não existe aqui, nem em
  `exam_prices`, nenhuma entrada "Particular". Ver §5 para como o fallback é resolvido.
- `list`: `MAX_PAGE = 10_000` aplicado em `clampInt(query.page, 1, 1, MAX_PAGE)` — página acima
  do teto devolve lista vazia, não erro (mesmo padrão de `/patients`, `/proposals`).
- `create`/`update` restritos a `manager`/`admin`; auditados
  (`create_insurance`/`update_insurance`, via `audit.record(ctx, { action, entityType:
  'insurance', entityId, oldValues?, newValues? })`).
- `getById`/`update` de convênio de outro tenant → `NOT_FOUND` (nunca `FORBIDDEN`).
- Busca (`?search=`) por **nome e razão social**, mesma dobra de caixa/acento do catálogo
  (`translate` no SQL — `unaccent` indisponível no PGlite).

---

## 16. Extensões para conexão WhatsApp por QR (Onda 7 — Bloco B)

> **CRMLAB-66 (D-223):** a lista de eventos do webhook é `EVOLUTION_WEBHOOK_EVENTS`
> (`lib/evolution-client.ts`), usada por `createInstance` e `setWebhook`. `syncEvolutionWebhooks`
> (`channel-settings.service.ts`), chamado no boot pelo `main.ts`, reaplica a lista em toda
> instância `qr` — instância antiga passa a receber evento novo sem script manual.
> `EvolutionClient` ganhou `setWebhook` e `sendReaction`; `sendText`/`sendMedia` aceitam `quoted`.
>
> **CRMLAB-67 (D-225..D-227):** a lista ganhou `MESSAGES_UPDATE` (ack → tique) e
> `PRESENCE_UPDATE` (presença do paciente, só WS). `EvolutionClient.sendPresence(instance, phone,
> presence, delay, apikey)` → `POST /chat/sendPresence/{instance}` (o Evolution v2 não tem
> `presenceSubscribe`; esta rota assina antes de mandar). `WhatsAppDriver.sendPresence` é
> opcional — só o driver Evolution implementa.
>
> **CRMLAB-105 (D-280):** `EvolutionClient.updateMessage(instance, phone, externalId, text, apikey)`
> → `POST /chat/updateMessage/{instance}` `{ number, key: { id, remoteJid, fromMe: true }, text }`
> e `EvolutionClient.deleteMessageForEveryone(instance, phone, externalId, apikey)` → `DELETE
> /chat/deleteMessageForEveryone/{instance}` `{ id, remoteJid, fromMe: true }` (rotas e schemas
> conferidos no dist da imagem v2.3.7). `WhatsAppDriver.editMessage`/`deleteMessage` são
> opcionais (Evolution e mock; a Cloud API não tem) e `WhatsAppService.canEditMessages(tenantId)`
> diz se o driver do tenant tem os dois. Uma tentativa, sem fila. No `MessageService`,
> `editByAuthor`/`deleteByAuthor` validam (autora, prazo, id externo, canal), chamam o gateway e
> só então gravam + audit (`edit_message`/`delete_message`, com `userId`) + WS.
> `applySenderEdit` tira o `*Nome*` do eco de resposta de participante (D-263) antes de comparar.

**Responsabilidade:** conectar o WhatsApp do próprio laboratório via QR code (Evolution API),
sem depender da API oficial da Meta. Estende `WhatsAppService` (§11) e `ChannelSettingsService`
(§13); nenhuma tabela nova além das colunas de `tenant_channels` (SCHEMA.md §15).

```typescript
/** Acréscimo a WhatsAppService (§11): fala com o gateway Evolution self-hosted. */
interface EvolutionWhatsAppDriver {
  /** Cria a instância no gateway se não existir (idempotente) e devolve o QR vigente. */
  connect(tenantId: string): Promise<WhatsAppQrResponse>;

  /** QR/estado atuais, sem criar nada. Usado pelo polling do frontend. */
  getQrStatus(tenantId: string): Promise<WhatsAppQrResponse>;

  /** Status do canal para o card (sem QR). */
  getStatus(tenantId: string): Promise<WhatsAppStatusResponse>;

  /** Logout da instância no gateway. */
  disconnect(tenantId: string): Promise<void>;

  /** Traduz MESSAGES_UPSERT/CONNECTION_UPDATE/QRCODE_UPDATED para os DTOs internos existentes
   * (InboundMessageDTO[]) e para os efeitos de estado do canal. Nunca lança — payload malformado
   * é ignorado por item, dentro de um try/catch por mensagem. */
  handleWebhook(payload: unknown): Promise<InboundMessageDTO[]>;
}

/** Acréscimo a ChannelSettingsService (§13): aceite do termo de risco do QR. */
interface ChannelSettingsServiceQrExtension {
  /**
   * Grava `accepted_terms_at`/`accepted_terms_by` + audit log `accept_whatsapp_qr_terms`.
   * Idempotente: reaceitar apenas atualiza o timestamp.
   */
  acceptWhatsAppQrTerms(ctx: TenantContext): Promise<void>;
}
```

**Regras:**
- **Escolha do driver por tenant** vem de `tenant_channels.connection_mode`
  (`cloud_api | qr`), resolvida no `WhatsAppCredentialsResolver` já existente (§11, D-024/D-032)
  — não um `if` espalhado pelo `WhatsAppService.send`. `connection_mode` ausente (linha antiga,
  ou tenant sem linha) = `cloud_api`, o comportamento de hoje.
- **Cada tenant = uma instância** no gateway, nomeada `tenant-<tenantId>`, com apikey e webhook
  próprios. A apikey da instância é gravada **cifrada** em `tenant_channels.api_token`
  (AES-256-GCM via `secret-box.ts`, `CHANNEL_SECRET_KEY` — a mesma infra da D-076, reusada; não
  uma segunda chave).
- **`connect` exige aceite prévio** (`accepted_terms_at` gravado) **ou** `acceptTerms: true` no
  corpo — a rota chama `acceptWhatsAppQrTerms` primeiro, então fala com o gateway. Sem os dois,
  `VALIDATION_ERROR`.
- `connect` é **idempotente**, mas o gateway **não** é: `POST /instance/create` com um nome já
  existente responde `403 "This name ... is already in use."` (verificado contra o v2.3.7). O
  cliente trata esse 403 como **adoção** — lê a apikey da instância em
  `GET /instance/fetchInstances?instanceName=` e reaplica o webhook via `POST /webhook/set/:instance`.
  Sem isso, só o primeiro pareamento de cada tenant funcionaria.
- **Registro do webhook:** a URL de callback é enviada no próprio `/instance/create` (e no
  `/webhook/set` do caminho de adoção), com header `x-evolution-webhook-token` e os eventos
  `MESSAGES_UPSERT` e `CONNECTION_UPDATE`. A base vem de **`EVOLUTION_WEBHOOK_BASE_URL`** — o
  endereço do CRM **visto de dentro do container do gateway** (`http://backend:3000` no compose;
  `http://host.docker.internal:3000` em dev com o backend no host). Não é derivável de
  `CORS_ORIGIN`, que é o endereço do navegador. Ausente ⇒ a instância é criada e o QR pareia,
  mas nenhuma mensagem entra.
- A apikey da instância vem em `hash`, que no v2.3.7 é uma **string** (`"hash": "38BD..."`); o
  formato `{apikey}` do v1 continua aceito por compatibilidade.
- **Salvaguarda anti-ban no envio:** o `EvolutionWhatsAppDriver` de envio (`send`, herdado de
  §11) aplica espaçamento mínimo configurável entre mensagens por tenant (default ~1.5s +
  jitter) na fila. **Não existe, e não entra**, nenhum endpoint de disparo em massa.
- **`EVOLUTION_API_URL`, `EVOLUTION_API_KEY` e `EVOLUTION_WEBHOOK_TOKEN` ausentes** → toda a
  superfície de QR (as 4 rotas de `/settings/channels/whatsapp/*` e o webhook) responde
  `CHANNEL_QR_UNAVAILABLE` (503 nas rotas autenticadas; o webhook — sempre `200 {received:
  true}` — apenas não processa e loga). Nunca crash no boot: a env var só é validada quando o
  caminho é exercitado.
- Webhook: autentica por **token estático** em tempo constante
  (`crypto.timingSafeEqual` contra `EVOLUTION_WEBHOOK_TOKEN`), não HMAC — o gateway Evolution
  não assina o corpo. Kill switch `is_active` verificado **antes** do token, mesma disciplina de
  D-074.
- `handleWebhook` reusa o caminho inteiro de `MessageService.createFromPatient` /
  `ConversationRepository.findOrCreateByPhone` para `MESSAGES_UPSERT` — nenhum caminho de
  ingestão paralelo. `fromMe: true` vai para `MessageService.createFromPhone` (D-173) pela
  mesma `findOrCreateByPhone`, sem `pushName` (é o nome do laboratório).
- **Grafia do evento:** o gateway v2.3.7 manda `messages.upsert`/`connection.update`
  (minúsculo, com PONTO), não o `MESSAGES_UPSERT` que este doc assumia. `normalizeEvolutionEvent`
  (`toUpperCase()` + `.` → `_`) aceita as duas em um único ponto. Sem isso a comparação exata
  nunca casava contra um gateway real e três coisas morriam juntas e em silêncio: mensagem
  recebida descartada, estado da conexão nunca gravado (o telefone exibido ficava no valor
  anterior) e a guarda de `instance` contra troca de slug virava código morto.
- **`inboundPhoneOf` decide o que vira atendimento** (`webhook.routes.ts`, ponto único):
  `fromMe: true` vira resposta do atendimento (D-173 — antes era ignorada), `@g.us` é ignorada
  (grupo não é paciente), `@lid` tira o telefone de `remoteJidAlt` (endereçamento por LID do
  WhatsApp — o LID não é discável nem casa com o cadastro) e, sem `remoteJidAlt`, a mensagem é
  descartada de propósito: uma conversa presa a um LID não tem resposta nem dedupe.
- **Instância AUSENTE no gateway (404 `does not exist`) não é erro de gateway:** `getWhatsAppQr`
  e `getWhatsAppStatus` devolvem `disconnected` e `disconnectWhatsApp` segue marcando o canal
  desconectado. Sem isso o `Error` cru do cliente subia até o error-handler e virava **500 com
  corpo vazio** — a tela de Canais travava sem oferecer reconexão, exatamente no estado em que
  reconectar é a única saída (container do gateway recriado, banco dele limpo, instância apagada
  pelo manager). Qualquer OUTRA falha do gateway continua `CHANNEL_QR_UNAVAILABLE` (503),
  traduzida por `callGateway`/`gatewayFailure` no service — o cliente HTTP nunca lança
  `BusinessError` (ver o cabeçalho de `evolution-client.ts`).
- **Versão da imagem fixada em v2.3.7** (D-083, `docker-compose.yml`/`.prod.yml`, domínio
  infra), com a linha 2.4.x como fallback documentado — este service não depende de versão
  específica, só do contrato HTTP do gateway (`/instance/*`, `/message/sendText/*`), que D-083
  documenta como estável entre as duas versões.
- **Teste:** driver e webhook cobertos por um **gateway fake** (servidor HTTP de teste que
  responde como o Evolution) — mesmo padrão do driver mock atual de `WhatsAppService`. O
  pareamento QR real com um número de verdade **não é testável em CI**; fica documentado como
  verificação manual.

### 16.1 Contrato assumido do gateway Evolution (implementação, Task 5)

O contrato acima descreve **o quê** (`connect`/`getQrStatus`/`getStatus`/`disconnect`); esta
seção registra **como** — os endpoints HTTP e os formatos de resposta que
`backend/src/lib/evolution-client.ts` assume, escritos aqui porque não estavam documentados em
lugar nenhum antes da rodada de correção da Task 5 (Minor 10 da revisão). Os dois primeiros
(`create`, `connect`) e o envio vêm do §4.2/4.3 do spec da Onda 7; os outros dois são **inferência
da Task 5** contra a superfície real da Evolution API v2 — confirmados corretos pela revisão
(caminho e verbo), mas os **formatos de resposta abaixo são suposição**, a verificar no
pareamento manual com um gateway real:

| Endpoint | Verbo | Uso | Formato assumido |
|---|---|---|---|
| `/instance/create` | `POST` | `createInstance` | `{ instance: { instanceName }, hash: { apikey } }` |
| `/instance/connect/{instance}` | `GET` | `getQr` | Pareando: `{ base64, pairingCode, code, count }` (sem `status`). Já conectada: `{ instance: { instanceName, state: "open" } }` (sem `base64`) |
| `/instance/connectionState/{instance}` | `GET` | `getStatus` | `{ instance: { instanceName, state } }`, `state ∈ {open, connecting, close}` |
| `/instance/logout/{instance}` | `DELETE` | `logout` | Corpo ignorado |
| `/message/sendText/{instance}` | `POST` | `sendText` | `{ key: { id } }` |

Autenticação: header `apikey` em **todas** as chamadas, com a apikey ADMINISTRATIVA
(`EVOLUTION_API_KEY`) — **exceto `sendText`**, que usa a apikey DA INSTÂNCIA
(resolvida por `WhatsAppCredentialsResolver`/`resolveCredentials`, D-024). Essa exceção é
deliberada (fix do Important 6 da revisão): as demais chamadas gerenciam instâncias
(`create`/`connectionState`/`logout`), o que exige privilégio administrativo; enviar uma
mensagem só precisa falar com a própria instância, e usar a chave administrativa ali era
privilégio maior que o necessário — e deixava a apikey cifrada em repouso (D-076) sem nenhum
consumidor.

**N1 da re-revisão (rodada 2): `WhatsAppCredentials.qrInstanceApiKey`, um campo SEM
fallback.** `sendText` não lê `credentials.apiToken` — esse campo cai para
`WHATSAPP_API_TOKEN` (a API OFICIAL da Meta, outro provedor) quando a linha de
`tenant_channels` não tem valor (`mergeCredentials`, `whatsapp.service.ts`), e
`connectWhatsAppQr` pode deixar a linha com `connection_mode='qr'` e `api_token` ainda `NULL`
na janela entre aceitar o termo e `createInstance` ter sucesso. `EvolutionWhatsAppDriver.send`
lê `credentials.qrInstanceApiKey`, um campo que `mergeCredentials` preenche SOMENTE a partir de
`stored?.apiToken` — nunca do fallback — e lança `EvolutionCredentialError` (tipado) quando é
`null`. Um segredo de um provedor não pode alcançar o host do outro por nenhum caminho,
inclusive um inconsistente; a checagem fica no DRIVER (o portão de última instância), não só
na ordem de escrita do service.

**`phoneNumber` é best-effort, não garantido (Minor 8 diferido).** `getStatus` lê
`instance.owner` e o webhook lê `data.owner ?? data.wuid` no evento `CONNECTION_UPDATE` — nenhum
dos dois é confirmado no formato real de resposta desses dois endpoints (o número pareado
plausivelmente só aparece em `/instance/fetchInstances`, um sexto endpoint não implementado: a
correção trocaria uma suposição não verificada por outra). Efeito conhecido: contra um gateway
real, `tenant_channels.phone_number` pode nunca ser preenchido no caminho QR, e a tela mostra o
canal conectado sem número. **Verificar no pareamento manual** e, se confirmado, abrir o sexto
endpoint como correção separada — não represada nesta rodada.

**Header do webhook de entrada:** `x-evolution-webhook-token` é o header documentado
(API_CONTRACTS.md, seção "Webhook do gateway Evolution" — infra configura o gateway para mandar
este), com `apikey` tolerado como alternativa (ruling do coordenador na revisão da Task 5,
Critical 2 — mesmo segredo, mesma comparação em tempo constante `safeEquals`, então aceitar os
dois não abre superfície nova).

**`instance` do payload é conferido contra `evolutionInstanceName(tenantId)` antes de qualquer
escrita, nas DUAS rotas que escrevem (fix do Important 4 da revisão, estendido na re-revisão).**
O `:tenant` da URL é um slug/uuid **público** e `EVOLUTION_WEBHOOK_TOKEN` é **único para a
instalação inteira** (mesmo formato de risco de D-073 emendada, §11) — sem esta checagem, quem
tivesse o token conseguia POSTar em qualquer slug e injetar mensagem/estado em outro
laboratório. A checagem mora em `instanceClaimMatches` (`webhook.routes.ts`), uma função
COMPARTILHADA pelas duas rotas que gravam em `tenant_channels`/`messages`/`conversations`:

- `evolutionInbound` (`POST /webhooks/evolution/:tenant`): `MESSAGES_UPSERT`/`CONNECTION_UPDATE`
  sem `instance` ou com `instance` que não bate com o tenant resolvido pela URL são recusados
  (`200` sem gravar nada, mesma disciplina de "nunca oráculo"). `QRCODE_UPDATED` não é escrito
  no banco e portanto não entra nesta checagem.
- `evolutionStatus` (`POST /webhooks/evolution/:tenant/status`): a re-revisão apontou que a
  rodada 1 tinha aplicado a checagem SÓ na rota principal — `/status` grava exatamente o mesmo
  efeito (`markWhatsAppConnected`/`Disconnected`) por um segundo caminho, inclusive no formato
  achatado sem envelope de evento, e um payload recusado em `/webhooks/evolution/:tenant` por
  `instance` errado passava batido só adicionando `/status` na URL. Agora `instance` é EXIGIDO
  também aqui, nos dois formatos que a rota aceita (achatado e `{event, data, instance}`) — a
  tolerância de formato (deviation 4 da revisão original) continua valendo só para a ausência do
  ENVELOPE `{event, data}`, nunca para a ausência do `instance`.

**`is_active` nunca é tocado por `disconnect`/`CONNECTION_UPDATE state:'close'` (fix do Critical
1 da revisão).** É o mesmo campo que o kill switch do webhook confere antes do token
(D-074) — zerá-lo ali travava o canal: a reconexão por QR criava instância nova, mas o
`CONNECTION_UPDATE state:'open'` seguinte batia no kill switch e nenhuma mensagem voltava a
entrar, sempre com `200 {received:true}`. Só `PATCH /settings/channels {isActive}` liga/desliga
o canal de propósito — um controle deliberadamente separado de "conectado agora"
(`connected_at`). O teste que prova esse elo (`tenant_channels.is_active` real → kill switch do
webhook) usa o resolver de PRODUÇÃO (`createTenantCredentialsResolver`) contra uma linha gravada
direto no banco — um teste que usa um resolver fake com `isActive` computado em memória, por
mais que exercite o `if` do kill switch, não prova que a COLUNA chega até ele.

**Auditoria de `disconnect_whatsapp` não afirma `isActive: false` (fix do N2 da re-revisão).**
Depois do fix do Critical 1, desconectar não muda `is_active` — um `new_values` que dissesse o
contrário registraria uma desativação que não aconteceu (Regra 7: um registro de auditoria
falso é pior que nenhum). O campo gravado agora é `{channel: 'whatsapp', connected: false}`.

---

## 17. QuickReplyService (Onda 8 §3)

Dono da tabela `quick_replies`. Serve `GET|POST /quick-replies` e
`PATCH|DELETE /quick-replies/:id` (API_CONTRACTS.md §9).

| Método | Assinatura | Regra |
|--------|-----------|-------|
| `list` | `(ctx) → ListQuickRepliesResponse` | Todas as macros do tenant, ordenadas por `shortcut`. Sem paginação (§9) |
| `create` | `(ctx, dto) → QuickReply` | Normaliza o `shortcut`, recusa duplicado, grava `created_by = ctx.userId`, audita |
| `update` | `(ctx, id, dto) → QuickReply` | Patch parcial; id de outro tenant → `NOT_FOUND`; audita só o que mudou |
| `remove` | `(ctx, id) → void` | `DELETE` real; audita com o conteúdo apagado em `oldValues` |

**Sem `assertCanWrite`.** É o único service de escrita da API que não tem um — e é
deliberado, não esquecimento: a permissão é `TENANT_ROLES`, a mesma lista que
`requireAuth() + denyPlatformOperator()` já deixa passar. Um `assertCanWrite` aqui não
recusaria ninguém que a rota já não tivesse recusado, e "confere de novo" que não pode
falhar é código que ninguém consegue testar.

**Atalho duplicado é `VALIDATION_ERROR`, não `CONFLICT`** — a divergência com
`InsuranceService` (§15) é intencional. Convênio duplicado é um estado do servidor que a
pessoa precisa investigar ("já existe esse convênio, veja a lista"); atalho duplicado é um
campo do formulário que ela corrige na hora, e o frontend precisa do `details.fields.shortcut`
para marcar o input certo. O erro carrega o mesmo shape das outras falhas de campo.

**A corrida entre o SELECT e o INSERT quem decide é o índice único** (mesma disciplina do
§15): o service tenta, e converte a violação `23505` no mesmo `VALIDATION_ERROR` que
devolveria pelo caminho feliz. Sem isso, duas atendentes criando `/coleta` ao mesmo tempo
receberiam um `DATABASE_ERROR` 500.

**Normalização do `shortcut`:** `trim()` + `toLowerCase()` antes de validar. Quem digita
`Coleta` no formulário quis dizer `coleta` — recusar por caixa alta seria rigor sem
propósito. O que a normalização **não** faz é remover acento ou espaço: `/horário coleta`
não vira `/horariocoleta` silenciosamente, porque adivinhar o atalho da pessoa produz uma
macro que ela não sabe chamar. Aí é `VALIDATION_ERROR`, e ela escolhe.

---

## 18. CommissionSettingsService (Onda 9 — D-113)

**Responsabilidade:** os 3 percentuais de comissão do laboratório. Dono das colunas
`commission_budget_pct`/`commission_exams_pct`/`commission_checkup_pct` em `tenant_settings`
(SCHEMA.md §16, ALTER da migração 012) — tabela cujo dono geral continua sendo
`ChannelSettingsService` (§13), mas as colunas de comissão são um assunto próprio (percentual de
remuneração, não configuração de canal), por isso um service pequeno e separado em vez de
inflar `ChannelSettingsService.update` com um terceiro assunto.

```typescript
export interface CommissionSettingsService {
  /** manager/admin. Defaults (2,00 / 1,50 / 1,50) quando não há linha em tenant_settings. */
  get(ctx: TenantContext): Promise<CommissionSettings>;

  /** admin. Patch parcial; upsert por tenant_id. */
  update(ctx: TenantContext, dto: UpdateCommissionSettingsRequest): Promise<CommissionSettings>;
}
```

**Regras:**
- Mesma disciplina de `tenant_settings` sem linha = defaults, sem gravar (D-065, reaproveitada):
  `get` nunca faz `INSERT`.
- `update` faz `INSERT ... ON CONFLICT (tenant_id) DO UPDATE`, exatamente como
  `ChannelSettingsService.update` já faz para `distribution_mode`/mensagens automáticas —
  mesma tabela, mesmo padrão de upsert, dois services.
- Audita `update_commission_settings` só quando algum valor muda de fato (diff-then-audit).

---

## 19. LisImportService (Onda 9 — D-109)

**Responsabilidade:** importar planilha do LIS, consolidar por número/requisição e manter o
histórico em `lis_imports`. Dono de `lis_imports` e `lis_budgets` (SCHEMA.md §25/§26).

```typescript
export interface LisImportService {
  /** manager/admin. Parseia, consolida, resolve atendente/convênio, upsert em chunks. */
  import(ctx: TenantContext, dto: ImportLisSpreadsheetRequest): Promise<LisImport>;

  /** admin. Apaga todas as linhas de lis_budgets do tenant; registra o purge no histórico. */
  purge(ctx: TenantContext, dto: PurgeLisBudgetsRequest): Promise<LisImport>;

  list(ctx: TenantContext, query: ListLisImportsQuery): Promise<ListLisImportsResponse>;

  /** Último import OU purge do tenant. null quando nunca houve um. */
  getLatest(ctx: TenantContext): Promise<LisImport | null>;
}
```

**Reaproveita de `backend/src/lib/lis-spreadsheet.ts`** (parser puro, sem I/O, sem tenant): lê o
`.xlsx` com `exceljs`, valida o guard `%PDF` e a presença da coluna `ORCAMENTO`, resolve os
aliases de coluna e converte o serial de data do Excel por componentes (sem fuso) —
BUSINESS_RULES.md §11 lista os aliases e o guard completos. O parser não fala com o banco; quem
chama (`import`) é este service.

**Regras:**
- **`consolidateByNumber`** (port do `consolidateOrcamentos` do FluxoLab): duas linhas com o
  mesmo `ORCAMENTO` na planilha viram uma só — a de maior `total_value` vence
  (BUSINESS_RULES.md §11). O mesmo vale entre planilhas diferentes: o `upsert ON CONFLICT
  (tenant_id, number) DO UPDATE` só sobrescreve quando o novo total é maior ou igual.
- **Resolução de atendente:** `attendant_name` cru da planilha (`USUÁRIO`/`USUARIO`) é casado
  contra `attendants.folded_name`; sem casar, a linha grava `attendant_name` mas
  `attendant_id NULL` — **não cria atendente automaticamente** (diferente de convênio, abaixo).
  Isso é deliberado: atendente sem cadastro prévio é sinal de erro de digitação na planilha, e
  criar um automaticamente esconderia o erro.
- **Resolução de convênio (D-114):** `principal_insurance_name` (coluna gerada, SCHEMA.md §26)
  é casado contra `insurances.name` dobrado; inexistente é **criado** com `type: 'outro'`,
  `source: 'lis'` (dentro da mesma transação do chunk). `PARTICULAR` e variantes
  (BUSINESS_RULES.md §11 lista as grafias) resolvem para `insurance_id: null`, sem criar linha.
- **Erro de arquivo é recusado ANTES de qualquer escrita** — nenhuma linha de `lis_imports` nasce
  para um arquivo que não é `.xlsx` válido, é PDF disfarçado ou não tem a coluna `ORCAMENTO`.
  `VALIDATION_ERROR` com `details.reason`.
- **Chunks:** upsert em lotes (não uma transação só para o arquivo inteiro) — planilha grande não
  deve travar tanto tempo a ponto de estourar o timeout do request; falha no meio de um chunk
  marca `lis_imports.status: "failed"` com `errorMessage`, sem reverter os chunks já commitados
  (import parcial é rastreável, `rowsAccepted` reflete o que de fato entrou).
- **Idempotência:** reimportar a mesma planilha não duplica `lis_budgets` (a chave é `(tenant_id,
  number)`) nem altera o resultado quando os totais são iguais — testável reimportando o mesmo
  arquivo duas vezes.
- **`purge`** apaga todas as linhas de `lis_budgets` do tenant e grava um `lis_imports(kind:
  'purge')` — histórico imutável do apagamento, exigido por `dto.confirm === 'LIMPAR'`
  (API_CONTRACTS.md §10.1). Nesta onda é incondicional; o bloqueio por conciliação
  (`lis_budgets.proposal_id`) é regra da Onda 13, fora deste escopo.
- Invalida `cache.delByPrefix('lis:<tenantId>:')` ao final de `import`/`purge` — a chave que
  `LisAnalyticsService` (§20) e `ExecutiveReportService` (§22) leem.
- **Entrada comum para planilha e API (CRMLAB-52, D-185 item 3):** o trecho depois do parser
  (consolidar → resolver atendente/convênio → upsert em chunks → conciliar) sai de `import` para
  `ingestRows(ctx, rows, source)`, onde `source` é `{ kind: 'import', fileName }` ou
  `{ kind: 'sync' }`. `import` = parser + `ingestRows`. `LisSyncService` (§24) chama `ingestRows`
  com as linhas já mapeadas da API. Não existe um segundo upsert.
- **Hook de conciliação por chunk (D-119 item 3b):** depois de cada chunk commitado, na mesma
  transação do chunk, `LisReconcileService.reconcileBudgets(tx, tenantId, numbers)` com os
  números daquele chunk. O total vai para `lis_imports.proposals_won`.
- **`purge` bloqueado com vínculo (D-119 item 8):** `CONFLICT lis_budgets_reconciled` se algum
  `lis_budgets.proposal_id` do tenant estiver preenchido. Checado antes de gravar o
  `lis_imports(kind: 'purge')`. Com as propostas de origem `bitlab` (§26), todo orçamento
  emitido depois da ativação ganha vínculo, então na prática o purge fica bloqueado a partir daí.
- **Proposta nasce do orçamento (CRMLAB-57, D-196):** no mesmo chunk, depois do upsert e antes
  da conciliação, `BitlabProposalService.createBitlabProposals(tx, tenantId, numbers)` (§26). A
  ordem importa: a proposta criada já entra na conciliação do mesmo chunk, que grava
  `lis_budgets.proposal_id` e espelha a requisição (selo). O total vai para
  `lis_imports.proposals_created`; os ids, para `announceBitlabProposals` depois do commit.
- **Extrato de pagamentos (CRMLAB-53, D-188):** `consolidateLisRows` não decide mais o pagamento;
  junta os pagamentos de todas as linhas do orçamento em `payments` (`paymentOf`, sem repetir
  chave). Por chunk, na mesma transação: `upsertBudget` (sem `paid_value`/`paid_on`) →
  `upsertPayments(tx, tenantId, importId, source, number, payments)` em `lis_budget_payments`
  (SCHEMA.md §26a; `source` = `api` para `kind: 'sync'`, `planilha` para `kind: 'import'`) →
  `recomputePaidValues(tx, tenantId, numbers)` → `createBitlabProposals` → `reconcileBudgets`. A
  proposta e a conciliação leem o recebido já recalculado (regra em BUSINESS_RULES.md §11.11).
  `purge` apaga também o extrato do tenant.
- **Planilha é plano B (D-189 item 4):** `import` lê as Regras (`readFunnelRules`, §26) antes do
  parser; com `lisSource.spreadsheetImport.enabled = false` (padrão) lança
  `SPREADSHEET_IMPORT_DISABLED` (409) e nada é gravado. `ingestRows` não tem a trava: a
  sincronização usa o mesmo caminho.

---

## 20. LisAnalyticsService (Onda 9)

**Responsabilidade:** KPIs derivados de `lis_budgets` — Resultados, Busca Ativa, filtros. **Só
leitura**, como `AnalyticsService` (§9) e `OperationService` (§14). Repositório
`lis-analytics.repository.ts` concentra o SQL (convenção do projeto: KPI é query, não
acumulado em memória — BUSINESS_RULES.md §5).

```typescript
export interface LisAnalyticsService {
  list(ctx: TenantContext, query: ListLisBudgetsQuery): Promise<ListLisBudgetsResponse>;
  getSummary(ctx: TenantContext, query: LisBudgetsSummaryQuery): Promise<LisBudgetsSummary>;
  listPending(ctx: TenantContext, query: ListPendingLisBudgetsQuery): Promise<ListPendingLisBudgetsResponse>;
  getPendingSummary(ctx: TenantContext, query: PendingLisBudgetsSummaryQuery): Promise<PendingLisBudgetsSummary>;
  getFilters(ctx: TenantContext): Promise<LisBudgetsFilters>;
  // CRMLAB-198 (D-336): faturamento por médico, sem cache; SQL em lis-doctor-revenue.repository.ts.
  // Desde a D-338 (CRMLAB-200) lê lis_requisitions, não lis_budgets.
  getByDoctor(ctx: TenantContext, query: LisDoctorRevenueQuery): Promise<LisDoctorRevenueResponse>;
}
```

**SQL em CTEs, três blocos (mesmo formato para `getSummary`, `listPending`, `getPendingSummary`
e `ExecutiveReportService`, §22 — um único texto de query reaproveitado, não reescrito por
consumidor):**
- **`issued`** — janela de **emissão**: `issued_on` dentro do período pedido. Bruto
  (`totalValue`/`averageTicket`, `SUM(total_value)`) e líquido (`netValue`/`netAverageTicket`,
  `SUM(net_value)`), com `discountValue = totalValue − netValue` (D-278; montado por
  `toIssuedTotals`, que o relatório executivo também usa).
- **`req`** — `DISTINCT ON (requisition_number) ... ORDER BY requisition_number, paid_value
  DESC`: dedupe por requisição, maior `paid_value` vence (BUSINESS_RULES.md §11) — a mesma
  requisição pode aparecer em duas linhas de `lis_budgets` (reimportação com pagamento
  atualizado), e só a de maior valor pago conta. Desde a D-188 (CRMLAB-53) o `paid_value` de cada
  linha já é a soma dos pagamentos ativos do extrato; o `DISTINCT ON` só escolhe entre orçamentos
  diferentes da mesma requisição (BUSINESS_RULES.md §11.2).
- **`paid`** — sobre `req`, janela de **pagamento**: `paid_on` dentro do período pedido e
  `paid_value > 0`.

**Regras:**
- **Reaproveita `toMoney`, `percent`, `average`, `resolvePeriod` de
  `backend/src/services/analytics.service.ts`** (mesmas assinaturas: `toMoney(value): number`,
  `percent(part, total): number` — `0` quando `total <= 0`, nunca `NaN`/`Infinity` —,
  `average(total, count): number`, `resolvePeriod(range, now): ResolvedPeriod`) — nenhuma
  segunda implementação de arredondamento monetário ou validação de período no domínio do LIS.
- `conversionQty = percent(paid.count, issued.count)`, **capado em 100** — dois orçamentos do
  mesmo período podem gerar uma única requisição paga, e sem o cap o percentual passaria de 100%
  (BUSINESS_RULES.md §11).
- `listPending`: `req` filtrado por `MAX(paid_value) = 0` (requisição emitida, nunca paga) e
  `days_open = CURRENT_DATE - issued_on`, recortado nas faixas `0-7`/`8-15`/`16-30`/`30+`. Sem
  fuso a considerar — `issued_on`/`paid_on` já são `DATE` (D-110).
- `byAttendant`/`byInsurance` (em `getSummary`): top 6 por valor, com **`MIN_ORC_RANKING = 20`**
  (BUSINESS_RULES.md §11) — abaixo desse número de orçamentos no período, o ranking não é
  devolvido (`[]`), porque um top-6 sobre 3 orçamentos não é informação, é ruído.
- **`getFilters`** lista só atendentes/convênios que aparecem em algum `lis_budgets` do tenant
  (`DISTINCT` sobre a FK, não o cadastro inteiro de `/attendants`/`/insurances`) — evita a tela
  oferecer um filtro que sempre devolve lista vazia.
- **Papéis (D-343):** `listPending`, `getPendingSummary` e `getFilters` aceitam
  attendant/manager/admin, com a carteira inteira do tenant (sem recorte por `ctx.userId`, ao
  contrário de Vendas/D-112). `list`, `getSummary` e `getByDoctor` seguem manager/admin. A checagem
  fica no service também, não só na rota.
- Cache 5 min por `(tenantId, relatório, período, filtros)`, prefixo `lis:<tenantId>:` —
  invalidado por `LisImportService.import`/`purge` (§19).

---

## 21. SalesService (Onda 9 — D-112)

**Responsabilidade:** vendas avulsas e o resumo de comissão sobre elas. Dono de `sales`
(SCHEMA.md §27).

```typescript
export interface SalesService {
  list(ctx: TenantContext, query: ListSalesQuery): Promise<ListSalesResponse>;
  create(ctx: TenantContext, dto: CreateSaleRequest): Promise<Sale>;
  remove(ctx: TenantContext, id: string): Promise<void>;
  getSummary(ctx: TenantContext, query: SalesSummaryQuery): Promise<SalesSummary>;
}
```

**Regras:**
- **Escopo por atendente, não por papel (D-112):** para `ctx.role === 'attendant'`, todo método
  resolve `attendants.id` a partir de `attendants.user_id = ctx.userId` **antes** de tocar
  `sales` — se não existir linha, `list`/`getSummary` devolvem vazio/zerado e `create` lança
  `SALE_ATTENDANT_NOT_LINKED` (403). Para `manager`/`admin`, `attendantId` vem do request/query
  e é validado contra o tenant (`NOT_FOUND` se de outro tenant ou inexistente).
- `create`: `attendantId` enviado por um `attendant` diferente do próprio é `VALIDATION_ERROR`
  — não é possível lançar venda em nome de outra pessoa por esta rota, nem o manager/admin
  "esquecendo" o campo (`attendantId` é obrigatório para eles).
- `remove`: `DELETE` real (mesma disciplina de `QuickReplyService`, §17) — venda não é
  referenciada por nenhuma outra tabela; corrigir um lançamento errado é apagar e relançar.
  Fora do recorte do atendente (venda de outro) → `NOT_FOUND`.
- **`getSummary`** agrupa por `kind` e aplica `commissionValue = toMoney(value ×
  commissionPct / 100)`, lendo os percentuais de `CommissionSettingsService.get` (§18) —
  `commission_budget_pct` nunca entra aqui (é comissão sobre orçamento conciliado, Onda 13).
  `commissionTotal` é a soma dos dois `commissionValue`, nunca um terceiro cálculo
  (BUSINESS_RULES §5/§11).

---

## 22. AttendantService (Onda 9 — D-112)

**Responsabilidade:** cadastro do atendente do LIS. Dono de `attendants` (SCHEMA.md §24).

```typescript
export interface AttendantService {
  list(ctx: TenantContext, query: ListAttendantsQuery): Promise<ListAttendantsResponse>;
  create(ctx: TenantContext, dto: CreateAttendantRequest): Promise<Attendant>;   // manager/admin
  update(ctx: TenantContext, id: string, dto: UpdateAttendantRequest): Promise<Attendant>; // manager/admin
}
```

**Regras:**
- Dedupe por `folded_name` (SCHEMA.md §24: `lower` + espaços colapsados) — `name` duplicado
  depois de dobrado é `CONFLICT` (409), mesma disciplina de `code` em `/exams` e `name` em
  `/insurances` (verificado antes do INSERT + `isUniqueViolation` na corrida).
  Acento **não** é removido — risco registrado no spec, não implementado nesta onda.
- `userId`: quando presente, precisa apontar para um `users.id` ativo do mesmo tenant com papel
  de laboratório (`attendant | manager | admin`) — `VALIDATION_ERROR` se o usuário não existir/
  estiver inativo/for `platform_operator`; `CONFLICT` se esse `userId` já estiver ligado a outro
  atendente (`UNIQUE (tenant_id, user_id)`).
- `update` com `userId: null` **desliga** o vínculo sem apagar o atendente — corrige uma ligação
  feita errado na migração do Santé (D-120) sem perder o histórico de `lis_budgets`/`sales`
  daquele atendente.
- **Sem `remove`/`DELETE`** (D-004): `lis_budgets.attendant_id` e `sales.attendant_id`
  referenciam a linha; desativação é `update(ctx, id, { isActive: false })`.
- `create`/`update` auditados (`create_attendant`/`update_attendant`).

---

## 23. ExecutiveReportService (Onda 9 — D-116)

**Responsabilidade:** o JSON único que alimenta `GET /reports/executive` e, no cliente, os dois
PDFs (Executivo e Busca Ativa) gerados com `jspdf`/`jspdf-autotable`. **Só leitura.**

```typescript
export interface ExecutiveReportService {
  getExecutiveReport(ctx: TenantContext, period: DateRange): Promise<ExecutiveReport>;
}
```

**Regras:**
- Reaproveita as MESMAS CTEs/consultas de `LisAnalyticsService.getSummary` (§20) — não uma
  segunda implementação do dedupe por requisição ou do convênio principal. A diferença para
  `/lis-budgets/summary` é a forma da resposta (`monthlySeries` de 12 meses, `brandName`/
  `logoUrl`), não a aritmética.
- `monthlySeries`: 12 meses terminando no mês de `period.endDate`, sempre 12 pontos — mês sem
  movimento entra com os dois valores em `0` (mesmo princípio de `byAgeBand`/`lossReasons`:
  série para gráfico não tem buraco).
- `brandName`/`logoUrl` vêm de `ThemeService.getCurrent` (§8) — o mesmo tema do
  `GET /themes/current` — nunca uma marca fixa (D-116, fecha o requisito de o produto servir
  qualquer tenant, não só o Laboratório Santé).
- **Não gera PDF.** `jspdf`/`jspdf-autotable` rodam no navegador (Onda 10); este service só
  devolve o JSON que os dois relatórios do cliente consomem.
- Papel: `manager`/`admin`. `denyPlatformOperator()` no router.

---

## 24. LisSyncService (CRMLAB-52 — D-185/D-186/D-187)

**Responsabilidade:** configuração e execução da sincronização dos orçamentos pela API do Bitlab.
Dono de `lis_sync_settings` (SCHEMA.md §31). Grava em `lis_budgets` **só** através de
`LisImportService.ingestRows` (§19).

```typescript
export interface LisSyncService {
  /** manager/admin. Defaults sem gravar quando não há linha. NUNCA devolve a chave. */
  getSettings(ctx: TenantContext): Promise<LisIntegrationSettings>;

  /** admin. Semântica de segredo de §13 (ausente preserva · null apaga · string grava). */
  updateSettings(ctx: TenantContext, dto: UpdateLisIntegrationRequest): Promise<LisIntegrationSettings>;

  /** manager/admin. "Sincronizar agora". CONFLICT lis_sync_running / lis_sync_not_configured. */
  runNow(ctx: TenantContext): Promise<LisSyncRunResult>;

  /** Agendador (main.ts). Lista os tenants devidos (withoutTenant, D-186) e roda um por vez. */
  runScheduledTick(): Promise<void>;
}
```

**Uma rodada** (`runForTenant(tenantId, triggeredBy: string | null)`, privado, comum a `runNow` e
ao agendador):
1. Trava em memória por tenant (`Set<string>`). Se o tenant já está rodando: `runNow` →
   `CONFLICT lis_sync_running`, e o agendador pula o tenant.
2. `withTenant`: lê `enabled`/`watermark` e `resolveApiKey` (único ponto que decifra). Grava
   `last_run_at = NOW()`.
3. Janela: `dataInicio` = `watermark` convertida para `YYYY-MM-DD HH:mm:ss` pelos componentes
   (D-187) ou, sem marca, `hoje − LIS_SYNC_INITIAL_DAYS` às 00:00:00. `dataFim` = agora, no mesmo
   formato. `tipoData: "alteracao"`.
4. Páginas: `BitlabClient.fetchBudgetsPage` com `tamanhoPagina: 500`, enquanto `temProxima` e até
   **200 páginas**. Passar do teto é falha `contract` ("mais de 100 mil orçamentos numa rodada"),
   o que protege de um `temProxima` que nunca vira `false`.
5. Todas as páginas são lidas **antes** de gravar. Se alguma falhar, nada é gravado, a marca não
   anda e a próxima rodada relê a mesma janela. O volume esperado (centenas por dia) cabe em
   memória, e o teto do item 4 limita o pior caso.
6. `received > 0`: mapeia (BUSINESS_RULES.md §11.10) e chama `LisImportService.ingestRows(ctx,
   rows, { kind: 'sync' })`, com `ctx.userId = triggeredBy`. Depois grava `watermark` = maior
   `marcaDagua` não nula das páginas, `last_success_at = NOW()` e `last_error = NULL`.
   `received = 0` só grava `last_success_at`/`last_error = NULL`.
7. Falha: `last_error` = mensagem pronta para a tela. `auth` também grava `enabled = false`
   (D-185 item 6). Log `lis_sync.failed` com `{ tenantId, kind }` e **sem** o corpo cru, porque o
   corpo pode trazer dado de paciente.
8. Libera a trava num `finally`.

**Regras:**
- **Intervalo padrão de 30 s** (`LIS_SYNC_INTERVAL_MS=30000`, D-249; era 2 min na D-199). O tique
  é ignorado inteiro enquanto o anterior ainda roda (`tickInProgress`), além da trava por tenant.
  `lis_sync.completed` sai em `info` só quando a rodada recebeu orçamentos; rodada vazia é `debug`.
- **Janela sobreposta (CRMLAB-133, D-304):** com marca, a janela incremental começa **3 h antes**
  dela (`WINDOW_OVERLAP_MS`), porque `DATA_ORÇAMENTO` é o início do orçamento e o salvo depois de
  um mais novo chega com data anterior à marca. Cada linha da API traz `changedAt` (maior entre
  emissão, pagamento e estorno):
  - `changedAt` **na marca ou depois** (ou ausente): **marca que não andou = nada novo (D-249)** —
    a linha repetida da própria marca é descartada; linha gravada no mesmo segundo da marca volta
    quando a marca andar (D-253);
  - `changedAt` **antes** da marca: entra só se o orçamento não existe em `lis_budgets` ou se o
    pagamento (`payment_key`) falta no extrato ou mudou de situação, ou ainda se a linha é da API e
    a requisição (`requisition_number`) ou o médico solicitante (os quatro campos) é diferente do
    gravado (D-335: a API não manda a data da requisição, então o `changedAt` não anda quando ela
    nasce) (`LisSyncSettingsRepository.knownBudgets`). Log `lis_sync.late_rows` quando entra alguma;
  - nada a gravar = sem `lis_imports`, `received: 0`.
- `runScheduledTick` roda os tenants **em série**, não em paralelo: é um por laboratório, e
  série não compete com as requisições da tela pelo pool.
- O tique nunca lança: cada tenant tem o próprio `try/catch`. Um laboratório com erro não impede
  o próximo.
- A chave nunca é logada, nunca vai para `last_error` e nunca aparece numa mensagem de erro
  (inclusive `error.cause`).
- Auditoria: `update_lis_integration` (com `"[REDACTED]"`) e `run_lis_sync` (só no `runNow`).
- **Tique sempre incremental (CRMLAB-80, D-253 — substitui a releitura diária da D-189):**
  `runForTenant(tenantId, triggeredBy, mode)` com `mode` `incremental` | `full` | `auto` (só o
  agendador passa `auto`). O estorno volta na janela incremental (BUSINESS_RULES.md §11.10), então:
  - `auto` é **sempre** `incremental`. Não há releitura de 90 dias;
  - `incremental` sem marca d'água (primeira carga): `dataInicio` = hoje − `LIS_SYNC_INITIAL_DAYS`
    (90) às 00:00:00. Com marca: 3 h antes da marca (D-304);
  - **rede de segurança diária (D-304):** o primeiro tique `auto` a partir das 03:00 de Brasília
    (`CATCH_UP_HOUR`) começa em ontem 00:00, com o mesmo filtro "só o que falta", e grava a data em
    `last_full_scan_on`. A primeira carga vale como a rede do dia;
  - `full` (ignora a marca, janela de `initialDays`) continua no service, mas nada o dispara hoje;
  - o estorno atualiza a situação pelo `ID_PAGAMENTO` (§19) no mesmo `ingestRows`;
  - a marca **nunca recua**: `finishRun` guarda a maior entre a gravada e a recebida;
  - `lis_sync_settings.last_full_scan_on` guarda a data da rede diária (D-304; a D-253 tinha tirado o uso);
  - **"Sincronizar agora" é sempre `incremental`**.

### 24.1 Contrato assumido da API de Orçamentos do Bitlab (`backend/src/lib/bitlab-client.ts`)

Fonte: manual "API de Orçamentos v1 — Manual de Integração" enviado pelo Bitlab em 25/09/2026. A
chave de produção foi exercitada pela primeira vez em 25/09/2026, depois de o Bitlab corrigir o
`403` da manhã: consulta só de leitura, 3 orçamentos, a partir da VPS. Tudo abaixo bateu, com as
emendas marcadas "(conferido 25/09)". Desde então as chaves só são aceitas **a partir do IP da VPS** (2.25.227.155)
e **só por HTTPS**: teste da máquina de desenvolvimento não alcança a API. Os formatos abaixo são
os do manual, com a correção de datas de 25/09 (D-187). Os primeiros testes com a chave válida devem conferir cada linha desta tabela e
emendar aqui o que divergir, como foi feito com a sandbox em 18/09.

| Item | Valor |
|---|---|
| Endpoint | `POST {BITLAB_API_BASE_URL}/orcamentos/consulta`. Base padrão `https://api.bitlab.net.br/v1` (prod); na hml, `https://api.bitlab.net.br/homologacao`, com base de testes de dados fictícios (D-337, desde 26/11/2026). Até o CRMLAB-201 era `https://integracoes.bitlab.net.br/webhook` + `/v1/bitlab/orcamentos`, com o mesmo retorno |
| Limite | **60 chamadas por minuto por chave** (API nova, observado em 26/11/2026). Acima disso → `429` `{ success: false, error: "Rate Limit excedido ..." }` (envelope em inglês) |
| Auth | header `x-api-key`. Chave errada ou ausente → `403` com corpo texto `Authorization data is wrong!` (n8n, observado em 25/09) |
| Corpo | `{ dataInicio, dataFim, tipoData: "alteracao", pagina, tamanhoPagina }`. Datas `YYYY-MM-DD` ou `YYYY-MM-DD HH:mm:ss` |
| Sucesso | `200` `{ sucesso: true, apiVersao: "v1", status: "LISTA" \| "SEM_RESULTADOS", avisos: string[], filtro, paginacao: { pagina, tamanhoPagina, totalRegistros, totalPaginas, temProxima }, marcaDagua: string \| null, total, orcamentos: [] }` |
| Erro de parâmetro | `400` `{ sucesso: false, status: "PARAMETROS_INVALIDOS" \| "PERIODO_INVALIDO", erro: { codigo, mensagem } }` |
| Headers | `X-API-Version: 1.0.0`, `X-API-Deprecation: false` |
| Datas na resposta | `DATA_ORÇAMENTO`/`Data_Pagamento` em `dd/mm/yyyy hh:mm:ss`, hora de Brasília, sem `Z` (correção do Bitlab em 25/09/2026). `marcaDagua` em `YYYY-MM-DD HH:mm:ss` (conferido 25/09). O ISO com `Z` de antes também é aceito (D-187) |
| Envelope | objeto, não array; `X-API-Version: 1.0.0` e `X-API-Deprecation: false` presentes (conferido 25/09) |
| Campos | `NM_PACIENTE`, `ID_CPF` e `DT_NASCIMENTO` podem vir `null`. `REQUISICAO` no formato `posto-número` (`01-209164`), igual ao da planilha, então a dedupe por requisição (§11.2) vale entre as fontes. `CONTA_NULO` veio `1` junto com `REQUISICAO` preenchido (conferido 25/09) |

**Orçamento:** `ORCAMENTO` (number), `DATA_ORÇAMENTO` (data/hora, ver "Datas na resposta"), `NM_PACIENTE`, `DT_NASCIMENTO`,
`ID_CPF`, `CONVENIO1..3` (string \| null), `VL_TOTAL1..3` (number \| null), `MEDIA_CONVENIO`,
`QTD_EXAMES`, `USUÁRIO`, `REQUISICAO` (string \| null, `posto-requisição`), `CONVENIO_REQUISICAO`,
`VALOR_REQUISICAO`, `Valor_Pago`, `Data_Pagamento` (data/hora \| null), `CONTA_NULO` (0 \| 1).

**Pagamento (aditivos na v1, conferido 28/09/2026, CRMLAB-53):** a resposta traz **uma linha por
pagamento**. `ID_PAGAMENTO` (number, único), `SITUACAO_PAGAMENTO` (`ATIVO` \| `ESTORNADO`),
`DATA_ESTORNO` (data/hora \| null), `FORMA_PAGAMENTO` (`Dinheiro`, `Cartão Crédito`, `Cartão
Débito`, `PIX`, `Boleto`…), `BANDEIRA_CARTAO` (string \| null). Linha de orçamento sem pagamento
vem com todos eles `null`. A linha estornada **continua saindo**, com `ESTORNADO`; o filtro
`alteracao` **não** considera `DATA_ESTORNO` (5 casos testados em 28/09). Todos opcionais no
schema: a falta deles não quebra a rodada, e a linha cai na chave da planilha (D-188 item 2).

**Desconto e líquido (aditivos na v1, desde 23/10/2026, CRMLAB-114, D-278):** por convênio
n=1,2,3, `PER_DESCONTO{n}` (percentual), `VL_DESCONTO{n}` (R$), `VL_ACRESCIMO{n}` (R$) e
`VL_APAGAR{n}` (líquido = `VL_TOTAL{n}` − `VL_DESCONTO{n}` + `VL_ACRESCIMO{n}`). Chegam como
número (conferido em prod em 23/10); convênio 2/3 inexistente vem `null`. Todos opcionais no
schema (helper `money`): API antiga sem eles → `null`, e o líquido cai no bruto. **A verdade é
`VL_DESCONTO`/`VL_APAGAR`; o percentual é só informativo** (orç. 71197 de prod veio com
`PER_DESCONTO1 = 0` e `VL_DESCONTO1 = 10,62`). `toLisRow` os leva para `discountPercent{n}`/
`discountValue{n}`/`surchargeValue{n}`/`payableValue{n}` de `LisSpreadsheetRow`, e o upsert grava
nas colunas da migração 057 (SCHEMA.md §26). Orçamento antigo ganha os campos quando a sync o
reenvia — incremental (quando ele muda) ou rodada completa (`mode: 'full'`).

**Médico solicitante (aditivos na v1, desde 24/11/2026, CRMLAB-198, D-335):**
`MEDICO_SOLICITANTE` (nome), `CONSELHO_MEDICO` (sigla: `CRM`, `CRO`…), `CRM_MEDICO` (número no
conselho) e `UF_CRM_MEDICO`. Todos são `string | null` e opcionais no schema (helper `text`). No
Bitlab o médico é da **requisição**: até o orçamento virar requisição os quatro vêm `null`, e cada
requisição tem um único médico. Criar ou alterar a requisição conta no `tipoData: "alteracao"`, mas
a data da requisição **não** vem na resposta. Por isso o `changedAt` da linha não a reflete, e a
janela sobreposta compara a requisição e o médico com o gravado (§24, D-335 item 4). Requisição e
médico da API gravam mesmo quando o total da linha é menor que o gravado (D-340), senão a
comparação nunca convergia e a linha voltava em toda rodada. `toLisRow`
normaliza os campos e os leva para `requestingDoctorName`/`requestingDoctorCouncil`/
`requestingDoctorCrm`/`requestingDoctorUf` de `LisSpreadsheetRow`:
- nome com `trim`;
- conselho em maiúscula;
- número só com dígitos (`normalizeCrm`), com no máximo 20;
- UF válida (`isBrazilUf`).

Valor que não passa vira `null`. O upsert grava nas colunas da migração 075 (SCHEMA.md §53).

**Tolerância na borda** (lições da sandbox de 18/09, `Avaliacao_APIs_Bitlab_2026-09-18.md`):
- Envelope validado com zod. Os campos que usamos são obrigatórios no schema, os desconhecidos
  são descartados. Falhou o schema → `contract`.
- Tetos de array conferidos antes de iterar (CRMLAB-115, D-281): `orcamentos` ≤ 5000 (10× o
  `PAGE_SIZE` de 500 que a sync pede) e `avisos` ≤ 100. Acima disso → `contract`, sem percorrer
  os itens.
- Número que chegar como string numérica (`"250.00"`) é aceito. Na sandbox, `cdRequisicao` e
  `CD_SMS` vieram como string, ao contrário do PDF.
- Envelope dentro de array (`[{...}]`) é desembrulhado. O Bitlab disse ter corrigido isso em
  25/09, mas custa uma linha.
- `sucesso: false` com `200` é tratado como erro, pelo `status`. O código HTTP sozinho não basta.
- `avisos[]` não vazio ou `X-API-Deprecation: true` → log `warn` `lis_sync.bitlab_deprecation`
  (uma vez por rodada).
- `429` (limite de 60/min da API nova) → `unavailable`: nada é gravado, a sync não desliga e tenta de novo na próxima rodada (D-337).
- Timeout de 15 s por chamada (`fetch-timeout.ts`, CRMLAB-30).
- Datas e `marcaDagua` passam por `parseBitlabDateTime` (D-187) e saem na forma canônica
  `YYYY-MM-DD HH:mm:ss`, pelos componentes. A marca é gravada assim, comparada como texto entre as
  páginas e reenviada assim como `dataInicio` da próxima carga (o formato do pedido no manual).
  `marcaDagua` que não é data → `contract`. O Bitlab compara `>=` (conferido 25/09): o último
  orçamento é relido a cada rodada, o que é inofensivo porque o upsert é idempotente.

---

### 24.2 LisRequisitionSyncService — requisições do Bitlab (CRMLAB-200 — D-338)

**Responsabilidade:** trazer **todas** as requisições do Bitlab para `lis_requisitions` (SCHEMA
§54), a fonte do faturamento por médico. Usa a chave e o `enabled` de `lis_sync_settings` e grava o
próprio estado nas colunas `requisitions_*` da mesma linha. Não passa por `LisImportService`
nem por `lis_imports`: não há proposta para conciliar.

```typescript
export interface LisRequisitionSyncService {
  /** Situação para o GET da tela (`LisIntegrationSettings.requisitions`). */
  getStatus(tenantId: string): Promise<LisRequisitionsSyncStatus>;
  /** manager/admin. Dispara em segundo plano e devolve na hora. CONFLICT
   *  lis_requisitions_sync_running / lis_sync_not_configured. Audit run_lis_requisitions_sync. */
  startNow(ctx: TenantContext): Promise<void>;
  /** Agendador (main.ts, a cada 60 s). Roda os tenants ligados quando passou de um horário
   *  de LIS_REQUISITIONS_SYNC_TIMES sem rodada desde então. Nunca lança. */
  runScheduledTick(): Promise<void>;
  /** A rodada de um tenant (carga inicial ou incremental). Exposta para teste e para o startNow. */
  runForTenant(tenantId: string): Promise<void>;
}
```

**Cliente** (`lib/bitlab-requisitions-client.ts`): `POST {BITLAB_API_BASE_URL}/requisicoes/consulta`
com `x-api-key`, corpo `{ dataInicio, dataFim, tipoData, tamanhoPagina: 20, cursor }` e tempo limite de 60 s por
chamada. Página de 20 e não o máximo de 1.000: em produção o Bitlab leva perto de 1 s por
requisição e devolve `500 ERRO_INTERNO` quando a página passa de uns 30 s (medido em 29/11/2026,
D-338 item 6). Envelope validado com zod:
- sucesso: `success: true`, `status`, `paginacao.temProxima`, `paginacao.proximoCursor`,
  `marcaDagua`, `requisicoes[]` e `requisicoesExcluidas[]`;
- erro: `success: false`, `status`, `error`.

A conversão de status HTTP é a mesma do cliente de orçamentos (§24.1): `401`/`403` → `auth`; `429`
e `5xx` → `unavailable`; envelope de erro → `rejected`; fora do schema → `contract`. As datas usam
`parseBitlabDateTime` (D-187). O corpo cru nunca vai para log.

**Uma rodada** (`runForTenant`):
1. Trava em memória por tenant (separada da dos orçamentos). Lê a chave (`startRequisitionsRun`,
   que decifra e grava `requisitions_last_run_at`). Sem chave ou desligado: não roda.
2. **Carga inicial** (sem `requisitions_watermark`): grava `requisitions_load_started_at` = agora
   (Brasília) na primeira vez. Depois, para cada dia de `requisitions_load_next_day` (ou
   `LIS_REQUISITIONS_SINCE`) até hoje: lê o dia inteiro com `tipoData: "emissao"`, seguindo o
   `cursor` enquanto `temProxima`. Grava as requisições e apaga as excluídas numa transação, e
   avança `requisitions_load_next_day`. No fim: `requisitions_watermark` =
   `requisitions_load_started_at`, `requisitions_load_next_day = NULL`.
3. **Incremental:** janelas de no máximo 1 dia, de `requisitions_watermark` até agora, com
   `tipoData: "alteracao"` e o `requisitions_cursor` guardado. Cada janela é lida inteira (todas as
   páginas) e gravada numa transação. Depois:
   - janela que não chegou em "agora" → marca = fim da janela;
   - janela que chegou → marca = `marcaDagua` devolvida, ou a mesma se veio `null`;
   - cursor = último `proximoCursor` não vazio.

   No máximo 400 janelas e 200 páginas por janela.
4. **Ritmo:** pelo menos `REQUISITIONS_CALL_GAP_MS` (1,5 s) entre chamadas. Um `429` espera 60 s
   e tenta de novo a mesma chamada, até 3 vezes; depois disso a rodada falha `unavailable`.
5. **Fim:** sucesso grava `requisitions_last_success_at = NOW()` e limpa
   `requisitions_last_error`. Falha grava a mensagem pronta em `requisitions_last_error` e **não
   desliga** nada, nem em `auth`. O que já foi gravado (dias da carga, janelas) fica: a próxima
   rodada continua dali.
6. Log: `lis_requisitions_sync.completed` (`info`, com `received`, `deleted` e `mode`) e
   `lis_requisitions_sync.failed` (`warn`, com `kind`). Nada de corpo cru.

**Gravação** (`LisRequisitionRepository.applyPage`, num `withTenant`):
- convênio e atendente resolvidos pelo nome (`resolveInsuranceIdByName`,
  `findAttendantIdByFoldedName`, os mesmos do import);
- upsert por `(tenant_id, number)` sobrescrevendo tudo;
- `DELETE` dos pagamentos da requisição e `INSERT` dos atuais;
- `DELETE` das excluídas.

**Agendador:** `main.ts` cria o tique só se `LIS_SYNC_INTERVAL_MS > 0` (desligado na hml) e
`LIS_REQUISITIONS_SYNC_TIMES` não é vazio. A cada 60 s, para cada tenant ligado: se o horário de
Brasília já passou de um dos horários de hoje e `requisitions_last_run_at` é anterior a ele, roda.
Tenants em série. Um tique por vez.

## 25. LisReconcileService (CRMLAB-52 — D-119)

**Responsabilidade:** casar `lis_budgets` com `proposals` pelo número do orçamento e aplicar as
regras de D-119. Sem rota própria: é chamado por `ProposalService.setLisReference` (§4) e pelo
hook por chunk de `LisImportService.ingestRows` (§19), sempre **dentro da transação de quem
chama**.

```typescript
// backend/src/services/lis-reconcile.service.ts — funções, sem estado
/** Os orçamentos de `numbers` que têm proposta vinculada. Devolve as transições de sistema feitas. */
reconcileBudgets(tx: DbTx, tenantId: string, numbers: readonly string[]): Promise<SystemTransition[]>;
/** Uma proposta, contra o orçamento do número dela (se já existir). */
reconcileProposal(tx: DbTx, tenantId: string, proposalId: string): Promise<SystemTransition[]>;
/** Depois do commit: = `announceSystemTransitions` (§4) — WS por transição + cache de analytics. */
announceLisWins(deps: { wsHub; cache }, tenantId: string, transitions: readonly SystemTransition[]): Promise<void>;
```

**Regras** (D-119, régua da D-252):
- Junção: `proposals.lis_budget_number = lis_budgets.number`, mesmo `tenant_id`. Grava
  `lis_budgets.proposal_id` e espelha em `proposals` os campos `lis_requisition_number`,
  `lis_paid_value` e `lis_paid_on`, **só quando algum mudou** (`IS DISTINCT FROM`).
- **Régua de fatos (D-252, qualquer origem):** proposta não terminal → lê as Regras (uma vez por
  chamada) e usa `applySystemTransition`: `paid_on` preenchido (qualquer valor; derivado do
  extrato por `recomputePaidValues` antes da conciliação, D-188) em qualquer estágio aberto →
  `ganho` (`source: "lis_payment"`, grava `lis_reconciled_at`), se `paymentToWon` ligada; senão,
  requisição em `orcamento_enviado`/`follow_up` → `negociacao` (`source: "lis_requisition"`), se
  `requisitionToNegotiation` ligada. Em `novo_contato` a requisição continua só espelhada (selo
  "Pré-cadastro feito", D-197). `proposalsWon` conta só as que foram a `ganho`.
- Proposta `perdido` com requisição **ou** data de pagamento nova → audit
  `lis_reconcile_conflict` (`entityType: "proposal"`, `newValues: { lisBudgetNumber,
  lisRequisitionNumber, lisPaidOn }`), uma vez por fato: não repete se o espelho já era o mesmo.
- As transições são acumuladas (`SystemTransition[]`) e anunciadas por quem
  chama com `announceLisWins` **depois do commit**, para não anunciar um `ganho` que um rollback
  desfaria. O audit `update_proposal_status`/`lis_reconcile_conflict` entra **na** transação
  (`auditRepo.insert`), porque `db.withTenant` não aninha e ele tem que sumir junto num rollback.
- **Valor do Bitlab (D-195 item 2):** proposta `bitlab` não terminal tem `total_price` e
  `insurance_id` regravados a partir de `lis_budgets.net_value`/`insurance_id` quando mudaram
  (o LÍQUIDO desde a D-278 item 3 — sem os campos de desconto, igual ao bruto). Cada
  regravação gera audit `lis_reconcile_value` (`userId NULL`, `oldValues: { totalPrice,
  insuranceId }`, `newValues: { totalPrice, insuranceId, lisBudgetNumber }`), na mesma transação.

---

## 26. BitlabProposalService (CRMLAB-57 — D-195/D-196)

**Responsabilidade:** criar a proposta de origem `bitlab` a partir do orçamento do LIS. Sem
rota e sem estado, como §25: roda **dentro** da transação do chunk de
`LisImportService.ingestRows` (§19).

```typescript
// backend/src/services/bitlab-origin-gate.ts
/** A regra "Nascer do orçamento do Bitlab" (CRMLAB-56). Hoje devolve true. */
isBitlabOriginEnabled(tx: DbTx, tenantId: string): Promise<boolean>;

// backend/src/services/bitlab-proposal.service.ts — funções
/** Cria as propostas dos orçamentos de `numbers` sem proposta. Devolve os ids criados. */
createBitlabProposals(tx: DbTx, tenantId: string, numbers: readonly string[]): Promise<string[]>;
/** Depois do commit: WS `proposal.created` por id + invalidação do cache de analytics. */
announceBitlabProposals(deps: { wsHub; cache }, tenantId: string, proposalIds: readonly string[]): Promise<void>;
```

**Regras** (D-196):
1. `isBitlabOriginEnabled` falso → nada.
2. Marca do tenant: `tenant_settings.bitlab_proposals_since` (dia de Brasília), gravada com
   `COALESCE` na primeira chamada com a regra ligada.
3. Candidatos: orçamentos de `numbers` com `issued_on >= marca` e **sem** proposta com o mesmo
   `lis_budget_number`. Sem `issued_on` → não nasce.
4. Para cada um: `proposal_number` pelo `pg_advisory_xact_lock` de sempre; `INSERT ... ON
   CONFLICT (tenant_id, lis_budget_number) WHERE lis_budget_number IS NOT NULL DO NOTHING`;
   `origin: 'bitlab'`, `status: 'novo_contato'`, sem conversa, `created_by` = login do atendente
   do Bitlab (`attendants.user_id`, usuário ativo) ou `NULL`, `total_price` = `net_value` (líquido, D-278),
   `insurance_id` do orçamento, `discount_percent: 0`, `approval_status: 'none'`.
5. Histórico `novo_contato` com `changed_by NULL`; audit `create_proposal` com `userId: null` e
   `newValues: { origin: "bitlab", lisBudgetNumber, totalPrice, status }`.

---

## 26. FunnelRulesService (CRMLAB-56 — D-190..D-194)

**Responsabilidade:** as regras do funil do laboratório (`funnel_rules`, SCHEMA.md §32). Rotas
`GET|PATCH /settings/funnel-rules` (API_CONTRACTS.md §6c).

```typescript
// backend/src/services/funnel-rules.service.ts
/** PONTO ÚNICO DE LEITURA — dentro da transação de quem chama. Sempre o objeto completo. */
export function readFunnelRules(tx: DbTx, tenantId: string): Promise<FunnelRules>;
export const funnelRules = { get: readFunnelRules };

export interface FunnelRulesService {
  /** Todo perfil de laboratório. Padrões quando não há linha. */
  get(ctx: TenantContext): Promise<FunnelRules>;
  /** manager/admin. Patch parcial em qualquer nível; upsert por tenant_id. */
  update(ctx: TenantContext, dto: UpdateFunnelRulesRequest): Promise<FunnelRules>;
}
```

**Regras:**
- `get` nunca grava (D-065). A leitura mescla o JSON gravado sobre `DEFAULT_FUNNEL_RULES`, chave
  por chave, conferindo o tipo (D-190 item 1).
- `update` valida contra o shape dos padrões (campo desconhecido, tipo, faixa, `roles`, variáveis
  do modelo, ao menos uma origem), grava o objeto inteiro com `INSERT ... ON CONFLICT (tenant_id)
  DO UPDATE` e audita `update_funnel_rules` só quando algo mudou (diff-then-audit, como §18).
- Quem consome: `ProposalService.create` (`origin.manualInCrm`, D-193) e
  `ProposalService.updateStatus` (`manualMoves` via `checkTransition`, D-192), lendo com
  `readFunnelRules` na mesma transação. Os cards CRMLAB-57..60 leem pelo mesmo ponto.
- **Seção `responseAlert` (CRMLAB-84, D-254):** `{ enabled, minutes }`, padrão
  `{ enabled: false, minutes: 15 }`. `minutes` inteiro de `RESPONSE_ALERT_MINUTES_MIN` (1) a
  `RESPONSE_ALERT_MINUTES_MAX` (1440); fora disso, `VALIDATION_ERROR` em
  `responseAlert.minutes`. O backend só guarda: quem calcula é a lista de conversas, no navegador
  (`responseAlertMinutes`, `shared/types/response-alert.types.ts`).
- **Seção `lisSource` (CRMLAB-53, D-189 item 4):** `lisSource.spreadsheetImport.enabled`, padrão
  `false` (emenda à D-191: a API é a carga principal). Folha booleana comum, sem validação
  própria. Quem consome: `LisImportService.import` (§19), que recusa com
  `SPREADSHEET_IMPORT_DISABLED`.

---

## 27. FunnelTimerService — motor de tempo do funil (CRMLAB-59 — D-205..D-209)

**Responsabilidade:** mover sozinhos os cartões parados pelos prazos das Regras
(`automation.sentToFollowUp`, `negotiationToFollowUp`, `followUpToLost`) e alertar o "Novo
orçamento" parado (`staleNewBudgetAlert`). Sem rota: é o agendador do `main.ts`.

```typescript
// backend/src/services/funnel-timer.service.ts
export const FUNNEL_TIMER_BATCH = 200; // por regra, por laboratório, por tique

export interface FunnelTimerService {
  /** Um tique: percorre os laboratórios. Nunca lança; ignora se o anterior ainda roda. */
  runTick(): Promise<FunnelTimerTickResult>;
  /** Um laboratório (o tique chama; os testes também). */
  runForTenant(tenantId: string): Promise<FunnelTimerTenantResult>;
}
export function createFunnelTimerService(deps: {
  db: DbClient; wsHub: WsHub; cache: CacheService;
  reengagement?: ReengagementService; // CRMLAB-62: roda no fim de cada laboratório (§28)
  now?: () => Date;
}): FunnelTimerService;

/** A transição de sistema do motor, na transação de quem chama (D-208, D-210). `null` = nada mudou. */
export function applyTimerTransition(tx: DbTx, input: {
  tenantId: string; proposalId: string; step: TimerStep; automation: StageAutomation;
  enteredHistoryId: string; now: Date;
}): Promise<SystemTransition | null>;

/** Só para teste. */
export function resetFunnelTimerLocksForTest(): void;
```

`TimerStep`, `StageAutomation`, `TIMER_STEPS`, `timerDeadline`, `isDelayElapsed`,
`isStaleNewBudget` e `describeStageAutomation` estão em `shared/types/funnel-timer.types.ts`.

**Tique** (D-205):
1. `tickInProgress` no módulo: tique sobreposto é ignorado.
2. `withoutTenant()` → só os `tenant_id` de tenants ativos com proposta aberta **ou com o
   reingajamento ligado** em `funnel_rules` (exceção de RLS declarada em SCHEMA.md; CRMLAB-62).
3. Por laboratório, em série: `readFunnelRules` (`withTenant`); para cada regra de prazo
   **ligada** e cujo passo está na matriz vigente (`buildAllowedTransitions`, D-206 item 3),
   seleciona até `FUNNEL_TIMER_BATCH` cartões do estágio de origem cuja entrada no estágio (última
   linha do histórico com o estágio atual) é anterior a `agora − dias × 24 h`, sem os fatos que a
   regra exclui (D-206 item 1), do mais antigo para o mais novo; confere o prazo exato
   (`isDelayElapsed`, corridos ou úteis) e aplica `applyTimerTransition` em **uma transação por
   cartão**. Depois de cada commit: `announceSystemTransitions` (WS `proposal.status_changed` +
   invalidação do cache de analytics).
4. Alerta (D-207): cartões em `novo_contato` sem pagamento, com a linha de entrada sem
   `stale_alerted_at` e entrada há N **minutos** ou mais (D-267). Numa transação por cartão, grava
   `stale_alerted_at` (condicionado a ainda estar nulo e o cartão ainda em `novo_contato`) e resolve
   os destinatários (responsável ativo; senão gestores e admins ativos). Depois do commit:
   `emitToUser` `proposal.stale_alert` (`{ proposalId, minutes, hours }`) para cada um.
4b. Lembrete de proposta parada (CRMLAB-102, D-272, §34): `runReminders(tenantId, rules, agora)` —
   cria os automáticos (regra ligada) e avisa os vencidos (sempre). Uma transação por lembrete.
5. Reingajamento (§28), se injetado: `reengagement.runForTenant(tenantId, agora)`. Falha dele →
   `warn` `reengagement.tenant_failed`, sem desfazer o que o funil fez.
6. Erro num laboratório → `warn` `funnel_timer.tenant_failed`, segue para o próximo. Log `info`
   `funnel_timer.completed` com `{ tenantId, moved, alerted, reengaged }` quando houve algo;
   `debug` `funnel_timer.tick_empty` quando nada aconteceu.

**`applyTimerTransition`** (D-208, D-210): chama `applySystemTransition` com `from: step.from`,
`source: "rule"`, `reasonLost: "silencio"`, `automation`, `at: now`, `auditExtra` com a regra e um
`guard` que confere, sob o `FOR UPDATE` dela, os fatos e a linha de entrada. Recusa (`null`) se o estágio não é
mais o de origem, se a última linha do histórico para o estágio não é mais `enteredHistoryId` ou se
um fato apareceu. `UPDATE` do estágio (`perdido`: `reason_lost = 'silencio'`, `closed_at`),
histórico com `changed_by NULL` e `automation`, mensagem de sistema se houver conversa, audit
`update_proposal_status` com `userId: null` e `newValues.source: "rule"`.

---

## 28. ReengagementService — reingajamento da conversa (CRMLAB-62 — D-211..D-214)

**Responsabilidade:** mandar sozinho a mensagem de reingajamento quando a atendente falou por
último e o paciente parou de responder. Sem rota: roda **dentro do tique do motor de tempo** (§27).

```typescript
// backend/src/services/reengagement.service.ts
export const REENGAGEMENT_BATCH = 200; // silêncios por laboratório, por tique

export interface ReengagementService {
  runForTenant(tenantId: string, at: Date): Promise<{ sent: number; discarded: number; failed: number }>;
}
export function createReengagementService(deps: {
  db: DbClient;
  sender: AutomatedSender; // createAutomated(tenantId, conversationId, content, automation) — D-264
}): ReengagementService;
```

`planReengagement`, `nextOpening`, `nationalHolidays`, `isHoliday`, `localDateOf`,
`REENGAGEMENT_STALE_GRACE_MS` e `REENGAGEMENT_LOOKBACK_DAYS` estão em
`shared/types/reengagement.types.ts` (funções puras).

**Por laboratório** (D-211/D-212):
1. `readFunnelRules`: 1º desligado → nada. Canal WhatsApp que não está ativo **em `qr`** → nada
   (D-214). Lê o horário de funcionamento (`readBusinessHours`, de `tenant_settings`).
2. `selectSilences`: conversas `active` de WhatsApp cuja âncora (última `agent` com
   `automation` nulo) é posterior a `agora − (horas do 1º + do 2º) − 8 dias`, sem mensagem do
   paciente depois dela e sem o 2º decidido. Até `REENGAGEMENT_BATCH`, da mais antiga.
3. Feriados do laboratório no intervalo (`holiday.repository.listDates`).
4. Para cada silêncio, `planReengagement` → `none` | `wait` | `discard` | `send`.
5. **Descarte** (`holiday`/`stale`): grava a decisão `discarded` com o motivo; `info`
   `reengagement.discarded`.
6. **Envio:** numa transação, `lockSilence` (conversa `FOR UPDATE`, ainda ativa, mesma âncora,
   sem resposta do paciente) e, no 2º, o 1º ainda `sent`; grava a decisão `sent` (reserva,
   `ON CONFLICT DO NOTHING`). O texto é `renderReengagementMessage(message, firstNameOf(nome))`
   (D-266): `nome` é `patients.name` da ficha vinculada, senão `conversations.patient_name`,
   lido no `selectSilences`. Depois do commit, `MessageService.createAutomated`: mensagem
   `agent` sem autor com `automation = 'reengagement'` (o mesmo método serve a `offhours` e
   `greeting`, §33), `conversation.new_message`, envio pelo
   canal. Sucesso: `message_id` na decisão, `info` `reengagement.sent`. Falha do canal: mensagem
   `failed`, decisão `failed`, `warn` `reengagement.failed`. Não há nova tentativa.

## 29. HolidayService — feriados (CRMLAB-62 — D-213)

**Responsabilidade:** `GET/POST/DELETE /settings/holidays` (API_CONTRACTS.md §6d). Dono de
`tenant_holidays` (SCHEMA.md §34). O `GET` junta `nationalHolidays(year)` (calculados) e os do
laboratório no ano. `POST`/`DELETE` só manager/admin, com audit `create_holiday`/`delete_holiday`.

```typescript
// backend/src/services/holiday.service.ts
export interface HolidayService {
  list(ctx: TenantContext, year: number): Promise<HolidaysResponse>;
  create(ctx: TenantContext, dto: unknown): Promise<Holiday>;      // CONFLICT em data repetida
  remove(ctx: TenantContext, id: string): Promise<void>;           // NOT_FOUND se não é do tenant
}
export function parseYear(raw: unknown, now?: Date): number;       // VALIDATION_ERROR fora de 2000..2100
```

**`calendar(ctx, now?)` (CRMLAB-84, D-254)** — `GET /settings/business-calendar` (§6e), todo
perfil de laboratório: `readBusinessHours` (§ChannelSettings) + `listDates` dos feriados
cadastrados de `hoje − BUSINESS_CALENDAR_LOOKBACK_DAYS` (14) a `amanhã`, em datas locais do
laboratório. Os nacionais não vão: o navegador calcula com `nationalHolidays`. Existe porque a
atendente não lê `/settings/channels` e precisa do expediente para o alerta de tempo de resposta.

---

## 30. DoctorService — médicos solicitantes (CRMLAB-86 — D-255)

**Responsabilidade:** as 6 rotas de `/doctors` (API_CONTRACTS.md §13). Dono de `doctors`
(SCHEMA.md §35), base do épico Visitação Médica (CRMLAB-85). Desde D-329 a rota exige
`representative`/`manager`/`admin` e o service recorta o **representante** à própria carteira
(`ownerId` no repositório; fora dela → `NOT_FOUND`; cria sempre na própria carteira e não troca o
responsável). Responsável obrigatório e de perfil elegível (`VISITATION_RESPONSIBLE_ROLES`). Também
`portfolios(ctx)` (carteiras) e `transfer(ctx, dto)` (transferência em lote, só gestor/admin, uma
transação; audit `transfer_doctor` e `transfer_visit`). Normaliza CRM (só dígitos) e UF (maiúscula, 27 UFs) com os
helpers de `shared/types/doctor.types.ts`, valida o **par** depois de juntar com o que está gravado
(PATCH), confere duplicidade de (CRM, UF) antes de gravar e converte a corrida do índice único
(`uq_doctors_tenant_crm`) no mesmo `DOCTOR_CRM_ALREADY_EXISTS`. O responsável pela carteira é
lido de `users` filtrando pelo `tenant_id` do contexto (além do RLS) e só é revalidado quando muda.
Audit `create_doctor`/`update_doctor`/`inactivate_doctor`/`reactivate_doctor` (`update` só com o
diff; inativar/reativar idempotentes, sem audit repetido).

```typescript
// backend/src/services/doctor.service.ts
export interface DoctorService {
  list(ctx: TenantContext, query: ListDoctorsQuery): Promise<ListDoctorsResponse>;
  getById(ctx: TenantContext, id: string): Promise<Doctor>;                         // NOT_FOUND
  create(ctx: TenantContext, dto: CreateDoctorRequest): Promise<Doctor>;           // DOCTOR_CRM_ALREADY_EXISTS, VALIDATION_ERROR
  update(ctx: TenantContext, id: string, dto: UpdateDoctorRequest): Promise<Doctor>;
  inactivate(ctx: TenantContext, id: string): Promise<Doctor>;                     // idempotente
  reactivate(ctx: TenantContext, id: string): Promise<Doctor>;                     // idempotente
}
```

Lê `users` (só `id, name, role, is_active` do próprio tenant) para validar o responsável e para o
`LEFT JOIN` do nome — leitura de apoio, sem escrever em tabela de outro domínio, mesmo padrão de
`ProposalRepository.findTenantUser`.

**CRMLAB-188 (D-328) — cadastro ampliado e curva ABC.** O `DoctorService` valida os campos novos
(aniversário, consultas, valor, horário, parceria, CEP/UF, especialidade ativa) sobre o estado
**depois** do merge com o gravado e faz a escrita dupla nas colunas antigas (`specialty` ← nome da
especialidade, `contact_name` ← `secretaryName`). Dois services novos, no mesmo módulo `/doctors`:

```typescript
// backend/src/services/doctor-specialty.service.ts — dono de `doctor_specialties`
export interface DoctorSpecialtyService {
  list(ctx, query: ListDoctorSpecialtiesQuery): Promise<ListDoctorSpecialtiesResponse>; // semeia tenant vazio
  create(ctx, dto: CreateDoctorSpecialtyRequest): Promise<DoctorSpecialty>;              // DOCTOR_SPECIALTY_ALREADY_EXISTS
  update(ctx, id: string, dto: UpdateDoctorSpecialtyRequest): Promise<DoctorSpecialty>;  // NOT_FOUND, 409
}

// backend/src/services/doctor-abc.service.ts — escreve só doctors.abc_*
export interface DoctorAbcService {
  recalculateTenant(tenantId: string, now?: Date): Promise<DoctorAbcRecalculation>;
  recalculate(ctx: TenantContext): Promise<DoctorAbcRecalculation>;   // rota; audit recalculate_doctor_abc
  runScheduledTick(): Promise<void>;                                  // main.ts, 24 h; nunca lança
}
```

**CRMLAB-198 (D-336):**
- A base da curva ABC (`DoctorAbcRepository.computeBases`) passa a ser o **recebido no LIS** nos
  últimos 12 meses, com as requisições casadas ao médico por CRM + UF.
- `DoctorService.getRevenue(ctx, id)` atende `GET /doctors/:id/revenue`, com o mesmo `load` de
  escopo da ficha.
- As duas usam o mesmo SQL de "médico da requisição" de `lis-doctor-revenue.repository.ts`, o
  mesmo do `LisAnalyticsService.getByDoctor`. É o único lugar que liga `lis_budgets` a `doctors`.

**CRMLAB-200 (D-338):** relatório, ficha e curva ABC passam a ler `lis_requisitions` (SCHEMA §54),
sem dedupe. A base da ABC vira o **valor da requisição** (paciente + convênio) dos últimos 12
meses, pela data da requisição. `lis-doctor-revenue.repository.ts` continua sendo o único lugar
que liga o LIS a `doctors`, agora pelos campos do médico de `lis_requisitions`.

O `ProposalService` lê `doctors` (id, nome, ativo — do próprio tenant) para validar `doctorId`;
leitura de apoio, como o responsável acima.

---

## 31. VisitService — agenda de visitas (CRMLAB-87 — D-256)

**Responsabilidade:** as 13 rotas de `/visits` (API_CONTRACTS.md §14). Dono de `doctor_visits`,
`doctor_visit_reschedules` (SCHEMA.md §36) e `doctor_visit_attachments` (§37). Desde D-329 a rota
exige `representative`/`manager`/`admin`; o **representante** só alcança visita de médico da carteira
dele ou em que ele é o responsável (`ownerId` no repositório, inclusive no download de anexo), e só
cria/edita com médico da própria carteira e ele mesmo como responsável. Valida médico (ativo, do tenant) e responsável (usuário ativo do tenant, papel de
tenant) só quando mudam; só a visita `agendada` edita, reagenda ou encerra (`VISIT_ALREADY_CLOSED`;
a guarda vai também no `WHERE` do repositório, e uma escrita que perde a corrida relê para
responder 404 ou 409). Reagendar grava o histórico na mesma transação. Audit `create_visit`,
`update_visit` (só o diff), `reschedule_visit`, `cancel_visit`, `visit_not_received`.

```typescript
// backend/src/services/visit.service.ts
export interface VisitService {
  list(ctx: TenantContext, query: ListVisitsQuery): Promise<ListVisitsResponse>;          // período ≤ 62 dias, até 500
  getById(ctx: TenantContext, id: string): Promise<VisitDetail>;                           // NOT_FOUND
  create(ctx: TenantContext, dto: CreateVisitRequest): Promise<VisitDetail>;               // VALIDATION_ERROR
  update(ctx: TenantContext, id: string, dto: UpdateVisitRequest): Promise<VisitDetail>;   // VISIT_ALREADY_CLOSED
  reschedule(ctx: TenantContext, id: string, dto: RescheduleVisitRequest): Promise<VisitDetail>;
  close(ctx: TenantContext, id: string, status: VisitClosingStatus, dto: CloseVisitRequest): Promise<VisitDetail>;
}
```

**Registro da visita (CRMLAB-88 — D-258).** Mais 6 rotas (13 no total) e a tabela
`doctor_visit_attachments` (SCHEMA.md §37). Check-in/out repetidos são idempotentes (200 sem
audit); check-out sem check-in → `VISIT_NOT_CHECKED_IN`; reagendar depois do check-in →
`VISIT_ALREADY_CHECKED_IN`. Relato, próximo passo e anexos valem em `agendada` e `realizada`
(`isVisitRecordEditable`). O anexo aceita só imagem/PDF (`isVisitAttachmentMimeType`) e passa
pelo mesmo sniff de `MediaService` (`resolveStoredMimeType`); se o sniff rebaixar, é
`VALIDATION_ERROR`. O arquivo vai para o disco pelo `lib/media-storage.ts` (id da linha como
nome), depois do `INSERT`; se a escrita no disco falhar, a linha é apagada. Excluir apaga a linha e
depois o arquivo (arquivo ausente não é erro). Audit `check_in_visit`, `check_out_visit`,
`update_visit_report` (só o diff), `add_visit_attachment`, `delete_visit_attachment`.

```typescript
// continuação de VisitService
  checkIn(ctx: TenantContext, id: string): Promise<VisitDetail>;                                 // VISIT_ALREADY_CLOSED
  checkOut(ctx: TenantContext, id: string): Promise<VisitDetail>;                                // VISIT_NOT_CHECKED_IN
  updateReport(ctx: TenantContext, id: string, dto: UpdateVisitReportRequest): Promise<VisitDetail>;
  addAttachment(ctx: TenantContext, id: string, dto: CreateVisitAttachmentRequest): Promise<VisitAttachment>; // MEDIA_TOO_LARGE
  readAttachment(ctx: TenantContext, id: string, attachmentId: string): Promise<VisitAttachmentFile>;        // NOT_FOUND
  deleteAttachment(ctx: TenantContext, id: string, attachmentId: string): Promise<void>;
```

Lê `doctors` e `users` (só o do próprio tenant, com `tenant_id` explícito além do RLS) para validar
e para os nomes no `JOIN` — leitura de apoio, sem escrever em tabela de outro domínio.

**Finalidade da visita (CRMLAB-190 — D-330).** `create` exige `purposeId` de finalidade **ativa**
do tenant (`VisitPurposeRepository.findById`, com `tenant_id` explícito); `update` só revalida
quando a finalidade **muda**. O `JOIN visit_purposes` devolve `purpose: { id, name, color }` em
toda leitura; `list` aceita `purposeId`. `purposeId` entra no diff do audit.

**VisitPurposeService** (`services/visit-purpose.service.ts`) — dono de `visit_purposes`
(SCHEMA.md §36a), rotas `/settings/visit-purposes` (API_CONTRACTS.md §14, "Finalidades da
visita"). Leitura para todo papel de tenant; escrita só `manager`/`admin` (na rota e no service).
Nome único no tenant (sem diferenciar maiúscula) → `VALIDATION_ERROR` em `fields.name`; cor só da
paleta (`isVisitPurposeColor`). A semente dos laboratórios novos é do banco (trigger em
`tenants`), não do service. Audit `create_visit_purpose`, `update_visit_purpose` (só o diff).

```typescript
// backend/src/services/visit-purpose.service.ts
export interface VisitPurposeService {
  list(ctx: TenantContext): Promise<ListVisitPurposesResponse>;
  create(ctx: TenantContext, dto: CreateVisitPurposeRequest): Promise<VisitPurpose>;             // FORBIDDEN, VALIDATION_ERROR
  update(ctx: TenantContext, id: string, dto: UpdateVisitPurposeRequest): Promise<VisitPurpose>; // NOT_FOUND
}
```

---

## 32. DoctorInteractionService — linha do tempo do médico (CRMLAB-89 — D-261)

**Responsabilidade:** as 4 rotas de linha do tempo em `/doctors/:id` (API_CONTRACTS.md §13,
"Linha do tempo do médico"). Dono de `doctor_interactions` (SCHEMA.md §38). Monta a linha do tempo
juntando, na leitura, as visitas do médico (`doctor_visits`, do `VisitService`) com os registros
manuais, do mais novo para o mais antigo, por **cursor** (`base64url("<ISO>|<id>")` do último item;
lê `limit + 1` para saber se há próxima página). O trecho do relato (`reportExcerpt`) é cortado
aqui, não no SQL. Registro manual: quem alcança o médico (gestor/admin; representante só na
carteira dele, D-329) lança, edita e exclui; `occurredAt` até
5 min no futuro (`DOCTOR_INTERACTION_FUTURE_TOLERANCE_MS`, relógio injetável no teste); descrição
aparada, 1..2000. Médico do tenant (ativo **ou** inativo) é conferido antes; registro de outro
médico no caminho → `NOT_FOUND` (o `WHERE` do repositório leva `doctor_id`). Audit
`create_doctor_interaction`, `update_doctor_interaction` (só o diff; sem mudança real, sem audit)
e `delete_doctor_interaction` (`oldValues` do que foi apagado), com `entityType: "doctor_interaction"`.

```typescript
// backend/src/services/doctor-interaction.service.ts
export interface DoctorInteractionService {
  timeline(ctx: TenantContext, doctorId: string, query: DoctorTimelineQuery): Promise<DoctorTimelineResponse>; // NOT_FOUND, VALIDATION_ERROR (cursor)
  create(ctx: TenantContext, doctorId: string, dto: CreateDoctorInteractionRequest): Promise<DoctorInteraction>;
  update(ctx: TenantContext, doctorId: string, id: string, dto: UpdateDoctorInteractionRequest): Promise<DoctorInteraction>;
  delete(ctx: TenantContext, doctorId: string, id: string): Promise<void>;
}
```

Lê `doctors` (pelo `DoctorRepository`), `doctor_visits`, `doctor_visit_attachments` (contagem) e
`users` (nomes) — leitura de apoio, sem escrever em tabela de outro domínio. As rotas moram no
mesmo `doctorModule` (`doctor.routes.ts`).

**Feed (CRMLAB-192, D-332):** o mesmo service passa a ser dono de `doctor_timeline_comments`
(SCHEMA §38a, `DoctorTimelineCommentRepository`). `timeline` aceita `types` (filtro no SQL: visitas
entram se `visita` estiver na lista; registros manuais por `type = ANY(...)`, e `visita` traz também
os manuais desse tipo, D-347) e devolve a visita com
`report`, `nextVisitDate` e `attachments` (uma consulta para os anexos da página) e todo item com
`comments` (uma consulta para os comentários da página). Comentar: `assertDoctor` (escopo D-329) +
item do **mesmo médico** (senão `NOT_FOUND`) + teto de 100 por item. Editar só o autor; excluir o
autor ou `admin`; senão `FORBIDDEN` (`reason: "not_author"`). Audit
`create_/update_/delete_doctor_timeline_comment` (`entityType: "doctor_timeline_comment"`).

```typescript
  createComment(ctx: TenantContext, doctorId: string, dto: CreateDoctorTimelineCommentRequest): Promise<DoctorTimelineComment>;
  updateComment(ctx: TenantContext, doctorId: string, commentId: string, dto: UpdateDoctorTimelineCommentRequest): Promise<DoctorTimelineComment>;
  deleteComment(ctx: TenantContext, doctorId: string, commentId: string): Promise<void>;
```

---

## 33. AutoReplyService — fora do horário e boas-vindas (CRMLAB-94 — D-264)

**Responsabilidade:** responder sozinho ao paciente com `tenant_settings.offhours_message`
quando ele escreve com o laboratório fechado, e com `greeting_message` no primeiro contato. Sem
rota e sem tique: é chamado por `MessageService.createFromPatient`, depois do INSERT de uma
mensagem **nova** do paciente, **sem `await`** (fire-and-forget, D-264 item 1).

```typescript
// backend/src/services/auto-reply.service.ts
export interface AutoReplyResult {
  kind: AutoReplyKind;            // 'offhours' | 'greeting'
  outcome: 'sent' | 'failed';
}
export interface AutoReplyService {
  /** Nunca lança. `null` = nada a enviar (aberto, desligado, canal sem envio, já respondido). */
  afterPatientMessage(
    tenantId: string,
    conversationId: string,
    message: { id: string; createdAt: string },
    sender: AutomatedSender,
  ): Promise<AutoReplyResult | null>;
}
export function createAutoReplyService(deps: { db: DbClient }): AutoReplyService;
```

`offHoursReopening(at, hours, customHolidays)` está em `shared/types/auto-reply.types.ts`
(função pura, sobre `nextOpening`/`isHoliday`/`localDateOf` do reingajamento): `null` = aberto.

**Passos** (numa transação, sob RLS):
1. `readAutoReplySettings` (mensagens + horário, de `tenant_settings`). As duas desligadas → nada.
2. WhatsApp ativo **em `qr`** (`isQrWhatsAppActive`, D-214) → senão nada.
3. Feriados do laboratório da data da mensagem até +31 dias; `offHoursReopening`.
4. Fechado e `offHours` ligada com texto → `offhours` com `reopens_at` = reabertura. Aberto,
   `greeting` ligada com texto e nenhuma mensagem anterior na conversa → `greeting`. Fechado
   nunca manda `greeting`.
5. **Reserva:** `INSERT ... SELECT` em `conversation_auto_replies` só se a conversa é `active` de
   `whatsapp`, `ON CONFLICT DO NOTHING` (índices únicos parciais, SCHEMA §40). Sem linha → nada.
6. Depois do commit, `MessageService.createAutomated(..., kind)`: mensagem `agent` sem autor com
   `automation = kind`, `conversation.new_message`, envio pelo canal. Sucesso: `message_id` na
   linha, `info` `auto_reply.sent`. Falha: linha `failed`, mensagem `failed`, `warn`
   `auto_reply.failed`. Sem nova tentativa.

## 34. ProposalReminderService — lembrete de proposta parada (CRMLAB-102 — D-272)

`backend/src/services/proposal-reminder.service.ts` + `repositories/proposal-reminder.repository.ts`.
Dono de `proposal_reminders` (SCHEMA §42).

- **`schedule(ctx, proposalId, { dueDate, note })`** (`PUT /proposals/:id/reminder`): carrega a
  proposta com `loadVisibleProposal` (outro tenant / fora da visibilidade → `NOT_FOUND`), exige
  aberta (`PROPOSAL_ALREADY_CLOSED`) e `isCardOwner || gestor/admin` (`FORBIDDEN`
  `not_owner`, defesa extra), valida o dia (hoje..hoje+365, Brasília) e a nota (≤ 500). Sem aberto:
  `INSERT` `origin = 'manual'` + audit `create_proposal_reminder`. Com aberto: `UPDATE` de
  `due_date`, `note`, `alerted_at = NULL` + audit `update_proposal_reminder`. WS `proposal.updated`.
- **`resolve(ctx, proposalId, dto)`** (`POST /proposals/:id/reminder/resolve`): exige lembrete
  aberto (`CONFLICT no_open_reminder`). `won`/`lost` → `ProposalService.updateStatus(ctx, id,
  'ganho'|'perdido', reasonLost, { reminderOutcome })` — o lembrete fecha **dentro** da transação
  do estágio (ver `recordTransitionInTx` abaixo) com o desfecho e quem resolveu, e o audit
  `resolve_proposal_reminder` sai ali. `rescheduled` → numa transação, fecha o aberto
  (`outcome = 'rescheduled'`, `outcome_note`) e cria o novo (`manual`, `note` = observação, opcional);
  audit `resolve_proposal_reminder` + `create_proposal_reminder`. Devolve `ProposalDetail`.
- **Encerramento junto com a proposta** (`closeOpenReminderInTx`, chamado por
  `recordTransitionInTx` do `ProposalService` quando o destino é terminal): fecha o aberto com
  `auto_closed` (ou o `reminderOutcome` passado pelo `resolve`) + audit, na mesma transação.
  Cobre `updateStatus`, `applySystemTransition` (motor de tempo e régua do LIS).
- **Motor** (`runReminders` no `FunnelTimerService`, §27 passo 4b): (1) com
  `automation.staleProposalReminder` ligada, seleciona até `FUNNEL_TIMER_BATCH` propostas abertas
  com `created_at ≤ agora − days × 24 h`, sem lembrete aberto e sem automático anterior, confere
  `timerDeadline(created_at, days, dayCounting)` e insere `origin = 'auto'`, `due_date` = hoje
  (`ON CONFLICT DO NOTHING`) + audit `create_proposal_reminder` (`userId NULL`); (2) sempre,
  seleciona os abertos com `due_date ≤ hoje` e `alerted_at IS NULL` de proposta aberta, grava
  `alerted_at` (condicionado a ainda nulo) e, depois do commit, `emitToUser`
  `proposal.reminder_due` para a responsável ativa ou, sem ela, gestores/admins ativos. O
  resultado do tenant ganha `reminded` (avisos) e `remindersCreated`.

## Convenções Transversais

- Todo método recebe `tenantId` ou `TenantContext` como primeiro parâmetro — NUNCA lê de variável global
- Services não importam controllers; controllers não acessam repositórios
- Erros de negócio lançam exceções tipadas que o middleware converte para o formato de `API_ERRORS.md`
- Nenhum service acessa tabela de outro domínio — sempre via service dono

---

## Próximas Leituras

- `docs/api/API_CONTRACTS.md` - Endpoints que expõem estes serviços
- `docs/domain/BUSINESS_RULES.md` - Regras implementadas nos serviços
- `docs/domain/WORKFLOWS.md` - Fluxos que orquestram os serviços

---

## 35. WhatsApp Cloud API — modo, templates, janela, webhook e custo (CRMLAB-135 — D-308..D-313)

**Contrato.** Modo do canal e credenciais implementados no CRMLAB-138; janela de 24 h no CRMLAB-137;
templates no CRMLAB-136 (`services/whatsapp-templates.ts` puro + `WhatsAppService.listTemplates`/
`sendTemplate`, driver `listTemplates?`/`sendTemplate?`); webhook no CRMLAB-139 (`whatsappVerify`,
`applyMetaStatuses`/`applyMetaReactions` no mesmo `POST`; `metaNoticeFor(payload, phoneNumberId)`
filtra o aviso pelo número do laboratório, falhando fechado, antes de `handleWebhook`/
`handleStatusCallback`/`handleReactions`); custo ainda não (CRMLAB-141). Estende `WhatsAppService` (§11) e `ChannelSettingsService` (§13/§16).
`connection_mode = 'cloud_api'` já escolhe o driver pelo `WhatsAppCredentialsResolver` (§16); aqui entram
as regras do driver real da Meta.

```typescript
/** Acréscimo a ChannelSettingsService (§13): troca de modo (D-308). */
interface ChannelSettingsServiceModeExtension {
  /** Admin. Não toca mensagens nem o gateway Evolution. Audit `update_whatsapp_mode`. */
  setWhatsAppMode(ctx: TenantContext, dto: UpdateWhatsAppModeRequest): Promise<UpdateWhatsAppModeResponse>;
}

/** Driver de envio `cloud_api` (Graph API) — `WhatsAppService.send` ganha a variante de template. */
interface CloudApiWhatsAppDriver {
  sendText(creds: CloudApiCredentials, phone: string, text: string, quotedExternalId?: string): Promise<{ externalId: string }>;
  sendTemplate(creds: CloudApiCredentials, phone: string, t: { name: string; language: string; variables: string[] }): Promise<{ externalId: string }>;
  listApprovedTemplates(creds: CloudApiCredentials): Promise<WhatsAppTemplate[]>; // cache 5 min por tenant
}
/** CloudApiCredentials = { phoneNumberId, wabaId, apiToken } — todos da linha do tenant, sem fallback de env. */

/** `services/whatsapp-window.service.ts` (CRMLAB-137, implementado). Relógio do banco (`now()`). */
interface WhatsAppWindowGuard {
  /** `open` se a última mensagem do paciente (não apagada) < 24 h. Só `cloud_api`; outro modo => null. */
  status(tenantId: string, conversationId: string): Promise<WhatsAppWindowStatus | null>;
  /** Lança WHATSAPP_WINDOW_CLOSED antes de gravar/enviar texto livre ou anexo. */
  assertOpen(tenantId: string, conversationId: string): Promise<void>;
}
/** WhatsAppWindowStatus = { open, remainingSeconds, expiresAt, lastPatientMessageAt } (shared/). */

interface WhatsAppUsageService {
  /** Contagem por pricing_category no mês + franquia + preço vigente; tudo por tenant_id. */
  monthly(ctx: TenantContext, month: string): Promise<WhatsAppUsageResponse>;
}
```

**Regras:**
- **Ordem no envio (`MessageService.createFromAgent`, `createAttachmentFromAgent`, `retryFailed`, cartão):**
  recorte por papel → modo/credenciais (`CHANNEL_CLOUD_API_NOT_CONFIGURED`) → validação do
  `template` → janela (`assertOpen`, só se **não** é template) → gravar `pending` → enviar. Janela
  fechada **não grava** (nada fica `failed`), como o teto de D-306. D-306 e D-214 continuam só QR.
- **Credenciais:** `phone_number_id`, `waba_id` e `cloud_api_token` (token da Meta, D-308 item 3) da
  linha do tenant; token decifrado só na hora da chamada (D-076). `api_token` é a apikey do QR e
  nunca vai para a Meta. **Sem fallback de env no driver real** (D-308 item 5, aprovado em
  05/11/2026). Mock (`WHATSAPP_API_URL` vazia) ecoa sem exigir credencial e simula `sent` fora de
  produção; em `NODE_ENV=production` só com `WHATSAPP_CLOUD_API_MOCK=true` (hml). Sem os dois, a
  pré-checagem recusa com `CHANNEL_CLOUD_API_UNAVAILABLE` (503) antes de gravar
  (`lib/cloud-api-mock.ts`).
- **Template (D-309):** valida `name`+`language` contra a lista aprovada (mesma do `GET
  /whatsapp/templates`), monta `components[body].parameters` na ordem das variáveis, grava
  `content` = corpo preenchido, `template_*` e `pricing_category = template_category`.
- **Categoria de cobrança (D-312):** texto/anexo na janela = `service`; template = categoria do
  template. O webhook de status corrige `pricing_category` com `statuses[].pricing.category`.
- **Webhook (D-311):** `handleWebhook`/`handleStatusCallback` (§11) ganham o handshake `GET`
  (`verifyWebhookChallenge(query)` → `string | null`, tempo constante) e a conferência de
  `metadata.phone_number_id`. Mapeamento e anti-regressão de status = API_CONTRACTS §2b; a mesma
  regra de ordem usada por D-225, num ponto só (nenhum `UPDATE ... SET status` solto).
- **Multitenant:** toda leitura/escrita (mensagens, canal, uso) com `tenant_id` do contexto; o
  tenant do webhook sai do slug da URL e é conferido contra `phone_number_id`. Cache de templates
  chaveado por `tenantId`. `whatsapp_price_table` é a única tabela global (SCHEMA §47).
- **Custo (D-312):** `WhatsAppUsageService.monthly` (`services/whatsapp-usage.service.ts` +
  `repositories/whatsapp-usage.repository.ts`) agrupa `messages` do mês (America/Sao_Paulo) com
  `pricing_category`, abate a franquia (`WHATSAPP_FREE_SERVICE_MONTHLY`, default 1000) das mensagens
  `service` por ordem de `created_at`, e multiplica pela linha de preço vigente em cada data.
  `SendResult.via` (`qr | cloud_api`) diz ao `MessageService.confirmSent` por onde o envio saiu; o
  repositório grava `COALESCE(pricing_category, template_category, 'service')`. O status da Meta
  corrige por `MessageService.applyExternalPricing` (sem WS).
- **Anexos (D-314, CRMLAB-140):** `MessageService.assertCloudMediaAccepted(tenantId, conversationId,
  prepared)` (rota de anexo, depois do `prepareOutbound`) confere `CLOUD_API_MEDIA_RULES` só em
  `cloud_api`. `HttpWhatsAppDriver.sendMedia`: converte `audio/webm` → OGG/Opus
  (`lib/audio-to-ogg.ts`, ffmpeg por `child_process`, injetável no teste; 1 pacote por página para o
  iPhone tocar, D-319), sobe em `/media` e envia por id — o áudio convertido sai com
  `audio.voice = true` (`OutboundMedia.voice`, D-319). Recebimento: `WhatsAppService.downloadInboundMedia(credentials, mediaId)` (driver
  `downloadMedia?`) com a lista de hosts da Meta; o webhook grava por `MediaService.storeInbound` e,
  se falhar, usa o aviso de texto. Falha passageira repete até 3 vezes em 20 s no total
  (`INBOUND_MEDIA_ATTEMPTS`, `INBOUND_MEDIA_BUDGET_MS`, CRMLAB-218); `sleep` injetável no teste.
- **Teste:** gateway Graph fake (servidor HTTP de teste), no padrão do gateway Evolution fake (§16);
  o envio real contra a Meta é verificação manual com um número de teste.

---

## 36. ScanService e CaptureDeviceService — Digitalizar pelo celular (CRMLAB-184 — D-327)

**Contrato:** API_CONTRACTS §15 e `scanId` em `POST /conversations/:id/attachments` (§2). Tabelas
`capture_devices` e `scans` (SCHEMA §50). Rotas: `controllers/capture-device.routes.ts`
(`/settings/capture-devices`), `controllers/capture.routes.ts` (`/capture/*`, sem `requireAuth`) e
`controllers/scan.routes.ts` (`/scans`).

```typescript
class CaptureDeviceService {
  list(ctx: TenantContext, page: Pagination): Promise<Paginated<CaptureDevice>>;             // manager+
  create(ctx: TenantContext, name: string): Promise<{ device: CaptureDevice; pairing: CapturePairingCode }>; // admin, audit
  renewPairingCode(ctx: TenantContext, id: string): Promise<CapturePairingCode>;             // admin, audit
  revoke(ctx: TenantContext, id: string): Promise<void>;                                     // admin, audit, idempotente
  /** withoutTenant() só para achar o dispositivo pelo hash do código; grava com withTenant(). */
  pair(code: string): Promise<{ token: string; deviceName: string; tenantName: string }>;
  /** withoutTenant() só para achar pelo hash da credencial. Revogado/inativo → CAPTURE_DEVICE_UNPAIRED. */
  authenticate(token: string): Promise<CaptureDeviceContext>; // { tenantId, deviceId, deviceName, tenantName }
}

class ScanService {
  create(dev: CaptureDeviceContext, input: { mimeType: string; contentBase64: string }): Promise<{ id: string; createdAt: string; expiresAt: string }>;
  list(ctx: TenantContext, page: Pagination): Promise<Paginated<Scan>>;      // sem vencidas
  readContent(ctx: TenantContext, id: string): Promise<{ buffer: Buffer; mimeType: string; fileName: string }>;
  discard(ctx: TenantContext, id: string): Promise<void>;                    // audit discard_scan
  /** Anexo com scanId, fase 1: só LÊ a foto (as checagens do anexo rodam sobre ela). */
  prepareForAttachment(ctx: TenantContext, id: string): Promise<PreparedMedia>;
  /** Fase 2: DELETE ... RETURNING + INSERT em message_media + arquivo da mídia, numa transação só. */
  consumeAsMedia(ctx: TenantContext, id: string, prepared: PreparedMedia): Promise<StoredMedia>;
  /** Chat interno (D-346): tira a foto da fila na transação de quem chama; já usada/vencida → scan_not_found. */
  consumeIn(tx: DbTx, id: string): Promise<void>;
  /** Apaga o arquivo da fila DEPOIS do commit de `consumeIn` (falha vira log). */
  removeFile(tenantId: string, id: string): Promise<void>;
  /** Agendador (main.ts, 30 min). Lista os tenants com vencidas (withoutTenant) e apaga um por vez. */
  expireDue(): Promise<void>;
}
```

- **Mídia:** `create` reusa `MediaService.resolveStoredMimeType` + conversão JPEG (D-290) e
  `lib/media-storage.ts` (subpasta `scans/`). O arquivo nasce depois da linha, nomeado pelo `id`.
- **Consumo:** a rota de anexo (`createAttachment` em `conversation.routes.ts`) com `scanId` troca
  `MediaService.prepareOutbound` por `prepareForAttachment` e `storePrepared` por `consumeAsMedia`; o resto
  do fluxo não muda. As checagens que não gravam nada (conversa, papel, citação, formato da Meta, D-320,
  janela D-310) rodam **antes** do consumo; o arquivo da fila é copiado para `message_media` na mesma
  transação do `DELETE` (gravação em disco dentro da transação: falhou o disco, a foto fica na fila). O arquivo antigo da fila é apagado **depois** do
  commit (falha ao apagar = log `scan.file_delete_failed`, o agendador não o acha mais; aceito).
- **Teto:** `create` trava a linha do dispositivo (`FOR UPDATE`) e conta as pendentes antes de gravar
  (100, `CONFLICT scan_queue_full`): duas fotos simultâneas não furam o teto.
- **Sniff:** a fila exige detecção **positiva** de JPEG/PNG (`file-type`); o "inconclusivo" que no anexo
  comum mantém o MIME declarado aqui é `VALIDATION_ERROR`.
- **Rate limit (`/capture/session|scans`):** o limitador global do `app.ts` pula as duas; o router de
  `/capture` autentica o cookie e conta com chave `capture-device:<id>` (sem cookie válido, o balde
  `ip:<ip>` do global) — usar o valor cru do cookie como chave seria o bypass de trocar a credencial a
  cada request. Fail-open sem Redis (a credencial é a defesa, como o JWT). `/capture/pair` entra na lista
  de rotas públicas (fail-closed) e tem o limitador próprio de 10 / 15 min por IP.
- **Multitenant:** tudo com `tenant_id` do contexto (usuário ou dispositivo); as três exceções de
  `withoutTenant()` estão em SCHEMA.md (RLS).
