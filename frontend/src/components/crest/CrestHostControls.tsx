"use client";
import React, { useState } from "react";
import { Crown, FastForward, Flag, Play, Square } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useAuctionStore } from "@/stores/auction.store";
import type { CrestAuctionDTO, CrestHostCommand, TeamDTO } from "@/types/backend";
import { CrestDecisionSummary } from "./CrestDecisionSummary";

type Confirm = "SKIP_CREST_BUYBACK" | "END_CREST_BUYBACK" | "FORCE_COMPLETE_CREST";
const CONFIRM_TEXT: Record<Confirm, { title: string; message: string; label: string }> = {
  SKIP_CREST_BUYBACK: { title: "Skip the buyback?", message: "Unsold crests stay unassigned and cannot be bought later.", label: "Skip buyback" },
  END_CREST_BUYBACK: { title: "End the buyback?", message: "An accepted high bid on the live crest is honored. All other crests stay unassigned.", label: "End buyback" },
  FORCE_COMPLETE_CREST: { title: "Force-complete the crest auction?", message: "Every team that has not decided is marked as skipped and gets no crest. Remaining crests stay unassigned. This cannot be undone.", label: "Force complete" },
};

/** Host-only crest controls. Non-hosts only see what the host has to decide. */
export function CrestHostControls({ crest, isHost, synced, teams = [] }: { crest: CrestAuctionDTO; isHost: boolean; synced: boolean; teams?: TeamDTO[] }) {
  const crestCommand = useAuctionStore((s) => s.crestCommand);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const unsold = crest.inventory.filter((l) => l.status === "UNSOLD").length;
  const decision = crest.phase === "CREST_AUCTION" && crest.inventoryProcessed && !crest.active && crest.buyback === "NONE" && unsold > 0 && (crest.overview?.counts.pending ?? 1) > 0;
  const buyback = crest.phase === "CREST_BUYBACK";
  const live = crest.phase === "CREST_AUCTION" || crest.phase === "CREST_BUYBACK";
  const force = live && !crest.active && crest.overview?.canForceComplete === true;
  const run = (type: CrestHostCommand) => { setConfirm(null); void crestCommand(type).catch(() => {}); };
  if (!decision && !buyback && !force) return null;
  if (!isHost) {
    if (!decision && !buyback) return <div className="crest-host" data-testid="crest-host-waiting"><p>Waiting for teams to decide. The host can complete the crest auction.</p></div>;
    return <div className="crest-host" data-testid="crest-host-waiting"><p>{decision ? "Waiting for the host to start or skip the unsold crest buyback." : "Unsold crest buyback is running. The host decides when it ends."}</p></div>;
  }
  return (
    <div className="crest-host" data-testid="crest-host-controls">
      <span className="auction-host-badge"><Crown size={12} aria-hidden="true" /> Host</span>
      {decision ? (
        <>
          <p>{unsold} crest{unsold === 1 ? " is" : "s are"} unsold. Teams that have not decided can buy them back, or you can skip the buyback.</p>
          <Button variant="primary" size="sm" disabled={!synced} onClick={() => run("START_CREST_BUYBACK")} leftIcon={<Play size={14} aria-hidden="true" />} data-testid="start-crest-buyback">START UNSOLD BUYBACK</Button>
          <Button variant="secondary" size="sm" disabled={!synced} onClick={() => setConfirm("SKIP_CREST_BUYBACK")} leftIcon={<FastForward size={14} aria-hidden="true" />} data-testid="skip-crest-buyback">SKIP BUYBACK</Button>
        </>
      ) : buyback ? (
        <>
          <p>Buyback is live. End it when you are ready to move on; the remaining crests stay unassigned.</p>
          <Button variant="danger" size="sm" disabled={!synced} onClick={() => setConfirm("END_CREST_BUYBACK")} leftIcon={<Square size={14} aria-hidden="true" />} data-testid="end-crest-buyback">END BUYBACK</Button>
        </>
      ) : null}
      {force ? (
        <>
          {!decision && !buyback ? <p>The crest auction cannot finish while teams are undecided. Wait for them, or force-complete.</p> : null}
          <Button variant="danger" size="sm" disabled={!synced} onClick={() => setConfirm("FORCE_COMPLETE_CREST")} leftIcon={<Flag size={14} aria-hidden="true" />} data-testid="force-complete-crest">FORCE COMPLETE</Button>
        </>
      ) : null}
      <div style={{ flexBasis: "100%" }}><CrestDecisionSummary crest={crest} teams={teams} /></div>
      <ConfirmDialog
        isOpen={confirm !== null} onClose={() => setConfirm(null)} onConfirm={() => confirm && run(confirm)}
        title={confirm ? CONFIRM_TEXT[confirm].title : ""} message={confirm ? CONFIRM_TEXT[confirm].message : ""}
        confirmLabel={confirm ? CONFIRM_TEXT[confirm].label : "Confirm"}
      />
    </div>
  );
}
