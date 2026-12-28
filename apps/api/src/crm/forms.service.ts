import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  averageRating,
  DEFAULT_FORM_THANKS,
  FORM_CONTACT_LABELS,
  FORM_KIND_LABELS,
  FORM_QUESTION_LABELS,
  isGoogleReviewUrl,
  type ConsentRecord,
  type CustomerRecord,
  type FormAnswer,
  type FormQuestion,
  type FormRecord,
  type FormResponse,
  type FormsState,
  type FormSubmitted,
  type PublicForm,
  type SaveFormInput,
  type SubmitFormInput,
} from '@mesa-norte/contracts';
import { randomBytes, randomUUID } from 'node:crypto';
import { OwnerAssistantService } from '../ai/owner-assistant.service';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { AutomationsService } from './automations.service';
import { CrmService } from './crm.service';
import { phoneKey } from './customer-insights.service';
import { googleReviewUrl } from './google-review';

const MAX_FORMS = 50;
const MAX_QUESTIONS = 20;
const MAX_OPTIONS = 12;
/** Al llegar al tope se olvidan las más viejas */
const MAX_RESPONSES = 5000;
const WINDOW_MS = 10 * 60_000;
/** Los clientes del local comparten la red, así que el límite por conexión es holgado */
const MAX_PER_CONNECTION = 30;
const MAX_PER_FORM = 200;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PUBLIC_ACTOR = { userId: 'public-form', fullName: 'Formulario público' };

interface Actor {
  userId: string;
  fullName: string;
}

const text = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

function realDate(value: string): boolean {
  const at = new Date(`${value}T12:00:00Z`);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(at.getTime()) &&
    at.toISOString().slice(0, 10) === value
  );
}

