import { LayoutGrid, List } from 'lucide-react';

export type CatalogView = 'lista' | 'imagen';

const OPTIONS = [
  ['lista', 'Lista', List],
  ['imagen', 'Con imagen', LayoutGrid],
] as const;

/** Cambia entre renglones y tarjetas con foto */
export function ViewToggle({
  label,
  view,
  onChange,
}: {
  label: string;
  view: CatalogView;
  onChange: (view: CatalogView) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex overflow-hidden rounded-lg border border-[#DFE5E8] bg-white"
    >
      {OPTIONS.map(([key, text, Icon]) => (
        <button
          key={key}
          type="button"
          aria-pressed={view === key}
          onClick={() => onChange(key)}
          className={`inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap px-3 text-xs font-bold ${
            view === key ? 'bg-[#103D40] text-white' : 'text-[#48606A] hover:bg-[#F6F7F9]'
          }`}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
          {text}
        </button>
      ))}
    </div>
  );
}
