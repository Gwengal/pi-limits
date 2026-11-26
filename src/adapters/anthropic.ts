import type { LimitStatus, LimitWindow, LimitsReport } from "../contract.js";

const PREFIX = "anthropic-ratelimit-unified-";

/** The two Claude windows, with the claim name the `representative-claim` header uses for each. */
const WINDOWS = [
  { id: "5h", label: "5h", claim: "five_hour" },
  { id: "7d", label: "Week", claim: "seven_day" },
] as const;

/**
 * Converts Anthropic's "unified" rate-limit headers into a {@link LimitsReport}.
 *
 * Anthropic sends these headers on every Messages API response. Pi emits them through
 * `after_provider_response` for the built-in `anthropic` provider. `pi-claude-bridge`
 * rebuilds the same headers from Claude Code's `rate_limit_event`, so both providers
 * produce the same report.
 *
 * Returns `undefined` when neither utilization header is present, so responses from
 * other providers are ignored instead of clearing the Claude bar.
 *
 * @param headers - Response headers with lowercase names. Values are strings or missing.
 */
export function reportFromAnthropicHeaders(
  headers: Record<string, string | undefined>,
): LimitsReport | undefined {
  const windows: LimitWindow[] = [];
  for (const spec of WINDOWS) {
    const window = windowFromHeaders(headers, spec);
    if (window) windows.push(window);
  }
  if (windows.length === 0) return undefined;

  return {
    source: "anthropic",
    label: "Claude",
    providers: ["anthropic", "claude-bridge"],
    windows,
  };
}

/** Builds one window, or returns `undefined` when its utilization header is missing or not a number. */
function windowFromHeaders(
  headers: Record<string, string | undefined>,
  spec: (typeof WINDOWS)[number],
): LimitWindow | undefined {
  const fraction = parseNumber(headers[`${PREFIX}${spec.id}-utilization`]);
  if (fraction === undefined) return undefined;

  const resetsAt = isoFromUnixSeconds(headers[`${PREFIX}${spec.id}-reset`]);
  const status = statusFromHeaders(headers, spec);

  return {
    id: spec.id,
    label: spec.label,
    usedPercent: fraction * 100,
    ...(resetsAt === undefined ? {} : { resetsAt }),
    ...(status === undefined ? {} : { status }),
  };
}

/**
 * Status of a window, set only when the headers say something about it.
 *
 * The unified status applies to the window named by `representative-claim` (the binding one).
 * Other windows stay undefined so that pi-limits derives their status from the percentage.
 */
function statusFromHeaders(
  headers: Record<string, string | undefined>,
  spec: (typeof WINDOWS)[number],
): LimitStatus | undefined {
  if (headers[`${PREFIX}representative-claim`] !== spec.claim) return undefined;

  const unified = headers[`${PREFIX}status`];
  if (unified === "rejected") {
    // Rejected while Extra Usage is allowed means the request is billed as overage, not blocked.
    return headers[`${PREFIX}overage-status`] === "allowed" ? "overage" : "exhausted";
  }
  if (unified === "allowed_warning") return "warning";
  return undefined;
}

/** Parses a header value as a finite number. Empty strings count as missing, because `Number("")` is 0. */
function parseNumber(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

/** Converts a Unix timestamp in seconds to ISO 8601, or `undefined` when the header is unusable. */
function isoFromUnixSeconds(raw: string | undefined): string | undefined {
  const seconds = parseNumber(raw);
  if (seconds === undefined) return undefined;
  const date = new Date(seconds * 1000);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}
