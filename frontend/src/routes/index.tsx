import { Navigate, useLocation, type RouteObject } from 'react-router-dom';
import { AppShell, PlatformShell } from '@/components/layout';
import { NotFoundPlaceholder } from '@/pages/_placeholders';
import { Attendance } from '@/pages/Attendance';
import PatientProfile, { PatientsList } from '@/pages/Patients';
import { Login } from '@/pages/Login';
import { ForgotPassword } from '@/pages/ForgotPassword';
import { ResetPassword } from '@/pages/ResetPassword';
import { ChangePassword } from '@/pages/ChangePassword';
import BudgetNew from '@/pages/Budget/New';
import Proposals from '@/pages/Proposals';
import Catalog from '@/pages/Catalog';
import Analytics from '@/pages/Analytics';
import ChannelsSettings from '@/pages/Settings/Channels';
import OperationSettings from '@/pages/Settings/Operation';
import Insurances from '@/pages/Settings/Insurances';
import AttendantsSettings from '@/pages/Settings/Attendants';
import VisitPurposesSettings from '@/pages/Settings/VisitPurposes';
import RulesSettings from '@/pages/Settings/Rules';
import LisIntegrationSettings from '@/pages/Settings/LisIntegration';
import AccountSettings from '@/pages/Settings/Account';
import ThemeSettings from '@/pages/Settings/Theme';
import UsersSettings from '@/pages/Settings/Users';
import { RegistersLayout, RegistersRedirect } from '@/pages/Settings/Registers';
import InternalChat from '@/pages/InternalChat';
import QuickReplies from '@/pages/QuickReplies';
import Decisions from '@/pages/Decisions';
import Results from '@/pages/Results';
import Reconciliation from '@/pages/Reconciliation';
import ActiveSearch from '@/pages/ActiveSearch';
import Sales from '@/pages/Sales';
import Doctors from '@/pages/Visitation/Doctors';
import DoctorProfile from '@/pages/Visitation/DoctorProfile';
import Agenda from '@/pages/Visitation/Agenda';
import Portfolios from '@/pages/Visitation/Portfolios';
import VisitationReport from '@/pages/Reports/Visitation';
import PlatformTenants from '@/pages/Platform/Tenants';
import PlatformTenantDetail from '@/pages/Platform/TenantDetail';
import PlatformBilling from '@/pages/Platform/Billing';
import Digitalizar from '@/pages/Digitalizar';
import Scans from '@/pages/Scans';
import { RequireAuth, RequireRoles, RoleHomeRedirect } from './guards';
import {
  ACTIVE_SEARCH,
  ADMIN_ONLY,
  MANAGER_PLUS,
  PLATFORM_ONLY,
  TENANT_ROLES,
  VISITATION,
} from './route-config';

/**
 * Árvore de rotas — docs/frontend/PAGES.md ("Mapa de Rotas").
 *
 * Como uma tela de verdade se pluga aqui:
 *   1. o agente da tela cria `src/pages/Attendance.tsx` exportando o componente;
 *   2. troca `element: <AttendancePlaceholder />` por `element: <Attendance />`;
 *   3. nada mais muda — guard, papéis, shell e sidebar já estão montados.
 *
 * Camadas (de fora para dentro):
 *   RequireAuth → RequireRoles(papéis da área) → Shell(sidebar + Outlet) → tela
 *
 * `/platform/*` usa `PlatformShell` porque tem identidade visual própria e não
 * herda o tema do tenant (PAGES.md §11).
 */
/**
 * `/patients[/:id]` → `/contacts[/:id]` (CRMLAB-126, D-294), preservando
 * query string e hash. Só o prefixo muda; o id segue igual.
 */
export function LegacyPatientsRedirect() {
  const { pathname, search, hash } = useLocation();
  return (
    <Navigate to={`${pathname.replace(/^\/patients/, '/contacts')}${search}${hash}`} replace />
  );
}

