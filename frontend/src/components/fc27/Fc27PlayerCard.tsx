"use client";
import React from "react";
import { Shield } from "lucide-react";
import type { Player } from "@/types";
import { PlayerImage } from "@/components/shared/PlayerImage";
import { UnderdogTag, NewTag } from "@/components/shared/UnderdogTag";
import { Fc27Stats } from "@/components/fc27/Fc27Stats";
import { formatCr } from "@/lib/utils";
import { potLabel } from "@/lib/pots";
import { LandscapeCard } from "@/components/auction/LandscapeCard";

export type Fc27CardVariant = "live" | "full" | "compact" | "slot";

export interface Fc27PlayerCardProps {
  player: Player | null;
  variant?: Fc27CardVariant;
  className?: string;
}

const isGk = (p: Player) => p.attributeSet === "GK";
const imageSource = (p: Player) => ({ id: p.id, photoUrl: p.photoUrl, name: p.name, database: p.database, sourceId: p.sourceId });

/** Tier styling from the actual OVR (the dataset spans 82..91). No tier is invented beyond OVR bands. */
function tier(ovr: number) {
  if (ovr >= 89) return { label: "ICON TIER", ring: "border-[#f5c451]/70", glow: "from-[#f5c451]/25", text: "text-[#f5c451]" };
  if (ovr >= 84) return { label: "ELITE", ring: "border-[#5eead4]/60", glow: "from-[#5eead4]/20", text: "text-[#5eead4]" };
  return { label: "STAR", ring: "border-[#7dd3fc]/40", glow: "from-[#7dd3fc]/15", text: "text-[#7dd3fc]" };
}

function Meta({ player }: { player: Player }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
      <span>Age <strong className="text-slate-100">{player.age ?? "-"}</strong></span>
      <span>Foot <strong className="text-slate-100">{player.preferredFoot ?? "-"}</strong></span>
      {player.skillMoves != null && <span>SM <strong className="text-slate-100">{player.skillMoves}</strong></span>}
      {player.weakFoot != null && <span>WF <strong className="text-slate-100">{player.weakFoot}</strong></span>}
    </div>
  );
}

/**
 * Dedicated FC27 card. Goalkeepers get the GK attribute layout and a GK marker; all attribute rendering goes through Fc27Stats.
 * live = auction stage, full = detail/standalone card, compact = list row, slot = small pitch/bench chip.
 */
