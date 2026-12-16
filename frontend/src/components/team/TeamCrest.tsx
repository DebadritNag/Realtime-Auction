"use client";
import React, { useState } from "react";
import { Shield } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuctionStore } from "@/stores/auction.store";

export type TeamCrestSize = "xs" | "sm" | "md" | "lg" | "xl";
const SIZES: Record<TeamCrestSize, string> = { xs: "h-5 w-5", sm: "h-8 w-8", md: "h-12 w-12", lg: "h-20 w-20", xl: "h-32 w-32 sm:h-40 sm:w-40" };
const EMOJI_SIZES: Record<TeamCrestSize, string> = { xs: "text-sm", sm: "text-lg", md: "text-2xl", lg: "text-4xl", xl: "text-6xl" };
export interface CrestArt { name: string; imagePath: string }
/** The identity fields of a team. `crestEnabled` comes from the backend room settings; `crest` is that team's own purchased crest. */
export interface TeamIdentity { name?: string; logo?: string; crestEnabled?: boolean; crest?: CrestArt | null }

/**
 * Shared team identity. Pass `team` for team identity everywhere in the player auction:
 *  - crest ON + team owns a crest -> that crest image (never the emoji, never another team's crest)
 *  - crest ON + no crest bought   -> neutral unassigned shield
 *  - crest OFF                    -> the existing Join Team icon (emoji or image URL), unchanged
 * Pass `crest` directly (crest room) to show a crest image or the neutral shield.
 */
export function TeamCrest({ team, crest: crestProp, size = "sm", className, label }: { team?: TeamIdentity | null; crest?: CrestArt | null; size?: TeamCrestSize; className?: string; label?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const identityMode = !!team && !team.crestEnabled && !crestProp;
  const crest = crestProp ?? (team?.crestEnabled ? team.crest : null);
  const showImage = !identityMode && !!crest && failed !== crest.imagePath;
  // An owned crest whose image fails to load shows its name, never the generic shield.
  const ownedText = !identityMode && !!crest && failed === crest.imagePath;
  const logo = team?.logo ?? "";
  const logoIsImage = /^(https?:\/\/|\/)/.test(logo);
  const state = identityMode ? "icon" : showImage || ownedText ? "owned" : "placeholder";
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center leading-none", identityMode && !logoIsImage ? EMOJI_SIZES[size] : "", SIZES[size], className)}
      data-testid="team-crest"
      data-crest-state={state}
    >
      {identityMode ? (
        logoIsImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logo} alt={label ?? team?.name ?? ""} className="h-full w-full object-contain" />
        ) : (
          <span aria-hidden="true">{logo}</span>
        )
      ) : showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={crest!.imagePath} alt={label ?? crest!.name} className="h-full w-full object-contain" onError={() => setFailed(crest!.imagePath)} />
      ) : ownedText ? (
        <span className="max-w-full truncate text-[9px] font-black uppercase text-[#cbd5e1]" title={crest!.name}>{crest!.name}</span>
      ) : (
        <Shield className="h-full w-full text-[#475569]" strokeWidth={1.5} aria-label={label ?? "No crest"} role="img" />
      )}
    </span>
  );
}

/** Pages that hold their own team list (results) provide it so TeamMark resolves identity from it instead of the live store. */
export const TeamIdentityContext = React.createContext<(TeamIdentity & { id?: string })[] | null>(null);

/**
 * Team identity resolved at render time from the live team list, by team id (preferred) or exact team name.
 * Never reads a copied logo. Unknown team: neutral shield when Crest Auction is ON, nothing when it is OFF.
 */
export function TeamMark({ teamId, teamName, size = "xs", className }: { teamId?: string; teamName?: string; size?: TeamCrestSize; className?: string }) {
  const storeTeams = useAuctionStore((s) => s.teams);
  const provided = React.useContext(TeamIdentityContext);
  const teams = provided ?? storeTeams;
  const team = (teamId ? teams.find((t) => (t as { id?: string }).id === teamId) : undefined) ?? (teamName ? teams.find((t) => t.name === teamName) : undefined);
  // Crest OFF: name-only surfaces stay exactly as they were (no icon added).
  if (team && !team.crestEnabled) return null;
  if (team) return <TeamCrest team={team} size={size} className={cn("mr-1 align-middle", className)} />;
  if (teams.some((t) => t.crestEnabled)) return <TeamCrest team={{ crestEnabled: true, crest: null }} size={size} className={cn("mr-1 align-middle", className)} />;
  return null;
}