/** Formularios, encuestas y cuestionarios con enlace público */
@Injectable()
export class FormsService {
  private readonly hits = new Map<string, number[]>();

  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
    @Inject(CrmService) private readonly crm: CrmService,
    @Inject(AutomationsService) private readonly automations: AutomationsService,
    @Inject(OwnerAssistantService) private readonly owner: OwnerAssistantService,
  ) {}

  private forms(branchId: string): FormRecord[] {
    return ((this.store.getRawDatabase().formsByBranch ??= {})[branchId] ??= []);
  }

  private answersOf(branchId: string, formId: string): FormResponse[] {
    return (this.store.getRawDatabase().formResponsesByBranch?.[branchId] ?? []).filter(
      (r) => r.formId === formId,
    );
  }

  private find(organizationId: string, branchId: string, id: string): FormRecord {
    const form = this.forms(branchId).find(
      (f) => f.id === id && f.organizationId === organizationId,
    );
    if (!form) throw new NotFoundException('Este formulario ya no existe.');
    return form;
  }

  // ---------- Administración ----------

  state(organizationId: string, branchId: string): FormsState {
    return {
      forms: this.forms(branchId)
        .filter((f) => f.organizationId === organizationId)
        .map((form) => {
          const responses = this.answersOf(branchId, form.id);
          return {
            ...form,
            responses: responses.length,
            averageRating: averageRating(responses),
            lastResponseAt: responses[0]?.at ?? null,
          };
        }),
      googleReviewUrl: googleReviewUrl(this.store.getRawDatabase(), organizationId, branchId),
    };
  }

  save(
    organizationId: string,
    branchId: string,
    id: string | null,
    input: SaveFormInput,
    actor: Actor,
  ): { form: FormRecord } {
    const existing = id ? this.find(organizationId, branchId, id) : null;
    if (!existing && this.forms(branchId).length >= MAX_FORMS) {
      throw new BadRequestException(`Puedes tener hasta ${MAX_FORMS}. Elimina alguno que ya no uses.`);
    }
    const kind = existing?.kind ?? input.kind ?? 'encuesta';
    if (!Object.hasOwn(FORM_KIND_LABELS, kind)) throw new BadRequestException('Elige qué quieres crear.');
    const title = input.title === undefined ? (existing?.title ?? '') : text(input.title, 120);
    if (title.length < 3) throw new BadRequestException('Escribe un título de al menos 3 letras.');
    const contact = input.contact ?? existing?.contact ?? 'opcional';
    if (!Object.hasOwn(FORM_CONTACT_LABELS, contact)) {
      throw new BadRequestException('Elige si se piden los datos del cliente.');
    }
    const alertAt = Number(input.alertAt ?? existing?.alertAt ?? 3);
    if (!Number.isInteger(alertAt) || alertAt < 0 || alertAt > 4) {
      throw new BadRequestException('El aviso va de 1 a 4 estrellas.');
    }
    const now = new Date().toISOString();
    const form: FormRecord = {
      id: existing?.id ?? `form-${randomUUID()}`,
      organizationId,
      branchId,
      slug: existing?.slug ?? randomBytes(9).toString('base64url'),
      kind,
      title,
      intro: input.intro === undefined ? (existing?.intro ?? '') : text(input.intro, 500),
      thanks:
        (input.thanks === undefined ? existing?.thanks : text(input.thanks, 300)) ||
        DEFAULT_FORM_THANKS,
      questions:
        input.questions === undefined && existing
          ? existing.questions
          : this.readQuestions(kind, input.questions, existing?.questions ?? []),
      contact,
      askPromos: contact !== 'no' && Boolean(input.askPromos ?? existing?.askPromos ?? false),
      showReview: Boolean(input.showReview ?? existing?.showReview ?? false),
      alertAt,
      active: Boolean(input.active ?? existing?.active ?? true),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    if (form.questions.length === 0 && form.contact === 'no') {
      throw new BadRequestException('Agrega al menos una pregunta.');
    }
    if (existing) Object.assign(existing, form);
    else this.forms(branchId).unshift(form);
    this.audit(form, actor, existing ? 'form.updated' : 'form.created', `${FORM_KIND_LABELS[kind]}: ${title}`);
    return { form: existing ?? form };
  }

  private readQuestions(
    kind: FormRecord['kind'],
    input: unknown,
    saved: FormQuestion[],
  ): FormQuestion[] {
    if (!Array.isArray(input)) throw new BadRequestException('Agrega al menos una pregunta.');
    if (input.length > MAX_QUESTIONS) {
      throw new BadRequestException(`Usa hasta ${MAX_QUESTIONS} preguntas.`);
    }
    const used = new Set<string>();
    return input.map((raw: Partial<FormQuestion> | null, index) => {
      const where = `Pregunta ${index + 1}`;
      const label = text(raw?.label, 200);
      if (!label) throw new BadRequestException(`${where}: escribe la pregunta.`);
      const type = raw?.kind;
      if (!type || !Object.hasOwn(FORM_QUESTION_LABELS, type)) {
        throw new BadRequestException(`${where}: elige cómo se contesta.`);
      }
      if (kind === 'cuestionario' && type !== 'opcion') {
        throw new BadRequestException(`${where}: en un cuestionario se elige una opción.`);
      }
      let options: string[] = [];
      let correct: number | null = null;
      if (type === 'opcion' || type === 'opciones') {
        const all = (Array.isArray(raw?.options) ? raw.options : []).map((o) => text(o, 120));
        options = all.filter(Boolean);
        if (options.length < 2 || options.length > MAX_OPTIONS) {
          throw new BadRequestException(`${where}: escribe entre 2 y ${MAX_OPTIONS} opciones.`);
        }
        if (new Set(options).size !== options.length) {
          throw new BadRequestException(`${where}: hay opciones repetidas.`);
        }
        if (kind === 'cuestionario') {
          const right = typeof raw?.correct === 'number' ? all[raw.correct] : undefined;
          if (!right) throw new BadRequestException(`${where}: marca la respuesta correcta.`);
          correct = options.indexOf(right);
        }
      }
      // Si cambia la forma de contestar, las respuestas anteriores ya no se pueden sumar con las nuevas
      const same = saved.find((q) => q.id === raw?.id && q.kind === type && !used.has(q.id));
      const id = same?.id ?? `q-${randomUUID().slice(0, 8)}`;
      used.add(id);
      return { id, kind: type, label, required: raw?.required !== false, options, correct };
    });
  }

  remove(organizationId: string, branchId: string, id: string, actor: Actor): { ok: true } {
    const form = this.find(organizationId, branchId, id);
    const db = this.store.getRawDatabase();
    const count = this.answersOf(branchId, id).length;
    db.formsByBranch![branchId] = this.forms(branchId).filter((f) => f !== form);
    if (db.formResponsesByBranch?.[branchId]) {
      db.formResponsesByBranch[branchId] = db.formResponsesByBranch[branchId].filter(
        (r) => r.formId !== id,
      );
    }
    this.audit(form, actor, 'form.deleted', `Eliminó «${form.title}» con ${count} respuestas`);
    return { ok: true };
  }

  responses(
    organizationId: string,
    branchId: string,
    id: string,
  ): { form: FormRecord; responses: FormResponse[] } {
    const form = this.find(organizationId, branchId, id);
    return { form, responses: this.answersOf(branchId, id) };
  }

  removeResponse(
    organizationId: string,
    branchId: string,
    id: string,
    responseId: string,
    actor: Actor,
  ): { ok: true } {
    const form = this.find(organizationId, branchId, id);
    const list = this.store.getRawDatabase().formResponsesByBranch?.[branchId] ?? [];
    const index = list.findIndex((r) => r.id === responseId && r.formId === id);
    if (index < 0) throw new NotFoundException('Esta respuesta ya no existe.');
    list.splice(index, 1);
    this.audit(form, actor, 'form.response_deleted', `Eliminó una respuesta de «${form.title}»`);
    return { ok: true };
  }

  saveReviewUrl(
    organizationId: string,
    branchId: string,
    value: unknown,
    actor: Actor,
  ): FormsState {
    const url = text(value, 500);
    if (url && !isGoogleReviewUrl(url)) {
      throw new BadRequestException(
        'Pega el enlace que te da Google para pedir reseñas. Empieza con https://g.page o https://search.google.com.',
      );
    }
    (this.store.getRawDatabase().googleReviewByBranch ??= {})[branchId] = { organizationId, url };
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'google_review.updated',
      targetType: 'branch',
      targetId: branchId,
      reason: url ? 'Guardó el enlace de reseñas de Google' : 'Quitó el enlace de reseñas de Google',
    });
    return this.state(organizationId, branchId);
  }

  private audit(form: FormRecord, actor: Actor, action: string, reason: string): void {
    this.store.persistAndAudit({
      organizationId: form.organizationId,
      branchId: form.branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action,
      targetType: 'form',
      targetId: form.id,
      reason,
    });
  }

  // ---------- Enlace público ----------

  private published(slug: string): FormRecord {
    const form = Object.values(this.store.getRawDatabase().formsByBranch ?? {})
      .flat()
      .find((f) => f.slug === slug);
    if (!form?.active || !this.available(form)) {
      throw new NotFoundException('Este formulario ya no está disponible.');
    }
    return form;
  }

  private available(form: FormRecord): boolean {
    if (this.saas.isBlocked(form.organizationId)) return false;
    try {
      this.saas.assertModuleEntitled(form.organizationId, form.branchId, 'crm');
      return true;
    } catch {
      return false;
    }
  }

  publicForm(slug: string): PublicForm {
    const form = this.published(slug);
    return {
      business: this.store.findOrganizationById(form.organizationId)?.name ?? '',
      kind: form.kind,
      title: form.title,
      intro: form.intro,
      questions: form.questions.map(({ correct: _correct, ...question }) => question),
      contact: form.contact,
      askPromos: form.askPromos,
    };
  }

  submit(slug: string, input: SubmitFormInput, connection: string): FormSubmitted {
    const form = this.published(slug);
    // A un robot se le contesta como si hubiera funcionado
    if (text(input.website, 200)) return this.submitted(form, null);
    const submissionId = text(input.submissionId, 64);
    if (submissionId.length < 8) throw new BadRequestException('Recarga la página e intenta de nuevo.');
    const earlier = this.answersOf(form.branchId, form.id).find(
      (r) => r.submissionId === submissionId,
    );
    if (earlier) return this.submitted(form, earlier.score);

    const answers = this.readAnswers(form, input.answers);
    const contact = this.readContact(form, input);
    this.limit(`c:${connection}`, MAX_PER_CONNECTION);
    this.limit(`f:${form.id}`, MAX_PER_FORM);

    const stars = answers.filter((a) => a.kind === 'estrellas').map((a) => Number(a.value[0]));
    const response: FormResponse = {
      id: `resp-${randomUUID()}`,
      organizationId: form.organizationId,
      branchId: form.branchId,
      formId: form.id,
      submissionId,
      at: new Date().toISOString(),
      answers,
      rating: stars.length ? Math.min(...stars) : null,
      score:
        form.kind === 'cuestionario'
          ? {
              correct: form.questions.filter(
                (q) =>
                  q.correct !== null &&
                  answers.find((a) => a.questionId === q.id)?.value[0] === q.options[q.correct],
              ).length,
              total: form.questions.length,
            }
          : null,
      customerId: this.linkCustomer(form, contact),
      ...contact,
    };
    const all = (this.store.getRawDatabase().formResponsesByBranch ??= {});
    all[form.branchId] = [response, ...(all[form.branchId] ?? [])].slice(0, MAX_RESPONSES);
    this.audit(form, PUBLIC_ACTOR, 'form.answered', `Respuesta nueva en «${form.title}»`);

    if (response.rating !== null && response.rating <= form.alertAt) {
      this.automations.lowRating(form, response);
      void this.owner.notifyLowRating(form, response);
    }
    return this.submitted(form, response.score);
  }

  private submitted(form: FormRecord, score: FormSubmitted['score']): FormSubmitted {
    return {
      thanks: form.thanks,
      score,
      // Igual para todos: Google prohíbe pedir reseñas solo a los clientes contentos
      googleReviewUrl: form.showReview
        ? googleReviewUrl(this.store.getRawDatabase(), form.organizationId, form.branchId) || null
        : null,
    };
  }

  private readAnswers(form: FormRecord, input: unknown): FormAnswer[] {
    const given = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    return form.questions.flatMap((q) => {
      const raw = Object.hasOwn(given, q.id) ? given[q.id] : [];
      const all = (Array.isArray(raw) ? raw : [raw]).map((v) => text(v, 1000)).filter(Boolean);
      const value = q.kind === 'opciones' ? [...new Set(all)] : all.slice(0, 1);
      if (value.length === 0) {
        if (q.required) throw new BadRequestException(`Falta contestar: ${q.label}`);
        return [];
      }
      const valid =
        q.kind === 'estrellas'
          ? /^[1-5]$/.test(value[0]!)
          : q.kind === 'fecha'
            ? realDate(value[0]!)
            : q.kind === 'texto' || value.every((v) => q.options.includes(v));
      if (!valid) {
        throw new BadRequestException(`Revisa tu respuesta: ${q.label}. Si no aparece bien, recarga la página.`);
      }
      return [{ questionId: q.id, label: q.label, kind: q.kind, value }];
    });
  }

  private readContact(form: FormRecord, input: SubmitFormInput) {
    if (form.contact === 'no') return { name: '', phone: '', email: '', acceptsPromos: false };
    const name = text(input.name, 80);
    const phone = text(input.phone, 30);
    const email = text(input.email, 120).toLowerCase();
    const acceptsPromos = form.askPromos && input.acceptsPromos === true;
    if ((form.contact === 'obligatorio' || acceptsPromos) && (name.length < 2 || !phone)) {
      throw new BadRequestException(
        acceptsPromos && form.contact !== 'obligatorio'
          ? 'Para recibir promociones escribe tu nombre y teléfono.'
          : 'Escribe tu nombre y teléfono.',
      );
    }
    if (phone && !phoneKey(phone)) {
      throw new BadRequestException('Escribe tu teléfono con 10 dígitos.');
    }
    if (email && !EMAIL.test(email)) throw new BadRequestException('Revisa tu correo.');
    return { name, phone, email, acceptsPromos };
  }

  /**
   * Une la respuesta con su ficha o la crea. El teléfono no está comprobado: de un cliente que ya
   * existe no se cambian sus datos ni se deshace una baja.
   */
  private linkCustomer(
    form: FormRecord,
    contact: Pick<FormResponse, 'name' | 'phone' | 'email' | 'acceptsPromos'>,
  ): string | null {
    const key = phoneKey(contact.phone);
    if (!key) return null;
    const customers = this.store.getRawDatabase().customersByOrg[form.organizationId] ?? [];
    const existing = customers.find((c) => phoneKey(c.phone) === key);
    if (existing) {
      if (contact.acceptsPromos) this.grant(existing, contact.name);
      return existing.id;
    }
    if (contact.name.length < 2) return null;
    return this.crm.upsertCustomer(
      form.organizationId,
      {
        name: contact.name,
        phone: contact.phone,
        email: contact.email,
        preferences: `Llegó por «${form.title}»`,
        ...(contact.acceptsPromos
          ? { consentWhatsapp: true, consentEmail: contact.email !== '' }
          : {}),
      },
      { userId: PUBLIC_ACTOR.userId, fullName: contact.name },
      'formulario',
    ).customer.id;
  }

  private grant(customer: CustomerRecord, by: string): void {
    if (customer.unsubscribed || customer.doNotDisturb) return;
    if (customer.consentRecords?.whatsapp?.granted) return;
    const now = new Date().toISOString();
    const record: ConsentRecord = { granted: true, at: now, source: 'formulario', by };
    customer.consentWhatsapp = true;
    customer.consentRecords = { ...customer.consentRecords, whatsapp: record };
    customer.updatedAt = now;
  }

  private limit(key: string, max: number): void {
    const now = Date.now();
    if (this.hits.size > 5000) {
      for (const [k, at] of this.hits) if (now - (at.at(-1) ?? 0) > WINDOW_MS) this.hits.delete(k);
    }
    const recent = (this.hits.get(key) ?? []).filter((at) => now - at < WINDOW_MS);
    if (recent.length >= max) {
      throw new HttpException('Hay muchas respuestas en este momento. Intenta en unos minutos.', 429);
    }
    recent.push(now);
    this.hits.set(key, recent);
  }
}
