// Paper, Word, web page and slides, from a second page off screen; also without a window, from the command line.
import AppKit
import PDFKit
import WebKit

@MainActor final class Export: NSObject {
    private let page = Page("page", frame: NSRect(x: 0, y: 0, width: 794, height: 1123)), title: String
    private var done: CheckedContinuation<Bool, Never>?, marks: [String: Any] = [:]
    let clean = prefs.bool(forKey: "clean")
    init(text: String, own: Bool = false, dir: String, title: String, answer: ((String, [String: Any]) async -> Any?)? = nil) async throws {
        self.title = title
        super.init()
        page.answer = answer ?? Page.beside(URL(filePath: dir))
        page.view.appearance = NSAppearance(named: .aqua) // paper is white in dark mode too
        marks = try await page.call("return await eider.show({text, eider: own, dir, number, clean, look})", ["text": text, "own": own, "dir": dir, "number": prefs.bool(forKey: "number"), "clean": clean, "look": Look.now]) as? [String: Any] ?? [:]
    }
    private func operation(_ info: NSPrintInfo, over window: NSWindow, panel: Bool) async -> Bool {
        // the page's own @page margins would add to these
        (info.topMargin, info.bottomMargin, info.leftMargin, info.rightMargin) = (57, 57, 57, 57)
        info.isHorizontallyCentered = false
        info.isVerticallyCentered = false
        let op = page.view.printOperation(with: info)
        op.showsPrintPanel = panel
        op.showsProgressPanel = panel
        op.jobTitle = title
        op.view?.frame = NSRect(origin: .zero, size: info.paperSize)
        return await withCheckedContinuation {
            done = $0
            op.runModal(for: window, delegate: self, didRun: #selector(didRun), contextInfo: nil)
        }
    }
    @objc private func didRun(_ op: NSPrintOperation, success: Bool, info: UnsafeMutableRawPointer?) { done?.resume(returning: success); done = nil }

    func print(over window: NSWindow) async throws { _ = await operation(NSPrintInfo.shared.copy() as! NSPrintInfo, over: window, panel: true) }
    func pdf(to url: URL) async throws {
        let info = NSPrintInfo.shared.copy() as! NSPrintInfo
        info.jobDisposition = .save
        info.dictionary()[NSPrintInfo.AttributeKey.jobSavingURL] = url
        let host = NSApp.mainWindow ?? NSWindow()
        guard await operation(info, over: host, panel: false) else { throw CocoaError(.fileWriteUnknown) }
        try finish(url)
    }
    func html(to url: URL) async throws {
        guard let s = try await page.call("return await eider.html(title)", ["title": title]) as? String else { throw CocoaError(.fileWriteUnknown) }
        try s.write(to: url, atomically: true, encoding: .utf8)
    }
    static func word(_ page: Page, title: String, clean: Bool = false) async throws -> Data {
        guard let s = try await page.call("return await eider.docx(title, clean)", ["title": title, "clean": clean]) as? String, let d = Data(base64Encoded: s) else { throw CocoaError(.fileWriteUnknown) }
        return d
    }

    /// What WebKit's PDF lacks: page numbers and bookmarks. Headings are found again by their text and the words after it.
    private func finish(_ url: URL) throws {
        guard let doc = PDFDocument(url: url), doc.pageCount > 0 else { throw CocoaError(.fileWriteUnknown) }
        let texts = (0..<doc.pageCount).map { squeeze(doc.page(at: $0)?.string ?? "") }
        // WebKit has been seen to print a very long page as hundreds of empty ones; never hand that out as a success
        if marks["text"] as? Int ?? 0 > 200, texts.allSatisfy(\.text.isEmpty) { try? FileManager.default.removeItem(at: url); throw Edits.Refused(errorDescription: "The PDF came out empty, so it was not kept. Please try again, or export to Word.") }
        func find(_ s: String, from: (page: Int, char: Int)) -> (page: Int, char: Int)? {
            let want = squeeze(s).text
            guard !want.isEmpty else { return nil }
            for p in from.page..<doc.pageCount {
                let t = texts[p].text, start = p == from.page ? from.char : 0
                guard start <= t.count - want.count else { continue }
                if let i = (start...(t.count - want.count)).first(where: { k in t[k] == want[0] && t[k..<(k + want.count)].elementsEqual(want) }) { return (p, i) }
            }
            return nil
        }
        let root = PDFOutline()
        var at: (page: Int, char: Int) = (0, 0), stack: [(level: Int, node: PDFOutline)] = [(0, root)], targets: [String: PDFDestination] = [:]
        for h in marks["headings"] as? [[String: Any]] ?? [] {
            guard let text = h["text"] as? String, let level = h["level"] as? Int, let next = h["next"] as? String, let f = find(text + next, from: at) ?? find(text + next.prefix(8), from: at) ?? find(text, from: at), let page = doc.page(at: f.page) else { continue }
            let n = squeeze(text).text.count, map = texts[f.page].at
            at = (f.page, f.char + n)
            guard let box = page.selection(for: NSRange(location: map[f.char], length: map[f.char + n - 1] - map[f.char] + 1))?.bounds(for: page) else { continue }
            let to = PDFDestination(page: page, at: NSPoint(x: 0, y: box.maxY + 12)), node = PDFOutline()
            node.label = text
            node.destination = to
            while stack.count > 1, stack.last!.level >= level { stack.removeLast() }
            stack.last!.node.insertChild(node, at: stack.last!.node.numberOfChildren)
            stack.append((level, node))
            if let id = h["id"] as? String { targets[id] = to }
        }
        if root.numberOfChildren > 0 { doc.outlineRoot = root }
        // links to headings WebKit missed, and links to other notes, which mean nothing in a PDF
        for i in 0..<doc.pageCount { for a in doc.page(at: i)!.annotations where a.url?.scheme == "eiderdown" {
            let to = a.url!.path() == "/page.html" ? targets[a.url!.fragment(percentEncoded: false) ?? ""] : nil
            a.page!.removeAnnotation(a)
            guard let to else { continue }
            let link = PDFAnnotation(bounds: a.bounds, forType: .link, withProperties: nil), none = PDFBorder()
            none.lineWidth = 0
            link.border = none
            link.action = PDFActionGoTo(destination: to)
            doc.page(at: i)!.addAnnotation(link)
        } }
        if doc.pageCount > 1 {
            for i in 0..<doc.pageCount {
                let page = doc.page(at: i)!, b = page.bounds(for: .mediaBox)
                let a = PDFAnnotation(bounds: NSRect(x: b.midX - 40, y: 24, width: 80, height: 14), forType: .freeText, withProperties: nil)
                a.contents = "\(i + 1)"
                a.font = .systemFont(ofSize: 9)
                a.fontColor = NSColor(white: 0.45, alpha: 1)
                a.color = .clear
                a.alignment = .center
                page.addAnnotation(a)
            }
        }
        doc.documentAttributes = [PDFDocumentAttribute.titleAttribute: title, PDFDocumentAttribute.creatorAttribute: "Eiderdown"]
        guard doc.write(to: url, withOptions: [.burnInAnnotationsOption: false]) else { throw CocoaError(.fileWriteUnknown) }
    }
    /// Letters only, with their places: line breaks and hyphens differ between the page and its PDF.
    private func squeeze(_ s: String) -> (text: [unichar], at: [Int]) {
        var text: [unichar] = [], at: [Int] = []
        for (i, u) in s.utf16.enumerated() where u > 32 && u != 0xA0 && u != 0xAD && u != 0x200B { text.append(u); at.append(i) }
        return (text, at)
    }

    /// Eiderdown --export pdf|docx|html [-o folder] file.md …
    static func batch(_ args: [String]) {
        NSApp.setActivationPolicy(.prohibited)
        var files: [String] = [], out: URL?, i = 1
        while i < args.count { if args[i] == "-o", i + 1 < args.count { out = URL(filePath: args[i + 1]); i += 2 } else { files.append(args[i]); i += 1 } }
        func say(_ s: String) { FileHandle.standardError.write(Data((s + "\n").utf8)) }
        guard let kind = args.first, ["pdf", "docx", "html"].contains(kind), !files.isEmpty else { say("usage: eiderdown export pdf|docx|html [-o folder] file.md …"); exit(2) }
        Task {
            var bad: Int32 = 0
            for f in files {
                let u = URL(filePath: f).standardizedFileURL, own = u.pathExtension.lowercased() == "eider", name = u.deletingPathExtension().lastPathComponent, dir = u.deletingLastPathComponent()
                let to = (out ?? dir).appending(path: "\(name).\(kind)")
                do {
                    guard let (text, _) = decode(try Data(contentsOf: u)) else { throw CocoaError(.fileReadUnknownStringEncoding) }
                    try FileManager.default.createDirectory(at: to.deletingLastPathComponent(), withIntermediateDirectories: true)
                    if kind == "docx" {
                        let p = Page("editor", frame: NSRect(x: 0, y: 0, width: 900, height: 900))
                        p.answer = Page.beside(dir)
                        try await p.call("await eider.settings(look); eider.load({text, dir, eider: own}); await new Promise(r => setTimeout(r, 50))", ["text": text, "own": own, "dir": dir.path, "look": Look.now])
                        try await word(p, title: name, clean: prefs.bool(forKey: "clean")).write(to: to)
                    } else {
                        let e = try await Export(text: text, own: own, dir: dir.path, title: name)
                        if kind == "pdf" { try await e.pdf(to: to) } else { try await e.html(to: to) }
                    }
                    Swift.print(to.path)
                } catch { say("\(f): \(error.localizedDescription)"); bad = 1 }
            }
            exit(bad)
        }
    }
}

/// The document as slides, one per part between "---" lines, or per heading.
@MainActor final class Slides: NSObject, NSWindowDelegate {
    private static var live: Slides?
    private let page = Page("page", frame: NSRect(x: 0, y: 0, width: 1280, height: 800)), window: NSWindow
    static func show(_ text: String, own: Bool, dir: String, title: String, answer: @escaping (String, [String: Any]) async -> Any?) {
        let s = Slides(title)
        live = s
        s.page.answer = answer
        Task { do { try await s.page.call("return await eider.slides({text, eider: own, dir, clean: true, look})", ["text": text, "own": own, "dir": dir, "look": Look.now]) } catch { NSApp.presentError(error) } }
    }
    private init(_ title: String) {
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 800), styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: false)
        super.init()
        window.title = title
        window.isReleasedWhenClosed = false
        window.collectionBehavior = .fullScreenPrimary
        window.tabbingMode = .disallowed
        window.contentView = page.view
        window.delegate = self
        page.onMessage = { [weak self] m in
            if m["type"] as? String == "close" { self?.window.close() }
            else if m["type"] as? String == "open", let u = (m["href"] as? String).flatMap(URL.init(string:)), ["http", "https", "mailto"].contains(u.scheme ?? "") { NSWorkspace.shared.open(u) }
        }
        window.center()
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(page.view)
        if !headless { window.toggleFullScreen(nil) }
    }
    func windowWillClose(_ n: Notification) { Slides.live = nil }
}
