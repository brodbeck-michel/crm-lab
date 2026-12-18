# 🤝 Contrato Frontend ↔ Backend

Resumo executivo da integração. Detalhes de shapes em `docs/api/API_CONTRACTS.md`; este arquivo define as REGRAS do contrato.

---

## Princípios

1. **O shape documentado é lei.** Frontend e backend implementam exatamente `API_CONTRACTS.md`. Divergência = bug de quem divergiu do doc.
2. **Tipos compartilhados** em `shared/types/` espelham os contratos — mudança de shape quebra compilação dos dois lados (proposital).
3. **Backward compatible por padrão:** campo novo em response é sempre opcional até ambos os lados suportarem; campo removido passa por deprecação (1 onda de aviso).
4. **A UI esconde, o servidor recusa:** toda permissão verificada nos dois lados. O frontend NUNCA é a única barreira.
5. **Frontend nunca envia valores derivados** (`totalPrice`, contagens, somas) — o backend calcula e é a fonte da verdade.

---

## Autenticação

**CRMLAB-32** — o refresh (7d) deixou de viajar pelo corpo/JS: vive só no cookie
httpOnly `crm_refresh` (`Set-Cookie`, `Secure` em produção, `SameSite=Strict`,
`Path=/` — ampliado de `/api/v1/auth` pelo CRMLAB-33, D-151, porque o
handshake de `/ws` também precisa dele; `PATCH /users/me/password` se
beneficia do mesmo alargamento). O access token
(15min) continua no corpo, mas o frontend guarda ele SÓ EM MEMÓRIA (Zustand
sem `persist` para `tokens`) — `localStorage` não guarda token nenhum.

```
1. POST /auth/login → { accessToken (15min), user, tenant (com theme) } + Set-Cookie crm_refresh
2. Toda request: Authorization: Bearer <accessToken>
3. Carga de página: POST /auth/refresh (cookie vai sozinho) → access token novo
   (bootstrap — o access token não sobrevive a um reload)
4. 401 TOKEN_EXPIRED → POST /auth/refresh → retry transparente (interceptor)
5. 401 REFRESH_TOKEN_INVALID → limpar sessão → /login
6. POST /auth/refresh exige header X-Requested-With: crm-lab (proteção CSRF
   extra — SameSite=Strict + Path já reduzem o risco, mas um form cross-site
   não consegue setar header custom)
7. POST /auth/logout limpa o cookie (Max-Age=0) além de revogar a família
8. 429 RATE_LIMIT_EXCEEDED (CRMLAB-122, D-288) → o client espera `Retry-After`
   (fallback `RateLimit-Reset`, + até 1 s de jitter), segura as outras
   requisições da aba até lá e repete: 3 tentativas por requisição, 6 no
   /auth/refresh. 429 NUNCA limpa a sessão — nem no refresh. Login não repete
   (o 429 dele é lockout por IP)
```

`RefreshRequest.refreshToken` no corpo é fallback DEPRECIADO de transição
(clientes que ainda não migraram para o cookie) — remoção prevista para
2026-10-04. O caminho normal e o único suportado pelo frontend atual é o
cookie.

O tema vem no login — o frontend NÃO faz request extra de tema no bootstrap.

NÃO ligar `credentials: true` no CORS geral do backend: nginx serve SPA e API
no mesmo origin em produção/homologação, então o cookie viaja sozinho sem
precisar de CORS com credenciais.

---

## Paginação (padrão único)

```
Request:  ?page=1&limit=20&sortBy=createdAt&order=desc
Response: { data: [...], pagination: { page, limit, total, totalPages } }
```

---

## Datas e Dinheiro

- **Datas:** sempre ISO 8601 UTC no fio (`2026-08-23T14:30:00Z`); formatação pt-BR é responsabilidade do frontend (`DateDisplay`)
- **Dinheiro:** número decimal no fio (`179.80`); formatação (`R$ 179,80`) é do frontend (`MoneyDisplay`); backend NUNCA envia string formatada

