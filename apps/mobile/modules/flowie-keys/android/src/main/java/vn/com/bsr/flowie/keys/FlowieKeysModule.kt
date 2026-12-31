package vn.com.bsr.flowie.keys

import android.content.ComponentCallbacks
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.InputDevice
import android.view.KeyEvent
import android.view.Menu
import android.view.MotionEvent
import android.view.KeyboardShortcutGroup
import android.view.ViewTreeObserver
import android.view.Window
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.modules.dialog.AlertFragment
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.events.Event
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.ExpoView

// Around the whole app, for the keys of its boxes come by here before the input method hears of them. VI: Bao quanh cả app, vì phím của các ô nhập đi qua đây trước khi bộ gõ nghe thấy.
class KeysView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val keys = appContext.registry.getModule<FlowieKeysModule>()

  // With a keyboard in use Android hands the caret a box lost to the first box of the window, so a line for one tile would land in another. It hands it
  // to this view instead, which has no use for letters; screen readers pass it by. Without a keyboard nothing changes.
  // VI: Khi đang dùng bàn phím rời, Android trao con trỏ mà một ô vừa mất cho ô nhập đầu tiên của cửa sổ, nên một dòng gõ cho ô này sẽ rơi vào ô khác.
  // VI: Nay nó trao cho view này, nơi không dùng tới chữ; trình đọc màn hình bỏ qua view này. Không có bàn phím thì mọi thứ như cũ.
  init {
    descendantFocusability = FOCUS_BEFORE_DESCENDANTS
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) defaultFocusHighlightEnabled = false
  }

  // After a touch Android leaves the caret with nobody. A key then goes to the input method alone, past this view, and into the box that was left.
  // VI: Sau một cú chạm, Android để con trỏ không ở đâu cả. Khi đó phím chỉ tới bộ gõ, không qua view này, rồi vào ô nhập vừa rời.
  private val lost = ViewTreeObserver.OnGlobalFocusChangeListener { _, now -> if (now == null && isFocusable) requestFocus() }
  internal fun catches(isOn: Boolean) {
    isFocusable = isOn
    isFocusableInTouchMode = isOn
  }
  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    keys?.root = this
    viewTreeObserver.addOnGlobalFocusChangeListener(lost)
    catches(keys?.hasKeyboard() == true)
  }
  override fun onDetachedFromWindow() {
    viewTreeObserver.removeOnGlobalFocusChangeListener(lost)
    super.onDetachedFromWindow()
    if (keys?.root === this) keys.root = null
  }
  override fun dispatchKeyEventPreIme(event: KeyEvent) = keys?.early(event) == true || super.dispatchKeyEventPreIme(event)
  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (event.actionMasked == MotionEvent.ACTION_DOWN) keys?.touched(event)
    return super.dispatchTouchEvent(event)
  }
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
  internal var root: KeysView? = null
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
    Events("onKey", "onKeyboard", "onDropped")

    OnCreate { appContext.reactContext?.registerComponentCallbacks(turned) }
    OnDestroy { appContext.reactContext?.unregisterComponentCallbacks(turned) }
    OnActivityEntersForeground {
      wrap()
      appContext.currentActivity?.let { tell(it.resources.configuration) }
    }

    View(KeysView::class) {}

    Function("keyboard") {
      keyboardNow()
    }
    // Only questions of the app stand over its lock here; one closed this way counts as cancelled. VI: Ở đây chỉ hộp thoại hỏi của app đứng trên màn khoá; hộp bị đóng kiểu này được tính là Huỷ.
    Function("closeSystemScreens") {
      main.post { (appContext.currentActivity as? FragmentActivity)?.supportFragmentManager?.fragments?.filterIsInstance<AlertFragment>()?.forEach { it.dismissAllowingStateLoss() } }
    }
    Function("leave") { main.post { root?.requestFocus() } }
    Function("settled") { caret: String, tag: Int, of: Double -> main.post { settled(caret, tag, of) } }
    AsyncFunction("empty") { -> empty() }.runOnQueue(Queues.MAIN)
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
    if (isApart) return "apart"
    // A phone that folds is as wide as a tablet when open, and its own keyboard is no more real for that. VI: Điện thoại gập khi mở rộng bằng máy tính bảng, nhưng bàn phím tự khai của nó vẫn không có thật.
    return if (appContext.reactContext?.packageManager?.hasSystemFeature(PackageManager.FEATURE_SENSOR_HINGE_ANGLE) == true) "" else "own"
  }

  private fun keyboardNow() = (appContext.currentActivity ?: appContext.reactContext)?.resources?.configuration?.let(::keyboardOf) ?: ""
  internal fun hasKeyboard() = keyboardNow() != ""

  private fun tell(now: Configuration) {
    root?.catches(keyboardOf(now) != "")
    sendEvent("onKeyboard", mapOf("kind" to keyboardOf(now)))
  }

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
  // `awaited` is the key that is with the input method, or 0, and `pressed` the last such press; `returned` are the keys that are back.
  // A shortcut may move the caret, and Enter empties the message box, both a moment later: `moving` until the app says that is done, for a letter
  // typed meanwhile would go to the box that is left, or into the message just sent.
  // VI: Bộ gõ nghe một phím trước, và trả lại chữ sau, theo nhịp của nó; phím nó không dùng thì tới ngay. Vì vậy khi app bận, một phím Enter có thể vượt
  // VI: các chữ gõ trước nó, và chữ gõ sau nó có thể vượt Enter. Từ lúc có một phím như vậy tới khi nó được làm theo, các phím kế tiếp chờ trong `held`.
  // VI: Khi phím đã qua bộ gõ, mọi chữ trước nó đều đã nằm trong hàng đợi của luồng chính, nên làm theo nó ở cuối hàng đợi đó là giữ đúng thứ tự.
  // VI: Những gì đã chờ sau đó vào thẳng ô nhập, không qua bộ gõ. `awaited` là phím đang ở chỗ bộ gõ, hoặc 0, `pressed` là cú bấm phím đó; `returned` là
  // VI: các phím đã quay lại.
  // VI: Phím tắt có thể chuyển con trỏ, và Enter làm trống ô tin nhắn, cả hai đều chậm một chút: `moving` tới khi app báo đã xong, vì chữ gõ trong lúc
  // VI: đó sẽ rơi vào ô vừa rời đi, hoặc vào tin vừa gửi.
  private var awaited = 0
  private var pressed: KeyEvent? = null
  private var moving = false
  private var moves = 0
  private val returned = mutableListOf<KeyEvent>()
  private val held = ArrayDeque<KeyEvent>()
  private var isShortcut = false
  private var turn = 0.0
  private var isBound = false
  private val kept = Runnable {
    awaited = 0
    release()
  }

  // Before the input method. True when the key has to wait. VI: Trước bộ gõ. Trả về true khi phím phải chờ.
  internal fun early(event: KeyEvent): Boolean {
    if (event.action != KeyEvent.ACTION_DOWN || (mode == "" && !moving)) return false
    if (moving || awaited != 0 || returned.isNotEmpty()) return held.add(KeyEvent(event))
    if (isOurs(event) && !isPlainErase(event)) {
      awaited = event.keyCode
      pressed = KeyEvent(event)
    }
    return false
  }

  // A touch may choose another tile, as a shortcut does, and what is typed next waits for the caret all the same. Unlike a shortcut it cannot wait its turn,
  // so what still waits for a caret on its way elsewhere is dropped. React Native tells the app of the touch, with the same time on it.
  // VI: Một cú chạm có thể chọn ô khác, như phím tắt, và chữ gõ sau đó cũng chờ con trỏ như vậy. Khác với phím tắt, cú chạm không thể chờ tới lượt, nên
  // VI: những gì còn chờ một con trỏ đang trên đường tới nơi khác thì bị bỏ. React Native báo cú chạm cho app, kèm cùng thời điểm đó.
  internal fun touched(event: MotionEvent) {
    if (!shortcuts || !hasKeyboard()) return
    if (moving) drop(held.size)
    isShortcut = true
    turn = event.eventTime.toDouble()
    move()
  }

  // A window that is left, as for a dialog, may never see the key again, which must not hold the others for good.
  // VI: Cửa sổ bị rời đi, như khi có hộp thoại, có thể không bao giờ thấy lại phím đó, và nó không được giữ các phím khác mãi.
  internal fun left() {
    main.removeCallbacks(kept)
    drop(held.size)
    awaited = 0
    moving = false
  }

  private fun release() {
    if (awaited != 0 || returned.isNotEmpty()) return
    while (held.isNotEmpty() && !moving) held.removeFirst().let { if (!take(it)) pass(it) }
  }

  // Android asks for the meaning of Ctrl and a letter, as copy or select all, only for a key it sends itself; one sent on from here is asked for here.
  // VI: Android chỉ tìm nghĩa của Ctrl và một chữ, như chép hay chọn hết, cho phím do chính nó gửi; phím gửi tiếp từ đây thì phải tìm ở đây.
  private fun pass(event: KeyEvent) {
    val next = onward ?: return
    if (!next.dispatchKeyEvent(event) && event.isCtrlPressed && event.action == KeyEvent.ACTION_DOWN) next.dispatchKeyShortcutEvent(event)
  }

  // After the input method: whether the key is ours. A key whose press was taken is taken again as it is let go, so nothing acts on half of it.
  // VI: Sau bộ gõ: phím này có phải của ta không. Phím đã lấy lúc nhấn thì cũng lấy lúc nhả, để không nơi nào làm theo một nửa cú nhấn.
  private fun take(event: KeyEvent): Boolean {
    // An on-screen keyboard sends some of its keys this way too. VI: Bàn phím ảo cũng gửi vài phím theo đường này.
    // So does an input method that kept a key of the real one: the terminal's box answers it, and then what waited goes on. A message box would begin a
    // line, so there the Enter that was pressed takes its place, with its own time, and sends. One that is not waited for is of the keyboard on the screen, and is left to the box.
    // VI: Bộ gõ đã giữ một phím của bàn phím thật cũng gửi lại như vậy: ô của terminal đáp lại phím đó, rồi những gì đang chờ đi tiếp. Ô tin nhắn thì sẽ
    // VI: xuống dòng, nên ở đó chính phím Enter đã bấm, với giờ của nó, thế chỗ và gửi tin. Phím không ai chờ là của bàn phím ảo, và để cho ô nhập.
    if (event.flags and KeyEvent.FLAG_SOFT_KEYBOARD != 0) {
      if (event.action != KeyEvent.ACTION_DOWN || event.keyCode != awaited) return false
      if (mode == "message") pressed?.let { return take(it) }
      main.post(kept)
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
      isShortcut = true
      turn = event.eventTime.toDouble()
      move()
      return sendEvent("onKey", mapOf("shortcut" to shortcut, "turn" to turn))
    }
    val box = focused() ?: return
    val context = box.context as? ReactContext ?: return
    UIManagerHelper.getEventDispatcher(context)?.dispatchEvent(Pressed(UIManagerHelper.getSurfaceId(box), box.id, nameOf(event) ?: "", event))
    if (mode == "message") {
      isShortcut = false
      move()
    }
  }

  // Where the caret is after what the app did, see `Caret` in keyboard.ts. `placed` and `searching`: in the box `tag`, and in no other are the letters let go;
  // on a busy device it takes a while to get there, and for the keys of a tile's box to be listened to again. `left`: in none, for the tile chosen now
  // takes no letters, and what was typed for it is dropped. `covered`: a sheet is coming, and `left()` ends the wait. `of` is the time of the shortcut or touch meant: an answer
  // that comes too late is not taken for the next one's. Nor does a `stays`, as of a chat's box now empty, end the wait for a box that was named.
  // VI: Con trỏ ở đâu sau việc app vừa làm, xem `Caret` trong keyboard.ts. `placed` và `searching`: ở ô `tag`, và chữ chỉ được thả vào đúng ô đó; máy đang
  // VI: bận thì phải chờ con trỏ tới nơi, và chờ phím của ô nhập trong ô làm việc được nghe lại. `left`: không ở đâu, vì ô vừa chọn không nhận chữ, và chữ
  // VI: gõ cho nó bị bỏ. `covered`: một bảng sắp che lên, và `left()` kết thúc việc chờ. `of` là thời điểm của phím tắt hoặc cú chạm được nói tới: câu trả lời tới quá muộn không bị
  // VI: hiểu là của phím tắt kế tiếp. Một `stays`, như của ô chat vừa trống, cũng không kết thúc việc chờ một ô đã được nêu tên.
  private fun settled(caret: String, tag: Int, of: Double) {
    if (!moving || (isShortcut && of != turn) || caret == "covered") return
    if (caret == "stays" && isBound) return
    isBound = caret != "stays"
    if ((caret == "placed" || caret == "searching") && (focused()?.id != tag || (caret == "placed" && mode == ""))) {
      return Unit.also { main.postDelayed({ settled(caret, tag, of) }, 16) }
    }
    if (caret == "left") {
      leave()
      dropLetters(isTold = false)
    }
    goOn()
  }

  private fun goOn() {
    moving = false
    release()
  }

  // The keyboard on the screen, shown beside a real one if the person has set it so, goes too. VI: Bàn phím ảo, hiện cùng bàn phím thật nếu người dùng đặt vậy, cũng ẩn đi.
  private fun leave() {
    root?.requestFocus()
    (root?.context?.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager)?.hideSoftInputFromWindow(root?.windowToken, 0)
  }

  // A shortcut pressed meanwhile still counts, and what follows it is meant for where it leads. VI: Phím tắt bấm trong lúc đó vẫn có hiệu lực, và chữ sau nó dành cho nơi nó dẫn tới.
  private fun dropLetters(isTold: Boolean) = drop(held.indexOfFirst { shortcutOf(it) != null }.let { if (it < 0) held.size else it }, isTold)

  // The first `count` of the keys that wait go nowhere, and the person is told if anything was typed with them.
  // VI: `count` phím đầu trong số đang chờ không đi đâu cả, và người dùng được báo nếu trong đó có chữ đã gõ.
  private fun drop(count: Int, isTold: Boolean = true) {
    val gone = List(count) { held.removeFirst() }
    if (isTold && gone.any { shortcutOf(it) == null && nameOf(it) != null }) sendEvent("onDropped")
  }

  private fun move() {
    moving = true
    isBound = false
    val of = ++moves
    wait(MOVE_TURNS, of)
    main.postDelayed({ giveUp(of) }, MOST_MS)
  }

  // For the app to say where the caret is, and for the caret to get there. Counted in turns of the app's own thread and not by the clock: on a very busy
  // device that thread may stand still for a minute, and what was typed must not be lost for that (DTD-2285). An app that has had its turns and still
  // has not said has nothing to say, as after a touch of two fingers: letters are then dropped rather than let into a box they are not meant for.
  // VI: Chờ app cho biết con trỏ ở đâu, và chờ con trỏ tới đó. Đếm theo số lượt luồng riêng của app được chạy, không theo đồng hồ: trên máy rất bận, luồng
  // VI: đó có thể đứng cả phút, và chữ đã gõ không được mất vì chuyện đó (DTD-2285). App đã có đủ lượt mà vẫn chưa nói thì tức là không có gì để nói, như
  // VI: sau cú chạm hai ngón: khi đó chữ bị bỏ thay vì thả vào một ô không phải của chúng.
  private fun wait(turns: Int, of: Int) {
    main.postDelayed({
      if (!moving || of != moves) return@postDelayed
      val app = appContext.reactContext as? ReactContext
      if (turns == 0 || app?.runOnJSQueueThread { main.post { wait(turns - 1, of) } } != true) giveUp(of)
    }, TURN_MS)
  }

  private fun giveUp(of: Int) {
    if (!moving || of != moves) return
    if (isShortcut) {
      leave()
      dropLetters(isTold = true)
    }
    goOn()
  }

  // Empties the box being typed in, here and not by the app's own drawing, which comes so late that the input method goes on with the old word. Answers
  // whether there was anything; if so the box tells of it as of any change, after the letters before it.
  // VI: Làm trống ô đang gõ, ở đây thay vì qua lần vẽ của app, vốn tới muộn tới mức bộ gõ viết tiếp vào từ cũ. Trả lời là ô có chữ hay không; nếu có thì ô
  // VI: báo như mọi thay đổi khác, sau các chữ trước đó.
  private fun empty(): Boolean {
    val words = focused()?.text ?: return false
    return words.isNotEmpty().also { if (it) words.clear() }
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
    // Five seconds in all on a device that keeps up. VI: Tổng cộng năm giây trên máy chạy kịp.
    const val MOVE_TURNS = 9
    const val TURN_MS = 500L
    // An app that hangs for good never has its turns, and must not gather letters without end. VI: App treo hẳn thì không bao giờ có đủ lượt, và không được gom chữ mãi.
    const val MOST_MS = 120_000L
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
