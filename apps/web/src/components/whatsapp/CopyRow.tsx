'use client';

import { useState } from 'react';
import { Copy } from 'lucide-react';
import { BUTTON, INPUT } from '@/components/suite/kit';

export function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <p className="text-sm font-semibold">{label}</p>
      <div className="mt-1 flex gap-2">
        <input
          readOnly
          value={value}
          aria-label={label}
          onFocus={(e) => e.target.select()}
          className={`${INPUT} font-mono text-xs`}
        />
        <button
          type="button"
          className={BUTTON.plain}
          onClick={() =>
            void navigator.clipboard.writeText(value).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          <Copy className="h-4 w-4" aria-hidden="true" />
          {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>
    </div>
  );
}
