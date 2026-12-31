import XCTest

// Every way a person presses through a project's desk, with a picture of each screen (DTD-2403, throwaway).
final class Touch: XCTestCase {
  let app = XCUIApplication(bundleIdentifier: "app.flowie.mobile.beta")
  let folder = "/tmp/shots/"
  static var count = 0
  var part = ""
  let isPad = UIDevice.current.userInterfaceIdiom == .pad

  func say(_ words: String) { print("TOUCH \(part): \(words)") }
  // Only letters, digits and dashes: the pictures of the first run were lost to a colon.
  func plain(_ name: String) -> String { String(name.unicodeScalars.map { $0.isASCII && CharacterSet.alphanumerics.contains($0) ? Character($0) : "-" }) }
  func shot(_ name: String) {
    Self.count += 1
    let file = String(format: "%03d-", Self.count) + plain(part + "-" + name) + ".jpg"
    try? XCUIScreen.main.screenshot().image.jpegData(compressionQuality: 0.75)?.write(to: URL(fileURLWithPath: folder + file))
  }
  // What is on the screen, in the log too.
  func tree(_ name: String, log: Bool = false) {
    let text = app.debugDescription
    try? text.write(toFile: folder + plain(part + "-" + name) + ".txt", atomically: true, encoding: .utf8)
    guard log else { return }
    let lines = text.components(separatedBy: "\n").filter { $0.contains("label: '") }.map { $0.trimmingCharacters(in: .whitespaces) }
    for line in lines.prefix(70) { print("TREE \(part): " + String(line.prefix(170))) }
  }
  func all(_ format: String, _ words: String) -> XCUIElementQuery { app.descendants(matching: .any).matching(NSPredicate(format: "label \(format) %@", words)) }
  func inside(_ it: XCUIElement) -> Bool { let f = it.frame; return f.width > 1 && f.height > 1 && app.frame.contains(CGPoint(x: f.midX, y: f.midY)) }
  // Pages below stay in the tree, so what can be pressed is asked. `first`: the one at the top, or on a tablet the one furthest left.
  func seen(_ query: XCUIElementQuery, first: Bool = false) -> XCUIElement? {
    let there = query.allElementsBoundByIndex.filter { $0.exists && inside($0) && $0.isHittable }
    return first ? there.min { ($0.frame.minX + $0.frame.minY * (isPad ? 0.01 : 1)) < ($1.frame.minX + $1.frame.minY * (isPad ? 0.01 : 1)) } : there.last
  }
  func center(_ it: XCUIElement) { it.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap(); sleep(2) }
  func drag(_ from: CGVector, _ to: CGVector) { app.coordinate(withNormalizedOffset: from).press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: to)); sleep(1) }
  // The list of a tablet lies at the left; a drag in the middle would move the tiles.
  func down() { let x = isPad ? 0.14 : 0.5; drag(CGVector(dx: x, dy: 0.72), CGVector(dx: x, dy: 0.36)) }
  func up() { let x = isPad ? 0.14 : 0.5; drag(CGVector(dx: x, dy: 0.36), CGVector(dx: x, dy: 0.80)) }
  @discardableResult func tap(_ words: String, _ format: String = "==", wait: Double = 8, scroll: Bool = false, first: Bool = false) -> Bool {
    let end = Date().addingTimeInterval(wait); var turns = 0
    repeat {
      if let it = seen(all(format, words), first: first) { center(it); return true }
      if scroll && turns < 9 { down(); turns += 1 } else { usleep(400_000) }
    } while Date() < end || (scroll && turns < 9)
    if let it = seen(all(format, words), first: first) { center(it); return true }
    say("NO '\(words)', \(all(format, words).count) in the tree"); shot("NO-" + words.prefix(16)); tree("no-" + words.prefix(16), log: true)
    return false
  }
  func has(_ words: String, wait: Double = 8) -> Bool {
    let end = Date().addingTimeInterval(wait)
    repeat { if seen(all("CONTAINS", words)) != nil { return true }; usleep(400_000) } while Date() < end
    return false
  }
  @discardableResult func check(_ what: String, _ good: Bool) -> Bool { say("\(good ? "ok" : "BAD") \(what)"); if !good { shot("BAD"); tree("bad-\(Self.count)", log: true) }; return good }
  func branch() -> String { seen(all("BEGINSWITH", "Branch "))?.label ?? "none" }
  func turn(_ to: UIDeviceOrientation) { XCUIDevice.shared.orientation = to; sleep(3) }
  // A chip of the row of branches, which may lie beyond the edge of that row.
  func chip(_ name: String) -> Bool {
    for _ in 1...9 {
      if let it = seen(all("==", name)) { center(it); return true }
      guard let row = seen(all("==", "Every branch")) ?? app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'acme-'")).allElementsBoundByIndex.first(where: { inside($0) && $0.frame.height < 50 }) else { break }
      let y = row.frame.midY / app.frame.height; let wide = isPad ? 0.24 : 0.85
      drag(CGVector(dx: wide, dy: y), CGVector(dx: 0.06, dy: y))
    }
    say("NO chip '\(name)'"); shot("NO-chip"); tree("no-chip", log: true); return false
  }

  func start(_ name: String, theme: String = "phone", dark: Bool = false, size: String? = nil, vi: Bool = false, card: Bool = false, portrait: Bool = false) -> Bool {
    part = name; continueAfterFailure = true
    turn(portrait || !(isPad || name.hasSuffix("landscape")) ? .portrait : .landscapeLeft)
    XCUIDevice.shared.appearance = dark ? .dark : .light
    app.launchArguments = ["-trialTheme", theme, "-trialLang", vi ? "vi" : "en", "-trialCard", card ? "1" : "0"] + (size.map { ["-UIPreferredContentSizeCategoryName", $0] } ?? [])
    app.launch()
    // The name of a project is there once the computer has answered, in any language and with the list put away.
    var there = false
    for _ in 1...45 { if all("CONTAINS", "acme-web").firstMatch.exists { there = true; break }; sleep(2) }
    sleep(4)
    if isPad && portrait { tap(vi ? "Hiện danh sách" : "Show the list", wait: 4) }
    if !there { shot("offline"); tree("offline", log: true); say("not online") }
    return there
  }
  // To the page of a project: by its name in the list, and on a tablet by its name over the tiles if that does nothing.
  func desk(_ words: String = "New chat") -> Bool {
    guard tap("acme-web", "==", scroll: true, first: true) else { return false }
    if has(words, wait: 6) { return true }
    say("BAD the name in the list did not open the page"); shot("BAD-desk"); tree("bad-desk", log: true)
    if let bit = seen(all("==", "acme-web")) { center(bit); shot("desk-by-bar") }
    let there = has(words, wait: 4); say("by the bar over the tiles: \(there)"); return there
  }
  func write(_ words: String, send: String = "Send") {
    let boxes = app.textViews.allElementsBoundByIndex + app.textFields.allElementsBoundByIndex
    guard let box = boxes.last(where: { inside($0) && $0.isHittable }) else { say("NO box"); shot("NO-box"); tree("no-box", log: true); return }
    box.tap(); sleep(1); box.typeText(words); sleep(1); shot("typed"); tap(send)
  }

  func test1home() {
    guard start("home", card: true) else { return }
    shot("card"); tree("card", log: true); tap("Got it", wait: 3); shot("top")
    for n in 1...4 { down(); shot("down\(n)") }
    if tap("Projects", "BEGINSWITH", wait: 3) { shot("projects"); down(); shot("projects2") }
    guard isPad, start("home-portrait", portrait: true) else { return }
    shot("list"); down(); shot("list-down"); tap("Hide the list", wait: 3); shot("tiles")
  }
  func test2project() {
    for portrait in isPad ? [false, true] : [true] {
      guard start(portrait && isPad ? "project-portrait" : "project", portrait: portrait) else { continue }
      guard check("the page of the project opens", desk()) else { continue }
      shot("page"); tree("page", log: true)
      if chip("acme-web · fix/login-redirect-loses-the-page-after-single-sign-on-with-azure-and-a-second-tenant") {
        shot("branch-long"); check("still on the page, only that branch", has("New chat", wait: 1) && !has("Thanh toán bằng mã QR", wait: 1) && has("Viết lại bước quay về", wait: 1))
        if tap("changed", "CONTAINS", wait: 4, first: true) { sleep(2); shot("git"); check("the Git page of the branch", has("back.ts")); tap("Back", "BEGINSWITH", first: true); shot("git-back") }
        if tap("New chat", wait: 4) { sleep(2); shot("new-here"); check("the branch is offered", has("Works on the branch")); tap("Back", "BEGINSWITH", first: false) }
        tap("Every branch", wait: 4)
      }
      if tap("finished chat", "CONTAINS", scroll: true) { down(); shot("finished"); check("the old chats are there", has("Nâng typescript-eslint")) }
      tap("More for acme-web", "BEGINSWITH"); shot("more")
    }
  }
  func test3newMain() {
    guard start("new-main"), desk(), tap("New chat") else { return }
    sleep(2); shot("page"); tree("page", log: true); check("says where it works", has("Works right in the main folder"))
    write("Doi mau nut thanh toan"); sleep(6); shot("sent"); check("the chat is on main: \(branch())", branch().contains("main")); check("the agent answered", has("Echo"))
    if !isPad { tap("Back", "BEGINSWITH"); shot("back"); check("back on the project", has("New chat")) }
  }
  func test4newOwn() {
    guard start("new-own"), desk(), tap("New chat") else { return }
    sleep(2); tap("acme-api", "=="); shot("repo"); tap("Own branch"); shot("own"); check("says a branch is made", has("Flowie makes a branch"))
    write("Ghi log moi lan goi cham"); shot("making"); sleep(14); shot("sent"); check("the chat is on a branch of its own: \(branch())", branch().contains("ghi-log"))
    check("the agent answered", has("Echo"))
  }
  func test5move() {
    guard start("move"), desk(), tap("Thanh toán bằng mã QR", "CONTAINS", scroll: true) else { return }
    sleep(3); shot("chat"); say(branch()); tap("Branch ", "BEGINSWITH"); sleep(3); shot("sheet"); tree("sheet", log: true)
    // The first `main` is that of the same repository; further down is one of another.
    let same = all("BEGINSWITH", "main").allElementsBoundByIndex.filter { inside($0) && $0.isHittable }.min { $0.frame.minY < $1.frame.minY }
    if let same { center(same) } else { tap("main", "BEGINSWITH") }
    sleep(3); shot("files"); tree("files", log: true); app.swipeUp(velocity: .slow); sleep(1); shot("files-end")
    check("a file with secrets is only counted", has("may hold secrets", wait: 2) && !has(".env.local", wait: 1))
    tap("Move"); sleep(4); shot("moved"); check("now on main of acme-web: \(branch())", branch().contains("acme-web · main"))
    check("says so", has("now works on", wait: 2)); tap("Undo", wait: 4); sleep(5); shot("undone"); check("back on its branch: \(branch())", branch().contains("thanh-toan-qr"))
    // Then to a branch that is made for it, with a commit first.
    tap("Branch ", "BEGINSWITH"); sleep(3)
    for _ in 1...4 where !has("A new branch, from where", wait: 1) { app.swipeUp(velocity: .slow); sleep(1) }
    app.swipeUp(velocity: .slow); sleep(1); shot("new-name"); tap("Move"); sleep(3); shot("new-files"); tap("Commit the chosen files", "BEGINSWITH"); shot("new-commit"); tap("Move"); sleep(15); shot("new-moved")
    check("on the new branch: \(branch())", branch().contains("thanh-toan-bang"))
  }
  func test6beside() {
    guard start("beside"), desk(), tap("Kiểm lại cookie phiên", "CONTAINS", scroll: true) else { return }
    sleep(4); shot("strip"); check("the other agent is named", has("Both agents changed") || has("also at work on"))
    tap("Move this chat to its own branch"); sleep(3); shot("asks"); tap("Cancel", wait: 3)
  }
  func test7gone() {
    guard start("gone"), desk() else { return }
    if !tap("Báo cáo tháng cũ", "CONTAINS", scroll: true) {
      // Is it folded with the finished ones, or under its branch only?
      if tap("finished chat", "CONTAINS", wait: 3) { down(); shot("finished") }
      if !tap("Báo cáo tháng cũ", "CONTAINS", wait: 2) { for _ in 1...9 { up() }; if chip("acme-web · folder gone") { shot("its-branch") }; guard tap("Báo cáo tháng cũ", "CONTAINS", wait: 3) else { return } }
      say("found another way")
    }
    sleep(4); shot("strip"); check("it can be read, and says what is wrong", has("The worktree of this chat is gone"))
    tap("Bring the branch back"); sleep(8); shot("back"); check("the folder is back: \(branch())", branch().contains("old-report")); check("the strip is gone", !has("The worktree of this chat is gone", wait: 1))
  }
  func test8links() {
    guard start("links"), desk(), tap("Chỗ nào làm mất trang?", "CONTAINS", scroll: true) else { return }
    sleep(4); shot("chat")
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    let links: [(String, String, String)] = [("src/server/routes/sign-in.ts:12", "==", "step"), ("src/server/routes/sign-in.ts:40:3", "==", "step"), ("bước đăng nhập", "==", "step"), ("/acme-web/src/server/routes/sign-in.ts:5", "ENDSWITH", "step"),
        ("main.ts:7", "ENDSWITH", ""), ("src/server/none.ts:4", "==", ""), ("config/secrets.json", "==", ""), ("http://localhost:3000/login", "==", "lives on the computer"), ("tài liệu", "==", "example.com/other"), ("https://example.com/docs", "==", "")]
    for (words, format, expect) in links {
      if !has("Chỗ mất trang nằm", wait: 4) { say("  the chat again"); guard start("links"), desk(), tap("Chỗ nào làm mất trang?", "CONTAINS", scroll: true) else { return }; sleep(4) }
      // VoiceOver needs the link itself; a finger needs only its place, the first words of its line.
      let own = seen(all(format, words)); let line = seen(all("BEGINSWITH", words)) ?? seen(all("CONTAINS", words))
      say("\(words): a link of its own \(own != nil && own!.elementType == .link), line \(line != nil)")
      guard let at = own ?? line else { shot("NO-link"); continue }
      at.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 30, dy: 11)).tap(); sleep(3)
      let left = safari.state == .runningForeground
      shot(String(words.suffix(14)).replacingOccurrences(of: "/", with: "_"))
      let result = expect.isEmpty ? "see picture" : (has(expect, wait: 3) ? "ok shows " : "BAD no ") + expect
      say("  " + (left ? "opened the browser, " : "stayed, ") + result)
      if left { app.activate(); sleep(2) }
      for button in ["Close", "Cancel", "OK"] where app.alerts.buttons[button].exists { app.alerts.buttons[button].tap(); sleep(1); break }
      if !has("Chỗ mất trang nằm", wait: 3) { tap("Back", "BEGINSWITH", wait: 3) }
    }
    for words in ["a/b", "npm run build", "24/7"] { check("no link: " + words, app.links.matching(NSPredicate(format: "label == %@", words)).count == 0) }
    if let words = seen(all("CONTAINS", "Chỗ mất trang nằm")) { words.press(forDuration: 1); sleep(1); shot("held") }
  }
  func test9looks() {
    let looks: [(String, String, Bool, String, Bool)] = [("dark", "phone", true, "UICTContentSizeCategoryL", false), ("big", "phone", false, "UICTContentSizeCategoryXXXL", false), ("biggest-vi", "phone", true, "UICTContentSizeCategoryAccessibilityL", true), ("desk", "desk", false, "UICTContentSizeCategoryL", false)]
    for (name, theme, dark, size, vi) in looks {
      let ways: [String] = isPad ? ["landscape", "portrait"] : (name == "dark" ? ["portrait", "landscape"] : ["portrait"])
      for way in ways {
        guard start("look-\(name)-\(way)", theme: theme, dark: dark, size: size, vi: vi, portrait: way == "portrait") else { continue }
        shot("home"); guard desk(vi ? "Chat mới" : "New chat") else { continue }
        shot("project"); if tap(vi ? "Chat mới" : "New chat") { sleep(2); shot("new"); tap(vi ? "Nhánh riêng" : "Own branch", wait: 4); shot("new-own"); tap(vi ? "Quay lại" : "Back", "BEGINSWITH", wait: 4) }
        guard tap("Kiểm lại cookie phiên", "CONTAINS", scroll: true) else { continue }
        sleep(3); shot("chat"); tap(vi ? "Nhánh " : "Branch ", "BEGINSWITH"); sleep(3); shot("sheet")
      }
    }
    turn(.portrait); print("TOUCH all done")
  }
}
