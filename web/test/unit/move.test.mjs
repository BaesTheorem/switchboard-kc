// move.js: the move to another address, with the reports id.

import assert from "node:assert/strict";
import test from "node:test";
import { moveUrl, mustMove, takeOver } from "../../public/js/move.js";

const NEW = "switchboard.becomingstronger.io", OLD = "switchboard.commonlot.io";
const FROM = `https://${OLD}/`;
const ID = "a1b2c3d4e5f60718", OTHER = "fedcba9876543210";
const store = (o = {}) => ({ o, get: (k, d = null) => o[k] ?? d, set: (k, v) => { o[k] = v; }, del: (k) => { delete o[k]; } });
const hashOf = (u) => new URL(u).hash;

test("the id, the settings and the open screen arrive at the new address", () => {
  const url = moveUrl(NEW, "#/reports/mine/123?x=1", store({ deviceUID: ID, appearance: "dark", noticesHidden: ["7"] }));
  assert.equal(new URL(url).host, NEW);
  const s = store(); let shown;
  assert.equal(takeOver({ hash: hashOf(url), referrer: FROM, store: s, show: (h) => { shown = h; } }), "taken");
  assert.deepEqual(s.o, { deviceUID: ID, appearance: "dark", noticesHidden: ["7"] });
  assert.equal(shown, "#/reports/mine/123?x=1");
});

test("contact details and the owner token do not travel", () => {
  const url = decodeURIComponent(moveUrl(NEW, "", store({ deviceUID: ID, contact: { email: "x@example.org" }, ownerToken: "secret" })));
  assert.ok(!url.includes("example.org") && !url.includes("secret"));
});

test("an id is refused from any page but an earlier address", () => {
  const hash = hashOf(moveUrl(NEW, "", store({ deviceUID: ID })));
  for (const referrer of ["", "https://evil.example/", `https://${OLD}.evil.example/`, `https://${NEW}/`]) {
    const s = store(); let shown;
    assert.equal(takeOver({ hash, referrer, store: s, show: (h) => { shown = h; } }), "refused", referrer);
    assert.deepEqual(s.o, {});
    assert.equal(shown, "#/report");
  }
});

test("a browser with reports at the new address keeps its own id", () => {
  const hash = hashOf(moveUrl(NEW, "", store({ deviceUID: ID })));
  const s = store({ deviceUID: OTHER, myissues: [{ id: 1 }] });
  assert.equal(takeOver({ hash, referrer: FROM, store: s, show() {} }), "refused");
  assert.equal(s.o.deviceUID, OTHER);
  const empty = store({ deviceUID: OTHER, myissues: [], appearance: "light" });
  assert.equal(takeOver({ hash, referrer: FROM, store: empty, show() {} }), "taken");
  assert.equal(empty.o.deviceUID, ID);
  assert.equal(empty.o.appearance, "light");
});

test("bad data is refused, and a normal page is left alone", () => {
  for (const d of ["", "{", "null", '{"deviceUID":"nope"}']) {
    assert.equal(takeOver({ hash: `#/move?data=${encodeURIComponent(d)}&to=/move`, referrer: FROM, store: store(), show: (h) => assert.equal(h, "#/report") }), "refused");
  }
  assert.equal(takeOver({ hash: "#/report", referrer: FROM, store: store(), show: () => assert.fail() }), null);
});

test("only a plain browser tab at an earlier address moves", () => {
  const at = (hostname, search = "") => ({ hostname, search });
  assert.equal(mustMove(NEW, at(OLD), false), true);
  assert.equal(mustMove(NEW, at(OLD), true), false);
  assert.equal(mustMove(NEW, at(OLD, "?stay"), false), false);
  assert.equal(mustMove(OLD, at(OLD), false), false);
  assert.equal(mustMove(null, at(OLD), false), false);
  assert.equal(mustMove(NEW, at(NEW), false), false);
  assert.equal(mustMove(NEW, at("localhost"), false), false);
});
