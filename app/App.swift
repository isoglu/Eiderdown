import AppKit
import Sparkle
import SwiftUI
import UniformTypeIdentifiers
import WebKit

@main enum Main {
    @MainActor static func main() {
        // AppKit would open the self-test's file arguments as documents, and record its abrupt exit as a crash
        prefs.register(defaults: Look.defaults)
        Assets.elsewhere = { Library.shared.attachment($0) }
        if headless { UserDefaults.standard.register(defaults: ["NSTreatUnknownArgumentsAsOpen": "NO", "ApplePersistenceIgnoreState": true]) }
        let app = NSApplication.shared
        _ = Documents() // the first instance becomes the shared document controller
        let delegate = AppDelegate()
        app.delegate = delegate
        app.mainMenu = makeMenu()
        withExtendedLifetime(delegate) { app.run() }
    }
}

/// Only a released copy names a feed. One you build yourself has no updates and stays off the network.
@MainActor let updater = headless || Bundle.main.object(forInfoDictionaryKey: "SUFeedURL") == nil ? nil : SPUStandardUpdaterController(startingUpdater: true, updaterDelegate: nil, userDriverDelegate: nil)

final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationWillFinishLaunching(_ n: Notification) {
        if let i = CommandLine.arguments.firstIndex(of: "--selftest") { return Selftest.start(Array(CommandLine.arguments.dropFirst(i + 1))) }
        if let i = CommandLine.arguments.firstIndex(of: "--export") { return Export.batch(Array(CommandLine.arguments.dropFirst(i + 1))) }
        Look.apply()
        NSDocumentController.shared.autosavingDelay = 15 // a crash copy, kept outside the file itself
        if let p = UserDefaults.standard.string(forKey: "folder"), FileManager.default.fileExists(atPath: p) { Library.shared.open(URL(filePath: p)) }
    }
    func applicationOpenUntitledFile(_ app: NSApplication) -> Bool {
        if headless { return true }
        let docs = NSDocumentController.shared as! Documents
        if let last = docs.recentDocumentURLs.first(where: { FileManager.default.fileExists(atPath: $0.path) }) { docs.show(last) } else { docs.welcome(nil) }
        return true
    }
    /// Files, folders, and eiderdown://open?path=/a/note.md&heading=Results
    func application(_ app: NSApplication, open urls: [URL]) {
        let docs = NSDocumentController.shared as! Documents
        for u in urls {
            if u.isFileURL { docs.show(u); continue }
            let q = URLComponents(url: u, resolvingAgainstBaseURL: false)?.queryItems ?? [], path = q.first { $0.name == "path" }?.value ?? ""
            guard u.host() == "open", path.hasPrefix("/"), FileManager.default.fileExists(atPath: path), noteExtensions.contains((path as NSString).pathExtension.lowercased()) else { NSSound.beep(); continue }
            docs.show(URL(filePath: path), anchor: q.first { $0.name == "heading" }?.value)
        }
    }
    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }
}

// MARK: documents

