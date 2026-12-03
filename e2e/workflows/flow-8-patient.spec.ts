/**
 * Fluxo 8: Ficha do Paciente — PAGES.md §3, API_CONTRACTS.md §2c
 * (D-059 a D-063).
 *
 * O que este spec prova, e por que cada peca esta aqui:
 *
 *  - a ficha abre pelo id do PACIENTE (nao o da conversa) e mostra o cadastro
 *    semeado em `E2E_PATIENTS.carla`;
 *  - editar o cadastro PERSISTE: o teste recarrega a pagina e le de novo, em
 *    vez de confiar no estado que o React ja tinha em memoria;
 *  - o historico e agrupado por dia (CRMLAB-203, D-341): o dia mais recente
 *    vem aberto com a conversa em baloes e o texto INTEIRO (acima dos 160 da
 *    antiga previa); o cabecalho do dia abre e fecha; o filtro por tipo muda os
 *    dias. A paginacao por dia (30 por pagina) fica nos testes de back e de
 *    tela — no E2E exigiria mais de 30 dias de dado;
 *  - o cartao de orçamento da ficha abre o Modal da Proposta com o dado certo;
 *  - o caminho LGPD: **admin exporta**, e **quem nao e admin nao ve a secao**
 *    (com controle positivo ao lado — o nao-admin ve o resto da ficha, entao a
 *    ausencia da secao nao e "a tela nao carregou").
 *
 * Nenhuma string de fixture solta: tudo vem de `e2e-fixtures.ts`.
 */
import { test, expect, type APIRequestContext } from '@playwright/test';
import type {
  GetPatientTimelineDayResponse,
  ListPatientTimelineDaysResponse,
  PatientDetail,
  PatientExport,
  ProposalDetail,
} from '@crm-lab/shared';
import {
  API_URL,
  E2E_CONVERSATIONS,
  E2E_EXAMS,
  E2E_PATIENTS,
  E2E_PROPOSALS,
  E2E_USERS,
  apiLogin,
  authHeaders,
  escapeRe,
  expectAbsent,
  gotoScreen,
  loginAs,
  logout,
  pageHeading,
  proposalCard,
  type ApiErrorEnvelope,
} from './helpers.js';

const CARLA = E2E_PATIENTS.carla;
/** Outro paciente do MESMO tenant — o numero que o 409 de D-106 protege. */
const MARCOS = E2E_PATIENTS.marcos;
const FICHA = `/contacts/${CARLA.id}`;

const LGPD_HEADING = 'Dados pessoais (LGPD)';

/** Marca unica por execucao: o preview da mensagem vira o alvo do teste. */
function runMark(): string {
  return `QA-TL-${String(Date.now()).slice(-7)}`;
}

async function fetchPatient(
  request: APIRequestContext,
  token: string,
  patientId: string,
): Promise<PatientDetail> {
  const response = await request.get(`${API_URL}/patients/${patientId}`, {
    headers: authHeaders(token),
  });
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()) as PatientDetail;
}

async function fetchTimelineDays(
  request: APIRequestContext,
  token: string,
  patientId: string,
  kind?: string,
): Promise<ListPatientTimelineDaysResponse> {
  const response = await request.get(
    `${API_URL}/patients/${patientId}/timeline/days${kind ? `?kind=${kind}` : ''}`,
    { headers: authHeaders(token) },
  );
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()) as ListPatientTimelineDaysResponse;
}

async function fetchTimelineDay(
  request: APIRequestContext,
  token: string,
  patientId: string,
  day: string,
): Promise<GetPatientTimelineDayResponse> {
  const response = await request.get(`${API_URL}/patients/${patientId}/timeline/days/${day}`, {
    headers: authHeaders(token),
  });
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()) as GetPatientTimelineDayResponse;
}

/**
 * Manda uma mensagem pela ROTA de conversas (`POST /conversations/:id/messages`),
 * nao por INSERT: o historico tem que enxergar o mesmo caminho da operacao real.
 */
