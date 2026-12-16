"use client";
import React, { useEffect, useState } from "react";
import { ArrowRight, Hourglass } from "lucide-react";
import { TeamCrest } from "@/components/team/TeamCrest";
import { Button } from "@/components/ui/Button";
import { useAuctionStore } from "@/stores/auction.store";
import type { CrestAuctionDTO, TeamDTO } from "@/types/backend";
import { CREST_DECISION_LABEL, formatCr2 } from "@/lib/crest";
import { CrestDecisionSummary } from "./CrestDecisionSummary";

/** Phase 4: who got which crest, who has none, crest spend and remaining purse, plus the host-only continue button. */
export function CrestCompleteOverview({ crest, teams, isHost, synced }: { crest: CrestAuctionDTO; teams: TeamDTO[]; isHost: boolean; synced: boolean }) {
  const crestCommand = useAuctionStore((s) => s.crestCommand);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const t = setTimeout(() => setPending(false), 5000);
    return () => clearTimeout(t);
  }, [pending]);
  const without = crest.overview?.teamsWithoutCrest ?? teams.filter((t) => !crest.teams.find((x) => x.teamId === t.id)?.crestId).map((t) => t.id);
  const unsold = crest.inventory.filter((l) => l.status === "UNSOLD");
  const proceed = () => { setPending(true); void crestCommand("CONTINUE_TO_PLAYER_AUCTION").catch(() => setPending(false)); };
  return (
    <section className="crest-card" aria-label="Crest auction results" data-testid="crest-complete-overview">
      <header><h3>Crest auction complete</h3><span>{crest.inventory.filter((l) => l.status === "SOLD").length} sold · {unsold.length} unassigned</span></header>
      <CrestDecisionSummary crest={crest} teams={teams} />
      <div className="crest-complete-grid">
        {teams.map((team) => {
          const row = crest.teams.find((t) => t.teamId === team.id);
          const lot = crest.inventory.find((l) => l.id === row?.crestId);
          const decision = row?.decision ?? (lot ? "PURCHASED" : "PENDING");
          return (
            <article key={team.id} className="crest-complete-card" data-testid="crest-complete-team" data-team-id={team.id} data-has-crest={lot ? "true" : "false"} data-decision={decision}>
              <TeamCrest crest={lot} size="md" label={lot ? lot.name : "No crest"} />
              <dl>
                <dt>Team</dt><dd style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{team.name}</dd>
                <dt>Status</dt><dd><span className="crest-badge" data-tone={decision.toLowerCase()} data-testid="crest-complete-decision">{CREST_DECISION_LABEL[decision]}</span></dd>
                <dt>Crest</dt><dd data-testid="crest-complete-crest">{lot ? lot.name : "No crest"}</dd>
                <dt>Crest spend</dt><dd data-testid="crest-complete-spend">{formatCr2(row?.crestSpentCr ?? 0)}</dd>
                <dt>Remaining purse</dt><dd data-testid="crest-complete-purse">{formatCr2(row?.remainingPurseCr ?? team.remainingBudgetCr)}</dd>
              </dl>
            </article>
          );
        })}
      </div>
      <p className="crest-team-sub" style={{ marginTop: 10, whiteSpace: "normal" }} data-testid="crest-complete-without">
        Teams without a crest: <strong>{without.length ? without.map((id) => teams.find((t) => t.id === id)?.name ?? id).join(", ") : "none"}</strong>
        {unsold.length ? ` · Unassigned crests: ${unsold.map((l) => l.name).join(", ")}` : ""}
      </p>
      <div style={{ marginTop: 12 }}>
        {isHost ? (
          <Button variant="primary" size="xl" className="crest-continue" disabled={!synced || pending || crest.overview?.canContinue === false} onClick={proceed} rightIcon={<ArrowRight size={20} aria-hidden="true" />} data-testid="continue-to-player-auction">
            CONTINUE TO PLAYER AUCTION
          </Button>
        ) : (
          <p className="crest-host" data-testid="crest-waiting-host"><Hourglass size={16} aria-hidden="true" /> <span>Waiting for the host to continue to the player auction.</span></p>
        )}
      </div>
    </section>
  );
}
