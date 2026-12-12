# Prompt for the next AI: finish KRISH (read this whole file first)

You continue work on `DeepuExplainsAi/KRISH`, branch `geckoview-phase1` (NOT merged to main). Read `HANDOFF.md` (top section "GECKOVIEW + COMPOSIO + SUBSCRIPTIONS PIVOT"), `README.md`, `CHECKLIST.md` first.

## Where it stands
Goal: a 100% on-device, zero-server, Hark-style (hark.com) AI browser + tool agent APK.
Phases 1-4 are DONE IN CODE and CI-green (`check` and `build-apk`), but NOTHING has been run on a real phone:
1. Accessibility / phone control removed.
2. GeckoView 149 + WebExtension bridge (7 `browser_*` tools) + live browser card in chat.
3. Composio MCP client + Integrations screen (tools default OFF, send/pay/delete ask first).
4. Personal Subscriptions (ChatGPT/Claude/Gemini via per-profile GeckoView sessions) + "Providers & Subscriptions" screen.

Rules: keep `npm run typecheck && npm run lint && npm test` green. Kotlin/APK can only be compiled by CI: `git push`, then `gh workflow run build-apk.yml --ref geckoview-phase1`; watch with `gh run list/view`. Maven Central 429 failures are transient: rerun. Sandbox RAM is low: run vitest per workspace with `timeout`. Run `gh auth setup-git` before pushing. Update HANDOFF/README/CHECKLIST with every change and mark anything not tested on a device as UNVERIFIED.

## TODO, in this order

### 1. "Take over" option (user asked for it, not built yet)
While the agent works in the live browser card, the user must be able to take control (CAPTCHA, login, 2FA, anything the agent cannot do) and then hand back.
- Add a **Take over** button in the pill under the card (`ui/src/components/BrowserCard.tsx`). Note: HTML cannot draw over the native GeckoView, so the button stays in the strip below it, like the expand button.
- Take over = pause the agent loop at the next step boundary (`runBrowserAgent` in `core/src/browser/agent.ts`: add a `pause` hook / awaitable the loop checks before each step; reuse the abort/confirm pattern), go fullscreen, show "You are in control" + a **Hand back** button.
- On Hand back: re-read the page (`browser_get_text`), tell the model "the user did X on the page; current page is ..." as UNTRUSTED fenced `<page_data>`, then continue. Optional text box "what did you do?".
- While the user drives, the agent sends NO commands. Never log or read what the user types (passwords). Screenshots/DOM of password fields stay excluded.
- Make the native view reliably touchable and keyboard-aware in fullscreen (test IME resizing; GeckoView `setBounds` on keyboard open).
- Tests: store test with fake browser (take over pauses, no tool calls while paused, hand back resumes with a page note); agent test for the pause hook. Update i18n (en + hi at least; check fr/de/pt/es/bn fall back cleanly, `ui/test/i18n.test.ts`).

### 2. End-to-end test on a real device (nobody has done this)
GeckoView is arm64 only, so the x86_64 GitHub emulator will NOT work. Use a physical arm64 phone, or Firebase Test Lab / an arm64 device cloud, or write the test so it runs there. Install `krish-debug-apks` (lite + full) from the last `build-apk` run.
Write an E2E script/checklist (and automate with Maestro or Appium if feasible; put it in `e2e/` and in CHECKLIST.md) covering:
- App starts, GeckoView runtime + extension load (no crash, APK size ~+90 MB is known).
- Ask "open example.com and tell me the heading": status line, live card appears, native view sits exactly over the card, scrolling the chat keeps it glued, pill + expand work, reply appears below.
- Click gating: a "Pay now"/"Send" button triggers the confirm dialog; 60 s no-answer = No; card hides during the dialog.
- `browser_type` never fills password fields; `hostBlocked` URLs refused; non-https refused.
- Screenshot tool works and is size-capped.
- Composio: connect with a REAL key; confirm the auth header (`x-api-key`?) and endpoint format actually work; if not, fix `core/src/mcp/client.ts` (key may need to be in the URL). Tools start OFF; enable one; agent uses it; destructive tool asks first.
- Subscriptions: sign in to each of ChatGPT/Claude/Gemini via the sign-in view (Google may refuse an embedded browser: record what happens), send a chat, check reply detection, signed-out case ("sign in again" then fallback to API key/free provider), logins survive app restart, profiles do not share cookies.
- Process death / rotate / background: native view does not leak or stay over other screens.
Fix every bug found; record results (PASS/FAIL per item) in HANDOFF.md.