final class Documents: NSDocumentController {
    override func noteNewRecentDocumentURL(_ url: URL) { if !headless { super.noteNewRecentDocumentURL(url) } }
    override func openDocument(_ sender: Any?) {
        let p = NSOpenPanel()
        p.canChooseDirectories = true
        p.allowsMultipleSelection = true
        p.allowedContentTypes = [Document.type, .plainText, .folder]
        p.message = "Choose Markdown or Eiderdown files, or a folder to browse and search."
        p.begin { if $0 == .OK { p.urls.forEach { self.show($0) } } }
    }
    override func typeForContents(of url: URL) throws -> String { url.pathExtension.lowercased() == "eider" ? Document.eider.identifier : try super.typeForContents(of: url) }
    override func openDocument(withContentsOf url: URL, display: Bool, completionHandler done: @escaping (NSDocument?, Bool, (any Error)?) -> Void) {
        if url.pathExtension.lowercased() == "textbundle", let text = (try? FileManager.default.contentsOfDirectory(at: url, includingPropertiesForKeys: nil))?.first(where: { $0.deletingPathExtension().lastPathComponent == "text" }) {
            return super.openDocument(withContentsOf: text, display: display, completionHandler: done)
        }
        guard (try? url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true else { return super.openDocument(withContentsOf: url, display: display, completionHandler: done) }
        Library.shared.open(url)
        if documents.isEmpty {
            let readme = ["README.md", "readme.md", "index.md"].map { url.appending(path: $0) }.first { FileManager.default.fileExists(atPath: $0.path) }
            if let readme { return super.openDocument(withContentsOf: readme, display: display, completionHandler: done) }
            welcome(nil)
        }
        (NSApp.mainWindow?.windowController as? Editor)?.sidebar(.files)
        done(documents.first, true, nil)
    }
    /// Opens a file, in this window if one is given and has nothing unsaved, else as a tab.
    func show(_ url: URL, in editor: Editor? = nil, line: Int? = nil, anchor: String? = nil) {
        openDocument(withContentsOf: url, display: false) { doc, _, error in
            guard let doc = doc as? Document else { if let error { NSApp.presentError(error) }; return }
            if let open = doc.editor { open.window?.makeKeyAndOrderFront(nil) }
            else if let editor, let old = editor.document as? Document, !old.isDocumentEdited {
                doc.addWindowController(editor)
                old.close()
                editor.load()
            } else { doc.makeWindowControllers(); doc.showWindows() }
            Library.shared.watch()
            if let line { doc.editor?.go(line) } else if let anchor { doc.editor?.go(anchor) }
        }
    }
    @objc func settings(_ sender: Any?) { Look.open() }
    @objc func graph(_ sender: Any?) { Graph.show() }
    @objc func today(_ sender: Any?) { Files.today { self.show($0) } }
    @objc func undoFolder(_ sender: Any?) { Files.report { try Edits.undo() } }
    @objc func checkFolder(_ sender: Any?) { Task { present(Data(await Files.check().utf8), "Folder Check") } }
    /// Links the script inside the app to a place on the search path.
    @objc func installCommand(_ sender: Any?) {
        let tool = Bundle.main.resourceURL!.appending(path: "eiderdown"), fm = FileManager.default
        let dir = fm.isWritableFile(atPath: "/usr/local/bin") ? URL(filePath: "/usr/local/bin") : URL.homeDirectory.appending(path: ".local/bin"), to = dir.appending(path: "eiderdown")
        Files.confirm("Install the ‘eiderdown’ command?", "A link in \(dir.path) lets you type “eiderdown notes.md” or “eiderdown export pdf notes.md” in a terminal.", ["Install"]) { _ in Files.report {
            try fm.createDirectory(at: dir, withIntermediateDirectories: true)
            if (try? fm.destinationOfSymbolicLink(atPath: to.path))?.hasSuffix("Contents/Resources/eiderdown") == true { try fm.removeItem(at: to) } // only our own link; anything else there stays and is reported
            try fm.createSymbolicLink(at: to, withDestinationURL: tool)
        } }
    }
    override func validateMenuItem(_ i: NSMenuItem) -> Bool {
        switch i.action {
        case #selector(undoFolder): i.title = Edits.last.map { "Undo \($0.name)" } ?? "Undo Folder Change"; return Edits.last != nil
        case #selector(checkFolder), #selector(today): return Library.shared.root != nil
        default: return super.validateMenuItem(i)
        }
    }
    @objc func welcome(_ sender: Any?) {
        // read as content, not opened: AppKit would treat the bundled file as this document's autosave and overwrite it
        guard let url = Bundle.main.url(forResource: "Welcome", withExtension: "md"), let data = try? Data(contentsOf: url) else { return }
        present(data, "Welcome")
    }
    /// An unsaved document with this text.
    func present(_ data: Data, _ name: String) {
        let doc = Document()
        guard (try? doc.read(from: data, ofType: Document.type.identifier)) != nil else { return }
        doc.displayName = name
        addDocument(doc)
        doc.makeWindowControllers()
        doc.showWindows()
    }
}

@objc(Document) final class Document: NSDocument {
    static let type = UTType("net.daringfireball.markdown")!, eider = UTType(exportedAs: "com.isoglu.eiderdown.document", conformingTo: .plainText)
    /// In our own format. A document keeps the format it was opened in: Eiderdown never turns one into the other in place.
    private(set) var own = false
    private var kind: UTType { own ? Document.eider : Document.type }
    private(set) var text = ""
    /// The text when it was opened; what "Changes Since Opened" compares with.
    var opened = ""
    private var encoding = String.Encoding.utf8, disk = Data(), asking = false, saving: Task<Void, Never>?
    var editor: Editor? { windowControllers.first as? Editor }

