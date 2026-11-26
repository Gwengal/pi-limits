/**
 * Public event contract of pi-limits.
 *
 * Any Pi extension can report quota or rate-limit windows by emitting
 * {@link LIMITS_REPORT_EVENT} on `pi.events` with a {@link LimitsReport} payload.
 * pi-limits validates the payload, keeps the latest report per source and renders it.
 *
 * The event name carries the major version. Fields may be added in a minor release;
 * renaming or removing a field requires a new event name (`...:v2`).
 */

/** Event name on `pi.events` that sources emit to report their limits. */
export const LIMITS_REPORT_EVENT = "pi-limits:report:v1";

/** How close a window is to its limit, as judged by the source. */
export type LimitStatus = "ok" | "warning" | "exhausted" | "overage";

/** One quota or rate-limit window, for example "5 hours" or "monthly premium requests". */
export interface LimitWindow {
  /** Stable id within the source, for example `"5h"`, `"7d"` or `"premium"`. */
  id: string;
  /** Short label shown in the footer, for example `"5h"`, `"Week"`, `"Premium"`. */
  label: string;
  /** Share of the window that is used, from 0 to 100. */
  usedPercent: number;
  /** Absolute amount used, when the source knows it. */
  used?: number;
  /** Absolute limit of the window, when the source knows it. */
  limit?: number;
  /** Unit of `used` and `limit`, for example `"req"` or `"credits"`. */
  unit?: string;
  /** When the window resets, as an ISO 8601 timestamp. */
  resetsAt?: string;
  /** Status reported by the source. When missing, pi-limits derives it from `usedPercent`. */
  status?: LimitStatus;
}

/** Money or credits spent in the current Pi session, for sources that know it. */
export interface LimitSpend {
  /** Amount spent so far. */
  amount: number;
  /** Unit of the amount, for example `"credits"`, `"req"` or `"USD"`. */
  unit: string;
}

/** Payload of {@link LIMITS_REPORT_EVENT}: everything one source knows right now. */
export interface LimitsReport {
  /** Stable id of the reporting source, for example `"anthropic"` or `"copilot"`. */
  source: string;
  /** Display name of the source, for example `"Claude"` or `"Copilot"`. */
  label?: string;
  /**
   * Pi provider ids this report belongs to, for example `["anthropic", "claude-bridge"]`.
   * pi-limits highlights the report whose provider matches the active model.
   */
  providers?: string[];
  /** Windows in display order. An empty list clears the source. */
  windows: LimitWindow[];
  /** Spend in the current session, if known. */
  spend?: LimitSpend;
  /** When the data was observed, as an ISO 8601 timestamp. Defaults to the time of receipt. */
  observedAt?: string;
}
