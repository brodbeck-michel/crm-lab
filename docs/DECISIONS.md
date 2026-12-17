# 📝 Registro de Decisões Técnicas (ADR leve)

Toda decisão que afeta mais de um domínio é registrada aqui. Formato: data, decisão, motivo, impacto.

---

## 2026-08-23 — Decisões iniciais de arquitetura

### D-001: Stack — React + Node.js + PostgreSQL
**Decisão:** Frontend React 18 + TypeScript + Vite; Backend Node.js (NestJS preferido) + TypeScript; PostgreSQL 14+ com RLS; Redis para cache/filas.
**Motivo:** Ecossistema maduro, tipagem compartilhável entre front e back, RLS nativo para multitenant.
**Impacto:** Todos os domínios.

### D-002: Multitenant por linha (shared database, shared schema)
**Decisão:** Todos os tenants na mesma base, isolados por coluna `tenant_id` + Row-Level Security.
**Motivo:** Simplicidade operacional no MVP; particionamento por tenant fica para quando houver escala.
**Impacto:** db, api. Toda tabela de dados de laboratório tem `tenant_id`.

### D-003: Total da proposta é calculado, mas persistido como cache
**Decisão:** `proposals.total_price` existe como coluna, porém é SEMPRE recalculado pelo backend a partir de items + desconto a cada escrita. Nunca aceito do cliente.
**Motivo:** Performance de listagens (evita JOIN + SUM em toda listagem de pipeline), mantendo a regra "um número, uma origem" — a origem é o cálculo no service.
**Impacto:** api. Frontend nunca envia `totalPrice`.

### D-004: Snapshot de exames em proposal_items
**Decisão:** `proposal_items` guarda `exam_name` e `unit_price` no momento da criação.
**Motivo:** Preço do catálogo pode mudar; propostas históricas devem preservar os valores da época.
**Impacto:** db, api.

### D-005: Derivação de cores no frontend
**Decisão:** Backend armazena só as 5 cores base + radiusId + fontId; as 27 variações são derivadas no frontend via `color-mix(in oklab)`.
**Motivo:** Conforme design system; garante contraste automático e reduz dados por tenant a uma linha.
**Impacto:** ui, api (ThemeService retorna só as bases).

### D-006: WebSocket para real-time, REST para o restante
**Decisão:** Mensagens de conversa, mudanças de status e aprovações emitem eventos WebSocket; todas as mutações continuam via REST.
**Motivo:** REST auditável e simples; WS apenas como notificação (o cliente refaz fetch ao receber evento).
**Impacto:** api, ui.

---

## 2026-08-23 — Decisões de implementação (rodada multi-agente)

### D-007: Backend em Express 4 + TypeScript (revisa D-001)
**Decisão:** O backend usa Express 4 com TypeScript ESM e camadas explícitas
(controller → service → repository), em vez de NestJS.
**Motivo:** ARCHITECTURE.md já admitia "Express.js ou NestJS". Com múltiplos agentes escrevendo em
paralelo, a ausência de DI por decorators reduz a superfície de divergência e mantém o ciclo de
teste em segundos. As camadas exigidas por CONVENTIONS.md são preservadas integralmente.
**Impacto:** api. `TenantContext` é passado explicitamente como primeiro parâmetro dos services
(como já exigia SERVICES.md), em vez de injetado por escopo de request.

### D-008: PGlite como banco dos testes; Docker para dev e produção
**Decisão:** `docker-compose.yml` (Postgres 16 + Redis) permanece o ambiente de dev/prod
documentado. As suítes de integração e de isolamento multitenant rodam contra **PGlite**
(PostgreSQL 16.4 compilado para WASM, embutido no processo Node).
**Motivo:** É Postgres real — as mesmas migrações, os mesmos tipos, e RLS de verdade
(verificado: `SET ROLE` + `current_setting('app.tenant_id')` filtra linhas). Isso torna os testes
de isolamento executáveis em qualquer máquina e no CI sem daemon Docker, que é justamente a
suíte que TESTING.md marca como bloqueante de release.
**Impacto:** api, db, qa. As migrações são as mesmas nos dois caminhos — divergência é impossível.

### D-009: Envelope de listagem usa chave nomeada
**Decisão:** Endpoints de listagem retornam a chave nomeada de API_CONTRACTS.md
(`{ conversations, pagination }`, `{ proposals, pagination }`, `{ exams, pagination }`), e não
`{ data, pagination }`. `Paginated<T>` continua definido em `shared/types` como envelope genérico
para uso interno dos repositórios.
**Motivo:** API_CONTRACTS.md mostra JSON concreto por endpoint; FRONTEND_BACKEND.md descreve o
padrão em abstrato. Conflito resolvido pela fonte mais específica, conforme AGENTS.md
("interpretação mais restritiva"). `pagination` é idêntico em todas as listagens.
**Impacto:** api, ui.

### D-010: Componentes próprios em vez de shadcn/ui
**Decisão:** Os primitivos de `docs/frontend/COMPONENTS.md` são implementados diretamente sobre os
tokens CSS, sem trazer shadcn/ui como dependência.
**Motivo:** COMPONENTS.md já especifica a anatomia completa de cada primitivo, com variantes e
estados próprios (Chip com 3 tons, Button com `confirmation` reservado a positivo, bolhas com
canto apontado). Trazer shadcn criaria duas fontes de verdade para a mesma peça e um caminho fácil
para valores hardcoded entrarem. Tailwind permanece, com o tema mapeado para as CSS vars.
**Impacto:** ui.

### D-011: Cache e fila com adaptador in-memory por padrão
**Decisão:** `CacheService` e `QueueService` expõem interface única com duas implementações:
Redis (quando `REDIS_URL` está setado) e in-memory (dev sem Docker e testes).
**Motivo:** Os TTLs exigidos por SERVICES.md (catálogo 1h, analytics 5min) e o retry exponencial do
envio WhatsApp precisam ser testáveis sem infraestrutura externa. A troca é uma env var.
**Impacto:** api, infra.

### D-012: Correções no SCHEMA.md
**Decisão:** Três correções em relação ao SQL publicado em `docs/database/SCHEMA.md`:
(a) `ON SET NULL` → `ON DELETE SET NULL` (a sintaxe original não é SQL válido);
(b) a FK circular `tenants.theme_id → themes.id` é removida — `themes.tenant_id` já é UNIQUE e
    modela o 1:1 sem exigir criação em duas fases;
(c) acrescentada a tabela `proposal_status_history`, sem a qual o campo `history` de
    `GET /proposals/:id` (documentado em API_CONTRACTS.md) não teria origem.
**Motivo:** O doc é a intenção, mas o SQL precisa executar. Regra de AGENTS.md: contrato
incompleto → parar, atualizar doc, registrar aqui, continuar.
**Impacto:** db, api. `docs/database/SCHEMA.md` atualizado no mesmo commit.

---

## 2026-08-23 — Decisões do domínio Auth / Users / Theme / Audit (Agent-API-Auth)

### D-013: Ninguém altera o próprio papel, a própria alçada nem o próprio status
**Decisão:** `PATCH /users/:id` recusa (`FORBIDDEN`, `details.reason:
"self_privilege_change"`) qualquer mudança de `role`, `discountLimit` ou `isActive` em
que o alvo seja o próprio autor da requisição — **inclusive quando ele é admin**.
Renomear-se continua permitido.
**Motivo:** Não está escrito em nenhum doc, mas decorre direto de BUSINESS_RULES §2
(a alçada é concedida, não escolhida) e §8/§9 (mudança de permissão é ação auditada de
terceiro sobre terceiro). Sem a regra, a alçada deixa de ser um controle: qualquer
sessão sequestrada de um usuário com acesso à tela vira 100% de desconto com um PATCH.
O caso do admin é o mais importante, não a exceção — é justamente a conta cujo
sequestro tem o maior alcance, e "auto-aprovação" não deixa rastro útil no audit log
(autor e alvo são a mesma pessoa). Bloquear `isActive` no próprio usuário evita, de
quebra, que o último admin se tranque para fora.
**Impacto:** api, ui. O frontend deve desabilitar os campos papel/alçada/status na
linha do próprio usuário; o servidor recusa de qualquer forma ("a UI esconde, o
servidor recusa"). `platform_operator` também não é atribuível por admin de
laboratório: pertence ao console da plataforma.

### D-014: `POST /auth/refresh` devolve também o novo refresh token
**Decisão:** A resposta de `/auth/refresh` ganha o campo `refreshToken` além de
`accessToken` e `expiresIn`.
**Motivo:** SECURITY.md exige rotação a cada uso — usar um refresh o revoga. Sem
devolver o substituto, o cliente perderia a sessão na primeira renovação. Campo
aditivo, portanto compatível com `RefreshResponse` de `@crm-lab/shared` (AGENTS.md:
"campos novos são sempre opcionais").
**Impacto:** api, ui. O frontend DEVE substituir o refresh guardado a cada renovação.
`API_CONTRACTS.md` §1 atualizado no mesmo commit.

### D-015: A "família" de refresh tokens é a cadeia de rotação do usuário
**Decisão:** Reuso de um refresh já revogado é tratado como roubo: devolve
`REFRESH_TOKEN_INVALID`, revoga **todos** os refresh tokens vivos daquele usuário e
grava `refresh_token_reuse_detected` no audit log.
**Motivo:** `refresh_tokens` (migração 001) não tem coluna de família, e schema é
domínio do Agent-DB. Como cada usuário só tem a cadeia que nasceu dos seus logins, o
conjunto "todos os tokens do usuário" é um superconjunto seguro da família: derruba o
ladrão e o legítimo, que é exatamente o comportamento desejado (o legítimo refaz login).
**Impacto:** api. Se um dia o schema ganhar `family_id`, o escopo pode ser estreitado
sem mudar o contrato externo.

### D-016: `themes.radius_id` legado é normalizado na leitura
**Decisão:** A migração 001 traz `radius_id DEFAULT 'md'` (herdado dos nomes de
`--radius-*`), mas o contrato de `@crm-lab/shared` é `reto | suave | redondo`. A
leitura normaliza: `sm→reto`, `lg→redondo`, qualquer outro valor desconhecido →
`suave`. A escrita só aceita os três valores do contrato.
**Motivo:** O doc é a intenção e o tipo compartilhado é o contrato; normalizar na
borda evita uma migração de dados e impede que valor legado vaze para o frontend.
Tenant sem linha em `themes` recebe o preset `terracota` + `figtree` + `suave`.
**Impacto:** api, ui. Nenhuma mudança de schema.

### D-017: Refresh token carrega `role` e um nonce `jti`
**Decisão:** As claims do refresh token incluem `role` e `jti` (UUID), além de
`userId`/`tenantId`.
**Motivo:** duas razões mecânicas, ambas verificadas por teste. (a) `verifyRefreshToken`
do kernel valida o payload contra `JwtPayload`, onde `role` é obrigatório — sem a claim,
o token recém-assinado não passa na própria verificação. (b) Dois `jwt.sign` com as
mesmas claims dentro do mesmo segundo produzem a MESMA string (`iat` tem resolução de
1s); sem o nonce, rotacionar logo após o login colidiria com
`refresh_tokens.token_hash UNIQUE`. A `role` do token nunca é usada para autorizar:
na rotação, papel e alçada são relidos do banco, então um refresh antigo não ressuscita
privilégio revogado.
**Impacto:** api. Pedido registrado em STATUS.md para o Agent-Kernel avaliar ajustar
`signRefreshToken`/`verifyWith` em `src/lib/tokens.ts`.

---

## 2026-08-23 — Decisões de Analytics e Console da Plataforma (Agent-API-Analytics)

### D-018: Dinheiro em analytics é número, não string formatada
**Decisão:** `revenue`, `averageTicket`, `totalValue`, `value` e `topPerformers[].revenue`
trafegam como número decimal (`15000`, `2666.67`). `API_CONTRACTS.md` §5 foi corrigido: os
exemplos mostravam `"R$ 15.000,00"` e `"totalValue": "R$ 45.000,00"`.
**Motivo:** o exemplo do doc contraria três fontes ao mesmo tempo — `FRONTEND_BACKEND.md`
("Datas e Dinheiro: número decimal no fio; formatação é do frontend; backend NUNCA envia
string formatada"), a regra 9 de `CLAUDE.md`, e os próprios tipos de `@crm-lab/shared`
(`FunnelReport.revenue: number`, `PipelineSnapshot.totalValue: number`), que são a fonte
única do contrato. Seguir o exemplo formatado obrigaria o frontend a fazer parsing de
string localizada para poder somar ou ordenar, e quebraria `MoneyDisplay`. Vale a regra de
AGENTS.md: contrato errado → parar, corrigir o doc, registrar aqui.
**Impacto:** api, ui. `API_CONTRACTS.md` §5 corrigido no mesmo commit. Nenhuma mudança nos
tipos compartilhados — eles já estavam certos. Há teste de rota afirmando
`typeof revenue === 'number'`.

### D-019: Tabela de planos e preço de excedente vivem no PlatformService (provisórios)
**Decisão:** `PLAN_CATALOG` (starter R$ 299 / 1.000 msgs; pro R$ 799 / 5.000; enterprise
R$ 1.999 / 20.000) e `EXTRA_MESSAGE_PRICE` (R$ 0,10 por mensagem excedente) são constantes
exportadas de `src/services/platform.service.ts`. `extraMessages` é **derivado**
(`max(0, messagesUsed - messagesIncluded)`), e a coluna `tenants.extra_messages` da migração
001 **não é lida**.
**Motivo:** nenhum documento define preço, franquia ou valor do excedente — `SCHEMA.md` só
lista os três nomes de plano e `PAGES.md` §11 pede a tela "Assinaturas & Uso: planos,
faturas, excedente de mensagens". Sem os valores não há como responder `monthlyPrice` nem
`mrr`. Ficam num único lugar, tipados e testados por `billingFor()`, para que trocá-los (ou
movê-los para o banco quando o produto definir) seja uma edição só. Ignorar
`tenants.extra_messages` é aplicação direta de BUSINESS_RULES §5: um contador materializado
seria uma segunda origem para um número que o uso já determina.
**Impacto:** api, ui. **Valores a confirmar com o produto** antes de faturar de verdade.

### D-020: Analytics usa duas janelas de tempo, explicitamente
**Decisão:** num relatório de período, `funnel.*`, `conversionRate` e `lossReasons` contam
propostas **criadas** no período (`created_at`); `revenue`, `averageTicket` e `topPerformers`
contam propostas **ganhas** no período (`closed_at`, com `COALESCE(closed_at, created_at)`
como defesa contra dado terminal sem data).
**Motivo:** os dois docs pedem coisas diferentes e ambos estão certos — WORKFLOWS.md §10
define o funil como "contagem por estágio no período" e a conversão como "ganhos / total
criadas", enquanto BUSINESS_RULES.md §5 calcula receita com `closedAt BETWEEN period`. São
perguntas distintas: uma proposta criada em julho e ganha em agosto é receita de agosto e
funil de julho. Deixar isso implícito produziria o pior resultado possível — números que
parecem inconsistentes sem que ninguém saiba por quê. Documentado no cabeçalho do
repositório, em API_CONTRACTS.md §5 e coberto por teste (a mesma proposta aparece numa
janela e não na outra).
**Impacto:** api, ui. A tela de Conversão deve rotular "receita do período" como receita
**fechada** no período.

### D-021: Timestamps de `proposals` são formatados como UTC no SQL, não no driver
**Decisão:** onde uma data de `proposals` vira valor de resposta (hoje
`PipelineSnapshot.oldestProposal.daysOpen`), o SELECT usa
`to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')` em vez de devolver a coluna crua.
**Motivo:** as colunas são `TIMESTAMP` **sem** timezone guardando UTC. Devolvidas como
`Date`, o driver as interpreta no fuso da máquina — numa máquina em UTC-3, `daysOpen` saía
com um dia a menos (detectado por teste, não por revisão). Comparações de período não têm
esse problema porque acontecem dentro do banco; só a travessia para o JavaScript tem.
**Impacto:** api. Vale para qualquer service que derive número a partir de timestamp:
comparar no banco, e formatar como UTC quando a data precisar sair.

### D-022: `TeamReport` acrescentado a `shared/types/analytics.types.ts`
**Decisão:** `TeamReport` e `TeamMemberPerformance` foram adicionados aos tipos
compartilhados, junto com o endpoint `GET /analytics/team` em API_CONTRACTS.md §5.
**Motivo:** `SERVICES.md` §9 declara `getTeamPerformance(ctx, period): Promise<TeamReport>`,
mas `TeamReport` não existia em `@crm-lab/shared` — e CLAUDE.md proíbe redeclarar shape de
API localmente. O tipo foi criado onde os outros do domínio já moram, no mesmo commit do
doc.
**Impacto:** api, ui. A tabela "desempenho por atendente" de PAGES.md §8 tem contrato.

---

## 2026-08-23 — Decisões do domínio Propostas / Aprovações / Chat interno (Agent-API-Proposals)

### D-041: `rejectionReason` deriva do audit log, não de uma coluna nova
**Decisão:** `ProposalDetail.rejectionReason` (contrato de `@crm-lab/shared`) é lido do
`audit_logs`: a entrada mais recente com `action = 'reject_proposal_discount'` sobre a
proposta, campo `new_values.rejectionReason`.
**Motivo:** a migração 001 não tem coluna para o motivo da rejeição, e schema é domínio do
Agent-DB. A decisão de rejeitar já é obrigatoriamente auditada (BUSINESS_RULES §9), então o
audit log **é** a origem única do dado (§5: um número, uma origem) — copiá-lo para uma coluna
criaria a segunda fonte que a regra proíbe. A leitura ocorre dentro de `withTenant`, portanto
sob RLS.
**Impacto:** api. Pedido registrado em STATUS.md caso o Agent-DB queira uma coluna dedicada;
o contrato externo não muda se ela existir um dia.

### D-042: Visibilidade de proposta por papel — atendente vê as próprias
**Decisão:** `GET /proposals`, `GET /proposals/:id` e todos os `PATCH` aplicam: atendente
enxerga apenas as propostas que **criou**; gestor e admin, todas do tenant. Proposta fora da
visibilidade responde `NOT_FOUND` (404), nunca `FORBIDDEN`.
**Motivo:** SERVICES.md §2 define exatamente isso para conversas ("atendente só lista as
próprias"), e proposta nasce de uma conversa — visibilidades divergentes deixariam o atendente
ver pelo pipeline o que não vê pela caixa de entrada. Regra de AGENTS.md para contrato
ambíguo: interpretação mais restritiva. 404 em vez de 403 porque 403 confirmaria a existência
(CLAUDE.md regra 8).
**Impacto:** api, ui. `?createdBy=` de outro usuário, pedido por atendente, devolve lista
vazia em vez de erro (não é oráculo de existência).

### D-043: Canais internos padrão são criados sob demanda, de forma idempotente
**Decisão:** `#geral` e `#aprovacoes` são criados na primeira listagem de canais do tenant
(e `createSystemPost` cria o canal alvo se faltar), com `UNIQUE (tenant_id, key)` garantindo
que não dupliquem.
**Motivo:** WORKFLOWS §7 manda criá-los no onboarding do tenant, que ainda não existe como
serviço. Sem isso, o primeiro pedido de aprovação de um tenant novo não teria onde ser
postado — a alçada ficaria sem caixa de entrada. Quando o onboarding existir, ele passa a
criar os canais e este caminho vira um no-op.
**Impacto:** api. Nenhuma mudança de schema nem de contrato.

### D-044: `Channel.unreadCount` nasce 0 até haver estado de leitura
**Decisão:** o campo é servido como `0` para todos os canais.
**Motivo:** não há tabela de leitura por usuário no schema (as 13 tabelas da migração 001 não
incluem marcação de leitura de canal interno), e o campo é obrigatório em `Channel`. Devolver
0 é honesto e estável; inventar um contador derivado de "mensagens desde o login" seria um
número sem origem (BUSINESS_RULES §5).
**Impacto:** api, ui. Pedido registrado em STATUS.md para o Agent-DB.
**SUPERADA por D-068** (Onda 6): a tabela `channel_reads` existe, `unreadCount` passou a ser
derivado de verdade e `POST /internal-chat/channels/:id/read` zera o contador.

### D-045: `DISCOUNT_EXCEEDS_LIMIT` é o bloqueio de `updateDiscount` sobre proposta de terceiro
**Decisão:** criar proposta com desconto acima da alçada **não** é erro — vai para `pending`
(BUSINESS_RULES §2, WORKFLOWS §2). O código `DISCOUNT_EXCEEDS_LIMIT` (403) é emitido quando
alguém tenta elevar, acima da própria alçada, o desconto de uma proposta que **não criou**.
**Motivo:** API_CONTRACTS.md §3 mostra um 403 na criação, enquanto BUSINESS_RULES §2,
WORKFLOWS §2/§3 e SERVICES.md §4 mandam cair em aprovação — três documentos contra um. O
parêntese de API_ERRORS.md ("OU bloqueio em updateDiscount de terceiro") descreve exatamente
o caso que sobra, e é onde o código foi implementado. Sem essa leitura, o pedido de aprovação
de A poderia ser aumentado por B sem passar por alçada nenhuma.
**Impacto:** api, ui. O exemplo de 403 em `POST /proposals` de API_CONTRACTS.md foi corrigido
no mesmo commit.

### D-046: Ninguém aprova a própria proposta — nem admin
**Decisão:** `PATCH /proposals/:id/approve` recusa (`FORBIDDEN`, `details.reason:
"self_approval"`) quando o aprovador é o criador da proposta.
**Motivo:** o doc não cobre o caso; interpretação mais restritiva (AGENTS.md). A alçada é um
controle de terceiro sobre terceiro, como em D-013: auto-aprovação não deixa rastro útil no
audit log (autor e aprovador são a mesma pessoa) e transformaria "acima da alçada" em um
clique a mais. O cenário existe na prática: quem cria dentro da alçada e depois tem a alçada
reduzida acabaria decidindo sobre si mesmo. Rejeitar a própria proposta continua permitido —
rejeitar não concede privilégio.
**Impacto:** api, ui. A UI deve esconder o botão Aprovar na própria proposta; o servidor
recusa de qualquer forma.

### D-047: Proposta `rejected` também não vai ao paciente
**Decisão:** a transição para `orcamento_enviado` é recusada com `PROPOSAL_PENDING_APPROVAL`
(409) tanto para `approvalStatus: "pending"` quanto para `"rejected"`; o erro passa a levar
`details.approvalStatus` para o frontend distinguir os dois.
**Motivo:** WORKFLOWS §3 escreve a regra só para `pending`, mas o mesmo fluxo diz que uma
proposta rejeitada segue para "ajusta desconto e re-submete". Deixar sair uma proposta cujo
desconto foi explicitamente negado anularia a decisão do gestor — o caminho de volta é
`PATCH /discount`, que reavalia a alçada e reaprova sozinho quando cabe.
**Impacto:** api, ui. `details` é aditivo; quem trata só o `code` não muda.

### D-048: Proposta dentro da alçada nasce `approved`, não `none`
**Decisão:** `approvalStatus` é `approved` (com `approvedBy` = o próprio criador e
`approvedAt` preenchido) quando `discount <= user.discountLimit`; `pending` acima disso.
`none` não é escrito pela API — permanece apenas em dados legados/semeados.
**Motivo:** é o pseudocódigo literal de BUSINESS_RULES §2 ("Aprovado automaticamente /
`proposal.approvedBy = user.id` — aprovado por si mesmo") e o que §10 usa como teste de
verdade (`approvalStatus === 'approved'`). Um único valor para "pode enviar" evita que o
frontend precise tratar `none` e `approved` como sinônimos.
**Impacto:** api, ui. O seed usa `none` em propostas históricas; ambos os valores significam
"sem pendência de aprovação" para o frontend.

---

## 2026-08-23 — Decisões do domínio Conversas / Mensagens / WhatsApp (Agent-API-Conversations)

### D-031: A corrida de atribuição é resolvida pela escrita, não por lock otimista
**Decisão:** `assign` usa `UPDATE conversations SET assigned_to = $1 WHERE id = $2 AND
assigned_to IS NULL`. Quem afeta 0 linhas perdeu e recebe
`CONVERSATION_ALREADY_ASSIGNED` (409) com `details: { assignedTo, assignedToName }`.
SERVICES.md §2 sugeria lock otimista por `updated_at`.
**Motivo:** o lock otimista precisa de uma leitura prévia cujo valor pode envelhecer
entre o SELECT e o UPDATE — e `updated_at` é mexido por trigger em qualquer escrita
(tag, status, contador), então versionaria coisas que não são a atribuição. Com a
condição dentro da própria escrita, o banco decide e não existe janela. Coberto por
teste com duas chamadas concorrentes de verdade.
**Impacto:** api. Nenhuma mudança de schema.

### D-032: A identidade do tenant no webhook vem do slug na URL
**Decisão:** o webhook do canal externo é `POST /webhooks/whatsapp/:tenant` (slug ou
uuid), e as credenciais por tenant são servidas por um `WhatsAppCredentialsResolver`
cuja implementação default deriva URL/token/segredo das env vars.
**Motivo:** o webhook chega sem sessão e o schema ainda não tem tabela de canal por
tenant (não existe onde guardar "este número pertence a este laboratório"). Inventar a
tabela violaria a Regra Zero; usar um segredo global sem identificar o tenant seria
pior. O slug na URL identifica o laboratório sem depender de schema novo, e o resolver
isola o ponto que muda quando a tabela existir. A leitura de `tenants` por slug usa
`withoutTenant()` — o mesmo caso do login ("o tenant ainda não é conhecido"); toda
ESCRITA acontece depois, dentro de `withTenant()`.
**Impacto:** api, db (pedido de tabela de canal registrado em STATUS.md), infra
(a URL do webhook configurada na Meta passa a incluir o slug).

### D-033: `handleWebhook` e `handleStatusCallback` devolvem lista
**Decisão:** as duas devolvem array em vez do objeto único de SERVICES.md §11.
**Motivo:** a API da Meta entrega lote — um POST carrega `entry[].changes[].value.
messages[]` com N mensagens. Devolver só a primeira perderia mensagem de paciente,
que é dado que não se recupera. Nenhuma das duas lança: payload malformado devolve
lista vazia, porque o handler responde 200 de qualquer forma (SECURITY.md).
**Impacto:** api. SERVICES.md §11 atualizado no mesmo commit.

### D-034: HMAC calculado sobre o corpo reserializado
**Decisão:** a verificação da assinatura usa `req.rawBody` quando existir e, na falta
dele, `JSON.stringify(req.body)`.
**Motivo:** o kernel aplica `express.json()` globalmente em `createApp`, então o stream
já foi consumido quando a requisição chega ao router do webhook — os bytes originais
não existem mais. `app.ts` é do Agent-Kernel, não deste domínio. Pedido registrado em
STATUS.md para o kernel guardar os bytes via `express.json({ verify })`; quando isso
existir, o código já prefere `rawBody` sem outra mudança. A comparação é
`crypto.timingSafeEqual`, nunca `===`.
**Impacto:** api, kernel. Em produção com a Meta, a reserialização pode divergir do
corpo original — por isso o pedido ao kernel é pré-requisito para ligar o canal real.

### D-035: `GET /conversations/:id` marca a conversa como lida
**Decisão:** abrir o detalhe zera `unreadCount` e passa as mensagens do paciente para
`read`. Existe também `POST /conversations/:id/read` (204), idempotente.
**Motivo:** PAGES.md §2 diz "Ao abrir: markAsRead" e o exemplo de API_CONTRACTS.md §2
mostra o detalhe com `unreadCount: 0` e `status: "read"` enquanto a listagem traz
`unreadCount: 3` — o contrato já descrevia esse efeito. O frontend (Agent-UI-Attendance)
implementou contra essa leitura. O endpoint dedicado cobre quem precisa do efeito sem
carregar 50 mensagens.
**Impacto:** api, ui. `GET` com efeito colateral é deliberado e está documentado.

---

## 2026-08-24 — Decisões de CI/CD e imagens de produção (Agent-Infra-CI)

### D-049: Contexto de build das imagens é a raiz do monorepo
**Decisão:** `backend/Dockerfile` e `frontend/Dockerfile` são construídos com
`context: .` (raiz), nunca com o contexto da própria pasta:
`docker build -f backend/Dockerfile .`.
**Motivo:** os dois workspaces importam `@crm-lab/shared`, e o `package-lock.json` é único
(npm workspaces). Um contexto por pasta não enxergaria `shared/` nem o lock — só restaria
copiar `node_modules` pronto de fora, que é exatamente o que uma imagem reprodutível não pode
fazer. Os `COPY` de `package.json` de todos os workspaces vêm antes do código para que a
camada de `npm ci` só invalide quando o lock mudar.
**Impacto:** infra. `.dockerignore` na raiz mantém `e2e/package.json` no contexto — `npm ci`
falha se um workspace declarado estiver ausente.

### D-050: A imagem do backend empacota um shim de `@crm-lab/shared`
**Decisão:** no estágio de runtime, `node_modules/@crm-lab/shared` deixa de ser o link do
workspace e passa a ser um diretório real apontando para o JS já compilado em
`dist/shared/types/`. O `CMD` é `node dist/backend/src/main.js`.
**Motivo:** dois fatos verificados executando a imagem, não por leitura. (a)
`tsconfig.build.json` usa `rootDir: ".."`, então a saída é `dist/backend/src/**` +
`dist/shared/types/**` — o script `start` de `backend/package.json` (`node dist/main.js`)
aponta para um caminho que não existe. (b) O JS emitido mantém o import bare
`@crm-lab/shared`, que resolve para `shared/types/index.ts`; o Node tenta carregar
TypeScript e morre com `ERR_MODULE_NOT_FOUND .../shared/types/api.types.js`. Sem o shim, a
API compilada simplesmente não sobe. O shim é empacotamento puro — nenhuma linha de
`backend/src`, `shared/` ou `backend/package.json` foi tocada (ownership).
**Impacto:** infra, api. Pedido ao Agent-API/Agent-Kernel: corrigir o script `start` para o
caminho real, ou fazer o build emitir `@crm-lab/shared` como JS resolvível. Enquanto isso,
`npm start` no backend não funciona e a única forma suportada de rodar a API compilada é a
imagem Docker.

### D-051: Mesmo origin em produção — o nginx do frontend faz proxy de `/api` e `/ws`
**Decisão:** a imagem do frontend serve o bundle **e** encaminha `/api/` e `/ws` para
`API_UPSTREAM` (default `http://backend:3000`). Os `ARG` de build default para
`VITE_API_URL=/api/v1` e `VITE_WS_URL=/ws`. No `docker-compose.prod.yml`, backend, Postgres
e Redis não publicam porta nenhuma.
**Motivo:** as variáveis `VITE_*` são inlinadas no bundle em tempo de build — apontá-las para
um host externo fixa a URL da API dentro de um artefato público e obriga a rebuildar a imagem
a cada mudança de domínio, além de exigir CORS e preflight em toda requisição. Caminho
relativo elimina os três problemas de uma vez e reduz a superfície exposta a uma única porta.
**Impacto:** infra. `CORS_ORIGIN` continua obrigatória (o backend valida), mas em operação
normal o browser nunca faz requisição cross-origin.

### D-052: O job de E2E falha de verdade — nada de `continue-on-error`
**Decisão:** o job `e2e` do CI é bloqueante. Se a suíte não passar, o run fica vermelho.
Em caso de falha, publica `playwright-report` (`e2e/playwright-report/` + `e2e/test-results/`)
e o log dos servidores.
**Motivo:** `continue-on-error` num job de E2E produz o pior resultado possível — um check
verde que não afirma nada, e que ninguém percebe estar quebrado até o dia em que importa.
TESTING.md trata a suíte de isolamento como bloqueante de release; o mesmo critério vale para
os fluxos críticos. Se a suíte estiver instável, o caminho é consertá-la ou desabilitá-la
explicitamente — não mascarar o resultado.
**Impacto:** infra, qa. O job usa `NODE_ENV=development` (não `test`: `test` força PGlite em
memória por D-008 e o seed iria para um banco descartável) e sobe API e UI com `npm run dev`,
como `e2e/playwright.config.ts` documenta (`webServer: undefined`).

### D-053: `RefreshResponse` declara `refreshToken` — obrigatório, não opcional
**Decisão:** `shared/types/auth.types.ts` ganha `refreshToken: string` em
`RefreshResponse`. O tipo local `RefreshResult` do `auth.service.ts` foi removido.
**Motivo:** D-014 chamou o campo de "aditivo, portanto opcional" e por isso ele ficou fora
do tipo compartilhado, com o backend contornando por um `interface RefreshResult extends
RefreshResponse` — exatamente o "redeclarar shape de API localmente" que CLAUDE.md proíbe.
A premissa estava errada: a rotação a cada uso é **incondicional**, então `/auth/refresh`
devolve `refreshToken` em 100% das respostas de sucesso. Um campo opcional descreveria uma
resposta que o servidor nunca produz, e deixaria o frontend achar que pode ignorá-lo — e
perder a sessão. A regra "campos novos são opcionais até os dois lados suportarem" vale
durante a transição; os dois lados já suportam desde a Onda 2.
**Impacto:** api, ui. Nenhuma mudança de runtime — o campo já vinha no fio e o frontend já
o consumia (`frontend/src/api/client.ts`). `API_CONTRACTS.md` §1 perdeu a nota de
divergência. D-014 continua válido no mérito; só a nota sobre opcionalidade é superada aqui.

### D-054: A chave do rate limit deriva do Bearer token, não de `req.ctx`
**Decisão:** `rateLimitKey` (em `http/middleware/rate-limit.ts`) verifica a assinatura do
access token da própria requisição e limita por `user:<userId>`; sem token válido, cai em
`ip:<clientIp>`. O middleware continua montado no kernel, antes dos routers.
**Motivo:** a chave anterior lia `req.ctx`, que só existe **depois** de `requireAuth()` — e
`requireAuth` é por rota, montado depois do limitador. O ramo `user:<id>` era código morto:
todo o tráfego autenticado, de todos os tenants, dividia um único balde de 100/min por IP.
Atrás de load balancer ou NAT isso é um laboratório inteiro se autobloqueando; foi o que
derrubou a suíte E2E com 429 em cascata. Aumentar o limite trataria o sintoma e deixaria o
acoplamento IP↔tenant de pé.
Duas alternativas foram descartadas: (a) mover o limitador para depois da autenticação exige
repeti-lo em cada módulo, e a primeira rota que esquecesse ficaria sem limite nenhum;
(b) um `optionalAuth()` que preenchesse `req.ctx` antes do limitador daria contexto válido
de brinde a qualquer rota que esquecesse `requireAuth` — trocaria um bug de disponibilidade
por um de autorização. Por isso `rateLimitKey` lê o token e **não escreve em `req`**.
Token ausente, expirado ou adulterado cai no balde por IP de propósito: se ganhasse balde
próprio, trocar o token a cada requisição seria um bypass trivial do limite.
**Impacto:** api. Rotas públicas (login, refresh, webhook do WhatsApp) seguem por IP, que é
o comportamento desejado para força bruta. `SECURITY.md` "OWASP" continua satisfeito.

### D-055: Mutação de proposta invalida o cache de analytics do tenant inteiro
**Decisão:** `ProposalService.create`, `updateStatus` e `updateDiscount` chamam
`cache.delByPrefix('analytics:<tenantId>:')` depois de gravar. O `ProposalServiceDeps`
ganhou `cache`. O TTL de 5 min (SERVICES.md §9) continua valendo para leitura pura.
**Motivo:** a chave de analytics é `analytics:<tenant>:<escopo>:<relatório>:<período>`, e o
escopo multiplica as entradas. Rodando a aplicação na Onda 5 apareceu o efeito: a visão do
gestor mostrava 622 e a "parcial" do atendente 722 — a parcial de UMA pessoa maior que o
total do laboratório, por até 5 minutos. Não é "dado um pouco atrasado": é um estado que não
existe, e que faz desconfiar do relatório inteiro. Invalidar só a entrada do autor deixaria
a do gestor velha, que é precisamente o bug; por isso o prefixo inteiro — todos os escopos,
relatórios e períodos.
A inconsistência de até 5 min NÃO foi aceita como contrato: o número é o argumento de venda
da tela de conversão, e o custo da invalidação é recalcular na próxima leitura, num caminho
que já é dominado por leitura.
**Impacto:** api. O prefixo carrega o `tenantId`, então `delByPrefix` nunca alcança outro
laboratório (regra 1) — há teste para isso em
`backend/tests/analytics/cache-invalidation.spec.ts`. Falha do cache é registrada no logger e
engolida: a proposta já está gravada e auditada, e o pior caso é voltar ao TTL de 5 min.

### D-056: `npm start` do backend aponta para `dist/backend/src/main.js` e o build emite o shim
**Decisão:** `backend/package.json` passa a ter `"start": "node dist/backend/src/main.js"`, e
`build` roda `tsc -p tsconfig.build.json && npm run build:shared-link`, que escreve
`dist/node_modules/@crm-lab/shared/{package.json,index.js}` reexportando
`../../../shared/types/index.js` (o JS já compilado, dentro do próprio `dist`).
**Motivo:** fecha o pedido registrado em D-050. Com `rootDir: ".."` a saída é
`dist/backend/src/**` + `dist/shared/types/**`, então `node dist/main.js` aponta para um
caminho inexistente; e o JS emitido mantém o import bare `@crm-lab/shared`, que pelo link do
workspace resolve para `shared/types/index.ts` e mata o processo com
`ERR_MODULE_NOT_FOUND .../shared/types/api.types.js`. `tsc` não reescreve especificador bare —
é o Node que precisa achar um JS ali. O shim dentro de `dist/` resolve mais perto que
`node_modules/` da raiz e é auto-contido: o `dist` inteiro pode ser copiado sozinho.
Verificado executando: `npm run build && PORT=3987 npm start` sobe e `GET /health` responde
`{"status":"ok","driver":"pg"}`.
**Impacto:** api, infra. Não conflita com D-050 — o shim da imagem e este apontam para os
mesmos arquivos emitidos; o do `dist` só vence por proximidade. A estratégia de build não
mudou (`rootDir`/`outDir` intactos). O arranjo mais limpo a longo prazo — `shared/` com build
próprio e `exports` condicional, dispensando shim dos dois lados — continua sendo do
Agent-Infra: mexe em `shared/package.json` e no Dockerfile, fora do domínio da API.

### D-057: O IP do cliente vem da cadeia de proxies configurada, nunca do header cru
**Decisão:** `clientIp()` passa a devolver apenas `req.ip` (com fallback para o endereço do
socket) e **não lê mais `X-Forwarded-For`**. Quem decide se o header vale é o Express, via
`app.set('trust proxy', env.trustProxy)`, agora configurado por duas env vars novas
(documentadas em `backend/.env.example`):
- `TRUST_PROXY_HOPS` — quantos proxies reversos nossos ficam na frente. **Default `0` = não
  confia em `X-Forwarded-For` nenhum.**
- `TRUSTED_PROXIES` — lista de IPs/CIDRs confiáveis; se preenchida, vence a contagem.

`app.ts` deixou de fazer `app.set('trust proxy', true)`. A configuração ficou em
`applyTrustProxy()`, exportada para que os testes montem um app com a MESMA regra do real.

**Motivo:** `trust proxy: true` confia em qualquer proxy — na prática, confia no cliente. E
`clientIp()` lia o header cru, então nem isso importava. O IP alimenta **três** controles de
segurança e os três estavam anulados:
1. **Rate limit** — o balde por IP é o que protege as rotas públicas (`/auth/login`,
   `/auth/refresh`, `/webhooks/*`), justamente as que a D-054 deixa fora do ramo por token.
   Com limite 3, 50 requisições variando `X-Forwarded-For: 10.0.0.<i>` passavam todas.
2. **Lockout de login** (o pior) — a chave é `login-failures:<email>:<ip>`. Variando o header,
   cada tentativa ganhava um contador zerado: força bruta ilimitada contra qualquer e-mail,
   contra a política de 5 tentativas / 15 min de `SECURITY.md`.
3. **Audit log** — `ip_address` de `login` gravava o endereço que o atacante escolhesse.

Contar hops a MAIS é o erro perigoso (cada hop excedente é uma posição do header que o
cliente controla), por isso o default é `0` e subir esse número é ato deliberado de deploy.

**Impacto:** api, infra. **PENDÊNCIA PARA O AGENT-INFRA:** `docker-compose.prod.yml` põe
exatamente um nginx na frente do backend (`API_UPSTREAM: http://backend:3000`), então o serviço
`backend` precisa de `TRUST_PROXY_HOPS: 1` no `environment` — arquivo fora do domínio da API.
Sem isso todo o tráfego colapsa no IP do proxy e um laboratório inteiro passa
a dividir um balde — é o cenário da D-050, e a correção é configuração, não voltar a confiar
no header. (Enquanto não for setado o comportamento é seguro, só pessimista.) Regressões em `tests/kernel/client-ip.spec.ts` (header ignorado sem proxy
confiável; com 1 hop vale o último da cadeia), `tests/kernel/rate-limit.spec.ts` (50 requests
variando o header ainda batem no limite de 3) e `tests/auth/login.spec.ts` (lockout dispara
mesmo variando o header; audit log grava o IP da conexão).

### D-058: `RedisCache` de verdade (ioredis) e boot fail-closed quando o Redis não responde
**Decisão:** duas coisas, na ordem:
(a) `RedisCache` deixou de ser stub. Fala Redis de verdade via `ioredis` (dependência nova em
`backend/package.json`): `GET`, `SET ... EX`, `DEL` e `SCAN MATCH <prefixo>* COUNT 100` para
`delByPrefix`. Valores trafegam como JSON; TTL `<= 0` apaga a chave, para casar com a semântica
do `MemoryCache`. A conexão é injetável (`RedisClientLike`), então o comportamento é testado
com um duplo que guarda strings, expira por TTL e responde SCAN por glob — sem subir servidor.
(b) `CacheService` ganhou `ping()`, e `main.ts` chama `verifyCacheReady(cache)` no boot: com
`REDIS_URL` definido e o Redis fora do ar, o processo **morre** com `CacheUnavailableError`
explicando o que fazer. `MemoryCache.ping()` é no-op — dev/CI sem Redis continuam subindo.

**Motivo:** o stub delegava tudo para um `MemoryCache` in-process e emitia **um** `warn`.
`docker-compose.prod.yml` define `REDIS_URL`, então produção rodava no stub. Isso deixa **por
processo** as três coisas que dependem deste cache: o balde do rate limit (com N instâncias o
limite efetivo vira N × 100/min), o contador de lockout de login (N × 5 tentativas) e a
invalidação de analytics da D-055 (o relatório obsoleto sobrevive na instância que não recebeu
a mutação — exatamente o bug que a D-055 existe para matar). Um `warn` que ninguém lê não é
controle de segurança.

A opção "só falhar o boot, sem cliente Redis" foi descartada porque tornaria impossível rodar
mais de uma instância — e o precedente de fail-fast do `env.ts` (recusar segredo fraco em
produção) resolve o silêncio, não o problema de estado compartilhado. Fazer as duas coisas
custa uma dependência e fecha os dois buracos: o cache funciona de verdade, e se não funcionar
ninguém descobre pelo relatório errado três semanas depois.

**Impacto:** api, infra. `REDIS_URL` virou compromisso: definida = Redis tem que estar de pé.
Quem rodava dev com `REDIS_URL` apontando para um Redis inexistente precisa apagar a variável
(o `.env.example` explica). O ambiente de teste ignora `REDIS_URL` como antes (`env.isTest`).
Testes em `tests/kernel/cache.spec.ts`, incluindo o de `delByPrefix` que prova que o SCAN não
encosta em chave de outro tenant (regra 1).

---

## 2026-08-24 — Contrato da Onda 6 (Agent-Docs-Onda6)

Fase 0 do plano `docs/superpowers/plans/2026-08-24-onda-6.md`: paciente como entidade, canais
e operação, e as pendências de doc da Onda 5. Nada de implementação — só contrato.

### D-059: Paciente vira entidade própria; as colunas denormalizadas ficam
**Decisão:** nasce a tabela `patients` (`UNIQUE (tenant_id, phone)`, SCHEMA.md §14) e a coluna
`conversations.patient_id UUID NULL`. As colunas `conversations.patient_name/patient_phone/
patient_email` **permanecem** nesta onda, e **nenhum contrato de `/conversations` muda**.
**Motivo:** a ficha `/patients/:id` (PAGES.md §3) pede cadastro completo editável — e um
cadastro que mora denormalizado em N conversas não tem onde ser editado uma vez só: editar o
nome numa conversa deixaria as outras N-1 com o valor velho, e não existiria linha para
`birth_date`, `document`, `notes` ou o marcador de LGPD. Manter as colunas antigas é o passo 1
da regra dos 3 passos de AGENTS.md (criar novo → migrar dados → remover antigo): remover na
mesma onda em que se cria obrigaria backend, frontend e E2E a mudarem juntos, e qualquer
caminho esquecido viraria erro em produção.
**Impacto:** db, api, ui. `patient_id` é nullable de propósito (linha anterior ao backfill é
legítima). `findOrCreateByPhone` passa a resolver o paciente pelo telefone no mesmo caminho do
webhook, com `ON CONFLICT (tenant_id, phone)` — duas mensagens simultâneas não podem criar dois
pacientes. A remoção das colunas denormalizadas é trabalho de uma onda futura.

### D-060: A ficha do paciente são três chamadas, e as propostas dele saem de `/proposals`
**Decisão:** `GET /patients/:id` devolve **cadastro + contadores** e nada mais. A timeline tem
rota própria (`GET /patients/:id/timeline`, paginada) e as propostas do paciente saem de
`GET /proposals?patientId=<uuid>` — não existe `GET /patients/:id/proposals`. Os três blocos
aplicam o mesmo recorte por papel: atendente enxerga apenas pacientes com ao menos uma conversa
visível a ele (dele ou não atribuída); gestor/admin veem tudo; fora disso, `404`.
**Motivo:** embutir timeline e propostas faria a abertura da ficha carregar centenas de linhas
para mostrar as dez primeiras, e os três blocos têm ciclos de atualização diferentes. Para as
propostas, o filtro reusa de graça o que `/proposals` já tem: visibilidade de D-042, paginação,
ordenação e o shape do item — um endpoint próprio duplicaria as quatro coisas e faria o
`PatientService` ler a tabela `proposals`, de outro domínio (SERVICES.md "Convenções
Transversais"). O recorte por papel na timeline não é detalhe: sem ele, a ficha seria um caminho
lateral para o atendente ler a conversa de outro atendente, contrariando SERVICES.md §2.
**Impacto:** api, ui. Contadores (`conversationCount`, `proposalCount`, `lastInteractionAt`)
são derivados no recorte de quem pergunta — dois usuários podem ver números diferentes na mesma
ficha, e a tela não deve rotulá-los como "total do laboratório". `?patientId=` de paciente
invisível devolve **lista vazia**, não 404 (filtro não é oráculo de existência, como em D-042).

### D-061: Não existe `POST /patients` nem edição de telefone
**Decisão:** o paciente é criado exclusivamente por `findOrCreateByPhone`, no caminho do canal.
`PATCH /patients/:id` recusa `phone` (`VALIDATION_ERROR`), e não há `DELETE`.
**Motivo:** `phone` é a chave de deduplicação `(tenant_id, phone)`; deixá-lo editável permitiria
fundir ou órfãos dois cadastros por digitação, sem nenhum fluxo de merge para consertar. E não
há tela que cadastre paciente fora de uma conversa — um `POST` criaria uma segunda origem para
a mesma entidade, com o risco de dois cadastros do mesmo telefone competindo pela unicidade.
**Impacto:** api, ui. Corrigir um telefone errado é assunto de uma onda futura (exigiria fusão
de cadastros); a UI não oferece o campo.

### D-062: Exportação LGPD é admin e NÃO aplica o recorte por papel
**Decisão:** `GET /patients/:id/export` exige `admin` e devolve o dado completo do titular no
tenant — conversas e propostas que o solicitante não veria pela UI inclusive. Formato JSON com
`Content-Disposition: attachment`; gera audit log `export_patient_data`.
**Motivo:** atender pedido de titular é ato de controlador de dados, não tarefa de atendimento.
Uma exportação filtrada pela visibilidade de quem clicou seria uma resposta **incompleta** a um
pedido legal — pior que negar. A defesa correta é restringir o papel e auditar, não entregar
meia verdade. JSON, e não CSV, porque o dado é aninhado (conversas → mensagens, propostas →
itens) e achatar perderia estrutura.
**Impacto:** api, ui, segurança. Gestor e atendente recebem `403` com
`details.requiredRoles: ["admin"]`. Entram cadastro (inclusive `notes`, que é interno mas é
dado pessoal), conversas, mensagens — inclusive as de sistema — e propostas com itens e total.
Não entram `approvalStatus`, alçadas, quem aprovou/rejeitou, chat interno e audit log: são dados
do laboratório (BUSINESS_RULES §7).

### D-063: Apagamento LGPD é anonimização, não `DELETE`
**Decisão:** `POST /patients/:id/anonymize` (admin, `reason` obrigatório) limpa o cadastro,
troca `phone` por `'anon-' || substring(id::text, 1, 8)`, grava `anonymized_at` e limpa as
cópias denormalizadas em `conversations` — tudo em uma transação. Propostas, itens, mensagens e
audit logs ficam intactos. Idempotente (repetir devolve 200). Depois disso, `PATCH` responde
`409 CONFLICT` com `details.reason: "patient_anonymized"`.
**Motivo:** apagar a linha quebraria o histórico — propostas apontam para conversas que apontam
para o paciente, e o funil e a receita passariam a mentir. Por outro lado, deixar as colunas
denormalizadas de `conversations` intactas tornaria a anonimização decorativa: o nome
continuaria aparecendo na lista do inbox. Por isso o efeito atravessa as duas tabelas enquanto
as denormalizadas existirem (D-059) — é a única escrita do `PatientService` fora da sua tabela,
e está registrada como exceção em SERVICES.md §12. O audit log grava só o `reason`: gravar os
valores antigos seria desfazer a anonimização em outra tabela.
**Impacto:** api, db, ui, segurança. **Limitação conhecida e documentada:** o conteúdo das
mensagens não é reescrito — o texto é registro da conversa, e expurgo de mensagem é a política
de retenção que SECURITY.md "LGPD" deixa como config futura. `patientName` já é anulável em
`Proposal`, então propostas históricas passam a aparecer sem nome, sem quebrar.

> **Emenda (Onda 6, ver D-075).** Duas frases desta decisão estavam erradas por omissão:
> 1. **"audit logs ficam intactos" não vale mais.** `PATCH /patients/:id` grava
>    `oldValues`/`newValues` com nome, e-mail, `birthDate`, CPF e `notes`, e
>    `GET /audit?entityType=patient&entityId=<id>` devolvia tudo em claro **depois** do
>    apagamento — o direito ao esquecimento era reversível por uma rota suportada. Agora a
>    anonimização substitui o **valor** desses campos por `"[ERASED]"` na mesma transação,
>    preservando linha, ação, autor, timestamp e as **chaves**. Detalhe em D-075.
> 2. **`messages.attachment_url` é limpo.** "O conteúdo das mensagens não é reescrito" cobre o
>    TEXTO. A URL do anexo aponta para um arquivo do titular (foto, PDF de exame) e não é
>    conteúdo de conversa em nenhum sentido útil — ela vira `NULL`. O texto continua intacto, e
>    essa continua sendo a limitação declarada.

### D-064: `tenant_channels`, com segredo write-only
**Decisão:** nasce `tenant_channels (tenant_id, channel, phone_number_id, phone_number,
api_token, webhook_secret, is_active, ...)` com `UNIQUE (tenant_id, channel)`. A API **nunca**
devolve `api_token` nem `webhook_secret`: a leitura expressa `apiTokenMasked`
(`'••••••••' + 4 últimos`) e `webhookSecretSet: boolean`. Escrita em três estados: campo ausente
preserva, `null` apaga, string grava; `""` é `VALIDATION_ERROR`.
**Motivo:** fecha o pedido do Agent-API-Conversations (D-024), que hoje deriva credenciais de
env var e identidade de tenant do slug da URL — arranjo que impede dois laboratórios com números
diferentes na mesma instalação. Sobre o mascaramento: um token que volta na resposta vaza por
onde a resposta passar (log de proxy, devtools, cache de query, print de tela em suporte), e
"só para o admin" não resolve nenhum desses. O `webhookSecret` não tem nem prévia de 4
caracteres: ele é curto e assina HMAC, então qualquer pedaço reduz o espaço de busca.
**Impacto:** db, api, ui, segurança. O repositório projeta colunas explicitamente — `SELECT *`
devolvendo a linha ao controller é bug de segurança, não estilo. `update_channel_settings` grava
`"[REDACTED]"` no audit log. `ChannelSettingsService.resolveCredentials` é o único método que lê
o valor em claro, e cai nas env vars quando o laboratório não configurou o canal (dev e CI
continuam subindo sem nenhuma linha na tabela).

### D-065: Distribuição, mensagens automáticas e horário moram em `tenant_settings`
**Decisão:** tabela nova `tenant_settings` (1:1 com `tenants`, `tenant_id` como PK), com
`distribution_mode`, as duas mensagens automáticas e `business_hours JSONB`. **Linha ausente =
defaults**: o `GET` responde `manual`, mensagens desligadas e `America/Sao_Paulo` sem gravar
nada; o primeiro `PATCH` faz `INSERT ... ON CONFLICT`.
**Motivo:** as três alternativas foram pesadas. Em `tenants`: é a tabela raiz, escrita pelo
console da plataforma (identidade, plano, assinatura) e sob RLS por `id` — o `PATCH` de uma tela
de admin de laboratório passaria a escrever na mesma linha que o billing edita, e a policy teria
forma diferente de todas as outras. Em `tenant_channels`: a configuração é do laboratório, não
do canal; duplicaria por canal um valor que é único. Tabela própria com `tenant_id` como PK
**e** chave da policy padrão mantém o mesmo formato das demais 16 tabelas. Não criar a linha no
onboarding evita que o `POST /platform/tenants` ganhe mais um passo transacional para gravar
exatamente os defaults.
**Impacto:** db, api, ui. `business_hours` é JSONB por ser lido inteiro e nunca filtrado por
parte, e é **substituído**, não mesclado por dia — merge por dia tornaria impossível fechar um
dia sem inventar um sentinela.

### D-066: A equipe vem embutida em `GET /settings/channels`, não de `GET /users`
**Decisão:** a resposta traz `team[]` com id, nome, papel e status — **sem e-mail e sem
alçada**, incluindo inativos, ordenado por nome. `GET /users` continua admin-only, inalterado.
**Motivo:** a tela é lida pelo gestor (PAGES.md §10) e `GET /users` é admin. As saídas eram:
alargar `/users` para gestor, o que entregaria e-mail e alçada de todo mundo por causa de uma
lista de nomes; ou servir o recorte mínimo aqui. A segunda é a interpretação mais restritiva
que AGENTS.md manda escolher, e mantém a tela de Usuários & Permissões como o único lugar que
governa papel e alçada.
**Impacto:** api, ui. Se a tela um dia precisar de qualquer campo além destes quatro, o caminho
é `GET /users` (e a discussão de papel volta), não engordar `team`.

### D-067: `/operations/overview` é UM endpoint, não três
**Decisão:** fila, carga por atendente e decisões pendentes vêm de uma única rota
(`GET /operations/overview`, gestor+), com `generatedAt` e sem cache.
**Motivo:** os três blocos são o retrato do mesmo instante e saem das mesmas duas tabelas.
Três rotas triplicariam o polling e permitiriam a tela mostrar uma fila de 14:03 ao lado de uma
carga de 14:05 — a incoerência que BUSINESS_RULES §5 existe para evitar, e que aqui seria
visível ao gestor (a soma da carga não bateria com a fila). Sem cache porque é um painel de
"agora": 5 minutos de TTL mostrariam uma fila que já não existe.
**Impacto:** api, ui. Tudo é derivado de `conversations` e `proposals` — nenhuma tabela nova.
"Em espera" é definido como `unread_count > 0`, deliberadamente o mesmo número do badge do
inbox: derivá-lo de "a última mensagem é do paciente" criaria uma segunda definição de
"esperando resposta" no mesmo produto. Os tempos saem em **segundos**, calculados no SQL em UTC
(`EXTRACT(EPOCH FROM (NOW() - COALESCE(last_message_at, created_at)))::int`) — subtrair datas em
JavaScript reintroduziria o defeito de fuso de D-021.

### D-068: `channel_reads` e `POST /internal-chat/channels/:id/read` (supera D-044)
**Decisão:** nasce `channel_reads (tenant_id, channel_id, user_id, last_read_at)`, PK
`(channel_id, user_id)`. `Channel.unreadCount` passa a ser derivado dela — mensagens com
`created_at > last_read_at` cujo `sender_id` não é o do usuário — e `Channel` ganha
`lastReadAt`. `POST /internal-chat/channels/:id/read` devolve `204` e é idempotente.
**Motivo:** D-044 servia `0` fixo por não haver tabela de leitura, o que produziu o defeito D5
da Onda 5: o badge subia e nunca descia. Contar "mensagens desde o login" seria número sem
origem (BUSINESS_RULES §5); a origem correta é o estado de leitura por usuário. O `unreadCount`
continua **derivado**, nunca materializado — contador incrementado é a segunda origem que a
regra proíbe. Mensagem de sistema conta de propósito: o pedido de aprovação em `#aprovacoes` é
o que mais precisa piscar. Mensagem do próprio autor nunca conta.
**Impacto:** db, api, ui. `listMessages` **não** marca como lido — ler página antiga do
histórico não é ter visto a mensagem nova. É a diferença deliberada para `GET /conversations/:id`
(D-035), onde a página 1 é literalmente o fim da conversa. A leitura não gera audit log.

### D-069: No chat interno, `page=1` é a página das mensagens mais recentes
**Decisão:** `GET /internal-chat/channels/:id/messages` pagina **do fim**: `page=1` cobre as
mensagens mais recentes, com os itens em ordem cronológica crescente dentro da página; `page=2`
é o bloco anterior. O `OFFSET` é `max(0, total - page * limit)`.
**Motivo:** a implementação da Onda 5 fatiava do começo (`created_at ASC` + `OFFSET` a partir da
primeira mensagem), então abrir um canal no estado útil custava **dois** requests: um só para
descobrir `totalPages` e outro para buscar a última página. Um chat abre no fim. A alternativa
seria cursor (`before=<id>`), mais correto sob escrita concorrente, mas mudaria o shape de
`pagination` só nesta rota e exigiria uma segunda convenção de paginação no projeto — e
`GET /conversations/:id` já documenta exatamente esta ("`page=1` é a página mais recente"). A
consistência interna venceu.
**Impacto:** api, ui. A última página (a mais antiga) pode vir com menos itens que `limit`;
a página 1 vem cheia sempre que houver mensagens suficientes. `totalPages` continua
`ceil(total / limit)`. Quem implementa segue esta regra — o `fetchTail` de dois requests some.

### D-070: Regra de envelope — listagem tem chave nomeada, recurso único viaja cru
**Decisão:** três formas, sem quarta. Listagem: chave nomeada no plural + `pagination` (D-009).
Recurso único (GET, POST ou PATCH): o objeto **cru**. Resposta composta (mais de um recurso, ou
recurso + meta): uma chave por parte. Sem corpo: `204`.
**Motivo:** a Onda 5 terminou com duas convenções convivendo (defeito D8): `POST
/platform/tenants` devolvia `{ tenant }` enquanto `POST /users` e
`POST /internal-chat/.../messages` devolviam o objeto cru. Duas formas para o mesmo caso obrigam
quem escreve cliente a consultar o doc endpoint a endpoint. A maioria esmagadora dos endpoints
já era crua, então essa é a regra que muda menos código; e envelopar um recurso único só
acrescenta um nível para desembrulhar, sem carregar informação nenhuma.
**Impacto:** api, ui. **Muda exatamente um endpoint:** `POST /platform/tenants` passa a
devolver `TenantSummary` cru, e `CreateTenantResponse` (`shared/types/platform.types.ts`) virou
alias de `TenantSummary`. Dono da correção: **Agent-API-Fixes** (controller) + o cliente
`frontend/src/api/platform.ts`. **Exceção explícita registrada:** `GET`/`PATCH
/themes/current` continuam em `{ theme }`, porque o mesmo objeto viaja aninhado em
`tenant.theme` no login e desembrulhar aqui criaria duas formas do mesmo dado no bootstrap, sem
ganho.
**Varredura completa (Onda 6):** as demais formas fora das tres regras estao registradas na
tabela de excecoes de `API_CONTRACTS.md` §"Excecao explicita, registrada" — as projecoes
parciais de `PATCH /proposals/:id/{status,discount,approve,reject}` (devolvem so o que a
operacao mudou; o recurso inteiro sai em `GET /proposals/:id`) e o ACK `{ received: true }` do
webhook da Meta (nao e recurso). Na mesma varredura o campo `message` em pt-BR saiu de
`/approve` e `/reject`: texto de interface e do frontend (i18n), e `approvalStatus` ja carrega
a informacao. Fora dessas linhas, qualquer envelope de recurso unico e bug de contrato.

### D-071: `proposal_items.position INT NOT NULL DEFAULT 0`
**Decisão:** a coluna entra na migração 003; o `INSERT` grava o índice do item no array do
request, e toda leitura ordena por `position ASC, created_at ASC`.
**Motivo:** fecha o pedido do Agent-API-Proposals em STATUS.md. Hoje a ordem em que o atendente
montou o orçamento é preservada deslocando `created_at` em 1 microssegundo por item, porque o
desempate por `id` (UUID aleatório) embaralhava a lista. Isso é uma coluna de tempo sendo usada
como coluna de ordem: qualquer reprocessamento, importação ou migração que normalize timestamps
embaralha o orçamento, e o defeito só aparece na tela do paciente.
**Impacto:** db, api. `DEFAULT 0` torna a migração compatível com o dado existente — nenhum
backfill é obrigatório, e o segundo critério (`created_at`) mantém as propostas antigas na ordem
atual. Sem mudança de contrato externo: `ProposalItem` já é um array ordenado.

### D-072: Paciente nasce junto da conversa; nome do canal preenche, nunca sobrescreve
**Decisão:** `ConversationRepository.findOrCreateByPhone` passa a criar/reaproveitar a linha de
`patients` e a gravar `conversations.patient_id` na **mesma transação** (funcao de repositorio sobre
a `DbTx` ja aberta, nao chamada de service — transacao nao aninha, D-008). Tres regras sobre o nome
que vem do perfil do canal: (1) **nunca sobrescreve** nome ja cadastrado; (2) **preenche** quando o
cadastro esta sem nome (`COALESCE(p.name, EXCLUDED.name)`); (3) **paciente anonimizado nao volta a
existir** — a anonimizacao (D-063) troca o telefone por `anon-<id>`, entao o `ON CONFLICT
(tenant_id, phone)` de um numero real nunca alcanca a linha morta e o contato seguinte cria cadastro
novo.
**Motivo:** ate aqui **so o backfill da migracao 003** preenchia `conversations.patient_id`. Todo
paciente que chegasse pelo webhook depois da Onda 6 nasceria com `patient_id NULL` e ficaria
invisivel na Ficha do Paciente — um defeito que funciona na demo e morre em producao. Quanto ao
nome: o cadastro e editado pelo atendente, enquanto o nome do perfil do WhatsApp e apelido escolhido
por terceiro ("Jhow 🔥") e nao pode vencer o dado de negocio.
**Impacto:** api, db. Consequencia aceita e desejada: o historico anterior ao pedido de apagamento
**nao** e reanexado ao cadastro novo — e exatamente o que "direito ao esquecimento" significa. O
`CASE WHEN p.anonymized_at IS NOT NULL` no upsert e cinto de seguranca caso alguem, no futuro,
anonimize sem embaralhar o telefone. Bug pre-existente corrigido no caminho: o upsert usava CTE com
`JOIN` de volta e a parte principal da query enxerga o snapshot anterior ao statement, entao
**nenhum paciente novo era retornado** — so o caminho `DO UPDATE` funcionava. O metodo ainda nao
tinha consumidor, por isso ninguem tinha visto.

### D-073: Credenciais de canal saem da tabela, com fallback campo a campo para env var
**Decisão:** `WhatsAppCredentialsResolver` le `tenant_channels` via
`ChannelSettingsService.resolveCredentials`, caindo nas env vars **campo a campo** (linha ausente ou
coluna nula). `apiUrl` continua so em env var. Segredo de webhook vazio continua recusando tudo.
**Motivo:** fecha o D-024, que registrava a ausencia de tabela de canal por tenant como divida. O
fallback e campo a campo, e nao "linha existe ⇒ ignora env", porque um laboratorio pode ter
conectado o numero sem ainda ter girado o segredo do webhook — e um ambiente ja configurado nao pode
quebrar no deploy desta onda.
**Impacto:** api, infra. `apiUrl` fica fora porque e endereco da API do canal (e decide driver mock
x real), nao credencial do laboratorio.

> **Emenda (Onda 6): o fallback distingue "nunca configurou" de "revogou".** Como escrito, o
> fallback campo a campo tornava **inócuo** o `null` do contrato: `{"webhookSecret": null}` apaga a
> coluna e a resposta volta `webhookSecretSet: false` — mas o resolver então devolvia
> `WHATSAPP_WEBHOOK_SECRET`, que é **um valor para a instalação inteira**. Quem conhecesse esse
> segredo (operador de infra, um `.env` vazado, outro laboratório da mesma instalação) assinaria
> webhook válido para **todo** tenant que ainda não tivesse girado o próprio — e o slug vai na
> URL, que é pública. Isso é escrita cross-tenant em `messages`/`conversations`/`patients`. O
> mesmo valia para `apiToken: null`, que devolvia o envio ao número global.
>
> A coluna passa a ter **três** estados, e o fallback só vale para o primeiro:
>
> | coluna | significado | resolver |
> |--------|-------------|----------|
> | `NULL` | o laboratório nunca configurou | **cai na env var** (dev, CI e o ambiente que já rodava só com env var continuam funcionando) |
> | `''`   | o laboratório **revogou** (`null` no PATCH) | **sem fallback**: o webhook recusa tudo e o envio recusa sair |
> | texto  | o valor (cifrado em repouso, D-076) | usa o valor do laboratório |
>
> A sentinela é string vazia — e não uma coluna nova — porque `''` já era o valor que a leitura
> da tela tratava como "não configurado" (`webhook_secret <> ''`): o contrato de §6 não muda, a
> tela não vê diferença entre os dois primeiros estados e nenhuma migração é necessária. `''`
> nunca é cifrado: é estado, não segredo.

### D-079: `patientId` entra no contrato de conversa (campo opcional, não reabre a D-059)
**Decisão:** `Conversation` (e portanto `ConversationDetail`) ganha `patientId: string | null`,
mapeado de `conversations.patient_id` em `toConversation`. A Ficha do Paciente passa a ter porta de
entrada no produto: coluna 3 do Atendimento (PAGES.md §2), fila da Gestão da Operação (§10, via
`QueueItem.patientId`, que já existia na resposta e era descartado) e a busca de pacientes do inbox,
que passa a consumir `GET /patients` (PAGES.md §2/§3). Onde `patientId` é `null` o link **não é
renderizado** — não é link quebrado nem botão desabilitado sem explicação.
**Motivo:** a D-059 congelou `/conversations` para não quebrar cliente existente, e a leitura estrita
disso deixou `/patients/:id` sem nenhum caminho de navegação: as únicas ocorrências da rota eram a
declaração e o registro de permissão, e `patientsApi.list` não tinha chamador nenhum. Um atendente
logado não conseguia abrir a ficha de ninguém — o E2E não pegava porque entrava por URL direta.
Acrescentar campo **opcional** é backward compatible e é o padrão do projeto (AGENTS.md: "campos
novos são sempre opcionais até ambos os lados suportarem"): quem não conhece `patientId` ignora, e
nada do que já existia mudou de forma ou de significado. Os denormalizados `patientName`/
`patientPhone` continuam sendo o que a lista exibe — `patientId` serve para navegar, não para
mostrar.
**Impacto:** api, ui, docs. `GET /conversations` e `GET /conversations/:id` passam a devolver mais um
campo (API_CONTRACTS.md §2). Multitenant e recorte por papel valem para o link: `patientId` só chega
em conversa que o solicitante já enxerga, e `GET /patients/:id` reaplica o recorte de D-060 (404,
nunca 403) — o link nunca revela paciente que o usuário não poderia ver por outro caminho.

### D-077: `/operations/overview` não pagina as decisões pendentes — `pagination` é só o "quantas ficaram de fora"
**Decisão:** o contrato deixa de prometer paginação incremental em `pendingDecisions`.
`OperationOverviewQuery` continua com `queueLimit`/`decisionsLimit` e **nada mais**;
`pendingDecisions.pagination` continua sendo o `PaginationMeta` padrão, mas descrevendo sempre
`page: 1`. Quem precisa da lista completa e paginável vai para `GET /proposals` filtrado por
aprovação pendente.
**Motivo:** o shape e a implementação já diziam isso (`operation.service.ts` fixa `page: 1`; não
existe `decisionsPage` para receber). O texto de API_CONTRACTS §7 justificava o campo com "para
a tela paginar a lista de decisões sem recarregar a fila" — algo que este endpoint **não pode**
entregar: a resposta é um retrato único do mesmo instante (D-067), então pedir a página 2 das
decisões refaz fila e carga junto. Acrescentar o parâmetro seria implementar uma paginação que
recarrega tudo a cada página para uma lista que, por definição de fila de decisão, é curta —
custo real por um ganho imaginário. Corrigir o texto é a opção honesta.
**Impacto:** docs (API_CONTRACTS §7). Nenhuma mudança de código nem de shape: `pagination`
segue no `OperationPendingDecisions` porque `total`/`totalPages` são o que a tela usa para
oferecer o "ver todas". Endpoint novo que recortar lista sem paginar de verdade documenta isso
explicitamente, como aqui.

### D-078: `TimeZone=UTC` fixado na conexão, e aritmética de tempo explícita em UTC
**Decisão:** duas travas, de propósito. (1) `PgDriver` abre o pool com
`options: '-c timezone=UTC'`, fixando o `TimeZone` da sessão do banco. (2) toda aritmética entre
`NOW()` e coluna `TIMESTAMP` sem fuso usa **`NOW() AT TIME ZONE 'UTC'`**, não `NOW()` cru —
hoje as duas ocorrências em `operation.repository.ts` (espera da fila e espera da decisão).
**Motivo:** defeito **provado**, não suspeitado. `last_message_at`, `created_at` e afins são
`TIMESTAMP` **sem** fuso, gravados em UTC; `NOW()` é `timestamptz`. Subtrair um do outro faz o
Postgres converter a coluna pelo `TimeZone` da **sessão**, e nada fixava esse fuso: nem o
`docker-compose.yml`, nem o driver. Sondagem em PGlite (Postgres 16), mesma linha, mesmo
instante:
```
TimeZone=UTC                -> EXTRACT(EPOCH FROM (NOW() - ts))::int =      0
TimeZone=America/Sao_Paulo  -> EXTRACT(EPOCH FROM (NOW() - ts))::int = -10800
```
E com o cenário real da tela, sob `America/Sao_Paulo`, a espera de 3 h da fila voltava como
`0` s. Hoje passa despercebido só porque a imagem oficial do Postgres roda em UTC — num servidor
em `America/Sao_Paulo` a Gestão da Operação mentiria em horas. É o mesmo defeito que D-021
registrou, reaparecendo por outro caminho.
**Impacto:** api, infra. Fixar o fuso na conexão elimina a classe inteira de bug e custa uma
linha; a aritmética explícita é o cinto que continua segurando se alguém trocar o driver ou
apontar para um pool externo que não passe `options`. `generatedAt` já era imune
(`to_char(NOW() AT TIME ZONE 'UTC', ...)`) e segue igual. Regressão coberta por
`tests/operation/operation-overview.spec.ts` → "esperas nao mudam com o TimeZone da sessao do
banco", que faz `SET TimeZone='America/Sao_Paulo'` antes de ler o retrato. Query nova que
subtrai `NOW()` de coluna `TIMESTAMP` escreve `AT TIME ZONE 'UTC'` — não é estilo.

### D-074: `isActive: false` desliga o canal nos DOIS sentidos
**Decisão:** `tenant_channels.is_active` passa a valer para valer. `false` significa: (1) o
webhook do tenant é **recusado** — antes do HMAC, sem tocar no banco, com a mesma resposta
`200 {received:true}` de todos os outros caminhos; (2) `WhatsAppService.send` **lança antes de
enfileirar**, e o `MessageService` reflete isso como `status: failed` + `MESSAGE_SEND_FAILED`
(502). Linha ausente na tabela = canal ligado (o ambiente só-env-var não muda).
**Motivo:** `isActive: false` é o **único** desligamento que o contrato oferece —
API_CONTRACTS.md §6 diz literalmente "não existe remoção de canal nesta rota; desligar é
`isActive: false`". Ele não fazia nada: a tela mostrava o canal inativo e o webhook com HMAC
válido continuava criando paciente + conversa + mensagem, enquanto o envio continuava saindo
pelo token guardado. É o gesto que um admin faz **justamente quando descobre que o token
vazou** — o momento em que um controle decorativo é pior que controle nenhum, porque ele
acredita ter contido o incidente. Recusar antes do HMAC (e não depois) é de propósito: canal
desligado não chega nem a usar o segredo.
**Impacto:** api, segurança. A resposta do webhook continua invariável — desligado, ligado,
tenant inexistente e assinatura errada respondem a mesma coisa, senão a rota vira oráculo de
enumeração. O envio falha **rápido**: a fila não tenta 3 vezes o que não é falha transitória.
Religar é `isActive: true` — o kill switch não é via de mão única.

### D-075: o apagamento LGPD alcança o audit log e o anexo
**Decisão:** `PatientRepository.anonymize` passa a fazer, na **mesma transação**, mais duas
coisas além do cadastro e das cópias denormalizadas: (3) `messages.attachment_url = NULL` nas
mensagens das conversas do titular; (4) em `audit_logs` com
`entity_type = 'patient' AND entity_id = <id>`, o **valor** de cada chave de
`old_values`/`new_values` vira `"[ERASED]"`. Linha, `action`, `user_id`, `timestamp`,
`ip_address` e as **chaves** dos objetos permanecem. É a **única** escrita não-append de
`audit_logs` no projeto, vive em `auditRepo.eraseEntityValues` e **nenhum controller a
alcança** — só a transação de anonimização.
**Motivo:** `PATCH /patients/:id` grava o valor anterior e o novo de cada campo alterado, o que
inclui `document` (CPF), `name`, `email`, `birthDate` e `notes`. Com o audit log intacto,
`GET /api/v1/audit?entityType=patient&entityId=<id>` — rota suportada, admin — devolvia a
ficha "apagada" inteira em claro. O produto prometia apagamento e não apagava, e a promessa é
jurídica. A saída **não** é apagar a linha de auditoria: auditoria existe para provar **que** a
edição aconteceu, e isso continua provado (quem, quando, de onde, qual campo). O que ela não
precisa guardar depois do pedido do titular é o **valor** do dado pessoal. Manter as chaves é o
que separa "auditoria com o dado redigido" de "auditoria destruída".
**Impacto:** api, db, segurança, LGPD. Emenda D-063 (ver lá). O escopo é **por entidade**:
apagar o titular X não toca na auditoria do titular Y nem em `entity_type` diferente de
`patient`. Idempotente (`"[ERASED]"` reescrito continua `"[ERASED]"`). SECURITY.md "Auditoria"
passa a dizer "append-only, com uma exceção nomeada" em vez de "nunca editável" — a regra que
não admite exceção é a de **não haver DELETE**, e essa continua valendo.

### D-076: credencial de canal é cifrada em repouso, com chave em env var
**Decisão:** `tenant_channels.api_token` e `tenant_channels.webhook_secret` são gravados
cifrados com **AES-256-GCM** (`backend/src/lib/secret-box.ts`), com chave derivada de
`CHANNEL_SECRET_KEY`. A env var é **obrigatória em `NODE_ENV=production`** (mínimo 32
caracteres, validada em `env.ts`: sem ela o processo não sobe) e **opcional em dev/CI**, onde o
valor é gravado em claro. A leitura aceita os dois formatos, então a migração do dado existente
é preguiçosa — acontece na próxima escrita. Nenhuma coluna nova.
**Motivo:** SECURITY.md dizia "segredos só em env vars" e o precedente do projeto é
`refresh_tokens`, guardado **hasheado** (SCHEMA.md §14) — mas estes dois valores precisam
voltar em claro (o token vai no `Authorization` da API do canal; o segredo assina o HMAC), então
hash não serve. Aceitar o risco foi considerado e recusado: o ativo em jogo não é só leitura. O
`webhook_secret` é **permissão de escrita** — quem o tem injeta mensagem de paciente em nome do
laboratório —, o dump é multitenant (um backup entrega **todos** os laboratórios de uma vez) e
backup é justamente o artefato que mais circula fora do perímetro do banco. Cifrar com uma chave
que **não mora no banco** faz o dump sozinho não bastar, e essa é a diferença que importa.
**Impacto:** api, infra, segurança. **Exige do ambiente:** `CHANNEL_SECRET_KEY` no `.env` de
produção (já em `.env.example` e em `docker-compose.prod.yml`, que também recusa subir sem
ela); **trocar a chave invalida as credenciais gravadas** — os laboratórios precisam reconectar
o canal, e não há rotação automática (dívida assumida). Consequência de projeto:
`apiTokenMasked` não sai mais de `RIGHT(api_token, 4)` no SQL — `RIGHT` sobre ciphertext seria
mentira — e é montado no repositório, depois de decifrar; a fronteira de D-064 continua sendo o
repositório, mudou de camada e não de lugar. **Risco residual aceito e declarado:** quem tem o
dump **e** a env var lê tudo; a chave é única para a instalação (não por tenant); e a cifra não
protege contra um backend comprometido em execução — ele precisa dos valores em claro para
operar.

### D-080: o catálogo do orçamento é seletor — busca server-side + carga incremental, não `Pagination`
**Decisão:** a coluna de catálogo de `/budget/new` (`CatalogSegments`) alcança o catálogo inteiro por
**busca server-side + carga incremental** (`useInfiniteQuery` via `useExamListInfinite`, botão
`Carregar mais`, rodapé `N de M exames`), e **não** pelo componente `Pagination` numerado que
`/proposals` e `/catalog` usam. A página **não** vai para a URL nesta tela. Chave de cache própria,
`queryKeys.examsInfinite` (`['exams','infinite',filtros]`), dentro do escopo `['exams']`.
**Motivo:** a tela renderizava `useExamList(...).exams` com `limit: 50` — uma página só. Laboratório
com mais de 50 exames ativos **não conseguia montar orçamento** com os demais: eles não eram
alcançáveis por gesto nenhum da tela. É a D7 da Onda 5, fechada nas duas telas listadas e não aqui,
porque ninguém olhou para o seletor; o E2E não pegava porque o seed tem 14 exames.
A forma é diferente das outras duas porque o problema é diferente. `/proposals` e `/catalog` são
**tabelas**, onde trocar de página é o gesto esperado e "a página" é estado compartilhável (por isso
mora na URL). Isto é um **seletor**: o usuário monta um carrinho na coluna da direita enquanto
procura na esquerda, e substituir o conteúdo da lista sob ele tiraria da tela o que ele acabou de
ver sem devolver nada em troca — ninguém quer "voltar à linha 47" de um seletor, quer achar um
exame. Acumular páginas preserva o que já foi lido; a busca, que o backend já implementa
(`GET /exams?search=`, API_CONTRACTS §4, dobra de caixa e acento no repositório), recorta o catálogo
inteiro no banco, não as linhas carregadas. As duas juntas cobrem os dois modos de procurar: sei o
nome (busco) e não sei (rolo).
Chave separada porque `useInfiniteQuery` guarda `{ pages, pageParams }`, shape incompatível com o
`ListExamsResponse` de `useExamList`; mantida sob `['exams']` para que `queryScopes.exams` continue
invalidando as duas de uma vez quando o catálogo muda.
**Impacto:** ui, docs. Nenhuma mudança de contrato: `page`/`limit`/`search` de `GET /exams` já
existiam e o backend não muda. `PAGES.md §4` passa a fixar a forma. `Pagination` continua sendo o
padrão de **tabela** — esta decisão não o enfraquece, delimita onde ele se aplica. E2E:
`flow-12-pagination.spec.ts` prova o alcance com um recorte de 55 exames (maior que o `limit: 50`
antigo de propósito — um lote menor passaria com o defeito).

---

## 2026-08-30 — Contrato da Onda 7 (Agent-Docs-Onda7)

Fase 0 do plano `docs/superpowers/plans/2026-08-30-onda-7.md`: convênios/TUSS no catálogo,
conexão WhatsApp por QR (Evolution API) e fechamento de pendências. Nada de implementação — só
contrato. Fonte: `docs/superpowers/specs/2026-08-30-onda-7-design.md` (aprovado pelo lead
técnico em 2026-08-30).

### D-081: Código TUSS/AMB nulo nunca é inventado
**Decisão:** `exam_catalog.tuss_code` e `exam_catalog.amb_code` (SCHEMA.md §7) são `NULL` para
todo exame cujo código não foi confirmado pela pesquisa registrada no spec da Onda 7 (Apêndice
B). Nenhum código é adivinhado por padrão de nomenclatura, proximidade textual ou "parece
certo". O mesmo vale para `insurances.ans_code`: convênio sem registro ANS confirmado (a
maioria dos regionais) fica `NULL`, nunca um código de outro convênio ou um placeholder.
**Motivo:** TUSS é código regulatório usado na guia SP/SADT de faturamento de convênio — um
código errado não é um dado incompleto, é uma **guia rejeitada ou uma cobrança sobre o
procedimento errado**. A tentação de inferir por proximidade (ex.: preencher hormônios pelos
`40712xxx` de radioimunoensaio legado, que aparecem em tabelas antigas, em vez dos `40316xxx`
vigentes) produziria dado com aparência de certo e consequência financeira real. `NULL` é
honesto; um código plausível e errado não é.
**Impacto:** db, api, ui. `POST/PATCH /exams` aceita `tussCode`/`ambCode` como `string | null`
explícito — a tela não pré-preenche esses campos com sugestão nenhuma. O seed do catálogo (~60
dos 106 exames com TUSS confirmado, Onda 7 — Fase 1) documenta caso a caso a fonte da pesquisa;
o restante entra `NULL` com nota, não é lacuna a "resolver depois" por adivinhação.

### D-082: "Particular" é ausência de convênio, não linha de `insurances`
**Decisão:** não existe convênio "Particular" cadastrado em `insurances`. Uma proposta
particular é `proposals.insurance_id = NULL` (SCHEMA.md §5); um exame sem preço de convênio
cadastrado usa `exam_catalog.price_private` via fallback do `ExamCatalogService.resolveActiveByIds`/
`list` (SERVICES.md §5, quarto parâmetro `insuranceId` opcional), nunca uma linha de
`exam_prices` apontando para um convênio fantasma.
**Motivo:** modelar "Particular" como convênio exigiria espelhar `price_private` dentro de
`exam_prices` para manter os dois caminhos consistentes — criando uma **segunda origem** para o
mesmo número (BUSINESS_RULES.md §5, "um número, uma origem"). Toda vez que `price_private`
mudasse, a linha espelhada teria que mudar junto, e um esquecimento divergiria os dois preços
sem nenhum erro visível. `NULL` como sentinela de "sem convênio" já é o padrão do projeto
(BUSINESS_RULES.md §10) e não custa uma tabela.
**Impacto:** db, api, ui. `CreateProposalRequest.insuranceId` é opcional; `null`/ausente = 
particular. O seletor de convênio em `/budget/new` (Onda 7 — Fase 2) tem "Particular" como
opção da UI, não como item vindo de `GET /insurances` — a tela sintetiza a opção, o backend
nunca a serve.

### D-083: Gateway Evolution separado do monolito; versão fixada com fallback documentado
**Decisão:** WhatsApp sem API oficial da Meta usa **Evolution API** como gateway self-hosted,
um serviço próprio no `docker-compose.yml`/`.prod.yml` (nunca lib embutida no backend Express).
A imagem roda com versão **fixada na v2.3.7** — a **última versão sem exigência de ativação de
licença** — e a linha **2.4.x** (que exige ativação gratuita de licença da Evolution Foundation,
com heartbeat a cada ~30 min contra o servidor deles) fica registrada como **fallback**: subir
para 2.4.x é o caminho se v2.3.7 se mostrar insuficiente (bug corrigido só na linha nova,
recurso necessário ausente), aceitando nesse momento a dependência operacional externa que a
v2.3.7 evita hoje. Baileys embutido e WAHA foram avaliados e descartados para este papel.
**Motivo:** entre exigir uma dependência de disponibilidade de terceiro (o servidor de licenças
da Evolution Foundation) de saída e adotá-la só se e quando for necessário, a segunda é mais
conservadora — começar sem essa dependência e subi-la sob demanda documentada é reversível na
direção certa; o inverso (já operar dependente de um serviço externo de terceiro para o WhatsApp
do laboratório continuar funcionando) não seria uma escolha revisitável sem esforço.
Adicionalmente: sessões de WhatsApp são **stateful e de vida longa** (o pareamento sobrevive
entre deploys); o backend Express é stateless e reiniciável por design (D-007) — embutir a
sessão no processo do backend acoplaria o ciclo de vida de dois recursos com requisitos opostos,
e um redeploy de rotina derrubaria conexões pareadas. Gateway separado também isola o efeito de
mudança de protocolo da Meta: quando ela muda, o conserto é trocar a tag da imagem, sem tocar em
uma linha do código do CRM. A versão fixada (em vez de `latest`) evita que uma atualização
automática do gateway mude comportamento sem aviso; o fallback documentado antes de precisar
dele é o que torna a migração de versão uma decisão de infra rápida, não uma investigação sob
pressão no dia em que a v2.3.7 se mostrar insuficiente.
**Impacto:** infra, api, segurança. `EVOLUTION_API_URL`, `EVOLUTION_API_KEY` e
`EVOLUTION_WEBHOOK_TOKEN` são env vars novas, validadas em `env.ts`; ausentes ⇒
`CHANNEL_QR_UNAVAILABLE` (nunca crash no boot). Cada tenant é uma instância nomeada
(`tenant-<tenantId>`) isolada por apikey própria, cifrada com a infra de D-076. Ver a nota de
risco em `docs/architecture/SECURITY.md` (ToS/banimento, dado de saúde no gateway self-hosted).

### D-084: `user.came_online` sai do contrato de WebSocket — execução registrada, não feita nesta onda
**Decisão:** `websocket.types.ts` (`WsEventName`/`WsEventPayloads` de `@crm-lab/shared`) e o
`case` correspondente em `ws.ts` do backend **devem** perder a entrada `user.came_online`. Esta
tarefa (Fase 0, só contrato) **não executa** a remoção — o tipo compartilhado continua com o
campo por enquanto. A remoção de tipo e de código acontece **atomicamente, no mesmo commit**,
numa task de implementação da Fase 2 desta mesma onda (pendência C6 do spec).
**Motivo:** o evento nunca teve emissor — nenhum caminho do backend publica
`user.came_online`, então o contrato descrevia uma notificação que o frontend podia assinar e
nunca receberia (contrato mentiroso). A ordem de execução muda em relação ao texto original do
plano por decisão do coordenador: as 11 tasks da Fase 2 rodam com
`npm run typecheck --workspace backend`/`--workspace frontend` como critério de pronto, e
remover o campo do tipo compartilhado **antes** de remover o `case` que o lê quebraria o
typecheck de toda tarefa que tocar nesses workspaces até a remoção de código acontecer — um
custo desnecessário espalhado por várias tasks paralelas, por uma limpeza que uma tarefa só
resolve num commit. Documentar a decisão agora (Fase 0) e adiar a execução (Fase 2) mantém a
Regra Zero (o contrato final está registrado desde já) sem quebrar o critério de pronto das
tasks intermediárias.
**Impacto:** api, ui, docs. Se presença de usuário voltar a ser feature, o evento retorna junto
com o service que o emite — não como campo solto no tipo. `API_CONTRACTS.md` "WebSocket Events"
(exemplo `socket.on('user.came_online', ...)`) também será atualizado no commit que executa a
remoção, fora do escopo desta Fase 0.

### D-085: `message` de `POST /proposals` sai do contrato — execução registrada, não feita nesta onda
**Decisão:** `CreateProposalResponse.message` (`shared/types/proposal.types.ts`) e a linha
correspondente em `proposal.service.ts`/`proposal.routes.ts` **devem** ser removidas — é a
pendência C7 do spec da Onda 7. Esta tarefa (Fase 0, só contrato) **não executa** a remoção — o
tipo compartilhado continua com o campo opcional por enquanto, como API_CONTRACTS.md §"Envelope
de resposta" já documentava ("é o último texto de UI em pt-BR que sai do backend"). A remoção de
tipo e de código acontece **atomicamente, no mesmo commit**, numa task de implementação da Fase
2 desta mesma onda (`Agent-Fix-Pendencias`).
**Motivo:** o mesmo da D-084, aplicado ao mesmo padrão de campo — texto de interface em pt-BR
vindo do backend é i18n do frontend (D-070), e `approvalStatus` já carrega toda a informação que
`message` descreve em prosa. A ordem de execução muda pela mesma razão da D-084: remover o
campo do tipo compartilhado antes de remover o código que o produz quebraria
`npm run typecheck --workspace backend` de qualquer task da Fase 2 que toque
`proposal.service.ts` antes da limpeza — custo espalhado por tarefas paralelas para uma limpeza
que uma tarefa só resolve num commit.
**Impacto:** api, ui, docs. `API_CONTRACTS.md` §3 (`POST /proposals`) e a nota na seção
"Envelope de resposta" também serão atualizados no commit que executa a remoção, fora do escopo
desta Fase 0.

### D-101: Mensagens diretas (DM) no Chat Interno — get-or-create idempotente, chave canônica e visibilidade por participante
**Decisão:** `internal_channels` ganha `dm_user_a_id`/`dm_user_b_id` (migração
`010_internal_chat_dm.sql`) para registrar os dois participantes de uma DM, com
`CHECK (dm_user_a_id < dm_user_b_id)` — par ordenado canônico, sem depender de parsear a `key`.
A chave da DM segue o padrão `dm:{menorId}:{maiorId}`. `POST /internal-chat/dms {userId}` é
**get-or-create idempotente** (mesmo par sempre devolve o mesmo canal) e responde **200**, não
201 — mesmo precedente de `POST /settings/channels/whatsapp/connect` ("cria ou reaproveita").
O `name` gravado na linha de uma DM **não é exibido**: o nome mostrado é `Channel.otherUserName`,
resolvido por quem pergunta (o outro participante, nunca o próprio). `GET /internal-chat/users`
(diretório de usuários elegíveis a DM) fica sob `/internal-chat`, não sob `/users` — `/users` é
admin-only (tela de gestão), e o diretório de chat precisa ser visível a qualquer membro do
laboratório (attendant/manager/admin).
**Motivo:** uma DM não pode aparecer, nem ser lida/escrita, por quem não é um dos dois
participantes — o filtro de visibilidade (`ch.kind = 'channel' OR ctx.userId IN
(dm_user_a_id, dm_user_b_id)`) estende a regra já existente "recurso de outro tenant →
`NOT_FOUND`, nunca `FORBIDDEN`" (SECURITY.md camada 2) para "recurso do MESMO tenant do qual não
participo → `NOT_FOUND`" — sem essa correção, `findChannelById` (compartilhado por
`listChannels`, `GET/POST .../messages` e `.../read`) devolveria qualquer canal do tenant,
inclusive DM alheia, para quem adivinhasse o id. Reaproveitar `/users` para o diretório
misturaria dois contratos diferentes (gestão administrativa vs. "com quem posso conversar") e
exigiria relaxar `requireRoles('admin')` numa rota já documentada — mais simples e mais seguro
um endpoint novo com escopo próprio.
**Impacto:** api (`GET /internal-chat/users`, `POST /internal-chat/dms` novos;
`Channel.otherUserId`/`otherUserName` novos), db (migração 010 — ver nota de numeração abaixo),
ui (seção "Usuários" na barra lateral do Chat Interno). Migração `010` foi reivindicada por esta
feature; `docs/superpowers/specs/2026-09-08-fusao-crm-fluxolab-design.md` citava
`010_plans_basic_plus.sql` para a Onda 9 (planos basic/plus), mas essa onda ainda não começou a
ser implementada (só existe como spec) — quando começar, sua migração é renumerada para `011`.
Sem WebSocket novo: criar uma DM sem enviar mensagem não notifica o outro lado em tempo real — só
a primeira mensagem, via `internal_chat.new_message` já existente, faz a DM aparecer para ele.

### D-102: Console da plataforma ganha detalhe por tenant — status de canal, admin mínimo e ações administrativas
**Decisão:** `GET /platform/tenants/:id` (novo) devolve `TenantDetail`: o `TenantSummary` de
sempre, mais `channels[]` (projeção de `tenant_channels` limitada a `channel`, `isActive`,
`connectionMode`, `connectedAt` — nunca `phoneNumber`/`apiToken`/`webhookSecret`), `admins[]`
(projeção de `users` limitada a `id`+`email`, **só** `role = 'admin'`, nunca `name` nem
`manager`/`attendant`) e `usage` (agregados: usuários ativos/total, `MAX(last_login_at)`,
propostas e mensagens do mês corrente — mesmo molde de `COUNT(*)` já usado em `billingUsage`).
Duas ações novas: `PATCH /platform/tenants/:id` (troca `isActive` e/ou `subscriptionPlan`, um ou
outro, nunca corpo vazio) e `POST /platform/tenants/:id/users/:userId/reset-password` (gera senha
temporária aleatória, devolvida em texto plano **uma única vez** na resposta, nunca logada; só
aceita `userId` cujo `role` seja `admin` do próprio tenant — `NOT_FOUND` em qualquer outro caso,
mesma regra de "recurso de outro tenant/fora de escopo → 404, nunca 403"). As duas ações são
auditadas (`update_tenant`, `reset_admin_password`) com o mesmo padrão diff-then-audit de
`user.service.ts#update` — `reset_admin_password` nunca grava a senha em `oldValues`/`newValues`.
**Motivo:** o produto vai ser vendido a múltiplos laboratórios no mercado, e quem opera a
plataforma comercialmente precisa saber, por cliente, se a integração de WhatsApp está de pé e
conseguir agir (suspender inadimplente, reativar, trocar plano, resetar acesso de um admin que
perdeu a senha) sem depender de acesso direto ao banco. Isso amplia deliberadamente o invariante
de `platform.service.ts` ("o operador não vê canal nem nome de usuário do laboratório") em dois
pontos mínimos e nomeados — status de canal (sem conteúdo, sem segredo, sem número de telefone) e
e-mail do admin (nunca nome, nunca papel operacional) — porque sem esse mínimo a ação de suporte
(saber qual conta resetar) não é executável. A dúvida se resolve para o lado conservador em tudo
que não está nesta lista: continua proibido projetar `phoneNumber`, qualquer segredo, `name` de
usuário, ou dado de `manager`/`attendant`.
**Impacto:** api (3 rotas novas em `/platform`, todas atrás de `requireRoles('platform_operator')`
já aplicado no router), db (nenhuma migração — só leitura/escrita de colunas existentes em
`tenant_channels`/`users`/`tenants`), ui (nova página de drill-down `platform/tenants/:id`, linha
clicável na listagem existente), docs (`SECURITY.md` "Console de Plataforma",
`API_CONTRACTS.md` §5b, `PAGES.md` §11, comentário de cabeçalho de `platform.service.ts`
atualizados no mesmo commit).

---

### D-103: Numeração sequencial de proposta, POR TENANT — não global
**Decisão:** `proposals` ganha `proposal_number` (`INTEGER NOT NULL`, migração
`011_proposal_number.sql`), único por `(tenant_id, proposal_number)`, gerado em
`ProposalRepository.insertProposal` via `pg_advisory_xact_lock(hashtext(tenant_id))` seguido de
`MAX(proposal_number) + 1`, na MESMA transação do `INSERT` — sem tabela de contador dedicada.
Exposto em `Proposal.proposalNumber` (`API_CONTRACTS.md` §3), formatado na UI como `#000123`
(`formatProposalNumber`, `@crm-lab/shared`).
**Motivo:** o UUID de `id` não é citável por telefone/WhatsApp — o atendente precisa de um
número curto para "orçamento tal" ser rastreável numa ligação ou mensagem. A numeração é POR
TENANT (não uma sequence global) para seguir a mesma convenção do resto do schema (RLS por
`tenant_id`, CLAUDE.md regra 1: nenhum dado de laboratório é compartilhado ou comparável entre
tenants) — o primeiro orçamento de cada laboratório novo começa em 1, e dois laboratórios nunca
competem pelo mesmo contador. A trava é advisory (não uma tabela de contador) porque o volume de
um laboratório não justifica a complexidade extra, e a trava soma no `COMMIT`/`ROLLBACK` da
própria transação sem estado residual.
**Impacto:** db (migração 011: coluna + backfill via `ROW_NUMBER() OVER (PARTITION BY tenant_id
ORDER BY created_at, id)` + índice único), api (`proposalNumber` em `Proposal`/`ProposalDetail`,
somado nos 3 shapes de resposta de `API_CONTRACTS.md` §3), ui (`ProposalCard`, `ProposalModal`
mostram `#000123` em vez do UUID truncado), seeds (`dev.ts`, `e2e.ts`, factory de teste
`createProposal` numeram por tenant também).

### D-104: "Enviar orçamento" avança estágio E entrega mensagem pronta na conversa
**Decisão:** Botão "Enviar orçamento" em `ProposalModal`/`ActionsRow`, visível só quando
`status === 'novo_contato'` (única transição de saída além de `perdido`, `ALLOWED_TRANSITIONS`).
Um clique faz DUAS coisas: `PATCH /proposals/:id/status` para `orcamento_enviado`, e navega para
`/attendance?conversationId=…&draft=…` com o `Composer` já preenchido com
`"Olá! Segue o orçamento nº #000123, no valor de R$ 179,80."` — a pessoa ainda revisa e aperta
"Enviar" no composer; nada sai sozinho.
**Motivo:** o fluxo anterior exigia dois passos manuais desconectados (mudar o estágio pelo
seletor, depois ir até o atendimento e escrever a mensagem do zero) — fácil de esquecer um dos
dois, e sem garantia de que o valor citado na mensagem bate com o total real da proposta. Um
clique que já entrega o texto certo elimina as duas fontes de erro; o composer continua exigindo
confirmação humana antes de qualquer coisa realmente sair pelo WhatsApp.
**Impacto:** ui (`ActionsRow.onSendProposal` novo prop opcional, `Composer.initialValue` novo
prop — seeded no mount, o Composer continua não-controlado depois disso;
`Attendance/index.tsx` lê `conversationId`/`draft` da query string só no mount, via
`useSearchParams`). Nenhuma mudança de contrato de API (a rota `PATCH .../status` já existia).

### D-105: Pipeline aceita voltar UM estágio, e ganha botão "Avançar para X"
**Decisão:** `ALLOWED_TRANSITIONS` (`shared/types/proposal.types.ts`) ganha 3 arestas de volta:
`orcamento_enviado → novo_contato`, `follow_up → orcamento_enviado`,
`negociacao → follow_up`. `ganho`/`perdido` continuam terminais — `ProposalService.updateStatus`
recusa qualquer transição a partir deles (`isTerminal`) ANTES de consultar a matriz, voltar não
reabre proposta fechada. Nova constante `NEXT_STAGE` (`orcamento_enviado → follow_up`,
`follow_up → negociacao`) alimenta um botão "Avançar para X" em `ActionsRow.tsx`, que soma-se
(não substitui) ao seletor "Mudar estágio" já existente — que agora também lista as novas
transições de volta, de graça, por já ler de `ALLOWED_TRANSITIONS`.
**Motivo:** pedido do usuário — o atendente precisa desfazer um "Enviar orçamento" clicado por
engano, ou voltar uma negociação que esfriou para follow-up, sem sair da tela normal do pipeline
(reabrir `ganho`/`perdido` fechados foi discutido e explicitamente descartado — maior escopo,
mexeria em histórico/auditoria/analytics de proposta encerrada). "Avançar para X" existe à parte
de "voltar": um clique cobre o caminho comum sem o atendente precisar abrir o seletor toda vez.
**Impacto:** shared (`ALLOWED_TRANSITIONS`, `NEXT_STAGE` novos em `proposal.types.ts` — backend e
frontend leem da mesma constante, nenhuma mudança de código em `ProposalService.updateStatus`),
ui (`ActionsRow.tsx`: botão novo "Avançar para X"; o Kanban de `Proposals.tsx` também passa a
aceitar arrastar um card pra trás nessas 3 transições, de graça, mesmo mecanismo de
`isTransitionAllowed`), docs (`BUSINESS_RULES.md` §3, `WORKFLOWS.md` §4).

### D-106: `phone` passa a ser editável na Ficha do Paciente (reverte D-061)
**Decisão:** `PATCH /patients/:id` aceita `phone` (string, **nunca** `null` — apagar deixaria o
paciente sem chave de dedupe). O valor é normalizado para o mesmo formato E.164 que o webhook
grava (`+5548999991234`, mesma lógica de `toE164` de `conversation.service.ts`) antes de gravar
e antes de comparar para auditoria. O índice único `(tenant_id, phone)` continua sendo a única
defesa contra duas linhas com o mesmo telefone: tentar salvar um número que já pertence a OUTRO
paciente do tenant devolve `409 CONFLICT` (`details.reason: "phone_already_in_use"`) — a escrita
é recusada, **nunca funde os dois cadastros**.
**Motivo:** pedido do usuário — corrigir um telefone digitado errado no cadastro (ou atualizado
pelo paciente por outro canal) hoje exige recriar o cadastro inteiro, o que D-061 não previa
como fluxo aceitável no dia a dia. A fusão de dois cadastros que hoje têm o MESMO número
continua fora de escopo (seria um fluxo de merge separado); esta mudança só resolve o caso
comum, "consertar um número errado", bloqueando o caso ambíguo com um erro explícito em vez de
implementar merge automático.
**Impacto:** shared (`UpdatePatientRequest.phone` novo em `patient.types.ts`), api
(`updatePatientSchema` aceita `phone`; `PatientService.update` normaliza e traduz violação de
unicidade em `CONFLICT`; `PatientRepository` ganha `isUniqueViolation`, mesmo padrão de
`exam.repository.ts`/`insurance.repository.ts`), ui (`PatientProfileForm.tsx`: campo deixa de
ser `readOnly`, trata `CONFLICT`/`phone_already_in_use` com mensagem própria), docs
(`API_CONTRACTS.md` §2c, `PAGES.md` §3).

### D-107: Botão "Enviar mensagem" na Ficha do Paciente abre o Atendimento
**Decisão:** a Ficha do Paciente (`/patients/:id`) ganha um botão "Enviar mensagem" no cabeçalho.
Ao clicar, chama `POST /conversations` com `{ patientPhone: patient.phone, patientName:
patient.name ?? 'Paciente', patientEmail: patient.email, channel: 'direct' }` — o MESMO
`findOrCreateByPhone` de D-059/D-089 (nenhum endpoint novo): devolve a conversa existente daquele
telefone ou cria uma atribuída a quem clicou. Em seguida navega para
`/attendance?conversationId=<id>`, o mesmo deep-link que "Enviar orçamento" já usa. Erro
`409 CONVERSATION_ALREADY_ASSIGNED` (telefone já tem conversa de OUTRO atendente) vira toast com
o nome de quem está atendendo — não navega, porque abrir uma conversa fora da visibilidade do
usuário devolveria `404` do outro lado.
**Motivo:** pedido do usuário — a ficha era só leitura/edição de cadastro; não havia caminho de
volta para o chat. Reusar `POST /conversations` (em vez de um endpoint novo) evita uma segunda
forma de achar-ou-criar conversa por telefone divergindo da primeira.
**Impacto:** ui (`Patients/Profile.tsx`: botão + mutation; nenhuma mudança de api/schema/backend
— consome contrato já existente), docs (`PAGES.md` §3).

### D-108: Produto único, sem planos na v1 — entitlement por plano fica aditivo, para depois
**Decisão:** a fusão CRM Lab + FluxoLab (Onda 9) não cria `requirePlan`, `PLAN_FEATURES`,
`PLAN_REQUIRED` nem `JwtPayload.plan`. `tenants.subscription_plan` (VARCHAR sem CHECK, default
`starter`) permanece exatamente como está, lido só por `PlatformService` para listar/faturar.
Todo tenant enxerga todas as funcionalidades — o acesso continua governado só por `role`
(`admin`/`manager`/`attendant`), como já era.
**Motivo:** a revisão 2 do spec da fusão (2026-09-12) reverte a divisão `basic`/`plus` desenhada
na revisão 1: entitlement por plano é aditivo por natureza (entra depois como um middleware ao
lado de `requireRoles` + um campo opcional em `route-config`, sem tocar tabela/serviço/tela já
construídos), então adiar não cria dívida técnica — e adiar apaga uma onda inteira (~2-3
agent-days) que não tinha comprador implementado ainda. O texto de §5b de `API_CONTRACTS.md`
sobre entitlement `basic`/`plus` (migração `010_plans_basic_plus.sql`) descreve um desenho que
não foi implementado e não será nesta v1 — a migração `010` real é `010_internal_chat_dm.sql`
(D-101); quando entitlement por plano voltar a ser priorizado, aquele texto precisa ser revisto
por quem o retomar.
**Impacto:** api (nenhuma rota desta onda checa plano), db (nenhuma coluna de plano nova), docs
(esta decisão é a autorização para o restante da Onda 9 não mencionar plano em nenhum contrato).

### D-109: Import de planilha do LIS é síncrono, em chunks, com histórico imutável
**Decisão:** `POST /lis-imports` recebe a planilha em base64 (mesma disciplina de anexos de
mídia, Onda 8), parseia com `lis-spreadsheet.ts` (exceljs), consolida por número
(`consolidateByNumber`, maior `total_value` vence — BUSINESS_RULES.md §11.1), resolve
atendente/convênio por linha e grava em `lis_budgets` via `upsert ON CONFLICT (tenant_id,
number)` **em chunks**, cada chunk numa transação própria. Todo import (e todo purge) grava uma
linha em `lis_imports`, nunca apagada pela API.
**Motivo:** planilha real do Santé é ~500KB (~667KB em base64) — folgada dentro de qualquer teto
razoável, mas o import processa centenas de linhas com resolução de atendente/convênio por
linha, e uma transação única para o arquivo inteiro arrisca estourar o timeout do request numa
planilha maior no futuro. Chunks tornam a falha parcial rastreável (`rowsAccepted` reflete o que
de fato commitou) em vez de um 500 sem diagnóstico. Histórico imutável (sem `DELETE` na API) é o
que torna "quando e o que mudou na base" auditável sem depender de log de aplicação.
**Impacto:** db (`lis_imports`, `lis_budgets`, SCHEMA.md §25/§26), api (`POST /lis-imports`,
`GET /lis-imports[/latest]`, `POST /lis-imports/purge`), backend (`lis-spreadsheet.ts` como lib
pura, sem tenant nem I/O de banco — `LisImportService` é quem fala com o banco).

### D-110: Datas do domínio LIS são `DATE`, nunca `TIMESTAMP`
**Decisão:** `lis_budgets.issued_on`/`paid_on` são `DATE`. O serial de data do Excel é convertido
por componentes (ano/mês/dia, com a correção do bug do ano bissexto de 1900 do próprio Excel),
nunca por aritmética de milissegundos.
**Motivo:** o serial do Excel não carrega fuso horário — não existe "hora" nesse dado, só dia.
Guardar como `TIMESTAMP` reintroduziria exatamente a classe de bug de UTC-3 que D-021 e D-078 já
corrigiram para dado que sempre teve hora de verdade; aqui, nem isso: seria inventar uma hora
que a fonte nunca teve, só para descartá-la de novo em todo agrupamento por dia/mês. A divergência
de fronteira de mês entre a data local do Santé e a data gravada é listada explicitamente no
checklist de paridade da Onda 11, não escondida por uma falsa precisão de timestamp.
**Impacto:** db (`lis_budgets.issued_on`/`paid_on`, `proposals.lis_paid_on` — todas `DATE`),
backend (parser converte serial → `DATE` por componentes, nunca via `new Date(serial)`).

### D-111: `principal_insurance_name` e `total_value` são colunas `GENERATED … STORED`
**Decisão:** `lis_budgets.principal_insurance_name` (regra do convênio principal,
BUSINESS_RULES.md §11.3) e `lis_budgets.total_value` (valor do convênio principal — mesma
seleção; **não** a soma de `value_1..3`, correção de D-124) são colunas
`GENERATED ALWAYS AS (...) STORED` (SCHEMA.md §26), não calculadas em código a cada leitura nem
gravadas por um `INSERT` que replica a regra em TypeScript.
**Motivo:** as duas são regra de negócio pura sobre outras colunas da mesma linha — o tipo de
cálculo que diverge silenciosamente no dia em que um segundo caminho de escrita aparece (seed,
script de correção, importação futura por outra rota). Uma coluna gerada é a única forma de a
regra valer para **todo** `INSERT`/`UPDATE`, inclusive um que ninguém previu. **Risco aceito e
registrado no spec:** `GENERATED ... STORED` precisa ser validado no PGlite (D-008, testes)
**na primeira hora** da Onda 9 — se o suporte for incompleto, o fallback é calcular as duas
colunas como colunas normais, escritas num único ponto do `LisImportRepository`, preservando a
mesma regra de prioridade.
**Impacto:** db (SCHEMA.md §26, migração 012), backend (`LisImportService`/repositório não
recalculam essas duas colunas — leem o que o banco gerou), qa (teste dedicado a provar que a
coluna gerada bate com a regra de BUSINESS_RULES.md §11.3, incluindo o empate "nenhum convênio
com valor > 0").

### D-112: Atendente do LIS é entidade própria, não obrigatoriamente ligada a um `user`
**Decisão:** `attendants` (SCHEMA.md §24) é uma tabela nova, independente de `users`. O `USUÁRIO`
da planilha do LIS vira `attendant_id`; ligar um `attendants.user_id` a um login do CRM é
**opcional e manual** (feito por manager/admin em `PATCH /attendants/:id`). O escopo de `/sales`
para quem tem papel `attendant` é resolvido por esse vínculo (`attendants.user_id = ctx.userId`),
não pelo papel em si.
**Motivo:** no FluxoLab, atendente nunca teve login — era só um nome de planilha
(`atendentes.nome`). Exigir que todo atendente do LIS seja um `users` ativo do CRM quebraria a
migração do Santé (nem toda pessoa que aparece como `USUÁRIO` numa planilha antiga ainda
trabalha lá, ou tem e-mail cadastrado) e acoplaria dois conceitos que nascem em momentos
diferentes: o atendente existe desde a primeira planilha importada; o login, só quando (e se)
essa pessoa passar a usar o CRM.
**Impacto:** db (`attendants`, SCHEMA.md §24), api (`/attendants`, `/sales` com recorte por
vínculo — API_CONTRACTS.md §11/§12), backend (`AttendantService`, `SalesService`,
SERVICES.md §21/§22).

### D-113: Percentuais de comissão migram de `localStorage` por navegador para `tenant_settings` por tenant
**Decisão:** `tenant_settings` ganha `commission_budget_pct` (default 2,00),
`commission_exams_pct` (1,50) e `commission_checkup_pct` (1,50) — os mesmos valores validados em
produção pelo FluxoLab, onde viviam em `localStorage` do navegador de quem configurava.
`GET/PATCH /settings/commissions` (manager lê, admin edita) substitui a tela que só existia no
FluxoLab.
**Motivo:** comissão por navegador significa que o valor não é o mesmo em duas máquinas do
mesmo laboratório, e desaparece ao limpar o cache — um defeito de arquitetura que o FluxoLab
carregava desde sempre e que a fusão corrige de graça, movendo a configuração para onde toda
outra configuração operacional do tenant já mora (`tenant_settings`, D-065). Confirmar 2/1,5/1,5
com o Santé continua uma pendência de produto (registrada no spec §6), não bloqueante para a
Onda 9 — os defaults são os valores conhecidos e corrigíveis por `PATCH` a qualquer momento.
**Impacto:** db (ALTER em `tenant_settings`, SCHEMA.md), api (`/settings/commissions`), backend
(`CommissionSettingsService`, SERVICES.md §18, consumido por `SalesService.getSummary`).

### D-114: Convênio da planilha do LIS é resolvido por nome dobrado; inexistente é criado como `outro`
**Decisão:** `lis_budgets.principal_insurance_name` é casado contra `insurances.name` dobrado
(`lower`+trim, sem remoção de acento). Convênio que não existe no cadastro do tenant é **criado
automaticamente** com `type: 'outro'` (valor novo no CHECK de `insurances.type`) e
`source: 'lis'` (coluna nova, espelhando `exam_catalog.source`, D-081). `PARTICULAR` e variantes
de grafia resolvem para `insurance_id: NULL` — nunca criam uma linha "Particular"
(reafirma D-082 para o domínio do LIS).
**Motivo:** o cadastro de convênios de um laboratório que nunca usou o módulo de Orçamentos do
CRM está vazio; exigir cadastro manual de cada convênio antes da primeira importação inverteria
a ordem natural (o laboratório já usa esses convênios há anos, só nunca precisou cadastrá-los no
CRM). Diferente da resolução de atendente (D-112/BUSINESS_RULES §11.6), aqui a criação automática
é segura: o nome do convênio na planilha do LIS é confiável (não é um campo de digitação livre
por atendente), e a alternativa — bloquear o import até alguém cadastrar manualmente — quebraria
justamente o fluxo de "importar e ver os KPIs" que é o valor central da Onda 9.
**Impacto:** db (`insurances.type` CHECK ganha `'outro'`, `insurances.source` nova coluna,
SCHEMA.md §18/§26), backend (`LisImportService`, SERVICES.md §19), domain (BUSINESS_RULES.md
§11.4, decisão 3 em aberto do spec — "convênios `outro` aparecem direto ou exigem
classificação" — fica para decisão de produto futura, não bloqueia esta onda).

### D-115: Exames importados do LIS entram no catálogo com preço `0`
**Decisão:** exames que só existiam no FluxoLab (nunca precificados no CRM) entram em
`exam_catalog` com `price_private = 0`, `price_insurance = 0`, `source: 'lis'` (mesma coluna
`source` de D-081); sinônimos alimentam `exam_synonyms`. A UI do Catálogo marca esses exames
como "sem preço" (Onda 10).
**Motivo:** o domínio do LIS não tem preço de exame — o FluxoLab nunca precificou, só registrou
o resultado do orçamento já fechado. Recusar a entrada do exame por falta de preço quebraria a
migração do Santé (o catálogo do LIS precisa existir para o import de `lis_budgets` fazer
sentido); inventar um preço seria pior — um número sem origem, exatamente o que
BUSINESS_RULES.md §5 proíbe. **Risco registrado no spec:** um tenant que passa a montar
orçamentos pelo CRM (`Budget/New`) precisa que a tela **bloqueie** item sem preço
(`EXAM_WITHOUT_PRICE`) — comportamento de tela, pendência para quem tocar `Budget/New` a seguir,
não resolvido nesta onda de backend.
**Impacto:** db (nenhuma coluna nova — reaproveita `exam_catalog.source` de D-081), backend
(seed/import do catálogo do LIS grava preço `0` explicitamente, nunca `NULL` — `price_private`/
`price_insurance` continuam `NOT NULL`), ui (pendência registrada, fora do escopo desta onda).

### D-118: Colunas `lis_*` em `proposals` nascem na migração 012, comportamento só na Onda 13
**Decisão:** `proposals` ganha `lis_budget_number`, `lis_requisition_number`, `lis_paid_value`,
`lis_paid_on` e `lis_reconciled_at` já na migração `012_lis_domain.sql` (Onda 9). Nenhuma rota
desta onda lê ou escreve essas colunas — `POST /proposals` e `PATCH /proposals/:id/*` continuam
exatamente como estavam. O comportamento (gravar o número do orçamento do LIS a partir da tela,
casar por número no import, avançar `ganho` automaticamente) é construído inteiro na Onda 13
(D-119, fora do escopo deste documento).
**Motivo:** a revisão 2 do spec elimina a divisão de planos (D-108) que antes justificava
separar "criar a coluna" (Onda 9) de "usar a coluna" (Onda 14) em dois momentos de produto
diferentes. Sem planos, não há razão para duas migrações e dois passes pelo `ProposalService`
sobre a mesma tabela — a coluna nasce junto com o resto do domínio LIS que a Onda 9 já está
migrando, e o índice único parcial (`idx_proposals_tenant_lis_budget_number`, `WHERE
lis_budget_number IS NOT NULL`) já impede a colisão de dois orçamentos do LIS na mesma proposta
desde já, mesmo sem nenhum caminho de escrita ligado ainda.
**Impacto:** db (ALTER em `proposals`, SCHEMA.md §5 — nasce na 012), api (nenhuma mudança de
contrato nesta onda; `API_CONTRACTS.md` §3 só muda na Onda 13), backend (`ProposalService`
inalterado nesta onda — `markWonFromLis`/`transitionInTx` são construídos na Onda 13).

### D-116: PDFs do LIS (Executivo e Busca Ativa) são gerados no cliente, nunca no servidor
**Decisão:** os dois PDFs da Onda 10 (Relatório Executivo e Busca Ativa) são montados no
navegador com `jspdf` + `jspdf-autotable` (lazy import), a partir do MESMO JSON que já preencheu
a tela (`GET /reports/executive`, `GET /lis-budgets/pending*` — API_CONTRACTS.md §5c/§10.2). O
backend nunca gera, assina nem armazena PDF. A marca do documento (nome, logo) vem de
`theme.brandName`/`theme.logoUrl` do próprio tenant — nada de "Santé" fixo em nenhum template.
**Motivo:** gerar PDF no servidor exigiria uma dependência de renderização (headless browser ou
lib de layout) só para dois relatórios, além de um segundo caminho de dado que precisaria ficar
sincronizado com o que a tela mostra — dois fetches do mesmo período podem retornar números
diferentes se algo mudar entre eles (nova importação, por exemplo). Gerar a partir do JSON já
carregado elimina essa divergência por construção: o PDF é sempre um retrato exato do que a
pessoa está vendo na tela no momento do clique.
**Impacto:** frontend (`jspdf`/`jspdf-autotable` como dependência nova, só carregada sob demanda
— `document.title` e branding por tema, PAGES.md §14); backend/api (nenhuma mudança — os
endpoints já existentes de §5c/§10.2 bastam, nenhuma rota de PDF é criada).

### D-117: Filtros de período/atendente/convênio das telas de leitura do LIS são estado global
**Decisão:** `/results`, `/reconciliation` e `/active-search` (PAGES.md, Telas do LIS) compartilham
o mesmo filtro de período + atendente + convênio através de `useUIStore.lisFilters`, persistido
em `sessionStorage` — não na URL de cada rota e não em três estados locais independentes.
**Motivo:** as três telas respondem à mesma pergunta operacional ("como estão os orçamentos
deste período, deste atendente, deste convênio") sob ângulos diferentes (visão executiva,
listagem crua, fila de cobrança). Sem estado compartilhado, trocar o período em `/results` e
abrir `/reconciliation` reapresentaria os últimos 30 dias por padrão, obrigando a pessoa a
reconfigurar o mesmo filtro três vezes na mesma sessão de trabalho — o padrão de UX que o
FluxoLab já resolvia (filtro persistente entre as abas do Dashboard). `sessionStorage` (não
`localStorage`) porque o filtro é conveniência de sessão, não preferência duradoura: outra
pessoa no mesmo computador não deve herdar o recorte de quem usou antes.
**Impacto:** frontend (`useUIStore` ganha `lisFilters`, PAGES.md `## Estado Global`; `PeriodFilter`
component, COMPONENTS.md); nenhuma mudança de contrato de API — os três endpoints já aceitam
`startDate`/`endDate`/`attendantId`/`insuranceId` como query params independentes desde a Onda 9.

### D-122: Detalhe por atendente em `/results` é relatório de comissão, não ranking — sem corte de `MIN_ORC_RANKING`, com vendas por atendente
**Decisão:** validação da Onda 10 trouxe a tela real equivalente do FluxoLab/Santé como referência
(screenshots) — ela tem uma tabela "Detalhe por atendente" (orçado, recebido, conversão, comissão
sobre orçamento + vendas de exames + vendas de check-up, comissão total) que a Fase 0 original não
previa. Dois campos aditivos entram no contrato:
- `LisAttendantAgg` ganha `paidCount` (requisições pagas do atendente no período) — base de
  `conversionQty` por linha.
- `LisBudgetsSummary` ganha `byAttendantDetail: LisAttendantAgg[]` — TODOS os atendentes do
  período, **sem** o corte de `MIN_ORC_RANKING` e **sem** o top-6 que `byAttendant` já tinha
  (BUSINESS_RULES.md §11.5). `byAttendant` continua existindo, inalterado, para quem já consome o
  ranking qualitativo (gráfico "Faturamento por atendente" e `/reports/executive`).
- `SalesSummary` ganha `byAttendant?: SalesAttendantSummary[]` — só presente quando manager/admin
  consulta sem `attendantId` (visão do tenant inteiro); `attendant` nunca recebe o campo (D-112,
  ele só vê a própria comissão).
**Motivo:** um relatório de comissão é documento contábil — esconder um atendente porque o
laboratório importou poucos orçamentos no mês (`MIN_ORC_RANKING = 20`) pagaria menos comissão do
que o devido sem ninguém perceber. `MIN_ORC_RANKING` existe para **rankings qualitativos**
("top atendente do mês" não é significativo com amostra pequena) — não se aplica a "quanto essa
pessoa tem a receber". As duas perguntas são diferentes; um único campo gated não serve às duas.
**Impacto:** shared (`LisAttendantAgg.paidCount`, `LisBudgetsSummary.byAttendantDetail`,
`SalesAttendantSummary` novo, `SalesSummary.byAttendant?`); backend (`lis-analytics.repository.ts`
soma `paid_count` na mesma query já existente — sem nova tabela/coluna; `sales.repository.ts` ganha
`summarizeByAttendantAndKind`; nenhuma migração de banco — tudo é agregação sobre colunas já
existentes); api (`API_CONTRACTS.md` §10.2/§11 atualizados); frontend (`/results`, PAGES.md §14,
combina os dois no CLIENTE por `attendantId` — nenhum endpoint novo, nenhum join no servidor entre
`lis_budgets` e `sales`, que vivem em domínios de leitura separados por design D-108/D-112).

### D-123: Exportação de comissão (PDF e Excel) — mesmo princípio de D-116, cliente escolhe o formato
**Decisão:** o botão "Relatório de comissão" de `/results` gera o arquivo no CLIENTE, a partir da
MESMA tabela "Detalhe por atendente" já montada na tela (mesmo princípio de D-116: nunca um
segundo fetch que possa divergir do que a pessoa está vendo). Dois formatos, escolhidos num menu
do próprio botão: PDF (`jspdf`/`jspdf-autotable`, já usado pelos outros dois relatórios) e Excel
(`xlsx`/SheetJS, dependência nova — só para este relatório, os outros dois continuam PDF apenas).
**Motivo:** a referência real (FluxoLab/Santé) oferece os dois formatos porque comissão costuma
alimentar a folha de pagamento — algumas pessoas colam a planilha direto numa ferramenta externa,
outras quatro só precisam do PDF pra arquivar. Gerar no servidor exigiria uma segunda dependência
de lib de planilha no backend e um segundo caminho de dado (mesmo risco de divergência que D-116
já rejeitou para os PDFs).
**Impacto:** frontend (`xlsx` como dependência nova; `lib/excel/commission-report.ts` +
`lib/pdf/commission-report.ts`, PAGES.md §14); backend/api (nenhuma mudança — usa os mesmos dados
de D-122, já expostos por `/lis-budgets/summary` e `/sales/summary`).

### D-124: `lis_budgets.total_value` corrigido — valor do convênio principal, não a soma de value_1..3
**Decisão:** a migração `012_lis_domain.sql` (Onda 9) implementou `total_value` como
`value_1 + value_2 + value_3`. Está errado. A migração `014_fix_lis_budgets_total_value.sql`
corrige: `total_value` passa a ser o valor do **mesmo par (nome, valor) que
`principal_insurance_name` já escolhe** (BUSINESS_RULES.md §11.3) — nunca a soma dos três.
`backend/src/lib/lis-spreadsheet.ts#totalValue()` (usado na consolidação por número dentro do
mesmo lote de import, §11.1) corrigido do mesmo jeito, com um terceiro fallback (valor > 0 sem
nenhum nome de convênio) que replica o app de referência à risca.
**Motivo:** achado comparando com o app de referência do FluxoLab
(`orcamentos-sante-main/src/lib/orcamento.ts`) depois do usuário reportar que os números de
`/results` não batiam com a produção real. `insurance_2`/`insurance_3` + `value_2`/`value_3` são
**cotações alternativas** do mesmo orçamento — o mesmo exame precificado por um convênio
diferente — nunca valores adicionais. Somar os três infla "Total Orçado" (e tudo que deriva
dele: `byInsurance`, `monthlySeries.issuedValue`, o próprio `total_value` gravado) em qualquer
orçamento com mais de uma cotação preenchida — o que é comum na planilha real do Santé.
**Impacto:** db (migração 014 — `DROP`+`ADD` da coluna gerada, recalcula os valores já gravados
automaticamente); backend (`lis-spreadsheet.ts#totalValue()`); docs (`SCHEMA.md` §26,
`BUSINESS_RULES.md` §11.1, ambos com o SQL/pseudocódigo atualizado); nenhuma mudança de
contrato de API (o *shape* de `total_value` não muda, só o valor fica correto).

### D-125: "Em Requisição" é orçamentos convertidos em requisição, não Busca Ativa
**Decisão:** o card "Em Requisição" de `/results` (e o KPI homônimo do PDF Executivo) soma
`requisition_value` de TODA requisição emitida no período (dedupe por requisição, mesmo critério
de `paid`) — **paga ou pendente**. Não é a mesma pergunta de Busca Ativa (§16, que é só a fatia
sem pagamento). Campo novo `requisition: { count, totalValue }` em `LisBudgetsSummary`
(`GET /lis-budgets/summary`, §10.2) e `ExecutiveReport` (`GET /reports/executive`, §5c) —
`lis-analytics.repository.ts#getRequisitionTotals`, janela de EMISSÃO (`issued_on`, igual a
`getIssuedTotals`).
**Motivo:** a Onda 10 original implementou "Em Requisição" reaproveitando o resumo de Busca
Ativa (`/lis-budgets/pending/summary`) — errado, achado comparando com o app de referência do
FluxoLab (`orcamentos-sante-main/src/hooks` `useOrcamentos`/`Dashboard.tsx`, `kpis.reqValue`):
lá, "Em requisição" é "quanto já virou requisição no sistema" (convertido em venda), um retrato
de VOLUME convertido — não "quanto ainda falta receber", que é uma pergunta de cobrança
(Busca Ativa). As duas coexistem na tela por perguntarem coisas diferentes, igual a
`issued`/`paid` (D-020).
**Impacto:** shared (`LisRequisitionTotals` novo; `LisBudgetsSummary.requisition`,
`ExecutiveReport.requisition`); backend (`getRequisitionTotals` nova, chamada por
`LisAnalyticsService.getSummary` e `ExecutiveReportService.getExecutiveReport`); api
(`API_CONTRACTS.md` §5c/§10.2); frontend (`/results`, PAGES.md §14, troca a fonte do card "Em
Requisição" de `/lis-budgets/pending/summary` para `summary.requisition`).

### D-126: Dedupe de linhas duplicadas do mesmo orçamento MESCLA requisição/pagamento, nunca descarta
**Decisão:** `consolidateLisRows` (`backend/src/lib/lis-spreadsheet.ts`) passa a mesclar campos
entre as duas linhas quando há duplicata do mesmo `ORCAMENTO` dentro de uma importação, em vez de
substituir a linha inteira pela de maior `total_value`. `total_value`/convênio/paciente/atendente
continuam vindo da linha de maior total (regra original, §11.1) — mas `requisition_number` cai
para a outra linha quando a vencedora não tem, e `paid_value`/`paid_on`/`requisition_value` vêm da
linha com **maior `paid_value` entre as duas**, seja ela a vencedora do total ou não. Port exato
de `consolidateOrcamentos` (app de referência do FluxoLab).
**Motivo:** achado comparando "Recebido" com o app de referência usando a MESMA planilha real, no
mesmo período: nosso sistema contava 167 pagos, a referência 169 — uma diferença real de
R$ 3.516,76. A causa: a mesma REQUISIÇÃO pode gerar mais de uma linha na planilha (um exame por
linha) sob o mesmo número de ORÇAMENTO; quando só uma das linhas tem requisição/pagamento
preenchidos e ela não é a de maior `total_value`, a versão anterior jogava esse pagamento fora ao
descartar a linha inteira. Um pagamento de verdade desaparecendo silenciosamente é o pior tipo de
bug num sistema que alimenta comissão/folha de pagamento.
**Impacto:** backend (`lis-spreadsheet.ts#consolidateLisRows`, único ponto de mudança — o
`upsertBudget`/SQL de conflito entre IMPORTAÇÕES diferentes, ao longo do tempo, não muda: mesmo
comportamento da referência, que também substitui por completo num reimport); nenhuma mudança de
schema ou de contrato de API. **Dado já importado antes desta correção continua com o pagamento
perdido** — precisa reimportar a mesma planilha para recuperar (o reimport é idempotente e
upserta por número, então corrige as linhas afetadas sem duplicar as demais).

## 2026-09-12 — Agrupamento do menu em categorias (CRMLAB-4)

### D-127: Sidebar em accordion — itens soltos + 4 grupos, ordem fixa, abertos por padrão
**Decisão:** `route-config.ts` ganha `group?: NavGroupId` por rota e `NAV_GROUPS` (ordem fixa:
Comunicação → Comercial → LIS / Operação Laboratorial → Configurações). `sidebarSectionsFor(role)`
organiza os itens já filtrados por papel (`sidebarRoutesFor`) em soltos (sem `group`, sempre no
topo) + grupos (na ordem de `NAV_GROUPS`, omitindo grupo sem nenhum item visível para o papel).
Accordion aberto por padrão; estado por grupo persiste em localStorage por usuário
(`sidebar-groups.store.ts`, chave `crm-lab.sidebar-groups`), decisão distinta do recolher/expandir
do trilho inteiro (`ui.store`, não persistido). Console da plataforma (`platform_operator`)
continua sem grupo, inalterado.
**Motivo:** menu tinha 21 itens soltos, difícil de navegar. Decisões de UX (ordem dos grupos,
estado inicial, grupo vazio) fechadas com o usuário no card CRMLAB-4 antes da implementação.
**Impacto:** só frontend (`route-config.ts`, `Sidebar.tsx`, nova store `sidebar-groups.store.ts`).
Nenhuma mudança de rota, papel ou contrato de API — `sidebarRoutesFor` (usado pelo guard de rota)
não muda.

**Superseded parcialmente por D-128** — o agrupamento (grupos/ordem/persistência) descrito acima
continua valendo; só o tratamento visual do cabeçalho de grupo mudou (era `font-heading
text-section`, maior que o item — usuário não aprovou na validação).

### D-128: Sidebar variante "Trilho de grupo" — cabeçalho de grupo do mesmo tamanho do item, trilho de filhos, destaque único
**Decisão:** revisão visual do trilho após o usuário rejeitar o resultado de D-127 na validação.
Mudanças (`Sidebar.tsx`, tokens existentes de `DESIGN_TOKENS.md` — nenhum hex/valor literal novo):
- Largura: **272px expandido / 64px recolhido** (era 244/72).
- Cabeçalho de grupo passa a `font-body text-label font-bold` — MESMO tamanho do item, só o peso
  diferencia (bold × medium/semibold). Fundo `accent-100` quando aberto; `hover:bg-neutral-100`
  quando fechado (nunca a cor do item ativo — só um destaque preenchido por vez no trilho).
  Chevron `▶` único, com `rotate(90deg)` animado ao abrir (substitui o swap `⌄`/`›`).
- Um único divisor (`<hr>` neutral-300) entre o bloco de itens soltos e o bloco de grupos — cada
  grupo não tem mais `border-t` próprio.
- Filhos de grupo indentados atrás de um trilho vertical (`border-l-2 border-neutral-300`,
  `margin-left`/`padding-left`), raio menor (`rounded-md`) que o item de nível 1 (`rounded-lg`).
- Item ativo (solto ou filho): fundo `accent-500` sólido + texto `text-bg` + `font-semibold` —
  substitui `accent-200` + `shadow-sm`. Grupo fechado com filho ativo dentro: ponto 6px
  `bg-accent-500` ao lado do chevron, avisando sem abrir o grupo.
- Foco de teclado: `outline-2 outline-accent-500 outline-offset-2` (`focus-visible`) em item e
  cabeçalho de grupo.
- Lista (`<nav>`) com scrollbar fina via `scrollbar-width`/`scrollbar-color` (tokens CSS,
  `--color-neutral-400`), header e footer continuam fixos fora do scroll.
**Motivo:** usuário validou visualmente D-127 e não aprovou — cabeçalho maior competia com o item
ativo e a largura/raio pareciam desproporcionais. Especificação ("Trilho de grupo") fornecida pelo
usuário via Claude Design; paleta e fonte (DM Sans) do documento original eram hex fixos — **não
adotados literalmente** para não quebrar o tema por tenant (D-005, 5 temas via CSS vars) nem a
regra "zero hex/zero nome de fonte em componente"; a estrutura/comportamento foi traduzida para os
tokens já existentes (`accent-*`, `neutral-*`, `text`, `bg`, `font-body`).
**Escopo não implementado (registrado, não esquecido):** flyout dos grupos ao passar o mouse no
trilho recolhido (64px) e o marcador quadrado/circular alternado por seção do documento original —
o recolhido continua mostrando só ícone, sem flyout; os itens continuam usando `NavGlyph` em vez de
um marcador de ponto, já que o ícone já cumpre esse papel.
**Impacto:** só `Sidebar.tsx` (visual) + `Sidebar.spec.tsx` (larguras/classes atualizadas). Nenhuma
mudança de rota, papel, store ou contrato de API.

### D-129: Grupos "Comercial" e "LIS / Operação Laboratorial" fundidos em "Gestão"; Catálogo vira "Cadastro de Exames" e muda para Configurações
**Decisão:** `route-config.ts` perde os `NavGroupId` `'comercial'` e `'lis'`, ganha `'gestao'`.
`NAV_GROUPS` passa a `Comunicação → Gestão → Configurações`. O grupo "Gestão" reúne, nessa ordem:
Conversão, Decisões, Resultados, Conferência, Busca Ativa, Gestão da Operação (união dos itens dos
dois grupos antigos, mesma ordem relativa que já tinham). A rota `/catalog` sai do grupo (antes
"LIS / Operação Laboratorial") e passa para "Configurações"; seu rótulo no trilho muda de
"Catálogo" para **"Cadastro de Exames"** (o `<h1>` da própria página já usava esse nome —
`Catalog.tsx`, "Catálogo de Exames" — o rótulo do menu só ficou consistente com a página).
**Motivo:** pedido do usuário após validar D-128 — os dois grupos "Comercial" e "LIS / Operação
Laboratorial" pareciam redundantes/pequenos demais para justificar dois cabeçalhos separados;
"Catálogo" fazia mais sentido como um cadastro em Configurações do que como item de operação do
LIS.
**Impacto:** só frontend — `route-config.ts` (grupos + `group` de 7 rotas + rótulo de `/catalog`),
`Sidebar.spec.tsx` e `route-config.spec.ts` (asserts de grupo/rótulo atualizados). Nenhuma mudança
de rota, papel, contrato de API ou do componente `Sidebar.tsx` em si (D-128 continua valendo).

### D-132: Badge de não lidas do Chat Interno propaga para o grupo "Comunicação" quando recolhido

**Decisão:** `Sidebar.tsx` passa a somar `Channel.unreadCount` de `GET /internal-chat/channels`
(mesma query, cache compartilhado via `queryKeys.internalChannels()` com a tela de chat — sem
endpoint novo) e exibe um `Badge` no item "Chat Interno", igual ao já existente para "Decisões"
(`pendingDecisions.total`). Quando o grupo "Comunicação" está fechado e esse total é maior que
zero, o mesmo `Badge` aparece no cabeçalho do grupo, substituindo o ponto 6px de "item ativo
dentro" (D-128) enquanto houver não lida — o ponto volta a valer sozinho se o total zerar mas
ainda houver item ativo dentro do grupo. Sem som, sem notificação push do navegador: só o
indicador visual dentro do CRM.
**Motivo:** CRMLAB-8 — usuário reportou que mensagem em conversa/grupo recolhido passava
despercebida. Investigação mostrou que o chat interno não tem hierarquia de grupos de conversa
(só listas fixas "Canais"/"Mensagens diretas"); o único "grupo recolhível" do produto é o grupo
de menu "Comunicação" (D-127/D-128). Ambiguidade resolvida com o usuário durante o dev: "grupo"
é o grupo de menu, não um agrupamento novo dentro do chat.
**Impacto:** só frontend (`Sidebar.tsx`). Nenhum endpoint novo, nenhuma mudança de schema —
`Channel.unreadCount` já existe (D-068).

### D-130: Cadastro de pacotes de exames (combos) — nova aba em Cadastro de Exames
**Decisão:** nova aba "Pacotes" em `/catalog`, ao lado da lista de exames (`SegmentedControl`,
mesmo padrão da aba "Dados"/"Preços por convênio" do `ExamModal`). Cadastro: `exam_packages` +
`exam_package_items` (M:N com `exam_catalog`) + `exam_package_prices` (preço por convênio,
SCHEMA.md §28-30). `pricePrivate` do pacote **nunca** é gravado — é sempre
`calculatePackagePrivatePrice(items, discountPercent)`: soma dos `pricePrivate` CORRENTES dos
exames incluídos, menos `discountPercent`%, calculada em `@crm-lab/shared` (mesma função no
backend e no frontend). Preço por convênio do pacote segue o mesmo mecanismo de fallback de
`exam_prices` (§19/D-081): sem override, `effectivePrice` cai no `pricePrivate` calculado.
Permissões: mesma alçada do catálogo — atendente só leitura, gestor/admin cria/edita/desativa
(sem `DELETE`, D-004).
**Ao adicionar um pacote em `/budget/new`:** expande em N linhas no resumo, uma por exame
incluído, usando o `pricePrivate` de cada `ExamPackageItem` — não o `effectivePrice` do pacote
(que é só o preço agregado mostrado no seletor, ver SCHEMA.md §30 para o motivo dessa escolha).
O atendente vê a soma resultante e pode ajustar o desconto geral do orçamento normalmente
(`DiscountSection` já existente em `SummaryColumn`) — não há um "desconto do pacote" que se
propague automaticamente para o orçamento; ele só influencia o `pricePrivate` MOSTRADO do
pacote no seletor.
**Motivo:** pedido do usuário — hoje só existe cadastro de exames individuais; pacotes/combos
(ex.: check-ups) precisam de cadastro próprio. Escopo fechado com o usuário: sem preço próprio
digitado (sempre derivado), mesma alçada e convenção ativo/inativo do catálogo de exames.
**Impacto:** backend (`exam-package.{routes,service,repository}.ts`, migrações `015`/`016`),
`shared/types/exam-package.types.ts`, frontend (`PackageTable.tsx`, `PackageModal.tsx`,
`PackagePricesTab.tsx`, aba nova em `Catalog.tsx`; segmento "Pacotes" de `CatalogSegments.tsx`
em `/budget/new` passa a listar pacotes de verdade — consome, não resolve por completo, o bug
CRMLAB-13 das abas "Pedido Médico"/"IA" que continuam vazias).

### D-131: Campo "Médico solicitante" na proposta — texto livre, opcional, imutável após criação
**Decisão:** `POST /proposals` ganha `requestingDoctor` (opcional, texto livre até 255
caracteres, aparado pelo backend — vazio/só espaço vira `NULL`, nunca `""`). Sem
cadastro/autocomplete de médicos — é só um campo de texto na proposta. Aparece em
`ProposalDetail`/`GET /proposals/:id` e é imutável depois de criado (mesma convenção de
`insuranceId`: sem `PATCH` que o altere nesta onda). Propostas existentes ficam `NULL`, sem
migração de dados retroativa.
**Motivo:** pedido do usuário para rastrear qual médico solicitou o exame/procedimento
diretamente na proposta/orçamento (CRMLAB-9). Escopo fechado com o usuário: campo simples,
sem bloquear a criação, sem novo cadastro.
**Impacto:** `shared/types/proposal.types.ts` (campo novo), `proposal.repository.ts` (coluna
nova, `017_proposal_requesting_doctor.sql`), `proposal.service.ts` (normaliza vazio → `null`),
`proposal.routes.ts` (aceita no `POST`). Frontend: `SummaryColumn.tsx` (`Input` em
`/budget/new`), `ProposalModal.tsx` (exibe só quando preenchido). Sobre "aparecer no PDF": não
existe hoje geração de PDF de proposta individual (só Relatório Executivo/Comissão/Busca Ativa,
client-side); quando existir, lê `requestingDoctor` do detalhe como qualquer outro campo —
não é pendência aberta, ver API_CONTRACTS.md §3.

### D-133: Inativar/reativar paciente — qualquer papel, motivo obrigatório nas duas pontas
**Decisão:** `patients` ganha `inactivated_at`/`inactivation_reason` (migração 018, mesmo
desenho de `anonymized_at`/D-063 — sem tabela de histórico, sem `DELETE`).
`POST /patients/:id/inactivate` e `.../reactivate` (`InactivatePatientRequest`/
`ReactivatePatientRequest` em `shared/types/patient.types.ts`) exigem `reason` (1..500
caracteres) nas DUAS direções; o motivo vai só para o audit log
(`inactivate_patient`/`reactivate_patient`) — reativar zera os dois campos na linha, não
preserva o motivo da inativação anterior. Ao contrário do bloco LGPD (D-062/D-063), a ação é de
**qualquer papel de laboratório** que enxergue o paciente (mesma alçada do `PATCH /:id`, sem
`requireRoles`) — não é admin-only. `GET /patients` esconde paciente inativo por padrão;
`?includeInactive=true` (checkbox "Mostrar inativos" na tela) traz os dois. Nenhum outro dado é
tocado: conversas, mensagens e propostas do paciente continuam intactos, só passam a se referir
a um cadastro marcado como inativo. Paciente anonimizado não pode ser inativado/reativado (409
`patient_anonymized`, mesmo princípio do `PATCH`).
**Motivo:** pedido do usuário (CRMLAB-11) — hoje não existe como marcar paciente como inativo no
CRM. Escopo fechado em discussão: sem alçada especial, motivo obrigatório nas duas pontas, dado
histórico preservado (referenciado, não apagado), some da listagem com filtro para voltar a
aparecer.
**Impacto:** `shared/types/patient.types.ts` (campos novos em `Patient`, dois request types),
`backend/migrations/018_patient_inactivation.sql`, `patient.repository.ts` (`inactivate`/
`reactivate`, filtro `includeInactive` no `list`), `patient.service.ts`, `patient.routes.ts`
(duas rotas novas, sem `requireRoles`). Frontend: `patients.ts` (dois métodos),
`PatientInactivationSection.tsx` (novo, visível a qualquer papel — ao contrário de
`PatientLgpdSection`), `Profile.tsx` (chip "Inativo" no header), `List.tsx` (checkbox "Mostrar
inativos" + coluna de status).

### D-134: Editar itens/desconto/médico solicitante de uma proposta já criada (CRMLAB-12)
**Decisão:** novo `PATCH /proposals/:id/items` substitui a lista de itens inteira e,
opcionalmente, `discountPercent` e `requestingDoctor` na mesma chamada — reaproveita a resolução
de preço pelo catálogo (mesmo convênio já gravado) e o recálculo de total de `create`/
`updateDiscount` (D-003). Só aceito com a proposta em `novo_contato`/`orcamento_enviado`
(`EDITABLE_STATUSES` em `shared/types/proposal.types.ts`) — fora disso,
`PROPOSAL_EDIT_NOT_ALLOWED` (409). `insuranceId` **continua fora do escopo**: permanece
imutável após a criação (D-082) — mudar de convênio re-precificaria itens com snapshot já
gravado e abriria discussão própria. A alçada de `discountPercent` segue exatamente a regra de
`PATCH /discount` (D-045): dentro do limite do autor aprova por si mesma; acima, a proposta
volta para `approvalStatus: pending` e reabre o fluxo de aprovação existente (WORKFLOWS §3) em
vez de bloquear a edição.
**Motivo:** pedido do usuário (CRMLAB-12) — atendente precisava corrigir itens/desconto/médico
solicitante depois de criar a proposta, e a única edição que já existia no backend (desconto)
nem estava ligada a nenhuma UI. `requestingDoctor` deixa de ser imutável (supera parcialmente
D-131 — só ele passou a ser editável; `insuranceId` segue imutável).
**Impacto:** `shared/types/proposal.types.ts` (`UpdateProposalItemsRequest/Response`,
`EDITABLE_STATUSES`/`isProposalEditable`), `shared/types/api.types.ts`
(`PROPOSAL_EDIT_NOT_ALLOWED`), `shared/types/websocket.types.ts` (evento `proposal.updated`),
`proposal.repository.ts` (`deleteItems`, `requestingDoctor` em `ProposalPatch`),
`proposal.service.ts` (`updateItems`), `proposal.routes.ts` (`PATCH /proposals/:id/items`).
Frontend: `ProposalModal.tsx` ganha modo de edição (itens + desconto + médico solicitante),
`DiscountSection.tsx` deixa de ficar `readOnly` hardcoded.

### D-135: `exceljs` mantido — troca por `xlsx` (SheetJS) fica como recomendação, não executada (CRMLAB-37)
**Decisão:** `exceljs` (`^4.4.0`, backend) continua em uso. Não foi trocado por `xlsx` (já
instalado no frontend via tarball da SheetJS, `frontend/package.json`) nem por parsing manual
do `.xlsx`, apesar de `exceljs` trazer `unzipper@0.10.14` (antigo) como transitiva.
**Motivo:** o único uso de `exceljs` no repo é `backend/src/lib/lis-spreadsheet.ts`
(`parseLisSpreadsheet`) — leitura de planilha do LIS para importar orçamentos, ~25 linhas de
API do ExcelJS (`new Workbook()`, `workbook.xlsx.load(buffer)`, `sheet.getRow`,
`row.getCell(...).value`, `eachCell`). Migrar para `xlsx` é tecnicamente possível
(`XLSX.read(buffer)` + `sheet_to_json`/acesso célula a célula cobrem o mesmo uso), mas o valor
de célula que cada biblioteca devolve para datas/número não é garantidamente idêntico
(`cellToDate`/`cellToNumber` em `lis-spreadsheet.ts` já tiveram dois bugs de fuso/soma
documentados em D-110/D-078/D-124) — e a soma de dinheiro do LIS é dado real de laboratório, não
tolera regressão silenciosa. `npm audit --omit=dev` de hoje mostra o `uuid`/`exceljs` como
**moderate**, não high/critical (ver D-136): não há urgência de segurança que justifique o
risco de reescrever um parser financeiro sem um card próprio e sem re-passar as ~20 planilhas
de referência do FluxoLab pelo novo caminho.
**Recomendação para card futuro (não deste):** abrir um card dedicado (fora da Onda A) para
migrar `parseLisSpreadsheet` para `xlsx`. Estimativa: 0,5–1 dia — reescrever a função (pequena),
mas rodar TODA a suíte de `backend/tests/lis/*.spec.ts` (260+122 linhas, cobre aliases de
cabeçalho, datas por componente, PDF disfarçado, planilha vazia) mais o E2E
`flow-17-lis-import-results.spec.ts` contra o novo parser, e idealmente confirmar contra uma
planilha real do LIS antes de trocar em produção. Alternativa mais barata: manter `exceljs` e
apenas monitorar advisories futuros do `unzipper` via o job `security` do CI — hoje ele não
aparece porque a vulnerabilidade transitiva reportada é do `uuid`, não do `unzipper`.
**Impacto:** nenhum arquivo de código mudou por esta decisão. Registrado aqui para não ser
reaberto como "esquecido" — é escolha deliberada, não pendência técnica.

### D-136: `npm audit` funciona neste repo — a suposição de erro 400 não se confirmou (CRMLAB-37)
**Decisão:** o job `security` do CI (`.github/workflows/ci.yml`) usa `npm audit --omit=dev
--audit-level=high` direto, em vez de `google/osv-scanner-action` como o escopo original do
card previa.
**Motivo:** o card partia da premissa de que `npm audit` quebra com `400 Invalid package tree`
porque o `xlsx` do frontend é instalado por URL/tarball da SheetJS (fora do registry do npm), e
por isso pedia `osv-scanner` (lê o `package-lock.json` direto, sem depender do registry).
Testado antes de escrever o job (19/09/2026, `npm --version` 10.9.8, Node 22): `npm audit`,
`npm audit --omit=dev` e `npm audit --omit=dev --audit-level=high` rodaram normalmente, sem
erro 400, contra o `package-lock.json` atual (que já tem o `xlsx@0.20.3` resolvido por URL desde
antes deste card). Resultado real: 7 moderate em produção (`qs`, `react-router`, `uuid` via
`exceljs`), 0 high/critical — `--audit-level=high` sai com `exit=0`, como o job precisa.
Não dá para descartar que o erro apareça em outro ambiente (proxy corporativo, mudança futura
do registry, ou uma versão de npm diferente da testada aqui) — é exatamente o tipo de falha que
`osv-scanner` evitaria por não depender do registry do npm para resolver a árvore. Optou-se por
`npm audit` agora por ser mais simples (nenhuma Action de terceiro nova, sintaxe já
comprovadamente correta neste ambiente) e por já resolver o critério de aceite do card (falhar
o PR em high/critical). Se o `security` job passar a falhar com `400`/erro de registry em
produção do CI (não reproduzido aqui), trocar para `osv-scanner` é a correção recomendada — não
precisa de novo card, é o mesmo job.
**Impacto:** `.github/workflows/ci.yml` (job `security`, novo). Nenhuma dependência nova.

### D-137: Pool do `pg` com listener de `error`, timeouts de sessão e timeout de `fetch` para os gateways (CRMLAB-30)
**Decisão:** `PgDriver` ganha `pool.on('error', ...)` (loga e não derruba o processo — o `pg`
já descarta a conexão quebrada sozinho) e um listener equivalente por conexão dentro de
`transaction()`, porque o `pg-pool` remove o listener do pool exatamente durante o checkout
(o intervalo em que uma transação fica aberta). O pool passa a fixar
`idleTimeoutMillis=30s`, `connectionTimeoutMillis=5s` e, no pacote de startup,
`statement_timeout=30s` + `idle_in_transaction_session_timeout=60s` (ambos em 0/sem limite
antes, confirmado na VPS em 19/09). As migrações usam `SET LOCAL statement_timeout=0`
(`db/statement-timeout.ts`) para se isentar do limite de 30 s: um `CREATE INDEX`/`ALTER TABLE`
longo é legítimo e cortá-lo no meio de um deploy é pior que esperar. Import LIS e export
Excel/PDF foram revisados e **não** precisam de isenção: o import faz um upsert por statement
dentro de um loop de chunks (nenhum statement individual passa de 30 s, mesmo que o total
passe) e não existe export que leia/escreva no banco (o `exceljs` só lê planilha de entrada,
fora do banco). `evolution-client.ts` e `whatsapp.service.ts` passam a chamar `fetch` com
`signal: AbortSignal.timeout(...)` via o wrapper `lib/fetch-timeout.ts`, que cobre tanto a
resposta não chegar quanto o corpo nunca fechar (`fetch` resolve só nos headers). Timeout vira
`GatewayTimeoutError` (`retryable = true`), tratado pela fila (`lib/queue.ts`) como qualquer
outra falha — 10 s para Evolution (controle/texto) e Meta, 15 s para mídia do Evolution
(corpo maior, ~20 MB em base64); orçamento de `3 tentativas × timeout + backoff` fica sempre
abaixo dos 60 s do `proxy_read_timeout` do nginx.
**Motivo:** incidente de 17/09 — o Postgres piscou (ou o gateway Evolution ficou "vivo mas
mudo") e o processo caiu inteiro: sem listener de `error` no pool, um `EventEmitter` que emite
`error` sem ouvinte vira exceção não capturada; sem timeout no `fetch`, o handler ficava preso
segurando uma transação e, com ela, uma das 10 conexões do pool, até esgotar o pool inteiro.
Os dois defeitos derrubam TODOS os tenants de uma vez — não é isolado por request.
**Impacto:** `backend/src/db/pg-driver.ts`, `backend/src/db/statement-timeout.ts` (novo),
`backend/src/db/migrator.ts`, `backend/src/db/index.ts`, `backend/src/lib/fetch-timeout.ts`
(novo), `backend/src/lib/evolution-client.ts`, `backend/src/services/whatsapp.service.ts`.
Testes novos: `backend/tests/db/pg-pool-resilience.spec.ts`,
`backend/tests/whatsapp/gateway-timeout.spec.ts`. Os testes de caos reais (`docker restart`
do Postgres, `docker pause` do Evolution) ficam para a validação em homologação — não rodam
neste ambiente. **Circuit breaker no cliente Evolution foi avaliado e descartado nesta rodada**:
o `AbortSignal.timeout` + retry exponencial da fila já limitam o dano de uma falha isolada a
uma tentativa de ~10-15 s, e o volume de envio por tenant é baixo o bastante para que um estado
compartilhado de "pausa de 30 s" ganhe pouco sobre o que os timeouts já resolvem, ao custo de
mais um componente com estado para depurar. Reavaliar se o padrão de falha em homologação/
produção mostrar rajadas de timeout que o retry sozinho não absorve bem.

### D-138: `unhandledRejection`/`uncaughtException` derrubam o processo pelo MESMO shutdown do SIGTERM (CRMLAB-30)
**Decisão:** `main.ts` ganha `process.on('unhandledRejection', ...)` e
`process.on('uncaughtException', ...)`, ambos logando `event: 'process.fatal'` (com a origem
em `source`) e chamando a mesma função `shutdown()` já usada por SIGTERM/SIGINT — que fecha
WebSocket, cache e pool antes de sair — com `exitCode = 1` para diferenciar, no
`docker inspect`, queda de parada pedida.
**Motivo:** hoje as duas situações derrubam o processo sem log nenhum (Node 22) ou de forma
descoordenada; um processo que abandonou uma promise/exceção no meio não está mais confiável
(pode ter deixado transação aberta, lock preso), e servir novas requisições nesse estado é
pior que sair de forma controlada. Pedido explícito do card: mesmo tratamento para as duas,
sem meio-termo de "loga e continua" para `unhandledRejection`.
**Impacto:** `backend/src/main.ts` (função `onFatal`, reaproveitando `shutdown`).

### D-139: Rate limit e lockout de login por `INCR` atômico; fail-open/fail-closed quando o Redis cai em runtime (CRMLAB-34)
**Decisão:** `CacheService` ganha `incr(key, ttlSeconds)` — incremento atômico com TTL aplicado
só na primeira chamada (janela fixa: `INCR` + `EXPIRE` condicional). Em `RedisCache` isso roda
como um script Lua (`INCR_EX_SCRIPT`) num único round-trip ao servidor — de verdade atômico,
sem janela entre leitura e escrita para outra requisição furar. Em `MemoryCache` o corpo do
método não tem nenhum `await`, então não há ponto de interleaving possível nem sob
`Promise.all` concorrente.

`rate-limit.ts` passa a usar janela FIXA: a chave carrega o índice da janela
(`Math.floor(at / windowMs)`), então todas as requisições da mesma janela caem no mesmo `INCR`
e o limite é decidido por um único comando atômico, em vez do `get` → filtra array de
timestamps → `set` anterior (TOCTOU: duas requisições concorrentes liam o mesmo estado e as
duas passavam). `auth.service.ts` troca o contador de falha de login pelo mesmo `incr` (mantendo
a chave existente `login-failures:{email}:{ip}`, não a sugerida no card — evita quebrar o
contrato já coberto por `cache.spec.ts`) e passa a dar `DEL` no sucesso (não existia antes).

**Comportamento com Redis indisponível em RUNTIME** (distinto do fail-closed do BOOT em D-058,
que continua intocado — `verifyCacheReady`/`main.ts` seguem parando o processo se o Redis não
responder ao subir):
- **Rotas autenticadas:** fail-OPEN. Loga `event: 'cache.unavailable'` (throttle de 30s por
  processo, `logCacheUnavailable` em `lib/cache.ts`) e deixa a requisição passar sem contar
  cota. Motivo: o JWT já é a defesa primária dessas rotas; recusar TODO o tráfego autenticado
  por causa do cache trocaria uma degradação de cota por uma indisponibilidade total — pior
  para o negócio que uma janela sem rate limit.
- **Rotas públicas** (`/auth/login`, `/auth/refresh`, `/webhooks/*`): fail-CLOSED — 503
  `SERVICE_UNAVAILABLE` (novo `ApiErrorCode`, `shared/types/api.types.ts` +
  `docs/api/API_ERRORS.md`). Motivo: rate limit e lockout de login SÃO a defesa dessas rotas
  (não há JWT prévio); deixar passar sem eles é convite a força bruta. `/auth/logout` fica de
  fora de propósito — não há o que proteger e travar logout com o cache fora do ar pioraria um
  incidente sem necessidade.
- A decisão é tomada duas vezes de forma independente e redundante: no middleware
  `rate-limit.ts` (que já barra `/auth/login`/`/auth/refresh` ANTES do controller, pela ordem em
  `app.ts`) e dentro do próprio `AuthService` (`assertNotThrottled`/`registerFailure`), para que
  o serviço não dependa de estar sempre atrás do middleware para se comportar corretamente —
  é o que os testes de `auth.service` cobrem isoladamente.

Headers de cota passam a sair em dois formatos simultâneos: os `X-RateLimit-*` existentes
(mantidos — contrato já consumido) e os do draft IETF `draft-ietf-httpapi-ratelimit-headers`
(`RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`, sem prefixo `X-`). Divergência
proposital: `X-RateLimit-Reset` continua epoch absoluto (segundos desde 1970, como já era);
`RateLimit-Reset` é DELTA (segundos até o reset a partir de agora), porque é assim que o draft
define o campo — não dá para reaproveitar o mesmo valor para os dois.

**Motivo:** auditoria de 2026-09 apontou o padrão `get`+`set` como TOCTOU clássico tanto no
rate limit quanto no lockout de login (20 senhas erradas em paralelo perdiam 19 incrementos,
nunca disparando o bloqueio de 5), e o `next(err)` genérico do cache indisponível em runtime
derrubando TODAS as rotas com `INTERNAL_ERROR` — inclusive as autenticadas, que não precisavam
cair.

**Impacto:** `backend/src/lib/cache.ts` (`incr`, `RedisClientLike.incrEx`, `INCR_EX_SCRIPT`,
`logCacheUnavailable`/`resetCacheUnavailableThrottleForTest`), `backend/src/http/middleware/
rate-limit.ts` (janela fixa, `isPublicRoute`, headers duplos), `backend/src/services/
auth.service.ts` (lockout atômico + `DEL` no sucesso), `backend/src/app.ts` (`exposedHeaders`
do CORS), `shared/types/api.types.ts` (+`SERVICE_UNAVAILABLE`), `backend/src/http/errors.ts`
(catálogo), `docs/api/API_ERRORS.md`. Testes novos: `backend/tests/kernel/rate-limit.spec.ts`
(concorrência 50×`Promise.all` contra limite 10, fail-open/fail-closed com cache falhando),
`backend/tests/kernel/cache.spec.ts` (`incr`/`incrEx`), `backend/tests/auth/login.spec.ts`
(20 falhas em paralelo não furam o lockout de 5, 503 com Redis fora do ar). Não mexe em infra
(`REDIS_URL`/`maxmemory` — isso é CRMLAB-36).

### D-140: `evolution: user: "1000:1000"` avaliado e NÃO aplicado nesta rodada (CRMLAB-36)
**Decisão:** Não adicionar `user: "1000:1000"` ao serviço `evolution` em `docker-compose.prod.yml`
por enquanto. `mem_limit: 768m` e os demais itens do card foram aplicados normalmente.
**Motivo:** `evoapicloud/evolution-api:v2.3.7` é imagem de terceiro; não há como validar, a
partir deste repositório/CI, se o processo aceita rodar como uid 1000 com o volume de sessão
Baileys que já está em produção (permissões do volume, escrita de arquivo de sessão, etc.).
Aplicar às cegas e descobrir em produção que o container não sobe mais é pior do que manter o
risco documentado (o card já registra: hoje roda como root, é o único serviço nessa condição).
**Impacto:** Nenhum no código. Pendência de validação manual: testar `user: "1000:1000"` em
homologação primeiro (subir a stack, parear um número de teste, confirmar que a sessão
persiste depois de um restart do container) antes de replicar em produção. Ver
`docs/STATUS.md` (entrada CRMLAB-36) para o registro da pendência.

### D-141: Backend com UMA imagem para os dois ambientes; frontend com DUAS (CRMLAB-36)
**Decisão:** O job `docker` do CI publica `crm-lab-backend` no GHCR com três tags apontando pro
MESMO digest (`:<sha>`, `:hml-<sha>`, `:latest`) mas builda e publica o `crm-lab-frontend`
**duas vezes** — uma com os build-args default (produção, tag `:<sha>`) e outra com
`VITE_APP_ENV=homologacao` (tag `:hml-<sha>`). `IMAGE_TAG` em `deploy.sh` continua com o
mesmo prefixo `hml-` de sempre (`ENVIRONMENTS.md`), então `docker-compose.prod.yml` não muda a
lógica de tag por ambiente — só ganha o prefixo `${IMAGE_REGISTRY:-}`.
**Motivo:** o backend não tem NENHUMA diferença de build-time entre os dois ambientes — tudo
que muda (URL, segredo, `APP_ENV`) é variável de runtime injetada pelo compose. Publicar uma
imagem só e apontar duas tags pra ela evita build duplicado e mantém as duas stacks rodando o
mesmo binário verificado pelo CI. O frontend é diferente: `VITE_APP_ENV` (e as demais `VITE_*`)
são build-time — o Vite inlina no bundle (`frontend/Dockerfile`, `DEPLOYMENT.md` §2) — então
produção e homologação são, de fato, dois artefatos distintos; publicar só um dos dois faria a
outra stack rodar com o selo de ambiente errado na tela.
**Impacto:** `.github/workflows/ci.yml` (job `docker`, três steps novos de publicação),
`docker-compose.prod.yml` (`image:` com `${IMAGE_REGISTRY:-}` nos três serviços que usam
imagem própria — `migrate`, `backend`, `frontend`), `scripts/deploy.sh` (`pull` no lugar de
`build`, com fallback). Nada muda no cálculo de `IMAGE_TAG`/`PREFIXO_TAG` existente.

### D-142: Refresh token em cookie httpOnly, access token só em memória, CSP em Report-Only (CRMLAB-32)
**Decisão:** `POST /auth/login` e `POST /auth/refresh` gravam o refresh token em
`Set-Cookie: crm_refresh=<token>; HttpOnly; Secure (só produção/homologação); SameSite=Strict;
Path=/api/v1/auth`, e o corpo JSON deixa de trazer `refreshToken` (`LoginResponse`/
`RefreshResponse` em `shared/types/auth.types.ts`). `POST /auth/refresh` lê o cookie primeiro,
com fallback depreciado para `refreshToken` no corpo (remoção prevista 2026-10-04) e exige o
header `X-Requested-With: crm-lab` como camada extra de CSRF. `POST /auth/logout` limpa o
cookie (`Max-Age=0`) além de revogar a família. No frontend, `auth.store.ts` para de persistir
`tokens` no `localStorage` — só `user`/`tenant`/`theme` — e o access token vive só em memória;
toda carga de página chama `POST /auth/refresh` (cookie vai sozinho, mesmo origin) antes de
renderizar o router (`useSessionBootstrap`, `App.tsx`), trocando o cookie por um access token
novo. `nginx/frontend.conf` ganha `Content-Security-Policy-Report-Only` (não enforce ainda) e
`Permissions-Policy`.
**Motivo:** achado de severidade Alta da auditoria de segurança — a sessão inteira (access de
15min E refresh de 7 dias, rotativo) ficava legível por qualquer JavaScript no origin via
`localStorage`, e a SPA não tinha CSP nenhuma. Não há `dangerouslySetInnerHTML`/`innerHTML`
hoje, mas o vetor é dependência de terceiros (jspdf, recharts, xlsx) ou descuido futuro — com
dado de saúde de paciente em jogo, um XSS que rouba `localStorage` rouba a sessão inteira por
7 dias. `HttpOnly` fecha esse vetor para o refresh; o access token curto em memória reduz a
janela do que sobra. CSP entra em `Report-Only` (não `Content-Security-Policy` enforce) porque
a SPA nunca foi auditada contra uma política — enforce direto arriscaria quebrar produção sem
aviso; a promoção para enforce é decisão separada, após ~1 semana observando os relatórios de
violação em homologação.
**Impacto:** `backend/src/controllers/auth.routes.ts` (cookie-parser só neste router),
`backend/src/services/auth.service.ts` (`LoginResult`/`RefreshResult` internos, com
`refreshToken`, distintos do contrato público), `backend/package.json` (+`cookie-parser`),
`shared/types/auth.types.ts`, `frontend/src/stores/auth.store.ts`, `frontend/src/api/client.ts`,
`frontend/src/hooks/useSession.ts` (`useSessionBootstrap`), `frontend/src/App.tsx`,
`nginx/frontend.conf`. NÃO mexeu em `frontend/src/api/ws.ts` (WebSocket) — isso é CRMLAB-33,
que depende deste card. CORS geral (`app.ts`) continua com `credentials: false` — nginx já
serve SPA e API no mesmo origin, então o cookie não precisa de CORS com credenciais.

### D-143: Mesmo origin também em dev/E2E — proxy do Vite para `/api` e `/ws` (CRMLAB-32)
**Decisão:** `frontend/vite.config.ts` ganha `server.proxy` encaminhando `/api` e `/ws` para
`http://localhost:3000` (`ws: true` no segundo). `frontend/.env.example` e o job `e2e` de
`.github/workflows/ci.yml` passam a usar `VITE_API_URL=/api/v1` e `VITE_WS_URL=/ws`
(relativos) também em dev — antes só produção usava caminho relativo (D-051); dev apontava
direto para `http://localhost:3000`, uma origin diferente por porta.
**Motivo:** o refresh do D-142 vive num cookie `HttpOnly`, e cookie só volta em requisição
**same-origin** (porta inclusa). Com `VITE_API_URL` absoluto, todo `POST /auth/refresh` feito
pelo browser saía de `localhost:5173` para `localhost:3000` — origin diferente, cookie nunca
volta — e o `useSessionBootstrap` (D-142) via 401 a cada carga de página, jogando qualquer
sessão de volta para `/login`. Confirmado ao vivo: a suíte E2E inteira (76 de 123 specs)
falhava exatamente assim depois do merge do CRMLAB-32 — todo teste que fazia `page.goto` para
uma rota autenticada caía em `/login` porque o bootstrap nunca conseguia trocar o cookie por um
access token. O proxy do Vite resolve isso do MESMO jeito que o nginx resolve em produção
(D-051): dev, E2E e produção passam a compartilhar a mesma regra — "o browser nunca faz
requisição cross-origin para a API".
**Impacto:** `frontend/vite.config.ts`, `frontend/.env.example`, `.github/workflows/ci.yml`
(env do job `e2e`), `docs/guides/CONVENTIONS.md`, `docs/guides/DEVELOPMENT.md`,
`frontend/src/api/client.ts` (comentário de `resolveMediaUrl` atualizado — a distinção
dev-absoluto/prod-relativo que ele descrevia deixou de existir). Nenhuma mudança de código de
produção: `VITE_API_URL`/`VITE_WS_URL` do `frontend/Dockerfile` já eram relativos desde D-051.

### D-144: `add_header` repetido nas locations do nginx que também declaram `add_header` (CRMLAB-32, pós-deploy)
**Decisão:** `nginx/frontend.conf` passa a repetir os 5 headers de segurança do nível `server`
(`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`,
`Content-Security-Policy-Report-Only`, `Permissions-Policy`) dentro de `location = /index.html`
(todos os 5) e `location /assets/` (os 3 que não são específicos de documento — sem CSP/
Permissions-Policy, que só fazem sentido na resposta do documento).
**Motivo:** achado ao vivo no primeiro deploy do CRMLAB-32 em homologação — `curl -I` na raiz
não trazia NENHUM dos 5 headers, apesar de estarem corretos no `server {}`. Causa: pegadinha
documentada do próprio nginx — quando uma `location` declara seu PRÓPRIO `add_header`, ela para
de herdar QUALQUER `add_header` do nível acima, silenciosamente. `location = /index.html` e
`location /assets/` já tinham `add_header Cache-Control` antes do CRMLAB-32 existir (Onda 5), e
`/` sempre cai em `/index.html` via `try_files` — ou seja, a resposta que o navegador realmente
recebe como "o documento" nunca teve CSP nem X-Frame-Options desde que esses headers foram
escritos, e nada no CI pegou isso (testes de unidade não sobem o nginx de verdade; o E2E roda
contra o Vite dev server, que não usa este arquivo).
**Impacto:** só `nginx/frontend.conf`. Validado com `nginx -t` + um container real servindo
`index.html` e `curl -I` confirmando os 5 headers na resposta. Lição para o próximo header novo
neste arquivo: qualquer `add_header` adicionado ao `server {}` PRECISA ser copiado para as duas
locations que têm `add_header` próprio, ou vira letra morta — comentário no arquivo aponta para
esta decisão.

### D-145: Pool conecta com `crm_login` (sem superuser) em vez do dono do banco (CRMLAB-38)
> **Corrigida pela D-165:** o `NOBYPASSRLS` abaixo estava errado e quebrava login e webhook.
> Leia a D-165 antes de usar esta decisão.

**Decisão:** migração `020_crm_login_role.sql` cria a role `crm_login` (`LOGIN NOSUPERUSER
NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`), membro de `crm_app` — herda por `INHERIT`
os mesmos `GRANT`s de SELECT/INSERT/UPDATE/DELETE de D-002, sem ser dona de nada. A role NÃO
recebe senha na migração; apontar `DATABASE_URL` para ela e rodar `ALTER ROLE crm_login WITH
PASSWORD '...'` é **pendência manual na VPS** (`docs/guides/DEPLOYMENT.md`). O job `migrate` do
compose continua conectando como a role dona, que é quem precisa de DDL.
**Motivo:** a pool conecta hoje como o `POSTGRES_USER` do container, que a imagem oficial cria
como superuser. Dentro de transação com tenant a app troca para `crm_app` via `SET LOCAL ROLE`
(D-002), mas todo caminho `withoutTenant()` — login, `/platform/*`, lookup de tenant do webhook,
seeds — nunca troca: roda com DDL, `BYPASSRLS` e `DROP TABLE` na mão. Nenhuma SQLi foi
encontrada na auditoria (todo valor por bind, `ORDER BY` por allow-list); isto é defesa em
profundidade, não correção de falha explorada. Senha em migração versionada é senha vazada no
git — daí a role nascer sem senha e o resto ser passo manual.
**Impacto:** `backend/migrations/020_crm_login_role.sql`, `docs/guides/DEPLOYMENT.md`,
`docs/database/SCHEMA.md`.
### D-146: Índice nas 15 FKs sem índice, sem `CONCURRENTLY` (CRMLAB-38)
**Decisão:** `021_fk_indexes.sql` cria `idx_*` (`IF NOT EXISTS`) nas 15 foreign keys que não
tinham índice, com `CREATE INDEX` comum — não `CONCURRENTLY`.
**Motivo:** FK sem índice vira SEQ SCAN em `DELETE` na tabela pai e em qualquer JOIN pelo lado
filho. O banco tem 13 MB hoje, então o ganho é zero agora e o custo de esperar só cresce.
`CONCURRENTLY` foi descartado porque o migrator roda cada arquivo dentro de uma transação
própria e `CREATE INDEX CONCURRENTLY` não pode rodar em transação — suportá-lo exigiria um
modo "migração fora de transação" no runner, desproporcional para um índice que neste volume
sai instantâneo. Reavaliar se o volume crescer a ponto do lock incomodar em produção.
**Impacto:** `backend/migrations/021_fk_indexes.sql`, `docs/database/SCHEMA.md`.
### D-147: Lock de migração é `pg_advisory_xact_lock` pedido DENTRO da transação de cada migração (CRMLAB-38)
**Decisão:** cada migração pendente roda em sua própria transação, que começa pedindo
`pg_advisory_xact_lock(hashtext('crm_lab_migrate'))` e, **já com o lock na mão**, relê
`schema_migrations` para aquele arquivo antes de aplicá-lo. Não existe transação externa
envolvendo o loop.
**Motivo:** dois deploys disparados juntos aplicariam a mesma migração em paralelo. `deploy.sh`
já roda o job `migrate` sozinho — isto é segunda linha de defesa, não substituta da primeira.
Dois detalhes que a primeira versão desta decisão errou e o teste pegou:
1. **O lock NÃO pode ficar numa transação externa que envolva o loop.** O driver de PGlite
   (`pglite-driver.ts`, usado em todo teste e em dev sem `DATABASE_URL`) serializa cada
   `query`/`transaction` numa fila de uma conexão só: a transação externa esperaria o loop
   terminar e o loop esperaria a fila que a externa segura — deadlock, e a suíte inteira caiu
   em timeout de 60 s. O lock por migração não tem esse problema: nenhuma chamada aninha.
2. **Serializar não basta; é preciso reler.** O `SELECT` de `schema_migrations` feito antes do
   loop está obsoleto para o segundo runner, que fica bloqueado no lock justamente enquanto o
   primeiro aplica e commita. Sem o `SELECT ... WHERE name = $1` de dentro da transação, ele
   acordaria com a lista velha e aplicaria o arquivo de novo — o lock teria serializado a dupla
   aplicação em vez de impedi-la. Arquivo já aplicado por outro runner entra em `skipped`.
`pg_advisory_xact_lock` (transação) e não lock de sessão porque `db.query` fora de transação
usa o pool e cada chamada pode sair por uma conexão diferente; um lock de sessão pedido numa
conexão e liberado por engano noutra ficaria preso até a conexão fechar, e o pool reaproveita
conexões ociosas (D-030). O lock de transação nasce e morre preso à conexão da transação e
libera sozinho no COMMIT/ROLLBACK. Falha de uma migração continua não desfazendo as anteriores.
**Impacto:** `backend/src/db/migrator.ts`, `backend/tests/kernel/migrator.spec.ts`.
### D-148: Redact do logger ampliado preventivamente; corpo de erro do Evolution cortado em 200 chars (CRMLAB-38)
**Decisão:** `REDACT_PATHS` ganha `apikey`/`apiKey`/`secret`/`webhookSecret`/`contentBase64`/
`email`/`phone`, cada um também na forma `*.<campo>` (um nível de aninhamento), e passa a ser
`export` só para o teste conseguir afirmar a lista. O corpo de erro que o `evolution-client`
embute na mensagem do `Error` cai de 500 para 200 caracteres.
**Motivo:** nenhum dos campos novos tinha vazamento real no momento do card (grep vazio) — mas
o próximo `logger.info({ payload })` que incluir um deles vaza sem isto; o custo de listar é
nulo. `REDACT_PATHS` é exportado apenas para teste porque o pino fica `enabled: false` em
`NODE_ENV=test`, então não há saída renderizada para capturar: o teste verifica que o campo
está na lista, não o log final. Os 500 chars do corpo de erro do gateway vão para o log via
`queue.job_attempt_failed` e podem ecoar dado de sessão/número do terceiro; 200 ainda
identificam a causa para debug.
**Impacto:** `backend/src/lib/logger.ts`, `backend/src/lib/evolution-client.ts`,
`backend/tests/kernel/logger-redact.spec.ts`.
### D-149: Anti-replay nos webhooks por hash do corpo no Redis (10 min); janela de timestamp avaliada e DESCARTADA (CRMLAB-38)
**Decisão:** antes de aceitar um webhook autenticado, `authenticate()` calcula `sha256(rawBody)`
e guarda `webhook:replay:<tenantId>:<digest>` no Redis por 600 s; corpo já visto é recusado.
Essa é a **única** camada nova. Uma segunda camada — recusar payload da Meta cujo timestamp de
mensagem fosse mais velho que 5 min — foi implementada, testada e **removida antes do merge**.
**Motivo:** HMAC e token provam que o remetente é legítimo, não que a requisição é nova — um
corpo capturado é reenviável indefinidamente com assinatura válida.
`messages.external_id` (migração 019) já impede duplicar a *mensagem*; o que sobra são callbacks
de status/conexão repetidos, que não têm `external_id` para colidir. O TTL é curto porque o alvo
é o replay logo em seguida (janela realista de MITM ou proxy reentregando), não guardar hash
para sempre.

A janela de timestamp saiu porque **a Meta retenta webhook falho por até 7 dias**. Recusar por
idade significa descartar em silêncio toda reentrega legítima depois de qualquer indisponibilidade
maior que a janela — exatamente a situação em que essas mensagens mais importam. O ganho de
segurança adicional era quase nulo: dentro da janela quem barra é o hash acima, e fora dela a
UNIQUE de `external_id` impede a duplicata da mensagem. Trocar perda real de mensagem por defesa
em profundidade redundante é o negócio errado. O custo disso apareceu como 12 testes de webhook
quebrando: os fixtures usam um epoch fixo de 2024, e o teste estava certo — quem estava errado
era a regra. `tests/webhooks/replay-guard.spec.ts` guarda a regressão com um payload de 2024 que
**precisa** passar na primeira entrega e só ser barrado na segunda.
**Impacto:** `backend/src/controllers/webhook.routes.ts`,
`backend/tests/webhooks/replay-guard.spec.ts`.
### D-150: `deploy.sh` exige CI verde no commit, com `gh` autenticado na VPS (CRMLAB-38)
**Decisão:** antes de buildar, `scripts/deploy.sh` consulta `gh run list --commit <SHA> --branch
main --workflow CI` e aborta se a conclusão não for `success` — inclusive quando não há run
nenhum para o SHA, ou quando a consulta falha. `gh` ausente ou não autenticado também aborta,
com mensagem dizendo para rodar `gh auth login` (passo manual, uma vez, fora do script).
**Motivo:** o script já conferia árvore limpa e (em produção) tag igual à versão, mas nunca
perguntou ao GitHub se aquele commit passou no CI — buildava e subia com o workflow vermelho se
alguém rodasse o deploy sem olhar o PR. Abortar quando a checagem não pode ser feita, em vez de
pular em silêncio, é deliberado: uma verificação que se desliga sozinha é pior que não existir,
porque dá a impressão de cobertura.
**Impacto:** `scripts/deploy.sh`, `docs/guides/DEPLOYMENT.md`.

**Correção da revisão (2026-09-21):** o filtro `--branch main` saiu. O fluxo documentado de
homologação é `deploy.sh --ref <branch da onda>`, e o run de CI daquele commit fica atribuído à
branch dele, nunca a `main` — com o filtro fixo, TODO deploy de hml por `--ref` abortava com
`sem_run`. O filtro por commit já é exato; a branch só restringia sem ganho.

**Emenda (2026-09-22) — `--sem-ci`, com data de validade.** A trava abortava também quando o CI
**não podia** rodar: com a cota do GitHub Actions estourada desde 21/09/2026, os cinco jobs param
em 2 s e todo deploy trava — homologação inclusive, que é justamente onde se valida uma mudança
que o CI não validou. `--sem-ci` abre essa porta, e **só** essa: aborta em produção, exige
`SEM CI` digitado mais um motivo não vazio, e repete o motivo na última linha do deploy.

Isto é **dívida consciente, não um novo padrão.** A pergunta que a flag responde é "o CI não pode
rodar"; ela não deve responder "o CI ficou vermelho e eu tenho pressa" — para isso o lugar é o
código. Condição de saída e o que fazer está em `docs/STATUS.md` → "Dívida: `--sem-ci`". Se você
está lendo isto depois de 01/10/2026 e a flag ainda existe sem ninguém ter decidido mantê-la,
ela passou do prazo: leve para revisão em vez de usar.
### D-151: WebSocket autentica pelo cookie httpOnly do refresh; Path do cookie alarga para `/`; Origin verificado no upgrade (CRMLAB-33)
**Decisão:** `/ws` deixa de aceitar `?token=<accessToken>` na URL. O handshake de upgrade passa a
ser autenticado pelo cookie httpOnly `crm_refresh` (o mesmo do CRMLAB-32/D-142), lido e
verificado manualmente em `ws-hub.ts` (o upgrade de WebSocket não passa pelos middlewares do
Express, `cookie-parser` incluído — daí `backend/src/lib/cookies.ts`, parser mínimo só para isso).
Duas mudanças que essa escolha exigiu e não estavam no escopo original do card:
1. **`Path` do cookie alarga de `/api/v1/auth` para `/`.** Um cookie só aceita um `Path`; o
   handshake em `/ws` também precisa recebê-lo. `HttpOnly` + `SameSite=Strict` continuam sendo a
   defesa real contra roubo/CSRF do refresh — `Path` estreito só reduzia quais rotas o recebiam
   automaticamente, e o item 2 cobre o risco de CSRF específico do WS melhor do que `Path` cobria.
2. **Header `Origin` do upgrade é verificado contra `env.corsOrigins` e a conexão é recusada (sem
   completar o handshake) se não bater.** WebSocket NÃO respeita a Same-Origin Policy do jeito que
   `fetch`/XHR respeitam: o browser manda o cookie no handshake mesmo que a página que abriu a
   conexão esteja em outro domínio (classe conhecida: WebSocket CSRF). Autenticar só pelo cookie
   sem checar `Origin` abriria a porta pra qualquer site abrir `wss://.../ws` a partir do browser
   de uma vítima logada e ler o realtime dela — isso NÃO existia como risco antes porque o design
   anterior exigia o access token na URL, que um site de terceiro não tem como obter.
3. **Cookie ausente/inválido/expirado fecha com o código `WS_CLOSE_UNAUTHORIZED` (4401,
   `@crm-lab/shared`) DEPOIS de completar o handshake (101), não antes.** Um `4xx` cru na resposta
   HTTP do upgrade não é observável pelo `WebSocket` do browser (limitação da própria API —
   `onclose` chegaria com o código genérico `1006`), e o cliente PRECISA distinguir "sessão
   vencida, tento refresh antes de reconectar" de "rede caiu, só espero o backoff". Só o Origin
   errado (item 2) é recusado cru — não há cliente legítimo cujo UX dependa de ler esse motivo.
**Motivo:** o card pedia só tirar o token da URL (vazava no log de acesso do Caddy); a Opção C
citada no card ("se o cookie httpOnly vier antes, ele resolve sozinho") só resolve de fato depois
de tratar os dois pontos acima, que não estavam escritos no card original.
**Impacto:** `backend/src/lib/ws-hub.ts` (Origin + cookie + heartbeat + limite de 5 sockets/
usuário — ver STATUS.md para o resto do escopo do card), `backend/src/lib/cookies.ts` (novo,
fonte única do nome/path/parse do cookie — `auth.routes.ts` passa a importar de lá em vez de
declarar localmente), `backend/src/main.ts` (`createWsHub({ allowedOrigins })`),
`shared/types/websocket.types.ts` (+`WS_CLOSE_UNAUTHORIZED`), `frontend/src/api/ws.ts` (sem
`?token=`; `onclose` com esse código dispara `refreshAccessToken()` antes de reconectar),
`docs/api/API_CONTRACTS.md`, `docs/contracts/FRONTEND_BACKEND.md`, `docs/architecture/
SECURITY.md`, `docs/guides/ENVIRONMENTS.md`.
### D-152: `refresh-cookie.ts` (como o cookie é GRAVADO) separado de `lib/cookies.ts` (nome e Path) (CRMLAB-35)
**Decisão:** `cookieOptions`, `setRefreshCookie` e `clearRefreshCookie` saem de dentro de
`auth.routes.ts` (onde eram funções privadas do módulo) para `backend/src/http/refresh-cookie.ts`,
que importa `REFRESH_COOKIE_NAME`/`REFRESH_COOKIE_PATH` de `backend/src/lib/cookies.ts`
(CRMLAB-33/D-151) e os re-exporta. `auth.routes.ts` e `user.routes.ts` importam daí.
**Motivo:** `PATCH /users/me/password` precisa LER o mesmo cookie que `auth.routes.ts` escreve,
para identificar a sessão atual e poupá-la da revogação em massa — duplicar nome/path/flags em
dois controllers é como duas fontes de verdade divergem sem ninguém perceber (uma rota muda
`SameSite` e a outra não). A divisão em DOIS arquivos não é cerimônia: `lib/cookies.ts` precisa
ser importável pelo handshake de WebSocket, que não tem `Response` do Express nenhum; tudo que
depende do `Response` fica em `http/refresh-cookie.ts`, fora do alcance dele.

**Este card NÃO decide o `Path` do cookie.** A versão original desta decisão ampliava o `Path` de
`/api/v1/auth` para `/api/v1` por conta própria; o CRMLAB-33, desenvolvido em paralelo, já amplia
para `/` (D-151) porque o handshake de `/ws` também precisa do cookie. `/` contém `/api/v1`, logo
a necessidade deste card está atendida e uma segunda decisão sobre o mesmo atributo só criaria
duas fontes de verdade para um cookie que só aceita um `Path`.
**Impacto:** `backend/src/http/refresh-cookie.ts` (novo), `backend/src/lib/cookies.ts` (do
CRMLAB-33, reusado), `backend/src/controllers/auth.routes.ts` (imports trocados, comportamento
idêntico), `backend/src/controllers/user.routes.ts` (import novo).
### D-153: Política de senha nova — mínimo 10 chars + lista curta de senhas triviais, sem `zxcvbn` (CRMLAB-35)
**Decisão:** `PATCH /users/me/password` exige `newPassword` com pelo menos 10 caracteres E fora
de uma lista embutida de ~20 senhas triviais comuns (`senha123`, `12345678910`, etc. —
`backend/src/lib/password-policy.ts`). Não usa `zxcvbn` nem serviço externo de força de senha.
**Motivo:** o card sugeria `zxcvbn` (score ≥ 3) OU uma lista de senhas comuns. `zxcvbn` é uma
dependência de ~800 KB (dicionários embutidos) só para uma tela de troca de senha — peso
desproporcional ao ganho, quando `MIN_PASSWORD_LENGTH` já subiu de 8 (criação de usuário,
`user.service.ts`) para 10 aqui, e uma lista curta pega o caso mais comum (reusar a mesma senha
óbvia). YAGNI: se um dia a auditoria pedir scoring de verdade, troca-se a função interna por
`zxcvbn` sem mexer no contrato da API.
**Impacto:** `backend/src/lib/password-policy.ts` (novo), `backend/src/services/auth.service.ts`
(`changePassword`). `MIN_PASSWORD_LENGTH` (8, `user.service.ts`, criação de usuário por admin)
NÃO mudou — é uma tela diferente (admin criando conta de outra pessoa), fora do escopo deste
card.
### D-154: Expiração absoluta de 30 dias por família de refresh (`TIMESTAMPTZ` + `revoked_reason`); desativação aceita a janela de 15 min do access token (CRMLAB-35)
**Decisão:** `refresh_tokens` ganha `absolute_expires_at` (migração 022): gravado no LOGIN como
`now + JWT_REFRESH_ABSOLUTE_TTL` (env var, default 30 dias) e CARREGADO para a frente em cada
rotação — a família não ganha teto novo a cada refresh, senão "absoluto" não seria absoluto.
Passado o teto, o próximo refresh cai em `REFRESH_TOKEN_INVALID` mesmo com o token ainda dentro
dos 7 dias rotativos. Ao desativar usuário (`PATCH /users/:id`, `isActive: false`), todas as
famílias de refresh são revogadas na mesma transação; o access token de até 15 min já emitido
NÃO é invalidado por denylist — a janela é aceita (o card dava as duas opções).

Dois detalhes que só apareceram quando os testes do card foram escritos, ambos corrigidos aqui:

1. **A coluna é `TIMESTAMPTZ`, não `TIMESTAMP` como as vizinhas.** `absolute_expires_at` é a
   primeira coluna de data desta tabela que faz *round-trip*: é lida do banco e gravada de volta
   a cada rotação. Em `TIMESTAMP` naive o driver devolve um `Date` interpretando o valor como
   hora **local**, enquanto a escrita manda `toISOString()` em **UTC** — o teto andava para
   frente o equivalente ao fuso a cada rotação (3 h em UTC-3). Uma sessão ativa empurraria o
   próprio teto indefinidamente, que é exatamente o que este card existe para impedir.
   `expires_at` e `revoked_at` continuam `TIMESTAMP` porque nunca são regravados a partir do que
   foi lido; a comparação delas tem o mesmo desvio de fuso, com efeito de 3 h numa janela de
   7 dias — anotado como dívida, fora do escopo deste card.
2. **`revoked_reason` separa "rotacionado" de "derrubado por segurança".** A detecção de roubo
   (D-015) trata qualquer token revogado que reapareça como reuso e derruba a família inteira.
   Com a troca de senha revogando as outras sessões em massa, o próximo refresh de outro
   navegador — comportamento normal, não ataque — derrubava também a sessão que acabara de
   trocar a senha, tornando o "revoga todas MENOS a atual" inútil na prática. `revokeByHash`
   (rotação) marca `'rotated'` e continua disparando a detecção; as revogações em massa marcam
   `'security'` e apenas recusam aquele token. `NULL` (linhas anteriores à migração) é lido como
   `'rotated'`, preservando o comportamento anterior.
**Motivo:** sem teto absoluto, um refresh rotativo mantém a MESMA sessão viva para sempre —
dispositivo perdido continua logado enquanto alguém abrir o app nele, mesmo trocando de token a
cada 15 min. Denylist no Redis para o access token do usuário desativado foi descartada por
YAGNI: adiciona um `jti` + TTL por token gerado (custo em toda requisição autenticada) para
fechar uma janela de no máximo 15 minutos — desproporcional ao risco hoje.
**Impacto:** `backend/migrations/022_refresh_tokens_absolute_expiry.sql`,
`backend/src/repositories/refresh-token.repository.ts` (`absoluteExpiresAt` e `revokedReason` em
toda leitura/escrita, `revokeAllForUserExcept`), `backend/src/services/auth.service.ts`
(`issueRefreshToken` carrega o teto adiante, `refresh()` checa o teto e o motivo da revogação),
`backend/src/services/user.service.ts` (`update()` revoga ao desativar),
`backend/src/config/env.ts` (`JWT_REFRESH_ABSOLUTE_TTL`), `docs/database/SCHEMA.md`.
### D-155: Limpeza de `refresh_tokens` expirados via `setInterval` no boot, sem scheduler novo (CRMLAB-35)
**Decisão:** `main.ts` roda `deleteExpiredOrRevoked` uma vez no boot e depois a cada 24h via
`setInterval` (`.unref()` — não impede o processo de sair). Sem `pg_cron`, sem lib de jobs nova.
Best-effort: falha loga e não derruba o processo nem o boot.
**Motivo:** o projeto não tem scheduler (CLAUDE.md/AGENTS.md não listam um; introduzir um só
para isto seria dependência nova desproporcional). Volume é baixo (34 linhas hoje, crescimento
linear com uso) — não é uma tarefa que precise de garantia de execução distribuída, só não
deixar a tabela crescer para sempre. `withoutTenant` é usado aqui porque a limpeza é
manutenção cross-tenant por natureza (não serve requisição de tenant nenhum) — terceiro uso
legítimo, além dos dois já documentados em `db/types.ts` (login, console de plataforma); o
comentário de `withoutTenant` foi atualizado para listar os três.
**Impacto:** `backend/src/main.ts`, `backend/src/repositories/refresh-token.repository.ts`
(`deleteExpiredOrRevoked`), `backend/src/db/types.ts` (comentário de `withoutTenant`).
### D-156: Guard de anti-replay atômico (`incr`) e isento para `CONNECTION_UPDATE` (CRMLAB-38)
**Decisão:** `isReplay` passa a usar `cache.incr(key, ttl) > 1` em vez de `get` seguido de
`set`, e `CONNECTION_UPDATE` fica fora da guarda (`replayExempt`).
**Motivo:** dois problemas achados na revisão do card. (1) `get`-então-`set` não é atômico:
dois replays idênticos chegando juntos liam `null` os dois e passavam os dois — `incr` é atômico
nas duas implementações de `CacheService` (`INCR` no Redis, contador único no `MemoryCache`) e
já renova o TTL. (2) O corpo de um `CONNECTION_UPDATE` não tem id nem timestamp: um `state:
'open'` é byte a byte igual ao `open` anterior. Num flap open → close → open dentro dos 10 min
de TTL, o segundo `open` era descartado como replay e o canal ficava marcado como desconectado
no banco, na tela e no WS até o próximo flap — dano maior que o replay que a guarda evita, ainda
mais porque reaplicar estado de conexão é idempotente.
**Impacto:** `backend/src/controllers/webhook.routes.ts`,
`backend/tests/webhooks/replay-guard.spec.ts`. D-149 continua valendo para todo o resto.
### D-157: `SET LOCAL statement_timeout` vem ANTES do advisory lock da migração (CRMLAB-38)
**Decisão:** em `migrator.ts`, `setStatementTimeout(tx, NO_STATEMENT_TIMEOUT)` é a primeira
instrução da transação, antes de `pg_advisory_xact_lock`.
**Motivo:** a ESPERA pelo lock também é uma instrução e herdava o `statement_timeout=30s` que o
`PgDriver` fixa na sessão (D-030/CRMLAB-30). O segundo runner abortava com 57014 exatamente
quando a primeira migração demora mais de 30 s — que é o único caso em que o lock (D-147) tem
alguma função. A ordem invertida desarmava a proteção justamente no cenário para o qual foi
escrita.
**Impacto:** `backend/src/db/migrator.ts`. D-147 continua valendo.
### D-158: WebSocket confere a sessao no BANCO no handshake e revalida a cada 5 min (CRMLAB-33)
**Decisão:** `WsHubOptions.validateSession` (ligado em `main.ts` a
`refreshSessionIsLive`) repete no handshake as checagens que `/auth/refresh` faz — linha em
`refresh_tokens`, `revoked_at`, expiração, `user.is_active`, `tenant.is_active` — sem rotacionar
nada e sem derrubar família em caso de reuso. Sockets já abertos são reconferidos a cada 10
ciclos de heartbeat (~5 min). Handshake é fail-closed (erro na checagem recusa); socket já
aberto é fail-open (soluço do Postgres não derruba o realtime inteiro).
**Motivo:** achado HIGH da revisão do PR #47. `verifyRefreshToken` prova assinatura e validade,
nada mais — um refresh revogado no logout, já rotacionado, ou de usuário/tenant desativado
abria um WebSocket com realtime completo do tenant por até `JWT_REFRESH_TTL` (7 dias), enquanto
o MESMO token era recusado em `/auth/refresh`. O esquema antigo (`?token=` com access token)
expunha no máximo os 15 min do access: sem esta checagem, o card teria PIORADO a janela que veio
consertar. Não rotacionar aqui é deliberado — rotacionar brigaria com o refresh do próprio
cliente, e derrubar a família daria a quem capture um token velho um jeito barato de deslogar o
dono.
**Impacto:** `backend/src/lib/ws-hub.ts`, `backend/src/services/auth.service.ts`,
`backend/src/main.ts`. D-151 continua valendo.
### D-159: `Set-Cookie` de expiração no path antigo do refresh, por uma release (CRMLAB-33)
**Decisão:** toda resposta que grava ou limpa `crm_refresh` manda também um `Set-Cookie` de
expiração em `Path=/api/v1/auth` (`LEGACY_REFRESH_COOKIE_PATH`), depois do cookie válido. Sai
quando não houver mais sessão aberta de antes da v1.13.0 — `JWT_REFRESH_TTL` (7 dias) após o
deploy desta onda.
**Motivo:** achado HIGH da revisão dos PRs #47 e #49. Cookie é identificado por (nome, domínio,
PATH): gravar em `/` não substitui o que já está em `/api/v1/auth` (D-142, em produção desde a
v1.12.0) — o usuário fica com os dois, os dois são enviados em `/auth/refresh`, o de path mais
específico vem primeiro (RFC 6265 §5.4) e o `cookie-parser` fica com a primeira ocorrência. A
rota leria eternamente o token VELHO: a primeira renovação o consome e rotaciona, a segunda o
reapresenta já revogado, dispara a detecção de reuso (D-015) e derruba a família — logout
forçado, em loop, de todo mundo que estivesse logado no momento do deploy, por 7 dias. Ordem
(válido primeiro, expiração depois) importa para cliente ingênuo que só olha o nome do cookie.
**Impacto:** `backend/src/lib/cookies.ts`, `backend/src/controllers/auth.routes.ts`. Mesma
correção nos dois cards da onda, arquivo idêntico nos dois.
### D-160: eviction por teto de sockets usa código de close próprio (4409) (CRMLAB-33)
**Decisão:** o socket mais antigo derrubado pelo teto de 5 por usuário é fechado com
`WS_CLOSE_TOO_MANY_SOCKETS` (4409), não `terminate()`; o cliente não reconecta nesse código.
**Motivo:** achado MEDIUM da revisão do PR #47. `terminate()` chega no browser como 1006, que o
cliente lê como queda de rede e reconecta na hora — com 6 abas abertas, cada reconexão
estourava o teto de novo e evictava a próxima mais velha, para sempre, e cada reconexão dispara
`invalidateQueries()` naquela aba. O teto virava um gerador de carga.
**Impacto:** `shared/types/websocket.types.ts`, `backend/src/lib/ws-hub.ts`,
`frontend/src/api/ws.ts`.
### D-161: `Set-Cookie` de expiração no path antigo do refresh, por uma release (CRMLAB-35)
**Decisão:** toda resposta que grava ou limpa `crm_refresh` (login, refresh, logout, troca de
senha) manda também um `Set-Cookie` de expiração em `Path=/api/v1/auth`
(`LEGACY_REFRESH_COOKIE_PATH`), depois do cookie válido. Sai 7 dias
(`JWT_REFRESH_TTL`) após o deploy desta onda.
**Motivo:** achado HIGH da revisão — mesmo achado do PR #47, mesma correção (ver D-159; o
arquivo `lib/cookies.ts` é idêntico nos dois cards). Cookie é identificado por (nome, domínio,
PATH): gravar em `/` não substitui o de `/api/v1/auth` (D-142, em produção desde a v1.12.0). Os
dois chegam em `/auth/refresh`, o mais específico primeiro (RFC 6265 §5.4), o `cookie-parser`
fica com o primeiro, a rota lê o token velho, a segunda renovação o reapresenta revogado e a
detecção de reuso derruba a família — logout forçado de todo mundo, em loop, por 7 dias.
**Impacto:** `backend/src/lib/cookies.ts`, `backend/src/http/refresh-cookie.ts`.
### D-162: bcrypt da troca de senha roda FORA da transação, com compare-and-set (CRMLAB-35)
**Decisão:** `changePassword` lê o usuário, verifica a senha atual e calcula o hash novo fora de
qualquer transação; a transação seguinte só grava, e o `UPDATE` leva o hash antigo no `WHERE`
(compare-and-set). Nenhuma linha afetada = "senha atual incorreta".
**Motivo:** achado MEDIUM da revisão. `verifyPassword` + `hashPassword` (bcryptjs cost 12,
~300 ms cada) dentro da transação seguravam uma conexão do pool `idle in transaction` por
~600 ms; com `DEFAULT_POOL_MAX = 10`, dez trocas simultâneas travavam todas as outras queries do
sistema. `login` já fazia o bcrypt fora de transação por este mesmo motivo. O compare-and-set
fecha a janela entre verificar e gravar que essa mudança abre.
**Impacto:** `backend/src/services/auth.service.ts`,
`backend/src/repositories/user.repository.ts`.
### D-163: replay de token revogado por segurança é auditado, sem derrubar a família (CRMLAB-35)
**Decisão:** quando um refresh com `revoked_reason = 'security'` reaparece, a resposta continua
sendo um 401 comum e a família NÃO é derrubada (D-154), mas é gravada uma entrada de auditoria
`refresh_token_replay_after_security`. A API também recusa `newPassword === currentPassword`,
que antes só a tela barrava.
**Motivo:** achados MEDIUM e LOW da revisão. Não derrubar a família está certo — é o outro
navegador do próprio usuário, não um ataque. Mas ficar em silêncio apaga o sinal exatamente no
caso pós-comprometimento: o usuário troca a senha PORQUE perdeu o dispositivo, e o replay do
ladrão era a única evidência de que o token vazou. Sobre a senha repetida: a API respondia 200,
revogava as outras sessões e escrevia auditoria sem nada ter rotacionado.
**Impacto:** `backend/src/services/auth.service.ts`,
`backend/tests/auth/change-password.spec.ts`.
### D-164: `absolute_expires_at` ganha `DEFAULT` antes do `NOT NULL` (CRMLAB-35)
**Decisão:** a migração 022 define `DEFAULT NOW() + INTERVAL '30 days'` na coluna antes do
`SET NOT NULL`, e o índice `idx_refresh_tokens_absolute_expires_at` não é criado.
**Motivo:** achados MEDIUM e LOW da revisão. Sem `DEFAULT`, o processo ANTIGO ainda atendendo
durante a janela de deploy faz `INSERT` sem a coluna e viola o `NOT NULL` — todo login vira 500
até o container novo assumir. O índice, por outro lado, nunca seria lido: a checagem do teto é
leitura de uma linha por hash e a limpeza filtra `expires_at`/`revoked_at`; índice que ninguém
lê só custa escrita.
**Impacto:** `backend/migrations/022_refresh_tokens_absolute_expiry.sql`.

### D-165: `crm_login` com `BYPASSRLS` — a alternativa não existia (CRMLAB-38)
**Decisão:** `crm_login` é criada (020) e corrigida (023) com `LOGIN NOSUPERUSER BYPASSRLS
NOCREATEDB NOCREATEROLE NOREPLICATION`. A `DATABASE_URL` da pool passa a usá-la; o job `migrate`
segue como a role dona.
**Motivo:** a D-145 criou a role `NOBYPASSRLS`, o que parecia mais seguro e tornava o card
inútil na prática. Medido no banco de homologação, com dados reais: `SET ROLE crm_login` sem
`app.tenant_id` devolve **0 de 5 usuários e 0 de 3 tenants**. Todo caminho `withoutTenant()` —
login, `/platform/*`, `resolveWebhookTenant`, seeds — retornaria vazio, ou seja, login e webhook
mortos. O cabeçalho de `002_row_level_security.sql` já dizia em texto que esses caminhos só
funcionam porque rodam como a role dona, que burla RLS; o 020 foi escrito sem reler o 002. Com
`BYPASSRLS`, no mesmo banco: caminho sem tenant volta a 5 usuários e 3 tenants, e o caminho com
tenant continua sob RLS (3 de 5 usuários, 1 de 3 tenants), porque `withTenant()` faz
`SET LOCAL ROLE crm_app` (D-002) e `crm_app` não tem `BYPASSRLS`.
**Por que isso ainda vale a pena:** `BYPASSRLS` não muda nada nos caminhos sem tenant — eles já
burlam RLS hoje, por serem a role dona. O que sai é o `SUPERUSER`: DDL, `DROP TABLE`, `COPY`
lendo arquivo do host, leitura de qualquer tabela do cluster, alteração de outras roles. A
alternativa (policies explícitas para os caminhos sem tenant) foi descartada: mais superfície de
erro, e a falha seria silenciosa — uma policy errada devolve zero linha em vez de erro.
**Impacto:** `backend/migrations/020_crm_login_role.sql`,
`backend/migrations/023_crm_login_bypassrls.sql`, `docs/guides/DEPLOYMENT.md`,
`docs/database/SCHEMA.md`. Substitui a parte de `NOBYPASSRLS` da D-145; o resto da D-145 vale.

### D-166: janela de tolerância de 10 s no reuso de refresh token + lock entre abas (CRMLAB-40)
**Decisão:** no backend, um refresh token já rotacionado (`revoked_reason = 'rotated'`)
reapresentado até 10 s depois da rotação devolve `401 REFRESH_TOKEN_INVALID` comum — **sem**
derrubar a família e sem auditoria de roubo (`REFRESH_REUSE_GRACE_MS`). No frontend,
`refreshAccessToken()` roda dentro de `navigator.locks.request('crm-lab:auth-refresh')` quando
o Web Locks API existe, serializando o refresh entre abas do mesmo origin.
**Motivo:** achado das revisões dos PRs #44 e #47 (CRMLAB-40). Desde o CRMLAB-32 o refresh
roda em **toda** carga de página, e o cookie `crm_refresh` é um só para o navegador inteiro:
restaurar uma sessão com duas abas mandava o mesmo cookie duas vezes; a primeira rotacionava, a
segunda apresentava o token recém-revogado, a detecção de reuso (D-015) tratava como roubo,
derrubava a família e deslogava o usuário das duas abas — com um `refresh_token_reuse_detected`
falso na auditoria. `refreshInFlight` deduplicava só dentro de uma aba. O lock resolve a causa
(a segunda aba espera e, quando entra, o cookie já é o novo); a janela no servidor é a rede de
segurança para navegador sem Web Locks e para o 4401 do WebSocket. Um ladrão que reapresenta o
token dentro dos 10 s ganha nada — ele já está revogado.
**Impacto:** `backend/src/services/auth.service.ts`, `frontend/src/api/client.ts`,
`backend/tests/auth/refresh.spec.ts`. D-015 continua valendo fora da janela.

### D-167: `allkeys-lru` no Redis com duas chaves de segurança dentro — risco aceito e datado (CRMLAB-36)
**Decisão:** o Redis segue com `maxmemory-policy allkeys-lru`, agora com `maxmemory 128mb`
(era 200mb) dentro de `mem_limit 256m`. Reavaliar quando houver mais de ~10 tenants.
**Motivo:** a revisão do PR #46 apontou que o contador de lockout do login e o nonce de
anti-replay dos webhooks moram no mesmo Redis que o cache de analytics/catálogo, e a LRU pode
evictá-los sob pressão de memória — o comentário do compose ("nada aqui é fonte da verdade")
era falso para essas duas chaves. As alternativas são piores hoje: `noeviction` transforma
cache cheio em `503` em todo login (o incidente do CRMLAB-34 ao contrário); instância separada
é mais um container numa VPS de 2 vCPU para um cenário teórico com o volume atual. O que dá
para fazer barato é dar folga real: `maxmemory` limita só o dataset — fragmentação, buffers de
cliente e o fork do `BGREWRITEAOF` ficam por cima, e com 200mb num cgroup de 256m o Redis era
morto por OOM **antes** da evicção sequer entrar.
**Impacto:** `docker-compose.prod.yml`. Registrado como dívida técnica com gatilho explícito.

### D-168: rota pública é reconhecida pelo caminho normalizado; lockout de login conta a TENTATIVA antes da senha (CRMLAB-34)
**Decisão:** `isPublicRoute`/`isChannelWebhook` comparam o caminho **normalizado** como o
roteador do Express o vê (`pathOf`: minúsculo, sem barra final, sem barras duplicadas,
percent-decoding resolvido). O lockout de `/auth/login` passa a `INCR` primeiro e comparar
depois — a 6ª tentativa em 15 min é recusada **sem olhar a senha**; acertar zera o contador. A
janela é fixa a partir da 1ª tentativa.
**Motivo:** dois achados da revisão do PR #45. (1) O roteador do Express é case-insensitive e
não-estrito: `/API/V1/AUTH/REFRESH` e `/api/v1/auth/refresh/` caem no handler certo, mas a
comparação crua de `originalUrl` não os reconhecia como rota pública — com o Redis fora do ar
caíam no ramo fail-**open**, sem limite, em vez do fail-closed da D-139. (2) O lockout lia o
contador antes do bcrypt e incrementava depois, só na falha: check-then-act. Uma rajada de 100
tentativas paralelas passava toda pela leitura antes de qualquer incremento — o próprio teste
do PR exigia que 20 senhas erradas paralelas voltassem 401, ou seja, exigia o buraco. Contar a
tentativa não muda nada para quem acerta (o sucesso zera); para quem erra, é o mesmo limite de
5. Janela fixa em vez de renovar o TTL a cada erro é deliberado: renovar deixava um atacante
paciente segurar o lockout da vítima indefinidamente, um palpite a cada 14 min.
**Impacto:** `backend/src/http/middleware/rate-limit.ts`, `backend/src/services/auth.service.ts`,
`backend/src/lib/cache.ts` (throttle de log por escopo; `MemoryCache.incr` lança em chave
não-numérica como o Redis), `docs/api/API_CONTRACTS.md` §Rate Limiting (headers `RateLimit-*`
e janela fixa documentados — estavam fora do contrato, Regra Zero).

### D-169: MIME de mídia comparado normalizado e por categoria; saída rejeita, entrada rebaixa; allow-list vale na leitura (CRMLAB-31)
**Decisão:** `normalizeMediaMimeType` (minúsculo, sem parâmetros, sinônimos resolvidos) antes
de qualquer comparação com a allow-list; o sniff de magic bytes compara **categoria**
(imagem/áudio/PDF/outro), não string. `POST /conversations/:id/attachments` recusa MIME fora da
lista com `400 VALIDATION_ERROR`; webhooks continuam rebaixando para `octet-stream`.
`GET /media/:id` aplica a allow-list ao MIME **gravado**. Entram na lista `image/heic`,
`application/vnd.ms-excel`, `text/csv`. Uma única função `mediaCategoryOf` substitui os cinco
mapeamentos MIME→categoria que existiam.
**Motivo:** revisão do PR #43, dois achados HIGH. `audio/ogg; codecs=opus` é o mimetype
**padrão** do recado de voz do WhatsApp e falhava na comparação exata contra `audio/ogg` — todo
áudio recebido virava `application/octet-stream`, o player sumia e a bolha mostrava "Baixar
anexo (doc)". O `file-type` rotula Opus-em-Ogg com parâmetro e M4A como `audio/x-m4a`, então a
comparação de string do sniff derrubava anexo legítimo também. Na saída, rebaixar em silêncio
fazia o atendente ver 201 e o paciente receber um "documento" no lugar da foto. E a rota de
leitura nunca consultou a allow-list que `media.types.ts` dizia ser "fonte única" para ela —
uma linha gravada antes do CRMLAB-31 com `image/svg+xml` seguia servida `inline` com esse
Content-Type: o vetor de XSS do card, aberto para o dado legado.
**Impacto:** `shared/types/media.types.ts`, `backend/src/services/media.service.ts`,
`backend/src/controllers/media.routes.ts`, `frontend/src/components/conversation/MessageBubble.tsx`
(anexo externo vira link cru — passar `attachmentUrl` absoluto de outro host pelo fetch
autenticado mandava o Bearer para terceiro; PDF/doc baixado só no clique, não na montagem),
`docs/api/API_CONTRACTS.md` §Hardening de mídia.

### D-170: headers de segurança do nginx num `include` compartilhado; `connect-src 'self'` sem `wss:` (CRMLAB-42)
**Decisão:** os 5 headers ficam em `nginx/security-headers.conf`, incluído no `server {}` e em
**toda** location que declara `add_header` próprio (`= /healthz`, `/assets/`, `= /index.html`).
A CSP perde o `wss:` de `connect-src`.
**Motivo:** a D-144 optou por repetir os headers em duas locations e afirmou um invariante de
"3 cópias" que já estava errado no dia em que foi escrito — `location = /healthz` tinha
`add_header` e ficou sem nenhum (CRMLAB-42). Com o `include`, a próxima location que ganhar um
`add_header` precisa de uma linha, e não há invariante para esquecer. Sobre a CSP: `'self'` já
cobre o WebSocket do próprio origin (CSP3); `wss:` sozinho abria a política para **qualquer**
host wss:// — exatamente o canal que um script injetado usaria para exfiltrar, sem gerar
relatório (revisão do PR #44).
**Impacto:** `nginx/security-headers.conf` (novo), `nginx/frontend.conf`, `frontend/Dockerfile`.
Substitui a estratégia de repetição da D-144.

### D-171: nginx re-resolve o backend pelo DNS do Docker (`resolver` + variável no `proxy_pass`) (CRMLAB-43)
**Decisão:** `nginx/frontend.conf` ganha `resolver 127.0.0.11 valid=10s ipv6=off;` no `server`, e
as locations `/api/` e `/ws` passam a usar `set $upstream_x ${API_UPSTREAM}; proxy_pass
$upstream_x$request_uri;`. O `deploy.sh` reinicia o `frontend` quando o compose recriou o
`backend` e não o frontend, e, se o healthcheck falhar, compara o IP do backend com o que
aparece no log do nginx antes de abortar.
**Motivo:** incidente real em produção, 21/09/2026 — ~6 min de `502` em `/api/*`. A troca da
`DATABASE_URL` para `crm_login` (D-165) alterou o env só do `backend`; o compose recriou só ele,
o container novo nasceu em `172.18.0.7` e o nginx do `frontend`, intocado, seguiu batendo em
`172.18.0.5`. `proxy_pass` com **hostname literal** resolve o nome uma única vez, ao carregar a
configuração, e guarda o IP para sempre. Todo deploy anterior mascarou isso porque backend e
frontend sempre subiam juntos (imagem nova nos dois) — qualquer mudança de `.env` que afete só o
backend reproduz.
**Por que `$request_uri` explícito:** é o par obrigatório da variável. Com variável no
`proxy_pass`, o nginx **não** repassa a URI original sozinho — sem ele todo request chegaria no
backend como `/`. Verificado antes de subir, com upstream de teste que ecoa `$request_uri`:
`/api/v1/health`, `/api/v1/conversations?page=2&q=ab%20c` e `/ws` chegam íntegros, com query
string e percent-encoding preservados.
**Prova de que resolve:** upstream trocado de IP com o nginx NO AR, sem restart —
conf antiga: `502` com o IP velho no log (`upstream: "http://172.18.0.4:3000"`), reproduzindo o
incidente; conf nova: `200` em todas as sondagens de 5 em 5 s.
**Por que os dois (resolver E restart):** o `resolver` corrige sozinho, mas deixa uma janela de
até `valid=10s`; o restart do frontend mata a janela e custa ~2 s, só no caso específico. E a
"pista" no erro do healthcheck existe porque o `deploy.sh` **detectou** o problema (CRMLAB-29) e
mesmo assim mandou investigar o backend, que estava vivo — a mensagem escondia a causa.
**Impacto:** `nginx/frontend.conf`, `scripts/deploy.sh`.

### D-172: Recuperação de senha por e-mail — Resend, token SHA-256 de 30 min, sempre 200, revoga tudo (CRMLAB-39)
**Decisão:** `POST /auth/forgot-password` e `POST /auth/reset-password` (novos). Provedor de
e-mail: **Resend** (`RESEND_API_KEY`/`RESEND_FROM_EMAIL`, obrigatórias em produção — mesmo
padrão de `CHANNEL_SECRET_KEY`/`MEDIA_DIR`, D-076/Onda 8). Token de reset: 32 bytes aleatórios,
guardado só como hash SHA-256 (`password_reset_tokens`, migração 024, mesmo desenho de
`refresh_tokens`), validade de 30 min, uso único, um pedido novo invalida qualquer link anterior
ainda não usado. `forgot-password` responde SEMPRE `200` com a mesma mensagem — e-mail
existente ou não — e o envio do e-mail roda fire-and-forget (nunca `await`ado no caminho de
resposta). `reset-password` revoga **todas** as famílias de refresh do usuário (sem "exceto",
ao contrário do CRMLAB-35 — não há sessão atual a preservar). Rate limit de 5/15min por
e-mail+IP em `forgot-password`, mesma janela do lockout de login, fail-closed com Redis fora do
ar (D-139).
**Motivo:** Resend por não haver provedor nenhum configurado ainda e o card exigir uma escolha
para desbloquear — API simples, sem infraestrutura própria de SMTP. SHA-256 (não bcrypt) pelo
mesmo motivo do refresh token (D-refresh-tokens): o token nasce com 256 bits de entropia
gerados pelo servidor, não é senha escolhida por humano — o lookup precisa ser indexado, não
uma varredura. 30 min é o valor que o próprio card (CRMLAB-39, desmembrado do CRMLAB-35) já
pedia como critério de aceite. O "sempre 200" replica o anti-oráculo do `login` (mesmo arquivo,
mesmo comentário de topo) — sem ele, a resposta denunciaria quais e-mails têm conta. Fire-and-
forget no envio existe pelo mesmo motivo: se o `await` do Resend bloqueasse a resposta, o
TEMPO de resposta viraria o oráculo que o corpo da resposta evita (rede real vs. nenhuma
chamada de rede). Revogar tudo em vez de "exceto a atual": quem usa o link de reset por
definição não está autenticado, não há sessão a preservar — ao contrário da troca de senha
logada (D-154).
**Impacto:** `backend/migrations/024_password_reset_tokens.sql` (nova tabela + RLS),
`backend/src/repositories/password-reset-token.repository.ts` (novo),
`backend/src/lib/email.ts` (novo — driver mock quando `RESEND_API_KEY` ausente, mesmo padrão do
`WHATSAPP_API_URL` vazio), `backend/src/services/auth.service.ts` (`forgotPassword`,
`resetPassword`), `backend/src/controllers/auth.routes.ts`, `backend/src/config/env.ts`,
`backend/src/http/middleware/rate-limit.ts` (`/auth/forgot-password` entra na allow-list de
rotas públicas do D-139), `shared/types/{auth,api}.types.ts` (`RESET_TOKEN_INVALID`),
`docs/api/{API_CONTRACTS,API_ERRORS}.md`, `frontend/src/pages/{ForgotPassword,ResetPassword}.tsx`
(novos), `frontend/src/routes/index.tsx`.

### D-173: Mensagem enviada pelo celular entra na conversa; eco do CRM é descartado por `externalId` com espera do envio em voo (CRMLAB-46)
**Decisão:** `MESSAGES_UPSERT` do Evolution com `key.fromMe: true` deixa de ser descartado.
O `key.id` decide o que é:
1. **`key.id` já gravado** (`messages.external_message_id`) → eco do próprio CRM ou reentrega:
   nada é gravado, nada é emitido.
2. **`key.id` desconhecido e a conversa tem envio do CRM EM VOO** — mensagem de atendente,
   com autor (`sender_id` não nulo), `status = 'sent'`, `external_message_id IS NULL`, criada há
   menos de 60 s — → o webhook **espera** (sondagem a cada 250 ms, teto de 8 s) o envio gravar
   o `externalId` e confere de novo. Apareceu → eco, descarta.
3. **Senão** → mensagem digitada no celular: `MessageService.createFromPhone` grava
   `sender_type = 'agent'`, `sender_id = NULL`, `status = 'sent'`, `external_message_id =
   key.id`. Não incrementa `unread_count`, sobe `last_message_at`, emite
   `conversation.new_message`. `senderName` volta **`"Enviada pelo celular"`** (derivado no SQL
   de `agent` + `sender_id NULL` — não há exclusão física de usuário no app).
**Rede de segurança:** se o envio do CRM passar do teto de espera (retry do gateway: até
~31 s em texto, ~46 s em mídia), a cópia do passo 3 chega a ser gravada. Quando o envio então
tenta gravar o mesmo `externalId`, o índice único da 019 recusa; `setStatus` trata isso
**apagando a cópia do celular** (agente sem autor, mesmo `externalId`) e gravando o id na
mensagem do CRM, na mesma transação — e reemite `conversation.new_message` para a tela
refazer a lista. Pior caso: a duplicata pisca; nunca fica.
**Número sem conversa:** cria a conversa (decisão do usuário, opção a) pelo mesmo
`findOrCreateByPhone`, mas **sem nome**: o `pushName` de uma mensagem `fromMe` é o nome do
LABORATÓRIO, não do paciente. Conversa arquivada/fechada recebe a mensagem como qualquer
outra (`findOrCreateByPhone` não reabre nem cria atendimento novo). Grupo (`@g.us`) e `@lid`
sem `remoteJidAlt` continuam descartados. Mídia e legenda: mesmo parser e mesmo
`storeInbound` das recebidas.
**Motivo:** o atendente que responde pelo celular deixava metade da conversa invisível no CRM
— quem olhava achava que o paciente ficou sem resposta. O difícil é o eco: a Evolution devolve
com `fromMe: true` também o que o CRM mandou, e o webhook do eco pode chegar ANTES de
`setStatus(..., 'sent', externalId)` — o id só é conhecido quando o `sendText` responde. O
estado "em voo" já existe no banco (a mensagem é gravada ANTES do envio), então a espera não
precisa de cache nem de tabela nova. Casar por conteúdo foi descartado: falha com mídia
(o eco de uma imagem sem legenda não tem o nome do arquivo que o CRM gravou) e com duas
respostas iguais seguidas. A espera cobre o caso normal sem piscar; a rede de segurança fecha a
janela que sobra, sem depender de timing.
**Impacto:** `backend/src/controllers/webhook.routes.ts` (`inboundPhoneOf` devolve a
direção; `from_me` sai de `DiscardReason`), `backend/src/services/message.service.ts`
(`createFromPhone`, espera injetável), `backend/src/repositories/message.repository.ts`
(`hasPendingOutbound`, `setStatus` com conflito de `externalId`, `sender_name` do celular),
`docs/api/API_CONTRACTS.md` §6.1, `docs/backend/SERVICES.md` §3/§16. Sem migração.

### D-174: Encerrar atendimento substitui Arquivar; paciente que volta a escrever reabre na fila livre (CRMLAB-48)
> **Revisada pela D-273 (CRMLAB-108):** conversa **encerrada** passa a ser visível para todas as
> atendentes (o `NOT_FOUND` do item 1 vale só para a conversa **ativa** de outra atendente), e o
> item 6 deixa de valer para mensagem/anexo do atendente: responder encerrada reabre para quem
> enviou.
**Decisão:** a conversa passa a ter **dois** status, `active | closed`. `archived` deixa de
existir: a migração 025 converte as arquivadas em `closed` e troca a coluna por um `CHECK`.
Decisões do PO (24/09/2026):
1. **Quem encerra:** a **dona** da conversa, **gestor** e **admin**. Atendente que não é dona
   (inclusive em conversa da fila livre) → `FORBIDDEN` (403). O 403 não vaza nada: a conversa
   de outra atendente continua respondendo `NOT_FOUND` antes (recorte por papel), então o 403
   só aparece em conversa que o usuário JÁ enxerga. A mesma alçada vale para reativar pelo
   `PATCH { status: 'active' }`.
2. **Encerrar** mantém `assigned_to` (o filtro "Encerradas" mostra quem atendeu), grava a
   mensagem de sistema "Atendimento encerrado por <nome>" e o audit log
   `update_conversation_status`.
3. **Paciente escreve numa conversa `closed`** (`MessageService.createFromPatient`) → a
   conversa volta para `active` **sem dona** (`assigned_to = NULL`, fila "Não atribuídas"),
   com a mensagem de sistema "Atendimento reaberto pelo paciente" ANTES da mensagem dele. A
   reabertura é um `UPDATE ... WHERE status = 'closed'`: duas mensagens simultâneas reabrem uma
   vez só, e a reentrega (mesmo `externalId`) sai pelo dedupe antes de chegar aqui. Audit log
   `update_conversation_status` com `userId = null` (quem reabriu foi o canal).
4. **Atendimento manual** (`POST /conversations`) num telefone cuja conversa está `closed` →
   reabre a conversa **atribuída a quem cadastrou**, qualquer que fosse a dona anterior, com a
   mensagem de sistema "Atendimento reaberto por <nome>". Conversa encerrada não pertence mais
   a ninguém para efeito de bloqueio: o 409 `CONVERSATION_ALREADY_ASSIGNED` continua só para
   conversa `active` de outra atendente.
5. **Mensagem enviada pelo celular do laboratório** (`fromMe`, D-173) **não reabre**: só o
   paciente reabre.
6. O código `CONVERSATION_ARCHIVED` (409 ao enviar mensagem em conversa não ativa) é
   **mantido** — renomear quebraria cliente sem ganho; a mensagem passa a "Atendimento
   encerrado".
**Motivo:** Arquivar e Encerrar eram a mesma coisa para quem atende, e nenhum dos dois voltava
sozinho: o paciente que respondia uma conversa arquivada ficava invisível na fila. Reabrir na
fila livre (e não com a antiga dona) é escolha do PO: quem volta a escrever pode estar num
horário em que a antiga dona não está.
**Impacto:** `shared/types/conversation.types.ts` (enum), `backend/migrations/025_*`,
`conversation.service.ts` (alçada de status, reabertura manual), `message.service.ts`
(`createFromPatient` reabre), `conversation.repository.ts` (`reopenIfClosed`),
`conversation.routes.ts` (zod), `frontend/src/pages/Attendance` ([Encerrar], chip
"Encerradas"), `docs/api/API_CONTRACTS.md` §2, `API_ERRORS.md`, `WORKFLOWS.md` §5,
`SCHEMA.md`, `PAGES.md` §2, `SERVICES.md` §2/§3.

### D-175: "Nova conversa" — `POST /conversations/whatsapp` reaproveita a conversa do número e envia pelo caminho de sempre (CRMLAB-50)
**Decisão:** O botão "+" do topo da lista de conversas (tooltip "Nova conversa", atalho
Ctrl+Alt+N) abre um modal com telefone e primeira mensagem, e chama um endpoint **novo**,
`POST /conversations/whatsapp { phone, content }` → `201 { conversation, message }`.
1. **Endpoint separado de `POST /conversations`.** Aquele é o atendimento manual (`direct`/`web`/
   `sms`, exige nome, não envia nada) e recusa `whatsapp` de propósito; este cria/reaproveita e
   **envia**. Juntar os dois poria um "se canal = whatsapp, envie" dentro de um contrato que hoje
   é só cadastro.
2. **Telefone brasileiro, validado por uma função só** (`normalizeBrazilianPhone` em
   `@crm-lab/shared`, usada pelo zod e pelo formulário): DDD de dois dígitos 1–9 + 9 dígitos
   começando por 9 ou 8 dígitos começando de 2 a 9, com ou sem `55`. Vira E.164 (`+55…`), o
   mesmo formato de `createManual`.
3. **Não duplica:** mesmo `findOrCreateByPhone` do webhook e do atendimento manual — conversa e
   paciente reaproveitados pelos dígitos do telefone. Número novo cria conversa **e paciente sem
   nome**, espelhando o número desconhecido que escreve pela primeira vez sem nome de perfil
   (toda conversa nasce ligada a um paciente desde D-072; "contato sem paciente" não existe).
4. **Dono:** conversa nova nasce **atribuída a quem enviou** (como `createManual`: quem inicia o
   contato é quem atende). Conversa existente segue as regras de `createManual`: fila livre fica
   como está (enviar não assume), encerrada reabre para quem enviou (D-174), ativa de outro
   atendente devolve 409 `CONVERSATION_ALREADY_ASSIGNED` com o nome.
5. **Conversa existente de outro canal** (`direct`/`web`/`sms`) é **promovida a `whatsapp`**
   (audit `update_conversation_channel`). `createFromAgent` só manda para o gateway quando
   `channel = 'whatsapp'`; sem a promoção, a "primeira mensagem de WhatsApp" ficaria só na tela.
6. **Envio pelo `MessageService.createFromAgent`** — nenhum caminho paralelo. Canal fora do ar,
   sem credencial ou desligado: a conversa fica criada, a mensagem fica `failed` (a regra de
   sempre: falha não some da tela) e o 502 `MESSAGE_SEND_FAILED` ganha `conversationId` em
   `details` para a tela abrir a conversa mesmo assim.
**Motivo:** o card pede iniciar conversa com número sem conversa prévia sem criar segundo
cadastro para quem já existe. Reusar `findOrCreateByPhone` + `createFromAgent` mantém uma única
regra de dedupe e uma única regra de envio (retry, eco D-173, `failed`).
**Impacto:** `shared/types/conversation.types.ts` (request/response + `normalizeBrazilianPhone`),
`conversation.routes.ts`, `conversation.service.ts` (`startWhatsApp`),
`conversation.repository.ts` (`setChannel`), `frontend/src/pages/Attendance`
(`ConversationList` + `NewConversationModal`), `frontend/src/api/conversations.ts`,
`API_CONTRACTS.md` §2, `API_ERRORS.md`, `PAGES.md` §2, `SERVICES.md` §2.

### D-176: Dedupe por telefone reconhece o celular brasileiro com e sem o nono dígito (CRMLAB-50)
**Decisão:** `selectByPhone` (o dedupe de `findOrCreateByPhone`, usado pelo webhook, pelo
atendimento manual e pela "Nova conversa") procura a conversa pelos dígitos do telefone **e**
pela variante do celular brasileiro com/sem o nono dígito: `55 DD 9XXXXXXXX` ≡ `55 DD XXXXXXXX`
quando o número local (sem o 9) começa de 6 a 9. O casamento exato vem primeiro; a variante só é
usada quando não há exato.
**Motivo:** o WhatsApp ainda identifica muitos celulares brasileiros pelo JID antigo, de 12
dígitos (`554899991234@s.whatsapp.net`). Com a "Nova conversa", o atendente digita o número
atual de 11 dígitos; quando o paciente respondesse, o webhook não acharia a conversa e criaria
uma **segunda** conversa e um segundo paciente. Fixo começa de 2 a 5, então a regra não junta
fixo com celular.
**Impacto:** `conversation.repository.ts` (`phoneMatchKeys` + `selectByPhone`). Nenhuma
mudança de schema; conversas já duplicadas pelos dois formatos continuam separadas (o exato
tem prioridade).

### D-183: Negrito com asterisco no padrão WhatsApp, só na exibição; prévia da lista fica crua (CRMLAB-51)
**Decisão:**
1. `*texto*` é exibido em negrito na bolha (`MessageBubble`), enviada ou recebida. É só
   exibição: o `content` guardado e enviado ao WhatsApp continua com os asteriscos — o próprio
   WhatsApp formata do lado do paciente. Sem mudança de API, banco ou `shared/`.
2. Regra (`splitBold`, `frontend/src/lib/whatsapp-format.ts`), a do WhatsApp: o `*` de abertura
   não é seguido de espaço, o de fechamento não é precedido de espaço, o trecho não atravessa
   quebra de linha e não contém outro `*`; `**` vazio, asterisco solto e `2 * 3 * 4` não formatam.
   Além disso o `*` precisa estar na **borda da palavra** (não colado a letra/dígito por fora),
   como no WhatsApp: `2*3*4` e `a*b*c` ficam como estão. `_`/`~` por fora não bloqueiam
   (`_*texto*_`, negrito + itálico no WhatsApp, mostra o negrito).
3. Renderiza como nós React (`<strong>` + texto), **nunca** `dangerouslySetInnerHTML` — o React
   escapa o texto do paciente e não há XSS. A bolha continua com `whitespace-pre-wrap` (quebras
   de linha preservadas); hoje ela não gera links, então nada mais muda.
4. Compositor: **Ctrl+B / Cmd+B** envolve a seleção em `*` e mantém o texto selecionado; sem
   seleção insere `**` com o cursor no meio. Espaço nas pontas da seleção (duplo clique no
   Windows pega `palavra `) fica fora dos asteriscos, senão não formataria. Mudança mínima no
   `Composer` (um ramo no `onKeyDown`).
5. **Prévia da última mensagem** na lista (`ConversationItem`) fica **como está**, com os
   asteriscos: é o mais simples (zero mudança) e a prévia é truncada e em `text-caption`, onde
   negrito não ajuda a ler.
6. Itálico (`_`), tachado (`~`) e monoespaçado ficam fora — o card pede só negrito.
**Motivo:** A recepção já escrevia `*Resultado disponível*` pensando no WhatsApp do paciente e via
os asteriscos crus na tela. A regra de borda evita negrito acidental em conta (`2*3*4`).
**Impacto:** `frontend/src/lib/whatsapp-format.ts` (novo), `MessageBubble.tsx`, `Composer.tsx`
(atalho), `docs/frontend/COMPONENTS.md` (MessageBubble e Composer).

### D-177: Importação do catálogo por CSV — admin apenas, pré-visualização sem estado e confirmação tudo-ou-nada; código existente atualiza, célula vazia preserva (CRMLAB-23)
**Decisão:**
1. Dois endpoints com o mesmo corpo (`{ fileName, contentBase64 }`): `POST /exams/import/preview`
   (lê, valida, classifica — não grava nada) e `POST /exams/import` (revalida do zero e grava).
   O servidor **não guarda** o arquivo entre as duas chamadas: o cliente reenvia o mesmo
   arquivo ao confirmar.
2. **Só `admin`** — diferente de `POST/PATCH /exams`, que aceitam gestor. A rota recusa com
   `FORBIDDEN` (`requiredRoles: ["admin"]`) e o service confere de novo.
3. **Tudo ou nada:** qualquer linha com erro → `VALIDATION_ERROR` (`details.reason:
   "invalid_rows"`) e nada é gravado; sem erro, todas as linhas vão num único
   `db.withTenant` (`INSERT ... ON CONFLICT (tenant_id, code) DO UPDATE`, em lotes de 500
   linhas por statement). Falha no meio desfaz tudo.
4. **Código que já existe no laboratório atualiza** o exame (decisão do usuário). `nome` e os
   dois preços são sempre regravados; **célula vazia de coluna opcional preserva** o valor
   atual (`COALESCE`). Import não mexe em `isActive`, TUSS/AMB/material, sinônimos,
   `exam_prices` nem pacotes. Exame novo nasce ativo com `source: "manual"` (o CHECK de
   `source` só aceita `manual | lis`, e `lis` fica para a sincronização com o Bitlab).
5. Audit `import_exam_catalog` (`entityType: "exam_catalog"`, `entityId` = tenant, contadores
   em `newValues`) — um registro por importação, não um por exame.
**Motivo:** O preview sem estado evita tabela/arquivo temporário (e a limpeza deles) e
fecha a corrida "o catálogo mudou entre ver e confirmar": a confirmação reclassifica dentro
da transação. Tudo-ou-nada é o que o admin espera de uma planilha ("subiu ou não subiu"),
sem precisar descobrir quais linhas entraram. Preservar célula vazia protege contra planilha
parcial (só código + preços) apagar descrições e preparos cadastrados — limpar um campo
continua possível pelo modal. Admin apenas porque a operação reescreve o catálogo inteiro de
uma vez e o card pediu assim.
**Impacto:** `shared/types/exam.types.ts` (tipos + constantes), `backend/src/lib/exam-csv.ts`
(novo, parser puro), `exam-catalog.service.ts` (`previewImport`/`confirmImport`),
`exam.repository.ts` (`findExistingCodes`/`upsertImported`), `exam.routes.ts` (2 rotas),
`frontend/src/components/catalog/ExamImportModal.tsx` (novo), `pages/Catalog.tsx`,
`api/exams.ts`; docs `API_CONTRACTS.md` §4, `API_ERRORS.md`, `WORKFLOWS.md` §7.1,
`PAGES.md` §7, `SERVICES.md` §5. Sem migração (a `UNIQUE (tenant_id, code)` já existe).

### D-178: Formato aceito no CSV do catálogo — UTF-8 estrito, `;` ou `,`, preço brasileiro sem adivinhação, limites 2 MiB / 5000 linhas (CRMLAB-23)
**Decisão:**
1. **Encoding:** UTF-8 com ou sem BOM, decodificado com `TextDecoder('utf-8', { fatal: true })`.
   Bytes inválidos → `invalid_encoding` (não há fallback silencioso para Windows-1252: a tela
   orienta a salvar como "CSV UTF-8"). Byte NUL também é `invalid_encoding`: é UTF-8 válido,
   mas denuncia UTF-16 sem BOM/binário e o Postgres recusa `\0` em texto (o preview aprovaria
   e a confirmação daria 500). O modelo baixável sai com BOM, para o Excel abrir os
   acentos certos.
2. **Separador:** detectado no cabeçalho — conta `;` e `,` fora de aspas; o maior vence e
   empate fica com `;` (padrão do Excel pt-BR). Parser RFC 4180 próprio (~60 linhas em
   `lib/exam-csv.ts`): aspas duplas, `""` escapado, quebra de linha dentro de aspas. Aspas
   nunca fechadas → `malformed`. Nenhuma dependência nova: o leitor de CSV do `exceljs` exige o
   separador de antemão (não detecta) e trabalha com stream/arquivo; o parser próprio é
   pequeno, síncrono sobre a string já decodificada e testável sem I/O.
3. **Cabeçalho:** casado sem caixa/acento, pontuação vira `_`; `prazo` é apelido de
   `prazo_horas`. Coluna desconhecida é ignorada; obrigatória ausente (`nome`, `codigo`,
   `preco_convenio`, `preco_particular`) → `missing_column`; repetida → `duplicate_column`.
4. **Preço:** aceita `1.234,56`, `1234,56`, `1234.56`, `1234`, com ou sem `R$`. Com os dois
   separadores, o último é o decimal. Mais de 2 casas decimais é erro — é isso que recusa
   `1.234` (ambíguo) em vez de adivinhar entre 1234 e 1,234. Negativo é erro. Teto
   `9.999.999.999,99` (NUMERIC(12,2)).
5. **Código repetido no arquivo** (comparação exata após `trim`, a mesma da `UNIQUE` do banco)
   → erro em todas as linhas que o repetem, com `column: null`.
6. **Linha:** número da planilha (cabeçalho = 1); registro com quebra de linha entre aspas
   conta como uma linha. Linha totalmente em branco é pulada e não conta.
7. **Limites:** 2 MiB decodificado (`MEDIA_TOO_LARGE`, 413) e 5000 linhas de dado
   (`too_many_rows`); a lista `errors` corta em 1000 (`errorsTruncated`), `errorCount` exato.
   5000 linhas cabe folgado no `statement_timeout` de 30 s porque a gravação vai em
   statements de 500 linhas.
**Motivo:** Planilha brasileira sai do Excel com `;` e vírgula decimal; o sistema tem que
aceitar isso sem o admin mexer em configuração regional. Adivinhar encoding ou preço
ambíguo gravaria dado errado em silêncio no catálogo que precifica orçamento — recusar com
motivo por linha é mais barato que descobrir o preço errado numa proposta. Os limites cobrem
com folga catálogo real de laboratório (centenas a poucos milhares de exames) e mantêm o
preview num payload razoável.
**Impacto:** `backend/src/lib/exam-csv.ts` + `backend/tests/catalog/exam-csv.spec.ts`;
constantes em `shared/types/exam.types.ts`; `API_CONTRACTS.md` §4 (formato do arquivo).

### D-179: Carga das vendas dos dois Supabases — união por `id`, vence o `updated_at` mais recente (CRMLAB-45)
**Decisão:** o script `npm run import:sales-supabase` lê um CSV de `public.vendas` de cada
Supabase (FluxoLab/Vercel e app original/Lovable) e junta as duas bases **por `id`** (o UUID da
venda é preservado no CRM Lab):
1. Cada linha é validada **antes** da junção (UUID, data, valor com até 2 casas, tipo,
   timestamps). Linha inválida — inclusive `valor <= 0`, que o `CHECK (value > 0)` de `sales`
   recusaria — vai para **rejeitadas com motivo** e não participa da junção; nunca é
   descartada em silêncio.
2. Mesmo `id` nas duas bases (ou repetido no mesmo arquivo): vence a versão com o
   **`updated_at` mais recente**. Se o conteúdo de negócio diferir (atendente dobrado, data,
   código, valor, exames, tipo, `created_by`, `created_at`), o `id` entra no relatório de
   **conflitos** com as duas versões. `updated_at` empatado com conteúdo diferente → vence o
   **FluxoLab** (a base mais nova, sucessora do app original) e o conflito é reportado do mesmo
   jeito.
3. **Idempotência contra o destino:** venda que já existe no tenant só é regravada se o
   `updated_at` de origem for **estritamente mais novo** que o gravado. Reexecutar com os
   mesmos CSVs não insere nem altera nada; uma venda editada no CRM depois da carga (o trigger
   põe `updated_at = NOW()`) também não é sobrescrita.
**Motivo:** as duas bases conviveram por um tempo e parte das vendas existe nas duas, às vezes
editada em uma só. `updated_at` é o único sinal de "qual versão é a última" que as duas têm; o
relatório de conflitos deixa a escolha auditável em vez de escondida.
**Impacto:** `backend/src/services/sales-supabase-import.service.ts`,
`backend/src/db/cli/import-sales-supabase.ts`, `docs/guides/MIGRACAO_SANTE.md`. Sem migração.

### D-180: Como a carga de vendas grava — timestamps preservados, atendente sem acento, isolamento (CRMLAB-45)
**Decisão:** detalhes de implementação da carga de D-179:
1. **Atualização = `DELETE` + `INSERT` na mesma transação.** O trigger `trg_sales_updated_at`
   sobrescreve `updated_at` em todo `UPDATE`, e a role `crm_app` (a do `withTenant`) não pode
   desligá-lo. Como nenhuma tabela referencia `sales` (SCHEMA.md §27), apagar e reinserir com o
   mesmo `id` é seguro e preserva `created_at`/`updated_at` da origem. Timestamps de origem
   (`timestamptz`) são gravados convertidos para **UTC** (as colunas são `TIMESTAMP`).
2. **Atendente casado por nome sem acento:** `atendente` (texto) é comparado com
   `attendants.name` do tenant depois de tirar acento, caixa e espaços extras ("José  Silva" =
   "jose silva"). Sem par, o atendente é **criado** (nome com espaços colapsados). É mais
   frouxo que o `folded_name` do banco (que mantém acento, D-111), de propósito: na carga, dois
   cadastros para a mesma pessoa custam mais que o risco de juntar homônimos que só diferem por
   acento. O atendente só é resolvido (e criado) para venda que vai ser **gravada**
   (inserida ou atualizada): venda inalterada mantém o atendente já gravado — assim renomear o
   atendente no CRM não faz a reexecução criar outro — e um atendente criado só para uma venda
   recusada ("id já usado por outro tenant") é desfeito na mesma transação.
3. **`created_by`** fica com o mesmo UUID só se existir um usuário **daquele tenant** com esse
   `id`; senão `NULL` (o login do Supabase não é migrado por este script).
4. **Tudo dentro de `db.withTenant(tenantId)`**, numa transação única. A exceção é resolver
   `--tenant <slug>` para o `id`: uma leitura de `tenants` via `withoutTenant` (quarto caso
   auditado de `DbClient.withoutTenant`, só leitura, CLI de operador); `--tenant <uuid>` nem
   isso usa. Um `id` de venda que já exista **em outro tenant** não é tocado: o `INSERT ... ON
   CONFLICT (id) DO NOTHING` não enxerga nem altera a linha alheia, e a venda vai para
   rejeitadas ("id já usado por outro tenant").
5. **`--dry-run` executa a carga inteira e desfaz no fim** (`ROLLBACK`): o relatório — inclusive
   atendentes que seriam criados e a paridade — é exatamente o da gravação real, sem nada
   persistir.
6. **Paridade sem float:** somas em centavos inteiros (`numeric` → texto → centavos), em 3
   janelas (mês anterior, mês corrente, tudo) e por atendente, comparando a união das origens
   (linhas aceitas) com o que está gravado no tenant.
7. É script de carga pontual (como os seeds), não um service de domínio: ele lê/escreve
   `sales`, `attendants` e lê `users` diretamente, sem passar pelos services donos — a exceção à
   convenção de SERVICES.md vale só para este CLI.
**Motivo:** preservar o histórico da origem (datas de criação/edição entram em relatórios) sem
abrir brecha no isolamento; o ensaio precisa ser idêntico à execução real para a paridade servir
de conferência antes de gravar em produção.
**Impacto:** `backend/src/repositories/sales-import.repository.ts`,
`backend/src/services/sales-supabase-import.service.ts`, `backend/src/db/types.ts` (comentário
do `withoutTenant`), `docs/guides/MIGRACAO_SANTE.md`. Sem migração.

### D-184: Queda do WhatsApp é o WhatsApp removendo o aparelho (401 `device_removed`), não timeout nem OOM; o motivo passa a ser registrado e mostrado (CRMLAB-17)
**Decisão:** não mexer em timeout, keepalive, `mem_limit` nem reconexão automática. A
investigação (somente leitura na VPS em 25/09/2026, logs do Evolution de 20/09 a 25/09)
mostrou:
1. **Não é recurso nem restart.** `crm-lab-prod-evolution-1`: `RestartCount=0`,
   `OOMKilled=false`, ~200 MiB de 768 MiB, nenhum OOM no kernel; o único reinício foi o
   reboot do host em 21/09 18:58 UTC, com o canal já desconectado desde antes. Nenhum
   `timedOut` (408) nem `connectionLost` (428) do Baileys derrubou sessão aberta. O Redis
   que guarda as chaves Signal da sessão (`useMultiFileAuthStatePrisma` com
   `CACHE_REDIS_ENABLED`) tem `evicted_keys: 0`.
2. **As quedas "sozinhas" são o servidor do WhatsApp desvinculando o aparelho:**
   `stream:error code 401` + `conflict type="device_removed"` em 24/09 às 13:23:44 UTC (~5 min
   depois de parear) e às 14:06:14 UTC (~39 min depois de parear, no meio do atendimento).
   Com 401 o Evolution trata como `LOGOUT` e **apaga a sessão** — não existe reconexão
   automática possível, só um QR novo. Reconexão automática no backend não resolveria nada.
3. **Outras duas quedas (22/09 12:14 e 12:15, 24/09 13:16 e 13:18 UTC)** chegaram como
   `close` com `statusReason: 401` **sem** nenhum `stream:error` do WhatsApp antes, ~80 s depois
   de parear e com um QR novo pedido 2–3 s depois — assinatura de logout pedido pela API
   (`POST /settings/channels/whatsapp/disconnect` → `/instance/logout`), não de queda. Conferir
   no `audit_logs` (`disconnect_whatsapp`) antes de concluir; o log do backend daquela hora
   já tinha ido embora com a recriação do container no deploy.
4. **O que muda no código:** o webhook `CONNECTION_UPDATE state: "close"` passa a levar o
   `statusReason` do gateway para o log estruturado (`channel.whatsapp_disconnected` com
   `statusReason` e `requiresNewQr`) e para o evento WS `channel.connection_changed`
   (`requiresNewQr: true` quando o motivo é 401). O toast diz "escaneie o QR de novo" em vez de
   só "desconectado" — a sessão não volta sozinha e quem atende precisa saber disso na hora.
**Motivo:** o card pedia "investigar timeout e estabilizar a sessão"; a evidência aponta para
a política do WhatsApp contra cliente não oficial (o risco que o termo de aceite já descreve,
SECURITY.md), sobre a qual o repositório não tem alavanca. Inventar ajuste de timeout ou
memória mudaria prod sem atacar a causa. O que o repositório pode fazer é não deixar a
próxima queda sem motivo registrado e sem instrução clara na tela.
**Riscos anotados, sem mudança nesta rodada:** (a) as chaves Signal da sessão moram no
Redis com `allkeys-lru` (D-167) — hoje sem pressão, mas uma evicção corromperia a sessão;
`volatile-lru` protegeria as chaves sem TTL; (b) o Evolution loga em nível verboso, com o
conteúdo das mensagens dos pacientes e a apikey da instância no payload de webhook, retido
em até 250 MB de `docker logs`; (c) a imagem `evoapicloud/evolution-api:v2.3.7` é de
12/2025 e está fixada só por tag; versão nova do Baileys é o único ajuste do nosso lado
que conversa com `device_removed`, e a D-083 registra que as seguintes exigem licença.
**Impacto:** `backend/src/controllers/webhook.routes.ts`, `shared/types/websocket.types.ts`,
`frontend/src/api/ws.ts`, `docs/api/API_CONTRACTS.md` (webhook Evolution),
`docs/ARCHITECTURE.md` (eventos WS). Sem migração, sem mudança de compose.

### D-181: Recado de voz gravado no navegador — clique para gravar, clique para parar, 5 min no máximo (CRMLAB-24)
**Decisão:**
1. Botão de microfone no `Composer`, ao lado do anexo e do emoji. **Clique inicia, clique para**
   (decisão do usuário: nada de segurar o botão). Enquanto grava, o compositor mostra
   "Gravando", o tempo decorrido (`m:ss / 5:00`) e os botões **Cancelar** e **Parar**. Parado,
   vira prévia: `<audio controls>` nativo para ouvir, com **Cancelar** e **Enviar**. O texto que
   estava sendo digitado fica guardado e volta quando a gravação termina.
2. Formato: o primeiro que `MediaRecorder.isTypeSupported` aceitar entre
   `audio/ogg;codecs=opus` (Firefox), `audio/webm;codecs=opus` (Chrome/Edge) e `audio/mp4`
   (Safari), a 32 kbps (voz; é a faixa do próprio recado do WhatsApp). Nenhum dos três → aviso de
   navegador sem suporte, sem gravar num formato que o backend recusaria.
3. **Tempo máximo 5 min**, com parada automática e aviso na prévia. Conta de tamanho: 5 min a
   32 kbps ≈ 1,2 MB; mesmo que o navegador ignore o bitrate (Safari/AAC a 256 kbps) são ~9,6 MB,
   abaixo do teto efetivo do anexo — 15 MiB do `MediaService` (`MAX_MEDIA_BYTES`); o nginx
   (`client_max_body_size 25m`, CRMLAB-20) e o `express.json` (25 MB) comportam os ~20 MB do
   base64 desse teto. **Mínimo 1 s**: parar antes disso descarta com o aviso "Áudio curto
   demais", em vez de mandar um recado vazio de 0 s.
4. Sem microfone utilizável a gravação **nunca é um botão que não faz nada**: o clique mostra uma
   mensagem na linha acima do compositor — contexto inseguro (http) → "só funciona em conexão
   segura"; sem `getUserMedia`/`MediaRecorder` → navegador sem suporte; `NotAllowedError` →
   como liberar no cadeado da barra de endereço; `NotFoundError` → nenhum microfone;
   `NotReadableError` → microfone em uso por outro programa.
5. O microfone é **liberado** (`track.stop()` em todas as trilhas) ao parar, cancelar, dar erro
   e desmontar — inclusive quando a permissão chega depois de a pessoa ter cancelado ou trocado de
   conversa. O object URL da prévia é revogado ao enviar, cancelar e desmontar.
6. O `Composer` passa a ser **montado por conversa** (`key={conversation.id}` no
   `ConversationPanel`): trocar de conversa no meio da gravação cancela e solta o microfone, em vez
   de a gravação feita para um paciente ser enviada para o próximo. O rascunho de texto também
   deixa de "vazar" de uma conversa para a outra.
7. Envio pelo **mesmo** caminho do clipe: `POST /conversations/:id/attachments` com o base64 do
   `Blob`, nome `recado-de-voz.<ogg|webm|m4a>`. O botão Enviar trava enquanto a requisição voa
   (sem duplo envio); falhou, a prévia fica para tentar de novo. A conversa de destino é lida
   **no clique**, antes do `FileReader`: trocar de conversa nessa janela mandava o anexo (clipe
   ou recado) para o paciente que estava aberto quando o POST saiu.
**Motivo:** o CRMLAB-2 entregou ouvir o recado do paciente, mas responder em áudio obrigava a
sair para o WhatsApp Web. Clique/clique (e não segurar) é mais confortável para recado longo e
funciona igual com mouse e teclado.
**Impacto:** `frontend/src/components/conversation/` (`useVoiceRecorder.ts` e `VoiceRecorder.tsx`
novos, `Composer.tsx`), `pages/Attendance/` (`index.tsx`, `ConversationPanel.tsx`),
`docs/frontend/COMPONENTS.md` (Composer).

### D-182: Áudio de saída vai como recado de voz (`sendWhatsAppAudio`); `audio/webm` entra na allow-list (CRMLAB-24)
**Decisão:**
1. `EvolutionClient.sendMedia` manda **todo** anexo `audio/*` por
   `POST /message/sendWhatsAppAudio/:instance` (`{ number, audio: <base64> }`) em vez de
   `/message/sendMedia`. Esse endpoint do Evolution converte no próprio gateway (ffmpeg da
   imagem dele) para `ogg/opus` e entrega como recado de voz (PTT) — resolve o `webm` do Chrome
   e o `mp4` do Safari sem conversão e sem dependência nova no nosso backend (o §4.4 da spec da
   Onda 8 pedia exatamente isso: nenhuma linha de conversão aqui). Imagem, PDF e documento
   continuam em `sendMedia`. Vale também para áudio anexado pelo clipe (um `.mp3` chega ao
   paciente como recado de voz): uma regra só, e a bolha do CRM é a mesma nos dois casos.
2. `audio/webm` entra em `ALLOWED_MEDIA_MIME_TYPES`. Sem isso o recado gravado no Chrome era
   `400 VALIDATION_ERROR` (D-169: saída rejeita).
3. Sniff de magic bytes: o `file-type` rotula **qualquer** WebM como `video/webm` e MP4 que não
   seja `M4A ` como `video/mp4` — é o caso do `MediaRecorder` (Chrome e Safari). Declarado
   `audio/webm` com detectado `video/webm`, ou `audio/mp4`/`audio/aac` com detectado
   `video/mp4`, é o **mesmo contêiner**, não troca de categoria, e o declarado é mantido. Sem essa
   regra o recado virava `application/octet-stream`, ia como "documento" e perdia o player. A
   regra não abre nada para HTML/SVG: só vale para esses dois contêineres de mídia.
**Motivo:** o `sendMedia` com `mediatype: audio` repassa o arquivo como está; `webm` não é
formato de áudio do WhatsApp e o paciente no iPhone não conseguiria ouvir. O `sendWhatsAppAudio`
é o caminho documentado do Evolution para recado de voz.
**Pendência:** só um teste com WhatsApp real confirma que o gateway v2.3.7 converte o `webm` do
Chrome e o `mp4` do Safari e que o paciente ouve no Android e no iPhone.
**Impacto:** `backend/src/lib/evolution-client.ts`, `backend/src/services/media.service.ts`
(sniff), `shared/types/media.types.ts` (allow-list), `docs/api/API_CONTRACTS.md` §2d
(attachments e Hardening de mídia).

## 2026-09-25 — Conciliação com o LIS pela API do Bitlab (CRMLAB-52)

### D-119: Conciliação LIS ↔ propostas — nº do orçamento na proposta, requisição fecha como `ganho`
> **Itens 4, 5 e 6 substituídos pela D-252 (CRMLAB-60, 02/10/2026):** requisição não fecha mais
> como `ganho` em nenhuma origem. Os demais itens (vínculo, formato, momentos, idempotência,
> purge, `realized`) continuam valendo.
**Decisão:** o vínculo entre uma proposta do CRM e um orçamento do LIS é o **número do orçamento
do LIS** (`lis_budget_number`), digitado pela atendente na proposta. A API do Bitlab não tem campo
livre de referência (confirmado no manual de 25/09/2026), então o vínculo nasce do lado do CRM.
Escrita pelo `PATCH /proposals/:id/lis-reference` (API_CONTRACTS.md §3). Quem pode: a dona da
proposta ou manager+.
1. **Formato do número:** só dígitos, 1 a 20, sem os zeros à esquerda (`"001234"` grava
   `"1234"`). `lis_budgets.number` já chega assim da planilha (célula numérica) e da API
   (`String(ORCAMENTO)`, que é inteiro). A comparação é exata sobre o valor normalizado.
2. **Um orçamento, uma proposta:** o índice único parcial de D-118 recusa um número que outra
   proposta do tenant já usa → `CONFLICT` com `details.reason: "lis_budget_number_taken"`.
   `null` desfaz o vínculo. Em proposta `ganho` → `PROPOSAL_ALREADY_CLOSED` (o vínculo que fechou
   a proposta não pode sumir depois). Em proposta `perdido` é aceito: o número serve para auditar
   o conflito do item 5.
3. **Concilia em dois momentos:** (a) no `PATCH`, contra o `lis_budgets` que já existe. Com a
   sincronização incremental (D-185), um orçamento que não muda mais nunca volta pela API, então
   esperar a próxima carga deixaria sem conciliar a proposta cujo número foi digitado depois;
   (b) no fim de cada chunk de importação ou sincronização, só para os números daquele chunk.
4. **Requisição encontrada** (`lis_budgets.requisition_number` preenchido) numa proposta **não
   terminal** → a proposta vai para `ganho` **em qualquer estágio não terminal**, inclusive
   `novo_contato`, que a matriz manual não deixa ir direto para `ganho`. É a única exceção a
   `ALLOWED_TRANSITIONS`, e só vale pela origem LIS (BUSINESS_RULES.md §3, WORKFLOWS.md §4).
   `ProposalService.markWonFromLis` reaproveita o que `updateStatus` já faz: histórico de
   estágio, mensagem de sistema, invalidação de analytics, audit log `update_proposal_status`
   com `newValues.source: "lis"` e WS `proposal.status_changed`. `changedBy` fica `null`: quem
   fechou foi o LIS, não uma pessoa. Grava `lis_reconciled_at = NOW()`.
   Proposta com aprovação de desconto `pending` também fecha: a alçada era sobre o desconto
   oferecido, e o LIS confirma que o paciente seguiu com o pedido.
5. **`perdido` não reabre.** Requisição num orçamento de proposta `perdido` grava os campos
   `lis_*` e um audit log `lis_reconcile_conflict`, e o status não muda. Reabrir desfaria a
   decisão de uma pessoa com base num dado externo. O gestor decide.
6. **Pagamento só grava valor e data.** `lis_requisition_number`, `lis_paid_value` e
   `lis_paid_on` espelham o orçamento a cada conciliação, qualquer que seja o status. Pagamento
   **sem** requisição não muda status.
7. **Idempotente:** reconciliar o mesmo orçamento duas vezes não gera segundo histórico, segunda
   mensagem nem segundo audit. O `UPDATE ... WHERE status NOT IN ('ganho','perdido')` decide
   quem transiciona, e o `WHERE` dos campos `lis_*` só escreve se algo mudou.
8. `lis_budgets.proposal_id` é gravado junto com o vínculo e zerado quando ele é desfeito.
   **Purge bloqueado** se houver qualquer `lis_budgets.proposal_id` no tenant → `CONFLICT` com
   `details.reason: "lis_budgets_reconciled"`. Limpar a base apagaria o lado B de propostas já
   fechadas.
9. `ImportLisResponse.proposalsWon` e `lis_imports.proposals_won` contam as propostas que aquela
   rodada levou para `ganho`. `FunnelReport` ganha `realized: { wonFromLis, paidCount, paidValue }`
   (API_CONTRACTS.md §5): propostas ganhas pelo LIS por `closedAt` no período, e pagamentos por
   `lis_paid_on` no período (janela de pagamento, BUSINESS_RULES.md §11.7).
**Motivo:** era a decisão 3 do lead no spec da fusão (08/09), nunca escrita aqui. O item 3(a) é
novo: a sincronização por alteração (D-185) tornou obrigatório conciliar também na hora do
`PATCH`.
**Impacto:** `shared/types/proposal.types.ts`, `analytics.types.ts`, `lis.types.ts`;
`proposal.service.ts` (`setLisReference`, `markWonFromLis`), `lis-reconcile.service.ts` (novo),
`lis-import.service.ts` (hook por chunk, purge bloqueado), `analytics.repository.ts`
(`realized`); frontend `ProposalModal.tsx` (campo + selo "Conciliado"), `Analytics.tsx`
(cartão "Receita realizada (LIS)"); API_CONTRACTS §3/§5/§10, SERVICES §4/§19/§25,
BUSINESS_RULES §3, WORKFLOWS §4, PAGES.

### D-185: Orçamentos do LIS entram também pela API do Bitlab, por sincronização incremental agendada
**Decisão:** além da planilha (que continua como plano B), o CRM **puxa** os orçamentos do
Bitlab pela **API de Orçamentos v1** (`POST {BITLAB_API_BASE_URL}/v1/bitlab/orcamentos`, manual
de 25/09/2026, contrato assumido em SERVICES.md §24.1).
1. **Chave por laboratório, cifrada:** `lis_sync_settings.api_key` (SCHEMA.md §31), cifrada em
   repouso pelo mesmo `secret-box` de `tenant_channels` (D-076, chave `CHANNEL_SECRET_KEY`). O
   admin cola a chave em **Configurações → Integração LIS**. A chave nunca volta pela API (sai
   `apiKeyMasked`, D-064), nunca vai para log nem para audit (`"[REDACTED]"`) e nunca chega ao
   frontend. A URL base é da instalação (`BITLAB_API_BASE_URL`, env), não do tenant: o Bitlab é
   um só.
2. **Carga incremental** com `tipoData: "alteracao"`, de `lis_sync_settings.watermark` até
   agora, percorrendo as páginas enquanto `temProxima` (`tamanhoPagina` 500, no máximo 200
   páginas por rodada). A **maior** `marcaDagua` da rodada só é gravada **depois** de todas as
   páginas gravadas com sucesso. Se a rodada falhar no meio, a próxima recomeça da marca antiga,
   e a idempotência do upsert (BUSINESS_RULES.md §11.1) absorve o que for relido. **Primeira
   carga:** sem marca, parte de 90 dias atrás (`LIS_SYNC_INITIAL_DAYS`).
3. **Mesmo caminho da planilha:** cada orçamento da API vira um `LisSpreadsheetRow` (mapeamento
   em BUSINESS_RULES.md §11.10) e passa pelo `consolidateLisRows` e pela resolução de
   convênio/atendente do `LisImportService`, com o mesmo upsert em chunks. Não existe segunda
   implementação da regra. `lis_imports` ganha `kind: 'sync'` (`file_name NULL`).
4. **Uma linha de histórico só quando entra dado:** a rodada que recebe ≥ 1 orçamento grava um
   `lis_imports(kind: 'sync')`, e é dele o `import_id` das linhas. Rodada vazia não polui o
   histórico de importações: só atualiza `last_run_at`/`last_success_at` em `lis_sync_settings`.
   Falha grava `last_error`, e a tela mostra.
5. **Agendamento:** `setInterval` no processo, a cada 30 min (`LIS_SYNC_INTERVAL_MS`), o mesmo
   padrão da limpeza de `refresh_tokens` (D-155), com `.unref()`, best effort e sem derrubar o
   boot. O backend roda numa instância só (VPS única): uma trava em memória por tenant impede
   duas rodadas simultâneas (timer + "Sincronizar agora" → `CONFLICT` com
   `reason: "lis_sync_running"`).
6. **Chave recusada desliga a sincronização:** um `403` do Bitlab grava `last_error` e põe
   `enabled = false`. Isso evita bater 48 vezes por dia com uma chave errada. O admin religa
   depois de corrigir. Timeout, `5xx` e resposta fora do contrato só gravam `last_error`, e a
   próxima rodada tenta de novo.
7. **Campos que NÃO são gravados:** `ID_CPF` e `DT_NASCIMENTO`. É dado pessoal sem uso na
   conciliação, e a retenção de `patient_name` do LIS ainda está em aberto (spec da fusão,
   pendência 4). Também ficam de fora `QTD_EXAMES`, `CONVENIO_REQUISICAO` e `CONTA_NULO`: nada
   no CRM os usa. `CONTA_NULO` é redundante com `REQUISICAO` preenchido.
8. **Fonte instável, validação na borda:** o cliente valida o envelope com zod e lê `sucesso` e
   `status` além do código HTTP. Registra em log `warn` qualquer `avisos[]` não vazio e o header
   `X-API-Deprecation: true`, que é o aviso de mudança prometido pelo Bitlab.
**Motivo:** a planilha exigia que alguém exportasse e subisse o arquivo. Sem isso, o "ganho
automático" de D-119 só acontecia quando alguém lembrava. A API entrega o mesmo dado com
paginação e filtro por alteração, o que resolve o pagamento que chega semanas depois da emissão.
A chave fica por tenant, e não no `.env`, porque o CRM é multi-laboratório e trocar a chave não
pode exigir deploy.
**Impacto:** `backend/migrations/026_lis_sync.sql`, `shared/types/lis.types.ts`,
`backend/src/lib/bitlab-client.ts` (novo), `lis-sync.service.ts` e `lis-sync-settings.repository.ts`
(novos), `lis-import.service.ts` (entrada comum para planilha e API), `main.ts` (agendamento),
`config/env.ts`, frontend `/settings/lis-integration` (novo); API_CONTRACTS §10.3, SERVICES
§24, SCHEMA §25/§31, BUSINESS_RULES §11.10, PAGES §20, SECURITY, ENVIRONMENTS.

### D-186: O agendador da sincronização lista os tenants devidos com `withoutTenant()`, e só isso
**Decisão:** a cada tique, o agendador precisa saber **quais** tenants sincronizar antes de ter
um contexto de tenant, o mesmo problema do login e do webhook. Ele chama
`lisSyncSettingsRepo.listEnabledTenantIds()` dentro de `db.withoutTenant()`, e a consulta devolve
**só `tenant_id`** (`WHERE enabled AND api_key IS NOT NULL`). Toda a rodada de cada tenant (ler
a chave, chamar o Bitlab, gravar) roda dentro de `db.withTenant(tenantId)`, sob RLS, como uma
requisição comum.
**Motivo:** a lista de exceções de SCHEMA.md (RLS) diz que nenhum outro caminho deve usar
`withoutTenant()`. Na prática, o webhook e a limpeza de tokens já usam. Registrar a exceção,
com a projeção mais estreita possível, é melhor que deixá-la implícita. Ler a chave fora do
contexto do tenant daria a um bug no agendador acesso às chaves de todos os laboratórios.
**Impacto:** `lis-sync-settings.repository.ts`, `main.ts`, SCHEMA.md (tabela de exceções).

### D-187: Data e hora do Bitlab viram a forma canônica `YYYY-MM-DD HH:mm:ss` (Brasília) pelos componentes da string
**Decisão:** toda data/hora que chega do Bitlab (`DATA_ORÇAMENTO`, `Data_Pagamento`,
`marcaDagua`) passa por uma função só, `parseBitlabDateTime` (`bitlab-client.ts`), que devolve
`YYYY-MM-DD HH:mm:ss` no relógio de Brasília **pelos componentes da string**, sem `new Date()`
(mesmo princípio de D-110). `issued_on`/`paid_on` são os 10 primeiros caracteres dessa forma.
A `marcaDagua` é gravada já canônica, e é por isso que a comparação "maior marca das páginas"
pode ser feita como texto: nessa forma a ordem léxica é a cronológica. A marca volta ao Bitlab
como `dataInicio` na mesma forma, que é a do pedido documentado no manual.
Formas aceitas: `dd/mm/yyyy hh:mm:ss` (e só `dd/mm/yyyy`, que vira 00:00:00) e o ISO antigo
`YYYY-MM-DDTHH:mm:ss.sssZ`, lido sem conversão de fuso. `marcaDagua` que não é data reconhecível
é resposta fora do contrato (`contract`): gravá-la faria a rodada seguinte partir de lugar nenhum.
**Motivo:** na resposta ao e-mail de integração (25/09/2026), o Bitlab confirmou que o `Z` estava
errado (a hora já era de Brasília) e trocou o formato para `dd/mm/yyyy hh:mm:ss`, sem `Z`. Com o
formato brasileiro, comparar a marca como texto seria errado ("30/09" > "01/10"), e cortar os 10
primeiros caracteres daria `dd/mm/yyyy` em vez de data. Normalizar na borda mantém o resto do
código com uma forma só. O ISO continua aceito porque custa uma alternativa na regex e protege
de uma volta atrás do Bitlab.
**Conferido no primeiro teste real (25/09/2026, a partir da VPS, chave válida):** as datas dos
orçamentos vêm `dd/mm/yyyy hh:mm:ss`; a `marcaDagua` vem **já** em `YYYY-MM-DD HH:mm:ss` (a forma
canônica) e é aceita de volta como `dataInicio`. O filtro compara com `>=`: o último orçamento da
rodada anterior volta na seguinte, o que é inofensivo porque o upsert é idempotente.
**Impacto:** `bitlab-client.ts` (`parseBitlabDateTime`, `bitlabDateToIsoDate`,
`watermarkToBitlabDateTime`), SERVICES.md §24.1, BUSINESS_RULES.md §11.10.

### D-188: Recebido do LIS = soma dos pagamentos ativos, a partir de um extrato por `ID_PAGAMENTO` (CRMLAB-53)
*(Número reservado em 25/09/2026; decisão escrita em 28/09/2026, depois da resposta do Bitlab.)*
**Decisão:**
1. **Extrato de pagamentos:** tabela nova `lis_budget_payments` (migração 032, RLS por tenant),
   uma linha por pagamento: `budget_number`, `requisition_number`, `payment_key`, `source`
   (`api` | `planilha`), `paid_at` (`TIMESTAMP` sem fuso, com segundos, relógio de Brasília,
   D-187), `paid_value`, `status` (`ativo` | `estornado`), `reversed_at`, `payment_method`,
   `card_brand`, `import_id`, `updated_at`. Chave única `(tenant_id, budget_number, payment_key)`.
2. **Chave do pagamento:** na API é o `ID_PAGAMENTO`. Na planilha, que não tem ID nem situação,
   é `planilha:<paid_at>:<valor>`.
3. **Gravação:** `ON CONFLICT ... DO UPDATE` de situação, data do estorno, forma e bandeira. O
   pagamento muda de `ATIVO` para `ESTORNADO` **na mesma linha**; rodar a mesma carga duas vezes
   não muda nada. A linha nunca é apagada pela carga (o LIS não apaga: o mecanismo é o estorno).
   Linha da API sem `ID_PAGAMENTO` (orçamento sem pagamento) não gera extrato.
4. **Valor derivado** em `lis_budgets`, recalculado no mesmo chunk, para os orçamentos do chunk:
   - Se o orçamento tem **algum pagamento da API**: `paid_value = LEAST(SUM(ativos da API),
     requisition_value)`. Os da planilha desse orçamento são ignorados (a API manda, e somar os
     dois contaria o mesmo pagamento duas vezes).
   - Senão, se tem pagamentos **só da planilha**: `LEAST(SUM(todos), requisition_value)` (a
     planilha não diz quem foi estornado; o teto é a proteção).
   - `paid_on` = data do último pagamento considerado, **de qualquer valor** (a régua de fatos da
     D-204 conta pagamento de R$ 0 como pagamento, e isso não muda); nenhum considerado (só
     estornados) → `paid_value = 0`, `paid_on = NULL`.
   - Orçamento **sem nenhuma linha no extrato** (carga anterior ao card) fica como está.
   - `requisition_value` nulo → sem teto.
5. **`consolidateLisRows`** deixa de decidir pagamento: só consolida os campos do orçamento (maior
   total vence, §11.1). O `upsertBudget` deixa de gravar `paid_value`/`paid_on`.
6. **Relatórios:** continuam lendo `lis_budgets.paid_value`/`paid_on`. O `DISTINCT ON
   (requisition_number)` da §11.2 **fica**, porque ele resolve outra coisa: dois orçamentos com a
   mesma requisição.
7. **Estorno depois de `ganho`:** a proposta **não reabre** (D-192 item 2); `lis_paid_value` e
   `lis_paid_on` são atualizados pela conciliação (D-119 item 6), e Resultados/comissão refletem o
   valor novo.
**Motivo:** o Bitlab confirmou em 28/09/2026 que a API devolve um movimento por linha, que linha
zerada, valor repetido e soma acima da requisição são **estornos**, e que a linha estornada continua
saindo. Ele incluiu na v1 `ID_PAGAMENTO`, `SITUACAO_PAGAMENTO` (`ATIVO`/`ESTORNADO`), `DATA_ESTORNO`,
`FORMA_PAGAMENTO` e `BANDEIRA_CARTAO`, que a consulta pela VPS confirmou já estarem em produção
(1.198 pagamentos, `ID_PAGAMENTO` único). Os casos 66760 (528,26), 68905 (783,55), 68785 (837,47) e
66210 (676,24) fecham com a soma dos ativos. A regra antiga ("a última linha sobrescreve") zerava
orçamentos pagos (68281) e deixava R$ 17 mil de fora.
**Impacto:** migração 032; `bitlab-client.ts` (schema e `toLisRow` com os campos novos, `paidAt`
com segundos), `lis-spreadsheet.ts` (`paidAt` com hora; `consolidateLisRows`),
`lis-import.repository.ts` (`upsertPayments`, `recomputePaidValues`), `lis-import.service.ts`;
BUSINESS_RULES §11.1/§11.2/§11.10, SCHEMA §26 + tabela nova, SERVICES §19/§24.1.

### D-189: Releitura diária de 90 dias pega o estorno; a planilha vira plano B, ligada por regra (CRMLAB-53)
> **Itens 1, 2 (releitura diária) e 3 substituídos pela D-253 (CRMLAB-80, 30/09/2026).** Os itens 4 e 5 (planilha como plano B) continuam valendo.

**Decisão:**
1. **O estorno não volta na consulta incremental.** A consulta pela VPS (28/09/2026) mostrou que
   `tipoData=alteracao` filtra só por emissão/`Data_Pagamento`: nos 5 estornos testados, a linha
   não voltou na janela da `DATA_ESTORNO`. O maior intervalo observado entre pagamento e estorno
   foi de 15 dias.
2. **Duas marchas na mesma sincronização:**
   - **incremental**, a cada tique (2 min, D-199), como hoje, a partir da `marcaDagua`;
   - **releitura completa**, uma vez por dia, no primeiro tique depois das **03:00 de Brasília**:
     janela dos últimos `LIS_SYNC_INITIAL_DAYS` (90) dias. Grava pelo mesmo `ingestRows`, e os
     estornos corrigem a situação pelo `ID_PAGAMENTO` (D-188 item 3).
   - A releitura **não recua a marca**: a marca gravada é a maior entre a atual e a recebida.
   - Controle em `lis_sync_settings.last_full_scan_on` (`DATE`, Brasília): só é gravado quando a
     releitura termina sem erro; se falhar, o próximo tique tenta de novo.
   - "Sincronizar agora" continua incremental.
3. **Estorno com mais de 90 dias** não é pego. Aceito: o maior intervalo visto foi de 15 dias, e
   o laboratório fecha comissão mensalmente. O pedido ao Bitlab para a `DATA_ESTORNO` contar no
   filtro `alteracao` fica registrado no card; se ele atender, a releitura continua como rede de
   segurança.
4. **Planilha como plano B:** nova seção nas Regras (D-190), `lisSource.spreadsheetImport`
   (`enabled: boolean`), **desligada por padrão**. Desligada: o botão "Importar planilha" some em
   Resultados e `POST /lis-imports` devolve `SPREADSHEET_IMPORT_DISABLED` (mesmo padrão de
   `MANUAL_PROPOSAL_DISABLED`, D-193). Ligada: a importação funciona como hoje, com a regra da
   planilha da D-188 item 4. Limpar a base (`purge`, admin) não depende da flag.
5. **Emenda à D-191:** este padrão **não** reproduz o comportamento anterior (a planilha estava
   sempre disponível). É intencional: o Michel decidiu em 28/09/2026 que a API é a carga principal.
**Motivo:** sem a releitura, um pagamento lido como ativo e estornado depois ficaria ativo para
sempre, e o recebido e a comissão ficariam acima do real. A consulta completa de 01/05 até hoje
tem 4 páginas, então reler 90 dias por dia custa pouco. A planilha não tem situação por pagamento,
então só serve de reserva para o caso de a API ficar fora do ar.
**Impacto:** migração 032 (`last_full_scan_on`); `lis-sync.service.ts` (modo da rodada,
`windowStart`); `shared/types/funnel-rules.types.ts` + `funnel-rules.service.ts` (seção nova);
`lis-import.service.ts` (trava); `errors.ts`/`api.types.ts` (`SPREADSHEET_IMPORT_DISABLED`);
frontend `Settings/Rules.tsx` e `Results.tsx`; SERVICES §24/§26, API_CONTRACTS §6c/§10.1.

## 2026-09-26 — Página de Regras do funil (CRMLAB-56)

### D-190: Regras do funil por laboratório, numa linha JSONB própria, com um ponto único de leitura
**Decisão:** as regras que o laboratório define na página **Configurações → Regras** ficam em
`funnel_rules` (SCHEMA.md §32, migração 027): uma linha por tenant, `rules JSONB` com o objeto
`FunnelRules` inteiro (`shared/types/funnel-rules.types.ts`, API_CONTRACTS.md §6c).
1. **Sem linha = padrões** (`DEFAULT_FUNNEL_RULES`, D-191), sem gravar nada, mesma disciplina de
   D-065. A leitura sempre sobrepõe o que está gravado aos padrões, chave por chave e com
   conferência de tipo: campo novo que um card futuro acrescentar nasce com o padrão em todo
   laboratório, e lixo no JSON cai no padrão em vez de derrubar a tela.
2. **Ponto único de leitura para os outros cards:** `readFunnelRules(tx, tenantId)`
   (`backend/src/services/funnel-rules.service.ts`, também exportado como `funnelRules.get`). Uma
   consulta por chave primária, dentro da transação de quem chama. É daqui que leem
   `ProposalService` (travas e origem, neste card), a proposta do Bitlab (CRMLAB-57), o envio
   (CRMLAB-58), o motor de tempo (CRMLAB-59) e a régua de fatos (CRMLAB-60). Ninguém lê a tabela
   direto.
3. **Quem lê e quem edita:** `GET /settings/funnel-rules` é de todo perfil de laboratório
   (a atendente vê a página, e o front precisa das travas para esconder o que o back recusaria).
   `PATCH` é **manager/admin**.
4. **PATCH parcial em qualquer nível** (`UpdateFunnelRulesRequest`): campo ausente preserva;
   campo desconhecido, tipo errado, prazo fora da faixa ou variável desconhecida no modelo →
   `VALIDATION_ERROR` com `details.fields` pelo caminho (`automation.sentToFollowUp.days`). Listas
   (`roles`) são trocadas inteiras.
5. **Auditoria:** `update_funnel_rules` (`entityType: "funnel_rules"`, `entityId` = tenant), com o
   objeto inteiro antes e depois, só quando algo mudou de fato (diff-then-audit, como a comissão).
6. **Vale dali para frente:** nenhuma regra reprocessa proposta existente. Trava nova vale na
   próxima tentativa de mover; prazo novo vale na próxima rodada do motor (CRMLAB-59).
**Motivo:** o Michel quer "a ferramenta bem ajustável: as regras de negócio o lab define". São ~20
campos em 4 seções, e mais cards vão acrescentar. Uma coluna por campo em `tenant_settings`
exigiria migração a cada regra nova. O JSONB com padrões no código mantém a migração única e o
tipo como contrato.
**Impacto:** `backend/migrations/027_funnel_rules.sql`, `funnel-rules.repository.ts`,
`funnel-rules.service.ts`, `funnel-rules.routes.ts` (novos), `modules.ts`; `shared/types/funnel-rules.types.ts`;
API_CONTRACTS §6c, SCHEMA §32, SERVICES §26, PAGES §21.

### D-191: Os padrões reproduzem o comportamento de hoje; "Criar pelo CRM" nasce ligado
**Decisão:** sem nada gravado, o CRM se comporta **exatamente** como antes do card:
- travas: `skipStages: true` (a matriz `ALLOWED_TRANSITIONS`), `reopenClosed.enabled: false`
  (`ganho`/`perdido` terminais), `requireLossReason: true`, `moveOthersCards: true` (gestor move
  card de qualquer atendente, como hoje);
- origem: `fromBitlab: true` **e** `manualInCrm: true`;
- automação (só guardada, D-190 item 6): Requisição → Negociação ligada; Pagamento → Ganho
  ligada; Orçamento enviado há **3** dias → Follow-up, ligada; Negociação sem pagamento há **7**
  dias → Follow-up, ligada; Follow-up há **15** dias → Perdido ("Silêncio"), **desligada**; alerta
  de "Novo orçamento" parado há **4 h**, ligado; **dias corridos**.
- mensagem de envio: `Olá, {paciente}! Segue o orçamento nº {numero_orcamento} ({convenio}), no
  valor de {valor}.` (o texto que o botão "Enviar orçamento" monta hoje, com as variáveis).
**Motivo:** o card não pode mudar nada até o laboratório editar, e a suíte atual tem que continuar
verde. `manualInCrm` desligado por padrão quebraria o único fluxo de criação que existe hoje (a
proposta do Bitlab chega no CRMLAB-57). **O Michel desliga "Criar proposta manualmente no CRM"
pela página quando quiser só o fluxo Bitlab.** Os prazos são os sugeridos no card; "corridos" é o
mais simples de explicar e de conferir.
**Impacto:** `DEFAULT_FUNNEL_RULES` em `shared/types/funnel-rules.types.ts`.

### D-192: As travas manuais valem no back e no front pela mesma função (`checkTransition`)
**Decisão:** `ALLOWED_TRANSITIONS`/`TERMINAL_STATUSES` deixam de ser a trava final e passam a ser
o **padrão** de uma regra. `checkTransition(rules.manualMoves, from, to, actor)` em
`shared/types/funnel-rules.types.ts` decide toda mudança de estágio **feita por uma pessoa**;
`ProposalService.updateStatus` recusa o que ela recusa, e o front (seletor "Mudar estágio",
botões Ganho/Perdido/Avançar, colunas do kanban) só oferece o que ela aceita (`allowedTargets`).
1. **Pular etapas** (`skipStages`): ligado = `ALLOWED_TRANSITIONS` (inclui `orcamento_enviado →
   negociacao/ganho` e `follow_up → ganho`). Desligado = `SEQUENTIAL_TRANSITIONS`: um passo para a
   frente, um para trás (D-105) e `perdido` de qualquer estágio aberto; `ganho` só a partir de
   `negociacao`.
2. **Reabrir Ganho/Perdido** (`reopenClosed`): desligado = terminais, como antes
   (`PROPOSAL_ALREADY_CLOSED`). Ligado, a proposta fechada volta para `orcamento_enviado`,
   `follow_up` ou `negociacao` (`REOPEN_TARGETS`), limpando `closed_at` e `reason_lost`
   (`sent_at` fica). Quem reabre: os perfis de `roles` (`attendant`/`manager`) e **sempre o
   admin**; perfil fora da lista → `FORBIDDEN` com `details.reason: "reopen_not_allowed"`. **Ganho
   conciliado pelo LIS não reabre** (`lis_reconciled_at` preenchido → `PROPOSAL_ALREADY_CLOSED`
   com `details.reason: "lis_reconciled"`): o LIS diz que virou requisição, e reabrir faria a
   próxima conciliação não fechar de novo. Reabrir grava histórico, audit
   `update_proposal_status` e WS como qualquer transição.
3. **Exigir motivo no Perdido** (`requireLossReason`): desligado, `perdido` sem `reasonLost` é
   aceito (`reason_lost` fica `NULL`, que o relatório de motivos já agrupa). Motivo enviado
   continua tendo que ser do enum (`INVALID_LOSS_REASON`).
4. **Mover card de outra atendente** (`moveOthersCards`): vale para o **gestor**. Desligado, o
   gestor só muda o estágio dos cards que ele mesmo criou → `FORBIDDEN` com `details.reason:
   "move_others_not_allowed"`. O **admin sempre pode** (é quem corrige). A atendente continua
   vendo só as próprias propostas (D-042); a regra não amplia a visibilidade.
5. **Ordem das recusas:** fechada (`closed`/`reopen_role`) → fora da matriz
   (`INVALID_STATUS_TRANSITION`, `details.allowed` = destinos vigentes) → dono do card → motivo de
   perda → aprovação pendente. A ordem antiga (fechada → matriz → motivo → aprovação) fica igual.
6. **Exceção de sistema:** `markWonFromLis` (D-119) **não** passa pelas travas: o LIS fecha em
   qualquer estágio aberto, com qualquer regra. O mesmo vale para as automações de CRMLAB-59/60,
   que são do sistema, não de uma pessoa.
7. **Arrastar no kanban:** durante o `dragover` só o estágio de origem é legível
   (`StageColumn`); a coluna usa `canTransition` com o ator "dono", e o `drop` confere a regra
   completa (dono incluído) antes de chamar a API. Quem decide continua sendo o back.
**Motivo:** o card pede que as travas "valham de fato" e que front e back não possam divergir,
como já era com a matriz compartilhada. Reabrir para um estágio aberto (e não para o estágio
anterior do histórico) evita depender do histórico e deixa a pessoa escolher onde retomar.
**Impacto:** `shared/types/funnel-rules.types.ts`, `proposal.service.ts` (`updateStatus`),
frontend `ActionsRow.tsx`, `ProposalModal.tsx`, `StageColumn.tsx`, `Proposals.tsx`,
`LostReasonForm.tsx`; BUSINESS_RULES §3, WORKFLOWS §4, API_ERRORS.

### D-193: "Criar proposta manualmente no CRM" desligado some da tela e o back recusa
**Decisão:** `origin.manualInCrm: false` → `POST /proposals` devolve **`MANUAL_PROPOSAL_DISABLED`
(409)**, antes de ler catálogo ou conversa. O front esconde "Novo Orçamento" (Atendimento),
"Novo atendimento" (pipeline, que só existe para levar ao `/budget/new`), a tela `/budget/new`
mostra o aviso em vez do formulário, e a seção **Descontos e aprovação** da página de Regras some.
No modal da proposta, a linha de desconto só aparece quando a proposta tem desconto (> 0): as
propostas manuais antigas continuam mostrando o desconto que tiveram.
1. **Ao menos uma origem ligada:** desligar as duas → `VALIDATION_ERROR` em `origin`.
2. **A alçada não muda de lugar nem de regra.** A seção Descontos e aprovação mostra a regra
   vigente (dentro da alçada aprova sozinha; acima vai para aprovação do gestor) e os limites
   padrão por perfil (`DEFAULT_DISCOUNT_LIMIT`). O limite de cada pessoa continua sendo editado em
   **Usuários & Permissões** (admin), e a página leva para lá.
3. **Proposta do Bitlab não passa por aprovação:** isso depende do campo de origem da proposta,
   que nasce no CRMLAB-57. Aqui fica só o liga/desliga e a visibilidade.
**Motivo:** "a UI esconde, o servidor recusa" (FRONTEND_BACKEND.md §4). Código novo e próprio,
em vez de `FORBIDDEN`, porque não é falta de permissão de quem chama: é o laboratório que
desligou o fluxo, e a tela precisa mostrar isso.
**Impacto:** `proposal.service.ts` (`create`), `api.types.ts`/`errors.ts`/API_ERRORS.md
(`MANUAL_PROPOSAL_DISABLED`), frontend `ConversationPanel`, `Proposals.tsx`, `Budget/New.tsx`,
`ProposalModal.tsx`, `Settings/Rules.tsx`.

### D-194: Modelo da mensagem de envio com variáveis fixas; Comissão passa a morar na página de Regras
**Decisão:**
1. **Mensagem de envio** (`sendMessage.template`, 1..1000 caracteres): as variáveis são
   `{paciente}`, `{numero_orcamento}`, `{valor}` e `{convenio}` (`SEND_MESSAGE_VARIABLES`).
   Qualquer outra `{coisa}` → `VALIDATION_ERROR` em `sendMessage.template`, com as desconhecidas
   listadas. `renderSendMessageTemplate(template, values)` em `shared/` é a função pura que o
   envio (CRMLAB-58) vai usar; os valores entram **já formatados** (`valor` em `R$ 1.234,50`). A
   página mostra a pré-visualização com dados de exemplo pela mesma função. Neste card o botão
   "Enviar orçamento" continua com o texto de hoje: trocar é do CRMLAB-58.
2. **Comissão** vira a seção 6 da página de Regras, com o mesmo formulário, o mesmo endpoint
   (`/settings/commissions`, API_CONTRACTS §6b) e as mesmas permissões: gestor lê, **admin
   edita** (a página de Regras deixa o gestor editar as outras seções, mas não a comissão, que
   continua sendo decisão de admin, D-113). A atendente **não vê** a seção (o `GET` é manager+).
   A rota antiga `/settings/commissions` **redireciona** para `/settings/rules#comissoes`, e o
   item "Comissão" sai do menu. Nenhuma regra de cálculo muda.
**Motivo:** o card pede uma página só para as regras do laboratório, e comissão é uma delas. Não
mexer no endpoint nem na permissão mantém `/sales/summary` e os testes da comissão como estão.
**Impacto:** `shared/types/funnel-rules.types.ts`; frontend `Settings/Rules.tsx` (novo),
`Settings/Commissions.tsx` (vira seção), `route-config.ts`, `routes/index.tsx`; PAGES §19/§21.
### D-195: Proposta de origem `bitlab` — sem conversa, sem itens, total = o do orçamento do Bitlab (CRMLAB-57)
**Decisão:** `proposals` ganha `origin` (`'crm'` | `'bitlab'`, `NOT NULL DEFAULT 'crm'`: toda
proposta existente é `crm`). Na origem `bitlab` a proposta nasce do orçamento do LIS (D-196) e:
1. **`conversation_id` e `created_by` passam a aceitar `NULL`**, e só nessa origem: o CHECK
   `proposals_crm_origin_complete` exige os dois quando `origin = 'crm'`. A API de Orçamentos não
   traz telefone, então não há conversa nem paciente; o vínculo com a conversa é do CRMLAB-58.
2. **Total:** `total_price` espelha `lis_budgets.total_value`. É a exceção declarada à regra §1 de
   BUSINESS_RULES: a proposta `bitlab` **não tem itens** do catálogo, e a fonte da verdade do
   valor é o orçamento do Bitlab. `discount_percent = 0`, `approval_status = 'none'`. A cada
   ingestão do mesmo orçamento a conciliação regrava `total_price` (e `insurance_id`) se
   mudaram, **enquanto a proposta não for terminal**. Guardar o número em `total_price` (e não
   só no JOIN) mantém o funil, o pipeline, a receita e o ranking sem nenhum caso especial.
3. **Nada de dado pessoal novo:** nome do paciente, data do orçamento e atendente do Bitlab vêm
   por JOIN com `lis_budgets` (`patient_name`, `issued_on`, `attendant_name`), nunca copiados.
   Na resposta: `patientName` = `COALESCE(conversa, lis_budgets)`, `lisIssuedOn`,
   `lisAttendantName`. `lisRequisitionNumber` sobe de `ProposalDetail` para `Proposal` (o selo
   "Pré-cadastro feito" do cartão lê a listagem).
4. **Convênio** = `lis_budgets.insurance_id` (o mesmo resolvido pela ingestão, D-114).
5. **Responsável provisório** = o login ligado ao atendente do Bitlab (`lis_budgets.attendant_id
   → attendants.user_id`, só usuário ativo). Sem vínculo, `created_by` fica `NULL`. O dono
   definitivo é quem enviar (CRMLAB-58).
6. **Visibilidade:** proposta `bitlab` **sem responsável** é vista por qualquer pessoa do tenant
   (fila comum de "Novo orçamento"); com responsável, vale D-042 (atendente vê só as suas). Sem
   isso, a atendente que emitiu o orçamento no Bitlab e ainda não tem o login ligado ao nome do
   LIS não veria o próprio cartão.
7. **O que ela não faz:** não edita itens, desconto nem o nº do orçamento (é a identidade dela):
   `PATCH /items`, `/discount` e `/lis-reference` → `PROPOSAL_EDIT_NOT_ALLOWED` com
   `details.reason: "bitlab_origin"`. Não passa por aprovação de desconto. Transição de estágio
   sem conversa não grava mensagem de sistema (não há onde). A ficha do paciente não a mostra
   (não há paciente), e o ranking por atendente ignora as sem responsável.
**Motivo:** o fluxo das atendentes (Epic CRMLAB-55) é criar o orçamento no Bitlab, como sempre, e
conferir no CRM. Um card que exigisse conversa e itens não poderia nascer sozinho. Deixar os
campos nulos só na origem nova, com CHECK, mantém o invariante antigo intacto para `crm`.
**Impacto:** migração `028_bitlab_origin.sql`, `shared/types/proposal.types.ts`,
`proposal.repository.ts`, `proposal.service.ts`, `analytics.repository.ts`,
`lis-reconcile.service.ts`; frontend `ProposalCard`, `ProposalModal`, `ActionsRow`; SCHEMA §5,
API_CONTRACTS §3, BUSINESS_RULES §1/§3, SERVICES §4.

**Emenda (integração CRMLAB-56 × 57, 26/09/2026):** para a trava "mover card de outra atendente" (D-192), cartão sem responsável conta como da fila comum: `isCardOwner(createdBy, userId)` em `shared/` devolve `true` quando `createdBy` é `null`. Sem isso a atendente via o cartão do Bitlab e não conseguia movê-lo (403 `not_owner`). O gate `isBitlabOriginEnabled` passa a ler `origin.fromBitlab` das Regras.

### D-196: Proposta nasce na ingestão do orçamento, só a partir da ativação, sem duplicar (CRMLAB-57)
**Decisão:** no hook por chunk de `LisImportService.ingestRows` (planilha e sincronização),
depois do upsert e **antes** da conciliação, `createBitlabProposals(tx, tenantId, numbers)` cria
uma proposta `bitlab` em `novo_contato` para cada orçamento do chunk **sem proposta vinculada**.
1. **Liga/desliga:** `isBitlabOriginEnabled(tx, tenantId)` (`backend/src/services/bitlab-origin-gate.ts`),
   uma função só. Enquanto a regra "Nascer do orçamento do Bitlab" (CRMLAB-56) não existe, devolve
   `true`; a integração troca o corpo.
2. **Sem avalanche de histórico:** `tenant_settings.bitlab_proposals_since` (`DATE`, dia de
   Brasília). É gravado na **primeira ingestão com a regra ligada** (`COALESCE`: nunca anda
   depois) e só nasce proposta de orçamento com `issued_on >= bitlab_proposals_since`. A migração
   não preenche nada. Orçamento sem data de emissão não nasce. Assim, a primeira carga de 90 dias
   e o dump de produção restaurado na hml (com `lis_budgets` antigos) não viram cartão, e não
   existe backfill. Quando a regra do CRMLAB-56 for ligada pela primeira vez, a marca é a data
   dessa ligação (a primeira ingestão depois dela).
3. **Idempotente e à prova de corrida:** a seleção é "orçamento do chunk sem `proposals` com
   esse `lis_budget_number`", e o INSERT usa `ON CONFLICT (tenant_id, lis_budget_number) WHERE
   lis_budget_number IS NOT NULL DO NOTHING` sobre o índice único parcial de D-118. Reimportar a
   planilha, reler a janela da sincronização ou repetir um chunk não duplica. Planilha e
   sincronização ao mesmo tempo também não: o `pg_advisory_xact_lock` do `proposal_number`
   serializa as duas transações, e a segunda cai no `DO NOTHING`.
4. **Registro:** histórico `novo_contato` com `changedBy: null`; audit `create_proposal` na
   transação do chunk com `userId: null` e `newValues: { origin: "bitlab", lisBudgetNumber,
   totalPrice, status }`. `lis_imports.proposals_created` conta as criadas na rodada.
5. **Tempo real:** WS `proposal.created` (`{ proposalId }`) por proposta, **depois do commit**, e
   invalidação do cache de analytics. O cartão aparece no Kanban sem recarregar.
**Motivo:** o card tem que aparecer sozinho, pelos dois caminhos de entrada, sem inundar o funil
com meses de orçamentos antigos e sem cartão duplicado quando a mesma janela é relida (a
sincronização relê o último orçamento a cada rodada, D-187).
**Impacto:** `028_bitlab_origin.sql`, `bitlab-origin-gate.ts` e `bitlab-proposal.service.ts`
(novos), `lis-import.service.ts`, `shared/types/websocket.types.ts`, `lis.types.ts`; frontend
`api/ws.ts`; SERVICES §19/§26, SCHEMA §5/§16/§25, FRONTEND_BACKEND "Real-time".

### D-197: Exceção à D-119 — orçamento do Bitlab com requisição em "Novo orçamento" não vira `ganho`, ganha o selo "Pré-cadastro feito" (CRMLAB-57)
**Decisão:** na conciliação (D-119 item 4), proposta de origem `bitlab` **em `novo_contato`** com
requisição encontrada **não** vai para `ganho`: só espelha `lis_requisition_number` (e
pagamento), que o cartão mostra como o selo **"Pré-cadastro feito"**. Isso vale também para o
orçamento que já chega com requisição (pré-cadastro): o cartão nasce em "Novo orçamento". Em
qualquer outro estágio, e em toda proposta de origem `crm`, a D-119 continua como está.
**Motivo:** requisição no mesmo dia do orçamento é, no balcão, o pré-cadastro, não o paciente
aceitando uma proposta que o CRM enviou. Fechar como ganho um cartão que ninguém conferiu nem
enviou inflaria a conversão. A régua nova (requisição → negociação, pagamento → ganho) é o
CRMLAB-60.
**Limitação conhecida:** a conciliação só roda quando o orçamento volta numa ingestão ou quando
alguém digita o número. Um cartão com pré-cadastro que depois é enviado (`orcamento_enviado`) só
vai a `ganho` na próxima vez que esse orçamento mudar no Bitlab. Fica para o CRMLAB-60.
**Impacto:** `lis-reconcile.service.ts`, BUSINESS_RULES §3, SERVICES §25, WORKFLOWS §4.

### D-198: Número digitado numa proposta do CRM absorve o cartão automático ainda não enviado (CRMLAB-57)
**Decisão:** em `PATCH /proposals/:id/lis-reference` numa proposta de origem `crm`, se o número
já pertence a uma proposta `bitlab` que está em `novo_contato`, **nunca foi enviada**
(`sent_at IS NULL`) e não tem conversa, o cartão automático é **absorvido**: apagado (`DELETE`,
o histórico e os itens vão em cascata, `lis_budgets.proposal_id` vira `NULL`), com audit
`absorb_bitlab_proposal` no id apagado (`oldValues: { proposalNumber, lisBudgetNumber,
totalPrice }`, `newValues: { absorbedBy }`), e o vínculo passa para a proposta manual, que
concilia na mesma transação. Depois do commit sai `proposal.updated` com o id apagado, para o
Kanban tirar o cartão. Em qualquer outro caso (cartão automático já enviado, em outro estágio ou
número de outra proposta `crm`), continua `CONFLICT` `lis_budget_number_taken`.
**Motivo:** é o mesmo orçamento. A atendente que fez tudo pela conversa, do jeito antigo, não
pode ficar bloqueada por um cartão que o sistema criou sozinho, e deixar os dois produziria dois
cartões para uma venda. O cartão absorvido não tinha nada que a pessoa fez (sem envio, sem
conversa, sem itens), então apagar não perde trabalho; o audit guarda o que ele era.
**Impacto:** `proposal.service.ts` (`setLisReference`), `proposal.repository.ts`,
API_CONTRACTS §3, SERVICES §4.

### D-199: Sincronização a cada 2 minutos, sem sobrepor rodadas e sem log a cada tique vazio (CRMLAB-57)
**Decisão:** o padrão de `LIS_SYNC_INTERVAL_MS` cai de 30 min para **2 min** (`120000`), em
`env.ts`, `.env.example` e `docker-compose.prod.yml`. Isso emenda D-185 item 5. Para aguentar o
ritmo:
1. **Um tique por vez:** além da trava por tenant (D-185 item 5), o agendador ignora o tique
   quando o anterior ainda está rodando (`tickInProgress` no módulo). Uma rodada lenta nunca
   empilha outra.
2. **Log:** rodada **com** orçamentos recebidos continua `info` `lis_sync.completed`. Rodada
   vazia vira `debug`. Com 720 tiques por dia por laboratório, `info` em todos seria ruído.
3. **Chave recusada** continua desligando a sincronização (D-185 item 6). Com 2 min isso passa a
   ser o que evita 720 chamadas por dia com chave errada, em vez de 48.
A carga incremental (D-185 item 2, `dataInicio` = marca d'água) já relê só o que mudou desde a
marca. Uma rodada vazia é uma página com `orcamentos: []`.
**Motivo:** o cartão de "Novo orçamento" tem que aparecer enquanto a atendente ainda está com o
paciente no WhatsApp. 30 min é tarde demais para isso.
**Impacto:** `config/env.ts`, `backend/.env.example`, `docker-compose.prod.yml`,
`lis-sync.service.ts`; DEPLOYMENT.md, ENVIRONMENTS.md, SERVICES §24.

## 2026-09-26 — Enviar orçamento pelo cartão (CRMLAB-58)

### D-200: "Enviar orçamento" do cartão do Bitlab escolhe a conversa, envia e define o dono e o estágio (CRMLAB-58)
**Decisão:** o cartão de origem `bitlab` em `novo_contato` ganha o envio pelo próprio cartão,
`POST /proposals/:id/send` com `{ conversationId, message }` (API_CONTRACTS §3). A atendente
confere os dados do Bitlab, **escolhe** a conversa do paciente (o sistema só sugere, D-203) e
revisa a mensagem montada pelo modelo das Regras (`sendMessage.template` +
`renderSendMessageTemplate`, `valor` em R$, `convenio` = nome do convênio ou "Particular"). O
texto final é o que ela confirmou: o servidor não remonta o modelo.
1. **Só a partir de "Novo orçamento"** e só na origem `bitlab`. Origem `crm` →
   `PROPOSAL_EDIT_NOT_ALLOWED` com `details.reason: "crm_origin"` (a proposta do CRM continua
   com o "Enviar orçamento" de sempre, que muda o estágio e leva à conversa). Outro estágio
   aberto → `INVALID_STATUS_TRANSITION`; fechada → `PROPOSAL_ALREADY_CLOSED`; já enviada
   (já tem conversa vinculada) ou sendo enviada agora → `PROPOSAL_ALREADY_SENT` (409, código novo,
   `details.reason: "sent" | "in_progress"`). A atendente que perdeu a corrida para a colega
   deixa de enxergar o cartão (ele virou da colega, D-042), e mesmo assim recebe
   `PROPOSAL_ALREADY_SENT` `sent`, e não `NOT_FOUND`: ela o via na fila comum um instante antes,
   e o erro não revela nada além disso (achado do teste de concorrência).
2. **Quem envia:** quem vê o cartão (fila comum ou dona) e pode mexer nele pela trava "mover card
   de outra atendente" (`canActOnCard`, a mesma de `checkTransition`): dona ou cartão sem
   responsável, admin sempre, gestor se `moveOthersCards`. Recusa → `FORBIDDEN` com
   `details.reason: "move_others_not_allowed"`.
3. **A conversa** tem que ser uma que quem envia enxerga (atendente: as dela e a fila livre;
   gestor/admin: todas) e estar ativa. De outro tenant ou fora da visibilidade → `NOT_FOUND`;
   encerrada → `CONVERSATION_ARCHIVED`.
4. **O que o envio grava:** `conversation_id` = a conversa escolhida (o paciente vem junto, pelo
   `conversations.patient_id`: a ficha passa a listar a proposta); **`created_by` = quem enviou**
   (o responsável provisório da D-195 item 5 é substituído; é quem enviou que ganha a comissão);
   `sent_at = NOW()`; histórico de estágio com `changedBy` = quem enviou; mensagem de sistema
   "Orçamento #… enviado — R$ …" na conversa; audit `update_proposal_status` com
   `newValues: { status, source: "send", conversationId, createdBy, messageId }` e
   `oldValues: { status, conversationId: null, createdBy }`; WS `proposal.status_changed` depois
   do commit; cache de analytics invalidado.
5. **Estágio de destino** (`bitlabSendTarget` em `shared/`): **sem requisição →
   `orcamento_enviado`**; **com requisição (pré-cadastro, D-197) → `negociacao`**, se a regra
   "Requisição → Negociação" (`automation.requisitionToNegotiation`) estiver ligada; desligada,
   vai para `orcamento_enviado`. `novo_contato → negociacao` não existe na matriz manual: é uma
   **transição de sistema** (como a D-119 fez com `ganho`), que não passa por `checkTransition`
   no destino — só pela trava de dono do item 2. O paciente já fez o pré-cadastro: o orçamento
   enviado nesse caso já está em negociação.
**Motivo:** o fluxo do Epic CRMLAB-55 é o orçamento nascer no Bitlab e a atendente só conferir e
mandar. O vínculo com a conversa é o momento em que o cartão ganha paciente e dona.
**Impacto:** `proposal.service.ts` (`sendFromCard`), `proposal.routes.ts`,
`shared/types/{proposal,funnel-rules,api}.types.ts`, `errors.ts`; frontend `ProposalModal`,
`SendProposalPanel` (novo), `ActionsRow`; API_CONTRACTS §3, API_ERRORS, SERVICES §4, WORKFLOWS §4,
BUSINESS_RULES §3, PAGES §6.

### D-201: Tudo ou nada no envio — reserva do cartão, envio pelo caminho do atendimento, e só então o vínculo (CRMLAB-58)
**Decisão:** o envio acontece em três passos, e o cartão só muda no último:
1. **Reserva** (transação curta, `SELECT … FOR UPDATE` na proposta): todas as checagens da D-200
   e, se passarem, grava `send_claim_id` (UUID novo) e `send_claimed_at = NOW()` (migração 029).
   Duas atendentes ao mesmo tempo: a trava de linha serializa, a segunda vê a reserva viva e
   recebe `PROPOSAL_ALREADY_SENT` `in_progress` **sem mandar nada ao paciente**. Reserva com mais
   de **2 minutos** é considerada abandonada (queda do processo no meio do envio) e pode ser
   retomada; o envio mais lento possível (3 tentativas, teto de 60 s do nginx) cabe folgado.
2. **Envio** fora da transação, por `MessageService.createFromAgent`, o **mesmo** caminho do
   Composer do atendimento: grava a mensagem, emite `conversation.new_message`, respeita o canal
   (WhatsApp sai pelo driver do tenant; `direct`/`web` só grava) e o retry. **Falhou → desfaz a
   reserva e devolve o erro do envio** (`MESSAGE_SEND_FAILED` 502, `CONVERSATION_ARCHIVED`):
   estágio, conversa, dono e `sent_at` ficam como estavam. A mensagem fica na conversa com
   `status: "failed"`, como qualquer envio que falha no atendimento (a atendente vê o que não
   saiu); isso é histórico da conversa, não vínculo.
3. **Vínculo** (transação curta): confere que a reserva ainda é a dela (`send_claim_id`) e grava
   tudo da D-200 item 4 de uma vez, limpando a reserva. Se nesse meio-tempo o estágio mudou por
   outro caminho (a conciliação levou a `ganho`, alguém moveu à mão), o vínculo, o dono e o
   `sent_at` são gravados e o estágio fica como está.
**Por que não enviar dentro da transação:** `db.withTenant` não aninha (o driver de teste tem uma
conexão e serializa as transações, D-008), e o `MessageService` abre as próprias transações;
reproduzir o envio dentro da nossa duplicaria o caminho do atendimento. Além disso, segurar a
trava de linha durante uma chamada de rede de até 60 s travaria a conciliação daquele orçamento.
E enviar dentro da transação não elimina o risco que sobra: o commit ainda pode falhar depois do
WhatsApp aceitar.
**Risco que sobra (declarado):** se o passo 3 falhar depois de o WhatsApp aceitar (banco fora do
ar entre os dois passos), o paciente recebeu a mensagem e o cartão continua em "Novo orçamento",
com a reserva até expirar. É logado como `proposal.send_finalize_failed` com o `messageId`, a
mensagem aparece na conversa e a atendente recebe o erro. Tentar de novo depois de 2 minutos
reenvia a mensagem.
**Impacto:** migração `029_proposal_send_claim.sql`, SCHEMA §5, `proposal.service.ts`,
`proposal.repository.ts`, SERVICES §4.

### D-202: Depois do envio — "Reenviar mensagem", trocar a conversa e editar o responsável (CRMLAB-58)
**Decisão:**
1. **Reenviar mensagem** — `POST /proposals/:id/resend` `{ message }`: cartão `bitlab` já
   vinculado (conversa preenchida) em `orcamento_enviado`, `follow_up` ou `negociacao`. Manda de
   novo pela conversa vinculada, pelo mesmo `createFromAgent`, **sem mudar estágio nem
   `sent_at`**. Quem: a dona, gestor ou admin. Audit `resend_proposal_message`
   (`newValues: { conversationId, messageId }`). Resposta `201` com a `Message`. Falha do canal →
   o erro do envio, nada muda no cartão. Só na origem `bitlab`: a proposta `crm` não mudou (item
   8 do card), e o texto das Regras usa o nº do orçamento do Bitlab.
2. **Trocar a conversa vinculada** — `PATCH /proposals/:id/conversation` `{ conversationId }`:
   cartão `bitlab` já enviado, **não fechado** (`PROPOSAL_ALREADY_CLOSED`). Quem: dona, gestor ou
   admin (atendente que não é dona → `FORBIDDEN`). A conversa nova segue a regra de
   visibilidade da D-200 item 3 (encerrada é aceita: é correção de vínculo, nada é enviado). Não
   manda mensagem. Audit `update_proposal_conversation` (`oldValues/newValues: {
   conversationId }`), WS `proposal.updated`. Mesma conversa → nada gravado.
3. **Responsável** — `PATCH /proposals/:id/responsible` `{ userId }`, qualquer origem. É o
   `created_by`, que decide visibilidade e **comissão**:
   - **gestor/admin**: qualquer usuário **ativo** do laboratório com papel de tenant
     (`attendant`, `manager`, `admin`), em qualquer estágio, inclusive `ganho` (é como se
     corrige a comissão de uma venda atribuída errado);
   - **atendente**: só no cartão **de que ela é dona**, **não fechado**, e só para **outra
     atendente ativa**. Cartão sem responsável não é "dela": quem o assume é o envio. Fora disso
     → `FORBIDDEN` (`details.reason: "not_owner"` / `"closed"`); destino inválido (inativo, outro
     tenant, papel de fora) → `VALIDATION_ERROR` em `userId`.
   Audit `update_proposal_responsible` (`oldValues/newValues: { createdBy }`), WS
   `proposal.updated`, cache de analytics invalidado (ranking e comissão mudam). Mesmo usuário →
   nada gravado.
**Motivo:** o envio é o que fixa dona e conversa, mas quem erra de conversa ou pega o cartão da
colega precisa corrigir sem abrir um card novo. A atendente passar só para outra atendente e só o
que é dela é o recorte mais conservador que ainda resolve "fiquei com o cartão da Ana"; mexer em
venda fechada é do gestor, porque muda comissão paga.
**Impacto:** `proposal.service.ts` (`resendFromCard`, `relinkConversation`, `setResponsible`),
`proposal.routes.ts`, `shared/types/proposal.types.ts`; frontend `ProposalModal`,
`SendProposalPanel`, `ResponsibleField` (novo); API_CONTRACTS §3, SERVICES §4, PAGES §6.

### D-203: Sugestão de conversa por nome — tokens em comum, sem acento e sem caixa, a atendente sempre confirma (CRMLAB-58)
**Decisão:** o painel de envio lista as conversas **ativas** que a pessoa enxerga (o mesmo
`GET /conversations?status=active`, 100 mais recentes, ou o resultado da busca livre por nome ou
telefone, que é a busca do atendimento). Em cima vêm as **sugeridas**: as que têm nota de
semelhança > 0 entre o nome do paciente no Bitlab e o nome do contato/paciente da conversa, da
maior para a menor. A nota é `nameSimilarity(a, b)` em `shared/` (função pura, sem dependência):
1. normaliza (NFD sem diacríticos, minúsculas, só letras e dígitos) e quebra em palavras;
2. descarta partículas (`da`, `de`, `do`, `das`, `dos`, `e`) e palavras de 1 letra;
3. nota = palavras em comum ÷ palavras do nome menor (0 a 1). "MARIA DA SILVA SOUZA" × "Maria
   Souza" = 1; × "Maria Oliveira" = 0,5; × "João" = 0.
Nunca vincula sozinho: a sugestão só ordena e destaca; o botão fica desligado até a atendente
clicar numa conversa.
**Motivo:** o nome do Bitlab (cadastro, caixa alta, completo) e o do WhatsApp (o que o paciente
escreveu no perfil, curto) raramente são iguais, mas quase sempre dividem prenome e um sobrenome.
Palavras em comum explicam-se sozinhas, são determinísticas e testáveis; distância de edição ou
fonética seria dependência nova para ganho pequeno. Fazer no front sobre a lista que a tela já
busca evita um endpoint novo (Regra Zero) e reaproveita o recorte de visibilidade das conversas.
**Limitação:** a sugestão só enxerga as 100 conversas ativas mais recentes (ou o resultado da
busca). O paciente que está sendo atendido agora está nelas; para os outros existe a busca.
**Impacto:** `shared/types/name-similarity.ts` (novo); frontend `SendProposalPanel`; PAGES §6.

### D-204: Régua de fatos do LIS para o cartão do Bitlab — requisição leva a Negociação, pagamento leva a Ganho (CRMLAB-60 parcial; emenda D-119 e D-197)
> **Substituída pela D-252 (02/10/2026):** a régua deixou de ser provisória e passou a valer para
> todas as origens. O item 5 (`applySystemTransition`) continua valendo.
**Decisão:** na conciliação (D-119 item 4), a proposta de origem **`bitlab`** deixa de ir a
`ganho` pela requisição e passa a seguir as duas regras de automação das Regras (CRMLAB-56). A
origem **`crm` continua exatamente com a D-119** (requisição em qualquer estágio aberto →
`ganho`, sem olhar as Regras).
1. **Pagamento → Ganho** (`automation.paymentToWon`): `lis_budgets.paid_on` preenchido, com
   **qualquer valor**, num cartão `bitlab` em **qualquer estágio não terminal**, inclusive
   `novo_contato` (o paciente pagou no balcão antes de qualquer envio) → `ganho`, com
   `lis_reconciled_at` (selo "Conciliado"; não reabre, D-192 item 2). Desligada: não move.
2. **Requisição → Negociação** (`automation.requisitionToNegotiation`): requisição encontrada
   num cartão `bitlab` em `orcamento_enviado` ou `follow_up` → `negociacao`. Desligada: não
   move. Em `novo_contato` continua só o selo "Pré-cadastro feito" (D-197); em `negociacao`, com
   requisição e sem pagamento, o cartão fica onde está.
3. **Requisição sozinha nunca mais leva um cartão `bitlab` a `ganho`.** Requisição e pagamento
   juntos: vence o pagamento (vai direto a `ganho`).
4. **`perdido` não reabre** (D-119 item 5 continua): o espelho é gravado e o conflito de
   requisição é auditado uma vez (`lis_reconcile_conflict`).
5. **Transição de sistema reaproveitável:** `applySystemTransition(tx, tenantId, proposalId, {
   to, source, systemMessage, lisReconciled? })` em `proposal.service.ts` generaliza o antigo
   `markWonFromLis` (que agora a chama com `to: 'ganho', source: 'lis'`): trava a linha, não
   mexe em proposta fechada nem no mesmo estágio, grava histórico com `changedBy: null`,
   mensagem de sistema **só se houver conversa**, audit `update_proposal_status` com
   `userId: null` e `newValues.source` (`lis` = D-119 da origem `crm`, `lis_payment`,
   `lis_requisition`), tudo na transação de quem chama. Devolve `SystemTransition { proposalId,
   from, to, source }` ou `null`. Depois do commit, `announceSystemTransitions` emite um
   `proposal.status_changed` por transição (com o estágio de destino) e invalida o cache de
   analytics. `ImportLisResponse.proposalsWon` conta só as que foram a `ganho`.
6. **Idempotente** como a D-119 item 7: a segunda conciliação do mesmo orçamento não acha
   transição a fazer (o cartão já está no destino ou fechado).
**Provisória.** O valor pago que a sincronização grava ainda pode ser sobrescrito (é o que o
**CRMLAB-53** corrige, e a sincronização de produção está desligada até lá); por isso esta
decisão olha só a **data** de pagamento e vale "qualquer valor". O **CRMLAB-60 completo** fecha o
resto da régua (o que depende do valor pago e a conciliação que hoje só roda quando o orçamento
volta numa ingestão, D-197 "Limitação conhecida"). Até lá, esta regra é o comportamento.
**Motivo:** no fluxo novo (Epic CRMLAB-55) requisição é o paciente avançando, não fechando: o
dinheiro é que fecha. A D-119 fazia sentido quando a proposta nascia no CRM e o LIS só
confirmava; para o cartão que nasce do Bitlab ela inflava a conversão.
**Impacto:** `proposal.service.ts` (`applySystemTransition`, `announceSystemTransitions`,
`markWonFromLis`), `lis-reconcile.service.ts`, `lis-import.service.ts`; SERVICES §4/§25,
BUSINESS_RULES §3, WORKFLOWS §4.
## 2026-09-26 — Motor de tempo do funil (CRMLAB-59)

### D-205: O motor de tempo é um job periódico que conta o prazo desde a entrada no estágio atual
**Decisão:** `FunnelTimerService` (`backend/src/services/funnel-timer.service.ts`, SERVICES.md
§27) executa as três regras de prazo das Regras (D-190) e o alerta de "Novo orçamento" parado
(D-207). Cada regra só roda se estiver ligada.

| Regra (`automation.*`) | De → para | Quando |
|---|---|---|
| `sentToFollowUp` | `orcamento_enviado` → `follow_up` | há X dias no estágio |
| `negotiationToFollowUp` | `negociacao` → `follow_up` | há Y dias no estágio e `lis_paid_on` nulo |
| `followUpToLost` | `follow_up` → `perdido` (`reasonLost: "silencio"`) | há Z dias no estágio |

1. **Relógio:** conta a partir da **última linha de `proposal_status_history` com o estágio
   atual** da proposta. Toda mudança de estágio (manual, reabertura, LIS, régua de fatos, o
   próprio motor) grava uma linha nova, então o relógio zera sozinho, sem estado extra. Proposta
   sem linha para o estágio atual (não deveria existir, SCHEMA §10) é ignorada.
2. **Dias corridos** (`dayCounting: "calendar"`): o prazo vence quando `agora − entrada ≥ X × 24 h`.
   "X = 3" move no terceiro dia depois da entrada, na mesma hora, e não antes.
3. **Dias úteis** (`"business"`): segunda a sexta no relógio de Brasília. Entrada no fim de
   semana começa a contar na segunda 00:00. Cada dia útil soma 24 h e pula sábado e domingo
   (entrada quinta 10:00 com X = 3 vence terça 10:00). **Feriados ficam fora** (nem nacionais nem
   municipais): não há calendário de feriados no produto. Fuso fixo UTC−3 (`America/Sao_Paulo`,
   sem horário de verão desde 2019), mesma referência do Bitlab (D-187).
4. As funções são puras e ficam em `shared/types/funnel-timer.types.ts` (`timerDeadline`,
   `isDelayElapsed`, `isStaleNewBudget`): o front usa as mesmas para o selo (D-207).
5. **Agendamento:** `setInterval` no `main.ts`, mesmo padrão da sincronização LIS (D-185 item 5,
   D-199): `FUNNEL_TIMER_INTERVAL_MS` (padrão **300000 = 5 min**; **`0` desliga**), `.unref()`,
   best effort. Um tique por vez (`tickInProgress` no módulo): tique lento não empilha o seguinte.
6. **Percorre os laboratórios** com `withoutTenant()` projetando só `tenant_id` (tenants ativos
   com proposta aberta), a mesma exceção de D-186; todo o resto roda em `withTenant()`, sob RLS.
   Um laboratório com erro não para os outros (`warn` `funnel_timer.tenant_failed`).
7. **Lotes:** no máximo 200 cartões por regra, por laboratório, por tique (`FUNNEL_TIMER_BATCH`,
   constante), do mais antigo para o mais novo. O excedente anda nos tiques seguintes.
8. **Idempotente:** cada transição roda na própria transação, com `FOR UPDATE` e a conferência de
   que o estágio e a linha de entrada ainda são os que foram lidos. Dois tiques seguidos fazem uma
   transição só; um cartão que alguém moveu entre a leitura e a escrita não é tocado.
9. **Log:** tique com transição ou alerta → `info` `funnel_timer.completed` (por laboratório,
   com as contagens); tique vazio → `debug` `funnel_timer.tick_empty`.
**Motivo:** o card pede que os cartões parados andem sozinhos pelos prazos que o laboratório
definiu. Contar pelo histórico reaproveita o que toda transição já grava; guardar um "relógio"
separado exigiria zerá-lo em cada caminho de transição (e o próximo caminho novo esqueceria).
**Impacto:** `shared/types/funnel-timer.types.ts` (novo), `funnel-timer.service.ts` (novo),
`main.ts`, `config/env.ts`, `.env.example`, `docker-compose.prod.yml`; SERVICES §27, DEPLOYMENT,
ENVIRONMENTS, SCHEMA (exceções de RLS), BUSINESS_RULES §3, WORKFLOWS §4.

### D-206: Fato vence tempo; o motor respeita a matriz vigente e nunca toca terminal
**Decisão:**
1. **Fato vence tempo.** O motor não move cartão com pagamento (`lis_paid_on` preenchido), em
   nenhuma regra: ele é da régua de fatos (pagamento → ganho, CRMLAB-60/58). Também não move para
   `follow_up`/`perdido` o cartão de `orcamento_enviado` ou `follow_up` que já tem requisição
   (`lis_requisition_number`): o paciente foi ao laboratório, e perseguir ou perder esse cartão
   seria errado. Em `negociacao` a regra é literalmente "sem pagamento", então requisição sem
   pagamento **anda** para `follow_up` no prazo Y. Isso vale com a régua de fatos ligada ou
   desligada: o fato impede o tempo mesmo quando ninguém o transforma em transição.
2. **Ordem com a régua de fatos:** as duas nunca brigam pelo mesmo cartão, porque (a) a régua de
   fatos roda na ingestão/conciliação e o motor no seu tique, cada um na própria transação com
   `FOR UPDATE`; (b) o motor confere de novo, sob a trava, o estágio, a linha de entrada e os
   campos `lis_*`. Se a régua de fatos mudou o cartão antes, o motor não encontra mais a condição
   e não faz nada; se o motor moveu antes, a régua de fatos age sobre o estágio novo (que é aberto)
   normalmente. Ordem declarada: **fatos primeiro, tempo depois**.
3. **Matriz vigente:** o passo do motor tem que estar em
   `buildAllowedTransitions(rules.manualMoves)[de]`. Se a matriz configurada não tiver o passo, a
   regra não roda naquele tique (`debug` `funnel_timer.step_not_allowed`). Com as duas matrizes de
   hoje (`ALLOWED_TRANSITIONS` e `SEQUENTIAL_TRANSITIONS`) os três passos existem; a conferência
   protege uma matriz futura. As demais travas manuais (dono do card, motivo obrigatório) não se
   aplicam: quem move é o sistema (D-192 item 6), e o motivo do `perdido` é sempre `silencio`.
4. **Terminais nunca se movem** (`ganho`, `perdido`), com ou sem "Reabrir" ligado.
5. **Aprovação pendente** não é obstáculo: nenhum dos três passos leva a `orcamento_enviado`.
**Motivo:** o card pede "fato vence tempo" e que o motor não brigue com a régua de requisição e
pagamento feita em paralelo. A condição re-conferida sob trava é o que torna a ordem irrelevante
para a consistência.
**Impacto:** `funnel-timer.service.ts`; BUSINESS_RULES §3, WORKFLOWS §4.

### D-207: Alerta de "Novo orçamento" parado — uma vez por entrada, por WS, e selo calculado no front
**Decisão:** com `staleNewBudgetAlert` ligado, cartão em `novo_contato` há N horas ou mais (horas
**corridas**, qualquer `dayCounting`) e sem pagamento gera **um** alerta, **sem mover** o cartão.
1. **Uma vez por entrada na coluna:** a linha de entrada do histórico ganha `stale_alerted_at`
   (migração 030). O motor só alerta linha com `stale_alerted_at` nulo e grava a marca na mesma
   transação. Sair e voltar para "Novo orçamento" cria outra linha, e o alerta pode sair de novo.
   Mudar N depois de alertado não repete o alerta daquela entrada.
2. **Para quem:** o responsável (`created_by`, se ativo); sem responsável (cartão do Bitlab na fila
   comum, D-195) ou com responsável inativo, todos os **gestores e admins ativos** do laboratório.
3. **Como chega:** WS `proposal.stale_alert` (`{ proposalId, hours }`) por `emitToUser`, depois do
   commit. O front mostra um toast de atenção e invalida `['proposals']`. Não existe central de
   notificações persistente no produto (o chat interno é por canal, não por pessoa), então quem
   estava desconectado não recebe o toast.
4. **Selo persistente:** por isso o cartão em "Novo orçamento" mostra **"Parado há N h"** calculado
   no front com `isStaleNewBudget(status, stageEnteredAt, regra, agora)`, a mesma função do motor.
   `Proposal.stageEnteredAt` (novo, opcional) é a entrada no estágio atual, lida do histórico.
   O selo aparece para quem abrir o pipeline, conectado ou não na hora do alerta.
**Motivo:** o card pede o alerta sem repetir a cada tique e sem mexer no cartão. Marcar na linha
de entrada dá o "uma vez por entrada" sem tabela nova e sem precisar zerar nada nos outros caminhos
de transição. Horas corridas porque o alerta é sobre o paciente esperando agora (ver pergunta ao
Michel no relatório do card).
**Impacto:** migração `030_funnel_timer.sql`, `shared/types/websocket.types.ts`,
`proposal.types.ts` (`stageEnteredAt`), `proposal.repository.ts`, `funnel-timer.service.ts`;
frontend `api/ws.ts`, `ProposalCard`, `StageColumn`, `Proposals.tsx`; FRONTEND_BACKEND "Real-time",
API_CONTRACTS §3, PAGES §5.

### D-208: Transição do motor — `changedBy: null`, `automation` no histórico, audit `source: "rule"`
**Decisão:** `applyTimerTransition(tx, input)` (exportada de `funnel-timer.service.ts`) é a
transição de sistema do motor, no molde de `markWonFromLis` (D-119 item 4):
1. `UPDATE proposals` condicionado ao estágio de origem e aos fatos (D-206); `perdido` grava
   `reason_lost = 'silencio'` e `closed_at`.
2. Histórico com `changed_by = NULL` e `automation` preenchido (`{ rule, days, dayCounting }`,
   coluna `JSONB` nova da migração 030). É assim que "movido pela regra" se distingue de uma
   pessoa (`changed_by` preenchido) e do LIS/criação automática (`changed_by` nulo, `automation`
   nulo). A API expõe `history[].automation` (API_CONTRACTS §3).
3. Mensagem de sistema na conversa **só se houver conversa** (cartão do Bitlab sem conversa não
   grava, D-195): `"Proposta #ref movida para Follow-up pela regra: enviado há 3 dias."`.
4. Audit `update_proposal_status`, `userId: null`, `newValues: { status, source: "rule", rule,
   days, dayCounting }` (+ `reasonLost` no `perdido`), na mesma transação.
5. Depois do commit: WS `proposal.status_changed` e invalidação do cache de analytics do tenant.
6. O modal da proposta mostra no histórico **"movido pela regra: Enviado há 3 dias"**
   (`describeStageAutomation` em `shared/`).
**Motivo:** o CRMLAB-58/60 vai generalizar `markWonFromLis` numa transição de sistema. Deixar a do
motor separada, exportada e com o mesmo contrato (transação de quem chama; WS e cache depois do
commit) facilita a unificação na integração.
**Impacto:** migração 030, `proposal.repository.ts` (`insertHistory` aceita `automation` e
`changedAt`; `mapHistory`), `shared/types/proposal.types.ts`; SCHEMA §10, API_CONTRACTS §3,
SERVICES §27; frontend `StageHistory.tsx`.

### D-209: Prazo mudado vale no próximo tique, inclusive para trás; sem marco de ativação
**Decisão:** o motor recalcula o prazo de cada cartão **a cada tique**, com a regra vigente, a
partir da entrada no estágio. Consequências, todas declaradas:
1. **Encurtar o prazo** (ex.: 7 → 3 dias): cartão que já está há 3 dias ou mais anda **no próximo
   tique**. Não há reprocessamento além disso: nada que já foi movido volta, nenhum alerta antigo
   é repetido.
2. **Alongar o prazo:** cartão ainda não movido espera o prazo novo.
3. **Desligar** a regra: para de mover a partir do próximo tique. **Ligar** (inclusive a primeira
   vez, no deploy do card): todo cartão já vencido anda no próximo tique, respeitando o lote de 200
   por regra e laboratório (D-205 item 7).
4. **Trocar corridos ↔ úteis:** idem, recalculado no próximo tique.
5. Não existe "marco de ativação" (como `bitlab_proposals_since`, D-196): o prazo é sobre a
   **idade no estágio**, e é o que o laboratório pediu. Com os padrões (D-191), o primeiro tique
   em produção leva para `follow_up` os cartões em "Orçamento enviado" há 3 dias ou mais e os em
   "Negociação" sem pagamento há 7 dias ou mais; "Follow-up → Perdido" nasce desligada, então
   ninguém é perdido sem o gestor ligar.
**Motivo:** é a regra mais simples de explicar ("o cartão anda quando passa do prazo que está na
tela") e é a que o card descreve. Um marco de ativação esconderia do laboratório cartões que ele
considera parados.
**Impacto:** `funnel-timer.service.ts`; SERVICES §27; relatório do card (pergunta ao Michel sobre o
primeiro tique em produção).

## 2026-09-28 — Transição de sistema única (CRMLAB-60, item 3)

### D-210: O motor de tempo usa a mesma transição de sistema do LIS
**Decisão:** `applyTimerTransition` (D-208) deixa de ter `UPDATE`/histórico/audit próprios e passa
a ser uma chamada a `applySystemTransition` (D-204 item 5), que ganha as opções que o motor usava:
1. `from`: só transita se o estágio atual (lido sob `FOR UPDATE`) for esse;
2. `guard(locked)`: conferência extra sob o lock, com `status`, `conversationId`, `lisPaidOn` e
   `lisRequisitionNumber` da linha travada — o motor confere ali os fatos (D-206) e a linha de
   entrada no estágio; `false` = nada feito;
3. `reasonLost` (gravado só quando `to` é `perdido`, e repetido em `newValues.reasonLost`),
   `automation` (histórico, D-208 item 2), `at` (instante do histórico e do `closed_at`; ausente =
   `NOW()` do banco) e `auditExtra` (campos a mais em `newValues`, ex. `rule`/`days`/`dayCounting`).
4. `SystemTransitionSource` ganha `rule`. `applyTimerTransition` devolve `SystemTransition | null`
   (antes `boolean`) e o motor anuncia pelo mesmo `announceSystemTransitions` do LIS (WS
   `proposal.status_changed` + invalidação do cache de analytics, depois do commit).
5. O `UPDATE` passa a ser condicionado ao estágio lido sob o lock (`status = from`) em vez de
   "não terminal": sob `FOR UPDATE` dá no mesmo, e é a forma que o motor já usava.
Nenhum comportamento muda: mesmo histórico, mesma mensagem, mesmo audit, mesmos eventos.
**Motivo:** o comentário do CRMLAB-60 pedia a unificação; duas cópias da mesma gravação
(histórico + mensagem + audit + WS/cache) divergiriam na próxima mudança de regra.
**Impacto:** `proposal.service.ts` (`applySystemTransition`, `LockedProposal`,
`recordTransitionInTx` repassa `automation`/`changedAt`), `funnel-timer.service.ts`; SERVICES §4
e §27.

### D-220: Mensagem apagada ou editada pelo remetente é escondida, nunca apagada (CRMLAB-66)
**Decisão (Michel, 28/09/2026):** quando o paciente (ou o celular do laboratório) apaga "para
todos" ou edita uma mensagem no WhatsApp, o CRM **não apaga nada**:
1. **Apagada:** a linha de `messages` e o arquivo de `message_media` continuam como estavam.
   Grava `deleted_at` e `deleted_by` (`patient` | `agent` — o lado de quem mandou a original; no
   WhatsApp só o autor apaga para todos). Nenhum `DELETE` físico.
2. **A API não devolve o conteúdo escondido** para a tela: com `deletedAt` preenchido, `content`
   vem `''`, `attachmentUrl` `null`, `quoted` `null` e `reactions` `[]`. A prévia da lista de
   conversas e a timeline do paciente também mostram `''` para a mensagem apagada. A tela desenha
   "🚫 Mensagem apagada".
3. **Editada:** o texto novo substitui `messages.content` e `edited_at` é gravado; a versão
   ANTERIOR vai para `message_edits` (uma linha por edição, nunca sobrescrita). A tela mostra o
   texto novo + "Editada".
4. **Os dois geram audit log** (`message_deleted_by_sender`, `message_edited_by_sender`,
   `entityType: 'message'`, `userId: null`). O registro **não carrega o texto**: só `externalId`,
   quem, quando e o id da versão guardada. Motivo: a anonimização LGPD (D-063/D-075) reescreve os
   valores do audit log do paciente, mas não o texto das mensagens (limitação declarada); copiar o
   texto para o audit criaria uma terceira cópia fora do alcance dela.
5. **Quem vê o original:** só quem faz auditoria, por consulta ao banco (`messages.content` da
   apagada, `message_edits.previous_content`). Tela de auditoria: fora de escopo. O export LGPD
   (`GET /patients/:id/export`, admin) continua trazendo o conteúdo — é dado do titular e a rota é
   de admin.
6. Mensagem apagada não pode ser citada nem receber reação pelo CRM (`NOT_FOUND`, igual a
   inexistente). Edição de mensagem já apagada é ignorada.
**Motivo:** auditoria. Em laboratório, o que o paciente disse (pedido, reclamação, resultado
enviado) pode precisar ser consultado depois; apagar do banco porque ele apagou no celular
destruiria a prova.
**Impacto:** migração 040; `message.repository.ts` (`toMessage`, `markDeletedByExternalId`,
`applyEdit`); prévia em `conversation.repository.ts` e timeline em `patient.repository.ts`;
webhook Evolution; API_CONTRACTS §2/§2b, SCHEMA §4/§33/§34; MessageBubble.

### D-221: Citação guarda o id externo e o id interno, e resolve na leitura (CRMLAB-66)
**Decisão:**
1. `messages.quoted_external_id` guarda o `stanzaId` que veio do WhatsApp (ou o id externo da
   original, no envio do CRM); `messages.quoted_message_id` guarda a original quando ela já está no
   CRM. A leitura resolve pela id interna e, sem ela, pelo `(tenant, external_message_id)` —
   original que chegou depois da resposta (fora de ordem) aparece sem backfill.
2. Citação só vale **dentro da mesma conversa**. `quotedMessageId` de outra conversa, de outro
   tenant ou de mensagem apagada → `NOT_FOUND` (nunca `FORBIDDEN`, regra 8).
3. `Message.quoted` é um RESUMO (`id`, `senderType`, `senderName`, `preview` de até 160
   caracteres, `messageType`, `deleted`), não a mensagem inteira. Original ausente do CRM (anterior
   à conversa): `id: null`, `preview: ''` — a tela diz "Mensagem original indisponível".
4. Envio: Evolution recebe `quoted: { key: { id, remoteJid, fromMe }, message: { conversation } }`
   em `sendText`/`sendMedia` (o `message` evita depender do cache do gateway); a Cloud API da Meta
   recebe `context.message_id`. Original sem id externo (canal `direct`, envio que falhou): a
   mensagem sai sem citação para o WhatsApp e continua citada no CRM.
5. A leitura do `stanzaId` aceita `data.contextInfo` (o Evolution v2 sobe o `contextInfo` para o
   topo do `data`) e `message.<tipo>.contextInfo` (forma crua do Baileys).
**Motivo:** o `stanzaId` é a única ligação que o WhatsApp manda; guardar só a id interna perderia
a citação de mensagem que ainda não chegou.
**Impacto:** migração 040; `message.repository.ts`, `message.service.ts`, drivers do
`whatsapp.service.ts`, `evolution-client.ts`; API_CONTRACTS §2; MessageBubble, Composer.

### D-222: Reação é uma por LADO (paciente / laboratório), não uma por usuário (CRMLAB-66)
**Decisão:**
1. `message_reactions` tem no máximo **uma linha por `(mensagem, reactor_type)`**, com
   `reactor_type` ∈ `patient` | `agent`. `user_id` diz qual atendente reagiu pelo CRM (informativo;
   `NULL` quando veio do celular do laboratório).
2. Reação nova do mesmo lado **substitui** a anterior; emoji vazio **remove** (a linha sai — reação
   não é conteúdo de mensagem, D-220 não se aplica).
3. Pelo CRM a reação sai para o WhatsApp **antes** de gravar (fila com 3 tentativas); falhou →
   `MESSAGE_SEND_FAILED` e nada gravado. Mensagem sem id externo (canal `direct`) grava só no CRM.
4. O eco `fromMe` da reação feita pelo CRM volta pelo webhook: mesmo emoji preserva o `user_id`
   gravado; emoji diferente (reagiu pelo celular) grava com `user_id` nulo.
5. Barra rápida da tela: 👍 ❤️ 💚 😂 😮 😢 🙏 (`QUICK_REACTIONS` em `shared/`; o 💚 entrou no
   CRMLAB-118, logo depois do ❤️). A API aceita qualquer emoji de até 32 bytes — a lista é só a
   barra da tela, nada no backend a valida.
**Motivo:** para o paciente, o laboratório é UM número. Duas atendentes reagindo com emojis
diferentes apareceriam no celular dele como uma só (a última). Guardar duas linhas faria o CRM
mostrar algo que o paciente não vê.
**Impacto:** migração 040; `message.repository.ts`, `message.service.ts`, rota
`PUT|DELETE /conversations/:id/messages/:messageId/reaction`; API_CONTRACTS §2; MessageBubble.

### D-223: Eventos do webhook do Evolution numa constante única, reaplicados sozinhos (CRMLAB-66)
**Decisão:**
1. `EVOLUTION_WEBHOOK_EVENTS` (`lib/evolution-client.ts`) é a **única** lista de eventos
   assinados: `MESSAGES_UPSERT`, `MESSAGES_EDITED`, `MESSAGES_DELETE`, `CONNECTION_UPDATE`,
   `QRCODE_UPDATED`. Criar instância e `/webhook/set` usam a mesma constante. Card que precisar
   de evento novo (ex.: CRMLAB-67 com `MESSAGES_UPDATE`/`PRESENCE_UPDATE`) só acrescenta aqui.
2. **Instância já criada se corrige sozinha, sem script e sem ninguém entrar na VPS:**
   - **ao subir o backend** (`main.ts` → `syncEvolutionWebhooks`): para cada laboratório com canal
     WhatsApp em `connection_mode = 'qr'`, reenvia `/webhook/set` com a lista vigente.
     Best-effort: instância ausente no gateway é ignorada, erro vira log `warn` e não derruba o
     boot. Todo deploy recria o container, então todo deploy reaplica;
   - **ao conectar** (`connectWhatsAppQr`): `createInstance` já reaplica o webhook quando a
     instância existe (`already in use`).
3. Lida fora do contexto de tenant: só `tenant_id` de `tenant_channels` (mesma exceção de D-205
   item 6); o resto roda por laboratório.
4. WebSocket: `conversation.message_updated { conversationId, messageId }` avisa reação, edição e
   apagamento. Evento separado de `conversation.new_message` de propósito — quem conta mensagem
   nova (aviso, som, badge) não pode disparar por uma reação.
**Motivo:** a lista estava escrita dentro de `webhookBody` e a instância criada antes do deploy
nunca receberia os eventos novos. Reaplicar no boot é idempotente e barato (1 POST por
laboratório conectado).
**Impacto:** `evolution-client.ts`, `channel-settings.service.ts`, `main.ts`; webhook Evolution;
`shared/types/websocket.types.ts`; FRONTEND_BACKEND "Real-time"; API_CONTRACTS §2b; SERVICES §16.

## 2026-09-28 — Aviso de mensagem nova (CRMLAB-72)

### D-240: A notificação do navegador NUNCA mostra o conteúdo da mensagem (CRMLAB-72)
**Decisão:** a `Notification` de mensagem nova leva **só** o nome do paciente no título
(`patientName`; sem nome, o telefone que a fila já mostra) e, no `body`, **"Nova mensagem"** ou
**"N novas mensagens"**. Nunca o texto, nunca a legenda, nunca a mídia (`icon`/`image` não
recebem anexo). **Não existe opção para ligar a prévia**, nem por usuário, nem por laboratório.
O `body` é montado por uma função pura (`alertBody(count)`) que só recebe um número, e um teste
automatizado garante que o `body` não contém `message.content` nem `lastMessagePreview`.
`tag = conversationId`: a notificação nova da mesma conversa substitui a anterior em vez de
empilhar. Clicar traz a aba para a frente (`window.focus()`) e abre a conversa
(`/attendance?conversationId=…`).
**Motivo:** decidido pelo Michel em 28/09/2026. Mensagem de laboratório é dado de saúde
(resultado, exame, sintoma). A notificação aparece na tela bloqueada, na central de
notificações do sistema e para quem passa perto do computador; a LGPD trata dado de saúde como
sensível. Saber *quem* escreveu basta para a atendente decidir voltar à aba.
**Impacto:** `frontend/src/hooks/useNewMessageAlerts.ts` e o spec; PAGES.md §2 ("Aviso de
mensagem nova"). Se um dia pedirem prévia, é decisão nova, não flag.

### D-241: Quem é avisado, onde o aviso vive e de onde sai o contador do título (CRMLAB-72)
**Decisão:**
1. **Quem é avisado = a fila da atendente:** conversa **atribuída a ela** ou **sem dona**
   (`assignedTo === userId || assignedTo === null`) — o mesmo recorte de visibilidade do
   `ConversationRepository.list` para atendente (`c.assigned_to = $me OR c.assigned_to IS NULL`)
   e o mesmo par dos chips "Minhas"/"Não atribuídas". Para **gestor e admin**, que enxergam todas
   as conversas, o aviso usa o **mesmo recorte da fila** (dele + sem dona), não a visibilidade
   total: conversa de outra atendente não toca para ninguém além dela (interpretação mais
   restritiva do card, "Conversa de outra atendente não toca"). A regra mora em uma função só
   (`isInMyQueue`) e é a mesma para aviso e contador.
2. **Só mensagem do paciente avisa.** O sinal é o `unreadCount` da conversa **subir** junto com o
   `lastMessageAt` — e o servidor só incrementa `unread_count` em `createFromPatient`
   (`message.service.ts`). Mensagem de agente (`fromMe`) e evento de sistema não sobem o
   contador, então não avisam, sem campo novo no payload WS (que continua só com ids). Conversa
   que aparece na lista pela primeira vez só avisa se o `lastMessageAt` dela for mais novo que o
   da lista anterior (conversa nova ou reaberta pelo paciente); conversa que chega por
   transferência, com mensagens antigas, não avisa. A primeira carga é linha de base: não avisa.
3. **Conversa aberta:** é a que o Atendimento publica (`useMessageAlertsStore.openConversationId`).
   Abrir a conversa zera o `unreadCount` no servidor (`GET /conversations/:id`), então para ela o
   sinal é o **detalhe**: mensagem `senderType: 'patient'` mais nova que a última vista. Com a aba
   em foco, a conversa aberta não gera nada (nem som).
4. **Foco:** "aba em foco" = `document.visibilityState === 'visible' && document.hasFocus()`.
   Notificação só **sem foco**. Som sem foco, ou com foco quando a mensagem é de **outra** conversa.
5. **Onde vive:** o hook é montado no `AppShell` (todas as telas do laboratório, não só
   `/attendance`), como o WhatsApp Web, que avisa em qualquer lugar enquanto a aba está aberta. O
   Console da Plataforma (`PlatformShell`) não monta. O pedido de permissão **não** sai no
   carregamento: um aviso discreto "Ativar notificações" no topo da fila do Atendimento pede com um
   clique, e some com a permissão concedida, negada, ou com a notificação desligada na preferência.
6. **Contador do título "(N) <título>":** N = conversas da fila (regra do item 1) com
   `unreadCount > 0`, derivado da query `GET /conversations?status=active&scope=all&
   sortBy=unreadCount&order=desc&limit=100` (a chave vem de `queryKeys.conversations`, então o
   mesmo evento WS `conversation.new_message` que invalida a fila invalida esta, e ler uma conversa
   também). É **uma** query a mais por aba, a mesma do aviso: a fila do Atendimento é paginada e
   filtrada por chip (e não existe fora de `/attendance`), então não serve de fonte para um número
   que vale em qualquer tela. Ordenar por não lidas faz os 100 primeiros conterem todas as não lidas
   em qualquer operação realista; acima de 100 conversas não lidas o número satura em 100.
   Zerado, o título volta ao original.
7. **Som:** tom sintético curto gerado por WebAudio (`OscillatorNode`, ~180 ms), sem arquivo de
   terceiros e sem download. Não depende de `media-src` (a CSP em `nginx/security-headers.conf`
   já tem `media-src 'self' blob:` e segue sem mudança).
8. **Preferências** (som, notificação) por navegador, em `localStorage`
   (`crm-lab.alerts.sound`, `crm-lab.alerts.notifications`, padrão ligado), com `try/catch`:
   armazenamento bloqueado só faz a preferência não persistir. Ficam no menu do usuário (rodapé
   da Sidebar).
9. **Permissão negada ou API ausente:** nada quebra; título e som seguem funcionando.
**Motivo:** o card pede que o aviso siga a regra da fila e que agente/`fromMe` não avise; o
`unreadCount` já é exatamente "mensagem de paciente ainda não lida", então reaproveitá-lo evita
um segundo critério no cliente e mudança no contrato WS (que CRMLAB-66 e CRMLAB-71 estão
mexendo em paralelo).
**Limitações declaradas:** (a) várias abas abertas tocam o som em cada uma (a notificação se
sobrepõe pela `tag`); (b) conversa aberta com a aba escondida é marcada lida no servidor pelo
refetch do detalhe, comportamento anterior a este card.
**Impacto:** `frontend/src/hooks/useNewMessageAlerts.ts`, `stores/message-alerts.store.ts`,
`lib/notification-sound.ts`, `pages/Attendance/EnableNotificationsBanner.tsx`,
`pages/Attendance/index.tsx` (publica a conversa aberta, reabre por `?conversationId=` a cada
navegação, banner), `components/layout/{AppShell,InboxLayout,Sidebar}.tsx`; PAGES.md §2,
COMPONENTS.md (`layout/`).

## 2026-09-28 — Leitura da conversa estilo WhatsApp Web (CRMLAB-71)

### D-237: Histórico da conversa paginado por cursor (`before=<messageId>`), com a ordem `(created_at, id)`
**Decisão:** `GET /conversations/:id` aceita `?before=<messageId>`: devolve as `messageLimit`
mensagens **imediatamente anteriores** à mensagem indicada, na ordem `(created_at, id)` — a mesma
do `ORDER BY` de sempre, com o `id` desempatando mensagens do mesmo instante. A resposta ganha
`cursors: { before, after }`:
1. `cursors.before` é o id da mensagem mais antiga da página **quando ainda existe histórico
   anterior**; `null` quando a página chegou ao começo da conversa. É o valor que o cliente manda
   no próximo `before` — fim do histórico é `null`, e o cliente para de pedir.
2. `cursors.after` fica **sempre `null` neste card**. Existe no shape para o CRMLAB-68
   ("carregar ao redor de uma mensagem", `around=<messageId>`), que vai abrir uma janela no meio
   da conversa e precisar do cursor para as mensagens mais novas. `around` e `after` **não** são
   aceitos como parâmetro hoje.
3. `before` e `page` são excludentes: os dois juntos → `VALIDATION_ERROR`. `before` que não é
   mensagem **desta** conversa (outra conversa, outro tenant, id inexistente) → `NOT_FOUND`
   (`resource: "message"`), nunca uma lista vazia que a tela confundiria com "fim do histórico".
4. `page`/`messageLimit` continuam funcionando como antes (compatibilidade: e2e e qualquer
   cliente antigo). Sem `before` e sem `page`, a resposta é a página mais recente — e já traz
   `cursors.before`, então a primeira página é o ponto de partida do cursor.
5. `pagination` continua com os quatro campos (D-070): `total`/`totalPages` são da conversa
   inteira; com `before`, `page` volta `1` — é campo da navegação por página, que o cursor não usa.
6. Sem migração nova: o índice `idx_messages_conversation_created (conversation_id, created_at
   DESC)` da 001 já serve o `WHERE conversation_id = $1 AND (created_at, id) < (...)`. O número 046
   reservado para o card fica sem uso.
**Motivo:** o botão antigo aumentava o `LIMIT` de 50 em 50 e rebuscava a conversa inteira a cada
clique — e passava de 100, o máximo do contrato, na terceira página (400). O cursor vai no fio
como **id da mensagem**, não como o par `createdAt,id` em texto: `created_at` é `TIMESTAMP` com
microssegundos e o `createdAt` do fio é ISO com milissegundos, então um cursor montado pelo cliente
a partir do `createdAt` pularia mensagens gravadas no mesmo milissegundo. Com o id, o par exato é
lido no banco (`SELECT created_at, id FROM messages WHERE id = $2 AND conversation_id = $1`), e o
formato é o mesmo que o `around=<messageId>` do CRMLAB-68 vai usar.
**Impacto:** backend (`conversation.routes.ts`, `message.service.ts`, `message.repository.ts`),
`shared/types/conversation.types.ts` (`GetConversationQuery`, `MessageCursors`,
`GetConversationResponse.cursors`), API_CONTRACTS §2, SERVICES §3.

### D-238: Tela de Atendimento carrega o histórico com `useInfiniteQuery` e rolagem, sem botão
**Decisão:**
1. O detalhe da conversa vira uma `useInfiniteQuery` com a chave
   `[...queryKeys.conversation(id), 'messages']` (continua sob o prefixo que o WS
   `conversation.new_message` invalida). `pageParam` é o `before` (D-237); a primeira página não
   manda cursor; `getNextPageParam` devolve `cursors.before` — "próxima página" é **mais antiga**.
   A tela junta as páginas de trás para frente, cada uma já em ordem crescente.
2. `useMarkAsRead` chama `fetchInfiniteQuery` com as **mesmas** opções: abrir a conversa continua
   sendo um GET só.
3. Invalidação (mensagem nova pelo WS, envio, transferência) refaz **todas** as páginas carregadas,
   em sequência, e o TanStack v5 recalcula cada cursor a partir da página que acabou de voltar —
   não fica buraco entre páginas. Efeito colateral aceito: com várias páginas abertas, cada
   mensagem nova custa uma requisição por página, e a mensagem mais antiga carregada pode sair do
   topo (a janela anda junto com a conversa). A rolagem se ancora numa mensagem visível
   (`data-anchor-id` na linha), então nem o carregamento de cima nem essa saída fazem a tela pular.
4. O botão "Carregar mensagens anteriores" sai. Chegou a menos de 200px do topo e existe
   `cursors.before`, a tela pede a página anterior — **uma de cada vez** (nada sai enquanto a query
   está buscando) e **nenhuma** quando o cursor é `null` (começo da conversa). Enquanto carrega,
   um "Carregando mensagens anteriores…" pequeno sobre o topo da lista — **fora** da área
   rolável, senão o próprio indicador empurraria as mensagens.
5. A âncora nativa do navegador (`overflow-anchor`) fica desligada na lista: a tela faz a
   compensação sozinha, e as duas juntas somariam o deslocamento duas vezes.
**Motivo:** é o comportamento do WhatsApp Web que o card pede, e o cursor evita rebuscar o que já
está na tela. Refazer todas as páginas é o que o TanStack já faz; buscar só o que chegou depois
exigiria o `after` (D-237 item 2), que é escopo do CRMLAB-68.
**Impacto:** `pages/Attendance/{queries.ts,index.tsx,ConversationPanel.tsx,useConversationScroll.ts}`;
PAGES.md §2 e a tabela de chaves do Atendimento.

### D-239: Leitura da conversa — separador de data, faixa de não lidas e botão ↓
**Decisão:**
1. **Separador de data** (`DateSeparator`) entre mensagens de dias diferentes, **no fuso do
   navegador** (o fio é ISO UTC): "Hoje", "Ontem", o dia da semana por extenso ("Segunda-feira")
   de 2 a 6 dias atrás, e `dd/mm/aaaa` a partir de 7 dias (7 dias atrás é o mesmo dia da semana
   de hoje, então o nome seria ambíguo) e para qualquer data futura. A conta é por **dia de
   calendário** local, não por 24h: 23h59 e 00h01 são dias diferentes. A pílula fixa no topo
   durante a rolagem (opcional no card) **não** entrou.
2. **Faixa "N mensagens não lidas"** ("1 mensagem não lida" no singular). N é o `unreadCount` da
   **lista** no momento do clique — o `GET` do detalhe zera o contador (D-035) antes de a tela ler.
   A faixa vai antes da N-ésima mensagem **do paciente** contando do fim (só mensagem de paciente
   soma no contador, D-035/§5), fica presa àquela mensagem (mensagem nova não a desloca) e a
   conversa abre rolada nela, não no fim. Se N passa das mensagens de paciente carregadas, a faixa
   vai antes da primeira mensagem carregada, com o N verdadeiro. Some ao trocar ou fechar a
   conversa e quando a atendente envia (texto, anexo ou áudio). Abrir por link direto
   (`?conversationId=`) antes de a lista carregar não mostra faixa: não há contador para ler.
3. **Botão ↓** aparece quando a lista está a mais de 80px do fim. Clique: rolagem suave até a
   última mensagem e o contador zera. Mensagem nova com a atendente longe do fim **não** move a
   tela e soma no contador (`Badge`, a mesma pílula de não lidas da fila), que zera ao chegar no
   fim por qualquer caminho. Perto do fim, mensagem nova continua descendo sozinha. Quem envia
   vai para o fim na hora, esteja onde estiver — como no WhatsApp Web.
**Motivo:** são as regras do card; os limites (80px do fim, 200px do topo) são de interface e
ficam como constantes no hook.
**Impacto:** `components/conversation/DateSeparator.tsx`, `pages/Attendance/*`; COMPONENTS.md
(`DateSeparator`), PAGES.md §2.

### D-211: Reingajamento da conversa roda no motor de tempo, com uma linha por disparo
**Decisão:** quando a atendente fala por último e o paciente para de responder, o sistema manda
sozinho uma mensagem (CRMLAB-62). Regras em `FunnelRules.reengagement` (página de Regras, §6c):
`first` e `second`, cada um com `enabled`, `hours` (1..720) e `message` (1..1000, texto fixo).
1. **Onde roda:** dentro do tique do `FunnelTimerService` (D-205), no fim de cada laboratório,
   pelo `ReengagementService` (SERVICES §28). O tique passa a incluir laboratórios com o 1º ligado,
   mesmo sem proposta aberta. Falha do reingajamento não desfaz o que o funil fez.
2. **Silêncio e âncora:** a âncora é a última mensagem de pessoa do laboratório na conversa
   (`sender_type = 'agent'` e `automation` nulo: CRM **ou celular**, D-173). Há silêncio quando
   não existe mensagem do paciente depois dela e a conversa está `active`. A mensagem automática
   **nunca vira âncora**: não há loop. Resposta do paciente seguida de nova mensagem da atendente
   abre um silêncio novo.
3. **Uma linha por disparo** em `conversation_reengagements` (migração 031), com
   `UNIQUE (anchor_message_id, step)`: `sent` | `discarded` (+ motivo) | `failed`. A linha `sent`
   é gravada **antes** do envio, sob `FOR UPDATE` na conversa e com a reconferência do silêncio;
   tique concorrente cai no `ON CONFLICT DO NOTHING`. Se o processo cair entre a linha e o envio,
   o paciente fica sem a mensagem, nunca com duas. Falha do canal: mensagem `failed`, decisão
   `failed`, **sem nova tentativa**.
4. **O 2º** conta a partir do envio do 1º (`decided_at` da linha `sent`) e só existe depois de um
   1º **enviado**; o 1º descartado ou com falha encerra o silêncio. Não há terceiro. O `PATCH`
   recusa ligar o 2º com o 1º desligado; a tela desliga o 2º junto com o 1º.
5. **Na conversa:** `MessageService.createAutomated` grava `agent` sem autor com
   `messages.automation = 'reengagement'`, emite `conversation.new_message` e envia pelo mesmo
   caminho do Composer. A API devolve `senderName: "Mensagem automática"`. A mensagem entra no
   "envio em voo" do eco (D-173) e nunca é apagada como cópia do celular.
6. **Padrões:** os dois desligados (quem já usa não passa a mandar nada), 1º em 1 h, 2º em 24 h,
   textos profissionais editáveis.
**Motivo:** o Michel pediu que o motor de tempo fosse reaproveitado e que o reingajamento
dispare uma vez por silêncio. Gravar a decisão (e não só a mensagem) é o que permite o descarte
de feriado ser definitivo e o 2º contar do envio real do 1º.
**Impacto:** migração 031; `shared/types/funnel-rules.types.ts`, `reengagement.types.ts` (novo);
`reengagement.service.ts`, `reengagement.repository.ts` (novos), `funnel-timer.service.ts`,
`message.service.ts`, `message.repository.ts`, `funnel-rules.service.ts`, `main.ts`; SCHEMA §4/§33,
API_CONTRACTS §2/§6c, SERVICES §27/§28, BUSINESS_RULES §3, PAGES §21.

### D-212: Quando o reingajamento sai — horário de funcionamento, feriado e atraso máximo
**Decisão:** a hora de sair é calculada a cada tique, com a regra vigente (como D-209):
1. **Horário:** o de `tenant_settings.business_hours` (tela de Canais, o mesmo da resposta de
   fora do horário). Ele é **do laboratório**, não de cada canal. Sem nenhum dia com faixa =
   **sempre aberto** (decisão do Michel, 28/09/2026).
2. **Prazo vencido fora do horário** → sai na **próxima abertura** (`nextOpening`, só dia da
   semana e faixa, no fuso IANA do horário). As horas contam em tempo corrido; o horário decide
   só **quando** sai.
3. **Feriado não mantém** (Michel, 28/09/2026): se a data local da hora de sair é feriado
   (nacional ou do laboratório, D-213), o disparo é **descartado** (`holiday`), sem empurrar para
   depois. Vale também para o canal sempre aberto.
4. **Atraso máximo de 2 h** (`REENGAGEMENT_STALE_GRACE_MS`): se o tique que enviaria roda mais de
   2 h depois da hora de sair, descarta (`stale`). Cobre sistema fora do ar, regra recém-ligada e
   canal que voltou da API oficial para QR — em vez de mandar "ainda está aí?" horas ou dias
   depois.
5. **Janela de busca:** o motor só olha silêncios com âncora posterior a
   `agora − (horas do 1º + do 2º) − 8 dias` (`REENGAGEMENT_LOOKBACK_DAYS`). Ligar a regra não
   dispara para conversas paradas há semanas: as da janela viram `stale` uma vez, as de fora
   são ignoradas.
6. Na hora de enviar, reconfere: conversa ainda ativa, mesma âncora, paciente sem responder.
**Motivo:** o card pede "respeitar o horário" e "feriado não mantém". O atraso máximo e a janela
evitam o disparo em massa ao ligar a regra e a mensagem fora de contexto depois de uma queda.
**Impacto:** `shared/types/reengagement.types.ts` (`nextOpening`, `planReengagement`),
`channel-settings.service.ts` (`readBusinessHours`), `reengagement.service.ts`; SERVICES §28.

### D-213: Feriados — nacionais calculados no código, os do laboratório cadastrados nas Regras
**Decisão:** (opção "b" do Michel, 28/09/2026)
1. **Nacionais prontos**, calculados por ano em `shared/` (`nationalHolidays`), **não gravados**:
   fixos 1/1, 21/4, 1/5, 7/9, 12/10, 2/11, 15/11, 20/11, 25/12; móveis pela Páscoa (algoritmo
   gregoriano): **segunda e terça de Carnaval**, Sexta-feira Santa, Corpus Christi. Carnaval e
   Corpus Christi são ponto facultativo, mas entram como feriado (Michel, 28/09/2026).
2. **Do laboratório** em `tenant_holidays` (migração 031, `UNIQUE (tenant_id, holiday_date)`),
   com `GET/POST/DELETE /settings/holidays` (§6d): `GET` todo perfil; incluir e remover
   manager/admin, com audit. Data repetida → `CONFLICT`.
3. **Por ora o feriado só vale para o reingajamento.** O motor de tempo do funil continua sem
   descontar feriados nos dias úteis (D-205 item 3); usar a lista lá é outro card.
**Motivo:** o produto não tinha calendário de feriados (D-205). Nacionais no código dispensam
cadastro e manutenção; os municipais variam por cidade e ficam com o laboratório.
**Impacto:** migração 031; `shared/types/reengagement.types.ts`; `holiday.service.ts`,
`holiday.repository.ts`, `holiday.routes.ts` (novos), `http/modules.ts`; frontend
`api/holidays.ts`, `Settings/HolidaysSection.tsx`; SCHEMA §34, API_CONTRACTS §6d, SERVICES §29,
PAGES §21.

### D-214: Reingajamento só para WhatsApp conectado por QR Code
**Decisão:** o reingajamento só considera o laboratório cujo canal `whatsapp` está **ativo e em
`connection_mode = 'qr'`** (Evolution). Na API oficial da Meta (`cloud_api`) nenhuma conversa
entra na rotina, com a regra ligada ou não (Michel, 28/09/2026). A página de Regras avisa
"Inativo para este canal" quando o gestor/admin vê o WhatsApp em `cloud_api`.
**Motivo:** na API oficial, texto livre só sai até 24 h depois da última mensagem do paciente;
fora disso a Meta exige template aprovado (pago), que o CRM não tem. Em vez de meio suporte, a
regra fica fora. Template aprovado, se o laboratório migrar, é outro card.
**Impacto:** `reengagement.repository.ts` (`isQrWhatsAppActive`), `ReengagementSection.tsx`.

### D-215: Responder conversa da fila livre assume a conversa (CRMLAB-75)
**Decisão:** mensagem de atendente (texto, resposta rápida, anexo, recado de voz e o orçamento
enviado/reenviado pelo cartão) numa conversa **sem dona** atribui a conversa a **quem enviou**,
antes de gravar a mensagem. O claim é o mesmo do botão "Assumir" — `claimIfUnassigned`
(`UPDATE ... WHERE assigned_to IS NULL`), extraído para `services/conversation-claim.ts` e usado
por `ConversationService.assign` e por `MessageService` — com o mesmo audit `assign_conversation`
(sem mensagem de sistema, como o botão na fila livre). Quem perde a corrida recebe
`CONVERSATION_ALREADY_ASSIGNED` (409, `details: { assignedTo, assignedToName }`) e **nada é
gravado nem enviado** ao paciente; no anexo o claim roda antes de gravar a mídia. Conversa já da
própria pessoa: nada muda. Conversa de outra pessoa: **não** transfere (gestor/admin continuam
podendo escrever nela, como antes). `createAutomated` (reingajamento), `createSystemEvent` e
`createFromPhone` (eco do celular) nunca atribuem. **Substitui** a linha de D-175 "conversa da
fila livre é usada como está (enviar não assume)" do botão "Nova conversa": ele envia por
`createFromAgent` e agora também assume (confirmado pelo Michel em 29/09/2026). O frontend, no 409, avisa "Conversa já
assumida por Fulana" e devolve o texto ao Composer.
**Motivo:** a atendente respondia pela fila e esquecia de clicar em "Assumir": a conversa ficava
sem dona, sumia do "Minhas", outra atendente pegava no meio e os relatórios por atendente não a
contavam (Michel, CRMLAB-75). Nenhum evento WS novo: o `conversation.new_message` que o envio já
emite invalida as listas de todas as telas, e a conversa troca de chip sozinha.
**Impacto:** `conversation-claim.ts` (novo), `conversation.service.ts` (`assign` usa o helper),
`message.service.ts` (`claimForAgent`, chamado por `createFromAgent`/`createAttachmentFromAgent`),
`conversation.routes.ts` (anexo: claim antes de gravar a mídia), `Composer.tsx` (`onSend` pode
devolver Promise; rejeitou → texto volta), `Attendance/index.tsx` (409 no envio).

## 2026-09-29 — Tiques de entrega e presença do paciente (CRMLAB-67)

### D-225: Status da mensagem do atendimento — `pending`, ordem que nunca rebaixa e ack do Evolution (CRMLAB-67)
**Decisão:**
1. `MessageStatus` ganha **`pending`** (o relógio 🕓, "enviando"): `pending | sent | delivered |
   read | failed`. A mensagem do atendimento (`createFromAgent`, `createAttachmentFromAgent`,
   `createAutomated`) que vai sair pelo canal `whatsapp` nasce `pending`; o id externo devolvido
   pelo gateway (`confirmSent`) passa a `sent`; esgotado o retry, `failed`. Canal sem gateway
   (`direct`/`web`) continua nascendo `sent`. Sem migração: `messages.status` é `VARCHAR(50)` sem
   CHECK (migração 001) — a faixa 042 fica sem uso.
2. **Nunca rebaixa.** Ordem `pending < sent < delivered < read`. Callback de status (webhook
   Evolution **e** a rota Cloud API `/whatsapp/:tenant/status`) só grava se o novo status for
   **maior** que o atual; `failed` só entra a partir de `pending`/`sent` (mensagem entregue ou
   lida não "falha" depois). A regra mora no `UPDATE` (`setStatusByExternalId`), não no service,
   para valer nos dois caminhos e sob reentrega concorrente. Mudou → emite
   `message.status_updated`; não mudou → nada.
3. **Ack do Evolution v2** (`MESSAGES_UPDATE`, `data = { keyId, remoteJid, fromMe, status }`),
   texto ou número: `ERROR`/0 → `failed`; `PENDING`/1 → ignorado; `SERVER_ACK`/2 → `sent`;
   `DELIVERY_ACK`/3 → `delivered`; `READ`/4 e `PLAYED`/5 (áudio ouvido) → `read`. Ignorados:
   `fromMe: false` (ack de mensagem do paciente não mexe no status dela), `status@broadcast`,
   status desconhecido. O alvo é achado por `keyId` = `external_message_id`, então `@lid` não
   atrapalha.
4. **Paciente com a confirmação de leitura desligada:** o WhatsApp não manda `READ`, e a
   mensagem fica em ✓✓ cinza — o mesmo que o WhatsApp mostra. Nada a tratar.
5. `hasPendingOutbound` (D-173) procura `status IN ('pending', 'sent')` sem id externo: `pending`
   é o envio em voo de agora; `sent` sem id cobre linha gravada antes deste card.
6. WebSocket `message.status_updated { conversationId, messageId, status }`: o frontend invalida
   **só** `['conversation', id]` — a lista de conversas não muda por causa de um tique, e o aviso
   de mensagem nova (D-240/D-241) não escuta este evento.
**Motivo:** a mensagem nascia `sent` antes de o gateway responder e o WS saía antes do envio — a
tela mostraria ✓ para algo que ainda não saiu. O ack do Evolution não era assinado, e o callback
da Cloud API sobrescrevia às cegas (um `delivered` atrasado apagava o `read`).
**Impacto:** `shared/types/conversation.types.ts`, `websocket.types.ts`; `message.service.ts`,
`message.repository.ts`, `webhook.routes.ts`, `evolution-client.ts`; `ws.ts`; API_CONTRACTS §2 e
§2b; FRONTEND_BACKEND "Real-time"; SERVICES §3/§16.

### D-226: Presença do paciente é efêmera — webhook → WS, nada no banco (CRMLAB-67)
**Decisão:**
1. `PRESENCE_UPDATE` entra em `EVOLUTION_WEBHOOK_EVENTS` (junto com `MESSAGES_UPDATE`) e é
   reaplicado sozinho em instância antiga pelo `syncEvolutionWebhooks` do boot (D-223).
2. Payload do Baileys repassado pelo gateway: `data = { id: '<jid>', presences: { '<jid>':
   { lastKnownPresence, lastSeen? } } }`. Mapa: `composing` → `typing`, `recording` →
   `recording`, `available` e `paused` → `online`, `unavailable` → `offline`. `lastSeen`
   (segundos) vira `lastSeenAt` ISO UTC; ausente = `null` (o paciente esconde o "visto por
   último" — a tela não mostra nada).
3. Só `@s.whatsapp.net`: o telefone acha a conversa **sem criar** (`findByPhone`); grupo, `@lid` e
   número sem conversa são ignorados. Emite `conversation.presence { conversationId, presence,
   lastSeenAt }` na room do tenant (nunca em outra). **Nada é gravado.**
4. Exceção declarada à regra "evento é notificação, payload só com ids": não há o que refazer
   por fetch. O frontend guarda a presença num store em memória (`presence.store.ts`) com
   validade: `typing`/`recording` 10 s (o "digitando…" some sozinho se o `paused` se perder);
   `online` 5 min; `offline` até o próximo evento. Nada em `localStorage`.
5. **Assinatura:** o WhatsApp só manda presença de quem foi "assinado" (`presenceSubscribe`). O
   Evolution v2 não expõe essa rota; a única é `POST /chat/sendPresence/{instance}`
   (`{ number, presence, delay }`), que assina antes de mandar. Ao abrir a conversa, a tela chama
   `POST /conversations/:id/presence { presence: 'paused' }` — assina sem mostrar nada ao
   paciente.
6. Presença sai do fluxo de replay (`replayExempt`): o corpo de um `composing` repete idêntico e
   seria descartado como replay; é efêmera e idempotente. `MESSAGES_UPDATE` também é idempotente
   pela regra de não rebaixar, e fica no anti-replay normal. Os dois passam pela checagem de
   `instance` (`INSTANCE_CHECKED_EVENTS`).
7. "Digitando…" na lista de conversas (opcional no card): **fora** deste card.
**Motivo:** presença muda várias vezes por minuto e só vale no instante; gravar seria custo sem
leitor e dado pessoal a mais para LGPD.
**Impacto:** `evolution-client.ts` (`sendPresence`), `whatsapp.service.ts`, `webhook.routes.ts`,
`conversation.routes.ts`; `shared/types/websocket.types.ts`, `conversation.types.ts`; frontend
`stores/presence.store.ts`, `api/ws.ts`, `ConversationPanel`; API_CONTRACTS §2/§2b;
FRONTEND_BACKEND "Real-time"; PAGES §2.

### D-227: O paciente vê "digitando…" da atendente; "Tentar de novo" reenvia a mesma mensagem (CRMLAB-67)
**Decisão:**
1. **Sim, o paciente vê a atendente digitando** (decisão pedida no card): enquanto ela digita no
   Composer, a tela chama `POST /conversations/:id/presence { presence: 'composing' }` no máximo
   uma vez a cada 4 s; o backend manda `sendPresence composing` com `delay` de 4 s (o gateway
   manda `paused` sozinho no fim). Só canal `whatsapp` em `connection_mode = 'qr'`; na Cloud API
   (sem presença) e em `direct`/`web` a rota responde `204` sem fazer nada.
2. `POST /conversations/:id/presence` é **best-effort**: responde `204` na hora e chama o gateway
   em segundo plano, uma tentativa, sem fila; erro vira log `warn`. Conversa fora do recorte →
   `NOT_FOUND`, como toda rota de conversa.
3. **"Tentar de novo"**: `POST /conversations/:id/messages/:messageId/retry` reenvia a **mesma**
   linha (mesmo id, nada duplicado): volta a `pending`, emite `message.status_updated`, envia e
   termina em `sent` (200 com a `Message`) ou de novo `failed` (`MESSAGE_SEND_FAILED`, 502). Só
   mensagem do atendimento (`senderType: agent`) em `failed`, em conversa `active` → senão
   `CONFLICT` (409); de outra conversa/tenant → `NOT_FOUND`. Citação original vai junto. Anexo
   relê o arquivo guardado (`attachmentUrl` = `/api/v1/media/:id`); arquivo sumido do disco →
   continua `failed` com `MESSAGE_SEND_FAILED`.
**Motivo:** é o padrão do WhatsApp Web que o card pede, e sem ele a atendente não sabe se o
paciente vai receber resposta; retry sem duplicar evita duas bolhas iguais no celular do paciente
quando o primeiro envio só pareceu falhar.
**Impacto:** `conversation.routes.ts`, `message.service.ts`, `whatsapp.service.ts`; inventário
`route-tenant-isolation.spec.ts` (+2 rotas); frontend `api/conversations.ts`, `Composer`,
`MessageBubble`, `Attendance/index.tsx`; API_CONTRACTS §2; COMPONENTS; PAGES §2.
## 2026-09-28 — Anexos com prévia e legenda (CRMLAB-69)

### D-231: Legenda (`caption`) no envio de anexo; vídeo sai como `video` para o gateway (CRMLAB-69)
**Decisão:**
1. `POST /conversations/:id/attachments` aceita `caption` (opcional, anulável, até **1024**
   caracteres — o teto de legenda do WhatsApp). Aparado; vazio depois de aparar = sem legenda.
2. **A mensagem gravada leva a legenda em `content`**, igual à entrada (o webhook já grava
   `caption ?? fileName`). Sem legenda, `content` continua sendo o nome do arquivo.
3. **Imagem, vídeo e documento** mandam a legenda ao Evolution (`caption` no corpo de
   `/message/sendMedia`). **Áudio não tem legenda** no WhatsApp (sai por `sendWhatsAppAudio`,
   D-182): a legenda é **descartada** — não vai ao gateway e não vira `content` (senão a atendente
   veria no CRM um texto que o paciente nunca recebeu). A Cloud API da Meta segue sem enviar mídia.
4. **Vídeo:** `video/*` passa a sair como `mediatype: 'video'` no `/message/sendMedia` (antes ia
   como `document`, e o paciente recebia um arquivo em vez de um vídeo). **Só o envio muda:** o
   `MessageType` continua `doc` para vídeo e a bolha continua a mesma — tipo `video` na tela e no
   banco é do CRMLAB-70 [E]. A allow-list não muda (`video/mp4` é o único vídeo aceito).
**Motivo:** o card pede legenda como no WhatsApp Web; gravar a legenda em `content` deixa a bolha,
a prévia da lista e a timeline do paciente iguais para mensagem de entrada e de saída.
**Impacto:** `shared/types/media.types.ts` (`CreateAttachmentRequest.caption`),
`conversation.routes.ts` (zod), `message.service.ts`, `whatsapp.service.ts` (`OutboundMedia.caption`),
`evolution-client.ts` (`sendMedia`, `evolutionMediaType`); API_CONTRACTS §2 (attachments).

### D-232: Prévia de anexos — entradas, validação no cliente e o que ela cobre (CRMLAB-69)
**Decisão:**
1. **Entradas:** o clipe abre um menu com **"Fotos e vídeos"** (`accept="image/*,video/*"`) e
   **"Documento"** (`accept` = a allow-list `ALLOWED_MEDIA_MIME_TYPES` inteira, sem lista nova).
   Os dois aceitam **vários arquivos**. **Ctrl+V** no campo da mensagem com arquivo na área de
   transferência (print de tela) abre a prévia e não cola nada; só texto cola normal.
   **Arrastar** arquivo sobre a conversa mostra "Solte o arquivo aqui"; soltar abre a prévia.
   Arrastar texto não mostra a área.
2. **Validação no cliente, antes de subir**, com as MESMAS regras do backend (D-169): MIME
   normalizado fora da allow-list → "Tipo de arquivo não permitido"; acima de
   `MAX_MEDIA_BYTES` (15 MiB, agora exportado de `shared/` para os dois lados usarem o mesmo
   número) → "Arquivo acima de 15 MB"; vazio → "Arquivo vazio". O arquivo inválido **fica na
   prévia com o aviso** (a pessoa vê por que não vai) e **não sobe**. Enviar manda só os válidos;
   sem nenhum válido, Enviar fica desligado. O backend continua validando (regra de ouro: o
   cliente é só UX).
3. **A prévia cobre a área da conversa** (lista + compositor) por cima, **sem desmontar** a lista:
   rolagem, faixa de não lidas e rascunho do compositor ficam como estavam ao fechar. Mostra o
   arquivo selecionado grande (imagem) ou ícone + nome + tamanho (resto), o campo
   **"Adicionar legenda"** (uma legenda por arquivo; Enter envia, Shift+Enter quebra linha), a
   faixa de miniaturas com remover (×) e **+** para adicionar mais, **Enviar** e **×** que
   descarta tudo. **Esc** fecha a prévia primeiro; a faixa "Respondendo a…" continua.
4. **Object URL** de imagem é criado por quem desenha a miniatura e **revogado** ao remover o
   arquivo, fechar ou enviar a prévia, e ao desmontar a tela.
5. A prévia é **da conversa em que foi aberta**: trocar de conversa descarta.
**Motivo:** é o fluxo do WhatsApp Web que o card pede. Validar antes evita subir 15 MiB em base64
para ouvir um 400/413 depois.
**Impacto:** `components/conversation/{Composer,AttachmentPreview,attachment-draft}.ts(x)`,
`pages/Attendance/ConversationPanel.tsx`, `shared/types/media.types.ts` (`MAX_MEDIA_BYTES`);
COMPONENTS.md (Composer, AttachmentPreview), PAGES.md §2.

### D-233: Vários anexos saem em sequência, um POST por arquivo; só o primeiro cita (CRMLAB-69)
**Decisão:**
1. **Um `POST /attachments` por arquivo, em sequência, na ordem da faixa** — o próximo só sai
   quando o anterior respondeu. Nada de endpoint em lote: o contrato do anexo não muda além da
   `caption`, e a ordem de chegada no celular do paciente é a ordem da faixa.
2. **Erro é por arquivo:** falhou um, aparece um aviso com o nome dele e os seguintes continuam
   saindo. Falha depois de gravar (gateway fora) já vira a bolha `failed` do servidor, como
   hoje; falha antes (rede, 4xx) é o aviso.
3. **A prévia fecha ao clicar Enviar** (como no WhatsApp): cada mensagem aparece na conversa
   quando o servidor a grava (WS `conversation.new_message`), antes de o gateway confirmar. O
   relógio "enviando" na bolha é do status de entrega (CRMLAB-67 [B]); este card não cria status
   novo.
4. **Resposta citando com vários arquivos: só o PRIMEIRO arquivo enviado leva o
   `quotedMessageId`**, como no WhatsApp; os outros saem sem citação. A faixa "Respondendo a…"
   sai quando a prévia é enviada (e fica se a prévia for descartada).
5. A conversa de destino é lida **no clique em Enviar**, antes de ler qualquer arquivo (mesma
   regra de D-181 item 7): trocar de conversa durante o envio não muda o destino dos que faltam.
6. A faixa de não lidas (D-239) sai ao clicar no clipe e ao enviar, como antes.
**Motivo:** sequência simples mantém a ordem e isola a falha de um arquivo; citar só o primeiro é
o que o paciente vê no WhatsApp quando a atendente responde com um álbum.
**Impacto:** `pages/Attendance/index.tsx` (`handleSendAttachments`), `ConversationPanel.tsx`;
PAGES.md §2.
## 2026-09-29 — Busca nas mensagens, "Não lidas" e ir até a mensagem (CRMLAB-68)

### D-228: Busca pelo conteúdo das mensagens — função própria sem acento e GIN parcial
**Decisão:**
1. **Sem extensão `unaccent`.** A migração 043 cria a função `crm_unaccent(text)` (`LANGUAGE sql
   IMMUTABLE`, `translate()` das vogais acentuadas, `ç` e `ñ`, maiúsculas e minúsculas). Funciona
   no PGlite dos testes e no Postgres de prod/hml sem superusuário, e por ser `IMMUTABLE` pode
   entrar em índice. Maiúscula/minúscula quem resolve é o `to_tsvector`.
2. **Índice:** `idx_messages_content_search` — GIN em
   `to_tsvector('portuguese', crm_unaccent(content))`, **parcial** `WHERE deleted_at IS NULL`. A
   consulta repete a expressão e o predicado **caractere a caractere** (constante
   `MESSAGE_SEARCH_EXPRESSION` no repositório), senão o índice não é usado.
3. **Consulta:** o termo vira palavras (só letras e dígitos; o resto separa), cada uma com `:*`
   (prefixo: "hemog" acha "hemograma"), unidas por `&` (todas precisam estar na mensagem),
   passadas por `crm_unaccent` e `to_tsquery('portuguese', …)`. Termo com menos de 2 caracteres
   úteis → `VALIDATION_ERROR`. Termo só de palavras vazias ("de", "a") não acha nada.
4. **O que nunca aparece:** mensagem **apagada** pelo remetente (`deleted_at`, D-220 — nem o
   trecho), evento de sistema (`sender_type = 'system'`), mensagem de outro laboratório (RLS) e,
   para atendente, conversa de outra atendente — o recorte é o **mesmo da fila**
   (`assigned_to = eu OR assigned_to IS NULL`; gestor/admin veem todas). Conversa encerrada
   entra (o recorte não olha status). Mensagem editada é achada pelo texto **novo**.
5. **Rotas:** `GET /conversations/search/messages?q=` (todas as conversas visíveis) e
   `GET /conversations/:id/messages?q=` (uma conversa; invisível → `NOT_FOUND`). As duas
   devolvem `{ results: MessageSearchHit[], pagination }`, da mais nova para a mais antiga
   (`created_at DESC, id DESC`); `limit` padrão 20, máximo 100.
6. **Trecho e destaque são do frontend:** a API devolve o `content` inteiro, e a tela recorta o
   trecho em volta da primeira ocorrência e destaca o termo comparando **sem acento e sem
   caixa** (função pura). `ts_headline` ficou de fora: devolve HTML (a tela nunca usa
   `dangerouslySetInnerHTML`) e não destaca "orçamento" quando a pessoa digitou "orcamento".
**Motivo:** o card pede ignorar acento e responder rápido com volume de produção. A extensão
`unaccent` exige `CREATE EXTENSION` (superusuário no Postgres gerenciado) e não existe no PGlite;
a função própria cobre o português, que é o que o laboratório escreve. O índice parcial não
guarda as apagadas, que nunca podem ser achadas.
**Impacto:** migração 043; `message.repository.ts` (`search`), `message.service.ts`,
`conversation.routes.ts`; `shared/types/conversation.types.ts` (`MessageSearchHit`,
`SearchMessagesQuery`, `SearchMessagesResponse`); API_CONTRACTS §2, SCHEMA §4, SERVICES §3.

### D-229: "Não lidas" continua por conversa; marcar como não lida é `unread_count ≥ 1`
**Decisão:**
1. O contador **continua por conversa** (`conversations.unread_count`), como sempre foi: não
   existe contador por atendente. Marcar como não lida vale para quem mais vê a conversa (a
   colega da fila livre, a gestora) — é o mesmo número que a fila já mostra.
2. `POST /conversations/:id/unread` (204, idempotente) grava
   `unread_count = GREATEST(unread_count, 1)`: a conversa sem não lidas volta com 1; a que já tinha
   fica como está. **Não** mexe em `last_message_at`, **não** mexe no status das mensagens e **não**
   emite WebSocket. Recorte igual ao do `POST /read`: invisível → `NOT_FOUND`. Sem audit log
   (preferência de tela, como o pin). Abrir a conversa zera de novo (o `GET /:id` de sempre).
3. Como o `lastMessageAt` não muda, o aviso de mensagem nova (D-241 item 2) **não** dispara: ele
   exige o contador subir **junto** com o `lastMessageAt`. O título da aba passa a contar a
   conversa, como no WhatsApp Web.
4. **Listagem:** `GET /conversations?unread=true` filtra `unread_count > 0`, e `counts.unread`
   sai do mesmo `COUNT(*) FILTER` dos outros chips. `unread` é recorte de listagem como o
   `scope`: entra no `total`, **não** nos `counts` (o chip não clicado mantém o número).
5. **Tela:** ~~chip "Não lidas N"~~ — **retirado na validação (Michel, 29/09/2026):** com o número
   de não lidas no item e no título da aba, o chip repetia a informação; ficam Minhas / Não
   atribuídas / Encerradas. A API mantém `?unread=true`/`counts.unread` (baratos, testados). No item da lista, clique direito
   ou o botão "⋯" abre o menu com "Marcar como não lida" (só aparece com `unreadCount === 0`).
   Marcar a conversa **aberta** fecha o painel — senão o próximo refetch do detalhe zeraria o
   contador na hora.
**Motivo:** o card pede seguir o que já existe e registrar. Contador por atendente exigiria tabela
nova, mudaria o significado do número que a fila, os chips e o título da aba já usam, e a
maioria das conversas tem uma atendente só.
**Impacto:** `conversation.repository.ts` (`list`, `markAsUnread`), `conversation.service.ts`,
`conversation.routes.ts`; `shared/types/conversation.types.ts` (`ListConversationsQuery.unread`,
`counts.unread`); frontend `ConversationList.tsx`, `ConversationItem.tsx`, `index.tsx`;
API_CONTRACTS §2, PAGES §2, COMPONENTS.

### D-230: Ir até a mensagem — `around` e `after` no mesmo cursor do CRMLAB-71
**Decisão:**
1. `GET /conversations/:id` aceita `around=<messageId>` (a janela em volta da mensagem: até
   `floor(messageLimit/2)` mais novas que ela, e o resto com ela e as anteriores — perto do fim da
   conversa a janela completa com histórico) e `after=<messageId>` (as `messageLimit` mensagens
   **imediatamente posteriores**, em ordem crescente). `before`, `after`, `around` e `page` são
   **excludentes** entre si → `VALIDATION_ERROR`. Mensagem que não é desta conversa (outra
   conversa, outro tenant, inexistente) → `NOT_FOUND` (`resource: "message"`), igual ao `before`.
2. `cursors.after` deixa de ser sempre `null` (fecha o D-237 item 2): é o id da mensagem **mais
   nova** da página quando **existem** mensagens mais novas que ela; `null` quando a página chega à
   última mensagem. Vale para todo modo: página mais recente → `null`; página `before` → id da
   mais nova (sempre há mais novas); `after`/`around` → conforme o caso.
3. Abrir com `around` também marca a conversa como lida (é o `GET /:id` de sempre).
4. **Frontend:** o `pageParam` da query infinita vira `{ before } | { after } | { around } | null`
   e `getPreviousPageParam` lê `cursors.after` da primeira página. Aberta por `around`, a chave
   ganha um 4º elemento — `[...queryKeys.conversation(id), 'messages', { around }]` —, continua
   sob o prefixo que o WS invalida, e o `useMarkAsRead(id, around)` usa as mesmas opções (abrir
   continua sendo um GET só). Trocar de janela na mesma conversa mantém a anterior na tela
   (`placeholderData` só da mesma conversa) até a nova chegar.
5. **Rolagem:** abrir numa mensagem rola até ela (centro da tela) e acende o destaque; a faixa de
   não lidas não aparece (`unreadAtOpen = 0`). Perto do fim com `cursors.after`, a tela pede as
   mais novas — página carregada embaixo **não** é mensagem nova: a tela fica parada e o contador
   do ↓ não sobe. O botão ↓ com mais novas ainda não carregadas volta para a chave da ponta (sem
   `around`) e desce ao fim; enviar mensagem faz o mesmo.
6. **Busca dentro da conversa:** lupa no cabeçalho abre a barra com o campo, "N de M" e ↑ ↓
   (↑ = ocorrência mais antiga, ↓ = mais nova; Enter = ↑), e a lista de resultados (data +
   trecho). Clicar ou navegar: se a mensagem já está carregada, só rola (`scrollToMessage`);
   senão, reabre a conversa com `around`. A busca da lista ganha o bloco **Mensagens** (nome do
   paciente, data e trecho com destaque) e o clique abre a conversa com `around`.
**Motivo:** "abrir na mensagem certa, mesmo antiga" sem baixar a conversa inteira. Reaproveitar o
cursor por id do CRMLAB-71 mantém um formato só e a mesma leitura do par `(created_at, id)` no
banco (nunca do `createdAt` do fio).
**Impacto:** `message.repository.ts`, `message.service.ts`, `conversation.routes.ts`;
`shared/types/conversation.types.ts` (`GetConversationQuery`, `MessageCursors`); frontend
`queries.ts`, `index.tsx`, `ConversationPanel.tsx`, `useConversationScroll.ts`,
`scroll-to-message.ts`, `ConversationSearch.tsx` e `MessageResults.tsx` (novos),
`lib/search-snippet.ts` (novo), `hooks/useNewMessageAlerts.ts` (linha de base do detalhe);
API_CONTRACTS §2, PAGES §2, COMPONENTS.

### D-244: Setas no lightbox da conversa — a lista sai do que já está carregado (CRMLAB-64)
**Decisão:**
1. **O estado do lightbox mora no `ConversationPanel`**, não no `MessageBubble`. O balão só avisa
   `onOpenImage(message)`; o painel guarda **o id da mensagem aberta** (preso à conversa: trocar de
   conversa fecha) e renderiza um `ImageLightbox` só, por `ConversationImageViewer`.
2. **A lista de imagens** (`conversationImages`, `pages/Attendance/useConversationImages.ts`) sai
   das mensagens que o painel já recebe — as páginas do `useInfiniteQuery` já no cache, achatadas
   por `flattenMessages` —, filtradas por `messageType === 'image'`, com `attachmentUrl` e **sem
   `deletedAt`** (apagada fica escondida, D-220). Ordem cronológica por `(createdAt, id)` e **sem
   repetir id** (uma página refeita pelo WS ou uma janela `around` do D-230 que encosta noutra não
   duplica foto). Esquerda = mais antiga, direita = mais nova. **Só o carregado:** chegou na
   primeira imagem carregada, a seta some — carregar histórico pela seta fica para outro card.
3. **Âncora pelo id, nunca pelo índice.** O índice é recalculado a cada render a partir do id
   aberto: mensagem nova chegando pelo WebSocket (ou página antiga carregada pela rolagem) muda a
   lista, mas o lightbox continua na mesma foto e só as setas se ajustam. Se a mensagem aberta
   **sair** da lista (apagada pelo remetente enquanto estava aberta), o lightbox fecha.
4. **Navegação:** setas nas laterais (`aria-label` "Imagem anterior"/"Próxima imagem"), ← → no
   teclado, Esc fecha. **Não dá a volta**: na primeira some a da esquerda, na última a da direita;
   com uma imagem só, nenhuma seta. Trocar de imagem zera zoom e arrasto (efeito no `src`, que já
   existia no CRMLAB-21). Com o lightbox aberto, ← → são dele (`preventDefault`): a tela cobre
   tudo, então o cursor do Composer que ficou com o foco não anda junto.
5. **Cabeçalho** "remetente · dd/mm/aaaa hh:mm" (`formatDateTime`). Remetente: `senderName`; sem
   ele, o nome do paciente (ou "Paciente") para mensagem recebida e "Você" para a enviada — o
   mesmo fallback do "respondendo a" do Composer. **Legenda** embaixo da imagem: o `content`
   aparado, **exceto** quando é só o nome do arquivo (a API grava `content = fileName` quando não
   houve legenda — CRMLAB-69/D-231 e webhook) ou o marcador `[image]`/`[imagem]` da Cloud API.
6. **Figurinhas:** hoje chegam como `image` (o Evolution manda `image/webp`) e **não há como
   distinguir** no frontend; entram na navegação. O CRMLAB-70 cria o tipo `sticker`: como a lista
   filtra por `messageType === 'image'`, a figurinha sai da navegação sozinha quando os dois
   estiverem integrados — sem mudança neste código.
**Motivo:** padrão WhatsApp Web; ancorar pelo id é o que impede o pulo quando a lista cresce
dos dois lados (mensagem nova embaixo, histórico em cima).
**Impacto:** frontend `MessageBubble.tsx` (trecho da imagem: `onOpenImage`),
`ImageLightbox.tsx` (setas, teclas, cabeçalho, legenda, carregando), `ConversationPanel.tsx`,
`pages/Attendance/useConversationImages.ts` e `ConversationImageViewer.tsx` (novos);
COMPONENTS, PAGES §2.

### D-245: Blob de mídia autenticada compartilhado entre quem usa a mesma URL (CRMLAB-64)
**Decisão:** `useAuthenticatedMedia` passa a guardar os blobs num cache **do módulo**, por URL e
com **contagem de referências**: o primeiro que pede busca; os outros que pedem a mesma URL
enquanto ela está em uso recebem o mesmo `object URL` na hora (sem novo `GET /media/:id`). Quando
o último solta, o `object URL` é revogado e a entrada sai — a regra "nada preso na memória" do
hook continua. Erro não fica em cache (a próxima montagem tenta de novo). A assinatura do hook
não muda.
O lightbox usa isso para: (a) **reaproveitar o blob que o balão já baixou** — a foto abre
instantânea; se o balão ainda não terminou (ou a URL não está em uso), mostra "Carregando
imagem…" no lugar da imagem; (b) **pré-carregar as vizinhas** (anterior e próxima) pedindo as
duas URLs ao mesmo hook enquanto o lightbox está aberto — e, para imagem de fora do nosso backend,
um `<img>` escondido.
**Motivo:** o card pede não baixar de novo. Passar o `object URL` do balão ao painel por callback
quebraria quando o balão desmontasse (revoga o blob) e não serve para as vizinhas.
**Impacto:** `frontend/src/hooks/useAuthenticatedMedia.ts` (+ spec); `AudioMessage` e o balão
ganham o reaproveitamento de graça. COMPONENTS (`MessageBubble`, `ImageLightbox`).

### D-242: Formatação do WhatsApp na bolha — parser único, links clicáveis, só nós React (CRMLAB-73)
**Decisão:** estende a D-183 (que continua valendo para o `*negrito*`).
1. `parseWhatsApp(text)` (`frontend/src/lib/whatsapp-format.ts`) devolve uma árvore
   (`WhatsAppLine[]` de `WhatsAppNode`) e `WhatsAppText` (`components/conversation/`) a desenha
   com nós React. **Nunca** `dangerouslySetInnerHTML`: `<script>` e qualquer HTML do paciente
   aparecem como texto. É só exibição: o `content` guardado e enviado continua com os símbolos.
   `splitBold` sai (o único uso era a bolha).
2. **Ênfase:** `*negrito*`, `_itálico_`, `~tachado~`, com a mesma regra da D-183 para os três:
   abertura não seguida de espaço, fechamento não precedido de espaço, não atravessa quebra de
   linha, o trecho não contém o mesmo símbolo e o símbolo fica na **borda da palavra** (colado por
   fora a letra/dígito ou ao mesmo símbolo não formata: `snake_case_var`, `2*3*4`, `a~b~c`).
   Símbolos **diferentes** aninham (`_*x*_`, `*_x_*`, `~*x*~`). Sobreposição (`_a *b_ c*`) fica
   com o que abriu primeiro; o outro símbolo sobra como texto.
3. **Literais** (nada de ênfase dentro): ```` ```monoespaçado``` ```` (pode atravessar linhas;
   `<code>` com `font-mono`) e `` `código` `` (uma linha). Links também são literais: o `_` e o
   `~` de `https://site.com/a_b~c` não viram itálico/tachado.
4. **Links:** `http://…`, `https://…` e `www.…` (até o primeiro espaço; pontuação final
   `.,;:!?'"*_~` e `)` sem par ficam fora do link). Viram `<a target="_blank"
   rel="noopener noreferrer">`; `www.` ganha `https://` no `href`. Só esses dois esquemas existem,
   então `javascript:` nunca vira link. Telefone e e-mail **não** viram link nesta história
   (opcionais no card). **Prévia de link** (card com imagem/título) fica **fora**: exigiria o
   backend buscar URL externa.
5. **Linha:** `> ` no começo = citação (barra à esquerda); `- ` ou `* ` = item de lista (vira
   `•`); `1. ` = item numerado (o número fica, com recuo). O resto da linha formata normal.
6. A prévia da lista (`ConversationItem`) continua crua (D-183 item 5).
**Motivo:** o card pede o padrão do WhatsApp Web; um parser só, com a regra de borda da D-183
estendida, evita três regex brigando e mantém o texto do paciente longe do HTML.
**Impacto:** `lib/whatsapp-format.ts`, `components/conversation/WhatsAppText.tsx` (novo),
`MessageBubble.tsx` (só o trecho do texto), `Composer.tsx` (atalhos Ctrl+I e Ctrl+Shift+X),
`COMPONENTS.md`.

### D-243: Rascunho por conversa no navegador e seletor de emoji com lista estática (CRMLAB-73)
**Decisão:**
1. **Rascunho:** store Zustand `stores/drafts.store.ts` persistida em `localStorage`
   (`crm-lab.drafts`) por um `StateStorage` com try/catch (modo privado, cota cheia: o rascunho
   só não persiste, a tela não quebra). Chave `userId:conversationId` — no computador
   compartilhado da recepção, uma atendente não vê o rascunho da outra. Nada no backend.
2. O `Composer` recebe `draftId` (o `ConversationPanel` passa `conversation.id`; o chat interno
   não passa e não guarda nada). Semeia o campo com `initialValue` (o `?draft=` do link profundo
   vence) ou o rascunho salvo, com o cursor no fim; cada mudança grava; campo vazio (enviou ou
   apagou) remove. Envio que falha devolve o texto ao campo e, com ele, o rascunho.
3. **Lista:** a conversa com rascunho mostra **"Rascunho: …"** no lugar da última mensagem, exceto
   a conversa aberta (é ela que está sendo digitada).
4. **Limpeza:** (a) a conversa aparece na lista como encerrada → o rascunho some; (b) rascunho
   sem mexer há **5 dias** (valor do Michel, 29/09) é descartado ao carregar a página (conversa que nunca mais apareceu na
   lista); (c) **sair do sistema apaga todos os rascunhos** do navegador — é texto de atendimento
   de paciente parado no `localStorage`, então vale a leitura mais restritiva (AGENTS.md,
   "Resolução de Conflitos"). Recarregar a página não é sair: o rascunho fica.
5. **Emoji:** lista estática versionada no repo (`components/conversation/emoji-data.ts`,
   ~550 emojis em 8 categorias no padrão do WhatsApp, cada um com nome e palavras-chave em
   pt-BR), **sem dependência nova**. `emoji-mart` com os dados traz centenas de KB ao bundle e
   nomes em inglês (a busca em pt-BR teria de ser traduzida do mesmo jeito). Busca sem acento e
   sem caixa, por nome e palavras-chave; aba **Recentes** (até 24, `localStorage`
   `crm-lab.emoji-recent`, com try/catch) aparece quando há algum. Continua inserindo no cursor.
**Motivo:** o texto digitado se perdia ao trocar de conversa (`key={conversation.id}` remonta o
Composer). O seletor de 48 sem busca não achava emoji fora do dia a dia.
**Impacto:** `stores/drafts.store.ts` (novo), `Composer.tsx`, `ConversationPanel.tsx` (uma prop),
`ConversationItem.tsx`, `EmojiPicker.tsx`, `emoji-data.ts` (novo), `COMPONENTS.md`.

## Template para novas decisões

```
### D-XXX: Título curto
**Decisão:** O que foi decidido.
**Motivo:** Por quê.
**Impacto:** Domínios afetados + o que muda na prática.
```

### D-234: Tipos `video`, `sticker`, `location`, `contact` e onde moram os metadados (CRMLAB-70)
**Decisão:**
1. `MessageType` ganha **`video`, `sticker`, `location` e `contact`** (`messages.message_type` é
   `VARCHAR(50)` sem CHECK: o tipo não pede migração). Lista canônica em `MESSAGE_TYPES`
   (`shared/`); valor desconhecido na leitura continua virando `text`.
2. **Fato do ARQUIVO vem de `message_media`, não é copiado.** `media.fileName`, `media.fileSize`
   e `media.mimeType` saem de `message_media` (`file_name`, `byte_size`, `mime_type`), achada
   pelo id que está em `messages.attachment_url` (`/api/v1/media/<uuid>` → PK). Pelo id da URL, e
   não por `message_media.message_id`, porque o `message_id` só é preenchido **depois** do INSERT
   da mensagem e do evento de WS (§23) — a leitura disparada pelo WS acharia o arquivo sem dono.
   Ganho de graça: **documento antigo também mostra nome e tamanho**, sem backfill. URL externa
   (Meta) ou anexo apagado/anonimizado → `media: null`.
3. **Fato da MENSAGEM vai em `messages.metadata JSONB`** (migração 045, anulável, sem backfill):
   o que o WhatsApp manda junto e o arquivo não tem — `durationSec` (vídeo/áudio), `pageCount`
   (PDF), `thumbnail` (miniatura JPEG do vídeo, base64), `location` e `contacts`. Tabela nova
   seria cerimônia: é 1:1 com a mensagem, lido sempre junto e nunca filtrado.
4. **Na API** (`Message`, campos **opcionais** no tipo, o backend sempre manda): `media`
   (`MessageMediaInfo | null`: `fileName`, `fileSize`, `mimeType`, `durationSec`, `pageCount`,
   `thumbnail`), `location` (`MessageLocation | null`: `latitude`, `longitude`, `name`,
   `address`) e `contacts` (`MessageContact[]`: `name`, `phone`). Mensagem apagada (D-220) sai
   com os três vazios, como o anexo.
5. **`content` continua sendo o texto de fallback** — é ele que a busca (D-228), a prévia da lista,
   a citação e a timeline do paciente leem. Localização: `📍 <nome ou endereço>` (sem nome:
   `📍 Localização`); contato: `👤 <nome>` (vários: `👤 <primeiro> e mais N`); figurinha:
   `Figurinha`; vídeo/documento/áudio: legenda ou nome do arquivo, como antes.
6. **Mensagens antigas não migram:** o `[Localizacao] …`/`[Contato] …` gravado como `text` segue
   aparecendo como texto.
7. **LGPD (emenda a D-075):** a anonimização do paciente zera `metadata` junto com
   `attachment_url` — miniatura de vídeo, coordenada e contato compartilhado são dado pessoal
   do mesmo jeito que o arquivo. O texto de fallback em `content` fica, como todo texto (D-063).
8. **Formatos de vídeo (decisão do Michel, 29/09):** a allow-list (CRMLAB-31) ganha
   `video/quicktime` (.mov do iPhone), `video/3gpp` e `video/webm`, no envio e no recebimento,
   com o mesmo teto de 15 MiB; vídeo passa pelo sniff de magic bytes por **categoria** (`video/*`),
   então `.mov`, 3GP e MP4 se reconhecem entre si. Recebido, qualquer um deles vira `video`.
   **Envio:** o gateway não converte vídeo (só áudio, D-182) e o WhatsApp do paciente só garante
   tocar MP4/3GP. Por isso **só `video/mp4` e `video/3gpp` saem como `mediatype: 'video'`**;
   `.mov` e WebM saem como **documento** com o nome original (`WHATSAPP_VIDEO_MIME_TYPES`,
   `shared/`) — o paciente recebe o arquivo inteiro em vez de um vídeo que talvez não abra. No CRM
   a mensagem continua `video`. **Risco:** o paciente vê "documento .mov" em vez do player; o
   navegador da atendente pode não tocar `.mov`/HEVC (o balão avisa e oferece o download). A
   conferir na hml.
**Motivo:** o card pede nome/tamanho no documento e cartões estruturados para localização e
contato. Guardar o nome/tamanho de novo em `metadata` duplicaria o que `message_media` já tem (e
deixaria de fora os documentos antigos); uma coluna JSONB resolve o resto sem tabela nova.
**Impacto:** migração 045; `shared/types/conversation.types.ts`, `media.types.ts`
(`mediaCategoryOf` ganha `video`); `message.repository.ts` (COLUMNS/FROM/`toMessage`, INSERT),
`patient.repository.ts` (anonimização); SCHEMA §4, API_CONTRACTS §2.

### D-235: Webhook do Evolution grava vídeo, figurinha, localização e contato estruturados (CRMLAB-70)
**Decisão:**
1. **Vídeo:** `videoMessage` com arquivo gravado como `video/*` vira `messageType: 'video'` (o
   tipo sai do MIME **gravado**, D-169: rebaixado para `application/octet-stream` continua `doc`).
   `seconds` → `durationSec`; `jpegThumbnail` → `thumbnail` quando é um JPEG de verdade (magic
   `FF D8 FF`) de até **48 KiB** — o gateway pode mandar base64, `{type:'Buffer',data}` ou o
   objeto de índices de um `Uint8Array`, e os três são aceitos. `gifPlayback` segue como vídeo.
2. **Figurinha:** `stickerMessage` com arquivo de imagem vira `messageType: 'sticker'` (tipo
   próprio: fica fora do lightbox e da navegação de imagens do CRMLAB-64). MIME fora de imagem
   continua pelo mapeamento do MIME.
3. **Áudio:** `seconds` → `durationSec`. **Documento:** `pageCount` → `pageCount`.
4. **Localização** (`locationMessage`, `liveLocationMessage`): vira `messageType: 'location'`
   **sem arquivo**, com `metadata.location` (`degreesLatitude`/`degreesLongitude`, `name`,
   `address`; da localização em tempo real vale o ponto recebido e a `caption` vira o nome).
   Sem coordenada numérica válida (lat −90..90, lng −180..180) continua a linha de texto de antes.
5. **Contato** (`contactMessage`, `contactsArrayMessage`): vira `messageType: 'contact'` com
   `metadata.contacts` — nome = `displayName` (ou o `FN:` do vCard) e telefone do vCard: o
   `waid=` do `TEL` quando vier (é o número do WhatsApp, vira `+<dígitos>`); senão o `TEL`:
   com `+` vira `+<dígitos>`, sem `+` passa por `normalizeBrazilianPhone` e, não sendo número BR,
   ficam os dígitos crus; sem telefone, `phone: null`. Até **10** contatos por mensagem.
6. **Mídia recusada** (tamanho, D-169) continua sem criar mensagem, como antes.
**Motivo:** o card pede cartões e player; guardar estruturado no webhook é o único momento em
que o dado existe (o WhatsApp não reenvia).
**Impacto:** `webhook.routes.ts` (`evolutionInboundOf`, `ingestEvolutionMessage`),
`media.service.ts` (`messageTypeFromMime` com `video`), `message.service.ts` (`metadata` no
create do paciente e do celular); API_CONTRACTS §Evolution; fixtures dos specs.

### D-236: Balão por tipo — vídeo toca no balão, áudio com velocidade, cartões, "Conversar" (CRMLAB-70)
**Decisão:**
1. **Um componente por tipo** (`VideoMessage`, `DocumentCard`, `StickerMessage`, `LocationCard`,
   `ContactCard`, em `components/conversation/`); o `MessageBubble` só despacha pelo tipo.
2. **Vídeo toca no próprio balão** (não no lightbox — o CRMLAB-64 navega só por `image`): a
   miniatura (`thumbnail`, ou um fundo neutro quando não veio — vídeo enviado pelo CRM) com ▶ e a
   duração; o arquivo (até 15 MiB) só é baixado **no clique**, como o documento (revisão do PR
   #43), e aí vira `<video controls autoplay>` ali mesmo. Navegador que não toca o formato
   (`.mov`/HEVC no Chrome) mostra o aviso e o link de download.
3. **Áudio:** continua no `<audio>` nativo (barra clicável e tempo total de graça) e ganha o botão
   de velocidade **1x → 1,5x → 2x → 1x**, que vale só para aquele áudio. A duração do metadado
   aparece antes de carregar. Bolinha de "não ouvido": **fora, por decisão do Michel (29/09)**.
4. **Documento:** cartão com ícone pelo tipo (PDF, Word, Excel, PowerPoint, planilha/texto,
   genérico), nome, tamanho e, no PDF, páginas quando vierem. O clique abre/baixa como antes.
5. **Figurinha:** 120×120 (`object-contain`), **sem balão** (fundo e borda transparentes), sem
   lightbox; hora, menu e reações continuam.
6. **Localização:** cartão com nome/endereço e **"Abrir no mapa"** →
   `https://www.google.com/maps/search/?api=1&query=<lat>,<lng>` em outra aba. **Sem mapa
   estático**: pediria liberar um host externo em `img-src` (CSP, CRMLAB-32).
7. **Contato:** cartão com nome e telefone; **"Conversar"** (decisão do Michel, 29/09) **abre
   direto a conversa que já existe** com o número — `POST /conversations/whatsapp/open`, sem
   mensagem — e navega para `/attendance?conversationId=`. Só quando o número não tem conversa
   (`404`) abre a Nova conversa (CRMLAB-50) com o telefone preenchido. Conversa **encerrada**
   reabre atribuída a quem clicou (o mesmo de `POST /conversations` e da Nova conversa com
   número encerrado, D-174); **de outra atendente** → 409 e toast com o nome, sem abrir; fila
   livre abre sem mudar de dona. Telefone fora do padrão BR vai direto para o modal (que mostra o
   erro). Sem telefone no vCard, sem botão.
8. **Texto do balão:** some quando é só o fallback — figurinha, localização, contato, e mídia
   cujo `content` é igual a `media.fileName` (sem legenda). A legenda continua no lugar de hoje
   (o texto do balão é do CRMLAB-73, em paralelo). Mensagem antiga `[Localizacao] …` (tipo `text`) aparece como texto.
**Motivo:** paridade com o WhatsApp Web sem mexer no lightbox (64) nem no parser de texto (73),
que andam em paralelo.
**Impacto:** `components/conversation/*` (novos), `MessageBubble.tsx` (despacho + rótulos do
bloco citado), `AudioMessage.tsx`, `NewConversationModal.tsx` (`initialPhone`); rota
`POST /conversations/whatsapp/open` (`conversation.routes.ts`, `ConversationService.openWhatsApp`,
`OpenWhatsAppConversationRequest`, inventário de isolamento 81 → 82); COMPONENTS.md,
API_CONTRACTS §2.

### D-246: Integração só para a gestão usa a regra "Nascer do orçamento do Bitlab" — sem campo novo (CRMLAB-76)
**Contexto:** o Lab Santé vai usar a gestão (Resultados, Busca Ativa, indicadores) antes de as
atendentes começarem no funil. Ligar a sincronia não pode encher Propostas de cartões que
ninguém vai trabalhar, senão a base começa suja.
**Decisão:** não criar campos novos por destino nas Regras. O cenário é atendido pelo que já
existe:
1. Sincronia do LIS **ligada** → os dados que alimentam a gestão continuam chegando.
2. `origin.fromBitlab` **desligada** e `origin.manualInCrm` ligada → `isBitlabOriginEnabled`
   corta `createBitlabProposals` antes de `ensureSince`: nenhum cartão nasce e a marca
   `tenant_settings.bitlab_proposals_since` não é gravada.
3. Ao religar, `ensureSince` grava a data do dia: orçamentos do período desligado não viram
   cartão. **Exceção:** se a regra já rodou ligada antes no tenant, a marca antiga vale (é
   `COALESCE`); nesse caso, mover a data no banco antes de religar.
4. A conciliação (`lis-reconcile.service.ts`) não olha essa regra e segue movendo cartões que já
   existem. Com o funil vazio não faz diferença; se virar problema, abrir card próprio.
**Motivo:** testado na hml em 30/09/2026 pelo Michel: com a regra desligada, a sincronia rodou e
Propostas ficou vazia. Resolve sem código novo.
**Impacto:** só documentação (BUSINESS_RULES "Nascer do orçamento", MIGRACAO_SANTE §2).

### D-247: Exames da venda avulsa vêm do catálogo, mas `sales.exams` continua texto (CRMLAB-77)
**Decisão:** o campo "Exames" do formulário de `/sales` vira um seletor do catálogo (busca por
nome/sinônimo/código, agrupado por categoria, chips removíveis — PAGES.md §17). O que se grava
continua sendo `sales.exams` em texto, com os nomes separados por `, `. O valor da venda continua
digitado pela atendente (total da venda, sem preço por exame).
**Motivo:** é o formato que o FluxoLab e a carga do Supabase (D-179) já gravaram — as 980 vendas
migradas e as novas ficam iguais na tabela, sem migração nem mudança de contrato. Guardar os
`exam_id` (tabela filha) só compensa quando o valor passar a ser a soma dos preços do catálogo,
que é o passo seguinte combinado com o Michel; até lá, o texto basta para a comissão.
**Impacto:** `frontend/src/components/sales/ExamPicker.tsx` (novo), `pages/Sales.tsx`;
PAGES.md §17. Sem backend, sem migração.

### D-248: Atendente cadastra, edita, inativa e precifica o catálogo (CRMLAB-78)
**Decisão:** a escrita do catálogo passa a aceitar **atendente, gestor e admin**
(`CATALOG_WRITE_ROLES` em `exam-catalog.service.ts`, usado nas rotas e nos services de exame e
pacote): `POST/PATCH /exams`, `PUT /exams/:id/prices`, `POST/PATCH /exam-packages` e
`PUT /exam-packages/:id/prices`. Inativar é o `PATCH { isActive: false }` de sempre. Não existe
exclusão de exame nem de pacote, então não há o que bloquear. A **importação por CSV continua só
admin** (D-177). O operador da plataforma segue recusado (`denyPlatformOperator` + service).
**Motivo:** pedido do Michel (30/09): quem mantém o catálogo no dia a dia do laboratório é a
atendente. No mesmo card ele conferiu na hml que Propostas e Vendas já recortam por atendente
(D-042, D-112) e decidiu **manter a fila comum do Bitlab** (D-195 item 6): a atendente assume o
cartão ao enviar o orçamento. O envio que "não andou" na hml foi o `MESSAGE_SEND_FAILED` do
gateway desligado (D-201, tudo ou nada), e não um defeito.
**Impacto:** `exam.routes.ts`, `exam-package.routes.ts`, `exam-catalog.service.ts`,
`exam-package.service.ts`, `pages/Catalog.tsx` (`canEdit`); specs de `tests/catalog`,
`Catalog.spec.tsx`, `e2e/workflows/flow-7-catalog.spec.ts`; API_CONTRACTS §4/§4b, PAGES.md §7.

## 2026-09-30 — Sincronização do LIS mais perto do tempo real

### D-249: Sincronização do LIS a cada 30 s, e marca que não andou é rodada vazia (CRMLAB-79)
**Contexto:** a sincronia de prod foi religada em 30/09/2026 e os números bateram com o app antigo.
A meta é o orçamento do Bitlab chegar ao CRM mais perto do tempo real que os 2 min da D-199.
Medido em prod em 30/09:
- uma rodada incremental leva **~5 s**, quase todos esperando o Bitlab. O banco gasta ~0,04 s;
- os laboratórios rodam **em série** (SERVICES §24), então um tique dura ~5 s × laboratórios com
  sincronia ligada;
- **toda rodada voltava com ≥ 1 linha**, mesmo sem mudança: `dataInicio` = marca d'água
  (inclusiva), e o Bitlab devolve de novo a linha da própria marca. Cada tique gravava uma linha
  em `lis_imports`, reprocessava o orçamento e logava `info` (~720/dia por laboratório com 2 min).
**Decisão:**
1. **`LIS_SYNC_INTERVAL_MS` padrão = 30000 (30 s)** em `env.ts`, `.env.example` e
   `docker-compose.prod.yml`. Emenda a D-199. Não baixar mais: a rodada já leva ~5 s por
   laboratório, e com mais laboratórios o `tickInProgress` passaria a pular tiques. O intervalo
   real viraria "o tempo da rodada", com chamadas contínuas ao Bitlab.
2. **Marca que não andou = rodada vazia:** em `incremental`, se a `marcaDagua` da resposta é igual
   à gravada, as linhas recebidas são descartadas antes da ingestão: sem `lis_imports`, sem
   reprocessar, `received: 0`, log `debug`. Linha que o Bitlab grave no mesmo segundo da marca
   depois da consulta anterior fica para a releitura diária de 90 dias (D-189). `full` nunca
   descarta. *(Emendado pela D-253 item 3: sem releitura diária, essa linha entra na próxima
   rodada em que a marca andar.)*
3. **Contrato em segundos:** `LisIntegrationSettings.intervalMinutes` vira `intervalSeconds`
   (API_CONTRACTS §10.3). Com minutos arredondados, 30 s apareceria como "a cada 1 min". A tela
   escreve "30 s", ou "N min" quando é minuto cheio. Com `0` (hml) ela diz "Ligada · só pelo
   "Sincronizar agora"", em vez de "a cada 0 min".
4. **Tempo real de verdade** não vem de encurtar o polling. Vem de o Bitlab **avisar** o CRM
   (webhook de orçamento criado/alterado), e a API de Orçamentos não tem isso. Fica como pedido
   ao Bitlab. Com webhook, o polling vira rede de segurança.
**Motivo:** o cartão de "Novo orçamento" e a Busca Ativa valem mais quanto antes aparecem. O custo
do polling mais curto cai quase todo no Bitlab (~2.880 chamadas/dia por laboratório) e no volume
de `lis_imports`/log, que o item 2 zera nas rodadas sem mudança. O banco e a VPS quase não sentem.
**Impacto:** `config/env.ts`, `docker-compose.prod.yml`, `backend/.env.example`,
`lis-sync.service.ts`, `shared/types/lis.types.ts`, `LisIntegration.tsx`; SERVICES §24, PAGES §20,
API_CONTRACTS §10.3, DEPLOYMENT, ENVIRONMENTS. **Deploy:** se o `.env` da VPS fixar
`LIS_SYNC_INTERVAL_MS=120000`, trocar para `30000` (ou remover a linha).

### D-250: Fundo branco fixo e o tema só nos elementos de conteúdo (CRMLAB-82)
**Contexto:** com o tema aplicado, fundo da página, menu e cartões eram todos da mesma família
(`--color-bg`/`--color-surface` do preset: tudo bege no Terracota, tudo verde no Verde
Esterilizado). Nada se destacava. O editor de tema ainda mandava `bg`/`surface`/`text` de cada
preset, e as rampas `accent-100..400` e `neutral-*` misturavam com esse fundo tingido.
**Decisão:**
1. **`--color-bg` = `#ffffff`, `--color-text` = `#1a1a1a`, fixos em `tokens.css`, iguais para
   todo tenant.** `--color-surface` deixa de ser cor base e vira derivada:
   `mix(accent 12%, branco)`. `applyTheme()`/`applyThemeColors()` escrevem SÓ `--color-accent` e
   `--color-accent-2` (e removem do `<html>` um `--color-bg/-surface/-text` que tenha sobrado).
   Emenda a D-005: o tema do tenant passa a ter **2 cores** + raio + fonte (+ nome e logo).
2. **Tons do tema = accent misturado com branco**, em papéis fixos (maquete aprovada):
   | Papel | Token | Mistura |
   |---|---|---|
   | Cartão, tabela, linhas | `--color-neutral-100` | accent 6% |
   | Menu lateral, cabeçalho de tabela | `--color-surface` | accent 12% |
   | Divisória de linha | `--color-neutral-200` | accent 12% |
   | Hover / seleção | `--color-accent-100` (e `--color-accent-2-100`) | accent 20% (era 12%) |
   | Bordas (cartão, campo) | `--color-neutral-300` | accent 22% |
   | Borda forte / barra de rolagem | `--color-neutral-400` | accent 36% |
   Campo de busca/inputs ficam brancos (`bg-bg`) com borda `neutral-300`. Botões, links e
   destaques seguem com o accent cheio. Item ativo do menu: fundo branco (`bg-bg`), texto
   `accent-700` e a barra de 3px `accent-500`. Os chips de status mantêm as rampas
   semânticas (`accent2-*` positivo, `accent-*` atenção).
3. **Texto neutro é cinza puro (texto escuro sobre branco), um degrau mais escuro** para fechar
   WCAG AA sobre os tons acima: `neutral-600` = 35% branco (era 47% do fundo), `neutral-700` = 26%,
   `neutral-800` = 18%, `neutral-900` = 10%. `neutral-500` (ícone/seta) fica 59% branco.
4. **Editor simplificado:** a tela de Personalização oferece só cor principal, cor secundária,
   fonte, cantos, nome exibido e logo (URL). Fundo, superfície e cor do texto saíram do editor;
   aplicar um preset envia só `accent` + `accent2`.
5. **Compatibilidade sem migração:** o contrato não muda. `Theme` continua com `bg`/`surface`/
   `text`, `UpdateThemeRequest` continua aceitando os três (opcionais), o backend continua
   gravando e devolvendo o que está no banco, e os presets de `GET /themes/presets` seguem com
   as 5 cores. O frontend apenas **ignora** `bg`/`surface`/`text` na tela. Tema salvo antes
   continua valendo pelo accent/accent2/raio/fonte. O console da plataforma (`PLATFORM_THEME`)
   segue o mesmo modelo: as 3 cores dele ficam no objeto, mas não são aplicadas.
**Contraste (WCAG AA, texto normal ≥ 4,5:1), pior caso por preset — texto principal sobre hover
20% / `neutral-600` sobre hover 20% / `accent-700` (link, item ativo) sobre branco:**
Terracota 13,9 / 5,0 / 6,0 · Azul Jaleco 13,1 / 4,7 / 8,0 · Verde Esterilizado 13,3 / 4,7 / 7,6 ·
Hemograma 12,8 / 4,6 / 9,0 · Lilás Diagnóstico 12,8 / 4,6 / 9,2 (plataforma 12,6 / 4,5 / 9,7).
`accent-800` sobre `accent-200` (chip de atenção) ≥ 5,7 em todos. Fica abaixo de 4,5 só o que
não mudou nesta decisão: texto branco sobre o accent cheio do Terracota (3,6 — botão primário) e
sobre o `accent-2` dos presets (3,2–4,9 — selo/badge), que dependem da cor escolhida pelo cliente.
**Motivo:** fundo neutro faz o conteúdo (menu, cartões, tabelas) se destacar e deixa a página
igual entre laboratórios; tingir só o conteúdo, sempre a partir do accent, mantém a identidade
do tenant sem que ele precise acertar 5 cores que combinem. Ignorar os campos em vez de apagar
evita migração e mantém o contrato da API intacto.
**Impacto:** `frontend/src/styles/tokens.css`, `lib/theme.ts`, `pages/Settings/Theme.tsx`,
`components/theme/{ThemePreview,ColorPicker}.tsx`, `components/layout/Sidebar.tsx`,
`components/shared/DataTable.tsx`, cartões de Configurações/Respostas rápidas
(`bg-surface` → `bg-neutral-100`); DESIGN_TOKENS (Cores, Papéis, Estados, Sidebar), PAGES §9
Personalização e "Aplicação do Tema"; `e2e/workflows/flow-5-theme.spec.ts`. A conversa do
Atendimento (`--color-chat-*`) não foi tocada aqui: `--color-chat-received` mistura com
`--color-surface`, que agora é o tom de 12% do accent.

## 2026-10-01 — Tela de Atendimento com visual de WhatsApp Web

### D-251: Conversa do atendimento no visual do WhatsApp Web, tons só do acento (CRMLAB-81)
**Contexto:** o "papel branco" do CRMLAB-25 resolveu a bolha que sumia no bege, mas a tela ainda
não tinha cara de WhatsApp: a coluna de conversas e o Composer seguiam no fundo do tema, a
recebida era um tom do `--color-surface` e as duas bolhas tinham borda e canto apontado
embaixo. Ao mesmo tempo o CRMLAB-82 (D-250) muda o resto do app — fundo branco e texto fixo
escuro —, então tudo que a conversa derivasse de `--color-bg`, `--color-surface` ou
`--color-text` mudaria por tabela.
**Decisão:**
1. **Tons só de `--color-accent`** misturado com branco ou com o neutro literal `#f4f3ef`, em
   `color-mix(in oklab, …)`. Texto do balão `#1a1a1a` literal. Nenhum `--color-chat-*` usa
   bg/surface/text. Os literais moram só no bloco de conversa de `tokens.css`.
2. **Coluna de conversas, cabeçalho e Composer brancos** (`--color-chat-panel`), divisórias
   `mix(accent 12%, white)` (`--color-chat-line`). Selecionada `mix(accent 20%, white)`, hover
   10%, avatar com fundo 20% e iniciais `mix(accent 70%, #1a1a1a)`. As iniciais saem do acento
   **escurecido**, não do acento puro: o terracota puro sobre o próprio tom claro dá 2,9:1.
3. **Fundo da conversa neutro** `mix(accent 4%, #f4f3ef)` (`--color-chat-bg`, era `#fff`).
4. **Balões:** recebida branca à esquerda, canto superior esquerdo reto. Enviada
   `mix(accent 22%, white)` à direita, canto superior direito reto. Sem borda, sombra
   `--shadow-sm`. Hora/autor/status no canto inferior direito, em `mix(#1a1a1a 70%, white)`.
   Saem `--color-chat-received-border` e `--color-chat-sent-border`.
5. **Contraste** (WCAG, mistura oklab calculada; tabela em DESIGN_TOKENS.md): texto × enviada
   12,4–13,6:1 e meta × enviada 5,2–5,8:1 nos 5 presets. Com acento preto puro (pior caso de
   acento livre), o texto ainda dá 8,7:1. O tique "lida" `#53bdeb` fica em ~1,5:1, igual ao
   WhatsApp. O estado não depende só da cor: tem o glifo ✓✓ e o `aria-label`.
6. **Só visual.** Comportamento, DOM e testids dos balões não mudam (citação, reação, apagada,
   anexos, figurinha sem balão, falha com "Tentar de novo").
**Motivo:** a equipe usa WhatsApp o dia todo. Sem cor fixa, a tela fica igual em qualquer
tenant. Cor + canto reto separam quem falou sem depender só do lado.
**Impacto:** `styles/tokens.css` (bloco da conversa), `tailwind.config.js` (`colors.chat`),
`MessageBubble.tsx`, `ConversationItem.tsx`, `Composer.tsx`, `ConversationList.tsx`,
`ConversationPanel.tsx`, `shared/Avatar.tsx` (`className` opcional); specs de `MessageBubble`
e `ConversationItem`. DESIGN_TOKENS.md › Bolhas, COMPONENTS.md, PAGES.md §2. A borda entre a
coluna de conversas e a conversa é do `InboxLayout` (CRMLAB-82) e segue em `neutral-300`.

## 2026-10-02 — Régua de fatos do LIS para todas as origens (CRMLAB-60)

### D-252: Pagamento leva a Ganho e requisição leva a Negociação, em qualquer origem (substitui D-119 itens 4–6 e D-204)
**Decisão (Michel, 02/10/2026):** a régua da D-204 deixa de ser provisória e passa a valer
também para a proposta de origem **`crm`**. Na conciliação (`LisReconcileService`), qualquer
proposta não terminal vinculada a um orçamento do LIS segue:
1. **Pagamento → Ganho** (`automation.paymentToWon`): `lis_budgets.paid_on` preenchido, com
   **qualquer valor**, em **qualquer estágio não terminal**, inclusive `novo_contato` → `ganho`,
   com `lis_reconciled_at` (selo "Conciliado", não reabre). Audit `source: "lis_payment"`.
   `paid_on` já é o derivado do extrato de pagamentos do CRMLAB-53 (`recomputePaidValues` roda
   antes da conciliação no mesmo chunk, D-188 item 4), então o Ganho se apoia no valor/data
   corrigidos. Era o pré-requisito que deixava a D-204 provisória.
2. **Requisição → Negociação** (`automation.requisitionToNegotiation`): requisição em
   `orcamento_enviado`/`follow_up` → `negociacao`, audit `source: "lis_requisition"`. Em
   `novo_contato` só o selo "Pré-cadastro feito" (D-197, agora também para a origem `crm`); em
   `negociacao` fica. **Requisição sozinha nunca leva a `ganho`.** Requisição e pagamento juntos:
   vence o pagamento.
3. **Regras desligadas não movem nada**, em nenhuma origem. A origem `crm` perde o "requisição
   fecha como ganho sem olhar as Regras" da D-119.
4. **`perdido` não reabre.** Requisição **ou data de pagamento** nova numa proposta perdida grava
   o espelho e um audit `lis_reconcile_conflict` com `newValues: { lisBudgetNumber,
   lisRequisitionNumber, lisPaidOn }`, uma vez por fato. A proposta mostra o aviso "Conflito com
   o LIS" (`LisReferenceSection`, PAGES §6) e a atendente decide (reabrir segue a regra
   "Reabrir", D-192).
5. `markWonFromLis` sai; a conciliação chama só `applySystemTransition` (D-204 item 5).
   `SystemTransitionSource` perde `lis`: audits antigos podem ter esse valor, nenhum código grava
   mais.
6. **Analytics sem mudança de código:** `realized.wonFromLis` conta `ganho` com
   `lis_reconciled_at`, que agora só nasce de pagamento; `paidCount`/`paidValue` já eram por
   `lis_paid_on`. O funil passa a contar a proposta `crm` com requisição e sem pagamento em
   `negociacao`, não em `ganho`.
7. **Não é retroativo:** propostas já fechadas pela D-119 continuam `ganho`. A régua só age
   em proposta aberta, quando o orçamento volta numa ingestão ou o número é digitado (D-119 item 3).
**Limitação conhecida (herdada da D-197):** a proposta `crm` com pré-cadastro (requisição em
`novo_contato`) que a atendente move à mão para `orcamento_enviado` não vai a `negociacao` na
hora: só quando o orçamento mudar de novo no Bitlab, e normalmente o pagamento já leva a `ganho`.
O cartão `bitlab` não tem esse buraco porque o envio pelo cartão já decide (`bitlabSendTarget`,
D-200 item 5).
**Motivo:** pré-cadastro não é venda fechada: só é Ganho quando o paciente veio fazer o exame. A
D-119 inflava a conversão da origem `crm` do mesmo jeito que a D-204 corrigiu para o `bitlab`.
**Impacto:** `lis-reconcile.service.ts` (`applyLisFactsRule`, conflito de pagamento),
`proposal.service.ts` (sai `markWonFromLis`, `SystemTransitionSource`); frontend
`ProposalCard.tsx` (selo para qualquer origem), `LisReferenceSection.tsx` (selo `crm`, aviso de
conflito, toasts); BUSINESS_RULES §3, WORKFLOWS §4, SERVICES §4/§25, API_CONTRACTS §3, PAGES §5/§6.

## 2026-09-30 — Estorno volta na consulta incremental do Bitlab

### D-253: Sem releitura diária de 90 dias — o tique da sincronização do LIS é sempre incremental (CRMLAB-80)
**Contexto:** a D-189 criou a releitura diária dos últimos 90 dias (primeiro tique depois das 03:00
de Brasília) porque o filtro `tipoData=alteracao` do Bitlab não considerava a `DATA_ESTORNO`. Em
30/09/2026 o Bitlab respondeu por e-mail que passou a considerar. Validado no mesmo dia (consulta só
de leitura, hml, tenant `teste`), OR66760 / req. 01-205053: na janela `alteracao` 30/06/2026
12:00–23:59 voltam as 4 linhas — `ID_PAGAMENTO` 68642/68643 (pagas 07:44) como `ESTORNADO` com
`DATA_ESTORNO` 16:39:04/05, e 68675/68676 (16:39) como `ATIVO`, `marcaDagua` 16:39:44; na janela
00:00–11:59 o OR66760 não aparece mais (a linha estornada sai na janela do estorno). Para o
incremental (marca d'água → `dataInicio`) isso basta. Decisão do Michel em 30/09.
**Decisão:**
1. **Substitui os itens 1, 2 (releitura) e 3 da D-189.** `runForTenant` com `auto` (agendador) é
   sempre `incremental`. Sai `FULL_SCAN_HOUR`. Sem marca d'água (primeira carga) a janela
   incremental já começa em hoje − `LIS_SYNC_INITIAL_DAYS` às 00:00:00, como antes. O modo `full`
   continua no service, mas nenhuma rota nem o agendador o disparam hoje. "Sincronizar agora"
   continua incremental. A marca continua sem recuar em `finishRun`.
2. **`lis_sync_settings.last_full_scan_on` fica sem uso:** não é mais lida nem gravada, e
   `lastFullScanOn` sai de `LisIntegrationSettings` (API_CONTRACTS §10.3) e da tela Integração LIS.
   **A coluna fica no banco** — a migração destrutiva que a remove fica para depois (card próprio).
3. **Emenda à D-249 item 2:** a linha gravada pelo Bitlab no mesmo segundo da marca, depois da
   consulta anterior, não depende mais da releitura: a janela começa **na** marca (inclusiva),
   então ela volta — e entra pelo `ingestRows` idempotente — na primeira rodada em que a marca
   andar.
4. Os itens 4 e 5 da D-189 (planilha como plano B, desligada por padrão) continuam valendo.
**Motivo:** a releitura existia só para pegar o estorno. Com o Bitlab considerando a
`DATA_ESTORNO`, ela vira uma leitura de 90 dias por dia sem função, e ainda pegava estorno com no
máximo 90 dias; o incremental pega qualquer estorno.
**Impacto:** `lis-sync.service.ts` (`modeFor`, fim da rodada), `lis-sync-settings.repository.ts`
(view, `startRun`, `finishRun`), `shared/types/lis.types.ts`, `Settings/LisIntegration.tsx`;
testes `backend/tests/lis/lis-payments.spec.ts` e `LisIntegration.spec.tsx`; SERVICES §24,
BUSINESS_RULES §11.10, API_CONTRACTS §10.3, SCHEMA §`lis_sync_settings`, STATUS. **Deploy:** sem
migração e sem variável nova.

## 2026-10-02 — Alerta de tempo de resposta na lista de conversas (CRMLAB-84)

### D-254: Destacar o paciente que espera a atendente há X minutos úteis (só visual)
**Decisão (Michel, 02/10/2026):** o inverso do reingajamento (D-211). Nada é enviado: a lista do
Atendimento destaca em vermelho a conversa cujo paciente espera resposta.
1. **Regra** em `FunnelRules.responseAlert = { enabled, minutes }`, na página de Regras logo depois
   do reingajamento, salva pelo mesmo `PATCH /settings/funnel-rules`. Padrão **desligado** com
   15 min (laboratório que já usa não vê nada mudar); `minutes` inteiro de **1 a 1440**.
2. **Resposta da atendente** = mensagem `agent` com `automation` nulo, do CRM ou do celular — a
   mesma âncora do reingajamento (SCHEMA §33). Automática e de sistema **não** tiram do alerta.
3. **Início da espera: a PRIMEIRA mensagem do paciente depois da última resposta humana**
   (sem resposta nenhuma: a primeira do paciente). É o tempo real de espera: quem mandou três
   mensagens seguidas espera desde a primeira; usar a mais recente "zeraria" o relógio a cada
   insistência do paciente. A lista e o detalhe trazem `Conversation.awaitingReplySince`
   (opcional no tipo, o backend sempre manda), por `LEFT JOIN LATERAL` com o índice parcial
   `idx_messages_human_reply` (migração 046). `lastMessage.senderType` não bastava: a última
   mensagem pode ser automática ou de sistema depois da do paciente.
4. **Só horário comercial:** expediente de `tenant_settings.business_hours` (sem nenhum dia = sempre
   aberto, D-212 item 1), descontando feriados nacionais e de `tenant_holidays`. O relógio é do
   navegador, então o expediente e os feriados descem por um contrato novo e leve,
   `GET /settings/business-calendar` (API §6e), que **todo perfil** lê — a atendente não lê
   `/settings/channels`. Vêm só os feriados cadastrados de hoje − 14 dias a amanhã
   (`BUSINESS_CALENDAR_LOOKBACK_DAYS`); os nacionais o navegador calcula. Espera mais antiga que
   14 dias conta só os últimos 14 — já passa de qualquer limite (1440 min úteis cabem em 14 dias
   com 4 h de expediente por dia útil) e mantém o tique barato.
5. **Cálculo puro em `shared/`** (`businessMinutesBetween`, `responseAlertMinutes`,
   `response-alert.types.ts`), para o backend poder usar depois. `zonedToUtc` passou a ser
   exportada de `reengagement.types.ts`. Entra em alerta com `minutos úteis >= minutes`.
6. **Tela:** um nível só. Item com fundo `--color-chat-alert-bg`, faixa vermelha à esquerda e
   relógio com "há 23 min" (no lugar do "aguardando N"), recalculado a cada 30 s no relógio local,
   sem refazer a busca; some quando a atendente responde (o WS refaz a lista). Vermelho
   **literal** (`#c62828`, tokens novos `--color-chat-alert`/`-alert-bg`): "atrasado" não pode
   depender do acento do tema (um tema vermelho apagaria o sinal). Todas as atendentes veem, em
   todas as conversas que já veem.
7. ~~**Chip "Aguardando resposta N"** com contagem **no cliente**, sobre a página carregada (decisão
   do Michel; conversa fora da página não entra). Filtro independente, combina com "Minhas"/"Não
   atribuídas"; some com a regra desligada e na lista de encerradas.~~ — **retirado (Michel,
   25/10/2026, CRMLAB-119, D-283):** o alerta fica só no destaque de cada item.
8. **Fora:** conversa encerrada (`status = 'closed'`) — a conversa não tem estágio próprio; o
   "terminal" dela é o encerramento (D-174); som e notificação (já existem para mensagem nova,
   D-240/D-241).
**Motivo:** a equipe precisa ver de relance quem está esperando há mais tempo; o reingajamento
cobre o silêncio do paciente, este card cobre o da atendente.
**Impacto:** `shared/types/response-alert.types.ts` (novo), `funnel-rules.types.ts`,
`conversation.types.ts`, `reengagement.types.ts`; backend `conversation.repository.ts`,
`funnel-rules.service.ts`, `holiday.service.ts` (`calendar`), `holiday.routes.ts`
(`businessCalendarModule`), `http/modules.ts`, migração `046_messages_human_reply_index.sql`;
frontend `ConversationItem.tsx`, `Attendance/ConversationList.tsx`, `Attendance/index.tsx`,
`api/holidays.ts` (`useBusinessCalendar`), `api/query-keys.ts`, `Settings/ResponseAlertSection.tsx`,
`Settings/Rules.tsx`, `styles/tokens.css`, `tailwind.config.js`. BUSINESS_RULES, SERVICES §2/§26/§29,
API_CONTRACTS §2/§6c/§6e, PAGES §2/§21, COMPONENTS, DESIGN_TOKENS, SCHEMA §4.

## 2026-10-02 — Cadastro de médicos solicitantes (CRMLAB-86, épico CRMLAB-85 Visitação Médica)

### D-255: Médico solicitante vira cadastro do laboratório, com CRM opcional e único por (tenant, CRM, UF)
**Decisão (Michel, 02/10/2026; itens 7–9 decididos na implementação):**
1. **Tabela `doctors`** (migração 047, SCHEMA.md §35), isolada por tenant com a policy padrão no
   mesmo arquivo. Só o **nome** é obrigatório. Os demais campos do card são opcionais: CRM + UF,
   especialidade, clínica/consultório, endereço, telefone/WhatsApp, e-mail, secretária/contato,
   melhor dia e horário para visita (texto livre) e observações.
2. **CRM opcional, mas único quando preenchido:** índice único parcial
   `(tenant_id, crm, crm_uf) WHERE crm IS NOT NULL`. CRM vira só dígitos (até 10). Com CRM, a UF é
   obrigatória e tem de ser uma das 27, em maiúscula. A duplicidade conta médico **inativo**: o
   caminho é reativar. Erro próprio `409 DOCTOR_CRM_ALREADY_EXISTS` com `details.existingDoctor`
   (`id`, `name`, `isActive`), para a tela dizer quem já usa o número.
3. **Sem perfil novo:** todo papel de laboratório (atendente, gestor, admin) vê, cadastra, edita
   e inativa. O operador da plataforma fica de fora, como em toda rota de laboratório.
4. **Inativar em vez de apagar.** `POST /doctors/:id/inactivate|reactivate`, idempotentes; sem
   `DELETE`. A agenda de visitas vai referenciar o médico.
5. **Responsável pela carteira:** opcional, FK para `users`. Tem de ser usuário **ativo** do
   **mesmo** laboratório, de qualquer papel. Senão `VALIDATION_ERROR` em `responsibleId`.
6. **A proposta não muda:** `proposals.requesting_doctor` continua texto livre.
7. **Audit log** `create_doctor`, `update_doctor` (só o diff), `inactivate_doctor`,
   `reactivate_doctor`, todos com `entityType: "doctor"`.
8. **Normalização em `shared/`:** `normalizeCrm`, `normalizeUf`, `isBrazilUf` e `BRAZIL_UFS`
   ficam em `shared/types/doctor.types.ts`. O formulário e o servidor usam as mesmas funções. O
   schema zod fica na rota, como em todo módulo (o `shared/` não depende de zod). O par CRM/UF é
   validado no service, porque no PATCH depende do que já está gravado.
9. **O responsável só é revalidado quando muda.** Se ele for desativado depois, o médico continua
   editável sem trocar a carteira. A tela mostra "Nome (inativo)" no seletor. A lista de
   responsáveis vem de `GET /conversations/assignees` (ativos, qualquer papel), porque
   `GET /users` é só do admin.
**Menu:** grupo novo **"Visitação Médica"** na Sidebar, entre Comunicação e Gestão, com "Médicos"
(`/visitation/doctors`). A Agenda (`/visitation/agenda`) entra no mesmo grupo depois.
**Motivo:** a visitação médica precisa de uma carteira de médicos por laboratório antes da agenda,
do check-in/out e da linha do tempo. CRM único evita dois cadastros do mesmo médico. Ser opcional
deixa cadastrar quem ainda não tem o número à mão.
**Impacto:** `backend/migrations/047_doctors.sql`; `doctor.repository.ts`, `doctor.service.ts`,
`doctor.routes.ts`, `http/modules.ts`, `http/errors.ts`; `shared/types/doctor.types.ts`,
`api.types.ts` (`DOCTOR_CRM_ALREADY_EXISTS`); frontend `api/doctors.ts`, `query-keys.ts`,
`route-config.ts` (grupo `visitacao`), `NavGlyph.tsx`, `routes/index.tsx`,
`pages/Visitation/Doctors.tsx`; testes `tests/doctors/doctors.spec.ts`, inventário de
`route-tenant-isolation.spec.ts` (82 → 88 rotas), `Doctors.spec.tsx`, `route-config.spec.ts`.
SCHEMA §35, API_CONTRACTS §13, API_ERRORS, SERVICES §30, BUSINESS_RULES §12, PAGES §22,
COMPONENTS (ordem dos grupos).

## 2026-10-03 — Agenda de visitas a médicos (CRMLAB-87, épico CRMLAB-85 Visitação Médica)

### D-256: Visita agendada a médico, com reagendamento na mesma visita e motivo obrigatório ao encerrar
**Decisão (Michel no épico, 02/10/2026; itens 2, 3, 6, 7 e 8 decididos na implementação e
avisados no card):**
1. **Tabelas `doctor_visits` e `doctor_visit_reschedules`** (migração 048, SCHEMA.md §36), as duas
   isoladas por tenant com a policy padrão no mesmo arquivo. A visita tem médico (do cadastro da
   D-255), responsável (qualquer usuário ativo do laboratório), data/hora prevista, tipo
   (`presencial | online | telefone | evento`) e objetivo/pauta.
2. **Status `agendada → realizada | cancelada | nao_recebeu`.** Neste card a visita só sai de
   `agendada` por **cancelar** ou **"médico não recebeu"**. `realizada` nasce do check-in/out
   (card [C]); nenhuma rota deste card grava `realizada`.
3. **Visita encerrada é somente leitura.** Editar, reagendar ou encerrar visita que não está
   `agendada` → `409 VISIT_ALREADY_CLOSED` (`details.status`). Repetir o **mesmo** encerramento é
   idempotente (200, sem novo audit, motivo original mantido). As escritas levam
   `AND status = 'agendada'` no `WHERE`, então uma corrida com cancelar não edita visita encerrada.
4. **Reagendar = mudar a data/hora da MESMA visita** (resposta 6A) e gravar uma linha no histórico
   (data antiga, data nova, motivo opcional, quem, quando). Não existe status "reagendada". A
   mesma data/hora é no-op (200, sem histórico nem audit). A data não muda pelo `PATCH`.
5. **Motivo obrigatório** ao cancelar e em "médico não recebeu" (aprovado pelo Michel em 02/10),
   até 500 caracteres. O banco também recusa (`CHECK`).
6. **Médico ativo e responsável ativo do mesmo laboratório**, validados **só quando mudam** (como
   a D-255 item 9). Uma visita cujo médico foi inativado depois continua editável sem trocar o
   médico. Senão `VALIDATION_ERROR` em `doctorId` / `responsibleId`.
7. **Data no passado é aceita** (lançar uma visita que já aconteceu). Horário sempre com fuso no
   fio (`Z` ou `-03:00`); sem fuso → 400.
8. **Listagem por período, sem paginação:** `GET /visits?from&to` (`[from, to)`, no máximo 62 dias),
   com filtros de médico, responsável e status, em ordem de data. Teto de 500 visitas por resposta
   (`truncated: true` acima disso). A agenda pede sempre uma semana.
9. **Todos veem e mexem em todas as visitas** (resposta 2A). Sem perfil novo; o operador da
   plataforma fica de fora.
10. **Audit log** `create_visit`, `update_visit` (só o diff), `reschedule_visit`, `cancel_visit`,
    `visit_not_received`, todos com `entityType: "visit"`.
**Tela:** item "Agenda" (`/visitation/agenda`) no grupo Visitação Médica, antes de "Médicos".
Visão **Semana** (grade 07h–20h × seg–dom no fuso do navegador; clicar no horário agenda) e
**Lista** (a mesma semana, agrupada por dia). No celular a Lista abre por padrão. O seletor de
médico traz os 100 primeiros ativos por nome (teto de `GET /doctors`); laboratório com mais que
isso vai precisar de busca no seletor num card seguinte.
**Motivo:** a equipe precisa planejar as visitas da semana antes do check-in/out e da linha do
tempo do médico (cards [C] e [D]).
**Impacto:** `backend/migrations/048_doctor_visits.sql`; `visit.repository.ts`, `visit.service.ts`,
`visit.routes.ts`, `http/modules.ts`, `http/errors.ts`; `shared/types/visit.types.ts`,
`api.types.ts` (`VISIT_ALREADY_CLOSED`); frontend `api/visits.ts`, `query-keys.ts`,
`route-config.ts`, `NavGlyph.tsx`, `routes/index.tsx`, `pages/Visitation/Agenda.tsx`,
`pages/Visitation/agenda-dates.ts`; testes `tests/visits/visits.spec.ts`, inventário de
`route-tenant-isolation.spec.ts` (88 → 95 rotas), `Agenda.spec.tsx`, `route-config.spec.ts`.
SCHEMA §36, API_CONTRACTS §14, API_ERRORS, SERVICES §31, BUSINESS_RULES §13, PAGES §23.

## 2026-10-03 — Relatório de tempo de resposta no WhatsApp (CRMLAB-83)

### D-257: Tempo de resposta por bloco do paciente, em minutos úteis, atribuído a quem respondeu
**Decisão (Michel, 03/10/2026; itens 5–10 decididos na implementação):**
1. **Só horário comercial:** conta só os minutos dentro de `tenant_settings.business_hours`
   (`readBusinessHours`, sem nenhum dia = sempre aberto, D-212 item 1), descontando feriados
   nacionais e de `tenant_holidays`. É o mesmo `businessMinutesBetween` do alerta (D-254), rodando
   no backend.
2. **Atribuição a quem respondeu** (`messages.sender_id`), não à dona da conversa. Resposta pelo
   celular do laboratório (`agent` sem `sender_id`, D-173) vira a linha **"Celular"**
   (`responderId: "phone"`).
3. **Resposta = mensagem humana:** `sender_type = 'agent'` e `automation` nulo, do CRM ou do
   celular — a âncora da D-211/D-254. Automática e de sistema **não** respondem nem encerram a
   espera.
4. **Exportação Excel** no cliente (`xlsx`), como a de comissões (D-123): mesmo relatório da tela,
   sem segundo fetch. Abas "Ranking" (com TOTAL), "Por dia" (do recorte escolhido) e "Sem resposta".
5. **Bloco:** mensagens seguidas do paciente. A espera começa na **primeira** do bloco (como o
   `awaitingReplySince`) e termina na próxima resposta humana. Cada bloco é uma medida.
6. **Encerrar fecha o bloco sem resposta:** a mensagem de sistema "Atendimento encerrado por X"
   (D-174) é fronteira. Sem isso, o "obrigado" que o paciente manda antes de a atendente encerrar
   ganharia como resposta a da próxima conversa, semanas depois. Bloco sem resposta não tem
   atendente: entra só no total, separado em **aguardando** e **encerrado sem resposta**, mais o
   número de conversas com algum bloco sem resposta. Conversa encerrada antes da D-174 (sem o
   evento) conta como encerrada pelo status.
7. **Primeira resposta** = blocos que **abrem** o atendimento: o primeiro da conversa ou o primeiro
   depois de um encerramento (conversa que voltou). Reabrir pela atendente e já escrever não abre:
   quem começou foi o laboratório.
8. **Período em datas locais** do fuso do expediente, de até **93 dias**
   (`RESPONSE_TIME_MAX_PERIOD_DAYS`; acima → `VALIDATION_ERROR` em `endDate`). Padrão: os últimos
   30 dias, como o resto do Analytics. O bloco pertence ao dia em que **começou**; a resposta pode
   vir depois do fim do período. Bloco começado antes do período não entra, mesmo que o paciente
   continue escrevendo dentro dele.
9. **Números:** média e mediana com 1 casa (mediana de quantidade par = média dos dois do meio);
   faixas inclusivas em minutos inteiros: até 5, 6–15, 16–60, acima de 60. Ranking pela mediana
   (menor primeiro), desempate por quantidade respondida.
10. **Quem vê:** gestor e admin, como `GET /analytics/team`. A tela é uma aba nova
    ("Tempo de resposta") de `/analytics`, que a atendente não vê. O filtro de atendente é local:
    o relatório já traz cada linha completa, com o dia a dia.
**Como calcula:** uma query só, com função de janela sobre a sequência P/R/C (paciente, resposta
humana, encerramento) das conversas com mensagem do paciente no período; os minutos úteis são
aplicados em TS. Índice parcial novo `idx_messages_patient_tenant_created` (migração 049). Medido
num Postgres 16 com 2,9 milhões de mensagens (36 mil conversas por laboratório em 92 dias, 252 mil
blocos): 3,5 s para 93 dias e 1,3 s para 31 dias, só a query. `zonedToUtc` e `isHoliday` ganharam
cache (puros), o que corta ~3× o tempo em TS. Sem cache no servidor: há blocos "aguardando", que
mudam a cada resposta.
**Motivo:** o gestor quer ver quanto as atendentes demoram para responder no WhatsApp, com a mesma
régua do alerta (D-254), para o número da tela e o vermelho da lista contarem a mesma história.
**Impacto:** `backend/migrations/049_messages_patient_period_index.sql`;
`shared/types/response-time.types.ts` (novo), `reengagement.types.ts` (cache);
`response-time.repository.ts`, `response-time.service.ts` (novos), `analytics.routes.ts`;
frontend `api/analytics.ts`, `api/query-keys.ts`, `lib/format.ts` (`formatMinutes`),
`lib/excel/response-time-report.ts`, `components/analytics/ResponseTimeSection.tsx`,
`ResponseTimeDailyChart.tsx`, `MetricTile.tsx` (variante `minutes`), `pages/Analytics.tsx`;
testes `tests/analytics/response-time.spec.ts`, inventário de `route-tenant-isolation.spec.ts`
(88 → 89 rotas), `ResponseTimeSection.spec.tsx`, `Analytics.spec.tsx`, `format.spec.ts`.
SCHEMA §4, API_CONTRACTS §5, SERVICES §9, BUSINESS_RULES §3, PAGES §8.

## 2026-10-03 — Registro da visita: check-in/out, relato, anexos e próximo passo (CRMLAB-88, épico CRMLAB-85 Visitação Médica)

### D-258: Check-out marca a visita como realizada; relato, retorno e anexos na própria visita
**Decisão (Michel no épico e no card, 02–03/10/2026; itens 3, 4, 6, 7 e 9 decididos na
implementação e avisados no card):**
1. **Check-in ("Cheguei") e check-out ("Saí")** gravam a hora **do servidor** e quem tocou
   (`check_in_at/_by`, `check_out_at/_by` em `doctor_visits`, migração 050, SCHEMA §37). **Sem GPS**
   (resposta 4A). A duração não vai no fio: `visitDurationMinutes` em `shared/` calcula dos dois.
2. **O check-out marca `realizada`** (D-256 item 2 deixou o status para cá), no mesmo `UPDATE`,
   com `status_changed_at/_by`. Check-out sem check-in → `409 VISIT_NOT_CHECKED_IN`. Check-in em
   `cancelada`/`nao_recebeu` → `409 VISIT_ALREADY_CLOSED`. O banco também garante: `realizada`
   exige `check_out_at`, e o check-out exige check-in e não vem antes dele (`CHECK`).
3. **Repetir é idempotente:** o segundo check-in ou check-out devolve 200 com a hora original e sem
   novo audit. O toque duplo no celular, ou dois aparelhos, não sobrescreve a hora real.
4. **Depois do check-in a visita não reagenda** (`409 VISIT_ALREADY_CHECKED_IN`): a data prevista
   passa a ser histórico do que aconteceu. Ainda dá para **editar, cancelar ou marcar "médico não
   recebeu"** (cheguei e o médico não atendeu). O check-in continua gravado.
5. **Relato** em três textos opcionais (o que foi apresentado, feedback do médico, objeções; até
   4000 cada) e **próximo passo** como uma data (`next_visit_date DATE`), por
   `PATCH /visits/:id/report`. O retorno só **sugere**: a tela abre "Nova visita" já preenchida, e
   nada é criado sozinho.
6. **Relato, próximo passo e anexos valem em `agendada` e `realizada`** (`isVisitRecordEditable`).
   O relato costuma ser escrito depois do "Saí", então a regra "encerrada é só leitura" da D-256
   item 3 continua valendo só para `cancelada`/`nao_recebeu`. Baixar anexo vale em qualquer status.
7. **Anexos** em tabela própria (`doctor_visit_attachments`), com o arquivo no mesmo volume da mídia
   (`MEDIA_DIR`, `lib/media-storage.ts`, id da linha como nome). Só **imagem e PDF** da allow-list
   do CRMLAB-31 (`isVisitAttachmentMimeType`), o mesmo sniff de `resolveStoredMimeType` e o mesmo
   teto de 15 MiB (`MAX_MEDIA_BYTES`). Na saída, rebaixar para `octet-stream` em silêncio esconderia
   o erro de quem está na tela, então conteúdo divergente é `VALIDATION_ERROR`, como no anexo da
   atendente (revisão do PR #43). O download repete os cabeçalhos de `GET /media/:id`
   (`servedMimeType`, `nosniff`, `inline` só para imagem). No máximo **20 por visita**
   (`VISIT_ATTACHMENTS_MAX`), para uma visita não virar depósito de arquivos.
8. **Qualquer usuário do laboratório exclui anexo** (resposta 7). Excluir apaga a linha e o arquivo
   (arquivo já ausente não é erro), e o audit guarda nome, tipo e tamanho.
9. **Rotas próprias, não o `PATCH /visits/:id`:** check-in/out, relato e anexos têm regras de status
   diferentes da edição (que só vale em `agendada`). Seis rotas novas, todas no inventário de
   isolamento (96 → 102). O anexo criado volta cru (201, D-070); o resto devolve `VisitDetail`.
10. **Audit log** `check_in_visit`, `check_out_visit`, `update_visit_report` (só o diff),
    `add_visit_attachment`, `delete_visit_attachment`, todos com `entityType: "visit"` (resposta 9).
**Tela:** no `Modal` "Visita" da Agenda, o bloco "Registro" com um botão primário de largura total
no celular ([Cheguei] → [Saí]), a duração, o relato com a data de retorno e [Agendar retorno], e os
anexos ([Anexar arquivo], [Baixar], [Excluir]). PAGES §23.
**Motivo:** a visitadora registra a visita na rua, pelo celular, e o gestor precisa saber se a
visita aconteceu, quanto durou e o que o médico disse, antes da linha do tempo do médico (card [D]).
**Impacto:** `backend/migrations/050_doctor_visit_record.sql`; `visit.repository.ts`,
`visit.service.ts`, `visit.routes.ts`, `media.routes.ts` (`dispositionFor` exportada),
`lib/media-storage.ts` (`deleteMediaFile`), `http/errors.ts`; `shared/types/visit.types.ts`,
`api.types.ts` (`VISIT_NOT_CHECKED_IN`, `VISIT_ALREADY_CHECKED_IN`); frontend `api/visits.ts`,
`pages/Visitation/Agenda.tsx`, `pages/Visitation/VisitRecord.tsx` (novo); testes
`tests/visits/visit-record.spec.ts`, inventário de `route-tenant-isolation.spec.ts` (96 → 102
rotas), `VisitRecord.spec.tsx`, `tests/visits/visit-types.spec.ts`. SCHEMA §37, API_CONTRACTS §14,
API_ERRORS, SERVICES §31, BUSINESS_RULES §14, PAGES §23.

## 2026-10-04 — Alerta de paciente sem resposta: encerrar zera a espera (CRMLAB-90)

### D-259: O encerramento também é fronteira do alerta (emenda à D-254, alinhando com a D-257)
**Decisão (Michel, 03/10/2026, no card; itens 3–4 decididos na implementação):**
1. **Emenda ao item 3 da D-254:** a espera do alerta (`Conversation.awaitingReplySince`) começa
   na primeira mensagem do paciente depois da **mais recente** entre (a) a última resposta humana
   (`agent` com `automation` nulo) e (b) o último **encerramento** — a mensagem de sistema
   "Atendimento encerrado por X" (D-174 item 2). É exatamente a fronteira `C` do relatório de tempo
   de resposta (D-257 item 6), com o mesmo critério de texto (`content LIKE 'Atendimento
   encerrado%'`). Sem isso, o "obrigado" que o paciente manda antes de a atendente encerrar fazia a
   conversa reaberta dias depois já nascer vermelha, com a espera contada desde o "obrigado".
2. **Continua igual:** automática e sistema **que não seja encerramento** não tiram do alerta; a
   resposta humana tira; conversa encerrada não espera (`null`).
3. **Fallback da conversa encerrada antes da D-174** (sem o evento): no relatório ele vale só
   quando a conversa **está** `closed` (`e.kind IS NULL AND c.status = 'closed'`). O alerta já
   devolve `null` para toda conversa encerrada, então o comportamento é o mesmo sem regra extra.
   Conversa encerrada antes da D-174 e **reaberta** não tem como ser reconhecida (não há registro
   do encerramento) — nem no relatório, nem aqui.
4. **Índice:** a 046 continua servindo para a última resposta humana. O último encerramento por
   conversa sai de um índice parcial novo, `idx_messages_closed_event` (migração **051**), com o
   predicado repetido literalmente na consulta — sem ele, achar o encerramento varreria a conversa
   inteira pelo índice geral. A fronteira é o `GREATEST` das duas subconsultas (cada uma na
   primeira entrada do próprio índice; `GREATEST` ignora `NULL`).
**Motivo:** o número do relatório e o vermelho da lista precisam contar a mesma história (D-257).
**Impacto:** `backend/migrations/051_messages_closed_event_index.sql`;
`conversation.repository.ts` (`AWAITING_REPLY_LATERAL`); teste
`tests/conversations/awaiting-reply.spec.ts`. SCHEMA §4, API_CONTRACTS §2, SERVICES §2,
BUSINESS_RULES (alerta de tempo de resposta).

### D-260: Cada estágio do pipeline tem cor própria, fixa para todo tenant
**Decisão (Michel, 04/10/2026, no card CRMLAB-91 — a gestora achou o kanban "tudo muito parecido"):**
1. Seis matizes **literais** `--color-stage-*` (azul, violeta, petróleo, âmbar, verde, vermelho, na
   ordem do funil), iguais para todo tenant. Exceção consciente à D-250 ("só accent/accent-2"), no
   mesmo espírito do alerta do chat (D-254): é significado, não marca do laboratório. Ganho verde e
   perdido vermelho são convenção que ninguém precisa aprender.
2. Aplicação sutil: coluna com fundo 7% + faixa de 4px no topo; título com ponto e texto `-ink`;
   contagem em pílula `-soft`; cartão branco com borda esquerda na cor; o selo de estágio do cartão
   troca o `Chip` (que deixava os quatro estágios abertos iguais, em cinza) por uma pílula na cor do
   estágio — inclusive na visão em lista e nas propostas do paciente, que reusam o cartão.
3. Texto sempre no degrau `-ink` (≥ 4,5:1); matiz cheio só em elemento não textual. O realce de drop
   continua na cor do tema (`ring-accent`), para "solte aqui" não se confundir com "que estágio é".
**Motivo:** reconhecer o estágio de longe, sem ler o título; continuar legível e sem brigar com o tema.
**Impacto:** `tokens.css`, `tailwind.config.js`, `proposal/stageTone.ts` (novo), `StageColumn.tsx`,
`ProposalCard.tsx`; testes `StageColumn.spec.tsx` (novo) e `ProposalCard.spec.tsx`. DESIGN_TOKENS
("Cores dos estágios do pipeline"), COMPONENTS (ProposalCard, StageColumn).

## 2026-10-04 — Linha do tempo do médico (CRMLAB-89, épico CRMLAB-85 Visitação Médica)

### D-261: Ficha do médico com a linha do tempo de visitas e registros lançados à mão
**Decisão (Michel no épico, 02/10/2026, e no resumo aprovado em 04/10/2026; itens 3, 4, 6 e 7
decididos na implementação):**
1. **Ficha própria** em `/visitation/doctors/:id`, aberta pelo nome na lista de Médicos (antes só
   havia o modal de edição). Os dados do cadastro ficam no topo, com [Editar] reaproveitando o
   `DoctorModal`, e a linha do tempo embaixo.
2. **O que entra na linha do tempo** (resposta 8): as **visitas** do médico, em qualquer status, e
   os **registros manuais** (ligação, e-mail, WhatsApp) da tabela nova `doctor_interactions`
   (migração 052, SCHEMA §38). As duas fontes se juntam **na leitura** (`UNION ALL`), sem copiar
   visita. As conversas do WhatsApp do CRM **não** entram: não existe ligação conversa ↔ médico.
3. **Posição da visita = check-in**, ou a data prevista se não houve check-in. É o que aconteceu;
   uma visita agendada no futuro aparece no topo como "Agendada".
4. **Paginação por cursor**, não por página: `(sort_at, id)` do último item, opaco
   (`base64url`). Um registro lançado enquanto alguém lê não desloca a página seguinte, que é o
   defeito do `OFFSET`. O `sort_at` é truncado em milissegundos, a precisão do ISO que volta no
   cursor. A tela usa [Carregar mais] (`useInfiniteQuery`).
5. **Excluir apaga a linha de verdade.** Não fica "excluído" na linha do tempo; o rastro (tipo,
   data, descrição, quem apagou) fica no audit `delete_doctor_interaction` (resposta 9). Decisão
   avisada no resumo aprovado.
6. **Data do registro até 5 min no futuro** (`DOCTOR_INTERACTION_FUTURE_TOLERANCE_MS`): é um
   registro do que já aconteceu, e a folga cobre o relógio do celular. Descrição obrigatória,
   aparada, até 2000.
7. **Médico inativo também recebe registro.** Diferente da visita nova (D-256 exige médico ativo):
   a linha do tempo é histórico, e o contato com um médico inativo aconteceu do mesmo jeito.
8. **Todo papel do laboratório** vê, lança, edita e exclui qualquer registro (resposta 2A). O
   registro guarda quem lançou e quem editou por último.
9. **Rotas no `doctorModule`**, em `/doctors/:id/...`: `GET timeline`, `POST interactions`,
   `PATCH|DELETE interactions/:interactionId`. Registro de **outro médico** no caminho → 404, como
   o de outro tenant. Quatro rotas novas no inventário de isolamento (102 → 106).
10. **[Abrir visita]** leva a `/visitation/agenda?visit=<id>`, e a Agenda abre o `Modal` "Visita"
    direto. Fechar limpa o parâmetro.
**Motivo:** fecha o MVP do épico CRMLAB-85: o gestor vê numa tela só tudo o que a equipe fez com
cada médico (visitas e contatos), com autor e data, como o painel "Atividades" da referência.
**Impacto:** `backend/migrations/052_doctor_interactions.sql`; `doctor-interaction.repository.ts`,
`doctor-interaction.service.ts` (novos), `doctor.routes.ts`; `shared/types/doctor-timeline.types.ts`
(novo); frontend `api/doctors.ts`, `api/query-keys.ts`, `pages/Visitation/DoctorProfile.tsx`
(novo), `Doctors.tsx` (link e `DoctorModal` exportado), `Agenda.tsx` (`?visit=`),
`routes/route-config.ts`, `routes/index.tsx`; testes `tests/doctors/doctor-timeline.spec.ts`,
inventário de `route-tenant-isolation.spec.ts` (102 → 106 rotas), `DoctorProfile.spec.tsx`,
`Agenda.spec.tsx`, `Doctors.spec.tsx`. SCHEMA §38, API_CONTRACTS §13, SERVICES §32,
BUSINESS_RULES §15, PAGES §22b e §23.

### D-262: Agenda de visitas repaginada pelo design system, ajustada às regras da visita
**Decisão (Michel, 04/10/2026: design system "Agenda de Visitas" enviado e ajustes A1–A14 do
CRMLAB-92 aprovados):**
1. **Status são os 4 do sistema** (agendada, realizada, cancelada, "médico não recebeu"). O
   "Confirmada" do documento não existe e não foi criado; "não recebeu" ganhou o âmbar.
2. **Bloco de 1 hora fixa.** A visita só tem a hora prevista (`scheduledAt`), sem fim nem duração.
   A densidade por duração do documento não se aplica; a duração real aparece no detalhe depois
   do check-in/out. Duração prevista é outro card.
3. **Sem "Marcar como realizada".** Realizada só nasce do [Saí] (D-258). O painel mostra as ações
   do estado: [Cheguei] → [Saí], [Reagendar] (só antes do check-in), [Cancelar] e "Médico não
   recebeu" (com motivo, no `Modal` da ação).
4. **Filtros na tela.** A semana vem inteira do `GET /visits` e os filtros (status em
   multisseleção, responsável, médico) e as contagens saem dela. A API filtra um status só, e as
   contagens dos chips precisam da semana toda. O teto de 500 e o aviso `truncated` continuam.
5. **"Local" = clínica do cadastro do médico.** `VisitDoctor` ganhou `clinic` (sem migração: já
   existe em `doctors`). Sem clínica, mostra o tipo da visita.
6. **Cores:** a marca continua sendo o accent do tenant; os neutros e as cores de status são
   literais (`--color-agenda-*`, `--color-visit-*`), porque os `neutral-*` tingidos apagavam a
   grade. Avatares fora dos matizes de status.
7. **Coluna de resumo só a partir de 1280px.** Abaixo disso o clique abre o `Modal` "Visita" que já
   existia (check-in/out, relato, anexos, histórico), que também é o detalhe do celular. O celular
   ganhou a visão por dia no lugar da Lista.
8. **`?visit=<id>`** (CRMLAB-89) seleciona a visita na coluna e leva a grade até a semana dela;
   sem a coluna, abre o `Modal` como antes.
**Motivo:** a grade antiga sumia no tema do tenant (linhas `neutral-200` sobre `surface` tingido),
sem cor por status nem separação entre dias e horas. O design system pedido pelo Michel resolve a
leitura; os ajustes mantêm as regras de D-256/D-258.
**Impacto:** `frontend/src/pages/Visitation/` (`Agenda.tsx` reescrito; `AgendaWeek.tsx`,
`AgendaList.tsx`, `AgendaRail.tsx`, `AgendaMobile.tsx`, `agenda-ui.tsx` novos; `agenda-dates.ts`;
`VisitRecord.tsx` exporta `useVisitCheck`); `styles/tokens.css`, `tailwind.config.js`,
`components/shared/Avatar.tsx` (`style`); `shared/types/visit.types.ts` (`VisitDoctor.clinic`),
`backend/src/repositories/visit.repository.ts`; testes `Agenda.spec.tsx`, `VisitRecord.spec.tsx`,
`agenda-ui.spec.tsx` (novo), `tests/visits/visits.spec.ts`. PAGES §23, DESIGN_TOKENS, API_CONTRACTS §14.

## 2026-10-06 — Participantes da conversa (CRMLAB-93)

### D-263: Participante na conversa — chamar uma colega sem transferir o atendimento
**Decisão (Michel, 05–06/10/2026, respostas 1A, 2A, 4A, 5A e a regra nova do item 3; itens 8 e 9
decididos na implementação):**
1. **Participante** é um usuário ativo do laboratório chamado para dentro de uma conversa
   (`conversation_participants`). A dona continua sendo `conversations.assigned_to`. A
   participante **vê** a conversa (lista, detalhe, busca, envio, orçamento pelo cartão) mesmo sendo
   atendente, e a conversa aparece no chip **"Participando"** (`scope=participating`). Responder
   **não transfere** (como a D-215).
2. **Quem adiciona e quem remove:** a dona, gestor ou admin (`FORBIDDEN` para os outros). A
   **participante pode sair sozinha** ("Sair da conversa"). Conversa da **fila livre não aceita
   participante** (`CONFLICT`, `reason: "unassigned"`): alguém assume antes. A dona e quem já
   participa não entram de novo (no-op). Conversa encerrada não aceita (`reason: "closed"`).
3. **Encerrar exige transferir antes.** Enquanto houver participante, **ninguém encerra** a
   conversa (`CONFLICT`, `reason: "has_participants"`): a dona transfere para a participante, que
   vira a responsável dali em diante e **sai da lista** de participantes. A antiga dona **sai da
   conversa** (não vira participante). As outras participantes continuam. Sem participante, o
   encerrar é o da D-174.
4. **Aviso para quem foi adicionada:** som + notificação do navegador "Você foi adicionada à
   conversa" (título = nome do paciente, sem conteúdo — D-240). Daí em diante, enquanto for
   participante, a conversa entra na fila do aviso da D-241: mensagens novas do paciente avisam
   e contam no "(N)" do título.
5. **Nome em negrito no WhatsApp:** mensagem de participante sai para o paciente com
   `*Nome do cadastro*` na primeira linha e o texto embaixo — texto, resposta rápida, legenda de
   imagem/documento (sem legenda, a legenda vira só o nome) e o orçamento pelo cartão. Áudio,
   recado de voz e figurinha saem sem nome. **A bolha do CRM guarda o texto sem o prefixo** (a
   bolha já mostra quem enviou). Mensagem da dona, e de gestor que responde sem ser participante,
   segue como hoje.
6. **Tempo de resposta (D-257):** resposta de participante conta para a **dona no momento da
   resposta**, gravada em `messages.attributed_to`. Transferência posterior não muda o relatório.
   Gestor que responde sem ser participante continua contando para ele mesmo (D-257 item 2).
7. **Rastro:** mensagem de sistema "A adicionou B à conversa", "A removeu B da conversa" e
   "B saiu da conversa", e audit log `add_conversation_participant` /
   `remove_conversation_participant`.
8. **Devolver para a fila** com participante também é recusado (`reason: "has_participants"`),
   pelo mesmo motivo do item 2: fila livre não tem participante.
9. **Transferir para quem não é participante** mantém as participantes; quem participava e vira
   dona sai da lista. A participante (que não é dona) não transfere, como hoje.
**Motivo:** a atendente precisa chamar a gestora (desconto, dúvida, reclamação) sem perder a posse
do atendimento. Gestor já enxergava tudo, mas não ficava sabendo que foi chamado, e atendente não
via a conversa da colega.
**Impacto:** migração `053_conversation_participants.sql`; `shared/types/conversation.types.ts`
(`ConversationParticipant`, `Conversation.participants`, `scope=participating`,
`counts.participating`); `conversation.repository.ts`, `conversation.service.ts`,
`conversation.routes.ts` (3 rotas), `message.service.ts`, `message.repository.ts`,
`proposal.service.ts`, `response-time.repository.ts`; frontend `api/conversations.ts`,
`ConversationPanel.tsx` (menu "Participantes"), `ConversationList.tsx` (chip),
`pages/Attendance/index.tsx`, `hooks/useNewMessageAlerts.ts`. SCHEMA §39, API_CONTRACTS §2,
BUSINESS_RULES §16.

## 2026-10-09 — Mensagem fora do horário e boas-vindas (CRMLAB-94)

### D-264: Resposta automática fora do horário (e boas-vindas) disparada pela mensagem do paciente
**Contexto:** Configurações → Canais grava `autoMessages.offHours` e `autoMessages.greeting` em
`tenant_settings` desde a Onda 6 (D-065), mas **nenhum serviço enviava** — conferido em
09/10/2026: só `channel-settings.service.ts`/`.repository.ts` e os seeds tocavam nas colunas.
**Decisão (implementação; regras de negócio do card CRMLAB-94, padrões conservadores onde o card
não disse):**
1. **Gatilho:** a mensagem **nova** do paciente. `MessageService.createFromPatient`, depois do
   INSERT que deu certo (reentrega deduplicada não dispara), chama
   `AutoReplyService.afterPatientMessage` **sem `await`** (fire-and-forget, mesmo padrão do
   e-mail do `AuthService`, D-172). O serviço **nunca lança**: qualquer erro vira `warn`
   `auto_reply.failed`. Assim o processamento da mensagem recebida e o `200` do webhook não
   dependem do envio. **Por que não o tique do motor de tempo (D-211):** a resposta tem de sair
   na hora, e o tique roda a cada `FUNNEL_TIMER_INTERVAL_MS` (e pode estar desligado); o gatilho
   já existe e não exige varrer conversas.
2. **Laboratório fechado** = há horário configurado (`tenant_settings.business_hours`) **e** o
   instante da mensagem está fora da faixa do dia **ou** cai em feriado (nacional, com Carnaval e
   Corpus Christi, ou de `tenant_holidays`) — a mesma régua do reingajamento (`nextOpening`,
   `isHoliday`, `localDateOf`; D-212/D-213). **Sem nenhum dia configurado = sempre aberto**
   (D-212 item 1), **inclusive em feriado** — padrão conservador: sem expediente cadastrado o CRM
   não presume que o laboratório fecha.
3. **Período fechado = o instante da reabertura** (`offHoursReopening` em `shared/`): o primeiro
   instante `>=` a mensagem em que o laboratório está aberto e não é feriado. Todas as mensagens
   da mesma noite (ou do fim de semana, ou do feriado emendado) têm a mesma reabertura → **uma
   resposta por período por conversa**. A busca vai até 31 dias; não achou reabertura → não envia.
4. **Trava no banco:** tabela `conversation_auto_replies` (migração 054), uma linha por resposta
   decidida, gravada **antes** do envio (reserva, como D-211 item 3). Índices únicos parciais:
   `(conversation_id, reopens_at)` para `offhours` e `(conversation_id)` para `greeting`. Webhooks
   concorrentes caem no `ON CONFLICT DO NOTHING`; se o processo cair entre a linha e o envio, o
   paciente fica sem a mensagem, nunca com duas. Falha do canal: linha `failed`, mensagem
   `failed`, `warn` `auto_reply.failed`. **Não há nova tentativa.**
5. **Só canal que envia:** WhatsApp ativo **em `qr`** (D-214, `isQrWhatsAppActive`) e conversa
   `active` de `whatsapp`. API oficial da Meta não entra (mesma condição do reingajamento).
6. **Marcada como automática:** `messages.automation = 'offhours' | 'greeting'` (CHECK ampliado
   na 054), `sender_id` nulo, "Mensagem automática" na tela — pelo mesmo
   `MessageService.createAutomated` do reingajamento, que passou a receber o tipo. Não assume a
   conversa, não é resposta da atendente no alerta (D-254) nem no relatório de tempo de resposta
   (D-257) e não vira âncora do reingajamento: todos filtram `automation IS NULL`.
7. **Boas-vindas (`greeting`) entra junto**, porque é o mesmo gatilho e a mesma trava: sai
   quando a mensagem do paciente é a **primeira mensagem da conversa** (nenhuma outra, de
   qualquer lado, antes dela) e o laboratório está **aberto**. Uma vez por conversa, para sempre
   — a conversa é única por telefone, então é o primeiro contato daquele número com o
   laboratório; conversas que já existiam nunca recebem. **Fechado, sai só a de fora do
   horário** (padrão conservador: no máximo uma mensagem automática por mensagem do paciente);
   a boas-vindas não fica para depois.
8. Texto e liga/desliga lidos **no momento da mensagem**; `enabled` com texto vazio não envia.
**Motivo:** a configuração existia na tela e não fazia nada — o laboratório achava que o paciente
da noite estava sendo avisado.
**Impacto:** migração `054_conversation_auto_replies.sql`; `shared/types/auto-reply.types.ts`
(`offHoursReopening`, `AutoReplyKind`); `backend/src/services/auto-reply.service.ts` (novo),
`repositories/auto-reply.repository.ts` (novo), `message.service.ts` (`createAutomated` com tipo,
gancho em `createFromPatient`), `message.repository.ts`, `channel-settings.service.ts`
(`readAutoReplySettings`), `controllers/webhook.routes.ts` (liga o gancho). SCHEMA §4 e §40,
SERVICES §28 e §33, BUSINESS_RULES §3, API_CONTRACTS §6 (nota em `autoMessages`).

### D-268: Motivo de perda "Horário de atendimento"
**Decisão (Michel, CRMLAB-98, 09/10/2026):** `LossReason` ganha o sexto valor
`horario_atendimento`, rótulo **"Horário de atendimento"** — o paciente desistiu porque o horário
do laboratório não atendia. Entra **antes de `outro`** em `LOSS_REASONS` (ordem do seletor do
modal de Perdido e das barras do gráfico de motivos da Conversão). `outro` continua o último.
1. **Sem migração:** `proposals.reason_lost` é `VARCHAR(255)` sem `CHECK` (migração 001); a lista
   válida mora só em `LOSS_REASONS` (`@crm-lab/shared`), lida pelo `z.enum` da rota e por
   `ProposalService` (`INVALID_LOSS_REASON` traz `allowed` com os 6).
2. **Relatório:** `GET /analytics/conversion` passa a trazer **6 chaves** em `lossReasons`, sempre,
   zero onde não houve perda. Perdas antigas não mudam de motivo.
3. **Gráfico "Motivos de Perda":** passa a ler `LOSS_REASON_LABELS` (antes tinha um mapa próprio
   com chaves que não existem no contrato e exibia a chave crua — `exame_indisponivel`). Corrigido
   no mesmo card porque o motivo novo apareceria como `horario_atendimento`.
4. **Resultados/PDF/Excel:** não exibem motivo de perda — nada a mudar.
**Motivo:** o Santé registrava essas perdas como "Outro" e perdia a leitura do motivo.
**Impacto:** `shared/types/proposal.types.ts`; `LossReasonsChart.tsx`; seed dev (uma das 8
perdas troca `preco` por `horario_atendimento`, cobrindo os 6 motivos); API_CONTRACTS §4/§8,
BUSINESS_RULES §3, CONVENTIONS, SCHEMA §Seed; specs de analytics (back, front e e2e).

### D-266: Reingajamento aceita `{paciente}` — o primeiro nome, ou nada
**Decisão (Michel, CRMLAB-96, 09/10/2026; itens 4 e 5 decididos na implementação, pelo padrão
mais conservador):** as duas mensagens do reingajamento (`reengagement.first/second.message`,
D-211) deixam de ser texto fixo e aceitam **uma** variável, `{paciente}`
(`REENGAGEMENT_MESSAGE_VARIABLES = ['paciente']`, lista própria — não é a do `sendMessage`).
1. **Valor:** o **primeiro nome** do paciente, com capitalização normal ("MARIA DA SILVA" →
   "Maria", "ana-luísa" → "Ana-Luísa"). Vem da ficha do paciente vinculada à conversa
   (`patients.name`); sem ficha ou ficha sem nome, do nome do contato da conversa
   (`conversations.patient_name`). Primeiro nome = a primeira sequência de letras do nome (emoji,
   `~` e pontuação do nome do WhatsApp ficam de fora). Lido no tique que envia.
2. **Sem nome** (nenhum dos dois, só símbolos, paciente anonimizado — D-063): a variável **some
   sem deixar sobra**. Espaços e vírgulas logo antes dela vão junto ("Olá {paciente}! 😊" →
   "Olá! 😊"; "Olá, {paciente}." → "Olá."); no começo de linha, vão a vírgula e os espaços logo
   depois ("{paciente}, tudo bem?" → "tudo bem?").
3. **Mensagem sem variável sai igual** — o render só toca em `{paciente}`. Função pura
   `renderReengagementMessage(message, firstName)` em `shared/types/reengagement.types.ts`,
   com `firstNameOf(fullName)` e `findUnknownReengagementVariables(message)`.
4. **Validação só no `PATCH`**, e só da mensagem enviada no patch: outra variável `{x}` →
   `VALIDATION_ERROR` em `fields["reengagement.<step>.message"]` ("Variável desconhecida: {x}"),
   e mensagem que **só tem** a variável (sem nome ficaria vazia) também é recusada. A **leitura**
   (`readFunnelRules`) não reprova o que já está gravado: uma mensagem antiga com `{` `}` literal
   era texto fixo válido e não volta ao padrão em silêncio; no envio, `{x}` desconhecido sai como
   está.
5. **Tela:** botão `{paciente}` que insere a variável e **prévia** de cada mensagem com o nome de
   exemplo "Maria Souza" (→ "Maria"); variável desconhecida aparece como erro e bloqueia salvar.
**Motivo:** o Santé quer a mensagem automática com o nome do paciente, como a de envio do
orçamento; sem nome, a frase precisa continuar natural.
**Impacto:** `shared/types/reengagement.types.ts`; `reengagement.repository.ts`
(`selectSilences` traz o nome), `reengagement.service.ts`, `funnel-rules.service.ts`;
`ReengagementSection.tsx`. API_CONTRACTS §6c, SERVICES §28, BUSINESS_RULES §3, PAGES §21. Sem
migração.

### D-267: Alerta de "Novo orçamento" parado em minutos (emenda à D-207)
**Decisão (Michel, CRMLAB-97, 09/10/2026; itens 2 a 6 decididos na implementação, pelo padrão
mais conservador):** `automation.staleNewBudgetAlert` passa de `{ enabled, hours }` (1..720) para
**`{ enabled, minutes }`**, inteiro **5..43200** (5 min a 30 dias,
`STALE_NEW_BUDGET_MINUTES_MIN`/`_MAX`). Padrão: ligado, **240 min** (as mesmas 4 h de antes).
1. **Linha antiga sem migração:** `funnel_rules` gravado com `hours` (o Santé em prod tem
   `hours: 1`) é lido como `minutes = hours × 60` (60 min) — conversão explícita em
   `readFunnelRules`, antes do merge com os padrões (sem ela o merge descartaria a chave e o
   laboratório cairia em 240 min). `hours` inválido (fora de 1..720) segue a regra de sempre: cai
   no padrão. Com `minutes` válido gravado, `minutes` vence. A linha só é reescrita no próximo
   `PATCH` (que grava o objeto inteiro, já em minutos).
2. **`PATCH` não aceita mais `hours`** nessa regra: `fields["automation.staleNewBudgetAlert.hours"]
   = "Campo desconhecido"`, como qualquer chave fora do contrato. Aba antiga aberta durante o
   deploy recebe o erro e recarrega; nada é gravado errado. Não há outro cliente da API.
3. **Resolução do tique:** o motor de tempo roda a cada **5 min** (`FUNNEL_TIMER_INTERVAL_MS`,
   D-205) — por isso o mínimo é 5. O alerta sai no primeiro tique depois do prazo, até ~5 min
   depois dele. O selo do cartão é calculado no navegador e aparece na hora exata.
4. **Contagem:** continua em tempo **corrido** (D-207), qualquer `dayCounting` — sem expediente
   nem feriado.
5. **Selo e toast:** "Parado há **N min**" abaixo de 1 h; "Parado há **N h**" (horas inteiras) de
   1 h em diante (`formatStaleDuration`). O WS `proposal.stale_alert` passa a levar
   `{ proposalId, minutes, hours }` — `minutes` novo, `hours` (inteiras) mantido; o toast usa
   `minutes`.
6. **Tela:** um campo só, em **minutos**, com a dica do equivalente em horas ("240 min = 4 h").
**Motivo:** o laboratório quer ser avisado em menos de uma hora (15–30 min) quando o paciente
espera o orçamento.
**Impacto:** `shared/types/funnel-rules.types.ts` (`StaleNewBudgetAlertRule` no lugar de
`HoursRule`), `funnel-timer.types.ts` (`isStaleNewBudget` em minutos, `minutesSince`,
`formatStaleDuration`), `websocket.types.ts`; `funnel-rules.service.ts`, `funnel-timer.service.ts`;
`ProposalCard.tsx`, `StageColumn.tsx`, `api/ws.ts`, `Settings/Rules.tsx`. API_CONTRACTS §6c,
SERVICES §27, BUSINESS_RULES §3, PAGES §5/§21. Sem migração.

### D-265: Mensagem de envio com mais de um modelo, cada um com nome (CRMLAB-95)
**Decisão (card CRMLAB-95, 09/10/2026; itens 4, 5, 7 e 8 decididos na implementação, pelo padrão
mais conservador):** o Lab Santé manda o orçamento com dois textos ("A prazo" e "À vista"); a
seção "Mensagem de envio" das Regras deixa de ter um modelo só.
1. **Shape:** `sendMessage = { templates: SendMessageTemplate[] }`, com
   `SendMessageTemplate = { name, text }`. De **1 a 5** modelos (`SEND_MESSAGE_TEMPLATES_MAX`);
   `name` com 1..40 caracteres depois do `trim` (`SEND_MESSAGE_TEMPLATE_NAME_MAX`); `text` com
   1..1000 (`SEND_MESSAGE_TEMPLATE_MAX`, igual ao antigo) e só com as variáveis de
   `SEND_MESSAGE_VARIABLES`; **nomes únicos** sem diferenciar maiúsculas de minúsculas. **O
   primeiro da lista é o padrão** — é o que o painel de envio abre. Não há `id`: a posição é a
   identidade, e "tornar padrão" é mover para o topo. A validação mora em `shared/`
   (`validateSendMessageTemplates`), a mesma no `PATCH`, na leitura e na tela.
2. **Formato antigo sem migração de dado:** a linha gravada com `sendMessage.template` (o Santé tem
   o texto "a prazo" com `{valor}`, `{numero_orcamento}` e `___`) é lida por `readFunnelRules` como
   uma lista de um modelo, `[{ name: "Padrão", text: <o template gravado> }]`. A conversão é
   explícita (não cai no padrão): só acontece quando `templates` não vale e `template` é um texto
   válido pelas regras antigas. `template` inválido continua caindo no padrão, como qualquer chave
   com valor errado. A linha só passa para o formato novo no primeiro `PATCH` que mudar alguma
   coisa (o upsert grava o objeto inteiro); até lá o JSON antigo fica como está, e o `oldValues`
   do audit desse primeiro `PATCH` já sai no formato novo (é o lido).
3. **`PATCH`:** `sendMessage.templates` é **lista trocada inteira**, como `roles`. Erros pelo
   caminho: `sendMessage.templates` (não é lista, vazia, mais de 5),
   `sendMessage.templates.<i>.name` / `.text` (tamanho, variável desconhecida, nome repetido —
   no segundo nome igual), `sendMessage.templates.<i>.<chave>` = "Campo desconhecido".
   Variável desconhecida continua recusada.
4. **`sendMessage.template` (formato antigo) continua aceito no `PATCH`**, para a aba aberta numa
   versão anterior da tela não perder o "Salvar" depois do deploy: troca **só o texto do primeiro
   modelo** (o padrão), mantendo o nome e os demais. Mesmas regras de antes, erro em
   `fields["sendMessage.template"]`. Mandar `template` e `templates` juntos → erro em
   `sendMessage.template`. A resposta é sempre o formato novo.
5. **Painel de envio (`SendProposalPanel`):** com 2+ modelos aparece o `Select` "Modelo da
   mensagem", aberto no padrão; com 1 modelo, nada muda na tela. Trocar de modelo re-renderiza a
   mensagem, que continua editável. **Se a atendente já editou o texto** (ele difere do render do
   modelo atual), a tela **pergunta antes de sobrescrever** ("Trocar o modelo? O texto que você
   editou será substituído."); cancelando, o modelo e o texto ficam como estavam. Sem edição, troca
   direto.
6. **Regras → Mensagem de envio:** um cartão por modelo (nome, texto, botões de variável e a
   pré-visualização que já existia), com "Tornar padrão", "Subir", "Descer" e "Remover" (remover
   some com um modelo só) e "Adicionar modelo" (some com 5). O novo nasce com nome
   "Modelo N" livre e o texto do padrão vigente (`DEFAULT_SEND_MESSAGE_TEMPLATE`).
7. **`{prazo_entrega}` não foi criada.** O catálogo tem prazo por exame (`exam_catalog
   .turnaround_hours`, SCHEMA §7), mas o painel de envio só serve o cartão do Bitlab, que **não
   tem itens** (D-195 item 2): não há de onde tirar "o maior prazo entre os itens". Fica como
   texto fixo (`___`) que a atendente completa na mensagem editável. Evolução possível: prazo
   vindo do orçamento do Bitlab, se a API passar a mandar os exames.
8. **Parcelas não viraram variável.** "Crédito em até ___ vezes sem juros de R$ ___" depende de
   regra de parcelamento (número de parcelas por faixa de valor, valor mínimo da parcela) que o
   laboratório não definiu. Fica como texto que a atendente completa. Evolução possível: regra de
   parcelamento nas Regras + variáveis `{parcelas}` e `{valor_parcela}` calculadas do total.
9. **Auditoria:** a mesma `update_funnel_rules` (objeto inteiro antes × depois), só quando muda.
**Motivo:** o laboratório tem mais de um texto de envio conforme a forma de pagamento; com um modelo
só, a atendente reescrevia a mensagem toda vez. Ler o formato antigo como lista de um evita
migração de JSON e mantém o texto do Santé intacto.
**Impacto:** `shared/types/funnel-rules.types.ts` (`SendMessageTemplate`, `SendMessageRules`,
`UpdateSendMessageRules`, `validateSendMessageTemplates`, constantes); `funnel-rules.service.ts`
(leitura e `PATCH`); frontend `Settings/SendMessageSection.tsx` (novo), `Settings/Rules.tsx`,
`proposal/SendProposalPanel.tsx`, `proposal/ProposalModal.tsx`. API_CONTRACTS §6c/§3, PAGES §6/§21,
SCHEMA §32. Sem migração.

### D-269: Alerta de sessão do WhatsApp pelo monitor da VPS, entregue por WhatsApp em dois caminhos (CRMLAB-99)
**Decisão:** a queda da sessão do WhatsApp por QR é vigiada pelo `monitora-saude.sh` (agora de 1 em 1
minuto), não pelo backend. "Conectado" exige `tenant_channels.connected_at` preenchido **e**
`/instance/connectionState` em `open`; o alerta sai depois de 120 s seguidos fora
(`CRM_WHATSAPP_CARENCIA_SEG`) e a volta manda "WhatsApp restabelecido". O alerta (este e todos os
outros do monitor e do backup) vai por WhatsApp para `ALERT_WHATSAPP_TO`: primeiro por uma instância
própria do Evolution (`alertas`, número só de alertas, sem webhook), e, se ela falhar, por um bot do
Telegram. Alerta não entregue não é marcado como enviado: a próxima rodada tenta de novo.
**Motivo:** uma API de WhatsApp "de reserva" no mesmo número não protege contra o risco real (sessão
derrubada ou número banido), então a defesa é saber em minutos e reler o QR. O monitor fora do backend
continua avisando com o backend fora; os dois sinais cobrem o `open` mentiroso do v2.3.7 e o webhook que
não chega. O reserva existe porque alerta que depende só do Evolution não avisa que o Evolution caiu;
o CallMeBot (WhatsApp grátis) foi a primeira escolha, mas estava sem vagas em 18/10/2026, e o Telegram
tem API oficial, sem fila.
Alertar pelo evento do webhook no backend foi descartado: com a carência de 2 min, a varredura já cobre,
e seria um segundo emissor para o mesmo fato.
**Impacto:** infra. `scripts/lib/alerta.sh` (WhatsApp), `scripts/monitora-saude.sh` (verificação 8),
`scripts/whatsapp-alertas.sh` (parear/estado/testar), timer de 1 min, `monitor.env` no alerta do backup.
Ver `docs/guides/MONITORING.md` §4.

### D-270: Botão "Enviar mensagem" no modal da proposta leva à conversa vinculada (CRMLAB-100)
**Decisão:** o modal da proposta ganha, ao lado do número, o botão **"Enviar mensagem"**, em
**qualquer estágio** (inclusive `ganho`/`perdido`), para qualquer pessoa que abre o cartão.
1. **Com `conversationId`:** fecha o modal e navega para `/attendance?conversationId=<id>` — o mesmo
   deep link do "Enviar orçamento" e da notificação (D-240), **sem `draft`** e **sem mudar o
   estágio**. A visibilidade da conversa é a de sempre: quem não enxerga a conversa recebe o erro
   do Atendimento, como num link de notificação.
2. **Sem `conversationId`:** botão **desabilitado**, com a dica "Proposta sem conversa vinculada".
   Não há telefone para procurar a conversa: `ProposalDetail.patientPhone` vem da própria conversa
   (`''` sem ela) e o orçamento do Bitlab não traz telefone (`lis_budgets`). O vínculo continua
   pelo "Enviar orçamento" do cartão do Bitlab (D-200/D-203).
3. Abre **dentro do CRM**, não `wa.me`: a conversa fica no histórico e entra na métrica de tempo de
   resposta (D-257). Decisão do Michel, 19/10/2026.
**Motivo:** a atendente abria o cartão e precisava procurar a conversa na fila para falar com o
paciente; o único atalho era o "Enviar orçamento"/"Reenviar mensagem", que só existe em alguns
estágios e já leva mensagem pronta. O item "sem conversa, abrir pelo telefone" do card ficou fora
porque, sem conversa, a proposta não tem telefone.
**Impacto:** só frontend — `proposal/ProposalModal.tsx` (+ spec). PAGES §6. Sem endpoint, tipo ou
migração.

### D-271: Anexo de arquivo no chat interno — tabela própria, um anexo por mensagem, mesmas regras de mídia do atendimento (CRMLAB-101)
**Decisão:**
1. **Rotas novas:** `POST /internal-chat/channels/:id/attachments` (base64 em JSON, como
   `POST /conversations/:id/attachments` e `POST /visits/:id/attachments`; texto opcional em
   `content`) devolve `201` com o `InternalMessage` criado; `GET
   /internal-chat/channels/:id/attachments/:attachmentId` serve o arquivo. API_CONTRACTS §3b.
2. **Tabela própria `internal_message_attachments`** (migração 055, SCHEMA §41), com `tenant_id` +
   policy de RLS no mesmo arquivo. `message_id` é `NOT NULL` e `UNIQUE`: **um anexo por mensagem**,
   como no atendimento. A mensagem e a linha do anexo nascem na MESMA transação, e o arquivo vai
   para o disco ainda dentro dela — se o disco falhar, nada é gravado (sem a compensação
   "apaga a linha" da visita nem o `message_id` nulo de `message_media`).
3. **Nome em disco = `id` da linha** (`gen_random_uuid()` do Postgres), via `lib/media-storage.ts`.
   O nome enviado fica só em `file_name` e volta no `Content-Disposition` do download.
4. **Mesmos limites do atendimento, sem constante nova:** allow-list `ALLOWED_MEDIA_MIME_TYPES`
   (fora dela → `VALIDATION_ERROR`, como `assertOutboundMimeAllowed`), teto `MAX_MEDIA_BYTES`
   (15 MiB; vazio ou acima → `MEDIA_TOO_LARGE` 413) e o sniff de magic bytes
   `resolveStoredMimeType`. Diferença técnica, a mais conservadora: conteúdo que **diverge** do
   tipo declarado é recusado com `VALIDATION_ERROR` (como na visita, CRMLAB-88), em vez de
   rebaixado em silêncio para `application/octet-stream` — quem está na tela fica sabendo.
5. **Acesso = ver o canal.** Upload e download passam por `findChannelById` com o usuário do
   contexto: canal comum é de todo o laboratório; DM só dos dois participantes (D-101). Canal de
   outro tenant, DM alheia, anexo de outro canal ou arquivo ausente do disco → `NOT_FOUND`, nunca
   `FORBIDDEN`. Download com os cabeçalhos de `GET /media/:id` (`servedMimeType`,
   `dispositionFor`, `nosniff`, nome original).
6. **WebSocket continua "só ids".** `internal_chat.new_message` sai depois do commit com
   `{ channelId, messageId }`, e a tela já invalida a lista de mensagens do canal: o refetch traz a
   mensagem COM `attachment`, e os outros membros veem sem recarregar. Pôr o anexo (nome do
   arquivo) no payload vazaria: o evento vai para a sala do tenant inteiro, inclusive para quem não
   é participante de uma DM.
7. **Sem auditoria.** Mensagem do chat interno não gera audit log (SERVICES §7) e anexo do
   atendimento também não; o anexo da visita audita porque altera um registro da visita, não é
   o caso aqui.
8. **Front:** o clipe do `Composer` (já existente) e a `AttachmentPreview` do atendimento
   (CRMLAB-69) são reaproveitados; cada arquivo da prévia vira um POST, em sequência, com a sua
   legenda como `content`. Colar e arrastar arquivo vêm junto (o `Composer` já trata colar; a área
   de soltar repete a do atendimento). Imagem aparece como miniatura e abre no `ImageLightbox`;
   qualquer outro tipo vira `DocumentCard`, que baixa com o nome original.
**Motivo:** a equipe troca pedido médico, comprovante e planilha pelo chat interno; reaproveitar a
mídia do atendimento mantém uma regra só de tipo/tamanho e de nome em disco.
**Impacto:** migração 055; `shared/types/internal-chat.types.ts` (`InternalMessageAttachment`,
`InternalMessage.attachment`, `CreateInternalAttachmentRequest`); `internal-chat.repository.ts`,
`internal-chat.service.ts`, `internal-chat.routes.ts`; frontend `api/internal-chat.ts`,
`pages/InternalChat/{index,MessagePanel,InternalMessageItem}.tsx`. Rotas de laboratório: 108 → 110.

### D-272: Lembrete de contato para proposta parada, com desfecho obrigatório (CRMLAB-102)
**Decisão:** a proposta aberta ganha um **lembrete de contato** (tabela `proposal_reminders`,
migração 056), que só se fecha com um desfecho.
1. **Regra automática** em Configurações → Regras → Automação: `automation.staleProposalReminder
   { enabled, days }` — "Lembrete de proposta parada há N dias". **Nasce DESLIGADA, 15 dias**
   (decisão do usuário em 19/10/2026): ligada por padrão, o primeiro tique depois do deploy daria
   lembrete de uma vez para todas as propostas abertas antigas de produção. A gestora liga quando
   quiser. O padrão mora num lugar só, `DEFAULT_STALE_PROPOSAL_REMINDER` em
   `shared/types/funnel-rules.types.ts`. O lembrete **manual** funciona sempre, com a regra
   ligada ou não.
2. **"Parada" conta desde a criação** (`proposals.created_at`), não por estágio nem por
   mensagem, com a contagem dos prazos das Regras (`dayCounting`, corridos ou úteis, como o
   motor — `timerDeadline`). O motor de tempo (tique de 5 min, `FunnelTimerService`) cria o
   lembrete automático **uma vez por proposta**: só se ela está aberta (fora de
   `TERMINAL_STATUSES`), **nunca teve lembrete automático** e **não tem lembrete aberto** (um
   manual aberto já cobre o contato). O índice único parcial `(proposal_id) WHERE origin =
   'auto'` é a trava. O automático nasce com `due_date` = hoje (Brasília), então já vence.
   Até `FUNNEL_TIMER_BATCH` (200) por tique por laboratório, das mais antigas para as novas.
3. **Manual:** "Agendar lembrete" no modal, com dia (`YYYY-MM-DD`, de hoje até hoje + 365) e
   observação opcional (até 500 caracteres). **No máximo um lembrete aberto por proposta**
   (índice único parcial `(proposal_id) WHERE resolved_at IS NULL`): agendar com um já aberto
   **reagenda esse mesmo** (troca dia e observação, zera o aviso) — não é desfecho. Endpoint
   `PUT /proposals/:id/reminder`.
4. **Vencido** = aberto e `dueDate ≤ hoje` no dia de Brasília (UTC−3 fixo, a mesma referência
   do motor, D-205). Função pura `isReminderDue` em `shared/types/proposal-reminder.types.ts`,
   usada pelo motor (aviso), pela listagem (`?reminder=due`) e pela tela (selo): divergir é
   impossível por construção. "Hoje" é sempre calculado no Node (`saoPauloToday`) e passado ao
   SQL, nunca pelo fuso do banco.
5. **Onde aparece:** selo "Lembrete" no cartão (kanban e lista) quando vencido; filtro "Com
   lembrete" nas Propostas = `?reminder=due` (os cartões com o selo — a lista de quem precisa
   ser contatado hoje); o contrato aceita também `?reminder=open` (todo lembrete aberto, vencido
   ou não), sem uso na tela por enquanto. **Aviso por WS** `proposal.reminder_due`
   (`emitToUser`), **uma vez por lembrete** quando vence (`alerted_at`), para a responsável
   ativa; sem responsável ativa, gestores e admins ativos — os mesmos destinatários do alerta de
   "Novo orçamento" parado (D-207 item 2). Reagendar gera lembrete novo (ou zera o aviso do
   aberto), então o aviso volta na nova data.
6. **Desfecho** (`POST /proposals/:id/reminder/resolve`), obrigatório para fechar:
   - `won` → **Ganho** pelo `ProposalService.updateStatus` de sempre (matriz vigente, travas das
     Regras, `canActOnCard`, aprovação, histórico, mensagem de sistema, audit, WS). Não há
     caminho paralelo: o que a tela recusaria no "Ganho" comum, o lembrete também recusa.
   - `lost` → **Perdido** pelo mesmo `updateStatus`, com `reasonLost` (exigido se "Exigir motivo
     ao marcar Perdido" estiver ligado; `LOSS_REASON_REQUIRED` senão).
   - `rescheduled` → **Reagendar contato**: nova data **futura** (> hoje, até hoje + 365),
     obrigatória, e **observação opcional** (até 500; decisão do usuário em 19/10/2026 — só a
     data é obrigatória). O lembrete atual fecha com `outcome = 'rescheduled'` e `outcome_note`
     = observação (ou `NULL`), e nasce outro aberto (`origin = 'manual'`) nessa data com a mesma
     observação como `note`.
   Sem lembrete aberto → `409 CONFLICT` (`details.reason: "no_open_reminder"`).
7. **Encerramento automático:** toda transição para `ganho`/`perdido` passa por
   `recordTransitionInTx` (manual, motor de tempo, régua de fatos do LIS). Ali, na MESMA
   transação, o lembrete aberto se fecha com `outcome = 'auto_closed'` e `resolved_by NULL` —
   exceto quando a transição veio do próprio painel do lembrete, que grava `won`/`lost` e quem
   resolveu. "Outra pessoa mudou o estágio pelo pipeline" também é `auto_closed`: o desfecho
   não foi dado no lembrete. Reabrir a proposta (regra de reabertura) não reabre o lembrete;
   o automático não volta (item 2: uma vez por proposta).
8. **Convivência com "Follow-up há N dias → Perdido":** com as duas ligadas, os dias do
   lembrete têm de ser **menores** que os da perda — senão `VALIDATION_ERROR` com
   `details.fields["automation.staleProposalReminder.days"]` com o teto explícito: "Use até
   {perda − 1} dias: a perda automática está em {perda}" (ex.: o Santé tem a perda ligada em 15
   dias em prod, conferido em 19/10/2026 → "Use até 14 dias: a perda automática está em 15").
   Mesma função no back e na tela (`staleReminderVsLossError`). Validado sobre o objeto **depois do merge**, em qualquer
   `PATCH`: um laboratório com a perda ligada em ≤ 15 dias que ligar o lembrete vê o erro no
   campo e ajusta. Com uma das duas desligada, nada é conferido. Os relógios são diferentes
   (criação × entrada no follow-up): a regra é de bom senso — lembrar antes de perder —, não
   uma garantia de que o lembrete sempre vença antes.
9. **Quem cria e resolve:** quem enxerga o cartão e pode agir sobre ele — a responsável (ou o
   cartão do Bitlab sem responsável, fila comum, `isCardOwner`), gestor e admin. Atendente em
   cartão de outra → `NOT_FOUND` (já não o enxerga, D-042). Proposta fechada →
   `PROPOSAL_ALREADY_CLOSED`. No Ganho/Perdido, a trava "Gestor pode mover card de outra
   atendente" continua valendo, porque passa por `updateStatus`.
10. **Registro:** a tabela guarda o ciclo inteiro (quem criou, quando, desfecho, quem, quando,
    observação) e é exposta em `ProposalDetail.reminders` (histórico no modal); o
    `proposal_status_history` continua só de estágio. Audit (`entityType: "proposal"`,
    `entityId` = proposta): `create_proposal_reminder` (manual ou automático, `userId NULL` no
    automático), `update_proposal_reminder` (reagendar o aberto pelo "Agendar"),
    `resolve_proposal_reminder` (`outcome`, e `userId NULL` no `auto_closed`). Tenant: RLS na
    tabela (migração única, tabela + policy), toda leitura dentro de `withTenant`.
11. **Fora deste card:** relatório por atendente (CRMLAB-103). O atalho "Enviar mensagem" do
    painel de desfecho é o botão do cabeçalho do modal (CRMLAB-100, D-270, outra branch): o
    painel do lembrete fica no corpo do modal e não mexe no cabeçalho.
**Motivo:** proposta aberta sem contato é venda esquecida; o lembrete só sai da tela com um
desfecho, o que força a atendente a registrar o que aconteceu. Reaproveitar `updateStatus` e
`recordTransitionInTx` garante que nenhuma regra do funil seja furada e que o lembrete nunca
fique aberto numa proposta fechada.
**Impacto:** migração 056 (`proposal_reminders`); `shared/types/proposal-reminder.types.ts`
(novo), `funnel-rules.types.ts`, `proposal.types.ts`, `websocket.types.ts`; backend
`proposal-reminder.repository.ts` e `proposal-reminder.service.ts` (novos),
`proposal.service.ts`, `proposal.repository.ts`, `funnel-timer.service.ts`,
`funnel-rules.service.ts`, `proposal.routes.ts`; frontend `ProposalCard`, `ProposalModal`,
`ReminderPanel` (novo), `ProposalsFilters`, `Settings/Rules.tsx`, `api/ws.ts`. API_CONTRACTS
§3/§6c, FRONTEND_BACKEND (WS), SCHEMA §42, SERVICES §34, PAGES §5/§6/§21, BUSINESS_RULES §3.

### D-273: Encerradas visíveis para todas; responder encerrada reabre para quem enviou (CRMLAB-108)
**Decisão:** revisa a D-174 (itens 1 e 6) e estende o recorte da D-263. Regras aprovadas pelo
dono do produto em 22/10/2026:
1. **Toda atendente vê todas as conversas encerradas** (`status = 'closed'`) do laboratório: na
   lista `GET /conversations?status=closed` (chip "Encerradas") e ao abrir a conversa (detalhe,
   mensagens, mídia, busca de mensagens dentro dela e na busca geral). No backend, o
   `ConversationService.canSee` libera `closed` para qualquer papel do tenant; o recorte antigo
   virou `canWork` (própria, livre ou participante — D-263; gestor/admin, tudo).
2. **Só com o filtro `status=closed`** a listagem dispensa o recorte por dona. Sem `status`, a
   lista da atendente continua sem as encerradas alheias, e `counts.unread` do pedido de
   encerradas mantém o recorte antigo — encerrada alheia não soma em badge nenhum. `mine`,
   `unassigned` e `participating` já implicavam o recorte.
3. **Responder encerrada reabre para quem enviou:** `POST /conversations/:id/messages` e
   `POST /conversations/:id/attachments` chamam `ConversationService.openForReply` no lugar de
   `getById`. Encerrada (de qualquer dona, inclusive de quem envia) volta a `active` com
   `assigned_to` = remetente, pelo mesmo `reopenManually` do atendimento manual (D-174 item 4):
   `UPDATE ... WHERE status = 'closed'` (trava de corrida), audit `update_conversation_status`
   com dona antiga e nova, e a mensagem de sistema "Atendimento reaberto por <nome>" antes da
   mensagem. Vale também para gestor/admin (a regra é "quem mandou"). Perdeu a corrida e a
   conversa ficou com outra pessoa: `CONVERSATION_ALREADY_ASSIGNED` (409, D-215) e nada sai.
   O envio segue o caminho de sempre (`createFromAgent`/`createAttachmentFromAgent`), com as
   mesmas regras de canal.
4. **Fora responder, a encerrada alheia é só leitura:** encerrar/reativar continua da dona,
   gestor ou admin (`FORBIDDEN` em vez de 404, já que agora ela é visível); `tags` também
   `FORBIDDEN`; participante continua recusado em encerrada (D-263 item 2). Reação, retry,
   mensagem automática e envio de orçamento em encerrada seguem com `CONVERSATION_ARCHIVED`
   (409) — não são "mandar mensagem" da atendente.
5. **Conversa não encerrada de outra atendente continua `NOT_FOUND`.** Isolamento entre
   tenants intocado (RLS). Não existe status `archived` desde a D-174 (só `active | closed`):
   o nome `CONVERSATION_ARCHIVED` é legado.
6. **Tela:** o Composer de conversa encerrada deixa de ficar travado e mostra o aviso "Ao
   enviar, a conversa será reaberta e passará para você." Depois do envio as listas são
   refeitas pela invalidação de sempre: a conversa sai de Encerradas e entra em "Minhas".
7. **Respostas do dono do produto às dúvidas da implementação (22/10/2026):**
   a. **Ficha do paciente: liberar a leitura.** Quem lê a encerrada abre a ficha do paciente
      dela. Recorte mais estreito que cumpre isso: `GET /patients/:id` e
      `GET /patients/:id/timeline` somam as conversas encerradas de qualquer atendente
      (`readVisibilityOf`, `closedConversations: true`), e elas entram nos contadores e na
      timeline. `GET /patients` (lista/busca) **não** muda — o paciente não aparece na busca só
      por ter encerrada alheia — e a edição (`PATCH`, inativar, reativar) segue o recorte do
      D-060 (404 por esse caminho só). Outro tenant, 404.
   b. **Busca geral de mensagens** incluindo encerradas de outras: mantida.
   c. **Orçamento pelo cartão em encerrada:** mantém `CONVERSATION_ARCHIVED` (409).
   d. **Gestor/admin que responde encerrada vira dono:** confirmado.
8. **Ajustes da revisão de regressão (22/10/2026):**
   a. **Ficha só leitura:** `PatientDetail.canEdit` (recorte de escrita, o mesmo de
      `getForWrite`; gestor/admin sempre `true`). Com `false`, a ficha abre em modo leitura:
      campos desabilitados, sem [Salvar cadastro] e sem a seção de inativar/reativar.
   b. **`?status=closed&unread=true`:** a lista e o `total` usam o mesmo recorte do
      `counts.unread` (só as dela/livres/participando) — chip e lista não divergem e
      encerrada alheia não entra em "não lidas".
   c. **Quem só lê a encerrada alheia não mexe em estado dela:** o `GET /conversations/:id`
      não marca como lida (`markAsRead` vira no-op para quem não tem `canWork`), e
      `POST/DELETE /:id/pin`, `POST /:id/unread` e `PATCH { tags }` respondem `FORBIDDEN` (403).
   d. **Validar antes de reabrir:** as rotas de mensagem e anexo validam a citação
      (`MessageService.assertQuotable`) e o arquivo (`MediaService.prepareOutbound`: allow-list,
      base64, teto, sniff — sem gravar) ANTES de `openForReply`. Recusa não deixa a conversa
      reaberta com outra dona. Reabertura e gravação não ficam na mesma transação (cada
      repositório abre a sua, D-008); a garantia é a ordem. Falha do canal depois da reabertura
      deixa a mensagem gravada como `failed` — a conversa reaberta tem a mensagem dela.
**Motivo:** a equipe atende o mesmo paciente em turnos; a encerrada de uma colega era
invisível, e quem pegava o retorno não via o histórico nem conseguia responder sem pedir à
gestora. Reabrir com quem respondeu segue a lógica da D-174 item 4 e da D-215: quem escreve
assume.
**Impacto:** `conversation.service.ts` (`canSee`/`canWork`, `openForReply`, `updateTags`),
`conversation.repository.ts` (`list`: recorte e `counts.unread`), `message.repository.ts`
(`search`), `conversation.routes.ts` (mensagem e anexo); frontend `Composer.tsx` (`notice`),
`ConversationPanel.tsx`; `patient.service.ts` (`readVisibilityOf`, `getForWrite`) e
`patient.repository.ts` (`closedConversations`). Docs: BUSINESS_RULES §17, API_CONTRACTS §2/§2c, API_ERRORS, SERVICES §2/§3/§12,
WORKFLOWS §5, PAGES §2. Testes: `tests/conversations/closed-visibility.spec.ts` (novo),
`message-search.spec.ts`, `messages/messages.spec.ts`; front `Attendance.spec.tsx`,
`ConversationPanel.spec.tsx`; `tests/patients/patients-closed-conversation.spec.ts` (novo). Sem migração.

### D-274: Token genérico de perigo e botão "Encerrar" com fundo vermelho suave (CRMLAB-107)
**Decisão:** o botão "Encerrar" do cabeçalho da conversa no Atendimento passa a ter fundo vermelho
fraquinho, para se diferenciar dos botões vizinhos.
1. **Token genérico:** `--color-danger` (`#b23a31`, literal, igual para todo tenant) com
   `-soft` (10% com branco), `-soft-hover` (18%) e `-ink` (80% com `#1a1a1a`; 6,6:1 sobre o
   `soft`, 5,8:1 sobre o hover). Exposto no Tailwind como `danger.*`. Vermelho fixo porque o
   acento do tema pode ser vermelho (mesmo motivo de D-254/D-260).
2. **Agenda:** `--color-agenda-danger` passa a ser `var(--color-danger)` — mesmo valor, sem
   mudança visual; o vermelho de perigo fica num lugar só.
3. **Variante nova `dangerSoft` no `Button`**, usada só no "Encerrar". A `destructive`
   (fantasma accent-700) **não muda**: os demais botões de remoção continuam como estão.
4. Sem tema escuro no produto, então sem variação para ele.
**Motivo:** "Encerrar" tira a conversa da fila e ficava com o mesmo peso visual de "Novo
Orçamento"/painel lateral; um tom suave destaca sem parecer alerta.
**Impacto:** só frontend — `styles/tokens.css`, `tailwind.config.js`, `ui/Button.tsx` (+ spec),
`pages/Attendance/ConversationPanel.tsx` (+ spec). DESIGN_TOKENS (Perigo genérico, Botões),
COMPONENTS (Button).

### D-277: Contador de não lidas do Atendimento e do Chat interno na barra lateral, também recolhida (CRMLAB-112)
**Decisão:**
1. **Atendimento:** novo `GET /conversations/unread-count` → `{ unreadMessages }`, soma de
   `unread_count` (mensagens, como o número do WhatsApp) das conversas **ativas** no recorte de
   visibilidade da listagem — atendente: próprias + fila livre + as em que participa (D-263);
   gestor/admin: todas do tenant. Encerradas não contam. `counts.unread` da listagem não serve:
   conta **conversas** com não lida e inclui encerradas quando não há filtro de status; e
   `overview.workload` é da tela de Operação (gestão), não da atendente.
2. **Chat interno:** continua a soma de `Channel.unreadCount` (D-130/D-132), sem mudança.
3. **Recolhida:** o número continua visível no canto do ícone (mesmo `Badge`, "99+"), no lugar
   do ponto de 8px do CRMLAB-44; o cabeçalho de grupo recolhido soma as não lidas de mensagem dos
   seus itens (hoje só "Comunicação" → Chat interno; "Decisões" continua fora do grupo).
4. **Cor:** o `Badge` existente (`bg-accent2`), o mesmo das não lidas da lista de conversas. O
   design system não tem token verde/"sucesso"; não foi criado — fica para o dono do produto
   decidir se quer o verde do WhatsApp (seria token novo em DESIGN_TOKENS.md).
5. **Tempo real:** a chave `['conversations', 'unread-count']` fica no escopo `conversations`, já
   invalidado pelo WS `conversation.new_message` e por "abrir = ler" (`useMarkAsRead`). No WS, a
   contagem é refeita de novo **depois** do refetch do detalhe da conversa, porque é o GET do
   detalhe que zera a conversa aberta — sem isso a barra mostraria "1" enquanto a atendente lê.
**Motivo:** pedido do dono do produto — a atendente na tela de Atendimento (barra recolhida
sozinha) não via mensagem nova do chat interno, e vice-versa.
**Impacto:** `shared/types/conversation.types.ts` (`ConversationUnreadCountResponse`); backend
`conversation.repository.ts` (`countUnreadMessages`), `conversation.service.ts` (`unreadCount`),
`conversation.routes.ts`; inventário de `route-tenant-isolation.spec.ts` (112 → 113). Frontend
`Sidebar.tsx`, `api/conversations.ts`, `api/query-keys.ts`, `api/ws.ts`. API_CONTRACTS §2,
PAGES §9, COMPONENTS (Sidebar). Sem migração.

### D-278: Desconto, acréscimo e valor líquido do orçamento do Bitlab ao lado do bruto (CRMLAB-114)
**Decisão:** desde 23/10/2026 a API de orçamentos manda, por convênio n=1,2,3, `PER_DESCONTO{n}`,
`VL_DESCONTO{n}`, `VL_ACRESCIMO{n}` e `VL_APAGAR{n}` (= `VL_TOTAL` − `VL_DESCONTO` +
`VL_ACRESCIMO`). O CRM passa a guardar e mostrar o líquido sem mexer no bruto.
1. **Bruto não muda:** `lis_budgets.total_value` (gerada, convênio principal, D-124) fica como
   está. Nenhum relatório antigo muda de número sem aviso; os campos antigos do contrato também.
2. **Líquido = mesma regra do bruto:** migração 057 cria as 12 colunas por convênio
   (`discount_percent_n`, `discount_value_n`, `surcharge_value_n`, `payable_value_n`, todas NULL)
   e `net_value`, coluna **gerada** com o mesmo CASE da 014 trocando `value_n` por
   `COALESCE(payable_value_n, value_n)`. A escolha do convênio continua pelo bruto. Sem
   `VL_APAGAR` no convênio escolhido (planilha, API antiga, orçamento não reenviado): líquido =
   bruto daquele convênio. Gerada para a regra morar num lugar só, como a `total_value`; o espelho
   em TS (`principalSlot`/`netValue`, `lib/lis-spreadsheet.ts`) é comparado com a coluna caso a
   caso em `tests/db/migration-057-net-value.spec.ts`.
   **A verdade é `VL_DESCONTO`/`VL_APAGAR`; o percentual é só informativo** (orç. 71197 de prod:
   `PER_DESCONTO1 = 0` com `VL_DESCONTO1 = 10,62`). `discount_percent_n` é `NUMERIC(9,4)` largo de
   propósito: percentual estranho não derruba o upsert.
3. **Proposta do Bitlab nasce com o líquido** (`bitlab-proposal.service.ts` lê `net_value`). A
   conciliação, que regrava o valor da proposta `bitlab` **não terminal** a partir do orçamento
   (D-195 item 2), passou a regravar com o líquido também — senão a proposta nascia líquida e a
   conciliação do mesmo chunk a devolvia ao bruto. Consequência: proposta `bitlab` **aberta** cujo
   orçamento for reenviado com desconto passa ao líquido; proposta fechada (`ganho`/`perdido`)
   nunca é recalculada. Recebido/`paid_value`/requisição: sem mudança. Aceito pelo PO em
   24/10/2026. Como a regravação deixa de ser rara, cada uma passa a gerar audit
   `lis_reconcile_value` (`userId NULL`, `entityType: "proposal"`, `oldValues: { totalPrice,
   insuranceId }`, `newValues: { totalPrice, insuranceId, lisBudgetNumber }`), só quando o valor
   ou o convênio mudam. O cache do resumo do LIS passou à chave `lis:<tenant>:v2:summary:…`: o
   Redis não é limpo no deploy, e o resumo antigo, sem `netValue`, mostraria "Total Orçado"
   R$ 0,00 até o TTL (300 s) vencer.
4. **KPIs do LIS** (`GET /lis-budgets/summary`, `GET /reports/executive`): `issued` ganha
   `netValue` (`SUM(net_value)`), `discountValue` (`totalValue − netValue`, desconto já abatido
   do acréscimo) e `netAverageTicket`; a série mensal ganha `issuedNetValue`. Tela de Resultados:
   "Total Orçado" mostra o líquido, com "bruto R$ X, desconto R$ Y" na legenda quando houve
   desconto/acréscimo; variação vs. período anterior e "% do orçado" usam o líquido; o gráfico de
   evolução desenha o líquido. PDF executivo: "Total Orçado" e "Ticket médio orçado" líquidos,
   bruto/desconto sob "Orçamentos emitidos"; "Orçado" por convênio segue bruto (rotulado
   "Orçado (bruto)") e `byInsurance.totalValue` não mudou. `GET /lis-budgets` ganha `netValue`.
5. **Detalhe da proposta:** `ProposalDetail.lisBudgetValues` (bruto, desconto R$ e %, acréscimo,
   a pagar, do convênio principal). `LisReferenceSection` mostra uma linha enxuta "Valor no LIS:
   R$ X" sem desconto/acréscimo, e a linha completa quando há.
6. **Planilha** (sem essas colunas) importa igual, com líquido = bruto. Reimportar pela planilha
   não apaga o desconto gravado pela API, a não ser que o bruto daquele convênio tenha mudado (aí
   o desconto antigo não vale mais). A API grava sempre o que mandou, null inclusive.
7. **Sem backfill novo:** o `WHERE EXCLUDED.total_value >= lis_budgets.total_value` do upsert não
   mudou; como o bruto é o mesmo, orçamento reenviado atualiza e ganha os campos.
8. **Como preencher os orçamentos antigos:** pela sync incremental, quando o orçamento mudar no
   Bitlab, e por uma **rodada completa** (`mode: 'full'`, que o admin já dispara). Na hml, rodar
   a completa manualmente depois do deploy; em prod, junto do deploy, com OK do Michel. Até lá,
   eles ficam com líquido = bruto (nenhum número muda).
**Motivo:** o Bitlab passou a expor o desconto dado no balcão; o "orçado" bruto superestimava o
que o paciente de fato paga, e o cartão do Bitlab nascia com um valor que não era o do orçamento
entregue.
**Impacto:** migração `057_lis_budgets_discount_net.sql`; backend `lib/bitlab-client.ts`
(`budgetSchema`, `toLisRow`), `lib/lis-spreadsheet.ts` (campos opcionais, `principalSlot`,
`netValue`), `repositories/lis-import.repository.ts` (`upsertBudget`),
`repositories/lis-analytics.repository.ts`, `services/lis-analytics.service.ts`
(`toIssuedTotals`), `services/executive-report.service.ts`, `services/bitlab-proposal.service.ts`,
`services/lis-reconcile.service.ts`, `repositories/proposal.repository.ts`
(`findLisBudgetValues`), `services/proposal.service.ts` (`loadDetail`). Shared: `LisBudget`,
`LisBudgetValues`, `LisIssuedTotals`, `ExecutiveReportMonthlyPoint`, `ProposalDetail`. Frontend:
`pages/Results.tsx`, `components/lis/MonthlySeriesChart.tsx`, `lib/pdf/executive-report.ts`,
`components/proposal/LisReferenceSection.tsx`. Docs: SCHEMA §26, SERVICES §20/§24.1/§25/§26,
API_CONTRACTS (§3 detalhe, §5c, §10.2), BUSINESS_RULES §11.10/§11.12, PAGES §6/§14. Testes:
`tests/db/migration-057-net-value.spec.ts` (novo), `bitlab-client.spec.ts`,
`bitlab-proposals.spec.ts`, `lis-analytics.spec.ts`, `executive-report.spec.ts`,
`proposal-routes.spec.ts`; front `Results.spec.tsx`, `LisReferenceSection.spec.tsx`,
`Reconciliation.spec.tsx`.

### D-279: Relatório de lembretes por atendente na página de Relatórios (CRMLAB-103)
**Decisão:** terceira aba **"Lembretes"** em `/analytics`, ao lado de "Conversão" e "Tempo de
resposta" (D-257), com o mesmo período do topo. Escopo aprovado pelo dono do produto.
1. **Quem vê:** gestor e admin — o mesmo recorte de `GET /analytics/team` e
   `/analytics/response-time`. Atendente não vê a aba e recebe `403 FORBIDDEN` na rota;
   operador da plataforma também (`denyPlatformOperator`).
2. **Endpoint:** `GET /analytics/reminders?startDate&endDate` → `ProposalReminderReport`
   (`rows` + `total`, `today`, `timezone`, `period`). Sem cache no servidor.
3. **Atribuição:** o lembrete conta para a **responsável pela proposta** (`proposals.created_by`,
   o mesmo campo de `isCardOwner`), não para quem o resolveu nem para quem o criou. Proposta sem
   responsável → linha **"Sem responsável"** (`userId: null`). Usuário ativo aparece mesmo
   zerado; inativo só com número, com o nome normal.
4. **Duas janelas:** **Vencidos em aberto agora** é a foto do momento — aberto e `dueDate ≤ hoje`
   no dia de Brasília, a regra de `isReminderDue` (D-272 item 4), com o "hoje" calculado no Node
   (`saoPauloToday`) e passado ao SQL — e **não depende do período**. **Resolvidos no período**
   contam `resolved_at` entre as meias-noites **locais** do fuso do expediente, a convenção do
   tempo de resposta (D-257), divididos em Ganho, Perdido, Reagendado e Encerrado automático
   (`auto_closed`), mais o total. Sem teto de dias: é uma contagem agregada.
5. **Tela:** tabela do design system com linha **Total do laboratório**, ordenada por mais
   vencidos (depois mais resolvidos, depois nome); título da página "Lembretes".
6. **Fora do escopo:** lista detalhada ao clicar na linha e exportação.
**Motivo:** o lembrete (D-272) força o desfecho, mas a gestora não tinha onde ver quem acumula
contato vencido nem o que cada atendente fez com os lembretes. Atribuir à responsável mostra de
quem é a carteira; a foto dos vencidos fica fora do período porque o atraso é de hoje, não do
mês consultado.
**Impacto:** `shared/types/proposal-reminder.types.ts` (`ProposalReminderReport*`,
`PROPOSAL_REMINDER_REPORT_NO_OWNER_LABEL`); backend `proposal-reminder-report.service.ts` (novo),
`proposal-reminder.repository.ts` (`countByOwner`), `response-time.service.ts` (exporta
`localMidnight`/`nextDay`), `analytics.routes.ts`; inventário de `route-tenant-isolation.spec.ts`
(113 → 114). Frontend `pages/Analytics.tsx`, `components/analytics/ReminderReportSection.tsx`
(novo), `api/analytics.ts`, `api/query-keys.ts`. API_CONTRACTS §5, SERVICES §9, PAGES §8. Sem
migração.

### D-280: A autora edita ou apaga para todos a mensagem que mandou pelo CRM (CRMLAB-105)
**Decisão:** a atendente corrige (texto/legenda) ou apaga para todos a mensagem que ELA mandou ao
paciente pelo WhatsApp, pelas rotas `PATCH|DELETE /conversations/:id/messages/:messageId`.
1. **Só a autora:** `sender_type = 'agent'` e `sender_id` = usuário logado. Gestora/admin não
   mexem em mensagem de outra (`FORBIDDEN`, `reason: not_author`). Mensagem do celular (`sender_id`
   nulo, D-173), automática (`automation`, também sem autor), de sistema e do paciente ficam de fora.
2. **Prazos do WhatsApp, constante única em `shared`:** editar até 15 min
   (`MESSAGE_EDIT_WINDOW_MS`), só `text`/`image`/`video` (`EDITABLE_MESSAGE_TYPES` — o que o
   `/chat/updateMessage` da v2.3.7 aceita; documento e áudio só apagam); apagar até 48 h
   (`MESSAGE_DELETE_WINDOW_MS`, o "~2 dias" do WhatsApp). Já apagada ou sem `external_message_id`
   (pendente/falhou/canal sem gateway) não pode. A regra é UMA função (`messageAuthorActionBlock`)
   usada pela API (recusa com `CONFLICT` + `details.reason`) e pela tela (o item some do menu).
   O backend confere ainda o id externo e o canal (`channel_unsupported`). Status da conversa não
   entra: corrigir digitação vale também em atendimento encerrado, dentro do prazo.
3. **Ordem:** valida → gateway (UMA tentativa, sem fila: repetir "apagar" depois de um timeout
   que na verdade apagou não ajuda, e a atendente está olhando a tela) → só então grava. Gateway
   recusou/falhou → `MESSAGE_SEND_FAILED` e nada muda; a tela mostra toast "Nada foi alterado".
4. **Nada é apagado de verdade (D-220):** edição guarda a versão anterior em `message_edits`
   (`edited_by = 'agent'`) e sobe `edited_at`; apagar grava `deleted_at` + `deleted_by = 'agent'`.
   `message_edits.edited_by` continua sendo o LADO (CHECK de 040) — quem editou fica no audit:
   `edit_message` (`oldValues.content`, `newValues.content`) e `delete_message`
   (`oldValues.content`), ambos com o `userId` da autora. Sem migração.
5. **Eco do webhook = no-op:** o `MESSAGES_EDITED`/`MESSAGES_DELETE` que o Evolution manda depois
   cai em `applySenderEdit`/`applySenderDelete`, idempotentes (mesmo texto / já apagada →
   `sem_efeito`, sem audit `*_by_sender`). Resposta de participante sai com `*Nome*` (D-263); o
   `applySenderEdit` tira esse prefixo antes de comparar, senão o eco viraria uma 2ª edição. Se o
   eco chegar ANTES da nossa gravação, ele aplica (audit sem usuário) e o nosso passo vira no-op
   na tabela — o audit da autora sai do mesmo jeito.
6. **Capacidade do canal:** `WhatsAppDriver.editMessage`/`deleteMessage` são opcionais (como
   `sendReaction`): Evolution e mock implementam, a Cloud API não. O `GET /conversations/:id`
   devolve `canEditMessages` (o driver do tenant tem os dois e a conversa é WhatsApp); falso, os
   itens não aparecem. O mock finge sucesso (dev/E2E).
7. **Tela:** "Editar" e "Apagar para todos" no menu ⌄ do balão. Editar abre uma caixa no próprio
   balão (Enter salva, Shift+Enter quebra linha, Esc cancela; vazio não salva; 4000 caracteres,
   legenda 1024 na API). Apagar pede `confirm("Apagar para todos?")`. As colegas veem "Editada" /
   "🚫 Mensagem apagada" pelo WS `conversation.message_updated` — a mesma UI do D-220.
8. **Evolution v2.3.7 — rotas CONFERIDAS no dist da imagem local** (`evoapicloud/evolution-api:v2.3.7`,
   source maps de `dist/api/routes/chat.router.js.map`): `POST /chat/updateMessage/{instance}` com
   `updateMessageSchema` `{ number, text, key: { id, remoteJid, fromMe } }` e `DELETE
   /chat/deleteMessageForEveryone/{instance}` com `deleteMessageSchema` `{ id, remoteJid, fromMe,
   participant? }`. Observado no código do gateway: edita só `conversation`/`extendedTextMessage`/
   `imageMessage`/`videoMessage` ("Message not compatible" no resto), exige a original no banco
   do gateway e o `remoteJid` dela igual ao `number`; a checagem de 15 min do gateway está
   invertida (nunca recusa) — por isso o prazo é do CRM. **Falta validar na hml com WhatsApp
   real** (inclusive número com `@lid`, em que o `remoteJid` pode não bater).
**Motivo:** pedido do PO (Michel) — a atendente erra a digitação (preço, horário) e hoje só
consegue mandar outra mensagem corrigindo; o WhatsApp deixa editar/apagar e o CRM não refletia.
**Impacto:** `shared/types/conversation.types.ts` (`EditMessageRequest`, prazos,
`EDITABLE_MESSAGE_TYPES`, `messageAuthorActionBlock`, `GetConversationResponse.canEditMessages`);
backend `lib/evolution-client.ts` (`updateMessage`, `deleteMessageForEveryone`),
`services/whatsapp.service.ts` (drivers + `editMessage`/`deleteMessage`/`canEditMessages`),
`services/message.service.ts` (`editByAuthor`, `deleteByAuthor`, `stripSenderName`),
`controllers/conversation.routes.ts`; inventário de `route-tenant-isolation.spec.ts` (113 → 115).
Frontend `api/conversations.ts`, `MessageBubble.tsx`, `ConversationPanel.tsx`,
`pages/Attendance/index.tsx`. API_CONTRACTS §2, SERVICES §16, FRONTEND_BACKEND (WS), PAGES §2.
Testes: `tests/messages/edit-delete.spec.ts` (novo), `evolution-client.spec.ts`; front
`MessageBubble.crmlab105.spec.tsx` e `Attendance.edit-delete.spec.tsx` (novos). Sem migração.

### D-281: Backend migra para o zod 4.6.7, com teto em todo array de entrada e mensagens padrão em pt-BR (CRMLAB-115)
**Decisão:**
1. **zod 3 → 4.6.7, migração real** (sem a ponte `zod/v3`). Ajustes de API: `z.ZodIssueCode.custom`
   → `'custom'`, `z.ZodIssue` → `z.core.$ZodIssue`, `ZodTypeAny` → `z.ZodType`; os formatos
   saíram do `z.string()` (`z.uuid()`, `z.url()`, `z.iso.datetime({ offset: true })`). `.email()`
   encadeado com `.trim()` e `.strict()` ficam como estão (legados, mas funcionam igual).
2. **Teto em todo array que vem de fora** — o zod 4.6.6+ confere `.max()` ANTES de iterar; array
   sem teto continua vulnerável mesmo no v4:
   - `prices` de `PUT /exams/:id/prices` e `PUT /exam-packages/:id/prices`: **≤ 500** (era sem teto);
   - resposta do Bitlab: `orcamentos` **≤ 5000** (10× o `PAGE_SIZE` = 500 pedido pela sync, folga
     para o Bitlab ignorar o tamanho de página) e `avisos` **≤ 100**; acima → erro `contract`;
   - `customFields` do paciente (`z.record`, que não tem `.max()`): as chaves são contadas (≤ 30)
     ANTES de o `record` validar cada uma;
   - já tinham teto e ficam: `tags` ≤ 20 (paciente e conversa), `synonyms` ≤ 20, `examIds` ≤ 100.
3. **Locale pt-BR global** (`z.config(z.locales.ptBR())`), no carregamento de
   `http/middleware/validate.ts` — toda rota com schema importa esse módulo, então vale antes da
   primeira validação, no app e nos testes. Mensagem explícita no schema continua vencendo.
4. **Formatos mais estritos no v4, aceitos como estão:** `z.uuid()` exige UUID RFC 9562 (versão
   1–8 e variante) — o banco gera `gen_random_uuid()` (v4) e os ids fixos dos seeds já são RFC
   (`a0000000-0000-4000-8000-…`), então nada legítimo é recusado; ids fora do padrão (ex.
   `1111…-1111`) agora dão `VALIDATION_ERROR` em vez de `NOT_FOUND`. `z.email()` também é mais
   estrito (ex. recusa domínio sem TLD, `a@b`) — e-mail desse tipo nunca foi entregável.
**Motivo:** alerta high GHSA-mrhx-c7xc-m3w5 — o parse de array acumulava um issue por elemento
sem limite, e um corpo com um array gigante (o limite de corpo é 25 MB) esgotava a memória e
derrubava o backend. E as mensagens padrão do zod chegavam em inglês em `details.fields`, que o
frontend mostra ao lado do campo (ex. `PatientProfileForm`).
**Impacto:** só backend — `package.json`/lock, `config/env.ts`, `http/middleware/validate.ts`,
`lib/bitlab-client.ts`, 18 arquivos `controllers/*.routes.ts`; testes `tests/kernel/zod-v4.spec.ts`
(novo), `tests/lis/bitlab-client.spec.ts` (+1). `details.fields` agora em português (API_ERRORS.md);
chaves e envelope inalterados. Sem migração, sem mudança de contrato de sucesso.

### D-282: A autora edita ou apaga para todos a própria mensagem do chat interno (CRMLAB-117)
**Decisão:** o "Editar" e o "Apagar para todos" do atendimento (D-280) chegam ao chat interno,
pelas rotas `PATCH|DELETE /internal-chat/channels/:id/messages/:messageId`.
1. **Só a autora:** `sender_id` = usuário logado. Gestora/admin não mexem em mensagem de colega
   (`FORBIDDEN`, `reason: not_author`). Mensagem de sistema (`is_system`, `sender_id` nulo) fica de
   fora (mesmo `not_author`). Canal invisível para o usuário (outro tenant, DM alheia) ou mensagem
   de outro canal → `NOT_FOUND`.
2. **Prazos iguais aos do atendimento** (decisão do PO em 25/10/2026, por coerência — aqui não há
   limite técnico): editar até 15 min (`MESSAGE_EDIT_WINDOW_MS`), apagar até 48 h
   (`MESSAGE_DELETE_WINDOW_MS`), constantes reaproveitadas de `shared`. Regra única irmã de
   `messageAuthorActionBlock`: `internalMessageAuthorActionBlock` (API recusa com `CONFLICT` +
   `details.reason`: `already_deleted`, `not_editable`, `window_expired`; a tela esconde o item).
3. **Legenda sim, arquivo nunca** (paridade com `EDITABLE_MESSAGE_TYPES` do D-280; ajuste do PO
   em 25/10/2026): editar vale para mensagem de texto (com ou sem proposta anexada; a proposta não
   muda) e para a legenda de anexo de **imagem ou vídeo** — o arquivo nunca é trocado. Áudio e
   documento só apagam (`not_editable`). Legenda vazia não salva (como no atendimento: a API exige
   1..4000 e a tela só oferece "Editar" em imagem/vídeo que já tem legenda).
4. **Sem canal externo:** grava direto, numa transação com a linha travada (`FOR UPDATE`).
5. **Nada é apagado de verdade (como D-220):** a edição guarda a versão anterior em
   `internal_message_edits` (migração 058; `edited_by` = a autora) e sobe `edited_at`; apagar grava
   `deleted_at`. A linha, o texto e o arquivo ficam. Audit `edit_internal_message`
   (`oldValues.content`, `newValues.content`) e `delete_internal_message` (`oldValues.content`,
   `oldValues.attachmentId`), com o `userId` da autora — exceção deliberada a "mensagem do chat
   não é auditada" (SERVICES §7): mexer em mensagem que outros já leram precisa de rastro.
6. **Apagada some:** a API devolve `content: ""`, `attachment: null`, `attachedProposalId: null`
   (e `editedAt: null`); o download do anexo dela vira `NOT_FOUND`; ela não conta no `unreadCount`
   do canal. Texto igual ao atual → `200` sem versão, audit nem evento.
7. **Ao vivo:** WS novo `internal_chat.message_updated` (`{ channelId, messageId }`, só ids, para o
   tenant — mesma regra de `new_message`, D-271 item 6). Não é mensagem nova: a tela invalida
   canais + mensagens do canal, sem aviso.
8. **Tela:** menu ⌄ na mensagem com "Editar" (a mesma caixa do atendimento, `MessageEditBox`:
   Enter salva, Shift+Enter quebra linha, Esc cancela, vazio não salva) e "Apagar para todos"
   (`confirm`); em imagem/vídeo o item aparece no balão quando há legenda. Mostra "Editada";
   apagada vira "🚫 Mensagem apagada".
**Motivo:** pedido do PO (Michel) — coerência com o atendimento: quem digita errado no chat da
equipe hoje só consegue mandar outra mensagem corrigindo.
**Impacto:** migração `058_internal_message_edits.sql` (SCHEMA §12 e §43);
`shared/types/internal-chat.types.ts` (`editedAt`/`deletedAt`, `EditInternalMessageRequest`,
`internalMessageAuthorActionBlock`) e `websocket.types.ts`; backend
`repositories/internal-chat.repository.ts`, `services/internal-chat.service.ts` (`editByAuthor`,
`deleteByAuthor`, audit opcional no construtor), `controllers/internal-chat.routes.ts`;
inventário de `route-tenant-isolation.spec.ts` (116 → 118). Frontend `api/internal-chat.ts`,
`api/ws.ts`, `InternalMessageItem.tsx`, `MessagePanel.tsx`, `pages/InternalChat/index.tsx`,
`MessageBubble.tsx` (exporta a caixa de edição). API_CONTRACTS §3b, SERVICES §7,
FRONTEND_BACKEND (WS), PAGES §9. Testes: `tests/internal-chat/edit-delete.spec.ts` (novo),
`internal-chat.spec.ts`; front `InternalChat.edit-delete.spec.tsx` (novo), `ws.spec.ts`.

### D-284: Mensagem do chat interno dá o mesmo aviso do atendimento, com contagem única na aba (CRMLAB-116)
**Decisão:** o aviso de mensagem nova do atendimento (CRMLAB-72, D-240/D-241) passa a valer para
o Chat interno, no MESMO hook `useNewMessageAlerts` (montado no `AppShell`, qualquer tela).
1. **Sinal:** a lista de canais (`queryKeys.internalChannels()`, a mesma query/cache da Sidebar e
   da tela, já invalidada pelo WS `internal_chat.new_message`) — o `unreadCount` do canal subir E o
   `lastMessageAt` mudar, mesmo princípio de `detectNewMessages`; primeira carga = linha de base;
   canal/DM que aparece depois avisa se a última mensagem é mais nova que a maior da carga anterior.
   O servidor já não conta mensagem da própria pessoa (D-068), nem apagada (D-282).
2. **Confirmação pela mensagem:** o `unreadCount` conta mensagem de sistema de propósito (D-068 —
   o badge de `#aprovacoes` precisa piscar), mas o card exclui sistema do aviso (exceto o pedido de aprovação, item 8). Por isso cada canal
   candidato busca `GET /internal-chat/channels/:id/messages?page=1` (só leitura, sem efeito
   colateral) e só avisa se houver mensagem mais nova que a última vista que seja de colega
   (`senderId` ≠ a pessoa e não nulo), não seja de sistema (`isSystem`) e não esteja apagada
   (`deletedAt`). Mensagem minha enviada de outra aba não sobe o contador → nada.
3. **Canal aberto:** a tela do Chat interno publica `openInternalChannelId` no
   `message-alerts.store` (limpa ao sair). No chat interno, abrir só zera o contador no CLIQUE
   (D-068) — mensagem que chega no canal aberto sobe o `unreadCount` normalmente, então a mesma
   detecção pela lista serve: canal aberto com a aba em foco → nada; aba sem foco → avisa.
4. **Som / notificação / preferências:** as mesmas do D-241 (som com a aba sem foco ou de outro
   canal; notificação só com a aba sem foco; mesmos liga/desliga do menu do usuário, sem
   preferência nova). Notificação: título = nome do canal (`#geral`) ou, na DM, `otherUserName`;
   corpo = `alertBody` ("Nova mensagem"/"N novas mensagens", N = mensagens de colegas não lidas na
   página carregada) — nunca o conteúdo (D-240). `tag` = `internal-chat:<channelId>`.
5. **Clique na notificação:** abre `/internal-chat?channelId=<id>`. A tela lê o parâmetro a cada
   navegação (como `?conversationId=` do atendimento) e abre o canal como um clique — inclusive
   marcando como lido.
6. **Título da aba — contagem única (decisão do PO, 25/10/2026):** `(N)` = conversas da fila do
   atendimento com não lidas + canais/DMs do chat com `unreadCount > 0`. Ler o canal faz o número
   cair.
7. **Não avisa:** `platform_operator`; quem não tem a rota `/internal-chat` (a query de canais só
   liga com a rota no trilho, mesmo critério da Sidebar); edição e apagamento
   (`internal_chat.message_updated` não sobe o `unreadCount`, e apagada sai dele).
8. **Pedido de aprovação avisa quem decide (decisão do PO, 25/10/2026):** em `#aprovacoes`, para
   gestor e admin (quem decide, SERVICES.md §6 — mesmo critério do `canDecide` da tela), o post de
   sistema do **pedido** conta como mensagem nova: som + notificação com título `#aprovacoes` e
   corpo "Nova mensagem" (D-240, nada do texto). As **decisões** (APROVADO/REJEITADO), que caem no
   mesmo canal, não avisam — quem decidiu foi o próprio gestor. O pedido é reconhecido por
   `isApprovalRequestPost` (`shared/types/internal-chat.types.ts`): sistema + proposta anexada +
   texto começando com `APPROVAL_REQUEST_POST_PREFIX`, a constante que o `ApprovalService` usa para
   montar o post. Atendente não é avisada do pedido. Gestor que pede aprovação da própria proposta
   ouve o aviso do próprio pedido (raro; não vale uma busca da proposta por aviso).
9. **Canal aberto não marca lido sozinho (decisão do PO, 25/10/2026):** segue o D-068 — o contador
   do canal só zera no clique no canal, mesmo com ele aberto na tela. O "(N)" do título pode ficar
   até a pessoa clicar.
**Motivo:** pedido do PO (Michel) — mensagem da equipe passava despercebida fora da tela do chat.
**Impacto:** só frontend, sem endpoint novo: `hooks/useNewMessageAlerts.ts`,
`stores/message-alerts.store.ts`, `pages/InternalChat/index.tsx`. PAGES §1 (aviso) e §9,
COMPONENTS (useNewMessageAlerts). Testes: `useNewMessageAlerts.internal-chat.spec.tsx` (novo),
`InternalChat.spec.tsx`. Supera a frase "sem som e sem notificação push do navegador" do D-132.

## 2026-10-25 — Sem chip "Aguardando resposta" na lista de conversas (CRMLAB-119)

### D-283: Chip "Aguardando resposta N" sai da lista de conversas (revê o item 7 da D-254)
**Decisão (Michel, 25/10/2026, no card):**
1. **Tela:** ~~chip "Aguardando resposta N"~~ — **retirado a pedido do PO:** a linha de chips do
   Atendimento volta a ser Minhas / Não atribuídas / Participando / Encerradas. Sai junto o filtro
   no cliente que ele ligava (`awaitingOnly`) e o vazio próprio "Ninguém aguardando resposta".
2. **Continua igual:** o resto da D-254 (e da D-259) — `awaitingReplySince`, o cálculo dos minutos
   úteis no navegador (`responseAlertMinutes`), o relógio local de 30 s e o destaque vermelho com
   "há N min" em cada item. A regra nas Regras (liga/desliga + minutos) segue valendo para o
   destaque.
3. Mesmo padrão do chip "Não lidas" (D-229 item 5): o sinal já está no próprio item da lista.
**Motivo:** pedido do PO; o relógio vermelho no item já mostra quem está esperando.
**Impacto:** só frontend — `pages/Attendance/ConversationList.tsx` e
`ConversationList.response-alert.spec.tsx` (casos do chip removidos). PAGES §2, BUSINESS_RULES,
STATUS. Sem migração, sem mudança de contrato.

### D-285: Emoji igual para todos com a Noto Color Emoji auto-hospedada, recortada por unicode-range (CRMLAB-111)
**Decisão** (opção (a), escolhida pelo PO em 25/10/2026):
1. Fonte **Noto Color Emoji** (Google, SIL Open Font License 1.1), Google Fonts **v47**
   (2026-09-16), os **11 recortes woff2 em COLRv1** que a API serve ao Chrome — sem dependência nova
   no `package.json`. Ficam em `frontend/src/assets/fonts/noto-color-emoji/` com o `@font-face`
   (cada um com `unicode-range`) apontando para os woff2 locais e `tech(color-COLRv1)` no `src` (ver
   item 6). Licença em `OFL.txt` ao lado da fonte (o projeto não tem pasta de licenças de
   terceiros).
2. **Token:** `--font-emoji: 'Noto Color Emoji'` em `tokens.css`, colocado em toda pilha
   (`--font-heading`/`--font-body`, inclusive os remapeamentos `data-font`) **depois das fontes de
   texto e antes da genérica**. Texto, dígitos, `#`, `*`, ©, ® e ™ seguem na fonte do tema — o
   recorte [2] da Noto cobre esses caracteres (keycaps), mas nunca é consultado para eles.
3. CSS importado em `main.tsx` (antes de `tokens.css`); o Vite empacota os woff2 com hash em
   `/assets/`, que o nginx já serve com `Cache-Control: public, immutable` de 1 ano. CSP: `font-src
   'self' data:` já cobre (mesma origem); nada de CDN.
4. **Peso** (arquivos COLRv1): total dos 11 woff2 = **2,08 MB** (2.083.304 bytes), maior recorte =
   bandeiras (692 KiB). O navegador só baixa o recorte de que precisa:
   - tela sem emoji (só texto, dígitos, `#`, `*`, ©, ™): **0 KB**;
   - conversa típica (😊 👍 ❤️ 🙏 😂 + barra de reações com 💚 😮 😢): **138 KiB** (um recorte);
   - seletor de emoji na aba Smileys: alguns recortes, menos que os 2,08 MB do total;
   - uma bandeira (🇧🇷): **692 KiB**.
   Baixou uma vez, fica no cache do navegador (arquivo com hash, imutável).
5. **Elemento só de emoji usa a Noto primeiro** (revisão da integração, 25/10/2026): na pilha comum
   a fonte de texto do sistema vem antes e pode desenhar ❤ ☀ ✔ em preto e branco (ex.: DejaVu no Linux)
   — justo o ❤️ ao lado do 💚 na barra. Token `--font-emoji-only: var(--font-emoji), sans-serif` e
   classe `font-emoji` (tailwind) nos botões da barra de reações, na pílula de reações do balão e na
   grade do seletor de emoji. Texto de mensagem continua na pilha comum.
6. **Formato COLRv1, nunca OpenType-SVG** (validação na hml, 25/10/2026): a 1ª versão usou os woff2
   do `@fontsource/noto-color-emoji` 5.3.2, que trazem o desenho em tabela `SVG ` com contornos
   `glyf` vazios. Chrome e Edge não suportam OpenType-SVG: a fonte carregava e o emoji saía **em
   branco** (barra de reações e seletor vazios). Trocados pelos recortes COLRv1 (tabelas `COLR` +
   `CPAL`) — Chrome/Edge 98+, Firefox 107+. `tech(color-COLRv1)` no `src` faz navegador sem COLRv1
   (Safari) descartar a fonte e usar o emoji do sistema (Apple), em vez de desenhar o vazio. O
   `emoji-font.spec.ts` lê a tabela de cada woff2 e falha se faltar `COLR`/`CPAL` ou aparecer `SVG `.
   Os testes de unidade (jsdom) não desenham fonte: a prova de desenho foi um print no Chromium
   headless (fonte antiga em branco, nova colorida).
**Motivo:** o CRM não definia fonte de emoji e cada SO desenhava com a sua (Segoe no Windows, Noto
no Android/Linux, Apple no Mac); emoji novo demais saía quadrado ou separado. Os dados não estavam
corrompidos. O set da Apple/WhatsApp é proprietário; a Noto é aberta e cobre o Unicode recente.
**Limites conhecidos:** `font-mono` (código entre crases no `WhatsAppText`, ids em tabelas) usa a
pilha mono padrão do Tailwind, sem a Noto; em Linux com DejaVu como `system-ui`, símbolos que a
DejaVu desenha em preto e branco (ex. ☺ ♥ ✔ sem seletor) continuam monocromáticos — a Noto só
entra para o que a fonte de texto não tem.
**Impacto:** só frontend — `src/assets/fonts/noto-color-emoji/` (novo), `src/styles/tokens.css`,
`src/main.tsx`; teste `src/styles/emoji-font.spec.ts` (novo). DESIGN_TOKENS.md (Tipografia).
Sem mudança de API, sem migração.

## 2026-10-26 — Status da atendente: Online, Ocupado, Ausente e Offline (CRMLAB-120)

### D-286: Status do usuário interno — escolhido no banco, conexão e inatividade em memória (CRMLAB-120)
**Contexto:** a equipe quer saber quem está trabalhando agora. Escopo fechado com o Michel no card
(26/10/2026). Não confundir com a presença do **paciente** no WhatsApp (D-226).
**Decisão:**
1. **Quatro status** (`UserPresenceStatus`): `online` (verde), `busy` = Ocupado (vermelho),
   `away` = Ausente (amarelo) e `offline` (cinza). A atendente escolhe só entre os três primeiros
   (`SelectableUserPresence`). `offline` **não é escolhível**: a API recusa com `VALIDATION_ERROR`.
2. **O escolhido fica no banco** (`users.presence_status`, migração 059, default `online`). Ao entrar
   de novo, volta o último que ela escolheu. Sem histórico: só o valor atual.
3. **Offline = sem aba aberta.** O `WebSocketHub` sabe quem tem socket aberto. Quando o último socket
   do usuário fecha, espera **20 s** (`PRESENCE_OFFLINE_GRACE_MS`) antes de dar o usuário como offline.
   Isso evita piscar "offline" num F5 ou numa queda curta de rede. Se ela reabrir dentro do prazo,
   ninguém fica sabendo.
4. **Ausente automático:** depois de **30 min** sem mexer o mouse/teclado em nenhuma aba
   (`USER_IDLE_AFTER_MS`), o frontend avisa `PATCH /users/me/presence { idle: true }`. Quando ela volta
   a mexer, avisa `{ idle: false }` e o status volta ao escolhido. O "parado" fica **em memória** no hub
   (não é escolha dela, não vai para o banco) e some quando ela fica offline. As abas dividem o horário
   da última atividade pelo `localStorage`: mexer numa aba mantém as outras ativas.
5. **Status efetivo** (o que os outros veem), calculado no backend:
   sem socket (e fora do prazo do item 3) → `offline`; escolheu `away` → `away`; parado → `away`;
   senão, o escolhido.
6. **Só informativo:** nenhuma regra de distribuição, atribuição ou alçada lê o status.
7. **Todo mundo do laboratório vê** (qualquer papel). `GET /users/presence` devolve o status efetivo
   de todos os usuários ativos do tenant.
8. **Realtime:** evento `user.presence_changed { userId }`, só com ID (segue a regra do WS, ao contrário
   da D-226). O frontend invalida `['users', 'presence']` e refaz o GET. O evento sai quando a pessoa
   aparece (primeiro socket), some (item 3), troca de status ou fica parada/volta.
9. **Onde aparece:** bolinha no canto do avatar. Aparece no próprio avatar da barra lateral, onde ela
   troca o status pelo menu; na lista de usuários (`/settings/users`); e no nome da atendente
   responsável pela conversa. Ajuste da validação (26/10): também em todo lugar onde se escolhe
   um colega, que é onde o status ajuda a decidir. Entram os menus **Atribuir/Transferir** e
   **Participantes** do Atendimento (quem participa e quem dá para chamar) e, no **Chat interno**,
   a busca de usuário, as mensagens diretas da lista e o cabeçalho da DM ("Mensagem direta ·
   Ocupado"). Ficou de fora o "Responsável" da proposta: é um `<select>` nativo, que não desenha a bolinha.
**Limites conhecidos:** o estado em memória vale para **uma instância** do backend (o que roda hoje).
Com mais de uma, precisaria ir para o Redis. Uma aba oculta há mais de 5 min cuja conexão caia não
reconecta até voltar a ficar visível (pausa do cliente WS, CRMLAB-33), então a pessoa aparece offline
nesse intervalo.
**Impacto:** migração `059_user_presence_status.sql`; `shared/types/user-presence.types.ts` (novo) e
`websocket.types.ts`; backend `ws-hub.ts`, `user.repository.ts`, `user.service.ts`, `user.routes.ts`;
frontend `Avatar`, `Sidebar`, `UserTable`, `PatientContext`, `ConversationPanel` (menus), Chat interno
(`ChannelList`, `UserSearch`, `MessagePanel`), `api/ws.ts`, hook de inatividade e
tokens `--color-presence-*`. Rotas novas: `GET /users/presence`, `PATCH /users/me/presence`.

### D-287: Contato cadastrado à mão, reconhecido com ou sem o nono dígito (CRMLAB-121, revisa D-061)
**Decisão:**
1. Existe `POST /patients` (qualquer papel de laboratório): nome + telefone obrigatórios, CPF e
   e-mail opcionais. Telefone por `normalizeBrazilianPhone` (E.164), como a Nova conversa. Botão
   "Novo contato" na tela de Pacientes.
2. Telefone já cadastrado — mesmo formato ou variante com/sem o nono dígito (D-176) — devolve
   `409 CONFLICT` `phone_already_in_use`, nunca um segundo cadastro. `patientId` só vai no erro
   quando quem pediu enxerga o existente.
3. `upsertPatientByPhone` (webhook, Nova conversa, atendimento manual) procura o paciente pelo
   telefone **e** pela variante do nono dígito antes de inserir (`phoneMatchKeys`, que passou de
   `conversation.repository.ts` para `patient.repository.ts`). Exato primeiro. O nome do perfil
   do WhatsApp continua só preenchendo cadastro sem nome (D-072).
4. Conversa **nova** nasce com `patient_name` = nome do cadastro quando ele existe (antes: o
   apelido do perfil). Assim o contato cadastrado aparece no Atendimento com o nome dado pelo
   laboratório.
5. Paciente **sem nenhuma conversa** é visível e editável por toda atendente (lista, busca, ficha,
   `canEdit`). Com a primeira conversa, volta ao recorte de D-060.
6. A Nova conversa ganha "Buscar contato" (nome, CPF ou telefone, `GET /patients?search=`), que
   preenche o telefone. A busca fica fora do `<form>` para o Enter no telefone continuar enviando.
7. **Sugestão do nono dígito (pedido do PO, 26/10/2026):** no Novo contato e na Nova conversa,
   celular digitado com 8 dígitos (começando de 6 a 9) mostra "Celular sem o 9? Sugestão:
   (48) 9XXXX-XXXX" com o botão "Usar". É sugestão, não erro: o número antigo continua aceito.
**Motivo:** a equipe quer cadastrar a pessoa antes do primeiro contato e achar o contato pelo
nome para mandar mensagem. Sem a variante do nono dígito no cadastro, o WhatsApp — que ainda manda
muito celular pelo JID antigo de 12 dígitos — criaria um segundo paciente em vez de reconhecer o
cadastrado. Sem o item 5, o contato recém-cadastrado ficaria invisível para a atendente que o
cadastrou.
**Impacto:** `patient.repository.ts` (`phoneMatchKeys`, `selectByPhone`, `create`, visibilidade),
`conversation.repository.ts` (reexporta `phoneMatchKeys`; nome da conversa nova),
`patient.service.ts`, `patient.routes.ts`, `shared/types/patient.types.ts`
(`CreatePatientRequest`). Frontend: `Patients/NewPatientModal.tsx`, `patients/PhoneField.tsx`,
`lib/phone-suggestion.ts`, `Attendance/ContactSearch.tsx`, `NewConversationModal.tsx`. Sem
migração. Conversas e pacientes já duplicados pelos dois formatos continuam separados.

### D-288: 429 não derruba a tela nem a sessão, e cada aba gasta só o que mostra (CRMLAB-122)
**Data:** 2026-10-28
**Contexto:** em prod (27/10) atendentes caíam: uma aba sozinha fazia ~70 req/min e várias abas
passavam de 110–124/min, acima do `RATE_LIMIT_PER_MINUTE` (100, balde POR USUÁRIO). O 429 virava
erro na tela; a atendente apertava F5; no bootstrap da página o `POST /auth/refresh` recusado
deixava a sessão sem token e o guard mandava para `/login`. Levantamento do código: quase não há
polling (`refetchInterval` só no sino de Decisões, na tela de Operação/Decisões — 60 s — e no QR
de Canais durante o pareamento); o grosso vinha do WebSocket: cada `conversation.new_message`
invalidava o escopo `conversations` inteiro — lista do Atendimento, lista do aviso, contador da
barra lateral, **lista de colegas (assignees)** — mais o detalhe e o contador **de novo**: ~5,5
GETs por evento, **em toda aba aberta, escondida ou não**.
**Decisão:**
1. **429 no client HTTP** (`api/client.ts`): o limitador recusa antes de qualquer rota, então
   repetir é seguro para qualquer método. Espera `Retry-After` (fallback `RateLimit-Reset`, 5 s
   sem header; teto 60 s; + até 1 s de jitter), segura TODAS as requisições da aba até lá (cada 429
   também conta no balde) e repete — 3 tentativas por requisição, 6 no `/auth/refresh`. 429 nunca
   limpa a sessão. Login/rotas públicas não repetem (lá é lockout). Aviso discreto
   (`TrafficNotice`) enquanto espera.
2. **Aba escondida não refaz GET por evento WS** (`api/ws.ts`): só marca as queries; refaz uma vez
   ao voltar a ficar visível. Exceção: a lista do aviso de mensagem nova e os canais do chat
   interno continuam vivos em UMA aba (a eleita, ver item 4), porque a notificação do navegador
   existe para a aba em segundo plano.
3. **Menos GETs por evento:** lote de 500 ms (rajada → 1 refetch por chave); contador de não lidas
   refeito uma vez por evento (não duas); assignees fora do escopo `conversations`
   (`['conversation-assignees']`, `staleTime` 5 min); respostas rápidas `staleTime` 5 min;
   `staleTime` padrão 10 s no `createQueryClient` (remontar a mesma tela/componente não refaz o GET;
   o WS invalida o que mudou); `refetchIntervalInBackground: false` explícito; o sino de Decisões
   da Sidebar passa a 5 min com o WS conectado (60 s sem WS).
4. **Várias abas** (`lib/tab-presence.ts`, `BroadcastChannel` `crm-lab:tabs`): conta as outras abas
   (aviso "o CRM está aberto em N abas") e elege quem mantém o aviso vivo escondida: se alguma aba
   do CRM está visível, nenhuma escondida refaz; se todas estão escondidas, só a mais antiga. Sem
   `BroadcastChannel` = aba única (comportamento anterior).
5. **Refresh entre abas:** o lock (`navigator.locks`) + carência de 10 s (D-166) cobrem o refresh
   simultâneo. O caminho de `refresh_token_reuse_detected` que sobrava era o **F5 durante um
   refresh em voo** (o servidor rotaciona, a página morre antes de aplicar o `Set-Cookie`, a
   próxima carga reapresenta o token velho — depois de 10 s vira reuso e derruba a família). Ele
   nasce do ciclo 429 → F5, que os itens 1–3 cortam; não há correção do lado do cliente para uma
   resposta que o navegador descartou. Ver pendência em D-289.
**Consumo estimado por aba** (a partir dos intervalos do código; premissa: Atendimento aberto, ~10
eventos WS/min no laboratório — mensagens + tiques —, metade com a conversa aberta; ~50% de
eventos em rajada):

| Situação | Antes (req/min) | Depois (req/min) |
|---|---|---|
| Aba visível (Atendimento) | ~55 do WS + 1 polling + ~10 remontagens ≈ **65–70** | ~3,5 GETs/evento × 10 × 0,6 (lote) ≈ 21 + 0,2 polling + ~4 remontagens ≈ **25–30** |
| Aba escondida, eleita (nenhuma aba visível) | ≈ 65 (igual à visível) | ~1 GET/evento × 10 × 0,6 ≈ **6** |
| Aba escondida, não eleita | ≈ 65 | **0** (+ ~5 GETs uma vez ao voltar) |
| 3 abas (1 visível + 2 escondidas) | **≈ 190–200** | **≈ 25–30** |
| 5 abas | ≈ 320 | ≈ 25–30 (+ ~5 a cada troca de aba) |
| F5 (carga de página) | ~10–12 GETs + refresh | igual (sem mudança) |

**Motivo:** o limite é por usuário e protege o servidor; o problema era o cliente gastar o balde
com telas que ninguém via e transformar uma recusa temporária em logout.
**Impacto:** frontend apenas — `api/client.ts`, `api/ws.ts`, `api/query-client.ts`,
`api/query-keys.ts`, `api/quick-replies.ts`, `hooks/useAppWebSocket.ts`, `lib/tab-presence.ts`,
`components/layout/{TrafficNotice,AppShell,Sidebar}.tsx`, `pages/Attendance/index.tsx`. Sem
mudança de API nem migração. Título "(N)" de aba escondida não eleita só atualiza ao voltar.
**Revisão (28/10):** (a) query que ainda recebe 429 depois das 3 tentativas do client tenta de
novo até 5 vezes (`RATE_LIMIT_QUERY_RETRIES`) em vez de virar erro na tela — cada tentativa já
espera a janela no client; mutação continua sem retry no TanStack. (b) Carga da página com o
refresh em 429: o bootstrap (`useSessionBootstrap`) tenta de novo em vez de terminar sem token
(terminar = `/login`), e o App mostra `SessionWaitScreen` em vez da tela em branco. (c) A espera
do 429 re-checa o prazo ao acordar (outro 429 pode tê-lo esticado). (d) Aba escondida: o detalhe
da conversa aberta não é refeito, então o aviso dela passa a vir da lista (`openId` vale só com a
aba visível) — senão a aba eleita não avisava mensagem na própria conversa aberta. (e) Criar ou
editar usuário invalida `['conversation-assignees']`.

### D-289: `RATE_LIMIT_PER_MINUTE` definitivo — proposta 300 (CRMLAB-122)
**Data:** 2026-10-28
**Contexto:** prod subiu de 100 para 300 em 27/10 como paliativo. Com D-288 uma atendente com 3
abas fica em ~25–30 req/min em regime; os picos são F5 (~12 de uma vez) e troca de tela.
**Decisão (proposta — a palavra final de prod é do Michel):**
1. Manter **300/min por usuário** em prod como valor definitivo: ~10× o regime estimado, cobre
   rajada de várias abas voltando a ficar visíveis ao mesmo tempo e ainda é 5 req/s — irrelevante
   como superfície de abuso para um usuário autenticado.
2. Default do `docker-compose.prod.yml` passa de 100 para 300 (um `.env` sem a variável não
   volta ao valor que derrubou as atendentes). O default do código (`env.ts`, 100) fica: é o de
   dev/testes/E2E e mexer nele muda a suíte do backend sem ganho.
3. **Ponto de atenção:** `/auth/refresh`, `/auth/login` e requisição com access token vencido caem
   no balde **por IP** com o mesmo limite. Atrás de NAT o laboratório inteiro divide esse balde —
   hoje é só 1 refresh por carga de página por aba, cabe folgado em 300, mas se a equipe crescer
   vale um limite próprio para o refresh. Não mexido aqui (backend).
**Validação pedida (critério do card):** 3 abas por 10 min sem 429 com 300; 429 forçado
(`RATE_LIMIT_PER_MINUTE=20` na hml) não leva ao login nem trava, recupera sozinho.

### D-290: Imagem gravada vira JPEG; figurinha, animação e HEIC ficam como chegaram (CRMLAB-128)
**Decisão:**
1. Imagem é convertida para JPEG **ao gravar**, com `sharp@0.35.5` (`backend/src/services/image-to-jpeg.ts`):
   entrada do WhatsApp (`MediaService.storeInbound`) e anexo da atendente (`prepareOutbound` →
   o JPEG é o que vai para o WhatsApp do paciente). Roda depois da allow-list e do sniff
   (CRMLAB-31): o que foi rebaixado para `application/octet-stream` não é tocado.
2. Parâmetros: mozjpeg qualidade 82, `.rotate()` (orientação do EXIF aplicada), **sem
   `withMetadata`** (EXIF, GPS, XMP, IPTC e ICC saem — GPS é dado pessoal), `flatten` em branco.
3. **PNG com transparência vira JPEG com fundo branco.** Em prod os PNG reais são prints
   enviados pela atendente (5 de 555 imagens); print e foto de pedido médico não dependem de
   transparência, e fundo branco é como o papel aparece.
4. **JPEG só é reencodado se tiver orientação ≠ 1 ou GPS** (tag 0x8825 no EXIF, ou "GPS" no XMP).
   Fora disso fica byte a byte, inclusive o nome — exceto quando chegou declarado como outra
   imagem (o sniff compara por categoria, então `image/png` com conteúdo JPEG passa): aí os bytes
   ficam, mas o MIME vira `image/jpeg` e o nome ganha `.jpg`. Levantamento de prod em 28/10/2026
   (`message_media`): `image/jpeg` paciente 299 (~148 KB) e atendente 236 (~158 KB);
   `image/webp` figurinha 14 + 1; `image/png` atendente 5 (~95 KB); nenhum HEIC nem GIF;
   `doctor_visit_attachments` vazio. Quase tudo já é JPEG e o WhatsApp já tira o EXIF da foto
   recebida: reencodar todas só gastaria CPU e qualidade. Outros campos de EXIF (câmera, data)
   ficam quando não há GPS nem rotação — ponto aceito em troca do custo.
5. Ficam no formato original: **figurinha** (`stickerMessage`, WebP, animada ou não — o webhook
   passa `keepFormat`), **GIF/WebP animado** (`pages > 1`) e **PNG animado** (chunk `acTL`).
   GIF e WebP estáticos viram JPEG.
6. **HEIC não é convertido.** Testado em 28/10/2026: o libheif do sharp pré-compilado só traz AV1
   (`sharp.format.heif.input.fileSuffix = ['.avif']`; `heif({ compression: 'hevc' })` falha com
   "Unsupported compression"); não havia HEIC real na máquina para um teste ponta a ponta, mas
   sem decoder HEVC a leitura falha e cai no item 7. O HEIC é gravado como hoje. Alternativas,
   se um dia precisar: libvips compilado com libde265 na imagem (perde o binário pronto do sharp
   e entra a questão de patente do HEVC) ou decodificar no navegador antes do envio. Em prod não
   chegou nenhum HEIC (o WhatsApp do iPhone já manda JPEG).
7. Falha na conversão (imagem corrompida, acima de `limitInputPixels` = 60 MP, mais de 10 s de
   CPU, HEIC) grava o **original** e loga `media.image_convert_failed`; `convertImageToJpeg`
   nunca lança, e `storeInbound` continua nunca lançando.
8. Banco: `message_media.mime_type`, `file_name` (extensão trocada para `.jpg`) e `byte_size`
   são os do JPEG. Na entrada sem legenda, o `content` da mensagem (que é o nome do arquivo)
   acompanha o nome gravado, para o balão continuar escondendo o nome (D-236 item 8, compara
   `content` com `media.fileName`). **Imagens já gravadas não são convertidas** (decisão do Michel, 28/10/2026).
   Sem migração.
9. Imagem Docker: o runtime é `node:22-alpine` (musl). O `package-lock.json` traz
   `@img/sharp-linuxmusl-x64` e `@img/sharp-libvips-linuxmusl-x64` (e os de glibc para o CI e o
   dev), e o `npm ci --omit=dev` do estágio `prod-deps` instala os opcionais da plataforma do
   container — o binário certo entra na imagem sem mudar o Dockerfile.
**Motivo:** padronizar o que fica no disco e no WhatsApp do paciente (JPEG abre em qualquer
lugar), tirar GPS/EXIF da foto enviada pela atendente e endireitar foto girada, sem pesar no
caminho comum, que já é JPEG.
**Impacto:** `backend/package.json` + `package-lock.json` (`sharp`), `services/image-to-jpeg.ts`
(novo), `media.service.ts` (`prepareOutbound` recebe `fileName`; `storePrepared(tenantId,
prepared)`; `StoredMedia.fileName`; `storeInbound(..., { keepFormat })`), `webhook.routes.ts`,
`conversation.routes.ts`. Docs: API_CONTRACTS §2d "Hardening de mídia" item 5, SERVICES.md.

### D-291: A conversão para JPEG vale também no chat interno e na visita médica (CRMLAB-128)
**Decisão:** o anexo de imagem do chat interno (`InternalChatService.sendAttachment`) e da visita
médica (`addAttachment`, `doctor_visit_attachments`) passa pelo mesmo `convertImageToJpeg` de
D-290, depois do sniff e antes de gravar a linha; `mime_type`, `file_name` e `byte_size` gravados
são os do JPEG. Lá não há figurinha, então só as exceções de animação/HEIC/falha valem.
**Motivo:** o card fala em "anexos de imagem"; os três caminhos gravam no mesmo volume com a mesma
validação (CRMLAB-31), e a foto da visita é justamente a que sai do celular com GPS.
**Impacto:** `internal-chat.service.ts`, `visit.service.ts`. Sem mudança de contrato além do
`mimeType`/`fileName` devolvidos, que já eram "o que foi gravado".

### D-292: O nome do cadastro é propagado na escrita para `conversations.patient_name` (CRMLAB-124, revisa D-059)
**Decisão:** `conversations.patient_name` continua sendo a copia denormalizada lida por todo mundo,
mas passa a **acompanhar** `patients.name`. A função `syncConversationNames(tx, patientId)`
(`patient.repository.ts`) copia o nome do cadastro para todas as conversas ligadas ao paciente,
na mesma transação, em três pontos: PATCH da ficha que mexe em `name`, cadastro completado pelo
`POST /patients` (D-293) e `findOrCreateByPhone` ao religar conversa já existente (a próxima
mensagem também conserta divergência antiga). Regras: (1) o nome do perfil do WhatsApp continua
sem sobrescrever o cadastrado (D-072) — ele só preenche cadastro sem nome, e daí vai à conversa;
(2) cadastro sem nome (`null`/vazio) **não** apaga o nome da conversa; (3) paciente anonimizado
não propaga (a anonimização já limpa as conversas, D-075); (4) `tenant_id` casado dos dois lados
além do RLS. Migração 060 corrige as linhas já gravadas (mesmas regras, idempotente).
`patient_phone`/`patient_email` continuam "o que o canal informou" (D-059 vale para eles).
**Alternativa descartada — ler via JOIN (`COALESCE(p.name, c.patient_name)`):** `patient_name` é
lido em pelo menos dez lugares (lista/detalhe/busca de conversas com índice GIN sobre
`c.patient_name`, payloads de WebSocket, `message.repository` como `sender_name`, timeline da
ficha, Operação, propostas, reengajamento, notificações de aprovação). Trocar todos por JOIN
mexeria na expressão indexada da busca (conflito direto com o CRMLAB-125) e deixaria qualquer
leitor novo esquecido com o bug de volta. Propagar na escrita conserta todos os leitores de uma
vez e os pontos de escrita do nome do paciente são poucos e conhecidos.
**Motivo:** caso de prod de 28/10/2026 — Nova conversa criou paciente e conversa sem nome no
mesmo segundo; o nome foi gravado no paciente 21 s depois (PATCH da ficha) e a conversa ficou
vazia no Atendimento. Formato de telefone descartado como causa (mesmo tamanho dos dois lados e
`patient_id` ligado).
**Impacto:** `patient.repository.ts` (`syncConversationNames`, `update`),
`conversation.repository.ts` (`findOrCreateByPhone`), `patient.service.ts`,
migração 060, SCHEMA.md §2/§45. Frontend: salvar a ficha / cadastrar contato invalida as
consultas de conversas. Editar o nome NÃO emite evento de WebSocket: outra aba/atendente vê o
nome novo quando a lista de conversas for invalidada de novo — na prática o próximo
`conversation.new_message`/`message_updated` de qualquer conversa do tenant, ou ao remontar a tela
(o QueryClient tem `refetchOnWindowFocus: false` e a lista não faz polling). Revisão: não há evento
`conversation.updated`; criar um exigiria tipo novo, injetar o `wsHub` no `PatientService` e mexer
no `ws.ts` que o CRMLAB-122 está mudando, e o payload com o nome iria para o tenant inteiro
(`emitToTenant`), inclusive para quem não enxerga a conversa — ficou de fora; ponto para o Michel.
`POST /conversations` ("Enviar mensagem" da ficha) passou a aceitar `patientName` ausente/`null`:
antes a ficha de contato sem nome mandava o rótulo da tela ("Paciente"), que o upsert gravava como
nome do cadastro e agora a D-292 levaria a todas as conversas.

### D-293: `POST /patients` completa cadastro existente SEM nome em vez de 409 (CRMLAB-124, emenda D-287 item 2)
**Decisão:** quando o telefone já existe (mesmo formato ou variante do nono dígito) num cadastro
**sem nome**, não anonimizado e que quem pede pode editar (`visibilityOf`), o `POST /patients`
completa esse cadastro: grava o `name` e, só se vazios, `email` e `document`, pelo mesmo
caminho do PATCH (audit `update_patient`, propagação D-292). Resposta `201` com o
`PatientDetail` existente (mesmo `id`). Cadastro com nome, anonimizado ou fora do recorte de
escrita continua `409 phone_already_in_use` como antes.
**Motivo:** hipótese 4 do card conferida — antes, cadastrar como contato um número que já tinha
chegado sem nome (webhook sem perfil ou Nova conversa) devolvia 409 e **o nome digitado se
perdia**; a atendente tinha que abrir a ficha e digitar de novo. Completar só o vazio não
sobrescreve dado de ninguém, por isso é a opção conservadora.
**Impacto:** `patient.service.ts` (`completeNameless`), API_CONTRACTS.md (POST /patients).
Ponto para o Michel confirmar: devolver `201` (e não `200`) para um cadastro que já existia.

### D-294: "Pacientes" vira "Contatos" na interface, e a rota `/patients` vira `/contacts` (CRMLAB-126)
**Decisão:** o que a equipe vê passa a chamar a pessoa de **contato**: item "Contatos" do menu,
título e busca da lista, Ficha do contato (cabeçalho, breadcrumb, 404), seções da ficha
(Orçamentos do contato, inativar/reativar, LGPD exportar/anonimizar, avisos do formulário),
painel de contexto e busca do Atendimento ("Buscar contato, telefone ou exame", bloco
"Contatos", "Mostrar/Ocultar contexto do contato"), rótulo de quem mandou mensagem quando não
há nome ("Contato"), coluna da fila na Gestão da Operação, prévia do tema, textos de ajuda de
Canais / Alerta de resposta / Tempo de resposta e o nome do arquivo de exportação LGPD baixado
pela tela (`contato-<id>-<dia>.json`). A rota da tela vira **`/contacts`** e **`/contacts/:id`**
(decisão do Michel); `/patients` e `/patients/:id` redirecionam com `replace`, preservando
query e hash, para favoritos e links salvos. Links internos apontam para a rota nova.
**Fica "paciente" (de propósito):** tudo do código e do contrato — tabela `patients`, rotas da API
`/api/v1/patients`, tipos, nomes de componente/arquivo, chaves de query, `Content-Disposition`
do backend; o que vem do laboratório/LIS/Bitlab — coluna "Paciente" de Busca ativa,
Conciliação e PDF da busca ativa, "Paciente no Bitlab", "Nome do paciente" do atendimento LIS,
filtros e cartões de Propostas ("Buscar paciente", "Sem paciente"); a variável `{paciente}` do
reengajamento e da mensagem pronta (é token de template — trocar quebraria mensagens salvas) e
os textos dessa seção, que a explicam; o aviso de dado de saúde do modal de conexão do WhatsApp;
os nomes de fluxos/fixtures de e2e.
**Motivo:** o cadastro (CRMLAB-121) também serve para quem ainda não é paciente (médico,
responsável, lead); "contato" é o termo que a equipe usa no Atendimento.
**Impacto:** frontend apenas (`routes/`, `pages/Patients`, `components/patients`,
`pages/Attendance`, `components/conversation`, `pages/Settings`), PAGES.md, specs unitários e
`e2e/workflows/flow-8-patient.spec.ts` (+2 testes do redirect). Sem migração, sem mudança de API.

### D-296: Busca por pedaço do nome, sem acento e sem caixa (CRMLAB-125)
**Decisão:**
1. A busca por nome deixa o full-text (`to_tsvector @@ plainto_tsquery`, que só casava palavra
   inteira com radical) e passa a casar **pedaço**: cada palavra digitada vira
   `lower(crm_unaccent(<nome>)) LIKE '%palavra%'`, todas obrigatórias (AND), em qualquer ordem.
   "mar" acha "Maria" e "Marcos"; "silva maria" acha "Maria da Silva"; "jose" acha "José".
2. `crm_unaccent` (043) **antes** do `lower` (o card sugeria o contrário): `lower()` de letra
   acentuada depende do locale do banco; sem acento, tudo é ASCII e funciona em qualquer locale.
   O termo é dobrado no JS (NFD sem marcas + minúscula), espelho da expressão do banco.
3. `%`, `_` e `\` digitados são literais (escape padrão do LIKE). No máximo 6 palavras.
   Conectivos de nome (`de`, `da`, `do`, `das`, `dos`, `e`, `d'`) saem do filtro quando há outra
   palavra no termo ("maria de souza" acha "Maria Souza", como no full-text antigo, que os tinha
   como stopword); sozinhos continuam valendo ("da" acha "Daniela"). O limite de 6 conta depois.
4. Com busca, ordena por relevância antes da ordenação pedida: 0 = nome começa pela 1ª palavra;
   1 = outra palavra do nome começa por ela; 2 = só contém (ou casou por telefone/CPF). Na lista
   do Atendimento, abaixo das fixadas.
5. Telefone e CPF seguem iguais (dígitos, mínimo 3), em OR com o nome.
6. Um helper só para os dois lugares: `repositories/name-search.ts`, usado por
   `patient.repository.ts` (Pacientes, busca de paciente do Atendimento, Nova conversa) e
   `conversation.repository.ts` (lista do Atendimento).
7. Frontend: busca só a partir de 2 caracteres (`lib/search-term.ts`), debounce de 300 ms (o da
   `SearchInput`, que já existia) e o `signal` do TanStack Query cancela o pedido do termo
   anterior (`patientsApi.list` e `conversationsApi.list` aceitam `{ signal }`).
**Motivo:** a equipe digita o começo do nome e espera a lista ir filtrando; o full-text exigia a
palavra inteira e ainda diferenciava acento.
**Impacto:** `name-search.ts` (novo), `patient.repository.ts`, `conversation.repository.ts`,
migração 061 (D-297). Frontend `Patients/List.tsx`, `Attendance/index.tsx`,
`Attendance/ContactSearch.tsx`, `api/patients.ts`, `api/conversations.ts`, `lib/search-term.ts`.
Docs: API_CONTRACTS §2 e §2c, SCHEMA §14 e índices, SERVICES, PAGES. Sem busca (termo vazio ou
de 1 caractere), a ordem da lista é exatamente a de antes: a relevância só entra no `ORDER BY`
quando há termo.

### D-297: Índice trigram condicional ao pg_trgm (CRMLAB-125, migração 061)
**Decisão:**
1. Migração 061 cria `pg_trgm` (`CREATE EXTENSION IF NOT EXISTS`, dentro de um `DO` com
   `EXCEPTION`) e, **só se a extensão existir**, os índices GIN `gin_trgm_ops`
   `idx_patients_name_trgm` e `idx_conversations_patient_name_trgm` sobre a mesma expressão da
   consulta. Se a extensão não puder ser criada, a migração passa e a busca segue correta, sem
   índice.
2. Prod/hml: `pg_trgm` vem no contrib do `postgres:16-alpine` e é "trusted" no PG 13+ — a role dona
   do banco (`MIGRATE_DATABASE_URL`, D-165) cria sem superusuário.
3. Testes: o PGlite traz `pg_trgm` como pacote à parte; o `PgliteDriver.create()` passa
   `extensions: { pg_trgm }`, então os testes exercitam o caminho com índice
   (`name-search.spec.ts` confere que o planner o usa).
4. Plano esperado em tabela grande: `Bitmap Index Scan on idx_*_trgm` → `Bitmap Heap Scan`, com o
   `tenant_id` (RLS) como filtro. Termo de 1–2 letras não gera trigrama útil (o planner tende a
   seq scan) — por isso o mínimo de 2 caracteres no front e o volume pequeno por tenant.
5. Os índices full-text antigos (`idx_patients_name`, `idx_conversations_patient_name`) ficam,
   sem uso. Removê-los é uma migração futura, fora deste card.
6. `CREATE INDEX` **sem** `CONCURRENTLY`: o runner aplica cada migração numa transação, onde
   `CONCURRENTLY` não roda. Bloqueia escrita em `patients`/`conversations` durante a criação —
   aceitável com o volume atual (milhares de linhas, segundos). Se as tabelas crescerem muito,
   índice desse tipo passa a ser criado à mão com `CONCURRENTLY` fora do runner.
**Motivo:** `LIKE '%x%'` não usa B-tree; o trigram é o índice que serve. O condicional evita
quebrar o deploy num ambiente sem a extensão.
**Impacto:** `061_name_search_trigram.sql`, `backend/src/db/pglite-driver.ts`, SCHEMA.md.

### D-298: "Vincular orçamento" na conversa reaproveita o envio do cartão (CRMLAB-129)
**Decisão:**
1. O painel de contexto da conversa (`PatientContext`, seção Propostas) ganha o botão
   **"Vincular orçamento"**, que abre o `LinkBudgetModal`: lista dos orçamentos do Bitlab em
   "Novo orçamento" **sem conversa** (`GET /proposals?status=novo_contato&withoutConversation=true&limit=100`),
   com nº, nome, valor, data de emissão e usuário do Bitlab, selo "Pré-cadastro feito" e busca
   por nome ou nº (no servidor).
2. Filtro novo `?withoutConversation=true` em `GET /proposals` (`conversation_id IS NULL`), com o
   recorte por papel de sempre (atendente: fila comum e as dela). `?search=` só com dígitos passa a
   casar também o `lisBudgetNumber` (sem zeros à esquerda) — vale também para o Pipeline.
3. Ordem: os mais parecidos com o nome da conversa primeiro (`nameSimilarity`, a mesma nota da
   D-203, chip "Mais parecido"); empate e nota zero na ordem do servidor (mais novo antes).
4. Escolher abre o `SendProposalPanel` em modo `send` com a **conversa fixa** (prop
   `conversationId`, sem lista de conversas): mensagem do modelo das Regras com a escolha de
   modelo (A prazo / À vista, D-265) e "Enviar". O envio é o **mesmo** `POST /proposals/:id/send`
   (D-200/D-201): vincula, manda pelo WhatsApp, move para `bitlabSendTarget` (Orçamento enviado, ou
   Negociação com requisição) e quem envia vira dona. **Não existe "só vincular"** (decisão do
   Michel): o vínculo é sempre o envio da mensagem.
5. Sem polling: a lista usa a chave `['proposals', filtros]`, que os eventos WS de proposta já
   invalidam (`proposal.created` quando entra orçamento novo). Depois do envio, a lista de
   propostas da conversa atualiza pela invalidação da mutação.
6. Botão só aparece com a regra "Nascer do orçamento do Bitlab" ligada (D-246) — e **some
   enquanto as Regras carregam**, para não piscar —, com a conversa `active` (o envio exige
   `CONVERSATION_ARCHIVED` fora disso) e com a conversa do canal `whatsapp` (revisão: em
   `sms`/`web`/`direct` o `createFromAgent` só grava a mensagem e nada chega ao paciente; o card
   exige que saia pelo WhatsApp). O `POST /proposals/:id/send` em si não confere o canal — o
   Pipeline já deixava escolher qualquer conversa ativa; endurecer o backend fica para o Michel.
   Conversa **encerrada** esconde o botão, embora responder encerrada pelo Composer a reabra
   (D-273): o envio do cartão (D-200) nunca reabriu; igualar fica para o Michel decidir.
7. Corrida: já era atômica (`lockForSend` com `FOR UPDATE` + `send_claim_id`, D-201). A tela
   traduz `PROPOSAL_ALREADY_SENT` para "O orçamento já foi enviado por outra atendente." (ou
   "Outra atendente está enviando este orçamento agora." com `reason: in_progress`) — vale também
   no painel do Pipeline.
**Motivo:** a atendente não precisa sair do Atendimento para achar o cartão no Pipeline; um
caminho só de envio mantém auditoria, régua de fatos e trava de corrida iguais.
**Impacto:** `shared/types/proposal.types.ts` (`ListProposalsQuery.withoutConversation`),
`proposal.routes.ts`, `proposal.service.ts`, `proposal.repository.ts`; frontend
`components/proposal/LinkBudgetModal.tsx` (novo), `SendProposalPanel.tsx` (prop `conversationId`,
`sendErrorMessage`, `proposal: Proposal`), `PatientContext.tsx` (botão). Sem migração.

### D-299: Na lista do "Vincular orçamento", só os cartões que a pessoa pode enviar; sem exames (CRMLAB-129)
**Decisão:**
1. A lista esconde os cartões em que a pessoa não poderia clicar "Enviar" no Pipeline
   (`canActOnCard`: dona ou fila comum, admin sempre, gestor só com "Mover card de outra
   atendente"). Opção conservadora: mostrar e deixar o servidor recusar com 403 seria pior.
2. **Exames não aparecem**: o CRM não guarda os exames do orçamento do Bitlab (`lis_budgets` só
   tem número, paciente, convênios/valores, data e usuário). Mostrar exames exige trazer o item do
   orçamento na sincronia + migração — fica para card próprio.
**Ponto para o Michel confirmar:** os dois itens acima, e os dois de D-298 item 6 (canal no
backend; reabrir encerrada ao vincular).

### D-300: Confirmação de leitura do chat interno derivada de `channel_reads` — quem é membro (CRMLAB-123)
**Decisão:**
1. "Lida" é derivada, nunca gravada por mensagem: `GET /internal-chat/channels/:id/messages`
   devolve `readState` (`readUpTo` + `readers`), calculado em UMA consulta por canal a partir de
   `channel_reads.last_read_at`. A tela compara `createdAt` de cada mensagem própria com ele.
2. **Membros de um canal comum** (`kind = 'channel'`, público no tenant) = usuários **ativos** do
   tenant, exceto quem pergunta e `platform_operator`. Escolha conservadora: o canal é visível a
   todo mundo do laboratório, então "todos leram" só vale quando todo mundo que pode ler leu — ✓✓
   nunca afirma leitura que não houve. Inativo/desativado sai da conta, então não trava o ✓✓ para
   sempre. Efeito colateral aceito: quem entra na equipe depois e nunca abriu o canal volta a
   deixar as mensagens antigas em ✓ até abrir (ele não leu).
3. **DM**: o membro é o outro participante, mesmo inativo (é uma conversa a dois — se ele nunca
   abriu, não leu).
4. Canal sem outro membro (laboratório de uma pessoa só): nunca ✓✓.
5. Cada leitor traz `readUpTo` = `created_at` da mensagem mais recente até a sua `last_read_at`
   (comparação no SQL, as duas colunas `TIMESTAMP`), e o canal o MENOR entre eles. A tela só compara
   valores da mesma coluna pelo mesmo `toIso` — sem fuso/precisão no meio. Limite aceito: duas
   mensagens no mesmo milissegundo com uma leitura entre elas sairiam iguais.
6. O hover ("Lida por / Ainda não leram") mostra a ÚLTIMA abertura do canal ("abriu dd/mm hh:mm"),
   não o instante exato em que leu aquela mensagem — não há horário por mensagem.
7. Editada mantém o tique (referência é o `createdAt`); apagada não mostra tique.
**Motivo:** o card pede ✓✓ como no WhatsApp sem custo por mensagem; `channel_reads` já existe
(D-068) e serve tanto ao contador quanto à confirmação. A definição de membro precisava ser
explícita porque canal comum não tem lista de membros.
**Impacto:** `shared/types/internal-chat.types.ts` (`InternalChannelReadState`,
`InternalChannelReader`, `internalMessageReadStatus`, `internalMessageReaders`, `channelReadUpTo`);
`internal-chat.repository.ts` (`listChannelReaders`); `internal-chat.service.ts` (`listMessages`).
Frontend: `InternalMessageItem` (tique + hover), `MessagePanel`, `queries.ts`; `MessageStatusTick`
ganhou `title` opcional e passou a ser exportado de `components/conversation`. Sem migração.

### D-301: ✓✓ ao vivo por `internal_chat.channel_read` e leitura com o canal aberto (CRMLAB-123)
**Decisão:**
1. `POST /internal-chat/channels/:id/read` diz, no mesmo `INSERT ... ON CONFLICT` (CTE com a
   leitura anterior), se a leitura passou de alguma mensagem de OUTRA pessoa não apagada. Só então
   emite WS `internal_chat.channel_read` `{ channelId, userId, readUpTo, lastReadAt }`: DM →
   `emitToUser` do outro participante; canal → tenant inteiro. Reabrir canal já lido não emite.
   `readUpTo`/`lastReadAt` saem do mesmo comando, com a mesma regra do `readState`.
2. O frontend **não refaz GET** por esse evento (revisão do card, por causa do CRMLAB-122): num
   canal o evento vai a todas as abas do laboratório a cada leitura de qualquer pessoa, e
   invalidar `GET .../messages` em cada uma recriaria a tempestade de 429. O payload vai direto
   para um store em memória (`stores/internal-chat-reads.store.ts`, mesma exceção da presença do
   paciente, D-226) e a tela junta com o `readState` do último GET (`mergeReadState`, vale a
   leitura de `lastReadAt` mais recente por leitor; leitor fora da lista do servidor é ignorado).
   Zero requisição por evento, com a aba visível ou escondida. Sem polling, sem endpoint novo.
3. Com o canal ABERTO pela pessoa (clique/deep link) e a aba visível, mensagem nova de outra
   pessoa chama `POST .../read` de novo (`useMarkReadWhileOpen`); aba escondida marca ao voltar.
   As marcações são agrupadas em 1,5 s (`MARK_READ_WHILE_OPEN_DEBOUNCE_MS`): uma rajada vira UM
   POST por pessoa; trocar de canal/sair da tela dispara a pendente na hora. Não há laço evento →
   POST → evento: o `channel_read` não mexe nas mensagens, e só mensagem nova de outra pessoa
   agenda POST.
   Antes, quem estava com a DM aberta só "lia" ao clicar de novo no canal — o ✓✓ de quem escreveu
   ficaria cinza enquanto as duas conversavam. O canal auto-selecionado na entrada continua sem
   marcar (D-068 item 1 do `handleSelect`). Efeito colateral: o badge de não lidas do canal aberto
   também passa a zerar sozinho.
**Motivo:** o card pede atualização na hora, sem recarregar, e o CRMLAB-122 está reduzindo
requisições — evento só quando há o que mudar, e nenhum GET por evento.
**Impacto:** `websocket.types.ts`; `internal-chat.repository.ts` (`markChannelRead` devolve
`boolean`); `internal-chat.service.ts`; `frontend/src/api/ws.ts` (um `case`, sem invalidação); `stores/internal-chat-reads.store.ts`;
`pages/InternalChat/queries.ts` (`useMarkReadWhileOpen`) e `index.tsx`. Docs:
`API_CONTRACTS.md` §3b, `FRONTEND_BACKEND.md`, `SERVICES.md` §7, `PAGES.md` §9.

### D-302: Figurinha enviada pelo Atendimento sai das favoritas do laboratório, sem conversão (CRMLAB-127)
**Decisão:**
1. **Origem:** a atendente envia apenas figurinhas **favoritadas** pelo laboratório. Favoritar é
   explícito, pelo menu do balão de uma mensagem `sticker` (recebida ou enviada). Não existe pool
   automático das figurinhas recebidas (uma figurinha pode ser a foto de um paciente, LGPD).
2. **Guarda:** a favorita é uma **cópia** em `sticker_favorites` (por tenant, RLS, `sha256` único,
   `animated`, `created_by`) com arquivo próprio. Não aponta para `message_media`, que cai em
   cascata com a mensagem. Remover é permitido a gestor e a quem favoritou.
3. **Formato:** só `image/webp` (magic bytes), 512×512 lido do cabeçalho, até 100 KB estática ou
   500 KB animada. Fora disso, recusa ao favoritar. Sem conversão no CRM nesta versão.
4. **Envio (QR/Evolution v2.3.7):** `POST /message/sendSticker/{instance}` com
   `{ number, sticker: <base64>, notConvertSticker: true, quoted? }`. A flag é obrigatória: sem
   ela o gateway roda `sharp().webp()`, que não redimensiona e, em base64, descarta a animação.
   Rota e flag conferidas no fonte da tag 2.3.7 (`mediaSticker`, `convertToWebP`). Revisar no
   upgrade da imagem.
5. **Mensagem:** `messageType: 'sticker'` também na saída, sem legenda e sem o nome do
   participante (D-263, como o áudio). Citação (D-221) vale. O balão é o `StickerMessage` (D-236
   item 5).
6. **Cloud API (Meta):** fora. O driver recusa com erro claro (o mesmo do `sendMedia`) e a tela
   esconde o botão. Entra junto com o upload de mídia da Meta (`POST /{phone-number-id}/media`
   + `type: "sticker"` com `id`).
7. **Fora desta versão:** pacote cadastrado pelo gestor e "criar figurinha a partir de imagem"
   (`sharp` → WebP 512×512, depende do CRMLAB-128). Se vier, grava como favorita e reaproveita o
   envio do item 4.
**Motivo:** o arquivo recebido já está no padrão exato do WhatsApp (WebP 512×512, ≤100/500 KB),
então reenviá-lo cru elimina o risco de formato e mantém a animação. A curadoria explícita evita
espalhar a imagem de um paciente para outro.
**Impacto:** migration `sticker_favorites`; `shared/types` (tipos + tetos de bytes);
`evolution-client.ts` (`sendSticker`); `whatsapp.service.ts` (driver: mock/Evolution/cloud_api);
`message.service.ts` (`createStickerFromAgent`); rotas `/stickers` e
`/conversations/:id/stickers`; `Composer` (botão + popover); `MessageBubble` (Favoritar/Remover);
API_CONTRACTS §2d/§Evolution.

### D-303: Nome de mídia sempre com a extensão do MIME no download e no envio ao WhatsApp (CRMLAB-131)
**Contexto:** em 29/10/2026 uma imagem enviada pela Carol ficou com um tique e nunca chegou. A
foto tinha sido baixada de outra conversa pelo ↓ do CRM. A imagem recebida é gravada como
`imagem`, sem extensão, e o CRMLAB-128 mantém o nome quando não reencoda o JPEG. Sem extensão, o
Chrome no Windows salva `image/jpeg` como `.jfif`. Reenviado, o Evolution recalcula o mimetype
pelo nome, grava `mimetype: 'false'` e o WhatsApp nunca entrega. Foram 3 casos de 23 a 29/10,
todos `.jfif`.
**Decisão:**
1. `fileNameWithExtension(fileName, mimeType)` em `shared/types/media.types.ts`: o nome ganha a
   extensão canônica do MIME da allow-list. Extensão conhecida de outro tipo (e os apelidos de
   JPEG `jfif`/`jpe`/`pjpeg`/`pjp`) é **trocada**. Extensão desconhecida é **preservada**, com a
   certa somada no fim. MIME fora da allow-list não mexe no nome.
2. Aplicado em dois pontos de saída: o `filename` do `Content-Disposition` de `GET /media/:id`
   e o `fileName` do `/message/sendMedia` no `evolution-client`.
3. O banco **não muda**: nenhuma migração, e o nome gravado continua o original. O lightbox da
   conversa passa a tratar como "sem legenda" o `content` igual ao nome servido sem a extensão
   (as imagens antigas têm `content = 'imagem'`).
**Motivo:** corrigir na saída cobre também a mídia já gravada e qualquer arquivo com extensão
estranha que a atendente anexar, sem reescrever `content`/`file_name` (D-236 item 8).
**Impacto:** `shared/types/media.types.ts`, `media.routes.ts`, `evolution-client.ts`,
`useConversationImages.ts`; API_CONTRACTS §2d (GET /media) e §Evolution (sendMedia).

## 2026-10-31 — Sincronização do LIS com janela sobreposta (CRMLAB-133)

### D-304: Janela incremental 3 h antes da marca, grava só o que falta, e rede diária às 03:00 (CRMLAB-133)
**Contexto:** em 30/10/2026 as atendentes do Santé reclamaram que orçamentos não viravam cartão.
A sincronização estava saudável (a cada 30 s, sem erro), mas a API tinha 27 orçamentos emitidos
naquele dia e o CRM 23: faltavam 71459, 71462, 71468 e 71479. `DATA_ORÇAMENTO` é a hora em que o
orçamento foi **iniciado**, não a hora em que foi salvo (a numeração sai fora da ordem do horário).
Um orçamento salvo depois de outro mais novo chega ao Bitlab com data anterior à marca d'água. A
janela começava **na** marca, então ele nunca voltava. Mesmo que voltasse, a D-249 descartava a
resposta inteira quando a `marcaDagua` não andava, e ela não anda nesse caso: o 71480 (10:29:43) já
tinha chegado quando o 71479 (10:28:52) apareceu. É a mesma falha que a sync completa de 25/10 achou
(25 orçamentos). Recuperação em 31/10 recuando a marca para 25/10: +8 cartões.
**Decisão:**
1. **Janela sobreposta:** em `incremental` com marca, `dataInicio` = marca − 3 h
   (`WINDOW_OVERLAP_MS`). Sem marca, e no `full`, nada muda (`initialDays`).
2. **Grava só o que falta:** cada linha da API ganha `changedAt` = a maior entre emissão, pagamento
   e estorno (o mesmo critério do filtro `alteracao`). Linha com `changedAt` **na marca ou depois**
   segue a D-249 (marca que não andou = nada novo). Linha **antes** da marca entra só se o orçamento
   não existe em `lis_budgets`, ou se o pagamento dela (`payment_key`) não está no extrato ou mudou
   de situação. Linha sem `changedAt` (planilha, teste) conta como nova. Rodada sem nada a gravar
   continua sem `lis_imports`. Linha atrasada gravada sai no log `lis_sync.late_rows`.
3. **Rede de segurança diária:** o primeiro tique do **agendador** a partir das 03:00 de Brasília
   (`CATCH_UP_HOUR`) começa em ontem 00:00, com o mesmo filtro do item 2. A data fica em
   `lis_sync_settings.last_full_scan_on`, coluna que a D-253 deixou sem uso (**sem migração**). A
   primeira carga (sem marca) vale como a rede do dia. "Sincronizar agora" nunca faz a rede.
4. **Emenda à D-249 item 2 e à D-253 itens 1 e 2:** a janela não começa mais na marca, e a coluna
   `last_full_scan_on` volta a ser gravada. A marca continua sem recuar e a releitura de 90 dias da
   D-189 continua fora.
**Motivo:** reler é idempotente (`lis_budgets` por número, extrato por `payment_key`, proposta do
Bitlab por `lis_budget_number`), mas regravar 3 h de linhas a cada 30 s encheria `lis_imports` e
reprocessaria a régua à toa. Filtrar pelo que falta mantém a rodada vazia vazia. 3 h cobrem o caso
visto (minutos); a rede diária cobre quem deixa o orçamento aberto por mais tempo.
**Impacto:** `bitlab-client.ts` (`changedAt`, `shiftBitlabDateTime`), `lis-spreadsheet.ts`
(`LisSpreadsheetRow.changedAt`), `lis-sync-settings.repository.ts` (`startRun`, `finishRun`,
`knownBudgets`), `lis-sync.service.ts`; testes `lis-sync.spec.ts`, `lis-payments.spec.ts`,
`bitlab-client.spec.ts`; SERVICES §24, BUSINESS_RULES §11.10, SCHEMA `lis_sync_settings`,
API_CONTRACTS §10.3. **Deploy:** sem migração e sem variável nova.

### D-305: "Primeiro contato" e o aviso na tela (CRMLAB-134)
**Contexto:** em 04/11/2026 o WhatsApp restringiu o número do Santé por ~24 h ("mensagens
automáticas ou em massa") e encerrou a sessão (Evolution `close`, statusReason 401). O volume total
não era de disparo (≈500 mensagens de atendente por dia), e o primeiro contato também não: em 14 dias foram 64
conversas começadas por mensagem **nossa** (≈5 por dia útil), 83% com resposta do paciente. A
primeira leitura (≈40–50 por dia) contava errado, somando conversas que o paciente começou. O que
pesa é o conjunto: canal não oficial (QR), número pareado em 22/10, ≈400–650 mensagens por dia útil
com picos de 100 por hora. O primeiro contato é o único desses fatores que o CRM controla sem mudar
de canal, e por isso entra como rede de segurança.
**Decisão:**
1. **Primeiro contato** = enviar para uma conversa sem **nenhuma** mensagem do paciente
   (`sender_type = 'patient'`) e sem nenhuma mensagem de atendente (`sender_type = 'agent'`) que não
   tenha falhado. Mensagem de sistema não conta. Conversa já contatada antes (o paciente só não
   respondeu) não é primeiro contato.
2. `Conversation.patientHasWritten` (boolean, sempre presente): `EXISTS` de mensagem do paciente. Vem
   na lista e no detalhe (`LIST_COLUMNS`). Índice parcial novo `idx_messages_patient_conversation`
   (062).
3. **Aviso, não bloqueio:** o painel de envio do orçamento mostra faixa de atenção quando a conversa
   escolhida tem `patientHasWritten = false` ("Este paciente nunca escreveu para o laboratório…").
   "Nova conversa" mostra o mesmo aviso sempre (o número ainda não foi resolvido). Quem bloqueia é o
   limite da D-306.
**Motivo:** a atendente não tem como saber, olhando a lista, que aquela conversa foi aberta por ela
mesma. O aviso muda o hábito (pedir que o paciente escreva primeiro) sem travar o atendimento.
**Impacto:** `conversation.repository.ts`, `shared/types/conversation.types.ts`,
`SendProposalPanel.tsx`, `NewConversationModal.tsx`; migração 062; API_CONTRACTS (Conversation),
SCHEMA (índices de `messages`), PAGES (Atendimento, painel de envio).

### D-306: Limite de primeiros contatos por hora no WhatsApp por QR (CRMLAB-134)
**Contexto:** D-305. Rede de segurança contra rajada de primeiros contatos; no ritmo medido (≈5 por
dia útil) o teto não é atingido.
**Decisão:**
1. Regra nova `FunnelRules.firstContactLimit = { enabled, perHour }`, padrão **`{ enabled: true,
   perHour: 8 }`** (faixa 1–60). Vale para todo laboratório a partir do deploy, inclusive os que já
   gravaram regras (o merge com o padrão preenche a chave ausente). Gestor e admin mudam em
   Configurações → Regras.
2. Só vale com o canal WhatsApp **ativo por QR** (`isQrWhatsAppActive`, D-214). A Cloud API oficial
   tem as próprias regras da Meta.
3. Janela **móvel de 60 min**: conta as conversas de WhatsApp do laboratório sem mensagem do paciente
   cuja primeira mensagem de atendente não falhada é da última hora. Se a conta já é `perHour`, um
   novo primeiro contato (D-305 item 1) é recusado **antes** de gravar a mensagem: nada vai para o
   canal e nada fica `failed`.
4. Vale para o Composer (texto e anexo), o envio do orçamento pelo cartão, a "Nova conversa" e o
   "tentar de novo" de mensagem que falhou. Automações (fora do horário, reengajamento) não passam por
   aqui: respondem a quem já escreveu ou seguem conversa já contatada.
5. Erro **409 `FIRST_CONTACT_LIMIT_REACHED`** com `details: { limit, retryAt }` (ISO UTC: quando o
   contato mais antigo da janela sai dela). Não é 429: o client HTTP repete 429 sozinho (D-288), e
   aqui repetir não adianta. Na "Nova conversa", a conversa criada continua existindo e o erro leva
   `conversationId`, como no `MESSAGE_SEND_FAILED`.
6. Sem fila: a fila do WhatsApp é em memória e síncrona (D-011), então "segurar para enviar depois"
   se perderia num reinício. A tela diz até quando esperar.
7. Corrida: dois envios simultâneos podem passar do limite por 1. Aceito; o objetivo é cortar
   rajada, não contar exato.
**Motivo:** o aviso da D-305 depende do hábito; o limite é a trava que não depende de ninguém
lembrar. 8 por hora fica bem acima do ritmo normal do Santé e corta só rajadas.
**Impacto:** `shared/types/funnel-rules.types.ts`, `funnel-rules.service.ts` (`leafError`),
`first-contact.repository.ts` e `first-contact.service.ts` (novos), `message.service.ts`,
`conversation.service.ts`, `api.types.ts` + `errors.ts`, `Rules.tsx` + `FirstContactLimitSection.tsx`,
tratamento do erro no painel de envio, Composer e Nova conversa; API_CONTRACTS (funnel rules, erros),
API_ERRORS, SERVICES, PAGES (Regras).

### D-307: Motivo da última queda do WhatsApp por QR na tela de Canais (CRMLAB-134)
**Contexto:** o motivo da queda (D-184) só existia no log do backend e no evento WS do momento.
Quem abria Canais depois via só "Conectar WhatsApp", e reconectar durante uma restrição arrisca o
banimento do número.
**Decisão:**
1. `tenant_channels` ganha `disconnected_at TIMESTAMPTZ` e `disconnect_reason TEXT` (`manual` |
   `logged_out` | `other`, CHECK) e `disconnect_status_code INTEGER` (migração 062).
2. **Gateway** (`CONNECTION_UPDATE` `close`): `logged_out` quando statusReason = 401, senão `other`.
   Não sobrescreve um `manual` nem rebaixa um `logged_out` enquanto o canal segue desconectado (o
   gateway repete `close`, e o logout pela tela também chega como 401).
3. **Desconectar pela tela:** sempre `manual`. Conectar limpa as três colunas.
4. `GET /settings/channels/whatsapp/status` ganha `lastDisconnect: { at, reason, statusCode } | null`
   (`null` quando conectado ou sem registro).
5. Tela de Canais, desconectado: `logged_out` mostra faixa de atenção "O WhatsApp encerrou a sessão
   em <data>: o aparelho foi desvinculado no celular, removido pelo WhatsApp ou a conta foi
   restringida. Confira o celular antes de reconectar: se aparecer 'conta restringida', espere o
   prazo terminar." `other` mostra "Desconectado desde <data>". `manual` não mostra faixa.
**Motivo:** o aviso precisa estar onde está o botão de reconectar, para quem chega horas depois.
**Impacto:** `channel-settings.repository.ts`, `channel-settings.service.ts`, `webhook.routes.ts`,
`shared/types/settings.types.ts`, `Channels.tsx`; SCHEMA §15, API_CONTRACTS §6.1, PAGES §10.
**Deploy:** migração 062 (só `ADD COLUMN` nulo e índice parcial), sem variável nova.

### D-308: WhatsApp Cloud API (Meta direta) como modo de canal por laboratório (CRMLAB-135)
**Contexto:** a restrição de ~24 h do número do Santé por QR (D-305/D-306) mostrou o risco do canal
não oficial. O laboratório precisa poder operar pela API oficial da Meta (`connection_mode =
'cloud_api'`, que já existe no schema desde D-064/Onda 7 como padrão, mas hoje só tem envio de
texto e nenhum contrato de template, janela, webhook de status ou custo). Este épico (CRMLAB-135,
filhos 136–141) completa o modo. **Contrato escrito antes do código (regra zero).**
**Decisão:**
1. **Modo por laboratório:** `tenant_channels.connection_mode ∈ { 'qr', 'cloud_api' }`
   (inalterado). Novo endpoint admin `PUT /settings/channels/whatsapp/mode` (API_CONTRACTS §6.2)
   troca o modo. Superseda a frase de PAGES §10 "não há caminho de volta para `cloud_api` pela UI".
2. **Trocar de modo não apaga nada:** `messages`, `conversations`, `message_media` e o histórico
   continuam intactos; só muda o driver dali em diante. A troca **não** chama o gateway Evolution
   (não desloga a sessão QR; "Desconectar" continua sendo um gesto à parte, D-307).
3. **Credenciais da Cloud API por laboratório:** `phone_number_id` e `api_token` (já existem em
   `tenant_channels`) e `waba_id` (coluna nova, migração 063). O **token** é cifrado em repouso
   como as demais credenciais de canal (AES-256-GCM, `secret-box.ts`, `CHANNEL_SECRET_KEY`, D-076),
   write-only (nunca volta em resposta nem log). `waba_id` e `phone_number_id` são identificadores
   públicos do provedor e ficam em claro, como `phone_number_id` já é.
   **Emenda de 05/11/2026 (revisão do CRMLAB-138, aprovada pelo Michel):** o token da Meta mora
   numa coluna própria, `cloud_api_token` (migração 063). `api_token` fica só para a apikey da
   instância Evolution do QR. Com uma coluna só, parear o QR apagava o token da Meta e a troca
   `qr → cloud_api` ficava impossível, o que contrariava "deixar a troca reversível". A migração
   move o token das linhas já em `cloud_api`; a apikey do Santé (em `qr`) não é tocada.
4. **Modo não configurado é erro de negócio:** laboratório em `cloud_api` com `phone_number_id`,
   `waba_id` ou token da Meta (`cloud_api_token`) ausentes recebe **`CHANNEL_CLOUD_API_NOT_CONFIGURED` (409)** em
   qualquer envio, na listagem de templates e ao tentar trocar para `cloud_api`. Meta fora do ar ou
   recusando credencial na listagem de templates: `CHANNEL_CLOUD_API_UNAVAILABLE` (503). Nunca 500.
5. **Sem fallback de env para as três credenciais no driver real** (mesma disciplina do
   `qrInstanceApiKey`, SERVICES §16.1): um segredo/identificador de outro laboratório ou da
   instalação não pode enviar pelo número de quem não o configurou. O driver mock de dev/CI
   (`WHATSAPP_API_URL` vazia) segue sem exigir credencial fora de produção; em `NODE_ENV=production`
   só com `WHATSAPP_CLOUD_API_MOCK=true`, ligado apenas na hml (laboratório de treinamento). Produção
   sem a URL da Meta e sem essa variável recusa a Cloud API com **`CHANNEL_CLOUD_API_UNAVAILABLE`
   (503)** no envio e no `PUT /mode` (decisão de 05/11/2026: prod e hml rodam com o mesmo
   `NODE_ENV`, e o mock em prod faria a mensagem aparecer enviada sem nunca chegar ao paciente). **Aprovado pelo Michel em 05/11/2026:** estreita D-073 (fallback
   de env campo a campo) para `phone_number_id`, `waba_id` e token da Meta; o segredo do webhook e
   a URL da API continuam vindo da env quando a linha não tem.
   **Mock no `PUT /mode` (05/11/2026):** onde o mock vale (acima), a troca para `cloud_api` também
   não exige credencial. **QR ainda pareado em `cloud_api` (05/11/2026, "aceita e avisa"):** a sessão do QR
   segue viva depois da troca (item 2); mensagem do paciente para esse número continua entrando
   pelo webhook do Evolution, para não perder contato, e a tela de Canais avisa que o QR ainda está
   pareado e oferece desconectar. A resposta sai pela Meta.
   **`CHANNEL_CLOUD_API_NOT_CONFIGURED` é pré-checagem:** recusa antes de gravar a mensagem (texto,
   anexo, "tentar de novo" e envio do cartão, que passa pelo mesmo envio), com `details: { missing }`
   só — nada fica `failed`.
6. Reengajamento (D-214), mensagem fora do horário/saudação (D-264) e teto de primeiros contatos
   (D-306) **continuam só QR**; D-214 permanece válido (a janela de 24 h abaixo é o motivo).
**Motivo:** reduzir o risco de banimento sem perder histórico, e deixar a troca reversível.
**Impacto:** API_CONTRACTS §6/§6.2, SCHEMA §15, SERVICES §11/§35, API_ERRORS, SECURITY; PAGES §10
(frase de "sem volta" fica superada, a tela é do CRMLAB-135 frente UI).

### D-309: Templates aprovados da Meta — listar e enviar (CRMLAB-136)
**Decisão:**
1. **Fonte:** os templates vêm da Meta (`GET /{waba_id}/message_templates`), **não** são cadastrados
   no CRM. O CRM só lista os de `status = APPROVED`, da categoria `MARKETING` ou `UTILITY`
   (`AUTHENTICATION` fica de fora: é código de verificação, não atendimento). Sem tabela local;
   cache em memória por laboratório, 5 min, invalidado ao trocar credencial/modo.
2. **Shape** (`WhatsAppTemplate`): `name`, `language` (ex. `pt_BR`), `category`
   (`marketing | utility`), `body` (texto com `{{1}}`, `{{2}}`), `variables`
   (`[{ index, example }]`, derivado do corpo). Templates com cabeçalho/botão/mídia **não** entram
   nesta entrega (só corpo com texto) e são omitidos da lista.
3. **Envio:** `POST /conversations/:id/messages` ganha `template: { name, language, variables:
   string[] }` (exclusivo de `content`). O backend confere nome+idioma na lista aprovada
   (`NOT_FOUND`, `resource: "whatsapp_template"`), exige uma variável por `{{n}}` (senão
   `VALIDATION_ERROR`, `details.fields.template.variables`) e grava `messages.content` = corpo já
   preenchido (o atendente e o paciente leem o mesmo texto).
4. **Categoria na mensagem:** colunas novas em `messages` (migração 064 — uma por card, 05/11): `template_name`,
   `template_language`, `template_category` (`marketing | utility`). A categoria de **cobrança**
   (D-312) é outra coluna. Template é válido dentro e fora da janela de 24 h.
   **Complemento de 06/11/2026 (CRMLAB-136, com o OK do Michel):** a Nova conversa
   (`POST /conversations/whatsapp`) também aceita `template` — é o primeiro contato pela Cloud API;
   modelo conferido antes de criar a conversa. `messages.template_variables` (JSONB, 064) guarda as
   variáveis para o "tentar de novo" reenviar o mesmo modelo. Rodapé também fica fora (só `BODY`).
5. **Nome do conceito:** "template" aqui é o da Meta. Não confundir com os modelos de texto das
   Regras (`sendMessage.templates`, D-265), que continuam sendo texto livre do
   CRM e, no `cloud_api`, só saem dentro da janela.
**Impacto:** API_CONTRACTS §2 e §6.2, SCHEMA §47, SERVICES §35; `shared/` (tipos) na frente de código.

### D-310: Janela de 24 h no `cloud_api` e `WHATSAPP_WINDOW_CLOSED` (CRMLAB-137)
**Decisão:**
1. **Regra:** no canal WhatsApp em `cloud_api`, **texto livre e anexo** só saem se a última mensagem
   do **paciente** (`sender_type = 'patient'`, não apagada) na conversa tem menos de 24 h
   (`agora − created_at < 24 h`, relógio do **banco**, `now()`, o mesmo que carimba `created_at`).
   Fora disso, **só template** (D-309).
   Conversa sem nenhuma mensagem do paciente = janela fechada (primeiro contato só por template).
   **Emenda de 05/11/2026 (Michel):** só conta fala do paciente que **chegou pelo webhook da Meta**
   (`messages.received_via = 'cloud_api'`; o webhook do QR grava `evolution`) **depois de o canal
   entrar em `cloud_api`** (`tenant_channels.cloud_api_since`, carimbada por trigger a cada entrada
   em `cloud_api`; as duas colunas na migração 066). Fala recebida pelo QR — antes da troca ou com a
   instância ainda pareada — e mensagem antiga (sem origem) não abrem a janela: a Meta não as
   reconhece e recusaria com 131047. A troca de modo reinicia a janela.
2. **Erro:** **`WHATSAPP_WINDOW_CLOSED` (409)**, `details: { conversationId, lastPatientMessageAt |
   null, windowClosedAt | null }`. Nada é gravado nem enviado (mesma disciplina de D-306: recusa
   antes de gravar; nada fica `failed`). Vale para `POST /conversations/:id/messages` sem
   `template`, `POST /conversations/:id/attachments`, retry de mensagem e o envio do cartão
   (`POST /proposals/:id/send` e `/resend`). Não é `MESSAGE_SEND_FAILED`: o CRM sabe de antemão.
   **Nova conversa (`POST /conversations/whatsapp`, 05/11/2026):** número novo nasce como conversa
   vazia e recebe o 409 com `conversationId` (paciente nunca escreveu). Conversa que já existia é
   checada **antes** de reabrir a encerrada ou trocar o canal: o 409 não muda nada nela. A mesma
   pré-checagem roda no controller do Composer antes de reabrir, assumir a fila ou guardar mídia.
3. **Tela:** `GET /conversations/:id` ganha `whatsappWindow: { open, remainingSeconds, expiresAt,
   lastPatientMessageAt } | null` (`null` fora de `cloud_api`), para o Composer trocar para "só
   template" sem tentativa e erro. Só no detalhe, não na listagem (05/11/2026).
4. **Corrida com a Meta:** se o CRM achou a janela aberta e a Meta recusa por janela (erro 131047),
   o status `failed` do webhook vale e a mensagem fica `failed` (retry passa pela regra 2).
5. **Reengajamento (D-214) fica excluído do `cloud_api`**; nada muda ali. Mensagens automáticas
   (D-264) respondem a uma mensagem do paciente, logo estão dentro da janela; continuam só QR.
6. Em `qr` **nenhuma** dessas regras vale (a janela é regra da Meta).
**Impacto:** API_CONTRACTS §2, API_ERRORS, BUSINESS_RULES §18, SERVICES §35; `ApiErrorCode`
(`shared/`) na frente de código.

### D-311: Webhook da Meta — verificação, assinatura e status sem regressão (CRMLAB-139)
**Decisão:**
1. **Handshake de verificação:** `GET /webhooks/whatsapp/:tenant` com `hub.mode=subscribe`,
   `hub.verify_token`, `hub.challenge`. Token igual (tempo constante) a
   `WHATSAPP_WEBHOOK_VERIFY_TOKEN` → `200` com o `hub.challenge` em texto puro. Qualquer outra
   coisa (token errado, canal inativo, tenant desconhecido) → `403` sem corpo. É a **única**
   exceção à regra "200 sempre" do §2b, e só no GET (a Meta exige o eco).
2. **Assinatura:** `POST` continua com `x-hub-signature-256` (HMAC-SHA256 do corpo **cru**), segredo =
   `webhook_secret` do laboratório, senão `WHATSAPP_WEBHOOK_SECRET` (o *App Secret* do app Meta —
   D-073 inalterado). Verificada antes de qualquer escrita, resposta sempre `200 {received:true}`.
3. **Status:** `statuses[].status ∈ sent | delivered | read | failed` → `messages.status`, casando
   por `external_message_id` **e `tenant_id`**. Ordem `pending < sent < delivered < read`; **nunca
   rebaixa** (um `delivered` atrasado não apaga o `read`); `failed` só a partir de `pending`/`sent`
   (D-225). Status de mensagem desconhecida: ignorado com log (sem erro). Cada mudança emite
   `message.status_updated` no WS.
4. **Mensagem do paciente:** `entry[].changes[].value.messages[]`, texto → `findOrCreateByPhone` +
   `createFromPatient` (caminho único, D-033), idempotente por `external_message_id`. **Mídia
   recebida** pela Cloud API fica para o CRMLAB-140 (D-313).
5. `failed` guarda `errors[0].code` só em log estruturado (sem PII); não há coluna nova.
6. O `value.metadata.phone_number_id` do payload é conferido com o `phone_number_id` do
   laboratório resolvido pelo slug; divergente → descartado com log (mesmo princípio da guarda de
   `instance` do Evolution).
**Impacto:** API_CONTRACTS §2b, SECURITY (Webhooks), SERVICES §35; env nova `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
(infra), opcional (ausente = GET sempre 403).
**Implementado no CRMLAB-139 (06/11/2026):** a Meta manda mensagens e status para a **mesma** URL;
o `POST /webhooks/whatsapp/:tenant` trata os dois (antes, status só pela rota `/status`, que a Meta
não usa). A conferência do `phone_number_id` descarta o `value` inteiro (mensagens e status).
**Complemento de 06/11/2026 (revisão do CRMLAB-139):**
- item 6 **falha fechado**: `value` sem `metadata.phone_number_id`, ou laboratório sem número
  configurado, é descartado — o segredo do HMAC pode ser o App Secret da instalação inteira;
- formato plano (`{ from, text }`) só com o driver mock (regra de D-308 item 5);
- aviso da Meta fora do anti-replay de D-149 (a Meta reentrega o mesmo corpo; idempotência vem do
  `external_message_id` e da ordem de status);
- `reaction` vira reação (D-222), `system`/`request_welcome` são ignorados; botão, lista,
  localização e contato viram texto legível; `context.id` vira citação (D-221);
- um app Meta tem um callback só: com mais de um laboratório no mesmo app, cada WABA recebe na
  própria URL por `override_callback_uri` (DEPLOYMENT);
- corpo com `entry[]` é sempre lido como da Meta, mesmo vazio ou todo descartado: nunca cai no
  formato plano (2ª revisão);
- **limitação conhecida:** sem anti-replay, uma reação reentregue pela Meta **depois** da remoção
  dela volta a aparecer (a Meta não garante ordem). Aceito por ora: só afeta o emoji, e perder
  mensagem na reentrega seria pior.

### D-312: Custo da Cloud API — categorias, tabela de preços em configuração (CRMLAB-141)
**Decisão:**
1. **Categorias de cobrança** (`pricing_category`): `service`, `utility`, `marketing`,
   `authentication`. Texto livre/anexo dentro da janela = `service`; template = a categoria do
   template (D-309). Quando o webhook de status traz `pricing.category`, ele **vence** a estimativa
   (a Meta é quem cobra); valor fora das quatro (ex. `referral_conversion`) é ignorado com log.
2. **Tabela de preços em configuração, não no código:** tabela `whatsapp_price_table` (SCHEMA §),
   **global da instalação** (preço é da Meta, igual para todos os laboratórios; sem `tenant_id`,
   como `tenants`), linhas `(category, price_brl, effective_from)`; vale a linha mais recente com
   `effective_from <=` a data da mensagem. Seed da migração 065 com os valores oficiais em BRL
   vigentes desde **01/10/2026**: marketing **0,3217**, utility **0,035**, authentication
   **0,035**, service **0,035**. Reajuste = nova linha, sem deploy.
3. **Franquia:** as **1.000 primeiras mensagens `service` do mês civil** (America/Sao_Paulo) **por
   número** (`phone_number_id`) são grátis. A partir da 1.001ª, preço de `service`. As demais
   categorias nunca são grátis.
4. **Custo é calculado na leitura, não gravado por mensagem** (a franquia depende da ordem e o
   preço pode ganhar linha nova): `GET /settings/channels/whatsapp/usage?month=YYYY-MM`
   (admin/gestor) devolve, por categoria, quantidade, quantidade grátis e custo estimado em BRL.
   Só conta mensagens de atendimento (`sender_type = 'agent'`/`system` enviadas pelo CRM) com
   status `sent` ou posterior; `failed` não conta. **É estimativa**, não fatura da Meta.
5. Coluna nova `messages.pricing_category` (migração 065), preenchida no envio e corrigida pelo status.
6. Vale só para `cloud_api`; `qr` não tem custo por mensagem (`pricing_category` fica `NULL`).
**Impacto:** API_CONTRACTS §6.2, SCHEMA §47, SERVICES §35.
**Implementado no CRMLAB-141 (06/11/2026):**
- a categoria é gravada na **confirmação** do envio, só quando ele saiu pela Cloud API (o
  `WhatsAppService` devolve por onde saiu): se o modo mudar no meio, vale o caminho real;
- "por número" = por laboratório: o laboratório tem um número da Meta só (`tenant_channels`);
- envio confirmado pelo QR grava `pricing_category = NULL`, inclusive o reenvio de uma mensagem que
  tinha saído pela Meta (item 6);
- o preço exibido (`unitPrice`) é o vigente no fim do mês (ou hoje no mês corrente); o custo soma
  mensagem a mensagem pelo preço da data de cada uma;
- a tela é um bloco "Uso e custo do WhatsApp (API oficial)" em Canais & Equipe (gestor e admin, só
  com o canal em `cloud_api`), com seletor de mês (PAGES §10).

### D-313: Anexos pela Cloud API ficam fora da entrega do CRMLAB-135 (CRMLAB-140)
> **Superada pelo D-314 (CRMLAB-140, 06/11/2026):** anexo pela Cloud API envia e recebe; o aviso de
> texto abaixo vale só quando o download da mídia não dá certo.
**Decisão:** **fora desta entrega**: envio de anexo (imagem, áudio, PDF, vídeo) e recebimento de
mídia pela Cloud API. Exigem upload prévio de mídia à Meta (`POST /{phone_number_id}/media`, id de
mídia) e download autenticado de mídia recebida (hoje não existe). Vale o comportamento atual:
`POST /conversations/:id/attachments` em `cloud_api` recusa com erro claro
(`MESSAGE_SEND_FAILED`, já documentado) — a regra da janela (D-310) **antecede** essa recusa;
mídia recebida pela Meta não é baixada. **Pendência registrada para o CRMLAB-140** (também em
STATUS.md). Até lá, laboratório que precisa de anexo fica em `qr`.
**Emenda de 06/11/2026 (CRMLAB-139):** mídia recebida pela Meta **entra** como texto com um aviso
("[Recebido pela API oficial: imagem — o anexo ainda não aparece no CRM. Se precisar, peça ao
paciente que descreva por texto.]", com a legenda antes, quando há), `received_via = 'cloud_api'`.
Forma neutra de propósito (sem concordância de gênero) e sem "veja no celular": número na Cloud
API não fica no app do WhatsApp. Descartar escondia da atendente que o paciente
escreveu e deixava a janela de 24 h fechada no CRM enquanto a Meta a considera aberta.
**Impacto:** nenhum código; API_CONTRACTS (nota em attachments), STATUS (pendência).

### D-314: Anexos pela Cloud API — envio por upload à Meta e recebimento baixado da Meta (CRMLAB-140)
**Contexto:** D-313 deixou anexo fora da primeira entrega da Cloud API. A Meta aceita menos formatos
que o QR e exige upload prévio da mídia; a mídia recebida chega como id, não como arquivo. Decisões
do Michel em 06/11/2026: recado de voz convertido no servidor; formato não aceito recusado com aviso
claro; o card inclui o recebimento.
**Decisão:**
1. **Envio (`cloud_api`):** o driver da Meta sobe o arquivo em `POST /{phone_number_id}/media`
   (multipart: `file`, `type`, `messaging_product=whatsapp`) e manda `type: image|audio|video|document`
   com `{ id }` (+ `caption`, menos em áudio; `filename` em documento; `context.message_id` ao citar).
   Um upload por envio (o "tentar de novo" sobe de novo; id de mídia da Meta vence em 30 dias).
2. **Formatos aceitos pela Meta** (tabela única `CLOUD_API_MEDIA_RULES` em `shared/types/media.types.ts`),
   conferidos sobre o arquivo **já preparado** (imagem já convertida para JPEG pelo D-290):
   imagem `image/jpeg`, `image/png` até **5 MB**; áudio `audio/aac`, `audio/amr`, `audio/mpeg`,
   `audio/mp4`, `audio/ogg` até 16 MB; vídeo `video/mp4`, `video/3gpp` até 16 MB; documento PDF,
   Word, Excel, PowerPoint (OOXML e legado) e `text/plain` (até o teto do CRM, 15 MiB). Fora disso
   (GIF/PNG animado, WebP animado, `video/quicktime`, `video/webm`, `text/csv`) → `VALIDATION_ERROR`
   com `fields.mimeType` = mensagem com os formatos aceitos e `details.reason =
   'cloud_api_media_type'`; imagem acima de 5 MB → `MEDIA_TOO_LARGE` com `details.max` = 5 MB e
   `details.reason = 'cloud_api_image_limit'`. Recusa **antes de gravar** e antes de reabrir/assumir
   (mesmo ponto do `prepareOutbound`, D-273), **antes** de credencial e janela. PNG animado (o sniff
   o rotula `image/png`) é recusado como o GIF animado. O "tentar de novo" confere igual.
3. **Recado de voz:** `audio/webm` (gravação do navegador) é convertido para `audio/ogg` (Opus) com
   **ffmpeg** na hora do envio à Meta; o CRM continua guardando e mostrando o original. ffmpeg entra
   na imagem de produção do backend (`apk add ffmpeg`). Sem ffmpeg ou conversão que falha → o envio
   falha como qualquer falha de canal (`MESSAGE_SEND_FAILED`, mensagem `failed`, "tentar de novo").
   Conversão e conferência de formato rodam **uma vez, fora da fila** (não repetem); upload + envio
   têm no máximo 2 tentativas (12 s + 10 s cada), para o pedido caber nos 60 s do proxy.
4. **Recebimento:** mensagem da Meta com mídia (`image`, `audio`/voz, `video`, `document`, `sticker`)
   é **baixada**: `GET /{media_id}` (Bearer do laboratório) devolve `url`, `mime_type` e `file_size`;
   `GET url` (Bearer) devolve o arquivo. O token só vai para endereço `https` da própria Meta
   (`graph.facebook.com`, `*.fbsbx.com`, `*.whatsapp.net`, `*.fbcdn.net` ou a mesma origem de
   `WHATSAPP_API_URL`). Arquivo gravado como no QR (`MediaService.storeInbound`: allow-list, sniff,
   imagem vira JPEG, figurinha mantém o formato), `messageType` pelo MIME gravado, `content` =
   legenda ou nome do arquivo, `attachmentUrl = /api/v1/media/:id`, `received_via = 'cloud_api'`.
5. **Download que não dá certo não perde a mensagem:** sem URL da Meta (driver mock), arquivo acima de
   15 MiB (`file_size` ou bytes), timeout (10 s por chamada), resposta de erro ou host fora da lista →
   a mensagem entra com o **aviso de texto do D-313** (com a legenda) e log
   `whatsapp.inbound_media_fallback` com o motivo (sem PII). O download roda dentro do webhook; a
   reentrega da Meta é idempotente pelo `external_message_id`. **Emendado em 17/12/2026 (CRMLAB-218,
   abaixo):** falha passageira repete antes de cair no aviso, e o texto do aviso mudou.
**Supera:** D-313 (fora da entrega) e o aviso de texto do D-313 como regra — ele fica só como
fallback (item 5).
**Impacto:** API_CONTRACTS §4 (anexo) e §2b (tabela de tipos recebidos), BUSINESS_RULES §18,
SERVICES §35, DEPLOYMENT (ffmpeg na imagem), `shared/types/media.types.ts`.
**Emenda de 17/12/2026 (CRMLAB-218) — novas tentativas no download recebido:** em 16/12 uma imagem do
Santé se perdeu no mesmo segundo de um timeout de DNS para `lookaside.fbsbx.com`; o CRM tentava uma
vez só e não guardava o media id.
- **Até 3 tentativas** (espera de 0,5 s e 1,5 s), cada uma pedindo um link novo, quando a falha é
  passageira: rede/DNS, timeout, 429, 5xx e 404 **do arquivo**. Não repete 401/403, 404 do link,
  `too_large`, `host_not_allowed` nem `bad_response`.
- **Teto de 20 s por mídia, somando todas as tentativas** (10 s por chamada, ou o que resta). A Meta
  não publica o tempo-limite do webhook do WhatsApp, só que reentrega por até 7 dias sem o 200 (no
  Messenger ela pede resposta em até 5 s). 20 s já era o pior caso de uma tentativa; não aumenta.
- **Reentrega durante as tentativas** espera a entrega em curso (registro em memória por laboratório +
  id da mensagem): um download por vez, uma mensagem, nenhum arquivo sem mensagem. Vale por processo;
  o backend roda em um só. Com mais de um, precisaria de trava no banco ou no Redis.
- **Log final** (`whatsapp.inbound_media_fallback`): `reason`, `step` (`info` | `file`), `httpStatus` ou
  `networkCode`, `attempts` e `mediaId` (a Meta aceita por 7 dias). Nunca token, link ou telefone.
  Motivo novo `network_error`, antes misturado em `http_error`. Download salvo por nova tentativa:
  `whatsapp.inbound_media_recovered`.
- **Aviso novo:** "[Recebido pela API oficial: imagem — não foi possível baixar o anexo. Peça ao
  paciente que envie de novo.]". Mensagem já gravada fica com o texto antigo.

### D-315: Menu lateral enxuto e página "Cadastros" com abas (CRMLAB-143)
**Contexto:** o administrador via 23 itens em 4 grupos. O Michel pediu para enxugar (09/11/2026),
sem mudar o layout do trilho — só a disposição dos itens.
**Decisão:**
1. **Soltos:** Atendimento, Chat Interno, Propostas, Vendas e Contatos, nessa ordem (ordem revista
   na validação de 09/11). O grupo "Comunicação" acaba.
2. **Gestão:** "Conversão", "Decisões" e "Conferência" (esta na validação de 09/11) saem do trilho —
   ficam **escondidas por enquanto**, sem remover código. As rotas, as telas
   e os endpoints **continuam** — só não há mais entrada no menu. O contador de decisões pendentes
   da Sidebar sai junto; a fila de decisões segue em "Gestão da Operação".
3. **Configurações** passa de 9 para 5 itens: Cadastros, Regras, Canais & Equipe, Integração LIS,
   Personalização.
4. **Cadastros** (`/settings/registers`) reúne Usuários, Exames, Respostas rápidas, Atendentes e
   Convênios em abas. Cada aba é a tela existente **no endereço de sempre** (favoritos e links
   seguem valendo, nenhum redirect de rota antiga); a faixa de abas é um layout de rota. Os papéis
   de cada aba são os da própria rota — nenhuma permissão muda.
5. **Minha Conta** sai do trilho e vira o item "Minha conta" do menu do usuário (rodapé).
6. **Grupos fechados por padrão**, exceto o da tela atual. Preferência salva do usuário
   (`crm-lab.sidebar-groups`) continua ganhando do padrão.
7. **Abas com destaque (validação de 09/11):** as abas de Cadastros e de Regras usam o
   `SegmentedControl` em `size="md"` (trilho com fundo e borda, rótulo maior) e `fullWidth={false}`
   (não esticam). Em Cadastros a faixa é desenhada pelo `PageHeader` da tela, acima do título, e
   por isso alinha com ele em qualquer largura. O filtro Exames | Pacotes do Catálogo fica
   compacto, ao lado da busca.
**Supera:** D-129 no que diz respeito à composição dos grupos; D-130 no trecho do contador subir
para o cabeçalho do grupo "Comunicação".
**Impacto:** só frontend — PAGES.md (mapa de rotas, grupos do trilho), COMPONENTS.md (Sidebar),
`route-config.ts`, `Sidebar.tsx`, `pages/Settings/Registers.tsx`. Sem mudança de API ou de banco.

### D-316: Tela de Regras em abas (CRMLAB-144)
**Contexto:** a tela tinha cerca de 11 cartões numa rolagem só. O Michel pediu abas (09/11/2026).
**Decisão:**
1. Quatro abas: **Funil** (origem, automação, movimentação manual, carga do LIS), **Mensagens**
   (mensagem de envio, reingajamento, alerta de tempo de resposta, primeiros contatos),
   **Comercial** (descontos e aprovação, comissões) e **Feriados**. "Carga do LIS" sobe para junto
   do funil; nenhuma regra muda de comportamento, de endpoint ou de permissão.
2. As seções ficam todas montadas e a aba inativa só é escondida — o rascunho do formulário e o
   estado local de comissão/feriados sobrevivem à troca de aba.
3. O formulário e o [Salvar regras] continuam únicos para Funil + Mensagens (um `PATCH` só, com o
   diff). Bloqueio vindo da aba que não está aberta é avisado ao lado do botão; erro de campo do
   servidor abre a aba do campo.
4. A aba Comercial não aparece quando estaria vazia. A âncora `#secao` abre a aba da seção
   (mantém o redirect de `/settings/commissions`, D-194).
**Impacto:** só frontend — PAGES.md §21, `pages/Settings/Rules.tsx` e o spec. Sem mudança de API.

### D-317: Padrão visual único de página — um contêiner, um cabeçalho (CRMLAB-145)
**Contexto:** na validação dos CRMLAB-143/144 (10/11/2026) o Michel mostrou que cada tela ocupava a
área de um jeito. Medido no navegador a 1920px: três larguras (1180px centralizado, 1440px e
"encostado na borda") e o título começando em três pontos (292, 410 e 544px).
**Decisão:**
1. **Um contêiner para toda tela:** `PageContainer` com max-width 1600px, padding 28px 32px 48px,
   alinhado à esquerda. Sai a largura de leitura (1180px), sai o `wide` (1440px) e saem as telas
   com `p-lg` próprio (Catálogo, Usuários, Personalização, Conversão). O funil usa
   `PageContainer fill`; a Agenda só acerta a margem lateral para 32px.
2. **Um cabeçalho:** `PageHeader` no tamanho padrão em todas (Resultados deixa o `compact`;
   Catálogo, Usuários e Personalização deixam o cabeçalho feito à mão). A Agenda, que é tela de
   painel cheio, mantém o `compact`.
3. **Conteúdo:** dados ocupam a largura; formulário curto limita a própria largura à esquerda;
   Regras e Canais & Equipe usam duas colunas a partir de 1500px de janela; busca até `max-w-md`;
   seletores e filtros não esticam (Usuários, Médicos, Vendas, Busca Ativa, Atendentes, Catálogo).
4. **Validação:** capturas em navegador a 1920px e 1366px, antes e depois, das 24 telas — o título
   começa em 308px em todas.
**Supera:** PAGES.md §3 (1180px / `wide` 1440px) e a nota de Resultados sobre `PageContainer wide`.
**Impacto:** só frontend — `layout/PageContainer.tsx` (novo arquivo, saiu de `AppShell.tsx`),
PAGES.md §3 e §14, COMPONENTS.md. Sem mudança de API, de regra ou de permissão.

### D-318: Aprovação sai do chat interno; o canal vira `Avisos gerais` (CRMLAB-146)
**Contexto:** em 12/11/2026 o Michel pediu para o grupo de aprovações do chat interno se chamar
"avisos gerais" e virar um grupo de avisos importantes para todos, sem aprovação.
**Decisão:**
1. **Canais fixos:** `aprovacoes` vira chave `avisos`, nome `Avisos gerais`; `#geral` vira `Geral`
   (sem `#`, a pedido). Os dois são canais comuns: todos escrevem.
2. **A aprovação não passa pelo chat.** O ApprovalService para de postar o pedido e as decisões
   (APROVADO/REJEITADO); continua emitindo `approval.requested` (tenant) e `approval.decided`
   (para quem pediu) e auditando tudo. `InternalChatService.createSystemPost` saiu (sem uso).
3. **Decisões volta ao trilho**, item solto, só gestor/admin, com o contador de pendentes (o que
   saiu no CRMLAB-143, D-315). [Aprovar]/[Rejeitar] (`ApprovalActions`) vão do chat para baixo de
   cada cartão da tela Decisões.
4. **Aviso ao gestor:** o som/notificação do pedido (D-284 item 8) passa a vir de proposta nova em
   `pendingDecisions` (mesma query do contador, `usePendingDecisions`). Título "Decisões", corpo
   só a contagem (D-240), clique abre `/decisions`. Pedido da própria pessoa não avisa (D-046).
5. **Histórico:** a migração 067 move os posts de sistema com proposta anexada de `aprovacoes`
   para `internal_messages_approval_archive` (mesmas colunas + `archived_at`, RLS por tenant).
   Saem da tela e das não lidas, ficam no banco; o audit log da proposta segue sendo o registro
   da decisão. Mensagens de pessoas no canal ficam.
**Supera:** D-284 item 8 (aviso pelo post de sistema), a parte "Decisões sai do trilho" da D-315,
e o desenho de WORKFLOWS §3 com "sistema posta no chat interno".
**Impacto:** migração 067 (dados + tabela nova), ApprovalService, seeds dev/E2E, Sidebar,
route-config, tela Decisões, chat interno (sem botões), hook de avisos. Sem endpoint novo e sem
mudança de permissão: aprovar continua `PATCH /proposals/:id/approve|reject`, gestor+.
### D-319: Recado de voz da Cloud API em páginas OGG curtas e com `voice: true` (CRMLAB-147)
**Contexto:** no ensaio da Cloud API em produção (12/11/2026, tenant `teste`) o recado de voz gravado no
CRM chegava ao celular (entregue/lido), mas o WhatsApp do iPhone dava "erro ao reproduzir". Foto, PDF e
áudio no sentido celular → CRM funcionavam. Testes diretos na API isolaram a causa: o muxer OGG do ffmpeg
põe ~49 pacotes Opus por página; o OGG do próprio WhatsApp tem ~10, e o iPhone só toca com páginas curtas.
`voice: true`, `audio/ogg; codecs=opus` e `-page_duration 200000` sozinhos não resolveram.
**Decisão:**
1. `lib/audio-to-ogg.ts` converte com `-map_metadata -1 -fflags +bitexact -ac 1 -ar 48000 -c:a libopus
   -b:a 32k -application voip -page_duration 20000 -f ogg` (1 pacote de 20 ms por página) — a única
   variante em OGG que tocou no iPhone no teste direto.
2. O áudio convertido (WebM do navegador) sai com `audio.voice = true`: aparece para o paciente como
   recado de voz. Arquivo de áudio anexado (MP3, M4A, OGG enviado pronto) não leva `voice`.
3. A marca viaja em `OutboundMedia.voice`, preenchida por quem converte (`WhatsAppService.prepareCloudMedia`
   e o próprio driver, no caminho direto).
**Impacto:** só backend (`audio-to-ogg.ts`, `whatsapp.service.ts`). Modo QR não muda (o Evolution converte
sozinho, D-182). Sem mudança de API, de tela ou de banco.

### D-320: Mensagem do WhatsApp promove a conversa do telefone; resposta que não sairia é recusada (CRMLAB-148)
**Contexto:** no mesmo ensaio, o contato tinha uma conversa `direct` (16/09). A mensagem que chegou pelo
WhatsApp entrou nela (`selectByPhone` não filtra canal, de propósito: um telefone, uma conversa — D-072/D-176),
e a resposta do atendente ficou `sent` com um tique, sem sair: `createFromAgent` não manda nada para o
gateway fora do canal `whatsapp`. Nenhum aviso.
**Decisão:**
1. **Promover, não duplicar.** Mensagem que chega por WhatsApp (webhook da Meta ou Evolution) num telefone
   cuja conversa é `direct`/`web`/`sms` passa essa conversa a `whatsapp`
   (`ConversationService.findOrCreateByPhone`), com audit `update_conversation_channel` (`userId: null`).
   É o mesmo que a "Nova conversa" já faz (D-175); criar uma segunda conversa quebraria o "um telefone,
   uma conversa" de toda a busca por telefone.
2. **Nunca `sent` sem ter saído.** Com o canal WhatsApp ligado, responder (texto ou anexo) numa conversa
   de outro canal que já tem mensagem do paciente com id externo do WhatsApp é recusado **antes de gravar**:
   `CONFLICT` (409) `details: { reason: "channel_not_whatsapp", channel }`. A tela explica e manda usar
   "Nova conversa" (que promove a conversa). Conversa `direct` de balcão, sem nada do WhatsApp, segue
   registrando a resposta como antes.
**Impacto:** backend (`conversation.service.ts`, `message.service.ts`, `MessageRepository.hasInboundFromGateway`),
frontend (`api/error-handler.ts`, Atendimento), API_CONTRACTS §2 e API_ERRORS. Sem migração: o caso de
produção (1 conversa no `teste`) já foi corrigido à mão; o Santé não tem conversa `direct`.

### D-321: "Decisões" dentro do grupo Gestão (CRMLAB-150) e canal `Geral` oculto no Chat Interno (CRMLAB-151)
**Contexto:** pedido do Michel em 13/11/2026. "Decisões" estava solto no topo do trilho (D-318), longe das
outras telas de gestor. No Chat Interno, `Geral` ficou redundante com `Avisos gerais` desde que a aprovação
saiu do chat (D-318); no Santé o último post nele é de 22/10.
**Decisão:**
1. **Decisões no grupo Gestão**, como primeiro item (antes de Resultados). Sem mudança de permissão: o item e
   o grupo já eram gestor+. Como o grupo nasce fechado fora das telas dele, o **cabeçalho do grupo passa a
   somar as decisões pendentes** (rótulo "N decisão(ões) pendente(s) em Gestão"), para o gestor não perder
   um pedido de aprovação com o grupo fechado. Os grupos sem Decisões seguem somando só mensagens (D-277).
2. **`Geral` oculto, não apagado.** A tela ignora o canal de chave `geral` no retorno de
   `GET /internal-chat/channels` (`internalChatApi.channels`, uma vez para todos os consumidores: lista do
   chat, contador da Sidebar e avisos de mensagem nova). Canal, mensagens e endpoint ficam como estão —
   voltar atrás é tirar o filtro. O backend continua criando o canal no onboarding (D-043) e os testes que
   o usam como canal genérico não mudam.
**Impacto:** só frontend (`route-config.ts`, `Sidebar.tsx`, `api/internal-chat.ts`) e PAGES §Papéis/§12/§11.
Sem endpoint, migração ou mudança de permissão.

### D-322: Repositório privado e bump de versão por PR (CRMLAB-156)
**Contexto:** auditoria de segurança de 15/11/2026, achado A1. O repositório `brodbeck-michel/crm-lab` era
público: código, migrations, `SECURITY.md` com os riscos aceitos e guias de deploy e do Santé abertos a
qualquer um. Varredura de segredos, Dependabot e proteção da `main` estavam desligados. O bump de versão
(`chore: bump versao para vX.Y.Z`) ia direto na `main`.
**Decisão (Michel, 15/11/2026):**
1. **Privado.** Aplicado em 15/11/2026. Alertas e correções automáticas do Dependabot ligados.
2. **Sem proteção técnica da `main`, por limite do plano.** A conta é GitHub Free: ruleset e branch
   protection em repositório privado exigem Pro (a API responde 403). A varredura de segredos em repo
   privado também não está disponível. Fica registrado como risco aceito; assinar o Pro reabre o assunto
   (ruleset pronto: PR obrigatório + checks `Typecheck, lint e testes` e `Build de producao`).
3. **Nada vai direto na `main`, nem o bump.** O bump vira um PR próprio (`chore/release-vX.Y.Z`, só o
   `package.json` da raiz + `package-lock.json`), mergeado com CI verde; a tag `vX.Y.Z` vai no commit de
   merge desse PR, e só então o `deploy.sh` de produção. É disciplina, não trava: sem o Pro, o GitHub
   aceita o push direto.
**Consequência:** o CI passa a consumir a cota de minutos do Actions (privado). Quando a cota acabar, o
`deploy.sh` de produção aborta (D-150) até virar o mês ou liberar orçamento — não usar `--sem-ci` em prod
(já proibido).
**Impacto:** só processo e docs (`ENVIRONMENTS.md` §3, mensagem do `deploy.sh`). Sem código de produto.

### D-323: Troca do acesso do operador da plataforma por script (CRMLAB-157)
**Contexto:** auditoria de 15/11/2026, achado A4. O operador de produção usava um e-mail do domínio
corporativo do empregador: quem controla aquela caixa chega, pelo "esqueci a senha", a todos os
laboratórios. O operador não tem tela de troca de senha (`/users/*` recusa `platform_operator`, D-118) e o
`cria-operador-plataforma.sh` nunca altera quem já existe.
**Decisão:** `scripts/troca-acesso-operador.sh --email-novo <e-mail>`, rodado num terminal de verdade
(`ssh -t`) dentro do diretório do ambiente. A senha é digitada duas vezes com `read -s` (mínimo **14**
caracteres; nunca por argumento) e vira bcrypt cost 12 pela imagem do backend. Numa transação: troca
e-mail e hash, revoga todas as sessões do operador (`revoked_reason = 'security'`) e grava o audit log
`update_platform_operator_credentials` (e-mail antigo e novo, sem senha). Mesma identidade de ambiente e
confirmação `PRODUCAO` do `deploy.sh`. O e-mail do operador fica só no banco, não nos docs.
**Fora daqui:** reset por link e TOTP para o operador são a Etapa 3 da auditoria.

### D-326: Admin do laboratório reseta senha de outro usuário, com troca obrigatória (CRMLAB-186)
**Contexto:** em 19/11/2026 duas atendentes do Santé esqueceram a senha. O reset do console (D-102) só
aceita `admin`, o `PATCH /users/:id` não mexe em senha e o "Esqueci minha senha" depende de a pessoa ler o
e-mail cadastrado. A saída foi gravar o hash direto no banco de produção, sem autor na auditoria.
**Decisão:**
1. `POST /users/:id/reset-password`, **só `admin`**, contra qualquer **outro** usuário do próprio tenant
   (atendente, gestor ou admin). A própria conta e outro tenant → `NOT_FOUND`. Gestor fica de fora nesta
   versão (não acessa `/settings/users`); pode voltar num card próprio, restrito a atendentes.
2. A senha provisória (16 caracteres aleatórios) aparece **na tela, uma vez**, no mesmo modelo do reset do
   console. Link por e-mail foi descartado: o caso real é justamente quem não lê o e-mail.
3. **Troca obrigatória no primeiro login:** coluna `users.must_change_password`. O reset (do admin e do
   console) liga; qualquer senha escolhida pela própria pessoa (troca em Minha Conta ou link por e-mail)
   desliga. Com a flag, o access token leva o claim `mustChangePassword` e o backend recusa toda rota
   autenticada com `403 PASSWORD_CHANGE_REQUIRED`, menos `GET /users/me` e `PATCH /users/me/password`
   (e o `/ws`). A trava é no servidor — o redirect do frontend para `/change-password` é só UX.
4. O reset revoga todas as sessões do usuário (`revoked_reason = 'security'`) e grava
   `reset_user_password` com o admin como autor, sem senha no log.
**Por que claim no token e não consulta ao banco por requisição:** `requireAuth` é stateless; o
`POST /auth/refresh` já relê o usuário do banco a cada rotação, então o claim nunca fica mais velho que um
access token (15 min), e o reset derruba as sessões de qualquer forma.
**Fora daqui:** usuário criado pelo admin (`POST /users`) continua sem troca obrigatória.

### D-327: Digitalizar pelo celular — fila "Digitalizações" e dispositivo pareado sem login (CRMLAB-184)
**Contexto:** com a migração completa do Santé para a Cloud API (D-324, 17/11/2026) o número saiu do app
do WhatsApp. A recepção tirava foto no celular do laboratório e mandava ao paciente pelo app; isso acabou.
O envio de anexo ao paciente já existe (`POST /conversations/:id/attachments`); faltava levar a foto do
celular até o CRM. Quem fotografa (recepção) não é necessariamente quem conversa com o paciente (PC).
**Decisão (Michel, 19/11/2026):**
1. **Fila, não envio direto do celular.** O celular manda a foto para a fila **Digitalizações** do
   laboratório; quem está no atendimento escolhe a foto pelo clipe ("Digitalizações") e ela sai pelo
   fluxo de anexo que já existe. Escolher o paciente fica no PC — escolher no celular é onde mora o
   "mandei para o paciente errado". Alternativas descartadas: enviar direto do celular (risco de
   paciente errado) e QR por conversa (pareamento em tempo real, custo alto para o ganho).
2. **Página `/digitalizar`, instalável na tela de início (PWA), não app nativo.** Sem loja, sem APK, sem
   atualização manual. Manifesto próprio (`start_url` e `scope` = `/digitalizar`), sem service worker:
   não há modo offline — foto que não subiu fica na tela com "Tentar de novo".
3. **Sem login: dispositivo pareado.** Login de usuário no celular seria pedir senha a cada 7 dias
   (refresh, SECURITY.md) e deixar o CRM inteiro aberto num aparelho compartilhado. Em vez disso, o
   admin cadastra um **dispositivo de captura** e recebe um **código de pareamento** (8 caracteres, uso
   único, 15 min). O celular digita o código uma vez e recebe uma credencial de dispositivo em cookie
   httpOnly. Essa credencial **só envia foto para a fila**: não lê conversa, paciente nem a própria
   fila. Revogável a qualquer momento; perder o celular custa, no máximo, fotos indevidas na fila.
4. **Código digitado, não QR lido.** O celular da recepção é **iPhone**, e no iOS o app da tela de início
   tem armazenamento (cookies) **separado** do Safari: pareamento feito no Safari não chega ao app
   instalado. Por isso a página só pareia **rodando instalada** (`display-mode: standalone`); aberta no
   Safari, mostra como "Adicionar à Tela de Início". Ler QR de dentro do app instalado exigiria
   biblioteca de leitura de QR no iOS (sem `BarcodeDetector`) — digitar 8 caracteres uma vez é mais simples.
5. **Só fotos soltas** (sem juntar em PDF) e **identificação só pelo dispositivo** (sem nome de quem tirou).
6. **A foto vive 2 dias na fila.** Some ao ser usada (vira mídia da mensagem), ao ser descartada ou
   quando vence (`expires_at = created_at + 2 dias`); a listagem já esconde o vencido e um agendador
   apaga linha e arquivo. É dado de saúde sem paciente vinculado: não fica parado.
7. **A foto já chega pronta para a Meta.** O celular reduz a foto (lado maior 2048 px, JPEG ~0,8) antes de
   subir; o servidor aceita só JPEG/PNG até **5 MB** (teto de imagem da Cloud API, D-314), passa pelo
   hardening de mídia (allow-list + sniff, CRMLAB-31) e reencoda em JPEG sem EXIF/GPS (D-290). Assim
   nada da fila é recusado pela Meta no envio.
8. **Teto por dispositivo:** no máximo **100 fotos pendentes** por dispositivo (409 `scan_queue_full`).
   Contém um celular perdido enchendo o disco.
**Consequências:** primeira credencial que não é de usuário. Três caminhos novos rodam fora do contexto
de tenant (`withoutTenant()`): pareamento (acha o dispositivo pelo hash do código), autenticação do
dispositivo (pelo hash da credencial) e o agendador de expiração (lista só `tenant_id`). Cadastro,
novo código e revogação de dispositivo são auditados (equivalem a dar/tirar permissão).
**Impacto:** SCHEMA §50 (migração 069: `capture_devices`, `scans`), API_CONTRACTS §15 + `scanId` em
`POST /conversations/:id/attachments`, API_ERRORS (`CAPTURE_DEVICE_UNPAIRED`, `PAIRING_CODE_INVALID`),
SECURITY.md "Dispositivo de captura", PAGES.md (`/digitalizar`, clipe "Digitalizações", seção em Canais &
Equipe), SERVICES.md §36.

### D-328: Cadastro de médico ampliado e curva ABC automática (CRMLAB-188)
**Contexto:** a ficha do médico (CRMLAB-86/89) nasceu enxuta: especialidade, endereço, secretária e
horário de visita em texto livre, e nenhuma ligação com a venda. O representante precisa de dados
para planejar a visita (quando recebe, aniversário, quanto atende particular) e o gestor precisa
saber quais médicos trazem receita. Escopo aprovado pelo dono do produto em 21/11/2026.
**Decisão:**
1. **Especialidade por lista do laboratório** (`doctor_specialties`, uma por tenant, RLS). Toda lista
   começa com as especialidades mais comuns do CFM (`DEFAULT_DOCTOR_SPECIALTIES`): a migração 071
   semeia os laboratórios que existem; laboratório criado depois é semeado na primeira leitura da
   lista (`GET /doctors/specialties`, só quando o tenant não tem nenhuma). Nome único por laboratório
   **sem acento, caixa e espaços repetidos** (`normalized_name`, `normalizeLookupName`); duplicado →
   `409 DOCTOR_SPECIALTY_ALREADY_EXISTS`. Criar/renomear/inativar: **gestor e admin**; atendente só
   escolhe. Sem `DELETE`: inativar (some do select de cadastro novo; quem já usa continua). O texto
   antigo (`doctors.specialty`) foi migrado casando pelo nome normalizado; o que não casou virou
   especialidade nova do laboratório. A coluna antiga **fica** (regra das 3 migrações) e recebe o nome
   da especialidade a cada gravação (escrita dupla) até a migração que a remover.
2. **Aniversário** do médico e da secretária: dia e mês andam juntos; ano opcional (≥ 1900, não
   futuro). 29/02 sem ano vale.
3. **Clínica:** `acceptsPrivate` é **nulável** (não informado ≠ "não atende" — médico antigo não ganha
   um "não" que ninguém disse). Consultas/mês particulares ≤ total quando os dois existem; com
   `acceptsPrivate = false`, particulares só pode ser vazio ou 0. Valor da consulta em decimal (≥ 0).
4. **Horário para representante** estruturado: lista (até 14) de `{ weekdays, start, end }` em JSONB,
   `start < end`, horário local `HH:MM`. Sem checagem de sobreposição (o representante lê, não o
   sistema). O texto antigo `visit_preference` continua, rotulado "Observação de horário".
5. **Parceria:** `isPartner` (padrão `false`), `partnerSince` (data, não futura) e anotações.
6. **Endereço estruturado** (CEP, logradouro, número, complemento, bairro, cidade, UF). O CEP é
   consultado no **ViaCEP direto do navegador** (`https://viacep.com.br/ws/{cep}/json/`) ao completar 8
   dígitos: preenche só os campos vazios; erro, CEP inexistente ou rede fora → **silêncio**, a pessoa
   digita. O backend não chama o ViaCEP (nada a cachear, sem dependência nova no servidor; o dado é
   endereço de consultório, não de paciente). O endereço texto antigo é preservado e aparece na ficha
   só quando os campos novos estão vazios.
7. **WhatsApp clicável:** `https://wa.me/<55+DDD+número>` a partir do telefone digitado
   (`toWhatsAppNumber`); telefone que não forma número brasileiro não vira link.
8. **Secretária** em bloco próprio (nome, aniversário, telefone/WhatsApp, anotações). `contact_name`
   foi copiado para `secretary_name` na 071 e segue sendo escrito junto (espelho; `contactName`
   deprecado e só leitura na API). O contrato de escrita troca `specialty`/`contactName` por
   `specialtyId`/`secretaryName` (o único consumidor é o próprio frontend, no mesmo commit).
9. **Curva ABC automática**, sem edição manual:
   - **(Base substituída pela D-336 item 7: hoje é o recebido no LIS.)** **Venda fechada = proposta `ganho`** (estágio terminal de sucesso; `closed_at` é gravado na
     transição). Base = soma de `total_price` das propostas `ganho` com `closed_at` nos **últimos 12
     meses**, por `doctor_id`. `total_price` e não o líquido do LIS: é o número que o CRM controla
     (regra §1) e existe em toda proposta.
   - **Pareto:** ordena por base desc; o médico é **A** se o acumulado *antes* dele é < 80% do total,
     **B** se < 95%, senão **C** (assim o maior vendedor é sempre A, mesmo concentrando 90%).
     **Empate:** quem tem a mesma base fica com a classe do primeiro do grupo. Base 0 (sem venda) é
     **C**; laboratório sem venda nenhuma → todos C. Médico inativo também é classificado.
   - Grava `abc_class`, `abc_base_value` e `abc_calculated_at` no médico. O trigger de `updated_at`
     de `doctors` passa a **ignorar** essas três colunas (o recálculo diário não pode fazer todo
     médico parecer "editado hoje").
   - Recalcula por **agendador no `main.ts`** (mesmo padrão dos demais: roda no boot e a cada 24 h,
     `.unref()`, nunca lança; lista só os `tenant_id` com médico via `withoutTenant()`, o cálculo de
     cada tenant roda com `withTenant()`) e por **`POST /doctors/abc/recalculate`** (gestor/admin,
     audit `recalculate_doctor_abc`). O agendador não gera audit (dado derivado).
10. **Proposta ganha `doctor_id`** (FK para `doctors`, `ON DELETE SET NULL`), escolhido no formulário
    da proposta pela busca de médicos (nome/CRM). Só médico **ativo** do mesmo laboratório (outro
    tenant ou inexistente → `VALIDATION_ERROR` em `doctorId`, sem dizer se existe). Com `doctorId` e
    sem texto, `requestingDoctor` recebe o nome do médico. Editável onde o médico solicitante já era
    (criação e `PATCH /proposals/:id/items`). **Backfill (071):** proposta sem vínculo casa com o
    médico cujo **nome normalizado é exatamente** o `requesting_doctor` normalizado, no mesmo tenant,
    contando ativos e inativos; 2+ médicos com o mesmo nome → **não vincula** (conservador).
**Ambiguidades resolvidas pelo dev (conservador):** `acceptsPrivate` nulável; empate no Pareto sobe o
grupo inteiro; inativos entram no cálculo; proposta já fechada não ganha vínculo pela tela (só pelo
backfill), porque a edição da proposta é travada fora de `novo_contato`/`orcamento_enviado`.
**Impacto:** SCHEMA §35/§51 (migrações 070 e 071), API_CONTRACTS §13 (campos novos, 4 rotas) e §3
(`doctorId`), API_ERRORS (`DOCTOR_SPECIALTY_ALREADY_EXISTS`), BUSINESS_RULES §12b, PAGES §22/§22b e
formulário de proposta, SERVICES §30.

## 2026-11-21 — Finalidade da visita (CRMLAB-190, épico CRMLAB-187)

### D-330: Finalidade da visita cadastrada por laboratório; a cor da agenda passa a ser da finalidade
**Contexto:** a visita só tinha o **modo** do contato (`type`: presencial, online, telefone,
evento) e a pauta em texto livre. O laboratório usa a agenda para coisas de natureza diferente
(visita de propaganda, pedido de patrocínio, pedido de material, liberar acesso a exames,
compromisso interno) e quer ver isso de longe na grade — e, mais tarde, num relatório. A D-262
item 6 pintava o bloco pela cor do **status**.
**Decisão (Michel, escopo aprovado do CRMLAB-190):**
1. **Finalidade é cadastro do laboratório** (`visit_purposes`, por tenant): nome (até 60, único
   no laboratório sem diferenciar maiúscula), **cor**, ativo/inativo e ordem. Sem exclusão:
   inativa. Só **gestor e admin** criam e editam; todos os papéis do laboratório leem (a agenda
   precisa).
2. **Cor de uma paleta fixa de 8 tokens**, nunca hex no banco nem na API: a coluna guarda a
   **chave** (`azul`, `verde`, `agua`, `violeta`, `ambar`, `rosa`, `terracota`, `cinza`) e o
   front pinta com `--color-purpose-<chave>-bg|ink|dot` (DESIGN_TOKENS.md). Paleta fechada
   garante contraste (texto ≥ 4,5:1 sobre o fundo) sem o laboratório escolher cor ilegível. Os
   tons do tema escuro ficam declarados em `[data-theme='dark']` — inertes hoje (o produto não
   tem tema escuro), prontos quando tiver.
3. **Semente por laboratório:** Visita (azul), Solicitação de patrocínio (verde), Solicitação de
   material (água), Acesso a exames (violeta) e Compromisso interno (cinza). A migração 073 semeia
   os laboratórios que já existem; os novos recebem pelo **trigger** `AFTER INSERT ON tenants`
   (`seed_visit_purposes`), que cobre o onboarding do console, os seeds e as factories de teste
   sem cada caminho precisar lembrar. Idempotente (`ON CONFLICT DO NOTHING`).
4. **`purposeId` obrigatório na visita** (`doctor_visits.purpose_id NOT NULL`): exigido no
   `POST /visits`, editável no `PATCH` enquanto `agendada`. A migração dá **Visita** a todas as
   visitas existentes. Finalidade **ativa e do mesmo laboratório** ao criar e ao **trocar**; a
   visita que já tem uma finalidade depois inativada continua com ela, exibida e editável nos
   outros campos (mesma regra do médico/responsável inativo, D-256). Inexistente, inativa ou de
   outro laboratório → `VALIDATION_ERROR` com `fields.purposeId`.
5. **Modo (`type`) continua** — responde "como", a finalidade responde "para quê".
6. **A visita devolve `purpose: { id, name, color }`** (agenda, detalhe e a linha do tempo do
   médico), para nenhuma tela precisar cruzar com o cadastro.
7. **Agenda (revê a D-262 item 6):** o bloco da Semana, a linha da Lista e o cartão do celular
   ganham a **cor da finalidade**. O status sai da cor e vira **selo com ícone e texto
   acessível**: relógio = agendada, ✓ = realizada, ✕ = cancelada, ⊘ = médico não recebeu; e
   cancelada/não recebeu continuam com o **nome riscado**, agora com **opacidade reduzida**. Texto
   do bloco: "HH:MM Médico" e, abaixo, a finalidade. O **resumo da semana** (coluna lateral) e os
   **chips de status** continuam pelas cores de status (`--color-visit-*`), que seguem existindo.
8. **Filtro por finalidade:** chips de multisseleção (como os de status: todos ligados, clicar
   desliga, com contagem da semana), aplicados na tela sobre a semana (D-262 item 4). O
   `GET /visits` aceita também `purposeId` (uma finalidade) para quem consome a API direto.
9. **Tela de gestão em Cadastros** (`/settings/visit-purposes`, aba "Finalidades", gestor+), como
   Convênios e Atendentes — é cadastro do laboratório, não da agenda.
**Auditoria:** `create_visit_purpose`, `update_visit_purpose` (`entityType: "visit_purpose"`);
`purposeId` entra no diff da visita (`create_visit`/`update_visit`).
**Impacto:** SCHEMA §36a (migração 073), API_CONTRACTS §14 (+ "Finalidades da visita"),
BUSINESS_RULES §13, DESIGN_TOKENS (paleta de finalidade), PAGES §23 + Cadastros, SERVICES §31;
`shared/types/visit-purpose.types.ts`, `visit.types.ts`, `doctor-timeline.types.ts`;
`backend/src/{controllers,services,repositories}/visit-purpose.*`, `visit.*`,
`doctor-interaction.repository.ts`; `frontend/src/pages/Settings/VisitPurposes.tsx`,
`pages/Visitation/*`, `styles/tokens.css`, `tailwind.config.js`, `routes/`.

## 2026-11-21 — Perfil Representante e carteira de médicos (CRMLAB-189, épico CRMLAB-187 Visitação v2)

### D-329: Perfil `representative`, Visitação só para representante/gestor/admin e escopo por carteira
**Contexto:** no MVP da Visitação (épico CRMLAB-85) qualquer papel do laboratório via e mexia em todos os
médicos, visitas e registros (D-255 item 3, D-256 item 9, D-261 item 8). Na operação real quem visita é o
**representante**, cada um com a sua carteira de médicos, e a atendente do WhatsApp não tem o que fazer na
Visitação.
**Decisão (escopo aprovado pelo dono do produto no card; itens 2, 8, 9, 10 e 11 decididos na implementação):**
1. **Perfil novo `representative` ("Representante")** em `UserRole` e no `CHECK` de `users.role`
   (migração 072, SCHEMA §52). O admin escolhe o perfil no cadastro/edição de usuários. Alçada de desconto
   padrão **15%**, igual à da atendente (`DEFAULT_DISCOUNT_LIMIT`).
2. **Fora da Visitação o representante é uma atendente.** Decidido item a item:
   - Atendimento (WhatsApp), Contatos, Chat interno, Respostas rápidas, Exames (escrita do catálogo),
     Regras (só leitura), feriados e templates da Meta: **igual à atendente**.
   - Propostas: vê só as **próprias** (+ fila comum do Bitlab sem responsável), como a atendente (D-042,
     D-195); repassar o cartão só para outro perfil de linha de frente (atendente ou representante).
   - Regras do funil (`RuleActorRole`): o representante conta como **atendente** — não existe linha nova
     na tela de Regras (`ruleActorRoleOf`).
   - Vendas e Conversão: recorte **próprio**, como a atendente (D-112).
   - Decisões, Resultados, Busca Ativa, Gestão da Operação, Canais & Equipe, Convênios, Atendentes,
     Integração LIS, Usuários, Personalização: **fora**, como a atendente.
   - Equipe (Canais & Equipe, Gestão da Operação, lista de responsáveis de conversa e proposta): o
     representante **aparece**, como a atendente — ele pode atender conversa e ter proposta.
   - **Tela inicial:** `/visitation/agenda` (a atendente continua em `/attendance`). É a única diferença
     de navegação fora das permissões da Visitação.
   - Helper único em `shared/types/auth.types.ts`: `isFrontlineRole(role)` (atendente **ou**
     representante) substitui as comparações `role === 'attendant'` que significavam "linha de frente".
3. **Atendente perde a Visitação inteira:** some do menu, as rotas do frontend redirecionam, e o backend
   responde **`403 FORBIDDEN`** (`requiredRoles: ["representative","manager","admin"]`) em **todas** as rotas
   de `/doctors` e `/visits` (médicos, visitas, registro, anexos, linha do tempo, interações, carteiras,
   transferência). É recusa **por perfil**, por isso 403 e não 404.
4. **Escopo do representante (backend, em todas as rotas da Visitação):**
   - **Médico:** só os da **carteira** dele (`doctors.responsible_user_id = ele`). Fora disso → `404
     NOT_FOUND` (lista, detalhe, edição, inativar/reativar, linha do tempo e registros manuais).
   - **Visita:** a do médico da carteira dele **ou** em que ele é o **responsável pela visita**
     (cobertura). Fora disso → `404 NOT_FOUND` (lista, detalhe, edição, reagendar, cancelar, não recebeu,
     check-in/out, relato, anexos — inclusive o download).
   - **Linha do tempo e registros manuais:** só de médico da carteira. A visita de cobertura (médico de
     outra carteira) aparece para ele na **Agenda** e abre o detalhe/registro, mas a **ficha** daquele
     médico continua `404` — a ficha é da carteira, não da visita.
   - **Criar médico:** sempre na própria carteira. `responsibleId` ausente → ele mesmo; outro usuário →
     `VALIDATION_ERROR` em `responsibleId`. Editar não troca a carteira (só para ele mesmo); quem move
     carteira é o gestor (item 8).
   - **Criar visita:** médico da **própria carteira** e `responsibleId` = ele mesmo. Médico de outra
     carteira → `VALIDATION_ERROR` em `doctorId` (mesma mensagem do médico inexistente: não vira oráculo);
     outro responsável → `VALIDATION_ERROR` em `responsibleId`. Na edição valem as mesmas regras quando o
     médico ou o responsável **muda**.
   - **Gestor e admin** veem e alteram tudo do laboratório.
5. **Responsável elegível = `representative`, `manager` ou `admin`** (`VISITATION_RESPONSIBLE_ROLES`), ativo
   e do mesmo laboratório — para médico e para visita. Atendente deixa de ser elegível.
6. **Médico passa a ter responsável obrigatório:** `POST /doctors` sem responsável (gestor/admin) →
   `VALIDATION_ERROR`; `PATCH /doctors/:id` que muda algo e deixa o médico sem responsável, ou com
   responsável de perfil inelegível, → `VALIDATION_ERROR` em `responsibleId`. **Responsável inativo e
   inalterado continua tolerado** (D-255 item 9 segue valendo para quem foi desativado). A migração **não
   mexe em dado**: médicos sem responsável ou com atendente como responsável continuam como estão e
   aparecem no filtro **"Sem responsável / responsável inelegível"** (`GET /doctors?unassigned=true`:
   responsável nulo, de perfil inelegível ou inativo), que só a tela do gestor/admin oferece. Para o
   representante o filtro é combinado com a carteira dele e devolve vazio.
7. **Carteiras (gestor/admin):** `GET /doctors/portfolios` devolve, por responsável, o total de médicos
   (e quantos ativos). Linhas = todo representante **ativo** (mesmo com zero médicos) + todo usuário
   ativo de perfil elegível com ao menos um médico. O resto (sem responsável, perfil inelegível ou
   inativo) vai para o balde `unassigned` — cada médico é contado **uma vez**. O corte **A/B/C**
   (`abc`) é **opcional no shape** e só passa a vir quando o campo de classificação do médico
   (CRMLAB-188) for integrado; até lá a chave não vem. Tela `/visitation/portfolios`, no grupo
   Visitação, só gestor/admin.
8. **Transferência em lote (gestor/admin):** `POST /doctors/transfer` com `doctorIds` (1–200),
   `toUserId` (elegível e ativo) e `includeFutureVisits` (default `false`). Tudo ou nada, numa transação
   com os médicos travados (`FOR UPDATE`). Médico de outro tenant ou inexistente → `404` (nada muda).
   Médico que já é do destino é ignorado (sem audit). Com `includeFutureVisits`, levam junto as visitas
   **`agendada`** com data **no futuro** desses médicos **cujo responsável era o responsável anterior do
   médico** — cobertura combinada com outra pessoa não é desfeita. Serve também para atribuir os médicos
   "sem responsável" (mesma rota).
9. **Auditoria da transferência:** um `transfer_doctor` por médico (`entityType: "doctor"`,
   `oldValues.responsibleId` → `newValues.responsibleId` + `movedVisitIds`) e um `transfer_visit` por
   visita levada (`entityType: "visit"`, responsável antigo → novo).
10. **Agenda:** o representante vê só o escopo dele (o servidor recorta); o filtro por responsável só
    aparece para gestor/admin. Os seletores de responsável (médico e visita) listam só perfis elegíveis;
    para o representante o seletor mostra só ele mesmo.
11. **Seeds de dev:** dois representantes no Lab Vida (`carla@labvida.com.br`, `diego@labvida.com.br`),
    cada um com médicos na carteira.
12. **Busca de médico na proposta (integração com o CRMLAB-188, 21/11/2026):** o `DoctorPicker` do
    formulário de proposta (D-328 item 10) não pode usar `GET /doctors` — a atendente, que é quem mais
    cria proposta, recebe 403 ali, e o representante só veria a própria carteira (a proposta pode vir de
    qualquer médico). Rota própria **`GET /doctors/lookup?search=&limit=`** para **todo papel do
    laboratório** (atendente, representante, gestor, admin), **sem recorte de carteira**, só médicos
    **ativos** do laboratório e só o mínimo para escolher: `id`, `name`, `crm`, `crmUf`, `specialty`.
    Nada de telefone, endereço, responsável ou curva ABC. A Visitação continua fechada para a atendente:
    é uma busca de vínculo, não a lista de médicos.
**Revoga:** D-255 item 3 ("sem perfil novo: todo papel vê, cadastra, edita e inativa") e o "qualquer papel"
do item 5; D-256 item 9 ("todos veem e mexem em todas as visitas") e o "qualquer usuário ativo" do item 1;
D-261 item 8 ("todo papel vê, lança, edita e exclui qualquer registro"). D-258 item 8 ("qualquer usuário
exclui anexo") passa a valer dentro do escopo acima.
**Impacto:** `backend/migrations/072_representative_role.sql`; `shared/types/auth.types.ts`
(`representative`, `isFrontlineRole`, `VISITATION_ROLES`, `VISITATION_RESPONSIBLE_ROLES`, `USER_ROLE_LABELS`),
`doctor.types.ts` (`unassigned`, `DoctorPortfolio`, `TransferDoctors*`), `funnel-rules.types.ts`
(`ruleActorRoleOf`); `doctor.*`, `visit.*`, `doctor-interaction.*` (escopo), `user.routes.ts`, os serviços
que enumeravam papéis; frontend `route-config.ts`, `Sidebar`, `pages/Visitation/*` (`Portfolios.tsx` novo),
gestão de usuários; seeds. SCHEMA §52, API_CONTRACTS §1/§13/§14, BUSINESS_RULES §12–§15, SECURITY
"Autorização", PAGES §22–§23 e §22c.

## 2026-11-22 — Agenda: visão Mês e arrastar para reagendar (CRMLAB-191, épico CRMLAB-187)

### D-331: Visão Mês na Agenda e reagendamento por arrastar e soltar (HTML5 nativo, sem dependência)
**Contexto:** a Agenda de visitas (PAGES §23, D-262) só tinha Semana e Lista, e reagendar exigia
abrir a visita e usar [Reagendar]. O gestor quer ver o mês inteiro de longe e mover visitas com o
mouse. Nada muda no servidor: o arrastar usa o `POST /visits/:id/reschedule` que já existe
(histórico em `doctor_visit_reschedules`, `rescheduleCount`, audit `reschedule_visit`, 409 para
visita com check-in ou fechada, 404 fora do escopo do representante).
**Decisão (escopo aprovado do CRMLAB-191; itens marcados "dev" são ambiguidades resolvidas pelo dev):**
1. **Seletor Semana | Mês | Lista.** A Mês é uma grade **seg–dom** com as semanas que tocam o mês
   (4 a 6 linhas); os dias de fora do mês aparecem esmaecidos, com as visitas deles. Uma consulta
   `GET /visits` cobre da segunda da primeira semana à segunda depois da última (no máximo 42 dias,
   dentro dos 62 de `VISIT_LIST_MAX_DAYS`). Navegação [‹] [Hoje] [›] anda de mês em mês
   ("Mês anterior"/"Próximo mês"). Filtros (status, finalidade, responsável, médico) valem igual,
   na tela, sobre o período carregado; os chips contam esse período; a coluna de resumo mostra
   "Resumo do mês" na visão Mês (mesmo cálculo do resumo da semana).
2. **Cartão do dia:** ícone de status + "HH:MM Médico" + avatar do responsável, na **cor da
   finalidade** (os nomes da finalidade e do status vão no `aria-label`/`title`). Cabem **3**; com 4
   ou mais, mostra 2 e **"+N"**.
3. **(dev) "+N" leva para a Semana daquele dia** (em vez de popover): a Semana já mostra o dia todo,
   com o mesmo arrastar, e não cria componente novo. Clicar no número do dia faz o mesmo; clicar no
   vazio da célula abre "Nova visita" naquele dia às 09:00 (como a grade da Semana).
4. **Arrastar e soltar só no desktop**, com **HTML5 drag-and-drop nativo** — o mesmo mecanismo do
   funil de orçamentos (`ProposalCard`/`StageColumn`). **Nenhuma dependência nova.** Mês: soltar em
   outro dia **mantém a hora** e troca a data. Semana: soltar troca dia e hora, com **encaixe de
   30 min** pelo topo do cartão (posição do ponteiro menos o ponto onde o cartão foi pego),
   arredondado para a meia hora mais próxima e preso na faixa 07:00–20:30 da grade.
5. **Quem pode pegar:** só visita `agendada` **sem check-in** (`isVisitOpen` e `checkInAt` nulo);
   realizada, cancelada, não recebeu e com check-in não ficam arrastáveis. **Representante** só
   arrasta visita em que **ele é o responsável**; gestor/admin, qualquer uma do período. É UX: o
   servidor valida de novo.
6. **(dev) Sem motivo no arrastar:** o reagendamento vai com `reason: null` e, no sucesso, aparece
   o toast "Visita reagendada para <dia> às <hora>" com **[Desfazer]** (8 s). Desfazer chama o
   mesmo `POST /visits/:id/reschedule` de volta para a data anterior — o histórico fica com as duas
   mudanças e o `rescheduleCount` soma 2 (transparente; nada é apagado). Quem quer registrar motivo
   usa [Reagendar], que continua sendo o caminho por teclado (o arrastar é só atalho).
7. **Otimista com reversão:** o cartão muda de lugar na hora; erro de rede ou 409
   (`VISIT_ALREADY_CHECKED_IN`/`VISIT_ALREADY_CLOSED`) **devolve o cartão ao lugar** e recarrega a
   agenda. 409 → toast "Esta visita não pode mais ser reagendada (já tem check-in ou foi
   encerrada)."; outros erros pelo tratador padrão. Soltar no mesmo dia/horário não chama a API.
8. **Celular (< 768px):** seletor Semana | Mês no topo. Na Mês, a faixa da semana vira o **mês em
   grade** com **um ponto por dia com visita**; tocar no dia mostra a lista do dia embaixo
   (os mesmos cartões). Sem arrastar.
9. **Toast com ação:** `toast(msg, { action: { label, onClick } })` — botão no toast que executa a
   ação e fecha (COMPONENTS.md "Toast").
**Impacto:** só frontend e docs. `pages/Visitation/Agenda.tsx`, `AgendaWeek.tsx`, `AgendaMonth.tsx`
(novo), `AgendaMobile.tsx`, `AgendaRail.tsx`, `agenda-dates.ts`, `agenda-drag.ts` (novo);
`components/ui/Toast.tsx`. PAGES §23, COMPONENTS "Toast". API_CONTRACTS e SCHEMA sem mudança.

## 2026-11-22 — Feed do médico: relato completo, comentários, editar relato e filtro (CRMLAB-192, épico CRMLAB-187)

### D-332: A linha do tempo do médico vira feed — visita completa, comentários por item, relato editável e filtro por tipo
**Contexto:** a linha do tempo da ficha (D-261) mostrava da visita só um trecho de 280 caracteres do
relato e o número de anexos; para ler o relato inteiro, ver os anexos ou corrigir o texto era preciso
ir à Agenda. O gestor também não tinha onde comentar uma visita ou um registro ("ligou de novo?",
"manda o material") sem sair do CRM.
**Decisão (escopo aprovado pelo dono do produto no card; itens 2, 5, 6, 8, 9, 10 e 11 decididos na
implementação, sempre pela opção conservadora):**
1. **Item de visita completo no feed.** `DoctorTimelineVisit` ganha `report` (o `VisitReport`
   inteiro: apresentado, feedback, objeções), `nextVisitDate` e `attachments` (`VisitAttachment[]`,
   mais antigo primeiro). `reportExcerpt` e `attachmentCount` **continuam** no shape (compatíveis).
   A tela mostra avatar + nome do responsável, data/hora, finalidade (cor) e modo, selo de status, o
   relato com rótulos, a linha "Check-in às HH:MM de dd/mm · Check-out às HH:MM de dd/mm" + duração
   (sem GPS, D-258) e os anexos em **miniatura** (imagem) ou **ícone** (PDF), abrindo pelo download
   que já existe (`GET /visits/:id/attachments/:attachmentId`). A miniatura usa o mesmo download
   autenticado (não há rota de thumbnail).
2. **"Ver mais":** cada campo do relato aparece cortado em **4 linhas** (`line-clamp-4`); o botão
   aparece quando algum campo passa disso (estimativa por quebras de linha + 90 caracteres por linha,
   determinística e testável sem medir layout) e expande o relato inteiro do item.
3. **Comentários** em cada item do feed (visita **ou** registro manual), tabela nova
   `doctor_timeline_comments` (migração 074, SCHEMA §38a): `tenant_id`, `visit_id` **ou**
   `interaction_id` (`CHECK` de exatamente um; FKs com `ON DELETE CASCADE`), `author_id`
   (`ON DELETE SET NULL`), `body` (1..2000, aparado), `created_at`, `updated_at`, `edited_at`
   (`NULL` = nunca editado). RLS padrão na mesma migração.
4. **Quem comenta = quem alcança a ficha** (escopo D-329): representante só em médico da carteira
   dele (fora → `404`), gestor e admin em todos; atendente `403`. Item de **outro médico** no corpo,
   ou comentário de outro médico no caminho → `404`.
5. **Só o autor edita** o próprio comentário; **o autor e o admin excluem** (o gestor não exclui
   comentário de colega — conservador, na linha da mensagem do chat interno, D-282). Recusa a quem vê
   o comentário mas não pode mexer → `403 FORBIDDEN` com `details.reason: "not_author"` (o comentário
   é visível para ele, não há existência a esconder). Autor que perdeu o acesso ao médico
   (transferência de carteira) não alcança mais o comentário (`404`), como qualquer item da ficha.
6. **Comentários embutidos no item** (`comments: DoctorTimelineComment[]`, mais antigo primeiro),
   não em rota paginada própria: a tela já pagina os itens, e um teto de **100 comentários por
   item** (`DOCTOR_TIMELINE_COMMENTS_PER_ITEM_MAX`; o 101º → `VALIDATION_ERROR` em `body`) limita o
   peso de cada página. Três rotas novas no `doctorModule`: `POST /doctors/:id/comments`
   (`{ itemKind, itemId, body }`), `PATCH|DELETE /doctors/:id/comments/:commentId`. Inventário de
   isolamento 142 → 145.
7. **Auditoria:** `create_doctor_timeline_comment`, `update_doctor_timeline_comment` (só se o texto
   mudou), `delete_doctor_timeline_comment` (`oldValues` com o texto apagado), todos com
   `entityType: "doctor_timeline_comment"` e `{ doctorId, itemKind, itemId, body }`.
8. **Excluir comentário apaga a linha** (o rastro fica no audit, como D-261 item 5). Excluir um
   registro manual apaga os comentários dele junto (`CASCADE`); visita não se apaga.
9. **Editar o relato pelo feed** reaproveita `PATCH /visits/:id/report` (sem rota nova): mesmas
   regras de hoje (D-258 item 6 — só `agendada`/`realizada`; escopo D-329 da visita, que contém o
   da ficha). Pela ficha o relato edita só os três textos; a data de retorno continua no modal da
   Agenda. Ao salvar, a tela recarrega o feed e o detalhe da visita em cache.
10. **Filtro por tipo:** `GET /doctors/:id/timeline?types=visita,ligacao,email,whatsapp` (lista
    separada por vírgula, um ou mais de `DOCTOR_TIMELINE_FILTERS`; ausente = tudo; valor fora da
    lista → `VALIDATION_ERROR`). O filtro vale **no SQL**, antes do cursor, então a paginação
    continua sem buraco. Na tela, chips de escolha única "Tudo · Visitas · Ligações · WhatsApp ·
    E-mail"; trocar o filtro recomeça a lista.
11. **Comentário em visita encerrada** (cancelada/não recebeu) e em médico **inativo** é aceito: o
    comentário é conversa sobre o histórico, não altera a visita.
**Impacto:** `backend/migrations/074_doctor_timeline_comments.sql`; `shared/types/doctor-timeline.types.ts`;
`doctor-interaction.repository.ts`, `doctor-timeline-comment.repository.ts` (novo),
`doctor-interaction.service.ts`, `doctor.routes.ts`, `visit.repository.ts` (`toAttachment` exportado);
frontend `api/doctors.ts`, `api/query-keys.ts`, `pages/Visitation/DoctorProfile.tsx`, `DoctorFeed.tsx`
(novo), `VisitRecord.tsx` (`openVisitAttachment` exportado); testes
`tests/db/migration-074-doctor-timeline-comments.spec.ts`, `tests/doctors/doctor-timeline-feed.spec.ts`,
inventário (142 → 145), `DoctorProfile.spec.tsx`. SCHEMA §38a, API_CONTRACTS §13, BUSINESS_RULES §15,
PAGES §22b, SERVICES §32, SECURITY "Visitação Médica".

## 2026-11-22 — Relatório de Visitação (CRMLAB-193, épico CRMLAB-187 Visitação v2)

### D-333: Relatório de Visitação (indicadores, por representante, esquecidos) e corte A/B/C nas Carteiras
**Contexto:** com agenda, registro, finalidade, carteira e curva ABC no ar (D-256, D-258, D-328, D-329,
D-330), o gestor não tinha onde ver **quanto** se visita, **quem** cobre a carteira e **quais médicos
estão esquecidos**; o representante não via os próprios números. As Carteiras (D-329 item 7) deixaram o
corte A/B/C pendente. Escopo aprovado pelo dono do produto no card.
**Decisão:**
1. **Tela `/reports/visitation` ("Relatório de Visitação")**, no grupo **Gestão** da Sidebar (onde ficam
   Resultados e Busca Ativa). Acesso: **representante, gestor e admin** (`VISITATION`); a atendente não
   vê o item e a rota redireciona. Para o representante o grupo Gestão aparece só com este item.
2. **Duas rotas novas**, módulo próprio `/visitation-reports` (o `/reports` existente barra tudo que não é
   gestor/admin num `router.use`, e um segundo módulo sob o mesmo prefixo herdaria a recusa):
   `GET /visitation-reports/summary` (indicadores + por representante + por finalidade + evolução) e
   `GET /visitation-reports/stale-doctors` (esquecidos — não depende do período, depende de "hoje").
   Atendente → `403 FORBIDDEN` (perfil, como toda a Visitação, D-329 item 3).
3. **Período:** `from`/`to` são **dias de calendário de São Paulo** (UTC−3 fixo, como `saoPauloToday`),
   inclusivos; no máximo **366 dias**. A visita entra no período pela **data prevista** (`scheduled_at`,
   a mesma da agenda; reagendar muda essa data). Padrão da tela: **mês corrente inteiro** (do dia 1 ao
   último dia — o mês tem visitas agendadas à frente, que contam como "agendadas").
4. **Fórmulas (BUSINESS_RULES §15b):**
   - **Agendadas / realizadas / canceladas / não recebidas:** visitas do período pelo status atual.
     "Agendadas" = ainda abertas (`agendada`).
   - **Taxa de realização = realizadas ÷ (realizadas + canceladas + não recebidas)**, em %. As
     `agendada` ficam **fora do denominador**: o período padrão é o mês corrente, e dividir pelo total
     puniria as visitas que ainda vão acontecer (no dia 5 a taxa seria ~15% sem ninguém ter falhado).
     Sem visita encerrada → `null` ("—").
   - **Duração média** = média de `check_out_at − check_in_at`, em minutos, das visitas **realizadas**
     com **os dois** horários (e check-out ≥ check-in). Visita sem check-out (ou sem check-in) **não
     entra**; `durationSampleSize` diz quantas entraram. Sem amostra → `null`.
   - **Cobertura** = médicos **ativos** da carteira com **≥ 1 visita realizada** no período ÷ médicos
     **ativos** da carteira. Médico inativo sai do numerador e do denominador (vale o `is_active`
     atual — não há histórico). A visita realizada conta **seja quem for o responsável** (cobertura
     feita por outro representante também cobre o médico). Carteira vazia → `null`.
     "Carteira" = a do representante logado; a do representante filtrado (gestor); sem filtro, **todos
     os médicos ativos do laboratório** (inclusive os sem responsável).
   - **Reagendamentos** = eventos do histórico de datas (`doctor_visit_reschedules`) com `changed_at`
     no período — dois reagendamentos da mesma visita contam 2.
5. **Escopo:** gestor/admin veem o laboratório (ou o representante escolhido em `responsibleId`).
   O **representante** vê só o escopo dele da D-329 (visitas de médico da carteira **ou** em que é o
   responsável; carteira = médicos dele) e **o servidor ignora o `responsibleId`** que ele mandar
   (conservador: não vira erro nem oráculo, e nunca amplia o recorte). Com `responsibleId`, o gestor vê
   **exatamente o que aquele representante vê**.
   **Tabela por representante:** linhas = usuários **ativos** de perfil elegível (representante,
   gestor, admin) que são representantes, têm médico na carteira ou foram responsáveis por visita no
   período; para o representante (e para o gestor com `responsibleId`), só a linha dele. Carteira e
   cobertura pela carteira do usuário; realizadas/canceladas/não recebidas/reagendamentos pelas visitas
   em que **ele é o responsável** (quem foi). Filtros de finalidade e ABC valem para tabela, cards,
   barras e evolução.
6. **Médico sem classe (`abc_class` nulo)** = ainda não calculado (médico novo até o próximo recálculo
   diário — D-328 item 9). **Não se inventa classe:** ele conta à parte (`unclassified`) na cobertura
   por classe e nas Carteiras, não entra em nenhum filtro A/B/C e vai para o fim da lista de esquecidos.
   Depois do recálculo, sem venda ele é **C** (D-328), como manda a regra.
7. **Carteiras (fecha a pendência da D-329 item 7):** `GET /doctors/portfolios` passa a **sempre**
   mandar `abc: { A, B, C, unclassified }` por linha e em `unassigned`, contando **só médicos ativos**
   (soma = `activeDoctorCount`; a carteira é planejamento de visita). A tela já exibia "A n · B n · C n"
   quando a chave vinha. A chave segue opcional no shape (compatibilidade).
8. **Esquecidos:** médicos **ativos** do escopo (carteira do representante; `responsibleId`/`abcClass`
   para o gestor) cuja última visita **realizada** (por qualquer responsável) foi há **mais de X dias**
   (dias de calendário de São Paulo entre a data da última visita e hoje), **ou que nunca tiveram visita
   realizada**. X padrão **60**, de 1 a 730. Data da última visita = `check_out_at` (realizada sempre
   tem — CHECK da 050; visita com check-in sem check-out segue `agendada` e não conta). Ordem: **A, B, C, sem classe**; dentro da classe, **nunca visitado primeiro**, depois mais
   dias sem visita; empate por nome. Teto de 1000 linhas (`truncated`). O filtro de **finalidade não se
   aplica** (é sobre o médico, não sobre um tipo de visita) e o período também não.
9. **Evolução:** `week` (semanas começando na **segunda**) ou `month`; sem o parâmetro, `week` até 92
   dias de período, `month` acima. Todo balde do período aparece, zerado se vazio. Linhas de realizadas
   e de total.
10. **Por finalidade:** total e realizadas por finalidade no período, só finalidades com visita; barra
    pintada com o token da finalidade (`--color-purpose-<chave>-dot`), nunca hex.
11. **CSV no navegador** (sem endpoint): tabela por representante e lista de esquecidos. Separador
    `;` e BOM UTF-8 (Excel pt-BR abre com acento e sem misturar colunas), decimal com vírgula, células
    que começam com `= + - @` prefixadas com `'` (injeção de fórmula). Helper `frontend/src/lib/csv.ts`.
12. **Sem migração:** os filtros usam os índices existentes (`idx_doctor_visits_tenant_scheduled`,
    `idx_doctors_tenant_abc_class`, `idx_doctor_visit_reschedules_*`). Relatório não gera audit
    (leitura).
**Ambiguidades resolvidas pelo dev (conservador):** denominador da taxa sem as abertas (item 4); visita
conta pela data prevista; cobertura conta visita de qualquer responsável; `responsibleId` do
representante ignorado (item 5); sem classe à parte, nunca virando C antes do recálculo (item 6); ABC
das Carteiras só com ativos (item 7); esquecidos sem filtro de finalidade (item 8); item no grupo
Gestão (item 1).
**Impacto:** `shared/types/visitation-report.types.ts` (novo), `doctor.types.ts` (comentário de `abc`);
`backend/src/{controllers,services,repositories}/visitation-report.*` (novos), `doctor.repository.ts`
(`portfolios` com `abc`), `http/modules.ts`; `frontend/src/pages/Reports/Visitation.tsx`,
`api/visitation-reports.ts`, `lib/csv.ts`, `routes/`; API_CONTRACTS §13 e §14b, BUSINESS_RULES §15b,
PAGES §22c e §22d.

## 2026-11-23 — Busca Ativa com filtro de período (CRMLAB-197)

### D-334: Busca Ativa recorta pelo período compartilhado e perde os cartões de topo
**Contexto:** a Busca Ativa (PAGES §16) mostrava a fila inteira em aberto, desde sempre, com cartões
de contagem por faixa de idade no topo. Com o backlog antigo, a faixa `30+` concentrava quase tudo
(Santé em 23/11/2026: 132 de 136) e os cartões não respondiam a nenhuma pergunta da gestão. A regra
de quem entra na fila (requisição sem pagamento, §11) **não muda** aqui; listar orçamento sem
requisição fica no CRMLAB-196. Decisões do dono do produto no card.
**Decisão:**
1. `GET /lis-budgets/pending` e `GET /lis-budgets/pending/summary` aceitam `startDate`/`endDate`
   opcionais (`YYYY-MM-DD`). **Sem nenhum dos dois, nada muda** (fila inteira). Com pelo menos um, o
   período é resolvido como nas outras rotas do LIS (`resolvePeriod`: falta `endDate` → hoje; falta
   `startDate` → 30 dias até `endDate`; início depois do fim → `VALIDATION_ERROR`).
2. A data recortada é `issued_on` da linha que representa a requisição **depois** do dedupe — a
   mesma data que conta `daysOpen`. O recorte vem depois do dedupe de propósito: filtrar antes
   deixaria entrar uma requisição cujo orçamento "irmão" fora do período já foi pago.
3. A tela usa o **mesmo período** de Resultados e Conferência (`useUIStore.lisFilters`, D-117) e
   abre com o mesmo padrão (últimos 30 dias). Atendente e faixa continuam locais da tela.
4. **Saem os cartões de topo** (total e um por faixa). Ficam a tabela, os filtros e o `AgeBadge`.
   O summary continua sendo buscado (com o mesmo recorte) porque o PDF usa.
5. O PDF de Busca Ativa imprime o período junto dos outros filtros.
6. A seção de busca ativa do **PDF Executivo continua sem recorte** (carteira inteira em aberto):
   `Results` segue chamando o summary sem datas.
**Impacto:** `shared/types/lis.types.ts` (queries de pending), `backend/src/{controllers/lis-analytics.routes,
services/lis-analytics.service,repositories/lis-analytics.repository}.ts`; `frontend/src/pages/ActiveSearch.tsx`,
`lib/pdf/active-search.ts`; API_CONTRACTS §10.2, PAGES §16.

### D-335: Médico solicitante do Bitlab em `lis_budgets` e linha atrasada que muda requisição/médico
**Contexto:** a Thaisy (Lab Santé) quer o faturamento por médico solicitante, no molde do relatório
por convênio. Em 24/11/2026 o Bitlab pôs na API de Orçamentos v1, como aditivos,
`MEDICO_SOLICITANTE`, `CONSELHO_MEDICO`, `CRM_MEDICO` e `UF_CRM_MEDICO`. No Bitlab o médico só
existe na **requisição**: até o orçamento virar requisição os quatro vêm `null`, cada requisição tem
**um** médico, e criar ou alterar a requisição passa a contar no `tipoData: "alteracao"`. A API
**não** manda a data da requisição. Sem ela, o `changedAt` da linha (maior entre emissão, pagamento
e estorno, D-304) fica antigo, e a janela sobreposta descartava a linha: orçamento conhecido e
pagamento igual. Card CRMLAB-198; o relatório fica para um card seguinte.
**Decisão:**
1. `lis_budgets` ganha `requesting_doctor_name`, `requesting_doctor_council`,
   `requesting_doctor_crm` e `requesting_doctor_uf` (migração 075, SCHEMA §53), normalizados na borda
   (`toLisRow`):
   - nome com `trim`;
   - conselho em maiúscula;
   - número só com dígitos (`normalizeCrm`, a mesma dobra de `doctors.crm`), com no máximo
     20 dígitos;
   - UF em maiúscula, só se for UF válida (`isBrazilUf`).

   Valor que não passa vira `null`. Não há CHECK no banco: um valor estranho do Bitlab não pode
   derrubar o chunk.
2. **Só a API escreve essas colunas.** Linha da planilha (sem os campos) não apaga o médico gravado
   pela API. Linha da API com os campos `null` grava `null`: é o estado do Bitlab (requisição ainda
   não existe). Vale a mesma régua do upsert (`total_value` maior ou igual vence, §11.1) —
   **substituído pela D-340**: requisição e médico da API gravam mesmo com total menor.
3. Na consolidação (`consolidateLisRows`), várias linhas do mesmo orçamento (uma por pagamento) levam
   o médico da linha representante; se ela não tiver médico, usa o da outra linha.
4. **Linha atrasada (D-304) entra também quando a requisição ou o médico mudaram:**
   `knownBudgets` devolve, por orçamento, `requisition_number` e os quatro campos do médico. Uma linha
   da API de antes da marca entra se algum deles for diferente do que está gravado. É o ajuste do
   nosso lado, combinado com o dono do produto, em vez de pedir ao Bitlab uma `DATA_REQUISICAO`.
5. **Vínculo com o cadastro de médicos (CRMLAB-86):** é calculado na leitura, sem coluna
   `doctor_id`. O join é `doctors.crm = requesting_doctor_crm AND doctors.crm_uf =
   requesting_doctor_uf`, no mesmo tenant, só quando `requesting_doctor_council` é `CRM` ou `null`.
   `doctors` não guarda o conselho, e um CRO com o mesmo número não é aquele médico. Calcular na
   leitura faz o médico cadastrado depois já casar com os orçamentos antigos, sem backfill. O índice
   parcial `idx_lis_budgets_tenant_doctor_crm` atende o join. Este card **não** cria médico
   automaticamente no cadastro.
6. **Orçamentos que já viraram requisição antes do deploy** só ganham o médico quando o Bitlab os
   reenviar: alteração nova, rede diária, ou uma rodada `full`, que hoje nenhuma rota dispara
   (D-253). O histórico é preenchido com **uma carga única, desde 01/01/2026** (período escolhido
   pelo dono do produto em 24/11/2026). A carga recua a marca d'água em prod, sem código novo: o tique
   seguinte lê de 01/01/2026 até agora pelo caminho normal, e a marca volta sozinha para o presente
   no fim da rodada. Orçamento antigo não vira cartão, porque a criação exige `issued_on >=
   bitlab_proposals_since` (D-196). Só roda **depois** do deploy de prod com a 075. Rodada antes
   disso traria as linhas sem os campos do médico. Passo a passo, em `/opt/crm-lab`, no `psql` do
   container `postgres`:
   1. conferir as colunas `requesting_doctor_*` em `lis_budgets`;
   2. guardar a marca atual: `SELECT tenant_id, watermark FROM lis_sync_settings WHERE enabled;`;
   3. recuar só o Santé: `UPDATE lis_sync_settings SET watermark = '2026-01-01 00:00:00' WHERE
      tenant_id = '<santé>';`;
   4. acompanhar o log do backend até `lis_sync.completed`. Se vier `lis_sync.failed` com
      `rejected` (`PERIODO_INVALIDO`: o Bitlab pode ter limite de período, que o manual não
      informa), voltar a marca guardada no passo 2. A janela sempre termina em "agora", então recuar
      menos encurta o histórico; outro caminho (consulta do Bitlab por partes) é combinado à parte;
   5. conferir: `SELECT count(*) FILTER (WHERE requesting_doctor_crm IS NOT NULL),
      count(*) FILTER (WHERE requisition_number IS NOT NULL) FROM lis_budgets WHERE issued_on >=
      '2026-01-01';`.
**Impacto:** `backend/migrations/075_lis_budget_requesting_doctor.sql`; `backend/src/lib/{bitlab-client,
lis-spreadsheet}.ts`; `backend/src/repositories/{lis-import,lis-sync-settings}.repository.ts`;
`backend/src/services/lis-sync.service.ts`; SERVICES §24/§24.1, SCHEMA §26/§53. Sem mudança de
contrato HTTP nem de `shared/types` (o relatório trará os tipos).

### D-336: Faturamento por médico solicitante — Resultados, PDF, ficha do médico e curva ABC pelo LIS
**Contexto:** continuação do CRMLAB-198 (D-335). Com o médico da requisição em `lis_budgets`, a
Thaisy (Santé) quer o faturamento por médico, no molde do relatório por convênio. Escopo e escolhas
do dono do produto em 24/11/2026: bloco em Resultados (tabela completa) com top 10 no PDF Executivo,
as duas janelas, faturamento na ficha do médico, curva ABC pelo faturamento e filtro por
representante. Tudo vai para prod junto com a D-335.

A consulta só de leitura ao Bitlab em 24/11 (35 linhas) mostrou:
- os 4 campos vêm sempre como texto, e `null` sem requisição;
- toda requisição tem um único médico;
- conselhos CRM e CRN (nutricionista);
- 8 requisições com CRM `1`, o coringa do laboratório (sem médico ou pedido da enfermagem; item 2).

**Decisão:**
1. **Quem é o médico de uma requisição:** é o médico de qualquer linha de `lis_budgets` daquela
   requisição que tenha o médico preenchido. Vale a linha atualizada mais recentemente
   (`updated_at`). A linha que dá os valores continua sendo a da dedupe por requisição (maior
   `paid_value`, BUSINESS_RULES §11.2). Assim os totais do relatório batem com os KPIs de Resultados.
2. **Chave do médico no relatório:**
   - **identificado** = número com pelo menos `LIS_DOCTOR_MIN_CRM_DIGITS` (3) dígitos e UF. A chave
     é conselho + número + UF;
   - **coringa do Bitlab:** número com menos de 3 dígitos. É o CRM `1`, que o laboratório usa
     quando não há pedido médico ou quando quem pediu foi a enfermagem (confirmado pelo dono do
     produto com o Santé em 24/11/2026). Tudo isso vira **uma linha só**, `doctorKey: "no-doctor"`
     ("Sem médico (CRM 1)"), sem nome nem CRM, porque são várias pessoas que não são médicos;
   - **sem médico:** requisição sem médico nenhum (as de antes da carga do histórico, D-335 item 6)
     vira uma linha só, com `doctorKey: null` ("Sem médico informado").

   O nome exibido do médico identificado é o mais recente da chave.
3. **Vínculo com o cadastro (D-335 item 5):** só médico identificado, com conselho `CRM` ou
   `null`, casado por `doctors.crm`/`crm_uf` do mesmo tenant. A linha casada traz `doctorId` e o
   representante responsável (`doctors.responsible_user_id`).
4. **`GET /lis-budgets/by-doctor`** (gestor/admin, API_CONTRACTS §10.2): todas as linhas do período,
   sem top N e sem o mínimo de `MIN_ORC_RANKING`. É uma prestação de contas, como o detalhe por
   atendente (D-122), não um ranking. As duas janelas seguem o molde de `byInsurance`:
   - **requisição** (`requisitionCount`/`requisitionValue`) é a dedupe dos orçamentos **emitidos**
     no período, a mesma do KPI "Em Requisição" (D-125);
   - **recebido** (`paidCount`/`paidValue`) é a dedupe de todas as requisições, com `paid_on` no
     período e `paid_value > 0`, a mesma do KPI "Recebido".

   Os filtros `insuranceId`/`attendantId` são os do summary. O `responsibleId` deixa só os médicos
   cadastrados daquela carteira; não identificados e "sem médico" saem. A ordem é `paidValue` desc,
   depois `requisitionValue` desc, depois nome. A resposta traz `totals`, que é a soma das linhas.
   Sem cache: o vínculo depende de `doctors`, que o import do LIS não invalida.
5. **Resultados** (PAGES §14): um bloco "Faturamento por médico solicitante" depois do detalhe por
   atendente, com tabela, filtro de representante e ordenação (recebido, em requisição, requisições).
   Ele respeita o filtro de convênio da tela. Linha com `doctorId` abre a ficha. **PDF
   Executivo:** top 10 por recebido numa tabela própria, depois dos convênios. A tabela usa os mesmos
   dados da tela, sem o filtro de representante, e não chama o backend de novo.
6. **Ficha do médico** (PAGES §22b): **`GET /doctors/:id/revenue`**, com o mesmo escopo da ficha
   (o representante só vê a carteira dele; fora dela é `NOT_FOUND`). Mostra requisições, valor em
   requisição e recebido dos **últimos 12 meses**, a mesma janela da curva ABC, e a data da última
   requisição. Médico sem CRM + UF no cadastro responde `matched: false` com zeros, e a tela explica
   que o vínculo é pelo CRM + UF.
7. **Curva ABC pelo faturamento (substitui a base do D-328 item 9):** a base é o **recebido no LIS**
   (`paid_value` deduplicado, `paid_on` nos últimos 12 meses) das requisições do médico, casado como
   no item 3. Pareto, empate, base 0 = C e agenda não mudam. Médico sem CRM + UF fica com base 0,
   portanto C. `proposals.doctor_id` continua existindo, só não entra mais na conta. **Ordem em
   prod:** deploy → carga do histórico (D-335 item 6) → `POST /doctors/abc/recalculate`. Sem a carga,
   quase todo médico cairia em C até o histórico chegar.
**Impacto:** `shared/types/{lis,doctor}.types.ts`; `backend/src/repositories/{lis-doctor-revenue,
doctor-abc}.repository.ts`, `services/{lis-analytics,doctor,doctor-abc}.service.ts`,
`controllers/{lis-analytics,doctor}.routes.ts`; `frontend/src/pages/{Results,Visitation/DoctorProfile}.tsx`,
`lib/pdf/executive-report.ts`; API_CONTRACTS §10.2/§13, PAGES §14/§22b, SERVICES §20/§30.
Inventário de isolamento: mais 1 rota (`GET /doctors/:id/revenue`; as rotas `/lis-budgets` não entram nele).

### D-337: Consulta de orçamentos do Bitlab passa para a API nova (`api.bitlab.net.br`)
**Contexto:** em 26/11/2026 o Bitlab (Fernando) avisou que a consulta de orçamentos passou para a
API nova, junto com a de requisições (CRMLAB-200). O retorno é o mesmo: campos, formatos e
paginação. Mudam o endereço e a chave. O endereço antigo (`integracoes.bitlab.net.br/webhook`)
continua funcionando até a troca. O Bitlab pede que a gente valide em homologação antes de trocar
em produção. A chave de produção é **nova**, diferente da atual e da de homologação, e o Bitlab só
a libera depois da validação.

Teste em homologação em 26/11/2026, com a chave de testes e a partir da máquina de desenvolvimento:
- o envelope e os campos que o CRM lê batem com SERVICES §24.1, nos mesmos tipos (orçamento de teste
  de 29/10/2026, sem requisição nem pagamento);
- a API nova tem **limite de 60 chamadas por minuto por chave**. Acima disso volta `429` com
  `{ success: false, error: "Rate Limit excedido ..." }`. O envelope de erro é em inglês, diferente
  do `sucesso`/`erro` do contrato de orçamentos.

**Decisão:** CRMLAB-201.
1. **Endereço:** o caminho fixo passa de `/v1/bitlab/orcamentos` para `/orcamentos/consulta`.
   `BITLAB_API_BASE_URL` continua sendo da instalação (D-185 item 1) e passa a carregar o ambiente
   do Bitlab:
   - `https://api.bitlab.net.br/v1` em prod (é o padrão do código);
   - `https://api.bitlab.net.br/homologacao` na hml.
2. **Chave:** continua por laboratório, cifrada e colada na tela (D-185). Na troca de prod, o deploy
   com a base nova e a chave nova colada na tela vão **juntos**. A chave antiga não vale no endereço
   novo, e a nova não vale no antigo. Entre um e outro a rodada falha com `auth` e o agendador
   **desliga a sincronização**. Por isso a ordem é: deploy, colar a chave nova, religar a sync e
   rodar "Sincronizar agora". A marca d'água não se perde, e a primeira rodada repõe o intervalo.
3. **`429` vira `unavailable`**, não `contract`: a sync não grava nada, não desliga e tenta de novo
   na próxima rodada. Com o agendador a cada 30 s (D-249), uma rodada sem paginação usa cerca de
   2 chamadas por minuto, bem abaixo do limite.
4. **Homologação ganha sincronização de verdade:** com a base de testes do Bitlab, a hml pode ligar
   a sync com a chave de homologação. Antes ficava desligada por falta de sandbox. O agendador da hml
   continua em `LIS_SYNC_INTERVAL_MS=0` por padrão, e "Sincronizar agora" basta para testar.

**Impacto:** `backend/src/lib/bitlab-client.ts` (caminho e `429`), `backend/src/config/env.ts`
(padrão de `BITLAB_API_BASE_URL`), `docker-compose.prod.yml`, `backend/.env.example`;
SERVICES §24.1, ENVIRONMENTS, DEPLOYMENT.

### D-338: Requisições do Bitlab viram a fonte do faturamento por médico (todas, com ou sem orçamento)
**Contexto:** CRMLAB-200. O faturamento por médico (D-336) só enxerga as requisições que vieram de
orçamento, porque lê `lis_budgets`. O paciente que vai direto ao laboratório, quase sempre por
convênio, fica de fora, e é justamente esse médico que a visitação quer ver. Em 26/11/2026 o Bitlab
entregou a consulta de requisições na API nova (`POST {BITLAB_API_BASE_URL}/requisicoes/consulta`,
mesma chave `x-api-key` da D-337). Ela traz **todas** as requisições, uma por item, com:
- data da requisição e número do orçamento (`null` quando não houver);
- convênio (código, nome e tipo `Particular`/`Convenio`/`Hibrido`);
- médico (nome, conselho, número e UF) e o usuário que cadastrou;
- cobrança do paciente (valor cobrado, descontos, acréscimos, valor pago e pagamentos com data);
- faturamento do convênio (`valorConvenio`, previsão pela tabela enquanto não faturado);
- requisições excluídas no período (`requisicoesExcluidas`);
- nenhum dado do paciente.

O envelope é diferente do de orçamentos: `success`/`error`, paginação por `cursor`, no máximo 1 dia
por chamada e 1.000 por página. Escopo fechado com o dono do produto em 27/11/2026.

**Adendo 29/11/2026 (teste com a chave de produção):** página de 1.000 (ou 100) num dia cheio
volta `500 ERRO_INTERNO`; página de 20 funciona e leva uns 17 s. O cliente pede 20 por página e
espera até 60 s. A carga inicial desde 01/01/2026 fica na casa de horas (perto de 30 mil
requisições), roda uma vez e retoma de onde parou se cair.
**Decisão:**
1. **Fonte única do faturamento por médico.** O relatório por médico em Resultados
   (`GET /lis-budgets/by-doctor`), o top 10 do PDF Executivo, o Excel por médico (CRMLAB-199), a
   ficha do médico (`GET /doctors/:id/revenue`) e a curva ABC passam a ler **só** de
   `lis_requisitions`. Como a API traz todas as requisições, **não há junção nem dedupe** com
   `lis_budgets`. Isso também aposenta, nesses relatórios, a dedupe por `paid_value DESC` e o "médico
   da linha mais recente" da D-336 item 1. **Todo o resto continua só com orçamentos:** conversão,
   Orçado, Em Requisição e Recebido do summary, Busca Ativa, ranking de atendente, conciliação com
   proposta e KPIs comerciais. O médico em `lis_budgets` (D-335) continua sendo gravado, mas sai
   destes relatórios.
2. **Tabelas novas** (migração 076, SCHEMA §54):
   - `lis_requisitions`: uma linha por requisição, `UNIQUE (tenant_id, number)`;
   - `lis_requisition_payments`: os pagamentos dela, com `ON DELETE CASCADE`.

   Ambas têm RLS na mesma migração. A requisição alterada volta inteira e **substitui** a gravada,
   inclusive os pagamentos (apaga e regrava os da requisição). A que vier em
   `requisicoesExcluidas` é apagada.
3. **Valores** (definição do dono do produto):
   - **valor da requisição** = valor do paciente + `faturamentoConvenio.valorConvenio`;
   - **valor do paciente** = `cobrancaPaciente.valorCobrado − descontos + acréscimos`, o líquido
     cobrado;
   - **recebido** = soma dos pagamentos `ATIVO` do paciente, pela **data do pagamento**. Estornado
     não conta. A API não informa quando o convênio paga, por isso o recebido é só do paciente.

   No fio, `requisitionCount`/`requisitionValue` usam a **data da requisição** no período e
   `paidCount`/`paidValue` os pagamentos no período. O shape de `LisDoctorRevenueResponse` não muda.
4. **Curva ABC pelo valor da requisição** (substitui a base da D-336 item 7, escolha do dono do
   produto em 27/11/2026): a base é o **valor da requisição** dos últimos 12 meses
   (`DOCTOR_ABC_WINDOW_MONTHS`, pela data da requisição) das requisições do médico. Sem isso, o
   médico que pede muito por convênio ficaria em C. Pareto, empate, base 0 = C e agenda não mudam.
   A ordem padrão do relatório e do top 10 do PDF passa a ser `requisitionValue` desc, depois
   `paidValue` desc, depois nome.
5. **Médico, convênio e atendente:**
   - o médico é normalizado como na D-335 item 1 (mesma função), e as regras de identificado,
     coringa (`no-doctor`) e sem médico (`null`) da D-336 itens 2–3 valem iguais;
   - o vínculo com `doctors` continua calculado na leitura (CRM + UF, conselho `CRM` ou vazio);
   - convênio e atendente são resolvidos como no import do LIS, pelo nome (BUSINESS_RULES §11.4 e
     §11.6). `PARTICULAR` vira `insurance_id = null`, e o convênio que não existe é criado
     (D-114). Assim os filtros `insuranceId`/`attendantId` de Resultados continuam valendo.
6. **Sincronização** (`LisRequisitionSyncService`, SERVICES §24.2). Usa a mesma chave e o mesmo
   liga/desliga de `lis_sync_settings`, com estado próprio em colunas `requisitions_*` da mesma
   tabela:
   - **Carga inicial:** `tipoData: "emissao"`, um dia por vez, de `LIS_REQUISITIONS_SINCE`
     (padrão `2026-01-01`) até hoje. Cada dia é gravado e marcado (`requisitions_load_next_day`)
     antes do seguinte, então uma carga interrompida (deploy, queda, `429`) continua de onde parou.
     Ao terminar, a marca d'água vira a hora em que a carga começou. O que mudou durante a carga
     volta na primeira rodada incremental.
   - **Incremental:** `tipoData: "alteracao"`, de `requisitions_watermark` até agora, em janelas
     de no máximo 1 dia, mandando o `cursor` guardado (`requisitions_cursor`), como manda o
     Bitlab. Janela lida por inteiro avança a marca para o fim dela. A última janela avança para a
     `marcaDagua` devolvida. Uma rodada lê todas as páginas de uma janela antes de gravar; se
     falhar, nada daquela janela é gravado e a marca não anda.
   - **Ritmo:** pelo menos 1,5 s entre chamadas (no máximo 40/min, abaixo do limite de 60/min da
     D-337). Um `429` na carga espera 60 s e tenta de novo, até 3 vezes. Fora isso, `429` é
     `unavailable` e a próxima rodada continua.
   - **Agendador:** **07:00 e 13:00** de Brasília (`LIS_REQUISITIONS_SYNC_TIMES`). O tique confere
     a cada minuto se passou de um horário sem rodada desde então, e roda para cada laboratório com
     a sincronização ligada. Só existe onde o agendador do LIS está ligado (`LIS_SYNC_INTERVAL_MS >
     0`, então não na hml). Uma rodada por vez por laboratório, com trava em memória.
   - **Falha:** fica em `requisitions_last_error`. **Não desliga** a sincronização de orçamentos,
     nem quando é `auth`: a chave pode valer para um e não para o outro.
7. **Tela Integração LIS** (PAGES §20): um bloco "Requisições" com a situação (carga inicial em X%,
   última rodada, último erro e próximos horários) e o botão **"Sincronizar requisições agora"**,
   para gestor/admin. O botão chama `POST /settings/lis-integration/requisitions/sync`, que
   **responde 202 na hora** e roda em segundo plano: a carga inicial leva de 10 a 15 minutos. A tela
   acompanha pelo `GET`. Audit log `run_lis_requisitions_sync`.
8. **Ordem em prod:** deploy → "Sincronizar requisições agora" (carga inicial) → conferir o total →
   `POST /doctors/abc/recalculate`. Enquanto a carga não termina, o relatório por médico mostra só
   o que já entrou. Os totais por médico e a ABC **mudam**, e isso é esperado: requisição sem
   orçamento, convênio no valor e data da requisição. Avisar o laboratório antes. A divisão
   Particular/Convênio por médico fica para depois.
**Impacto:** `backend/migrations/076_lis_requisitions.sql`; `backend/src/lib/bitlab-requisitions-client.ts`;
`backend/src/repositories/{lis-requisition,lis-doctor-revenue,doctor-abc,lis-sync-settings,lis-import}.repository.ts`;
`backend/src/services/{lis-requisition-sync,lis-sync}.service.ts`; `controllers/lis-sync.routes.ts`;
`main.ts`; `config/env.ts`; `shared/types/lis.types.ts`; `frontend/src/pages/{LisIntegrationSettings,Results}`;
SCHEMA §31/§54, BUSINESS_RULES §11.13, API_CONTRACTS §10.2/§10.3/§13, SERVICES §20/§24.2/§30,
PAGES §14/§20/§22b, ENVIRONMENTS, DEPLOYMENT. Rota nova `POST
/settings/lis-integration/requisitions/sync`. O inventário de isolamento (`route-tenant-isolation.spec.ts`)
não muda, porque o módulo `/settings/lis-integration` não está nele hoje. O isolamento da rota nova é
coberto em `tests/lis/lis-requisition-sync.spec.ts`.

### D-339: Contadores da barra lateral contam conversas, não mensagens (CRMLAB-202)
**Decisão:**
1. **Atendimento:** `GET /conversations/unread-count` passa a devolver a quantidade de conversas
   ativas com `unread_count > 0` no mesmo recorte de visibilidade de D-277, e não mais a soma de
   `unread_count`. Dois pacientes que mandaram 12 mensagens no total = `2`.
2. **Contrato:** sem campo novo — o campo `unreadMessages` mantém o nome e muda o significado
   (decisão do dono do produto). Substitui o item 1 de D-277 só no que conta.
3. **Chat interno:** o badge do item conta os canais com `Channel.unreadCount > 0` em vez de
   somar as mensagens (substitui o item 2 de D-277). O badge por canal dentro do chat continua
   mostrando mensagens.
4. **Grupo recolhido:** continua somando os contadores dos itens — agora conversas/canais.
5. **Texto:** nenhum texto visível novo; só o nome acessível troca "mensagens não lidas" por
   "conversas com mensagens não lidas".
**Motivo:** pedido do dono do produto — o número deve dizer quantos pacientes estão esperando
resposta, não quantas mensagens chegaram.
**Impacto:** backend `conversation.repository.ts` (`countUnreadConversations`),
`conversation.service.ts`; `shared/types/conversation.types.ts` (comentário); frontend
`Sidebar.tsx`. API_CONTRACTS (`GET /conversations/unread-count`), COMPONENTS (Sidebar), PAGES.

### D-340: Requisição e médico da API gravam mesmo quando o total do orçamento cai (CRMLAB-204)
**Contexto:** em 01–02/12/2026 a sincronização de orçamentos reprocessou 1 linha "atrasada" a cada
30 s (`lis_sync.late_rows`, ~1.300 `lis_imports` de 1 linha por dia; o mesmo em 25–26/11). Caso:
orç. 72380, cotado em PARTICULAR R$ 919,00 e em outra tabela R$ 689,25. O paciente fechou pela mais
barata, e o Bitlab passou a mandar o orçamento com requisição, médico e **total menor**. O upsert de
`lis_budgets` só atualiza com `EXCLUDED.total_value >= lis_budgets.total_value` (§11.1), então
descartava a linha inteira: requisição e médico nunca eram gravados, a comparação da D-335 item 4
nunca convergia e a linha voltava em toda rodada. Em prod, 36 orçamentos tinham requisição em
`lis_requisitions` e `requisition_number` vazio — contavam como não convertidos (conversão, Em
Requisição, Busca Ativa, propostas).
**Decisão:**
1. A §11.1 continua valendo para os **valores** (convênios, totais, desconto, atendente, emissão):
   total menor não regride o gravado.
2. **Linha da API** (com os campos do médico, D-335 item 2) grava `requisition_number`,
   `requisition_value` e os quatro campos do médico **mesmo com total menor**, num `UPDATE` logo depois
   do upsert que só toca a linha se algum desses campos difere (e aí atualiza `import_id` e
   `updated_at`). Linha da planilha segue só a §11.1.
3. Os orçamentos já afetados em prod são corrigidos relendo o período pelo Bitlab depois do deploy;
   a conciliação do mesmo chunk leva a proposta vinculada a `ganho` como em qualquer requisição nova.
**Motivo:** decisão do dono do produto (opção A, 02/12/2026). A requisição é fato da conversão, não
valor de cotação; manter a §11.1 nos valores evita mexer no "Orçado".
**Impacto:** backend `lis-import.repository.ts` (`upsertBudget`); teste em `lis-sync.spec.ts`.
BUSINESS_RULES §11.1, SERVICES §24.

### D-341: Histórico de interações da ficha agrupado por dia, com a conversa em balões (CRMLAB-203)
**Contexto:** na ficha do contato, o Histórico de interações era uma lista corrida de cartões
(20 por página, prévia de 160 caracteres). Para ler a conversa de um dia era preciso descer
cartão por cartão, e um mesmo dia ficava cortado entre páginas.
**Decisão** (dono do produto, 03/12/2026):
1. A ficha mostra uma lista de **dias** com a contagem de mensagens. O dia é a **data local do
   laboratório** (`businessHours.timezone`), não a UTC.
2. Clicar no dia abre a conversa daquele dia em **balões**, como no Atendimento: texto completo e
   mídia, somente leitura.
3. Abertura de conversa, orçamento criado, mudança de estágio e mensagem de sistema ficam **no
   dia**, como linha de evento na hora em que aconteceram. Filtro de tipo e ordem continuam.
4. Ao carregar, o dia mais recente vem aberto e os outros fechados; vários podem ficar abertos.
5. Dois endpoints novos: `GET /patients/:id/timeline/days` (dias, paginado por **dia**) e
   `GET /patients/:id/timeline/days/:day` (entradas do dia com o `Message` completo, teto de 500 e
   `truncated`). Ambos com o **mesmo recorte** de `GET /patients/:id/timeline` (D-060/D-273).
   `GET /patients/:id/timeline` continua existindo, sem mudança.
**Motivo:** ler o histórico como conversa, dia a dia. Paginar por dia evita cortar o dia ao meio;
buscar o conteúdo só ao abrir mantém a ficha leve.
**Impacto:** `shared/types/patient.types.ts`; backend `patient.repository.ts`,
`message.repository.ts` (leitura por ids), `patient.service.ts`, `patient.routes.ts`; frontend
`PatientTimeline.tsx`, `api/patients.ts`, `api/query-keys.ts`. API_CONTRACTS §2c, PAGES (ficha do
contato).

### D-343: Busca Ativa liberada para a atendente, com a carteira inteira (CRMLAB-207)
**Contexto:** a Busca Ativa (`/active-search`, PAGES §16) era só manager/admin, no grupo Gestão do
trilho, e o router `/lis-budgets` inteiro exigia `requireRoles('manager','admin')`. A equipe de
atendimento é quem liga para o paciente que tem requisição e não pagou, e dependia da gestão para
ver a fila.
**Decisão:** (dono do produto, 03/12/2026)
1. A **atendente** acessa a Busca Ativa com a **carteira inteira** do laboratório (sem recorte pelo
   usuário logado; o filtro de atendente continua opcional), os mesmos valores em R$ e o mesmo
   **Exportar PDF** da gestão.
2. A API libera para attendant/manager/admin só o que a tela usa: `GET /lis-budgets/pending`,
   `/pending/summary` e `/filters`. A permissão sai do `router.use` e vai para cada rota;
   Conferência, Resultados e por médico seguem manager/admin. O representante fica de fora
   (o card é para a atendente; ele não trabalha cobrança).
3. No trilho, "Busca Ativa" vira item **solto logo abaixo de "Digitalizações"** e sai do grupo
   Gestão para todos os perfis (uma entrada só).
**Motivo:** quem cobra é a atendente; a fila é operacional, não indicador de gestão.
**Impacto:** backend `lis-analytics.routes.ts` e `lis-analytics.service.ts`; frontend
`route-config.ts`. PAGES §16 e tabela de rotas, API_CONTRACTS §10.2.

### D-344: Conselho no cadastro do médico e carga única dos solicitantes particulares (CRMLAB-211)
**Contexto:** a D-335 (item 5) decidiu que o médico do Bitlab **não** entra sozinho no cadastro:
o laboratório cadastra à mão e o vínculo com as requisições é feito na leitura, por CRM + UF. O
Lab Santé (Thaisy, 04/12/2026) pediu o contrário para o histórico: puxar para o cadastro os médicos
das requisições **particulares**, e poder cadastrar **nutricionista**, que tem CRN, não CRM. O
cadastro só guardava CRM + UF, então um CRN 1234/SC colidiria com o CRM 1234/SC.
**Decisão:** (dono do produto, 04/12/2026)
1. **Conselho no cadastro:** `doctors.council`, um de `CRM`, `CRN`, `CRO`, `CRBM` ou `OUTRO`
   (`DOCTOR_COUNCILS` em `shared/types/doctor.types.ts`). Preenchido **se e só se** há número
   (`crm`); sem conselho no corpo, número novo assume `CRM` (compatível com quem já chama a API). Os
   médicos que já têm número viram `CRM` na migração 077. Os campos `crm`/`crmUf` mantêm o nome no
   fio e passam a ser "número do conselho" e "UF do conselho".
2. **Unicidade:** passa a ser **(laboratório, conselho, número, UF)**. O `409
   DOCTOR_CRM_ALREADY_EXISTS` ganha `council` em `details`.
3. **Vínculo com o LIS (revoga a parte de conselho da D-335 item 5):** o conselho da requisição é
   lido como `NULL` → `CRM`; `CRM`/`CRN`/`CRO`/`CRBM` → ele mesmo; qualquer outro → `OUTRO`; e tem
   de ser igual a `doctors.council`. Uma expressão só (`lisCouncilSql`, em
   `lis-doctor-revenue.repository.ts`) para o relatório, a ficha e a curva ABC.
4. **Especialidade "Nutricionista"** entra na lista padrão (`DEFAULT_DOCTOR_SPECIALTIES`) e é semeada
   em todos os laboratórios pela migração 078 (se já houver uma com o mesmo nome normalizado, nada
   muda). A especialidade continua escolhida à mão na ficha.
5. **Carga única (migração 078, dados, idempotente):** para cada laboratório, um médico por
   (conselho normalizado, número, UF) das `lis_requisitions` **particulares**
   (`upper(btrim(insurance_type)) = 'PARTICULAR'`; `Convenio` e `Hibrido` ficam de fora) com médico
   **identificado** (número com 3 a 10 dígitos e UF válida) e nome. Nome = o da requisição mais
   recente. Entra **ativo**, **sem especialidade**, **sem responsável**, `created_by` nulo e com a
   observação "Importado das requisições particulares do Bitlab (CRMLAB-211)". Quem já está
   cadastrado (ativo ou inativo, mesmo conselho/número/UF) não é tocado. Sem audit por médico (é
   migração, como a 071).
6. **Só esta vez:** médico que aparecer depois continua sendo cadastrado à mão (a D-335 vale daqui
   para a frente). Não há job nem botão de importação.
7. Os importados aparecem no filtro **"Sem responsável"** (D-329); para editar um deles é preciso
   atribuir o responsável na mesma edição, como já é a regra.
**Motivo:** o laboratório quer trabalhar a carteira de quem já manda paciente particular sem
digitar centenas de médicos; o conselho evita juntar nutricionista e médico de mesmo número.
**Impacto:** migrações 077 (DDL) e 078 (dados); `shared/types/doctor.types.ts`;
`doctor.repository.ts`, `doctor.service.ts`, `doctor.routes.ts`, `lis-doctor-revenue.repository.ts`;
frontend `DoctorModal.tsx` e onde o número aparece ("CRN 1234/SC"). SCHEMA §55, BUSINESS_RULES §12,
API_CONTRACTS §13, API_ERRORS, PAGES §22.

### D-345: Mensagem de busca ativa pelo WhatsApp a partir da Busca Ativa (CRMLAB-213)
**Contexto:** a Busca Ativa (PAGES §16) lista as requisições sem pagamento, mas a equipe não tinha
como chamar o paciente dali nem como saber se alguém já tinha chamado.
**Decisão:** (dono do produto, 09/12/2026)
1. Cada linha da Busca Ativa ganha um **ícone do WhatsApp**. O clique abre uma **prévia** do texto;
   confirmada, a mensagem sai **na hora**, pelo modelo aprovado da Meta
   **`pesquisa_motivo_pre_cadastro`** (`pt_BR`), com `{{1}}` = **primeiro nome de quem envia**
   (`ACTIVE_SEARCH_TEMPLATE` e `activeSearchTemplateVariables` em `@crm-lab/shared`). O texto do
   modelo traz "Hoje fazem 15 dias" fixo; o dono do produto aceitou usar assim em qualquer faixa.
2. **Telefone:** o da conversa vinculada à proposta do orçamento (`lis_budgets.proposal_id` →
   `proposals.conversation_id` → `conversations.patient_phone`). Linha sem proposta, proposta sem
   conversa ou telefone que não passa em `normalizeBrazilianPhone` → **ícone desabilitado com dica**
   do motivo. Modelo fora da lista aprovada do laboratório (ainda em análise, recusado, laboratório
   em QR) → ícone desabilitado com a dica "modelo ainda não aprovado".
3. O envio usa o **mesmo caminho da Nova conversa** (`ConversationService.startWhatsApp` por
   telefone, D-175): reaproveita a conversa do número, reabre a encerrada para quem enviou, assume a
   da fila livre e recusa a ativa de outra atendente (`CONVERSATION_ALREADY_ASSIGNED`). Efeito: o
   primeiro envio deixa a conversa com quem enviou; daí em diante só ela, o gestor e o admin
   reenviam (a outra atendente vê com quem está).
4. **Marca "mensagem enviada" fica na proposta do CRM** (`proposals.active_search_message_at` e
   `active_search_message_by`, só o **último** envio). Gravada só quando o envio é aceito; falha do
   canal não marca. Audit `send_active_search_message`.
5. **Reenvio livre**, sem bloqueio nem contador. **Sem filtro** "contatado / não contatado".
6. **Quem pode:** todo papel da Busca Ativa (`ACTIVE_SEARCH_ROLES`: attendant, manager, admin), para
   qualquer linha do laboratório — a mesma carteira inteira da D-343.
**Motivo:** a cobrança é feita da própria fila; a marca evita duas atendentes chamarem o mesmo
paciente sem saber.
**Impacto:** migração 079; `shared/types/lis.types.ts` e `shared/constants`;
`lis-analytics.repository.ts` (campos novos no `/pending`); `active-search-message.service.ts` e
`proposal.routes.ts` (`POST /proposals/:id/active-search-message`); frontend `ActiveSearch.tsx`.
O driver mock da Cloud API (`MOCK_META_TEMPLATES`: dev, testes e hml com
`WHATSAPP_CLOUD_API_MOCK=true`) passa a listar o modelo, para validar a tela sem a Meta.
SCHEMA §56, API_CONTRACTS §3 e §10.2, PAGES §16, BUSINESS_RULES §11.14.

### D-346: Digitalizações no clipe do Chat Interno (CRMLAB-216)
**Contexto:** a foto da fila Digitalizações (D-327) só saía pelo clipe do Atendimento. Para mostrar um
documento a um colega, a pessoa tinha de baixar a foto e anexar de novo no chat interno (D-271).
**Decisão:** (Michel, 14/12/2026)
1. O clipe do Chat Interno ganha **"Digitalizações"**, abaixo de "Documento", com o mesmo `ScanPicker` e a
   mesma prévia do Atendimento. Vale em canal e em DM, para **todos os laboratórios**.
2. **Usar no chat interno tira a foto da fila**, como no Atendimento. `POST
   /internal-chat/channels/:id/attachments` aceita `scanId` no lugar do arquivo; a retirada da fila, a
   mensagem e o anexo são gravados na **mesma transação** (falhou qualquer um, a foto continua na fila).
3. **Todos os usuários do chat interno** veem a opção. Nenhuma permissão nova foi aberta: attendant,
   representative, manager e admin já leem `/scans` (tela e API) e são exatamente os papéis do chat
   interno; `platform_operator` segue fora dos dois. Se um dia `/scans` perder algum desses papéis, o
   clipe do chat precisa de listagem própria — os testes por papel acusam.
4. **Só as fotos da fila** (JPEG/PNG). PDF fica fora; a D-327 não muda.
5. A foto enviada vira anexo comum do chat (`internal_message_attachments`) e **fica guardada sem
   prazo**: não segue os 2 dias da fila.
**Impacto:** sem migração. API_CONTRACTS §3b e §15.3, PAGES §9, SECURITY.md, SERVICES §7 e §36,
COMPONENTS (`ScanPicker` passa a `components/conversation/`, usado em duas telas).

### D-347: "Visita" como tipo de registro manual na ficha do médico (CRMLAB-219)
**Contexto:** "Registrar interação" só oferecia ligação, e-mail e WhatsApp, e a equipe queria anotar
também a visita. A ficha já mostra as visitas da Agenda (`doctor_visits`), que têm check-in/out.
**Decisão:** (Michel, 17/12/2026, opção A)
1. `doctor_interactions.type` aceita `visita` (migração 080, só o `CHECK`).
2. É **anotação na ficha**: não cria visita na Agenda e **não conta no Relatório de Visitação** (a
   D-333 não muda). "Realizada" continua nascendo só do check-out (D-258).
3. Na linha do tempo o título é **"Visita (registro manual)"**, para não confundir com a da Agenda.
4. O filtro **"Visitas"** traz as duas (`?types=visita`), sem opção repetida.
**Alternativa descartada:** criar uma visita já realizada a partir do registro, contando no relatório.
**Impacto:** migração 080; `shared/types/doctor-timeline.types.ts`; `DoctorProfile.tsx`; testes da
linha do tempo, do feed, da ficha e da migração. SCHEMA §38, API_CONTRACTS §13, BUSINESS_RULES §15,
SERVICES §32, PAGES §22b.

### D-348: Última mensagem enviada ao paciente no cartão da proposta (CRMLAB-217)
**Contexto:** no follow-up as atendentes não lembram se já mandaram mensagem nem quando, e precisam
abrir a conversa para descobrir. O estágio não prova contato (o motor de tempo move o cartão sozinho).
**Decisão:** (Michel, 17/12/2026 — exceção à pausa do CRMLAB-212)
1. `Proposal` ganha **`lastOutboundMessage`** (`{ sentAt, sentByName }` ou `null`): a última mensagem
   enviada por **pessoa do laboratório** na conversa vinculada, de `messages.created_at` ≥
   `proposals.created_at`, por qualquer caminho (cartão, Atendimento, Busca Ativa, celular).
2. **Não contam:** automática (`automation` preenchido), de sistema, com falha (`status = 'failed'`) e
   apagada para todos (`deleted_at`): o paciente não ficou com ela. Vale a anterior que contar.
3. `sentByName` é quem enviou (não a dona da conversa); `null` = enviada pelo celular do laboratório,
   e a tela escreve "Celular".
4. **Calculado na leitura**, sem coluna nem migração: usa o índice parcial `idx_messages_human_reply`
   (046), repetindo o predicado dele. Vale para as propostas antigas.
5. **Tempo real:** `conversation.new_message` ganha `fromTeam: true` quando a mensagem é de pessoa do
   laboratório. Só então o front refaz `['proposals']`/`['proposal', id]`: mensagem de paciente não
   refaz o pipeline (D-288, limite de requisições). Falha, nova tentativa e apagamento também refazem.
**Limite conhecido:** duas propostas na mesma conversa podem mostrar a mesma mensagem.
**Fora:** contador, filtro "sem mensagem há X dias", entregue/lida, resposta do paciente.
**Impacto:** sem migração. `shared/types/proposal.types.ts` e `websocket.types.ts`;
`proposal.repository.ts`; `message.service.ts`; `ws.ts`, `ProposalCard`, `ProposalModal`.
API_CONTRACTS §3, FRONTEND_BACKEND "Real-time", PAGES §5 e §6.
