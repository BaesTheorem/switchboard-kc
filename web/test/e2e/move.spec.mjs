// The move from the earlier address to the new one (public/js/move.js). Both
// addresses give out web/public from this disk, and the API answers only
// "config", so nothing here reaches a server or the city.

import { expect, test } from "@playwright/test";
import { existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pub = join(dirname(fileURLToPath(import.meta.url)), "../../public");
const OLD = "https://switchboard.commonlot.io", NEW = "https://switchboard.becomingstronger.io";
const ID = "a1b2c3d4e5f60718";

async function serve(context) {
  await context.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== OLD && u.origin !== NEW) return u.hostname === "evil.example"
      ? route.fulfill({ contentType: "text/html", body: "<p>evil</p>" }) : route.abort();
    if (u.pathname === "/api/config") return route.fulfill({ json: { ok: true, mode: "open", admin: false, turnstile: null, home: new URL(NEW).hostname } });
    if (u.pathname.startsWith("/api/")) return route.fulfill({ status: 503, json: { ok: false, error: "test", message: "no server in this test" } });
    const file = join(pub, u.pathname === "/" ? "index.html" : decodeURIComponent(u.pathname));
    return existsSync(file) && statSync(file).isFile() ? route.fulfill({ path: file }) : route.fulfill({ status: 404, body: "" });
  });
  await context.addInitScript(([old, id]) => {
    if (location.origin === old && !localStorage.getItem("deviceUID")) {
      for (const [k, v] of Object.entries({ deviceUID: id, appearance: "dark", contact: { email: "x@example.org" } })) localStorage.setItem(k, JSON.stringify(v));
    }
    if (!localStorage.getItem("installAsked")) localStorage.setItem("installAsked", String(Date.now()));
  }, [OLD, ID]);
  const page = await context.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e)));
  return page;
}
const kept = (page, k) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), k);

test("a browser tab goes to the new address with its reports id and the same screen", async ({ context }) => {
  const page = await serve(context);
  await page.goto(`${OLD}/#/city`);
  await page.waitForURL(`${NEW}/#/city`);
  await expect(page.locator("#title")).toHaveText("City");
  expect(await kept(page, "deviceUID")).toBe(ID);
  expect(await kept(page, "appearance")).toBe("dark");
  expect(await kept(page, "contact")).toBeNull();
  await page.reload();
  await page.waitForTimeout(1500);
  expect(page.url()).toBe(`${NEW}/#/city`);
  expect(await kept(page, "deviceUID")).toBe(ID);
  expect(page.errors).toEqual([]);
});

test("?stay, a Home Screen app and unsent reports stay at the earlier address", async ({ context }) => {
  const page = await serve(context);
  await page.goto(`${OLD}/?stay#/city`);
  await page.waitForTimeout(2000);
  expect(new URL(page.url()).origin).toBe(OLD);
  // An unsent report in this address's storage.
  await page.evaluate(() => new Promise((done, fail) => {
    const r = indexedDB.open("switchboard", 1);
    r.onerror = fail;
    r.onsuccess = () => { const t = r.result.transaction("kv", "readwrite"); t.objectStore("kv").put([{ id: "q1", title: "Test", issueJSON: "{}" }], "queue"); t.oncomplete = done; };
  }));
  await page.goto(`${OLD}/#/city`);
  await page.waitForTimeout(2000);
  expect(new URL(page.url()).origin).toBe(OLD);
  // The Home Screen app.
  await page.evaluate(() => new Promise((done) => { const r = indexedDB.open("switchboard", 1); r.onsuccess = () => { const t = r.result.transaction("kv", "readwrite"); t.objectStore("kv").delete("queue"); t.oncomplete = done; }; }));
  const app = await context.newPage();
  await app.addInitScript(() => Object.defineProperty(navigator, "standalone", { get: () => true }));
  await app.goto(`${OLD}/#/city`);
  await app.waitForTimeout(2000);
  expect(new URL(app.url()).origin).toBe(OLD);
});

test("a link from another site cannot plant a reports id", async ({ context }) => {
  const page = await serve(context);
  const bad = `${NEW}/#/move?${new URLSearchParams({ data: JSON.stringify({ deviceUID: "fedcba9876543210" }), to: "/city" })}`;
  await page.goto("https://evil.example/");
  await page.evaluate((u) => { location.href = u; }, bad);
  await page.waitForURL(`${NEW}/#/city`);
  await expect(page.locator("#title")).toHaveText("City");
  await page.waitForFunction(() => localStorage.getItem("deviceUID"));
  expect(await kept(page, "deviceUID")).not.toBe("fedcba9876543210");
  await expect(page.locator("#snack")).toContainText("did not come over");
});
