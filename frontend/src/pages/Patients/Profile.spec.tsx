import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  GetPatientTimelineDayResponse,
  ListPatientTimelineDaysResponse,
  ListProposalsResponse,
  Message,
  PatientDetail,
  PatientExport,
  UserRole,
} from '@crm-lab/shared';
import { ApiError } from '@/api/client';
import { patientsApi } from '@/api/patients';
import type * as ProposalsApiModule from '@/api/proposals';
import { proposalsApi } from '@/api/proposals';
import { ToastProvider } from '@/components/ui';
import { useAuthStore } from '@/stores';
import { useUIStore } from '@/stores/ui.store';
import PatientProfile from './Profile';

/**
 * Os mocks devolvem o shape EXATO de `shared/types` — as constantes abaixo são
 * anotadas com o tipo do contrato, então um campo faltando ou um campo a mais
 * quebra o typecheck aqui, e não em produção. Sem `as any` em lugar nenhum
 * (pendência D1 da Onda 5).
 */

vi.mock('@/api/patients', () => ({
  patientsApi: {
    list: vi.fn(),
    get: vi.fn(),
    update: vi.fn(),
    timeline: vi.fn(),
    timelineDays: vi.fn(),
    timelineDay: vi.fn(),
    export: vi.fn(),
    anonymize: vi.fn(),
    inactivate: vi.fn(),
    reactivate: vi.fn(),
  },
}));

vi.mock('@/api/proposals', async () => {
  const actual = await vi.importActual<typeof ProposalsApiModule>('@/api/proposals');
  return { ...actual, proposalsApi: { ...actual.proposalsApi, list: vi.fn() } };
});

const getMock = vi.mocked(patientsApi.get);
const updateMock = vi.mocked(patientsApi.update);
const timelineDaysMock = vi.mocked(patientsApi.timelineDays);
const timelineDayMock = vi.mocked(patientsApi.timelineDay);
const exportMock = vi.mocked(patientsApi.export);
const anonymizeMock = vi.mocked(patientsApi.anonymize);
const inactivateMock = vi.mocked(patientsApi.inactivate);
const reactivateMock = vi.mocked(patientsApi.reactivate);
const listProposalsMock = vi.mocked(proposalsApi.list);

const PATIENT_ID = '3f1c9b0e-2d54-4a7b-9c11-8e2a6d5f4b30';

const patient: PatientDetail = {
  id: PATIENT_ID,
  phone: '(11) 98765-4321',
  name: 'João Santos',
  email: 'joao@email.com',
  birthDate: '1984-03-12',
  document: '12345678900',
  notes: 'Prefere coleta pela manhã.',
  tags: ['convênio'],
  customFields: { convenio: 'Unimed' },
  anonymizedAt: null,
  inactivatedAt: null,
  inactivationReason: null,
  conversationCount: 4,
  proposalCount: 2,
  lastInteractionAt: '2026-08-23T14:30:00.000Z',
  canEdit: true,
  createdAt: '2026-06-02T10:00:00.000Z',
  updatedAt: '2026-08-20T09:15:00.000Z',
};

const CONVERSATION_ID = 'a7f3c2d1-4e58-49b6-8c02-7d1e5f9a3b64';

function textMessage(
  id: string,
  senderType: Message['senderType'],
  senderName: string,
  content: string,
  createdAt: string,
): Message {
  return {
    id,
    conversationId: CONVERSATION_ID,
    senderType,
    senderId: senderType === 'agent' ? 'user-2' : null,
    senderName,
    content,
    messageType: 'text',
    attachmentUrl: null,
    status: 'read',
    readAt: null,
    createdAt,
  };
}

/** Dias (CRMLAB-203, D-341): página 1 com dois dias, página 2 com um. */
const daysPage1: ListPatientTimelineDaysResponse = {
  days: [
    { day: '2026-08-23', messageCount: 1, entryCount: 3 },
    { day: '2026-08-20', messageCount: 0, entryCount: 1 },
  ],
  timezone: 'America/Sao_Paulo',
  pagination: { page: 1, limit: 30, total: 31, totalPages: 2 },
};

const daysPage2: ListPatientTimelineDaysResponse = {
  days: [{ day: '2026-08-19', messageCount: 1, entryCount: 1 }],
  timezone: 'America/Sao_Paulo',
  pagination: { page: 2, limit: 30, total: 31, totalPages: 2 },
};

