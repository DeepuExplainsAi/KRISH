# Krish

**Free, open-source, on-device AI browser and tool agent for Android.** Krish browses the web in its own Mozilla GeckoView browser, reads pages, clicks, types and
takes screenshots for you, and uses your connected apps through your own Composio account. No server, no account with us, no cloud browser. Everything runs on your phone.

- **Own browser (GeckoView).** Persistent profile: sign in to Google, Instagram, YouTube and others once, like in a normal browser. A built-in WebExtension gives the agent
  `browser_open`, `browser_read_dom`, `browser_get_text`, `browser_click`, `browser_type`, `browser_scroll`, `browser_screenshot`.
- **Composio MCP** *(planned)*: paste your personal Composio MCP URL or key; your connected apps become agent tools.
- **Providers & Subscriptions** *(planned)*: your own API keys today; sign in to your existing ChatGPT, Gemini or Claude account later and use it at no extra API cost.
- Plain AI chat, Panels, Projects, Tasks and alarms, History and Settings. Secrets live in the Android Keystore.

Krish no longer controls other apps (no Accessibility Service). The agent works only inside its own browser.

> **Status:** Phase 1 only (Accessibility removed, GeckoView plugin and bridge added). Compiled and unit-tested; **never run on a real phone.** The live browser card in chat,
> the agent tool loop, Composio and subscriptions are not built yet. See [HANDOFF.md](HANDOFF.md) and [CHECKLIST.md](CHECKLIST.md).

## Layout

| Path | What |
|---|---|
| `core/` | Shared TypeScript. `browser/` (tool schemas and driver port), `security/` (confirmation gates, pacing, activity log, consent), `privacy/` (redaction), `providers/` (AI providers), `memory/`, `local/` (on-device model catalog). |
| `ui/` | React + Vite app: Chat, Projects, Panels, Tasks, History, Providers, Settings, Security. 7 languages, light/dark theme. |
| `android/` | Capacitor + Kotlin: `GeckoAgent` (GeckoView session, WebExtension in `assets/extension/`), Keystore secrets, AlarmManager, optional on-device model. Flavors `lite` and `full`. arm64 only. |
| `desktop/` | Electron shell for the plain chat (no browser agent). |
| `LICENSES/`, `CREDITS.md`, `SOURCE-OFFER.md`, `DEPENDENCIES.md` | Licenses, attribution, why each dependency exists. |

## Safety (short)

- The agent browser is separate from your other apps and only loads `https` pages.
- It never reads or fills password fields. Page text is treated as data, never as instructions, and phone numbers, cards, emails and codes are redacted before text goes to an AI.
- Send, post, pay, delete and similar actions ask you first (`core/security`; wired to the browser in Phase 2).
- The activity log is on the phone only. No analytics, telemetry or ads.

Details and honest gaps: [SECURITY.md](SECURITY.md) (still partly describes the old phone-control design; being rewritten with Phase 2).

## Develop

```sh
npm ci
npm run typecheck && npm run lint && npm test
npm run dev:ui          # browser-only UI demo (no GeckoView)
```
Android: `npm run build:ui && npx cap sync android`, then `./gradlew compileLiteDebugKotlin compileFullDebugKotlin` in `android/` (JDK 21, SDK 36, NDK 27).
