import { describe, expect, it } from "vitest";
import { parseReport, statusFromPercent } from "./report.js";

const NOW = new Date("2026-11-26T12:00:00.000Z");

const valid = {
  source: "copilot",
  label: "Copilot",
  providers: ["copilot-bridge"],
  windows: [{ id: "premium", label: "Premium", usedPercent: 37.3, used: 1119, limit: 3000, unit: "req" }],
};

describe("parseReport", () => {
  it("accepts a valid report and fills in observedAt and status", () => {
    const result = parseReport(valid, NOW);

    expect(result).toEqual({
      ok: true,
      report: {
        ...valid,
        windows: [{ ...valid.windows[0], status: "ok" }],
        observedAt: NOW.toISOString(),
      },
    });
  });

  it("keeps a status the source sent", () => {
    const result = parseReport({
      ...valid,
      windows: [{ id: "5h", label: "5h", usedPercent: 10, status: "overage" }],
    });

    expect(result.ok && result.report.windows[0]?.status).toBe("overage");
  });

  it("clamps percentages instead of rejecting rounding errors", () => {
    const result = parseReport({
      source: "x",
      windows: [
        { id: "a", label: "A", usedPercent: 100.4 },
        { id: "b", label: "B", usedPercent: -2 },
      ],
    });

    expect(result.ok && result.report.windows.map((w) => w.usedPercent)).toEqual([100, 0]);
  });

  it.each([
    [null, "payload must be an object"],
    [{ windows: [] }, "source must be a non-empty string"],
    [{ source: "x" }, "windows must be an array"],
    [
      { source: "x", windows: [{ id: "a", label: "A", usedPercent: "50" }] },
      "windows[0]: usedPercent must be a finite number",
    ],
    [
      { source: "x", windows: [{ id: "a", label: "A", usedPercent: 5, resetsAt: "tomorrow" }] },
      "windows[0]: resetsAt must be an ISO 8601 timestamp",
    ],
    [
      { source: "x", windows: [{ id: "a", label: "A", usedPercent: 5, status: "fine" }] },
      "windows[0]: status must be one of ok, warning, exhausted, overage",
    ],
    [{ source: "x", windows: [], providers: "anthropic" }, "providers must be an array of strings"],
    [{ source: "x", windows: [], spend: { amount: 1 } }, "spend: unit must be a non-empty string"],
  ])("rejects %j", (payload, error) => {
    expect(parseReport(payload, NOW)).toEqual({ ok: false, error });
  });
});

describe("statusFromPercent", () => {
  it.each([
    [0, "ok"],
    [79.9, "ok"],
    [80, "warning"],
    [100, "exhausted"],
  ])("%d %% is %s", (percent, status) => {
    expect(statusFromPercent(percent)).toBe(status);
  });
});
