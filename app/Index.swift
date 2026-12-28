// What the notes in the folder say about each other: titles, tags, links, open tasks. And changes that touch many files at once.
import AppKit

struct Link: Sendable { let target: String, key: String, wiki: Bool, line: Int, text: String }
struct Todo: Identifiable, Sendable { let file: File, line: Int, text: String; var id: String { "\(file.rel):\(line)" } }
struct Note: Sendable {
    var stamp = Date.distantPast, title: String?, aliases: [String] = [], tags: Set<String> = [], links: [Link] = [], tasks: [(line: Int, text: String)] = []

    /// One pass over the bytes; code is skipped, so nothing in it counts as a tag or a link.
    init(_ d: Data) {
        if d.starts(with: Data("@eider".utf8)) { own(String(decoding: d, as: UTF8.self)); return }
        d.withUnsafeBytes { (b: UnsafeRawBufferPointer) in
            func str(_ r: Range<Int>) -> String { String(decoding: b[r], as: UTF8.self) }
            func word(_ c: UInt8) -> Bool { c >= 128 || (48...57).contains(c) || (65...90).contains(c) || (97...122).contains(c) || c == 95 || c == 45 || c == 47 }
            var s = b.count > 2 && b[0] == 0xEF && b[1] == 0xBB ? 3 : 0, n = 0, fence: UInt8 = 0, front = false, key = ""
            while s < b.count {
                var e = s
                while e < b.count, b[e] != 10 { e += 1 }
                defer { s = e + 1 }
                n += 1
                var p = s
                while p < e, b[p] == 32 || b[p] == 9 { p += 1 }
                let end = e > s && b[e - 1] == 13 ? e - 1 : e
                if n == 1, end - s == 3, str(s..<end) == "---" { front = true; continue }
                if front {
                    let l = str(s..<end)
                    if l == "---" || l == "..." { front = false; continue }
                    if let c = l.firstIndex(of: ":"), p == s, !l.hasPrefix("-") { key = l[..<c].lowercased(); add(key, String(l[l.index(after: c)...])) } else { add(key, l) }
                    continue
                }
                if end - p >= 3, b[p] == 96 || b[p] == 126, b[p + 1] == b[p], b[p + 2] == b[p] { fence = fence == 0 ? b[p] : fence == b[p] ? 0 : fence; continue }
                if fence != 0 { continue }
                if title == nil, end - p > 2, b[p] == 35, b[p + 1] == 32 { title = str(p + 2..<end).trimmingCharacters(in: CharacterSet(charactersIn: "# *_`")) }
                if end - p > 6, b[p] == 45 || b[p] == 42 || b[p] == 43, b[p + 1] == 32, b[p + 2] == 91, b[p + 3] == 32, b[p + 4] == 93 { tasks.append((n, str(p + 5..<min(end, p + 300)).trimmingCharacters(in: .whitespaces))) }
                var i = p, code = false
                while i < end {
                    let c = b[i]
                    if c == 96 { code.toggle() } else if !code {
                        if c == 91, i + 1 < end, b[i + 1] == 91 {
                            var j = i + 2
                            while j < end, b[j] != 93, b[j] != 124, b[j] != 35 { j += 1 }
                            let to = j < end && b[j] == 124 && b[j - 1] == 92 ? j - 1 : j // in a table the bar is written \|
                            if j < end, to > i + 2 { link(str(i + 2..<to), true, n, str(p..<min(end, p + 400))); i = j; continue }
                        } else if c == 93, i + 1 < end, b[i + 1] == 40 {
                            // <any text>, or a path in which brackets come in pairs
                            let angle = i + 2 < end && b[i + 2] == 60
                            var j = i + 2, open = 0
                            while j < end, angle ? b[j] != 62 : b[j] != 41 || open > 0 { open += b[j] == 40 ? 1 : b[j] == 41 ? -1 : 0; j += 1 }
                            var t = str(i + (angle ? 3 : 2)..<max(j, i + (angle ? 3 : 2)))
                            if !angle, let title = t.range(of: #"\s+["'(].*$"#, options: .regularExpression) { t.removeSubrange(title) }
                            if j < end, !t.isEmpty, !t.hasPrefix("#"), !t.contains(":") { link(String(t.prefix { $0 != "#" }), false, n, str(p..<min(end, p + 400))); i = j; continue }
                        } else if c == 35, i == p || [32, 9, 40, 91, 44].contains(b[i - 1]) {
                            var j = i + 1
                            while j < end, word(b[j]) { j += 1 }
                            let t = str(i + 1..<j)
                            if t.contains(where: \.isLetter), !([3, 6, 8].contains(t.count) && t.allSatisfy(\.isHexDigit)) { tags.insert(t) }
                            i = max(j, i + 1); continue
                        }
                    }
                    i += 1
                }
            }
        }
    }
    private mutating func add(_ key: String, _ raw: String) {
        let clean = { (s: Substring) in s.trimmingCharacters(in: CharacterSet(charactersIn: " \t\"'[]#-")) }
        switch key {
        case "title": if title == nil { let t = raw.trimmingCharacters(in: CharacterSet(charactersIn: " \t\"'")); title = t.isEmpty ? nil : t }
        case "alias", "aliases": aliases += raw.split(separator: ",").map(clean).filter { !$0.isEmpty }
        case "tag", "tags": tags.formUnion(raw.split(whereSeparator: { ", ".contains($0) }).map(clean).filter { !$0.isEmpty })
        default: break
        }
    }
    /// Our own format has a title and links; a # in it is only a character.
    private mutating func own(_ s: String) {
        for (i, l) in Library.lines(s).enumerated() {
            if title == nil, l.hasPrefix("  title:") { add("title", String(l.dropFirst(8))) }
            guard l.contains("{link ") else { continue }
            for m in l.matches(of: #/\{link ([^\s#][^\s#:]*)(?:#\S*)?: /#) { link(String(m.1), false, i + 1, String(l.trimmingCharacters(in: .whitespaces).prefix(400))) }
        }
    }
    private mutating func link(_ t: String, _ wiki: Bool, _ line: Int, _ text: String) {
        let plain = wiki ? t : t.removingPercentEncoding ?? t
        links.append(Link(target: plain, key: Library.stem(plain), wiki: wiki, line: line, text: text))
    }
}

extension Library {
    /// The name a link is looked up by: last path part, lower case, without its extension
    nonisolated static func stem(_ s: String) -> String {
        var k = s.trimmingCharacters(in: .whitespaces).lowercased().precomposedStringWithCanonicalMapping
        if let i = k.lastIndex(of: "/") { k = String(k[k.index(after: i)...]) }
        for x in noteExtensions where k.hasSuffix("." + x) { return String(k.dropLast(x.count + 1)) }
        return k
    }
    nonisolated static func read(_ files: [File], known: [String: Note]) async -> [String: Note] {
        let cores = max(2, ProcessInfo.processInfo.activeProcessorCount - 2)
        return await withTaskGroup(of: [(String, Note)].self) { g in
            for c in 0..<cores { g.addTask(priority: .utility) {
                var out: [(String, Note)] = []
                for i in stride(from: c, to: files.count, by: cores) {
                    if Task.isCancelled { break }
                    let f = files[i]
                    guard let at = try? FileManager.default.attributesOfItem(atPath: f.url.path)[.modificationDate] as? Date else { continue }
                    if let old = known[f.rel], old.stamp == at { out.append((f.rel, old)); continue }
                    guard let d = try? Data(contentsOf: f.url, options: .mappedIfSafe) else { continue }
                    var n = Note(d)
                    n.stamp = at
                    out.append((f.rel, n))
                }
                return out
            } }
            var all: [String: Note] = Dictionary(minimumCapacity: files.count)
            for await part in g { for (k, v) in part { all[k] = v } }
            return all
        }
    }

    /// Notes that link to this one, with the line that does.
    func backlinks(to url: URL) -> [(file: File, link: Link)] {
        let me = realPath(url.path), keys = Set([Self.stem(me)] + (rel(url).flatMap { notes[$0]?.aliases } ?? []).map { $0.lowercased() })
        return files.flatMap { f in (notes[f.rel]?.links ?? []).filter { keys.contains($0.key) && f.url.path != me && target(of: $0, in: f.url).map { realPath($0.path) } == me }.map { (f, $0) } }
    }
    func target(of l: Link, in file: URL) -> URL? { l.wiki ? resolve(l.target, from: file) ?? attachment(l.target) : locate(l.target, from: file) }
    nonisolated static func beside(_ path: String, _ file: URL) -> URL? {
        let u = URL(filePath: path, relativeTo: file.deletingLastPathComponent()).standardizedFileURL
        return [u, u.appendingPathExtension("md")].first { FileManager.default.fileExists(atPath: $0.path) }
    }
    func rel(_ url: URL) -> String? { root.flatMap { r in let p = realPath(url.path); return p.hasPrefix(r.path + "/") ? String(p.dropFirst(r.path.count + 1)) : nil } }
    var tags: [(name: String, count: Int)] {
        var n: [String: Int] = [:]
        for v in notes.values { for t in v.tags { n[t, default: 0] += 1 } }
        return n.map { ($0.key, $0.value) }.sorted { $0.0.localizedStandardCompare($1.0) == .orderedAscending }
    }
    var tasks: [Todo] { files.flatMap { f in (notes[f.rel]?.tasks ?? []).map { Todo(file: f, line: $0.line, text: $0.text) } } }

    nonisolated static func relative(_ to: URL, from dir: URL) -> String {
        // folders reached through a symlink have two names; compare the real ones
        let a = (realPath(to.deletingLastPathComponent().path) + "/" + to.lastPathComponent).split(separator: "/"), b = realPath(dir.path).split(separator: "/"), same = zip(a, b).prefix { $0 == $1 }.count
        return (Array(repeating: "..", count: b.count - same) + a.dropFirst(same).map(String.init)).joined(separator: "/")
    }
    /// Every note whose text must change when a file moves: links to it, and its own relative links when its folder changes.
    func relink(_ old: URL, to new: URL) -> [Change] {
        let me = realPath(old.path), moved = old.deletingLastPathComponent().path != new.deletingLastPathComponent().path
        let unique = files.filter { Self.stem($0.rel) == Self.stem(new.path) && $0.url.path != me }.isEmpty
        var out: [Change] = []
        for path in Set(backlinks(to: old).map(\.file.url.path) + [me]) {
            let file = URL(filePath: path), own = path == me, eider = file.pathExtension.lowercased() == "eider", dir = (own ? new : file).deletingLastPathComponent()
            if let c = Change(file, { text in
                (eider ? text : Self.rewrite(text, #"\[\[([^\[\]|#\\\n]+)"#) { t in
                    guard self.resolve(t, from: file).map({ realPath($0.path) }) == me else { return nil }
                    let ext = [".md", ".eider"].first(where: t.lowercased().hasSuffix) ?? ""
                    return (!unique || t.contains("/") ? (self.root.map { Self.relative(new, from: $0) } ?? new.lastPathComponent) as NSString : new.lastPathComponent as NSString).deletingPathExtension + ext
                }).flatMap { text in Self.rewrite(text, eider ? Self.braces : Self.inline) { whole in
                    let hash = whole.firstIndex(of: "#") ?? whole.endIndex, t = String(whole[..<hash])
                    guard !t.isEmpty, !t.contains(":"), let to = self.locate(t.removingPercentEncoding ?? t, from: file) else { return nil }
                    let toMe = realPath(to.path) == me, top = Self.beside(t.removingPercentEncoding ?? t, file) == nil
                    guard toMe || own && moved && !top else { return nil } // a path from the top stays right wherever the note goes
                    let r = (t.hasPrefix("/") ? "/" : "") + Self.relative(toMe ? new : to, from: top ? self.vault.home ?? dir : dir), bare = (t as NSString).pathExtension.isEmpty ? (r as NSString).deletingPathExtension : r
                    return (t.hasPrefix("./") ? "./" : "") + (bare.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed)?.replacingOccurrences(of: "(", with: "%28").replacingOccurrences(of: ")", with: "%29") ?? bare) + whole[hash...]
                } }
            }) { out.append(c) }
        }
        return out
    }
    /// The address in ](address) or ](<address>).
    nonisolated static let inline = #"\]\((?:<([^<>\n]+)>|((?:[^()\s<]|\([^()\s]*\))+))"#
    /// The address in {link address: text}.
    nonisolated static let braces = #"\{link (\S+): "#
    /// Replaces what a pattern's first matching group holds, wherever f gives something new.
    nonisolated static func rewrite(_ text: String, _ pattern: String, _ f: (String) -> String?) -> String? {
        let s = text as NSString, out = NSMutableString(string: text)
        for m in try! NSRegularExpression(pattern: pattern).matches(in: text, range: NSRange(location: 0, length: s.length)).reversed() {
            let r = (1..<m.numberOfRanges).map(m.range).first { $0.location != NSNotFound }!
            if let new = f(s.substring(with: r)) { out.replaceCharacters(in: r, with: new) }
        }
        return out as String
    }
    /// #old and #old/sub, in the text and in the front matter's list.
    nonisolated static func retag(_ text: String, _ old: String, _ new: String) -> String {
        let o = NSRegularExpression.escapedPattern(for: old), n = NSRegularExpression.escapedTemplate(for: new)
        let t = text.replacingOccurrences(of: #"(?m)(?<=^|[\s(\[,])#\#(o)(?![\p{L}\p{N}_-])"#, with: "#" + n, options: .regularExpression)
        var all = lines(t), inTags = false
        guard all[0].trimmingCharacters(in: .controlCharacters.union(["\u{FEFF}"])) == "---", let end = all.dropFirst().firstIndex(where: { ["---", "..."].contains($0.trimmingCharacters(in: .whitespacesAndNewlines)) }) else { return t }
        for i in 1..<end {
            let l = all[i]
            if l.first?.isLetter == true { inTags = l.lowercased().hasPrefix("tag") }
            guard inTags else { continue }
            let from = l.firstIndex(of: ":").map { l.index(after: $0) } ?? l.startIndex
            all[i] = l[..<from] + String(l[from...]).replacingOccurrences(of: #"(?<![\p{L}\p{N}_/-])\#(o)(?![\p{L}\p{N}_-])"#, with: n, options: .regularExpression)
        }
        return all.joined(separator: "\n")
    }
    /// Split at every \n. Swift counts \r\n as one character, so splitting the characters would miss it.
    nonisolated static func lines(_ s: String) -> [String] { s.unicodeScalars.split(separator: "\n", omittingEmptySubsequences: false).map(String.init) }
}

/// A file's bytes before and after. Only ever written if the file still holds exactly what was read.
struct Change {
    let url: URL, before: Data, after: Data
    init?(_ url: URL, _ edit: (String) -> String?) {
        guard let d = try? Data(contentsOf: url), let (t, e) = decode(d), let new = edit(t), new != t, let out = new.data(using: e) else { return nil }
        (self.url, before, after) = (URL(filePath: realPath(url.path)), d, out)
    }
}
@MainActor enum Edits {
    private(set) static var last: (name: String, changes: [Change], move: (from: URL, to: URL)?)?
    struct Refused: LocalizedError { let errorDescription: String? }

    /// All of them or none: a failure half way puts the first ones back.
    static func apply(_ name: String, _ changes: [Change], move: (from: URL, to: URL)? = nil) throws {
        let paths = Set(changes.map(\.url.path) + (move.map { [realPath($0.from.path)] } ?? []))
        if let d = NSDocumentController.shared.documents.first(where: { $0.isDocumentEdited && $0.fileURL.map { paths.contains(realPath($0.path)) } == true }) { throw Refused(errorDescription: "Save “\(d.displayName!)” first. This would change it on disk.") }
        for c in changes where (try? Data(contentsOf: c.url)) != c.before { throw Refused(errorDescription: "“\(c.url.lastPathComponent)” was just changed by another program. Nothing was written; please try again.") }
        if let move, FileManager.default.fileExists(atPath: move.to.path), realPath(move.to.path).lowercased() != realPath(move.from.path).lowercased() { throw Refused(errorDescription: "There is already a file called “\(move.to.lastPathComponent)”.") }
        var done: [Change] = []
        do {
            for c in changes { try write(c.after, to: c.url); done.append(c) }
            if let move { try Self.move(move.from, move.to) }
        } catch {
            for c in done { try? write(c.before, to: c.url) }
            throw error
        }
        last = (name, changes, move)
    }
    static func undo() throws {
        guard let l = last else { return }
        if let m = l.move { try move(m.to, m.from) }
        for c in l.changes {
            // a file that was edited since then keeps its newer text
            if (try? Data(contentsOf: c.url)) == c.after { try write(c.before, to: c.url) }
        }
        last = nil
    }
/// Moves the file and takes an open window along.
    private static func move(_ from: URL, _ to: URL) throws {
        let open = NSDocumentController.shared.documents.filter { $0.fileURL.map { $0.path == from.path || realPath($0.path) == from.path } == true }
        try FileManager.default.moveItem(at: from, to: to)
        for case let d as Document in open { d.fileURL = to; d.followed = true; d.editor?.moved() }
    }
    /// Replaces the file in one step and keeps its permissions, tags and creation date.
    static func write(_ d: Data, to url: URL) throws {
        let dir = try FileManager.default.url(for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: url, create: true), tmp = dir.appending(path: url.lastPathComponent)
        defer { try? FileManager.default.removeItem(at: dir) }
        try d.write(to: tmp)
        _ = try FileManager.default.replaceItemAt(url, withItemAt: tmp)
    }
}

/// What an Obsidian vault already decided about links, pictures and templates; plain defaults elsewhere.
struct Vault {
    private(set) var home: URL?, markdownLinks = false, attachments = "./assets", templates = "Templates", daily = "Daily", dailyTemplate = ""
    init(_ root: URL?) {
        var u = root
        for _ in 0..<6 { if let x = u, FileManager.default.fileExists(atPath: x.appending(path: ".obsidian").path) { home = x; break }; u = u?.deletingLastPathComponent() }
        func json(_ f: String) -> [String: Any] { home.flatMap { try? Data(contentsOf: $0.appending(path: ".obsidian/\(f).json")) }.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:] }
        let app = json("app"), notes = json("daily-notes")
        markdownLinks = app["useMarkdownLinks"] as? Bool ?? false
        if home != nil { attachments = app["attachmentFolderPath"] as? String ?? "/" }
        templates = json("templates")["folder"] as? String ?? templates
        daily = notes["folder"] as? String ?? (home != nil ? "" : daily)
        dailyTemplate = notes["template"] as? String ?? ""
        if home == nil { home = root }
        switch prefs.string(forKey: "links") { case "markdown": markdownLinks = true; case "wiki": markdownLinks = false; default: break }
        if let a = prefs.string(forKey: "attachments"), !a.isEmpty { attachments = "./" + a }
    }
    /// "./x" is beside the note, "/" the vault itself, anything else a folder in the vault.
    func pictures(for note: URL) -> URL {
        let name = attachments.replacingOccurrences(of: "{name}", with: note.deletingPathExtension().lastPathComponent), beside = note.deletingLastPathComponent()
        if name.hasPrefix(".") || home == nil { return beside.appending(path: name).standardizedFileURL }
        return name == "/" ? home! : home!.appending(path: name)
    }
    static func fill(_ t: String, title: String) -> String {
        let f = DateFormatter()
        func now(_ s: String) -> String { f.dateFormat = s; return f.string(from: .now) }
        return t.replacingOccurrences(of: "{{title}}", with: title).replacingOccurrences(of: "{{date}}", with: now("yyyy-MM-dd")).replacingOccurrences(of: "{{time}}", with: now("HH:mm"))
    }
    var templateFiles: [URL] { home.flatMap { try? FileManager.default.contentsOfDirectory(at: $0.appending(path: templates), includingPropertiesForKeys: nil) }?.filter { noteExtensions.contains($0.pathExtension) }.sorted { $0.path < $1.path } ?? [] }
}

/// git, only to read a file's last committed text and to commit one file when asked.
enum Git {
    static let ready = ["/Library/Developer/CommandLineTools", "/Applications/Xcode.app"].contains { FileManager.default.fileExists(atPath: $0) }
    static func run(_ args: [String], in dir: URL) async -> (ok: Bool, out: Data) { await run("/usr/bin/git", ["-C", dir.path] + args) }
    static func run(_ tool: String, _ args: [String]) async -> (ok: Bool, out: Data) {
        await Task.detached {
            let p = Process(), out = Pipe()
            p.executableURL = URL(filePath: tool)
            p.arguments = args
            p.standardOutput = out
            p.standardError = out
            guard (try? p.run()) != nil else { return (false, Data()) }
            let d = out.fileHandleForReading.readDataToEndOfFile()
            p.waitUntilExit()
            return (p.terminationStatus == 0, d)
        }.value
    }
    /// The committed bytes, without filters or hooks.
    static func committed(_ file: URL) async -> Data? {
        guard ready else { return nil }
        let r = await run(["cat-file", "blob", "HEAD:./\(file.lastPathComponent)"], in: file.deletingLastPathComponent())
        return r.ok ? r.out : nil
    }
}
