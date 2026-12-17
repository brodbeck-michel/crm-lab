# 📺 Páginas do Frontend

Especificação das telas: rota, layout, componentes, dados consumidos e permissões. O Agent-UI implementa exatamente estas telas.

---

## Mapa de Rotas

```
/login                        → Login (público)
/digitalizar                  → Digitalizar pelo celular (público; dispositivo pareado, sem login — CRMLAB-184)
/change-password              → Troca obrigatória de senha provisória (logado com mustChangePassword — CRMLAB-186)
/                             → redirect por perfil (atendente → /attendance)
/attendance                   → Atendimento (inbox 3 colunas)
/contacts                     → Busca de Contatos (antiga /patients redireciona, D-294)
/contacts/:id                 → Ficha do Contato (antiga /patients/:id redireciona)
/scans                        → Digitalizações (fila das fotos do celular — CRMLAB-184, §24a)
/budget/new?conversationId=   → Novo Orçamento
/proposals                    → Pipeline de Propostas
/catalog                      → Catálogo de Exames        (aba "Exames" de Cadastros — CRMLAB-143)
/analytics                    → Conversão
/internal-chat                → Chat Interno
/quick-replies                → Respostas rápidas         (aba de Cadastros — CRMLAB-143)
/decisions                    → Decisões (aprovações)    (gestor+)
/results                      → Resultados (LIS)          (gestor+)
/reconciliation               → Conferência (LIS)         (gestor+)
/active-search                → Busca Ativa (LIS)         (atendente · gestor · admin — CRMLAB-207)
/sales                        → Vendas                    (atendente vê só as próprias)
/visitation/agenda            → Agenda (Visitação Médica)  (todos os papéis de tenant — CRMLAB-87)
/visitation/doctors           → Médicos (Visitação Médica) (todos os papéis de tenant — CRMLAB-86)
/settings/channels            → Canais & Equipe          (admin; gestor lê)
/settings/operation           → Gestão da Operação        (gestor+)
/settings/insurances          → Convênios                 (gestor+)
/settings/attendants          → Atendentes (LIS)           (gestor+)
/settings/visit-purposes      → Finalidades de visita     (gestor+; aba de Cadastros — CRMLAB-190)
/settings/rules               → Regras                    (todos veem; gestor/admin editam — CRMLAB-56)
/settings/commissions         → redireciona para /settings/rules#comissoes (CRMLAB-56)
/settings/lis-integration     → Integração LIS            (gestor lê e sincroniza; admin edita — CRMLAB-52)
/settings/registers           → Cadastros: redireciona para a primeira aba do perfil (CRMLAB-143)
/settings/account             → Minha Conta               (todos os papéis de tenant; menu do usuário)
/settings/users               → Usuários & Permissões     (admin)
/settings/theme               → Personalização            (admin)
/platform/tenants             → Laboratórios Clientes     (operador plataforma)
/platform/billing             → Assinaturas & Uso         (operador plataforma)
```

**Guard de rotas:** cada rota declara `requiredRoles`; usuário sem permissão → redirect + toast. O servidor TAMBÉM valida (a UI esconde, o servidor recusa).

### Papéis por rota (implementado em `src/routes/route-config.ts`)

**Grupos do trilho (accordion, CRMLAB-4; D-129; enxugado no CRMLAB-143, D-315):** itens sem grupo
ficam soltos no topo — Atendimento, Chat Interno, Propostas, Vendas e Contatos, nessa ordem (Decisões, gestor+, foi para o grupo Gestão no CRMLAB-150, D-321); os grupos aparecem
depois, na ordem Visitação Médica → Gestão → Configurações. O grupo "Comunicação" deixou de
existir. Grupo sem nenhum item visível para o perfil não aparece. **Fechados por padrão**, exceto
o grupo da tela atual; quando o usuário abre ou fecha um grupo, a escolha persiste em localStorage
por usuário e passa a valer no lugar do padrão. Grupo **Gestão** (gestor+): Decisões, Resultados, Busca
Ativa, Gestão da Operação; fechado, o cabeçalho dele mostra a soma das decisões pendentes (D-321).

**Cadastros (CRMLAB-143, D-315):** um item só no grupo Configurações (`/settings/registers`) para
cinco telas, mostradas como abas (`SegmentedControl` `size="md"`, sem esticar) **acima do título
da tela, dentro do contêiner dela** (`PageTabsContext` → `PageHeader`/`PageTabs`), nesta ordem: Usuários
(`/settings/users`), Exames (`/catalog`), Respostas rápidas (`/quick-replies`), Atendentes
(`/settings/attendants`), Convênios (`/settings/insurances`) e **Finalidades**
(`/settings/visit-purposes`, CRMLAB-190 — finalidades da visita médica). Cada aba é a tela que já existia,
**no mesmo endereço** e com os mesmos `requiredRoles` — o perfil só vê as abas que pode abrir
(atendente: Exames e Respostas rápidas; gestor: + Atendentes, Convênios e Finalidades; admin: todas).
`/settings/registers` redireciona para a primeira aba visível. O item "Cadastros" fica ativo no
trilho em qualquer uma das abas (`activePaths`).

**Fora do trilho desde o CRMLAB-143:** "Minha Conta" (abre pelo menu do usuário, no rodapé da
Sidebar, item "Minha conta"), "Conversão", "Decisões" e "Conferência" (escondidas do menu por
enquanto; as rotas e as telas continuam existindo e abrem pelo endereço).

**Catálogo de Exames:** o filtro Exames | Pacotes é um `SegmentedControl` compacto (não estica),
na mesma linha da busca — as abas de Cadastros, acima, são a navegação principal.

| Rota | `requiredRoles` | No trilho da Sidebar | Grupo |
|------|-----------------|----------------------|-------|
| `/login` | — (público) | não | — |
| `/digitalizar` (CRMLAB-184, D-327) | — (público; credencial do dispositivo, §24) | não | — |
| `/change-password` (CRMLAB-186) | attendant · representative · manager · admin, **só** com `user.mustChangePassword` | não | — |
| `/` | qualquer sessão → redirect por perfil | não | — |
| `/attendance` | attendant · representative · manager · admin | sim | solto |
| `/contacts` | attendant · representative · manager · admin | sim | solto |
| `/contacts/:id` | attendant · representative · manager · admin | não | — |
| `/scans` (rótulo "Digitalizações", CRMLAB-184, §24a) | attendant · representative · manager · admin | sim (logo abaixo de Contatos) | solto |
| `/active-search` (rótulo "Busca Ativa", CRMLAB-207, D-343) | attendant · manager · admin | sim (logo abaixo de Digitalizações) | solto |
| `/budget/new` | attendant · representative · manager · admin | não | — |
| `/proposals` | attendant · representative · manager · admin | sim | solto |
| `/catalog` (aba "Exames" de Cadastros) | attendant · representative · manager · admin | não (aba) | — |
| `/analytics` | attendant · representative · manager · admin | não (CRMLAB-143) | — |
| `/internal-chat` | attendant · representative · manager · admin | sim | solto |
| `/quick-replies` (aba de Cadastros) | attendant · representative · manager · admin | não (aba) | — |
| `/decisions` | manager · admin | não (CRMLAB-143) | — |
| `/results` | manager · admin | sim | Gestão |
| `/reconciliation` | manager · admin | não (CRMLAB-143) | — |
| `/sales` | attendant · representative · manager · admin | sim | solto |
| `/visitation/agenda` (rótulo "Agenda", CRMLAB-87) | representative · manager · admin (D-329) | sim | Visitação Médica |
| `/visitation/doctors` (rótulo "Médicos", CRMLAB-86) | representative · manager · admin (D-329) | sim | Visitação Médica |
| `/visitation/doctors/:id` (ficha, CRMLAB-89) | representative · manager · admin (D-329) | não | — |
| `/visitation/portfolios` (rótulo "Carteiras", CRMLAB-189) | manager · admin | sim | Visitação Médica |
| `/settings/channels` | manager · admin | sim | Configurações |
| `/settings/operation` | manager · admin | sim | Gestão |
| `/settings/insurances` (aba de Cadastros) | manager · admin | não (aba) | — |
| `/settings/attendants` (aba de Cadastros) | manager · admin | não (aba) | — |
| `/settings/visit-purposes` (aba "Finalidades" de Cadastros, CRMLAB-190) | manager · admin | não (aba) | — |
| `/settings/rules` (CRMLAB-56) | attendant · representative · manager · admin | sim | Configurações |
| `/settings/commissions` → redirect `/settings/rules#comissoes` | manager · admin | não | — |
| `/settings/lis-integration` (CRMLAB-52) | manager · admin | sim | Configurações |
| `/settings/registers` (rótulo "Cadastros", CRMLAB-143) | attendant · representative · manager · admin | sim | Configurações |
| `/settings/account` | attendant · representative · manager · admin | não (menu do usuário) | — |
| `/settings/users` (aba de Cadastros) | admin | não (aba) | — |
| `/settings/theme` | admin | sim | Configurações |
| `/platform/tenants` | platform_operator | sim | solto (console) |
| `/platform/billing` | platform_operator | sim | solto (console) |

Duas leituras registradas aqui porque o doc original não as fixava:

1. **`platform_operator` não entra em nenhuma rota de tenant.** §11 diz "sem acesso: conversas,
   pacientes, canais internos de labs (requisito, não configuração)" — a interpretação mais
   restritiva é o operador ficar restrito a `/platform/*`. Simetricamente, papel de tenant não
   entra em `/platform/*`.
2. **Redirect de `/` por perfil:** `attendant → /attendance` (fixado no doc);
   `representative → /visitation/agenda` (D-329); `manager` e `admin → /proposals`; `platform_operator → /platform/tenants`.
   Fonte única: `ROLE_HOME` em `src/routes/route-config.ts`.

---

## 1. Login (`/login`)

- Campos: email, senha (pílula, ver DESIGN_TOKENS)
- `POST /auth/login` → armazena tokens → aplica tema do response → redirect por role
- Erro: mensagem genérica "credenciais inválidas"

---

## 2. Atendimento (`/attendance`) — TELA PRINCIPAL

**Layout:** Inbox 3 colunas (336px | flex min 440px | 316px recolhível). Sidebar recolhe automaticamente (72px) nesta tela para atendentes.

### Coluna 1 — Lista de conversas
- **Nova conversa (CRMLAB-50, D-175):** botão "+" no topo da coluna, com tooltip "Nova
  conversa" (padrão WhatsApp Web). Atalho **Ctrl+Alt+N**. Abre o modal `NewConversationModal`
  (local da tela): telefone (validado na hora por `normalizeBrazilianPhone` — DDD + número) e a
  primeira mensagem. Nota fixa de **primeiro contato** (CRMLAB-134, D-305,
  `data-testid="first-contact-notice"`): pedir que o paciente escreva primeiro quando der.
  `FIRST_CONTACT_LIMIT_REACHED` (D-306) aparece dentro do modal (`role="alert"`, com o teto e a hora
  da próxima vaga) e o modal fica aberto; a conversa criada sem mensagem entra na lista.
  [Enviar] chama `POST /conversations/whatsapp`; no sucesso o modal fecha e a
  conversa (nova ou reaproveitada) fica **aberta e selecionada**. Telefone já em atendimento com
  outra pessoa (`CONVERSATION_ALREADY_ASSIGNED`) → erro dentro do modal com o nome dela. Canal
  fora do ar (`MESSAGE_SEND_FAILED`) → o modal fecha, a conversa abre mesmo assim (a mensagem
  aparece como falha) e um toast explica que o WhatsApp não enviou. Na API oficial
  (CRMLAB-137/138): `WHATSAPP_WINDOW_CLOSED` (primeiro contato só por modelo),
  `CHANNEL_CLOUD_API_NOT_CONFIGURED` e `CHANNEL_CLOUD_API_UNAVAILABLE` aparecem dentro do modal, que
  fica aberto; a lista é relida
- Filtros em chips: "Minhas N" (accent sólido), "Não atribuídas N" (cinza)
- Chip **"Encerradas"** (CRMLAB-48, D-174), sem número: lista `?status=closed` (o atendente vê só
  as dele, pelo recorte do servidor). Ligado, os números de "Minhas"/"Não atribuídas" continuam os
  das **ativas** — vêm da mesma query da fila, que segue rodando. Clicar de novo volta à fila
- **Alerta de tempo de resposta (CRMLAB-84, D-254)** — só com `responseAlert.enabled` nas Regras.
  A tela lê `GET /settings/business-calendar` (§6e da API; todo perfil) e, a cada 30 s no relógio
  local, calcula para cada conversa ativa os minutos **úteis** desde `awaitingReplySince`
  (`responseAlertMinutes`, `@crm-lab/shared`: expediente, sem feriados). A partir de
  `responseAlert.minutes`, o item fica com fundo `--color-chat-alert-bg`, faixa vermelha à esquerda
  (`--color-chat-alert`) e um relógio com **"há 23 min"** no lugar do "aguardando N". Some quando a
  atendente responde (o WS refaz a lista). Encerradas nunca. Todas as atendentes veem
- **Sem chip "Aguardando resposta"** (CRMLAB-119, D-283, revê o item 7 da D-254): o Michel
  preferiu deixar o alerta só no destaque vermelho de cada item; não há filtro de quem espera
- **Sem chip "Não lidas"** (CRMLAB-68, D-229 item 5): o Michel preferiu só Minhas / Não
  atribuídas / Encerradas — o número de não lidas no item e no título da aba já avisam. A API
  mantém `?unread=true` e `counts.unread`
- Busca (pílula): contato, telefone ou exame
- **Busca nas mensagens (CRMLAB-68, D-228):** com 2+ caracteres a coluna também consulta
  `GET /conversations/search/messages?q=&limit=20` e mostra o bloco **"Mensagens"** (entre a fila
  e "Contatos"): nome do contato, data e o trecho com o termo em destaque (sem acento e sem
  caixa). Clicar abre a conversa **rolada até a mensagem**, com destaque, carregando a janela em
  volta dela (`around`, D-230) — mesmo que seja antiga. Mensagem apagada nunca aparece
- **Marcar como não lida (D-229):** clique direito no item ou o botão "⋯" abre o menu com
  "Marcar como não lida" (só com `unreadCount === 0`) → `POST /conversations/:id/unread`. A
  conversa volta com a bolinha e só zera quando for aberta de novo. Se era a conversa aberta, o
  painel fecha
- **A mesma busca também procura PACIENTE** (D-079): com 2+ caracteres a coluna consulta
  `GET /patients?search=&limit=5` e mostra um bloco "Contatos" abaixo da fila; cada linha leva
  a `/contacts/:id`. Sem termo digitado o bloco não existe. É o consumidor de `GET /patients`
  e a busca que API_CONTRACTS §2c chama de "a busca do inbox". A lista já vem recortada por
  papel pelo servidor (D-060): o atendente só recebe paciente que ele poderia abrir
- `ConversationItem` (ver COMPONENTS): avatar iniciais, nome, hora (sálvia-700 se não lidas), prévia truncada 1 linha, badge contagem, chips de status
- **Fixar (Onda 8 §2.3):** alfinete à direita de cada item — `POST/DELETE /conversations/:id/pin`.
  O pin é **pessoal**: fixadas vêm primeiro na SUA lista e nada muda para as colegas. Os chips
  não mudam de número (fixar organiza, não filtra)
- Dados: `GET /conversations` + WS `conversation.new_message` (refetch)

### Coluna 2 — Conversa
- Header: nome, telefone, botões [🔍 Buscar] [Transferir ▾] [Novo Orçamento] [Encerrar] [Contexto] [× Fechar]
- **Presença do paciente (CRMLAB-67, D-226):** abaixo do nome, no lugar do telefone enquanto
  houver: "digitando…", "gravando áudio…", "online" ou "visto por último hoje às 14:32" /
  "ontem às 14:32" / "dd/mm às 14:32" (sem `lastSeenAt` — paciente esconde — mostra só o telefone).
  Vem do WS `conversation.presence` via `usePresenceStore`; "digitando…" some sozinho em 10 s.
  Ao abrir a conversa a tela chama `POST /conversations/:id/presence { presence: 'paused' }`
  (assina a presença); enquanto a atendente digita, `composing` no máximo a cada 4 s (D-227)
- **Tiques e "Tentar de novo" (D-225/D-227):** balão enviado mostra 🕓/✓/✓✓/✓✓ azul/⚠; o botão
  chama `POST /conversations/:id/messages/:messageId/retry`. O tique muda sozinho pelo WS
  `message.status_updated`
- **Editar e apagar para todos (CRMLAB-105, D-280):** no menu ⌄ do balão, **"Editar"** e
  **"Apagar para todos"** aparecem só para a **autora** (`senderId` = usuária logada), em mensagem
  enviada pelo CRM e já confirmada (✓), e só quando o canal deixa (`canEditMessages` do
  `GET /conversations/:id` — Cloud API = não). Editar: texto ou legenda de foto/vídeo, até 15 min;
  apagar: qualquer tipo, até 48 h (regra única `messageAuthorActionBlock` do shared). Fora do
  prazo o item some. "Editar" vira uma caixa no próprio balão (Enter salva, Shift+Enter quebra
  linha, Esc cancela; vazio não salva) → `PATCH /conversations/:id/messages/:messageId`.
  "Apagar para todos" pede `confirm("Apagar para todos?")` → `DELETE` no mesmo caminho. Gateway
  recusou: toast "Não foi possível editar/apagar a mensagem no WhatsApp. Nada foi alterado." (a
  caixa de edição continua aberta). As colegas veem "Editada"/"🚫 Mensagem apagada" pelo WS
  `conversation.message_updated`, igual ao que o paciente faz (D-220)
- **Busca dentro da conversa (CRMLAB-68, D-228/D-230):** a lupa abre uma barra abaixo do
  cabeçalho (`ConversationSearch`) com o campo, "N de M" e as setas ↑ (ocorrência mais antiga) e
  ↓ (mais nova); Enter = ↑, Esc fecha. Abaixo, a lista dos resultados (data + trecho com
  destaque). Clicar num resultado ou navegar pelas setas rola até a mensagem e acende o
  destaque; se ela ainda não está carregada, a conversa reabre na janela em volta dela
  (`around`). `GET /conversations/:id/messages?q=&limit=100`
- **Janela no meio da conversa (D-230):** aberta por uma busca, a conversa mostra só a janela em
  volta da mensagem. Perto do fim ela carrega as mais novas (`after=cursors.after`) sem descer
  sozinha; o botão ↓ fica visível e, com mais novas ainda não carregadas, volta para o fim da
  conversa. Enviar também volta para o fim. A faixa de não lidas não aparece quando a conversa
  é aberta por busca
- **[Encerrar]** (CRMLAB-48, D-174): `PATCH /conversations/:id { status: 'closed' }`. Substitui o
  antigo [Arquivar]. Habilitado só para a **dona**, gestor e admin (o backend valida de novo) e
  só em conversa `active`. Sucesso: toast "Atendimento encerrado.", limpa a seleção e invalida a
  lista — a conversa some de "Minhas"/"Não atribuídas" e os counts acompanham. O chip
  "Encerradas" lista as encerradas de **todas** as atendentes (D-273). Conversa encerrada
  aberta por ele mostra o composer **liberado** com o aviso "Ao enviar, a conversa será reaberta
  e passará para você."; enviar reabre para quem enviou e as listas são refeitas (ela sai de
  Encerradas e entra em "Minhas"). Ela também volta para a fila sozinha quando o paciente
  escreve (na "Não atribuídas", sem dona)
- **[Transferir ▾] abre menu** (Onda 8 §2.1) com as colegas que podem receber
  (`GET /conversations/assignees`) e "Devolver para a fila". O rótulo é "Atribuir" enquanto a
  conversa está livre. Quem já é dona não aparece na lista. Os dois caminhos são o mesmo
  `PATCH /conversations/:id` — alçada e mensagem de sistema são do backend
- **[× Fechar]** (CRMLAB-16, padrão WhatsApp Web): limpa a conversa selecionada
  (`selectedId = null`). A lista (coluna 1) permanece visível — não há colapso/responsividade
  aqui, só desktop. Sem conversa selecionada, a coluna 2 mostra o estado vazio "Selecione uma
  conversa" (`EmptyState`, já existente) em vez de ficar em branco
- Bolhas: recebida / enviada / evento de sistema (3 tipos, máx. 62% largura). Anexo de imagem
  (CRMLAB-15) renderiza como thumbnail; clique abre `ImageLightbox` em tela cheia (com ↓ que
  salva a imagem em Downloads, CRMLAB-26) — ver COMPONENTS.md `conversation/` e `shared/`
- **Setas entre as imagens (CRMLAB-64, D-244/D-245):** o lightbox é **um só, do painel**
  (`ConversationImageViewer`); o balão só pede para abrir. A lista são as imagens (`image`, não
  apagadas) **já carregadas** na conversa, em ordem cronológica e sem repetir — esquerda = mais
  antiga. ← → navegam, Esc fecha, sem dar a volta, nenhuma seta com uma imagem só; a troca zera
  o zoom. No topo "remetente · dd/mm/aaaa hh:mm", embaixo a legenda (quando o `content` não é só
  o nome do arquivo). O ↓ baixa a da tela. O lightbox guarda o **id** da mensagem aberta:
  mensagem nova pelo WebSocket ou histórico carregado não fecha nem pula; se a aberta for apagada,
  fecha. O blob do balão é reaproveitado e as vizinhas são pré-carregadas; o que ainda não chegou
  mostra "Carregando imagem…". Chegar na primeira carregada não busca histórico (fica para outro
  card). Figurinha ainda chega como `image` e entra na lista até o tipo `sticker` do CRMLAB-70
- **Visual WhatsApp Web (CRMLAB-81, D-251; substitui o "fundo branco" do CRMLAB-25):** coluna de
  conversas, cabeçalho do contato e Composer em **branco** (`--color-chat-panel`), com
  divisórias finas no tom do tema (`--color-chat-line`). A área rolável das mensagens fica num
  neutro claro puxado ao tema (`--color-chat-bg`, `mix(accent 4%, #f4f3ef)`), para os balões
  saltarem: recebida branca à esquerda, enviada no acento clareado à direita (detalhe em
  COMPONENTS.md › MessageBubble e DESIGN_TOKENS.md › Bolhas). Na lista, a conversa selecionada
  fica em `--color-chat-selected`, o hover em `--color-chat-hover` e o avatar em
  `--color-chat-avatar`. Tudo deriva de `--color-accent` (white-label), nada de
  `--color-bg/surface/text`
- Composer: input pílula + anexos + **emoji** + enviar. O emoji entra na posição do cursor
  (Onda 8 §2.2), grade fixa de 48, sem dependência nova
- **Modelo aprovado (CRMLAB-136, D-309):** na Cloud API, o aviso da janela de 24 h ganha "Enviar
  modelo" (em destaque com a janela fechada; secundário com ela aberta; desabilitado, com o motivo,
  sem modelo aprovado). Abre um modal: escolher o modelo, preencher cada `{{n}}` (o exemplo da Meta
  é o placeholder) e ver a prévia exata. Recusa do servidor mantém o modal com o que foi digitado.
  Mensagem por modelo leva o selo "Modelo" no balão. A Nova conversa, com modelos na lista, abre
  em "Modelo aprovado" (alternativa "Texto livre", com o aviso da janela no lugar do de primeiro
  contato)
- **Responder assume (CRMLAB-75, D-215):** enviar numa conversa de "Não atribuídas" a torna da
  pessoa (o backend faz o claim); a lista troca de chip pelo `conversation.new_message`, sem
  clique em "Assumir". Se outra pessoa assumiu no mesmo instante, o envio volta
  `CONVERSATION_ALREADY_ASSIGNED` (409): toast "Conversa já assumida por {assignedToName}", o
  texto volta ao Composer (o recado de voz fica na prévia) e a lista/conversa são reconsultadas