    override class func isNativeType(_ type: String) -> Bool { true }
    override class var readableTypes: [String] { [type.identifier, eider.identifier, UTType.plainText.identifier] }
    override class var writableTypes: [String] { [type.identifier, eider.identifier] }
    override func writableTypes(for op: NSDocument.SaveOperationType) -> [String] { [kind.identifier] }
    override func fileNameExtension(forType t: String, saveOperation: NSDocument.SaveOperationType) -> String? { t == Document.eider.identifier ? "eider" : "md" }
    // Files here are often written by other programs at the same time, so nothing is saved until you say so.
    override class var autosavesInPlace: Bool { false }

    override func read(from data: Data, ofType type: String) throws {
        guard let (t, e) = decode(data) else { throw CocoaError(.fileReadUnknownStringEncoding) }
        (text, encoding, disk, opened, own) = (t, e, data, t, type == Document.eider.identifier)
        editor?.load() // Revert to Saved
    }
    override func data(ofType type: String) throws -> Data {
        if let d = text.data(using: encoding) { return d }
        encoding = .utf8 // a character the old encoding cannot hold
        return Data(text.utf8)
    }
    override func makeWindowControllers() { addWindowController(Editor()); editor?.load() }

    override func save(to url: URL, ofType type: String, for op: NSDocument.SaveOperationType, completionHandler done: @escaping ((any Error)?) -> Void) {
        guard let editor else { return super.save(to: url, ofType: type, for: op, completionHandler: done) }
        saving?.cancel()
        // not in a Task: when AppKit saves a copy on quitting it already holds the file, and a later super.save would wait for itself
        do { text = try editor.textNow() } catch { return done(error) } // never write a guess
        super.save(to: url, ofType: type, for: op) { error in
            if error == nil, op != .autosaveElsewhereOperation, let d = try? self.data(ofType: type) { self.disk = d; Library.shared.watch() }
            done(error)
        }
    }
    /// Eiderdown itself moved the file: AppKit's "has been moved" question on the next save would only confuse.
    var followed = false
    override func save(withDelegate delegate: Any?, didSave: Selector?, contextInfo: UnsafeMutableRawPointer?) {
        guard followed, let url = fileURL, (try? Data(contentsOf: url)) == disk else { return super.save(withDelegate: delegate, didSave: didSave, contextInfo: contextInfo) }
        followed = false
        save(to: url, ofType: kind.identifier, for: .saveOperation, delegate: delegate, didSave: didSave, contextInfo: contextInfo)
    }
    func touched() {
        updateChangeCount(.changeDone)
        guard prefs.bool(forKey: "autosave"), fileURL != nil else { return }
        saving?.cancel()
        saving = Task { try? await Task.sleep(for: .seconds(1.5)); if !Task.isCancelled, isDocumentEdited, editor?.window?.attachedSheet == nil { save(nil) } }
    }
    override func close() { super.close(); Library.shared.watch() }

    /// Another program wrote the file.
    func diskChanged() {
        guard let url = fileURL, !asking, let data = try? Data(contentsOf: url), data != disk, let (t, e) = decode(data) else { return }
        let take = { [self] in
            (text, encoding, disk) = (t, e, data)
            fileModificationDate = try? url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
            updateChangeCount(.changeCleared)
            editor?.reload(t)
            editor?.toast("Updated by another program. ⌥⌘D shows what changed.", beep: false)
        }
        guard isDocumentEdited, let window = editor?.window else { return take() }
        asking = true
        let a = NSAlert()
        a.messageText = "“\(displayName!)” was changed by another program"
        a.informativeText = "You also have unsaved changes here. Keep yours and decide when you save, or load the version on disk and lose yours."
        a.addButton(withTitle: "Keep My Changes")
        a.addButton(withTitle: "Load From Disk").hasDestructiveAction = true
        a.beginSheetModal(for: window) { r in
            self.asking = false
            if r == .alertSecondButtonReturn { take() }
        }
    }
}

// MARK: window

final class Editor: NSWindowController, NSToolbarDelegate, NSMenuItemValidation {
    let page = Page("editor", frame: NSRect(x: 0, y: 0, width: 900, height: 800)), side = SideModel()
    private(set) var comparing: String?, source = false, locked = prefs.bool(forKey: "locked")
    private let split = NSSplitViewController()
    private var back: [URL] = [], forward: [URL] = [], export: Export?
    var url: URL? { (document as? Document)?.fileURL }

