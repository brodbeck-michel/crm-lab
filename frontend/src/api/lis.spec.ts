import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ListPendingLisBudgetsResponse, PendingLisBudget } from '@crm-lab/shared';
import { fetchAllPendingLisBudgets, LIS_BUDGETS_MAX_LIMIT, lisBudgetsApi } from './lis';

/**
 * CRMLAB-209: o PDF da Busca Ativa pedia `limit: 1000` numa chamada só e a API (teto 100,
 * API_CONTRACTS §10.2) recusava com VALIDATION_ERROR. A fila agora vem de 100 em 100.
 */

function page(total: number, pageNumber: number): ListPendingLisBudgetsResponse {
  const start = (pageNumber - 1) * LIS_BUDGETS_MAX_LIMIT;
  const count = Math.max(0, Math.min(LIS_BUDGETS_MAX_LIMIT, total - start));
  const budgets = Array.from(
    { length: count },
    (_, i) => ({ id: `b${start + i}`, number: `N${start + i}` }) as unknown as PendingLisBudget,
  );
  return {
    budgets,
    pagination: {
      page: pageNumber,
      limit: LIS_BUDGETS_MAX_LIMIT,
      total,
      totalPages: Math.ceil(total / LIS_BUDGETS_MAX_LIMIT),
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('fetchAllPendingLisBudgets (CRMLAB-209)', () => {
  it('fila de 250: busca 3 páginas de no máximo 100 e devolve as 250, com o mesmo filtro', async () => {
    const spy = vi
      .spyOn(lisBudgetsApi, 'pending')
      .mockImplementation((query = {}) => Promise.resolve(page(250, query.page ?? 1)));

    const budgets = await fetchAllPendingLisBudgets({ attendantId: 'a1', startDate: '2026-11-01' });

    expect(budgets).toHaveLength(250);
    expect(budgets[249]?.number).toBe('N249');
    expect(spy).toHaveBeenCalledTimes(3);
    for (const [query] of spy.mock.calls) {
      expect(query?.limit).toBeLessThanOrEqual(LIS_BUDGETS_MAX_LIMIT);
      expect(query).toMatchObject({ attendantId: 'a1', startDate: '2026-11-01' });
    }
    expect(spy.mock.calls.map(([q]) => q?.page)).toEqual([1, 2, 3]);
  });

  it('fila vazia: uma chamada só, lista vazia', async () => {
    const spy = vi.spyOn(lisBudgetsApi, 'pending').mockResolvedValue(page(0, 1));

    await expect(fetchAllPendingLisBudgets()).resolves.toEqual([]);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('erro da API propaga (a tela mostra o toast)', async () => {
    vi.spyOn(lisBudgetsApi, 'pending').mockRejectedValue(new Error('falhou'));

    await expect(fetchAllPendingLisBudgets()).rejects.toThrow('falhou');
  });
});
