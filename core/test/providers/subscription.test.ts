import { describe, expect, it } from "vitest";
import type { BrowserDriver } from "../../src/browser";
import { askSubscription, flatten, SUBSCRIPTION_SERVICES } from "../../src/providers/subscription";
import { AbortedError, ProviderError } from "../../src/providers/types";

const svc = SUBSCRIPTION_SERVICES[0]!;
const fast = { pollMs: 1, settlePolls: 2, inputWaitMs: 3, replyWaitMs: 50, sleep: async () => {} };

function fake(o: { signedOut?: boolean; replies?: string[] }): BrowserDriver & { log: string[] } {
  const log: string[] = [];
  const replies = [...(o.replies ?? [])];
  return {
    log,
    open: async (u) => { log.push(`open ${u}`); return { url: u, title: "" }; },
    readDom: async () => "", screenshot: async () => "", scroll: async () => {},
    describe: async () => { if (o.signedOut) throw new Error("no element"); return ""; },
    type: async (s, t) => { log.push(`type ${s} ${t}`); },
    click: async (t) => { log.push(`click ${String(t)}`); },
    getText: async () => replies.length > 1 ? replies.shift()! : (replies[0] ?? ""),
  };
}

describe("subscription chat", () => {
  it("sends the prompt and returns the reply once its text stops changing", async () => {
    const d = fake({ replies: ["", "Hel", "Hello", "Hello"] });
    expect(await askSubscription(d, svc, "hi", undefined, fast)).toBe("Hello");
    expect(d.log).toEqual([`open ${svc.url}`, `type ${svc.input} hi`, `click ${svc.send}`]);
  });
  it("reports a signed-out service as an auth error and sends nothing", async () => {
    const d = fake({ signedOut: true });
    await expect(askSubscription(d, svc, "hi", undefined, fast)).rejects.toMatchObject({ kind: "auth" });
    expect(d.log).toEqual([`open ${svc.url}`]);
  });
  it("times out when no reply appears", async () => {
    await expect(askSubscription(fake({ replies: [""] }), svc, "hi", undefined, fast)).rejects.toBeInstanceOf(ProviderError);
  });
  it("stops when aborted", async () => {
    const c = new AbortController(); c.abort();
    await expect(askSubscription(fake({ replies: ["x"] }), svc, "hi", c.signal, fast)).rejects.toBeInstanceOf(AbortedError);
  });
  it("flattens a conversation into one message", () => {
    expect(flatten([{ role: "system", content: "S" }, { role: "user", content: "U" }])).toBe("S\n\nUser: U");
  });
});
