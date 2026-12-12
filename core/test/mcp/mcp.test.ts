import { describe, expect, it, vi } from "vitest";
import { McpClient, McpIntegration, MemoryKV, MemoryKeyStore, pickRpc, runBrowserAgent, agentPrompt, type AgentStep, type BrowserDriver } from "../../src";

const sse = (o: object) => `event: message\ndata: ${JSON.stringify(o)}\n\n`;
function server(opts: { sseMode?: boolean; status?: number; tools?: object[]; text?: string; isError?: boolean } = {}) {
  const seen: { method?: string; headers: Record<string, string>; params?: unknown }[] = [];
  const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    seen.push({ method: body.method, headers: init?.headers as Record<string, string>, params: body.params });
    if (opts.status) return new Response("no", { status: opts.status });
    if (body.id === undefined) return new Response(null, { status: 202 });
    const result = body.method === "initialize" ? { protocolVersion: "2025-03-26", capabilities: {} }
      : body.method === "tools/list" ? { tools: opts.tools ?? [{ name: "GMAIL_SEND_EMAIL", description: "Send" }, { name: "GITHUB_LIST_REPOS" }] }
      : { content: [{ type: "text", text: opts.text ?? "ok" }], isError: opts.isError };
    const msg = { jsonrpc: "2.0", id: body.id, result };
    return opts.sseMode
      ? new Response(sse(msg), { status: 200, headers: { "content-type": "text/event-stream", "mcp-session-id": "S1" } })
      : new Response(JSON.stringify(msg), { status: 200, headers: { "content-type": "application/json", "mcp-session-id": "S1" } });
  });
  return { fetchFn: fetchFn as never, seen };
}

describe("McpClient", () => {
  it("rejects non-https and credential URLs", () => {
    expect(() => new McpClient("http://x.com/mcp", undefined, fetch)).toThrow(/https/);
    expect(() => new McpClient("https://u:p@x.com/mcp", undefined, fetch)).toThrow();
  });
  it.each([false, true])("initializes once, lists and calls (sse=%s), sends key and session", async (sseMode) => {
    const s = server({ sseMode, text: "sent" });
    const c = new McpClient("https://mcp.test/x", "KEY", s.fetchFn);
    expect((await c.listTools()).map((t) => t.name)).toEqual(["GMAIL_SEND_EMAIL", "GITHUB_LIST_REPOS"]);
    expect(await c.callTool("GMAIL_SEND_EMAIL", { to: "a" })).toBe("sent");
    expect(s.seen.map((x) => x.method)).toEqual(["initialize", "notifications/initialized", "tools/list", "tools/call"]);
    expect(s.seen[0]!.headers["x-api-key"]).toBe("KEY");
    expect(s.seen[3]!.headers["mcp-session-id"]).toBe("S1");
    expect(s.seen[3]!.params as object).toEqual({ name: "GMAIL_SEND_EMAIL", arguments: { to: "a" } });
  });
  it("sends a Composio Connect ck_ key in x-consumer-api-key", async () => {
    const s = server({ sseMode: false, text: "" });
    await new McpClient("https://connect.composio.dev/mcp", "ck_abc", s.fetchFn).listTools();
    expect(s.seen[0]!.headers["x-consumer-api-key"]).toBe("ck_abc");
    expect(s.seen[0]!.headers["x-api-key"]).toBeUndefined();
  });
  it("tool errors become text; auth errors never leak the URL", async () => {
    expect(await new McpClient("https://mcp.test/x", undefined, server({ isError: true, text: "bad" }).fetchFn).callTool("t", {})).toBe("Error: bad");
    const err = await new McpClient("https://mcp.test/secret-token", undefined, server({ status: 401 }).fetchFn).listTools().catch((e: Error) => e.message);
    expect(err).toMatch(/refused/);
    expect(err).not.toContain("secret-token");
  });
  it("pickRpc finds the matching message in a stream", () => {
    expect(pickRpc(sse({ jsonrpc: "2.0", method: "ping" }) + sse({ jsonrpc: "2.0", id: 2, result: 1 }), "text/event-stream", 2)?.result).toBe(1);
  });
});