/** As quatro espécies da união, espalhadas pelos dias. */
const dayContents: Record<string, GetPatientTimelineDayResponse> = {
  '2026-08-23': {
    day: '2026-08-23',
    truncated: false,
    entries: [
      {
        id: 'message:b1d4e7a9-5c62-4e30-9f81-2a7c8b3d6e05',
        kind: 'message',
        at: '2026-08-23T14:25:00.000Z',
        message: textMessage(
          'b1d4e7a9-5c62-4e30-9f81-2a7c8b3d6e05',
          'patient',
          'João Santos',
          'Olá, quanto custa um hemograma?',
          '2026-08-23T14:25:00.000Z',
        ),
      },
      {
        id: 'proposal_created:6d9a4c2b-71e5-4f18-8b0a-3c5d2e9f1a44',
        kind: 'proposal_created',
        at: '2026-08-23T14:40:00.000Z',
        proposalId: '6d9a4c2b-71e5-4f18-8b0a-3c5d2e9f1a44',
        status: 'orcamento_enviado',
        discountPercent: 10,
        totalPrice: 179.8,
        createdByName: 'Maria Souza',
      },
      {
        id: 'proposal_stage_changed:8c2e1f77-0b13-4a3d-9d54-1f0e6b7a2c19',
        kind: 'proposal_stage_changed',
        at: '2026-08-23T15:00:00.000Z',
        proposalId: '6d9a4c2b-71e5-4f18-8b0a-3c5d2e9f1a44',
        from: 'orcamento_enviado',
        to: 'follow_up',
        changedByName: 'Maria Souza',
      },
    ],
  },
  '2026-08-20': {
    day: '2026-08-20',
    truncated: false,
    entries: [
      {
        id: `conversation_started:${CONVERSATION_ID}`,
        kind: 'conversation_started',
        at: '2026-08-20T10:00:00.000Z',
        conversationId: CONVERSATION_ID,
        channel: 'whatsapp',
      },
    ],
  },
  '2026-08-19': {
    day: '2026-08-19',
    truncated: false,
    entries: [
      {
        id: 'message:0d0a4c2b-71e5-4f18-8b0a-3c5d2e9f1a99',
        kind: 'message',
        at: '2026-08-19T12:00:00.000Z',
        message: textMessage(
          '0d0a4c2b-71e5-4f18-8b0a-3c5d2e9f1a99',
          'agent',
          'Maria Souza',
          'Bom dia! Como posso ajudar?',
          '2026-08-19T12:00:00.000Z',
        ),
      },
    ],
  },
};

const proposalsResponse: ListProposalsResponse = {
  proposals: [
    {
      id: '6d9a4c2b-71e5-4f18-8b0a-3c5d2e9f1a44',
      proposalNumber: 1,
      conversationId: 'a7f3c2d1-4e58-49b6-8c02-7d1e5f9a3b64',
      patientName: 'João Santos',
      status: 'orcamento_enviado',
      discountPercent: 10,
      totalPrice: 179.8,
      createdBy: 'user-2',
      createdByName: 'Maria Souza',
      approvalStatus: 'none',
      reasonLost: null,
      createdAt: '2026-08-23T14:40:00.000Z',
      updatedAt: '2026-08-23T15:00:00.000Z',
      closedAt: null,
      insuranceId: null,
      lisBudgetNumber: null,
      lisReconciledAt: null,
      origin: 'crm',
      lisRequisitionNumber: null,
      lisIssuedOn: null,
      lisAttendantName: null,
    },
  ],
  pagination: { page: 1, limit: 12, total: 1, totalPages: 1 },
};

const exportResponse: PatientExport = {
  generatedAt: '2026-08-24T12:00:00.000Z',
  patient: {
    id: patient.id,
    phone: patient.phone,
    name: patient.name,
    email: patient.email,
    birthDate: patient.birthDate,
    document: patient.document,
    notes: patient.notes,
    tags: patient.tags,
    customFields: patient.customFields,
    anonymizedAt: null,
    inactivatedAt: null,
    inactivationReason: null,
    createdAt: patient.createdAt,
    updatedAt: patient.updatedAt,
  },
  conversations: [],
  proposals: [],
};

