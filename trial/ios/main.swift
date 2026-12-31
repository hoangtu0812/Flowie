// The phone's side of the DTD-2415 trial on iOS; the same steps as android/Trial.java, with two ways to give the view its token.
// VI: Phía điện thoại của bản thử DTD-2415 trên iOS; các bước giống android/Trial.java, với hai cách đưa token cho khung xem.
import CryptoKit
import Darwin
import UIKit
import WebKit

let OPEN: UInt8 = 1, OPENED: UInt8 = 2, DATA: UInt8 = 3, WINDOW: UInt8 = 4, CLOSE: UInt8 = 5
let PART = 65536, CREDIT = 262144
let COMPUTER = "ws://127.0.0.1:16780"

func number(_ value: Int) -> Data { withUnsafeBytes(of: UInt32(value).bigEndian) { Data($0) } }
func value(_ data: Data) -> Int { data.prefix(4).reduce(0) { $0 << 8 | Int($1) } }
func nonce(_ count: UInt64) throws -> AES.GCM.Nonce {
   try AES.GCM.Nonce(data: Data(count: 4) + withUnsafeBytes(of: count.bigEndian) { Data($0) })
}
func key(_ fill: UInt8) -> SymmetricKey { SymmetricKey(data: Data(repeating: fill, count: 32)) }

// Waits for things other threads add. VI: Chờ những thứ luồng khác thêm vào.
final class Box<T> {
   private var items: [T] = []
   private let lock = NSCondition()
   func add(_ item: T) { lock.lock(); items.append(item); lock.signal(); lock.unlock() }
   func clear() { lock.lock(); items = []; lock.unlock() }
   func take(_ seconds: Double = 86400) -> T? {
      lock.lock()
      defer { lock.unlock() }
      let end = Date().addingTimeInterval(seconds)
      while items.isEmpty { if !lock.wait(until: end) && items.isEmpty { return nil } }
      return items.removeFirst()
   }
}

final class Stream {
   let link: Link
   let socket: Int32
   let opened = DispatchSemaphore(value: 0)
   let waiting = Box<Data>()
   let written = DispatchSemaphore(value: 0)
   var id = 0
   private var credit = CREDIT
   private var gone = false
   private let room = NSCondition()

   init(_ link: Link, _ socket: Int32) { self.link = link; self.socket = socket }

   func more(_ size: Int) { room.lock(); credit += size; room.broadcast(); room.unlock() }
   func carry(_ data: Data) -> Bool {
      room.lock()
      while credit < data.count && !gone { room.wait() }
      credit -= data.count
      let ended = gone
      room.unlock()
      if !ended { link.send(DATA, id, data) }
      return !ended
   }
   func write() {
      outer: while let data = waiting.take(), !data.isEmpty {
         var at = 0
         while at < data.count {
            let done = data.withUnsafeBytes { Darwin.send(socket, $0.baseAddress! + at, data.count - at, 0) }
            if done <= 0 { break outer }
            at += done
         }
         link.send(WINDOW, id, number(data.count))
      }
      room.lock(); gone = true; room.broadcast(); room.unlock()
      shutdown(socket, SHUT_RDWR)
      written.signal()
   }
}

final class Link {
   private let socket: URLSessionWebSocketTask
   private let lock = NSLock()
   private var sent: UInt64 = 0
   private var received: UInt64 = 0
   private var next = 1
   private var streams: [Int: Stream] = [:]
   private let up = key(1), down = key(2)

