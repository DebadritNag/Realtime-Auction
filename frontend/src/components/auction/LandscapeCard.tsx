"use client";

import React from "react";

export interface LandscapeCardProps {
  ariaLabel: string;
  /** data-* attributes and the test id of the owning card (FC27 keeps its existing hooks). */
  attrs?: Record<string, string | undefined>;
  ovr: number;
  position: string;
  positionTestId?: string;
  /** Small markers under the position (for example the goalkeeper tag). */
  ratingExtra?: React.ReactNode;
  portrait: React.ReactNode;
  name: React.ReactNode;
  /** Club and nationality line. */
  meta?: React.ReactNode;
  /** Secondary line such as the pot and alternative positions. */
  sub?: React.ReactNode;
  /** Only fields that exist; missing data is omitted by the caller. */
  facts: { label: string; value: React.ReactNode }[];
  basePrice: React.ReactNode;
  basePriceTestId?: string;
  tag?: React.ReactNode;
  stats: React.ReactNode;
  tone?: "default" | "gold";
}

/**
 * Landscape player card for the live auction stage (about 1.4:1). Three areas:
 * A rating + position (left), B portrait + identity (middle), C attribute row (bottom, centred, equal boxes).
 * The card sizes itself from its container width (container query units), so it scales without fixed dimensions.
 */
export function LandscapeCard({ ariaLabel, attrs, ovr, position, positionTestId, ratingExtra, portrait, name, meta, sub, facts, basePrice, basePriceTestId, tag, stats, tone = "default" }: LandscapeCardProps) {
  return (
    <section className="live-player-card pc-card" data-tone={tone} aria-label={ariaLabel} {...attrs}>
      <div className="pc-rating live-player-rating">
        <strong aria-label={"Overall " + ovr}>{ovr}</strong>
        <span className="live-player-position" data-testid={positionTestId}>{position}</span>
        {ratingExtra}
      </div>
      <div className="pc-portrait-cell"><div className="pc-portrait live-player-portrait">{portrait}</div></div>
      <div className="pc-bio live-player-bio">
        <h2>{name}</h2>
        {meta ? <p className="pc-meta">{meta}</p> : null}
        {sub ? <p className="pc-sub">{sub}</p> : null}
        {facts.length ? <div className="pc-facts live-player-facts">{facts.map(f => <span key={f.label}>{f.label} <b>{f.value}</b></span>)}</div> : null}
      </div>
      <div className="pc-price live-player-price"><span>Base price <strong data-testid={basePriceTestId}>{basePrice}</strong></span>{tag}</div>
      {stats}
    </section>
  );
}
