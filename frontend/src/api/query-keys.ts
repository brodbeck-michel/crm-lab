import type {
  AnalyticsQuery,
  LisBudgetsSummaryQuery,
  LisDoctorRevenueQuery,
  ListAttendantsQuery,
  ListAuditQuery,
  ListConversationsQuery,
  ListDoctorsQuery,
  ListExamsQuery,
  ListExamPackagesQuery,
  ListInsurancesQuery,
  ListLisBudgetsQuery,
  ListLisImportsQuery,
  GetPatientTimelineDayQuery,
  ListPatientTimelineDaysQuery,
  ListPatientTimelineQuery,
  ListPatientsQuery,
  ListPendingLisBudgetsQuery,
  ListProposalsQuery,
  ListSalesQuery,
  ListVisitsQuery,
  OperationOverviewQuery,
  PaginationQuery,
  PendingLisBudgetsSummaryQuery,
  ProposalReminderReportQuery,
  ResponseTimeQuery,
  SearchMessagesQuery,
  SalesSummaryQuery,
  VisitationReportQuery,
  VisitationReportStaleQuery,
} from '@crm-lab/shared';
import type { ExecutiveReportQuery } from './reports';

/**
 * Chaves de cache do TanStack Query — ÚNICO lugar que as define
 * (docs/frontend/PAGES.md — "Estado Global").
 *
 * É daqui que sai a invalidação correta a partir dos eventos WebSocket:
 * `api/ws.ts` importa estas mesmas funções, então evento e tela nunca
 * divergem de chave.
 *
 * Convenção: o primeiro elemento é o "escopo" (plural = listagem,
 * singular = item). `queryClient.invalidateQueries({ queryKey: ['proposals'] })`
 * pega todas as listagens de proposta, com qualquer filtro.
 */
