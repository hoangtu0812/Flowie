import XCTest

final class ProbeUI: XCTestCase {
  func run(_ mode: String) {
    let app = XCUIApplication()
    app.launchArguments = ["mode=\(mode)"]
    app.launch()
    for box in ["field", "text", "none"] {
      switch box {
      case "field": app.textFields["field"].tap()
      case "text": app.textViews["text"].tap()
      default: app.buttons["none"].tap()
      }
      let plain: [XCUIKeyboardKey] = [.upArrow, .leftArrow, .tab, .escape, .home, .end, .pageUp, .forwardDelete, .delete, .return]
      app.typeKey("a", modifierFlags: [])
      app.typeKey("b", modifierFlags: [.shift])
      for key in plain { app.typeKey(key, modifierFlags: []) }
      app.typeKey(.tab, modifierFlags: .shift)
      app.typeKey(.return, modifierFlags: .shift)
      app.typeKey(.leftArrow, modifierFlags: .control)
      app.typeKey(.leftArrow, modifierFlags: .option)
      app.typeKey(.delete, modifierFlags: .option)
      for key in ["a", "c", "k", "[", "/", " "] { app.typeKey(key, modifierFlags: .control) }
      app.typeKey("c", modifierFlags: [.control, .shift])
      app.typeKey("-", modifierFlags: [.control, .shift])
      app.typeKey("b", modifierFlags: .option)
      app.typeKey("f", modifierFlags: [.option, .shift])
      for key in ["b", "k", "j", "1", "/", "a", "c", "v"] { app.typeKey(key, modifierFlags: .command) }
      app.typeKey(.return, modifierFlags: .command)
      app.typeKey("k", modifierFlags: [.command, .shift])
    }
    app.terminate()
  }
  func testWatch() { run("watch") }
  func testTake() { run("take") }
  func testCommands() { run("commands") }
}
