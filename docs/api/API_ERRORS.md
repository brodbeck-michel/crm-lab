# ⚠️ Catálogo de Erros da API

Formato padrão e catálogo completo de códigos. Backend emite EXATAMENTE estes códigos; frontend trata por código (nunca por mensagem).

---

## Formato Padrão (toda resposta 4xx/5xx)

```json
{
  "error": {
    "code": "DISCOUNT_EXCEEDS_LIMIT",
    "message": "Desconto solicitado excede sua alçada",
    "statusCode": 403,
    "details": { "requestedDiscount": 25, "userLimit": 15, "approvalRequired": true }
  }
}
```

- `code`: SCREAMING_SNAKE, estável (contrato) — frontend faz switch nele
- `message`: pt-BR, amigável, pode mudar sem aviso
- `details`: objeto opcional com contexto estruturado

---

## Autenticação & Autorização

| Código | HTTP | Quando | details |
|--------|------|--------|---------|
| `INVALID_CREDENTIALS` | 401 | Login falhou (não revelar se email existe) | — |
| `TOKEN_EXPIRED` | 401 | Access token expirado → frontend tenta refresh | — |
| `TOKEN_INVALID` | 401 | Token malformado/assinatura inválida | — |
| `REFRESH_TOKEN_INVALID` | 401 | Refresh expirado/revogado → redirect login | — |
| `FORBIDDEN` | 403 | Role sem permissão para a ação | `{ requiredRoles }` |
| `FORBIDDEN` | 403 | Trava das Regras do funil em `PATCH /proposals/:id/status` (CRMLAB-56, D-192) | `{ reason: "reopen_not_allowed" \| "move_others_not_allowed" }` |
| `USER_INACTIVE` | 403 | Usuário desativado | — |
| `TENANT_INACTIVE` | 403 | Laboratório suspenso/inativo | — |
| `PASSWORD_CHANGE_REQUIRED` | 403 | Access token com `mustChangePassword` (senha provisória, CRMLAB-186, D-326) chamando qualquer rota autenticada que não seja `GET /users/me` ou `PATCH /users/me/password` — inclui o handshake do `/ws`. Frontend leva o usuário para `/change-password` | — |
| `RESET_TOKEN_INVALID` | 400 | `POST /auth/reset-password`: token inexistente, já usado ou vencido (CRMLAB-39, D-172) — os três casos respondem igual, de propósito | — |
| `PAIRING_CODE_INVALID` | 400 | `POST /capture/pair` (CRMLAB-184, D-327): código inexistente, vencido, já usado ou de dispositivo revogado — os quatro respondem igual, de propósito | — |
| `CAPTURE_DEVICE_UNPAIRED` | 401 | `/capture/session` e `/capture/scans` sem cookie `crm_capture`, com credencial desconhecida, dispositivo revogado ou laboratório inativo (D-327). A página `/digitalizar` volta para a tela do código. **Não** dispara o refresh do client (não é sessão de usuário) | — |

## Recursos

| Código | HTTP | Quando |
|--------|------|--------|
| `NOT_FOUND` | 404 | Recurso inexistente OU de outro tenant (não vazar existência) |
| `VALIDATION_ERROR` | 400 | DTO inválido — `details.fields: { campo: motivo }` |
| `CONFLICT` | 409 | Violação de unicidade (ex.: código de exame duplicado) OU estado que impede a escrita — `details.reason` diz qual |

## Pacientes & LGPD (Onda 6)

A seção `/patients` **não introduz código novo**: o catálogo acima já cobre todos os casos, e
`ApiErrorCode` (`shared/types/api.types.ts`) fica inalterado. O que é novo é o `details`:

| Código | HTTP | Quando | details |
|--------|------|--------|---------|
| `NOT_FOUND` | 404 | Paciente inexistente, de outro tenant **ou fora da visibilidade do atendente** (D-060) | — |
| `CONFLICT` | 409 | `PATCH /patients/:id` em paciente já anonimizado (D-063) | `{ reason: "patient_anonymized" }` |
| `CONFLICT` | 409 | `POST /conversations/:id/messages` e `/attachments` em conversa `direct`/`web`/`sms` que já recebeu mensagem do paciente pelo WhatsApp (D-320) — nada é gravado; a tela explica e manda usar "Nova conversa" | `{ reason: "channel_not_whatsapp", channel }` |
| `CONFLICT` | 409 | `POST /patients` com telefone já cadastrado, inclusive com/sem o nono dígito (D-287) | `{ reason: "phone_already_in_use", patientId? }` |
| `CONFLICT` | 409 | `POST /proposals/:id/active-search-message` em proposta sem conversa vinculada, ou com telefone da conversa inválido (D-345) — nada é enviado | `{ reason: "no_phone" }` |
| `FORBIDDEN` | 403 | `/export` e `/anonymize` pedidos por não-admin | `{ requiredRoles: ["admin"] }` |
| `VALIDATION_ERROR` | 400 | CPF com DV inválido, `birthDate` futura, `phone` no corpo do PATCH | `{ fields }` |

