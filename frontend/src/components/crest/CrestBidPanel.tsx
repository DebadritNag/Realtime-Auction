"use client";
import React, { useState } from "react";
import { AlertTriangle, Flame, X, Zap } from "lucide-react";
import { AuctionTimer } from "@/components/auction/AuctionTimer";
import { TeamCrest } from "@/components/team/TeamCrest";
import { Button } from "@/components/ui/Button";
import { CrestSkipButton } from "./CrestSkipButton";
import { useAuctionStore } from "@/stores/auction.store";
import type { CrestAuctionDTO, TeamDTO } from "@/types/backend";
import { CREST_BASE_LAKHS, formatCr2, formatCrestPrice, quickRaiseLakhs, validateCustomLakhs } from "@/lib/crest";

/** Why this viewer cannot bid right now (null when they can). The frontend only explains; the backend decides. */
export function bidBlockReason(crest: CrestAuctionDTO, synced: boolean): string | null {
  const a = crest.active;
  const v = crest.viewer;
  if (v.decision === "SKIPPED") return "You skipped the crest auction. Bidding is disabled for your team.";
  if (v.ownCrestId) return "Your team already owns a crest. Bidding is disabled for the remaining crests.";
  if (!synced) return "Waiting for the live connection.";
  if (!a || !a.biddingOpen) return "Bidding is not open right now.";
  if (a.highestBidderTeamId === v.teamId) return "You are the highest bidder.";
  const me = crest.teams.find((t) => t.teamId === v.teamId);
  if (a.buyback && !me?.eligible) return "Buyback is only open to teams without a crest.";
  if (!v.canBid) return "Your remaining purse is too low for the next bid.";
  return null;
}

