import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  LisBudgetsFilters,
  ListPendingLisBudgetsResponse,
  PendingLisBudget,
  PendingLisBudgetsSummary,
  SendActiveSearchMessageResponse,
  WhatsAppTemplate,
} from '@crm-lab/shared';
import { ApiError } from '@/api/client';
import { proposalsApi } from '@/api/proposals';
import { whatsappTemplatesApi } from '@/api/whatsapp-templates';
import { useAuthStore } from '@/stores/auth.store';
import { querySuccess } from '@/test/query-mocks';
import { ToastProvider } from '@/components/ui';
import ActiveSearch from './ActiveSearch';
import * as lisApi from '@/api/lis';
import { defaultLisFilters, useUIStore } from '@/stores/ui.store';

vi.mock('@/api/lis', async () => {
  const actual = await vi.importActual('@/api/lis');
  return {
    ...actual,
    useLisBudgetsPending: vi.fn(),
    useLisBudgetsPendingSummary: vi.fn(),
    useLisBudgetsFilters: vi.fn(),
  };
});

const useLisBudgetsPending = vi.mocked(lisApi.useLisBudgetsPending);
const useLisBudgetsPendingSummary = vi.mocked(lisApi.useLisBudgetsPendingSummary);
const useLisBudgetsFilters = vi.mocked(lisApi.useLisBudgetsFilters);

const pendingBudget: PendingLisBudget = {
  id: 'b-1',
  number: '48213',
  patientName: 'João Santos',
  principalInsuranceName: 'Unimed Tubarão',
  totalValue: 452.3,
  attendantName: 'Maria Souza',
  attendantId: 'a-1',
  requisitionNumber: 'REQ-9911',
  requisitionValue: 452.3,
  issuedOn: '2026-08-20',
  daysOpen: 12,
  ageBand: '8-15',
  proposalId: 'p-1',
  whatsappBlocker: null,
  activeSearchMessage: null,
};

const PESQUISA: WhatsAppTemplate = {
  name: 'pesquisa_motivo_pre_cadastro',
  language: 'pt_BR',
  category: 'utility',
  body: 'Olá! Aqui é {{1}}, do Laboratório Santé!',
  variables: [{ index: 1, example: 'Thaisy' }],
};

const listTemplates = vi.spyOn(whatsappTemplatesApi, 'list');
const sendActiveSearch = vi.spyOn(proposalsApi, 'activeSearchMessage');

const summary: PendingLisBudgetsSummary = {
  total: { count: 34, value: 18500 },
  byAgeBand: {
    '0-7': { count: 10, value: 5200 },
    '8-15': { count: 12, value: 6800 },
    '16-30': { count: 8, value: 4500 },
    '30+': { count: 4, value: 2000 },
  },
};

const filters: LisBudgetsFilters = {
  attendants: [{ id: 'a-1', name: 'Maria Souza' }],
  insurances: [],
  issuedOnRange: { min: '2025-01-05', max: '2026-08-30' },
};

