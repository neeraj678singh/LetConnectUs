import test from "node:test";
import assert from "node:assert/strict";
import { describeCall, formatDayLabel, formatMessageTime, getReceiptState, normalizeMessage, previewText } from "../src/utils/chat.js";

const members = new Set(["bob", "carol"]);

test("group ticks turn read only when everyone has read", () => {
  const delivered = { deliveredAt: "2026-01-01" };
  const read = { deliveredAt: "2026-01-01", readAt: "2026-01-01" };
  assert.equal(getReceiptState([], members), "sent");
  assert.equal(getReceiptState([{ userId: "bob", ...read }, { userId: "carol" }], members), "sent");
  assert.equal(getReceiptState([{ userId: "bob", ...read }, { userId: "carol", ...delivered }], members), "delivered");
  assert.equal(getReceiptState([{ userId: "bob", ...read }, { userId: "carol", ...read }], members), "read");
});

test("members who left the group no longer hold back the ticks", () => {
  const read = { deliveredAt: "x", readAt: "x" };
  assert.equal(getReceiptState([{ userId: "bob", ...read }, { userId: "gone" }], new Set(["bob"])), "read");
});

const alice = { userId: "alice", username: "alice" };
const call = (extra) => ({ status: "completed", media: "audio", group: false, startedBy: alice, joined: ["alice", "bob"], durationSec: 0, ...extra });

test("answered calls say Incoming/Outgoing with the duration", () => {
  const out = describeCall(call({ durationSec: 151 }), "alice");
  assert.deepEqual([out.title, out.detail, out.direction], ["Voice call", "Outgoing · 2:31", "out"]);
  const incoming = describeCall(call({ media: "video", durationSec: 3725 }), "bob");
  assert.deepEqual([incoming.title, incoming.detail, incoming.direction], ["Video call", "Incoming · 1:02:05", "in"]);
  assert.equal(incoming.preview, "Video call · 1:02:05");
});

test("unanswered calls are Missed for the receiver and No answer for the caller", () => {
  const missed = call({ status: "missed", joined: ["alice"] });
  assert.deepEqual([describeCall(missed, "bob").title, describeCall(missed, "bob").tone], ["Missed voice call", "missed"]);
  assert.equal(describeCall(missed, "bob").detail, "");
  assert.equal(describeCall(missed, "alice").detail, "No answer");
  assert.equal(describeCall(missed, "alice").tone, "neutral");
});

test("a group member who never joined sees Missed, not Incoming and a duration", () => {
  const group = call({ group: true, joined: ["alice", "bob"], durationSec: 300 });
  const carol = describeCall(group, "carol");
  assert.equal(carol.title, "Missed group voice call");
  assert.equal(carol.detail, "From alice");
  assert.equal(carol.tone, "missed");
  assert.doesNotMatch(carol.preview, /\d:\d\d/);
  assert.equal(describeCall(group, "bob").detail, "Incoming · 5:00");
});

test("declined calls", () => {
  const declined = call({ status: "declined", joined: ["alice"] });
  assert.equal(describeCall(declined, "bob").title, "Declined voice call");
  assert.equal(describeCall(declined, "alice").detail, "Declined");
});

test("entries from before this change still read correctly", () => {
  const old = { status: "completed", media: "audio", durationSec: 61 };
  assert.equal(describeCall(old, "bob", false).detail, "Incoming · 1:01");
  assert.equal(describeCall({ ...old, status: "missed" }, "bob", false).title, "Missed voice call");
});

test("a call message becomes a call entry shown at the time it started", () => {
  const content = JSON.stringify({ status: "missed", media: "video", startedBy: alice, joined: ["alice"], startedAt: Date.parse("2026-01-01T10:00:00Z"), durationSec: 0 });
  const message = normalizeMessage({ id: "1", sender_id: "alice", message_type: "call", created_at: "2026-01-01T10:00:45Z", content }, "bob");
  assert.equal(message.text, "");
  assert.equal(message.call.title, "Missed video call");
  assert.equal(message.time, formatMessageTime("2026-01-01T10:00:00Z"));
  assert.equal(previewText(content, "call", false, "bob"), "Missed video call");
});

test("day labels", () => {
  const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
  assert.equal(formatDayLabel(new Date().toISOString()), "Today");
  assert.equal(formatDayLabel(daysAgo(1)), "Yesterday");
  assert.match(formatDayLabel(daysAgo(3)), /^[A-Z][a-z]+day$/);
  assert.match(formatDayLabel(daysAgo(30)), /\d{4}/);
});
