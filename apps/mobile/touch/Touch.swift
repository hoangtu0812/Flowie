import XCTest

final class Touch: XCTestCase {
  let app = XCUIApplication(bundleIdentifier: "app.flowie.mobile.beta")
  let folder = "/tmp/shots/"
  var count = 0

  func say(_ words: String) {
    print("TOUCH " + words)
    let line = (words + "\n").data(using: .utf8)!
    if let file = FileHandle(forWritingAtPath: folder + "result.txt") { file.seekToEndOfFile(); file.write(line); file.closeFile() }
    else { FileManager.default.createFile(atPath: folder + "result.txt", contents: line) }
  }
  func shot(_ name: String) {
    count += 1
    try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: folder + String(format: "%02d-", count) + name + ".png"))
  }
  func tree(_ name: String) { try? app.debugDescription.write(toFile: folder + name + ".txt", atomically: true, encoding: .utf8) }
  func one(_ words: String) -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", words)).firstMatch }
  @discardableResult func tap(_ words: String, wait: Double = 8) -> Bool {
    let it = one(words)
    guard it.waitForExistence(timeout: wait) else { say("  no '\(words)'"); return false }
    guard it.exists else { return false }
    it.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    return true
  }
  // The library of the system, by its own search or the cells in it.
  var library: Bool { app.navigationBars["Photos"].exists || app.buttons["Collections"].exists || app.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo,'")).firstMatch.exists }
  let plus = "Add images or a saved message"

  func start() -> Bool {
    app.launch()
    let online = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Online'")).firstMatch
    for _ in 1...6 {
      if online.waitForExistence(timeout: 20) { break }
      say("  not online yet")
      let again = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Tap to retry'")).firstMatch
      if again.exists { again.tap() }
    }
    let row = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Claude Code'")).firstMatch
    if row.waitForExistence(timeout: 15) { row.coordinate(withNormalizedOffset: CGVector(dx: 0.4, dy: 0.5)).tap(); sleep(2) }
    let isThere = one(plus).waitForExistence(timeout: 30)
    sleep(4)
    if !isThere { shot("no-chat"); tree("no-chat") }
    return isThere
  }
  func openLibrary() {
    tap(plus); sleep(1); tap("Photo library")
    let began = Date(); var seen = ""
    while Date().timeIntervalSince(began) < 6 { let now = library; if String(now) != seen { seen = String(now); say(String(format: "  %.1f s: library %@", Date().timeIntervalSince(began), seen)) } }
  }
  // The app takes a touch: the sheet comes when its button is pressed, and goes. A press that nothing answers is a hang.
  func answers(_ after: String) {
    tap(plus, wait: 4)
    let came = one("Photo library").waitForExistence(timeout: 5)
    shot(after + (came ? "-answers" : "-HANGS"))
    say("\(after): the app \(came ? "answers a touch" : "HANGS")")
    if came { app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.1)).tap(); sleep(2) }
  }

  let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  func ask(_ name: String) { FileManager.default.createFile(atPath: folder + name, contents: Data()) }
  func open(_ what: String) {
    if what == "sheet" { tap(plus); sleep(2) }
    if what == "library" { tap(plus); sleep(1); tap("Photo library"); sleep(9) }
    if what == "diagram" { tap("Diagram"); sleep(3) }
    if what == "alert" { }
  }
  // Leaves the app and comes back. The film shows each moment between; `after` is the wait before the lock closes.
  func leave(_ what: String, after: String, cap: Bool = false, link: Bool = false, switcher: Bool = false) {
    let name = "\(after == "0" ? "lock" : "cover")-\(what)\(cap ? "-cap" : "")\(link ? "-link" : "")\(switcher ? "-switcher" : "")"
    app.launchArguments = after == "off" ? [] : ["-trialAfter", after] + (cap ? [] : ["-trialNoCap", "1"])
    guard start() else { say("\(name): no chat"); return }
    open(what); shot(name + "-1-open")
    say("\(name): leaves at \(Date().timeIntervalSince1970)")
    if switcher {
      app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.999)).press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.55)), withVelocity: .slow, thenHoldForDuration: 1.5)
      sleep(2); shot(name + "-2-away"); XCUIDevice.shared.press(.home); sleep(2)
    } else { XCUIDevice.shared.press(.home); sleep(4); shot(name + "-2-away") }
    if link { ask("ask-now"); let asks = board.buttons["Open"]; if asks.waitForExistence(timeout: 8) { asks.tap() } } else { app.activate() }
    say("\(name): back at \(Date().timeIntervalSince1970)")
    sleep(3); shot(name + "-3-back")
    if after == "0" {
      for words in ["Allow", "OK", "Continue"] where board.buttons[words].exists { board.buttons[words].tap(); sleep(2) }
      say("\(name): locked \(one("Flowie AI is locked").exists)")
      let shut = one("Flowie AI is locked")
      for _ in 1...4 where shut.exists { ask("match-now"); for _ in 1...10 where shut.exists { sleep(1) } }
      sleep(2); shot(name + "-4-matched"); say("\(name): still locked \(shut.exists)")
    }
    say("\(name): library \(library), sheet \(one("Photo library").exists), Needs you \(one("Needs you").exists)")
    if library { if app.buttons["Cancel"].exists { app.buttons["Cancel"].tap() } else { tap("Close", wait: 2) } }
    else if what == "diagram" { tap("Close", wait: 3) }
    else if one("Photo library").exists || one("Needs you").exists { app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.08)).tap() }
    sleep(3)
    if link && what == "diagram" { shot(name + "-6-closed"); app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.08)).tap(); sleep(2) }
    answers(name)
  }
  func test1() {
    continueAfterFailure = true
    if UIDevice.current.userInterfaceIdiom == .pad { XCUIDevice.shared.orientation = .landscapeLeft }
    // Opened large and closed again, on its side and upright.
    for way in [UIDeviceOrientation.landscapeLeft, .portrait] {
      XCUIDevice.shared.orientation = way
      app.launchArguments = []
      guard start() else { say("no chat"); continue }
      let name = way == .portrait ? "upright" : "side"
      tap("Diagram", wait: 40); sleep(3); shot(name + "-large"); tree(name + "-large"); tap("Close"); sleep(3); answers(name + "-diagram")
    }
    XCUIDevice.shared.orientation = .landscapeLeft
    leave("diagram", after: "0"); leave("diagram", after: "5", link: true); leave("sheet", after: "0")
    say("done")
  }
}
