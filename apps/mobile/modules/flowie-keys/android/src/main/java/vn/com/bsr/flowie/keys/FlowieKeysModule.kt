package vn.com.bsr.flowie.keys

import android.content.ComponentCallbacks
import android.content.Context
import android.content.res.Configuration
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.InputDevice
import android.view.KeyEvent
import android.view.Menu
import android.view.KeyboardShortcutGroup
import android.view.Window
import android.widget.EditText
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.events.Event
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.ExpoView

// Around the whole app, for the keys of its boxes come by here before the input method hears of them. VI: Bao quanh cả app, vì phím của các ô nhập đi qua đây trước khi bộ gõ nghe thấy.
class KeysView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val keys = appContext.registry.getModule<FlowieKeysModule>()
  override fun dispatchKeyEventPreIme(event: KeyEvent) = keys?.early(event) == true || super.dispatchKeyEventPreIme(event)
  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (!hasFocus) keys?.left()
  }
}

// The keys of a real keyboard, read where the activity's window gets them (DTD-2144). React Native tells an app only the text a box
// got: no arrow, no Escape, no Ctrl. The words themselves still go through the box and the person's input method, so Vietnamese is composed
// as anywhere else; only the keys a box has no use for are taken here. Nothing is kept, and a dialog's own window is never read.
// Those keys are told as key presses of the box itself, in the same queue as its letters: told any other way, an Enter could pass the letters typed
// before it while the app is busy, and a terminal would run half a command.
// `mode` says what is being typed in: `terminal`, `message` or, when empty, anything else.
// VI: Phím của bàn phím thật, đọc tại nơi cửa sổ của activity nhận chúng (DTD-2144). React Native chỉ cho app biết chữ mà một ô nhận được: không có
// VI: mũi tên, Escape hay Ctrl. Bản thân chữ gõ vẫn đi qua ô nhập và bộ gõ của người dùng, nên tiếng Việt vẫn được ghép như mọi nơi khác; ở đây chỉ
// VI: lấy những phím mà ô nhập không dùng tới. Không lưu gì, và không bao giờ đọc cửa sổ riêng của một hộp thoại.
// VI: Các phím đó được báo như phím nhấn của chính ô nhập, trong cùng hàng đợi với chữ của nó: báo bằng đường khác thì lúc app đang bận, một phím
// VI: Enter có thể vượt lên trước các chữ gõ trước nó, và terminal sẽ chạy nửa lệnh.
// VI: `mode` cho biết đang gõ vào đâu: `terminal`, `message` hoặc, khi trống, mọi chỗ khác.
class FlowieKeysModule : Module() {
  @Volatile private var mode = ""
  @Volatile private var shortcuts = false
  private var wrapped: Window? = null
  private var onward: Window.Callback? = null
  private val taken = mutableSetOf<Int>()
  private val main = Handler(Looper.getMainLooper())

  private val turned = object : ComponentCallbacks {
    override fun onConfigurationChanged(next: Configuration) = tell(next)
    @Deprecated("Deprecated in Java")
    override fun onLowMemory() = Unit
  }

  override fun definition() = ModuleDefinition {
    Name("FlowieKeys")
    Events("onKey", "onKeyboard")

    OnCreate { appContext.reactContext?.registerComponentCallbacks(turned) }
    OnDestroy { appContext.reactContext?.unregisterComponentCallbacks(turned) }
    OnActivityEntersForeground {
      wrap()
      appContext.currentActivity?.let { tell(it.resources.configuration) }
    }

    View(KeysView::class) {}

    Function("keyboard") {
      (appContext.currentActivity ?: appContext.reactContext)?.resources?.configuration?.let(::keyboardOf) ?: ""
    }
    Function("settled") { withCaret: Boolean -> main.post { settled(withCaret) } }
    Function("listen") { nextMode: String, withShortcuts: Boolean ->
      mode = nextMode
      shortcuts = withShortcuts
      // The activity may have come to the front before this module was made. VI: Activity có thể đã lên trước khi module này được tạo.
      appContext.currentActivity?.runOnUiThread { wrap() }
    }
  }

  // `apart` for a keyboard joined by cable or Bluetooth, `own` for one the device says it has, which on some phones nobody can type on.
  // VI: `apart` là bàn phím nối bằng dây hoặc Bluetooth, `own` là bàn phím mà thiết bị khai là có sẵn; trên vài điện thoại, bàn phím đó không ai gõ được.
  private fun keyboardOf(now: Configuration): String {
    if (now.keyboard != Configuration.KEYBOARD_QWERTY || now.hardKeyboardHidden != Configuration.HARDKEYBOARDHIDDEN_NO) return ""
    val isApart = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && InputDevice.getDeviceIds().any { id ->
      InputDevice.getDevice(id)?.let { it.isExternal && !it.isVirtual && it.keyboardType == InputDevice.KEYBOARD_TYPE_ALPHABETIC } == true
    }
    return if (isApart) "apart" else "own"
  }

