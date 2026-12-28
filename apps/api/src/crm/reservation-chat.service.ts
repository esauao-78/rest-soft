import { ConflictException, HttpException, Inject, Injectable } from '@nestjs/common';
import {
  storeOpenState,
  type ReservationRecord,
  type WhatsAppBotConfig,
  type WhatsAppConversation,
} from '@mesa-norte/contracts';
import type { InterceptedReply } from '../ai/ai-whatsapp.service';
import { localClock, wallMs } from '../common/local-clock';
import { spokenDate } from '../notifications/whatsapp-sender.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { AutomationsService } from './automations.service';
import { CrmService } from './crm.service';
import { phoneKey } from './customer-insights.service';
import { isNo, isOptOut, isYes, readIntent, readWhen, type WhenRead } from './reservation-text';

const PENDING_MS = 6 * 3_600_000;
const MAX_TRIES = 2;
const MAX_AHEAD_MS = 365 * 86_400_000;
const EXAMPLE = 'Por ejemplo: «viernes a las 8 pm» o «15 de enero, 20:30, 4 personas».';
const KEPT = 'Listo, tu reserva queda como estaba.';
const HAND_OFF = 'Te comunico con una persona del equipo para ayudarte con tu reserva.';

const people = (count: number) => `${count} ${count === 1 ? 'persona' : 'personas'}`;
const when = (r: ReservationRecord) => `${spokenDate(r.dateLocal)} a las ${r.timeLocal}`;