export function Fc27PlayerCard({ player, variant = "full", className = "" }: Fc27PlayerCardProps) {
  if (!player) {
    return (
      <section className={`mx-auto flex w-full max-w-md flex-col items-center justify-center rounded-3xl border border-[#1d3a4f] bg-[#071722] p-8 text-center text-slate-400 ${className}`} aria-label="Current player">
        <Shield className="mb-3 h-10 w-10 opacity-40" aria-hidden="true" />
        <h2 className="text-sm font-semibold">Waiting for the next player</h2>
      </section>
    );
  }
  const t = tier(player.ovr);
  const gk = isGk(player);
  const position = player.subPosition || player.position;

  if (variant === "compact") {
    return (
      <div className={`flex items-center gap-2.5 rounded-xl border border-[#1d3a4f] bg-[#071722] p-2.5 ${className}`} data-testid="fc27-card" data-variant="compact" data-attribute-set={gk ? "GK" : "OUTFIELD"} data-player-id={player.id}>
        <PlayerImage player={imageSource(player)} alt="" className="h-12 w-10 rounded-md" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-bold text-slate-50">{player.name}<UnderdogTag player={player} /></p>
          <p className="truncate text-[10px] text-slate-400">{[position, player.nationality, player.club].filter(Boolean).join(" · ")}</p>
          <Fc27Stats player={player} layout="compact" className="mt-1" />
        </div>
        <span className={`font-mono text-lg font-black ${t.text}`} aria-label={"Overall " + player.ovr}>{player.ovr}</span>
      </div>
    );
  }

  if (variant === "slot") {
    return (
      <div className={`flex flex-col items-center gap-0.5 text-center ${className}`} data-testid="fc27-card" data-variant="slot" data-attribute-set={gk ? "GK" : "OUTFIELD"} data-player-id={player.id}>
        <PlayerImage player={imageSource(player)} alt={player.name} className="h-10 w-8 rounded" />
        <span className="max-w-full truncate text-[10px] font-bold text-slate-50">{player.name}</span>
        <span className={`font-mono text-[10px] font-black ${t.text}`}>{player.ovr} {position}{gk ? " · GK" : ""}</span>
      </div>
    );
  }

  const live = variant === "live";
  if (live) {
    const facts = [
      player.age != null ? { label: "Age", value: player.age } : null,
      player.preferredFoot ? { label: "Foot", value: player.preferredFoot } : null,
      player.skillMoves != null ? { label: "SM", value: player.skillMoves } : null,
      player.weakFoot != null ? { label: "WF", value: player.weakFoot } : null,
    ].filter((f): f is { label: string; value: string | number } => f !== null);
    const also = player.positions && player.positions.length > 1 ? " \u00b7 also " + player.positions.filter(p => p !== position).join(" / ") : "";
    return (
      <LandscapeCard
        ariaLabel="Current player" tone={player.ovr >= 89 ? "gold" : "default"}
        attrs={{ "data-testid": "fc27-card", "data-variant": variant, "data-attribute-set": gk ? "GK" : "OUTFIELD", "data-player-id": player.id }}
        ovr={player.ovr} position={position} positionTestId="fc27-position"
        ratingExtra={gk ? <span className="pc-gk" data-testid="fc27-gk-marker">GOALKEEPER</span> : undefined}
        portrait={<PlayerImage player={imageSource(player)} alt={player.name} className="h-full w-full" />}
        name={<>{player.name}<UnderdogTag player={player} /><NewTag player={player} /></>}
        meta={[player.club, player.nationality].filter(Boolean).join(" \u00b7 ") || undefined}
        sub={potLabel(player.pot) + also} facts={facts}
        basePrice={formatCr(player.basePrice)} basePriceTestId="fc27-base-price"
        tag={<span className={`pc-tier ${t.text}`}>{t.label}</span>}
        stats={<Fc27Stats player={player} layout="row" />}
      />
    );
  }
  return (
    <section
      className={`relative mx-auto w-full max-w-md select-none overflow-hidden rounded-[1.6rem] border-2 ${t.ring} bg-gradient-to-b from-[#0d2a3b] via-[#071722] to-[#040b12] p-5 text-slate-50 shadow-2xl ${className}`}
      aria-label={live ? "Current player" : "Player card"}
      data-testid="fc27-card" data-variant={variant} data-attribute-set={gk ? "GK" : "OUTFIELD"} data-player-id={player.id}
    >
      <div className={`pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b ${t.glow} to-transparent`} aria-hidden="true" />
      <div className="relative z-10 flex items-start justify-between gap-3">
        <div className="flex flex-col items-center">
          <span className={`font-mono text-5xl font-black leading-none tabular-nums ${t.text}`} aria-label={"Overall " + player.ovr}>{player.ovr}</span>
          <span className="mt-1 rounded bg-white/10 px-2 py-0.5 font-mono text-xs font-bold" data-testid="fc27-position">{position}</span>
          {gk && <span className="mt-1 rounded border border-amber-400/50 bg-amber-400/10 px-1.5 py-0.5 text-[9px] font-black tracking-widest text-amber-300">GOALKEEPER</span>}
        </div>
        <PlayerImage player={imageSource(player)} alt={player.name} className="h-32 w-28 rounded-2xl border border-white/10 sm:h-36 sm:w-32" />
        <div className="flex min-w-0 flex-col items-end gap-1 text-right">
          <span className="max-w-[7rem] truncate text-[11px] font-semibold text-slate-200">{player.nationality || "Nation unavailable"}</span>
          <span className="max-w-[7rem] truncate text-[11px] font-bold uppercase tracking-wider text-slate-400">{player.club || "Club unavailable"}</span>
          <span className={`text-[9px] font-black tracking-[0.2em] ${t.text}`}>{t.label}</span>
        </div>
      </div>
      <div className="relative z-10 mt-4 text-center">
        <h2 className="truncate text-2xl font-black uppercase tracking-wide">{player.name}<UnderdogTag player={player} /><NewTag player={player} /></h2>
        <p className="mt-0.5 text-[11px] text-slate-400">{potLabel(player.pot)}{player.positions && player.positions.length > 1 ? " · also " + player.positions.filter(p => p !== position).join(" / ") : ""}</p>
        <div className="mt-2"><Meta player={player} /></div>
      </div>
      <Fc27Stats player={player} layout="grid" className="relative z-10 mt-4 border-t border-white/10 pt-3" />
      <div className="relative z-10 mt-3 flex items-center justify-between rounded-xl bg-black/30 px-3 py-2 text-xs">
        <span className="text-slate-400">Base price</span>
        <strong className="font-mono text-[#5eead4]" data-testid="fc27-base-price">{formatCr(player.basePrice)}</strong>
      </div>
    </section>
  );
}
