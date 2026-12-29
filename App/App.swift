import GameController
import UIKit

let started = ProcessInfo.processInfo.systemUptime
let logFile = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("log.txt")
func say(_ words: String) {
  let line = String(format: "%.3f ", ProcessInfo.processInfo.systemUptime - started) + words + "\n"
  if let handle = try? FileHandle(forWritingTo: logFile) {
    handle.seekToEndOfFile()
    handle.write(line.data(using: .utf8)!)
    try? handle.close()
  } else { try? line.data(using: .utf8)!.write(to: logFile) }
}
let mode = ProcessInfo.processInfo.arguments.first { $0.hasPrefix("mode=") }?.dropFirst(5) ?? "watch"

func shown(_ words: String) -> String { words.unicodeScalars.map { $0.value < 33 || $0.value > 126 ? "<\(String($0.value, radix: 16))>" : String($0) }.joined() }

class Keys: UIView {
  override var canBecomeFirstResponder: Bool { true }
  func isOurs(_ key: UIKey) -> Bool {
    let named: [UIKeyboardHIDUsage] = [.keyboardUpArrow, .keyboardDownArrow, .keyboardLeftArrow, .keyboardRightArrow, .keyboardHome, .keyboardEnd, .keyboardPageUp, .keyboardPageDown, .keyboardDeleteForward, .keyboardTab, .keyboardEscape, .keyboardReturnOrEnter]
    return named.contains(key.keyCode) || !key.modifierFlags.isDisjoint(with: [.control, .alternate, .command])
  }
  func log(_ what: String, _ presses: Set<UIPress>) -> Bool {
    var ours = false
    for press in presses {
      guard let key = press.key else { continue }
      ours = ours || isOurs(key)
      say("\(what) code=\(key.keyCode.rawValue) chars=\(shown(key.characters)) plain=\(shown(key.charactersIgnoringModifiers)) flags=\(key.modifierFlags.rawValue >> 16) ours=\(isOurs(key)) by=\(press.responder.map { String(describing: type(of: $0)) } ?? "-")")
    }
    return ours
  }
  override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
    let ours = log("began", presses)
    if mode == "take" && ours { return }
    if mode == "all" { return }
    super.pressesBegan(presses, with: event)
  }
  override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
    _ = log("ended", presses)
    super.pressesEnded(presses, with: event)
  }
  override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
    _ = log("cancelled", presses)
    super.pressesCancelled(presses, with: event)
  }
  override var keyCommands: [UIKeyCommand]? {
    guard mode == "commands" else { return nil }
    var all: [UIKeyCommand] = []
    func add(_ input: String, _ flags: UIKeyModifierFlags) {
      let one = UIKeyCommand(input: input, modifierFlags: flags, action: #selector(heard(_:)))
      one.wantsPriorityOverSystemBehavior = true
      all.append(one)
    }
    for input in [UIKeyCommand.inputUpArrow, UIKeyCommand.inputDownArrow, UIKeyCommand.inputLeftArrow, UIKeyCommand.inputEscape, "\t", "\r", UIKeyCommand.inputDelete, UIKeyCommand.inputHome] { add(input, []) }
    for input in ["c", "a", "k", "["] { add(input, .control) }
    for input in ["c", "v", "k", "a", "1", "/", "\r"] { add(input, .command) }
    add("b", .alternate)
    return all
  }
  @objc func heard(_ command: UIKeyCommand) { say("command \(shown(command.input ?? "")) flags=\(command.modifierFlags.rawValue >> 16)") }
}

