import { describe, expect, it } from "vitest";
import type { LimitStatus } from "../contract.js";
import type { ValidReport } from "../core/report.js";
import { alignRight, renderReports, visibleWidth, type ColorTheme } from "./render.js";
import type { StoredReport } from "../core/store.js";

const theme: ColorTheme = { fg: (color, text) => `<${color}>${text}</${color}>` };
const now = new Date("2026-11-26T10:00:00Z");
const hoursFromNow = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();

function entry(partial: Partial<ValidReport>, stale = false): StoredReport {
  return {
    report: { source: "anthropic", observedAt: now.toISOString(), windows: [], ...partial },
    stale,
  };
}

function win(id: string, usedPercent: number, status: LimitStatus = "ok", extra = {}) {
  return { id, label: id, usedPercent, status, ...extra };
}

describe("renderReports", () => {
  it("returns an empty string without reports", () => {
    expect(renderReports([], theme, { now })).toBe("");
  });

  it("renders a single report with bar, percent and reset times", () => {
    const sameDay = hoursFromNow(3);
    const later = hoursFromNow(72);
    const line = renderReports(
      [
        entry({
          windows: [win("5h", 35, "ok", { resetsAt: sameDay }), win("Woche", 26, "ok", { resetsAt: later })],
        }),
      ],
      theme,
      { now },
    );

    const time = (iso: string, weekday: boolean) =>
      new Date(iso).toLocaleString("de-DE", {
        ...(weekday ? { weekday: "short" } : {}),
        hour: "2-digit",
        minute: "2-digit",
      });
    expect(line).toContain("<success>━━━━</success><dim>────────</dim><success> 35%</success>");
    expect(line).toContain(`<dim> ${time(sameDay, false)}</dim>`);
    expect(line).toContain(`<dim> ${time(later, true)}</dim>`);
    expect(time(sameDay, false)).toMatch(/^\d\d:\d\d$/);
    expect(time(later, true)).toMatch(/^\S+ \d\d:\d\d$/);
    expect(line).not.toContain("Claude"); // no label for a single report
  });

  it("omits resets in the past", () => {
    const line = renderReports(
      [entry({ windows: [win("5h", 10, "ok", { resetsAt: hoursFromNow(-1) })] })],
      theme,
      {
        now,
      },
    );
    expect(line).not.toMatch(/\d{2}:\d{2}/);
  });

  it("shows used/limit/unit and spend with up to three decimals", () => {
    const line = renderReports(
      [
        entry({
          windows: [win("Premium", 50, "ok", { used: 150, limit: 300, unit: "req" })],
          spend: { amount: 0.014, unit: "credits" },
        }),
      ],
      theme,
      { now },
    );
    expect(line).toContain("<dim> 150/300 req</dim>");
    expect(line).toContain("<muted> · 0,014 credits</muted>");
  });

  it("colors by status and marks overage", () => {
    const render = (status: LimitStatus) =>
      renderReports([entry({ windows: [win("x", 90, status)] })], theme, { now });
    expect(render("warning")).toContain("<warning>");
    expect(render("exhausted")).toContain("<error>");
    expect(render("exhausted")).not.toContain("⚠");
    expect(render("overage")).toContain("<error> ⚠</error>");
  });

  it("renders a stale report fully dim", () => {
    const line = renderReports([entry({ windows: [win("5h", 90, "warning")] }, true)], theme, { now });
    expect(line).not.toMatch(/<(success|warning|error|muted)>/);
    expect(line).toContain("<dim>");
  });

  it("labels reports and separates them when there are several", () => {
    const line = renderReports(
      [
        entry({ label: "Claude", windows: [win("5h", 10)] }),
        entry({ source: "copilot", windows: [win("Premium", 20)] }),
      ],
      theme,
      { now },
    );
    expect(line).toContain("<muted>Claude</muted>");
    expect(line).toContain("<muted>copilot</muted>"); // falls back to the source id
    expect(line).toContain("<dim>  │  </dim>");
  });
});

describe("visibleWidth", () => {
  it("ignores ANSI escape codes", () => {
    expect(visibleWidth("\x1b[32m━━\x1b[0m 5%")).toBe(5);
  });
});

describe("alignRight", () => {
  it("pads to columns - 1 after Pi's status sanitizing", () => {
    // Real ANSI codes, so visibleWidth strips them like it does for Pi's theme.
    const ansiTheme: ColorTheme = { fg: (_color, text) => `\x1b[32m${text}\x1b[0m` };
    const text = renderReports([entry({ windows: [win("5h", 35), win("7d", 20)] })], ansiTheme, { now });
    const sanitized = alignRight(text, 120)
      .replace(/[\r\n\t]/g, " ")
      .replace(/ +/g, " ")
      .trim();
    expect(visibleWidth(sanitized)).toBe(119);
    expect(sanitized.startsWith("\x1b[0m\u00a0")).toBe(true);
  });

  it("never pads negatively", () => {
    expect(alignRight("a long text", 3)).toBe("\x1b[0ma long text");
  });
});