**Por que não um `PATIENT_ANONYMIZED` próprio:** o frontend já trata `CONFLICT` de forma
genérica e o caso é raro; um código a mais no catálogo obrigaria os dois lados a um switch novo
para exibir a mesma mensagem. Se a UI vier a precisar de fluxo específico, o código entra pelo
processo de "Adicionando um Código Novo" no fim deste arquivo.

`POST /patients/:id/anonymize` repetido **não** é erro: é idempotente e devolve `200`.

## Configurações e Operação (Onda 6)

Também sem código novo:

| Código | HTTP | Quando | details |
|--------|------|--------|---------|
| `FORBIDDEN` | 403 | `GET /settings/channels` por atendente · `PATCH` por não-admin · `/operations/*` por atendente | `{ requiredRoles }` — `["manager","admin"]` ou `["admin"]` |
| `VALIDATION_ERROR` | 400 | Segredo vazio (`""`), `channel` repetido no array, mensagem automática ligada sem texto, `HH:MM` inválido, `queueLimit`/`decisionsLimit` > 100 | `{ fields }` |

**Segredos nunca aparecem em `details`** — nem o valor recusado, nem parte dele. `details.fields`
carrega o nome do campo e o motivo ("mínimo 16 caracteres"), jamais o conteúdo enviado.

### Convenção de `details.fields` — a chave é o caminho que a TELA conhece

`details.fields` só existe para uma coisa: a tela achar o campo e mostrar o motivo ao lado dele.
Uma chave que a tela não sabe procurar não é um erro no lugar errado, é **erro nenhum** — o
formulário conclui que há erro de campo, apaga a mensagem geral, e nenhum campo casa. O usuário
toma `400` e acha que salvou. Por isso a chave segue o **identificador estável do recurso**, não
a posição no corpo da requisição:

| Caso | Chave | Por quê |
|------|-------|---------|
| Campo simples | `distributionMode`, `businessHours.timezone` | caminho do próprio corpo |
| Item de coleção **com chave natural** | `channels.whatsapp.apiToken` | o array do `PATCH` é esparso (só os canais sujos vão) — o índice `0` não corresponde a nada na tela |
| Dia da semana | `businessHours.days.mon` | idem: a chave é o dia, não a ordem |
| Item **sem** chave natural utilizável | `channels.0.channel` | quando o próprio `channel` é inválido ou ausente, não há nome — o índice é o único identificador possível, e a tela cai na mensagem geral |

Quem escreve tela: mostre uma **mensagem geral** para toda chave de `fields` que a tela não
renderiza. "Não sei onde mostrar" nunca pode virar silêncio.

### Texto do motivo em `details.fields` — pt-BR (CRMLAB-115, D-281)

O motivo é a mensagem do schema. Quando o schema declara uma (`'E-mail inválido'`,
`'No maximo 30 campos personalizados'`), vale ela. Quando não declara, vem a mensagem padrão do
zod 4 no **locale pt-BR**, configurado globalmente no backend — nunca mais em inglês:

| Caso | Exemplo de motivo |
|------|-------------------|
| Tipo errado | `Entrada inválida: esperava um número, recebeu um texto` |
| Texto curto/longo | `Pequeno demais: esperava que o texto tivesse >= 3 caracteres` |
| Array acima do teto | `Grande demais: esperava que o vetor tivesse <= 500 elementos` |
| Formato | `Formato do UUID inválido`, `Formato do endereço de e-mail inválido` |
| Enum | `Opção inválida: esperava uma das seguintes opções: "a"\|"b"` |
| Chave desconhecida (`.strict()`) | `Chave inválida: "extra"` — vem em `_root` (não tem caminho) |

As **chaves** de `fields` não mudaram: caminho com ponto (`items.0.quantity`) e `_root` quando o
problema é do objeto inteiro. A tela não deve comparar o texto do motivo — só exibi-lo.

**Arrays de entrada têm teto** (GHSA-mrhx-c7xc-m3w5): array acima do `max` responde
`VALIDATION_ERROR` com a chave do próprio array (`prices`), sem validar item a item.

## Propostas

