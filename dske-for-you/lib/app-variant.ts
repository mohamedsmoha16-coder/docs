import Constants from "expo-constants";
import { Platform } from "react-native";

import { customerAppHidesStaff, resolveVariant, staffTabsFor, VARIANT_HOME, type AppVariant } from "../shared/app-variants";

export const APP_VARIANT: AppVariant = resolveVariant((Constants.expoConfig?.extra as { variant?: string } | undefined)?.variant);
export const hidesStaff = customerAppHidesStaff(APP_VARIANT, Platform.OS);
export { staffTabsFor, VARIANT_HOME, type AppVariant };
