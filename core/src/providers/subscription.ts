import type { BrowserDriver } from "../browser";
import { AbortedError, ProviderError, type Adapter, type ChatMessage } from "./types";

/**
 * A chat website the user already pays for. Krish drives it in its own GeckoView profile (`sub-<id>`), so the login stays on the phone
 * and never mixes with the agent's browser. The selectors are the page's current markup and WILL drift: they are data, fix them here.
 * UNVERIFIED on a device. Using a consumer chat UI through automation may be against the service's terms; the user turns each one on.
 */
export interface SubscriptionService {
  id: string;
  name: string;
  /** Opens a fresh empty chat. */
  url: string;
  /** Message box. */
  input: string;
  send: string;
  /** Every assistant reply; the last match is the newest. */
  reply: string;
}

export const SUBSCRIPTION_SERVICES: SubscriptionService[] = [
  { id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com/", input: "#prompt-textarea", send: 'button[data-testid="send-button"]', reply: '[data-message-author-role="assistant"]' },
  { id: "claude", name: "Claude", url: "https://claude.ai/new", input: 'div[contenteditable="true"]', send: 'button[aria-label="Send message"]', reply: ".font-claude-response" },
  { id: "gemini", name: "Gemini", url: "https://gemini.google.com/app", input: "rich-textarea .ql-editor", send: 'button[aria-label="Send message"]', reply: "message-content" },
];

export const subscriptionProfile = (id: string) => `sub-${id}`;
export const serviceOf = (providerId: string) => SUBSCRIPTION_SERVICES.find((s) => subscriptionProfile(s.id) === providerId);

/** The Android app registers how to get a browser for a profile. Without it (web, desktop) the adapter fails and the router moves on. */
let driverFor: ((profile: string) => BrowserDriver) | undefined;
export const setSubscriptionBrowser = (f: typeof driverFor) => void (driverFor = f);

export interface WaitOpts { pollMs: number; settlePolls: number; inputWaitMs: number; replyWaitMs: number; sleep: (ms: number) => Promise<void> }
const DEFAULT_WAIT: WaitOpts = { pollMs: 1000, settlePolls: 4, inputWaitMs: 15_000, replyWaitMs: 180_000, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };

/** Chat sites take one message: the whole conversation becomes one text. */
export function flatten(messages: ChatMessage[]): string {
  return messages.map((m) => (m.role === "system" ? m.content : `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`)).join("\n\n");
}

/** Asks one subscription chat and returns the finished reply (the reply is done once its text stops changing). */
export async function askSubscription(driver: BrowserDriver, svc: SubscriptionService, prompt: string, signal?: AbortSignal, wait: Partial<WaitOpts> = {}): Promise<string> {
  const w = { ...DEFAULT_WAIT, ...wait };
  const check = () => { if (signal?.aborted) throw new AbortedError(); };
  const fail = (kind: "auth" | "server" | "timeout", msg: string) => new ProviderError(kind, msg);
  try {
    await driver.open(svc.url);
    // No message box after the page loads: the user is signed out (or the markup changed).
    let ready = false;
    for (let t = 0; t <= w.inputWaitMs && !ready; t += w.pollMs) {
      check();
      ready = await driver.describe(svc.input).then(() => true, () => false);
      if (!ready) await w.sleep(w.pollMs);
    }
    if (!ready) throw fail("auth", `${svc.name}: sign in again`);
    await driver.type(svc.input, prompt);
    await w.sleep(400); // the send button enables after the input event is handled
    await driver.click(svc.send);
    let last = "";
    let same = 0;
    for (let t = 0; t <= w.replyWaitMs; t += w.pollMs) {
      check();
      await w.sleep(w.pollMs);
      const text = (await driver.getText(svc.reply).catch(() => "")).trim();
      same = text && text === last ? same + 1 : 0;
      last = text;
      if (last && same >= w.settlePolls) return last;
    }
    throw fail("timeout", `${svc.name} did not finish answering`);
  } catch (e) {
    if (e instanceof ProviderError || e instanceof AbortedError) throw e;
    throw fail("server", e instanceof Error ? e.message : `${svc.name} failed`);
  }
}

export const subscriptionAdapter: Adapter = {
  async complete(call, _model, req) {
    const svc = serviceOf(call.config.id);
    if (!svc || !driverFor) throw new ProviderError("network", "personal subscriptions need the Android app");
    return askSubscription(driverFor(call.config.id), svc, flatten(req.messages), call.signal);
  },
  async listModels() { return [{ id: "web", displayName: "Web chat" }]; },
};

/** Provider entry for a service, as the router sees it. The sign-in is the credential, so no key is stored. */
export const subscriptionProvider = (svc: SubscriptionService): import("./types").ProviderConfig => ({
  id: subscriptionProfile(svc.id), name: `${svc.name} (subscription)`, kind: "subscription", baseUrl: svc.url, enabled: true, keyless: true, defaultModel: "web",
  models: { fetchedAt: 0, items: [{ id: "web" }] },
});