- **Anexos com prévia (CRMLAB-69, D-231..D-233)** — padrão WhatsApp Web:
  - Entradas: clipe → menu **"Fotos e vídeos"** / **"Documento"** (vários arquivos), **Ctrl+V** de
    print no campo da mensagem, e **arrastar** arquivo sobre a conversa (área "Solte o arquivo
    aqui"). Nenhuma delas envia na hora: todas abrem a prévia (`AttachmentPreview`)
  - A prévia cobre lista + composer **sem desmontá-los** (rolagem, faixa e rascunho ficam). Uma
    legenda por arquivo, miniaturas com remover e +, **Enviar** e **×**. **Esc** fecha a prévia e
    mantém "Respondendo a…". Trocar de conversa descarta a prévia
  - Tipo fora da allow-list, acima de 15 MB ou vazio: aviso no próprio arquivo, e ele não sobe
  - Enviar fecha a prévia e sobe **um arquivo por vez, na ordem** (`POST /conversations/:id/attachments`
    com `caption`); falha de um vira toast com o nome do arquivo e os outros seguem. Com resposta
    aberta, **só o primeiro** leva `quotedMessageId`. A conversa de destino é a do clique em Enviar
  - A faixa de não lidas sai ao clicar no clipe e ao enviar (D-239)
  - **Digitalizações (CRMLAB-184, D-327):** o menu do clipe ganha **"Digitalizações"** (ícone de câmera),
    abaixo de "Documento". Abre o seletor `ScanPicker` (modal): grade de miniaturas da fila
    (`GET /scans`, recarregado ao abrir; imagem por `contentUrl` com busca autenticada), cada uma com
    "há 12 min · Celular recepção", marcar várias, **lixeira** por foto (`DELETE /scans/:id`, com
    confirmação) e **Usar (n)**. Fila vazia: "Nenhuma foto. Tire pelo atalho Digitalizar no celular."
    Usar leva as fotos para a mesma prévia (`AttachmentPreview`) com legenda por foto; Enviar faz o
    `POST /conversations/:id/attachments` com `scanId` em vez do arquivo. Foto que outra pessoa usou
    antes (`NOT_FOUND scan_not_found`): toast "Essa foto já foi usada ou venceu" e as outras seguem
  - Vídeo sai para o WhatsApp como vídeo; a bolha de vídeo é do CRMLAB-70
- **Leitura padrão WhatsApp Web (CRMLAB-71, D-238/D-239):**
  - **Separador de data** (`DateSeparator`) entre mensagens de dias diferentes, no fuso do
    navegador: "Hoje", "Ontem", dia da semana por extenso de 2 a 6 dias atrás, `dd/mm/aaaa`
    daí para trás. Dia de calendário, não 24h (23h59 e 00h01 caem em dias diferentes)
  - **Faixa "N mensagens não lidas"** antes da primeira não lida, com N lido da **lista** no
    clique (o GET do detalhe zera o contador). A conversa abre **rolada na faixa**, não no fim.
    A faixa some ao trocar/fechar a conversa ou quando a atendente envia
  - **Botão ↓** (`aria-label="Ir para a última mensagem"`) no canto de baixo da lista quando ela
    está longe do fim. Mensagem nova com a atendente lendo mais acima **não move a tela** e soma
    num contador (`Badge`) no botão; clicar desce suave ao fim e zera. Perto do fim, mensagem nova
    desce sozinha; quem envia vai ao fim na hora
  - **Histórico sem botão:** chegar perto do topo carrega a página anterior sozinho
    (`GET /conversations/:id?before=<messageId>`, D-237), com "Carregando mensagens
    anteriores…" pequeno no topo, e a mensagem que estava na tela continua no lugar. No começo da
    conversa (`cursors.before: null`) nada mais é pedido. O antigo "Carregar mensagens
    anteriores" deixou de existir
- Dados: `GET /conversations/:id` (paginado por cursor, `useInfiniteQuery`),
  `POST /conversations/:id/messages`, `POST /conversations/:id/attachments`
- Ao abrir: `markAsRead`

### Aviso de mensagem nova (CRMLAB-72, D-240/D-241) — padrão WhatsApp Web
Vale em **todas as telas do laboratório** (hook `useNewMessageAlerts`, montado no `AppShell`),
não só aqui. O Console da Plataforma não avisa.
- **Quem é avisado:** conversa da fila da pessoa logada — atribuída a ela ou sem dona
  (`isInMyQueue`, o mesmo recorte do servidor para atendente). Conversa de outra atendente não
  avisa ninguém além dela, nem gestor. Só mensagem de **paciente** avisa (o sinal é o
  `unreadCount` subir); mensagem da equipe e evento de sistema não
- **Título da aba:** `"(N) <título>"`, N = conversas da fila com não lidas **+ canais/DMs do Chat
  interno com não lidas** (contagem única, CRMLAB-116/D-284); zerou, volta ao título original.
  Acompanha a leitura (abrir a conversa ou o canal invalida a query)
- **Notificação do navegador**, só com a aba **sem foco**: título = nome do paciente (sem nome,
  o telefone); corpo = **"Nova mensagem"** ou **"N novas mensagens"**. **Nunca o texto nem a
  mídia** (D-240, sem opção de ligar prévia). `tag` = id da conversa (a nova substitui a
  anterior). Clicar traz a aba para a frente e abre a conversa (`/attendance?conversationId=…`,
  lido a cada navegação, não só no mount)
- **Som** (tom sintético WebAudio, ~180 ms): aba sem foco, ou mensagem de **outra** conversa que
  não a aberta. Conversa aberta com a aba em foco: nada
- **Permissão:** nunca pedida no carregamento. Com `Notification.permission === 'default'` e a
  notificação ligada na preferência, o topo da coluna 1 mostra um aviso discreto
  (`EnableNotificationsBanner`): "Receba um aviso quando chegar mensagem com a aba em segundo
  plano." + botão **[Ativar notificações]**, que chama `Notification.requestPermission()`. Some
  com a permissão concedida ou negada. Negada ou navegador sem a API: título e som seguem
  funcionando, nada quebra
- **Preferências** (por navegador, `localStorage`): no menu do usuário (rodapé da Sidebar),
  "Som de mensagem nova" e "Notificações do navegador", ligados por padrão
- Dados: `GET /conversations?status=active&scope=all&sortBy=unreadCount&order=desc&limit=100`
  (uma query por aba, invalidada pelo mesmo WS `conversation.new_message`) + o detalhe da
  conversa aberta, que o Atendimento já carrega
- **Chat interno (CRMLAB-116, D-284):** mensagem de colega num canal/DM dá o mesmo aviso (som,
  notificação, título), com as mesmas preferências. Notificação: título = nome do canal
  (`Avisos gerais`) ou da colega na DM, corpo só a contagem; clicar abre `/internal-chat?channelId=…`.
  Não avisa mensagem minha (nem de outra aba), de sistema, editada/apagada, nem do canal aberto
  com a aba em foco. Detalhes em §9

### Coluna 3 — Contexto do paciente (recolhível)
- **Começa fechada (CRMLAB-74).** Só abre pelo botão [Contexto] do header. Aberta, continua
  aberta ao trocar de conversa até recarregar a página (não persiste — D-117).
- Cadastro resumido, propostas da conversa (cartões clicáveis → modal), tags, histórico do contato
  por dia (CRMLAB-208)
- **"Vincular orçamento" (CRMLAB-129, D-298/D-299):** botão ao lado do título "Propostas", só com
  "Nascer do orçamento do Bitlab" ligada e conversa ativa do WhatsApp. Abre o `LinkBudgetModal`: orçamentos do
  Bitlab em "Novo orçamento" sem conversa (`GET /proposals?status=novo_contato&withoutConversation=true`)
  que a pessoa pode enviar (`canActOnCard`), com nº, nome, valor, data e usuário do Bitlab; o mais
  parecido com o nome da conversa em cima (chip "Mais parecido"); busca por nome ou nº. Escolher
  abre o `SendProposalPanel` (§6) com a conversa fixa: confere a mensagem do modelo e envia —
  sempre pelo WhatsApp, sem opção de só vincular. A lista se atualiza pelos eventos WS de proposta.
- **Link "Ver ficha completa" → `/contacts/:id`**, a porta de entrada da Ficha (§3). Usa
  `conversation.patientId` (D-079), que vem em `GET /conversations/:id`. Conversa anterior ao
  backfill da migração 003 tem `patientId: null` e **o link não é renderizado** — nem link
  quebrado, nem botão desabilitado sem explicação
- **Seção "Histórico" (CRMLAB-208) — as conversas do contato por dia, em versão compacta.** Fica
  por último na coluna, depois de Tags (abaixo de Propostas, sem empurrar as tags para depois de
  uma lista longa). Componente `PatientHistoryCompact` (`components/patients/`). Só aparece com
  `conversation.patientId` preenchido — `patientId: null` não mostra a seção. **Sem endpoint
  novo:** usa os do CRMLAB-203 (D-341), sempre com `kind=message`:
  - **Lista de dias:** `GET /patients/:id/timeline/days?kind=message&order=desc&limit=10&page=N`.
    Cada linha: `Ter, 02/12/2026 · 14 mensagens` (`timelineDayLabel`/`timelineDayCount`, os
    mesmos da Ficha). Começa com os **10 dias mais recentes, todos fechados**; o botão
    **"Ver mais dias"** carrega a próxima página (+10) e some quando `page >= totalPages`. Vários
    dias podem ficar abertos ao mesmo tempo.
  - **Dia aberto:** `GET /patients/:id/timeline/days/:day?kind=message&order=asc`, buscado só ao
    abrir. Balões compactos tipo SMS, **sem** o `MessageBubble` (largo, com mídia e menu):
    paciente (`senderType: 'patient'`) à esquerda em `bg-chat-received`, atendente (`agent`) à
    direita em `bg-chat-sent`, cada um com a hora (`HH:mm`, `text-chat-meta`); no balão da
    atendente o nome (`senderName`) vai junto da hora. Mensagem `system` é uma linha pequena
    centralizada.
  - **Mídia só como rótulo:** `📷 Foto`, `🎤 Áudio`, `📄 PDF`, `📄 Documento`, `🎬 Vídeo`,
    `Figurinha`, `📍 Localização`, `👤 Contato`, seguido da legenda quando houver (mesma regra de
    `showsMessageText`: nome de arquivo não é legenda). Sem miniatura nem player — para ver a
    mídia, "Ver ficha completa". Apagada: `🚫 Mensagem apagada`.
  - **Só mensagens:** orçamentos e estágios ficam fora (já estão em Propostas). Entrada de outro
    `kind` que venha no dia é ignorada.
  - **Inclui a conversa aberta:** o histórico é do contato inteiro, de todas as conversas, com a
    contagem que o backend devolve — não filtra a conversa em foco.
  - Somente leitura (sem responder, reagir, editar ou apagar). Recorte por papel e fuso do
    laboratório vêm do backend (D-341): a atendente vê só o que já via na Ficha. Não escuta WS —
    os dados se renovam ao reabrir a coluna ou o dia (`staleTime` padrão). Dia com
    `truncated: true` avisa "Mostrando as primeiras 500 mensagens deste dia."
  - Estados: "Carregando histórico…", erro com "Tentar novamente", vazio "Nenhuma mensagem
    registrada".

---

## 2a. Busca de Contatos (`/contacts`)

Tela de consulta avulsa (fora do inbox): quem precisa achar um paciente sem estar numa conversa
ativa — ex. telefone ligou perguntando de um orçamento antigo. **Não é tela nova de dado**: usa
exatamente `GET /patients` (API_CONTRACTS.md §2c), o mesmo endpoint que já serve o bloco
"Pacientes" da busca do inbox (§2), agora com página própria, paginação completa (não só
`limit=5`) e sem exigir estar dentro do Atendimento.

**Papéis:** attendant · manager · admin (mesmo recorte de `/contacts/:id`, D-060 — cada papel só
enxerga quem já veria por uma conversa). `platform_operator` não acessa (§11).

**Layout:** `PageContainer` + `PageHeader` padrão (título "Contatos"), um campo de busca e uma
`DataTable` paginada.

- **Busca (`SearchInput`, debounce 300ms):** um único campo, rotulado "Buscar por nome, CPF ou
  telefone" — o servidor já casa as três coisas em OR dentro de `?search=` (nome por pedaço, sem
  acento — D-296; telefone e documento por dígitos, mínimo 3 dígitos para os dois). A busca só
  vai ao servidor a partir de **2 caracteres** e o termo novo cancela o pedido do anterior
  (`signal` do TanStack Query) — vale também para a lista do Atendimento e a Nova conversa. Três campos separados exigiam
  filtro AND por campo no backend, que o contrato não tem; um campo só já cobre o pedido de
  "achar paciente por nome, CPF ou telefone" sem inventar parâmetro novo (Regra Zero).
- **Tabela:** colunas Nome, Telefone, CPF (formatado `000.000.000-00` quando 11 dígitos,
  senão o valor cru), Última interação (`DateDisplay`, `—` quando `null`), Status (`Chip`
  "Ativo"/"Inativo", D-133). Linha clicável → `/contacts/:id`.
- **Checkbox "Mostrar inativos" (D-133, CRMLAB-11):** desmarcado por padrão — a listagem esconde
  paciente inativo (`GET /patients` sem `includeInactive` já esconde no servidor). Marcar pede
  `?includeInactive=true` e traz ativos e inativos juntos, cada um com seu `Chip` de status.
- **Paginação:** `Pagination` (`components/shared`), 20 por página (default do contrato).
- **Vazio:** "Nenhum paciente encontrado" sem termo de busca preenchido também é possível
  (tenant novo) — mesmo componente `EmptyState` da tabela.
- Dados: `GET /patients?search=&page=&limit=&includeInactive=` — sem WS, sem refetch automático
  (cadastro muda devagar; `staleTimes.patients`, 30s, já cobre).

---

## 3. Ficha do Contato (`/contacts/:id`)

- **Padrão de página (CRMLAB-145, D-317) — vale para TODA tela:** `PageContainer` único, max-width
  1600px, padding 28px 32px 48px, **alinhado à esquerda** (o título começa no mesmo ponto em
  qualquer tela e em qualquer largura de janela). Não existe mais largura "de leitura" (1180px)
  nem `wide` (1440px), nem tela com margem própria. Cabeçalho sempre pelo `PageHeader` (título
  32px, descrição, ações à direita). Regras do conteúdo:
  - tabela, cartões de indicador e gráficos ocupam a largura do contêiner;
  - formulário curto e texto corrido limitam a própria largura (`max-w-md`/`max-w-lg`), à esquerda;
  - tela de muitos cartões de configuração (Regras, Canais & Equipe) usa duas colunas a partir de
    1500px de janela e uma coluna abaixo disso;
  - busca tem no máximo `max-w-md`; seletor de 2–3 opções (`SegmentedControl`) e `Select` de
    filtro não esticam (`fullWidth={false}` / largura fixa) e ficam na mesma linha da busca;
  - telas de painel cheio (inbox, orçamento, chat interno, agenda) seguem fora do contêiner, mas
    com a mesma margem lateral de 32px; o funil usa `PageContainer fill` (mesmas margens, sem teto).
- `:id` é o **id do paciente** (`patients.id`, D-059), não o da conversa. O inbox chega aqui
  pelo `patientId` da conversa; conversa anterior ao backfill tem `patientId: null` e o link
  não aparece
- **Portas de entrada** (D-079) — a ficha não é alcançável só por URL:
  1. Atendimento, coluna 3: "Ver ficha completa" (`conversation.patientId`);
  2. Atendimento, coluna 1: bloco "Contatos" da busca (`GET /patients`);
  3. Gestão da Operação (§10): nome do paciente na fila (`QueueItem.patientId`);
  4. Busca de Contatos (`/contacts`, §2a).
  Em todas, `patientId: null` vira texto puro — o link só existe quando o cadastro existe
- **Botão "Enviar mensagem"** no cabeçalho (D-107): chama `POST /conversations` com o telefone
  e nome do paciente (`channel: "direct"` — mesmo `findOrCreateByPhone` de D-059/D-089, nenhum
  endpoint novo) e navega para `/attendance?conversationId=<id>`, o mesmo deep-link de "Enviar
  orçamento". `409 CONVERSATION_ALREADY_ASSIGNED` (telefone com conversa de outro atendente) vira
  toast com o nome de quem está atendendo — não navega.
- **Modo leitura (D-273):** `canEdit: false` no detalhe (atendente que só enxerga o paciente por
  uma conversa encerrada de outra pessoa) desabilita os campos do cadastro, esconde [Salvar
  cadastro] e a seção de status (inativar/reativar) e mostra "Somente leitura: você vê esta ficha
  por um atendimento encerrado de outra pessoa."

**Três chamadas, três blocos** — a ficha NÃO vem em um payload só (D-060). Cada bloco tem seu
ciclo de atualização e sua paginação:

| Bloco | Chamada | Observação |
|-------|---------|------------|
| Cadastro completo (editável) | `GET /patients/:id` → `PATCH /patients/:id` | `PatientDetail` cru; `null` apaga campo, ausente preserva; `phone` é editável (D-106) mas nunca apagável — número já usado por outro paciente vira `409 CONFLICT` |
| Contadores (conversas, propostas, última interação) | vêm no mesmo `GET /patients/:id` | derivados, e no **recorte do usuário** — dois usuários podem ver números diferentes |
| Histórico de interações (por dia, D-341) | `GET /patients/:id/timeline/days?page&limit&kind&order` + `GET /patients/:id/timeline/days/:day?kind` | lista de dias com contagem (dia local do laboratório); o conteúdo do dia só é buscado quando ele é aberto |
| Propostas do paciente | `GET /proposals?patientId=<id>` | não há endpoint próprio: reusa a listagem, a visibilidade (D-042) e o `ProposalCard`/modal de §6 |
| Status do cadastro (inativar/reativar) | `POST /patients/:id/inactivate` e `.../reactivate` | **qualquer papel** que enxergue o paciente (D-133, CRMLAB-11) — ao contrário da seção LGPD abaixo |
| Seção LGPD | `GET /patients/:id/export` e `POST /patients/:id/anonymize` | **admin apenas** — esconder para os demais é UX; o servidor recusa (403) de qualquer forma |

**Histórico de interações — agrupado por dia (CRMLAB-203, D-341):**
- A seção é uma lista de **dias** (`Ter, 02/12/2026 · 14 mensagens`), paginada por dia (30 por
  página). Os filtros de tipo e de ordem continuam no topo: o tipo vale para a lista e para o
  conteúdo dos dias; a ordem vale para a lista de dias — dentro do dia é sempre a ordem da
  conversa (mais antiga em cima).
- Cada dia é um botão de abrir/fechar (`aria-expanded`). **Ao carregar, o primeiro dia da lista
  (o mais recente, na ordem padrão) vem aberto**; os outros, fechados. Vários dias podem ficar
  abertos ao mesmo tempo. O conteúdo do dia só é buscado quando ele abre.
- Dentro do dia, a conversa aparece em **balões**, como no Atendimento: paciente à esquerda,
  atendente à direita, com texto completo e mídia (`MessageBubble`, **somente leitura**: sem
  responder, reagir, apagar, editar nem tentar de novo). Mensagem de sistema, abertura de
  conversa, orçamento criado e mudança de estágio viram **linha de evento** centralizada, na
  hora em que aconteceram. "Orçamento criado" abre o modal da proposta.
- `truncated: true` mostra o aviso "Mostrando as primeiras 500 interações deste dia".
- Cada entrada continua sendo união discriminada por `kind` (`conversation_started | message |
  proposal_created | proposal_stage_changed`) — o componente faz switch em `kind`, nunca em
  heurística de campo presente. `entry.id` (`"<kind>:<uuid>"`) serve **só** de `key`.

**Seção LGPD:**
- **Exportar dados** baixa um JSON (`Content-Disposition: attachment`) com cadastro, conversas,
  mensagens e propostas do titular. Gera audit log no servidor.
- **Anonimizar** exige `reason` (1..500) e é **irreversível**: pede confirmação explícita
  dizendo o que acontece — o cadastro esvazia, o nome some do inbox, e as propostas históricas
  permanecem (sem nome). É idempotente: repetir devolve 200, não erro.
- Paciente com `anonymizedAt != null` renderiza o cadastro em estado vazio e **desabilita a
  edição** (o `PATCH` responde `409 CONFLICT` com `details.reason: "patient_anonymized"`).

**Status do cadastro (D-133, CRMLAB-11):** seção `PatientInactivationSection`, visível a
**qualquer papel** (diferente da seção LGPD, que é admin-only). Botão "Inativar paciente"/
"Reativar paciente" abre modal exigindo motivo (1..500, obrigatório nas duas direções). Paciente
inativo ganha `Chip` "Inativo" no cabeçalho da ficha e na coluna de status de `/contacts`
(§2a); some da listagem por padrão, volta com o checkbox "Mostrar inativos". Nada além do
cadastro é afetado — conversas, propostas e histórico continuam intactos.

**Papéis:** a rota é `attendant · manager · admin`. O atendente só abre a ficha de paciente com
conversa visível a ele — fora disso a API responde `404` e a tela mostra "não encontrado",
nunca "sem permissão" (não vazar existência).

---

## 4. Novo Orçamento (`/budget/new`)

**Layout:** 2 colunas (catálogo flex min 520px | resumo 372px fixo)

### Coluna esquerda — Catálogo
- Segmentado de 4 modos: [Catálogo | Pedido médico | IA | Pacotes]. **Pedido médico** e **IA**
  continuam sem conteúdo implementado (placeholder "ainda não disponível nesta tela") — bug
  CRMLAB-13, backlog separado; o segmento **Pacotes** foi implementado nesta onda (CRMLAB-10,
  D-130) e deixou de cair no conteúdo do Catálogo por engano (defeito que também fazia parte de
  CRMLAB-13, corrigido de passagem: os 3 segmentos sem conteúdo próprio mostravam a lista de
  exames por trás, porque a renderização não olhava para `segment` antes desta correção).
- **Segmento Pacotes:** lista de pacotes ativos (`GET /exam-packages?active=true[&insuranceId=]`,
  sem paginação — até 100, mesmo espírito de seletor do resto da coluna, D-080), cada um com
  nome, contagem de exames e o preço agregado (`effectivePrice ?? pricePrivate` do PACOTE —
  prévia, considerando o convênio selecionado e a tabela própria do pacote,
  `exam_package_prices`). Clicar expande em **N linhas no resumo**, uma por exame incluído, com
  o `pricePrivate` de cada `ExamPackageItem` — **não** o `effectivePrice` do pacote, que só serve
  de prévia agregada aqui no seletor (motivo em SCHEMA.md §30/DECISIONS.md D-130: a listagem de
  pacotes não expõe preço por-convênio POR ITEM, só do pacote inteiro). Mesmo merge por `examId`
  de adicionar exame avulso — exame já no carrinho soma quantidade em vez de duplicar linha.
  Depois de expandido, o desconto geral do orçamento continua sendo o `DiscountSection` já
  existente (o desconto% do pacote não se propaga automaticamente — ele só entra no preço
  MOSTRADO do pacote no seletor).
- **Seletor de convênio (`InsuranceSelector`, Onda 7, D-082):** `Select` sobre
  `useInsuranceList({ active: true })`, com "Particular" fixo no topo — nunca
  vem da API, é o mapeamento local para `insuranceId: null` (a ausência de
  convênio, não uma linha de `insurances`). Nasce em "Particular". Substituiu
  o toggle local Particular/Convênio da Onda 6: aquele fixava o preço exibido
  sem refletir o convênio de fato escolhido para a proposta — duas fontes de
  verdade para o mesmo dado.