   init() {
      socket = URLSession.shared.webSocketTask(with: URL(string: COMPUTER + "/link")!)
      socket.resume()
      listen()
   }
   func send(_ kind: UInt8, _ id: Int, _ data: Data = Data()) {
      lock.lock()
      defer { lock.unlock() }
      guard let box = try? AES.GCM.seal(Data([kind]) + number(id) + data, using: up, nonce: nonce(sent)) else { return }
      sent += 1
      socket.send(.data(box.ciphertext + box.tag)) { _ in }
   }
   func open(_ one: Int32, _ port: UInt16) -> Stream? {
      let made = Stream(self, one)
      lock.lock(); made.id = next; next += 1; streams[made.id] = made; lock.unlock()
      send(OPEN, made.id, Data([UInt8(port >> 8), UInt8(port & 255)]))
      guard made.opened.wait(timeout: .now() + 5) == .success else { return nil }
      Thread { made.write() }.start()
      return made
   }
   func end(_ stream: Stream) {
      lock.lock(); let was = streams.removeValue(forKey: stream.id); lock.unlock()
      if was != nil { send(CLOSE, stream.id) }
   }
   func close() {
      socket.cancel(with: .normalClosure, reason: nil)
      lock.lock(); let all = streams.values.map { $0 }; lock.unlock()
      all.forEach { $0.waiting.add(Data()) }
   }
   private func listen() {
      socket.receive { [self] result in
         guard case .success(.data(let frame)) = result else { return }
         do {
            let box = try AES.GCM.SealedBox(nonce: nonce(received), ciphertext: frame.dropLast(16), tag: frame.suffix(16))
            received += 1
            let plain = try AES.GCM.open(box, using: down)
            let kind = plain[plain.startIndex]
            let id = value(Data(plain.dropFirst()))
            let data = Data(plain.dropFirst(5))
            lock.lock(); let stream = streams[id]; lock.unlock()
            if let stream {
               if kind == OPENED { stream.opened.signal() }
               if kind == DATA { stream.waiting.add(data) }
               if kind == WINDOW { stream.more(value(data)) }
               if kind == CLOSE { stream.waiting.add(Data()) }
            }
         } catch { trial.log("bad frame", "\(error)"); socket.cancel(); return }
         listen()
      }
   }
}

// One family and port of loopback. VI: Một họ địa chỉ và một cổng của loopback.
final class Door {
   private let socket: Int32
   private var open = true
   private let shut = DispatchSemaphore(value: 0)
   init?(_ family: String, _ port: UInt16, _ serve: @escaping (Int32) -> Void) {
      let six = family.contains(":")
      socket = Darwin.socket(six ? AF_INET6 : AF_INET, SOCK_STREAM, 0)
      var yes: Int32 = 1
      setsockopt(socket, SOL_SOCKET, SO_REUSEADDR, &yes, 4)
      var bound: Int32
      if six {
         var address = sockaddr_in6()
         address.sin6_len = UInt8(MemoryLayout<sockaddr_in6>.size)
         address.sin6_family = sa_family_t(AF_INET6)
         address.sin6_port = port.bigEndian
         inet_pton(AF_INET6, family, &address.sin6_addr)
         bound = withUnsafePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.bind(socket, $0, socklen_t(MemoryLayout<sockaddr_in6>.size)) } }
      } else {
         var address = sockaddr_in()
         address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
         address.sin_family = sa_family_t(AF_INET)
         address.sin_port = port.bigEndian
         inet_pton(AF_INET, family, &address.sin_addr)
         bound = withUnsafePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.bind(socket, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }
      }
      if bound == 0 { bound = Darwin.listen(socket, 64) }
      if bound != 0 {
         trial.log("cannot listen", "\(family) \(port) \(String(cString: strerror(errno)))")
         Darwin.close(socket)
         return nil
      }
      let own = socket
      Thread { [self] in
         while open {
            var ready = pollfd(fd: own, events: Int16(POLLIN), revents: 0)
            guard Darwin.poll(&ready, 1, 100) > 0 else { continue }
            let one = Darwin.accept(own, nil, nil)
            guard one >= 0 else { continue }
            var on: Int32 = 1
            setsockopt(one, SOL_SOCKET, SO_NOSIGPIPE, &on, 4)
            Thread { serve(one) }.start()
         }
         Darwin.close(own)
         shut.signal()
      }.start()
   }
   func close() { open = false; shut.wait() }
}

final class Trial {
   var window: UIWindow!
   private var main: URLSessionWebSocketTask!
   private let heard = Box<[String: Any]>()
   private var token = ""
   private var strict = false
   private var link: Link?
   private var doors: [Door] = []
   private var counts: [String: Int] = [:]
   private let lock = NSLock()