/** El cliente confirma, cambia o cancela su reserva por WhatsApp, y se da de baja de promociones */
@Injectable()
export class ReservationChatService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(CrmService) private readonly crm: CrmService,
    @Inject(AutomationsService) private readonly automations: AutomationsService,
  ) {}

  /** Respuesta que toca, o null si el mensaje no es de esto y lo atiende el asistente */
  reply(
    cfg: WhatsAppBotConfig,
    conv: WhatsAppConversation,
    text: string,
    /** Llegó con retraso: solo se atiende la baja, que siempre se respeta */
    late = false,
  ): InterceptedReply | null {
    if (isOptOut(text)) {
      this.crm.unsubscribeByPhone(cfg.organizationId, conv.customerPhone);
      return {
        text: 'Listo, ya no te mandaremos promociones. Si tienes una reserva, te seguiremos avisando de ella.',
      };
    }
    if (late || conv.botPaused) return null;
    if (!this.automations.isOn(cfg.organizationId, cfg.branchId, 'reserva_respuestas')) return null;
    const branch = this.store.findBranchScoped(cfg.organizationId, cfg.branchId);
    if (!branch) return null;
    const clock = localClock(new Date(), branch.timezone);
    const upcoming = this.upcoming(cfg, conv, `${clock.date}${clock.time}`);

    const pending = conv.reservationChat;
    conv.reservationChat = null;
    if (pending && Date.now() - Date.parse(pending.at) < PENDING_MS) {
      const reservation = upcoming.find((r) => r.id === pending.reservationId);
      if (reservation) return this.follow(conv, reservation, pending, text, clock);
    }
    if (upcoming.length === 0) return null;

    const lastSent = conv.messages.filter((m) => m.direction === 'outbound').at(-1);
    const [, about, askedId] = /^auto:(reserva_\w+):(.+)$/.exec(lastSent?.eventId ?? '') ?? [];
    const asked = upcoming.find((r) => r.id === askedId);
    const intent = readIntent(text, asked !== undefined);
    if (!intent) return null;
    const reservation = asked ?? (upcoming.length === 1 ? upcoming[0] : undefined);
    if (!reservation) {
      return {
        text: `Tienes ${upcoming.length} reservas con nosotros. ${HAND_OFF}`,
        handOff: 'Derivado a personal (tiene varias reservas)',
      };
    }
    if (intent.action === 'confirmar') {
      // Un «ok» al reservar es cortesía; la asistencia se confirma con el recordatorio
      return about === 'reserva_recordatorio' ? this.confirmAttendance(reservation) : null;
    }
    if (intent.action === 'cancelar') {
      if (intent.clear) return this.cancel(reservation);
      this.wait(conv, reservation, 'cancelar');
      return { text: `¿Cancelo tu reserva del ${when(reservation)}? Responde SÍ o NO.` };
    }
    // «¿la pueden mover a las 9?» ya trae la hora nueva
    const wanted = intent.clear ? null : this.read(text, reservation, clock.date);
    if (wanted) return this.propose(conv, reservation, wanted, clock);
    return this.askWhen(
      conv,
      reservation,
      0,
      `Claro. ¿Para qué día y hora quieres tu reserva del ${when(reservation)}? ${EXAMPLE}`,
    );
  }

  private upcoming(cfg: WhatsAppBotConfig, conv: WhatsAppConversation, now: string) {
    const phone = phoneKey(conv.customerPhone);
    if (!phone) return [];
    return (this.store.getRawDatabase().reservationsByBranch[cfg.branchId] ?? [])
      .filter(
        (r) =>
          r.organizationId === cfg.organizationId &&
          (r.status === 'confirmada' || r.status === 'lista_espera') &&
          phoneKey(r.customerPhone) === phone &&
          `${r.dateLocal}${r.timeLocal}` > now,
      )
      .sort((a, b) => `${a.dateLocal}${a.timeLocal}`.localeCompare(`${b.dateLocal}${b.timeLocal}`));
  }

  private read(text: string, r: ReservationRecord, today: string): WhenRead | null {
    return readWhen(text, today, { date: r.dateLocal, time: r.timeLocal, people: r.partySize });
  }

  private wait(
    conv: WhatsAppConversation,
    r: ReservationRecord,
    step: 'fecha' | 'confirmar' | 'cancelar',
    tries = 0,
    proposal?: WhenRead,
  ): void {
    conv.reservationChat = {
      reservationId: r.id,
      step,
      tries,
      ...(proposal ? { proposal } : {}),
      at: new Date().toISOString(),
    };
  }

  private askWhen(
    conv: WhatsAppConversation,
    r: ReservationRecord,
    tries: number,
    text: string,
  ): InterceptedReply {
    if (tries >= MAX_TRIES) {
      return { text: HAND_OFF, handOff: 'Derivado a personal (quiere cambiar su reserva)' };
    }
    this.wait(conv, r, 'fecha', tries);
    return { text };
  }

  private follow(
    conv: WhatsAppConversation,
    r: ReservationRecord,
    pending: NonNullable<WhatsAppConversation['reservationChat']>,
    text: string,
    clock: { date: string; time: string },
  ): InterceptedReply | null {
    if (pending.step === 'cancelar') {
      if (isYes(text)) return this.cancel(r);
      return isNo(text) ? { text: KEPT } : null;
    }
    if (pending.step === 'confirmar' && pending.proposal && isYes(text)) {
      return this.move(conv, r, pending.proposal);
    }
    const intent = readIntent(text, true);
    if (intent?.action === 'cancelar') {
      if (intent.clear) return this.cancel(r);
      this.wait(conv, r, 'cancelar');
      return { text: `¿Cancelo tu reserva del ${when(r)}? Responde SÍ o NO.` };
    }
    const wanted = this.read(text, r, clock.date);
    if (wanted) return this.propose(conv, r, wanted, clock, pending.tries);
    if (isNo(text)) {
      return pending.step === 'confirmar'
        ? this.askWhen(conv, r, pending.tries, `¿Qué día y hora prefieres? ${EXAMPLE}`)
        : { text: KEPT };
    }
    return this.askWhen(
      conv,
      r,
      pending.tries + 1,
      `No entendí la fecha. Escríbeme el día y la hora. ${EXAMPLE} O responde NO para dejarla igual.`,
    );
  }

  private propose(
    conv: WhatsAppConversation,
    r: ReservationRecord,
    wanted: WhenRead,
    clock: { date: string; time: string },
    tries = 0,
  ): InterceptedReply {
    const now = wallMs(clock.date, clock.time);
    const at = wallMs(wanted.date, wanted.time);
    if (at <= now || at - now > MAX_AHEAD_MS) {
      return this.askWhen(conv, r, tries + 1, `Esa fecha no se puede reservar. ${EXAMPLE}`);
    }
    if (wanted.people < 1 || wanted.people > 30) {
      return { text: HAND_OFF, handOff: 'Derivado a personal (reserva de grupo grande)' };
    }
    const spoken = `${spokenDate(wanted.date)} a las ${wanted.time}, ${people(wanted.people)}`;
    const hours = this.store.getRawDatabase().storefrontByBranch[r.branchId]?.listing?.hours;
    // La hora ya es la local de la sucursal: se compara sin convertirla
    if (hours && !storeOpenState({ paused: false, hours }, 'UTC', new Date(at)).open) {
      return this.askWhen(
        conv,
        r,
        tries + 1,
        `El ${spokenDate(wanted.date)} a las ${wanted.time} está cerrado. ¿Qué otro día u hora te queda?`,
      );
    }
    if (!this.table(r, wanted)) {
      return this.askWhen(
        conv,
        r,
        tries + 1,
        `No tengo mesa para el ${spoken}. ¿Qué otro día u hora te queda?`,
      );
    }
    this.wait(conv, r, 'confirmar', tries, wanted);
    return { text: `¿Cambio tu reserva al ${spoken}? Responde SÍ o NO.` };
  }

  private table(r: ReservationRecord, wanted: WhenRead) {
    return this.crm.tableToMove(r.branchId, r, {
      dateLocal: wanted.date,
      timeLocal: wanted.time,
      partySize: wanted.people,
    });
  }

  private actor(r: ReservationRecord) {
    return { userId: 'whatsapp', fullName: `${r.customerName} (por WhatsApp)` };
  }

  private move(
    conv: WhatsAppConversation,
    r: ReservationRecord,
    wanted: WhenRead,
  ): InterceptedReply {
    const table = this.table(r, wanted);
    try {
      if (!table) throw new ConflictException();
      this.crm.updateReservation(
        r.organizationId,
        r.branchId,
        r.id,
        {
          dateLocal: wanted.date,
          timeLocal: wanted.time,
          partySize: wanted.people,
          durationMinutes: r.durationMinutes,
          areaId: table.areaId,
          tableId: table.id,
          customerName: r.customerName,
          customerPhone: r.customerPhone,
          notes: r.notes,
        },
        this.actor(r),
      );
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      return this.askWhen(conv, r, 0, 'Esa mesa se acaba de ocupar. ¿Qué otro día u hora te queda?');
    }
    return { text: `¡Listo! Tu reserva quedó para el ${when(r)}, ${people(r.partySize)}. ¡Te esperamos!` };
  }

  private cancel(r: ReservationRecord): InterceptedReply {
    this.crm.updateReservationStatus(r.organizationId, r.branchId, r.id, 'cancelada', this.actor(r));
    void this.automations.reservationCancelled(r, true);
    return {
      text: `Tu reserva del ${when(r)} quedó cancelada. Gracias por avisar; cuando quieras volver, escríbenos.`,
    };
  }

  private confirmAttendance(r: ReservationRecord): InterceptedReply {
    r.attendanceConfirmedAt = new Date().toISOString();
    this.store.persistAndAudit({
      organizationId: r.organizationId,
      branchId: r.branchId,
      actorUserId: 'whatsapp',
      actorName: r.customerName,
      action: 'crm.reservation_attendance_confirmed',
      targetType: 'reservation',
      targetId: r.id,
      reason: `${r.customerName} confirmó su asistencia por WhatsApp`,
    });
    return { text: `¡Gracias! Te esperamos el ${when(r)}.` };
  }
}
