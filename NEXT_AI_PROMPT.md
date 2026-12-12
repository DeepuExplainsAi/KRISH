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

## Do not
- Claim anything works on a device unless you ran it on a device.
- Send page content, keys, or the MCP URL anywhere but the user's chosen provider (URL/keys never in errors or logs).
- Let the agent type into password fields or click send/pay/delete without the confirm.