---

## Real-time (WebSocket)

```
Conexão: wss://host/ws — SEM token na URL (CRMLAB-33/D-151)
Autenticação: cookie httpOnly crm_refresh (CRMLAB-32) — mesmo origin, vai sozinho no handshake
Servidor coloca socket na room do tenantId (do cookie verificado — nunca do cliente)
```

**Origin obrigatório e verificado.** WebSocket não segue a Same-Origin Policy do jeito que
`fetch`/XHR seguem — o browser manda o cookie no handshake mesmo que a página que abriu a conexão
esteja em outro domínio (WebSocket CSRF). O servidor recusa (destroi o socket, sem completar o
handshake) qualquer upgrade cujo header `Origin` não esteja em `env.corsOrigins`.

**Cookie ausente/inválido/expirado no handshake:** o servidor completa o handshake (101) e fecha
IMEDIATAMENTE com o código `WS_CLOSE_UNAUTHORIZED` (4401, `@crm-lab/shared`) — um 4xx cru não
seria observável pelo `WebSocket` do browser (`onclose` viria com código genérico 1006). O
cliente, ao ver esse código em `onclose`, chama `refreshAccessToken()` (renova o cookie) antes de
tentar reconectar.

**Heartbeat:** o servidor faz ping a cada 30s e termina (`terminate()`) quem não respondeu pong
até o próximo ciclo — limpa sockets mortos (aba fechada sem `close` limpo, rede caiu). Limite de
5 sockets simultâneos por usuário: o 6º fecha o mais antigo.

**Reconexão do cliente:** backoff exponencial com teto (1s → 30s); desiste após um número máximo
de tentativas seguidas e avisa por toast; pausa (não conta tentativa) quando a aba fica oculta por
mais de alguns minutos, reconectando na hora quando ela volta a ficar visível.

