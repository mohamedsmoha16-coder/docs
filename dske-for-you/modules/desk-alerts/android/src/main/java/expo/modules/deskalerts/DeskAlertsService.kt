package expo.modules.deskalerts

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

/**
 * Staff devices: asks the venue server every few seconds for new orders and payments waiting at the desk, and alerts
 * with the Dske chime while the app is in the background or the screen is off. A foreground service (visible, with a
 * Stop button) so Android keeps it running. It stops itself when the session ends or the account is no longer staff.
 * `adb logcat -s DskeAlerts` shows what it does (never the session token).
 */
class DeskAlertsService : Service() {
  companion object {
    const val ACTION_STOP = "expo.modules.deskalerts.STOP"
    const val ACTION_TOKEN = "expo.modules.deskalerts.TOKEN"
    const val EXTRA_URL = "url"
    const val EXTRA_TOKEN = "token"
    const val EXTRA_INTERVAL = "intervalMs"
    const val EXTRA_TEXTS = "texts"
    private const val TAG = "DskeAlerts"
    private const val OFFLINE_AFTER = 3

    @Volatile var running = false
      private set
  }

  /** One watch = one server, session and language. Its state is only touched by its own executor thread. */
  private inner class Watch(val baseUrl: String, @Volatile var token: String, val texts: Texts) {
    var seen: Set<String>? = null // null until the first answer: what is already waiting never rings
    var failures = 0
  }

  private var executor: ScheduledExecutorService? = null
  @Volatile private var watch: Watch? = null
  private var wakeLock: PowerManager.WakeLock? = null
  private var wifiLock: WifiManager.WifiLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_STOP -> { stopSelf(); return START_NOT_STICKY }
      ACTION_TOKEN -> { intent.getStringExtra(EXTRA_TOKEN)?.let { watch?.token = it }; return START_NOT_STICKY }
    }
    val url = intent?.getStringExtra(EXTRA_URL)?.trimEnd('/')
    val token = intent?.getStringExtra(EXTRA_TOKEN)
    val bundle = intent?.getBundleExtra(EXTRA_TEXTS)
    if (url.isNullOrBlank() || token.isNullOrBlank() || bundle == null) { stopSelf(); return START_NOT_STICKY }
    val next = Watch(url, token, Texts(bundle))
    Alerts.ensureChannels(this, next.texts)
    try {
      val note = Alerts.watching(this, next.texts, next.texts.get("watching"), stopIntent())
      if (Build.VERSION.SDK_INT >= 34) startForeground(Alerts.ID_WATCH, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
      else startForeground(Alerts.ID_WATCH, note)
    } catch (e: Exception) { // Android refused a foreground service right now (e.g. started from the background)
      Log.w(TAG, "not started: ${e.javaClass.simpleName}")
      stopSelf()
      return START_NOT_STICKY
    }
    holdLocks()
    running = true
    executor?.shutdownNow() // a new start (new server, token or language) replaces the old watch
    watch = next
    val interval = intent.getIntExtra(EXTRA_INTERVAL, 10_000).coerceIn(5_000, 60_000).toLong()
    executor = Executors.newSingleThreadScheduledExecutor().also { it.scheduleWithFixedDelay({ tick(next) }, 0, interval, TimeUnit.MILLISECONDS) }
    Log.i(TAG, "watching $url every ${interval / 1000} s")
    return START_REDELIVER_INTENT
  }

  override fun onDestroy() {
    running = false
    executor?.shutdownNow()
    executor = null
    watch = null
    wakeLock?.takeIf { it.isHeld }?.release()
    wifiLock?.takeIf { it.isHeld }?.release()
    Log.i(TAG, "stopped")
    super.onDestroy()
  }

  private fun stopIntent(): PendingIntent =
    PendingIntent.getService(this, 1, Intent(this, DeskAlertsService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

  /** Keeps the CPU and Wi-Fi awake between checks while the service runs (released on stop). */
  @SuppressLint("WakelockTimeout")
  @Suppress("DEPRECATION")
  private fun holdLocks() {
    if (wakeLock == null) wakeLock = (getSystemService(POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "dske:alerts").apply { setReferenceCounted(false) }
    if (wifiLock == null) wifiLock = (applicationContext.getSystemService(WIFI_SERVICE) as WifiManager).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "dske:alerts").apply { setReferenceCounted(false) }
    wakeLock?.acquire()
    wifiLock?.acquire()
  }

  /** One check. Nothing may escape: an exception would silently cancel every later check. */
  private fun tick(w: Watch) {
    if (watch !== w) return // replaced by a newer start
    try {
      poll(w)
    } catch (e: Throwable) {
      Log.w(TAG, "check failed: ${e.javaClass.simpleName}: ${e.message}")
      runCatching { offline(w) }
    }
  }

  private fun poll(w: Watch) {
    val conn = URL("${w.baseUrl}/api/trpc/workspace.staff.pulse").openConnection() as HttpURLConnection
    try {
      conn.connectTimeout = 8_000
      conn.readTimeout = 8_000
      conn.useCaches = false
      conn.setRequestProperty("Authorization", "Bearer ${w.token}")
      conn.setRequestProperty("Accept", "application/json")
      when (val code = conn.responseCode) {
        200 -> handle(w, JSONObject(conn.inputStream.bufferedReader().use { it.readText() }).getJSONObject("result").getJSONObject("data").getJSONObject("json"))
        401, 403 -> ended(w, code)
        else -> { Log.w(TAG, "server answered HTTP $code"); offline(w) }
      }
    } finally {
      conn.disconnect()
    }
  }

  private fun keys(array: JSONArray, prefix: String) = (0 until array.length()).map { prefix + array.get(it).toString() }

  private fun handle(w: Watch, pulse: JSONObject) {
    val orders = keys(pulse.getJSONArray("orders"), "o:")
    val payments = keys(pulse.getJSONArray("payments"), "p:")
    if (w.failures >= OFFLINE_AFTER) update(w, w.texts.get("watching"))
    w.failures = 0
    val before = w.seen
    w.seen = (orders + payments).toSet()
    if (before == null) return
    val newOrders = orders.count { it !in before }
    val newPayments = payments.count { it !in before }
    if (newOrders + newPayments == 0) return
    Log.i(TAG, "alert: $newOrders new order(s), $newPayments payment(s) waiting")
    val lines = listOfNotNull(
      if (newOrders > 0) w.texts.get("newOrders").replace("{n}", newOrders.toString()) else null,
      if (newPayments > 0) w.texts.get("newPayments").replace("{n}", newPayments.toString()) else null,
    )
    Alerts.manager(this).notify(Alerts.ID_ALERT, Alerts.alert(this, lines.first(), lines.joinToString(" · ")))
  }

  /** The server cannot be reached: keep trying, and say so on the persistent notification after a few misses. */
  private fun offline(w: Watch) {
    w.failures += 1
    if (w.failures == OFFLINE_AFTER) update(w, w.texts.get("offline"))
  }

  /** Signed out elsewhere, password changed, or no longer staff: stop and say why. */
  private fun ended(w: Watch, code: Int) {
    Log.i(TAG, "session refused (HTTP $code): stopping")
    Alerts.manager(this).notify(Alerts.ID_ENDED, Alerts.alert(this, w.texts.get("ended"), w.texts.get("open")))
    stopSelf()
  }

  private fun update(w: Watch, text: String) = Alerts.manager(this).notify(Alerts.ID_WATCH, Alerts.watching(this, w.texts, text, stopIntent()))
}
