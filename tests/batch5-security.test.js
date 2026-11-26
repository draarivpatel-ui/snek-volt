const test = require("node:test");
const assert = require("node:assert/strict");
const lab = require("../volt-lab.js");

test("batch5 csv and digest boundary hardening", () => {
  const csv = lab.csvEscapeCell;

const payloads = ["\u200b=cmd", "\u061c+cmd", " \u200b@cmd", "\ufeff=cmd"];
for (const payload of payloads) {
  const cell = csv(payload);
  assert.ok(cell.startsWith("'") || cell.startsWith("\"'"), payload + " stayed live");
}
assert.equal(csv(-12.5), "-12.5");
assert.equal(csv("plain"), "plain");

  const base = { format: lab.BRIEF_FORMAT, x: 1 };
  const digest = lab.digestOfPayload(base);
  const evil = JSON.parse(JSON.stringify(Object.assign({}, base, { auditDigest: digest })).slice(0, -1) + ",\"__proto__\":{\"polluted\":true}}");
  assert.equal(lab.verifyAuditBrief(evil).ok, false);
});