describe("McpIntegration", () => {
  const make = (s = server()) => { const keys = new MemoryKeyStore(); const kv = new MemoryKV(); return { keys, kv, m: new McpIntegration(keys, kv, s.fetchFn) }; };
  it("connects, keeps secrets only in the key store, starts with everything off", async () => {
    const { keys, kv, m } = make();
    expect(await m.connect("https://mcp.test/tok", "K")).toBe(2);
    expect(await keys.get("mcp:composio:url")).toBe("https://mcp.test/tok");
    expect(JSON.stringify([...(await Promise.all([kv.get("mcp-tools")]))])).not.toContain("tok\"");
    expect(await m.extra()).toBeUndefined();
    await m.setEnabled("GITHUB_LIST_REPOS", true);
    expect((await m.extra())!.tools.map((t) => t.name)).toEqual(["GITHUB_LIST_REPOS"]);
    await expect((await m.extra())!.call("GMAIL_SEND_EMAIL", {})).rejects.toThrow(/not enabled/);
  });
  it("a bad connection is not saved; disconnect wipes everything; choices survive a reload", async () => {
    const bad = make(server({ status: 401 }));
    await expect(bad.m.connect("https://mcp.test/x")).rejects.toThrow();
    expect(await bad.m.connected()).toBe(false);
    const { keys, kv, m } = make();
    await m.connect("https://mcp.test/x"); await m.setEnabled("GMAIL_SEND_EMAIL", true);
    const again = new McpIntegration(keys, kv, server().fetchFn); await again.load();
    expect(again.isEnabled("GMAIL_SEND_EMAIL")).toBe(true);
    await again.disconnect();
    expect(await again.connected()).toBe(false);
    expect(again.tools).toEqual([]);
  });
});

describe("agent with app tools", () => {
  const driver = { open: vi.fn(), readDom: vi.fn(), getText: vi.fn(), describe: vi.fn(), click: vi.fn(), type: vi.fn(), scroll: vi.fn(), screenshot: vi.fn() } as unknown as BrowserDriver;
  const run = (steps: AgentStep[], confirm: (k: string, l: string) => Promise<boolean>, tools = [{ name: "GMAIL_SEND_EMAIL" }, { name: "GITHUB_LIST_REPOS" }]) => {
    const seen: string[][] = []; let i = 0; const call = vi.fn(async () => "a@b.com repo1");
    return runBrowserAgent([], { ask: async (m) => (seen.push(m.map((x) => x.content)), steps[i++]!), driver, confirm: confirm as never, extra: { tools, call } }).then((r) => ({ r, seen, call }));
  };
  it("calls a harmless tool, redacts and fences its result", async () => {
    const { r, seen, call } = await run([{ tool: { name: "GITHUB_LIST_REPOS", arguments: { o: 1 } } }, { reply: "done" }], async () => true);
    expect(r).toBe("done");
    expect(call).toHaveBeenCalledWith("GITHUB_LIST_REPOS", { o: 1 }, undefined);
    expect(seen[1]!.at(-1)).toMatch(/<page_data>\nrepo1|\[REDACTED:email\] repo1/);
    expect(seen[1]!.at(-1)).not.toContain("a@b.com");
  });
  it("asks before a send tool and skips it when declined", async () => {
    const confirm = vi.fn<(k: string, l: string) => Promise<boolean>>(async () => false);
    const { call } = await run([{ tool: { name: "GMAIL_SEND_EMAIL", arguments: { to: "x" } } }, { reply: "ok" }], confirm);
    expect(confirm.mock.calls[0]![0]).toBe("send");
    expect(call).not.toHaveBeenCalled();
  });
  it("rejects non-object arguments; prompt lists only given tools", async () => {
    const { call } = await run([{ tool: { name: "GITHUB_LIST_REPOS", arguments: "x" } }, { reply: "ok" }], async () => true);
    expect(call).not.toHaveBeenCalled();
    expect(agentPrompt({ tools: [{ name: "T1", description: "d" }], call: async () => "" })).toContain("T1");
    expect(agentPrompt()).not.toContain("App tools");
  });
});
