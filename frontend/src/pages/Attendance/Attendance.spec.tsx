import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Conversation,
  ListPatientsResponse,
  PatientListItem,
  GetConversationResponse,
  ListConversationsResponse,
  ListProposalsResponse,
  Message,
} from '@crm-lab/shared';
import type * as ApiModule from '@/api';
import type * as PatientsApiModule from '@/api/patients';

const listMock = vi.fn();
const getMock = vi.fn();
const sendMessageMock = vi.fn();
const sendAttachmentMock = vi.fn();
const listProposalsMock = vi.fn();
const listPatientsMock = vi.fn();
const timelineDaysMock = vi.fn();
const timelineDayMock = vi.fn();

// CRMLAB-208: o histórico compacto da coluna 3 usa `patientsApi` direto.
vi.mock('@/api/patients', async (importOriginal) => {
  const actual = await importOriginal<typeof PatientsApiModule>();
  return {
    ...actual,
    patientsApi: {
      ...actual.patientsApi,
      timelineDays: timelineDaysMock,
      timelineDay: timelineDayMock,
    },
  };
});

vi.mock('@/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>();
  return {
    ...actual,
    api: {
      ...actual.api,
      conversations: {
        ...actual.api.conversations,
        list: listMock,
        get: getMock,
        sendMessage: sendMessageMock,
        sendAttachment: sendAttachmentMock,
      },
      proposals: { ...actual.api.proposals, list: listProposalsMock },
      patients: { ...actual.api.patients, list: listPatientsMock },
    },
  };
});

const { ToastProvider } = await import('@/components/ui');
const { useAuthStore, useUIStore } = await import('@/stores');
const { Attendance } = await import('./index');

/**
 * Atendimento — PAGES.md §2.
 * O que este teste protege: as contagens dos chips vêm do SERVIDOR, abrir a
 * conversa marca como lida, e nenhum dos três estados (carregando, vazio,
 * erro) deixa área em branco.
 */

function conversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: 'c-1',
    patientId: 'p-1',
    patientName: 'Marina Alves',
    patientPhone: '(11) 98765-4321',
    assignedTo: 'u-1',
    assignedToName: 'Marina',
    channel: 'whatsapp',
    status: 'active',
    unreadCount: 3,
    lastMessagePreview: 'Quanto fica hemograma?',
    lastMessageAt: '2026-08-23T09:12:00Z',
    pinned: false,
    tags: ['Orçamento'],
    createdAt: '2026-08-20T10:00:00Z',
    ...overrides,
  };
}

function listResponse(
  conversations: Conversation[],
  counts = { mine: 7, unassigned: 2 },
): ListConversationsResponse {
  return {
    conversations,
    counts,
    pagination: { page: 1, limit: 20, total: conversations.length, totalPages: 1 },
  };
}

function message(overrides: Partial<Message> = {}): Message {
  return {
    id: 'm-1',
    conversationId: 'c-1',
    senderType: 'patient',
    senderId: null,
    senderName: 'Marina Alves',
    content: 'Quanto fica hemograma?',
    messageType: 'text',
    attachmentUrl: null,
    status: 'read',
    readAt: null,
    createdAt: '2026-08-23T09:12:00Z',
    ...overrides,
  };
}

function detailResponse(messages: Message[] = [message()]): GetConversationResponse {
  return {
    conversation: {
      ...conversation({ unreadCount: 0 }),
      patientEmail: 'marina@email.com',
      customFields: { documento: '123.456.789-00' },
    },
    messages,
    pagination: { page: 1, limit: 50, total: messages.length, totalPages: 1 },

    cursors: { before: null, after: null },
  };
}

const NO_PROPOSALS: ListProposalsResponse = {
  proposals: [],
  pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
};

function patient(overrides: Partial<PatientListItem> = {}): PatientListItem {
  return {
    id: 'p-1',
    phone: '(11) 98765-4321',
    name: 'Marina Alves',
    email: null,
    birthDate: null,
    document: null,
    notes: null,
    tags: [],
    customFields: {},
    anonymizedAt: null,
    inactivatedAt: null,
    inactivationReason: null,
    lastInteractionAt: '2026-08-23T09:12:00Z',
    createdAt: '2026-08-01T09:12:00Z',
    updatedAt: '2026-08-01T09:12:00Z',
    ...overrides,
  };
}

