import { useLayoutEffect, useRef } from "react";
import { subscriptionProfile, SUBSCRIPTION_SERVICES } from "@krish/core";
import { useT } from "../i18n/useT";
import { useApp, useAppSelector } from "../state/useStore";

/** Full-screen sign-in page of one subscription service. The native view fills the slot; the Done bar sits below it. */
export function SignInView() {
  const app = useApp();
  const { t } = useT();
  const id = useAppSelector((s) => s.signIn);
  const slot = useRef<HTMLDivElement>(null);
  const svc = SUBSCRIPTION_SERVICES.find((s) => s.id === id);
  useLayoutEffect(() => {
    const el = slot.current;
    const host = id ? app.platform.browser?.forProfile(subscriptionProfile(id)) : undefined;
    if (!el || !host) return;
    const place = () => { const r = el.getBoundingClientRect(); void host.setBounds({ x: r.left, y: r.top, width: r.width, height: r.height, visible: true }).catch(() => undefined); };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [id, app]);
  if (!svc) return null;
  return (
    <div className="bcard full" role="dialog" aria-label={svc.name}>
      <div className="bslot" ref={slot} />
      <div className="bpill">
        <span className="blabel">{t("subSignInHint", { name: svc.name })}</span>
        <button type="button" className="primary" onClick={() => void app.subscriptionSignInDone()}>{t("done")}</button>
      </div>
    </div>
  );
}