### 3. Hark parity check (is it really working like hark.com?)
Open https://hark.com (and its docs/demo) and compare behavior item by item against KRISH: the live browser card in the thread, the status message, the pill, expand/fullscreen, take over, multi-step autonomy, tool integrations, speed, reliability. Write a short table in HANDOFF.md: feature | Hark | KRISH | gap. Implement the cheap gaps; list the big ones. Be honest: do not claim parity that was not observed.

### 4. Subscription selectors and reply detection
`core/src/providers/subscription.ts` `SUBSCRIPTION_SERVICES` selectors are guesses from memory. Verify on-device against the real sites (use `browser_read_dom` output), fix them. Improve "reply done" (currently text unchanged for 4 polls): prefer a site signal (stop button gone / send button back). Consider a "stay on one conversation" option. Keep the warning in the UI: automating consumer chat UIs may breach the services' terms.

### 5. Cleanup and docs
- `SECURITY.md` still describes the old phone-control design: rewrite for GeckoView, extension bridge, untrusted-data fencing, redaction, click gating, MCP key storage, subscription profiles.
- Leftover phone-era code in `core/src/security/` (`screen.ts` parts, `packages.ts`, `PhoneAction` schema) is kept only because the local-model grammar and tests use them. Remove what is unused and fix the tests.
- `accounts.google.com` is on the agent blocklist (`blocklist.json`) so the agent cannot open Google sign-in; subscription sign-in avoids this because the user drives it. Decide whether to keep.
- Hidden GeckoViews are `INVISIBLE`, not paused: consider pausing/closing idle sessions to save RAM/battery.
- Check release signing and APK size (arm64-only already).

### 6. Ship
Open a PR `geckoview-phase1` -> `main` (or merge if the owner agrees) once the E2E checklist passes. Build a final APK via the `build-apk` workflow and give the owner the run link.

## ADDENDUM (2026-12-11): research on hark.com and nightly-labs/openbot

Sources read: hark.com, hark.com/articles/introducing-hark-handoff, TechCrunch 2026-08-05, and a clone of https://github.com/nightly-labs/openbot (desktop Electron app; its mobile app is only a REMOTE client of the desktop host, so no on-device code can be copied. Only the designs below transfer).

### A. Hark features to add (what Hark publicly lists; KRISH status in brackets)
- Single-thread chat for everyday tasks (book table, expenses from email receipts, research) [have]
- Persistent memory [have: `Memory`]
- Projects for big undertakings [have: `Projects`]
- Handoff = browser agent with a live view of its own browser, navigates sites with no API (Target, Walmart, OpenTable, LinkedIn, DoorDash, Uber Eats), reads DOM + visuals to click/type, builds websites, makes slides, places orders [browser agent has: Phase 2; MISSING: slides/website/file output (add a "make a file" tool that saves via `platform.files.save`), vision step with screenshot to a vision-capable provider]
- Saved logins / connected accounts: the agent logs in on the user's behalf. KRISH design: the agent browser profile `krish-browser` is persistent; let the user sign in once via a fullscreen sign-in view (reuse `SignInView`, generalise it to any site, add a URL bar), never let the model see passwords. [PARTLY: sign-in view exists only for the 3 subscriptions]
- "Secured by hark": E2E encryption of data, logins, payments [on-device only; document it; encrypt kv with a Keystore key]
- Approval checkpoints before sensitive actions [have: `consentKindOf` + confirm dialog]
- Action Buttons: suggested, prioritised to-dos run start to finish on tap [MISSING: after each reply and on the Home screen, show 2-3 one-tap suggested actions generated from memory, tasks and connected apps]
- Panels: user describes a mini-app, Hark builds it, user queries it [have: `Panels` (check what it renders); extend to feed from Composio tools, e.g. Strava, Spotify, Venmo, Gmail]
- Integrations Strava, Spotify, Venmo via Panels [get these through Composio]
- Apps for web, iOS, Android [Android only; fine]
- Take over: Hark's pages do NOT mention it, but the owner wants it: see TODO 1.
Do a REAL comparison before claiming parity (TODO 3). Everything above comes from marketing pages, not from using the product.

