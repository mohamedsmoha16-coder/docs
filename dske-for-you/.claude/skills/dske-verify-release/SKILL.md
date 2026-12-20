---
name: dske-verify-release
description: >-
  How to prove a Dske for you slice works and how to ship it honestly — checks to run, running the API (3000) and
  Metro (8081), phone preview, icons and app config, EAS builds, and the release report. Use it at the end of every
  slice, before saying anything is "done", "working", "ready", or "deployed", and for any build, APK, iOS, TestFlight,
  store, icon, splash, or app.config request.
---

# Verify and release

"It compiles" is not "it works", and "the build started" is not "the app is ready". The owner makes business
decisions from what you report, so every claim must point at something that ran.

## After every slice
1. `pnpm gate` — one command for `pnpm check`, `pnpm lint`, `pnpm test`, the MCP self-test and `dske_audit` (exit 1 on any
   failure or P0). With `TEST_DATABASE_URL=mysql://…/xxx_test` it also runs the integration suites.
2. `dske_audit` — compare with the previous run; a new P0 blocks the slice, a new P1 needs a TODO line.
3. Run the flow you changed:
   - API: `PORT=3000 NODE_ENV=development tsx watch server/_core/index.ts` as its own managed process.
   - Metro: `EXPO_PORT=8081 npx expo start --web --port 8081` as its own managed process.
   - Do not leave `pnpm dev` (both at once via concurrently) running as a resident process.
   - Exercise the screen in a phone-sized viewport in both Arabic and English; for camera/QR, say that a real device
     permission prompt was not tested unless it was.
4. Update the slice's line in `TODO.md`: done / partially done (what is left and why) / blocked (by what input).

## Report format (use it verbatim)
```
Slice: S<n> — <name>
Changed: <files>
Ran: pnpm check ✅ | pnpm test ✅ (N passed) | pnpm lint ✅ | dske_audit P0=0 P1=n P2=n
Tried in app: <flow, language(s), viewport> — or "not run: <reason>"
Not done / blocked: <items with the missing input>
```

## App identity and assets
- Never change the Expo slug, scheme, iOS `bundleIdentifier`, or Android `package` from `app.config.ts`.
- Six icons in `assets/images/`: `icon.png`, `splash-icon.png`, `favicon.png`, `android-icon-foreground.png`,
  `android-icon-background.png`, `android-icon-monochrome.png`. No rounded corners baked into the image (the OS masks
  them). The React template logos (`react-logo*.png`, `partial-react-logo.png`) can go once a grep shows no use.
- `logoUrl` must be a valid HTTPS URL or absent.

## Builds and stores
- APK/AAB/iOS readiness is claimed only after a build finishes successfully in the EAS/Expo dashboard; quote the
  build id and the artifact link the user can open.
- Builds need `EXPO_TOKEN` and the project's EAS id from the user; ask for them through the environment, never in
  chat. `eas build` asks for permission; `eas submit` and auto-submit are blocked — publishing is the owner's action.
- Before the first production build: `pnpm db:migrate` applied and reported, venue sign-in tried end to end on the Android lab, payment
  slices S1 finished with 0 P0 in `dske_audit`.

## Web routes
If indexable/previewable web routes are added, list them in `manus-routes.json`. Native Expo routes are not turned
into a fake SPA.

## Free local Android builds (owner decision: test for free before any store account)
- `pnpm android:apk <customer|desk|owner> [api-url]` builds a signed, installable APK in the sandbox — no Expo,
  Google or Apple account. Output: `dist/android/dske-<variant>-<date>.apk` (debug-key signed: testing only).
- Needs Android SDK 36, build-tools 36.0.0, NDK 27.1.12297006 under `$ANDROID_HOME` (sdkmanager). Maven Central
  throttles the sandbox (HTTP 429): the script passes `scripts/android/maven-central-mirror.gradle` (Google's mirror).
- `expo prebuild` rewrites the `android`/`ios` npm scripts; the script restores package.json. `android/` is generated
  and git-ignored — never edit it by hand; change app.config.ts instead.
- Without an api-url the app asks for the server address on first launch (`components/server-setup.tsx`), tests
  `/api/health`, saves it on the phone, and Account > "Change server" resets it. Builds with an https address skip
  this and stay strict about cleartext; builds without one (or with http://) allow a PC on the venue Wi-Fi.
- Every build gets versionCode = minutes since 2026-01-01 (`APP_BUILD_NUMBER`), shown under Account. All builds are
  signed with Expo's fixed debug key, so a new APK installs over the old one and keeps the phone's sign-in and server
  address (the Android lab checks this). That key is public: anyone can sign an app that installs over ours. Before
  APKs go to customers, sign with a private release key the owner keeps (never generated or stored by Claude).
- Verify every APK: `aapt2 dump badging` (package id per variant, label, targetSdk 36) and report size + server address.
  Say "debug-signed test APK", never "release ready". iPhone: no free install path; use the web app (Add to Home Screen).

## Android lab: run the real APK before sending it (S19)
- `pnpm android:emulator` boots Android 10 (x86_64, 720x1280) without KVM; `ABIS=x86_64 pnpm android:apk customer`
  builds the emulator copy; `pnpm android:lab` installs it and drives first launch like a customer (server address →
  keyboard → connect → home) by reading the screen with uiautomator. It fails on an `[api] … failed` log line, an error
  card, Arabic text that does not start on the right (measured in screenshot pixels), or a keyboard over the field.
  It then signs up a new venue account (mobile + password) and checks the signed-in home.
  Screenshots land in `dist/android/lab/`. Phone APKs (arm64) are built and sent only after the lab passes.
- Failed calls on a phone: `adb logcat -s ReactNativeJS:W | grep "\[api\]"` (procedure + message, never data).
- What the lab found that web tests could not: (1) RN on Android/iOS flips textAlign left/right inside RTL, so the
  line start is "left" there (`useT().align`); (2) edge-to-edge means Android no longer resizes for the keyboard —
  `Screen` wraps content in a KeyboardAvoidingView; (3) the React Compiler memoizes by what a callback reads, not
  by the deps list — never suppress `exhaustive-deps` on useMemo/useCallback (`dske_audit` rule UI-COMPILER-MEMO-DEPS).