- Busca + lista de exames com preço. Sem convênio selecionado, sempre
  `pricePrivate`; com convênio, `GET /exams?insuranceId=` devolve
  `effectivePrice`/`priceSource` por exame (fallback para `pricePrivate`/
  `'private'` quando o exame não tem preço próprio no convênio — "fallback
  nunca bloqueia", D-004) e a lista mostra `effectivePrice`
- Clique adiciona ao resumo, carregando também o `priceSource` do exame
- Trocar o convênio refaz a busca (`insuranceId` faz parte da chave de cache
  de `useExamListInfinite`)
- Dados: `GET /exams?active=true[&insuranceId=]` (20 por página, `useExamListInfinite`)
- **Alcance do catálogo — busca server-side + carga incremental (D-080).**
  Esta coluna também carregava só a primeira página: `useExamList` +
  `data.exams`, `limit: 50`. Num laboratório com mais de 50 exames ativos os
  demais ficavam INALCANÇÁVEIS — não dava para montar orçamento com eles. Era a
  metade da D7 da Onda 5 que ficou aberta (fechada em `/proposals` e `/catalog`,
  esquecida aqui).
  Aqui **não** entra o `Pagination` numerado das outras duas telas: isto é um
  *seletor*, não uma tabela — o usuário monta um carrinho na coluna da direita
  enquanto procura na esquerda, e trocar a página sob ele tiraria da tela o que
  ele acabou de ver sem devolver nada (não existe "voltar à linha 47" num
  seletor). O que existe é:
  1. **busca server-side** — o `search` vai para `GET /exams` e recorta o
     catálogo inteiro no banco, não as linhas já carregadas;
  2. **carga incremental** — botão `Carregar mais` acumula páginas
     (`useInfiniteQuery`), com rodapé `N de M exames` enquanto houver resto.
     Sem o contador, "Carregar mais" não distingue "faltam 3" de "faltam 300".
  A página **não** vai para a URL (ao contrário de `/proposals` e `/catalog`):
  não há estado de página a compartilhar — `/budget/new?conversationId=` é uma
  tela de rascunho, e o que a URL carrega é a conversa.
  Chave de cache própria (`queryKeys.examsInfinite`, `['exams','infinite',…]`):
  `useInfiniteQuery` guarda `{ pages, pageParams }`, shape diferente do
  `ListExamsResponse` de `useExamList`. Continua sob o escopo `['exams']`, então
  uma invalidação do catálogo pega as duas.

### Coluna direita — Resumo
- Itens adicionados (nome, preço, remover)
- **Badge "Particular" por item (Onda 7, D-082):** só aparece quando HÁ
  convênio selecionado E o item caiu no preço particular por fallback (sem
  tabela própria no convênio) — a exceção que precisa ficar visível. Com
  "Particular" selecionado (`insuranceId: null`) todo item já é particular; o
  badge seria redundante e não aparece
- Desconto: input % com validação visual contra `user.discountLimit`
  - Acima da alçada: aviso "Exigirá aprovação do gestor" (chip terracota)
- **Médico solicitante (`Input` de texto, CRMLAB-9):** campo livre, opcional, sem
  autocomplete/cadastro de médicos — só registra o nome digitado. Vazio não bloqueia
  [Criar orçamento]; string em branco é normalizada para `null` pelo backend
  (API_CONTRACTS.md §3)
- **Total: rodapé fixo da coluna**, sempre derivado (nunca digitado)
- Botão [Criar orçamento] → `POST /proposals` (com o `insuranceId` escolhido e o
  `requestingDoctor` digitado) → redirect para conversa

---

## 5. Pipeline de Propostas (`/proposals`)

- **Duas visões**, alternadas por `SegmentedControl` no cabeçalho e gravadas na URL
  (`?view=lista`; kanban é o default e não escreve nada):
  - **Kanban** — os 6 estágios em `grid grid-cols-6`: cabem todos na largura, sem scroll
    horizontal, e cada coluna rola verticalmente por dentro. Carrega `limit=100` (o teto do
    contrato) de uma vez e **não** pagina — pipeline picotado em "página 2" não é pipeline.
    Acima de 100 a tela avisa o total e manda usar busca/filtros.
  - **Lista** — grade de `ProposalCard` (1/2/3 colunas conforme a largura) com a `Pagination`
    padrão e `limit=20`. Trocar de visão reinicia a página, porque os limites diferem.
- Colunas por estágio: novo orçamento → orçamento enviado → follow-up → negociação | ganho | perdido
  (o rótulo de `novo_contato` é "Novo orçamento" desde o CRMLAB-57; o código interno não muda)
- Header de coluna: nome + contagem + soma (derivada)
- `ProposalCard`: nome, #id, nota, valor (heading nowrap), dias, chip status
- **Cartão de origem Bitlab (CRMLAB-57, D-195):** quando `origin === "bitlab"`, o cartão leva o
  `Chip` "Bitlab" (tom `inactive`) ao lado do número, e mostra, além do nome do paciente (do
  orçamento) e do valor: "Orç. LIS {lisBudgetNumber}", o convênio não aparece no cartão (fica no
  modal), a atendente do Bitlab (`lisAttendantName`) e a data do orçamento (`lisIssuedOn`,
  `DD/MM/AAAA`). Selo **"Pré-cadastro feito"** (`Chip tone="positive"`) quando
  `lisRequisitionNumber` não é `null` e o estágio é `novo_contato` (D-197). Sem conversa
  (`conversationId === null`): aviso "Sem conversa vinculada" em `text-caption`. O selo
  "Conciliado" continua o mesmo. Desde a D-252 o selo "Pré-cadastro feito" vale também para a
  proposta de origem `crm` (mesma condição).
- **Selo "Parado há N h" (CRMLAB-59, D-207):** cartão em `novo_contato` com a regra
  "Novo orçamento parado" ligada e `stageEnteredAt` há N minutos ou mais (D-267) leva o
  `Chip tone="attention"` "Parado há {N} min" abaixo de 1 h e "Parado há {N} h" (horas inteiras)
  depois (`formatStaleDuration`).
  Calculado no front com `isStaleNewBudget` (`@crm-lab/shared`), a mesma função do motor; o
  pipeline passa `automation.staleNewBudgetAlert` das Regras (`useEffectiveFunnelRules`) para
  `StageColumn` → `ProposalCard`. O alerta em si chega pelo WS `proposal.stale_alert` como toast.
- **Selo "Lembrete" (CRMLAB-102, D-272):** cartão com lembrete de contato aberto e vencido
  (`isReminderDue(proposal.reminder, agora)`, dia de Brasília) leva o `Chip tone="attention"`
  "Lembrete". O aviso chega pelo WS `proposal.reminder_due` como toast. Clicar no cartão abre o
  modal, onde fica o painel do desfecho.
- **Última mensagem (CRMLAB-217, D-348, `LastMessageLine`):** todo cartão com conversa vinculada
  (kanban, lista e ficha do contato) mostra em `text-caption` "Última msg: 12/12 14:32 · Ana"
  (`lastOutboundMessage`, horário de Brasília; `sentByName` nulo = "Celular") ou "Nenhuma mensagem
  enviada". Sem conversa, a linha não aparece. Atualiza sozinha pelo WS, sem recarregar.
- **Filtro "Com lembrete" (D-272):** `Toggle` nos filtros que envia `?reminder=due` — só os
  cartões com o selo.
- Todo cartão clicável → Modal da Proposta
- **Arrastar o cartão** entre colunas move o estágio (HTML5 drag-and-drop nativo, sem
  biblioteca). A proposta viaja no `dataTransfer` como JSON **e o estágio de origem viaja
  também no nome do tipo** (`application/x-crm-proposal-status-<status>`): durante o `dragover`
  o drag data store está em modo protegido pela spec do HTML5 — só `types` é legível,
  `getData()` devolve `''`. Sem esse truque a coluna não teria como decidir se aceita, nunca
  chamaria `preventDefault()` e o navegador nem dispararia o `drop`. Com o estágio de origem em
  mãos a coluna confere `isTransitionAllowed(origem, destino)` — destino inválido nem realça nem
  aceita o drop. Isso
  é só economia de request: quem decide continua sendo o backend, e erro dele vira toast.
  Soltar em **Perdido** não muta direto — abre o Modal da Proposta, porque a transição exige
  `reasonLost` e o formulário de motivo já mora lá.
- Filtros: busca por nome do paciente (`SearchInput`, debounce 300ms → `?search=`), período,
  atendente (gestor+), valor
- **[Novo atendimento]** no cabeçalho: a porta de entrada de quem não chegou pelo
  WhatsApp (ligação, balcão, site). Abre `NewAttendanceModal` — nome, telefone,
  e-mail opcional e **Origem** (`Select`: Ligação/Presencial → `direct`,
  Site/Formulário → `web`, SMS → `sms`, gravado em `conversations.channel`).
  Ao salvar: `POST /conversations` → `navigate('/budget/new?conversationId=…')`,
  onde os itens são montados. O card só entra no pipeline quando a proposta
  existe — o pipeline mostra propostas, não conversas.
  Telefone já conhecido não vira conversa nova (dedupe do backend); se ele for
  de **outro atendente**, o `CONVERSATION_ALREADY_ASSIGNED` (409) vira toast
  pelo handler genérico e o modal continua aberto.
- Dados: `GET /proposals` agrupado por status
- **Paginação** (`Pagination`, 20 por página): a tela lia só a página 1 e
  descartava `pagination`, o que tornava proposta antiga INALCANÇÁVEL pela UI
  (D7 da Onda 5). A página vive na URL (`?page=3`) — compartilhável, sobrevive
  ao F5, volta pelo botão do navegador; **nunca no Zustand**. Trocar filtro
  volta para a página 1.
- *(v1: mover estágio via modal; drag-and-drop é pendência conhecida)*

---

## 6. Modal da Proposta

**Aberto de:** pipeline, conversa, chat interno (anexo), ficha do paciente

- Máx 720px, radius-lg, shadow-lg, backdrop escuro, rolagem interna, fecha por × e clique-fora (stopPropagation no cartão)
- Conteúdo: **convênio da proposta** (chip — nome resolvido via
  `useInsuranceList`, já que `Proposal`/`ProposalDetail` só trazem
  `insuranceId`; "Particular" quando `null`), **médico solicitante** (texto,
  CRMLAB-9 — só aparece quando `requestingDoctor` não é `null`; sem linha/label
  quando a proposta não tem médico informado), itens + preços (badge
  "Particular" por item nas mesmas condições da coluna de resumo de
  `/budget/new`), desconto, total derivado, alerta de aprovação (se pending),
  histórico de estágios (linha movida pelo motor de tempo — `history[].automation` preenchido —
  mostra "movido pela regra: {describeStageAutomation}", ex.: "movido pela regra: Enviado há 3
  dias", no lugar de "por {pessoa}"; CRMLAB-59, D-208), ações
- **Enviar mensagem (CRMLAB-100, D-270):** botão secundário "Enviar mensagem" à direita do número
  da proposta, em todo estágio. Com conversa vinculada fecha o modal e abre
  `/attendance?conversationId=<id>` (sem rascunho, sem mudar estágio); sem conversa fica
  desabilitado com a dica "Proposta sem conversa vinculada". Ao lado do botão, a mesma linha
  "Última msg: …" / "Nenhuma mensagem enviada" do cartão (CRMLAB-217, D-348)
- **Lembrete de contato (CRMLAB-102, D-272, `ReminderPanel`):** bloco "Lembrete de contato" logo
  antes do histórico, só com a proposta aberta e para quem pode (responsável/fila comum, gestor,
  admin). Sem lembrete aberto: [Agendar lembrete] abre `Input type="date"` (de hoje em diante) +
  `TextArea` "Observação (opcional)" → `PUT /proposals/:id/reminder`. Com lembrete aberto: o dia,
  a observação, a origem ("automático" quando veio da regra) e o chip "Vencido" quando vence;
  [Reagendar] (o mesmo formulário, troca o dia) e, vencido ou não, [Registrar desfecho], que abre
  três opções: **Ganho** (confirma e chama o desfecho `won`), **Perdido** (o `LostReasonForm` de
  sempre, com a regra "Exigir motivo") e **Reagendar contato** (data futura obrigatória,
  observação opcional). Erro do servidor aparece no próprio painel. Os lembretes já fechados aparecem
  numa lista curta ("Ganho", "Perdido", "Reagendado", "Encerrado automaticamente", com quem e
  quando). O botão "Enviar mensagem" do cabeçalho do modal (CRMLAB-100) é o atalho para falar
  com o paciente — o painel não mexe no cabeçalho.
- Ações (uma linha): [Mudar estágio ▾] à esquerda, [Marcar como ganho] (accent-2) à direita, [Marcar como perdido] fantasma ao fim
- "Perdido" abre sub-form com motivo OBRIGATÓRIO (select: preço, silêncio, exame indisponível, prazo, outro)
- **Editar (CRMLAB-12, D-134):** botão "Editar" some quando `status` não está em
  `EDITABLE_STATUSES` (`novo_contato`/`orcamento_enviado`, `@crm-lab/shared`). Em modo de edição:
  itens ganham stepper de quantidade + remover, catálogo de exame para adicionar (busca simples,
  preço prévio pelo convênio já gravado na proposta — `insuranceId` não muda aqui), desconto
  vira `Input` editável (`DiscountSection` sem `readOnly`) e médico solicitante vira `Input` de
  texto. "Salvar" chama `PATCH /proposals/:id/items` com o carrinho inteiro; erro
  `DISCOUNT_EXCEEDS_LIMIT` vira toast pelo handler genérico, mantendo o modal aberto em edição
- Dados: `GET /proposals/:id`, `PATCH /proposals/:id/status`, `PATCH /proposals/:id/items`,
  `POST /proposals/:id/send|resend`, `PATCH /proposals/:id/conversation|responsible` (CRMLAB-58)
- **Nº do orçamento no LIS (CRMLAB-52, D-119):** campo sempre visível abaixo do convênio, com o
  rótulo "Nº do orçamento no LIS". Vazio mostra "Informar" (link). Clicar vira `Input`
  numérico + [Salvar]/[Cancelar] e chama `PATCH /proposals/:id/lis-reference`. Em `ganho` o
  campo é só leitura. Salvar com o campo vazio envia `null` (desvincular), com confirmação
  "Desvincular do orçamento do LIS?". `CONFLICT lis_budget_number_taken` → mensagem no campo:
  "Este orçamento já está vinculado à proposta #N". Se a resposta voltar com `status: "ganho"`,
  toast "Pagamento já registrado no LIS — proposta marcada como ganha"; com
  `status: "negociacao"` (vinda de outro estágio), "Requisição já aberta no LIS — proposta em
  negociação" (D-252).
- **Valores do LIS (CRMLAB-114, D-278):** com `lisBudgetValues` preenchido, uma linha em
  `text-caption` abaixo do número: sem desconto nem acréscimo, "Valor no LIS: R$ X"; com eles,
  "Valor no LIS: bruto R$ X · desconto R$ Y (Z%) · acréscimo R$ W · a pagar R$ N" — cada parte
  só aparece quando não é zero, e o percentual só quando veio > 0 (é informativo).
- **Pré-cadastro e conflito (D-252):** na origem `crm`, selo "Pré-cadastro feito"
  (`Chip tone="positive"`) ao lado do número quando o estágio é `novo_contato` e há
  `lisRequisitionNumber` (na origem `bitlab` o selo fica no bloco "Orçamento do Bitlab"). Em
  `perdido` com `lisRequisitionNumber` ou `lisPaidOn`: `Chip tone="attention"` "Conflito com o
  LIS" + "O LIS tem pagamento|requisição para este orçamento, mas a proposta está perdida e não
  reabre sozinha." (`text-caption`).
- **Selo "Conciliado"** (`Chip tone="positive"`) ao lado do status quando `lisReconciledAt` não é
  `null`, com tooltip "Requisição Nº {lisRequisitionNumber} no LIS". Quando há `lisPaidValue`,
  uma linha "Pago no LIS: R$ X em DD/MM/AAAA" (`MoneyDisplay`/`DateDisplay`). O mesmo selo, sem
  tooltip, aparece no cartão do pipeline (§5), que lê `lisReconciledAt` da listagem.
- **Proposta de origem Bitlab (CRMLAB-57, D-195):** o título é o nome do paciente do orçamento;
  abaixo do número, o bloco "Orçamento do Bitlab" com nº, data, atendente e convênio. No lugar
  dos itens, a linha "Valor do orçamento no Bitlab" com o total (não há itens nem desconto). Sem
  botão "Editar", e o nº do orçamento no LIS é só leitura. Sem conversa: aviso "Sem conversa
  vinculada" (o envio pelo cartão é o item abaixo).
  "Mudar estágio", "Marcar como ganho" e "Marcar como perdido" seguem a matriz de sempre — de
  "Novo orçamento" dá para ir a "Orçamento enviado" ou "Perdido".
  - **Enviar pelo cartão (CRMLAB-58, D-200/D-203):** em "Novo orçamento" sem conversa, o botão
    "Enviar orçamento" aparece para quem pode mexer no cartão (`canActOnCard`) e abre, no lugar
    das ações, o painel `SendProposalPanel`: dados do Bitlab para conferir (paciente, nº, valor,
    convênio, "Vai para" = `bitlabSendTarget`), lista das conversas ativas que a pessoa vê
    (`GET /conversations?status=active&limit=100`, busca livre por nome/telefone com
    `SearchInput`), com as **sugeridas** em cima (chip "Sugerida", `nameSimilarity` > 0) e a
    mensagem do modelo das Regras num `TextArea` editável. "Enviar" só liga depois de clicar
    numa conversa. Erro do envio aparece no painel (`role="alert"`) e ele fica aberto.
    **Desde o CRMLAB-134 (D-305/D-306):** conversa com `patientHasWritten: false` leva
    " · Nunca escreveu" na linha da lista e, escolhida no modo `send`, mostra a faixa de atenção
    `data-testid="first-contact-warning"` (não bloqueia). `FIRST_CONTACT_LIMIT_REACHED` vira o
    texto de `firstContactLimitMessage` (teto, hora da próxima vaga, pedir que o paciente escreva).
    **Desde o CRMLAB-95 (D-265 item 5):** com 2+ modelos nas Regras, um `Select` "Modelo da
    mensagem" acima do texto, aberto no padrão (o primeiro). Trocar re-renderiza a mensagem; se a
    atendente já tinha editado o texto, `window.confirm` antes de sobrescrever (cancelar mantém
    modelo e texto). Vale também no [Reenviar mensagem].
  - **Depois do envio (D-202):** linha "Conversa: {nome} · {telefone}"; para a dona, gestor ou
    admin, com o cartão aberto, [Trocar conversa] (o mesmo painel, só a lista) e, em
    `orcamento_enviado`/`follow_up`/`negociacao`, [Reenviar mensagem] nas ações (o painel, só a
    mensagem).
- **Responsável (CRMLAB-58, D-202 item 3):** `ResponsibleField` abaixo do bloco do Bitlab, em
  toda proposta. Gestor/admin: `Select` com toda a equipe (`GET /conversations/assignees`), em
  qualquer estágio. Atendente dona com o cartão aberto: `Select` só com as atendentes. Os
  demais veem só o nome ("Sem responsável (fila comum)" quando não há).

---

## 7. Catálogo de Exames (`/catalog`)

- **Duas abas** (`SegmentedControl`, D-130): [Exames | Pacotes]. Trocar de aba reinicia busca e
  página (mesmo `?page=` da URL, compartilhado — os conjuntos são diferentes, então trocar de
  aba se comporta como trocar de filtro).

### Aba Exames
- Tabela: nome, código, preparo, **TUSS, material**, prazo, preço particular, preço convênio, status
- Regras de tabela: container com min-width + overflow-x, cabeçalho 11px caixa alta, valores à direita
- Atendente, gestor e admin: criar/editar/inativar (modal, botão "+ Novo Exame") — CRMLAB-78,
  D-248. Importar CSV continua só admin. Não existe excluir: inativar é `isActive: false`.
- **Paginação** (`Pagination`, 20 por página) com a página na URL (`?page=2`),
  mesma regra de `/proposals`. Buscar volta para a página 1.
- Dados: `GET /exams`, `POST/PATCH /exams` (atendente+)
- **Modal do exame (Onda 7 — D-081/D-082):** além dos campos anteriores, código TUSS
  (tabela 22 TISS/ANS), código AMB legado e material de coleta — os três `null` quando não
  confirmados, nunca inventados; sinônimos como chips removíveis (`exam_synonyms`, substituídos
  por inteiro a cada gravação). Em **modo edição**, uma segunda aba "Preços por convênio" grava
  o preço do exame por convênio (`ExamPricesTab`): grid convênio × preço, um `Input` por
  convênio ativo, em branco = "sem preço específico — orçamento cai no particular"
  (`priceSource: "private"`). Só existe em edição — não há `examId` para consultar em criação.
- Dados da aba de preços: `GET /exams/:id/prices` (todos os papéis) ·
  `PUT /exams/:id/prices` (atendente+) — semântica de PUT: convênio ausente do corpo tem o preço
  **removido**, não preservado.
- **Importar CSV (CRMLAB-23, D-177/D-178 — só admin):** botão "Importar CSV" ao lado de
  "+ Novo Exame", visível só para admin na aba Exames. Abre `ExamImportModal`:
  1. [Baixar modelo] gera no navegador `modelo-catalogo-exames.csv` (UTF-8 com BOM, separador
     `;`, cabeçalho de `EXAM_IMPORT_COLUMNS` + a linha de `EXAM_IMPORT_TEMPLATE_EXAMPLE`);
  2. `UploadDropzone` (`.csv`, até 2 MiB) → `POST /exams/import/preview`;
  3. pré-visualização: três contadores (novos · atualizam · com erro), tabela de erros
     (linha, coluna, motivo — com aviso quando a lista foi cortada) e tabela das linhas
     válidas (linha, ação, código, nome, preço particular, preço convênio);
  4. [Confirmar importação] só habilitado com zero erros e ao menos uma linha →
     `POST /exams/import` com o mesmo arquivo; sucesso = toast "N criado(s), M atualizado(s)",
     fecha o modal e recarrega a listagem. [Escolher outro arquivo] volta ao passo 2.
  Arquivo recusado inteiro (`details.reason`) vira mensagem em pt-BR no modal.

### Aba Pacotes (`PackageTable`, CRMLAB-10, D-130)
- Tabela: nome, exames incluídos (nomes separados por vírgula), desconto %, preço particular
  (`pricePrivate`, sempre calculado — soma dos exames menos o desconto), status
- Mesma paginação/busca/alçada da aba Exames — atendente, gestor e admin criam/editam
  (botão "+ Novo Pacote"), D-248
- Dados: `GET /exam-packages`, `POST/PATCH /exam-packages` (atendente+)
- **Modal do pacote (`PackageModal`):** nome, desconto % e um seletor de exames (busca +
  checkbox, até 100 exames ativos por vez — teto do contrato). Mostra uma prévia do preço
  particular (`calculatePackagePrivatePrice`, `@crm-lab/shared`) enquanto o usuário monta o
  pacote, a partir dos exames já carregados na busca atual.
  **Limitação conhecida:** se o pacote (em edição) inclui um exame que não está entre os
  carregados pela busca corrente (por ex. um exame cujo nome não bate com o termo digitado, ou
  além do 100º da lista), o checkbox dele não aparece na tela — ele continua marcado no estado
  (`examIds`) e é preservado se o usuário salvar sem tocar na lista, mas fica invisível até uma
  busca que o traga de volta. Não é um bug ativo (nenhum exame se perde), é uma
  ergonomia a melhorar numa v2 (ex.: sempre incluir os já selecionados na consulta,
  independente do termo de busca).
  Em **modo edição**, segunda aba "Preços por convênio" (`PackagePricesTab`) — mesmo mecanismo
  de `ExamPricesTab`, aplicado a `exam_package_prices`.
- Dados da aba de preços: `GET /exam-packages/:id/prices` (todos os papéis) ·
  `PUT /exam-packages/:id/prices` (atendente+) — mesma semântica de PUT do §4.

---

## 8. Conversão (`/analytics`)

- Grade de indicadores: auto-fit minmax(224px) — taxa de conversão, ticket médio, em aberto, receita do período
- Funil por estágio (barras), motivos de perda (distribuição), desempenho por atendente (tabela — gestor+)
- Atendente vê versão PARCIAL (apenas métricas próprias)
- Dados: `GET /analytics/conversion`, `GET /analytics/pipeline`
- **Todos os números derivam de proposals** — exibir períodos consistentes
- **Cartão "Receita realizada (LIS)" (CRMLAB-52, D-119):** `realized.paidValue` como valor
  principal e, embaixo, "{paidCount} pagamentos · {wonFromLis} ganhos confirmados pelo LIS".
  Fica ao lado de "receita do período" e tem legenda própria ("pago no LIS no período"). Não
  soma com a receita do CRM, porque as duas respondem perguntas diferentes (janela de pagamento
  × fechamento). Com tudo zerado mostra "—" e a dica "Informe o nº do orçamento do LIS nas
  propostas".
- **Aba "Tempo de resposta" (CRMLAB-83, D-257) — gestor/admin.** `SegmentedControl`
  "Conversão | Tempo de resposta" logo abaixo do título (a atendente não vê o controle). O
  período do topo vale para as duas abas; acima de 93 dias a aba avisa e não busca. Dados:
  `GET /analytics/response-time` (`ResponseTimeSection`). Mostra: seletor **Atendente** ("Todo o
  laboratório" ou uma linha do ranking, filtro local sem novo fetch), cartões **Mediana**,
  **Média**, **1ª resposta (mediana)**, **Respondidos** e **Sem resposta** (só no recorte do
  laboratório: "N aguardando · M encerrados · K conversas"), **Distribuição** nas 4 faixas com
  barra e percentual, **Mediana por dia** (barras; dia sem resposta fica sem barra) e a tabela
  **Ranking por atendente** com a linha "Celular" e "Total do laboratório". Minutos em
  `formatMinutes` ("6,5 min", "1h30"). Botão **Exportar Excel** (`response-time-report.ts`): abas
  Ranking, Por dia (recorte escolhido) e Sem resposta.
- **Aba "Lembretes" (CRMLAB-103, D-279) — gestor/admin.** Terceira opção do mesmo
  `SegmentedControl` ("Conversão | Tempo de resposta | Lembretes"); o título da página vira
  "Lembretes". Usa o período do topo (invertido: avisa e não busca). Dados:
  `GET /analytics/reminders` (`ReminderReportSection`). Tabela (`DataTable`) com uma linha por
  **responsável pela proposta** (não por quem resolveu), "Sem responsável" quando houver, e
  **Total do laboratório** no fim; colunas **Vencidos agora** (foto do momento, independe do
  período), **Ganho**, **Perdido**, **Reagendado**, **Encerrado automático** e **Resolvidos**
  (no período). Ordem: mais vencidos primeiro. Legenda explica as duas janelas. Estados
  carregando / erro ("Não foi possível carregar os lembretes.") / vazio. Sem detalhe por linha
  nem exportação.

---

## 9. Chat Interno (`/internal-chat`)

- Lista de canais + DMs (coluna esquerda), mensagens (direita)
- Mensagem pode anexar proposta → renderiza `ProposalCard` clicável → modal
- Canal fixo `Avisos gerais` (chave `avisos`, subtítulo "Avisos importantes para toda a equipe"). Todos escrevem nele. O canal `Geral` (chave `geral`) continua existindo no servidor, mas a tela o **oculta** desde o CRMLAB-151 (D-321): não aparece na lista, não conta no contador da Sidebar nem gera aviso. Aprovar/Rejeitar saiu do chat no CRMLAB-146 (D-318) e fica em Decisões (§12)
- Dados: `GET /internal-chat/*` + WS

### Anexar arquivo (CRMLAB-101, D-271)

- O clipe do `Composer` (o mesmo do atendimento: "Fotos e vídeos" e "Documento") abre a
  `AttachmentPreview`; colar arquivo no campo e soltar arquivo sobre as mensagens também abrem.
  Mesma validação de tipo e tamanho do atendimento (`attachment-draft.ts`, números de `shared/`)
- Enviar faz um `POST /internal-chat/channels/:id/attachments` por arquivo, em sequência, com a
  legenda de cada um como `content`. Erro é por arquivo: avisa com o nome e segue
- Na mensagem: imagem vira miniatura (busca autenticada) que abre no `ImageLightbox`; qualquer
  outro tipo vira `DocumentCard` (ícone do tipo, nome, tamanho) e baixa com o nome original
- Os outros membros veem pelo `internal_chat.new_message` de sempre (a lista recarrega)
- **Digitalizações (CRMLAB-216, D-346):** o clipe ganha **"Digitalizações"** (ícone de câmera), abaixo de
  "Documento", para todos os papéis do chat interno. Abre o mesmo `ScanPicker` do atendimento (§2), com a
  fila do laboratório; "Usar (n)" leva as fotos para a prévia, com legenda por foto, e Enviar manda
  `scanId` no canal/DM aberto. A foto sai da fila e fica no chat sem prazo, como miniatura. O seletor
  fica preso ao canal em que abriu. Foto já usada ou vencida (`NOT_FOUND scan_not_found`): toast "Essa
  foto já foi usada ou venceu" e as outras seguem

### Recado de voz e fechar conversa (CRMLAB-109)

- Microfone do `Composer` (o mesmo do atendimento: `useVoiceRecorder`, ogg/opus → webm/opus →
  mp4, até 5 min). Enviar faz o MESMO `POST /internal-chat/channels/:id/attachments` do clipe,
  sem legenda; falhou, a prévia do gravador fica para tentar de novo
- Na mensagem, anexo de áudio toca no `AudioMessage` (player nativo + velocidade, busca
  autenticada pelo `url` do anexo) em vez do `DocumentCard`
- × "Fechar conversa" no cabeçalho, igual ao do atendimento: só tira a seleção (o chat interno
  não tem conversa encerrada) e mostra o estado vazio "Selecione um canal". A abertura automática
  do primeiro canal vale só na primeira carga — depois de fechar, nada reabre sozinho

### Editar e apagar para todos (CRMLAB-117, D-282)

- No menu ⌄ da mensagem (aparece ao passar o mouse), **"Editar"** e **"Apagar para todos"** só
  para a **autora** (`senderId` = usuária logada). Gestora/admin não veem em mensagem de colega;
  mensagem de sistema não tem menu. Regra única `internalMessageAuthorActionBlock` do shared:
  editar texto ou legenda de imagem/vídeo (só quando há legenda; o arquivo não muda; áudio e
  documento só apagam), até 15 min; apagar até 48 h. Fora do prazo o item some
- "Editar" vira a mesma caixa do atendimento no próprio balão (`MessageEditBox`: Enter salva,
  Shift+Enter quebra linha, Esc cancela; vazio não salva) → `PATCH
  /internal-chat/channels/:id/messages/:messageId`. "Apagar para todos" pede
  `confirm("Apagar para todos?")` → `DELETE` no mesmo caminho. Prazo vencido entre abrir o menu e
  clicar: toast "O prazo para editar/apagar esta mensagem já passou." e o canal recarrega
- A mensagem mostra "Editada" junto da hora; apagada vira "🚫 Mensagem apagada", sem menu. Os
  outros membros veem pelo WS `internal_chat.message_updated` (canais + mensagens do canal
  recarregam); apagada sai do badge de não lidas

### Confirmação de leitura (CRMLAB-123, D-300/D-301)

- Só nas mensagens PRÓPRIAS, ao lado da hora: ✓ cinza = gravada; ✓✓ azul = lida. Mesmo
  `MessageStatusTick` do atendimento (CRMLAB-67, tokens `chat-meta`/`chat-tick-read`). DM: lida
  quando o outro abriu depois dela; canal: só quando TODOS os membros leram. Mensagem dos outros e
  apagada não levam tique; editada mantém (a referência é o `createdAt`)
- Canal: o hover do tique mostra "Lida por: Nome (abriu dd/mm hh:mm)" e "Ainda não leram: …". O
  horário é a ÚLTIMA abertura do canal (`lastReadAt`), não o instante exato da leitura daquela
  mensagem — daí "abriu". DM: só "Lida"/"Enviada"
- Vem do `readState` de `GET .../messages` (página 1); a tela compara `createdAt` com
  `internalMessageReadStatus`/`internalMessageReaders` (shared). Atualiza pelo WS
  `internal_chat.channel_read`, cujo payload (o "lido até" do leitor) vai para um store e é
  somado ao `readState` (`mergeReadState`) — sem GET por evento e sem polling
- Canal aberto PELA PESSOA (clique ou deep link) e aba visível: mensagem nova de outra pessoa
  chama `POST .../read` de novo (`useMarkReadWhileOpen`, `queries.ts`); aba escondida marca ao
  voltar a ficar visível. Os POSTs são agrupados em 1,5 s (uma rajada = um POST). O canal
  auto-selecionado na entrada continua sem marcar (D-068)

### Buscar usuário (D-101) — iniciar conversa direta

No topo da coluna esquerda, ACIMA dos grupos "Canais" e "Mensagens diretas", um campo de
busca (`SearchInput`, debounce de 300ms) filtra em memória a lista de `GET
/internal-chat/users` (exclui o próprio usuário e inativos, sem paginação — carregada
inteira uma vez). A barra lateral **não** lista usuários permanentemente — só canais e
DMs já abertas. A lista de resultados aparece embaixo do campo **ao focar/clicar nele**
(CRMLAB-110): com o campo vazio mostra TODOS os usuários (ordem por nome, a do backend),
e digitar filtra. Fecha ao selecionar um nome, ao perder o foco ou com Esc; lista longa
rola dentro de uma altura máxima. O item usa `onMouseDown` + `preventDefault` para o
blur do campo não engolir o clique.

Clicar num resultado chama `POST /internal-chat/dms { userId }` (get-or-create
idempotente — clicar de novo num usuário com quem já existe DM só abre a conversa
existente, nunca duplica), seleciona o canal devolvido (mesmo comportamento de clicar
num canal da lista) e a busca é limpa — a partir daí a conversa aparece normalmente no
grupo "Mensagens diretas".

Uma DM mostra o nome do OUTRO participante (`Channel.otherUserName`), nunca o `name`
bruto gravado no canal — dois usuários da mesma DM veem nomes diferentes um do outro.
Sem notificação em tempo real de "nova DM": o destinatário só vê a conversa aparecer
quando a primeira mensagem chega (mesmo evento `internal_chat.new_message` de sempre).

### Estado de leitura do canal (D-068 — fecha a pendência D5 da Onda 5)

- `Channel.unreadCount` agora **zera de verdade**: ao abrir um canal, a tela chama
  `POST /internal-chat/channels/:id/read` (204, idempotente) e depois invalida
  `queryKeys.internalChannels()` — nessa ordem, senão o badge velho volta. É a mesma sequência
  do `useMarkAsRead` do inbox.
- "Abrir" é o **clique do usuário no canal**, não a auto-seleção do primeiro item da lista.
  A ordem dos canais é fixa (`kind ASC, key ASC`), então o auto-selecionado é quase sempre
  `Avisos gerais`: marcá-lo como lido só porque a tela montou apagaria justamente o aviso que a
  pessoa entrou para ver. Entrar em `/internal-chat` não mexe em `channel_reads`.
- Ler o histórico **não** marca como lido: `GET /internal-chat/channels/:id/messages` não tem
  efeito colateral. Rolar para trás não deve apagar o badge de uma mensagem nova.
- `Channel.lastReadAt` (anulável) é a última leitura **deste** usuário: é o que posiciona o
  divisor "novas mensagens". `null` = nunca abriu.
- Mensagem de sistema conta como não lida. Mensagem do próprio usuário nunca conta.

### Badge de não lidas no menu lateral (D-132 — CRMLAB-8)

O item "Chat Interno" da Sidebar (`COMPONENTS.md` — Sidebar) mostra um `Badge` com a soma de
`Channel.unreadCount` de todos os canais (mesma lista de `GET /internal-chat/channels` que a
tela usa, cache compartilhado via `queryKeys.internalChannels()` — sem endpoint novo). Desde o
CRMLAB-143 "Chat Interno" é item solto (o grupo "Comunicação" acabou), então o contador fica
sempre no próprio item; some ao entrar num canal (unread zera) ou ao chegar a zero. Som e notificação
do navegador vêm do aviso de mensagem nova (CRMLAB-116, abaixo) — o badge segue só visual.

**CRMLAB-112 (D-277):** o item **"Atendimento"** ganha o mesmo contador, com a quantidade de
conversas ativas com mensagem não lida que o usuário enxerga (`GET /conversations/unread-count`).
Desde o CRMLAB-202 (D-339) os dois contadores contam **conversas/canais**, não mensagens.
Com a barra **recolhida** os dois contadores continuam com o **número** ("99+" acima de 99) no
canto do ícone de cada item em vez do ponto de 8px.
Atualizam em qualquer tela pelo WS (`conversation.new_message` / `internal_chat.new_message`)
e baixam quando a atendente lê.

### Aviso de mensagem nova (CRMLAB-116, D-284)

O aviso do atendimento (§1, CRMLAB-72) vale também para o chat, em qualquer tela, no mesmo hook
`useNewMessageAlerts`:
- **Sinal:** na lista de canais (mesma query/cache da Sidebar), o `unreadCount` subir junto com o
  `lastMessageAt`; primeira carga é linha de base. Cada canal candidato busca a página 1 das
  mensagens e só avisa se houver mensagem nova de **colega** — sistema (`isSystem`, ex.: pedido de
  aprovação, que segue só no badge), a própria pessoa (inclusive de outra aba) e apagada não avisam.
  Edição/apagamento (`internal_chat.message_updated`) não sobe o contador → nada
- **Som:** aba sem foco ou canal diferente do aberto. **Notificação** (só aba sem foco): título =
  nome do canal ou `otherUserName` da DM, corpo "Nova mensagem"/"N novas mensagens" — nunca o
  texto (D-240). `tag` = `internal-chat:<id>`
- **Canal aberto:** a tela publica `openInternalChannelId` no `message-alerts.store` (limpa ao
  sair). Canal aberto com a aba em foco → nada
- **Deep link:** `/internal-chat?channelId=<id>` abre o canal como um clique (marca como lido);
  relido a cada navegação, não só no mount
- **Título da aba:** soma única com o atendimento — 2 conversas + 1 canal não lidos = "(3)"
- Mesmas preferências de som/notificação do menu do usuário. `platform_operator` e quem não tem a
  rota `/internal-chat` não recebem

### Paginação do histórico (D-069)

`page=1` é a página das mensagens **mais recentes**, com os itens em ordem cronológica
crescente dentro dela; `page=2` é o bloco anterior. A tela abre o canal com **um** request e
rola para o fim — o `fetchTail` de dois requests (ler `totalPages`, depois buscar a última
página) deixa de existir.

---

## 10. Telas de Configuração

### Canais & Equipe (`/settings/channels`) — admin edita, gestor lê
- Dados: `GET /settings/channels` (gestor+) · `PATCH /settings/channels` (admin)
- Uma chamada só devolve os quatro blocos da tela: `channels`, `distributionMode`,
  `autoMessages`, `businessHours` e `team`
- **Conexão WhatsApp:** por canal — nome exibido, `phoneNumberId`, número, ativo/inativo,
  token e segredo do webhook
  - **O segredo nunca volta do servidor.** A tela recebe `apiTokenMasked`
    (`••••••••` + 4 últimos) e `webhookSecretSet: boolean`; o campo de senha nasce **vazio** e
    exibe "configurado"/"não configurado". Não existe "revelar token": não há o que revelar
  - Salvar sem tocar no campo de segredo **preserva** o valor (o campo simplesmente não vai no
    corpo). Para apagar, o botão "Remover token" envia `null` explicitamente. Campo em branco
    nunca é enviado como `""` — o servidor recusa
- **Modo de distribuição:** `manual | round_robin` (rádio). O que muda no produto: em `manual`
  a conversa nova cai na fila "Não atribuídas" e alguém assume (§2)
- **Mensagens automáticas:** saudação e fora-do-horário, cada uma com liga/desliga e texto
  (1..1000). Ligar sem texto é erro de validação — a tela desabilita o "salvar" antes disso
- **Horário de atendimento:** por dia da semana + timezone. Enviar `businessHours` **substitui**
  o objeto inteiro (dia ausente = fechado): a tela sempre manda o estado completo do formulário
- **Equipe:** `team` traz id, nome, papel e status — **sem e-mail e sem alçada** (D-066). É de
  propósito: assim o gestor lê a tela sem depender de `GET /users`, que é admin. Quem precisa
  editar papel ou alçada vai para `/settings/users`. Usuários inativos aparecem marcados
- Gestor vê tudo em modo leitura: campos desabilitados, sem botão salvar. O servidor recusa o
  `PATCH` dele de qualquer forma (403)

#### Conexão por QR — número próprio (Onda 7, Bloco B · D-083 · API_CONTRACTS §6.1)
Bloco dentro do MESMO cartão do canal WhatsApp, **só para admin** (as quatro rotas de QR são
admin: o bloco inteiro é montado dentro do ramo de escrita, então nem o `GET /status` sai para
gestor).

- Dados: `POST /settings/channels/whatsapp/connect` · `GET .../qr` · `GET .../status` ·
  `POST .../disconnect`
- **Termo de aceite obrigatório** (`WhatsAppConnectModal`): risco de banimento do número, uso
  fora dos ToS do WhatsApp é responsabilidade do laboratório, número dedicado (nunca pessoal),
  o celular precisa abrir o WhatsApp a cada ~14 dias, e a mensagem do paciente (dado de saúde)
  passa pelo gateway. Sem a caixa marcada o botão "Conectar" fica desabilitado; o servidor
  recusa com `VALIDATION_ERROR` de qualquer forma
- **Aceite é dado do canal, não do modal**: gravado em `accepted_terms_at/by` no primeiro
  aceite e nunca sobrescrito. Reconexão já aceita **pula o checkbox** e envia corpo vazio
- **Fluxo:** aceite → `connect` devolve o QR (`status: "pairing"`) → a tela faz polling de
  `GET .../qr` a cada ~2s → `status: "connected"` fecha o modal com toast → o cartão passa a
  mostrar `Conectado — <número>`. O polling **para sozinho** em qualquer estado terminal e no
  primeiro erro (`qrRefetchInterval`) — não existe polling infinito
- **QR expirado** (`pairing` → `disconnected`) mostra "gerar novamente"; `503
  CHANNEL_QR_UNAVAILABLE` (gateway não configurado) é estado de operador, com mensagem própria
- **Motivo da última queda (CRMLAB-134, D-307):** desconectado e com `lastDisconnect` no
  `GET .../status`. `logged_out` (401) mostra faixa de atenção (`data-testid="whatsapp-logged-out"`):
  "O WhatsApp encerrou a sessão em <data>. O aparelho foi desvinculado no celular, removido pelo
  WhatsApp ou a conta foi restringida. Confira o celular antes de reconectar: se aparecer 'conta
  restringida', espere o prazo terminar." `other` mostra "Desconectado desde <data> (código N)".
  `manual` não mostra nada. O botão "Conectar WhatsApp" continua lá.
- **Desconectar não desativa o canal** (`is_active` intocado) — são dois controles distintos,
  e a confirmação diz isso explicitamente
- Conectar por QR troca `connection_mode` para `qr`: a partir daí o envio sai pelo gateway
  Evolution. **Volta para `cloud_api` (CRMLAB-138, D-308, supera o "sem caminho de volta"):** o
  cartão "Modo do WhatsApp" (admin) tem as opções QR e API oficial. Escolher a API oficial mostra
  o aviso do que muda (histórico intacto, janela de 24 h, reengajamento inativo) e pede
  confirmação. Sem credenciais guardadas (`cloudApiConfigured: false`), pede ID do número, WABA e
  token, grava pelo `PATCH` e só então chama `PUT /settings/channels/whatsapp/mode`. Com elas
  guardadas, basta confirmar. Erro do servidor aparece no cartão, e a tela relê a configuração.
  **Volta para QR:** com o termo já aceito, "Voltar para QR" (com confirmação) chama só
  `PUT .../mode` com `qr` — não chama `POST /connect`, que abriria outra sessão no Evolution. Se a
  sessão tiver caído, o "Conectar WhatsApp" aparece depois. Sem termo aceito, o caminho é o
  "Conectar WhatsApp" (aceita o termo e pareia). "Salvar WABA" fica desabilitado com o campo vazio
  (o campo vazio não apaga o WABA).
  **QR ainda pareado em `cloud_api`:** aviso no cartão com o número e o botão "Desconectar o QR"
  (com confirmação), lendo `GET .../whatsapp/status`. No WhatsApp, o campo "Token da API" é o token
  da Meta; sem ele, mostra "Não configurado (token da API oficial da Meta; o QR não usa)".

#### Uso e custo do WhatsApp — API oficial (CRMLAB-141, D-312 · API_CONTRACTS §6.2)
Seção própria logo depois de "Conexão de canal", **só quando o WhatsApp está em `cloud_api`**; gestor e admin
(os dois leem o mesmo).

- Dados: `GET /settings/channels/whatsapp/usage?month=YYYY-MM`
- Seletor de mês (`input type="month"`), começa no mês corrente de São Paulo. Formato inválido ou
  mês futuro (o campo vira texto livre no Firefox/Safari) mostra o aviso e não consulta; campo
  apagado volta ao mês corrente; trocar de mês mantém a tabela anterior até o novo chegar
- Tabela com as quatro categorias (Atendimento (serviço), Utilidade, Marketing, Autenticação):
  mensagens, grátis (só serviço; nas outras "—"), preço unitário com até 4 casas, custo estimado
- Rodapé: franquia de atendimento do mês e quanto resta, **total estimado** e o aviso fixo
  "Estimativa calculada pelo CRM com a tabela de preços da Meta. Não é a fatura: confira o valor
  cobrado no Gerenciador de Negócios da Meta."
- Erro de carga: "Não foi possível carregar o uso deste mês." (não esconde a seção)

- **Dispositivos de captura (CRMLAB-184, D-327)** — seção própria, abaixo de Equipe. Admin edita, gestor lê
  - Lista (`GET /settings/capture-devices`): nome, `Chip` do status (Aguardando pareamento / Ativo /
    Revogado), "último envio há X", fotos na fila
  - **Novo dispositivo** (admin): pede o nome → `POST` → modal com o **código grande** (`K7MX-4QPR`),
    contagem regressiva dos 15 min e o passo a passo para o iPhone: 1) abrir `<url>/digitalizar` no
    Safari; 2) Compartilhar › Adicionar à Tela de Início; 3) abrir pelo ícone; 4) digitar o código
  - **Gerar novo código** (admin; também para parear de novo) e **Revogar** (admin, `window.confirm`:
    "O celular para de enviar na hora. As fotos que já estão na fila continuam.")