| Código | HTTP | Quando | details |
|--------|------|--------|---------|
| `DISCOUNT_EXCEEDS_LIMIT` | 403 | Desconto > alçada (informativo: proposta vai para aprovação, OU bloqueio em updateDiscount de terceiro) | `{ requestedDiscount, userLimit, approvalRequired }` |
| `INVALID_STATUS_TRANSITION` | 400 | Transição fora da matriz de WORKFLOWS §4 | `{ from, to, allowed[] }` |
| `LOSS_REASON_REQUIRED` | 400 | status=perdido sem reasonLost | — |
| `INVALID_LOSS_REASON` | 400 | reasonLost fora do enum | `{ allowed[] }` |
| `PROPOSAL_PENDING_APPROVAL` | 409 | Tentativa de enviar proposta pending | — |
| `PROPOSAL_ALREADY_CLOSED` | 409 | Mutação em proposta ganha/perdida (inclui reabrir desligado nas Regras, D-192) | `{ status }`; `reason: "lis_reconciled"` quando o ganho veio do LIS e por isso não reabre |
| `PROPOSAL_EDIT_NOT_ALLOWED` | 409 | `PATCH /proposals/:id/items` fora de `novo_contato`/`orcamento_enviado` (CRMLAB-12, D-134); `/items`, `/discount` e `/lis-reference` em proposta de origem `bitlab` (CRMLAB-57, D-195); `/send`, `/resend` e `/conversation` em proposta de origem `crm`, e `/resend`/`/conversation` em cartão ainda não enviado (CRMLAB-58, D-200/D-202) | `{ status }` · `{ status, reason: "bitlab_origin" }` · `{ status, reason: "crm_origin" \| "not_sent" }` |
| `PROPOSAL_ALREADY_SENT` | 409 | `POST /proposals/:id/send` em cartão já enviado, ou que outra pessoa está enviando neste momento (CRMLAB-58, D-200/D-201) | `{ reason: "sent" \| "in_progress" }` |
| `APPROVAL_NOT_ALLOWED` | 403 | Aprovador sem alçada suficiente | `{ discount, approverLimit }` |
| `EXAM_NOT_FOUND_OR_INACTIVE` | 400 | Item referencia exame inexistente/inativo | `{ examIds[] }` |
| `MANUAL_PROPOSAL_DISABLED` | 409 | `POST /proposals` com "Criar proposta manualmente no CRM" desligado em Regras (CRMLAB-56, D-193) | — |
| `SPREADSHEET_IMPORT_DISABLED` | 409 | `POST /lis-imports` com "Importação por planilha" desligada em Regras (`lisSource.spreadsheetImport`, padrão desligado — CRMLAB-53, D-189) | — |

## Conversas

| Código | HTTP | Quando |
|--------|------|--------|
| `CONVERSATION_ALREADY_ASSIGNED` | 409 | Atribuição simultânea — segunda tentativa perde. `details: { assignedTo, assignedToName }` |
| `CONVERSATION_ARCHIVED` | 409 | Reagir, mensagem automática ou de orçamento em conversa **encerrada** (`closed`). Mensagem/anexo do atendente **não** dá mais 409: reabre para quem envia (D-273). Nome mantido por compatibilidade (D-174); a mensagem é "Atendimento encerrado" |
| `MESSAGE_SEND_FAILED` | 502 | Canal externo (WhatsApp) falhou após retries. `details: { messageId }`; em `POST /conversations/whatsapp` (CRMLAB-50) também `conversationId` — a conversa fica criada e a tela a abre |
| `FIRST_CONTACT_LIMIT_REACHED` | 409 | CRMLAB-134 (D-306): mensagem de atendente que seria **primeiro contato** (conversa sem mensagem do paciente nem do laboratório) com o teto `firstContactLimit.perHour` da última hora já atingido, no WhatsApp por QR. Nada é gravado nem enviado. `details: { limit, retryAt }` (`retryAt` ISO UTC = quando abre a próxima vaga); em `POST /conversations/whatsapp` também `conversationId`. Não é 429 de propósito: o client repete 429 sozinho (D-288) |

## Canais — conexão WhatsApp por QR (Onda 7)

