"use client";
import React from "react";
import { TeamCrest } from "@/components/team/TeamCrest";
import type { CrestAuctionDTO, TeamDTO } from "@/types/backend";
import { CREST_DECISION_LABEL, formatCr2 } from "@/lib/crest";

/** Every participating team: crest, remaining purse, crest status and current bid status. Values come from the latest ROOM_STATE. */
export function CrestTeamOverview({ crest, teams }: { crest: CrestAuctionDTO; teams: TeamDTO[] }) {
  return (
    <section className="crest-card" aria-label="Team overview" data-testid="crest-team-overview">
      <header><h3>Teams</h3><span>{teams.length} teams</span></header>
      <ul className="crest-team-list crest-scroll">
        {teams.map((team) => {
          const row = crest.teams.find((t) => t.teamId === team.id);
          const lot = crest.inventory.find((l) => l.id === row?.crestId);
          const mine = team.id === crest.viewer.teamId;
          const live = !!crest.active;
          let bid: { label: string; tone: string };
          const decision = row?.decision ?? (row?.crestId ? "PURCHASED" : "PENDING");
          if (decision === "SKIPPED") bid = { label: "Not eligible", tone: "idle" };
          else if (row?.crestId) bid = { label: "Crest secured", tone: "owned" };
          else if (row?.isHighest && crest.active) bid = { label: `Highest ${crest.active.currentBidLakhs} L`, tone: "lead" };
          else if (live && row?.eligible) bid = { label: "Can bid", tone: "can" };
          else bid = { label: live ? "Not eligible" : "Waiting", tone: "idle" };
          return (
            <li key={team.id} className="crest-team-row" data-testid="crest-team-row" data-team-id={team.id} data-highest={row?.isHighest ? "true" : "false"} data-mine={mine ? "true" : "false"}>
              <TeamCrest crest={lot} size="sm" label={lot ? `${team.name} owns ${lot.name}` : `${team.name} has no crest yet`} />
              <div style={{ minWidth: 0 }}>
                <div className="crest-team-name" data-testid="crest-team-name">{team.name}{mine ? <em>You</em> : null}
                  <span className="crest-badge crest-decision" data-tone={decision.toLowerCase()} data-decision={decision} data-testid="crest-team-decision">{CREST_DECISION_LABEL[decision]}</span></div>
                <div className="crest-team-sub" data-testid="crest-team-crest">
                  {lot ? <>{lot.name} · {lot.finalPriceLakhs} Lakhs</> : decision === "SKIPPED" ? "Skipped, no crest" : "No crest yet"}
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="crest-team-purse" data-testid="crest-team-purse">{formatCr2(row?.remainingPurseCr ?? team.remainingBudgetCr)}</div>
                <span className="crest-badge" data-tone={bid.tone} data-testid="crest-team-bid">{bid.label}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