### Gestão da Operação (`/settings/operation`) — gestor+
- Dados: `GET /operations/overview?queueLimit&decisionsLimit` — **somente leitura**
- Um endpoint, um retrato (D-067): os três blocos vêm do mesmo instante. Não fazer três
  chamadas separadas — a tela exibiria uma fila e uma carga de momentos diferentes
- **Fila agora:** `queue.unassigned` (ativas sem dono) + `queue.waiting` (atribuídas com
  mensagem não lida) e `queue.items` ordenada pela maior espera. Clique na linha leva à
  conversa; o **nome do paciente é link para a ficha** (`/contacts/:id`) quando
  `QueueItem.patientId` existe, e texto puro quando é `null` (§7, D-079)
- **Carga por atendente:** `workload[]` — conversas ativas, mensagens não lidas, propostas em
  aberto e aprovações pendentes. Quem está sem carga aparece **zerado**, não some da tabela
- **Decisões pendentes:** `pendingDecisions` — propostas em `approvalStatus: "pending"`, mais
  antiga primeiro; clique abre o Modal da Proposta (§6), onde [Aprovar]/[Rejeitar] já existem
- Todo tempo chega em **segundos** (`waitingSeconds`, `oldestWaitSeconds`), calculado em UTC no
  servidor (D-021). A tela só formata ("há 1h30") — nunca subtrai datas para obter a espera
- Sem cache no servidor: use `staleTime` curto e refetch ao focar a janela. Nada aqui é
  digitado ou configurável: é tudo derivado de conversas e propostas

### Convênios (`/settings/insurances`) — gestor+ (Onda 7, D-081/D-082)
- Dados: `GET /insurances` (todos os papéis do tenant) ·
  `POST /insurances`, `PATCH /insurances/:id` (gestor+)
- Tabela: nome, razão social, código ANS, tipo (`cooperativa | medicina_grupo | seguradora |
  autogestao | especial`), status
- Criar/editar (modal): nome, razão social, código ANS (`Select` para o tipo, `Toggle` para
  ativo — o `Toggle` só aparece em edição, porque `POST` não aceita `isActive`)
- **Sem `DELETE`:** desativar é `PATCH { isActive: false }` (mesmo padrão de `/catalog`) —
  proposta antiga referencia o convênio usado, apagar quebraria o histórico
- **"Particular" não é uma linha desta tabela** — é a ausência de convênio
  (`insuranceId: null` em `POST /proposals`). O preço por (exame, convênio) fica na aba
  "Preços por convênio" do modal do exame em `/catalog` (§7), não aqui
- Botão "Novo Convênio" e a coluna de ações ficam **ausentes do DOM** para quem não é
  manager/admin (mesmo padrão de `Settings/Channels.tsx`): não há controle de escrita a
  desabilitar porque não existe nenhum — o servidor recusaria o `POST`/`PATCH` de qualquer
  forma (403)

### Finalidades de visita (`/settings/visit-purposes`) — gestor+ (CRMLAB-190, D-330)
Aba "Finalidades" de Cadastros. Arquivo `pages/Settings/VisitPurposes.tsx`.
- Dados: `GET /settings/visit-purposes` · `POST` e `PATCH /settings/visit-purposes/:id`
  (API_CONTRACTS.md §14, "Finalidades da visita")
- Lista na ordem do cadastro: amostra da cor (bloco na cor da finalidade com o nome, como sai na
  agenda), status (Ativa/Inativa), [↑] [↓] para mudar a ordem (troca o `sortOrder` com a vizinha)
  e [Editar]
- Criar/editar (`Modal`): Nome* e **Cor** — grade de 8 amostras da paleta (`radiogroup`, cada
  amostra com o rótulo da cor no `aria-label` e o nome digitado de exemplo); `Toggle` "Ativa" só
  na edição. Nome repetido → erro no campo (`fields.name`)
- **Sem excluir:** inativar tira a finalidade das visitas novas; as que já a usam continuam com ela

### Usuários & Permissões (`/settings/users`) — admin
- Tabela de usuários: nome, email, papel, limite de desconto, status
- Criar/editar (modal): papel + limite desconto
- Log de auditoria (aba)
- **Resetar senha (CRMLAB-186, D-326):** ação por linha, em **todo usuário menos o próprio admin
  logado** (a própria senha é em Minha Conta). Confirmação → `POST /users/:id/reset-password` →
  modal mostra a senha provisória **uma vez**, com botão copiar e o aviso de que ela não aparece
  de novo e de que o usuário vai precisar trocá-la no primeiro acesso. Fechou o modal, a senha
  some (não fica em cache do TanStack Query nem em store)

### Troca obrigatória de senha (`/change-password`) — CRMLAB-186, D-326
- Para quem entrou com senha provisória (`user.mustChangePassword` no login). `RequireAuth` manda
  para cá qualquer outra rota enquanto a flag estiver ligada; sem a flag, esta rota redireciona
  para a home do papel
- Tela solta (sem menu lateral), mesmo visual de `/reset-password`: senha provisória + nova +
  confirmação (`PasswordInput`) → `PATCH /users/me/password` → `POST /auth/refresh` (token sem o
  claim) → desliga a flag no store e vai para a home do papel
- Mesmas regras de tela de Minha Conta (mínimo 10, confirmação igual, nova ≠ atual); a política de
  verdade é a do backend
- Link "Sair" (logout) para quem não quer trocar agora
- Qualquer resposta `403 PASSWORD_CHANGE_REQUIRED` de outra chamada (ex.: sessão restaurada de
  antes do reset) liga a flag no store e cai aqui

### Minha Conta (`/settings/account`) — todos os papéis de tenant

- Nome e e-mail da sessão, só leitura (editar perfil não é deste card)
- **Alterar senha:** senha atual + nova + confirmação → `PATCH /users/me/password`
- Mínimo de 10 caracteres na tela é UX; a política de verdade é `checkPasswordPolicy` no
  backend (D-153), e a mensagem de erro dele é a que aparece no campo
- Confirmação divergente, senha curta e senha igual à atual são barradas antes de sair da tela
- Sucesso avisa por toast que **as outras sessões foram encerradas** — só a que fez a troca
  sobrevive (D-154)
- Deliberadamente para TODOS os papéis: trocar a própria senha não é privilégio de admin
- Recuperação por e-mail ("esqueci minha senha") **não** está aqui — depende de provedor de
  envio, desmembrada em CRMLAB-39

### Personalização (`/settings/theme`) — admin
O cliente escolhe **só** cor principal, cor secundária, fonte, cantos, nome exibido e logo
(D-250). Fundo, superfície e cor do texto **não** aparecem: a página é sempre branca e o texto
sempre escuro; a cor do tema vai para menu, cartões, tabelas e botões.
- 5 temas prontos (cartões com as 2 amostras) → `PATCH /themes/current { accent, accent2 }`
- Cor personalizada: 2 seletores (`Cor principal` / `Cor secundária`, cada um com campo hex
  `#rrggbb`); hex válido salva na hora só a cor mexida
