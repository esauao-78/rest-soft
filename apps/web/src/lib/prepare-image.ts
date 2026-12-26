import { STORE_DESIGN_LIMITS, type StoreImageKind } from '@mesa-norte/contracts';

/**
 * Reduce la imagen en el teléfono antes de subirla. Volver a dibujarla también elimina
 * los datos ocultos de la foto, como la ubicación.
 */
export async function prepareImage(file: File, kind: StoreImageKind): Promise<string> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('No se pudo leer la imagen. Usa un archivo JPG, PNG o WebP.');
  }
  const logo = kind === 'logo';
  for (const maxSide of logo ? [512, 256] : [1400, 1000, 700]) {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) break;
    if (!logo) {
      context.fillStyle = '#FFFFFF';
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    // El logo conserva su fondo transparente
    const url = logo ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.82);
    const data = url.slice(url.indexOf(',') + 1);
    if ((data.length * 3) / 4 <= STORE_DESIGN_LIMITS.imageBytes) {
      bitmap.close();
      return data;
    }
  }
  throw new Error('No se pudo preparar la imagen. Prueba con otra.');
}