export function CrestBidPanel({ crest, teams, synced, serverTimeOffset }: { crest: CrestAuctionDTO; teams: TeamDTO[]; synced: boolean; serverTimeOffset: number }) {
  const placeCrestBid = useAuctionStore((s) => s.placeCrestBid);
  const bidError = useAuctionStore((s) => s.bidErrorNotice);
  const clearBidError = useAuctionStore((s) => s.clearBidError);
  const [custom, setCustom] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);
  const active = crest.active;
  const me = teams.find((t) => t.id === crest.viewer.teamId);
  const highest = teams.find((t) => t.id === active?.highestBidderTeamId);
  const minimum = active?.minimumNextBidLakhs ?? CREST_BASE_LAKHS;
  const maximum = crest.viewer.maximumPermittedBidLakhs;
  const reason = bidBlockReason(crest, synced);
  const enabled = reason === null;
  const submit = (amount: number) => { clearBidError(); setCustomError(null); placeCrestBid(amount); };
  const submitCustom = (event: React.FormEvent) => {
    event.preventDefault();
    if (!enabled) return;
    const result = validateCustomLakhs(custom, minimum, maximum);
    if (!result.ok) { setCustomError(result.message); return; }
    submit(result.amount);
    setCustom("");
  };
  const ownCrest = crest.inventory.find((l) => l.id === crest.viewer.ownCrestId);
  return (
    <section className="auction-bid-console" aria-label="Live crest bidding" data-testid="crest-bid-panel">
      <div className="auction-metrics">
        <div className="auction-current-bid w-full rounded-2xl bg-[#0e121a] border border-[#242c3d] p-4 relative overflow-hidden">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-widest text-[#94a3b8] mb-1">
            <span className="flex items-center gap-1.5"><Flame className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> CURRENT BID</span>
            {highest && highest.id === crest.viewer.teamId ? (
              <span className="text-[#00ff87] bg-[#00ff87]/15 border border-[#00ff87]/30 px-2 py-0.5 rounded text-[10px] font-black">YOU ARE LEADING</span>
            ) : <span className="text-[10px]">{highest ? "ACTIVE BID" : "OPENING BID"}</span>}
          </div>
          <div className="my-1">
            <span className="text-4xl sm:text-5xl font-black font-mono tracking-tight text-[#f8fafc]" data-testid="crest-current-bid">{active ? formatCr2(active.currentBidCr) : "--"}</span>
            {active ? <span className="block text-xs font-bold text-[#94a3b8]" data-testid="crest-current-bid-lakhs">{active.currentBidLakhs} Lakhs</span> : null}
          </div>
          <div className="crest-bidder" data-testid="crest-highest-bidder">
            {highest ? (
              <>
                <TeamCrest crest={crest.inventory.find((l) => l.id === crest.teams.find((t) => t.teamId === highest.id)?.crestId)} size="sm" />
                <div style={{ minWidth: 0 }}>
                  <strong className="block">{highest.name}</strong>
                  <small className="block">@{highest.managerUsername || "manager"} · purse {formatCr2(crest.teams.find((t) => t.teamId === highest.id)?.remainingPurseCr ?? highest.remainingBudgetCr)}</small>
                </div>
              </>
            ) : <span className="text-[#64748b] italic text-xs">{active ? "No bids placed yet" : "No crest is live"}</span>}
          </div>
        </div>
        <div data-testid="crest-timer">
          <AuctionTimer endsAt={active?.endsAt ?? null} serverTimeOffset={serverTimeOffset} synced={synced} remainingTimeMs={active?.remainingTimeMs ?? null} />
        </div>
      </div>
      <div className="auction-bid-actions crest-bid-actions">
        {bidError ? (
          <div className="auction-bid-error" role="alert" data-testid="crest-bid-error">
            <AlertTriangle size={15} aria-hidden="true" /><span>{bidError}</span>
            <button type="button" onClick={clearBidError} aria-label="Dismiss message"><X size={14} aria-hidden="true" /></button>
          </div>
        ) : null}
        <div className="auction-primary-actions">
          <Button variant="primary" className="auction-main-bid" onClick={() => submit(minimum)} disabled={!enabled || minimum > maximum} leftIcon={<Zap size={19} aria-hidden="true" />} data-testid="crest-bid-min">
            {enabled ? `Bid ${minimum} Lakhs` : "Bidding unavailable"}
          </Button>
        </div>
        <div className="auction-quick-heading"><span>Quick raise</span><span>Steps of 5 Lakhs</span></div>
        <div className="crest-quick" role="group" aria-label="Quick raise in Lakhs">
          {quickRaiseLakhs.map((delta) => {
            const amount = (active?.currentBidLakhs ?? CREST_BASE_LAKHS) + delta;
            return (
              <button type="button" key={delta} disabled={!enabled || amount < minimum || amount > maximum} onClick={() => submit(amount)} data-testid={"crest-quick-" + delta} aria-label={`Bid ${amount} Lakhs (+${delta} Lakhs)`}>
                <strong>+{delta}</strong><span>{amount} L</span>
              </button>
            );
          })}
        </div>
        <form className="crest-custom" onSubmit={submitCustom}>
          <input
            type="text" inputMode="numeric" value={custom} disabled={!enabled} placeholder={`Custom bid in Lakhs (min ${minimum})`}
            aria-label="Custom bid in Lakhs" data-testid="crest-custom-input"
            onChange={(e) => { setCustom(e.target.value); setCustomError(null); }}
          />
          <Button type="submit" variant="secondary" disabled={!enabled} data-testid="crest-custom-submit">Place bid</Button>
        </form>
        {customError ? <p className="crest-field-error" role="alert" data-testid="crest-custom-error">{customError}</p> : null}
        {reason ? <p className="crest-reason" data-testid="crest-bid-disabled-reason">{reason}{ownCrest ? ` (${ownCrest.name})` : ""}</p> : null}
        <CrestSkipButton crest={crest} synced={synced} />
        <dl className="auction-bid-limits">
          <div><dt>Next minimum</dt><dd>{active ? formatCrestPrice(minimum) : "--"}</dd></div>
          <div><dt>Your purse</dt><dd data-testid="crest-my-purse">{formatCr2(crest.teams.find((t) => t.teamId === crest.viewer.teamId)?.remainingPurseCr ?? me?.remainingBudgetCr ?? 0)}</dd></div>
          <div><dt>Permitted maximum</dt><dd>{maximum} Lakhs</dd></div>
        </dl>
        <p className="auction-bid-rules">Base price 50 Lakhs. Bids rise in steps of 5 Lakhs. Each team can own one crest.</p>
      </div>
    </section>
  );
}
