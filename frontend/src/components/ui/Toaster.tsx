"use client";
import React, { useEffect } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { useToastStore, type ToastItem } from "@/stores/toast.store";

const STYLE = {
  info: { box: "border-sky-500/40 bg-[#0b1a26]", icon: <Info size={16} className="text-sky-400" aria-hidden="true" /> },
  success: { box: "border-emerald-500/50 bg-[#0a1f17]", icon: <CheckCircle2 size={16} className="text-emerald-400" aria-hidden="true" /> },
  warning: { box: "border-amber-500/50 bg-[#241b08]", icon: <AlertTriangle size={16} className="text-amber-400" aria-hidden="true" /> },
  error: { box: "border-red-500/50 bg-[#2a0d12]", icon: <XCircle size={16} className="text-red-400" aria-hidden="true" /> },
} as const;

function ToastCard({ item }: { item: ToastItem }) {
  const dismiss = useToastStore((s) => s.dismiss);
  useEffect(() => {
    const timer = setTimeout(() => dismiss(item.id), item.duration);
    return () => clearTimeout(timer);
  }, [item.id, item.duration, dismiss]);
  const s = STYLE[item.kind];
  const urgent = item.kind === "error";
  return (
    <div
      role={urgent ? "alert" : "status"}
      aria-live={urgent ? "assertive" : "polite"}
      data-testid="toast"
      data-kind={item.kind}
      className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm text-slate-100 shadow-xl toast-enter ${s.box}`}
    >
      <span className="mt-0.5 shrink-0">{s.icon}</span>
      <span className="min-w-0 flex-1 break-words">{item.message}</span>
      <button type="button" aria-label="Dismiss notification" onClick={() => dismiss(item.id)} className="shrink-0 cursor-pointer rounded p-0.5 text-slate-400 transition-colors hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400">
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Fixed overlay: top-center on mobile, top-right on desktop. The container ignores pointer events, so only the toast cards are clickable. */
export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  return (
    <div data-testid="toaster" className="pointer-events-none fixed inset-x-3 top-3 z-[90] mx-auto flex max-w-sm flex-col gap-2 sm:inset-x-auto sm:right-4 sm:top-16 sm:mx-0 sm:w-96 sm:max-w-[calc(100vw-2rem)]">
      {toasts.map((t) => <ToastCard key={t.id} item={t} />)}
    </div>
  );
}

