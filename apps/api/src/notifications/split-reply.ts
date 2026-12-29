/** Hasta aquí un mensaje se lee bien en una sola burbuja */
const COMFORTABLE = 280;
const MAX_PARTS = 3;

interface Piece {
  text: string;
  /** Separación con el trozo anterior si quedan en la misma burbuja */
  glue: string;
}

/** Corta donde una persona haría pausa: párrafos, luego renglones y al final oraciones */
function pieces(text: string, target: number): Piece[] {
  const cut = (value: string, glue: string, first: string, by: RegExp): Piece[] =>
    value
      .split(by)
      .filter((part) => part.trim())
      .map((part, index) => ({ text: part, glue: index === 0 ? first : glue }));

  return cut(text, '\n\n', '', /\n\s*\n/).flatMap((paragraph) => {
    if (paragraph.text.length <= target * 1.3) return [paragraph];
    if (paragraph.text.includes('\n')) return cut(paragraph.text, '\n', paragraph.glue, /\n/);
    // La palabra antes del punto debe ser larga: así no se corta en «Av.» ni en «Blvd.»
    return cut(
      paragraph.text,
      ' ',
      paragraph.glue,
      /(?<=[\p{L}\d)»]{5,}[.…]|[!?])\s+(?=[\p{Lu}¿¡])/u,
    );
  });
}

/** Divide una respuesta larga en dos o tres mensajes de tamaño parecido */
export function splitReply(text: string): string[] {
  const clean = text.trim();
  if (clean.length <= COMFORTABLE) return [clean];
  const count = Math.min(MAX_PARTS, Math.ceil(clean.length / COMFORTABLE));
  const target = clean.length / count;
  const parts: string[] = [''];
  for (const { text: piece, glue } of pieces(clean, target)) {
    const current = parts.at(-1)!;
    const fits = current.length + piece.length / 2 <= target;
    if (!current || fits || parts.length === count) {
      parts[parts.length - 1] = current ? `${current}${glue}${piece}` : piece;
    } else parts.push(piece);
  }
  return parts.map((part) => part.trim());
}