class Root: UIViewController, UITextFieldDelegate, UITextViewDelegate {
  let field = UITextField(), text = UITextView(), keys = Keys()
  override func loadView() { view = keys }
  override func viewDidLoad() {
    view.backgroundColor = .white
    field.accessibilityIdentifier = "field"
    text.accessibilityIdentifier = "text"
    field.borderStyle = .roundedRect
    field.autocorrectionType = mode == "auto" ? .yes : .no
    text.autocorrectionType = mode == "auto" ? .default : .no
    field.autocapitalizationType = .none
    if mode == "take" { field.smartDashesType = .no; field.smartQuotesType = .no }
    if mode == "noinput" { field.inputView = UIView() }
    text.backgroundColor = .lightGray
    field.delegate = self
    text.delegate = self
    field.addTarget(self, action: #selector(changed), for: .editingChanged)
    field.frame = CGRect(x: 40, y: 80, width: 300, height: 44)
    text.frame = CGRect(x: 40, y: 160, width: 300, height: 120)
    let none = UIButton(frame: CGRect(x: 40, y: 320, width: 200, height: 44))
    none.setTitle("none", for: .normal)
    none.setTitleColor(.black, for: .normal)
    none.addTarget(self, action: #selector(nobody), for: .touchUpInside)
    [field, text, none].forEach(view.addSubview)
    for name in [UITextField.textDidBeginEditingNotification, UITextField.textDidEndEditingNotification, UITextView.textDidBeginEditingNotification, UITextView.textDidEndEditingNotification, .GCKeyboardDidConnect, .GCKeyboardDidDisconnect] {
      NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) { note in
        say("note \(note.name.rawValue) keyboard=\(GCKeyboard.coalesced != nil) mode=\((note.object as? UIResponder)?.textInputMode?.primaryLanguage ?? "-")")
        DispatchQueue.main.async { say("then keyboard=\(GCKeyboard.coalesced != nil)") }
        if mode == "late", let box = note.object as? UITextField, box.isEditing, box.smartDashesType != .no { box.smartDashesType = .no; box.smartQuotesType = .no; box.reloadInputViews() }
      }
    }
  }
  override func viewDidAppear(_ animated: Bool) {
    say("mode=\(mode) keyboard=\(GCKeyboard.coalesced != nil) inputs=\(UITextInputMode.activeInputModes.map { $0.primaryLanguage ?? "?" })")
    if mode == "self" { selfTest() }
    if mode != "self" { let to = ProcessInfo.processInfo.arguments; if to.contains("box=text") { text.becomeFirstResponder() } else if to.contains("box=none") { nobody() } else { field.becomeFirstResponder() } }
  }
  @objc func nobody() { view.becomeFirstResponder(); say("nobody, keys first=\(view.isFirstResponder)") }
  @objc func changed() {
    say("field=\(shown(field.text ?? "")) lang=\(field.textInputMode?.primaryLanguage ?? "-") marked=\(field.markedTextRange != nil)")
    // A busy app: what is typed meanwhile piles up.
    if mode == "typebusy", field.text?.hasSuffix("a") == true { Thread.sleep(forTimeInterval: 2); say("awake") }
  }
  func textViewDidChange(_ textView: UITextView) { say("text=\(shown(textView.text)) marked=\(textView.markedTextRange != nil)") }
  func textFieldShouldReturn(_ textField: UITextField) -> Bool { say("field return"); return false }
  func selfTest() {
    field.becomeFirstResponder()
    say("field.insertText"); field.insertText("ab")
    say("field.deleteBackward"); field.deleteBackward()
    say("field.replace"); field.replace(field.textRange(from: field.beginningOfDocument, to: field.endOfDocument)!, withText: "")
    say("field.text="); field.text = "x"; field.text = ""
    text.becomeFirstResponder()
    say("text.insertText"); text.insertText("ab")
    say("text.deleteBackward"); text.deleteBackward()
    say("text.replace"); text.replace(text.textRange(from: text.beginningOfDocument, to: text.endOfDocument)!, withText: "")
    say("text.text="); text.text = "x"; text.text = ""
    view.becomeFirstResponder()
    say("keys first=\(view.isFirstResponder)")
  }
}

@main class Delegate: UIResponder, UIApplicationDelegate {
  var window: UIWindow?
  func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
    window = UIWindow(frame: UIScreen.main.bounds)
    window!.rootViewController = Root()
    window!.makeKeyAndVisible()
    return true
  }
}
