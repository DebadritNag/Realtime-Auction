"use client";
import React, { useState } from "react";
import { Crown, FastForward, Play, Square } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useAuctionStore } from "@/stores/auction.store";
import type { CrestAuctionDTO, CrestHostCommand } from "@/types/backend";

/** Host-only crest controls. Non-hosts only see what the host has to decide. */
export function CrestHostControls({ crest, isHost, synced }: { crest: CrestAuctionDTO; isHost: boolean; synced: boolean }) {
  const crestCommand = useAuctionStore((s) => s.crestCommand);
  const [confirm, setConfirm] = useState<"SKIP_CREST_BUYBACK" | "END_CREST_BUYBACK" | null>(null);
  const unsold = crest.inventory.filter((l) => l.status === "UNSOLD").length;
  const decision = crest.phase === "CREST_AUCTION" && crest.inventoryProcessed && !crest.active && crest.buyback === "NONE" && unsold > 0;
  const buyback = crest.phase === "CREST_BUYBACK";
  const run = (type: CrestHostCommand) => { setConfirm(null); void crestCommand(type).catch(() => {}); };
  if (!decision && !buyback) return null;
  if (!isHost) {
    return <div className="crest-host" data-testid="crest-host-waiting"><p>{decision ? "Waiting for the host to start or skip the unsold crest buyback." : "Unsold crest buyback is running. The host decides when it ends."}</p></div>;
  }
  return (
    <div className="crest-host" data-testid="crest-host-controls">
      <span className="auction-host-badge"><Crown size={12} aria-hidden="true" /> Host</span>
      {decision ? (
        <>
          <p>{unsold} crest{unsold === 1 ? " is" : "s are"} unsold. Teams without a crest can buy them back, or you can skip the buyback.</p>
          <Button variant="primary" size="sm" disabled={!synced} onClick={() => run("START_CREST_BUYBACK")} leftIcon={<Play size={14} aria-hidden="true" />} data-testid="start-crest-buyback">START UNSOLD BUYBACK</Button>
          <Button variant="secondary" size="sm" disabled={!synced} onClick={() => setConfirm("SKIP_CREST_BUYBACK")} leftIcon={<FastForward size={14} aria-hidden="true" />} data-testid="skip-crest-buyback">SKIP BUYBACK</Button>
        </>
      ) : (
        <>
          <p>Buyback is live. End it when you are ready to move on; the remaining crests stay unassigned.</p>
          <Button variant="danger" size="sm" disabled={!synced} onClick={() => setConfirm("END_CREST_BUYBACK")} leftIcon={<Square size={14} aria-hidden="true" />} data-testid="end-crest-buyback">END BUYBACK</Button>
        </>
      )}
      <ConfirmDialog
        isOpen={confirm !== null} onClose={() => setConfirm(null)} onConfirm={() => confirm && run(confirm)}
        title={confirm === "SKIP_CREST_BUYBACK" ? "Skip the buyback?" : "End the buyback?"}
        message={confirm === "SKIP_CREST_BUYBACK" ? "Unsold crests stay unassigned and cannot be bought later." : "An accepted high bid on the live crest is honored. All other crests stay unassigned."}
        confirmLabel={confirm === "SKIP_CREST_BUYBACK" ? "Skip buyback" : "End buyback"}
      />
    </div>
  );
}
