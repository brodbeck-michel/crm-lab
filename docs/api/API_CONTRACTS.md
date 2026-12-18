# 🔌 Contratos de API (REST)

Especificação completa de todos os endpoints que o backend deve implementar.

---

## Base URL

```
Development: http://localhost:3000/api/v1
Production: https://api.crm-lab.com/api/v1
```

## Authentication

Todos os endpoints (exceto `/auth/login` e `/auth/register`) requerem:

```
Authorization: Bearer <JWT_TOKEN>
```

JWT inclui: `{ userId, tenantId, role, exp }`

**Perfis (`UserRole`):** `attendant` · `representative` (D-329) · `manager` · `admin` ·
`platform_operator`. **Fora da Visitação o `representative` tem exatamente as permissões da
`attendant`** (D-329 item 2): onde este documento lista `attendant` como perfil de linha de frente
(papéis de rota, recorte "só as próprias", equipe), o `representative` entra junto. Na Visitação
(§13, §14) é o inverso: a atendente fica de fora (`403`) e o representante trabalha na própria
carteira.

---

## Envelope de resposta (regra do projeto — D-070)

Vale para **todo** endpoint, existente ou novo. Três casos, sem quarta opção:

| Caso | Forma | Exemplos |
|------|-------|----------|
| **Listagem** | chave nomeada no plural + `pagination` (D-009) | `{ users, pagination }`, `{ proposals, pagination }`, `{ patients, pagination }` |
| **Recurso único** (GET, POST, PATCH) | o objeto **cru**, sem envelope | `POST /users`, `PATCH /users/:id`, `GET /users/me`, `POST /exams`, `GET /proposals/:id`, `POST /internal-chat/.../messages`, `GET /patients/:id` |
| **Resposta composta** (mais de um recurso, ou recurso + meta) | chaves nomeadas, uma por parte | `{ conversation, messages, pagination }`, `{ channels, distributionMode, ... }`, `{ patient, conversationsAffected }` |

Sem corpo (`204`): `POST /conversations/:id/read`, `POST /internal-chat/channels/:id/read`.

**Como decidir:** se a resposta descreve **uma** entidade e nada mais, ela é a entidade. Se
carrega uma segunda coisa (lista + paginação, entidade + contador, duas entidades), cada parte
ganha nome. Envelopar um recurso único só adiciona um nível que o cliente tem que desembrulhar
sem ganhar nada em troca — e a maioria esmagadora dos endpoints já era crua.

### Ajustes exigidos por esta regra (dono: **Agent-API-Fixes**)

| Endpoint | Era | Passa a ser |
|----------|-----|-------------|
| `POST /platform/tenants` (201) | `{ "tenant": TenantSummary }` | `TenantSummary` cru |

`CreateTenantResponse` em `shared/types/platform.types.ts` já é `TenantSummary` (alias) —
backend e frontend seguem o tipo. É a única mudança: os demais endpoints de recurso único já
respondiam crus.

### Exceção explícita, registrada

| Endpoint | Forma | Por quê |
|----------|-------|---------|
| `GET /themes/current` e `PATCH /themes/current` | `{ "theme": Theme }` | O mesmo objeto viaja aninhado em `tenant.theme` no `POST /auth/login`; desembrulhar aqui criaria duas formas do mesmo dado no bootstrap, e o ganho seria zero |
| `PATCH /proposals/:id/status` | `{ id, status, reasonLost, updatedAt }` | **Projeção parcial**, não envelope: devolve só os campos que a transição mudou. O recurso inteiro sai em `GET /proposals/:id`; recarregar a proposta toda a cada arrastar de card no Kanban seria desperdício |
| `PATCH /proposals/:id/discount` | `{ id, discountPercent, totalPrice }` | Mesma razão: só o que o recálculo mudou (§1) |
| `PATCH /proposals/:id/approve` e `PATCH /proposals/:id/reject` | `{ id, approvalStatus, approvedAt }` | Mesma razão. **Não carregam mais `message`** (Onda 6): texto de interface em pt-BR vindo do backend não tem quem o traduza — i18n é do frontend, e `approvalStatus` já carrega toda a informação |
| `POST /webhooks/whatsapp` (e variantes por tenant) | `{ "received": true }` | **Não é recurso:** é o ACK que a Meta exige. Não expõe nada do domínio e é idêntico em todos os caminhos, inclusive nos ignorados (§4) |

`POST /proposals` devolve `ProposalDetail` **cru**, sem campo extra (`CreateProposalResponse`,
`shared/types/proposal.types.ts`, é hoje só um alias de `ProposalDetail`). Até a Onda 7 havia um
`message` opcional em pt-BR quando a proposta caía em aprovação; foi removido (C7) pela mesma
razão de `PATCH .../approve` e `.../reject` (Onda 6, linha acima): texto de interface é do
frontend (i18n), e `approvalStatus: "pending"` já carrega toda a informação que a tela precisa.

Fora dessas linhas, qualquer envelope de recurso único é bug de contrato, não estilo.

---

## 1. Authentication & Users

**CRMLAB-32 (2026-09-20).** O refresh token deixou de viajar pelo corpo JSON:
sai só em `Set-Cookie`, httpOnly, ilegível por JavaScript. Resumo:

- `crm_refresh` — cookie do refresh, gravado por `/login` e `/refresh`, limpo por `/logout`.
  Atributos: `HttpOnly`; `Secure` (só em produção/homologação — TLS real; ausente em `development`/`test`,
  onde não há HTTPS local); `SameSite=Strict`; `Path=/` (CRMLAB-33, era `/api/v1/auth` —
  ver nota abaixo); `Max-Age` = `JWT_REFRESH_TTL` (7d).
- **`Path=/` desde CRMLAB-33 (D-151).** Era `/api/v1/auth`; ampliado porque
  o handshake de `/ws` também precisa do cookie e um cookie só aceita um `Path`. `/` também
  atende `PATCH /users/me/password` (abaixo), que lê o cookie da sessão atual para excluí-la da
  revogação em massa das outras sessões. O risco extra é nenhum: mesmo `HttpOnly`, mesmo
  `SameSite=Strict`, mesmo origin; só passa a viajar em mais endpoints do MESMO backend.
- `POST /refresh` exige o header `X-Requested-With: crm-lab` — proteção CSRF extra além de
  `SameSite=Strict`/`Path` (um form HTML cross-site não consegue setar header customizado).
- `RefreshRequest.refreshToken` no corpo é fallback **DEPRECIADO** de transição (clientes que
  ainda não migraram para o cookie); cookie tem prioridade quando os dois vêm juntos.
  **Remoção prevista: 2026-10-04.**
- `LoginResponse`/`RefreshResponse` (`shared/types/auth.types.ts`) não carregam mais
  `refreshToken` — só o access token.
- Backend NÃO liga `credentials: true` no CORS geral (`app.ts`): nginx serve SPA e API no mesmo
  origin em produção/homologação, então o cookie viaja sozinho sem CORS com credenciais.

### POST /auth/login
Fazer login.

**Request:**
```json
{
  "email": "user@lab.com",
  "password": "senha123"
}
```

**Response (200):**
```json
{
  "accessToken": "eyJhbGc...",
  "expiresIn": 900,
  "user": {
    "id": "uuid",
    "email": "user@lab.com",
    "name": "João Silva",
    "role": "attendant",
    "discountLimit": 15,
    "mustChangePassword": false
  },
  "tenant": {
    "id": "uuid",
    "name": "Lab Exemplo",
    "slug": "lab-exemplo",
    "theme": { "accent": "#c67139", ... }
  }
}
```
`Set-Cookie: crm_refresh=<token>; HttpOnly; Secure; SameSite=Strict; Path=/` (ver nota acima).

**`user.mustChangePassword` (CRMLAB-186, D-326):** `true` quando a senha atual é provisória
(gerada por `POST /users/:id/reset-password` ou pelo reset do console de plataforma). O
access token emitido nesse estado carrega o claim `mustChangePassword: true` (também no
`POST /auth/refresh`, que relê o usuário do banco) e o backend recusa **toda** rota
autenticada com `403 PASSWORD_CHANGE_REQUIRED`, menos `GET /users/me` e
`PATCH /users/me/password` — o handshake do `/ws` também é recusado. Depois da troca, o
cliente chama `POST /auth/refresh` para receber um access token sem o claim.

### POST /auth/refresh
Renovar access token usando o refresh do cookie `crm_refresh` (corpo vazio `{}` no caso normal).

**Request:**
```json
{}
```
Header: `X-Requested-With: crm-lab` (obrigatório — sem ele, `REFRESH_TOKEN_INVALID`).

Fallback depreciado (ver nota acima), sem cookie:
```json
{ "refreshToken": "eyJhbGc..." }
```

**Response (200):**
```json
{
  "accessToken": "eyJhbGc...",
  "expiresIn": 900
}
```
`Set-Cookie: crm_refresh=<token-novo>; ...` (mesmos atributos do login).

O refresh token é **rotacionado a cada uso** (SECURITY.md): a chamada revoga o token
enviado e emite um novo, devolvido só no `Set-Cookie` (D-014). Reusar um refresh já
rotacionado é tratado como roubo: devolve `REFRESH_TOKEN_INVALID` e revoga toda a família
de tokens do usuário (D-015).

**Erros:** `REFRESH_TOKEN_INVALID` (401 — inclui cookie/body ausentes e header
`X-Requested-With` ausente/errado), `USER_INACTIVE` (403), `TENANT_INACTIVE` (403)

### POST /auth/logout
Fazer logout (invalidar refresh token e limpar o cookie).

**Request:**
```json
{}
```
Lê o refresh do cookie `crm_refresh` (fallback depreciado: `{ "refreshToken": "..." }` no corpo).

**Response (200):**
```json
{
  "message": "Logged out successfully"
}
```
`Set-Cookie: crm_refresh=; Max-Age=0; Path=/` (limpa o cookie).

Idempotente: token desconhecido ou já revogado devolve a mesma resposta (não é oráculo).

### POST /auth/forgot-password (CRMLAB-39, D-172)
Solicita um link de redefinição de senha por e-mail (provedor Resend).

**Request:**
```json
{
  "email": "user@lab.com"
}
```

**Response (200):**
```json
{
  "message": "Se o e-mail existir, enviaremos um link de redefinição de senha"
}
```

**Sempre 200, sempre a mesma mensagem** — e-mail existente ou não, ativo ou não, tenant ativo
ou não: não é oráculo de conta (mesmo desenho anti-oráculo do `POST /auth/login`). Rate limit de
5 pedidos / 15 min por e-mail+IP, mesma janela do lockout de login; com Redis fora do ar a rota
falha FECHADA (`SERVICE_UNAVAILABLE`, D-139 — está na allow-list de rotas públicas).

Se o e-mail existir e a conta/tenant estiverem ativos: gera um token de uso único (30 min de
validade), invalida qualquer link anterior ainda não usado, envia o e-mail (fire-and-forget —
o envio nunca é aguardado pela resposta, para não vazar por timing se o e-mail existe) e grava
`audit_log` (`forgot_password_requested`).

**Erros:** `VALIDATION_ERROR` (400 — e-mail malformado), `RATE_LIMIT_EXCEEDED` (429),
`SERVICE_UNAVAILABLE` (503 — Redis fora do ar)

### POST /auth/reset-password (CRMLAB-39, D-172)
Conclui a redefinição de senha a partir do link recebido por e-mail.

**Request:**
```json
{
  "token": "token-do-link",
  "newPassword": "senha-nova-com-10-chars"
}
```

`newPassword` segue a mesma política de `PATCH /users/me/password` (D-153): mínimo 10
caracteres, fora da lista de senhas triviais.

**Response (200):**
```json
{ "message": "Senha redefinida com sucesso" }
```

**Efeito colateral:** revoga **TODAS** as famílias de refresh do usuário (ao contrário da troca
de senha autenticada, aqui não há sessão atual para excetuar — quem usa este endpoint não está
logado). Gera `audit_log` (`reset_password`).

**Erros:** `VALIDATION_ERROR` (400 — `details.fields.newPassword` quando a nova senha não passa
na política), `RESET_TOKEN_INVALID` (400 — token inexistente, já usado ou vencido; os três casos
respondem igual, de propósito)

### GET /users/me
Informações do usuário logado.

**Response (200):**
```json
{
  "id": "uuid",
  "email": "user@lab.com",
  "name": "João Silva",
  "role": "attendant",
  "discountLimit": 15,
  "createdAt": "2024-08-20T10:30:00Z"
}
```

Shape: `CurrentUserResponse` (`shared/types/auth.types.ts`) — **sem** `isActive` e
`lastLoginAt`, que são exclusivos de `ManagedUser`. Qualquer papel de laboratório
acessa; `platform_operator` recebe `403` (o console não tem caminho para `/users`).

**Erros:** `NOT_FOUND` (404 — token ainda válido de usuário já removido),
`FORBIDDEN` (403, `platform_operator`)

### GET /users/presence
Status de todos os usuários **ativos** do laboratório (CRMLAB-120, D-286). Qualquer papel de
laboratório; `platform_operator` recebe `403`.

**Response (200):**
```json
{
  "items": [
    { "userId": "uuid", "status": "online" },
    { "userId": "uuid", "status": "offline" }
  ],
  "myStatus": "busy"
}
```

- `status` (`UserPresenceStatus`) é o **efetivo**: `offline` sem aba aberta; `away` se ela escolheu
  Ausente ou está parada há 30 min; senão, o que ela escolheu.
- `myStatus` (`SelectableUserPresence`) é o que **quem pergunta** escolheu (`online`, `busy` ou
  `away`), mesmo quando o efetivo é `away` por inatividade. É o valor marcado no menu da barra lateral.

Shape: `UserPresenceResponse` (`shared/types/user-presence.types.ts`).

### PATCH /users/me/presence
Troca o status escolhido e/ou avisa inatividade (CRMLAB-120, D-286).

**Request:** ao menos um dos campos.
```json
{ "status": "busy", "idle": false }
```
- `status`: `online` | `busy` | `away`. `offline` **não** é aceito (só o sistema põe offline).
  Gravado em `users.presence_status`.
- `idle`: `true` depois de 30 min parada; `false` quando ela volta a mexer. Fica só em memória.

**Response (200):** `UserPresenceResponse`, igual ao `GET /users/presence`. Emite
`user.presence_changed { userId }` para o tenant quando o status efetivo pode ter mudado.

**Erros:** `VALIDATION_ERROR` (400 — corpo vazio, campo desconhecido ou `status: "offline"`),
`FORBIDDEN` (403, `platform_operator`)

### GET /users (admin apenas)
Tabela da tela `/settings/users`.

**Query Params:**
```
?page=1&limit=20        (limit máx. 100)
?search=joão            (nome OU e-mail, `ILIKE %termo%`)
?isActive=true
```

Ordenação fixa por `name ASC` — não há `sortBy` nesta rota.

**Response (200):**
```json
{
  "users": [
    {
      "id": "uuid",
      "email": "user@lab.com",
      "name": "João Silva",
      "role": "attendant",
      "discountLimit": 15,
      "isActive": true,
      "lastLoginAt": "2024-08-23T09:12:00Z",
      "createdAt": "2024-08-20T10:30:00Z"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 3, "totalPages": 1 }
}
```

**Erros:** `FORBIDDEN` (403, `details.requiredRoles: ["admin"]`)

### POST /users (admin apenas)
Criar usuário no próprio tenant.

**Request:**
```json
{
  "email": "novo@lab.com",
  "name": "Nova Gestora",
  "password": "senha-forte-123",
  "role": "manager",
  "discountLimit": 30
}
```

- `role` ∈ `attendant | representative | manager | admin` (`representative` desde D-329).
  `platform_operator` NÃO é atribuível aqui
  (pertence ao console da plataforma) → `VALIDATION_ERROR`.
- `discountLimit` é opcional: o default vem de `DEFAULT_DISCOUNT_LIMIT[role]`
  (`@crm-lab/shared`, BUSINESS_RULES §2).
- `password`: mínimo 8 caracteres (SECURITY.md).
- `name`: 2..255 caracteres. `discountLimit`: inteiro de 0 a 100.
- O e-mail é normalizado (trim + minúsculas) antes de gravar.
- Criação gera audit log `create_user`.

**Response (201):** o `ManagedUser` criado **sem envelope** (mesmo shape dos itens de
`GET /users`; `lastLoginAt` nasce `null`).

**Erros:** `VALIDATION_ERROR` (400, `details.fields`), `FORBIDDEN` (403,
`details.requiredRoles: ["admin"]`), `CONFLICT` (409, e-mail já usado no tenant —
`details.field: "email"`)

### PATCH /users/:id (admin apenas)
Editar papel, alçada, nome ou status. **Não existe DELETE**: desativa-se com
`isActive: false` (o histórico de propostas referencia o usuário).

**Request:** (todos os campos opcionais, ao menos um)
```json
{
  "name": "João Silva",
  "role": "manager",
  "discountLimit": 30,
  "isActive": true
}
```

Mudança de `role`, `discountLimit` ou `isActive` gera audit log
(`update_user_permissions`). Ninguém altera o próprio papel, a própria alçada ou o
próprio status — nem o admin (D-013) → `FORBIDDEN` com
`details.reason: "self_privilege_change"` e `details.fields: ["role", ...]` (os campos
que o usuário tentou mudar em si mesmo). Renomear-se a si próprio é permitido e **não**
gera audit log: só papel, alçada e status geram — e só quando o valor de fato mudou.

**Response (200):** o `ManagedUser` atualizado, **sem envelope**.

**Erros:** `VALIDATION_ERROR` (400), `FORBIDDEN` (403), `NOT_FOUND` (404 — inexistente
**ou de outro tenant**; nunca 403, para não vazar existência)

### POST /users/:id/reset-password (admin apenas — CRMLAB-186, D-326)
Gera uma senha provisória para **outro** usuário do próprio laboratório (atendente, gestor
ou admin), para quem esqueceu a senha e não tem o e-mail do "Esqueci minha senha". Sem
corpo. Só `admin` (gestor fica de fora nesta versão); `attendant`/`manager` → `403
FORBIDDEN` com `details.requiredRoles: ["admin"]`.

`:id` igual ao do próprio admin, inexistente ou de outro tenant → `404 NOT_FOUND` (a própria
senha se troca em `PATCH /users/me/password`; outro tenant nunca vira `403`).

**Response (200):**
```json
{ "userId": "uuid", "email": "atendente@lab.com", "temporaryPassword": "kQ7f2m9Xp1zR-a3B" }
```

`temporaryPassword` (16 caracteres aleatórios) aparece em texto plano **só nesta resposta,
uma única vez** — não é recuperável, não é logada. Efeitos, na mesma transação:
- grava o hash da senha provisória e liga `users.must_change_password`: no próximo login o
  usuário é obrigado a trocar a senha antes de usar o sistema (ver `POST /auth/login`);
- revoga **todas** as famílias de refresh do usuário (`revoked_reason = 'security'`) — quem
  estava logado com a senha antiga cai no próximo refresh.

Gera `audit_log` `reset_user_password` (`userId` = o admin, `entityId` = o usuário
resetado), sem `oldValues`/`newValues` — a senha nunca entra no log.

**Erros:** `NOT_FOUND` (404), `VALIDATION_ERROR` (400, `:id` não-uuid), `FORBIDDEN` (403).

### PATCH /users/me/password (CRMLAB-35)
Troca a própria senha. Qualquer papel de tenant (não é rota de admin — cada um troca a
sua). `platform_operator` cai em `denyPlatformOperator()` como o resto do módulo.

**Request:**
```json
{
  "currentPassword": "senha-atual",
  "newPassword": "senha-nova-com-10-chars"
}
```

`newPassword` mínimo 10 caracteres e fora de uma lista curta de senhas triviais embutida
(D-153 — decisão contra `zxcvbn` para não trazer dependência nova só para isso).

**Response (200):**
```json
{ "message": "Senha alterada com sucesso" }
```

**Efeito colateral, não é side-channel:** revoga TODAS as famílias de refresh do usuário
**exceto a da sessão que fez a troca** (identificada pelo cookie `crm_refresh` da própria
requisição, que o `Path=/` do CRMLAB-33 já entrega a esta rota — nota acima). Sem
cookie na requisição (cliente que ainda usa o fallback de corpo depreciado), revoga TODAS,
sem exceção — a sessão atual desloga junto nesse caso. Gera `audit_log`
(`change_own_password`).

**Senha provisória (CRMLAB-186, D-326):** a troca desliga `users.must_change_password`. É a
única rota (com `GET /users/me`) aceita enquanto o access token carrega
`mustChangePassword: true`; a `currentPassword` é a senha provisória recebida do admin. O
token da requisição continua com o claim até expirar — o cliente faz `POST /auth/refresh`
logo depois da troca para seguir navegando.

**Erros:** `VALIDATION_ERROR` (400 — `details.fields.currentPassword` quando a senha atual
não bate, `details.fields.newPassword` quando a nova não passa na política), `NOT_FOUND`
(404 — usuário sumiu no meio da requisição, caso raríssimo)

---

## 1b. Themes (Personalização)

Tela `/settings/theme`. D-005: o backend guarda **só** as 5 cores base + `radiusId` +
`fontId` + brand; as 27 variações são derivadas no frontend por `color-mix(in oklab)`.

Leitura (`GET /themes/current`, `GET /themes/presets`) é aberta a **qualquer usuário
autenticado do laboratório** — o preview da tela precisa dos presets. Só o `PATCH` é
admin. `platform_operator` recebe `403` em toda a seção.

### GET /themes/current
Tema do tenant logado. Tenant sem personalização recebe o tema padrão (preset
`terracota`, `fontId: "figtree"`, `radiusId: "suave"`).

**Response (200):**
```json
{
  "theme": {
    "accent": "#c67139",
    "accent2": "#7a8a5e",
    "bg": "#f5ead8",
    "surface": "#ebddc5",
    "text": "#1a1a1a",
    "fontId": "figtree",
    "radiusId": "suave",
    "brandName": null,
    "logoUrl": null
  }
}
```

O mesmo objeto viaja em `tenant.theme` na resposta de `POST /auth/login` — o frontend
não faz request extra no bootstrap.

### PATCH /themes/current (admin apenas)
Salvar personalização. PATCH parcial: campo não enviado permanece.

**Request:** (todos opcionais, ao menos um)
```json
{
  "accent": "#2f6f9f",
  "accent2": "#4f9d8b",
  "bg": "#eef3f7",
  "surface": "#dbe6ef",
  "text": "#1a1a1a",
  "fontId": "playfair",
  "radiusId": "redondo",
  "brandName": "Lab Azul",
  "logoUrl": null
}
```

- Cores: `#rrggbb` exato (6 dígitos, forma curta recusada) → `VALIDATION_ERROR` com
  `details.fields`
- `radiusId` ∈ `reto | suave | redondo`; `fontId` ∈ `figtree | playfair | system`
- `brandName` máx. 255, `logoUrl` máx. 500 — ambos anuláveis. Enviar `null` **apaga**
  o valor; omitir o campo o preserva (essa é a diferença entre `null` e ausente)
- Corpo vazio (`{}`) ou campo desconhecido → `VALIDATION_ERROR` (o schema é `strict`)
- `bg`, `surface` e `text` continuam **aceitos, gravados e devolvidos** (contrato inalterado),
  mas desde a D-250 o frontend os **ignora**: fundo branco e texto escuro são fixos na tela, e a
  Personalização não os envia mais. Nenhuma migração: temas antigos seguem válidos

**Response (200):** `{ "theme": { ... } }` — o tema salvo. Gera audit log `update_theme`.

**Erros:** `VALIDATION_ERROR` (400), `FORBIDDEN` (403, não-admin)

### GET /themes/presets
Os 5 temas prontos de `docs/design/DESIGN_TOKENS.md`. Estático — não toca o banco.

**Response (200):**
```json
{
  "presets": [
    {
      "id": "terracota",
      "name": "Terracota & Sálvia",
      "accent": "#c67139",
      "accent2": "#7a8a5e",
      "bg": "#f5ead8",
      "surface": "#ebddc5",
      "text": "#1a1a1a"
    }
  ]
}
```

Ordem e nomes, exatamente como saem do backend:

| id | name |
|---|---|
| `terracota` | Terracota & Sálvia |
| `jaleco` | Azul Jaleco |
| `esteril` | Verde Esterilizado |
| `hemograma` | Hemograma |
| `diagnostico` | Lilás Diagnóstico |

O preset **não** carrega `fontId`/`radiusId`/brand (`ThemePreset` = id + name + as 5
cores): aplicar um preset troca só as cores. O primeiro item é a origem do tema padrão
de `GET /themes/current`.

---

## 1c. Audit Log

### GET /audit (admin apenas)
Aba "Log de auditoria" da tela `/settings/users`. **Append-only**: não existe POST,
PATCH nem DELETE de audit log (SECURITY.md — logs nunca são editáveis via API).

**Query Params:**
```
?page=1&limit=20       (limit máx. 100)
?action=update_user_permissions    (máx. 100 caracteres, casamento exato)
?entityType=proposal               (máx. 50 caracteres, casamento exato)
?entityId=<uuid>                   (uuid — outro formato é VALIDATION_ERROR)
?userId=<uuid>                     (uuid)
?order=asc|desc        (default: desc, por timestamp; desempate pelo id)
```

**Response (200):**
```json
{
  "entries": [
    {
      "id": "uuid",
      "userId": "uuid",
      "userName": "Admin A",
      "action": "update_user_permissions",
      "entityType": "user",
      "entityId": "uuid",
      "oldValues": { "role": "attendant", "discountLimit": 15 },
      "newValues": { "role": "manager", "discountLimit": 30 },
      "ipAddress": "10.0.0.1",
      "timestamp": "2026-08-23T17:31:00Z"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

`userId`, `userName`, `oldValues`, `newValues` e `ipAddress` são **anuláveis**
(`AuditEntry` em `shared/types/audit.types.ts`): ação de sistema não tem autor, e
criação não tem `oldValues`.

Ações registradas hoje: `login`, `logout`, `refresh_token_reuse_detected`, `create_user`,
`update_user_permissions`, `update_theme`, `create_conversation`, `assign_conversation`,
`update_conversation_status`, `create_proposal`, `update_proposal_status`,
`update_proposal_discount`, `approve_discount`, `reject_discount`, `update_patient`,
`export_patient_data`, `anonymize_patient`, `update_channel_settings` e `create_tenant`
(este último nasce no console e é gravado sob o tenant do **operador**, não sob o
laboratório recém-criado — logo não aparece no `/audit` do lab novo).
`action` é `string` livre no tipo — não há enum fechado. Entrada de outro tenant nunca
aparece (RLS).

**Erros:** `FORBIDDEN` (403, `details.requiredRoles: ["admin"]`)

---

## 2. Conversations (Chats)

### GET /conversations
Listar conversas do usuário.

**Recorte por papel (não é filtro opcional):** atendente recebe apenas as conversas
atribuídas a ele **mais** a fila não atribuída (e as em que participa, D-263); gestor e admin
recebem todas as do laboratório. **Exceção (CRMLAB-108, D-273):** com `?status=closed` a
atendente recebe as encerradas de **todas** do laboratório — só com esse filtro; sem `status`,
a lista segue sem as encerradas alheias. Nesse caso `counts.unread` continua contando só o
recorte dela (encerrada alheia não soma), e `?unread=true` usa esse mesmo recorte na lista. `platform_operator` recebe `FORBIDDEN` (PAGES.md §11).

**Query Params:**
```
?status=active|closed          # D-174: `archived` não existe mais
?scope=mine|unassigned|participating|all  # default: all — os chips da coluna 1
?unread=true                      # só com não lidas (`unreadCount > 0`) — CRMLAB-68, D-229
?page=1&limit=20                  # limit máx. 100
?search=joão                      # máx. 120 caracteres
?sortBy=lastMessageAt|createdAt|unreadCount|patientName&order=desc
```

`sortBy` default `lastMessageAt`, `order` default `desc` (qualquer valor diferente de
`asc` cai no default). `search` casa **pedaço** do nome do paciente (D-296: cada palavra do
termo precisa aparecer em alguma parte do nome, em qualquer ordem, sem diferenciar acento nem
maiúscula — "mar sil" acha "Maria da Silva"; conectivos `de/da/do/das/dos/e/d'` são ignorados
quando há outra palavra) **OU** o telefone: o termo é reduzido a dígitos e só
entra na busca por telefone quando sobram **3 dígitos ou mais**. Com `search`, quem tem o nome
começando pela 1ª palavra vem antes (depois das fixadas); dentro disso vale `sortBy`.

**Response (200):**
```json
{
  "conversations": [
    {
      "id": "uuid",
      "patientId": "3f1c9b0e-2d54-4a7b-9c11-8e2a6d5f4b30",
      "patientName": "João Santos",
      "patientPhone": "(11) 98765-4321",
      "assignedTo": "uuid",
      "assignedToName": "Maria Souza",
      "channel": "whatsapp",
      "status": "active",
      "unreadCount": 3,
      "lastMessagePreview": "Olá, quanto custa um hemograma?",
      "lastMessageAt": "2024-08-23T14:30:00Z",
      "tags": ["orçamento", "hemograma"],
      "pinned": true,
      "createdAt": "2024-08-20T10:00:00Z",
      "awaitingReplySince": "2024-08-23T14:22:00.000Z",
      "participants": [{ "id": "uuid", "name": "Gestora Ana" }]
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 150,
    "totalPages": 8
  },
  "counts": { "mine": 12, "unassigned": 7, "unread": 4, "participating": 1 }
}
```

`pinned` é **do usuário que pediu** (Onda 8 §2.3): a mesma conversa vem `true` para quem
a fixou e `false` para as colegas. Conversas fixadas vêm **primeiro**, e dentro de cada
grupo a ordenação pedida (`sortBy`/`order`) continua valendo. Os `counts` **não** mudam:
fixar é organização visual, não filtro.

`counts` alimenta os chips "Minhas N" / "Não atribuídas N". Os dois números saem do
MESMO `SELECT` da listagem (`COUNT(*) FILTER (...)`), com os mesmos filtros de
visibilidade, status e busca — nunca de contador mantido à parte (BUSINESS_RULES §5).
Por isso eles **não** mudam quando `?scope=` muda: o chip não clicado continua
mostrando o próprio número, e `pagination.total` é que acompanha o escopo.

**Participantes (CRMLAB-93, D-263).** Atendente também vê as conversas em que **participa**.
`participants` (`{ id, name }[]`, em ordem de entrada; vazio = ninguém) vem na lista e no detalhe.
`?scope=participating` = conversas em que o usuário logado participa; `counts.participating` é o
número do chip "Participando", do mesmo `SELECT` dos outros counts.

**Não lidas (CRMLAB-68, D-229).** `?unread=true` é recorte de listagem como o `scope`: filtra
`unreadCount > 0`, entra em `pagination.total` e **não** nos `counts`. `counts.unread` (chip
"Não lidas N") sai do mesmo `COUNT(*) FILTER` dos outros dois — conversas com `unreadCount > 0`
no recorte de visibilidade/status/busca. Campo **opcional** no tipo (acrescentado no CRMLAB-68);
o backend sempre manda. `unread` aceita `true`/`false`; `false` = sem filtro.

Cada item traz `assignedToName` e `lastMessagePreview` já resolvidos (o frontend não
faz request extra por conversa). Shape completo: `Conversation` em
`shared/types/conversation.types.ts`. Anuláveis: `patientId`, `patientName`, `assignedTo`,
`assignedToName`, `lastMessagePreview`, `lastMessageAt`.
`lastMessagePreview` de mensagem **apagada** pelo remetente vem `""` (D-220) — a prévia
nunca devolve o conteúdo escondido.

**`whatsappWindow` (CRMLAB-137, D-310)** — só em `GET /conversations/:id` (não na listagem:
decisão de 05/11/2026, a lista fica leve; é o detalhe que troca o Composer para "só template"):
`{ "open": true, "remainingSeconds": 5400, "expiresAt": "2026-11-05T14:35:00Z",
"lastPatientMessageAt": "2026-11-04T14:35:00Z" }` quando a conversa é WhatsApp em `cloud_api`.
Fechada: `open: false`, `remainingSeconds: 0`; `expiresAt`/`lastPatientMessageAt` são `null` se o
paciente nunca escreveu. `remainingSeconds` vem do relógio do banco (o cliente só desconta o tempo
desde a resposta, sem depender do próprio relógio). `null` em `qr`, `direct`, `web` ou laboratório
sem linha de canal. Derivado da última mensagem **não apagada** do paciente + 24 h, nunca gravado.

**`patientHasWritten` (CRMLAB-134, D-305)** — `true` quando a conversa tem ao menos uma mensagem
do paciente (`senderType: "patient"`). Sempre presente, na lista e no detalhe. `false` = enviar
para ela é **primeiro contato** (a tela avisa; o limite da D-306 pode recusar).

**`awaitingReplySince` (CRMLAB-84, D-254)** — hora da **primeira** mensagem do paciente depois
da última resposta de pessoa do laboratório (`senderType: "agent"` sem `automation` — CRM ou
celular) **ou do último encerramento** ("Atendimento encerrado por X"), o que for mais recente
(D-259, a mesma fronteira do relatório de tempo de resposta, §5). Sem resposta nem encerramento
ainda: a primeira mensagem do paciente. `null` quando a atendente falou por último, quando nada
do paciente veio depois do último encerramento, quando só há mensagem automática/de sistema ou
quando a conversa está encerrada. Mensagem automática e de sistema (exceto o encerramento)
**não** zeram a espera. Vem também no detalhe
(`GET /conversations/:id`). É a base do alerta de tempo de resposta: o navegador conta os minutos
**úteis** desde ela (`responseAlertMinutes`, §6c/§6e). Campo **opcional** no tipo; o backend
sempre manda.

`patientId` é o **id do cadastro** (`patients.id`, D-059) — a porta de entrada da Ficha do
Paciente (`/patients/:id`, PAGES.md §3). Campo **opcional acrescentado em D-079**: backward
compatible, cliente que não conhece o campo ignora. É `null` para conversa anterior ao backfill
da migração 003 que ainda não passou por `findOrCreateByPhone` (D-072) — e nesse caso a UI
**não mostra o link**, em vez de mostrar um link quebrado. Os campos denormalizados
`patientName`/`patientPhone` continuam sendo o que a lista renderiza (D-059): `patientId` serve
para navegar, não para exibir.

**Erros:** `FORBIDDEN` (403, `platform_operator`), `VALIDATION_ERROR` (400, query fora
do enum — `scope`, `status`, `sortBy`, `order`, `unread`, `limit` > 100)

### GET /conversations/search/messages (CRMLAB-68, D-228)
Busca pelo **conteúdo** das mensagens em todas as conversas que o usuário pode ver — o bloco
"Mensagens" da busca do inbox (PAGES.md §2).

**Query Params:**
```
?q=glicose            # obrigatório; 2 a 120 caracteres depois do trim
?page=1&limit=20      # limit máx. 100
```

**Como casa:** ignora maiúscula e acento ("orcamento" acha "orçamento", "glicose" acha
"Glicose"); cada palavra do termo casa por **prefixo** ("hemog" acha "hemograma") e **todas** as
palavras precisam estar na mensagem. Full-text `portuguese` sobre `crm_unaccent(content)`, com
índice GIN (migração 043).

**Nunca aparece:** mensagem apagada pelo remetente (D-220), evento de sistema, outro laboratório
e — para atendente — conversa de outra atendente (o recorte da fila: as dela + as livres;
gestor/admin veem todas). Conversa encerrada aparece.

**Response (200):**
```json
{
  "results": [
    {
      "messageId": "uuid",
      "conversationId": "uuid",
      "patientName": "João Santos",
      "patientPhone": "+5511987654321",
      "senderType": "patient",
      "senderName": "João Santos",
      "messageType": "text",
      "content": "Preciso fazer o exame de glicose em jejum?",
      "createdAt": "2024-08-23T14:25:00Z"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

Ordem: da mensagem mais nova para a mais antiga. `content` vem **inteiro**: o trecho e o
destaque são montados pela tela (D-228 item 6). Shape: `MessageSearchHit`.

**Erros:** `VALIDATION_ERROR` (400 — `q` ausente, curto ou acima de 120; `limit` > 100),
`FORBIDDEN` (403, `platform_operator`)

### GET /conversations/:id/messages (CRMLAB-68, D-228)
A mesma busca, **dentro de uma conversa** — a lupa do cabeçalho (PAGES.md §2).

**Query Params:** `?q=` (obrigatório, como acima) `&page=1&limit=20` (máx. 100).

**Response (200):** o mesmo `{ results: MessageSearchHit[], pagination }`, só com mensagens desta
conversa, da mais nova para a mais antiga.

**Erros:** `NOT_FOUND` (404 — inexistente, de outro tenant ou fora do recorte do usuário),
`VALIDATION_ERROR` (400, `:id` não-uuid ou `q` inválido), `FORBIDDEN` (403, `platform_operator`)

### POST /conversations
Criar um atendimento que **não veio do WhatsApp** — ligação, balcão, formulário do site.
É a porta de entrada manual do pipeline (PAGES.md §5): cria a conversa e a tela segue para
`/budget/new?conversationId=`, onde a proposta é montada pelo caminho de sempre.

**Request:**
```json
{
  "patientPhone": "(48) 99999-1234",
  "patientName": "Maria Souza",
  "patientEmail": null,
  "channel": "direct"
}
```

- `patientPhone`: obrigatório, 10 a 13 dígitos depois de descartar máscara. É normalizado para
  o mesmo formato que o webhook grava (`+5548999991234`) **antes** de procurar duplicata — sem
  isso o mesmo paciente ganharia uma segunda conversa por ter sido digitado sem o código do país
- `patientName`: opcional/anulável, 1..255 quando enviado. Ausente/`null` = sem nome — o cadastro
  existente não ganha nome e o que já tem não muda (CRMLAB-124: o "Enviar mensagem" da ficha de
  contato sem nome mandava o rótulo da tela, que virava o nome do cadastro)
- `patientEmail`: opcional/anulável, e-mail válido, máx. 255
- `channel` ∈ `direct | web | sms`. **`whatsapp` é recusado** com `VALIDATION_ERROR`: conversa
  desse canal nasce pelo webhook, que deduplica por `externalId`, ou por
  `POST /conversations/whatsapp` (D-175), que já envia a primeira mensagem. "Ligação" e "presencial"
  caem as duas em `direct` — separá-las exigiria coluna nova (fora do escopo do v1)

**Comportamento:** mesmo `findOrCreateByPhone` do webhook — a linha de `patients` é criada ou
reaproveitada na MESMA transação (D-059). Duas diferenças: o canal vem do formulário e a conversa
nasce **atribuída a quem cadastrou** (`assigned_to = usuário logado`), não na fila livre. Conversa
**preexistente** naquele telefone é devolvida como está, **sem trocar de dono** — criar não
reatribui; para isso existe `PATCH /conversations/:id`. **Exceção (D-174):** conversa
preexistente **encerrada** (`closed`) é **reaberta** (`active`) e atribuída a quem cadastrou,
qualquer que fosse a dona anterior, com a mensagem de sistema "Atendimento reaberto por <nome>".

**Response (201):** `ConversationDetail` cru — o mesmo shape do campo `conversation` de
`GET /conversations/:id`. `201` também quando a conversa foi reaproveitada: o cliente não
distingue os dois casos, e não precisa — o destino é o mesmo.

**Erros:** `VALIDATION_ERROR` (400 — telefone/nome/e-mail inválidos, `channel` fora do enum),
`CONVERSATION_ALREADY_ASSIGNED` (409, `details: { assignedTo, assignedToName }`) quando o telefone
já tem conversa **ativa** de outro atendente (encerrada reabre, D-174). Aqui o 409 é deliberado, e é a exceção à regra do 404:
devolver `NOT_FOUND` mandaria o atendente montar orçamento numa conversa que ele não consegue
abrir. `FORBIDDEN` (403, `platform_operator`).

### POST /conversations/whatsapp (CRMLAB-50, D-175)
Botão **"Nova conversa"** da lista de conversas (PAGES.md §2): o atendente manda a **primeira
mensagem de WhatsApp** para um número. Cria a conversa (se o número ainda não tem uma) e envia a
mensagem pelo canal WhatsApp do laboratório, pelo **mesmo** `MessageService.createFromAgent` de
`POST /conversations/:id/messages` — não existe caminho paralelo de envio.

**Request** (`StartWhatsAppConversationRequest`):
```json
{
  "phone": "(48) 99999-1234",
  "content": "Olá! Aqui é do laboratório, tudo bem?"
}
```

- `phone`: obrigatório, máx. 20 caracteres, **telefone brasileiro** validado por
  `normalizeBrazilianPhone` (`@crm-lab/shared`): com ou sem máscara, com ou sem o `55`; DDD
  (dois dígitos de 1 a 9) + 9 dígitos começando por 9 (celular) ou 8 dígitos começando de 2 a 9.
  É normalizado para E.164 (`+5548999991234`) antes de procurar duplicata
- `content`: 1..4000 caracteres (trim aplicado) — o mesmo limite de
  `POST /conversations/:id/messages`. **Exclusivo de `template`** (exatamente um dos dois).
- `template` (CRMLAB-136, D-309): `{ name, language, variables: string[] }`, o mesmo de
  `POST /conversations/:id/messages`. É o primeiro contato pela Cloud API (vale fora da janela).
  Credencial e modelo são conferidos **antes** de criar a conversa do número novo: modelo fora da
  lista aprovada (`NOT_FOUND`, `whatsapp_template`), variáveis erradas ou laboratório em `qr`
  (`VALIDATION_ERROR`) não deixam conversa vazia. Com `template`, `CHANNEL_CLOUD_API_NOT_CONFIGURED`
  (409) e `CHANNEL_CLOUD_API_UNAVAILABLE` (503) também podem vir **antes** de criar — então **sem**
  `conversationId`/`created`: nada existe. O 503 com `details.reason: "meta_unreachable"` é a Meta
  fora do ar ao conferir o modelo (não a instalação).

**Comportamento (D-175):**
- **Número que já tem conversa no laboratório → reaproveita**, nunca duplica. O dedupe é o de
  `findOrCreateByPhone` (dígitos do telefone, D-059/D-072) — e reconhece o celular com e sem o
  nono dígito (`5548999991234` ≡ `554899991234`, D-176). O paciente também é o da conversa.
- **Número novo → cria** a conversa no canal `whatsapp`, **atribuída a quem enviou**, e o cadastro
  de `patients` na mesma transação, **sem nome** — igual ao número desconhecido que escreve pela
  primeira vez sem nome de perfil (o nome entra depois, pelo perfil do WhatsApp ou pela Ficha).
- Conversa existente **ativa de outro atendente** → `CONVERSATION_ALREADY_ASSIGNED` (409), a
  mesma regra de `POST /conversations`. Conversa da **fila livre** é reaproveitada e, como toda
  resposta de atendente, **passa a ser de quem enviou** (CRMLAB-75, D-215 — antes ficava livre).
- Conversa existente **encerrada** → reabre atribuída a quem enviou, com "Atendimento reaberto
  por <nome>" (D-174), e então envia.
- Conversa existente de outro canal (`direct`/`web`/`sms`, atendimento manual) → passa a
  `whatsapp` (audit `update_conversation_channel`): a mensagem sai pelo WhatsApp e as próximas
  do atendente também.
- Audit `create_conversation` quando cria (como os outros dois caminhos de criação).

**Response (201)** (`StartWhatsAppConversationResponse`):
```json
{
  "conversation": { "...": "ConversationDetail — o mesmo shape de GET /conversations/:id" },
  "message": { "...": "Message — o mesmo shape de POST /conversations/:id/messages" }
}
```

**Erros:** `WHATSAPP_WINDOW_CLOSED` (409, D-310 — `details: { conversationId, lastPatientMessageAt, windowClosedAt, created }`; conversa já existente (`created: false`): nada muda, nem reabre nem troca o canal; número novo: a conversa fica criada, sem mensagem), `FIRST_CONTACT_LIMIT_REACHED` (409, D-306 — `details: { limit, retryAt, conversationId, created }`: a conversa fica criada, sem mensagem), `VALIDATION_ERROR` (400 — `details.fields.phone` / `details.fields.content`),
`CONVERSATION_ALREADY_ASSIGNED` (409, `details: { assignedTo, assignedToName }` — ativa de outro atendente: sai **antes** da credencial e da janela, sem `conversationId`),
`CHANNEL_CLOUD_API_UNAVAILABLE` (503, D-308 — produção sem `WHATSAPP_API_URL`; `details: { conversationId, created }`), `CHANNEL_CLOUD_API_NOT_CONFIGURED` (409, D-308 — `details: { missing, conversationId, created }`). Nos quatro, `created: true` = número novo, a conversa fica
criada, sem mensagem; `created: false` = conversa que já existia, nada muda nela, `MESSAGE_SEND_FAILED` (502, `details: { messageId, conversationId }` — canal indisponível ou
desligado (em `cloud_api`, falta de credencial é o 409 acima, antes de gravar): a conversa **fica criada** e a mensagem gravada como `failed`, como em
`POST /conversations/:id/messages`; `conversationId` existe para a tela abrir a conversa mesmo
assim), `FORBIDDEN` (403, `platform_operator`).

### POST /conversations/whatsapp/open (CRMLAB-70, D-236)
Botão **"Conversar"** do cartão de contato compartilhado: **abre a conversa que já existe** com o
número, **sem enviar mensagem**. Número sem conversa → `404`, e a tela cai na Nova conversa
(`POST /conversations/whatsapp`, com o telefone preenchido).

**Request** (`OpenWhatsAppConversationRequest`): `{ "phone": "+5548988887777" }` — mesma validação
de `phone` do `POST /conversations/whatsapp` (`normalizeBrazilianPhone`, máx. 20).

**Comportamento:**
- Acha pelo **mesmo** casamento de telefone de `findOrCreateByPhone` (dígitos, com e sem o nono
  dígito — D-176), **só neste laboratório** (RLS). **Não cria** conversa nem paciente.
- Conversa **encerrada** → reabre atribuída a quem clicou, com "Atendimento reaberto por <nome>"
  e audit `update_conversation_status` — o mesmo que `POST /conversations` e
  `POST /conversations/whatsapp` já fazem com número encerrado (D-174).
- Conversa **ativa de outro atendente** (fora do recorte de quem pede) →
  `CONVERSATION_ALREADY_ASSIGNED` (409), como na Nova conversa. Fila livre e a própria abrem
  **sem mudar de dona** (não há resposta, então o D-215 não se aplica).
- Não muda o canal da conversa (`direct`/`web`/`sms` continuam; quem troca é o envio).

**Response (200):** `ConversationDetail` (objeto cru, o mesmo shape de `GET /conversations/:id`
sem as mensagens).

**Erros:** `VALIDATION_ERROR` (400 — `details.fields.phone`), `NOT_FOUND` (404,
`resource: "conversation"` — o número não tem conversa neste laboratório),
`CONVERSATION_ALREADY_ASSIGNED` (409, `details: { assignedTo, assignedToName }`), `FORBIDDEN`
(403, `platform_operator`).

### GET /conversations/:id
Detalhes de uma conversa + histórico de mensagens.

**Marca a conversa como lida** (**D-035**; PAGES.md §2, "Ao abrir: markAsRead"): zera
`unreadCount` e passa as mensagens do paciente para `status: "read"` — é por isso que
o exemplo abaixo mostra `unreadCount: 0` enquanto a mesma conversa aparece na listagem
com `3`. Quem precisa do efeito sem carregar o histórico usa
`POST /conversations/:id/read`. O `markAsRead` roda **antes** da leitura e aplica o
recorte por papel: conversa fora do escopo do usuário devolve `404` sem ter tocado em
nada. Conversa **encerrada** está no escopo de qualquer atendente (D-273): detalhe, mensagens,
mídia e a busca abaixo abrem normalmente; a **ativa** de outra atendente continua `404`. Quem
só lê a encerrada alheia (não é dona, participante nem gestor/admin) **não** a marca como lida,
e pin, "marcar como não lida" e `tags` respondem `FORBIDDEN` (403).

Mensagens vêm em ordem cronológica **crescente**; `page=1` é a página mais recente.
`messageLimit` default 50, máx. 100.

**Query Params:**
```
?messageLimit=50&page=1
?messageLimit=50&before=<messageId>      (cursor — D-237, CRMLAB-71)
?messageLimit=50&after=<messageId>       (mais novas — D-230, CRMLAB-68)
?messageLimit=50&around=<messageId>      (janela em volta — D-230, CRMLAB-68)
```

`messageLimit` é o nome do contrato; `limit` é aceito como alias tolerante e vale o
mesmo (`messageLimit` ganha quando os dois vêm). Valor acima de 100 é recusado com
`VALIDATION_ERROR` — não é silenciosamente reduzido.

**Cursor (`before`, D-237).** `before=<messageId>` devolve as `messageLimit` mensagens
imediatamente **anteriores** àquela, na ordem `(createdAt, id)`. É o jeito de carregar
histórico: a tela de Atendimento pede a primeira página sem cursor e depois repete
`before=cursors.before` até ele voltar `null`.
- `cursors.before`: id da mensagem mais antiga da página quando **ainda há** histórico
  anterior; `null` quando a página chegou ao começo da conversa (não há o que pedir).
- `cursors.after` (D-230): id da mensagem mais **nova** da página quando **ainda há** mensagens
  mais novas que ela; `null` quando a página chega à última mensagem da conversa (a página mais
  recente é sempre `null`; uma página `before` sempre traz o id).
- **`after=<messageId>`**: as `messageLimit` mensagens imediatamente **posteriores** àquela, em
  ordem crescente. É como a tela desce de uma janela antiga até o fim, repetindo
  `after=cursors.after` até ele voltar `null`.
- **`around=<messageId>`**: a janela em volta da mensagem — até `floor(messageLimit/2)` mais
  novas que ela, e o restante com ela e as anteriores (perto do fim, a janela completa com
  histórico). É como "Ir até a mensagem" da busca abre a conversa. Também marca como lida.
- `before`, `after`, `around` e `page` são **excludentes** entre si: dois juntos →
  `VALIDATION_ERROR` (400). Cursor que não é uuid → `VALIDATION_ERROR`. Cursor que não é
  mensagem **desta** conversa (outra conversa, outro tenant, inexistente) → `NOT_FOUND` (404,
  `details.resource: "message"`).
- `pagination` segue com os quatro campos: `total`/`totalPages` são da conversa inteira; com
  qualquer cursor, `page` volta `1`.
- `cursors` vem também sem `before` (paginação por `page`): na primeira página é o ponto de
  partida do cursor.

**Response (200):**
```json
{
  "conversation": {
    "id": "uuid",
    "patientId": "3f1c9b0e-2d54-4a7b-9c11-8e2a6d5f4b30",
    "patientName": "João Santos",
    "patientPhone": "(11) 98765-4321",
    "patientEmail": "joao@email.com",
    "assignedTo": "uuid",
    "assignedToName": "Maria Souza",
    "channel": "whatsapp",
    "status": "active",
    "unreadCount": 0,
    "lastMessagePreview": "Oi João! Um hemograma custa R$ 89,90.",
    "lastMessageAt": "2024-08-23T14:27:00Z",
    "customFields": { "document": "123.456.789-00" },
    "tags": ["orçamento"],
    "createdAt": "2024-08-20T10:00:00Z"
  },
  "messages": [
    {
      "id": "uuid",
      "senderType": "patient",
      "senderId": null,
      "senderName": "João Santos",
      "content": "Olá, quanto custa um hemograma?",
      "messageType": "text",
      "attachmentUrl": null,
      "status": "read",
      "readAt": "2024-08-23T14:30:00Z",
      "createdAt": "2024-08-23T14:25:00Z"
    },
    {
      "id": "uuid",
      "senderType": "agent",
      "senderId": "uuid",
      "senderName": "Maria (Atendente)",
      "content": "Oi João! Um hemograma custa R$ 89,90.",
      "messageType": "text",
      "status": "delivered",
      "createdAt": "2024-08-23T14:27:00Z"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 50,
    "total": 120,
    "totalPages": 3
  },
  "cursors": {
    "before": "uuid-da-mensagem-mais-antiga-desta-pagina",
    "after": null
  },
  "canEditMessages": true
}
```

`canEditMessages` (CRMLAB-105, D-280): o canal desta conversa deixa a autora editar/apagar para
todos — WhatsApp pelo gateway Evolution (`qr`) ou o mock de dev. Cloud API, canal sem gateway ou
conversa fora do WhatsApp → `false` (a tela esconde os itens). Opcional no tipo; o backend sempre
manda.

`conversation` é `ConversationDetail` (= `Conversation` + `patientEmail` +
`customFields`) — inclui `patientId`, que é de onde a coluna 3 do inbox tira o link para a
ficha (D-079); `messages[]` é `Message`, com `senderName`, `attachmentUrl` e `readAt`
anuláveis. `pagination` é o `PaginationMeta` padrão — os quatro campos, sempre.
`cursors` é `MessageCursors` (`before`/`after`, ambos `string | null` — D-237).

**Citação, reações, edição e apagamento (CRMLAB-66, D-220/D-221/D-222).** Todo `Message`
(aqui, no `POST /messages`, no `/attachments` e em qualquer resposta que devolva mensagem)
traz também:

```json
{
  "quotedMessageId": "uuid | null",
  "quoted": {
    "id": "uuid | null",
    "senderType": "patient",
    "senderName": "João Santos",
    "preview": "Olá, quanto custa um hemograma?",
    "messageType": "text",
    "deleted": false
  },
  "reactions": [
    { "emoji": "👍", "reactorType": "patient", "userId": null, "userName": null, "reactedAt": "2024-08-23T14:31:00Z" }
  ],
  "editedAt": null,
  "deletedAt": null
}
```

- `quotedMessageId`: a mensagem citada, quando ela está no CRM. `quoted` é o **resumo** para a
  faixa do balão (`null` = não é resposta). `quoted.id` `null` = a original não está no CRM
  (anterior à conversa) — `preview` vem `''`. `quoted.deleted: true` = a original foi apagada:
  `preview` vem `''`. `preview` tem até 160 caracteres.
- `reactions`: no máximo **uma por lado** (`reactorType` `patient` | `agent`, D-222). `userId`/
  `userName` = atendente que reagiu pelo CRM; `null` para o paciente e para reação feita no
  celular do laboratório. Ordem: `patient` antes de `agent`.
- `editedAt`: preenchido quando o remetente editou no WhatsApp; `content` já é o texto novo. A
  versão anterior fica no banco (`message_edits`), **não** na API.
- `deletedAt`: preenchido quando o remetente apagou "para todos". **A API não devolve o conteúdo
  escondido** (D-220): `content: ""`, `attachmentUrl: null`, `quoted: null`, `reactions: []`. A
  linha e a mídia continuam no banco.

**Tipos de mensagem e metadados (CRMLAB-70, D-234).** `messageType` ∈ `text | image | audio |
pdf | doc | video | sticker | location | contact` (`MESSAGE_TYPES`). Todo `Message` traz também
(campos **opcionais** no tipo; o backend sempre manda):

```json
{
  "media": {
    "fileName": "exame.pdf",
    "fileSize": 184320,
    "mimeType": "application/pdf",
    "durationSec": null,
    "pageCount": 3,
    "thumbnail": null
  },
  "location": null,
  "contacts": []
}
```

- `media` (`MessageMediaInfo | null`): nome, tamanho em bytes e MIME **do arquivo gravado**
  (`message_media`), mais o que o WhatsApp mandou junto: `durationSec` (vídeo/áudio), `pageCount`
  (PDF) e `thumbnail` (miniatura JPEG do vídeo em base64, sem o prefixo `data:`). `null` sem
  anexo, com anexo de URL externa ou apagado/anonimizado.
- `location` (`MessageLocation | null`, só em `messageType: "location"`):
  `{ "latitude": -28.48, "longitude": -49.01, "name": "Laboratório", "address": "Rua X, 10" }`
  (`name`/`address` anuláveis).
- `contacts` (`MessageContact[]`, só em `messageType: "contact"`): `[{ "name": "Ana", "phone":
  "+5548999991234" }]` — `phone` anulável (vCard sem telefone).
- `content` continua sendo o **texto de fallback** (busca, prévia da lista, citação):
  `📍 <nome>`, `👤 <nome>`, `Figurinha`, ou a legenda/nome do arquivo. Mensagem apagada (D-220):
  `media: null`, `location: null`, `contacts: []`.
- Mensagens gravadas antes do CRMLAB-70 como `[Localizacao] …`/`[Contato] …` continuam `text`.

**Erros:** `NOT_FOUND` (404 — inexistente, de outro tenant **ou de outro atendente**;
nunca 403), `FORBIDDEN` (403, `platform_operator`), `VALIDATION_ERROR` (400, `:id` não-uuid)

### POST /conversations/:id/messages
Enviar mensagem em uma conversa.

**Request:**
```json
{
  "content": "Ótimo! Vou criar um orçamento para você.",
  "messageType": "text",
  "attachmentUrl": null
}
```

- `content`: 1..4000 caracteres (trim aplicado)
- `messageType` (opcional, default `text`) ∈ `text | image | audio | pdf | doc`
- `attachmentUrl` (opcional, anulável): **só** `/api/v1/media/<uuid>` (a mídia do próprio CRM, CRMLAB-165).
  URL externa, `javascript:` ou qualquer outro formato → `VALIDATION_ERROR` (`fields.attachmentUrl`).
  Anexo de arquivo novo sobe por `POST /conversations/:id/attachments`.
- `quotedMessageId` (opcional, anulável, uuid — CRMLAB-66, D-221): **responder citando**. Tem de
  ser uma mensagem **desta** conversa e não apagada; de outra conversa, de outro tenant,
  inexistente ou apagada → `NOT_FOUND` (`resource: "message"`). No WhatsApp a mensagem sai citada
  (Evolution `quoted`, Cloud API `context.message_id`); se a original não tem id externo, sai sem
  a citação para o canal e continua citada no CRM.

- `template` (opcional, objeto — CRMLAB-136, D-309): **só no canal WhatsApp em `cloud_api`**. Shape
  `{ "name": "lembrete_coleta", "language": "pt_BR", "variables": ["Maria", "12/11"] }`, **exclusivo de
  `content`** (os dois juntos → `VALIDATION_ERROR`). `name`+`language` têm de estar na lista de
  `GET /whatsapp/templates` (senão `NOT_FOUND`, `details.resource: "whatsapp_template"`);
  `variables` tem exatamente uma string não vazia por `{{n}}` do corpo, máx. 1024 cada, sem quebra
  de linha, tab nem 5+ espaços seguidos (a Meta recusa, 132018), e o corpo **já preenchido** cabe em
  1024 caracteres (senão `VALIDATION_ERROR`, sempre em `details.fields["template.variables"]`). A mensagem gravada tem `content` =
  corpo já preenchido, `messageType: "text"` e `template: { name, language, category }` na resposta
  (`Message.template`; `null` em texto livre). Em `qr`, `template` → `VALIDATION_ERROR`
  (`fields.template`). Com `template` não vão `quotedMessageId`, `attachmentUrl` nem `messageType`
  (`VALIDATION_ERROR`). O modelo é conferido na pré-checagem, **antes** de reabrir a encerrada ou
  assumir a fila (D-273), e depois da credencial (ordem: `CHANNEL_CLOUD_API_NOT_CONFIGURED` →
  modelo → janela). Resposta de participante por modelo não leva o `*Nome*` (o texto é o aprovado).
  O **"tentar de novo"** de uma mensagem por modelo reenvia o **mesmo** modelo com as mesmas
  variáveis (guardadas em `messages.template_variables`) e não depende da janela; com o canal já
  em `qr`, `VALIDATION_ERROR` (`fields.template`) e a mensagem continua `failed`. Meta fora do ar
  ao conferir o modelo: `CHANNEL_CLOUD_API_UNAVAILABLE` (503, `details.reason: "meta_unreachable"`),
  nada gravado.
- **Janela de 24 h (CRMLAB-137, D-310):** em `cloud_api`, sem `template`, só sai se a última mensagem
  do paciente tem menos de 24 h; senão `WHATSAPP_WINDOW_CLOSED` (409). Nada é gravado nem enviado.
  Com `template`, a janela não importa. A regra vale igual para `/attachments`, para o "tentar de
  novo" e para o cartão (`/proposals/:id/send`, `/resend`). Em `qr` não existe.

O recorte por papel é aplicado **antes** de escrever: conversa que o usuário não
enxerga devolve `NOT_FOUND`.

**Responder conversa encerrada reabre (CRMLAB-108, D-273):** conversa `closed` — de qualquer
dona, inclusive de quem envia — volta para `active` **atribuída a quem enviou**, com o audit
`update_conversation_status` e a mensagem de sistema "Atendimento reaberto por <nome>", e só
então a mensagem é gravada e enviada. Antes do D-273 isso era `CONVERSATION_ARCHIVED` (409).
Se o paciente ou outra atendente reabrir no mesmo instante e a conversa ficar com outra pessoa,
`CONVERSATION_ALREADY_ASSIGNED` (409) e nada sai. A citação (`quotedMessageId`) é validada
**antes** de reabrir: citação inválida responde `404` e a encerrada fica como estava.

**Responder assume a conversa (CRMLAB-75, D-215):** conversa **sem dona** (`assignedTo: null`)
passa a ser de quem enviou ANTES de a mensagem ser gravada — o mesmo claim atômico de
`PATCH /conversations/:id` (`assignedTo`), com o mesmo audit `assign_conversation`. Quem perde a
corrida recebe `CONVERSATION_ALREADY_ASSIGNED` (409, `details: { assignedTo, assignedToName }`) e a
mensagem **não** é gravada nem enviada ao paciente. Conversa já atribuída (à própria pessoa ou a
outra) não muda de dona. Vale também para `POST /conversations/:id/attachments` e para o envio
pelo cartão (`POST /proposals/:id/send`, `POST /proposals/:id/resend`), que usam o mesmo caminho.

**Response (201):**
```json
{
  "id": "uuid",
  "conversationId": "uuid",
  "senderType": "agent",
  "senderId": "uuid",
  "senderName": "Maria Souza",
  "content": "Ótimo! Vou criar um orçamento para você.",
  "messageType": "text",
  "attachmentUrl": null,
  "status": "sent",
  "readAt": null,
  "createdAt": "2024-08-23T14:35:00Z"
}
```

**Erros:** `CONFLICT` (409, D-320 — conversa de outro canal (`direct`/`web`/`sms`) que já recebeu mensagem do paciente pelo WhatsApp: a resposta não sairia; `details: { reason: "channel_not_whatsapp", channel }`; nada gravado), `WHATSAPP_WINDOW_CLOSED` (409, D-310 — `cloud_api`, texto livre fora das 24 h; `details: { conversationId, lastPatientMessageAt, windowClosedAt }`), `CHANNEL_CLOUD_API_UNAVAILABLE` (503, D-308 — produção sem `WHATSAPP_API_URL`; nada gravado), `CHANNEL_CLOUD_API_NOT_CONFIGURED` (409, D-308 — `cloud_api` sem `phone_number_id`/`waba_id`/token), `FIRST_CONTACT_LIMIT_REACHED` (409, D-306 — primeiro contato acima do teto da hora; `details: { limit, retryAt }`), `VALIDATION_ERROR` (400), `NOT_FOUND` (404),
`CONVERSATION_ALREADY_ASSIGNED` (409, conversa da fila livre assumida por outra pessoa no mesmo
instante — D-215 — ou encerrada reaberta por outra pessoa no mesmo instante — D-273), `MESSAGE_SEND_FAILED` (502, canal externo falhou após os retries), `FORBIDDEN`
(403, `platform_operator`)

**`status` da mensagem do atendimento (CRMLAB-67, D-225):** `pending | sent | delivered | read |
failed` — o tique do balão. No canal `whatsapp` a mensagem nasce `pending` (🕓, o WS
`conversation.new_message` sai antes do envio) e a resposta `201` já volta `sent` (o gateway
devolveu o id); o ack do celular sobe para `delivered` (✓✓) e `read` (✓✓ azul) pelo webhook, com
o WS `message.status_updated`. **Nunca rebaixa** (um `delivered` atrasado não apaga o `read`);
`failed` só a partir de `pending`/`sent`. Canal `direct`/`web` nasce `sent`. Mensagem do paciente:
`delivered` e, aberta a conversa, `read` (inalterado).

### POST /conversations/:id/attachments
Enviar um anexo (Onda 8 §4.3) — foto, PDF ou áudio para o paciente.

**Base64 em JSON, não multipart:** Express 4 não faz multipart sozinho, e o
gateway Evolution já resolve mídia em base64 nos dois sentidos. O custo é
~33% mais bytes no fio — irrelevante para recado de voz e foto de pedido
médico.

**Request:**
```json
{
  "fileName": "pedido-medico.jpg",
  "mimeType": "image/jpeg",
  "contentBase64": "/9j/4AAQSkZJRg...",
  "caption": "Pedido do Dr. Silva"
}
```

- `fileName`: 1..255 caracteres (usado só para exibição — o arquivo em disco é
  nomeado pelo id da mídia, nunca por este valor)
- `mimeType`: 1..127 caracteres
- `contentBase64`: obrigatório, decodificado e checado contra o teto de
  tamanho (15 MiB por arquivo)
- `quotedMessageId` (opcional, anulável, uuid): mesma regra de `POST /messages` (CRMLAB-66,
  D-221) — o anexo sai citando a mensagem
- `caption` (opcional, anulável, 0..1024 caracteres — CRMLAB-69, D-231): **legenda**. Aparada;
  vazia = sem legenda. Imagem, vídeo e documento levam a legenda ao WhatsApp e a mensagem gravada
  tem `content` = legenda (sem legenda, `content` = `fileName`, como antes). **Áudio não tem
  legenda**: o campo é ignorado (não vai ao gateway nem ao `content`)
- Vários arquivos = um POST por arquivo, em sequência (D-233). O `quotedMessageId` vai só no
  primeiro
- `scanId` (opcional, uuid — CRMLAB-184, D-327): manda uma foto da fila **Digitalizações** (§15) em vez
  de um arquivo. **Ou** `scanId` **ou** `fileName` + `mimeType` + `contentBase64` — os dois juntos, ou
  nenhum, é `VALIDATION_ERROR`. `caption` e `quotedMessageId` valem igual. O arquivo da fila entra no
  mesmo caminho do anexo (mesmas checagens, mesma ordem, mesma resposta) com `fileName`
  `digitalizacao-AAAAMMDD-HHMMSS.jpg`. A foto **sai da fila quando a mídia da mensagem é gravada**: recusa
  antes de gravar (janela fechada, 409, formato) mantém a foto na fila; `MESSAGE_SEND_FAILED` depois de
  gravar já a consumiu (o "tentar de novo" é o da mensagem). Foto inexistente, vencida, já usada ou de
  outro tenant → `NOT_FOUND` com `details: { reason: "scan_not_found" }`. Duas atendentes usando a mesma
  foto ao mesmo tempo: a segunda recebe esse `NOT_FOUND` (consumo com `DELETE ... RETURNING` na transação)

O recorte por papel é aplicado **antes** de gravar: conversa que o usuário não
enxerga devolve `NOT_FOUND`. Conversa sem dona é assumida por quem envia antes de gravar a
mídia (D-215, mesma regra e mesmo 409 de `POST /conversations/:id/messages`). Conversa
encerrada reabre para quem envia antes de gravar a mídia (D-273, mesma regra da mensagem) —
mas só **depois** de validar o arquivo (tipo, tamanho, conteúdo) e a citação: anexo recusado
não reabre nem troca a dona. `messageType` é derivado do `mimeType`
(`image/* → image`, `audio/* → audio`, `video/* → video` (CRMLAB-70), `application/pdf → pdf`,
resto → `doc`) — o cliente não escolhe.

**Áudio (CRMLAB-24, D-182):** o recado gravado no compositor usa este mesmo endpoint
(`fileName` `recado-de-voz.<ogg|webm|m4a>`, `mimeType` o do `MediaRecorder`, ex.
`audio/webm;codecs=opus`). No canal WhatsApp/Evolution, **todo** anexo `audio/*` sai por
`POST /message/sendWhatsAppAudio/:instance` — o gateway converte para `ogg/opus` e entrega como
recado de voz — e não por `/message/sendMedia`. O request e a resposta deste endpoint não mudam.

**Nome do arquivo (CRMLAB-131, D-303):** o `fileName` do `/message/sendMedia` sai com a
extensão do `mimetype` (`fileNameWithExtension`). O Evolution v2.3.7 recalcula o mimetype pelo
nome e grava `'false'` para extensão que não conhece (`.jfif`): o WhatsApp aceita (um tique) e
nunca entrega.

**Vídeo (CRMLAB-69, D-231):** `video/*` sai no `/message/sendMedia` com `mediatype: "video"`
(antes ia como `document`). Desde o CRMLAB-70 (D-234) o `messageType` gravado é `video`. A
allow-list aceita `video/mp4`, `video/quicktime` (.mov do iPhone), `video/3gpp` e `video/webm`,
com o mesmo teto de 15 MiB. **Só MP4 e 3GP saem como `mediatype: "video"`**; `.mov` e WebM saem
como `document` (o gateway não converte vídeo e o WhatsApp do paciente não garante tocar esses
contêineres — D-234 item 8). No CRM os quatro ficam `video`.

**Response (201):** o mesmo shape de `POST /conversations/:id/messages`, com
`attachmentUrl` apontando para `GET /media/:id` (nunca uma URL pública):

```json
{
  "id": "uuid",
  "conversationId": "uuid",
  "senderType": "agent",
  "senderId": "uuid",
  "senderName": "Maria Souza",
  "content": "Pedido do Dr. Silva",
  "messageType": "image",
  "attachmentUrl": "/api/v1/media/uuid",
  "status": "sent",
  "readAt": null,
  "createdAt": "2026-09-06T14:35:00Z"
}
```

**Cloud API (`cloud_api`, CRMLAB-140, D-314):** o arquivo sobe para a Meta (`POST /{phone_number_id}/media`)
e a mensagem sai por id de mídia. Formatos aceitos, conferidos **depois** da preparação (imagem já em
JPEG, D-290): imagem JPEG/PNG até 5 MB; áudio AAC, AMR, MP3, MP4, OGG até 16 MB; vídeo MP4/3GP até
16 MB; documento PDF, Word, Excel, PowerPoint e TXT. Recado de voz `audio/webm` é convertido para
OGG/Opus (ffmpeg, páginas de 20 ms para o iPhone tocar, D-319) e sai como recado de voz (`audio.voice: true`);
o CRM guarda e mostra o original. Ordem das checagens em `cloud_api`:
validação do arquivo (allow-list, teto de 15 MiB) → **formato da Meta** (`VALIDATION_ERROR` com
`details.reason: "cloud_api_media_type"` e `fields.mimeType` listando os aceitos — inclui GIF e PNG
**animados**; imagem acima de 5 MB → `MEDIA_TOO_LARGE` com `details.reason:
"cloud_api_image_limit"`, `details.max: 5242880`) → `CHANNEL_CLOUD_API_NOT_CONFIGURED` →
`WHATSAPP_WINDOW_CLOSED` (D-310) → `MESSAGE_SEND_FAILED` (upload ou envio recusado pela Meta, ou
conversão do áudio que falhou). O formato vem antes da janela para a atendente saber que o
problema é o arquivo. Nenhuma recusa antes do envio grava nada nem reabre a conversa. O "tentar de
novo" de um anexo (`POST .../retry`) confere o formato da Meta do mesmo jeito (anexo gravado no QR e
reenviado depois da troca → 400 com o motivo). Envio de anexo pela Meta: no máximo **2 tentativas**
(upload 12 s + envio 10 s cada; conversão do áudio, 15 s, fora delas), para caber nos 60 s do proxy.

**Erros:** `CONFLICT` (409, D-320 — conversa de outro canal (`direct`/`web`/`sms`) que já recebeu mensagem do paciente pelo WhatsApp: a resposta não sairia; `details: { reason: "channel_not_whatsapp", channel }`; nada gravado), `WHATSAPP_WINDOW_CLOSED` (409, D-310), `CHANNEL_CLOUD_API_UNAVAILABLE` (503, D-308 — produção sem `WHATSAPP_API_URL`; nada gravado), `CHANNEL_CLOUD_API_NOT_CONFIGURED` (409, D-308),
`VALIDATION_ERROR` (400), `NOT_FOUND` (404), `CONVERSATION_ALREADY_ASSIGNED` (409,
D-215/D-273), `MEDIA_TOO_LARGE` (413, acima do teto de 15 MiB, ou imagem acima de 5 MB em
`cloud_api`), `MESSAGE_SEND_FAILED` (502, canal externo falhou após os retries), `FORBIDDEN` (403,
`platform_operator`)

### PUT /conversations/:id/messages/:messageId/reaction · DELETE (CRMLAB-66, D-222)
Reagir a uma mensagem com um emoji (a barra rápida da tela: 👍 ❤️ 💚 😂 😮 😢 🙏). A reação é
**do laboratório** (um lado só): uma nova substitui a anterior, `DELETE` remove.

**Request (PUT):**
```json
{ "emoji": "👍" }
```
- `emoji`: 1..32 bytes (trim aplicado)

**Response:** `PUT` → `200` com a `Message` atualizada (objeto cru, D-070). `DELETE` → `204`
(idempotente: sem reação, continua `204`).

No WhatsApp a reação sai **antes** de gravar (Evolution `POST /message/sendReaction`, Cloud API
`type: "reaction"`); falhou após os retries → `MESSAGE_SEND_FAILED` e nada muda. Mensagem sem id
externo (canal `direct`/`web`, envio que falhou) reage só no CRM. Emite
`conversation.message_updated`.

**Erros:** `VALIDATION_ERROR` (400), `NOT_FOUND` (404 — conversa fora do recorte, mensagem de
outra conversa ou de outro tenant, mensagem apagada), `CONVERSATION_ARCHIVED` (409, atendimento
encerrado), `MESSAGE_SEND_FAILED` (502), `FORBIDDEN` (403, `platform_operator`). Mensagem de
sistema também é `NOT_FOUND` — não existe no WhatsApp do paciente.

### PATCH /conversations/:id/messages/:messageId · DELETE (CRMLAB-105, D-280)
A **autora** corrige (`PATCH`) ou apaga para todos (`DELETE`) uma mensagem que ela mesma mandou
ao paciente pelo CRM.

**Request (PATCH):**
```json
{ "content": "O exame custa R$ 89,90" }
```
- `content`: 1..4000 caracteres após trim (o teto do envio); foto/vídeo: até 1024 (legenda).

**Response:** `PATCH` → `200` com a `Message` atualizada (objeto cru, D-070; `editedAt`
preenchido). Texto igual ao atual → `200` sem ir ao canal. `DELETE` → `204`.

**Regras** (as mesmas da tela — `messageAuthorActionBlock` em `shared`):
- só `senderType: agent` com `senderId` = usuário logado. Mensagem de colega, do celular
  (`senderId` nulo, D-173), automática ou do paciente → `FORBIDDEN` (`reason: not_author`) —
  gestor/admin também;
- `CONFLICT` (409) com `details.reason`: `already_deleted`, `not_sent` (sem id externo: `pending`,
  `failed` ou canal sem gateway), `not_editable` (`PATCH` em tipo que não é `text`/`image`/`video`),
  `window_expired` (editar: 15 min — `MESSAGE_EDIT_WINDOW_MS`; apagar: 48 h —
  `MESSAGE_DELETE_WINDOW_MS`), `channel_unsupported` (Cloud API);
- ordem: valida → gateway (Evolution `POST /chat/updateMessage` / `DELETE
  /chat/deleteMessageForEveryone`, uma tentativa) → só então grava. Gateway recusou/falhou →
  `MESSAGE_SEND_FAILED` (502) e **nada muda**;
- edição: versão anterior em `message_edits` (`edited_by: agent`), `messages.edited_at`; apagar:
  `deleted_at` + `deleted_by: agent` — a linha e o texto ficam (D-220). Audit `edit_message`
  (`oldValues.content`/`newValues.content`) ou `delete_message` (`oldValues.content`), com o
  `userId` da autora. Emite `conversation.message_updated`. O eco do webhook depois é no-op.

**Erros:** `VALIDATION_ERROR` (400), `NOT_FOUND` (404 — conversa fora do recorte, mensagem de
outra conversa ou de outro tenant), `FORBIDDEN` (403 — não é a autora; `platform_operator`),
`CONFLICT` (409, acima), `MESSAGE_SEND_FAILED` (502).

### POST /conversations/:id/messages/:messageId/retry (CRMLAB-67, D-227)
"Tentar de novo" de uma mensagem que falhou. Reenvia **a mesma** mensagem (mesmo `id`, nenhuma
linha nova): ela volta a `pending` (WS `message.status_updated`), sai pelo canal com a citação
original, e termina `sent` ou de novo `failed`. Anexo relê o arquivo guardado
(`attachmentUrl` = `/api/v1/media/:id`).

**Request:** sem corpo.

**Response (200):** a `Message` (objeto cru, D-070) com `status: "sent"`.

**Erros:** `WHATSAPP_WINDOW_CLOSED` (409, D-310 — `details: { conversationId, lastPatientMessageAt, windowClosedAt }`; a linha continua `failed`), `FIRST_CONTACT_LIMIT_REACHED` (409, D-306 — primeiro contato acima do teto da hora; `details: { limit, retryAt }`), `CHANNEL_CLOUD_API_UNAVAILABLE` (503, D-308 — produção sem `WHATSAPP_API_URL`; nada gravado), `CHANNEL_CLOUD_API_NOT_CONFIGURED` (409, D-308 — `details: { missing }`; a linha continua `failed`, não passa a `pending`), `NOT_FOUND` (404 — conversa fora do recorte, mensagem de outra conversa ou de outro
tenant), `CONFLICT` (409 — a mensagem não é do atendimento, não está `failed` ou o atendimento
está encerrado), `MESSAGE_SEND_FAILED` (502 — falhou de novo; a linha continua `failed`; também
quando o arquivo do anexo sumiu do disco), `VALIDATION_ERROR` (400, id não-uuid), `FORBIDDEN`
(403, `platform_operator`)

### POST /conversations/:id/presence (CRMLAB-67, D-226/D-227)
Presença da atendente para o WhatsApp do paciente.

**Request:**
```json
{ "presence": "paused" }
```
- `presence` ∈ `paused | composing`. `paused`: a tela manda ao **abrir** a conversa — assina a
  presença do paciente (sem isso o WhatsApp não avisa "digitando…"/"online") sem mostrar nada a
  ele. `composing`: enquanto a atendente digita, no máximo 1 a cada 4 s — o paciente vê
  "digitando…" por 4 s.

**Response:** `204 No Content`, **na hora** — o gateway é chamado em segundo plano, uma
tentativa, erro só em log. Só age no canal `whatsapp` em `connection_mode: "qr"` (Evolution
`POST /chat/sendPresence/:instance`); Cloud API, `direct`/`web` e conversa encerrada → `204` sem
efeito.

**Erros:** `NOT_FOUND` (404 — conversa fora do recorte ou de outro tenant), `VALIDATION_ERROR`
(400), `FORBIDDEN` (403, `platform_operator`)

### POST /conversations/:id/read
Marcar a conversa como lida sem carregar o histórico. Idempotente.

**Response:** `204 No Content`

**Erros:** `NOT_FOUND` (404 — inexistente, de outro tenant ou fora do recorte do
usuário), `VALIDATION_ERROR` (400, `:id` não-uuid), `FORBIDDEN` (403, `platform_operator`)

### POST /conversations/:id/unread (CRMLAB-68, D-229)
"Marcar como não lida", padrão WhatsApp Web. Sem corpo. Idempotente.

Grava `unreadCount = max(unreadCount, 1)`: a conversa volta com a bolinha e só zera ao ser
aberta de novo (`GET /conversations/:id`) ou por `POST /read`. O contador é **por conversa**
(o mesmo que a fila já mostra), então vale para quem mais vê a conversa. **Não** muda
`lastMessageAt` nem o status das mensagens, **não** emite WebSocket (o aviso de mensagem nova
não dispara) e **não** gera audit log.

**Response:** `204 No Content`

**Erros:** `NOT_FOUND` (404 — inexistente, de outro tenant ou fora do recorte do
usuário), `VALIDATION_ERROR` (400, `:id` não-uuid), `FORBIDDEN` (403, `platform_operator`)

### GET /conversations/assignees
Quem pode receber uma conversa neste laboratório — a lista do menu "Transferir"
(PAGES.md §2). Aberta a **qualquer papel de tenant**, porque quem mais transfere é a
atendente, e `GET /users` é admin-only.

Devolve **só** `id`, `name` e `role` de usuários **ativos** com papel de tenant
(`attendant`, `manager`, `admin`). Nada de e-mail, alçada ou estado de conta:
afrouxar o `GET /users` existente vazaria a lista de pessoal completa para todo
atendente — mudança de superfície de segurança que ninguém pediu.

**Response (200):**
```json
{
  "assignees": [
    { "id": "uuid", "name": "Ana Lima", "role": "attendant" },
    { "id": "uuid", "name": "Maria Souza", "role": "manager" }
  ]
}
```

Ordenado por nome. `platform_operator` nunca aparece na lista **e** recebe `FORBIDDEN`
na rota (PAGES.md §11).

A transferência em si continua sendo `PATCH /conversations/:id` com
`{ "assignedTo": "<uuid>" | null }` — `null` devolve para a fila. Não há endpoint novo
para transferir.

**Erros:** `FORBIDDEN` (403, `platform_operator`), `UNAUTHORIZED` (401)

### GET /conversations/unread-count
Número do item "Atendimento" da barra lateral (CRMLAB-112, D-277). Qualquer papel de tenant.

Quantidade de **conversas** com mensagem não lida (`unread_count > 0`) — não a soma de
mensagens (CRMLAB-202, D-339: 2 pacientes com 6 mensagens cada = `2`) — entre as conversas com
`status = 'active'` no **mesmo recorte de visibilidade** da listagem: atendente = as próprias +
a fila livre + as em que participa (D-263); gestor/admin = todas do tenant. Encerradas nunca
contam. Uma query agregada, sem paginar nem trazer linhas.

**Response (200):**
```json
{ "unreadMessages": 2 }
```
O nome do campo ficou `unreadMessages` por compatibilidade (D-339): o valor é de **conversas**.

Não há evento WS próprio: o cliente refaz a contagem quando invalida o escopo `conversations`
(`conversation.new_message`, abrir a conversa = marcar como lida, transferir, encerrar).

**Erros:** `FORBIDDEN` (403, `platform_operator`), `UNAUTHORIZED` (401)

### POST /conversations/:id/pin · DELETE /conversations/:id/pin
Fixar / desafixar a conversa no topo da **sua** lista (Onda 8 §2.3). Qualquer papel de
tenant. O pin é **pessoal**: não altera nada que as colegas vejam.

**Response:** `204 No Content` nos dois verbos.

**Idempotentes:** fixar o que já está fixado é `204`, não erro; desafixar o que não está
fixado também. A chave `(user_id, conversation_id)` faz o trabalho no banco
(`ON CONFLICT DO NOTHING`).

Conversa inexistente, de outro tenant ou fora do recorte do usuário → `NOT_FOUND` (nunca
`FORBIDDEN`, CLAUDE.md regra 8). Fixar **não** gera audit log: é preferência de tela, não
ato sobre o atendimento.

**Erros:** `NOT_FOUND` (404), `VALIDATION_ERROR` (400, `:id` não-uuid), `FORBIDDEN` (403,
`platform_operator`)

### PATCH /conversations/:id
Atualizar conversa (status, tags, assigned_to).

`assignedTo` cobre assumir, transferir e devolver para a fila (`null`):

- conversa **livre**: a atribuição é decidida pelo banco (`UPDATE ... WHERE assigned_to
  IS NULL`). Duas chamadas simultâneas: a primeira ganha, a segunda recebe
  `CONVERSATION_ALREADY_ASSIGNED` (409) com
  `details: { assignedTo, assignedToName }`
- conversa **já atribuída**: só o próprio dono, gestor ou admin transferem; qualquer
  outro recebe o mesmo 409. A transferência gera a mensagem de sistema "Conversa
  transferida de A para B" (WORKFLOWS §5) e **preserva o histórico**
- `assignedTo` que não seja usuário ativo do laboratório → `VALIDATION_ERROR`

`status` ∈ `active | closed` (D-174):

- **encerrar** (`closed`) e **reativar** (`active`): só a **dona**, gestor ou admin. Atendente
  que não é dona — inclusive em conversa da fila livre — recebe `FORBIDDEN` (403). Conversa
  **ativa** de outra atendente continua `NOT_FOUND` (recorte por papel vem antes); a
  **encerrada** de outra atendente é visível (D-273) e responde `FORBIDDEN` — para reabri-la, a
  atendente responde (`POST /conversations/:id/messages`). `tags` em encerrada alheia: também
  `FORBIDDEN`
- encerrar **mantém** `assignedTo`, gera a mensagem de sistema "Atendimento encerrado por
  <nome>" e o audit log `update_conversation_status`. A conversa sai da fila (`?status=active`)
  e dos counts dos chips
- conversa encerrada **reabre sozinha** quando o paciente escreve (§2b, webhook): volta
  `active` com `assignedTo = null`

**Request:**
```json
{
  "status": "closed",
  "assignedTo": "uuid",
  "tags": ["orçamento", "realizado"]
}
```

**Response (200):**
```json
{
  "id": "uuid",
  "status": "closed",
  "assignedTo": "uuid",
  "assignedToName": "Maria Souza",
  "tags": ["orçamento", "realizado"]
}
```

Os três campos são opcionais no corpo, mas ao menos um é obrigatório →
`VALIDATION_ERROR`. `tags`: no máximo 20, cada uma de 1 a 50 caracteres. A ordem de
aplicação é **status → tags → atribuição** (deliberada: quem transfere e encerra na
mesma chamada perderia a visibilidade no meio do caminho se a atribuição viesse antes).
Mudança de status gera audit log `update_conversation_status`; atribuição gera
`assign_conversation`.

**Erros:** `VALIDATION_ERROR` (400, inclusive `status: "archived"`), `NOT_FOUND` (404),
`CONVERSATION_ALREADY_ASSIGNED` (409), `FORBIDDEN` (403 — `platform_operator`, ou mudança de
`status` por quem não é dona/gestor/admin), `CONFLICT` (409, `reason: "has_participants"` —
encerrar ou devolver para a fila com participante, D-263 itens 3 e 8)

**Participantes (CRMLAB-93, D-263).** Encerrar (`status: "closed"`) e devolver para a fila
(`assignedTo: null`) são recusados enquanto a conversa tiver participante (`CONFLICT`,
`details: { reason: "has_participants" }`) — inclusive para gestor/admin. Transferir para uma
participante a torna dona e a tira de `participants`; as outras ficam.

### POST /conversations/:id/participants (CRMLAB-93, D-263)
Chama uma colega para dentro da conversa sem transferir.

**Request:** `{ "userId": "uuid" }`

**Response (200):** `ConversationDetail` com `participants` atualizado.

- Só a **dona**, gestor ou admin → senão `FORBIDDEN` (403). Conversa invisível → `NOT_FOUND`.
- `userId` precisa ser usuário **ativo** do laboratório → senão `VALIDATION_ERROR`.
- Fila livre → `CONFLICT` `reason: "unassigned"`; encerrada → `CONFLICT` `reason: "closed"`.
- A dona ou quem já participa: no-op (200, sem evento).
- Gera "A adicionou B à conversa" (mensagem de sistema) e audit `add_conversation_participant`.

### DELETE /conversations/:id/participants/:userId (CRMLAB-93, D-263)
Remove a participante — ou, com o próprio id, **sai da conversa**.

**Response:** `204`.

- Remover outra pessoa: dona, gestor ou admin (`FORBIDDEN` para os outros). Sair: a própria
  participante.
- Quem não participa: no-op (204), como desafixar. Conversa invisível → `NOT_FOUND`.
- Gera "A removeu B da conversa" ou "B saiu da conversa" e audit
  `remove_conversation_participant`. A atendente removida deixa de ver a conversa (404).

---

## 2b. Webhooks do canal (WhatsApp) — PÚBLICOS

Não usam JWT: **quem autentica é a assinatura HMAC**. Verificada ANTES de qualquer
processamento e antes de qualquer escrita (SECURITY.md "Webhooks").

```
GET  /webhooks/whatsapp/:tenant          verificação da URL pela Meta (CRMLAB-139)
POST /webhooks/whatsapp/:tenant          mensagem recebida E status (a Meta manda os dois aqui)
POST /webhooks/whatsapp/:tenant/status   callback de status de entrega (compatibilidade)
POST /webhooks/whatsapp                  idem, com `tenantSlug` no corpo
POST /webhooks/whatsapp/status
```

`:tenant` é o `slug` (ou o uuid) do laboratório — é o que identifica o tenant quando
não há sessão. Resolvido o tenant, toda escrita acontece dentro do contexto de RLS.

**Headers:**
```
x-hub-signature-256: sha256=<hmac-sha256 do corpo, com WHATSAPP_WEBHOOK_SECRET>
```
Aceita também `x-signature-256` e `x-webhook-signature`. A comparação é feita em tempo
constante (`crypto.timingSafeEqual`).

**Request (formato Meta):** `entry[].changes[].value.messages[]` /
`entry[].changes[].value.statuses[]`. O formato simplificado
`{ "from", "text", "externalId" }` (o que o driver mock produz em dev) é aceito **só com o driver
mock** (D-308 item 5) e **só sem `entry`** no corpo: corpo com `entry[]` é sempre lido como da
Meta, mesmo vazio ou todo descartado (ver "Conferência do número" na seção da Cloud API).

**Response (sempre):**
```json
{ "received": true }
```
`200` em TODOS os caminhos — assinatura válida, assinatura inválida, tenant
desconhecido ou payload malformado. A resposta não varia de propósito: variar seria
dar um oráculo de enumeração ao atacante. O que aconteceu fica no log estruturado.

Efeitos do caminho autenticado:
1. `ConversationService.findOrCreateByPhone` — acha a conversa do telefone ou cria uma
   nova, já na fila não atribuída
2. `MessageService.createFromPatient` — grava a mensagem, incrementa `unreadCount`,
   sobe `lastMessageAt`. Conversa **encerrada** reabre antes (D-174): `status = 'active'`,
   `assignedTo = null` (fila "Não atribuídas") e mensagem de sistema "Atendimento reaberto
   pelo paciente". Vale também para o webhook do Evolution; mensagem `fromMe` **não** reabre
3. emite `conversation.new_message` no WebSocket, na room do tenant

**Idempotente:** reentrega com o mesmo `id` de mensagem (`external_message_id`) não
duplica linha nem evento.

#### Cloud API (Meta) — verificação, status e mensagem (CRMLAB-139, D-311)

**Handshake de verificação** (configuração do webhook no painel da Meta):
```
GET /webhooks/whatsapp/:tenant?hub.mode=subscribe&hub.verify_token=<t>&hub.challenge=<c>
```
`hub.verify_token` igual (tempo constante) a `WHATSAPP_WEBHOOK_VERIFY_TOKEN` → `200`, corpo
`text/plain` = `<c>`. Qualquer outro caso (token errado, env ausente, canal `isActive: false`,
tenant desconhecido, `hub.mode` diferente, `hub.challenge` fora de `[A-Za-z0-9._-]{1,256}` ou
repetido) → `403` sem corpo. **Única exceção** à regra "200 em
todos os caminhos" acima, e só neste `GET`: a Meta exige o eco.

**Assinatura do `POST`:** inalterada — HMAC-SHA256 do corpo cru em `x-hub-signature-256`, com o
`webhook_secret` do laboratório ou, na falta, `WHATSAPP_WEBHOOK_SECRET` (App Secret do app Meta).

**Conferência do número (falha fechado):** `entry[].changes[].value.metadata.phone_number_id` tem
de ser o `phone_number_id` do laboratório resolvido por `:tenant`; divergente ou **ausente** →
aquele `value` é descartado (log), `200`. Laboratório **sem** `phone_number_id` configurado não
recebe aviso no formato da Meta (`entry[]`): tudo descartado (log). Motivo: o segredo do HMAC pode
ser o App Secret da instalação inteira, e o número é o que separa um laboratório do outro.
**Formato plano** (`{ from, text }`, sem `entry[]`) só é aceito com o driver mock (mesma regra do
envio, D-308 item 5); com a URL real da Meta, descartado (log).

**Anti-replay:** o aviso no formato da Meta **não** passa pela guarda de corpo repetido (D-149): a
Meta reentrega o mesmo corpo byte a byte quando não recebeu o `200`, e a idempotência vem do
`external_message_id` (mensagens) e da ordem sem regressão (status).

**Mapeamento de status** (`value.statuses[]`, casa por `id` = `messages.external_message_id` **e
`tenant_id`**; desconhecido → ignorado com log):

| `status` da Meta | `messages.status` | Regra |
|---|---|---|
| `sent` | `sent` | só a partir de `pending` |
| `delivered` | `delivered` | só a partir de `pending`/`sent` |
| `read` | `read` | de qualquer anterior; grava `read_at` |
| `failed` | `failed` | só a partir de `pending`/`sent`; `errors[0].code` vai ao log |

**Nunca rebaixa** (ordem `pending < sent < delivered < read`; `failed` não sobrescreve
`delivered`/`read`) — D-225. Cada mudança emite `message.status_updated` no WS. Se o status traz
`pricing.category` ∈ `service | utility | marketing | authentication`, grava `messages.pricing_category`
(D-312, CRMLAB-141) — mesmo quando o status em si é repetido ou não sobe; outro valor é ignorado
com log.

**Mensagens e status no mesmo aviso:** a Meta manda tudo para `POST /webhooks/whatsapp/:tenant`;
o mesmo `POST` trata `value.messages[]` e `value.statuses[]` (a rota `/status` segue aceitando
status, por compatibilidade).

**Mensagem do paciente** (`value.messages[]`): mesmo caminho de sempre (`findOrCreateByPhone` +
`createFromPatient`, D-033, idempotente por `external_message_id`), com `received_via = 'cloud_api'`
(abre a janela de 24 h, D-310) e `context.id` → `quotedExternalId` (resposta citando, D-221). Todas
entram como `messageType: "text"`, sem `attachmentUrl`:

| `type` da Meta | `content` |
|---|---|
| `text` | `text.body` |
| `button` (botão de modelo) | `button.text` |
| `interactive` | `button_reply.title` ou `list_reply.title` (` — description`, quando há) |
| `location` | `📍 <name ou address> (<lat>, <lng>)` |
| `contacts` | `👤 <formatted_name> (<phone>)`, separados por vírgula |
| `image`, `audio`, `voice`, `video`, `document`, `sticker` | **baixada da Meta** (D-314): `messageType` pelo MIME gravado, `attachmentUrl = /api/v1/media/:id`, `content` = legenda ou nome do arquivo (como no QR). Se o download não der certo (mock, acima de 15 MiB, erro, timeout): legenda + aviso `[Recebido pela API oficial: <tipo> — não foi possível baixar o anexo. Peça ao paciente que envie de novo.]`, documento com o nome entre aspas |
| `unsupported` e tipos novos | aviso `[Recebido pela API oficial: um tipo de mensagem que o CRM ainda não mostra. …]`; se a Meta informar `unsupported.type` conhecido (`view_once`, `poll`/`poll_creation`, `edit`, `revoke`), o aviso diz o que foi (CRMLAB-183). Sempre loga `whatsapp.inbound_unsupported` com `type`, `subtype`, `externalId` e `errors[]` (`code`, `title`, `details`) — sem conteúdo nem telefone |
| `reaction` | **não é fala:** aplica/remove a reação do paciente na mensagem (D-222); alvo desconhecido → ignorado com log |
| `system`, `request_welcome`, `ephemeral` | ignorados (não viram fala nem reabrem conversa) |
| `unsupported` com `unsupported.type = album` | não vira fala (CRMLAB-220): a Meta manda cada foto do álbum em mensagem própria, segundos depois, e são elas que abrem a conversa e a janela de 24 h. Só o log `whatsapp.inbound_unsupported`. `unknown` e os demais seguem com o aviso acima |

**Download da mídia (D-314):** `GET /{media_id}` e `GET url`, com o Bearer do laboratório, 10 s por
chamada; o token só vai para `https` da Meta (`graph.facebook.com`, `*.fbsbx.com`, `*.whatsapp.net`,
`*.fbcdn.net`) ou para a origem de `WHATSAPP_API_URL`. Falha passageira (rede/DNS, timeout, 429, 5xx,
404 do arquivo) repete até 3 vezes, no máximo 20 s no total (CRMLAB-218); reentrega nesse meio-tempo
espera a que está em curso. Falha final → aviso de texto acima (nunca perde a mensagem), log
`whatsapp.inbound_media_fallback` com `reason`, `step`, `httpStatus`/`networkCode`, `attempts`, `mediaId`.

### Webhook do gateway Evolution (WhatsApp QR, Onda 7 — Bloco B) — PÚBLICO

```
POST /webhooks/evolution/:tenant
```

`:tenant` é o `slug` (ou uuid) do laboratório, mesmo padrão de `/webhooks/whatsapp/:tenant`
acima (D-032). Autentica por **token estático** em vez de HMAC — o gateway Evolution não assina
o corpo; a defesa é a comparação em tempo constante
(`crypto.timingSafeEqual`) do header contra `EVOLUTION_WEBHOOK_TOKEN`:

```
x-evolution-webhook-token: <EVOLUTION_WEBHOOK_TOKEN>
```

Mesma disciplina do webhook Meta: **kill switch `is_active` verificado antes de tudo** (D-074,
antes até do token), e resposta invariável para não dar oráculo de enumeração.

**Request (formato Evolution), três eventos traduzidos para os DTOs internos existentes.**

> ⚠️ **Grafia do `event`:** o gateway v2.3.7 envia **`messages.upsert`** — minúsculo e separado
> por **ponto** (verificado no `WebhookController` do container). A grafia `MESSAGES_UPSERT`
> deste documento era uma suposição: com comparação exata, nenhum evento real casava e a
> mensagem recebida sumia em silêncio. A rota normaliza (`toUpperCase()` + `.` → `_`) e aceita
> **as duas**; os exemplos abaixo usam a forma real.

```json
{ "event": "messages.upsert", "instance": "tenant-8f2a1c4b", "data": { "key": { "remoteJid": "554899990000@s.whatsapp.net", "id": "3EB0C767D26A1D2F4B", "fromMe": false }, "message": { "conversation": "Bom dia, gostaria de orçamento" }, "messageTimestamp": 1756555200 } }
```
Endereçamento por **LID** (privacidade do WhatsApp): `remoteJid` vem como `<id>@lid` e o
telefone real viaja em `remoteJidAlt`.
```json
{ "event": "messages.upsert", "instance": "tenant-8f2a1c4b", "data": { "key": { "remoteJid": "128999376343081@lid", "remoteJidAlt": "554899990000@s.whatsapp.net", "addressingMode": "lid", "fromMe": false }, "message": { "conversation": "Oi" } } }
```
```json
{ "event": "connection.update", "instance": "tenant-8f2a1c4b", "data": { "state": "open" } }
```
```json
{ "event": "qrcode.updated", "instance": "tenant-8f2a1c4b", "data": { "qrcode": { "base64": "data:image/png;base64,..." } } }
```

**Response (sempre):**
```json
{ "received": true }
```
`200` em TODOS os caminhos — token válido, token inválido, tenant desconhecido, canal
desativado ou payload malformado. Try/catch **por mensagem** dentro de `MESSAGES_UPSERT` (a
Evolution também pode entregar lote): uma mensagem malformada no meio do lote não derruba as
demais.

Efeitos:
**Qual `key` vira atendimento** (`inboundPhoneOf`, um único ponto de decisão — `remoteJid` nem
sempre é telefone, e tratá-lo como se fosse cria paciente fantasma que ninguém consegue
responder):

| `key` | Efeito |
|---|---|
| `fromMe: true` | **resposta do atendimento** (D-173) — o telefone sai das mesmas regras abaixo (`remoteJid`/`remoteJidAlt` é o paciente, destinatário da mensagem); ver "Mensagem do próprio número" |
| `remoteJid` termina em `@g.us` | **ignorada** — id de grupo não é paciente |
| `remoteJid` termina em `@lid` | telefone lido de **`remoteJidAlt`** |
| `@lid` sem `remoteJidAlt` | **descartada** — LID não é discável, não casa com o cadastro e não serve para responder; conversa presa a um LID seria pior que nenhuma |
| `<telefone>@s.whatsapp.net` | telefone lido do próprio `remoteJid` |

- `MESSAGES_UPSERT` → **reusa o caminho inteiro** do webhook Meta:
  `findOrCreateByPhone` → `MessageService.createFromPatient` (dedupe por `externalId`,
  `unreadCount`, `lastMessageAt`, WS `conversation.new_message`). A tela de Atendimento não
  muda — é o mesmo dado entrando por um canal diferente.
  **Mídia (Onda 8 §4.2):** `message.imageMessage`/`audioMessage`/`documentMessage`/
  `videoMessage`/`stickerMessage` são reconhecidos ao lado de
  `conversation`/`extendedTextMessage` (o webhook é registrado com
  `base64: true`). Vídeo e figurinha entraram na auditoria de 2026-09-17 — antes eram
  descartados em silêncio. **Desde o CRMLAB-70 (D-235):** vídeo gravado como `video/*` vira
  `messageType: "video"` (`seconds` → `media.durationSec`, `jpegThumbnail` → `media.thumbnail`);
  figurinha com arquivo de imagem vira `"sticker"`; áudio leva `durationSec` e PDF `pageCount`.
  **Sem arquivo:** `locationMessage`/`liveLocationMessage` viram `messageType: "location"` com
  `location` estruturado (sem coordenada válida: a linha de texto `[Localizacao] …` de antes);
  `contactMessage`/`contactsArrayMessage` viram `"contact"` com `contacts` (nome do
  `displayName`/`FN:`, telefone do `waid=` ou do `TEL` do vCard, até 10). `content` = texto de
  fallback (`📍 …`, `👤 …`).
  Arquivo acima do teto (15 MiB) é recusado com log — a mensagem não é
  criada, mas o evento continua respondendo `200 {received:true}` do mesmo jeito. **Risco
  aceito:** o campo exato onde o gateway v2.3.7 grava o base64 não foi confirmado contra um
  payload real; o parser aceita tanto `message.<tipo>Message.base64` quanto o nível do
  `message` — verificar contra o gateway de verdade antes de depender disto em produção.
- **Mensagem do próprio número (`fromMe: true`, D-173, CRMLAB-46).** Dois casos com a mesma
  cara: o **eco** do que o CRM enviou e o que o laboratório **digitou no celular**. Decide o
  `key.id`:
  | Situação | Efeito |
  |---|---|
  | `key.id` já existe em `messages` | eco do CRM ou reentrega — nada gravado, nada emitido |
  | `key.id` desconhecido, com envio do CRM **em voo** na conversa (atendente ou mensagem automática, `status: sent`, sem `externalId`, < 60 s) | espera até 8 s o envio gravar o `externalId`; apareceu → eco, descarta |
  | `key.id` desconhecido, sem envio em voo | mensagem do celular: `MessageService.createFromPhone` |

  A mensagem do celular volta em `GET /conversations/:id/messages` como
  `senderType: "agent"`, `senderId: null`, `senderName: "Enviada pelo celular"`,
  `status: "sent"` — mesmo lado das enviadas pelo CRM. **Não** incrementa `unreadCount`; sobe
  `lastMessageAt` e emite `conversation.new_message`. Número sem conversa **cria a conversa**
  (sem nome: o `pushName` de `fromMe` é o nome do laboratório). Mídia e legenda seguem o mesmo
  parser das recebidas. **Rede de segurança:** se o envio do CRM demorar mais que a espera, a
  cópia do celular é apagada quando o envio grava o mesmo `externalId` (conflito no índice da
  019), e `conversation.new_message` é reemitido — a duplicata nunca fica.

  **Mensagem automática (reingajamento, CRMLAB-62 — D-211 item 5):** o que o sistema manda
  sozinho volta como `senderType: "agent"`, `senderId: null`, `senderName: "Mensagem automática"`
  (coluna `messages.automation = 'reengagement'`). Mesmo lado das enviadas pelo CRM; não é
  cópia do celular e nunca é apagada pela rede de segurança acima.
- `CONNECTION_UPDATE` com `state: "open"` → grava `connected_at`, `phone_number` (informado
  pelo gateway), `connection_mode: "qr"`, `is_active: true` em `tenant_channels`.
- `CONNECTION_UPDATE` com `state: "close"` (inclusive `loggedOut`, que é como o gateway informa
  desconexão/banimento) → marca desconectado; a UI mostra "Reconectar". O contrato não distingue
  desconexão voluntária de banimento — ver a nota de risco em `docs/architecture/SECURITY.md`.
  O `data.statusReason` do gateway (código do Baileys: `401` = sessão encerrada, seja pelo
  celular, pelo WhatsApp com `device_removed` ou por logout pedido pela API) vai para o log
  `channel.whatsapp_disconnected` (`statusReason`, `requiresNewQr`) e para o evento WS
  `channel.connection_changed` como `requiresNewQr: true` quando for `401` — com 401 o gateway
  apaga a sessão e só um QR novo reconecta (D-184). Ausente ou não numérico → `statusReason:
  null`, `requiresNewQr: false`.
- `QRCODE_UPDATED` → grava o QR vigente no cache (`evolution:qr:<tenantId>`, TTL 70s), que é
  de onde `GET /settings/channels/whatsapp/qr` passa a ler. **Este evento é obrigatório na
  assinatura do webhook** (`evolution-client.ts`): sem ele o polling não tem fonte de QR.

**Citação, reação, edição e apagamento (CRMLAB-66, D-220..D-223).** Eventos assinados:
`EVOLUTION_WEBHOOK_EVENTS` (`lib/evolution-client.ts`) = `MESSAGES_UPSERT`, `MESSAGES_EDITED`,
`MESSAGES_DELETE`, `MESSAGES_UPDATE`, `PRESENCE_UPDATE` (os dois do CRMLAB-67),
`CONNECTION_UPDATE`, `QRCODE_UPDATED`. Instância criada antes disso recebe a
lista nova sozinha: o backend reaplica `/webhook/set` em todo laboratório `qr` **ao subir** e ao
conectar (D-223). Todos passam pela mesma checagem de `instance` do `MESSAGES_UPSERT`.

| Payload (forma do Evolution v2) | Efeito |
|---|---|
| `messages.upsert` com `data.contextInfo.stanzaId` (ou `message.<tipo>.contextInfo.stanzaId`) | mensagem gravada com `quoted_external_id` = `stanzaId` — a tela mostra a citação |
| `messages.upsert` com `messageType: "reactionMessage"`, `message.reactionMessage: { key: { id }, text: "👍" }` | reação do lado de quem mandou (`key.fromMe` false = paciente, true = laboratório) na mensagem `reactionMessage.key.id`; `text: ""` remove. Mensagem alvo desconhecida → descarte `mensagem_alvo_desconhecida` |
| `messages.upsert` com `message.protocolMessage: { type: "REVOKE" \| 0, key: { id } }` | marca `deleted_at` na mensagem `key.id` (D-220) |
| `messages.upsert` com `message.protocolMessage: { type: "MESSAGE_EDIT" \| 14, key: { id }, editedMessage: {...} }` (ou `message.editedMessage.message.protocolMessage`) | edição: texto novo em `content`, anterior em `message_edits` |
| `messages.edited` com `data` = o `protocolMessage` (`{ key, type, editedMessage }`) | idem — REVOKE que chegue por aqui também apaga |
| `messages.delete` com `data` = a `key` achatada (`{ remoteJid, fromMe, id, status: "DELETED" }`) ou `{ key: {...} }` | marca `deleted_at` |
| `messages.update` com `data = { keyId, remoteJid, fromMe: true, status }` — `status` texto (`ERROR`, `PENDING`, `SERVER_ACK`, `DELIVERY_ACK`, `READ`, `PLAYED`) ou número 0..5 (CRMLAB-67, D-225) | tique da mensagem `external_message_id = keyId`: `ERROR` → `failed`, `SERVER_ACK` → `sent`, `DELIVERY_ACK` → `delivered`, `READ`/`PLAYED` → `read`; `PENDING` ignorado. **Nunca rebaixa**; mudou → WS `message.status_updated`. `fromMe: false`, `status@broadcast` e status desconhecido: sem efeito |
| `presence.update` com `data = { id: "<jid>", presences: { "<jid>": { lastKnownPresence, lastSeen? } } }` (CRMLAB-67, D-226) | **nada no banco**: WS `conversation.presence` para a conversa do telefone (`composing` → `typing`, `recording` → `recording`, `available`/`paused` → `online`, `unavailable` → `offline`; `lastSeen` em segundos → `lastSeenAt` ISO). Sem conversa, grupo ou `@lid`: sem efeito. Fora do anti-replay (o corpo se repete) |

Apagar e editar: **nunca `DELETE`**; `deleted_by`/`edited_by` = o lado de quem mandou a original
(no WhatsApp só o autor apaga ou edita); mensagem de sistema nunca é afetada; editar mensagem já
apagada é ignorado; edição com o mesmo texto é no-op. Os dois gravam audit log
(`message_deleted_by_sender`/`message_edited_by_sender`, sem o texto) e os três (reação, edição,
apagamento) emitem `conversation.message_updated`. Alvo desconhecido → descarte contável
(`mensagem_alvo_desconhecida`).

**Idempotente:** mesma disciplina do webhook Meta — reentrega da mesma mensagem
(`externalId`/`key.id`) não duplica linha nem evento. Desde a migração **019** a garantia é
do **banco** (índice único parcial em `(tenant_id, external_message_id)`), não só do service:
o dedupe anterior era ler-depois-inserir, sem nada segurando entre o `SELECT` e o `INSERT`, e
o gateway reentrega o mesmo evento até 10 vezes. Duas reentregas concorrentes passavam as duas
pela leitura. O service trata a violação como sucesso idempotente e devolve a linha existente.

**Rate limit próprio.** As rotas de `/webhooks/*` não entram no balde de
`RATE_LIMIT_PER_MINUTE` (100/min, dimensionado para um usuário humano): elas têm
`RATE_LIMIT_WEBHOOK_PER_MINUTE` (600/min). O gateway fala por IP fixo e sem Bearer, então caía
na cota de uma pessoa — a auditoria de 2026-09-17 mediu **3754 respostas 429 e 462 entregas
abandonadas** em 12 minutos, e entrega abandonada é mensagem de paciente que não chega.

**Todo descarte é contável (auditoria 2026-09-17).** A resposta `200 {received:true}` é
igual em todo caminho — inclusive nos de descarte — para não virar oráculo de enumeração.
O efeito colateral é que o gateway marca "entregue" e **nunca reentrega**: sem rastro, a
mensagem some para sempre. Por isso todo descarte emite
`evolution.inbound_discarded` com um `reason` da lista fechada abaixo
(`DiscardReason`, `webhook.routes.ts`). Nem todo motivo é defeito — `grupo` é
descarte correto —, mas todos precisam ser contáveis, senão não há como distinguir
"não chegou nada" de "chegou e foi jogado fora".

| `reason` | Significado | É defeito? |
|---|---|---|
| `eco_do_crm` | `fromMe: true` cujo `key.id` já está gravado — eco de envio do CRM ou reentrega da mesma mensagem do celular (D-173) | não |
| `grupo` | `remoteJid` de grupo | não |
| `payload_sem_key` / `sem_remote_jid` | payload malformado | não (lixo) |
| `jid_sem_telefone` | `remoteJid` sem telefone extraível | investigar |
| `lid_sem_remote_jid_alt` | `@lid` sem o telefone real | **sim** — hoje 100% do tráfego chega como `@lid`; se este motivo aparecer, a entrada está cega |
| `tipo_nao_suportado` | submensagem que o parser não conhece | **sim** — lacuna nossa, dá para fechar |
| `sem_texto_nem_midia` | `message` vazio | não |
| `midia_recusada` | arquivo acima do teto | esperado, mas o paciente não é avisado |
| `erro_no_processamento` | exceção ao gravar | **sim** |
| `mensagem_alvo_desconhecida` | reação, edição ou apagamento de uma mensagem que não está no CRM (anterior à conversa) — CRMLAB-66 | não |

---

## 2c. Patients (Ficha do Paciente)

Tela `/patients/:id` (PAGES.md §3) e a entidade `patients` (D-059, SCHEMA.md §14). Shapes em
`shared/types/patient.types.ts`.

**Papéis:** `attendant`, `manager` e `admin` acessam a seção; `platform_operator` recebe `403
FORBIDDEN` em **todas** as rotas (`denyPlatformOperator()`, PAGES.md §11 — o console não tem
caminho para dado de paciente). `GET /patients/:id/export` e `POST /patients/:id/anonymize`
exigem `admin`.

**Visibilidade por papel (D-060), igual à de conversas:** o atendente enxerga apenas os
pacientes que têm **ao menos uma conversa visível para ele** — atribuída a ele ou na fila não
atribuída. Gestor e admin veem todos os do laboratório. Paciente fora da visibilidade responde
`404 NOT_FOUND`, nunca `403` (CLAUDE.md regra 8) — e o mesmo recorte se aplica **dentro** da
ficha: contadores e timeline só contam o que o solicitante já podia ver por outro caminho.
**Leitura pela encerrada (CRMLAB-108, D-273):** `GET /patients/:id` e `GET /patients/:id/timeline`
também abrem para a atendente o paciente com conversa **encerrada** de qualquer atendente (a
mesma que ela já lê no atendimento), e essas conversas entram nos contadores e na timeline.
`GET /patients` (lista/busca) e as escritas (`PATCH`, inativar, reativar) seguem o recorte de
antes: por esse caminho só, a lista não traz o paciente e editar responde `404`. O detalhe
traz `canEdit: boolean` — `false` exatamente nesse caso (a tela abre só leitura); gestor e admin,
sempre `true`.

**`POST /patients` existe desde o CRMLAB-121 (D-287, revisa D-061).** O paciente continua
nascendo do canal (`findOrCreateByPhone`, quando a conversa chega), mas também pode ser
cadastrado à mão antes da primeira mensagem. Quando esse contato escreve, o webhook o acha pelo
telefone **com ou sem o nono dígito** (mesma regra de D-176) e a conversa nasce ligada a ele, com
o nome do cadastro. `phone` **é** editável por `PATCH` desde D-106 (ver seção do endpoint) — o
índice único continua de pé, então dois pacientes nunca dividem o mesmo telefone; tentar salvar
um duplicado é recusado com `409 CONFLICT`, não fundido.

**Contato sem conversa nenhuma (D-287)** é visível e editável por **toda** atendente — na lista,
na busca e na ficha: não há conversa de ninguém para esconder. Ao ganhar a primeira conversa,
volta ao recorte normal de D-060.

**Não existe `DELETE /patients/:id`.** O caminho LGPD de apagamento é
`POST /patients/:id/anonymize` (D-063).

**Inativação (D-133, CRMLAB-11) não é o mesmo que LGPD.** `POST /patients/:id/inactivate` e
`.../reactivate` são ação de **qualquer papel de laboratório** (mesma alçada do `PATCH /:id`,
sem `requireRoles`) — bem diferente do bloco LGPD acima, que é `admin`. Inativar não apaga nem
esvazia nada: só marca o cadastro e some ele da listagem por padrão.

### GET /patients
Busca da ficha (a tela chega aqui pela busca do inbox ou por link direto).

**Consumidor real:** a busca da coluna 1 do Atendimento (PAGES.md §2) — com 2+ caracteres ela
consulta este endpoint com `limit=5` e mostra o bloco "Pacientes" abaixo da fila de conversas
(D-079). Cada resultado leva a `/patients/:id`.

**Query Params:**
```
?page=1&limit=20                      (limit máx. 100 — PaginationMeta de D-009)
?search=joão                          (máx. 120 caracteres)
?sortBy=name|lastInteractionAt|createdAt|updatedAt&order=asc|desc
?includeInactive=true                 (default false — esconde paciente inativo, D-133)
```

`search` casa **três** coisas, em OR: nome (por **pedaço**, D-296 — cada palavra em qualquer
parte do nome, qualquer ordem, sem acento/maiúscula, conectivos `de/da/do/das/dos/e/d'`
ignorados quando há outra palavra; quem começa pelo termo vem antes, depois
vale `sortBy`; índice trigram da migração 061, SCHEMA.md §14), telefone (o termo é reduzido a dígitos e só entra quando sobram **3
dígitos ou mais**, igual a `/conversations`) e documento (dígitos, casamento por prefixo).
`sortBy` default `lastInteractionAt`, `order` default `desc`; qualquer valor fora do enum →
`VALIDATION_ERROR`.

**Response (200):**
```json
{
  "patients": [
    {
      "id": "3f1c9b0e-2d54-4a7b-9c11-8e2a6d5f4b30",
      "phone": "(11) 98765-4321",
      "name": "João Santos",
      "email": "joao@email.com",
      "birthDate": "1984-03-12",
      "document": "12345678900",
      "notes": "Prefere coleta pela manhã.",
      "tags": ["convênio", "recorrente"],
      "customFields": { "convenio": "Unimed" },
      "anonymizedAt": null,
      "inactivatedAt": null,
      "inactivationReason": null,
      "lastInteractionAt": "2026-08-23T14:30:00.000Z",
      "createdAt": "2026-06-02T10:00:00.000Z",
      "updatedAt": "2026-08-20T09:15:00.000Z"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 137, "totalPages": 7 }
}
```

`lastInteractionAt` é derivado (`MAX(conversations.last_message_at)` das conversas **visíveis**),
nunca coluna materializada — BUSINESS_RULES §5. É `null` para paciente sem interação visível.

`includeInactive` ausente/`false` (default): a listagem **esconde** paciente com
`inactivatedAt` não-nulo (D-133). `?includeInactive=true` traz os dois — não existe um filtro
"só inativo" separado; o checkbox "Mostrar inativos" da tela pede tudo e o cliente já vê o
`Chip` de status por linha.

**Erros:** `VALIDATION_ERROR` (400), `FORBIDDEN` (403, `platform_operator`)

### POST /patients
Cadastro do contato à mão (CRMLAB-121, D-287). Qualquer papel de laboratório (mesma alçada do
`PATCH /:id`). Shape: `CreatePatientRequest`.

```json
{ "name": "Maria Souza", "phone": "(48) 99999-1234", "email": null, "document": "529.982.247-25" }
```

- `name` obrigatório (1–255, aparado). `phone` obrigatório, validado por
  `normalizeBrazilianPhone` (o mesmo da Nova conversa) e gravado em E.164 (`+5548999991234`).
  `email` e `document` (CPF com DV, sai só dígitos) opcionais. Campo desconhecido → `400`.
- **`201`** com o `PatientDetail` cru (`conversationCount: 0`, `canEdit: true`). Gera audit log
  `create_patient`.
- Telefone já cadastrado no laboratório — no mesmo formato **ou** na variante com/sem o nono
  dígito → **`409 CONFLICT`** `{ reason: "phone_already_in_use", patientId? }`. `patientId` só
  vem quando quem pediu enxerga o cadastro existente (senão o 409 abriria a ficha de outra
  atendente). Nunca cria um segundo cadastro.
- **Exceção (D-293, CRMLAB-124):** o cadastro existente está **sem nome** (o número chegou pelo
  WhatsApp ou pela Nova conversa sem nome), não está anonimizado e quem pede pode editá-lo →
  o cadastro é **completado** em vez do 409: grava o `name` e, só se estiverem vazios, `email` e
  `document`. Resposta **`201`** com o `PatientDetail` do cadastro existente (mesmo `id`), audit
  log `update_patient` (não `create_patient`). Nada que já estava preenchido é sobrescrito.
- Telefone de **outro** laboratório não conflita (o índice é `(tenant_id, phone)`).

### GET /patients/:id
Cadastro + contadores. **Não** embute timeline nem propostas (D-060): a timeline é paginada e
cresce sem limite, e as propostas já têm listagem própria com visibilidade e paginação
prontas. Embutir as três coisas faria a abertura da ficha carregar centenas de linhas para
mostrar as 10 primeiras, e os três blocos da tela têm ciclos de atualização diferentes.

A tela faz três chamadas, cada uma com sua chave de cache:

| Bloco da tela | Chamada |
|---|---|
| Cadastro + contadores | `GET /patients/:id` |
| Histórico de interações | `GET /patients/:id/timeline/days` + `GET /patients/:id/timeline/days/:day` (por dia, D-341) |
| Propostas do paciente | `GET /proposals?patientId=<id>` |

**Response (200):** o `PatientDetail` **cru** (regra de envelope).
```json
{
  "id": "3f1c9b0e-2d54-4a7b-9c11-8e2a6d5f4b30",
  "phone": "(11) 98765-4321",
  "name": "João Santos",
  "email": "joao@email.com",
  "birthDate": "1984-03-12",
  "document": "12345678900",
  "notes": "Prefere coleta pela manhã.",
  "tags": ["convênio", "recorrente"],
  "customFields": { "convenio": "Unimed" },
  "anonymizedAt": null,
  "inactivatedAt": null,
  "inactivationReason": null,
  "conversationCount": 4,
  "proposalCount": 2,
  "lastInteractionAt": "2026-08-23T14:30:00.000Z",
  "createdAt": "2026-06-02T10:00:00.000Z",
  "updatedAt": "2026-08-20T09:15:00.000Z"
}
```

`conversationCount` e `proposalCount` contam **o que o solicitante enxerga**: para o atendente,
suas conversas mais as não atribuídas, e as propostas que ele criou (D-042). Dois usuários
podem ver números diferentes na mesma ficha — é o comportamento correto, e a tela não deve
prometer "total do laboratório".

**Erros:** `NOT_FOUND` (404 — inexistente, de outro tenant **ou fora da visibilidade**),
`VALIDATION_ERROR` (400, `:id` não-uuid), `FORBIDDEN` (403, `platform_operator`)

### PATCH /patients/:id
Edita o cadastro. Qualquer papel de laboratório que enxergue o paciente pode editar (a ficha é
a tela de trabalho do atendente).

**Request:** (todos opcionais, ao menos um → senão `VALIDATION_ERROR`)
```json
{
  "phone": "(48) 99999-1234",
  "name": "João Santos",
  "email": "joao@email.com",
  "birthDate": "1984-03-12",
  "document": "123.456.789-00",
  "notes": "Prefere coleta pela manhã.",
  "tags": ["convênio", "recorrente"],
  "customFields": { "convenio": "Unimed" }
}
```

- **`null` apaga, campo ausente preserva** — a mesma semântica de `PATCH /themes/current`.
  Exceção: **`phone` nunca aceita `null`** (schema recusa com `VALIDATION_ERROR`) — apagar
  deixaria o paciente sem a chave de dedupe do webhook.
- `phone` **é editável desde D-106** (reverte D-061): 10 a 13 dígitos depois de descartar
  máscara (mesma validação de `POST /conversations`), normalizado para o formato que o webhook
  grava (`+5548999991234`) antes de gravar. Telefone já usado por **outro** paciente do tenant →
  `409 CONFLICT` com `details.reason: "phone_already_in_use"` — a escrita é recusada, nunca funde
  os dois cadastros.
- `name` 1..255 · `email` e-mail válido, máx. 255 · `notes` máx. 4000.
- `birthDate`: `YYYY-MM-DD`, data existente, **não futura** → senão `VALIDATION_ERROR`.
- `document`: aceita formatado ou só dígitos; é **normalizado para 11 dígitos** antes de gravar.
  Dígito verificador de CPF é validado → `VALIDATION_ERROR` com `details.fields.document`.
- `tags`: no máximo 20, cada uma de 1 a 50 caracteres (mesmo limite de `/conversations`).
- `customFields`: no máximo 30 chaves, chave de 1 a 50 e valor de 0 a 500 caracteres, tudo
  string (valor não-string → `VALIDATION_ERROR`).
- **As colunas denormalizadas de `conversations` NÃO são atualizadas por este PATCH** (D-059):
  elas são o histórico do que o canal informou; a ficha é o cadastro. Enquanto as duas
  existirem, `/conversations` continua respondendo o valor denormalizado — inclusive quando
  `phone` muda aqui.
- Gera audit log `update_patient` com `oldValues`/`newValues` apenas dos campos que mudaram.
- Paciente anonimizado → `409 CONFLICT` com `details.reason: "patient_anonymized"`.

**Response (200):** o `PatientDetail` atualizado, **cru** (mesmo shape do `GET`).

**Erros:** `VALIDATION_ERROR` (400), `NOT_FOUND` (404),
`CONFLICT` (409 — `patient_anonymized` ou `phone_already_in_use`), `FORBIDDEN` (403,
`platform_operator`)

### GET /patients/:id/timeline
Histórico de interações: mensagens, propostas e mudanças de estágio em **uma** linha do tempo.

**Query Params:**
```
?page=1&limit=50          (default 50, máx. 100)
?kind=message|conversation_started|proposal_created|proposal_stage_changed
?order=desc|asc           (default: desc — mais recente primeiro)
```

**Response (200):**
```json
{
  "entries": [
    {
      "id": "proposal_stage_changed:8c2e1f77-0b13-4a3d-9d54-1f0e6b7a2c19",
      "kind": "proposal_stage_changed",
      "at": "2026-08-23T15:00:00.000Z",
      "proposalId": "6d9a4c2b-71e5-4f18-8b0a-3c5d2e9f1a44",
      "from": "orcamento_enviado",
      "to": "follow_up",
      "changedByName": "Maria Souza"
    },
    {
      "id": "proposal_created:6d9a4c2b-71e5-4f18-8b0a-3c5d2e9f1a44",
      "kind": "proposal_created",
      "at": "2026-08-23T14:40:00.000Z",
      "proposalId": "6d9a4c2b-71e5-4f18-8b0a-3c5d2e9f1a44",
      "status": "orcamento_enviado",
      "discountPercent": 10,
      "totalPrice": 179.80,
      "createdByName": "Maria Souza"
    },
    {
      "id": "message:b1d4e7a9-5c62-4e30-9f81-2a7c8b3d6e05",
      "kind": "message",
      "at": "2026-08-23T14:25:00.000Z",
      "conversationId": "a7f3c2d1-4e58-49b6-8c02-7d1e5f9a3b64",
      "senderType": "patient",
      "senderName": "João Santos",
      "messageType": "text",
      "preview": "Olá, quanto custa um hemograma?"
    },
    {
      "id": "conversation_started:a7f3c2d1-4e58-49b6-8c02-7d1e5f9a3b64",
      "kind": "conversation_started",
      "at": "2026-08-20T10:00:00.000Z",
      "conversationId": "a7f3c2d1-4e58-49b6-8c02-7d1e5f9a3b64",
      "channel": "whatsapp"
    }
  ],
  "pagination": { "page": 1, "limit": 50, "total": 128, "totalPages": 3 }
}
```

- `entries[]` é a união discriminada `PatientTimelineEntry` — o frontend faz switch em `kind`.
- `id` é `"<kind>:<uuid da origem>"`: as quatro origens são tabelas diferentes, e um uuid
  sozinho colidiria entre `proposal_created` e `proposal_stage_changed` da mesma proposta.
  Serve de `key` de lista; não é identificador de recurso e não é aceito em nenhuma rota.
- Ordenação: `at DESC, id DESC` (o desempate por `id` mantém a página estável quando duas
  origens têm o mesmo instante). `order=asc` inverte os dois.
- `preview` é o `content` da mensagem **truncado em 160 caracteres** pelo backend, sem
  reticências adicionadas — a tela decide como indicar o corte. Anexo sem texto vira string
  vazia; `messageType` diz o que era.
  Mensagem apagada pelo remetente (CRMLAB-66, D-220) também vem com `preview` vazio.
- **Mesmo recorte de visibilidade da ficha:** entram só mensagens/aberturas de conversas
  visíveis ao solicitante e propostas visíveis por D-042. Sem isso a timeline seria um caminho
  lateral para o atendente ler a conversa de outro atendente.
- `total` conta as entradas do recorte, não as do laboratório.
- Continua valendo como lista corrida; a ficha do contato passou a usar a versão **por dia**
  abaixo (CRMLAB-203, D-341).

**Erros:** `NOT_FOUND` (404), `VALIDATION_ERROR` (400), `FORBIDDEN` (403, `platform_operator`)

### GET /patients/:id/timeline/days
Histórico **agrupado por dia** (CRMLAB-203, D-341): a lista de dias que têm interação, com a
contagem. É o que a ficha do contato mostra; o conteúdo de cada dia vem de
`GET /patients/:id/timeline/days/:day`.

**Query Params:**
```
?page=1&limit=30          (default 30, máx. 100 — conta DIAS, não entradas)
?kind=message|conversation_started|proposal_created|proposal_stage_changed
?order=desc|asc           (default: desc — dia mais recente primeiro)
```

**Response (200):**
```json
{
  "days": [
    { "day": "2026-12-02", "messageCount": 14, "entryCount": 17 },
    { "day": "2026-12-01", "messageCount": 6, "entryCount": 6 }
  ],
  "timezone": "America/Sao_Paulo",
  "pagination": { "page": 1, "limit": 30, "total": 9, "totalPages": 1 }
}
```

- `day` é a **data local do laboratório** (`businessHours.timezone`, devolvido em `timezone`),
  `YYYY-MM-DD`, e não a data UTC: mensagem das 23h de Brasília entra no dia dela, não no seguinte.
- `messageCount` = entradas `kind: "message"` do dia; `entryCount` = todas as entradas do dia
  (mensagens + aberturas de conversa + orçamentos + mudanças de estágio). As duas respeitam `kind`.
- Paginação por **dia**: um dia nunca fica cortado entre duas páginas. `total` = dias.
- **Mesmo recorte** de `GET /patients/:id/timeline` (D-060/D-273): o dia que só tem conversa do
  colega não aparece para o atendente, e as contagens são do recorte.

**Erros:** `NOT_FOUND` (404), `VALIDATION_ERROR` (400), `FORBIDDEN` (403, `platform_operator`)

### GET /patients/:id/timeline/days/:day
Tudo o que aconteceu num dia (CRMLAB-203, D-341), para a tela montar a conversa em balões.
`:day` = `YYYY-MM-DD`, data local do laboratório (a mesma de `/timeline/days`).

**Query Params:**
```
?kind=message|conversation_started|proposal_created|proposal_stage_changed
?order=asc|desc           (default: asc — como se lê uma conversa)
```

**Response (200):**
```json
{
  "day": "2026-12-02",
  "entries": [
    {
      "id": "conversation_started:a7f3c2d1-4e58-49b6-8c02-7d1e5f9a3b64",
      "kind": "conversation_started",
      "at": "2026-12-02T12:10:00.000Z",
      "conversationId": "a7f3c2d1-4e58-49b6-8c02-7d1e5f9a3b64",
      "channel": "whatsapp"
    },
    {
      "id": "message:b1d4e7a9-5c62-4e30-9f81-2a7c8b3d6e05",
      "kind": "message",
      "at": "2026-12-02T12:12:00.000Z",
      "message": { "id": "b1d4e7a9-5c62-4e30-9f81-2a7c8b3d6e05", "senderType": "patient", "content": "Bom dia, quanto custa o hemograma?" }
    },
    {
      "id": "proposal_created:6d9a4c2b-71e5-4f18-8b0a-3c5d2e9f1a44",
      "kind": "proposal_created",
      "at": "2026-12-02T12:20:00.000Z",
      "proposalId": "6d9a4c2b-71e5-4f18-8b0a-3c5d2e9f1a44",
      "status": "orcamento_enviado",
      "discountPercent": 10,
      "totalPrice": 179.80,
      "createdByName": "Maria Souza"
    }
  ],
  "truncated": false
}
```

- `entries[]` é a união `PatientTimelineDayEntry`. As espécies `conversation_started`,
  `proposal_created` e `proposal_stage_changed` têm o **mesmo shape** de `/timeline`. A de
  `message` troca `preview`/`senderType`/… pelo **`Message` completo** (o mesmo de
  `GET /conversations/:id/messages`: texto inteiro, `media`, `quoted`, `reactions`, `template`;
  apagada sai com `content` vazio — D-220/D-234). O exemplo acima abrevia o `Message`.
  Mensagem de sistema vem como `message` com `senderType: "system"`.
- Ordem `at ASC, id ASC` por padrão; `order=desc` inverte.
- Teto de **500 entradas** por dia: passou disso, vêm as 500 primeiras na ordem pedida e
  `truncated: true`.
- Mesmo recorte de visibilidade de `/timeline`. Dia sem nada no recorte → `entries: []` (200),
  não 404: "nada neste dia" não revela nada que `/timeline/days` já não diga.
- Somente leitura: nenhuma ação sobre a mensagem (responder, reagir, apagar) passa por aqui.

**Erros:** `NOT_FOUND` (404, paciente), `VALIDATION_ERROR` (400 — `day` fora de `YYYY-MM-DD` ou
data inexistente), `FORBIDDEN` (403, `platform_operator`)

### GET /patients/:id/export — LGPD (admin apenas)
Exportação dos dados do titular (SECURITY.md "LGPD"; PAGES.md §3 "seção LGPD — checada também
no servidor").

**Papel:** `admin`. Gestor e atendente recebem `403 FORBIDDEN` com
`details.requiredRoles: ["admin"]`. Motivo (D-062): atender pedido de titular é ato de
controlador de dados, e o export junta num arquivo só tudo que o laboratório tem sobre a
pessoa — inclusive conversas que o solicitante não veria pela UI. Por isso o export **não**
aplica o recorte por papel da ficha: ele é o dado completo do titular no tenant, e a defesa é a
restrição de papel + auditoria, não um filtro parcial que produziria uma exportação incompleta
(e portanto errada, do ponto de vista da LGPD).

**Formato:** JSON (`Content-Type: application/json; charset=utf-8`) com
`Content-Disposition: attachment; filename="paciente-<id>-<YYYYMMDD>.json"`. JSON e não CSV
porque o dado é aninhado (conversas → mensagens, propostas → itens); um CSV exigiria achatar e
perderia estrutura. Sem paginação: é um dump.

**Response (200):** `PatientExport`.
```json
{
  "generatedAt": "2026-08-24T12:00:00.000Z",
  "patient": { "id": "3f1c9b0e-...", "phone": "(11) 98765-4321", "name": "João Santos", "...": "..." },
  "conversations": [
    {
      "id": "a7f3c2d1-4e58-49b6-8c02-7d1e5f9a3b64",
      "channel": "whatsapp",
      "status": "active",
      "createdAt": "2026-08-20T10:00:00.000Z",
      "messages": [
        {
          "id": "b1d4e7a9-5c62-4e30-9f81-2a7c8b3d6e05",
          "senderType": "patient",
          "senderName": "João Santos",
          "content": "Olá, quanto custa um hemograma?",
          "messageType": "text",
          "createdAt": "2026-08-23T14:25:00.000Z"
        }
      ]
    }
  ],
  "proposals": [
    {
      "id": "6d9a4c2b-71e5-4f18-8b0a-3c5d2e9f1a44",
      "status": "orcamento_enviado",
      "discountPercent": 10,
      "totalPrice": 179.80,
      "items": [ { "examName": "Hemograma", "quantity": 1, "unitPrice": 89.90 } ],
      "createdAt": "2026-08-23T14:40:00.000Z"
    }
  ]
}
```

**Entra:** o cadastro inteiro — inclusive `notes`, `tags` e `customFields`. São anotações
internas (BUSINESS_RULES §7), mas são dado pessoal do titular, e a LGPD não isenta anotação por
ela ser interna. Mensagens de sistema (`senderType: "system"`) também entram: fazem parte do
histórico da conversa dele.

`discountPercent` e `totalPrice` entram porque são o orçamento que o titular recebeu.

**Não entra** — é dado do laboratório, não do titular: `approvalStatus`, alçada do atendente,
quem aprovou ou rejeitou e o motivo, chat interno da equipe, audit log.

Gera audit log `export_patient_data` (`entityType: "patient"`, `entityId: :id`) — SECURITY.md
exige registro da exportação.

**Erros:** `FORBIDDEN` (403, `details.requiredRoles: ["admin"]`), `NOT_FOUND` (404),
`VALIDATION_ERROR` (400, `:id` não-uuid)

### POST /patients/:id/anonymize — LGPD (admin apenas)
Apagamento a pedido do titular (D-063). **Não** deleta linha: anonimiza.

**Request:**
```json
{ "reason": "Pedido de exclusão do titular via e-mail em 2026-08-24" }
```
`reason` obrigatório, 1..500 caracteres → senão `VALIDATION_ERROR`. Vai para o audit log.

**Efeito, em uma única transação:**

1. `patients`: `name`, `email`, `birth_date`, `document`, `notes` → `NULL`; `tags` → `[]`;
   `custom_fields` → `{}`; `phone` → `'anon-' || substring(id::text, 1, 8)`;
   `anonymized_at` → `NOW()`.
2. `conversations` com `patient_id = :id`: `patient_name` e `patient_email` → `NULL`,
   `patient_phone` → o mesmo placeholder. São **cópias** denormalizadas da identidade do
   paciente (SCHEMA.md §3); deixá-las intactas tornaria a anonimização decorativa — o nome
   continuaria na lista do inbox.
3. `proposals`, `proposal_items`, `messages`, `internal_messages` e `audit_logs` ficam
   **intactos**. A proposta histórica continua válida e somando no funil: `patientName` já é
   anulável em `Proposal`, então ela passa a aparecer sem nome. Reescrever valor de proposta ou
   apagar audit log para "sumir" com o paciente quebraria a integridade contábil e a regra de
   log append-only.
4. Audit log `anonymize_patient` com `newValues: { reason }` — **nunca** com os valores antigos
   (gravar o nome apagado no log seria desfazer a anonimização em outra tabela).

**Limitação conhecida, documentada:** o **conteúdo** das mensagens não é reescrito. O texto é
registro da conversa e pode conter o nome; expurgo de mensagem é a política de retenção
mencionada em SECURITY.md "LGPD" ("config futura"), não este endpoint.

**Response (200):**
```json
{
  "patient": {
    "id": "3f1c9b0e-2d54-4a7b-9c11-8e2a6d5f4b30",
    "phone": "anon-3f1c9b0e",
    "name": null,
    "email": null,
    "birthDate": null,
    "document": null,
    "notes": null,
    "tags": [],
    "customFields": {},
    "anonymizedAt": "2026-08-24T12:05:00.000Z",
    "createdAt": "2026-06-02T10:00:00.000Z",
    "updatedAt": "2026-08-24T12:05:00.000Z"
  },
  "conversationsAffected": 4
}
```

**Idempotente:** paciente já anonimizado devolve `200` com o mesmo estado e
`conversationsAffected: 0` — não `409`. Repetir o pedido do titular não é conflito, e um erro
aqui empurraria o operador a procurar outro caminho.

Depois de anonimizado, `PATCH /patients/:id` responde `409 CONFLICT`
(`details.reason: "patient_anonymized"`); `GET` e `export` continuam funcionando e mostram o
cadastro vazio — é a prova de que o apagamento aconteceu.

**Erros:** `VALIDATION_ERROR` (400), `FORBIDDEN` (403, `details.requiredRoles: ["admin"]`),
`NOT_FOUND` (404)

### POST /patients/:id/inactivate
Inativação (D-133, CRMLAB-11). **Qualquer papel de laboratório** que enxergue o paciente —
mesma alçada do `PATCH /:id`, sem `requireRoles`. Não é ação LGPD e não apaga nada.

**Request:**
```json
{ "reason": "Paciente mudou de laboratório de referência" }
```
`reason` obrigatório, 1..500 caracteres → senão `VALIDATION_ERROR`. Vai para o audit log
`inactivate_patient` (`newValues: { reason }`) — a linha em si **não** guarda o motivo de uma
inativação anterior; só o estado atual.

**Efeito:** `patients.inactivated_at = NOW()`, `inactivation_reason = reason`. Nenhuma outra
tabela é tocada — conversas, propostas e mensagens continuam exatamente como estavam, só
passam a se referir a um paciente marcado como inativo.

**Idempotente:** paciente já inativo devolve `200` com o mesmo estado (a segunda chamada não
sobrescreve `inactivation_reason` nem grava um segundo audit log) — mesmo princípio de
`anonymize`.

**Response (200):** o `PatientDetail` atualizado, cru (mesmo shape do `GET`).

**Erros:** `VALIDATION_ERROR` (400), `NOT_FOUND` (404),
`CONFLICT` (409 — `patient_anonymized`: paciente anonimizado não pode ser inativado, mesmo
princípio do `PATCH`), `FORBIDDEN` (403, `platform_operator`)

### POST /patients/:id/reactivate
Reativação (D-133, CRMLAB-11). Mesma alçada de `.../inactivate` — qualquer papel de
laboratório, **exige justificativa** também.

**Request:**
```json
{ "reason": "Paciente retornou ao laboratório" }
```
`reason` obrigatório, 1..500 caracteres. Vai **só** para o audit log `reactivate_patient`
(`newValues: { reason }`) — reativar zera `inactivated_at` e `inactivation_reason` na linha, a
justificativa não fica gravada no cadastro.

**Idempotente:** paciente já ativo devolve `200` sem gravar audit log.

**Response (200):** o `PatientDetail` atualizado (`inactivatedAt`/`inactivationReason` voltam a
`null`), cru.

**Erros:** `VALIDATION_ERROR` (400), `NOT_FOUND` (404),
`CONFLICT` (409 — `patient_anonymized`), `FORBIDDEN` (403, `platform_operator`)

---

## 2d. Media (Onda 8 §4)

### Hardening de mídia (CRMLAB-31)

Quem grava mídia (`POST /conversations/:id/attachments`, os dois webhooks de canal) NUNCA aceita
o MIME informado de olhos fechados — `MediaService.resolveStoredMimeType` roda nos dois sentidos
(entrada do paciente e saída do atendente):

1. **Allow-list** (`shared/types/media.types.ts`, `ALLOWED_MEDIA_MIME_TYPES` — fonte única):
   `image/jpeg`, `image/png`, `image/webp`, `image/gif`, `image/heic`, `audio/ogg`, `audio/mpeg`,
   `audio/mp4`, `audio/aac`, `audio/amr`, `audio/webm` (recado gravado no Chrome, D-182),
   `video/mp4`, `application/pdf`, `application/msword`,
   `application/vnd.ms-excel`,
   `application/vnd.openxmlformats-officedocument.wordprocessingml.document`,
   `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`,
   `application/vnd.openxmlformats-officedocument.presentationml.presentation`, `text/plain`,
   `text/csv`.
   A comparação é sobre o MIME **normalizado** (`normalizeMediaMimeType`): minúsculo, **sem
   parâmetros** (`audio/ogg; codecs=opus` — o mimetype padrão do recado de voz do WhatsApp — é
   `audio/ogg`) e com sinônimos resolvidos (`audio/x-m4a` → `audio/mp4`, `image/apng` →
   `image/png`, `image/jpg` → `image/jpeg`). Sem isso todo áudio recebido era rebaixado (D-169).
   - **Entrada** (webhooks): MIME fora da lista (ex. `text/html`, `image/svg+xml` — o vetor de
     XSS que motivou o card) é gravado como `application/octet-stream`.
   - **Saída** (`POST /conversations/:id/attachments`): MIME fora da lista é
     `400 VALIDATION_ERROR` em `fields.mimeType` — o atendente precisa saber que a foto HEIC ou o
     `.xls` não foi, em vez de o paciente receber um "documento" genérico (D-169).
2. **Sniff de magic bytes** (pacote `file-type`), só para `image/*`, `audio/*` e
   `application/pdf`: quando o `file-type` reconhece POSITIVAMENTE um formato de **outra
   categoria** (imagem × áudio × PDF × outro) que o declarado, o gravado vira
   `application/octet-stream`. A comparação é por categoria, não por string: `file-type` rotula
   Opus-em-Ogg como `audio/ogg; codecs=opus` e M4A como `audio/x-m4a` — mesma coisa, string
   diferente. Formato sem assinatura binária reconhecível (`audio/amr`, por exemplo) não é
   tratado como divergência provada; o MIME declarado (já filtrado pela allow-list) é mantido.
   **Mesmo contêiner não é divergência (D-182):** o `file-type` rotula todo WebM como
   `video/webm` e o MP4 do `MediaRecorder` como `video/mp4`; declarado `audio/webm` com detectado
   `video/webm`, ou `audio/mp4`/`audio/aac` com detectado `video/mp4`, mantém o declarado.
3. O MIME **efetivamente gravado** (não o declarado no request) é o que vira `messageType` da
   mensagem e o `Content-Type`/`Content-Disposition` de `GET /media/:id` — um anexo rebaixado
   nunca aparece como imagem/PDF na conversa.
4. **A allow-list vale também na leitura**: `GET /media/:id` confere o MIME gravado contra a
   lista e serve `application/octet-stream` + `attachment` para o que estiver fora — cobre linhas
   de `message_media` gravadas antes do CRMLAB-31 (D-169).
5. **Imagem vira JPEG ao gravar (CRMLAB-128, D-290/D-291)** — webhook de entrada, anexo da
   atendente (`POST /conversations/:id/attachments`, e o JPEG é o que vai ao WhatsApp), anexo do
   chat interno e da visita médica. Depois do sniff, `image/*` é reencodado em JPEG (mozjpeg
   q82, orientação do EXIF aplicada, **sem metadados** — EXIF/GPS saem, transparência vira fundo
   branco). `mimeType`, `fileName` (extensão `.jpg`) e tamanho gravados e devolvidos (`media`,
   `attachment`, `VisitAttachment`) são os do JPEG. Ficam no formato original: figurinha
   (`sticker`), GIF/WebP/PNG animado, JPEG sem orientação girada nem GPS (byte a byte), HEIC (o
   sharp pré-compilado não decodifica HEVC) e qualquer imagem que falhe na conversão (corrompida,
   acima de 60 MP, mais de 10 s de CPU) — essa grava o original com log
   `media.image_convert_failed`, e o webhook segue respondendo 200. Mídia gravada antes do
   CRMLAB-128 não é convertida.

### GET /media/:id
Baixa o arquivo de mídia de uma mensagem (foto, PDF ou áudio).

**NUNCA servido como arquivo estático público** (`express.static`): é exame e
áudio de paciente. Rota autenticada, filtrada por tenant (RLS) — mídia de
outro tenant é `NOT_FOUND` (CLAUDE.md regra 8), nunca `FORBIDDEN`.

**Response (200):** o corpo bruto do arquivo, com `Content-Type` do `mimeType` gravado (já
passado pelo hardening acima), `X-Content-Type-Options: nosniff`, e `Content-Disposition`:
- `inline; filename="..."` para `image/*` e `audio/*`;
- `attachment; filename="..."` para tudo o mais (PDF, doc, `application/octet-stream`) — o
  navegador baixa, nunca tenta renderizar no mesmo origin da SPA.

O `filename` sai sempre com a extensão do `mimeType` servido (`fileNameWithExtension`,
CRMLAB-131, D-303): `imagem` gravada sem extensão vira `imagem.jpg`, e `.jfif` vira `.jpg`. O
nome gravado no banco não muda.

**Erros:** `NOT_FOUND` (404 — inexistente ou de outro tenant), `VALIDATION_ERROR`
(400, `:id` não-uuid), `FORBIDDEN` (403, `platform_operator`)

---

## 3. Proposals (Orçamentos)

### GET /proposals
Listar propostas com filtros.

**Query Params:**
```
?status=novo_contato,orcamento_enviado    // lista separada por vírgula
?page=1&limit=20                          // default page=1, limit=20, máximo 100
?sortBy=createdAt&order=desc              // sortBy: createdAt|updatedAt|totalPrice|status
?conversationId=uuid
?patientId=uuid                           // propostas do paciente (D-060)
?createdBy=uuid
?startDate=2026-08-01&endDate=2026-08-31  // filtra por createdAt
?search=maria                             // nome do paciente, máx. 100 caracteres
?reminder=due                             // due|open — lembrete de contato (CRMLAB-102, D-272)
?withoutConversation=true                 // só sem conversa vinculada (CRMLAB-129, D-298)
```

**`?withoutConversation=true` (CRMLAB-129, D-298):** só propostas com `conversationId: null` —
na prática, os cartões de origem `bitlab` ainda não enviados. Junto com `status=novo_contato` é a
lista do "Vincular orçamento" do Atendimento (PAGES.md §2). Aceita `true`/`false`; `false` ou
ausente = sem filtro; outro valor → `VALIDATION_ERROR`. O recorte por papel de D-042/D-195 continua
por cima (atendente: a fila comum e as dela). O vínculo em si é o `POST /proposals/:id/send`.

**`?reminder=` (CRMLAB-102, D-272):** `due` = só as propostas com lembrete **aberto e vencido**
(`dueDate` ≤ hoje no dia de Brasília — `isReminderDue`; é o filtro "Com lembrete" da tela);
`open` = com qualquer lembrete aberto. Outro valor → `VALIDATION_ERROR`.

**`?search=`** casa trecho do nome do paciente (`conversations.patient_name`, `ILIKE %termo%`,
case-insensitive) — é a busca do Pipeline (PAGES.md §5). Diferente de `/conversations`, aqui
**não** há busca por telefone nem full-text: o campo do Kanban filtra cartão por nome. O termo
é aparado; vazio equivale a não enviar. O recorte por papel de D-042 continua por cima —
atendente que busca por nome segue vendo só as propostas que criou. **Termo só de dígitos**
(CRMLAB-129, D-298) casa também o nº do orçamento do Bitlab (`lisBudgetNumber`, igualdade exata
depois de tirar os zeros à esquerda — `"006020"` acha `"6020"`).

`pagination` é o mesmo `PaginationMeta` de toda listagem (D-009):
`{ page, limit, total, totalPages }`. `limit` é grampeado em 100 e **`page` em 10.000**
(`MAX_PAGE`) — igual em `/patients`: sem teto, `?page=9007199254740991` custaria um `COUNT(*)`
inteiro e um scan com OFFSET absurdo. Valor acima é grampeado, não recusado.

**`?patientId=` (D-060)** é como a ficha do paciente (§2c) lista as propostas dele — não há
`GET /patients/:id/proposals`. O filtro resolve por `conversations.patient_id` (a proposta não
tem coluna de paciente; ela nasce de uma conversa), e herda de graça o que já existe aqui:
visibilidade por papel de D-042 (atendente só vê as que criou), paginação, ordenação e o mesmo
shape de item. Um endpoint próprio duplicaria as quatro coisas e faria o `PatientService` ler a
tabela `proposals`, que é de outro domínio (SERVICES.md "Convenções Transversais").
Paciente inexistente ou fora da visibilidade devolve **lista vazia**, não `404` — o filtro não
é oráculo de existência, exatamente como `?createdBy=` de outro usuário (D-042).

**Response (200):**
```json
{
  "proposals": [
    {
      "id": "uuid",
      "proposalNumber": 123,
      "conversationId": "uuid",
      "patientName": "João Santos",
      "status": "orcamento_enviado",
      "discountPercent": 10,
      "totalPrice": 179.80,
      "insuranceId": "8f2a1c4b-6d39-4f70-9a12-5c8e3b7d1f06",
      "createdBy": "uuid",
      "approvalStatus": "none",
      "createdAt": "2024-08-23T14:40:00Z",
      "lisBudgetNumber": "1234",
      "lisReconciledAt": null,
      "origin": "crm",
      "lisRequisitionNumber": null,
      "lisIssuedOn": "2026-09-20",
      "lisAttendantName": "MARIA SOUZA",
      "stageEnteredAt": "2024-08-23T14:45:00Z"
    }
  ],
  "pagination": {
    "page": 1,
    "total": 45
  }
}
```

`insuranceId` (Onda 7) é `null` numa proposta particular — mesmo campo de `GET /proposals/:id`
abaixo.

**Origem `bitlab` (CRMLAB-57, D-195/D-196).** `origin` é `"crm"` (montada pela tela, a partir de
uma conversa) ou `"bitlab"` (nasceu sozinha do orçamento do LIS, em `novo_contato`). Na origem
`bitlab`:
- `conversationId` é `null` enquanto não houver conversa vinculada (CRMLAB-58), e `createdBy`
  é `null` quando o atendente do Bitlab não está ligado a um login (`createdByName: ""`).
- `patientName` vem do `NM_PACIENTE` do orçamento; `totalPrice` é o total do orçamento no Bitlab
  (não há itens, `discountPercent: 0`, `approvalStatus: "none"`).
- `lisIssuedOn` (data de emissão, `YYYY-MM-DD`) e `lisAttendantName` (`USUÁRIO` cru) vêm do
  orçamento vinculado — preenchidos em **qualquer** proposta com orçamento vinculado que já
  exista em `lis_budgets`, não só na `bitlab`. `lisRequisitionNumber` (antes só no detalhe) é o
  selo "Pré-cadastro feito" (D-197).
- **Visibilidade:** proposta `bitlab` com `createdBy: null` aparece para **qualquer** papel do
  tenant (fila comum). Com responsável, vale D-042.
- `?search=` casa também o nome do paciente do orçamento do LIS.

**`reminder` (CRMLAB-102, D-272)** — opcional no tipo, sempre presente na resposta: o lembrete de
contato **aberto** da proposta, ou `null`. Shape `ProposalReminder`
(`shared/types/proposal-reminder.types.ts`):
```json
"reminder": {
  "id": "uuid",
  "origin": "manual",            // "auto" (regra das Regras) | "manual"
  "dueDate": "2026-10-25",       // dia (Brasília), YYYY-MM-DD
  "note": "ligar dia 25",        // ou null
  "createdBy": "uuid",           // null no automático
  "createdByName": "Ana",        // null no automático
  "createdAt": "2026-10-19T13:00:00.000Z"
}
```
Vencido = `isReminderDue(reminder, agora)` — o selo "Lembrete" do cartão.

**`stageEnteredAt` (CRMLAB-59, D-207)** — opcional no tipo, sempre presente na resposta: quando a
proposta entrou no estágio atual (a última linha de `history` com esse estágio), ISO 8601 UTC;
`null` se não houver linha. É o relógio do motor de tempo (D-205) e do selo "Parado há N h".

**`lastOutboundMessage` (CRMLAB-217, D-348)** — opcional no tipo, sempre presente na resposta (lista e
detalhe): a última mensagem enviada por pessoa do laboratório na conversa vinculada, depois da
criação da proposta, ou `null` (nenhuma, ou proposta sem conversa):
```json
"lastOutboundMessage": { "sentAt": "2026-12-12T17:32:00.000Z", "sentByName": "Ana" }
```
`sentByName: null` = enviada pelo celular do laboratório. Automática, de sistema, com falha e apagada
não contam.

`proposalNumber` é sequencial **POR TENANT** (não global), gerado no servidor em `POST
/proposals` — o cliente nunca envia. Serve para rastreamento citável por telefone/WhatsApp
(o UUID de `id` não é citável); a UI formata como `#000123` (`formatProposalNumber` em
`@crm-lab/shared`).

### GET /proposals/:id
Detalhes completos de uma proposta.

**`reminders` (CRMLAB-102, D-272)** — opcional no tipo, sempre presente: todos os lembretes da
proposta, do mais antigo para o mais novo (`ProposalReminderEntry` = `ProposalReminder` +
`resolvedAt`, `resolvedBy`, `resolvedByName`, `outcome` — `won | lost | rescheduled |
auto_closed` ou `null` no aberto — e `outcomeNote`). `auto_closed` = a proposta fechou por outro
caminho (motor, LIS, mudança de estágio fora do lembrete).

**Response (200):**
```json
{
  "id": "uuid",
  "proposalNumber": 123,
  "conversationId": "uuid",
  "patientName": "João Santos",
  "patientPhone": "(11) 98765-4321",
  "status": "orcamento_enviado",
  "discountPercent": 10,
  "totalPrice": 179.80,
  "insuranceId": "8f2a1c4b-6d39-4f70-9a12-5c8e3b7d1f06",
  "requestingDoctor": "Dra. Ana Souza",
  "lisBudgetNumber": "1234",
  "lisReconciledAt": "2026-09-25T14:02:11.000Z",
  "lisRequisitionNumber": "001-0009876",
  "lisPaidValue": 100.00,
  "lisPaidOn": "2026-09-28",
  "lisBudgetValues": {
    "grossValue": 200.00,
    "discountValue": 20.00,
    "discountPercent": 10,
    "surchargeValue": 5.00,
    "netValue": 185.00
  },
  "items": [
    {
      "id": "uuid",
      "examName": "Hemograma",
      "quantity": 1,
      "unitPrice": 72.50,
      "priceSource": "insurance"
    },
    {
      "id": "uuid",
      "examName": "Vitamina D 25-OH",
      "quantity": 1,
      "unitPrice": 120.00,
      "priceSource": "private"
    }
  ],
  "createdBy": "uuid",
  "createdByName": "Maria (Atendente)",
  "approvalStatus": "none",
  "approvedBy": null,
  "reasonLost": null,
  "history": [
    {
      "status": "novo_contato",
      "changedAt": "2024-08-23T14:40:00Z",
      "changedBy": "uuid"
    },
    {
      "status": "orcamento_enviado",
      "changedAt": "2024-08-23T14:45:00Z",
      "changedBy": "uuid",
      "automation": null
    },
    {
      "status": "follow_up",
      "changedAt": "2024-08-26T14:50:00Z",
      "changedBy": null,
      "automation": { "rule": "sentToFollowUp", "days": 3, "dayCounting": "calendar" }
    }
  ],
  "createdAt": "2024-08-23T14:40:00Z"
}
```

`history[].automation` (CRMLAB-59, D-208) — opcional no tipo, sempre presente na resposta: `null`
quando a linha não veio do motor de tempo; preenchido (`StageAutomation`: `rule` ∈
`sentToFollowUp | negotiationToFollowUp | followUpToLost`, o prazo `days` e a `dayCounting`
vigentes na hora) quando a regra moveu o cartão. Nesses casos `changedBy` é `null`.

`insuranceId` (Onda 7) é `null` numa proposta particular. `items[].priceSource` é o snapshot de
onde `unitPrice` veio no momento da criação: `"insurance"` quando havia preço cadastrado em
`exam_prices` para o convênio da proposta, `"private"` quando caiu no fallback (segundo item do
exemplo — a proposta tem convênio, mas o exame não tinha preço cadastrado para ele). A UI marca
o item com badge "particular" quando `priceSource === "private"` numa proposta **com** convênio.

`requestingDoctor` (CRMLAB-9, D-131) é texto livre com o nome do médico solicitante (indicação
clínica) — **opcional**, `null` quando não informado (inclusive em toda proposta criada antes
desta mudança, sem migração de dados). Sem cadastro/autocomplete de médicos: é só um campo de
texto na proposta. **Editável via `PATCH /proposals/:id/items`** (CRMLAB-12, D-134) enquanto a
proposta estiver em `novo_contato`/`orcamento_enviado` — `insuranceId` continua imutável (D-082,
sem `PATCH` que o altere).

**`doctorId` / `doctorName` (CRMLAB-188, D-328):** o `ProposalDetail` traz o médico do cadastro
vinculado (`doctorId`, e `doctorName` por JOIN), `null` sem vínculo. É a base da curva ABC (§13).
Opcionais no tipo, sempre presentes na resposta. `requestingDoctor` continua sendo o texto exibido.

**Campos do LIS (CRMLAB-52, D-118/D-119):** `lisBudgetNumber` e `lisReconciledAt` saem na
listagem e no detalhe (o selo "Conciliado" aparece nos dois). `lisRequisitionNumber`,
`lisPaidValue` e `lisPaidOn` (`YYYY-MM-DD`, D-110) saem só no detalhe. Todos são `null` até
existir vínculo. Só o `lisBudgetNumber` é escrito pela API (`PATCH .../lis-reference`), os
demais vêm da conciliação. `lisReconciledAt` preenchido significa "o LIS confirmou a requisição
e foi isso que fechou a proposta".

**`lisBudgetValues` (CRMLAB-114, D-278) — só no detalhe:** bruto (`grossValue` =
`lis_budgets.total_value`), desconto em R$ (`discountValue`), percentual (`discountPercent`, só
informativo, `null` quando não veio), acréscimo (`surchargeValue`) e valor a pagar (`netValue` =
`lis_budgets.net_value` = bruto − desconto + acréscimo), todos do **convênio principal**. `null`
sem vínculo ou com o orçamento ainda não importado. Orçamento sem os campos de desconto
(planilha, API antiga): desconto e acréscimo `0`, percentual `null`, `netValue = grossValue`.
Opcional no tipo, sempre presente na resposta.

**Sobre "aparecer no PDF/exportação" (escopo do card CRMLAB-9):** nesta onda **não existe**
nenhuma geração de PDF/exportação da proposta em si (os únicos PDFs do sistema hoje são
Relatório Executivo, Comissão e Busca Ativa, todos gerados no cliente com `jspdf` a partir de
dados agregados — nenhum deles imprime uma proposta individual, ver PAGES.md §8/§16/§19). O
requisito fica satisfeito por construção: quando um export/PDF de proposta for criado em onda
futura, ele lê `ProposalDetail.requestingDoctor` como qualquer outro campo do detalhe — não há
nada a "esquecer". Registrado aqui para não ser confundido com pendência aberta.

### POST /proposals
Criar nova proposta.

**Request:**
```json
{
  "conversationId": "uuid",
  "insuranceId": "8f2a1c4b-6d39-4f70-9a12-5c8e3b7d1f06",
  "items": [
    { "examId": "uuid", "quantity": 1 },
    { "examId": "uuid", "quantity": 1 }
  ],
  "discountPercent": 10,
  "requestingDoctor": "Dra. Ana Souza"
}
```

`requestingDoctor` (CRMLAB-9) é opcional: `null`/ausente/string vazia = nenhum médico
informado. Texto livre, máximo 255 caracteres, aparado (`trim`) pelo backend — string vazia
após o `trim` vira `NULL`, não é gravada como `""`. Sem validação de existência (não há
cadastro de médicos).

`doctorId` (CRMLAB-188, D-328) é opcional: uuid de um médico **ativo** do mesmo laboratório
(`GET /doctors?search=&active=true`). Inexistente, inativo ou de outro tenant →
`VALIDATION_ERROR` com `details.fields.doctorId` (sem dizer qual dos três). Com `doctorId` e
`requestingDoctor` vazio/ausente, o backend grava o nome do médico em `requestingDoctor`.

`insuranceId` (Onda 7) é opcional: `null`/ausente = particular (D-082). Quando presente, o
preço de cada item é resolvido por convênio (`ExamCatalogService.resolveActiveByIds(...,
insuranceId)`, SERVICES.md §5) com fallback automático para `pricePrivate` quando o exame não
tem preço cadastrado para aquele convênio — o fallback **nunca bloqueia** a criação da proposta
(decisão 4 do spec da Onda 7).

**Validações:**
- `discountPercent` não pode exceder alçada do usuário
- Se exceder: vai para `approvalStatus: "pending"`
- Exames devem existir no catálogo
- Quantidade > 0
- `insuranceId`, se enviado, deve existir e estar ativo no tenant — convênio inexistente/de
  outro tenant/inativo → `VALIDATION_ERROR`

**Response (201):**
```json
{
  "id": "uuid",
  "proposalNumber": 124,
  "conversationId": "uuid",
  "status": "novo_contato",
  "discountPercent": 10,
  "totalPrice": 173.25,
  "insuranceId": "8f2a1c4b-6d39-4f70-9a12-5c8e3b7d1f06",
  "requestingDoctor": "Dra. Ana Souza",
  "items": [
    {
      "id": "uuid",
      "examName": "Hemograma",
      "quantity": 1,
      "unitPrice": 72.50,
      "priceSource": "insurance"
    },
    {
      "id": "uuid",
      "examName": "Vitamina D 25-OH",
      "quantity": 1,
      "unitPrice": 120.00,
      "priceSource": "private"
    }
  ],
  "approvalStatus": "pending"
}
```

**`PATCH /proposals/:id` não permite trocar `insuranceId` após a criação** — não há campo
`insuranceId` em nenhum `PATCH` de proposta (nem no schema Zod que os valida), inclusive no
`PATCH /proposals/:id/items` (CRMLAB-12, D-134) que passou a permitir editar itens/desconto/médico
solicitante. Trocar de convênio re-precificaria itens com snapshot já gravado (D-004) —
comportamento novo que exigiria decisão própria, registrado aqui como **limitação declarada**
da Onda 7 (spec §3.3).

**Desconto acima da alçada NÃO é erro nesta rota** (D-045): a proposta é criada com
`approvalStatus: "pending"`, que já diz que ela está aguardando aprovação do gestor — é o fluxo
de BUSINESS_RULES §2 e WORKFLOWS §3 (texto de interface fica por conta do frontend, C7 da
Onda 7). O código `DISCOUNT_EXCEEDS_LIMIT` (403) aparece em
`PATCH /proposals/:id/discount` quando alguém tenta elevar, acima da própria alçada,
o desconto de uma proposta que **não criou**:

```json
{
  "error": {
    "code": "DISCOUNT_EXCEEDS_LIMIT",
    "message": "Desconto solicitado excede sua alçada",
    "statusCode": 403,
    "details": {
      "requestedDiscount": 40,
      "userLimit": 30,
      "approvalRequired": true
    }
  }
}
```

**Outros erros:** `EXAM_NOT_FOUND_OR_INACTIVE` (400, `details.examIds[]` — exame
inexistente, inativo ou de outro tenant), `NOT_FOUND` (404, conversa inexistente, **de
outro tenant ou fora da visibilidade de quem cria** — atendente só cria na conversa dela, na
fila livre ou onde participa; gestor/admin, em qualquer uma — CRMLAB-166), `VALIDATION_ERROR` (400 — o DTO é estrito: `totalPrice`, `unitPrice` ou
qualquer campo de preço vindo do cliente é recusado, nunca ignorado),
`MANUAL_PROPOSAL_DISABLED` (409 — o laboratório desligou "Criar proposta manualmente no CRM"
em Regras, `origin.manualInCrm: false`, §6c/D-193; recusado antes de qualquer outra validação).

**Visibilidade (D-042):** atendente lista e abre apenas as propostas que criou;
gestor/admin veem todas do tenant. Fora da visibilidade: `404`, nunca `403`.

### PATCH /proposals/:id/status
Atualizar status da proposta.

**Request:**
```json
{
  "status": "follow_up"
}
```

**Valores válidos:** `novo_contato`, `orcamento_enviado`, `follow_up`, `negociacao`, `ganho`, `perdido`

**Travas (CRMLAB-56, D-192):** a transição é decidida por `checkTransition(rules.manualMoves,
from, to, actor)` com as regras do laboratório (§6c). Com os padrões, é a matriz
`ALLOWED_TRANSITIONS` com `ganho`/`perdido` terminais, como antes. Recusas, nesta ordem:
- proposta fechada e reabrir desligado → `PROPOSAL_ALREADY_CLOSED` (409, `{ status }`); ganho
  conciliado pelo LIS nunca reabre → o mesmo código com `details.reason: "lis_reconciled"`;
- reabrir ligado mas não para o perfil → `FORBIDDEN` (403, `details.reason: "reopen_not_allowed"`);
- destino fora da matriz vigente → `INVALID_STATUS_TRANSITION` (400, `{ from, to, allowed[] }`);
- card de outra pessoa com "Mover card de outra atendente" desligado (gestor) →
  `FORBIDDEN` (403, `details.reason: "move_others_not_allowed"`);
- `perdido` sem motivo com "Exigir motivo" ligado → `LOSS_REASON_REQUIRED`; motivo fora do enum →
  `INVALID_LOSS_REASON` (sempre);
- `orcamento_enviado` com aprovação `pending`/`rejected` → `PROPOSAL_PENDING_APPROVAL`.

Reabrir (`ganho`/`perdido` → `orcamento_enviado`/`follow_up`/`negociacao`) limpa `closedAt` e
`reasonLost`.

**Response (200):**
```json
{
  "id": "uuid",
  "status": "follow_up",
  "updatedAt": "2024-08-23T15:00:00Z"
}
```

### PATCH /proposals/:id/status (para perdido)
Encerrar proposta como perdida.

**Request:**
```json
{
  "status": "perdido",
  "reasonLost": "preço"
}
```

**Valores para `reasonLost`:** `preco`, `silencio`, `exame_indisponivel`, `prazo`,
`horario_atendimento` ("Horário de atendimento", D-268), `outro`

**Response (200):**
```json
{
  "id": "uuid",
  "status": "perdido",
  "reasonLost": "preço",
  "updatedAt": "2024-08-23T15:00:00Z"
}
```

### PATCH /proposals/:id/lis-reference (CRMLAB-52, D-119)
Vincula a proposta a um orçamento do LIS (Bitlab) pelo número, ou desfaz o vínculo. É o que
permite a conciliação automática: quando esse orçamento aparece com requisição, a proposta vai
para `ganho` sozinha.

**Papéis:** a **dona** da proposta (`createdBy`) ou **manager/admin**. Atendente que não é dona
→ `NOT_FOUND` quando não enxerga a proposta (mesmo recorte do `GET`), ou `FORBIDDEN` quando
enxerga. `platform_operator` → `403`.

**Request:**
```json
{ "lisBudgetNumber": "001234" }
```
- `lisBudgetNumber`: `string` só de dígitos, 1..20 depois do `trim`, ou `null` para desfazer o
  vínculo. É gravado **sem zeros à esquerda** (`"001234"` → `"1234"`), a mesma forma de
  `lis_budgets.number` (D-119 item 1). Qualquer outro caractere → `VALIDATION_ERROR` com
  `details.fields.lisBudgetNumber`.

**Comportamento:** grava `lis_budget_number` e, **na mesma transação**, concilia contra o
`lis_budgets` que já existe com esse número (D-119 item 3a). Se o orçamento já tem requisição e
a proposta não é terminal, ela vai para `ganho` nesta mesma chamada. Se o orçamento ainda não
chegou ao CRM, o vínculo fica gravado e a próxima importação ou sincronização concilia. `null`
limpa `lis_budget_number`, `lis_requisition_number`, `lis_paid_value`, `lis_paid_on` e o
`lis_budgets.proposal_id` correspondente.

**Response (200):** o `ProposalDetail` atualizado (mesmo shape do `GET /proposals/:id`), já com o
status resultante da conciliação.

Gera audit log `update_proposal_lis_reference` (`oldValues`/`newValues`: `lisBudgetNumber`). Se
a conciliação moveu a proposta (pagamento → `ganho`, requisição → `negociacao`, D-252), gera
**também** o `update_proposal_status` com `newValues.source: "lis_payment"` ou
`"lis_requisition"`, o histórico, a mensagem de sistema e o WS `proposal.status_changed`, iguais
aos da importação.

**Absorção do cartão automático (CRMLAB-57, D-198):** se o número já pertence a uma proposta
de origem `bitlab` em `novo_contato`, nunca enviada (`sentAt: null`) e sem conversa, essa
proposta é **apagada** e o vínculo passa para esta, na mesma transação (audit
`absorb_bitlab_proposal` no id apagado; WS `proposal.updated` com o id apagado depois do
commit). Nos outros casos, `CONFLICT` como abaixo. Em proposta de origem `bitlab` a rota recusa
qualquer mudança: `PROPOSAL_EDIT_NOT_ALLOWED` (409, `details.reason: "bitlab_origin"`) — o
número é a identidade dela.

**Erros:** `VALIDATION_ERROR` (400), `CONFLICT` (409, `details.reason:
"lis_budget_number_taken"` e `details.proposalNumber` da outra proposta), `PROPOSAL_ALREADY_CLOSED`
(409, só quando a proposta está `ganho`. Em `perdido` o vínculo é aceito, D-119 item 2),
`FORBIDDEN` (403), `NOT_FOUND` (404), `PROPOSAL_EDIT_NOT_ALLOWED` (409, origem `bitlab`).

### POST /proposals/:id/send (CRMLAB-58, D-200/D-201)
"Enviar orçamento" do cartão de origem `bitlab`: manda a mensagem pela conversa escolhida e, só
se o envio der certo, vincula a conversa, define o responsável e move o estágio.

**Papéis:** quem enxerga o cartão (fila comum ou dona; gestor/admin veem todos) **e** pode mexer
nele pela trava "Mover card de outra atendente" (`canActOnCard`, §6c): dona ou cartão sem
responsável, admin sempre, gestor se `moveOthersCards`. `platform_operator` → `403`.

**Request:**
```json
{ "conversationId": "uuid", "message": "Olá, Maria! Segue o orçamento nº 5001 (Particular), no valor de R$ 150,50." }
```
- `conversationId`: conversa **ativa** que quem envia enxerga (atendente: as dela e a fila livre).
- `message`: `string` 1..4000 depois do `trim`. É o texto que a tela montou pelo modelo das Regras
  (um dos `sendMessage.templates`, §6c — D-265) e a atendente revisou; o servidor não remonta.

**Comportamento (D-201):** reserva o cartão (trava de linha + `send_claim_id`), envia pelo mesmo
caminho de `POST /conversations/:id/messages` e, com o envio aceito, grava numa transação:
`conversationId` = a escolhida, `createdBy` = quem enviou, `sentAt`, e o estágio
`bitlabSendTarget(lisRequisitionNumber, automation)`: sem requisição → `orcamento_enviado`; com
requisição e "Requisição → Negociação" ligada → `negociacao` (transição de sistema, fora da matriz
manual). Histórico, mensagem de sistema na conversa, audit `update_proposal_status`
(`newValues.source: "send"`) e WS `proposal.status_changed`. **Falha do envio não muda nada no
cartão** (a mensagem fica na conversa como `failed`, como no atendimento).

**Response (200):** o `ProposalDetail` atualizado.

**Erros:** `WHATSAPP_WINDOW_CLOSED` (409, D-310 — `details: { conversationId, lastPatientMessageAt, windowClosedAt }`; nada gravado, cartão intacto), `FIRST_CONTACT_LIMIT_REACHED` (409, D-306 — primeiro contato acima do teto da hora; `details: { limit, retryAt }`), `CHANNEL_CLOUD_API_UNAVAILABLE` (503, D-308 — produção sem `WHATSAPP_API_URL`; nada gravado), `CHANNEL_CLOUD_API_NOT_CONFIGURED` (409, D-308 — `details: { missing }`; nada gravado, cartão intacto), `VALIDATION_ERROR` (400); `NOT_FOUND` (404, proposta ou conversa de outro tenant ou
fora da visibilidade); `FORBIDDEN` (403, `details.reason: "move_others_not_allowed"`);
`PROPOSAL_EDIT_NOT_ALLOWED` (409, `details.reason: "crm_origin"`); `INVALID_STATUS_TRANSITION`
(400, cartão fora de `novo_contato`); `PROPOSAL_ALREADY_CLOSED` (409);
`PROPOSAL_ALREADY_SENT` (409, `details.reason: "sent"` ou `"in_progress"` — outra pessoa está
enviando agora); `CONVERSATION_ARCHIVED` (409); `MESSAGE_SEND_FAILED` (502, com
`details.messageId`).

### POST /proposals/:id/resend (CRMLAB-58, D-202)
"Reenviar mensagem": manda de novo pela conversa vinculada, **sem mudar estágio nem `sentAt`**.
Só cartão `bitlab` já vinculado em `orcamento_enviado`, `follow_up` ou `negociacao`. Papéis: dona,
gestor ou admin.

**Request:** `{ "message": "texto 1..4000" }`

**Response (201):** a `Message` criada (mesmo shape de `POST /conversations/:id/messages`).

Audit `resend_proposal_message` (`newValues: { conversationId, messageId }`).

**Erros:** `VALIDATION_ERROR`, `NOT_FOUND`, `FORBIDDEN` (`details.reason: "not_owner"`),
`PROPOSAL_EDIT_NOT_ALLOWED` (`details.reason: "crm_origin"` ou `"not_sent"`),
`INVALID_STATUS_TRANSITION` (fora dos três estágios), `PROPOSAL_ALREADY_CLOSED`,
`CONVERSATION_ARCHIVED`, `WHATSAPP_WINDOW_CLOSED` (409, D-310 — `details: { conversationId, lastPatientMessageAt, windowClosedAt }`; nada gravado), `CHANNEL_CLOUD_API_UNAVAILABLE` (503, D-308 — produção sem `WHATSAPP_API_URL`; nada gravado), `CHANNEL_CLOUD_API_NOT_CONFIGURED` (409, D-308 — `details: { missing }`;
nada gravado), `MESSAGE_SEND_FAILED`.

### POST /proposals/:id/active-search-message (CRMLAB-213, D-345)
Ícone do WhatsApp da **Busca Ativa** (PAGES §16): manda ao paciente o modelo de busca ativa e marca
a proposta como "mensagem enviada". Reenvio livre (cada chamada envia de novo e sobrescreve a marca).

**Papéis:** `ACTIVE_SEARCH_ROLES` (attendant, manager, admin), qualquer proposta do laboratório
(carteira inteira, D-343). Representante → `403`. `platform_operator` → `403`.

**Request:** corpo vazio (`{}`). O servidor monta o modelo: `ACTIVE_SEARCH_TEMPLATE`
(`pesquisa_motivo_pre_cadastro`, `pt_BR`) com `activeSearchTemplateVariables(<nome de quem envia>)`
= `[primeiro nome]`. A tela mostra a mesma prévia com as mesmas funções de `@crm-lab/shared`.

**Comportamento:**
1. Proposta do tenant (outro tenant ou inexistente → `NOT_FOUND`, `resource: "proposal"`).
2. Telefone = `conversations.patient_phone` da conversa da proposta. Sem conversa ou telefone
   inválido → `CONFLICT` (409, `details.reason: "no_phone"`), nada enviado.
3. Envia por `ConversationService.startWhatsApp` com `{ phone, template }` — **o mesmo** de
   `POST /conversations/whatsapp`: todas as regras e erros de lá valem (reabre a encerrada, assume a
   fila livre, recusa a de outra atendente, troca o canal para `whatsapp`, modelo conferido na lista
   aprovada).
4. Envio aceito → grava `active_search_message_at = now()` e `active_search_message_by` = quem
   enviou, audit `send_active_search_message` (`entityType: "proposal"`,
   `newValues: { conversationId, messageId }`). Envio recusado ou com falha → nada é marcado.

**Response (201)** (`SendActiveSearchMessageResponse`):
```json
{
  "conversationId": "uuid",
  "message": { "...": "Message — o mesmo shape de POST /conversations/:id/messages" },
  "activeSearchMessage": { "sentAt": "2026-12-09T18:20:00.000Z", "sentByName": "Thaisy Souza" }
}
```

**Erros:** `NOT_FOUND` (404 — proposta; ou `resource: "whatsapp_template"`, modelo fora da lista
aprovada), `CONFLICT` (409, `details.reason: "no_phone"`), `FORBIDDEN` (403), e os de
`POST /conversations/whatsapp`: `CONVERSATION_ALREADY_ASSIGNED`, `WHATSAPP_WINDOW_CLOSED`,
`FIRST_CONTACT_LIMIT_REACHED`, `CHANNEL_CLOUD_API_NOT_CONFIGURED`, `CHANNEL_CLOUD_API_UNAVAILABLE`,
`VALIDATION_ERROR` (laboratório em `qr`), `MESSAGE_SEND_FAILED`.

### PATCH /proposals/:id/conversation (CRMLAB-58, D-202)
Troca a conversa vinculada de um cartão `bitlab` já enviado e não fechado. Não envia mensagem.
Papéis: dona, gestor ou admin.

**Request:** `{ "conversationId": "uuid" }` — conversa que quem troca enxerga (encerrada é aceita).

**Response (200):** o `ProposalDetail` atualizado. Audit `update_proposal_conversation`
(`oldValues/newValues: { conversationId }`), WS `proposal.updated`. Mesma conversa → 200 sem gravar.

**Erros:** `VALIDATION_ERROR`, `NOT_FOUND`, `FORBIDDEN` (`details.reason: "not_owner"`),
`PROPOSAL_EDIT_NOT_ALLOWED` (`details.reason: "crm_origin"` ou `"not_sent"`),
`PROPOSAL_ALREADY_CLOSED`.

### PATCH /proposals/:id/responsible (CRMLAB-58, D-202)
Edita o responsável (`createdBy`), que decide visibilidade e comissão. Qualquer origem.

**Request:** `{ "userId": "uuid" }`

**Regras:** gestor/admin → qualquer usuário **ativo** do laboratório com papel `attendant`,
`manager` ou `admin`, em qualquer estágio. Atendente → só no cartão **de que é dona**, não
fechado, e só para **outra atendente ativa**.

**Response (200):** o `ProposalDetail` atualizado. Audit `update_proposal_responsible`
(`oldValues/newValues: { createdBy }`), WS `proposal.updated`. Mesmo usuário → 200 sem gravar.

**Erros:** `VALIDATION_ERROR` (`details.fields.userId`), `NOT_FOUND`, `FORBIDDEN`
(`details.reason: "not_owner"` ou `"closed"`).

### PUT /proposals/:id/reminder (CRMLAB-102, D-272)
"Agendar lembrete" no modal. Cria o lembrete manual ou, se já houver um aberto, **reagenda esse
mesmo** (no máximo um aberto por proposta). Funciona com a regra automática ligada ou não.

**Request:** `{ "dueDate": "2026-10-25", "note": "ligar dia 25" }` — `dueDate` `YYYY-MM-DD`, de
hoje (Brasília) até hoje + 365; `note` opcional, `null`/vazio = sem observação, até 500
caracteres depois do `trim`.

**Quem:** a responsável (ou qualquer atendente no cartão Bitlab sem responsável), gestor e admin.
Proposta fechada → `PROPOSAL_ALREADY_CLOSED`.

**Response (200):** o `ProposalDetail` atualizado. Audit `create_proposal_reminder` (novo) ou
`update_proposal_reminder` (reagendado; `oldValues/newValues: { dueDate, note }`), WS
`proposal.updated`.

**Erros:** `VALIDATION_ERROR` (`details.fields.dueDate` / `.note`), `NOT_FOUND`,
`PROPOSAL_ALREADY_CLOSED`.

### POST /proposals/:id/reminder/resolve (CRMLAB-102, D-272)
Desfecho obrigatório do lembrete aberto.

**Request** (um dos três):
```json
{ "outcome": "won" }
{ "outcome": "lost", "reasonLost": "preco" }
{ "outcome": "rescheduled", "dueDate": "2026-11-05", "note": "pediu retorno em novembro" }  // note opcional
```
- `won` / `lost` passam pelo **mesmo** `updateStatus` de `PATCH /proposals/:id/status`: matriz
  vigente, travas das Regras, motivo (`reasonLost` exigido se "Exigir motivo" estiver ligado),
  aprovação pendente, histórico, mensagem de sistema, audit `update_proposal_status`, WS. Os mesmos
  erros (`INVALID_STATUS_TRANSITION`, `FORBIDDEN`, `LOSS_REASON_REQUIRED`, …). O lembrete fecha na
  mesma transação com `outcome` `won`/`lost`.
- `rescheduled`: `dueDate` **futura** (> hoje, até hoje + 365), obrigatória; `note` opcional
  (até 500 depois do `trim`; vazio = `null`). O
  lembrete fecha com `outcome: "rescheduled"` e nasce outro aberto nessa data.

**Response (200):** o `ProposalDetail` atualizado. Audit `resolve_proposal_reminder`
(`newValues: { reminderId, outcome, … }`), WS `proposal.updated` (e `proposal.status_changed` no
ganho/perdido).

**Erros:** `VALIDATION_ERROR` (`details.fields.outcome|dueDate|note|reasonLost`), `NOT_FOUND`,
`PROPOSAL_ALREADY_CLOSED`, `CONFLICT` (`details.reason: "no_open_reminder"`), e os de
`PATCH /proposals/:id/status`.

### PATCH /proposals/:id/discount
Atualizar desconto (se aprovação pendente).

**Request:**
```json
{
  "discountPercent": 12
}
```

**Response (200):**
```json
{
  "id": "uuid",
  "discountPercent": 12,
  "totalPrice": 175.78
}
```

Proposta de origem `bitlab` (CRMLAB-57, D-195 item 7): `PROPOSAL_EDIT_NOT_ALLOWED` (409,
`details: { status, reason: "bitlab_origin" }`) — o valor é o do orçamento do Bitlab.

### PATCH /proposals/:id/items
Substitui a lista de itens e, opcionalmente, desconto e médico solicitante (CRMLAB-12, D-134).

**Request:**
```json
{
  "items": [
    { "examId": "uuid", "quantity": 2 }
  ],
  "discountPercent": 12,
  "requestingDoctor": "Dra. Ana Souza"
}
```

- `items`: substitui a lista INTEIRA (não é PATCH incremental) — mesmo shape de `POST
  /proposals`, 1 a 100 itens, quantidade inteira positiva. Preços SEMPRE resolvidos pelo
  catálogo no momento da chamada (mesmo convênio já gravado na proposta), nunca recebidos do
  cliente — novo snapshot (D-004), o anterior é descartado.
- `discountPercent` e `requestingDoctor` são opcionais: omitidos, mantêm o valor atual.
- `doctorId` (CRMLAB-188, D-328) idem: omitido mantém, `null` desvincula; **trocar** exige médico
  ativo do laboratório (mesma regra e erro do `POST`). Manter o médico atual vale mesmo se ele foi
  inativado depois. Sem texto, `requestingDoctor` recebe o nome do médico. Audit
  `update_proposal_items` leva `doctorId` em `oldValues`/`newValues`.
- **`insuranceId` não entra neste corpo** — continua imutável após a criação (D-082).
- **Só aceito com a proposta em `novo_contato` ou `orcamento_enviado`** (`EDITABLE_STATUSES` de
  `@crm-lab/shared`) — fora disso, `PROPOSAL_EDIT_NOT_ALLOWED` (409). Proposta terminal
  (`ganho`/`perdido`) responde `PROPOSAL_ALREADY_CLOSED` (409) antes mesmo dessa checagem.
- **Origem `bitlab`** (CRMLAB-57, D-195 item 7): `PROPOSAL_EDIT_NOT_ALLOWED` (409,
  `details.reason: "bitlab_origin"`) em qualquer estágio — ela não tem itens do catálogo.
- Alçada de `discountPercent`: mesma regra de `PATCH /discount` — dentro do limite do autor,
  aprova por si mesma; acima, `approvalStatus` volta para `pending` e reabre o fluxo de
  aprovação (WORKFLOWS.md §3). Terceiro tentando subir o desconto de proposta que não criou
  acima da própria alçada recebe `DISCOUNT_EXCEEDS_LIMIT` (403), igual a `/discount` (D-045).

**Response (200):** `ProposalDetail` **inteiro**, sem envelope — diferente de `/status`,
`/discount`, `/approve` e `/reject` (que devolvem projeção parcial): aqui itens, total,
desconto, aprovação e médico solicitante podem mudar juntos na mesma chamada, então a resposta
parcial não economizaria nada.

**Erros:** `EXAM_NOT_FOUND_OR_INACTIVE` (400), `VALIDATION_ERROR` (400 — 0 ou mais de 100 itens,
quantidade inválida, desconto fora de 0..100), `PROPOSAL_EDIT_NOT_ALLOWED` (409),
`PROPOSAL_ALREADY_CLOSED` (409), `DISCOUNT_EXCEEDS_LIMIT` (403), `NOT_FOUND` (404 — inexistente
**ou de outro tenant**).

**Real-time:** emite `proposal.updated` (`{ proposalId }`) — front invalida `['proposal', id]` e
`['proposals']`, mesma convenção de `proposal.status_changed` (FRONTEND_BACKEND.md "Real-time").

### PATCH /proposals/:id/approve (admin/manager apenas)
Aprovar proposta que está em `approvalStatus: "pending"`.

**Response (200):**
```json
{
  "id": "uuid",
  "approvalStatus": "approved",
  "approvedAt": "2024-08-23T15:05:00Z"
}
```
Projeção parcial de `ProposalDetail` — exceção registrada na tabela de D-070. **Sem
`message`:** texto de interface é do frontend (i18n); `approvalStatus` já diz o que houve.

**Regras (SERVICES.md §6, WORKFLOWS.md §3):**
- Só `manager`/`admin`, **e só dentro da própria alçada**: um gestor de 30% não aprova 40%
- Ninguém aprova a própria proposta, nem admin (D-046)
- O criador é notificado por `approval.decided` no WebSocket; a decisão é auditada

**Erros:** `FORBIDDEN` (403, `details.requiredRoles: ["manager","admin"]` — ou
`details.reason: "self_approval"`), `APPROVAL_NOT_ALLOWED` (403,
`details: { discount, approverLimit }`), `CONFLICT` (409, `details.approvalStatus` — a
proposta não está `pending`), `PROPOSAL_ALREADY_CLOSED` (409), `NOT_FOUND` (404 —
inexistente **ou de outro tenant**)

### PATCH /proposals/:id/reject (admin/manager apenas)
Rejeitar o desconto pendente. Simétrico a `/approve`.

**Request:**
```json
{
  "reason": "Margem insuficiente neste convênio"
}
```

**Response (200):**
```json
{
  "id": "uuid",
  "approvalStatus": "rejected",
  "approvedAt": null
}
```
Mesma projeção parcial de `/approve`, e igualmente sem texto de UI.

- `reason` é obrigatório (1..500 caracteres) → `VALIDATION_ERROR`
- `approvedBy`/`approvedAt` continuam `null`: null significa "não foi aprovada"
  (BUSINESS_RULES §10). Quem rejeitou fica no audit log
- O motivo volta em `GET /proposals/:id` no campo `rejectionReason` (D-041)
- Proposta rejeitada **não** pode ir para `orcamento_enviado` (D-047): o caminho é ajustar
  o desconto em `PATCH /discount`, que reavalia a alçada

**Erros:** os mesmos de `/approve`, mais `VALIDATION_ERROR` (400)

---

## 3b. Internal Chat (Chat Interno)

Canais internos do laboratório (SERVICES.md §7, WORKFLOWS.md §6). Canais padrão:
`Geral` (chave `geral`) e `Avisos gerais` (chave `avisos`), canais comuns em que todos
escrevem. Pedido de aprovação não passa mais pelo chat (CRMLAB-146, D-318): o gestor decide
em Decisões (`GET /operations/overview` + `PATCH /proposals/:id/approve|reject`). O console de plataforma **não** acessa estes canais (PAGES.md §11):
`platform_operator` recebe `FORBIDDEN`.

Além dos canais fixos, um laboratório tem **mensagens diretas (DM)** — conversa 1:1 entre
dois usuários do mesmo tenant (D-101). `GET /internal-chat/users` lista com quem dá para
conversar; `POST /internal-chat/dms` abre (ou cria, na primeira vez) a DM.

### GET /internal-chat/channels

**Response (200):**
```json
{
  "channels": [
    {
      "id": "uuid",
      "key": "avisos",
      "name": "Avisos gerais",
      "kind": "channel",
      "unreadCount": 2,
      "lastReadAt": "2026-08-23T14:10:00.000Z",
      "lastMessageAt": "2026-08-23T14:40:00.000Z",
      "otherUserId": null,
      "otherUserName": null
    },
    {
      "id": "uuid",
      "key": "dm:1111...:2222...",
      "name": "dm:1111...:2222...",
      "kind": "dm",
      "unreadCount": 0,
      "lastReadAt": null,
      "lastMessageAt": null,
      "otherUserId": "uuid",
      "otherUserName": "João Santos"
    }
  ]
}
```

`otherUserId`/`otherUserName` só existem quando `kind: "dm"` — é o OUTRO participante,
resolvido a partir de quem está perguntando (dois usuários da mesma DM veem nomes
diferentes um do outro, nunca o próprio). `name` de uma linha `dm` é um valor interno
(a própria `key`) e **não deve ser exibido** — a tela usa sempre `otherUserName` para DM
(D-101). Uma DM só aparece para os dois participantes: um terceiro usuário do mesmo
tenant não a vê nesta lista.

**`unreadCount` agora é de verdade (D-068 — supera D-044).** É derivado a cada leitura da
tabela `channel_reads` (SCHEMA.md §17), nunca materializado: conta as mensagens do canal com
`created_at > lastReadAt` que **não** foram escritas pelo próprio usuário. Mensagem de sistema
(`senderId: null`) conta. Usuário que nunca abriu o canal tem `lastReadAt: null` e vê todas as mensagens de
terceiros contadas.

`lastReadAt` é a última leitura **deste** usuário neste canal (anulável). A tela usa para
desenhar o divisor "novas mensagens"; dois usuários recebem números diferentes na mesma
resposta, e isso é o esperado.

`lastMessageAt` é anulável (canal sem mensagem). Ordem fixa: `kind ASC`, depois `key ASC` —
`channel` antes de `dm`, sem parâmetro de ordenação. Sem paginação: a resposta é
`{ channels }`, só isso.

**Erros:** `FORBIDDEN` (403, `platform_operator`)

### POST /internal-chat/channels/:id/read
Marcar o canal como lido pelo usuário logado. É o que zera `unreadCount` (D-068) — fecha a
pendência D5 da Onda 5, em que o badge subia e nunca descia.

Sem corpo. Faz `INSERT ... ON CONFLICT (channel_id, user_id) DO UPDATE SET last_read_at = NOW()`
em `channel_reads` — **idempotente**, e chamar em canal já lido não é erro.

**Response:** `204 No Content`

**Confirmação de leitura (CRMLAB-123, D-301):** quando a leitura passa de pelo menos uma mensagem
de OUTRA pessoa (não apagada), emite WS `internal_chat.channel_read` `{ channelId, userId, readUpTo, lastReadAt }` (o "lido
até" desse leitor, mesmos campos de `readers[]` abaixo) depois do commit — DM: só para o outro participante; canal: tenant inteiro. Reabrir canal já lido não
emite nada. O mesmo comando `INSERT ... ON CONFLICT` diz se avançou (CTE com a leitura anterior),
sem consulta a mais.

A tela chama ao abrir o canal (mesma ergonomia de `POST /conversations/:id/read`) e, com o canal
aberto pela pessoa e a aba visível, de novo quando chega mensagem de outra pessoa (D-301). Diferente de
conversas, `GET /internal-chat/channels/:id/messages` **não** marca como lido: ler página
antiga do histórico não significa ter visto a mensagem nova, e o `GET` com efeito colateral de
`/conversations` (D-035) existe porque lá a página 1 É o fim da conversa. Não gera audit log:
leitura de canal não é ação crítica (SECURITY.md "Auditoria").

**Erros:** `NOT_FOUND` (404 — canal inexistente **ou de outro tenant**),
`VALIDATION_ERROR` (400, `:id` não-uuid), `FORBIDDEN` (403, `platform_operator`)

### GET /internal-chat/channels/:id/messages

**Query Params:**
```
?page=1&limit=50           // default page=1, limit=50, máximo 100
```

**Paginação (D-069): `page=1` é a página das mensagens MAIS RECENTES**, e os itens dentro dela
vêm em ordem cronológica **crescente** (a mais antiga da página primeiro). `page=2` traz o
bloco imediatamente anterior, e assim por diante — subir no histórico é aumentar `page`.

É a mesma convenção já documentada em `GET /conversations/:id` ("`page=1` é a página mais
recente"), e existe pelo mesmo motivo: um chat abre no fim. A implementação anterior fatiava
do começo (`created_at ASC` + `OFFSET` a partir da mensagem número 1), então abrir um canal
no estado útil custava **dois** requests — um para descobrir `totalPages`, outro para buscar a
última página. Quem implementa segue o que está escrito aqui: o `OFFSET` é contado a partir do
fim (`total - page * limit`, com o resto virando a última página do histórico).

A última página (a mais antiga) pode vir com menos itens que `limit`; a página 1 vem cheia
sempre que houver mensagens suficientes. `totalPages = ceil(total / limit)`, como em toda
listagem.

**Response (200):** itens em ordem cronológica crescente dentro da página.
```json
{
  "messages": [
    {
      "id": "uuid",
      "channelId": "uuid",
      "senderId": null,
      "senderName": "Sistema",
      "content": "@gestor Pedido de aprovação de desconto: João Santos - R$ 150,00 (25% — acima da alçada de 15%)",
      "attachedProposalId": "uuid",
      "attachment": null,
      "isSystem": true,
      "createdAt": "2026-08-23T14:40:00.000Z",
      "editedAt": null,
      "deletedAt": null
    }
  ],
  "pagination": { "page": 1, "limit": 50, "total": 1, "totalPages": 1 },
  "readState": {
    "readUpTo": "2026-08-23T14:40:00.000Z",
    "readers": [
      {
        "userId": "uuid",
        "name": "Gustavo Gestor",
        "readUpTo": "2026-08-23T14:40:00.000Z",
        "lastReadAt": "2026-08-23T14:52:10.000Z"
      }
    ]
  }
}
```

`readState` (CRMLAB-123, D-300) — resposta composta (D-070): quem já leu o canal, visto por quem
pergunta, para a tela desenhar ✓ / ✓✓ nas mensagens **próprias**. Vale para o canal inteiro (não
só a página) e sai de UMA consulta por canal, derivada de `channel_reads` (sem tabela por
mensagem):
- `readers`: os OUTROS membros, por nome. DM = o outro participante (mesmo inativo). Canal =
  usuários **ativos** do tenant, sem `platform_operator` (D-300). Cada um com `lastReadAt` (última
  vez que abriu o canal, `null` = nunca) e `readUpTo` = `createdAt` da mensagem mais recente
  criada até essa leitura (`null` = nunca leu/canal vazio ao ler).
- `readUpTo`: o MENOR `readUpTo` entre os membros ("todos leram até aqui"); `null` se alguém nunca
  leu ou não há outro membro.
- A tela compara `message.createdAt <= readUpTo` (`internalMessageReadStatus`, shared): os dois
  vêm da MESMA coluna (`internal_messages.created_at`, `TIMESTAMP`) pelo MESMO `toIso`, e a
  comparação com `channel_reads.last_read_at` (também `TIMESTAMP`) acontece no SQL — sem fuso nem
  precisão no meio.
- Opcional no tipo (campo novo); o backend sempre manda.

`editedAt`/`deletedAt` (CRMLAB-117, D-282): a autora editou (a tela mostra "Editada";
`content` já é o texto novo) ou apagou para todos. **Apagada:** `content: ""`, `attachment:
null`, `attachedProposalId: null` e `editedAt: null` — o conteúdo escondido nunca sai na API
(como D-220), e o download do anexo dela vira `NOT_FOUND`. Opcionais no tipo; o backend sempre
manda.

`attachment` (CRMLAB-101, D-271) é o arquivo anexado à mensagem, ou `null`. No máximo um por
mensagem:
```json
{
  "id": "uuid",
  "fileName": "pedido medico.pdf",
  "mimeType": "application/pdf",
  "byteSize": 182044,
  "url": "/api/v1/internal-chat/channels/{channelId}/attachments/{id}"
}
```
`url` é relativa à API e exige `Authorization` (a tela busca com `fetchAuthenticatedBlob`).

Ordenação fixa `created_at ASC, id ASC` **dentro da página** — não há `sortBy` nem `order`
aqui. O que a paginação escolhe é qual fatia do histórico a página cobre (a mais recente
primeiro, D-069), não a ordem dos itens.

**Erros:** `NOT_FOUND` (404 — canal inexistente **ou de outro tenant**),
`VALIDATION_ERROR` (400 — `:id` não-uuid, `limit` > 100), `FORBIDDEN` (403,
`platform_operator`)

### POST /internal-chat/channels/:id/messages

**Request:**
```json
{
  "content": "Olhem este orçamento",
  "attachedProposalId": "uuid"
}
```

- `content`: 1..4000 caracteres
- `attachedProposalId` (opcional) precisa existir **no mesmo tenant** → senão `NOT_FOUND`;
  o frontend renderiza a proposta anexada como cartão clicável

**Response (201):** o `InternalMessage` criado **sem envelope** (mesmo shape dos itens
acima). Emite `internal_chat.new_message` no WebSocket (room = tenantId).
Mensagem de usuário nasce com `isSystem: false` e `senderId`/`senderName` do autor;
`isSystem: true` é exclusivo do que o próprio sistema posta (pedido de aprovação).

**Erros:** `VALIDATION_ERROR` (400 — `content` vazio ou > 4000, `attachedProposalId`
não-uuid, campo desconhecido), `NOT_FOUND` (404 — canal ou proposta anexada de outro
tenant), `FORBIDDEN` (403, `platform_operator`)

### POST /internal-chat/channels/:id/attachments

Anexa um arquivo ao canal (CRMLAB-101, D-271). Base64 em JSON, como
`POST /conversations/:id/attachments` — Express 4 não faz multipart.

**Request:**
```json
{
  "fileName": "pedido medico.pdf",
  "mimeType": "application/pdf",
  "contentBase64": "JVBERi0xLjQK...",
  "content": "Pedido do paciente da sala 2"
}
```

- `fileName`: 1..255 caracteres, aparado. Guardado só como metadado — o arquivo em disco tem o
  nome do `id` da linha (UUID do Postgres), nunca o enviado
- `mimeType`: precisa estar em `ALLOWED_MEDIA_MIME_TYPES` (`shared/types/media.types.ts`, a
  mesma allow-list do atendimento). Conteúdo cujo magic byte **diverge** do tipo declarado é
  recusado (`VALIDATION_ERROR`)
- `contentBase64`: o arquivo; 1 byte a `MAX_MEDIA_BYTES` (15 MiB) depois de decodificado
- `content` (opcional): texto da mensagem, até 4000 caracteres, aparado; ausente/vazio = só o
  arquivo (a mensagem nasce com `content: ""`)
- `scanId` (opcional, uuid — CRMLAB-216, D-346): manda uma foto da fila **Digitalizações** (§15) em vez
  de um arquivo. **Ou** `scanId` **ou** `fileName` + `mimeType` + `contentBase64` — os dois juntos, ou
  nenhum, é `VALIDATION_ERROR`. `content` vale igual. O anexo nasce com `fileName`
  `digitalizacao-AAAAMMDD-HHMMSS.jpg` e fica guardado sem prazo. A foto **sai da fila na mesma
  transação** que grava a mensagem: recusa (canal invisível, por exemplo) a mantém na fila. Duas pessoas
  com a mesma foto ao mesmo tempo: só uma envia, a outra recebe o `NOT_FOUND` abaixo

Um anexo por mensagem: vários arquivos são vários POSTs.

**Response (201):** o `InternalMessage` criado, sem envelope, com `attachment` preenchido.
Emite `internal_chat.new_message` (`{ channelId, messageId }`, só ids) depois do commit; quem
está no canal recarrega a lista e recebe a mensagem já com o anexo.

**Erros:**
- `VALIDATION_ERROR` (400 — `:id` não-uuid, campo ausente/desconhecido, tipo fora da allow-list,
  conteúdo divergente do tipo, `content` > 4000)
- `MEDIA_TOO_LARGE` (413 — arquivo vazio ou acima de 15 MiB; nada é gravado)
- `NOT_FOUND` (404 — canal inexistente, **de outro tenant** ou DM da qual o usuário não participa)
- `NOT_FOUND` com `details: { reason: "scan_not_found" }` (404 — `scanId` inexistente, vencido, já usado
  ou de outro tenant)
- `FORBIDDEN` (403, `platform_operator`)

### GET /internal-chat/channels/:id/attachments/:attachmentId

Baixa o arquivo (CRMLAB-101, D-271). Só para quem vê o canal: canal comum é de todo o
laboratório; DM, só dos dois participantes.

**Response (200):** os bytes, com os mesmos cabeçalhos de `GET /media/:id`: `Content-Type` pela
allow-list (fora dela, `application/octet-stream`), `X-Content-Type-Options: nosniff` e
`Content-Disposition` `inline` para imagem/áudio e `attachment` para o resto, sempre com
`filename` = nome original (percent-encoded).

**Erros:** `NOT_FOUND` (404 — canal inexistente/de outro tenant/DM alheia, anexo de outro canal,
ou arquivo ausente do disco), `VALIDATION_ERROR` (400, ids não-uuid), `FORBIDDEN` (403,
`platform_operator`)

### PATCH /internal-chat/channels/:id/messages/:messageId · DELETE (CRMLAB-117, D-282)
A **autora** corrige (`PATCH`) ou apaga para todos (`DELETE`) a própria mensagem do chat
interno. Sem canal externo: grava direto.

**Request (PATCH):**
```json
{ "content": "Reunião às 15h" }
```
- `content`: 1..4000 caracteres após trim (o teto do envio).

**Response:** `PATCH` → `200` com o `InternalMessage` atualizado (objeto cru, D-070; `editedAt`
preenchido). Texto igual ao atual → `200` sem versão, audit nem evento. `DELETE` → `204`.

**Regras** (as mesmas da tela — `internalMessageAuthorActionBlock` em `shared`):
- só a autora (`senderId` = usuário logado). Mensagem de colega — também para gestor/admin — e
  mensagem de sistema → `FORBIDDEN` (`reason: not_author`);
- `PATCH` edita o texto ou a **legenda** de anexo de imagem/vídeo — o arquivo nunca muda;
- `CONFLICT` (409) com `details.reason`: `already_deleted`, `not_editable` (`PATCH` em mensagem
  com áudio ou documento — só apagam), `window_expired` (editar: 15 min —
  `MESSAGE_EDIT_WINDOW_MS`; apagar: 48 h — `MESSAGE_DELETE_WINDOW_MS`, os mesmos do atendimento);
- edição: versão anterior em `internal_message_edits` (`edited_by` = a autora),
  `internal_messages.edited_at`; apagar: `deleted_at` — a linha, o texto e o arquivo ficam. Audit
  `edit_internal_message` (`oldValues.content`/`newValues.content`) ou `delete_internal_message`
  (`oldValues.content`, `oldValues.attachmentId`), com o `userId` da autora. Emite
  `internal_chat.message_updated` (`{ channelId, messageId }`) — não é `new_message`;
- apagada sai do `unreadCount` do canal.

**Erros:** `VALIDATION_ERROR` (400 — ids não-uuid, `content` vazio/> 4000, campo desconhecido),
`NOT_FOUND` (404 — canal inexistente, de outro tenant ou DM da qual o usuário não participa;
mensagem de outro canal), `FORBIDDEN` (403 — não é a autora; `platform_operator`), `CONFLICT`
(409, acima).

### GET /internal-chat/users

Diretório de usuários do laboratório com quem dá para abrir uma DM (D-101). **Não** é
`GET /users` (admin-only, tela de gestão) — esta rota é acessível a qualquer membro do
laboratório (attendant/manager/admin), porque é dado de "com quem posso conversar", não
de administração.

**Response (200):**
```json
{
  "users": [
    { "id": "uuid", "name": "João Santos", "role": "attendant" }
  ]
}
```

Exclui o próprio usuário que pergunta e usuários inativos (`is_active = false`). Ordenado
por `name ASC`. Sem paginação, sem busca — o laboratório é pequeno o bastante para uma
lista só.

**Erros:** `FORBIDDEN` (403, `platform_operator`)

### POST /internal-chat/dms

Abre a DM com outro usuário do tenant — **cria na primeira vez, reaproveita nas
seguintes** (get-or-create idempotente, D-101, mesmo padrão de
`POST /settings/channels/whatsapp/connect`).

**Request:**
```json
{ "userId": "uuid" }
```

**Response (200):** o `Channel` (mesmo shape de `GET /internal-chat/channels`, sem
envelope), com `kind: "dm"` e `otherUserId`/`otherUserName` já preenchidos.

**Erros:**
- `VALIDATION_ERROR` (400 — `userId` não-uuid, ou igual ao próprio usuário do contexto:
  não é possível abrir DM consigo mesmo)
- `NOT_FOUND` (404 — `userId` inexistente, inativo, **ou de outro tenant**)
- `FORBIDDEN` (403, `platform_operator`)

---

## 4. Exam Catalog

Shapes em `shared/types/exam.types.ts`. Onda 7 acrescenta TUSS/AMB, material, sinônimos e
`source` ao catálogo, e o preço por convênio (`shared/types/insurance.types.ts`, SCHEMA.md
§19) — ver D-081/D-082/D-083 em `docs/DECISIONS.md`.

### GET /exams
Listar catálogo de exames do laboratório.

**Query Params:**
```
?active=true                 // omitido = ativos e inativos
?category=hemograma          // sem sensibilidade a caixa nem a acento
?search=glicose              // casa NOME, CÓDIGO e SINÔNIMO, sem caixa nem acento (Onda 7)
?page=1&limit=50             // default page=1, limit=20, limite máximo 100
?sortBy=name&order=asc       // sortBy: name|code|category|pricePrivate|priceInsurance|createdAt|updatedAt
?insuranceId=uuid            // Onda 7: acrescenta effectivePrice/priceSource a cada item
```

**Response (200), sem `?insuranceId=`:**
```json
{
  "exams": [
    {
      "id": "uuid",
      "name": "Hemograma completo",
      "code": "HC",
      "description": "Análise completa do sangue",
      "preparation": "Jejum de 8 horas",
      "turnaroundHours": 24,
      "pricePrivate": 89.90,
      "priceInsurance": 75.00,
      "category": "hemograma",
      "isActive": true,
      "tussCode": "40304361",
      "ambCode": null,
      "material": "Sangue — tubo tampa roxa (EDTA)",
      "source": "manual",
      "synonyms": ["sangue completo", "exame de sangue", "hemograma com plaquetas", "HMG", "CBC"],
      "createdAt": "2026-08-23T14:30:00.000Z",
      "updatedAt": "2026-08-23T14:30:00.000Z"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 150,
    "totalPages": 8
  }
}
```

**Response (200), com `?insuranceId=<uuid>`** — cada item ganha `effectivePrice` e
`priceSource` (aditivo, backward compatible; sem o parâmetro os dois campos não aparecem):
```json
{
  "exams": [
    {
      "id": "uuid",
      "name": "Hemograma completo",
      "code": "HC",
      "pricePrivate": 89.90,
      "priceInsurance": 75.00,
      "tussCode": "40304361",
      "ambCode": null,
      "material": "Sangue — tubo tampa roxa (EDTA)",
      "source": "manual",
      "synonyms": ["sangue completo", "exame de sangue"],
      "isActive": true,
      "createdAt": "2026-08-23T14:30:00.000Z",
      "updatedAt": "2026-08-23T14:30:00.000Z",
      "effectivePrice": 72.50,
      "priceSource": "insurance"
    },
    {
      "id": "uuid",
      "name": "Vitamina D 25-OH",
      "code": "VITD",
      "pricePrivate": 120.00,
      "priceInsurance": 95.00,
      "tussCode": "40302830",
      "ambCode": null,
      "material": "Sangue — tubo tampa amarela (gel separador)",
      "source": "manual",
      "synonyms": [],
      "isActive": true,
      "createdAt": "2026-08-23T14:30:00.000Z",
      "updatedAt": "2026-08-23T14:30:00.000Z",
      "effectivePrice": 120.00,
      "priceSource": "private"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 150, "totalPages": 8 }
}
```

O segundo item não tem linha em `exam_prices` para o convênio pedido — cai no `pricePrivate`
(fallback nunca bloqueia, decisão 4 do spec) e `priceSource: "private"` marca a origem para a
UI exibir o badge "particular".

`pagination` é o mesmo `PaginationMeta` de toda listagem (D-009). Não existe
`DELETE /exams/:id`: desativar é `PATCH /exams/:id { "isActive": false }`, porque propostas
históricas referenciam o exame (D-004).

A chave de cache da listagem (`exams:<tenantId>:list:<filtros>`) incorpora `insuranceId`;
mutação de `exam_prices` (via `upsertPrices`) invalida o mesmo prefixo `exams:<tenantId>:` que
mutação de `exam_catalog` já invalida. Mutação de `insurances` **não** invalida esse prefixo:
`effectivePrice` deriva só de `exam_prices` e de `exam_catalog.price_private` — o estado
(`isActive`) do convênio não entra no cálculo da listagem, só no caminho de escrita de
`upsertPrices` (que recusa `insuranceId` inativo). Fazer `InsuranceService` invalidar o
catálogo seria invalidação sem efeito.

**Dois consumidores, dois usos das MESMAS chaves — o contrato não muda para nenhum** (D-080):
`/catalog` é tabela e TROCA de página (`?page=2` na URL); o seletor de `/budget/new` ACUMULA
páginas (`page=1,2,3…&active=true`) e usa `?search=` como recorte principal. `search` casa nome e
código no banco, sobre o catálogo inteiro — nunca sobre as linhas já carregadas pelo cliente. É a
combinação que torna todo exame ativo alcançável na tela de orçamento; antes dela a tela pedia uma
página só e o resto do catálogo era invisível.

### POST /exams (attendant/manager/admin — CRMLAB-78, D-248)
Criar novo exame no catálogo.

**Request:**
```json
{
  "name": "Novo Exame",
  "code": "NE",
  "description": "...",
  "preparation": "...",
  "turnaroundHours": 24,
  "pricePrivate": 100.00,
  "priceInsurance": 80.00,
  "category": "hemograma",
  "tussCode": "40304361",
  "ambCode": null,
  "material": "Sangue — tubo tampa roxa (EDTA)",
  "synonyms": ["sinônimo 1", "sinônimo 2"]
}
```

`tussCode`, `ambCode`, `material` e `synonyms` são opcionais; ausentes ⇒ `null`/`[]`. Código
não confirmado é **`null`**, nunca inventado (D-081) — a tela também não inventa: campo vazio
grava `null`. `synonyms` é gravado na tabela filha `exam_synonyms` na mesma transação do POST.

**Response (201):**
```json
{
  "id": "uuid",
  "name": "Novo Exame",
  "code": "NE",
  "tussCode": "40304361",
  "ambCode": null,
  "material": "Sangue — tubo tampa roxa (EDTA)",
  "source": "manual",
  "synonyms": ["sinônimo 1", "sinônimo 2"],
  ...
}
```

### PATCH /exams/:id (attendant/manager/admin — CRMLAB-78, D-248)
Atualizar exame.

**Request:**
```json
{
  "pricePrivate": 110.00,
  "priceInsurance": 90.00,
  "material": "Sangue — tubo tampa amarela (gel separador)",
  "synonyms": ["sinônimo novo"],
  "isActive": false
}
```

Enviar `synonyms` **substitui o conjunto inteiro** (semântica de PUT sobre a coleção filha,
regravado na mesma transação do PATCH); omitir preserva os sinônimos atuais.

**Response (200):**
```json
{
  "id": "uuid",
  "pricePrivate": 110.00,
  "priceInsurance": 90.00,
  "material": "Sangue — tubo tampa amarela (gel separador)",
  "synonyms": ["sinônimo novo"],
  "isActive": false
}
```

### GET /exams/:id/prices
Preço do exame por convênio (todos do tenant).

**Response (200):**
```json
{
  "prices": [
    { "insuranceId": "8f2a1c4b-6d39-4f70-9a12-5c8e3b7d1f06", "price": 72.50 },
    { "insuranceId": "b1e2a1c4-6d39-4f70-9a12-5c8e3b7d1f07", "price": 68.00 }
  ]
}
```
Uma linha por convênio **cadastrado** para este exame — convênio sem preço definido para ele
simplesmente não aparece (é o caso que cai em `priceSource: "private"` no orçamento).

**Erros:** `NOT_FOUND` (exame inexistente ou de outro tenant)

### PUT /exams/:id/prices (attendant/manager/admin — CRMLAB-78, D-248)
Upsert em lote. **Semântica de PUT — estado completo**: linha ausente do corpo é **removida**.
Auditado (`update_exam_prices`).

**Request:**
```json
{
  "prices": [
    { "insuranceId": "8f2a1c4b-6d39-4f70-9a12-5c8e3b7d1f06", "price": 72.50 },
    { "insuranceId": "b1e2a1c4-6d39-4f70-9a12-5c8e3b7d1f07", "price": 68.00 }
  ]
}
```

**Response (200):** o mesmo shape do `GET` — o estado completo depois da escrita.
```json
{
  "prices": [
    { "insuranceId": "8f2a1c4b-6d39-4f70-9a12-5c8e3b7d1f06", "price": 72.50 },
    { "insuranceId": "b1e2a1c4-6d39-4f70-9a12-5c8e3b7d1f07", "price": 68.00 }
  ]
}
```

**Validações:** `price >= 0`; `insuranceId` precisa existir e estar ativo no tenant, senão
`VALIDATION_ERROR` (`details.fields["prices.<insuranceId>"]`); `insuranceId` repetido no array
→ `VALIDATION_ERROR`.

**Erros:** `NOT_FOUND` (exame de outro tenant), `VALIDATION_ERROR` (400, `details.fields`),
`FORBIDDEN` (403, `details.requiredRoles: ["manager","admin"]`)

### Importação do catálogo por CSV (admin apenas — CRMLAB-23, D-177/D-178)

Dois endpoints, **o mesmo corpo**: o cliente lê o arquivo, manda para a pré-visualização,
mostra o resultado e, se o usuário confirmar, manda **o mesmo arquivo de novo** para gravar. O
servidor não guarda estado entre as duas chamadas — a confirmação revalida tudo do zero (o
catálogo pode ter mudado entre um passo e outro). Shapes em `shared/types/exam.types.ts`.

**Só `admin`** (403 `FORBIDDEN`, `details.requiredRoles: ["admin"]` para gestor e atendente —
a rota recusa e o service confere de novo). O botão só aparece para admin, mas a regra é do
servidor. Tudo dentro de `db.withTenant` (RLS): código igual em outro laboratório é outro
exame e nunca é tocado.

**Request (os dois endpoints):**
```json
{
  "fileName": "catalogo.csv",
  "contentBase64": "bm9tZTtjb2RpZ287cHJlY29fY29udmVuaW87cHJlY29fcGFydGljdWxhcgo..."
}
```

**Formato do arquivo:**
- Texto **UTF-8**, com ou sem BOM. Arquivo que não é UTF-8 válido (ex.: "CSV (separado por
  vírgulas)" do Excel no Windows, que sai em Windows-1252) → `invalid_encoding` — a tela
  orienta a salvar como "CSV UTF-8". Arquivo com byte NUL (UTF-16 sem BOM, binário) também é
  `invalid_encoding`.
- Separador **`;` ou `,`**, detectado pelo cabeçalho (o que aparecer mais fora de aspas; empate
  → `;`, o padrão do Excel em pt-BR). Campo com o separador, aspas ou quebra de linha vai entre
  aspas duplas (`"a;b"`, `"diz ""oi"""`), padrão RFC 4180.
- **Cabeçalho** na primeira linha, casado sem caixa e sem acento (`Código` = `codigo`; espaços e
  pontuação viram `_`, então `Prazo (horas)` = `prazo_horas`). Colunas:

| Coluna | Campo | Obrigatória | Regra |
|--------|-------|-------------|-------|
| `nome` | `name` | sim | 1..255 caracteres |
| `codigo` | `code` | sim | 1..50 caracteres; chave de "já existe" (exato, depois de `trim`) |
| `categoria` | `category` | não | até 100 |
| `descricao` | `description` | não | até 4000 |
| `preparo` | `preparation` | não | até 4000 |
| `prazo_horas` (ou `prazo`) | `turnaroundHours` | não | inteiro 1..100000 |
| `preco_convenio` | `priceInsurance` | sim | ≥ 0, até 2 casas |
| `preco_particular` | `pricePrivate` | sim | ≥ 0, até 2 casas |

  Coluna desconhecida é ignorada. Coluna obrigatória ausente → `missing_column`; coluna
  repetida → `duplicate_column`.
- **Preço** aceita `1.234,56`, `1234,56`, `1234.56`, `1234` e prefixo `R$`. Com ponto **e**
  vírgula, o último é o decimal. Mais de 2 casas decimais é erro da linha — é assim que
  `1.234` (ambíguo: mil duzentos e trinta e quatro ou um vírgula dois três quatro?) é recusado
  em vez de adivinhado.
- Linha totalmente em branco é pulada. Código repetido **dentro do arquivo** é erro nas duas
  linhas (ou mais) que o repetem.
- **Limites:** 2 MiB decodificado (`EXAM_IMPORT_MAX_BYTES`, 413 `MEDIA_TOO_LARGE` com
  `details: { byteSize, max }`) e 5000 linhas de dado (`EXAM_IMPORT_MAX_ROWS`, `too_many_rows`).
  `errors` lista no máximo 1000 itens (`EXAM_IMPORT_MAX_ERRORS`, `errorsTruncated: true`);
  `errorCount` é sempre exato.

**Inserir ou atualizar** (D-177): código que já existe no laboratório **atualiza** o exame;
código novo **cria** (ativo, `source: "manual"`). Na atualização, `nome` e os dois preços são
sempre regravados; célula **vazia** de coluna opcional **preserva** o valor atual (planilha
parcial não apaga descrição/preparo de ninguém — para limpar um campo, use o modal). A
importação **não** muda `isActive`, `tussCode`, `ambCode`, `material`, sinônimos, preço por
convênio (`exam_prices`) nem pacotes: tudo isso fica fora do escopo do CSV.

#### POST /exams/import/preview
Lê e valida o arquivo e classifica cada linha. **Não grava nada** (nem audit log).

**Response (200):** `ExamImportPreview`
```json
{
  "fileName": "catalogo.csv",
  "totalRows": 3,
  "createCount": 1,
  "updateCount": 1,
  "errorCount": 1,
  "errors": [
    { "line": 4, "column": "preco_particular", "message": "Preço inválido: \"abc\"" }
  ],
  "errorsTruncated": false,
  "rows": [
    { "line": 2, "action": "update", "code": "HC", "name": "Hemograma completo",
      "category": "Hematologia", "turnaroundHours": 24, "pricePrivate": 89.90, "priceInsurance": 75.00 },
    { "line": 3, "action": "create", "code": "VITD", "name": "Vitamina D",
      "category": null, "turnaroundHours": null, "pricePrivate": 1234.56, "priceInsurance": 95.00 }
  ]
}
```
`line` é o número da linha na planilha (cabeçalho = 1). `column: null` = erro da linha inteira
(ex.: código repetido no arquivo). `rows` traz só as linhas válidas. Dinheiro é número decimal
(regra 9).

**Erros:** `VALIDATION_ERROR` (400) com `details.reason` ∈ `invalid_encoding | malformed |
empty | missing_column | duplicate_column | too_many_rows` (`missing_column`/`duplicate_column`
trazem `details.columns: string[]`; `too_many_rows` traz `details: { rows, max }`) ou com
`details.fields` (corpo fora do shape); `MEDIA_TOO_LARGE` (413); `FORBIDDEN` (403).
`malformed` = aspas abertas e nunca fechadas.

#### POST /exams/import
Confirma: revalida o arquivo e grava **tudo ou nada**, numa única transação do tenant. Se
qualquer linha tiver erro, nada é gravado.

**Response (200):** `ExamImportResult`
```json
{ "fileName": "catalogo.csv", "totalRows": 2, "created": 1, "updated": 1 }
```

Gera audit log `import_exam_catalog` (`entityType: "exam_catalog"`, `entityId` = tenant,
`newValues: { fileName, totalRows, created, updated }`) e invalida o cache `exams:<tenantId>:`.

**Erros:** os mesmos do preview, mais `VALIDATION_ERROR` com `details.reason: "invalid_rows"`,
`details.errorCount` e `details.errors` (mesmo shape de `ExamImportPreview.errors`) quando
alguma linha é inválida — nada foi gravado.

---

## 4b. Exam Packages (Pacotes de Exames — CRMLAB-10, D-130)

Shapes em `shared/types/exam-package.types.ts`, SCHEMA.md §28-30. Cadastro de pacotes (combos)
dentro da mesma tela de Cadastro de Exames (`/catalog`), aba "Pacotes" — **não** é o modo
"Pacotes" da tela de Novo Orçamento (bug CRMLAB-13, backlog separado; ver nota em SCHEMA.md §30
sobre como as duas telas se relacionam). Mesmo padrão de ativo/inativo do §4 (D-004): não existe
`DELETE`.

### GET /exam-packages
Listar pacotes do laboratório. Qualquer papel autenticado do tenant.

**Query Params:**
```
?active=true                 // omitido = ativos e inativos
?search=checkup               // casa nome do pacote, sem caixa nem acento
?page=1&limit=50             // default page=1, limit=20, máximo 100
?sortBy=name&order=asc       // sortBy: name|discountPercent|createdAt|updatedAt
?insuranceId=uuid            // acrescenta effectivePrice/priceSource a cada item (aditivo)
```

**Response (200):**
```json
{
  "packages": [
    {
      "id": "uuid",
      "name": "Check-up Cardiológico",
      "discountPercent": 10,
      "items": [
        { "examId": "uuid", "examName": "Hemograma completo", "examCode": "HC", "pricePrivate": 89.90 },
        { "examId": "uuid", "examName": "Colesterol total", "examCode": "COL", "pricePrivate": 45.00 }
      ],
      "pricePrivate": 121.41,
      "isActive": true,
      "createdAt": "2026-09-13T15:00:00.000Z",
      "updatedAt": "2026-09-13T15:00:00.000Z"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 3, "totalPages": 1 }
}
```

`pricePrivate` é **sempre calculado** — soma de `items[].pricePrivate` menos `discountPercent`%
(`calculatePackagePrivatePrice`, `@crm-lab/shared`, mesma função no backend e no frontend),
**nunca** um valor digitado ou gravado. Com `?insuranceId=`, cada pacote ganha `effectivePrice` e
`priceSource` (`"insurance"` quando há linha em `exam_package_prices` para o convênio,
`"private"` no fallback) — mesmo mecanismo do §4, mas a tabela de override é do PACOTE
(`exam_package_prices`), não a soma dos overrides de cada exame.

### POST /exam-packages (attendant/manager/admin — CRMLAB-78, D-248)
Criar novo pacote.

**Request:**
```json
{
  "name": "Check-up Cardiológico",
  "examIds": ["uuid-1", "uuid-2"],
  "discountPercent": 10
}
```

`examIds`: mínimo 1, precisam existir e estar **ativos** no tenant — senão `VALIDATION_ERROR`
(`details.fields.examIds`). `name` único por tenant (mesma regra de `exam_catalog.name`) →
`CONFLICT` em duplicata.

**Response (201):** mesmo shape de um item de `GET /exam-packages` (sem `?insuranceId=`).

### PATCH /exam-packages/:id (attendant/manager/admin — CRMLAB-78, D-248)
Atualizar pacote. Todos os campos opcionais (PATCH parcial); `examIds`, quando presente,
**substitui o conjunto inteiro** de exames incluídos (semântica de PUT sobre a coleção filha,
igual a `synonyms` no §4).

**Request:**
```json
{ "discountPercent": 15, "isActive": false }
```

**Response (200):** mesmo shape do `GET`. Não existe `DELETE`: desativar é
`{ "isActive": false }` — histórico (propostas que já expandiram o pacote em itens) não
referencia o pacote diretamente, mas o cadastro segue a mesma convenção do catálogo (D-004).

**Erros:** `NOT_FOUND` (pacote de outro tenant), `VALIDATION_ERROR` (400, `details.fields`),
`CONFLICT` (`name` duplicado), `FORBIDDEN` (403, `details.requiredRoles: ["manager","admin"]`)

### GET /exam-packages/:id/prices
Preço do pacote por convênio (todos os cadastrados para ele). Qualquer papel autenticado.

**Response (200):**
```json
{ "prices": [{ "insuranceId": "8f2a1c4b-6d39-4f70-9a12-5c8e3b7d1f06", "price": 99.90 }] }
```

### PUT /exam-packages/:id/prices (attendant/manager/admin — CRMLAB-78, D-248)
Upsert em lote — **semântica de PUT**: linha ausente do corpo é removida. Mesmo contrato do
`PUT /exams/:id/prices` (§4), aplicado a `exam_package_prices`.

**Request/Response:** mesmo shape do `GET`.

**Validações:** `price >= 0`; `insuranceId` precisa existir e estar ativo no tenant, senão
`VALIDATION_ERROR` (`details.fields["prices.<insuranceId>"]`).

**Erros:** `NOT_FOUND` (pacote de outro tenant), `VALIDATION_ERROR`, `FORBIDDEN`

---

## 5. Analytics & Reports

**Dinheiro é NÚMERO nestes endpoints** (`15000`, `2666.67`), nunca string formatada.
A versão anterior deste documento mostrava `"R$ 15.000,00"` nos exemplos; isso contraria
`FRONTEND_BACKEND.md` ("Datas e Dinheiro") e os tipos de `@crm-lab/shared`, que já são
`number`. Corrigido — ver **D-018** em `docs/DECISIONS.md`. A formatação pt-BR é do
frontend (`MoneyDisplay`).

**As duas janelas de tempo** (D-020) — um relatório de período responde a duas perguntas
diferentes, e elas não usam a mesma data:

| Métrica | Janela |
|---------|--------|
| `funnel.*`, `conversionRate`, `lossReasons` | propostas **criadas** no período (`createdAt`) |
| `revenue`, `averageTicket`, `topPerformers` | propostas **ganhas** no período (`closedAt`) |

Uma proposta criada em julho e ganha em agosto entra na receita de agosto e no funil de
julho. Todos os números derivam da tabela `proposals` (BUSINESS_RULES.md §5).

**Escopo por perfil:** atendente recebe apenas as próprias métricas, com `partial: true`;
gestor e admin recebem as do time (`partial: false`). O escopo sai do papel no token — nunca
de parâmetro da query. `platform_operator` recebe `403 FORBIDDEN`.

**Cache:** 5 min por `(tenantId, escopo do usuário, relatório, período)`.

### GET /analytics/conversion
Dashboard de conversão (funil).

**Query Params:**
```
?startDate=2026-08-01&endDate=2026-08-31   # ISO YYYY-MM-DD, endDate INCLUSIVO, UTC
?groupBy=daily|weekly|monthly              # aceito; série temporal ainda não exposta
```
Sem datas: últimos 30 dias terminando hoje (UTC). Formato inválido, data inexistente ou
`startDate > endDate` → `400 VALIDATION_ERROR` com `details.fields`.

**Response (200):**
```json
{
  "period": { "startDate": "2026-08-01", "endDate": "2026-08-31" },
  "funnel": {
    "novoContato": 500,
    "orcamentoEnviado": 350,
    "followUp": 200,
    "negociacao": 100,
    "ganho": 50,
    "perdido": 50,
    "conversionRate": 10.0
  },
  "lossReasons": {
    "preco": 20,
    "silencio": 15,
    "exame_indisponivel": 10,
    "prazo": 5,
    "horario_atendimento": 3,
    "outro": 0
  },
  "revenue": 90000,
  "averageTicket": 1800,
  "topPerformers": [
    { "userId": "uuid", "name": "Maria Silva", "conversions": 15, "revenue": 15000 }
  ],
  "partial": false,
  "realized": { "wonFromLis": 12, "paidCount": 30, "paidValue": 5400.00 }
}
```
**`realized` (CRMLAB-52, D-119 item 9):** o que o LIS confirma, separado do que a atendente
marcou. `wonFromLis` conta as propostas levadas a `ganho` pela conciliação com `closedAt` no
período. `paidCount`/`paidValue` contam as propostas com `lis_paid_on` no período (janela de
**pagamento**, BUSINESS_RULES.md §11.7). Sempre presente, com zeros quando não houve nada. Segue
o mesmo recorte de `partial`: a atendente vê só as próprias propostas.

`lossReasons` traz **sempre as 6 chaves** de `LOSS_REASONS` (D-268), com `0` onde não houve perda —
o gráfico do frontend não pode ficar com buracos. `conversionRate` = ganhos / total criadas
no período, em pontos percentuais. `averageTicket` = `revenue / count(ganhas)`, e é `0` (não
`NaN`) quando não houve ganho.

### GET /analytics/pipeline
Estado atual do pipeline (sem janela de tempo).

**Response (200):**
```json
{
  "byStatus": {
    "novo_contato":      { "count": 50, "value": 90000 },
    "orcamento_enviado": { "count": 35, "value": 63000 },
    "follow_up":         { "count": 20, "value": 36000 },
    "negociacao":        { "count": 10, "value": 18000 },
    "ganho":             { "count": 40, "value": 72000 },
    "perdido":           { "count": 12, "value": 21600 }
  },
  "totalValue": 207000,
  "averageTicket": 1800,
  "openCount": 115,
  "oldestProposal": { "id": "uuid", "daysOpen": 15, "status": "follow_up" }
}
```
`byStatus` traz sempre os **6** estágios, zerados inclusive. `totalValue`, `averageTicket` e
`openCount` cobrem o que está **em aberto** (os 4 estágios não terminais) — é isso que
"pipeline" significa; ganho e perdido continuam visíveis em `byStatus`. `oldestProposal` é
`null` quando não há nenhuma proposta aberta.

### GET /analytics/team
Desempenho por atendente — **gestor/admin apenas** (atendente → `403 FORBIDDEN` com
`details.requiredRoles: ["manager","admin"]`).

**Query Params:** iguais aos de `/analytics/conversion`.

**Response (200):**
```json
{
  "period": { "startDate": "2026-08-01", "endDate": "2026-08-31" },
  "members": [
    {
      "userId": "uuid",
      "name": "Maria Silva",
      "created": 6,
      "won": 2,
      "lost": 1,
      "conversionRate": 33.33,
      "revenue": 7000,
      "averageTicket": 3500
    }
  ],
  "totals": {
    "created": 10, "won": 3, "lost": 2,
    "conversionRate": 30, "revenue": 9000, "averageTicket": 3000
  }
}
```
Usuário sem movimento no período aparece zerado, não some da tabela.

### GET /analytics/response-time
Tempo de resposta do WhatsApp (CRMLAB-83, **D-257**) — **gestor/admin apenas** (atendente →
`403 FORBIDDEN` com `details.requiredRoles: ["manager","admin"]`). Tipos em
`shared/types/response-time.types.ts`. **Sem cache** no servidor.

**Query Params:** `startDate`, `endDate` (`YYYY-MM-DD`, **datas locais do fuso do expediente**).
Ausentes → últimos 30 dias. Período maior que **93 dias** (`RESPONSE_TIME_MAX_PERIOD_DAYS`) ou
invertido → `400 VALIDATION_ERROR` em `details.fields.endDate`.

**Regra da medida:** um BLOCO é uma sequência de mensagens do paciente; a espera vai da PRIMEIRA
do bloco até a próxima resposta humana (`sender_type = 'agent'`, `automation` nulo — CRM ou
celular). Automática e de sistema não contam. O encerramento ("Atendimento encerrado por X") fecha
o bloco sem resposta. Os minutos são **úteis** (expediente de `business_hours`, sem feriados),
com 1 casa decimal. O bloco é do dia local em que começou.

**Response (200):**
```json
{
  "period": { "startDate": "2026-09-01", "endDate": "2026-09-30" },
  "timezone": "America/Sao_Paulo",
  "total": {
    "answered": 3, "averageMinutes": 11, "medianMinutes": 10,
    "buckets": { "upTo5": 1, "upTo15": 1, "upTo60": 1, "over60": 0 },
    "firstResponse": { "answered": 2, "averageMinutes": 15, "medianMinutes": 15 },
    "unanswered": { "waiting": 2, "closed": 1, "conversations": 3 },
    "daily": [
      { "date": "2026-09-01", "answered": 3, "averageMinutes": 11, "medianMinutes": 10, "unanswered": 3 }
    ]
  },
  "responders": [
    {
      "responderId": "uuid", "name": "Ana", "kind": "user",
      "answered": 2, "averageMinutes": 6.5, "medianMinutes": 6.5,
      "buckets": { "upTo5": 1, "upTo15": 1, "upTo60": 0, "over60": 0 },
      "firstResponse": { "answered": 1, "averageMinutes": 10, "medianMinutes": 10 },
      "daily": [{ "date": "2026-09-01", "answered": 2, "averageMinutes": 6.5, "medianMinutes": 6.5 }]
    },
    {
      "responderId": "phone", "name": "Celular", "kind": "phone",
      "answered": 1, "averageMinutes": 20, "medianMinutes": 20,
      "buckets": { "upTo5": 0, "upTo15": 0, "upTo60": 1, "over60": 0 },
      "firstResponse": { "answered": 1, "averageMinutes": 20, "medianMinutes": 20 },
      "daily": [{ "date": "2026-09-01", "answered": 1, "averageMinutes": 20, "medianMinutes": 20 }]
    }
  ]
}
```
- `answered` = blocos respondidos; sem nenhum, média e mediana são `null`.
- Faixas inclusivas em minutos inteiros: `upTo5` 0–5, `upTo15` 6–15, `upTo60` 16–60, `over60` 61+.
- `firstResponse` = só os blocos que abrem o atendimento (1º da conversa ou 1º depois de encerrar).
- `responders`: quem respondeu (mediana menor primeiro). A resposta do celular é a linha
  `responderId: "phone"`, `name: "Celular"`. Bloco sem resposta só entra em `total.unanswered`.
- `daily`: todos os dias do período, em ordem, inclusive os zerados.

### GET /analytics/reminders
Lembretes de contato por atendente (CRMLAB-103, **D-279**) — **gestor/admin apenas** (atendente →
`403 FORBIDDEN` com `details.requiredRoles: ["manager","admin"]`). Tipos em
`shared/types/proposal-reminder.types.ts` (`ProposalReminderReport`). **Sem cache** no servidor.

**Query Params:** `startDate`, `endDate` (`YYYY-MM-DD`, **datas locais do fuso do expediente**, a
mesma convenção de `/analytics/response-time`). Ausentes → últimos 30 dias. Invertido →
`400 VALIDATION_ERROR` em `details.fields.endDate`. Sem teto de dias.

**Regras:**
- **Atribuição:** à **responsável pela proposta** (`proposals.created_by`, a de `isCardOwner`),
  não a quem resolveu. Proposta sem responsável (cartão do Bitlab na fila comum) → linha
  `userId: null`, `name: "Sem responsável"`.
- `overdueOpen` = lembretes **abertos e vencidos agora** (`dueDate ≤ today`, dia de Brasília —
  `isReminderDue`). Foto do momento: **não depende do período**.
- `won`, `lost`, `rescheduled`, `autoClosed` = lembretes **resolvidos no período**
  (`resolved_at`) com esse desfecho; `resolved` = a soma.
- Linhas: todo usuário **ativo** do laboratório (zerado se não tem número); inativo e
  "Sem responsável" só quando têm algum número. Ordem: mais vencidos, mais resolvidos, nome.

**Response (200):**
```json
{
  "period": { "startDate": "2026-09-01", "endDate": "2026-09-30" },
  "timezone": "America/Sao_Paulo",
  "today": "2026-09-20",
  "rows": [
    { "userId": "uuid", "name": "Ana", "overdueOpen": 3, "won": 2, "lost": 1,
      "rescheduled": 4, "autoClosed": 0, "resolved": 7 },
    { "userId": null, "name": "Sem responsável", "overdueOpen": 1, "won": 0, "lost": 0,
      "rescheduled": 0, "autoClosed": 2, "resolved": 2 }
  ],
  "total": { "overdueOpen": 4, "won": 2, "lost": 1, "rescheduled": 4, "autoClosed": 2, "resolved": 9 }
}
```

---

## 5b. Platform Console (`platform_operator` apenas)

Console isolado (PAGES.md §11). Estas são as **únicas** rotas que cruzam tenants, e a
contrapartida vale nos dois sentidos:

- todas exigem `requireRoles('platform_operator')` → qualquer outro papel recebe `403 FORBIDDEN`
  com `details.requiredRoles: ["platform_operator"]`;
- o operador **não tem caminho** para `/conversations`, `/proposals`, `/internal-chat`,
  `/themes`, `/users`, `/audit`, `/exams` nem `/analytics` — todas respondem `403` para
  ele. Isolamento é requisito, não configuração.

O `403` chega por dois caminhos, com `details.requiredRoles` diferente:
`denyPlatformOperator()` responde `{ requiredRoles: ["attendant", "representative", "manager", "admin"] }`;
nas rotas que já exigem papel elevado (`PATCH /proposals/:id/approve` e `/reject`,
`POST /exams`, `PATCH /exams/:id`) quem barra é o próprio `requireRoles`, e o
`details.requiredRoles` é `["manager", "admin"]`. O frontend faz switch no `code`, não
no `details` — mas quem escreve teste precisa saber qual dos dois vai ver.

Nenhuma resposta desta seção carrega dado clínico ou de conversa: sem nome/telefone/e-mail de
paciente, sem conteúdo de mensagem, sem canal interno e sem valor de proposta. Contagem
agregada (`userCount`, `proposalCount`, `messagesUsed`) é o limite — número sem sujeito.

### Entitlement por plano (Onda 9 — D-086/D-087)

A partir da migração `010_plans_basic_plus.sql`, `subscription_plan` só aceita dois valores:
`basic` e `plus` (substituem `starter`/`pro`/`enterprise` — D-086). `plus` é superconjunto de
`basic`: todo tenant `plus` enxerga tudo que um `basic` enxerga, mais o que a tabela abaixo lista
na coluna `plus`.

O plano viaja **dentro do JWT** (`JwtPayload.plan`) — nunca em header, query ou body do cliente —
e é copiado para `TenantContext.plan` por `requireAuth`. Um access token emitido **antes** desta
onda não carrega `plan`; `requirePlan` trata a ausência como `basic` (nunca como `plus`), então um
deploy em andamento nunca abre uma rota `plus` por engano.

`requirePlan('plus')`, usado ao lado de `requireRoles(...)` nos routers que exigem o plano
superior, falha com **`403 PLAN_REQUIRED`** e `details: { requiredPlan: "plus", currentPlan }`
(API_ERRORS.md). Diferente de `FORBIDDEN`: o papel do usuário pode estar correto — é o **plano do
tenant** que não cobre a rota.

| Plano mínimo | Backend (routers) | Frontend (rotas) |
|---|---|---|
| **basic** | `/auth`, `/users`, `/themes`, `/audit`, `/exams`, `/insurances`, `/platform` | `/catalog` (sem preço), `/settings/users`, `/settings/theme`, `/settings/insurances` |
| **plus** | `/conversations`, `/patients`, `/proposals`, `/internal-chat`, `/quick-replies`, `/media`, `/settings/channels`, `/operations`, `/analytics` | `/attendance`, `/patients/:id`, `/budget/new`, `/proposals`, `/analytics`, `/internal-chat`, `/quick-replies`, `/decisions`, `/settings/channels`, `/settings/operation` |

`/webhooks/*` é caso à parte: **público** (autenticado por HMAC, não por `plan`/`role`). Tenant
`basic` continua respondendo `200` ao gateway (nunca falha o webhook do provedor), mas a mensagem
recebida **não é processada** — `basic` não tem `/conversations`.

Rotas ainda não implementadas nesta onda (`/lis-imports`, `/lis-budgets`, `/sales`, `/attendants`,
`/settings/commissions`, `/reports/executive` no backend; `/results`, `/reconciliation`,
`/active-search`, `/sales`, `/settings/attendants`, `/settings/commissions` no frontend) entram no
mesmo quadro na Onda 10/11 — o quadro acima já reserva o lugar delas em `basic`.

### GET /platform/tenants

**Query Params:** `?page=1&limit=20&search=vida&isActive=true&plan=basic|plus`

`limit` máx. 100 (default 20). `search` casa **nome ou slug** (`ILIKE %termo%`, máx. 255).
`isActive` só aceita `"true"`/`"false"`. Ordenação fixa `created_at DESC, name ASC`.
O shape da query é `ListTenantsQuery` (`shared/types/platform.types.ts`) — **fonte única**:
backend e frontend importam de lá, nenhum dos dois redeclara os filtros localmente.
`subscriptionUntil` é `IsoDate` (`YYYY-MM-DD`, sem hora) e é anulável.

**Response (200):**
```json
{
  "tenants": [
    {
      "id": "uuid",
      "name": "Laboratório Vida",
      "slug": "lab-vida",
      "isActive": true,
      "subscriptionPlan": "pro",
      "subscriptionUntil": "2026-12-31",
      "userCount": 8,
      "createdAt": "2026-01-10T12:00:00.000Z"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 3, "totalPages": 1 }
}
```

### POST /platform/tenants
Onboarding (WORKFLOWS.md §7). Cria, em **uma única transação**: tenant + tema padrão
(Terracota & Sálvia) + canais `Geral` e `Avisos gerais` + usuário admin inicial. Se qualquer
passo falhar, nada é gravado e o `slug` continua livre.

**Request:**
```json
{
  "name": "Laboratório Vida",
  "slug": "lab-vida",
  "plan": "pro",
  "adminEmail": "admin@labvida.com.br",
  "adminName": "Admin Vida",
  "adminPassword": "senha-super-segura"
}
```
`slug` é canonizado (minúsculo, `a-z0-9-`) antes de decidir duplicidade; depois de
canonizado precisa ter ao menos 2 caracteres. `name` e `adminName`: 2..255.
`adminEmail`: e-mail válido, máx. 255. `adminPassword`: 8..200 caracteres. Campo
desconhecido no corpo é recusado (schema `strict`). O admin inicial nasce com a alçada
padrão do papel `admin` (`DEFAULT_DISCOUNT_LIMIT.admin`).

O tema criado é o `DEFAULT_THEME` (preset `terracota`, `fontId: "figtree"`,
`radiusId: "suave"`) com `brandName` já preenchido com o **nome do laboratório** —
não `null`, ao contrário de um tenant que nunca passou pelo onboarding.

**Response (201):** `TenantSummary` **cru** (D-070) — o mesmo shape de
`GET /platform/tenants`, tipado como `CreateTenantResponse` (alias de `TenantSummary`) em
`shared/types/platform.types.ts`. Sem envelope `{ "tenant": ... }`.
`slug` já existente → `409 CONFLICT` com `details: { field: "slug", slug }`. DTO
inválido → `400 VALIDATION_ERROR` com `details.fields`.

### GET /platform/billing
Assinaturas & Uso. Mensalidade = plano + excedente de mensagens do **mês corrente** (UTC).

**Response (200):**
```json
{
  "usage": [
    {
      "tenantId": "uuid",
      "tenantName": "Laboratório Vida",
      "plan": "pro",
      "messagesIncluded": 5000,
      "messagesUsed": 5250,
      "extraMessages": 250,
      "proposalCount": 44,
      "monthlyPrice": 824
    }
  ],
  "totals": { "mrr": 824, "tenants": 1, "messages": 5250 }
}
```
`extraMessages` é **derivado** (`max(0, messagesUsed - messagesIncluded)`), não lido de
`tenants.extra_messages` — contador materializado seria uma segunda origem para o mesmo
número (BUSINESS_RULES.md §5).

Planos e excedente, como estão no código (`PLAN_CATALOG`, `EXTRA_MESSAGE_PRICE` —
**D-019**):

| plano | `monthlyPrice` base | `messagesIncluded` |
|---|---|---|
| `starter` | 299 | 1000 |
| `pro` | 799 | 5000 |
| `enterprise` | 1999 | 20000 |

Excedente: **R$ 0,10** por mensagem. `monthlyPrice` da resposta é
`base + extraMessages × 0.10` (no exemplo: `799 + 250 × 0,10 = 824`). Dinheiro é número
decimal, nunca string formatada.

Recorte dos agregados — **não é o mesmo para os três**:
- `usage[]` lista **todos** os laboratórios, ativos ou não;
- `totals.mrr` soma o `monthlyPrice` **só dos ativos** (lab suspenso não fatura) e
  `totals.tenants` conta **só os ativos**;
- `totals.messages` soma `messagesUsed` de **todos** os laboratórios da lista,
  inclusive inativos — é volume de tráfego, não faturamento.

### GET /platform/tenants/:id

Detalhe de um laboratório (D-102). `:id` não-uuid → `400 VALIDATION_ERROR`. Tenant inexistente
(ou soft-deletado) → `404 NOT_FOUND` (mesma regra de sempre, nunca `403`).

**Response (200):** `TenantDetail` (`shared/types/platform.types.ts`) — o mesmo `TenantSummary`
de `GET /platform/tenants`, mais:

```json
{
  "id": "uuid", "name": "Laboratório Vida", "slug": "lab-vida", "isActive": true,
  "subscriptionPlan": "pro", "subscriptionUntil": "2026-12-31", "userCount": 8,
  "createdAt": "2026-01-10T12:00:00.000Z",
  "channels": [
    { "channel": "whatsapp", "isActive": true, "connectionMode": "cloud_api",
      "connectedAt": "2026-02-01T09:00:00.000Z" }
  ],
  "admins": [
    { "id": "uuid", "email": "admin@labvida.com.br" }
  ],
  "usage": {
    "activeUsers": 6, "totalUsers": 8, "lastLoginAt": "2026-09-08T18:22:00.000Z",
    "proposalsThisMonth": 44, "messagesThisMonth": 5250
  }
}
```

`channels` nunca inclui `phoneNumber`, `apiToken` ou `webhookSecret` (§6 abaixo — mesma proibição,
aqui o corte é ainda mais estreito: nem `phoneNumberId`/`phoneNumber` entram). `admins` só lista
usuários com `role: "admin"` — nunca `manager`/`attendant`, e nunca `name`. Laboratório sem canal
configurado → `channels: []`; sem admin (não deveria acontecer, onboarding sempre cria um, mas
não é impossível após edição manual) → `admins: []`.

### PATCH /platform/tenants/:id

Suspende/reativa o laboratório e/ou troca o plano (D-102). Corpo aceita `isActive` e/ou
`subscriptionPlan` — **ao menos um** dos dois, nunca os dois ausentes (`{}` → `400
VALIDATION_ERROR`). Campo desconhecido no corpo é recusado (schema `strict`).

**Request:**
```json
{ "isActive": false }
```
ou
```json
{ "subscriptionPlan": "enterprise" }
```
ou os dois juntos.

**Response (200):** `TenantSummary` cru, mesmo padrão sem envelope de `POST /platform/tenants`
(D-070).

**Erros:** `VALIDATION_ERROR` (400, corpo vazio ou `subscriptionPlan` fora do catálogo),
`NOT_FOUND` (404, tenant inexistente), `FORBIDDEN` (403, `platform_operator` é quem PODE chamar
esta rota — outro papel recebe `403` com `details.requiredRoles: ["platform_operator"]`, igual ao
resto de §5b).

Gera `audit_logs` (`action: "update_tenant"`) só quando algo de fato muda — `PATCH` que repete o
valor atual não grava linha nova (mesmo padrão diff-then-audit de `PATCH /users/:id`).
Desativar o tenant não derruba sessões já emitidas (`refresh_tokens` continuam válidos até
expirar/serem usados) — a checagem de `tenants.is_active` acontece no login
(`findLoginCandidatesByEmail`); revogar acesso imediato de sessão ativa não é escopo desta rota.

### POST /platform/tenants/:id/users/:userId/reset-password

Gera uma senha temporária para um admin do laboratório (D-102). Sem corpo. `:userId` precisa
pertencer ao **mesmo** `:id` **e** ter `role: "admin"` — qualquer outro caso (usuário de outro
tenant, usuário inexistente, ou `role` diferente de `admin`) responde `404 NOT_FOUND`, nunca
`403` (não vazar existência nem papel do usuário).

**Response (200):**
```json
{ "userId": "uuid", "email": "admin@labvida.com.br", "temporaryPassword": "kQ7f2m9Xp1zR" }
```

`temporaryPassword` aparece em texto plano **só nesta resposta, uma única vez** — não é
recuperável depois, não é logada (`audit_logs` grava `action: "reset_admin_password"` sem
`oldValues`/`newValues`, mesma regra de segredo nunca no payload do log de `POST
/platform/tenants`). Repassar a senha ao cliente é responsabilidade de quem opera o console, fora
do sistema.

**Desde o CRMLAB-186 (D-326)** a senha gerada aqui também liga `users.must_change_password`:
o admin é obrigado a trocá-la no primeiro login, como no reset feito pelo admin do laboratório.

**Erros:** `NOT_FOUND` (404), `VALIDATION_ERROR` (400, `:id`/`:userId` não-uuid), `FORBIDDEN`
(403, `platform_operator`).

---

## 5c. Reports (Relatório Executivo do LIS — Onda 9)

Fonte de dados de `/results` (Executivo) e do PDF gerado **no cliente** com `jspdf` +
`jspdf-autotable` (D-116) — o backend nunca gera PDF, só o JSON abaixo. Tabela `lis_budgets`
(SCHEMA.md §26). Shapes em `shared/types/lis.types.ts`.

**Papéis:** `manager`/`admin`. `attendant` → `403 FORBIDDEN` com
`details.requiredRoles: ["manager","admin"]`. `platform_operator` → `403`
(`denyPlatformOperator()`).

### GET /reports/executive
Um JSON único com tudo que as duas janelas de tempo do domínio do LIS respondem
(BUSINESS_RULES.md §11) — o mesmo princípio de `/operations/overview` (§7): um retrato,
não um endpoint por bloco, para o PDF não montar com dois instantes diferentes.

**Query Params:**
```
?startDate=2026-08-01&endDate=2026-08-31   # ISO YYYY-MM-DD, endDate INCLUSIVO
```
Sem datas: últimos 30 dias terminando hoje. Formato inválido, data inexistente ou
`startDate > endDate` → `400 VALIDATION_ERROR` com `details.fields` (mesma validação de
`resolvePeriod`, §5).

**Response (200):**
```json
{
  "period": { "startDate": "2026-08-01", "endDate": "2026-08-31" },
  "issued": {
    "count": 210,
    "totalValue": 158000,
    "averageTicket": 752.38,
    "netValue": 151000,
    "discountValue": 7000,
    "netAverageTicket": 719.05
  },
  "requisition": {
    "count": 178,
    "totalValue": 132000
  },
  "paid": {
    "count": 165,
    "totalValue": 121000,
    "averageTicket": 733.33,
    "conversionQty": 78.57
  },
  "monthlySeries": [
    { "month": "2026-08", "issuedValue": 158000, "issuedNetValue": 151000, "requisitionValue": 132000, "paidValue": 121000 }
  ],
  "byAttendant": [
    { "attendantId": "uuid", "attendantName": "Maria Souza", "issuedCount": 40, "paidCount": 32, "paidValue": 30000 }
  ],
  "byInsurance": [
    { "insuranceName": "Unimed Tubarão", "count": 60, "totalValue": 45000, "paidValue": 38000 }
  ],
  "brandName": "Laboratório Vida",
  "logoUrl": "https://.../logo.png"
}
```

- `issued` é a janela de **emissão** (`issued_on` dentro do período); `paid` é a janela de
  **pagamento** (`paid_on` dentro do período, dedupe por `requisition_number` com maior
  `paid_value` — BUSINESS_RULES.md §11). As duas janelas coexistem na mesma resposta pela mesma
  razão de `/analytics/*` (D-020): são perguntas diferentes, sobre datas diferentes.
- `requisition` (D-125): orçamentos **convertidos em requisição** no período de EMISSÃO — soma
  de `requisition_value`, dedupe por requisição (mesmo critério de `paid`). Inclui requisição
  paga OU pendente; **não é** a mesma pergunta de Busca Ativa (§10.2, que é só a fatia sem
  pagamento). Card "Em Requisição" de `/results`.
- `conversionQty = min(100, paid.count / issued.count × 100)` — **capado em 100%**
  (BUSINESS_RULES.md §11); `0` quando `issued.count` é `0`, nunca `NaN`/`Infinity`
  (`percent()` de `analytics.service.ts`, reaproveitada).
- `averageTicket` usa `average()` de `analytics.service.ts`: `0` quando `count` é `0`.
- **Bruto e líquido (CRMLAB-114, D-278):** `issued.totalValue`/`averageTicket` continuam o
  **bruto** (`SUM(total_value)`), sem mudar de número. Ao lado: `netValue` (`SUM(net_value)`, o
  líquido do convênio principal — o número principal da tela e do PDF), `discountValue =
  totalValue − netValue` (desconto já abatido do acréscimo) e `netAverageTicket = netValue /
  count`. Orçamento sem os campos de desconto entra com líquido = bruto. Na série mensal,
  `issuedValue` segue bruto e `issuedNetValue` é o líquido (o que o gráfico desenha).
  `byInsurance.totalValue` segue bruto.
- `monthlySeries` cobre os últimos 12 meses terminando no mês de `endDate`, **não** só o
  período pedido — é o gráfico "Evolução do faturamento" de `/results` (§14) e a série do PDF,
  que sempre mostram 12 pontos. Mês sem dado aparece com os três valores em `0`, nunca ausente.
  As três séries são as MESMAS definições dos KPIs, cada uma na sua janela: `issuedValue` e
  `requisitionValue` pela EMISSÃO do mês, `paidValue` pelo PAGAMENTO. Um orçamento emitido em
  julho e pago em agosto soma em julho nas duas primeiras e em agosto na terceira.
- `byAttendant`/`byInsurance` são recortados aos **top 6** por `paidValue` desc
  (o mesmo corte que o FluxoLab usava para "top-5 atendentes"/"top-6 convênios" — ver
  BUSINESS_RULES.md §11 para o `MIN_ORC_RANKING` que zera esses rankings quando a amostra é
  pequena demais para ser qualitativa).
- `byInsurance` traz as DUAS janelas por convênio: `count`/`totalValue` da emissão e `paidValue`
  do pagamento (dedupe por requisição, mesma regra de `paid`). O corte do top 6 é por `paidValue`
  — o donut de `/results` desenha participação no dinheiro que ENTROU, e ordenar por orçado
  deixava de fora o convênio que paga bem mas orça pouco. Um convênio pode aparecer com
  `count: 0` e `paidValue > 0`: requisição emitida antes do período e paga dentro dele.
- `brandName`/`logoUrl` vêm de `themes` (o mesmo tema de `GET /themes/current`) — **nunca**
  "Santé" hardcoded (D-116): o PDF de qualquer tenant leva a marca do próprio tenant.

**Erros:** `VALIDATION_ERROR` (400), `FORBIDDEN` (403, `details.requiredRoles:
["manager","admin"]`)

---

## 6. Channel Settings (Canais & Equipe)

Tela `/settings/channels` (PAGES.md §10). Shapes em `shared/types/settings.types.ts`; tabelas
`tenant_channels` e `tenant_settings` (SCHEMA.md §15 e §16).

**Papéis:** `GET` é **gestor e admin** (a tela é leitura para o gestor). `PATCH` é **admin**.
`attendant` recebe `403 FORBIDDEN` com `details.requiredRoles: ["manager","admin"]` no `GET` e
`["admin"]` no `PATCH`; `platform_operator` recebe `403` em ambos.

### Segredo nunca volta na resposta

`apiToken` e `webhookSecret` são **write-only**. Nenhuma resposta desta seção — nem de nenhuma
outra — devolve o valor em claro, mascarado no meio, "só para o admin" ou "só logo depois de
salvar". A leitura expressa apenas:

| Campo da resposta | O que é |
|---|---|
| `apiTokenMasked` | `'••••••••' + últimos 4 caracteres` do token, ou `null` se não há token |
| `webhookSecretSet` | `true`/`false`. **Sem prévia**: o segredo é curto e assina HMAC, e mostrar 4 caracteres dele reduz o espaço de busca |

Vale também para log e audit log: `update_channel_settings` grava
`"apiToken": "[REDACTED]"` / `"webhookSecret": "[REDACTED]"` em `newValues`, nunca o valor.

### GET /settings/channels

**Response (200):** composta — cada bloco da tela é uma chave (regra de envelope).
```json
{
  "channels": [
    {
      "id": "b8e2a1c4-6d39-4f70-9a12-5c8e3b7d1f06",
      "channel": "whatsapp",
      "displayName": "WhatsApp do Vida",
      "phoneNumberId": "109876543210987",
      "phoneNumber": "+55 48 3621-0000",
      "isActive": true,
      "apiTokenMasked": "••••••••9f2a",
      "webhookSecretSet": true,
      "connectedAt": "2026-07-02T11:20:00.000Z",
      "updatedAt": "2026-08-19T08:45:00.000Z"
    }
  ],
  "distributionMode": "round_robin",
  "autoMessages": {
    "greeting": {
      "enabled": true,
      "message": "Olá! Somos o Laboratório Vida. Em que podemos ajudar?"
    },
    "offHours": {
      "enabled": true,
      "message": "Nosso atendimento é de segunda a sexta, das 8h às 18h. Retornamos em breve."
    }
  },
  "businessHours": {
    "timezone": "America/Sao_Paulo",
    "days": {
      "mon": { "start": "08:00", "end": "18:00" },
      "tue": { "start": "08:00", "end": "18:00" },
      "wed": { "start": "08:00", "end": "18:00" },
      "thu": { "start": "08:00", "end": "18:00" },
      "fri": { "start": "08:00", "end": "18:00" },
      "sat": { "start": "08:00", "end": "12:00" },
      "sun": null
    }
  },
  "team": [
    { "id": "4a1b8e6c-5d72-4931-b0f8-2e7a9c1d4b55", "name": "Maria Souza", "role": "attendant", "isActive": true },
    { "id": "7c3d5f92-1a48-4c60-8e21-9b5d7a3f2c11", "name": "Gestora Ana", "role": "manager", "isActive": true }
  ]
}
```

- `channels` traz **um item por canal configurado**; laboratório sem canal responde `[]` (não
  é erro, é o estado inicial). Ordem fixa por `channel ASC`.
- **Laboratório sem linha em `tenant_settings` recebe os defaults** — `distributionMode:
  "manual"`, as duas mensagens com `enabled: false` e `message: null`, `timezone:
  "America/Sao_Paulo"` e `days: {}` — sem que nada seja gravado. O onboarding não cria a linha;
  o primeiro `PATCH` cria (D-065).
- **`team` (D-066)** é a equipe do laboratório: usuários com papel `attendant`, `manager` ou
  `admin`, ordenados por `name ASC`, **incluindo inativos** (`isActive: false`) — o gestor
  precisa ver quem está fora do rodízio. `platform_operator` nunca aparece.
  O recorte é deliberadamente mínimo: id, nome, papel e status, **sem e-mail e sem alçada**.
  Assim a tela funciona para o gestor sem alargar `GET /users` (que é admin) e sem expor por
  uma tela de configuração o dado que a tela de usuários já governa.

**Erros:** `FORBIDDEN` (403, `details.requiredRoles: ["manager","admin"]` — ou
`["attendant","manager","admin"]` quando quem chama é `platform_operator`)

### PATCH /settings/channels (admin apenas)
PATCH parcial: chave ausente permanece. Corpo vazio (`{}`) ou campo desconhecido →
`VALIDATION_ERROR` (o schema é `strict`).

**Request:**
```json
{
  "channels": [
    {
      "channel": "whatsapp",
      "displayName": "WhatsApp do Vida",
      "phoneNumberId": "109876543210987",
      "phoneNumber": "+55 48 3621-0000",
      "isActive": true,
      "apiToken": "EAAG...token-em-claro",
      "webhookSecret": "um-segredo-de-no-minimo-16-chars"
    }
  ],
  "distributionMode": "round_robin",
  "autoMessages": {
    "greeting": { "enabled": true, "message": "Olá! Somos o Laboratório Vida." }
  },
  "businessHours": {
    "timezone": "America/Sao_Paulo",
    "days": { "mon": { "start": "08:00", "end": "18:00" }, "sun": null }
  }
}
```

**Campos de WhatsApp Cloud API (CRMLAB-135, D-308):** `channels[]` aceita também `wabaId` (string
anulável, máx. 64, em claro como `phoneNumberId`); o `GET` devolve, no item `whatsapp`,
`connectionMode` (`cloud_api | qr`), `wabaId` e `cloudApiConfigured` (`true` quando
`phoneNumberId`, `wabaId` e token existem). `connectionMode` **não** é aceito no `PATCH`: a troca é
`PUT /settings/channels/whatsapp/mode` (§6.2). `apiToken` segue write-only e cifrado (D-076).
No item `whatsapp`, `apiToken` (PATCH) e `apiTokenMasked` (GET) são **o token da Meta**
(`cloud_api_token`, D-308 item 3); a apikey da instância Evolution do QR nunca aparece nem conta
como token. Gravar o token da Meta em `qr` não mexe no pareamento do QR.

**`channels[]` é upsert pela chave `channel`** (não pelo `id`): `UNIQUE (tenant_id, channel)`
garante uma linha por canal, e a tela edita "o WhatsApp do laboratório", não uma linha por id.
Canal ausente do array **não** é apagado — não existe remoção de canal nesta rota; desligar é
`isActive: false`.

Semântica dos segredos, em três estados:

| `apiToken` / `webhookSecret` no corpo | Efeito |
|---|---|
| ausente | preserva o valor guardado |
| `null` | **apaga** o segredo (`apiTokenMasked` volta a `null`, `webhookSecretSet` volta a `false`) |
| string | grava o novo valor |

String vazia (`""`) → `VALIDATION_ERROR`: apagar é `null`, explicitamente.

Validações:
- `channel` ∈ `whatsapp | sms | web | direct`; repetido no mesmo array → `VALIDATION_ERROR`
- `apiToken`: 10..500 caracteres · `webhookSecret`: 16..255 caracteres (abaixo disso o HMAC
  não vale nada) · `displayName` e `phoneNumberId` máx. 255 · `phoneNumber` máx. 30 — os
  quatro anuláveis
- `distributionMode` ∈ `manual | round_robin`
- `autoMessages`: PATCH parcial por mensagem (enviar só `greeting` preserva `offHours`).
  `enabled: true` com `message` nulo ou vazio → `VALIDATION_ERROR` com
  `details.fields["autoMessages.greeting.message"]` — mensagem automática ligada e vazia
  enviaria uma bolha em branco ao paciente. `message`: 1..1000 caracteres
  **Quem envia (D-264):** `offHours` responde a mensagem do paciente que chega com o laboratório
  fechado (fora de `businessHours` ou em feriado), uma vez por período fechado por conversa;
  `greeting` responde a primeira mensagem de uma conversa nova com o laboratório aberto. Só
  WhatsApp por QR Code. Sem nenhum dia em `businessHours`, `offHours` nunca dispara.
- `businessHours`: `timezone` é IANA válido; dia ∈ `mon..sun`; `start`/`end` no formato `HH:MM`
  (24h) com `start < end` → senão `VALIDATION_ERROR`. **É substituição, não merge**: o objeto
  enviado vira o novo `businessHours` inteiro (dia omitido = fechado). Merge por dia deixaria
  impossível fechar um dia sem inventar um sentinela extra
- `connectedAt` é do servidor: preenchido na primeira gravação de `apiToken` e nunca aceito no
  corpo

Gera audit log `update_channel_settings` (`entityType: "tenant_settings"`, `entityId` = o
`tenantId`), com segredos redigidos.

**Response (200):** o mesmo shape do `GET` — o estado completo depois da escrita, já mascarado.

**Erros:** `VALIDATION_ERROR` (400, `details.fields`), `FORBIDDEN` (403,
`details.requiredRoles: ["admin"]`)

### 6.1 Conexão WhatsApp por QR (Evolution API, Onda 7 — Bloco B)

**Papéis:** as 4 rotas são **admin apenas**, `denyPlatformOperator()`, auditadas, no inventário
de isolamento. Fecham `TenantChannel.connectionMode: "qr"` (`shared/types/settings.types.ts`).
Ver D-083 (versão do gateway) e a nota de risco em `docs/architecture/SECURITY.md`.

**Indisponibilidade do gateway:** com `EVOLUTION_API_URL`, `EVOLUTION_API_KEY` ou
`EVOLUTION_WEBHOOK_TOKEN` ausentes, as 4 rotas respondem `503` com `CHANNEL_QR_UNAVAILABLE` —
nunca crash (`ApiErrorCode` de `@crm-lab/shared`).

#### POST /settings/channels/whatsapp/connect
Cria (ou reaproveita, idempotente) a instância do tenant no gateway e devolve o QR.

**Request:**
```json
{ "acceptTerms": true }
```
Exige aceite prévio (`accepted_terms_at` já gravado) **ou** `acceptTerms: true` neste corpo —
faltando os dois, `VALIDATION_ERROR` (`details.fields.acceptTerms`). Quando o corpo traz
`acceptTerms: true`, o backend grava `accepted_terms_at = NOW()`, `accepted_terms_by =
<userId do ctx>` e o audit log `accept_whatsapp_qr_terms`, antes de falar com o gateway.

**Response (200):**
```json
{
  "qrcode": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA...",
  "status": "pairing",
  "expiresInSeconds": 20
}
```
`qrcode` é `null` quando a instância já está `connected` (reconectar em canal já pareado devolve
o status atual em vez de um QR novo). Shape: `WhatsAppQrResponse`.

**Erros:** `VALIDATION_ERROR` (400, aceite ausente), `FORBIDDEN` (403,
`details.requiredRoles: ["admin"]`), `CHANNEL_QR_UNAVAILABLE` (503, gateway sem configuração ou
fora do ar)

#### GET /settings/channels/whatsapp/qr
QR vigente + status. É o endpoint que o modal faz **polling de ~2s** (até `connected` ou
timeout ~90s) enquanto o gateway renova o QR por trás (`QRCODE_UPDATED`, webhook).

**Esta rota NÃO chama `GET /instance/connect` (auditoria 2026-09-17).** Aquela rota do
Evolution parece leitura e não é: cada chamada instancia uma conexão Baileys nova. Com o
polling de 2s, foram medidos **169 sockets em 3 minutos** em produção, e o WhatsApp respondeu
invalidando a sessão (`401`) — a tela de parear derrubava o número que acabara de parear.
O caminho atual é: estado ao vivo por `connectionState` (leitura de verdade) + QR lido do
cache que o webhook `QRCODE_UPDATED` alimenta. Quem abre a conexão é
`POST /connect`, **uma vez**, e ele já semeia o cache. Sem QR em cache por mais de 70s
(TTL) o gateway parou de emitir: a resposta vira `disconnected` e o polling para sozinho.

**Response (200):**
```json
{
  "qrcode": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA...",
  "status": "pairing",
  "expiresInSeconds": 14
}
```
Depois de conectado:
```json
{ "qrcode": null, "status": "connected", "expiresInSeconds": null }
```
Sem conexão iniciada (`connect` nunca chamado, ou desconectado): `{ "qrcode": null, "status":
"disconnected", "expiresInSeconds": null }`.

**Erros:** `FORBIDDEN` (403), `CHANNEL_QR_UNAVAILABLE` (503)

#### GET /settings/channels/whatsapp/status
Status do canal para o card de Canais & Equipe, sem QR — não faz polling.

**Response (200):**
```json
{
  "status": "connected",
  "phoneNumber": "+55 48 99999-0000",
  "connectedAt": "2026-08-30T11:20:00.000Z"
}
```
Shape: `WhatsAppStatusResponse`. Sem conexão: `{ "status": "disconnected", "phoneNumber": null,
"connectedAt": null, "lastDisconnect": { ... } | null }`.

`lastDisconnect` (CRMLAB-134, D-307): a última queda gravada, só quando **não** está conectado
(senão `null`). `{ "at": ISO UTC, "reason": "manual" | "logged_out" | "other", "statusCode":
number | null }`. `logged_out` = o gateway fechou com 401 (desvinculado no celular, removido pelo
WhatsApp ou conta restringida); `manual` = "Desconectar" da tela; `other` = qualquer outro `close`.
`null` também quando o canal nunca registrou queda.

**Erros:** `FORBIDDEN` (403), `CHANNEL_QR_UNAVAILABLE` (503)

#### POST /settings/channels/whatsapp/disconnect
Logout da instância no gateway + atualiza o canal (`is_active` inalterado — desconectar não é
desativar o canal na tela; são dois controles distintos).

**Response (204)** — sem corpo.

Também alcançável sem chamar esta rota: a pessoa remove o dispositivo no celular → o gateway
emite `loggedOut` pelo webhook → o CRM marca desconectado do mesmo jeito. A UI não distingue
desconexão voluntária de banimento — o termo de aceite avisa disso antecipadamente.

**Erros:** `FORBIDDEN` (403), `CHANNEL_QR_UNAVAILABLE` (503)

### 6.2 WhatsApp Cloud API — modo, templates e custo (CRMLAB-135, D-308..D-312)

Todas as rotas filtram por `tenant_id` do token, entram no inventário de isolamento e rejeitam
`platform_operator` (`denyPlatformOperator()`). Shapes em `shared/types/` (frente de código).

#### PUT /settings/channels/whatsapp/mode (admin apenas)
Troca `tenant_channels.connection_mode` do WhatsApp do laboratório (D-308).

**Request:** `{ "mode": "cloud_api" }` ou `{ "mode": "qr" }`.

- Para `cloud_api`: exige `phoneNumberId`, `wabaId` e token da Meta já gravados (pelo `PATCH`),
  senão `CHANNEL_CLOUD_API_NOT_CONFIGURED` (409, `details.missing: ["wabaId", ...]`). **Sem
  `WHATSAPP_API_URL`** (vazia ou só espaços): fora de produção, ou em produção com
  `WHATSAPP_CLOUD_API_MOCK=true` (só a hml), é mock e troca sem exigir credencial; em produção sem
  essa variável, `CHANNEL_CLOUD_API_UNAVAILABLE` (503) — não há para onde enviar (D-308 item 5).
- **Idempotência vence:** já em `cloud_api`, `PUT {mode:"cloud_api"}` devolve 200 sem efeito mesmo
  sem credenciais (`cloudApiConfigured` diz a verdade). A recusa só vale para quem está trocando.
- **`connected_at` não muda no PUT:** continua sendo do provedor (QR pareado ou primeiro token da
  Meta). A tela não usa essa coluna para decidir o modo. A apikey do
  QR não conta como token. A troca é reversível: ir para `qr` não apaga as credenciais da Meta, e
  voltar para `cloud_api` não exige digitá-las de novo.
- Para `qr`: exige `accepted_terms_at` gravado (termo do §6.1), senão `VALIDATION_ERROR`
  (`details.fields.acceptTerms`); depois é preciso `POST .../connect` para parear (o modo muda, a
  sessão não nasce sozinha).
- **Não apaga mensagens, conversas nem mídia**, não chama o gateway Evolution e não mexe em
  `is_active`. Idempotente (mesmo modo = 200 sem efeito). Audit log `update_whatsapp_mode`
  (`oldValues`/`newValues` com o modo; nunca segredo). Invalida o cache de templates (quando o
  cache existir — CRMLAB-136).

**Response (200):** `{ "connectionMode": "cloud_api", "cloudApiConfigured": true }`

**Erros:** `VALIDATION_ERROR` (400), `FORBIDDEN` (403, `requiredRoles: ["admin"]`),
`CHANNEL_CLOUD_API_NOT_CONFIGURED` (409), `CHANNEL_CLOUD_API_UNAVAILABLE` (503, produção sem
`WHATSAPP_API_URL` e sem o mock liberado)

#### GET /whatsapp/templates (CRMLAB-136, D-309)
Templates aprovados do laboratório, para o Composer. **Papéis:** `attendant`, `manager`, `admin`.
Busca na Meta (`GET /{waba_id}/message_templates`, todas as páginas, `paging.next` só da mesma
origem da URL configurada), filtra `APPROVED` + `MARKETING|UTILITY`, só **um** componente `BODY` de
texto (cabeçalho, rodapé, botão e mídia omitidos) com variáveis **posicionais** `{{1}}..{{n}}` sem
buraco (formato nomeado omitido). `example` vem de `example.body_text[0]` (ou `null`). Cache de 5 min
por laboratório, **o mesmo** para esta lista e para a conferência do envio (a tela e o servidor
veem a mesma lista); a chave inclui uma impressão das credenciais (modo, URL, WABA, token), então
trocar credencial ou modo invalida sozinho. Meta fora do ar: 503 com `details.reason:
"meta_unreachable"`.

**Response (200):**
```json
{
  "templates": [
    {
      "name": "lembrete_coleta",
      "language": "pt_BR",
      "category": "utility",
      "body": "Olá {{1}}, sua coleta está agendada para {{2}}.",
      "variables": [{ "index": 1, "example": "Maria" }, { "index": 2, "example": "12/11" }]
    }
  ]
}
```
Laboratório em `qr` → `{ "templates": [] }` (não é erro). Ordem `name ASC, language ASC`.

**Erros:** `CHANNEL_CLOUD_API_NOT_CONFIGURED` (409), `CHANNEL_CLOUD_API_UNAVAILABLE` (503, Meta fora
do ar ou recusou o token), `FORBIDDEN` (403)

#### GET /settings/channels/whatsapp/usage?month=YYYY-MM (CRMLAB-141, D-312)
Uso e custo **estimado** do mês (default: mês corrente, America/Sao_Paulo). **Papéis:** `manager`, `admin`.

**Response (200):**
```json
{
  "month": "2026-11",
  "currency": "BRL",
  "freeServiceAllowance": 1000,
  "categories": [
    { "category": "service", "count": 1240, "freeCount": 1000, "unitPrice": 0.035, "cost": 8.40 },
    { "category": "utility", "count": 60, "freeCount": 0, "unitPrice": 0.035, "cost": 2.10 },
    { "category": "marketing", "count": 10, "freeCount": 0, "unitPrice": 0.3217, "cost": 3.22 },
    { "category": "authentication", "count": 0, "freeCount": 0, "unitPrice": 0.035, "cost": 0 }
  ],
  "totalCost": 13.72,
  "isEstimate": true
}
```
Conta mensagens enviadas pelo CRM (`sender_type` `agent`/`system`) em `cloud_api`, status `sent` ou
posterior (`failed` e `pending` não contam), agrupadas por `messages.pricing_category`. A franquia
(1.000 `service`/mês/número; um número da Meta por laboratório, então é a do laboratório; valor em
`WHATSAPP_FREE_SERVICE_MONTHLY`) é abatida por ordem de `created_at`; `unitPrice` é a linha de
`whatsapp_price_table` vigente na data de cada mensagem (se o mês cruza uma mudança de preço, o
item traz `unitPrice` do último vigente — o do fim do mês, ou de hoje no mês corrente — e o custo soma
por mensagem). `categories` traz sempre as quatro, nesta ordem; `cost` e `totalCost` com 2 casas
(`totalCost` = soma dos `cost`). Mês civil de America/Sao_Paulo. `month` fora de `AAAA-MM`, repetido
na query, anterior a 2000 ou futuro → `VALIDATION_ERROR`.

**Quando a categoria é gravada:** na confirmação do envio que saiu **pela Cloud API** (texto, anexo,
"tentar de novo" e cartão): `template_category` se é modelo, senão `service`. Envio que falhou não
ganha categoria; o que sai pelo `qr` fica `NULL` (inclusive o "tentar de novo" de uma mensagem que
tinha saído pela Meta, depois de voltar para o QR). O `pricing.category` do status da Meta corrige (§2b). É estimativa, **não** a fatura da Meta.

**Erros:** `VALIDATION_ERROR` (400), `FORBIDDEN` (403, `requiredRoles: ["manager","admin"]`)

---

## 6b. Commission Settings (Comissão — Onda 9)

Percentuais de comissão sobre orçamento/exames/check-up, herdados do FluxoLab (onde viviam em
`localStorage`, por navegador — D-113 os torna por-tenant). Colunas em `tenant_settings`
(SCHEMA.md §16, ALTER da migração 012). Shapes em `shared/types/lis.types.ts`.

**Papéis:** `GET` é **manager/admin** (é configuração operacional, mesmo corte de §6/§7);
`PATCH` é **admin**. `attendant` → `403 FORBIDDEN` com `details.requiredRoles:
["manager","admin"]` no `GET` e `["admin"]` no `PATCH`. `platform_operator` → `403`.

### GET /settings/commissions

**Response (200):**
```json
{
  "commissionBudgetPct": 2.00,
  "commissionExamsPct": 1.50,
  "commissionCheckupPct": 1.50
}
```

**Laboratório sem linha em `tenant_settings` recebe os defaults** (2,00 / 1,50 / 1,50 — os
mesmos valores validados em produção pelo FluxoLab), sem gravar nada — mesma disciplina de
D-065 (§6). Recurso único, cru (D-070).

**Erros:** `FORBIDDEN` (403, `details.requiredRoles: ["manager","admin"]`)

### PATCH /settings/commissions (admin apenas)
PATCH parcial: campo ausente preserva. Corpo vazio (`{}`) ou campo desconhecido →
`VALIDATION_ERROR` (schema `strict`).

**Request:**
```json
{ "commissionExamsPct": 1.75 }
```

- `commissionBudgetPct`, `commissionExamsPct`, `commissionCheckupPct`: numérico, `0` a `100`,
  até 2 casas decimais — mesma faixa de `discountPercent` (§3).
- `INSERT ... ON CONFLICT (tenant_id) DO UPDATE`, mesmo padrão de upsert de `tenant_settings`
  usado por `PATCH /settings/channels` (§6).

**Response (200):** o objeto completo depois da escrita (mesmo shape do `GET`), cru.

Gera audit log `update_commission_settings` (`entityType: "tenant_settings"`, `entityId` =
`tenantId`).

**Erros:** `VALIDATION_ERROR` (400, `details.fields`), `FORBIDDEN` (403,
`details.requiredRoles: ["admin"]`)

---

## 6c. Funnel Rules (Regras do funil — CRMLAB-56)

Regras que o laboratório define na página **Configurações → Regras** (PAGES.md §21, D-190..D-194).
Uma linha por tenant em `funnel_rules` (SCHEMA.md §32). Shapes em
`shared/types/funnel-rules.types.ts` (`FunnelRules`, `UpdateFunnelRulesRequest`,
`DEFAULT_FUNNEL_RULES`).

**Papéis:** `GET` é **todo perfil de laboratório** (`attendant`/`manager`/`admin`): a atendente vê
a página e o front lê as travas para esconder o que o back recusaria. `PATCH` é
**manager/admin**; `attendant` → `403 FORBIDDEN` com `details.requiredRoles: ["manager","admin"]`.
`platform_operator` → `403`.

**Ponto único de leitura no backend (para os cards CRMLAB-57..60):**
`readFunnelRules(tx, tenantId): Promise<FunnelRules>` em
`backend/src/services/funnel-rules.service.ts` (também `funnelRules.get`). Roda dentro da transação
de quem chama (`db.withTenant`), uma consulta por chave primária, e devolve sempre o objeto
completo com os padrões aplicados. Nenhum outro código lê `funnel_rules` direto.

### GET /settings/funnel-rules

**Response (200)** — sem linha gravada, exatamente os padrões (D-191):
```json
{
  "origin": { "fromBitlab": true, "manualInCrm": true },
  "automation": {
    "requisitionToNegotiation": { "enabled": true },
    "paymentToWon": { "enabled": true },
    "sentToFollowUp": { "enabled": true, "days": 3 },
    "negotiationToFollowUp": { "enabled": true, "days": 7 },
    "followUpToLost": { "enabled": false, "days": 15 },
    "staleNewBudgetAlert": { "enabled": true, "minutes": 240 },
    "staleProposalReminder": { "enabled": false, "days": 15 },
    "dayCounting": "calendar"
  },
  "manualMoves": {
    "reopenClosed": { "enabled": false, "roles": ["manager"] },
    "skipStages": true,
    "requireLossReason": true,
    "moveOthersCards": true
  },
  "sendMessage": {
    "templates": [
      {
        "name": "Padrão",
        "text": "Olá, {paciente}! Segue o orçamento nº {numero_orcamento} ({convenio}), no valor de {valor}."
      }
    ]
  },
  "reengagement": {
    "first": {
      "enabled": false,
      "hours": 1,
      "message": "Olá! Passando para saber se ficou alguma dúvida sobre o que conversamos. Seguimos à disposição para ajudar."
    },
    "second": {
      "enabled": false,
      "hours": 24,
      "message": "Olá! Como não tivemos retorno, vamos deixar o atendimento em aberto. Quando quiser, é só responder esta mensagem."
    }
  },
  "responseAlert": { "enabled": false, "minutes": 15 },
  "firstContactLimit": { "enabled": true, "perHour": 8 },
  "lisSource": {
    "spreadsheetImport": { "enabled": false }
  }
}
```

| Campo | Significado | Quem executa |
|-------|-------------|--------------|
| `origin.fromBitlab` | A proposta nasce do orçamento do Bitlab | CRMLAB-57 |
| `origin.manualInCrm` | A atendente cria a proposta no CRM (catálogo). `false` → `POST /proposals` = `MANUAL_PROPOSAL_DISABLED` | este card |
| `automation.requisitionToNegotiation` | Requisição no LIS → `negociacao` | CRMLAB-60 |
| `automation.paymentToWon` | Pagamento no LIS → `ganho` | CRMLAB-60 |
| `automation.sentToFollowUp` | `orcamento_enviado` há `days` → `follow_up` | CRMLAB-59 |
| `automation.negotiationToFollowUp` | `negociacao` sem pagamento há `days` → `follow_up` | CRMLAB-59 |
| `automation.followUpToLost` | `follow_up` há `days` → `perdido` (`silencio`) | CRMLAB-59 |
| `automation.staleNewBudgetAlert` | Alerta de `novo_contato` parado há `minutes` (corridos) sem envio. Linha antiga com `hours` é lida como `hours × 60` (D-267) | CRMLAB-59/97 |
| `automation.staleProposalReminder` | Proposta aberta há `days` desde a **criação** ganha um lembrete de contato automático, uma vez por proposta (D-272). Padrão **desligado**, 15 dias (`DEFAULT_STALE_PROPOSAL_REMINDER`) | CRMLAB-102 |
| `automation.dayCounting` | `calendar` (corridos) ou `business` (úteis) | CRMLAB-59 |
| `manualMoves.*` | Travas de movimentação manual (D-192), via `checkTransition` | este card (back e front) |
| `sendMessage.templates` | Modelos do WhatsApp (1..5, cada um com `name` e `text`); **o primeiro é o padrão**. Render por `renderSendMessageTemplate`. Linha gravada no formato antigo (`sendMessage.template`) é lida como `[{ "name": "Padrão", "text": <template> }]`, sem migração (D-265) | CRMLAB-58, CRMLAB-95 |
| `reengagement.first` | Paciente sem responder há `hours` depois da última mensagem da atendente → manda `message` (D-211); `{paciente}` vira o primeiro nome, ou some sem nome (D-266) | CRMLAB-62/96 |
| `reengagement.second` | `hours` depois do envio do 1º, se continuar sem resposta → manda `message`. Só com o 1º ligado | CRMLAB-62 |
| `responseAlert` | Destaca na lista do Atendimento a conversa ativa cujo paciente espera resposta há `minutes` minutos **úteis** ou mais (D-254). Só visual. Padrão desligado, 15 min | CRMLAB-84 (navegador) |
| `firstContactLimit` | Teto de **primeiros contatos** (D-305) por janela móvel de 60 min no WhatsApp **por QR** (D-306). Acima de `perHour`, enviar para conversa que nunca recebeu mensagem do paciente nem do laboratório = `FIRST_CONTACT_LIMIT_REACHED`. Padrão **ligado, 8** | CRMLAB-134 |
| `lisSource.spreadsheetImport` | Importar a planilha do LIS (plano B; a carga principal é a API do Bitlab). Padrão **`false`**. `false` → `POST /lis-imports` = `SPREADSHEET_IMPORT_DISABLED` e o botão "Importar" some em Resultados (D-189) | CRMLAB-53 |

`checkTransition`, `canTransition`, `allowedTargets`, `buildAllowedTransitions`, `canReopen`,
`SEQUENTIAL_TRANSITIONS`, `REOPEN_TARGETS`, `findUnknownTemplateVariables`,
`validateSendMessageTemplates` e `renderSendMessageTemplate` são exportados de `@crm-lab/shared`.
Do reingajamento (D-266): `REENGAGEMENT_MESSAGE_VARIABLES`, `findUnknownReengagementVariables`,
`firstNameOf` e `renderReengagementMessage`.

**Erros:** `FORBIDDEN` (403, `platform_operator`)

### PATCH /settings/funnel-rules (manager/admin)
Parcial em qualquer nível: campo ausente preserva; listas (`roles`, `sendMessage.templates`) são
trocadas inteiras.

**Request:**
```json
{
  "origin": { "manualInCrm": false },
  "automation": { "sentToFollowUp": { "days": 5 } },
  "manualMoves": { "reopenClosed": { "enabled": true, "roles": ["manager"] } }
}
```

Validação (`VALIDATION_ERROR`, `details.fields` pelo caminho do campo):
- corpo vazio (`{}`) → `fields._root`; campo desconhecido em qualquer nível → `Campo desconhecido`;
- booleanos são `boolean`; `days` inteiro `1..365`; `hours` inteiro `1..720`; `minutes`
  (`responseAlert.minutes`) inteiro `1..1440`; `automation.staleNewBudgetAlert.minutes` inteiro
  `5..43200` (D-267 — `hours` nessa regra é `Campo desconhecido`); `firstContactLimit.perHour`
  inteiro `1..60` (D-306);
- `dayCounting` ∈ `calendar | business`; `roles` ⊆ `["attendant","manager"]`, sem repetição;
- `origin`: ao menos uma das duas ligada depois do merge → `fields.origin`;
- `sendMessage.templates` (D-265): lista de `1..5` objetos `{ name, text }` →
  senão `fields["sendMessage.templates"]`. Por item: `name` string `1..40` depois do `trim`, única
  na lista sem diferenciar maiúsculas (o repetido leva o erro) → `fields["sendMessage.templates.<i>.name"]`;
  `text` string `1..1000` depois do `trim`, só com as variáveis `{paciente}`,
  `{numero_orcamento}`, `{valor}`, `{convenio}` → `fields["sendMessage.templates.<i>.text"]`
  citando as desconhecidas; chave a mais no item → `fields["sendMessage.templates.<i>.<chave>"]`
  = `Campo desconhecido`. Nome e texto gravados com `trim`;
- `sendMessage.template` (**formato antigo, ainda aceito** — D-265 item 4): troca só o `text`
  do primeiro modelo (o padrão), mesmas regras do `text` acima, erro em
  `fields["sendMessage.template"]`. Junto com `templates` → `fields["sendMessage.template"]`;
- `reengagement.*.message`: string `1..1000` depois do `trim`, só com a variável `{paciente}`
  (`REENGAGEMENT_MESSAGE_VARIABLES`, D-266) e com texto além dela →
  `fields["reengagement.first.message"]` / `["reengagement.second.message"]` citando a
  desconhecida. A checagem de variável vale só para a mensagem enviada no patch; o que já está
  gravado não é reprovado na leitura;
- `reengagement.second.enabled: true` com o 1º desligado (depois do merge) →
  `fields["reengagement.second.enabled"] = "Ligue o 1º reingajamento antes do 2º"` (D-211 item 4);
- `automation.staleProposalReminder` e `automation.followUpToLost` ligadas (depois do merge) com
  `staleProposalReminder.days` ≥ `followUpToLost.days` →
  `fields["automation.staleProposalReminder.days"]` (D-272 item 8, `staleReminderVsLossError`).

**Response (200):** o objeto completo depois da escrita (mesmo shape do `GET`), cru.

Gera audit log `update_funnel_rules` (`entityType: "funnel_rules"`, `entityId` = `tenantId`,
`oldValues`/`newValues` = objeto inteiro) só quando algo mudou de fato. Mudança vale dali para
frente (D-190 item 6).

**Erros:** `VALIDATION_ERROR` (400), `FORBIDDEN` (403, `details.requiredRoles: ["manager","admin"]`)

---

## 6d. Holidays (Feriados — CRMLAB-62)

Feriados que o reingajamento respeita (D-213). Os **nacionais** são calculados por ano em
`shared/types/reengagement.types.ts` (`nationalHolidays`) e **não são gravados**: fixos (1/1,
21/4, 1/5, 7/9, 12/10, 2/11, 15/11, 20/11, 25/12) e móveis pela Páscoa (Carnaval segunda e terça,
Sexta-feira Santa, Corpus Christi). Os do **laboratório** ficam em `tenant_holidays`
(SCHEMA.md §34). Shapes: `Holiday`, `HolidaysResponse`, `CreateHolidayRequest`.

**Papéis:** `GET` todo perfil de laboratório; `POST`/`DELETE` **manager/admin**
(`attendant` → `403 FORBIDDEN`, `details.requiredRoles: ["manager","admin"]`). `platform_operator` → `403`.

### GET /settings/holidays?year=AAAA
`year` opcional (padrão: ano corrente), inteiro `2000..2100` → senão `VALIDATION_ERROR` em
`fields.year`.

**Response (200):**
```json
{
  "year": 2026,
  "national": [
    { "id": null, "date": "2026-01-01", "description": "Confraternização Universal", "source": "national" }
  ],
  "custom": [
    { "id": "8b1d…", "date": "2026-03-19", "description": "São José", "source": "custom" }
  ]
}
```
As duas listas em ordem de data. `custom` só traz os do ano pedido e do próprio laboratório.

### POST /settings/holidays (manager/admin)
**Request:** `{ "date": "2026-03-19", "description": "São José" }`
- `date`: `YYYY-MM-DD` de um dia que existe, ano `2000..2100` → senão `fields.date`;
- `description`: `1..100` depois do `trim` → senão `fields.description`;
- data já cadastrada no laboratório → `409 CONFLICT` (`details.fields.date`).

**Response (201):** o `Holiday` criado (`source: "custom"`). Audit `create_holiday`
(`entityType: "holiday"`).

### DELETE /settings/holidays/:id (manager/admin)
`:id` UUID (senão `VALIDATION_ERROR`). **204** sem corpo. Inexistente ou de outro laboratório →
`404 NOT_FOUND`. Audit `delete_holiday` com `oldValues: { date, description }`.

**Erros:** `VALIDATION_ERROR` (400), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409)

---

## 6e. Business calendar (Calendário útil — CRMLAB-84)

O que o navegador precisa para contar **minutos úteis** no alerta de tempo de resposta (D-254):
o horário de funcionamento e os feriados cadastrados. Existe à parte porque a atendente não lê
`/settings/channels` (manager/admin). Shape: `BusinessCalendarResponse` em
`shared/types/response-alert.types.ts`.

**Papéis:** todo perfil de laboratório (`attendant`/`manager`/`admin`). `platform_operator` → `403`.

### GET /settings/business-calendar

**Response (200):**
```json
{
  "businessHours": {
    "timezone": "America/Sao_Paulo",
    "days": { "mon": { "start": "08:00", "end": "18:00" }, "sat": null }
  },
  "customHolidays": ["2026-09-24"],
  "from": "2026-09-18",
  "to": "2026-10-03"
}
```
- `businessHours`: o mesmo de `GET /settings/channels` (sem linha = `days: {}`, sempre aberto).
- `customHolidays`: datas cadastradas em `tenant_holidays` de `from` a `to` (inclusive), em ordem.
  `from` = hoje − `BUSINESS_CALENDAR_LOOKBACK_DAYS` (14); `to` = amanhã, em datas locais do
  laboratório. Os **nacionais não vêm**: o navegador usa `nationalHolidays`.
- Cálculo no cliente: `businessMinutesBetween(from, to, hours, customHolidays)` e
  `responseAlertMinutes(conversation, rule, calendar, now)` (puras, `@crm-lab/shared`). Espera
  mais antiga que 14 dias conta só os últimos 14.

O front invalida esta consulta quando um feriado é incluído ou removido.

**Erros:** `FORBIDDEN` (403)

---

## 7. Operation (Gestão da Operação)

Tela `/settings/operation` (PAGES.md §10) — **somente leitura, gestor+**. Shapes em
`shared/types/operation.types.ts`.

**Papéis:** `manager` e `admin`. `attendant` → `403 FORBIDDEN` com
`details.requiredRoles: ["manager","admin"]` (a tela é de gestão de time: mostra a carga de
todos, e um atendente não enxerga a fila alheia em nenhum outro lugar do produto).
`platform_operator` → `403`.

**Tudo é derivado** de `conversations` e `proposals` a cada request (BUSINESS_RULES §5): nenhuma
tabela nova, nenhum número digitado, nenhum contador materializado. Sem cache — é um painel de
"agora", e 5 minutos de TTL mostrariam uma fila que já não existe.

**Tempos são inteiros de SEGUNDOS calculados dentro do SQL, em UTC (D-021):**
`EXTRACT(EPOCH FROM (NOW() - COALESCE(c.last_message_at, c.created_at)))::int`. As colunas são
`TIMESTAMP` sem timezone guardando UTC; se a subtração acontecesse em JavaScript, o driver
interpretaria a coluna no fuso da máquina e a espera sairia com horas de erro numa máquina em
UTC-3 — o mesmo defeito que a D-021 registrou em `daysOpen`. A formatação ("há 12 min") é do
frontend.

### GET /operations/overview
**Um** endpoint, não três (D-067): os três blocos da tela são um retrato do mesmo instante e
saem das mesmas duas tabelas. Três rotas triplicariam o polling e permitiriam a tela exibir uma
fila de 14:03 ao lado de uma carga de 14:05 — precisamente o tipo de incoerência que
BUSINESS_RULES §5 existe para evitar.

**Query Params:**
```
?queueLimit=25           // itens da fila devolvidos — default 25, máx. 100
?decisionsLimit=25       // decisões pendentes devolvidas — default 25, máx. 100
```
Acima do máximo → `VALIDATION_ERROR` (não é reduzido em silêncio).

**Response (200):**
```json
{
  "generatedAt": "2026-08-24T17:32:10.000Z",
  "queue": {
    "unassigned": 7,
    "waiting": 3,
    "oldestWaitSeconds": 5400,
    "items": [
      {
        "conversationId": "a7f3c2d1-4e58-49b6-8c02-7d1e5f9a3b64",
        "patientId": "3f1c9b0e-2d54-4a7b-9c11-8e2a6d5f4b30",
        "patientName": "João Santos",
        "channel": "whatsapp",
        "reason": "unassigned",
        "assignedTo": null,
        "assignedToName": null,
        "unreadCount": 2,
        "waitingSeconds": 5400,
        "lastMessageAt": "2026-08-24T16:02:10.000Z"
      },
      {
        "conversationId": "c1d9e4b7-3a26-4c85-9e10-6b4f2d8a7c33",
        "patientId": null,
        "patientName": "Ana Lima",
        "channel": "whatsapp",
        "reason": "waiting",
        "assignedTo": "4a1b8e6c-5d72-4931-b0f8-2e7a9c1d4b55",
        "assignedToName": "Maria Souza",
        "unreadCount": 1,
        "waitingSeconds": 780,
        "lastMessageAt": "2026-08-24T17:19:10.000Z"
      }
    ]
  },
  "workload": [
    {
      "userId": "4a1b8e6c-5d72-4931-b0f8-2e7a9c1d4b55",
      "name": "Maria Souza",
      "role": "attendant",
      "activeConversations": 12,
      "unreadMessages": 4,
      "openProposals": 5,
      "pendingApprovals": 1
    }
  ],
  "pendingDecisions": {
    "total": 2,
    "items": [
      {
        "proposalId": "6d9a4c2b-71e5-4f18-8b0a-3c5d2e9f1a44",
        "patientName": "João Santos",
        "createdBy": "4a1b8e6c-5d72-4931-b0f8-2e7a9c1d4b55",
        "createdByName": "Maria Souza",
        "status": "orcamento_enviado",
        "discountPercent": 25,
        "totalPrice": 150.00,
        "createdAt": "2026-08-24T14:40:00.000Z",
        "waitingSeconds": 10330
      }
    ],
    "pagination": { "page": 1, "limit": 25, "total": 2, "totalPages": 1 }
  }
}
```

**Definições — o que cada número significa, sem margem para interpretação:**

| Campo | Definição exata |
|---|---|
| `queue.unassigned` | conversas com `status = 'active'` e `assigned_to IS NULL` |
| `queue.waiting` | conversas com `status = 'active'`, `assigned_to IS NOT NULL` e `unread_count > 0` |
| `queue.oldestWaitSeconds` | maior `waitingSeconds` da fila **inteira**, não só dos itens listados. `null` quando a fila está vazia |
| `queue.items` | união das duas condições acima, `reason` dizendo qual delas casou, ordenada por `waitingSeconds DESC, conversationId ASC`, recortada por `queueLimit` |
| `waitingSeconds` | segundos desde `COALESCE(last_message_at, created_at)` |
| `workload[]` | uma linha por usuário **ativo** de papel `attendant`/`manager`/`admin`, ordenada por `name ASC`. Quem não tem carga aparece **zerado**, não some |
| `activeConversations` | conversas `active` atribuídas a ele |
| `unreadMessages` | soma de `unread_count` dessas conversas |
| `openProposals` | propostas criadas por ele em estágio **não terminal** (`TERMINAL_STATUSES` de `@crm-lab/shared`) |
| `pendingApprovals` | propostas criadas por ele com `approvalStatus = 'pending'` |
| `pendingDecisions` | propostas do tenant com `approvalStatus = 'pending'`, ordenadas por `createdAt ASC` (a mais velha primeiro — é uma fila de decisão), recortadas por `decisionsLimit` |

"Em espera" é `unread_count > 0` de propósito: é o mesmo número que o inbox mostra no badge, e
derivá-lo de "a última mensagem é do paciente" criaria uma segunda definição de "esperando
resposta" no mesmo produto — duas origens para o mesmo número.

`pendingDecisions.total` é a contagem completa (não o tamanho de `items`), e `pagination` é o
`PaginationMeta` padrão descrevendo **sempre a primeira página** (`page: 1`, `limit:
decisionsLimit`). **Este endpoint não pagina** (D-077): não existe `decisionsPage`, e o
`OperationOverviewQuery` não tem onde recebê-lo. O papel de `pagination` aqui é dizer à tela
*quantas decisões ficaram de fora* (`total`, `totalPages`) para ela oferecer o link "ver todas"
— a lista completa e paginável é `GET /proposals` filtrado por aprovação pendente. Um segundo
parâmetro de página não resolveria: a resposta é um retrato único do mesmo instante (D-067) e
pedir a página 2 das decisões refaz fila e carga junto.
`patientId` é `null` em conversa anterior ao backfill de D-059 — a tela só linka para a ficha
quando ele existe.

Este endpoint **não** aplica recorte por atendente: quem chega aqui é gestor ou admin, que já
enxergam todo o laboratório em `/conversations` e `/proposals`. Também **não** gera audit log:
é leitura.

**Erros:** `VALIDATION_ERROR` (400, `queueLimit`/`decisionsLimit` fora da faixa),
`FORBIDDEN` (403, `details.requiredRoles: ["manager","admin"]`)

---

## 8. Insurances (Convênios)

Tela `/settings/insurances` (PAGES.md §10). Módulo novo `/insurances`, mesmo padrão de
`/exams`. Shapes em `shared/types/insurance.types.ts`; tabela `insurances` (SCHEMA.md §18).
Ver D-081/D-082 em `docs/DECISIONS.md`.

**Papéis:** `GET` é para **todos os papéis do tenant** (é o que alimenta o seletor de convênio
em `/budget/new`, usado por qualquer atendente). `POST` e `PATCH` são **manager/admin**.
`platform_operator` → `403` nas três (`denyPlatformOperator()`); rota entra no inventário de
isolamento (`route-tenant-isolation.spec.ts`).

**"Particular" não é uma linha desta tabela** — é a ausência de convênio (`insuranceId: null`
em `POST /proposals`, §3). Um convênio fantasma "Particular" exigiria espelhar `pricePrivate`
em `exam_prices`, criando uma segunda origem para o mesmo número (D-082).

Não existe `DELETE /insurances/:id`: desativar é `PATCH { "isActive": false }` — mesmo padrão
de `/exams` (D-004: preço histórico de propostas antigas referencia o convênio usado).

### GET /insurances

**Query Params:**
```
?active=true              // omitido = ativos e inativos
?search=unimed            // casa NOME e RAZÃO SOCIAL, sem caixa nem acento
?page=1&limit=20          // default page=1, limit=20, máximo 100
?sortBy=name&order=asc    // sortBy: name|type|createdAt|updatedAt
```

**Response (200):**
```json
{
  "insurances": [
    {
      "id": "8f2a1c4b-6d39-4f70-9a12-5c8e3b7d1f06",
      "name": "Unimed Tubarão",
      "officialName": "Unimed de Tubarão Cooperativa de Trabalho Médico",
      "ansCode": "364860",
      "type": "cooperativa",
      "isActive": true,
      "createdAt": "2026-08-30T10:00:00.000Z",
      "updatedAt": "2026-08-30T10:00:00.000Z"
    },
    {
      "id": "b1e2a1c4-6d39-4f70-9a12-5c8e3b7d1f07",
      "name": "SC Saúde",
      "officialName": "Sistema de Assistência à Saúde dos Servidores de SC",
      "ansCode": null,
      "type": "especial",
      "isActive": true,
      "createdAt": "2026-08-30T10:00:00.000Z",
      "updatedAt": "2026-08-30T10:00:00.000Z"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 21, "totalPages": 2 }
}
```

**Erros:** nenhum específico (autenticado + do tenant já basta).

### POST /insurances (manager/admin apenas)
Criar convênio.

**Request:**
```json
{
  "name": "Bradesco Saúde",
  "officialName": "Bradesco Saúde S.A.",
  "ansCode": "005711",
  "type": "seguradora"
}
```
`officialName` e `ansCode` são opcionais (nem todo convênio regional tem registro ANS
confirmado — D-081). `type` ∈ `cooperativa | medicina_grupo | seguradora | autogestao |
especial`.

**Response (201):**
```json
{
  "id": "c2f3b5d6-7e40-4a81-8b13-6d9f4c8e2a17",
  "name": "Bradesco Saúde",
  "officialName": "Bradesco Saúde S.A.",
  "ansCode": "005711",
  "type": "seguradora",
  "isActive": true,
  "createdAt": "2026-08-30T10:05:00.000Z",
  "updatedAt": "2026-08-30T10:05:00.000Z"
}
```

Gera audit log `create_insurance`.

**Erros:** `CONFLICT` (409, `name` duplicado no tenant — corrida coberta por
`isUniqueViolation`, mesmo padrão de `/exams`), `VALIDATION_ERROR` (400, `details.fields`),
`FORBIDDEN` (403, `details.requiredRoles: ["manager","admin"]`)

### PATCH /insurances/:id (manager/admin apenas)
Atualizar convênio, inclusive desativar.

**Request:**
```json
{ "isActive": false }
```

**Response (200):**
```json
{
  "id": "c2f3b5d6-7e40-4a81-8b13-6d9f4c8e2a17",
  "name": "Bradesco Saúde",
  "officialName": "Bradesco Saúde S.A.",
  "ansCode": "005711",
  "type": "seguradora",
  "isActive": false,
  "createdAt": "2026-08-30T10:05:00.000Z",
  "updatedAt": "2026-08-30T10:06:00.000Z"
}
```

Gera audit log `update_insurance`.

**Erros:** `NOT_FOUND` (convênio de outro tenant), `CONFLICT` (409, renomear para nome já
usado), `VALIDATION_ERROR` (400, `details.fields`), `FORBIDDEN` (403,
`details.requiredRoles: ["manager","admin"]`)

---

## 9. Quick Replies (Respostas rápidas)

Textos prontos que a atendente dispara no Composer digitando `/atalho` (Onda 8 §3). São
**do laboratório**, não de quem escreveu: qualquer papel de tenant cria, edita e apaga.

`shortcut` é o que se digita depois da `/` — minúsculo, sem acento e sem espaço
(`^[a-z0-9-]{2,32}$`). O formato é validado, não sugerido: `/Horário Coleta` seria um
atalho que ninguém consegue digitar sem errar.

`platform_operator` não tem caminho para nenhuma destas rotas (PAGES.md §11).

### GET /api/v1/quick-replies
Todas as respostas rápidas do laboratório. Sem paginação: a lista alimenta o menu do
Composer, que precisa dela inteira para filtrar enquanto se digita, e o teto do CHECK
(`shortcut` de 32 caracteres) não é o que limita — o que limita é o uso: uma equipe com
centenas de macros já perdeu a macro.

**Roles:** `attendant`, `manager`, `admin`

**Response (200):**
```json
{
  "quickReplies": [
    {
      "id": "b0b1c2d3-4e5f-4a6b-8c9d-0e1f2a3b4c5d",
      "shortcut": "horariocoleta",
      "title": "Horário de coleta",
      "content": "Nossa coleta é de segunda a sexta, das 6h30 às 11h, sem agendamento.",
      "createdBy": "9f8e7d6c-5b4a-4392-8180-7f6e5d4c3b2a",
      "createdAt": "2026-09-06T12:00:00.000Z",
      "updatedAt": "2026-09-06T12:00:00.000Z"
    }
  ]
}
```

Ordenado por `shortcut` (asc). Envelope de listagem sem `pagination` — é a exceção
explícita ao D-070 que esta seção registra, e a razão está no parágrafo acima.

`createdBy` é `null` quando o usuário que criou a macro foi removido
(`ON DELETE SET NULL`): a macro é do laboratório e sobrevive a quem a escreveu.

**Erros:** `FORBIDDEN` (403, `platform_operator`), `UNAUTHORIZED` (401)

### POST /api/v1/quick-replies
**Roles:** `attendant`, `manager`, `admin`

**Request:**
```json
{
  "shortcut": "horariocoleta",
  "title": "Horário de coleta",
  "content": "Nossa coleta é de segunda a sexta, das 6h30 às 11h, sem agendamento."
}
```

| Campo | Regra |
|-------|-------|
| `shortcut` | obrigatório, `^[a-z0-9-]{2,32}$`, único no tenant |
| `title` | obrigatório, 1–120 caracteres |
| `content` | obrigatório, 1–2000 caracteres |

**Response (201):** o objeto cru (recurso único — D-070), mesmo shape da listagem.

Gera audit log `create_quick_reply`.

**Erros:** `VALIDATION_ERROR` (400) — inclusive para atalho repetido no tenant, com
`details.fields.shortcut`; **não** é `CONFLICT`, porque o que a pessoa precisa corrigir é
um campo do formulário, e não um estado do servidor. `FORBIDDEN` (403,
`platform_operator`), `UNAUTHORIZED` (401)

### PATCH /api/v1/quick-replies/:id
Atualização parcial. Qualquer subconjunto de `shortcut`, `title`, `content`; corpo vazio
devolve a macro inalterada.

**Roles:** `attendant`, `manager`, `admin`

**Request:**
```json
{ "content": "Coleta de segunda a sexta, das 6h30 às 11h. Jejum de 8h para glicemia." }
```

**Response (200):** o objeto cru, com `updatedAt` novo.

Gera audit log `update_quick_reply` (só quando algum valor mudou de fato).

**Erros:** `NOT_FOUND` (404 — inexistente ou de outro tenant, nunca `FORBIDDEN`),
`VALIDATION_ERROR` (400, formato ou atalho repetido), `FORBIDDEN` (403,
`platform_operator`), `UNAUTHORIZED` (401)

### DELETE /api/v1/quick-replies/:id
Apaga de verdade — diferente de convênio e exame, que só desativam. Macro não é
referenciada por proposta nem por histórico: o texto já foi copiado para a mensagem
enviada no momento do uso.

**Roles:** `attendant`, `manager`, `admin`

Restringir a exclusão a gestor foi considerado e descartado: são textos de trabalho,
versionados no audit log, e travar a exclusão só produziria uma lista suja que ninguém
limpa.

**Response:** `204 No Content`

Gera audit log `delete_quick_reply` com o conteúdo apagado em `oldValues` — é o que torna
a exclusão reversível por uma pessoa, já que a linha não fica.

**Erros:** `NOT_FOUND` (404), `VALIDATION_ERROR` (400, `:id` não-uuid), `FORBIDDEN` (403,
`platform_operator`), `UNAUTHORIZED` (401)

---

## 10. LIS Budgets & Imports (Onda 9)

Domínio "Orçamentos do LIS" (spec da fusão CRM Lab + FluxoLab §2.1) — importação de planilha do
LIS, consolidação e leitura dos orçamentos resultantes. Tabelas `lis_imports`/`lis_budgets`
(SCHEMA.md §25/§26). Regras de dedupe, convênio principal e janelas de tempo em
BUSINESS_RULES.md §11. Shapes em `shared/types/lis.types.ts`.

**Papéis:** os `GET`s e `POST /lis-imports` são **manager/admin**; `POST /lis-imports/purge` é
**admin apenas**. `attendant` → `403 FORBIDDEN` com `details.requiredRoles: ["manager","admin"]`
(ou `["admin"]` no purge). `platform_operator` → `403` (`denyPlatformOperator()`); toda rota
desta seção entra no inventário de isolamento (`route-tenant-isolation.spec.ts`).

**Não existe escrita direta em `lis_budgets`** — a única forma de uma linha nascer ou mudar é
por importação de planilha, por sincronização pela API do Bitlab (§10.3, CRMLAB-52) ou por
purge, que apaga todas. `PATCH /proposals/:id/lis-reference` (§3, D-119) grava
`lis_budgets.proposal_id` e é a única outra escrita.

### 10.1 Imports

#### POST /lis-imports
Importa uma planilha `.xlsx` do LIS. Base64 em JSON, mesma disciplina de `POST
/conversations/:id/attachments` (§2d) — Express 4 não faz multipart sozinho.

**Request:**
```json
{
  "fileName": "orcamentos-agosto.xlsx",
  "contentBase64": "UEsDBBQACAAIAA=="
}
```
- `fileName`: 1..255 caracteres (só exibição).
- `contentBase64`: obrigatório, decodificado e checado contra um teto explícito de **10 MiB**
  (`LIS_IMPORT_MAX_BYTES` — planilha real do Santé ≈500KB/≈667KB em base64, bem abaixo do teto;
  o teto é defesa em profundidade, não uma restrição real esperada — ver risco no spec §6).

**Comportamento** (`LisImportService`, SERVICES.md): parser (`lis-spreadsheet.ts`) lê as
colunas com todos os aliases de BUSINESS_RULES.md §11, recusa arquivo sem a coluna `ORCAMENTO`
e arquivo que é PDF disfarçado de xlsx → `VALIDATION_ERROR` com `details.reason` (ver abaixo)
**antes** de gravar qualquer linha em `lis_imports`. Passando a validação: consolida por número
(maior `total_value` vence — BUSINESS_RULES §11), resolve atendente e convênio por linha, e faz
`upsert ON CONFLICT (tenant_id, number)` em `lis_budgets`, em chunks, dentro de uma transação por
chunk. Ao final, grava `lis_imports` com `status: "completed"` e os contadores.

**Response (201):** o `LisImport` criado, cru.
```json
{
  "id": "8c2e1f77-0b13-4a3d-9d54-1f0e6b7a2c19",
  "kind": "import",
  "fileName": "orcamentos-agosto.xlsx",
  "rowsInFile": 512,
  "rowsAccepted": 505,
  "rowsRejected": 7,
  "proposalsWon": 0,
  "proposalsCreated": 0,
  "status": "completed",
  "errorMessage": null,
  "createdBy": "9f8e7d6c-5b4a-4392-8180-7f6e5d4c3b2a",
  "createdAt": "2026-09-12T14:00:00.000Z",
  "finishedAt": "2026-09-12T14:00:03.000Z"
}
```
`proposalsWon` conta as propostas que esta importação levou a `ganho` pela conciliação (D-119,
CRMLAB-52). Era sempre `0` até a Onda 13. `proposalsCreated` conta as propostas de origem
`bitlab` que a rodada criou (CRMLAB-57, D-196); `null` nas linhas anteriores a ele. `status: "failed"` é possível quando a
importação passa da validação de arquivo mas falha durante o processamento (ex.: erro de banco
no meio de um chunk); nesse caso `errorMessage` traz o motivo e `finishedAt` fica preenchido do
mesmo jeito — a linha de `lis_imports` registra a falha, nunca é apagada.

Gera audit log `import_lis_spreadsheet` (`entityType: "lis_import"`) e invalida o cache
`lis:<tenantId>:` (usado por `/lis-budgets/*` e `/reports/executive`).

**Erros:** `VALIDATION_ERROR` (400) com `details.reason` ∈ `pdf_disguised | missing_column |
empty` (arquivo é PDF renomeado; falta a coluna `ORCAMENTO`; planilha sem nenhuma linha de
dado), `MEDIA_TOO_LARGE` (413, acima de 10 MiB), `FORBIDDEN` (403,
`details.requiredRoles: ["manager","admin"]`), `SPREADSHEET_IMPORT_DISABLED` (409, a regra
`lisSource.spreadsheetImport` está desligada — o padrão; checado antes de ler o arquivo, nada é
gravado. CRMLAB-53, D-189).

Desde a D-188 cada linha com `VALOR_PAGO` vira um pagamento no extrato (`lis_budget_payments`) e o
recebido do orçamento é a soma deles com teto na requisição (BUSINESS_RULES.md §11.11). A coluna
`DATA_PAGAMENTO` é lida com a hora, quando a célula tem.

#### GET /lis-imports
Histórico de importações e purges do tenant.

**Query Params:**
```
?page=1&limit=20      // limit máx. 100
```
Ordenação fixa por `createdAt DESC`.

**Response (200):**
```json
{
  "imports": [
    {
      "id": "8c2e1f77-0b13-4a3d-9d54-1f0e6b7a2c19",
      "kind": "import",
      "fileName": "orcamentos-agosto.xlsx",
      "rowsInFile": 512,
      "rowsAccepted": 505,
      "rowsRejected": 7,
      "proposalsWon": 0,
      "status": "completed",
      "errorMessage": null,
      "createdBy": "9f8e7d6c-5b4a-4392-8180-7f6e5d4c3b2a",
      "createdAt": "2026-09-12T14:00:00.000Z",
      "finishedAt": "2026-09-12T14:00:03.000Z"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 6, "totalPages": 1 }
}
```

**Erros:** `FORBIDDEN` (403, `details.requiredRoles: ["manager","admin"]`)

#### GET /lis-imports/latest
Última importação OU purge do tenant (o que a tela usa para "Última atualização em ..."). Recurso
único, cru.

**Response (200):** o mesmo shape de um item de `GET /lis-imports`, **ou `null`** quando o tenant
nunca importou nada — corpo `null`, sem envelope: a tela trata a ausência mostrando "Nenhuma
importação ainda", não um erro.

**Erros:** `FORBIDDEN` (403, `details.requiredRoles: ["manager","admin"]`)

#### POST /lis-imports/purge (admin apenas)
"Limpar base" — apaga **todas** as linhas de `lis_budgets` do tenant. Irreversível; por isso
exige confirmação explícita no corpo, além do papel.

**Request:**
```json
{ "confirm": "LIMPAR" }
```
`confirm` precisa ser exatamente a string `"LIMPAR"` (mesmo texto que a tela do Onda 10 pede para
digitar) → qualquer outro valor ou campo ausente é `VALIDATION_ERROR`. A confirmação é reforçada
no backend de propósito: uma tela nova ou um cliente automatizado não deve conseguir apagar a
base sem repetir a mesma barreira.

**Response (201):** um novo `LisImport` com `kind: "purge"` — o registro histórico do apagamento.
```json
{
  "id": "b1e2a1c4-6d39-4f70-9a12-5c8e3b7d1f07",
  "kind": "purge",
  "fileName": null,
  "rowsInFile": null,
  "rowsAccepted": null,
  "rowsRejected": null,
  "proposalsWon": null,
  "status": "completed",
  "errorMessage": null,
  "createdBy": "9f8e7d6c-5b4a-4392-8180-7f6e5d4c3b2a",
  "createdAt": "2026-09-12T15:00:00.000Z",
  "finishedAt": "2026-09-12T15:00:00.000Z"
}
```

Gera audit log `purge_lis_budgets`. **Bloqueado quando há conciliação** (D-119 item 8): se
qualquer `lis_budgets.proposal_id` do tenant estiver preenchido → `CONFLICT` com
`details.reason: "lis_budgets_reconciled"` e `details.linkedCount`, sem apagar nada.

**Erros:** `VALIDATION_ERROR` (400, `confirm` ausente/errado), `CONFLICT` (409,
`lis_budgets_reconciled`), `FORBIDDEN` (403, `details.requiredRoles: ["admin"]`)

### 10.2 Budgets

**Papéis (CRMLAB-207, D-343):** a Busca Ativa é da equipe do laboratório — `GET /lis-budgets/pending`,
`GET /lis-budgets/pending/summary` e `GET /lis-budgets/filters` (o seletor de atendente da tela)
aceitam **attendant/manager/admin**, com a carteira inteira do tenant (sem recorte pelo usuário
logado). O resto de `/lis-budgets` (Conferência, Resultados, por médico) continua **manager/admin**.
`representative` → `403` nas cinco.

#### GET /lis-budgets
Listagem paginada de orçamentos do LIS — tela de Conferência.

**Query Params:**
```
?page=1&limit=20                          // limit máx. 100
?startDate=2026-08-01&endDate=2026-08-31  // janela de EMISSÃO (issued_on), endDate inclusivo
?attendantId=<uuid>
?insuranceId=<uuid>
?search=joão                              // patient_name, ILIKE
?sortBy=issuedOn|number|totalValue&order=desc
```
Sem datas: últimos 30 dias terminando hoje (mesma regra de `resolvePeriod`, §5).

**Response (200):**
```json
{
  "budgets": [
    {
      "id": "c2f3b5d6-7e40-4a81-8b13-6d9f4c8e2a17",
      "number": "48213",
      "issuedOn": "2026-08-20",
      "patientName": "João Santos",
      "principalInsuranceName": "Unimed Tubarão",
      "totalValue": 452.30,
      "netValue": 452.30,
      "insuranceId": "8f2a1c4b-6d39-4f70-9a12-5c8e3b7d1f06",
      "attendantName": "Maria Souza",
      "attendantId": "4a1b8e6c-5d72-4931-b0f8-2e7a9c1d4b55",
      "requisitionNumber": "REQ-9911",
      "requisitionValue": 452.30,
      "paidValue": 452.30,
      "paidOn": "2026-08-25",
      "proposalId": null,
      "createdAt": "2026-08-21T09:00:00.000Z"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 210, "totalPages": 11 }
}
```
`totalValue` é o bruto e `netValue` o líquido do convênio principal (D-278; sem os campos de
desconto, iguais). `proposalId` é sempre `null` nesta onda (conciliação é Onda 13). Ordenado por `issuedOn DESC`
quando `sortBy` não é enviado.

**Erros:** `VALIDATION_ERROR` (400, datas/`sortBy`/`order` fora do formato), `FORBIDDEN` (403,
`details.requiredRoles: ["manager","admin"]`)

#### GET /lis-budgets/summary
KPIs de Resultados para o período — a mesma conta de `GET /reports/executive` (§5c), mas
recortável por atendente/convênio para o filtro da tela.

**Query Params:**
```
?startDate=2026-08-01&endDate=2026-08-31
?attendantId=<uuid>
?insuranceId=<uuid>
```

**Response (200):**
```json
{
  "period": { "startDate": "2026-08-01", "endDate": "2026-08-31" },
  "issued": {
    "count": 210, "totalValue": 158000, "averageTicket": 752.38,
    "netValue": 151000, "discountValue": 7000, "netAverageTicket": 719.05
  },
  "requisition": { "count": 178, "totalValue": 132000 },
  "paid": { "count": 165, "totalValue": 121000, "averageTicket": 733.33, "conversionQty": 78.57 },
  "byAttendant": [
    { "attendantId": "uuid", "attendantName": "Maria Souza", "issuedCount": 40, "paidCount": 32, "paidValue": 30000 }
  ],
  "byAttendantDetail": [
    { "attendantId": "uuid", "attendantName": "Maria Souza", "issuedCount": 40, "paidCount": 32, "paidValue": 30000 },
    { "attendantId": "uuid2", "attendantName": "João Lima", "issuedCount": 2, "paidCount": 1, "paidValue": 500 }
  ],
  "byInsurance": [
    { "insuranceName": "Unimed Tubarão", "count": 60, "totalValue": 45000, "paidValue": 38000 }
  ]
}
```
Mesmas definições de `issued`/`paid`/`conversionQty` de `GET /reports/executive` (§5c) —
`conversionQty` capado em 100%, `averageTicket` via `average()`, bruto e líquido de `issued`
como em §5c (D-278). `byAttendant`/`byInsurance`
recortados ao top 6 por `paidValue`, mesma regra e mesmo `MIN_ORC_RANKING` de
BUSINESS_RULES.md §11 — inclusive o `paidValue` por convênio descrito em §5c.

- `paidCount` (D-122): requisições pagas do atendente no período — base do `conversionQty` **por
  linha** (`paidCount / issuedCount`, capado em 100%, mesma fórmula do agregado). Novo em ambos
  `byAttendant` e `byAttendantDetail`.
- `byAttendantDetail` (D-122): TODOS os atendentes com orçamento emitido no período — **sem**
  corte de `MIN_ORC_RANKING` e **sem** top-6. Fonte da tabela "Detalhe por atendente" de
  `/results` (PAGES.md §14), que é relatório de comissão (contábil): esconder um atendente por
  baixo volume pagaria comissão errada sem ninguém perceber. `byAttendant` continua existindo,
  inalterado, para o gráfico "Faturamento por atendente" (ranking qualitativo).

**Erros:** `VALIDATION_ERROR` (400), `FORBIDDEN` (403, `details.requiredRoles:
["manager","admin"]`)

#### GET /lis-budgets/pending
Busca Ativa — orçamentos com **requisição** mas **sem pagamento recebido** ainda
(`MAX(paid_value) = 0` por requisição, dedupe de BUSINESS_RULES.md §11).

**Query Params:**
```
?page=1&limit=20
?attendantId=<uuid>
?ageBand=0-7|8-15|16-30|30+
?startDate=2026-10-25&endDate=2026-11-23   (opcionais, D-334)
```
**Período (D-334):** sem `startDate` nem `endDate`, devolve a fila inteira em aberto (como antes).
Com pelo menos um, recorta por `issuedOn` da linha que representa a requisição, **depois** do dedupe,
com a mesma resolução das outras rotas do LIS (falta `endDate` → hoje; falta `startDate` → 30 dias até
`endDate`).

**Response (200):**
```json
{
  "budgets": [
    {
      "id": "c2f3b5d6-7e40-4a81-8b13-6d9f4c8e2a17",
      "number": "48213",
      "patientName": "João Santos",
      "principalInsuranceName": "Unimed Tubarão",
      "totalValue": 452.30,
      "attendantName": "Maria Souza",
      "attendantId": "4a1b8e6c-5d72-4931-b0f8-2e7a9c1d4b55",
      "requisitionNumber": "REQ-9911",
      "requisitionValue": 452.30,
      "issuedOn": "2026-08-20",
      "daysOpen": 12,
      "ageBand": "8-15",
      "proposalId": "9b1e6f2a-3c4d-4e5f-8a7b-1c2d3e4f5a6b",
      "whatsappBlocker": null,
      "activeSearchMessage": { "sentAt": "2026-12-09T18:20:00.000Z", "sentByName": "Thaisy Souza" }
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 34, "totalPages": 2 }
}
```
**Mensagem de busca ativa (CRMLAB-213, D-345):**
- `proposalId`: proposta do CRM vinculada ao orçamento (`lis_budgets.proposal_id`), ou `null`. No
  dedupe por requisição, entre linhas empatadas fica a que tem proposta.
- `whatsappBlocker`: por que o ícone do WhatsApp fica desabilitado — `"no_proposal"` (sem proposta
  vinculada), `"no_phone"` (proposta sem conversa, ou telefone da conversa que não passa em
  `normalizeBrazilianPhone`) ou `null` (dá para enviar).
- `activeSearchMessage`: o **último** envio (`proposals.active_search_message_at`/`_by`), com o
  nome de quem enviou (`null` se o usuário foi apagado), ou `null` se nunca foi enviada.

`daysOpen = CURRENT_DATE - issued_on`, calculado no SQL (mesma disciplina de tempo em UTC de
D-021/D-078 — datas do LIS já são `DATE`, então não há fuso a considerar aqui). `ageBand` é
`daysOpen` recortado nas 4 faixas de BUSINESS_RULES.md §11: `0-7`, `8-15`, `16-30`, `30+`.
Ordenado por `daysOpen DESC` (o mais antigo primeiro — é uma fila de cobrança).

**Erros:** `VALIDATION_ERROR` (400, `ageBand` fora do enum, data fora do formato ou `endDate`
antes de `startDate`), `FORBIDDEN` (403,
`details.requiredRoles: ["attendant","manager","admin"]`, D-343)

#### GET /lis-budgets/pending/summary
Agregado da Busca Ativa por faixa de idade. Alimenta o PDF de Busca Ativa e a seção de busca ativa do
PDF Executivo (a tela não tem mais cartões de topo, D-334).

**Query Params:** `?attendantId=<uuid>`, `?startDate=YYYY-MM-DD`, `?endDate=YYYY-MM-DD` (todos
opcionais; período com a mesma regra de `GET /lis-budgets/pending`, D-334)

**Response (200):**
```json
{
  "total": { "count": 34, "value": 18500 },
  "byAgeBand": {
    "0-7": { "count": 10, "value": 5200 },
    "8-15": { "count": 12, "value": 6800 },
    "16-30": { "count": 8, "value": 4500 },
    "30+": { "count": 4, "value": 2000 }
  }
}
```
`byAgeBand` traz **sempre as 4 chaves**, com `0`/`0` onde não houver linha — mesmo princípio de
`lossReasons` em `/analytics/conversion` (§5): o gráfico não pode ficar com buraco.

**Erros:** `VALIDATION_ERROR` (400, data fora do formato ou `endDate` antes de `startDate`),
`FORBIDDEN` (403, `details.requiredRoles: ["attendant","manager","admin"]`, D-343)

#### GET /lis-budgets/by-doctor (CRMLAB-198, D-336; fonte trocada na D-338)
Faturamento por médico solicitante: o bloco de Resultados e o top 10 do PDF Executivo. Gestor/admin
(o mesmo `router.use` das outras rotas desta seção). Sem cache. **Desde a D-338 (CRMLAB-200) lê
`lis_requisitions`** (todas as requisições do Bitlab, com ou sem orçamento, SCHEMA §54), não mais
`lis_budgets`. O shape não mudou.

**Query Params:**
```
?startDate=2026-11-01&endDate=2026-11-30   // mesma resolução de período do summary (resolvePeriod)
?insuranceId=<uuid>&attendantId=<uuid>     // mesmos filtros do summary
?responsibleId=<uuid>                      // só médicos cadastrados dessa carteira (doctors.responsible_user_id)
```

**Response (200):**
```json
{
  "period": { "startDate": "2026-11-01", "endDate": "2026-11-30" },
  "rows": [
    {
      "doctorKey": "crm:CRM:12345:SC",
      "doctorName": "Dra. Ana Souza",
      "council": "CRM", "crm": "12345", "uf": "SC",
      "identified": true,
      "doctorId": "uuid", "responsibleName": "Fátima",
      "requisitionCount": 14, "requisitionValue": 3210.5,
      "paidCount": 12, "paidValue": 2890
    },
    {
      "doctorKey": null, "doctorName": null, "council": null, "crm": null, "uf": null,
      "identified": false, "doctorId": null, "responsibleName": null,
      "requisitionCount": 3, "requisitionValue": 410, "paidCount": 2, "paidValue": 300
    }
  ],
  "totals": { "requisitionCount": 17, "requisitionValue": 3620.5, "paidCount": 14, "paidValue": 3190 }
}
```
- **Requisição** (`requisitionCount`/`requisitionValue`): as requisições com **data da requisição**
  (`requested_on`) no período. O valor é o do paciente (líquido) + o do convênio (BUSINESS_RULES
  §11.13).
- **Recebido** (`paidCount`/`paidValue`): soma dos pagamentos `ativo` do paciente com data no
  período; `paidCount` conta as requisições com algum desses pagamentos. Um médico pode ter
  `requisitionCount: 0` e `paidValue > 0`.
- **Uma linha por requisição**, sem dedupe: a API manda cada requisição uma vez.
- **`identified`:** CRM com pelo menos 3 dígitos e UF. A chave é `crm:<conselho>:<número>:<uf>`.
- **Coringa do Bitlab:** CRM com menos de 3 dígitos (o CRM `1`, usado quando não há pedido médico
  ou quando pediu a enfermagem). Uma linha só, `doctorKey: "no-doctor"`, com nome, conselho, CRM e
  UF `null`.
- **Sem médico:** `doctorKey: null`, uma linha só.
- **`doctorId`:** cadastro casado por CRM + UF, só com o conselho `CRM` ou `null` (D-335 item 5).
  `responsibleName` é o nome do representante da carteira.
- **Filtros:** `insuranceId` e `attendantId` valem sobre o convênio e o usuário da requisição,
  resolvidos pelo nome como no import (§11.4/§11.6).
- **Ordem:** `requisitionValue` desc, `paidValue` desc, nome (D-338 item 4). Sem top N e sem o
  mínimo de `MIN_ORC_RANKING`.
- **`totals`:** a soma das linhas devolvidas. **Não** bate com os KPIs `requisition`/`paid` do
  summary, que continuam só com orçamentos (D-338 item 1).

**Erros:** `VALIDATION_ERROR` (400), `FORBIDDEN` (403).

#### GET /lis-budgets/filters
Opções para os seletores de filtro das telas de Resultados/Conferência/Busca Ativa — evita cada
tela duplicar a query de "quais atendentes/convênios aparecem nos orçamentos do LIS".

**Response (200):**
```json
{
  "attendants": [
    { "id": "4a1b8e6c-5d72-4931-b0f8-2e7a9c1d4b55", "name": "Maria Souza" }
  ],
  "insurances": [
    { "id": "8f2a1c4b-6d39-4f70-9a12-5c8e3b7d1f06", "name": "Unimed Tubarão" }
  ],
  "issuedOnRange": { "min": "2025-01-05", "max": "2026-08-30" }
}
```
`attendants` e `insurances` listam só quem **aparece em algum `lis_budgets`** do tenant (não o
cadastro inteiro de `/attendants`/`/insurances`) — ordenados por nome. `issuedOnRange` é `null`
nos dois campos quando `lis_budgets` está vazio (tenant que nunca importou).

**Erros:** `FORBIDDEN` (403, `details.requiredRoles: ["attendant","manager","admin"]`, D-343)

---

### 10.3 Integração LIS pela API do Bitlab (CRMLAB-52, D-185)

Configuração e disparo da sincronização dos orçamentos pela API de Orçamentos do Bitlab. Tabela
`lis_sync_settings` (SCHEMA.md §31). Serviço `LisSyncService` (SERVICES.md §24). Shapes em
`shared/types/lis.types.ts`. O dado que entra aparece em `/lis-budgets` e no histórico de
`GET /lis-imports` com `kind: "sync"` (§10.1).

**Papéis:** `GET` e `POST .../sync` são **manager/admin** (mesmo corte de `POST /lis-imports`).
`PATCH` é **admin**, porque mexe em credencial. `attendant` → `403 FORBIDDEN`.
`platform_operator` → `403`. Todas entram no inventário de isolamento.

**A chave nunca volta** (mesma regra de §6, D-064): a resposta traz `apiKeyMasked` e
`apiKeySet`, nunca o valor.

#### GET /settings/lis-integration

**Response (200):**
```json
{
  "enabled": true,
  "apiKeySet": true,
  "apiKeyMasked": "••••••••6y6M",
  "watermark": "2026-09-25T13:30:00.000Z",
  "lastRunAt": "2026-09-25T14:00:00.000Z",
  "lastSuccessAt": "2026-09-25T14:00:00.000Z",
  "lastError": null,
  "running": false,
  "intervalSeconds": 30,
  "requisitions": {
    "watermark": "2026-11-28 13:00:04",
    "initialLoad": { "since": "2026-01-01", "nextDay": null, "done": true },
    "lastRunAt": "2026-11-28T16:00:00.000Z",
    "lastSuccessAt": "2026-11-28T16:00:09.000Z",
    "lastError": null,
    "running": false,
    "scheduleTimes": ["07:00", "13:00"],
    "total": 41230
  }
}
```
- **`requisitions`** (CRMLAB-200, D-338): situação da sincronização de requisições, que usa a
  mesma chave e o mesmo `enabled`.
  - `initialLoad.done` = a carga inicial terminou (há marca d'água);
  - `initialLoad.nextDay` = o próximo dia que a carga vai ler (`null` se não começou ou terminou).
    A tela mostra o progresso entre `since` e hoje;
  - `watermark` é `YYYY-MM-DD HH:mm:ss`, horário de Brasília;
  - `scheduleTimes` são os horários do agendador, de Brasília, e vêm `[]` quando ele está
    desligado neste servidor (hml);
  - `total` é o número de requisições gravadas no tenant;
  - `lastError` é a mensagem pronta para a tela e **não** desliga a sincronização de orçamentos.
- Sem linha em `lis_sync_settings`: `enabled: false`, `apiKeySet: false`, `apiKeyMasked: null` e
  datas `null`. O `GET` não grava nada (D-065).
- `lastError` é a mensagem em português da última falha, pronta para a tela (`"O Bitlab recusou a
  chave de acesso. A sincronização foi desligada."`). Nunca traz a chave nem o corpo cru da
  resposta. Volta a `null` na primeira rodada bem-sucedida.
- `running`: há uma rodada em andamento agora (trava em memória, D-185 item 5).
- `intervalSeconds` (D-249, substitui `intervalMinutes`): `LIS_SYNC_INTERVAL_MS / 1000`, só para a
  tela dizer "a cada 30 s" / "a cada 2 min". `0` = agendador desligado neste servidor (hml).
- `lastFullScanOn` **saiu** (CRMLAB-80, D-253): sem releitura diária de 90 dias, não há o que
  mostrar. A coluna `last_full_scan_on` voltou a ser gravada pela rede diária da D-304 (CRMLAB-133),
  mas continua fora da API.

#### PATCH /settings/lis-integration (admin)

**Request** (parcial; campo ausente preserva):
```json
{ "enabled": true, "apiKey": "sante_orcamento_..." }
```
- `apiKey`: `string` (1..512, sem espaço nas pontas) grava, `null` apaga, ausente preserva, `""` →
  `VALIDATION_ERROR` (mesma semântica de segredo de §6).
- Apagar a chave (`apiKey: null`) **desliga** a sincronização na mesma escrita.
- `enabled: true` sem chave gravada nem enviada → `VALIDATION_ERROR` com
  `details.fields.enabled: "requires_api_key"`.
- Trocar a chave **não** zera a `watermark`: a mesma base do mesmo laboratório continua de onde
  parou.

**Response (200):** o mesmo shape do `GET`.

Gera audit log `update_lis_integration`, com `"[REDACTED]"` no lugar da chave em
`oldValues`/`newValues`.

**Erros:** `VALIDATION_ERROR` (400), `FORBIDDEN` (403, `details.requiredRoles: ["admin"]`)

#### POST /settings/lis-integration/sync
"Sincronizar agora". Roda uma rodada completa e responde quando ela termina. A rodada tem teto
de páginas (D-185 item 2), e cada chamada ao Bitlab tem timeout de 15 s.

**Request:** corpo vazio.

**Response (200):** o resultado da rodada. **Falha do Bitlab não é erro HTTP**: é resultado, e a
tela mostra (`status: "failed"`).
```json
{
  "status": "completed",
  "received": 42,
  "importId": "8c2e1f77-0b13-4a3d-9d54-1f0e6b7a2c19",
  "rowsAccepted": 42,
  "proposalsWon": 3,
  "proposalsCreated": 5,
  "watermark": "2026-09-25T14:02:11.000Z",
  "error": null,
  "settings": { "enabled": true, "apiKeySet": true, "...": "mesmo shape do GET" }
}
```
- `status`: `completed` | `failed`. Em `failed`, `error` traz `{ kind, message }`, com
  `kind` ∈ `auth` (403 do Bitlab, que também desliga a sincronização) | `unavailable` (timeout,
  rede, 5xx) | `contract` (resposta fora do contrato de SERVICES.md §24.1) | `rejected` (400 do
  Bitlab: `PARAMETROS_INVALIDOS`/`PERIODO_INVALIDO`, o que indica bug nosso).
- `received: 0` → `importId: null` (rodada vazia não grava `lis_imports`, D-185 item 4).
- `settings` evita um segundo `GET` para atualizar a tela.

Gera audit log `run_lis_sync` (quem disparou, `status`, `received`). As rodadas do agendador não
geram audit: são do sistema, e o histórico delas é `lis_imports`/`lastRunAt`.

**Erros:** `CONFLICT` (409, `details.reason: "lis_sync_running"` quando já há rodada em andamento
para o tenant; `"lis_sync_not_configured"` quando a sincronização está desligada ou sem chave),
`FORBIDDEN` (403, `details.requiredRoles: ["manager","admin"]`)

#### POST /settings/lis-integration/requisitions/sync (CRMLAB-200, D-338)
"Sincronizar requisições agora". Manager/admin. **Responde na hora e roda em segundo plano**: a
carga inicial (de `LIS_REQUISITIONS_SINCE` até hoje, um dia por chamada) leva de 10 a 15 minutos.
A rodada é a mesma do agendador: carga inicial enquanto ela não termina, e incremental depois.

**Request:** corpo vazio.

**Response (202):** o mesmo shape do `GET`, com `requisitions.running: true`. A tela acompanha
pelo `GET` até `running` voltar a `false` e mostra `requisitions.lastError`, se houver. Falha do
Bitlab não é erro HTTP.

Gera audit log `run_lis_requisitions_sync` (quem disparou). As rodadas do agendador não geram audit.

**Erros:** `CONFLICT` (409, `details.reason: "lis_requisitions_sync_running"` quando já há rodada
de requisições em andamento no tenant; `"lis_sync_not_configured"` quando a sincronização está
desligada ou sem chave), `FORBIDDEN` (403, `details.requiredRoles: ["manager","admin"]`)

## 11. Sales (Vendas + Comissão — Onda 9)

Vendas avulsas de exame/check-up, herdadas do FluxoLab — base do cálculo de comissão (percentuais
de §6b). Tabela `sales` (SCHEMA.md §27). Shapes em `shared/types/lis.types.ts`.

**Papéis e escopo (D-112):** atendente vê e lança **só as próprias vendas** — o recorte é
`attendants.user_id = ctx.userId`, não `role`. Um atendente cujo login **não** está ligado a
nenhuma linha de `attendants` (D-112: o vínculo é manual, feito por manager/admin em `PATCH
/attendants/:id`) recebe `SALE_ATTENDANT_NOT_LINKED` (403) em `POST /sales` e lista vazia em
`GET /sales` — nunca um erro genérico. Manager/admin veem e lançam venda para **qualquer**
atendente do tenant. `platform_operator` → `403` (`denyPlatformOperator()`).

### GET /sales

**Query Params:**
```
?page=1&limit=20                 // limit máx. 100
?startDate=2026-08-01&endDate=2026-08-31   // soldOn, endDate inclusivo
?attendantId=<uuid>              // ignorado para role=attendant (sempre a própria)
?kind=exams|checkup
```

**Response (200):**
```json
{
  "sales": [
    {
      "id": "d3f4c6e7-8f51-4b92-9c24-7e0a5d9c3b28",
      "attendantId": "4a1b8e6c-5d72-4931-b0f8-2e7a9c1d4b55",
      "attendantName": "Maria Souza",
      "soldOn": "2026-08-20",
      "code": "V-1029",
      "value": 340.00,
      "exams": "Hemograma, Glicose",
      "kind": "exams",
      "createdBy": "4a1b8e6c-5d72-4931-b0f8-2e7a9c1d4b55",
      "createdAt": "2026-08-20T11:00:00.000Z"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 58, "totalPages": 3 }
}
```
Ordenado por `soldOn DESC, createdAt DESC`.

**Erros:** `FORBIDDEN` (403, `platform_operator`)

### POST /sales

**Request:**
```json
{
  "attendantId": "4a1b8e6c-5d72-4931-b0f8-2e7a9c1d4b55",
  "soldOn": "2026-08-20",
  "code": "V-1029",
  "value": 340.00,
  "exams": "Hemograma, Glicose",
  "kind": "exams"
}
```
- `attendantId`: **obrigatório para manager/admin**; para `attendant`, **ignorado se enviado** —
  o backend resolve pelo próprio vínculo (`attendants.user_id = ctx.userId`). Enviar um
  `attendantId` diferente do próprio, sendo `attendant`, é `VALIDATION_ERROR` (não é permitido
  lançar venda em nome de outra pessoa por essa rota).
- `soldOn`: `YYYY-MM-DD`, não futura.
- `code`: opcional, máx. 50.
- `value`: numérico, `> 0`.
- `exams`: opcional, texto livre, máx. 2000.
- `kind` ∈ `exams | checkup`.

**Response (201):** o `Sale` criado, cru (mesmo shape dos itens de `GET /sales`).

**Erros:** `VALIDATION_ERROR` (400, `details.fields`), `SALE_ATTENDANT_NOT_LINKED` (403 — login
de `attendant` sem vínculo em `attendants`), `NOT_FOUND` (404, `attendantId` de outro tenant ou
inexistente), `FORBIDDEN` (403, `platform_operator`)

### DELETE /sales/:id
Apaga de verdade — mesma disciplina de `quick_replies` (§9): venda lançada errada é corrigida
apagando e relançando, não há histórico dependente da linha.

**Escopo:** atendente só apaga a própria venda (mesmo recorte de `GET`); manager/admin apagam
qualquer uma do tenant.

**Response:** `204 No Content`

Gera audit log `delete_sale` com o conteúdo apagado em `oldValues`.

**Erros:** `NOT_FOUND` (404 — inexistente, de outro tenant ou fora do recorte do atendente),
`FORBIDDEN` (403, `platform_operator`)

### GET /sales/summary
Total de vendas e comissão calculada para o período — cartão da tela `/sales`.

**Query Params:**
```
?startDate=2026-08-01&endDate=2026-08-31
?attendantId=<uuid>              // manager/admin apenas; ignorado para attendant (sempre a própria)
```

**Response (200):**
```json
{
  "period": { "startDate": "2026-08-01", "endDate": "2026-08-31" },
  "byKind": {
    "exams": { "count": 40, "value": 12000, "commissionValue": 180.00 },
    "checkup": { "count": 8, "value": 4000, "commissionValue": 60.00 }
  },
  "totalValue": 16000,
  "commissionTotal": 240.00,
  "byAttendant": [
    {
      "attendantId": "uuid",
      "attendantName": "Maria Souza",
      "byKind": {
        "exams": { "count": 10, "value": 3000, "commissionValue": 45.00 },
        "checkup": { "count": 2, "value": 1000, "commissionValue": 15.00 }
      },
      "totalValue": 4000,
      "commissionTotal": 60.00
    }
  ]
}
```
`commissionValue` de cada `kind` = `toMoney(value × commissionPct / 100)` — os percentuais de
§6b (`commissionExamsPct`/`commissionCheckupPct`; **`commissionBudgetPct` não entra aqui**, é
comissão sobre orçamento conciliado, Onda 13). `commissionTotal` é a soma dos dois
`commissionValue`, nunca recalculada por outro caminho (BUSINESS_RULES §5/§11).

- `byAttendant` (D-122): presente SÓ quando manager/admin consulta sem `attendantId` (visão do
  tenant inteiro) — fonte da tabela "Detalhe por atendente" de `/results` (PAGES.md §14),
  combinada no cliente com `LisBudgetsSummary.byAttendantDetail`. Ausente (`undefined`, não
  `[]`) para `attendant` e para chamadas já filtradas por `attendantId` — não haveria "detalhe
  por atendente" de uma lista de um só.

**Erros:** `VALIDATION_ERROR` (400), `FORBIDDEN` (403, `platform_operator`)

---

## 12. Attendants (Onda 9)

Cadastro do atendente do LIS (D-112) — no FluxoLab era só um nome de planilha; aqui ganha linha
própria, ligável opcionalmente a um login do CRM. Tabela `attendants` (SCHEMA.md §24). Shapes em
`shared/types/lis.types.ts`.

**Papéis:** `GET`, `POST` e `PATCH` são **manager/admin**. `attendant` → `403 FORBIDDEN` com
`details.requiredRoles: ["manager","admin"]`. `platform_operator` → `403`. **Sem `DELETE`**
(D-004): `lis_budgets` e `sales` referenciam o atendente; desativação é `PATCH { isActive:
false }`.

### GET /attendants

**Query Params:**
```
?page=1&limit=20          // limit máx. 100
?active=true              // omitido = ativos e inativos
?search=maria             // nome, sem caixa/acento (mesma dobra do catálogo)
```

**Response (200):**
```json
{
  "attendants": [
    {
      "id": "4a1b8e6c-5d72-4931-b0f8-2e7a9c1d4b55",
      "name": "Maria Souza",
      "isActive": true,
      "userId": "7c3d5f92-1a48-4c60-8e21-9b5d7a3f2c11",
      "userName": "Maria Souza",
      "createdAt": "2026-09-01T10:00:00.000Z",
      "updatedAt": "2026-09-01T10:00:00.000Z"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 12, "totalPages": 1 }
}
```
`userName` é `null` quando `userId` é `null` (atendente sem login ligado — o caso comum logo
após a migração do Santé, D-120, antes de alguém religar cada linha). Ordenado por `name ASC`.

**Erros:** `FORBIDDEN` (403, `details.requiredRoles: ["manager","admin"]`)

### POST /attendants

**Request:**
```json
{ "name": "Ana Lima", "userId": null }
```
- `name`: 1..255. Deduplicado por `foldedName` (`lower` + espaços colapsados, SCHEMA.md §24) —
  criar "ana lima" quando "Ana Lima" já existe é `CONFLICT`, não uma segunda linha.
- `userId`: opcional/anulável. Quando enviado, precisa ser um `users.id` **ativo** do mesmo
  tenant, com papel de laboratório (`attendant | manager | admin`) → senão `VALIDATION_ERROR`.
  Já ligado a outro atendente → `CONFLICT` (`UNIQUE (tenant_id, user_id)`).

**Response (201):** o `Attendant` criado, cru (mesmo shape dos itens de `GET`).

Gera audit log `create_attendant`.

**Erros:** `VALIDATION_ERROR` (400, `details.fields`), `CONFLICT` (409 — nome duplicado por
`foldedName`, ou `userId` já vinculado a outro atendente), `FORBIDDEN` (403,
`details.requiredRoles: ["manager","admin"]`)

### PATCH /attendants/:id
Atualização parcial, inclusive o vínculo com o login e a desativação.

**Request:** (todos opcionais, ao menos um)
```json
{ "isActive": false, "userId": "7c3d5f92-1a48-4c60-8e21-9b5d7a3f2c11" }
```
Mesmas validações do `POST` para `name`/`userId`. Enviar `userId: null` **desliga** o vínculo
(o atendente continua existindo, só sem login associado) — é assim que se desfaz uma ligação
feita por engano na migração do Santé.

**Response (200):** o `Attendant` atualizado, cru.

Gera audit log `update_attendant`.

**Erros:** `VALIDATION_ERROR` (400), `NOT_FOUND` (404 — inexistente ou de outro tenant),
`CONFLICT` (409), `FORBIDDEN` (403, `details.requiredRoles: ["manager","admin"]`)

---

## 13. Doctors (Médicos solicitantes — Visitação Médica, CRMLAB-86)

Tela `/visitation/doctors` (PAGES.md §22). Módulo `/doctors`; shapes em
`shared/types/doctor.types.ts`; tabela `doctors` (SCHEMA.md §35). Regras em BUSINESS_RULES §12 e
D-255. Base do épico CRMLAB-85: a agenda de visitas vai referenciar `Doctor.id`.

**Papéis (D-329, revoga D-255 item 3):** todas as rotas de `/doctors` exigem
`representative`, `manager` ou `admin` (`requireRoles(...VISITATION_ROLES)`). **`attendant` →
`403 FORBIDDEN`** com `details.requiredRoles: ["representative","manager","admin"]`;
`platform_operator` → `403` (`denyPlatformOperator()`). Entram no inventário de isolamento
(`route-tenant-isolation.spec.ts`): médico de outro tenant → `404 NOT_FOUND`. **Exceção:**
`GET /doctors/lookup` (busca do formulário de proposta, D-329 item 12) vale para todo papel do
laboratório, inclusive `attendant`.

### GET /doctors/lookup (D-329 item 12 — todo papel do laboratório)

Busca de médico para vincular à proposta (`DoctorPicker`, PAGES.md "Formulário de proposta").
**Sem recorte de carteira**; só médicos **ativos** do tenant, ordenados por nome.

**Query:** `search` (obrigatório, 2–100 caracteres; nome sem acento/caixa ou dígitos do CRM),
`limit` (1–20, padrão 8). Shapes `DoctorLookupQuery` / `DoctorLookupResponse` em
`shared/types/doctor.types.ts`.

**Resposta 200:**
```json
{ "doctors": [{ "id": "uuid", "name": "Dra. Júlia Costa", "crm": "12345", "crmUf": "SC", "specialty": "Ginecologia" }] }
```
Só esses cinco campos. **Erros:** `VALIDATION_ERROR` (400, `search` curto/ausente, `limit` fora da
faixa), `FORBIDDEN` (403, `platform_operator`).

**Escopo por carteira (D-329 item 4):** gestor e admin veem e alteram **todos** os médicos do
laboratório. O **representante** só alcança os médicos da **própria carteira**
(`responsible.id === ele`): médico de outra carteira → **`404 NOT_FOUND`** em todas as rotas
(detalhe, `PATCH`, inativar/reativar, linha do tempo e registros manuais), e a listagem já vem
recortada. `GET /doctors/portfolios` e `POST /doctors/transfer` são **só gestor/admin**
(representante → `403`).

Não existe `DELETE`: inativar é `POST /doctors/:id/inactivate`.

**Objeto `Doctor`** (o mesmo em todas as respostas):
```json
{
  "id": "5b0c8a2e-3f41-4d7a-9c61-2e8f4a7b1d90",
  "name": "Dra. Júlia Costa",
  "council": "CRM",
  "crm": "12345",
  "crmUf": "SC",
  "specialty": "Ginecologia",
  "clinic": "Clínica Vida",
  "address": "Rua Lauro Müller, 100 — Tubarão",
  "phone": "(48) 99999-0000",
  "email": "julia@clinicavida.com.br",
  "contactName": "Marta (secretária)",
  "visitPreference": "Terças à tarde",
  "notes": null,
  "responsible": { "id": "7c3d5f92-1a48-4c60-8e21-9b5d7a3f2c11", "name": "Ana Lima" },
  "isActive": true,
  "createdAt": "2026-10-02T13:00:00.000Z",
  "updatedAt": "2026-10-02T13:00:00.000Z"
}
```
`crm` só com dígitos; `crmUf` sempre preenchida quando há `crm`. `council` (CRMLAB-211, D-344):
`"CRM" | "CRN" | "CRO" | "CRBM" | "OUTRO"`, preenchido se e só se há `crm` — `crm`/`crmUf` são o
número e a UF desse conselho; o mesmo campo vai no item de `GET /doctors/lookup`, no `doctor` da
visita e no médico esquecido do relatório de visitação. `responsible: null` = sem responsável.

### GET /doctors

**Query Params:**
```
?search=julia             // nome sem caixa nem acento OU CRM pelos dígitos do termo ("12.345" acha 12345)
?active=true              // omitido = ativos e inativos (a tela abre em "Ativos")
?responsibleId=<uuid>     // só a carteira desse usuário
?unassigned=true          // D-329: sem responsável, responsável de perfil inelegível (não é
                          // representative/manager/admin) ou inativo — o filtro de atribuição do gestor
?page=1&limit=20          // default page=1, limit=20, máximo 100
?sortBy=name&order=asc    // sortBy: name|createdAt|updatedAt (default name asc)
```

**Response (200):** `{ "doctors": [Doctor], "pagination": { "page", "limit", "total", "totalPages" } }`

Para o **representante** a lista é sempre recortada pela carteira dele; os filtros se somam ao
recorte (`?responsibleId=<outro>` ou `?unassigned=true` devolvem lista vazia, não erro).

**Erros:** `VALIDATION_ERROR` (400, `responsibleId` não-uuid etc.), `FORBIDDEN` (403, `attendant`)

### GET /doctors/portfolios (D-329 — gestor/admin)

Carteiras: quantos médicos cada responsável tem. Tela `/visitation/portfolios` (PAGES.md §22c).
Shapes `DoctorPortfolio` / `ListDoctorPortfoliosResponse` em `shared/types/doctor.types.ts`.

**Response (200):**
```json
{
  "portfolios": [
    {
      "responsible": { "id": "7c3d…", "name": "Carla Souza", "role": "representative" },
      "doctorCount": 12,
      "activeDoctorCount": 11
    }
  ],
  "unassigned": { "doctorCount": 3, "activeDoctorCount": 3 }
}
```
- **Linhas:** todo **representante ativo** (mesmo com zero médicos) + todo usuário **ativo** de perfil
  elegível (`representative`/`manager`/`admin`) que é responsável por ao menos um médico. Ordem por
  nome.
- **`unassigned`:** os médicos sem responsável, com responsável de perfil inelegível (atendente) ou
  inativo — o mesmo recorte de `?unassigned=true`. Cada médico conta **uma vez** (numa linha ou aqui).
- `doctorCount` conta ativos e inativos; `activeDoctorCount`, só os ativos.
- **`abc: { "A": n, "B": n, "C": n, "unclassified": n }`** — corte pela classificação ABC dos médicos
  **ativos** (CRMLAB-193, D-333 item 7): soma `activeDoctorCount`. `unclassified` = médico com
  `abcClass: null` (ainda não calculado — novo, até o próximo recálculo diário). Vem **sempre**, em
  cada linha e em `unassigned`; continua opcional no shape (`DoctorPortfolioCounts.abc?`) só por
  compatibilidade. Ex.: `"abc": { "A": 2, "B": 3, "C": 6, "unclassified": 0 }`.

**Erros:** `FORBIDDEN` (403 — `attendant`, `representative`, `platform_operator`)

### POST /doctors/transfer (D-329 — gestor/admin)

Transferência em lote de médicos para outro responsável. Também é o caminho para **atribuir** os
médicos sem responsável.

**Request:**
```json
{ "doctorIds": ["5b0c…", "9a1e…"], "toUserId": "7c3d…", "includeFutureVisits": true }
```
- `doctorIds`: 1 a 200 uuids, sem repetição. Algum inexistente ou de outro tenant → **`404
  NOT_FOUND`** e **nada** muda (tudo ou nada, uma transação, médicos travados com `FOR UPDATE`).
- `toUserId`: usuário **ativo** do mesmo laboratório e de perfil elegível; senão `VALIDATION_ERROR`
  em `toUserId`.
- Médico que já é do destino é ignorado (não conta, sem audit).
- `includeFutureVisits` (default `false`): leva junto as visitas **`agendada`** com data **no futuro**
  desses médicos **cujo responsável era o responsável anterior do médico**. Visita de cobertura
  (responsável diferente do dono da carteira) não muda.

**Response (200):** `{ "transferredDoctors": 2, "movedVisits": 3 }` (resposta composta).

Audit: `transfer_doctor` por médico (`entityType: "doctor"`, `oldValues: { responsibleId }`,
`newValues: { responsibleId, movedVisitIds }`) e `transfer_visit` por visita levada
(`entityType: "visit"`, `oldValues/newValues: { responsibleId }`).

**Erros:** `VALIDATION_ERROR` (400), `NOT_FOUND` (404), `FORBIDDEN` (403 — `attendant`,
`representative`, `platform_operator`)

### GET /doctors/:id
**Response (200):** o `Doctor`, cru. **Erros:** `NOT_FOUND` (404 — inexistente ou de outro tenant),
`VALIDATION_ERROR` (400, `:id` não-uuid)

### POST /doctors
**Request:** só `name` é obrigatório.
```json
{
  "name": "Dra. Júlia Costa",
  "council": "CRM",
  "crm": "CRM 12.345",
  "crmUf": "sc",
  "specialty": "Ginecologia",
  "clinic": "Clínica Vida",
  "address": "Rua Lauro Müller, 100 — Tubarão",
  "phone": "(48) 99999-0000",
  "email": "julia@clinicavida.com.br",
  "contactName": "Marta (secretária)",
  "visitPreference": "Terças à tarde",
  "notes": null,
  "responsibleId": "7c3d5f92-1a48-4c60-8e21-9b5d7a3f2c11"
}
```
- Texto com espaço em volta é aparado; vazio ou `null` vira `null`.
- `crm` → só dígitos (até 10); `crmUf` → maiúscula, uma das 27 UFs. **`crm` sem `crmUf` →
  `VALIDATION_ERROR`** (`details.fields.crmUf`).
- `council` (D-344): um de `CRM`, `CRN`, `CRO`, `CRBM`, `OUTRO`. Com `crm` e sem `council`, vale
  `CRM`; sem `crm`, o conselho fica `null` (o que vier é ignorado).
- `email`, quando preenchido, tem de ser e-mail.
- `responsibleId` (**obrigatório desde D-329** para gestor/admin): usuário **ativo** do **mesmo**
  laboratório com perfil `representative`, `manager` ou `admin`; ausente, `null` ou fora disso →
  `VALIDATION_ERROR` (`details.fields.responsibleId`). **Representante:** ausente = ele mesmo; outro
  usuário → `VALIDATION_ERROR` (só cadastra na própria carteira).
- Campo fora da lista (ex.: `isActive`) → `VALIDATION_ERROR` (schema estrito).

**Response (201):** o `Doctor`, cru. Gera audit log `create_doctor` (`newValues` com todos os
campos; responsável como `responsibleId`).

**Erros:** `VALIDATION_ERROR` (400, `details.fields`), **`DOCTOR_CRM_ALREADY_EXISTS`** (409 — (conselho,
número, UF) já usado por outro médico do laboratório, ativo ou inativo; `details: { council, crm,
crmUf, existingDoctor: { id, name, isActive } }`), `FORBIDDEN` (403, `platform_operator`)

### PATCH /doctors/:id
Parcial: mesmos campos e validações do `POST`, todos opcionais. `null` (ou `""`) limpa o campo;
`crm: null` limpa o CRM (a UF pode ir junto). O par CRM/UF é validado **depois** de juntar com o
que já está gravado: `{ "crm": "999" }` vale se o médico já tem UF; `{ "council": "CRN" }` troca só o
conselho de quem já tem número. O responsável só é revalidado
quando **muda** — um médico cujo responsável foi desativado continua editável. `isActive` **não**
passa aqui (→ `VALIDATION_ERROR`).

**D-329:** um `PATCH` que muda algo e deixa o médico **sem responsável** (`responsibleId: null` ou
médico antigo que já não tinha) ou com responsável de **perfil inelegível** (ex.: atendente,
inalterado) → `VALIDATION_ERROR` em `responsibleId` — quem edita precisa atribuir. Responsável
**inativo** e inalterado continua tolerado. O **representante** só edita médico da carteira dele e
não troca o responsável para outra pessoa (`VALIDATION_ERROR`); médico de outra carteira → `404`.

**Response (200):** o `Doctor` atualizado. Gera audit log `update_doctor` só com os campos que
mudaram (`oldValues`/`newValues`); PATCH sem mudança real não gera audit.

**Erros:** `NOT_FOUND` (404), `VALIDATION_ERROR` (400), `DOCTOR_CRM_ALREADY_EXISTS` (409),
`FORBIDDEN` (403, `platform_operator`)

### POST /doctors/:id/inactivate · POST /doctors/:id/reactivate
Sem corpo. **Idempotentes:** médico já no estado pedido devolve `200` com o mesmo estado e não
grava segundo audit.

**Response (200):** o `Doctor` atualizado. Audit log `inactivate_doctor` / `reactivate_doctor`
(`oldValues: { isActive }`, `newValues: { isActive }`).

**Erros:** `NOT_FOUND` (404), `VALIDATION_ERROR` (400, `:id` não-uuid), `FORBIDDEN` (403,
`platform_operator`)

### Cadastro ampliado (CRMLAB-188, D-328)

Colunas em SCHEMA.md §51; regras em BUSINESS_RULES §12b. **O `Doctor` ganha** (sempre presentes na
resposta):

```json
{
  "specialtyId": "0d0f…", "specialty": "Ginecologia e Obstetrícia",
  "birthDay": 14, "birthMonth": 3, "birthYear": null,
  "acceptsPrivate": true, "monthlyConsultations": 320, "monthlyPrivateConsultations": 120,
  "consultationFee": 350.00,
  "visitHours": [{ "weekdays": [2, 4], "start": "13:30", "end": "15:00" }],
  "visitPreference": "Evitar segunda",
  "isPartner": true, "partnerSince": "2025-03-01", "partnershipNotes": "Indica check-up anual",
  "addressZip": "88701100", "addressStreet": "Rua Lauro Müller", "addressNumber": "100",
  "addressComplement": "Sala 3", "addressDistrict": "Centro", "addressCity": "Tubarão", "addressState": "SC",
  "address": null,
  "secretaryName": "Marta", "secretaryBirthDay": 2, "secretaryBirthMonth": 9, "secretaryBirthYear": 1990,
  "secretaryPhone": "(48) 98888-0000", "secretaryNotes": "Prefere WhatsApp",
  "contactName": "Marta",
  "abcClass": "A", "abcBaseValue": 18450.30, "abcCalculatedAt": "2026-11-21T06:00:00.000Z"
}
```

- `specialty` passa a ser **só leitura**: o nome da especialidade da lista; sem `specialtyId`, o texto
  antigo. `contactName` é **deprecado**, só leitura, espelho de `secretaryName`. `address` (texto
  antigo) continua aceito e devolvido. `visitPreference` é a "observação de horário".
- `visitHours`: `weekdays` 0 = domingo … 6 = sábado, sem repetição, ordenados; `start`/`end` `HH:MM`.
- `abc*` nunca entram no corpo (calculados; `.strict()` recusa).

**Corpo de `POST /doctors` / `PATCH /doctors/:id`** — além dos campos de antes, **menos
`specialty` e `contactName`** (agora → `VALIDATION_ERROR`, schema estrito):
`specialtyId`, `birthDay`, `birthMonth`, `birthYear`, `acceptsPrivate`, `monthlyConsultations`,
`monthlyPrivateConsultations`, `consultationFee`, `visitHours` (substitui a lista; `null`/`[]` limpa),
`isPartner`, `partnerSince`, `partnershipNotes`, `addressZip`, `addressStreet`, `addressNumber`,
`addressComplement`, `addressDistrict`, `addressCity`, `addressState`, `secretaryName`,
`secretaryBirthDay`, `secretaryBirthMonth`, `secretaryBirthYear`, `secretaryPhone`, `secretaryNotes`.
Validação (`VALIDATION_ERROR` com `details.fields.<campo>`; no PATCH vale o estado **depois** de
juntar com o gravado):
- `specialtyId`: especialidade **ativa** do laboratório (manter a atual inativa é permitido).
- Aniversário: dia e mês juntos, data possível (29/02 sem ano vale); ano ≥ 1900 e não futuro, só
  com dia/mês. Mesmo para a secretária.
- Consultas: inteiros ≥ 0; particulares ≤ total; com `acceptsPrivate: false`, particulares vazio ou 0.
  `consultationFee`: decimal ≥ 0, até 2 casas.
- `visitHours`: até 14 faixas; `start < end`.
- `partnerSince`: `YYYY-MM-DD`, não futura.
- `addressZip`: 8 dígitos (pontuação é ignorada); `addressState`: uma das 27 UFs.

**Filtros novos em `GET /doctors`:** `?specialtyId=<uuid>` e `?abcClass=A|B|C`.

#### GET /doctors/specialties
Todos os papéis. `?active=true|false` (omitido = todas). Lista curta, **sem paginação** (exceção ao
envelope, como `/conversations/assignees`), em ordem de nome. Laboratório sem nenhuma especialidade
é semeado aqui com a lista padrão (D-328 item 1).
**Response (200):** `{ "specialties": [{ "id", "name", "isActive" }] }`

#### POST /doctors/specialties (gestor/admin)
**Request:** `{ "name": "Medicina Funcional" }` (1–120, aparado). **Response (201):** a
`DoctorSpecialty`, crua. Audit `create_doctor_specialty`.
**Erros:** `VALIDATION_ERROR` (400), **`DOCTOR_SPECIALTY_ALREADY_EXISTS`** (409 — mesmo nome sem
acento/caixa, ativa ou inativa; `details: { existingSpecialty: { id, name, isActive } }`),
`FORBIDDEN` (403, atendente/`platform_operator`).

#### PATCH /doctors/specialties/:id (gestor/admin)
**Request:** `{ "name"?: string, "isActive"?: boolean }`. Renomear para nome já usado → 409 igual ao
POST. Inativar não mexe nos médicos que já a usam. **Response (200):** a `DoctorSpecialty`. Audit
`update_doctor_specialty` (só o que mudou). Os médicos com a especialidade passam a mostrar o nome
novo (e a coluna antiga `doctors.specialty` deles é atualizada junto — escrita dupla).
**Erros:** `NOT_FOUND` (404 — inexistente ou de outro tenant), `VALIDATION_ERROR` (400),
`DOCTOR_SPECIALTY_ALREADY_EXISTS` (409), `FORBIDDEN` (403).

#### POST /doctors/abc/recalculate (gestor/admin)
Sem corpo. Recalcula a curva ABC do laboratório agora (o agendador faz o mesmo todo dia — D-328
item 9). Desde a D-336 item 7, a base é o **recebido no LIS** nos últimos 12 meses (requisições
casadas por CRM + UF), não mais as propostas ganhas. **Response (200):**
```json
{ "calculatedAt": "2026-11-21T14:02:11.000Z", "windowStart": "2025-11-21T14:02:11.000Z",
  "doctors": 48, "counts": { "A": 6, "B": 9, "C": 33 } }
```
Audit `recalculate_doctor_abc` (`entityType: "doctor_abc"`, `entityId` = tenant, `newValues` = a
resposta). **Erros:** `FORBIDDEN` (403, atendente/`platform_operator`).

#### GET /doctors/:id/revenue (CRMLAB-198, D-336)
Faturamento do médico no LIS, para a ficha. Mesmos papéis e escopo de `GET /doctors/:id`: o
representante só vê a carteira dele; fora dela, ou de outro tenant, é `NOT_FOUND`. **Response (200):**
```json
{ "matched": true, "windowStart": "2025-11-24", "windowEnd": "2026-11-24",
  "requisitionCount": 31, "requisitionValue": 7420.1, "paidCount": 28, "paidValue": 6980,
  "lastRequisitionOn": "2026-11-20" }
```
- A janela é dos **últimos 12 meses** (`DOCTOR_ABC_WINDOW_MONTHS`), a mesma da curva ABC:
  `requisitionValue` é a base dela desde a D-338 (era `paidValue`).
- Lê `lis_requisitions` (D-338): a requisição é contada pela data da requisição e o recebido pela
  data do pagamento, com as mesmas regras de `GET /lis-budgets/by-doctor`. `lastRequisitionOn` é a
  maior data de requisição do médico, de qualquer época.
- **`matched: false`:** o médico não tem CRM + UF no cadastro, e todos os números vêm `0` ou `null`.

**Erros:** `NOT_FOUND` (404), `FORBIDDEN` (403, atendente/`platform_operator`).

As 4 rotas entram no inventário de isolamento (132 → 136). Ficam registradas **antes** de
`/doctors/:id` no router (senão `specialties`/`abc` cairiam na validação de uuid).

### Linha do tempo do médico (CRMLAB-89, D-261)

Tela `/visitation/doctors/:id` (PAGES.md §22b). Shapes em `shared/types/doctor-timeline.types.ts`;
tabela `doctor_interactions` (SCHEMA.md §38); service `DoctorInteractionService` (SERVICES.md §32).
**Mais 4 rotas**, no inventário de isolamento (102 → 106); o feed do CRMLAB-192 (D-332) soma as
3 de comentário (142 → 145). Desde D-329 (revoga D-261 item 8):
`representative`, `manager` e `admin`; atendente → `403`. O representante só alcança a linha do
tempo e os registros de médico **da carteira dele**; fora dela → `404`.
Médico de outro tenant, inexistente, ou registro de **outro médico** no caminho → `404 NOT_FOUND`.

**Objeto `DoctorInteraction`** (registro lançado à mão):
```json
{
  "id": "1f6c2a90-8b7d-4e3a-9c15-6d2e8f0a4b71",
  "doctorId": "5b0c8a2e-3f41-4d7a-9c61-2e8f4a7b1d90",
  "type": "ligacao",
  "occurredAt": "2026-10-03T17:30:00.000Z",
  "description": "Confirmou a visita de terça",
  "createdBy": { "id": "7c3d5f92-1a48-4c60-8e21-9b5d7a3f2c11", "name": "Ana Lima" },
  "updatedBy": null,
  "createdAt": "2026-10-03T17:32:10.000Z",
  "updatedAt": "2026-10-03T17:32:10.000Z"
}
```
`type`: `ligacao` · `email` · `whatsapp` · `visita` (D-347: visita registrada à mão; não é uma
`Visit` da Agenda e não conta no relatório de visitação). `updatedBy: null` = nunca editado.

#### GET /doctors/:id/timeline

**Query Params:** `?limit=20` (default 20, máximo 50) · `?cursor=<nextCursor da página anterior>`

**Response (200):**
```json
{
  "items": [
    {
      "kind": "visit",
      "id": "a3e1…",
      "occurredAt": "2026-10-06T13:20:00.000Z",
      "status": "realizada",
      "type": "presencial",
      "purpose": { "id": "5b9f…", "name": "Visita", "color": "azul" },
      "scheduledAt": "2026-10-06T13:00:00.000Z",
      "checkInAt": "2026-10-06T13:20:00.000Z",
      "checkOutAt": "2026-10-06T13:55:00.000Z",
      "responsible": { "id": "7c3d…", "name": "Ana Lima" },
      "statusReason": null,
      "reportExcerpt": "Apresentei o painel de tireoide…",
      "attachmentCount": 2
    },
    { "kind": "interaction", "...": "DoctorInteraction" }
  ],
  "nextCursor": "MjAyNi0xMC0wM1QxNzozMDowMC4wMDBafDFmNmMy…"
}
```
- Junta as **visitas do médico** (qualquer status) e os **registros manuais**, do mais novo para o
  mais antigo, com o `id` como desempate. **Não** traz conversas do WhatsApp do CRM (resposta 8 do
  épico).
- `purpose` é a finalidade da visita (CRMLAB-190, D-330), o mesmo `{ id, name, color }` de `Visit`.
- A posição da visita (`occurredAt`) é o **check-in**, ou a data prevista se não houve check-in.
  Visita agendada no futuro aparece no topo.
- `reportExcerpt`: o primeiro campo preenchido do relato (apresentado → feedback → objeções),
  cortado em 280 caracteres com `…`. `null` sem relato. A visita inteira abre em `GET /visits/:id`.
- `nextCursor: null` = acabou. O cursor é opaco; mexido → `VALIDATION_ERROR`.

**Feed (CRMLAB-192, D-332)** — campos novos, todos sempre presentes:
- `?types=visita,ligacao` — filtro por tipo: um ou mais de `visita` · `ligacao` · `email` ·
  `whatsapp`, separados por vírgula (`DOCTOR_TIMELINE_FILTERS`). `visita` traz as da Agenda
  (`kind: "visit"`) **e** os registros manuais de tipo `visita` (D-347). Ausente = tudo. Valor fora da lista
  → `VALIDATION_ERROR` (`fields.types`). Aplicado no SQL antes do cursor; o cursor de uma página só
  vale com o mesmo filtro.
- Na visita: `report` (`{ presented, doctorFeedback, objections }`, o `VisitReport` inteiro),
  `nextVisitDate` (`'YYYY-MM-DD'` ou `null`) e `attachments` (`VisitAttachment[]`, mais antigo
  primeiro — baixa por `GET /visits/:visitId/attachments/:attachmentId`).
- Em todo item (visita e registro): `comments` (`DoctorTimelineComment[]`, mais antigo primeiro;
  no máximo 100 por item).

```json
{
  "kind": "visit",
  "id": "a3e1…",
  "...": "campos acima",
  "report": { "presented": "Painel de tireoide", "doctorFeedback": "Gostou", "objections": null },
  "nextVisitDate": "2026-11-03",
  "attachments": [
    { "id": "c71e…", "fileName": "folder.jpg", "mimeType": "image/jpeg", "byteSize": 182340,
      "uploadedBy": { "id": "7c3d…", "name": "Ana Lima" }, "createdAt": "2026-10-06T14:00:00.000Z" }
  ],
  "comments": [
    { "id": "9d2a…", "itemKind": "visit", "itemId": "a3e1…", "body": "Manda o material na sexta",
      "author": { "id": "2b4f…", "name": "Gestora Bia" },
      "createdAt": "2026-10-06T15:00:00.000Z", "updatedAt": "2026-10-06T15:00:00.000Z", "editedAt": null }
  ]
}
```

**Erros:** `NOT_FOUND` (404), `VALIDATION_ERROR` (400 — `limit` fora de 1..50, cursor inválido,
`types` inválido)

#### POST /doctors/:id/comments (CRMLAB-192, D-332)

Comenta um item da linha do tempo do médico. Mesmos perfis e escopo da linha do tempo
(representante só na carteira dele → `404` fora; atendente → `403`).

**Request:**
```json
{ "itemKind": "visit", "itemId": "a3e1…", "body": "Manda o material na sexta" }
```
- `itemKind`: `visit` · `interaction`; `itemId` uuid do item. Item inexistente, de outro tenant ou
  de **outro médico** → `404 NOT_FOUND`.
- `body` aparado, 1..2000 (`fields.body`). Campo a mais → `VALIDATION_ERROR` (schema estrito).
- Item com 100 comentários → `VALIDATION_ERROR` (`fields.body`).
- Vale em visita de qualquer status e em médico inativo.

**Response (201):** o `DoctorTimelineComment`, cru. Audit `create_doctor_timeline_comment`
(`entityType: "doctor_timeline_comment"`, `newValues: { doctorId, itemKind, itemId, body }`).

**Erros:** `NOT_FOUND` (404), `VALIDATION_ERROR` (400), `FORBIDDEN` (403 — perfil)

#### PATCH /doctors/:id/comments/:commentId

**Request:** `{ "body": "texto novo" }` (obrigatório, mesmas regras do `POST`). **Só o autor**;
outro usuário que vê o comentário → `403 FORBIDDEN` (`details.reason: "not_author"`). Comentário de
outro médico, outro tenant ou fora do escopo → `404`. Grava `editedAt`.
**Response (200):** o `DoctorTimelineComment` atualizado. Texto igual → 200 sem audit e sem
`editedAt` novo; senão audit `update_doctor_timeline_comment` (`oldValues.body` → `newValues.body`).

**Erros:** `NOT_FOUND` (404), `VALIDATION_ERROR` (400), `FORBIDDEN` (403)

#### DELETE /doctors/:id/comments/:commentId

**O autor ou um admin** (o gestor não exclui comentário de colega); outro → `403 FORBIDDEN`
(`details.reason: "not_author"`). Apaga a linha. **Response (204).** Audit
`delete_doctor_timeline_comment` com `oldValues` (texto apagado). Repetir → `404`.

**Erros:** `NOT_FOUND` (404), `FORBIDDEN` (403)

**Editar o relato pela ficha** usa `PATCH /visits/:id/report` (§14), sem rota nova.

#### POST /doctors/:id/interactions

**Request:**
```json
{ "type": "ligacao", "occurredAt": "2026-10-03T14:30:00-03:00", "description": "Confirmou a visita de terça" }
```
- Os três são obrigatórios; campo a mais → `VALIDATION_ERROR` (schema estrito).
- `occurredAt` ISO 8601 com fuso; volta em UTC. **Não pode passar de 5 min no futuro**
  (`details.fields.occurredAt`).
- `description` aparada; vazia ou acima de 2000 → `VALIDATION_ERROR` (`details.fields.description`).
- Médico **inativo** também recebe registro (D-261 item 4).

**Response (201):** o `DoctorInteraction`, cru. Audit `create_doctor_interaction`
(`entityType: "doctor_interaction"`, `newValues: { doctorId, type, occurredAt, description }`).

**Erros:** `NOT_FOUND` (404), `VALIDATION_ERROR` (400), `FORBIDDEN` (403, `platform_operator`)

#### PATCH /doctors/:id/interactions/:interactionId

Parcial: `type`, `occurredAt`, `description`, com as mesmas regras do `POST`. Grava `updatedBy`.
**Response (200):** o `DoctorInteraction` atualizado. Audit `update_doctor_interaction` só com o
que mudou; PATCH sem mudança real devolve 200 sem audit.

**Erros:** `NOT_FOUND` (404), `VALIDATION_ERROR` (400), `FORBIDDEN` (403)

#### DELETE /doctors/:id/interactions/:interactionId

Apaga o registro de verdade (não há "excluído" na linha do tempo). **Response (204).** Audit
`delete_doctor_interaction` com `oldValues` do registro apagado. Repetir → `404`.

**Erros:** `NOT_FOUND` (404), `FORBIDDEN` (403)

---

## 14. Visits (Agenda de visitas — Visitação Médica, CRMLAB-87)

Tela `/visitation/agenda` (PAGES.md §23). Módulo `/visits`; shapes em
`shared/types/visit.types.ts`; tabelas `doctor_visits` e `doctor_visit_reschedules` (SCHEMA.md §36).
Regras em BUSINESS_RULES §13 e D-256.

**Papéis (D-329, revoga D-256 item 9):** as **13 rotas** (7 da D-256 + 6 do registro, D-258)
exigem `representative`, `manager` ou `admin`; **`attendant` → `403 FORBIDDEN`**
(`details.requiredRoles`), `platform_operator` → `403`. As finalidades (`/settings/visit-purposes`,
CRMLAB-190, fim desta seção) são lidas por todos os papéis do laboratório e escritas só por
gestor/admin. Entram no inventário de isolamento
(`route-tenant-isolation.spec.ts`): visita de outro tenant → `404 NOT_FOUND`.

**Escopo do representante (D-329 item 4):** ele alcança a visita cujo **médico é da carteira dele**
**ou** em que **ele é o responsável** (cobertura). Fora disso → **`404 NOT_FOUND`** em todas as rotas
(detalhe, edição, reagendar, cancelar, não recebeu, check-in/out, relato, anexos e download), e
`GET /visits` já vem recortado (os filtros se somam ao recorte). **Criar/editar:** médico da própria
carteira (`fields.doctorId`, mesma mensagem do inexistente) e responsável = ele mesmo
(`fields.responsibleId`). Gestor e admin veem e alteram todas.

**Responsável elegível (D-329 item 5):** usuário ativo do laboratório com perfil `representative`,
`manager` ou `admin` — atendente → `VALIDATION_ERROR` em `responsibleId` (só quando o responsável
muda; visita antiga com atendente continua editável).

Não existe `DELETE`: visita se cancela. Datas sempre ISO 8601 **com fuso** (`Z` ou `-03:00`).

```typescript
type VisitType = 'presencial' | 'online' | 'telefone' | 'evento';
type VisitStatus = 'agendada' | 'realizada' | 'cancelada' | 'nao_recebeu';

interface Visit {
  id: string;
  doctor: { id: string; name: string; crm: string | null; crmUf: string | null;
            specialty: string | null;
            clinic: string | null;                    // "Local" da agenda (CRMLAB-92)
            isActive: boolean };
  responsible: { id: string; name: string } | null;   // null só se o usuário foi apagado
  scheduledAt: string;                                // ISO UTC — reagendar muda este campo
  type: VisitType;                                    // modo: como o contato acontece
  purpose: { id: string; name: string;                // finalidade: para quê (CRMLAB-190, D-330)
             color: VisitPurposeColor };              // CHAVE da paleta, nunca hex
  agenda: string | null;                              // objetivo/pauta
  status: VisitStatus;
  statusReason: string | null;                        // motivo de cancelada / nao_recebeu
  statusChangedAt: string | null;
  statusChangedBy: { id: string; name: string } | null;
  rescheduleCount: number;
  createdBy: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
}

interface VisitDetail extends Visit {
  reschedules: Array<{                                // mais antigo primeiro
    id: string; previousScheduledAt: string; newScheduledAt: string;
    reason: string | null; changedBy: { id: string; name: string } | null; changedAt: string;
  }>;
}
```

### GET /visits
**Query:** `from`, `to` (**obrigatórios**, período `[from, to)`, `to > from`, no máximo **62 dias**);
`doctorId?`, `responsibleId?`, `status?` (um dos 4), `purposeId?` (uma finalidade — CRMLAB-190;
a Agenda filtra várias na tela).

**Response (200):**
```json
{ "visits": [ /* Visit, por scheduledAt crescente */ ], "truncated": false }
```
Sem paginação: até **500** visitas; acima disso vêm as 500 primeiras e `truncated: true`.

**Erros:** `VALIDATION_ERROR` (400 — período ausente, invertido ou maior que 62 dias; filtro
inválido), `FORBIDDEN` (403, `platform_operator`)

### GET /visits/:id
**Response (200):** `VisitDetail`. **Erros:** `NOT_FOUND` (404, inexistente ou de outro tenant),
`VALIDATION_ERROR` (400, `:id` não-uuid)

### POST /visits
```json
{
  "doctorId": "uuid",
  "responsibleId": "uuid",
  "scheduledAt": "2026-10-06T10:00:00-03:00",
  "type": "presencial",
  "purposeId": "uuid",
  "agenda": "Apresentar o painel de check-up"
}
```
`purposeId` **obrigatório** (CRMLAB-190): finalidade **ativa** do laboratório.
`agenda` opcional (até 2000; vazio vira `null`). Nasce `agendada`. Data no passado é aceita.

**Response (201):** `VisitDetail`. Audit `create_visit`.

**Erros:** `VALIDATION_ERROR` (400 — campo ausente, tipo fora da lista, campo desconhecido,
data sem fuso; `fields.doctorId` para médico inexistente/inativo/de outro tenant;
`fields.responsibleId` para usuário inexistente/inativo/de outro tenant; `fields.purposeId` para
finalidade inexistente/inativa/de outro tenant)

### PATCH /visits/:id
Parcial: `doctorId?`, `responsibleId?`, `type?`, `purposeId?`, `agenda?` (`null` limpa). **A data
não muda aqui** (`scheduledAt` → 400; use `/reschedule`). Médico, responsável e finalidade só são
revalidados quando mudam (a visita com finalidade já inativada continua editável sem trocá-la). Sem mudança real → 200 sem audit.

**Response (200):** `VisitDetail`. Audit `update_visit` (só o diff).

**Erros:** `VISIT_ALREADY_CLOSED` (409, visita não `agendada`), `NOT_FOUND`, `VALIDATION_ERROR`

### POST /visits/:id/reschedule
```json
{ "scheduledAt": "2026-10-08T14:30:00-03:00", "reason": "Médico pediu outro dia" }
```
Muda a data da **mesma** visita e grava o histórico. `reason` opcional (até 500). A mesma
data/hora é no-op (200, sem histórico nem audit).

**Response (200):** `VisitDetail` com a linha nova em `reschedules`. Audit `reschedule_visit`
(`oldValues: { scheduledAt }`, `newValues: { scheduledAt, reason }`).

**Erros:** `VISIT_ALREADY_CLOSED` (409), `VISIT_ALREADY_CHECKED_IN` (409, já teve check-in — CRMLAB-88),
`NOT_FOUND`, `VALIDATION_ERROR`

### POST /visits/:id/cancel · POST /visits/:id/not-received
```json
{ "reason": "Médico de férias" }
```
`reason` **obrigatório** (1–500, só espaço não vale). `agendada` → `cancelada` / `nao_recebeu`,
gravando `statusReason`, `statusChangedAt` e `statusChangedBy`. Repetir o **mesmo** encerramento é
idempotente (200, sem novo audit, motivo original mantido); o outro encerramento → 409.

**Response (200):** `VisitDetail`. Audit `cancel_visit` / `visit_not_received`
(`oldValues: { status }`, `newValues: { status, reason }`).

**Erros:** `VISIT_ALREADY_CLOSED` (409), `NOT_FOUND`, `VALIDATION_ERROR` (400, sem motivo)

### Registro da visita — check-in/out, relato, próximo passo e anexos (CRMLAB-88, D-258)

Mais **6 rotas** no mesmo módulo (13 no total), com o mesmo acesso das outras: todo papel do tenant,
`platform_operator` → `403`, outro tenant → `404`. Os campos novos de `Visit` e `VisitDetail`
**sempre** vêm na resposta (inclusive em `GET /visits` e nas rotas da D-256):

```typescript
interface Visit {
  // ...campos da D-256...
  checkInAt: string | null;                           // "Cheguei" — hora do servidor (UTC)
  checkInBy: { id: string; name: string } | null;
  checkOutAt: string | null;                          // "Saí" — a visita vira `realizada`
  checkOutBy: { id: string; name: string } | null;
  nextVisitDate: string | null;                       // próximo passo: data de retorno 'YYYY-MM-DD'
  attachmentCount: number;
}

interface VisitDetail extends Visit {
  reschedules: VisitReschedule[];
  report: {                                           // relato; cada campo até 4000, vazio vira null
    presented: string | null;                         // o que foi apresentado
    doctorFeedback: string | null;                    // feedback do médico
    objections: string | null;                        // objeções
  };
  attachments: Array<{                                // mais antigo primeiro
    id: string; fileName: string; mimeType: string; byteSize: number;
    uploadedBy: { id: string; name: string } | null; createdAt: string;
  }>;
}
```

A **duração** não vai no fio: o cliente calcula de `checkInAt`/`checkOutAt` com
`visitDurationMinutes` (`shared/types/visit.types.ts`), que arredonda para minuto inteiro.

**Em que status cada ação vale:**

| Ação | `agendada` | `realizada` | `cancelada` / `nao_recebeu` |
|---|---|---|---|
| check-in | sim (repetir → 200 sem mudar) | 200 sem mudar | 409 `VISIT_ALREADY_CLOSED` |
| check-out | exige check-in (`409 VISIT_NOT_CHECKED_IN`) | 200 sem mudar | 409 `VISIT_ALREADY_CLOSED` |
| relato, próximo passo, anexar, excluir anexo | sim | sim | 409 `VISIT_ALREADY_CLOSED` |
| baixar anexo | sim | sim | sim |

Depois do check-in a visita **não reagenda** (`POST /visits/:id/reschedule` → `409
VISIT_ALREADY_CHECKED_IN`), mas ainda pode ser editada (`PATCH /visits/:id`), cancelada ou marcada
como "médico não recebeu" (cheguei e o médico não atendeu). O check-in fica gravado.

### POST /visits/:id/check-in
Sem corpo (`{}` ou vazio; campo desconhecido → 400). Grava `checkInAt = now()` e `checkInBy`.
A visita continua `agendada`. Data prevista no futuro ou no passado não importa: vale a hora real.

**Response (200):** `VisitDetail`. Audit `check_in_visit` (`newValues: { checkInAt }`), só na
primeira vez.

**Erros:** `VISIT_ALREADY_CLOSED` (409), `NOT_FOUND`, `VALIDATION_ERROR`

### POST /visits/:id/check-out
Sem corpo. Grava `checkOutAt = now()` e `checkOutBy`, e a visita vira **`realizada`**
(`statusChangedAt`/`statusChangedBy` = o check-out; `statusReason` fica `null`).

**Response (200):** `VisitDetail`. Audit `check_out_visit`
(`oldValues: { status }`, `newValues: { status: "realizada", checkOutAt, durationMinutes }`), só na
primeira vez.

**Erros:** `VISIT_NOT_CHECKED_IN` (409, sem check-in), `VISIT_ALREADY_CLOSED` (409), `NOT_FOUND`

### PATCH /visits/:id/report
Parcial: `presented?`, `doctorFeedback?`, `objections?` (até 4000; `null` ou só espaço limpa) e
`nextVisitDate?` (`'YYYY-MM-DD'` válida ou `null`). Campo desconhecido → 400. Sem mudança real →
200 sem audit. O próximo passo é **só a data**: a tela usa para abrir uma visita nova já preenchida
(médico, responsável e tipo desta), e nada é criado sozinho.

**Response (200):** `VisitDetail`. Audit `update_visit_report` (só o diff).

**Erros:** `VISIT_ALREADY_CLOSED` (409), `NOT_FOUND`, `VALIDATION_ERROR`

### POST /visits/:id/attachments
```json
{ "fileName": "folder-checkup.pdf", "mimeType": "application/pdf", "contentBase64": "JVBERi0x..." }
```
Base64 em JSON, como `POST /conversations/:id/attachments` (§2d). Só **imagem e PDF** da
allow-list de mídia (`isVisitAttachmentMimeType`: `image/jpeg|png|webp|gif|heic` e
`application/pdf`), com o mesmo sniff de assinatura do CRMLAB-31: arquivo cujo conteúdo não bate
com o tipo declarado → 400 (aqui não há rebaixamento para `octet-stream`; quem anexou está na
tela). Teto de **15 MiB** (`MAX_MEDIA_BYTES`) e **20 anexos por visita**
(`VISIT_ATTACHMENTS_MAX`). `fileName` 1–255.

**Response (201):** o anexo (`VisitDetail['attachments'][number]`). Audit `add_visit_attachment`
(`newValues: { attachmentId, fileName, mimeType, byteSize }`).

**Erros:** `MEDIA_TOO_LARGE` (413, vazio ou acima de 15 MiB), `VALIDATION_ERROR` (400 —
`fields.mimeType` fora de imagem/PDF ou conteúdo divergente; `fields.attachments` no 21º anexo),
`VISIT_ALREADY_CLOSED` (409), `NOT_FOUND`

### GET /visits/:id/attachments/:attachmentId
Os bytes do arquivo, com os mesmos cabeçalhos de `GET /media/:id`: `Content-Type` passado de novo
pela allow-list, `X-Content-Type-Options: nosniff` e `Content-Disposition` `inline` para imagem e
`attachment` para PDF, com `filename` percentual-codificado. Vale em qualquer status.

**Erros:** `NOT_FOUND` (404 — visita ou anexo inexistente, de outro tenant, anexo de **outra**
visita, ou arquivo fora do disco)

### DELETE /visits/:id/attachments/:attachmentId
Qualquer usuário do laboratório exclui (resposta 7 do épico). Apaga a linha e o arquivo.

**Response:** `204`. Audit `delete_visit_attachment` (`oldValues: { attachmentId, fileName,
mimeType, byteSize }`).

**Erros:** `VISIT_ALREADY_CLOSED` (409), `NOT_FOUND`

### Finalidades da visita — `/settings/visit-purposes` (CRMLAB-190, D-330)

Cadastro por laboratório; shapes em `shared/types/visit-purpose.types.ts`; tabela `visit_purposes`
(SCHEMA.md §36a). Todo laboratório nasce com 5 (Visita, Solicitação de patrocínio, Solicitação de
material, Acesso a exames, Compromisso interno). Sem `DELETE`: inativa.

```typescript
type VisitPurposeColor =
  'azul' | 'verde' | 'agua' | 'violeta' | 'ambar' | 'rosa' | 'terracota' | 'cinza';

interface VisitPurpose {
  id: string;
  name: string;              // até 60, único no laboratório (sem diferenciar maiúscula)
  color: VisitPurposeColor;  // chave da paleta — o front pinta com --color-purpose-<chave>-*
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}
```

#### GET /settings/visit-purposes
Todos os papéis do tenant (`platform_operator` → 403). **Todas**, ativas e inativas, por
`sortOrder` e nome. A tela decide o que oferecer (nova visita: só ativas + a atual).

**Response (200):** `{ "purposes": VisitPurpose[] }`

#### POST /settings/visit-purposes (manager/admin)
```json
{ "name": "Treinamento", "color": "ambar" }
```
Nasce ativa, no fim da ordem (`sortOrder` = maior + 1). **Response (201):** `VisitPurpose`.
Audit `create_visit_purpose`.

**Erros:** `VALIDATION_ERROR` (400 — nome vazio/longo, cor fora da paleta, campo desconhecido;
`fields.name` para nome repetido no laboratório), `FORBIDDEN` (403, atendente)

#### PATCH /settings/visit-purposes/:id (manager/admin)
Parcial: `name?`, `color?`, `isActive?`, `sortOrder?` (inteiro ≥ 0). Sem mudança real → 200 sem
audit. **Response (200):** `VisitPurpose`. Audit `update_visit_purpose` (só o diff).

**Erros:** `NOT_FOUND` (404, inexistente ou de outro tenant), `VALIDATION_ERROR`, `FORBIDDEN`

---

## 14b. Visit reports (Relatório de Visitação — CRMLAB-193, D-333)

Tela `/reports/visitation` (PAGES.md §22d). Fórmulas em BUSINESS_RULES §15b. Shapes em
`shared/types/visitation-report.types.ts`. **Representante, gestor e admin** (`VISITATION_ROLES`); a
atendente recebe `403 FORBIDDEN` (`requiredRoles: ["representative","manager","admin"]`).
Módulo próprio `/visitation-reports` (o `/reports` do §5c é só gestor/admin no router inteiro).

**Escopo (D-333 item 5):** gestor/admin veem o laboratório; com `responsibleId`, exatamente o que
aquele usuário veria. Para o **representante** o servidor recorta pelo escopo da D-329 (visitas de
médico da carteira dele **ou** em que ele é o responsável; carteira = médicos dele) e **ignora**
`responsibleId`. `responsibleId`/`purposeId` de outro tenant ou inexistente não dão erro: o recorte
devolve zeros/listas vazias (nada cruza tenant — `withTenant` em toda query).

### GET /visitation-reports/summary

**Query Params:**
```
?from=2026-11-01&to=2026-11-30   // obrigatórios; dias de calendário de São Paulo, inclusivos; to ≥ from; ≤ 366 dias
?responsibleId=<uuid>            // gestor/admin; ignorado para o representante
?purposeId=<uuid>                // só visitas desta finalidade
?abcClass=A|B|C                  // só médicos desta classe (sem classe nunca entra num filtro)
?granularity=week|month          // evolução; omitido → week até 92 dias de período, month acima
```

**Response (200)** — `VisitationReport`:
```json
{
  "period": { "from": "2026-11-01", "to": "2026-11-30" },
  "granularity": "week",
  "scope": "all",
  "summary": {
    "scheduled": 14, "completed": 22, "cancelled": 3, "notReceived": 2, "total": 41,
    "reschedules": 5,
    "completionRate": 81.5,
    "averageDurationMinutes": 27.3, "durationSampleSize": 21,
    "coverage": { "portfolioDoctors": 40, "visitedDoctors": 18, "rate": 45.0 }
  },
  "byRepresentative": [
    {
      "responsible": { "id": "7c3d…", "name": "Carla Souza" },
      "portfolioDoctors": 12, "visitedDoctors": 7,
      "coverage": { "portfolioDoctors": 12, "visitedDoctors": 7, "rate": 58.3 },
      "coverageByClass": {
        "A": { "portfolioDoctors": 2, "visitedDoctors": 2, "rate": 100.0 },
        "B": { "portfolioDoctors": 3, "visitedDoctors": 2, "rate": 66.7 },
        "C": { "portfolioDoctors": 7, "visitedDoctors": 3, "rate": 42.9 },
        "unclassified": { "portfolioDoctors": 0, "visitedDoctors": 0, "rate": null }
      },
      "completed": 9, "cancelled": 1, "notReceived": 0, "reschedules": 2
    }
  ],
  "byPurpose": [
    { "purpose": { "id": "…", "name": "Visita", "color": "azul" }, "total": 30, "completed": 18 }
  ],
  "evolution": [
    { "bucket": "2026-10-27", "total": 6, "completed": 4, "cancelled": 1, "notReceived": 0 }
  ]
}
```
- **Contagens** pelo status atual das visitas com `scheduledAt` no período. `scheduled` = ainda
  `agendada`.
- **`completionRate`** = `completed ÷ (completed + cancelled + notReceived) × 100`, uma casa;
  `null` sem visita encerrada.
- **`averageDurationMinutes`**: média de `checkOutAt − checkInAt` das `realizada` com os dois
  (e check-out ≥ check-in), uma casa; `null` sem amostra. `durationSampleSize` = quantas entraram.
- **`coverage`**: médicos **ativos** da carteira com ≥ 1 visita `realizada` no período (qualquer
  responsável; respeita `purposeId`) ÷ médicos ativos da carteira (respeita `abcClass`). Sem
  `responsibleId` (gestor), a carteira é o laboratório inteiro. `rate` com uma casa; `null` com
  carteira vazia.
- **`reschedules`**: linhas de `doctor_visit_reschedules` com `changedAt` no período, da visita no
  escopo (e nos filtros de finalidade/ABC).
- **`byRepresentative`**: usuários **ativos** de perfil elegível que são representantes, têm médico
  na carteira ou foram responsáveis por visita no período; ordem por nome. Representante (ou gestor com
  `responsibleId`) → só aquela linha. Carteira/cobertura pela carteira do usuário; `completed`,
  `cancelled`, `notReceived` e `reschedules` pelas visitas em que **ele é o responsável**.
- **`byPurpose`**: só finalidades com visita no período; ordem por `total` desc, depois nome.
- **`evolution`**: todos os baldes que tocam o período (semana começando na segunda, ou mês), zerados
  quando vazios; `bucket` = 1º dia do balde (pode ser anterior a `from`).

**Erros:** `VALIDATION_ERROR` (400 — data ausente/inválida, `to < from`, período > 366 dias, uuid
inválido, `abcClass`/`granularity` fora da lista), `FORBIDDEN` (403 — `attendant`, `platform_operator`)

### GET /visitation-reports/stale-doctors

**Query Params:**
```
?days=60               // X: inteiro 1–730, padrão 60
?responsibleId=<uuid>  // gestor/admin: só a carteira deste usuário; ignorado para o representante
?abcClass=A|B|C
```

**Response (200)** — `VisitationReportStaleResponse`:
```json
{
  "days": 60,
  "referenceDate": "2026-11-22",
  "doctors": [
    {
      "id": "…", "name": "Dra. Júlia Prado", "crm": "12345", "crmUf": "SC", "specialty": "Pediatria",
      "abcClass": "A", "responsible": { "id": "7c3d…", "name": "Carla Souza" },
      "lastVisitAt": null, "daysSinceLastVisit": null
    }
  ],
  "total": 1,
  "truncated": false
}
```
- Médicos **ativos** do escopo (carteira do representante; com `responsibleId`, a carteira daquele
  usuário; sem, o laboratório) cuja última visita `realizada` (qualquer responsável) tem
  `daysSinceLastVisit > days`, **ou nunca visitados** (`lastVisitAt: null`).
- `lastVisitAt` = `checkOutAt` da última realizada (realizada sempre tem check-out — CHECK da migração 050).
  `daysSinceLastVisit` = dias de calendário de São Paulo entre essa data e `referenceDate`.
- **Ordem:** `abcClass` A, B, C, `null`; dentro da classe, nunca visitado primeiro, depois
  `daysSinceLastVisit` desc, depois nome.
- Até 1000 linhas; `total` = antes do corte; `truncated` = cortou.

**Erros:** `VALIDATION_ERROR` (400 — `days` fora de 1–730, uuid inválido, `abcClass` inválida),
`FORBIDDEN` (403 — `attendant`, `platform_operator`)

---

## 15. Digitalizações (Digitalizar pelo celular — CRMLAB-184, D-327)

Três superfícies: **dispositivos de captura** (Configurações, admin), a **captura** (o celular pareado,
sem login) e a **fila** (quem atende). A foto sai para o paciente pelo `POST /conversations/:id/attachments`
com `scanId` (§2), ou para a equipe pelo `POST /internal-chat/channels/:id/attachments` com `scanId` (§3b,
D-346). Tipos em `shared/types/scan.types.ts`.

```typescript
interface CaptureDevice {
  id: string;
  name: string;
  status: 'pending' | 'active' | 'revoked'; // pending = cadastrado, ainda não pareado
  pairingCodeExpiresAt: string | null;      // ISO UTC; só quando há código válido
  pairedAt: string | null;
  lastUsedAt: string | null;                // último envio de foto
  pendingScans: number;                     // fotos na fila (não vencidas)
  createdAt: string;
}

interface CapturePairingCode {
  code: string;      // 8 caracteres, alfabeto sem 0/O/1/I/L, ex. "K7MX-4QPR" na tela (o hífen é só visual)
  expiresAt: string; // 15 min
}

interface Scan {
  id: string;
  deviceId: string;
  deviceName: string;
  fileName: string;   // "digitalizacao-20261119-093512.jpg" (horário de Brasília)
  mimeType: string;   // "image/jpeg"
  byteSize: number;
  contentUrl: string; // "/api/v1/scans/<id>/content" — nunca URL pública
  createdAt: string;
  expiresAt: string;
}
```

### 15.1 Dispositivos de captura — `manager` lê, `admin` escreve

`denyPlatformOperator()`. Cadastro, novo código e revogação geram audit log (D-327: equivalem a dar e
tirar permissão).

#### GET /settings/capture-devices
**Response (200):** `{ "devices": CaptureDevice[], "pagination": { page, limit, total } }` — revogados
por último; padrão `limit` 50.

#### POST /settings/capture-devices
**Request:** `{ "name": "Celular recepção" }` — `name` 1..60 caracteres (trim).
**Response (201):** `{ "device": CaptureDevice, "pairing": CapturePairingCode }`. O código em claro só
aparece aqui (e no endpoint abaixo); o banco guarda o hash. Audit `create_capture_device`
(`newValues: { name }`).

#### POST /settings/capture-devices/:id/pairing-code
Gera um código novo (o anterior deixa de valer). Serve para o primeiro pareamento que venceu e para
**parear de novo** (celular trocado, iOS limpou os dados): ao parear, a credencial antiga cai.
**Response (200):** `CapturePairingCode`. Audit `renew_capture_device_pairing_code`.
**Erros:** `CONFLICT` (409, `{ reason: "device_revoked" }`), `NOT_FOUND`

#### DELETE /settings/capture-devices/:id
Revoga: o celular para de enviar na hora (próximo envio → `CAPTURE_DEVICE_UNPAIRED`). As fotos já na
fila ficam até usar, descartar ou vencer. Idempotente.
**Response:** `204`. Audit `revoke_capture_device`.

**Erros da seção:** `FORBIDDEN` (403 — escrita por não-admin; leitura por `attendant`; `platform_operator`),
`VALIDATION_ERROR` (400), `NOT_FOUND` (404)

### 15.2 Captura — o celular pareado (sem login)

Rotas **sem Bearer**. A credencial do dispositivo vai no cookie `crm_capture` (httpOnly, `Secure`,
`SameSite=Strict`, `Path=/api/v1/capture`, `Max-Age` 400 dias, renovado a cada envio). Toda rota `POST`
confere o header `Origin` contra `env.corsOrigins` antes de olhar o cookie (mesma defesa do WebSocket,
SECURITY.md). Nada aqui lê dado de laboratório além do nome do dispositivo e do laboratório.

#### POST /capture/pair
**Request:** `{ "code": "K7MX4QPR" }` — maiúsculas/minúsculas e hífen/espaço ignorados.
**Response (200):** `{ "deviceName": "Celular recepção", "tenantName": "Laboratório Santé" }` +
`Set-Cookie: crm_capture=...`. Consome o código, grava `paired_at` e o hash da credencial nova (a
anterior, se houver, cai). Audit `pair_capture_device` (autor = o dispositivo, `userId` nulo).
**Erros:** `PAIRING_CODE_INVALID` (400 — inexistente, vencido, já usado ou dispositivo revogado: **mesma
resposta** para os quatro), `RATE_LIMIT_EXCEEDED` (429 — 10 tentativas / 15 min por IP, contadas antes de
conferir), `SERVICE_UNAVAILABLE` (503 — Redis fora: rota pública, fail-closed como `/auth/login`)

#### GET /capture/session
A página pergunta "estou pareado?" ao abrir.
**Response (200):** `{ "deviceName": "...", "tenantName": "..." }`.
**Erros:** `CAPTURE_DEVICE_UNPAIRED` (401 — sem cookie, credencial desconhecida, dispositivo revogado ou
laboratório inativo: a página volta para a tela do código)

#### POST /capture/scans
Uma foto por requisição (várias = várias requisições em sequência, como D-233).
**Request:** `{ "mimeType": "image/jpeg", "contentBase64": "/9j/4AAQ..." }`
- `mimeType`: só `image/jpeg` ou `image/png` → senão `VALIDATION_ERROR` em `fields.mimeType`
- `contentBase64`: até **5 MB** decodificado (teto de imagem da Cloud API, D-314) → acima, `MEDIA_TOO_LARGE`
  com `details: { byteSize, max: 5242880 }`
- Passa pelo hardening de mídia (§2d: allow-list + sniff); imagem que o sniff prova não ser imagem →
  `VALIDATION_ERROR`. Grava já reencodada em JPEG sem EXIF/GPS (D-290)

**Response (201):** `{ "id": "uuid", "createdAt": "...", "expiresAt": "..." }`. Atualiza
`last_used_at` e renova o cookie. Sem audit (volume); log `scan.created` com `tenantId`, `deviceId`, `byteSize`.
**Erros:** `CAPTURE_DEVICE_UNPAIRED` (401), `CONFLICT` (409, `{ reason: "scan_queue_full", max: 100 }` —
100 fotos pendentes deste dispositivo), `VALIDATION_ERROR` (400), `MEDIA_TOO_LARGE` (413),
`FORBIDDEN` (403 — `Origin` fora da lista), `RATE_LIMIT_EXCEEDED` (429 — limitador global, chave = dispositivo)

### 15.3 Fila — equipe do laboratório (`attendant` · `representative` · `manager` · `admin`)

A fila é **do laboratório**, não de uma pessoa: todos os papéis de tenant veem todas as fotos.
São os mesmos papéis do chat interno, que usa esta listagem no clipe (D-346).
`denyPlatformOperator()`.

#### GET /scans
**Response (200):** `{ "scans": Scan[], "pagination": { page, limit, total } }` — mais nova primeiro,
**sem as vencidas** (`expires_at > now()`, mesmo que o agendador ainda não tenha passado). Padrão `limit` 50.

#### GET /scans/:id/content
O arquivo, como `GET /media/:id` (§2d): `Content-Type` gravado, `X-Content-Type-Options: nosniff`,
`Content-Disposition: inline; filename="digitalizacao-....jpg"`. Vencida → `NOT_FOUND`.

#### DELETE /scans/:id
Descartar (foto errada, tremida). Apaga linha e arquivo. **Response:** `204`. Audit `discard_scan`
(`oldValues: { deviceName, createdAt, byteSize }`).

**Erros da seção:** `NOT_FOUND` (404 — inexistente, vencida, já usada ou de outro tenant),
`VALIDATION_ERROR` (400, `:id` não-uuid), `FORBIDDEN` (403, `platform_operator`)

### 15.4 Expiração

Agendador do `main.ts`, a cada 30 min: lista os `tenant_id` com `scans.expires_at <= now()`
(`withoutTenant()`, D-327) e, por tenant com `withTenant()`, apaga linhas e arquivos. Arquivo que já não
existe em disco não é erro. Log `scan.expired` com `tenantId` e quantidade.

---

## Error Responses

Todos os erros seguem este formato:

**Response (40x/50x):**
```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Mensagem amigável",
    "statusCode": 400,
    "details": {
      "field": "error details"
    }
  }
}
```

### Códigos de Erro Comuns

| Código | HTTP | Descrição |
|--------|------|-----------|
| `UNAUTHORIZED` | 401 | Token ausente ou inválido |
| `FORBIDDEN` | 403 | Permissão insuficiente |
| `NOT_FOUND` | 404 | Recurso não encontrado |
| `VALIDATION_ERROR` | 400 | Validação falhou |
| `DISCOUNT_EXCEEDS_LIMIT` | 403 | Desconto acima da alçada |
| `TENANT_NOT_FOUND` | 404 | Tenant não encontrado |
| `DATABASE_ERROR` | 500 | Erro no banco de dados |

---

## Rate Limiting

```
Limite: 100 requisições por minuto por usuário (por IP quando não há Bearer;
        por dispositivo em /capture/session e /capture/scans — D-327)
Janela: FIXA de 60 s, alinhada ao relógio (chave = identidade + índice da janela)
Headers legados:  X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset  (Reset = epoch em segundos)
Headers do draft: RateLimit-Limit,   RateLimit-Remaining,   RateLimit-Reset    (Reset = segundos ATÉ o reset)
Ao exceder:       Retry-After (segundos)
```

Os dois conjuntos de headers convivem (D-139/CRMLAB-34); o `Reset` tem semântica diferente em
cada um de propósito — é assim que `draft-ietf-httpapi-ratelimit-headers` define o campo.

**Janela fixa, não deslizante** (tolerância de rajada conhecida): um cliente pode enviar até
2× o limite num intervalo de 60 s que atravesse a fronteira de duas janelas (100 no segundo 59,
100 no segundo 0). Aceito: o objetivo do limitador é conter abuso sustentado e proteger o
gateway, não medir precisão por segundo; a janela fixa custa um `INCR` por requisição, sem
listas de timestamps (revisão do PR #45, D-168).

**Rota pública com o Redis fora do ar** (D-139): `/auth/login`, `/auth/refresh`, `/capture/pair` (D-327) e os webhooks
respondem `503 SERVICE_UNAVAILABLE` (fail-closed); rota autenticada passa sem limite
(fail-open). O casamento dessas rotas é feito sobre o caminho **normalizado** como o roteador do
Express o vê — minúsculo, sem barra final, sem barras duplicadas, percent-decoding resolvido
(D-168).

**Lockout de login** (`/auth/login`, separado do limitador global): a **tentativa** é contada
antes da senha ser conferida (`INCR` primeiro); a 6ª tentativa em 15 min para o mesmo
e-mail+IP recebe `429 RATE_LIMIT_EXCEEDED` sem que a senha seja olhada. Acertar a senha zera o
contador. A janela de 15 min é fixa a partir da 1ª tentativa (D-168).

**Response (429):**
```json
{
  "error": {
    "code": "RATE_LIMIT_EXCEEDED",
    "message": "Limite de requisições excedido",
    "retryAfter": 30
  }
}
```

---

## WebSocket Events (Real-time)

Conexão: `wss://host/ws` — autenticada pelo cookie httpOnly `crm_refresh` (CRMLAB-32), enviado
sozinho pelo browser no handshake (mesmo origin). Sem token na URL desde o CRMLAB-33/D-151 (ver
`docs/contracts/FRONTEND_BACKEND.md` "Real-time" para o contrato completo, incluindo o código de
close `WS_CLOSE_UNAUTHORIZED` e a checagem de `Origin`).

**Eventos Subscribe:**
```javascript
socket.on('conversation.new_message', (data) => {...})
socket.on('proposal.status_changed', (data) => {...})
socket.on('approval.requested', (data) => {...})
socket.on('internal_chat.new_message', (data) => {...})
```

**Eventos Emit:**
```javascript
socket.emit('message.read', { messageId, conversationId })
socket.emit('proposal.update_discount', { proposalId, discount })
```

---

## Próximas Leituras

- `docs/api/API_ERRORS.md` - Códigos de erro detalhados
- `docs/architecture/SECURITY.md` - Autenticação e segurança em detalhes
- `docs/contracts/FRONTEND_BACKEND.md` - Contrato frontend ↔ backend

