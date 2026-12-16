"use client";
import React, { useEffect, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { fc27Service } from "@/services/fc27.service";
import { normalizeError } from "@/services/api";
import type { Fc27StatusDTO } from "@/types/backend";

export interface Fc27DatabasePanelProps {
  numberOfTeams: number;
  minSquadSize: number;
  /** Called with the catalog size once known (null while unknown or unavailable). */
  onCatalogChange?: (total: number | null) => void;
}

/** Read-only FC27 catalog facts from the server: pool size, goalkeepers, price tiers and small-pool warnings. */
export function Fc27DatabasePanel({ numberOfTeams, minSquadSize, onCatalogChange }: Fc27DatabasePanelProps) {
  const [status, setStatus] = useState<Fc27StatusDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setStatus(null); setError(null);
    fc27Service.status(minSquadSize).then((next) => {
      if (!active) return;
      setStatus(next);
      onCatalogChange?.(next.total);
    }).catch((e) => {
      if (!active) return;
      setError(normalizeError(e).message);
      onCatalogChange?.(null);
    });
    return () => { active = false; };
  }, [minSquadSize, onCatalogChange]);

  if (error) return <p role="alert" className="mt-3 rounded-lg border border-red-500/40 bg-red-950/30 p-3 text-xs text-red-200">FC27 database unavailable: {error}</p>;
  if (!status) return <p className="mt-3 flex items-center gap-2 text-xs text-[#94a3b8]" role="status"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Loading FC27 database...</p>;

  const needed = numberOfTeams * minSquadSize;
  const tooSmall = needed > status.total;
  const gkShort = numberOfTeams > status.goalkeepers;
  const tier = (key: string) => status.byPrice[key] ?? 0;
  return (
    <div className="mt-3 space-y-2 text-xs" data-testid="fc27-panel">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg border border-[#1d3a4f] bg-[#071722] p-2"><dt className="text-[10px] uppercase text-[#94a3b8]">Players</dt><dd className="font-mono text-sm font-bold text-white" data-testid="fc27-total">{status.total}</dd></div>
        <div className="rounded-lg border border-[#1d3a4f] bg-[#071722] p-2"><dt className="text-[10px] uppercase text-[#94a3b8]">Goalkeepers</dt><dd className="font-mono text-sm font-bold text-white">{status.goalkeepers}</dd></div>
        <div className="rounded-lg border border-[#1d3a4f] bg-[#071722] p-2"><dt className="text-[10px] uppercase text-[#94a3b8]">1 Cr / 3 Cr / 5 Cr</dt><dd className="font-mono text-sm font-bold text-white">{tier("1")} / {tier("3")} / {tier("5")}</dd></div>
        <div className="rounded-lg border border-[#1d3a4f] bg-[#071722] p-2"><dt className="text-[10px] uppercase text-[#94a3b8]">Max teams at min squad</dt><dd className="font-mono text-sm font-bold text-white">{status.maxTeamsForMinSquad}</dd></div>
      </dl>
      <p className="text-[#8EA3B5]">Base price follows player OVR: {status.pricing.lowMaxOvr} and below 1 Cr, up to {status.pricing.midMaxOvr} 3 Cr, above that 5 Cr. The server sets every price.</p>
      {(tooSmall || gkShort) && (
        <p role="status" data-testid="fc27-pool-warning" className="flex items-start gap-2 rounded-lg border border-amber-400/40 bg-amber-400/10 p-2.5 text-amber-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            {tooSmall ? `${numberOfTeams} teams x min squad ${minSquadSize} needs ${needed} players but the FC27 pool has ${status.total}; the auction cannot start. ` : ""}
            {gkShort ? `Only ${status.goalkeepers} goalkeepers exist for ${numberOfTeams} teams.` : ""}
          </span>
        </p>
      )}
    </div>
  );
}
