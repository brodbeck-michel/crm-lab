# 💾 Schema do Banco de Dados

Estrutura completa das tabelas e relacionamentos do PostgreSQL.

---

## Diagrama ER (Entity Relationship)

```
┌─────────────────────────────────────────────────────────────────┐
│                         MULTITENANT                              │
└─────────────────────────────────────────────────────────────────┘

    ┌─────────────┐
    │   tenants   │ (laboratórios)
    ├─────────────┤
    │ id (pk)     │
    │ name        │
    │ slug        │
    │ (tema 1:1   │ ──┐
    │  via themes │   │
    │  .tenant_id)│   │
    │ logo_url    │   │
    │ created_at  │   │
    └─────┬───────┘   │
          │           │
          │ 1:N       │ 1:1
          │           │
    ┌─────┴───────┐   │
    │   users     │   │
    │   (1:N)     │   │
    └─────┬───────┘   │
          │           │
          │           │  ┌─────────────┐
          │           └─→│   themes    │
          │               ├─────────────┤
          │               │ id (pk)     │
          │               │ tenant_id   │
          │               │ name        │
          │               │ accent      │
          │               │ accent_2    │
          │               │ bg          │
          │               │ surface     │
          │               │ text        │
          │               │ font_id     │
          │               │ radius_id   │
          │               │ created_at  │
          │               └─────────────┘
          │
    ┌─────┴───────────────────────────────────────────┐
    │                   1:N                            │
    │                                                  │
    ▼                                                  ▼
┌──────────────┐  1:N          ┌──────────────────┐
│   users      │──────────────→│  conversations   │
├──────────────┤               ├──────────────────┤
│ id (pk)      │               │ id (pk)          │
│ tenant_id    │ (FK)          │ tenant_id        │ (FK)
│ email        │               │ patient_phone    │
│ name         │               │ patient_name     │
│ role         │ (atendente... │ assigned_to      │ (FK) User
│ discount_lim │               │ last_message_at  │
│ is_active    │               │ status           │ (ativo/encerrado)
│ created_at   │               │ created_at       │
└──────────────┘               └────────┬────────┘
                                        │
                                        │ 1:N
                                        ▼
                               ┌──────────────────┐
                               │   messages       │
                               ├──────────────────┤
                               │ id (pk)          │
                               │ conversation_id  │ (FK)
                               │ tenant_id        │ (FK)
                               │ sender_type      │ (patient/agent/system)
                               │ sender_id        │ (FK) User (nullable)
                               │ content          │
                               │ message_type     │ (text/image/audio/doc)
                               │ status           │ (sent/read/failed)
                               │ read_at          │
                               │ created_at       │
                               └──────────────────┘


┌──────────────────────────────────────────────┐
│            PROPOSTAS (ORÇAMENTOS)             │
└──────────────────────────────────────────────┘

    ┌──────────────┐    1:N        ┌───────────────────┐
    │conversations│───────────────→│   proposals       │
    └──────────────┘               ├───────────────────┤
                                   │ id (pk)           │
                                   │ tenant_id         │ (FK)
                                   │ conversation_id   │ (FK)
                                   │ created_by        │ (FK) User
                                   │ status            │ (novo_contato...)
                                   │ discount_percent  │
                                   │ total_price       │ (calculado)
                                   │ reason_lost       │ (se status=perdido)
                                   │ approved_by       │ (FK) User (nullable)
                                   │ approval_status   │ (pending/approved/rejected)
                                   │ created_at        │
                                   │ updated_at        │
                                   └────────┬──────────┘
                                            │
                                            │ 1:N
                                            ▼
                               ┌───────────────────────┐
                               │  proposal_items       │
                               ├───────────────────────┤
                               │ id (pk)               │
                               │ proposal_id           │ (FK)
                               │ exam_id               │ (FK)
                               │ quantity              │
                               │ unit_price            │
                               │ exam_name             │ (snapshot)
                               │ created_at            │
                               └───────────────────────┘


┌──────────────────────────────────────────────┐
│         CATÁLOGO DE EXAMES                    │
└──────────────────────────────────────────────┘

    ┌───────────────┐    1:N        ┌────────────────┐
    │   tenants     │───────────────→│  exam_catalog  │
    └───────────────┘               ├────────────────┤
                                    │ id (pk)        │
                                    │ tenant_id      │ (FK)
                                    │ name           │
                                    │ code           │
                                    │ description    │
                                    │ preparation    │
                                    │ turnaround_hrs │
                                    │ price_private  │
                                    │ price_insurance│
                                    │ is_active      │
                                    │ created_at     │
                                    │ updated_at     │
                                    └────────────────┘


┌──────────────────────────────────────────────┐
│         AUDITORIA & LOGS                      │
└──────────────────────────────────────────────┘

    ┌──────────────┐    1:N        ┌────────────────┐
    │   users      │───────────────→│ audit_logs     │
    └──────────────┘               ├────────────────┤
                                   │ id (pk)        │
                                   │ tenant_id      │ (FK)
                                   │ user_id        │ (FK)
                                   │ action         │
                                   │ entity_type    │
                                   │ entity_id      │
                                   │ old_values     │ (JSON)
                                   │ new_values     │ (JSON)
                                   │ ip_address     │
                                   │ user_agent     │
                                   │ timestamp      │
                                   └────────────────┘
```

---

## Tabelas Detalhadas

> **Correções aplicadas (D-012 / migração 001):**
> - `ON SET NULL` → `ON DELETE SET NULL` (a forma original não é SQL válido) —
>   `conversations.assigned_to`, `messages.sender_id`, `proposals.approved_by`, `audit_logs.user_id`
> - a coluna `tenants.theme_id` e sua FK circular para `themes(id)` foram **removidas**:
>   `themes.tenant_id` já é `UNIQUE` e modela o 1:1 sem exigir criação em duas fases
> - `proposal_items` ganhou coluna `tenant_id` própria (D-002 / Contrato 2 do AGENTS.md)
> - `proposals.total_price` continua `NOT NULL` — é cache calculado pelo backend (D-003)
> - onde a tabela declara `updated_at`, a migração cria também o trigger
>   `trg_<tabela>_updated_at` sobre a função `set_updated_at()`

### 1. `tenants`
Cada laboratório é um tenant separado.

```sql
CREATE TABLE tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  slug VARCHAR(100) NOT NULL UNIQUE,
  logo_url VARCHAR(500),
  is_active BOOLEAN DEFAULT TRUE,
  subscription_plan VARCHAR(50) DEFAULT 'starter', -- starter, pro, enterprise
  subscription_until DATE,
  extra_messages INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  deleted_at TIMESTAMP NULL
);

CREATE INDEX idx_tenants_slug ON tenants(slug);
CREATE INDEX idx_tenants_active ON tenants(is_active);
```

### 2. `users`
Usuários dentro de um tenant.

```sql
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  email VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  name VARCHAR(255) NOT NULL,
  role VARCHAR(50) NOT NULL, -- 'attendant', 'representative' (072, D-329), 'manager', 'admin', 'platform_operator'
  discount_limit_percent INT DEFAULT 15, -- máximo desconto permitido
  is_active BOOLEAN DEFAULT TRUE,
  last_login_at TIMESTAMP,
  presence_status VARCHAR(10) NOT NULL DEFAULT 'online', -- migração 059 (CRMLAB-120, D-286)
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE, -- migração 068 (CRMLAB-186, D-326)
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  UNIQUE(tenant_id, email),
  CONSTRAINT users_role_check
    CHECK (role IN ('attendant', 'representative', 'manager', 'admin', 'platform_operator')) -- 072
);

CREATE INDEX idx_users_tenant_id ON users(tenant_id);
CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_active ON users(is_active);
```

### 3. `conversations`
Chats com pacientes (WhatsApp, SMS, etc).

```sql
CREATE TABLE conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  patient_phone VARCHAR(20) NOT NULL,
  patient_name VARCHAR(255),
  patient_email VARCHAR(255),
  patient_id UUID,               -- D-059 (migração 003): FK para patients(id)
  assigned_to UUID, -- User ID
  channel VARCHAR(50), -- 'whatsapp', 'sms', 'web', 'direct'
  status VARCHAR(50) DEFAULT 'active', -- active | closed (CHECK, migracao 025 / D-174)
  last_message_at TIMESTAMP,
  unread_count INT DEFAULT 0,
  tags JSONB DEFAULT '[]',
  custom_fields JSONB DEFAULT '{}',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL   -- migração 003
);

CREATE INDEX idx_conversations_tenant_id ON conversations(tenant_id);
CREATE INDEX idx_conversations_assigned_to ON conversations(assigned_to);
CREATE INDEX idx_conversations_created_at ON conversations(created_at);
CREATE INDEX idx_conversations_phone ON conversations(patient_phone);
CREATE INDEX idx_conversations_patient_id ON conversations(patient_id);  -- migração 003
```

**`patient_id` é NULLABLE de propósito (D-059).** As colunas `patient_name`, `patient_phone` e
`patient_email` **permanecem** e continuam sendo a origem de tudo que `/conversations` responde
— nenhum contrato de §2 de API_CONTRACTS.md muda nesta onda. Isso é o passo 1 da regra dos 3
passos de AGENTS.md (criar novo → migrar dados → remover antigo): a coluna nova é preenchida
por backfill na migração 003 e pelo `findOrCreateByPhone` daqui em diante; a remoção das
denormalizadas fica para uma onda futura, quando nenhum caminho de leitura depender delas.

**`patient_name` acompanha `patients.name` (D-292, CRMLAB-124).** Com o paciente ligado, o
backend copia o nome do cadastro para todas as conversas dele na mesma transação (PATCH da
ficha, cadastro completado, `findOrCreateByPhone`). Cadastro sem nome não apaga o nome da
conversa; anonimizado não propaga. A migração 060 corrigiu as linhas já gravadas.
`patient_phone`/`patient_email` continuam como o canal informou.

Linha com `patient_id IS NULL` é legítima (conversa criada antes do backfill em uma réplica
antiga): a ficha do paciente simplesmente não a lista, e o próximo webhook daquele telefone a
religa.

### 4. `messages`
Mensagens dentro de uma conversa.

```sql
CREATE TABLE messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL,
  tenant_id UUID NOT NULL,
  sender_type VARCHAR(50) NOT NULL, -- 'patient', 'agent', 'system'
  sender_id UUID, -- User ID (nullable para patient/system)
  content TEXT NOT NULL,
  message_type VARCHAR(50) DEFAULT 'text', -- text, image, audio, pdf, etc
  attachment_url VARCHAR(500),
  status VARCHAR(50) DEFAULT 'sent', -- sent, delivered, read, failed
  external_message_id VARCHAR(255), -- ID da API externa (WhatsApp, etc)
  read_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW(),
  automation VARCHAR(20) NULL,     -- migração 031: 'reengagement' = o sistema mandou sozinho (D-211);
                                   -- migração 054: também 'offhours' | 'greeting' (D-264)
  
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_messages_conversation_id ON messages(conversation_id);
CREATE INDEX idx_messages_created_at ON messages(created_at);
CREATE INDEX idx_messages_status ON messages(status);
```

**Colunas da migração 040 (CRMLAB-66, D-220/D-221):**

```sql
ALTER TABLE messages
  ADD COLUMN quoted_external_id VARCHAR(255),  -- stanzaId do WhatsApp / id externo da citada
  ADD COLUMN quoted_message_id UUID REFERENCES messages(id) ON DELETE SET NULL,
  ADD COLUMN edited_at TIMESTAMPTZ,            -- remetente editou (texto novo em content)
  ADD COLUMN deleted_at TIMESTAMPTZ,           -- remetente apagou "para todos": ESCONDIDA
  ADD COLUMN deleted_by VARCHAR(20)            -- 'patient' | 'agent' (lado da original)
    CHECK (deleted_by IS NULL OR deleted_by IN ('patient', 'agent'));
CREATE INDEX idx_messages_quoted_message_id ON messages(quoted_message_id);
```

- **`deleted_at` esconde, não apaga** (D-220): `content`, `attachment_url` e o arquivo de
  `message_media` ficam intactos; quem esconde é a leitura da API. Nenhum código faz `DELETE`
  por causa de apagamento do remetente.
- A citação é resolvida **na leitura**: `quoted_message_id` quando a original já estava no
  CRM, senão `(tenant_id, external_message_id) = quoted_external_id` na mesma conversa (D-221).

**Busca pelo conteúdo — migração 043 (CRMLAB-68, D-228):**

```sql
-- Sem extensão: translate() das letras acentuadas. IMMUTABLE para poder entrar em índice.
CREATE FUNCTION crm_unaccent(text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT translate($1, 'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
                             'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN') $$;

CREATE INDEX idx_messages_content_search
  ON messages USING GIN (to_tsvector('portuguese', crm_unaccent(content)))
  WHERE deleted_at IS NULL;
```

- **Parcial:** mensagem apagada (D-220) nunca pode ser achada, então nem entra no índice. A
  consulta repete a expressão **e** o `WHERE deleted_at IS NULL` literalmente — expressão ou
  predicado diferente = índice não usado.
- Sem coluna nova e sem backfill: o índice é construído sobre as linhas que já existem.

**Última resposta humana — migração 046 (CRMLAB-84, D-254):**

```sql
CREATE INDEX idx_messages_human_reply
  ON messages (conversation_id, created_at DESC)
  WHERE sender_type = 'agent' AND automation IS NULL;
```

- A lista de conversas calcula `awaitingReplySince` (primeira mensagem do paciente depois da
  última resposta de pessoa do laboratório). Achar essa última resposta por conversa no índice
  geral obrigaria a pular paciente, automática e sistema; o parcial só tem respostas humanas, e a
  última é a primeira entrada da conversa. A consulta (`AWAITING_REPLY_LATERAL`) repete o
  predicado literalmente. A âncora do reingajamento (§33) usa o mesmo recorte.
- Sem coluna nova, sem backfill, sem policy (`messages` já está sob RLS).

**Último encerramento — migração 051 (CRMLAB-90, D-259):**

```sql
CREATE INDEX idx_messages_closed_event
  ON messages (conversation_id, created_at DESC)
  WHERE sender_type = 'system' AND content LIKE 'Atendimento encerrado%';
```

- Desde a D-259 o encerramento (a mensagem de sistema "Atendimento encerrado por X", D-174) também
  é fronteira do `awaitingReplySince`, como no relatório de tempo de resposta (D-257). O parcial só
  tem os eventos de encerramento, e o último é a primeira entrada da conversa. A consulta
  (`AWAITING_REPLY_LATERAL`) repete o predicado literalmente.
- Sem coluna nova, sem backfill, sem policy (`messages` já está sob RLS).

**Mensagens do paciente por período — migração 049 (CRMLAB-83, D-257):**

```sql
CREATE INDEX idx_messages_patient_tenant_created
  ON messages (tenant_id, created_at)
  WHERE sender_type = 'patient';
```

- O relatório de tempo de resposta (`GET /analytics/response-time`) começa pelas conversas com
  mensagem do paciente no período (até 93 dias). Sem ele, o planner escolheria entre o índice só
  de `tenant_id` e o só de `created_at`. A consulta (`convs` em `response-time.repository.ts`)
  repete o predicado literalmente. O 048 ficou reservado para o CRMLAB-87.
- Sem coluna nova, sem backfill, sem policy.

**Metadados da mensagem — migração 045 (CRMLAB-70, D-234):**

```sql
ALTER TABLE messages ADD COLUMN IF NOT EXISTS metadata JSONB;  -- anulável, sem backfill
```

- Guarda o que o WhatsApp manda junto com a mensagem e o arquivo não tem: `durationSec` (vídeo,
  áudio), `pageCount` (PDF), `thumbnail` (JPEG base64 da miniatura do vídeo, até 48 KiB),
  `location` (`{ latitude, longitude, name, address }`) e `contacts` (`[{ name, phone }]`).
  `NULL` para texto e para toda mensagem anterior à 045.
- **Nome, tamanho e MIME do arquivo NÃO moram aqui:** a leitura busca em `message_media` pelo id
  que está em `attachment_url` (`/api/v1/media/<uuid>`, PK) — o `message_id` de lá só é
  preenchido depois do INSERT da mensagem (§23).
- A anonimização LGPD zera `metadata` junto com `attachment_url` (D-234 item 7).
- `message_type` ganhou `video`, `sticker`, `location`, `contact` (sem CHECK, sem migração).

### 5. `proposals`
Orçamentos/Propostas.

```sql
CREATE TABLE proposals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  conversation_id UUID NOT NULL,
  created_by UUID NOT NULL, -- User ID
  status VARCHAR(50) NOT NULL DEFAULT 'novo_contato',
  -- Valores: novo_contato, orcamento_enviado, follow_up, negociacao, ganho, perdido
  
  discount_percent NUMERIC(5,2) DEFAULT 0,
  total_price NUMERIC(12,2) NOT NULL,
  reason_lost VARCHAR(255), -- motivo se status = perdido
  
  approval_status VARCHAR(50) DEFAULT 'none', -- none, pending, approved, rejected
  approved_by UUID, -- User ID
  approved_at TIMESTAMP,
  
  sent_at TIMESTAMP,
  closed_at TIMESTAMP,
  
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id),
  FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL,
  CHECK (status IN ('novo_contato', 'orcamento_enviado', 'follow_up', 'negociacao', 'ganho', 'perdido')),
  CHECK (discount_percent >= 0 AND discount_percent <= 100)
);

CREATE INDEX idx_proposals_tenant_id ON proposals(tenant_id);
CREATE INDEX idx_proposals_conversation_id ON proposals(conversation_id);
CREATE INDEX idx_proposals_status ON proposals(status);
CREATE INDEX idx_proposals_created_at ON proposals(created_at);
```

> **Migração 028 (CRMLAB-57, D-195):** `conversation_id` e `created_by` passaram a aceitar `NULL`,
> **só** na origem `bitlab` (coluna `origin`, CHECK `proposals_crm_origin_complete`). Ver a seção
> "Colunas novas … (migração 028)" abaixo, antes do RLS.

**Coluna nova (migração `005_insurances_and_catalog.sql`, Onda 7):**

```sql
ALTER TABLE proposals
  ADD COLUMN insurance_id UUID NULL,
  ADD CONSTRAINT fk_proposals_insurance
    FOREIGN KEY (insurance_id) REFERENCES insurances(id);
```

`NULL` = particular (D-082). **Imutável após a criação** nesta onda — `PATCH` não permite
trocar `insuranceId` (trocar re-precificaria itens com snapshot, D-004; comportamento novo que
exigiria decisão própria, registrado como limitação em API_CONTRACTS.md §3).

**Coluna nova (migração `011_proposal_number.sql`):**

```sql
ALTER TABLE proposals ADD COLUMN proposal_number INTEGER NOT NULL;
CREATE UNIQUE INDEX idx_proposals_tenant_number ON proposals(tenant_id, proposal_number);
```

**Coluna nova (migração `017_proposal_requesting_doctor.sql`, CRMLAB-9):**

```sql
ALTER TABLE proposals ADD COLUMN requesting_doctor VARCHAR(255) NULL;
```

Texto livre com o nome do médico solicitante (indicação clínica) do exame/atendimento —
**opcional, sem cadastro/autocomplete de médicos** (decisão fechada com o usuário no card
CRMLAB-9). `NULL` = nenhum médico informado (proposta antiga ou campo deixado em branco); string
vazia é normalizada para `NULL` pelo `ProposalService.create` antes de gravar — mesma convenção
de "um número, uma origem" para ausência de valor (BUSINESS_RULES §10). **Imutável após a
criação**, igual a `insurance_id`: não há `PATCH` que altere este campo nesta onda — se um fluxo
de edição de proposta já criada precisar mudar o médico solicitante, isso é decisão nova,
registrada como limitação declarada. Exposto em `ProposalDetail.requestingDoctor`
(API_CONTRACTS.md §3); **não** entra em `Proposal` (listagem/pipeline) — não há campo para ele no
`ProposalCard` (PAGES.md §5), só no detalhe/modal.

Numeração sequencial **POR TENANT**, gerada no `ProposalRepository.insertProposal` (
`pg_advisory_xact_lock(hashtext(tenant_id))` + `MAX(proposal_number) + 1`, na MESMA transação
do `INSERT` — sem tabela de contador dedicada). Existe para rastreamento citável por
telefone/WhatsApp (`id` é UUID, não citável) — exposta em `Proposal.proposalNumber`
(API_CONTRACTS.md §3), formatada na UI como `#000123` (`formatProposalNumber`,
`@crm-lab/shared`).

### 6. `proposal_items`
Itens dentro de uma proposta (exames selecionados).

**`tenant_id`:** coluna própria, redundante com `proposals.tenant_id` de propósito. Sem ela a
policy de RLS precisaria de um `EXISTS` na proposta a cada linha lida, e a tabela violaria a regra
"`tenant_id` é obrigatório em toda tabela de dados de laboratório" (AGENTS.md, Contrato 2).
O service preenche sempre com o `tenant_id` da proposta pai.

```sql
CREATE TABLE proposal_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,          -- D-002: obrigatório em toda tabela de dados
  proposal_id UUID NOT NULL,
  exam_id UUID NOT NULL,
  quantity INT DEFAULT 1,
  unit_price NUMERIC(12,2) NOT NULL,
  position INT NOT NULL DEFAULT 0,  -- D-071 (migração 003): ordem em que o atendente montou
  
  -- Snapshot do nome do exame (para histórico)
  exam_name VARCHAR(255) NOT NULL,
  
  created_at TIMESTAMP DEFAULT NOW(),
  
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (proposal_id) REFERENCES proposals(id) ON DELETE CASCADE,
  FOREIGN KEY (exam_id) REFERENCES exam_catalog(id),
  CHECK (quantity > 0)
);

CREATE INDEX idx_proposal_items_proposal_id ON proposal_items(proposal_id);
CREATE INDEX idx_proposal_items_tenant_id ON proposal_items(tenant_id);
CREATE INDEX idx_proposal_items_proposal_position                    -- migração 003
  ON proposal_items(proposal_id, "position");
```

**`position` (D-071)** fecha o pedido do Agent-API-Proposals em STATUS.md. A ordem dos itens é
a que o atendente montou. Até a Onda 6 ela era mantida deslocando `created_at` em 1
microssegundo por item, porque o desempate por `id` (UUID aleatório) embaralhava a lista; esse
truque **foi removido** junto com a coluna — uma coluna de tempo servindo de coluna de ordem
sobrevive a qualquer reprocessamento que normalize timestamps. Com a coluna:

- o `INSERT` grava `position` = índice do item no array do request (base 0);
- toda leitura de itens ordena por **`position ASC, created_at ASC`** (o segundo critério cobre
  as linhas antigas, todas com `position = 0`);