  private fun tell(now: Configuration) = sendEvent("onKeyboard", mapOf("kind" to keyboardOf(now)))

  private fun wrap() {
    val window = appContext.currentActivity?.window ?: return
    if (window === wrapped) return
    val inner = window.callback ?: return
    wrapped = window
    onward = inner
    window.callback = object : Window.Callback by inner {
      override fun dispatchKeyEvent(event: KeyEvent) = take(event) || givenBack(event) || inner.dispatchKeyEvent(event)
      // Kotlin passes a Java interface's default methods on only when told to. VI: Kotlin chỉ chuyển tiếp các phương thức mặc định của interface Java khi được chỉ rõ.
      override fun onProvideKeyboardShortcuts(data: MutableList<KeyboardShortcutGroup>?, menu: Menu?, deviceId: Int) = inner.onProvideKeyboardShortcuts(data, menu, deviceId)
      override fun onPointerCaptureChanged(hasCapture: Boolean) = inner.onPointerCaptureChanged(hasCapture)
    }
  }

  // The input method hears of a key first, and gives the letter back later, on its own time; a key it has no use for comes on at once. So an Enter
  // could pass the letters typed before it, and letters typed after it could pass the Enter, whenever the app is busy. From such a key until it is
  // acted on, the keys that follow wait in `held`. By the time it has been through the input method, every letter before it is in the main
  // thread's queue, so acting on it at the end of that queue keeps the order. What waited then goes into the box without the input method.
  // `awaited` is the key that is with the input method, or 0; `returned` are the keys that are back.
  // A shortcut may move the caret, and Enter empties the message box, both a moment later: `moving` until the app says that is done, for a letter
  // typed meanwhile would go to the box that is left, or into the message just sent.
  // VI: Bộ gõ nghe một phím trước, và trả lại chữ sau, theo nhịp của nó; phím nó không dùng thì tới ngay. Vì vậy khi app bận, một phím Enter có thể vượt
  // VI: các chữ gõ trước nó, và chữ gõ sau nó có thể vượt Enter. Từ lúc có một phím như vậy tới khi nó được làm theo, các phím kế tiếp chờ trong `held`.
  // VI: Khi phím đã qua bộ gõ, mọi chữ trước nó đều đã nằm trong hàng đợi của luồng chính, nên làm theo nó ở cuối hàng đợi đó là giữ đúng thứ tự.
  // VI: Những gì đã chờ sau đó vào thẳng ô nhập, không qua bộ gõ. `awaited` là phím đang ở chỗ bộ gõ, hoặc 0; `returned` là
  // VI: các phím đã quay lại.
  // VI: Phím tắt có thể chuyển con trỏ, và Enter làm trống ô tin nhắn, cả hai đều chậm một chút: `moving` tới khi app báo đã xong, vì chữ gõ trong lúc
  // VI: đó sẽ rơi vào ô vừa rời đi, hoặc vào tin vừa gửi.
  private var awaited = 0
  private var moving = false
  private val returned = mutableListOf<KeyEvent>()
  private val held = ArrayDeque<KeyEvent>()
  private val moved = Runnable {
    moving = false
    release()
  }
  private val kept = Runnable {
    awaited = 0
    release()
  }

  // Before the input method. True when the key has to wait. VI: Trước bộ gõ. Trả về true khi phím phải chờ.
  internal fun early(event: KeyEvent): Boolean {
    if (event.action != KeyEvent.ACTION_DOWN || (mode == "" && !moving)) return false
    if (moving || awaited != 0 || returned.isNotEmpty()) return held.add(KeyEvent(event))
    if (isOurs(event) && !isPlainErase(event)) awaited = event.keyCode
    return false
  }

  // A window that is left, as for a dialog, may never see the key again, which must not hold the others for good.
  // VI: Cửa sổ bị rời đi, như khi có hộp thoại, có thể không bao giờ thấy lại phím đó, và nó không được giữ các phím khác mãi.
  internal fun left() {
    main.removeCallbacks(kept)
    main.removeCallbacks(moved)
    held.clear()
    awaited = 0
    moving = false
  }

  private fun release() {
    if (awaited != 0 || returned.isNotEmpty()) return
    while (held.isNotEmpty() && !moving) held.removeFirst().let { if (!take(it)) onward?.dispatchKeyEvent(it) }
  }

