import type { InventoryBaseUnit, TechnicalSheet } from '@mesa-norte/contracts';
import { esc, printHtml } from './print-order';

export const EMPTY_SHEET: TechnicalSheet = {
  prepMinutes: null,
  cookMinutes: null,
  steps: [],
  presentation: '',
  columns: [1],
  portion: '',
  equipment: '',
  storage: '',
  allergens: '',
  notes: '',
};

/** 150 g, 1.5 kg, 0.5 pza */
export function shortQuantity(baseQty: number, unit: InventoryBaseUnit): string {
  const major = unit !== 'pza' && Math.abs(baseQty) >= 1000;
  const value = (major ? baseQty / 1000 : baseQty).toLocaleString('es-MX', {
    maximumFractionDigits: 2,
  });
  return `${value} ${major ? (unit === 'g' ? 'kg' : 'L') : unit}`;
}

export interface PrintableSheet {
  productName: string;
  category: string;
  businessName: string;
  imageUrl: string | null;
  lines: Array<{ name: string; quantityBase: number; unit: InventoryBaseUnit }>;
  sheet: TechnicalSheet;
}

const STYLE = `
  @page { size: letter; margin: 15mm }
  * { box-sizing: border-box; margin: 0 }
  body { font: 14px/1.5 Arial, sans-serif; color: #162A32 }
  header { display: flex; justify-content: space-between; gap: 16px; border-bottom: 3px solid #103D40; padding-bottom: 12px }
  header img { width: 110px; height: 110px; object-fit: cover; border-radius: 8px }
  h1 { font-size: 26px; line-height: 1.2 } h2 { font-size: 16px; margin: 20px 0 8px; color: #103D40; break-after: avoid }
  table { width: 100%; border-collapse: collapse } tr { break-inside: avoid }
  th, td { padding: 6px 8px; border-bottom: 1px solid #C3CDD2; text-align: right } th:first-child, td:first-child { text-align: left }
  ol { padding-left: 24px } li { margin-bottom: 6px; break-inside: avoid } p { white-space: pre-line }
`;

export function technicalSheetHtml(data: PrintableSheet): string {
  const { sheet } = data;
  const block = (title: string, text: string) =>
    text.trim() ? `<h2>${title}</h2><p>${esc(text)}</p>` : '';
  const times = [
    sheet.prepMinutes !== null && `Preparación: <b>${sheet.prepMinutes} min</b>`,
    sheet.cookMinutes !== null && `Cocción: <b>${sheet.cookMinutes} min</b>`,
    sheet.portion.trim() && `Porción: <b>${esc(sheet.portion)}</b>`,
  ].filter(Boolean);
  return `<header><div><p>${esc(data.businessName)}</p><h1>${esc(data.productName)}</h1>
    <p>Ficha técnica · ${esc(data.category)}</p>${times.length ? `<p>${times.join(' &nbsp;·&nbsp; ')}</p>` : ''}</div>
    ${data.imageUrl ? `<img src="${esc(data.imageUrl)}" alt="">` : ''}</header>
    ${
      data.lines.length
        ? `<h2>Receta</h2><table><thead><tr><th>Ingrediente</th>${sheet.columns
            .map((n) => `<th>× ${n}</th>`)
            .join('')}</tr></thead><tbody>${data.lines
            .map(
              (l) =>
                `<tr><td>${esc(l.name)}</td>${sheet.columns
                  .map((n) => `<td>${shortQuantity(l.quantityBase * n, l.unit)}</td>`)
                  .join('')}</tr>`,
            )
            .join('')}</tbody></table>`
        : ''
    }
    ${sheet.steps.length ? `<h2>Procedimiento</h2><ol>${sheet.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
    ${block('Presentación', sheet.presentation)}
    ${block('Equipo y utensilios', sheet.equipment)}
    ${block('Conservación', sheet.storage)}
    ${block('Alérgenos', sheet.allergens)}
    ${block('Notas', sheet.notes)}`;
}

export const printTechnicalSheet = (data: PrintableSheet) =>
  printHtml(technicalSheetHtml(data), STYLE, `Ficha técnica - ${data.productName}`);
