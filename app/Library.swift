// The open folder: which notes it holds, what they say, and when they change.
import AppKit
import Observation

struct File: Identifiable, Hashable, Sendable {
    let url: URL, rel: String
    var id: String { rel }
    var stem: String { url.deletingPathExtension().lastPathComponent }
    /// In our own format, not Markdown.
    var own: Bool { url.pathExtension.lowercased() == "eider" }
    func hash(into h: inout Hasher) { h.combine(rel) } // hashing a URL is slow, and a big folder has many
}
struct Hit: Identifiable, Sendable {
    let file: File, line: Int, text: String
    var id: String { "\(file.rel):\(line)" }
}
/// A self-test run must leave no trace in the real app's settings, recent files or window state, and must not depend on them.
let testing = CommandLine.arguments.contains("--selftest")
let headless = testing || CommandLine.arguments.contains("--export")
let prefs: UserDefaults = {
    guard testing else { return .standard }
    UserDefaults().removePersistentDomain(forName: "com.isoglu.eiderdown.selftest")
    return UserDefaults(suiteName: "com.isoglu.eiderdown.selftest")!
}()
/// The one true path: FSEvents reports /private/tmp/x for what a URL may call /tmp/x, and folders can be symlinks.
func realPath(_ p: String) -> String { realpath(p, nil).map { s in defer { free(s) }; return String(cString: s) } ?? p }
let pictures: Set<String> = ["png", "jpg", "jpeg", "gif", "webp", "svg", "heic", "avif", "tiff", "bmp"]
let attachments = pictures.union(["pdf", "docx", "xlsx", "pptx", "csv", "mp3", "m4a", "wav", "mp4", "mov", "zip", "bib"])
let noteExtensions: Set<String> = ["md", "markdown", "mdown", "mkd", "mdx", "eider"]

@MainActor @Observable
final class Library {
    static let shared = Library()
    private(set) var root: URL?
    private(set) var files: [File] = [] { didSet { listed += 1 } } // sorted by path
    private(set) var listed = 0
    private(set) var scanning = false
    /// By path: what each note says. Filled a moment after the folder opens and kept current.
    private(set) var notes: [String: Note] = [:]
    private(set) var version = 0
    private(set) var vault = Vault(nil)
    @ObservationIgnored private var byName: [String: [File]] = [:]
    @ObservationIgnored private var byAlias: [String: [File]] = [:]
    /// Pictures, PDFs and the like, by file name.
    @ObservationIgnored private(set) var others: [String: [URL]] = [:]
    @ObservationIgnored private var reading: Task<Void, Never>?
    @ObservationIgnored private var watcher: Watcher?
    @ObservationIgnored private var scan: Task<Void, Never>?
    /// What has changed since the last round: notes to read again, folders to list again.
    @ObservationIgnored private var stale: Set<File> = []
    @ObservationIgnored private var moved: Set<String> = []

