// Trader Workstation — native macOS wrapper.
// Starts the bundled Node data server, shows the Workstation and Market Pulse pages in native windows,
// and stops the server on quit. Paper trading only; the pages never send real orders.
import Cocoa
import WebKit
import UserNotifications

let PORT = 8781
let BASE = "http://localhost:\(PORT)"

// MARK: - Node data server

final class DataServer {
    private var proc: Process?
    private(set) var log = ""

    static func findNode() -> String? {
        let fm = FileManager.default, home = NSHomeDirectory()
        var candidates = [
            ProcessInfo.processInfo.environment["TW_NODE"] ?? "",
            "__BUILD_NODE__",
            "\(home)/.local/node/bin/node", "/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node",
        ]
        if let nvm = try? fm.contentsOfDirectory(atPath: "\(home)/.nvm/versions/node") {
            candidates += nvm.sorted().reversed().map { "\(home)/.nvm/versions/node/\($0)/bin/node" }
        }
        if let p = candidates.first(where: { !$0.isEmpty && fm.isExecutableFile(atPath: $0) }) { return p }
        // last resort: ask a login shell
        let sh = Process(); sh.executableURL = URL(fileURLWithPath: "/bin/zsh"); sh.arguments = ["-lc", "command -v node"]
        let pipe = Pipe(); sh.standardOutput = pipe; try? sh.run(); sh.waitUntilExit()
        let out = String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return fm.isExecutableFile(atPath: out) ? out : nil
    }

    static func isUp() -> Bool {
        guard let url = URL(string: "\(BASE)/glass.css") else { return false }
        var req = URLRequest(url: url); req.timeoutInterval = 0.6
        let sem = DispatchSemaphore(value: 0); var ok = false
        URLSession.shared.dataTask(with: req) { _, resp, _ in ok = (resp as? HTTPURLResponse)?.statusCode == 200; sem.signal() }.resume()
        _ = sem.wait(timeout: .now() + 1); return ok
    }

    /// Starts the server unless one is already answering. Returns nil on success, or an error message.
    func start() -> String? {
        if DataServer.isUp() { log = "Using a Trader Workstation server that was already running."; return nil }
        guard let node = DataServer.findNode() else {
            return "Node.js was not found. Install Node (nodejs.org), or set TW_NODE to its path, then open the app again."
        }
        guard let web = Bundle.main.resourceURL?.appendingPathComponent("web") else { return "The app's web files are missing." }
        let p = Process()
        p.executableURL = URL(fileURLWithPath: node)
        p.arguments = [web.appendingPathComponent("serve.js").path]
        p.currentDirectoryURL = web
        var env = ProcessInfo.processInfo.environment; env["PORT"] = String(PORT); p.environment = env
        let pipe = Pipe(); p.standardOutput = pipe; p.standardError = pipe
        pipe.fileHandleForReading.readabilityHandler = { [weak self] h in
            if let s = String(data: h.availableData, encoding: .utf8) { self?.log += s }
        }
        do { try p.run() } catch { return "Could not start the data server: \(error.localizedDescription)" }
        proc = p
        for _ in 0..<60 { if DataServer.isUp() { return nil }; if !p.isRunning { break }; Thread.sleep(forTimeInterval: 0.15) }
        return p.isRunning ? nil : "The data server stopped right away.\n\n\(log.suffix(600))"
    }

    func stop() { if let p = proc, p.isRunning { p.terminate() }; proc = nil }
}

// MARK: - Browser window

final class PageWindow: NSWindowController, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandler {
    let web: WKWebView
    private var downloadDest: [ObjectIdentifier: URL] = [:]

    init(path: String, title: String, frameName: String) {
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()                       // keeps paper trades, alerts, watchlist between launches
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = true
        let ucc = WKUserContentController()
        // Mark the page as running in the app, and route web Notifications to native macOS notifications.
        let shim = """
        document.documentElement.classList.add('desktop-app');
        (function(){
          function N(title, opts){ try{ window.webkit.messageHandlers.notify.postMessage({title:String(title||''), body:String((opts&&opts.body)||'')}); }catch(e){} }
          N.permission = 'granted';
          N.requestPermission = function(cb){ if (cb) cb('granted'); return Promise.resolve('granted'); };
          window.Notification = N;
        })();
        """
        ucc.addUserScript(WKUserScript(source: shim, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        cfg.userContentController = ucc
        web = WKWebView(frame: .zero, configuration: cfg)
        web.setValue(false, forKey: "drawsBackground")          // let the page's own background show, no white flash
        web.allowsBackForwardNavigationGestures = true
        web.allowsMagnification = true

        let win = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1500, height: 940),
                           styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        win.title = title
        win.appearance = NSAppearance(named: .darkAqua)
        win.titlebarAppearsTransparent = true
        win.backgroundColor = NSColor(red: 0.02, green: 0.03, blue: 0.05, alpha: 1)
        win.minSize = NSSize(width: 900, height: 600)
        win.contentView = web
        win.setFrameAutosaveName(frameName)
        if !win.setFrameUsingName(frameName) { win.center() }
        win.tabbingMode = .preferred
        super.init(window: win)
        ucc.add(self, name: "notify")
        web.navigationDelegate = self
        web.uiDelegate = self
        load(path)
    }
    required init?(coder: NSCoder) { fatalError() }

    func load(_ path: String) { if let u = URL(string: BASE + path) { web.load(URLRequest(url: u)) } }

    // Native notifications + Dock bounce for alerts from the page
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let d = m.body as? [String: Any] else { return }
        let content = UNMutableNotificationContent()
        content.title = d["title"] as? String ?? "Trader Workstation"
        content.body = d["body"] as? String ?? ""
        content.sound = .default
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
        NSApp.requestUserAttention(.informationalRequest)
    }

