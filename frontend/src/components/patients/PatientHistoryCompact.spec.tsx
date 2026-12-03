import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  GetPatientTimelineDayResponse,
  ListPatientTimelineDaysResponse,
  Message,
  PatientTimelineDay,
  PatientTimelineDayEntry,
} from '@crm-lab/shared';
import { patientsApi } from '@/api/patients';
import { PatientHistoryCompact, compactMessageText } from './PatientHistoryCompact';

/**
 * Histórico compacto da coluna 3 (CRMLAB-208, PAGES.md §2 "Coluna 3").
 * Protege: 10 dias fechados + "Ver mais dias"; só mensagens; lados do balão;
 * mídia como rótulo; sistema centralizado.
 */

vi.mock('@/api/patients', () => ({
  patientsApi: { timelineDays: vi.fn(), timelineDay: vi.fn() },
}));

const daysMock = vi.mocked(patientsApi.timelineDays);
const dayMock = vi.mocked(patientsApi.timelineDay);

function day(date: string, messageCount: number): PatientTimelineDay {
  return { day: date, messageCount, entryCount: messageCount };
}

function daysPage(
  days: PatientTimelineDay[],
  page: number,
  total: number,
): ListPatientTimelineDaysResponse {
  return {
    days,
    timezone: 'America/Sao_Paulo',
    pagination: { page, limit: 10, total, totalPages: Math.ceil(total / 10) },
  };
}

function message(overrides: Partial<Message> = {}): Message {
  return {
    id: 'm-1',
    conversationId: 'c-1',
    senderType: 'patient',
    senderId: null,
    senderName: 'Marina Alves',
    content: 'Bom dia',
    messageType: 'text',
    attachmentUrl: null,
    status: 'read',
    readAt: null,
    createdAt: '2026-12-02T12:05:00Z',
    ...overrides,
  };
}

function messageEntry(msg: Message): PatientTimelineDayEntry {
  return { kind: 'message', id: `message:${msg.id}`, at: msg.createdAt, message: msg };
}

function renderIt() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PatientHistoryCompact patientId="p-1" />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  daysMock.mockReset();
  dayMock.mockReset();
});