| Evento | Payload | Reação do frontend |
|--------|---------|--------------------|
| `conversation.new_message` | `{ conversationId, messageId, fromTeam? }` | invalidate `['conversations']` + `['conversation', id]`. `fromTeam: true` só quando a mensagem é de pessoa do laboratório (CRM ou celular; CRMLAB-217, D-348) — aí também `['proposals']` (menos as listas por conversa e a de sem conversa) + `['proposal']` |
| `conversation.message_updated` | `{ conversationId, messageId }` | reação, edição ou apagamento de uma mensagem que já existia (CRMLAB-66, D-223; também a autora editando/apagando pelo CRM, D-280) — invalidate `['conversations']` + `['conversation', id]`. **Não** conta como mensagem nova (sem aviso/som/badge). Também `['proposals']` + `['proposal']`, como acima (D-348: apagada deixa de contar) |
| `message.status_updated` | `{ conversationId, messageId, status }` | tique da mensagem subiu (CRMLAB-67, D-225) — invalidate **só** `['conversation', id]` (a lista não muda; não é mensagem nova). Com `status` `failed` ou `pending` (nova tentativa), também `['proposals']` + `['proposal']` (D-348) |
| `conversation.presence` | `{ conversationId, presence, lastSeenAt }` | presença do paciente (D-226) — **exceção à regra abaixo**: nada é gravado, o valor vai no payload e o frontend guarda num store em memória (`presence.store.ts`) com validade (`typing`/`recording` 10 s, `online` 5 min); **sem** invalidate |
| `proposal.created` | `{ proposalId }` | proposta nasceu sem ninguém clicar — hoje só a origem `bitlab`, na ingestão do orçamento (CRMLAB-57, D-196), depois do commit — invalidate `['proposals']` |
| `proposal.status_changed` | `{ proposalId, status }` | invalidate `['proposals']` + `['proposal', id]` |
| `proposal.updated` | `{ proposalId }` | itens/desconto/médico solicitante mudaram (CRMLAB-12, D-134) — invalidate `['proposals']` + `['proposal', id]` |
| `approval.requested` | `{ proposalId }` | invalida pendentes (contador de Decisões + aviso ao gestor, D-318) |
| `internal_chat.message_updated` | `{ channelId, messageId }` | a autora editou ou apagou para todos uma mensagem do chat interno (CRMLAB-117, D-282) — invalidate `['internal-chat', 'channels']` + `['internal-chat', 'messages', channelId]` (a mesma reação de `internal_chat.new_message`). **Não** conta como mensagem nova (sem aviso) |
| `internal_chat.channel_read` | `{ channelId, userId, readUpTo, lastReadAt }` | `userId` leu o canal e passou de mensagem de outra pessoa (CRMLAB-123, D-301) — o ✓✓ de quem escreveu pode ter virado. DM: só para o outro participante; canal: tenant inteiro. **Nenhuma invalidação** (exceção, como `conversation.presence`): o payload vai para `useInternalChatReadsStore` e a tela junta ao `readState` do último GET (`mergeReadState`) — refazer o GET em todas as abas a cada leitura traria de volta os 429 do CRMLAB-122. Não é mensagem nova (sem aviso/badge) |
| `approval.decided` | `{ proposalId, decision }` | toast + invalidate `['proposal', id]` |
| `proposal.stale_alert` | `{ proposalId, hours }` | só para o responsável do cartão (ou, sem responsável, gestores/admins): cartão parado em "Novo orçamento" há `hours` h (CRMLAB-59, D-207), uma vez por entrada na coluna — toast de atenção + invalidate `['proposals']` |
| `proposal.reminder_due` | `{ proposalId, reminderId, dueDate }` | só para a responsável (ou, sem responsável ativa, gestores/admins): o lembrete de contato venceu (CRMLAB-102, D-272), uma vez por lembrete — toast de atenção + invalidate `['proposals']` e `['proposal', id]` |
| `user.presence_changed` | `{ userId }` | status de uma pessoa da equipe pode ter mudado (CRMLAB-120, D-286): abriu a primeira aba, ficou offline (20 s depois de fechar a última), trocou o status ou ficou parada/voltou — invalidate `['users', 'presence']`. Para o tenant inteiro |

**Aba escondida e lote (CRMLAB-122, D-288):** com a aba em segundo plano o evento só MARCA as
queries (`refetchType: 'none'`); o refetch acontece uma vez, quando a aba volta a ficar visível.
Exceção: a lista do aviso de mensagem nova (`['conversations', ALERTS_QUERY]`) e
`['internal-chat', 'channels']` continuam vivas na aba eleita por `lib/tab-presence.ts` (nenhuma
aba do CRM visível → só a mais antiga). Com a aba visível, as invalidações que chegam em 500 ms
viram uma só. Em `conversation.new_message` o contador `['conversations', 'unread-count']` fica
fora da invalidação do escopo e é refeito uma vez, depois do detalhe. A lista de colegas
(`['conversation-assignees']`) saiu do escopo `conversations`.

**Regra:** eventos WS são NOTIFICAÇÃO, não transporte de dados — o cliente refaz fetch (invalidateQueries). Payloads carregam só IDs. Única exceção: `conversation.presence` (D-226), porque presença não existe no banco. Ao reconectar, invalidar queries ativas (pode ter perdido eventos).

---

## Erros

- Formato e códigos: `docs/api/API_ERRORS.md`
- Frontend trata por `code`, nunca por `message`
- `NOT_FOUND` para recurso de outro tenant (não `FORBIDDEN` — não vazar existência)

---

## Checklist para Mudança de Contrato

- [ ] `API_CONTRACTS.md` atualizado
- [ ] `shared/types/` atualizado
- [ ] Backend implementa
- [ ] Frontend consome
- [ ] Testes de integração cobrem o novo shape
- [ ] Tudo no mesmo PR (ou PRs encadeados na mesma onda)