function patientsResponse(patients: PatientListItem[]): ListPatientsResponse {
  return {
    patients,
    pagination: { page: 1, limit: 5, total: patients.length, totalPages: 1 },
  };
}

const NO_PATIENTS: ListPatientsResponse = patientsResponse([]);

/** `MediaRecorder`/`getUserMedia` falsos para o recado de voz (CRMLAB-24). */
function installVoiceFakes(): { stop: ReturnType<typeof vi.fn> } {
  const track = { stop: vi.fn() };
  const stream = { getTracks: () => [track] };
  class FakeRecorder {
    static isTypeSupported = (type: string) => type === 'audio/webm;codecs=opus';
    state = 'inactive';
    mimeType = 'audio/webm;codecs=opus';
    ondataavailable: ((event: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    start() {
      this.state = 'recording';
    }
    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob(['voz'], { type: this.mimeType }) });
      this.onstop?.();
    }
  }
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    configurable: true,
  });
  URL.createObjectURL = vi.fn(() => 'blob:voz');
  URL.revokeObjectURL = vi.fn();
  return track;
}

function renderScreen() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/attendance']}>
          <Attendance />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  listMock.mockReset();
  getMock.mockReset();
  sendMessageMock.mockReset();
  listProposalsMock.mockReset();
  listProposalsMock.mockResolvedValue(NO_PROPOSALS);
  listPatientsMock.mockReset();
  listPatientsMock.mockResolvedValue(NO_PATIENTS);
  timelineDaysMock.mockReset();
  timelineDaysMock.mockResolvedValue({
    days: [],
    timezone: 'America/Sao_Paulo',
    pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
  });
  timelineDayMock.mockReset();
  localStorage.clear();
  useUIStore.setState({ sidebarCollapsed: true, contextPanelOpen: true, activeModal: null });
  useAuthStore.setState({
    user: {
      id: 'u-1',
      email: 'a@lab.com',
      name: 'Marina Alves',
      role: 'attendant',
      discountLimit: 15,
    },
    tenant: null,
    theme: null,
    tokens: { accessToken: 'a', expiresAt: Date.now() + 60_000 },
  });
});

