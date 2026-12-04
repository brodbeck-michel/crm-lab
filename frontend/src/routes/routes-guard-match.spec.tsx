import { isValidElement } from 'react';
import type { RouteObject } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { UserRole } from '@crm-lab/shared';
import { RequireRoles } from './guards';
import { appRoutes } from './index';
import { APP_ROUTES } from './route-config';

/**
 * CRMLAB-210: o menu (`route-config.ts`) e o guard da árvore de rotas
 * (`index.tsx`) declaram os papéis em dois lugares. No CRMLAB-207 o menu da
 * Busca Ativa passou a incluir a atendente e a rota continuou presa no bloco
 * `RequireRoles(MANAGER_PLUS)`: o item aparecia e a página não abria.
 *
 * Este teste percorre a árvore real e exige que cada rota de `APP_ROUTES`
 * esteja sob um `RequireRoles` com exatamente os mesmos papéis do menu.
 */

/** Caminho absoluto → papéis do `RequireRoles` mais próximo acima dele. */
function guardedPaths(
  routes: RouteObject[],
  parentPath = '',
  roles: readonly UserRole[] | null = null,
  out = new Map<string, readonly UserRole[] | null>(),
): Map<string, readonly UserRole[] | null> {
  for (const route of routes) {
    let current = roles;
    const element = route.element;
    if (
      isValidElement<{ requiredRoles: readonly UserRole[] }>(element) &&
      element.type === RequireRoles
    ) {
      current = element.props.requiredRoles;
    }
    let path = parentPath;
    if (route.path) {
      path = route.path.startsWith('/')
        ? route.path
        : `${parentPath.replace(/\/$/, '')}/${route.path}`;
      if (!out.has(path)) out.set(path, current);
    }
    if (route.children) guardedPaths(route.children, path, current, out);
  }
  return out;
}

const sorted = (roles: readonly UserRole[] | null) => (roles ? [...roles].sort() : null);

describe('árvore de rotas × route-config (CRMLAB-210)', () => {
  const tree = guardedPaths(appRoutes);

  it.each(APP_ROUTES.filter((route) => tree.has(route.path)).map((route) => [route.path, route]))(
    '%s: o guard da rota tem os mesmos papéis do menu',
    (_path, route) => {
      expect(sorted(tree.get(route.path) ?? null)).toEqual(sorted(route.requiredRoles));
    },
  );

  it('a Busca Ativa abre para a atendente (o caso do CRMLAB-210)', () => {
    expect(tree.get('/active-search')).toContain('attendant');
    expect(tree.get('/active-search')).not.toContain('representative');
  });
});
