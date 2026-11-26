import { describe, expect, it, vi } from "vitest";
import piLimits, { LIMITS_REPORT_EVENT } from "./index.js";

type Handler = (event: unknown, ctx: unknown) => void;

/** A fake of the small part of Pi's ExtensionAPI that pi-limits uses. */
function fakePi() {
  const hooks = new Map<string, Handler>();
  const bus = new Map<string, (payload: unknown) => void>();
  const ui = {
    theme: { fg: (_color: string, text: string) => text },
    setStatus: vi.fn<(key: string, text: string | undefined) => void>(),
    notify: vi.fn<(message: string, level: string) => void>(),
  };
  const ctx = { ui, model: { provider: "claude-bridge" } };
  const pi = {
    on: (name: string, handler: Handler) => hooks.set(name, handler),
    events: { on: (name: string, handler: (payload: unknown) => void) => bus.set(name, handler) },
  };
  return {
    pi,
    ui,
    ctx,
    fire: (name: string, event: unknown) => hooks.get(name)?.(event, ctx),
    emit: (name: string, payload: unknown) => bus.get(name)?.(payload),
  };
}

describe("piLimits", () => {
  it("shows Anthropic limits from provider response headers", () => {
    const fake = fakePi();
    piLimits(fake.pi as never);
    fake.fire("session_start", {});

    fake.fire("after_provider_response", {
      headers: {
        "anthropic-ratelimit-unified-status": "allowed",
        "anthropic-ratelimit-unified-5h-utilization": "0.34",
        "anthropic-ratelimit-unified-7d-utilization": "0.26",
      },
    });

    const text = fake.ui.setStatus.mock.lastCall?.[1] ?? "";
    expect(text).toContain("34%");
    expect(text).toContain("26%");
  });

  it("shows a report another extension emits on the event bus", () => {
    const fake = fakePi();
    piLimits(fake.pi as never);
    fake.fire("session_start", {});

    fake.fire("model_select", { model: { provider: "copilot-bridge" } });
    fake.emit(LIMITS_REPORT_EVENT, {
      source: "copilot",
      label: "Copilot",
      providers: ["copilot-bridge"],
      windows: [{ id: "premium", label: "Premium", usedPercent: 37.3, used: 1119, limit: 3000, unit: "req" }],
    });

    expect(fake.ui.setStatus.mock.lastCall?.[1]).toContain("37%");
  });

  it("shows only the limits of the active provider when switching models", () => {
    const fake = fakePi();
    piLimits(fake.pi as never);
    fake.fire("session_start", {});
    fake.fire("after_provider_response", {
      headers: { "anthropic-ratelimit-unified-5h-utilization": "0.34" },
    });
    fake.emit(LIMITS_REPORT_EVENT, {
      source: "copilot",
      providers: ["copilot-bridge"],
      windows: [{ id: "premium", label: "Premium", usedPercent: 37.3 }],
    });

    fake.fire("model_select", { model: { provider: "copilot-bridge" } });
    const onCopilot = fake.ui.setStatus.mock.lastCall?.[1] ?? "";
    fake.fire("model_select", { model: { provider: "openai" } });
    const onOther = fake.ui.setStatus.mock.lastCall?.[1];

    expect(onCopilot).toContain("37%");
    expect(onCopilot).not.toContain("34%");
    expect(onOther).toBeUndefined();
  });

  it("warns once per distinct invalid report and keeps the footer unchanged", () => {
    const fake = fakePi();
    piLimits(fake.pi as never);
    fake.fire("session_start", {});

    fake.emit(LIMITS_REPORT_EVENT, { source: "broken" });
    fake.emit(LIMITS_REPORT_EVENT, { source: "broken" });

    expect(fake.ui.notify).toHaveBeenCalledTimes(1);
    expect(fake.ui.notify.mock.lastCall?.[0]).toContain("windows must be an array");
  });
});