### B. Composio: make it work out of the box ("hamesha download ho jaaye")
Owner wants Composio built in, no hunting for URLs. From the openbot catalog (`resources/plugin-catalog/composio/1.2.1.json`):
- Server is ONE fixed URL: `https://connect.composio.dev/mcp` (transport http). Gmail, Slack, GitHub, 1000+ apps behind it. The agent is asked to connect an app when it needs one.
- Two auth ways: (1) OAuth "Sign in" link; (2) API key sent in header **`x-consumer-api-key`**, key starts with **`ck_`** (Composio Settings > Sessions & API Key). A project key `ak_` does NOT work on this URL.
- DONE in this repo already (commit after this note): `COMPOSIO_CONNECT_URL` in `core/src/mcp/integration.ts`; `McpClient` sends `ck_` keys as `x-consumer-api-key` (others as `x-api-key`); Integrations screen: URL is optional (empty = Composio Connect), the user pastes only the ck_ key. My earlier `x-api-key` guess was wrong.
- TODO: (a) OAuth sign-in with no key: MCP OAuth 2.1 with PKCE + dynamic client registration or a client-metadata URL (see openbot `src/backend/mcp-oauth-provider.ts`, `docs/architecture/integrations.md`: `refreshAuthorization` to renew without a browser; on invalid_grant drop tokens and show "Sign in needed"; revoke tokens on sign-out per RFC 7009; limit OAuth body to 1 MiB and 20 s; refuse private-address OAuth endpoints). On Android: open the authorize URL in a Custom Tab (`platform.system.openExternal`) and catch the redirect through an Android App Link or custom scheme `krish://mcp-auth` (add an intent-filter in `AndroidManifest.xml` and a Capacitor `appUrlOpen` listener). Store tokens in the Keystore `KeyStore`, never kv. (b) First-run card on Home "Connect your apps (Composio)" so it is one tap. (c) When a tool says an app is not connected, show Composio's connect link as a button. (d) Test with a REAL account: verify the key header and tool list. (e) Keep every tool OFF by default and ask before send/post/pay/delete.

