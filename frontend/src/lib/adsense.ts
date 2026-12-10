/** Central Google AdSense configuration. Slot IDs come from the AdSense dashboard and are never invented here. */
export const ADSENSE_DEFAULT_CLIENT = "ca-pub-9717230296271374";

export const ADSENSE_CLIENT: string =
  process.env.NEXT_PUBLIC_ADSENSE_CLIENT?.trim() || ADSENSE_DEFAULT_CLIENT;

export const ADSENSE_SCRIPT_SRC = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;

const slot = (value: string | undefined) => value?.trim() || undefined;

/** Literal env references are required so Next.js can inline them at build time. An unset slot disables that placement. */
export const ADSENSE_SLOTS = {
  home: slot(process.env.NEXT_PUBLIC_ADSENSE_SLOT_HOME),
  dashboard: slot(process.env.NEXT_PUBLIC_ADSENSE_SLOT_DASHBOARD),
  team: slot(process.env.NEXT_PUBLIC_ADSENSE_SLOT_TEAM),
  results: slot(process.env.NEXT_PUBLIC_ADSENSE_SLOT_RESULTS),
} as const;

/** Only these informational routes may show ads. */
const AD_ALLOWED_ROUTES = /^\/(?:home|results\/[^/]+|team\/[^/]+\/[^/]+)?\/?$/;

/** Never show ads here, even if a placement is added by mistake (live auction, retention, lobby, restore, reconnect). */
const AD_BLOCKED_ROUTES =
  /^\/(?:room|auction|join|create|auth|manager-mode|profile)(?:\/|$)|\/retention(?:\/|$)|\/restore(?:\/|$)|\/lobby(?:\/|$)/;

export function isAdRouteAllowed(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return AD_ALLOWED_ROUTES.test(pathname) && !AD_BLOCKED_ROUTES.test(pathname);
}