import { getApiBaseUrl } from "@/constants/api";
import * as Auth from "@/lib/_core/auth";
import { APP_VARIANT } from "@/lib/app-variant";
import type { Language } from "@/lib/workspace/data";
import { copy } from "@/lib/workspace/i18n";
import { DeskAlerts, type AlertTexts } from "@/modules/desk-alerts";

/** Background order alerts exist in the Desk and Owner apps on Android only (never in the customer or developer app). */
export const backgroundAlerts = APP_VARIANT === "desk" || APP_VARIANT === "owner" ? DeskAlerts : null;

/** The alert texts in the staff member's language; `{n}` stays for the count. */
export function alertTexts(language: Language): AlertTexts {
  return {
    watching: copy.alertWatching[language], offline: copy.alertOffline[language], newOrders: copy.alertNewOrders[language],
    newPayments: copy.alertNewPayments[language], open: copy.alertOpen[language], ended: copy.alertEnded[language],
    stop: copy.alertStop[language], channelWatch: copy.alertChannelWatch[language], channelAlerts: copy.alertChannelAlerts[language],
    test: copy.alertTest[language],
  };
}

/** What a watch needs: this phone's server and session. Null when the alerts cannot run here. */
export async function alertTarget(): Promise<{ url: string; token: string } | null> {
  const token = await Auth.getSessionToken();
  const url = getApiBaseUrl();
  return backgroundAlerts && token && url ? { url, token } : null;
}

/** Starts (or restarts) the watch with this phone's server and session; does nothing where it cannot run. */
export async function startBackgroundAlerts(language: Language): Promise<void> {
  const target = await alertTarget();
  if (backgroundAlerts && target) backgroundAlerts.start(target.url, target.token, 10_000, alertTexts(language));
}

