"use client";

import React from "react";
import { TeamCrest } from "@/components/team/TeamCrest";
import { formatCr } from "@/lib/utils";
import { useAuctionStore } from "@/stores/auction.store";

/**
 * Rubber stamp drawn over the player card for a backend-confirmed SOLD / UNSOLD result.
 * The store creates a stamp once per confirming event (sequence + player id) and clears it after the hold time,
 * so re-renders, snapshots, reconnect replays and page loads never replay it. Keyed by the stamp id so it mounts exactly once.
 */
export function ResultStamp({ playerId }: { playerId: string | null | undefined }) {
  const stamp = useAuctionStore((s) => s.resultStamp);
  if (!stamp || !playerId || stamp.playerId !== playerId) return null;
  const sold = stamp.kind === "SOLD";
  const team = stamp.team;
  // The crest is shown only when Crest Auction is enabled and this team owns one; otherwise no icon.
  const showCrest = !!team && !!team.crestEnabled && !!team.crest;
  return (
    <div key={stamp.id} className="auction-stamp-layer" data-testid="result-stamp-layer" aria-hidden="false">
      <div
        className={"auction-result-stamp " + (sold ? "auction-result-stamp--sold" : "auction-result-stamp--unsold")}
        data-testid="result-stamp"
        data-kind={stamp.kind}
        data-stamp-id={stamp.id}
        role="status"
        aria-label={sold ? `Sold${team ? " to " + team.name : ""} for ${formatCr(stamp.priceCr ?? 0)}` : "Unsold"}
      >
        {sold && team ? (
          <span className="auction-stamp-team" data-testid="result-stamp-team">
            {showCrest ? <TeamCrest team={team} size="xs" className="auction-stamp-crest" /> : null}
            <span>{team.name}</span>
          </span>
        ) : null}
        <span className="auction-stamp-status" data-testid="result-stamp-status">{sold ? "SOLD" : "UNSOLD"}</span>
        {sold ? <span className="auction-stamp-price" data-testid="result-stamp-price">{formatCr(stamp.priceCr ?? 0)}</span> : null}
      </div>
    </div>
  );
}
