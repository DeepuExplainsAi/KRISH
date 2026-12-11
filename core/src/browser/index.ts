import { z } from "zod";

/** A click target: a CSS selector or viewport coordinates. */
export const ClickTargetSchema = z.union([z.string().min(1).max(500), z.strictObject({ x: z.number().min(0), y: z.number().min(0) })]);
export type ClickTarget = z.infer<typeof ClickTargetSchema>;

/** The agent's local browser tools (GeckoView + built-in WebExtension). Strict: unknown fields are rejected. */
export const BrowserCallSchema = z.discriminatedUnion("name", [
  z.strictObject({ name: z.literal("browser_open"), url: z.url({ protocol: /^https$/ }).max(2048) }),
  z.strictObject({ name: z.literal("browser_read_dom") }),
  z.strictObject({ name: z.literal("browser_get_text") }),
  z.strictObject({ name: z.literal("browser_click"), target: ClickTargetSchema }),
  z.strictObject({ name: z.literal("browser_type"), selector: z.string().min(1).max(500), text: z.string().max(4000) }),
  z.strictObject({ name: z.literal("browser_scroll"), direction: z.enum(["up", "down", "left", "right"]), amount: z.number().int().min(1).max(10_000) }),
  z.strictObject({ name: z.literal("browser_screenshot") }),
]);
export type BrowserCall = z.infer<typeof BrowserCallSchema>;
export type BrowserToolName = BrowserCall["name"];
export const BROWSER_TOOL_NAMES = BrowserCallSchema.options.map((o) => o.shape.name.value) as BrowserToolName[];

export function parseBrowserCall(input: unknown): BrowserCall | undefined {
  const r = BrowserCallSchema.safeParse(input);
  return r.success ? r.data : undefined;
}

/** Tool descriptors in the shape LLM tool-calling APIs and MCP use. */
export const BROWSER_TOOLS = BrowserCallSchema.options.map((o) => {
  const { properties = {}, required = [] } = z.toJSONSchema(o) as { properties?: Record<string, unknown>; required?: string[] };
  const rest = Object.fromEntries(Object.entries(properties).filter(([k]) => k !== "name"));
  return { name: o.shape.name.value, inputSchema: { type: "object", properties: rest, required: required.filter((k) => k !== "name") } };
});

export interface PageSnapshot { url: string; title: string }

/** The browser as the agent loop sees it. Android implements it with GeckoView; tests use a fake. */
export interface BrowserDriver {
  open(url: string): Promise<PageSnapshot>;
  readDom(): Promise<string>;
  /** Page text; with a selector, the text of the last element that matches it. */
  getText(selector?: string): Promise<string>;
  /** Visible label of what a click would hit (text, aria-label, value), so the safety gate can judge it before the click. */
  describe(target: ClickTarget): Promise<string>;
  click(target: ClickTarget): Promise<void>;
  type(selector: string, text: string): Promise<void>;
  scroll(direction: "up" | "down" | "left" | "right", amount: number): Promise<void>;
  /** PNG, base64 (no data: prefix). */
  screenshot(): Promise<string>;
}

export type BrowserResult = { ok: true; value?: unknown } | { ok: false; error: string };

/** Validates a tool call and runs it. Never throws: a bad call or driver error becomes `{ok:false}` for the model to read. */
export async function runBrowserTool(driver: BrowserDriver, input: unknown): Promise<BrowserResult> {
  const call = parseBrowserCall(input);
  if (!call) return { ok: false, error: "invalid browser tool call" };
  try {
    switch (call.name) {
      case "browser_open": return { ok: true, value: await driver.open(call.url) };
      case "browser_read_dom": return { ok: true, value: await driver.readDom() };
      case "browser_get_text": return { ok: true, value: await driver.getText() };
      case "browser_click": await driver.click(call.target); return { ok: true };
      case "browser_type": await driver.type(call.selector, call.text); return { ok: true };
      case "browser_scroll": await driver.scroll(call.direction, call.amount); return { ok: true };
      case "browser_screenshot": return { ok: true, value: await driver.screenshot() };
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export * from "./agent";
