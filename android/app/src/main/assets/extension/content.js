// Runs in the page's isolated content-script world. Page scripts cannot call into it; it only answers the Krish app.
(() => {
  const MAX_TEXT = 100_000;
  const MAX_DOM = 200_000;
  const port = browser.runtime.connectNative("krish");

  const find = (selector) => {
    const el = document.querySelector(selector);
    if (!el) throw new Error(`no element matches ${selector}`);
    return el;
  };
  const isPassword = (el) => el instanceof HTMLInputElement && el.type === "password";

  const commands = {
    // With a selector: the text of the LAST match (the newest chat reply), or "" while none exists yet.
    getText: ({ selector } = {}) => {
      const el = selector ? [...document.querySelectorAll(selector)].at(-1) : document.body;
      return (el?.innerText ?? "").slice(0, MAX_TEXT);
    },
    readDom: () => {
      const clone = document.documentElement.cloneNode(true);
      clone.querySelectorAll("script,style,svg,noscript,template,iframe").forEach((n) => n.remove());
      clone.querySelectorAll("input[type=password]").forEach((n) => { n.removeAttribute("value"); });
      clone.querySelectorAll("*").forEach((n) => {
        for (const a of [...n.attributes]) if (a.name.startsWith("on") || a.name === "style") n.removeAttribute(a.name);
      });
      return clone.outerHTML.slice(0, MAX_DOM);
    },
    // Visible label of the control a click would hit, for the app's safety gate. Never the value of a password field.
    describe: ({ target }) => {
      const hit = typeof target === "string" ? find(target) : document.elementFromPoint(target.x, target.y);
      if (!hit) throw new Error("nothing at that point");
      const el = hit.closest("button,a,input,select,[role=button],[role=link],[role=menuitem],[onclick]") ?? hit;
      const parts = [el.innerText, el.getAttribute("aria-label"), el.getAttribute("title"), el.getAttribute("alt"),
        el instanceof HTMLInputElement && el.type !== "password" && ["submit", "button"].includes(el.type) ? el.value : "",
        el instanceof HTMLButtonElement || (el instanceof HTMLInputElement && el.type === "submit") ? el.form?.getAttribute("aria-label") : ""];
      return parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim().slice(0, 200);
    },
    click: ({ target }) => {
      const el = typeof target === "string" ? find(target) : document.elementFromPoint(target.x, target.y);
      if (!el) throw new Error("nothing at that point");
      el.scrollIntoView({ block: "center", inline: "center" });
      el.click();
    },
    type: ({ selector, text }) => {
      const el = find(selector);
      if (isPassword(el)) throw new Error("password fields are never filled by the agent");
      el.focus();
      if (el.isContentEditable) {
        document.execCommand("insertText", false, text);
      } else if ("value" in el) {
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value").set.call(el, text); // bypasses framework value trackers
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      } else throw new Error("element is not editable");
    },
    scroll: ({ direction, amount }) => {
      const dx = direction === "left" ? -amount : direction === "right" ? amount : 0;
      const dy = direction === "up" ? -amount : direction === "down" ? amount : 0;
      window.scrollBy({ left: dx, top: dy, behavior: "instant" });
    },
  };

  port.onMessage.addListener(({ id, cmd, args }) => {
    try {
      const run = commands[cmd];
      if (!run) throw new Error(`unknown command ${cmd}`);
      port.postMessage({ id, ok: true, value: run(args ?? {}) ?? null });
    } catch (e) {
      port.postMessage({ id, ok: false, error: String(e?.message ?? e) });
    }
  });
})();