async function sendMessage(request: APIRequestContext, token: string, content: string): Promise<void> {
  const response = await request.post(
    `${API_URL}/conversations/${E2E_CONVERSATIONS.atribuida.id}/messages`,
    { headers: authHeaders(token), data: { content } },
  );
  expect([200, 201]).toContain(response.status());
}

/** `2026-12-03` -> `03/12/2026`, o pedaco do cabecalho do dia (`Qua, 03/12/2026`). */
function dayHeaderDate(day: string): string {
  const [year, month, date] = day.split('-');
  return `${date}/${month}/${year}`;
}

test.describe('Fluxo 8: Ficha do Paciente (cadastro)', () => {
  test('a ficha abre pelo id do paciente e mostra o cadastro semeado', async ({ page }) => {
    await loginAs(page, E2E_USERS.alfaAttendant);
    await gotoScreen(page, FICHA, CARLA.name);

    // O telefone e a identidade do paciente (D-061): aparece no cabecalho.
    await expect(page.getByText(CARLA.phone).first()).toBeVisible();

    // O cadastro chega preenchido com o que o seed gravou.
    await expect(page.getByLabel('Nome', { exact: true })).toHaveValue(CARLA.name);
    await expect(page.getByLabel('E-mail')).toHaveValue(CARLA.email ?? '');
    await expect(page.getByLabel('Data de nascimento')).toHaveValue(CARLA.birthDate ?? '');
    await expect(page.getByLabel('Anotações internas')).toHaveValue(CARLA.notes ?? '');

    // Telefone e editavel desde D-106 (reverte D-061) — mas continua sendo a
    // chave que reconhece o paciente no WhatsApp, e a tela diz isso.
    const telefone = page.getByLabel('Telefone', { exact: true });
    await expect(telefone).toHaveValue(CARLA.phone);
    await expect(telefone).toBeEnabled();
  });

  test('editar o cadastro persiste — a nota volta depois do F5', async ({ page, request }) => {
    const nota = `Anotação QA ${Date.now()}`;

    await loginAs(page, E2E_USERS.alfaAttendant);
    await gotoScreen(page, FICHA, CARLA.name);

    const campo = page.getByLabel('Anotações internas');
    await campo.fill(nota);

    const salvo = page.waitForResponse(
      (res) =>
        res.url().includes(`/patients/${CARLA.id}`) && res.request().method() === 'PATCH',
    );
    await page.getByRole('button', { name: 'Salvar cadastro' }).click();
    const resposta = await salvo;
    expect(resposta.status(), await resposta.text()).toBe(200);
    await expect(page.getByText('Cadastro salvo.')).toBeVisible();

    // Persistiu no BANCO, nao so no estado do React: recarrega e le de novo.
    await page.reload();
    await expect(pageHeading(page, CARLA.name)).toBeVisible();
    await expect(page.getByLabel('Anotações internas')).toHaveValue(nota);

    // E o contrato concorda com a tela.
    const token = await apiLogin(request, E2E_USERS.alfaAttendant);
    const detalhe = await fetchPatient(request, token, CARLA.id);
    expect(detalhe.notes).toBe(nota);
  });

  /**
   * D-106 (reverte D-061): corrigir um numero digitado errado nao exige mais
   * recriar o cadastro. O que NAO mudou e a unicidade `(tenant_id, phone)`:
   * assumir o numero de outro paciente e recusado com `409`, nunca funde os
   * dois cadastros.
   *
   * O telefone de CARLA e lido por outros testes deste arquivo (o export LGPD
   * confere `dump.patient.phone`), entao o `finally` devolve o valor do seed
   * mesmo se uma expectativa falhar no meio.
   */
  test('o telefone e editavel pelo contrato, mas nao pode ser o de outro paciente (D-106)', async ({
    request,
  }) => {
    const token = await apiLogin(request, E2E_USERS.alfaAttendant);
    const novo = '+5548999118877';

    try {
      const aceita = await request.patch(`${API_URL}/patients/${CARLA.id}`, {
        headers: authHeaders(token),
        data: { phone: novo },
      });
      expect(aceita.status(), await aceita.text()).toBe(200);
      expect((await fetchPatient(request, token, CARLA.id)).phone).toBe(novo);

      // Numero que ja pertence a outro paciente do tenant: recusado.
      const conflito = await request.patch(`${API_URL}/patients/${CARLA.id}`, {
        headers: authHeaders(token),
        data: { phone: MARCOS.phone },
      });
      expect(conflito.status(), await conflito.text()).toBe(409);
      const corpo = (await conflito.json()) as ApiErrorEnvelope;
      expect(corpo.error.code).toBe('CONFLICT');
      expect(corpo.error.details?.reason).toBe('phone_already_in_use');

      // A recusa nao gravou pela metade: o numero segue o que o PATCH aceitou.
      expect((await fetchPatient(request, token, CARLA.id)).phone).toBe(novo);
    } finally {
      const restaurado = await request.patch(`${API_URL}/patients/${CARLA.id}`, {
        headers: authHeaders(token),
        data: { phone: CARLA.phone },
      });
      expect(restaurado.status(), await restaurado.text()).toBe(200);
    }
  });
});

