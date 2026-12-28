'use client';

import { useState } from 'react';
import { Pencil, Plus, QrCode, Trash2 } from 'lucide-react';
import { PROMO_TEMPLATES, type PromoPage, type PromoTemplate } from '@mesa-norte/contracts';
import { QrDialog } from '@/components/forms/QrDialog';
import { PromoEditor } from '@/components/promos/PromoEditor';
import { Badge, BUTTON, FormDialog, Notice } from '@/components/suite/kit';
import { useResource } from '@/components/suite/hooks';
import { longDate } from '@/lib/coupons';
import { suiteApi } from '@/lib/suite-api';

type Screen =
  | { name: 'lista' }
  | { name: 'plantillas' }
  | { name: 'editor'; page: PromoPage | null; template: PromoTemplate | null };

const publicPromoUrl = (slug: string) => `${window.location.origin}/p/${slug}`;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function PromosPanel({ branchId, businessName }: { branchId: string; businessName: string }) {
  const { data, error, reload } = useResource(branchId, () => suiteApi.promoPages(branchId));
  const [screen, setScreen] = useState<Screen>({ name: 'lista' });
  const [qr, setQr] = useState<{ title: string; url: string } | null>(null);
  const [removing, setRemoving] = useState<PromoPage | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  if (!data) {
    return error ? (
      <Notice kind="error">{error}</Notice>
    ) : (
      <p className="p-8 text-center text-sm text-[#48606A]">Cargando páginas…</p>
    );
  }
  const back = () => {
    setScreen({ name: 'lista' });
    void reload();
  };

  if (screen.name === 'editor') {
    return (
      <PromoEditor
        branchId={branchId}
        businessName={businessName}
        state={data}
        page={screen.page}
        template={screen.template}
        onReload={reload}
        onSave={async (input) => {
          const { page } = await suiteApi.savePromoPage(branchId, screen.page?.id ?? null, input);
          await reload();
          setScreen({ name: 'lista' });
          setMessage(`«${page.title}» se guardó.`);
          if (page.published && !screen.page?.published) {
            setQr({ title: page.title, url: publicPromoUrl(page.slug) });
          }
        }}
        onCancel={back}
      />
    );
  }
  if (screen.name === 'plantillas') {
    return (
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold">¿Qué quieres anunciar?</h2>
          <button type="button" onClick={back} className={BUTTON.plain}>
            Cancelar
          </button>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PROMO_TEMPLATES.map((template) => (
            <li key={template.key}>
              <button
                type="button"
                onClick={() => setScreen({ name: 'editor', page: null, template })}
                className="flex h-full w-full flex-col overflow-hidden rounded-xl border border-[#DFE5E8] bg-white text-left hover:border-[#103D40]"
              >
                <span aria-hidden="true" className="flex h-12 w-full">
                  <span className="flex-[3]" style={{ background: template.content.primary }} />
                  <span className="flex-1" style={{ background: template.content.accent }} />
                  <span className="flex-1" style={{ background: template.content.background }} />
                </span>
                <span className="block p-4">
                  <span className="block text-sm font-bold">{template.name}</span>
                  <span className="mt-1 block text-sm text-[#48606A]">{template.description}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      {error && <Notice kind="error">{error}</Notice>}
      {message && (
        <Notice kind="ok" onClose={() => setMessage(null)}>
          {message}
        </Notice>
      )}
      <button
        type="button"
        onClick={() => setScreen({ name: 'plantillas' })}
        className={BUTTON.primary}
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        Crear página
      </button>
      {data.pages.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[#C3CDD2] bg-white p-10 text-center text-sm text-[#48606A]">
          Crea una página para tu promoción y comparte su enlace por WhatsApp, Facebook o con un QR.
          Aquí verás cuántas personas la abren.
        </p>
      ) : (
        <ul className="divide-y divide-[#EDF1F3] rounded-xl border border-[#DFE5E8] bg-white">
          {data.pages.map((page) => {
            const ended = page.endsOn !== '' && page.endsOn < data.today;
            return (
              <li key={page.id} className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1 basis-64">
                  <p className="break-words text-sm font-bold">{page.title}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#48606A]">
                    <Badge tone={!page.published ? 'muted' : ended ? 'warn' : 'ok'}>
                      {!page.published ? 'Oculta' : ended ? 'Terminada' : 'Publicada'}
                    </Badge>
                    <span>{count(page.visits, 'visita', 'visitas')}</span>
                    {page.buttonKind !== 'ninguno' && (
                      <span>{count(page.clicks, 'clic en el botón', 'clics en el botón')}</span>
                    )}
                    {page.endsOn && <span>Hasta el {longDate(page.endsOn)}</span>}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {page.published && (
                    <button
                      type="button"
                      onClick={() => setQr({ title: page.title, url: publicPromoUrl(page.slug) })}
                      aria-label={`Enlace y QR de ${page.title}`}
                      className={BUTTON.plain}
                    >
                      <QrCode className="h-4 w-4" aria-hidden="true" />
                      Compartir
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setScreen({ name: 'editor', page, template: null })}
                    aria-label={`Editar ${page.title}`}
                    className={BUTTON.plain}
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => setRemoving(page)}
                    aria-label={`Eliminar ${page.title}`}
                    className={BUTTON.danger}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {qr && <QrDialog {...qr} businessName={businessName} onClose={() => setQr(null)} />}
      {removing && (
        <FormDialog
          title="Eliminar página"
          submitLabel="Eliminar"
          danger
          onSubmit={async () => {
            await suiteApi.deletePromoPage(branchId, removing.id);
            await reload();
            setMessage(`«${removing.title}» se eliminó.`);
          }}
          onClose={() => setRemoving(null)}
        >
          <p className="text-sm">
            Se elimina «{removing.title}», y su enlace y su QR dejan de funcionar. No se puede deshacer.
            Si solo quieres dejar de mostrarla, ocúltala desde Editar.
          </p>
        </FormDialog>
      )}
    </div>
  );
}