    func open(_ url: URL?) {
        root = url.map { URL(filePath: realPath($0.path), directoryHint: .isDirectory) }
        if !headless { prefs.set(root?.path, forKey: "folder") }
        reading?.cancel()
        (reading, stale, moved) = (nil, [], [])
        files = []; notes = [:]; byName = [:]; byAlias = [:]; others = [:]
        vault = Vault(root)
        scanning = root != nil
        rescan()
        watch()
    }
    /// After a change in the settings for hidden and left-out folders.
    func reload() { vault = Vault(root); rescan() }
    /// Still finding out what is in the folder.
    var busy: Bool { scanning || reading != nil }
    /// Reads the notes in `stale`, one round at a time; what changes meanwhile waits for the next round.
    private func read() {
        guard reading == nil else { return }
        reading = Task {
            while !stale.isEmpty {
                try? await Task.sleep(for: .milliseconds(notes.isEmpty ? 0 : 400))
                if Task.isCancelled { return }
                let some = stale
                stale = []
                let new = await Self.merge(some, into: notes, of: files)
                if Task.isCancelled { return }
                guard let new else { continue }
                notes = new.notes
                if let a = new.aliases { byAlias = a }
                version += 1
            }
            reading = nil
        }
    }
    /// The notes with `some` read again, and the aliases if one of them changed; nil if nothing did.
    nonisolated private static func merge(_ some: Set<File>, into old: [String: Note], of files: [File]) async -> (notes: [String: Note], aliases: [String: [File]]?)? {
        let found = await read(Array(some), known: old), new = some.filter { found[$0.rel]?.stamp != old[$0.rel]?.stamp }
        if new.isEmpty { return nil }
        var all = old
        for f in new { all[f.rel] = found[f.rel] }
        let names = new.contains { found[$0.rel]?.aliases ?? [] != old[$0.rel]?.aliases ?? [] }
        return (all, names ? files.reduce(into: [:]) { m, f in for a in all[f.rel]?.aliases ?? [] { m[a.lowercased(), default: []].append(f) } } : nil)
    }
    private func add(_ f: File) {
        var (low, high) = (0, files.count)
        while low < high { let mid = (low + high) / 2; if files[mid].rel.localizedStandardCompare(f.rel) == .orderedAscending { low = mid + 1 } else { high = mid } }
        files.insert(f, at: low)
        byName[Self.stem(f.rel), default: []].append(f)
    }
    private func drop(_ gone: Set<File>) {
        files.removeAll { gone.contains($0) }
        for f in gone { byName[Self.stem(f.rel)]?.removeAll { $0 == f } }
    }
    /// One stream for the folder and the folders of files opened from elsewhere.
    func watch() {
        let docs = NSDocumentController.shared.documents.compactMap { $0.fileURL.map { realPath($0.deletingLastPathComponent().path) } }
        let paths = Set(docs.filter { d in root.map { !(d + "/").hasPrefix($0.path + "/") } ?? true } + [root?.path].compactMap { $0 })
        if watcher?.paths != paths { watcher = paths.isEmpty ? nil : Watcher(paths) { [weak self] in self?.changed($0) } }
    }
    func changed(_ events: [(path: String, dir: Bool)]) {
        let touched = Set(events.map(\.path))
        for case let d as Document in NSDocumentController.shared.documents where d.fileURL.map({ touched.contains(realPath($0.path)) }) == true { d.diskChanged() }
        for d in NSDocumentController.shared.documents { (d as? Document)?.editor?.changed(touched) }
        guard let root else { return }
        let inside = events.filter { $0.path.hasPrefix(root.path + "/") }
        if events.contains(where: { $0.dir && (root.path + "/").hasPrefix($0.path == "/" ? "/" : $0.path + "/") }) { moved.insert(""); rescan(after: 1) } // the system lost count
        let dirs = inside.filter { $0.dir && !Self.skipped($0.path.dropFirst(root.path.count)) }.map { String($0.path.dropFirst(root.path.count + 1)) }
        if !dirs.isEmpty { moved.formUnion(dirs); rescan(after: 1) }
        var new: Set<File> = [], gone: Set<File> = []
        for e in inside where !e.dir && noteExtensions.contains((e.path as NSString).pathExtension.lowercased()) && !Self.skipped(e.path.dropFirst(root.path.count)) {
            let f = File(url: URL(filePath: e.path), rel: String(e.path.dropFirst(root.path.count + 1)))
            if FileManager.default.fileExists(atPath: e.path) { new.insert(f) } else { gone.insert(f) }
        }
        for e in inside { let u = URL(filePath: e.path); if attachments.contains(u.pathExtension.lowercased()), !Self.skipped(e.path.dropFirst(root.path.count)), others[Self.key(u), default: []].contains(u) == false { others[Self.key(u), default: []].append(u) } }
        update(new, gone)
    }
    private func update(_ new: Set<File>, _ gone: Set<File>) {
        if new.isEmpty, gone.isEmpty { return }
        func has(_ f: File) -> Bool { byName[Self.stem(f.rel)]?.contains(f) == true }
        let out = gone.filter(has)
        if !out.isEmpty { drop(out) }
        for f in new where !has(f) { add(f) }
        stale.formUnion(new.union(out))
        read()
    }
    nonisolated static func skipped(_ rel: Substring) -> Bool { let no = leftOut, all = prefs.bool(forKey: "hidden"); return rel.split(separator: "/").contains { no.contains(String($0)) || !all && $0.hasPrefix(".") } }
    /// Folder names that are never read.
    nonisolated static var leftOut: Set<String> { Set((prefs.string(forKey: "exclude") ?? "").split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) } + ["node_modules", ".git", ".Trash"]) }
    nonisolated static func sorted(_ s: some Sequence<File>) -> [File] { s.sorted { $0.rel.localizedStandardCompare($1.rel) == .orderedAscending } }

    /// Lists the whole folder again, or only the folders in `moved`.
    private func rescan(after delay: Double = 0) {
        if delay == 0 { moved = [""] } else if scan != nil { return } // the round that is waiting or running takes these along
        scan?.cancel()
        guard let root else { return }
        scan = Task {
            while !moved.isEmpty {
                try? await Task.sleep(for: .seconds(delay))
                if Task.isCancelled { return }
                var some = moved
                moved = []
                some = some.filter { d in !some.contains { $0 != d && ($0.isEmpty || d.hasPrefix($0 + "/")) } }
                if files.isEmpty { scanning = true }
                let whole = some.contains(""), before = files, found = await Self.list(root, some)
                let (new, gone, pictures) = await Task.detached { [some] in
                    let old = whole ? before : before.filter { f in some.contains { f.rel.hasPrefix($0 + "/") } }
                    return (Set(found.notes).subtracting(old), Set(old).subtracting(found.notes), Dictionary(grouping: found.others, by: Self.key))
                }.value
                if Task.isCancelled { return }
                if whole { others = pictures } else { others.merge(pictures) { a, b in a + b.filter { !a.contains($0) } } }
                if new.count < 300 { update(new, gone) } else {
                    let (list, names) = await Task.detached { [files] in
                        let l = whole ? found.notes : Self.sorted(Set(files).subtracting(gone).union(new))
                        return (l, Dictionary(grouping: l) { Self.stem($0.rel) })
                    }.value
                    if Task.isCancelled { return }
                    (files, byName) = (list, names)
                    stale.formUnion(new.union(gone))
                    read()
                }
                scanning = false
            }
            scan = nil
        }
    }
    nonisolated static func key(_ u: URL) -> String { u.lastPathComponent.lowercased().precomposedStringWithCanonicalMapping }
    nonisolated static func list(_ root: URL, _ only: Set<String> = [""]) async -> (notes: [File], others: [URL]) {
        let fm = FileManager.default, no = leftOut, hidden: FileManager.DirectoryEnumerationOptions = prefs.bool(forKey: "hidden") ? [] : .skipsHiddenFiles
        @Sendable func walk(_ top: String) -> ([File], [URL]) {
            let dir = root.appending(path: top, directoryHint: .isDirectory)
            guard let e = FileManager.default.enumerator(at: dir, includingPropertiesForKeys: [.isDirectoryKey], options: [hidden, .skipsPackageDescendants, .producesRelativePathURLs]) else { return ([], []) }
            var out: [File] = [], others: [URL] = []
            for case let u as URL in e {
                if Task.isCancelled { return ([], []) }
                if no.contains(u.lastPathComponent) { e.skipDescendants() }
                else if noteExtensions.contains(u.pathExtension.lowercased()) { let rel = top + "/" + u.relativePath; out.append(File(url: root.appending(path: rel), rel: rel)) }
                else if attachments.contains(u.pathExtension.lowercased()) { others.append(root.appending(path: top + "/" + u.relativePath)) }
            }
            return (out, others)
        }
        let top = !only.contains("") ? [] : (try? fm.contentsOfDirectory(at: root, includingPropertiesForKeys: [.isDirectoryKey], options: hidden)) ?? []
        return await withTaskGroup(of: ([File], [URL]).self) { g in
            for d in only where !d.isEmpty { g.addTask { walk(d) } }
            for u in top where !no.contains(u.lastPathComponent) {
                if (try? u.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true { let name = u.lastPathComponent; g.addTask { walk(name) } }
                else if noteExtensions.contains(u.pathExtension.lowercased()) { let f = File(url: root.appending(path: u.lastPathComponent), rel: u.lastPathComponent); g.addTask { ([f], []) } }
                else if attachments.contains(u.pathExtension.lowercased()) { let u = root.appending(path: u.lastPathComponent); g.addTask { ([], [u]) } }
            }
            var all: [File] = [], others: [URL] = []
            for await part in g { all += part.0; others += part.1 }
            return (sorted(all), others)
        }
    }

    /// A wikilink: by path if it has one, else by name, else by an alias; the nearest file wins.
    func resolve(_ link: String, from: URL?) -> URL? {
        let dir = from?.deletingLastPathComponent()
        if let f = Self.resolve(link, near: dir.flatMap(rel) ?? "", byName, byAlias) { return f.url }
        let beside = dir?.appending(path: Self.wanted(link) + ".md")
        return beside.flatMap { FileManager.default.fileExists(atPath: $0.path) ? $0 : nil }
    }
    nonisolated private static func wanted(_ link: String) -> String {
        let want = link.split(separator: "#", omittingEmptySubsequences: false)[0].lowercased().precomposedStringWithCanonicalMapping.trimmingCharacters(in: .whitespaces)
        return want.hasSuffix(".md") ? String(want.dropLast(3)) : want
    }
    /// `near` is the folder of the note with the link, written like `rel`.
    nonisolated private static func resolve(_ link: String, near: String, _ byName: [String: [File]], _ byAlias: [String: [File]]) -> File? {
        var want = wanted(link), found = byName[Self.stem(want), default: []]
        if want.hasSuffix(".eider") { want = String(want.dropLast(6)); found = found.filter(\.own) }
        if want.contains("/") { found = found.filter { let r = ($0.rel as NSString).deletingPathExtension.lowercased().precomposedStringWithCanonicalMapping; return r == want || r.hasSuffix("/" + want) } }
        if found.isEmpty { found = byAlias[want, default: []] }
        func same(_ f: File) -> Int { zip(f.rel.utf8, near.utf8).prefix { $0 == $1 }.count * 2 + (f.own ? 0 : 1) } // beside a .eider file of the same name, a bare name means the Markdown note
        return found.count < 2 ? found.first : found.max { same($0) < same($1) }
    }
    /// The note at a path that starts in `dir`: what `beside` finds, but from the index, without asking the disk.
    nonisolated private static func note(at path: String, in dir: String, _ byName: [String: [File]]) -> File? {
        var parts = dir.split(separator: "/")
        for p in path.split(separator: "/") { if p != ".." { if p != "." { parts.append(p) } } else if parts.popLast() == nil { return nil } }
        let want = parts.joined(separator: "/").lowercased(), found = byName[stem(want), default: []]
        return found.first { $0.rel.lowercased() == want } ?? found.first { $0.rel.lowercased() == want + ".md" }
    }
    /// For every note, by its place in `files`, the notes it links to or that link to it. The same answers as `target(of:in:)`, for the whole folder at once.
    func web() async -> (files: [File], near: [[Int]]) {
        let home = vault.home?.path ?? "", below = root.map { $0.path.hasPrefix(home + "/") ? $0.path.dropFirst(home.count + 1) + "/" : "" } ?? ""
        return (files, await Self.web(files, notes, byName, byAlias, String(below)))
    }
    nonisolated private static func web(_ files: [File], _ notes: [String: Note], _ byName: [String: [File]], _ byAlias: [String: [File]], _ below: String) async -> [[Int]] {
        let place = Dictionary(uniqueKeysWithValues: files.enumerated().map { ($1.rel, $0) }), cores = max(2, ProcessInfo.processInfo.activeProcessorCount - 2)
        let out = await withTaskGroup(of: [(Int, Set<Int>)].self) { g in
            for c in 0..<cores { g.addTask { stride(from: c, to: files.count, by: cores).map { i in
                let dir = (files[i].rel as NSString).deletingLastPathComponent
                return (i, Set((notes[files[i].rel]?.links ?? []).compactMap { l -> Int? in
                    let to: File?
                    if l.wiki { to = resolve(l.target, near: dir, byName, byAlias) ?? note(at: wanted(l.target) + ".md", in: dir, byName) } else {
                        let top = String(l.target.drop { $0 == "/" })
                        to = (l.target.hasPrefix("/") ? nil : note(at: top, in: dir, byName)) ?? (!below.isEmpty && top.hasPrefix(below) ? note(at: String(top.dropFirst(below.count)), in: "", byName) : nil) ?? note(at: top, in: "", byName)
                    }
                    return to.flatMap { place[$0.rel] }.flatMap { $0 == i ? nil : $0 }
                }))
            } } }
            var all = [Set<Int>](repeating: [], count: files.count)
            for await part in g { for (i, s) in part { all[i] = s } }
            return all
        }
        var near = out.map(Array.init)
        for (i, s) in out.enumerated() { for t in s where !out[t].contains(i) { near[t].append(i) } }
        return near
    }

    /// A path in a link: from the note, else from the top of the folder or vault, as Obsidian and GitHub read it.
    func locate(_ path: String, from note: URL) -> URL? {
        let inside = String(path.drop { $0 == "/" })
        return Self.beside(path, note) ?? [vault.home, root].lazy.compactMap { $0 }.compactMap { Self.beside(inside, $0.appending(path: "x")) }.first
    }
    /// A picture or PDF by its name alone, wherever it is in the folder. Of several, the one whose path fits best.
    func attachment(_ path: String) -> URL? {
        others[Self.key(URL(filePath: path)), default: []].filter { FileManager.default.fileExists(atPath: $0.path) }.max { String($0.path.reversed()).commonPrefix(with: String(path.reversed())).count < String($1.path.reversed()).commonPrefix(with: String(path.reversed())).count }
    }

    nonisolated static func names(_ q: String, in files: [File]) -> [File] {
        let words = q.lowercased().split(separator: " ")
        guard let first = words.first else { return [] }
        func rank(_ f: File) -> Int { let s = f.stem.lowercased(); return s == q.lowercased() ? 0 : s.hasPrefix(first) ? 1 : words.allSatisfy { s.contains($0) } ? 2 : 3 }
        return Array(files.filter { f in let r = f.rel.lowercased(); return words.allSatisfy { r.contains($0) } }.map { (rank($0), $0) }.sorted { ($0.0, $0.1.rel.count) < ($1.0, $1.1.rel.count) }.prefix(20).map(\.1))
    }
    /// tag:x and path:x narrow the files; what is left is searched for: as written, then all words in any order, or /a regex/.
    func find(_ q: String) async -> (names: [File], hits: [Hit], pdfs: [URL]) { await Self.find(q, files, notes, root) }
    nonisolated private static func find(_ q: String, _ files: [File], _ notes: [String: Note], _ root: URL?) async -> (names: [File], hits: [Hit], pdfs: [URL]) {
        var pool = files, rest: [Substring] = []
        for w in q.split(separator: " ") {
            let v = w.dropFirst(w.hasPrefix("tag:") ? 4 : 5).lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "#"))
            if w.hasPrefix("tag:"), !v.isEmpty { pool = pool.filter { notes[$0.rel]?.tags.contains { let t = $0.lowercased(); return t == v || t.hasPrefix(v + "/") } == true } }
            else if w.hasPrefix("path:"), !v.isEmpty { pool = pool.filter { $0.rel.lowercased().contains(v) } }
            else { rest.append(w) }
        }
        let text = rest.joined(separator: " ")
        if text.isEmpty { return (pool.count < files.count ? Array(pool.prefix(300)) : [], [], []) }
        if text.count > 2, text.hasPrefix("/"), text.hasSuffix("/") { return ([], await Self.match(String(text.dropFirst().dropLast()), in: pool), []) }
        let phrase = text.trimmingCharacters(in: CharacterSet(charactersIn: "\"“”„"))
        let whole = pool.count == files.count
        async let pdfs = whole ? Self.pdfs(phrase, in: root) : []
        var hits = await Self.search(phrase, in: pool)
        if rest.count > 1, phrase == text, hits.count < 40 {
            var narrowed = pool
            let words = rest.map(String.init).sorted { $0.count > $1.count }
            for w in words where w.count > 1 { let ok = Set(await Self.search(w, in: narrowed, limit: 100_000, each: 1).map(\.file.rel)); narrowed = narrowed.filter { ok.contains($0.rel) } }
            let seen = Set(hits.map(\.id))
            hits += await Self.search(words[0], in: narrowed, each: 2).filter { !seen.contains($0.id) }
        }
        var named = Self.names(text, in: pool)
        let known = Set(named), low = text.lowercased()
        named += pool.filter { f in !known.contains(f) && notes[f.rel].map { n in (n.aliases + [n.title ?? ""]).contains { $0.lowercased().contains(low) } } == true }.prefix(10)
        return (named, hits, await pdfs)
    }
    nonisolated static func match(_ pattern: String, in files: [File]) async -> [Hit] {
        guard let re = try? NSRegularExpression(pattern: pattern, options: .anchorsMatchLines) else { return [] }
        return await Task.detached {
            let found = UnsafeMutableBufferPointer<[Hit]>.allocate(capacity: files.count)
            found.initialize(repeating: [])
            defer { found.deinitialize(); found.deallocate() }
            nonisolated(unsafe) let slots = found
            DispatchQueue.concurrentPerform(iterations: files.count) { i in
                guard let d = try? Data(contentsOf: files[i].url, options: .mappedIfSafe), d.count < 5_000_000, let (t, _) = decode(d) else { return }
                let s = t as NSString
                slots[i] = re.matches(in: t, range: NSRange(location: 0, length: s.length)).prefix(3).map { m in
                    let l = s.lineRange(for: NSRange(location: m.range.location, length: 0))
                    return Hit(file: files[i], line: s.substring(to: l.location).utf8.reduce(1) { $0 + ($1 == 10 ? 1 : 0) }, text: String(s.substring(with: l).trimmingCharacters(in: .whitespacesAndNewlines).prefix(160)))
                }
            }
            return Array(found.joined().prefix(300))
        }.value
    }
    /// Spotlight has already read the PDFs.
    nonisolated static func pdfs(_ q: String, in root: URL?) async -> [URL] {
        guard let root, q.count > 2 else { return [] }
        let safe = q.filter { !"\"\\*'".contains($0) }
        let r = await Git.run("/usr/bin/mdfind", ["-onlyin", root.path, "kMDItemContentType == 'com.adobe.pdf' && kMDItemTextContent == \"\(safe)\"cd"])
        return r.ok ? String(decoding: r.out, as: UTF8.self).split(separator: "\n").prefix(30).map { URL(filePath: String($0)) } : []
    }
    /// Every letter of up to two bytes, without case and accent: É, é and e are one.
    nonisolated private static let plain: [UInt16] = (0..<0x800).map { c in
        guard let u = UnicodeScalar(c) else { return UInt16(c) }
        let f = String(u).folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil).unicodeScalars
        return f.count == 1 && f.first!.value < 0x800 ? UInt16(f.first!.value) : UInt16(c)
    }
    /// The letter at i, and the next place to read. Accents written as separate characters are passed over.
    @inline(__always) nonisolated private static func letter(_ b: UnsafeRawBufferPointer, _ i: inout Int, _ plain: UnsafeBufferPointer<UInt16>) -> UInt16 {
        while i < b.count {
            let c = b[i]
            if c < 128 { i += 1; return plain[Int(c)] }
            guard (0xC2...0xDF).contains(c), i + 1 < b.count else { i += 1; return 0x1000 | UInt16(c) }
            let u = Int(c & 0x1F) << 6 | Int(b[i + 1] & 0x3F)
            i += 2
            if !(0x300...0x36F).contains(u) { return plain[u] }
        }
        return 0xFFFF
    }
    /// Full-text search: a scan over the bytes finds candidates, Foundation confirms them, all cores share the files.
    /// Case never matters; accents only when they are typed.
    nonisolated static func search(_ q: String, in files: [File], limit: Int = 300, each: Int = 3) async -> [Hit] {
        let pat: [UInt16] = Self.plain.withUnsafeBufferPointer { t in Array(q.precomposedStringWithCanonicalMapping.utf8).withUnsafeBytes { b in var i = 0, out: [UInt16] = []; while i < b.count { out.append(letter(b, &i, t)) }; return out } }
        guard pat.count > 1 else { return [] }
        let options: String.CompareOptions = q.folding(options: .diacriticInsensitive, locale: nil) == q ? [.caseInsensitive, .diacriticInsensitive] : .caseInsensitive
        let cores = ProcessInfo.processInfo.activeProcessorCount
        return await withTaskGroup(of: [Hit].self) { g in
            for c in 0..<cores { g.addTask(priority: .userInitiated) {
                var out: [Hit] = []
                for i in stride(from: c, to: files.count, by: cores) {
                    if Task.isCancelled || out.count > limit { break }
                    guard let d = try? Data(contentsOf: files[i].url, options: .mappedIfSafe) else { continue }
                    d.withUnsafeBytes { (b: UnsafeRawBufferPointer) in Self.plain.withUnsafeBufferPointer { plain in
                        var at = 0, line = 1, counted = 0, found = 0
                        let first = pat[0]
                        while at < b.count, found < each {
                            if b[at] < 128, plain[Int(b[at])] != first { at += 1; continue }
                            var next = at, k = 0
                            while k < pat.count, letter(b, &next, plain) == pat[k] { k += 1 }
                            guard k == pat.count else { at += 1; continue }
                            var s = at, e = at
                            while s > 0, b[s - 1] != 10, at - s < 400 { s -= 1 }
                            while e < b.count, b[e] != 10, e - at < 400 { e += 1 }
                            let text = String(decoding: b[s..<e], as: UTF8.self)
                            if let r = text.range(of: q, options: options) {
                                while counted < s { if b[counted] == 10 { line += 1 }; counted += 1 }
                                let from = text.index(r.lowerBound, offsetBy: -40, limitedBy: text.startIndex) ?? text.startIndex
                                out.append(Hit(file: files[i], line: line, text: (from > text.startIndex ? "…" : "") + text[from...].prefix(160).trimmingCharacters(in: .whitespaces)))
                                found += 1
                                while at < b.count, b[at] != 10 { at += 1 }
                            }
                            at += 1
                        }
                    } }
                }
                return out
            } }
            var all: [Hit] = []
            for await part in g { all += part }
            return Array(all.sorted { ($0.file.rel, $0.line) < ($1.file.rel, $1.line) }.prefix(limit))
        }
    }
}