- o `DEFAULT 0` torna a migração compatível com o dado existente — nenhum backfill seria
  *obrigatório*. A 003 mesmo assim preenche `position` a partir da ordem atual
  (`ROW_NUMBER() OVER (PARTITION BY proposal_id ORDER BY created_at ASC, id ASC) - 1`), para que
  uma proposta já existente não dependa do segundo critério para não embaralhar. O desempate por
  `id` torna o resultado estável quando dois itens compartilham o mesmo `created_at`.

**Coluna nova (migração `005_insurances_and_catalog.sql`, Onda 7):**

```sql
ALTER TABLE proposal_items
  ADD COLUMN price_source VARCHAR(20) NOT NULL DEFAULT 'private',
  ADD CONSTRAINT proposal_items_price_source_check CHECK (price_source IN ('insurance', 'private'));
```

Snapshot: com que origem o `unit_price` do item foi resolvido no momento da criação (D-004 —
mesma disciplina de `exam_name`/`unit_price`). `DEFAULT 'private'` cobre o dado existente (todas
as propostas anteriores à Onda 7 eram particulares por definição, já que `insurance_id` não
existia).

### 7. `exam_catalog`
Catálogo de exames por laboratório.

```sql
CREATE TABLE exam_catalog (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  name VARCHAR(255) NOT NULL,
  code VARCHAR(50) NOT NULL,
  description TEXT,
  preparation TEXT,
  turnaround_hours INT,
  price_private NUMERIC(12,2) NOT NULL,
  price_insurance NUMERIC(12,2) NOT NULL,
  is_active BOOLEAN DEFAULT TRUE,
  category VARCHAR(100),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  UNIQUE(tenant_id, code)
);

CREATE INDEX idx_exam_catalog_tenant_id ON exam_catalog(tenant_id);
CREATE INDEX idx_exam_catalog_active ON exam_catalog(is_active);
```

**Colunas novas (migração `005_insurances_and_catalog.sql`, Onda 7 — D-081):**

```sql
ALTER TABLE exam_catalog
  ADD COLUMN tuss_code VARCHAR(10),                       -- Código TUSS (tabela 22), 8 dígitos
  ADD COLUMN amb_code VARCHAR(20),                        -- Código AMB legado (de-para do faturamento)
  ADD COLUMN material VARCHAR(255),                       -- Ex.: "Sangue — tubo tampa roxa (EDTA)"
  ADD COLUMN source VARCHAR(20) NOT NULL DEFAULT 'manual', -- CHECK: manual | lis
  ADD CONSTRAINT exam_catalog_source_check CHECK (source IN ('manual', 'lis'));
```

`tuss_code` e `amb_code` são `NULL` quando o código não foi confirmado pela pesquisa do seed —
**nunca inventados** (D-081). `source` só existe e é exibida nesta onda; a sincronização LIS que
decide quem vence numa edição concorrente é de onda futura, pós-resposta do Bitlab.
`price_insurance` (coluna única atual) **permanece** — passo 1 da regra dos 3 passos de
AGENTS.md: deixa de ser exibida/editável na UI (o preço por convênio passa a viver em
`exam_prices`, §19), e a remoção (passo 3) é pendência registrada com dono em `docs/STATUS.md`
para onda futura. Nenhum contrato de leitura existente quebra.

### 8. `themes`
Temas/Personalização visual por tenant.

```sql
CREATE TABLE themes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  accent VARCHAR(7) NOT NULL, -- hex color
  accent_2 VARCHAR(7) NOT NULL,
  bg VARCHAR(7) NOT NULL,
  surface VARCHAR(7) NOT NULL,
  text VARCHAR(7) NOT NULL,
  font_id VARCHAR(50) DEFAULT 'figtree', -- figtree, etc
  radius_id VARCHAR(50) DEFAULT 'md', -- sm, md, lg (reto/suave/redondo)
  brand_name VARCHAR(255),
  logo_url VARCHAR(500),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
);

CREATE INDEX idx_themes_tenant_id ON themes(tenant_id);
```

### 9. `audit_logs`
Auditoria de todas as ações (multitenant).

```sql
CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  user_id UUID,
  action VARCHAR(100) NOT NULL, -- create, update, delete, approve, etc
  entity_type VARCHAR(50) NOT NULL, -- proposal, conversation, user, etc
  entity_id UUID NOT NULL,
  old_values JSONB,
  new_values JSONB,
  ip_address VARCHAR(50),
  user_agent VARCHAR(500),
  timestamp TIMESTAMP DEFAULT NOW(),
  
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_audit_logs_tenant_id ON audit_logs(tenant_id);
CREATE INDEX idx_audit_logs_timestamp ON audit_logs(timestamp);
```

---

### 10. `proposal_status_history`
Histórico de mudanças de estágio de uma proposta. É a origem do campo `history` de
`GET /proposals/:id` (`docs/api/API_CONTRACTS.md`). Acrescentada por D-012c.

```sql
CREATE TABLE proposal_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  proposal_id UUID NOT NULL,
  status VARCHAR(50) NOT NULL,
  changed_by UUID,                       -- User ID (nullable: mudança do sistema)
  changed_at TIMESTAMP DEFAULT NOW(),

  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (proposal_id) REFERENCES proposals(id) ON DELETE CASCADE,
  FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL,
  CHECK (status IN ('novo_contato', 'orcamento_enviado', 'follow_up', 'negociacao', 'ganho', 'perdido'))
);

CREATE INDEX idx_proposal_status_history_proposal ON proposal_status_history(proposal_id, changed_at);
CREATE INDEX idx_proposal_status_history_tenant_id ON proposal_status_history(tenant_id);
```

**Migração 030 (CRMLAB-59, D-207/D-208)** acrescenta duas colunas, ambas nulas em toda linha
existente (sem backfill):

```sql
ALTER TABLE proposal_status_history
  ADD COLUMN automation JSONB NULL,           -- { rule, days, dayCounting } quando o motor de tempo moveu
  ADD COLUMN stale_alerted_at TIMESTAMP NULL; -- alerta de "Novo orçamento" parado já saiu para esta entrada
```

- `automation` preenchido = a linha foi gravada pelo **motor de tempo** (`changed_by` é `NULL`).
  `changed_by` nulo com `automation` nulo = LIS ou criação automática do Bitlab. `rule` é uma das
  chaves de `TimerRuleKey` (`sentToFollowUp`, `negotiationToFollowUp`, `followUpToLost`).
- `stale_alerted_at` só é escrito na linha de **entrada** em `novo_contato` (a última linha com o
  estágio atual) e marca que o alerta daquela entrada já saiu: é o "uma vez por entrada" (D-207).

O ProposalService grava uma linha a cada transição aceita (inclusive a criação, com
`novo_contato`). A ordenação do `history` na resposta é `changed_at ASC`.

---

### 11. `internal_channels`
Canais e DMs do chat interno do laboratório (`docs/backend/SERVICES.md` §7).
Canais padrão criados no onboarding: `Geral` (chave `geral`) e `Avisos gerais` (chave `avisos`) — CRMLAB-146, D-318.

```sql
CREATE TABLE internal_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  key VARCHAR(100) NOT NULL,                   -- 'geral', 'avisos' ou 'dm:{menorId}:{maiorId}'
  name VARCHAR(255) NOT NULL,                  -- 'Geral'; em DM é valor interno (D-101)
  kind VARCHAR(20) NOT NULL DEFAULT 'channel', -- channel | dm
  dm_user_a_id UUID,                           -- só em DM; dm_user_a_id < dm_user_b_id
  dm_user_b_id UUID,                           -- migração 010 (D-101)
  created_at TIMESTAMP DEFAULT NOW(),

  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (dm_user_a_id) REFERENCES users(id),
  FOREIGN KEY (dm_user_b_id) REFERENCES users(id),
  UNIQUE (tenant_id, key),
  CHECK (kind IN ('channel', 'dm')),
  CHECK (
    (kind = 'dm' AND dm_user_a_id IS NOT NULL AND dm_user_b_id IS NOT NULL
      AND dm_user_a_id < dm_user_b_id)
    OR
    (kind = 'channel' AND dm_user_a_id IS NULL AND dm_user_b_id IS NULL)
  )
);

CREATE INDEX idx_internal_channels_tenant_id ON internal_channels(tenant_id);
CREATE INDEX idx_internal_channels_dm_a ON internal_channels(dm_user_a_id);
CREATE INDEX idx_internal_channels_dm_b ON internal_channels(dm_user_b_id);
```

`UNIQUE (tenant_id, key)` é o que permite ao `createSystemPost(tenantId, channelKey, ...)`
resolver o canal pela chave sem ambiguidade — e também é o que torna
`POST /internal-chat/dms` idempotente: a chave canônica `dm:{menorId}:{maiorId}` (D-101)
garante um único canal por par de usuários, sem depender de checar `dm_user_a_id`/
`dm_user_b_id` antes de inserir.

`dm_user_a_id`/`dm_user_b_id` (migração `010_internal_chat_dm.sql`) existem para dois usos
que a `key` sozinha não resolve bem: **(1)** filtrar quais DMs um usuário pode ver/acessar
— `WHERE ch.kind = 'channel' OR $userId IN (dm_user_a_id, dm_user_b_id)`, usado por
`listChannels` e `findChannelById` (D-101: um não-participante recebe `NOT_FOUND`, nunca
enxerga a DM); **(2)** resolver o nome a exibir (`otherUserName`) sem parsear a `key`. O
`CHECK dm_user_a_id < dm_user_b_id` é o par ordenado canônico — evita duas linhas para o
mesmo par com a ordem trocada.

---

### 12. `internal_messages`
Mensagens dos canais internos.

```sql
CREATE TABLE internal_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  channel_id UUID NOT NULL,
  sender_id UUID,                       -- NULL quando is_system = TRUE
  content TEXT NOT NULL,
  attached_proposal_id UUID,            -- renderiza como cartão no frontend
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW(),
  edited_at TIMESTAMPTZ,                -- migração 058 (CRMLAB-117, §43)
  deleted_at TIMESTAMPTZ,               -- idem: apagada para todos, escondida

  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (channel_id) REFERENCES internal_channels(id) ON DELETE CASCADE,
  FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (attached_proposal_id) REFERENCES proposals(id) ON DELETE SET NULL
);

CREATE INDEX idx_internal_messages_channel_created ON internal_messages(channel_id, created_at DESC);
CREATE INDEX idx_internal_messages_tenant_id ON internal_messages(tenant_id);
```

---

### 13. `refresh_tokens`
Refresh tokens do AuthService, guardados **hasheados** (nunca em claro).

```sql
CREATE TABLE refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  user_id UUID NOT NULL,
  token_hash VARCHAR(255) NOT NULL UNIQUE,
  expires_at TIMESTAMP NOT NULL,
  revoked_at TIMESTAMP,                 -- logout / rotação
  absolute_expires_at TIMESTAMPTZ NOT NULL, -- teto da FAMÍLIA (CRMLAB-35, D-154)
  revoked_reason TEXT,                  -- 'rotated' | 'security' | NULL (CRMLAB-35, D-154)
  created_at TIMESTAMP DEFAULT NOW(),

  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX idx_refresh_tokens_user_id ON refresh_tokens(user_id);
CREATE INDEX idx_refresh_tokens_tenant_id ON refresh_tokens(tenant_id);
CREATE INDEX idx_refresh_tokens_expires_at ON refresh_tokens(expires_at);
CREATE INDEX idx_refresh_tokens_absolute_expires_at ON refresh_tokens(absolute_expires_at);
```

Token válido = `revoked_at IS NULL AND expires_at > NOW() AND absolute_expires_at > NOW()`.

`absolute_expires_at` (CRMLAB-35, D-154): teto de 30 dias da FAMÍLIA (não do token
individual) — gravado no login e CARREGADO adiante em cada rotação, nunca reiniciado. Vencido
esse teto, o próximo refresh recusa mesmo com o token em si ainda dentro dos 7 dias rotativos.

É a única coluna de data desta tabela em `TIMESTAMPTZ`, e de propósito: é a única que faz
*round-trip* (lida do banco e regravada a cada rotação). Em `TIMESTAMP` naive o driver devolve
`Date` interpretando o valor como hora **local** enquanto a escrita manda UTC — o teto andava
para frente o equivalente ao fuso a cada rotação, e uma sessão ativa empurraria o próprio teto
para sempre. **Dívida conhecida:** `expires_at` e `revoked_at` têm o mesmo desvio na comparação
(3 h em UTC-3), sem efeito prático numa janela de 7 dias porque nunca são regravadas a partir
do que foi lido.

`revoked_reason` (CRMLAB-35, D-154): `'rotated'` = token consumido numa rotação normal —
reaparecer depois disso é sinal de roubo e derruba a família (D-015). `'security'` = derrubado
em massa por troca de senha ou desativação de usuário — reaparecer é o outro dispositivo
descobrindo que caiu, não ataque, e recusa só aquele token. `NULL` em linhas anteriores à
migração 022, lido como `'rotated'`.

Limpeza periódica (D-155, `main.ts`) apaga linhas com `expires_at`/`revoked_at` há mais de 7
dias — best-effort, não crítico.

---

### 14. `patients` (migração 003 — D-059)
Entidade própria do paciente. Antes da Onda 6, nome/telefone/e-mail viviam denormalizados em
`conversations`; a ficha `/patients/:id` (PAGES.md §3) exige cadastro editável, e um cadastro
que mora em N conversas não tem onde ser editado uma vez só.

```sql
CREATE TABLE patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  phone VARCHAR(20) NOT NULL,             -- identidade do paciente no tenant
  name VARCHAR(255),
  email VARCHAR(255),
  birth_date DATE,
  document VARCHAR(14),                   -- CPF, só dígitos
  notes TEXT,                             -- interno (BUSINESS_RULES §7)
  tags JSONB NOT NULL DEFAULT '[]',
  custom_fields JSONB NOT NULL DEFAULT '{}',
  anonymized_at TIMESTAMP,                -- LGPD (D-063). NOT NULL = cadastro apagado
  inactivated_at TIMESTAMP,               -- D-133. NOT NULL = paciente inativo
  inactivation_reason TEXT,               -- so existe enquanto inactivated_at NOT NULL
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),

  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  UNIQUE (tenant_id, phone)
);

CREATE INDEX idx_patients_tenant_id ON patients(tenant_id);
CREATE INDEX idx_patients_document ON patients(tenant_id, document);
CREATE INDEX idx_patients_name
  ON patients USING GIN (to_tsvector('portuguese', COALESCE(name, '')));  -- sem uso desde 061

-- Migração 061 (D-296/D-297): busca por pedaço do nome. Condicional: só se pg_trgm existir.
CREATE INDEX idx_patients_name_trgm
  ON patients USING GIN (lower(crm_unaccent(name)) gin_trgm_ops);

CREATE TRIGGER trg_patients_updated_at
  BEFORE UPDATE ON patients
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
```

- **`UNIQUE (tenant_id, phone)`** é o que faz o webhook deduplicar: `findOrCreateByPhone`
  resolve o paciente pelo telefone dentro do tenant. Dois laboratórios podem ter o mesmo
  telefone — são pacientes distintos, e a unicidade é por tenant, nunca global.
- **Não há `DELETE`.** Propostas históricas apontam para conversas que apontam para o paciente;
  apagar a linha quebraria o histórico. O caminho LGPD é `anonymized_at` (D-063).
- `phone` continua `NOT NULL` depois da anonimização: o valor é substituído por
  `'anon-' || substring(id::text, 1, 8)`, que preserva `NOT NULL` **e** a unicidade.
- `document` é gravado só com dígitos (o CPF formatado é assunto do frontend). O índice
  `(tenant_id, document)` serve a busca por documento; não é `UNIQUE` — cadastro sem CPF é o
  caso normal, e dois cadastros do mesmo CPF em telefones diferentes acontecem na prática.
- **`inactivated_at`/`inactivation_reason` (migração 018 — D-133, CRMLAB-11).** Mesmo desenho de
  `anonymized_at`: sem tabela de histórico, sem `DELETE`. `inactivated_at NOT NULL` esconde o
  paciente de `GET /patients` por padrão (checkbox "Mostrar inativos" pede
  `?includeInactive=true`); os dados (conversas, propostas) continuam intactos. Reativar zera os
  dois campos — a justificativa da reativação vai só para `audit_logs`
  (`inactivate_patient`/`reactivate_patient`), nunca para a linha.
- **Busca por nome (migração 061 — D-296/D-297, CRMLAB-125).** Por pedaço: cada palavra digitada
  vira `lower(crm_unaccent(name)) LIKE '%palavra%'`, e o índice trigram `idx_patients_name_trgm`
  usa **exatamente** essa expressão (diferente = índice não usado). `crm_unaccent` (043) vem
  antes do `lower` porque `lower()` de letra acentuada depende do locale. O índice só é criado
  se a extensão `pg_trgm` puder ser criada (trusted no PG 13+, contrib do `postgres:16-alpine`;
  no PGlite dos testes é carregada pelo `PgliteDriver`) — sem ela a busca segue correta, sem
  índice. O índice full-text antigo `idx_patients_name` (003) ficou sem uso.

**Backfill (migração 003):** uma linha por `(tenant_id, patient_phone)` distinto de
`conversations`. `name` e `email` recebem o valor **não nulo mais recente** daquele telefone
(`ARRAY_AGG(... ORDER BY last_message_at DESC NULLS LAST, created_at DESC) FILTER (WHERE ... IS
NOT NULL)`), e os dois campos são escolhidos **independentemente**: uma conversa recente sem
e-mail não apaga o e-mail que a conversa anterior conhecia — o cadastro fica com o melhor de
cada campo, não com o retrato de uma única conversa. `created_at` do paciente é o `MIN` das
conversas daquele telefone. Em seguida, `UPDATE conversations SET patient_id = ...` casando por
`(tenant_id, patient_phone)`.

---

### 15. `tenant_channels` (migração 003 — D-064)
Conexão de canal por laboratório. Fecha o pedido do Agent-API-Conversations em STATUS.md
(D-024): enquanto esta tabela não existia, as credenciais vinham de env var e a identidade do
tenant, do slug na URL do webhook.

```sql
CREATE TABLE tenant_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  channel VARCHAR(50) NOT NULL,          -- whatsapp | sms | web | direct
  display_name VARCHAR(255),
  phone_number_id VARCHAR(255),          -- id público do número no provedor
  phone_number VARCHAR(30),
  api_token TEXT,                        -- SEGREDO: nunca sai do backend (no whatsapp: apikey do QR)
  cloud_api_token TEXT,                  -- SEGREDO: token da Meta (whatsapp), migração 063, §47
  waba_id VARCHAR(64),                   -- conta WhatsApp Business (Meta), público; migração 063, §47
  cloud_api_since TIMESTAMP,             -- entrada em cloud_api (trigger); início da janela, migração 066, §47
  webhook_secret TEXT,                   -- SEGREDO: nunca sai do backend
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  connected_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),

  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  UNIQUE (tenant_id, channel),
  CHECK (channel IN ('whatsapp', 'sms', 'web', 'direct'))
);

CREATE INDEX idx_tenant_channels_tenant_id ON tenant_channels(tenant_id);

CREATE TRIGGER trg_tenant_channels_updated_at
  BEFORE UPDATE ON tenant_channels
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
```

**`api_token` e `webhook_secret` não aparecem em nenhuma resposta de API** — nem mascarados no
banco, nem em log, nem em audit log (`newValues` grava `"api_token": "[REDACTED]"`). A API
devolve `apiTokenMasked` (`'••••••••' + últimos 4`) e `webhookSecretSet: boolean`. Ver
API_CONTRACTS.md §6. Repositório que fizer `SELECT *` nesta tabela e devolver a linha ao
controller é bug de segurança: o repositório projeta colunas explicitamente.

`UNIQUE (tenant_id, channel)` é o que permite ao `PATCH /settings/channels` fazer upsert pela
chave `channel` em vez de exigir o `id` na tela.

**Colunas novas (migração `005_insurances_and_catalog.sql`, Onda 7 — Bloco B):**

```sql
ALTER TABLE tenant_channels
  ADD COLUMN connection_mode VARCHAR(20) NOT NULL DEFAULT 'cloud_api',
  ADD CONSTRAINT tenant_channels_connection_mode_check CHECK (connection_mode IN ('cloud_api', 'qr')),
  ADD COLUMN accepted_terms_at TIMESTAMP NULL,
  ADD COLUMN accepted_terms_by UUID NULL,
  ADD CONSTRAINT fk_tenant_channels_accepted_terms_by
    FOREIGN KEY (accepted_terms_by) REFERENCES users(id) ON DELETE SET NULL;
```

`connection_mode` decide o driver de envio no `WhatsAppCredentialsResolver` (SERVICES.md §11/
§16): `cloud_api` é a API oficial da Meta (comportamento de hoje, default — linha ausente ou
coluna antiga também vale `cloud_api`); `qr` é o número próprio pareado via QR code no gateway
Evolution, sem API oficial. `accepted_terms_at`/`accepted_terms_by` registram o aceite do termo
de risco do QR (banimento, violação de ToS) — é dado do **canal**, não só do audit log: a UI
precisa saber, na abertura da tela, se o termo já foi aceito, sem depender de uma consulta a
`audit_logs`. Quando `apikey` é gravada para uma instância `qr`, ela usa o `api_token` desta
tabela, cifrada com a mesma infra da D-076 (`CHANNEL_SECRET_KEY`). O token da Meta do mesmo
laboratório fica em `cloud_api_token` (migração 063, D-308 item 3): parear o QR não o apaga.
`cloud_api_token` segue a mesma regra de write-only de `api_token`.

---

### 16. `tenant_settings` (migração 003 — D-065)
Configuração **operacional** do laboratório: modo de distribuição, mensagens automáticas e
horário de atendimento. 1:1 com `tenants`.

```sql
CREATE TABLE tenant_settings (
  tenant_id UUID PRIMARY KEY,
  distribution_mode VARCHAR(20) NOT NULL DEFAULT 'manual',  -- manual | round_robin
  greeting_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  greeting_message TEXT,
  offhours_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  offhours_message TEXT,
  business_hours JSONB NOT NULL DEFAULT '{"timezone":"America/Sao_Paulo","days":{}}',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),

  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CHECK (distribution_mode IN ('manual', 'round_robin'))
);

CREATE TRIGGER trg_tenant_settings_updated_at
  BEFORE UPDATE ON tenant_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
```

**Por que tabela própria e não colunas em `tenants`:** `tenants` é a tabela raiz, escrita pelo
console da plataforma (identidade, plano, assinatura) e sob RLS por `id`, não por `tenant_id`.
Misturar configuração de operação do laboratório ali significaria o `PATCH` de uma tela de
admin de tenant escrevendo na mesma linha que o console de billing edita, e uma policy de RLS
com forma diferente das outras. `tenant_settings` tem `tenant_id` como PK **e** chave da policy
padrão — o mesmo formato das demais 15 tabelas.

