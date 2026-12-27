// The service worker: the app shell offline, and ticket alerts.
// - App files: from the cache of this version, and a file in it is never
//   replaced. bin/deploy changes VERSION, which starts a new cache with every
//   file and drops the old one. So the files of one version never mix with
//   the files of the next, and an open of the app asks the server for the
//   page only, not for each file again.
// - /api and map tiles: always the network; the app keeps its own saved
//   copies of city data.
// - push: shows the notification the server sent; a tap opens the report.
// - push of the type "ask": a report had no updates for 7 days. This worker
//   sends the update request that the app kept on this device, then shows
//   what it did (worker/asks.js has the full sequence).

const VERSION = "20261227T1652";
const CACHE = `switchboard-${VERSION}`;
const SHELL = [
  "/", "/manifest.webmanifest", "/css/app.css",
  "/vendor/beercss/beer.min.css", "/vendor/beercss/material-symbols-outlined.woff2",
  "/icons/icon-192.png", "/icons/apple-touch-icon.png", "/icons/favicon-64.png",
  "/js/app.js", "/js/api.js", "/js/catalog.js", "/js/draft.js", "/js/health.js", "/js/map.js", "/js/models.js", "/js/move.js",
  "/js/place.js", "/js/router.js", "/js/state.js", "/js/theme.js", "/js/ui.js",
  "/js/lib/arcgis.js", "/js/lib/exif.js", "/js/lib/format.js", "/js/lib/geo.js", "/js/lib/html.js",
  "/js/lib/image.js", "/js/lib/store.js", "/js/lib/zip.js",
  "/js/views/report.js", "/js/views/services.js", "/js/views/section.js", "/js/views/all.js", "/js/views/directory.js",
  "/js/views/form.js", "/js/views/picker.js", "/js/views/done.js", "/js/views/parts.js", "/js/views/alerts.js",
  "/js/views/reports.js", "/js/views/detail.js", "/js/views/updates.js", "/js/views/settings.js", "/js/robot.js", "/js/install.js", "/js/lib/platform.js", "/js/views/addhome.js", "/vendor/inapp-spy/index.mjs", "/js/passkey.js", "/js/views/keep.js", "/js/startup.js", "/js/views/setup.js", "/js/police.js", "/js/views/police.js", "/js/pay.js", "/js/views/pay.js",
  "/js/views/city.js", "/js/views/notices.js", "/js/views/help.js", "/js/views/places.js", "/js/views/licenses.js", "/js/views/transit.js", "/js/views/meetings.js",
  "/js/views/streetcar.js", "/js/workers/gtfs.js", "/data/health-centers.json", "/vendor/icons.json",
];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // One missing file must not block the install.
    await Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: "reload" })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("switchboard-") && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate") {
    // The page itself: the network first, so a deploy shows at once; the saved shell offline.
    // The shell is kept under "/" (the host redirects /index.html to /, and a
    // browser refuses a redirected response for a page load).
    e.respondWith(fetch(e.request).then((r) => {
      if (r.ok && !r.redirected) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put("/", copy))); }
      return r;
    }).catch(async () => {
      const hit = await caches.match("/");
      return hit ? new Response(hit.body, { status: 200, headers: hit.headers }) : Response.error();
    }));
    return;
  }
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(e.request);
    if (hit) return hit;
    // Not in the cache (a file outside SHELL, or one that failed at the install): get it one time and keep it.
    try {
      const r = await fetch(e.request);
      if (r.ok) e.waitUntil(c.put(e.request, r.clone()));
      return r;
    } catch {
      return Response.error();
    }
  })());
});

const show = (d) => self.registration.showNotification(d.title || "Switchboard KC", {
  body: d.body || "A report changed.",
  tag: d.tag || "kc311",
  icon: "/icons/icon-192.png",
  badge: "/icons/favicon-64.png",
  data: { url: d.url || "/#/reports" },
});

/** One value of the app's storage: the "kv" store of the "switchboard" database (js/lib/store.js). */
function stored(key) {
  return new Promise((resolve) => {
    const open = indexedDB.open("switchboard", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("kv");
    open.onerror = () => resolve(undefined);
    open.onsuccess = () => {
      try {
        const get = open.result.transaction("kv", "readonly").objectStore("kv").get(key);
        get.onsuccess = () => resolve(get.result);
        get.onerror = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    };
  });
}

/**
 * Sends the update request that the app kept for this report (state.js
 * prepareAsks), with the server's ticket in the place of the robot check.
 * The contact details are in the kept request, and they go from this device
 * to the city in this one call. True when the city took the request.
 */
async function sendAsk(d) {
  try {
    const kept = (await stored("asks"))?.[d.report];
    if (!kept || !d.ticket) return false;
    const issue = JSON.parse(kept.issueJSON);
    const now = Date.now();
    issue.timestamp = String(now);
    issue.offline_timestamp = now;
    const f = new FormData();
    f.append("device", issue.deviceuid);
    f.append("issue_details", JSON.stringify(issue));
    f.append("ticket", d.ticket);
    f.append("report", d.report);
    f.append("case", d.case || "");
    const r = await fetch("/api/submit", { method: "POST", body: f });
    const o = await r.json().catch(() => null);
    return r.ok && o?.ok === true;
  } catch {
    return false;
  }
}

/** A notification shows for each push, sent or not: Safari takes the subscription away after pushes that show nothing. */
async function ask(d) {
  const url = d.url || `/#/reports/mine/${d.report}`;
  if (await sendAsk(d)) return show({ ...d, url });
  return show({ title: "Time to ask the city for an update", body: `${d.label || "A report"} had no updates in 7 days. Open the app to send the request.`, tag: d.tag, url });
}

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data?.json() || {}; } catch { d = { title: "Switchboard KC", body: e.data?.text() || "" }; }
  e.waitUntil(d.type === "ask" ? ask(d) : show(d));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = e.notification.data?.url || "/#/reports";
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === location.origin) {
        await c.focus();
        return c.navigate(url).catch(() => c.postMessage({ open: url }));
      }
    }
    return self.clients.openWindow(url);
  })());
});
