package expo.modules.deskalerts

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import android.os.Bundle

/** Every word the alerts show comes from the app (Arabic or English, as the staff member chose). */
class Texts(private val values: Bundle) {
  fun get(key: String): String = values.getString(key) ?: key
  fun bundle(): Bundle = values

  companion object {
    val KEYS = listOf("watching", "offline", "newOrders", "newPayments", "open", "ended", "stop", "channelWatch", "channelAlerts", "test")
    fun from(map: Map<String, String>) = Texts(Bundle().apply { KEYS.forEach { putString(it, map[it]) } })
  }
}

/** Notification channels and builders shared by the service and the "test alert" button. */
object Alerts {
  const val CHANNEL_WATCH = "dske_watch"
  // Android freezes a channel's sound once it exists: a new sound needs a new channel id.
  const val CHANNEL_ALERTS = "dske_alerts_v1"
  const val ID_WATCH = 7001
  const val ID_ALERT = 7002
  const val ID_ENDED = 7003
  const val ID_TEST = 7004
  private val VIBRATION = longArrayOf(0, 180, 90, 180)

  fun manager(context: Context) = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

  private fun chime(context: Context): Uri = Uri.parse("android.resource://${context.packageName}/${R.raw.dske_chime}")

  fun ensureChannels(context: Context, texts: Texts) {
    if (Build.VERSION.SDK_INT < 26) return
    val nm = manager(context)
    nm.createNotificationChannel(NotificationChannel(CHANNEL_WATCH, texts.get("channelWatch"), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
    nm.createNotificationChannel(NotificationChannel(CHANNEL_ALERTS, texts.get("channelAlerts"), NotificationManager.IMPORTANCE_HIGH).apply {
      setSound(chime(context), AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
      enableVibration(true)
      vibrationPattern = VIBRATION
    })
  }

  /** Tapping any alert opens the app where it was. */
  fun openApp(context: Context): PendingIntent? {
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
    return PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  @Suppress("DEPRECATION")
  private fun builder(context: Context, channel: String): Notification.Builder =
    if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, channel) else Notification.Builder(context)

  /** A new order or payment: heads-up, Dske chime, vibration. No customer names (lock screens are public). */
  @Suppress("DEPRECATION")
  fun alert(context: Context, title: String, body: String): Notification =
    builder(context, CHANNEL_ALERTS)
      .setSmallIcon(R.drawable.dske_stat_bell)
      .setContentTitle(title)
      .setContentText(body)
      .setCategory(Notification.CATEGORY_EVENT)
      .setAutoCancel(true)
      .setContentIntent(openApp(context))
      .apply {
        if (Build.VERSION.SDK_INT < 26) {
          setSound(chime(context))
          setVibrate(VIBRATION)
          setPriority(Notification.PRIORITY_HIGH)
        }
      }
      .build()

  /** The persistent "Dske is watching" notification of the foreground service, with a Stop button. */
  @Suppress("DEPRECATION")
  fun watching(context: Context, texts: Texts, text: String, stop: PendingIntent): Notification =
    builder(context, CHANNEL_WATCH)
      .setSmallIcon(R.drawable.dske_stat_bell)
      .setContentTitle(text)
      .setContentText(texts.get("open"))
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setContentIntent(openApp(context))
      .addAction(Notification.Action.Builder(null, texts.get("stop"), stop).build())
      .apply { if (Build.VERSION.SDK_INT < 26) setPriority(Notification.PRIORITY_LOW) }
      .build()
}
