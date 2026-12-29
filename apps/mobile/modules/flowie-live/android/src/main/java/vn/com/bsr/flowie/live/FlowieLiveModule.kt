package vn.com.bsr.flowie.live

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// What the notice says, in the app's language. `open` is all a locked screen that hides private words shows; `text` stands under it otherwise.
// VI: Thông báo nói gì, theo ngôn ngữ của app. `open` là tất cả những gì màn khoá hiện khi nó ẩn chữ riêng tư; còn lại thì `text` nằm bên dưới.
data class Words(val open: String, val text: String, val off: String, val channel: String)

// Keeps the app and its connection up while an agent works, for which Android asks for a notice that stays. It holds no connection itself and
// decides nothing: src/live.ts does, and is asked again every TICK_MS, as timers of React Native stand still while the app is away. If the app's
// own code no longer answers, or Android ends the process, the service ends too and does not come back by itself.
// VI: Giữ app và kết nối của nó sống trong lúc agent làm việc; đổi lại Android đòi một thông báo ở lại. Nó không tự giữ kết nối nào và không quyết định
// VI: gì: src/live.ts làm việc đó, và được hỏi lại mỗi TICK_MS, vì hẹn giờ của React Native đứng yên khi app ở nền. Khi mã của app không còn trả lời,
// VI: hoặc Android kết thúc tiến trình, thì dịch vụ cũng dừng và không tự quay lại.
class LiveService : Service() {
  private val clock = Handler(Looper.getMainLooper())
  private val tick = object : Runnable {
    override fun run() {
      if (SystemClock.uptimeMillis() - heardAt > 3 * TICK_MS) return stopSelf()
      tell?.invoke(TICK)
      clock.postDelayed(this, TICK_MS)
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val said = words
    val act = intent?.action
    if (act != null || said == null) {
      act?.let { tell?.invoke(it) }
      stopSelf()
      return START_NOT_STICKY
    }
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(ID, notice(this, said), ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE) else startForeground(ID, notice(this, said))
      on = true
      clock.removeCallbacks(tick)
      clock.postDelayed(tick, TICK_MS)
    } catch (_: Exception) {
      // Android 12 and later let no service of this kind begin once the app has left the screen; the next time it is opened does it.
      // VI: Từ Android 12, dịch vụ loại này không được bắt đầu khi app đã rời màn hình; lần mở app sau sẽ làm việc đó.
      stopSelf()
    }
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    on = false
    clock.removeCallbacks(tick)
  }

  companion object {
    const val ID = 2161
    const val CHANNEL = "live"
    const val TICK_MS = 30_000L
    const val TICK = "onTick"
    // The notice's button, and a swipe that puts it away. VI: Nút trên thông báo, và cú vuốt bỏ nó.
    const val OFF = "onOff"
    const val AWAY = "onAway"
    @Volatile var on = false
    @Volatile var words: Words? = null
    @Volatile var heardAt = 0L
    @Volatile var tell: ((String) -> Unit)? = null

    fun notice(context: Context, words: Words): Notification {
      val act = { action: String -> PendingIntent.getService(context, 0, Intent(context, LiveService::class.java).setAction(action), PendingIntent.FLAG_IMMUTABLE) }
      val icon = context.resources.getIdentifier("ic_launcher_monochrome", "mipmap", context.packageName).takeIf { it != 0 } ?: context.applicationInfo.icon
      val plain = {
        (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(context, CHANNEL) else @Suppress("DEPRECATION") Notification.Builder(context).setPriority(Notification.PRIORITY_LOW))
          .setSmallIcon(icon).setContentTitle(words.open).setShowWhen(false)
      }
      return plain().setContentText(words.text).setOngoing(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_PROGRESS)
        .setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(plain().build())
        .setContentIntent(context.packageManager.getLaunchIntentForPackage(context.packageName)?.let { PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE) })
        .setDeleteIntent(act(AWAY)).addAction(Notification.Action.Builder(null, words.off, act(OFF)).build()).build()
    }
  }
}

class FlowieLiveModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowieLive")
    Events(LiveService.TICK, LiveService.OFF, LiveService.AWAY)
    OnCreate { LiveService.tell = { sendEvent(it) } }
    OnDestroy {
      LiveService.tell = null
      hide()
    }

    // Says these words, and starts the service for them when `start` allows it, which only an app on the screen may. Nothing starts, and what
    // runs stops, for a person who turned these notices off in Android's own settings.
    // VI: Hiện những chữ này, và bắt đầu dịch vụ cho chúng khi `start` cho phép, điều chỉ app đang trên màn hình mới được làm. Người đã tắt loại thông
    // VI: báo này trong cài đặt của Android thì không có gì bắt đầu, và thứ đang chạy thì dừng.
    Function("show") { open: String, text: String, off: String, channel: String, start: Boolean ->
      val context = appContext.reactContext ?: return@Function
      val now = Words(open, text, off, channel)
      val same = LiveService.words == now
      LiveService.words = now
      LiveService.heardAt = SystemClock.uptimeMillis()
      val manager = context.getSystemService(NotificationManager::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) manager.createNotificationChannel(NotificationChannel(LiveService.CHANNEL, channel, NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
      val blocked = !manager.areNotificationsEnabled() || (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(LiveService.CHANNEL)?.importance == NotificationManager.IMPORTANCE_NONE)
      when {
        blocked -> hide()
        LiveService.on -> if (!same) manager.notify(LiveService.ID, LiveService.notice(context, now))
        // Not startForegroundService: that one ends the app if the service is stopped before it began. VI: Không dùng startForegroundService: lệnh đó làm sập app nếu dịch vụ bị dừng trước khi kịp bắt đầu.
        start -> try {
          context.startService(Intent(context, LiveService::class.java))
        } catch (_: IllegalStateException) {
          // The app left the screen in this very moment. VI: App vừa rời màn hình đúng lúc này.
        }
      }
    }
    Function("hide") { hide() }
  }

  private fun hide() {
    LiveService.words = null
    appContext.reactContext?.let { it.stopService(Intent(it, LiveService::class.java)) }
  }
}