test.describe('Fluxo 8: Ficha do Paciente (historico por dia)', () => {
  test('o dia mais recente vem aberto com a conversa inteira em baloes', async ({
    page,
    request,
  }) => {
    const mark = runMark();
    // Acima dos 160 caracteres da antiga previa: prova que o balao traz o texto inteiro.
    const longa = `${mark} ${'texto longo do historico '.repeat(10)}fim-${mark}`;
    const token = await apiLogin(request, E2E_USERS.alfaAttendant);
    await sendMessage(request, token, longa);

    // O contrato: a mensagem esta no primeiro dia, com o Message completo.
    const dias = await fetchTimelineDays(request, token, CARLA.id);
    const hoje = dias.days[0];
    expect(hoje, 'precisa haver ao menos um dia').toBeDefined();
    const conteudo = await fetchTimelineDay(request, token, CARLA.id, (hoje as { day: string }).day);
    const mensagem = conteudo.entries.find(
      (entry) => entry.kind === 'message' && entry.message.content === longa,
    );
    expect(mensagem, 'a mensagem desta execucao precisa estar no dia mais recente').toBeDefined();

    await loginAs(page, E2E_USERS.alfaAttendant);
    await gotoScreen(page, FICHA, CARLA.name);
    const historico = page.getByRole('region', { name: 'Histórico de interações' });
    await expect(historico).toBeVisible();

    const cabecalho = historico
      .getByRole('button', { expanded: true })
      .filter({ hasText: dayHeaderDate((hoje as { day: string }).day) });
    await expect(cabecalho).toBeVisible();
    // Texto inteiro, inclusive o final que a previa de 160 cortaria.
    await expect(historico.getByText(`fim-${mark}`)).toBeVisible();
  });

  test('o cabecalho do dia fecha e reabre a conversa', async ({ page, request }) => {
    const mark = runMark();
    const token = await apiLogin(request, E2E_USERS.alfaAttendant);
    await sendMessage(request, token, `${mark} abre e fecha`);
    const hoje = (await fetchTimelineDays(request, token, CARLA.id)).days[0] as { day: string };

    await loginAs(page, E2E_USERS.alfaAttendant);
    await gotoScreen(page, FICHA, CARLA.name);
    const historico = page.getByRole('region', { name: 'Histórico de interações' });
    const cabecalho = historico.getByRole('button').filter({ hasText: dayHeaderDate(hoje.day) });

    await expect(cabecalho).toHaveAttribute('aria-expanded', 'true');
    await expect(historico.getByText(`${mark} abre e fecha`)).toBeVisible();

    await cabecalho.click();
    await expect(cabecalho).toHaveAttribute('aria-expanded', 'false');
    await expectAbsent(page, `${mark} abre e fecha`);

    await cabecalho.click();
    await expect(historico.getByText(`${mark} abre e fecha`)).toBeVisible();
  });

  test('o filtro por tipo muda os dias e o conteudo', async ({ page, request }) => {
    const token = await apiLogin(request, E2E_USERS.alfaAttendant);
    const somenteOrcamentos = await fetchTimelineDays(request, token, CARLA.id, 'proposal_created');
    expect(somenteOrcamentos.days.length).toBeGreaterThan(0);
    // Sem mensagens no recorte: a contagem e de interacoes.
    expect(somenteOrcamentos.days.every((day) => day.messageCount === 0)).toBe(true);

    await loginAs(page, E2E_USERS.alfaAttendant);
    await gotoScreen(page, FICHA, CARLA.name);
    const historico = page.getByRole('region', { name: 'Histórico de interações' });

    await page.getByLabel('Filtrar tipo de interação').selectOption('proposal_created');
    const aberto = historico.getByRole('button', { expanded: true });
    await expect(aberto).toContainText(/interaç/);
    await expect(aberto).not.toContainText(/mensage/);
    await expect(historico.getByText(/Orçamento criado/).first()).toBeVisible();
  });
});