| Código | HTTP | Quando |
|--------|------|--------|
| `CHANNEL_QR_UNAVAILABLE` | 503 | `EVOLUTION_API_URL`, `EVOLUTION_API_KEY` ou `EVOLUTION_WEBHOOK_TOKEN` ausentes, ou o gateway falhou. Nas 4 rotas de `/settings/channels/whatsapp/*` (API_CONTRACTS.md §6.1) — nunca crash, nunca 500. **Exceção:** instância ausente no gateway (404 `does not exist`) **não** é este erro — `/qr` e `/status` devolvem `disconnected` (200) para a tela conseguir reconectar |
| `CHANNEL_SESSION_STALE` | 503 | `POST /settings/channels/whatsapp/disconnect` quando o gateway responde 500 `Connection Closed` ao logout. A sessão Baileys morreu (celular deslogou, 401) mas o Evolution ainda persiste `connectionStatus: "open"`: não há socket para deslogar e `/instance/delete` recusa com 400 enquanto o registro disser `open`. Só reiniciar o **container** do Evolution reavalia o registro — `/instance/restart` não basta. Distinto de `CHANNEL_QR_UNAVAILABLE` porque o gateway está no ar e configurado; mandar o admin conferir a configuração seria mandá-lo para o lugar errado |

## Canais — WhatsApp Cloud API (CRMLAB-135, D-308..D-310)

| Código | HTTP | Quando |
|--------|------|--------|
| `CHANNEL_CLOUD_API_NOT_CONFIGURED` | 409 | Canal WhatsApp em `connection_mode = 'cloud_api'` sem `phone_number_id`, `waba_id` ou token do laboratório (D-308): qualquer envio, `GET /whatsapp/templates` e `PUT /settings/channels/whatsapp/mode` para `cloud_api`. `details: { missing: ["phoneNumberId" \| "wabaId" \| "apiToken"] }` — nomes de campo, **nunca** valor. Onde o mock vale (fora de produção, ou com `WHATSAPP_CLOUD_API_MOCK=true`), não dispara |
| `CHANNEL_CLOUD_API_UNAVAILABLE` | 503 | Meta fora do ar, timeout ou recusa de credencial ao listar templates (`GET /whatsapp/templates`). Também a **instalação** sem `WHATSAPP_API_URL` em produção (sem `WHATSAPP_CLOUD_API_MOCK=true`, D-308 item 5): qualquer envio em `cloud_api` e `PUT /settings/channels/whatsapp/mode` para `cloud_api`, recusados **antes de gravar** (na Nova conversa, `details: { conversationId }`). Nunca 500. Falha do envio depois de gravar (Meta recusou, rede) continua `MESSAGE_SEND_FAILED` (502) |
| `WHATSAPP_WINDOW_CLOSED` | 409 | Texto livre ou anexo em conversa WhatsApp `cloud_api` cuja última mensagem do paciente tem 24 h ou mais, ou que nunca teve mensagem do paciente (D-310). Só template sai. `details: { conversationId, lastPatientMessageAt, windowClosedAt }` (datas ISO UTC ou `null`). Nada é gravado nem enviado. A tela usa `whatsappWindow` do `GET /conversations/:id` para trocar o Composer para "só template" antes de errar |

## Mídia — anexo e áudio (Onda 8 §4)

| Código | HTTP | Quando |
|--------|------|--------|
| `MEDIA_TOO_LARGE` | 413 | `POST /conversations/:id/attachments` com arquivo acima de 15 MiB (`details: { byteSize, max }`). Nunca grava mensagem. Também `POST /exams/import[/preview]` com CSV acima de 2 MiB (CRMLAB-23) e `POST /internal-chat/channels/:id/attachments` (CRMLAB-101) |

## Vendas — domínio LIS (Onda 9)

| Código | HTTP | Quando |
|--------|------|--------|
| `SALE_ATTENDANT_NOT_LINKED` | 403 | `POST /sales` por um login de `attendant` sem vínculo em `attendants` (`attendants.user_id = ctx.userId`) — o vínculo é manual, feito por manager/admin em `PATCH /attendants/:id` (API_CONTRACTS.md §11/§12) |

## Conciliação e sincronização com o LIS (CRMLAB-52, D-119/D-185)

Sem código novo: tudo é `CONFLICT` (409), e o motivo vem em `details.reason`.

| `details.reason` | Rota | Quando |
|------------------|------|--------|
| `lis_budget_number_taken` | `PATCH /proposals/:id/lis-reference` | Outra proposta do tenant já usa esse nº de orçamento do LIS (`details.proposalNumber`) |
| `lis_budgets_reconciled` | `POST /lis-imports/purge` | Há `lis_budgets` vinculados a propostas. Limpar apagaria a conciliação (`details.linkedCount`) |
| `lis_sync_running` | `POST /settings/lis-integration/sync` | Já há uma rodada em andamento para o tenant (agendador ou outro clique) |
| `lis_sync_not_configured` | `POST /settings/lis-integration/sync`, `POST /settings/lis-integration/requisitions/sync` | Sincronização desligada ou sem chave |
| `lis_requisitions_sync_running` | `POST /settings/lis-integration/requisitions/sync` | Já há uma rodada de requisições em andamento para o tenant (CRMLAB-200, D-338) |

