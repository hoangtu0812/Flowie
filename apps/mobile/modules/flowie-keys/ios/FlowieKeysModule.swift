import ExpoModulesCore
import GameController
import PhotosUI
import UIKit

// Around the whole app: UIKit hands every key to the box typed in, and from there to the views around it, before anything is made of the key. A key
// that is not passed on from here does nothing else, neither in the box nor as a shortcut of iPadOS. A sheet or an alert stands outside this view.
// VI: Bao quanh cả app: UIKit đưa mọi phím tới ô đang gõ, rồi tới các view bao quanh nó, trước khi phím có tác dụng gì. Phím không được chuyển tiếp từ
// VI: đây thì không làm gì nữa, cả trong ô lẫn như phím tắt của iPadOS. Bảng trượt và hộp thoại nằm ngoài view này.
class KeysView: ExpoView {
  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addGestureRecognizer(TouchWatch())
  }

  // With a keyboard in use this view holds the caret when no box does, so the shortcuts still come by here. VI: Khi dùng bàn phím rời, view này giữ con trỏ lúc
  // VI: không ô nào giữ, để phím tắt vẫn đi qua đây.
  override var canBecomeFirstResponder: Bool { FlowieKeysModule.hasKeyboard }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    FlowieKeysModule.current?.stands(self)
  }

  override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
    let rest = presses.filter { FlowieKeysModule.current?.began($0) != true }
    if !rest.isEmpty { super.pressesBegan(rest, with: event) }
  }

  override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
    let rest = presses.filter { FlowieKeysModule.current?.ended($0) != true }
    if !rest.isEmpty { super.pressesEnded(rest, with: event) }
  }

  override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
    let rest = presses.filter { FlowieKeysModule.current?.ended($0) != true }
    if !rest.isEmpty { super.pressesCancelled(rest, with: event) }
  }
}

// Sees where a touch begins and takes no part in it. VI: Thấy lúc một cú chạm bắt đầu và không can dự vào nó.
private class TouchWatch: UIGestureRecognizer {
  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    if let first = touches.first { FlowieKeysModule.current?.touched(at: first.timestamp * 1000) }
    state = .failed
  }
}

private typealias Box = UIView & UITextInput

private struct Key {
  let code: UIKeyboardHIDUsage
  let ctrl: Bool
  let alt: Bool
  let shift: Bool
  let command: Bool
  // As keys.ts calls it, or the character without Ctrl and Alt; empty for Shift and the like. VI: Theo cách gọi của keys.ts, hoặc ký tự khi không tính Ctrl và Alt; trống với Shift và tương tự.
  let name: String
  let isNamed: Bool
  // What the box would write without the input method. VI: Chữ mà ô nhập sẽ viết nếu không có bộ gõ.
  let text: String
  let at: Double

  // The right Option key writes signs, as AltGr does; the left one is Alt. VI: Phím Option phải dùng để viết ký hiệu, như AltGr; phím bên trái là Alt.
  init(_ key: UIKey, isRightAlt: Bool, at: Double) {
    code = key.keyCode
    ctrl = key.modifierFlags.contains(.control)
    alt = key.modifierFlags.contains(.alternate) && !isRightAlt
    shift = key.modifierFlags.contains(.shift)
    command = key.modifierFlags.contains(.command)
    self.at = at
    isNamed = FlowieKeysModule.names[code] != nil
    if let named = FlowieKeysModule.names[code] {
      name = named
      text = ""
      return
    }
    // iPadOS names keys that write nothing "UIKeyInput…". With Ctrl it gives the control character, which says which sign Shift made.
    // VI: iPadOS gọi các phím không viết gì là "UIKeyInput…". Khi có Ctrl, nó trả về ký tự điều khiển, cho biết Shift đã tạo ra ký hiệu nào.
    let isSilent = key.characters.isEmpty || key.characters.hasPrefix("UIKeyInput")
    text = isSilent || ctrl || command ? "" : key.characters
    if isSilent {
      name = ""
    } else if ctrl, let sign = key.characters.unicodeScalars.first, sign.value < 32 {
      name = String(UnicodeScalar(UInt8(sign.value) + 64)).lowercased()
    } else if ctrl || alt || command {
      // shortcut: a sign made with Shift is sent as the sign without it, as Alt , for Alt <; needs the layout's own table once someone misses it.
      // VI: shortcut: ký hiệu tạo bằng Shift được gửi như khi không có Shift, như Alt , thay cho Alt <; cần bảng của bộ phím khi có người thấy thiếu.
      name = shift ? key.charactersIgnoringModifiers.uppercased() : key.charactersIgnoringModifiers
    } else {
      name = key.characters
    }
  }

