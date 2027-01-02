// The clock of Onda on the desktop of a Mac: a tile under the other windows, next to the widgets.
//
// Onda runs in the browser, and tells this app what is being heard through a small server that
// only this computer can reach. Nothing goes out of the Mac.
import AppKit
import Network
import ServiceManagement
import WebKit

let site = "https://jacques88-sudo.github.io"
let home = URL(string: site + "/onda/")!
let port: UInt16 = 47615
let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0"

// MARK: - What Onda said

/// The songs that say a time and their covers stay on disk: the clock works with Onda closed too.
final class Store {
    let folder: URL
    private let covers: URL
    private(set) var songs: [[String: Any]] = []
    private(set) var heard: [String: Any]?
    private var silence: Timer?
    var changed: () -> Void = {}

    init() {
        folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Orologio di Onda")
        covers = folder.appendingPathComponent("covers")
        try? FileManager.default.createDirectory(at: covers, withIntermediateDirectories: true)
        if let data = try? Data(contentsOf: folder.appendingPathComponent("songs.json")),
            let kept = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]]
        {
            songs = kept
        }
    }

    /// A name that cannot lead out of the folder.
    func cover(_ name: String) -> URL? {
        let plain = name.unicodeScalars.allSatisfy {
            CharacterSet(charactersIn: "-_").contains($0) || ($0.isASCII && $0.properties.isAlphabetic)
                || ("0"..."9").contains($0)
        }
        guard plain, !name.isEmpty, name.count < 100 else { return nil }
        return covers.appendingPathComponent(name + ".jpg")
    }

    /// Takes the news and answers with the covers that are missing.
    func take(_ news: [String: Any]) -> [String] {
        if let list = news["songs"] as? [[String: Any]], list.count < 2000 {
            songs = list
            if let data = try? JSONSerialization.data(withJSONObject: list) {
                try? data.write(to: folder.appendingPathComponent("songs.json"), options: .atomic)
            }
        }
        if news.keys.contains("heard") {
            heard = news["heard"] as? [String: Any]
            silence?.invalidate()
            silence = nil
            if heard != nil {
                // Onda repeats it while it plays: closed in the middle of a song, it cannot say so.
                silence = Timer.scheduledTimer(withTimeInterval: 100, repeats: false) { [weak self] _ in
                    self?.heard = nil
                    self?.changed()
                }
            }
        }
        changed()
        let names = Set((songs + [heard ?? [:]]).compactMap { $0["cover"] as? String })
        if news["songs"] != nil { forget(except: names) }
        return names.filter { name in
            cover(name).map { !FileManager.default.fileExists(atPath: $0.path) } ?? false
        }.sorted()
    }

    func keep(_ name: String, _ data: Data) -> Bool {
        guard let file = cover(name), data.starts(with: [0xFF, 0xD8]) else { return false }
        guard (try? data.write(to: file, options: .atomic)) != nil else { return false }
        changed()
        return true
    }

    private func forget(except names: Set<String>) {
        let files = (try? FileManager.default.contentsOfDirectory(at: covers, includingPropertiesForKeys: nil)) ?? []
        for file in files where !names.contains(file.deletingPathExtension().lastPathComponent) {
            try? FileManager.default.removeItem(at: file)
        }
    }

    var json: Data {
        let all: [String: Any] = ["songs": songs, "heard": heard ?? NSNull()]
        return (try? JSONSerialization.data(withJSONObject: all)) ?? Data("{}".utf8)
    }
}

// MARK: - Where Onda speaks

/// Listens on this computer only, and answers only to the page of Onda.
final class Server {
    private let store: Store
    private var listener: NWListener?
    /// The pages of Onda that wait to be told which key was pressed.
    private var waiting: [NWConnection] = []
    private var early: (order: String, until: Date)?
    private static let limit = 3_000_000

    init(_ store: Store) { self.store = store }

