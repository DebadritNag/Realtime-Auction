"use client";
import React from "react";
import { useRouter } from "next/navigation";
import { Crown, LogOut } from "lucide-react";
import { ConnectionStatus } from "@/components/auction/ConnectionStatus";
import { Toaster } from "@/components/ui/Toaster";
import { useAuctionStore } from "@/stores/auction.store";
import { useConnectionStore } from "@/stores/connection.store";
import type { RoomStateDTO } from "@/types/backend";
import { CREST_PHASE_LABEL } from "@/lib/crest";
import { CrestStage } from "./CrestStage";
import { CrestBidPanel } from "./CrestBidPanel";
import { CrestTeamOverview } from "./CrestTeamOverview";
import { CrestInventory } from "./CrestInventory";
import { CrestActivityFeed } from "./CrestActivityFeed";
import { CrestHostControls } from "./CrestHostControls";
import { CrestCompleteOverview } from "./CrestCompleteOverview";
import "./crest.css";

/** The crest room: the Player Auction layout language (header, stage, bid console, activity) applied to crests. */
export function CrestAuctionScreen({ roomCode, snapshot, isHost }: { roomCode: string; snapshot: RoomStateDTO; isHost: boolean }) {
  const router = useRouter();
  const crest = snapshot.crestAuction;
  const { status: connectionStatus, latencyMs } = useConnectionStore();
  const serverTimeOffset = useAuctionStore((s) => s.serverTimeOffset);
  const synced = connectionStatus === "SYNCED";
  if (!crest) return null;
  const lots = crest.inventory;
  // Live crest, otherwise the most recently resolved one (newest activity entry) so the result stays visible between lots.
  const lastResolvedId = crest.activity.find((a) => a.kind === "CREST_SOLD" || a.kind === "CREST_UNSOLD")?.crestId;
  const lot = lots.find((l) => l.id === crest.active?.crestId) ?? lots.find((l) => l.id === lastResolvedId) ?? null;
  const complete = crest.phase === "CREST_COMPLETE";
  const exit = () => { useAuctionStore.getState().leaveAuction(); router.push("/home"); };
  return (
    <>
      <div className="auction-workspace crest-workspace" data-testid="crest-room" data-phase={crest.phase}>
        <header className="auction-header" data-testid="crest-header">
          <div className="auction-header-top">
            <div className="auction-header-title">
              <h1 data-testid="auction-name">{snapshot.room.auctionName || "Auction"}</h1>
              <span className="auction-code" data-testid="auction-room-code">{roomCode}</span>
              <span className="auction-phase" data-testid="crest-phase"><span className="auction-phase-dot" aria-hidden="true" />{CREST_PHASE_LABEL[crest.phase]}</span>
              {isHost ? <span className="auction-host-badge" data-testid="auction-host-badge"><Crown size={12} aria-hidden="true" /> Host</span> : null}
            </div>
            <div className="auction-header-actions">
              <ConnectionStatus status={connectionStatus} latencyMs={latencyMs} />
              <button type="button" onClick={exit} title="Return to dashboard (your membership is preserved)" className="auction-exit">
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" /><span>Dashboard</span>
              </button>
            </div>
          </div>
        </header>
        <div className="crest-grid">
          <div className="crest-main">
            <CrestHostControls crest={crest} isHost={isHost} synced={synced} teams={snapshot.teams} />
            {complete ? (
              <CrestCompleteOverview crest={crest} teams={snapshot.teams} isHost={isHost} synced={synced} />
            ) : (
              <>
                <CrestStage lot={lot} crest={crest} teams={snapshot.teams} />
                <CrestBidPanel crest={crest} teams={snapshot.teams} synced={synced} serverTimeOffset={serverTimeOffset} />
              </>
            )}
          </div>
          <div className="crest-side">
            <CrestTeamOverview crest={crest} teams={snapshot.teams} />
            <CrestActivityFeed entries={crest.activity} />
            <CrestInventory lots={lots} teams={snapshot.teams} inventoryProcessed={crest.inventoryProcessed} />
          </div>
        </div>
      </div>
      <Toaster />
    </>
  );
}