    // Links: our own pages stay in the app; everything else (news stories) opens in the default browser.
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if a.shouldPerformDownload { decisionHandler(.download); return }
        if let u = a.request.url, isRobinhood(u) { (NSApp.delegate as? AppDelegate)?.showRobinhood(u); decisionHandler(.cancel); return }
        if let u = a.request.url, let host = u.host, !(host == "localhost" || host == "127.0.0.1"), a.navigationType == .linkActivated {
            NSWorkspace.shared.open(u); decisionHandler(.cancel); return
        }
        decisionHandler(.allow)
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url {
            if isRobinhood(u) { (NSApp.delegate as? AppDelegate)?.showRobinhood(u) }
            else if u.host == "localhost" || u.host == "127.0.0.1" { w.load(a.request) } else { NSWorkspace.shared.open(u) }
        }
        return nil
    }
    func webView(_ w: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ w: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

    // Exports (CSV, backup JSON) go to Downloads
    func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String, completionHandler: @escaping (URL?) -> Void) {
        let dir = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
        var dest = dir.appendingPathComponent(name), n = 1
        while FileManager.default.fileExists(atPath: dest.path) {
            let ext = (name as NSString).pathExtension, stem = (name as NSString).deletingPathExtension
            dest = dir.appendingPathComponent("\(stem) (\(n))" + (ext.isEmpty ? "" : ".\(ext)")); n += 1
        }
        downloadDest[ObjectIdentifier(d)] = dest
        completionHandler(dest)
    }
    func downloadDidFinish(_ d: WKDownload) {
        if let u = downloadDest.removeValue(forKey: ObjectIdentifier(d)) { NSWorkspace.shared.activateFileViewerSelecting([u]) }
    }

    // JavaScript alert / confirm / file picker
    func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage msg: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = msg; a.addButton(withTitle: "OK"); a.beginSheetModal(for: window!) { _ in completionHandler() }
    }
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage msg: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = msg; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        a.beginSheetModal(for: window!) { completionHandler($0 == .alertFirstButtonReturn) }
    }
    func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let o = NSOpenPanel(); o.allowsMultipleSelection = p.allowsMultipleSelection; o.canChooseDirectories = false
        o.beginSheetModal(for: window!) { completionHandler($0 == .OK ? o.urls : nil) }
    }
    func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { showOffline(e) }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { showOffline(e) }
    private func showOffline(_ e: Error) {
        let html = """
        <body style="background:#05070d;color:#e3eaf3;font:14px -apple-system;display:grid;place-items:center;height:100vh;margin:0">
        <div style="text-align:center;max-width:420px"><h2>Can't reach the data server</h2>
        <p style="color:#8b98a9">\(e.localizedDescription)</p><p style="color:#8b98a9">Choose <b>View → Restart Data Server</b>, or quit and reopen the app.</p></div></body>
        """
        web.loadHTMLString(html, baseURL: nil)
    }
}

// MARK: - App

func isRobinhood(_ u: URL) -> Bool { guard u.scheme == "https", let h = u.host else { return false }; return h == "robinhood.com" || h.hasSuffix(".robinhood.com") }