`business_hours` é JSONB por ser configuração de exibição/decisão lida inteira, nunca filtrada
por parte. Shape (validado no service, tipado em `shared/types/settings.types.ts`):

```json
{ "timezone": "America/Sao_Paulo",
  "days": { "mon": { "start": "08:00", "end": "18:00" }, "sat": null } }
```

Dia ausente ou `null` = fechado. **Linha ausente = defaults** (`manual`, mensagens desligadas,
`America/Sao_Paulo`, sem dias): o `GET` responde os defaults sem gravar, e o primeiro `PATCH`
faz `INSERT ... ON CONFLICT (tenant_id) DO UPDATE`. O onboarding
(`POST /platform/tenants`) **não** precisa criar a linha.

---

### 17. `channel_reads` (migração 003 — D-068)
Estado de leitura de canal interno, por usuário. É o que faz `Channel.unreadCount` zerar
(pendência D5 da Onda 5; supera D-044, que servia `0` fixo por falta de tabela).

```sql
CREATE TABLE channel_reads (
  tenant_id UUID NOT NULL,
  channel_id UUID NOT NULL,
  user_id UUID NOT NULL,
  last_read_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),

  PRIMARY KEY (channel_id, user_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (channel_id) REFERENCES internal_channels(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX idx_channel_reads_tenant_id ON channel_reads(tenant_id);
CREATE INDEX idx_channel_reads_user ON channel_reads(user_id);

CREATE TRIGGER trg_channel_reads_updated_at
  BEFORE UPDATE ON channel_reads
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
```

- `tenant_id` é redundante com o canal, e obrigatório pelo mesmo motivo de `proposal_items`
  (D-002 + AGENTS.md Contrato 2): sem ele a policy precisaria de um `EXISTS` no canal.
- Ausência de linha = usuário nunca abriu o canal → `lastReadAt: null` e `unreadCount` conta
  todas as mensagens de terceiros.
- `POST /internal-chat/channels/:id/read` faz
  `INSERT ... ON CONFLICT (channel_id, user_id) DO UPDATE SET last_read_at = NOW()`.
  Idempotente por construção.
- A policy de `channel_reads` (migração 004) isola por `tenant_id` como as demais **e**, no
  `WITH CHECK`, exige que `channel_id` e `user_id` existam no tenant do contexto: as FKs são
  verificadas fora do RLS, então sem isso um `INSERT` feito no contexto de A poderia gravar a
  leitura do usuário de B — linha válida para o banco e atravessando a fronteira do produto.
- `unreadCount` do canal é **derivado**, nunca materializado (BUSINESS_RULES §5):

```sql
COUNT(*) FILTER (
  WHERE m.created_at > COALESCE(r.last_read_at, '-infinity'::timestamp)
    AND (m.sender_id IS DISTINCT FROM :userId)
)
```

Mensagem de sistema (`sender_id IS NULL`) **conta**.

---

### 18. `insurances` (migração 005 — Onda 7, D-081/D-082)
Convênio do laboratório. Fecha o pedido da integração Bitlab Fase 1 (Trilha A) de modelar
convênio como entidade, em vez de um único `price_insurance` em `exam_catalog`.

```sql
CREATE TABLE insurances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  name VARCHAR(255) NOT NULL,            -- nome usual: "Unimed Tubarão"
  official_name VARCHAR(255),            -- razão social, opcional
  ans_code VARCHAR(20),                  -- registro ANS, opcional (SC Saúde não tem)
  type VARCHAR(30) NOT NULL,             -- CHECK: cooperativa|medicina_grupo|seguradora|autogestao|especial
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  UNIQUE (tenant_id, name),
  CHECK (type IN ('cooperativa', 'medicina_grupo', 'seguradora', 'autogestao', 'especial'))
);

CREATE INDEX idx_insurances_tenant_id ON insurances(tenant_id);
CREATE INDEX idx_insurances_active ON insurances(is_active);

CREATE TRIGGER trg_insurances_updated_at
  BEFORE UPDATE ON insurances
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
```

**"Particular" NÃO é uma linha desta tabela** (D-082): particular é a ausência de convênio
(`proposals.insurance_id NULL`). Um convênio fantasma "Particular" exigiria espelhar
`price_private` em `exam_prices` — uma segunda origem para o mesmo número
(BUSINESS_RULES.md §5). Sem `DELETE`: desativação por `PATCH { isActive: false }`, mesmo padrão
do catálogo (D-004).

### 19. `exam_prices` (migração 005 — Onda 7)
Preço por (exame, convênio). É a tabela que o espelhamento do Bitlab (quando houver resposta
deles) vai escrever — a coluna `exam_catalog.source` (§7) decide quem vence numa edição
concorrente, de onda futura.

```sql
CREATE TABLE exam_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  exam_id UUID NOT NULL,
  insurance_id UUID NOT NULL,
  price NUMERIC(12,2) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (exam_id) REFERENCES exam_catalog(id) ON DELETE CASCADE,
  FOREIGN KEY (insurance_id) REFERENCES insurances(id) ON DELETE CASCADE,
  UNIQUE (tenant_id, exam_id, insurance_id),
  CHECK (price >= 0)
);

CREATE INDEX idx_exam_prices_tenant_id ON exam_prices(tenant_id);
CREATE INDEX idx_exam_prices_exam_id ON exam_prices(exam_id);
CREATE INDEX idx_exam_prices_insurance_id ON exam_prices(insurance_id);

CREATE TRIGGER trg_exam_prices_updated_at
  BEFORE UPDATE ON exam_prices
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
```

Linha ausente para um (exame, convênio) não é erro: `ExamCatalogService.list`/
`resolveActiveByIds` (SERVICES.md §5, com `insuranceId`) cai em `exam_catalog.price_private`,
marcando `priceSource: "private"` — o fallback nunca bloqueia o orçamento (decisão 4 do spec da
Onda 7). `PUT /exams/:id/prices` (API_CONTRACTS.md §4) faz upsert em lote com semântica de
estado completo: linha ausente do corpo do PUT é removida da tabela.

### 20. `exam_synonyms` (migração 005 — Onda 7)
Nomes alternativos do exame, para a busca de `GET /exams?search=` casar também por sinônimo.

```sql
CREATE TABLE exam_synonyms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  exam_id UUID NOT NULL,
  synonym VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (exam_id) REFERENCES exam_catalog(id) ON DELETE CASCADE,
  UNIQUE (tenant_id, exam_id, synonym)
);

CREATE INDEX idx_exam_synonyms_tenant_id ON exam_synonyms(tenant_id);
CREATE INDEX idx_exam_synonyms_exam_id ON exam_synonyms(exam_id);
```

Sem trigger de `updated_at`: a linha inteira é regravada (delete + insert) a cada PATCH que
enviar `synonyms`, nunca atualizada em lugar — não há coluna para atualizar além da própria
string. Busca: `EXISTS (SELECT 1 FROM exam_synonyms s WHERE s.tenant_id = e.tenant_id AND
s.exam_id = e.id AND folded(s.synonym) LIKE ...)` como terceiro ramo do `OR` de
`exam.repository.ts`, mesma dobra de caixa/acento (`folded()` = `translate + lower`,
`unaccent` indisponível no PGlite) já usada para nome e código. Por ser comportamento do
endpoint, vale automaticamente para `/catalog`, `/budget/new` e qualquer consumidor futuro.

---

### 21. `conversation_pins` (migração 007 — Onda 8 §2.3)
Conversa fixada no topo da lista, **por atendente**. Fixar é ferramenta pessoal: uma
atendente fixando não entope o topo da lista das outras.

```sql
CREATE TABLE conversation_pins (
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, conversation_id)
);

CREATE INDEX conversation_pins_lookup ON conversation_pins (tenant_id, user_id);
```

**Por que tabela e não coluna:** `pinned_at` em `conversations` seria menor, mas seria
estado COMPARTILHADO — o que uma pessoa fixa apareceria fixado para todo mundo. É assim
que WhatsApp e Slack se comportam e a expectativa do usuário já está formada.

Sem `id` próprio: a chave natural `(user_id, conversation_id)` já é a identidade da linha,
e é ela que torna `POST /pin` idempotente (`ON CONFLICT DO NOTHING`). `tenant_id` existe
para o RLS — `user_id` sozinho bastaria para a consulta, mas a policy precisa da coluna.

---

### 22. `quick_replies` (migração 008 — Onda 8 §3.2)
Respostas rápidas ("macros") do laboratório — o texto que a atendente dispara digitando
`/atalho` no Composer.

```sql
CREATE TABLE quick_replies (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  shortcut   TEXT NOT NULL,          -- sem a barra: "horariocoleta"
  title      TEXT NOT NULL,
  content    TEXT NOT NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT quick_replies_shortcut_format CHECK (shortcut ~ '^[a-z0-9-]{2,32}$'),
  UNIQUE (tenant_id, shortcut)
);
```

**O CHECK não é decoração.** `shortcut` é o que a pessoa digita depois da `/`: se aceitasse
maiúscula, acento ou espaço, `/Horário Coleta` viraria um atalho impossível de acertar no
teclado, e o filtro do menu nunca encontraria a macro. O banco recusa antes de a linha
existir; o service traduz a recusa em `VALIDATION_ERROR` com o campo `shortcut`.

`UNIQUE (tenant_id, shortcut)` — não global: dois laboratórios podem ter `/coleta` com
textos diferentes, e a unicidade só faz sentido dentro do tenant.

`created_by ON DELETE SET NULL`: a macro é do laboratório, não de quem a escreveu. Remover
a autora não pode apagar o texto que a equipe inteira usa todo dia.

Não há `is_active`: `DELETE /quick-replies/:id` apaga de verdade. Diferente de convênio e
exame, macro não é referenciada por proposta nem por histórico — o texto já foi copiado
para a mensagem no momento do envio. O audit log guarda o conteúdo apagado.

---

### 23. `message_media` (migração 009 — Onda 8 §4)
Mídia de mensagem (foto, PDF, áudio) — o arquivo em si fica em disco (`MEDIA_DIR`,
volume local, sem MinIO/S3 nesta onda); esta tabela guarda só o metadado.

```sql
CREATE TABLE message_media (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  message_id  UUID REFERENCES messages(id) ON DELETE CASCADE,
  mime_type   TEXT NOT NULL,
  file_name   TEXT NOT NULL,
  byte_size   INTEGER NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX message_media_tenant_lookup ON message_media (tenant_id);
```

**`message_id` é NULLABLE de propósito.** O arquivo é gravado em disco — com o nome
IGUAL ao `id` desta linha — antes de a mensagem existir, porque `messages.attachment_url`
precisa do id para ser montado (`/api/v1/media/<id>`). A ordem é: insere a linha (sem
`message_id`) → grava o arquivo → cria a mensagem com o `attachmentUrl` já resolvido →
`UPDATE message_media SET message_id = ...`.

**`file_name` nunca vira nome de arquivo em disco.** O arquivo é nomeado pelo `id`
(UUID gerado pelo Postgres); `file_name` é só o que a tela mostra. Aceitar o nome que o
usuário mandou no CAMINHO do disco é travessia de diretório pronta.

`GET /media/:id` nunca é servido como arquivo estático público (`express.static`
apontando para a pasta) — é exame e áudio de paciente, e UUID adivinhado sobre uma pasta
estática seria vazamento de dado de saúde sem passar por autenticação nem por RLS.

---

### 24. `attendants` (migração 012 — Onda 9, D-112)
Atendente do LIS. O `USUÁRIO` da planilha de orçamentos vira `attendant_id`; ligar a um
`users.id` (login no CRM) é **opcional e manual** — atendente do LIS não precisa ser usuário do
sistema. Fecha a modelagem do spec da fusão CRM Lab + FluxoLab §2.1.

```sql
CREATE TABLE attendants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  name VARCHAR(255) NOT NULL,
  folded_name VARCHAR(255) GENERATED ALWAYS AS (
    lower(regexp_replace(trim(name), '\s+', ' ', 'g'))
  ) STORED,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  user_id UUID NULL,                     -- opcional: liga o atendente a um login do CRM
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),

  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (tenant_id, user_id),
  UNIQUE (tenant_id, folded_name)
);

CREATE INDEX idx_attendants_tenant_id ON attendants(tenant_id);
CREATE INDEX idx_attendants_user_id ON attendants(user_id);

CREATE TRIGGER trg_attendants_updated_at
  BEFORE UPDATE ON attendants
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
```

`folded_name` (**D-111**, mesma família de `GENERATED … STORED` de `lis_budgets` abaixo) é o que
faz `UNIQUE (tenant_id, folded_name)` deduplicar "Maria Souza", "maria souza" e "Maria  Souza"
(espaço duplo) como o mesmo atendente — nome de atendente na planilha do LIS não tem disciplina
de digitação (BUSINESS_RULES.md §11). Acento **não** é removido (ao contrário de
`exam.repository.folded()`, que usa `translate`): avaliar essa remoção é risco explícito do spec,
registrado para decisão futura, não implementado nesta onda.

`UNIQUE (tenant_id, user_id)` permite `NULL` múltiplos (comportamento padrão de `UNIQUE` do
Postgres com `NULL`): vários atendentes sem login não colidem entre si; um `user_id` já ligado a
outro atendente é rejeitado.

### 25. `lis_imports` (migração 012 — Onda 9, D-109)
Histórico **imutável** de importação de planilha do LIS (e de "Limpar base"). Sem `DELETE` na
API — é o log de auditoria da própria importação, não um dado de trabalho.

```sql
CREATE TABLE lis_imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  kind VARCHAR(20) NOT NULL,             -- CHECK: import | purge | sync (sync: migração 026, D-185)
  file_name VARCHAR(255),                -- NULL em kind='purge' e kind='sync'
  rows_in_file INT,
  rows_accepted INT,
  rows_rejected INT,
  proposals_won INT,                     -- preenchido só a partir da Onda 13 (D-118)
  status VARCHAR(20) NOT NULL DEFAULT 'processing', -- CHECK: processing | completed | failed
  error_message TEXT,
  created_by UUID,
  created_at TIMESTAMP DEFAULT NOW(),
  finished_at TIMESTAMP NULL,

  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CHECK (kind IN ('import', 'purge')), -- ampliado para 'sync' na 026 (abaixo)
  CHECK (status IN ('processing', 'completed', 'failed'))
);

CREATE INDEX idx_lis_imports_tenant_id ON lis_imports(tenant_id);
CREATE INDEX idx_lis_imports_tenant_created ON lis_imports(tenant_id, created_at DESC);
```

`GET /lis-imports/latest` (API_CONTRACTS.md §10) lê a linha mais recente por
`(tenant_id, created_at DESC)`; o índice composto existe para essa consulta, além da listagem
paginada. `proposals_won` fica em `0`/`NULL` até a Onda 13 ligar a conciliação (D-118) — a
coluna **nasce aqui** porque é o import quem sabe quantas propostas fechou naquela rodada, e
criar a coluna numa migração futura obrigaria a alterar uma tabela de histórico já escrita.

**`kind: 'sync'` (migração 026 — CRMLAB-52, D-185):** uma rodada da sincronização pela API do
Bitlab que recebeu pelo menos um orçamento. `file_name` fica `NULL`, e `created_by` fica `NULL`
quando foi o agendador (ou o id do admin, quando foi "Sincronizar agora"). `rows_in_file` conta
os orçamentos recebidos da API. Rodada sem nenhum orçamento **não** grava linha (§31).

```sql
ALTER TABLE lis_imports DROP CONSTRAINT lis_imports_kind_check;
ALTER TABLE lis_imports
  ADD CONSTRAINT lis_imports_kind_check CHECK (kind IN ('import', 'purge', 'sync'));
```

### 26. `lis_budgets` (migração 012 — Onda 9, D-110/D-111/D-114)
Uma linha por `UNIQUE (tenant_id, number)` — o orçamento do LIS, já deduplicado e consolidado
pelo `LisImportService` (BUSINESS_RULES.md §11: maior `total_value` vence). É a tabela que
`GET /lis-budgets*`, Resultados, Conferência e Busca Ativa leem.

```sql
CREATE TABLE lis_budgets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  number VARCHAR(50) NOT NULL,           -- coluna ORCAMENTO da planilha (obrigatória)
  issued_on DATE,                        -- DATA_ORÇAMENTO (D-110: DATE, não TIMESTAMP)
  patient_name VARCHAR(255),             -- NM_PACIENTE — dado pessoal sem patient_id (§6 do spec)

  insurance_1 VARCHAR(255),              -- CONVENIO1
  value_1 NUMERIC(12,2),                 -- VL_TOTAL1
  insurance_2 VARCHAR(255),              -- CONVENIO2
  value_2 NUMERIC(12,2),                 -- VL_TOTAL2
  insurance_3 VARCHAR(255),              -- CONVENIO3
  value_3 NUMERIC(12,2),                 -- VL_TOTAL3

  principal_insurance_name VARCHAR(255) GENERATED ALWAYS AS (
    CASE
      WHEN insurance_1 IS NOT NULL AND COALESCE(value_1, 0) > 0 THEN insurance_1
      WHEN insurance_2 IS NOT NULL AND COALESCE(value_2, 0) > 0 THEN insurance_2
      WHEN insurance_3 IS NOT NULL AND COALESCE(value_3, 0) > 0 THEN insurance_3
      WHEN insurance_1 IS NOT NULL THEN insurance_1
      WHEN insurance_2 IS NOT NULL THEN insurance_2
      WHEN insurance_3 IS NOT NULL THEN insurance_3
      ELSE NULL
    END
  ) STORED,
  -- Valor do CONVÊNIO PRINCIPAL — mesma seleção de principal_insurance_name
  -- acima, nunca a soma dos três (value_2/value_3 são cotações ALTERNATIVAS
  -- do mesmo orçamento, não valores adicionais). Corrigido pela migração 014
  -- (D-124) — a versão original de 012 somava os três por engano.
  total_value NUMERIC(12,2) GENERATED ALWAYS AS (
    CASE
      WHEN insurance_1 IS NOT NULL AND COALESCE(value_1, 0) > 0 THEN value_1
      WHEN insurance_2 IS NOT NULL AND COALESCE(value_2, 0) > 0 THEN value_2
      WHEN insurance_3 IS NOT NULL AND COALESCE(value_3, 0) > 0 THEN value_3
      WHEN insurance_1 IS NOT NULL THEN COALESCE(value_1, 0)
      WHEN insurance_2 IS NOT NULL THEN COALESCE(value_2, 0)
      WHEN insurance_3 IS NOT NULL THEN COALESCE(value_3, 0)
      WHEN COALESCE(value_1, 0) > 0 THEN value_1
      WHEN COALESCE(value_2, 0) > 0 THEN value_2
      WHEN COALESCE(value_3, 0) > 0 THEN value_3
      ELSE 0
    END
  ) STORED,

  -- Desconto/acréscimo/líquido por convênio (migração 057 — CRMLAB-114, D-278).
  -- Só a API do Bitlab manda (desde 23/10/2026); a planilha deixa NULL.
  discount_percent_1 NUMERIC(9,4),       -- PER_DESCONTO1 (só informativo)
  discount_value_1 NUMERIC(12,2),        -- VL_DESCONTO1 (a verdade do desconto)
  surcharge_value_1 NUMERIC(12,2),       -- VL_ACRESCIMO1
  payable_value_1 NUMERIC(12,2),         -- VL_APAGAR1 = VL_TOTAL1 − VL_DESCONTO1 + VL_ACRESCIMO1
  -- … idem _2 e _3 (null quando o convênio não existe)
  -- LÍQUIDO do CONVÊNIO PRINCIPAL — mesmo CASE de total_value, trocando value_n
  -- por COALESCE(payable_value_n, value_n): sem VL_APAGAR, líquido = bruto.
  -- A escolha do convênio continua pelo bruto.
  net_value NUMERIC(12,2) GENERATED ALWAYS AS (
    CASE
      WHEN insurance_1 IS NOT NULL AND COALESCE(value_1, 0) > 0 THEN COALESCE(payable_value_1, value_1)
      WHEN insurance_2 IS NOT NULL AND COALESCE(value_2, 0) > 0 THEN COALESCE(payable_value_2, value_2)
      WHEN insurance_3 IS NOT NULL AND COALESCE(value_3, 0) > 0 THEN COALESCE(payable_value_3, value_3)
      WHEN insurance_1 IS NOT NULL THEN COALESCE(payable_value_1, value_1, 0)
      WHEN insurance_2 IS NOT NULL THEN COALESCE(payable_value_2, value_2, 0)
      WHEN insurance_3 IS NOT NULL THEN COALESCE(payable_value_3, value_3, 0)
      WHEN COALESCE(value_1, 0) > 0 THEN COALESCE(payable_value_1, value_1)
      WHEN COALESCE(value_2, 0) > 0 THEN COALESCE(payable_value_2, value_2)
      WHEN COALESCE(value_3, 0) > 0 THEN COALESCE(payable_value_3, value_3)
      ELSE 0
    END
  ) STORED,

  insurance_id UUID NULL,                -- convênio resolvido; NULL = particular (D-082/D-114)
  attendant_name VARCHAR(255),           -- USUÁRIO/USUARIO cru da planilha
  attendant_id UUID NULL,                -- atendente resolvido (§24)
  insurance_average NUMERIC(12,2),       -- MEDIA_CONVENIO

  requisition_number VARCHAR(50),        -- REQUISICAO (5 aliases na planilha)
  requisition_value NUMERIC(12,2),       -- VALOR_REQUISICAO
  paid_value NUMERIC(12,2),              -- DERIVADO do extrato §26a (D-188): soma dos ativos, teto na requisição
  paid_on DATE,                          -- DERIVADO do extrato §26a (D-188): dia do último pagamento considerado

  -- Médico solicitante da requisição (migração 075 — CRMLAB-198, D-335). Só a API manda; §53.
  requesting_doctor_name VARCHAR(255),   -- MEDICO_SOLICITANTE
  requesting_doctor_council VARCHAR(10), -- CONSELHO_MEDICO (CRM, CRO…), maiúscula
  requesting_doctor_crm VARCHAR(20),     -- CRM_MEDICO, só dígitos
  requesting_doctor_uf CHAR(2),          -- UF_CRM_MEDICO, UF válida

  import_id UUID NOT NULL,               -- importação que gravou/atualizou esta linha por último
  proposal_id UUID NULL,                 -- conciliação (Onda 13, D-119) — nasce NULL nesta onda

  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),

  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (insurance_id) REFERENCES insurances(id),
  FOREIGN KEY (attendant_id) REFERENCES attendants(id),
  FOREIGN KEY (import_id) REFERENCES lis_imports(id),
  FOREIGN KEY (proposal_id) REFERENCES proposals(id) ON DELETE SET NULL,
  UNIQUE (tenant_id, number)
);

CREATE INDEX idx_lis_budgets_tenant_issued ON lis_budgets(tenant_id, issued_on);
CREATE INDEX idx_lis_budgets_tenant_paid ON lis_budgets(tenant_id, paid_on) WHERE paid_value > 0;
CREATE INDEX idx_lis_budgets_tenant_requisition ON lis_budgets(tenant_id, requisition_number);
CREATE INDEX idx_lis_budgets_tenant_attendant ON lis_budgets(tenant_id, attendant_id);

CREATE TRIGGER trg_lis_budgets_updated_at
  BEFORE UPDATE ON lis_budgets
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
```

