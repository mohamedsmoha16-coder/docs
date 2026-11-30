import { requireOptionalNativeModule } from "expo";

/** Words shown by the alerts (Arabic or English, from the app's copy). `{n}` is replaced by a count. */
export type AlertTexts = {
  watching: string; offline: string; newOrders: string; newPayments: string; open: string;
  ended: string; stop: string; channelWatch: string; channelAlerts: string; test: string;
};

type Native = {
  isRunning(): boolean;
  start(url: string, token: string, intervalMs: number, texts: AlertTexts): void;
  updateToken(token: string): void;
  stop(): boolean;
  testAlert(texts: AlertTexts): void;
  notificationsEnabled(): boolean;
  requestNotificationsAsync(): Promise<{ granted: boolean }>;
  openNotificationSettings(): void;
  batteryRestricted(): boolean;
  openBatterySettings(): void;
};

/**
 * Background order alerts (android/…/DeskAlertsService.kt): null where the native part does not exist (web, iPhone,
 * Expo Go). The staff apps decide whether to use it; the customer app never does.
 */
export const DeskAlerts = requireOptionalNativeModule<Native>("DeskAlerts");
