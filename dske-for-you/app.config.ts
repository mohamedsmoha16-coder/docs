import type { ExpoConfig } from "expo/config";

// Store identifiers: fixed forever (owner decision). The customer app keeps the template's original package id and
// deep-link scheme so every installed copy keeps updating in place; never change these two strings.
const bundleId = "space.manus.workspaceapp.t021972152125806";
const customerScheme = "manus021972152125806";

// One codebase, four apps (APP_VARIANT at build time). The customer app keeps the ORIGINAL identifiers forever;
// the staff apps add a suffix, their own deep-link scheme (so sign-in returns to the right app) and their own icons.
type Variant = "customer" | "desk" | "owner" | "dev";
const VARIANTS: Record<Variant, { name: string; idSuffix: string; scheme: string; icons: string; splashBg: string }> = {
  customer: { name: "Dske for you", idSuffix: "", scheme: customerScheme, icons: "./assets/images", splashBg: "#101820" },
  desk: { name: "Dske Desk", idSuffix: ".desk", scheme: "dskedesk", icons: "./assets/images/variants/desk", splashBg: "#B9794A" },
  owner: { name: "Dske Owner", idSuffix: ".owner", scheme: "dskeowner", icons: "./assets/images/variants/owner", splashBg: "#05080C" },
  // The owner's system console for the venue server: installed from an APK, never published to a store.
  dev: { name: "Dske Dev", idSuffix: ".dev", scheme: "dskedev", icons: "./assets/images/variants/dev", splashBg: "#103327" },
};
const variantName = (process.env.APP_VARIANT ?? "customer") as Variant;
if (!(variantName in VARIANTS)) throw new Error(`Unknown APP_VARIANT "${variantName}" (customer | desk | owner | dev)`);
const variant = VARIANTS[variantName];

// Permissions: each app asks only for what it uses (scripts/android/check-permissions.mjs fails the build otherwise).
// Libraries add these on their own, and nothing in the apps needs them: no recording, no file access, no biometrics,
// no drawing over other apps, no background media.
const NEVER_USED = ["RECORD_AUDIO", "SYSTEM_ALERT_WINDOW", "READ_EXTERNAL_STORAGE", "WRITE_EXTERNAL_STORAGE", "USE_BIOMETRIC", "USE_FINGERPRINT", "FOREGROUND_SERVICE_MEDIA_PLAYBACK"];
// Desk and Owner only: the desk's QR camera and the background order alerts (modules/desk-alerts).
const STAFF_ONLY = ["CAMERA", "POST_NOTIFICATIONS", "FOREGROUND_SERVICE", "FOREGROUND_SERVICE_SPECIAL_USE", "WAKE_LOCK"];
// Only these apps may use the camera, so only they carry Google's barcode-scanning library (ML Kit, about 5 MB).
const hasScanner = variantName === "desk" || variantName === "owner";
const blockedPermissions = [...NEVER_USED, ...(variantName === "customer" || variantName === "dev" ? STAFF_ONLY : [])].map((p) => `android.permission.${p}`);

const env = {
  appName: variant.name,
  appSlug: "dske-for-you",
  scheme: variant.scheme,
  iosBundleId: bundleId + variant.idSuffix,
  androidPackage: bundleId + variant.idSuffix,
};

// Expo serializes this object into the app bundles: public values only, never a secret.
const publicRuntime = {
  apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? "",
  variant: variantName,
};

const config: ExpoConfig = {
  name: env.appName,
  slug: env.appSlug,
  version: "1.0.0",
  extra: publicRuntime,
  orientation: "portrait",
  icon: `${variant.icons}/icon.png`,
  scheme: env.scheme,
  userInterfaceStyle: "automatic",
  ios: {
    supportsTablet: true,
    bundleIdentifier: env.iosBundleId,
    "infoPlist": {
        "ITSAppUsesNonExemptEncryption": false
      }
  },
  android: {
    adaptiveIcon: {
      backgroundColor: variant.splashBg,
      foregroundImage: `${variant.icons}/android-icon-foreground.png`,
      backgroundImage: `${variant.icons}/android-icon-background.png`,
      monochromeImage: "./assets/images/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
    package: env.androidPackage,
    // Each free test build gets a higher number (scripts/android/build-apk.sh), so it installs over the previous one
    // and the Account screen shows which build is on the phone. 1 outside those builds.
    versionCode: Number(process.env.APP_BUILD_NUMBER) || 1,
    permissions: [],
    blockedPermissions,
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: [
          {
            scheme: env.scheme,
            host: "*",
          },
        ],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
  },
  web: {
    bundler: "metro",
    // Venue server (`pnpm venue:build`): one page, rendered in the browser, so text that depends on the time of day
    // never mismatches a copy pre-rendered at build time. Hosted web builds keep pre-rendered pages.
    output: process.env.EXPO_WEB_OUTPUT === "single" ? "single" : "static",
    favicon: "./assets/images/favicon.png",
  },
  plugins: [
    "expo-asset",
    // The desk scans payment QR codes; it never records video or sound. CAMERA is blocked outside Desk and Owner.
    ["expo-camera", { cameraPermission: "السماح لتطبيق Dske for you باستخدام كاميرا الاستقبال لمسح باركود الدفع.", microphonePermission: false, recordAudioAndroid: false, barcodeScannerEnabled: hasScanner }],
    "expo-router",
    // Only the alert chime plays, in the foreground: no microphone, no background playback.
    ["expo-audio", { microphonePermission: false, recordAudioAndroid: false, enableBackgroundPlayback: false }],
    [
      "expo-splash-screen",
      {
        image: `${variant.icons}/splash-icon.png`,
        imageWidth: 200,
        resizeMode: "contain",
        backgroundColor: variant.splashBg,
        dark: {
          backgroundColor: "#060C12",
        },
      },
    ],
    [
      "expo-build-properties",
      {
        android: {
          buildArchs: ["armeabi-v7a", "arm64-v8a"],
          // Test builds may talk to a PC on the venue Wi-Fi over plain http; https builds stay strict.
          // Test builds without a fixed address may be pointed at such a PC on first launch.
          usesCleartextTraffic: !(process.env.EXPO_PUBLIC_API_BASE_URL ?? "").startsWith("https://"),
          minSdkVersion: 24,
          // Release builds drop unused code and resources (R8). Each build keeps its mapping file next to the APK, so a
          // crash report from a phone can still be read (scripts/android/build-apk.sh).
          enableMinifyInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
          // Without the scanner, the camera module still names ML Kit classes it never runs (the camera cannot open
          // there): tell R8 they are absent on purpose. The build guard checks each app has the scanner only if it should.
          ...(hasScanner ? {} : { extraProguardRules: "-dontwarn com.google.mlkit.**\n-dontwarn com.google.android.gms.tasks.**" }),
        },
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
};

export default config;