Falha **do Bitlab** (chave recusada, timeout, resposta fora do contrato) **não** é erro HTTP do
CRM: o `POST .../sync` responde `200` com `status: "failed"` e `error.kind` (API_CONTRACTS.md
§10.3), porque é resultado a mostrar, não requisição malformada.

## Convênios e preço por convênio (Onda 7)

Sem código novo além do acima: `/insurances` e `/exams/:id/prices` reusam o catálogo geral —
`NOT_FOUND` (convênio/exame de outro tenant), `CONFLICT` (nome de convênio duplicado),
`VALIDATION_ERROR` (`details.fields`, ver API_CONTRACTS.md §4/§8) e `FORBIDDEN`
(`details.requiredRoles`).

## Visitação Médica (CRMLAB-86, D-255)

| Código | HTTP | Quando |
|--------|------|--------|
| `DOCTOR_CRM_ALREADY_EXISTS` | 409 | `POST /doctors` ou `PATCH /doctors/:id` com conselho + número + UF já usados por outro médico do laboratório, **ativo ou inativo** (índice único parcial `uq_doctors_tenant_crm`, com o conselho desde D-344). `details: { council, crm, crmUf, existingDoctor: { id, name, isActive } }` — a tela diz quem é e, se estiver inativo, que o caminho é reativar. Código próprio (e não `CONFLICT`) para o formulário marcar o campo CRM sem olhar a mensagem |
| `DOCTOR_SPECIALTY_ALREADY_EXISTS` | 409 | `POST /doctors/specialties` ou `PATCH /doctors/specialties/:id` com nome que, sem acento, caixa e espaço repetido, já existe na lista do laboratório (ativa ou inativa — índice `uq_doctor_specialties_tenant_name`). `details: { existingSpecialty: { id, name, isActive } }` (CRMLAB-188, D-328) |
| `VISIT_ALREADY_CLOSED` | 409 | `PATCH /visits/:id`, `POST /visits/:id/reschedule`, `/cancel` ou `/not-received` em visita que não está mais `agendada` (CRMLAB-87, D-256). `details: { status }` — o status atual. Repetir o **mesmo** encerramento não dá erro (idempotente). Desde o CRMLAB-88 (D-258) vale também para check-in, check-out, `PATCH /visits/:id/report` e anexar/excluir anexo em visita `cancelada`/`nao_recebeu` |
| `VISIT_NOT_CHECKED_IN` | 409 | `POST /visits/:id/check-out` em visita `agendada` sem check-in (CRMLAB-88, D-258). `details: { status }` |
| `VISIT_ALREADY_CHECKED_IN` | 409 | `POST /visits/:id/reschedule` em visita que já teve check-in: a data prevista não muda mais (CRMLAB-88, D-258). `details: { checkInAt }` |

## Sistema

| Código | HTTP | Quando |
|--------|------|--------|
| `RATE_LIMIT_EXCEEDED` | 429 | Limite de requisições — `details: { retryAfter }` |
| `SERVICE_UNAVAILABLE` | 503 | Redis indisponível em runtime, numa rota **pública** que depende dele (`/auth/login`, `/auth/refresh`, `/auth/forgot-password` — CRMLAB-39, `/webhooks/*` — D-139). Rota autenticada NUNCA devolve este código: degrada fail-open (o JWT já protege) em vez de travar toda a API |
| `INTERNAL_ERROR` | 500 | Erro não tratado (logar com correlationId; NUNCA vazar stack) |

---

## Tratamento no Frontend

```typescript
// api/error-handler.ts — ÚNICO lugar de tratamento genérico
switch (error.code) {
  case 'TOKEN_EXPIRED':        return refreshAndRetry(request);
  case 'REFRESH_TOKEN_INVALID': return redirectToLogin();
  case 'PASSWORD_CHANGE_REQUIRED': return redirectToChangePassword(); // CRMLAB-186
  case 'RATE_LIMIT_EXCEEDED':  return toastRetry(error.details.retryAfter);
  case 'VALIDATION_ERROR':     return mapFieldErrors(error.details.fields);
  //                             (+ mensagem geral para as chaves que a tela não renderiza)
  default:                     return toast(error.message);
}
// Casos específicos (ex.: DISCOUNT_EXCEEDS_LIMIT no form de orçamento)
// são tratados no componente, por código.
```

---

## Adicionando um Código Novo

1. Adicionar linha na tabela correspondente NESTE arquivo
2. Implementar no backend (exceção tipada)
3. Tratar no frontend se exigir UX específica
4. Mesmo PR para os 3 passos
