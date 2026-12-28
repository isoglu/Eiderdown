// The map of the folder: which notes link to which. Library.web finds the links, graph.js draws them.
import AppKit

@MainActor final class Graph: NSObject, NSWindowDelegate {
    private(set) static var live: Graph?
    let page = Page("page", frame: NSRect(x: 0, y: 0, width: 900, height: 700)), window: NSWindow
    private weak var editor: Editor?
    private var whole = false, web: (key: String, root: URL?, files: [File], near: [[Int]])?, work: Task<Void, Never>?

    static func show() {
        if live == nil { live = Graph() }
        live!.window.makeKeyAndOrderFront(nil)
        live!.window.makeFirstResponder(live!.page.view) // for the keys that zoom
        live!.draw()
    }
    private override init() {
        window = NSWindow(contentRect: page.view.frame, styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        editor = NSApp.mainWindow?.windowController as? Editor ?? NSApp.orderedWindows.lazy.compactMap { $0.windowController as? Editor }.first
        super.init()
        window.title = "Graph"
        window.isReleasedWhenClosed = false
        window.tabbingMode = .disallowed
        window.minSize = NSSize(width: 360, height: 280)
        window.backgroundColor = Page.background
        window.contentView = page.view
        window.delegate = self
        window.center()
        if headless { window.setFrameOrigin(NSPoint(x: -5000, y: 0)) } else { window.setFrameAutosaveName("graph") }
        page.onMessage = { [weak self] m in
            if let id = m["id"] as? String { self?.open(id, tab: m["tab"] as? Bool ?? false) } else if m["type"] as? String == "scope" { self?.whole = m["whole"] as? Bool ?? false; self?.draw() }
        }
        NotificationCenter.default.addObserver(self, selector: #selector(front), name: NSWindow.didBecomeMainNotification, object: nil)
    }
    @objc private func front(_ n: Notification) { if let e = (n.object as? NSWindow)?.windowController as? Editor { follow(e) } }
    func follow(_ e: Editor) { editor = e; draw() }
    func windowDidBecomeKey(_ n: Notification) { if let web, web.key != key { draw() } }
    func windowWillClose(_ n: Notification) { work?.cancel(); Graph.live = nil }

    private func open(_ id: String, tab: Bool) {
        guard let u = Library.shared.root?.appending(path: id) else { return }
        if editor?.side.current.flatMap(Library.shared.rel) == nil { whole = true } // it stood in for a missing note; a click must not switch the map
        if let editor, editor.document != nil { editor.side.open(u, nil, tab) } else { (NSDocumentController.shared as! Documents).show(u) }
    }
    private var key: String { "\(Library.shared.version)|\(Library.shared.listed)" }
    /// First with the links already known, so a click answers at once, then again if notes have changed since.
    private func draw() {
        work?.cancel()
        work = Task {
            let lib = Library.shared
            if web?.root != lib.root { web = nil }
            await send()
            while !Task.isCancelled, web == nil, lib.busy { try? await Task.sleep(for: .milliseconds(100)) }
            let now = key
            if Task.isCancelled || web?.key == now { return }
            let w = await lib.web()
            if Task.isCancelled { return }
            web = (now, lib.root, w.files, w.near)
            await send()
        }
    }
    private func send() async {
        let lib = Library.shared, web = web ?? ("", nil, [], []), rel = editor?.side.current.flatMap(lib.rel), here = rel.flatMap { r in web.files.firstIndex { $0.rel == r } }, all = whole || here == nil, notes = lib.notes, titles = prefs.bool(forKey: "titles")
        var (show, edges, text) = await Task.detached { Self.pick(web.near, all ? nil : here) }.value
        if Task.isCancelled { return }
        if lib.root == nil { text = "Open a folder to see how its notes link to each other." } else if web.root == nil { text = "Reading the notes…" }
        let data: [String: Any] = [
            "ids": show.map { web.files[$0].rel }, "names": show.map { let f = web.files[$0]; return titles ? notes[f.rel]?.title ?? f.stem : f.stem }, "sizes": show.map { web.near[$0].count }, "edges": edges,
            "here": here.flatMap(show.firstIndex) ?? -1, "whole": all, "note": here != nil, "text": text, "look": Look.now,
        ]
        do { try await page.call("return await eider.graph(d)", ["d": data]) } catch { NSLog("Eiderdown: %@", "\(error)") }
    }
    /// The notes to show, most linked first, the links between them as pairs of places in that list, and what to say about it.
    nonisolated static func pick(_ near: [[Int]], _ here: Int?) -> (show: [Int], edges: [Int], text: String) {
        func most(_ s: some Sequence<Int>, _ n: Int) -> [Int] { Array(s.sorted { (near[$1].count, $0) < (near[$0].count, $1) }.prefix(n)) }
        func notes(_ n: Int) -> String { n == 1 ? "1 note" : "\(n.formatted()) notes" }
        let show: [Int], text: String
        if let here {
            let direct = Set(near[here]), wide = direct.union(direct.flatMap { near[$0] }).subtracting([here])
            if direct.isEmpty { text = "This note has no links to or from other notes yet." }
            else if wide.count < 300 { text = "\(notes(wide.count)) up to two links away" }
            else { text = direct.count < 300 ? "\(notes(direct.count)) linked directly" : "The \(300) most linked of \(notes(direct.count)) linked directly" }
            show = most((wide.count < 300 ? wide : Set(most(direct, 300))).union([here]), .max)
        } else {
            // shortcut: more dots than this cannot be told apart, and moving them starts to stutter
            let linked = near.indices.filter { !near[$0].isEmpty }, lone = near.count - linked.count
            show = most(linked, 3000)
            text = linked.isEmpty ? "No note in this folder links to another yet." : (linked.count > 3000 ? "The \(3000.formatted()) most linked of \(notes(linked.count))" : notes(linked.count)) + (lone > 0 ? ". \(notes(lone)) without links left out." : "")
        }
        let at = Dictionary(uniqueKeysWithValues: show.enumerated().map { ($1, $0) })
        return (show, show.enumerated().flatMap { i, n in near[n].compactMap { at[$0] }.filter { $0 > i }.flatMap { [i, $0] } }, text)
    }
}
