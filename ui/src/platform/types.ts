import type { BrowserDriver, FetchLike, KeyStore, KVStore, PageSnapshot, SelectedFile } from "@krish/core";

export interface DeviceInfo {
  lowRam: boolean;
  totalMemMb: number;
}

export type LocalDownloadStatus = "downloading" | "verifying" | "paused" | "cancelled" | "installed" | "error";
export interface LocalProgress {
  modelId: string;
  status: LocalDownloadStatus;
  bytes: number;
  total: number;
  error?: string;
}
export interface LocalDeviceInfo { totalRamMB: number; freeStorageMB: number; metered: boolean }
export interface LocalModelHost {
  supported: boolean;
  deviceInfo(): Promise<LocalDeviceInfo>;
  listInstalled(): Promise<{ installed: string[]; partial: { modelId: string; bytes: number }[]; active?: string }>;
  download(modelId: string): Promise<void>;
  pause(modelId: string): Promise<void>;
  resume(modelId: string): Promise<void>;
  cancel(modelId: string): Promise<void>;
  delete(modelId: string): Promise<void>;
  onProgress(cb: (event: LocalProgress) => void): () => void;
  loadModel(modelId: string): Promise<void>;
  complete(modelId: string, messages: string, schema: string): Promise<string>;
  stop(): Promise<void>;
  unload(): Promise<void>;
}

/** Web and desktop do not expose Android's private model storage. */
export function unsupportedLocalModel(): LocalModelHost {
  const unsupported = async (): Promise<never> => { throw new Error("On-device models are not supported on this platform"); };
  return { supported: false, deviceInfo: unsupported, listInstalled: unsupported, download: unsupported, pause: unsupported,
    resume: unsupported, cancel: unsupported, delete: unsupported, onProgress: () => () => {}, loadModel: unsupported, complete: unsupported, stop: unsupported, unload: unsupported };
}

/** The local GeckoView browser (Android only). Same shape as core's `BrowserDriver`, plus view control for the live chat card. */
export interface BrowserHost extends BrowserDriver {
  supported: boolean;
  /** Current page, or undefined when no session is open. */
  page(): Promise<PageSnapshot | undefined>;
  /** Places the native GeckoView over the given viewport rectangle (CSS px); `visible:false` hides it. */
  setBounds(r: { x: number; y: number; width: number; height: number; visible: boolean }): Promise<void>;
  close(): Promise<void>;
  onPage(cb: (p: PageSnapshot & { loading: boolean }) => void): () => void;
  /** The same browser API on another isolated profile (own cookies and logins), e.g. a personal-subscription sign-in. */
  forProfile(profile: string): BrowserHost;
}

export function unsupportedBrowser(): BrowserHost {
  const no = async (): Promise<never> => { throw new Error("The agent browser needs the Android app"); };
  return { supported: false, open: no, readDom: no, getText: no, describe: no, click: no, type: no, scroll: no, screenshot: no,
    page: async () => undefined, setBounds: async () => {}, close: async () => {}, onPage: () => () => {}, forProfile: unsupportedBrowser };
}

export interface Platform {
  kind: "android" | "desktop" | "web";
  /** Non-secret app data (redacted history, memory, settings). */
  kv: KVStore;
  /** API keys: Android Keystore / OS keychain. */
  keys: KeyStore;
  fetch: FetchLike;
  local: LocalModelHost;
  /** Absent on web and desktop. */
  browser?: BrowserHost;
  files: {
    pick(): Promise<SelectedFile | undefined>;
    read(token: string, maxBytes?: number): Promise<Uint8Array>;
    save(name: string, bytes: Uint8Array, mime?: string): Promise<boolean>;
  };
  system: {
    deviceInfo(): Promise<DeviceInfo>;
    requestNotifications(): Promise<boolean>;
    scheduleDue(id: string, at: number, title: string): Promise<void>;
    cancelDue(id: string): Promise<void>;
    /** While tasks run: keeps the app working with the screen off or another app in front (Android foreground service, desktop power-save blocker). */
    keepAlive?(on: boolean): Promise<void>;
    /** Opens an https page in the user's own browser. */
    openExternal(url: string): Promise<void>;
  };
}
