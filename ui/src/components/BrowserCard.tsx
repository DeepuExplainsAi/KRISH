import { useEffect, useLayoutEffect, useRef } from "react";
import { useT } from "../i18n/useT";
import { useApp, useAppSelector } from "../state/useStore";

const PILL_H = 40;

/**
 * Live view of the agent's browser inside the chat thread. The native GeckoView is a separate view above the page, so the card only
 * reserves a rectangle and keeps the native view glued to it (clipped to the visible part of the thread). The status pill and the
 * expand button sit in a strip BELOW that rectangle, because HTML cannot draw over a native view.
 * Only the newest card is live; older ones show a short note.
 */
export function BrowserCard({ live }: { live: boolean }) {
  const app = useApp();
  const { t } = useT();
  const view = useAppSelector((s) => s.browser);
  const full = useAppSelector((s) => s.browserFullscreen);
  const blocked = useAppSelector((s) => !!s.confirm); // a native view would cover the confirmation dialog
  const slot = useRef<HTMLDivElement>(null);
  const host = app.platform.browser;

  useLayoutEffect(() => {
    const el = slot.current;
    if (!live || !host || !el) return;
    let raf = 0;
    const place = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const clip = full ? { top: 0, bottom: window.innerHeight } : (el.closest(".thread")?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight });
      const top = Math.max(r.top, clip.top);
      const bottom = Math.min(r.bottom, clip.bottom);
      const visible = !blocked && bottom - top > 24 && r.width > 0;
      void host.setBounds({ x: r.left, y: top, width: r.width, height: Math.max(bottom - top, 0), visible }).catch(() => undefined);
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(place); };
    place();
    const thread = el.closest(".thread");
    thread?.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    if (thread) ro.observe(thread);
    return () => {
      thread?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
      void host.setBounds({ x: 0, y: 0, width: 0, height: 0, visible: false }).catch(() => undefined);
    };
  }, [live, host, full, blocked]);

  useEffect(() => {
    if (!full) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") app.setBrowserFullscreen(false); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [full, app]);

  if (!live) return <div className="bcard ended muted">{t("browserEnded")}</div>;
  const busy = view?.loading || !!view?.action;
  const label = view?.action ?? (view?.title || view?.url || t("browserBlank"));
  return (
    <div className={`bcard${full ? " full" : ""}`}>
      <div className="bslot" ref={slot} />
      <div className="bpill" style={{ height: PILL_H }}>
        <span className={`bdot${busy ? " busy" : ""}`} aria-hidden="true">{busy ? "" : "✓"}</span>
        <span className="blabel" title={view?.url}>{label}</span>
        <button type="button" className="icon" aria-label={full ? t("browserShrink") : t("browserExpand")} title={full ? t("browserShrink") : t("browserExpand")} onClick={() => app.setBrowserFullscreen(!full)}>{full ? "⤡" : "⤢"}</button>
      </div>
    </div>
  );
}
