import Link from 'next/link';
import { Facebook, Instagram, MapPin, MessageCircle, Phone, ReceiptText } from 'lucide-react';
import type { StoreContact } from '@mesa-norte/contracts';

export const DEFAULT_WHATSAPP_MESSAGE = 'Hola, vi su tienda en línea y tengo una pregunta.';

const digits = (phone: string) => phone.replace(/\D/g, '');
/** WhatsApp pide la lada del país; un número de 10 dígitos es de México */
const whatsappLink = ({ whatsapp, whatsappMessage }: StoreContact) =>
  `https://wa.me/${digits(whatsapp).length === 10 ? '52' : ''}${digits(whatsapp)}?text=${encodeURIComponent(
    whatsappMessage || DEFAULT_WHATSAPP_MESSAGE,
  )}`;
const mapLink = (address: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

const EXTERNAL = { target: '_blank', rel: 'noopener noreferrer' } as const;
const LINK = 'inline-flex min-h-[44px] items-center gap-2 hover:underline';

function InvoiceLink({ url }: { url: string }) {
  const content = (
    <>
      <ReceiptText className="h-4 w-4" aria-hidden="true" />
      Factura tu consumo
    </>
  );
  return url.startsWith('/') ? (
    <Link href={url} className={LINK}>
      {content}
    </Link>
  ) : (
    <a href={url} {...EXTERNAL} className={LINK}>
      {content}
    </a>
  );
}

function Social({ contact }: { contact: StoreContact }) {
  const networks = [
    { url: contact.facebook, name: 'Facebook', Icon: Facebook },
    { url: contact.instagram, name: 'Instagram', Icon: Instagram },
  ].filter((n) => n.url);
  return networks.map(({ url, name, Icon }) => (
    <a
      key={name}
      href={url}
      {...EXTERNAL}
      aria-label={name}
      className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-black/10"
    >
      <Icon className="h-5 w-5" aria-hidden="true" />
    </a>
  ));
}

/** Botón fijo para escribirle al restaurante; `raised` lo sube sobre la barra «Ver pedido» */
export function StoreWhatsAppButton({
  contact,
  raised,
  hiddenOnMobile,
}: {
  contact?: StoreContact;
  raised: boolean;
  hiddenOnMobile: boolean;
}) {
  if (!contact?.whatsapp) return null;
  return (
    <a
      href={whatsappLink(contact)}
      {...EXTERNAL}
      aria-label="Escribir al restaurante por WhatsApp"
      className={`fixed left-4 z-20 min-h-[52px] items-center gap-2 rounded-full bg-[#0B7A5B] px-5 text-sm font-bold text-white shadow-lg hover:bg-[#096349] lg:bottom-4 lg:flex ${
        raised ? 'bottom-20' : 'bottom-4'
      } ${hiddenOnMobile ? 'hidden' : 'flex'}`}
    >
      <MessageCircle className="h-5 w-5" aria-hidden="true" />
      WhatsApp
    </a>
  );
}

/** Franja superior: teléfono, facturación y redes */
export function StoreTopBar({
  contact,
  invoiceUrl,
}: {
  contact?: StoreContact;
  invoiceUrl?: string | null;
}) {
  if (!invoiceUrl && !contact?.phone && !contact?.facebook && !contact?.instagram) return null;
  return (
    <div className="bg-[var(--sf-primary)] text-sm font-semibold text-[var(--sf-on-primary)]">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 px-4">
        {contact?.phone && (
          <a href={`tel:${digits(contact.phone)}`} className={LINK}>
            <Phone className="h-4 w-4" aria-hidden="true" />
            {contact.phone}
          </a>
        )}
        {invoiceUrl && <InvoiceLink url={invoiceUrl} />}
        <div className="ml-auto hidden sm:flex">{contact && <Social contact={contact} />}</div>
      </div>
    </div>
  );
}

export function StoreFooter({
  title,
  schedule,
  contact,
  invoiceUrl,
  clubUrl,
  bookingUrl,
}: {
  title: string;
  schedule?: string;
  contact?: StoreContact;
  invoiceUrl?: string | null;
  clubUrl: string;
  bookingUrl: string;
}) {
  return (
    <footer className="mt-10 bg-[var(--sf-primary)] text-sm text-[var(--sf-on-primary)]">
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-8 sm:grid-cols-3">
        <div className="space-y-1">
          <h2 className="text-lg font-extrabold">{title}</h2>
          {schedule && <p>{schedule}</p>}
          <div className="-ml-3 flex">{contact && <Social contact={contact} />}</div>
        </div>
        <div className="flex flex-col items-start">
          {contact?.address && (
            <a href={mapLink(contact.address)} {...EXTERNAL} className={LINK}>
              <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
              {contact.address}
            </a>
          )}
          {contact?.phone && (
            <a href={`tel:${digits(contact.phone)}`} className={LINK}>
              <Phone className="h-4 w-4" aria-hidden="true" />
              {contact.phone}
            </a>
          )}
          {contact?.whatsapp && (
            <a href={whatsappLink(contact)} {...EXTERNAL} className={LINK}>
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              WhatsApp {contact.whatsapp}
            </a>
          )}
        </div>
        <div className="flex flex-col items-start">
          <Link href={bookingUrl} className={LINK}>
            Reservar mesa
          </Link>
          <Link href={clubUrl} className={LINK}>
            Mi Club y puntos
          </Link>
          {invoiceUrl && <InvoiceLink url={invoiceUrl} />}
        </div>
      </div>
    </footer>
  );
}
