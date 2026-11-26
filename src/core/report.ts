import type { LimitSpend, LimitStatus, LimitWindow, LimitsReport } from "../contract.js";

/** A report after validation, with defaults filled in. */
export interface ValidReport extends LimitsReport {
  observedAt: string;
  windows: Array<LimitWindow & { status: LimitStatus }>;
}

/** Result of {@link parseReport}: either a valid report or the reason it was rejected. */
export type ParseResult = { ok: true; report: ValidReport } | { ok: false; error: string };

/** Share of a window, in percent, from which a window counts as a warning when the source sends no status. */
export const WARNING_PERCENT = 80;

const STATUSES: readonly LimitStatus[] = ["ok", "warning", "exhausted", "overage"];

/**
 * Validates an untrusted event payload and fills in defaults.
 *
 * Third-party extensions emit this payload, so nothing about its shape is assumed.
 * Percentages are clamped to 0..100 instead of rejected, because a source that reports
 * 100.4 % due to rounding should still show up.
 *
 * @param payload - Whatever was emitted on the event bus.
 * @param now - Time of receipt, used when the payload has no `observedAt`.
 */
export function parseReport(payload: unknown, now: Date = new Date()): ParseResult {
  if (!isRecord(payload)) return fail("payload must be an object");
  if (!isNonEmptyString(payload.source)) return fail("source must be a non-empty string");
  if (!Array.isArray(payload.windows)) return fail("windows must be an array");

  const windows: ValidReport["windows"] = [];
  for (const [index, raw] of payload.windows.entries()) {
    const window = parseWindow(raw);
    if (typeof window === "string") return fail(`windows[${index}]: ${window}`);
    windows.push(window);
  }

  if (payload.label !== undefined && typeof payload.label !== "string") return fail("label must be a string");
  if (payload.providers !== undefined && !isStringArray(payload.providers)) {
    return fail("providers must be an array of strings");
  }

  const spend = payload.spend === undefined ? undefined : parseSpend(payload.spend);
  if (typeof spend === "string") return fail(`spend: ${spend}`);

  const observedAt = payload.observedAt === undefined ? now.toISOString() : payload.observedAt;
  if (!isIsoDate(observedAt)) return fail("observedAt must be an ISO 8601 timestamp");

  return {
    ok: true,
    report: {
      source: payload.source,
      ...(payload.label === undefined ? {} : { label: payload.label }),
      ...(payload.providers === undefined ? {} : { providers: payload.providers }),
      windows,
      ...(spend === undefined ? {} : { spend }),
      observedAt,
    },
  };
}

/** Validates one window. Returns the reason as a string when it is invalid. */
function parseWindow(raw: unknown): (LimitWindow & { status: LimitStatus }) | string {
  if (!isRecord(raw)) return "must be an object";
  if (!isNonEmptyString(raw.id)) return "id must be a non-empty string";
  if (!isNonEmptyString(raw.label)) return "label must be a non-empty string";
  if (!isFiniteNumber(raw.usedPercent)) return "usedPercent must be a finite number";
  for (const key of ["used", "limit"] as const) {
    if (raw[key] !== undefined && !isFiniteNumber(raw[key])) return `${key} must be a finite number`;
  }
  if (raw.unit !== undefined && typeof raw.unit !== "string") return "unit must be a string";
  if (raw.resetsAt !== undefined && !isIsoDate(raw.resetsAt)) return "resetsAt must be an ISO 8601 timestamp";
  if (raw.status !== undefined && !STATUSES.includes(raw.status as LimitStatus)) {
    return `status must be one of ${STATUSES.join(", ")}`;
  }

  const usedPercent = Math.min(100, Math.max(0, raw.usedPercent));
  return {
    id: raw.id,
    label: raw.label,
    usedPercent,
    ...(raw.used === undefined ? {} : { used: raw.used as number }),
    ...(raw.limit === undefined ? {} : { limit: raw.limit as number }),
    ...(raw.unit === undefined ? {} : { unit: raw.unit }),
    ...(raw.resetsAt === undefined ? {} : { resetsAt: raw.resetsAt }),
    status: (raw.status as LimitStatus | undefined) ?? statusFromPercent(usedPercent),
  };
}

/** Validates the optional spend block. Returns the reason as a string when it is invalid. */
function parseSpend(raw: unknown): LimitSpend | string {
  if (!isRecord(raw)) return "must be an object";
  if (!isFiniteNumber(raw.amount)) return "amount must be a finite number";
  if (!isNonEmptyString(raw.unit)) return "unit must be a non-empty string";
  return { amount: raw.amount, unit: raw.unit };
}

/** Derives a status for sources that report only a percentage. */
export function statusFromPercent(usedPercent: number): LimitStatus {
  if (usedPercent >= 100) return "exhausted";
  return usedPercent >= WARNING_PERCENT ? "warning" : "ok";
}

function fail(error: string): ParseResult {
  return { ok: false, error };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}