- **Datas são `DATE`, não `TIMESTAMP` (D-110):** o serial do Excel não carrega fuso, e todo
  agrupamento de KPI é por dia/mês — `TIMESTAMP` introduziria a mesma classe de bug de UTC-3 já
  corrigida em D-021/D-078 para dado que nunca teve hora.
- **`principal_insurance_name` e `total_value` são `GENERATED … STORED` (D-111):** convênio
  principal e valor total do orçamento são regra de negócio pura sobre `insurance_1..3`/
  `value_1..3` (BUSINESS_RULES.md §11) — calculá-los no INSERT/UPDATE do backend arriscaria uma
  segunda implementação divergente no dia em que outro caminho de escrita aparecer (seed,
  script de correção). **Risco registrado no spec (§6):** validar `GENERATED … STORED` no
  PGlite **na primeira hora** da Onda 9; se não for suportado, o fallback é calcular as duas
  colunas como colunas normais no `LisImportRepository`, num único ponto de escrita.
- **`insurance_id` resolvido por nome dobrado (D-114):** o nome de `principal_insurance_name` é
  casado contra `insurances.name` (mesma dobra de caixa/acento de `attendants.folded_name` e do
  catálogo); convênio inexistente é **criado** com `type='outro'`, `source='lis'`. `PARTICULAR`
  e variantes (`PARTICULAR`, `Particular`, `PARTICULAR ID...` — ver BUSINESS_RULES.md §11 para a
  lista) resolvem para `insurance_id NULL` — nunca criam um convênio "Particular" (D-082, que já
  valia para o domínio de propostas e se estende ao domínio do LIS). O nome bruto da planilha
  permanece em `insurance_1..3` mesmo depois de resolvido.
- **`attendant_name` vs `attendant_id`:** o mesmo padrão de `insurance_1..3` — a coluna crua
  nunca é apagada depois da resolução; é o que permite auditar uma resolução errada sem reabrir
  o arquivo original.
- **`patient_name` é dado pessoal sem `patient_id`** (risco registrado no spec §6, fora do fluxo
  LGPD de `patients`/D-063 desta onda): a política de retenção fica em aberto — ver
  `docs/DECISIONS.md` D-115 e a lista de riscos do spec da fusão.
- **`import_id NOT NULL`:** toda linha nasce de uma importação; não existe `lis_budgets` digitado
  à mão pela API (a Onda 9 não expõe `POST /lis-budgets`, só leitura — API_CONTRACTS.md §10).
- **`proposal_id`** nasce sempre `NULL` nesta onda — a coluna existe desde já porque `lis_budgets`
  é o lado "B" da conciliação, mas quem grava é o hook da Onda 13 (D-119); `ON DELETE SET NULL`
  para não travar a exclusão de uma proposta antiga.

- **`net_value` (líquido) ao lado de `total_value` (bruto) — D-278 (CRMLAB-114, migração 057):**
  `total_value` não muda; o líquido é coluna gerada com a mesma seleção de convênio principal
  (espelho em TS: `principalSlot`/`netValue` de `lib/lis-spreadsheet.ts`). As 12 colunas de
  desconto são gravadas pelo upsert da API como vieram (null inclusive); reimportar pela planilha
  (que não tem essas colunas) **não apaga** o que a API gravou, salvo quando o bruto daquele
  convênio mudou (aí o desconto antigo vale nada e o líquido volta ao bruto). Linhas anteriores à
  057 ficam com líquido = bruto até a sync reenviar o orçamento (rodada completa — D-278 item 8).

- **`paid_value`/`paid_on` são derivados desde a D-188 (CRMLAB-53):** o upsert do orçamento não
  os grava mais; `recomputePaidValues` os recalcula a partir de `lis_budget_payments` (§26a) no
  mesmo chunk da gravação (BUSINESS_RULES.md §11.11). Orçamento sem nenhuma linha no extrato
  (carga anterior à migração 032) fica com o valor antigo.

### 26a. `lis_budget_payments` (migração 032 — CRMLAB-53, D-188)
Extrato de pagamentos do LIS: uma linha por pagamento. Dono: `LisImportService` (SERVICES.md
§19). É a fonte de `lis_budgets.paid_value`/`paid_on` (§26).

```sql
CREATE TABLE lis_budget_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  budget_number VARCHAR(50) NOT NULL,    -- = lis_budgets.number
  requisition_number VARCHAR(50) NULL,
  payment_key VARCHAR(80) NOT NULL,      -- ID_PAGAMENTO, ou 'planilha:<paid_at>:<valor>'
  source VARCHAR(10) NOT NULL CHECK (source IN ('api', 'planilha')),
  paid_at TIMESTAMP NULL,                -- sem fuso, relógio de Brasília (D-187)
  paid_value NUMERIC(12, 2) NOT NULL,
  status VARCHAR(10) NOT NULL CHECK (status IN ('ativo', 'estornado')),
  reversed_at TIMESTAMP NULL,            -- DATA_ESTORNO
  payment_method VARCHAR(60) NULL,       -- FORMA_PAGAMENTO
  card_brand VARCHAR(60) NULL,           -- BANDEIRA_CARTAO
  import_id UUID NULL,                   -- última carga que mexeu na linha
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),

  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (import_id) REFERENCES lis_imports(id) ON DELETE SET NULL,
  CONSTRAINT lis_budget_payments_key UNIQUE (tenant_id, budget_number, payment_key)
);

CREATE INDEX idx_lis_budget_payments_import ON lis_budget_payments(import_id);
-- trigger set_updated_at + RLS lis_budget_payments_tenant_isolation, mesmo padrão de §31
```

- **Chave `(tenant_id, budget_number, payment_key)`:** rodar a mesma carga duas vezes não
  duplica. O `ON CONFLICT DO UPDATE` só troca situação, data do estorno, requisição, forma,
  bandeira e `import_id` (e só escreve se algo mudou); valor e data do pagamento não mudam depois
  de gravados — o LIS não altera um pagamento, ele estorna e lança outro.
- **`paid_at` é `TIMESTAMP`** (e não `DATE` como §26): a hora é parte da chave da planilha e o
  segundo distingue pagamentos divididos em formas. Continua sem fuso, pela mesma razão de D-110.
- **A carga nunca apaga linha.** Só o `purge` (API_CONTRACTS.md §10.1) apaga o extrato do tenant,
  junto com `lis_budgets`.
- Migração **única** (tabela + policy), como a 026: sem backfill; o extrato nasce na primeira
  rodada depois do deploy (recarga de 90 dias com a marca zerada).

### 27. `sales` (migração 012 — Onda 9)
Vendas avulsas (exames e check-ups) do laboratório, para o cálculo de comissão — herdado do
FluxoLab, sem tabela equivalente no CRM Lab hoje.

```sql
CREATE TABLE sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  attendant_id UUID NOT NULL,
  sold_on DATE NOT NULL,
  code VARCHAR(50),
  value NUMERIC(12,2) NOT NULL,
  exams TEXT,                            -- texto livre (nomes dos exames vendidos)
  kind VARCHAR(20) NOT NULL,             -- CHECK: exams | checkup
  created_by UUID,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),

  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (attendant_id) REFERENCES attendants(id),
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CHECK (value > 0),
  CHECK (kind IN ('exams', 'checkup'))
);

CREATE INDEX idx_sales_tenant_id ON sales(tenant_id);
CREATE INDEX idx_sales_tenant_sold_on ON sales(tenant_id, sold_on);
CREATE INDEX idx_sales_attendant_id ON sales(attendant_id);

CREATE TRIGGER trg_sales_updated_at
  BEFORE UPDATE ON sales
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
```

Comissão é `value × tenant_settings.commission_exams_pct` ou `commission_checkup_pct`, conforme
`kind` (BUSINESS_RULES.md §11) — **nunca** armazenada na linha da venda (D-002/BUSINESS_RULES
§5, um número não vive em dois lugares). `DELETE /sales/:id` apaga de verdade (mesma disciplina
de `quick_replies`, §22: venda lançada errada é corrigida apagando e relançando, não há
histórico dependente da linha). Escopo de leitura por papel: atendente só as próprias vendas
(`attendants.user_id = ctx.userId`); manager/admin veem todas — API_CONTRACTS.md §11.

Carga das vendas históricas dos dois Supabases do Santé (`npm run import:sales-supabase`,
CRMLAB-45): `id` preservado, `created_at`/`updated_at` da origem preservados (atualização é
`DELETE` + `INSERT`, porque o trigger sobrescreve `updated_at` em `UPDATE`) — D-179/D-180,
passo a passo em `docs/guides/MIGRACAO_SANTE.md` §1.

### 28. `exam_packages` (migração 015 — CRMLAB-10, D-130)
Cadastro de pacotes de exames (combos), aba "Pacotes" dentro de Cadastro de Exames (`/catalog`).
Mesmo padrão de `exam_catalog` (§7): ativo/inativo em vez de `DELETE` (D-004).

```sql
CREATE TABLE exam_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  name VARCHAR(255) NOT NULL,
  discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  UNIQUE (tenant_id, name),
  CHECK (discount_percent >= 0 AND discount_percent <= 100)
);

CREATE INDEX idx_exam_packages_tenant_id ON exam_packages(tenant_id);
CREATE INDEX idx_exam_packages_active ON exam_packages(is_active);

CREATE TRIGGER trg_exam_packages_updated_at
  BEFORE UPDATE ON exam_packages
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
```

`discount_percent` é o desconto aplicado sobre a soma dos preços particulares CORRENTES dos
exames incluídos — nunca um preço próprio gravado (SERVICES.md/`calculatePackagePrivatePrice`,
`@crm-lab/shared`). `name` único por tenant, mesma regra de `exam_catalog.name`.

### 29. `exam_package_items` (migração 015 — CRMLAB-10)
Exames incluídos em cada pacote (M:N com `exam_catalog`).

```sql
CREATE TABLE exam_package_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  package_id UUID NOT NULL,
  exam_id UUID NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (package_id) REFERENCES exam_packages(id) ON DELETE CASCADE,
  FOREIGN KEY (exam_id) REFERENCES exam_catalog(id) ON DELETE CASCADE,
  UNIQUE (tenant_id, package_id, exam_id)
);

CREATE INDEX idx_exam_package_items_tenant_id ON exam_package_items(tenant_id);
CREATE INDEX idx_exam_package_items_package_id ON exam_package_items(package_id);
CREATE INDEX idx_exam_package_items_exam_id ON exam_package_items(exam_id);
```

Sem coluna própria de preço: o preço de cada item é sempre o `price_private` CORRENTE de
`exam_catalog` no momento do cálculo (nunca copiado para esta tabela) — igual à razão de
`proposal_items` não guardar cópia do exame, exceto que aqui nem o preço no momento da criação é
congelado, porque o pacote é um CADASTRO (recalcula toda vez que é exibido), não uma proposta
fechada.

### 30. `exam_package_prices` (migração 015 — CRMLAB-10)
Preço do pacote por convênio — mesmo padrão de `exam_prices` (§19): fallback nunca bloqueia
(D-004); sem linha para o convênio, `effectivePrice` cai no `pricePrivate` calculado do pacote.

```sql
CREATE TABLE exam_package_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  package_id UUID NOT NULL,
  insurance_id UUID NOT NULL,
  price NUMERIC(12,2) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (package_id) REFERENCES exam_packages(id) ON DELETE CASCADE,
  FOREIGN KEY (insurance_id) REFERENCES insurances(id) ON DELETE CASCADE,
  UNIQUE (tenant_id, package_id, insurance_id),
  CHECK (price >= 0)
);

CREATE INDEX idx_exam_package_prices_tenant_id ON exam_package_prices(tenant_id);
CREATE INDEX idx_exam_package_prices_package_id ON exam_package_prices(package_id);
CREATE INDEX idx_exam_package_prices_insurance_id ON exam_package_prices(insurance_id);

CREATE TRIGGER trg_exam_package_prices_updated_at
  BEFORE UPDATE ON exam_package_prices
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
```

RLS das três tabelas em `016_rls_exam_packages.sql`, mesmo padrão de 005/006 e 012/013: arquivo
separado por consistência com o repositório, não por haver backfill (nenhuma linha é escrita por
esta migração).

**Sobre a tela de Novo Orçamento (`/budget/new`):** adicionar um pacote expande em N linhas no
resumo, uma por exame, usando o `pricePrivate` de cada `ExamPackageItem` (não o `effectivePrice`
do pacote, que é só o preço agregado mostrado no seletor) — ver PAGES.md §4. Isso é
propositalmente diferente de "somar o `effectivePrice` de cada exame para aquele convênio":
`GET /exam-packages` não expõe preço por-convênio por item (só do pacote como um todo), então a
expansão usa o preço particular corrente de cada exame incluído; o `effectivePrice` do pacote
(com sua própria tabela de convênio, `exam_package_prices`) serve para o atendente comparar o
valor esperado antes de adicionar. Não é o modo "Pacotes" da tela de Novo Orçamento resolvido em
CRMLAB-13 (bug de abas que não abrem nada) — é o consumo, pelo `CatalogSegments`, deste cadastro.

### Colunas novas em `tenant_settings`, `insurances` e `proposals` (migração 012 — Onda 9)

**`tenant_settings` ganha os percentuais de comissão (D-113):**

```sql
ALTER TABLE tenant_settings
  ADD COLUMN commission_budget_pct NUMERIC(5,2) NOT NULL DEFAULT 2.00,
  ADD COLUMN commission_exams_pct NUMERIC(5,2) NOT NULL DEFAULT 1.50,
  ADD COLUMN commission_checkup_pct NUMERIC(5,2) NOT NULL DEFAULT 1.50;
```

Os defaults são os percentuais validados em produção pelo FluxoLab (2% / 1,5% / 1,5% — antes
por-navegador em `localStorage`, agora por-tenant e por-linha). `commission_budget_pct` existe
desde já mas só ganha consumidor na Onda 13 (comissão sobre orçamento conciliado); as duas
outras já são usadas por `GET /sales/summary` nesta onda.

**`insurances` ganha `type = 'outro'` e `source` (D-114):**

```sql
ALTER TABLE insurances
  DROP CONSTRAINT insurances_type_check,
  ADD CONSTRAINT insurances_type_check
    CHECK (type IN ('cooperativa', 'medicina_grupo', 'seguradora', 'autogestao', 'especial', 'outro')),
  ADD COLUMN source VARCHAR(20) NOT NULL DEFAULT 'manual',
  ADD CONSTRAINT insurances_source_check CHECK (source IN ('manual', 'lis'));
```

`type = 'outro'` é o valor gravado quando o convênio nasce da resolução automática de
`lis_budgets` (D-114); `source = 'lis'` marca a origem, espelhando `exam_catalog.source` (§7,
D-081). Convênio criado manualmente pela tela `/settings/insurances` continua `source = 'manual'`
— o `DEFAULT` cobre as linhas existentes sem backfill.

**`proposals` ganha as colunas de conciliação, criadas agora e usadas só na Onda 13 (D-118):**

```sql
ALTER TABLE proposals
  ADD COLUMN lis_budget_number VARCHAR(50),
  ADD COLUMN lis_requisition_number VARCHAR(50),
  ADD COLUMN lis_paid_value NUMERIC(12,2),
  ADD COLUMN lis_paid_on DATE,
  ADD COLUMN lis_reconciled_at TIMESTAMP;

CREATE UNIQUE INDEX idx_proposals_tenant_lis_budget_number
  ON proposals(tenant_id, lis_budget_number)
  WHERE lis_budget_number IS NOT NULL;
```

**As cinco colunas nascem NULL em toda proposta e nenhuma rota desta onda as escreve** — nem
`POST /proposals`, nem `PATCH /proposals/:id/*` ganham campo novo (API_CONTRACTS.md §3 só muda
na Onda 13, com `PATCH /proposals/:id/lis-reference`). Elas entram na `012` e não numa migração
futura porque, sem divisão de planos (D-108), não há razão para duas migrações e dois passes
pelo `ProposalService` — a coluna nasce junto com o resto do domínio LIS, e o comportamento
(gravar `lis_budget_number` a partir da tela, casar por número no import, avançar para `ganho`)
é construído inteiro na Onda 13 (D-119). O índice único parcial já impede duas propostas
disputarem o mesmo número de orçamento do LIS desde já, mesmo sem nenhum caminho de escrita
ainda ligado.

### 31. `lis_sync_settings` (migração 026 — CRMLAB-52, D-185/D-186)
Configuração da sincronização dos orçamentos pela API do Bitlab, uma linha por tenant. Dono:
`LisSyncService` (SERVICES.md §24). O estado de cada rodada mora aqui. O histórico do dado que
entrou mora em `lis_imports(kind: 'sync')` (§25).

```sql
CREATE TABLE lis_sync_settings (
  tenant_id UUID PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT false,
  api_key TEXT NULL,                     -- x-api-key do Bitlab, CIFRADA (secret-box, D-076/D-185)
  watermark VARCHAR(30) NULL,            -- maior `marcaDagua` já gravada, crua como o Bitlab devolve
  last_run_at TIMESTAMP NULL,            -- início da última rodada (com ou sem sucesso)
  last_success_at TIMESTAMP NULL,
  last_error TEXT NULL,                  -- NULL depois de uma rodada bem-sucedida
  last_full_scan_on DATE NULL,           -- data da rede de segurança diária (D-304); sem uso de 30/09 a 31/10 (D-253)
  updated_by UUID NULL,                  -- último admin que mudou `enabled`/`api_key`
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),

  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT lis_sync_settings_enabled_needs_key CHECK (NOT enabled OR api_key IS NOT NULL)
);

CREATE INDEX idx_lis_sync_settings_updated_by ON lis_sync_settings(updated_by);

CREATE TRIGGER trg_lis_sync_settings_updated_at
  BEFORE UPDATE ON lis_sync_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE lis_sync_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY lis_sync_settings_tenant_isolation ON lis_sync_settings
  FOR ALL
  USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
```

- **Segredo write-only, como `tenant_channels` (D-064):** o repositório de leitura da tela
  projeta colunas explicitamente e devolve `apiKeyMasked` (`'••••••••' + últimos 4`). `SELECT *`
  devolvendo a linha ao controller é bug de segurança. Só `resolveApiKey` lê a chave em claro, e o
  retorno dele vai direto para o `BitlabClient`, sem passar por controller. Sem `''` como
  sentinela: aqui `null` basta ("sem chave"), porque não há um canal legado caindo em env var.
- **`enabled` exige chave** (CHECK): desligar a chave com a sincronização ligada é recusado pelo
  banco, e o service desliga as duas juntas (API_CONTRACTS.md §10.3).
- **`watermark` é texto cru**, não `TIMESTAMP`: ela volta ao Bitlab como `dataInicio` da próxima
  carga, e reinterpretar fuso no caminho de ida e volta é exatamente o risco de D-187.
- **Sem linha = nunca configurado.** `GET` responde os defaults (`enabled: false`, sem chave)
  sem gravar, como `tenant_settings` (D-065).
- Migração **única** (tabela + policy no mesmo arquivo), como 007/008: não há backfill, a
  tabela nasce vazia. O `ALTER` de `lis_imports.kind` (§25) vai no mesmo arquivo.
- `listEnabledTenantIds()` é a única leitura fora do contexto de tenant (D-186) e só projeta
  `tenant_id`.
- **`last_full_scan_on`** (migração 032, D-189): era a releitura diária de 90 dias, que saiu na
  D-253 (CRMLAB-80). **Desde a D-304 (CRMLAB-133)** guarda a data (Brasília) em que rodou a rede de
  segurança diária (ontem + hoje, só o que falta). O nome ficou; não é mais releitura completa. A
  `watermark` **nunca recua** na gravação.

### Colunas novas em `proposals`, `tenant_settings` e `lis_imports` (migração 028 — CRMLAB-57, D-195/D-196)

```sql
ALTER TABLE proposals
  ADD COLUMN origin VARCHAR(20) NOT NULL DEFAULT 'crm',
  ADD CONSTRAINT proposals_origin_check CHECK (origin IN ('crm', 'bitlab'));
ALTER TABLE proposals ALTER COLUMN conversation_id DROP NOT NULL;
ALTER TABLE proposals ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE proposals
  ADD CONSTRAINT proposals_crm_origin_complete
    CHECK (origin <> 'crm' OR (conversation_id IS NOT NULL AND created_by IS NOT NULL));

ALTER TABLE tenant_settings ADD COLUMN bitlab_proposals_since DATE NULL;
ALTER TABLE lis_imports ADD COLUMN proposals_created INT NULL;
```

- **`proposals.origin`**: `crm` (toda proposta anterior, pelo `DEFAULT`) ou `bitlab` (nasceu
  sozinha do orçamento do LIS, D-196). **Só** a origem `bitlab` pode ter `conversation_id` e
  `created_by` nulos; o CHECK mantém o invariante antigo para `crm`. Na origem `bitlab`:
  `lis_budget_number` sempre preenchido (é a identidade dela), sem `proposal_items`,
  `discount_percent = 0`, `approval_status = 'none'`, e **`total_price` = `lis_budgets.net_value`**
  (D-195 item 2 — o LÍQUIDO desde a D-278 item 3; regravado pela conciliação enquanto não terminal). Nome do paciente, data de
  emissão e atendente **não** são copiados: vêm por JOIN com `lis_budgets` no SELECT canônico do
  repositório.
- **`tenant_settings.bitlab_proposals_since`**: dia de Brasília a partir do qual orçamento emitido
  (`lis_budgets.issued_on`) vira proposta. `NULL` = nunca ativado. Gravado uma vez, na primeira
  ingestão com a regra ligada (`COALESCE`, nunca anda). A migração não preenche (D-196 item 2).
  Se a linha de `tenant_settings` não existe, a ingestão faz `INSERT ... ON CONFLICT`.
- **`lis_imports.proposals_created`**: quantas propostas `bitlab` a rodada criou.
- Nenhuma tabela nova: as três já têm policy.

