import React from "react";

/** Small label for the auction's fixed player database. Renders nothing for the default pool. */
export function DatabaseBadge({ source, className = "" }: { source?: "DEFAULT" | "FC26" | "FC27" | null; className?: string }) {
  if (source !== "FC26" && source !== "FC27") return null;
  const fc27 = source === "FC27";
  return (
    <span
      data-testid="database-badge"
      data-database={source}
      title={fc27 ? "Player database: FC 27" : "Player database: FC 26"}
      className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-black uppercase tracking-widest ${
        fc27 ? "border-[#5eead4]/40 bg-[#5eead4]/10 text-[#5eead4]" : "border-[#a78bfa]/40 bg-[#a78bfa]/10 text-[#c4b5fd]"
      } ${className}`}
    >
      {fc27 ? "FC 27" : "FC 26"}
    </span>
  );
}