export const queryKeys = {
  /**
   * ['conversation-assignees'] — quem pode receber conversa. Escopo PRÓPRIO
   * desde o CRMLAB-122 (D-288): dentro de `conversations` ele era refeito a
   * cada mensagem do WS, e a lista de colegas não muda com mensagem.
   */
  conversationAssignees: () => ['conversation-assignees'] as const,
  /**
   * ['conversations', 'unread-count'] — numero do item "Atendimento" da barra
   * lateral (D-277). Dentro do escopo `conversations`: toda invalidacao da
   * listagem (WS `new_message`, abrir conversa, transferir, encerrar) o leva junto.
   */
  conversationUnreadCount: () => ['conversations', 'unread-count'] as const,

  /** ['conversations', filters] */
  conversations: (filters?: ListConversationsQuery) => ['conversations', filters ?? {}] as const,
  /** ['conversation', id] */
  conversation: (id: string) => ['conversation', id] as const,
  /**
   * ['message-search', params] — busca nas mensagens (D-228), global ou de uma
   * conversa. Escopo próprio de propósito: o WS invalida `conversations` e
   * `conversation` a cada mensagem, e a busca não precisa refazer a cada uma.
   */
  messageSearch: (params: SearchMessagesQuery & { conversationId?: string }) =>
    ['message-search', params] as const,

  /** ['patients', filters] — busca de pacientes (`GET /patients`, §2c) */
  patients: (filters?: ListPatientsQuery) => ['patients', filters ?? {}] as const,
  /** ['patient', id] — cadastro + contadores da ficha (D-060) */
  patient: (id: string) => ['patient', id] as const,
  /** ['patient', id, 'timeline', filters] — paginada, filtro por `kind`/`order` */
  patientTimeline: (id: string, filters?: ListPatientTimelineQuery) =>
    ['patient', id, 'timeline', filters ?? {}] as const,
  /** ['patient', id, 'timeline-days', filters] — dias com interação (CRMLAB-203, D-341) */
  patientTimelineDays: (id: string, filters?: ListPatientTimelineDaysQuery) =>
    ['patient', id, 'timeline-days', filters ?? {}] as const,
  /** ['patient', id, 'timeline-day', day, filters] — conteúdo de um dia (D-341) */
  patientTimelineDay: (id: string, day: string, filters?: GetPatientTimelineDayQuery) =>
    ['patient', id, 'timeline-day', day, filters ?? {}] as const,

  /** ['proposals', filters] */
  proposals: (filters?: ListProposalsQuery) => ['proposals', filters ?? {}] as const,
  /** ['proposal', id] */
  proposal: (id: string) => ['proposal', id] as const,

  /** ['exams', filters] */
  exams: (filters?: ListExamsQuery) => ['exams', filters ?? {}] as const,
  /**
   * ['exams', 'infinite', filters] — o seletor de `/budget/new` acumula
   * páginas em vez de trocá-las (D-080). Chave separada de `exams()` de
   * propósito: o cache de `useInfiniteQuery` guarda `{ pages, pageParams }`,
   * um shape diferente do `ListExamsResponse` de `useExamList`, e as duas
   * telas não podem se servir da mesma entrada. Continua sob o escopo
   * `['exams']`, então `queryScopes.exams` invalida as duas de uma vez.
   */
  examsInfinite: (filters?: Omit<ListExamsQuery, 'page'>) =>
    ['exams', 'infinite', filters ?? {}] as const,

  /** ['exam-prices', examId] — `GET /exams/:id/prices` (§4/§8, D-081/D-082). */
  examPrices: (examId: string) => ['exam-prices', examId] as const,

  /** ['exam-packages', filters] — aba "Pacotes" do Cadastro de Exames (CRMLAB-10). */
  examPackages: (filters?: ListExamPackagesQuery) => ['exam-packages', filters ?? {}] as const,
  /** ['exam-package-prices', packageId] — `GET /exam-packages/:id/prices`. */
  examPackagePrices: (packageId: string) => ['exam-package-prices', packageId] as const,

  /** ['insurances', filters] — `/settings/insurances` e o seletor de `/budget/new` (§8). */
  insurances: (filters?: ListInsurancesQuery) => ['insurances', filters ?? {}] as const,
  /** ['insurance', id] */
  insurance: (id: string) => ['insurance', id] as const,

  /** ['quick-replies'] — a lista inteira; o Composer filtra em memória (§9). */
  quickReplies: () => ['quick-replies'] as const,
  /** ['whatsapp-templates'] — modelos aprovados da Meta do laboratório (CRMLAB-136, §6.2). */
  whatsappTemplates: () => ['whatsapp-templates'] as const,

  /** ['analytics', period] */
  analytics: (period?: AnalyticsQuery) => ['analytics', period ?? {}] as const,
  /** ['analytics', 'pipeline'] — snapshot atual, sem período */
  analyticsPipeline: () => ['analytics', 'pipeline'] as const,
  /** ['analytics', 'response-time', period] — CRMLAB-83 (D-257) */
  analyticsResponseTime: (period?: ResponseTimeQuery) =>
    ['analytics', 'response-time', period ?? {}] as const,
  /** ['analytics', 'reminders', period] — CRMLAB-103 (D-279) */
  analyticsReminders: (period?: ProposalReminderReportQuery) =>
    ['analytics', 'reminders', period ?? {}] as const,

  /** ['theme'] */
  theme: () => ['theme'] as const,

  /** ['internal-chat', 'channels'] */
  internalChannels: () => ['internal-chat', 'channels'] as const,
  /** ['internal-chat', 'messages', channelId] */
  internalMessages: (channelId: string) => ['internal-chat', 'messages', channelId] as const,
  /** ['internal-chat', 'users'] — diretório de quem dá para abrir DM (D-101). */
  internalChatDirectory: () => ['internal-chat', 'users'] as const,

  /** ['users', filters] */
  users: (filters?: PaginationQuery) => ['users', filters ?? {}] as const,
  /** ['users', 'me'] */
  currentUser: () => ['users', 'me'] as const,
  /** ['users', 'presence'] — status da equipe (CRMLAB-120, D-286). */
  usersPresence: () => ['users', 'presence'] as const,

  /** ['audit', filters] */
  audit: (filters?: ListAuditQuery) => ['audit', filters ?? {}] as const,

  /** ['settings', 'channels'] — Canais & Equipe (API_CONTRACTS.md §6) */
  channelSettings: () => ['settings', 'channels'] as const,

  /** ['settings', 'channels', 'whatsapp', 'qr'] — QR vigente, alvo do polling (§6.1) */
  whatsappQr: () => ['settings', 'channels', 'whatsapp', 'qr'] as const,
  /** ['settings', 'channels', 'whatsapp', 'status'] — status do card, sem QR (§6.1) */
  whatsappStatus: () => ['settings', 'channels', 'whatsapp', 'status'] as const,
  /** ['settings', 'channels', 'whatsapp', 'usage', month] — custo estimado da Cloud API (§6.2, D-312) */
  whatsappUsage: (month: string) => ['settings', 'channels', 'whatsapp', 'usage', month] as const,

  /**
   * ['settings', 'capture-devices'] — "Dispositivos de captura" em Canais & Equipe
   * (CRMLAB-184, D-327, API_CONTRACTS §15.1). Sob `settings`: cai junto com o escopo.
   */
  captureDevices: () => ['settings', 'capture-devices'] as const,
  /**
   * ['scans'] — fila Digitalizações do laboratório (CRMLAB-184, §15.3). Sem WS:
   * o `ScanPicker` reconsulta ao abrir.
   */
  scans: () => ['scans'] as const,

  /** ['operations', 'overview', query] — retrato único da operação (D-067) */
  operationOverview: (query?: OperationOverviewQuery) =>
    ['operations', 'overview', query ?? {}] as const,

  /** ['platform', 'tenants'] */
  platformTenants: (filters?: PaginationQuery) => ['platform', 'tenants', filters ?? {}] as const,
  /** ['platform', 'billing'] */
  platformBilling: () => ['platform', 'billing'] as const,
  /** ['platform', 'tenants', id] — detalhe por tenant (D-102) */
  platformTenant: (id: string) => ['platform', 'tenants', id] as const,

  // ── Domínio LIS (Onda 9/10 — API_CONTRACTS.md §5c/§6b/§10-12) ────────────

  /** ['lis-budgets', filters] — Conferência (`/reconciliation`, PAGES.md §15) */
  lisBudgets: (filters?: ListLisBudgetsQuery) => ['lis-budgets', filters ?? {}] as const,
  /** ['lis-budgets', 'summary', filters] — KPIs de `/results` recortáveis (§14) */
  lisBudgetsSummary: (filters?: LisBudgetsSummaryQuery) =>
    ['lis-budgets', 'summary', filters ?? {}] as const,
  /** ['lis-budgets', 'pending', filters] — Busca Ativa (`/active-search`, §16) */
  lisBudgetsPending: (filters?: ListPendingLisBudgetsQuery) =>
    ['lis-budgets', 'pending', filters ?? {}] as const,
  /** ['lis-budgets', 'pending', 'summary', filters] — cartões por faixa (§16) */
  lisBudgetsPendingSummary: (filters?: PendingLisBudgetsSummaryQuery) =>
    ['lis-budgets', 'pending', 'summary', filters ?? {}] as const,
  /** ['lis-budgets', 'by-doctor', filters] — faturamento por médico em `/results` (CRMLAB-198, D-336) */
  lisBudgetsByDoctor: (filters?: LisDoctorRevenueQuery) =>
    ['lis-budgets', 'by-doctor', filters ?? {}] as const,
  /** ['lis-budgets', 'filters'] — opções dos seletores de atendente/convênio */
  lisBudgetsFilters: () => ['lis-budgets', 'filters'] as const,

  /** ['lis-imports', filters] — histórico de importações/purges */
  lisImports: (filters?: ListLisImportsQuery) => ['lis-imports', filters ?? {}] as const,
  /** ['lis-imports', 'latest'] — "Última atualização em ..." (§14) */
  lisImportsLatest: () => ['lis-imports', 'latest'] as const,

  /** ['reports', 'executive', period] — Relatório Executivo + PDF (D-116) */
  reportsExecutive: (period?: ExecutiveReportQuery) =>
    ['reports', 'executive', period ?? {}] as const,

  /** ['sales', filters] — `/sales` (§17); atendente só vê as próprias */
  sales: (filters?: ListSalesQuery) => ['sales', filters ?? {}] as const,
  /** ['sales', 'summary', filters] — cartão de comissão de `/sales` */
  salesSummary: (filters?: SalesSummaryQuery) => ['sales', 'summary', filters ?? {}] as const,

  /** ['attendants', filters] — `/settings/attendants` (§18) */
  attendants: (filters?: ListAttendantsQuery) => ['attendants', filters ?? {}] as const,

  /** ['settings', 'commissions'] — `/settings/commissions` (§19) */
  commissionSettings: () => ['settings', 'commissions'] as const,

  /** ['settings', 'lis-integration'] — `/settings/lis-integration` (§20, CRMLAB-52) */
  lisIntegration: () => ['settings', 'lis-integration'] as const,

  /** ['settings', 'funnel-rules'] — `/settings/funnel-rules` (§21, CRMLAB-56) */
  funnelRules: () => ['settings', 'funnel-rules'] as const,

  /** ['settings', 'holidays', year] — `/settings/holidays` (§21, CRMLAB-62) */
  holidays: (year: number) => ['settings', 'holidays', year] as const,
  /** ['settings', 'business-calendar'] — `/settings/business-calendar` (§6e, CRMLAB-84) */
  businessCalendar: () => ['settings', 'business-calendar'] as const,
  /** ['settings', 'visit-purposes'] — finalidades da visita (§14, CRMLAB-190) */
  visitPurposes: () => ['settings', 'visit-purposes'] as const,

  /** ['doctors', filters] — `/visitation/doctors` (§22, CRMLAB-86) */
  doctors: (filters?: ListDoctorsQuery) => ['doctors', filters ?? {}] as const,
  /** ['doctors', 'detail', id] — ficha do médico (§22b, CRMLAB-89); cai junto com o escopo `doctors` */
  doctor: (id: string) => ['doctors', 'detail', id] as const,
  /** ['doctors', 'timeline', id] — linha do tempo da ficha (CRMLAB-89, D-261) */
  doctorTimeline: (id: string) => ['doctors', 'timeline', id] as const,
  /** ['doctors', 'revenue', id] — faturamento no LIS da ficha (CRMLAB-198, D-336) */
  doctorRevenue: (id: string) => ['doctors', 'revenue', id] as const,
  /** Uma lista filtrada do feed (CRMLAB-192); `doctorTimeline(id)` é o prefixo de todas. */
  doctorTimelineFiltered: (id: string, filter: string) => ['doctors', 'timeline', id, filter] as const,
  /** ['doctors', 'specialties', active] — lista de especialidades (CRMLAB-188, D-328) */
  doctorSpecialties: (active?: boolean) => ['doctors', 'specialties', active ?? 'all'] as const,
  /** ['doctors', 'picker', term] — busca do médico no formulário da proposta (CRMLAB-188) */
  doctorPicker: (term: string) => ['doctors', 'picker', term] as const,
  /** ['doctors', 'portfolios'] — Carteiras (§22c, CRMLAB-189); cai junto com o escopo `doctors` */
  doctorPortfolios: () => ['doctors', 'portfolios'] as const,
  /** ['visits', filters] — `/visitation/agenda` (§23, CRMLAB-87) */
  visits: (filters: ListVisitsQuery) => ['visits', filters] as const,
  /** ['visits', 'detail', id] — visita aberta no modal da Agenda (CRMLAB-87) */
  visit: (id: string) => ['visits', 'detail', id] as const,
  /** ['visitation-reports', 'summary', query] — Relatório de Visitação (§22d, CRMLAB-193) */
  visitationReport: (query: VisitationReportQuery) => ['visitation-reports', 'summary', query] as const,
  /** ['visitation-reports', 'stale', query] — médicos sem visita há mais de X dias (CRMLAB-193) */
  visitationStaleDoctors: (query: VisitationReportStaleQuery) => ['visitation-reports', 'stale', query] as const,
} as const;

