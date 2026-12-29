'use client';

import { useState } from 'react';
import { Pencil, Plus, QrCode, Trash2 } from 'lucide-react';
import {
  CAMPAIGN_LIMITS,
  LINK_PLACE_LABELS,
  type CampaignsState,
  type LinkPlace,
  type SharedLink,
} from '@mesa-norte/contracts';
import { QrDialog } from '@/components/forms/QrDialog';
import { BUTTON, Field, FormDialog, INPUT } from '@/components/suite/kit';
import { suiteApi } from '@/lib/suite-api';

/** Enlaces para publicaciones, historias, anuncios y carteles */
export function LinksTab({
  branchId,
  state,
  onChanged,
}: {
  branchId: string;
  state: CampaignsState;
  onChanged: () => Promise<unknown>;
}) {
  const [editing, setEditing] = useState<SharedLink | 'nuevo' | null>(null);
  const [sharing, setSharing] = useState<SharedLink | null>(null);
  const [removing, setRemoving] = useState<SharedLink | null>(null);
  const pageTitle = (path: string) =>
    state.pages.find((p) => p.path === path)?.title ?? 'Página que ya no está publicada';
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setEditing('nuevo')} className={BUTTON.primary}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Crear enlace
        </button>
        <p className="min-w-0 flex-1 basis-64 text-sm text-[#48606A]">
          Usa un enlace distinto en cada historia, anuncio o volante para saber cuál te trae ventas. No
          necesita permiso de Meta.
        </p>
      </div>
      {state.links.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[#C3CDD2] bg-white p-10 text-center text-sm text-[#48606A]">
          Todavía no hay enlaces. Crea uno y pégalo en tu biografía, en una historia o en un anuncio.
        </p>
      ) : (
        <ul className="divide-y divide-[#EDF1F3] rounded-xl border border-[#DFE5E8] bg-white">
          {state.links.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1 basis-64">
                <p className="break-words text-sm font-bold">{l.name}</p>
                <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-[#48606A]">
                  <span>{LINK_PLACE_LABELS[l.place]}</span>
                  <span>{pageTitle(l.path)}</span>
                  <span>
                    {l.visits} {l.visits === 1 ? 'visita' : 'visitas'}
                  </span>
                  {l.couponCode && <span>Cupón {l.couponCode}</span>}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSharing(l)}
                  aria-label={`Enlace y QR de ${l.name}`}
                  className={BUTTON.dark}
                >
                  <QrCode className="h-4 w-4" aria-hidden="true" />
                  Enlace y QR
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(l)}
                  aria-label={`Editar ${l.name}`}
                  className={BUTTON.plain}
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => setRemoving(l)}
                  aria-label={`Eliminar ${l.name}`}
                  className={BUTTON.danger}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <LinkDialog
          state={state}
          link={editing === 'nuevo' ? null : editing}
          onSave={async (input) => {
            const { link } = await suiteApi.saveCampaignLink(
              branchId,
              editing === 'nuevo' ? null : editing.id,
              input,
            );
            await onChanged();
            if (editing === 'nuevo') setSharing(link);
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {sharing && (
        <QrDialog
          title={sharing.name}
          url={`${window.location.origin}/l/${sharing.code}`}
          businessName={state.business}
          onClose={() => setSharing(null)}
        />
      )}
      {removing && (
        <FormDialog
          title="Eliminar enlace"
          submitLabel="Eliminar"
          danger
          onSubmit={async () => {
            await suiteApi.deleteCampaignLink(branchId, removing.id);
            await onChanged();
          }}
          onClose={() => setRemoving(null)}
        >
          <p className="text-sm">
            «{removing.name}» dejará de abrir donde ya lo publicaste, incluidos los QR impresos, y sus
            ventas salen del reporte. No se puede deshacer.
          </p>
        </FormDialog>
      )}
    </div>
  );
}

function LinkDialog({
  state,
  link,
  onSave,
  onClose,
}: {
  state: CampaignsState;
  link: SharedLink | null;
  onSave: (input: {
    name: string;
    place: LinkPlace;
    path: string;
    couponCode: string | null;
  }) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(link?.name ?? '');
  const [place, setPlace] = useState<LinkPlace>(link?.place ?? 'instagram');
  const [path, setPath] = useState(link?.path ?? state.pages[0]?.path ?? '');
  const [couponCode, setCouponCode] = useState(link?.couponCode ?? '');
  return (
    <FormDialog
      title={link ? 'Editar enlace' : 'Crear enlace'}
      submitLabel="Guardar"
      onSubmit={() => onSave({ name, place, path, couponCode: couponCode || null })}
      onClose={onClose}
    >
      <Field label="Nombre">
        <input
          required
          minLength={3}
          maxLength={CAMPAIGN_LIMITS.name}
          placeholder="Historia del 2x1 de enero"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={INPUT}
        />
      </Field>
      <Field label="Dónde lo vas a publicar">
        <select value={place} onChange={(e) => setPlace(e.target.value as LinkPlace)} className={INPUT}>
          {Object.entries(LINK_PLACE_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Página que abre">
        <select value={path} onChange={(e) => setPath(e.target.value)} className={INPUT}>
          {link && !state.pages.some((p) => p.path === link.path) && (
            <option value={link.path}>Página que ya no está publicada</option>
          )}
          {state.pages.map((p) => (
            <option key={p.path} value={p.path}>
              {p.title}
            </option>
          ))}
        </select>
      </Field>
      {(state.coupons.length > 0 || couponCode) && (
        <Field
          label="Cupón (opcional)"
          hint="También cuentan las cuentas que cobres en caja con este cupón."
        >
          <select value={couponCode} onChange={(e) => setCouponCode(e.target.value)} className={INPUT}>
            <option value="">Sin cupón</option>
            {couponCode && !state.coupons.some((c) => c.code === couponCode) && (
              <option value={couponCode}>{couponCode}</option>
            )}
            {state.coupons.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}: {c.label}
              </option>
            ))}
          </select>
        </Field>
      )}
    </FormDialog>
  );
}