test.describe('Fluxo 8: Ficha do Paciente (orçamentos)', () => {
  test('o cartao de orçamento da ficha abre o Modal da Proposta', async ({ page, request }) => {
    const token = await apiLogin(request, E2E_USERS.alfaAttendant);

    // Proposta propria do teste: o cartao e endereçado pelo numero sequencial
    // que a API devolve na criacao (ver `proposalCard`).
    const criada = await request.post(`${API_URL}/proposals`, {
      headers: authHeaders(token),
      data: {
        conversationId: E2E_CONVERSATIONS.atribuida.id,
        items: [{ examId: E2E_EXAMS.psa.id, quantity: 1 }],
      },
    });
    expect(criada.status()).toBe(201);
    const proposta = (await criada.json()) as ProposalDetail;

    await loginAs(page, E2E_USERS.alfaAttendant);
    await gotoScreen(page, FICHA, CARLA.name);
    await expect(page.getByRole('heading', { name: 'Orçamentos do contato' })).toBeVisible();

    const cartao = proposalCard(page, proposta);
    await expect(cartao).toBeVisible();
    await cartao.click();

    const modal = page.getByTestId('modal-card');
    await expect(modal).toBeVisible();
    // O modal e da proposta CLICADA: nome do paciente, item e total conferem.
    await expect(modal.getByText(CARLA.name).first()).toBeVisible();
    await expect(modal.getByText(new RegExp(escapeRe(E2E_EXAMS.psa.name))).first()).toBeVisible();
    await expect(modal).toContainText('72,00');
  });

  test('a ficha conta os orçamentos que o solicitante enxerga', async ({ request }) => {
    const token = await apiLogin(request, E2E_USERS.alfaAdmin);
    const detalhe = await fetchPatient(request, token, CARLA.id);

    // O seed deixa a proposta ganha na conversa de Carla; os testes acrescentam
    // outras. O contador nunca pode ficar abaixo do que o seed garante.
    expect(detalhe.proposalCount).toBeGreaterThanOrEqual(1);
    expect(detalhe.conversationCount).toBeGreaterThanOrEqual(1);
    expect(detalhe.lastInteractionAt).not.toBeNull();

    const doSeed = await request.get(
      `${API_URL}/proposals?patientId=${CARLA.id}&limit=100`,
      { headers: authHeaders(token) },
    );
    expect(doSeed.status()).toBe(200);
    const ids = ((await doSeed.json()) as { proposals: Array<{ id: string }> }).proposals.map(
      (item) => item.id,
    );
    expect(ids).toContain(E2E_PROPOSALS.ganha.id);
  });
});

