import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CLOTHSY_STARTS_PER_MINUTE, MAX_START_ATTEMPTS, MOCK_TRYON_MS, mockReady, queueEtaSeconds, retryDelayMs } from "./queue.ts";
import { codeOf, planFor } from "./errors.ts";
import { latencySummary, percentile, stepDurations } from "./latency.ts";

const NOW = 1_000_000;
const full = (ageSeconds: number[]) => ageSeconds.map((s) => NOW - s * 1000);

describe("queueEtaSeconds", () => {
  it("starts at once while the minute has free slots", () => {
    assert.equal(queueEtaSeconds(0, [], NOW), 0);
    assert.equal(queueEtaSeconds(11, [], NOW), 0); // 12 free slots: positions 0–11
    assert.equal(queueEtaSeconds(10, full([5]), NOW), 0); // 11 free: 0–10
  });
  it("waits for the oldest start in the minute to age out", () => {
    // 12 starts, the oldest 50 s ago: its slot frees in 10 s.
    const starts = full([50, 40, 30, 30, 30, 20, 20, 10, 10, 5, 5, 1]);
    assert.equal(starts.length, CLOTHSY_STARTS_PER_MINUTE);
    assert.equal(queueEtaSeconds(0, starts, NOW), 10);
    assert.equal(queueEtaSeconds(1, starts, NOW), 20);
    assert.equal(queueEtaSeconds(11, starts, NOW), 59);
  });
  it("adds a whole minute per extra wave", () => {
    const starts = full(Array.from({ length: 12 }, () => 30));
    assert.equal(queueEtaSeconds(12, starts, NOW), 90); // second wave: 30 s + 60 s
  });
  it("ignores starts older than a minute", () => assert.equal(queueEtaSeconds(0, full(Array.from({ length: 12 }, () => 61)), NOW), 0));
  it("never says 0 when it has to wait", () => {
    assert.equal(queueEtaSeconds(0, full(Array.from({ length: 12 }, () => 59.9)), NOW), 1);
  });
});

describe("retries", () => {
  it("back off and stop after the last attempt", () => {
    assert.deepEqual([1, 2].map(retryDelayMs), [2000, 4000]);
    assert.equal(MAX_START_ATTEMPTS, 3);
  });
});

describe("planFor: every Clothsy error code has an action", () => {
  const cases: [string, string][] = [
    ["PERSON_PHOTO_REJECTED", "retake"],
    ["IMAGE_REJECTED", "retake"],
    ["GARMENT_REJECTED", "hide_design"],
    ["RATE_LIMITED", "requeue"],
    ["UNAVAILABLE", "retry"],
    ["INTERNAL_ERROR", "retry"],
    ["START_FAILED", "retry"],
    ["CONNECTION_ERROR", "retry"],
    ["INVALID_IMAGE_ID", "retry"],
    ["INSUFFICIENT_CREDITS", "credits"],
    ["TRYON_FAILED", "fail"],
    ["SOMETHING_NEW", "fail"],
  ];
  for (const [code, action] of cases) it(`${code} → ${action}`, () => assert.equal(planFor(code).action, action));
  it("photo rejections come with tips", () => assert.match(planFor("PERSON_PHOTO_REJECTED").message, /just you, standing/));
  it("reads the code from SDK errors", () => {
    assert.equal(codeOf({ code: "GARMENT_REJECTED" }), "GARMENT_REJECTED");
    assert.equal(codeOf({ name: "ConnectionError", code: "X" }), "CONNECTION_ERROR");
    assert.equal(codeOf(new Error("boom")), "UNKNOWN");
  });
});

describe("latency", () => {
  it("measures each step between recorded stages", () => {
    const d = stepDurations({ submitted: 0, uploaded: 800, checked: 1000, requested: 1500, accepted: 2000, ready: 62_000, shown: 70_000 });
    assert.equal(d["Photo upload"], 800);
    assert.equal(d["Queue wait"], 500);
    assert.equal(d["Clothsy processing (to our poll)"], 60_000);
    assert.equal(d["Total"], 70_000);
    assert.equal(d["Download result"], undefined); // not recorded
  });
  it("nearest-rank percentiles", () => {
    const v = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    assert.equal(percentile(v, 50), 50);
    assert.equal(percentile(v, 90), 90);
    assert.equal(percentile([], 50), null);
  });
  it("summarises p50/p90 per step", () => {
    const s = latencySummary([{ submitted: 0, uploaded: 100 }, { submitted: 0, uploaded: 300 }]);
    assert.deepEqual(s.find((x) => x.label === "Photo upload"), { label: "Photo upload", n: 2, p50: 100, p90: 300 });
  });
});

describe("mockReady", () => {
  it("pending until the mock's delay has passed, from the row's start time alone", () => {
    assert.equal(mockReady(NOW, NOW), false);
    assert.equal(mockReady(NOW, NOW + MOCK_TRYON_MS - 1), false);
    assert.equal(mockReady(NOW, NOW + MOCK_TRYON_MS), true);
  });
});