---

### Colunas novas em `proposals` (migração 029 — CRMLAB-58, D-201)

```sql
ALTER TABLE proposals
  ADD COLUMN send_claim_id UUID NULL,
  ADD COLUMN send_claimed_at TIMESTAMPTZ NULL;
```

- **Reserva do envio pelo cartão** (`POST /proposals/:id/send`, D-201): gravadas na transação
  curta que confere o cartão, antes de a mensagem sair; zeradas quando o envio falha ou quando o
  vínculo é gravado. Reserva com mais de 2 minutos (`send_claimed_at < NOW() - INTERVAL '2
  minutes'`) é considerada abandonada. `send_claim_id` é o que o passo final confere (um UUID, e
  não o timestamp, para não depender da precisão com que o driver devolve o horário).
  `TIMESTAMPTZ` porque só é comparado dentro do banco.
- Nunca aparecem na API. Nenhuma tabela nova, nenhuma policy nova.

---

### 32. `funnel_rules` (migração 027 — CRMLAB-56, D-190)
Regras do funil que o laboratório define em **Configurações → Regras**, uma linha por tenant.
Dono: `FunnelRulesService` (SERVICES.md §26). O shape de `rules` é `FunnelRules`
(`shared/types/funnel-rules.types.ts`, API_CONTRACTS.md §6c).

```sql
CREATE TABLE funnel_rules (
  tenant_id UUID PRIMARY KEY,
  rules JSONB NOT NULL,                  -- FunnelRules inteiro, já mesclado com os padrões
  updated_by UUID NULL,                  -- último gestor/admin que salvou
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),

  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_funnel_rules_updated_by ON funnel_rules(updated_by);
-- trigger set_updated_at + ENABLE ROW LEVEL SECURITY + policy funnel_rules_tenant_isolation
-- (mesmo padrão de lis_sync_settings, §31)
```

- **Sem linha = padrões** (`DEFAULT_FUNNEL_RULES`, D-191), sem gravar, como `tenant_settings`
  (D-065).
- **A leitura sempre mescla com os padrões** (`readFunnelRules`): chave que falta ou com tipo
  errado vale o padrão. Campo novo de um card futuro não precisa de migração nem de backfill.
- **Validação no service, não no banco:** o JSON é um contrato do TypeScript; o `PATCH` recusa o
  que não cabe antes de gravar (API_CONTRACTS.md §6c).
- Migração **única** (tabela + policy), como 026: sem backfill, a tabela nasce vazia.
- **Formato antigo de `sendMessage` (D-265):** linha com `rules.sendMessage.template` (texto) é
  lida como `templates: [{ name: "Padrão", text }]`; o JSON só muda no próximo `PATCH` que alterar
  algo. Sem migração de dado.

### 33. `conversation_reengagements` (migração 031 — CRMLAB-62, D-211)
Uma linha por disparo de reingajamento decidido: o que aconteceu com o 1º e o 2º de cada
silêncio. Dono: `ReengagementService` (SERVICES.md §28).

```sql
CREATE TABLE conversation_reengagements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  conversation_id UUID NOT NULL,
  anchor_message_id UUID NOT NULL,   -- última mensagem de pessoa do laboratório: identifica o silêncio
  step VARCHAR(10) NOT NULL,         -- 'first' | 'second'
  outcome VARCHAR(20) NOT NULL,      -- 'sent' | 'discarded' | 'failed'
  reason VARCHAR(20) NULL,           -- só em 'discarded': 'holiday' | 'stale'
  message_id UUID NULL,              -- a mensagem automática (sent/failed)
  decided_at TIMESTAMP NOT NULL DEFAULT NOW(),  -- no 'first' enviado, é o relógio do 2º

  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  FOREIGN KEY (anchor_message_id) REFERENCES messages(id) ON DELETE CASCADE,
  FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE SET NULL,
  CONSTRAINT conversation_reengagements_once UNIQUE (anchor_message_id, step)
);
-- CHECKs de step/outcome/reason; índices em tenant_id, conversation_id, message_id;
-- ENABLE ROW LEVEL SECURITY + policy conversation_reengagements_tenant_isolation
```

- **A UNIQUE `(anchor_message_id, step)` é a trava contra mandar duas vezes.** A linha nasce
  `sent` ANTES do envio (reserva) e vira `failed` se o canal recusar; tique concorrente cai no
  `ON CONFLICT DO NOTHING`.
- **Âncora:** `messages` com `sender_type = 'agent'` e `automation IS NULL` (CRM ou celular). A
  mensagem automática nunca vira âncora, então não há loop.
- Descarte (`holiday`/`stale`) fica gravado para não ser reavaliado nos tiques seguintes.

### 34. `tenant_holidays` (migração 031 — CRMLAB-62, D-213)
Feriados do laboratório (municipais, estaduais, dias sem expediente). Os **nacionais não ficam
aqui**: são calculados em `shared/` (`nationalHolidays`). Dono: `HolidayService` (SERVICES.md §29).

```sql
CREATE TABLE tenant_holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  holiday_date DATE NOT NULL,        -- data local do laboratório
  description VARCHAR(100) NOT NULL,
  created_by UUID NULL,
  created_at TIMESTAMP DEFAULT NOW(),

  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT tenant_holidays_once UNIQUE (tenant_id, holiday_date)
);
-- índice em created_by; ENABLE ROW LEVEL SECURITY + policy tenant_holidays_tenant_isolation
```

---

### 33. `message_reactions` (migração 040 — CRMLAB-66, D-222)
Reação com emoji a uma mensagem. **Uma por lado** (paciente / laboratório), não uma por usuário:
para o paciente o laboratório é um número só.

```sql
CREATE TABLE message_reactions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  message_id   UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  reactor_type VARCHAR(20) NOT NULL CHECK (reactor_type IN ('patient', 'agent')),
  user_id      UUID REFERENCES users(id) ON DELETE SET NULL, -- atendente que reagiu pelo CRM
  emoji        VARCHAR(32) NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, message_id, reactor_type)
);
CREATE INDEX idx_message_reactions_message_id ON message_reactions(message_id);
CREATE INDEX idx_message_reactions_user_id ON message_reactions(user_id);
-- ENABLE ROW LEVEL SECURITY + policy message_reactions_tenant_isolation (mesmo arquivo)
```

- Reação removida (emoji vazio no WhatsApp, `DELETE` na API) **sai da tabela** — reação não é
  conteúdo de mensagem, a regra de D-220 não se aplica.

### 34. `message_edits` (migração 040 — CRMLAB-66, D-220)
Versões anteriores de uma mensagem editada pelo remetente. Uma linha por edição, nunca
sobrescrita.

```sql
CREATE TABLE message_edits (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  message_id       UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  previous_content TEXT NOT NULL,   -- o texto ANTES desta edição
  edited_by        VARCHAR(20) NOT NULL CHECK (edited_by IN ('patient', 'agent')),
  edited_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_message_edits_message_id ON message_edits(message_id);
-- ENABLE ROW LEVEL SECURITY + policy message_edits_tenant_isolation (mesmo arquivo)
```

- Não tem rota de leitura: consultar a versão anterior é coisa de auditoria, pelo banco
  (tela de auditoria fora de escopo do CRMLAB-66).
- Migração **única** (colunas + tabelas + policies), como 026/027: sem backfill, as tabelas
  nascem vazias.

### 35. `doctors` (migração 047 — CRMLAB-86, D-255)
Médicos solicitantes do laboratório — base do épico **Visitação Médica** (CRMLAB-85). Os próximos
cards (agenda de visitas, check-in/out, linha do tempo) vão referenciar `doctors.id`.
**Não** se liga à proposta: `proposals.requesting_doctor` (§6, migração 017) continua texto livre.
**Ampliada no CRMLAB-188 (§51, D-328):** especialidade por lista, dados da clínica, horário
estruturado, parceria, endereço estruturado, secretária, curva ABC e `proposals.doctor_id`.

```sql
CREATE TABLE doctors (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name                VARCHAR(255) NOT NULL,
  crm                 VARCHAR(10),          -- só dígitos (normalizado no service); opcional
  crm_uf              CHAR(2),              -- UF do conselho, maiúscula; obrigatória se há CRM
  specialty           VARCHAR(120),
  clinic              VARCHAR(255),         -- clínica/consultório
  address             VARCHAR(500),
  phone               VARCHAR(30),          -- telefone/WhatsApp, como digitado
  email               VARCHAR(255),
  contact_name        VARCHAR(255),         -- secretária/contato
  visit_preference    VARCHAR(255),         -- melhor dia e horário para visita (texto livre)
  notes               TEXT,
  responsible_user_id UUID REFERENCES users(id) ON DELETE SET NULL, -- responsável pela carteira
  is_active           BOOLEAN NOT NULL DEFAULT TRUE,
  created_by          UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),  -- trigger trg_doctors_updated_at
  CHECK (crm IS NULL OR crm ~ '^[0-9]{1,10}$'),
  CHECK (crm_uf IS NULL OR crm_uf ~ '^[A-Z]{2}$'),
  CHECK (crm IS NULL OR crm_uf IS NOT NULL)
);
CREATE UNIQUE INDEX uq_doctors_tenant_crm ON doctors(tenant_id, crm, crm_uf) WHERE crm IS NOT NULL;
CREATE INDEX idx_doctors_tenant_id ON doctors(tenant_id);
CREATE INDEX idx_doctors_responsible_user_id ON doctors(responsible_user_id);
CREATE INDEX idx_doctors_created_by ON doctors(created_by);
-- ENABLE ROW LEVEL SECURITY + policy doctors_tenant_isolation (mesmo arquivo)
```

- **CRM opcional, único quando preenchido:** o índice parcial deixa vários médicos sem CRM e
  barra o mesmo (CRM, UF) duas vezes no laboratório — **inclusive contra médico inativo** (o
  caminho é reativar). Mesmo CRM em outra UF ou em outro tenant é permitido.
- **`responsible_user_id`** é de um usuário do **mesmo** tenant (o service confere: ativo, papel
  de tenant). Desativar o usuário não limpa a carteira; apagá-lo (raro) vira `NULL`.
- **Sem DELETE:** inativar (`is_active = FALSE`) — a agenda vai referenciar o médico.
- Migração **única** (tabela + policy), como 026/027: sem backfill. O 046 ficou reservado para
  outro card; o runner aplica por nome e não exige numeração contínua.

### 36. `doctor_visits` e `doctor_visit_reschedules` (migração 048 — CRMLAB-87, D-256)
Agenda de visitas a médicos solicitantes (card [B] do épico CRMLAB-85). Reagendar muda
`scheduled_at` da **mesma** visita e grava uma linha em `doctor_visit_reschedules`: não há status
"reagendada".

```sql
CREATE TABLE doctor_visits (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  doctor_id           UUID NOT NULL REFERENCES doctors(id),          -- médico não se apaga (D-255)
  responsible_user_id UUID REFERENCES users(id) ON DELETE SET NULL,  -- quem visita; obrigatório na API
  scheduled_at        TIMESTAMPTZ NOT NULL,                          -- data/hora prevista
  type                VARCHAR(20) NOT NULL,                          -- presencial|online|telefone|evento
  agenda              TEXT,                                          -- objetivo/pauta
  status              VARCHAR(20) NOT NULL DEFAULT 'agendada',       -- agendada|realizada|cancelada|nao_recebeu
  status_reason       VARCHAR(500),                                  -- motivo de cancelada / nao_recebeu
  status_changed_at   TIMESTAMPTZ,
  status_changed_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_by          UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),            -- trigger trg_doctor_visits_updated_at
  CHECK (type IN ('presencial', 'online', 'telefone', 'evento')),
  CHECK (status IN ('agendada', 'realizada', 'cancelada', 'nao_recebeu')),
  CHECK (status NOT IN ('cancelada', 'nao_recebeu') OR length(trim(status_reason)) > 0)
);
CREATE INDEX idx_doctor_visits_tenant_scheduled ON doctor_visits(tenant_id, scheduled_at);
CREATE INDEX idx_doctor_visits_doctor_id ON doctor_visits(doctor_id);
CREATE INDEX idx_doctor_visits_responsible_user_id ON doctor_visits(responsible_user_id);
CREATE INDEX idx_doctor_visits_status_changed_by ON doctor_visits(status_changed_by);
CREATE INDEX idx_doctor_visits_created_by ON doctor_visits(created_by);

CREATE TABLE doctor_visit_reschedules (               -- histórico de datas, append-only
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  visit_id              UUID NOT NULL REFERENCES doctor_visits(id) ON DELETE CASCADE,
  previous_scheduled_at TIMESTAMPTZ NOT NULL,
  new_scheduled_at      TIMESTAMPTZ NOT NULL,
  reason                VARCHAR(500),                -- opcional
  changed_by            UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_doctor_visit_reschedules_tenant_id ON doctor_visit_reschedules(tenant_id);
CREATE INDEX idx_doctor_visit_reschedules_visit_id ON doctor_visit_reschedules(visit_id, changed_at);
CREATE INDEX idx_doctor_visit_reschedules_changed_by ON doctor_visit_reschedules(changed_by);
-- ENABLE ROW LEVEL SECURITY + policy <tabela>_tenant_isolation nas duas (mesmo arquivo)
```

- **Só a visita `agendada` muda:** as escritas do service levam `AND status = 'agendada'` no
  `WHERE`. `realizada` vem do check-out (CRMLAB-88, §37); a 048 já aceita o valor.
- **Motivo obrigatório** ao encerrar como `cancelada` ou `nao_recebeu`, também no banco (`CHECK`).
- **`responsible_user_id`** é de usuário ativo do **mesmo** tenant (o service confere). A coluna
  aceita `NULL` só para o `ON DELETE SET NULL` (usuário apagado, raro).
- **`doctor_id` sem `ON DELETE`** (NO ACTION): médico não se apaga (D-255 item 4). O `CASCADE` do
  tenant continua funcionando, porque NO ACTION só confere no fim do comando.
- Migração **única** (tabelas + policies), como 047: sem backfill.

### 37. Registro da visita: colunas em `doctor_visits` e `doctor_visit_attachments` (migração 050 — CRMLAB-88, D-258)
Check-in/out, relato e próximo passo moram na própria visita; os anexos numa tabela nova.

```sql
ALTER TABLE doctor_visits
  ADD COLUMN check_in_at       TIMESTAMPTZ,                               -- "Cheguei" (hora do servidor)
  ADD COLUMN check_in_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN check_out_at      TIMESTAMPTZ,                               -- "Saí" → status realizada
  ADD COLUMN check_out_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN report_presented  TEXT,                                      -- o que foi apresentado
  ADD COLUMN report_feedback   TEXT,                                      -- feedback do médico
  ADD COLUMN report_objections TEXT,                                      -- objeções
  ADD COLUMN next_visit_date   DATE,                                      -- próximo passo (data de retorno)
  ADD CONSTRAINT doctor_visits_check_out_after_in
    CHECK (check_out_at IS NULL OR (check_in_at IS NOT NULL AND check_out_at >= check_in_at)),
  ADD CONSTRAINT doctor_visits_realizada_has_check_out
    CHECK (status <> 'realizada' OR check_out_at IS NOT NULL);
CREATE INDEX idx_doctor_visits_check_in_by ON doctor_visits(check_in_by);
CREATE INDEX idx_doctor_visits_check_out_by ON doctor_visits(check_out_by);

CREATE TABLE doctor_visit_attachments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),   -- também o nome do arquivo em MEDIA_DIR
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  visit_id    UUID NOT NULL REFERENCES doctor_visits(id) ON DELETE CASCADE,
  mime_type   VARCHAR(100) NOT NULL,                        -- já passado pela allow-list + sniff
  file_name   VARCHAR(255) NOT NULL,                        -- nome original; nunca vira caminho
  byte_size   INTEGER NOT NULL CHECK (byte_size > 0),
  uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_doctor_visit_attachments_tenant_id ON doctor_visit_attachments(tenant_id);
CREATE INDEX idx_doctor_visit_attachments_visit_id ON doctor_visit_attachments(visit_id, created_at);
CREATE INDEX idx_doctor_visit_attachments_uploaded_by ON doctor_visit_attachments(uploaded_by);
-- ENABLE ROW LEVEL SECURITY + policy doctor_visit_attachments_tenant_isolation (mesmo arquivo)
```

- **`realizada` só com check-out**, também no banco. O check-out grava `status = 'realizada'`,
  `status_changed_at`/`_by` e `check_out_*` no mesmo `UPDATE`, guardado por
  `status = 'agendada' AND check_in_at IS NOT NULL`.
- **Reagendar** passa a ter também `AND check_in_at IS NULL` no `WHERE`.
- **O arquivo** do anexo fica no mesmo volume da mídia de mensagens (`MEDIA_DIR`,
  `lib/media-storage.ts`), com o **id da linha** como nome. Excluir apaga a linha e o arquivo. Os
  ids são `gen_random_uuid()`, então não colidem com os de `message_media`.
- Migração **única** (colunas + tabela + policy), sem backfill: as visitas que já existem ficam
  com tudo `NULL` e nenhuma é `realizada` (a 048 não tinha rota que gravasse esse status).

### 36a. `visit_purposes` e `doctor_visits.purpose_id` (migração 073 — CRMLAB-190, D-330)
Finalidade da visita (para quê), cadastrada por laboratório, com cor de uma paleta fixa. Fica
ao lado do `type` (modo: como), que continua.

```sql
CREATE TABLE visit_purposes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        VARCHAR(60) NOT NULL CHECK (length(trim(name)) > 0),
  color       VARCHAR(20) NOT NULL,              -- CHAVE da paleta, nunca hex
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(), -- trigger trg_visit_purposes_updated_at
  CHECK (color IN ('azul','verde','agua','violeta','ambar','rosa','terracota','cinza'))
);
CREATE UNIQUE INDEX uq_visit_purposes_tenant_name ON visit_purposes(tenant_id, lower(name));
CREATE INDEX idx_visit_purposes_tenant_order ON visit_purposes(tenant_id, sort_order);
CREATE INDEX idx_visit_purposes_created_by ON visit_purposes(created_by);
-- ENABLE ROW LEVEL SECURITY + policy visit_purposes_tenant_isolation (mesmo arquivo)

-- Semente: as 5 finalidades padrão de um laboratório (idempotente).
CREATE FUNCTION seed_visit_purposes(p_tenant_id UUID) RETURNS void ...;
CREATE FUNCTION trg_seed_visit_purposes() RETURNS trigger ...;   -- chama a de cima com NEW.id
CREATE TRIGGER trg_tenants_seed_visit_purposes AFTER INSERT ON tenants
  FOR EACH ROW EXECUTE FUNCTION trg_seed_visit_purposes();

ALTER TABLE doctor_visits ADD COLUMN purpose_id UUID REFERENCES visit_purposes(id);
-- backfill: toda visita existente recebe a "Visita" do próprio tenant
ALTER TABLE doctor_visits ALTER COLUMN purpose_id SET NOT NULL;
CREATE INDEX idx_doctor_visits_purpose_id ON doctor_visits(purpose_id);
```

| Ordem | Nome | Cor |
|---|---|---|
| 1 | Visita | `azul` |
| 2 | Solicitação de patrocínio | `verde` |
| 3 | Solicitação de material | `agua` |
| 4 | Acesso a exames | `violeta` |
| 5 | Compromisso interno | `cinza` |

- **Semente em todo tenant:** a migração chama `seed_visit_purposes` para cada tenant existente;
  os novos recebem pelo trigger em `tenants` (onboarding do console, seeds, factories de teste).
  `ON CONFLICT (tenant_id, lower(name)) DO NOTHING`: rodar de novo não duplica.
- **Nome único no laboratório** sem diferenciar maiúscula (`lower(name)`); outro tenant pode repetir.
- **Sem DELETE:** inativar (`is_active = FALSE`). A visita referencia a finalidade
  (`purpose_id` sem `ON DELETE`, NO ACTION), como o médico (§36).
- **`purpose_id` é do mesmo tenant da visita**: o service confere (ativa ao criar/trocar).
- **Backfill:** `purpose_id` = a "Visita" do próprio tenant, depois `SET NOT NULL`. Idempotente
  (`WHERE purpose_id IS NULL`, `ADD COLUMN IF NOT EXISTS`).

### 38. `doctor_interactions` (migrações 052 — CRMLAB-89, D-261 — e 080 — CRMLAB-219, D-347)
Registros de interação lançados à mão na ficha do médico (ligação, e-mail, WhatsApp, visita). A linha do
tempo do médico junta esta tabela com `doctor_visits` **na leitura** (`UNION ALL`); nada é copiado.

```sql
CREATE TABLE doctor_interactions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  doctor_id   UUID NOT NULL REFERENCES doctors(id),             -- médico não se apaga (inativa)
  type        VARCHAR(20) NOT NULL CHECK (type IN ('ligacao', 'email', 'whatsapp', 'visita')),
  occurred_at TIMESTAMPTZ NOT NULL,                              -- quando aconteceu (informado)
  description TEXT NOT NULL CHECK (length(trim(description)) > 0),
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,      -- NULL = nunca editado
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()                 -- trigger set_updated_at
);
CREATE INDEX idx_doctor_interactions_doctor_occurred ON doctor_interactions(doctor_id, occurred_at DESC);
CREATE INDEX idx_doctor_interactions_tenant_id ON doctor_interactions(tenant_id);
CREATE INDEX idx_doctor_interactions_created_by ON doctor_interactions(created_by);
CREATE INDEX idx_doctor_interactions_updated_by ON doctor_interactions(updated_by);
-- ENABLE ROW LEVEL SECURITY + policy doctor_interactions_tenant_isolation (mesmo arquivo)
```

- **Excluir apaga a linha.** O rastro (tipo, data, descrição) fica no audit
  `delete_doctor_interaction`.
- **Ordem da linha do tempo:** `(sort_at DESC, id DESC)`, com `sort_at` truncado em
  milissegundos. É a precisão do ISO que volta no cursor; sem o corte, o microssegundo do
  Postgres repetiria o item na página seguinte. Na visita, `sort_at = COALESCE(check_in_at,
  scheduled_at)`.
- Migração **única** (tabela + policy), sem backfill. A 080 só troca o `CHECK` de `type`
  (`doctor_interactions_type_check`) para aceitar `visita`; nenhuma linha muda.
- **`visita` é anotação** (D-347): não cria linha em `doctor_visits` nem conta no relatório.

### 38a. `doctor_timeline_comments` (migração 074 — CRMLAB-192, D-332)
Comentários nos itens da linha do tempo do médico — uma visita (`doctor_visits`) **ou** um registro
manual (`doctor_interactions`). Referência polimórfica **segura**: duas colunas com FK de verdade e
`CHECK` de exatamente uma preenchida (nada de `item_type` + `item_id` sem FK).