- Fonte (Playfair/Figtree/Sistema) e Cantos (Reto/Suave/Redondo): `SegmentedControl`, salva na hora
- Nome exibido + endereço do logo (URL, usado nos PDFs): botão "Salvar nome e logo"; vazio → `null`
- **Preview:** tela em miniatura (página branca, menu tingido com item ativo branco, cartão com
  tabela, busca, botões, chips de status). Lê os tokens CSS, que `applyTheme` troca ao salvar
- Temas salvos antes da D-250 continuam valendo pelo accent/accent2/fonte/cantos; o
  `bg`/`surface`/`text` guardados são ignorados (sem migração)

---

## 11. Console da Plataforma (`/platform/*`) — ISOLADO

- Identidade visual própria (não usa tema de tenant)
- **Sem acesso:** conversas, pacientes, canais internos de labs (requisito, não configuração)
- Laboratórios Clientes: lista tenants, onboarding, saúde
- Assinaturas & Uso: planos, faturas, excedente de mensagens

### 11.1 Detalhe do Laboratório (`/platform/tenants/:id`) — drill-down, D-102

Não é item de sidebar — chega-se clicando numa linha da tabela de "Laboratórios Clientes"
(`DataTable` já suporta `onRowClick`). Fonte: `GET /platform/tenants/:id`
(`TenantDetail` — API_CONTRACTS.md §5b).

- **Cabeçalho:** nome, slug, badge de plano, badge ativo/inativo, criado em — mesmos campos da
  linha da lista, só que num card maior.
- **Integrações:** um cartão por item de `channels[]` — nome do canal (WhatsApp/SMS/Web/Direct),
  badge conectado/desconectado (`isActive`), modo de conexão (`cloud_api`/`qr`), "conectado
  desde" (`connectedAt`, ou "nunca conectou" se nulo). Nunca mostra número de telefone nem
  token — a tela não tem esse dado (a API não devolve).
- **Saúde de uso:** `StatTile`s reaproveitados de "Assinaturas & Uso" (§Billing) — usuários
  ativos/total, último login, propostas no mês, mensagens no mês. Mesma fonte agregada
  (`usage`), sem nome de paciente nem conteúdo.
- **Ação "Suspender"/"Reativar":** botão cujo rótulo muda conforme `isActive`; abre diálogo de
  confirmação (mudar o acesso de um cliente pagante é ação séria, não é um toggle direto) →
  `PATCH /platform/tenants/:id { isActive }`.
- **Ação "Trocar plano":** select com os planos do catálogo + confirmação →
  `PATCH /platform/tenants/:id { subscriptionPlan }`.
- **Ação "Resetar senha do admin":** fonte é `admins[]` (só e-mails, nunca nome). Zero admins →
  botão desabilitado ("nenhum admin cadastrado"); um → botão direto; mais de um → escolher o
  e-mail antes de confirmar. Confirma → `POST
  /platform/tenants/:id/users/:userId/reset-password` → a senha temporária aparece **uma vez**
  num modal com aviso de que não será mostrada de novo e botão de copiar; o modal não guarda a
  senha depois de fechado.

---

## 12. Decisões (`/decisions`) — número próprio

Gestor+. Página dedicada às propostas com `approvalStatus: "pending"` — o mesmo recorte do bloco
"Decisões pendentes" de Gestão da Operação (§10). Desde o CRMLAB-146 (D-318) é **o** lugar onde o
gestor aprova ou rejeita: o chat interno não tem mais pedido de aprovação. Item solto no trilho.

- Mesmo dado de §10: `GET /operations/overview` (D-067), lendo só `pendingDecisions` — nenhum
  endpoint novo, nenhum cálculo novo
- Lista de cartões (mais antiga primeiro): paciente, % de desconto, total, quem pediu, tempo de
  espera — reaproveita o cartão de §10
- Clique no cartão abre o **Modal da Proposta** (§6)
- Abaixo de cada cartão, [Aprovar] / [Rejeitar] (`components/proposal/ApprovalActions`, que veio do
  chat). Rejeitar exige motivo; auto-aprovação (D-046) e alçada estourada viram toast explicativo.
  Só UX: a alçada é do backend (CLAUDE.md §3)
- Vazio: "Nenhuma decisão pendente"

**Contador na Sidebar — removido no CRMLAB-143 (D-315), de volta no CRMLAB-146 (D-318).** O item
"Decisões" do trilho (no grupo Gestão desde o CRMLAB-150; com o grupo fechado, a soma sobe para o
cabeçalho dele — D-321) mostra um contador (`Badge`) com
`pendingDecisions.total` para quem tem o item no menu (gestor+). Fonte: o MESMO
`GET /operations/overview` (cache do TanStack Query compartilhado com §10 e com esta tela — não é
uma segunda chamada). Fica live porque os eventos WS `approval.requested` e `approval.decided`
(ws.ts) agora também invalidam `queryScopes.operations`, então o contador cai assim que alguém
decide, sem esperar o refetch de 60s. A query é `usePendingDecisions` (hooks/), a mesma do aviso
abaixo.

**Aviso de pedido novo (CRMLAB-146, D-318):** quem decide recebe o aviso de mensagem nova (som +
notificação do navegador, mesmas preferências do §9) quando aparece proposta nova em
`pendingDecisions.items`. Título "Decisões", corpo só a contagem ("Novo pedido de aprovação"),
clique abre `/decisions`. A primeira carga é linha de base; o pedido da própria pessoa não avisa
(ela não pode aprovar, D-046).

---

## 13. Respostas rápidas (`/quick-replies`) — Onda 8 §3

Página própria, **`TENANT_ROLES`** — atendente, gestor e admin criam, editam e apagam.

**Por que não é uma aba de "Canais & Equipe" (§10):** aquela rota é `MANAGER_PLUS`, e
barraria exatamente quem o lead quer que escreva as macros. Também não é o mesmo tipo de
coisa — configurar canal de WhatsApp é ato de administração; escrever resposta pronta é
ferramenta de trabalho diária. Misturar as duas obrigaria a inventar permissão por aba
dentro de uma tela, que é a solução que ninguém consegue auditar depois.

- Lista em cartões: `/atalho` em destaque, título, e o conteúdo em 2 linhas truncadas.
  Fonte: `GET /quick-replies` (§9) — lista inteira, sem paginação
- [Nova resposta] abre formulário inline com `shortcut`, `title` e `content`. O campo do
  atalho mostra o `/` como prefixo fixo: a barra faz parte de como se usa, não do que se
  grava
- Editar reaproveita o mesmo formulário, preenchido. Apagar pede confirmação — é `DELETE`
  real (§9), a linha não volta
- Erro de atalho repetido chega como `VALIDATION_ERROR` com `details.fields.shortcut` e
  marca **o campo**, não um toast genérico
- O formulário **só fecha quando o servidor confirma**. Fechar logo após enviar fazia o
  erro sumir junto com o modal, e a pessoa via só "não salvou" (CRMLAB-47). Título e
  resposta vazios são barrados na tela: o botão fica no rodapé do Modal, fora do `<form>`,
  e o `required` do navegador não roda
- Vazio: "Nenhuma resposta rápida ainda" + o que a funcionalidade faz, porque uma lista
  vazia sem explicação não ensina que existe `/` no Composer

**No trilho da Sidebar** (ícone próprio), junto com as telas de operação — não em
Configuração: quem usa isso é quem atende.

### Uso no Composer (§2)

Digitar `/` **no começo de uma linha** (campo vazio ou depois de Shift+Enter — CRMLAB-106)
abre a lista sobre o Composer, filtrando pelo `/xxx` daquela linha conforme se digita.
Escolher **substitui só o `/xxx`** pelo `content`, mantendo o resto do texto, e o cursor
fica no fim da resposta. Setas navegam, `Enter` escolhe, `Esc` fecha.

A restrição "começo da linha" é deliberada: disparar em qualquer `/` atrapalharia quem escreve
"km/h", "24/48h" ou uma URL. Sem macro que case com o filtro, o menu fecha sozinho e a
`/` fica no campo como texto normal — o atalho nunca sequestra o que a pessoa quis digitar.

---

## Telas do LIS (Onda 10)

Seis telas novas sobre o domínio "Orçamentos do LIS" da Onda 9 (`API_CONTRACTS.md` §5c/§6b/§10-12,
`shared/types/lis.types.ts`). Nenhuma escreve em `lis_budgets` diretamente — a única entrada é a
importação (§14). Filtros de período/atendente/convênio são **globais** entre `/results`,
`/reconciliation` e `/active-search` (D-117, ver `## Estado Global` abaixo): trocar o período em
uma tela e navegar para outra preserva a escolha, porque as três respondem à mesma pergunta
operacional ("como estão os orçamentos deste período").

### 14. Resultados (`/results`) — gestor+

Home do domínio LIS — o "Dashboard" do FluxoLab, redesenhado a partir da referência visual real
da tela equivalente (validação da Onda 10 trouxe screenshots do produto em produção). Duas fontes
de dados coexistem, cada uma com um papel:

- **`GET /lis-budgets/summary`** (período + convênio, §10.2) — KPIs, gráfico de atendentes,
  distribuição por convênio e a base do "Detalhe por atendente". **Suporta filtro de convênio**
  (ao contrário do que a Fase 0 original previa — a referência real tem esse filtro).
- **`GET /reports/executive`** (só período, §5c) — usado **apenas** para "Exportar Relatório
  Executivo": o PDF é o retrato do período inteiro, sem o filtro de convênio da tela (D-116 —
  o PDF nunca pode secretamente refletir um filtro que a próxima pessoa a abrir a tela não vê
  marcado). É por isso que os dois endpoints coexistem em vez de um só fazer as duas coisas.
- **`GET /sales/summary`** (sem `attendantId`, §11) — `byAttendant` entra na tabela de comissão.
- **`GET /settings/commissions`** — percentuais para os cálculos de comissão da tabela.
- **`GET /lis-budgets/pending/summary`** (§16) — carteira em aberto, só para a seção "Busca
  Ativa" do PDF Executivo. **Não é recortada pelo período** (o endpoint só filtra atendente):
  o PDF a rotula como "carteira em aberto" e nunca a compara com a receita do período.

##### PDF Executivo — 4 páginas, marca do tenant

`generateExecutiveReportPdf` (`lib/pdf/executive-report.ts`) recebe um objeto, não só o
relatório: `report` (obrigatório) + `theme`, `previous`, `commission` e `pending` (opcionais).
Cada seção que depende de um opcional some quando ele falta — nunca imprime zero no lugar.

| Página | Conteúdo | Fonte |
|--------|----------|-------|
| 1 — Resumo Executivo | Resultado comercial (3 cartões grandes com variação vs. período anterior), indicadores gerais, comissões, destaques, parecer executivo | `report` + `previous` + `commission` |
| 2 — Equipe | Tabela completa por atendente com comissões (com linha TOTAL), indicadores da equipe, resumo | `commission`; sem ele, cai no top-6 de `report.byAttendant` |
| 3 — Convênios | Tabela por convênio, análise de concentração com semáforo (alta >70%, moderada ≥50%), insight | `report.byInsurance` |
| 4 — Fecho | Evolução mensal (últimos 12), busca ativa, alertas por severidade, conclusão gerencial | `report.monthlySeries` + `pending` |

A cor de TODO o PDF sai de `theme.accent` do tenant (lido do `auth.store`, que já o recebeu no
login — sem request extra). Os primitivos de desenho ficam em `lib/pdf/brand.ts`, usados pelos
**três** PDFs do produto — Executivo, Comissões e Busca Ativa. Quem recebe os três por e-mail
reconhece o laboratório nos três.

##### PDF de Comissões

`generateCommissionReportPdf` (`lib/pdf/commission-report.ts`), retrato, mesma identidade.
Cabeçalho com logo, subtítulo com **os percentuais vigentes** (mudam o resultado, então estão
impressos), a tabela de 10 colunas com linha `TOTAL` e um bloco de fecho com comissão total,
receita recebida e o percentual que a comissão representa dela.

Retrato, não paisagem: a página 2 do Executivo já provou que 10 colunas cabem em A4 retrato a
7 pt, e misturar orientação entre dois relatórios que saem da mesma tela é desconforto sem
contrapartida. O Excel (`lib/excel/commission-report.ts`) mantém as mesmas 10 colunas, agora
com largura definida — sem ela a planilha abre com `#####` e exige arrastar 10 colunas.

**Coerência de base:** `/reports/executive` ignora o filtro de convênio e `/lis-budgets/summary`
o respeita. Com o filtro LIGADO, a tela passa `previous: null` e `commission: null` — misturar
as duas bases num mesmo PDF produziria números que não fecham entre si.

#### Cabeçalho e barra de filtro

A tela usa o `PageContainer` padrão (1600px, CRMLAB-145 — o antigo `wide` de 1440px deixou de
existir): são 4 KPIs, 2 gráficos e uma tabela de 10 colunas. O cabeçalho é o padrão (32px).

- **Cabeçalho** (`PageHeader size="compact"`, 21px): título + a frase "Orçamentos do LIS no
  período selecionado" + os dois botões da tela, **"Importar"** e **"Exportar relatório
  executivo"** (PDF via `GET /reports/executive`, ver acima). Título de painel não compete com o
  número: o maior tipo da tela é o KPI, em 30px.
- **Barra de filtro** — uma faixa `neutral-100` em UMA linha, logo abaixo do cabeçalho:
  `PeriodFilter` (padrão: últimos 30 dias, D-117; o atalho em vigor fica destacado) + `Select` de
  **Convênio** (`GET /lis-budgets/filters`, opção fixa "Todos os convênios" no topo, rótulo ao
  lado e não em cima) — os dois compartilhados com Conferência/Busca Ativa via
  `useUIStore.lisFilters` (D-117). **Sem botão "Limpar período"**: com o atalho destacado, voltar
  ao padrão é clicar em "30 dias" (COMPONENTS.md → `PeriodFilter`).
- **Carimbo da importação**, na ponta direita da MESMA barra: `GET /lis-imports/latest` — nome do
  arquivo + "Importada em <data/hora>"; `null` vira "Nenhuma importação ainda". Fica junto do
  período porque as duas informações respondem à mesma pergunta: de onde vem e de quando é o que
  estou vendo.

#### Grade de KPIs (4 `ResultsKpiCard`)

Valor em `text-metric` (30px, `MoneyDisplay size="metric"`), rótulo em caixa normal — caixa alta
espaçada não acrescenta hierarquia quando o valor já é três vezes maior. Grade 1 / 2 / 4 colunas
(`sm` / `xl`). Enquanto o resumo carrega, a tela mostra o ESQUELETO dos 4 cartões, com a altura
final: um "Carregando..." de uma linha fazia a página saltar quando os dados chegavam.

1. **Total Orçado** — `issued.netValue` (LÍQUIDO, D-278) + `issued.count` ("N orçamentos"). Com
   desconto/acréscimo no período (`issued.discountValue ≠ 0`) a legenda vira "N orçamentos · bruto
   R$ X, desconto R$ Y" ("acréscimo" quando o líquido passa o bruto); sem eles, fica como era.
   Cartão com destaque
   visual (fundo escuro/accent) — é o número âncora da tela. `deltaPct`: variação vs. o período
   **imediatamente anterior de mesma duração** — calculada no CLIENTE com um segundo fetch de
   `/lis-budgets/summary` para esse período anterior (mesmo convênio, sem `attendantId`); sem
   endpoint novo. Compara líquido com líquido; `previous.issued.netValue === 0` → sem `deltaPct` (evita `Infinity`/`NaN`,
   mesma disciplina de `percent()`). O `deltaPct` aparece como pílula (↑ verde / ↓ accent) com a
   legenda "vs. período anterior" — um número de variação sem a base da comparação não se lê.
2. **Em Requisição** — `requisition.totalValue`/`.count` (D-125: orçamentos **convertidos em
   requisição** no período, pagos OU pendentes — **não é** a mesma pergunta de Busca Ativa, §16,
   que é só a fatia sem pagamento) + "N requisições, X% do orçado" =
   `requisition.totalValue / issued.netValue` (0 quando `issued.netValue` é 0; base líquida desde
   a D-278, a mesma do cartão "Total Orçado").
3. **Recebido** — `paid.totalValue`/`.count` + "N pagos, X% do orçado" (mesma fórmula) + barra de
   `paid.conversionQty` (já capada em 100% pelo servidor — a tela nunca reaplica o cap).
4. **Atendentes** — `byAttendantDetail.length` (quantos atendentes tiveram orçamento no
   período) + rótulo "N com orçamento no período".

Cada cartão carrega `data-kpi="<rótulo>"` no elemento raiz — é o gancho do E2E. Ler o rótulo e
subir um nível no DOM (como o fluxo 17 fazia) amarra o teste à profundidade da marcação: mover o
rótulo para junto do ícone derrubou os quatro cartões sem que nenhum número tivesse mudado.

#### Gráficos

Três cartões, na mesma moldura dos KPIs (`rounded-lg`, borda `neutral-200`, `shadow-sm`): a
evolução ocupa a largura inteira logo abaixo dos KPIs, e embaixo uma grade de 12 colunas com **7**
para o ranking de atendentes (é o que cresce com o tamanho do time) e **5** para o donut (que não
muda de tamanho com o dado).

- **Evolução do faturamento:** área sobreposta com as TRÊS séries de `monthlySeries`
  (`GET /reports/executive` §5c) — total orçado (`issuedNetValue`, líquido, D-278), em requisição
  e recebido — nos últimos 12 meses
  terminando no mês do período. Sobreposta, **nunca empilhada**: os três números já se contêm, e
  a soma deles não significa nada; o que se lê é a distância vertical entre as curvas, que é a
  perda de uma etapa do funil para a seguinte. Cores: `accent-2-800` / `accent-2` / `accent` —
  três degraus separáveis do próprio tema, sem inventar matiz fora dele. Eixo X em `mes/AA`.
  Como `/reports/executive` não aceita filtro de convênio (D-116), com o filtro ligado o cartão
  diz em nota que a série considera todos os convênios — a tela nunca deixa um gráfico responder
  a uma pergunta diferente da que o filtro faz sem avisar.

- **Faturamento por atendente:** barras horizontais, `byAttendantDetail` (D-122 — TODOS os
  atendentes, não só o top 6 de `byAttendant`) ordenado por `paidValue` desc. Eixo em `MoneyDisplay`
  (variante `thousands` para caber). Altura = 34px por atendente (mín. 200px): o gráfico cresce
  com o time em vez de espremer doze pessoas em 160px.
- **Distribuição por convênio:** donut (`byInsurance`, top 6 por `paidValue`) + legenda com nome,
  valor e "% do total exibido". A base é o **RECEBIDO** (`paidValue`), não o orçado: o gráfico
  responde de onde vem o dinheiro que ENTROU, e o orçado de um convênio que nunca paga não diz
  nada sobre receita. Convênio com `paidValue: 0` não vira fatia. Quando `paid.totalValue` for
  maior que a soma das fatias, uma linha extra "Outros" fecha a diferença
  (`paid.totalValue - soma`) — nunca inventa um valor negativo (`Math.max(0, …)`). O fecho usa o
  KPI "Recebido" porque é a MESMA janela das fatias; fechar contra o orçado somaria duas janelas
  diferentes.

#### Detalhe por atendente (tabela de comissão)

Combinação, feita no CLIENTE, de `byAttendantDetail` (orçado/pago/conversão) + `salesSummary
.byAttendant` (vendas de exames/check-up) + `commissionSettings` (percentuais) — por
`attendantId`. **Nenhum endpoint novo faz esse join** (D-122): `lis_budgets` e `sales` são
domínios de leitura separados por design (D-108/D-112), e a tela é o único lugar que precisa da
visão combinada.

Colunas: Atendente · Orçado (`issuedCount`) · Recebido (`paidValue`, `MoneyDisplay`) ·
Conversão % (`paidCount / issuedCount`, capado em 100%, mesma fórmula do agregado) · Comissão
sobre orçamento (`paidValue × commissionBudgetPct / 100`) · Vendas de exames · Comissão sobre
exames (já vem calculada em `byKind.exams.commissionValue`) · Vendas de check-up · Comissão sobre
check-up · **Comissão total** (soma das três comissões da linha). Linha **TOTAL** ao final,
somando cada coluna — nunca recalculada de outro jeito que não seja a soma das linhas exibidas.
Atendente sem venda no período aparece com as colunas de venda zeradas (`0`), não ausente da
tabela — a base é `byAttendantDetail` (todo atendente com orçamento), `LEFT JOIN` com vendas.
**Ordenação (CRMLAB-199):** todas as colunas ordenam pelo cabeçalho (`DataTable` ordenável). A
tabela abre na ordem do servidor (recebido desc). A linha TOTAL fica fora, sempre no fim, e o PDF
e o Excel de comissão seguem a ordem do servidor.

Badge **"% Comissão: X%"** ao lado do botão de exportar mostra `commissionBudgetPct` (o percentual
usado na coluna "Comissão sobre orçamento" desta mesma tabela — os outros dois percentuais
aparecem no cabeçalho de suas próprias colunas).

**Exportar** (dois botões lado a lado, "Comissão em PDF" e "Comissão em Excel" — D-123, sem
componente de menu novo): geram no CLIENTE a partir da MESMA tabela já montada (nunca um segundo
fetch). PDF via `jspdf`/`jspdf-autotable` (mesmo padrão dos outros dois relatórios, paisagem por
ter mais colunas); Excel via `xlsx` — uma aba, mesmas colunas da tabela, linha TOTAL ao final,
nome de arquivo `comissoes-<startDate>-<endDate>.xlsx`.

- **Sem dado no período:** `EmptyState` no lugar dos cartões/gráficos/tabela — "Nenhum orçamento
  importado neste período.", a dica "Troque o período acima ou importe a planilha do LIS para ver
  os números." e o botão **"Importar planilha"**, que abre o mesmo modal do cabeçalho. Período sem
  movimento é estado normal, não falha — e tela vazia é convite para agir, não aviso.

#### Faturamento por médico solicitante (CRMLAB-198, D-336; requisições na D-338)
Cartão depois do detalhe por atendente, na mesma moldura. Fonte: `GET /lis-budgets/by-doctor`
(API_CONTRACTS §10.2), com o período e o filtro de convênio da tela. Componente
`components/lis/DoctorRevenueTable.tsx`. **Desde a D-338 (CRMLAB-200)** os números vêm de todas as
requisições do Bitlab, com ou sem orçamento. Uma nota abaixo do título diz: "Todas as requisições
do LIS, com ou sem orçamento. Em requisição = paciente + convênio, pela data da requisição.
Recebido = pagamentos do paciente." Por isso o total do cartão não bate com os KPIs de orçamento
do topo da tela.

- **Cabeçalho do cartão:** título "Faturamento por médico solicitante", o `Select` de representante
  e a ordenação pelos cabeçalhos da tabela:
  - **Representante:** "Todos os representantes" + a lista de `useVisitationResponsibles`. Escolher
    um manda `responsibleId`, e só ficam os médicos cadastrados daquela carteira;
  - **ordenação (CRMLAB-199):** clicando no cabeçalho de qualquer coluna (`DataTable` ordenável).
    Abre por Em requisição, do maior para o menor (D-338 item 4; era Recebido). Médico e Representante ordenam de A a Z, e as linhas
    "Sem médico" ficam no fim. O seletor "Ordenar por" saiu.
- **Tabela (`DataTable`):**
  - **Médico:** o nome, com "CRM 12345/SC" embaixo. A linha `no-doctor` aparece como "Sem médico
    (CRM 1)", com "Sem pedido médico ou solicitado pela enfermagem" embaixo. A linha sem os dados do
    médico aparece como "Sem médico informado". As duas ficam em itálico;
  - **Representante:** `responsibleName` ou "—";
  - **Requisições:** número;
  - **Em requisição:** `MoneyDisplay`;
  - **Recebido:** `MoneyDisplay`;
  - **% do recebido:** `paidValue / totals.paidValue`; "—" quando o total é 0.

  Linha com `doctorId` é clicável e abre a ficha `/visitation/doctors/:id`. Há uma linha **TOTAL**
  no fim, com `totals`.
- **[Exportar em Excel]** (CRMLAB-199), no cabeçalho do cartão:
  - gera `faturamento-medicos-<startDate>-<endDate>.xlsx` no cliente (`xlsx`, sem novo fetch, como o
    Excel de comissão), em `lib/excel/doctor-revenue-report.ts`;
  - leva as **linhas da tela**: mesmo período, convênio e representante, na **ordem da tela**;
  - colunas Médico, Conselho, CRM, UF, Representante, Requisições, Em requisição, Recebido e % do
    recebido, com os valores como número, mais a linha TOTAL;
  - o botão fica desabilitado sem linhas.
- **Vazio:** "Nenhuma requisição com médico neste período." Com representante escolhido: "Nenhum
  médico desta carteira com requisição no período."
- **PDF Executivo:** a seção "Médicos solicitantes" fica depois de "Convênios e Dependência
  Comercial". É o top 10 por **em requisição** (só quem tem valor em requisição; era por recebido
  até a D-338) destes mesmos dados, sem o filtro de representante, com as colunas Médico,
  Requisições, Em requisição, Recebido e % do valor em requisição. Sem
  linhas, a seção não sai. Com o filtro de convênio ligado, também não sai: o PDF é o retrato do
  período inteiro, e a regra é a mesma do comparativo e das comissões.

