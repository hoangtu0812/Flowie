package vn.com.bsr.flowie.keys

import android.content.ComponentCallbacks
import android.content.res.Configuration
import android.view.KeyEvent
import android.view.Menu
import android.view.KeyboardShortcutGroup
import android.view.Window
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// The keys of a real keyboard, read where the activity's window gets them (DTD-2144). React Native tells an app only the text a box
// got: no arrow, no Escape, no Ctrl. The words themselves still go through the box and the person's input method, so Vietnamese is composed
// as anywhere else; only the keys a box has no use for are taken here. Nothing is kept, and a dialog's own window is never read.
// `mode` says what is being typed in: `terminal`, `message` or, when empty, anything else.
// VI: Phím của bàn phím thật, đọc tại nơi cửa sổ của activity nhận chúng (DTD-2144). React Native chỉ cho app biết chữ mà một ô nhận được: không có
// VI: mũi tên, Escape hay Ctrl. Bản thân chữ gõ vẫn đi qua ô nhập và bộ gõ của người dùng, nên tiếng Việt vẫn được ghép như mọi nơi khác; ở đây chỉ
// VI: lấy những phím mà ô nhập không dùng tới. Không lưu gì, và không bao giờ đọc cửa sổ riêng của một hộp thoại.
// VI: `mode` cho biết đang gõ vào đâu: `terminal`, `message` hoặc, khi trống, mọi chỗ khác.
class FlowieKeysModule : Module() {
  @Volatile private var mode = ""
  @Volatile private var shortcuts = false
  private var wrapped: Window? = null
  private val taken = mutableSetOf<Int>()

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

    Function("hasKeyboard") {
      (appContext.currentActivity ?: appContext.reactContext)?.resources?.configuration?.let(::isReal) ?: false
    }
    Function("listen") { nextMode: String, withShortcuts: Boolean ->
      mode = nextMode
      shortcuts = withShortcuts
      // The activity may have come to the front before this module was made. VI: Activity có thể đã lên trước khi module này được tạo.
      appContext.currentActivity?.runOnUiThread { wrap() }
    }
  }

  private fun isReal(now: Configuration) = now.keyboard == Configuration.KEYBOARD_QWERTY && now.hardKeyboardHidden == Configuration.HARDKEYBOARDHIDDEN_NO

  private fun tell(now: Configuration) = sendEvent("onKeyboard", mapOf("on" to isReal(now)))

  private fun wrap() {
    val window = appContext.currentActivity?.window ?: return
    if (window === wrapped) return
    val inner = window.callback ?: return
    wrapped = window
    window.callback = object : Window.Callback by inner {
      override fun dispatchKeyEvent(event: KeyEvent) = take(event) || inner.dispatchKeyEvent(event)
      // Kotlin passes a Java interface's default methods on only when told to. VI: Kotlin chỉ chuyển tiếp các phương thức mặc định của interface Java khi được chỉ rõ.
      override fun onProvideKeyboardShortcuts(data: MutableList<KeyboardShortcutGroup>?, menu: Menu?, deviceId: Int) = inner.onProvideKeyboardShortcuts(data, menu, deviceId)
      override fun onPointerCaptureChanged(hasCapture: Boolean) = inner.onPointerCaptureChanged(hasCapture)
    }
  }

  // Whether the key is ours. A key whose press was taken is taken again as it is let go, so nothing acts on half of it.
  // VI: Phím này có phải của ta không. Phím đã lấy lúc nhấn thì cũng lấy lúc nhả, để không nơi nào làm theo một nửa cú nhấn.
  private fun take(event: KeyEvent): Boolean {
    // An on-screen keyboard sends some of its keys this way too. VI: Bàn phím ảo cũng gửi vài phím theo đường này.
    if (event.flags and KeyEvent.FLAG_SOFT_KEYBOARD != 0) return false
    if (event.action == KeyEvent.ACTION_UP) return taken.remove(event.keyCode)
    if (event.action != KeyEvent.ACTION_DOWN) return false
    val name = nameOf(event)
    val primary = event.isMetaPressed || (event.isCtrlPressed && (mode != "terminal" || event.isShiftPressed))
    val shortcut = if (shortcuts && primary) SHORTCUTS[event.keyCode] else null
    val isHeld = event.isCtrlPressed || (event.isAltPressed && event.metaState and KeyEvent.META_ALT_RIGHT_ON == 0)
    val isPlainEnter = name == "Enter" && !event.isShiftPressed && !event.isCtrlPressed && !event.isAltPressed
    val ours = when {
      shortcut != null -> true
      mode == "terminal" -> name != null && (name.length > 1 || isHeld)
      mode == "message" -> isPlainEnter
      else -> false
    }
    if (!ours || (event.repeatCount > 0 && (shortcut != null || mode == "message"))) return ours
    sendEvent("onKey", mapOf("shortcut" to shortcut, "key" to name, "ctrl" to event.isCtrlPressed, "alt" to event.isAltPressed, "shift" to event.isShiftPressed))
    // The box deletes its own letter; the app deletes in the terminal when the box has none. VI: Ô nhập tự xoá chữ của nó; app xoá trong terminal khi ô không còn chữ.
    if (shortcut == null && name == "Backspace") return false
    taken.add(event.keyCode)
    return true
  }

  private fun nameOf(event: KeyEvent) = NAMES[event.keyCode] ?: event.getUnicodeChar(event.metaState and KeyEvent.META_SHIFT_MASK).takeIf { it > 0 }?.toChar()?.toString()

  private companion object {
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
