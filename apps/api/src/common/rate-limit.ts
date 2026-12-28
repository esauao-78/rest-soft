/** Cuenta usos recientes en memoria; se reinicia con el servidor */
export class RateLimit {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly windowMs: number) {}

  /** false si ya llegó al máximo del periodo */
  allow(key: string, max: number): boolean {
    const now = Date.now();
    if (this.hits.size > 5000) {
      for (const [k, at] of this.hits) {
        if (now - (at.at(-1) ?? 0) > this.windowMs) this.hits.delete(k);
      }
    }
    const recent = (this.hits.get(key) ?? []).filter((at) => now - at < this.windowMs);
    const allowed = recent.length < max;
    if (allowed) recent.push(now);
    this.hits.set(key, recent);
    return allowed;
  }
}