   func log(_ name: String, _ value: Any) { say(["log": ["app": name, "value": value]]) }
   private func say(_ what: [String: Any]) {
      guard let data = try? JSONSerialization.data(withJSONObject: what) else { return }
      main.send(.string(String(decoding: data, as: UTF8.self))) { _ in }
   }
   private func hear() {
      main.receive { [self] result in
         guard case .success(let message) = result else { return }
         if case .string(let text) = message, let said = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] { heard.add(said) }
         hear()
      }
   }

   func run() {
      main = URLSession.shared.webSocketTask(with: URL(string: COMPUTER + "/main")!)
      main.resume()
      hear()
      log("system", "iOS " + ProcessInfo.processInfo.operatingSystemVersionString)
      let both = ["127.0.0.1", "::1"]
      test("observe", "localhost", false, both)
      test("observe, whole agent set", "localhost", false, both, whole: true)
      test("strict", "localhost", true, both)
      test("strict, whole agent set", "localhost", true, both, whole: true)
      test("only IPv4", "localhost", true, ["127.0.0.1"])
      test("only IPv6", "localhost", true, ["::1"])
      test("127.0.0.1", "127.0.0.1", true, both)
      test("[::1]", "[::1]", true, both)
      crypto()
      log("typing alone", typing(50))
      begin(true, both)
      show("http://localhost:3123/speed", nil, whole: false)
      log("typing under load", typing(0))
      show("http://127.0.0.1:13123/speed", nil, whole: false)
      log("typing under load, page not through the link", typing(0))
      log("open for outsiders", token)
   }

   private func test(_ name: String, _ host: String, _ check: Bool, _ families: [String], whole: Bool = false) {
      begin(check, families)
      heard.clear()
      let title = name.addingPercentEncoding(withAllowedCharacters: .alphanumerics)!
      show("http://\(host):3123/page?case=\(title)&token=\(token)", "http://\(host):3123", whole: whole)
      let end = heard.take(45)
      lock.lock(); var found: [String: Any] = counts; lock.unlock()
      found["finished"] = end != nil
      log(name, found)
   }

   private func begin(_ check: Bool, _ families: [String]) {
      doors.forEach { $0.close() }
      link?.close()
      Thread.sleep(forTimeInterval: 0.3)
      lock.lock(); counts = [:]; lock.unlock()
      token = SymmetricKey(size: .bits256).withUnsafeBytes { $0.map { String(format: "%02x", $0) }.joined() }
      strict = check
      link = Link()
      doors = families.flatMap { family in [UInt16(3123), 8123].compactMap { port in
         // The port of the last case may still be on its way out. VI: Cổng của ca trước có thể chưa kịp nhả.
         for _ in 0..<25 { if let door = Door(family, port, { self.serve($0, port, family) }) { return door }; Thread.sleep(forTimeInterval: 0.2) }
         return nil
      } }
   }

   private func show(_ address: String, _ cookies: String?, whole: Bool) {
      let shown = DispatchSemaphore(value: 0)
      let mine = token
      DispatchQueue.main.async { [self] in
         let setup = WKWebViewConfiguration()
         setup.websiteDataStore = .nonPersistent()
         if !whole { setup.applicationNameForUserAgent = "FlowiePage/\(mine)" }
         let view = WKWebView(frame: window.bounds, configuration: setup)
         if whole { view.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FlowiePage/\(mine)" }
         let root = window.rootViewController!.view!
         root.subviews.forEach { $0.removeFromSuperview() }
         root.addSubview(view)
         let load = { view.load(URLRequest(url: URL(string: address)!)); shown.signal() }
         guard let cookies else { return load() }
         let url = URL(string: cookies)!
         let made = HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": "pass=\(mine); Path=/; HttpOnly; SameSite=Lax"], for: url)
         guard let cookie = made.first else { log("cookie", "not made for \(cookies)"); return load() }
         setup.websiteDataStore.httpCookieStore.setCookie(cookie) { load() }
      }
      shown.wait()
   }

   // The head of a connection's first request decides about the whole connection. VI: Phần đầu yêu cầu đầu tiên quyết định cho cả kết nối.
   private func serve(_ one: Int32, _ port: UInt16, _ family: String) {
      defer { Darwin.close(one) }
      var limit = timeval(tv_sec: 5, tv_usec: 0)
      setsockopt(one, SOL_SOCKET, SO_RCVTIMEO, &limit, socklen_t(MemoryLayout<timeval>.size))
      var part = [UInt8](repeating: 0, count: PART)
      var head = Data()
      let end = Data("\r\n\r\n".utf8)
      while head.range(of: end) == nil {
         let got = recv(one, &part, PART, 0)
         if got <= 0 || head.count > 16384 { return }
         head.append(contentsOf: part[0..<got])
      }
      let lines = String(decoding: head[..<head.range(of: end)!.lowerBound], as: UTF8.self).components(separatedBy: "\r\n")
      let field = { (name: String) in lines.first { $0.lowercased().hasPrefix(name + ":") } ?? "" }
      let host = field("host").dropFirst(5).trimmingCharacters(in: .whitespaces).lowercased()
      let agent = field("user-agent").contains(token)
      let known = agent || field("cookie").contains(token)
      let kind = agent ? "token in agent" : known ? "token only in cookie" : "without token"
      lock.lock(); counts["\(family) \(kind)", default: 0] += 1; lock.unlock()
      if strict && !(known && ["localhost:\(port)", "127.0.0.1:\(port)", "[::1]:\(port)"].contains(host)) {
         return log("turned away", lines[0].replacingOccurrences(of: token, with: "TOKEN"))
      }
      limit = timeval(tv_sec: 0, tv_usec: 0)
      setsockopt(one, SOL_SOCKET, SO_RCVTIMEO, &limit, socklen_t(MemoryLayout<timeval>.size))
      guard let link, let stream = link.open(one, port) else { return }
      var going = stream.carry(head)
      while going {
         let got = recv(one, &part, PART, 0)
         if got <= 0 { break }
         going = stream.carry(Data(part[0..<got]))
      }
      stream.waiting.add(Data())
      stream.written.wait()
      link.end(stream)
   }

   private func crypto() {
      guard let box = try? AES.GCM.seal(Data(count: PART), using: key(1), nonce: nonce(0)) else { return }
      let began = Date()
      var done = 0
      while -began.timeIntervalSinceNow < 2 {
         let one = try? AES.GCM.SealedBox(nonce: nonce(0), ciphertext: box.ciphertext, tag: box.tag)
         if let one, (try? AES.GCM.open(one, using: key(1))) != nil { done += 1 }
      }
      log("opening MB/s", Double(done) / 16 / -began.timeIntervalSinceNow)
   }

   // The time for a letter to come back over the other connection; with `most` 0 it goes on until the page says it is done.
   // VI: Thời gian một chữ quay về qua kết nối kia; `most` bằng 0 thì đo tới khi trang báo xong.
   private func typing(_ most: Int) -> [String: Any] {
      heard.clear()
      var times: [Double] = []
      var finished = false
      for at in 0..<(most > 0 ? most : 1200) where !finished {
         let began = Date()
         say(["letter": at])
         while let back = heard.take(10) {
            if back["done"] != nil { finished = true; continue }
            if back["letter"] as? Int == at { times.append(-began.timeIntervalSinceNow * 1000); break }
         }
         Thread.sleep(forTimeInterval: 0.05)
      }
      times.sort()
      guard let worst = times.last else { return ["letters": 0] }
      return ["letters": times.count, "finished": finished, "middle ms": times[times.count / 2], "95% ms": times[times.count * 95 / 100], "worst ms": worst]
   }
}

let trial = Trial()

final class Delegate: UIResponder, UIApplicationDelegate {
   func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
      let window = UIWindow(frame: UIScreen.main.bounds)
      window.rootViewController = UIViewController()
      window.makeKeyAndVisible()
      trial.window = window
      Thread { trial.run() }.start()
      return true
   }
}
UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(Delegate.self))
