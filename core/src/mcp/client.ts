import type { FetchLike } from "../providers/types";

export interface McpTool { name: string; description?: string; inputSchema?: Record<string, unknown> }

const PROTOCOL = "2025-03-26";
const MAX_RESULT = 100_000;
const MAX_TOOLS = 1000;

type Rpc = { jsonrpc: "2.0"; id?: number; result?: unknown; error?: { code: number; message: string } };

/** A response body is either one JSON message or an SSE stream; return the message with this id. */
export function pickRpc(body: string, contentType: string, id: number): Rpc | undefined {
  if (!contentType.includes("text/event-stream")) {
    const j = JSON.parse(body) as Rpc | Rpc[];
    return Array.isArray(j) ? j.find((m) => m.id === id) : j;
  }
  for (const block of body.split(/\r?\n\r?\n/)) {
    const data = block.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
    if (!data) continue;
    try { const m = JSON.parse(data) as Rpc; if (m.id === id) return m; } catch { /* keep-alive or partial */ }
  }
  return undefined;
}

/**
 * Minimal MCP client over Streamable HTTP (JSON-RPC by POST), enough for Composio: initialize, tools/list, tools/call.
 * Talks straight from the phone. The URL may carry a secret, so it is never put in an error message.
 */
export class McpClient {
  private id = 0;
  private session?: string;
  private ready?: Promise<void>;

  constructor(private readonly url: string, private readonly apiKey: string | undefined, private readonly fetchFn: FetchLike) {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password) throw new Error("The MCP address must be an https URL without a username or password");
  }

  private async post(body: object, expectId?: number, signal?: AbortSignal): Promise<Rpc | undefined> {
    const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": PROTOCOL };
    // Composio Connect keys (ck_...) use their own header; a project key (ak_...) or other server uses x-api-key.
    if (this.apiKey) headers[this.apiKey.startsWith("ck_") ? "x-consumer-api-key" : "x-api-key"] = this.apiKey;
    if (this.session) headers["mcp-session-id"] = this.session;
    const res = await this.fetchFn(this.url, { method: "POST", headers, body: JSON.stringify(body), signal });
    this.session = res.headers.get("mcp-session-id") ?? this.session;
    if (res.status === 401 || res.status === 403) throw new Error("Composio refused the key or URL (check it in Integrations)");
    if (!res.ok) throw new Error(`MCP server answered HTTP ${res.status}`);
    if (expectId === undefined) return undefined;
    const msg = pickRpc(await res.text(), res.headers.get("content-type") ?? "", expectId);
    if (!msg) throw new Error("MCP server sent no answer");
    if (msg.error) throw new Error(msg.error.message.slice(0, 300));
    return msg;
  }

  private rpc(method: string, params: object, signal?: AbortSignal) {
    const id = ++this.id;
    return this.post({ jsonrpc: "2.0", id, method, params }, id, signal).then((m) => m?.result);
  }

  private init(): Promise<void> {
    this.ready ??= (async () => {
      await this.rpc("initialize", { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "krish", version: "0.1" } });
      await this.post({ jsonrpc: "2.0", method: "notifications/initialized" });
    })().catch((e: unknown) => { this.ready = undefined; throw e; });
    return this.ready;
  }

  async listTools(signal?: AbortSignal): Promise<McpTool[]> {
    await this.init();
    const out: McpTool[] = [];
    let cursor: string | undefined;
    do {
      const r = (await this.rpc("tools/list", cursor ? { cursor } : {}, signal)) as { tools?: McpTool[]; nextCursor?: string } | undefined;
      for (const t of r?.tools ?? []) if (typeof t?.name === "string") out.push({ name: t.name, description: t.description, inputSchema: t.inputSchema });
      cursor = r?.nextCursor;
    } while (cursor && out.length < MAX_TOOLS);
    return out.slice(0, MAX_TOOLS);
  }

  /** Text of the result. A tool-level failure (`isError`) comes back as `Error: ...` text for the model to read. */
  async callTool(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
    await this.init();
    const r = (await this.rpc("tools/call", { name, arguments: args }, signal)) as { content?: { type: string; text?: string }[]; isError?: boolean } | undefined;
    const text = (r?.content ?? []).map((c) => (c.type === "text" ? c.text ?? "" : `[${c.type}]`)).join("\n").slice(0, MAX_RESULT);
    return r?.isError ? `Error: ${text || "the tool failed"}` : text;
  }
}