test.describe('Fluxo 8: Ficha do Paciente (LGPD)', () => {
  test('admin ve a secao LGPD e exporta os dados do titular', async ({ page }) => {
    await loginAs(page, E2E_USERS.alfaAdmin);
    await gotoScreen(page, FICHA, CARLA.name);

    await expect(page.getByRole('heading', { name: LGPD_HEADING })).toBeVisible();

    const exportacao = page.waitForResponse(
      (res) => res.url().includes(`/patients/${CARLA.id}/export`) && res.status() === 200,
    );
    await page.getByRole('button', { name: 'Exportar dados do contato' }).click();
    const resposta = await exportacao;

    // O dump traz o titular — nao um objeto vazio com 200.
    const dump = (await resposta.json()) as PatientExport;
    expect(dump.patient.id).toBe(CARLA.id);
    expect(dump.patient.phone).toBe(CARLA.phone);
    expect(dump.conversations.length).toBeGreaterThan(0);
    expect(dump.generatedAt).not.toBe('');

    await expect(page.getByText('Exportação gerada.')).toBeVisible();
  });

  test('quem nao e admin NAO ve a secao LGPD — mas ve o resto da ficha', async ({ page }) => {
    await loginAs(page, E2E_USERS.alfaManager);
    await gotoScreen(page, FICHA, CARLA.name);

    // Controle positivo: a ficha carregou inteira para o gestor.
    await expect(page.getByRole('heading', { name: 'Cadastro', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Histórico de interações' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Orçamentos do contato' })).toBeVisible();

    // E a secao restrita simplesmente nao existe — nem o botao dela.
    await expect(page.getByRole('heading', { name: LGPD_HEADING })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Exportar dados do contato' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Anonimizar cadastro' })).toHaveCount(0);

    await logout(page);
  });

  test('a API recusa export e anonimizacao de quem nao e admin', async ({ request }) => {
    for (const usuario of [E2E_USERS.alfaManager, E2E_USERS.alfaAttendant]) {
      const token = await apiLogin(request, usuario);

      const exportacao = await request.get(`${API_URL}/patients/${CARLA.id}/export`, {
        headers: authHeaders(token),
      });
      expect(exportacao.status(), `export para ${usuario.role}`).toBe(403);
      expect(((await exportacao.json()) as ApiErrorEnvelope).error.code).toBe('FORBIDDEN');

      const anonimizacao = await request.post(`${API_URL}/patients/${CARLA.id}/anonymize`, {
        headers: authHeaders(token),
        data: { reason: 'tentativa nao autorizada do E2E' },
      });
      expect(anonimizacao.status(), `anonymize para ${usuario.role}`).toBe(403);
    }

    // Controle positivo do par: o cadastro segue intacto e NAO anonimizado.
    const admin = await apiLogin(request, E2E_USERS.alfaAdmin);
    const detalhe = await fetchPatient(request, admin, CARLA.id);
    expect(detalhe.anonymizedAt).toBeNull();
    expect(detalhe.phone).toBe(CARLA.phone);
  });
});

/**
 * A ficha alcancada pela NAVEGACAO, nao pela URL (D-079).
 *
 * Todos os testes acima entram em `/contacts/:id` por `page.goto` — e foi
 * exatamente isso que escondeu o defeito: a rota existia, tinha permissao
 * registrada e NENHUM link no produto inteiro. Um atendente logado nao
 * conseguia abrir a ficha de ninguem, e a suite passava.
 *
 * Estes testes comecam sempre em `/attendance`, sem nunca digitar a URL da
 * ficha: se o link sumir de novo, eles ficam vermelhos.
 */
