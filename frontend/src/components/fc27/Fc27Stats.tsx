"use client";
import React from "react";
import { attributeRows, formatAttribute, GK_ATTRIBUTE_NAMES, isGoalkeeperSet, type AttributePlayer } from "@/lib/player-attributes";

export interface Fc27StatsProps {
  player: AttributePlayer;
  /** grid: card face (6 columns), compact: inline row for lists, tiles: 3x2 detail layout, row: six equal boxes in one line (live landscape card). */
  layout?: "grid" | "compact" | "tiles" | "row";
  className?: string;
}

const tone = (value: number | null) =>
  value === null ? "text-slate-500" : value >= 88 ? "text-[#5eead4]" : value >= 80 ? "text-[#f8fafc]" : value >= 70 ? "text-slate-300" : "text-slate-400";

/**
 * The only renderer of FC27 card attributes. Goalkeepers always get DIV HAN KIC REF SPD POS with a visible GK marker;
 * outfield players get PAC SHO PAS DRI DEF PHY. Missing values show "-".
 */
export function Fc27Stats({ player, layout = "grid", className = "" }: Fc27StatsProps) {
  const gk = isGoalkeeperSet(player);
  const rows = attributeRows(player);
  const kind = gk ? "GK" : "OUTFIELD";
  if (layout === "compact") {
    return (
      <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${className}`} data-testid="fc27-stats" data-attribute-set={kind}>
        {gk && <span className="rounded border border-amber-400/40 bg-amber-400/10 px-1 text-[9px] font-black tracking-wider text-amber-300" data-testid="fc27-gk-marker">GK</span>}
        {rows.map(r => (
          <span key={r.key} className="flex min-w-[26px] flex-col items-center" data-stat={r.label}>
            <span className={`font-mono text-[11px] font-black leading-none ${tone(r.value)}`}>{formatAttribute(r.value)}</span>
            <span className="mt-0.5 text-[9px] uppercase leading-none text-[#64748b]">{r.label}</span>
          </span>
        ))}
      </div>
    );
  }
  if (layout === "row") {
    return (
      <dl className={`live-player-stats pc-stats ${className}`} data-testid="fc27-stats" data-attribute-set={kind}>
        {rows.map(r => (
          <div key={r.key} data-stat={r.label} title={gk ? GK_ATTRIBUTE_NAMES[r.label] : undefined}>
            <dt>{r.label}</dt>
            <dd className={tone(r.value)}>{formatAttribute(r.value)}</dd>
          </div>
        ))}
      </dl>
    );
  }
  const cols = layout === "tiles" ? "grid-cols-3" : "grid-cols-3 sm:grid-cols-6";
  return (
    <div className={className} data-testid="fc27-stats" data-attribute-set={kind}>
      {gk && (
        <p className="mb-1.5 text-[10px] font-black uppercase tracking-[0.2em] text-amber-300" data-testid="fc27-gk-marker">Goalkeeper attributes</p>
      )}
      <dl className={`grid ${cols} gap-1.5`}>
        {rows.map(r => (
          <div key={r.key} data-stat={r.label} title={gk ? GK_ATTRIBUTE_NAMES[r.label] : undefined}
            className="flex flex-col items-center rounded-lg border border-white/10 bg-black/30 px-1 py-1.5">
            <dt className="text-[10px] font-extrabold tracking-wide text-slate-400">{r.label}</dt>
            <dd className={`font-mono text-base font-black tabular-nums ${tone(r.value)}`}>{formatAttribute(r.value)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
