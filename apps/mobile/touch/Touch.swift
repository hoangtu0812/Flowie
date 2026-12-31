import XCTest

// Every way a person presses through a project's desk, with a picture of each screen (DTD-2403, throwaway).
final class Touch: XCTestCase {
  let app = XCUIApplication(bundleIdentifier: "app.flowie.mobile.beta")
  let folder = "/tmp/shots/"
  static var count = 0
  var part = ""
  let isPad = UIDevice.current.userInterfaceIdiom == .pad

  func say(_ words: String) { print("TOUCH \(part): \(words)") }
  func shot(_ name: String) {
    Self.count += 1
    try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: folder + String(format: "%03d-", Self.count) + part + "-" + name + ".png"))
  }
  func tree(_ name: String) { try? app.debugDescription.write(toFile: folder + part + "-" + name + ".txt", atomically: true, encoding: .utf8) }
  func all(_ format: String, _ words: String) -> XCUIElementQuery { app.descendants(matching: .any).matching(NSPredicate(format: "label \(format) %@", words)) }
  // The first on the screen itself: pages below stay in the tree.
  func seen(_ query: XCUIElementQuery) -> XCUIElement? { query.allElementsBoundByIndex.reversed().first { $0.exists && $0.isHittable } }
  @discardableResult func tap(_ words: String, _ format: String = "==", wait: Double = 8, scroll: Bool = false) -> Bool {
    let end = Date().addingTimeInterval(wait); var turns = 0
    repeat {
      if let it = seen(all(format, words)) { it.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap(); sleep(2); return true }
      if scroll && turns < 8 { app.swipeUp(velocity: .slow); turns += 1 }
      usleep(400_000)
    } while Date() < end || (scroll && turns < 8)
    say("NO '\(words)'"); shot("NO-" + String(words.prefix(16)).replacingOccurrences(of: "/", with: "_")); tree("no-" + String(words.prefix(16)).replacingOccurrences(of: "/", with: "_"))
    return false
  }
  func has(_ words: String, wait: Double = 8) -> Bool {
    let end = Date().addingTimeInterval(wait)
    repeat { if seen(all("CONTAINS", words)) != nil { return true }; usleep(400_000) } while Date() < end
    return false
  }
  func check(_ what: String, _ good: Bool) { say("\(good ? "ok" : "BAD") \(what)"); if !good { shot("BAD"); tree("bad-\(Self.count)") } }
  func branch() -> String { seen(all("BEGINSWITH", "Branch "))?.label ?? "none" }
  func turn(_ to: UIDeviceOrientation) { XCUIDevice.shared.orientation = to; sleep(3) }

  func start(_ name: String, theme: String = "phone", dark: Bool = false, size: String? = nil, vi: Bool = false, card: Bool = false) -> Bool {
    part = name; continueAfterFailure = true
    XCUIDevice.shared.appearance = dark ? .dark : .light
    app.launchArguments = ["-trialTheme", theme, "-trialLang", vi ? "vi" : "en", "-trialCard", card ? "1" : "0"] + (size.map { ["-UIPreferredContentSizeCategoryName", $0] } ?? [])
    app.launch()
    let there = all("CONTAINS", "Online").firstMatch.waitForExistence(timeout: 90) || all("CONTAINS", vi ? "Trực tuyến" : "Online").firstMatch.waitForExistence(timeout: 5)
    sleep(5)
    if !there { shot("offline"); tree("offline"); say("not online") }
    return there
  }
  func desk(_ name: String = "acme-web") -> Bool { tap(name, "==", scroll: true) }
  func write(_ words: String, send: String = "Send") {
    let boxes = app.textViews.allElementsBoundByIndex + app.textFields.allElementsBoundByIndex
    guard let box = boxes.last(where: { $0.isHittable }) else { say("NO box"); shot("NO-box"); tree("no-box"); return }
    box.tap(); sleep(1); box.typeText(words); sleep(1); shot("typed"); tap(send)
  }

  func test1home() {
    if isPad { turn(.landscapeLeft) }
    guard start("home", card: true) else { return }
    shot("card"); tree("card"); tap("Got it", wait: 3); shot("top")
    for n in 1...4 { app.swipeUp(); sleep(1); shot("down\(n)") }
    if tap("Projects", "BEGINSWITH", wait: 3) { shot("projects"); app.swipeUp(); sleep(1); shot("projects2") }
    if isPad { turn(.portrait); shot("portrait"); tap("Show the list", wait: 3); shot("portrait-list"); turn(.landscapeLeft) }
  }
  func test2project() {
    guard start("project") else { return }
    check("the page of the project opens", desk() && has("New chat")); shot("page"); tree("page")
    tap("fix/login", "CONTAINS"); shot("branch-long"); check("only that branch is listed", !has("Thanh toán bằng mã QR", wait: 1))
    if tap("changed", "CONTAINS", wait: 3) { sleep(2); shot("git"); check("the Git page of the branch", has("back.ts")); tap("Back", "BEGINSWITH") }
    tap("Every branch"); app.swipeUp(); sleep(1); shot("end")
    if tap("finished chat", "CONTAINS") { sleep(1); app.swipeUp(); shot("finished"); check("the old chats are there", has("Nâng typescript-eslint")) }
    tap("More for", "BEGINSWITH"); shot("more")
    guard isPad else { return }
    turn(.portrait); guard start("project-portrait") else { return }
    tap("Show the list", wait: 3); shot("list"); if desk() { shot("page"); tap("fix/login", "CONTAINS"); shot("branch-long") }
    if tap("Thanh toán bằng mã QR", "CONTAINS", wait: 3) || (tap("Every branch", wait: 3) && tap("Thanh toán bằng mã QR", "CONTAINS", scroll: true)) { shot("chat") }
    turn(.landscapeLeft)
  }
  func test3newMain() {
    guard start("new-main"), desk(), tap("New chat") else { return }
    sleep(2); shot("page"); tree("page"); check("says where it works", has("Works right in the main folder"))
    write("Doi mau nut thanh toan"); sleep(6); shot("sent"); check("the chat is on main: \(branch())", branch().contains("main")); check("the agent answered", has("Echo"))
    if !isPad { tap("Back", "BEGINSWITH"); shot("back"); check("back on the project", has("New chat")) }
  }
  func test4newOwn() {
    guard start("new-own"), desk(), tap("New chat") else { return }
    sleep(2); tap("acme-api", "=="); shot("repo"); tap("Own branch"); shot("own"); check("says a branch is made", has("Flowie makes a branch"))
    write("Ghi log moi lan goi cham"); shot("making"); sleep(12); shot("sent"); check("the chat is on a branch of its own: \(branch())", branch().contains("ghi-log"))
    check("the agent answered", has("Echo")); tree("sent")
  }
  func test5move() {
    guard start("move"), desk(), tap("Thanh toán bằng mã QR", "CONTAINS", scroll: true) else { return }
    sleep(3); shot("chat"); say(branch()); tap("Branch ", "BEGINSWITH"); sleep(3); shot("sheet"); tree("sheet"); app.swipeUp(); sleep(1); shot("sheet-end")
    app.swipeDown(velocity: .slow); sleep(1)
    if !has("Move this chat to", wait: 2) { tap("Branch ", "BEGINSWITH"); sleep(2) }
    tap("main", "BEGINSWITH"); sleep(3); shot("files"); tree("files"); app.swipeUp(velocity: .slow); sleep(1); shot("files-end"); check("a file with secrets is only counted", has("may hold secrets", wait: 2) && !has(".env.local", wait: 1))
    tap("Move"); sleep(4); shot("moved"); check("now on main: \(branch())", branch().contains("main"))
    check("says so", has("now works on", wait: 2)); tap("Undo", wait: 3); sleep(5); shot("undone"); check("back on its branch: \(branch())", branch().contains("thanh-toan-qr"))
    // Then to a branch that is made for it.
    tap("Branch ", "BEGINSWITH"); sleep(3)
    for _ in 1...3 where !has("Name of the new branch", wait: 1) { app.swipeUp() }
    shot("new-name"); tap("Move"); sleep(2); shot("new-files"); tap("Commit the chosen files", "BEGINSWITH"); shot("new-commit"); tap("Move"); sleep(12); shot("new-moved"); check("on the new branch: \(branch())", branch().contains("thanh-toan-bang"))
  }
  func test6beside() {
    guard start("beside"), desk(), tap("Kiểm lại cookie phiên", "CONTAINS", scroll: true) else { return }
    sleep(4); shot("strip"); tree("strip"); check("the other agent is named", has("Both agents changed") || has("also at work on"))
    tap("Move this chat to its own branch"); sleep(3); shot("asks"); tap("Cancel", wait: 3)
  }
  func test7gone() {
    guard start("gone"), desk(), tap("Báo cáo tháng cũ", "CONTAINS", scroll: true) else { return }
    sleep(4); shot("strip"); tree("strip"); check("it can be read, and says what is wrong", has("The worktree of this chat is gone"))
    tap("Bring the branch back"); sleep(8); shot("back"); check("the folder is back: \(branch())", branch().contains("old-report")); check("the strip is gone", !has("The worktree of this chat is gone", wait: 1))
  }
  func test8links() {
    guard start("links"), desk(), tap("Chỗ nào làm mất trang?", "CONTAINS", scroll: true) else { return }
    sleep(4); shot("chat"); tree("chat")
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    let links: [(String, String, String)] = [("src/server/routes/sign-in.ts:12", "==", "step"), ("src/server/routes/sign-in.ts:40:3", "==", "step"), ("bước đăng nhập", "==", "step"), ("/acme-web/src/server/routes/sign-in.ts:5", "ENDSWITH", "step"),
        ("main.ts:7", "ENDSWITH", ""), ("src/server/none.ts:4", "==", ""), ("config/secrets.json", "==", ""), ("http://localhost:3000/login", "==", "lives on the computer"), ("tài liệu", "==", "example.com/other"), ("https://example.com/docs", "==", "")]
    for (words, format, expect) in links {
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
      if !has("Chỗ mất trang nằm", wait: 1) { tap("Back", "BEGINSWITH", wait: 3) }
    }
    for words in ["a/b", "npm run build", "24/7"] { check("no link: " + words, app.links.matching(NSPredicate(format: "label == %@", words)).count == 0) }
    if let words = seen(all("CONTAINS", "Chỗ mất trang nằm")) { words.press(forDuration: 1); sleep(1); shot("held") }
  }
  func test9looks() {
    let looks: [(String, String, Bool, String, Bool)] = [("dark", "phone", true, "UICTContentSizeCategoryL", false), ("big", "phone", false, "UICTContentSizeCategoryXXXL", false), ("biggest-vi", "phone", true, "UICTContentSizeCategoryAccessibilityL", true), ("desk", "desk", false, "UICTContentSizeCategoryL", false)]
    for (name, theme, dark, size, vi) in looks {
      let ways: [String] = isPad ? ["landscape", "portrait"] : (name == "dark" ? ["portrait", "landscape"] : ["portrait"])
      for way in ways {
        turn(way == "portrait" ? .portrait : .landscapeLeft)
        guard start("look-\(name)-\(way)", theme: theme, dark: dark, size: size, vi: vi) else { continue }
        if isPad && way == "portrait" { tap(vi ? "Hiện danh sách" : "Show the list", wait: 3) }
        shot("home"); guard desk() else { continue }
        shot("project"); if tap(vi ? "Chat mới" : "New chat") { sleep(2); shot("new"); tap(vi ? "Nhánh riêng" : "Own branch", wait: 4); shot("new-own"); tap(vi ? "Quay lại" : "Back", "BEGINSWITH", wait: 4) }
        guard tap("Kiểm lại cookie phiên", "CONTAINS", scroll: true) else { continue }
        sleep(3); shot("chat"); tap(vi ? "Nhánh " : "Branch ", "BEGINSWITH"); sleep(3); shot("sheet")
      }
    }
    turn(.portrait); print("TOUCH all done")
  }
}
