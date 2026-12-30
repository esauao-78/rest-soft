import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { CopilotState } from '@mesa-norte/contracts';
import request from 'supertest';
import { AuthService } from '../auth/auth.service';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';
import { CopilotActionsService } from './copilot-actions.service';
import type { CopilotContext } from './copilot-context';
import { COPILOT_QUERY_KEYS, CopilotFactsService } from './copilot-facts.service';

const BRANCH_ID = 'branch-brisa-centro';
const COPILOT = `/api/v1/branches/${BRANCH_ID}/copilot`;

describe('Copiloto del restaurante', () => {
  let app: NestExpressApplication;
  let api: ReturnType<typeof request>;
  let owner: string;
  let answers: unknown[];
  let prompts: Array<Record<string, unknown>>;

  const db = () => app.get(TenantStoreService).getRawDatabase();
  const products = () => db().productsByOrg[db().storefrontByBranch[BRANCH_ID]!.organizationId]!;
  const reply = (respuesta: string, acciones: Array<[string, object]> = [], consultas: string[] = []) => ({
    respuesta,
    consultas: consultas.map((nombre) => ({ nombre, buscar: '' })),
    acciones: acciones.map(([tipo, datos]) => ({ tipo, datos: JSON.stringify(datos) })),
  });
  const login = async (email: string) =>
    (await api.post('/api/v1/auth/login').send({ email }).expect(201)).body.token as string;
  const ask = async (text: string, status = 200): Promise<CopilotState> =>
    (
      await api
        .post(`${COPILOT}/messages`)
        .set('Authorization', `Bearer ${owner}`)
        .send({ text })
        .expect(status)
    ).body;
  const decide = (id: string, accept: boolean) =>
    api
      .post(`${COPILOT}/proposals/${id}`)
      .set('Authorization', `Bearer ${owner}`)
      .send({ accept });
  const context = (): CopilotContext => {
    const { organizationId } = db().storefrontByBranch[BRANCH_ID]!;
    const session = app.get(AuthService).ownerSession(organizationId, BRANCH_ID)!;
    return {
      session,
      organizationId,
      branchId: BRANCH_ID,
      actor: { userId: session.user.id, fullName: session.user.fullName },
      today: '2030-01-10',
      time: '12:00',
      webOrigin: () => 'https://restia.test',
      apiOrigin: 'https://api.restia.test',
    };
  };

  beforeEach(async () => {
    answers = [];
    prompts = [];
    vi.stubGlobal('fetch', async (_input: string, init?: RequestInit) => {
      const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });
      if (!init?.body) return json({});
      const body = JSON.parse(String(init.body));
      prompts.push(JSON.parse(body.messages[1].content[0].text));
      return json({
        choices: [
          { finish_reason: 'stop', message: { content: JSON.stringify(answers.shift() ?? reply('Listo')) } },
        ],
        usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.01 },
      });
    });
    app = await createConfiguredApp();
    await app.init();
    api = request(app.getHttpServer());
    owner = await login('ana@brisadelpuerto.mx');
    await api
      .patch(`/api/v1/branches/${BRANCH_ID}/ai-whatsapp/provider-key`)
      .set('Authorization', `Bearer ${owner}`)
      .send({ provider: 'openrouter', key: 'sk-or-negocio-000000000001111' })
      .expect(200);
  });
  afterEach(async () => {
    await app.close();
    vi.unstubAllGlobals();
  });

  it('consulta los datos antes de contestar y cuenta un solo uso', async () => {
    answers = [reply('', [], ['rentabilidad']), reply('Los tacos.')];
    const before = (db().aiUsageMetricsByBranch[BRANCH_ID] ?? []).length;
    const { messages } = await ask('¿Cuál es mi platillo más rentable?');
    expect(messages.map((m) => m.text)).toEqual(['¿Cuál es mi platillo más rentable?', 'Los tacos.']);
    expect(prompts).toHaveLength(2);
    expect((prompts[1]!.datos as Record<string, unknown>).rentabilidad).toBeTruthy();
    expect(db().aiUsageMetricsByBranch[BRANCH_ID]).toHaveLength(before + 1);
  });

  it('crea el producto solo al confirmar, y una vez', async () => {
    const category = app
      .get(TenantStoreService)
      .getBranchCatalog(context().organizationId, BRANCH_ID).categories[0]!;
    answers = [
      reply('Lo preparo.', [
        ['producto_crear', { nombre: 'Callo de prueba', precio: 185, categoria: category.name }],
      ]),
    ];
    const { messages } = await ask('Crea el aguachile verde en 185');
    expect(prompts.at(-1)!.problemas).toBeUndefined();
    const proposal = messages.at(-1)!.proposal!;
    expect(proposal.status).toBe('pendiente');
    expect(JSON.stringify(proposal.items)).toContain('$185.00');
    const created = () => products().filter((p) => p.name === 'Callo de prueba');
    expect(created()).toHaveLength(0);

    await decide('otra', true).expect(409);
    await decide(proposal.id, true).expect(200);
    await decide(proposal.id, true).expect(409);
    expect(created()).toHaveLength(1);
    expect(created()[0]!.basePriceCents).toBe(18500);
  });

  it('crea una promoción con producto de regalo por categoría', async () => {
    const [bought, gift] = products().filter((p) => !p.isCombo);
    const { categories } = app.get(TenantStoreService).getBranchCatalog(context().organizationId, BRANCH_ID);
    const category = categories.find((c) => c.id === bought!.categoryId)!;
    answers = [
      reply('Va', [
        ['promocion_crear', { nombre: 'Martes con regalo', categorias: [category.name], regalo: { producto: gift!.name }, dias: ['martes'] }],
      ]),
    ];
    const { messages } = await ask('Los martes regala medio rollo');
    expect(prompts).toHaveLength(1);
    await decide(messages.at(-1)!.proposal!.id, true).expect(200);
    const saved = db().floorsByBranch[BRANCH_ID]!.promotions!.find((p) => p.label === 'Martes con regalo');
    expect(saved).toMatchObject({
      gift: { productId: gift!.id, buyQty: 1 },
      applicableCategories: [category.id],
      daysOfWeek: [2],
    });
    expect(saved!.description).toContain(`gratis ${gift!.name}`);
  });

  it('devuelve a la IA lo que está mal y no propone nada a medias', async () => {
    answers = [
      reply('Va', [['producto_crear', { nombre: 'X', precio: 10, categoria: 'No existe' }]]),
      reply('¿En qué categoría lo pongo?'),
    ];
    const { messages } = await ask('Crea X');
    expect(JSON.stringify(prompts[1]!.problemas)).toContain('No existe');
    expect(messages.at(-1)).toMatchObject({ text: '¿En qué categoría lo pongo?' });
    expect(messages.at(-1)!.proposal).toBeUndefined();
  });

  it('entiende confirmar y cancelar escritos, sin gastar IA', async () => {
    const action: [string, object] = ['tarea_crear', { titulo: 'Llamar al plomero' }];
    answers = [reply('Va', [action]), reply('Va', [action])];
    await ask('Crea la tarea');
    expect((await ask('cancelar')).messages.at(-1)!.text).toContain('no hice ningún cambio');
    expect(db().tasksByBranch?.[BRANCH_ID]?.some((t) => t.title === 'Llamar al plomero') ?? false).toBe(false);
    await ask('Mejor sí créala');
    const calls = prompts.length;
    await ask('Sí, confirmo');
    expect(prompts).toHaveLength(calls);
    expect(db().tasksByBranch![BRANCH_ID]!.filter((t) => t.title === 'Llamar al plomero')).toHaveLength(1);
  });

  it('solo entra quien lo tiene activado, y con sus propios permisos', async () => {
    const waiter = await login('carlos@brisadelpuerto.mx');
    await api.get(COPILOT).set('Authorization', `Bearer ${waiter}`).expect(403);
    await api.get(COPILOT).expect(401);
    const member = context();
    member.session = { ...member.session, role: 'waiter', allowedViews: ['copiloto', 'pedidos'] } as never;
    const actions = app.get(CopilotActionsService);
    expect(() =>
      actions.prepare(member, 'producto_crear', JSON.stringify({ nombre: 'X', precio: 1 })),
    ).toThrow();
    expect(() => actions.prepare(member, 'campana_crear', '{}')).toThrow();
    expect(JSON.stringify(app.get(CopilotFactsService).read(member, 'gastos', ''))).toContain('acceso');
  });

  it('todas las consultas y acciones responden algo entendible', () => {
    const ctx = context();
    const facts = app.get(CopilotFactsService);
    for (const query of COPILOT_QUERY_KEYS) {
      const text = JSON.stringify(facts.read(ctx, query, ''));
      expect(text.length, query).toBeGreaterThan(2);
      expect(text, query).not.toMatch(/"error"/);
    }
    const actions = app.get(CopilotActionsService);
    for (const kind of actions.kinds) {
      let message = 'preparada';
      try {
        actions.prepare(ctx, kind, 'esto no es json');
      } catch (error) {
        message = (error as Error).message;
        expect((error as { status?: number }).status, `${kind}: ${message}`).toBeGreaterThanOrEqual(400);
      }
      expect(message, kind).toBeTruthy();
    }
  });
});