  // After the input method: whether the key is ours. A key whose press was taken is taken again as it is let go, so nothing acts on half of it.
  // VI: Sau bộ gõ: phím này có phải của ta không. Phím đã lấy lúc nhấn thì cũng lấy lúc nhả, để không nơi nào làm theo một nửa cú nhấn.
  private fun take(event: KeyEvent): Boolean {
    // An on-screen keyboard sends some of its keys this way too. VI: Bàn phím ảo cũng gửi vài phím theo đường này.
    // So does an input method that kept a key of the real one; the box answers it, and then what waited goes on. VI: Bộ gõ đã giữ một phím của bàn phím thật cũng
    // VI: gửi lại như vậy; ô nhập đáp lại phím đó, rồi những gì đang chờ đi tiếp.
    if (event.flags and KeyEvent.FLAG_SOFT_KEYBOARD != 0) {
      if (event.action == KeyEvent.ACTION_DOWN && event.keyCode == awaited) main.post(kept)
      return false
    }
    if (event.action == KeyEvent.ACTION_UP) {
      // Let go without its press having come: the input method kept that. With a word half made, it ends the word and then sends the key itself,
      // which is waited for. If it had its own use for the key, as to choose a word, nothing comes, and what waits goes on in its order.
      // VI: Được nhả mà cú nhấn chưa tới: bộ gõ đã giữ nó. Khi đang ghép dở một từ, bộ gõ chốt từ rồi tự gửi lại phím đó, và ta chờ phím này. Nếu bộ gõ
      // VI: dùng phím cho việc riêng, như để chọn một từ, thì không có gì tới, và những gì đang chờ đi tiếp theo đúng thứ tự.
      if (event.keyCode == awaited) main.postDelayed(kept, KEPT_MS)
      return taken.remove(event.keyCode)
    }
    // The box deletes its own letter, and says so as any change. VI: Ô nhập tự xoá chữ của nó, và báo như mọi thay đổi khác.
    if (event.action != KeyEvent.ACTION_DOWN || !isOurs(event) || (isPlainErase(event) && focused()?.text?.isNotEmpty() == true)) return false
    taken.add(event.keyCode)
    if (event.keyCode == awaited) {
      main.removeCallbacks(kept)
      awaited = 0
      settle(event)
    } else if (returned.isNotEmpty()) settle(event) else act(event)
    return true
  }

  // A key the input method gave back untouched waits for the letters before it as well. Some give back digits or a space; one that is only starting
  // may keep several letters and give them all back later.
  // VI: Phím mà bộ gõ trả lại nguyên vẹn cũng chờ các chữ trước nó. Vài bộ gõ trả lại số hay dấu cách; bộ gõ đang khởi động có thể giữ vài chữ rồi trả
  // VI: lại tất cả sau đó.
  private fun givenBack(event: KeyEvent): Boolean {
    if (event.action != KeyEvent.ACTION_DOWN || event.flags and KeyEvent.FLAG_SOFT_KEYBOARD != 0 || mode == "" || nameOf(event) == null) return false
    settle(event)
    return true
  }

  // One that kept a letter and sends it again may answer the next key first, and what it sends takes a few turns of the queue to be here. So the keys
  // that are back wait those turns together, and then go in the order they were pressed.
  // VI: Bộ gõ giữ một chữ rồi gửi lại có thể trả lời phím sau trước, và thứ nó gửi cần vài lượt của hàng đợi mới tới đây. Vì vậy các phím đã quay lại
  // VI: cùng chờ hết những lượt đó, rồi đi tiếp theo thứ tự được bấm.
  private fun settle(event: KeyEvent) {
    returned.add(KeyEvent(event))
    if (returned.size == 1) afterTurns(TURNS)
  }

  private fun afterTurns(left: Int) {
    main.post {
      if (left > 1) return@post afterTurns(left - 1)
      held.addAll(0, returned)
      held.sortBy { it.eventTime }
      returned.clear()
      release()
    }
  }

  private fun act(event: KeyEvent) {
    val shortcut = shortcutOf(event)
    if (event.repeatCount > 0 && (shortcut != null || mode == "message")) return
    if (shortcut != null) {
      move()
      return sendEvent("onKey", mapOf("shortcut" to shortcut))
    }
    val box = focused() ?: return
    val context = box.context as? ReactContext ?: return
    UIManagerHelper.getEventDispatcher(context)?.dispatchEvent(Pressed(UIManagerHelper.getSurfaceId(box), box.id, nameOf(event) ?: "", event))
    if (mode == "message") move()
  }