  var isHeld: Bool { ctrl || alt }
  var isErase: Bool { code == .keyboardDeleteOrBackspace }
  var isPlainErase: Bool { isErase && !isHeld && !command }
}

// The iOS side of `flowie-keys`: what it takes, holds back and tells is what FlowieKeysModule.kt does, and keyboard.ts speaks to both alike.
// Two things differ. iPadOS tells of a key before the letters typed ahead of it are in the box, so a key waits until they are (`behind`); and it does
// not repeat a key that is held down, so that is done here. Everything but `keyboard` runs on the main thread. Nothing is kept.
// VI: Phần iOS của `flowie-keys`: những gì nó lấy, giữ lại và báo đi giống FlowieKeysModule.kt, và keyboard.ts nói với cả hai như nhau.
// VI: Có hai điểm khác. iPadOS báo một phím trước khi các chữ gõ trước nó vào tới ô, nên phím phải chờ (`behind`); và nó không lặp phím đang giữ, nên
// VI: việc đó làm ở đây. Mọi thứ trừ `keyboard` chạy trên luồng chính. Không lưu gì.
public class FlowieKeysModule: Module {
  static weak var current: FlowieKeysModule?
  static var hasKeyboard: Bool { GCKeyboard.coalesced != nil }

  private var mode = ""
  private var shortcuts = false
  private weak var root: KeysView?
  private weak var box: Box?
  private var watches: [NSObjectProtocol] = []
  private var taken = Set<UIKeyboardHIDUsage>()
  private var isRightAlt = false
  private var held: [Key] = []
  private var moving = false
  private var moves = 0
  private var isShortcut = false
  private var turn = 0.0
  private var isBound = false
  // Letters handed to the box that are not in it yet, and whether a key waits for them. VI: Số chữ đã đưa cho ô mà chưa vào ô, và có phím nào đang chờ chúng không.
  private var behind = 0
  private var isWaiting = false
  private var waits = 0
  private var repeating: Timer?

  public func definition() -> ModuleDefinition {
    Name("FlowieKeys")
    Events("onKey", "onKeyboard", "onDropped")

    OnCreate {
      FlowieKeysModule.current = self
      self.watch()
    }
    OnDestroy {
      self.watches.forEach(NotificationCenter.default.removeObserver)
    }

    View(KeysView.self) {}

    // A keyboard here is always one joined to the device. VI: Bàn phím ở đây luôn là bàn phím được nối vào thiết bị.
    Function("keyboard") { FlowieKeysModule.hasKeyboard ? "apart" : "" }
    Function("leave") { DispatchQueue.main.async { self.leave() } }
    Function("settled") { (caret: String, tag: Int, of: Double) in DispatchQueue.main.async { self.settled(caret, tag, of) } }
    Function("closeSystemScreens") { DispatchQueue.main.async { Self.closeSystemScreens() } }
    AsyncFunction("empty") { () -> Bool in self.empty() }.runOnQueue(.main)
    Function("listen") { (nextMode: String, withShortcuts: Bool) in
      DispatchQueue.main.async {
        self.mode = nextMode
        self.shortcuts = withShortcuts
        self.stopRepeating()
      }
    }
  }

