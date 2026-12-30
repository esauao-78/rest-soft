import { BadRequestException } from '@nestjs/common';
import { isIsoDate } from '@mesa-norte/contracts';

export const plain = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Encuentra por nombre lo que pidió la persona; si hay duda, el error lleva las opciones */
export function pick<T>(list: readonly T[], wanted: string, nameOf: (item: T) => string, what: string): T {
  const name = plain(wanted);
  const exact = list.filter((item) => plain(nameOf(item)) === name);
  if (exact.length === 1) return exact[0]!;
  const near = exact.length > 1 ? exact : list.filter((item) => name && plain(nameOf(item)).includes(name));
  if (near.length === 1) return near[0]!;
  const options = (near.length > 0 ? near : list).slice(0, 25).map(nameOf).join(', ');
  throw new BadRequestException(
    near.length > 1
      ? `Hay más de un resultado para ${what} «${wanted}»: ${options}. Pregunta cuál es.`
      : `No existe ${what} «${wanted}». Opciones: ${options || 'ninguna todavía'}.`,
  );
}

/** Datos que mandó la IA para una acción: se leen con cuidado, como los de cualquier formulario */
export class ActionInput {
  constructor(private readonly raw: Record<string, unknown>) {}

  static parse(json: string): ActionInput {
    let value: unknown;
    try {
      value = JSON.parse(json);
    } catch {
      value = null;
    }
    return ActionInput.of(value);
  }

  static of(value: unknown): ActionInput {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new BadRequestException('«datos» debe ser un objeto JSON válido.');
    }
    return new ActionInput(value as Record<string, unknown>);
  }

  has(key: string): boolean {
    return this.raw[key] !== undefined && this.raw[key] !== null && this.raw[key] !== '';
  }

  optional(key: string, max = 200): string | undefined {
    if (!this.has(key)) return undefined;
    const value = this.raw[key];
    if (typeof value !== 'string' && typeof value !== 'number') {
      throw new BadRequestException(`«${key}» debe ser un texto.`);
    }
    const text = String(value).trim();
    if (text.length > max) throw new BadRequestException(`«${key}» admite hasta ${max} letras.`);
    return text || undefined;
  }

  text(key: string, max = 200): string {
    const value = this.optional(key, max);
    if (!value) throw new BadRequestException(`Falta «${key}». Pregúntalo si no lo han dicho.`);
    return value;
  }

  number(key: string, min: number, max: number): number | undefined {
    if (!this.has(key)) return undefined;
    const value = Number(this.raw[key]);
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new BadRequestException(`«${key}» debe ser un número de ${min} a ${max}.`);
    }
    return value;
  }

  whole(key: string, min: number, max: number): number | undefined {
    const value = this.number(key, min, max);
    if (value !== undefined && !Number.isInteger(value)) {
      throw new BadRequestException(`«${key}» debe ser un número entero.`);
    }
    return value;
  }

  /** Pesos con hasta dos decimales, en centavos */
  cents(key: string): number | undefined {
    const pesos = this.number(key, 0, 1_000_000);
    return pesos === undefined ? undefined : Math.round(pesos * 100);
  }

  flag(key: string): boolean | undefined {
    if (!this.has(key)) return undefined;
    if (typeof this.raw[key] !== 'boolean') {
      throw new BadRequestException(`«${key}» debe ser true o false.`);
    }
    return this.raw[key];
  }

  date(key: string): string | undefined {
    const value = this.optional(key, 10);
    if (value !== undefined && !isIsoDate(value)) {
      throw new BadRequestException(`«${key}» debe ser una fecha AAAA-MM-DD.`);
    }
    return value;
  }

  time(key: string): string | undefined {
    const value = this.optional(key, 5);
    if (value !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
      throw new BadRequestException(`«${key}» debe ser una hora HH:MM de 24 horas.`);
    }
    return value;
  }

  oneOf<T extends string>(key: string, options: readonly T[]): T | undefined {
    const value = this.optional(key, 60);
    if (value === undefined) return undefined;
    const found = options.find((o) => o === value);
    if (!found) throw new BadRequestException(`«${key}» debe ser uno de: ${options.join(', ')}.`);
    return found;
  }

  list(key: string, max = 50): string[] {
    if (!this.has(key)) return [];
    const value = this.raw[key];
    if (!Array.isArray(value) || value.length > max) {
      throw new BadRequestException(`«${key}» debe ser una lista de hasta ${max} elementos.`);
    }
    return value.map((v) => String(v).trim()).filter(Boolean);
  }

  child(key: string): ActionInput | undefined {
    return this.has(key) ? ActionInput.of(this.raw[key]) : undefined;
  }

  children(key: string, max = 30): ActionInput[] {
    if (!this.has(key)) return [];
    const value = this.raw[key];
    if (!Array.isArray(value) || value.length > max) {
      throw new BadRequestException(`«${key}» debe ser una lista de hasta ${max} elementos.`);
    }
    return value.map((v) => ActionInput.of(v));
  }
}