    init() {
        let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1120, height: 820), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        super.init(window: w)
        let left = NSSplitViewItem(sidebarWithViewController: NSHostingController(rootView: Sidebar(model: side)))
        left.minimumThickness = 220
        left.maximumThickness = 420
        let body = NSViewController()
        body.view = NSView()
        page.view.translatesAutoresizingMaskIntoConstraints = false
        body.view.addSubview(page.view)
        NSLayoutConstraint.activate([
            page.view.topAnchor.constraint(equalTo: body.view.safeAreaLayoutGuide.topAnchor), page.view.bottomAnchor.constraint(equalTo: body.view.bottomAnchor),
            page.view.leadingAnchor.constraint(equalTo: body.view.safeAreaLayoutGuide.leadingAnchor), page.view.trailingAnchor.constraint(equalTo: body.view.trailingAnchor),
        ])
        split.addSplitViewItem(left)
        split.addSplitViewItem(NSSplitViewItem(viewController: body))
        if !headless { split.splitView.autosaveName = "sidebar" }
        w.contentViewController = split
        w.setContentSize(NSSize(width: 1120, height: 820))
        w.minSize = NSSize(width: 480, height: 320)
        w.tabbingMode = .preferred
        w.center()
        if !headless { windowFrameAutosaveName = "editor" }
        let bar = NSToolbar(identifier: "main")
        bar.delegate = self
        bar.displayMode = .iconOnly
        w.toolbar = bar
        w.toolbarStyle = .unifiedCompact
        w.titlebarAppearsTransparent = true
        w.backgroundColor = Page.background
        page.view.pageZoom = zoomLevel
        page.onMessage = { [weak self] in self?.message($0) }
        side.open = { [weak self] f, line, tab in self?.visit(f, line: line, tab: tab) }
        side.jump = { [weak self] in self?.go($0) }
        side.rename = { [weak self] in self?.renameHeading($0) }
        page.answer = { [weak self] kind, q in await self?.answer(kind, q) }
        page.view.more = { [table = tableMenu()] in let i = NSMenuItem(title: "Table", action: nil, keyEquivalent: ""); i.submenu = table.copy() as? NSMenu; return [i] }
        look()
    }
    required init?(coder: NSCoder) { fatalError() }

    func load() {
        guard let d = document as? Document else { return }
        side.current = d.fileURL.map { URL(filePath: realPath($0.path)) }
        side.outline = []
        comparing = nil
        let line = headless ? nil : url.flatMap { (prefs.dictionary(forKey: "places") as? [String: Int])?[$0.path] }
        send("eider.load({text, dir, line, lock, eider: own, me})", ["text": d.text, "own": d.own, "me": NSFullUserName(), "dir": dir, "line": line ?? 0, "lock": locked])
        Graph.live?.follow(self)
    }
    func look() { send("return eider.settings(look)", ["look": Look.now]) }
    func moved() { side.current = url.map { URL(filePath: realPath($0.path)) }; window?.title = (document as? Document)?.displayName ?? "" }
    func changed(_ paths: Set<String>) { send("eider.changed(paths)", ["paths": Array(paths)]) }
    func reload(_ t: String) { send("eider.reload(text)", ["text": t]) }
    func text() async throws -> String {
        guard let t = try await page.call("return eider.text()") as? String else { throw CocoaError(.fileWriteUnknown) }
        return t
    }
    /// The same, but the caller waits for it.
    func textNow() throws -> String {
        guard page.ready else { return (document as? Document)?.text ?? "" } // nothing can have been typed yet
        var answer: Result<Any, any Error>?
        page.view.callAsyncJavaScript("return eider.text()", in: nil, in: .page) { answer = $0 }
        let end = Date(timeIntervalSinceNow: 10)
        while answer == nil, end.timeIntervalSinceNow > 0 { RunLoop.current.run(mode: .default, before: end) }
        guard let t = try answer?.get() as? String else { throw CocoaError(.fileWriteUnknown) }
        return t
    }
    func go(_ to: Any) { send("eider.goto(to)", ["to": to]) }
    private var dir: String { url?.deletingLastPathComponent().path ?? NSHomeDirectory() }
    private func send(_ js: String, _ args: [String: Any]) { Task { do { try await page.call(js, args) } catch { NSLog("Eiderdown: %@", "\(error)") } } }