  private func watch() {
    func on(_ name: Notification.Name, _ act: @escaping (Notification) -> Void) {
      watches.append(NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main, using: act))
    }
    for name in [Notification.Name.GCKeyboardDidConnect, .GCKeyboardDidDisconnect] {
      // What `coalesced` says is right only a moment later. VI: `coalesced` chỉ đúng sau đó một chút.
      on(name) { [weak self] _ in DispatchQueue.main.async { self?.tell() } }
    }
    for name in [UITextField.textDidBeginEditingNotification, UITextView.textDidBeginEditingNotification] {
      on(name) { [weak self] in self?.entered($0.object as? Box) }
    }
    for name in [UITextField.textDidEndEditingNotification, UITextView.textDidEndEditingNotification] {
      on(name) { [weak self] in self?.wentOut($0.object as? Box) }
    }
    for name in [UITextField.textDidChangeNotification, UITextView.textDidChangeNotification] {
      on(name) { [weak self] _ in self?.wrote() }
    }
    // One joined or taken away while the app was in the back may have gone untold. VI: Bàn phím nối vào hoặc rút ra lúc app ở nền có thể đã không được báo.
    on(UIApplication.didBecomeActiveNotification) { [weak self] _ in self?.tell() }
    on(UIApplication.willResignActiveNotification) { [weak self] _ in
      self?.taken = []
      self?.isRightAlt = false
      self?.left()
    }
  }

  // Takes away what iOS shows over the app: the photo library, the camera, the share sheet, or a question of the app, which stands in a window of its
  // own. The app's own panels stay. The one who picked a photo hears that it was cancelled, or it could not be opened again.
  // VI: Đóng những gì iOS hiện trên app: thư viện ảnh, camera, bảng chia sẻ, hoặc hộp thoại hỏi của app, vốn nằm trong cửa sổ riêng. Các bảng của
  // VI: chính app vẫn ở lại. Nơi gọi chọn ảnh được báo là đã huỷ, nếu không thì không mở lại được nữa.
  private static func closeSystemScreens() {
    for window in UIApplication.shared.connectedScenes.flatMap({ ($0 as? UIWindowScene)?.windows ?? [] }) {
      var next = window.rootViewController?.presentedViewController
      while let shown = next, !(shown is PHPickerViewController || shown is UIImagePickerController || shown is UIActivityViewController || shown is UIAlertController) {
        next = shown.presentedViewController
      }
      guard let shown = next else { continue }
      shown.presentingViewController?.dismiss(animated: false) {
        if let library = shown as? PHPickerViewController { library.delegate?.picker(library, didFinishPicking: []) }
        if let camera = shown as? UIImagePickerController { camera.delegate?.imagePickerControllerDidCancel?(camera) }
        // Left there, the empty window of a question takes every touch. VI: Để lại thì cửa sổ trống của hộp thoại nhận hết cú chạm.
        if window.windowLevel > .alert { window.isHidden = true }
      }
    }
  }

  private func tell() {
    if !Self.hasKeyboard { root?.resignFirstResponder() }
    catchKeys()
    sendEvent("onKeyboard", ["kind": Self.hasKeyboard ? "apart" : ""])
  }

  fileprivate func stands(_ view: KeysView) {
    if view.window != nil { root = view } else if root === view { root = nil }
    catchKeys()
  }

  private func entered(_ next: Box?) {
    box = next
    behind = 0
    // iOS writes a dash for "--" and curly quotes for straight ones, which breaks a command. A box that is not corrected wants what was typed.
    // VI: iOS viết gạch dài thay cho "--" và nháy cong thay cho nháy thẳng, làm hỏng câu lệnh. Ô không sửa lỗi chính tả thì cần đúng những gì đã gõ.
    guard let traits = next as? (UIView & UITextInputTraits), traits.autocorrectionType == .no, traits.smartDashesType != .no else { return }
    if let field = traits as? UITextField {
      field.smartDashesType = .no
      field.smartQuotesType = .no
      field.smartInsertDeleteType = .no
    } else if let text = traits as? UITextView {
      text.smartDashesType = .no
      text.smartQuotesType = .no
      text.smartInsertDeleteType = .no
    }
    traits.reloadInputViews()
  }

  private func wentOut(_ last: Box?) {
    if box === last { box = nil }
    stopRepeating()
    catchKeys()
  }

  // A moment later, for the next box may be taking the caret right now. VI: Chậm một chút, vì ô kế tiếp có thể đang nhận con trỏ.
  private func catchKeys() {
    DispatchQueue.main.async {
      guard Self.hasKeyboard, self.box == nil, !self.isCovered, let root = self.root, let window = root.window, !Self.holdsCaret(window) else { return }
      root.becomeFirstResponder()
    }
  }

  private static func holdsCaret(_ view: UIView) -> Bool { view.isFirstResponder || view.subviews.contains(where: holdsCaret) }

  // A sheet, the lock or a picker is over the app. VI: Một bảng trượt, màn khoá hoặc màn chọn đang che app.
  private var isCovered: Bool { root?.window?.rootViewController?.presentedViewController != nil }

  // Whether the key goes no further. VI: Phím có dừng lại ở đây không.
  fileprivate func began(_ press: UIPress) -> Bool {
    guard let pressed = press.key else { return false }
    if pressed.keyCode == .keyboardRightAlt { isRightAlt = true }
    let key = Key(pressed, isRightAlt: isRightAlt, at: press.timestamp * 1000)
    // Ctrl, Shift, the globe and the like by themselves. VI: Riêng phím Ctrl, Shift, quả địa cầu và tương tự.
    if key.name.isEmpty { return false }
    // A box under a sheet still has the caret, and is not what is typed in. VI: Ô nhập dưới một bảng vẫn giữ con trỏ, nhưng không phải nơi đang gõ.
    if isCovered { return true }
    stopRepeating()
    if moving || !held.isEmpty {
      held.append(key)
    } else if !isOurs(key) {
      if writes(key) { behind += 1 }
      return false
    } else if behind > 0 {
      held.append(key)
      waitForLetters()
    } else {
      taken.insert(key.code)
      act(key)
    }
    taken.insert(key.code)
    return true
  }

  fileprivate func ended(_ press: UIPress) -> Bool {
    guard let code = press.key?.keyCode else { return false }
    if code == .keyboardRightAlt { isRightAlt = false }
    guard taken.remove(code) != nil else { return false }
    stopRepeating()
    return true
  }

  // A touch may choose another tile, as a shortcut does, and what is typed next waits for the caret all the same. React Native tells the app of the touch,
  // with the same time on it. VI: Một cú chạm có thể chọn ô khác, như phím tắt, và chữ gõ sau đó cũng chờ con trỏ như vậy. React Native báo cú chạm cho app, kèm
  // VI: cùng thời điểm đó.
  fileprivate func touched(at: Double) {
    guard shortcuts, Self.hasKeyboard else { return }
    if moving { drop(held.count) }
    isShortcut = true
    turn = at
    move()
  }

  private func left() {
    stopRepeating()
    waits += 1
    isWaiting = false
    behind = 0
    drop(held.count)
    moving = false
  }

  // Only a key that changes the box is waited for. VI: Chỉ chờ những phím làm ô nhập thay đổi.
  private func writes(_ key: Key) -> Bool {
    guard box != nil else { return false }
    return !key.text.isEmpty || (key.isErase && !isEmpty) || (key.name == "Enter" && box is UITextView)
  }

  private func wrote() {
    behind = max(0, behind - 1)
    if isWaiting { waitForLetters() }
  }

  // Until every letter handed over has come, or nothing has come for a while: an accent alone writes nothing. Counted in steps, since a busy app gets
  // its letters only after it is free again. VI: Tới khi mọi chữ đã đưa đi đều tới, hoặc một lúc không có gì tới: riêng một dấu thì không viết ra gì. Đếm theo
  // VI: từng bước, vì app đang bận chỉ nhận được chữ khi rảnh lại.
  private func waitForLetters() {
    isWaiting = true
    waits += 1
    wait(behind == 0 ? 1 : 5, of: waits)
  }

  private func wait(_ steps: Int, of: Int) {
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.04) {
      guard of == self.waits else { return }
      if steps > 1 { return self.wait(steps - 1, of: of) }
      self.behind = 0
      self.isWaiting = false
      self.release()
    }
  }

  private func release() {
    while !held.isEmpty, !moving, !isWaiting {
      let key = held.removeFirst()
      if isOurs(key) { act(key) } else { pass(key) }
    }
  }

  // What waited goes into the box without the input method, which only takes keys from iPadOS itself.
  // VI: Những gì đã chờ vào thẳng ô nhập, không qua bộ gõ, vì bộ gõ chỉ nhận phím từ chính iPadOS.
  private func pass(_ key: Key) {
    guard let box else { return }
    if key.isErase {
      box.deleteBackward()
    } else if key.name == "Enter" {
      if let field = box as? UITextField { _ = field.delegate?.textFieldShouldReturn?(field) } else { box.insertText("\n") }
    } else if !key.text.isEmpty {
      box.insertText(key.text)
    }
  }

  private func act(_ key: Key) {
    if let shortcut = shortcutOf(key) {
      isShortcut = true
      turn = key.at
      move()
      return sendEvent("onKey", ["shortcut": shortcut, "turn": turn])
    }
    guard let box else { return }
    if mode == "terminal", key.command, !key.isNamed {
      // Copy and paste, as Ctrl Shift C and V do; anything else done to the hidden words would be typed into the terminal.
      // VI: Chép và dán, như Ctrl Shift C và V; mọi thao tác khác lên phần chữ ẩn sẽ bị gõ vào terminal.
      if "cv".contains(key.name.lowercased()) { FlowiePress(box, ["key": key.name, "ctrl": true, "alt": false, "shift": true]) }
      return
    }
    FlowiePress(box, ["key": key.name, "ctrl": key.ctrl, "alt": key.alt, "shift": key.shift])
    if mode == "message" {
      isShortcut = false
      move()
    } else {
      startRepeating(key)
    }
  }

  // As fast as Android does it: twenty times a second, after 0.4 seconds. VI: Nhanh như Android: hai mươi lần mỗi giây, sau 0,4 giây.
  private func startRepeating(_ key: Key) {
    guard taken.contains(key.code) else { return }
    repeating = Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { [weak self] _ in
      guard let self else { return }
      guard let box = self.box, self.mode == "terminal", self.taken.contains(key.code), !self.moving, !self.isCovered else { return self.stopRepeating() }
      FlowiePress(box, ["key": key.name, "ctrl": key.ctrl, "alt": key.alt, "shift": key.shift])
    }
    repeating?.fireDate = Date(timeIntervalSinceNow: 0.4)
  }

  private func stopRepeating() {
    repeating?.invalidate()
    repeating = nil
  }

  // Where the caret is after what the app did, see `Caret` in keyboard.ts and `settled` in FlowieKeysModule.kt. A sheet that is coming ends the wait here,
  // for on iOS the window under it is never told. VI: Con trỏ ở đâu sau việc app vừa làm, xem `Caret` trong keyboard.ts và `settled` trong FlowieKeysModule.kt.
  // VI: Bảng sắp hiện thì kết thúc việc chờ ngay ở đây, vì trên iOS cửa sổ bên dưới không bao giờ được báo.
  private func settled(_ caret: String, _ tag: Int, _ of: Double) {
    // The two times are the same one, told by two ways that may round it. VI: Hai thời điểm này là một, được báo qua hai đường có thể làm tròn khác nhau.
    if !moving || (isShortcut && abs(of - turn) >= 1) { return }
    if caret == "covered" { return left() }
    if caret == "stays", isBound { return }
    isBound = caret != "stays"
    if (caret == "placed" || caret == "searching") && (tagOf(box) != tag || (caret == "placed" && mode.isEmpty)) {
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.016) { self.settled(caret, tag, of) }
      return
    }
    if caret == "left" {
      leave()
      dropLetters(isTold: false)
    }
    goOn()
  }

  private func goOn() {
    moving = false
    release()
  }

  private func leave() {
    if root?.becomeFirstResponder() != true { root?.window?.endEditing(true) }
  }

  // A shortcut pressed meanwhile still counts, and what follows it is meant for where it leads. VI: Phím tắt bấm trong lúc đó vẫn có hiệu lực, và chữ sau nó dành cho nơi nó dẫn tới.
  private func dropLetters(isTold: Bool) { drop(held.firstIndex { shortcutOf($0) != nil } ?? held.count, isTold: isTold) }

  // The first `count` of the keys that wait go nowhere, and the person is told if anything was typed with them.
  // VI: `count` phím đầu trong số đang chờ không đi đâu cả, và người dùng được báo nếu trong đó có chữ đã gõ.
  private func drop(_ count: Int, isTold: Bool = true) {
    let gone = held.prefix(count)
    held.removeFirst(count)
    if isTold, gone.contains(where: { shortcutOf($0) == nil }) { sendEvent("onDropped") }
  }

  private func move() {
    moving = true
    isBound = false
    moves += 1
    waitForApp(9, of: moves)
    let of = moves
    // An app that hangs for good must not gather letters without end. VI: App treo hẳn thì không được gom chữ mãi.
    DispatchQueue.main.asyncAfter(deadline: .now() + 120) { self.giveUp(of) }
  }

  // Counted in turns of the app's own thread and not by the clock, for that thread may stand still for long on a busy device; see `wait` in FlowieKeysModule.kt.
  // VI: Đếm theo số lượt luồng riêng của app được chạy, không theo đồng hồ, vì trên máy bận luồng đó có thể đứng lâu; xem `wait` trong FlowieKeysModule.kt.
  private func waitForApp(_ turns: Int, of: Int) {
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
      guard self.moving, of == self.moves else { return }
      guard turns > 0, let app = self.appContext else { return self.giveUp(of) }
      app.executeOnJavaScriptThread { DispatchQueue.main.async { self.waitForApp(turns - 1, of: of) } }
    }
  }

  private func giveUp(_ of: Int) {
    guard moving, of == moves else { return }
    if isShortcut {
      leave()
      dropLetters(isTold: true)
    }
    goOn()
  }

  private var isEmpty: Bool { box?.hasText != true }

  // Empties the box being typed in, here and not by the app's own drawing, which comes too late for the next letters. Answers whether there was anything;
  // if so the box tells of it as of any change. VI: Làm trống ô đang gõ, ở đây thay vì qua lần vẽ của app, vốn tới quá muộn với các chữ kế tiếp. Trả lời là ô có
  // VI: chữ hay không; nếu có thì ô báo như mọi thay đổi khác.
  private func empty() -> Bool {
    guard let box, box.hasText, let all = box.textRange(from: box.beginningOfDocument, to: box.endOfDocument) else { return false }
    box.unmarkText()
    box.replace(all, withText: "")
    return true
  }

  private func tagOf(_ inner: UIView?) -> Int {
    var view = inner
    while let one = view, one.tag == 0 { view = one.superview }
    return view?.tag ?? 0
  }

  private func shortcutOf(_ key: Key) -> String? {
    shortcuts && (key.command || (key.ctrl && (mode != "terminal" || key.shift))) ? Self.shortcutKeys[key.code] : nil
  }

  private func isOurs(_ key: Key) -> Bool {
    if shortcutOf(key) != nil { return true }
    // While a word is being put together the plain keys belong to the input method. VI: Khi một từ đang được ghép, các phím thường là của bộ gõ.
    if box?.markedTextRange != nil && !key.isHeld && !key.command { return false }
    switch mode {
    // The box deletes its own letter, and says so as any change. VI: Ô nhập tự xoá chữ của nó, và báo như mọi thay đổi khác.
    case "terminal": return key.isPlainErase ? isEmpty : key.isNamed || key.isHeld || key.command
    case "message": return key.name == "Enter" && !key.shift && !key.isHeld && !key.command
    default: return false
    }
  }

  // As keys.ts calls them. VI: Theo cách gọi của keys.ts.
  fileprivate static let names: [UIKeyboardHIDUsage: String] = [
    .keyboardUpArrow: "Up", .keyboardDownArrow: "Down", .keyboardLeftArrow: "Left", .keyboardRightArrow: "Right",
    .keyboardHome: "Home", .keyboardEnd: "End", .keyboardPageUp: "PgUp", .keyboardPageDown: "PgDn",
    .keyboardDeleteForward: "Delete", .keyboardDeleteOrBackspace: "Backspace", .keyboardTab: "Tab", .keyboardEscape: "Esc",
    .keyboardReturnOrEnter: "Enter", .keypadEnter: "Enter"
  ]
  private static let shortcutKeys: [UIKeyboardHIDUsage: String] = [
    .keyboardB: "list", .keyboardK: "find", .keyboardJ: "needs", .keyboard1: "1", .keyboard2: "2", .keyboard3: "3", .keyboard4: "4",
    .keyboardReturnOrEnter: "zoom", .keypadEnter: "zoom", .keyboardSlash: "keys"
  ]
}
