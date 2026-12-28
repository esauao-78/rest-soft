'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Download, ExternalLink } from 'lucide-react';
import { BUTTON, FormDialog, INPUT } from '@/components/suite/kit';
import { esc, printHtml } from '@/lib/print-order';

const PRINT_STYLE = `
  @page { size: A5; margin: 12mm }
  body { font: 16px/1.4 Arial, sans-serif; color: #000; text-align: center; margin: 0 }
  h1 { font-size: 30px; margin: 6mm 0 2mm } h2 { font-size: 18px; margin: 0; font-weight: 400 }
  svg { width: 88mm; height: 88mm; margin: 6mm auto; display: block } p { font-size: 18px; margin: 0 }
`;

/** QR listo para imprimir y poner en las mesas, la cuenta o la puerta */
export function QrDialog({
  title,
  url,
  businessName,
  onClose,
}: {
  title: string;
  url: string;
  businessName: string;
  onClose: () => void;
}) {
  const [image, setImage] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(url, { width: 720, margin: 2, errorCorrectionLevel: 'M' })
      .then((data) => active && setImage(data))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [url]);

  const print = async () => {
    const svg = await QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
    printHtml(
      `<h2>${esc(businessName)}</h2><h1>${esc(title)}</h1>${svg}<p>Escanea con la cámara de tu celular</p>`,
      PRINT_STYLE,
      title,
    );
  };

  return (
    <FormDialog
      title="Enlace y código QR"
      submitLabel="Imprimir QR"
      dismissLabel="Cerrar"
      onSubmit={print}
      onClose={onClose}
    >
      <p className="text-center text-sm font-semibold">{title}</p>
      {image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt={`Código QR de ${title}`} className="mx-auto h-56 w-56" />
      )}
      <input
        readOnly
        value={url}
        aria-label="Enlace"
        onFocus={(e) => e.target.select()}
        className={INPUT}
      />
      <div className="grid gap-2 sm:grid-cols-3">
        <button
          type="button"
          onClick={() =>
            void navigator.clipboard.writeText(url).then(
              () => setCopied(true),
              () => undefined,
            )
          }
          className={BUTTON.plain}
        >
          <Copy className="h-4 w-4" aria-hidden="true" />
          <span aria-live="polite">{copied ? 'Copiado' : 'Copiar'}</span>
        </button>
        <a href={image || undefined} download="codigo-qr.png" className={BUTTON.plain}>
          <Download className="h-4 w-4" aria-hidden="true" />
          Imagen
        </a>
        <a href={url} target="_blank" rel="noreferrer" className={BUTTON.plain}>
          <ExternalLink className="h-4 w-4" aria-hidden="true" />
          Abrir
        </a>
      </div>
    </FormDialog>
  );
}