    func start() {
        let how = NWParameters.tcp
        how.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: port)!)
        how.allowLocalEndpointReuse = true
        guard let made = try? NWListener(using: how) else { return again() }
        made.newConnectionHandler = { [weak self] line in
            line.start(queue: .main)
            self?.read(line, Data())
        }
        made.stateUpdateHandler = { [weak self] state in
            if case .failed = state { self?.again() }
        }
        made.start(queue: .main)
        listener = made
    }

    private func again() {
        listener?.cancel()
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in self?.start() }
    }

    private func read(_ line: NWConnection, _ before: Data) {
        line.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, done, error in
            guard let self else { return line.cancel() }
            let all = before + (data ?? Data())
            if let (status, body, origin) = self.answer(all) {
                if status.isEmpty { return self.hold(line) }
                return self.say(line, status, body, origin)
            }
            if done || error != nil || all.count > Self.limit { return line.cancel() }
            self.read(line, all)
        }
    }

    /// Left without an answer until a key is pressed, or for a while: the page then asks again.
    private func hold(_ line: NWConnection) {
        if let early, early.until > Date() {
            self.early = nil
            return give(line, early.order)
        }
        waiting.append(line)
        line.receive(minimumIncompleteLength: 1, maximumLength: 1) { [weak self] _, _, _, _ in
            // Nothing more is said on this line: the page has gone.
            if self?.drop(line) == true { line.cancel() }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 25) { [weak self] in
            if self?.drop(line) == true { self?.give(line, nil) }
        }
    }

    private func drop(_ line: NWConnection) -> Bool {
        guard let at = waiting.firstIndex(where: { $0 === line }) else { return false }
        waiting.remove(at: at)
        return true
    }

    private func give(_ line: NWConnection, _ order: String?) {
        say(line, "200 OK", Data(order.map { "{\"order\":\"\($0)\"}" }?.utf8 ?? "{}".utf8), true)
    }

    /// False when no page of Onda is open.
    func order(_ key: String) -> Bool {
        guard let line = waiting.popLast() else { return false }
        give(line, key)
        return true
    }

    /// For the page that is about to open.
    func order(_ key: String, within seconds: Double) {
        early = (key, Date() + seconds)
    }

    /// Nothing until the whole request has arrived.
    private func answer(_ all: Data) -> (String, Data, Bool)? {
        guard let end = all.range(of: Data("\r\n\r\n".utf8)) else { return nil }
        let lines = String(decoding: all[..<end.lowerBound], as: UTF8.self).components(separatedBy: "\r\n")
        let first = lines[0].split(separator: " ").map(String.init)
        var said: [String: String] = [:]
        for line in lines.dropFirst() {
            guard let colon = line.firstIndex(of: ":") else { continue }
            said[line[..<colon].lowercased()] = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
        }
        guard first.count == 3, said["host"] == "127.0.0.1:\(port)", said["origin"] == site else {
            return ("403 Forbidden", Data(), false)
        }
        if first[0] == "OPTIONS" { return ("204 No Content", Data(), true) }
        let length = Int(said["content-length"] ?? "0") ?? 0
        guard length >= 0, length < Self.limit else { return ("413 Content Too Large", Data(), true) }
        let body = all[end.upperBound...]
        if body.count < length { return nil }

        if first[0] == "GET", first[1] == "/hello" {
            return ("200 OK", Data("{\"version\":\"\(version)\"}".utf8), true)
        }
        if first[0] == "GET", first[1] == "/order" { return ("", Data(), true) }
        if first[0] == "POST", first[1] == "/news" {
            guard let news = try? JSONSerialization.jsonObject(with: body) as? [String: Any] else {
                return ("400 Bad Request", Data(), true)
            }
            let lacks = (try? JSONSerialization.data(withJSONObject: ["lacks": store.take(news)])) ?? Data("{}".utf8)
            return ("200 OK", lacks, true)
        }
        if first[0] == "POST", first[1].hasPrefix("/cover/") {
            let kept = store.keep(String(first[1].dropFirst(7)), Data(body))
            return (kept ? "204 No Content" : "400 Bad Request", Data(), true)
        }
        return ("404 Not Found", Data(), true)
    }

    private func say(_ line: NWConnection, _ status: String, _ body: Data, _ known: Bool) {
        var head = "HTTP/1.1 \(status)\r\nContent-Length: \(body.count)\r\nConnection: close\r\n"
        if !body.isEmpty { head += "Content-Type: application/json\r\n" }
        if known {
            head += "Access-Control-Allow-Origin: \(site)\r\nVary: Origin\r\n"
            head += "Access-Control-Allow-Methods: GET, POST\r\nAccess-Control-Allow-Headers: Content-Type\r\n"
            head += "Access-Control-Allow-Private-Network: true\r\nAccess-Control-Max-Age: 600\r\n"
        }
        line.send(content: Data((head + "\r\n").utf8) + body, completion: .contentProcessed { _ in line.cancel() })
    }
}

// MARK: - What is seen

/// Gives the page its own files and the covers, without opening anything else to it.
final class Files: NSObject, WKURLSchemeHandler {
    private let store: Store
    init(_ store: Store) { self.store = store }

