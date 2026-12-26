'use client';

import { useId, useLayoutEffect, useRef, useState } from 'react';
import { formatMxn, type CashFlowPoint } from '@mesa-norte/contracts';

const INFLOW = '#2a78d6';
const OUTFLOW = '#eb6834';
const BALANCE = '#103D40';
const LEFT = 64;
const RIGHT = 12;
const LINE = { top: 12, height: 130 };
const BARS = { top: 184, height: 110 };
const HEIGHT = BARS.top + BARS.height + 28;

const compact = (cents: number) =>
  new Intl.NumberFormat('es-MX', { notation: 'compact', maximumFractionDigits: 1 }).format(
    cents / 100,
  );

/** Marcas redondas que cubren de `min` a `max`, siempre con el cero */
export function niceTicks(min: number, max: number, count = 3): number[] {
  const low = Math.min(0, min);
  const high = Math.max(0, max);
  const raw = (high - low || 100) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= raw)!;
  const first = Math.floor(low / step);
  const last = Math.max(first + 1, Math.ceil(high / step));
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
}

/** Barra con las esquinas del extremo redondeadas y la base recta */
const bar = (x: number, y: number, width: number, height: number) => {
  const r = Math.min(4, width / 2, height);
  return `M${x},${y + height}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${y + height}Z`;
};