#### Modal Importar (usado em `/results` e `/reconciliation`)

- `UploadDropzone` aceita **um único `.xlsx`**, convertido para base64 no cliente →
  `POST /lis-imports { fileName, contentBase64 }` (§10.1). Arquivo maior que 10 MiB é recusado
  **antes do upload** (checagem local, mesmo teto do servidor `LIS_IMPORT_MAX_BYTES`) — evita
  gastar banda com um arquivo que o servidor rejeitaria de qualquer forma.
- Enquanto processa: spinner com "Importando planilha..." (pode levar alguns segundos — chunks
  no servidor). Sem barra de progresso real: o servidor responde uma vez, no fim.
- Sucesso: resumo `rowsAccepted`/`rowsRejected` do `LisImport` retornado + toast; fecha o modal e
  invalida as queries de `lis-budgets`/`lis-imports`/`reports`.
- Erro `VALIDATION_ERROR` com `details.reason`: mensagem específica por `reason` —
  `pdf_disguised` → "este arquivo é um PDF, não uma planilha"; `missing_column` → "a planilha
  precisa ter a coluna ORÇAMENTO"; `empty` → "a planilha não tem nenhuma linha de dado". Nunca
  um "erro genérico" para esses três casos — são os três jeitos reais de uma planilha do Santé
  vir errada.
- `MEDIA_TOO_LARGE` (413): mesma mensagem do teto local, caso a checagem do cliente falhe por
  algum motivo (extensão errada no tamanho, etc.).

#### "Limpar base" (purge) — admin apenas

- Botão em `/results` (área de administração da tela, não no fluxo normal de leitura) abre
  diálogo pedindo para **digitar `LIMPAR`** num campo de texto antes de habilitar o botão de
  confirmação — mesma string exigida pelo servidor (`POST /lis-imports/purge { confirm:
  "LIMPAR" }`, §10.1). Digitar qualquer outra coisa mantém o botão desabilitado; a tela não
  chama o servidor para "adivinhar" se a confirmação está certa.
  **Motivo do dígito exato (não um checkbox):** apagar toda a base de orçamentos do LIS do
  tenant é irreversível — a barreira de UI espelha a barreira do servidor de propósito (D-109),
  para que nem um clique automatizado nem um clique apressado do próprio admin passe batido.
- Sucesso: toast + invalida todas as queries de `lis-budgets`/`reports`; a tela volta ao estado
  "Nenhum orçamento importado ainda". O `LisImport` de `kind: "purge"` aparece no histórico de
  "Última atualização" como qualquer outro evento.
- Botão **ausente do DOM** para quem não é admin (mesmo padrão de `Settings/Insurances.tsx`,
  §10) — não existe controle de escrita para desabilitar porque o papel não vê a área.

### 15. Conferência (`/reconciliation`) — gestor+

Listagem crua e paginada dos orçamentos importados — a tela de "olhar linha por linha", para
quem a home (§14) não responde. Fonte: `GET /lis-budgets` (§10.2).

- **Filtros** (compartilhados com §14/§16 via D-117): `PeriodFilter` (janela de **emissão**),
  atendente, convênio, busca por nome de paciente (`SearchInput`, debounce 300ms).
- **Tabela** (`DataTable` + `Pagination`, §Compartilhados): número, emitido em, paciente,
  convênio principal, valor total, atendente, nº requisição, valor pago, pago em. Colunas de
  data usam `DateDisplay`; valores usam `MoneyDisplay`.
- **Ordenação** por cabeçalho de coluna (`sortBy`/`order` — só `issuedOn`, `number`,
  `totalValue`, conforme o contrato); as demais colunas não ordenam pelo servidor e não fingem
  que ordenam (sem seta de ordenação nelas).
- Linha sem `paidValue`/`paidOn` (ainda não pago) mostra "—" nas duas colunas — não `R$ 0,00`,
  que sugeriria pagamento de valor zero em vez de ausência de pagamento.
- Botão **[Importar]** reaproveita o mesmo modal de §14 (mesmo componente, duas entradas).
- Vazio (filtro sem resultado): "Nenhum orçamento neste filtro" — distinto de "nenhuma
  importação ainda" (§14), que é vazio por ausência total de dado.

### 16. Busca Ativa (`/active-search`) — atendente · gestor · admin (CRMLAB-207, D-343)

Fila de cobrança: orçamentos com requisição emitida mas **sem pagamento recebido**. Fonte:
`GET /lis-budgets/pending` + `GET /lis-budgets/pending/summary` (§10.2).

- **Quem vê (D-343):** atendente, gestor e admin, **a mesma tela para os três** — carteira inteira
  do laboratório, valores em R$, filtro de atendente e Exportar PDF. O representante não vê.
  No trilho é item **solto, logo abaixo de "Digitalizações"** (saiu do grupo Gestão, também para
  o gestor: uma entrada só).

- **Sem cartões de topo** (D-334). Os cartões de contagem por faixa saíram: com o backlog antigo
  a faixa `30+` concentrava quase tudo e eles não respondiam a nenhuma pergunta da gestão.
- **Período (D-334):** `PeriodFilter` no topo, o **mesmo período** de Resultados e Conferência
  (`useUIStore.lisFilters`, D-117), abrindo nos últimos 30 dias. Recorta pela data de emissão
  (`issuedOn`), a mesma que conta os dias em aberto. Período inválido não dispara a busca.
- **Filtros:** atendente + `ageBand`, locais da tela (não entram no estado compartilhado).
- **Tabela:** número, paciente, convênio principal, valor total, atendente, nº requisição, valor
  da requisição, emitido em, `AgeBadge` (dias em aberto + a faixa, com tom crescente de urgência
  conforme a faixa — nunca cor isolada sem o número ao lado, D5 acessibilidade).
- Ordenação fixa por `daysOpen DESC` (o mais antigo primeiro) — **sem** seletor de ordenação
  nesta tela: é uma fila de cobrança, não um relatório para reordenar à vontade.
- Vazio: "Nenhum orçamento em aberto" — estado bom (fila zerada), tela mostra com tom positivo,
  não como ausência de dado.

##### Mensagem de busca ativa pelo WhatsApp (CRMLAB-213, D-345)

- Última coluna, **"WhatsApp"**: botão-ícone (`MessageCircle`, `aria-label` "Enviar mensagem de
  busca ativa para <paciente>"). Abaixo dele, quando já houve envio, a marca **"Enviada
  dd/mm/aaaa hh:mm · <primeiro nome>"** (`activeSearchMessage`; tom positivo, texto — nunca só cor).
- **Desabilitado com `Tooltip`** do motivo: `whatsappBlocker: "no_proposal"` → "Orçamento sem
  proposta no CRM"; `"no_phone"` → "Proposta sem conversa de WhatsApp vinculada"; modelo
  `ACTIVE_SEARCH_TEMPLATE` fora de `GET /whatsapp/templates` → "Modelo de mensagem ainda não
  aprovado pela Meta". A lista de modelos é lida uma vez pela tela (`useWhatsAppTemplates`).
- Clique → `Modal` "Enviar mensagem de busca ativa": paciente, nº do orçamento e a **prévia** do
  texto exatamente como sai (`previewTemplate(body, activeSearchTemplateVariables(<nome do usuário
  logado>))`, quebras de linha preservadas); aviso "Já enviada em … por …" quando houver marca.
  Botões "Cancelar" e "Enviar" (desabilitado enquanto envia).
- Enviar → `POST /proposals/:id/active-search-message`. Sucesso: toast "Mensagem enviada.", fecha
  e recarrega a fila (a marca aparece). Erro: o modal fica aberto com o aviso em texto, com as
  mesmas mensagens da Nova conversa para os códigos do WhatsApp (`CONVERSATION_ALREADY_ASSIGNED`
  diz com quem está; modelo fora da lista recarrega os modelos); `CONFLICT` `no_phone` →
  "Proposta sem conversa de WhatsApp vinculada".
- Reenviar é o mesmo clique (sem bloqueio). **Sem filtro** de contatado.
- O PDF da Busca Ativa **não** muda.

##### PDF de Busca Ativa

`generateActiveSearchPdf` (`lib/pdf/active-search.ts`), **paisagem** — ao contrário dos outros
dois PDFs. São 6 colunas de texto livre (paciente, convênio e atendente disputando a mesma
linha) e é a lista que a equipe imprime para trabalhar em cima; em retrato os nomes truncavam.
A identidade é a mesma: os primitivos de `brand.ts` se viram na largura que receberem.

Traz o potencial de recuperação em cartões grandes (valor, contagem, ticket médio), a
distribuição por faixa etária com o percentual de cada uma, e a fila de trabalho.

Dois cuidados que valem mais que o layout:

- **O PDF cobre a fila inteira, não a página atual.** A tela pagina de 20 em 20; exportar sem
  refazer o fetch mandaria 20 de 148 linhas para quem for cobrar. O fetch vai **de 100 em 100**
  (`fetchAllPendingLisBudgets`, teto `limit` da API, §10.2) até `pagination.totalPages`: até o
  CRMLAB-209 pedia `limit: 1000` numa chamada só, a API recusava e o botão nunca funcionou.
- **Os filtros ligados vão impressos** no topo, o período sempre (D-334). Uma lista filtrada por
  atendente que não diz isso vira, na mão de quem recebe, "a carteira inteira".

### 17. Vendas (`/sales`) — TENANT_ROLES, recorte por atendente (D-112)

Lançamento de vendas avulsas de exame/check-up e o cálculo de comissão. Fonte: `GET /sales`,
`POST /sales`, `DELETE /sales/:id`, `GET /sales/summary` (§11).

- **Atendente** vê e lança **só as próprias vendas** — o filtro de atendente da tela nem aparece
  para esse papel (o servidor já recorta por `attendants.user_id`, mas a tela não pede um dado
  que o próprio atendente não escolhe). Login de atendente **sem vínculo** em `attendants`
  (D-112 — vínculo é manual, feito em `/settings/attendants`, §18) recebe
  `SALE_ATTENDANT_NOT_LINKED` ao tentar lançar: mensagem explícita "seu usuário ainda não está
  ligado a um atendente — peça a um gestor para vincular em Configurações → Atendentes", nunca
  um erro genérico de formulário.
- **Gestor/admin** veem e lançam venda para qualquer atendente do tenant — campo "Atendente"
  (`Select`) aparece só para esses papéis, populado por `GET /attendants?active=true`.
- **Cartão de resumo:** `GET /sales/summary` — `byKind` (exames/check-up: contagem, valor,
  `commissionValue`) + `totalValue` + `commissionTotal`. `commissionValue` já vem calculado pelo
  servidor a partir dos percentuais de `/settings/commissions` (§19) — a tela nunca multiplica
  percentual localmente.
- **Lançar venda** (formulário/modal): data (não futura), código (opcional), valor (`> 0`),
  exames (opcional), tipo (`exames | check-up`). Sucesso invalida a lista e o resumo.
  - **Lançamento em série (CRMLAB-149):** o modal só fecha pelo × ou por Cancelar (clique fora e
    Esc não fecham — `Modal dismissible={false}`). Ao lançar, ele continua aberto e limpa tipo,
    código, valor e exames, mantendo atendente e data para a próxima venda.
  - **Exames** é um seletor do catálogo do laboratório (D-247), não texto livre: o gatilho mostra
    "Selecione exames…" ou "N exame(s) selecionado(s)"; ao abrir, busca por nome, sinônimo ou
    código (`GET /exams?active=true&search=…`, a mesma busca server-side do catálogo) e lista os
    exames **agrupados por categoria**, com os sinônimos embaixo do nome e o código à direita.
    Clicar marca/desmarca. Os escolhidos aparecem como chips removíveis abaixo do campo.
  - O **valor** continua digitado: é o valor total da venda, sem preço por exame.
  - O que vai para `exams` no `POST /sales` é o texto com os **nomes** dos escolhidos separados
    por `, ` (contrato inalterado).
- **Apagar:** confirmação simples ("apagar esta venda?") — é `DELETE` real, sem histórico
  dependente (§11); atendente só vê o botão nas próprias linhas, gestor/admin em todas.
- **Filtros:** período (`soldOn`), tipo, e atendente (só para gestor/admin).

### 18. Atendentes (`/settings/attendants`) — gestor+

Cadastro do atendente do LIS, com vínculo opcional a um login do CRM (D-112). Fonte:
`GET /attendants`, `POST /attendants`, `PATCH /attendants/:id` (§12).

- **Tabela:** nome, status (ativo/inativo), usuário vinculado (`userName` ou "— sem login —"
  quando `userId` é `null`). Busca por nome (`?search=`, sem caixa/acento).
- **Criar/editar (modal):** nome + seletor opcional de usuário. A lista de logins vem de
  `GET /settings/channels` (`team`, §6/D-066) — **não** de `GET /users`, que é admin apenas e
  bloquearia o gestor de montar o seletor (a rota desta tela é gestor+). `team` já traz id/nome/
  papel/status de todo o tenant; a tela filtra localmente por papel de laboratório
  (`attendant | manager | admin`) e ativo. Nome duplicado por `foldedName`
  (espaço/caixa não contam) → `CONFLICT`: mensagem "já existe um atendente com esse nome",
  campo marcado — nunca cria uma segunda linha silenciosamente.
- **Desvincular login:** no modal de edição, limpar o seletor de usuário e salvar envia
  `userId: null` — desliga o vínculo sem apagar o atendente (útil para desfazer vínculo errado
  da migração do Santé, D-120).
- **Sem `DELETE`** (D-004, mesmo padrão de `/catalog` e `/settings/insurances`): desativar é
  `PATCH { isActive: false }`. Atendente inativo continua aparecendo (com o vínculo histórico
  em `lis_budgets`/`sales`), só sai dos seletores de "atendente ativo" de outras telas.
- Botão "Novo Atendente" e coluna de ações **ausentes do DOM** para quem não é gestor/admin.

### 19. Comissão (`/settings/commissions`) — gestor lê, admin edita

> **Desde o CRMLAB-56 (D-194)** este formulário é a seção 6 da página **Regras** (§21), e
> `/settings/commissions` redireciona para `/settings/rules#comissoes`. O item "Comissão" saiu do
> menu. Regras e permissões abaixo continuam valendo.

Percentuais de comissão sobre venda de exame e de check-up (D-113 — antes viviam em
`localStorage` no FluxoLab, agora por tenant). Fonte: `GET /settings/commissions`,
`PATCH /settings/commissions` (§6b).

- **Três campos numéricos** (`commissionBudgetPct`, `commissionExamsPct`,
  `commissionCheckupPct`): 0 a 100, até 2 casas decimais. `commissionBudgetPct` fica visível
  nesta tela mas **não é usado por nenhum cálculo desta onda** (`GET /sales/summary` só aplica
  `commissionExamsPct`/`commissionCheckupPct`) — é comissão sobre orçamento conciliado, que só
  passa a valer na Onda 13 (D-119). A tela não esconde o campo (ele já existe no contrato e o
  admin pode querer configurar com antecedência), mas o rótulo indica "usado a partir da
  conciliação de orçamentos".
- Tenant sem configuração prévia recebe os defaults do servidor (2,00 / 1,50 / 1,50) sem gravar
  nada — a tela não distingue esse caso de uma configuração explícita: os três campos aparecem
  preenchidos do mesmo jeito.
- **PATCH parcial:** salvar envia só os campos alterados (o formulário rastreia dirty fields);
  campo fora de 0–100 é `VALIDATION_ERROR` com `details.fields`, marcado no campo, sem submeter.
- Gestor vê os três campos **desabilitados**, sem botão salvar (mesmo padrão de leitura de
  `/settings/insurances` para quem não edita) — o servidor recusaria o `PATCH` de qualquer
  forma (403, `details.requiredRoles: ["admin"]`).

### 20. Integração LIS (`/settings/lis-integration`) — gestor vê, admin edita (CRMLAB-52, D-185)

Configura a sincronização dos orçamentos pela API do Bitlab. Grupo "Configurações" da sidebar,
rótulo "Integração LIS", `requiredRoles: MANAGER_PLUS`. Fonte: `GET/PATCH
/settings/lis-integration` e `POST /settings/lis-integration/sync` (API_CONTRACTS.md §10.3).

- **Cartão "Situação"**, no topo: um `Chip` + texto.
  - `positive` "Sincronizando a cada {intervalo} · última às HH:MM", quando `enabled` e
    `lastError` nulo. `intervalSeconds` vira "30 s", ou "N min" quando é minuto cheio (D-249);
    com `intervalSeconds: 0` (agendador desligado, hml) o chip diz "Ligada · só pelo
    "Sincronizar agora"";
  - `attention` com o `lastError` em destaque, quando há erro;
  - `inactive` "Desligada", quando `!enabled`.
  Abaixo, "Última sincronização com sucesso: DD/MM HH:MM" e "Dados atualizados até: DD/MM
  HH:MM" (`watermark`), ou "Nunca" nos dois.
- **Chave de acesso:** campo senha com o `apiKeyMasked` como placeholder, mais [Salvar chave] e
  [Remover chave] (confirmação "A sincronização será desligada"). O campo nunca é
  pré-preenchido com o valor, que não existe no cliente. Colar e salvar envia só `apiKey`.
- **`Toggle` "Sincronizar automaticamente"** (`enabled`), desabilitado com a dica "Salve uma
  chave primeiro" quando `!apiKeySet`.
- **[Sincronizar agora]** (primário): desabilitado com spinner enquanto `running` ou durante a
  chamada. O resultado vira toast:
  - `completed`: "{received} orçamentos recebidos · {proposalsWon} propostas ganhas", ou
    "Nenhuma alteração desde a última sincronização";
  - `failed`: `error.message`.
  O cartão "Situação" se atualiza pelo `settings` da resposta. `CONFLICT lis_sync_running` →
  toast "Já existe uma sincronização em andamento".
- **Gestor** vê tudo **desabilitado**, menos [Sincronizar agora], que é manager+ (mesmo padrão
  de leitura de §19).
- Rodapé: "Os orçamentos sincronizados aparecem em Conferência e no histórico de importações
  (origem: API)". O histórico de `/results` (§14) mostra `kind: "sync"` como "API" em vez do
  nome do arquivo.
- **Cartão "Requisições" (CRMLAB-200, D-338)**, depois da chave e do toggle. Fonte:
  `settings.requisitions` do mesmo `GET`. Usa a mesma chave e o mesmo liga/desliga.
  - Texto fixo: "Todas as requisições do LIS, com ou sem orçamento. Alimentam o faturamento por
    médico e a curva ABC.";
  - um `Chip`:
    - `attention` com o `lastError`, quando há erro;
    - `inactive` "Carga inicial: N%", enquanto `initialLoad.done` é falso e `nextDay` não é nulo. O
      percentual são os dias lidos entre `since` e hoje;
    - `inactive` "Carga inicial não feita", quando não começou;
    - `positive` "Em dia · {total} requisições", quando terminou sem erro;
  - abaixo: "Atualiza às 07:00 e 13:00" (`scheduleTimes`), ou "Só pelo botão" quando `[]`, e
    "Última sincronização com sucesso: DD/MM HH:MM";
  - **[Sincronizar requisições agora]** (secundário): manager+, desabilitado sem `enabled` ou
    enquanto `requisitions.running`. A chamada responde na hora (202). O toast diz "Sincronização
    de requisições iniciada", e a tela consulta o `GET` a cada 5 s enquanto `running`. `CONFLICT
    lis_requisitions_sync_running` → toast "Já existe uma sincronização de requisições em
    andamento".

### 21. Regras (`/settings/rules`) — todos veem, gestor/admin editam (CRMLAB-56, D-190..D-194)

Onde o laboratório define as regras do funil. Grupo "Configurações" da sidebar, rótulo "Regras",
`requiredRoles: TENANT_ROLES`. Fonte: `GET/PATCH /settings/funnel-rules` (API_CONTRACTS.md §6c) e,
na seção 6, `GET/PATCH /settings/commissions` (§6b).

Cada seção é um cartão com título e descrição curta. Um único [Salvar regras] envia **só o que
mudou** (diff contra o `GET`); comissão e feriados têm endpoint e permissão próprios.

**Abas (CRMLAB-144, D-316).** As seções ficam em 4 abas (`SegmentedControl` "Grupos de regras",
logo abaixo do cabeçalho), em vez de uma rolagem só:

| Aba | Seções (`id` da âncora) |
|-----|--------------------------|
| **Funil** (padrão) | Origem das propostas (`origem`), Automação do funil (`automacao`), Movimentação manual (`travas`), Carga do LIS (`carga-lis`) |
| **Mensagens** | Mensagem de envio (`mensagem`), Reingajamento (`reingajamento`), Alerta de tempo de resposta (`alerta-resposta`), Primeiros contatos (`primeiro-contato`) |
| **Comercial** | Descontos e aprovação (`descontos`, só com "Criar pelo CRM" ligado), Comissões (`comissoes`, gestor+) |
| **Feriados** | Feriados (`feriados`) |

- A aba **Comercial** some quando não há o que mostrar (atendente com "Criar pelo CRM" desligado).
- Todas as seções continuam montadas; a aba inativa fica só escondida. Trocar de aba **não perde**
  o que foi digitado.
- O [Salvar regras] é **um só** para Funil + Mensagens e aparece nas duas abas. Se o que impede o
  salvar está na outra aba, ao lado do botão aparece "Há um campo a corrigir na aba {aba}.". Erro
  de campo devolvido pelo servidor abre a aba do campo.
- Âncora `#secao` na URL abre a aba da seção e rola até ela — `/settings/commissions` continua
  redirecionando para `/settings/rules#comissoes`, que agora abre a aba Comercial.

A ordem das seções dentro de cada aba é a da tabela; a descrição de cada uma segue abaixo.

1. **Origem das propostas** — dois `Toggle`: "Nascer do orçamento do Bitlab" e "Criar proposta
   manualmente no CRM (itens pelo catálogo)". Não dá para salvar com os dois desligados (aviso no
   cartão; o servidor também recusa).
2. **Automação do funil** — um `Toggle` por automação, com o prazo ao lado (`Input` numérico,
   desabilitado quando a automação está desligada): Requisição → Negociação; Pagamento → Ganho;
   Orçamento enviado há **X dias** → Follow-up; Negociação sem pagamento há **Y dias** →
   Follow-up; Follow-up há **Z dias** → Perdido (motivo "Silêncio"); Alerta de "Novo orçamento"
   parado há **N minutos** (`Input` "Minutos", 5..43200, com a dica "= N h" — D-267); Lembrete
   de proposta parada há **N dias** desde a criação (CRMLAB-102, D-272, padrão desligado, 15),
   com o erro "Use até {N − 1} dias: a perda automática está em {N}" quando as duas estão ligadas e o lembrete
   não é menor (bloqueia [Salvar regras]; o servidor também recusa). Mais o `SegmentedControl` "Contar em dias corridos | dias úteis". Nota
   no cartão (desde o CRMLAB-59, D-205): "Os prazos contam desde que o cartão entrou no estágio e
   são conferidos a cada poucos minutos. Dias úteis: segunda a sexta, sem descontar feriados."
3. **Movimentação manual (travas)** — `Toggle` "Reabrir Ganho/Perdido" + caixas "Atendente" /
   "Gestor" (o admin sempre pode, dito no texto); `Toggle` "Pular etapas"; `Toggle` "Exigir
   motivo ao marcar Perdido"; `Toggle` "Gestor pode mover card de outra atendente".
4. **Mensagem de envio** (`Settings/SendMessageSection.tsx` desde o CRMLAB-95, D-265) — um
   cartão por modelo, de 1 a 5: `Input` "Nome do modelo", `TextArea` do texto, os botões de
   variável (`{paciente}`, `{numero_orcamento}`, `{valor}`, `{convenio}`) que inserem no fim do
   texto, erro em tempo real (`validateSendMessageTemplates`: tamanho, nome repetido, variável
   desconhecida) e a **pré-visualização** com dados de exemplo, pela mesma
   `renderSendMessageTemplate` que o envio vai usar. O primeiro leva o chip "Padrão"; os outros têm
   [Tornar padrão] (move para o topo). [Subir]/[Descer] reordenam, [Remover] some com um modelo
   só, [Adicionar modelo] some com 5. Salva junto com o formulário (a lista vai inteira no diff).
5. **Descontos e aprovação** — **só aparece com "Criar pelo CRM" ligado** (o valor salvo). Texto da
   regra (dentro da alçada aprova sozinha; acima vai para o gestor) e os limites padrão por perfil
   (`DEFAULT_DISCOUNT_LIMIT`). O limite de cada pessoa se edita em Usuários & Permissões — link
   para o admin.
6. **Comissões** (`id="comissoes"`) — o formulário que era de `/settings/commissions` (§19), sem
   mudança de regra. Só gestor/admin veem a seção; só admin edita.

**Desde o CRMLAB-62 (D-211..D-214)**, duas seções a mais (componentes
`Settings/ReengagementSection.tsx` e `Settings/HolidaysSection.tsx`):