describe('Atendimento — lista de conversas', () => {
  it('mostra estado de carregando', () => {
    listMock.mockReturnValue(new Promise(() => undefined));
    renderScreen();

    expect(screen.getByText('Carregando conversas…')).toBeInTheDocument();
  });

  it('as contagens dos chips vêm do servidor, não da lista carregada', async () => {
    listMock.mockResolvedValue(listResponse([conversation()], { mine: 7, unassigned: 2 }));
    renderScreen();

    expect(await screen.findByRole('button', { name: 'Minhas 7' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Não atribuídas 2' })).toBeInTheDocument();
    // uma conversa carregada, sete no contador: a conta é do servidor.
    expect(screen.getAllByTestId('conversation-item')).toHaveLength(1);
  });

  it('D-174: chip Encerradas lista status closed e os chips da fila mantêm os números das ativas', async () => {
    listMock.mockImplementation((filters: { status?: string }) =>
      Promise.resolve(
        filters.status === 'closed'
          ? listResponse([conversation({ id: 'c-9', status: 'closed' })], {
              mine: 0,
              unassigned: 0,
            })
          : listResponse([conversation()], { mine: 7, unassigned: 2 }),
      ),
    );
    renderScreen();

    await screen.findByTestId('conversation-item');
    await userEvent.click(screen.getByRole('button', { name: 'Encerradas' }));

    await waitFor(() => {
      expect(listMock).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'closed' }),
        expect.anything(),
      );
    });
    expect(await screen.findByText('Encerrada')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Minhas 7' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Não atribuídas 2' })).toBeInTheDocument();
  });

  it('D-273: encerrada de outra pessoa abre pela aba Encerradas, avisa e deixa enviar', async () => {
    const encerrada = conversation({
      id: 'c-9',
      status: 'closed',
      assignedTo: 'u-outra',
      assignedToName: 'Bia',
      unreadCount: 0,
    });
    listMock.mockImplementation((filters: { status?: string }) =>
      Promise.resolve(
        filters.status === 'closed'
          ? listResponse([encerrada])
          : listResponse([], { mine: 0, unassigned: 0 }),
      ),
    );
    const detail = detailResponse([message({ conversationId: 'c-9' })]);
    getMock.mockResolvedValue({
      ...detail,
      conversation: { ...detail.conversation, ...encerrada },
    });
    sendMessageMock.mockResolvedValue(
      message({ id: 'm-2', conversationId: 'c-9', senderType: 'agent' }),
    );
    renderScreen();

    await userEvent.click(await screen.findByRole('button', { name: 'Encerradas' }));
    await userEvent.click(await screen.findByTestId('conversation-item'));
    const composer = await screen.findByTestId('composer');
    expect(within(composer).getByTestId('composer-notice')).toHaveTextContent(
      'Ao enviar, a conversa será reaberta e passará para você.',
    );
    const field = within(composer).getByLabelText('Mensagem');
    expect(field).toBeEnabled();
    await userEvent.type(field, 'Voltei!');
    const callsBefore = listMock.mock.calls.length;
    await userEvent.click(within(composer).getByRole('button', { name: 'Enviar' }));

    await waitFor(() => {
      expect(sendMessageMock).toHaveBeenCalledWith('c-9', {
        content: 'Voltei!',
        messageType: 'text',
      });
    });
    // As listas são refeitas: a conversa sai de Encerradas e entra nas dela.
    await waitFor(() => {
      expect(listMock.mock.calls.length).toBeGreaterThan(callsBefore);
    });
  });

  it('chip filtra pelo scope e o filtro desligado volta a mostrar tudo', async () => {
    listMock.mockResolvedValue(listResponse([conversation()]));
    renderScreen();

    await screen.findByTestId('conversation-item');
    expect(listMock).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'mine' }),
      expect.anything(),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Não atribuídas 2' }));
    await waitFor(() => {
      expect(listMock).toHaveBeenCalledWith(
        expect.objectContaining({ scope: 'unassigned' }),
        expect.anything(),
      );
    });

    await userEvent.click(screen.getByRole('button', { name: 'Não atribuídas 2' }));
    await waitFor(() => {
      expect(listMock).toHaveBeenCalledWith(
        expect.objectContaining({ scope: 'all' }),
        expect.anything(),
      );
    });
  });

  it('lista vazia não deixa área em branco', async () => {
    listMock.mockResolvedValue(listResponse([], { mine: 0, unassigned: 0 }));
    renderScreen();

    expect(await screen.findByText('Nenhuma conversa por aqui')).toBeInTheDocument();
  });

  it('falha de rede mostra erro com ação de tentar de novo', async () => {
    listMock.mockRejectedValue(new Error('rede caiu'));
    renderScreen();

    expect(await screen.findByText('Não foi possível carregar as conversas')).toBeInTheDocument();

    listMock.mockResolvedValue(listResponse([conversation()]));
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await screen.findByTestId('conversation-item')).toBeInTheDocument();
  });
});

