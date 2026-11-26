import type { ValidReport } from "./report.js";

/** A stored report together with whether it is still fresh. */
export interface StoredReport {
  report: ValidReport;
  /** True when the report is older than the store's `maxAgeMs`. */
  stale: boolean;
}

/**
 * Keeps the latest report per source.
 *
 * Sources report whenever they learn something new, so the newest report wins.
 * Reports never expire on their own: an old value is still useful (for example the
 * Claude week while working on Copilot), it is only marked as stale.
 */
export class LimitsStore {
  private readonly reports = new Map<string, ValidReport>();

  /**
   * @param maxAgeMs - Age after which a report counts as stale.
   */
  constructor(private readonly maxAgeMs: number) {}

  /** Stores a report. A report with no windows removes its source. */
  put(report: ValidReport): void {
    if (report.windows.length === 0 && report.spend === undefined) {
      this.reports.delete(report.source);
      return;
    }
    this.reports.set(report.source, report);
  }

  /** Removes everything, for example when the Pi session changes. */
  clear(): void {
    this.reports.clear();
  }

  /**
   * Returns all stored reports in display order: the one matching the active provider first,
   * the others after it in the order they first arrived.
   *
   * @param activeProvider - Pi provider id of the current model, if any.
   * @param now - Reference time for the staleness check.
   */
  list(activeProvider: string | undefined, now: Date = new Date()): StoredReport[] {
    const all = [...this.reports.values()].map((report) => ({
      report,
      stale: now.getTime() - Date.parse(report.observedAt) > this.maxAgeMs,
    }));
    const isActive = (entry: StoredReport) =>
      activeProvider !== undefined && (entry.report.providers ?? []).includes(activeProvider);

    return [...all.filter(isActive), ...all.filter((entry) => !isActive(entry))];
  }

  /**
   * Returns only the reports that belong to the active provider.
   *
   * Used by the footer: limits of other providers are hidden while they are not in use.
   *
   * @param activeProvider - Pi provider id of the current model; nothing matches when undefined.
   * @param now - Reference time for the staleness check.
   */
  listActive(activeProvider: string | undefined, now: Date = new Date()): StoredReport[] {
    if (activeProvider === undefined) return [];
    return this.list(activeProvider, now).filter((entry) =>
      (entry.report.providers ?? []).includes(activeProvider),
    );
  }
}
