import type { LimitStatus } from "../contract.js";
import type { ValidReport } from "../core/report.js";
import type { StoredReport } from "../core/store.js";

type ThemeColor = "success" | "warning" | "error" | "muted" | "dim" | "accent";

/** Minimal theme surface we need; Pi's `ctx.ui.theme` satisfies it. */
export interface ColorTheme {
  fg(color: ThemeColor, text: string): string;
}

/** Options for {@link renderReports}. */
export interface RenderOptions {
  /** Current time, used to format resets and to drop resets in the past. */
  now: Date;
  /** Locale for numbers, weekdays and times. Defaults to `"de-DE"`. */
  locale?: string;
  /** Number of cells of a bar. Defaults to 12. */
  barWidth?: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
// eslint-disable-next-line no-control-regex -- matching the ESC byte is the point
const ANSI = /\x1b\[[0-9;]*m/g;

/** Colors a piece of text; stale reports use a painter that ignores the requested color. */
type Paint = (color: ThemeColor, text: string) => string;

/**
 * Renders all stored reports into one status line (no alignment).
 *
 * @returns The line, or `""` when there is nothing to show.
 */
export function renderReports(entries: StoredReport[], theme: ColorTheme, options: RenderOptions): string {
  const locale = options.locale ?? "de-DE";
  const barWidth = options.barWidth ?? 12;
  const showLabel = entries.length > 1;

  return entries
    .map(({ report, stale }) => {
      // A stale value is only a hint, so it loses all status colors.
      const paint: Paint = stale
        ? (_color, text) => theme.fg("dim", text)
        : (color, text) => theme.fg(color, text);
      return renderReport(report, paint, { locale, barWidth, now: options.now, showLabel });
    })
    .filter((line) => line !== "")
    .join(theme.fg("dim", "  │  "));
}

interface ReportContext {
  locale: string;
  barWidth: number;
  now: Date;
  showLabel: boolean;
}

function renderReport(report: ValidReport, paint: Paint, ctx: ReportContext): string {
  const parts: string[] = [];
  if (ctx.showLabel) parts.push(paint("muted", report.label ?? report.source));
  parts.push(...report.windows.map((window) => renderWindow(window, paint, ctx)));

  let line = parts.join("  ");
  if (report.spend) {
    const amount = formatNumber(report.spend.amount, ctx.locale);
    line += paint("muted", ` · ${amount} ${report.spend.unit}`);
  }
  return line;
}

function renderWindow(window: ValidReport["windows"][number], paint: Paint, ctx: ReportContext): string {
  const color = statusColor(window.status);
  const percent = Math.round(window.usedPercent);
  const filled = Math.min(ctx.barWidth, Math.round((window.usedPercent / 100) * ctx.barWidth));

  let text =
    paint("muted", `${window.label} `) +
    paint(color, "━".repeat(filled)) +
    paint("dim", "─".repeat(ctx.barWidth - filled)) +
    paint(color, ` ${percent}%`);

  if (window.used !== undefined && window.limit !== undefined) {
    const unit = window.unit ? ` ${window.unit}` : "";
    text += paint(
      "dim",
      ` ${formatNumber(window.used, ctx.locale)}/${formatNumber(window.limit, ctx.locale)}${unit}`,
    );
  }

  const reset = formatReset(window.resetsAt, ctx);
  // No reset icon: symbols like "↻" have ambiguous width and overlap the time in some terminals.
  if (reset) text += paint("dim", ` ${reset}`);

  if (window.status === "overage") text += paint("error", " ⚠");
  return text;
}

function statusColor(status: LimitStatus): "success" | "warning" | "error" {
  if (status === "ok") return "success";
  return status === "warning" ? "warning" : "error";
}

/** Integers print without decimals; fractions keep up to 3 (0.014 -> "0,014"). */
function formatNumber(value: number, locale: string): string {
  return value.toLocaleString(locale, { maximumFractionDigits: 3 });
}

/** Time only when the reset is within 24 h, otherwise with a short weekday. Past resets give `""`. */
function formatReset(resetsAt: string | undefined, ctx: ReportContext): string {
  if (resetsAt === undefined) return "";
  const diff = Date.parse(resetsAt) - ctx.now.getTime();
  if (diff <= 0) return "";
  return new Date(resetsAt).toLocaleString(ctx.locale, {
    ...(diff > DAY_MS ? { weekday: "short" as const } : {}),
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Right-aligns a status line for Pi's built-in footer.
 *
 * Pi runs `text.replace(/[\r\n\t]/g, " ").replace(/ +/g, " ").trim()` on every status, so
 * ordinary padding would vanish. A leading ANSI reset is not whitespace, which protects the
 * padding from `trim()`, and non-breaking spaces survive the collapsing.
 *
 * @param text - Status line as returned by {@link renderReports}.
 * @param columns - Terminal width.
 */
export function alignRight(text: string, columns: number): string {
  // Measure what Pi will actually print: runs of ASCII spaces collapse to one.
  const width = visibleWidth(text.replace(/ +/g, " "));
  const padding = Math.max(0, columns - width - 1); // 1 column safety margin against wrapping
  return "\x1b[0m" + " ".repeat(padding) + text;
}

/** Visible width of a string without ANSI escape codes. Every remaining character counts as one column. */
export function visibleWidth(text: string): number {
  return text.replace(ANSI, "").length;
}
