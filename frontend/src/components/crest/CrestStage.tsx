"use client";
import React from "react";
import { CheckCircle2, CircleSlash, Clock3, Gavel } from "lucide-react";
import { TeamCrest } from "@/components/team/TeamCrest";
import type { CrestAuctionDTO, CrestLotDTO, CrestStatus, TeamDTO } from "@/types/backend";
import { CREST_PHASE_LABEL, formatCrestPrice } from "@/lib/crest";

const STAGE_STATUS: Record<CrestStatus, "UPCOMING" | "ACTIVE" | "SOLD" | "UNSOLD"> = { AVAILABLE: "UPCOMING", LIVE: "ACTIVE", SOLD: "SOLD", UNSOLD: "UNSOLD" };
const ICON = { AVAILABLE: Clock3, LIVE: Gavel, SOLD: CheckCircle2, UNSOLD: CircleSlash } as const;

/** The crest on the block (or the last one resolved), in the same panel style as the player stage. */
export function CrestStage({ lot, crest, teams }: { lot: CrestLotDTO | null; crest: CrestAuctionDTO; teams: TeamDTO[] }) {
  if (!lot) {
    return (
      <section className="player-stage crest-stage" data-status="UPCOMING" data-testid="crest-stage" aria-label="Crest on the block">
        <div className="player-stage-bar"><span className="player-stage-chip" data-testid="crest-status"><Clock3 size={14} aria-hidden="true" /> Waiting</span></div>
        <div className="live-player-empty" data-testid="crest-stage-empty">
          <TeamCrest size="lg" />
          <h2>{CREST_PHASE_LABEL[crest.phase]}</h2>
          <p>The next crest appears here as soon as the server opens bidding.</p>
        </div>
      </section>
    );
  }
  const Icon = ICON[lot.status];
  const owner = teams.find((t) => t.id === lot.ownerTeamId);
  const active = crest.active?.crestId === lot.id ? crest.active : null;
  const highest = teams.find((t) => t.id === active?.highestBidderTeamId);
  return (
    <section className="player-stage crest-stage" data-status={STAGE_STATUS[lot.status]} data-lot-status={lot.status} data-testid="crest-stage" aria-label="Crest on the block">
      <div className="player-stage-bar">
        <span className="player-stage-chip" data-testid="crest-status"><Icon size={14} aria-hidden="true" /> {lot.status}</span>
        <span className="player-stage-summary" data-testid="crest-stage-summary">
          {lot.status === "SOLD" ? <>Sold to <strong>{owner?.name ?? "a team"}</strong> for <strong>{formatCrestPrice(lot.finalPriceLakhs ?? 0)}</strong></> :
           lot.status === "UNSOLD" ? "No bids were placed" :
           highest && active ? <>Highest bid <strong>{active.currentBidLakhs} Lakhs</strong> by <strong>{highest.name}</strong></> :
           <>Base price <strong>{formatCrestPrice(lot.basePriceLakhs)}</strong></>}
        </span>
        {lot.buyback ? <span className="crest-badge" data-tone="can">Buyback</span> : null}
      </div>
      <div className="crest-stage-body">
        <div className="crest-stage-visual">
          <div className="crest-stage-art"><TeamCrest crest={lot} size="xl" label={lot.name + " crest"} className="!h-full !w-full" /></div>
          <h2 data-testid="crest-name">{lot.name}</h2>
        </div>
        <div className="crest-stage-info">
          <p>Crest {lot.order} of {crest.inventory.length}</p>
          <dl className="crest-stage-facts">
            <div>Base price<b data-testid="crest-base-price">{formatCrestPrice(lot.basePriceLakhs)}</b></div>
            <div>Bids<b data-testid="crest-bid-count">{active?.bidCount ?? 0}</b></div>
          </dl>
          {lot.placeholder ? <span className="crest-tag" data-testid="crest-placeholder-tag">Custom placeholder crest</span> : null}
        </div>
      </div>
    </section>
  );
}