function signIn(role: UserRole) {
  useAuthStore.setState({
    user: { id: 'user-1', email: 'a@lab.com.br', name: 'Ana', role, discountLimit: 10 },
  });
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={[`/contacts/${PATIENT_ID}`]}>
          <Routes>
            <Route path="/contacts/:id" element={<PatientProfile />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('Ficha do Paciente', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    signIn('manager');
    getMock.mockResolvedValue(patient);
    timelineDaysMock.mockImplementation((_id, query) =>
      Promise.resolve(query?.page === 2 ? daysPage2 : daysPage1),
    );
    timelineDayMock.mockImplementation((_id, day) => {
      const content = dayContents[day];
      return content ? Promise.resolve(content) : Promise.reject(new Error(`dia sem fixture: ${day}`));
    });
    listProposalsMock.mockResolvedValue(proposalsResponse);
    updateMock.mockResolvedValue(patient);
    exportMock.mockResolvedValue(exportResponse);
    inactivateMock.mockResolvedValue({ ...patient, inactivatedAt: '2026-09-15T12:00:00.000Z', inactivationReason: 'Mudou de laboratorio' });
    reactivateMock.mockResolvedValue(patient);
    useUIStore.setState({ activeModal: null });
  });

  afterEach(() => {
    useAuthStore.setState({ user: null });
  });

  /* ── Bloco 1: cadastro e contadores ─────────────────────────────────── */

  it('renderiza cadastro, contadores e telefone do contrato', async () => {
    renderPage();

    expect(await screen.findByRole('heading', { name: 'João Santos' })).toBeInTheDocument();
    expect(screen.getByLabelText('Nome')).toHaveValue('João Santos');
    expect(screen.getByLabelText('E-mail')).toHaveValue('joao@email.com');
    expect(screen.getByLabelText('CPF')).toHaveValue('12345678900');
    expect(screen.getByLabelText('Anotações internas')).toHaveValue('Prefere coleta pela manhã.');

    const summary = within(screen.getByLabelText('Resumo da ficha'));
    expect(summary.getByText('4')).toBeInTheDocument();
    expect(summary.getByText('2')).toBeInTheDocument();
  });

  it('faz as TRÊS chamadas da ficha — cadastro, timeline e /proposals?patientId', async () => {
    renderPage();

    await waitFor(() => expect(listProposalsMock).toHaveBeenCalled());
    expect(getMock).toHaveBeenCalledWith(PATIENT_ID);
    expect(timelineDaysMock).toHaveBeenCalledWith(
      PATIENT_ID,
      expect.objectContaining({ page: 1, limit: 30, order: 'desc' }),
    );
    // O dia mais recente já vem aberto: o conteúdo dele é buscado sem clique.
    await waitFor(() =>
      expect(timelineDayMock).toHaveBeenCalledWith(PATIENT_ID, '2026-08-23', { order: 'asc' }),
    );
    expect(timelineDayMock).toHaveBeenCalledTimes(1);
    expect(listProposalsMock).toHaveBeenCalledWith(
      expect.objectContaining({ patientId: PATIENT_ID, page: 1 }),
    );
  });

  it('D-106: telefone é editável e entra no PATCH quando muda', async () => {
    const user = userEvent.setup();
    updateMock.mockResolvedValue({ ...patient, phone: '+5548987654321' });
    renderPage();

    const phone = await screen.findByLabelText('Telefone');
    expect(phone).not.toBeDisabled();
    expect(phone).toHaveValue('(11) 98765-4321');

    await user.clear(phone);
    await user.type(phone, '(48) 98765-4321');
    await user.click(screen.getByRole('button', { name: 'Salvar cadastro' }));

    await waitFor(() => {
      expect(updateMock).toHaveBeenCalledWith(
        PATIENT_ID,
        expect.objectContaining({ phone: '(48) 98765-4321' }),
      );
    });
  });

  it('D-106: telefone já usado por outro paciente mostra erro no campo, não trava a tela', async () => {
    const user = userEvent.setup();
    updateMock.mockRejectedValue(
      new ApiError('CONFLICT', 'Conflito', 409, { reason: 'phone_already_in_use' }),
    );
    renderPage();

    const phone = await screen.findByLabelText('Telefone');
    await user.clear(phone);
    await user.type(phone, '(48) 99999-8888');
    await user.click(screen.getByRole('button', { name: 'Salvar cadastro' }));

    expect(
      await screen.findByText('Este telefone já pertence a outro contato.'),
    ).toBeInTheDocument();
  });

  it('mostra "não encontrado" (não "sem permissão") quando a API responde 404', async () => {
    getMock.mockRejectedValue(new ApiError('NOT_FOUND', 'Paciente não encontrado', 404));

    renderPage();

    expect(await screen.findByText('Contato não encontrado')).toBeInTheDocument();
    expect(screen.queryByText(/permiss/i)).not.toBeInTheDocument();
  });

  /* ── PATCH parcial ──────────────────────────────────────────────────── */

  it('envia no PATCH apenas o campo alterado', async () => {
    const user = userEvent.setup();
    renderPage();

    const name = await screen.findByLabelText('Nome');
    await user.clear(name);
    await user.type(name, 'João S. Santos');
    await user.click(screen.getByRole('button', { name: 'Salvar cadastro' }));

    await waitFor(() => expect(updateMock).toHaveBeenCalled());
    expect(updateMock).toHaveBeenCalledWith(PATIENT_ID, { name: 'João S. Santos' });
  });

  it('envia `null` para o campo esvaziado — `null` apaga, ausente preserva', async () => {
    const user = userEvent.setup();
    renderPage();

    const email = await screen.findByLabelText('E-mail');
    await user.clear(email);
    await user.click(screen.getByRole('button', { name: 'Salvar cadastro' }));

    await waitFor(() => expect(updateMock).toHaveBeenCalled());
    const [, body] = updateMock.mock.calls[0] ?? [];
    expect(body).toEqual({ email: null });
    // Os campos intocados NÃO viajam: enviá-los seria apagá-los sem querer.
    expect(body).not.toHaveProperty('name');
    expect(body).not.toHaveProperty('notes');
    expect(body).not.toHaveProperty('phone');
  });

  it('não permite salvar quando nada mudou', async () => {
    renderPage();

    expect(await screen.findByRole('button', { name: 'Salvar cadastro' })).toBeDisabled();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('marca o campo com o motivo de VALIDATION_ERROR do backend', async () => {
    const user = userEvent.setup();
    updateMock.mockRejectedValue(
      new ApiError('VALIDATION_ERROR', 'Dados inválidos', 400, {
        fields: { document: 'CPF inválido' },
      }),
    );

    renderPage();

    const cpf = await screen.findByLabelText('CPF');
    await user.clear(cpf);
    await user.type(cpf, '11111111111');
    await user.click(screen.getByRole('button', { name: 'Salvar cadastro' }));

    expect(await screen.findByText('CPF inválido')).toBeInTheDocument();
  });

  it('bloqueia a edição de cadastro já anonimizado', async () => {
    getMock.mockResolvedValue({
      ...patient,
      name: null,
      email: null,
      birthDate: null,
      document: null,
      notes: null,
      tags: [],
      customFields: {},
      anonymizedAt: '2026-08-24T12:05:00.000Z',
    });

    renderPage();

    expect(await screen.findByText(/Cadastro anonimizado a pedido do titular/)).toBeInTheDocument();
    expect(screen.getByLabelText('Nome')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Salvar cadastro' })).not.toBeInTheDocument();
  });

  it('D-273: ficha aberta pela encerrada alheia (canEdit false) fica só leitura, sem salvar nem inativar', async () => {
    signIn('attendant');
    getMock.mockResolvedValue({ ...patient, canEdit: false });

    renderPage();

    expect(await screen.findByTestId('patient-read-only')).toBeInTheDocument();
    expect(screen.getByLabelText('Nome')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Salvar cadastro' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Inativar contato' })).not.toBeInTheDocument();
    expect(updateMock).not.toHaveBeenCalled();
  });

  /* ── Bloco 2: timeline ──────────────────────────────────────────────── */

  it('lista os dias e abre o mais recente com a conversa em balões e os eventos', async () => {
    renderPage();

    const timeline = within(await screen.findByLabelText('Histórico de interações'));
    const recente = await timeline.findByRole('button', { name: /Dom, 23\/08\/2026/ });
    expect(recente).toHaveAttribute('aria-expanded', 'true');
    expect(recente).toHaveTextContent('1 mensagem');
    const anterior = timeline.getByRole('button', { name: /Qui, 20\/08\/2026/ });
    expect(anterior).toHaveAttribute('aria-expanded', 'false');
    expect(anterior).toHaveTextContent('1 interação');

    // Texto inteiro no balão, não a prévia de 160.
    expect(await timeline.findByText('Olá, quanto custa um hemograma?')).toBeInTheDocument();
    expect(timeline.queryByText(/prévia de até 160/)).not.toBeInTheDocument();
    expect(timeline.getByText(/Orçamento criado/)).toBeInTheDocument();
    expect(timeline.getByText('R$ 179,80')).toBeInTheDocument();
    expect(timeline.getByText(/Estágio: Orçamento enviado → Follow-up/)).toBeInTheDocument();
    // O dia fechado não carrega nem mostra nada.
    expect(timeline.queryByText(/Conversa iniciada/)).not.toBeInTheDocument();
  });

  it('abre e fecha um dia pelo cabeçalho', async () => {
    const user = userEvent.setup();
    renderPage();

    const timeline = within(await screen.findByLabelText('Histórico de interações'));
    const anterior = await timeline.findByRole('button', { name: /Qui, 20\/08\/2026/ });
    await user.click(anterior);

    expect(anterior).toHaveAttribute('aria-expanded', 'true');
    expect(await timeline.findByText(/Conversa iniciada · WhatsApp/)).toBeInTheDocument();
    expect(timelineDayMock).toHaveBeenCalledWith(PATIENT_ID, '2026-08-20', { order: 'asc' });
    // Vários abertos ao mesmo tempo: o mais recente continua aberto.
    expect(timeline.getByRole('button', { name: /Dom, 23\/08\/2026/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    await user.click(anterior);
    expect(anterior).toHaveAttribute('aria-expanded', 'false');
    expect(timeline.queryByText(/Conversa iniciada/)).not.toBeInTheDocument();
  });

  it('o link do orçamento no dia abre o Modal da Proposta', async () => {
    const user = userEvent.setup();
    renderPage();

    const timeline = within(await screen.findByLabelText('Histórico de interações'));
    await user.click(await timeline.findByRole('button', { name: 'Abrir orçamento' }));

    expect(useUIStore.getState().activeModal).toEqual({
      kind: 'proposal',
      id: '6d9a4c2b-71e5-4f18-8b0a-3c5d2e9f1a44',
    });
  });

  it('pagina por dia pedindo a página 2 ao servidor', async () => {
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText(/página 1 de 2/)).toBeInTheDocument();

    const timeline = within(screen.getByLabelText('Histórico de interações'));
    await user.click(timeline.getByRole('button', { name: 'Próxima' }));

    // O primeiro dia da página nova vem aberto.
    expect(await screen.findByText('Bom dia! Como posso ajudar?')).toBeInTheDocument();
    expect(screen.getByText(/página 2 de 2/)).toBeInTheDocument();
    expect(timelineDaysMock).toHaveBeenCalledWith(PATIENT_ID, expect.objectContaining({ page: 2 }));
    expect(screen.queryByText('Olá, quanto custa um hemograma?')).not.toBeInTheDocument();
  });

  it('mostra o estado vazio da timeline sem inventar linhas', async () => {
    timelineDaysMock.mockResolvedValue({
      days: [],
      timezone: 'America/Sao_Paulo',
      pagination: { page: 1, limit: 30, total: 0, totalPages: 0 },
    });

    renderPage();

    expect(await screen.findByText('Nenhuma interação registrada')).toBeInTheDocument();
    expect(timelineDayMock).not.toHaveBeenCalled();
  });

  /* ── Bloco 3: propostas ─────────────────────────────────────────────── */

  it('abre o Modal da Proposta pelo cartão do orçamento', async () => {
    const user = userEvent.setup();
    renderPage();

    const section = within(await screen.findByLabelText('Orçamentos do contato'));
    await user.click(await section.findByRole('button', { name: /João Santos/ }));

    expect(useUIStore.getState().activeModal).toEqual({
      kind: 'proposal',
      id: '6d9a4c2b-71e5-4f18-8b0a-3c5d2e9f1a44',
    });
  });

  /* ── Bloco 4: LGPD ──────────────────────────────────────────────────── */

  it('esconde a seção LGPD de quem não é admin E não dispara requisição', async () => {
    signIn('manager');
    renderPage();

    await screen.findByRole('heading', { name: 'João Santos' });

    expect(screen.queryByText('Dados pessoais (LGPD)')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Exportar dados do contato' }),
    ).not.toBeInTheDocument();
    expect(exportMock).not.toHaveBeenCalled();
    expect(anonymizeMock).not.toHaveBeenCalled();
  });

  it('mostra a seção LGPD para admin', async () => {
    signIn('admin');
    renderPage();

    expect(await screen.findByText('Dados pessoais (LGPD)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exportar dados do contato' })).toBeInTheDocument();
  });

  it('exporta os dados do titular só quando o admin pede', async () => {
    const user = userEvent.setup();
    const createObjectURL = vi.fn(() => 'blob:mock');
    const revokeObjectURL = vi.fn();
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;

    signIn('admin');
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Exportar dados do contato' }));

    await waitFor(() => expect(exportMock).toHaveBeenCalledWith(PATIENT_ID));
    expect(createObjectURL).toHaveBeenCalled();
  });

  it('exige motivo E aceite explícito antes de anonimizar', async () => {
    const user = userEvent.setup();
    anonymizeMock.mockResolvedValue({
      patient: {
        ...exportResponse.patient,
        phone: 'anon-3f1c9b0e',
        name: null,
        email: null,
        birthDate: null,
        document: null,
        notes: null,
        tags: [],
        customFields: {},
        anonymizedAt: '2026-08-24T12:05:00.000Z',
      },
      conversationsAffected: 4,
    });

    signIn('admin');
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Anonimizar cadastro' }));

    const dialog = within(screen.getByRole('dialog'));
    const confirm = dialog.getByRole('button', { name: 'Confirmar anonimização' });

    // Sem motivo e sem aceite: o confirmar não existe como caminho.
    expect(confirm).toBeDisabled();

    await user.type(dialog.getByLabelText(/Motivo do pedido do titular/), 'Pedido por e-mail');
    expect(confirm).toBeDisabled(); // motivo sozinho não basta

    await user.click(dialog.getByRole('checkbox'));
    expect(confirm).toBeEnabled();

    await user.click(confirm);

    await waitFor(() =>
      expect(anonymizeMock).toHaveBeenCalledWith(PATIENT_ID, { reason: 'Pedido por e-mail' }),
    );
    expect(await screen.findByText(/4 conversa\(s\) atualizada\(s\)/)).toBeInTheDocument();
  });

  it('escreve na tela a consequência irreversível antes de confirmar', async () => {
    const user = userEvent.setup();
    signIn('admin');
    renderPage();

    expect(
      await screen.findByText(/Depois disso o cadastro não pode mais ser editado/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Anonimizar cadastro' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('irreversível')).toBeInTheDocument();
  });

  it('não dispara a anonimização se o admin cancelar', async () => {
    const user = userEvent.setup();
    signIn('admin');
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Anonimizar cadastro' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Cancelar' }));

    expect(anonymizeMock).not.toHaveBeenCalled();
  });

  /* ── Bloco 5: inativação (D-132, CRMLAB-11) ────────────────────────── */

  it('mostra a seção de status para QUALQUER papel — não é restrita a admin', async () => {
    signIn('attendant');
    renderPage();

    expect(await screen.findByText('Status do cadastro')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Inativar contato' })).toBeInTheDocument();
  });

  it('exige motivo antes de inativar', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Inativar contato' }));
    const dialog = within(screen.getByRole('dialog'));
    const confirm = dialog.getByRole('button', { name: 'Confirmar inativação' });

    expect(confirm).toBeDisabled();
    await user.type(dialog.getByLabelText('Motivo da inativação'), 'Mudou de laboratorio');
    expect(confirm).toBeEnabled();

    await user.click(confirm);

    await waitFor(() =>
      expect(inactivateMock).toHaveBeenCalledWith(PATIENT_ID, { reason: 'Mudou de laboratorio' }),
    );
  });

  it('paciente inativo mostra o motivo e o botão de reativar', async () => {
    const user = userEvent.setup();
    getMock.mockResolvedValue({
      ...patient,
      inactivatedAt: '2026-09-15T12:00:00.000Z',
      inactivationReason: 'Mudou de laboratorio',
    });

    renderPage();

    expect(await screen.findByText(/Contato inativo desde/)).toBeInTheDocument();
    expect(screen.getByText(/Mudou de laboratorio/)).toBeInTheDocument();
    expect(screen.getByText('Inativo')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reativar contato' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.type(dialog.getByLabelText('Justificativa da reativação'), 'Retornou ao laboratorio');
    await user.click(dialog.getByRole('button', { name: 'Confirmar reativação' }));

    await waitFor(() =>
      expect(reactivateMock).toHaveBeenCalledWith(PATIENT_ID, {
        reason: 'Retornou ao laboratorio',
      }),
    );
  });

  it('cancelar o modal de inativação não dispara a mutação', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Inativar contato' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Cancelar' }));

    expect(inactivateMock).not.toHaveBeenCalled();
  });
});
