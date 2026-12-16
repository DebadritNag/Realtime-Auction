"use client";
import React, { useState } from "react";
import Link from "next/link";
import { Play, Shield } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { TeamCrest } from "@/components/team/TeamCrest";
import { useAuctionStore } from "@/stores/auction.store";
import type { CrestAuctionDTO } from "@/types/backend";

/** Lobby card for rooms with the crest auction enabled: rules, the crest inventory preview and the host's start button. */
export function CrestLobbyPanel({ roomCode, crest, isHost, canStart, blockedReason }: {
  roomCode: string; crest: CrestAuctionDTO; isHost: boolean; canStart: boolean; blockedReason?: string | null;
}) {
  const crestCommand = useAuctionStore((s) => s.crestCommand);
  const [pending, setPending] = useState(false);
  const preview = crest.inventoryPreview;
  const started = crest.phase !== "LOBBY";
  const start = () => { setPending(true); void crestCommand("START_CREST_AUCTION").catch(() => {}).finally(() => setPending(false)); };
  return (
    <section className="rounded-2xl border border-[#f5c542]/30 bg-[#0e121a] p-5 shadow-lg space-y-3" data-testid="crest-lobby-panel" aria-label="Crest auction">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-black uppercase tracking-wide text-[#f5c542]"><Shield className="h-4 w-4" aria-hidden="true" /> Crest Auction</h2>
          <p className="mt-0.5 text-xs text-[#94a3b8]">Teams compete for club crests before the player auction. Base 50 Lakhs, bids rise by 5 Lakhs, one crest per team. Crest spending comes out of the same purse.</p>
        </div>
        {started ? (
          <Link href={"/room/" + roomCode + "/crest"} className="text-xs font-bold text-[#00ff87] underline underline-offset-4" data-testid="open-crest-room">Open crest room</Link>
        ) : isHost ? (
          <Button variant="stadium" size="md" onClick={start} isLoading={pending} disabled={!canStart || Boolean(blockedReason)} leftIcon={<Play className="h-4 w-4 fill-current" aria-hidden="true" />} data-testid="start-crest-auction">
            START CREST AUCTION
          </Button>
        ) : (
          <span className="text-xs font-bold uppercase tracking-wider text-amber-300" data-testid="crest-waiting-for-host">Waiting for host</span>
        )}
      </div>
      {blockedReason && isHost && !started ? <p className="text-xs text-amber-300" data-testid="crest-start-blocked">{blockedReason}</p> : null}
      {preview ? (
        <div data-testid="crest-preview">
          <p className="mb-2 text-[11px] text-[#94a3b8]">
            Crest inventory ({preview.crests.length} of {preview.total} available): <span data-testid="crest-preview-label">{preview.label}</span>.
            {isHost ? " To add or replace crests, edit public/crests/manifest.json (see README) before starting." : ""}
          </p>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,104px),1fr))] gap-2">
            {preview.crests.map((c) => (
              <li key={c.id} data-testid="crest-preview-item" className="flex min-w-0 flex-col items-center gap-1 rounded-lg border border-[#242c3d] bg-[#151a24] p-2 text-center">
                <TeamCrest crest={c} size="md" label={c.name} />
                <span className="w-full truncate text-[11px] font-bold text-[#f8fafc]" title={c.name}>{c.name}</span>
                <span className="text-[9px] font-semibold uppercase text-[#94a3b8]">{c.placeholder ? "Custom placeholder" : "Crest"} · {c.basePriceLakhs} L</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
