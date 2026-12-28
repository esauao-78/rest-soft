import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  nextTaskDate,
  type AutomationKey,
  type AutomationSettings,
  type AutomationsState,
  type CustomerRecord,
  type ReservationRecord,
  type TaskRecord,
} from '@mesa-norte/contracts';
import request from 'supertest';
import { AiWhatsappService } from '../ai/ai-whatsapp.service';
import { fromWallMs, localClock, wallMs } from '../common/local-clock';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';
import { AutomationsService } from './automations.service';
import { ReservationChatService } from './reservation-chat.service';
import { TasksService } from './tasks.service';

const BRANCH_ID = 'branch-brisa-centro';
const BRANCH = `/api/v1/branches/${BRANCH_ID}`;
const PHONE = '6695550177';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe('Clientes, tareas y automatizaciones', () => {
  let app: NestExpressApplication;
  let api: ReturnType<typeof request>;
  let owner: string;
  let waiter: string;
  let sent: Array<{ url: string; body: Record<string, any> }>;
  let sendStatus: number;
  let counter = 0;

  const db = () => app.get(TenantStoreService).getRawDatabase();
  const cfg = () => db().whatsappConfigByBranch[BRANCH_ID]!;
  const org = () => cfg().organizationId;
  const engine = () => app.get(AutomationsService);
  const texts = () => sent.map((s) => s.body.text?.body as string | undefined);
  const send = (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    body?: object,
    token = owner,
  ) => {
    const req = api[method](`${BRANCH}${path}`).set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
  };
  const turnOn = (recipe: AutomationKey, settings: Partial<AutomationSettings> = {}) =>
    send('patch', '/automations', { recipe, settings: { enabled: true, ...settings } }).expect(200);
  const anyHour = (limits: object = {}) =>
    send('patch', '/automations', { limits: { fromHour: 0, toHour: 24, ...limits } }).expect(200);
  const runs = async () =>
    ((await send('get', '/automations').expect(200)).body as AutomationsState).runs;
  const conversation = () => db().whatsappConversationsByBranch[BRANCH_ID]?.[0];
  const saveCustomer = async (input: object = {}): Promise<CustomerRecord> =>
    (await send('post', '/crm/customers', { name: 'Lupita Ríos', phone: PHONE, ...input })).body
      .customer;
  const customer = (id: string) => db().customersByOrg[org()]!.find((c) => c.id === id)!;
  const timezone = () => db().branches.find((b) => b.id === BRANCH_ID)!.timezone;
  /** Día y hora local de la sucursal dentro de tantas horas */
  const inHours = (hours: number) => {
    const { date, time } = localClock(new Date(), timezone());
    return fromWallMs(wallMs(date, time) + hours * HOUR);
  };
  /** Reserva hecha hace días, para dentro de tantas horas */
  const reserve = async (hours: number, input: object = {}): Promise<ReservationRecord> => {
    const { date, time } = inHours(hours);
    const { body } = await send('post', '/reservations', {
      dateLocal: date,
      timeLocal: time,
      partySize: 2,
      customerName: 'Lupita Ríos',
      customerPhone: PHONE,
      ...input,
    }).expect(201);
    const saved = reservation(body.reservation.id);
    saved.createdAt = new Date(Date.now() - 5 * DAY).toISOString();
    return saved;
  };
  const reservation = (id: string) =>
    db().reservationsByBranch[BRANCH_ID]!.find((r) => r.id === id)!;
  /** El cliente escribe; devuelve lo que contesta Restia sin la IA */
  const say = async (text: string, late = false) => {
    const result = await app.get(AiWhatsappService).processInboundMessage(
      org(),
      BRANCH_ID,
      { eventId: `in-${++counter}`, customerPhone: `+52${PHONE}`, kind: 'text', content: text },
      {
        recordOnly: true,
        intercept: (conv) => app.get(ReservationChatService).reply(cfg(), conv, text, late),
      },
    );
    return result.replyText ?? null;
  };

  beforeEach(async () => {
    sent = [];
    sendStatus = 200;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      if (/\/messages$/.test(String(input))) sent.push({ url: String(input), body });
      return new Response(JSON.stringify({ messages: [{ id: `out-${sent.length}` }] }), {
        status: sendStatus,
      });
    });
    app = await createConfiguredApp();
    await app.init();
    api = request(app.getHttpServer());
    const login = async (email: string) =>
      (await api.post('/api/v1/auth/login').send({ email }).expect(201)).body.token as string;
    owner = await login('ana@brisadelpuerto.mx');
    waiter = await login('carlos@brisadelpuerto.mx');
    await send('patch', '/ai-whatsapp/config', {
      whatsappProvider: 'whatsapp_cloud_api',
      rawSecret: 'token-de-prueba',
      metaAppSecret: 'a'.repeat(32),
      metaPhoneNumberId: '123456789',
      metaBusinessId: '987654321',
    }).expect(200);
    db().reservationsByBranch[BRANCH_ID] = [];
    db().whatsappConversationsByBranch[BRANCH_ID] = [];
    db().customersByOrg[org()] = [];
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('Contactos', () => {
    it('el permiso queda registrado con fecha y origen, y no se supone', async () => {
      const { id } = await saveCustomer();
      expect(customer(id).consentRecords).toEqual({});
      await send('post', '/crm/customers', { id, name: 'Lupita Ríos', consentWhatsapp: true });
      expect(customer(id).consentRecords?.whatsapp).toMatchObject({
        granted: true,
        source: 'restaurante',
      });
      await send('post', '/crm/customers', { id, name: 'Lupita Ríos', unsubscribed: true });
      expect(customer(id).consentRecords?.whatsapp?.granted).toBe(false);
    });

    it('no crea dos fichas con el mismo teléfono', async () => {
      await saveCustomer();
      await send('post', '/crm/customers', { name: 'Otra', phone: `+52 ${PHONE}` }).expect(409);
    });

    it('guarda etiquetas y muestra el historial con la reserva', async () => {
      const { id } = await saveCustomer({ tags: ['VIP', 'vip', ' Oficina '] });
      expect(customer(id).tags).toHaveLength(2);
      await reserve(30);
      const { body } = await send('get', `/crm/customers/${id}/profile`).expect(200);
      expect(body.timeline.map((t: { kind: string }) => t.kind)).toContain('reserva');
      await send('get', '/crm/customers/no-existe/profile').expect(404);
    });

    it('la importación solo da permiso con un sí expreso', async () => {
      const csvText = 'Ana Uno,6691000001,,,sí\nAna Dos,6691000002,,,\nAna Tres,6691000003,,,no';
      await send('post', '/crm/customers/import', { csvText }).expect(201);
      const granted = db()
        .customersByOrg[org()]!.filter((c) => c.consentRecords?.whatsapp?.granted)
        .map((c) => c.name);
      expect(granted).toEqual(['Ana Uno']);
    });
  });

  describe('Tareas', () => {
    const create = async (input: object = {}): Promise<TaskRecord> =>
      (await send('post', '/tasks', { title: 'Revisar refrigeradores', ...input }).expect(201)).body
        .task;
    const all = () => db().tasksByBranch![BRANCH_ID]!;

    it('solo el gerente crea; el mesero ve y termina las suyas o las de todos', async () => {
      const me = db().memberships.find((m) => m.userId === 'user-carlos')!.userId;
      const boss = db().memberships.find((m) => m.organizationId === org() && m.role === 'owner')!;
      const mine = await create({ assigneeId: me });
      const shared = await create({ title: 'Regar plantas' });
      const other = await create({ title: 'Pagar renta', assigneeId: boss.userId });
      await send('post', '/tasks', { title: 'Nada' }, waiter).expect(403);
      const { body } = await send('get', '/tasks', undefined, waiter).expect(200);
      expect(body.tasks.map((t: TaskRecord) => t.id).sort()).toEqual([mine.id, shared.id].sort());
      await send('patch', `/tasks/${mine.id}/status`, { status: 'hecha' }, waiter).expect(200);
      await send('patch', `/tasks/${other.id}/status`, { status: 'hecha' }, waiter).expect(403);
      await send('delete', `/tasks/${shared.id}`, undefined, waiter).expect(403);
    });

    it('rechaza datos que no sirven', async () => {
      await send('post', '/tasks', { title: '' }).expect(400);
      await send('post', '/tasks', { title: 'Abrir', dueDate: 'mañana' }).expect(400);
      await send('post', '/tasks', { title: 'Abrir', dueTime: '25:00' }).expect(400);
      await send('post', '/tasks', { title: 'Abrir', assigneeId: 'nadie' }).expect(400);
    });

    it('una rutina crea la siguiente al terminarla y la quita si se reabre', async () => {
      const task = await create({ repeat: 'diaria' });
      await send('patch', `/tasks/${task.id}/status`, { status: 'hecha' }).expect(200);
      expect(all()).toHaveLength(2);
      expect(all()[0]).toMatchObject({ status: 'pendiente', seriesId: task.seriesId });
      expect(all()[0]!.dueDate > task.dueDate).toBe(true);
      await send('patch', `/tasks/${task.id}/status`, { status: 'pendiente' }).expect(200);
      expect(all()).toHaveLength(1);
    });

    it('la rutina que nadie hizo queda como no hecha y sigue al día siguiente', async () => {
      const task = await create({ repeat: 'diaria' });
      const tomorrow = new Date(Date.now() + DAY);
      await app.get(TasksService).sweep(tomorrow);
      await app.get(TasksService).sweep(tomorrow);
      expect(all().map((t) => t.status)).toEqual(['pendiente', 'no_hecha']);
      expect(all()[0]!.dueDate).toBe(localClock(tomorrow, timezone()).date);
      expect(all()[1]!.id).toBe(task.id);
    });

    it('la mensual del 31 vuelve al 31 después de un mes corto', () => {
      const base = { repeat: 'mensual' as const, weekdays: [], anchorDay: 31 };
      expect(nextTaskDate({ ...base, dueDate: '2027-01-31' }, '2027-01-31')).toBe('2027-02-28');
      expect(nextTaskDate({ ...base, dueDate: '2027-02-28' }, '2027-02-28')).toBe('2027-03-31');
    });
  });

  describe('Automatizaciones', () => {
    it('solo dueño o gerente, con textos y límites válidos', async () => {
      await send('get', '/automations', undefined, waiter).expect(403);
      const bad = (body: object) => send('patch', '/automations', body).expect(400);
      await bad({ recipe: 'inventada', settings: {} });
      await bad({ recipe: 'reserva_recordatorio', settings: { text: 'Hola {apellido}' } });
      await bad({ recipe: 'reserva_recordatorio', settings: { amount: 500 } });
      await bad({ limits: { fromHour: 20, toHour: 9 } });
      const { body } = await turnOn('reserva_recordatorio', { amount: 6 });
      expect(body.recipes.reserva_recordatorio).toMatchObject({ enabled: true, amount: 6 });
    });

    it('confirma con el texto del negocio y se puede apagar', async () => {
      cfg().metaTemplateName = 'reserva_lista';
      await reserve(30);
      expect(sent).toHaveLength(1);
      expect((await runs())[0]).toMatchObject({ recipe: 'reserva_confirmacion', status: 'hecho' });
      await send('patch', '/automations', {
        recipe: 'reserva_confirmacion',
        settings: { enabled: false },
      }).expect(200);
      await reserve(60);
      expect(sent).toHaveLength(1);
    });

    describe('Recordatorio', () => {
      beforeEach(async () => {
        await turnOn('reserva_recordatorio', { templateName: 'recordatorio' });
        await anyHour();
      });

      it('sale una sola vez, con plantilla si no ha escrito en 24 horas', async () => {
        const r = await reserve(3);
        sent = [];
        await engine().sweep();
        await engine().sweep();
        expect(sent).toHaveLength(1);
        expect(sent[0]!.body.template.name).toBe('recordatorio');
        expect(sent[0]!.body.template.components[0].parameters).toHaveLength(5);
        expect(r.reminderSent).toBe(true);
      });

      it('no se manda antes de tiempo, ni tarde, ni a quien acaba de reservar', async () => {
        await reserve(10);
        await reserve(0.3);
        (await reserve(3)).createdAt = new Date().toISOString();
        (await reserve(3.2)).status = 'cancelada';
        sent = [];
        await engine().sweep();
        expect(sent).toHaveLength(0);
      });

      it('sin plantilla lo dice en el historial en lugar de fallar en silencio', async () => {
        await turnOn('reserva_recordatorio', { templateName: '' });
        await reserve(3);
        sent = [];
        await engine().sweep();
        expect(sent).toHaveLength(0);
        const [run] = await runs();
        expect(run).toMatchObject({ recipe: 'reserva_recordatorio', status: 'omitido' });
        expect(run!.detail).toContain('plantilla');
      });

      it('respeta «no molestar»', async () => {
        await saveCustomer({ doNotDisturb: true });
        await reserve(3);
        await engine().sweep();
        expect(sent).toHaveLength(0);
      });

      it('si WhatsApp falla espera, reintenta y después se rinde', async () => {
        await reserve(3);
        sent = [];
        sendStatus = 500;
        await engine().sweep();
        await engine().sweep();
        expect(sent).toHaveLength(1);
        for (let i = 0; i < 4; i += 1) {
          for (const run of db().automationRunsByOrg![org()]!) {
            run.at = new Date(Date.now() - 10 * 60_000).toISOString();
          }
          await engine().sweep();
        }
        expect(sent).toHaveLength(3);
      });

      it('lo que se enviaba al reiniciar no se repite', async () => {
        await reserve(3);
        await engine().sweep();
        const run = db().automationRunsByOrg![org()]![0]!;
        run.status = 'enviando';
        db().reservationsByBranch[BRANCH_ID]![0]!.reminderSent = false;
        engine().closeInterrupted();
        run.at = new Date(Date.now() - HOUR).toISOString();
        sent = [];
        await engine().sweep();
        expect(sent).toHaveLength(0);
        expect(run.status).toBe('fallido');
      });

      it('fuera del horario permitido no escribe', async () => {
        const hour = Number(localClock(new Date(), timezone()).time.slice(0, 2));
        await anyHour(hour < 12 ? { fromHour: hour + 2 } : { toHour: hour - 1 });
        await reserve(3);
        sent = [];
        await engine().sweep();
        expect(sent).toHaveLength(0);
      });
    });

    describe('Respuestas del cliente', () => {
      let r: ReservationRecord;
      beforeEach(async () => {
        await turnOn('reserva_respuestas');
        await turnOn('reserva_recordatorio', { amount: 72 });
        await anyHour();
        r = await reserve(48);
        await say('hola');
        sent = [];
        await engine().sweep();
        expect(texts()[0]).toContain('1 para confirmar');
      });

      it('1 confirma la asistencia', async () => {
        expect(await say('1')).toContain('Te esperamos');
        expect(r.attendanceConfirmedAt).toBeDefined();
      });

      it('3 cancela sin volver a avisarle', async () => {
        await turnOn('reserva_cancelada');
        sent = [];
        expect(await say('3')).toContain('cancelada');
        expect(r.status).toBe('cancelada');
        expect(sent).toHaveLength(0);
      });

      it('2 pide la fecha, propone y cambia solo con un sí', async () => {
        const before = r.dateLocal;
        expect(await say('2')).toContain('qué día y hora');
        const { date } = inHours(24 * 8);
        const [, month, day] = date.split('-');
        expect(await say(`${day}/${month} a las 19:30, 3 personas`)).toContain('Responde SÍ o NO');
        expect(r.dateLocal).toBe(before);
        expect(await say('sí')).toContain('Listo');
        expect(r).toMatchObject({ dateLocal: date, timeLocal: '19:30', partySize: 3 });
        expect(r.reminderSent).toBe(false);
      });

      it('no la mueve a una hora con el local cerrado', async () => {
        const store = db().storefrontByBranch[BRANCH_ID]!;
        const day = { open: '12:00', close: '22:00' };
        store.listing = {
          listed: false,
          cuisine: 'Otra',
          paused: false,
          hours: Array.from({ length: 7 }, () => day),
        };
        await say('2');
        const [, month, day2] = inHours(24 * 8).date.split('-');
        expect(await say(`${day2}/${month} a las 08:00 am`)).toContain('cerrado');
      });

      it('una frase larga pregunta antes de cancelar, y un no la conserva', async () => {
        expect(await say('creo que vamos a tener que cancelar la reserva')).toContain('SÍ o NO');
        expect(await say('no')).toContain('como estaba');
        expect(r.status).toBe('confirmada');
      });

      it('si no se entiende la fecha pasa con una persona', async () => {
        await say('2');
        await say('pues cuando se pueda');
        expect(await say('no sé, tú dime')).toContain('persona del equipo');
        expect(conversation()!.botPaused).toBe(true);
        expect(await say('3')).toBeNull();
        expect(r.status).toBe('confirmada');
      });

      it('otro teléfono no puede tocar la reserva', async () => {
        r.customerPhone = '6690000000';
        expect(await say('3')).toBeNull();
        expect(r.status).toBe('confirmada');
      });

      it('lo que no es de la reserva sigue al asistente', async () => {
        expect(await say('¿tienen sushi?')).toBeNull();
      });
    });

    it('un «ok» a la confirmación no cuenta como asistencia', async () => {
      await turnOn('reserva_respuestas');
      await say('hola');
      const r = await reserve(48);
      expect(await say('ok')).toBeNull();
      expect(r.attendanceConfirmedAt).toBeUndefined();
    });

    it('avisa del cambio y de la cancelación que hace el equipo', async () => {
      await say('hola');
      await turnOn('reserva_cambiada');
      await turnOn('reserva_cancelada');
      const r = await reserve(48);
      const same = {
        dateLocal: r.dateLocal,
        timeLocal: r.timeLocal,
        partySize: 2,
        customerName: r.customerName,
        customerPhone: r.customerPhone,
        tableId: r.tableId,
      };
      sent = [];
      await send('patch', `/reservations/${r.id}`, { ...same, notes: 'Ventana' }).expect(200);
      await new Promise((done) => setTimeout(done, 50));
      expect(sent).toHaveLength(0);
      await send('patch', `/reservations/${r.id}`, { ...same, partySize: 3 }).expect(200);
      await vi.waitFor(() => expect(texts().at(-1)).toContain('cambió'));
      await send('patch', `/reservations/${r.id}/status`, { action: 'cancelada' }).expect(200);
      await vi.waitFor(() => expect(texts().at(-1)).toContain('cancelada'));
      expect(sent).toHaveLength(2);
    });

    it('al cancelar crea la tarea si hay lista de espera ese día', async () => {
      await turnOn('lista_espera');
      const r = await reserve(48);
      const waiting = await reserve(48, { customerName: 'Beto', customerPhone: '6690000001' });
      waiting.status = 'lista_espera';
      waiting.dateLocal = r.dateLocal;
      await send('patch', `/reservations/${r.id}/status`, { action: 'cancelada' }).expect(200);
      const [task] = db().tasksByBranch![BRANCH_ID]!;
      expect(task).toMatchObject({ origin: 'automatica', reservationId: r.id });
      expect(task!.notes).toContain('Beto');
    });

    it('una queja crea una sola tarea al día', async () => {
      await turnOn('queja_tarea');
      await say('llegó fría la comida');
      const handOff = { reason: 'Queja', complaint: true, summary: 'Comida fría' };
      engine().complaint(conversation()!, handOff);
      engine().complaint(conversation()!, handOff);
      expect(db().tasksByBranch![BRANCH_ID]).toHaveLength(1);
      expect(db().tasksByBranch![BRANCH_ID]![0]).toMatchObject({ urgent: true });
    });

    describe('Promociones', () => {
      const birthdayToday = () => localClock(new Date(), timezone()).date.slice(5);
      beforeEach(async () => {
        await anyHour();
        await turnOn('cumpleanos', { templateName: 'cumple' });
      });

      it('solo a quien aceptó, una vez al año', async () => {
        await saveCustomer({ birthday: birthdayToday(), consentWhatsapp: true });
        await saveCustomer({ name: 'Sin permiso', phone: '6690000002', birthday: birthdayToday() });
        await engine().sweep();
        await engine().sweep();
        expect(sent).toHaveLength(1);
        expect(sent[0]!.body.to).toContain(PHONE);
      });

      it('una marca antigua sin registro no cuenta como permiso', async () => {
        const { id } = await saveCustomer({ birthday: birthdayToday() });
        customer(id).consentWhatsapp = true;
        await engine().sweep();
        expect(sent).toHaveLength(0);
      });

      it('respeta el máximo por día y el descanso entre promociones', async () => {
        await anyHour({ promosPerDay: 1 });
        const { id } = await saveCustomer({ birthday: birthdayToday(), consentWhatsapp: true });
        await saveCustomer({
          name: 'Beto',
          phone: '6690000003',
          birthday: birthdayToday(),
          consentWhatsapp: true,
        });
        await engine().sweep();
        await engine().sweep();
        expect(sent).toHaveLength(1);
        await anyHour({ promosPerDay: 50 });
        await engine().sweep();
        expect(sent).toHaveLength(2);
        customer(id).lastPurchaseAt = new Date(Date.now() - 60 * DAY).toISOString();
        await turnOn('cliente_sin_volver', { templateName: 'vuelve' });
        await engine().sweep();
        expect(sent).toHaveLength(2);
      });

      it('BAJA detiene las promociones, aun con retraso o con una persona atendiendo', async () => {
        const { id } = await saveCustomer({ birthday: birthdayToday(), consentWhatsapp: true });
        await say('hola');
        conversation()!.botPaused = true;
        expect(await say('BAJA', true)).toContain('ya no te mandaremos promociones');
        expect(customer(id).unsubscribed).toBe(true);
        conversation()!.botPaused = false;
        await engine().sweep();
        expect(sent).toHaveLength(0);
      });

      it('invita una sola vez a quien no ha vuelto', async () => {
        const { id } = await saveCustomer({ consentWhatsapp: true });
        customer(id).lastPurchaseAt = new Date(Date.now() - 40 * DAY).toISOString();
        await turnOn('cliente_sin_volver', { templateName: 'vuelve' });
        await engine().sweep();
        for (const run of db().automationRunsByOrg![org()]!) {
          run.at = new Date(Date.now() - 20 * DAY).toISOString();
        }
        await engine().sweep();
        expect(sent).toHaveLength(1);
      });
    });
  });
});
