package expo.modules.deskalerts

import android.Manifest
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** JavaScript side: modules/desk-alerts/index.ts. Android only; the staff apps use it, the customer app never does. */
class DeskAlertsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun service() = Intent(context, DeskAlertsService::class.java)

  private fun open(intent: Intent) = context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))

  override fun definition() = ModuleDefinition {
    Name("DeskAlerts")

    Function("isRunning") { DeskAlertsService.running }

    /** Starts watching (or restarts with a new server, token or language). Called while the app is on screen. */
    Function("start") { url: String, token: String, intervalMs: Int, texts: Map<String, String> ->
      val intent = service()
        .putExtra(DeskAlertsService.EXTRA_URL, url)
        .putExtra(DeskAlertsService.EXTRA_TOKEN, token)
        .putExtra(DeskAlertsService.EXTRA_INTERVAL, intervalMs)
        .putExtra(DeskAlertsService.EXTRA_TEXTS, Texts.from(texts).bundle())
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
      Unit
    }

    /** After a password change: the running watch keeps going with the new session. */
    Function("updateToken") { token: String ->
      if (DeskAlertsService.running) context.startService(service().setAction(DeskAlertsService.ACTION_TOKEN).putExtra(DeskAlertsService.EXTRA_TOKEN, token))
      Unit
    }

    Function("stop") { context.stopService(service()) }

    /** Shows one alert exactly as a new order would arrive (same channel, sound and vibration). */
    Function("testAlert") { texts: Map<String, String> ->
      val t = Texts.from(texts)
      Alerts.ensureChannels(context, t)
      Alerts.manager(context).notify(Alerts.ID_TEST, Alerts.alert(context, t.get("test"), t.get("open")))
    }

    Function("notificationsEnabled") { Alerts.manager(context).areNotificationsEnabled() }

    AsyncFunction("requestNotificationsAsync") { promise: Promise ->
      if (Build.VERSION.SDK_INT >= 33) Permissions.askForPermissionsWithPermissionsManager(appContext.permissions, promise, Manifest.permission.POST_NOTIFICATIONS)
      else promise.resolve(mapOf("granted" to Alerts.manager(context).areNotificationsEnabled()))
    }

    Function("openNotificationSettings") {
      open(
        if (Build.VERSION.SDK_INT >= 26) Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")),
      )
    }

    /** Android's battery saver can pause the watch while the screen is off; staff can exempt this app. */
    Function("batteryRestricted") { !(context.getSystemService(Context.POWER_SERVICE) as PowerManager).isIgnoringBatteryOptimizations(context.packageName) }

    Function("openBatterySettings") { open(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) }
  }
}