- **Reingajamento da conversa** (`id="reingajamento"`, depois da "Mensagem de envio") — faz
  parte do formulário das Regras (salva no mesmo [Salvar regras], chave `reengagement`). Para o
  1º e o 2º: `Toggle`, `Input` de horas ("Horas sem resposta" / "Horas depois do 1º") e
  `TextArea` "Mensagem", desabilitados com o disparo desligado. O 2º fica travado ("Ligue o 1º
  reingajamento para usar o 2º") com o 1º desligado, e desligar o 1º desliga o 2º junto. Texto
  vazio bloqueia salvar. Cada mensagem tem o botão `{paciente}` (insere a variável), a
  **pré-visualização** com o nome de exemplo "Maria Souza" (→ "Maria") e erro, que também bloqueia
  salvar, para variável desconhecida ou mensagem só com a variável (D-266). Nota: vale só para conversa aberta e WhatsApp por QR Code, respeita o
  horário de funcionamento (link para Canais) e não envia em feriado. Gestor/admin leem os
  canais (`useChannelSettings`): WhatsApp na API oficial → aviso "Inativo para este canal".
- **Alerta de tempo de resposta** (`id="alerta-resposta"`, logo depois do reingajamento,
  CRMLAB-84, D-254, `Settings/ResponseAlertSection.tsx`) — no formulário (chave `responseAlert`).
  `Toggle` "Destacar paciente sem resposta há X minutos" e `Input` "Minutos sem resposta"
  (1 a 1440, desabilitado com a regra desligada). Fora da faixa: "Informe um número inteiro de 1 a
  1440" e [Salvar regras] travado. Nota: só destaca, conta só no horário de funcionamento (link
  para Canais) e não conta feriado; automática não é resposta; encerrada não entra.
- **Primeiros contatos no WhatsApp** (`id="primeiro-contato"`, logo depois do alerta de resposta,
  CRMLAB-134, D-306, `Settings/FirstContactLimitSection.tsx`) — no formulário (chave
  `firstContactLimit`). `Toggle` "Limitar primeiros contatos por hora" (nasce **ligado**) e `Input`
  "Máximo por hora" (1 a 60, padrão 8, desabilitado com a regra desligada). Fora da faixa: "Informe
  um número inteiro de 1 a 60" e [Salvar regras] travado. Nota explica primeiro contato, que vale
  para a conexão por QR e que conversa em que o paciente já escreveu nunca é barrada.
- **Feriados** (`id="feriados"`, fora do formulário, antes de Comissões) — fonte
  `GET/POST/DELETE /settings/holidays` (§6d), salvo na hora. Seletor de ano (‹ 2026 ›), lista
  "Do laboratório" (com [Remover] para gestor/admin) e lista "Nacionais" (só leitura, Carnaval e
  Corpus Christi incluídos). Gestor/admin incluem com `Input` de data + descrição e [Incluir
  feriado]; data repetida volta como erro no campo. Atendente só vê.

**Quem edita:** gestor e admin editam as seções 1–4. A **atendente vê tudo desabilitado**, sem
[Salvar regras], e não vê a seção 6. Erro de campo (`details.fields`) aparece no campo pelo
caminho (`automation.sentToFollowUp.days`); chave que a tela não conhece vira toast geral.

**Efeitos em outras telas (valem já neste card):**
- "Criar pelo CRM" desligado: some "Novo Orçamento" do Atendimento e "Novo atendimento" do
  pipeline; `/budget/new` mostra o aviso em vez do formulário; o modal da proposta só mostra o
  desconto quando ele é maior que zero (D-193).
- Travas (D-192): o seletor "Mudar estágio", os botões "Avançar", "Marcar como Ganho/Perdido" e o
  arrastar do kanban só oferecem o que `checkTransition` aceita para quem está logado; proposta
  fechada ganha "Reabrir em…" quando a regra deixa; o formulário de perda aceita confirmar sem
  motivo quando o motivo não é exigido.

---

## Visitação Médica (épico CRMLAB-85)

### Perfis na Visitação (CRMLAB-189, D-329)

- **Atendente:** o grupo "Visitação Médica" **não aparece** e as rotas `/visitation/*` redirecionam
  para a tela inicial dela (o servidor também responde `403`).
- **Representante:** Agenda, Médicos e a ficha — tudo **já recortado pelo servidor** à carteira dele
  (e às visitas em que ele é o responsável). Não vê "Carteiras". Os seletores de responsável
  mostram **só ele** (desabilitados); o filtro por responsável não aparece (nem na Agenda, nem em
  Médicos).
- **Gestor/admin:** tudo, mais a tela **Carteiras** (§22c) e o filtro "Sem responsável / responsável
  inelegível" em Médicos.
- **Seletores de responsável** (médico e visita) listam só perfis **elegíveis** (representante,
  gestor, admin), a partir de `GET /conversations/assignees` filtrado por `role`
  (`VISITATION_RESPONSIBLE_ROLES`). Fonte das regras de tela: `pages/Visitation/visitation-access.ts`.

### 22. Médicos (`/visitation/doctors`) — representante (carteira) · gestor · admin (CRMLAB-86, D-255 · D-329)

Cadastro de médicos solicitantes. Grupo **"Visitação Médica"** da Sidebar (ícone `MapPinned`),
item "Médicos" (ícone `Stethoscope`), `requiredRoles: VISITATION_ROLES`. Fonte: `/doctors`
(API_CONTRACTS.md §13); responsáveis de `GET /conversations/assignees` (usuários ativos do
laboratório, qualquer papel — `GET /users` é admin-only). A Agenda (`/visitation/agenda`, §23,
CRMLAB-87) vem antes no mesmo grupo. Arquivo `pages/Visitation/Doctors.tsx`.

- **Topo:** `PageHeader` "Médicos" + [+ Novo médico] (todo papel vê o botão).
- **Filtros** (empilham no celular): `SearchInput` "Buscar por nome ou CRM" (debounce, vai em
  `?search=`); `Select` "Todos os responsáveis" + "Sem responsável / responsável inelegível"
  (`?unassigned=true`, D-329) + usuários elegíveis (`?responsibleId=`) — **só gestor/admin**;
  `SegmentedControl` Ativos | Inativos | Todos (abre em **Ativos**). Mudar filtro volta à página 1.
- **Lista:** a partir de `md`, `DataTable` com Nome (+ especialidade embaixo), CRM (`12345/SC`),
  Clínica, Telefone, Responsável, Status (`Chip` Ativo/Inativo) e Ações ([Editar] [Inativar] ou
  [Reativar]). Abaixo de `md`, **cartões** com as mesmas informações e os mesmos botões (a tabela
  rolaria na horizontal e esconderia as ações). `Pagination` de 20 em 20. Vazio: "Nenhum médico
  encontrado".
- **Formulário** (`Modal` "Novo médico"/"Editar médico", grade de 2 colunas que vira 1 no
  celular): Nome*, CRM (só números), UF do CRM (`Select` com as 27 UFs), Especialidade,
  Clínica/consultório, Endereço, Telefone/WhatsApp, E-mail, Secretária/contato, Melhor dia e
  horário para visita, Responsável pela carteira* (D-329: obrigatório, só perfis elegíveis; o
  responsável atual desativado aparece como "Nome (inativo)" para não trocar a carteira sozinho;
  para o representante o campo vem fixo nele mesmo), Observações.
  Antes de enviar, a tela barra nome vazio, CRM sem UF e responsável vazio. Vazio vai como `null`.
- **Erros:** `DOCTOR_CRM_ALREADY_EXISTS` marca o campo CRM com "CRM já cadastrado para {nome}." —
  ou, se o existente está inativo, "…(inativo). Reative o cadastro em vez de criar outro." — e o
  modal fica aberto. `VALIDATION_ERROR` com `details.fields` marca o campo; o resto vai para o
  toast genérico (`useApiErrorHandler`).
- **Inativar/Reativar:** sem confirmação (é reversível); toast "Médico inativado"/"Médico
  reativado" e a lista recarrega.
- **O nome do médico** (na tabela e no cartão) é link para a ficha (§22b, CRMLAB-89).
- **CRMLAB-211 (D-344) — conselho:** no formulário, antes do número, `Select` "Conselho" com CRM,
  CRN, CRO, CRBM e Outro (padrão CRM). Os rótulos do número e da UF passam a ser "Número do
  conselho" e "UF do conselho". Onde a tela mostrava "CRM 12345/SC" (lista, cartão, topo da ficha,
  busca do médico na proposta) passa a mostrar o conselho do médico ("CRN 1234/SC"; `OUTRO` aparece
  como "Conselho 1234/SC"). A mensagem do 409 vira "Número já cadastrado para {nome}.".
- **CRMLAB-188 (D-328):**
  - Filtros a mais: `Select` "Todas as especialidades" (`?specialtyId=`, de
    `GET /doctors/specialties`) e `Select` "Curva ABC: todas | A | B | C" (`?abcClass=`).
  - Coluna/cartão mostram o **selo ABC** (`AbcBadge`: `Chip` A positive, B attention, C inactive) ao
    lado do nome, com `Tooltip` "Base: R$ X nos últimos 12 meses, calculado em dd/mm". Sem cálculo
    ainda: sem selo.
  - Gestor/admin veem [Recalcular curva ABC] no topo (`POST /doctors/abc/recalculate`, toast com as
    contagens).
  - **Formulário** (`DoctorModal`) em seções com título: **Dados do médico** (Nome*, CRM, UF,
    Especialidade — `Select` da lista ativa + "+ nova especialidade" para gestor/admin, que abre um
    campo inline e cria pela API; Aniversário dia/mês/ano; Telefone/WhatsApp; E-mail; Responsável;
    Observações), **Clínica** (Clínica/consultório; Atende particular: Não informado/Sim/Não;
    Consultas/mês; Particulares/mês; Valor da consulta), **Horário para representante** (linhas com
    7 caixas de dia + início + fim, [+ faixa] e [remover]; "Observação de horário" = texto antigo),
    **Parceria** (É parceiro; Parceiro desde; Anotações), **Endereço** (CEP — ao completar 8 dígitos
    consulta o ViaCEP no navegador e preenche os campos vazios, falha em silêncio —, Logradouro,
    Número, Complemento, Bairro, Cidade, UF; o endereço texto antigo aparece como nota só leitura) e
    **Secretária** (Nome, Aniversário, Telefone/WhatsApp, Anotações). O modal rola por dentro.
    Validação local espelha a do servidor (aniversário, particulares ≤ total, faixa com dia e
    início < fim); `VALIDATION_ERROR` com `fields` marca o campo.
  - **CRMLAB-195 — erro nunca fica escondido:** como o modal rola por dentro, o campo marcado
    pode estar fora da vista. Sempre que a validação barra o envio (local ou `VALIDATION_ERROR`
    com `fields`), o modal **rola até o primeiro campo com erro** (ordem da tela), põe o foco nele
    (se não estiver desabilitado) e mostra o toast `attention` "Corrija: {rótulos dos campos}"
    (ex.: "Corrija: Nome, Responsável pela carteira"). Vale para Cadastrar e Salvar.

---

### 22c. Carteiras (`/visitation/portfolios`) — gestor · admin (CRMLAB-189, D-329)

Item **"Carteiras"** (ícone `Briefcase`) do grupo "Visitação Médica", depois de "Médicos";
`requiredRoles: MANAGER_PLUS`. Fonte: `GET /doctors/portfolios`, `GET /doctors?responsibleId=` /
`?unassigned=true` e `POST /doctors/transfer` (API_CONTRACTS.md §13). Arquivo
`pages/Visitation/Portfolios.tsx`.

- **Lista de carteiras:** uma linha por responsável (nome, perfil, "N médicos · M ativos") e, no fim,
  a linha **"Sem responsável / responsável inelegível"** com o balde `unassigned`. **Corte A/B/C
  (CRMLAB-193, D-333 item 7):** cada linha — inclusive o balde — mostra "A n · B n · C n" dos médicos
  **ativos**, mais "sem classe n" quando houver médico ainda não classificado. Sem a chave `abc`
  (servidor antigo), nada.
- **Clicar numa linha** abre, ao lado (embaixo no celular), os médicos daquela carteira (até 100,
  por nome) com **checkbox** em cada um e "Selecionar todos".
- **[Transferir selecionados]** abre o `Modal` "Transferir médicos": `Select` "Novo responsável"
  (perfis elegíveis, menos o dono atual), checkbox "Levar junto as visitas futuras agendadas" e
  [Transferir]. Sucesso: toast "N médicos transferidos (M visitas)" e as listas recarregam.

### 22d. Relatório de Visitação (`/reports/visitation`) — representante (os dele) · gestor · admin (CRMLAB-193, D-333)

Item **"Relatório de Visitação"** (ícone `FileBarChart2`, o mesmo de Resultados — `NavIcon`
`visit-report`) no grupo **Gestão**, depois de "Resultados" (a Busca Ativa saiu do grupo, D-343); `requiredRoles: VISITATION` (a
atendente não vê, e a rota redireciona). Fonte: `GET /visitation-reports/summary` e
`GET /visitation-reports/stale-doctors` (API_CONTRACTS.md §14b); finalidades de `GET
/settings/visit-purposes`, representantes de `useVisitationResponsibles`. Fórmulas: BUSINESS_RULES
§15b. Arquivo `pages/Reports/Visitation.tsx`.

- **Barra de filtro** (mesmo padrão de Resultados): `PeriodFilter` (padrão: **mês corrente inteiro**,
  dia 1 ao último dia), `Select` **Representante** (só gestor/admin; "Todos"), `Select`
  **Finalidade** ("Todas") e `Select` **Curva ABC** ("Todas | A | B | C"). Para o representante, um
  texto "Seus números: sua carteira e as visitas em que você é o responsável." no lugar do seletor.
- **Cards** (`ResultsKpiCard`, grade de 4 + 3): Agendadas, Realizadas, Canceladas, Não recebidas;
  **Taxa de realização** (com barra de progresso), **Duração média** ("27 min", legenda "N visitas com
  check-in e check-out") e **Cobertura** (barra; legenda "V de C médicos ativos visitados"). `null` →
  "—".
- **Por representante** (`DataTable`): Representante, Carteira, Visitados, Cobertura, A, B, C
  (cada um "v/c"), Realizadas, Reagend., Cancel. Botão **[Exportar CSV]**.
- **Visitas por finalidade:** barras horizontais (Recharts, `components/analytics/chartTokens`),
  cada barra na cor `--color-purpose-<chave>-dot` da finalidade. Vazio → "Sem visita no período."
- **Evolução:** linhas (Recharts) de total e realizadas por balde; `SegmentedControl` Semana | Mês.
- **Médicos sem visita há mais de X dias:** campo numérico X (padrão 60, 1–730), lista
  (`DataTable`): Médico (link para a ficha), Classe, Responsável, Última visita, Dias sem visita
  ("Nunca visitado" quando nulo). Respeita Representante e Curva ABC, não o período nem a
  finalidade. Botão **[Exportar CSV]**. Aviso quando `truncated`.
- **CSV** gerado no navegador (`lib/csv.ts`): `;`, UTF-8 com BOM, decimal com vírgula, células
  iniciadas por `= + - @` prefixadas com `'`.
- Período inválido: aviso do próprio `PeriodFilter` e nenhuma consulta.

### 22b. Ficha do médico (`/visitation/doctors/:id`) — representante (carteira) · gestor · admin (CRMLAB-89, D-261 · D-329)

Aberta pelo nome na lista de Médicos; fora da Sidebar (`inSidebar: false`), `requiredRoles:
VISITATION_ROLES`. Fonte: `GET /doctors/:id` e a linha do tempo de `GET /doctors/:id/timeline`
(API_CONTRACTS.md §13). Arquivo `pages/Visitation/DoctorProfile.tsx`.

- **Topo:** `PageHeader` com o nome, "CRM 12345/SC · Especialidade" embaixo, breadcrumb
  Médicos › Ficha do médico, `Chip` "Inativo" quando for o caso e [Editar] (abre o mesmo `Modal`
  da lista, `DoctorModal`).
- **Dados:** cartão com clínica, endereço, telefone, e-mail, secretária, melhor dia e horário,
  responsável (grade de 3 → 2 → 1 coluna) e as observações embaixo. Campo vazio mostra "—".
- **Linha do tempo:** título "Linha do tempo" + [+ Registrar interação]. Um cartão por item, do mais
  novo para o mais antigo, e [Carregar mais] enquanto o servidor devolver `nextCursor` (as páginas
  se acumulam; `useInfiniteQuery`).
  - **Visita:** "Visita" + `Chip` do status + data/hora; "Presencial · com Ana · 35 min · 2 anexos";
    motivo (cancelada/não recebeu); o trecho do relato; link **[Abrir visita]** →
    `/visitation/agenda?visit=<id>`, que abre o `Modal` "Visita" direto (§23).
  - **Registro manual:** tipo (Ligação/E-mail/WhatsApp/"Visita (registro manual)", D-347) + data/hora, a descrição, "Registrado por
    X · editado por Y", e [Editar] [Excluir]. Excluir pede confirmação (`window.confirm`).
  - Vazio: "Nenhuma interação ainda".
- **Registrar/editar interação** (`Modal`): Tipo, Data e Hora (abrem com agora; no editar, com o
  registro) e Descrição*. A tela barra descrição vazia; `VALIDATION_ERROR` com `fields` (ex.: data
  no futuro) marca o campo.
- **Médico de outro laboratório ou inexistente:** "Médico não encontrado" (nunca "sem permissão").
- **CRMLAB-188 (D-328):** o cartão de dados vira **seções** — **Dados do médico** (especialidade,
  aniversário, telefone com link **WhatsApp** `wa.me`, e-mail, responsável, observações),
  **Clínica**, **Horário para representante** (faixas "Ter, Qui · 13:30–15:00" + observação de
  horário), **Parceria**, **Endereço** (estruturado; sem ele, o texto antigo) e **Secretária** (com
  link WhatsApp). Selo ABC no topo, com o mesmo tooltip da lista. Seção sem nenhum dado mostra
  "Não informado".
- **CRMLAB-192 (D-332) — a linha do tempo vira feed** (itens em `pages/Visitation/DoctorFeed.tsx`):
  - **Filtro** acima da lista: chips de escolha única **Tudo · Visitas · Ligações · WhatsApp ·
    E-mail** (`role="radio"`); trocar recomeça a lista com `?types=`.
    "Visitas" mostra as da Agenda e as registradas à mão (D-347).
  - **Visita:** `PersonAvatar` + nome do responsável, data/hora, finalidade (`PurposeDot` + nome) ·
    modo, `StatusBadge` (selo da Agenda). Linha "Check-in às 13:20 de 06/10 · Check-out às 13:55 de
    06/10 · 35 min" (só o que houver). **Relato** com rótulos "O que foi apresentado", "Feedback do
    médico", "Objeções" (campo vazio não aparece; cada campo `line-clamp-4`) e [Ver mais]/[Ver menos]
    quando algum passa de 4 linhas. Anexos: imagem em **miniatura** 64×64 (baixada pelo download
    autenticado) e PDF com ícone + nome; clicar abre como no modal da visita (PDF em nova aba,
    imagem baixa). [Editar relato] (só `agendada`/`realizada`) troca o relato por três `TextArea` +
    [Cancelar] [Salvar relato] (`PATCH /visits/:id/report`, só o que mudou). [Abrir visita] continua.
  - **Comentários** embaixo de cada item (visita e registro): lista "Nome · data · (editado)" + texto;
    [Editar] só no próprio, [Excluir] no próprio ou para o admin (`window.confirm`). Campo
    "Escreva um comentário" (até 2000) + [Comentar]. Editar troca o texto por `TextArea` + [Salvar]
    [Cancelar].

- **CRMLAB-198 (D-336) — Faturamento (LIS):** seção logo depois das seções de dados, antes da linha do tempo, com a fonte
  `GET /doctors/:id/revenue`:
  - três números dos últimos 12 meses: **Requisições**, **Em requisição** e **Recebido**;
  - abaixo, "Última requisição em 20/11/2026" e a nota "Base da curva ABC: valor em requisição em
    12 meses" (D-338; era recebido);
  - com `matched: false`: "Sem CRM e UF no cadastro: o faturamento do LIS é ligado ao médico pelo
    CRM + UF." e o botão [Editar].

#### Formulário de proposta — médico do cadastro (CRMLAB-188, D-328)
Em Novo orçamento (`SummaryColumn`) e na edição da proposta (`ProposalModal`), o campo "Médico
solicitante" ganha uma **busca no cadastro** (`DoctorPicker`: digita nome ou CRM, lista até 8 médicos
ativos de `GET /doctors/lookup?search=` — rota aberta a todo papel do laboratório, sem recorte de
carteira, D-329 item 12). Escolher vincula `doctorId` e preenche o texto com o
nome; [desvincular] limpa só o vínculo. Texto livre continua possível sem vínculo.

---

### 23. Agenda de visitas (`/visitation/agenda`) — representante (escopo) · gestor · admin (CRMLAB-87, D-256 · repaginada no CRMLAB-92, D-262 · D-329)

Item **"Agenda"** (ícone `CalendarDays`) do grupo "Visitação Médica", antes de "Médicos";
`requiredRoles: VISITATION_ROLES`. **Representante (D-329):** a semana já vem recortada pelo
servidor (médicos da carteira + visitas em que ele é o responsável); o filtro "Responsável" some e
o responsável da visita nova/editada é ele mesmo (seletor fixo). Fonte: `/visits` (API_CONTRACTS.md §14); médicos de
`GET /doctors?active=true&limit=100&sortBy=name`; responsáveis de `GET /conversations/assignees`.
Arquivos em `pages/Visitation/`: `Agenda.tsx` (página, filtros e modais), `AgendaWeek.tsx`
(grade), `AgendaList.tsx`, `AgendaRail.tsx` (coluna de resumo), `AgendaMobile.tsx`,
`agenda-ui.tsx` (cores de finalidade e de status, selo/ícone de status, avatar, lanes) e
`agenda-dates.ts` (datas no fuso do navegador; o fio é ISO UTC). Cores: `--color-agenda-*`,
`--color-purpose-*` (blocos, CRMLAB-190) e `--color-visit-*` (status) — DESIGN_TOKENS.md.
Finalidades de `GET /settings/visit-purposes` (todas; a tela filtra as ativas onde precisa).

Tela **full-bleed** (sem `PageContainer`): conteúdo à esquerda e, a partir de **1280px**, a
**coluna de resumo** de 280px à direita. Abaixo de 1280px a coluna some e clicar numa visita abre o
`Modal` "Visita". Abaixo de `md` (768px) a tela vira a **visão por dia** do celular.

- **Dados:** a semana (segunda 00:00 a segunda 00:00, local) vem **inteira** do `GET /visits`
  (`from`/`to` só). Filtros e contagens são feitos **na tela** sobre ela (D-262 item 4).
- **`?visit=<id>`** (o [Abrir visita] da ficha do médico, CRMLAB-89): com a coluna de resumo, a
  visita é selecionada nela e a grade vai para a semana da visita; sem a coluna, abre o `Modal`.
  Fechar limpa o parâmetro.
- **Topo:** `PageHeader` compacto "Agenda de visitas" + [+ Nova visita] (hoje às 9h se a semana é
  a atual; senão a segunda às 9h).
- **Toolbar:** grupo unido [‹] [Hoje] [›] (`aria-label` "Semana anterior"/"Próxima semana"; na
  Mês, "Mês anterior"/"Próximo mês") + período ("05 – 11 de out. 2026" / "28 set. – 04 out. 2026";
  na Mês, "outubro de 2026"); à direita, o seletor **Semana | Mês | Lista** (Mês: CRMLAB-191, D-331).
- **Filtros:** chips de status (são filtro e legenda: ponto + rótulo + contagem da semana inteira;
  todos ligados; clicar desliga), chips de **finalidade** (CRMLAB-190, D-330: mesma mecânica —
  ponto na cor da finalidade + nome + contagem da semana; multisseleção, todos ligados, clicar
  desliga; aparecem as ativas e as inativas que têm visita na semana), chips de responsável (avatar + primeiro nome, seleção única; com
  mais de 6 usuários vira seletor) e o seletor "Médico: Todos".
- **Semana:** grade 07h–20h × seg–dom, 1 hora = 64px, rótulo da hora na linha. Cabeçalho do dia
  fixo ao rolar (número em círculo, dia da semana, "3 visitas"/"sem visitas"); sáb/dom com fundo
  levemente cinza; **hoje** com o número no círculo da cor do tema, coluna tingida e a **linha do
  agora** (vermelha, atualiza a cada minuto). A visita não tem duração prevista: o **bloco ocupa
  1 hora** a partir do início, **na cor da finalidade** (CRMLAB-190, D-330 — revê a D-262):
  linha 1 "HH:MM Médico" com o **ícone de status** à esquerda (relógio = agendada, ✓ = realizada,
  ✕ = cancelada, ⊘ = não recebeu; o nome do status vai no `aria-label`/`title`), linha 2 o nome da
  finalidade. Cancelada e "não recebeu": nome riscado e bloco com opacidade reduzida. Visitas a menos de 1 h uma da outra viram **lanes**
  que recuam 28% (sem dividir a coluna). Clicar no vazio abre "Nova visita" na hora ou meia hora
  clicada; o "+" escondido de cada hora faz o mesmo pelo teclado. Semana vazia: cartão "Nenhuma
  visita nesta semana" sobre a grade (com filtros: "Nenhuma visita com esses filtros" + [Limpar
  filtros]). Carregando: esqueleto.