### C. Personal subscriptions: what openbot actually does, and a conflict you must resolve
openbot does NOT automate chat websites. For "my own paid plan" it runs the provider's OFFICIAL CLI, and the user signs in through the provider's own flow; openbot never reads or stores those credentials (`docs/provider-terms.md`, `docs/architecture/integrations.md`). Sign-in kinds it uses: CLI-owned browser login (Claude `claude auth login --claudeai`, Codex, Gemini), device code (Codex `codex-device`, Grok, Cline, Kimi: user types a short code on the provider page), pasted code (Claude on Linux), API key. Its terms page quotes Anthropic: OAuth is for ordinary use of Claude Code and native apps; third-party products must not offer Claude.ai login or route requests through Free/Pro/Max credentials, and may not "collect, store, or intermediate Claude.ai credentials or session tokens". Anthropic reserves the right to enforce without notice. openbot says it is "not clear" whether its own use is allowed.
KRISH's Phase 4 types into the claude.ai / chatgpt.com / gemini.google.com WEB pages inside GeckoView. That is the riskiest variant for Claude and ChatGPT (automation of consumer UIs, may break and may get the account limited). Android cannot run the CLIs. Decide, in this order of preference, and tell the owner which you chose and why:
1. Gemini: Google AI Studio API key (free tier, own Google account) = official and free. Add it as a first-class "Sign in with Google / get free Gemini key" flow. Also check Google OAuth for personal accounts.
2. ChatGPT: check if OpenAI's Codex device-code OAuth (what openbot's `codex-device` uses) can be done on-device over HTTPS with the user's own ChatGPT plan, and if its terms allow third-party apps. If yes, implement it as a `subscription` adapter variant (device code shown in the sign-in view). If not allowed, keep the web-page route behind an explicit warning.
3. Claude: official route is an API key. Keep the web route OFF by default with a clear warning (Anthropic's rule above), or remove it.
Keep the "personal account only, on this phone" behavior: logins stay in per-service GeckoView profiles, never leave the device, never synced. Mirror openbot's wording in the UI: Krish does not sell or pay for model usage; the provider's terms apply to your use.

### C2. FINAL ANSWER on "subscription directly, no CLI, no web-page automation" (researched 2026-12-11; supersedes the order in C)
The CLIs only wrap an official OAuth flow, so a phone app can do the same flow itself over HTTPS. Status per provider:
1. **ChatGPT: officially possible NOW, no CLI, no scraping.** OpenAI "Sign in with ChatGPT" has an open-source "plan usage" path: user signs in at `https://auth.openai.com` in a Custom Tab, consents to use their ChatGPT plan, and the app calls the Responses API with the returned tokens (draws on the user's Codex/ChatGPT allowance; user can cap it per app in ChatGPT Settings > Usage). KRISH is open source, so it qualifies for the OSS flow (NOT the commercial waitlist). Known facts: the OSS client registers itself during sign-in; every install needs a persisted opaque `ext_agent_host_id` (`urn:uuid:<v4>` generated once, or `urn:ietf:params:oauth:jwk-thumbprint:...`, or `did:key:`), not an email or user id; the `client_id` is reused for later sign-ins; validate the ID token and granted scopes; store tokens in the Keystore `KeyStore`. NOT yet read (the doc pages 404ed or were JS-only, open them in a real browser/`agent-browser`): https://developers.openai.com/siwc/token-sharing-open-source and its "Sign in", "Accounts and sessions", "Models and inference", "Token reference" pages: exact authorization/token/registration/revocation endpoints, scopes, PKCE, redirect rules for a native Android app (HTTPS App Link or custom scheme?), Responses API base URL and headers, refresh. Read them FIRST, then implement `core/src/providers/chatgpt-plan.ts` (adapter kind `chatgpt-plan`, Responses API streaming, token refresh, revoke on sign-out) + an Android redirect (App Link or `krish://` scheme + Capacitor `appUrlOpen`). Replace the chatgpt.com web-page route with this. Tell the owner the plan limit applies and credits are off unless they opt in.
2. **Gemini:** Google's "use your plan in other apps" (Google AI Ultra, Gemini 4 models, inference-only scope, system-browser OAuth) is a PILOT limited to named apps (Amp, Vercel fx, Hermes Agent, omp, OpenClaw, OpenCode, Pi) until 2027-01-09: KRISH is not eligible; do NOT copy another app's OAuth client id. Official path for KRISH: Google AI Studio API key from the user's own account (free tier) = "Get free key" button + paste. Check back later whether Google lets new apps join.
3. **Claude:** no official third-party subscription route (Anthropic terms, see C). Use an Anthropic API key. Keep the claude.ai web-page route OFF by default behind a warning, or delete it.
4. The GeckoView web-page route stays only as an opt-in fallback for services with no official route. Make the UI say which services use the official sign-in and which use the risky web-page method.
Also from openbot: do not log, copy or read provider tokens beyond the Keystore; show "needs sign-in" when a refresh fails (invalid_grant) and keep tokens on network errors; per-app usage cap shown to the user.

### D. Always ready after install
Everything must work right after install with no side loading: GeckoView and the extension are bundled in the APK (done), Composio URL is preset (done), free fallback AIs are built in (done). First-run: one screen offering "Connect Composio", "Sign in to my AI plan", "Add API key", all skippable. Ship via `build-apk` (artifact `krish-debug-apks`); add a release workflow that attaches the signed APK to a GitHub Release so the owner has one stable download link (use repo secrets for the keystore; never commit it).

## Do not
- Claim anything works on a device unless you ran it on a device.
- Send page content, keys, or the MCP URL anywhere but the user's chosen provider (URL/keys never in errors or logs).
- Let the agent type into password fields or click send/pay/delete without the confirm.
