// https://docs.expo.dev/guides/using-eslint/
import { defineConfig } from "eslint/config";
import expoConfig from "eslint-config-expo/flat.js";

export default defineConfig([
  expoConfig,
  {
    ignores: ["dist/*"],
  },
  {
    // The apps ship to customers' phones: no debug logging. Real problems use console.warn/error (field diagnostics).
    files: ["app/**", "components/**", "hooks/**", "lib/**", "constants/**"],
    rules: { "no-console": ["error", { allow: ["warn", "error"] }] },
  },
]);
