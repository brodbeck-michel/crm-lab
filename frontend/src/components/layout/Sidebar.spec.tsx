import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthTenant, AuthUser, Channel, UserRole } from '@crm-lab/shared';
import { useAuthStore, useMessageAlertsStore, useUIStore, useSidebarGroupsStore } from '@/stores';
import { queryKeys, queryScopes } from '@/api/query-keys';
import { Sidebar } from './Sidebar';
import type * as ClientModule from '@/api/client';
import { operationApi } from '@/api/operation';

// Sidebar busca `pendingDecisions.total` para o sino de "Decisões" (PAGES.md §12).
// Promise que nunca resolve: os testes daqui não afirmam nada sobre o contador.
vi.mock('@/api/operation', () => ({
  operationApi: { overview: vi.fn(() => new Promise(() => {})) },
}));

// Badge de "Chat Interno" (D-130). Default: nenhum canal, badge não aparece —
// os testes que afirmam sobre o contador chamam `mockResolvedValueOnce` antes de renderizar.
const mockChannels = vi.fn(() => Promise.resolve<{ channels: Channel[] }>({ channels: [] }));

function fakeChannel(overrides: Partial<Channel> & Pick<Channel, 'id' | 'unreadCount'>): Channel {
  return {
    key: overrides.id,
    name: overrides.id,
    kind: 'channel',
    lastReadAt: null,
    lastMessageAt: null,
    otherUserId: null,
    otherUserName: null,
    ...overrides,
  };
}
vi.mock('@/api/internal-chat', () => ({
  internalChatApi: { channels: () => mockChannels() },
}));

// Contador de "Atendimento" (CRMLAB-112, D-277). Default: zero, nada aparece.
const mockUnreadCount = vi.fn(() => Promise.resolve({ unreadMessages: 0 }));
vi.mock('@/api/conversations', () => ({
  conversationsApi: { unreadCount: () => mockUnreadCount() },
}));

// Status da atendente (CRMLAB-120, D-286). Default: Ana online, escolheu online.
const mockPresence = vi.fn();
const mockUpdatePresence = vi.fn();
// `usersApi` chama `http` de dentro do módulo — o mock fica no client HTTP.
vi.mock('@/api/client', async () => {
  const actual = await vi.importActual<typeof ClientModule>('@/api/client');
  return {
    ...actual,
    http: {
      ...actual.http,
      get: (url: string, ...rest: unknown[]) =>
        url === '/users/presence' ? mockPresence() : actual.http.get(url, ...(rest as [])),
      patch: (url: string, body: unknown) =>
        url === '/users/me/presence' ? mockUpdatePresence(body) : actual.http.patch(url, body),
    },
  };
});

/**
 * Sidebar — COMPONENTS.md (`layout/`), variante "Trilho flutuante" (CRMLAB-44):
 * 264/76px · ícone `flex: 0 0 38px` · hover accent-100 · ativo branco + texto accent-700 + barra de 3px (D-250).
 * Conteúdo do trilho muda por perfil; a ESTRUTURA não.
 */

const TENANT: AuthTenant = {
  id: 't-1',
  name: 'Laboratório Vida',
  slug: 'vida',
  theme: {
    accent: 'var(--color-accent)',
    accent2: 'var(--color-accent-2)',
    bg: 'var(--color-bg)',
    surface: 'var(--color-surface)',
    text: 'var(--color-text)',
    fontId: 'figtree',
    radiusId: 'suave',
    brandName: 'Vida',
    logoUrl: null,
  },
};

function login(role: UserRole): void {
  const user: AuthUser = {
    id: 'u-1',
    email: 'a@lab.com',
    name: 'Marina Alves',
    role,
    discountLimit: 15,
  };
  useAuthStore.setState({
    user,
    tenant: TENANT,
    theme: TENANT.theme,
    tokens: { accessToken: 'a', expiresAt: Date.now() + 60_000 },
  });
}

function renderSidebar(path = '/proposals', queryClient = newQueryClient()) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Sidebar />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