    private func message(_ m: [String: Any]) {
        switch m["type"] as? String {
        case "dirty": (document as? Document)?.touched()
        case "save": (document as? Document)?.save(nil)
        case "close": window?.performClose(nil)
        case "copy": NSPasteboard.general.clearContents(); NSPasteboard.general.setString(m["text"] as? String ?? "", forType: .string)
        case "tag": sidebar(nil); side.query = "tag:\(m["tag"] as? String ?? "")"
        case "command": if let t = m["title"] as? String { addPluginCommand(t) }
        case "place":
            guard !headless, let p = url?.path, let l = m["line"] as? Int else { break }
            var all = prefs.dictionary(forKey: "places") as? [String: Int] ?? [:]
            all[p] = l == 0 ? nil : l
            // shortcut: beyond 500 files the list starts over, enough until someone misses a position
            prefs.set(all.count > 500 ? [p: l] : all, forKey: "places")
        case "outline":
            side.outline = (m["items"] as? [[String: Any]] ?? []).enumerated().map { Heading(id: $0, level: $1["level"] as? Int ?? 1, text: $1["text"] as? String ?? "", line: $1["line"] as? Int ?? 1, number: $1["n"] as? String ?? "") }
            side.words = m["words"] as? Int ?? 0
        case "open": follow(wiki: m["wiki"] as? String, href: m["href"] as? String, tab: (m["tab"] as? Bool ?? false) != prefs.bool(forKey: "tabs"))
        default: break
        }
    }
    /// Links come from the file, so they are untrusted: web and mail open, Markdown opens here, anything else is only shown in Finder.
    private func follow(wiki: String?, href: String?, tab: Bool) {
        if let wiki {
            let parts = wiki.split(separator: "#", maxSplits: 1).map(String.init)
            if let u = Library.shared.resolve(wiki, from: url) { return visit(u, anchor: parts.count > 1 ? parts[1] : nil, tab: tab) }
            if let u = Library.shared.attachment(parts[0]) { return reveal(u) }
            if let r = Library.shared.root, case let d = r.appending(path: parts[0].trimmingCharacters(in: CharacterSet(charactersIn: "/"))), Files.isFolder(d) { sidebar(nil); side.query = "path:\(parts[0])"; return }
            return Files.offer(parts[0], beside: url, over: window!) { self.visit($0, tab: tab) }
        }
        guard let href else { return }
        if let u = URL(string: href), let s = u.scheme?.lowercased() {
            if ["http", "https", "mailto"].contains(s) { NSWorkspace.shared.open(u) } else { toast("Eiderdown does not open \(s): links") }
            return
        }
        let parts = href.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false).map { String($0).removingPercentEncoding ?? String($0) }
        guard let file = Library.shared.locate(parts[0], from: url ?? URL(filePath: dir).appending(path: "x")) ?? Library.shared.attachment(parts[0]) else { return toast("There is no file at \(parts[0])") }
        if noteExtensions.contains(file.pathExtension.lowercased()) { visit(file, anchor: parts.count > 1 ? parts[1] : nil, tab: tab) } else { reveal(file) }
    }
    /// PDFs and pictures open; anything else is only shown in Finder, so a link cannot start a program.
    private func reveal(_ u: URL) { if pictures.union(["pdf"]).contains(u.pathExtension.lowercased()) { NSWorkspace.shared.open(u) } else { NSWorkspace.shared.activateFileViewerSelecting([u]) } }
    private func visit(_ u: URL, line: Int? = nil, anchor: String? = nil, tab: Bool = false) {
        if u == url { if let line { go(line) } else if let anchor { go(anchor) }; return }
        if !tab, let url { back.append(url); forward = [] }
        (NSDocumentController.shared as! Documents).show(u, in: tab ? nil : self, line: line, anchor: anchor)
    }
    func toast(_ s: String, beep: Bool = true) {
        if beep { NSSound.beep() }
        window?.subtitle = s
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in if self?.window?.subtitle == s { self?.window?.subtitle = "" } }
    }

    /// What the page asks for: notes by name, tags, the literature file, a place for a picture.
    private func answer(_ kind: String, _ q: [String: Any]) async -> Any? {
        let lib = Library.shared, folder = URL(filePath: dir, directoryHint: .isDirectory)
        switch kind {
        case "note":
            let u = (q["target"] as? String).flatMap { lib.resolve($0, from: url) } ?? (q["href"] as? String).flatMap { lib.locate($0.removingPercentEncoding ?? $0, from: url ?? folder.appending(path: "x")) }
            return u.flatMap(Page.note)
        case "bib": return Page.bib(q["names"] as? [String] ?? [], [folder] + [lib.root, lib.vault.home].compactMap { $0 })
        case "tags": return lib.tags.map(\.name)
        case "names":
            let text = q["q"] as? String ?? "", found = text.isEmpty ? Array(lib.files.filter { ($0.rel as NSString).deletingLastPathComponent == url.flatMap(lib.rel).map { ($0 as NSString).deletingLastPathComponent } }.prefix(30)) : Library.names(text, in: lib.files)
            return found.map { f -> [String: Any] in
                let path = Library.relative(f.url, from: folder), coded = (path.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? path).replacingOccurrences(of: "(", with: "%28").replacingOccurrences(of: ")", with: "%29")
                let alone = lib.files.filter { Library.stem($0.rel) == Library.stem(f.rel) }.count == 1, wiki = "[[\(alone ? f.stem : f.own ? f.rel : (f.rel as NSString).deletingPathExtension)]]"
                return ["label": f.stem, "detail": (f.rel as NSString).deletingLastPathComponent, "wiki": wiki, "path": coded, "insert": lib.vault.markdownLinks ? "[\(f.stem)](\(coded))" : wiki]
            }
        case "write":
            guard let p = q["path"] as? String, noteExtensions.contains((p as NSString).pathExtension.lowercased()), let old = q["old"] as? String, let text = q["text"] as? String else { return nil }
            guard let c = Change(URL(filePath: p), { $0 == old ? text : nil }) else { return old == text ? true : "The note was changed meanwhile. Nothing was written." }
            do { try Edits.apply("Edit in \(c.url.lastPathComponent)", [c]); return true } catch { return error.localizedDescription }
        case "image":
            guard let url else { toast("Save the document first, so the picture has a place to go"); return nil }
            guard let d = (q["data"] as? String).flatMap({ Data(base64Encoded: $0) }) else { return nil }
            do { return try Files.addPicture(d, name: q["name"] as? String ?? "", mime: q["mime"] as? String ?? "", to: url) } catch { NSApp.presentError(error); return nil }
        default: return nil
        }
    }

    // MARK: menu actions
    @objc func insertPicture(_ s: Any?) {
        guard let url else { return toast("Save the document first, so the picture has a place to go") }
        let p = NSOpenPanel()
        p.allowedContentTypes = [.image]
        p.beginSheetModal(for: window!) { r in
            guard r == .OK, let u = p.url, let d = try? Data(contentsOf: u) else { return }
            do { self.send("eider.insert(text)", ["text": "![](\(try Files.addPicture(d, name: u.lastPathComponent, mime: "", to: url)))"]) } catch { NSApp.presentError(error) }
        }
    }
    @objc func insertTemplate(_ i: NSMenuItem) {
        guard let u = i.representedObject as? URL, let t = try? String(contentsOf: u, encoding: .utf8) else { return }
        send("eider.insert(text)", ["text": Vault.fill(t, title: name)])
    }
    @objc func toggleLock(_ s: Any?) { locked.toggle(); send("eider.set('lock', on)", ["on": locked]) }
    @objc func toggleSource(_ s: Any?) { source.toggle(); send("eider.set('source', on)", ["on": source]) }
    @objc func toggleFloat(_ s: Any?) { window!.level = window!.level == .floating ? .normal : .floating }
    @objc func changesSinceOpened(_ s: Any?) { compare("opened") { (self.document as? Document)?.opened } }
    @objc func changesSinceCommit(_ s: Any?) {
        guard let url, Git.ready else { return toast("This needs git, which comes with Apple’s command line tools") }
        compare("commit") { await Git.committed(url).flatMap(decode)?.0 }
    }
    private func compare(_ what: String, _ base: @escaping () async -> String?) {
        if comparing == what { comparing = nil; return send("eider.compare(null)", [:]) }
        Task {
            guard let text = await base() else { return toast("There is no committed version of this file") }
            let n = try? await page.call("return eider.compare(text)", ["text": text]) as? Int
            if n == 0 { _ = try? await page.call("eider.compare(null)"); comparing = nil; toast("Nothing has changed", beep: false) } else { comparing = what; toast(n == 1 ? "1 change" : "\(n ?? 0) changes", beep: false) }
        }
    }
    @objc func commit(_ s: Any?) {
        guard let url, Git.ready, let doc = document as? Document else { return toast("Save the file in a git folder first") }
        Files.ask("Commit “\(url.lastPathComponent)”", "Only this file is committed. Nothing is pushed.", "", "Commit", over: window!) { message in
            let work = { Task {
                let dir = url.deletingLastPathComponent(), a = await Git.run(["add", "--", url.lastPathComponent], in: dir)
                let c = a.ok ? await Git.run(["commit", "-m", message, "--", url.lastPathComponent], in: dir) : a
                if c.ok { self.toast("Committed", beep: false) } else { NSApp.presentError(Edits.Refused(errorDescription: String(decoding: c.out, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines))) }
            } }
            if doc.isDocumentEdited { doc.save(to: url, ofType: (doc.own ? Document.eider : Document.type).identifier, for: .saveOperation) { if $0 == nil { _ = work() } } } else { _ = work() }
        }
    }
    private func renameHeading(_ h: Heading) {
        Files.ask("Rename “\(h.text)”", "Links to this heading are updated too.", h.text, "Rename", over: window!) { new in
            guard new != h.text else { return }
            self.send("eider.renameHeading(line, text)", ["line": h.line, "text": new])
            guard let url = self.url else { return }
            let slug = { (s: String) in s.lowercased().filter { $0.isLetter || $0.isNumber || " _-".contains($0) }.replacingOccurrences(of: " ", with: "-") }
            let own = realPath(url.path)
            let changes = Set(Library.shared.backlinks(to: url).map(\.file.url)).compactMap { f in realPath(f.path) == own ? nil : Change(f) { t in
                Library.rewrite(t, #"\[\[([^\[\]|\\\n]*#[^\[\]|\\\n]+)|\]\((?:<([^<>\n]*#[^<>\n]+)>|((?:[^()\s<]|\([^()\s]*\))*#[^()\s]+))"#) { l in
                    let p = l.split(separator: "#", maxSplits: 1).map(String.init)
                    guard p.count == 2, let u = Library.shared.resolve(p[0], from: f) ?? Library.shared.locate(p[0].removingPercentEncoding ?? p[0], from: f), realPath(u.path) == own, slug(p[1].removingPercentEncoding ?? p[1]) == slug(h.text) else { return nil }
                    return p[0] + "#" + (p[1] == slug(p[1]) ? slug(new) : new)
                }
            } }
            if !changes.isEmpty { do { try Edits.apply("Rename Heading", changes); self.toast("Links updated in \(changes.count) notes", beep: false) } catch { NSApp.presentError(error) } }
        }
    }
    @objc func copyRich(_ s: Any?) {
        Task { do {
            guard let html = try await page.call("return eider.rich()") as? String else { return }
            let b = NSPasteboard.general
            b.clearContents()
            b.setString(html, forType: .html)
            b.setString(NSAttributedString(html: Data("<meta charset=utf-8>\(html)".utf8), documentAttributes: nil)?.string ?? "", forType: .string)
        } catch { toast(error.localizedDescription) } }
    }
    @objc func present(_ s: Any?) { Task { do { Slides.show(try await text(), own: own, dir: dir, title: name, answer: page.answer) } catch { NSApp.presentError(error) } } }
    /// A new Markdown file. Who wrote and checked what stays in this one.
    @objc func saveMarkdown(_ s: Any?) { save(Document.type) { _, u in try Data(((try await self.page.call("return eider.markdown()") as? String) ?? "").utf8).write(to: u, options: .atomic) } }
    private var own: Bool { (document as? Document)?.own == true }
    @objc func exportHTML(_ s: Any?) { save(.html) { try await $0.html(to: $1) } }
    @objc func goBack(_ s: Any?) { if let u = back.popLast() { if let url { forward.append(url) }; (NSDocumentController.shared as! Documents).show(u, in: self) } }
    @objc func goForward(_ s: Any?) { if let u = forward.popLast() { if let url { back.append(url) }; (NSDocumentController.shared as! Documents).show(u, in: self) } }
    @objc func editorCommand(_ s: NSMenuItem) { window?.makeFirstResponder(page.view); send("eider.run(name)", ["name": s.representedObject!]) }
    @objc func showFiles(_ s: Any?) { sidebar(.files) }
    @objc func showOutline(_ s: Any?) { sidebar(.outline) }
    @objc func showLinks(_ s: Any?) { sidebar(.links) }
    @objc func showTags(_ s: Any?) { sidebar(.tags) }
    @objc func showTasks(_ s: Any?) { sidebar(.tasks) }
    @objc func searchFolder(_ s: Any?) { sidebar(nil); side.focus += 1 }
    func sidebar(_ tab: SideModel.Tab?) {
        split.splitViewItems[0].animator().isCollapsed = false
        if let tab { side.query = ""; side.tab = tab }
    }
    private var zoomLevel: Double { get { UserDefaults.standard.object(forKey: "zoom") as? Double ?? 1 } set { UserDefaults.standard.set(newValue, forKey: "zoom"); page.view.pageZoom = newValue } }
    @objc func zoomIn(_ s: Any?) { zoomLevel = min(3, zoomLevel * 1.1) }
    @objc func zoomOut(_ s: Any?) { zoomLevel = max(0.5, zoomLevel / 1.1) }
    @objc func zoomReset(_ s: Any?) { zoomLevel = 1 }
    @objc func printPage(_ s: Any?) { run { try await $0.print(over: self.window!) } }
    @objc func exportPDF(_ s: Any?) { save(.pdf) { try await $0.pdf(to: $1) } }
    @objc func exportWord(_ s: Any?) {
        save(UTType(filenameExtension: "docx")!) { e, u in try await Export.word(self.page, title: self.name, clean: e.clean).write(to: u) }
    }
    private var name: String { (document as? Document).map { ($0.displayName as NSString).deletingPathExtension } ?? "Document" }
    private func save(_ type: UTType, _ work: @escaping (Export, URL) async throws -> Void) {
        let p = NSSavePanel()
        p.allowedContentTypes = [type]
        p.nameFieldStringValue = name
        p.directoryURL = url?.deletingLastPathComponent()
        let clean = NSButton(checkboxWithTitle: "Clean copy: no highlights, comments or to-do notes; suggestions accepted", target: nil, action: nil)
        clean.state = prefs.bool(forKey: "clean") ? .on : .off
        clean.frame.origin = NSPoint(x: 20, y: 12)
        let box = NSView(frame: NSRect(x: 0, y: 0, width: clean.frame.width + 40, height: 42))
        box.addSubview(clean)
        if type != Document.type { p.accessoryView = box }
        p.beginSheetModal(for: window!) { r in if r == .OK, let u = p.url {
            prefs.set(clean.state == .on, forKey: "clean")
 self.run { try await work($0, u); NSWorkspace.shared.activateFileViewerSelecting([u]) } } }
    }
    private func run(_ work: @escaping (Export) async throws -> Void) {
        let note = "Preparing pages…"
        window?.subtitle = note
        Task {
            defer { if window?.subtitle == note { window?.subtitle = "" } }
            do {
                export = try await Export(text: text(), own: own, dir: dir, title: name, answer: page.answer)
                try await work(export!)
            } catch { NSApp.presentError(error, modalFor: window!, delegate: nil, didPresent: nil, contextInfo: nil) }
            export = nil
        }
    }
    func validateMenuItem(_ i: NSMenuItem) -> Bool {
        switch i.action {
        case #selector(toggleLock): i.state = locked ? .on : .off
        case #selector(toggleSource): i.state = source ? .on : .off
        case #selector(toggleFloat): i.state = window?.level == .floating ? .on : .off
        case #selector(changesSinceOpened): i.state = comparing == "opened" ? .on : .off
        case #selector(changesSinceCommit): i.state = comparing == "commit" ? .on : .off
        case #selector(insertPicture), #selector(insertTemplate): return !own
        case #selector(saveMarkdown): return own
        case #selector(editorCommand) where own && !["undo", "redo", "find", "nextChange", "prevChange", "bold", "italic", "code"].contains(i.representedObject as? String): return false // Markdown’s own marks
        case #selector(editorCommand): return !locked || ["find", "foldAll", "unfoldAll", "fold", "nextChange", "prevChange"].contains(i.representedObject as? String)
        default: break
        }
        return i.action == #selector(goBack) ? !back.isEmpty : i.action == #selector(goForward) ? !forward.isEmpty : true
    }
    func toolbarDefaultItemIdentifiers(_ t: NSToolbar) -> [NSToolbarItem.Identifier] { [.toggleSidebar, .sidebarTrackingSeparator] }
    func toolbarAllowedItemIdentifiers(_ t: NSToolbar) -> [NSToolbarItem.Identifier] { toolbarDefaultItemIdentifiers(t) }
    // both items are the system's own, but macOS 26 leaves the bar empty unless this exists
    func toolbar(_ t: NSToolbar, itemForItemIdentifier i: NSToolbarItem.Identifier, willBeInsertedIntoToolbar f: Bool) -> NSToolbarItem? { nil }
}

// MARK: export