/** Saldo arriba y entradas/salidas abajo: dos escalas, un mismo calendario */
export function CashFlowChart({
  points,
  openingCents,
}: {
  points: CashFlowPoint[];
  openingCents: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [active, setActive] = useState<number | null>(null);
  const tipId = useId();
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(280, entry.contentRect.width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  if (points.length === 0) return null;

  const plot = width - LEFT - RIGHT;
  const band = plot / points.length;
  const center = (i: number) => LEFT + band * (i + 0.5);
  const lineTicks = niceTicks(
    Math.min(openingCents, ...points.map((p) => p.balanceCents)),
    Math.max(openingCents, ...points.map((p) => p.balanceCents)),
  );
  const barTicks = niceTicks(0, Math.max(...points.flatMap((p) => [p.inflowCents, p.outflowCents])), 2);
  const scale = (ticks: number[], area: { top: number; height: number }) => (cents: number) => {
    const low = ticks[0]!;
    return area.top + area.height * (1 - (cents - low) / (ticks.at(-1)! - low));
  };
  const yLine = scale(lineTicks, LINE);
  const yBar = scale(barTicks, BARS);
  const barWidth = Math.max(1, Math.min(18, (band - 4) / 2));
  const labelEvery = Math.ceil(points.length / Math.max(1, Math.floor(plot / 70)));
  const path = points
    .map((p, i) => `${i ? 'L' : 'M'}${center(i).toFixed(1)},${yLine(p.balanceCents).toFixed(1)}`)
    .join('');
  const point = active === null ? null : points[active];
  const move = (clientX: number) => {
    const left = box.current?.getBoundingClientRect().left ?? 0;
    const index = Math.floor((clientX - left - LEFT) / band);
    setActive(Math.min(points.length - 1, Math.max(0, index)));
  };
  const axis = (ticks: number[], y: (cents: number) => number) =>
    ticks.map((t) => (
      <g key={t}>
        <line
          x1={LEFT}
          x2={width - RIGHT}
          y1={y(t)}
          y2={y(t)}
          stroke={t === 0 ? '#C3CDD2' : '#e7e7e7'}
        />
        <text x={LEFT - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#48606A">
          ${compact(t)}
        </text>
      </g>
    ));

  return (
    <figure className="rounded-xl border border-[#DFE5E8] bg-white p-4">
      <figcaption className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="mr-auto text-sm font-bold">Evolución del flujo de caja</span>
        {(
          [
            ['Saldo', BALANCE, 'h-0.5 w-4'],
            ['Ingresos', INFLOW, 'h-2.5 w-2.5 rounded-sm'],
            ['Egresos', OUTFLOW, 'h-2.5 w-2.5 rounded-sm'],
          ] as const
        ).map(([name, color, shape]) => (
          <span key={name} className="inline-flex items-center gap-1.5 text-xs text-[#48606A]">
            <span aria-hidden="true" className={shape} style={{ background: color }} />
            {name}
          </span>
        ))}
      </figcaption>
      <div
        ref={box}
        className="relative"
        onPointerMove={(e) => move(e.clientX)}
        onPointerDown={(e) => move(e.clientX)}
        onPointerLeave={() => setActive(null)}
      >
        <svg
          width={width}
          height={HEIGHT}
          tabIndex={0}
          role="img"
          aria-label="Saldo, ingresos y egresos por fecha. Usa las flechas para recorrerla; los mismos datos están en la tabla."
          aria-describedby={point ? tipId : undefined}
          onFocus={() => setActive((prev) => prev ?? points.length - 1)}
          onBlur={() => setActive(null)}
          onKeyDown={(e) => {
            const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
            if (!step) return;
            e.preventDefault();
            setActive((prev) =>
              Math.min(points.length - 1, Math.max(0, (prev ?? points.length - 1) + step)),
            );
          }}
          className="block max-w-full"
        >
          {axis(lineTicks, yLine)}
          <path d={path} fill="none" stroke={BALANCE} strokeWidth="2" strokeLinejoin="round" />
          {points.length === 1 && (
            <circle cx={center(0)} cy={yLine(points[0]!.balanceCents)} r="4" fill={BALANCE} />
          )}
          {axis(barTicks, yBar)}
          {points.map((p, i) => (
            <g key={p.from}>
              {p.inflowCents > 0 && (
                <path
                  d={bar(
                    center(i) - barWidth - 1,
                    yBar(p.inflowCents),
                    barWidth,
                    yBar(0) - yBar(p.inflowCents),
                  )}
                  fill={INFLOW}
                />
              )}
              {p.outflowCents > 0 && (
                <path
                  d={bar(
                    center(i) + 1,
                    yBar(p.outflowCents),
                    barWidth,
                    yBar(0) - yBar(p.outflowCents),
                  )}
                  fill={OUTFLOW}
                />
              )}
              {i % labelEvery === 0 && (
                <text
                  x={center(i)}
                  y={HEIGHT - 8}
                  textAnchor="middle"
                  fontSize="11"
                  fill="#48606A"
                >
                  {p.label.replace('Semana del ', '').replace(/\/\d{4}$/, '')}
                </text>
              )}
            </g>
          ))}
          {point && active !== null && (
            <>
              <line
                x1={center(active)}
                x2={center(active)}
                y1={LINE.top}
                y2={BARS.top + BARS.height}
                stroke="#48606A"
                strokeWidth="1"
              />
              <circle
                cx={center(active)}
                cy={yLine(point.balanceCents)}
                r="5"
                fill={BALANCE}
                stroke="#fff"
                strokeWidth="2"
              />
            </>
          )}
        </svg>
        {point && active !== null && (
          <div
            id={tipId}
            role="status"
            className="pointer-events-none absolute top-2 z-10 w-48 rounded-lg border border-[#DFE5E8] bg-white p-3 text-xs shadow-lg"
            style={{
              left: Math.min(
                width - 192,
                Math.max(0, center(active) > width / 2 ? center(active) - 204 : center(active) + 12),
              ),
            }}
          >
            <p className="mb-1 font-bold">{point.label}</p>
            {(
              [
                ['Saldo', point.balanceCents],
                ['Ingresos', point.inflowCents],
                ['Egresos', point.outflowCents],
                ['Transferencias', point.transferCents],
              ] as const
            ).map(([name, cents]) => (
              <p key={name} className="flex justify-between gap-3">
                <span className="text-[#48606A]">{name}</span>
                <span className="font-semibold tabular-nums">{formatMxn(cents)}</span>
              </p>
            ))}
          </div>
        )}
      </div>
    </figure>
  );
}
