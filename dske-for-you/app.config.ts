// Load environment variables with proper priority (system > .env)
import "./scripts/load-env.js";
import type { ExpoConfig } from "expo/config";

// Bundle ID format: space.manus.<project_name_dots>.<timestamp>
// e.g., "my-app" created at 2024-01-15 10:30:45 -> "space.manus.my.app.t20240115103045"
// Bundle ID can only contain letters, numbers, and dots
// Android requires each dot-separated segment to start with a letter
const rawBundleId = "space.manus.workspaceapp.t021972152125806";
const bundleId =
  rawBundleId
    .replace(/[-_]/g, ".") // Replace hyphens/underscores with dots
    .replace(/[^a-zA-Z0-9.]/g, "") // Remove invalid chars
    .replace(/\.+/g, ".") // Collapse consecutive dots
    .replace(/^\.+|\.+$/g, "") // Trim leading/trailing dots
    .toLowerCase()
    .split(".")
    .map((segment) => {
      // Android requires each segment to start with a letter
      // Prefix with 'x' if segment starts with a digit
      return /^[a-zA-Z]/.test(segment) ? segment : "x" + segment;
    })
    .join(".") || "space.manus.app";
// Extract timestamp from bundle ID and prefix with "manus" for deep link scheme
// e.g., "space.manus.my.app.t20240115103045" -> "manus20240115103045"
const timestamp = bundleId.split(".").pop()?.replace(/^t/, "") ?? "";
const schemeFromBundleId = `manus${timestamp}`;

// One codebase, three apps (APP_VARIANT at build time). The customer app keeps the ORIGINAL identifiers forever;
// the staff apps add a suffix, their own deep-link scheme (so sign-in returns to the right app) and their own icons.
type Variant = "customer" | "desk" | "owner";
const VARIANTS: Record<Variant, { name: string; idSuffix: string; scheme: string; icons: string; splashBg: string }> = {
  customer: { name: "Dske for you", idSuffix: "", scheme: schemeFromBundleId, icons: "./assets/images", splashBg: "#101820" },
  desk: { name: "Dske Desk", idSuffix: ".desk", scheme: "dskedesk", icons: "./assets/images/variants/desk", splashBg: "#B9794A" },
  owner: { name: "Dske Owner", idSuffix: ".owner", scheme: "dskeowner", icons: "./assets/images/variants/owner", splashBg: "#05080C" },
};
const variantName = (process.env.APP_VARIANT ?? "customer") as Variant;
if (!(variantName in VARIANTS)) throw new Error(`Unknown APP_VARIANT "${variantName}" (customer | desk | owner)`);
const variant = VARIANTS[variantName];

const env = {
  // App branding - update these values directly (do not use env vars)
  appName: variant.name,
  appSlug: "dske-for-you",
  // Durable HTTPS URL used by the project branding metadata.
  logoUrl: "https://files.manuscdn.com/user_upload_by_module/session_file/310519663701468321/umuOZioBvzeYeceu.png",
  scheme: variant.scheme,
  iosBundleId: bundleId + variant.idSuffix,
  androidPackage: bundleId + variant.idSuffix,
};

// Expo serializes this browser-safe subset into native and web bundles. The server-only
// MANUS_API_KEY and MANUS_JWT_SECRET must never enter this object.
const publicRuntime = {
  oauthPortalUrl:
    process.env.MANUS_OAUTH_PORTAL_URL ??
    process.env.VITE_OAUTH_PORTAL_URL ??
    process.env.EXPO_PUBLIC_OAUTH_PORTAL_URL ??
    "",
  oauthServerUrl:
    process.env.MANUS_OAUTH_API_URL ??
    process.env.OAUTH_SERVER_URL ??
    process.env.EXPO_PUBLIC_OAUTH_SERVER_URL ??
    "",
  appId:
    process.env.MANUS_PROJECT_ID ??
    process.env.VITE_APP_ID ??
    process.env.EXPO_PUBLIC_APP_ID ??
    "",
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
    permissions: [], // nothing posts notifications: in-app alerts poll the server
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
    ["expo-camera", { cameraPermission: "السماح لتطبيق Dske for you باستخدام كاميرا الاستقبال لمسح باركود الدفع." }],
    "expo-router",
    [
      "expo-audio",
      {
        microphonePermission: "Allow $(PRODUCT_NAME) to access your microphone.",
      },
    ],
    [
      "expo-video",
      {
        supportsBackgroundPlayback: true,
        supportsPictureInPicture: true,
      },
    ],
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
