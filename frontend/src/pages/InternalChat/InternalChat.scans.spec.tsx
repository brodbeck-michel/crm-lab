import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TENANT_USER_ROLES } from '@crm-lab/shared';
import type { Channel, Scan, TenantRole } from '@crm-lab/shared';
import type * as ApiModule from '@/api';

/**
 * Chat Interno — clipe "Digitalizações" (CRMLAB-216, D-346, PAGES.md §9): todo
 * papel do chat vê a opção; o mesmo `ScanPicker` do atendimento leva as fotos à
 * prévia e o envio manda `scanId` no canal/DM aberto.
 */

const channelsMock = vi.fn();
const messagesMock = vi.fn();
const directoryMock = vi.fn();
const sendAttachmentMock = vi.fn();

vi.mock('@/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>();
  return {
    ...actual,
    api: {
      ...actual.api,
      internalChat: {
        ...actual.api.internalChat,
        channels: channelsMock,
        messages: messagesMock,
        markRead: vi.fn().mockResolvedValue(undefined),
        directory: directoryMock,
        sendAttachment: sendAttachmentMock,
      },
    },
  };
});

const { ApiError } = await import('@/api');
const { ToastProvider } = await import('@/components/ui');
const { SCAN_GONE_MESSAGE } = await import('@/components/conversation');
const { useAuthStore } = await import('@/stores');
const { InternalChat } = await import('./index');

const AVISOS: Channel = {
  id: 'canal-avisos',
  key: 'avisos',
  name: 'Avisos gerais',
  kind: 'channel',
  unreadCount: 0,
  lastReadAt: null,
  lastMessageAt: null,
  otherUserId: null,
  otherUserName: null,
};
const DM: Channel = {
  ...AVISOS,
  id: 'dm-bia',
  key: 'dm:1:2',
  name: 'Bia',
  kind: 'dm',
  otherUserId: 'u-2',
  otherUserName: 'Bia',
};

const now = Date.now();
function scan(id: string, minutesAgo: number): Scan {
  return {
    id,
    deviceId: 'd-1',
    deviceName: 'Celular recepção',
    fileName: `digitalizacao-${id}.jpg`,
    mimeType: 'image/jpeg',
    byteSize: 1000,
    contentUrl: `/api/v1/scans/${id}/content`,
    createdAt: new Date(now - minutesAgo * 60_000).toISOString(),
    expiresAt: new Date(now + 86_400_000).toISOString(),
  };
}

function fakeResponse(body: unknown, blob = new Blob(), status = 200): Response {
  return {
    ok: status < 300,
    status,
    headers: new Headers(),
    text: () => Promise.resolve(JSON.stringify(body)),
    blob: () => Promise.resolve(blob),
  } as unknown as Response;
}

const fetchMock = vi.fn((input: string) => {
  if (String(input).endsWith('/content')) {
    return Promise.resolve(fakeResponse(null, new Blob(['jpg'], { type: 'image/jpeg' })));
  }
  if (/\/scans(\?|$)/.test(String(input))) {
    return Promise.resolve(
      fakeResponse({
        scans: [scan('s-1', 12), scan('s-2', 3)],
        pagination: { page: 1, limit: 50, total: 2, totalPages: 1 },
      }),
    );
  }
  // O resto da tela (presença, por exemplo) não importa aqui.
  return Promise.resolve(
    fakeResponse({ error: { code: 'NOT_FOUND', message: 'x', statusCode: 404 } }, undefined, 404),
  );
});

function login(role: TenantRole): void {
  useAuthStore.setState({
    user: { id: 'u-1', email: 'a@lab.com', name: 'Ana', role, discountLimit: 15 },
    tenant: null,
    theme: null,
    tokens: { accessToken: 'a', expiresAt: Date.now() + 60_000 },
  });
}

function renderScreen() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/internal-chat']}>
          <InternalChat />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  channelsMock.mockReset().mockResolvedValue({ channels: [AVISOS, DM] });
  directoryMock.mockReset().mockResolvedValue({ users: [] });
  messagesMock.mockReset().mockResolvedValue({
    messages: [],
    pagination: { page: 1, limit: 50, total: 0, totalPages: 1 },
  });
  sendAttachmentMock.mockReset().mockResolvedValue({});
  URL.createObjectURL = vi.fn(() => 'blob:img');
  URL.revokeObjectURL = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  login('attendant');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function openClip(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await screen.findByText('Nenhuma mensagem ainda');
  await user.click(screen.getByRole('button', { name: 'Anexar arquivo' }));
}

async function pickBoth(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await openClip(user);
  await user.click(screen.getByRole('menuitem', { name: 'Digitalizações' }));
  const picker = await screen.findByRole('dialog', { name: 'Digitalizações' });
  await user.click(await within(picker).findByRole('button', { name: /Selecionar foto de há 12 min/ }));
  await user.click(within(picker).getByRole('button', { name: /Selecionar foto de há 3 min/ }));
  await user.click(within(picker).getByRole('button', { name: 'Usar (2)' }));
  return screen.findByRole('dialog', { name: 'Prévia do anexo' });
}

describe('Chat Interno — clipe Digitalizações (CRMLAB-216)', () => {
  it.each(TENANT_USER_ROLES)('%s vê "Digitalizações" logo abaixo de "Documento"', async (role) => {
    login(role);
    const user = userEvent.setup();
    renderScreen();
    await openClip(user);
    const items = screen.getAllByRole('menuitem').map((item) => item.textContent);
    expect(items).toEqual(['Fotos e vídeos', 'Documento', 'Digitalizações']);
  });

  it('Usar → prévia com legenda → envia scanId na DM aberta', async () => {
    const user = userEvent.setup();
    renderScreen();
    await user.click(await screen.findByRole('button', { name: /Bia/ }));
    const preview = await pickBoth(user);
    expect(within(preview).getAllByTestId('attachment-thumb')).toHaveLength(2);
    expect(sendAttachmentMock).not.toHaveBeenCalled();

    await user.type(within(preview).getByLabelText('Adicionar legenda'), 'Pedido da sala 2{Enter}');

    await waitFor(() => expect(sendAttachmentMock).toHaveBeenCalledTimes(2));
    expect(sendAttachmentMock.mock.calls).toEqual([
      ['dm-bia', { scanId: 's-1', content: 'Pedido da sala 2' }],
      ['dm-bia', { scanId: 's-2' }],
    ]);
  });

  it('foto já usada ou vencida: toast próprio e a outra segue', async () => {
    sendAttachmentMock.mockRejectedValueOnce(
      new ApiError('NOT_FOUND', 'Não encontrado', 404, { reason: 'scan_not_found' }),
    );
    const user = userEvent.setup();
    renderScreen();
    const preview = await pickBoth(user);
    await user.click(within(preview).getByRole('button', { name: 'Enviar' }));

    await waitFor(() => expect(sendAttachmentMock).toHaveBeenCalledTimes(2));
    expect(sendAttachmentMock.mock.calls[1]).toEqual(['canal-avisos', { scanId: 's-2' }]);
    expect(await screen.findByText(SCAN_GONE_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByText(/Não foi possível enviar/)).not.toBeInTheDocument();
  });
});
