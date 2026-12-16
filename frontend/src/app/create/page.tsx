"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useRoomStore } from "@/stores/room.store";
import { useAuthStore } from "@/stores/auth.store";
import { RoomSettings } from "@/types";
import { PlayerCatalogPreview } from "@/components/room/PlayerCatalogPreview";
import { Fc26ImportPanel } from "@/components/fc26/Fc26ImportPanel";
import { Fc27DatabasePanel } from "@/components/fc27/Fc27DatabasePanel";
import { Database, Lock } from "lucide-react";

// Retention rules are fixed by the server; shown here read-only.
const RETENTION_PRICE_CR = 15;
const RETENTION_MAX_PER_TEAM = 3;
const RETENTION_MIN_PER_TEAM = 0;
const FC26_MIN_BASE_PRICE_CR = 1;

export default function CreateRoomPage() {
  const router = useRouter();
  const { createRoom, isLoading: storeLoading, error: storeError } = useRoomStore();
  const { user } = useAuthStore();

  const [formData, setFormData] = useState<RoomSettings>({
    auctionName: "Super League Football Auction 2026",
    numberOfTeams: 6,
    startingBudget: 200,
    minSquadSize: 11,
    maxSquadSize: 18,
    playerTimerSeconds: 15,
    antiSnipingEnabled: true,
    antiSnipingThresholdSeconds: 5,
    timerResetDurationSeconds: 6,
    minPlayerBasePrice: 5,
    playerPoolSource: "default",
    retentionEnabled: false,
    crestAuctionEnabled: false,
    crestCount: 12,
    filters: {
      minOvr: 84,
      maxOvr: 93,
      gkCount: 6,
      defCount: 16,
      midCount: 20,
      attCount: 18,
    },
  });

  const [validationError, setValidationError] = useState<string | null>(null);
  const [sourceNotice, setSourceNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // null = unknown (not loaded or unavailable); 0 = catalog is empty.
  const [fc26Total, setFc26Total] = useState<number | null>(null);
  const [fc27Total, setFc27Total] = useState<number | null>(null);
  // Remembered so leaving FC26 restores the floor price the user had chosen.
  const [savedMinBasePrice, setSavedMinBasePrice] = useState(5);

  const handleSourceSelect = (source: "default" | "csv" | "custom" | "fc26" | "fc27") => {
    if (source === 'csv' || source === 'custom') {setSourceNotice('Only the configured server player catalogs are available.'); return;}
    if (formData.retentionEnabled && source !== 'fc26' && source !== 'fc27') {
      setSourceNotice('Player Retention uses the FC26 or FC27 database. Turn retention off to choose another source.');
      return;
    }
    setSourceNotice(null);
    setFormData(prev => {
      const fixedPrice = prev.playerPoolSource === 'fc26' || prev.playerPoolSource === 'fc27';
      if (source === 'fc26' || source === 'fc27') {
        if (!fixedPrice) setSavedMinBasePrice(prev.minPlayerBasePrice);
        return {...prev, playerPoolSource: source, minPlayerBasePrice: FC26_MIN_BASE_PRICE_CR};
      }
      return {...prev, playerPoolSource: 'default',
        minPlayerBasePrice: fixedPrice ? savedMinBasePrice : prev.minPlayerBasePrice};
    });
  };

  const handleRetentionToggle = (enabled: boolean) => {
    setSourceNotice(null);
    setFormData(prev => {
      if (!enabled) return {...prev, retentionEnabled: false};
      if (prev.playerPoolSource !== 'fc26' && prev.playerPoolSource !== 'fc27') setSavedMinBasePrice(prev.minPlayerBasePrice);
      return {...prev, retentionEnabled: true, playerPoolSource: prev.playerPoolSource === 'fc27' ? 'fc27' : 'fc26',
        minPlayerBasePrice: FC26_MIN_BASE_PRICE_CR};
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    if (!formData.auctionName.trim()) {
      setValidationError("Auction Room Name is required.");
      return;
    }
    if (formData.numberOfTeams < 2 || formData.numberOfTeams > 16) {
      setValidationError("Number of teams must be between 2 and 16.");
      return;
    }
    if (formData.startingBudget < 10) {
      setValidationError("Starting budget must be at least ₹10 Cr.");
      return;
    }
    if (formData.minSquadSize > formData.maxSquadSize) {
      setValidationError("Min squad size cannot exceed max squad size.");
      return;
    }
    if (formData.playerPoolSource === "fc26" && fc26Total === 0) {
      setValidationError("The FC26 database is empty. Import it before creating an FC26 auction.");
      return;
    }

    if (formData.playerPoolSource === "fc27" && fc27Total === 0) {
      setValidationError("The FC27 database is empty. Check the server dataset before creating an FC27 auction.");
      return;
    }
    if (formData.startingBudget < formData.minSquadSize * formData.minPlayerBasePrice) {
      setValidationError(
        `Starting budget (₹${formData.startingBudget} Cr) cannot fund minimum squad (${formData.minSquadSize} × ₹${formData.minPlayerBasePrice} Cr = ₹${
          formData.minSquadSize * formData.minPlayerBasePrice
        } Cr).`
      );
      return;
    }
    if (
      formData.antiSnipingEnabled &&
      formData.timerResetDurationSeconds < formData.antiSnipingThresholdSeconds
    ) {
      setValidationError("Timer extension duration must be greater than or equal to trigger threshold.");
      return;
    }

    try {
      setIsSubmitting(true);
      const roomCode = await createRoom(formData);
      if (roomCode) {
        router.push(`/room/${roomCode}`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to create room.";
      setValidationError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const activeLoading = isSubmitting || storeLoading;
  const displayError = validationError || storeError;

  return (
    <div className="flex-1 w-full min-h-[calc(100vh-58px)] grid grid-cols-1 lg:grid-cols-[1.12fr_1fr]">
      {/* LEFT COLUMN: Immersive Football Visual & Value Propositions (Full-bleed from left screen edge to form) */}
      <section className="relative w-full min-h-[620px] lg:min-h-full overflow-hidden flex flex-col justify-between p-6 sm:p-10 lg:pl-12 lg:pr-8 xl:pl-16 xl:pr-10 2xl:pl-20 py-8 xl:py-12">
        {/* Full-bleed Brighter Background Image Layer */}
        <div
          className="absolute inset-0 bg-cover bg-no-repeat pointer-events-none"
          style={{
            backgroundImage: "url('/images/create-room-left.png')",
            backgroundPosition: "center center",
            filter: "brightness(1.22) contrast(1.08)",
          }}
        />

        {/* Controlled Directional Gradient: Darker on left where text lives, translucent on right where stadium & football are */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              "linear-gradient(90deg, rgba(2, 13, 21, 0.72) 0%, rgba(2, 13, 21, 0.48) 42%, rgba(2, 13, 21, 0.16) 72%, rgba(2, 13, 21, 0.04) 100%), linear-gradient(180deg, rgba(2, 13, 21, 0.20) 0%, transparent 45%, rgba(2, 13, 21, 0.65) 100%)",
          }}
        />

        {/* Soft Ambient Neon Glow */}
        <div className="absolute -left-20 top-1/4 w-96 h-96 bg-[#00F5A0]/10 rounded-full blur-3xl pointer-events-none" />

        {/* Left Top / Middle Content Area */}
        <div className="relative z-10 space-y-6 max-w-xl">
          {/* Eyebrow Tag */}
          <div className="inline-flex items-center space-x-2">
            <span className="text-[11px] font-bold tracking-[0.25em] text-[#22BDF6] uppercase">
              CREATE AUCTION ROOM
            </span>
          </div>

          {/* Giant Typography Headline */}
          <h1 className="text-4xl sm:text-5xl xl:text-[54px] font-black uppercase tracking-tight leading-[1.03] text-white drop-shadow-md">
            YOUR LEAGUE.
            <br />
            YOUR RULES.
            <br />
            <span className="text-[#00F5A0] drop-shadow-[0_0_20px_rgba(0,245,160,0.4)]">
              BIGGER GAMES.
            </span>
          </h1>

          {/* Subtitle Paragraph */}
          <p className="text-sm sm:text-base text-[#9EB3C7] font-normal leading-relaxed max-w-lg">
            Set up your auction. Invite your friends. Build your dream squad and create unforgettable football battles.
          </p>

          {/* 4 Key Feature Badges Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4">
            {/* Feature 1 */}
            <div className="flex flex-col space-y-1.5 p-2 rounded-lg bg-[#081725]/40 border border-[#22BDF6]/10 backdrop-blur-sm">
              <div className="w-8 h-8 rounded-md bg-[#00F5A0]/10 border border-[#00F5A0]/30 flex items-center justify-center text-[#00F5A0]">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path
                    d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  ></path>
                </svg>
              </div>
              <span className="text-[11px] font-bold text-white uppercase tracking-wider">
                CUSTOM BUDGETS
              </span>
              <span className="text-[10px] text-[#7E92A5] leading-tight">
                Set your spending limits
              </span>
            </div>

            {/* Feature 2 */}
            <div className="flex flex-col space-y-1.5 p-2 rounded-lg bg-[#081725]/40 border border-[#22BDF6]/10 backdrop-blur-sm">
              <div className="w-8 h-8 rounded-md bg-[#00F5A0]/10 border border-[#00F5A0]/30 flex items-center justify-center text-[#00F5A0]">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path
                    d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  ></path>
                </svg>
              </div>
              <span className="text-[11px] font-bold text-white uppercase tracking-wider">
                SQUAD CONTROL
              </span>
              <span className="text-[10px] text-[#7E92A5] leading-tight">
                Define team size &amp; roles
              </span>
            </div>

            {/* Feature 3 */}
            <div className="flex flex-col space-y-1.5 p-2 rounded-lg bg-[#081725]/40 border border-[#22BDF6]/10 backdrop-blur-sm">
              <div className="w-8 h-8 rounded-md bg-[#00F5A0]/10 border border-[#00F5A0]/30 flex items-center justify-center text-[#00F5A0]">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path
                    d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  ></path>
                </svg>
              </div>
              <span className="text-[11px] font-bold text-white uppercase tracking-wider">
                ANTI-SNIPING
              </span>
              <span className="text-[10px] text-[#7E92A5] leading-tight">
                Fair and competitive
              </span>
            </div>

            {/* Feature 4 */}
            <div className="flex flex-col space-y-1.5 p-2 rounded-lg bg-[#081725]/40 border border-[#22BDF6]/10 backdrop-blur-sm">
              <div className="w-8 h-8 rounded-md bg-[#00F5A0]/10 border border-[#00F5A0]/30 flex items-center justify-center text-[#00F5A0]">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <circle cx="12" cy="12" r="9"></circle>
                  <path d="M12 6v6l4 2" strokeLinecap="round" strokeLinejoin="round"></path>
                </svg>
              </div>
              <span className="text-[11px] font-bold text-white uppercase tracking-wider">
                REAL-TIME ACTION
              </span>
              <span className="text-[10px] text-[#7E92A5] leading-tight">
                Keep the game exciting
              </span>
            </div>
          </div>
        </div>

        {/* Left Bottom Slogan & Motivational Quote */}
        <div className="relative z-10 pt-10 flex items-end justify-between">
          {/* Handwritten Script Callout */}
          <div className="transform -rotate-6 select-none">
            <p className="font-script text-3xl sm:text-4xl text-white tracking-wide leading-none drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
              Bid
              <br />
              Build
              <br />
              <span className="relative inline-block text-white">
                Dominate
                <span className="absolute left-0 bottom-[-4px] w-full h-[4px] bg-[#00F5A0] rounded-full shadow-[0_0_8px_#00F5A0]"></span>
              </span>
            </p>
          </div>

          {/* Locker Tunnel Inscription Quote */}
          <div className="text-right hidden sm:block opacity-35 max-w-[160px]">
            <p className="text-[13px] font-black uppercase tracking-wider text-slate-300 leading-tight">
              GREAT MANAGERS BUILD GREAT STORIES
            </p>
          </div>
        </div>
      </section>

      {/* RIGHT COLUMN: Auction Configuration Form (Directly adjacent to Left Hero) */}
      <section className="w-full p-4 sm:p-6 lg:p-8 xl:p-12 flex flex-col justify-center bg-[#020D15]/85 backdrop-blur-md border-l border-[rgba(95,135,164,0.12)]">
        <form className="space-y-4 max-w-[760px] mx-auto w-full" onSubmit={handleSubmit}>
          {/* Feedback / Alert Notice */}
          {displayError && (
            <div className="rounded-lg bg-red-950/40 border border-red-500/50 p-3 text-xs text-red-200 flex items-center justify-between animate-notice">
              <div className="flex items-center space-x-2">
                <svg className="w-4 h-4 text-red-400 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <circle cx="12" cy="12" r="9"></circle>
                  <line x1="12" y1="8" x2="12" y2="12"></line>
                  <line x1="12" y1="16" x2="12.01" y2="16"></line>
                </svg>
                <span>{displayError}</span>
              </div>
              <button
                type="button"
                onClick={() => setValidationError(null)}
                className="text-red-400 hover:text-white text-sm font-bold ml-2"
              >
                ✕
              </button>
            </div>
          )}

          {sourceNotice && (
            <div className="rounded-lg bg-cyan-950/40 border border-[#22BDF6]/40 p-2.5 text-xs text-cyan-200 flex items-center justify-between">
              <span>{sourceNotice}</span>
              <button
                type="button"
                onClick={() => setSourceNotice(null)}
                className="text-cyan-400 hover:text-white text-xs font-bold ml-2"
              >
                ✕
              </button>
            </div>
          )}

          {/* BEGIN: FormCard1 - Identity & Participants */}
          <div className="rounded-xl bg-[#081725] subtle-card-border p-4 sm:p-5 shadow-xl transition-all hover:border-[#7495B2]/40">
            {/* Header with step counter */}
            <div className="flex items-center space-x-3 mb-3.5">
              <span className="w-6 h-6 rounded-md bg-[#00F5A0]/20 text-[#00F5A0] border border-[#00F5A0]/40 flex items-center justify-center text-xs font-bold shadow-[0_0_8px_rgba(0,245,160,0.2)]">
                1
              </span>
              <div>
                <h2 className="text-xs sm:text-[13px] font-extrabold uppercase tracking-wide text-white">
                  AUCTION IDENTITY &amp; PARTICIPANTS
                </h2>
                <p className="text-[11px] text-[#7E92A5]">
                  Give your auction a name and set the basic details.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {/* Room Name Input */}
              <div>
                <label
                  htmlFor="auction-room-name"
                  className="block text-[10px] font-bold text-[#8FA5B8] uppercase tracking-wider mb-1"
                >
                  AUCTION ROOM NAME
                </label>
                <input
                  id="auction-room-name"
                  className="w-full h-10 px-3.5 rounded-lg bg-[#0A1724] border border-[#7495B2]/25 text-sm text-white focus:ring-1 focus:ring-[#00F5A0] focus:border-[#00F5A0] transition-colors outline-none"
                  type="text"
                  value={formData.auctionName}
                  onChange={(e) =>
                    setFormData({ ...formData, auctionName: e.target.value })
                  }
                  required
                />
              </div>

              {/* Teams & Budget Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Number of Teams */}
                <div>
                  <label
                    htmlFor="number-of-teams"
                    className="block text-[10px] font-bold text-[#8FA5B8] uppercase tracking-wider mb-1"
                  >
                    NUMBER OF TEAMS (2 – 16)
                  </label>
                  <div className="relative flex items-center">
                    <span className="absolute left-3 text-[#7E92A5] pointer-events-none">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                        <path
                          d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        ></path>
                      </svg>
                    </span>
                    <input
                      id="number-of-teams"
                      className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#0A1724] border border-[#7495B2]/25 text-sm text-white focus:ring-1 focus:ring-[#00F5A0] focus:border-[#00F5A0] outline-none"
                      max={16}
                      min={2}
                      type="number"
                      value={formData.numberOfTeams}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          numberOfTeams: parseInt(e.target.value) || 2,
                        })
                      }
                      required
                    />
                  </div>
                </div>

                {/* Starting Budget */}
                <div>
                  <label
                    htmlFor="starting-budget"
                    className="block text-[10px] font-bold text-[#8FA5B8] uppercase tracking-wider mb-1"
                  >
                    STARTING BUDGET / PURSE (IN ₹ CR)
                  </label>
                  <div className="relative flex items-center">
                    <span className="absolute left-3 text-[#7E92A5] pointer-events-none">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                        <path
                          d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        ></path>
                      </svg>
                    </span>
                    <input
                      id="starting-budget"
                      className="w-full h-10 pl-9 pr-14 rounded-lg bg-[#0A1724] border border-[#7495B2]/25 text-sm text-white focus:ring-1 focus:ring-[#00F5A0] focus:border-[#00F5A0] outline-none"
                      type="number"
                      min={10}
                      value={formData.startingBudget}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          startingBudget: parseInt(e.target.value) || 0,
                        })
                      }
                      required
                    />
                    <span className="absolute right-3 text-xs font-semibold text-[#7E92A5] pointer-events-none">
                      ₹ CR
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
          {/* END: FormCard1 */}

          {/* BEGIN: FormCard2 - Squad Quotas & Bid Timer */}
          <div className="rounded-xl bg-[#081725] subtle-card-border p-4 sm:p-5 shadow-xl transition-all hover:border-[#7495B2]/40">
            {/* Header with step counter */}
            <div className="flex items-center space-x-3 mb-3.5">
              <span className="w-6 h-6 rounded-md bg-[#22BDF6]/20 text-[#22BDF6] border border-[#22BDF6]/40 flex items-center justify-center text-xs font-bold shadow-[0_0_8px_rgba(34,189,246,0.2)]">
                2
              </span>
              <div>
                <h2 className="text-xs sm:text-[13px] font-extrabold uppercase tracking-wide text-white">
                  SQUAD QUOTAS &amp; BID TIMER
                </h2>
                <p className="text-[11px] text-[#7E92A5]">
                  Define squad size, timer settings and base price.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {/* 3 Columns: Min, Max, Timer */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="min-squad-size"
                    className="block text-[10px] font-bold text-[#8FA5B8] uppercase tracking-wider mb-1 truncate"
                  >
                    MIN SQUAD SIZE
                  </label>
                  <input
                    id="min-squad-size"
                    className="w-full h-10 px-3 rounded-lg bg-[#0A1724] border border-[#7495B2]/25 text-sm text-white focus:ring-1 focus:ring-[#22BDF6] focus:border-[#22BDF6] outline-none"
                    type="number"
                    min={1}
                    max={50}
                    value={formData.minSquadSize}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        minSquadSize: parseInt(e.target.value) || 1,
                      })
                    }
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor="max-squad-size"
                    className="block text-[10px] font-bold text-[#8FA5B8] uppercase tracking-wider mb-1 truncate"
                  >
                    MAX SQUAD SIZE
                  </label>
                  <input
                    id="max-squad-size"
                    className="w-full h-10 px-3 rounded-lg bg-[#0A1724] border border-[#7495B2]/25 text-sm text-white focus:ring-1 focus:ring-[#22BDF6] focus:border-[#22BDF6] outline-none"
                    type="number"
                    min={formData.minSquadSize}
                    max={50}
                    value={formData.maxSquadSize}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        maxSquadSize: parseInt(e.target.value) || 1,
                      })
                    }
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor="player-timer"
                    className="block text-[10px] font-bold text-[#8FA5B8] uppercase tracking-wider mb-1 truncate"
                  >
                    PLAYER TIMER (SECONDS)
                  </label>
                  <div className="relative flex items-center">
                    <input
                      id="player-timer"
                      className="w-full h-10 pl-3 pr-11 rounded-lg bg-[#0A1724] border border-[#7495B2]/25 text-sm text-white focus:ring-1 focus:ring-[#22BDF6] focus:border-[#22BDF6] outline-none"
                      type="number"
                      min={5}
                      max={120}
                      value={formData.playerTimerSeconds}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          playerTimerSeconds: parseInt(e.target.value) || 15,
                        })
                      }
                      required
                    />
                    <span className="absolute right-2.5 text-[10px] font-bold text-[#7E92A5] pointer-events-none">
                      SEC
                    </span>
                  </div>
                </div>
              </div>

              {/* Anti-Sniping Feature Banner */}
              <div className="rounded-lg bg-[#09222c]/50 border border-[#00F5A0]/25 p-3 flex items-center justify-between">
                <div className="flex items-center space-x-2.5">
                  <div className="w-8 h-8 rounded bg-[#00F5A0]/15 flex items-center justify-center text-[#00F5A0] shrink-0">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path
                        d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      ></path>
                    </svg>
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-white tracking-wide">
                      Fair Play Anti-Sniping Protection
                    </h3>
                    <p className="text-[10.5px] text-[#8CA0B3]">
                      Automatically extends the gavel countdown if a bid is placed in the final seconds.
                    </p>
                  </div>
                </div>

                {/* Switch Toggle */}
                <label className="relative inline-flex items-center cursor-pointer shrink-0 ml-2" aria-label="Toggle Fair Play Anti-Sniping Protection">
                  <input
                    type="checkbox"
                    checked={formData.antiSnipingEnabled}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        antiSnipingEnabled: e.target.checked,
                      })
                    }
                    className="sr-only peer"
                  />
                  <div className="w-10 h-5 bg-[#0B1E2E] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#00F5A0] shadow-[0_0_10px_rgba(0,245,160,0.5)]"></div>
                </label>
              </div>

              {/* 3 Columns Sub-settings: Trigger, Reset, Base Price */}
              <div className="grid grid-cols-3 gap-3 pt-1">
                <div className={formData.antiSnipingEnabled ? "" : "opacity-40 transition-opacity"}>
                  <label
                    htmlFor="trigger-threshold"
                    className="block text-[9.5px] font-bold text-[#8FA5B8] uppercase tracking-wider mb-1 truncate"
                  >
                    TRIGGER THRESHOLD (SECONDS)
                  </label>
                  <input
                    id="trigger-threshold"
                    className="w-full h-10 px-3 rounded-lg bg-[#0A1724] border border-[#7495B2]/25 text-sm text-white focus:ring-1 focus:ring-[#22BDF6] outline-none disabled:cursor-not-allowed"
                    type="number"
                    min={1}
                    max={30}
                    disabled={!formData.antiSnipingEnabled}
                    value={formData.antiSnipingThresholdSeconds}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        antiSnipingThresholdSeconds: parseInt(e.target.value) || 1,
                      })
                    }
                  />
                  <p className="text-[9px] text-[#697E91] mt-1 leading-snug">
                    Triggers extension when remaining time drops below this
                  </p>
                </div>

                <div className={formData.antiSnipingEnabled ? "" : "opacity-40 transition-opacity"}>
                  <label
                    htmlFor="timer-reset"
                    className="block text-[9.5px] font-bold text-[#8FA5B8] uppercase tracking-wider mb-1 truncate"
                  >
                    TIMER RESET / EXTENSION (SECONDS)
                  </label>
                  <input
                    id="timer-reset"
                    className="w-full h-10 px-3 rounded-lg bg-[#0A1724] border border-[#7495B2]/25 text-sm text-white focus:ring-1 focus:ring-[#22BDF6] outline-none disabled:cursor-not-allowed"
                    type="number"
                    min={formData.antiSnipingThresholdSeconds}
                    max={60}
                    disabled={!formData.antiSnipingEnabled}
                    value={formData.timerResetDurationSeconds}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        timerResetDurationSeconds: parseInt(e.target.value) || 1,
                      })
                    }
                  />
                  <p className="text-[9px] text-[#697E91] mt-1 leading-snug">
                    Duration added when late bid arrives
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="min-base-price"
                    className="block text-[9.5px] font-bold text-[#8FA5B8] uppercase tracking-wider mb-1 truncate"
                  >
                    MIN PLAYER BASE PRICE (₹ CR)
                  </label>
                  <input
                    id="min-base-price"
                    className="w-full h-10 px-3 rounded-lg bg-[#0A1724] border border-[#7495B2]/25 text-sm text-white focus:ring-1 focus:ring-[#22BDF6] outline-none"
                    type="number"
                    step="0.5"
                    min="0.5"
                    disabled={formData.playerPoolSource === "fc26" || formData.playerPoolSource === "fc27"}
                    value={formData.minPlayerBasePrice}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        minPlayerBasePrice: parseFloat(e.target.value) || 0.5,
                      })
                    }
                  />
                  <p className="text-[9px] text-[#697E91] mt-1 leading-snug">
                    {formData.playerPoolSource === "fc27"
                      ? "Fixed at ₹1 Cr as the lowest tier; FC27 base prices come from player OVR (1 / 3 / 5 Cr)."
                      : formData.playerPoolSource === "fc26"
                      ? "Fixed at ₹1 Cr for the FC26 database; base prices come from player category."
                      : "Floor opening bid for unrated players"}
                  </p>
                </div>
              </div>
            </div>
          </div>
          {/* END: FormCard2 */}

          {/* BEGIN: FormCardDB - Player Database (FC 26 / FC 27). Fixed once the auction is created. */}
          <div className="rounded-xl bg-[#081725] subtle-card-border p-4 sm:p-5 shadow-xl transition-all hover:border-[#7495B2]/40" data-testid="player-database-section">
            <div className="flex items-center space-x-3 mb-3.5">
              <span className="w-6 h-6 rounded-md bg-[#5eead4]/15 text-[#5eead4] border border-[#5eead4]/40 flex items-center justify-center shrink-0">
                <Database className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-xs sm:text-[13px] font-extrabold uppercase tracking-wide text-white">PLAYER DATABASE</h2>
                <p className="text-[11px] text-[#7E92A5]">Pick the game database for this auction. It cannot be changed after the room is created.</p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="group" aria-label="Player database">
              {([
                { id: "fc26", label: "FC 26", text: "Current database with underdogs and category-based base prices.", accent: "#a78bfa", tone: "rgba(167,139,250,0.14)" },
                { id: "fc27", label: "FC 27", text: "FC 27 players with OVR-based base prices (1 / 3 / 5 Cr) and goalkeeper attribute cards.", accent: "#5eead4", tone: "rgba(94,234,212,0.14)" },
              ] as const).map((db) => {
                const selected = formData.playerPoolSource === db.id;
                return (
                  <button
                    key={db.id}
                    type="button"
                    aria-pressed={selected}
                    data-testid={"player-database-" + db.id}
                    onClick={() => handleSourceSelect(db.id)}
                    style={selected ? { borderColor: db.accent, background: "linear-gradient(180deg," + db.tone + " 0%,rgba(9,24,37,0.95) 100%)" } : undefined}
                    className={`rounded-lg p-3.5 relative cursor-pointer text-left flex flex-col gap-1 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5eead4] ${
                      selected ? "border-[1.5px]" : "bg-[#0A1724]/70 border border-[#7495B2]/25 hover:border-[#5eead4]/60"
                    }`}
                  >
                    <span className="flex items-center justify-between">
                      <span className="text-sm font-black tracking-wide text-white">{db.label}</span>
                      {selected && (
                        <span className="w-4 h-4 rounded-full flex items-center justify-center text-[#020D15]" style={{ background: db.accent }}>
                          <svg className="w-3 h-3 stroke-current stroke-[3]" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round"></path>
                          </svg>
                        </span>
                      )}
                    </span>
                    <span className="text-[10px] text-[#8EA3B5] leading-tight">{db.text}</span>
                  </button>
                );
              })}
            </div>
            {formData.playerPoolSource === "fc27" && (
              <Fc27DatabasePanel numberOfTeams={formData.numberOfTeams} minSquadSize={formData.minSquadSize} onCatalogChange={setFc27Total} />
            )}
          </div>
          {/* END: FormCardDB */}
          {/* BEGIN: FormCard3 - Player Database Source */}
          <div className="rounded-xl bg-[#081725] subtle-card-border p-4 sm:p-5 shadow-xl transition-all hover:border-[#7495B2]/40">
            {/* Header with step counter */}
            <div className="flex items-center space-x-3 mb-3.5">
              <span className="w-6 h-6 rounded-md bg-[#F3B928]/20 text-[#F3B928] border border-[#F3B928]/40 flex items-center justify-center text-xs font-bold shadow-[0_0_8px_rgba(243,185,40,0.2)]">
                3
              </span>
              <div>
                <h2 className="text-xs sm:text-[13px] font-extrabold uppercase tracking-wide text-white">
                  PLAYER DATABASE SOURCE
                </h2>
                <p className="text-[11px] text-[#7E92A5]">
                  Choose how you want to add players to your auction.
                </p>
              </div>
            </div>

            <PlayerCatalogPreview source={formData.playerPoolSource === "fc26" ? "FC26" : formData.playerPoolSource === "fc27" ? "FC27" : undefined} />
            {formData.playerPoolSource === "fc27" && (
              <p className="mb-3 rounded-lg border border-[#5eead4]/30 bg-[#5eead4]/5 p-3 text-[11px] text-[#cbd5e1]" data-testid="source-fc27-note">
                FC 27 is selected above, so the auction uses only the FC 27 dataset. Choose FC 26 above to see the other sources.
              </p>
            )}
            {/* Selectable Option Cards */}
            <div className={formData.playerPoolSource === "fc27" ? "hidden" : "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"}>
              {/* Option 1: Default Database */}
              <div
                onClick={() => handleSourceSelect("default")}
                className={`rounded-lg p-3 relative cursor-pointer group flex flex-col justify-between transition-all ${
                  formData.playerPoolSource === "default"
                    ? "active-db-card shadow-[0_0_12px_rgba(0,245,160,0.15)]"
                    : "bg-[#0A1724]/70 border border-[#7495B2]/25 hover:border-[#00F5A0]/60"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between">
                    <div className="w-7 h-7 rounded bg-[#00F5A0]/15 flex items-center justify-center text-[#00F5A0] mb-2">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                        <path
                          d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4m0 5c0 2.21-3.582 4-8 4s-8-1.79-8-4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        ></path>
                      </svg>
                    </div>
                    {formData.playerPoolSource === "default" && (
                      <span className="w-4 h-4 rounded-full bg-[#00F5A0] flex items-center justify-center text-[#020D15]">
                        <svg className="w-3 h-3 stroke-current stroke-[3]" fill="none" viewBox="0 0 24 24">
                          <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round"></path>
                        </svg>
                      </span>
                    )}
                  </div>
                  <h4 className="text-xs font-bold text-white mb-0.5">Default Database</h4>
                  <p className="text-[10px] text-[#8EA3B5] leading-tight">
                    Curated European &amp; World elite players with full stats
                  </p>
                </div>
              </div>

              {/* Option 2: Upload CSV */}
              <div
                aria-disabled="true" title="Not available yet" onClick={() => handleSourceSelect("csv")}
                className={`rounded-lg p-3 relative cursor-pointer group flex flex-col justify-between transition-all ${
                  formData.playerPoolSource === "csv"
                    ? "border-[1.5px] border-[#22BDF6] bg-[linear-gradient(180deg,rgba(34,189,246,0.12)_0%,rgba(9,24,37,0.95)_100%)] shadow-[0_0_12px_rgba(34,189,246,0.2)]"
                    : "bg-[#0A1724]/70 border border-[#7495B2]/25 hover:border-[#22BDF6]/60"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between">
                    <div className="w-7 h-7 rounded bg-[#22BDF6]/15 flex items-center justify-center text-[#22BDF6] mb-2">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                        <path
                          d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        ></path>
                      </svg>
                    </div>
                    {formData.playerPoolSource === "csv" && (
                      <span className="w-4 h-4 rounded-full bg-[#22BDF6] flex items-center justify-center text-[#020D15]">
                        <svg className="w-3 h-3 stroke-current stroke-[3]" fill="none" viewBox="0 0 24 24">
                          <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round"></path>
                        </svg>
                      </span>
                    )}
                  </div>
                  <h4 className="text-xs font-bold text-white mb-0.5">Upload CSV</h4>
                  <p className="text-[10px] text-[#7E92A5] leading-tight">
                    Import custom player roster (Name, OVR, POS, Base)
                  </p>
                </div>
              </div>

              {/* Option 3: Custom Player List */}
              <div
                aria-disabled="true" title="Not available yet" onClick={() => handleSourceSelect("custom")}
                className={`rounded-lg p-3 relative cursor-pointer group flex flex-col justify-between transition-all ${
                  formData.playerPoolSource === "custom"
                    ? "border-[1.5px] border-[#F3B928] bg-[linear-gradient(180deg,rgba(243,185,40,0.12)_0%,rgba(9,24,37,0.95)_100%)] shadow-[0_0_12px_rgba(243,185,40,0.2)]"
                    : "bg-[#0A1724]/70 border border-[#7495B2]/25 hover:border-[#F3B928]/60"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between">
                    <div className="w-7 h-7 rounded bg-[#F3B928]/15 flex items-center justify-center text-[#F3B928] mb-2">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                        <path
                          d="M4 6h16M4 10h16M4 14h16M4 18h16"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        ></path>
                      </svg>
                    </div>
                    {formData.playerPoolSource === "custom" && (
                      <span className="w-4 h-4 rounded-full bg-[#F3B928] flex items-center justify-center text-[#020D15]">
                        <svg className="w-3 h-3 stroke-current stroke-[3]" fill="none" viewBox="0 0 24 24">
                          <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round"></path>
                        </svg>
                      </span>
                    )}
                  </div>
                  <h4 className="text-xs font-bold text-white mb-0.5">Custom Player List</h4>
                  <p className="text-[10px] text-[#7E92A5] leading-tight">
                    Select specific pots from community rosters
                  </p>
                </div>
              </div>

              {/* Option 4: FC26 Database */}
              <button
                type="button"
                aria-pressed={formData.playerPoolSource === "fc26"}
                onClick={() => handleSourceSelect("fc26")}
                className={`rounded-lg p-3 relative cursor-pointer text-left group flex flex-col justify-between transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a78bfa] ${
                  formData.playerPoolSource === "fc26"
                    ? "border-[1.5px] border-[#a78bfa] bg-[linear-gradient(180deg,rgba(167,139,250,0.14)_0%,rgba(9,24,37,0.95)_100%)] shadow-[0_0_12px_rgba(167,139,250,0.2)]"
                    : "bg-[#0A1724]/70 border border-[#7495B2]/25 hover:border-[#a78bfa]/60"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between">
                    <div className="w-7 h-7 rounded bg-[#a78bfa]/15 flex items-center justify-center text-[#a78bfa] mb-2">
                      <Database className="w-4 h-4" aria-hidden="true" />
                    </div>
                    {formData.playerPoolSource === "fc26" && (
                      <span className="w-4 h-4 rounded-full bg-[#a78bfa] flex items-center justify-center text-[#020D15]">
                        <svg className="w-3 h-3 stroke-current stroke-[3]" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round"></path>
                        </svg>
                      </span>
                    )}
                  </div>
                  <h4 className="text-xs font-bold text-white mb-0.5">FC26 Database</h4>
                  <p className="text-[10px] text-[#8EA3B5] leading-tight">
                    FC26 players from the server CSV files, with underdogs and category-based base prices
                  </p>
                </div>
              </button>
            </div>

            {formData.playerPoolSource === "fc26" && <Fc26ImportPanel onCatalogChange={setFc26Total} />}
          </div>
          {/* END: FormCard3 */}

          {/* BEGIN: FormCard4 - Player Retention */}
          <div className="rounded-xl bg-[#081725] subtle-card-border p-4 sm:p-5 shadow-xl transition-all hover:border-[#7495B2]/40">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center space-x-3">
                <span className="w-6 h-6 rounded-md bg-[#a78bfa]/20 text-[#a78bfa] border border-[#a78bfa]/40 flex items-center justify-center text-xs font-bold">
                  4
                </span>
                <div>
                  <h2 className="text-xs sm:text-[13px] font-extrabold uppercase tracking-wide text-white">
                    PLAYER RETENTION
                  </h2>
                  <p className="text-[11px] text-[#7E92A5]">
                    Let teams keep players before the auction starts.
                  </p>
                </div>
              </div>

              <label className="relative inline-flex items-center cursor-pointer shrink-0" aria-label="Toggle Player Retention">
                <input
                  type="checkbox"
                  role="switch"
                  checked={formData.retentionEnabled === true}
                  onChange={(e) => handleRetentionToggle(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-10 h-5 bg-[#0B1E2E] peer-focus-visible:ring-2 peer-focus-visible:ring-[#a78bfa] rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#a78bfa] motion-reduce:after:transition-none"></div>
                <span className="ml-2 w-7 text-[11px] font-bold text-[#cbd5e1]">{formData.retentionEnabled ? "ON" : "OFF"}</span>
              </label>
            </div>

            {formData.retentionEnabled && (
              <div className="mt-3.5 space-y-3" data-testid="retention-config">
                <p className="text-xs text-[#cbd5e1] leading-relaxed">
                  Each team can retain up to 3 players from the selected FC26 or FC27 database before the auction. Every retained player costs 15 Cr and will be added directly to the team&apos;s squad.
                </p>
                <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-lg bg-[#0A1724] border border-[#7495B2]/25 p-2.5">
                    <dt className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#8FA5B8]">
                      <Lock className="w-3 h-3" aria-hidden="true" /> Retention price
                    </dt>
                    <dd className="mt-0.5 font-mono text-sm font-bold text-white">{RETENTION_PRICE_CR} Cr per player</dd>
                    <p className="text-[9px] text-[#697E91]">Fixed. Teams cannot change it.</p>
                  </div>
                  <div className="rounded-lg bg-[#0A1724] border border-[#7495B2]/25 p-2.5">
                    <dt className="text-[10px] font-bold uppercase tracking-wider text-[#8FA5B8]">Maximum per team</dt>
                    <dd className="mt-0.5 font-mono text-sm font-bold text-white">{RETENTION_MAX_PER_TEAM} players</dd>
                  </div>
                  <div className="rounded-lg bg-[#0A1724] border border-[#7495B2]/25 p-2.5">
                    <dt className="text-[10px] font-bold uppercase tracking-wider text-[#8FA5B8]">Minimum per team</dt>
                    <dd className="mt-0.5 font-mono text-sm font-bold text-white">{RETENTION_MIN_PER_TEAM} players</dd>
                  </div>
                </dl>
                <p className="text-[11px] text-[#8CA0B3]">
                  Retention selection must be completed before the auction can start. Retention uses the FC26 or FC27 database, so the source is locked while retention is on.
                </p>
              </div>
            )}
          </div>
          {/* END: FormCard4 */}

          {/* BEGIN: FormCard5 - Crest Auction */}
          <div className="rounded-xl bg-[#081725] subtle-card-border p-4 sm:p-5 shadow-xl transition-all hover:border-[#7495B2]/40" data-testid="crest-card">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center space-x-3">
                <span className="w-6 h-6 rounded-md bg-[#f5c542]/20 text-[#f5c542] border border-[#f5c542]/40 flex items-center justify-center text-xs font-bold">
                  5
                </span>
                <div>
                  <h2 className="text-xs sm:text-[13px] font-extrabold uppercase tracking-wide text-white">
                    ENABLE CREST AUCTION
                  </h2>
                  <p className="text-[11px] text-[#7E92A5]" data-testid="crest-description">
                    Allow teams to compete for their club crests before the player auction begins.
                  </p>
                </div>
              </div>

              <label className="relative inline-flex items-center cursor-pointer shrink-0" aria-label="Toggle Crest Auction">
                <input
                  type="checkbox"
                  role="switch"
                  data-testid="crest-toggle"
                  checked={formData.crestAuctionEnabled === true}
                  onChange={(e) => setFormData(prev => ({...prev, crestAuctionEnabled: e.target.checked}))}
                  className="sr-only peer"
                />
                <div className="w-10 h-5 bg-[#0B1E2E] peer-focus-visible:ring-2 peer-focus-visible:ring-[#f5c542] rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#f5c542] motion-reduce:after:transition-none"></div>
                <span className="ml-2 w-7 text-[11px] font-bold text-[#cbd5e1]">{formData.crestAuctionEnabled ? "ON" : "OFF"}</span>
              </label>
            </div>

            {formData.crestAuctionEnabled && (
              <div className="mt-3.5 space-y-3" data-testid="crest-config">
                <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-lg bg-[#0A1724] border border-[#7495B2]/25 p-2.5">
                    <dt className="text-[10px] font-bold uppercase tracking-wider text-[#8FA5B8]">Base price</dt>
                    <dd className="mt-0.5 font-mono text-sm font-bold text-white">50 Lakhs (0.5 Cr)</dd>
                  </div>
                  <div className="rounded-lg bg-[#0A1724] border border-[#7495B2]/25 p-2.5">
                    <dt className="text-[10px] font-bold uppercase tracking-wider text-[#8FA5B8]">Bid increment</dt>
                    <dd className="mt-0.5 font-mono text-sm font-bold text-white">5 Lakhs</dd>
                  </div>
                  <div className="rounded-lg bg-[#0A1724] border border-[#7495B2]/25 p-2.5">
                    <dt className="text-[10px] font-bold uppercase tracking-wider text-[#8FA5B8]">Crests per team</dt>
                    <dd className="mt-0.5 font-mono text-sm font-bold text-white">1 maximum</dd>
                  </div>
                </dl>
                <label className="flex items-center justify-between gap-3 text-xs text-[#cbd5e1]">
                  <span>Number of crests in the auction</span>
                  <select
                    data-testid="crest-count"
                    value={formData.crestCount ?? 12}
                    onChange={(e) => setFormData(prev => ({...prev, crestCount: Number(e.target.value)}))}
                    className="rounded-lg bg-[#0A1724] border border-[#7495B2]/40 px-2 py-1.5 text-sm font-bold text-white"
                  >
                    {[10, 11, 12, 13, 14, 15].map(n => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
                <p className="text-[11px] text-[#8CA0B3]">
                  Crests are auctioned one by one before the player auction. Crest spending comes out of the same purse. The host can review the crest inventory in the lobby.
                </p>
              </div>
            )}
          </div>
          {/* END: FormCard5 */}

          {/* BEGIN: ActionButton */}
          <div className="pt-1">
            <button
              className="w-full h-12 rounded-lg bg-gradient-to-r from-[#00F59B] via-[#00DDA8] to-[#11C89F] hover:brightness-110 active:scale-[0.99] text-[#00150F] font-extrabold text-sm uppercase tracking-wider flex items-center justify-center space-x-2 transition-all glow-neon disabled:opacity-75 disabled:cursor-not-allowed"
              type="submit"
              disabled={activeLoading}
            >
              {activeLoading ? (
                <>
                  <svg
                    className="animate-spin -ml-1 mr-2 h-4 w-4 text-[#00150F]"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    ></circle>
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8v8H4z"
                    ></path>
                  </svg>
                  <span>CREATING ROOM &amp; ENTERING LOBBY...</span>
                </>
              ) : (
                <>
                  <span>CREATE ROOM &amp; ENTER LOBBY</span>
                  <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                    <path d="M13 2L3 14h7v8l10-12h-7z"></path>
                  </svg>
                </>
              )}
            </button>
          </div>
          {/* END: ActionButton */}
        </form>
      </section>
    </div>
  );
}