beforeEach(() => {
  mockUnreadCount.mockReset().mockResolvedValue({ unreadMessages: 0 });
  localStorage.clear();
  useUIStore.setState({ sidebarCollapsed: false, contextPanelOpen: true, activeModal: null });
  useSidebarGroupsStore.setState({ openByUser: {} });
  mockChannels.mockReset().mockResolvedValue({ channels: [] });
  mockPresence.mockReset().mockResolvedValue({
    items: [{ userId: 'u-1', status: 'online' }],
    myStatus: 'online',
  });
  mockUpdatePresence.mockReset();
});

describe('Sidebar — larguras', () => {
  it('expandida mede 264px', () => {
    login('admin');
    renderSidebar();
    expect(screen.getByTestId('sidebar')).toHaveStyle({ width: '264px' });
  });

  it('recolhida mede 64px e esconde os rótulos', async () => {
    login('admin');
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: 'Recolher menu' }));

    const sidebar = screen.getByTestId('sidebar');
    expect(sidebar).toHaveStyle({ width: '76px' });
    expect(sidebar.dataset.collapsed).toBe('true');
    expect(screen.queryByText('Personalização')).not.toBeInTheDocument();
  });

  it('expande de volta', async () => {
    login('admin');
    useUIStore.setState({ sidebarCollapsed: true });
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: 'Expandir menu' }));

    expect(screen.getByTestId('sidebar')).toHaveStyle({ width: '264px' });
    expect(screen.getByText('Propostas')).toBeInTheDocument();
  });

  it('o ícone de cada item nunca comprime (flex: 0 0 38px)', () => {
    login('attendant');
    renderSidebar();

    const link = screen.getByRole('link', { name: /Propostas/ });
    const iconBox = link.firstElementChild as HTMLElement;
    expect(iconBox.style.flex).toBe('0 0 38px');
  });
});

describe('Sidebar — conteúdo por perfil (a estrutura é a mesma)', () => {
  it('atendente não vê itens de configuração', () => {
    login('attendant');
    renderSidebar();

    expect(screen.getByText('Atendimento')).toBeInTheDocument();
    expect(screen.getByText('Propostas')).toBeInTheDocument();
    expect(screen.queryByText('Usuários & Permissões')).not.toBeInTheDocument();
    expect(screen.queryByText('Gestão da Operação')).not.toBeInTheDocument();
  });

  it('gestor vê Gestão da Operação, mas não Personalização (admin)', async () => {
    login('manager');
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: 'Gestão' }));
    await userEvent.click(screen.getByRole('button', { name: 'Configurações' }));
    expect(screen.getByText('Gestão da Operação')).toBeInTheDocument();
    expect(screen.getByText('Cadastros')).toBeInTheDocument();
    expect(screen.queryByText('Personalização')).not.toBeInTheDocument();
  });

  it('admin vê tudo do tenant — Configurações com 5 itens (CRMLAB-143)', async () => {
    login('admin');
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: 'Configurações' }));
    for (const label of ['Cadastros', 'Regras', 'Canais & Equipe', 'Integração LIS', 'Personalização']) {
      expect(screen.getByRole('link', { name: label })).toBeInTheDocument();
    }
    // Viraram abas de Cadastros / menu do usuário / saíram do trilho.
    for (const label of [
      'Usuários & Permissões',
      'Cadastro de Exames',
      'Respostas rápidas',
      'Atendentes',
      'Convênios',
      'Finalidades de visita',
      'Minha Conta',
      'Conversão',
    ]) {
      expect(screen.queryByRole('link', { name: label })).not.toBeInTheDocument();
    }
  });

  it('operador da plataforma só vê o console — nada do laboratório', () => {
    login('platform_operator');
    renderSidebar('/platform/tenants');

    expect(screen.getByText('Laboratórios Clientes')).toBeInTheDocument();
    expect(screen.getByText('Assinaturas & Uso')).toBeInTheDocument();
    expect(screen.queryByText('Atendimento')).not.toBeInTheDocument();
    expect(screen.queryByText('Chat Interno')).not.toBeInTheDocument();
  });
});

describe('Sidebar — item ativo', () => {
  it('marca o item da rota atual com fundo branco, texto no accent + barra de 3px à esquerda', () => {
    login('admin');
    renderSidebar('/attendance');

    const active = screen.getByRole('link', { name: /Atendimento/ });
    expect(active).toHaveAttribute('aria-current', 'page');
    expect(active.className).toContain('bg-bg');
    expect(active.className).toContain('text-accent-700');
    expect(active.className).toContain("before:content-['']");
    expect(active.className).toContain('before:bg-accent-500');

    const inactive = screen.getByRole('link', { name: /Propostas/ });
    expect(inactive).not.toHaveAttribute('aria-current');
    expect(inactive.className).toContain('hover:bg-accent-100');
  });
});

