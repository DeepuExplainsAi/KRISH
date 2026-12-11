import { describe, expect, it, vi } from "vitest";
import { BROWSER_TOOLS, BROWSER_TOOL_NAMES, parseBrowserCall, runBrowserTool, type BrowserDriver } from "../../src/browser";

const driver = (): BrowserDriver => ({
  open: vi.fn(async (url: string) => ({ url, title: "T" })), readDom: vi.fn(async () => "<p>x</p>"), getText: vi.fn(async () => "x"), describe: vi.fn(async () => "Like"),
  click: vi.fn(async () => {}), type: vi.fn(async () => {}), scroll: vi.fn(async () => {}), screenshot: vi.fn(async () => "AAAA"),
});

describe("browser tools", () => {
  it("exposes the seven tools", () => {
    expect(BROWSER_TOOL_NAMES).toEqual(["browser_open", "browser_read_dom", "browser_get_text", "browser_click", "browser_type", "browser_scroll", "browser_screenshot"]);
    expect(BROWSER_TOOLS.find((t) => t.name === "browser_type")?.inputSchema.required).toEqual(["selector", "text"]);
  });
  it("accepts selector and coordinate clicks, rejects extras", () => {
    expect(parseBrowserCall({ name: "browser_click", target: "#a" })).toBeDefined();
    expect(parseBrowserCall({ name: "browser_click", target: { x: 1, y: 2 } })).toBeDefined();
    expect(parseBrowserCall({ name: "browser_click", target: "#a", extra: 1 })).toBeUndefined();
  });
  it("opens https only", () => {
    expect(parseBrowserCall({ name: "browser_open", url: "http://a.com" })).toBeUndefined();
    expect(parseBrowserCall({ name: "browser_open", url: "javascript:alert(1)" })).toBeUndefined();
    expect(parseBrowserCall({ name: "browser_open", url: "https://a.com" })).toBeDefined();
  });
  it("runs a valid call and never throws on bad input or driver errors", async () => {
    const d = driver();
    expect(await runBrowserTool(d, { name: "browser_open", url: "https://a.com" })).toEqual({ ok: true, value: { url: "https://a.com", title: "T" } });
    expect(await runBrowserTool(d, { name: "nope" })).toEqual({ ok: false, error: "invalid browser tool call" });
    d.getText = async () => { throw new Error("boom"); };
    expect(await runBrowserTool(d, { name: "browser_get_text" })).toEqual({ ok: false, error: "boom" });
  });
});
