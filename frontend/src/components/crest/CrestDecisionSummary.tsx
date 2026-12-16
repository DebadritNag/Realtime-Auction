"use client";
import React from "react";
import type { CrestAuctionDTO, TeamDTO } from "@/types/backend";

/** Decision counts and the teams still pending. Values come from the backend overview; nothing is derived locally except names. */
export function CrestDecisionSummary({ crest, teams }: { crest: CrestAuctionDTO; teams: TeamDTO[] }) {
  const o = crest.overview;
  if (!o) return null;
  const c = o.counts;
  const name = (id: string) => teams.find((t) => t.id === id)?.name ?? id;
  const items: [string, number, string][] = [
    ["Teams", c.totalTeams, "total"], ["Purchased", c.purchased, "purchased"], ["Skipped", c.skipped, "skipped"],
    ["Pending", c.pending, "pending"], ["Crests sold", c.soldCrests, "sold"], ["Crests unsold", c.unsoldCrests, "unsold"],
  ];
  return (
    <div className="crest-summary" data-testid="crest-decision-summary">
      <dl className="crest-summary-grid">
        {items.map(([label, value, key]) => (
          <div key={key} data-stat={key}><dt>{label}</dt><dd data-testid={"crest-count-" + key}>{value}</dd></div>
        ))}
      </dl>
      {o.pendingTeamIds.length ? (
        <p className="crest-summary-note" data-testid="crest-pending-list">Waiting for: <strong>{o.pendingTeamIds.map(name).join(", ")}</strong></p>
      ) : <p className="crest-summary-note" data-testid="crest-all-decided">Every team has made its crest decision.</p>}
      {o.noCrestsLeft && o.pendingTeamIds.length ? <p className="crest-summary-note" data-testid="crest-no-crests-left">No crests are left to bid on. Pending teams can skip, or the host can force-complete.</p> : null}
    </div>
  );
}
