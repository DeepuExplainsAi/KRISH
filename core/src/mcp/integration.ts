import type { KeyStore, KVStore } from "../storage";
import type { FetchLike } from "../providers/types";
import { McpClient, type McpTool } from "./client";

const URL_KEY = "mcp:composio:url";
const API_KEY = "mcp:composio:key";
const KV_KEY = "mcp-tools";

interface Saved { tools: McpTool[]; enabled: string[]; syncedAt?: number }

/** What the agent loop needs from an integration. */
export interface ExtraTools {
  tools: McpTool[];
  call(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<string>;
}

/**
 * The user's own Composio MCP connection. URL and key live in the secure key store (the URL can contain a token);
 * the synced tool list and the on/off choices are plain data. Every tool starts OFF: the user turns on what the agent may use.
 */
/** Composio Connect: one MCP server for all the user's connected apps. Sign in key = the ck_ key from Composio Settings > Sessions & API Key. */
export const COMPOSIO_CONNECT_URL = "https://connect.composio.dev/mcp";

export class McpIntegration {
  private saved: Saved = { tools: [], enabled: [] };
  private client?: McpClient;

  constructor(private readonly keys: KeyStore, private readonly kv: KVStore, private readonly fetchFn: FetchLike) {}

  async load() {
    const raw = await this.kv.get(KV_KEY);
    this.saved = raw ? (JSON.parse(raw) as Saved) : { tools: [], enabled: [] };
    this.client = undefined;
  }

  get tools() { return this.saved.tools; }
  get syncedAt() { return this.saved.syncedAt; }
  isEnabled = (name: string) => this.saved.enabled.includes(name);
  async connected() { return Boolean(await this.keys.get(URL_KEY)); }

  private async save() { await this.kv.set(KV_KEY, JSON.stringify(this.saved)); }

  private async getClient(): Promise<McpClient> {
    if (this.client) return this.client;
    const url = await this.keys.get(URL_KEY);
    if (!url) throw new Error("Composio is not connected");
    return (this.client = new McpClient(url, (await this.keys.get(API_KEY)) || undefined, this.fetchFn));
  }

  /** Saves the connection and fetches the tool list. A bad URL or key is not kept. */
  async connect(url: string = COMPOSIO_CONNECT_URL, apiKey?: string): Promise<number> {
    const prevKey = await this.keys.get(API_KEY);
    const client = new McpClient(url.trim(), apiKey?.trim() || undefined, this.fetchFn); // throws on a non-https URL
    const tools = await client.listTools();
    await this.keys.set(URL_KEY, url.trim());
    if (apiKey?.trim()) await this.keys.set(API_KEY, apiKey.trim());
    else if (prevKey) await this.keys.delete(API_KEY);
    this.client = client;
    this.saved = { tools, enabled: this.saved.enabled.filter((n) => tools.some((t) => t.name === n)), syncedAt: Date.now() };
    await this.save();
    return tools.length;
  }

  async sync(): Promise<number> {
    const tools = await (await this.getClient()).listTools();
    this.saved = { tools, enabled: this.saved.enabled.filter((n) => tools.some((t) => t.name === n)), syncedAt: Date.now() };
    await this.save();
    return tools.length;
  }

  async disconnect() {
    await this.keys.delete(URL_KEY);
    await this.keys.delete(API_KEY);
    this.client = undefined;
    this.saved = { tools: [], enabled: [] };
    await this.kv.delete(KV_KEY);
  }

  async setEnabled(name: string, on: boolean) {
    if (!this.saved.tools.some((t) => t.name === name)) return;
    const rest = this.saved.enabled.filter((n) => n !== name);
    this.saved = { ...this.saved, enabled: on ? [...rest, name] : rest };
    await this.save();
  }

  /** Enabled tools only, or undefined when none: nothing is offered to the model by default. */
  async extra(): Promise<ExtraTools | undefined> {
    const tools = this.saved.tools.filter((t) => this.isEnabled(t.name));
    if (!tools.length || !(await this.connected())) return undefined;
    return {
      tools,
      call: async (name, args, signal) => {
        if (!this.isEnabled(name)) throw new Error(`tool ${name} is not enabled`);
        return (await this.getClient()).callTool(name, args, signal);
      },
    };
  }
}
