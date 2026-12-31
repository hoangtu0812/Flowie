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
  var shares: Bool { app.otherElements["ActivityListView"].exists || app.collectionViews.cells["Copy"].exists || app.buttons["Copy"].exists && app.descendants(matching: .any)["UIActivityContentView"].exists }
  var asks: Bool { app.alerts["Turn on Full access?"].exists }
  func open(_ what: String) {
    if what == "library" { tap(plus); sleep(1); tap("Photo library"); sleep(8) }
    if what == "alert" { for words in ["Permission mode", "Full access"] { let it = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", words)).firstMatch; if it.waitForExistence(timeout: 8) { it.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() } else { say("  no \(words)"); tree("alert-none") }; sleep(2) }; tree("alert-open") }
    if what == "share" { let row = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Recorded errors'")).firstMatch
      for _ in 1...10 where !(row.exists && row.isHittable) { app.swipeUp() }
      sleep(1); if row.exists { row.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() } else { say("  no Recorded errors"); tree("share-none") }; sleep(3); shot("share-errors"); _ = fetch("Share"); tap("Share"); sleep(5); tree("share-open") }
  }
  func state() -> String { "library \(library), share \(shares), alert \(asks), lock screen \(one("Flowie AI is locked").exists)" }
  func leave(_ what: String, after: String) {
    let name = "\(after == "0" ? "lock" : "stay")-\(what)"
    app.launchArguments = ["-trialAfter", after, "-trialNoCap", "1"] + (what == "share" ? ["-trialProblem", "1"] : [])
    if what == "share" { app.launch(); sleep(12) } else { guard start() else { say("\(name): no chat"); return } }
    open(what); shot(name + "-1-open"); say("\(name): open: \(state())")
    XCUIDevice.shared.press(.home); sleep(3)
    say("\(name): back at \(Date().timeIntervalSince1970)")
    app.activate(); sleep(3); shot(name + "-2-back"); say("\(name): back: \(state())")
    if after == "0" {
      for words in ["Allow", "OK", "Continue"] where board.buttons[words].exists { board.buttons[words].tap(); sleep(2) }
      if what == "alert" {
        // Turned down: whoever holds the device cannot unlock it. Does the question still answer?
        for it in [board.buttons["Cancel"], app.buttons["Cancel"]] where it.exists && !app.alerts.buttons["Cancel"].exists { it.tap(); sleep(2); break }
        ask("fail-now"); sleep(3); shot(name + "-3-turned-down"); say("\(name): turned down: \(state())")
        let on = app.alerts.buttons["Turn on"]
        if on.exists { on.tap(); sleep(2); shot(name + "-4-pressed"); say("\(name): pressed Turn on: \(state())") }
        if board.buttons["Cancel"].exists { board.buttons["Cancel"].tap(); sleep(2) }
        if one("Unlock").exists { tap("Unlock"); sleep(3) }
      }
      let shut = one("Flowie AI is locked")
      for _ in 1...3 where shut.exists { ask("match-now"); for _ in 1...8 where shut.exists { sleep(1) } }
      sleep(3); shot(name + "-5-matched"); say("\(name): matched: \(state())")
      if what == "alert" { let chip = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Permission mode'")).firstMatch; say("\(name): \(chip.exists ? chip.label : "no chip")") }
    }
    // What is still open is closed by hand.
    if library { if app.buttons["Cancel"].exists { app.buttons["Cancel"].tap() } else { tap("Close", wait: 2) }; sleep(3) }
    if what == "share" { shot(name + "-6-end"); return }
    answers(name)
    if what == "library" { open("library"); shot(name + "-7-again"); say("\(name): opened again: \(state())") }
  }
  // A question of the settings: "forget" stands on the screen itself, "delete" over a panel of the app.
  var question: XCUIElement { app.alerts.firstMatch }
  func fetch(_ words: String) -> XCUIElement { let it = one(words); for _ in 1...8 where !(it.exists && it.isHittable) { app.swipeUp(velocity: .slow) }; return it }
  func press(_ it: XCUIElement) { if it.waitForExistence(timeout: 6) { it.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() } }
  func openQuestion(_ what: String) -> Bool {
    if what == "forget" {
      let below = one("Pair a computer"); guard below.waitForExistence(timeout: 20) else { say("  no Pair a computer"); return false }
      below.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: -0.5)).tap(); sleep(2); press(one("Forget…"))
    } else {
      if !one("This is all that is shared. Read it first: an error can quote a name or a path.").exists {
        let row = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Recorded errors'")).firstMatch
        for _ in 1...10 where !(row.exists && row.isHittable) { app.swipeUp() }
        press(row); sleep(2)
      }
      press(fetch("Delete"))
    }
    return question.waitForExistence(timeout: 6)
  }
  func ask(_ what: String, after: String) -> Bool {
    let name = "\(after == "0" ? "lock" : "stay")-\(what)"
    app.launchArguments = ["-trialAfter", after, "-trialNoCap", "1", "-trialProblem", "1"]; app.launch(); sleep(12)
    guard openQuestion(what) else { shot(name + "-NOT-OPEN"); tree(name + "-not-open"); say("\(name): STOP, the question did not open"); return false }
    shot(name + "-1-open"); say("\(name): open: question '\(question.label)', \(state())")
    XCUIDevice.shared.press(.home); sleep(3); app.activate(); sleep(3)
    shot(name + "-2-back"); say("\(name): back: question \(question.exists), \(state())")
    if after == "0" {
      if board.buttons["Cancel"].firstMatch.exists { board.buttons["Cancel"].firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap(); sleep(3) }
      shot(name + "-3-locked"); say("\(name): locked: question \(question.exists), \(state())")
      let shut = one("Flowie AI is locked")
      for _ in 1...4 where shut.exists {
        if one("Unlock").exists && one("Unlock").isHittable { one("Unlock").tap(); sleep(2) }
        ask("match-now"); for _ in 1...6 where shut.exists { sleep(1) }
      }
      sleep(2); shot(name + "-4-unlocked"); say("\(name): unlocked: question \(question.exists), \(state())")
      let again = openQuestion(what); shot(name + "-5-again"); say("\(name): \(again ? "the app answers touches and the question opens again" : "HANGS or the question did not open again")")
      if !again { tree(name + "-again") }
    }
    if question.exists { let no = question.buttons["Cancel"].firstMatch; press(no); sleep(2) }
    shot(name + "-6-cancelled"); say("\(name): Cancel pressed: question \(question.exists), kept: \(what == "forget" ? app.buttons.matching(NSPredicate(format: "label CONTAINS '.local, '")).firstMatch.exists : one("Delete").exists)")
    return true
  }
  func toast(_ way: String) {
    app.launchArguments = []; guard start() else { return say("toast: no chat") }
    let copy = one("Copy the answer").coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)); let add = one(plus).coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
    say("toast-\(way): at \(Date().timeIntervalSince1970)")
    copy.tap(); add.tap()
    for n in 1...3 { shot("toast-\(way)-\(n)") }
    for it in app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Copied'")).allElementsBoundByIndex { say("toast-\(way): \(it.frame)") }
  }
  func test1() {
    continueAfterFailure = true
    let isPad = UIDevice.current.userInterfaceIdiom == .pad
    if isPad { XCUIDevice.shared.orientation = .landscapeLeft }
    guard ask("forget", after: "0"), ask("forget", after: "5"), ask("delete", after: "0") else { return }
    say("questions done")
    leave("share", after: "0"); if isPad { leave("library", after: "5") }
    say("done")
  }
}