- **Mês (CRMLAB-191, D-331):** grade seg–dom com as semanas que tocam o mês (4–6 linhas; dias de
  fora do mês esmaecidos, com as visitas deles). Um `GET /visits` cobre da segunda da 1ª semana à
  segunda depois da última (≤ 42 dias). Cada dia: número (hoje no círculo da cor do tema; clicar
  leva à Semana do dia) e até **3 cartões** na cor da finalidade — ícone de status + "HH:MM Médico"
  + avatar do responsável (finalidade e status no `aria-label`/`title`; cancelada/não recebeu
  riscado e com opacidade). Com 4+, mostra 2 e **"+N"**, que leva para a **Semana** daquele dia.
  Clicar no cartão abre a visita (coluna de resumo ou `Modal`); clicar no vazio do dia abre "Nova
  visita" naquele dia às 09:00. Filtros e chips valem sobre o mês carregado; a coluna de resumo
  diz "Resumo do mês". Mês vazio: cartão "Nenhuma visita neste mês" (com filtros, o de sempre).
- **Arrastar para reagendar (desktop, CRMLAB-191, D-331):** HTML5 drag-and-drop nativo. Só fica
  arrastável (`draggable`, cursor de mão) a visita **agendada sem check-in**; o representante, só as
  em que é o responsável. Na **Mês**, soltar em outro dia mantém a hora; na **Semana**, soltar troca
  dia e hora com **encaixe de 30 min** (topo do cartão, meia hora mais próxima, 07:00–20:30). A
  coluna/dia sob o cartão fica destacada. Soltar no mesmo lugar não faz nada. O cartão muda na hora
  e chama `POST /visits/:id/reschedule` com `reason: null`; sucesso → toast "Visita reagendada para
  Qui, 08/10 às 14:00" com **[Desfazer]** (8 s, reagenda de volta). 409 → toast "Esta visita não
  pode mais ser reagendada (já tem check-in ou foi encerrada)." e o cartão volta; erro de rede
  volta o cartão e mostra o erro padrão. Teclado: o [Reagendar] continua sendo o caminho.
- **Lista:** a mesma semana; cabeçalho do dia fixo ("Quinta, 01 de out." + contagem); linha em
  colunas Horário · Médico (+ finalidade, com o ponto na cor dela) · Local (clínica do médico ou,
  sem ela, o tipo da visita) · Responsável (avatar + nome) · selo do status. A linha tem uma
  **faixa à esquerda na cor da finalidade**; cancelada/não recebeu com o nome riscado e opacidade
  reduzida.
- **Coluna de resumo (≥ 1280px):** "Resumo da semana" (total + barra de distribuição por status,
  sem filtros) e, embaixo, **"Hoje"** (as visitas de hoje com os filtros; se a semana na tela não é
  a atual, o dia é buscado à parte) ou, com uma visita selecionada, **"Detalhes da visita"**:
  quando, horário (com check-in/out: "Cheguei 09:05 · Saí 09:50 (45 min)"), tipo, local,
  responsável, motivo. Ações pelo estado: agendada sem check-in → [Cheguei] [Reagendar]
  [Cancelar]; com check-in → [Saí] [Cancelar]; realizada → [Registrar relato] e [Agendar retorno]
  (se houver data de retorno); sempre "Abrir visita completa" e, se aberta, "Médico não recebeu".
  Não existe "marcar como realizada": realizada só nasce do [Saí] (D-258). Reagendar, cancelar e
  "não recebeu" abrem o `Modal` da ação (motivo/nova data). Fechar ou trocar de semana volta para
  "Hoje".
- **Celular (< `md`):** cabeçalho "Agenda" + mês(es), botão de filtros (abre `Modal` com os mesmos
  filtros e um contador dos ativos) e [+]; faixa da semana com ‹ › e os 7 dias (ponto = tem
  visita; hoje tingido; o selecionado na cor do tema); título do dia + contagem; lista do dia em
  cartões **na cor da finalidade** (ícone + rótulo do status no topo, nome do médico, finalidade,
  especialidade · local, responsável; cancelada/não recebeu riscado e com opacidade). Tocar abre
  o `Modal` "Visita". Seletor **Semana | Mês** abaixo do cabeçalho (CRMLAB-191, D-331): na Mês, a
  faixa vira o mês em grade (‹ › "Mês anterior"/"Próximo mês", um **ponto** por dia com visita,
  dias de fora do mês esmaecidos) e tocar no dia mostra a lista daquele dia embaixo. Sem arrastar.
- **Nova/Editar visita** (`Modal`): Médico*, Responsável* (abre com o usuário logado),
  **Finalidade*** (CRMLAB-190: só as ativas; a atual inativa aparece como "Nome (inativa)"; abre
  vazia ao criar, e o "Agendar retorno" traz a da visita anterior se ainda ativa), Tipo (modo),
  Data* e Hora* (só ao criar), Objetivo/pauta. Médico/responsável inativo da visita aparece como
  "Nome (inativo)". `VALIDATION_ERROR` com `fields` marca o campo.
- **Visita aberta** (`Modal` "Visita"): médico (CRM, especialidade), selo do status, data/hora,
  finalidade (ponto na cor + nome), tipo, responsável, quem agendou, pauta, motivo do encerramento (com quem e quando) e o
  **histórico de datas**. Enquanto `agendada`: [Médico não recebeu] [Cancelar visita] [Reagendar]
  [Editar]. Encerrada: só leitura.
- **Reagendar:** nova data e hora + motivo opcional. **Cancelar / Médico não recebeu:** motivo
  obrigatório (a tela barra vazio antes de enviar). `VISIT_ALREADY_CLOSED` → toast "A visita já
  foi encerrada por outra pessoa." e a agenda recarrega.

**Registro da visita (CRMLAB-88, D-258)** — tudo no mesmo `Modal` "Visita", pensado para o celular:

- **Check-in/out com um toque:** bloco "Registro" no topo, com um botão primário de largura total
  no celular. Antes do check-in: [Cheguei]. Depois: "Em visita desde 14:05" + [Saí]. Realizada:
  "Check-in 14:05 · Check-out 14:50 · Duração 45 min" (`visitDurationMinutes`, `formatMinutes`).
  Cancelada/não recebeu com check-in feito mostra só o check-in. `VISIT_NOT_CHECKED_IN` /
  `VISIT_ALREADY_CLOSED` → toast e a visita recarrega.
- **Depois do check-in** o botão [Reagendar] some (a API recusaria com `VISIT_ALREADY_CHECKED_IN`).
- **Relato** (com a visita `agendada` ou `realizada`): três `TextArea` ("O que foi apresentado",
  "Feedback do médico", "Objeções") + `Input` de data "Data de retorno" + [Salvar relato]
  (`PATCH /visits/:id/report`, só os campos que mudaram). Cancelada/não recebeu: só leitura, e a
  seção some se estiver vazia.
- **Próximo passo:** com "Data de retorno" gravada, [Agendar retorno] abre "Nova visita" com o
  médico, o responsável e o tipo desta visita, e a data de retorno às 09:00. Nada é criado até
  o usuário confirmar.
- **Anexos:** lista (nome, tamanho, quem anexou) com [Baixar] e [Excluir] (`window.confirm`).
  Baixar busca com o token (`fetchAuthenticatedBlob`): PDF abre em nova aba, imagem baixa com o
  nome original. [Anexar arquivo] abre o seletor com `accept="image/*,application/pdf"`; a tela
  barra antes de enviar o que não é imagem/PDF da allow-list (`isVisitAttachmentMimeType`) ou passa
  de 15 MiB, e esconde o botão no 20º anexo. Cancelada/não recebeu: só [Baixar].

---

## 24. Digitalizar pelo celular (`/digitalizar`) — público, dispositivo pareado (CRMLAB-184, D-327)

Tela única pensada para o **iPhone da recepção**, fora do `AppShell` (sem Sidebar, sem sessão de
usuário). Abrir o atalho → tirar a foto → enviar para a fila **Digitalizações**. Quem manda ao paciente
é o atendimento (§2, clipe "Digitalizações").

**Instalável na tela de início (PWA, sem service worker):** a rota injeta `<link rel="manifest"
href="/digitalizar.webmanifest">` (`name` "Digitalizar", `display: standalone`, `start_url` e `scope`
`/digitalizar`, ícones 192/512), `apple-touch-icon` e `apple-mobile-web-app-capable`. O manifesto do
resto do CRM não muda. Arquivos: `frontend/public/digitalizar.webmanifest` e
`frontend/public/digitalizar-icons/` (`icon-192.png`, `icon-512.png`, `apple-touch-icon.png` — câmera branca
sobre o accent do tema padrão). A pasta **não** se chama `digitalizar/`: o `try_files $uri $uri/` do nginx
serviria o diretório no lugar da rota. As tags entram no `<head>` ao montar a rota (hook `usePwaHead`, que
também põe `viewport-fit=cover` para o `env(safe-area-inset-*)` valer) e saem ao desmontar.
**Cores do manifesto:** valores fixos do tema padrão (`theme_color` = accent, `background_color` = bg de
`tokens.css`) escritos no `.webmanifest`, que é JSON estático servido pelo nginx, não componente (a regra
5 continua valendo para os `.tsx`). Ler dos tokens no build exigiria um plugin no Vite só para isso; se o
tema padrão mudar, atualizar o arquivo à mão.

**Estados (decididos ao abrir, por `GET /capture/session`):**
1. **Aberta no Safari, não instalada** (`!matchMedia('(display-mode: standalone)').matches` e
   `!navigator.standalone`): só o passo a passo "Compartilhar › Adicionar à Tela de Início" com
   ilustração. **Não pareia aqui**: no iOS o app instalado não enxerga o cookie do Safari (D-327 item 4).
   Fora do iOS (Android/desktop), mostra o passo a passo **e** deixa seguir para o código
   (**Continuar sem instalar**). No iOS fora da tela de início nem pergunta a sessão.
2. **Instalada e não pareada** (`CAPTURE_DEVICE_UNPAIRED`): campo do código, 8 caracteres, teclado
   alfanumérico em maiúsculas, hífen automático depois do 4º (`K7MX-4QPR`) → `POST /capture/pair`.
   Erro: "Código inválido ou vencido. Peça um novo para quem administra o CRM." 429: "Muitas tentativas.
   Espere alguns minutos."
3. **Pareada:** cabeçalho com o nome do laboratório e do dispositivo; botão grande **Tirar foto**
   (`<input type="file" accept="image/*" capture="environment">` — abre a câmera direto). Cada foto entra
   numa faixa de miniaturas com **×**; **+ Outra foto** repete (o iOS ignora `multiple` com `capture`).
   **Enviar (n)** sobe uma por vez, na ordem (`POST /capture/scans`), com progresso por foto. Tudo
   certo: "Enviado ✓ — já está em Digitalizações no CRM" por 2 s e volta para o estado inicial.
   Falha: a foto fica na faixa marcada com "Tentar de novo"; as outras seguem.

**Redução no aparelho, antes de subir:** canvas → JPEG qualidade 0,8, lado maior até 2048 px (orientação
já aplicada pelo navegador). Mesmo assim acima de 5 MB: tenta de novo com 0,6; ainda acima, avisa e não
sobe ("Foto grande demais mesmo reduzida (acima de 5 MB). Tire de novo, mais de perto."). A redução roda
ao entrar a foto na faixa ("Preparando…"), então o aviso aparece antes do Enviar. HEIC não chega ao
servidor (o canvas sempre gera JPEG).

**Erros:** `CAPTURE_DEVICE_UNPAIRED` em qualquer chamada → volta ao estado 2 com "Este celular foi
desconectado do CRM. Digite um novo código." (sem o refresh de sessão do client — não é usuário).
`scan_queue_full`: "A fila deste celular está cheia (100 fotos). Peça para usarem ou descartarem as
fotos no CRM." (para o envio das seguintes — dariam o mesmo 409). Sem rede: "Sem conexão. A foto continua
aqui." Outro erro numa foto: ela fica com "Tentar de novo" e as outras seguem.

**Layout:** coluna única, alvos de toque grandes, `env(safe-area-inset-*)` respeitado; só tokens (regra 5).
Chamadas pelo módulo `src/api/capture.ts` (credentials `include`, sem Bearer).

---

## 24a. Digitalizações (`/scans`) — fila das fotos do celular (CRMLAB-184, D-327)

**Papéis:** attendant · representative · manager · admin (a fila é do laboratório, API_CONTRACTS §15.3).
Item solto no trilho, logo abaixo de **Contatos**, ícone de câmera.

A mesma fila do clipe "Digitalizações" do atendimento (§2), numa tela própria para a recepção
**ver** o que chegou do celular sem abrir uma conversa. Enviar ao paciente continua sendo pelo clipe
do Composer — esta tela não manda nada.

- Dados: `GET /scans` (mais nova primeiro, sem as vencidas). Sem WS: recarrega ao abrir a tela e no
  botão **Atualizar** (ação do `PageHeader`)
- Grade de miniaturas (2/3/4/6 colunas por largura). Cada foto: miniatura (busca autenticada,
  `useAuthenticatedMedia`), "há X · nome do dispositivo" embaixo e o botão de lixeira no canto
- Clique na miniatura abre o `ImageLightbox` (zoom, ↓ baixar, setas para a anterior/próxima da fila;
  título "dd/mm/aaaa hh:mm · dispositivo")
- **Descartar:** `window.confirm` "Descartar esta foto? Ela sai da fila Digitalizações para todo mundo."
  → `DELETE /scans/:id`; erro → toast "Não foi possível descartar a foto."
- Vazio: "Nenhuma foto. Tire pelo atalho Digitalizar no celular." Erro de carga: "Não foi possível
  carregar as fotos." + **Tentar de novo**
- Subtítulo: "Fotos tiradas pelo celular do laboratório. Para enviar ao paciente, use o clipe
  › Digitalizações na conversa."

---

## Estado Global (Zustand + TanStack Query)

```typescript
// Zustand: estado de UI e sessão
useAuthStore:    { user, tenant, theme, tokens }
useUIStore:      { sidebarCollapsed, contextPanelOpen, activeModal,
                   lisFilters: { startDate, endDate, attendantId, insuranceId } } // D-117

// TanStack Query: TODOS os dados de servidor
queryKeys: ['conversations', filters], ['conversation', id],
           ['proposals', filters], ['proposal', id],
           ['exams', filters], ['analytics', period], ['theme'],
           ['lis-budgets', filters], ['lis-budgets-summary', filters],
           ['lis-budgets-pending', filters], ['lis-imports-latest'],
           ['reports-executive', period], ['sales', filters],
           ['sales-summary', filters], ['attendants', filters],
           ['commission-settings']
```

**Regras:**
- Dados de servidor SEMPRE via TanStack Query (nunca copiar para Zustand)
- WS events → `queryClient.invalidateQueries(...)` (refetch, não patch manual)
- staleTime: conversas 10s, catálogo 1h, analytics 5min, dados do LIS 1min (importação é
  esporádica, mas a tela precisa refletir uma importação recém-feita sem exigir F5 manual — D-117)
- `lisFilters` é o ÚNICO pedaço de estado de filtro que vive em `useUIStore` em vez de na URL —
  exceção deliberada (D-117): as três telas de leitura do LIS (§14-16) compartilham o mesmo
  período/atendente/convênio, e forçar cada uma a ler da URL obrigaria a propagar query params
  em toda navegação entre elas. Persistido em `sessionStorage` (não `localStorage`): sobrevive a
  F5, mas não vaza para a sessão seguinte de outra pessoa no mesmo computador.

---

## Aplicação do Tema (bootstrap)

```typescript
// No login (ou refresh), com o theme do response:
applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.style.setProperty('--color-accent', theme.accent);
  root.style.setProperty('--color-accent-2', theme.accent2);
  // D-250: bg/surface/text do tema são IGNORADOS — fundo branco e texto escuro
  // fixos em tokens.css; um valor inline que tenha sobrado é removido.
  root.style.removeProperty('--color-bg');
  root.style.removeProperty('--color-surface');
  root.style.removeProperty('--color-text');
  // Rampas e tons do tema derivados via color-mix já definidos no CSS estático
  root.dataset.radius = theme.radiusId; // reto | suave | redondo
  root.dataset.font = theme.fontId;
}
```

O console da plataforma (`PLATFORM_THEME`, §11) passa pelo mesmo `applyTheme`: só o accent e o
accent2 dele valem, sobre o mesmo fundo branco.

---

## Próximas Leituras

- `docs/frontend/COMPONENTS.md` - Componentes usados nestas páginas
- `docs/design/DESIGN_TOKENS.md` - Tokens visuais
- `docs/api/API_CONTRACTS.md` - Shapes dos dados consumidos

---

## Implementação do Shell (Onda 2 — Agent-UI-Shell)

Esqueleto navegável: bootstrap, camada de API, estado, rotas e layouts. As telas
de verdade entram por cima disto, sem tocar em nada abaixo.

### Bootstrap

`src/main.tsx` → importa `@/styles/tokens.css` e monta `<App />`.
`src/App.tsx` → `QueryClientProvider` → `ToastProvider` → `RouterProvider`.
(`ToastProvider` fica ACIMA do router porque o guard de papel emite toast.)
O import de `@/stores` registra a ponte de sessão no client HTTP.

### Camada de API (`src/api/` — único lugar com `fetch`)

| Módulo | Assinatura |
|--------|-----------|
| `client.ts` | `http.get/post/patch/put/delete<T>` · `ApiError { code, statusCode, details }` · `setSessionBridge` · `refreshAccessToken` |
| `error-handler.ts` | `createApiErrorHandler({ toast, redirectToLogin })` → `(error) => { error, fieldErrors?, handledSilently }` |
| `query-keys.ts` | `queryKeys` · `queryScopes` · `staleTimes` |
| `ws.ts` | `createWsClient({ queryClient, getToken, toast })` |
| `auth.ts` | `login` · `refresh` · `logout` · `me` |
| `conversations.ts` | `list` · `get` · `sendMessage` · `update` · `assign` · `archive` |
| `proposals.ts` | `list` · `get` · `create` · `updateStatus` · `updateDiscount` · `approve` · `reject` |
| `exams.ts` | `list` · `create` · `update` |
| `analytics.ts` | `conversion` · `pipeline` |
| `themes.ts` | `current` · `update` |
| `users.ts` | `list` · `create` · `update` |
| `internal-chat.ts` | `channels` · `messages` · `send` |
| `audit.ts` | `list` |
| `platform.ts` | `tenants` · `createTenant` · `billing` |

Fachada: `import { api } from '@/api'` → `api.proposals.list(filters)`.
Todos os shapes vêm de `@crm-lab/shared`; respostas parciais de `PATCH` são
`Pick<ProposalDetail, …>` (derivado, nunca redeclarado).

**Interceptor de refresh:** `401 TOKEN_EXPIRED` → `POST /auth/refresh` → repete a
original com o token novo. N requisições que expiram juntas compartilham UM
único refresh (promise em voo). `REFRESH_TOKEN_INVALID` → limpa sessão → `/login`.

### Query keys (fonte única, `src/api/query-keys.ts`)

```
conversations(filters)      ['conversations', filters]
conversation(id)            ['conversation', id]
proposals(filters)          ['proposals', filters]
proposal(id)                ['proposal', id]
exams(filters)              ['exams', filters]
analytics(period)           ['analytics', period]
analyticsPipeline()         ['analytics', 'pipeline']
theme()                     ['theme']
internalChannels()          ['internal-chat', 'channels']
internalMessages(channelId) ['internal-chat', 'messages', channelId]
users(filters)              ['users', filters]        currentUser() ['users','me']
audit(filters)              ['audit', filters]
platformTenants(filters)    ['platform', 'tenants', filters]
platformBilling()           ['platform', 'billing']
captureDevices()            ['settings', 'capture-devices']   (CRMLAB-184)
scans()                     ['scans']                          (CRMLAB-184; recarregado ao abrir o ScanPicker)
```

`queryScopes.*` são os prefixos para invalidar um escopo inteiro.
`staleTimes`: conversas 10s · catálogo 1h · analytics 5min.

### WebSocket

`VITE_WS_URL?token=<accessToken>`. Evento é NOTIFICAÇÃO: cada um chama
`invalidateQueries` com a chave da tabela acima — nunca `setQueryData`.
Reconexão com backoff exponencial (1s → 2s → 4s… teto 30s); ao reconectar,
`invalidateQueries()` sem filtro (pode ter perdido evento na queda).

### Estado (`src/stores/`)

- `useAuthStore` — `{ user, tenant, theme, tokens }` + `setSession` · `setAccessToken` · `clearSession` · `applySessionTheme`. Persistido em `localStorage` (`crm-lab.session`) com `partialize` que só deixa passar sessão.
- `useUIStore` — `{ sidebarCollapsed, contextPanelOpen, activeModal }`.

**Fronteira testada:** `auth.store.spec.ts` falha se qualquer chave de dado de
servidor aparecer no estado ou no que vai para o `localStorage`.

### Tema

`setSession()` chama `applyTheme(response.tenant.theme)` — o tema vem no payload
do login, **sem request extra**. Ao restaurar a sessão persistida,
`onRehydrateStorage` reaplica. `/platform/*` troca para `PLATFORM_THEME`
(`src/routes/platform-theme.ts`) e devolve o tema do tenant ao sair.

### Como uma tela se pluga numa rota

1. crie `src/pages/Attendance.tsx` exportando o componente;
2. em `src/routes/index.tsx`, troque `element: <AttendancePlaceholder />` por `element: <Attendance />`;
3. só isso — guard, papéis, shell, sidebar e header já estão montados.

Dentro da tela:

```tsx
const { data } = useQuery({
  queryKey: queryKeys.conversations(filters),
  queryFn: () => api.conversations.list(filters),
  staleTime: staleTimes.conversations,
});
const handleApiError = useApiErrorHandler();
```


---

## Implementação de Login e Atendimento (Onda 3 — Agent-UI-Attendance)

### Login (`/login`)

`src/pages/Login.tsx`. Campos em pílula (`Input`), submit → `useLogin()` →
`api.auth.login` → `useAuthStore.setSession()` (que **já aplica o tema do
response**, sem request extra) → `navigate(state.from ?? homeFor(role))`.

Erro: **uma frase só** para credencial errada, e-mail inexistente, usuário
inativo e tenant inativo — dizer qualquer outra coisa transformaria a tela em
oráculo de existência de conta. Falha de infraestrutura (rede, `INTERNAL_ERROR`,
`RATE_LIMIT`) tem mensagem própria, porque não fala nada sobre a conta.
Constantes exportadas: `GENERIC_CREDENTIALS_ERROR`, `SYSTEM_ERROR`,
`EMPTY_FIELDS_ERROR`.

### Atendimento (`/attendance`)

`src/pages/Attendance/` — `index.tsx` (estado + queries), `ConversationList`,
`ConversationPanel`, `PatientContext`, `queries.ts`.

| Dado | Chave | staleTime |
|------|-------|-----------|
| lista | `queryKeys.conversations(filters)` | `staleTimes.conversations` (10s) |
| detalhe (infinita, D-238) | `[...queryKeys.conversation(id), 'messages']` | idem |
| detalhe aberto numa mensagem (D-230) | `[...queryKeys.conversation(id), 'messages', { around }]` | idem |
| busca nas mensagens (D-228) | `queryKeys.messageSearch({ q, conversationId? })` | idem |
| propostas da conversa | `queryKeys.proposals({ conversationId })` | padrão |

O detalhe é uma `useInfiniteQuery` (D-238): cada página é uma resposta de
`GET /conversations/:id`, a primeira sem cursor e as seguintes com
`before=cursors.before` (mais antigas). Continua derivada de `query-keys.ts` e
continua sendo invalidada pelo evento WS `conversation.new_message`, que invalida
o **prefixo** `['conversation', id]` — o TanStack refaz as páginas carregadas
recalculando os cursores.

**Decisões registradas (o doc não fixava):**

1. **`markAsRead` não tem endpoint próprio.** `GET /conversations/:id` é quem
   zera o contador no servidor — o contrato mostra a mesma conversa com
   `unreadCount: 3` na lista e `unreadCount: 0` no detalhe. Então abrir a
   conversa É marcar como lida; `useMarkAsRead()` busca o detalhe e **depois**
   invalida `['conversations']`, nessa ordem (invalidar antes traria o contador
   velho de volta).
2. **[Transferir] na distribuição manual devolve a conversa à fila livre**
   (`PATCH /conversations/:id { assignedTo: null }`); quando a conversa já está
   na fila, o mesmo botão vira **[Assumir]** e atribui ao usuário logado.
   Escolher outro atendente depende de `GET /users`, que hoje é só admin.
3. **Filtros:** `Minhas` e `Não atribuídas` são `scope=mine|unassigned`;
   clicar no chip ligado desliga o filtro (`scope=all`). As contagens **nunca**
   são calculadas no cliente: saem de `counts` da resposta.
4. **Bolha 62%** no inbox (ver COMPONENTS.md).
5. **Anexo do composer** só emite um aviso: não existe endpoint de upload em
   `API_CONTRACTS.md` (pedido aberto em STATUS.md).
6. **Cartão de proposta da coluna 3** já chama `useUIStore.openModal({ kind:
   'proposal', id })`; o Modal da Proposta (§6) é de outro agente — falta só
   montá-lo na árvore.

~~**Pendência conhecida:** paginação de histórico usa `limit` crescente.~~
Resolvida no CRMLAB-71: cursor `before` (D-237) + rolagem infinita (D-238).