/// FSEvents: catches every way a file changes, including editors that replace it.
final class Watcher {
    let paths: Set<String>
    private var stream: FSEventStreamRef?
    private let handler: ([(path: String, dir: Bool)]) -> Void
    init(_ paths: Set<String>, handler: @escaping ([(path: String, dir: Bool)]) -> Void) {
        self.paths = paths
        self.handler = handler
        var ctx = FSEventStreamContext(version: 0, info: Unmanaged.passUnretained(self).toOpaque(), retain: nil, release: nil, copyDescription: nil)
        stream = FSEventStreamCreate(nil, { _, info, n, paths, flags, _ in
            let me = Unmanaged<Watcher>.fromOpaque(info!).takeUnretainedValue(), list = unsafeBitCast(paths, to: NSArray.self) as! [String]
            func has(_ i: Int, _ f: Int) -> Bool { flags[i] & UInt32(f) != 0 }
            // a folder counts when it came, went or was renamed, not when something in it was touched
            me.handler((0..<n).compactMap { i in
                let dir = has(i, kFSEventStreamEventFlagItemIsDir), whole = has(i, kFSEventStreamEventFlagMustScanSubDirs)
                return dir && !whole && !has(i, kFSEventStreamEventFlagItemCreated | kFSEventStreamEventFlagItemRemoved | kFSEventStreamEventFlagItemRenamed) ? nil : (list[i], dir || whole)
            })
        }, &ctx, Array(paths) as CFArray, FSEventStreamEventId(kFSEventStreamEventIdSinceNow), 0.15,
           FSEventStreamCreateFlags(kFSEventStreamCreateFlagFileEvents | kFSEventStreamCreateFlagUseCFTypes | kFSEventStreamCreateFlagNoDefer))
        if let stream { FSEventStreamSetDispatchQueue(stream, .main); FSEventStreamStart(stream) }
    }
    deinit { if let stream { FSEventStreamStop(stream); FSEventStreamInvalidate(stream); FSEventStreamRelease(stream) } }
}