describe('Atendimento — abrir conversa', () => {
  it('abrir a conversa dispara markAsRead e refaz a listagem', async () => {
    listMock.mockResolvedValue(listResponse([conversation()]));
    getMock.mockResolvedValue(detailResponse());
    renderScreen();

    await userEvent.click(await screen.findByTestId('conversation-item'));

    await waitFor(() => {
      expect(getMock).toHaveBeenCalledWith('c-1', { messageLimit: 50 });
    });
    // markAsRead invalida a listagem para o badge e as contagens caírem.
    await waitFor(() => {
      expect(listMock.mock.calls.length).toBeGreaterThan(1);
    });
  });

  it('faixa de não lidas usa o unreadCount da LISTA no clique, não o do detalhe (D-239)', async () => {
    // Lista diz 2 não lidas; o detalhe já volta zerado (o GET marca como lida).
    listMock.mockResolvedValue(listResponse([conversation({ unreadCount: 2 })]));
    getMock.mockResolvedValue(
      detailResponse([
        message({ id: 'm-1', content: 'lida' }),
        message({ id: 'm-2', content: 'primeira não lida' }),
        message({ id: 'm-3', content: 'segunda não lida' }),
      ]),
    );
    renderScreen();

    await userEvent.click(await screen.findByTestId('conversation-item'));

    const divider = await screen.findByTestId('unread-divider');
    expect(divider).toHaveTextContent('2 mensagens não lidas');
    expect(divider.nextElementSibling).toHaveAttribute('data-anchor-id', 'm-2');
  });

  it('histórico por cursor: topo pede `before`; no começo da conversa, nenhum pedido a mais (D-237/D-238)', async () => {
    const recent = detailResponse([message({ id: 'm-2', content: 'recente' })]);
    const older = detailResponse([message({ id: 'm-1', content: 'antiga' })]);
    getMock.mockImplementation((_id: string, query: { before?: string }) =>
      Promise.resolve(
        query.before === 'm-2' ? older : { ...recent, cursors: { before: 'm-2', after: null } },
      ),
    );
    listMock.mockResolvedValue(listResponse([conversation({ unreadCount: 0 })]));
    renderScreen();

    await userEvent.click(await screen.findByTestId('conversation-item'));
    await screen.findByText('recente');
    const initialCalls = getMock.mock.calls.length;

    const scroller = screen.getByTestId('message-scroll');
    scroller.scrollTop = 0;
    fireEvent.scroll(scroller);

    expect(await screen.findByText('antiga')).toBeInTheDocument();
    expect(getMock).toHaveBeenCalledWith('c-1', { messageLimit: 50, before: 'm-2' });
    expect(getMock.mock.calls.length).toBe(initialCalls + 1);

    // `cursors.before: null` — começo da conversa: rolar de novo não pede nada.
    fireEvent.scroll(scroller);
    fireEvent.scroll(scroller);
    expect(getMock.mock.calls.length).toBe(initialCalls + 1);
  });

  it('renderiza a conversa aberta com header, bolhas e composer', async () => {
    listMock.mockResolvedValue(listResponse([conversation()]));
    getMock.mockResolvedValue(detailResponse());
    renderScreen();

    await userEvent.click(await screen.findByTestId('conversation-item'));

    expect(await screen.findByRole('button', { name: 'Novo Orçamento' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Encerrar' })).toBeInTheDocument();
    expect(screen.getByTestId('message-bubble')).toHaveAttribute('data-type', 'received');
    expect(screen.getByTestId('composer')).toBeInTheDocument();
  });

  it('conversa sem mensagem tem estado vazio próprio', async () => {
    listMock.mockResolvedValue(listResponse([conversation()]));
    getMock.mockResolvedValue(detailResponse([]));
    renderScreen();

    await userEvent.click(await screen.findByTestId('conversation-item'));

    expect(await screen.findByText('Nenhuma mensagem ainda')).toBeInTheDocument();
  });

  it('envia mensagem pelo composer', async () => {
    listMock.mockResolvedValue(listResponse([conversation()]));
    getMock.mockResolvedValue(detailResponse());
    sendMessageMock.mockResolvedValue(message({ id: 'm-2', senderType: 'agent' }));
    renderScreen();

    await userEvent.click(await screen.findByTestId('conversation-item'));
    const composer = await screen.findByTestId('composer');
    await userEvent.type(within(composer).getByLabelText('Mensagem'), 'Bom dia!');
    await userEvent.click(within(composer).getByRole('button', { name: 'Enviar' }));

    await waitFor(() => {
      expect(sendMessageMock).toHaveBeenCalledWith('c-1', {
        content: 'Bom dia!',
        messageType: 'text',
      });
    });
  });

  it('CRMLAB-75: outra pessoa assumiu no mesmo instante — avisa de quem é e o texto volta ao campo', async () => {
    const { ApiError } = await import('@/api');
    listMock.mockResolvedValue(
      listResponse([conversation({ assignedTo: null, assignedToName: null })]),
    );
    getMock.mockResolvedValue(detailResponse());
    sendMessageMock.mockRejectedValue(
      new ApiError(
        'CONVERSATION_ALREADY_ASSIGNED',
        'Conversa ja atribuida a outro atendente',
        409,
        {
          assignedTo: 'u-2',
          assignedToName: 'Bia',
        },
      ),
    );
    renderScreen();

    await userEvent.click(await screen.findByTestId('conversation-item'));
    const composer = await screen.findByTestId('composer');
    const field = within(composer).getByLabelText('Mensagem');
    await userEvent.type(field, 'Bom dia!');
    await userEvent.click(within(composer).getByRole('button', { name: 'Enviar' }));

    expect(await screen.findByText('Conversa já assumida por Bia.')).toBeInTheDocument();
    await waitFor(() => expect(field).toHaveValue('Bom dia!'));
  });

  it('falha no canal (MESSAGE_SEND_FAILED): a mensagem já foi gravada, o texto NÃO volta ao campo (CRMLAB-63)', async () => {
    const { ApiError } = await import('@/api');
    listMock.mockResolvedValue(listResponse([conversation()]));
    getMock.mockResolvedValue(detailResponse());
    sendMessageMock.mockRejectedValue(
      new ApiError('MESSAGE_SEND_FAILED', 'Falha ao enviar a mensagem pelo canal', 502, {
        messageId: 'm-2',
      }),
    );
    renderScreen();

    await userEvent.click(await screen.findByTestId('conversation-item'));
    const field = within(await screen.findByTestId('composer')).getByLabelText('Mensagem');
    await userEvent.type(field, 'Bom dia!{Enter}');

    await waitFor(() => expect(sendMessageMock).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(field).toHaveValue('');
    expect(field).toHaveFocus();
  });

  it('erro sem mensagem gravada (ex. 500): o texto volta ao campo (CRMLAB-63)', async () => {
    const { ApiError } = await import('@/api');
    listMock.mockResolvedValue(listResponse([conversation()]));
    getMock.mockResolvedValue(detailResponse());
    sendMessageMock.mockRejectedValue(
      new ApiError('INTERNAL_ERROR', 'Erro inesperado no servidor', 500),
    );
    renderScreen();

    await userEvent.click(await screen.findByTestId('conversation-item'));
    const field = within(await screen.findByTestId('composer')).getByLabelText('Mensagem');
    await userEvent.type(field, 'Bom dia!{Enter}');

    await waitFor(() => expect(field).toHaveValue('Bom dia!'));
    expect(field).toHaveFocus();
  });

  it('recado de voz gravado sai pelo MESMO POST /attachments do clipe (CRMLAB-24)', async () => {
    listMock.mockResolvedValue(listResponse([conversation()]));
    getMock.mockResolvedValue(detailResponse());
    sendAttachmentMock.mockResolvedValue(
      message({ id: 'm-3', senderType: 'agent', messageType: 'audio' }),
    );
    const track = installVoiceFakes();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-25T12:00:00Z'));
    try {
      renderScreen();
      await userEvent.click(await screen.findByTestId('conversation-item'));
      const composer = await screen.findByTestId('composer');
      await userEvent.click(within(composer).getByRole('button', { name: 'Gravar áudio' }));
      await within(composer).findByText('Gravando');
      vi.setSystemTime(new Date('2026-09-25T12:00:30Z'));
      await userEvent.click(within(composer).getByRole('button', { name: 'Parar' }));
      await userEvent.click(within(composer).getByRole('button', { name: 'Enviar' }));

      await waitFor(() => {
        expect(sendAttachmentMock).toHaveBeenCalledWith('c-1', {
          fileName: 'recado-de-voz.webm',
          mimeType: 'audio/webm;codecs=opus',
          contentBase64: btoa('voz'),
        });
      });
      await waitFor(() =>
        expect(within(composer).queryByTestId('voice-recorder')).not.toBeInTheDocument(),
      );
      expect(track.stop).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('recado de voz vai para a conversa em que foi gravado, mesmo trocando de conversa no envio', async () => {
    listMock.mockResolvedValue(
      listResponse([
        conversation(),
        conversation({ id: 'c-2', patientName: 'Bruno Lima', patientId: 'p-2' }),
      ]),
    );
    getMock.mockResolvedValue(detailResponse());
    sendAttachmentMock.mockReset();
    sendAttachmentMock.mockResolvedValue(message({ id: 'm-4', senderType: 'agent' }));
    installVoiceFakes();
    // FileReader que só termina quando o teste manda: abre a janela entre
    // "clicou Enviar" e "o POST sai", que é onde a troca de conversa acontece.
    let finishRead: () => void = () => undefined;
    class SlowReader {
      result: string | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      error: unknown = null;
      readAsDataURL(): void {
        finishRead = () => {
          this.result = 'data:audio/webm;base64,dm96';
          this.onload?.();
        };
      }
    }
    vi.stubGlobal('FileReader', SlowReader);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-25T12:00:00Z'));
    try {
      renderScreen();
      const [first, second] = await screen.findAllByTestId('conversation-item');
      await userEvent.click(first as HTMLElement);
      const composer = await screen.findByTestId('composer');
      await userEvent.click(within(composer).getByRole('button', { name: 'Gravar áudio' }));
      await within(composer).findByText('Gravando');
      vi.setSystemTime(new Date('2026-09-25T12:00:10Z'));
      await userEvent.click(within(composer).getByRole('button', { name: 'Parar' }));
      await userEvent.click(within(composer).getByRole('button', { name: 'Enviar' }));

      await userEvent.click(second as HTMLElement);
      finishRead();

      await waitFor(() => expect(sendAttachmentMock).toHaveBeenCalledTimes(1));
      expect(sendAttachmentMock.mock.calls[0]?.[0]).toBe('c-1');
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('sem conversa selecionada, a coluna do meio orienta em vez de ficar em branco', async () => {
    listMock.mockResolvedValue(listResponse([conversation()]));
    renderScreen();

    expect(await screen.findByText('Selecione uma conversa')).toBeInTheDocument();
  });

  it('falha ao carregar a conversa mostra erro na coluna do meio', async () => {
    listMock.mockResolvedValue(listResponse([conversation()]));
    getMock.mockRejectedValue(new Error('rede caiu'));
    renderScreen();

    await userEvent.click(await screen.findByTestId('conversation-item'));

    expect(await screen.findByText('Não foi possível carregar a conversa')).toBeInTheDocument();
  });
});

/**
 * A porta de entrada da Ficha do Paciente (D-079).
 *
 * O defeito que estes testes fecham: a rota `/patients/:id` existia, tinha
 * permissão registrada e nenhum link no produto inteiro — só se chegava lá
 * digitando a URL. Por isso as asserções são sobre NAVEGAÇÃO REAL (o `<a>` e o
 * destino renderizado), não sobre o dado ter chegado na tela.
 */

/** Marcador da rota de destino: prova que o clique chegou à ficha certa. */
function PatientProfileStub() {
  const { id } = useParams<{ id: string }>();
  return <p data-testid="ficha-do-paciente">{`ficha:${id ?? ''}`}</p>;
}

function renderWithPatientRoute() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/attendance']}>
          <Routes>
            <Route path="/attendance" element={<Attendance />} />
            <Route path="/contacts/:id" element={<PatientProfileStub />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('Atendimento — porta de entrada da Ficha do Paciente (D-079)', () => {
  it('coluna 3: com patientId o link existe e leva à ficha DAQUELE paciente', async () => {
    listMock.mockResolvedValue(listResponse([conversation()]));
    getMock.mockResolvedValue(detailResponse());
    renderWithPatientRoute();

    await userEvent.click(await screen.findByTestId('conversation-item'));

    const link = await screen.findByTestId('patient-profile-link');
    expect(link).toHaveAttribute('href', '/contacts/p-1');

    await userEvent.click(link);
    expect(await screen.findByTestId('ficha-do-paciente')).toHaveTextContent('ficha:p-1');
  });

  it('coluna 3: conversa anterior ao backfill (patientId null) NÃO mostra o link', async () => {
    listMock.mockResolvedValue(listResponse([conversation({ patientId: null })]));
    getMock.mockResolvedValue({
      ...detailResponse(),
      conversation: {
        ...detailResponse().conversation,
        patientId: null,
      },
    });
    renderWithPatientRoute();

    await userEvent.click(await screen.findByTestId('conversation-item'));

    // A coluna 3 carregou (o cadastro está lá) — o que falta é só o link.
    expect(await screen.findByText('Cadastro')).toBeInTheDocument();
    expect(screen.queryByTestId('patient-profile-link')).not.toBeInTheDocument();
  });

  it('coluna 3 (CRMLAB-208): com patientId mostra o Histórico por dia, só mensagens', async () => {
    listMock.mockResolvedValue(listResponse([conversation()]));
    getMock.mockResolvedValue(detailResponse());
    timelineDaysMock.mockResolvedValue({
      days: [{ day: '2026-12-02', messageCount: 2, entryCount: 2 }],
      timezone: 'America/Sao_Paulo',
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
    });
    timelineDayMock.mockResolvedValue({
      day: '2026-12-02',
      truncated: false,
      entries: [
        { kind: 'message', id: 'message:m-1', at: '2026-12-02T12:00:00Z', message: message() },
        {
          kind: 'message',
          id: 'message:m-2',
          at: '2026-12-02T12:01:00Z',
          message: message({
            id: 'm-2',
            senderType: 'agent',
            senderName: 'Marina',
            content: 'Fica R$ 25,00',
          }),
        },
      ],
    });
    renderWithPatientRoute();

    await userEvent.click(await screen.findByTestId('conversation-item'));

    expect(await screen.findByRole('heading', { name: 'Histórico' })).toBeInTheDocument();
    expect(timelineDaysMock).toHaveBeenCalledWith('p-1', {
      kind: 'message',
      order: 'desc',
      limit: 10,
      page: 1,
    });
    // O dia vem fechado: só busca o conteúdo ao clicar.
    expect(timelineDayMock).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: /Qua, 02\/12\/2026/ }));
    const bubbles = await screen.findAllByTestId('compact-bubble');
    expect(bubbles.map((b) => b.getAttribute('data-side'))).toEqual(['patient', 'agent']);
  });

  it('coluna 3 (CRMLAB-208): patientId null NÃO mostra o Histórico', async () => {
    listMock.mockResolvedValue(listResponse([conversation({ patientId: null })]));
    getMock.mockResolvedValue({
      ...detailResponse(),
      conversation: { ...detailResponse().conversation, patientId: null },
    });
    renderWithPatientRoute();

    await userEvent.click(await screen.findByTestId('conversation-item'));

    expect(await screen.findByText('Cadastro')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Histórico' })).not.toBeInTheDocument();
    expect(timelineDaysMock).not.toHaveBeenCalled();
  });

  it('a busca do inbox consulta GET /patients e cada resultado abre a ficha', async () => {
    listMock.mockResolvedValue(listResponse([conversation()]));
    listPatientsMock.mockResolvedValue(
      patientsResponse([patient({ id: 'p-9', name: 'Carla Dias' })]),
    );
    renderWithPatientRoute();

    await screen.findByTestId('conversation-item');
    await userEvent.type(
      screen.getByLabelText('Buscar contato, telefone ou exame'),
      'Carla{Enter}',
    );

    await waitFor(() => {
      expect(listPatientsMock).toHaveBeenCalledWith(
        expect.objectContaining({ search: 'Carla', limit: 5 }),
        expect.anything(),
      );
    });

    const result = await screen.findByTestId('patient-result');
    expect(result).toHaveAttribute('href', '/contacts/p-9');

    await userEvent.click(result);
    expect(await screen.findByTestId('ficha-do-paciente')).toHaveTextContent('ficha:p-9');
  });

  it('sem termo de busca a coluna 1 não pede pacientes nem mostra o bloco', async () => {
    listMock.mockResolvedValue(listResponse([conversation()]));
    renderWithPatientRoute();

    await screen.findByTestId('conversation-item');

    expect(listPatientsMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Pacientes encontrados' })).not.toBeInTheDocument();
  });
});