```sql
CREATE TABLE doctor_timeline_comments (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  visit_id       UUID REFERENCES doctor_visits(id) ON DELETE CASCADE,
  interaction_id UUID REFERENCES doctor_interactions(id) ON DELETE CASCADE,
  author_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  body           TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),   -- trigger set_updated_at
  edited_at      TIMESTAMPTZ,                          -- NULL = nunca editado
  CONSTRAINT doctor_timeline_comments_one_target
    CHECK ((visit_id IS NULL) <> (interaction_id IS NULL)),
  CONSTRAINT doctor_timeline_comments_body_check
    CHECK (length(trim(body)) > 0 AND length(body) <= 2000)
);
CREATE INDEX idx_doctor_timeline_comments_visit ON doctor_timeline_comments(visit_id, created_at)
  WHERE visit_id IS NOT NULL;
CREATE INDEX idx_doctor_timeline_comments_interaction ON doctor_timeline_comments(interaction_id, created_at)
  WHERE interaction_id IS NOT NULL;
CREATE INDEX idx_doctor_timeline_comments_tenant_id ON doctor_timeline_comments(tenant_id);
CREATE INDEX idx_doctor_timeline_comments_author_id ON doctor_timeline_comments(author_id);
-- ENABLE ROW LEVEL SECURITY + policy doctor_timeline_comments_tenant_isolation (mesmo arquivo)
```

- **Excluir apaga a linha**; o texto apagado fica no audit `delete_doctor_timeline_comment`.
  Excluir um registro manual leva os comentários dele (`CASCADE`); visita não se apaga.
- O item tem de ser do **mesmo médico** da rota e do mesmo tenant — conferido no service, sob RLS
  (a visita/registro de outro tenant nem aparece para a consulta).
- Migração **única** (tabela + policy), sem backfill. Testada em
  `tests/db/migration-074-doctor-timeline-comments.spec.ts`.

### 39. `conversation_participants` e `messages.attributed_to` (migração 053 — CRMLAB-93, D-263)
Participantes da conversa: colegas chamadas para dentro do atendimento sem virar donas.

```sql
CREATE TABLE conversation_participants (
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  added_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  added_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX idx_conversation_participants_user ON conversation_participants (tenant_id, user_id);
CREATE INDEX idx_conversation_participants_added_by ON conversation_participants (added_by);
-- RLS: conversation_participants_tenant_isolation (mesma forma da 007)

ALTER TABLE messages ADD COLUMN attributed_to UUID REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX idx_messages_attributed_to ON messages (attributed_to) WHERE attributed_to IS NOT NULL;
```

- A dona **nunca** está em `conversation_participants`: virar dona (transferência) apaga a linha
  dela na mesma operação.
- `attributed_to` = dona da conversa no instante em que uma **participante** respondeu (D-263
  item 6). `NULL` em todo o resto; o relatório de tempo de resposta lê
  `COALESCE(attributed_to, sender_id)`.
- Migração **única** (tabela + policy), sem backfill.

---

### 40. `conversation_auto_replies` (migração 054 — CRMLAB-94, D-264)
Uma linha por resposta automática decidida ao paciente: fora do horário (`offhours`) e
boas-vindas (`greeting`). Dono: `AutoReplyService` (SERVICES.md §33).

```sql
ALTER TABLE messages DROP CONSTRAINT messages_automation_check;
ALTER TABLE messages ADD CONSTRAINT messages_automation_check
  CHECK (automation IS NULL OR automation IN ('reengagement', 'offhours', 'greeting'));

CREATE TABLE conversation_auto_replies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  conversation_id UUID NOT NULL,
  kind VARCHAR(20) NOT NULL,          -- 'offhours' | 'greeting'
  reopens_at TIMESTAMP NULL,          -- só 'offhours': reabertura do laboratório (UTC) = o período fechado
  trigger_message_id UUID NULL,       -- a mensagem do paciente que disparou
  outcome VARCHAR(20) NOT NULL,       -- 'sent' | 'failed'
  message_id UUID NULL,               -- a mensagem automática
  decided_at TIMESTAMP NOT NULL DEFAULT NOW(),

  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  FOREIGN KEY (trigger_message_id) REFERENCES messages(id) ON DELETE SET NULL,
  FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE SET NULL,
  CONSTRAINT conversation_auto_replies_kind_check CHECK (kind IN ('offhours', 'greeting')),
  CONSTRAINT conversation_auto_replies_outcome_check CHECK (outcome IN ('sent', 'failed')),
  CONSTRAINT conversation_auto_replies_period_check CHECK ((kind = 'offhours') = (reopens_at IS NOT NULL))
);
CREATE UNIQUE INDEX conversation_auto_replies_offhours_once
  ON conversation_auto_replies (conversation_id, reopens_at) WHERE kind = 'offhours';
CREATE UNIQUE INDEX conversation_auto_replies_greeting_once
  ON conversation_auto_replies (conversation_id) WHERE kind = 'greeting';
-- índices em tenant_id, trigger_message_id, message_id;
-- ENABLE ROW LEVEL SECURITY + policy conversation_auto_replies_tenant_isolation
```

- **Os índices únicos parciais são a trava contra mandar duas vezes**: um `offhours` por
  conversa por período fechado (identificado pela reabertura) e um `greeting` por conversa. A
  linha nasce `sent` ANTES do envio (reserva) e vira `failed` se o canal recusar; webhook
  concorrente cai no `ON CONFLICT DO NOTHING`.
- Migração **única** (CHECK + tabela + policy), sem backfill.

### 41. `internal_message_attachments` (migração 055 — CRMLAB-101, D-271)
Arquivo anexado a uma mensagem do chat interno. Dono: `InternalChatService` (SERVICES.md §7).

```sql
CREATE TABLE internal_message_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),   -- também o nome do arquivo em disco
  tenant_id UUID NOT NULL,
  message_id UUID NOT NULL,
  mime_type VARCHAR(127) NOT NULL,                 -- já passado pela allow-list + sniff
  file_name VARCHAR(255) NOT NULL,                 -- nome original, só metadado
  byte_size INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (message_id) REFERENCES internal_messages(id) ON DELETE CASCADE,
  CONSTRAINT internal_message_attachments_one_per_message UNIQUE (message_id),
  CHECK (byte_size > 0)
);
CREATE INDEX idx_internal_message_attachments_tenant_id ON internal_message_attachments(tenant_id);
-- ENABLE ROW LEVEL SECURITY + policy internal_message_attachments_tenant_isolation (mesmo arquivo)
```

- **Um anexo por mensagem** (`UNIQUE (message_id)`), como no atendimento. A mensagem e esta
  linha nascem na mesma transação, por isso `message_id` é `NOT NULL` (diferente de
  `message_media`, §22, em que o arquivo nasce antes da mensagem).
- O arquivo em disco (`MEDIA_DIR`, `lib/media-storage.ts`) tem o nome do `id` — nunca o
  `file_name` enviado.
- Migração **única** (tabela + policy), sem backfill.

---

### 42. `proposal_reminders` (migração 056 — CRMLAB-102, D-272)
Lembrete de contato da proposta parada. Uma linha por ciclo: nasce aberta e só fecha com um
desfecho. Dono: `ProposalReminderService` (SERVICES.md §34).

```sql
CREATE TABLE proposal_reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  proposal_id UUID NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  origin VARCHAR(10) NOT NULL,          -- 'auto' | 'manual'
  due_date DATE NOT NULL,               -- dia de Brasília
  note VARCHAR(500) NULL,
  created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,  -- NULL no automático
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  alerted_at TIMESTAMP NULL,            -- aviso WS já saiu (uma vez por lembrete)
  resolved_at TIMESTAMP NULL,
  resolved_by UUID NULL REFERENCES users(id) ON DELETE SET NULL, -- NULL no auto_closed
  outcome VARCHAR(20) NULL,             -- 'won' | 'lost' | 'rescheduled' | 'auto_closed'
  outcome_note VARCHAR(500) NULL,
  CHECK (origin IN ('auto', 'manual')),
  CHECK (outcome IS NULL OR outcome IN ('won', 'lost', 'rescheduled', 'auto_closed')),
  CHECK ((resolved_at IS NULL) = (outcome IS NULL))
);
CREATE UNIQUE INDEX proposal_reminders_one_open ON proposal_reminders (proposal_id) WHERE resolved_at IS NULL;
CREATE UNIQUE INDEX proposal_reminders_auto_once ON proposal_reminders (proposal_id) WHERE origin = 'auto';
CREATE INDEX idx_proposal_reminders_open_due ON proposal_reminders (tenant_id, due_date) WHERE resolved_at IS NULL;
-- índices de FK (D-146) em created_by e resolved_by;
-- ENABLE ROW LEVEL SECURITY + policy proposal_reminders_tenant_isolation
```

- **Os dois índices únicos parciais são as travas**: no máximo um lembrete aberto por proposta, e
  um automático por proposta na vida inteira (o motor insere com `ON CONFLICT DO NOTHING`).
- Reagendar pelo desfecho fecha a linha (`rescheduled`) e cria outra; reagendar pelo "Agendar
  lembrete" com um aberto só troca `due_date`/`note` e zera `alerted_at`.
- Migração **única** (tabela + policy), sem backfill.

### 43. `internal_message_edits` e `internal_messages.edited_at/deleted_at` (migração 058 — CRMLAB-117, D-282)
A autora edita ou apaga para todos a própria mensagem do chat interno. Dono:
`InternalChatService` (SERVICES.md §7). Mesmo modelo de `message_edits` (§33, D-220).

```sql
ALTER TABLE internal_messages
  ADD COLUMN edited_at TIMESTAMPTZ,      -- última edição da autora
  ADD COLUMN deleted_at TIMESTAMPTZ;     -- "apagar para todos": esconde, nunca apaga

CREATE TABLE internal_message_edits (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  message_id       UUID NOT NULL REFERENCES internal_messages(id) ON DELETE CASCADE,
  previous_content TEXT NOT NULL,        -- o texto ANTES desta edição
  edited_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  edited_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- índices em tenant_id, message_id e edited_by (D-146);
-- ENABLE ROW LEVEL SECURITY + policy internal_message_edits_tenant_isolation
```

- **Apagada não é apagada** (D-282, como D-220): a linha, o `content` e o arquivo do anexo
  ficam; a API devolve `content: ''`, sem anexo nem proposta. Nada faz `DELETE`.
- Uma linha em `internal_message_edits` por edição; `edited_by` é sempre a autora.
- Mensagem apagada não entra no `unread_count` do canal (§17).
- Migração **única** (colunas + tabela + policy), sem backfill.

---

### 44. `users.presence_status` (migração 059 — CRMLAB-120, D-286)
Último status que a pessoa **escolheu**: `online`, `busy` (Ocupado) ou `away` (Ausente). Dono:
`UserService` (SERVICES.md). Default `online`, sem backfill.

```sql
ALTER TABLE users
  ADD COLUMN presence_status VARCHAR(10) NOT NULL DEFAULT 'online'
    CHECK (presence_status IN ('online', 'busy', 'away'));
```

- `offline` **não** é gravado: sai de não haver aba aberta (memória do `WebSocketHub`).
- Inatividade (30 min parada) também fica só em memória. O banco guarda só a escolha.
- Sem histórico: só o valor atual.

---

### 45. Correção de `conversations.patient_name` (migração 060 — CRMLAB-124, D-292)
Só dados, sem DDL. Copia `patients.name` para `conversations.patient_name` onde a conversa está
ligada a paciente do mesmo tenant, o cadastro tem nome (não vazio), não está anonimizado e os
dois diferem. Idempotente. A consulta de conferência (antes/depois) está no cabeçalho do arquivo.

---

### 46. Primeiro contato e motivo da queda do WhatsApp (migração 062 — CRMLAB-134, D-305/D-307)
```sql
CREATE INDEX idx_messages_patient_conversation ON messages (conversation_id)
  WHERE sender_type = 'patient';

ALTER TABLE tenant_channels
  ADD COLUMN disconnected_at TIMESTAMP NULL,         -- quando caiu (UTC, como connected_at)
  ADD COLUMN disconnect_reason TEXT NULL,            -- manual | logged_out | other (CHECK)
  ADD COLUMN disconnect_status_code INTEGER NULL;    -- statusReason do gateway (401 = logout)
```
- O índice serve o `EXISTS` de `Conversation.patientHasWritten` e a conta de primeiros contatos
  (D-306). O predicado é literal: consulta com outro filtro não usa o índice.
- As três colunas só têm sentido no canal `whatsapp` por QR. `markWhatsAppConnected` zera as três;
  "Desconectar" grava `manual`; o `close` do gateway grava `logged_out` (401) ou `other`, sem
  sobrescrever `manual` nem rebaixar `logged_out` enquanto `connected_at` segue `NULL` (D-307).

### 47. WhatsApp Cloud API: credenciais, template, categoria de cobrança, preços e início da janela (migrações 063–066 — CRMLAB-135, D-308..D-312)
**Uma migração por card** (decisão de 05/11/2026), para cada card subir sozinho:
**063** = CRMLAB-138 (credenciais, implementada); **064** = CRMLAB-136 (colunas de template, implementada; inclui `template_variables`);
**065** = CRMLAB-141 (`pricing_category` + `whatsapp_price_table`, implementada; `REVOKE` de escrita
do `crm_app` na tabela de preços; os testes não a zeram no reset, é dado de referência). **066** = CRMLAB-137
(`tenant_channels.cloud_api_since` + trigger e `messages.received_via`; emenda ao D-310, 05/11/2026
— o número fica depois das reservadas; o migrador aplica por nome o que falta). Só `ADD COLUMN`
nulo + uma tabela nova com seed + o trigger da 066; os backfills são o da 063 (token da Meta muda de
coluna) e o da 066 (`cloud_api_since` = agora nas linhas WhatsApp já em `cloud_api`).

```sql
-- 063 (CRMLAB-138)
ALTER TABLE tenant_channels
  ADD COLUMN waba_id VARCHAR(64) NULL,          -- WhatsApp Business Account id (público, em claro)
  ADD COLUMN cloud_api_token TEXT NULL;         -- token da Meta, cifrado (D-076), write-only
UPDATE tenant_channels SET cloud_api_token = api_token, api_token = NULL
 WHERE channel = 'whatsapp' AND connection_mode = 'cloud_api' AND api_token IS NOT NULL
   AND cloud_api_token IS NULL;

-- 066 (CRMLAB-137): quando o canal entrou em `cloud_api` pela última vez (início da janela)
ALTER TABLE tenant_channels ADD COLUMN cloud_api_since TIMESTAMP NULL;
ALTER TABLE messages ADD COLUMN received_via VARCHAR(20) NULL  -- cloud_api | evolution (CHECK)
UPDATE tenant_channels SET cloud_api_since = (now() AT TIME ZONE 'UTC')
 WHERE channel = 'whatsapp' AND connection_mode = 'cloud_api' AND cloud_api_since IS NULL;
-- trigger BEFORE INSERT OR UPDATE OF connection_mode: whatsapp entrou em 'cloud_api'
--   => cloud_api_since = now() em UTC (reenviar o mesmo modo não recarimba)

-- 064 (CRMLAB-136) e 065 (CRMLAB-141, só pricing_category e a tabela de preços)
ALTER TABLE messages
  ADD COLUMN template_name VARCHAR(512) NULL,
  ADD COLUMN template_language VARCHAR(20) NULL,
  ADD COLUMN template_category VARCHAR(20) NULL,    -- marketing | utility (CHECK)
  ADD COLUMN template_variables JSONB NULL,         -- 064: variáveis em ordem, para o 'tentar de novo'
  ADD COLUMN pricing_category VARCHAR(20) NULL;     -- service | utility | marketing | authentication (CHECK)
-- CHECKs: valor nulo ou dentro da lista. `qr` nunca preenche nenhuma das quatro.

CREATE TABLE whatsapp_price_table (               -- GLOBAL da instalação: sem tenant_id, sem RLS
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category VARCHAR(20) NOT NULL,                  -- service | utility | marketing | authentication
  price_brl NUMERIC(10,4) NOT NULL CHECK (price_brl >= 0),
  effective_from DATE NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE (category, effective_from),
  CHECK (category IN ('service','utility','marketing','authentication'))
);
INSERT INTO whatsapp_price_table (category, price_brl, effective_from) VALUES
  ('marketing', 0.3217, '2026-10-01'), ('utility', 0.0350, '2026-10-01'),
  ('authentication', 0.0350, '2026-10-01'), ('service', 0.0350, '2026-10-01');
```
- **`whatsapp_price_table` é a exceção consciente à regra "toda tabela tem `tenant_id`"**: o preço é
  da Meta, igual para todos os laboratórios (como `tenants`/catálogo de planos). `crm_app` só tem
  `SELECT`; reajuste = `INSERT` de linha nova com `effective_from` futuro, feito por quem opera a
  plataforma (script/migração), nunca pela tela de laboratório. Vale a linha de maior
  `effective_from <=` data da mensagem, por `category`.
- Os valores acima são os **oficiais em BRL vigentes desde 01/10/2026** e vivem só no seed — nenhum
  código lê o número fixo. A franquia de **1.000 mensagens `service`/mês/número** é parâmetro de
  configuração do serviço (`WHATSAPP_FREE_SERVICE_MONTHLY`, default 1000), não coluna.
- `waba_id` e `phone_number_id` ficam em claro (identificadores públicos); `api_token` e
  `cloud_api_token` são cifrados (D-076).
- **Duas colunas de token no `whatsapp` (D-308 item 3, emenda de 05/11/2026):** `api_token` é a
  apikey da instância Evolution (só o connect do QR grava); `cloud_api_token` é o token da Meta (o
  `apiToken` do PATCH grava aqui quando `channel = 'whatsapp'`). Com uma coluna só, parear o QR
  apagava o token da Meta e a troca `qr → cloud_api` ficava impossível. Nos outros canais nada muda:
  o token continua em `api_token`. Mesmos três estados: `NULL` nunca configurou, `''` revogou.
- Janela de 24 h usa o índice parcial `idx_messages_patient_conversation` (migração 062), sem índice novo.
- Custo é **calculado na leitura** (`GET /settings/channels/whatsapp/usage`); não há coluna de custo.

### 48. Chat interno sem aprovação (migração 067 — CRMLAB-146, D-318)

- `internal_channels`: `aprovacoes` vira chave `avisos`, nome `Avisos gerais`; `#geral` vira `Geral`.
- **Nova tabela `internal_messages_approval_archive`** — mesmas colunas de `internal_messages`
  (`LIKE ... INCLUDING DEFAULTS`) + `archived_at TIMESTAMP NOT NULL DEFAULT NOW()`; PK `id`,
  FK `tenant_id → tenants ON DELETE CASCADE`, RLS por `tenant_id` como `internal_messages`.
  Recebe os posts de sistema com proposta anexada que estavam em `aprovacoes` (pedido,
  APROVADO, REJEITADO) — saem da tela e da contagem de não lidas, mas ficam no banco. Nenhum
  código lê esta tabela; o histórico da decisão continua no audit log da proposta.
- Idempotente: rodar de novo não move nem renomeia nada.

### 49. `users.must_change_password` (migração 068 — CRMLAB-186, D-326)
Senha atual é **provisória** e precisa ser trocada antes de usar o sistema.

```sql
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
```

- **Liga:** `POST /users/:id/reset-password` (admin do laboratório) e
  `POST /platform/tenants/:id/users/:userId/reset-password` (console).
- **Desliga:** `PATCH /users/me/password` (troca própria) e `POST /auth/reset-password` (link
  por e-mail) — qualquer senha escolhida pela própria pessoa.
- Default `FALSE`, sem backfill: ninguém existente é obrigado a trocar.

### 50. `capture_devices` e `scans` — Digitalizar pelo celular (migração 069 — CRMLAB-184, D-327)
Dono: `ScanService` (SERVICES.md §36). Migração **única** (tabelas + policies), sem backfill.

```sql
CREATE TABLE capture_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(60) NOT NULL,                       -- "Celular recepção"
  token_hash CHAR(64),                             -- sha256 hex da credencial; NULL = não pareado/revogado
  pairing_code_hash CHAR(64),                      -- sha256 hex do código; NULL = sem código válido
  pairing_code_expires_at TIMESTAMPTZ,
  paired_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,                          -- revogado não volta: cadastra outro
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_capture_devices_token_hash ON capture_devices(token_hash) WHERE token_hash IS NOT NULL;
CREATE UNIQUE INDEX uq_capture_devices_pairing_code_hash ON capture_devices(pairing_code_hash) WHERE pairing_code_hash IS NOT NULL;
CREATE INDEX idx_capture_devices_tenant_id ON capture_devices(tenant_id);
CREATE INDEX idx_capture_devices_created_by ON capture_devices(created_by);  -- índice de FK (D-146)

CREATE TABLE scans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),   -- também o nome do arquivo em disco
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES capture_devices(id) ON DELETE CASCADE,
  mime_type VARCHAR(127) NOT NULL,                 -- já passado pela allow-list + sniff + JPEG (D-290)
  byte_size INTEGER NOT NULL CHECK (byte_size > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL                  -- created_at + 2 dias (D-327 item 6)
);
CREATE INDEX idx_scans_tenant_created ON scans(tenant_id, created_at DESC);
CREATE INDEX idx_scans_device_id ON scans(device_id);
CREATE INDEX idx_scans_expires_at ON scans(expires_at);
-- ENABLE ROW LEVEL SECURITY + policy padrão nas duas (mesmo arquivo)
```

- **Credencial e código só em hash** (sha256 — são 32 bytes aleatórios e 8 caracteres de uso único e
  15 min, não senha: bcrypt aqui só custaria CPU em toda foto). O valor em claro aparece **uma vez**:
  o código na resposta ao admin, a credencial no `Set-Cookie` do pareamento.
- **Revogar não apaga a linha:** zera `token_hash` e `pairing_code_hash` e grava `revoked_at`. O audit log
  e as fotos ainda pendentes continuam apontando para o dispositivo (e mostram o nome dele).
- **Parear de novo** (celular trocado, iOS limpou os dados): novo código; o pareamento troca o
  `token_hash`, e a credencial antiga deixa de valer.
- **`scans` não tem `file_name`:** o nome mostrado é montado pela data (`digitalizacao-AAAAMMDD-HHMMSS.jpg`,
  horário de Brasília). O arquivo fica em `MEDIA_DIR/scans/<id>` (`lib/media-storage.ts`), nunca servido
  como estático.
- **Sem `conversation_id`/`patient_id`:** a foto só ganha dono quando vira anexo; nesse momento o arquivo
  é copiado para `message_media` e a linha de `scans` + o arquivo são apagados. Anonimização de paciente
  (D-063/D-075) não precisa olhar esta tabela.

