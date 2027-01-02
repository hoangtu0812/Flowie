// Does what trial/ios.mjs asks, on the simulator: reads what is on the screen, and presses. Temporary. VI: Làm điều trial/ios.mjs yêu cầu trên máy ảo: đọc những gì đang hiện, và bấm. Tạm thời.
import ObjectiveC
import XCTest

final class Drive: XCTestCase {
   var line: Int32 = -1
   var rest = Data()

   override func setUp() {
      continueAfterFailure = true
      // Waiting for the app to stand still takes a minute where something always moves. VI: Chờ app đứng yên mất cả phút ở nơi luôn có gì đó chuyển động.
      guard let process = NSClassFromString("XCUIApplicationProcess") else { return }
      for name in ["waitForQuiescenceIncludingAnimationsIdle:", "waitForQuiescenceIncludingAnimationsIdle:isPreEvent:"] {
         guard let method = class_getInstanceMethod(process, NSSelectorFromString(name)) else { continue }
         if name.hasSuffix("isPreEvent:") {
            let none: @convention(block) (AnyObject, Bool, Bool) -> Void = { _, _, _ in }
            method_setImplementation(method, imp_implementationWithBlock(none))
         } else {
            let none: @convention(block) (AnyObject, Bool) -> Void = { _, _ in }
            method_setImplementation(method, imp_implementationWithBlock(none))
         }
      }
   }

   func read() -> String? {
      while true {
         if let end = rest.firstIndex(of: 10) {
            let one = String(data: rest[rest.startIndex..<end], encoding: .utf8)
            rest = Data(rest[rest.index(after: end)...])
            return one
         }
         var part = [UInt8](repeating: 0, count: 65536)
         let count = recv(line, &part, part.count, 0)
         if count <= 0 { return nil }
         rest.append(contentsOf: part[0..<count])
      }
   }

   func write(_ answer: [String: Any]) {
      var data = (try? JSONSerialization.data(withJSONObject: answer)) ?? Data("{\"wrong\":\"not JSON\"}".utf8)
      data.append(10)
      data.withUnsafeBytes { bytes in
         var at = 0
         while at < bytes.count {
            let sent = send(line, bytes.baseAddress! + at, bytes.count - at, 0)
            if sent <= 0 { return }
            at += sent
         }
      }
   }

   func list(_ one: XCUIElementSnapshot, _ depth: Int, _ into: inout [[String: Any]]) {
      let box = one.frame
      let sound = [box.minX, box.minY, box.maxX, box.maxY].map { $0.isFinite ? Double($0) : 0 }
      into.append(["depth": depth, "kind": Int(one.elementType.rawValue), "text": one.label, "value": one.value.map { "\($0)" } ?? "", "hint": one.placeholderValue ?? "", "enabled": one.isEnabled, "chosen": one.isSelected, "box": sound])
      for child in one.children { list(child, depth + 1, &into) }
   }

   func testDrive() throws {
      line = socket(AF_INET, SOCK_STREAM, 0)
      var place = sockaddr_in()
      place.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
      place.sin_family = sa_family_t(AF_INET)
      place.sin_port = in_port_t(18317).bigEndian
      place.sin_addr.s_addr = inet_addr("127.0.0.1")
      let joined = withUnsafePointer(to: &place) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(line, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }
      XCTAssertEqual(joined, 0)
      let first = ["hello": "\(UIDevice.current.name) \(UIDevice.current.systemVersion)", "screen": [Double(XCUIScreen.main.screenshot().image.size.width), Double(XCUIScreen.main.screenshot().image.size.height)]] as [String: Any]
      write(first)
      while let text = read(), let want = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any], let what = want["do"] as? String {
         let app = XCUIApplication(bundleIdentifier: want["app"] as? String ?? "")
         let x = want["x"] as? Double ?? 0, y = want["y"] as? Double ?? 0
         let point = app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y))
         var answer: [String: Any] = ["ok": true]
         switch what {
         case "launch":
            app.launchArguments = want["arguments"] as? [String] ?? []
            app.launch()
         case "front": app.activate()
         case "end": app.terminate()
         case "home": XCUIDevice.shared.press(.home)
         case "turn": XCUIDevice.shared.orientation = (want["side"] as? Bool ?? false) ? .landscapeLeft : .portrait
         case "state": answer["state"] = app.state.rawValue
         case "tap": point.tap()
         case "hold": point.press(forDuration: want["for"] as? Double ?? 1.0)
         case "drag": point.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: want["toX"] as? Double ?? 0, dy: want["toY"] as? Double ?? 0)))
         case "type":
            // Nothing to write in ends the whole test, so it is looked for first; about ten letters a second, as a quick person does.
            // VI: Không có ô để gõ thì cả bài dừng, nên tìm ô trước; khoảng mười chữ một giây, như người gõ nhanh.
            let field = app.descendants(matching: .any).matching(NSPredicate(format: "hasKeyboardFocus == true")).firstMatch
            guard field.waitForExistence(timeout: 4) else { answer = ["wrong": "no field has the keyboard"]; break }
            for letter in want["text"] as? String ?? "" { app.typeText(String(letter)); usleep(60_000) }
         case "see":
            var all: [[String: Any]] = []
            do { list(try app.snapshot(), 0, &all) } catch { answer["wrong"] = "\(error)" }
            answer["all"] = all
         case "done":
            write(answer)
            close(line)
            return
         default: answer = ["wrong": "what is \(what)"]
         }
         write(answer)
      }
   }
}
