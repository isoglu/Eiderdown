// Shared by the app and the Quick Look extension: the web view, its files, and reading Markdown from disk.
import UniformTypeIdentifiers
import WebKit

/// Your own style sheet and plugins.
let support = URL.applicationSupportDirectory.appending(path: "Eiderdown").standardizedFileURL

/// Serves eiderdown://app/… from the app bundle, eiderdown://app/@/… from disk (images only) and eiderdown://app/~/… from your own folder.
final class Assets: NSObject, WKURLSchemeHandler {
    private var live = Set<ObjectIdentifier>()
    /// Where a picture is that does not lie where the link says: the app looks through the open folder.
    @MainActor static var elsewhere: (String) -> URL? = { _ in nil }
    static let web: URL = {
        let b = Bundle.main.bundleURL // the extension lives in Eiderdown.app/Contents/PlugIns and uses the app's copy
        let app = b.pathExtension == "appex" ? b.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent() : b
        return app.appending(path: "Contents/Resources/web").standardizedFileURL // as below: a downloaded app runs from /private/var, which this shortens
    }()

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        let id = ObjectIdentifier(task), url = task.request.url!, path = url.path(percentEncoded: false)
        live.insert(id)
        let local = path.hasPrefix("/@/"), own = path.hasPrefix("/~/")
        let file = (local ? URL(filePath: String(path.dropFirst(2))) : own ? support.appending(path: String(path.dropFirst(3))) : Self.web.appending(path: path)).standardizedFileURL
        let type = UTType(filenameExtension: file.pathExtension)
        let allowed = local ? type?.conforms(to: .image) == true : file.path.hasPrefix((own ? support : Self.web).path + "/")
        Task { @MainActor in
            let from = !local || FileManager.default.fileExists(atPath: file.path) ? file : Self.elsewhere(file.path) ?? file
            let data = allowed ? await Task.detached { try? Data(contentsOf: from) }.value : nil
            guard live.remove(id) != nil else { return } // the page went away meanwhile
            let mime = ["js": "text/javascript", "woff2": "font/woff2"][file.pathExtension] ?? type?.preferredMIMEType ?? "application/octet-stream"
            task.didReceive(HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200, httpVersion: nil, headerFields: ["Content-Type": mime, "Access-Control-Allow-Origin": "*"])!)
            if let data { task.didReceive(data) }
            task.didFinish()
        }
    }
    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) { live.remove(ObjectIdentifier(task)) }
}

final class WebView: WKWebView {
    var more: () -> [NSMenuItem] = { [] }
    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
        super.willOpenMenu(menu, with: event)
        // these act on the page as a website and would do nothing here
        menu.items.removeAll { ["WKMenuItemIdentifierReload", "WKMenuItemIdentifierGoBack", "WKMenuItemIdentifierGoForward", "WKMenuItemIdentifierOpenLinkInNewWindow", "WKMenuItemIdentifierDownloadLinkedFile", "WKMenuItemIdentifierDownloadImage", "WKMenuItemIdentifierOpenImageInNewWindow"].contains($0.identifier?.rawValue) }
        let extra = more()
        if !extra.isEmpty { menu.addItem(.separator()); extra.forEach(menu.addItem) }
    }
}

