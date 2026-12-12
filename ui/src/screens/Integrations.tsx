import { useEffect, useState } from "react";
import { COMPOSIO_CONNECT_URL } from "@krish/core";
import { useT } from "../i18n/useT";
import { useApp, useAppSelector } from "../state/useStore";

/** The user's own Composio MCP connection: paste the MCP URL (and key if asked), see the synced tools, switch each on or off. Everything starts off. */
export function Integrations() {
  const app = useApp();
  const { t } = useT();
  useAppSelector((s) => s.mcpRev);
  const [connected, setConnected] = useState(false);
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => void app.mcp.connected().then(setConnected), [app, app.state.mcpRev]);

  const run = (job: () => Promise<string>) => {
    setBusy(true);
    setMsg("");
    job().catch((e: unknown) => setMsg(e instanceof Error ? e.message : String(e))).finally(() => setBusy(false));
  };
  const connect = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => { const n = await app.mcpConnect(url.trim() || COMPOSIO_CONNECT_URL, key || undefined); setUrl(""); setKey(""); return t("mcpSynced", { n: String(n) }); });
  };
  const tools = app.mcp.tools.filter((x) => `${x.name} ${x.description ?? ""}`.toLowerCase().includes(q.toLowerCase())).slice(0, 80);
  const enabled = app.mcp.tools.filter((x) => app.mcp.isEnabled(x.name)).length;

  return (
    <section>
      <h2>{t("integrations")}</h2>
      <p className="muted">{t("mcpIntro")}</p>
      {!connected ? (
        <form className="card" onSubmit={connect}>
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={t("mcpUrl")} inputMode="url" autoCapitalize="off" autoCorrect="off" />
          <input value={key} onChange={(e) => setKey(e.target.value)} placeholder={t("mcpKey")} type="password" autoComplete="off" />
          <button className="primary" type="submit" disabled={busy || !(url.trim() || key.trim())}>{t("mcpConnect")}</button>
        </form>
      ) : (
        <div className="card">
          <p>{t("mcpConnected", { n: String(app.mcp.tools.length), on: String(enabled) })}</p>
          <div className="row">
            <button disabled={busy} onClick={() => run(async () => t("mcpSynced", { n: String(await app.mcpSync()) }))}>{t("mcpSync")}</button>
            <button disabled={busy} onClick={() => run(async () => { await app.mcpDisconnect(); return ""; })}>{t("mcpDisconnect")}</button>
          </div>
        </div>
      )}
      {msg && <p role="status">{msg}</p>}
      {connected && (
        <>
          <p className="muted small">{t("mcpOffNote")}</p>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("mcpSearch", { count: String(app.mcp.tools.length) })} />
          <ul className="list scroll">
            {tools.map((x) => (
              <li key={x.name}>
                <span className="mname">{x.name}<small className="muted"> {(x.description ?? "").slice(0, 90)}</small></span>
                <label className="row"><input type="checkbox" checked={app.mcp.isEnabled(x.name)} onChange={(e) => void app.mcpToggle(x.name, e.target.checked)} /> {t("mcpEnable")}</label>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
