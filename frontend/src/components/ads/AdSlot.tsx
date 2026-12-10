"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ADSENSE_CLIENT, isAdRouteAllowed } from "@/lib/adsense";

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

/** Collapse the placement when no ad has been served after this long (blocked script, no network, no inventory). */
const NO_RESPONSE_TIMEOUT_MS = 10000;

interface AdSlotProps {
  /** Genuine slot ID from the AdSense dashboard. When missing, nothing renders. */
  slot?: string;
  format?: string;
  /** Maps to data-full-width-responsive. Defaults to true. */
  responsive?: boolean;
  className?: string;
}

export function AdSlot({ slot, format = "auto", responsive = true, className = "" }: AdSlotProps) {
  const pathname = usePathname();
  const insRef = useRef<HTMLModElement | null>(null);
  const pushed = useRef(false);
  const [collapsed, setCollapsed] = useState(false);
  const enabled = Boolean(slot) && isAdRouteAllowed(pathname) && !collapsed;

  useEffect(() => {
    const ins = insRef.current;
    if (!enabled || !ins) return;
    // One push per mounted <ins>: the ref survives React strict-mode effect replays and re-renders.
    if (!pushed.current) {
      pushed.current = true;
      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch {
        setCollapsed(true);
        return;
      }
    }
    const check = () => {
      if (ins.getAttribute("data-ad-status") === "unfilled") setCollapsed(true);
    };
    check();
    const observer = new MutationObserver(check);
    observer.observe(ins, { attributes: true, attributeFilter: ["data-ad-status"] });
    const timer = window.setTimeout(() => {
      if (!ins.getAttribute("data-ad-status")) setCollapsed(true);
    }, NO_RESPONSE_TIMEOUT_MS);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <aside
      aria-label="Advertisement"
      data-testid="ad-slot"
      className={`mx-auto w-full max-w-full overflow-hidden ${className}`}
      style={{ minHeight: 120 }}
    >
      <p className="mb-1 text-center text-[10px] uppercase tracking-widest text-[#64748b]">Advertisement</p>
      <ins
        ref={insRef}
        className="adsbygoogle"
        style={{ display: "block", width: "100%", maxWidth: "100%", minHeight: 90, overflow: "hidden" }}
        data-ad-client={ADSENSE_CLIENT}
        data-ad-slot={slot}
        data-ad-format={format}
        data-full-width-responsive={responsive ? "true" : "false"}
      />
    </aside>
  );
}