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

  func test1() {
    continueAfterFailure = true
    if UIDevice.current.userInterfaceIdiom == .pad { XCUIDevice.shared.orientation = .landscapeLeft }
    guard start() else { shot("start"); tree("start"); say("no chat on the screen"); return }
    shot("chat"); tree("chat")

    openLibrary()
    shot("library"); say("library after 6 s: \(library)")
    tree("library")
    if library {
      if app.buttons["Cancel"].exists { app.buttons["Cancel"].tap() } else { tap("Close", wait: 2) }
      sleep(3); say("library after Cancel: \(library)")
    }
    answers("after-library")

    if start() {
      openLibrary(); sleep(4)
      if library {
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.12)).press(forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.98)))
        sleep(3); shot("swiped"); say("library after a swipe down: \(library)")
      }
      answers("after-swipe")
    }

    if start() {
      openLibrary(); sleep(4)
      let photo = app.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo,' OR label BEGINSWITH 'Screenshot,'")).firstMatch
      if photo.exists {
        photo.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap(); sleep(2); shot("chosen")
        if app.buttons["Add"].exists { app.buttons["Add"].tap() } else { tap("Done", wait: 3) }
        sleep(8); shot("in-the-box"); tree("in-the-box"); say("library after a photo was picked: \(library)")
      } else { say("no photo to pick") }
      answers("after-photo")
    }

    if start() {
      tap(plus); sleep(1); tap("Saved messages"); sleep(3); shot("saved"); tree("saved")
      say("the sheet Saved messages: \(app.staticTexts["Saved messages"].exists || one("Saved messages").exists)")
      app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.08)).tap(); sleep(2)
      answers("after-saved")
    }

    // A panel asked for from outside while the library is there.
    if start() {
      openLibrary(); sleep(4)
      FileManager.default.createFile(atPath: folder + "ask-now", contents: Data()); sleep(4)
      let asks = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Open"]
      if asks.waitForExistence(timeout: 5) { asks.tap() }
      sleep(3); shot("asked-over-library"); say("library after the link: \(library)")
      if app.buttons["Cancel"].exists { app.buttons["Cancel"].tap() }
      sleep(5); shot("asked"); say("the sheet Needs you: \(one("Needs you").exists)")
      app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.08)).tap(); sleep(2)
      answers("after-asked")
    }

    if start() {
      tap(plus); sleep(1); tap("Camera"); sleep(5); shot("camera"); tree("camera")
      let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
      for words in ["Allow", "OK"] where board.buttons[words].exists { board.buttons[words].tap(); sleep(4); shot("camera-allowed"); break }
      if one("Cancel").exists { tap("Cancel") }
      sleep(2)
      answers("after-camera")
    }
    // The same way from a terminal.
    if start() {
      tree("terminal-before")
      let tab = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] 'terminal'")).firstMatch
      if tab.exists { tab.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap(); sleep(6) }
      shot("terminal"); tree("terminal")
      if tap("Send images", wait: 4) {
        sleep(1); tap("Photo library"); sleep(4); shot("terminal-library"); say("library from a terminal: \(library)")
        if app.buttons["Cancel"].exists { app.buttons["Cancel"].tap() }
        sleep(3)
        tap("Send images", wait: 4); let came = one("Photo library").waitForExistence(timeout: 5); shot("terminal-after"); say("after-terminal: the app \(came ? "answers a touch" : "HANGS")")
      }
    }
    say("done")
  }

  // DTD-2330: Enter and Shift+Enter of a real keyboard in the message box.
  func test2() {
    continueAfterFailure = true
    if UIDevice.current.userInterfaceIdiom == .pad { XCUIDevice.shared.orientation = .landscapeLeft }
    guard start() else { say("keys: no chat"); return }
    let box = app.textViews.firstMatch
    guard box.waitForExistence(timeout: 10) else { tree("no-box"); say("keys: no box"); return }
    box.tap(); sleep(2); shot("keys-box")
    box.typeText("first"); box.typeKey(XCUIKeyboardKey.return, modifierFlags: .shift); sleep(1); box.typeText("second"); sleep(1)
    shot("keys-shift-enter"); say("keys: after Shift+Enter the box has \(String(describing: box.value))")
    box.typeKey(XCUIKeyboardKey.return, modifierFlags: []); sleep(4)
    shot("keys-enter"); say("keys: after Enter the box has \(String(describing: app.textViews.firstMatch.value))")
  }
}