    func webView(_ view: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url!
        var data: Data?
        var type = "text/html"
        switch url.pathComponents.dropFirst().first {
        case "clock.html": data = resource("clock", "html")
        case "font.woff2":
            data = resource("font", "woff2")
            type = "font/woff2"
        case "state.json":
            data = store.json
            type = "application/json"
        case "cover":
            data = store.cover(url.lastPathComponent).flatMap { try? Data(contentsOf: $0) }
            type = "image/jpeg"
        default: break
        }
        let head = ["Content-Type": type, "Cache-Control": "no-store"]
        task.didReceive(
            HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200, httpVersion: nil, headerFields: head)!)
        task.didReceive(data ?? Data())
        task.didFinish()
    }
    func webView(_ view: WKWebView, stop task: WKURLSchemeTask) {}

    private func resource(_ name: String, _ kind: String) -> Data? {
        Bundle.main.url(forResource: name, withExtension: kind).flatMap { try? Data(contentsOf: $0) }
    }
}

/// Over the page: a drag moves the clock, a click opens Onda, the other button opens the menu.
final class Glass: NSView {
    var clicked: (NSPoint) -> Void = { _ in }
    /// Where the pointer is, if over the clock.
    var pointed: (NSPoint?) -> Void = { _ in }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    private var from: (mouse: NSPoint, window: NSPoint)?
    private var dragged = false
    override func mouseDown(with event: NSEvent) {
        guard let window else { return }
        from = (NSEvent.mouseLocation, window.frame.origin)
        dragged = false
    }
    override func mouseDragged(with event: NSEvent) {
        guard let window, let from else { return }
        let now = NSEvent.mouseLocation
        let by = NSPoint(x: now.x - from.mouse.x, y: now.y - from.mouse.y)
        // A hand is never perfectly still on a click.
        dragged = dragged || hypot(by.x, by.y) > 4
        if dragged { window.setFrameOrigin(NSPoint(x: from.window.x + by.x, y: from.window.y + by.y)) }
    }
    override func mouseUp(with event: NSEvent) {
        if !dragged { clicked(place(event)) }
    }

    /// As the page counts: from the top.
    private func place(_ event: NSEvent) -> NSPoint {
        let point = convert(event.locationInWindow, from: nil)
        return NSPoint(x: point.x, y: bounds.height - point.y)
    }
    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        let what: NSTrackingArea.Options = [.mouseEnteredAndExited, .mouseMoved, .activeAlways]
        addTrackingArea(NSTrackingArea(rect: bounds, options: what, owner: self))
    }
    override func mouseEntered(with event: NSEvent) { pointed(place(event)) }
    override func mouseMoved(with event: NSEvent) { pointed(place(event)) }
    override func mouseExited(with event: NSEvent) { pointed(nil) }
}

enum Size: String, CaseIterable {
    case small, large
    var name: String { self == .small ? "Piccolo, solo il disco" : "Grande, con il brano" }
    /// As wide as the widgets of macOS: one square, and two of them with the space between.
    var size: NSSize { self == .small ? NSSize(width: 164, height: 164) : NSSize(width: 344, height: 456) }
}

