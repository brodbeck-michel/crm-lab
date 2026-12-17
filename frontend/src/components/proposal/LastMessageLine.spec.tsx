import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LastMessageLine } from './LastMessageLine';

// CRMLAB-217 (D-348) — PAGES.md §5 e §6.
describe('LastMessageLine', () => {
  it('mostra dia, hora de Brasília e quem enviou', () => {
    render(
      <LastMessageLine
        proposal={{
          conversationId: 'c-1',
          lastOutboundMessage: { sentAt: '2026-12-13T01:32:00.000Z', sentByName: 'Ana' },
        }}
      />,
    );
    // 01:32 UTC do dia 13 ainda é 22:32 do dia 12 em Brasília.
    expect(screen.getByText('Última msg: 12/12 22:32 · Ana')).toBeInTheDocument();
  });

  it('enviada pelo celular do laboratório aparece como "Celular"', () => {
    render(
      <LastMessageLine
        proposal={{
          conversationId: 'c-1',
          lastOutboundMessage: { sentAt: '2026-12-12T17:32:00.000Z', sentByName: null },
        }}
      />,
    );
    expect(screen.getByText('Última msg: 12/12 14:32 · Celular')).toBeInTheDocument();
  });

  it('com conversa e sem envio: "Nenhuma mensagem enviada"', () => {
    render(<LastMessageLine proposal={{ conversationId: 'c-1', lastOutboundMessage: null }} />);
    expect(screen.getByText('Nenhuma mensagem enviada')).toBeInTheDocument();
  });

  it('sem conversa vinculada não mostra nada', () => {
    const { container } = render(
      <LastMessageLine proposal={{ conversationId: null, lastOutboundMessage: null }} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