/** Prefixos usados para invalidar um escopo inteiro (todas as variações de filtro). */
export const queryScopes = {
  conversations: ['conversations'] as const,
  conversation: ['conversation'] as const,
  /** Pega cadastro E timeline do paciente — a timeline é `['patient', id, 'timeline', …]`. */
  patient: ['patient'] as const,
  /** Listagens/buscas de paciente, com qualquer filtro. */
  patients: ['patients'] as const,
  proposals: ['proposals'] as const,
  proposal: ['proposal'] as const,
  exams: ['exams'] as const,
  insurances: ['insurances'] as const,
  quickReplies: ['quick-replies'] as const,
  whatsappTemplates: ['whatsapp-templates'] as const,
  analytics: ['analytics'] as const,
  theme: ['theme'] as const,
  internalChat: ['internal-chat'] as const,
  users: ['users'] as const,
  audit: ['audit'] as const,
  platform: ['platform'] as const,
  settings: ['settings'] as const,
  operations: ['operations'] as const,
  scans: ['scans'] as const,
  /**
   * Prefixos do domínio LIS — TRÊS escopos distintos (`invalidateQueries` faz
   * prefix-match; um array só não cobre os três). Invalidados juntos após
   * import e após purge (§14/§15/§16), os dois únicos eventos que mudam
   * `lis_budgets`.
   */
  lisBudgets: ['lis-budgets'] as const,
  lisImports: ['lis-imports'] as const,
  reportsExecutive: ['reports'] as const,
  sales: ['sales'] as const,
  attendants: ['attendants'] as const,
  doctors: ['doctors'] as const,
  visits: ['visits'] as const,
  visitationReports: ['visitation-reports'] as const,
} as const;

/**
 * `staleTime` por domínio (docs/frontend/PAGES.md — "Estado Global"):
 * conversas 10s · catálogo 1h · analytics 5min.
 */
export const staleTimes = {
  conversations: 10_000,
  /**
   * Busca de paciente do inbox (D-079): o cadastro muda devagar e a busca é
   * digitada — 30s evita repetir a mesma consulta a cada ida e volta do foco.
   */
  patients: 30_000,
  exams: 60 * 60_000,
  analytics: 5 * 60_000,
  /**
   * Operação é painel de "agora" e o servidor não guarda cache (§7): 15s é
   * curto o bastante para não mostrar fila velha e longo o bastante para dois
   * cliques seguidos na aba não repetirem a agregação.
   */
  operation: 15_000,
  /**
   * Domínio LIS (D-117): importação é esporádica, mas a tela precisa
   * refletir uma importação recém-feita sem exigir F5 manual.
   */
  lis: 60_000,
  /**
   * Cadastros que mudam raramente e sem evento WS — colegas que recebem
   * conversa, respostas rápidas (CRMLAB-122, D-288). As mutações da própria
   * tela invalidam; o resto aparece em até 5 min ou no F5.
   */
  slowRegistry: 5 * 60_000,
} as const;