export const appRoutes: RouteObject[] = [
  { path: '/login', element: <Login /> },
  { path: '/forgot-password', element: <ForgotPassword /> },
  { path: '/reset-password', element: <ResetPassword /> },
  // Celular pareado, sem login de usuário e fora do AppShell (PAGES.md §24, D-327).
  { path: '/digitalizar', element: <Digitalizar /> },

  {
    element: <RequireAuth />,
    children: [
      // `/` → tela inicial do perfil (atendente → /attendance)
      { index: true, element: <RoleHomeRedirect /> },

      // Troca obrigatória da senha provisória (CRMLAB-186, D-326) — tela solta,
      // sem shell; sem a flag, ela mesma redireciona para a home do papel.
      { path: 'change-password', element: <ChangePassword /> },

      // ── Operação do laboratório ─────────────────────────────────────────
      {
        element: <RequireRoles requiredRoles={TENANT_ROLES} />,
        children: [
          {
            element: <AppShell />,
            children: [
              { path: 'attendance', element: <Attendance /> },
              { path: 'contacts', element: <PatientsList /> },
              { path: 'contacts/:id', element: <PatientProfile /> },
              { path: 'scans', element: <Scans /> },
              // Rota antiga (CRMLAB-126, D-294): favoritos e links salvos continuam abrindo.
              { path: 'patients', element: <LegacyPatientsRedirect /> },
              { path: 'patients/:id', element: <LegacyPatientsRedirect /> },
              { path: 'budget/new', element: <BudgetNew /> },
              { path: 'proposals', element: <Proposals /> },
              { path: 'analytics', element: <Analytics /> },
              { path: 'internal-chat', element: <InternalChat /> },
              { path: 'sales', element: <Sales /> },
              { path: 'settings/account', element: <AccountSettings /> },
              { path: 'settings/rules', element: <RulesSettings /> },
              // Cadastros (CRMLAB-143): a faixa de abas envolve as telas, que mantêm o endereço.
              { path: 'settings/registers', element: <RegistersRedirect /> },
              {
                element: <RegistersLayout />,
                children: [
                  { path: 'catalog', element: <Catalog /> },
                  { path: 'quick-replies', element: <QuickReplies /> },
                ],
              },
            ],
          },
        ],
      },

      // ── Visitação Médica: representante, gestor e admin (CRMLAB-189, D-329) ──
      {
        element: <RequireRoles requiredRoles={VISITATION} />,
        children: [
          {
            element: <AppShell />,
            children: [
              { path: 'visitation/agenda', element: <Agenda /> },
              { path: 'visitation/doctors', element: <Doctors /> },
              { path: 'visitation/doctors/:id', element: <DoctorProfile /> },
              // CRMLAB-193 (D-333): Relatório de Visitação (o servidor recorta o representante).
              { path: 'reports/visitation', element: <VisitationReport /> },
            ],
          },
        ],
      },

      // ── Busca Ativa: atendente, gestor e admin (CRMLAB-207, D-343; CRMLAB-210) ──
      // Os papéis têm que ser os mesmos do menu (`ACTIVE_SEARCH`) — routes-guard-match.spec.
      {
        element: <RequireRoles requiredRoles={ACTIVE_SEARCH} />,
        children: [
          {
            element: <AppShell />,
            children: [{ path: 'active-search', element: <ActiveSearch /> }],
          },
        ],
      },

      // ── Configuração: gestor+ ───────────────────────────────────────────
      {
        element: <RequireRoles requiredRoles={MANAGER_PLUS} />,
        children: [
          {
            element: <AppShell />,
            children: [
              { path: 'visitation/portfolios', element: <Portfolios /> },
              { path: 'decisions', element: <Decisions /> },
              { path: 'results', element: <Results /> },
              { path: 'reconciliation', element: <Reconciliation /> },
              { path: 'settings/channels', element: <ChannelsSettings /> },
              { path: 'settings/operation', element: <OperationSettings /> },
              {
                element: <RegistersLayout />,
                children: [
                  { path: 'settings/insurances', element: <Insurances /> },
                  { path: 'settings/attendants', element: <AttendantsSettings /> },
                  { path: 'settings/visit-purposes', element: <VisitPurposesSettings /> },
                ],
              },
              // CRMLAB-56 (D-194): a comissão virou a seção 6 de Regras.
              {
                path: 'settings/commissions',
                element: <Navigate to="/settings/rules#comissoes" replace />,
              },
              { path: 'settings/lis-integration', element: <LisIntegrationSettings /> },
            ],
          },
        ],
      },

      // ── Configuração: admin ─────────────────────────────────────────────
      {
        element: <RequireRoles requiredRoles={ADMIN_ONLY} />,
        children: [
          {
            element: <AppShell />,
            children: [
              {
                element: <RegistersLayout />,
                children: [{ path: 'settings/users', element: <UsersSettings /> }],
              },
              { path: 'settings/theme', element: <ThemeSettings /> },
            ],
          },
        ],
      },

      // ── Console da plataforma (isolado) ─────────────────────────────────
      {
        element: <RequireRoles requiredRoles={PLATFORM_ONLY} />,
        children: [
          {
            element: <PlatformShell />,
            children: [
              { path: 'platform/tenants', element: <PlatformTenants /> },
              { path: 'platform/tenants/:id', element: <PlatformTenantDetail /> },
              { path: 'platform/billing', element: <PlatformBilling /> },
            ],
          },
        ],
      },

      { path: '*', element: <NotFoundPlaceholder /> },
    ],
  },
];

export { RequireAuth, RequireRoles, RoleHomeRedirect } from './guards';
export {
  APP_ROUTES,
  ROLE_HOME,
  TENANT_ROLES,
  VISITATION,
  MANAGER_PLUS,
  ADMIN_ONLY,
  PLATFORM_ONLY,
  canAccess,
  homeFor,
  sidebarRoutesFor,
} from './route-config';
export type { AppRoute, NavIcon } from './route-config';
export { PLATFORM_THEME } from './platform-theme';