describe('PatientHistoryCompact', () => {
  it('lista 10 dias fechados, só mensagens, e "Ver mais dias" traz a próxima página', async () => {
    const first = Array.from({ length: 10 }, (_, i) =>
      day(`2026-11-${String(30 - i).padStart(2, '0')}`, i + 1),
    );
    daysMock
      .mockResolvedValueOnce(daysPage(first, 1, 12))
      .mockResolvedValueOnce(daysPage([day('2026-11-20', 1), day('2026-11-19', 2)], 2, 12));
    renderIt();

    expect(await screen.findAllByTestId('context-history-day')).toHaveLength(10);
    expect(daysMock).toHaveBeenCalledWith('p-1', {
      kind: 'message',
      order: 'desc',
      limit: 10,
      page: 1,
    });
    // Todos fechados: nenhum dia buscado ainda.
    for (const button of screen.getAllByRole('button', { expanded: false })) {
      expect(button).toHaveAttribute('aria-expanded', 'false');
    }
    expect(dayMock).not.toHaveBeenCalled();
    expect(screen.getByText('Seg, 30/11/2026')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Ver mais dias' }));
    await waitFor(() => expect(screen.getAllByTestId('context-history-day')).toHaveLength(12));
    expect(daysMock).toHaveBeenLastCalledWith('p-1', {
      kind: 'message',
      order: 'desc',
      limit: 10,
      page: 2,
    });
    expect(screen.queryByRole('button', { name: 'Ver mais dias' })).not.toBeInTheDocument();
  });

  it('abrir o dia mostra balões: paciente à esquerda, atendente à direita, sistema centralizado, mídia como rótulo', async () => {
    daysMock.mockResolvedValue(daysPage([day('2026-12-02', 4)], 1, 1));
    const response: GetPatientTimelineDayResponse = {
      day: '2026-12-02',
      truncated: false,
      entries: [
        {
          kind: 'conversation_started',
          id: 'e-cs',
          at: '2026-12-02T12:00:00Z',
          conversationId: 'c-1',
          channel: 'whatsapp',
        },
        messageEntry(message({ id: 'm-1', content: 'Quanto fica o hemograma?' })),
        messageEntry(
          message({ id: 'm-2', senderType: 'agent', senderName: 'Ana', content: 'Fica R$ 25,00' }),
        ),
        messageEntry(
          message({
            id: 'm-3',
            messageType: 'image',
            content: 'pedido.jpg',
            attachmentUrl: '/files/pedido.jpg',
            media: {
              fileName: 'pedido.jpg',
              fileSize: 1,
              mimeType: 'image/jpeg',
              durationSec: null,
              pageCount: null,
              thumbnail: null,
            },
          }),
        ),
        messageEntry(
          message({
            id: 'm-4',
            senderType: 'system',
            senderName: null,
            content: 'Conversa transferida',
          }),
        ),
      ],
    };
    dayMock.mockResolvedValue(response);
    renderIt();

    await userEvent.click(await screen.findByRole('button', { name: /Qua, 02\/12\/2026/ }));
    expect(dayMock).toHaveBeenCalledWith('p-1', '2026-12-02', { kind: 'message', order: 'asc' });

    const bubbles = await screen.findAllByTestId('compact-bubble');
    expect(bubbles.map((b) => b.getAttribute('data-side'))).toEqual([
      'patient',
      'agent',
      'patient',
      'system',
    ]);
    expect(bubbles[0]).toHaveTextContent('Quanto fica o hemograma?');
    expect(within(bubbles[1]!).getByText(/Ana ·/)).toBeInTheDocument();
    // Foto sem legenda: o nome do arquivo não é legenda.
    expect(bubbles[2]).toHaveTextContent('📷 Foto');
    expect(bubbles[2]).not.toHaveTextContent('pedido.jpg');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(bubbles[3]).toHaveTextContent('Conversa transferida');
    // Só mensagens: o evento de abertura não aparece.
    expect(screen.queryByText(/Conversa iniciada/)).not.toBeInTheDocument();
  });

  it('sem dias mostra o vazio; erro oferece tentar de novo', async () => {
    daysMock.mockResolvedValueOnce(daysPage([], 1, 0));
    const { unmount } = renderIt();
    expect(await screen.findByText('Nenhuma mensagem registrada.')).toBeInTheDocument();
    unmount();

    daysMock.mockRejectedValueOnce(new Error('rede'));
    renderIt();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar o histórico.',
    );
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();
  });
});

describe('compactMessageText', () => {
  it('rótulo + legenda, apagada e texto puro', () => {
    expect(compactMessageText(message({ content: 'Oi' }))).toBe('Oi');
    expect(
      compactMessageText(
        message({
          messageType: 'pdf',
          content: 'Segue o pedido',
          attachmentUrl: '/f.pdf',
          media: {
            fileName: 'f.pdf',
            fileSize: 1,
            mimeType: 'application/pdf',
            durationSec: null,
            pageCount: 1,
            thumbnail: null,
          },
        }),
      ),
    ).toBe('📄 PDF · Segue o pedido');
    expect(compactMessageText(message({ messageType: 'audio', content: '' }))).toBe('🎤 Áudio');
    expect(compactMessageText(message({ messageType: 'video', content: '' }))).toBe('🎬 Vídeo');
    expect(compactMessageText(message({ messageType: 'sticker', content: '[figurinha]' }))).toBe(
      'Figurinha',
    );
    expect(compactMessageText(message({ deletedAt: '2026-12-02T12:00:00Z', content: '' }))).toBe(
      '🚫 Mensagem apagada',
    );
  });
});
