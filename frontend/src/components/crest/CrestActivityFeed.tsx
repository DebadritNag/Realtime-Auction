"use client";
import React from "react";
import { ArrowUpRight, Ban, BadgeCheck, Shield, Gavel, SkipForward } from "lucide-react";
import type { ActivityDTO } from "@/types/backend";

interface Line { id: string; kind: "BID_PLACED" | "BID_RAISED" | "SOLD" | "ACQUIRED" | "UNSOLD" | "SKIPPED"; at: number; node: React.ReactNode }
const ICONS = { BID_PLACED: Gavel, BID_RAISED: ArrowUpRight, SOLD: BadgeCheck, ACQUIRED: Shield, UNSOLD: Ban, SKIPPED: SkipForward } as const;
const TONES = { BID_PLACED: "text-[#00ff87]", BID_RAISED: "text-[#00ff87]", SOLD: "text-[#f5c542]", ACQUIRED: "text-sky-300", UNSOLD: "text-[#fbbf24]", SKIPPED: "text-slate-400" } as const;
const timeOf = (at: number) => new Date(at).toLocaleTimeString([], { hour12: false });

/** Turns the persisted, backend-confirmed entries (newest first) into feed lines. The first bid on a crest is "placed", later ones "raised". */
export function toLines(entries: ActivityDTO[]): Line[] {
  const seen = new Set<string>();
  const lines: Line[] = [];
  for (const e of [...entries].reverse()) {
    const team = <strong>{e.teamName ?? "A team"}</strong>;
    const crest = <strong>{e.crestName ?? "the crest"}</strong>;
    if (e.kind === "CREST_BID") {
      const raised = seen.has(e.crestId ?? "");
      seen.add(e.crestId ?? "");
      lines.push({ id: e.id, kind: raised ? "BID_RAISED" : "BID_PLACED", at: e.at, node: <>{team} {raised ? "raised the bid to" : "placed a bid of"} <strong>{e.amountLakhs} Lakhs</strong> for {crest}</> });
    } else if (e.kind === "CREST_SOLD") {
      lines.push({ id: e.id + "-sold", kind: "SOLD", at: e.at, node: <>{crest} sold to {team} for <strong>{e.amountLakhs} Lakhs</strong></> });
      lines.push({ id: e.id + "-acq", kind: "ACQUIRED", at: e.at, node: <>{team} acquired {crest}</> });
    } else if (e.kind === "CREST_SKIPPED") {
      lines.push({ id: e.id, kind: "SKIPPED", at: e.at, node: e.detail === "FORCE_COMPLETED" ? <>{team} was marked as skipped by the host</> : <>{team} skipped the crest auction</> });
    } else if (e.kind === "CREST_UNSOLD") {
      lines.push({ id: e.id, kind: "UNSOLD", at: e.at, node: <>{crest} went unsold</> });
    }
  }
  return lines.reverse();
}

export function CrestActivityFeed({ entries }: { entries: ActivityDTO[] }) {
  const lines = toLines(entries);
  return (
    <section className="auction-activity" aria-label="Live crest activity" data-testid="crest-activity-feed">
      <header><h3>Live activity</h3><span>{lines.length} events</span></header>
      {lines.length === 0 ? (
        <p className="auction-activity-empty">Activity appears here as bids and sales are confirmed by the server.</p>
      ) : (
        <ol role="log" aria-live="polite">
          {lines.map((l) => {
            const Icon = ICONS[l.kind];
            return (
              <li key={l.id} data-kind={l.kind} data-testid="crest-activity-entry">
                <Icon size={14} className={TONES[l.kind]} aria-hidden="true" />
                <span className="auction-activity-text">{l.node}</span>
                <time dateTime={new Date(l.at).toISOString()}>{timeOf(l.at)}</time>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