### 51. Cadastro de médico ampliado: `doctor_specialties`, colunas novas em `doctors` e `proposals.doctor_id` (migrações 070–071 — CRMLAB-188, D-328)
Dono: `DoctorService`/`DoctorSpecialtyService`/`DoctorAbcService` (SERVICES.md §30). A **070** é só DDL
(tabela + policy no mesmo arquivo, colunas aditivas); a **071** é só dado, idempotente.

```sql
CREATE TABLE doctor_specialties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  normalized_name VARCHAR(120) NOT NULL,   -- sem acento/caixa/espaço repetido (normalizeLookupName)
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),   -- trigger trg_doctor_specialties_updated_at
  CHECK (btrim(name) <> '')
);
CREATE UNIQUE INDEX uq_doctor_specialties_tenant_name ON doctor_specialties(tenant_id, normalized_name);
-- ENABLE ROW LEVEL SECURITY + policy doctor_specialties_tenant_isolation (mesmo arquivo)

ALTER TABLE doctors
  ADD COLUMN specialty_id UUID REFERENCES doctor_specialties(id) ON DELETE SET NULL,
  ADD COLUMN birth_day SMALLINT, ADD COLUMN birth_month SMALLINT, ADD COLUMN birth_year SMALLINT,
  ADD COLUMN accepts_private BOOLEAN,                 -- NULL = não informado
  ADD COLUMN monthly_consultations INTEGER,
  ADD COLUMN monthly_private_consultations INTEGER,   -- ≤ monthly_consultations
  ADD COLUMN consultation_fee NUMERIC(10,2),
  ADD COLUMN visit_hours JSONB NOT NULL DEFAULT '[]', -- [{ "weekdays": [1,3], "start": "08:00", "end": "10:00" }]
  ADD COLUMN is_partner BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN partner_since DATE,
  ADD COLUMN partnership_notes TEXT,
  ADD COLUMN address_zip CHAR(8),                     -- só dígitos
  ADD COLUMN address_street VARCHAR(255), ADD COLUMN address_number VARCHAR(20),
  ADD COLUMN address_complement VARCHAR(120), ADD COLUMN address_district VARCHAR(120),
  ADD COLUMN address_city VARCHAR(120), ADD COLUMN address_state CHAR(2),
  ADD COLUMN secretary_name VARCHAR(255),
  ADD COLUMN secretary_birth_day SMALLINT, ADD COLUMN secretary_birth_month SMALLINT,
  ADD COLUMN secretary_birth_year SMALLINT,
  ADD COLUMN secretary_phone VARCHAR(30), ADD COLUMN secretary_notes TEXT,
  ADD COLUMN abc_class CHAR(1),                       -- 'A' | 'B' | 'C'; NULL = nunca calculada
  ADD COLUMN abc_base_value NUMERIC(14,2),
  ADD COLUMN abc_calculated_at TIMESTAMPTZ;
-- CHECKs: aniversário (dia e mês juntos, ano só com eles, faixas), consultas ≥ 0 e particulares ≤
-- total, valor ≥ 0, visit_hours é array, CEP 8 dígitos, UF 2 maiúsculas, abc_class em A/B/C.
CREATE INDEX idx_doctors_specialty_id ON doctors(specialty_id);
CREATE INDEX idx_doctors_tenant_abc_class ON doctors(tenant_id, abc_class);
-- trg_doctors_updated_at passa a usar doctors_set_updated_at(): ignora as 3 colunas abc_*.

ALTER TABLE proposals ADD COLUMN doctor_id UUID REFERENCES doctors(id) ON DELETE SET NULL;
CREATE INDEX idx_proposals_doctor_id ON proposals(doctor_id);
CREATE INDEX idx_proposals_tenant_doctor_won ON proposals(tenant_id, doctor_id, closed_at)
  WHERE status = 'ganho' AND doctor_id IS NOT NULL;
```

- **Colunas antigas ficam** (regra das 3 migrações): `doctors.specialty` e `doctors.contact_name` são
  escritas em dobro pelo service (nome da especialidade escolhida; nome da secretária) até a migração
  que as remover. `address` e `visit_preference` continuam como dado próprio (endereço texto antigo;
  "observação de horário").
- **`specialty_id` e `doctor_id` são do mesmo tenant:** FK simples + conferência no service (o RLS de
  `doctor_specialties`/`doctors` esconde a linha do outro laboratório, então o service nem a acha).
- **Curva ABC** é escrita só pelo `DoctorAbcService`; o trigger de `updated_at` não anda quando só
  ela muda (D-328 item 9).
- **071 (dados, idempotente):** semeia as especialidades do CFM em todo tenant; texto antigo de
  especialidade que não casa (nome normalizado) vira especialidade nova; liga `specialty_id`; copia
  `contact_name` → `secretary_name`; liga `proposals.doctor_id` pelo nome normalizado **exato** do
  `requesting_doctor`, só sem homônimo no tenant (ativos e inativos). Testada em
  `tests/db/migration-071-doctor-profile.spec.ts`.


### 52. Perfil `representative` em `users.role` (migração 072 — CRMLAB-189, D-329)
Novo perfil de usuário de laboratório, o **Representante** (visitação médica por carteira).

```sql
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('attendant', 'representative', 'manager', 'admin', 'platform_operator'));
```

- **Sem backfill e sem mexer em dado:** `doctors.responsible_user_id` e
  `doctor_visits.responsible_user_id` continuam como estão. Médico sem responsável ou com atendente
  como responsável aparece no filtro `?unassigned=true` (API_CONTRACTS §13) para o gestor atribuir.
- A carteira é `doctors.responsible_user_id` (índice `idx_doctors_responsible_user_id`, migração
  047); o escopo da visita usa também `idx_doctor_visits_responsible_user_id` (048). Nenhum índice
  novo.

### 53. Médico solicitante em `lis_budgets` (migração 075 — CRMLAB-198, D-335)
Dono: `LisImportRepository` (escrita no upsert) e `LisSyncSettingsRepository.knownBudgets` (leitura
da janela sobreposta). Só DDL e aditiva. Não há backfill: o médico chega quando o Bitlab reenvia o
orçamento (SERVICES.md §24.1).

```sql
ALTER TABLE lis_budgets
  ADD COLUMN IF NOT EXISTS requesting_doctor_name VARCHAR(255),
  ADD COLUMN IF NOT EXISTS requesting_doctor_council VARCHAR(10),
  ADD COLUMN IF NOT EXISTS requesting_doctor_crm VARCHAR(20),
  ADD COLUMN IF NOT EXISTS requesting_doctor_uf CHAR(2);
CREATE INDEX IF NOT EXISTS idx_lis_budgets_tenant_doctor_crm
  ON lis_budgets(tenant_id, requesting_doctor_crm, requesting_doctor_uf)
  WHERE requesting_doctor_crm IS NOT NULL;
```

- **Sem CHECK:** a normalização é feita na borda (`toLisRow`). Um valor fora do padrão vindo do
  Bitlab vira `null` em vez de derrubar o chunk da sync.
- **Sem `doctor_id`:** o vínculo com `doctors` (§35) é feito no join da leitura, por
  `crm = requesting_doctor_crm AND crm_uf = requesting_doctor_uf`, só com o conselho `CRM` ou
  `null` (D-335 item 5). Assim o médico cadastrado depois já casa com os orçamentos antigos.
- **Só a API escreve:** linha de planilha mantém o que está gravado (D-335 item 2).

### 54. Requisições do Bitlab: `lis_requisitions` e `lis_requisition_payments` (migração 076 — CRMLAB-200, D-338)
Dono: `LisRequisitionRepository` (escrita pela `LisRequisitionSyncService`, SERVICES.md §24.2) e
`lis-doctor-revenue`/`doctor-abc` (leitura). **Todas** as requisições do Bitlab, com ou sem
orçamento. É a fonte única do faturamento por médico e da curva ABC (D-338 item 1). Os KPIs
comerciais continuam em `lis_budgets` (§26).

```sql
CREATE TABLE lis_requisitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  number VARCHAR(50) NOT NULL,           -- `requisicao` do Bitlab (ex.: 01-000132)
  requested_at TIMESTAMP NULL,           -- `dataRequisicao`, relógio de Brasília (D-187)
  requested_on DATE NULL,                -- o dia de `requested_at`: janela dos relatórios
  budget_number VARCHAR(50) NULL,        -- `orcamento`; NULL = paciente direto no laboratório
  insurance_code VARCHAR(30) NULL,
  insurance_name VARCHAR(255) NULL,
  insurance_type VARCHAR(20) NULL,       -- Particular | Convenio | Hibrido, cru do Bitlab
  insurance_id UUID NULL,                -- resolvido pelo nome (BUSINESS_RULES §11.4); PARTICULAR = NULL
  attendant_name VARCHAR(255) NULL,      -- `usuario`
  attendant_id UUID NULL,                -- resolvido pelo nome (§11.6), nunca criado
  requesting_doctor_name VARCHAR(255) NULL,
  requesting_doctor_council VARCHAR(10) NULL,
  requesting_doctor_crm VARCHAR(20) NULL,
  requesting_doctor_uf CHAR(2) NULL,
  patient_value NUMERIC(12, 2) NOT NULL DEFAULT 0,   -- valorCobrado - descontos + acrescimos
  insurance_value NUMERIC(12, 2) NOT NULL DEFAULT 0, -- faturamentoConvenio.valorConvenio
  total_value NUMERIC(12, 2) GENERATED ALWAYS AS (patient_value + insurance_value) STORED,
  paid_value NUMERIC(12, 2) NOT NULL DEFAULT 0,      -- cobrancaPaciente.valorPago (informativo)
  changed_at TIMESTAMP NULL,             -- `dataAlteracao`
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  FOREIGN KEY (insurance_id) REFERENCES insurances(id) ON DELETE SET NULL,
  FOREIGN KEY (attendant_id) REFERENCES attendants(id) ON DELETE SET NULL,
  CONSTRAINT lis_requisitions_number_key UNIQUE (tenant_id, number)
);
CREATE INDEX idx_lis_requisitions_tenant_requested ON lis_requisitions(tenant_id, requested_on);
CREATE INDEX idx_lis_requisitions_tenant_doctor_crm
  ON lis_requisitions(tenant_id, requesting_doctor_crm, requesting_doctor_uf)
  WHERE requesting_doctor_crm IS NOT NULL;
CREATE INDEX idx_lis_requisitions_insurance ON lis_requisitions(insurance_id);
CREATE INDEX idx_lis_requisitions_attendant ON lis_requisitions(attendant_id);

CREATE TABLE lis_requisition_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  requisition_id UUID NOT NULL,          -- ON DELETE CASCADE
  payment_key VARCHAR(80) NOT NULL,      -- `id` do pagamento no Bitlab
  paid_at TIMESTAMP NULL,
  paid_on DATE NULL,
  paid_value NUMERIC(12, 2) NOT NULL,
  status VARCHAR(10) NOT NULL CHECK (status IN ('ativo', 'estornado')),
  payment_method VARCHAR(60) NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  CONSTRAINT lis_requisition_payments_key UNIQUE (requisition_id, payment_key)
);
CREATE INDEX idx_lis_requisition_payments_tenant_paid
  ON lis_requisition_payments(tenant_id, paid_on) WHERE status = 'ativo';
```

As duas tabelas têm a policy padrão de RLS (`*_tenant_isolation`) na mesma migração.

- **Substituição, não merge:** a requisição alterada volta inteira do Bitlab. O upsert por
  `(tenant_id, number)` sobrescreve todas as colunas, e os pagamentos dela são apagados e
  regravados na mesma transação. Requisição em `requisicoesExcluidas` → `DELETE` (os pagamentos
  vão junto, por cascata).
- **Sem CHECK nos campos do Bitlab:** como na §53, a normalização é na borda e o valor estranho
  vira `NULL`.
- **Sem dado de paciente:** a API não manda, e o schema da borda descartaria se mandasse.
- **Sem `import_id`:** a sincronização de requisições não passa por `lis_imports` (não há
  conciliação com proposta). O histórico dela é o estado em `lis_sync_settings` (§31).
- **Vínculo com `doctors`:** calculado na leitura, igual à §53 (D-335 item 5).

**Colunas novas em `lis_sync_settings` (§31), na mesma migração:** `requisitions_watermark`
(`VARCHAR(30)`, `YYYY-MM-DD HH:mm:ss` de Brasília), `requisitions_cursor` (`VARCHAR(120)`, último
`proximoCursor` não vazio), `requisitions_load_next_day` (`DATE`, próximo dia da carga inicial;
`NULL` = não começou ou terminou), `requisitions_load_started_at` (`VARCHAR(30)`, vira a marca no
fim da carga), `requisitions_last_run_at`, `requisitions_last_success_at` (`TIMESTAMP`) e
`requisitions_last_error` (`TEXT`). A carga terminou quando `requisitions_watermark` não é `NULL`.

### 55. Conselho do médico e carga dos solicitantes particulares (migrações 077–078 — CRMLAB-211, D-344)
Dono: `DoctorService` (escrita) e `lis-doctor-revenue` (vínculo com o LIS). A **077** é só DDL; a
**078** é só dado, idempotente.

```sql
-- 077
ALTER TABLE doctors ADD COLUMN council VARCHAR(10);
UPDATE doctors SET council = 'CRM' WHERE crm IS NOT NULL;
ALTER TABLE doctors
  ADD CONSTRAINT doctors_council_check
    CHECK (council IS NULL OR council IN ('CRM', 'CRN', 'CRO', 'CRBM', 'OUTRO')),
  ADD CONSTRAINT doctors_council_with_number_check
    CHECK ((crm IS NULL) = (council IS NULL));
DROP INDEX uq_doctors_tenant_crm;
CREATE UNIQUE INDEX uq_doctors_tenant_crm
  ON doctors(tenant_id, council, crm, crm_uf)
  WHERE crm IS NOT NULL;
```

- **`crm`/`crm_uf` mantêm o nome:** passam a ser o número e a UF do conselho em `council`.
- **Vínculo com `lis_requisitions`/`lis_budgets`:** conselho do LIS `NULL` → `CRM`; `CRM`, `CRN`,
  `CRO`, `CRBM` → ele mesmo; outro → `OUTRO`; igual a `doctors.council` (D-344 item 3).
- **078 (dados, idempotente):** semeia a especialidade **Nutricionista** em todo tenant e cria um
  médico por (conselho normalizado, número, UF) das requisições **particulares**
  (`upper(btrim(insurance_type)) = 'PARTICULAR'`) com médico identificado (3 a 10 dígitos, UF válida)
  e nome. Nome da requisição mais recente; sem especialidade, sem responsável, `created_by` nulo,
  `notes` "Importado das requisições particulares do Bitlab (CRMLAB-211)". `ON CONFLICT` no índice
  único: quem já existe não muda. Testada em `tests/db/migration-078-doctor-particular-load.spec.ts`.

### 56. Marca de mensagem de busca ativa na proposta (migração 079 — CRMLAB-213, D-345)
Dono: `ActiveSearchMessageService`. Só DDL, idempotente.

```sql
ALTER TABLE proposals
  ADD COLUMN active_search_message_at TIMESTAMPTZ NULL,
  ADD COLUMN active_search_message_by UUID NULL REFERENCES users(id) ON DELETE SET NULL;
```

- Guarda **só o último** envio da mensagem de busca ativa (D-345 item 4): reenvio sobrescreve.
  O histórico completo está nas mensagens da conversa e no audit `send_active_search_message`.
- Gravadas juntas, só depois de o envio ser aceito; `NULL` = nunca enviada.
- Nenhuma tabela nova: a RLS de `proposals` já cobre.

## Row-Level Security (RLS) — implementado em `002_row_level_security.sql`

O isolamento multitenant não é convenção: é imposto pelo banco. O backend conecta com o papel
**`crm_app`**, que **não é dono das tabelas** — por isso o RLS se aplica a ele (donos e
superusuários burlam RLS). A cada request, o middleware de tenant abre a transação com:

```sql
SET LOCAL app.tenant_id = '<uuid do tenant do JWT>';
```

### Papel da aplicação

```sql
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app') THEN
    CREATE ROLE crm_app NOLOGIN;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO crm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO crm_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO crm_app;

-- tabelas de migrações futuras herdam os mesmos GRANTs
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO crm_app;
```

#### `crm_login` — a role de CONEXÃO da pool (migração 020, CRMLAB-38/D-145)

`crm_app` é `NOLOGIN`: serve para o `SET LOCAL ROLE` dentro da transação de tenant, não para
conectar. Quem conecta é a role do `DATABASE_URL`, e até a migração 020 essa role era o
`POSTGRES_USER` do container — **superuser**, porque é assim que a imagem oficial do Postgres o
cria. Todo caminho que roda em `withoutTenant()` (login, `/platform/*`, lookup de tenant do
webhook, seeds) nunca troca de role: ficava com DDL, `BYPASSRLS` e `DROP TABLE` na mão.

```sql
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_login') THEN
    CREATE ROLE crm_login LOGIN NOSUPERUSER BYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END $$;

GRANT crm_app TO crm_login;
```

**`BYPASSRLS`, e por quê** (D-165, migração `023_crm_login_bypassrls.sql` para bancos que já
aplicaram o 020 na versão errada): a primeira versão criava a role `NOBYPASSRLS`, o que parecia
mais seguro e tornava a troca da `DATABASE_URL` impossível. Medido em homologação com dados
reais, `SET ROLE crm_login` sem `app.tenant_id` devolve **0 de 5 usuários e 0 de 3 tenants** —
todo caminho `withoutTenant()` retornaria vazio, ou seja, login e webhook mortos. É o que o
cabeçalho desta mesma seção já dizia: esses caminhos só funcionam porque a role atual burla RLS.

O isolamento multitenant não é afetado: `withTenant()` faz `SET LOCAL ROLE crm_app` e `crm_app`
**não** tem `BYPASSRLS`. No mesmo banco, com contexto de um tenant: 3 de 5 usuários e 1 de 3
tenants visíveis. O que o card remove de fato é o `SUPERUSER` — DDL, `DROP TABLE`, `COPY` lendo
arquivo do host, leitura de qualquer tabela do cluster.

Por `INHERIT` (default), `crm_login` já tem os mesmos `GRANT`s de `crm_app` — sem ser dona de
nada. A migração **não define senha** (senha em arquivo versionado é
senha vazada): apontar `DATABASE_URL` para `crm_login` e rodar `ALTER ROLE crm_login WITH
PASSWORD '...'` é passo manual na VPS, descrito em `docs/guides/DEPLOYMENT.md` §7. O job
`migrate` do compose continua conectando como a role dona, que é quem precisa de DDL.

### Policy padrão (uma por tabela com `tenant_id`)

```sql
ALTER TABLE <tabela> ENABLE ROW LEVEL SECURITY;
CREATE POLICY <tabela>_tenant_isolation ON <tabela>
  FOR ALL
  USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
```

- `current_setting('app.tenant_id', **true**)` → retorna `NULL` em vez de erro quando a variável
  nunca foi setada
- `NULLIF(..., '')` → cobre o caso de string vazia (`RESET`, `SET ... = ''`)
- sem contexto de tenant a comparação vira `NULL`: **nenhuma linha visível, nenhum INSERT aceito**
  (fail-closed)
- `WITH CHECK` é o que impede gravar linha de outro tenant (verificado nos testes)

### `tenants` também está sob RLS

A tabela raiz não tem coluna `tenant_id` — a chave do próprio tenant é `id`:

```sql
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenants_self_isolation ON tenants
  FOR ALL
  USING      (id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
```

Sem essa policy, `crm_app` tem `SELECT` na tabela e qualquer caminho de código que esquecesse o
filtro — ou uma injeção de SQL em endpoint autenticado — enumeraria todos os laboratórios
clientes (nome, slug, plano, data de assinatura). Vazamento entre concorrentes, e a camada 3 da
defesa em profundidade de `docs/architecture/SECURITY.md` ficaria aberta justamente na tabela raiz.
BUSINESS_RULES.md §4 não abre exceção.

Dentro de uma transação **com** contexto, tudo que o sistema legitimamente faz continua
funcionando: carregar o próprio tenant no payload de login, joins `users → tenants`, a tela de
Personalização. O que passa a ser impossível é enxergar tenant alheio.

### As exceções que rodam fora do contexto de tenant

Estes caminhos precisam, por definição, ver mais de um tenant. Todos passam pelo `withoutTenant()`
do Kernel, que executa como **dono das tabelas** (donos burlam RLS) — nomeado assim de propósito
para ser a exceção visível e auditável, nunca o caminho normal:

| Caminho | Por quê |
|---------|---------|
| **Login** | busca o usuário por email **antes** de saber a qual tenant ele pertence |
| **Console da plataforma** | opera sobre todos os tenants por definição (`platform_operator`) |
| **Agendador da sincronização LIS** | lista **só os `tenant_id`** com sincronização ligada, antes de ter contexto (D-186). A rodada de cada tenant roda com `withTenant()` |
| **Motor de tempo do funil** | lista **só os `tenant_id`** de tenants ativos com proposta aberta, antes de ter contexto (D-205 item 6). Leitura das regras, dos cartões e cada transição rodam com `withTenant()` |
| **Pareamento do dispositivo de captura** | `POST /capture/pair` acha o dispositivo pelo **hash do código** antes de saber o tenant (D-327). Busca uma linha só; a gravação do pareamento roda com `withTenant()` |
| **Autenticação do dispositivo de captura** | `/capture/*` acha o dispositivo pelo **hash da credencial** do cookie — o equivalente ao Login, para o celular (D-327). Daí em diante, `withTenant()` |
| **Agendador de expiração das digitalizações** | lista **só os `tenant_id`** com `scans` vencidas; o `DELETE` e a remoção do arquivo de cada tenant rodam com `withTenant()` (D-327) |
| **Agendador da curva ABC dos médicos** | lista **só os `tenant_id`** que têm médico; o cálculo e a gravação de cada tenant rodam com `withTenant()` (D-328) |

Nenhum outro caminho de código deve usar `withoutTenant()`.

### Cobertura