function pendingResult(overrides: Partial<ListPendingLisBudgetsResponse> = {}) {
  return querySuccess<ListPendingLisBudgetsResponse>({
    budgets: [pendingBudget],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    ...overrides,
  });
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter>
          <ActiveSearch />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const SEND_LABEL = 'Enviar mensagem de busca ativa para João Santos';

describe('ActiveSearch (/active-search)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUIStore.setState({ lisFilters: defaultLisFilters() });
    useLisBudgetsPending.mockReturnValue(pendingResult());
    useLisBudgetsPendingSummary.mockReturnValue(querySuccess(summary));
    useLisBudgetsFilters.mockReturnValue(querySuccess(filters));
    listTemplates.mockResolvedValue({ templates: [PESQUISA] });
    useAuthStore.setState({
      user: { id: 'u-1', email: 'ana@lab.test', name: 'Ana Paula Souza', role: 'attendant', discountLimit: 0 },
    });
  });

  it('não tem mais os cartões de topo (D-334)', () => {
    renderPage();

    expect(screen.queryByText('Total em aberto')).not.toBeInTheDocument();
  });

  it('busca a fila e o summary com o período compartilhado (D-117, D-334)', () => {
    useUIStore.setState({
      lisFilters: { startDate: '2026-10-01', endDate: '2026-10-31', attendantId: '', insuranceId: '' },
    });
    renderPage();

    expect(useLisBudgetsPending).toHaveBeenCalledWith(
      expect.objectContaining({ startDate: '2026-10-01', endDate: '2026-10-31' }),
      { enabled: true },
    );
    expect(useLisBudgetsPendingSummary).toHaveBeenCalledWith(
      expect.objectContaining({ startDate: '2026-10-01', endDate: '2026-10-31' }),
      { enabled: true },
    );
  });

  it('período inválido não dispara a busca', () => {
    useUIStore.setState({
      lisFilters: { startDate: '2026-10-31', endDate: '2026-10-01', attendantId: '', insuranceId: '' },
    });
    renderPage();

    expect(useLisBudgetsPending).toHaveBeenLastCalledWith(expect.anything(), { enabled: false });
    expect(screen.getByRole('button', { name: 'Exportar PDF' })).toBeDisabled();
  });

  it('lista a fila ordenada por dias em aberto, com AgeBadge por linha', async () => {
    renderPage();

    expect(await screen.findByText('48213')).toBeInTheDocument();
    expect(screen.getByText('12 dias · 8-15')).toBeInTheDocument();
  });

  it('vazio mostra "Nenhum orçamento em aberto" com tom positivo', () => {
    useLisBudgetsPending.mockReturnValue(
      pendingResult({ budgets: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } }),
    );
    renderPage();

    expect(screen.getByText('Nenhum orçamento em aberto')).toBeInTheDocument();
  });

  describe('mensagem de busca ativa pelo WhatsApp (CRMLAB-213, D-345)', () => {
    it('ícone abre a prévia com o primeiro nome de quem envia e envia ao confirmar', async () => {
      const response: SendActiveSearchMessageResponse = {
        conversationId: 'c-1',
        message: {} as SendActiveSearchMessageResponse['message'],
        activeSearchMessage: { sentAt: '2026-12-09T18:20:00.000Z', sentByName: 'Ana Paula Souza' },
      };
      sendActiveSearch.mockResolvedValue(response);
      renderPage();

      await waitFor(() => expect(screen.getByRole('button', { name: SEND_LABEL })).toBeEnabled());
      fireEvent.click(screen.getByRole('button', { name: SEND_LABEL }));

      expect(screen.getByLabelText('Prévia da mensagem')).toHaveTextContent(
        'Olá! Aqui é Ana, do Laboratório Santé!',
      );
      fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));

      await waitFor(() => expect(sendActiveSearch).toHaveBeenCalledWith('p-1'));
      expect(await screen.findByText('Mensagem enviada.')).toBeInTheDocument();
    });

    it('sem proposta: ícone desabilitado com a dica do motivo', async () => {
      useLisBudgetsPending.mockReturnValue(
        pendingResult({
          budgets: [{ ...pendingBudget, proposalId: null, whatsappBlocker: 'no_proposal' }],
        }),
      );
      renderPage();

      const button = await screen.findByRole('button', { name: SEND_LABEL });
      expect(button).toBeDisabled();
      fireEvent.mouseEnter(button.parentElement!.parentElement!);
      expect(screen.getByRole('tooltip')).toHaveTextContent('Orçamento sem proposta no CRM');
    });

    it('modelo ainda não aprovado: ícone desabilitado', async () => {
      listTemplates.mockResolvedValue({ templates: [] });
      renderPage();

      const button = await screen.findByRole('button', { name: SEND_LABEL });
      await waitFor(() => expect(listTemplates).toHaveBeenCalled());
      expect(button).toBeDisabled();
    });

    it('mostra a marca do último envio', async () => {
      useLisBudgetsPending.mockReturnValue(
        pendingResult({
          budgets: [
            {
              ...pendingBudget,
              activeSearchMessage: { sentAt: '2026-12-09T18:20:00.000Z', sentByName: 'Thaisy Souza' },
            },
          ],
        }),
      );
      renderPage();

      expect(await screen.findByText(/Enviada .* · Thaisy/)).toBeInTheDocument();
    });

    it('conversa com outra atendente: o aviso fica no modal', async () => {
      sendActiveSearch.mockRejectedValue(
        new ApiError('CONVERSATION_ALREADY_ASSIGNED', 'x', 409, { assignedToName: 'Bia' }),
      );
      renderPage();

      await waitFor(() => expect(screen.getByRole('button', { name: SEND_LABEL })).toBeEnabled());
      fireEvent.click(screen.getByRole('button', { name: SEND_LABEL }));
      fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'A conversa deste paciente já está em atendimento com Bia.',
      );
    });
  });
});
