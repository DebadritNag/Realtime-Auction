"use client";
import React, { useState } from "react";
import { Shield } from "lucide-react";
import { cn } from "@/lib/utils";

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
  const logo = team?.logo ?? "";
  const logoIsImage = /^(https?:\/\/|\/)/.test(logo);
  const state = identityMode ? "icon" : showImage ? "owned" : "placeholder";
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
      ) : (
        <Shield className="h-full w-full text-[#475569]" strokeWidth={1.5} aria-label={label ?? "No crest"} role="img" />
      )}
    </span>
  );
}
