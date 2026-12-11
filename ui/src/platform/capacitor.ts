import { registerPlugin } from "@capacitor/core";
import type { ClickTarget, KeyStore, KVStore, PageSnapshot } from "@krish/core";
import type { BrowserHost, DeviceInfo, Platform, LocalDeviceInfo, LocalProgress } from "./types";

type Listener = { remove(): Promise<void> };
/** Every call may carry `profile`; without it the agent's own browser answers. */
type P = { profile?: string };
interface Gecko {
  open(a: { url: string; profile?: string }): Promise<PageSnapshot>;
  readDom(a: P): Promise<{ value: string }>;
  getText(a: P & { selector?: string }): Promise<{ value: string }>;
  describe(a: P & { target: ClickTarget }): Promise<{ value: string }>;
  click(a: P & { target: ClickTarget }): Promise<void>;
  type(a: P & { selector: string; text: string }): Promise<void>;
  scroll(a: P & { direction: string; amount: number }): Promise<void>;
  screenshot(a: P): Promise<{ base64: string }>;
  page(a: P): Promise<Partial<PageSnapshot>>;
  setBounds(a: P & { x: number; y: number; width: number; height: number; visible: boolean }): Promise<void>;
  close(a: P): Promise<void>;
  addListener(event: "page", cb: (e: PageSnapshot & { loading: boolean; profile: string }) => void): Promise<Listener>;
}
interface Local {
  deviceInfo(): Promise<LocalDeviceInfo>;
  listInstalled(): Promise<{ installed: string[]; partial: { modelId: string; bytes: number }[]; active?: string }>;
  download(a: { modelId: string }): Promise<void>;
  resume(a: { modelId: string }): Promise<void>;
  pause(a: { modelId: string }): Promise<void>;
  cancel(a: { modelId: string }): Promise<void>;
  delete(a: { modelId: string }): Promise<void>;
  addListener(event: "progress", cb: (event: LocalProgress) => void): Promise<Listener>;
}
interface Inference {
  loadModel(a: { modelId: string }): Promise<void>;
  complete(a: { modelId: string; messages: string; schema: string }): Promise<{ text: string }>;
  stop(): Promise<void>;
  unload(): Promise<void>;
}
interface Files {
  pickFile(): Promise<{ name?: string; size?: number; token?: string }>;
  readFile(a: { token: string; maxBytes?: number }): Promise<{ base64: string }>;
  saveFile(a: { name: string; base64: string; mime?: string }): Promise<{ saved: boolean }>;
}
interface Secure {
  get(a: { key: string }): Promise<{ value?: string }>;
  set(a: { key: string; value: string }): Promise<void>;
  delete(a: { key: string }): Promise<void>;
}
interface System {
  openExternal(o: { url: string }): Promise<void>;
  deviceInfo(): Promise<DeviceInfo>;
  requestNotifications(): Promise<{ granted: boolean }>;
  scheduleDue(a: { id: string; at: number; title: string }): Promise<void>;
  cancelDue(a: { id: string }): Promise<void>;
  keepAlive(a: { on: boolean }): Promise<void>;
}

export const toBase64 = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
export const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function createCapacitorPlatform(): Platform {
  const F = registerPlugin<Files>("KrishFiles");
  const S = registerPlugin<Secure>("KrishSecure");
  const Sys = registerPlugin<System>("KrishSystem");
  const Local = registerPlugin<Local>("KrishLocal");
  const Inference = registerPlugin<Inference>("KrishInference");
  const G = registerPlugin<Gecko>("GeckoAgent");

  const kv: KVStore = {
    get: async (k) => localStorage.getItem(`krish:${k}`) ?? undefined,
    set: async (k, v) => localStorage.setItem(`krish:${k}`, v),
    delete: async (k) => localStorage.removeItem(`krish:${k}`),
  };
  const keys: KeyStore = {
    get: async (id) => (await S.get({ key: id })).value,
    set: async (id, key) => S.set({ key: id, value: key }),
    delete: async (id) => S.delete({ key: id }),
  };
  return {
    kind: "android",
    kv,
    keys,
    fetch: (input, init) => fetch(input, init), // CapacitorHttp patches fetch -> native HTTP (no CORS limits)
    local: {
      supported: true,
      deviceInfo: () => Local.deviceInfo(),
      listInstalled: () => Local.listInstalled(),
      download: (modelId) => Local.download({ modelId }), resume: (modelId) => Local.resume({ modelId }),
      pause: (modelId) => Local.pause({ modelId }), cancel: (modelId) => Local.cancel({ modelId }),
      delete: (modelId) => Local.delete({ modelId }),
      loadModel: (modelId) => Inference.loadModel({ modelId }),
      complete: async (modelId, messages, schema) => (await Inference.complete({ modelId, messages, schema })).text,
      stop: () => Inference.stop(), unload: () => Inference.unload(),
      onProgress: (cb) => { const h = Local.addListener("progress", cb); return () => void h.then((listener) => listener.remove()); },
    },
    browser: browserHost(G),
    files: {
      pick: async () => {
        const r = await F.pickFile();
        return r?.token ? { name: r.name ?? "file", size: r.size ?? 0, token: r.token } : undefined; // cancelled picker resolves with no data
      },
      read: async (token, maxBytes) => fromBase64((await F.readFile({ token, maxBytes })).base64),
      save: async (name, bytes, mime) => (await F.saveFile({ name, mime, base64: toBase64(bytes) })).saved,
    },
    system: {
      deviceInfo: () => Sys.deviceInfo(),
      requestNotifications: async () => (await Sys.requestNotifications()).granted,
      scheduleDue: (id, at, title) => Sys.scheduleDue({ id, at, title }),
      openExternal: (url) => Sys.openExternal({ url }),
      cancelDue: (id) => Sys.cancelDue({ id }),
      keepAlive: (on) => Sys.keepAlive({ on }),
    },
  };
}

/** `profile` undefined = the agent's browser. Page events are only forwarded for that profile. */
function browserHost(G: Gecko, profile?: string): BrowserHost {
  const p = { profile };
  return {
    supported: true,
    open: (url) => G.open({ url, ...p }),
    readDom: async () => (await G.readDom(p)).value,
    getText: async (selector) => (await G.getText({ ...p, selector })).value,
    describe: async (target) => (await G.describe({ target, ...p })).value,
    click: (target) => G.click({ target, ...p }),
    type: (selector, text) => G.type({ selector, text, ...p }),
    scroll: (direction, amount) => G.scroll({ direction, amount, ...p }),
    screenshot: async () => (await G.screenshot(p)).base64,
    page: async () => { const r = await G.page(p); return r.url ? { url: r.url, title: r.title ?? "" } : undefined; },
    setBounds: (r) => G.setBounds({ ...r, ...p }),
    close: () => G.close(p),
    onPage: (cb) => { const h = G.addListener("page", (e) => { if (e.profile === (profile ?? "krish-browser")) cb(e); }); return () => void h.then((l) => l.remove()); },
    forProfile: (name) => browserHost(G, name),
  };
}
