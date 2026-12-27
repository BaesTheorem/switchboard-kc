// The move to another address. The app was at switchboard.commonlot.io until
// December 2026. A browser keeps storage per address, and the reports id in
// that storage is the only key to "my reports" (the city has no accounts). So
// the server does not redirect the old address: its page starts, and this file
// takes the id and the settings to the new address.
//
// These stay at the old address, which keeps the full app:
// - a Home Screen app and a browser with alerts on: neither the install nor
//   the push subscription can move to another address,
// - a browser with unsent reports: their photos are in this address's storage,
// - a page opened with ?stay (to restore a passkey made at the old address).
//
// The data travels in the part of the address after "#", which a browser does
// not send to a server. Contact details and the owner token do not travel.

import { local } from "./lib/store.js";

/** Addresses the app had before. The new address takes data from these only. */
export const EARLIER = ["switchboard.commonlot.io"];

const ID_RE = /^[0-9a-f]{16}$/;
const KEYS = ["deviceUID", "appearance", "autoRequestUpdates", "reportsOnlyMine", "reportsList", "mapScopeDays",
  "installAsked", "installCardClosed", "keepCardClosed", "restoreCardClosed", "noticesHidden", "ratedHere"];

/** The address to open at `home`, with this browser's data and the screen that is open now. */
export function moveUrl(home, hash = location.hash, store = local) {
  const data = {};
  for (const k of KEYS) { const v = store.get(k); if (v != null) data[k] = v; }
  const q = new URLSearchParams({ data: JSON.stringify(data), to: hash.replace(/^#/, "") || "/report" });
  return `https://${home}/#/move?${q}`;
}

/** True when this page must go to `home`. `kept` is true for an installed app, alerts, or unsent reports. */
export function mustMove(home, { hostname, search }, kept) {
  return !!home && home !== hostname && EARLIER.includes(hostname) && !new URLSearchParams(search).has("stay") && !kept;
}

/** True when this browser gets alerts at this address. */
export async function hasAlerts() {
  try {
    const worker = await navigator.serviceWorker?.getRegistration();
    return !!(await worker?.pushManager?.getSubscription());
  } catch {
    return false;
  }
}

/**
 * At the new address, before the app reads its storage: takes the data that
 * came with the page. Returns "taken", "refused" or null (no data came).
 * Only a page of an earlier address can hand over an id. Without that check, a
 * link from anyone could file a person's reports under another person's id.
 */
export function takeOver({ hash = location.hash, referrer = document.referrer, store = local, show = (h) => history.replaceState(null, "", h) } = {}) {
  if (!hash.startsWith("#/move?")) return null;
  const q = new URLSearchParams(hash.slice("#/move?".length));
  const to = q.get("to") || "";
  show(`#${to.startsWith("/") && !to.startsWith("/move") ? to : "/report"}`);
  let from = "", data = null;
  try { from = new URL(referrer).hostname; } catch { /* no referrer */ }
  try { data = JSON.parse(q.get("data")); } catch { /* not our data */ }
  if (!EARLIER.includes(from) || !ID_RE.test(data?.deviceUID || "")) return "refused";
  // A browser that already has reports at this address keeps its own id.
  const mine = store.get("deviceUID");
  if (mine && mine !== data.deviceUID && (store.get("myissues") || []).length) return "refused";
  // Settings that the person already chose here stay.
  for (const k of KEYS) if (data[k] != null && (k === "deviceUID" || store.get(k) == null)) store.set(k, data[k]);
  if (mine !== data.deviceUID) store.del("myissues");
  return "taken";
}