/// A web view on one of our two pages. It can never navigate away from it.
final class Page: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    /// --bg in style.css
    static let background = NSColor(name: nil) { $0.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? NSColor(srgbRed: 28 / 255, green: 28 / 255, blue: 30 / 255, alpha: 1) : .white }
    let view: WebView
    var onMessage: ([String: Any]) -> Void = { _ in }
    /// Answers the page's questions about other files. The app replaces this; Quick Look looks beside the file.
    var answer: (String, [String: Any]) async -> Any? = { _, _ in nil }
    /// For a file on its own: notes and literature files in the same folder.
    static func beside(_ dir: URL) -> (String, [String: Any]) async -> Any? {
        { kind, q in
            if kind == "bib" { return bib(q["names"] as? [String] ?? [], [dir]) }
            guard kind == "note", let t = q["target"] as? String ?? (q["href"] as? String)?.removingPercentEncoding else { return nil }
            return [t, t + ".md"].lazy.compactMap { note(dir.appending(path: $0)) }.first
        }
    }
    static func note(_ u: URL) -> [String: Any]? {
        guard ["md", "markdown", "mdown", "mkd", "mdx", "eider"].contains(u.pathExtension.lowercased()), let d = try? Data(contentsOf: u), let (t, _) = decode(d) else { return nil }
        return ["path": u.path, "text": t]
    }
    /// The named .bib files, or every one beside the document.
    static func bib(_ names: [String], _ dirs: [URL]) -> String? {
        let files = names.isEmpty ? dirs.lazy.compactMap { d in (try? FileManager.default.contentsOfDirectory(at: d, includingPropertiesForKeys: nil))?.filter { $0.pathExtension.lowercased() == "bib" }.sorted { $0.path < $1.path } }.first { !$0.isEmpty } ?? []
            : names.compactMap { n in dirs.map { n.hasPrefix("/") ? URL(filePath: n) : $0.appending(path: n) }.first { $0.pathExtension.lowercased() == "bib" && FileManager.default.fileExists(atPath: $0.path) } }
        let text = files.compactMap { (try? Data(contentsOf: $0)).flatMap(decode)?.0 }.joined(separator: "\n")
        return text.isEmpty ? nil : text
    }
    private(set) var ready = false
    private var waiting: [CheckedContinuation<Void, Never>] = []

    init(_ name: String, frame: NSRect = .zero) {
        let c = WKWebViewConfiguration()
        c.setURLSchemeHandler(Assets(), forURLScheme: "eiderdown")
        c.websiteDataStore = .nonPersistent()
        view = WebView(frame: frame, configuration: c)
        super.init()
        c.userContentController.add(Weak(self), name: "eider")
        c.userContentController.addUserScript(WKUserScript(source: "for (const t of ['error', 'unhandledrejection', 'securitypolicyviolation']) addEventListener(t, e => e.target.src || webkit.messageHandlers.eider.postMessage({ type: 'error', text: `${t}: ${e.message ?? e.reason ?? e.violatedDirective + ' ' + e.blockedURI}` }), true)", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        view.navigationDelegate = self
        view.underPageBackgroundColor = Self.background
        view.load(URLRequest(url: URL(string: "eiderdown://app/\(name).html")!))
    }
    /// The content controller retains its handler; this breaks the cycle.
    private final class Weak: NSObject, WKScriptMessageHandler {
        weak var page: Page?
        init(_ p: Page) { page = p }
        func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { page?.userContentController(c, didReceive: m) }
    }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let body = m.body as? [String: Any] else { return }
        if body["type"] as? String == "ready" {
            ready = true
            waiting.forEach { $0.resume() }
            waiting = []
        } else if body["type"] as? String == "ask" {
            Task { @MainActor in
                let a = await answer(body["kind"] as? String ?? "", body) ?? NSNull()
                _ = try? await call("eider.answer(id, value)", ["id": body["id"] ?? 0, "value": a])
            }
        } else if body["type"] as? String == "error" { NSLog("Eiderdown page: %@", body["text"] as? String ?? "") } else { onMessage(body) }
    }
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction) async -> WKNavigationActionPolicy {
        a.request.url?.absoluteString.hasPrefix("eiderdown://app/") == true && a.targetFrame?.isMainFrame == true && !ready ? .allow : .cancel
    }
    @discardableResult @MainActor
    func call(_ js: String, _ args: [String: Any] = [:]) async throws -> Any? {
        if !ready { await withCheckedContinuation { waiting.append($0) } }
        do { return try await view.callAsyncJavaScript(js, arguments: args, contentWorld: .page) } catch let e as NSError {
            // the page's own words, not "a JavaScript exception occurred"
            guard let said = e.userInfo["WKJavaScriptExceptionMessage"] as? String else { throw e }
            throw NSError(domain: e.domain, code: e.code, userInfo: e.userInfo.merging([NSLocalizedDescriptionKey: said.hasPrefix("Error: ") ? String(said.dropFirst(7)) : said]) { $1 })
        }
    }
}

/// UTF-8 if it is valid UTF-8, otherwise whatever the system recognises, so saving can use the same encoding.
func decode(_ data: Data) -> (String, String.Encoding)? {
    if let s = String(data: data, encoding: .utf8) {
        let bom = data.starts(with: [0xEF, 0xBB, 0xBF]) && !s.unicodeScalars.starts(with: ["\u{FEFF}"]) // some systems drop it
        return (bom ? "\u{FEFF}" + s : s, .utf8)
    }
    var s: NSString?
    let e = NSString.stringEncoding(for: data, encodingOptions: [:], convertedString: &s, usedLossyConversion: nil)
    return s.map { ($0 as String, String.Encoding(rawValue: e)) }
}