  // The app asked for the caret, which is not there at once on a busy device; a letter let go before that would be lost.
  // VI: App đã xin con trỏ, mà trên máy đang bận nó không tới ngay; chữ thả ra trước lúc đó sẽ bị mất.
  private fun settled(withCaret: Boolean) {
    if (!moving) return
    if (withCaret && focused() == null) return Unit.also { main.postDelayed({ settled(true) }, 16) }
    main.removeCallbacks(moved)
    moved.run()
  }

  private fun move() {
    moving = true
    main.removeCallbacks(moved)
    main.postDelayed(moved, KEPT_MS)
  }

  private fun focused() = appContext.currentActivity?.currentFocus as? EditText

  private fun shortcutOf(event: KeyEvent): String? {
    val primary = event.isMetaPressed || (event.isCtrlPressed && (mode != "terminal" || event.isShiftPressed))
    return if (shortcuts && primary) SHORTCUTS[event.keyCode] else null
  }

  // Ctrl, or Alt that is not AltGr. VI: Ctrl, hoặc Alt mà không phải AltGr.
  private fun isHeld(event: KeyEvent) = event.isCtrlPressed || (event.isAltPressed && event.metaState and KeyEvent.META_ALT_RIGHT_ON == 0)

  private fun isPlainErase(event: KeyEvent) = event.keyCode == KeyEvent.KEYCODE_DEL && !isHeld(event)

  private fun isOurs(event: KeyEvent): Boolean {
    if (shortcutOf(event) != null) return true
    val name = nameOf(event) ?: return false
    return when (mode) {
      "terminal" -> name.length > 1 || isHeld(event)
      "message" -> name == "Enter" && !event.isShiftPressed && !event.isCtrlPressed && !event.isAltPressed
      else -> false
    }
  }

  private class Pressed(surfaceId: Int, viewId: Int, private val key: String, event: KeyEvent) : Event<Pressed>(surfaceId, viewId) {
    private val ctrl = event.isCtrlPressed
    private val alt = event.isAltPressed
    private val shift = event.isShiftPressed
    override fun getEventName() = "topKeyPress"
    override fun canCoalesce() = false
    override fun getEventData() = Arguments.createMap().apply {
      putString("key", key)
      putBoolean("ctrl", ctrl)
      putBoolean("alt", alt)
      putBoolean("shift", shift)
    }
  }

  private fun nameOf(event: KeyEvent) = NAMES[event.keyCode] ?: event.getUnicodeChar(event.metaState and KeyEvent.META_SHIFT_MASK).takeIf { it > 0 }?.toChar()?.toString()

  private companion object {
    // As long as Android itself waits for an input method. VI: Bằng thời gian chính Android chờ một bộ gõ.
    const val KEPT_MS = 2500L
    const val TURNS = 3
    // As keys.ts calls them. VI: Theo cách gọi của keys.ts.
    val NAMES = mapOf(
      KeyEvent.KEYCODE_DPAD_UP to "Up",
      KeyEvent.KEYCODE_DPAD_DOWN to "Down",
      KeyEvent.KEYCODE_DPAD_LEFT to "Left",
      KeyEvent.KEYCODE_DPAD_RIGHT to "Right",
      KeyEvent.KEYCODE_MOVE_HOME to "Home",
      KeyEvent.KEYCODE_MOVE_END to "End",
      KeyEvent.KEYCODE_PAGE_UP to "PgUp",
      KeyEvent.KEYCODE_PAGE_DOWN to "PgDn",
      KeyEvent.KEYCODE_FORWARD_DEL to "Delete",
      KeyEvent.KEYCODE_DEL to "Backspace",
      KeyEvent.KEYCODE_TAB to "Tab",
      KeyEvent.KEYCODE_ESCAPE to "Esc",
      KeyEvent.KEYCODE_ENTER to "Enter",
      KeyEvent.KEYCODE_NUMPAD_ENTER to "Enter"
    )
    val SHORTCUTS = mapOf(
      KeyEvent.KEYCODE_B to "list",
      KeyEvent.KEYCODE_K to "find",
      KeyEvent.KEYCODE_J to "needs",
      KeyEvent.KEYCODE_1 to "1",
      KeyEvent.KEYCODE_2 to "2",
      KeyEvent.KEYCODE_3 to "3",
      KeyEvent.KEYCODE_4 to "4",
      KeyEvent.KEYCODE_ENTER to "zoom",
      KeyEvent.KEYCODE_NUMPAD_ENTER to "zoom",
      KeyEvent.KEYCODE_SLASH to "keys"
    )
  }
}