// MARK: - Robinhood window
// A plain browser window pointed at robinhood.com. Nothing is injected into it and the app never reads it:
// you sign in with Robinhood yourself and place every order with your own clicks.
final class RobinhoodWindow: NSWindowController, WKNavigationDelegate, WKUIDelegate {
    let web: WKWebView
    init() {
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()                       // stay signed in between launches
        cfg.applicationNameForUserAgent = "Version/17.6 Safari/605.1.15"
        web = WKWebView(frame: .zero, configuration: cfg)
        web.allowsBackForwardNavigationGestures = true
        let win = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 620, height: 900),
                           styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        win.title = "Robinhood · you sign in and place orders yourself"
        win.minSize = NSSize(width: 420, height: 500)
        win.contentView = web
        win.setFrameAutosaveName("RobinhoodWindow")
        if !win.setFrameUsingName("RobinhoodWindow") { win.center() }
        win.isReleasedWhenClosed = false
        super.init(window: win)
        web.navigationDelegate = self; web.uiDelegate = self
    }
    required init?(coder: NSCoder) { fatalError() }
    func go(_ u: URL) { web.load(URLRequest(url: u)) }
    // The window itself only ever shows robinhood.com; any other site opens in your normal browser.
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if a.targetFrame?.isMainFrame ?? true, let u = a.request.url, u.scheme != "about", !isRobinhood(u) {
            NSWorkspace.shared.open(u); decisionHandler(.cancel); return
        }
        decisionHandler(.allow)
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url { if isRobinhood(u) { w.load(a.request) } else { NSWorkspace.shared.open(u) } }
        return nil
    }
    func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage msg: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = msg; a.runModal(); completionHandler()
    }
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage msg: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = msg; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel"); completionHandler(a.runModal() == .alertFirstButtonReturn)
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    var robinhood: RobinhoodWindow?
    func showRobinhood(_ url: URL?) {
        let first = robinhood == nil
        if first { robinhood = RobinhoodWindow() }
        guard let r = robinhood else { return }
        if let u = url { r.go(u) } else if r.web.url == nil { r.go(URL(string: "https://robinhood.com/")!) }
        r.showWindow(nil)
        if first || !(r.window?.isVisible ?? false) { tileSideBySide() }
        r.window?.orderFront(nil)
    }
    @objc func openRobinhood() { showRobinhood(nil) }
    @objc func showQuant() { if let c = current { c.load("/quant") } else { open("/quant", title: "Quant Lab", frame: "QuantWindow") } }
    @objc func tileSideBySide() {
        guard let r = robinhood?.window, let main = (current ?? windows.first)?.window, let vf = (main.screen ?? NSScreen.main)?.visibleFrame else { return }
        let rw = max(440, min(680, vf.width * 0.36))
        main.setFrame(NSRect(x: vf.minX, y: vf.minY, width: vf.width - rw, height: vf.height), display: true, animate: true)
        r.setFrame(NSRect(x: vf.maxX - rw, y: vf.minY, width: rw, height: vf.height), display: true, animate: true)
        r.orderFront(nil); main.makeKeyAndOrderFront(nil)
    }
    let server = DataServer()
    var windows: [PageWindow] = []

    func applicationDidFinishLaunching(_ n: Notification) {
        buildMenu()
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
        // Splash while the server starts
        let splash = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 360, height: 140), styleMask: [.titled], backing: .buffered, defer: false)
        splash.appearance = NSAppearance(named: .darkAqua); splash.titlebarAppearsTransparent = true; splash.title = ""
        let label = NSTextField(labelWithString: "Starting Trader Workstation…"); label.font = .systemFont(ofSize: 15, weight: .semibold)
        label.frame = NSRect(x: 0, y: 55, width: 360, height: 24); label.alignment = .center
        splash.contentView?.addSubview(label); splash.center(); splash.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        DispatchQueue.global().async {
            let err = self.server.start()
            DispatchQueue.main.async {
                splash.orderOut(nil)
                if let err = err {
                    let a = NSAlert(); a.messageText = "Trader Workstation couldn't start"; a.informativeText = err; a.alertStyle = .critical
                    a.addButton(withTitle: "Quit"); a.runModal(); NSApp.terminate(nil); return
                }
                self.open("/terminal", title: "Trader Workstation", frame: "WorkstationWindow")
            }
        }
    }

    @discardableResult func open(_ path: String, title: String, frame: String) -> PageWindow {
        let w = PageWindow(path: path, title: title, frameName: frame)
        windows.append(w); w.showWindow(nil); w.window?.makeKeyAndOrderFront(nil)
        NotificationCenter.default.addObserver(forName: NSWindow.willCloseNotification, object: w.window, queue: .main) { [weak self, weak w] _ in
            self?.windows.removeAll { $0 === w }
        }
        return w
    }
    var current: PageWindow? { windows.first { $0.window == NSApp.keyWindow } ?? windows.last }

    @objc func showTerminal() { if let c = current { c.load("/terminal") } else { open("/terminal", title: "Trader Workstation", frame: "WorkstationWindow") } }
    @objc func showWorkstation() { if let c = current { c.load("/") } else { open("/", title: "Trader Workstation", frame: "WorkstationWindow") } }
    @objc func showPulse() { if let c = current { c.load("/pulse") } else { open("/pulse", title: "Market Pulse", frame: "PulseWindow") } }
    @objc func newWorkstationWindow() { open("/", title: "Trader Workstation", frame: "WorkstationWindow2") }
    @objc func newPulseWindow() { open("/pulse", title: "Market Pulse", frame: "PulseWindow") }
    @objc func reload() { current?.web.reload() }
    @objc func back() { current?.web.goBack() }
    @objc func forward() { current?.web.goForward() }
    @objc func zoomIn() { if let w = current?.web { w.pageZoom = min(2, w.pageZoom + 0.1) } }
    @objc func zoomOut() { if let w = current?.web { w.pageZoom = max(0.5, w.pageZoom - 0.1) } }
    @objc func zoomReset() { current?.web.pageZoom = 1 }
    @objc func openInBrowser() { NSWorkspace.shared.open(URL(string: BASE + (current?.web.url?.path ?? "/"))!) }
    @objc func restartServer() {
        server.stop()
        DispatchQueue.global().async {
            Thread.sleep(forTimeInterval: 0.4); let err = self.server.start()
            DispatchQueue.main.async {
                if let err = err { let a = NSAlert(); a.messageText = "Restart failed"; a.informativeText = err; a.runModal() }
                else { self.windows.forEach { $0.web.reload() } }
            }
        }
    }

    func applicationShouldHandleReopen(_ s: NSApplication, hasVisibleWindows v: Bool) -> Bool { if !v { showTerminal() }; return true }
    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { false }
    func applicationWillTerminate(_ n: Notification) { server.stop() }

    private func item(_ t: String, _ sel: Selector?, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
        let i = NSMenuItem(title: t, action: sel, keyEquivalent: key); i.keyEquivalentModifierMask = mods; i.target = sel == nil ? nil : self; return i
    }
    private func buildMenu() {
        let main = NSMenu()
        let app = NSMenu(); let appItem = NSMenuItem(); appItem.submenu = app; main.addItem(appItem)
        app.addItem(NSMenuItem(title: "About Trader Workstation", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: ""))
        app.addItem(.separator())
        app.addItem(NSMenuItem(title: "Hide Trader Workstation", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h"))
        app.addItem(NSMenuItem(title: "Quit Trader Workstation", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))

        let file = NSMenu(title: "File"); let fileItem = NSMenuItem(); fileItem.submenu = file; main.addItem(fileItem)
        file.addItem(item("New Workstation Window", #selector(newWorkstationWindow), "n"))
        file.addItem(item("New Market Pulse Window", #selector(newPulseWindow), "n", [.command, .shift]))
        file.addItem(.separator())
        file.addItem(NSMenuItem(title: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w"))

        let edit = NSMenu(title: "Edit"); let editItem = NSMenuItem(); editItem.submenu = edit; main.addItem(editItem)
        edit.addItem(NSMenuItem(title: "Undo", action: Selector(("undo:")), keyEquivalent: "z"))
        edit.addItem(NSMenuItem(title: "Redo", action: Selector(("redo:")), keyEquivalent: "Z"))
        edit.addItem(.separator())
        edit.addItem(NSMenuItem(title: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x"))
        edit.addItem(NSMenuItem(title: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c"))
        edit.addItem(NSMenuItem(title: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v"))
        edit.addItem(NSMenuItem(title: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a"))

        let view = NSMenu(title: "View"); let viewItem = NSMenuItem(); viewItem.submenu = view; main.addItem(viewItem)
        view.addItem(item("Home (agents at work)", #selector(showTerminal), "t"))
        view.addItem(item("Workstation", #selector(showWorkstation), "1"))
        view.addItem(item("Market Pulse", #selector(showPulse), "2"))
        view.addItem(item("Quant Lab", #selector(showQuant), "3"))
        view.addItem(item("Robinhood (side by side)", #selector(openRobinhood), "4"))
        view.addItem(item("Tile Side by Side", #selector(tileSideBySide), "t", [.command, .shift]))
        view.addItem(.separator())
        view.addItem(item("Reload", #selector(reload), "r"))
        view.addItem(item("Back", #selector(back), "["))
        view.addItem(item("Forward", #selector(forward), "]"))
        view.addItem(.separator())
        view.addItem(item("Zoom In", #selector(zoomIn), "+"))
        view.addItem(item("Zoom Out", #selector(zoomOut), "-"))
        view.addItem(item("Actual Size", #selector(zoomReset), "0"))
        view.addItem(.separator())
        view.addItem(item("Open in Browser", #selector(openInBrowser), "o", [.command, .shift]))
        view.addItem(item("Restart Data Server", #selector(restartServer)))
        view.addItem(NSMenuItem(title: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f"))
        view.items.last?.keyEquivalentModifierMask = [.command, .control]

        let win = NSMenu(title: "Window"); let winItem = NSMenuItem(); winItem.submenu = win; main.addItem(winItem)
        win.addItem(NSMenuItem(title: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m"))
        win.addItem(NSMenuItem(title: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: ""))
        NSApp.windowsMenu = win
        NSApp.mainMenu = main
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
