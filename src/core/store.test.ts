import { describe, expect, it } from "vitest";
import { parseReport, type ValidReport } from "./report.js";
import { LimitsStore } from "./store.js";

const MINUTE = 60_000;

function report(source: string, providers: string[], observedAt: string, usedPercent = 10): ValidReport {
  const result = parseReport({
    source,
    providers,
    observedAt,
    windows: [{ id: "w", label: "W", usedPercent }],
  });
  if (!result.ok) throw new Error(result.error);
  return result.report;
}

describe("LimitsStore", () => {
  const now = new Date("2026-11-26T12:00:00.000Z");

  it("keeps only the newest report per source", () => {
    const store = new LimitsStore(10 * MINUTE);
    store.put(report("anthropic", ["claude-bridge"], "2026-11-26T11:58:00.000Z", 10));
    store.put(report("anthropic", ["claude-bridge"], "2026-11-26T11:59:00.000Z", 20));

    expect(store.list(undefined, now).map((entry) => entry.report.windows[0]?.usedPercent)).toEqual([20]);
  });

  it("lists the report of the active provider first", () => {
    const store = new LimitsStore(10 * MINUTE);
    store.put(report("anthropic", ["anthropic", "claude-bridge"], now.toISOString()));
    store.put(report("copilot", ["copilot-bridge"], now.toISOString()));

    expect(store.list("copilot-bridge", now).map((entry) => entry.report.source)).toEqual([
      "copilot",
      "anthropic",
    ]);
  });

  it("lists only the active provider's reports for the footer", () => {
    const store = new LimitsStore(10 * MINUTE);
    store.put(report("anthropic", ["anthropic", "claude-bridge"], now.toISOString()));
    store.put(report("copilot", ["copilot-bridge"], now.toISOString()));

    expect(store.listActive("copilot-bridge", now).map((entry) => entry.report.source)).toEqual(["copilot"]);
    expect(store.listActive("openai", now)).toEqual([]);
    expect(store.listActive(undefined, now)).toEqual([]);
  });

  it("marks old reports as stale but keeps them", () => {
    const store = new LimitsStore(10 * MINUTE);
    store.put(report("anthropic", [], "2026-11-26T11:00:00.000Z"));

    expect(store.list(undefined, now)).toEqual([expect.objectContaining({ stale: true })]);
  });

  it("removes a source that reports no windows and no spend", () => {
    const store = new LimitsStore(10 * MINUTE);
    store.put(report("anthropic", [], now.toISOString()));
    const empty = parseReport({ source: "anthropic", windows: [] });
    if (empty.ok) store.put(empty.report);

    expect(store.list(undefined, now)).toEqual([]);
  });
});