describe('Sidebar — Cadastros acende em qualquer aba (CRMLAB-143)', () => {
  it.each(['/catalog', '/quick-replies', '/settings/users', '/settings/attendants', '/settings/insurances', '/settings/visit-purposes'])(
    'em %s o grupo Configurações abre sozinho e "Cadastros" fica ativo',
    (path) => {
      login('admin');
      renderSidebar(path);

      expect(screen.getByRole('button', { name: 'Configurações' })).toHaveAttribute('aria-expanded', 'true');
      const item = screen.getByRole('link', { name: 'Cadastros' });
      expect(item).toHaveAttribute('href', '/settings/registers');
      expect(item.className).toContain('text-accent-700');
      expect(screen.getByRole('link', { name: 'Regras' }).className).not.toContain('text-accent-700');
    },
  );
});

describe('Sidebar — Minha conta no menu do usuário (CRMLAB-143)', () => {
  it('abre /settings/account pelo menu do rodapé', async () => {
    login('attendant');
    render(
      <QueryClientProvider client={newQueryClient()}>
        <MemoryRouter initialEntries={['/proposals']}>
          <Sidebar />
          <Routes>
            <Route path="/settings/account" element={<p>tela da conta</p>} />
            <Route path="*" element={null} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: /Marina Alves/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Minha conta' }));

    expect(screen.getByText('tela da conta')).toBeInTheDocument();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('operador da plataforma não tem o item', async () => {
    login('platform_operator');
    renderSidebar('/platform/tenants');

    await userEvent.click(screen.getByRole('button', { name: /Marina Alves/ }));
    expect(screen.queryByRole('menuitem', { name: 'Minha conta' })).not.toBeInTheDocument();
  });
});

describe('Sidebar — grupos (accordion, CRMLAB-4, revisado em D-129)', () => {
  it('admin vê os 3 grupos, todos FECHADOS por padrão fora da tela atual (CRMLAB-143)', () => {
    login('admin');
    renderSidebar();

    for (const label of ['Visitação Médica', 'Gestão', 'Configurações']) {
      const header = screen.getByRole('button', { name: label });
      expect(header).toHaveAttribute('aria-expanded', 'false');
    }
    expect(screen.queryByRole('button', { name: 'Comunicação' })).not.toBeInTheDocument();
    expect(screen.queryByText('Personalização')).not.toBeInTheDocument();
  });

  it('o grupo da tela atual começa aberto; os outros, fechados', () => {
    login('admin');
    renderSidebar('/results');

    expect(screen.getByRole('button', { name: 'Gestão' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Resultados' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Configurações' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('atendente não tem grupo Gestão; Configurações mostra só Cadastros e Regras', async () => {
    login('attendant');
    renderSidebar();

    expect(screen.queryByRole('button', { name: 'Gestão' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Configurações' }));
    expect(screen.getByText('Cadastros')).toBeInTheDocument();
    expect(screen.getByText('Regras')).toBeInTheDocument();
    expect(screen.queryByText('Canais & Equipe')).not.toBeInTheDocument();
  });

  it('clicar no cabeçalho abre o grupo e mostra os itens; clicar de novo fecha', async () => {
    login('admin');
    renderSidebar();

    const header = screen.getByRole('button', { name: 'Configurações' });
    expect(screen.queryByText('Personalização')).not.toBeInTheDocument();

    await userEvent.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Personalização')).toBeInTheDocument();

    await userEvent.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Personalização')).not.toBeInTheDocument();
  });

  it('fechar o grupo da tela atual vale: a escolha do usuário ganha do default', async () => {
    login('admin');
    renderSidebar('/results');

    const header = screen.getByRole('button', { name: 'Gestão' });
    await userEvent.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'Resultados' })).not.toBeInTheDocument();
  });

  it('operador da plataforma não vê nenhum cabeçalho de grupo (console fica sempre solto)', () => {
    login('platform_operator');
    renderSidebar('/platform/tenants');

    expect(screen.queryByRole('button', { name: 'Gestão' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Comunicação' })).not.toBeInTheDocument();
  });
});

describe('Sidebar — Decisões no grupo Gestão (CRMLAB-150, D-321)', () => {
  it('com o grupo fechado, o cabeçalho Gestão mostra as decisões pendentes', async () => {
    vi.mocked(operationApi.overview).mockResolvedValueOnce({
      pendingDecisions: { total: 2 },
    } as unknown as Awaited<ReturnType<typeof operationApi.overview>>);
    login('admin');
    renderSidebar();

    const header = screen.getByRole('button', { name: 'Gestão' });
    expect(header).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() =>
      expect(screen.getByLabelText('2 decisão(ões) pendente(s) em Gestão')).toBeInTheDocument(),
    );

    await userEvent.click(header);
    expect(screen.getByRole('link', { name: /Decisões/ })).toBeInTheDocument();
  });
});

describe('Sidebar — badge de não lidas do Chat Interno (D-130, CRMLAB-8)', () => {
  it('conta os canais com não lida no item "Chat Interno", não soma mensagens (D-339)', async () => {
    mockChannels.mockResolvedValue({
      channels: [
        fakeChannel({ id: 'c-1', name: '#aprovacoes', unreadCount: 2 }),
        fakeChannel({ id: 'c-2', kind: 'dm', otherUserName: 'Ana', unreadCount: 3 }),
        fakeChannel({ id: 'c-3', name: '#geral', unreadCount: 0 }),
      ],
    });
    login('admin');
    renderSidebar();

    const item = await screen.findByRole('link', { name: /Chat Interno/ });
    await waitFor(() => expect(item).toHaveTextContent('2'));
    expect(item).not.toHaveTextContent('5');
  });

  it('sem mensagens não lidas, o badge não aparece', async () => {
    login('admin');
    renderSidebar();

    const item = await screen.findByRole('link', { name: /Chat Interno/ });
    await waitFor(() => expect(mockChannels).toHaveBeenCalled());
    expect(item).not.toHaveTextContent(/[0-9]/);
  });

  it('recolhida, o item solto "Chat Interno" mostra o NÚMERO no canto do ícone (D-277, CRMLAB-143)', async () => {
    mockChannels.mockResolvedValue({
      channels: [fakeChannel({ id: 'c-1', name: '#aprovacoes', unreadCount: 4 })],
    });
    login('admin');
    useUIStore.setState({ sidebarCollapsed: true });
    renderSidebar();

    const item = await screen.findByRole('link', {
      name: 'Chat Interno — 1 conversas com mensagens não lidas',
    });
    const corner = within(item).getByTestId('sidebar-corner-badge');
    expect(corner).toHaveTextContent('1');
    expect(corner.querySelector('.bg-accent2')).not.toBeNull();
  });
});

describe('Sidebar — contador de não lidas do Atendimento (CRMLAB-112, D-277)', () => {
  it('expandida, mostra o número no item "Atendimento"', async () => {
    mockUnreadCount.mockResolvedValue({ unreadMessages: 7 });
    login('attendant');
    renderSidebar();

    const item = screen.getByRole('link', { name: /Atendimento/ });
    await waitFor(() => expect(item).toHaveTextContent('7'));
    expect(within(item).getByLabelText('7 conversas com mensagens não lidas')).toBeInTheDocument();
  });

  it('recolhida, o número fica no canto do ícone dos dois itens — não um ponto', async () => {
    mockUnreadCount.mockResolvedValue({ unreadMessages: 3 });
    mockChannels.mockResolvedValue({
      channels: [fakeChannel({ id: 'c-1', name: '#geral', unreadCount: 2 })],
    });
    login('attendant');
    renderSidebar('/attendance'); // atendente no inbox: recolhe sozinha

    const atendimento = await screen.findByRole('link', {
      name: 'Atendimento — 3 conversas com mensagens não lidas',
    });
    expect(within(atendimento).getByTestId('sidebar-corner-badge')).toHaveTextContent('3');
    // Chat Interno é item solto desde o CRMLAB-143: o número fica no próprio ícone.
    const chat = await screen.findByRole('link', {
      name: 'Chat Interno — 1 conversas com mensagens não lidas',
    });
    expect(within(chat).getByTestId('sidebar-corner-badge')).toHaveTextContent('1');
  });

  it('acima de 99 mostra "99+", expandida e recolhida', async () => {
    mockUnreadCount.mockResolvedValue({ unreadMessages: 150 });
    login('admin');
    renderSidebar();

    const item = screen.getByRole('link', { name: /Atendimento/ });
    await waitFor(() => expect(item).toHaveTextContent('99+'));

    await userEvent.click(screen.getByRole('button', { name: 'Recolher menu' }));
    const collapsed = screen.getByRole('link', { name: 'Atendimento — 150 conversas com mensagens não lidas' });
    expect(within(collapsed).getByTestId('sidebar-corner-badge')).toHaveTextContent('99+');
  });

  it('zero não mostra nada, nem recolhida', async () => {
    login('attendant');
    useUIStore.setState({ sidebarCollapsed: true });
    renderSidebar();

    await waitFor(() => expect(mockUnreadCount).toHaveBeenCalled());
    expect(screen.queryByTestId('sidebar-corner-badge')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Atendimento' })).toBeInTheDocument();
  });

  it('refaz a contagem quando o escopo `conversations` é invalidado (WS new_message / abrir = ler)', async () => {
    mockUnreadCount.mockResolvedValue({ unreadMessages: 1 });
    login('attendant');
    const queryClient = newQueryClient();
    renderSidebar('/proposals', queryClient);

    const item = screen.getByRole('link', { name: /Atendimento/ });
    await waitFor(() => expect(item).toHaveTextContent('1'));

    mockUnreadCount.mockResolvedValue({ unreadMessages: 0 });
    await queryClient.invalidateQueries({ queryKey: queryScopes.conversations });
    await waitFor(() => expect(item).not.toHaveTextContent(/[0-9]/));

    mockUnreadCount.mockResolvedValue({ unreadMessages: 4 });
    await queryClient.invalidateQueries({ queryKey: queryScopes.conversations });
    await waitFor(() => expect(item).toHaveTextContent('4'));
  });

  it('Chat Interno: refaz a contagem quando `internal_chat.new_message` invalida os canais', async () => {
    login('attendant');
    const queryClient = newQueryClient();
    renderSidebar('/proposals', queryClient);
    const item = await screen.findByRole('link', { name: /Chat Interno/ });
    await waitFor(() => expect(mockChannels).toHaveBeenCalled());
    expect(item).not.toHaveTextContent(/[0-9]/);

    mockChannels.mockResolvedValue({
      channels: [fakeChannel({ id: 'c-1', name: '#geral', unreadCount: 5 })],
    });
    await queryClient.invalidateQueries({ queryKey: queryKeys.internalChannels() });
    await waitFor(() => expect(item).toHaveTextContent('1'));
  });
});

describe('Sidebar — ícone do grupo (CRMLAB-44)', () => {
  it('cada cabeçalho de grupo mostra um ícone antes do label', () => {
    login('admin');
    renderSidebar();

    for (const label of ['Visitação Médica', 'Gestão', 'Configurações']) {
      expect(screen.getByRole('button', { name: label }).querySelector('svg')).not.toBeNull();
    }
  });

  it('recolhida, os subitens do grupo não vazam como ícones soltos', () => {
    login('admin');
    useUIStore.setState({ sidebarCollapsed: true });
    renderSidebar();

    expect(screen.queryByRole('link', { name: /Cadastros/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Personalização/ })).not.toBeInTheDocument();
  });
});

describe('Sidebar — persistência do recolher/expandir (CRMLAB-44)', () => {
  it('grava a preferência em localStorage ao alternar', async () => {
    login('admin');
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: 'Recolher menu' }));

    expect(localStorage.getItem('crm-lab.sidebar-collapsed')).toBe('true');
  });

  it('lê a preferência salva ao montar', () => {
    localStorage.setItem('crm-lab.sidebar-collapsed', 'true');
    useUIStore.setState({ sidebarCollapsed: useUIStore.getState().sidebarCollapsed });
    // Recria o estado inicial do store a partir do localStorage, como no boot real da página.
    useUIStore.setState({ sidebarCollapsed: localStorage.getItem('crm-lab.sidebar-collapsed') === 'true' });
    login('admin');
    renderSidebar();

    expect(screen.getByTestId('sidebar')).toHaveStyle({ width: '76px' });
  });
});

describe('Sidebar — recolhe sozinha no inbox do atendente', () => {
  it('atendente em /attendance começa recolhida', () => {
    login('attendant');
    renderSidebar('/attendance');

    expect(screen.getByTestId('sidebar')).toHaveStyle({ width: '76px' });
    expect(useUIStore.getState().sidebarCollapsed).toBe(true);
  });

  it('gestor em /attendance NÃO é recolhido automaticamente', () => {
    login('manager');
    renderSidebar('/attendance');

    expect(screen.getByTestId('sidebar')).toHaveStyle({ width: '264px' });
  });

  it('atendente fora do inbox mantém o trilho expandido', () => {
    login('attendant');
    renderSidebar('/proposals');

    expect(screen.getByTestId('sidebar')).toHaveStyle({ width: '264px' });
  });
});

describe('Sidebar — preferências do aviso de mensagem nova (CRMLAB-72, D-241)', () => {
  it('alterna som e notificação no menu do usuário e grava no localStorage', async () => {
    useMessageAlertsStore.setState({ soundEnabled: true, notificationsEnabled: true });
    login('attendant');
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: /Marina Alves/ }));
    const sound = screen.getByRole('menuitemcheckbox', { name: 'Som de mensagem nova' });
    const notifications = screen.getByRole('menuitemcheckbox', {
      name: 'Notificações do navegador',
    });
    expect(sound).toHaveAttribute('aria-checked', 'true');
    expect(notifications).toHaveAttribute('aria-checked', 'true');

    await userEvent.click(sound);
    await userEvent.click(notifications);

    expect(sound).toHaveAttribute('aria-checked', 'false');
    expect(notifications).toHaveAttribute('aria-checked', 'false');
    expect(localStorage.getItem('crm-lab.alerts.sound')).toBe('false');
    expect(localStorage.getItem('crm-lab.alerts.notifications')).toBe('false');
  });

  it('operador da plataforma não vê as preferências (não recebe conversa)', async () => {
    login('platform_operator');
    renderSidebar('/platform/tenants');

    await userEvent.click(screen.getByRole('button', { name: /Marina Alves/ }));
    expect(screen.queryByRole('menuitemcheckbox')).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Sair' })).toBeInTheDocument();
  });
});

describe('Sidebar — status da atendente (CRMLAB-120, D-286)', () => {
  it('mostra a bolinha do status efetivo no avatar', async () => {
    mockPresence.mockResolvedValue({ items: [{ userId: 'u-1', status: 'away' }], myStatus: 'busy' });
    login('attendant');
    renderSidebar();
    expect(await screen.findByRole('img', { name: 'Status: Ausente' })).toBeInTheDocument();
  });

  it('o menu marca o escolhido, não oferece Offline e troca o status', async () => {
    mockPresence.mockResolvedValue({ items: [{ userId: 'u-1', status: 'away' }], myStatus: 'busy' });
    mockUpdatePresence.mockResolvedValue({
      items: [{ userId: 'u-1', status: 'online' }],
      myStatus: 'online',
    });
    login('attendant');
    renderSidebar();
    await screen.findByRole('img', { name: 'Status: Ausente' });

    await userEvent.click(screen.getByRole('button', { name: /Marina Alves/ }));
    const radios = screen.getAllByRole('menuitemradio');
    expect(radios.map((r) => r.textContent)).toEqual(['Online', 'Ocupado', 'Ausente']);
    expect(screen.getByRole('menuitemradio', { name: /Ocupado/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    await userEvent.click(screen.getByRole('menuitemradio', { name: /Online/ }));
    expect(mockUpdatePresence).toHaveBeenCalledWith({ status: 'online' });
    await waitFor(() =>
      expect(screen.getByRole('menuitemradio', { name: /Online/ })).toHaveAttribute(
        'aria-checked',
        'true',
      ),
    );
  });

  it('operador da plataforma não tem status', async () => {
    login('platform_operator');
    renderSidebar('/platform/tenants');
    await userEvent.click(screen.getByRole('button', { name: /Marina Alves/ }));
    expect(screen.queryByRole('menuitemradio')).not.toBeInTheDocument();
    expect(mockPresence).not.toHaveBeenCalled();
  });
});
