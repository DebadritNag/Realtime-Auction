"use client";
import React from "react";
import { TeamCrest } from "@/components/team/TeamCrest";
import type { CrestLotDTO, TeamDTO } from "@/types/backend";
import { CREST_STATUS_LABEL } from "@/lib/crest";

function Lot({ lot, teams }: { lot: CrestLotDTO; teams: TeamDTO[] }) {
  const owner = teams.find((t) => t.id === lot.ownerTeamId);
  return (
    <li className="crest-lot" data-testid="crest-inventory-item" data-status={lot.status} data-crest-id={lot.id} aria-label={`${lot.name}: ${CREST_STATUS_LABEL[lot.status]}`}>
      <TeamCrest crest={lot} size="md" label={lot.name} />
      <b title={lot.name}>{lot.name}</b>
      <span className="crest-lot-state">{CREST_STATUS_LABEL[lot.status]}</span>
      {lot.status === "SOLD" ? <small>{owner?.name ?? "Team"} · {lot.finalPriceLakhs} L</small> : <small>{lot.status === "UNSOLD" ? "No bids" : lot.basePriceLakhs + " L base"}</small>}
    </li>
  );
}

/** All crests with distinct AVAILABLE / LIVE / SOLD / UNSOLD states. After the first pass, unsold crests move to the UNSOLD CRESTS section. */
export function CrestInventory({ lots, teams, inventoryProcessed }: { lots: CrestLotDTO[]; teams: TeamDTO[]; inventoryProcessed: boolean }) {
  const inSection = (l: CrestLotDTO) => inventoryProcessed && (l.status === "UNSOLD" || l.buyback);
  const main = lots.filter((l) => !inSection(l));
  const unsold = lots.filter(inSection);
  return (
    <section className="crest-card" aria-label="Crest inventory" data-testid="crest-inventory">
      <header><h3>Crest inventory</h3><span>{lots.filter((l) => l.status === "SOLD").length}/{lots.length} sold</span></header>
      <div className="crest-scroll">
        <ul className="crest-inventory">{main.map((l) => <Lot key={l.id} lot={l} teams={teams} />)}</ul>
        {unsold.length ? (
          <div data-testid="unsold-crests-section">
            <h4 className="crest-subheading">UNSOLD CRESTS</h4>
            <ul className="crest-inventory">{unsold.map((l) => <Lot key={l.id} lot={l} teams={teams} />)}</ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}
