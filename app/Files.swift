// New, rename, move and delete notes from the sidebar; pictures into their folder; the folder check.
import AppKit
import UniformTypeIdentifiers

@MainActor enum Files {
    nonisolated static func isFolder(_ u: URL) -> Bool { var d: ObjCBool = false; return FileManager.default.fileExists(atPath: u.path, isDirectory: &d) && d.boolValue }
    static func report(_ work: () throws -> Void) { do { try work() } catch { NSApp.presentError(error) } }
    private static var window: NSWindow? { NSApp.mainWindow ?? NSApp.windows.first { $0.windowController is Editor } }

    /// A sheet with one line of text.
    static func ask(_ title: String, _ info: String, _ text: String, _ ok: String, over w: NSWindow?, _ then: @escaping (String) -> Void) {
        guard let w = w ?? window else { return }
        let a = NSAlert(), f = NSTextField(string: text)
        f.frame = NSRect(x: 0, y: 0, width: 300, height: 24)
        a.messageText = title
        a.informativeText = info
        a.accessoryView = f
        a.addButton(withTitle: ok)
        a.addButton(withTitle: "Cancel")
        a.window.initialFirstResponder = f
        a.beginSheetModal(for: w) { r in let s = f.stringValue.trimmingCharacters(in: .whitespacesAndNewlines); if r == .alertFirstButtonReturn, !s.isEmpty { then(s) } }
    }
    static func confirm(_ title: String, _ info: String, _ buttons: [String], _ then: @escaping (Int) -> Void) {
        guard let w = window else { return }
        let a = NSAlert()
        a.messageText = title
        a.informativeText = info
        buttons.forEach { a.addButton(withTitle: $0) }
        a.addButton(withTitle: "Cancel")
        a.beginSheetModal(for: w) { r in let i = r.rawValue - NSApplication.ModalResponse.alertFirstButtonReturn.rawValue; if i < buttons.count { then(i) } }
    }
    private static func clean(_ s: String) -> String { s.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-") }

    /// Creates an empty or templated note. Never overwrites.
    @discardableResult static func create(_ name: String, in dir: URL, template: URL? = nil) throws -> URL {
        let stem = name.lowercased().hasSuffix(".md") ? String(name.dropLast(3)) : name, u = dir.appending(path: clean(stem) + ".md")
        guard !FileManager.default.fileExists(atPath: u.path) else { return u }
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let text = try (template ?? Library.shared.vault.templateFiles.first { $0.deletingPathExtension().lastPathComponent.lowercased() == "default" }).map { Vault.fill(try String(contentsOf: $0, encoding: .utf8), title: stem) } ?? ""
        try Data(text.utf8).write(to: u, options: .withoutOverwriting)
        return u
    }
    static func newNote(in dir: URL, then: @escaping (URL) -> Void) { ask("New note", "In “\(dir.lastPathComponent)”", "", "Create", over: nil) { n in report { then(try create(n, in: dir)) } } }
    static func newFolder(in dir: URL) { ask("New folder", "In “\(dir.lastPathComponent)”. It appears here once it holds a note.", "", "Create", over: nil) { n in report { try FileManager.default.createDirectory(at: dir.appending(path: clean(n)), withIntermediateDirectories: true) } } }
    /// A link that leads nowhere yet.
    static func offer(_ name: String, beside url: URL?, over w: NSWindow, _ then: @escaping (URL) -> Void) {
        guard let dir = url?.deletingLastPathComponent() ?? Library.shared.root else { return NSSound.beep() }
        let parts = name.split(separator: "/").map(String.init), home = parts.count > 1 ? parts.dropLast().filter { $0 != ".." }.reduce(Library.shared.root ?? dir) { $0.appending(path: $1) } : dir
        confirm("Create “\(parts.last ?? name)”?", "There is no note with this name. It would be created in “\(home.lastPathComponent)”.", ["Create"]) { _ in report { then(try create(parts.last ?? name, in: home)) } }
    }
    static func today(_ then: (URL) -> Void) {
        let v = Library.shared.vault, f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        guard let home = v.home else { return NSSound.beep() }
        let t = v.dailyTemplate.isEmpty ? v.templateFiles.first { $0.deletingPathExtension().lastPathComponent.lowercased() == "daily" } : home.appending(path: v.dailyTemplate.hasSuffix(".md") ? v.dailyTemplate : v.dailyTemplate + ".md")
        report { then(try create(f.string(from: .now), in: v.daily.isEmpty ? home : home.appending(path: v.daily), template: t.flatMap { FileManager.default.fileExists(atPath: $0.path) ? $0 : nil })) }
    }

    static func rename(_ f: File) {
        ask("Rename “\(f.stem)”", "Links to it in other notes can be updated.", f.stem, "Rename", over: nil) { n in if n != f.stem { move(f.url, to: f.url.deletingLastPathComponent().appending(path: clean(n) + "." + f.url.pathExtension)) } }
    }
    /// Renames or moves, and offers to correct every link first.
    static func move(_ from: URL, to: URL) {
        let changes = Library.shared.relink(from, to: to), others = changes.filter { $0.url.path != realPath(from.path) }.count
        let go = { (c: [Change]) in report { try Edits.apply("Move “\(from.lastPathComponent)”", c, move: (from, to)) } }
        if changes.isEmpty { return go([]) }
        confirm("Update links too?", others == 0 ? "The note’s own links to other files would break otherwise." : "\(others) \(others == 1 ? "note links" : "notes link") to “\(from.deletingPathExtension().lastPathComponent)”. You can undo this with Undo Folder Change in the File menu.", ["Update Links", "Leave Links"]) { go($0 == 0 ? changes : []) }
    }
    static func duplicate(_ u: URL) {
        let stem = u.deletingPathExtension().lastPathComponent, dir = u.deletingLastPathComponent()
        let to = (2...).lazy.map { dir.appending(path: "\(stem) \($0).\(u.pathExtension)") }.first { !FileManager.default.fileExists(atPath: $0.path) }!
        report { try FileManager.default.copyItem(at: u, to: to) }
    }
    static func trash(_ f: File) {
        let n = Library.shared.backlinks(to: f.url).count
        let go = { report { try FileManager.default.trashItem(at: f.url, resultingItemURL: nil) } }
        if n == 0 { go() } else { confirm("Move “\(f.stem)” to the Trash?", "\(n) \(n == 1 ? "link leads" : "links lead") to it.", ["Move to Trash"]) { _ in go() } }
    }
    static func replace(_ find: String, with new: String, in files: [File]) {
        let regex = find.count > 2 && find.hasPrefix("/") && find.hasSuffix("/")
        let pattern = regex ? String(find.dropFirst().dropLast()) : NSRegularExpression.escapedPattern(for: find)
        guard !find.isEmpty, let re = try? NSRegularExpression(pattern: pattern, options: .anchorsMatchLines) else { return NSSound.beep() }
        var count = 0
        let changes = files.compactMap { f in Change(f.url) { t in
            let r = NSRange(location: 0, length: (t as NSString).length), n = re.numberOfMatches(in: t, range: r)
            count += n
            return n == 0 ? nil : re.stringByReplacingMatches(in: t, range: r, withTemplate: regex ? new : NSRegularExpression.escapedTemplate(for: new))
        } }
        if changes.isEmpty { return confirm("“\(find)” was not found", "Replacing pays attention to upper and lower case.", []) { _ in } }
        confirm("Replace \(count) \(count == 1 ? "place" : "places") in \(changes.count) \(changes.count == 1 ? "note" : "notes")?", "“\(find)” becomes “\(new)”. You can undo this with Undo Folder Change in the File menu.", ["Replace"]) { _ in report { try Edits.apply("Replace “\(find)”", changes) } }
    }
    static func renameTag(_ old: String) {
        ask("Rename #\(old)", "In every note, with the tags below it.", old, "Rename", over: nil) { raw in
            let new = raw.trimmingCharacters(in: CharacterSet(charactersIn: "# "))
            guard new != old, !new.isEmpty, !new.contains(" ") else { return NSSound.beep() }
            let lib = Library.shared, with = lib.files.filter { lib.notes[$0.rel]?.tags.contains { $0 == old || $0.hasPrefix(old + "/") } == true }
            report { try Edits.apply("Rename #\(old)", with.compactMap { Change($0.url) { Library.retag($0, old, new) } }) }
        }
    }
    static func finish(_ t: Todo) {
        report {
            guard let c = Change(t.file.url, { text in
                var lines = Library.lines(text)
                guard t.line <= lines.count, let r = lines[t.line - 1].range(of: "[ ]"), lines[t.line - 1].contains(t.text) else { return nil }
                lines[t.line - 1].replaceSubrange(r, with: "[x]")
                return lines.joined(separator: "\n")
            }) else { return NSSound.beep() }
            try Edits.apply("Complete Task", [c])
        }
    }

    /// Stores a picture where this folder keeps them; returns its path for the Markdown.
    static func addPicture(_ d: Data, name: String, mime: String, to note: URL) throws -> String {
        let dir = Library.shared.vault.pictures(for: note), ext = (name as NSString).pathExtension.isEmpty ? UTType(mimeType: mime)?.preferredFilenameExtension ?? "png" : (name as NSString).pathExtension
        guard UTType(filenameExtension: ext)?.conforms(to: .image) == true else { throw CocoaError(.fileReadUnsupportedScheme) }
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd HHmmss"
        let stem = (name as NSString).deletingPathExtension, base = clean(stem.isEmpty || stem == "image" ? "Picture \(f.string(from: .now))" : stem)
        var u = dir.appending(path: "\(base).\(ext)"), n = 2
        while FileManager.default.fileExists(atPath: u.path), (try? Data(contentsOf: u)) != d { u = dir.appending(path: "\(base) \(n).\(ext)"); n += 1 }
        if !FileManager.default.fileExists(atPath: u.path) { try d.write(to: u, options: .withoutOverwriting) }
        let path = Library.relative(URL(filePath: realPath(u.path)), from: URL(filePath: realPath(note.deletingLastPathComponent().path)))
        return (path.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? path).replacingOccurrences(of: "(", with: "%28").replacingOccurrences(of: ")", with: "%29")
    }

    /// Every picture name that stands anywhere in the notes: in links, HTML, properties or plain text.
    private nonisolated static func pictureNames(_ files: [File]) async -> Set<String> {
        let kinds = ["png", "jpg", "jpeg", "gif", "webp", "svg", "heic", "avif"].map { Array($0.utf8) }, stops = Set("/\\()<>\"'|[]=\n".utf8), cores = max(2, ProcessInfo.processInfo.activeProcessorCount - 2)
        return await withTaskGroup(of: Set<String>.self) { g in
            for c in 0..<cores { g.addTask {
                var out = Set<String>()
                for i in stride(from: c, to: files.count, by: cores) {
                    guard let d = try? Data(contentsOf: files[i].url, options: .mappedIfSafe) else { continue }
                    d.withUnsafeBytes { (b: UnsafeRawBufferPointer) in
                        for dot in 0..<b.count where b[dot] == 46 {
                            guard let kind = kinds.first(where: { k in dot + k.count < b.count && k.indices.allSatisfy { b[dot + 1 + $0] | 32 == k[$0] } }) else { continue }
                            var from = dot
                            while from > 0, dot - from < 200, !stops.contains(b[from - 1]) { from -= 1 }
                            let raw = String(decoding: b[from...(dot + kind.count)], as: UTF8.self), name = (raw.removingPercentEncoding ?? raw).lowercased().precomposedStringWithCanonicalMapping
                            // where a name with spaces begins is unknown: "see my plan.png" may mean three files
                            var rest = Substring(name).drop { $0 == " " }
                            while true { out.insert(String(rest)); guard let s = rest.firstIndex(of: " ") else { break }; rest = rest[rest.index(after: s)...] }
                        }
                    }
                }
                return out
            } }
            var all = Set<String>()
            for await s in g { all.formUnion(s) }
            return all
        }
    }

    /// A new document that lists links leading nowhere and pictures nobody uses. It changes nothing.
    static func check() async -> String {
        let lib = Library.shared
        guard let root = lib.root else { return "" }
        var broken: [String] = []
        for f in lib.files {
            for l in lib.notes[f.rel]?.links ?? [] {
                guard !l.target.hasPrefix("/"), lib.target(of: l, in: f.url) == nil, !(l.wiki && (isFolder(root.appending(path: l.target)) || !(l.target as NSString).pathExtension.isEmpty)) else { continue }
                broken.append("- [\(f.stem)](<\(f.url.path)>), line \(l.line): `\(l.target)`")
            }
        }
        var unused: [String] = []
        async let named = pictureNames(lib.files)
        let all = lib.others.values.joined().filter { pictures.contains($0.pathExtension.lowercased()) && FileManager.default.fileExists(atPath: $0.path) }.sorted { $0.path < $1.path }
        let shown = await named
        for u in all where !shown.contains(u.lastPathComponent.lowercased().precomposedStringWithCanonicalMapping) {
            if unused.count >= 500 { break }
            unused.append("- [\(Library.relative(u, from: root))](<\(u.path)>)")
        }
        return "# Check of \(root.lastPathComponent)\n\n\(lib.files.count) notes were read. Nothing was changed.\n\n## Links that lead nowhere: \(broken.count)\n\n\(broken.isEmpty ? "None." : broken.prefix(1000).joined(separator: "\n"))\n\n## Pictures no note uses: \(unused.count)\(unused.count >= 500 ? " or more" : "")\n\nClick one to see it in Finder. Other programs or websites may still use it.\n\n\(unused.isEmpty ? "None." : unused.joined(separator: "\n"))\n"
    }
}