| Tabela | RLS | Observação |
|--------|-----|------------|
| `tenants` | ✅ | policy pela coluna **`id`** (a chave do próprio tenant), não `tenant_id` |
| `users` | ✅ | |
| `conversations` | ✅ | |
| `messages` | ✅ | |
| `exam_catalog` | ✅ | |
| `proposals` | ✅ | |
| `proposal_items` | ✅ | via `tenant_id` próprio |
| `proposal_status_history` | ✅ | |
| `themes` | ✅ | |
| `audit_logs` | ✅ | |
| `internal_channels` | ✅ | |
| `internal_messages` | ✅ | |
| `internal_message_attachments` | ✅ | migração `055` (CRMLAB-101) |
| `internal_message_edits` | ✅ | migração `058` (CRMLAB-117) |
| `refresh_tokens` | ✅ | |
| `patients` | ✅ | migração `004_rls_onda6.sql` |
| `tenant_channels` | ✅ | idem — e o segredo nunca sai do repositório (projeção explícita) |
| `tenant_settings` | ✅ | idem — policy pela coluna `tenant_id`, que aqui também é a PK |
| `channel_reads` | ✅ | idem — via `tenant_id` próprio |
| `insurances` | ✅ | migração `006_rls_onda7.sql` |
| `exam_prices` | ✅ | idem |
| `exam_synonyms` | ✅ | idem |
| `attendants` | ✅ | migração `013_rls_lis_domain.sql` |
| `lis_imports` | ✅ | idem |
| `lis_budgets` | ✅ | idem |
| `sales` | ✅ | idem |
| `exam_packages` | ✅ | migração `016_rls_exam_packages.sql` |
| `exam_package_items` | ✅ | idem |
| `exam_package_prices` | ✅ | idem |
| `lis_sync_settings` | ✅ | migração `026_lis_sync.sql` (tabela + policy no mesmo arquivo) — e a chave nunca sai do repositório (projeção explícita) |
| `funnel_rules` | ✅ | migração `027` (tabela + policy no mesmo arquivo) |
| `conversation_reengagements` | ✅ | migração `031_reengagement.sql` (tabela + policy no mesmo arquivo), `rls-reengagement.spec.ts` |
| `tenant_holidays` | ✅ | idem |
| `message_reactions` | ✅ | migração `040_message_quote_reactions_edits.sql` (tabela + policy no mesmo arquivo — CRMLAB-66) |
| `message_edits` | ✅ | idem |
| `doctors` | ✅ | migração `047_doctors.sql` (tabela + policy no mesmo arquivo — CRMLAB-86), testado em `tests/doctors/doctors.spec.ts` |
| `doctor_visits` | ✅ | migração `048_doctor_visits.sql` (tabela + policy no mesmo arquivo — CRMLAB-87), testado em `tests/visits/visits.spec.ts` |
| `doctor_visit_reschedules` | ✅ | migração `048_doctor_visits.sql` (CRMLAB-87), testado em `tests/visits/visits.spec.ts` |
| `proposal_reminders` | ✅ | migração `056_proposal_reminders.sql` (tabela + policy no mesmo arquivo — CRMLAB-102), `tests/db/rls-proposal-reminders.spec.ts` |
| `capture_devices` | ✅ | migração `069_scans.sql` (tabela + policy no mesmo arquivo — CRMLAB-184), `tests/db/rls-scans.spec.ts` |
| `scans` | ✅ | idem |
| `doctor_specialties` | ✅ | migração `070_doctor_profile_expanded.sql` (tabela + policy no mesmo arquivo — CRMLAB-188), `tests/doctors/doctor-specialties.spec.ts` |
| `visit_purposes` | ✅ | migração `073_visit_purposes.sql` (tabela + policy no mesmo arquivo — CRMLAB-190), `tests/db/migration-073-visit-purposes.spec.ts` |
| `doctor_timeline_comments` | ✅ | migração `074_doctor_timeline_comments.sql` (tabela + policy no mesmo arquivo — CRMLAB-192), `tests/db/migration-074-doctor-timeline-comments.spec.ts` |
| `lis_requisitions` | ✅ | migração `076_lis_requisitions.sql` (tabela + policy no mesmo arquivo — CRMLAB-200), `tests/db/migration-076-lis-requisitions.spec.ts` |
| `lis_requisition_payments` | ✅ | idem |

As **4 tabelas da migração 003** entram sob RLS na `004_rls_onda6.sql`, as **3 tabelas da
migração 005** entram na `006_rls_onda7.sql`, e as **4 tabelas novas da migração 012**
(`attendants`, `lis_imports`, `lis_budgets`, `sales`) entram na `013_rls_lis_domain.sql` — sempre
a policy padrão (mesma forma, mesmo `NULLIF(current_setting('app.tenant_id', true), '')::uuid`),
num par de migrações separado (lição da Onda 6: tabela sem policy não trava, vaza). A prova é a
mesma das outras: com contexto do tenant A, nenhuma linha de B em `SELECT`/`UPDATE`/`DELETE`, e
`INSERT` com `tenant_id` de B rejeitado pelo `WITH CHECK`. Tabela nova sem policy é **fail-open**
— o `GRANT` de `ALTER DEFAULT PRIVILEGES` já dá `SELECT` a `crm_app` no momento do `CREATE
TABLE`, então esquecer a policy é vazar entre laboratórios, não travar.

Verificado em PGlite (D-008) com 2 tenants, nas **13** tabelas da migração 001 (e,
em `onda6-schema.spec.ts`, nas 4 da migração 003; em `onda7-schema.spec.ts`, nas 3 da migração
005; em `rls-onda9.spec.ts`, nas 4 da migração 012): com `app.tenant_id` = tenant A, nenhuma
linha do tenant B aparece em `SELECT`/`UPDATE`/`DELETE`; `SELECT * FROM tenants` devolve
exatamente 1 linha (a de A); `INSERT` com `tenant_id` (ou `id`) de B é rejeitado pelo `WITH
CHECK`; sem `app.tenant_id` setado, todas as tabelas devolvem 0 linhas. O mesmo SQL roda em
Postgres 16 no docker.

---

## Índices para Performance

Principais índices (já criados acima):

```sql
-- Multitenant queries
CREATE INDEX idx_conversations_tenant_created ON conversations(tenant_id, created_at DESC);
CREATE INDEX idx_proposals_tenant_status ON proposals(tenant_id, status);

-- User queries
CREATE INDEX idx_users_tenant_email ON users(tenant_id, email);

-- Sorting/Filtering
CREATE INDEX idx_messages_conversation_created ON messages(conversation_id, created_at DESC);
CREATE INDEX idx_proposals_conversation_id ON proposals(conversation_id); -- já criado na seção 5

-- Search (busca por nome de paciente) — full-text, sem uso desde a 061
CREATE INDEX idx_conversations_patient_name
  ON conversations USING GIN (to_tsvector('portuguese', COALESCE(patient_name, '')));

-- Search por pedaço do nome (migração 061, D-296/D-297; condicional ao pg_trgm)
CREATE INDEX idx_conversations_patient_name_trgm
  ON conversations USING GIN (lower(crm_unaccent(patient_name)) gin_trgm_ops);

-- Última resposta humana por conversa (alerta de tempo de resposta — migração 046, D-254)
CREATE INDEX idx_messages_human_reply
  ON messages (conversation_id, created_at DESC)
  WHERE sender_type = 'agent' AND automation IS NULL;

-- Mensagens do paciente por laboratório e período (tempo de resposta — migração 049, D-257)
CREATE INDEX idx_messages_patient_tenant_created
  ON messages (tenant_id, created_at)
  WHERE sender_type = 'patient';

-- Último encerramento por conversa (alerta de tempo de resposta — migração 051, D-259)
CREATE INDEX idx_messages_closed_event
  ON messages (conversation_id, created_at DESC)
  WHERE sender_type = 'system' AND content LIKE 'Atendimento encerrado%';

-- Search (busca pelo conteúdo das mensagens — migração 043, D-228)
CREATE INDEX idx_messages_content_search
  ON messages USING GIN (to_tsvector('portuguese', crm_unaccent(content)))
  WHERE deleted_at IS NULL;
```

`patient_name` é nullable; a busca (D-296) usa exatamente a expressão do índice trigram
(`lower(crm_unaccent(patient_name))`) — nome nulo simplesmente não casa.

### Índices de foreign key (migração 021 — CRMLAB-38, D-146)

Postgres cria índice automático para PRIMARY KEY e UNIQUE, **não** para FOREIGN KEY. Sem
índice do lado filho, todo `DELETE` na tabela pai vira SEQ SCAN na filha (o banco precisa
provar que não sobrou referência), e todo JOIN pelo lado filho também. As 15 FKs que estavam
sem índice ganharam um `idx_<tabela>_<coluna>` (`CREATE INDEX IF NOT EXISTS`):

`messages.sender_id` · `proposals.created_by` · `proposals.approved_by` ·
`proposals.insurance_id` · `proposal_items.exam_id` · `proposal_status_history.changed_by` ·
`audit_logs.user_id` · `internal_messages.sender_id` ·
`internal_messages.attached_proposal_id` · `tenant_channels.accepted_terms_by` ·
`quick_replies.created_by` · `message_media.message_id` · `lis_imports.created_by` ·
`lis_budgets.insurance_id` · `lis_budgets.import_id`

Sem `CONCURRENTLY`: o migrator roda cada arquivo dentro de uma transação e `CREATE INDEX
CONCURRENTLY` não pode rodar em transação (D-146).

---

## Migrações

Todas as migrações estão em `backend/migrations/`:

```
migrations/
├── 001_initial_schema.sql        # todas as 13 tabelas + índices + triggers de updated_at
├── 002_row_level_security.sql    # papel crm_app + GRANTs + policies por tenant_id
├── 003_patients_and_channels.sql # patients, tenant_channels, tenant_settings, channel_reads,
│                                 # conversations.patient_id (+ backfill), proposal_items.position
├── 004_rls_onda6.sql             # policies das 4 tabelas da 003
├── 005_insurances_and_catalog.sql # insurances, exam_prices, exam_synonyms + colunas novas em
│                                  # exam_catalog, proposals, proposal_items, tenant_channels
├── 006_rls_onda7.sql             # policies das 3 tabelas da 005
├── 007_conversation_pins.sql     # conversation_pins + policy (Onda 8 §2.3)
├── 008_quick_replies.sql         # quick_replies + policy (Onda 8 §3.2)
├── 009_message_media.sql         # message_media + policy (Onda 8 §4)
├── 010_internal_chat_dm.sql      # internal_channels.dm_user_a_id/dm_user_b_id (D-101)
├── 011_proposal_number.sql       # proposals.proposal_number + índice único (tenant, number)
├── 012_lis_domain.sql            # attendants, lis_imports, lis_budgets, sales + colunas novas em
│                                  # tenant_settings, insurances, proposals (Onda 9, §24-27)
├── 013_rls_lis_domain.sql        # policies das 4 tabelas da 012 (Onda 9)
├── 015_exam_packages.sql         # exam_packages/_items/_prices (CRMLAB-10, §28-30)
├── 016_rls_exam_packages.sql     # policies das 3 tabelas da 015 (CRMLAB-10)
├── 017_proposal_requesting_doctor.sql  # proposals.requesting_doctor (CRMLAB-9)
├── 018_patient_inactivation.sql  # inativação de paciente
├── 019_messages_external_id_unique.sql # unicidade de messages.external_id (anti-duplicata)
├── 020_crm_login_role.sql        # role `crm_login` sem superuser para a pool (CRMLAB-38, D-145)
├── 021_fk_indexes.sql            # índice nas 15 FKs que não tinham (CRMLAB-38, D-146)
├── …                             # 022–025: ver o cabeçalho de cada arquivo
├── 026_lis_sync.sql              # lis_sync_settings + policy; lis_imports.kind ganha 'sync' (CRMLAB-52, D-185)
├── 027_funnel_rules.sql          # funnel_rules + policy — Regras do funil (CRMLAB-56, D-190)
├── 028_bitlab_origin.sql         # proposals.origin, conversa/autor nulláveis só na origem bitlab (CRMLAB-57, D-195/D-196)
├── 030_funnel_timer.sql          # proposal_status_history.automation + stale_alerted_at — motor de tempo (CRMLAB-59, D-207/D-208)
├── 031_reengagement.sql          # messages.automation + conversation_reengagements + tenant_holidays (CRMLAB-62, D-211/D-213)
├── 040_message_quote_reactions_edits.sql # citação/edição/apagamento em messages + message_reactions + message_edits (CRMLAB-66, D-220..D-222)
├── 043_message_search.sql        # crm_unaccent() + GIN parcial de busca em messages.content (CRMLAB-68, D-228)
├── 045_message_metadata.sql      # messages.metadata JSONB — vídeo, PDF, localização, contato (CRMLAB-70, D-234)
├── 047_doctors.sql               # doctors + índice único parcial (tenant, crm, uf) + policy (CRMLAB-86, D-255)
├── 048_doctor_visits.sql         # doctor_visits + doctor_visit_reschedules + policies (CRMLAB-87, D-256)
├── 049_messages_patient_period_index.sql # índice parcial (tenant, created_at) das mensagens do paciente (CRMLAB-83, D-257)
├── 054_conversation_auto_replies.sql # messages.automation offhours/greeting + conversation_auto_replies + policy (CRMLAB-94, D-264)
├── 055_internal_message_attachments.sql # internal_message_attachments + policy — anexo do chat interno (CRMLAB-101, D-271)
├── 056_proposal_reminders.sql    # proposal_reminders + policy — lembrete de proposta parada (CRMLAB-102, D-272)
├── 059_user_presence_status.sql  # users.presence_status — status escolhido da atendente (CRMLAB-120, D-286)
├── 060_conversations_patient_name_sync.sql # só dados: patient_name da conversa = nome do cadastro (CRMLAB-124, D-292)
├── 070_doctor_profile_expanded.sql # doctor_specialties + policy, colunas novas em doctors, proposals.doctor_id (CRMLAB-188, D-328)
└── 071_doctor_profile_backfill.sql # só dados: especialidades, secretária e vínculo proposta↔médico (CRMLAB-188, D-328)
```

A 007 e a 008 são arquivos ÚNICOS (tabela + policy), diferente dos pares 003/004 e 005/006: a
separação existe para o backfill poder rodar antes de a policy ligar, e nenhuma das duas
tem backfill — as tabelas nascem vazias. Um segundo arquivo aqui seria cerimônia sem função.

A 003/004 e a 005/006 seguem o mesmo padrão de arquivos separados: quando a migração tem
backfill de dado pré-existente, ele roda **antes** de existir policy nas tabelas novas (escreve
linhas de todos os tenants de uma vez, como o seed), e juntar as duas coisas no mesmo arquivo
obrigaria o backfill a rodar sob RLS já ligado. A 005 não tem backfill de dado do usuário (as 3
tabelas nascem vazias; o seed as popula depois), mas a separação por onda facilita rastrear qual
migração pertence a qual entrega.

Rodar migrações:
```bash
npm run migrate
# ou
npm run migrate:up
```

---

## Seed Data

Implementado em `backend/src/db/seeds/` (não `backend/seeds/`: o CLI
`src/db/cli/seed.ts` importa `src/db/seeds/index.ts`).

```bash
npm run seed        # dataset de desenvolvimento
npm run seed:e2e    # dataset determinístico do Playwright
```

### Como o seed escreve

Roda inteiro dentro de **`db.withoutTenant()`** — exceção auditada e deliberada:
o seed *cria* os tenants, então não existe `app.tenant_id` para setar, e as
policies RLS (fail-closed) rejeitariam todo `INSERT`. Cada linha carrega seu
`tenant_id` explícito; `backend/tests/seeds/` varre todas as FKs cross-tenant
para provar que nenhuma linha de um tenant referencia entidade de outro.

**Idempotência: limpa e recria.** O seed dá `TRUNCATE ... RESTART IDENTITY
CASCADE` em todas as tabelas de dados (menos `schema_migrations`) e reescreve —
não usa upsert, porque um upsert parcial produziria um retrato meio velho e meio
novo do funil. Todos os IDs são derivados por hash de um nome estável
(`seedUuid`), então rodar duas vezes deixa o banco idêntico, com os mesmos IDs.
Em `NODE_ENV=production` o comando **recusa rodar** e não toca em nada
(`SeedRefusedError`).

Senhas usam `hashPassword()` de `src/lib/password.ts` (bcrypt real), nunca hash
literal.

### Dataset de desenvolvimento (`npm run seed`)

**3 tenants** — 2 laboratórios com temas **diferentes** (se o tema de um vazar
para o outro, aparece na hora) + o tenant da plataforma:

| Tenant | Slug | Tema | Conteúdo |
|--------|------|------|----------|
| Laboratório Vida | `lab-vida` | Terracota & Sálvia | 82 exames · 90 conversas · 33 propostas |
| Laboratório Central | `lab-central` | Azul Jaleco | 24 exames · 24 conversas · 11 propostas |
| Plataforma CRM Lab | `plataforma` | — | só o `platform_operator` |

O `platform_operator` mora no **próprio tenant**, sem dado nenhum de
laboratório: `users.tenant_id` é `NOT NULL`, então o schema não tem usuário "sem
tenant"; o console da plataforma opera via `withoutTenant()`, não pelo RLS.

**Usuários** (senha `senha123` para todos; impressa no fim do seed), com os
limites de `DEFAULT_DISCOUNT_LIMIT` de `@crm-lab/shared`:

| E-mail | Papel | Alçada |
|--------|-------|--------|
| `admin@labvida.com.br` | admin | 100% |
| `gestor@labvida.com.br` | manager | 30% |
| `maria@labvida.com.br` | attendant | 15% |
| `joao@labvida.com.br` | attendant | 15% |
| `admin@labcentral.com.br` · `gestor@labcentral.com.br` · `carla@labcentral.com.br` | admin/manager/attendant | 100/30/15% |
| `operador@crmlab.com.br` | platform_operator | 0% |

**O que mais entra:**

- **82 exames** reais de análises clínicas em pt-BR (Hematologia, Coagulação,
  Bioquímica, Hormônios, Imunologia, Sorologia, Marcadores tumorais, Vitaminas,
  Uroanálise, Parasitologia, Microbiologia) com nome, código, descrição,
  preparo, prazo e os dois preços — `price_insurance < price_private` sempre.
- **Canais internos `Geral` e `Avisos gerais`** por laboratório (onboarding,
  WORKFLOWS.md §7), com posts reais. Desde o CRMLAB-146 (D-318) não há post de
  aprovação: a proposta pendente aparece em Decisões.
- **114 conversas / 481 mensagens** em português, misturando os 3
  `sender_type` (`patient`, `agent`, `system`), com conversas **não atribuídas**
  (fila do chip) e `unread_count > 0`. `created_at` espalhado por ~12 semanas.
- **44 propostas** nos **6 estágios** (Pipeline sem coluna vazia), com itens do
  catálogo e `total_price` sempre vindo de `calculateTotal()` de
  `@crm-lab/shared` — nunca digitado (regra §1).
- **`proposal_status_history`** coerente: começa em `novo_contato`, só contém
  transições de `ALLOWED_TRANSITIONS` e termina no estágio atual da proposta.
  Um caminho ilegal derruba o seed na hora.
- Uma proposta com `approval_status = 'pending'` e **25% de desconto** criada
  por atendente de alçada 15%, mais uma `rejected`.
- `perdido` com `reason_lost` cobrindo os **6 motivos** (D-268); `ganho` com `closed_at`
  distribuído nas últimas semanas (série temporal da curva de receita).
- **Audit logs** de `create_proposal`, `update_proposal_status`,
  `approve_discount` e `reject_discount`.
- **Funil coerente** (BUSINESS_RULES.md §6): conversas > propostas > ganhos,
  taxa de ganho ~18% das propostas (o alarme da regra é >50%).

### Dataset E2E (`npm run seed:e2e`)

Fixo e determinístico: IDs, e-mails, senhas, preços e totais são constantes
exportadas de **`backend/src/db/seeds/e2e-fixtures.ts`**, módulo sem dependência
de runtime (só `import type`) para que o Playwright importe direto em vez de
repetir strings soltas: `E2E_TENANTS`, `E2E_USERS`, `E2E_PASSWORD`, `E2E_EXAMS`,
`E2E_EXAMS_BETA`, `E2E_CONVERSATIONS`, `E2E_PROPOSALS`, `E2E_CHANNELS`,
`E2E_APPROVAL_POST` e, desde a Onda 6, `E2E_PATIENTS`, `E2E_TENANT_CHANNELS`,
`E2E_TENANT_SETTINGS`, `E2E_TENANT_WITHOUT_SETTINGS`, `E2E_CHANNEL_READS` e
`E2E_CHANNEL_UNREAD` (o `unreadCount` esperado por usuário/canal).

Cobre os 7 cenários de `docs/guides/TESTING.md`: login · atendimento · orçamento
· aprovação de 25% · pipeline · personalização · isolamento (tenants `e2e-alfa`
e `e2e-beta`, com catálogos e conversas sem nenhum ID em comum).

### Testes (`backend/tests/seeds/`)

`seed-dev.spec.ts` e `seed-e2e.spec.ts` (33 testes) verificam: roda em banco
limpo; roda duas vezes sem duplicar; todo `total_price` bate com
`calculateTotal()`; todo `perdido` tem `reason_lost` válido e nenhum outro
estágio tem; todo histórico só usa transições de `ALLOWED_TRANSITIONS`; toda
proposta terminal tem `closed_at` e nenhuma não-terminal tem; proporções do
funil plausíveis; os dois tenants existem e nenhuma linha de um referencia o
outro (varredura de todas as FKs cross-tenant); e o dataset e2e é determinístico
(mesmos IDs em duas execuções). Da Onda 6: um cadastro por `(tenant, telefone)` e
**nenhuma conversa sem `patient_id`**; um `tenant_channels` por laboratório; um
tenant **com** `tenant_settings` (`round_robin`) e outro **sem linha** (o caminho
"linha ausente = defaults" de D-065); e o `unreadCount` derivado batendo com
`E2E_CHANNEL_UNREAD` — com pelo menos um caso **diferente de zero**, que é o que
o E2E do badge precisa ter para provar que `POST .../read` zera.

`backend/tests/kernel/onda6-schema.spec.ts` prova as migrações 003/004: monta um
banco com **apenas 001 e 002** aplicadas, escreve dados como se fossem anteriores
à Onda 6 e só então aplica 003/004 pelo runner — é o único jeito de o backfill
não passar por vacuidade. Verifica 1 paciente por `(tenant, telefone)` distinto
(mesmo telefone em dois tenants = dois cadastros), nome/e-mail escolhidos
independentemente, conversa de telefone em branco sem cadastro, nenhuma conversa
com telefone conhecido em `patient_id NULL`, `proposal_items.position`
preservando a ordem atual, reaplicação do bloco de backfill sem nenhuma
diferença (inclusive `conversations.updated_at`), e RLS ligado com policy nas 4
tabelas novas — com 2 tenants e controle positivo em cada asserção.

---

## Próximas Leituras

- `docs/database/QUERIES.md` - Queries otimizadas
- `docs/database/RELATIONSHIPS.md` - Relacionamentos detalhados
- `docs/backend/MODELS.md` - Modelos TypeORM/Sequelize

---


