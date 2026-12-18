# 📊 STATUS do Projeto

Arquivo de coordenação vivo. Todo agente atualiza aqui ao reivindicar, avançar ou concluir tarefas.

**Última atualização:** 2026-12-17 (CRMLAB-217: última mensagem enviada no cartão da proposta)

---

## Legenda

- ⬜ Não iniciado
- 🔄 Em andamento (com nome do agente)
- ✅ Concluído (com data)
- ⛔ Bloqueado (com motivo)

---

## Onda 1 — Fundação

| Tarefa | Domínio | Status | Agente | Notas |
|--------|---------|--------|--------|-------|
| docker-compose (Postgres + Redis) | infra | ⬜ | — | |
| Estrutura de pastas frontend/backend | infra | ⬜ | — | |
| Kernel do backend (config, db, http, lib, helpers de teste) | api | ✅ 2026-08-23 | Agent-Kernel | `src/config` `src/db` `src/http` `src/lib` `src/app.ts` `src/main.ts` `tests/helpers` `tests/kernel`. 62 testes verdes. Ponto de extensao de rotas: `src/http/modules.ts` |
| Migração 001: schema inicial | db | ✅ 2026-08-23 | Agent-DB | `001_initial_schema.sql` + `002_row_level_security.sql`. 13 tabelas, correções do D-012, RLS real nas 13 (inclusive `tenants`, por `id`) verificada em PGlite com 2 tenants |
| Design tokens CSS (temas + rampas) | ui | ✅ 2026-08-23 | Agent-UI-Foundation | `frontend/src/styles/tokens.css` + `tailwind.config.js` (tema mapeado para CSS vars) + `src/lib/theme.ts` (`applyTheme`, `THEME_PRESETS`) |
| Componentes base (Button, Chip, Input, Card, Badge) | ui | ✅ 2026-08-23 | Agent-UI-Foundation | `ui/`: Button, Chip, Badge, Input, TextArea, SearchInput, SegmentedControl, Select, Toggle, Tooltip, Toast · `shared/`: Avatar, EmptyState, Modal, DataTable, MoneyDisplay, DateDisplay · `lib/format.ts` · 193 testes verdes |

## Onda 2 — Auth e Layouts

| Tarefa | Domínio | Status | Agente | Notas |
|--------|---------|--------|--------|-------|
| AuthService + JWT multitenant | api | ✅ 2026-08-23 | Agent-API-Auth | `services/auth.service.ts` + `controllers/auth.routes.ts` + repos `user`/`tenant`/`refresh-token`. Login (tema embutido), refresh com rotação + detecção de reuso (D-015), logout, `validateToken`. 14 testes em `tests/auth/` |
| UserService + endpoints `/users` | api | ✅ 2026-08-23 | Agent-API-Auth | `services/user.service.ts` + `controllers/user.routes.ts`. `GET /users/me`, `GET/POST /users`, `PATCH /users/:id` (admin). D-013: sem auto-elevação. Isolamento 2 tenants coberto (PATCH cross-tenant = 404). 17 testes em `tests/users/` |
| Middleware tenant isolation | api | ✅ 2026-08-23 | Agent-Kernel | `db.withTenant()` (SET LOCAL ROLE crm_app + set_config('app.tenant_id', $1, true)) + `requireAuth`/`requireRoles`. Isolamento provado com 2 tenants em `tests/kernel/tenant-isolation.spec.ts` |
| Seeds de desenvolvimento | db | ✅ 2026-08-23 | Agent-DB-Seeds | `src/db/seeds/` (`index.ts` · `dev.ts` · `e2e.ts` · `e2e-fixtures.ts` · `catalog.ts` · `writers.ts` · `themes.ts` · `ids.ts`). **3 tenants** (`lab-vida` Terracota, `lab-central` Azul Jaleco, `plataforma`), 8 usuários (senha `senha123`, credenciais impressas no fim), 106 exames, 114 conversas, 481 mensagens, 44 propostas nos 6 estágios (1 `pending` com 25%), histórico legal, audit logs. `npm run seed:e2e` = dataset fixo. Idempotente (truncate+recria), recusa rodar em `NODE_ENV=production`. 26 testes em `tests/seeds/` |
| Layout Sidebar (244/72px) | ui | ✅ 2026-08-23 | Agent-UI-Shell | `components/layout/Sidebar.tsx` — itens de `routes/route-config.ts`; recolhe sozinha para atendente em `/attendance` |
| Shell do Inbox (3 colunas) | ui | ✅ 2026-08-23 | Agent-UI-Shell | `InboxLayout` (336 \| flex min 440 \| 316) + `BudgetLayout` (flex min 520 \| 372) + `AppShell`/`PlatformShell`/`PageHeader`/`PageContainer` |
| Bootstrap (`main.tsx` + `App.tsx`) | ui | ✅ 2026-08-23 | Agent-UI-Shell | Importa `@/styles/tokens.css`; `QueryClientProvider` → `ToastProvider` → `RouterProvider` |
| Camada de API + interceptor de refresh | ui | ✅ 2026-08-23 | Agent-UI-Shell | `src/api/` — 10 módulos de recurso + `client`/`error-handler`/`query-keys`/`ws`. Refresh único compartilhado, testado com 5 requisições concorrentes |
| Estado global (Zustand) | ui | ✅ 2026-08-23 | Agent-UI-Shell | `useAuthStore` (sessão, persistida) + `useUIStore`. Fronteira "dado de servidor nunca no Zustand" é teste, não convenção |
| Roteamento + guards | ui | ✅ 2026-08-23 | Agent-UI-Shell | Todas as rotas de PAGES.md com `requiredRoles`; sem permissão → redirect + toast; `/` redireciona por perfil |

## Onda 3 — Conversas e Catálogo

| Tarefa | Domínio | Status | Agente | Notas |
|--------|---------|--------|--------|-------|
| ConversationService + endpoints | api | ✅ 2026-08-23 | Agent-API-Conversations | `services/conversation.service.ts` + `controllers/conversation.routes.ts` + `repositories/conversation.repository.ts`. `GET /conversations` (com `counts` derivados do mesmo SELECT), `GET /conversations/:id` (marca como lida — D-027), `PATCH /conversations/:id`, `POST /conversations/:id/read`. Corrida de atribuição resolvida na escrita (D-023), transferência com mensagem de sistema. 29 testes em `tests/conversations/` |
| MessageService + WebSocket | api | ✅ 2026-08-23 | Agent-API-Conversations | `services/message.service.ts` + `services/whatsapp.service.ts` + `lib/queue.ts` + `controllers/webhook.routes.ts`. `POST /conversations/:id/messages`, webhooks públicos com HMAC em tempo constante, retry exponencial 3×, driver mock em dev/teste. **`createSystemEvent` pronto para o ProposalService** — ver pedido abaixo. 35 testes em `tests/messages/` e `tests/whatsapp/` |
| ExamCatalogService + endpoints | api | ✅ 2026-08-23 | Agent-API-Catalog | `GET/POST/PATCH /exams` + cache 1h por tenant. 42 testes em `backend/tests/catalog/`. `getByIds`/`resolveActiveByIds` prontos para o ProposalService (SERVICES.md §5) |
| Tela Login | ui | ✅ 2026-08-23 | Agent-UI-Attendance | `src/pages/Login.tsx` + `Login.spec.tsx` (9 testes). Tema aplicado do payload do login (sem request extra); erro genérico único para credencial errada / e-mail inexistente / conta inativa |
| Tela Atendimento (inbox funcional) | ui | ✅ 2026-08-23 | Agent-UI-Attendance | `src/pages/Attendance/` + `components/conversation/` (`ConversationItem`, `MessageBubble`, `Composer`). 3 colunas, chips com contagem do servidor, markAsRead ao abrir, estados de carregando/vazio/erro. **Sem mocks**: consome `GET /conversations` real — a tela fica no estado de erro enquanto o ConversationService não existir |

## Onda 4 — Propostas ✅ (concluída em 2026-08-24)

| Tarefa | Domínio | Status | Agente | Notas |
|--------|---------|--------|--------|-------|
| ProposalService (alçada + cálculo) | api | ✅ 2026-08-23 | Agent-API-Proposals | `services/proposal.service.ts` + `repositories/proposal.repository.ts` + `controllers/proposal.routes.ts`. `GET/POST /proposals`, `GET /proposals/:id`, `PATCH /:id/status|discount|approve|reject`. Total sempre derivado (`calculateTotal` de shared), snapshot D-004, alçada lida do banco, matriz de `ALLOWED_TRANSITIONS`, histórico + WS + auditoria. 64 testes em `tests/proposals/` |
| ApprovalService | api | ✅ 2026-08-23 | Agent-API-Proposals | `services/approval.service.ts` (+ `internal-chat.service.ts` e `controllers/internal-chat.routes.ts`, SERVICES.md §7). Pedido postado em `#aprovacoes` com proposta anexada + WS `approval.requested`; aprova só manager/admin dentro da própria alçada; sem auto-aprovação (D-046). 23 testes em `tests/approvals/` e `tests/internal-chat/` |
| **Plano: 7 Telas UI + Validador** | ui+qa | 🔄 planejado | — | Plano em `docs/superpowers/plans/2026-08-24-onda-4-ui-screens.md`. 7 agentes paralelos (Novo Orçamento, Pipeline, Modal Proposta, Catálogo, Conversão, Personalização, Usuários) + E2E. Execução: `superpowers:subagent-driven-development` ou `superpowers:dispatching-parallel-agents` |
| Tela Novo Orçamento (Budget/new) | ui | ✅ 2026-08-24 | Agent-UI-Budget | Task 1 do plano: catálogo segmentado, desconto com validação, resumo com total derivado |
| Tela Pipeline (Proposals) + Modal | ui | ✅ 2026-08-24 | Agent-UI-Proposals + Agent-UI-ProposalModal | Tasks 2-3: 6 colunas kanban, cartões clicáveis, modal com histórico, aprovação, win/loss |
| Tela Catálogo (Catalog) | ui | ✅ 2026-08-24 | Agent-UI-Catalog | Task 4: tabela de exames, atendente lê, gestor cria/edita |
| Tela Conversão (Analytics) | ui | ✅ 2026-08-24 | Agent-UI-Analytics | Task 5: dashboard com funil, receita, motivos de perda, top performers |
| Tela Personalização (Settings/theme) | ui | ✅ 2026-08-24 | Agent-UI-Theme | Task 6: selector de 5 presets + custom color picker |
| Tela Usuários (Settings/users) | ui | ✅ 2026-08-24 | Agent-UI-Users | Task 7: CRUD de usuários, papéis, alçada, ativo/inativo |
| E2E fluxos 1-3 | qa | ✅ 2026-08-24 | Agent-QA-E2E | Task 9: `e2e/workflows/` com `playwright.config.ts`, `helpers.ts`, `flow-1-new-budget.spec.ts`, `flow-2-approval.spec.ts`, `flow-3-win-loss.spec.ts`. 3 specs testando fluxos críticos: orçamento novo, aprovação de desconto alto, ganho/perda. Importa constantes de `backend/src/db/seeds/e2e-fixtures.ts`. Typecheck ✅ |

## Onda 5 — Analytics, Tema e Plataforma ✅ (concluída em 2026-08-24)

| Tarefa | Domínio | Status | Agente | Notas |
|--------|---------|--------|--------|-------|
| AnalyticsService | api | ✅ 2026-08-23 | Agent-API-Analytics | `services/analytics.service.ts` + `repositories/analytics.repository.ts` + `controllers/analytics.routes.ts`. `GET /analytics/conversion\|pipeline\|team`. Todos os números derivam de `proposals` (BUSINESS_RULES §5); cache 5 min por **(tenant, escopo do usuário, relatório, período)**. Atendente recebe `partial: true` e só as próprias métricas. 41 testes em `tests/analytics/` |
| PlatformService (console isolado) | api | ✅ 2026-08-23 | Agent-API-Analytics | `services/platform.service.ts` + `repositories/platform.repository.ts` + `controllers/platform.routes.ts`. `GET\|POST /platform/tenants`, `GET /platform/billing`. Só `platform_operator`; `withoutTenant` como exceção auditada; onboarding atômico (tenant + tema Terracota + `#geral`/`#aprovacoes` + admin). 29 testes em `tests/platform/` |
| ThemeService | api | ✅ 2026-08-23 | Agent-API-Auth | `services/theme.service.ts` + `controllers/theme.routes.ts`. `GET/PATCH /themes/current`, `GET /themes/presets` (5 presets estáticos). Só cores base (D-005); hex validado. 11 testes em `tests/theme/` |
| AuditService | api | ✅ 2026-08-23 | Agent-API-Auth | `services/audit.service.ts` (append-only, `log()` nunca lança, `failures` inspecionável) + `GET /audit` admin. **Infraestrutura compartilhada** — ver pedido abaixo. 9 testes em `tests/users/audit.spec.ts` |
| Tela Conversão | ui | ✅ 2026-08-24 | Agent-UI-Analytics | `pages/Analytics.tsx`. Aviso de **versão parcial** (`partial: true`) para atendente entregue na rodada de correção |
| Tela Personalização | ui | ✅ 2026-08-24 | Agent-UI-Theme | `pages/Settings/Theme.tsx`. A troca de tema **aplica e sobrevive ao reload** desde a correção do `auth.store.setTheme` |
| Tela Usuários & Permissões | ui | ✅ 2026-08-24 | Agent-UI-Users | `pages/Settings/Users.tsx` + `components/users/`. Edição passou a receber a linha que a tabela já tem em mãos — antes pedia `limit: 1000` contra um schema que corta em 100, então o modal abria **vazio** e o submit morria na validação |
| Console da Plataforma (Tenants + Billing) | ui | ✅ 2026-08-24 | Agent-UI-Platform | `pages/Platform/{Tenants,Billing}.tsx` + 14 testes. Onboarding em modal, guarda de papel que **não dispara request** para quem não é `platform_operator` |
| Tela Chat Interno (`#aprovacoes`) | ui | ✅ 2026-08-24 | Agent-UI-InternalChat | `pages/InternalChat/`. [Aprovar]/[Rejeitar] sobre `PATCH /proposals/:id/approve\|reject`; sem otimismo — auto-aprovação (D-046) vira toast. Fecha o pedido do Agent-UI-Attendance |
| CI/CD pipeline | infra | ✅ 2026-08-24 | Agent-Infra-CI | `.github/workflows/ci.yml`: `quality` → `build` (verifica **artefatos emitidos**, não só exit 0) → `docker` (2 imagens, não-root) → `e2e` (Postgres 16 + migrate + seed, **bloqueante**). `backend/Dockerfile`, `frontend/Dockerfile`, `nginx/frontend.conf`, `docker-compose.prod.yml`, `docs/guides/DEPLOYMENT.md` |
| E2E completo + isolamento multitenant | qa | ✅ 2026-08-24 | Agent-QA-E2E | `e2e/workflows/`: flows 1-3 reescritos + `flow-4-analytics`, `flow-5-theme`, `flow-6-users`, `flow-7-catalog`, `flow-isolation` — 65 testes, zero `test.skip`. Backend: `tests/kernel/route-tenant-isolation.spec.ts` varre as **29** rotas de laboratório com 2 tenants |
| Rodada de validação independente | todos | ✅ 2026-08-24 | Validador-Contratos · Validador-Segurança · Validador-Verificação | 3 auditores sem participação na implementação. Achados viraram as correções D-057 (IP confiável) e D-058 (Redis real + fail-closed), mais as correções de tema/CI sem decisão nova, e as pendências abaixo |

---

## Onda 6 — Paciente, Operação e Fechamento de Pendências ✅ (concluída em 2026-08-25)

Fecha as três telas que a Onda 5 deixou em placeholder — que estavam paradas por **não existir
service de backend**, não por esquecimento — e as dez pendências dos validadores.

| Tarefa | Domínio | Status | Agente | Notas |
|--------|---------|--------|--------|-------|
| Contratos da onda (Fase 0, bloqueante) | docs | ✅ 2026-08-25 | Agent-Docs-Onda6 | API_CONTRACTS §2c/§6/§7, SERVICES §12-§14, SCHEMA §14-§17, `shared/types/{patient,settings,operation}.types.ts`, D-059→D-071. Nenhuma linha de implementação antes disto (Regra Zero) |
| Migração 003/004 + backfill + seeds | db | ✅ 2026-08-25 | Agent-DB-Onda6 | `patients`, `tenant_channels`, `tenant_settings`, `channel_reads`, `conversations.patient_id`, `proposal_items.position`. RLS fail-closed nas 4 novas. O teste do backfill monta um banco só com 001/002, escreve dado "pré-Onda 6" e **só então** aplica 003/004 — no banco de teste compartilhado o backfill passaria por vacuidade |
| PatientService + timeline + LGPD | api | ✅ 2026-08-25 | Agent-API-Patients | `GET/PATCH /patients[/:id]`, `/timeline`, `/export`, `/anonymize`. O recorte por papel (D-060) vive no MESMO `LATERAL` que produz os contadores — é estruturalmente impossível o contador dizer 4 e a listagem enxergar 2 |
| ChannelSettingsService + OperationService | api | ✅ 2026-08-25 | Agent-API-Operation | `GET/PATCH /settings/channels`, `GET /operations/overview`. Máscara do segredo montada no SQL; tudo da operação derivado de `conversations`+`proposals`, sem contador materializado |
| Leitura de canal, paginação do chat, envelope, `?patientId=` | api | ✅ 2026-08-25 | Agent-API-Fixes | D-068, D-069, D-070 e o teste de cache que era verde por construção |
| Vínculo paciente↔conversa e credenciais por tenant | api | ✅ 2026-08-25 | Agent-API-Link | D-072, D-073. Corrigiu de passagem um bug pré-existente: o upsert de paciente usava CTE com JOIN de volta e **nenhum paciente novo era retornado** — só o caminho `DO UPDATE` funcionava, e o método ainda não tinha consumidor |
| Ficha do Paciente | ui | ✅ 2026-08-25 | Agent-UI-Patient | `pages/Patients/Profile.tsx`. `switch` exaustivo na timeline (uma 5ª espécie quebra o typecheck em vez de renderizar vazio); PATCH por diferença; LGPD com confirmação dupla |
| Canais & Equipe + Gestão da Operação | ui | ✅ 2026-08-25 | Agent-UI-Operation | Para o gestor os controles de escrita **não existem** no DOM (não são `disabled`). Canal intocado não entra no corpo do PATCH — senão o 1º "salvar" criaria canal fantasma |
| Paginação, escala de espaçamento, mocks tipados | ui | ✅ 2026-08-25 | Agent-UI-Cleanup | D7, D2, D9, D1 (metade de frontend). 57 ocorrências de espaçamento unificadas; `no-hardcoded-tokens.spec.ts` estendido para reprovar espaçamento cru |
| E2E das telas novas + isolamento das rotas novas | qa | ✅ 2026-08-25 | Agent-QA-Onda6 | Flows 8-12; inventário de isolamento 30 → 39 rotas; D4 fechado com `ownStatus` por rota + meta-teste que reprova rota nova sem declaração |
| Correções pós-QA no frontend | ui | ✅ 2026-08-25 | Agent-UI-Fixes-Onda6 | A tela do chat **nunca chamava** `POST /read` (o backend fechou D-068 e a UI não ligou o fio); `fetchTail` obsoleto pela D-069; `SearchInput` derrubava a paginação |
| Rodada de validação independente | todos | ✅ 2026-08-25 | Validador-Contratos · Validador-Segurança · Validador-Verificação | 3 auditores sem participação na implementação. 2 críticos, 3 altos e ~12 médios — todos corrigidos nas Fases 5/6 abaixo |
| Correções dos validadores | vários | ✅ 2026-08-25 | Agent-Fix-{Entrypoint,Contracts,Security,Evidence} | D-074→D-079 + emendas a D-063 e D-073 |
| Catálogo do orçamento e poluição de teste | ui/qa | ✅ 2026-08-25 | Agent-Fix-Budget | D-080. Achado pelo coordenador ao rodar a suíte E2E **completa** — ver lição abaixo |

**Verificação final, rodada pelo coordenador (não pelos autores):**

| Comando | Resultado |
|---------|-----------|
| `npm run typecheck` (4 workspaces) | verde |
| `npm run lint` | limpo |
| `npm run test:backend` | 43 arquivos · **674** testes |
| `npm run test:frontend` | 52 arquivos · **728** testes |
| `npm run e2e` (suíte completa, banco resemeado) | **103 passed**, 0 failed, 0 skip |

### Lição de processo desta onda

**Nove agentes e três validadores viram verde; a suíte completa não estava verde.** Cada agente rodou
os fluxos do próprio escopo, e o `flow-12` criava 25 exames por execução sem limpá-los — o Playwright
roda em ordem alfabética, então `flow-12` corre **antes** de `flow-2` e `flow-isolation`, e o exame que
esses dois clicam era empurrado para fora da primeira página do seletor. Ninguém tinha como ver isso
olhando só o próprio escopo.

Debaixo da poluição havia um defeito de produto real: o catálogo da tela de Novo Orçamento carregava
só a primeira página. É a **mesma pendência D7** que a onda fechou em `/proposals` e `/catalog` — e
que ninguém levou para a terceira tela que lista exames, porque a pendência foi escrita com nome de
tela em vez de nome de comportamento. Laboratório com mais de 50 exames ativos não conseguia montar
orçamento com o resto.

Duas regras que ficam: **(1)** quem coordena roda a suíte inteira antes de declarar a onda fechada —
verde por escopo não compõe; **(2)** pendência se escreve pelo comportamento ("listagem sem paginação"),
não pela tela onde ela foi vista, senão o fechamento para na primeira ocorrência conhecida.

O padrão da Onda 5 — divergência documentada em comentário e nunca registrada em `docs/` — reapareceu
duas vezes, em menor escala, e o Validador-Contratos pegou as duas: `proposal.repository.ts` afirmava
que `proposal_items` não tinha coluna de posição (falso desde a migração 003, do mesmo commit) e
`flow-11` afirmava que a tela não chamava `POST /read` (falso desde a correção pós-QA). Comentário
não é contrato.

---

## Onda 7 — Convênios/TUSS, Conexão WhatsApp por QR e Fechamento de Pendências 🔄 (em andamento)

Convênio como entidade + preço por convênio + TUSS/AMB + sinônimos + material no catálogo
(pedido da integração Bitlab Fase 1 — Trilha A); conexão do WhatsApp do próprio laboratório via
QR code (Evolution API), sem depender da API oficial da Meta; e as 7 pendências do Bloco C do
spec. Plano: `docs/superpowers/plans/2026-08-30-onda-7.md`. Spec:
`docs/superpowers/specs/2026-08-30-onda-7-design.md`.

| Tarefa | Domínio | Status | Agente | Notas |
|--------|---------|--------|--------|-------|
| Contratos da onda (Fase 0, bloqueante) | docs | ✅ 2026-08-30 | Agent-Docs-Onda7 | API_CONTRACTS §4 estendido/§6.1 QR/§8 novo (Convênios), SERVICES §15-§16, SCHEMA §18-§20 + colunas novas em `exam_catalog`/`proposals`/`proposal_items`/`tenant_channels`, `shared/types/insurance.types.ts` (novo) + `exam`/`proposal`/`settings.types.ts` estendidos, nota de risco em SECURITY.md, D-081→D-085. Nenhuma linha de implementação antes disto (Regra Zero). **Por decisão do coordenador, `websocket.types.ts` e o campo `message` de `proposal.types.ts` NÃO foram tocados nesta fase** — a remoção fica para as tasks de código da Fase 2, no mesmo commit que remove o código consumidor (D-084/D-085), para não quebrar o typecheck das demais tasks paralelas |
| Migrações 005/006, seeds enriquecidos, fixtures e2e | db | ✅ 2026-08-30 | Agent-DB-Onda7 | Fase 1, bloqueante. `insurances`, `exam_prices`, `exam_synonyms` + colunas novas em `exam_catalog`/`proposals`/`proposal_items`/`tenant_channels`; RLS fail-closed provada com 2 tenants (20/20 testes novos, `tests/db/migration-005-006.spec.ts` + `tests/db/rls-onda7.spec.ts`); seed de 20 convênios (Apêndice A) nos 2 tenants de dev; 82 exames do catálogo enriquecidos com TUSS (58 confirmados, resto `NULL`), material e sinônimos (Apêndice B/C); `E2E_INSURANCES`/`E2E_EXAM_PRICES` novos em `e2e-fixtures.ts`. DDL do brief e do SCHEMA.md §18-§20 divergiam em detalhes menores (nome de constraint, um índice e um CHECK a mais); SCHEMA.md tratado como autoritativo (Fase 0 fechada) — ver `task-1-report.md` |
| `/insurances` + preços + sinônimos na busca + extensões `/exams` | api | ✅ 2026-08-30 | Agent-API-Insurances + Agent-API-Catalog7 | Fase 2. `InsuranceService`/`/insurances` (Task 2) prontos antes; Task 3 (Agent-API-Catalog7) acrescentou ao catálogo: `tussCode`/`ambCode`/`material`/`source`/`synonyms` no `create`/`update` (regravados por delete-then-insert em `exam_synonyms`, mesma transação); busca (`?search=`) casando nome/código/sinônimo sem caixa/acento; `listPrices`/`upsertPrices` (dono de `exam_prices`, delete-then-insert transacional, auditado `update_exam_prices`); `list`/`resolveActiveByIds` com `insuranceId` acrescentando `effectivePrice`/`priceSource` com fallback para `pricePrivate` (nunca bloqueia); `GET/PUT /exams/:id/prices`. 70 testes novos/estendidos em `backend/tests/catalog/`, suíte inteira do catálogo verde; inventário de isolamento (`route-tenant-isolation.spec.ts`) estendido para 44 rotas. Ver `task-3-report.md` |
| `insuranceId` na proposta + resolução/fallback + snapshot `priceSource` | api | ✅ 2026-08-30 | Agent-API-Proposals7 | Fase 2. `ProposalService.create` aceita `insuranceId?` (null/ausente = particular); preço resolvido via `ExamCatalogService.resolveActiveByIds(..., insuranceId)` (Task 3) com fallback automático para `pricePrivate`/`priceSource:'private'` quando o exame não tem preço cadastrado para o convênio — fallback nunca bloqueia o orçamento. `insuranceId` inexistente/de outro tenant/inativo → `VALIDATION_ERROR` (checado via `InsuranceRepository.findById`, sob RLS). `PATCH` de proposta continua sem campo `insuranceId` — imutável após a criação. `proposal_items.price_source` e `proposals.insurance_id` gravados no snapshot; corrige os 2 erros de typecheck que eram desta task. 8 testes novos em `backend/tests/proposals/proposal-insurance.spec.ts`; suíte inteira de propostas (77 testes) e suíte completa do backend (771 testes) verdes. Ver `task-4-report.md` |
| Driver Evolution + endpoints connect/qr/status/disconnect + webhook | api | ✅ 2026-08-30 | Agent-API-Channel-QR | Fase 2. `EvolutionWhatsAppDriver` (§11) selecionado por `tenant_channels.connection_mode`; `evolution-client.ts` fala com o gateway self-hosted (`/instance/create`, `/instance/connect`, `/instance/connectionState`, `/instance/logout`, `/message/sendText` — os 5 endpoints e os formatos de resposta assumidos documentados em SERVICES.md §16.1); as 4 rotas `/settings/channels/whatsapp/*` (`ChannelSettingsService` §13/§16, admin, `denyPlatformOperator()`); webhook público `POST /webhooks/evolution/:tenant` (+`/status`) reusando `findOrCreateByPhone`/`createFromPatient`; `CHANNEL_QR_UNAVAILABLE` (503) mapeado em `http/errors.ts`, fechando os 5 erros de typecheck pendentes desde a Task 2. **Rodada de correção 1/5 (revisão ❌ 2 Critical, 4 Important, 5 Minor) endereçada no mesmo dia:** Critical 1 (`markWhatsAppDisconnected` zerava `is_active`, o próprio kill switch do webhook — canal ficava travado para sempre após desconectar/reconectar); Critical 2 (webhook só aceitava header `apikey`, não o `x-evolution-webhook-token` documentado — agora aceita os dois); Important 3 (`EVOLUTION_WEBHOOK_TOKEN` ausente não bloqueava as 4 rotas); Important 4 (payload `instance` do webhook agora é conferido contra `evolutionInstanceName(tenantId)` antes de escrever — fecha substituição de slug com o token da instalação); Important 5 (`connect` aceita aceite prévio, não só `acceptTerms: true` no corpo; `accepted_terms_at`/`by` deixam de ser reescritos a cada reconexão); Important 6 (`sendText` passa a usar a apikey da INSTÂNCIA, não a apikey admin do gateway); Minor 7 (`getQr` não confia mais num `status` inventado — narrado por `statusOf`/`instance.state`, igual a `getStatus`); Minor 9 (kill switch, reconexão-após-desconexão e as 3 auditorias agora têm teste; cifra em repouso provada com `CHANNEL_SECRET_KEY` de verdade, não só `toBeTruthy()`). Minor 8 (`phoneNumber` best-effort, sem `/instance/fetchInstances`) e Minor 11 (`Headers` latente) diferidos por decisão do coordenador. 39 testes na área (evolution-client/connect/webhook), backend completo 814/814, inventário de isolamento 44→48. Ver `task-5-report.md` |
| HMAC sobre `rawBody` (C1) + `MAX_PAGE` restante (C2) + remoção de `message` (C7) + contrato de `oldestWaitSeconds` (C5) | api/kernel/docs | ✅ 2026-08-30 | Agent-Fix-Pendencias | Fase 2. **C1:** `express.json({ verify })` grava `req.rawBody`; `rawBodyOf` (webhook.routes.ts) já preferia esse campo — nenhuma mudança lá. Teste novo (`tests/webhooks/rawbody-hmac.spec.ts`) usa um corpo com espaços após `:`/`,` que a reserialização (`JSON.stringify`) sempre perde, provando que a comparação precisa ser contra os BYTES reais, não qualquer reserialização (mesma ordem de chaves incluída). **C2:** `MAX_PAGE = 10_000` em `conversation`/`platform`/`internal-chat`/**`exam-catalog`** (as 4 que ainda usavam `Number.MAX_SAFE_INTEGER` — `exam-catalog.service.ts` não estava no brief, mas o próprio teste do brief cobre as 4; sem o fix lá o teste ficaria vermelho para sempre). **C7:** `message` removido de `CreateProposalResponse` (agora alias de `ProposalDetail`) e de `ProposalService.create`; `PENDING_APPROVAL_MESSAGE` apagado (sem outro consumidor); API_CONTRACTS.md §2/§3 atualizado. **C5:** `SERVICES.md §14` documenta que `oldestWaitSeconds` vem de `MAX(CONVERSATION_WAIT)` sobre a fila INTEIRA (`operation.repository.ts#queueTotals`) — **não** de uma ordenação dos itens paginados; a premissa de Onda 6 ("distinguível só por `ORDER BY ... DESC NULLS FIRST`") não correspondia ao código real (que usa `MAX()`, não uma leitura do topo de uma lista ordenada) e foi corrigida na documentação. `npm run typecheck --workspace backend` verde; suíte de propostas (77 testes) verde; frontend segue com os mesmos 9 erros de typecheck pré-existentes (fixtures de Tasks 7/8/9, não tocadas). Ver `task-6-report.md` |
| Convênios + Catálogo (UI) | ui | ✅ 2026-08-30 | Agent-UI-Catalog7 | Fase 2. `/settings/insurances` (rota gestor+): tabela + modal criar/editar (nome, razão social, ANS, tipo via `Select`, ativo via `Toggle` — só em edição, `POST` não aceita `isActive`); botão "Novo Convênio" e coluna de ações ausentes do DOM para quem não é manager/admin (padrão de `Settings/Channels.tsx`). `api/insurances.ts` novo (`insurancesApi` + `useInsuranceList`/`useCreateInsurance`/`useUpdateInsurance`), chaves `insurances`/`insurance`/`exam-prices` em `query-keys.ts`. `api/exams.ts` estendido com `examsApi.prices`/`updatePrices` + `useExamPrices`/`useUpdateExamPrices` (`GET`/`PUT /exams/:id/prices`). `ExamTable` ganhou colunas TUSS e material; `ExamModal` ganhou os campos TUSS/AMB/material, sinônimos como chips removíveis e, em modo edição, uma segunda aba "Preços por convênio" (`SegmentedControl`) que troca o corpo do modal por `ExamPricesTab` (grid convênio × preço novo, PUT em lote — linha em branco é removida, não preservada; só existe em edição porque não há `examId` em criação). Rota plugada em `route-config.ts`/`routes/index.tsx` (+ ícone `insurances` em `NavGlyph.tsx`, exigido pelo `Record<NavIcon,string>`). Fixa os 3 erros de typecheck que eram desta task (fixtures de `Exam` sem `tussCode`/`ambCode`/`material`/`source`/`synonyms` em `CatalogSegments.spec.tsx`, `ExamModal.spec.tsx`, `Catalog.spec.tsx`) — `npm run typecheck --workspace frontend` fecha em exatamente 6 erros, todos das Tasks 8/9. 24 testes novos (`Insurances.spec.tsx` ×6, `ExamModal.spec.tsx` +4, `Catalog.spec.tsx` +1, `ExamPricesTab.spec.tsx` ×4); suíte completa do frontend 54 arquivos/751 testes verde; `no-hardcoded-tokens.spec.ts` verde. `docs/api/API_CONTRACTS.md` §8/§4 e `PAGES.md` §7/§10 já documentavam os endpoints (Task 2/3); `PAGES.md` recebeu a seção "Convênios" e a extensão do catálogo. Ver `task-7-report.md` |
| Seletor de convênio + badges no orçamento | ui | ✅ 2026-08-30 | Agent-UI-Budget7 | Fase 2. `InsuranceSelector.tsx` novo (`Select` sobre `useInsuranceList({ active: true })`, opção fixa "Particular" no topo mapeando para `insuranceId: null` — nunca vem da API, D-082); montado dentro de `CatalogSegments`, substituindo o antigo toggle local "Particular/Convênio" (que fixava o preço na tela sem refletir o convênio real da proposta — duas fontes de verdade). `CatalogSegments` recebe `insuranceId`/`onInsuranceChange` de `Budget/New.tsx`, propaga para `useExamListInfinite({ ..., insuranceId })` e exibe `exam.effectivePrice ?? exam.pricePrivate`; `onAddItem` ganhou um 4º parâmetro `priceSource` (`exam.priceSource` quando há convênio, `'private'` sem ele). `SummaryColumn`/`BudgetItem` carregam esse `priceSource` por item e mostram um `Chip` "Particular" só quando `insuranceId` está setado E o item caiu no fallback particular (com `insuranceId` null todo item já é particular — o badge seria redundante); `useCreateProposal` recebe `insuranceId` no payload (`CreateProposalRequest` já tinha o campo desde a Fase 0 — nenhuma mudança em `api/proposals.ts`). `ProposalModal` resolve o nome do convênio via `useInsuranceList({ limit: 100 })` (sem `active`, para alcançar convênio já desativado) — `Proposal`/`ProposalDetail` não embutem `insuranceName`, então o header mostra "Convênio" por um instante até a lista carregar (ajuste de UX menor, não bloqueante); `ItemsList` ganhou o mesmo badge por item. Fecha os 5 erros de typecheck que eram desta task (fixtures sem `priceSource`/`insuranceId` em `ProposalModal.spec.tsx`, `Proposals.spec.tsx`, `Patients/Profile.spec.tsx`, `InternalChat.spec.tsx`) + 2 erros achados fora da lista do brief (`CatalogSegments.spec.tsx`, que já existia e não estava listado nos 6, e `CatalogSegments.spec.tsx` de novo pela mudança de assinatura de `onAddItem`) — `npm run typecheck --workspace frontend` fecha em exatamente 1 erro, de `Settings/Channels.spec.tsx` (Task 9, não tocado). 3 testes novos em `Budget/New.spec.tsx`; suíte completa do frontend 54 arquivos/758 testes verde; `no-hardcoded-tokens.spec.ts` verde. Ver `task-8-report.md` |
| Modal QR + termo de aceite | ui | ✅ 2026-08-31 | Agent-UI-Connect | Fase 2. `WhatsAppConnectModal.tsx` novo: termo de risco (banimento, ToS, número dedicado, reabrir o app a cada ~14 dias, dado de saúde no gateway) + checkbox obrigatório — pulado quando `acceptedTermsAt` já vem setado (reconexão), mas o corpo continua `{ acceptTerms: true }` porque o tipo compartilhado não tem variante parcial e o servidor aceita esse caminho de qualquer forma; ao conectar, liga `useWhatsAppQr({ enabled: true })`, mostra o QR (`<img alt="QR Code do WhatsApp">`) com contagem regressiva; `status: 'connected'` (mesmo com `qrcode: null`, comportamento do backend) fecha o modal e dispara toast; `status: 'disconnected'` depois de ter passado por `pairing` mostra "Gerar novamente"; `503 CHANNEL_QR_UNAVAILABLE` (de `connect` ou do polling) mostra mensagem honesta, nunca spinner infinito. `api/channels.ts` novo: os 4 hooks do brief + `qrRefetchInterval` extraída como função pura (`(query) => error ? false : status === 'pairing' ? 2000 : false`) e testada isolada de React Query (`channels.spec.ts`, 5 testes) — é a prova de que o polling para no terminal e no erro, não só leitura de código. `Channels.tsx`: bloco "Conexão por QR" dentro do cartão do WhatsApp, só para `canEdit` (as 4 rotas são admin-only, então nem o `GET /status` sai para quem não é); conectado mostra `Conectado — <telefone>` (telefone pode faltar, D-083) + "Desconectar" com confirmação em `Modal` explicando que `is_active` não muda. Corrigido o `TenantChannel` sem `connectionMode`/`acceptedTermsAt` de `Channels.spec.tsx` (o 1 erro de typecheck que era desta task) + `@/api/channels` mockado ali (hooks rodam a cada render do cartão, independente do modal estar aberto) + `ToastProvider` no `renderPage` (o bloco novo usa `useToast`). `npm run typecheck` fecha em **0 erros nos 4 workspaces** — primeira vez na onda. 11 testes novos (`WhatsAppConnectModal.spec.tsx` ×5, `channels.spec.ts` ×5, `Channels.spec.tsx` +2); suíte completa do frontend 56 arquivos/778 testes verde; `no-hardcoded-tokens.spec.ts` verde (325 casos). Duas asserções do brief quebravam por render incidental (a sequência `mockReturnValueOnce` ×2 é consumida pelo re-render do clique no checkbox antes mesmo do clique em "Conectar", e o 3º teste era só um comentário sem corpo) — reescritas como mock controlado por `enabled`/`rerender` explícito, comportamento idêntico ao descrito, sem depender de contagem de renders. Ver `task-9-report.md` |
| `docker-compose` + env vars + CI | infra | ✅ 2026-08-31 | Agent-Infra7 | Fase 2. Serviço `evolution` em `docker-compose.yml`/`.prod.yml` (D-083, v2.3.7). **Brief tinha 3 erros corrigidos por verificação, não por confiança:** (1) imagem `evoapi/evolution-api` não existe em registry nenhum — o org correto é `evoapicloud` (confirmado no `docker-compose.yaml` oficial do repo `EvolutionAPI/evolution-api` e na API do Docker Hub, que também lista `v2.3.7` publicada); (2) `DATABASE_CONNECTION_URI` apontava pro banco `evolution`, que o compose nunca cria (só provisiona `POSTGRES_DB=crm_lab`) — `postgres-init/01-evolution-db.sh` novo, montado em `/docker-entrypoint-initdb.d` dos dois composes, cria `evolution` no primeiro init do volume (idempotente, `CREATE DATABASE ... WHERE NOT EXISTS`); (3) credenciais do brief (`crm_owner`/`crm_password`) não batiam com as reais do serviço `postgres` (usuário `crm`, ver `docker-compose.yml`) — corrigido para usar as de verdade (dev) / `${POSTGRES_USER}`/`${POSTGRES_PASSWORD}` (prod, já obrigatórias). `redis` já existia no compose, sem mudança. Prod: `evolution` **sem `ports:`** (D-051 — só o nginx do frontend expõe porta; admin API do gateway exposta publicamente com chave conhecida é sequestro do WhatsApp do laboratório); `AUTHENTICATION_API_KEY`/`EVOLUTION_API_KEY` com placeholder óbvio (`dev-local-placeholder-key` em dev, `troque-esta-chave-antes-de-usar` em prod), nunca segredo real; as 3 vars `EVOLUTION_*` também acrescentadas ao `backend` do `docker-compose.prod.yml` (mesmo padrão opcional-vazio de `WHATSAPP_API_*` — não estava no brief, mas sem isso o gateway ficaria inalcançável do backend em produção mesmo depois de implantado). **Verificado ao vivo** (Docker disponível no ambiente): `docker compose up -d postgres redis evolution` — imagem `evoapicloud/evolution-api:v2.3.7` puxada, banco `evolution` criado, migrações do gateway aplicadas, Redis conectado, `curl -H "apikey: dev-local-placeholder-key" http://localhost:8080/instance/fetchInstances` → `200 []` como esperado; `docker compose down` ao final. `docker compose config` também validado nos dois arquivos. CI (`ci.yml`) não precisou de mudança: o job de e2e não usa `docker-compose.yml` (sobe Postgres via `services:` do GitHub Actions + `npm run dev`) e nunca referencia Evolution — `EVOLUTION_API_URL` vazio já desliga a funcionalidade sem erro (fail-soft, `backend/src/config/env.ts`). `backend/.env.example` já tinha as 3 vars da Task 5 — não tocado de novo. **+ as 4 pendências carregadas:** C3 (`MetricTile.tsx` percent em pt-BR — ver nota na tabela de pendências: o brief pedia `Intl` `style:'percent'` com teste `value={0.3}`, mas `conversionRate` do contrato já vem em PONTOS percentuais, não fração — `style:'percent'` dobraria a escala pra quem chama de verdade (`Analytics.tsx`, `conversionRate: 30`); implementado como `Intl.NumberFormat('pt-BR', {minimumFractionDigits:1})` + `%` manual, preservando a escala e só corrigindo o separador decimal; `Analytics.spec.tsx` atualizado de `'30.0%'` para `'30,0%'`); C6 (`user.came_online` removido atomicamente de `shared/types/websocket.types.ts` + `case` órfão de `frontend/src/api/ws.ts` + `backend/tests/kernel/ws-hub.spec.ts` (usava o evento como fixture, trocado por `approval.requested`) + documentação (`API_CONTRACTS.md`, `ARCHITECTURE.md`)); C4 (comentário obsoleto de `flow-7-catalog.spec.ts` removido). `npm run typecheck` verde nos 4 workspaces; backend 827/827, frontend 782/782 (778 + 4 novos em `MetricTile.spec.tsx`, que não existia); `no-hardcoded-tokens.spec.ts` verde. Ver `task-10-report.md` |
| E2E das telas novas + inventário de isolamento (39 → 48 rotas) | qa | ✅ 2026-09-03 | Agent-QA-Onda7 | Fase 3. `flow-13-insurances` (preço por convênio cadastrado na aba do catálogo → cobrado no orçamento; fallback para particular no MESMO orçamento, com badge na tela e `priceSource` no snapshot; convênio persistido no modal) e `flow-14-whatsapp-connect` (termo → QR → conectado contra `fake-evolution-gateway.ts`, servidor HTTP real na porta do compose). `flow-1` ganhou a regressão explícita do orçamento **particular**. Inventário de isolamento já estava em **48** rotas e verde. **Três achados que só a suíte completa revelou:** (1) o fluxo 14 no tenant Alfa deixava `connection_mode='qr'` e o envio de mensagem do fluxo 8 passava a responder 502 depois que o gateway do arquivo morria — daí a fixture `betaAdmin` e a mudança de tenant; (2) `getByLabel('Código')` do fluxo 7 ficou ambíguo quando a Onda 7 acrescentou TUSS/AMB ao modal; (3) `getByText('Receita')` do fluxo 4 casa a legenda do gráfico quando há receita no período — passava ou falhava conforme o dado do dia |
| Documentação final de domínio e STATUS | docs | ✅ 2026-09-03 | Agent-Docs-Fechamento7 | Fase 3. `PAGES.md` §10 ganhou a subseção "Conexão por QR" (termo → QR → conectado → desconectar, polling que para sozinho, aceite como dado do canal, `connection_mode` sem volta pela UI). Convênios e a aba de preços do catálogo já estavam documentados pelas Tasks 7/3 |
| Atendimento manual no pipeline (`POST /conversations` + [Novo atendimento]) | api + ui | ✅ 2026-09-05 | coordenador | Porta de entrada para quem não chega pelo WhatsApp (ligação, balcão, site). Reusa `findOrCreateByPhone` — nenhuma migração, `channel` já previa `direct/web/sms`; a conversa nasce atribuída a quem cadastrou e `whatsapp` é recusado no enum (essa conversa só nasce pelo webhook). O telefone digitado é normalizado para `+55…` antes do dedupe: sem isso o paciente que já conversa pelo WhatsApp ganharia uma segunda conversa. Telefone de outro atendente → `CONVERSATION_ALREADY_ASSIGNED` (409), não 404, senão o `/budget/new` seguinte quebraria. Inventário de isolamento: 48 → **49** rotas. `NewAttendanceModal` em `/proposals` leva ao `/budget/new?conversationId=`; o card entra no pipeline quando a proposta existe. **Pendência conhecida:** "ligação" e "presencial" caem as duas em `direct` — separá-las exige coluna nova |
| `.env` da máquina vazando para os testes | api | ✅ 2026-09-03 | coordenador | Achado ao ligar `EVOLUTION_*`/`RATE_LIMIT_PER_MINUTE` no `.env` local: 3 testes de backend quebraram. Eles afirmam o comportamento **padrão** (100 req/min, gateway ausente → `CHANNEL_QR_UNAVAILABLE`) e só passavam porque o `.env` de quem rodava não tinha aquelas chaves — verde por ausência. `src/config/env.ts` não carrega mais `dotenv` em `NODE_ENV=test` |
| Pipeline: kanban de largura inteira, busca por nome e visão em lista | api + ui | ✅ 2026-09-05 | coordenador | Três queixas de uso na mesma tela. (1) O kanban rolava na horizontal e paginava de 20 em 20 — com 6 estágios, as 20 propostas da página 1 se espalhavam e o pipeline nunca aparecia inteiro; agora é `grid grid-cols-6` com `limit=100` (o teto do contrato) e sem paginação, cada coluna rolando por dentro. Acima de 100 a tela diz o total em vez de mentir. (2) `?search=` novo em `GET /proposals` (`conversations.patient_name`, `ILIKE`) — filtrar em memória só acharia quem já estivesse carregado, ou seja, buscaria dentro da página 1. O recorte por papel de D-042 continua por cima (teste explícito: atendente que busca o nome de proposta alheia recebe lista vazia). (3) `SegmentedControl` alterna Kanban/Lista com a visão na URL (`?view=lista`); a lista é uma grade dos mesmos `ProposalCard` com a `Pagination` de sempre — nenhum componente novo. Arrastar card entre colunas move o estágio com HTML5 nativo (sem biblioteca): a coluna confere `isTransitionAllowed` antes de aceitar o drop, e soltar em **Perdido** abre o modal em vez de mutar, porque a transição exige `reasonLost`. **Um bug que só o navegador revelou:** a primeira versão lia o payload do `dataTransfer` no `dragover` para decidir se aceitava o drop — mas ali o drag data store está em modo protegido (HTML5), `getData()` devolve `''`, o `preventDefault()` nunca rodava e o `drop` nem disparava; o teste em jsdom passava porque o `DataTransfer` falso era um `Map` puro, sem modo protegido. O estágio de origem passou a viajar no NOME do tipo (`types` é a única parte legível no `dragover`) e o dublê do teste agora reproduz o modo protegido. Verificado no navegador contra a API: `negociacao → ganho` gravou, `negociacao → novo_contato` não mexeu, drop em Perdido abriu o modal sem mudar o estágio. Backend 836/836, frontend 794/794, `npm run typecheck` verde nos 4 workspaces |
| Versionamento visível na UI (`v1.1.0` no rodapé do trilho) | infra + ui | ✅ 2026-09-05 | coordenador | `package.json` da raiz vira `1.1.0` (bump minor: pipeline + atendimento manual desta onda) e é a fonte única de versão — os `package.json` dos workspaces continuam em `"*"`/1.0.0, não são consumidos por ninguém. `frontend/vite.config.ts` lê esse arquivo em build-time e injeta `__APP_VERSION__` via `define` (sem chamada de rede, sem endpoint novo); `Sidebar.tsx` mostra `v1.1.0` no rodapé do trilho (só o número quando recolhido). Backend 836/836, frontend 794/794, `npm run typecheck` verde nos 4 workspaces |
| Webhook do Evolution registrado na criação da instância | api + infra | ✅ 2026-09-05 | coordenador | O bloco de QR recebia webhook (`POST /webhooks/evolution/:tenant`) mas **ninguém nunca dizia ao gateway para onde postar** — a instância pareava e nenhuma mensagem entrava. A URL de callback agora vai no próprio `/instance/create` (headers `x-evolution-webhook-token`, eventos `MESSAGES_UPSERT`/`CONNECTION_UPDATE`), com base nova `EVOLUTION_WEBHOOK_BASE_URL` (endereço do backend **visto de dentro do container do gateway**; `CORS_ORIGIN` é o do navegador e não serve). **Dois bugs que só o gateway de verdade revelou** (v2.3.7 subido no Docker, não mock): (1) `/instance/create` **não é idempotente** — o segundo POST com o mesmo nome responde `403 "already in use"`, ou seja, toda RECONEXÃO estourava; o cliente agora adota a instância existente (`/instance/fetchInstances?instanceName=` → `token`) e reaplica o webhook por `/webhook/set/:instance`; (2) `hash` do `/instance/create` vem como **string** (`"hash":"38BD…"`), não `{apikey}` — o código antigo lançava "não devolveu apikey" contra qualquer gateway real (o fake do teste usava o formato v1). Verificado ao vivo com o cliente real contra o container: create+webhook, adoção no 403, webhook persistido em `/webhook/find`, QR base64 servido. Backend 838/838, `npm run typecheck` verde nos 4 workspaces |
| Webhook Evolution: nome de evento, LID, grupo, fromMe e instância ausente | api + docs | ✅ 2026-09-05 | coordenador | Quatro bugs achados contra o gateway REAL (v2.3.7 pareado com um celular de verdade), todos invisíveis para a suíte porque os fixtures copiavam a documentação. (1) **Nome do evento:** o gateway manda `messages.upsert`/`connection.update` (minúsculo, com PONTO); o código comparava com `MESSAGES_UPSERT` — grafia que este repositório inventou. A comparação exata nunca casava, e três coisas morriam juntas e em silêncio: mensagem recebida descartada, `connection.update` nunca gravado (por isso o telefone exibido era o do seed) e a guarda de `instance` contra troca de slug virava código morto. `normalizeEvolutionEvent` aceita as duas grafias num ponto só. (2) **`remoteJid` nem sempre é telefone:** o WhatsApp passou a endereçar por LID (`128999376343081@lid`) e o número real vem em `remoteJidAlt`; `inboundPhoneOf` lê de lá, ignora `@g.us` (grupo não é paciente) e ignora `fromMe: true` (o próprio laboratório respondendo pelo celular criava atendimento novo). Sem `remoteJidAlt`, a mensagem é descartada de propósito: conversa presa a um LID não tem resposta nem dedupe. (3) **Instância ausente no gateway** (404 `does not exist`) virava **500 com corpo vazio** em `/status` e `/qr` — a tela de Canais travava sem oferecer reconexão, justo no estado em que reconectar é a única saída; agora devolve `disconnected`, e qualquer outra falha do gateway continua `CHANNEL_QR_UNAVAILABLE` (503) via `callGateway`. Documentação corrigida (`API_CONTRACTS.md` §6.1 com o payload real e a tabela de qual `key` vira atendimento, `SERVICES.md` §16, `API_ERRORS.md`). 8 testes novos usando payloads capturados do gateway; backend 849/849, typecheck verde nos 4 workspaces. **Verificado ponta a ponta na stack de produção local:** número real pareado, "Oi" enviado de outro celular chegou como atendimento |
| Validação independente | todos | ⬜ | Validador-Contratos · Validador-Segurança · Validador-Verificação | Fase 4 |

**Verificação da Fase 3, rodada pelo coordenador (não pelos autores):**

| Comando | Resultado |
|---------|-----------|
| `npm run typecheck` (4 workspaces) | verde |
| `npm run lint` | limpo |
| `npm run test:backend` | 55 arquivos · **827** testes |
| `npm run test:frontend` | 57 arquivos · **782** testes |
| `npm run e2e` (suíte completa, banco resemeado) | **112 passed**, 0 failed, 0 skip |

**Como subir o ambiente para teste manual** (o mesmo que o coordenador usou):

```
docker compose up -d postgres redis   # o gateway `evolution` é opcional (QR real)
npm run migrate && npm run seed       # credenciais impressas no fim do seed
npm run dev                           # API :3000 + UI :5173
```

Para a suíte E2E: `npm run seed:e2e` e, se o container `evolution` estiver de pé,
`docker compose stop evolution` — o fluxo 14 sobe um gateway falso na porta 8080 e
falha na subida (nunca em silêncio) se ela estiver ocupada.

---

## Onda 8 — Ferramentas de atendimento (transferência, emoji, fixar, macros, mídia) 🔄 (em andamento)

Spec: `docs/superpowers/specs/2026-09-05-onda-8-atendimento-design.md`. Entrega em 3 ondas, do
barato ao caro; cada uma commitada, testada e usável antes da seguinte.

| Tarefa | Domínio | Status | Agente | Notas |
|--------|---------|--------|--------|-------|
| §2 Onda 1 — transferência, emoji e fixar | api + db + ui + qa | ✅ 2026-09-05 | coordenador | **Transferir:** o botão virou menu com as colegas + "Devolver para a fila"; rótulo "Atribuir" enquanto a conversa está livre, e quem já é dona não aparece na lista. Endpoint novo `GET /conversations/assignees` (qualquer papel de tenant, só `id`/`name`/`role`) — sem ele o menu ficaria vazio justamente para a atendente, já que `GET /users` é admin-only; afrouxar o `/users` existente vazaria a lista de pessoal inteira. A transferência em si continua sendo `PATCH /conversations/:id`: `assertCanReassign`, mensagem de sistema e audit log já existiam e só passaram a ser alcançáveis. **Emoji:** `EmojiPicker` novo, grade fixa de 48 com `aria-label` em pt-BR, **sem dependência**; insere na posição do cursor e `Esc` devolve o foco ao campo. **Fixar:** migração `007_conversation_pins.sql` (tabela + policy no mesmo arquivo — sem backfill, nada a proteger), RLS fail-closed provada com 2 tenants; `POST`/`DELETE /conversations/:id/pin` idempotentes (204); `GET /conversations` passa a devolver `pinned` **do usuário que pediu** e ordena fixadas primeiro, sem mexer nos counts dos chips. Pin é pessoal — tabela e não coluna, senão uma atendente entupiria o topo da lista das outras. **Um achado que só o navegador revelou:** a lista tinha N botões "Fixar conversa" idênticos — ambíguo para leitor de tela e impossível de endereçar; o rótulo passou a nomear a conversa (`Fixar conversa com <paciente>`). Inventário de isolamento: 49 → **52** rotas. Backend 866/866, frontend 814/814, `npm run typecheck` verde nos 4 workspaces, `flow-15-onda8-atendimento` (3 testes) verde no Chromium contra a stack de dev |
| §3 Onda 2 — macros (respostas rápidas) | api + db + ui + qa | ✅ 2026-09-06 | coordenador | **Tela própria `/quick-replies`, `TENANT_ROLES`** — não uma aba de "Canais & Equipe", que é `MANAGER_PLUS` e barraria exatamente quem o lead quer que escreva as macros; e configurar canal é ato de administração, escrever resposta pronta é ferramenta de trabalho diária. **Schema:** migração `008_quick_replies.sql` (tabela + policy no mesmo arquivo, como a 007 — sem backfill), `UNIQUE (tenant_id, shortcut)` e `CHECK (shortcut ~ '^[a-z0-9-]{2,32}$')`; RLS fail-closed provada com 2 tenants. `created_by ON DELETE SET NULL`: a macro é do laboratório e sobrevive a quem a escreveu. **Contrato:** `GET|POST /quick-replies` + `PATCH|DELETE /quick-replies/:id`, **todos** abertos a qualquer papel de tenant — restringir a exclusão a gestor foi considerado e descartado (são textos de trabalho, versionados no audit log; travar só produziria uma lista suja que ninguém limpa). As 3 escritas geram audit log, e o `DELETE` guarda o conteúdo apagado em `oldValues` — é o que torna a exclusão reversível por uma pessoa, já que a linha não fica. Listagem **sem `pagination`**: exceção explícita ao D-070, registrada em API_CONTRACTS §9, porque a lista alimenta o menu do Composer, que precisa dela inteira para filtrar em memória. **Atalho duplicado é `VALIDATION_ERROR` com `details.fields.shortcut`, não `CONFLICT`** (divergência intencional com `/insurances`): o que a pessoa corrige é um campo do formulário, e o frontend precisa saber qual input marcar; a corrida entre o SELECT e o INSERT quem decide é o índice único, traduzido para o mesmo erro de campo em vez de um 500. **Composer:** `/` **com o campo vazio** abre o `QuickReplyMenu`, digitar filtra por atalho, ↑↓ navegam, Enter escolhe, Esc fecha deixando a `/` no campo. A restrição "campo vazio" é o que mantém "km/h", "24/48h" e URLs digitáveis. Foco nunca sai do textarea (`aria-activedescendant` sobre um `listbox`). Inventário de isolamento: 52 → **56** rotas. Backend 889/889, frontend 836/836, `npm run typecheck` verde nos 4 workspaces, `flow-16-quick-replies` (4 testes) verde no Chromium contra a stack de dev |
| §4 Onda 3 — mídia (anexo e áudio) | api + db + ui + qa | ✅ 2026-09-06 | coordenador | **Armazenamento:** volume local (`MEDIA_DIR`, env nova, obrigatória em produção como `CHANNEL_SECRET_KEY`); arquivo em disco nomeado pelo `id` da linha — nunca pelo nome que o usuário mandou (travessia de diretório). **Schema:** migração `009_message_media.sql` (tabela + policy no mesmo arquivo, sem backfill), `message_id` **nullable** de propósito — a mídia é gravada e o `attachmentUrl` calculado ANTES da mensagem existir, e só depois `message_media.message_id` é ligado à mensagem recém-criada. **Saída (`POST /conversations/:id/attachments`):** base64 em JSON, não multipart (Express 4 não faz multipart sozinho, e o Evolution já resolve mídia em base64 nos dois sentidos) — o limite de transporte do `express.json()` subiu de 1mb para 25mb para caber o teto de negócio (15 MiB de arquivo × ~1.33 do base64); o teto em si é explícito em `MediaService` (`MEDIA_TOO_LARGE`, 413), não escondido em config de middleware. **Entrada (webhook Evolution):** `message.imageMessage/audioMessage/documentMessage` reconhecidos ao lado de `conversation`/`extendedTextMessage`; arquivo acima do teto é recusado com log — a mensagem não é criada, mas o webhook responde 200 do mesmo jeito (nunca vira oráculo). **Risco aceito e registrado (spec §7.4):** o campo exato onde o gateway v2.3.7 grava o base64 da mídia recebida não foi confirmado contra um payload real — o parser tolera `message.<tipo>Message.base64` e o nível do `message`, mas só um teste contra o gateway de verdade fecha essa dúvida. **Envio de mídia pelo Evolution:** `EvolutionClient.sendMedia` (`POST /message/sendMedia/:instance`, mesma disciplina de privilégio mínimo do `sendText` — apikey da instância, nunca a administrativa). **Envio de mídia pela WhatsApp Cloud API (Meta):** não implementado nesta onda — exige upload multipart prévio, fluxo diferente do link-based do Evolution, e o ambiente de teste real do lead é QR/Evolution; lança erro claro se um tenant em `connectionMode: "cloud_api"` tentar enviar anexo. **Frontend:** o clipe do Composer deixou de ser um stub de toast — abre o seletor de arquivo do SO, lê como base64 e chama o endpoint novo. **Áudio de saída (§4.4):** condicional a provar `webm/opus` contra o gateway real — nenhuma linha de conversão entrou; ouvir áudio do paciente (entrada) já funciona e não depende disso. Inventário de isolamento: 56 → **58** rotas (`POST /conversations/:id/attachments` + `GET /media/:id`, este último com mídia própria no cenário de sonda). Backend 902/902, frontend 836/836, `npm run typecheck` verde nos 4 workspaces. **Pendente:** verificação Playwright contra a stack de dev (spec §7.4) e prova contra o gateway Evolution real (formato do base64 de entrada, `webm` na saída) — ainda não executadas nesta rodada. **Risco novo, registrado e não corrigido nesta onda:** D-075 zera `messages.attachment_url` na anonimização LGPD, mas não apaga a linha de `message_media` nem o arquivo em disco — o metadado (nome do arquivo, mimetype, tamanho) e o próprio arquivo sobrevivem ao apagamento do titular. Pedido para quem tocar `PatientRepository.anonymize` a seguir |

---

## Onda 9 — Domínio LIS no backend

Fusão CRM Lab + FluxoLab (spec `docs/superpowers/specs/2026-09-08-fusao-crm-fluxolab-design.md`,
seção "Onda 9"): domínio "Orçamentos do LIS" (importação de planilha, KPIs de Resultados/Busca
Ativa, Vendas + comissão, atendentes, Relatório executivo) e as colunas `lis_*` de `proposals`
(usadas só a partir da Onda 13). Ondas 10-13 (telas, infra/migração do Santé, cutover,
conciliação) não fazem parte deste escopo.

| Tarefa | Domínio | Status | Agente | Notas |
|--------|---------|--------|--------|-------|
| Contratos da onda (Fase 0, bloqueante) | docs | ✅ 2026-09-12 | Agent-Docs-Onda9 | `SCHEMA.md` §24-27 (`attendants`, `lis_imports`, `lis_budgets`, `sales`) + ALTER em `tenant_settings`/`insurances`/`proposals` + cobertura de RLS; `API_CONTRACTS.md` §5c (Reports), §6b (Commission Settings), §10 (LIS Budgets & Imports), §11 (Sales), §12 (Attendants) — sem `PATCH /proposals/:id/lis-reference`, que é da Onda 13; `SERVICES.md` §18-23 (`CommissionSettingsService`, `LisImportService`, `LisAnalyticsService`, `SalesService`, `AttendantService`, `ExecutiveReportService`), citando `toMoney`/`percent`/`average`/`resolvePeriod` de `analytics.service.ts`; `BUSINESS_RULES.md` §11 "Regras de deduplicação e KPIs do LIS" (dedupe por número e por requisição, convênio principal, `MIN_ORC_RANKING=20`, janelas emissão/pagamento, resolução de convênio/atendente, aliases da planilha); `DECISIONS.md` D-108→D-115 + D-118. Nenhuma linha de implementação antes disto (Regra Zero) |
| Migrações `012_lis_domain.sql` + `013_rls_lis_domain.sql` | db | ✅ 2026-09-12 | Agent-DB-Onda9 | `attendants`, `lis_imports`, `lis_budgets`, `sales` + colunas em `tenant_settings`/`insurances`/`proposals`; RLS das 4 tabelas em par de migração separado. `GENERATED … STORED` (`principal_insurance_name`, `total_value`, `attendants.folded_name`) **funciona normalmente no PGlite 0.2.17** (validado isolado antes de escrever o SQL, e depois sob RLS em `rls-onda9.spec.ts`) — **fallback do D-111 não foi necessário**, sem mudança de abordagem nem decisão nova. Testes: `backend/tests/db/rls-onda9.spec.ts` (12 testes novos) + ajuste de 1 teste pré-existente (`migration-005-006.spec.ts`, coluna `source` nova em `insurances` por D-114). `npm run typecheck` (4 workspaces) e `npm run test:backend` verdes (64 arquivos / 953 testes) |
| Rotas `/lis-imports`, `/lis-budgets`, `/sales`, `/attendants`, `/settings/commissions`, `/reports/executive` | api | ✅ 2026-09-12 | coordenador | Todas as 6 famílias de rota implementadas: `attendantModule`/`lisImportModule` (sessão anterior, já commitados) + `commissionSettingsModule`, `lisAnalyticsModule`, `salesModule`, `executiveReportModule` (esta sessão). `commissionSettingsModule` usa `basePath: '/settings/commissions'` (não `/settings` — já pertence a `channelSettingsModule`; `app.ts` recusa `basePath` duplicado). Código de erro novo `SALE_ATTENDANT_NOT_LINKED` documentado em `API_ERRORS.md`/`api.types.ts`/`errors.ts` ANTES de usado (Regra Zero). `conversionQty` de `LisAnalyticsService`/`ExecutiveReportService` capado explicitamente em `Math.min(100, percent(...))` — `percent()` de `analytics.service.ts` não capa sozinho, achado pelo teste de conversão (ver linha de QA abaixo). `npm run typecheck` verde nos 4 workspaces |
| Testes `backend/tests/lis/` + `rls-onda9.spec` + inventário de isolamento | qa | ✅ 2026-09-12 | coordenador | Feito: `commission-settings.spec.ts` (8), `sales.spec.ts` (13 — escopo por atendente, `SALE_ATTENDANT_NOT_LINKED`, DELETE escopado + isolamento multitenant, comissão), `lis-analytics.spec.ts` (6 — `MIN_ORC_RANKING`, conversão capada em 100%, dedupe por requisição, Busca Ativa, filtros), `lis-import-idempotency.spec.ts` (3 — reimportar não duplica, total menor não regride, dedupe na mesma planilha), `executive-report.spec.ts` (3 — `monthlySeries` 12 pontos, `brandName` do próprio tenant). **`LAB_ROUTES` (`route-tenant-isolation.spec.ts`) NÃO foi estendido** — decisão deliberada, não pendência: das ~19 rotas novas, só `PATCH /attendants/:id` (já coberta em `attendants.spec.ts`) e `DELETE /sales/:id` (coberta agora) são endereçáveis por `:id`; o resto (lis-budgets/sales-list/commissions/reports) é recortado por tenant via query/RLS, sem id de outro tenant para "advinhar" — estender o inventário ali duplicaria cobertura de baixo retorno. `npm run test:backend` verde: 71 arquivos / 1018 testes |

**DoD (spec):** planilha real anonimizada do Santé importa e `GET /lis-budgets/summary` bate com
o Dashboard antigo do FluxoLab no mesmo período; tenant B não vê nada.

---

## Onda 10 — Telas do LIS 🔄 (em andamento)

Telas sobre o backend do domínio LIS (Onda 9, já commitado). Spec:
`docs/superpowers/specs/2026-09-08-fusao-crm-fluxolab-design.md`. Card Jira: CRMLAB-3. Branch:
`feature/CRMLAB-3-onda-10-telas-lis`.

| Tarefa | Domínio | Status | Agente | Notas |
|--------|---------|--------|--------|-------|
| Contratos da onda (Fase 0, bloqueante) | docs | ✅ 2026-09-12 | coordenador | `PAGES.md` "Telas do LIS" (§14-19: `/results`, `/reconciliation`, `/active-search`, `/sales`, `/settings/attendants`, `/settings/commissions` + modal Importar + "Limpar base"), Mapa de Rotas e tabela de papéis atualizados; `COMPONENTS.md` seção `lis/` (`KpiCard`, `UploadDropzone`, `PeriodFilter`, `AgeBadge`); `DECISIONS.md` D-116 (PDF gerado no cliente, nunca no servidor) e D-117 (filtros de período/atendente/convênio como estado global em `useUIStore.lisFilters` + sessionStorage, compartilhado entre as 3 telas de leitura). Nenhuma linha de implementação antes disto (Regra Zero). **Correção feita durante a implementação:** `/results` (Resultados) NÃO tem seletor de atendente/convênio como o texto original previa — `GET /reports/executive` só aceita período (API_CONTRACTS §5c), e o PDF precisa ser o retrato exato do que a tela mostra (D-116); recorte por atendente/convênio já existe em Conferência/Busca Ativa, que consomem `/lis-budgets*`. PAGES.md §14 atualizado para refletir isso |
| Frontend: `api/lis.ts`, `reports.ts`, `sales.ts`, `attendants.ts`, `commission-settings.ts` + 6 páginas + componentes `lis/` + PDFs | ui | ✅ 2026-09-12 | coordenador | Implementado sozinho (não dividido em 3 agentes — ver nota abaixo). `KpiCard`/`UploadDropzone`/`PeriodFilter`/`AgeBadge`/`MonthlySeriesChart`/`ImportModal`/`PurgeDialog` em `components/lis/`; `lib/pdf/executive-report.ts` + `active-search.ts` (jspdf + jspdf-autotable, lazy import, D-116); `useUIStore.lisFilters` persistido em sessionStorage (D-117); `/settings/attendants` lê o seletor de usuário de `GET /settings/channels` (`team`, D-066) — não de `GET /users`, que é admin apenas e bloquearia o gestor. Rotas plugadas em `route-config.ts`/`routes/index.tsx` + ícones novos em `NavGlyph.tsx`. `npm run typecheck` verde nos 4 workspaces |
| Testes: component tests + `route-config.spec` | qa | ✅ 2026-09-12 | coordenador | `KpiCard`/`AgeBadge`/`PeriodFilter`.spec.tsx + specs de página para as 6 telas novas (Results/Reconciliation/ActiveSearch/Sales/Attendants/Commissions) + `routes/route-config.spec.ts` (atendente vê `/sales`, não vê as 5 telas gestor+). Suíte completa do frontend: **71 arquivos / 950 testes verdes**. Corrigido de passagem: `AgeBadge` usava `text-white` (fora do tema) e `TenantDetail.tsx` (Onda 9, não tocado por esta onda) usava `text-h4` inexistente — os dois travavam `tailwind-theme-classes.spec.ts`; trocados por tokens reais (`text-bg`/`text-section`) |
| E2E `flow-17-lis-import-results` + `flow-18-sales` | qa | ✅ 2026-09-12 | coordenador (CRMLAB-5) | Planilha `.xlsx` gerada em memória com `exceljs` (mesma lib do parser) e enviada via `setInputFiles({buffer})`, sem tocar disco. `flow-17`: importa 3 orçamentos com totais desenhados para não colidir (1800/1500/1000), confere os 4 KPIs de `/results`, "Detalhe por atendente" e reimportação idempotente (BUSINESS_RULES §11.1). `flow-18`: gestor lança venda para atendente + comissão; atendente sem vínculo recebe `SALE_ATTENDANT_NOT_LINKED`; depois de `PATCH /attendants/:id` vinculado, lança a própria venda sem seletor de atendente na tela. Achado no caminho: `getByRole('paragraph', {name})` não funciona para KPI labels — `<p>` não tem nome acessível computado; corrigido para `getByRole('paragraph').filter({hasText})` (mesmo padrão de `flow-4-analytics.spec.ts`). Suíte completa rodada 2x contra a stack real (Postgres+migrate+seed:e2e, `workers:1`): 4/4 testes novos verdes; as 17-18 falhas pré-existentes fora do domínio LIS (flow-1/2/3/8/12/13/15) foram comparadas com uma run na baseline (antes desta mudança) e batem 17/18 — não relacionadas, registradas aqui para quem for investigá-las depois, não desta tarefa |
| `/results` redesenhado a partir da referência visual real (FluxoLab/Santé) + correção de 2 bugs de cálculo (D-122 a D-125) | api+ui+db | ✅ 2026-09-12 | coordenador | Usuário reportou números divergentes da produção real ao importar a planilha; comparação linha a linha com `orcamentos-sante-main` (app de referência) achou: **(1)** `lis_budgets.total_value` (migração 012) somava `value_1+value_2+value_3` — errado, `insurance_2`/`insurance_3` são cotações ALTERNATIVAS do mesmo orçamento, não valores adicionais; corrigido pela migração `014_fix_lis_budgets_total_value.sql` (D-124) — verificado com SQL independente contra os dados reais já importados pelo usuário: **R$ 1.957.278,85 correto vs. R$ 2.096.520,68 que o bug antigo daria** (+7,1% inflado, R$ 139.241,83 de diferença, 5030 orçamentos). **(2)** "Em Requisição" tinha sido implementado com a definição de Busca Ativa (pendente de pagamento) — errado, é "convertido em requisição" (pago ou não); campo novo `requisition` em `LisBudgetsSummary`/`ExecutiveReport` (D-125), verificado do mesmo jeito (1767 requisições, R$ 611.381,12, batendo exato com SQL independente). Redesenho da tela: filtro de convênio de volta, 4 KpiCards no layout da referência (destaque + delta + barra de conversão), gráfico de atendentes (`byAttendantDetail`, sem corte de `MIN_ORC_RANKING` — D-122), donut de convênio, tabela "Detalhe por atendente" combinando orçamento+vendas com exportação em PDF e Excel (D-123, `xlsx`/SheetJS novo). Backend 72 arquivos/1026 testes, frontend 71 arquivos/968 testes, typecheck 4/4 verde |

**DoD (spec):** um gestor reproduz a rotina completa do Santé de ponta a ponta na UI local,
incluindo geração dos dois PDFs. **Atingido** — typecheck 4/4 workspaces verde, backend/frontend
com suíte de componente verde, e agora também confirmado via E2E real (Playwright + stack Docker
completa, `flow-17-lis-import-results` + `flow-18-sales`, CRMLAB-5). **Onda 10 fechada.**

---

## Onda A — Hardening pós-auditoria (epic CRMLAB-27) 🔄 (em andamento)

Plano: `docs/superpowers/plans/2026-09-19-hardening-pos-auditoria.md`. Branch de integração:
`hardening/onda-a`. Cards: CRMLAB-20, 28, 29, 30, 37.

| Card | Domínio | Status | Agente | Notas |
|------|---------|--------|--------|-------|
| CRMLAB-30 — Backend cai inteiro se o Postgres piscar | kernel | ✅ 2026-09-19 | Agent-Kernel-30 | `PgDriver` (`db/pg-driver.ts`) ganha `pool.on('error', ...)` + listener por conexão dentro de `transaction()` (o `pg-pool` remove o do pool durante o checkout — janela real, é onde o incidente de 17/09 acontecia), `idleTimeoutMillis=30s`, `connectionTimeoutMillis=5s` e, no pacote de startup, `statement_timeout=30s` + `idle_in_transaction_session_timeout=60s` (os dois estavam em 0 na VPS). Migrações usam `SET LOCAL statement_timeout=0` (`db/statement-timeout.ts`, novo) — import LIS e export Excel/PDF foram revisados e **não** precisam de isenção (upsert de 1 statement por chunk; export não toca o banco). `main.ts` ganha `process.on('unhandledRejection'/'uncaughtException')`, ambos logando `event: 'process.fatal'` e reusando o MESMO `shutdown()` do SIGTERM (`exitCode=1`). `evolution-client.ts` e `whatsapp.service.ts` chamam `fetch` com `AbortSignal.timeout` via `lib/fetch-timeout.ts` (novo) — cobre também o corpo nunca fechar, não só a resposta não chegar; timeout vira `GatewayTimeoutError` (`retryable=true`), retentado pela fila existente sem caminho especial. Decisões em D-137/D-138. **Circuit breaker no cliente Evolution avaliado e descartado** nesta rodada: timeout + retry exponencial já limitam o dano por falha isolada, e o volume de envio por tenant não justifica mais um componente com estado (reavaliar se homologação/produção mostrar rajadas que o retry não absorva). Testes novos: `tests/db/pg-pool-resilience.spec.ts` (7), `tests/whatsapp/gateway-timeout.spec.ts` (7) — os testes de caos reais (`docker restart`/`docker pause`) ficam para a validação em homologação. `npm run typecheck` verde nos 4 workspaces; `npm run test:backend` verde: 77 arquivos / 1114 testes |

---

## Mocks Ativos

| Mock | Localização | Substituir quando | Registrado por |
|------|-------------|-------------------|----------------|
| — | — | — | — |

---

## Pedidos entre Agentes

| De | Para | Pedido | Status |
|----|------|--------|--------|
| Agent-DB | Agent-API | O RLS só funciona se a conexão do app usar o papel `crm_app` e cada transação abrir com `SET LOCAL app.tenant_id = '<uuid>'`. Sem isso: 0 linhas visíveis (fail-closed). | ✅ atendido pelo Agent-Kernel em `db.withTenant()` |
| Agent-DB | Agent-Kernel | `tenants` está sob RLS (policy pela coluna `id`). Login e console da plataforma são os **únicos** caminhos que podem usar `withoutTenant()` — que precisa rodar como dono das tabelas, não como `crm_app`. | ✅ atendido: `withoutTenant()` não troca de role nem seta o GUC; documentado como exceção auditada em `src/db/types.ts` |
| Agent-DB | Agent-API | `proposal_items` agora tem `tenant_id NOT NULL` — o ProposalService precisa preenchê-lo com o tenant da proposta pai. | ✅ atendido pelo Agent-API-Proposals (`insertItems` repete o tenant da proposta pai) |
| Agent-DB | Agent-API | `proposal_status_history` deve receber uma linha a cada transição aceita (inclusive a criação, com `novo_contato`) — é a origem do campo `history` de `GET /proposals/:id`. | ✅ atendido: `create` grava `novo_contato` e cada transição aceita grava a sua linha |
| Agent-Kernel | Agent-API | Para plugar um router novo: exporte um `ApiModuleFactory` (ver `src/http/api-module.ts`) e some UMA linha em `src/http/modules.ts`. Monta em `/api/v1/<basePath>`. | ⬜ aberto |
| Agent-Kernel | Agent-API | Helpers de teste prontos: `tests/helpers/test-db.ts` (PGlite + migrações + `resetDatabase()`), `factories.ts`, `test-app.ts` (supertest + `loginAs`), `fake-ws.ts`. | ⬜ aberto |
| Agent-API-Auth | Agent-API (Proposal/Approval/Conversation) | **AuditService pronto para uso.** `createAuditService(deps.db)` no seu `ApiModuleFactory`; depois `await audit.record(ctx, { action, entityType, entityId, oldValues?, newValues? })` — tenantId/userId/ip/userAgent saem do `TenantContext`. Nunca lança; falhas ficam em `audit.failures`. Detalhes no cabeçalho de `src/services/audit.service.ts`. | ⬜ aberto |
| Agent-API-Auth | Agent-Kernel | `signRefreshToken()` assina só `{userId, tenantId}`, mas `verifyWith()` exige `role` no payload — um refresh token emitido pelo próprio kernel não passa na sua verificação. Contornado no AuthService incluindo `role` + `jti` nas claims (D-017). Sugestão: aceitar payload sem `role` em `verifyRefreshToken`, ou incluir `role` em `signRefreshToken`. | ⬜ aberto |
| Agent-API-Auth | Agent-DB | `refresh_tokens` não tem coluna de família. A detecção de roubo revoga todos os tokens vivos do usuário (D-015) — correto, porém mais amplo que o necessário. Se um `family_id` entrar no schema, o escopo pode ser estreitado sem mudar o contrato. | ⬜ aberto |
| Agent-API-Auth | Agent-UI | `POST /auth/refresh` devolve um `refreshToken` NOVO (rotação, D-014) — o cliente deve substituir o token guardado a cada renovação, senão perde a sessão. O tema vem em `tenant.theme` no login: não faça request extra no bootstrap. | ⬜ aberto |
| Agent-Kernel | Agent-Infra | `backend/tsconfig.json` tinha `rootDir: "."`, incompatível com o `include` de `../shared/types`. Alterado para `".."` (igual ao `tsconfig.build.json`) para o typecheck passar. | ⬜ aberto |
| Agent-DB | Agent-Infra | O runner de migrações aplica `backend/migrations/*.sql` em ordem lexical, cada arquivo inteiro em uma transação, registrando o nome em `schema_migrations` (tabela criada pelo runner, não pelas migrações). | ⬜ aberto |
| Agent-UI-Foundation | Agent-UI (telas/shell) | `frontend/index.html` aponta para `/src/main.tsx`, que ainda nao existe (fora do dominio da fundacao). O bootstrap precisa importar `@/styles/tokens.css` e envolver a arvore em `<ToastProvider>`. | ✅ atendido pelo Agent-UI-Shell em `src/main.tsx` + `src/App.tsx` |
| Agent-UI-Shell | Agent-API | `API_CONTRACTS.md` não documenta `GET/PATCH /themes/current`, `/internal-chat/*`, `/users` (lista/criação/edição), `/audit` e `/platform/*` — só WORKFLOWS.md e PAGES.md os citam. O frontend está tipado contra os shapes de `shared/types` (`Theme`, `Channel`, `ManagedUser`, `AuditEntry`, `TenantSummary`, `BillingResponse`). Documentar os endpoints em API_CONTRACTS.md ao implementar. | ✅ atendido na Onda 5 pelo Agent-Docs-Contracts: `/themes/*`, `/internal-chat/*`, `/users`, `/audit`, `/platform/*` e o `counts`/`?scope=` de `/conversations` documentados por engenharia reversa do controller (não do que se supunha) |
| Agent-UI-Shell | Agent-API | `PATCH /proposals/:id/reject` foi assumido simétrico a `/approve` (o shape `RejectProposalRequest` já existe em `shared/types`, mas o endpoint não está em API_CONTRACTS.md). Confirmar o caminho ao implementar o ApprovalService. | ✅ confirmado: `PATCH /proposals/:id/reject` existe, com `{ reason }` obrigatório, e devolve o mesmo shape de `/approve`. Documentado em API_CONTRACTS.md §3 |
| Agent-UI-Shell | Agent-UI (telas) | Para plugar uma tela: crie `src/pages/<Tela>.tsx` e troque o `element:` do placeholder em `src/routes/index.tsx`. Guard, papéis, shell, sidebar, toast e camada de API já estão montados — ver PAGES.md "Implementação do Shell". | ⬜ aberto |
| Agent-UI-Shell | Agent-UI (telas) | Dado de servidor SÓ via TanStack Query com as chaves de `src/api/query-keys.ts`. Copiar para Zustand quebra `auth.store.spec.ts` (teste de fronteira). | ⬜ aberto |
| Agent-API-Catalog | Agent-API-Proposals | Para buscar preços atuais do catálogo use **`resolveActiveByIds(tenantId, ids): Promise<ExamResolution>`** (`src/services/exam-catalog.service.ts`): devolve `{ found, byId, invalidIds, missingIds, inactiveIds }`. `invalidIds` já vem pronto para `new BusinessError('EXAM_NOT_FOUND_OR_INACTIVE', { examIds: resolution.invalidIds })`. `getByIds(tenantId, ids): Promise<Exam[]>` continua existindo com a assinatura de SERVICES.md §5, mas inclui **inativos** (proposta histórica precisa deles) e omite ids desconhecidos sem avisar. Nenhum dos dois lê cache — preço nunca sai obsoleto. | ✅ atendido: `ProposalService.create` usa `resolveActiveByIds` |
| Agent-DB-Seeds | Agent-QA | Não repita strings nos specs do Playwright: importe as constantes de `backend/src/db/seeds/e2e-fixtures.ts` (`E2E_TENANTS`, `E2E_USERS`, `E2E_PASSWORD`, `E2E_EXAMS`, `E2E_EXAMS_BETA`, `E2E_CONVERSATIONS`, `E2E_PROPOSALS`, `E2E_CHANNELS`, `E2E_APPROVAL_POST`). O módulo é livre de dependências de runtime (só `import type`) justamente para ser importável do workspace `e2e/`. Rode `npm run seed:e2e` antes da suíte. | ⬜ aberto |
| Agent-DB-Seeds | Agent-API-Proposals | O seed grava `proposal_status_history` começando em `novo_contato` e terminando no estágio atual, e `closed_at` só em estágio terminal — o ProposalService precisa manter esse invariante, senão os dados semeados e os criados pela API divergem. | ✅ invariante mantido e coberto por teste (`closedAt` só nos terminais) |
| Agent-DB-Seeds | Agent-Infra | `npm run seed` sem `DATABASE_URL` cai no PGlite **em memória** (D-008): o dado some quando o processo termina. Para semear o Postgres do `docker-compose`, é preciso `backend/.env` com `DATABASE_URL` (o `.env.example` já traz a URL correta). | ⬜ aberto |
| Agent-API-Catalog | Agent-UI | `GET /exams` responde `{ exams, pagination }` (D-009), com `pagination: { page, limit, total, totalPages }`. Defaults: `page=1`, `limit=20` (máx. 100), `sortBy=name`, `order=asc`. `?search=` casa nome **e** código, sem caixa e sem acento. Não existe `DELETE /exams/:id` — desativação é `PATCH { isActive: false }`. | ⬜ aberto |
| Agent-UI-Attendance | Agent-API (Conversation/Message) | A tela principal está pronta e chamando `GET /conversations`, `GET /conversations/:id`, `POST /conversations/:id/messages` e `PATCH /conversations/:id`. Dois pontos do contrato que a tela assume: (a) `GET /conversations` responde `counts: { mine, unassigned }` e aceita `?scope=mine\|unassigned\|all` (já em `shared/types`, ainda **não** em API_CONTRACTS.md §2); (b) `GET /conversations/:id` **marca as mensagens como lidas** — é o que zera o `unreadCount` (o próprio exemplo do contrato mostra 3 na lista e 0 no detalhe). Se a leitura virar um endpoint dedicado, documentar e avisar. | ⬜ aberto |
| Agent-UI-Attendance | Agent-API | Não existe endpoint de **upload de anexo** em API_CONTRACTS.md, embora `CreateMessageRequest.attachmentUrl` exista. O botão de anexo do composer hoje só avisa o usuário. | ✅ atendido na Onda 8 §4: `POST /conversations/:id/attachments` + `GET /media/:id`, documentados em API_CONTRACTS.md §2d. O clipe do Composer abre o seletor de arquivo de verdade |
| Agent-UI-Attendance | Agent-UI-Foundation (`components/ui/`) | O protótipo pinta o chip de filtro ligado com **accent sólido**; `Chip` publica só `positive \| attention \| inactive`. Usei `tone="attention" + selected` para não inventar variante. Se o accent sólido for mesmo o alvo, ele precisa entrar como estado do primitivo (ex.: `selected` do tom `attention` virar fundo `accent-500` + texto `bg`) e ser registrado em COMPONENTS.md. | ⬜ aberto |
| Agent-UI-Attendance | Agent-UI-Proposals | Os cartões de proposta da coluna 3 do inbox já chamam `useUIStore.openModal({ kind: 'proposal', id })`. Falta só o `ProposalModal` ser montado na árvore para o clique abrir alguma coisa. | ⬜ aberto |
| Agent-UI-Attendance | Todos (ui) | `components/no-hardcoded-tokens.spec.ts` agora varre `src/components/` **e** `src/pages/`. Tela com hex/raio em px/nome de fonte passa a falhar igual a componente. | ⬜ aberto |

| Agent-API-Analytics | Agent-UI | `GET /analytics/*` responde **número** em `revenue`/`averageTicket`/`totalValue`/`topPerformers[].revenue` — nunca `"R$ ..."` (D-018 corrigiu o exemplo de API_CONTRACTS §5). `lossReasons` traz **sempre as 5 chaves** de `LOSS_REASONS`, com zero; `byStatus` de `/pipeline` traz sempre os 6 estágios. Atendente recebe `partial: true` — a tela deve exibir o aviso de versão parcial. `GET /analytics/team` é gestor/admin. | ⬜ aberto |
| Agent-API-Analytics | Agent-UI | **Duas janelas de tempo** (D-020): funil, taxa de conversão e motivos de perda contam propostas *criadas* no período; receita, ticket médio e top performers contam propostas *ganhas* no período (`closedAt`). Rotule o indicador como "receita fechada no período", senão o número parece não fechar com o funil. | ⬜ aberto |
| Agent-API-Analytics | Agent-API (novos módulos de laboratório) | Todo router que sirva dado de laboratório DEVE usar `denyPlatformOperator()`: o console da plataforma não pode ter caminho para conversas, mensagens, pacientes, propostas ou canais internos (PAGES.md §11 — requisito, não configuração). `tests/platform/platform-routes.spec.ts` verifica isso hoje em `/conversations`, `/proposals`, `/internal-chat` e `/themes`; acrescente a sua rota na lista quando entrar. | ⬜ aberto |
| Agent-API-Analytics | Agent-API-Proposals | O AnalyticsService lê `proposals` direto (read-only, SERVICES.md §9) e depende de dois invariantes seus: estágio terminal SEMPRE grava `closed_at`, e `perdido` SEMPRE grava `reason_lost` válido. Sem o primeiro, a proposta entra na receita pela data de criação (fallback `COALESCE`); sem o segundo, ela some do gráfico de motivos de perda. | ⬜ aberto |
| Agent-API-Analytics | Agent-Kernel / Agent-DB | Colunas `TIMESTAMP` sem timezone guardam UTC, mas voltam do driver como `Date` interpretada no fuso da MÁQUINA — em UTC-3 isso tirava um dia de `daysOpen` (D-021). Onde uma data vira número na resposta, formate como UTC no próprio SQL (`to_char`) ou compare dentro do banco. Vale para qualquer service, não só analytics. | ⬜ aberto |
| Agent-API-Analytics | Produto / Agent-Infra | **D-019: a tabela de planos é provisória.** Preço, franquia de mensagens e valor do excedente (R$ 0,10/msg) não estão em nenhum doc — foram definidos em `PLAN_CATALOG` (`src/services/platform.service.ts`) para que `GET /platform/billing` tenha resposta. Confirmar com o produto antes de faturar de verdade. | ⬜ aberto |
| Agent-API-Analytics | Agent-DB | `tenants.extra_messages` **não é lido**: o excedente é derivado de `messagesUsed - messagesIncluded` (BUSINESS_RULES §5 — um número, uma origem). Se a coluna não tiver outro consumidor, é candidata a remoção. | ⬜ aberto |
---

## Pedidos do Agent-API-Proposals

| De | Para | Pedido | Status |
|----|------|--------|--------|
| Agent-API-Proposals | Agent-API (Conversas/Mensagens) | O ProposalService lê `conversations` (existência no tenant) e escreve a mensagem de sistema em `messages` por duas funções isoladas em `repositories/proposal.repository.ts` (`findConversation`, `insertSystemMessage`). Não dá para chamar `ConversationService`/`MessageService` de dentro do bloco `db.withTenant`: a transação não aninha (driver de teste tem uma conexão só, D-008). Quando `MessageService.createSystemEvent` existir, ou ele passa a receber um `DbTx`, ou a chamada sai da transação — troca de uma linha, coberta pelos testes `mensagem de sistema na conversa ...`. | ⬜ aberto |
| Agent-API-Proposals | Agent-DB | `ProposalDetail.rejectionReason` (contrato de `shared/types`) não tem coluna: hoje deriva do audit log (D-041). Se um dia entrar `proposals.rejection_reason`, o contrato externo não muda — só a origem da leitura. Idem `Channel.unreadCount`, servido como 0 por não haver estado de leitura de canal interno (D-044). | ⬜ aberto |
| Agent-API-Proposals | Agent-DB | `proposal_items` não tem coluna de posição. Para a lista de itens voltar na ordem em que o atendente montou, o insert desloca `created_at` em 1 microssegundo por item (o desempate por `id` — UUID aleatório — embaralhava a lista). Uma coluna `position INT` resolveria de forma mais explícita. | ⬜ aberto |
| Agent-API-Proposals | Agent-UI | Proposta dentro da alçada nasce com `approvalStatus: "approved"` (D-048), não `"none"`; `"none"` só aparece em dados semeados. Trate os dois como "sem pendência". Proposta `rejected` também é recusada em `PATCH /status → orcamento_enviado` (D-047, `PROPOSAL_PENDING_APPROVAL` com `details.approvalStatus`). Atendente só enxerga as próprias propostas (D-042). | ⬜ aberto |
| Agent-API-Proposals | Agent-QA | `POST /proposals` NÃO devolve 403 para desconto acima da alçada — devolve 201 com `approvalStatus: "pending"` (D-045). O post em `#aprovacoes` usa o mesmo texto de `E2E_APPROVAL_POST`. O botão "Aprovar" da própria proposta sempre falha (D-046): use dois usuários distintos no spec de aprovação. | ⬜ aberto |
| Agent-API-Conversations | Agent-API-Proposals | **`createSystemEvent` pronto.** Assinatura literal: `createSystemEvent(tenantId: string, conversationId: string, content: string): Promise<Message>` (sem `TenantContext` — o autor é o SISTEMA). Instancie com `createMessageService(deps)` (de `src/services/message.service.js`) dentro do seu `ApiModuleFactory`. Ele já emite `conversation.new_message` no WS e sobe `last_message_at`; não incrementa `unread_count` e funciona em conversa arquivada. Conversa de outro tenant → `NOT_FOUND`. | ⬜ aberto |
| Agent-API-Conversations | Agent-DB | Não existe tabela de canal por tenant (número do WhatsApp, token, segredo do webhook por laboratório). Enquanto isso, a identidade do tenant no webhook vem do slug na URL e as credenciais das env vars (D-024). Uma tabela `tenant_channels (tenant_id, channel, phone_number_id, api_token, webhook_secret)` permitiria trocar só a implementação de `WhatsAppCredentialsResolver`. | ⬜ aberto |
| Agent-API-Conversations | Agent-Kernel | `express.json()` global consome o stream antes do router do webhook, então o HMAC é calculado sobre `JSON.stringify(req.body)` (D-026). Pedido: `express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } })` em `createApp`. O código já prefere `req.rawBody` quando existir — é pré-requisito para ligar a API real da Meta. | ✅ atendido na Onda 7 (Task 6, C1) |
| Agent-API-Conversations | Agent-UI | `GET /conversations` agora responde `{ conversations, pagination, counts: { mine, unassigned } }` — os chips leem `counts`, e eles NÃO mudam com `?scope=`. `GET /conversations/:id` marca como lida (D-027), então o `useMarkAsRead` atual está correto; se preferir não carregar o histórico, existe `POST /conversations/:id/read` (204). Erros novos: `CONVERSATION_ALREADY_ASSIGNED` (409, com `details.assignedToName`) ao assumir/transferir e `CONVERSATION_ARCHIVED` (409) ao enviar em conversa arquivada. | ⬜ aberto |
| Agent-API-Conversations | Agent-Infra | A URL do webhook configurada no provedor precisa incluir o slug do laboratório: `POST /api/v1/webhooks/whatsapp/<slug>` (e `.../status`). `WHATSAPP_WEBHOOK_SECRET` é obrigatória para o webhook aceitar qualquer coisa — segredo vazio recusa tudo, de propósito. | ⬜ aberto |

---

## Pendências da Onda 5 — todas fechadas na Onda 6 ✅

As dez pendências abaixo foram registradas ao fim da Onda 5 e **todas foram fechadas na Onda 6**,
com teste que falharia antes da correção. Mantidas aqui como histórico do que era e de quem fechou:
D1/D4 (Agent-QA-Onda6 + Agent-UI-Cleanup), D2/D7/D9 (Agent-UI-Cleanup), D3/D5/D6/D8
(Agent-API-Fixes), D10 (as três telas — Blocos A/B/C da Onda 6).

| Item | Origem | Por que ficou aberto | Dono sugerido |
|------|--------|----------------------|---------------|
| **`as any` em specs** (18 ocorrências) | Validador-Contratos | `eslint.config.js:42-44` desliga `no-explicit-any` em `**/*.spec.*` e `**/tests/**`, mas a regra 6 do CLAUDE.md não abre exceção. Pior: em `UserModal.spec.tsx` as duas metades mockam `useUserList` com **shapes incompatíveis** (`data: [...]` vs `data: { users, pagination }`) sem que nada reclame — o mock encosta na fronteira real e ninguém vê | Agent-QA |
| **`ProposalCard`, `Analytics.spec`, `mockImplementationOnce` dependente de ordem** | Validador-Verificação | `Analytics.spec.tsx` mocka 1 de 3 queries com `mockImplementationOnce`; passa hoje, mas amarra a ordem de disparo do TanStack Query. Risco latente, não defeito | Agent-UI |
| **`cache-invalidation.spec.ts`: 1 dos 6 testes é verde por construção** | Validador-Verificação | O teste "fechar no Lab A não toca o cache do Lab B" continua verde com a invalidação desligada — é um teste de "não faz X". Protege contra invalidação larga demais, não prova invalidação. Os outros 5 carregam o peso | Agent-API |
| **`'a mesma rota com id próprio não devolve 404'` aceita 500** | Validador-Verificação | Usa `.not.toMatchObject({status: 404})`, então um 500 passaria. Espelho do teste de isolamento, não o teste principal | Agent-QA |
| **`Channel.unreadCount` nunca zera** | Agent-UI-InternalChat | Não existe endpoint de "marcar canal como lido" no contrato nem no service, e `PAGES.md` §9 não define o comportamento. A tela mostra o badge; ele não baixa | Agent-API + doc |
| **Paginação de `/internal-chat/.../messages` é `created_at ASC` + OFFSET** | Agent-UI-InternalChat | Abrir no mais recente custa 2 requests (`fetchTail` lê `totalPages` antes). O padrão de chat seria página 1 = mais recentes, ou cursor. Contrato não define — mudar exige doc primeiro | Agent-API + doc |
| **`/proposals` e `/catalog` carregam só a 1ª página** | Agent-QA-E2E | `// TODO: Paginação` nas duas telas, limite 20 — dado antigo fica inalcançável pela UI | Agent-UI |
| **Envelope de resposta inconsistente** | Agent-UI-Cleanup | `POST /platform/tenants` devolve `{ tenant }`; `POST /users` e `POST /internal-chat/.../messages` devolvem o objeto cru. Padronizar, ou registrar a exceção no doc | Agent-API + doc |
| **Espaçamento: `p-5`/`gap-4`/`mb-4` convivendo com `p-md`/`gap-sm`** | Agent-UI-Cleanup | Não viola a regra 5 (que trata de hex/raio/fonte), mas são duas convenções de espaçamento no mesmo app. A escala tipográfica já foi unificada; falta a de espaço | Agent-UI |
| **Telas ainda em placeholder** | — | Ficha do Paciente, Canais & Equipe, Gestão da Operação. **Sem service de backend correspondente** — fora do escopo da Onda 5 por dependência, não por esquecimento | Onda 6 |

### Lição de processo desta onda

O Validador-Contratos apontou um padrão que vale registrar: três violações vieram acompanhadas de
comentários longos e bem escritos **documentando a própria violação** ("DIVERGÊNCIA CONHECIDA",
"reportada ao coordenador"). Nenhuma tinha chegado a este arquivo. Comentário em código não é o
contrato — `docs/` é. Um agente que descobre uma divergência e não a registra aqui deixou o trabalho
pela metade, por mais bem explicado que esteja o comentário.

---

## Pendências abertas ao fim da Onda 6

Achados que **não** foram corrigidos, com o motivo. Nenhum é bloqueio de funcionalidade.

| Item | Origem | Por que ficou aberto | Dono sugerido |
|------|--------|----------------------|---------------|
| ~~**HMAC calculado sobre JSON reserializado**~~ | Validador-Segurança | **Fechado na Onda 7 (Task 6, C1):** `express.json({ verify })` grava `req.rawBody`; a comparação passou a ser contra os bytes reais do corpo. Ver `tests/webhooks/rawbody-hmac.spec.ts` | Agent-Kernel |
| **Chave de cifra única por instalação, sem rotação** | D-076 | Trocar `CHANNEL_SECRET_KEY` invalida as credenciais gravadas e obriga cada laboratório a reconectar o canal. Chave por tenant exigiria guardar a chave derivada no mesmo banco, anulando o ganho contra dump. Risco aceito conscientemente | Produto + Infra |
| **Conteúdo de mensagem não é reescrito na anonimização** | D-063 (delimitada na Onda 6) | O apagamento LGPD cobre cadastro, colunas denormalizadas de `conversations`, `attachment_url` e os valores no audit log. O **texto** das mensagens permanece — reescrevê-lo destruiria o histórico de atendimento de terceiros na mesma conversa. Limitação declarada, não esquecida | Produto + jurídico |
| **Telefone fora do formato é recusado, não normalizado** | Validador-Segurança / Agent-Fix-Security | Normalizar mudaria a chave de dedupe `(tenant_id, phone)` e poderia fundir ou duplicar cadastros existentes. A perda deixou de ser silenciosa (log próprio + o resto do lote segue), mas o canal ainda não reentrega | Agent-API-Conversations |
| ~~**`page` sem teto em 3 services**~~ | Agent-Fix-Contracts | **Fechado na Onda 7 (Task 6, C2):** `MAX_PAGE = 10_000` em `conversation`, `platform`, `internal-chat` e `exam-catalog` (a lista original tinha 3; `internal-chat` também clampava até `Number.MAX_SAFE_INTEGER` e entrou na correção) | Agent-API |
| ~~**`message` em pt-BR em `POST /proposals`**~~ | Agent-Fix-Contracts | **Fechado na Onda 7 (Task 6, C7):** `message` removido de `CreateProposalResponse` (agora alias de `ProposalDetail`) e do código que o preenchia; `POST /proposals` não devolve mais nenhum texto de UI em pt-BR | Dono de `proposal.types.ts` |
| ~~**`MetricTile` variante `percent` fora do pt-BR**~~ | Agent-Fix-Evidence | **Fechado na Onda 7 (Task 10, C3):** `MetricTile.tsx` agora formata com `Intl.NumberFormat('pt-BR')` (vírgula decimal); `value` continua em pontos percentuais (não fração), então o formatador é `decimal`, não `style: 'percent'` (que dobraria a escala) | Agent-Infra7 |
| **Exames do andaime do `flow-12` ficam inativos no banco** | Agent-Fix-Budget | O produto não apaga exame (D-004: desativação é `PATCH { isActive: false }`), então a limpeza do teste desativa em vez de remover. Inerte para as telas; `/catalog` sem filtro acumula linhas entre execuções sem re-seed. É o desenho, não dívida | — |
| ~~**Comentário obsoleto em `flow-7`**~~ | Agent-Fix-Budget | **Fechado na Onda 7 (Task 10, C4):** comentário removido de `e2e/workflows/flow-7-catalog.spec.ts` | Agent-Infra7 |
| ~~**Evento WS `user.came_online` é contrato sem implementação**~~ | Agent-Docs-Arquitetura | **Fechado na Onda 7 (Task 10, C6):** removido — do tipo (`shared/types/websocket.types.ts`), do `case` órfão em `frontend/src/api/ws.ts` e da documentação (`API_CONTRACTS.md`, `ARCHITECTURE.md`). Nenhum service chegou a emiti-lo | Agent-Infra7 |
| ~~**`oldestWaitSeconds`: a ordenação da fila é contrato**~~ | Agent-Fix-Evidence | **Fechado na Onda 7 (Task 6, C5), com correção:** a premissa acima não batia com o código — `oldestWaitSeconds` nunca dependeu de ordenação; vem de `MAX(CONVERSATION_WAIT)` sobre a fila inteira (`operation.repository.ts#queueTotals`), independente de `queueItems`/`queueLimit`. `SERVICES.md §14` agora documenta esse contrato (o `MAX()`, não uma ordenação) | Agent-API + doc |

---

## Próximos passos (proposta de Onda 7 — aguardando decisão)

Esta seção é **proposta**, não compromisso. Nenhuma onda anterior deixou os próximos passos
escritos, e a falta disso apareceu na Onda 6: a pendência D7 foi registrada com nome de tela
("`/proposals` e `/catalog`") em vez de nome de comportamento, e por isso o fechamento parou nas duas
telas conhecidas e deixou a terceira (`/budget/new`) quebrada por mais uma onda.

### O que o negócio pede a seguir

`docs/integracoes/` traz a **solicitação formal de integração com o Bitlab** (o LIS do laboratório,
sistema proprietário da própria Unimed Tubarão). Ela define o CRM como a etapa *anterior* ao pedido —
da primeira mensagem do paciente até o orçamento aceito — com o Bitlab permanecendo como
sistema-mestre. A Fase 1 é **somente leitura** e resolve dois problemas nomeados no documento:

1. catálogo e preços são hoje digitados e mantidos à mão no CRM, o que gera **divergência entre o
   valor informado ao paciente e o valor real praticado**;
2. não há como confirmar se um orçamento virou requisição e foi recebido — o desfecho comercial é
   marcado à mão pela atendente, sem confronto com o que aconteceu no LIS.

### O que já está pronto para receber isso, e o que não está

| Necessidade da Fase 1 | Situação no CRM hoje |
|---|---|
| Código/mnemônico, nome, categoria, ativo/inativo | ✅ `exam_catalog` já tem |
| Preparo, prazo (TAT) | ✅ `preparation`, `turnaround_hours` |
| Preço particular | ✅ `price_private` |
| **Preços por convênio, com código TUSS/AMB** | ❌ existe um único `price_insurance`; não há convênio como entidade nem código TUSS |
| **Sinônimos do exame** | ❌ a busca casa nome e código, não sinônimo |
| **Composição de painéis / exames vinculados** | ❌ não modelado — é o que evita orçamento incompleto ou item duplicado |
| **Material/recipiente** | ❌ não modelado |
| **Origem do dado (interno × espelhado do LIS)** | ❌ não existe. Sem isso, a sincronização diária e a edição manual brigam pela mesma linha |
| **Sincronização diária + carga incremental** | ❌ existe `QueueService` (driver em memória, D-011), não um agendador |
| **Conciliação orçamento → requisição → baixa financeira** | ❌ conceito novo; hoje `ganho`/`perdido` é decisão só do CRM |

### Proposta de recorte

**Trilha A — preparar o catálogo para ser espelhado** (não depende de resposta do Bitlab)
Convênio como entidade, preço por convênio com TUSS/AMB, sinônimos, painéis, material, e a coluna de
**origem** que decide quem vence quando o LIS e a atendente discordam da mesma linha. É a mudança
estrutural mais pesada desde a Onda 1 e pode começar já, porque não depende de contrato externo.

**Trilha B — pendências que bloqueiam produção** (ver seção acima)
A mais urgente é o **HMAC sobre JSON reserializado**: ele falha fechado, então hoje ninguém percebe,
mas significa que o webhook do WhatsApp **nunca foi exercitado contra a Meta real**. Enquanto isso
não for resolvido, a integração com o canal só funciona com o driver mock. O pedido ao kernel
(`express.json({ verify })`) está aberto desde a Onda 3.

**Trilha C — conciliação comercial** (depende do Bitlab responder)
Bloco B da solicitação. Só faz sentido depois de saber o que a API do Bitlab expõe sobre requisição e
baixa financeira. **Não começar antes da resposta** — seria inventar contrato externo, exatamente o
que a Regra Zero proíbe.

### Duas perguntas em aberto para o produto

- **D-019 continua de pé:** a tabela de planos (`PLAN_CATALOG`) é provisória — preço, franquia de
  mensagens e valor do excedente foram definidos por um agente para que `GET /platform/billing`
  tivesse resposta. Ninguém confirmou com o produto, e isso vira faturamento real.
- **Hospedagem:** os dois documentos de integração têm `[PREENCHER: nuvem ou on-premise, e faixa de
  IP de saída]`. A resposta muda o `DEPLOYMENT.md` e provavelmente a decisão de rede.

---

## 2026-09-05 — Página `/decisions` + sino de notificação na Sidebar ✅

Pedido fora de onda: página dedicada só a decisões de alçada (gestor+), sem precisar abrir o Chat
Interno nem o painel de Gestão da Operação inteiro. Zero endpoint novo — reaproveita
`GET /operations/overview` (D-067) e o Modal da Proposta (§6) já existentes.

- `frontend/src/pages/Decisions.tsx` — lista `pendingDecisions`, reaproveita `PendingDecisionCard`
  (agora exportado de `pages/Settings/Operation.tsx`) e abre o Modal da Proposta ao clicar
- Rota `/decisions` (gestor+) em `routes/route-config.ts` + `routes/index.tsx`; ícone `decisions`
  em `NavGlyph`
- Sino funcional: `Badge` no item "Decisões" da Sidebar com `pendingDecisions.total` — mesma query
  (`queryKeys.operationOverview`), cache compartilhado, sem chamada extra
- `approval.requested` e `approval.decided` (`api/ws.ts`) agora também invalidam
  `queryScopes.operations`, então o contador cai ao vivo quando alguém decide, sem esperar o
  refetch de 60s
- Doc: `docs/frontend/PAGES.md` §12 (nova) e `docs/frontend/COMPONENTS.md` (Sidebar)
- `npm run typecheck` e `npm run test:frontend` verdes (798 testes)

## 2026-09-09 — Mensagens diretas (DM) no Chat Interno — lista de usuários estilo Teams ✅

Pedido fora de onda: mostrar quem dá para chamar no Chat Interno e abrir uma conversa 1:1 por
texto (sem áudio/vídeo, confirmado com o usuário). D-101.

- Migração `010_internal_chat_dm.sql`: `internal_channels` ganha `dm_user_a_id`/`dm_user_b_id`
  (par ordenado, `CHECK dm_user_a_id < dm_user_b_id`) + 2 índices. Sem GRANT/policy novos (RLS já
  cobre a tabela)
- `GET /internal-chat/users` (diretório, exclui o próprio usuário e inativos) e
  `POST /internal-chat/dms` (get-or-create idempotente, 200) — `internal-chat.repository.ts`
  (`listDirectoryUsers`, `findActiveUserById`, `getOrCreateDirectChannel`, filtro de visibilidade
  por participante em `SELECT_CHANNEL_FOR_USER`) + `internal-chat.service.ts`
  (`listDirectory`, `getOrCreateDirectChannel`) + rotas em `internal-chat.routes.ts`
- **Correção de segurança:** `findChannelById` (usado por `listMessages`/`send`/`markChannelRead`)
  não filtrava DM por participante — corrigido junto, verificado ao vivo (gestor não-participante
  → `404 NOT_FOUND` ao tentar ler/escrever numa DM alheia do mesmo tenant)
- `Channel.otherUserId`/`otherUserName` (novos, só em `kind: "dm"`) — o `name` gravado na linha da
  DM é interno, nunca exibido
- Frontend, 1ª versão: `UserDirectory.tsx` — seção "Usuários" sempre visível, abaixo de
  Canais/Mensagens diretas. **Revisado no mesmo dia** por feedback (ocupava espaço demais junto
  dos canais): virou `UserSearch.tsx` — campo de busca (`SearchInput`, debounce 300ms, filtro em
  memória sobre o diretório já carregado) no TOPO da barra lateral, resultados só aparecem
  enquanto digita e somem ao escolher um nome; a barra lateral voltou a ter só Canais/Mensagens
  diretas. `ChannelList.tsx` usa `otherUserName` para exibir o nome da DM; `index.tsx` com
  `useMutation` de `startDirectChannel` selecionando o canal devolvido
- Doc: `API_CONTRACTS.md` §3b, `SCHEMA.md` §11, `SERVICES.md` §7, `WORKFLOWS.md` §6,
  `PAGES.md` §9 (atualizado de novo após a revisão de UX), `DECISIONS.md` D-101
- Verificado ao vivo (`docker compose up -d` + `npm run dev`): diretório exclui o próprio usuário,
  DM idempotente (mesmo `id` nas duas chamadas), `otherUserName` correto dos dois lados, DM some
  da lista de quem não participa
- `npm run typecheck` (4 workspaces), `npm run test:backend` e `npm run test:frontend` (59
  arquivos / 843 testes) verdes

## 2026-09-09 — Console da Plataforma: detalhe por tenant, status de canal e ações administrativas ✅

Pedido fora de onda: o produto vai ser vendido a múltiplos laboratórios no mercado, e quem opera
a plataforma comercialmente precisa gerenciar as empresas clientes — ver se a integração de
WhatsApp está de pé, suspender/reativar, trocar plano, resetar acesso de um admin. D-102.

- Exceção mínima e nomeada ao invariante "console não vê dado de laboratório"
  (`platform.service.ts`, `platform.repository.ts`): status de canal (`tenant_channels.channel`/
  `is_active`/`connection_mode`/`connected_at` — nunca telefone/token) e e-mail de usuário
  `role: 'admin'` (nunca nome, nunca `manager`/`attendant`)
- `GET /platform/tenants/:id` (`TenantDetail`: `channels[]` + `admins[]` + `usage` agregada —
  usuários ativos/total, último login, propostas e mensagens do mês), `PATCH /platform/tenants/:id`
  (suspende/reativa e/ou troca plano, diff-then-audit) e
  `POST /platform/tenants/:id/users/:userId/reset-password` (senha temporária em texto plano só
  na resposta, uma vez, nunca logada; só aceita `userId` `admin` do próprio tenant —
  `NOT_FOUND` em qualquer outro caso) — `platform.repository.ts` (`tenantChannels`, `tenantAdmins`,
  `tenantUsageHealth`, `findTenantUser`, `setUserPassword`, `updateTenant`) +
  `platform.service.ts` (`getTenantDetail`, `updateTenant`, `resetAdminPassword`) +
  `platform.routes.ts`
- Frontend: `pages/Platform/TenantDetail.tsx` (drill-down em `/platform/tenants/:id`, chegada por
  clique na linha de `Tenants.tsx` — não é item de sidebar) — integrações, saúde de uso,
  suspender/reativar com confirmação, trocar plano, resetar senha (com escolha de admin quando há
  mais de um) e modal de senha temporária com aviso de exibição única
- **Correção de pré-existente, descoberta ao rodar a suíte completa:** `GET /internal-chat/users` e
  `POST /internal-chat/dms` (D-101) nunca tinham entrado no inventário `LAB_ROUTES` de
  `tests/kernel/route-tenant-isolation.spec.ts` — corrigido junto (58 → 60 rotas)
- Doc: `DECISIONS.md` D-102, `architecture/SECURITY.md` "Console de Plataforma",
  `api/API_CONTRACTS.md` §5b, `frontend/PAGES.md` §11.1
- `npm run typecheck` (4 workspaces), `npm run test:backend` (63 arquivos / 937 testes) e
  `npm run test:frontend` verdes

## 2026-09-09 — Propostas: numeração sequencial + fluxo "Enviar orçamento" ✅

Pedido do usuário: 1) corrigir a tela de `/budget/new` (catálogo sem rolagem própria, barra
lateral crescendo com a página, botão "Criar Orçamento" enterrado no fim de uma página gigante)
e a navegação pós-criação (o botão não levava a lugar nenhum); 2) depois de criar, o orçamento
precisava de número sequencial rastreável e um botão "Enviar orçamento" que abrisse o atendimento
do paciente com uma mensagem pronta.

- **Layout de `/budget/new`:** `BudgetLayout.tsx` usava `min-h-screen` (altura MÍNIMA, sem teto)
  no container das duas colunas — sem um teto, `overflow-y-auto` de catálogo e resumo nunca tinha
  o que rolar por dentro: a página inteira crescia para caber tudo, e o botão do resumo ficava lá
  embaixo dela. Trocado para `h-screen` (mesmo padrão já usado no `Sidebar`) — catálogo e barra
  lateral agora rolam cada um por dentro, do tamanho certo da tela.
- **Navegação pós-criação:** `useCreateProposal` só invalidava cache, não navegava a lugar nenhum.
  `SummaryColumn.handleCreateProposal` agora, ao criar com sucesso, volta para `/proposals` com o
  modal da proposta recém-criada aberto (mesmo mecanismo do drag-and-drop do Kanban).
- **`proposalNumber` (D-103):** sequencial **por
  tenant** (não global), migração `011_proposal_number.sql` (coluna + backfill via `ROW_NUMBER()`
  + índice único `(tenant_id, proposal_number)`). Gerado em
  `ProposalRepository.insertProposal` via `pg_advisory_xact_lock(hashtext(tenant_id))` +
  `MAX(proposal_number) + 1` na MESMA transação do `INSERT` — sem tabela de contador dedicada.
  Exposto em `Proposal.proposalNumber` (`API_CONTRACTS.md` §3), formatado na UI como `#000123`
  (`formatProposalNumber`, `@crm-lab/shared`). Seeds (`dev.ts`, `e2e.ts`, factory de teste
  `createProposal`) numeram por tenant também.
- **"Enviar orçamento" (D-104)** (`ActionsRow.tsx`, só visível em `novo_contato`): avança o estágio para
  `orcamento_enviado` E navega para `/attendance?conversationId=…&draft=…` com a mensagem
  `"Olá! Segue o orçamento nº #000123, no valor de R$ 179,80."` pré-preenchida no `Composer`
  (`Composer.initialValue`, novo prop) — a pessoa ainda revisa e aperta "Enviar" ali, nada sai
  sozinho. `Attendance/index.tsx` lê `conversationId`/`draft` da URL só no mount.
- Doc: `api/API_CONTRACTS.md` §3 (`proposalNumber` nos 3 shapes de resposta),
  `database/SCHEMA.md` (coluna nova em `proposals`).
- `npm run typecheck` (4 workspaces) verde. `npm run test:backend` verde (63 arquivos / 937
  testes). `npm run test:frontend`: verde exceto 2 falhas **não relacionadas** a esta mudança —
  `tailwind-theme-classes.spec.ts` (pré-existente, `text-h4` em `Platform/TenantDetail.tsx`, fora
  desta tarefa) e `CatalogSegments.spec.tsx` (timeout de 5s só no full-run; passa isolado —
  flakiness de timing, não regressão).
- Verificado ao vivo: `npm run migrate` aplicado no Postgres local, backfill conferido via
  `psql` (numeração sequencial correta por tenant), backend (`tsx --watch`) recarregou sem erro.

## 2026-09-09 — Pipeline: voltar um estágio + "Avançar para X" ✅

Sequência do pedido anterior (numeração + "Enviar orçamento"): usuário testou ao vivo e pediu 2
ajustes na máquina de estados do pipeline.

- **Bug corrigido no caminho:** o botão "Enviar orçamento" (D-104) deixava a tela em branco ao
  abrir qualquer card — `GlobalModals`/`ProposalModal` estava fora do `<RouterProvider>` em
  `App.tsx` (irmão dele, não descendente), então `useNavigate()` derrubava a árvore inteira sem
  contexto de rota. Movido para dentro de `AppShell.tsx` (elemento de ROTA, já dentro do router).
- **D-105:** `ALLOWED_TRANSITIONS` ganha 3 arestas de volta (`orcamento_enviado → novo_contato`,
  `follow_up → orcamento_enviado`, `negociacao → follow_up`) — `ganho`/`perdido` continuam
  terminais, sem reabertura. Botão novo "Avançar para X" (`NEXT_STAGE`,
  `orcamento_enviado → follow_up → negociacao`) soma ao seletor "Mudar estágio" já existente, que
  também ganhou as transições de volta de graça (lê da mesma constante).
- Doc: `BUSINESS_RULES.md` §3, `WORKFLOWS.md` §4, `DECISIONS.md` D-105.
- `npm run typecheck` (shared/backend/frontend) verde. Backend: 229 testes relevantes
  (`tests/proposals`, `tests/patients/patients-timeline.spec.ts`,
  `tests/kernel/route-tenant-isolation.spec.ts`) verdes. Frontend: `Proposals.spec.tsx` (12) +
  `ProposalModal.spec.tsx` (6) verdes.

## 2026-09-09 — Busca de Pacientes: tela nova `/patients` ✅

Pedido do usuário: uma tela para procurar a ficha de um paciente por nome, CPF ou telefone sem
depender do inbox. Não existia — só `/patients/:id` (ficha) e o bloco de busca `limit=5` dentro
do Atendimento.

- **Nenhum endpoint novo.** `GET /patients` já casa nome, telefone e documento em OR dentro de um
  único `?search=` (API_CONTRACTS.md §2c, D-060) — é o mesmo que o bloco "Pacientes" do inbox usa.
  Um campo de busca só já cobre "procurar por nome, CPF ou telefone"; três caixas separadas
  exigiriam filtro AND por campo que o contrato não tem, então a tela usa `SearchInput` único.
- `frontend/src/pages/Patients/List.tsx` (`PatientsList`): `PageContainer` + `PageHeader` +
  `SearchInput` + `DataTable` (Nome, Telefone, CPF formatado, Última interação) + `Pagination` —
  todos componentes já existentes, mesmo padrão de `Platform/Tenants.tsx`. Linha clicável leva a
  `/patients/:id`.
- Rota `/patients` (attendant · manager · admin) registrada em `route-config.ts` — aparece no
  trilho da Sidebar com ícone novo (`patients` em `NavGlyph.tsx`); guard e trilho já vêm de graça
  por serem data-driven a partir dali.
- Doc: `PAGES.md` §2a (nova) + linha em "Mapa de Rotas" e na tabela de papéis.
- `npm run typecheck` verde nos 4 workspaces. Frontend: `Patients/List.spec.tsx` (5 testes novos)
  + `Patients/Profile.spec.tsx` (19) verdes, suíte completa 858 testes (1 falha pré-existente e
  não relacionada em `tailwind-theme-classes.spec.ts`, de `Platform/TenantDetail.tsx:185`).

## 2026-09-09 — Telefone editável na Ficha do Paciente + botão "Enviar mensagem" ✅

Pedido do usuário: corrigir telefone errado no cadastro (reverte D-061) e abrir o Atendimento
direto da ficha, com o contato já carregado.

- **`phone` editável (D-106).** `PATCH /patients/:id` aceita `phone` (nunca `null` — apagaria a
  chave de dedupe do webhook), normaliza para o mesmo E.164 que o webhook grava e recusa com
  `409 CONFLICT`/`phone_already_in_use` quando o número já pertence a outro paciente do tenant —
  nunca funde os dois cadastros. `PatientRepository` ganha `isUniqueViolation` (mesmo padrão de
  `exam.repository.ts`/`insurance.repository.ts`). `PatientProfileForm.tsx`: campo deixa de ser
  `readOnly`, mostra erro de campo no conflito.
- **Botão "Enviar mensagem" (D-107)** no cabeçalho da ficha: chama `POST /conversations`
  (mesmo `findOrCreateByPhone` de "Enviar orçamento", nenhum endpoint novo) e navega para
  `/attendance?conversationId=<id>`. `409 CONVERSATION_ALREADY_ASSIGNED` vira toast com o nome de
  quem está atendendo, sem navegar.
- Docs: `DECISIONS.md` D-106/D-107, `API_CONTRACTS.md` §2c (PATCH /patients/:id e a nota de
  "Não existe POST /patients"), `PAGES.md` §3.
- `npm run typecheck` verde nos 4 workspaces. Backend: suíte completa verde, incluindo os 2 testes
  novos de `patients.routes.spec.ts` (edição + conflito de telefone). Frontend: `Profile.spec.tsx`
  (20, com os 2 novos de telefone) verdes; suíte completa 864 testes, mesma 1 falha pré-existente
  e não relacionada de `tailwind-theme-classes.spec.ts` (`Platform/TenantDetail.tsx:185`).

## 2026-09-12 — Agrupamento do menu em categorias (CRMLAB-4) ✅

Pedido do usuário: menu com 21 itens soltos dificultava a navegação; agrupar em categorias.
Escopo e decisões de UX (ordem dos grupos, estado inicial do accordion, comportamento de grupo
vazio) fechados com o usuário no card CRMLAB-4 antes de codar.

- **D-127.** `route-config.ts`: campo `group?: NavGroupId` por rota + `NAV_GROUPS` (ordem fixa) +
  `sidebarSectionsFor(role)` (soltos + grupos, omitindo grupo vazio para o papel). `sidebarRoutesFor`
  (usado pelo guard de rota) não muda.
- **Sidebar.tsx** renderiza itens soltos primeiro, depois cada grupo como accordion (aberto por
  padrão); item extraído para `SidebarNavItem` para reuso entre soltos e agrupados.
- **Nova store `sidebar-groups.store.ts`**: estado aberto/fechado por grupo, persistido em
  localStorage por usuário (`crm-lab.sidebar-groups`) — preferência duradoura, ao contrário do
  recolher/expandir do trilho inteiro (`ui.store`, não persistido).
- Docs: `DECISIONS.md` D-127, `PAGES.md` (tabela de papéis por rota + coluna "Grupo"),
  `COMPONENTS.md` (`Sidebar`).
- Verificado visualmente com Playwright (login real, seed de dev): grupos aparecem na ordem
  combinada, accordion abre/fecha ao clicar no cabeçalho, grupo vazio some para o perfil,
  badge de "Decisões" continua funcionando dentro do grupo Comercial.
- `npm run typecheck` verde nos 4 workspaces. Frontend: suíte completa 981 testes verdes
  (13 novos: `route-config.spec.ts` +5, `Sidebar.spec.tsx` +4, `sidebar-groups.store.spec.ts` +4).

## 2026-09-12 — Sidebar "Trilho de grupo": revisão visual pós-rejeição (CRMLAB-4) ✅

Usuário validou visualmente o resultado de D-127 (cabeçalho de grupo maior, `font-heading
text-section`) e não aprovou. Trouxe uma especificação nova ("Trilho de grupo", Claude Design) com
paleta/fonte próprias (hex + DM Sans) — **não adotadas literalmente** (quebrariam D-005, tema por
tenant, e a regra "zero hex/zero nome de fonte em componente"); estrutura e comportamento do spec
foram traduzidos para os tokens já existentes.

- **D-128** (supersede parcial de D-127 — agrupamento/ordem continuam iguais, só o visual muda):
  272px/64px (era 244/72); cabeçalho de grupo agora do mesmo tamanho do item (`font-body
  text-label font-bold`); um único divisor entre soltos e grupos; filhos indentados atrás de um
  trilho (`border-l-2`); item ativo com `accent-500` sólido + `text-bg` (era `accent-200` +
  `shadow-sm`); chevron `▶` rotativo; ponto de destaque no cabeçalho quando o grupo tem filho ativo
  e está fechado; foco de teclado com `outline` visível; scrollbar fina na lista.
- Escopo do spec original deixado de fora (registrado em D-128): flyout dos grupos no recolhido e
  marcador de ponto/quadrado nos itens (já cobertos pelo `NavGlyph` existente).
- Docs: `DECISIONS.md` (D-128), `COMPONENTS.md` (`Sidebar`), `DESIGN_TOKENS.md` (largura).
- Verificado visualmente com Playwright (login real, seed de dev): grupo aberto com item ativo,
  grupo fechado mostrando o ponto de destaque, e trilho recolhido (64px).
- `npm run typecheck` verde nos 4 workspaces. Frontend: suíte completa 981 testes verdes
  (`Sidebar.spec.tsx` atualizado para as novas larguras/classes, nenhum teste novo — mesmo
  comportamento coberto, visual diferente).

## 2026-09-12 — Reagrupamento do menu: "Gestão" funde Comercial + LIS; Catálogo vira Cadastro de Exames (CRMLAB-4) ✅

Usuário aprovou D-128 (visual "Trilho de grupo") e pediu mais um ajuste antes de fechar o card: os
grupos "Comercial" e "LIS / Operação Laboratorial" pareciam redundantes; e "Catálogo" fazia mais
sentido em Configurações.

- **D-129.** `route-config.ts`: `NavGroupId` perde `'comercial'`/`'lis'`, ganha `'gestao'`.
  `NAV_GROUPS` = Comunicação → Gestão → Configurações. Grupo "Gestão": Conversão, Decisões,
  Resultados, Conferência, Busca Ativa, Gestão da Operação. `/catalog` sai do grupo e vai para
  Configurações, rótulo "Catálogo" → "Cadastro de Exames" (já era o `<h1>` da própria página).
- Nenhuma mudança em `Sidebar.tsx` (D-128 continua valendo) nem em rota/papel/contrato de API — só
  a organização dos grupos em `route-config.ts`.
- Docs: `DECISIONS.md` (D-129), `PAGES.md` (tabela de rotas/grupo), `COMPONENTS.md` (ordem dos
  grupos).
- `npm run typecheck` verde nos 4 workspaces. Frontend: suíte completa 982 testes verdes
  (`route-config.spec.ts` e `Sidebar.spec.tsx` atualizados para os novos grupos/rótulo — 1 teste
  novo cobrindo o grupo Configurações completo).

## 2026-09-13 — Cadastro de pacotes de exames (combos) — nova aba em Cadastro de Exames (CRMLAB-10) ✅

Pedido do usuário: hoje só existe cadastro de exames individuais; pacotes/combos de exames
(ex.: check-ups) precisam de cadastro próprio dentro da mesma tela de Cadastro de Exames.
Escopo fechado com o usuário: preço sempre derivado (soma dos exames menos desconto%), nunca
digitado; mesma alçada/convenção ativo-inativo do catálogo; e o pacote pode ser adicionado a um
orçamento novo, expandindo em uma linha por exame.

- **D-130.** Backend: `exam_packages`/`exam_package_items`/`exam_package_prices` (migrações
  `015_exam_packages.sql` + `016_rls_exam_packages.sql`, SCHEMA.md §28-30), `ExamPackageService`
  (`calculatePackagePrivatePrice` em `@crm-lab/shared`, mesma função no back e no front),
  `GET/POST/PATCH /exam-packages` + `GET/PUT /exam-packages/:id/prices` (API_CONTRACTS.md §4b).
- Frontend: nova aba "Pacotes" em `/catalog` (`PackageTable` + `PackageModal` +
  `PackagePricesTab`, ao lado da aba "Exames"). Segmento "Pacotes" de `/budget/new`
  (`CatalogSegments`) passa a listar pacotes de verdade e expandir em N linhas no resumo ao
  clicar (`BudgetNew.handleAddPackage`).
- **Corrigido de passagem (fazia parte do bug CRMLAB-13):** os segmentos "Pedido Médico"/"IA"/
  "Pacotes" de `CatalogSegments` caíam por engano no conteúdo do Catálogo (a renderização não
  olhava para `segment`) — agora "Pedido Médico"/"IA" mostram um placeholder honesto ("ainda não
  disponível"), CRMLAB-13 continua aberto só para esses dois.
- **Bug de `setState` não-funcional corrigido em `Budget/New.tsx`:** `handleAddItem` usava
  `items.find`/`setItems(items.map(...))` fechado sobre o `items` da última renderização — expandir
  um pacote chama `handleAddItem` N vezes no mesmo evento, e todas as chamadas viam o MESMO
  `items` desatualizado (só o ÚLTIMO exame sobrevivia). Corrigido para `setItems(current => ...)`
  (updater funcional). Coberto por teste de regressão em `New.spec.tsx`.
- **Limitação conhecida, registrada (não é bug):** o seletor de exames do `PackageModal` não
  garante que um exame já incluído no pacote apareça no checkbox se ele não bater com a busca
  atual (ou estiver além do 100º exame) — o exame não se perde (`examIds` preserva o id), só
  fica invisível até uma busca que o traga de volta. Ver PAGES.md §7.
- Docs: `DECISIONS.md` D-130, `API_CONTRACTS.md` §4b, `SCHEMA.md` §28-30, `PAGES.md` §4/§7.
- `npm run typecheck` verde nos 4 workspaces. Backend: `exam-package-routes.spec.ts` (14) +
  `exam-package-service.spec.ts` (10) verdes, suíte completa verde (1052 testes). Frontend: suíte
  completa 1011 testes verdes (29 novos: `PackageModal.spec.tsx` 9, `PackagePricesTab.spec.tsx`
  4, `Catalog.spec.tsx` +3, `CatalogSegments.spec.tsx` ajustado, `New.spec.tsx` +1).
- **Observação de merge:** desenvolvido em paralelo com CRMLAB-9 (worktrees/branches
  independentes) — as duas usaram o índice de migração `015_*`; esta ocupa `015`/`016`, CRMLAB-9
  foi renumerado para `017_*` na integração.

## 2026-09-13 — Campo "Médico solicitante" nas propostas/orçamentos (CRMLAB-9) ✅

Pedido do usuário: rastrear qual médico solicitou o exame/procedimento diretamente na
proposta/orçamento. Escopo fechado com o usuário: texto livre, opcional, sem cadastro de
médicos, aparece no PDF só se preenchido (hoje não existe PDF de proposta — ver nota abaixo),
sem migração de dados retroativa.

- **D-131.** `requestingDoctor` novo em `proposals` (migração
  `017_proposal_requesting_doctor.sql`, nullable). `POST /proposals` aceita o campo (opcional,
  máx 255, `trim` — vazio vira `NULL`); imutável depois de criado, sem rota de `PATCH`.
  Exposto em `Proposal`/`ProposalDetail`.
- Frontend: `Input` "Médico solicitante (opcional)" em `SummaryColumn.tsx` (`/budget/new`);
  `ProposalModal.tsx` mostra a linha só quando `requestingDoctor` não é `null`.
- Nota registrada no doc (não é pendência aberta): não existe geração de PDF de proposta
  individual hoje (só Relatório Executivo/Comissão/Busca Ativa, client-side) — quando existir,
  lê o campo do detalhe como qualquer outro.
- Docs: `DECISIONS.md` (D-131), `API_CONTRACTS.md` §3, `SCHEMA.md` (coluna nova),
  `BUSINESS_RULES.md` (tabela de campos opcionais), `PAGES.md` (`/budget/new` e modal de
  proposta).
- `npm run typecheck` verde nos 4 workspaces. Backend: suíte completa 1030 testes verdes
  (`proposal-routes.spec.ts` com os novos casos de `requestingDoctor`). Frontend: suíte
  completa 986 testes verdes (`ProposalModal.spec.tsx` + `Budget/New.spec.tsx` com os casos
  novos).
- Desenvolvido em paralelo com CRMLAB-10 (worktrees/branches independentes) — mesmo índice de
  migração `015_*` usado nas duas branches; renumerada para `017_proposal_requesting_doctor.sql`
  na integração (CRMLAB-10 ocupa `015`/`016`).

## 2026-09-13 — v1.5.0: CRMLAB-9 + CRMLAB-10 mergeados, tag para homologação

Bump minor (1.4.0 → 1.5.0, `package.json` raiz — fonte única de versão, lida em build-time pelo
frontend via `__APP_VERSION__` e mostrada no rodapé do trilho, COMPONENTS.md): duas features
aditivas mergeadas em `main` (PR #4 CRMLAB-9, PR #5 CRMLAB-10), nenhuma mudança que quebre
contrato existente.

- Tag `v1.5.0` criada e enviada para o `main` pós-merge.
- `npm run typecheck` verde nos 4 workspaces no `main` pós-merge.

## 2026-09-16 — Badge de não lidas do Chat Interno no menu lateral (CRMLAB-8) ✅

Usuário reportou que mensagem em conversa/grupo recolhido passava despercebida. Investigação
mostrou que o chat interno não tem hierarquia de grupos de conversa própria — o único "grupo
recolhível" do produto é o grupo de menu "Comunicação" (D-127/D-128); ambiguidade resolvida com o
usuário durante o dev (fluxo `duvida` do CRMLAB) antes de codar.

- **D-132.** `Sidebar.tsx` soma `Channel.unreadCount` de `GET /internal-chat/channels` (mesma
  query/cache de `InternalChat/index.tsx`, sem endpoint novo) e mostra um `Badge` no item "Chat
  Interno" (mesmo padrão do badge de "Decisões"). Grupo "Comunicação" fechado com total > 0: o
  mesmo `Badge` aparece no cabeçalho do grupo, no lugar do ponto de "item ativo dentro" (D-128).
  Sem som, sem notificação push do navegador.
- Docs: `DECISIONS.md` (D-132), `PAGES.md` (§9 — novo bloco "Badge de não lidas no menu lateral"),
  `COMPONENTS.md` (`Sidebar`).
- `npm run typecheck` verde nos 4 workspaces. Frontend: `Sidebar.spec.tsx` verde (19 testes,
  incluindo os 3 casos novos: soma do badge no item, badge substituindo o ponto no grupo
  fechado, badge ausente com zero não lidas).
- Validado e aprovado pelo usuário em 2026-09-16.

## 2026-09-16 — Inativar/reativar paciente (CRMLAB-11) ✅

Pedido do usuário: hoje não há como marcar um paciente como inativo no CRM. Escopo fechado em
discussão: qualquer usuário pode inativar/reativar (sem alçada especial), motivo obrigatório nas
duas pontas, dados vinculados (orçamentos, conversas) permanecem intactos — só passam a
referenciar o paciente como inativo —, paciente inativo some das listagens por padrão com
checkbox de filtro para voltar a aparecer.

- **D-133.** `patients` ganha `inactivated_at`/`inactivation_reason` (migração
  `018_patient_inactivation.sql`, mesmo desenho de `anonymized_at`/D-063 — sem tabela de
  histórico, sem `DELETE`). `POST /patients/:id/inactivate` e `.../reactivate` novos,
  **qualquer papel de laboratório** (ao contrário do bloco LGPD, que é admin-only). Motivo vai
  só para o audit log (`inactivate_patient`/`reactivate_patient`); reativar zera os dois campos
  na linha. `GET /patients` ganha `?includeInactive=true` (default esconde inativo). Paciente
  anonimizado não pode ser inativado/reativado (409, mesmo princípio do `PATCH`).
- Frontend: `PatientInactivationSection.tsx` (novo componente, visível a qualquer papel —
  diferente de `PatientLgpdSection`) integrado em `Profile.tsx` (chip "Inativo" no cabeçalho);
  `List.tsx` ganha checkbox "Mostrar inativos" e coluna de status.
- Docs: `DECISIONS.md` (D-133), `API_CONTRACTS.md` §2c (dois endpoints novos, campos em
  `Patient`), `SCHEMA.md` §14 (colunas novas), `SERVICES.md` §12 (`inactivate`/`reactivate`),
  `PAGES.md` §2a/§3.
- `npm run typecheck` verde nos 4 workspaces. Backend: suíte completa verde (1072 testes,
  incluindo o inventário de rotas corrigido com `POST /patients/:id/inactivate|reactivate` e o
  spec novo `patients-inactivation.spec.ts`). Frontend: suíte completa verde (1026 testes,
  incluindo os casos novos em `Profile.spec.tsx`/`List.spec.tsx`).
- Validado e aprovado pelo usuário em 2026-09-16.

## 2026-09-16 — Editar itens/desconto/médico solicitante de uma proposta (CRMLAB-12) ✅

Pedido do usuário: poder ver e editar um orçamento já criado. Escopo fechado com o usuário no
Jira antes da implementação: convênio fica de fora (continua imutável); itens, desconto e
médico solicitante passam a ser editáveis; edição de itens que estoura a alçada do desconto
reabre a aprovação (`pending`) em vez de bloquear.

- **D-134.** Novo `PATCH /proposals/:id/items` substitui a lista de itens inteira e,
  opcionalmente, `discountPercent`/`requestingDoctor` — só aceito em
  `novo_contato`/`orcamento_enviado` (`EDITABLE_STATUSES`/`isProposalEditable` em
  `shared/types/proposal.types.ts`), `PROPOSAL_EDIT_NOT_ALLOWED` (409) fora disso. Preços sempre
  resolvidos pelo catálogo (D-003); alçada de desconto reaproveita a regra de
  `PATCH /discount` (D-045). Evento WS novo: `proposal.updated`.
- Backend: `proposal.service.ts` (`updateItems`), `proposal.routes.ts`, `proposal.repository.ts`
  (`deleteItems`, `requestingDoctor` em `ProposalPatch`), `errors.ts`
  (`PROPOSAL_EDIT_NOT_ALLOWED`).
- Frontend: `ProposalModal.tsx` ganha modo de edição (botão "Editar" some fora dos estágios
  editáveis); `DiscountSection.tsx` deixa de ficar com `readOnly`/`onChange` hardcoded fora do
  modo de edição; novo `EditableItemsList.tsx` (adicionar/remover exame, mudar quantidade).
- Docs: `DECISIONS.md` (D-134), `API_CONTRACTS.md` §3 (novo endpoint + notas de
  imutabilidade atualizadas), `API_ERRORS.md`, `FRONTEND_BACKEND.md` (evento WS), `PAGES.md`
  §6 (modal).
- `npm run typecheck` verde nos 4 workspaces. Backend: suíte completa verde
  (`proposal-routes.spec.ts` com os novos casos de `/items`; `route-tenant-isolation.spec.ts`
  atualizado para 63 rotas, somando CRMLAB-11 + CRMLAB-12). Frontend: suíte completa 1019 testes
  verdes (1 falha de timing em `CatalogSegments.spec.tsx` não relacionada — passa isolado).
- **Nota de arquitetura para quem tocar `ProposalService` depois:** `db.withTenant` não
  aninha — a resolução de preço no catálogo (`examCatalog.resolveActiveByIds`, outro service)
  precisa ficar FORA do bloco de transação de escrita, exatamente como em `create`. Uma
  primeira versão deste método chamou o catálogo DENTRO do `withTenant` e deadlockou a suíte de
  testes (conexão única do driver PGlite) — corrigido antes do merge.
- Validado e aprovado pelo usuário no ambiente local em 2026-09-16.

## 2026-09-16 — v1.6.0: CRMLAB-8 + CRMLAB-11 + CRMLAB-12 mergeados, tag criada

Bump minor (1.5.0 → 1.6.0, `package.json` raiz): três features aditivas mergeadas em `main`
(PR #8 CRMLAB-8, PR #6 CRMLAB-11, PR #7 CRMLAB-12), nenhuma mudança que quebre contrato
existente.

- Tag `v1.6.0` criada e enviada para o `main` pós-merge.
- `npm run typecheck` verde nos 4 workspaces no `main` pós-merge.

## 2026-09-17 — CRMLAB-15 + CRMLAB-16: imagem inline e fechar conversa (padrão WhatsApp Web)

Escopo discutido e fechado com o usuário antes de codar: anexo de imagem passa a abrir na própria
tela de atendimento; conversa aberta ganha um botão de fechar que limpa a seleção, mantendo lista
+ conversa lado a lado no desktop (sem colapso/responsividade — fora de escopo).

- Frontend: novo `components/shared/ImageLightbox.tsx` (visualização full-screen, mais leve que
  `Modal`, reaproveita os tokens `bg-backdrop`/`rounded-lg`/`shadow-lg`/`rounded-pill`).
  `MessageBubble.tsx` renderiza thumbnail para `messageType: 'image'` e abre o lightbox ao clicar
  (estado local do componente). `ConversationPanel.tsx` ganha botão [× Fechar] no header
  (`onClose`), ligado a `setSelectedId(null)` em `pages/Attendance/index.tsx`. O estado vazio
  "Selecione uma conversa" já existia (`EmptyState` dentro do próprio `ConversationPanel`) — nada
  novo precisou ser criado aí.
- Docs: `COMPONENTS.md` (`MessageBubble`, novo `ImageLightbox` em `shared/`), `PAGES.md` §2
  (coluna 2: botão fechar, thumbnail de imagem).
- `npm run typecheck` verde nos 4 workspaces. Frontend: suíte completa verde — 74 arquivos, 1039
  testes (inclui os 2 casos novos: thumbnail/lightbox em `MessageBubble.spec.tsx` e botão fechar
  em `ConversationPanel.spec.tsx`).

## 2026-09-17 — CRMLAB-15: correção — thumbnail de imagem não carregava (401 silencioso)

Achado durante validação manual do usuário: o thumbnail nunca aparecia (nem no clique pra abrir o
lightbox). Causa raiz, dois problemas empilhados:

1. `attachmentUrl` devolvido pela API é caminho RELATIVO (`/api/v1/media/:id`) — em produção
   funciona porque o nginx do frontend faz proxy do mesmo origin; em dev, frontend (Vite) e
   backend rodam em origins/portas diferentes, então um `<img src="/api/v1/...">` cru buscava no
   origin ERRADO (o do próprio Vite).
2. Mesmo corrigindo a origem, `GET /media/:id` exige `Authorization` (`requireAuth()`) — um
   `<img src>`/`<a href>` cru NUNCA manda esse header, então a resposta real é 401 (a imagem só
   "não aparece", sem erro visível pro usuário).

- Frontend: `api/client.ts` ganha `resolveMediaUrl` (resolve caminho relativo contra o origin de
  `apiBaseUrl()`) e `fetchAuthenticatedBlob` (busca com `Authorization`, com o mesmo retry de
  refresh do `request()`). Novo hook `hooks/useAuthenticatedMedia.ts` busca o blob e devolve um
  `object URL` (`URL.createObjectURL`), revogado a cada troca de mensagem/desmontagem.
  `MessageBubble.tsx` usa o hook em vez da URL crua; enquanto carrega ou se falhar, mostra texto
  no lugar de um `<img>` quebrado.
- Docs: `COMPONENTS.md` (nota no `MessageBubble` sobre a exigência de auth em `/media/:id`).
- `npm run typecheck` verde nos 4 workspaces. Frontend: suíte completa verde — 74 arquivos, 1040
  testes (o teste de thumbnail passou a mockar `fetchAuthenticatedBlob`/`createObjectURL`; +1
  teste novo cobrindo o estado de erro).

## 2026-09-17 — correção: "Desconectar WhatsApp" não surtia efeito em produção ✅

Reportado pelo usuário em produção (vitrocrm.cloud): confirmar a desconexão não fazia nada e o
número seguia "Conectado". Não era a tela — o backend recusava com 503 (6 tentativas nos logs).

Causa raiz, em camadas:

1. A sessão Baileys do número morreu sozinha às 16:17 (`disconnectionReasonCode: 401`), mas o
   Evolution v2.3.7 continuou persistindo `connectionStatus: "open"`. Como `GET /status` lê o
   estado AO VIVO do gateway, a tela mostrava "Conectado" para uma sessão morta.
2. `DELETE /instance/logout` respondia **500 `Error: Connection Closed`** — não há socket para
   deslogar. O service traduzia isso em `CHANNEL_QR_UNAVAILABLE` e, corretamente, NÃO marcava o
   canal como desconectado (não mentir sobre o estado real).
3. `DELETE /instance/delete` também não era saída: recusa com 400 enquanto o registro disser
   `open`. Ciclo fechado — e `/instance/restart` **não** quebra o ciclo (mexe no socket sem
   reavaliar o registro persistido).

Destravado em produção reiniciando o **container** do Evolution (`docker compose restart
evolution`): no boot ele reavalia as sessões, bate no 401 e marca `state: "close"`. A instância
foi preservada — apagá-la custaria as 406 mensagens/76 contatos/99 chats do gateway sem
necessidade.

Dois problemas de diagnóstico corrigidos no código (o usuário ficou cego para a falha):

- A mensagem de `CHANNEL_QR_UNAVAILABLE` é "gateway nao configurado" — enganosa neste caso, já
  que o gateway estava no ar e configurado. Novo código **`CHANNEL_SESSION_STALE`** (503) com
  mensagem acionável, detectado por `isSessionClosed` em `evolution-client.ts`.
  Documentado em `API_ERRORS.md` e em `shared/types/api.types.ts` (`ApiErrorCode`).
- A falha só aparecia em `text-caption` dentro do modal, sem toast — daí "nada acontece".
  `Settings/Channels.tsx` agora também dispara toast (`tone: 'attention'`) no `onError`.

- `npm run typecheck` verde nos 4 workspaces. Backend: 75 arquivos, 1084 testes (+1 novo, com o
  corpo 500 real do v2.3.7 copiado de produção). Frontend: 74 arquivos, 1040 testes. Lint limpo.

## 2026-09-17 — auditoria de confiabilidade do canal WhatsApp ✅

Disparada pela investigação da desconexão (acima). Comparação mensagem a mensagem entre o
banco do Evolution e o do CRM revelou que **30 de 174 mensagens de pacientes do dia (17%)
nunca chegaram ao CRM** — e ninguém percebeu.

**Causa raiz das 30 não foi determinada** e o registro fica honesto sobre isso: os logs do
backend do período se foram no deploy das 17:53 e o Evolution retinha só 2h. Foram
descartadas por evidência: rate limit (os 3754 × 429 estão todos entre 13:15–13:27, e 28 das
30 perdas caem fora), parsing (as perdidas têm o campo `conversation`), sincronização de
histórico (gravadas 1s após o envio, ao vivo), race na criação de conversa (perda igual na 1ª
mensagem e nas demais), truncamento de ID e indisponibilidade do backend.

O que **foi** fechado é o problema estrutural, que é pior que a causa: o webhook responde
`200 {received:true}` em todo caminho de descarte, então o gateway marca "entregue", nunca
reentrega, e a perda não deixa rastro. Seis correções, um commit cada:

1. **Descarte contável** — `DiscardReason` (lista fechada) + `evolution.inbound_discarded`.
   Nem todo motivo é defeito (`from_me`, `grupo` são corretos), mas todos precisam ser
   contáveis.
2. **Tipos que sumiam** — `videoMessage`/`stickerMessage` como mídia;
   `location`/`contact`/`contactsArray` como texto descritivo. Já havia 3 `albumMessage` de
   pacientes perdidos. Sem tipo novo em `MessageType`: vídeo entra como anexo `doc`.
3. **Polling do QR parou de matar a sessão** — `GET /instance/connect` não é leitura: cria
   uma conexão Baileys por chamada. Com polling de 2s, **169 sockets em 3 minutos**, e o
   WhatsApp respondeu com 401. Agora o QR vem por `QRCODE_UPDATED` e cache; `connect` é
   chamado uma vez. Teste prova que 10 pollings mantêm o gateway em 1 chamada.
4. **Queda avisa** — evento WS `channel.connection_changed` + `logger.error` + healthcheck do
   Evolution + rotação de log 50m×5 (a padrão reteve 2h e foi o que impediu achar a causa).
5. **Backup diário** — não existia nenhum; o único dump era anterior a todos os dados de
   produção. Instalado e **verificado** na VPS (`pg_restore -l`: 31 tabelas).
6. **Dedupe no banco** (migração 019, índice único parcial com `tenant_id`) + balde de rate
   limit próprio para o webhook (`RATE_LIMIT_WEBHOOK_PER_MINUTE`, default 600).

Verificação: `npm run typecheck` verde nos 4 workspaces; backend 75 arquivos / **1096
testes**; frontend 74 arquivos / **1042 testes**; lint limpo.

**Não recuperamos as 30 mensagens perdidas** — decisão do usuário.

### Pendências que a auditoria deixou registradas

- **Fila de envio é in-memory** (`lib/queue.ts`, D-011): todo deploy descarta o que estava em
  voo. Bull/Redis já está previsto atrás da mesma interface.
- **Mídia acima do teto** continua sem criar mensagem (spec Onda 8 §4.2): agora deixa rastro
  no log, mas o atendente ainda não vê que o paciente tentou mandar algo.
- **Vídeo aparece como anexo genérico** (`doc`), não como player. Evolução, não pré-requisito.
- **100% do tráfego real chega como `@lid`**, e o telefone depende de `remoteJidAlt` vir no
  payload (hoje vem em 182/182). Se o WhatsApp parar de mandar, a entrada fica cega —
  `lid_sem_remote_jid_alt` no log é o sinal a vigiar.

## 2026-09-18 — suite E2E volta a ficar verde (20 falhas → 0) ✅

O job `E2E (Playwright)` estava vermelho **na `main`** havia pelo menos 5 execucoes, e por isso
tambem no PR #10. Nao era uma causa: eram tres, mais uma corrida que so aparecia na suite
inteira. 20 falhas / 103 passes → **123 passes, 0 falhas**.

### 1. O cartao do pipeline mudou de identidade (10 falhas)

D-103 trocou o rotulo do `ProposalCard` do prefixo do UUID (`#13d4df37`) para o numero
sequencial por tenant (`formatProposalNumber` → `#000042`). O helper `proposalCard()` continuou
procurando os 8 primeiros digitos do id — que nao existem mais em lugar nenhum da tela.

- `proposalCard(page, proposta)` passa a receber a PROPOSTA, nao o id: o numero so existe na
  resposta da API e nao ha como deriva-lo do id. Efeito colateral bom: cartao semeado voltou a
  ser enderecavel (antes todos dividiam o prefixo `a0000000`).
- `criarNoEstagio` (fluxo 3) devolvia a resposta do `PATCH /:id/status`, que e **projecao
  parcial por contrato** (`{ id, status, reasonLost, updatedAt }`) e nao traz `proposalNumber`.
  O `as ProposalDetail` ali sempre foi mentira; agora devolve a proposta criada com o status
  final costurado por cima.
- Onda 7 dividiu `/proposals` em Kanban e Lista, e **so a Lista pagina**. Os tres testes de
  paginacao (D7) navegavam para o Kanban, onde nao existe `navigation "Paginação de propostas"`.
  Passam a abrir `?view=lista`.

### 2. A ficha do paciente mudou e o fluxo 8 nao soube (6 falhas)

D-106 reverteu D-061: `phone` e editavel. O spec ainda afirmava o contrario — e o teste que
mandava `PATCH { phone }` esperando `400` recebia `200`, **gravava** o telefone novo em Carla e
derrubava em cascata dois testes de LGPD que conferem `patient.phone`.

- O teste virou o que D-106 de fato promete: `PATCH` aceito (200) + numero de outro paciente do
  tenant recusado com `409 phone_already_in_use`, com `finally` devolvendo o telefone do seed
  mesmo se uma expectativa falhar no meio.
- `getByLabel('Telefone (não editável)')` → `getByLabel('Telefone', { exact: true })`.
- A secao "Status do cadastro" (CRMLAB-11) fez `getByRole('heading', { name: 'Cadastro' })` casar
  dois nos — `exact: true`.

### 3. Fluxo 14 nunca teve como passar no CI — e escondia um bug de verdade (2 falhas)

O job de E2E **nunca definiu `EVOLUTION_API_URL`/`API_KEY`/`WEBHOOK_TOKEN`**. Sem os tres, as
rotas de QR respondem `503 CHANNEL_QR_UNAVAILABLE` por contrato e o fluxo 14 cai inteiro. Estao
no job agora, apontando para o gateway falso.

Com o ambiente certo, sobrou uma falha real, introduzida pela propria auditoria de 17/09:

- **Bug de producao (`WhatsAppConnectModal`)**: o modal ligava o polling do QR no CLIQUE, em
  paralelo com o `POST /connect`. Como `GET /qr` deixou de chamar `/instance/connect` e passou a
  ler cache, o primeiro polling chegava antes de existir instancia ou cache, respondia
  `disconnected`, e `qrRefetchInterval` **encerrava o polling na primeira tentativa** — modal
  preso em "Gerando QR code..." para sempre. O polling agora liga no `onSuccess` do connect, que
  e o que torna verdadeira a premissa de `getWhatsAppQr` ("o cache nasce populado"). Sem isso a
  conexao por QR estaria quebrada em producao, nao so no teste.
- **Gateway falso**: so virava `open` na SEGUNDA chamada de `/instance/connect` — ou seja, exigia
  exatamente o comportamento que a auditoria removeu. Com o backend correto chamando `connect`
  uma vez, ficava preso em `connecting` para sempre. O avanco pendurou no `connectionState`, que
  e como o pareamento de verdade e observado.

### 4. Uma corrida que so a suite inteira revelava (1 falha)

`flow-3` "perdido exige motivo" lia a API logo depois de clicar em Confirmar, sem esperar o
PATCH. Passava isolado e falhava na suite cheia. Agora espera a resposta.

**Verificacao:** `npm run typecheck` verde nos 4 workspaces; backend 75 arquivos / 1096 testes;
frontend 74 arquivos / 1042 testes; lint limpo; **E2E 123/123** contra Postgres 16 e as duas
telas de pe, com o mesmo roteiro do CI.

## Bloqueios Atuais

Nenhum.

---

## 2026-09-18 — Ambiente de homologação na VPS ✅

`hml` passa a rodar **na mesma VPS** de produção, isolada pelo nome do projeto
Compose (`crm-lab-homolog` × `crm-lab-prod`) — o nome prefixa containers, rede e
**volumes**, então são dois Postgres que não se conhecem. Documento de referência:
**`docs/guides/ENVIRONMENTS.md`** (é o que responde "o que é prod e o que é hml").

| | |
|---|---|
| hml | `/opt/crm-lab-homolog`, porta `127.0.0.1:8081`, imagens `hml-<sha>` |
| prod | `/opt/crm-lab`, porta `127.0.0.1:8080`, imagens `<sha>` — **não foi tocada** |

O risco desse arranjo não é técnico, é humano: um comando no diretório errado
reconstrói produção. Daí o desenho de `scripts/deploy.sh` — **sem flag de
ambiente**, ele descobre onde está e exige que três fontes concordem (diretório,
`APP_ENV`, `COMPOSE_PROJECT_NAME`). A do diretório existe para o caso pior: `.env`
de produção copiado inteiro para o diretório de hml, que sem ela faria um "deploy
de homologação" subir produção em cima do volume de produção. Produção também
exige digitar `PRODUCAO`, recusa `--ref` e confere tag × `version`. Nenhum `down`,
`-v` ou `prune` existe no script.

`scripts/homolog-sincroniza-dados.sh` traz o dado de prod em direção única (prod só
é lida, por `pg_dump`), confere o destino 4× — inclusive o label
`com.docker.compose.project` do container que recebe o `pg_restore --clean` —
guarda o estado anterior de hml antes de sobrescrever, e **desativa os canais de
mensagem** no fim: hml com credencial de canal ativa manda WhatsApp real para
paciente real.

Na tela, `VITE_APP_ENV` (build-time) pinta a pílula **HOMOLOGACAO** no pé da
sidebar. Produção segue sem selo e sem rebuild.

**Verificação:** `npm run typecheck` verde nos 4 workspaces, lint limpo, 33 testes
de `components/layout` verdes; hml respondendo `/healthz` 200 e
`401 INVALID_CREDENTIALS` no login (backend falando com o banco restaurado); prod
`/healthz` 200 e os 5 containers de pé, sem restart; 6 cenários de trava testados
em `/tmp`, todos abortando com saída 1. Custo com as duas stacks: 1.17 GB de 7.9 GB
de RAM, 10 GB de 96 GB de disco.

**Borda concluída no mesmo dia:** `https://homolog.vitrocrm.cloud` com certificado
Let's Encrypt, `401` sem basic auth e `200` com, `noindex`. Duas armadilhas ficaram
documentadas em `ENVIRONMENTS.md`: `caddy validate` rodado como root deixa o log
como `root:root` e faz o reload seguinte ser rejeitado (produção não cai, mas um
restart passaria a derrubar), e o UFW limita a porta 22 a ~6 conexões/30s por IP —
rajada de `ssh` curtos derruba o próprio acesso.

---

## 2026-09-18 — `/results`: redesenho da leitura (UX) ✅

Só forma: nenhum endpoint, cálculo, coluna ou cartão mudou. O que mudou foi
quanto espaço cada coisa ocupa e em que ordem ela se lê.

**O diagnóstico:** a tela cabia em 1180px (largura de LEITURA) com um cabeçalho de
32px, uma barra de filtro de duas alturas — atalhos + dois `Input type="date"` de
largura total, cada um com rótulo empilhado em cima — e um "Carregando..." de uma
linha. Quem importava a planilha gastava meia tela antes de ver um número, e a
tabela de comissão (10 colunas, `minWidth 1100`) rolava na horizontal em qualquer
monitor.

**O que foi feito:**

| Onde | Antes | Agora |
|------|-------|-------|
| `PageContainer` | 1180px fixo | prop `wide` → 1440px, `24px 32px 48px`. Só `/results` usa |
| `PageHeader` | título 32px + descrição 13px | prop `size="compact"` → 21px. O maior tipo da tela passa a ser o KPI (30px) |
| `PeriodFilter` | 4 botões iguais + 2 campos de largura total com rótulo em cima | uma linha: o atalho em vigor fica `primary`/`aria-pressed`, datas viram pílulas de 164px com rótulo DENTRO (`prefix`) |
| Barra de filtro | 3 blocos soltos + "Limpar período" | uma faixa `neutral-100`, com o carimbo da importação na ponta direita. "Limpar período" saiu: clicar em "30 dias" faz o mesmo |
| `ResultsKpiCard` | valor 21px, rótulo caixa alta, delta solto | valor 30px (`MoneyDisplay size="metric"`), rótulo em caixa normal ao lado do ícone, delta em pílula com "vs. período anterior" |
| Gráficos | 50/50 | grade de 12: ranking 7, donut 5. Barra de 34px por atendente (mín. 200px) |
| Carregando | texto "Carregando..." | esqueleto dos 4 cartões, com a altura final — a página não salta |
| Sem dado | frase solta | `EmptyState` com a dica e o botão "Importar planilha" |
| Zona de admin | botão "Limpar base" solto | mesma linha, com a frase do que o botão faz |

**Decisões de leitura:** rótulo de KPI saiu da caixa alta espaçada (não acrescenta
hierarquia quando o valor é 3× maior) e a variação nunca aparece sem a base da
comparação. O carimbo da importação subiu para dentro da barra de filtro porque
"de onde vem" e "de quando é" são a mesma pergunta.

**Verificação:** `npm run typecheck` verde nos 4 workspaces; `npm run test:frontend`
1042 → 1046 testes verdes (4 novos: atalho marcado, período livre sem marca, vazio
com ação de importar, carimbo do arquivo). Docs atualizados no mesmo commit —
`PAGES.md` §3 e §14, `COMPONENTS.md` (`PageContainer wide`, `PageHeader size`,
`MoneyDisplay size`, `PeriodFilter`).

**Pendente:** validação visual em `https://homolog.vitrocrm.cloud`. Nada foi
visto em navegador nesta máquina — jsdom não desenha, e subir a stack local
esbarra na inspeção de TLS.

---

## 2026-09-18 — `/results`: evolução do faturamento + donut lendo o RECEBIDO ✅

Duas mudanças pedidas na validação do redesenho, as duas com backend.

**1. "Evolução do faturamento" entrou na tela.** O `MonthlySeriesChart` existia
no código desde a Onda 10 e **não era usado por ninguém** — a série de 12 meses
só aparecia no PDF. Foi redesenhado como área sobreposta com TRÊS séries (orçado,
em requisição, recebido) e colocado em largura inteira logo abaixo dos KPIs.
`requisitionValue` é novo em `ExecutiveReportMonthlyPoint`: vem da janela de
EMISSÃO com dedupe por requisição, a mesma definição do KPI "Em Requisição"
(D-125). Sobreposta e nunca empilhada — os três números já se contêm.
Como `/reports/executive` não aceita filtro de convênio (D-116), com o filtro
ligado o cartão diz isso em nota, em vez de responder outra pergunta calado.

**2. O donut passou a ler o RECEBIDO.** Ele desenhava `byInsurance.totalValue`,
que é `SUM(total_value)` da janela de emissão — ou seja, mostrava **orçado** com
o título de distribuição de faturamento. `LisInsuranceAgg` ganhou `paidValue`
(janela de pagamento, dedupe por requisição) e o corte do top 6 passou a ser por
ele: ordenar por orçado deixava de fora o convênio que paga bem e orça pouco. A
query virou `FULL JOIN` entre as duas janelas, então convênio com pagamento no
período e emissão fora dele aparece com `count: 0` — antes sumia. O fecho
"Outros" agora fecha contra o KPI "Recebido", que é a mesma janela das fatias.

**Conferência dos cartões** (pedida junto): Total Orçado, Em Requisição,
Atendentes, o delta e a barra de conversão batem com as definições de
BUSINESS_RULES.md §11 e D-125. **Uma ressalva fica registrada:** a legenda do
cartão "Recebido" diz "X% do orçado" dividindo a janela de PAGAMENTO pela de
EMISSÃO — pagamento de orçamento emitido antes do período entra no numerador sem
estar no denominador, e o número pode passar de 100% (é exatamente por isso que
`conversionQty` é capado). Mantido como estava, por ser o comportamento
documentado desde a Onda 10; trocar a base é decisão de produto.

**Também atualizado:** o PDF executivo passou a levar as três colunas na série
mensal e "Orçado (R$) / Recebido (R$)" na tabela de convênios.

**Verificação:** `npm run typecheck` verde nos 4 workspaces; backend 1099 testes
verdes (3 novos: `paidValue` por convênio, ordenação pelo recebido, convênio pago
sem emissão no período, série mensal separando as três janelas); frontend 1047
verdes (1 novo: evolução na tela + legenda do donut em cima do recebido). Docs no
mesmo commit: `API_CONTRACTS.md` §5c/§10.2, `PAGES.md` §14, `shared/types`.

## 2026-09-19 — CRMLAB-19: anexo derrubava a tela em todo build de produção ✅

Abrir qualquer conversa com anexo quebrava a rota inteira com
`TypeError: Invalid base URL`. Não era a bolha da mensagem falhando: o erro subia
durante a renderização e o React derrubava a tela.

**Causa.** `resolveMediaUrl` (`frontend/src/api/client.ts`) monta a URL do anexo
com `new URL(caminho, base)`, que **exige base absoluta**. No build de produção a
base é **relativa** — `VITE_API_URL=/api/v1` (`frontend/Dockerfile:32`,
`docker-compose.prod.yml:140`) — e `new URL('/api/v1/media/<id>', '/api/v1')`
lança. A base é relativa de propósito: ali o nginx serve SPA e API no mesmo
origin, e um origin fixo no bundle quebraria em qualquer outro domínio. O defeito
estava em quem consome a base.

**Por que passou.** Em dev `VITE_API_URL` é absoluta (`frontend/.env`), então só
o build real falhava — e a função não tinha **nenhum** teste. Atingia produção
igual: a próxima foto de paciente quebraria a tela do atendente.

**Correção.** Base relativa significa "mesmo origin", que é o que o nginx faz —
então `window.location.origin` é a base CORRETA, não um fallback. Três testes de
regressão em `client.spec.ts` (base relativa, base absoluta, URL já absoluta),
verificados contra o código antigo: falham com `Invalid base URL: /api/v1`.

**Como apareceu.** Montando `scripts/simula-webhook-evolution.sh`, que simula o
webhook do Evolution em homologação — imagem, PDF, áudio, vídeo e os descartes —
**sem parear número de WhatsApp**. Funciona porque a mídia do gateway vem em
base64 no próprio corpo do webhook; o backend não baixa nada. O script posta de
dentro do container do backend (mesma posição de rede do gateway, que não passa
pelo nginx) e confere no BANCO, por `external_message_id` — o webhook responde
200 sempre, por desenho anti-oráculo, então a resposta HTTP não prova nada.
A primeira conversa com anexo que ele gerou derrubou a tela.

**Verificação:** `npm run typecheck` verde nos 4 workspaces; frontend 1050 testes
verdes (3 novos). Simulação: 10/10 casos passando em hml.

**Fica registrado, fora do escopo deste card:** o nginx do frontend não define
`client_max_body_size`, então vale o default de **1 MiB** — medido em hml, 2 MB
no `/api/` devolve 413. O backend aceita 25 MB (`app.ts:118`) e o `MediaService`
15 MiB, mas a borda corta antes. Atinge o ENVIO de anexo
(`Attendance/index.tsx:168`) e a importação de planilha do LIS
(`lis-import.routes.ts:62`) acima de ~750 KB, porque base64 infla ~33%. O
RECEBIMENTO não sofre: o gateway posta direto no backend.

---

## 2026-09-19 — CRMLAB-2 (ouvir áudio na bolha) + CRMLAB-21 (zoom na imagem) ✅

Os dois cards são a mesma dor vista de dois ângulos: a mídia chega no
atendimento, mas o atendente precisa **sair do sistema** para consumir. Áudio
virava link "Anexo (audio)" em outra aba — e, por ser mídia autenticada, muitas
vezes nem tocava. Foto de pedido médico abria em tela cheia sem zoom: letra
pequena só se lia baixando o arquivo.

**CRMLAB-22 encerrado como duplicado de CRMLAB-2** (descrevia só a parte de
ouvir); o conteúdo dele foi incorporado ao CRMLAB-2 antes do fechamento.

**Áudio (CRMLAB-2 — escopo desta entrega: ouvir/receber).**
`conversation/AudioMessage.tsx` toca o áudio na própria bolha. Controles
**nativos** (`<audio controls>`): play/pause, barra com tempo decorrido/total,
seek e teclado sem uma linha de código — o critério de aceite do card é
funcional, não visual. Player desenhado à mão entra se o visual virar exigência
real (mesma decisão do `EmojiPicker` sem biblioteca). O blob vem autenticado;
`src` é object URL, nunca a URL crua (que volta 401). O link "Baixar áudio"
continua ali de propósito: o Evolution entrega **ogg/opus, que o Safari não
toca** — no `error` do `<audio>` o player dá lugar a um aviso e o download é o
plano B.

**Gravar e enviar áudio ficou FORA** (decisão do Michel, 19/09): mexe em
permissão de microfone, upload e envio pelo Evolution. Vira card próprio; o
CRMLAB-2 registra o escopo como fase seguinte.

**Zoom (CRMLAB-21).** `shared/ImageLightbox.tsx` ganhou zoom de 1× a 6× por roda
do mouse, pinça, botões − / + e duplo clique (duplo clique de novo volta ao
original). Roda e pinça **ancoram no ponto sob o cursor/dedos**: aproximar num
canto não joga o trecho de interesse para fora da tela. Com a imagem ampliada,
arrastar move o enquadramento — e o `click` que encerra o arraste não fecha o
lightbox, senão soltar o mouse fora da foto fechava tudo. Sem dependência nova.

Dois detalhes que custaram tempo e ficam registrados: `wheel` precisa de
listener **não-passivo** (o do React é passivo e ignora `preventDefault`, aí a
página atrás rola durante o zoom); e o jsdom não tem `PointerEvent` nem pointer
capture — o spec do lightbox provê os dois, senão `clientX` chega `undefined` e
o arraste vira `NaN`.

**Renomeado:** `hooks/useAuthenticatedImage` → `useAuthenticatedMedia`. Não é só
imagem desde que o áudio passou a usar o mesmo caminho. Comportamento idêntico.

**Verificação:** `npm run typecheck` verde nos 4 workspaces; frontend **1061
testes verdes**, 7 deles novos — 5 no `ImageLightbox.spec.tsx` (arquivo novo) e
2 de áudio no `MessageBubble.spec.tsx`. Validação funcional: homologação.

---

## 2026-09-19 — mídia de produção não aparecia em homologação: 500 virou 404, e o dump passou a levar os arquivos ✅

Na validação do CRMLAB-21 a imagem abriu numa conversa e em todas as outras
deu "Não foi possível carregar a imagem". Parecia bug da tela nova; não era.

**Causa.** `message_media` viaja no dump de produção, mas o **arquivo** mora em
`<projeto>_media-data`, volume próprio de cada ambiente. O
`homolog-sincroniza-dados.sh` copiava só o banco. Resultado em hml: 34 linhas de
mídia apontando para arquivos que nunca chegaram — e uma única imagem
funcionando, a que o simulador de webhook criou ali mesmo.

**Bug de verdade que isso revelou.** `readMediaFile` deixava o `ENOENT` subir:
`GET /media/:id` de arquivo ausente respondia **500** com
`http.unhandled_error` e stack no log, em vez de 404. Arquivo que sumiu é dado
que não existe, não servidor quebrado — e em produção o mesmo caminho
transformaria um arquivo perdido em erro de servidor. Agora `readMediaFile`
devolve `null` no ENOENT, `MediaService.read` loga `media.file_missing` e a rota
responde 404. Teste de regressão em `evolution-webhook-media.spec.ts`,
verificado contra o código antigo: falha com `expected 404, got 500`.

**Ambiente.** Os 34 arquivos de produção (4.7 MB) foram copiados para o volume
de hml — produção montada `:ro`. O script de sincronia passou a fazer isso
sozinho, e `ENVIRONMENTS.md` registra que "copiar dado de prod" são duas coisas,
banco **e** mídia. Detalhe que custou uma rodada: `cp -an` do busybox não copia
nada e ainda sai com `rc=0`; o script usa `cp -a /p/*`.

**LGPD:** a cópia aumenta o que hml guarda — agora foto de pedido médico e áudio
de paciente real, não só texto. Decisão do Michel em 19/09, com hml atrás de
basic auth e canais desativados.

**Verificação:** `npm run typecheck` verde nos 4 workspaces; backend **1100
testes verdes** (1 novo).

---

## 2026-09-19 — v1.9.0 em produção: CRMLAB-2 + CRMLAB-21 + fix de mídia ausente ✅

PR #17 mergeado em `main` com os 4 checks verdes (build de produção, build das
imagens, typecheck/lint/testes e E2E do Playwright), tag **v1.9.0** no merge
commit `7452467`, e `./scripts/deploy.sh` rodado em `/opt/crm-lab`.

Vai junto nesta versão:

- **CRMLAB-2** — ouvir e receber áudio na própria bolha (`AudioMessage`).
  Gravar e enviar saiu para o **CRMLAB-24**, que está bloqueado pelo CRMLAB-20.
- **CRMLAB-21** — zoom e arraste na imagem aberta no atendimento.
- **fix** — mídia com linha no banco e arquivo fora do disco responde 404 com
  `media.file_missing`, não mais 500 com `http.unhandled_error`.

Minor, não patch: duas funcionalidades novas. Sem mudança de contrato de API
nem de schema, então não houve migração para acompanhar.

**Pós-deploy:** os 5 serviços `healthy`, `https://vitrocrm.cloud` em 200,
nenhum log nível 50 no backend nos primeiros minutos. A versão no rodapé da
sidebar só muda com o rebuild do frontend, que este deploy fez.

---

## 2026-09-19 — CRMLAB-25 + CRMLAB-26: conversa legível e imagem que se salva ✅

**CRMLAB-25 — fundo branco e quem falou.** A área rolável das mensagens virou a
única superfície branca do app (`--color-chat-bg`, hex literal: é papel, não
acompanha o tema do tenant). Header e composer continuam no bege do tema, o que
de quebra marca onde a conversa começa e termina.

O sintoma relatado ("está tudo a mesma coisa") não era falta de distinção no
código — `received` já usava `--color-surface` e `sent`, `--color-accent-200`.
É que as DUAS nascem de `color-mix(..., var(--color-bg))`: sobre o bege do tema
padrão as três superfícies (fundo, bolha do paciente, bolha da atendente) caíam
na mesma faixa de luminosidade. Os novos `--color-chat-received` e
`--color-chat-sent` misturam as mesmas cores base com BRANCO, e cada bolha
ganhou 1px de borda do par `-border`. Lado + cor + borda: bate o olho e se sabe
quem falou, em qualquer um dos temas.

**CRMLAB-26 — o ↓ agora salva de verdade.** O botão já existia no
`ImageLightbox` desde o CRMLAB-15, mas o `fileName` nunca era passado: o
`object URL` não carrega nome, então o arquivo caía em Downloads como o uuid do
blob, sem extensão — inútil para reenviar ou anexar. `fetchAuthenticatedBlob`
passou a devolver `{ blob, fileName }`, lendo o `Content-Disposition` que
`GET /media/:id` já mandava; `useAuthenticatedMedia` repassa o nome e o
`MessageBubble` entrega ao lightbox.

Detalhe que teria virado bug: sem nome, `download={undefined}` REMOVE o atributo
e o ↓ deixa de baixar — vira navegação para o blob. Agora o fallback é `"imagem"`
sem extensão, que o browser completa pelo tipo do arquivo. Teste dedicado para
isso.

**Arquivos.** `styles/tokens.css` (+5 tokens), `tailwind.config.js` (rampa
`chat`), `conversation/MessageBubble.tsx`, `pages/Attendance/ConversationPanel.tsx`,
`shared/ImageLightbox.tsx`, `api/client.ts`, `hooks/useAuthenticatedMedia.ts`.
Docs: `DESIGN_TOKENS.md` (papéis de cor + bolhas), `COMPONENTS.md`
(`MessageBubble`, `ImageLightbox`), `PAGES.md` §2.

**Verificação:** `npm run typecheck` verde nos 4 workspaces; frontend **1065
testes verdes** (4 novos: nome do arquivo no `Content-Disposition`, ausência
dele, download com nome sem fechar o lightbox, e o `download` que nunca some).

---

## 2026-09-19 — v1.10.0 em produção: CRMLAB-25 + CRMLAB-26 ✅

PR #18 mergeada em `main` com os 4 checks verdes, tag **v1.10.0** no merge
commit `f161721`, e `./scripts/deploy.sh` rodado em `/opt/crm-lab`. Antes disso
a mesma branch ficou em homologação (`hml-38412dd`) para validação do Michel.

Minor, não patch: duas funcionalidades novas (conversa em papel branco com
bolhas distintas; ↓ que salva a imagem com o nome original). Sem mudança de
contrato de API nem de schema — nenhuma migração acompanhou.

Vai junto nesta versão:

- **`fix(e2e)`** — o teste do emoji (`flow-15-onda8-atendimento.spec.ts`) fazia
  `getByText('bom dia👍 tudo bem')` solto, que casa com a bolha **e** com a
  prévia da conversa na coluna 1 — e, numa retentativa, com a mensagem que a
  tentativa anterior deixou no banco. Só passava quando a lista demorava a
  refetchar: flake desde a Onda 8, que escolheu esta PR para aparecer. Agora a
  asserção olha a última bolha dentro de `message-scroll`.
- **`chore`** — as skills de design (`.agents/skills/frontend-design` e
  `ui-ux-pro-max`) entraram no repositório; `.claude/skills/` guarda só os
  symlinks para elas.

**Pós-deploy:** os 5 serviços `healthy`, `https://vitrocrm.cloud` em 200,
nenhum log nível 50 no backend nos primeiros minutos. A versão no rodapé da
sidebar muda com o rebuild do frontend, que este deploy fez.

---

## CRMLAB-28 — Backup fora da VPS, cifrado, com alerta de falha ✅ 2026-09-19

`Agent-Infra-28`, branch `feature/CRMLAB-28-backup-offsite` → `hardening/onda-a`
(Onda A do epic CRMLAB-27). Ownership: `scripts/`, `docs/guides/DEPLOYMENT.md`.

O backup diário já funcionava, mas os dumps ficavam só no disco da própria VPS:
perder o servidor era perder o backup junto com o dado. A mídia
(`crm-lab-prod_media-data`) não entrava em backup nenhum, e uma falha do timer
era silenciosa.

**Entregue:**

- `scripts/backup-offsite.sh` (novo) — cifra os dumps do dia **e** um tar do
  volume de mídia e publica como assets de uma GitHub Release
  `backup-AAAA-MM-DD` em repositório privado. Retenção remota de 30 dias
  (contra 14 local), só depois de conferir que os assets chegaram não-vazios.
  Recusa rodar sem chave de cifragem configurada — dado de paciente não sai em
  claro. `BACKUP_OFFSITE_DRYRUN=1` ensaia sem tocar em GitHub nem Docker.
- `scripts/backup-alerta.sh` + `scripts/systemd/crm-lab-backup-alerta@.service`
  (novos) — `OnFailure=` do backup, com as últimas 20 linhas do journal. Canal
  plugável por `BACKUP_ALERT_CMD` / `BACKUP_ALERT_WEBHOOK`, porque o destino
  final (WhatsApp) ainda está pendente de decisão do Michel.
- `scripts/systemd/crm-lab-backup.service` — segundo `ExecStart=` (o local roda
  sempre primeiro) e o `OnFailure=`.
- `docs/guides/DEPLOYMENT.md` — "Backup e restore" reescrita, mais "Restore
  completo, do zero" em 6 passos. Numeração das seções §4/§6/§7 preservada, que
  `ARCHITECTURE.md` e `docker-compose.prod.yml` referenciam.

`backup-postgres.sh` não foi tocado.

**Correção pós-revisão de código (2026-09-19):**

- `scripts/backup-offsite.sh` (~linha 167) — o `gh release create || log "ja
  existia"` tratava QUALQUER falha do `create` (token expirado, rede, rate
  limit) como "release já existia", e o script seguia para o upload que
  falhava pela mesma causa raiz, mas o log mandava o plantão atrás do
  diagnóstico errado. Agora a existência da release é checada explicitamente
  com `gh release view` antes de tentar criar; se já existe, segue direto pro
  upload com log claro; se não existe e a criação falha, isso é propagado como
  falha real com o stderr do `gh` no log (sem `||` engolindo).
- `scripts/backup-alerta.sh` (~linha 68) — o escape manual de JSON só tratava
  `\`, `"` e newline; `\r`, tabs e sequências ANSI (comuns em saída de
  `journalctl` de serviço com progress bar/cor) quebravam o JSON e o webhook
  rejeitava o POST — falhando exatamente no cenário que o alerta existe pra
  cobrir. `jq` não é dependência do projeto (confirmado com grep em `scripts/`
  e nos `docker-compose*.yml` — as únicas ocorrências são o `--jq` embutido no
  próprio `gh`) e não está instalado neste ambiente, então a correção foi
  trocar o escape manual por uma versão completa que converte todo byte de
  controle ASCII < 0x20 para `\uXXXX`, em vez de adicionar `jq` como novo
  pré-requisito.

**Pendente, e só o Michel pode fazer:** criar o repositório privado de destino,
gerar a chave `age` (e guardar a privada fora da VPS), pôr as variáveis no
`.env` de produção, instalar as unidades e **fazer o primeiro restore de
verdade em homologação**. O RTO está `[PENDENTE]` na doc até essa medição.
Nada disto foi executado na VPS: o agente não tem acesso.

## Pedidos entre Agentes — de CRMLAB-28

- **Para CRMLAB-29 (`Agent-Kernel-29`):** o heartbeat do backup pode observar o
  resultado do envio externo sem reimplementá-lo. `backup-offsite.sh` sai 0 só
  depois de conferir que os assets chegaram não-vazios à release do dia, e o
  `crm-lab-backup.service` cobre os dois passos numa unidade só — então
  `systemctl show -p Result,ExecMainExitTimestamp crm-lab-backup.service` já
  responde "o backup completo (local + externo) deu certo hoje?". Não criei
  arquivo de heartbeat para não colidir com o seu.

---

## 2026-09-19 — CRMLAB-29: monitoramento e health honesto (Onda A) ✅

**Agente:** `Agent-Kernel-29` · branch `feature/CRMLAB-29-monitoramento-health` → `hardening/onda-a`

| Tarefa | Status |
|---|---|
| Health real do backend (`SELECT 1` + `PING`, 503 quando cai) | ✅ 2026-09-19 |
| Liveness separada para o healthcheck do container | ✅ 2026-09-19 |
| `deploy.sh` apontado para o health real | ✅ 2026-09-19 |
| Script de saúde dos containers / disco / reboot | ✅ 2026-09-19 |
| Notificador plugável por webhook | ✅ 2026-09-19 |
| Heartbeat do backup (mecanismo + doc do lado do kernel) | ✅ 2026-09-19 — falta a linha no `backup-postgres.sh` (pedido abaixo) |
| Uptime externo (conta em serviço) | ⛔ do Michel — decisão e cadastro humanos |

**O que estava errado.** Três sondas, três mentiras diferentes:
`https://vitrocrm.cloud/healthz` é `return 200` do próprio nginx e nunca tocou
o backend; `/health` pela internet devolvia o HTML da SPA com 200; e o
`/health` interno respondia `ok` sem olhar Postgres nem Redis. Consequência
medida: o `deploy.sh` declarava "no ar" com o backend morto.

**O que existe agora.** `GET /api/v1/health` (readiness, passa pelo proxy
`/api/`) faz `SELECT 1` no pool e `PING` no cache e responde **503 dizendo
qual dependência caiu**; `GET /health` e `/health/live` continuam triviais
(liveness), porque health que checa banco faz o orquestrador reiniciar o
backend em loop por uma queda que não é dele. Resultado memoizado por 5 s,
single-flight, timeout de 2 s por dependência, sem abrir transação, fora do
rate limit.

**Arquivos.** `backend/src/lib/health.ts` (novo), `backend/src/app.ts`,
`backend/tests/kernel/health.spec.ts` (novo, 9 testes),
`scripts/monitora-saude.sh` (novo), `scripts/lib/alerta.sh` (novo),
`scripts/systemd/crm-lab-monitor.{service,timer}` (novos), `scripts/deploy.sh`,
`nginx/frontend.conf` (**só** o bloco `location = /healthz`),
`docs/guides/MONITORING.md` (novo), `docs/guides/CONVENTIONS.md`.

**Verificação:** `npm run typecheck` verde nos 4 workspaces; `npm run
test:backend` verde; `bash -n` + `shellcheck -x` nos scripts novos. Caos real
(`docker stop` do Postgres) é de homologação, não daqui.

### Pedidos do Agent-Kernel-29

| De | Para | Pedido | Status |
|----|------|--------|--------|
| Agent-Kernel-29 | Agent-Infra-28 (CRMLAB-28) | **Heartbeat do backup** — `scripts/backup-postgres.sh` é seu. Duas linhas fecham o dead man's switch: `. "$(dirname "${BASH_SOURCE[0]}")/lib/alerta.sh"` no topo e `alerta_heartbeat backup-postgres` na última linha, **só no caminho de sucesso** (depois de `log "concluido"`). A função grava a marca datada em `/var/lib/crm-lab-monitor/` e, se `BACKUP_POSTGRES_HEARTBEAT_URL` estiver definida, faz o ping HTTP. Quem cobra a marca é o `monitora-saude.sh` (26 h). Enquanto a linha não existir, a verificação fica em silêncio de propósito. | ⬜ aberto |
| Agent-Kernel-29 | Agent-Infra-28 (CRMLAB-28) | **Seção no `DEPLOYMENT.md`** (arquivo seu nesta onda): um parágrafo em "operação" remetendo a `docs/guides/MONITORING.md`, e a correção das duas linhas que hoje mandam checar `/healthz` (§ de verificação pós-deploy, ~linhas 183-185) — a sonda honesta é `GET /api/v1/health`. | ⬜ aberto |
| Agent-Kernel-29 | Agent-Infra (compose) | **`healthcheck:` no serviço `backend`** do `docker-compose.prod.yml`, que hoje não tem nenhum: aponte para a **liveness** (`/health/live`), nunca para `/api/v1/health` — readiness no healthcheck do container faz uma queda do Postgres reiniciar o backend em loop. O compose não é do CRMLAB-29. | ⬜ aberto |
| Agent-Kernel-29 | Agent-Docs | `docs/ARCHITECTURE.md` (~linha 100) descreve a ordem de middlewares como `GET /health (público) → /api/v1/<módulos>`. Hoje são três sondas: `/health`, `/health/live` e `/api/v1/health`, todas antes do rate limit. Não editei por estar fora do ownership desta onda. | ⬜ aberto |
| Agent-Kernel-29 | Michel | **Número de WhatsApp / destino do alerta.** O notificador está pronto e plugável: o envio vai para `ALERT_WEBHOOK_URL` (+ `ALERT_WEBHOOK_TOKEN`), configurada em `/etc/crm-lab/monitor.env` na VPS. Sem a variável o monitor roda e registra tudo no journal, sem enviar nada — o card não ficou bloqueado por isso. Também falta a conta no serviço de uptime externo, que é o único capaz de cobrir "a VPS inteira sumiu". Opções comparadas em `MONITORING.md` §4. | ⬜ aberto |

### 2026-09-19 — Correções pós-revisão de código (PR #21)

| Achado | Correção |
|---|---|
| **Crítico.** `docker ps --filter health=unhealthy` / `status=exited` escaneavam o HOST INTEIRO, não só o projeto Compose do CRM Lab — homolog e prod rodam na mesma VPS como dois projetos separados (`crm-lab-prod`/`crm-lab-homolog`, ver `deploy.sh`), então um container quebrado em homolog disparava alerta genérico de "CRM Lab" e confundia quem está de plantão. | `scripts/monitora-saude.sh` agora exige `COMPOSE_PROJECT_NAME` (mesma variável que `deploy.sh` já usa com `docker compose -p`; normalmente vem do `.env` do ambiente) e filtra as duas chamadas de `docker ps` por `--filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME"`. O título do alerta agora leva `[nome-do-projeto]`. Documentado em `docs/guides/MONITORING.md` §3. |
| **Alto.** `registra()` engolia silenciosamente falha de `mkdir`/escrita no `STATE_DIR` (`\|\| true`), e a instalação do diretório dependia de um `sudo install -d` manual — se o diretório sumisse (rebuild de VPS, limpeza, passo pulado), toda execução de 5 em 5 min virava alerta `critical` novo (288/dia), em silêncio total. | (1) `scripts/systemd/crm-lab-monitor.service` ganhou `StateDirectory=crm-lab-monitor`: o systemd cria/gerencia `/var/lib/crm-lab-monitor` sozinho, sem passo manual. (2) `registra()` e o `mkdir -p` inicial agora logam com `logger -p daemon.err -t crm-lab-monitor` (+ `alerta_log`) quando não conseguem gravar/apagar a marca de estado — sem abortar a varredura, só tornando o problema visível no journal. Documentado em `docs/guides/MONITORING.md` §3. |
| Menor. `tr '\n' '; '` trunca o separador de 2 chars para 1 (`tr` ajusta SET2 ao tamanho de SET1) — nomes de containers saídos ficavam colados por `;` sem espaço. | Trocado por `paste -sd';' - \| sed 's/;/; /g'`. |
| Menor. `HEARTBEAT_DIR` (`lib/alerta.sh`) e `STATE_DIR` (`monitora-saude.sh`) eram variáveis independentes que só por acaso apontavam para o mesmo default. | Extraída variável compartilhada `CRM_LAB_MONITOR_STATE_DIR` (default em `lib/alerta.sh`); `HEARTBEAT_DIR` e `STATE_DIR` agora caem para ela por padrão — mudar o caminho de estado é uma variável só. |

**Pendências conhecidas, deixadas de propósito (fora de escopo desta correção):**
- Chamada dupla de `curl` no health check do `deploy.sh` (uma com `-f` para status, outra sem para o corpo do 503) — funciona, mas é redundante; não mexido por baixa severidade.
- Mensagem de erro do `deploy.sh` ainda diz "60s" no timeout do healthcheck pós-deploy, mas o loop é `30 × sleep 2` = na prática até 60s + tempo de cada request — texto desatualizado, sem risco funcional; não mexido para não tocar em código fora do escopo desta correção sem necessidade.

**Verificação:** `bash -n` verde nos 3 scripts alterados (`monitora-saude.sh`, `lib/alerta.sh`, `deploy.sh`, este último não modificado mas revalidado); `shellcheck` não disponível no ambiente local. Nenhum arquivo de `backend/` tocado, então `npm run typecheck`/`test:backend` não se aplicam a esta correção.

---

## 2026-09-19 — CRMLAB-20 (Onda A): teto de corpo do nginx ✅

`Agent-Infra-20`, branch `feature/CRMLAB-20-nginx-body-size`, worktree próprio.
Recorte: só `nginx/frontend.conf`, no `location /api/`. O bloco
`location = /healthz` é do CRMLAB-29 e não foi tocado.

`client_max_body_size 25m;` no `location /api/`. O vhost não definia a
diretiva, então valia o default de 1 MiB do nginx e o anexo acima de ~750 KB
(base64 infla ~33%) morria num 413 cru da borda, antes de o backend poder
responder o `MEDIA_TOO_LARGE` do catálogo. 25m espelha o
`express.json({ limit: '25mb' })` de `backend/src/app.ts`, que já cobre os
15 MiB por arquivo do `MediaService` — a borda passa a ser transporte, e o
teto de negócio volta a ser o do app.

Fica só no `/api/`: o resto do vhost serve estático e não recebe corpo. O
`location /ws` não precisa — handshake de WebSocket não tem corpo e os frames
não passam por `client_max_body_size`. O Caddy da borda também não precisa de
nada: o padrão dele é não limitar corpo de requisição (limite só existe com
`request_body max_size` explícito, que não está configurado). O Caddy mora na
VPS, fora do repo, e não foi tocado.

**Verificação:** `nginx -t` em container descartável
(`nginx:1.27-alpine`, template renderizado pelo `envsubst` do entrypoint
oficial, `API_UPSTREAM=http://127.0.0.1:3000`) — sintaxe ok. Não há teste
automatizado de nginx no projeto; o teste de comportamento (upload grande de
verdade) é em homologação, junto com os outros cards da Onda A.

---

## 2026-09-19 — CRMLAB-37: dependências vulneráveis + guarda de vulnerabilidade no CI ✅

`Agent-Deps-37`, Onda A (`hardening/onda-a`, epic CRMLAB-27). Ownership: `package.json` dos
workspaces, `package-lock.json`, `.github/`, `docs/guides/CONVENTIONS.md`.

**4 commits `[deps]`/`[infra]`:**

1. `bcryptjs` 2.4.3 → 3.0.3, `@types/bcryptjs` removido (tipos vêm no próprio pacote na 3.x).
   Formato de hash (`$2a$`/`$2b$`) inalterado, sem migração de dados. Backend 1100/1100 verde.
2. `jspdf` 2.5.2 → **4.2.1** (não `^3.0.2` como o card pedia) e `jspdf-autotable` 3.8.4 → 5.0.8.
   O advisory DB atual marca tudo `<=4.2.0` como critical (path traversal + injeção via
   AcroForm) — parar na 3.0.2 deixaria o job `security` (item 3 abaixo) vermelho na própria PR.
   Nenhuma mudança de código necessária; `npm audit --omit=dev` foi de 1 critical + 1 high para
   0/0. Detalhes completos no commit `4cf9cdb`.
3. `[infra]` `.github/dependabot.yml` novo: `npm` (raiz, semanal, patches agrupados, `xlsx`
   ignorado por ser instalado por URL fora do registry), `github-actions` (semanal), `docker`
   (`/backend`, `/frontend`, `/` — os três ficam sem PR até o CRMLAB-36/Onda B pinar as imagens
   base por digest; esperado, não é bug deste card).
4. `[infra]` `.github/workflows/ci.yml`: job novo `security` (`npm audit --omit=dev
   --audit-level=high`, falha só em high/critical) + trigger de `push`/`pull_request` ampliado
   para `hardening/**` (o CI **não rodava** em PR contra `hardening/onda-a` antes desta mudança
   — só contra `main` — o que teria deixado toda a Onda A sem CI nos PRs para a branch da onda;
   corrigido junto por ser `.github/` do meu ownership e bloquear a validação da própria PR
   deste card).

**Decisão que mudou de rumo em relação ao escopo original do card (D-136 em DECISIONS.md):** o
card pedia `google/osv-scanner-action` porque supunha que `npm audit` quebra com `400 Invalid
package tree` (o `xlsx` do frontend vem de URL/tarball da SheetJS, fora do registry). Testado
antes de implementar: **não reproduziu** — `npm audit --omit=dev --audit-level=high` roda limpo
neste ambiente (7 moderate, 0 high/critical hoje). Optei por usar `npm audit` direto (mais
simples, já comprovado funcionando, sem Action de terceiro nova) e documentei a suposição
falsificada + o plano B (trocar para `osv-scanner` se o job começar a falhar por erro de
registry num ambiente de CI real, o que não pude testar aqui).

**Recomendação não executada (D-135 em DECISIONS.md):** troca de `exceljs` (traz `unzipper`
0.10.14 antigo) por `xlsx` avaliada e **não feita** — uso único e pequeno
(`backend/src/lib/lis-spreadsheet.ts`), mas é parser financeiro do LIS com histórico de bugs de
data/soma (D-110/D-078/D-124); sem urgência de segurança (vulnerabilidade atual é moderate, não
high/critical) para justificar reescrever sem card e suíte de regressão dedicados. Estimativa
registrada em DECISIONS.md: 0,5–1 dia, card futuro fora da Onda A.

**Verificação:** `npm run typecheck` verde nos 4 workspaces; `npm run lint` limpo; backend
**1100/1100**; frontend **1065/1065** (nenhum código de produto tocado nesta parte do card —
só `.github/`, `docs/DECISIONS.md`, `docs/guides/CONVENTIONS.md`, `docs/STATUS.md`). Sintaxe do
`ci.yml`/`dependabot.yml` validada com `yaml.safe_load`.

---

## 2026-09-19 — v1.11.0 mergeada em `main`: Onda A do hardening (CRMLAB-27) ✅

PR #24 (`hardening/onda-a` → `main`) mergeada com os 5 checks do CI verdes. Onda inteira
passou por revisão de código (`/code-review`) card a card antes do merge na branch da onda,
com achados reais corrigidos (diagnóstico mascarado de falha no `gh release create` e JSON
inválido no alerta do CRMLAB-28; escopo de `docker ps` batendo prod/homolog e falha de estado
silenciosa no CRMLAB-29) e uma colisão de numeração de decisão entre CRMLAB-30 e CRMLAB-37
(D-135/D-136 escolhidos independentemente pelos dois — CRMLAB-30 renumerado para D-137/D-138).

Vai junto nesta versão:

- **CRMLAB-20** — `client_max_body_size 25m` no `/api/` do nginx.
- **CRMLAB-28** — backup cifrado fora da VPS (GitHub Releases), alerta de falha, doc de restore.
- **CRMLAB-29** — health real (`/api/v1/health` checa Postgres+Redis), liveness separada,
  monitor de containers/disco com notificador plugável.
- **CRMLAB-30** — `pool.on('error')` + timeouts de sessão, `unhandledRejection`/`uncaughtException`
  reusando o shutdown do SIGTERM, timeout de `fetch` para Evolution/Meta.
- **CRMLAB-37** — `jspdf`/`bcryptjs` atualizados, Dependabot, job `security` no CI.

Minor, não patch: múltiplas funcionalidades novas de infraestrutura/observabilidade. Sem
mudança de contrato de API nem de schema — nenhuma migração acompanha.

**Pós-deploy (2026-09-19, ./scripts/deploy.sh a partir de `/opt/crm-lab`):** os 5 serviços
`healthy`, `https://vitrocrm.cloud` em 200, `https://vitrocrm.cloud/api/v1/health` (CRMLAB-29,
primeira vez com sonda honesta na borda) também em 200, nenhum log nível 50+ no backend no
primeiro minuto. `docs/superpowers/plans/2026-09-19-hardening-pos-auditoria.md` tem o passo a
passo de rollback (`IMAGE_TAG=<sha-anterior>`) se algo aparecer depois.

---

## 2026-09-20 — CRMLAB-36: imagens publicadas no GHCR, `mem_limit`/`ulimit`/tuning, digest pinning ✅ (parcial — pendências manuais na VPS)

Worktree próprio (`crm-lab-wt-36`), branch `feature/CRMLAB-36-infra-vps`.

- **CI publica no GHCR** (`.github/workflows/ci.yml`, job `docker`): só em `push` para `main`
  (nunca em PR). `crm-lab-backend` ganha 3 tags no mesmo digest (`:<sha>`, `:hml-<sha>`,
  `:latest` — imagem única serve os dois ambientes, D-141). `crm-lab-frontend` é buildado e
  publicado DUAS vezes (`:<sha>` produção, `:hml-<sha>` homologação com
  `VITE_APP_ENV=homologacao`) porque a variável é build-time e fica inlinada no bundle.
- **`scripts/deploy.sh`**: troca `dc build` por `dc pull` quando `IMAGE_REGISTRY` está definido
  no `.env` do ambiente; sem a variável, cai no fallback documentado (build local, mesmo
  comportamento de antes). Depois do `up -d`, roda `docker image prune -af --filter
  'until=336h'` e `docker builder prune -f --filter 'until=168h'` (best-effort — falha aqui não
  aborta o deploy; nunca atinge volume nem a tag em uso).
- **`docker-compose.prod.yml`**: `mem_limit` em todos os serviços (postgres 1536m · redis 256m
  · backend 512m · frontend 64m · evolution 768m · migrate 256m — soma < 6 GB pros dois
  ambientes). Redis com `--maxmemory 200mb --maxmemory-policy allkeys-lru` (sem teto antes,
  `noeviction` era o que derrubava o rate limit em 500 global — CRMLAB-34). Backend com
  `ulimits.nofile` 65536. Postgres com `shared_buffers=512MB`,
  `effective_cache_size=2GB`, `log_min_duration_statement=1000`. Imagens de `postgres`/`redis`
  pinadas por digest. `image:` de `migrate`/`backend`/`frontend` ganham prefixo
  `${IMAGE_REGISTRY:-}` (vazio = comportamento local de sempre); `build:` continua no arquivo
  como fallback documentado, não é mais o caminho normal.
- **Digest pinning** (`backend/Dockerfile`, `frontend/Dockerfile`): `node:22-alpine` e
  `nginx:1.27-alpine` via `ARG` com `@sha256:...` resolvido em 20/09/2026 (`docker inspect
  RepoDigests`). Dependabot (`docker`, já configurado no CRMLAB-37) atualiza o digest quando a
  Alpine soltar patch novo.
- **`evolution: user: "1000:1000"`** avaliado e **não aplicado** — D-140 em
  `docs/DECISIONS.md`: imagem de terceiro, sem como validar da CI se o volume de sessão aceita
  rodar sem root. Só ganhou `mem_limit`.
- **Docs atualizados no mesmo commit** (Regra Zero): `docs/guides/DEPLOYMENT.md` §1 (tabela do
  job `docker`), §2, §4 (comandos com `pull`) e §7 (reescrito — "publicação em registry" saiu
  da lista de pendências, entrou o que realmente falta); `docs/guides/ENVIRONMENTS.md` §6
  (molde de `.env` com `IMAGE_REGISTRY`) e §7 (custo, reescrito).

**Pendências que exigem ação manual na VPS (fora do alcance de um PR) — ver
`docs/guides/DEPLOYMENT.md` §7 para o mesmo texto:**

1. Definir `IMAGE_REGISTRY=ghcr.io/<owner>/` no `.env` de `/opt/crm-lab` e
   `/opt/crm-lab-homolog` — sem isso `deploy.sh` continua no fallback de build local (não quebra
   nada, só não ganha o benefício do card até alguém editar o `.env`).
2. Conferir que o pacote GHCR (`crm-lab-backend`/`crm-lab-frontend`) fica acessível para o
   usuário `deploy` puxar da VPS (visibilidade do pacote no GitHub — por padrão pacote de repo
   privado herda a visibilidade do repo, mas vale conferir depois do primeiro push em `main`).
3. Reboot pendente (`/var/run/reboot-required`, kernel 7.0.0-31) — agendar fora do horário do
   laboratório, depois do backup das 03:10 UTC. **Não fiz isso nem vou fazer por script** — é
   SSH real na VPS, fora do escopo desta sessão.
4. Validar `evolution: user: "1000:1000"` em homologação antes de cogitar produção (D-140).
5. `sudo NOPASSWD: ALL` do usuário `deploy` (item 7 do card, "menor") — não mexido; é mudança
   de política de acesso da VPS, não teve linha de código associada neste PR.

**Verificação:** `npm run typecheck` verde nos 4 workspaces. YAML de `.github/workflows/ci.yml`
validado com `yaml.safe_load`; `docker-compose.prod.yml` validado com `docker compose config`
(env obrigatórias stubadas). `bash -n scripts/deploy.sh` limpo. `backend/Dockerfile` buildado
localmente até o stage `deps` para confirmar que o `ARG` de digest antes do primeiro `FROM`
funciona nas três ocorrências do arquivo. Sem teste automatizado novo: mudança é
infra/YAML/shell, sem código TS testável por unidade — os testes existentes (backend/frontend)
não foram tocados e continuam cobertos pelo CI da própria PR.

---

## 2026-09-20 — CRMLAB-34: rate limit e lockout de login atômicos (`INCR`) ✅

`CacheService` ganha `incr(key, ttlSeconds)` — incremento atômico com `EXPIRE` só na 1ª chamada
(janela fixa), implementado como script Lua num único round-trip no `RedisCache` e sem `await`
no meio no `MemoryCache` (atômico mesmo sob `Promise.all` real). Substitui o `get`→calcula→`set`
antigo do rate-limit (`rate-limit.ts`) e do contador de falha de login (`auth.service.ts`), que
era um TOCTOU clássico: rajada concorrente lia o mesmo estado e furava o limite/lockout.

- `rate-limit.ts`: janela FIXA por índice de tempo (`Math.floor(at/windowMs)` na própria chave),
  um único `INCR` decide se cabe. Headers dobrados: mantém `X-RateLimit-*` (contrato existente)
  e acrescenta `RateLimit-Limit/Remaining/Reset` (draft IETF, `Reset` em delta-segundos — os
  dois convivem, ver D-139).
- `auth.service.ts`: lockout de login (`login-failures:{email}:{ip}`, mantida a chave existente)
  agora via `incr`; ganhou `DEL` no sucesso (não existia antes).
- **Redis fora do ar em runtime** (D-139, distinto do fail-closed de boot do D-058, intocado):
  rota autenticada fail-**open** (loga `cache.unavailable` com throttle de 30s e deixa passar —
  o JWT já protege); rota pública (`/auth/login`, `/auth/refresh`, `/webhooks/*`) fail-**closed**
  com **503 `SERVICE_UNAVAILABLE`** (código novo em `shared/types/api.types.ts` +
  `docs/api/API_ERRORS.md`), nunca mais `INTERNAL_ERROR` genérico.
- Testes novos: concorrência real via `Promise.all` (50 requisições contra limite 10 → exatamente
  10 passam; 100 `incr` paralelos → 1..100 sem perda; 20 senhas erradas em paralelo não furam o
  lockout de 5), fail-open/fail-closed com cache mockado lançando erro (rota genérica 200 vs.
  `/auth/login`/`/auth/refresh` 503).

**Verificação:** `npm run typecheck` verde nos 4 workspaces; `npm run test:backend` **1134/1134**
(1100 da baseline + 34 novos/ajustados: `tests/kernel/cache.spec.ts`,
`tests/kernel/rate-limit.spec.ts`, `tests/auth/login.spec.ts`, `tests/kernel/health.spec.ts`
ajustado ao novo método `incr` do `CacheService`).

**Não fez:** ajuste de infra do Redis (`maxmemory`) — é CRMLAB-36, fora de escopo aqui.

**Arquivos:** `backend/src/lib/cache.ts`, `backend/src/http/middleware/rate-limit.ts`,
`backend/src/services/auth.service.ts`, `backend/src/app.ts`, `shared/types/api.types.ts`,
`backend/src/http/errors.ts`, `docs/api/API_ERRORS.md`, `docs/DECISIONS.md` (D-139).

---

## 2026-09-20 — CRMLAB-32: refresh em cookie httpOnly, access token só em memória, CSP Report-Only ✅

Worktree próprio (`crm-lab-wt-32`), branch `feature/CRMLAB-32-cookie-httponly-csp`. Achado de
severidade Alta da auditoria de segurança (D-142 em `docs/DECISIONS.md` tem o detalhe completo).

- **Backend** (`backend/src/controllers/auth.routes.ts`, `backend/src/services/auth.service.ts`,
  `backend/package.json` +`cookie-parser`): `/auth/login` e `/auth/refresh` gravam
  `Set-Cookie: crm_refresh=...; HttpOnly; Secure (só produção); SameSite=Strict;
  Path=/api/v1/auth`. Corpo JSON só com o access token. `/auth/refresh` lê o cookie primeiro
  (fallback depreciado no corpo, remoção 2026-10-04) e exige
  `X-Requested-With: crm-lab`. `/auth/logout` limpa o cookie (`Max-Age=0`) além de revogar a
  família. `cookie-parser` montado só no router de auth.
- **Frontend** (`frontend/src/stores/auth.store.ts`, `frontend/src/api/client.ts`,
  `frontend/src/hooks/useSession.ts`, `frontend/src/App.tsx`): `tokens` sai do `persist`
  (localStorage só guarda `user`/`tenant`/`theme`); access token vive em memória. Nova
  `useSessionBootstrap()` chama `POST /auth/refresh` (cookie vai sozinho) antes do router
  renderizar — o `App` fica em branco no instante do bootstrap, sem piscar `/login`.
- **nginx** (`nginx/frontend.conf`): `Content-Security-Policy-Report-Only` (default-src 'self'
  etc — ver arquivo) e `Permissions-Policy`. Report-Only de propósito: promover para enforce
  depois de ~1 semana observando homologação sem violação inesperada.
- **Docs atualizados no mesmo commit** (Regra Zero): `docs/api/API_CONTRACTS.md` §1 (contrato
  novo de login/refresh/logout), `docs/contracts/FRONTEND_BACKEND.md` ("Autenticação"),
  `shared/types/auth.types.ts` (`LoginResponse`/`RefreshResponse` sem `refreshToken`,
  `RefreshRequest.refreshToken` opcional e depreciado).

**NÃO tocado:** `frontend/src/api/ws.ts` (WebSocket) — é o CRMLAB-33, que depende deste card.
CORS geral (`app.ts`) continua `credentials: false`.

**Testes:** `backend/tests/auth/login.spec.ts` e `refresh.spec.ts` reescritos para o fluxo de
cookie (Set-Cookie com as flags certas, refresh sem cookie → 401, refresh com cookie → access +
cookie novos, logout limpa o cookie, fallback depreciado no corpo, header
`X-Requested-With` obrigatório). `frontend/src/api/client.spec.ts`,
`frontend/src/stores/auth.store.spec.ts` e specs que injetavam `tokens.refreshToken` direto no
store (`Login.spec.tsx`, `guards.spec.tsx`, `Sidebar.spec.tsx`, `Attendance.spec.tsx`,
`InternalChat.spec.tsx`) ajustados para o novo shape sem refresh no frontend.
`npm run typecheck` e `npm run test:backend`/`test:frontend` verdes (ver relatório do card no
Jira para o resultado exato desta rodada).

**Correção pós-CI (mesmo dia): E2E quebrava 76/123 specs.** O PR abriu com `test:backend`/
`test:frontend` verdes mas nenhuma rodada de E2E local — o job `e2e` do CI pegou uma regressão
real: todo `page.goto` para rota autenticada caía em `/login`. Causa: `VITE_API_URL` absoluto em
dev/E2E (`http://localhost:3000/...`) fazia o browser chamar a API numa origin diferente da SPA
(porta 5173 vs 3000) — cookie `HttpOnly` do refresh não atravessa origin diferente, então
`useSessionBootstrap` tomava 401 sempre. D-143 em `docs/DECISIONS.md` tem o detalhe; correção:
proxy do Vite (`frontend/vite.config.ts`) + `VITE_API_URL`/`VITE_WS_URL` relativos em
`frontend/.env.example` e no job `e2e` do CI, igualando dev/E2E a produção (D-051). CORS também
ganhou `X-Requested-With` em `allowedHeaders` (defensivo — não era o que quebrava o E2E, mas
faltava para qualquer cliente cross-origin genuíno chegar em `/auth/refresh`).

---

## 2026-09-20 — CRMLAB-31: allow-list de MIME, sniff de magic bytes, `attachment` para não-imagem, teto de 1 MB nos webhooks públicos ✅

Worktree próprio (`crm-lab-wt-31`), branch `feature/CRMLAB-31-hardening-midia`.

- **Allow-list + sniff** (`shared/types/media.types.ts` `ALLOWED_MEDIA_MIME_TYPES` — fonte
  única; `backend/src/services/media.service.ts` `resolveStoredMimeType`): MIME fora da lista
  vira `application/octet-stream` na gravação (`storeOutbound`/`storeInbound`). Para
  `image/*`/`audio/*`/`application/pdf`, `file-type` confere magic bytes contra o declarado —
  divergência POSITIVA também rebaixa para `application/octet-stream`; formato sem assinatura
  reconhecível (`audio/amr`) ou buffer curto demais mantém o declarado (inconclusivo ≠
  divergência provada). `text/html`/`image/svg+xml` (vetor de XSS do card) ficam fora da
  allow-list de propósito.
- **`GET /media/:id`** (`backend/src/controllers/media.routes.ts`): `Content-Disposition:
  attachment` para tudo que não é `image/*`/`audio/*` (era sempre `inline`) +
  `X-Content-Type-Options: nosniff`.
- **Webhook público** (`backend/src/app.ts`): `/webhooks/whatsapp*` (Meta, sem HMAC verificado
  antes do parse) ganhou `express.json({ limit: '1mb' })` próprio, registrado antes do parser
  geral de 25mb; `/webhooks/evolution/*` (mídia base64, rede interna) e demais rotas seguem em
  25mb.
- **Frontend** (`frontend/src/components/conversation/MessageBubble.tsx`): anexo não-imagem/
  não-áudio para de usar `<a href="/api/v1/media/:id">` cru (dava 401 JSON — a rota exige
  Bearer) e passa por `useAuthenticatedMedia` (blob URL); PDF abre em nova aba, o resto força
  download.
- **Docs atualizados no mesmo commit** (Regra Zero): `docs/api/API_CONTRACTS.md` §2d
  ("Hardening de mídia"), `docs/architecture/SECURITY.md` ("Teto de corpo por rota").

**Testes:** `backend/src/services/media.service.spec.ts` (novo, `resolveStoredMimeType`),
`backend/tests/webhooks/evolution-webhook-media.spec.ts` (documento `text/html` disfarçado →
gravado e servido como `application/octet-stream` + `attachment`),
`frontend/src/components/conversation/MessageBubble.spec.tsx` (PDF abre, doc baixa). Suíte
completa: `npm run typecheck` verde nos 4 workspaces; backend **1131/1131**.

---

## 2026-09-20 — v1.12.0 mergeada em `main`: Onda B do hardening (CRMLAB-27) ✅

Quatro cards da Onda B (`label = onda-b`) mergeados em `main` via PR, todos com CI verde
(typecheck/lint/testes, build de imagens, npm audit e E2E) antes do merge:

- **CRMLAB-31** (#43) — allow-list de MIME + sniff de magic bytes, `Content-Disposition:
  attachment` para não-imagem, teto de 1 MB nos webhooks públicos.
- **CRMLAB-32** (#44) — refresh token em cookie httpOnly, access token só em memória, CSP
  Report-Only na SPA (D-142/D-143 em `docs/DECISIONS.md`).
- **CRMLAB-34** (#45) — rate limit e lockout de login atômicos via `INCR`, fail-open/fail-closed
  quando o Redis cai em runtime (D-139).
- **CRMLAB-36** (#46) — CI publica imagens no GHCR, `mem_limit`/`ulimit`/tuning no compose de
  produção, imagens base pinadas por digest (D-140/D-141).

**Achado real durante o fechamento, não no card:** o PR do CRMLAB-32 abriu com testes de
unidade verdes mas nenhuma rodada de E2E local; o CI pegou que 76/123 specs quebravam porque
`VITE_API_URL` absoluto em dev/E2E tirava o cookie httpOnly do refresh do same-origin — todo
`page.goto` para rota autenticada caía em `/login`. Corrigido no mesmo PR (D-143): proxy do
Vite para `/api`/`/ws`, igualando dev/E2E à produção (que já usa nginx para isso, D-051).
Cada um dos quatro PRs também precisou de um segundo (às vezes terceiro) merge de `main` para
resolver conflito textual em `docs/STATUS.md`/`docs/DECISIONS.md` — os cards foram
desenvolvidos em paralelo em worktrees isolados e cada um só via o `main` de quando começou;
sem decisão de numeração colidindo de verdade (D-139 ficou com CRMLAB-34, D-142/D-143 com
CRMLAB-32, D-140/D-141 com CRMLAB-36 — nenhum número repetido no `main` final).

**CRMLAB-33** (WebSocket: token fora da URL) **não** é desta onda — label `onda-c`, segue em
"Discussão", sem escopo fechado.

Minor, não patch: segurança/infra novas, sem quebra de contrato — `RefreshRequest.refreshToken`
no corpo continua aceito como fallback depreciado (remoção 2026-10-04).

**Pendências manuais na VPS que a Onda B NÃO resolve** (fora do alcance de qualquer PR, `docs/
guides/DEPLOYMENT.md` §7 tem o mesmo texto):
1. Definir `IMAGE_REGISTRY=ghcr.io/<owner>/` no `.env` de `/opt/crm-lab` e
   `/opt/crm-lab-homolog` (sem isso `deploy.sh` usa o fallback de build local).
2. Conferir que o pacote GHCR fica acessível para o usuário `deploy` puxar da VPS.
3. Reboot pendente da VPS (`/var/run/reboot-required`, kernel 7.0.0-31) — agendar fora do
   horário do laboratório.
4. Validar `evolution: user: "1000:1000"` em homologação antes de produção (D-140) — não
   aplicado nesta onda.

**Achado no deploy de homologação (mesmo dia): CSP/X-Frame-Options nunca chegavam no browser.**
`./scripts/deploy.sh` em `/opt/crm-lab-homolog` subiu os 5 serviços saudáveis, mas `curl -I` na
raiz não trazia NENHUM dos 5 headers de segurança do `nginx/frontend.conf` — nem os que já
existiam desde a Onda 5 (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`), nem os
novos do CRMLAB-32 (CSP, `Permissions-Policy`). Causa: pegadinha do nginx (D-144) —
`location = /index.html` e `location /assets/` já tinham `add_header` próprio (Cache-Control)
desde a Onda 5, e isso zera a herança de QUALQUER `add_header` do `server{}` pai. `/` sempre cai
em `/index.html` via `try_files`, então a resposta real nunca teve proteção nenhuma — bug
antigo, só ficou visível porque o CRMLAB-32 foi o primeiro a colocar algo crítico
(CSP/clickjacking) nesse `add_header` do nível de cima. Corrigido em `nginx/frontend.conf`
(D-144): os 5 headers repetidos nas duas locations que precisam. Validado com `nginx -t` +
container real + `curl -I` mostrando os 5 headers na resposta de `/`. **Redeploy de
homologação necessário** para levar a correção (feito na sequência desta mesma sessão).

**Pós-deploy (2026-09-20, `./scripts/deploy.sh` a partir de `/opt/crm-lab`):** correção do
nginx virou patch **v1.12.1** (a tag `v1.12.0` ficou parada no commit de antes da correção — o
script de deploy exige tag exata igual à versão do `package.json`, então retag não fazia
sentido; patch novo é o caminho normal). Homologação e produção seguem o mesmo binário desde
`d80e544`. Os 5 serviços `healthy` em produção; `https://vitrocrm.cloud` em 200;
`https://vitrocrm.cloud/api/v1/health` em 200; os 5 headers de segurança (D-144) confirmados
com `curl -I` tanto em `127.0.0.1:8080` quanto no domínio público. Nenhuma migração nova nesta
onda — schema intocado.

---

## 2026-09-20 — CRMLAB-38: higiene de banco e observabilidade ✅

Worktree próprio (`crm-lab-wt-38`), branch `feature/CRMLAB-38-db-higiene-observabilidade`.
Onda C do épico de hardening (CRMLAB-27). Seis itens, todos de defesa em profundidade — nenhum
corrige falha explorada.

- **Role de login sem superuser** (migração `020_crm_login_role.sql`, D-145): `crm_login`
  (`NOSUPERUSER NOBYPASSRLS`, membro de `crm_app`) para a pool conectar. Nasce SEM senha de
  propósito — senha em migração versionada é senha vazada no git. **Pendência manual na VPS**
  (`ALTER ROLE ... PASSWORD` + trocar o usuário da `DATABASE_URL`), ver DEPLOYMENT.md §7.
- **Índice nas 15 FKs sem índice** (`021_fk_indexes.sql`, D-146). Sem `CONCURRENTLY`: o migrator
  roda cada arquivo em transação, e `CREATE INDEX CONCURRENTLY` não pode.
- **Lock de migração** (`migrator.ts`, D-147): `pg_advisory_xact_lock` dentro da transação de
  CADA migração, que relê `schema_migrations` já com o lock na mão.
- **Redact do logger ampliado** (D-148): `apikey`/`secret`/`webhookSecret`/`contentBase64`/
  `email`/`phone`, cada um também em `*.<campo>`. Corpo de erro do Evolution de 500 → 200 chars.
- **Anti-replay nos webhooks** (D-149): `sha256(rawBody)` no Redis por 10 min, por tenant.
- **`deploy.sh` exige CI verde no commit** (D-150), via `gh run list`; aborta se `gh` faltar ou
  não estiver autenticado, em vez de pular a checagem em silêncio.

**Dois achados durante o fechamento, não no card:**

1. **O lock de migração original travava a suíte inteira.** A primeira versão pedia o lock numa
   transação EXTERNA que envolvia o loop de migrações. O driver de PGlite serializa cada
   `query`/`transaction` numa fila de uma conexão só: a externa esperava o loop e o loop esperava
   a fila que a externa segurava — deadlock, `route-tenant-isolation.spec.ts` em timeout de 60 s
   com 148 testes pulados. Corrigido movendo o lock para dentro da transação de cada migração e
   relendo `schema_migrations` já com ele na mão — que, de quebra, é o que de fato IMPEDE a dupla
   aplicação (serializar sozinho não impedia: o segundo runner acordaria com a lista velha).
2. **A janela de timestamp da Meta descartaria mensagem legítima.** O card ganhou, além do
   anti-replay por hash, uma checagem que recusava payload da Meta com timestamp de mais de 5 min.
   Ela quebrou 12 testes de webhook (os fixtures usam epoch fixo de 2024) — e o teste estava
   certo: **a Meta retenta webhook falho por até 7 dias**, então recusar por idade descarta em
   silêncio toda reentrega depois de qualquer indisponibilidade maior que a janela. Removida antes
   do merge, com decisão do usuário; o anti-replay por hash + a UNIQUE de `messages.external_id`
   cobrem o caso. Guarda de regressão em `tests/webhooks/replay-guard.spec.ts`.

**Docs atualizados no mesmo commit** (Regra Zero, nenhum vinha do card): `docs/DECISIONS.md`
(D-145 a D-150, que o código já referenciava sem existirem), `docs/database/SCHEMA.md` (role
`crm_login`, índices de FK, lista de migrações até a 021) e `docs/guides/DEPLOYMENT.md` §7
(`gh auth login` e a troca da `DATABASE_URL` como ações que exigem acesso à VPS).

**Verificação (2026-09-20):** `npm run typecheck` verde nos 4 workspaces, `npm run lint` verde,
`npm run test:backend` verde (81 arquivos / 1169 testes) e `npm run test:frontend` verde
(75 arquivos / 1066 testes).

### Revisão independente do PR #48 (2026-09-21)

Quatro achados corrigidos no commit de revisão — guard de replay atômico (`incr`) e isento para
`CONNECTION_UPDATE` (D-156), `SET LOCAL statement_timeout` antes do advisory lock (D-157), e o
gate de CI do `deploy.sh` sem `--branch main` (correção anexada à D-150).

**PENDENTE — decisão do Michel, BLOQUEIA a pendência manual deste card:** a role `crm_login` foi
criada `NOBYPASSRLS`, e o cabeçalho de `002_row_level_security.sql` é explícito em dizer que
todo caminho `withoutTenant()` (login, `/platform/*`, `resolveWebhookTenant`, seeds) só funciona
porque roda como a role DONA das tabelas, que burla RLS. Trocar a `DATABASE_URL` para
`crm_login` como está derruba login e webhook inteiros: as policies comparam contra
`app.tenant_id`, que nesses caminhos nunca é setado, então a role veria ZERO linha. **Não trocar
a `DATABASE_URL` na VPS até isto ser resolvido.** Opções levantadas: (a) `crm_login` com
`BYPASSRLS` — mantém a exposição de hoje só nos caminhos sem tenant e ainda assim tira SUPERUSER
(DDL, DROP TABLE), que é o que o card veio fazer; (b) policies explícitas para os caminhos sem
tenant, mais trabalho e mais superfície; (c) manter a role só documentada e não trocar a
`DATABASE_URL` nesta onda.

**Não corrigido, de propósito:** `isReplay` marca o corpo como visto ANTES do processamento, e
um erro no meio faz a reentrega do canal ser descartada. Comportamento pré-existente e
deliberado — `safeHandle` já responde 200 em qualquer erro desde a Onda 5 ("o canal reentregaria
em loop"), então a guarda não introduziu perda nenhuma. Se um dia isso incomodar, é card
próprio, não conserto de revisão.

---

## 2026-09-20 — CRMLAB-33: WebSocket autentica por cookie httpOnly, heartbeat e limite por usuário ✅

Worktree próprio (`crm-lab-wt-33`), branch `feature/CRMLAB-33-websocket-cookie-auth`. Onda C do
épico de hardening (CRMLAB-27) — decisão de abordagem (Opção C do card: cookie httpOnly em vez
de token na URL) fechada com o usuário antes de codar, já que o CRMLAB-32 tornou essa opção a
mais simples.

- **Autenticação do handshake** (`backend/src/lib/ws-hub.ts`, `backend/src/lib/cookies.ts`
  novo): `/ws` não aceita mais `?token=<accessToken>` — autentica pelo cookie httpOnly
  `crm_refresh` (mesmo do CRMLAB-32), lido manualmente do header `Cookie` (upgrade de WS não
  passa por `cookie-parser`). Cookie ausente/inválido/expirado → handshake completa (101) e
  fecha IMEDIATAMENTE com `WS_CLOSE_UNAUTHORIZED` (4401) — um 4xx cru não seria observável pelo
  `WebSocket` do browser.
- **Origin verificado** (achado de segurança que não estava no card original, D-151): WebSocket
  não respeita Same-Origin Policy do jeito que `fetch` respeita — o servidor recusa (sem
  completar o handshake) qualquer upgrade cujo `Origin` não esteja em `env.corsOrigins`.
- **Cookie `Path` alarga de `/api/v1/auth` para `/`** (D-151): o handshake em `/ws` também
  precisa do cookie, e um cookie só aceita um `Path`.
- **Heartbeat**: servidor pinga a cada 30s (configurável, testável via `heartbeatIntervalMs`) e
  termina (`terminate()`) quem não respondeu `pong` até o ciclo seguinte.
- **Limite de 5 sockets por usuário**: o 6º fecha o mais antigo (mesmo usuário, `Set` preserva
  ordem de inserção).
- **Cliente** (`frontend/src/api/ws.ts`): sem `?token=` na URL; `onclose` com
  `WS_CLOSE_UNAUTHORIZED` chama `refreshAccessToken()` antes de reconectar; desiste depois de
  `maxAttempts` (default 8) e avisa por toast; pausa a reconexão (não conta tentativa) quando a
  aba fica oculta por mais de `visibilityHiddenPauseMs` (default 5 min), reconectando na hora
  quando ela volta a ficar visível.
- **Docs atualizados no mesmo commit** (Regra Zero): `docs/api/API_CONTRACTS.md`,
  `docs/contracts/FRONTEND_BACKEND.md` ("Real-time"), `docs/architecture/SECURITY.md`
  ("Autenticação"), `docs/guides/ENVIRONMENTS.md`. `shared/types/websocket.types.ts`
  (+`WS_CLOSE_UNAUTHORIZED`).

**Testes:** `backend/tests/kernel/ws-hub.spec.ts` reescrito para cookie+Origin (recusa sem
cookie, cookie inválido, Origin errado, aceita cookie válido, isolamento por tenant, limite de 5
sockets, heartbeat derrubando socket que não responde `pong` — via `autoPong: false` no cliente
`ws` de teste, que por padrão responde ping sozinho). `frontend/src/api/ws.spec.ts` com testes
novos de refresh em 4401, desistência após `maxAttempts`, e pausa por aba oculta.

**Verificação (2026-09-20):** `npm run typecheck` verde nos 4 workspaces, `npm run lint` verde,
`npm run test:backend` verde (79 arquivos / 1152 testes) e `npm run test:frontend` verde
(75 arquivos / 1070 testes).

### Revisão independente do PR #47 (2026-09-21)

Achados HIGH/MEDIUM corrigidos no commit de revisão:

- **Crash remoto sem autenticação** — o caminho de recusa 4401 completava o handshake e chamava
  `ws.close()` sem nenhum listener de `'error'`. `ws` reemite erro de protocolo do
  receiver/sender como `emit('error')`, e `EventEmitter` sem listener de `'error'` LANÇA: caía
  no `process.on('uncaughtException')` do `main.ts` e derrubava o backend. Qualquer cliente que
  alcance `/ws` chegava lá (Origin é header, forjável fora do browser).
- **WS pulava toda a revogação** que `/auth/refresh` faz — D-158.
- **Path do cookie alargado sem matar o antigo** — D-159. Vale para os dois cards.
- **Eviction virava tempestade de reconexão** — D-160.
- `attach()`/`close()`: o listener de `upgrade` agora é removido no `close()` e o timer de
  heartbeat é `unref()`ado.
- Frontend: `hiddenSince` já nasce marcado quando a aba abre escondida (ctrl+clique, restauração
  de sessão) — antes, essa aba queimava as 8 tentativas e mostrava "recarregue a página".

**Não corrigido, de propósito — vira card próprio:** com várias abas, o 4401 simultâneo faz cada
aba chamar `/auth/refresh` com o MESMO cookie; a primeira rotaciona, as outras apresentam token
já revogado e a detecção de reuso desloga todo mundo. `refreshInFlight` deduplica só dentro de
uma aba. É **pré-existente** — a mesma corrida já existe no caminho normal da API quando o
access token expira com várias abas abertas — e a correção (lock entre abas por
`BroadcastChannel`) não pertence a este card.

**Testes:** `backend/tests/kernel/ws-hub.spec.ts` 17/17 (3 novos: sessão morta fecha com 4401,
falha da checagem é fail-closed, socket já aberto cai na revalidação periódica);
`backend/tests/auth` 25/25; `frontend/src/api/ws.spec.ts` 19/19 (2 novos: aba que nasce oculta,
4409 não reconecta). Typecheck e lint verdes nos 4 workspaces.

---

## 2026-09-20 — CRMLAB-35: ciclo de vida de senha e sessão ✅

Worktree próprio (`crm-lab-wt-35`), branch `feature/CRMLAB-35-senha-e-sessao`. Onda C do épico
de hardening (CRMLAB-27).

- **`PATCH /users/me/password`** (`user.routes.ts` → `auth.service.changePassword`): valida a
  senha atual, aplica a política, revoga **todas** as famílias de refresh do usuário **menos a
  da sessão que fez a troca** (identificada pelo cookie `crm_refresh` que a requisição carrega)
  e grava `audit_log`.
- **Tela "Minha Conta"** (`/settings/account`, `pages/Settings/Account.tsx`): nome e e-mail em
  leitura + formulário de troca de senha. Aberta a TODOS os papéis de tenant — trocar a própria
  senha não é privilégio de admin.
- **Política de senha** (`lib/password-policy.ts`, D-153): mínimo 10 caracteres + lista curta de
  senhas triviais. Sem `zxcvbn` (≈800 KB de dicionários para uma tela só).
- **Teto absoluto de 30 dias por família** (`absolute_expires_at`, migração 022, D-154):
  gravado no login, carregado adiante em cada rotação, nunca reiniciado.
- **Desativar usuário derruba a sessão na hora** (D-154): `PATCH /users/:id` com
  `isActive: false` revoga todas as famílias na mesma transação. O access token de até 15 min já
  emitido continua valendo — janela aceita, sem denylist no Redis (YAGNI).
- **Limpeza de `refresh_tokens`** (D-155): `setInterval` de 24 h no boot, com `.unref()`,
  apagando expirado/revogado há mais de 7 dias. Best-effort: nunca derruba o processo.
- **`algorithms: ['HS256']` explícito** em `jwt.verify` (`lib/tokens.ts`).

**Dois bugs reais que só apareceram quando os testes do card foram escritos:**

1. **O teto absoluto andava para frente a cada rotação.** `absolute_expires_at` nasceu
   `TIMESTAMP` (naive), como as colunas vizinhas — mas é a primeira desta tabela que faz
   *round-trip*: é lida e regravada a cada refresh. O driver devolve `Date` interpretando o valor
   como hora **local** enquanto a escrita manda `toISOString()` em **UTC**, então o teto ganhava
   o equivalente ao fuso (3 h em UTC-3) por rotação. Uma sessão ativa empurraria o próprio teto
   indefinidamente — exatamente o que o card existe para impedir. Coluna passou a `TIMESTAMPTZ`.
2. **A troca de senha derrubava a própria sessão que a fez.** A detecção de roubo (D-015) trata
   qualquer refresh revogado que reapareça como reuso e derruba a família inteira. Com a
   revogação em massa da troca de senha, bastava o outro navegador tentar renovar — comportamento
   normal, não ataque — para a sessão preservada cair junto, tornando o "revoga todas MENOS a
   atual" inútil na prática. Resolvido com `revoked_reason` (`'rotated'` × `'security'`, D-154):
   só o reuso de token **rotacionado** dispara a detecção.

**Dívida anotada, fora do escopo:** `expires_at` e `revoked_at` têm o mesmo desvio de fuso na
comparação (3 h), sem efeito prático porque nunca são regravadas a partir do que foi lido.

**Fora do escopo por decisão do card:** recuperação de senha por e-mail (`forgot`/`reset`)
depende de provedor de envio, que o projeto não tem. Desmembrada em **CRMLAB-39**, no backlog,
como o próprio card autoriza.

**Testes novos:** `backend/tests/auth/change-password.spec.ts` (9), `backend/tests/auth/
session-lifecycle.spec.ts` (7), `frontend/src/pages/Settings/Account.spec.tsx` (9). Os três
critérios de aceite do card estão nomeados como tal nos specs.

**Verificação (2026-09-20):** `npm run typecheck` verde nos 4 workspaces, `npm run lint` verde,
`npm run test:backend` verde (81 arquivos / 1164 testes) e `npm run test:frontend` verde
(76 arquivos / 1079 testes).

### Revisão independente do PR #49 (2026-09-21)

Achados corrigidos no commit de revisão: cookie do path antigo (D-161, HIGH — mesmo achado do
PR #47), bcrypt fora da transação com compare-and-set (D-162, MEDIUM), auditoria no replay
pós-segurança e recusa de senha nova igual à atual (D-163), `DEFAULT` antes do `NOT NULL` na
022 e remoção do índice inútil (D-164).

**Não corrigido, de propósito:** (a) o refresh token da sessão que trocou a senha não é
rotacionado, então há uma corrida estreita com o interceptor de refresh do próprio cliente
(refresh conclui enquanto o PATCH está em voo → a sessão que trocou a senha cai em silêncio);
(b) `revokedReason` nunca devolve `null` apesar do tipo permitir, porque o `map()` colapsa
qualquer valor inesperado em `'rotated'` — hoje é inofensivo, já que todo chamador checa
`revokedAt` antes. Os dois são LOW e melhor resolvidos junto com CRMLAB-39.

**Testes:** `backend/tests` completo 1160/1160 (3 novos: senha igual à atual recusada pela API,
auditoria do replay pós-segurança, lápide do cookie no path antigo). Frontend 1079/1079.
Typecheck e lint verdes nos 4 workspaces.

### Merge da Onda C: `refreshSessionIsLive` passou a checar o teto absoluto

Achado no merge das duas branches da onda, não em nenhuma das revisões isoladas: o
`refreshSessionIsLive` do CRMLAB-33 (usado no handshake do WebSocket e na revalidação periódica)
repetia as checagens do `/auth/refresh` **de antes** do CRMLAB-35 — faltava o teto absoluto da
família (D-154). Uma família passada dos 30 dias teria o refresh recusado mas ainda abriria
WebSocket: o teto vazaria pelo `/ws`. Cada card estava certo sozinho; o buraco só existe na
soma. Corrigido no commit de merge.

---

## 2026-09-21 — v1.13.0 em produção: Onda C do hardening (CRMLAB-27) ✅

Três cards da Onda C (`label = onda-c`) mergeados em `main` via PR, todos com CI verde e, antes
disso, **revisão independente (`/code-review`) que achou defeito sério nos três**. A revisão foi
o passo que faltava no ritual: CI verde não pega nada do que segue abaixo.

- **CRMLAB-33** (#47) — WebSocket autenticado por cookie httpOnly, Origin verificado, heartbeat
  e teto de sockets por usuário (D-151, D-158, D-159, D-160).
- **CRMLAB-35** (#49) — troca da própria senha, teto absoluto de sessão, limpeza de
  `refresh_tokens` (D-152 a D-155, D-161 a D-164).
- **CRMLAB-38** (#48) — role sem superuser, índices de FK, lock de migração, redact ampliado,
  anti-replay e gate de CI no deploy (D-145 a D-150, D-156, D-157).

**O que a revisão pegou, e que teria ido para produção sem ela:**

1. **Crash remoto sem autenticação** (CRMLAB-33). O caminho de recusa 4401 completava o
   handshake e fechava o socket sem listener de `'error'`. `ws` reemite erro de protocolo como
   `emit('error')`, e `EventEmitter` sem esse listener LANÇA — caía no `uncaughtException` do
   `main.ts` e derrubava o backend inteiro. Qualquer cliente que alcance `/ws` chegava lá, já
   que `Origin` é header e é forjável fora do browser.
2. **Logout forçado de toda a base no deploy** (CRMLAB-33 e CRMLAB-35, o mesmo bug nos dois).
   O `Path` do cookie de refresh foi alargado de `/api/v1/auth` para `/` sem matar o cookie
   antigo. Quem já estivesse logado ficaria com dois `crm_refresh`; a rota leria eternamente o
   velho; a segunda renovação o reapresentaria revogado; a detecção de reuso derrubaria a
   família. Em loop, por 7 dias.
3. **WebSocket sem checagem de revogação** (CRMLAB-33). O handshake só conferia a assinatura do
   JWT. Um refresh revogado no logout abria realtime completo do tenant por até 7 dias — pior
   que os 15 min do esquema `?token=` que o card veio substituir.

**Achado que só existia na SOMA dos cards, invisível em qualquer revisão isolada:** o
`refreshSessionIsLive` (CRMLAB-33) repetia as checagens do `/auth/refresh` de ANTES do
CRMLAB-35, então faltava o teto absoluto da família (D-154). Uma família passada dos 30 dias
tinha o refresh recusado mas ainda abriria WebSocket — o teto vazaria pelo `/ws`. Cada card
estava certo sozinho. Corrigido no commit de merge do #49.

**Deploy (2026-09-21):** homologação e produção a partir de `origin/main`, tag `v1.13.0`,
`31419cd`. As 3 migrações (020, 021, 022) aplicadas nos dois ambientes. Build LOCAL nos dois
(~10 min cada) porque `IMAGE_REGISTRY` não está definido — e definir não adiantaria hoje, ver
CRMLAB-41. Produção validada: 5 serviços `healthy`, `https://vitrocrm.cloud` em 200,
`/api/v1/health` em 200 com `database` e `cache` up, os 5 headers de segurança presentes,
nenhum `uncaughtException` no log do backend.

**`gh` instalado na VPS nesta sessão.** O gate de CI do `deploy.sh` (D-150) estreou nesta onda e
exige `gh` autenticado na máquina que roda o script — que NÃO existia lá. O primeiro deploy
depois do merge abortaria para qualquer um que não lesse o `DEPLOYMENT.md` antes. Instalado
(`gh` 2.101.0) e autenticado como `brodbeck-michel` no usuário `deploy` (device flow, credencial
em texto plano em `~/.config/gh/hosts.yml` — o aviso do próprio `gh`).

**Ainda pendente, NÃO feito neste deploy:**
1. **Decisão da role `crm_login`** — criada `NOBYPASSRLS` nos dois ambientes. A `DATABASE_URL`
   **não** foi trocada, de propósito: como está, trocar derruba login e webhook (ver a seção da
   revisão do PR #48). Aguarda decisão do Michel.
2. `IMAGE_REGISTRY` nos dois `.env` — bloqueado pelo CRMLAB-41.
3. Reboot pendente da VPS (`/var/run/reboot-required`), agora também pelos pacotes que a
   instalação do `gh` atualizou.
4. `evolution: user: "1000:1000"` (D-140) — segue não aplicado.

**Validação funcional que falta e que só o Michel pode fazer** (a automatizada está toda verde):
entrar no sistema em dois navegadores e confirmar que ninguém foi deslogado pelo deploy — é o
risco nº 2 acima, o único que nenhuma checagem de fora consegue provar.

---

## 2026-09-21 — D-165: a role `crm_login` da Onda C estava inutilizável (CRMLAB-38)

Decisão que ficou pendente no fechamento da Onda C, resolvida por **medição** em vez de debate,
depois que o Michel confirmou que produção ainda não tem usuário (está prospectando o Lab Santé).

**O que foi medido**, no banco de homologação, com dados reais:

| role | contexto | `users` | `tenants` |
|---|---|---|---|
| dona (`crm`) | sem `app.tenant_id` | 5 | 3 |
| `crm_login` **NOBYPASSRLS** (como o 020 criou) | sem `app.tenant_id` | **0** | **0** |
| `crm_login` **BYPASSRLS** | sem `app.tenant_id` | 5 | 3 |
| `crm_app` via `SET LOCAL ROLE` + 1 tenant | com contexto | 3 de 5 | 1 de 3 |

A role criada pelo 020 enxergava zero linha em todo caminho `withoutTenant()`. Trocar a
`DATABASE_URL` para ela — que é o único ponto do card que entrega valor — derrubaria login e
webhook por completo. Com `BYPASSRLS`, os caminhos sem tenant voltam a funcionar e o isolamento
multitenant continua intacto, porque quem atende request com tenant é `crm_app`, que não tem
`BYPASSRLS`.

**O que sai mesmo assim, que era o objetivo do card:** o `SUPERUSER` — DDL, `DROP TABLE`, `COPY`
lendo arquivo do host, leitura de qualquer tabela do cluster, alteração de outras roles.

**O teste existia e afirmava o comportamento errado.** `migrator.spec.ts` tinha
`expect(rolbypassrls).toBe(false)` e passava verde. Não estava frouxo: estava certo sobre o
atributo e errado sobre o objetivo. Trocado, e acrescentado o teste que importa — `crm_login`
precisa ENXERGAR LINHA sem contexto de tenant. Verifiquei que ele falha com a role antiga
(`expected 0 to be greater than 0`), senão não protegeria nada. Mais um teste garantindo que
`crm_app` segue sem `BYPASSRLS`.

**Lição para o próximo card de permissão:** asserção sobre atributo de role não prova nada sobre
o comportamento que o atributo deveria produzir. O 020 foi escrito sem reler o cabeçalho do
`002_row_level_security.sql`, que já dizia em texto que os caminhos sem tenant só funcionam por
rodarem como a role dona.

---

## 2026-09-21 — Revisão retroativa das Ondas A e B (+ o que a soma das três ondas mostrou)

Pedido do Michel depois da Onda C: revisar tudo que foi feito nas ondas A, B e C, e corrigir. As
três ondas tinham passado só por CI; a revisão independente (`/code-review`, high) na Onda C
achou defeito sério nos três cards, então a retroativa era esperada — e confirmou. Cinco
revisões: PR #24 (Onda A inteira), #43, #44, #45, #46 (Onda B, um por card). Onda C já tinha
sido revisada branch a branch; o que faltava dela era o achado do merge (D-165).

**Corrigido nesta rodada, por severidade:**

| Achado | Onda | O que acontecia | Decisão |
|---|---|---|---|
| Recado de voz virava "Baixar anexo (doc)" | B (#43) | `audio/ogg; codecs=opus` — mimetype padrão do WhatsApp — falhava na allow-list por comparação de string. Todo áudio recebido rebaixado. | D-169 |
| Allow-list de mídia não valia na leitura | B (#43) | Linha legada com `image/svg+xml` seguia servida `inline` — o vetor de XSS do card, aberto para dado antigo. | D-169 |
| Bearer vazando para host externo | B (#43) | `attachmentUrl` absoluto de outro host passava pelo fetch autenticado. | D-169 |
| Rota pública fail-OPEN por troca de caixa | B (#45) | `/API/V1/AUTH/REFRESH` não era reconhecida como pública; com Redis fora, passava sem limite. | D-168 |
| Lockout de login era check-then-act | B (#45) | 100 tentativas paralelas passavam pela leitura antes de qualquer incremento. O teste do PR exigia o buraco. | D-168 |
| Duas abas = logout de todas | B (#44) | Bootstrap refresh em toda carga + detecção de reuso sem tolerância. | D-166 (CRMLAB-40) |
| `/api/v1/health` vazava host/porta/role | A (#24) | `error` cru do driver numa rota pública sem rate limit. | (código) |
| Backup de prod sobrescrito pelo de hml | A (#24) | Tag `backup-<dia>` sem namespace por ambiente; `--clobber` + retenção cruzada. | (código) |
| Alerta de backup sem contexto e em canal próprio | A (#24) | `journalctl` como `deploy` voltava vazio; webhook com variável e payload diferentes do monitor. | (código) |
| CSP com `connect-src wss:` | B (#44) | Abria para qualquer host wss:// — o canal de exfiltração que a CSP deveria pegar. | D-170 |
| `/healthz` zerando headers | B (#44) / CRMLAB-42 | Terceira location com `add_header` que a D-144 não cobriu. Agora é `include`. | D-170 |
| GHCR: nome da imagem + publicar com CI vermelho + cancelar run de main | B (#46) / CRMLAB-41 | Ver o card. | (código + docs) |
| Node sem `--max-old-space-size` sob `mem_limit` | B (#46) | OOM-kill (137) em vez de GC. | (código) |
| Redis `maxmemory` sem folga; Postgres `effective_cache_size` > cgroup, sem `shm_size` | B (#46) | Ver D-167 e compose. | D-167 |
| `deploy.sh`: `--short` variável, `IMAGE_REGISTRY` sem barra, `pull` sem fallback, mensagem "60s" | B (#46) / A (#24) | Ver script. | (código) |
| `refreshSessionIsLive` sem o teto absoluto | soma de C | Achado no merge, não em revisão isolada. | (v1.13.0) |
| `crm_login` NOBYPASSRLS inutilizável | C (#48) | 0 de 5 usuários visíveis. | D-165 (v1.13.1) |

**Ajuste de compose que a D-165 exige e ninguém tinha visto:** `migrate` recebia a MESMA
`DATABASE_URL` do `backend`. Trocar para `crm_login` quebraria a próxima migração (sem DDL).
Agora `migrate` lê `MIGRATE_DATABASE_URL` com fallback para `DATABASE_URL`. A troca da
`DATABASE_URL` nos dois ambientes só faz sentido **depois** deste PR subir — está descrita em
`DEPLOYMENT.md` §7.

**Registrado e NÃO corrigido, de propósito:** cookie com precedência sobre o corpo no
`/auth/refresh` durante a janela de depreciação (fecha em 2026-10-04 sozinho); `eval` em vez
de `defineCommand` no `incrEx` (custo desprezível no volume atual); stubs de cache duplicados em
três specs; `alive` morto em `useSessionBootstrap`. Todos LOW.

**Testes que afirmavam o comportamento errado — padrão que se repetiu:** `migrator.spec`
exigia `rolbypassrls: false` (D-165); `login.spec` exigia 20 × 401 na rajada paralela
(D-168); `MessageBubble.spec` exigia fetch autenticado para URL de outro host (D-169). Nos três,
o teste passava verde enquanto o comportamento estava quebrado. Lição para as próximas ondas:
asserção sobre atributo/chamada não substitui asserção sobre o EFEITO que se quer.

---

## 2026-09-21 — v1.14.0 em produção + pool rodando como `crm_login` nos dois ambientes ✅

**Deploy:** PR #51 (revisão retroativa das Ondas A e B) mergeado com CI verde, bump `v1.14.0`
(`3dca102`), homologação e produção a partir de `origin/main`. Build local nos dois (o
`IMAGE_REGISTRY` continua vazio — agora **pode** ser definido, ver CRMLAB-41). `postgres` e
`redis` foram recriados pelo compose novo (`shm_size`, `maxmemory 128mb`, `NODE_OPTIONS`).

**Troca da `DATABASE_URL` para `crm_login` — feita em hml e prod**, a pendência manual do
CRMLAB-38 que a D-145 tinha deixado inutilizável e a D-165 destravou. Passo a passo aplicado nos
dois ambientes: `ALTER ROLE crm_login WITH PASSWORD` (senha aleatória de 48 hex, só no `.env`);
`MIGRATE_DATABASE_URL` = URL antiga (role dona, para DDL); `DATABASE_URL` = `crm_login`;
`deploy.sh` para recriar `backend`/`migrate`. Backup do `.env` anterior em
`~deploy/env-backups/` (fora do repo — dentro dele o `deploy.sh` aborta por árvore suja, e foi o
que aconteceu na primeira tentativa em hml).

**Prova, medida nos dois bancos com a conexão real da pool** (`psql` com a `DATABASE_URL` nova):

| checagem | hml | prod |
|---|---|---|
| `current_user` | `crm_login` | `crm_login` |
| sem tenant: `users` / `tenants` visíveis (login, webhook) | 5 / 3 | 4 / 2 |
| `CREATE TABLE` | `permission denied for schema public` | idem |
| com tenant (`SET LOCAL ROLE crm_app`): `users` / `tenants` | 3 de 5 / 1 de 3 | 3 de 4 / 1 de 2 |
| `pg_stat_activity` da aplicação | `crm_login` | `crm_login` |

Ou seja: o que o CRMLAB-38 veio tirar (SUPERUSER/DDL) saiu; o que não podia mudar (RLS por
tenant) não mudou.

**Incidente durante a troca em produção — ~6 min de 502 na API (CRMLAB-43).** O `deploy.sh`
recriou só `backend`/`migrate` (únicos com env alterado); o backend nasceu com IP novo
(`172.18.0.5` → `.7`) e o nginx do `frontend`, que não foi recriado, seguiu com o IP antigo em
cache — 33 erros `upstream` no log, `502` em `/api/*` até o healthcheck do script desistir.
Corrigido com `docker compose restart frontend`; prod em 200 desde então. Causa:
`proxy_pass` com hostname literal resolve uma vez na carga e nunca mais; todos os deploys
anteriores mascararam isso porque backend e frontend eram recriados juntos. O `deploy.sh`
**detectou** (healthcheck real, CRMLAB-29) mas não corrigiu. Card aberto com as duas correções
(resolver dinâmico no nginx + restart do frontend no script). Sem usuário em produção, custo
zero; com o Santé no ar seriam 6 min de sistema fora.

**Estado em produção agora:** `https://vitrocrm.cloud` 200, `/api/v1/health` 200, `/healthz`
com os 5 headers, 5 serviços `healthy`, login respondendo `401 INVALID_CREDENTIALS` pelo caminho
`withoutTenant()` sob `crm_login`, nenhum `permission denied`/`uncaughtException` no backend.

**Cards fechados hoje:** CRMLAB-33, 35, 38 (Onda C), 40, 41, 42. **Abertos:** CRMLAB-39
(recuperação de senha, bloqueado por e-mail), CRMLAB-43 (nginx/upstream, novo).

**Pendências manuais que continuam:** reboot da VPS (`/var/run/reboot-required`); definir
`IMAGE_REGISTRY=ghcr.io/brodbeck-michel/crm-lab/` nos dois `.env` — agora funciona (CRMLAB-41),
mas vale esperar o primeiro CI em `main` publicar com o `needs` novo antes de ligar; validar
`evolution: user: "1000:1000"` (D-140).

---

## 2026-09-21 — CRMLAB-43: nginx com IP do backend em cache + reboot da VPS ✅

**Reboot da VPS feito** (pendência aberta desde a Onda A): kernel `7.0.0-31-generic` ativo,
`/var/run/reboot-required` sumiu, os 10 containers voltaram sozinhos (`restart: unless-stopped`)
e `healthy` em ~50 s, prod e hml em 200. Downtime de ~1 min, sem usuário em produção.

**CRMLAB-43** — o incidente de ~6 min de `502` durante a troca para `crm_login`. Correção em
duas camadas (D-171): `resolver 127.0.0.11 valid=10s` + variável no `proxy_pass` faz o nginx
re-resolver o nome; o `deploy.sh` reinicia o frontend quando só o backend foi recriado, e o
erro do healthcheck agora compara o IP do backend com o que o nginx está usando.

**Como foi verificado, antes de subir** — com upstream de teste num container, não no papel:

1. *URI íntegra:* `set $upstream_api ...; proxy_pass $upstream_api$request_uri;` entrega
   `/api/v1/health`, `/api/v1/conversations?page=2&q=ab%20c` e `/ws` exatamente como chegaram
   (query string e `%20` preservados). Sem o `$request_uri` explícito o backend receberia `/` —
   é a pegadinha de usar variável no `proxy_pass`, e era o risco real desta mudança.
2. *Re-resolução:* upstream trocado de `172.18.0.2` para `172.18.0.4` com o nginx **no ar**,
   sem restart → 200 em todas as sondagens de 5 em 5 s.
3. *Contraprova com a conf ANTIGA:* mesmo teste → `502`, com
   `upstream: "http://172.18.0.4:3000"` no log. Reprodução exata do incidente de produção.
4. SPA, `/healthz`, `/assets/*` e rota do react-router seguem 200 com os 5 headers.

---

## 2026-09-21 — v1.14.1 em produção: a correção do CRMLAB-43 no ar ✅

A `v1.14.1` estava mergeada, taggeada e com CI verde desde as 19:14 UTC, mas **não tinha sido
deployada** — produção seguia na `v1.14.0`. Ou seja: a correção do 502 estava no repositório e
não no servidor, e o próximo deploy que recriasse só o backend reproduziria o incidente que ela
existe para impedir. Deploy feito às 22:36 UTC com `./scripts/deploy.sh --sim` em `/opt/crm-lab`.

Migrações: nada a aplicar (23 já aplicadas). `backend` e `frontend` recriados, os outros três
containers intactos. 5 serviços `healthy`.

**Verificação em produção, depois do deploy:**

| checagem | resultado |
|---|---|
| bundle servido em `https://vitrocrm.cloud` | `v1.14.1` |
| `/api/v1/health` | 200, db 1 ms, cache 1 ms |
| `/api/v1/health?a=1&b=ab%20c` | 200 — query string e `%20` preservados |
| `/proposals` (rota do react-router) | 200 |
| `/healthz` | 200 com os 5 headers |
| login com credencial errada | 401 `INVALID_CREDENTIALS` |
| `resolver` + `proxy_pass $upstream_api$request_uri` na conf ativa | presentes em `/api/` e `/ws` |
| ocorrências de `upstream` no log do frontend | 0 |

**O critério de aceite do CRMLAB-43 ainda não foi exercitado.** Neste deploy a própria
`nginx/frontend.conf` mudou, então o `frontend` foi recriado junto com o `backend` — exatamente
o cenário que sempre mascarou o bug. A prova real é o próximo deploy que toque só uma variável
do backend: health 200 na primeira tentativa, sem restart manual. Card em "Pronto p/ Validação"
com essa ressalva registrada.

**Limpeza junto:** os 8 worktrees das ondas (todos limpos, branches já mergeadas) removidos, com
a pasta `crm-lab-worktrees/`; 25 branches locais apagadas. Sobram `main`,
`chore/crm-jira-mapa-status` (PR #15) e `chore/skills-ui-ux` — esta última com 1 commit que
nunca virou PR (`skills-lock.json` + `.gitignore` do `.agents/`), decidir se entra ou some.

**Pendências manuais que continuam:** `IMAGE_REGISTRY=ghcr.io/brodbeck-michel/crm-lab/` nos dois
`.env`; validar `evolution: user: "1000:1000"` (D-140).

---

## 2026-09-21 — Dependências em dia e o E2E parado por limite de gastos do GitHub ⛔

**Nove dos dez PRs seguros do Dependabot mergeados em `main`** (`03391b9`..`4b5b4b3`), depois de
triagem um a um. Nenhum deles vai para o servidor sem deploy — são dependências de CI e de
desenvolvimento. Produção segue na `v1.14.1`, intocada.

| PR | O que subiu |
|---|---|
| #25, #27, #28, #29, #32 | `actions/checkout` 4→7, `upload-artifact` 4→7, `setup-buildx` 3→4, `setup-node` 4→7, `build-push-action` 6→7 |
| #33 | grupo de 5 patches (dev) |
| #34 | `@tanstack/react-query` 5.102→5.103 |
| #35, #36 | `@types/supertest` 6→7, `@types/node` 22→26 |

Os cinco de Actions tocam o mesmo `ci.yml` e os de npm o mesmo `package-lock.json`, então o
merge foi **sequencial**, checando `mergeable` entre um e outro. O décimo (#38,
`@testing-library/jest-dom` 6→7) conflitou no lock depois dos quatro anteriores; pedimos
`@dependabot rebase` em vez de forçar, e o rebase saiu limpo.

**Não mergeados, com falha real de CI** (não é flake, é trabalho a fazer):

* **#42** `typescript` 5.9→7 — quebra typecheck, build e audit.
* **#37** `@vitejs/plugin-react` 4→6 — quebra typecheck e build.
* **#39** `express` 4→5 — typecheck e build passam, **E2E quebra**. O mais arriscado dos três:
  o Express 5 mudou tratamento de rota e de erro.

**Mergeáveis, guardados de propósito:** #40 (`react-router-dom` 6→7) e #41 (`dotenv` 16→18).
Os dois com CI inteiro verde, E2E incluído, mas são majors que mexem em runtime — passar por
homologação antes, não direto para `main`.

### ⛔ O E2E parou de rodar por limite de gastos (desde 2026-09-21 ~23:01 UTC)

O job `E2E (Playwright)` não **falha** — ele **não inicia**. Dura 2 s e o GitHub anota:
`The job was not started because recent account payments have failed or your spending limit
needs to be increased.` Vale para `main` e para todos os PRs.

Decisão do Michel em 21/09: **esperar virar o mês** (cota nova em 01/10/2026) em vez de
aumentar o limite.

**O que isso deixa em aberto, e que precisa ser refeito depois de 01/10:**

1. O CI da `main` em `4b5b4b3` passou em typecheck/lint/testes, build de produção e npm audit,
   mas **ficou sem o E2E**. As nove atualizações não foram validadas em conjunto de ponta a
   ponta. Evidência parcial, não negativa — mas não afirmar que está validado.
2. **#38 continua aberto**, rebasado e com os outros três jobs verdes. Só falta o E2E para
   mergear.
3. Enquanto durar, qualquer mudança de **código** (não só de dependência) entra sem a rede do
   E2E. Para mexer em regra de negócio, rodar a suíte localmente antes
   (`npm run test:e2e` com a stack Docker de pé).

**Outra pendência, sem relação com o acima:** a branch `chore/skills-ui-ux` tem 1 commit que
nunca virou PR (`skills-lock.json` + `.gitignore` do `.agents/`). Abrir PR ou apagar.

---

## PDF Executivo — redesenho (2026-09-22)

| Tarefa | Domínio | Status | Agente | Notas |
|--------|---------|--------|--------|-------|
| PDF Executivo em 4 páginas com identidade do tenant | ui | ✅ 2026-09-22 | Claude | `lib/pdf/brand.ts` (novo: cabeçalho/rodapé/seção/cartões/alertas/tabela, cor de `theme.accent`) + `lib/pdf/executive-report.ts` (reescrito) + `pages/Results.tsx`. Antes eram 4 `autoTable` crus sem marca. Typecheck e 1090 testes verdes. |

| PDFs de Comissões e Busca Ativa na mesma identidade | ui | ✅ 2026-09-22 | Claude | `lib/pdf/commission-report.ts` e `lib/pdf/active-search.ts` reescritos sobre `brand.ts`; `brand.ts` ganhou `tableContinuation` (a página 2 de tabela longa nascia SEM cabeçalho nos três PDFs); `lib/excel/commission-report.ts` ganhou largura de coluna. Referência: os relatórios do `orcamentos-sante-main`. Typecheck e 1090 testes verdes. |

### ✅ v1.15.0 em produção (2026-09-23)

**Deploy concluído**, antecipado do gatilho de 01/10 — o bloqueio real não era cota mensal
resetando, era **billing**: `crm-lab` é repositório privado, e o GitHub Free só dá 2.000
min/mês grátis de Actions para privados (público é ilimitado). A conta já estava em uso
medido (**$12.64** em setembro) sem cartão/spending limit cobrindo o excedente, e por isso
todo job vinha com `job was not started because recent account payments have failed`.

**Decisão tomada com o Michel:** tornar o repositório **público** para destravar o CI de
graça, em vez de esperar 01/10 ou cadastrar pagamento. Antes, conferido: nenhum `.env` real
(só `.env.example`) e nenhum segredo no histórico completo (`git log --all`). Consequência
que fica registrada: **o repo agora é público** — código, histórico e PRs visíveis. Se isso
deixar de ser aceitável, reverter para privado é uma linha (`gh repo edit --visibility
private`) e volta a valer a discussão de cota/self-hosted runner.

**Sequência do deploy:**

1. Repo tornado público → CI da `main` rodado manualmente (`workflow_dispatch`) no commit
   `e4a07ea` (mesmo commit da tag `v1.15.0`) → **verde**: typecheck/lint, npm audit, 123 E2E
   Playwright, build+push das imagens.
2. `ssh crm-vps` → `cd /opt/crm-lab` → `./scripts/deploy.sh` (digitado `PRODUCAO`) — Michel
   autorizou explicitamente antes de rodar.
3. Build das imagens rodou **local na VPS** (~10 min): `IMAGE_REGISTRY` não está definido no
   `.env` da VPS, então não puxou do GHCR mesmo o CI tendo publicado. Sem migração nova (23
   já aplicadas antes, nenhuma pendente — os 3 PDFs são só frontend).
4. Healthcheck real (`/api/v1/health`) **OK** na 2ª tentativa: backend, Postgres e Redis
   respondendo. `https://vitrocrm.cloud` retornando `200`.

**Pendências que sobraram deste ciclo:**

- ~~`IMAGE_REGISTRY` não configurado na VPS~~ — **resolvido no mesmo dia**, junto com login do
  GHCR na VPS. Ver seção "✅ CRMLAB-41 verificado de novo" logo abaixo para a causa completa.
- **Limpeza:** branch `hml/pdf-tudo` é descartável (só juntava os PDFs com `--sem-ci` para
  hml) — apagar.
- Ver dívida do `--sem-ci` logo abaixo — o gatilho dela (CI verde) já se cumpriu.

### 🔴 Dívida: `--sem-ci` no `deploy.sh` — decisão pendente (gatilho já cumprido em 2026-09-23)

`scripts/deploy.sh` ganhou a flag `--sem-ci`, que pula a checagem de CI verde do **D-150**.
Foi aberta para destravar homologação enquanto a cota do GitHub Actions estava estourada —
sem ela, não havia como validar o PDF Executivo em lugar nenhum.

**É dívida consciente, e o risco dela é virar o caminho normal em silêncio.** Um atalho que
funciona não pede para ser removido: ninguém sente falta da trava que ele desligou. Por isso
o gatilho está escrito aqui, com data.

**O gatilho (CI verde) se cumpriu em 2026-09-23** — mas por um caminho diferente do previsto:
não foi a cota resetar em 01/10, foi o repo virar público. Falta a decisão explícita:

1. ~~Rodar o CI da `main` e confirmar que volta verde.~~ ✅ feito (`e4a07ea`, verde).
2. **Decidir explicitamente** entre remover a flag ou mantê-la — e registrar a decisão aqui,
   qualquer que seja. "Ficou porque ninguém mexeu" não conta como decisão.
3. Se mantida: ela precisa de um teste que prove que **aborta em produção**. Hoje essa garantia
   é só leitura de código, e é a única coisa que separa a flag de um desastre.
4. Se removida: tirar de `scripts/deploy.sh`, de `docs/guides/ENVIRONMENTS.md` §3 e fechar
   esta seção com a data.

**Como saber se está sendo abusada:** todo deploy que usou a flag imprime `ATENCAO: subiu SEM
checagem de CI — <motivo>` na última linha. Motivo que não seja "o CI não pôde rodar" é sinal
de que a flag virou desvio de CI vermelho — que é exatamente o que o D-150 existe para impedir.

**Ainda não tem PR.** A flag está na branch `chore/deploy-sem-ci` (commit `31043e3`), empilhada
sobre `feature/pdf-executivo-marca` por necessidade técnica: o script precisa existir no ref que
está sendo deployado, senão ele rejeita a flag antes do checkout. Ao organizar, ela merece PR
próprio para a `main` — o PR #53 é só o PDF.

### ✅ CRMLAB-41 verificado de novo (2026-09-23) — pull do GHCR na VPS agora funciona

Revisão pedida pelo Michel após o deploy: o CRMLAB-41 (renomeação da imagem + `docker` não
depender de `quality`/`e2e`) está corretamente fechado no código — não regrediu. O que fazia o
deploy de ontem cair em build local eram **três lacunas fora do escopo do ticket**, empilhadas:

1. `IMAGE_REGISTRY` nunca tinha sido definido em nenhum `.env` da VPS (a "pendência manual #1"
   que o próprio CRMLAB-41 deixou registrada, e ninguém tinha aplicado ainda).
2. A VPS **nunca tinha feito `docker login ghcr.io`** — pull de imagem privada sempre voltava
   `unauthorized`, mesmo com `IMAGE_REGISTRY` certo.
3. A execução do CI que gerou o `e4a07ea` rodou como `workflow_dispatch` manual (pra destravar
   o deploy depois do repo virar público) — e o job de publicação no GHCR só roda em
   `if: github.event_name == 'push' && github.ref == 'refs/heads/main'` (`ci.yml:195`), de
   propósito. Um dispatch manual nunca publica imagem. Por isso a imagem de `e4a07ea`
   simplesmente não existe no GHCR — não é bug, é o gate funcionando como desenhado.

**Resolvido hoje:**
- `IMAGE_REGISTRY=ghcr.io/brodbeck-michel/crm-lab/` adicionado no `.env` de `/opt/crm-lab` e
  `/opt/crm-lab-homolog` (backup `.env.bak-20260923` em cada).
- `docker login ghcr.io` configurado no usuário da VPS com um PAT `read:packages` do Michel.
- Confirmado por `docker pull` real: a imagem do commit `c9d405a` (push de verdade na `main`,
  logo após o repo virar público) veio do GHCR sem erro. `e4a07ea` nunca vai existir lá — não
  precisa: o próximo push normal em `main` publica e o deploy seguinte já puxa em vez de
  buildar local.

**Consequência para o próximo deploy:** vai ser rápido (pull, não build de ~10 min) **desde
que** o commit deployado tenha vindo de um push normal na `main` — se for testar um
`workflow_dispatch` de novo, vai cair em build local de novo, e isso é esperado.

### ✅ CRMLAB-44 (2026-09-23) — Sidebar redesenhada ("Trilho flutuante")

Reescrita da barra lateral conforme `Sidebar CRM - Design System.md` (padrão Avimus), com escopo
fechado em Discussão antes de codar:

- **264px expandido / 76px recolhido** (era 272/64), `transition: width 220ms ease`, flutuante
  (margem 12px, `rounded-lg` + `shadow-lg`), sticky, `calc(100vh - 24px)` de altura.
- Item ativo: fundo `accent-100` translúcido + barra de 3px à esquerda (era fundo `accent-500`
  sólido + texto branco).
- Cabeçalho de grupo ganhou ícone (`NAV_GROUPS[].icon`, novo campo no contrato de
  `route-config.ts`) + chevron à direita (era `▶` à esquerda). Recolhido: clicar no grupo expande
  o trilho e abre o grupo; se o item ativo é filho, o cabeçalho herda o fundo ativo.
- Badges de contagem (Decisões, Chat Interno) viram um dot de 8px no modo recolhido.
- **`lucide-react` instalado** — `NavGlyph.tsx` trocou os SVGs inline por ícones da lib.
- Rodapé: "cargo · vX.Y.Z" (cargo = `role` traduzido em pt-BR, mapa novo em `Sidebar.tsx`) — antes
  só mostrava nome + versão.
- `sidebarCollapsed` (`ui.store.ts`) passou a persistir em `localStorage`
  (`crm-lab.sidebar-collapsed`), separado do `sessionStorage` do resto do store (D-117 continua
  valendo só para `lisFilters`).
- **Decisões de escopo que DESVIAM do documento original** (registradas no card antes de
  implementar): (1) grupos/subitens usam as rotas REAIS já existentes — "Campanhas", "Modelos de
  mensagem", "Tags", "Relatórios", "Equipe", "Metas" e "Integrações" do documento não têm rota
  hoje e não foram criadas por este card; (2) a sidebar segue os tokens de tema do tenant
  (`--color-accent`/`--color-bg`/`--color-surface`) em vez da paleta fixa verde `--sb-*` do
  documento — só a anatomia/layout flutuante foi adotada; (3) a seção "Contexto da unidade"
  (rótulo "LABORATÓRIO" + nome) do documento foi omitida — o app não tem um conceito de "unidade"
  separado do tenant, já mostrado no header, e duplicar o mesmo nome seria redundante; (4) o
  cartão de conteúdo principal (raio 18px + borda) do "modo flutuante" do documento não foi
  aplicado — só a sidebar ficou flutuante, para não alterar o layout de scroll/altura de outras
  telas (risco fora do escopo deste card; pode virar um card à parte se o usuário quiser).
- `Sidebar.spec.tsx` atualizado (larguras, item ativo, ícone de grupo, dot recolhido,
  persistência) — 1102 testes verdes em `npm run test:frontend`. `npm run typecheck --workspace
  frontend` limpo (erro do backend no typecheck geral é do CRMLAB-39, fora deste card).
- Docs: `docs/frontend/COMPONENTS.md` (§ Sidebar) atualizado junto.

### Pendências conhecidas

- **Busca ativa não é do período.** `GET /lis-budgets/pending/summary` devolve o backlog inteiro
  em aberto; o PDF rotula a seção como "carteira em aberto" para não induzir a leitura errada.
  Quando o endpoint aceitar `startDate`/`endDate`, basta passar o recorte em `pending` — o PDF
  não muda.
- **Com filtro de convênio ligado**, o PDF sai sem comparativo e sem a tabela de comissões
  (bases diferentes, ver PAGES.md §14). Resolver exigiria filtro de convênio em
  `/reports/executive` ou um segundo fetch não filtrado de `/lis-budgets/summary`.

### ✅ CRMLAB-39 — recuperação de senha por e-mail (Resend) (2026-09-23)

Desmembrado do CRMLAB-35, desbloqueado hoje com o cadastro da chave do Resend.

- `POST /auth/forgot-password` e `POST /auth/reset-password` (novos, `docs/api/API_CONTRACTS.md`).
  Sempre 200 (anti-oráculo), rate limit 5/15min por e-mail+IP (fail-closed com Redis fora do ar,
  D-139), envio de e-mail fire-and-forget (nunca no caminho de resposta).
- Migração `024_password_reset_tokens.sql` — tabela nova + RLS (mesmo padrão de `refresh_tokens`):
  token de 32 bytes, hash SHA-256, validade 30 min, uso único, pedido novo invalida o anterior.
- `backend/src/lib/email.ts` (novo) — driver Resend com fallback mock (log) quando
  `RESEND_API_KEY`/`RESEND_FROM_EMAIL` ausentes, mesmo padrão do `WHATSAPP_API_URL` vazio.
  `RESEND_API_KEY`/`RESEND_FROM_EMAIL` obrigatórias em produção (`env.ts`).
- Reset revoga **todas** as sessões do usuário (sem "exceto a atual" — diferente do CRMLAB-35,
  aqui não há sessão logada). Novo código de erro `RESET_TOKEN_INVALID` cobre token inexistente/
  usado/vencido, sem distinguir os três.
- Limpeza periódica de tokens vencidos/usados entra no mesmo `setInterval` de 24h do
  `refresh_tokens` em `main.ts`.
- Frontend: `/forgot-password` e `/reset-password` (públicas, novo par de telas), link "Esqueci
  minha senha" no `Login.tsx`. `Settings/Account.tsx` (CRMLAB-35) só ajustou o comentário — a
  recuperação sem sessão não vive lá dentro.
- Decisão registrada: `docs/DECISIONS.md` D-172.
- **Testes:** `backend/tests/auth/forgot-reset-password.spec.ts` (novo, 13 casos) — suíte
  `tests/auth` inteira (58 testes) e suíte de backend completa verdes. `npm run test:frontend`
  (1102 testes) verde. `npm run typecheck` limpo nos dois workspaces.
- ~~**Pendência:** `RESEND_FROM_EMAIL` ainda não preenchido no `.env` de produção~~ — resolvido
  em 2026-09-24: `contato@vitrocrm.cloud` nos `.env` de hml e prod.

- ~~`lib/pdf/commission-report.ts` e `lib/pdf/active-search.ts` ainda não usam `brand.ts`~~ —
  resolvido em 2026-09-22, os três PDFs saem com logo e a cor do tenant.

### 🚀 v1.16.1 em produção (2026-09-24)

Sobe CRMLAB-39 (recuperação de senha por e-mail) e CRMLAB-44 (sidebar "trilho flutuante").

- **23/09 — v1.16.0 não subiu nem em hml:** o `migrate` morria com `EnvValidationError` porque o
  `docker-compose.prod.yml` não repassava `RESEND_API_KEY`/`RESEND_FROM_EMAIL` aos containers.
  Corrigido em `f69f41f` → tag **v1.16.1**.
- **24/09 — hml:** `hml-c9c89e8`, migração `024_password_reset_tokens.sql` aplicada, healthcheck
  OK. Validado pelo usuário (e-mail de recuperação chegando, sidebar, versão no rodapé).
- **24/09 — prod:** `c9c89e8` (imagens GHCR), mesma migração, healthcheck OK na 1ª tentativa;
  bundle servido em https://vitrocrm.cloud confirma `1.16.1`. Validado pelo usuário.
- **Armadilha:** as duas primeiras execuções do `deploy.sh` em prod abortaram por "árvore suja" —
  backups `.env.bak-*` soltos em `/opt/crm-lab`. Movidos para `/home/deploy/crm-lab-env-backups`
  (o usuário `deploy` não cria nada em `/opt`). Backup de `.env` vai para lá, nunca para o
  diretório do ambiente. Prod não chegou a ser tocada nos abortos.

### 🚀 v1.16.2 em produção (2026-09-24)

Sobe CRMLAB-47: respostas rápidas não salvavam. O modal fechava logo após o `mutate` e engolia o
`400 VALIDATION_ERROR`. O botão fica no `footer`, fora do `<form>`, então o `required` não rodava
e título ou resposta vazios chegavam ao backend (PR #58).

- **hml:** `hml-07e2130`, validado pelo usuário.
- **prod:** `9f38706` (tag **v1.16.2**), com CI verde nos 5 jobs. Healthcheck OK na 2ª tentativa,
  e o bundle servido em https://vitrocrm.cloud confirma `1.16.2`.
- **Armadilha (não repetir):** o primeiro bump (`0c3a2f1`) saiu com `git commit -a` num checkout
  **compartilhado** com outra sessão, que escrevia os docs do CRMLAB-46 (D-173). Os docs entraram
  na `main` e na tag sem o código existir. `9f38706` os retirou, e a tag foi movida para ele antes
  do deploy. Duas sessões no mesmo repositório → cada uma no seu **worktree**, e commit de release
  com `git add <arquivo>`, nunca `-a`. O CRMLAB-46 agora vive em `../CRM Lab-46`.

### ✅ CRMLAB-46 — mensagem enviada pelo celular aparece na conversa, sem duplicar (2026-09-24)

Validado pelo usuário em hml (`hml-37367b6`) em 2026-09-24. Mergeado no PR #59 (`2420959`).

- `MESSAGES_UPSERT` com `fromMe: true` deixou de ser descartado (D-173). O `key.id` decide: se já
  está gravado, é eco do CRM ou reentrega e nada muda. Se não está, a mensagem entra como resposta
  do atendimento (`senderType: agent`, `senderId: null`, `senderName: "Enviada pelo celular"`),
  sem subir `unreadCount`.
- **Corrida do eco:** o eco pode chegar antes de `createFromAgent` gravar o `externalId`.
  `MessageService.isOutboundEcho` espera (250 ms, teto de 8 s) enquanto houver envio em voo na
  conversa. A rede de segurança é `MessageRepository.confirmSent`: se o envio passar da espera, a
  cópia do celular é apagada na mesma transação e o WS é reemitido.
- Número sem conversa cria a conversa, sem usar o `pushName` (nome do laboratório). Grupos
  continuam ignorados. Mídia/legenda seguem o parser das recebidas. O eco de anexo do CRM é
  detectado antes de gravar o arquivo, então não deixa arquivo órfão.
- `DiscardReason`: `from_me` saiu e entrou `eco_do_crm`.
- **Testes:** `tests/webhooks/evolution-from-me.spec.ts` (9) e `tests/messages/from-phone.spec.ts`
  (6). Os dois testes antigos que afirmavam o descarte foram removidos. Backend completo 1235/1235,
  `npm run typecheck` limpo. Mutação conferida: desligar a espera ou a rede de segurança derruba
  um teste cada.
- **hml (simulação do webhook, WhatsApp de hml não envia):** mensagem do celular, número sem
  conversa, reentrega, eco confirmado, **corrida** (eco com envio em voo, id gravado 2 s depois:
  o webhook esperou ~2,1 s e descartou) e grupo, todos conferidos no banco.
- **Pendente:** prova com o celular real pareado, combinada para depois do deploy em prod
  (o hml não tem gateway conectado).

### 🚀 v1.17.0 em produção (2026-09-24)

Sobe CRMLAB-46: a mensagem enviada pelo celular do laboratório aparece na conversa, e o eco do
CRM não duplica (PR #59, D-173).

- **hml:** `hml-37367b6`, com webhook simulado e validado pelo usuário na tela.
- **prod:** `0b2db21` (tag **v1.17.0**), CI verde nos 5 jobs, imagens puxadas do GHCR, sem
  migração nova. Healthcheck OK na 2ª tentativa. O bundle servido em https://vitrocrm.cloud
  confirma `1.17.0`, e o backend não registrou erro depois da subida.
- **Pendente:** prova com o celular real pareado (responder um paciente pelo celular e enviar
  pelo CRM) antes de fechar o card.

### ✅ CRMLAB-48 — encerrar atendimento (substitui Arquivar) (2026-09-24)

- **Decisão D-174** (PO): conversa passa a ser `active | closed`; [Arquivar] sai, fica [Encerrar].
  Encerram a dona, gestor e admin (atendente em conversa da fila livre → `FORBIDDEN`).
- **Reabertura automática:** paciente escreve em conversa encerrada → volta `active` **sem dona**
  ("Não atribuídas"), com o evento "Atendimento reaberto pelo paciente" antes da mensagem
  (`MessageService.createFromPatient` → `ConversationRepository.reopenIfClosed`, trava por
  `WHERE status = 'closed'`). `fromMe` (D-173) não reabre. Atendimento manual (`POST
  /conversations`) no mesmo telefone reabre atribuída a quem cadastrou.
- Migração `025_conversation_status_closed.sql`: `archived` → `closed`, `status NOT NULL` + `CHECK`.
- Frontend: botão [Encerrar] (desabilitado para quem não pode), chip "Encerradas" na coluna 1
  (os números da fila continuam os das ativas).
- Código de erro `CONVERSATION_ARCHIVED` mantido (mensagem "Atendimento encerrado").
- **Testes:** backend completo verde (86 arquivos, 1245 testes) — novos casos em
  `conversations/assign.spec.ts`, `conversations/create.spec.ts`, `messages/messages.spec.ts`,
  `webhooks/evolution-webhook.spec.ts`. Frontend verde (76 arquivos, 1109 testes).
  `npm run typecheck` e `npm run lint` limpos. E2E novo `flow-19-encerrar-atendimento.spec.ts`
  **não rodado localmente** (exige a stack de pé) — fica para o CI do PR.

### 🚀 v1.18.0 em produção (2026-09-24)

Sobe CRMLAB-48: [Encerrar] substitui [Arquivar], e a conversa encerrada reabre sozinha em "Não
atribuídas" quando o paciente escreve (PR #60, D-174).

- **hml:** `hml-48ae41d`, validado e aprovado pelo PO.
- **prod:** `04c9d71` (tag **v1.18.0**), CI verde, imagens puxadas do GHCR. Migração **025**
  aplicada (`archived` → `closed` + CHECK). Healthcheck OK na 2ª tentativa. O bundle servido em
  https://vitrocrm.cloud confirma `1.18.0`.
- **Não conferido:** contagem de `archived` = 0 no banco de prod (leitura do banco não liberada
  nesta sessão). A migração só termina se o CHECK aceitar todas as linhas, então o `applied`
  já implica zero `archived`.

### ✅ CRMLAB-49 — campo de mensagem cresce com o texto (2026-09-24)

Validado e aprovado pelo PO em hml (`hml-1b004c1`) em 2026-09-24. Branch `feature/CRMLAB-49-composer-autogrow`.

- `Composer.tsx`: a altura do `<textarea>` acompanha o conteúdo (`useLayoutEffect` sobre o
  `value`, então digitação, emoji, resposta rápida, envio e `initialValue` passam pelo mesmo
  caminho). Teto de 150px (~6 linhas), com rolagem interna daí para cima. Passou de uma linha, a
  pílula vira `rounded-md` (raio de campo multilinha do DESIGN_TOKENS.md). A borda é somada ao
  `scrollHeight` porque o preflight usa `border-box`, senão aparece rolagem já na 1ª linha.
- `ConversationPanel.tsx`: `useBottomAnchor` (ResizeObserver) mantém a borda de baixo da lista
  parada quando o composer muda de altura. Sem isso, as últimas mensagens sumiam atrás do campo.
- `docs/frontend/COMPONENTS.md` §Composer atualizado.
- **Testes:** 6 novos em `Composer.spec.tsx` e 1 em `ConversationPanel.spec.tsx`. Frontend
  completo verde (76 arquivos, 1116 testes). `npm run typecheck` e `npm run lint` limpos.

### 🚀 v1.19.0 em produção (2026-09-24)

Sobe CRMLAB-49: o campo de mensagem do atendimento cresce com o texto até ~6 linhas e depois rola
por dentro. A lista de mensagens mantém a borda de baixo parada (PR #61).

- **hml:** `hml-1b004c1`, validado e aprovado pelo PO.
- **prod:** `262c808` (tag **v1.19.0**), CI verde nos 5 jobs, imagens puxadas do GHCR, sem
  migração. Healthcheck OK na 2ª tentativa. O bundle servido em https://vitrocrm.cloud confirma
  `1.19.0`.

### 🚀 v1.20.0 em produção (2026-09-25) — Onda 1

Cinco cards desenvolvidos em paralelo, cada um no seu worktree, com revisor independente, e
validados juntos na branch `integ/onda-1`:

- **CRMLAB-51** (PR #62, D-183): `*texto*` em negrito na bolha, padrão WhatsApp; Ctrl+B no Composer.
- **CRMLAB-50** (PR #63, D-175/D-176): botão "+" Nova conversa e `POST /conversations/whatsapp`;
  dedupe do celular com e sem o nono dígito.
- **CRMLAB-23** (PR #64, D-177/D-178): importação do catálogo de exames por CSV com pré-visualização
  e gravação tudo-ou-nada (só admin).
- **CRMLAB-45** (PR #65, D-179/D-180): `npm run import:sales-supabase`. **Só o script subiu**: a
  carga das vendas em prod ainda não foi rodada (primeiro o `--dry-run` em hml com os CSVs reais,
  ver `docs/guides/MIGRACAO_SANTE.md`).
- **CRMLAB-17** (PR #66, D-184): a queda do WhatsApp é o `401 device_removed`; o motivo passa a ser
  registrado e a tela avisa quando precisa de QR novo.

- **Validação:** `integ/onda-1` (`a8df891`) com typecheck e lint limpos, backend 1362/1362,
  frontend 1169/1169, CI verde com E2E (run 36142996500). Aprovado pelo PO em hml (`hml-a8df891`).
  A árvore da main depois dos 5 merges é idêntica à de `integ/onda-1`.
- **prod:** `b4fcf46` (tag **v1.20.0**), CI verde nos 5 jobs (run 36146573089), imagens puxadas do
  GHCR, sem migração. Healthcheck OK na 2ª tentativa. O bundle servido em https://vitrocrm.cloud
  confirma `1.20.0`.

### 🚀 v1.21.0 em produção (2026-09-25) — Onda 2

Sobe CRMLAB-24 (PR #68, D-181/D-182): o microfone do Composer grava um recado de voz (clique para
gravar e clique para parar, prévia com Enviar/Cancelar, máximo de 5 min). O recado sai pelo POST de
anexo e chega ao paciente como áudio de voz, via `sendWhatsAppAudio` do Evolution. Também corrige o
anexo que ia para a conversa aberta no momento do POST, e não para a do clique.

- **hml:** `hml-9c59f59`, CI verde com E2E (run 36148884533), validado e aprovado pelo PO.
- **prod:** `21dff38` (tag **v1.21.0**), CI verde nos 5 jobs (run 36162184442), imagens puxadas do
  GHCR, sem migração. Healthcheck OK na 2ª tentativa. O bundle servido em https://vitrocrm.cloud
  confirma `1.21.0`.

### ✅ CRMLAB-52 — conciliação com o LIS pela API do Bitlab (Onda 13, 2026-09-25)

PR #67 (sincronização) e PR #69 (conciliação), em squash. Decisões D-119, D-185..D-187.

- **Sincronização:** migração 026 (`lis_sync_settings`), `bitlab-client.ts`, `LisSyncService`
  (marca d'água, agendador de 30 min), `LisImportService.ingestRows` como entrada comum de planilha
  e API, tela `/settings/lis-integration`. Datas do Bitlab em `dd/mm/yyyy hh:mm:ss` (hora de
  Brasília, correção do Bitlab de 25/09) normalizadas por `parseBitlabDateTime` (D-187).
- **Conciliação:** `PATCH /proposals/:id/lis-reference` concilia na hora;
  `lis-reconcile.service.ts` roda por chunk dentro de `ingestRows`; `markWonFromLis` leva a
  `ganho` de qualquer estágio aberto (`changedBy`/`userId` nulos, audit `source: "lis"`),
  `perdido` não reabre (`lis_reconcile_conflict`); purge bloqueado com vínculo;
  `FunnelReport.realized`. Frontend: campo e selo "Conciliado" no `ProposalModal`, selo no
  `ProposalCard`, cartão "Receita realizada (LIS)" no Analytics.
- **Validação em hml** (`hml-b75c5b2`, aprovada pelo PO): vínculo com o orçamento 70034 → ganho;
  primeira sincronização real pela API (a partir da VPS, única origem aceita pelo Bitlab) trouxe
  1842 orçamentos em 3 s, sem erro.
- **Achado que virou card:** pagamento em parcelas vem uma linha por parcela, e a regra da Onda 9
  fica só com a maior (R$ 14,8 mil a menos em 90 dias) → **CRMLAB-53**.
- **Em aberto:** sinalizar divergência entre valor orçado no CRM e valor da requisição (pedido no
  card, fora de D-119).

### 🚀 v1.22.0 em produção (2026-09-25)

Sobe CRMLAB-52 (PR #67 e #69): orçamentos do LIS pela API do Bitlab e conciliação das propostas.

- **hml:** `hml-b75c5b2`, validado e aprovado pelo PO.
- **prod:** `90ad655` (tag **v1.22.0**), CI verde nos 5 jobs (run 36179387432), imagens puxadas do
  GHCR, **migração 026 aplicada**. Backup manual do banco antes do deploy
  (`/opt/crm-lab/backups/crm_lab-2026-09-25-1934.dump`). Healthcheck OK. O bundle servido em
  https://vitrocrm.cloud confirma `1.22.0` e traz a tela nova.
- **Falta para ligar:** salvar a chave de orçamentos do Bitlab em Configurações → Integração LIS do
  laboratório e ligar a sincronização (agendador de 30 min em prod, primeira rodada = 90 dias).

### ✅ CRMLAB-56 — página de Regras do funil (Epic CRMLAB-55, 2026-09-26)

Branch `feature/CRMLAB-56-pagina-regras`. Decisões D-190..D-194.

- **Backend:** migração 027 (`funnel_rules` + policy), `GET|PATCH /settings/funnel-rules`
  (API_CONTRACTS §6c), `readFunnelRules(tx, tenantId)` como **ponto único de leitura** para os
  cards CRMLAB-57..60 (`funnel-rules.service.ts`). `ProposalService.create` recusa com
  `MANUAL_PROPOSAL_DISABLED` (409) quando "Criar pelo CRM" está desligado; `updateStatus` decide por
  `checkTransition` (shared) — reabrir, pular etapas, motivo no perdido e mover card alheio. A
  conciliação LIS (`markWonFromLis`) continua fora das travas.
- **Shared:** `funnel-rules.types.ts` — `FunnelRules`, `DEFAULT_FUNNEL_RULES` (reproduzem o
  comportamento anterior), `checkTransition`/`canTransition`/`allowedTargets`,
  `renderSendMessageTemplate`/`findUnknownTemplateVariables`.
- **Frontend:** `/settings/rules` (6 seções; atendente só vê; comissão = seção 6, admin edita),
  `/settings/commissions` redireciona para `#comissoes` e saiu do menu. Travas no modal
  (`ActionsRow`, "Reabrir em…", motivo opcional) e no kanban; origem manual desligada esconde
  "Novo Orçamento", "Novo atendimento", o formulário de `/budget/new` e o desconto zerado.
- **Padrão a revisar pelo Michel:** "Criar proposta manualmente no CRM" nasce **ligado** (senão o
  fluxo atual quebraria antes do CRMLAB-57). Desligar pela página quando quiser só o fluxo Bitlab.
- **Não feito aqui (por escopo):** o motor que executa as automações (CRMLAB-59/60), o envio com o
  modelo de mensagem (CRMLAB-58) e o campo de origem da proposta/isenção de aprovação para
  proposta do Bitlab (CRMLAB-57).
### ✅ CRMLAB-57 [B] — proposta nasce do orçamento do Bitlab (Epic CRMLAB-55, 2026-09-26)

Branch `feature/CRMLAB-57-proposta-nasce-bitlab`. Decisões D-195..D-199, migração `028_bitlab_origin.sql`.

- **Modelo (D-195):** `proposals.origin` (`crm` | `bitlab`); `conversation_id`/`created_by`
  nulláveis só na origem `bitlab` (CHECK `proposals_crm_origin_complete`). Total = `total_value` do
  orçamento (sem itens, sem desconto, `approval_status 'none'`), regravado pela conciliação
  enquanto não fecha. Nome, data e atendente do Bitlab por JOIN com `lis_budgets` (nada copiado).
  Responsável provisório = login do atendente do LIS; sem ele, fila comum do tenant.
- **Nascimento (D-196):** hook por chunk de `ingestRows`, antes da conciliação;
  `isBitlabOriginEnabled` (`backend/src/services/bitlab-origin-gate.ts`, hoje `true`, a ligar às
  Regras do CRMLAB-56); marca `tenant_settings.bitlab_proposals_since` gravada na primeira
  ingestão; `ON CONFLICT DO NOTHING` no índice parcial; WS `proposal.created` depois do commit.
- **Pré-cadastro (D-197):** cartão `bitlab` em "Novo orçamento" com requisição não vira ganho,
  ganha o selo "Pré-cadastro feito". **Absorção (D-198)** do cartão automático não enviado quando o
  número é digitado numa proposta do CRM. **Sync a cada 2 min (D-199)** com um tique por vez e log
  `debug` na rodada vazia.
- Rótulo de `novo_contato` agora é "Novo orçamento".
- **Pendente / fora do escopo:** envio pela conversa (CRMLAB-58); `novo_contato → ganho` direto
  continua barrado pela matriz — cartão de balcão passa por "Orçamento enviado" (travas: CRMLAB-56);
  cartão com pré-cadastro enviado depois só vai a ganho quando o orçamento mudar de novo no Bitlab
  (CRMLAB-60); mudança de valor no re-sync não emite WS próprio.

### ✅ CRMLAB-58 [C] — enviar orçamento pelo cartão (Epic CRMLAB-55, 2026-09-26)

Branch `feature/CRMLAB-58-enviar-pelo-card` (de `integ/onda-funil`). Decisões D-200..D-203,
migração `029_proposal_send_claim.sql`.

- **Envio (D-200):** `POST /proposals/:id/send` no cartão `bitlab` em "Novo orçamento": a
  mensagem sai pela conversa escolhida pelo `MessageService.createFromAgent` (o mesmo do
  Composer), e só então a proposta ganha conversa (e paciente, pela conversa), responsável = quem
  enviou, `sent_at`, histórico, audit (`source: "send"`) e WS. Sem requisição →
  `orcamento_enviado`; com requisição e "Requisição → Negociação" ligada → `negociacao`
  (`bitlabSendTarget`, transição de sistema fora da matriz manual). Código novo
  `PROPOSAL_ALREADY_SENT` (409, `sent` | `in_progress`).
- **Tudo ou nada (D-201):** reserva com trava de linha (`send_claim_id`/`send_claimed_at`, 2 min),
  envio fora da transação, vínculo numa transação curta que confere a reserva. WhatsApp falhou →
  reserva desfeita, cartão intacto, mensagem `failed` na conversa como no atendimento. Duas
  atendentes ao mesmo tempo → uma vence, a outra recebe `PROPOSAL_ALREADY_SENT` sem segunda
  mensagem ao paciente. Risco declarado: vínculo falhar depois de o WhatsApp aceitar (log
  `proposal.send_finalize_failed`).
- **Depois do envio (D-202):** `POST /:id/resend` (sem mudar estágio), `PATCH /:id/conversation`
  (dona/gestor/admin, não fechada) e `PATCH /:id/responsible` (gestor/admin qualquer pessoa ativa
  em qualquer estágio; atendente só o dela, aberto, para outra atendente), todos com audit.
- **Sugestão (D-203):** `nameSimilarity` em `shared/` (palavras em comum sem acento/caixa/
  partículas), aplicada no front sobre as 100 conversas ativas mais recentes ou a busca livre.
- **Front:** `SendProposalPanel` (envio / reenvio / troca de conversa) e `ResponsibleField` no
  modal; proposta `crm` mantém o "Enviar orçamento" de sempre. Inventário de rotas 70 → 74.
- **Pendente / fora do escopo:** cartão `bitlab` movido à mão para fora de "Novo orçamento" sem
  conversa não tem mais como ser enviado pelo cartão (só volta para "Novo orçamento"); a sugestão
  só enxerga 100 conversas ativas recentes; sem E2E do fluxo.

### ✅ CRMLAB-60 (parcial) — régua de fatos do LIS no cartão do Bitlab (2026-09-26)

Mesma branch. Decisão D-204 (emenda D-119/D-197, **provisória até o CRMLAB-53**).

- Origem `bitlab`: pagamento (`paid_on`, qualquer valor) → `ganho` de qualquer estágio aberto,
  inclusive `novo_contato`; requisição em `orcamento_enviado`/`follow_up` → `negociacao`; cada uma
  só com a regra ligada. Requisição sozinha não fecha mais. `perdido` não reabre. Origem `crm`
  intacta (D-119).
- `applySystemTransition` / `announceSystemTransitions` (`proposal.service.ts`) generalizam
  `markWonFromLis` — ponto de unificação com o motor de tempo do CRMLAB-59.
- **Fica para o CRMLAB-60 completo:** tudo o que depende do valor pago (sobrescrito pela sync até
  o CRMLAB-53) e a conciliação que só roda quando o orçamento volta numa ingestão.
### ✅ CRMLAB-59 [D] — motor de tempo do funil (Epic CRMLAB-55, 2026-09-26)

Branch `feature/CRMLAB-59-motor-tempo` (de `integ/onda-funil`). Decisões D-205..D-209, migração
`030_funnel_timer.sql`.

- **Motor (D-205):** `FunnelTimerService` (`backend/src/services/funnel-timer.service.ts`,
  SERVICES §27), agendado no `main.ts` por `FUNNEL_TIMER_INTERVAL_MS` (padrão 5 min, `0` desliga),
  um tique por vez, laboratórios em série, até 200 cartões por regra/laboratório/tique, uma
  transação por cartão, `debug` no tique vazio. Relógio = última linha do histórico com o estágio
  atual; dias corridos ou úteis (seg–sex, Brasília, **sem feriados**) pelas funções puras de
  `shared/types/funnel-timer.types.ts`.
- **Fato vence tempo (D-206):** pagamento impede tudo; requisição impede `orcamento_enviado`/
  `follow_up`; matriz vigente sem o passo não move; terminais intocados.
- **Transição de sistema (D-208):** `applyTimerTransition(tx, { tenantId, proposalId, step,
  automation, enteredHistoryId, now })` — histórico com `changed_by NULL` e `automation`, mensagem
  de sistema só com conversa, audit `source: "rule"`, WS + cache depois do commit. A unificar com a
  transição de sistema do CRMLAB-58 na integração.
- **Alerta (D-207):** "Novo orçamento" parado há N h corridas → WS `proposal.stale_alert` para o
  responsável (ou gestores/admins), uma vez por entrada (`stale_alerted_at` na linha de entrada);
  toast no front + selo "Parado há N h" no cartão calculado pela mesma função
  (`Proposal.stageEnteredAt`, novo). Modal: "movido pela regra: Enviado há 3 dias".
- **Prazo mudado (D-209):** vale no próximo tique, inclusive para quem já passou do prazo novo; sem
  marco de ativação — no primeiro deploy os cartões vencidos andam no primeiro tique.
- **Pendência encontrada (fora do escopo, não corrigida):** `changedAt` do histórico e demais
  `TIMESTAMP` lidos como `Date` pelo driver dependem do **fuso do processo Node**. Numa máquina em
  UTC−3 (este WSL) o `changedAt` sai 3 h adiantado; em produção o container roda em UTC e não
  aparece. O código novo lê com `to_char` em UTC e não é afetado. Fechar a classe (fixar `TZ=UTC`
  no processo/teste ou parser de tipo no driver) é um card de Kernel.


### ✅ CRMLAB-60 (item 3) — transição de sistema única para LIS e motor de tempo (2026-09-28)

Branch `feature/CRMLAB-60-unifica-transicao-sistema`. Decisão D-210. Só refatoração: nenhum
comportamento muda.

- `applyTimerTransition` (motor de tempo, D-208) virou uma chamada a `applySystemTransition`, que
  ganhou `from`, `guard` (conferência sob o `FOR UPDATE`), `reasonLost`, `automation`, `at` e
  `auditExtra`; `SystemTransitionSource` ganhou `rule`. O motor anuncia pelo mesmo
  `announceSystemTransitions` do LIS.
- Testes: `tests/proposals` (163) e `tests/lis` (222) verdes, typecheck e lint do backend limpos.
- O resto do card entrou na mesma branch em 02/10 (entrada abaixo).

### ✅ CRMLAB-62 — reingajamento da conversa + feriados (2026-09-28)

Branch `feature/CRMLAB-62-reingajamento` (de `main` v1.23.0). Decisões D-211..D-214, migração
`031_reengagement.sql`. D-210 é do CRMLAB-60 (branch própria, ainda fora da main).

- **Reingajamento (D-211):** `ReengagementService` (SERVICES §28) roda no tique do motor de tempo.
  Conversa ativa de WhatsApp em que a última mensagem de pessoa do laboratório (CRM ou celular)
  ficou sem resposta do paciente por X h recebe o texto do 1º; o 2º (opcional) sai Y h depois do
  envio do 1º. No máximo dois por silêncio; uma linha por disparo em `conversation_reengagements`
  com `UNIQUE (anchor_message_id, step)`, gravada antes do envio. Na conversa: "Mensagem
  automática" (`messages.automation = 'reengagement'`). Regras em `FunnelRules.reengagement`,
  padrão desligado, 1 h / 24 h.
- **Quando sai (D-212):** horário de funcionamento do laboratório (sem dia configurado = sempre
  aberto); fora do horário, na próxima abertura; feriado → descarta; mais de 2 h atrasado →
  descarta (`stale`); janela de busca de 8 dias além dos prazos — ligar a regra não dispara em
  massa para conversas antigas.
- **Feriados (D-213):** nacionais calculados em `shared/` (com Carnaval seg/ter e Corpus Christi);
  os do laboratório em `tenant_holidays`, `GET/POST/DELETE /settings/holidays` (§6d). Por ora só
  o reingajamento usa; os dias úteis do funil seguem sem feriados.
- **Só QR (D-214):** canal na API oficial da Meta não entra na rotina.
- **Tela:** página de Regras ganhou "Reingajamento da conversa" (no formulário) e "Feriados"
  (salva na hora).
- **Testes:** `tests/reengagement/` (funções puras + integração com PGlite), `settings/holidays`,
  `db/rls-reengagement`, casos novos em `settings/funnel-rules` e `Rules.spec.tsx`.

### 🚧 CRMLAB-53 — extrato de pagamentos do LIS e releitura diária (2026-09-28, aguardando validação)

Branch `feature/CRMLAB-53-extrato-pagamentos-lis`. Decisões D-188/D-189, migração
`032_lis_budget_payments.sql`. Spec: `docs/superpowers/specs/2026-09-28-crmlab-53-extrato-pagamentos-design.md`.

- **Por quê:** a API de Orçamentos devolve uma linha por pagamento, e a última que chegava
  sobrescrevia `paid_value` (podia zerar orçamento pago). O Bitlab confirmou em 28/09 que linha
  zerada, valor repetido e soma acima da requisição são **estornos** e incluiu na v1
  `ID_PAGAMENTO`, `SITUACAO_PAGAMENTO`, `DATA_ESTORNO`, `FORMA_PAGAMENTO` e `BANDEIRA_CARTAO`.
- **Extrato (D-188):** `lis_budget_payments` (SCHEMA §26a), chave `(tenant_id, budget_number,
  payment_key)` com `ID_PAGAMENTO` (planilha: `planilha:<paid_at>:<valor>`). `consolidateLisRows`
  não decide mais pagamento; por chunk, `upsertPayments` + `recomputePaidValues`. Recebido = soma
  dos ativos da API (ou, só planilha, de todos), teto em `requisition_value`; `paid_on` = último
  pagamento considerado, de qualquer valor (D-204 intacta). Estorno depois de `ganho` não reabre.
- **Releitura diária (D-189) — ⚠️ removida pela D-253 (CRMLAB-80, 30/09/2026):** o estorno não volta na janela incremental; o primeiro tique
  depois das 03:00 (Brasília) relê 90 dias. `lis_sync_settings.last_full_scan_on`, marca que não
  recua, "Sincronizar agora" incremental; a tela de integração mostra a última releitura.
- **Planilha como plano B:** Regras → "Carga do LIS" (`lisSource.spreadsheetImport`, padrão
  desligado). Desligada: `POST /lis-imports` = `SPREADSHEET_IMPORT_DISABLED` (409) e o botão
  "Importar" some em Resultados.
- **Testes:** novo `backend/tests/lis/lis-payments.spec.ts` (casos reais 66760, 66210, 68905,
  68281, 68785, idempotência, planilha × API, carga antiga, releitura das 03:00); ajustados
  `bitlab-client`, `lis-spreadsheet`, `lis-import-idempotency`, `lis-reconcile`,
  `bitlab-funnel-rule` (estorno depois de ganho); front `Results.spec`, `Rules.spec`,
  `LisIntegration.spec`; e2e `flow-17` liga a planilha antes de importar.
- **Pendente:** deploy em hml, zerar `watermark`/`last_full_scan_on` do Santé e recarregar 90 dias;
  conferir 66760/68905/68785/66210/68281 e validar Resultados e comissão com o gestor do
  laboratório; pedir ao Bitlab que `DATA_ESTORNO` conte no filtro `alteracao`; em prod (com
  confirmação, bump + tag), religar a sincronização **só depois** do deploy. Estorno com mais de 90
  dias fica de fora (declarado na D-189).

### 🚧 CRMLAB-75 — responder conversa da fila livre assume a conversa (2026-09-29, em desenvolvimento)

Branch `feature/CRMLAB-75-auto-atribuir-ao-responder` (de `main`). Decisão D-215.

- **Backend:** `services/conversation-claim.ts` (`claimFreeConversation`) é o único claim da fila
  livre — `ConversationService.assign` e `MessageService` usam o mesmo. `createFromAgent` /
  `createAttachmentFromAgent` assumem a conversa sem dona para quem envia ANTES do INSERT, com o
  audit `assign_conversation`; quem perde a corrida recebe `CONVERSATION_ALREADY_ASSIGNED` e nada
  é gravado nem enviado. A rota de anexo chama `claimForAgent` antes de gravar a mídia. O envio
  e o reenvio pelo cartão herdam (mesmo `createFromAgent`). Automática, sistema, paciente e eco do
  celular não atribuem; conversa já atribuída não muda de dona.
- **"Nova conversa" (D-175 emendada):** na fila livre, enviar agora também assume.
- **Frontend:** `Composer.onSend` pode devolver `Promise` (rejeitou → texto volta); na tela de
  Atendimento o 409 vira "Conversa já assumida por {nome}." e o rascunho volta. Outras falhas
  (ex.: 502) não devolvem o texto.
- **Testes:** novo `backend/tests/messages/auto-assign.spec.ts` (10 casos, com a corrida), caso
  novo em `proposals/send-from-card.spec.ts`, `start-whatsapp.spec.ts` ajustado; `Composer.spec` e
  `Attendance.spec` com os casos do 409.

### 🚧 CRMLAB-79 — sincronização do LIS a cada 30 s (2026-09-30, aguardando validação)

Branch `feature/CRMLAB-79-sync-lis-30s` (de `main`). Decisão D-249.

- **Intervalo:** `LIS_SYNC_INTERVAL_MS` padrão 30000 (era 120000, D-199).
- **Rodada sem mudança vazia de verdade:** em `incremental`, marca que não andou descarta a linha
  repetida da marca. Não grava `lis_imports`, não reprocessa, log `debug`.
- **Contrato:** `intervalMinutes` → `intervalSeconds`. A tela mostra "a cada 30 s"; com `0`
  (hml), "Ligada · só pelo "Sincronizar agora"".
- **Testes:** caso novo em `backend/tests/lis/lis-sync.spec.ts` (marca repetida × marca que anda);
  `LisIntegration.spec.tsx` (30 s, 2 min, 0).
- **Pendente:** hml (lá o `.env` fixa `0`); prod não fixa a variável e pega os 30 s. Pedir ao Bitlab um
  webhook de orçamento criado/alterado (tempo real de verdade).

### 🚧 CRMLAB-82 — fundo branco e cor do tema só no conteúdo (2026-10-01, aguardando validação)

Branch `feature/CRMLAB-82-fundo-branco-tema` (de `main` v1.27.0). Decisão D-250.

- **Tokens:** `--color-bg` branco e `--color-text` escuro fixos para todo tenant; `--color-surface`
  (menu, cabeçalho de tabela) = accent 12%; `neutral-100` (cartão) 6%, `neutral-200` (divisória)
  12%, `accent-100` (hover/seleção) 20%, `neutral-300` (borda) 22%, `neutral-400` 36%. Texto neutro
  (`neutral-600..900`) cinza mais escuro para AA. `applyTheme` escreve só accent/accent2.
- **Telas:** Sidebar com item ativo branco + texto `accent-700`; `DataTable`/`UserTable`/
  `AuditLogTable` com cabeçalho tingido; cartões de Configurações e Respostas rápidas no tom 6%.
- **Personalização:** só cor principal, secundária, fonte, cantos, nome e logo; preset envia só
  accent + accent2; prévia em miniatura com o visual novo.
- **Compatibilidade:** contrato da API inalterado; `bg`/`surface`/`text` salvos são ignorados na
  tela, sem migração.
- **Testes:** `lib/theme.spec.ts`, `Theme.spec.tsx`, `Sidebar.spec.tsx` ajustados; e2e
  `flow-5-theme.spec.ts` ajustado (não rodado aqui).
- **Pendente:** validação visual nos temas; integração com o CRMLAB-81 (a conversa do Atendimento
  usa `--color-surface` em `--color-chat-received`, que agora é o tom 12% do accent).

### 🚧 CRMLAB-81 — Atendimento no visual WhatsApp Web (2026-10-01, aguardando validação)

Branch `feature/CRMLAB-81-atendimento-whatsapp` (de `main` v1.27.0). Decisão D-251. Só visual.

- **Tokens:** bloco `--color-chat-*` de `tokens.css` reescrito. Tons só de `--color-accent` com
  branco ou `#f4f3ef`, nada de `--color-bg/surface/text`. Novos: `panel`, `line`, `selected`,
  `hover`, `avatar`, `avatar-text`, `text`, `meta`, `quote`, `quote-hover`. Mudam: `bg` (neutro
  claro, era `#fff`) e `received` (`#fff`). Saem: `received-border` e `sent-border`.
- **Tela:** coluna de conversas, cabeçalho e Composer brancos. A conversa fica num neutro claro.
  Recebida é branca à esquerda (canto superior esquerdo reto). Enviada fica no acento 22% à
  direita (canto superior direito reto). Sem borda, sombra leve, hora e status embaixo à direita.
  `Avatar` ganhou `className` opcional.
- **Contraste:** texto × balão enviado ≥ 12,4:1 e meta ≥ 5,2:1 nos 5 presets (tabela em
  DESIGN_TOKENS.md › Bolhas).
- **Testes:** specs de `components/conversation` e `pages/Attendance` (+ Avatar, InboxLayout,
  no-hardcoded-tokens) verdes; typecheck do frontend verde.
- **Pedido ao CRMLAB-82 (dono do `InboxLayout`):** a borda entre a coluna de conversas e a
  conversa (`border-r border-neutral-300` da seção `inbox-list`) ainda não está no tom do tema.
  Para fechar o visual, trocar por `border-chat-line` só no Atendimento.

### ✅ CRMLAB-60 — régua de fatos do LIS para todas as origens (2026-10-02)

Branch `feature/CRMLAB-60-unifica-transicao-sistema` (com merge da `main` v1.28.0). Decisão D-252,
que substitui D-119 itens 4–6 e D-204. Junto com o item 3 (D-210) num PR único.

- A origem `crm` passa a seguir a régua do cartão `bitlab` (decisão do Michel): pagamento no LIS
  → `ganho` de qualquer estágio aberto; requisição em `orcamento_enviado`/`follow_up` →
  `negociacao`; requisição em `novo_contato` só dá o selo "Pré-cadastro feito". Tudo pelas
  regras liga/desliga. Sai `markWonFromLis`.
- O Ganho já usa o `paid_on` derivado do extrato do CRMLAB-53 (`recomputePaidValues` antes da
  conciliação). Testes cobrem pagamento sem requisição, requisição sem pagamento e regras
  desligadas na origem `crm`.
- `perdido` que recebe pagamento (não só requisição) também audita `lis_reconcile_conflict`; a
  proposta mostra "Conflito com o LIS" no modal.
- Analytics sem código novo: `realized.wonFromLis` segue por `lis_reconciled_at`.

### 🚧 CRMLAB-80 — sem releitura diária de 90 dias na sincronização do LIS (2026-09-30, aguardando validação)

Branch `feature/CRMLAB-80-sem-releitura-diaria` (com merge da `main` v1.29.0). Decisão D-253 (substitui os itens 1–3
da D-189; a planilha como plano B continua).

- **Backend:** o tique (`auto`) é sempre `incremental`; sai `FULL_SCAN_HOUR`. Sem marca d'água a
  janela continua em `LIS_SYNC_INITIAL_DAYS`. `last_full_scan_on` não é mais lida nem gravada
  (coluna mantida, sem migração).
- **Contrato:** `lastFullScanOn` sai de `LisIntegrationSettings` (API_CONTRACTS §10.3).
- **Tela:** Integração LIS sem "Última releitura dos 90 dias".
- **Testes:** `backend/tests/lis/lis-payments.spec.ts` (tique incremental depois das 03:00 e no dia
  seguinte; sem marca → `initialDays`); `LisIntegration.spec.tsx`.
- **Pendente:** validação em hml; card futuro para a migração que remove `last_full_scan_on`.

### 🚧 CRMLAB-84 — alerta de tempo de resposta na lista de conversas (2026-10-02, aguardando validação)

Branch `feature/CRMLAB-84-alerta-sem-resposta` (de `main` v1.29.0). Decisão D-254, migração
`046_messages_human_reply_index.sql` (só índice parcial).

- **Regra:** Regras → "Alerta de tempo de resposta", logo depois do reingajamento:
  liga/desliga + "Minutos sem resposta" (1 a 1440). Padrão desligado, 15 min. Chave
  `responseAlert` no `PATCH /settings/funnel-rules`.
- **Backend:** `Conversation.awaitingReplySince` na lista e no detalhe (primeira mensagem do
  paciente depois da última resposta humana; automática/sistema não contam; encerrada = `null`).
  Endpoint novo `GET /settings/business-calendar` (todo perfil): expediente + feriados cadastrados
  dos últimos 14 dias até amanhã.
- **Tela:** minutos **úteis** calculados no navegador (`responseAlertMinutes`, `@crm-lab/shared`),
  relógio a cada 30 s. Item em alerta: fundo vermelho claro, faixa à esquerda e "há N min". Chip
  "Aguardando resposta N" conta e filtra a página carregada.
- **Testes:** backend `conversations/awaiting-reply`, `settings/business-calendar`, casos novos em
  `settings/funnel-rules` e `conversations/list`; frontend `lib/response-alert`,
  `ConversationItem.response-alert`, `ConversationList.response-alert` e casos novos em
  `Rules.spec.tsx`.

### 🚧 CRMLAB-86 — cadastro de médicos solicitantes (2026-10-02, aguardando validação)

Branch `feature/CRMLAB-86-cadastro-medicos` (de `main` v1.29.0). Primeiro card do épico CRMLAB-85
(Visitação Médica). Decisão D-255.

- **Banco:** migração `047_doctors.sql` (o 046 está reservado para outro card), tabela `doctors` +
  policy de tenant no mesmo arquivo, índice único parcial `(tenant_id, crm, crm_uf) WHERE crm IS
  NOT NULL`, índices de FK, trigger de `updated_at`.
- **API:** `GET|POST /doctors`, `GET|PATCH /doctors/:id`, `POST /doctors/:id/inactivate|reactivate`,
  para todo papel de laboratório. CRM só dígitos, UF obrigatória com CRM (27 UFs), duplicidade →
  `409 DOCTOR_CRM_ALREADY_EXISTS`, responsável = usuário ativo do mesmo laboratório. Audit em criar,
  editar, inativar e reativar. `proposals.requesting_doctor` não muda.
- **Tela:** grupo "Visitação Médica" na Sidebar → "Médicos" (`/visitation/doctors`). Busca por nome
  ou CRM, filtro de responsável, Ativos/Inativos/Todos, modal de criar/editar, inativar/reativar.
  Tabela no desktop, cartões no celular.
- **Testes:** `backend/tests/doctors/doctors.spec.ts` (30), `route-tenant-isolation.spec.ts` (88
  rotas, 203 casos), `pages/Visitation/Doctors.spec.tsx` (9), `route-config.spec.ts` (+1). Typecheck
  dos 4 workspaces verde. A suíte completa roda na branch de integração.
- **Pendente:** validação na hml; a migração 047 roda no deploy. Agenda, check-in/out e linha do
  tempo ficam para os próximos cards do épico.

### 🚧 CRMLAB-87 — agenda de visitas a médicos (2026-10-03, aguardando validação)

Branch `feature/CRMLAB-87-agenda-visitas` (de `main` com o CRMLAB-86). Segundo card do épico
CRMLAB-85 (Visitação Médica). Decisão D-256.

- **Banco:** migração `048_doctor_visits.sql`, tabelas `doctor_visits` (médico, responsável,
  data/hora, tipo, pauta, status, motivo) e `doctor_visit_reschedules` (histórico de datas), as
  duas com policy de tenant no mesmo arquivo, `CHECK` de motivo obrigatório ao encerrar.
- **API:** `GET|POST /visits`, `GET|PATCH /visits/:id`, `POST /visits/:id/reschedule|cancel|not-received`,
  para todo papel de laboratório. Listagem por período (≤ 62 dias) com filtros; reagendar grava o
  histórico; cancelar/não recebeu exigem motivo; visita encerrada → `409 VISIT_ALREADY_CLOSED`.
  Audit em criar, editar, reagendar, cancelar e não recebeu.
- **Tela:** "Agenda" (`/visitation/agenda`) no grupo Visitação Médica. Semana (grade de horas,
  clicar no horário agenda) e Lista; anterior/próxima/hoje; filtros de responsável, médico e
  status; modal da visita com histórico e ações. No celular abre em Lista.
- **Testes:** `backend/tests/visits/visits.spec.ts` (25), `route-tenant-isolation.spec.ts` (95
  rotas), `pages/Visitation/Agenda.spec.tsx` (8), `route-config.spec.ts` (ajustado).
- **Pendente:** validação na hml; a migração 048 roda no deploy. `realizada` (check-in/out, relato
  e anexos) é o card [C]; linha do tempo do médico, o card [D].

### 🚧 CRMLAB-90 — alerta de paciente sem resposta: encerrar zera a espera (2026-10-04, em desenvolvimento)

Branch `feature/CRMLAB-90-alerta-encerramento` (de `main` v1.31.0). Decisão D-259 (emenda à
D-254, alinhando com a D-257), migração `051_messages_closed_event_index.sql` (só índice parcial;
o 050 é do CRMLAB-88).

- **Backend:** `awaitingReplySince` conta da primeira mensagem do paciente depois da mais recente
  entre a última resposta humana e o último "Atendimento encerrado por X". Conversa reaberta só
  entra em alerta pelas mensagens novas. Nada muda na tela.
- **Testes:** `tests/conversations/awaiting-reply.spec.ts` (12, 5 novos — 3 falham sem a correção).
- **Pendente:** suíte inteira verde num ambiente com acesso a `cdn.sheetjs.com` (o `xlsx` do
  frontend não baixou na rotina) e validação na hml; a migração 051 roda no deploy.

### 🚧 CRMLAB-83 — relatório de tempo de resposta no WhatsApp (2026-10-03, aguardando validação)

Branch `feature/CRMLAB-83-relatorio-tempo-resposta` (de `main` v1.30.0). Decisão D-257, migração
`049_messages_patient_period_index.sql` (só índice parcial; o 048 é do CRMLAB-87).

- **Backend:** `GET /analytics/response-time` (gestor/admin, até 93 dias). Bloco = mensagens
  seguidas do paciente, da primeira até a próxima resposta humana; automática e sistema não
  contam; encerrar fecha o bloco sem resposta. Minutos úteis com o `businessMinutesBetween` do
  alerta (expediente + feriados). Atribuído a quem respondeu; celular = linha "Celular".
  Média, mediana, faixas, 1ª resposta, sem resposta (aguardando/encerrado), dia a dia.
- **Tela:** aba "Tempo de resposta" em `/analytics` (gestor/admin), com o período do topo,
  filtro de atendente, cartões, distribuição, mediana por dia, ranking + total e "Exportar Excel".
- **Desempenho:** uma query com função de janela. Postgres 16 com 2,9 mi de mensagens (252 mil
  blocos num laboratório): 3,5 s para 93 dias, 1,3 s para 31 dias. Cache em `zonedToUtc` e
  `isHoliday` (puros).
- **Testes:** backend `analytics/response-time.spec.ts` (13), `route-tenant-isolation.spec.ts`
  (89 rotas); frontend `ResponseTimeSection.spec.tsx` (5), casos novos em `Analytics.spec.tsx` e
  `format.spec.ts`.
- **Pendente:** validação na hml; a migração 049 roda no deploy.


### 🚧 CRMLAB-88 — registro da visita: check-in/out, relato, anexos e próximo passo (2026-10-03, aguardando validação)

Branch `feature/CRMLAB-88-checkin-relato-anexos` (de `main` v1.31.0). Terceiro card do épico
CRMLAB-85 (Visitação Médica). Decisão D-258, migração `050_doctor_visit_record.sql`.

- **Banco:** colunas `check_in_at/_by`, `check_out_at/_by`, `report_presented|feedback|objections`
  e `next_visit_date` em `doctor_visits`, com `CHECK` (check-out depois do check-in; `realizada`
  exige check-out). Tabela `doctor_visit_attachments` com policy de tenant no mesmo arquivo.
- **API:** `POST /visits/:id/check-in|check-out`, `PATCH /visits/:id/report`,
  `POST /visits/:id/attachments`, `GET|DELETE /visits/:id/attachments/:attachmentId`, para todo papel
  de laboratório. Check-out marca `realizada`; check-in/out repetidos são idempotentes; check-out sem
  check-in → `409 VISIT_NOT_CHECKED_IN`; reagendar depois do check-in → `409 VISIT_ALREADY_CHECKED_IN`.
  Anexo só imagem/PDF (allow-list + sniff do CRMLAB-31, 15 MiB, 20 por visita), arquivo em
  `MEDIA_DIR`. Audit em check-in, check-out, relato, anexar e excluir.
- **Tela:** no modal "Visita" da Agenda, bloco "Registro" com [Cheguei] → [Saí] (largura total no
  celular) e a duração; relato (3 textos) + data de retorno + [Agendar retorno] (abre "Nova visita"
  pré-preenchida, sem criar); anexos com [Anexar arquivo], [Baixar] e [Excluir].
- **Testes:** backend `visits/visit-record.spec.ts` (21), `visits/visit-types.spec.ts` (6),
  `route-tenant-isolation.spec.ts` (102 rotas; o caso "exige token" agora zera o limitador por IP,
  que estourava na 101ª rota); frontend `pages/Visitation/VisitRecord.spec.tsx` (7) e o fixture de
  `Agenda.spec.tsx`.
- **Pendente:** validação na hml; a migração 050 roda no deploy. Linha do tempo do médico é o card
  [D].

### 🚧 CRMLAB-89 — linha do tempo do médico (2026-10-04, validado na hml — FALTA SUBIR EM PRODUÇÃO) — fecha o épico CRMLAB-85

Branch `feature/CRMLAB-89-linha-do-tempo-medico` (de `main` v1.32.0, atualizada com a v1.33.0), PR #98. Quarto e último card do épico
CRMLAB-85 (Visitação Médica). Decisão D-261, migração `052_doctor_interactions.sql` (a D-260 é do
CRMLAB-91).

- **Banco:** tabela `doctor_interactions` (tipo ligação/e-mail/WhatsApp, data/hora, descrição,
  quem lançou e quem editou) com policy de tenant no mesmo arquivo.
- **API:** `GET /doctors/:id/timeline` (visitas + registros manuais, do mais novo para o mais
  antigo, por cursor), `POST /doctors/:id/interactions`, `PATCH|DELETE
  /doctors/:id/interactions/:interactionId`, para todo papel de laboratório. Data até 5 min no
  futuro; excluir apaga a linha; audit em criar, editar e excluir.
- **Tela:** ficha do médico (`/visitation/doctors/:id`), aberta pelo nome na lista: dados do
  cadastro + [Editar], linha do tempo com [Carregar mais], [+ Registrar interação], editar/excluir
  o registro e [Abrir visita] → `/visitation/agenda?visit=<id>` (a Agenda abre a visita direto).
- **Testes:** backend `doctors/doctor-timeline.spec.ts` (16), `route-tenant-isolation.spec.ts`
  (106 rotas); frontend `pages/Visitation/DoctorProfile.spec.tsx` (10), casos novos em
  `Agenda.spec.tsx` (`?visit=`) e `Doctors.spec.tsx` (link do nome).
- **Validação:** aprovada pelo Michel na hml em 04/10/2026 (`hml-8952b7f`, junto com o CRMLAB-91).
- **⚠️ Pendente — entra no PRÓXIMO deploy de produção:** o PR #98 **não** está na v1.33.0 (que
  levou o CRMLAB-91). O Michel vai fazer mais ajustes na página de Visitação e subir tudo junto,
  numa tag nova. Quem fizer o próximo deploy em produção tem de incluir este PR (e a migração 052,
  que roda no deploy).

**Épico CRMLAB-85 (Visitação Médica) — MVP completo:** cadastro de médicos (86), agenda (87),
registro da visita (88) e linha do tempo (89). Ficam fora, para cards futuros se forem pedidos, os
itens de "pesquisa de mercado" (resultado da visita em pedidos, classificação ABC, alerta de médico
esquecido, roteiro do dia, materiais, metas) e a ligação do médico da proposta com o cadastro.

### 🚧 CRMLAB-94 — mensagem fora do horário e boas-vindas (2026-10-09, aguardando validação)

Branch `feature/CRMLAB-94-mensagem-fora-do-horario` (de `main` v1.35.0). Decisão D-264, migração 054.

- **Antes:** Configurações → Canais gravava `offHours`/`greeting` (D-065), mas nenhum serviço enviava.
- **Backend:** `AutoReplyService` (novo) chamado sem `await` por `MessageService.createFromPatient`
  a cada mensagem nova do paciente (só no webhook). Laboratório fechado (fora de `business_hours`
  ou feriado nacional/do laboratório, régua do reingajamento) → `offhours_message` **uma vez por
  período fechado por conversa** (`offHoursReopening` em `shared/`); primeira mensagem da conversa
  com o laboratório aberto → `greeting_message`, uma vez. Trava em `conversation_auto_replies`
  (índices únicos parciais). Só WhatsApp por QR. Mensagem com `automation = 'offhours' | 'greeting'`
  — não conta como resposta (alerta, relatório, âncora do reingajamento). Falha: `failed` + log,
  sem reenvio.
- **Testes:** `tests/auto-reply/auto-reply.spec.ts` (novo, 26) e `tests/db/rls-auto-replies.spec.ts`
  (novo, 4); reengajamento, webhooks, whatsapp, channel-settings, holidays, kernel e conversations verdes.
- **Pendente:** validação na hml (WhatsApp QR com horário configurado, mensagem à noite).

### 🚧 CRMLAB-98 — motivo de perda "Horário de atendimento" (2026-10-09, aguardando validação)

Branch `feature/CRMLAB-98-motivo-perda-horario` (de `main` v1.35.0). Decisão D-268, sem migração.

- **Contrato:** `LossReason`/`LOSS_REASONS`/`LOSS_REASON_LABELS` ganham `horario_atendimento`
  ("Horário de atendimento"), antes de `outro`; `lossReasons` do `/analytics/conversion` com 6 chaves.
- **Tela:** modal de Perdido lista o motivo novo; gráfico "Motivos de Perda" da Conversão passa a
  usar `LOSS_REASON_LABELS` (antes mostrava a chave crua).
- **Testes:** `proposal-routes.spec.ts` (+1), `analytics-service.spec.ts` e `seed-dev.spec.ts`
  (6 motivos), `LostReasonForm.spec.tsx` (+1), `Analytics.spec.tsx`, e2e `flow-4-analytics`.

### 🚧 CRMLAB-96 — `{paciente}` no reingajamento (2026-10-09, aguardando validação)

Branch `feature/CRMLAB-96-nome-no-reingajamento` (de `main` v1.35.0). Decisão D-266, sem migração.

- **Shared:** `REENGAGEMENT_MESSAGE_VARIABLES`, `findUnknownReengagementVariables`, `firstNameOf`,
  `renderReengagementMessage`, `hasReengagementTextBesidesVariables` (`reengagement.types.ts`).
- **Backend:** `selectSilences` traz o nome (ficha vinculada, senão contato); o envio renderiza
  `{paciente}` com o primeiro nome ou some sem sobra; `PATCH` recusa outra variável e mensagem só
  com a variável (só a mensagem enviada no patch; a leitura não reprova o gravado).
- **Tela:** botão `{paciente}`, pré-visualização com "Maria Souza" e erro que bloqueia salvar.
- **Testes:** `reengagement-message.spec.ts` (novo, puro), `reengagement.spec.ts` (+4),
  `funnel-rules.spec.ts` (+3), `Rules.spec.tsx` (+3).
- **Pendente:** validação na hml.

### 🚧 CRMLAB-97 — alerta de "Novo orçamento" parado em minutos (2026-10-09, aguardando validação)

Branch `feature/CRMLAB-97-alerta-orcamento-minutos` (de `main` v1.35.0). Decisão D-267, sem migração.

- **Contrato:** `staleNewBudgetAlert` = `{ enabled, minutes }` (5..43200, padrão 240);
  `HoursRule` → `StaleNewBudgetAlertRule`; linha gravada com `hours` é lida como `hours × 60`
  (Santé: 1 h → 60 min); `PATCH` com `hours` → `Campo desconhecido`. WS `proposal.stale_alert`
  ganha `minutes`.
- **Motor:** tique de 5 min (D-205) = resolução mínima; contagem continua corrida.
- **Tela:** campo "Minutos" com a dica em horas; selo "Parado há N min" abaixo de 1 h; toast idem.
- **Testes:** `funnel-rules.spec.ts` (+3), `funnel-timer.spec.ts` (+2), `funnel-timer-clock.spec.ts`
  (+2); `ProposalCard.spec.tsx` (+1), `ws.spec.ts` (+1), `Rules.spec.tsx` (+1), `Proposals.spec.tsx`.
- **Pendente:** validação na hml (conferir a linha do Santé lida como 60 min).

### 🚧 CRMLAB-95 — modelos da mensagem de envio (2026-10-09, aguardando validação)

Branch `feature/CRMLAB-95-modelos-mensagem-envio` (de `main` v1.35.0). Decisão D-265, sem migração.

- **Contrato:** `sendMessage = { templates: [{ name, text }] }`, 1..5 modelos, nome 1..40 único
  (sem diferenciar maiúsculas), o primeiro é o padrão. `validateSendMessageTemplates` em `shared/`
  (mesma regra no PATCH, na leitura e na tela). Linha gravada no formato antigo (`template`) é lida
  como `[{ name: "Padrão", text }]` sem regravar; `sendMessage.template` ainda aceito no PATCH
  (troca o texto do padrão).
- **Tela:** Regras → Mensagem de envio com um cartão por modelo (nome, texto, variáveis,
  pré-visualização, Tornar padrão / Subir / Descer / Remover, Adicionar modelo) —
  `Settings/SendMessageSection.tsx`. `SendProposalPanel` com `Select` "Modelo da mensagem" quando
  há 2+; texto editado pede confirmação antes de trocar.
- **Fora do card (D-265 itens 7 e 8):** `{prazo_entrega}` (cartão do Bitlab não tem itens) e
  parcelas (sem regra de parcelamento definida).
- **Testes:** `tests/settings/funnel-rules-send-templates.spec.ts` (novo, 15), `funnel-rules.spec.ts`
  ajustado; `Rules.spec.tsx` (+4), `SendProposalPanel.spec.tsx` (+4).
- **Pendente:** validação na hml (o Santé deve ver o texto atual como modelo "Padrão").

### 🚧 CRMLAB-93 — participantes da conversa (2026-10-06, aguardando validação)

Branch `feature/CRMLAB-93-participantes-conversa` (de `main` v1.34.0). Decisão D-263, migração 053.

- **Backend:** `conversation_participants` + `messages.attributed_to`; `POST /conversations/:id/participants`
  e `DELETE /conversations/:id/participants/:userId`; participante enxerga lista, detalhe, busca,
  envio e orçamento pelo cartão; `scope=participating` e `counts.participating`; encerrar/devolver
  para a fila com participante → `CONFLICT has_participants`; transferir para a participante tira
  ela da lista; mensagem de participante sai com `*Nome*`; tempo de resposta conta para a dona.
- **Tela:** menu "Participantes" no cabeçalho (adicionar, remover, sair), chip "Participando",
  Encerrar travado com participante, aviso "Você foi adicionada à conversa" e a conversa na fila
  do aviso (D-241).
- **Testes:** `tests/conversations/participants.spec.ts` (novo, 12), `response-time.spec.ts` (+1),
  inventário de `route-tenant-isolation.spec.ts` (106 → 108 rotas), counts nos specs de lista;
  `ConversationPanel.spec.tsx` (+3), `useNewMessageAlerts.spec.tsx` (+1).
- **Pendente:** validação na hml.

### 🚧 CRMLAB-92 — Agenda de visitas repaginada pelo design system (2026-10-04, em desenvolvimento)

Branch `feature/CRMLAB-92-agenda-design-system`, **empilhada na do CRMLAB-89** (PR #98): os dois
sobem juntos para produção numa tag nova. Decisão D-262.

- **Tela:** grade semanal legível (linhas e dias separados em qualquer tema, hoje e linha do agora,
  blocos na cor do status, lanes para visitas próximas), lista em colunas, coluna de resumo
  (≥ 1280px) com resumo da semana, "Hoje" e detalhe com as ações do estado, e visão por dia no
  celular. Filtros (chips de status com contagem, responsável, médico) aplicados na tela.
- **Backend:** `VisitDoctor.clinic` (Local da agenda), sem migração.
- **Testes:** `Agenda.spec.tsx` (13), `VisitRecord.spec.tsx` (abre pela visão por dia),
  `agenda-ui.spec.tsx` (novo, 5), `tests/visits/visits.spec.ts` (27); guardas de token verdes.
- **Pendente:** validação na hml; subir em produção junto com o CRMLAB-89.

### 🚧 CRMLAB-91 — cor própria para cada estágio do pipeline (2026-10-04, aguardando validação)

Branch `feature/CRMLAB-91-cores-estagios` (de `main` v1.32.0). Decisão D-260. Só visual.

- **Tokens:** `--color-stage-{novo,enviado,followup,negociacao,ganho,perdido}` + `-tint` (7%),
  `-soft` (20%), `-ink` (70% com o texto). Contraste conferido por script (AA em todos).
- **Tela:** coluna tingida com faixa no topo, ponto e título na cor do estágio, contagem em pílula
  colorida; cartão branco com borda esquerda na cor; selo do estágio na cor (lista e paciente também).
- **Testes:** `StageColumn.spec.tsx` (novo, 7) e caso novo em `ProposalCard.spec.tsx`; `src/components/proposal`,
  `src/pages` e as guardas de token (`tailwind-theme-classes`, `no-hardcoded-tokens`) verdes.
- **Pendente:** validação visual da gestora.

### 🚧 CRMLAB-99 — alerta de sessão do WhatsApp (2026-10-18, aguardando validação)

Branch `feature/CRMLAB-99-alerta-sessao-whatsapp` (de `main` v1.36.0). Decisão D-269, sem migração, só infra.

- **Monitor:** `monitora-saude.sh` de 1 em 1 minuto, com a verificação da sessão por QR de cada tenant
  (CRM `connected_at` + Evolution `connectionState`), carência de 120 s e "WhatsApp restabelecido" na volta.
- **Envio:** `lib/alerta.sh` manda todo alerta por WhatsApp para `ALERT_WHATSAPP_TO`: instância `alertas`
  do Evolution e, se falhar, bot do Telegram; alerta não entregue é tentado de novo na rodada seguinte. `scripts/whatsapp-alertas.sh` pareia, consulta e testa o número.
- **Testes:** cenários com `docker`/`curl` simulados (carência, alerta único, volta, falha da instância → Telegram,
  os dois falhando e nova tentativa, só Telegram, sem destino) e rodada real só leitura contra prod e homolog na VPS em 18/10.
- **Pendente:** bot do Telegram (token + chat_id), chip do número de alertas, instalar o timer e o `monitor.env` na VPS
  (até hoje o monitor não estava instalado em prod).

### 🚧 CRMLAB-100 — botão "Enviar mensagem" no modal da proposta (2026-10-19, aguardando validação)

Branch `feature/CRMLAB-100-botao-enviar-mensagem` (de `main` v1.36.1). Decisão D-270, sem migração, só frontend.

- **Botão:** "Enviar mensagem" ao lado do número, em todo estágio; com conversa fecha o modal e abre
  `/attendance?conversationId=` sem rascunho e sem mudar o estágio; sem conversa, desabilitado com a dica.
- **Fora do escopo:** "sem conversa, abrir pelo telefone" — sem conversa a proposta não tem telefone (D-270 item 2).
- **Testes:** 4 novos em `ProposalModal.spec.tsx`; typecheck de todos os workspaces e suíte do front
  (1811/1812 na rodada cheia; o 1 que caiu, `NewConversation.spec.tsx`, passa 9/9 isolado, duas vezes).

### 🚧 CRMLAB-101 — anexo de arquivo no chat interno (2026-10-19, aguardando validação)

Branch `feature/CRMLAB-101-anexo-chat-interno` (de `main` v1.36.1). Decisão D-271, migração 055.

- **Backend:** `POST /internal-chat/channels/:id/attachments` (base64, texto opcional, um anexo por
  mensagem) e `GET /internal-chat/channels/:id/attachments/:attachmentId`; tabela
  `internal_message_attachments` com RLS; mensagem, linha e arquivo em disco na mesma transação.
  Mesmos limites do atendimento (`ALLOWED_MEDIA_MIME_TYPES`, 15 MiB); conteúdo divergente do tipo → 400.
- **Acesso:** quem vê o canal anexa e baixa; DM alheia e outro tenant → 404. WS segue só com ids (D-271 item 6).
- **Front:** clipe do `Composer` + `AttachmentPreview` do atendimento (colar/arrastar também);
  imagem em miniatura com `ImageLightbox`; demais tipos em `DocumentCard`, baixando com o nome original.
- **Testes:** 9 novos de back (`attachments.spec.ts`), isolamento de rotas 273/273 (inventário 108 → 110),
  3 novos de front; typecheck de todos os workspaces verde. Suíte completa roda na integração com 100/102.

### 🚧 CRMLAB-102 — lembrete de contato para proposta parada (2026-10-19, aguardando validação)

Branch `feature/CRMLAB-102-lembrete-proposta-parada` (de `main` v1.36.1). Decisão D-272, migração 056.

- **Regra:** "Lembrete de contato para proposta aberta há N dias desde a criação" em Regras →
  Automação (`automation.staleProposalReminder`), **nasce desligada, 15 dias**
  (`DEFAULT_STALE_PROPOSAL_REMINDER`). Uma vez por proposta, pelo motor de tempo. Com a perda por
  silêncio ligada, o lembrete precisa de menos dias ("Use até 14 dias: a perda automática está em 15").
- **Manual:** "Agendar lembrete" no modal (dia + observação opcional); com um aberto, reagenda o mesmo.
- **Desfecho:** Ganho/Perdido pelo `updateStatus` de sempre (travas e motivo das Regras), ou Reagendar
  contato (data futura; observação opcional). Proposta fechada por outro caminho encerra o lembrete
  como `auto_closed`.
- **Tela:** selo "Lembrete" no cartão quando vencido, filtro "Com lembrete" (`?reminder=due`),
  `ReminderPanel` no modal, toast do WS `proposal.reminder_due` (uma vez por lembrete).
- **Backend:** `proposal_reminders` + RLS; `PUT /proposals/:id/reminder`,
  `POST /proposals/:id/reminder/resolve`; audit `create|update|resolve_proposal_reminder`.
- **Testes:** `tests/proposals/proposal-reminders.spec.ts` (novo, 25), `tests/db/rls-proposal-reminders.spec.ts`
  (novo, 4), inventário de `route-tenant-isolation.spec.ts` (108 → 110 rotas), `proposal-routes.spec.ts`
  e `funnel-timer.spec.ts` ajustados; front `ReminderPanel.spec.tsx` (novo, 9), `ProposalCard` (+3),
  `ProposalModal` (+3), `Proposals` (+1), `Rules` (+2), `ws` (+1).
- **Pendente:** validação na hml. Atalho "Enviar mensagem" é o botão do cabeçalho do CRMLAB-100 (outra
  branch). No Santé a perda está ligada em 15 dias: ao ligar o lembrete, usar até 14.

### 🚧 CRMLAB-106 — "/" das respostas rápidas depois de quebra de linha (2026-10-22, aguardando validação)

Branch `feature/CRMLAB-106-barra-respostas-rapidas-linha` (de `main` v1.37.0). Só frontend, sem decisão nova.

- **Bug:** com texto e uma quebra de linha no campo, digitar `/` não abria o menu — o Composer só
  reconhecia o comando quando a `/` era o texto inteiro.
- **Correção (`Composer.tsx`):** o comando é lido na linha do cursor (`/` como primeiro caractere da
  linha); o filtro usa só o `/xxx` dessa linha; escolher troca só o `/xxx`, preserva o resto e põe o
  cursor no fim da resposta. `/` no meio da linha (km/h, 24/48h) segue texto comum. Vale também para o
  chat interno (mesmo Composer).
- **Testes:** 5 novos em `Composer.spec.tsx` (34/34); typecheck do front e eslint verdes.

### 🚧 CRMLAB-107 — botão "Encerrar" com fundo vermelho suave (2026-10-22, aguardando validação)

Branch `feature/CRMLAB-107-botao-encerrar-vermelho-suave` (de `main` v1.37.0). Decisão D-274, só frontend.

- **Tokens:** `--color-danger` + `-soft`/`-soft-hover`/`-ink` (Tailwind `danger.*`); `--color-agenda-danger`
  passa a derivar dele, mesmo valor.
- **Button:** variante nova `dangerSoft`, usada só no "Encerrar" do `ConversationPanel`; `destructive` intacta.
- **Testes:** `Button.spec.tsx` (+1), `ConversationPanel.spec.tsx` (+1); guardas de token
  (`tailwind-theme-classes`, `no-hardcoded-tokens`) e specs da agenda verdes; typecheck do front e eslint verdes.

### 🚧 CRMLAB-110 — lista de usuários ao focar a busca do chat interno (2026-10-22, aguardando validação)

Branch `feature/CRMLAB-110-busca-lista-usuarios` (de `main` v1.37.0). Ajuste de UX, sem decisão nova, só frontend.

- **Front:** `UserSearch` abre a lista com todos os usuários ao focar o campo (vazio = todos, por
  nome; o próprio usuário já vem excluído pelo backend), digitar filtra, fecha com Esc/blur; altura
  máxima com rolagem. `SearchInput` não mudou (foco/blur escutados no contêiner).
- **Testes:** +3 em `InternalChat.spec.tsx` (foco lista e digitar filtra; clique abre a DM; Esc/blur fecham).

### 🚧 CRMLAB-109 — áudio e "fechar" no chat interno (2026-10-22, aguardando validação)

Branch `feature/CRMLAB-109-chat-interno-audio-fechar` (de `main` v1.37.0). Sem decisão nova, sem migração.

- **Front:** microfone do `Composer` ligado no chat interno (envio pelo mesmo `POST .../attachments`);
  anexo de áudio renderiza `AudioMessage`; × "Fechar conversa" no cabeçalho limpa a seleção e mostra
  o estado vazio — a auto-seleção do primeiro canal ficou só na primeira carga.
- **Imagem:** já existia (CRMLAB-101) — clipe, colar e arrastar seguem cobertos pelos testes de antes.
- **Backend:** sem mudança de código; teste novo prova ogg/opus e webm/opus aceitos e gravados como áudio.
- **Testes:** +3 front em `InternalChat.attachments.spec.tsx`, +1 back em `tests/internal-chat/attachments.spec.ts`.

### 🚧 CRMLAB-108 — encerradas visíveis para todas; responder reabre para quem enviou (2026-10-22, aguardando validação)

Branch `feature/CRMLAB-108-encerradas-para-todas` (de `main` v1.37.0). Decisão D-273, sem migração.

- **Regra:** toda atendente lista e abre as encerradas de todas (detalhe, mensagens, mídia, busca);
  ativa de outra continua 404. Responder (texto ou anexo) uma encerrada reabre atribuída a quem enviou.
- **Backend:** `canSee` libera `closed`; `canWork` é o recorte antigo (tags, 409 de atribuição);
  `openForReply` nas rotas de mensagem e anexo; lista com `status=closed` sem recorte por dona,
  `counts.unread` com o recorte antigo; busca de mensagens inclui encerradas.
- **Front:** Composer liberado em encerrada com o aviso "Ao enviar, a conversa será reaberta e passará para você."
- **Testes:** `tests/conversations/closed-visibility.spec.ts` (novo, 7), `message-search.spec.ts` e
  `messages/messages.spec.ts` ajustados; front `Attendance.spec.tsx` (+1), `ConversationPanel.spec.tsx` (ajustado).
- **Ficha do paciente (resposta do PO):** detalhe e timeline abrem pelo paciente de encerrada alheia;
  lista/busca de pacientes e edição seguem o recorte do D-060. `tests/patients/patients-closed-conversation.spec.ts` (novo, 4).
- **Revisão de regressão:** ficha só leitura (`canEdit`), `status=closed&unread=true` com o recorte do
  count, leitura de encerrada alheia não marca como lida e pin/não lida dão 403, validação de anexo e
  citação antes de reabrir (D-273 item 8).
- **Pendente:** validação na hml.

### 🚧 CRMLAB-112 — contador de não lidas na barra lateral (2026-10-22, aguardando validação)

Branch `feature/CRMLAB-112-contador-nao-lidas-sidebar` (de `main` v1.37.0). Decisão D-277, sem migração.

- **Backend:** `GET /conversations/unread-count` (mensagens não lidas das conversas ativas que o
  usuário enxerga; gestor/admin: todas do tenant).
- **Front:** número ("99+") nos itens Atendimento e Chat interno, expandida e recolhida (no canto
  do ícone, no lugar do ponto); refeito pelo WS e ao ler.
- **Testes:** `tests/conversations/unread-count.spec.ts` (novo, 4), inventário de rotas 112 → 113,
  `Sidebar.spec.tsx` (+6, 1 reescrito), `ws.spec.ts` (+1). Suíte completa roda na integração.

### 🚧 CRMLAB-114 — desconto e valor líquido do Bitlab (2026-10-24, aguardando validação)

Branch `feature/CRMLAB-114-desconto-liquido-bitlab` (de `main` v1.38.0). Decisão D-278, migração 057.

- **Banco:** 12 colunas de desconto/acréscimo/a pagar por convênio + `net_value` gerada (líquido do
  convênio principal; sem os campos, = bruto). `total_value` não muda.
- **Backend:** API do Bitlab lida e gravada; proposta do Bitlab nasce (e é mantida, enquanto
  aberta) no líquido; `issued` com `netValue`/`discountValue`/`netAverageTicket`; série mensal com
  `issuedNetValue`; `ProposalDetail.lisBudgetValues`.
- **Front:** "Total Orçado" líquido com bruto/desconto na legenda; gráfico e PDF no líquido; linha
  "Valor no LIS" no bloco do orçamento da proposta.
- **Pendente no deploy:** rodada completa da sync (hml manual; prod com OK) para preencher os
  orçamentos antigos.
- **Testes:** `tests/db/migration-057-net-value.spec.ts` (novo, 7) e specs LIS/proposta ajustados;
  front `Results.spec.tsx` (+1), `LisReferenceSection.spec.tsx` (+3). Suíte completa roda na
  integração.

### 🚧 CRMLAB-103 — relatório de lembretes por atendente (2026-10-24, aguardando validação)

Branch `feature/CRMLAB-103-relatorio-lembretes` (de `main` v1.38.0). Decisão D-279, sem migração.

- **Backend:** `GET /analytics/reminders` (gestor/admin): por responsável pela proposta, vencidos
  em aberto agora (dia de Brasília) e resolvidos no período por desfecho, com "Sem responsável".
- **Front:** aba "Lembretes" em `/analytics` (gestor/admin), tabela com total, período do topo.
- **Testes:** `tests/analytics/reminders-report.spec.ts` (novo, 9), inventário de rotas 113 → 114
  (+ caso de isolamento), `ReminderReportSection.spec.tsx` (novo, 3), `Analytics.spec.tsx` (+1,
  1 ampliado). Suíte completa roda na integração.

### 🚧 CRMLAB-105 — editar e apagar para todos a mensagem enviada (2026-10-24, aguardando validação)

Branch `feature/CRMLAB-105-editar-apagar-mensagem` (de `main` v1.38.0). Decisão D-280, sem migração.

- **Backend:** `PATCH|DELETE /conversations/:id/messages/:messageId` — só a autora, editar até
  15 min (texto/legenda), apagar até 48 h; gateway primeiro, grava depois; audit
  `edit_message`/`delete_message` com `userId`. `canEditMessages` no `GET /conversations/:id`.
  Evolution `POST /chat/updateMessage` e `DELETE /chat/deleteMessageForEveryone` (conferidas na
  imagem v2.3.7).
- **Front:** "Editar" (caixa no balão, Enter/Esc) e "Apagar para todos" (confirmação) no menu da
  mensagem; somem fora do prazo e no canal Cloud API; toast quando o gateway recusa.
- **Testes:** `tests/messages/edit-delete.spec.ts` (novo, 14), `evolution-client.spec.ts` (+3),
  inventário de rotas 113 → 115; `MessageBubble.crmlab105.spec.tsx` (novo, 11),
  `Attendance.edit-delete.spec.tsx` (novo, 3). Suíte completa roda na integração.
- **Pendente:** validar na hml com WhatsApp real (Evolution) — editar texto, legenda de foto e
  apagar; conferir que o paciente vê "editada"/"apagada" e que o eco do webhook não duplica.

### 🚧 CRMLAB-115 — backend no zod 4.6.7 (GHSA-mrhx-c7xc-m3w5) (2026-10-24, aguardando validação)

Branch `feature/CRMLAB-115-zod-4` (de `main` v1.38.0). Decisão D-281, só backend, sem migração.

- **Segurança:** zod 3 → 4.6.7 fecha o alerta high (array gigante acumulava um issue por item e
  esgotava a memória). Teto em todo array de entrada: `prices` ≤ 500 (exame e pacote, era sem teto);
  Bitlab `orcamentos` ≤ 5000 e `avisos` ≤ 100; `customFields` conta as chaves (≤ 30) antes do `record`.
- **Mensagens:** locale pt-BR global do zod — `details.fields` sem schema-message agora vem em
  português (API_ERRORS.md). Chaves e envelope do `VALIDATION_ERROR` inalterados.
- **Mais estrito no v4:** `z.uuid()` exige UUID RFC (o banco e os seeds já geram assim) e `z.email()`
  recusa e-mail sem TLD.
- **Testes:** `tests/kernel/zod-v4.spec.ts` (novo, 6), `bitlab-client.spec.ts` (+1). Suíte completa
  do backend 143 arquivos / 2231 testes verdes; typecheck e eslint verdes. `npm audit` não acusa mais
  o zod (o body-parser high segue nesta branch — corrigido em outra).
- **Pendente:** validação na hml.

### 🚧 CRMLAB-117 — editar e apagar para todos no chat interno (2026-10-25, aguardando validação)

Branch `feature/CRMLAB-117-chat-interno-editar-apagar` (de `main` v1.39.0). Decisão D-282,
migração `058_internal_message_edits.sql`.

- **Backend:** `PATCH|DELETE /internal-chat/channels/:id/messages/:messageId` — só a autora,
  editar até 15 min (texto e legenda de imagem/vídeo; áudio/documento só apagam), apagar até 48 h; versão anterior em
  `internal_message_edits`, `edited_at`/`deleted_at`; audit `edit_internal_message` /
  `delete_internal_message` com `userId`; WS `internal_chat.message_updated`. Apagada some da API
  e do `unreadCount`.
- **Front:** menu ⌄ com "Editar" (caixa no balão, Enter/Esc) e "Apagar para todos" (confirmação);
  "Editada" e "🚫 Mensagem apagada".
- **Testes:** `tests/internal-chat/edit-delete.spec.ts` (novo, 18), `internal-chat.spec.ts`
  (shape), inventário de rotas 116 → 118; `InternalChat.edit-delete.spec.tsx` (novo, 12),
  `ws.spec.ts` (+1). Suíte completa roda na integração.
- **Pendente:** validação na hml.

### 🚧 CRMLAB-116 — aviso de mensagem nova no chat interno (2026-10-25, aguardando validação)

Branch `feature/CRMLAB-116-aviso-chat-interno` (empilhada na do CRMLAB-117). Decisão D-284, só
frontend, sem endpoint novo.

- **Aviso:** mensagem de colega no Chat interno toca o som e, com a aba sem foco, mostra a
  notificação (nome do canal ou da colega, corpo só a contagem — D-240), em qualquer tela. Clique
  abre `/internal-chat?channelId=…`. Mesmas preferências do D-241. Não avisa: mensagem minha,
  de sistema, editada/apagada, canal aberto com a aba em foco, `platform_operator`.
- **Título da aba:** contagem única — conversas do atendimento + canais/DMs com não lidas.
- **Respostas do PO (25/10, D-284 itens 8 e 9):** o **pedido** de aprovação em `#aprovacoes` avisa
  gestor/admin (som + notificação); a decisão não avisa; atendente não é avisada. Canal aberto
  NÃO marca lido sozinho (segue o D-068). Prefixo do pedido em `APPROVAL_REQUEST_POST_PREFIX`
  (shared), usado pelo `ApprovalService`.
- **Testes:** `useNewMessageAlerts.internal-chat.spec.tsx` (novo, 19), `InternalChat.spec.tsx`
  (+2), `useNewMessageAlerts.spec.tsx` (mock de canais). Suíte completa roda na integração.

### 🚧 CRMLAB-122 — rate limit: atendentes caindo com várias abas (2026-10-28, aguardando validação)

Branch `feature/CRMLAB-122-rate-limit-polling` (de `main` v1.41.0). Decisões D-288 e D-289, só
frontend + default do compose de prod, sem migração, sem mudança de API.

- **429:** o client espera o `Retry-After`, segura a aba e repete; nunca desloga (nem no refresh
  do bootstrap). Aviso discreto `TrafficNotice`.
- **Tráfego:** aba escondida não refaz GET por evento WS (só a eleita mantém o aviso de mensagem
  nova); lote de 500 ms; contador de não lidas 1× por evento; assignees fora do escopo
  `conversations`; `staleTime` padrão 10 s; sino de Decisões 5 min com WS. Estimativa: 3 abas de
  ~190 para ~30 req/min (tabela em D-288).
- **Várias abas:** `lib/tab-presence.ts` (`BroadcastChannel`) — aviso "aberto em N abas" e eleição.
- **Limite:** proposta 300/min definitivo; default do `docker-compose.prod.yml` 100 → 300 (D-289).
- **Testes:** `client.ratelimit.spec.ts` (8), `ws.crmlab122.spec.ts` (6), `tab-presence.spec.ts`
  (7), `TrafficNotice.spec.tsx` (4), novos; specs afetados verdes.
- **Pendente:** validação na hml (3 abas por 10 min; 429 forçado com limite baixo).

### 🚧 CRMLAB-125 — busca por pedaço do nome, sem acento (2026-10-28, aguardando validação)

Branch `feature/CRMLAB-125-busca-nome-parcial` (de `main` v1.41.0). Decisões D-296 e D-297,
migração 061 (índice trigram condicional ao `pg_trgm`).

- **Backend:** `repositories/name-search.ts` (novo) — cada palavra casa um pedaço do nome, AND,
  qualquer ordem, sem acento/caixa, quem começa pelo termo antes. Vale para `GET /patients` e
  `GET /conversations`. Telefone/CPF iguais. PGlite carrega `pg_trgm`.
- **Tela:** Pacientes, lista do Atendimento e Nova conversa buscam a partir de 2 caracteres, com o
  debounce de 300 ms e cancelando o pedido do termo anterior.
- **Testes:** `name-search.spec.ts` (novo, 12); front `List.spec.tsx` (+2), `search-term.spec.ts`
  (novo), `Attendance.spec.tsx` (asserções com o `signal`).

### 🚧 CRMLAB-129 — vincular orçamento do Bitlab pela conversa (2026-10-28, aguardando validação)

Branch `feature/CRMLAB-129-vincular-orcamento-conversa` (de `main` v1.41.0). Decisões D-298 e
D-299, sem migração.

- **Backend:** `GET /proposals?withoutConversation=true`; `?search=` só com dígitos casa também o
  nº do orçamento do Bitlab. O envio é o `POST /proposals/:id/send` de sempre (trava de corrida
  já atômica, D-201).
- **Tela:** botão "Vincular orçamento" no painel de contexto da conversa → `LinkBudgetModal`
  (candidatos, mais parecido primeiro, busca) → `SendProposalPanel` com a conversa fixa.
- **Testes:** backend `send-from-card.spec.ts` (+5: filtro, recorte por papel, busca por nº,
  validação, segundo envio recusado sem mensagem); front `LinkBudgetModal.spec.tsx` (novo, 8);
  e2e `flow-20-link-budget-from-conversation.spec.ts` (escrito, não executado).
- **Pendente:** exames do orçamento (D-299 item 2); validação na hml.

### 🚧 CRMLAB-121 — cadastrar contato e achar pelo nome na Nova conversa (2026-10-26, aguardando validação)

Branch `feature/CRMLAB-121-cadastro-contato` (de `main` v1.40.0). Decisão D-287 (revisa D-061),
sem migração.

- **Backend:** `POST /patients` (409 `phone_already_in_use` também na variante do nono dígito);
  `upsertPatientByPhone` acha o cadastro com ou sem o 9; conversa nova nasce com o nome do
  cadastro; paciente sem conversa visível para toda atendente.
- **Tela:** botão "Novo contato" em Pacientes; "Buscar contato" na Nova conversa; sugestão do
  nono dígito nos dois campos de telefone.
- **Testes:** `patients-create.spec.ts` (novo), `patients.routes.spec.ts` (recorte com contato sem
  conversa), `route-tenant-isolation.spec.ts` (+1 rota, 119); front `NewPatientModal.spec.tsx`
  (novo), `phone-suggestion.spec.ts` (novo), `NewConversation.spec.tsx` (+3).

### 🚧 CRMLAB-119 — sem chip "Aguardando resposta" no Atendimento (2026-10-25, aguardando validação)

Branch `feature/CRMLAB-119-sem-chip-aguardando` (de `main` v1.39.0). Decisão D-283 (revê o item 7
da D-254), só frontend, sem migração.

- **Tela:** a lista de conversas perde o chip "Aguardando resposta N" e o filtro no cliente ligado
  a ele. Ficam Minhas / Não atribuídas / Participando / Encerradas. O relógio vermelho com
  "há N min" em cada item continua igual.
- **Testes:** `ConversationList.response-alert.spec.tsx` sem os casos do chip (destaque, feriado,
  regra desligada/encerradas e relógio local seguem cobertos).

### 🚧 CRMLAB-118 — 💚 nas reações rápidas (2026-10-25, aguardando validação)

Branch `feature/CRMLAB-118-reacao-coracao-verde` (de `main` v1.39.0). Sem decisão nova (ajuste do
item 5 de D-222), sem migração, sem mudança de API.

- **Front/shared:** `QUICK_REACTIONS` = 👍 ❤️ 💚 😂 😮 😢 🙏 (verde logo depois do vermelho). A barra
  com 7 botões (~220 px) cabe em tela estreita sem mudar classes.
- **Backend:** nada valida a lista — `setReactionSchema` aceita qualquer emoji até 32 bytes e o
  webhook grava o `reaction.text` que vier; 💚 do paciente aparece na pílula como qualquer outro.
- **Testes:** `MessageBubble.crmlab66.spec.tsx` (lista com 7, +1 caso da pílula com 💚).
- **Pendente:** validação na hml.

### 🚧 CRMLAB-111 — emoji igual para todos com a Noto Color Emoji (2026-10-25, aguardando validação)

Branch `feature/CRMLAB-111-emoji-noto` (de `main` v1.39.0). Decisão D-285, só frontend, sem migração.

- **Fonte:** Noto Color Emoji (OFL), Google Fonts v47 em **COLRv1**, auto-hospedada em
  `frontend/src/assets/fonts/noto-color-emoji/` (11 woff2 por `unicode-range`, 2,08 MB no total,
  `OFL.txt`), empacotada pelo Vite com hash. Sem CDN, sem dependência nova.
- **Correção da validação (25/10):** a 1ª versão usava os woff2 da Fontsource, que são
  OpenType-SVG — Chrome/Edge não desenham SVG e o emoji saiu em branco na hml (barra de reações e
  seletor vazios). Trocados pelos COLRv1 + `tech(color-COLRv1)` no `src` (Safari, sem COLRv1, cai no
  emoji do sistema). Conferido no Chromium headless: fonte antiga em branco, nova colorida.
- **Token:** `--font-emoji` em toda pilha de `tokens.css`, depois das fontes de texto e antes da
  genérica — vale para conversas, Chat interno, seletor de emoji e barra de reações.
- **Peso por tela:** sem emoji 0 KB; conversa típica 138 KiB (um recorte); bandeira 692 KiB
  (uma vez, depois cache).
- **Testes:** `src/styles/emoji-font.spec.ts` (5, inclui guarda de COLR/CPAL sem `SVG ` nos woff2);
  `vite build` verde.
- **Pendente:** validação na hml em Windows, Android e Mac (emoji recente, ex. 🫩 🪾, sem quadrado).

### 🚧 CRMLAB-120 — status da atendente: Online, Ocupado, Ausente e Offline (2026-10-26, aguardando validação)

Branch `feature/CRMLAB-120-status-usuario` (de `main` v1.40.0). Decisão D-286, migração 059.

- **Escolha:** a atendente troca o status pelo menu do próprio avatar na barra lateral ("Meu
  status": Online, Ocupado, Ausente). Offline não aparece no menu, e a API recusa esse valor. Fica em
  `users.presence_status`, então ao entrar de novo volta o último status escolhido.
- **Offline:** quando ela fecha a última aba, o sistema espera 20 s antes de marcar offline. Assim um
  F5 não faz o status piscar.
- **Ausente automático:** 30 min sem mexer em nenhuma aba. Quando ela volta a mexer, retorna ao status
  escolhido. Esse estado fica só em memória no hub WS.
- **Onde aparece:** bolinha no avatar da barra lateral, ao lado do nome na lista de usuários e no
  campo "Atendente" do contexto do paciente. Todo papel de laboratório vê.
- **API:** `GET /users/presence`, `PATCH /users/me/presence`. Evento WS `user.presence_changed { userId }`.
- **Testes:** backend `tests/users/presence.spec.ts` (11), `ws-hub.spec.ts` (+4 de presença),
  `route-tenant-isolation` (+2 rotas = 120). Frontend `PresenceDot.spec.tsx`,
  `useIdlePresence.spec.tsx`, `Sidebar.spec.tsx` (+3), `UserTable.spec.tsx` (+1), `ws.spec.ts` (+1).
- **Pendente:** validação na hml.

### 🚧 CRMLAB-128 — imagens gravadas em JPEG (2026-10-28, aguardando validação)

- **O que mudou:** imagem recebida pelo WhatsApp, anexada pela atendente, no chat interno ou na
  visita médica é gravada em JPEG (sharp, mozjpeg q82, foto endireitada, sem EXIF/GPS, fundo
  branco no lugar da transparência). Nome ganha `.jpg`; tipo e tamanho no banco são os do JPEG.
- **Fica como está:** figurinha, GIF/WebP/PNG animado, JPEG sem rotação nem GPS, HEIC (sharp
  pré-compilado não lê HEVC), imagem que falhar na conversão (grava o original, com log) e tudo o
  que já estava gravado. Decisões D-290 e D-291. Sem migração.
- **Testes:** `src/services/image-to-jpeg.spec.ts` (13), `tests/webhooks/evolution-webhook-media.spec.ts`
  (+4), `tests/conversations/attachments.spec.ts` (+1), `tests/internal-chat/attachments.spec.ts`
  (+1), `tests/visits/visit-record.spec.ts` (+1).
- **Pendente:** validação na hml (print PNG pela atendente, foto de celular girada, figurinha).

### 🚧 CRMLAB-124 — contato cadastrado não puxava o nome no Atendimento (2026-10-28, aguardando validação)

Branch `feature/CRMLAB-124-126-contatos-nome-e-rotulo` (de `main` v1.41.0). Decisões D-292 e
D-293, migração 060 (só dados).

- **Causa:** `conversations.patient_name` era cópia gravada quando a conversa nascia e não
  acompanhava o cadastro. **Correção:** nome do paciente propagado na escrita para todas as
  conversas dele (PATCH, cadastro completado, `findOrCreateByPhone`); perfil do WhatsApp segue
  sem sobrescrever o cadastrado. Migração 060 conserta os dados já gravados.
- **Hipótese 4:** cadastrar contato com número que já existia sem nome dava 409 e perdia o nome;
  agora completa o cadastro (D-293).
- **Testes:** `tests/patients/patients-conversation-name.spec.ts` (novo, 7),
  `tests/db/migration-060-patient-name-sync.spec.ts` (novo, 1).

### 🚧 CRMLAB-126 — "Pacientes" vira "Contatos" nas telas (2026-10-28, aguardando validação)

Mesma branch do CRMLAB-124. Decisão D-294, sem migração nem mudança de API.

- **Interface:** menu, lista, ficha, painel de contexto e busca do Atendimento, LGPD, inativação,
  Operação e ajudas falam "contato". Termos do LIS/Bitlab, Propostas e a variável `{paciente}`
  continuam "paciente" (lista completa no D-294).
- **Rota:** `/contacts` e `/contacts/:id`; `/patients[/:id]` redireciona (favoritos funcionam).
- **Testes:** 10 specs unitários atualizados; `e2e/workflows/flow-8-patient.spec.ts` com textos
  novos e +2 testes do redirect (e2e não executado neste worktree).

### 🚧 CRMLAB-123 — chat interno: ✓ enviada / ✓✓ lida (2026-10-28, aguardando validação)

Branch `feature/CRMLAB-123-chat-interno-leitura` (de `main` v1.41.0). Decisões D-300, D-301. Sem
migração.

- **Tique:** nas mensagens próprias, ✓ cinza (gravada) ou ✓✓ azul (lida) — o mesmo do atendimento.
  DM: o outro abriu depois dela. Canal: todos os membros ativos do tenant leram; o hover mostra
  "Lida por" e "Ainda não leram".
- **API:** `GET .../messages` devolve `readState` (uma consulta por canal, de `channel_reads`).
  `POST .../read` emite `internal_chat.channel_read { channelId, userId, readUpTo, lastReadAt }`
  quando passou de mensagem de outra pessoa (DM: só o outro; canal: tenant). A tela aplica o
  payload num store, **sem GET** (revisão: o evento de canal vai ao tenant inteiro — CRMLAB-122).
- **Canal aberto:** mensagem nova de outra pessoa marca como lida sozinha (aba visível), com os
  POSTs agrupados em 1,5 s.
- **Testes:** backend `tests/internal-chat/read-receipts.spec.ts` (8) + ajuste de shape em
  `internal-chat.spec.ts`. Frontend `InternalChat.read-receipts.spec.tsx` (10), `ws.spec.ts` (+1).
  E2E `flow-internal-chat-read-receipts.spec.ts` escrito, não executado.
- **Pendente:** validação na hml; e2e na integração.

### 🚧 CRMLAB-133 — sync do Bitlab não perde mais o orçamento salvo atrasado (2026-10-31, aguardando validação)

Branch `fix/CRMLAB-133-sync-janela-sobreposta` (de `main` v1.42.1). Decisão D-304. Sem migração e
sem variável nova.

- **Causa:** `DATA_ORÇAMENTO` é o início do orçamento. O salvo depois de outro mais novo ficava atrás
  da marca d'água e nunca era pedido (4 de 27 em 30/10: 71459, 71462, 71468, 71479).
- **Correção:** janela 3 h antes da marca; linha de antes da marca entra só se o orçamento ou o
  pagamento falta no CRM (ou o pagamento mudou de situação); rede diária às 03:00 (ontem + hoje) em
  `last_full_scan_on`.
- **Paliativo já em prod (31/10):** marca recuada para 25/10, +8 cartões.
- **Testes:** `lis-sync.spec.ts` (+4: o caso 71479, releitura sem gravar, marca que andou, pagamento e
  estorno atrasados), `lis-payments.spec.ts` (rede diária reescrita), `bitlab-client.spec.ts`
  (`changedAt`). Domínio LIS: 236 verdes.
- **Pendente:** validação na hml.

### 🚧 CRMLAB-134 — proteção contra nova restrição do WhatsApp por QR (2026-11-04, aguardando validação)

Branch `feature/CRMLAB-134-risco-restricao-whatsapp` (de `main` v1.42.2). Decisões D-305, D-306 e
D-307. **Migração 062** (índice parcial em `messages` + 3 colunas nulas em `tenant_channels`), sem
variável nova.

- **Contexto:** em 04/11 o número do Santé foi restringido por ~24 h ("mensagens automáticas ou em
  massa"). Primeiro contato medido: ≈5 por dia útil (83% respondidos); o volume total (≈400–650
  mensagens por dia útil) e o canal não oficial pesam mais. O teto é rede de segurança.
- **Primeiro contato (D-305):** `Conversation.patientHasWritten`; aviso no painel de envio do
  orçamento e nota fixa na Nova conversa (não bloqueiam).
- **Teto por hora (D-306):** regra `firstContactLimit` (padrão ligado, 8/h, 1–60) só no QR; acima,
  409 `FIRST_CONTACT_LIMIT_REACHED { limit, retryAt }` antes de gravar; Composer, anexo, orçamento,
  Nova conversa e "tentar de novo". Seção nova nas Regras.
- **Motivo da queda (D-307):** `lastDisconnect` no status; faixa em Canais quando foi 401.
- **Testes:** backend `crmlab134-first-contact.spec.ts` (13), `evolution-webhook.spec.ts` (+4),
  `funnel-rules.spec.ts` (+1), shape em `list.spec.ts`. Frontend `SendProposalPanel.spec.tsx` (+2),
  `Channels.spec.tsx` (+3), `Rules.spec.tsx` (+1), `NewConversation.spec.tsx` (+1).
- **Pendente:** validação na hml; o Santé herda o teto ligado (8/h) no deploy.

### ✅ CRMLAB-135 — WhatsApp Cloud API (Meta direta): frente F0, contrato (2026-11-04, só docs; épico validado na hml em 2026-11-07)

Branch `docs/CRMLAB-135-contrato-cloud-api`. Decisões **D-308..D-313**. Nenhum código nesta frente.

- **Contrato escrito:** modo do canal e credenciais (D-308, API_CONTRACTS §6.2, SCHEMA §47);
  templates — CRMLAB-136 (D-309); janela de 24 h — CRMLAB-137 (D-310, `WHATSAPP_WINDOW_CLOSED`);
  webhook — CRMLAB-139 (D-311, §2b); custo e tabela de preços — CRMLAB-141 (D-312); serviço em SERVICES §35.
- **Pedidos às frentes de código:** migração 063 (SCHEMA §47); `shared/types/` + `ApiErrorCode`
  (`WHATSAPP_WINDOW_CLOSED`, `CHANNEL_CLOUD_API_NOT_CONFIGURED`, `CHANNEL_CLOUD_API_UNAVAILABLE`);
  env `WHATSAPP_WEBHOOK_VERIFY_TOKEN` e `WHATSAPP_FREE_SERVICE_MONTHLY`; frente UI (PAGES §10 ainda
  diz "sem volta para `cloud_api`", superado por D-308).
- **CRMLAB-140 (anexos pela Cloud API):** entregue pelo D-314 (era a pendência do D-313): upload de mídia à
  Meta no envio e download autenticado no recebimento.


### ✅ CRMLAB-138 — modo do canal WhatsApp por laboratório (2026-11-05, validado na hml em 2026-11-07)

Branch `feature/CRMLAB-138-canal-modo-cloud`, sobre o contrato do CRMLAB-135. Decisão D-308
(emendada em 05/11: itens 3 e 5).

- **Rota nova:** `PUT /settings/channels/whatsapp/mode` (admin), no inventário de isolamento (122 rotas).
- **Token da Meta em coluna própria** (`cloud_api_token`, migração 063, que também traz o `waba_id`
  VARCHAR(64)). `api_token` fica só para a apikey do QR. A migração move o token das linhas já em
  `cloud_api` e não toca nas linhas em `qr` (Santé). Troca `qr ⇄ cloud_api` reversível.
- **Sem reserva de env** para número, WABA e token da Meta no envio real (D-308 item 5, aprovado).
  Mock (`WHATSAPP_API_URL` vazia) vale fora de produção; em `NODE_ENV=production` só com
  `WHATSAPP_CLOUD_API_MOCK=true` (hml). Prod sem URL recusa a Cloud API com 503.
- **`CHANNEL_CLOUD_API_NOT_CONFIGURED` antes de gravar** (texto, anexo, "tentar de novo"; o cartão
  passa pelo mesmo envio), `details: { missing }`.
- **GET** devolve `cloudApiConfigured`; a tela troca o modo pelo PUT (PATCH das credenciais antes,
  quando digitadas).
- **Migrações por card:** 063 = 138, 064 = 136, 065 = 141 (SCHEMA §47 atualizado).
- **Testes:** `channel-mode.spec.ts` (32), `cloud-api-not-configured.spec.ts` (5),
  `migration-063-cloud-api-token.spec.ts` (1), +casos em `send-from-card` e `start-whatsapp`;
  `credentials.spec.ts` e `route-tenant-isolation.spec.ts` ajustados; frontend `Channels.spec.tsx`
  (26) e `NewConversation` (+1); e2e `flow-14` ajustado (não roda localmente).
- **Validação:** revisão independente por agente Opus 5.5 (sem as conclusões de quem desenvolveu).
  1ª rodada: 3 bloqueantes e 6 a corrigir. 2ª rodada: 1 bloqueante (sync prod→hml não zerava
  `cloud_api_token`) e 6 a corrigir (`connected_at` mexido em `qr`, "Salvar WABA" vazio apagava,
  volta para QR pela tela, `conversationId` no 409 da Nova conversa, testes de migração/cartão/
  guardas, docs atrasados). Todos tratados. 3ª rodada: 1 bloqueante (e2e do fluxo 14 com o Beta em
  `cloud_api`) e 5 a corrigir (pré-checagem depois de reabrir a encerrada, SQL de rollback que
  mandaria a apikey do QR para a Meta, erros faltando no retry/resend, QR ainda pareado em
  `cloud_api`, `connected_at` na troca). Decisões do Michel: QR pareado = aceita e avisa; mock não
  exige credencial no PUT. Todos tratados. 4ª rodada: nenhum bloqueante; a corrigir: SQL de
  rollback incompleto, faltava o reaplique depois do rollback, e o mock em produção (prod e hml com
  o mesmo `NODE_ENV`, mensagem "enviada" sem chegar). Decisão do Michel: mock em produção só com
  `WHATSAPP_CLOUD_API_MOCK=true`, ligado só na hml. Tratados, mais o 409 na Nova conversa da tela.
  5ª rodada: nenhum bloqueante; a corrigir: 503 faltando no API_ERRORS e nas listas de erro,
  `conversationId` no 503 da Nova conversa, e o reaplique transformando o marcador `''` em
  "revogado". Tratados, mais aviso no boot se `WHATSAPP_CLOUD_API_MOCK=true` em produção.
- **Volta para QR na tela:** com termo aceito, só `PUT /mode` (sem `POST /connect`, que abriria
  outro socket no Evolution).
- **Antes do deploy em prod (conferir):**
  1. `SELECT tenant_id, connection_mode, api_token IS NOT NULL AS tem_token, api_token = '' AS revogado
     FROM tenant_channels WHERE channel = 'whatsapp';` e se `WHATSAPP_API_TOKEN`/`WHATSAPP_API_URL`
     estão preenchidas no `.env` de prod. Laboratório em `cloud_api` real que dependia da env passa
     a receber `CHANNEL_CLOUD_API_NOT_CONFIGURED`. Com `WHATSAPP_API_URL` vazia em prod, todo envio
     de laboratório em `cloud_api` passa a dar 503 `CHANNEL_CLOUD_API_UNAVAILABLE` (antes "saía"
     pelo mock sem chegar). Conferir quem está em `cloud_api` com conversa WhatsApp ativa.
  1b. **hml:** acrescentar `WHATSAPP_CLOUD_API_MOCK=true` no `/opt/crm-lab-homolog/.env` antes do
     deploy (ENVIRONMENTS §6), senão o laboratório de treinamento (Laboratorio Teste, `cloud_api`
     mock) passa a recusar envio.
  2. **Ordem:** o `deploy.sh` roda a migração antes do `up -d`; nos segundos entre um e outro a
     imagem antiga lê `api_token` NULL nas linhas `cloud_api` e cairia na env. Só importa se
     `WHATSAPP_API_URL` e `WHATSAPP_API_TOKEN` estiverem preenchidas em prod (conferir no item 1).
  3. **Rollback de imagem depois da 063** (a imagem antiga lê o token da Meta em `api_token`). Toda
     linha `cloud_api` com token da Meta recebe esse token em `api_token`, **sobrescrevendo** a apikey
     do QR que estiver lá (senão a imagem antiga mandaria a apikey do Evolution para a Meta). Essas
     linhas perdem o pareamento QR guardado: voltar a elas para QR exige "Conectar WhatsApp" de novo.
     Linhas `cloud_api` **sem** token da Meta mas com a apikey do QR (foram de `qr` para `cloud_api`
     no mock) recebem `''` (revogado, e não NULL: NULL faria a imagem antiga cair no
     `WHATSAPP_API_TOKEN` da instalação, D-308 item 5).
     ```sql
     UPDATE tenant_channels SET api_token = cloud_api_token
      WHERE channel = 'whatsapp' AND connection_mode = 'cloud_api'
        AND cloud_api_token IS NOT NULL;
     UPDATE tenant_channels SET api_token = ''
      WHERE channel = 'whatsapp' AND connection_mode = 'cloud_api'
        AND cloud_api_token IS NULL AND api_token IS NOT NULL;
     ```
     As linhas em `qr` (Santé) não mudam em nenhum dos sentidos.
  4. **Voltar para a imagem nova depois de um rollback:** o migrador não roda a 063 de novo, e na
     imagem antiga um token gravado pelo PATCH foi para `api_token`. Reaplicar o movimento **antes**
     de subir a imagem nova (sem a guarda `cloud_api_token IS NULL`, para o token novo vencer):
     ```sql
     UPDATE tenant_channels
        SET cloud_api_token = CASE WHEN api_token = '' AND cloud_api_token IS NULL THEN NULL
                                   ELSE api_token END,
            api_token = NULL
      WHERE channel = 'whatsapp' AND connection_mode = 'cloud_api' AND api_token IS NOT NULL;
     ```
     O `CASE` separa o `''` que o rollback pôs como marcador (linha sem token da Meta,
     `cloud_api_token` NULL) de um token revogado de verdade: o marcador volta a NULL ("nunca
     configurou"). Sem isto, a imagem nova leria o token da Meta como apikey do QR se o
     laboratório voltasse para `qr` só pelo `PUT`.
- **Automações:** auto-resposta (D-264), reengajamento (D-214) e teto de primeiro contato (D-306)
  já filtram `isQrWhatsAppActive` — continuam só QR (D-308 item 6), nada a fazer no 137/139.
- **Em aberto (sugestões da 4ª rodada, fora do escopo):** reação e editar/apagar em `cloud_api`
  sem credencial devolvem `MESSAGE_SEND_FAILED` (D-308 lista texto, anexo, retry e cartão); a Nova
  conversa reabre a encerrada antes do 409, como já faz com o teto de D-306; `connected_at` é uma
  coluna só para os dois provedores quando o QR segue pareado em `cloud_api`.

### ✅ CRMLAB-142 — runbook do Santé para a API oficial (2026-11-06, validado na hml em 2026-11-07)

Branch `docs/CRMLAB-142-runbook-sante-cloud-api` (só documentação), sobre o CRMLAB-140.
`docs/guides/MIGRACAO_SANTE.md` §4: pré-requisitos, coexistência × migração completa (decisão do
Michel em 06/11: os dois caminhos descritos, escolha registrada no dia), ensaio em homologação com o
número de teste da Meta, passo a passo do dia em prod, depois da troca (monitor do CRMLAB-99 deixa de
valer), plano de volta. Itens de regra da Meta marcados "(conferir na Meta)".
- **§4.0** (alinhamento com as gestoras em 06/11/2026: Santé contrata a API direto com a Meta,
  mensalidade nova a partir de 25/11) escrita por outra sessão e comitada junto.
- **Validação:** revisão independente por agente Opus 5.5. 1 bloqueante: no dia da troca o número
  começava a falar pela Meta antes de o callback de prod e o `phone_number_id` estarem no CRM (avisos
  descartados com 200, sem reentrega) — reordenado: callback e cadastro antes, modo por último. A
  corrigir, todos tratados: segredo do webhook do laboratório (vence a env), app inscrito na WABA,
  volta da hml ao mock (é a URL que liga a Meta, não o `MOCK`), volta da coexistência exige tirar o
  callback (o webhook não olha o modo), versão pelo rodapé/tag da imagem; sugestões aplicadas (alerta
  esperado ao desconectar o QR, sem monitor para a API oficial, PIN, nome de exibição, limites,
  rótulos reais da tela, roteiro do ensaio).
- **2026-11-12 — ensaio em PRODUÇÃO no portfólio do Santé** (tenant `teste`, app "CRM Lab - Santé",
  número de teste): receber, responder (tiques até lido), foto/PDF/áudio do celular e foto/PDF do CRM
  ✅. Recado de voz do CRM não toca no iPhone → **CRMLAB-147**; mensagem do WhatsApp em conversa
  `direct` não é respondida → **CRMLAB-148**. `.env` de prod com as envs da Meta. Registro em
  MIGRACAO_SANTE §4.3.2; roteiro reaproveitável na skill `.claude/skills/cloud-api-meta`.


### ✅ CRMLAB-140 — anexos pela Cloud API (2026-11-06, validado na hml em 2026-11-07)

Branch `feature/CRMLAB-140-anexos-cloud-api`, empilhada sobre o CRMLAB-141. Decisão D-314 (supera
D-313). Decisões do Michel em 06/11: recado de voz convertido no servidor; formato não aceito pela
Meta recusado com aviso; o card inclui o recebimento.

- **Envio:** `HttpWhatsAppDriver.sendMedia` sobe em `/{phone_number_id}/media` (multipart) e manda por
  id (legenda menos em áudio, `filename` em documento, citação). `audio/webm` → OGG/Opus por ffmpeg
  (`lib/audio-to-ogg.ts`); **ffmpeg entra na imagem do backend** (`apk add`).
- **Recusa antes de gravar:** `MessageService.assertCloudMediaAccepted` na rota de anexo, sobre o
  arquivo já em JPEG: formato fora de `CLOUD_API_MEDIA_RULES` → 400 `cloud_api_media_type`; foto
  acima de 5 MB → 413 `cloud_api_image_limit`. A tela mostra o aviso por arquivo
  (`lib/cloud-api-media.ts`).
- **Recebimento:** o webhook baixa a mídia (`GET /{media_id}` + `GET url`, Bearer só para host da
  Meta, teto de 15 MiB, 10 s por chamada) e grava como no QR; falha → aviso de texto do 139, log
  `whatsapp.inbound_media_fallback`. Reentrega não baixa de novo.
- **Testes:** `graph-media.spec.ts` (12, Graph API falsa: upload, envio por id, WebM→OGG, recusa
  sem chamar a Meta, download, teto, host fora da Meta, erros); `crmlab140-anexos.spec.ts` (12 + 2
  com ffmpeg real, que pulam onde não há ffmpeg): CSV recusado, foto de 5 MB+, QR intacto, documento
  e foto recebidos, reentrega, fallback. Frontend `cloud-api-media.spec.ts` (3).
- **Validação:** revisão independente por agente Opus 5.5. 1ª rodada: nenhum bloqueante; a corrigir:
  PNG animado passava (o sniff o rotula `image/png`), ordem das checagens (janela vinha antes do
  formato), envio de mídia podendo passar dos 60 s do proxy (3 tentativas de até 100 s, repetindo
  erro que não muda) e "tentar de novo" sem conferir o formato. Todos tratados: formato antes da
  janela (contrato emendado), conversão e conferência fora da fila, 2 tentativas com upload de 12 s,
  ffmpeg de 15 s e mono, conferência no reenvio; sugestões aplicadas (leitura do download com teto,
  código de erro da Meta no log do upload, JSDoc no lugar, hosts no DEPLOYMENT). Testes: +2 no
  driver (sem content-length acima do teto, redirecionamento), +6 na integração (APNG e GIF animado,
  janela fechada + CSV, reenvio de anexo do QR, figurinha e recado de voz recebidos, fila).
- **Limitações conhecidas:** download dentro do webhook, em série (lote com muita mídia demora para
  responder; a reentrega da Meta é idempotente); reentrega SIMULTÂNEA pode deixar um arquivo a mais
  ligado à mesma mensagem (mesmo padrão do QR).
- **Para validar em hml:** número de teste da Meta — enviar foto/PDF/recado de voz e receber foto e
  PDF do celular.


### ✅ CRMLAB-141 — custo estimado da Cloud API (2026-11-06, validado na hml em 2026-11-07)

Branch `feature/CRMLAB-141-custo-cloud-api`, empilhada sobre o CRMLAB-139. Decisão D-312 (com a nota
"Implementado no CRMLAB-141").

- **Migração 065:** `messages.pricing_category` (CHECK das quatro) e `whatsapp_price_table` global
  com o seed oficial de 01/10/2026; `crm_app` só lê. Nos testes, a tabela é de referência (o reset
  não a zera).
- **Categoria no envio:** gravada na confirmação do envio que saiu pela Cloud API (`SendResult.via`):
  modelo = categoria do modelo, texto/anexo = `service`; `qr` e envio que falhou ficam `NULL`.
- **Status da Meta:** `pricing.category` corrige a categoria (vale mesmo com status repetido); fora
  das quatro, ignorado com log `whatsapp.pricing_category_ignored`.
- **Rota nova:** `GET /settings/channels/whatsapp/usage?month=` (gestor/admin; inventário de
  isolamento passa a 124 rotas). Franquia de `service` por ordem de envio, preço vigente na data de
  cada mensagem, mês civil de São Paulo, só `sent`+, só o que o CRM enviou.
- **Env nova (opcional):** `WHATSAPP_FREE_SERVICE_MONTHLY` (default 1000), no `.env.example` e no
  `docker-compose.prod.yml`.
- **Tela:** seção "Uso e custo do WhatsApp (API oficial)" em Canais & Equipe, só em `cloud_api`
  (PAGES §10).
- **Testes:** `crmlab141-custo.spec.ts` (12): categoria no envio (cloud_api texto/modelo/anexo,
  "tentar de novo" pela Meta e depois pelo QR, qr, falha),
  correção pelo status e categoria desconhecida, isolamento entre laboratórios, relatório (franquia,
  reajuste no meio do mês, virada de mês no fuso, `failed`/`pending`/sem categoria fora), mês
  default, mês inválido/repetido/futuro/ano 0000, atendente 403, seed e permissão só de leitura,
  virada no início e no fim do mês. Frontend: `Channels.spec.tsx` (+4: bloco, qr, carga/erro, mês
  futuro); helper `queryError` em `test/query-mocks.ts`. O reset dos testes devolve a tabela de
  preços ao seed.
- **Validação:** revisão independente por agente Opus 5.5. 1ª rodada: nenhum bloqueante; a corrigir:
  reenvio pelo QR mantinha a categoria da Meta, `month=0000-01` dava 500, testes de anexo/"tentar de
  novo"/virada do início do mês/carga e erro da tela. Todos tratados; sugestões aplicadas (tipo da
  categoria, reset da tabela de preços, mês validado na tela, tabela mantida ao trocar de mês).
  Ficou para decisão: regra de preço da Meta (serviço grátis e `pricing.billable`).


### ✅ CRMLAB-139 — webhook da Meta (2026-11-06, validado na hml em 2026-11-07)

Branch `feature/CRMLAB-139-webhook-meta`, empilhada sobre o CRMLAB-136. Decisão D-311 (e emenda de
06/11 ao D-313).

- **Verificação da URL:** `GET /webhooks/whatsapp/:tenant` devolve o `hub.challenge` (texto puro)
  com `hub.verify_token` = `WHATSAPP_WEBHOOK_VERIFY_TOKEN` (tempo constante), laboratório conhecido e
  canal ligado; qualquer outro caso, 403 sem corpo. **Env nova** (prod/hml, `.env.example` e
  `docker-compose.prod.yml`): sem ela a Meta não aceita a URL.
- **Mensagens e status na mesma URL:** o `POST /webhooks/whatsapp/:tenant` agora trata os dois (a
  Meta não usa a rota `/status`, que fica por compatibilidade). Status nunca regride (D-225) e o
  `UPDATE` filtra `tenant_id` explicitamente; `failed` loga só o `errors[0].code`.
- **Número do laboratório (falha fechado):** `value.metadata.phone_number_id` diferente ou ausente →
  `value` descartado com log; laboratório sem número configurado não recebe aviso da Meta. Formato
  plano só com o driver mock.
- **Aviso da Meta fora do anti-replay** (a Meta reentrega o mesmo corpo; dedupe por wamid).
- **Tipos recebidos:** texto, botão de modelo, lista/botão interativo, localização e contato viram
  texto legível; mídia entra como texto com o aviso "[Recebido pela API oficial: imagem — o anexo
  ainda não aparece no CRM. Se precisar, peça ao paciente que descreva por texto.]" (legenda antes;
  documento com o nome do arquivo), `received_via = 'cloud_api'` — emenda ao D-313. Reação vira
  reação (D-222); `system`/`request_welcome` ignorados; `context.id` vira citação.
- **Verificação:** `hub.challenge` restrito a `[A-Za-z0-9._-]{1,256}`; token comparado por hash
  (não vaza o tamanho).
- **`pricing.category` do status:** entregue no CRMLAB-141 (coluna da 065).
- **Testes:** `crmlab139-webhook-meta.spec.ts` (26): verificação (ok, token/modo/challenge errados,
  challenge inválido/longo/repetido, sem env, canal desligado, tenant desconhecido), status no POST
  principal sem regressão, `failed`, isolamento do mesmo id externo entre laboratórios, mensagem +
  status no mesmo aviso, reentrega byte a byte, `phone_number_id` divergente/ausente, laboratório
  sem número, lote com dois números, formato plano só no mock, reação, tipos ignorados, botão/lista/
  localização/contato, citação, mídia recebida, rota `/status` antiga. `credentials.spec.ts` e
  `channel-security.spec.ts` passam a cadastrar o número (sem ele, recusa).
- **Validação:** revisão independente por agente Opus 5.5. 1ª rodada: 1 bloqueante (conferência do
  número deixava passar laboratório sem número ou aviso sem `metadata`) e 6 a corrigir (callback
  único por app no DEPLOYMENT, reação virando fala e reabrindo conversa, botão/lista perdidos, texto
  do aviso, contrato contraditório sobre `pricing.category`, cabeçalho do controller) + sugestões
  (anti-replay, challenge, tamanho do token, formato plano, logs, citação). Todos tratados.
  2ª rodada: nenhum bloqueante; a corrigir: corpo com `entry[]` vazio ou todo descartado ainda caía
  no formato plano (mensagem gravada sem wamid, status mudado), contrato antigo dizendo que o plano
  é sempre aceito, e testes de log/WS/conversa encerrada. Todos tratados; sugestões aplicadas (log
  de tipo ignorado e de status fora do mapa, `trim` na conferência do número, token de verificação
  no log do proxy no DEPLOYMENT, reação reentregue fora de ordem registrada como limitação no D-311).
  Testes do spec: 26.
- **Para ligar em hml/prod:** definir `WHATSAPP_WEBHOOK_VERIFY_TOKEN`; no painel da Meta, callback
  `https://<domínio>/api/v1/webhooks/whatsapp/<slug>` e o mesmo token; assinar `messages`.


### ✅ CRMLAB-136 — modelos aprovados da Meta (2026-11-06, validado na hml em 2026-11-07)

Branch `feature/CRMLAB-136-templates`, empilhada sobre o CRMLAB-137. Decisão D-309 (complemento de
06/11: Nova conversa por modelo e `template_variables`).

- **Lista:** `GET /whatsapp/templates` (atendente/gestor/admin; no inventário de isolamento, 123
  rotas). Só `APPROVED` + `MARKETING|UTILITY`, um único `BODY` de texto, variáveis posicionais
  `{{1}}..{{n}}`; ordem `name, language`. Cache de 5 min por laboratório, **compartilhado** entre a
  lista e a conferência do envio; a chave leva uma impressão das credenciais (trocar credencial ou
  modo invalida). Meta fora do ar → 503 `reason: meta_unreachable`. Paginação só da mesma origem
  (o token não vai para outro host).
- **Envio:** `template` exclusivo de `content` (sem citação, anexo nem tipo). Ordem: credencial →
  modelo → janela; o modelo é conferido antes de reabrir/assumir (D-273) e não depende da janela.
  Variáveis: 1..1024, sem quebra de linha/tab/5+ espaços; corpo preenchido ≤ 1024. Participante:
  sem `*Nome*`, `attributed_to` da dona mantido.
- **"Tentar de novo":** reenvia o mesmo modelo (`messages.template_variables`); canal já em `qr` →
  400 e a mensagem continua `failed`.
- **Nova conversa:** aceita `template`; credencial e modelo conferidos antes de criar (número novo
  não fica vazio).
- **Migração 064:** `template_name`, `template_language`, `template_category` (CHECK) e
  `template_variables` (JSONB) em `messages`. Rollback: `ALTER TABLE messages DROP COLUMN
  template_variables, DROP COLUMN template_category, DROP COLUMN template_language, DROP COLUMN
  template_name; DELETE FROM schema_migrations WHERE name = '064_message_template.sql';`.
- **Tela:** "Enviar modelo" no aviso da janela (modal com modelo, variáveis e prévia; erro mantém o
  modal; lista com erro mostra "Tentar de novo"; sem modelo, o motivo fica visível). Nova conversa
  abre em "Modelo aprovado" quando há modelos. Selo "Modelo" no balão.
- **Mock:** `MockWhatsAppDriver` tem dois modelos (`retomar_atendimento`, `lembrete_coleta`) — é o
  que a hml com `WHATSAPP_CLOUD_API_MOCK=true` mostra.
- **Validação:** revisão independente por agente Opus 5.5 (sem as conclusões de quem desenvolveu).
  1ª rodada: nenhum bloqueante; a corrigir: atribuição do participante, cache por instância (lista ×
  envio divergindo), mensagem "a conversa foi criada" num 409/503 anterior à criação, erro da lista
  aparecendo como "nenhum modelo", variável com quebra de linha/tab, corpo preenchido longo demais,
  chave do erro de variável, "tentar de novo" com o canal já em `qr`, modelo removido continuando na
  tela. Todos tratados, com testes.
- **Fica para depois:** a Nova conversa confere o modelo antes do 409 de dono (com a Meta fora do ar,
  quem pede número de outra atendente vê 503 em vez de `CONVERSATION_ALREADY_ASSIGNED`); o "tentar
  de novo" não reconfere se o modelo ainda está aprovado (a Meta recusa e volta a `failed`).
- **Testes:** `crmlab136-templates.spec.ts` (28), `graph-templates.spec.ts` (5, Graph API falsa);
  frontend `Composer.template.spec.tsx` (7) e `NewConversation` (+5); specs de formato e de
  isolamento ajustadas. Envio real contra a Meta: verificação manual com número de teste.


### ✅ CRMLAB-137 — janela de 24 h da Cloud API (2026-11-05, validado na hml em 2026-11-07)

Branch `feature/CRMLAB-137-janela-24h-v2`, empilhada sobre o CRMLAB-138. Decisão D-310.

- **Regra:** em `cloud_api`, texto livre e anexo só saem se a última mensagem **não apagada** do
  paciente tem menos de 24 h (relógio do banco). Fora disso, `WHATSAPP_WINDOW_CLOSED` (409,
  `details: { conversationId, lastPatientMessageAt, windowClosedAt }`), antes de gravar: texto,
  anexo, "tentar de novo", cartão (`/send`, `/resend`) e Nova conversa (a conversa fica criada).
- **Ordem:** `CHANNEL_CLOUD_API_NOT_CONFIGURED`/`UNAVAILABLE` → `WHATSAPP_WINDOW_CLOSED`, na
  pré-checagem do controller, antes de reabrir a encerrada, assumir ou guardar mídia (D-273).
- **Tela:** `whatsappWindow` só em `GET /conversations/:id` (decisão de 05/11: não na listagem),
  com `remainingSeconds` do servidor. O Composer bloqueia texto, anexo e áudio com a janela
  fechada, e o rascunho fica. A Nova conversa avisa que o primeiro contato é só por modelo (CRMLAB-136).
- **Modo `qr`:** nenhuma regra muda.
- **Nova conversa sobre conversa existente:** credencial e janela checadas antes de reabrir ou
  trocar o canal (o 409 não muda nada nela); número novo fica criado, vazio.
- **Validação:** revisão independente por agente Opus 5.5. 1ª rodada: nenhum bloqueante; a corrigir:
  arrastar arquivo e anexos em sequência ignoravam a janela fechada pela contagem, Nova conversa
  reabria/trocava canal antes do 409, docs (erros, SERVICES §35, Composer) e testes. Tratados.
  2ª rodada (Opus 5.5, agente novo): nenhum bloqueante; a corrigir: Nova conversa recusava a janela
  antes do `CONVERSATION_ALREADY_ASSIGNED` (agora o dono vem primeiro, sem `conversationId`); o modal
  dizia "a conversa foi criada / primeiro contato" também para conversa que já existia (backend manda
  `created` no `details` da Nova conversa, documentado em API_CONTRACTS); "tentar de novo" e envio do
  cartão mostravam o texto cru do servidor (tratado no `error-handler`); testes de outro canal com a
  janela fechada, dono antes da janela, fronteira de 24 h e conversa não-WhatsApp em `cloud_api`.
  Sugestões feitas: contagem do Composer sem desconto em dobro e parada quando fecha; `now()` em UTC.
- **Emenda ao D-310 (aprovada pelo Michel em 05/11):** a janela só conta fala do paciente que chegou
  pelo webhook da Meta (`messages.received_via = 'cloud_api'`; o do QR grava `evolution`) depois de o
  canal entrar em `cloud_api` (`tenant_channels.cloud_api_since`). **Migração 066** com trigger;
  linhas já em `cloud_api` ganham agora (UTC) na migração. Rollback: `DROP TRIGGER
  trg_tenant_channels_cloud_api_since ON tenant_channels; DROP FUNCTION
  tenant_channels_cloud_api_since(); ALTER TABLE tenant_channels DROP COLUMN cloud_api_since; ALTER
  TABLE messages DROP COLUMN received_via; DELETE FROM schema_migrations WHERE name =
  '066_channel_cloud_api_since.sql';` (e voltar o código junto). Revisão Opus da emenda: sem
  bloqueante; tratados a origem pelo QR (o 1º desenho usava `external_message_id`, que o QR também
  grava), UTC no trigger, só o canal `whatsapp` e testes do trigger.
- **Pendências antes do PR:**
  - **Seed e e2e:** o seed (dev e e2e) cria o WhatsApp em `cloud_api` (DEFAULT da coluna) com falas
    do paciente de dias atrás e sem origem — com a janela (desde o 1º commit do 137), os envios do
    e2e (ex. `flow-8-patient` `sendMessages`) devem dar 409. Não roda nesta máquina (TLS); ajustar
    o seed (fala recente com `received_via = 'cloud_api'` e `cloud_api_since` anterior) e validar
    no CI.
    **Feito na integração `integ/cloud-api` (06/11/2026):** o seed e2e põe as falas nas últimas 3 h,
    a do paciente com `received_via = 'cloud_api'`, e o `insertTenantChannel` volta o
    `cloud_api_since` para a criação do canal.
  - **Treino na hml:** o Laboratório Teste está em `cloud_api` (mock) e o `~/treino-mensagem.sh`
    injeta falas pelo webhook Evolution — depois deste card elas não abrem a janela. Trocar o
    script para `POST /webhooks/whatsapp/<slug>` (formato Meta, assinado) no deploy da hml.
- **Fica para depois (sugestões da 2ª revisão, sem efeito no banco):** reação e "digitando" sem
  checar a janela (a Meta recusa → `MESSAGE_SEND_FAILED`); laboratório sem linha em
  `tenant_channels` com o mock não passa pela janela; Nova conversa com número novo em `cloud_api`
  sempre cria conversa vazia (resolver com o CRMLAB-136, que traz os modelos); botão "Tentar de novo"
  e prévia de anexo ativos com a janela fechada (o servidor recusa); `aria-live` fixo no aviso.
- **Em aberto (ambiguidades, fora do escopo):** mensagens do paciente recebidas pelo QR antes da troca
  para `cloud_api` contam para a janela (a Meta pode recusar com 131047, D-310 item 4 cobre);
  `tenant_channels.is_active = FALSE` não muda a regra da janela.
- **Testes:** `crmlab137-janela-24h.spec.ts` (17), cartão (`/send`, `/resend`) e Nova conversa
  (número novo e conversa encerrada) com janela fechada; frontend `Composer.window.spec.tsx` (5) e
  `NewConversation` (+1).

### 🔄 CRMLAB-143 — menu lateral enxuto + Cadastros em abas (2026-11-09, aguardando validação)

Branch `feature/CRMLAB-143-menu-lateral-cadastros`, sobre a main v1.44.0. Decisão D-315. Só frontend.

- **Trilho:** soltos = Atendimento, Contatos, Propostas, Vendas, Chat Interno; grupo "Comunicação"
  removido; Gestão sem Conversão e Decisões (rotas e telas continuam, só saem do menu);
  Configurações com 5 itens (Cadastros, Regras, Canais & Equipe, Integração LIS, Personalização).
- **Cadastros:** `pages/Settings/Registers.tsx` — faixa de abas (`SegmentedControl`) como layout de
  rota sobre Usuários, Exames, Respostas rápidas, Atendentes e Convênios, cada uma no endereço de
  sempre; `/settings/registers` redireciona para a primeira aba do perfil.
- **Minha conta** no menu do usuário; **grupos fechados por padrão**, exceto o da tela atual.
- **Testes:** `route-config.spec.ts`, `Sidebar.spec.tsx`, `sidebar-groups.store.spec.ts` e
  `Registers.spec.tsx` (novo).
- **Ajustes da validação (09/11, commit na branch do CRMLAB-144, que é a que sobe na hml):** ordem
  dos soltos = Atendimento, Chat Interno, Propostas, Vendas, Contatos; Conferência também escondida;
  abas de Cadastros/Regras com destaque (`size="md"`) e alinhadas ao título (`PageTabsContext`);
  filtro Exames | Pacotes compacto ao lado da busca.
- **Decidido pelo Michel (09/11):** Conversão, Decisões e Conferência ficam escondidas do menu por
  enquanto; o código continua.

### 🔄 CRMLAB-144 — Regras em abas (2026-11-09, aguardando validação)

Branch `feature/CRMLAB-144-regras-em-abas`, empilhada sobre o CRMLAB-143. Decisão D-316. Só frontend.

- `pages/Settings/Rules.tsx`: abas Funil, Mensagens, Comercial e Feriados (`SegmentedControl`);
  seções sempre montadas, aba inativa escondida; um [Salvar regras] para Funil + Mensagens, com
  aviso quando o bloqueio está na outra aba; `#secao` abre a aba da seção.
- **Testes:** `Rules.spec.tsx` — abas por perfil, rascunho preservado na troca, bloqueio na outra
  aba, âncora `#comissoes`; os testes antigos das seções abrem a aba pela âncora.

### ✅ CRMLAB-146 — aprovação sai do chat; canal vira `Avisos gerais` (2026-11-12, validado na hml, v1.46.0)

Branch `feature/CRMLAB-146-canal-avisos-gerais`. Decisão D-318. Migração 067 (renomeia `Geral` /
`Avisos gerais` e arquiva os posts antigos de aprovação). Decisões volta ao menu com contador e com
[Aprovar]/[Rejeitar]; o gestor é avisado de pedido novo por lá.

### 🔄 CRMLAB-145 — padrão visual único de página (2026-11-10, aguardando validação)

Branch `feature/CRMLAB-145-padrao-visual-telas`, empilhada sobre o CRMLAB-144. Decisão D-317. Só frontend.

- `layout/PageContainer.tsx`: contêiner único (1600px, 28/32/48, à esquerda) + `fill` para o funil.
- Convertidas ao padrão: Catálogo, Usuários, Personalização, Conversão, Propostas (fill),
  Resultados (sem `wide`/`compact`), Agenda (margem lateral).
- Conteúdo: Regras e Canais & Equipe em duas colunas ≥ 1500px; filtros e seletores contidos em
  Usuários, Médicos, Vendas, Busca Ativa, Atendentes e Catálogo.
- **Validação visual:** 24 telas capturadas em navegador (1920px e amostra em 1366px) com o
  dataset de E2E; título em 308px em todas. Suíte do frontend: 157 arquivos / 2.134 testes.
- **Sem mudança (de propósito):** Integração LIS e Minha Conta seguem como formulário estreito à
  esquerda; inbox, orçamento, chat interno e agenda seguem em painel cheio.

### 🔄 CRMLAB-147 + CRMLAB-148 — recado de voz no iPhone e conversa `direct` (2026-11-12, aguardando validação)

Branch `feature/CRMLAB-147-148-audio-iphone-conversa-direct`. Decisões D-319 e D-320.

- **147:** `lib/audio-to-ogg.ts` com os argumentos que tocam no iPhone (`FFMPEG_OGG_ARGS`, 1 pacote Opus
  por página) e `audio.voice = true` no áudio convertido (`OutboundMedia.voice`).
- **148:** mensagem do WhatsApp promove a conversa `direct`/`web`/`sms` do telefone para `whatsapp`
  (audit `update_conversation_channel`); resposta em conversa de outro canal com mensagem do paciente
  vinda do WhatsApp → `CONFLICT` `channel_not_whatsapp`, nada gravado; toast explica na tela.
- **Testes:** `graph-media.spec.ts` (+1, `voice`), `crmlab140-anexos.spec.ts` (+3: argumentos, `voice`
  pela fila, páginas curtas com ffmpeg real — pulado sem ffmpeg na máquina), `crmlab148-conversa-direct.spec.ts`
  (3), `error-handler.spec.ts` (+2).

### 🔄 CRMLAB-149 — modal "Lançar venda" em série (2026-11-13, aguardando validação)

Branch `feature/CRMLAB-149-vendas-modal-continuo`. `Modal` ganhou `dismissible` (padrão `true`; as
outras telas não mudam). Em `/sales` o modal usa `dismissible={false}`: só fecha pelo × ou Cancelar.
Ao lançar, continua aberto e limpa tipo/código/valor/exames, mantendo atendente e data (PAGES §17,
COMPONENTS › Modal). Typecheck e suíte do frontend verdes (159 arquivos, 2141 testes).

### 🔄 CRMLAB-150 + CRMLAB-151 — Decisões no grupo Gestão e canal Geral oculto (2026-11-13, aguardando validação)

Branch `feature/CRMLAB-150-151-menu-decisoes-canal-geral`, decisão D-321. Decisões virou o primeiro item
do grupo Gestão (o cabeçalho fechado soma as pendências). O Chat Interno oculta o canal `geral` no
`internalChatApi.channels` (lista, contador e avisos); canal e mensagens seguem no servidor. E2E flow-11
ajustado. Typecheck e suíte do frontend verdes (160 arquivos, 2143 testes).

### ✅ Registro da implantação do Santé (2026-11-13)

Branch `docs/sante-registro-implantacao`. Novo `docs/guides/IMPLANTACAO_SANTE.md` com o histórico de
execução que só existia nas anotações das sessões: linha do tempo (spec 08/09 → virada **22/10**, planejada
para 13/10), as 4 cargas de vendas, as duas rodadas de usuários, retrabalhos e incidentes, treinamento na hml,
perguntas em aberto e lições para o próximo laboratório. `MIGRACAO_SANTE.md` §1.3: slug corrigido de `sante`
para `lab-sante`. Só documentação.

### 🔄 CRMLAB-183 — Cloud API: mensagem "tipo que o CRM ainda não mostra" passa a ser rastreável (2026-11-18, aguardando validação)

Branch `feature/CRMLAB-183-cloud-api-tipo-nao-suportado`. Origem: aviso genérico no chat do Santé em
produção (18/11, 13:45) sem como saber o que a paciente mandou. O fallback de `cloudApiContentOf` agora
loga `whatsapp.inbound_unsupported` (`type`, `subtype` = `unsupported.type`, `externalId`, `errors[]` com
`code`/`title`/`details`; sem conteúdo nem telefone). Quando a Meta informa `unsupported.type` conhecido
(`view_once`, `poll`/`poll_creation`, `edit`, `revoke`), o aviso diz o que foi; senão segue o genérico.
API_CONTRACTS (tabela do webhook da Meta) atualizada. Testes: `crmlab139-webhook-meta.spec.ts` (+2).

### 🔄 CRMLAB-220 — Cloud API: álbum de fotos não gera mais aviso falso (2026-12-17, em desenvolvimento)

Branch `fix/CRMLAB-220-aviso-album`. A Meta manda `unsupported` com `unsupported.type = album` e, ~3 s
depois, cada foto em mensagem própria. O aviso genérico fazia parecer que algo se perdeu (no Santé, 56
dos 73 avisos desde 18/11 tinham 2+ fotos em até 30 s). `cloudApiContentOf` devolve `null` para `album`,
mantendo o log; os outros tipos seguem com aviso. Avisos antigos não mudam. Se nenhuma foto do álbum
chegar, só o log mostra. Sem migração. Falta: PR, hml e validação.

### ✅ CRMLAB-184 (complemento) — tela Digitalizações `/scans` no trilho (2026-11-23)

Branch `feature/CRMLAB-184-tela-digitalizacoes`. A fila só aparecia no clipe do Composer; agora tem tela
própria (PAGES.md §24a), item solto logo abaixo de **Contatos**, para todos os papéis de tenant: grade de
miniaturas, lightbox (zoom, baixar, anterior/próxima) e descartar. Sem mudança de backend (`GET/DELETE /scans`
já existiam, §15.3). Arquivos: `frontend/src/pages/Scans.tsx` (+ spec), `route-config.ts` (ícone `scans`),
`NavGlyph.tsx` (Camera), `routes/index.tsx`.

### 🔄 CRMLAB-195 — Modal de médico: envio barrado sem aviso (2026-11-23, aguardando validação)

Branch `feature/CRMLAB-195-aviso-validacao-medico`. Origem: Fátima (representante, Santé, prod v1.52.0)
clicava em Cadastrar e "nada acontecia". Nenhum `POST /doctors` chegou ao servidor: a validação local
barrava e marcava o campo lá em cima, fora da vista do modal que rola por dentro. Agora, quando a validação
barra (local, `VALIDATION_ERROR` com `fields` ou CRM duplicado), o modal mostra o toast "Corrija: {campos}",
rola até o primeiro campo com erro e põe o foco nele (PAGES.md §22). Sem mudança de regra nem de backend.
Arquivos: `frontend/src/pages/Visitation/DoctorModal.tsx`; testes `Doctors.spec.tsx` (+2).

### ✅ CRMLAB-184 — Digitalizar pelo celular: `/digitalizar` (PWA) + fila Digitalizações (2026-11-21, validado em hml)

Branch `feature/CRMLAB-184-digitalizar`. Origem: depois da migração completa do Santé (D-324) a recepção
não manda mais foto pelo app do WhatsApp. Contrato: D-327, SCHEMA §50, API_CONTRACTS §15 + `scanId` no
anexo, API_ERRORS, SECURITY.md "Dispositivo de captura", PAGES.md §24, SERVICES.md §36.
- **db:** `069_scans.sql` (`capture_devices`, `scans`, RLS no mesmo arquivo), `tests/db/rls-scans.spec.ts`.
- **api:** `CaptureDeviceService`/`ScanService` + rotas `/settings/capture-devices`, `/capture/*` (pública,
  cookie `crm_capture`, Origin, limite por dispositivo, pareamento 10/15 min fail-closed), `/scans`;
  `scanId` em `POST /conversations/:id/attachments`; agendador de expiração (30 min) no `main.ts`.
  Inventário de isolamento: 124 → 131 rotas. Testes em `tests/scans/`.
- **ui:** `/digitalizar` (3 estados, redução no aparelho, manifesto `digitalizar.webmanifest` + ícones em
  `public/digitalizar-icons/`), clipe "Digitalizações" (`ScanPicker`), seção "Dispositivos de captura" em
  Canais & Equipe. Cores do manifesto fixas no JSON (tema padrão).
- **Verde em 19/11/2026:** typecheck dos 4 workspaces; backend 171 arquivos / 2666 testes; frontend 165 / 2190
  (com `--maxWorkers=2`: em paralelo total a máquina dá timeout por CPU).
- **Validado** pelo Michel em hml (`hml-a913405`, 2026-11-20): foto tirada no celular pareado, escolhida em
  Clipe → Digitalizações e enviada na conversa. Antes do PR: merge da `main`, migração renumerada para
  `069_scans` (a 068 ficou com o CRMLAB-186), decisão para D-327 e SCHEMA para §50.

### 🔄 CRMLAB-185 — Campos de senha: mostrar/ocultar (olho) e aviso de Caps Lock (2026-11-19, aguardando validação)

Branch `feature/CRMLAB-185-campo-senha-olho-capslock`. Novo primitivo `PasswordInput` (`components/ui/`,
COMPONENTS.md): o `Input` com botão olho no `suffix` (começa oculto, `aria-pressed`, `type="button"`) e
aviso "Caps Lock está ligado" (`role="status"`) com o campo em foco. Troca dos 11 campos de senha/segredo:
Login, Redefinir senha, Conta → Alterar senha, modal de Usuário, Plataforma → novo laboratório, Integração
LIS (chave Bitlab), Canais (token Cloud API, token e segredo do webhook). E2E: `getByLabel('Senha')` passa a
`exact: true` (o rótulo do olho "Mostrar senha" também casava). Testes: `PasswordInput.spec.tsx` (+4).

### 🔄 CRMLAB-186 — Admin reseta a senha de usuário, com troca obrigatória no primeiro login (2026-11-19, aguardando validação)

Branch `feature/CRMLAB-186-reset-senha-admin` (D-326). Origem: Diana e Camilly (Santé) esqueceram a senha e
o reset foi feito direto no banco de prod. `POST /users/:id/reset-password` (só admin; outro usuário do
mesmo tenant; a própria conta e outro tenant → 404) gera senha provisória de 16 caracteres mostrada uma
vez, liga `users.must_change_password` (migração 068), revoga todas as sessões e audita
`reset_user_password`. Com a flag, o access token leva `mustChangePassword` e o backend responde
`403 PASSWORD_CHANGE_REQUIRED` em tudo menos `GET /users/me` e `PATCH /users/me/password`; o `/ws` também
fecha. A troca (Minha Conta ou link por e-mail) desliga a flag; o reset do console passa a ligá-la.
Frontend: botão "Resetar senha" em `/settings/users` (`ResetPasswordDialog`) e tela `/change-password`
(`RequireAuth` redireciona; o cliente liga a flag ao receber o 403). Testes: backend
`tests/users/reset-password.spec.ts` (+15); frontend `ChangePassword.spec`, `ResetPasswordDialog.spec`,
guards e client (+9).

### 🔄 CRMLAB-188 — Cadastro de médico ampliado e curva ABC automática (2026-11-21, aguardando validação)

Branch `feature/CRMLAB-188-cadastro-medico-ampliado` (épico Visitação v2, CRMLAB-187). Contrato: D-328,
SCHEMA §35/§51, API_CONTRACTS §13 e §3 (`doctorId`), API_ERRORS (`DOCTOR_SPECIALTY_ALREADY_EXISTS`),
BUSINESS_RULES §12b, PAGES §22/§22b + formulário de proposta, SERVICES §30.
- **db:** `070_doctor_profile_expanded.sql` (`doctor_specialties` com RLS, colunas novas em `doctors`,
  `proposals.doctor_id`, trigger de `updated_at` ignorando as colunas da ABC) e
  `071_doctor_profile_backfill.sql` (semeia as especialidades do CFM, migra o texto da especialidade por
  nome normalizado, `contact_name` → `secretary_name`, vincula propostas pelo nome exato — ambíguo não
  vincula). Colunas antigas ficam (regra das 3 migrações) com escrita dupla. Teste
  `tests/db/migration-071-doctor-profile.spec.ts`.
- **api:** `DoctorSpecialtyService` + `/doctors/specialties` (gestor/admin escrevem), validações novas no
  `DoctorService`, `DoctorAbcService` (Pareto 80/95 sobre propostas `ganho` dos últimos 12 meses) com
  agendador diário no `main.ts` e `POST /doctors/abc/recalculate` (gestor/admin, audit); `doctorId` na
  proposta (só médico ativo do mesmo tenant). Testes em `tests/doctors/` e
  `tests/proposals/proposal-doctor-link.spec.ts`.
- **ui:** `DoctorModal` em seções (CEP via ViaCEP no navegador, falha em silêncio; horário em faixas;
  "+ nova especialidade" para gestor/admin), ficha em seções com WhatsApp `wa.me` e selo ABC, lista com
  filtros de especialidade/ABC e [Recalcular curva ABC], `DoctorPicker` em Novo orçamento e na edição
  da proposta. Testes: `Doctors.spec`, `DoctorProfile.spec`, `DoctorPicker.spec`, `viacep.spec`.

### ✅ CRMLAB-190 — Finalidade da visita: cadastro por laboratório, cor na agenda e filtro (2026-11-21)

Branch `feature/CRMLAB-190-finalidade-visita` (a partir da integração do épico `feature/CRMLAB-187-visitacao-v2`),
D-330 (revê a D-262 item 6). Migração `073_visit_purposes.sql` (070/071 = CRMLAB-188, 072 = CRMLAB-189).
Cadastro `visit_purposes` por tenant (nome, cor da paleta fixa de 8 tokens `--color-purpose-*`, ativo,
ordem), com as 5 finalidades padrão semeadas nos tenants existentes e, pelo trigger em `tenants`, nos
novos. `doctor_visits.purpose_id` obrigatório (as visitas antigas viraram "Visita"); `Visit.purpose`
`{ id, name, color }` na agenda e na linha do tempo do médico. Rotas `/settings/visit-purposes`
(leitura todos, escrita gestor+); `GET /visits?purposeId=`. Agenda: cor do bloco/linha/cartão pela
finalidade, status por ícone + texto, filtro de finalidade em chips. Tela "Finalidades" em Cadastros.

Backend: `visit-purpose.{routes,service,repository}.ts` (módulo `/settings/visit-purposes`, audit log em
criar/editar, nome repetido → `VALIDATION_ERROR` em `fields.name`), `purposeId` validado em `POST/PATCH
/visits` (ativa e do mesmo tenant; inativa só bloqueia quando a visita MUDA para ela), `purpose` no
shape da visita e da linha do tempo do médico. Frontend: `api/visit-purposes.ts`, Agenda (Semana, Lista,
Celular) com a cor da finalidade + `StatusIcon`, chips de finalidade, campo Finalidade* no formulário,
detalhe da visita e ficha do médico; `pages/Settings/VisitPurposes.tsx` (aba "Finalidades" de Cadastros).
Testes: backend `tests/db/migration-073-visit-purposes.spec.ts`, `tests/visits/visit-purposes.spec.ts`,
`visits.spec`/`visit-record.spec`/`doctor-timeline.spec`/`route-tenant-isolation.spec`; frontend
`Agenda.spec` (cor, ícone de status, filtro, finalidade inativa), `VisitPurposes.spec`, `Registers.spec`,
`Sidebar.spec`.

### 🔄 CRMLAB-189 — Perfil representante e escopo por carteira na Visitação (2026-11-21, aguardando validação)

Branch `feature/CRMLAB-189-representante-carteira` (épico Visitação v2, CRMLAB-187). Contrato: D-329
(revoga D-255 item 3, D-256 item 9, D-261 item 8), SCHEMA §52, API_CONTRACTS §1/§13/§14,
BUSINESS_RULES §12–§15, SECURITY "Autorização", PAGES §22–§23 e §22c.
- **db:** `072_representative_role.sql` (perfil `representative` no `CHECK` de `users.role`; não mexe em
  dado — médico sem responsável ou com atendente fica como está e cai no filtro "Sem responsável").
- **shared:** `representative` em `UserRole`, `isFrontlineRole`, `VISITATION_ROLES`,
  `VISITATION_RESPONSIBLE_ROLES`, `ruleActorRoleOf` (representante conta como atendente nas Regras);
  `DoctorPortfolio` (corte `abc` opcional, entra quando o CRMLAB-188 for integrado) e `TransferDoctors*`.
- **api:** atendente recebe 403 em todo `/doctors` e `/visits`; representante recortado pela carteira
  (`services/visitation-access.ts`) com cobertura por visita, fora do escopo → 404; responsável elegível
  só representante/gestor/admin e obrigatório em médico novo/editado; `GET /doctors?unassigned=true`,
  `GET /doctors/portfolios` e `POST /doctors/transfer` (gestor/admin, transação com `FOR UPDATE`, opção de
  levar as visitas futuras, audit `transfer_doctor`/`transfer_visit`). Os serviços que comparavam
  `role === 'attendant'` passaram a `isFrontlineRole`. Seeds: representantes Carla e Diego no Lab Vida
  (`db/seeds/visitation.ts`). Testes: `tests/visits/representative-scope.spec.ts` + ajustes em
  `doctors`, `visits`, `visit-record`, `doctor-timeline` e `route-tenant-isolation`.
- **ui:** perfil Representante na gestão de usuários; Visitação some do menu e das rotas da atendente;
  tela inicial do representante = Agenda; filtro por responsável e "Sem responsável" só para
  gestor/admin; seletores de responsável só com perfis elegíveis; tela nova **Carteiras**
  (`/visitation/portfolios`) com transferência em lote. Testes: `Portfolios.spec`, `route-config.spec`,
  `Doctors.spec`.
- **integração no épico (188 + 189 + 190):** o `DoctorPicker` da proposta (188) chamava `GET /doctors`,
  que passou a dar 403 para a atendente e a recortar pela carteira para o representante. Rota nova
  `GET /doctors/lookup` (D-329 item 12): todo papel, sem carteira, só ativos, shape mínimo. Testes
  `tests/doctors/doctor-lookup.spec.ts` + inventário (142 rotas). O corte A/B/C nas Carteiras ainda não
  foi ligado (o `abc` segue opcional no shape) — fica para um card próprio.

### 🔄 CRMLAB-191 — Agenda: visão Mês e arrastar para reagendar (2026-11-22, aguardando validação)

Branch `feature/CRMLAB-191-agenda-mes-arrastar` (épico Visitação v2, CRMLAB-187). Contrato: D-331,
PAGES §23 (Mês, arrastar, celular), COMPONENTS "Toast" (`action`). API_CONTRACTS e SCHEMA sem mudança —
o arrastar usa o `POST /visits/:id/reschedule` existente; nenhuma migração.
- **ui:** seletor Semana | Mês | Lista; `AgendaMonth.tsx` (grade seg–dom com semanas de borda numa só
  consulta ≤ 42 dias, até 3 cartões por dia, "+N" leva à Semana do dia, navegação por mês, "Resumo do
  mês" na coluna); arrastar e soltar HTML5 nativo (`agenda-drag.ts`, mesmo mecanismo do funil, sem
  dependência nova) na Mês (mantém a hora) e na Semana (encaixe de 30 min pelo topo do cartão);
  só agendada sem check-in, e o representante só a dele; otimista com reversão em 409/erro de rede;
  toast com [Desfazer] (reagenda de volta). Celular: Semana | Mês, mês em grade com ponto por dia e
  lista do dia ao tocar, sem arrastar. `Toast` ganhou `action`.
- **testes:** `AgendaMonthDrag.spec.tsx` (13: grade, +N, navegação, filtros, arrastar na Mês e na
  Semana com encaixe, bloqueio por status/check-in/representante, 409 e rede revertem, desfazer,
  celular) + `Toast.spec` (ação).

### ✅ CRMLAB-192 — Feed do médico: relato completo, comentários, editar relato e filtro (2026-11-22, aguardando validação)

Branch `feature/CRMLAB-192-feed-medico` (épico Visitação v2, CRMLAB-187). Contrato: D-332, SCHEMA §38a,
API_CONTRACTS §13, BUSINESS_RULES §15, PAGES §22b, SERVICES §32, SECURITY "Visitação Médica".
- **db:** `074_doctor_timeline_comments.sql` — comentários com `visit_id` **ou** `interaction_id`
  (`CHECK` de exatamente um, FKs `ON DELETE CASCADE`), `author_id` (`SET NULL`), `body` 1..2000,
  `edited_at`; RLS na mesma migração. Teste `tests/db/migration-074-doctor-timeline-comments.spec.ts`.
- **shared:** `doctor-timeline.types.ts` — `DOCTOR_TIMELINE_FILTERS` (+ rótulos), `DoctorTimelineComment`,
  `Create/UpdateDoctorTimelineCommentRequest`, `doctorTimelineCommentPermissions`, teto de 100 por item;
  visita do feed com `report`, `nextVisitDate`, `attachments`; `comments` em todo item; `types` na query.
- **api:** `GET /doctors/:id/timeline?types=` (filtro no SQL, antes do cursor); `POST /doctors/:id/comments`,
  `PATCH|DELETE /doctors/:id/comments/:commentId` (escopo D-329; só o autor edita; autor ou admin exclui;
  `403 not_author`; audit `create_/update_/delete_doctor_timeline_comment`). Editar relato pela ficha reusa
  `PATCH /visits/:id/report`. Testes `tests/doctors/doctor-timeline-feed.spec.ts` + inventário (142 → 145).
- **ui:** `pages/Visitation/DoctorFeed.tsx` (novo) — filtro Tudo/Visitas/Ligações/WhatsApp/E-mail, visita
  com avatar, finalidade/modo, selo, check-in/out + duração, relato com rótulos e "Ver mais", anexos em
  miniatura/ícone, [Editar relato], comentários (criar/editar/excluir). `VisitRecord.tsx` exporta
  `openVisitAttachment`. Testes em `DoctorProfile.spec.tsx`.
- **Decisões conservadoras (D-332):** gestor não exclui comentário de colega (só autor e admin);
  comentários embutidos no item com teto de 100 (sem rota paginada); "Ver mais" por estimativa de linhas
  (4 linhas, 90 caracteres/linha); comentário aceito em visita encerrada e médico inativo; relato pela ficha
  edita só os três textos (data de retorno segue na Agenda).

### ✅ CRMLAB-193 — Relatório de Visitação + corte A/B/C nas Carteiras (2026-11-22, aguardando validação)

Branch `feature/CRMLAB-193-relatorio-visitas` (épico Visitação v2, CRMLAB-187). Contrato: D-333,
BUSINESS_RULES §15b (fórmulas), API_CONTRACTS §13 (`portfolios.abc`) e §14b, PAGES §22c e §22d. Sem migração.
- **shared:** `visitation-report.types.ts` (`VisitationReport*`, constantes de período/X/granularidade);
  comentário de `DoctorPortfolioAbc` (agora sempre preenchido, só ativos).
- **api:** módulo `/visitation-reports` (`visitation-report.{routes,service,repository}.ts`):
  `GET /visitation-reports/summary` (cards, por representante, por finalidade, evolução semana/mês) e
  `GET /visitation-reports/stale-doctors` (esquecidos, X padrão 60). Representante/gestor/admin; atendente
  403; representante recortado pela D-329 com `responsibleId` ignorado. `GET /doctors/portfolios` passa a
  mandar `abc` (ativos; sem classe em `unclassified`). Testes `tests/visits/visitation-report.spec.ts`
  (fórmulas, bordas de período em São Paulo, período vazio, check-in sem check-out fora da média,
  reagendamentos, inativo fora da cobertura, nunca visitado, limite de X, escopo por perfil, isolamento,
  `portfolios.abc`) + `representative-scope.spec` (abc) + inventário (144 rotas).
- **ui:** `/reports/visitation` no grupo Gestão (`pages/Reports/Visitation.tsx`, `api/visitation-reports.ts`,
  `lib/csv.ts`), filtros período/representante/finalidade/ABC, cards, tabela, barras por finalidade (cor
  da finalidade), evolução, esquecidos e CSV; Carteiras mostra o ABC também no balde "sem responsável".
  Testes `Reports/Visitation.spec`, `lib/csv.spec`, `Portfolios.spec`, `route-config.spec`.
- **Pendências/riscos:** médico sem classe (nulo até o recálculo diário) fica à parte, não vira C (D-333
  item 6); período usa UTC−3 fixo (sem horário de verão, como o resto do sistema).

### 🔄 CRMLAB-197 — Busca Ativa: filtro de período e sem os cartões de topo (2026-11-23, aguardando validação)

Branch `feature/CRMLAB-197-busca-ativa-filtro-data`. Contrato: D-334, API_CONTRACTS §10.2, PAGES §16.
A regra de quem entra na fila (requisição sem pagamento) não muda; orçamento sem requisição segue no
CRMLAB-196 (Backlog, aguardando a gestão).
- **shared:** `startDate`/`endDate` opcionais em `ListPendingLisBudgetsQuery` e `PendingLisBudgetsSummaryQuery`.
- **api:** `GET /lis-budgets/pending` e `/pending/summary` aceitam o período. Sem datas, fila inteira
  (como antes); com datas, recorte por `issued_on` **depois** do dedupe por requisição. Testes novos em
  `tests/lis/lis-analytics.spec.ts` (sem datas, com datas na lista e no summary, irmão pago fora do
  período, validação).
- **ui:** `/active-search` com o `PeriodFilter` compartilhado (`lisFilters`, D-117), sem os `KpiCard` de
  topo; PDF imprime o período. Resultados e o PDF Executivo continuam com a carteira inteira em aberto.
  Testes `ActiveSearch.spec`.
- Resolve a pendência "Busca ativa não é do período" (seção de 2026-09-22) para a tela; no PDF Executivo
  ela continua sem recorte por decisão (D-334 item 6).

### 🔄 CRMLAB-198 — Médico solicitante na sync do Bitlab + faturamento por médico (2026-11-24, aguardando validação)

Branch `feature/CRMLAB-198-medico-solicitante` (D-335). Origem: a Thaisy (Santé) quer o faturamento por
médico solicitante. Em 24/11/2026 o Bitlab pôs na API v1 `MEDICO_SOLICITANTE`, `CONSELHO_MEDICO`,
`CRM_MEDICO` e `UF_CRM_MEDICO`. Eles vêm `null` até o orçamento virar requisição. Contrato:
SERVICES §24/§24.1, SCHEMA §26/§53.
- **db:** `075_lis_budget_requesting_doctor.sql`: 4 colunas em `lis_budgets` e o índice parcial
  `(tenant_id, crm, uf)`. Não há `doctor_id`: o vínculo com `doctors` é feito no join da leitura (só
  conselho CRM ou `null`).
- **api:**
  - `bitlab-client` lê e normaliza os campos (dígitos, UF válida, o que não passa vira `null`);
  - `consolidateLisRows` leva o médico entre as linhas do mesmo orçamento;
  - o upsert grava só quando a linha é da API, então a planilha não apaga o médico;
  - `selectRows`/`knownBudgets` aceitam a linha atrasada quando a requisição ou o médico mudaram. A
    API não manda a data da requisição, então o `changedAt` não anda.
- **Faturamento por médico (D-336, escopo ampliado no mesmo card):**
  - **contrato:** `GET /lis-budgets/by-doctor` e `GET /doctors/:id/revenue` (API_CONTRACTS §10.2/§13),
    tipos em `shared/types/{lis,doctor}.types.ts`;
  - **SQL:** `repositories/lis-doctor-revenue.repository.ts`, o único lugar que liga `lis_budgets` a
    `doctors`;
  - **telas:** cartão "Faturamento por médico solicitante" em Resultados
    (`components/lis/DoctorRevenueTable.tsx`, com filtro de representante e ordenação), top 10 no PDF
    Executivo e seção "Faturamento (LIS)" na ficha do médico;
  - **curva ABC:** a base passa a ser o recebido no LIS em 12 meses.
  - **Em prod:** deploy → carga do histórico → `POST /doctors/abc/recalculate`.
  - **CRM "1"** é o coringa do laboratório (sem médico ou pedido da enfermagem, confirmado em 24/11):
    vai para uma linha só, "Sem médico (CRM 1)", e não liga ao cadastro.
- **Pendente depois do deploy:** carga única do histórico desde 01/01/2026, recuando a marca d'água em prod. O passo a passo está no D-335 item 6.
- **Verde em 24/11/2026:** typecheck dos 4 workspaces; backend 184 arquivos / 2873 testes (+5 do card:
  `bitlab-client` normalização, `lis-spreadsheet` consolidação, `lis-sync` linha atrasada ×3).
- **Consulta só de leitura ao Bitlab (24/11, 35 linhas):** os 4 campos vêm sempre (texto, `null` sem
  requisição). Uma requisição tem um médico só. Conselhos CRM e CRN, UF SC.

### 🔄 CRMLAB-199 — Ordenar tabela pelo cabeçalho da coluna (2026-11-24, aguardando validação)

Branch `feature/CRMLAB-199-ordenar-colunas`. Pedido do Michel depois do CRMLAB-198.
- **`DataTable`** (COMPONENTS.md): coluna com `sortValue` vira ordenável pelo cabeçalho.
  - 1º clique: número do maior para o menor; texto de A a Z (pt-BR, sem distinguir caixa e acento).
  - 2º clique: inverte a ordem.
  - `null` fica sempre no fim.
  - O cabeçalho mostra a seta e tem `aria-sort`. `defaultSort` define a ordem inicial.
  - Tabela sem `sortValue` não muda.
- **Resultados** (PAGES §14):
  - "Faturamento por médico solicitante": todas as colunas ordenam e a tabela abre por Recebido. O
    seletor "Ordenar por" saiu. As linhas "Sem médico" ficam no fim ao ordenar por médico;
  - "Detalhe por atendente": todas as colunas ordenam e a tabela abre na ordem do servidor. A linha
    TOTAL, o PDF e o Excel não mudam.
- **Exportar em Excel** no cartão de faturamento por médico (pedido do Michel ao validar):
  - gera `faturamento-medicos-<período>.xlsx` no cliente, em `lib/excel/doctor-revenue-report.ts`;
  - leva as linhas e a ordem da tela (o `DataTable` avisa a ordem por `onSortChange`), com a linha
    TOTAL.
- Sem backend nem contrato. Testes: `DataTable.spec.tsx` (+4), `Results.spec.tsx` (+3, 1 ajustado) e
  `doctor-revenue-report.spec.ts` (+2).

### ✅ CRMLAB-201 — Orçamentos do Bitlab na API nova (2026-11-27, em prod na v1.54.2)

Branch `feature/CRMLAB-201-bitlab-api-nova`. Decisão D-337. O Bitlab (Fernando, 26/11) passou a
consulta de orçamentos para `api.bitlab.net.br`, com o mesmo retorno de antes, endereço novo e
chave nova.
- **Endereço:** `BITLAB_BUDGETS_PATH` passa a ser `/orcamentos/consulta`. O padrão de
  `BITLAB_API_BASE_URL` (código e `docker-compose.prod.yml`) passa a ser `https://api.bitlab.net.br/v1`.
  A hml usa `https://api.bitlab.net.br/homologacao` no `.env` dela (ENVIRONMENTS §6).
- **`429`** (limite de 60 chamadas/min por chave) vira `unavailable` em vez de `contract`.
- **Teste real em 26/11:** o `createBitlabClient` contra a homologação do Bitlab, com a chave de
  testes, leu o orçamento 7 (29/10/2026) sem erro e com a marca d'água certa.
- Testes: `bitlab-client.spec.ts` (+1 para o 429, 1 ajustado para a URL nova).
- **Validado na hml em 27/11:** deploy de `6c81e81`, chave de testes colada na tela e "Sincronizar
  agora" sem erro. Com a marca d'água da API antiga (24/11) vieram 0 orçamentos. Com ela limpa,
  vieram 1 orçamento e 1 proposta, e a marca d'água foi para `2026-10-29 10:30:37`.
- **Em prod em 27/11/2026:** v1.54.2 (`da6bfe7`), chave de prod colada às 14:40 UTC. Houve uma única
  falha `401` entre o deploy e a chave, como previsto na D-337. A rodada das 11:58 (Brasília) trouxe os
  orçamentos 72258 (virou a requisição 01-211958, com médico) e 72320, sem erro.

### 🔄 CRMLAB-200 — Requisições do Bitlab no faturamento por médico (2026-11-27, em desenvolvimento)

Branch `feature/CRMLAB-200-requisicoes-bitlab`. Decisão D-338. Escopo fechado com o Michel em 27/11.
- **Fonte única do faturamento por médico:** `lis_requisitions` (migração 076, SCHEMA §54) recebe
  todas as requisições do Bitlab, com ou sem orçamento. A partir dela saem Resultados, PDF, Excel,
  ficha do médico e curva ABC. O resto continua com orçamentos.
- **Valores:** requisição = paciente (líquido) + convênio, pela data da requisição. Recebido =
  pagamentos ativos do paciente. A curva ABC passa a usar o valor da requisição.
- **Sincronização** (`LisRequisitionSyncService`, SERVICES §24.2): carga inicial desde 01/01/2026, um
  dia por vez e retomável; incremental às 07:00 e 13:00 de Brasília; 1,5 s entre chamadas; `429` com
  nova tentativa; botão "Sincronizar requisições agora" (202).
- Testes: `lis-requisition-sync.spec.ts` (11), `bitlab-requisitions-client.spec.ts` (3),
  `migration-076-lis-requisitions.spec.ts` (2), `lis-doctor-revenue.spec.ts` e `doctor-abc.spec.ts`
  reescritos para a fonte nova, `LisIntegration.spec.tsx` (+3).
- **29/11:** hml sem validação: o Bitlab desativou a chave de homologação (401 da VPS nos dois
  endereços). O Michel decidiu seguir direto em prod. A chave de prod responde às requisições e uma
  página real passou pelo cliente sem erro; página de 100/1.000 num dia cheio dá `500 ERRO_INTERNO`,
  então o cliente pede 20 por página (≈17 s cada) com tempo limite de 60 s (adendo D-338).
- **Falta (prod):** deploy → carga inicial (horas) → conferir total →
  `POST /doctors/abc/recalculate`; avisar o laboratório de que os números por médico mudam.

### 🔄 CRMLAB-207 — Busca Ativa liberada para a atendente (2026-12-03, aguardando validação)

Branch `feature/CRMLAB-207-busca-ativa-atendente` (D-343). Pedido do Michel: a atendente trabalha a
fila de cobrança sem depender da gestão.
- **API:** `GET /lis-budgets/pending`, `/pending/summary` e `/filters` aceitam attendant/manager/admin
  (rota a rota, e o service também checa). Conferência, Resultados e por médico seguem manager/admin.
  Carteira inteira do tenant, sem recorte pelo usuário logado. Representante → 403.
- **Menu:** "Busca Ativa" saiu do grupo Gestão e virou item solto logo abaixo de "Digitalizações",
  para atendente, gestor e admin. Mesma tela, valores e Exportar PDF.
- Testes: `lis-analytics.spec.ts` (+3, papéis) e `route-config.spec.ts` ajustado.
- **CRMLAB-209 (mesma branch):** Exportar PDF nunca funcionou — pedia `limit: 1000` e a API aceita 100.
  Agora busca de 100 em 100 (`fetchAllPendingLisBudgets`); teste `api/lis.spec.ts`.

### 🔄 CRMLAB-204 — Requisição com total menor não gravava e a sync entrava em loop (2026-12-02, em desenvolvimento)

Branch `fix/CRMLAB-204-requisicao-com-total-menor` (D-340). O upsert de `lis_budgets` descartava a
linha da API quando o total caía (paciente fechou pela cotação mais barata), então requisição e
médico nunca eram gravados e a linha voltava como "atrasada" a cada 30 s (orç. 72380 em 01–02/12).
- `upsertBudget`: depois do upsert, linha da API grava requisição e médico mesmo com total menor
  (`UPDATE` só quando algo difere). Valores seguem a §11.1.
- Teste `lis-sync.spec.ts` (72380): grava requisição/médico, mantém o total, e a rodada seguinte não
  reprocessa.
- Pendente após o deploy: reler pelo Bitlab os 36 orçamentos afetados em prod.

### 🔄 CRMLAB-217 — Última mensagem enviada no cartão da proposta (2026-12-17, validado em hml)

Branch `feature/CRMLAB-217-ultima-mensagem-cartao` (D-348). Cartão e modal mostram "Última msg: 12/12
14:32 · Ana" ou "Nenhuma mensagem enviada". Calculado na leitura, sem migração; atualiza pelo WS.
- **17/12:** validado pelo Michel em hml (`hml-66abfc7`) numa conversa de Ligação. Mensagem com falha
  (WhatsApp desligado na hml) corretamente não conta. PR #197.
- **Falta:** produção (v1.61.0), combinada para 18/12.

### 🔄 CRMLAB-219 — "Visita" ao registrar interação na ficha do médico (2026-12-17, em desenvolvimento)

Branch `feature/CRMLAB-219-visita-registro-manual` (D-347). O Tipo do registro manual ganha "Visita": só
anotação na ficha, sem criar visita na Agenda e sem contar no Relatório de Visitação.
- **Banco:** migração 080 troca o `CHECK` de `doctor_interactions.type`; nenhuma linha muda.
- **UI:** título "Visita (registro manual)"; o filtro "Visitas" traz as da Agenda e as manuais.
- **Falta:** validação em hml.

### 🔄 CRMLAB-218 — Novas tentativas no download da mídia recebida da Meta (2026-12-17, em desenvolvimento)

Branch `fix/CRMLAB-218-retry-midia-meta` (emenda à D-314, sem número novo). Imagem recebida pela API
oficial se perdia quando o download falhava uma vez (16/12, timeout de DNS).

- `WhatsAppService.downloadInboundMedia`: até 3 tentativas em falha passageira, teto de 20 s no total.
- `whatsappInbound`: reentrega da mesma mensagem espera o download em curso (sem duplicar nem deixar
  arquivo sem mensagem).
- Log final com etapa, código, tentativas e media id; aviso novo pede o reenvio.
- Só backend e docs; sem migração, sem mudança de API ou tela. Falta: PR, hml e validação.

### ✅ CRMLAB-216 — Digitalizações no clipe do Chat Interno (2026-12-15, validado em hml)

Branch `feature/CRMLAB-216-digitalizacoes-chat-interno` (D-346). O clipe do Chat Interno ganha
"Digitalizações": mesmo `ScanPicker` do Atendimento, envio com `scanId`, foto sai da fila e fica no chat
sem prazo. Sem migração e sem permissão nova (os papéis do chat já leem `/scans`).
- **API:** `POST /internal-chat/channels/:id/attachments` aceita `scanId`; a foto sai da fila na transação
  que grava a mensagem (`ScanService.consumeIn`). Canal invisível ou corpo inválido não consome a foto.
- **UI:** `ScanPicker` foi para `components/conversation/` (Atendimento e Chat Interno).
- Testes: `internal-chat/scan-attachments.spec.ts` (+11) e `InternalChat.scans.spec.tsx` (+6).
- **Verde em 15/12/2026:** typecheck, lint, build do front; backend 192 arquivos / 2954 testes (3 pulados);
  frontend 182 / 2418. Validado pelo Michel em hml (`hml-df61ab6`).

### ✅ CRMLAB-215 — npm audit high: unzipper (Zip Slip) via exceljs (2026-12-10)

Branch `chore/CRMLAB-215-unzipper-zip-slip`. Em 10/12 o job "Vulnerabilidades (npm audit)" passou a
falhar com `unzipper <=0.12.3` high (GHSA-2756-j7rr-9464), trazido pelo `exceljs@4.4.0`, que fixa
`unzipper@0.10.14`. O `npm audit fix --force` rebaixaria o exceljs para 1.7.0.
- `overrides` na raiz: `unzipper` 0.12.5. Só o leitor em stream do exceljs (`WorkbookReader`) usa o
  unzipper; o projeto lê planilha com `xlsx.load` (jszip), então nada muda no caminho usado.
- `npm audit --omit=dev --audit-level=high` verde (restam 6 moderadas). Testes `tests/lis` (273) verdes.
- Quando o exceljs publicar versão com unzipper corrigido, remover o override.
### 🔄 CRMLAB-213 — Mensagem de busca ativa pelo WhatsApp na Busca Ativa (2026-12-09, aguardando validação)

Branch `feature/CRMLAB-213-busca-ativa-whatsapp` (D-345). Pedido do Michel: da Busca Ativa, a
atendente manda ao paciente o modelo `pesquisa_motivo_pre_cadastro` e a linha fica marcada como
"mensagem enviada".
- **Migração 079:** `proposals.active_search_message_at`/`_by` (último envio).
- **API:** `GET /lis-budgets/pending` ganha `proposalId`, `whatsappBlocker` e `activeSearchMessage`;
  `POST /proposals/:id/active-search-message` envia pelo `ConversationService.startWhatsApp` (mesmo
  caminho da Nova conversa), marca a proposta e grava audit `send_active_search_message`.
- **Tela:** coluna "WhatsApp" com ícone (desabilitado com dica: sem proposta, sem conversa/telefone,
  modelo não aprovado), modal com prévia e "Enviar", marca "Enviada … · <nome>".
- **Testes:** `backend/tests/proposals/active-search-message.spec.ts`, `ActiveSearch.spec.tsx`.
- **Depende da Meta:** o modelo está em análise (id `2423609478478895`); até aprovar, o ícone fica
  desabilitado em produção.

### 🔄 CRMLAB-211 — Conselho no cadastro do médico + carga dos solicitantes particulares (2026-12-04, aguardando validação)

Branch `feature/CRMLAB-211-carga-medicos-particular` (D-344). Pedido da Thaisy (Santé): puxar para o
cadastro os médicos das requisições particulares e poder cadastrar nutricionista (CRN).
- **Conselho:** `doctors.council` (CRM, CRN, CRO, CRBM, OUTRO), só com número; unicidade
  (laboratório, conselho, número, UF). Migração **077**. API: `council` em `Doctor`, no lookup, na
  visita e no relatório de esquecidos; 409 com `council`. O vínculo com o LIS (relatório por médico,
  ficha e curva ABC) passa a comparar o conselho (`lisCouncilSql`).
- **Carga única (migração 078):** um médico por conselho/número/UF das `lis_requisitions` com
  `insurance_type = Particular` e médico identificado; sem especialidade e sem responsável (caem em
  "Sem responsável"). Semeia a especialidade **Nutricionista** em todo laboratório.
- **Frontend:** `Select` "Conselho" no `DoctorModal`; "CRN 1234/SC" na lista, ficha, carteiras, agenda,
  busca da proposta e CSV do relatório.
- **Testes:** `migration-078-doctor-particular-load.spec.ts` (4); `doctors.spec.ts` +1 (conselho);
  `lis-doctor-revenue.spec.ts` +1 (CRN/OUTRO/vazio); `Doctors.spec.tsx` cobre o select.

### 🔄 CRMLAB-210 — Busca Ativa aparece no menu da atendente mas não abre (2026-12-04, hotfix)

Branch `fix/CRMLAB-210-rota-busca-ativa-atendente`. Na v1.56.0 o CRMLAB-207 liberou o item do menu
(`route-config.ts`, `ACTIVE_SEARCH`) e a API, mas a rota `/active-search` em `routes/index.tsx`
continuou no bloco `RequireRoles(MANAGER_PLUS)`: a atendente via o item e voltava para a home com
"Você não tem permissão".
- **Correção:** `/active-search` num bloco próprio `RequireRoles(ACTIVE_SEARCH)`.
- **Teste:** `routes-guard-match.spec.tsx` percorre a árvore real de rotas e exige que cada rota de
  `APP_ROUTES` esteja sob um guard com os mesmos papéis do menu (vermelho no código antigo só na
  Busca Ativa; as outras 32 batem).
- **Junto, para o CI passar:** `dompurify` 3.4.17 → 3.5.1 no lock (transitiva do `jspdf`; alerta high
  GHSA-qm7q-q8h9-jg8q publicado em 04/12). Só `package-lock.json`.

### 🔄 CRMLAB-208 — Histórico compacto por dia na aba Contexto do Atendimento (2026-12-03, aguardando validação)

Branch `feature/CRMLAB-208-historico-contexto`, criada **a partir da branch do CRMLAB-203** (o #177
ainda não está na `main`; os dois vão juntos para produção). Pedido do Michel na validação do 203:
ver as conversas do contato sem sair do atendimento. Sem backend novo: usa os endpoints do 203
(D-341) com `kind=message`. Doc: PAGES.md §2 "Coluna 3".
- **Decidido em 03/12:** 10 dias por vez com "Ver mais dias", **todos fechados**; o histórico
  **inclui a conversa aberta** (é do contato inteiro, contagem do backend).
- **Frontend:** `components/patients/PatientHistoryCompact.tsx`, última seção da coluna 3 (depois de
  Tags), só com `patientId`. Balões tipo SMS sem o `MessageBubble`: paciente à esquerda
  (`bg-chat-received`), atendente à direita (`bg-chat-sent`) com nome e hora, sistema centralizado;
  mídia como rótulo + legenda; orçamentos e estágios fora.
- **Testes:** `PatientHistoryCompact.spec.tsx` (4); `Attendance.spec.tsx` +2 (seção aparece com
  `patientId` e some com `null`); e2e `flow-8-patient.spec.ts` +1 na coluna 3.

### 🔄 CRMLAB-203 — Histórico de interações da ficha agrupado por dia (2026-12-03, validado em hml; PR #177 aguardando o CRMLAB-208)

Branch `feature/CRMLAB-203-historico-por-dia` (D-341). Pedido do Michel: o histórico da ficha do
contato era uma lista corrida de cartões com prévia de 160 caracteres; passa a ser uma lista de dias,
e clicar no dia abre a conversa daquele dia em balões.
- **API:** `GET /patients/:id/timeline/days` (dias com contagem, data local do laboratório, paginado
  por dia) e `GET /patients/:id/timeline/days/:day` (entradas do dia com o `Message` completo, teto de
  500 com `truncated`). Mesmo recorte da timeline (D-060/D-273). `GET /patients/:id/timeline` segue
  igual.
- **Backend:** `PatientRepository.timelineDays|timelineDay` (mesmo CTE da timeline), leitura por ids
  `selectMessagesByIds` no `message.repository.ts` (mesma projeção do Atendimento); o service lê o fuso
  de `businessHours.timezone`.
- **Frontend:** `PatientTimeline.tsx` reescrito: dias que abrem e fecham (o mais recente aberto, vários
  ao mesmo tempo), `MessageBubble` só leitura e linha de evento para conversa, orçamento e estágio.
- **Testes:** `patients-timeline-days.spec.ts` (12, inclusive 22h30 de Brasília no dia certo e recorte
  da atendente); inventário de rotas (`route-tenant-isolation`, 148 → 150) e `platform-routes`;
  `Profile.spec.tsx` (27) com os cenários de dia aberto/fechado e paginação por dia.
- **03/12:** validado pelo Michel em hml (`hml-e385d68`); e2e do fluxo 8 reescrito para o histórico
  por dia (o CI da primeira rodada falhou no teste antigo de paginação). PR #177 aberto.
- **Falta:** o Michel decidiu ir para produção **junto com o CRMLAB-208** (histórico compacto na
  aba Contexto do Atendimento, que usa estes endpoints). Ordem: validar o 208 em hml → merge do
  #177 (com ok) → rebase do 208 sobre a `main` → merge do 208 → PR de release → tag → deploy prod →
  finalizar os dois cards.

### 🔄 CRMLAB-202 — Contadores da barra lateral contam conversas, não mensagens (2026-11-30, aguardando validação)

Branch `feature/CRMLAB-202-badge-conta-conversas` (D-339). Pedido do Michel: o número ao lado de
"Atendimento" mostrava a soma de mensagens (2 pacientes → 12); passa a mostrar quantos pacientes têm
mensagem nova.
- **Atendimento:** `GET /conversations/unread-count` conta as conversas ativas com `unread_count > 0`
  (mesmo recorte de visibilidade de D-277). O campo continua `unreadMessages`, sem campo novo.
  Repositório: `countUnreadMessages` → `countUnreadConversations`.
- **Chat Interno:** o item conta os canais com `unreadCount > 0`. O badge por canal dentro do chat
  continua com mensagens.
- **Grupo recolhido:** soma os contadores dos itens, que agora já são conversas/canais.
- Sem texto visível novo; só o nome acessível diz "conversas com mensagens não lidas".
- Testes: `unread-count.spec.ts` (4) e `Sidebar.spec.tsx` (45) ajustados para contar conversas.