test.describe('Fluxo 8: a ficha tem porta de entrada (D-079)', () => {
  test('coluna 3 do Atendimento: "Ver ficha completa" leva a ficha certa', async ({ page }) => {
    await loginAs(page, E2E_USERS.alfaAttendant);
    await page.goto('/attendance');

    // Abre a conversa da Carla pela lista — como um atendente faria.
    await page.getByTestId('conversation-item').filter({ hasText: CARLA.name }).first().click();
    // A coluna 3 começa fechada (CRMLAB-74): abre pelo botão [Contexto], como a atendente.
    await page.getByRole('button', { name: 'Mostrar contexto do contato' }).click();

    const link = page.getByTestId('patient-profile-link');
    await expect(link).toBeVisible();
    await link.click();

    await expect(page).toHaveURL(new RegExp(`${escapeRe(FICHA)}$`));
    await expect(pageHeading(page, CARLA.name)).toBeVisible();
    await expect(page.getByLabel('Telefone', { exact: true })).toHaveValue(CARLA.phone);
  });

  test('coluna 3 do Atendimento: Histórico por dia, fechado, abre em balões (CRMLAB-208)', async ({
    page,
    request,
  }) => {
    const mark = runMark();
    const token = await apiLogin(request, E2E_USERS.alfaAttendant);
    await sendMessage(request, token, `${mark} historico compacto`);
    const hoje = (await fetchTimelineDays(request, token, CARLA.id)).days[0] as { day: string };

    await loginAs(page, E2E_USERS.alfaAttendant);
    await page.goto('/attendance');
    await page.getByTestId('conversation-item').filter({ hasText: CARLA.name }).first().click();
    await page.getByRole('button', { name: 'Mostrar contexto do contato' }).click();

    const historico = page.getByRole('region', { name: 'Histórico', exact: true });
    await expect(historico).toBeVisible();
    const cabecalho = historico.getByRole('button').filter({ hasText: dayHeaderDate(hoje.day) });
    // Todos os dias começam fechados.
    await expect(cabecalho).toHaveAttribute('aria-expanded', 'false');

    await cabecalho.click();
    // Enviada pela atendente: balão à direita.
    const balao = historico
      .getByTestId('compact-bubble')
      .filter({ hasText: `${mark} historico compacto` });
    await expect(balao).toBeVisible();
    await expect(balao).toHaveAttribute('data-side', 'agent');
  });

  test('busca do inbox: o resultado de paciente abre a ficha', async ({ page }) => {
    await loginAs(page, E2E_USERS.alfaAttendant);
    await page.goto('/attendance');

    // A MESMA busca da coluna 1 consulta `GET /patients` (API_CONTRACTS §2c).
    const busca = page.waitForResponse(
      (res) => res.url().includes('/patients?') && res.request().method() === 'GET',
    );
    await page.getByLabel('Buscar contato, telefone ou exame').fill(CARLA.name);
    await page.getByLabel('Buscar contato, telefone ou exame').press('Enter');
    expect((await busca).status()).toBe(200);

    const resultado = page.getByTestId('patient-result').filter({ hasText: CARLA.name }).first();
    await expect(resultado).toBeVisible();
    await resultado.click();

    await expect(page).toHaveURL(new RegExp(`${escapeRe(FICHA)}$`));
    await expect(pageHeading(page, CARLA.name)).toBeVisible();
  });
});

/** CRMLAB-126 (D-294): a rota virou `/contacts`; link salvo com `/patients` continua abrindo. */
test.describe('Fluxo 8: rota antiga da ficha redireciona (D-294)', () => {
  test('/patients/:id abre a ficha em /contacts/:id', async ({ page }) => {
    await loginAs(page, E2E_USERS.alfaAttendant);
    await page.goto(`/patients/${CARLA.id}`);
    await expect(page).toHaveURL(new RegExp(`${escapeRe(FICHA)}$`));
    await expect(pageHeading(page, CARLA.name)).toBeVisible();
  });

  test('/patients abre a lista em /contacts', async ({ page }) => {
    await loginAs(page, E2E_USERS.alfaAttendant);
    await page.goto('/patients');
    await expect(page).toHaveURL(/\/contacts$/);
    await expect(page.getByRole('heading', { name: 'Contatos', exact: true })).toBeVisible();
  });
});
