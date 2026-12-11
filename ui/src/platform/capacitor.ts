import { registerPlugin } from "@capacitor/core";
import type { ClickTarget, KeyStore, KVStore, PageSnapshot } from "@krish/core";
import type { BrowserHost, DeviceInfo, Platform, LocalDeviceInfo, LocalProgress } from "./types";

type Listener = { remove(): Promise<void> };
interface Gecko {
  open(a: { url: string }): Promise<PageSnapshot>;
  readDom(): Promise<{ value: string }>;
  getText(): Promise<{ value: string }>;
  describe(a: { target: ClickTarget }): Promise<{ value: string }>;
  click(a: { target: ClickTarget }): Promise<void>;
  type(a: { selector: string; text: string }): Promise<void>;
  scroll(a: { direction: string; amount: number }): Promise<void>;
  screenshot(): Promise<{ base64: string }>;
  page(): Promise<Partial<PageSnapshot>>;
  setBounds(a: { x: number; y: number; width: number; height: number; visible: boolean }): Promise<void>;
  close(): Promise<void>;
  addListener(event: "page", cb: (e: PageSnapshot & { loading: boolean }) => void): Promise<Listener>;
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
    browser: {
      supported: true,
      open: (url) => G.open({ url }),
      readDom: async () => (await G.readDom()).value,
      getText: async () => (await G.getText()).value,
      describe: async (target) => (await G.describe({ target })).value,
      click: (target) => G.click({ target }),
      type: (selector, text) => G.type({ selector, text }),
      scroll: (direction, amount) => G.scroll({ direction, amount }),
      screenshot: async () => (await G.screenshot()).base64,
      page: async () => { const p = await G.page(); return p.url ? { url: p.url, title: p.title ?? "" } : undefined; },
      setBounds: (r) => G.setBounds(r),
      close: () => G.close(),
      onPage: (cb) => { const h = G.addListener("page", cb); return () => void h.then((l) => l.remove()); },
    } satisfies BrowserHost,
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