final class App: NSObject, NSApplicationDelegate, NSMenuDelegate, WKNavigationDelegate,
    WKScriptMessageHandler
{
    private let store = Store()
    private lazy var server = Server(store)
    private var window: NSWindow!
    private var page: WKWebView!
    private let memory = UserDefaults.standard

    private var size: Size {
        get { Size(rawValue: memory.string(forKey: "size") ?? "") ?? .large }
        set { memory.set(newValue.rawValue, forKey: "size") }
    }

    func applicationDidFinishLaunching(_ note: Notification) {
        window = NSWindow(contentRect: place(), styleMask: .borderless, backing: .buffered, defer: false)
        // Just above the icons of the desktop, where the widgets are, and under every other window.
        window.level = NSWindow.Level(Int(CGWindowLevelForKey(.desktopIconWindow)) + 1)
        window.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenNone]
        window.isOpaque = false
        window.backgroundColor = .clear
        window.hasShadow = false
        window.isReleasedWhenClosed = false

        let how = WKWebViewConfiguration()
        how.setURLSchemeHandler(Files(store), forURLScheme: "onda")
        how.userContentController.add(self, name: "key")
        page = WKWebView(frame: NSRect(origin: .zero, size: size.size), configuration: how)
        page.setValue(false, forKey: "drawsBackground")
        page.autoresizingMask = [.width, .height]
        page.navigationDelegate = self
        let glass = Glass(frame: page.frame)
        glass.autoresizingMask = [.width, .height]
        glass.clicked = { [weak self] at in
            self?.page.callAsyncJavaScript(
                "return window.press(x, y)", arguments: ["x": at.x, "y": at.y], in: nil, in: .page
            ) { answer in
                // Anywhere but on a key.
                if (try? answer.get()) as? Bool != true { self?.openOnda() }
            }
        }
        glass.pointed = { [weak self] at in
            self?.page.callAsyncJavaScript(
                "window.point(x, y)", arguments: ["x": at?.x ?? -1, "y": at?.y ?? -1], in: nil, in: .page)
        }
        glass.menu = NSMenu()
        glass.menu?.delegate = self
        let both = NSView(frame: page.frame)
        both.addSubview(page)
        both.addSubview(glass)
        window.contentView = both
        window.orderFront(nil)
        load()

        store.changed = { [weak self] in self?.show() }
        server.start()
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(moved), name: NSWindow.didMoveNotification, object: window)
        center.addObserver(
            self, selector: #selector(back), name: NSApplication.didChangeScreenParametersNotification, object: nil)

        // From the first time on it is there when the Mac starts; the menu can change it.
        if !memory.bool(forKey: "met") {
            memory.set(true, forKey: "met")
            try? SMAppService.mainApp.register()
        }
    }

    /// A key of the clock.
    func userContentController(_ all: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let key = message.body as? String, !server.order(key) else { return }
        if key == "play" { server.order(key, within: 60) }
        openOnda()
    }

    private func load() { page.load(URLRequest(url: URL(string: "onda://clock/clock.html")!)) }
    func webViewWebContentProcessDidTerminate(_ view: WKWebView) { load() }

    private func show() {
        let state = String(decoding: store.json, as: UTF8.self)
        page.callAsyncJavaScript(
            "window.show?.(JSON.parse(state))", arguments: ["state": state], in: nil, in: .page)
    }

    /// Kept by its top left corner, which stays still when the size changes.
    private func place() -> NSRect {
        let screen = (NSScreen.screens.first ?? NSScreen.main)?.frame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        // At first under two rows of widgets, in the corner where macOS puts them.
        let corner =
            memory.string(forKey: "corner").map(NSPointFromString)
            ?? NSPoint(x: screen.minX + 18, y: screen.maxY - 424)
        var box = NSRect(x: corner.x, y: corner.y - size.size.height, width: size.size.width, height: size.size.height)
        let room = (NSScreen.screens.first { $0.frame.intersects(box) })?.visibleFrame ?? screen
        box.origin.x = max(room.minX, min(box.minX, room.maxX - box.width))
        box.origin.y = max(room.minY, min(box.minY, room.maxY - box.height))
        return box
    }

    @objc private func moved() {
        let corner = NSPoint(x: window.frame.minX, y: window.frame.maxY)
        memory.set(NSStringFromPoint(corner), forKey: "corner")
    }
    @objc private func back() { window.setFrame(place(), display: true) }

    // MARK: the menu

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        func add(_ title: String, _ action: Selector, on: Bool = false, _ what: Any? = nil) {
            let item = menu.addItem(withTitle: title, action: action, keyEquivalent: "")
            item.target = self
            item.state = on ? .on : .off
            item.representedObject = what
        }
        add("Apri Onda", #selector(openOnda))
        menu.addItem(.separator())
        for one in Size.allCases { add(one.name, #selector(resize(_:)), on: one == size, one.rawValue) }
        menu.addItem(.separator())
        add("Apri quando accendo il Mac", #selector(atLogin), on: SMAppService.mainApp.status == .enabled)
        add("Chiudi l'orologio", #selector(NSApplication.terminate(_:)))
        menu.items.last?.target = NSApp
    }

    @objc private func resize(_ item: NSMenuItem) {
        moved()
        size = Size(rawValue: item.representedObject as? String ?? "") ?? .large
        window.setFrame(place(), display: true)
    }

    @objc private func atLogin() {
        do {
            if SMAppService.mainApp.status == .enabled { try SMAppService.mainApp.unregister() }
            else { try SMAppService.mainApp.register() }
        } catch {
            SMAppService.openSystemSettingsLoginItems()
        }
    }

    /// The Onda that was installed from the browser, or else its page.
    @objc private func openOnda() {
        let apps = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Applications/Chrome Apps.localized")
        let own = (try? FileManager.default.contentsOfDirectory(at: apps, includingPropertiesForKeys: nil))?
            .first { $0.pathExtension == "app" && $0.lastPathComponent.hasPrefix("Onda") }
        NSWorkspace.shared.open(own ?? home)
    }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
