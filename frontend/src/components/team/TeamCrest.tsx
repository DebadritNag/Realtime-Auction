"use client";
import React, { useState } from "react";
import { Shield } from "lucide-react";
import { cn } from "@/lib/utils";

export type TeamCrestSize = "xs" | "sm" | "md" | "lg" | "xl";
const SIZES: Record<TeamCrestSize, string> = { xs: "h-5 w-5", sm: "h-8 w-8", md: "h-12 w-12", lg: "h-20 w-20", xl: "h-32 w-32 sm:h-40 sm:w-40" };
export interface CrestArt { name: string; imagePath: string }

/** A crest image, or a neutral shield when the team has none (or the image cannot load). Never shows an emoji. */
export function TeamCrest({ crest, size = "sm", className, label }: { crest?: CrestArt | null; size?: TeamCrestSize; className?: string; label?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const showImage = !!crest && failed !== crest.imagePath;
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center", SIZES[size], className)}
      data-testid="team-crest"
      data-crest-state={showImage ? "owned" : "placeholder"}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={crest.imagePath} alt={label ?? crest.name} className="h-full w-full object-contain" onError={() => setFailed(crest.imagePath)} />
      ) : (
        <Shield className="h-full w-full text-[#475569]" strokeWidth={1.5} aria-label={label ?? "No crest"} role="img" />
      )}
    </span>
  );
}
