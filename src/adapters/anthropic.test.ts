import { describe, expect, it } from "vitest";
import { parseReport } from "../core/report.js";
import { reportFromAnthropicHeaders } from "./anthropic.js";

const FULL_HEADERS = {
  "anthropic-ratelimit-unified-status": "allowed",
  "anthropic-ratelimit-unified-5h-utilization": "0.34",
  "anthropic-ratelimit-unified-5h-reset": "1795715400",
  "anthropic-ratelimit-unified-7d-utilization": "0.62",
  "anthropic-ratelimit-unified-7d-reset": "1796320200",
  "anthropic-ratelimit-unified-representative-claim": "five_hour",
  "anthropic-ratelimit-unified-overage-status": "rejected",
};

describe("reportFromAnthropicHeaders", () => {
  it("converts the full header set into both windows", () => {
    expect(reportFromAnthropicHeaders(FULL_HEADERS)).toEqual({
      source: "anthropic",
      label: "Claude",
      providers: ["anthropic", "claude-bridge"],
      windows: [
        { id: "5h", label: "5h", usedPercent: 34, resetsAt: "2026-11-26T17:50:00.000Z" },
        { id: "7d", label: "Week", usedPercent: 62, resetsAt: "2026-12-03T17:50:00.000Z" },
      ],
    });
  });

  it("returns only the 5h window when the 7d headers are missing", () => {
    const report = reportFromAnthropicHeaders({
      "anthropic-ratelimit-unified-5h-utilization": "0.1",
    });

    expect(report?.windows).toEqual([{ id: "5h", label: "5h", usedPercent: 10 }]);
  });

  it("returns undefined when no utilization header is present", () => {
    expect(reportFromAnthropicHeaders({})).toBeUndefined();
    expect(
      reportFromAnthropicHeaders({
        "content-type": "application/json",
        "anthropic-ratelimit-unified-status": "allowed",
        "anthropic-ratelimit-unified-5h-reset": "1795715400",
      }),
    ).toBeUndefined();
  });

  it.each(["abc", "", "  "])("skips a window whose utilization is %j", (raw) => {
    const report = reportFromAnthropicHeaders({
      "anthropic-ratelimit-unified-5h-utilization": raw,
      "anthropic-ratelimit-unified-7d-utilization": "0.5",
    });

    expect(report?.windows.map((window) => window.id)).toEqual(["7d"]);
  });

  it("returns undefined when every utilization header is unusable", () => {
    expect(
      reportFromAnthropicHeaders({ "anthropic-ratelimit-unified-5h-utilization": "n/a" }),
    ).toBeUndefined();
  });

  it("marks the binding window exhausted when rejected", () => {
    const report = reportFromAnthropicHeaders({
      ...FULL_HEADERS,
      "anthropic-ratelimit-unified-status": "rejected",
      "anthropic-ratelimit-unified-overage-status": "rejected",
    });

    expect(report?.windows.map((window) => window.status)).toEqual(["exhausted", undefined]);
  });

  it("marks the binding window as overage when rejected but overage is allowed", () => {
    const report = reportFromAnthropicHeaders({
      ...FULL_HEADERS,
      "anthropic-ratelimit-unified-status": "rejected",
      "anthropic-ratelimit-unified-overage-status": "allowed",
    });

    expect(report?.windows[0]?.status).toBe("overage");
  });

  it("marks the week as warning when allowed_warning names seven_day", () => {
    const report = reportFromAnthropicHeaders({
      ...FULL_HEADERS,
      "anthropic-ratelimit-unified-status": "allowed_warning",
      "anthropic-ratelimit-unified-representative-claim": "seven_day",
    });

    expect(report?.windows.map((window) => window.status)).toEqual([undefined, "warning"]);
  });

  it("passes parseReport", () => {
    const report = reportFromAnthropicHeaders(FULL_HEADERS);

    expect(report).toBeDefined();
    expect(parseReport(report).ok).toBe(true);
  });
});
