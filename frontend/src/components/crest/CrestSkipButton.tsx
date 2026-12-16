"use client";
import React, { useEffect, useState } from "react";
import { Ban, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useAuctionStore } from "@/stores/auction.store";
import type { CrestAuctionDTO } from "@/types/backend";

const BLOCKED: Record<string, string> = {
  CREST_PHASE_INVALID: "Skipping is not available in this phase.",
  CREST_ALREADY_OWNED: "Your team already owns a crest.",
  CREST_TEAM_SKIPPED: "You have skipped the crest auction.",
  CREST_SKIP_WHILE_HIGHEST: "You are the highest bidder on the live crest and cannot skip.",
};

/** Why SKIP CREST is unavailable (null when it can be used). The backend remains the authority. */
export function skipBlockReason(crest: CrestAuctionDTO, synced: boolean): string | null {
  const v = crest.viewer;
  if (v.decision !== "PENDING") return null;
  if (!synced) return "Waiting for the live connection.";
  if (v.canSkip) return null;
  return (v.skipBlockedReason && BLOCKED[v.skipBlockedReason]) || "Skipping is not available right now.";
}

/** SKIP CREST with a confirmation step. Once decided, shows the final status instead of the button. */
export function CrestSkipButton({ crest, synced }: { crest: CrestAuctionDTO; synced: boolean }) {
  const skipCrest = useAuctionStore((s) => s.skipCrest);
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const decision = crest.viewer.decision;
  useEffect(() => { if (decision !== "PENDING") { setSending(false); setOpen(false); } }, [decision]);
  useEffect(() => {
    if (!sending) return;
    const t = setTimeout(() => setSending(false), 5000);
    return () => clearTimeout(t);
  }, [sending]);
  if (decision === "SKIPPED") {
    return <p className="crest-decision-note" data-tone="skipped" data-testid="crest-skipped-note"><Ban size={14} aria-hidden="true" /> You skipped the crest auction. Your purse is untouched and you cannot bid on crests.</p>;
  }
  if (decision === "PURCHASED") {
    return <p className="crest-decision-note" data-tone="owned" data-testid="crest-purchased-note"><CheckCircle2 size={14} aria-hidden="true" /> Your crest decision is complete.</p>;
  }
  const reason = skipBlockReason(crest, synced);
  const disabled = reason !== null || sending;
  const confirm = () => { setOpen(false); setSending(true); void skipCrest().catch(() => setSending(false)); };
  return (
    <div className="crest-skip" data-testid="crest-skip">
      <Button variant="secondary" className="crest-skip-button" disabled={disabled} onClick={() => setOpen(true)} leftIcon={<Ban size={16} aria-hidden="true" />} data-testid="crest-skip-button">
        SKIP CREST
      </Button>
      {reason ? <p className="crest-skip-reason" data-testid="crest-skip-reason">{reason}</p> : <p className="crest-skip-hint">Not interested in a crest? Skip to leave the crest auction. This cannot be undone.</p>}
      <ConfirmDialog
        isOpen={open} onClose={() => setOpen(false)} onConfirm={confirm}
        title="Skip the crest auction?"
        message="Your team will not get a crest and cannot bid on crests or join the buyback. Nothing is deducted from your purse. This cannot be undone."
        confirmLabel="Skip crest" variant="primary"
      />
    </div>
  );
}
