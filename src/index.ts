import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { reportFromAnthropicHeaders } from "./adapters/anthropic.js";
import { LIMITS_REPORT_EVENT } from "./contract.js";
import { alignRight, renderReports } from "./ui/render.js";
import { parseReport } from "./core/report.js";
import { LimitsStore } from "./core/store.js";

export { LIMITS_REPORT_EVENT } from "./contract.js";
export type { LimitSpend, LimitStatus, LimitWindow, LimitsReport } from "./contract.js";

/** Key of our entry in Pi's footer status line. Footer extensions such as pi-statusbar show it by this key. */
const STATUS_KEY = "pi-limits";

/** Reports older than this are shown dimmed. */
const STALE_AFTER_MS = 15 * 60_000;

/**
 * pi-limits extension entry point.
 *
 * Collects quota and rate-limit windows from two kinds of sources and shows them in the footer:
 * - built in: Anthropic unified rate-limit headers (the `anthropic` provider and pi-claude-bridge),
 * - any extension that emits {@link LIMITS_REPORT_EVENT} on `pi.events`.
 *
 * Set `PI_LIMITS_ALIGN=left` to keep the line left-aligned, for example inside a custom footer.
 *
 * @param pi - The Pi extension API.
 */
export default function piLimits(pi: ExtensionAPI): void {
  const store = new LimitsStore(STALE_AFTER_MS);
  const alignLeft = process.env.PI_LIMITS_ALIGN === "left";
  const reportedErrors = new Set<string>();

  // Event-bus listeners get no context, so we remember the UI from the last hook that had one.
  let ui: ExtensionContext["ui"] | undefined;
  let activeProvider: string | undefined;

  const render = (): void => {
    if (!ui) return;
    // Only the active provider's limits: the others are not what this session spends right now.
    const line = renderReports(store.listActive(activeProvider), ui.theme, { now: new Date() });
    const text = line === "" ? undefined : alignLeft ? line : alignRight(line, process.stdout.columns ?? 120);
    ui.setStatus(STATUS_KEY, text);
  };

  const accept = (payload: unknown): void => {
    const result = parseReport(payload);
    if (!result.ok) {
      // Tell the extension author once per distinct problem instead of failing silently or spamming.
      if (!reportedErrors.has(result.error)) {
        reportedErrors.add(result.error);
        ui?.notify(`pi-limits ignored a report: ${result.error}`, "warning");
      }
      return;
    }
    store.put(result.report);
    render();
  };

  pi.events.on(LIMITS_REPORT_EVENT, accept);

  pi.on("session_start", (_event, ctx) => {
    ui = ctx.ui;
    activeProvider = ctx.model?.provider;
    render();
  });

  pi.on("model_select", (event, ctx) => {
    ui = ctx.ui;
    activeProvider = event.model.provider;
    render();
  });

  pi.on("after_provider_response", (event, ctx) => {
    ui = ctx.ui;
    const report = reportFromAnthropicHeaders(event.headers ?? {});
    if (report) accept(report);
  });

  process.stdout.on("resize", render);
  pi.on("session_shutdown", () => {
    process.stdout.off("resize", render);
  });
}
