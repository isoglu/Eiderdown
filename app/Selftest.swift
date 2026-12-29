// Eiderdown --selftest <folder> <file.md>…: the whole chain in the real web view, for each file: load, byte-exact text back,
// an edit from outside, pictures, PDF and Word. Results land in <folder>. Your files are only read.
import AppKit
import PDFKit
import WebKit

@MainActor enum Selftest {
    static func start(_ args: [String]) {
        NSApp.setActivationPolicy(.accessory)
        setlinebuf(stdout)
        DispatchQueue.global().asyncAfter(deadline: .now() + 60) { // not main: it must notice a frozen app too
            print("FAIL: still running after 60 s"); exit(1) }
        Task {
            var failed = 0
            let out = URL(filePath: args[0])
            if let i = args.firstIndex(of: "--js") { do { try await probe(out, URL(filePath: args[i + 1]), URL(filePath: args[i + 2]), args.contains("--dark")) } catch { print("FAIL \((error as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? error)"); exit(1) }; exit(0) }
            do { try await app(out) } catch { failed += 1; print("FAIL app: \(error)") }
            do { try await folder(out) } catch { failed += 1; print("FAIL folder: \(error)") }
            do { try await eider(out) } catch { failed += 1; print("FAIL own format: \(error)") }
            for f in args.dropFirst() { do { try await check(URL(filePath: f), out) } catch { failed += 1; print("FAIL \(f): \(error)") } }
            print(failed == 0 ? "ok" : "\(failed) failed")
            exit(failed == 0 ? 0 : 1)
        }
    }
    struct Failure: Error { let what: String }
    static func expect(_ ok: Bool, _ what: String) throws { if !ok { throw Failure(what: what) } }

    /// Folder, search, live reload, conflict and saving, through the real document classes on throwaway files.
    static func app(_ out: URL) async throws {
        let dir = out.appending(path: "folder"), link = out.appending(path: "link"), fm = FileManager.default
        try? fm.removeItem(at: dir); try? fm.removeItem(at: link)
        try fm.createDirectory(at: dir.appending(path: "unter/tief"), withIntermediateDirectories: true)
        try fm.createSymbolicLink(at: link, withDestinationURL: dir) // folders reached through a symlink must work the same
        let one = dir.appending(path: "Eins.md"), two = dir.appending(path: "unter/tief/Zwei.md")
        let bytes = Data("\u{FEFF}# Eins\r\n\r\nSiehe [[zwei]].\r\n".utf8)
        try bytes.write(to: one)
        try "# Zwei\n\nerste Zeile\nÜber Größe\n".write(to: two, atomically: true, encoding: .utf8)
        let lib = Library.shared, docs = NSDocumentController.shared as! Documents
        func until(_ what: String, _ ok: () async throws -> Bool) async throws {
            for _ in 0..<60 { if try await ok() { return }; try await Task.sleep(for: .milliseconds(50)) }
            throw Failure(what: what)
        }
        lib.open(link)
        try await until("folder list: \(lib.files.map(\.rel))") { lib.files.map(\.rel) == ["Eins.md", "unter/tief/Zwei.md"] }
        let hits = await Library.search("über grö", in: lib.files)
        try expect(hits.count == 1 && hits[0].line == 4 && hits[0].text == "Über Größe", "search: \(hits)")
        try expect(Library.names("tief zw", in: lib.files).map(\.stem) == ["Zwei"], "names")
        try expect(lib.resolve("Zwei#x", from: one).map { realPath($0.path) } == realPath(two.path), "wikilink")

        docs.show(one)
        try await until("open") { (docs.documents.first as? Document)?.editor != nil }
        let doc = docs.documents.first as! Document, ed = doc.editor!
        func text() async throws -> String { try await ed.text() }
        try expect(ed.window?.toolbar?.items.isEmpty == false, "toolbar is empty")
        try await until("shown") { try await text() == doc.text }
        try await until("outline: \(ed.side.outline)") { ed.side.outline.map(\.text) == ["Eins"] && ed.side.words == 3 }
        let grown = bytes + Data("neu\r\n".utf8)
        try grown.write(to: one, options: .atomic)
        try await until("live reload") { try await text().hasSuffix("neu\r\n") }
        try expect(!doc.isDocumentEdited, "reload must not count as an edit")
        try await ed.page.call("view.dispatch({ changes: { from: 0, insert: 'X' } })")
        try await until("edited flag") { doc.isDocumentEdited }
        try "von außen".write(to: one, atomically: true, encoding: .utf8)
        try await until("conflict question") { ed.window?.attachedSheet != nil }
        try expect(try await text().hasPrefix("\u{FEFF}X# Eins\r\n"), "a conflict must not touch unsaved text")
        ed.window!.endSheet(ed.window!.attachedSheet!, returnCode: .alertSecondButtonReturn)
        try await until("load from disk") { try await text() == "von außen" }
        try grown.write(to: one, options: .atomic)
        try await until("back") { try await text().hasSuffix("neu\r\n") }
        try await ed.page.call("view.dispatch({ changes: { from: 0, insert: 'X' } })")
        try await until("edited flag") { doc.isDocumentEdited }
        var copied = false
        doc.autosave(withImplicitCancellability: false) { copied = $0 == nil } // AppKit does this on quitting; it used to freeze the app
        try await until("a copy of unsaved text") { copied }
        let copy = doc.autosavedContentsFileURL
        try expect(try copy.map { try Data(contentsOf: $0) }?.starts(with: Data("\u{FEFF}X".utf8)) == true && doc.isDocumentEdited && (try Data(contentsOf: one)) == grown, "the copy holds the new text, the file the old")
        doc.save(nil)
        try await until("save") { !doc.isDocumentEdited && !fm.fileExists(atPath: copy!.path) }
        try expect(try Data(contentsOf: one) == Data("\u{FEFF}X".utf8) + grown.dropFirst(3), "saved bytes")
        docs.show(two, in: ed)
        try await until("swap") { ed.document as? Document !== doc && docs.documents.count == 1 }
        try await map(docs, two, until)
        let window = ed.window!
        docs.documents.forEach { $0.close() }
        docs.welcome(nil)
        try expect(docs.documents.first?.fileURL == nil && docs.documents.first?.autosavedContentsFileURL == nil, "the welcome page must not point into the app")
        docs.documents.forEach { $0.close() }
        _ = window
        print("pass app: folder, search, live reload, conflict, save, swap, graph")
    }

    /// The map in its window: it shows the note in front, follows it, and a click opens a note.
    static func map(_ docs: Documents, _ two: URL, _ until: (String, () async throws -> Bool) async throws -> Void) async throws {
        docs.graph(nil)
        var g = Graph.live!.page
        func now() async throws -> String { try await g.call("return [...document.querySelectorAll('#scope button')].map(b => b.ariaPressed).join() + ' ' + (document.getElementById('said')?.textContent ?? '')") as? String ?? "" }
        func click(_ id: String, _ meta: Bool) async throws {
            _ = try await g.call("const c = document.querySelector('canvas'), [x, y] = c.spot(id), at = { clientX: x, clientY: y, pointerId: 1, metaKey: meta, bubbles: true }; c.setPointerCapture = () => {}; for (const t of ['pointermove', 'pointerdown', 'pointerup']) c.dispatchEvent(new PointerEvent(t, at))", ["id": id, "meta": meta])
        }
        func shown(_ id: String) async throws -> Bool { try await g.call("const c = document.querySelector('canvas'); return String(c.spot()) === String(c.spot(id))", ["id": id]) as? Bool == true }
        func open() -> [String] { docs.documents.compactMap { $0.fileURL?.lastPathComponent }.sorted() }
        try await until("map of the note") { try await now() == "true,false 1 note up to two links away" }
        try await click("Eins.md", false)
        try await until("a click on the map opens the note: \(open())") { open() == ["Eins.md"] }
        try await until("the map follows") { try await shown("Eins.md") }
        _ = try await g.call("document.querySelectorAll('#scope button')[1].click()")
        try await until("map of the folder") { try await now().hasPrefix("false,true ") }
        try await click("unter/tief/Zwei.md", true)
        try await until("a click with the command key opens a second tab: \(open())") { open() == ["Eins.md", "Zwei.md"] }
        try await until("the map follows to the new tab") { try await shown("unter/tief/Zwei.md") }
        Graph.live!.window.close()
        try expect(Graph.live == nil, "the map closes")
        docs.documents.forEach { $0.close() }
        docs.welcome(nil)
        docs.graph(nil)
        g = Graph.live!.page
        try await until("without a note, the whole folder") { try await now().hasPrefix("false,true 2 notes") }
        try await click("Eins.md", false)
        try await until("a click keeps the whole folder: \(open())") { open() == ["Eins.md"] ? try await shown("Eins.md") : false }
        try expect(try await now().hasPrefix("false,true 2 notes"), "still the whole folder")
        Graph.live!.window.close()
    }
    /// The map of the whole folder must say the same as following every link one by one.
    static func web() async throws {
        let lib = Library.shared, w = await lib.web(), place = Dictionary(uniqueKeysWithValues: w.files.enumerated().map { ($1.rel, $0) })
        var want = [Set<Int>](repeating: [], count: w.files.count)
        for (i, f) in w.files.enumerated() { for l in lib.notes[f.rel]?.links ?? [] { if let t = lib.target(of: l, in: f.url).flatMap(lib.rel).flatMap({ place[$0] }), t != i { want[i].insert(t); want[t].insert(i) } } }
        try expect(w.near.map(Set.init) == want && w.near.map(\.count) == want.map(\.count) && want.contains { !$0.isEmpty }, "map: \(w.near) instead of \(want)")
    }

    /// Index, links, renaming, tags, replacing, undo and settings of a vault, on throwaway notes.
    static func folder(_ out: URL) async throws {
        let dir = URL(filePath: realPath(out.path)).appending(path: "notes"), fm = FileManager.default, lib = Library.shared
        try? fm.removeItem(at: dir)
        func put(_ name: String, _ text: String) throws { let u = dir.appending(path: name); try fm.createDirectory(at: u.deletingLastPathComponent(), withIntermediateDirectories: true); try Data(text.utf8).write(to: u) }
        func get(_ name: String) -> String { (try? String(contentsOf: dir.appending(path: name), encoding: .utf8)) ?? "missing" }
        func ready() async throws {
            lib.open(dir)
            for _ in 0..<100 where lib.notes.count != lib.files.count || lib.files.isEmpty || lib.scanning { try await Task.sleep(for: .milliseconds(20)) }
        }
        try put("A.md", "---\r\ntags: [one, area/x]\r\naliases: [Erster, \"Der Zweite\"]\r\n---\r\n# Größe **A**\r\n\r\nTo [[B]], [b](sub/B.md#part-1), [[B#Part 1|named]] and ![[B]]. #topic #topic/sub #fff `#no [[no]]`\r\n\r\n```\r\n#code [[code]]\r\n- [ ] no\r\n```\r\n- [ ] first task\r\n- [x] done\r\n")
        try put("sub/B.md", "# B\n\n## Part 1\n\nUp to [A](../A.md), ![p](../pics/p%201.png) and [[Erster]]. [c](C%20(1).md) [c](<C (1).md#x>) [top](sub/C%20(1).md) [gh](/sub/B.md) ![[p 1.png]] [t](../A.md \"Title (x)\"). The brown fox is quick. #topicality\n\n* [ ] second #topic\n")
        try put("sub/C (1).md", "Nothing here. #one [gone](gone.md) [[Nowhere]]\n\n| a |\n| --- |\n| [[B\\|name]] <img src='../pics/in html.png'> |\n")
        try put(".obsidian/app.json", "{\"useMarkdownLinks\": true, \"attachmentFolderPath\": \"pics\"}")
        try put("Templates/Meeting.md", "# {{title}}\n")
        try put("pics/p 1.png", "x"); try put("pics/unused.png", "x"); try put("pics/in html.png", "x")
        try await ready()
        let a = dir.appending(path: "A.md"), b = dir.appending(path: "sub/B.md"), c = dir.appending(path: "sub/C (1).md"), n = lib.notes["A.md"]!
        try expect(n.title == "Größe **A" || n.title == "Größe **A**", "title \(n.title ?? "none")")
        try expect(n.aliases == ["Erster", "Der Zweite"] && n.tags == ["one", "area/x", "topic", "topic/sub"], "aliases and tags: \(n.aliases) \(n.tags)")
        try expect(n.links.map(\.target) == ["B", "sub/B.md", "B", "B"] && n.tasks.map(\.text) == ["first task"], "links and tasks: \(n.links.map(\.target)) \(n.tasks)")
        try expect(lib.backlinks(to: a).count == 3 && lib.backlinks(to: c).count == 3 && lib.attachment("p 1.png") == dir.appending(path: "pics/p 1.png") && lib.backlinks(to: b).count == 5, "backlinks: \(lib.backlinks(to: a).count) \(lib.backlinks(to: b).count)")
        try expect(lib.resolve("der zweite", from: b) == a && lib.resolve("sub/b", from: a) == b, "alias or path")
        try expect(lib.vault.markdownLinks && lib.vault.pictures(for: b).path == dir.appending(path: "pics").path && lib.vault.templateFiles.count == 1, "Obsidian settings")
        try await web()
        lib.open(dir.appending(path: "sub")) // links from the top of the vault, seen from a folder inside it
        lib.changed([(c.path, false)]) // macOS may report a file before the folder is listed
        try expect(lib.scanning, "one early file is not the whole folder")
        for _ in 0..<100 where lib.busy || lib.notes.isEmpty { try await Task.sleep(for: .milliseconds(20)) }
        try await web()
        try await ready()
        let star = [Array(1...400)] + Array(repeating: [0], count: 400), row = [[1], [0, 2], [1, 3], [2]]
        try expect(Graph.pick(star, 0).show.count == 301 && Graph.pick(star, 0).edges.count == 600 && Graph.pick(star, nil).show.count == 401 && Graph.pick(row, 0).show.sorted() == [0, 1, 2], "which notes the map shows")
        for (q, want) in [("tag:topic", ["A", "B"]), ("path:sub tag:one", ["C (1)"]), ("quick fox", ["B"]), ("/br\\w+ fox/", ["B"]), ("GROß", ["A"])] as [(String, [String])] {
            let r = await lib.find(q), got = Set(r.names.map(\.stem) + r.hits.map(\.file.stem)).sorted()
            try expect(got == want, "search \(q): \(got)")
        }

        func all() -> [String] { ["A.md", "sub/B.md", "sub/C (1).md"].map(get) }
        let before = all()
        try Edits.apply("Rename", lib.relink(b, to: dir.appending(path: "sub/New name.md")), move: (b, dir.appending(path: "sub/New name.md")))
        try expect(get("A.md").contains("To [[New name]], [b](sub/New%20name.md#part-1), [[New name#Part 1|named]] and ![[New name]]"), "links after a rename: \(get("A.md"))")
        try expect(get("sub/C (1).md").contains("| [[New name\\|name]] <"), "a link in a table: \(get("sub/C (1).md"))")
        try await ready()
        try await web()
        try Edits.undo()
        try expect(all() == before, "undo must bring back every byte")
        try await ready()
        try Edits.apply("Move", lib.relink(b, to: dir.appending(path: "B.md")), move: (b, dir.appending(path: "B.md")))
        try expect(get("B.md").contains("[A](A.md), ![p](pics/p%201.png) and [[Erster]]. [c](sub/C%20%281%29.md) [c](<sub/C%20%281%29.md#x>) [top](sub/C%20(1).md) [gh](/B.md) ![[p 1.png]] [t](A.md \"Title (x)\")") && get("A.md").contains("[b](B.md#part-1)"), "links after a move: \(get("B.md"))")
        try Edits.undo()
        try expect(all() == before, "undo of a move")
        try await ready()
        let tagged = lib.files.compactMap { Change($0.url) { Library.retag($0, "topic", "theme") } }
        try Edits.apply("Tag", tagged)
        try expect(get("A.md").contains("#theme #theme/sub #fff") && get("sub/B.md").contains("#topicality") && get("sub/B.md").contains("second #theme"), "rename a tag: \(get("sub/B.md"))")
        try Edits.undo()
        try Edits.apply("Tag", lib.files.compactMap { Change($0.url) { Library.retag($0, "one", "eins") } })
        try expect(get("A.md").contains("tags: [eins, area/x]") && get("sub/C (1).md").contains("#eins") && get("A.md").contains("\r\n"), "rename a tag in the properties")
        try Edits.undo()
        try expect(all() == before, "undo of the tags")

        // whole folders that come, are renamed and go, as another program does it
        func seen(_ what: String, _ want: [String]) async throws {
            for _ in 0..<100 { if Set(lib.files.map(\.rel).filter { $0.contains("moved") }) == Set(want), Set(lib.notes.keys.filter { $0.contains("moved") }) == Set(want) { return }; try await Task.sleep(for: .milliseconds(50)) }
            throw Failure(what: "\(what): \(lib.files.map(\.rel)) \(lib.notes.keys.sorted())")
        }
        let away = dir.deletingLastPathComponent().appending(path: "away-\(UUID().uuidString)"), here = dir.appending(path: "sub/moved in"), there2 = dir.appending(path: "moved on")
        try fm.createDirectory(at: away.appending(path: "deep"), withIntermediateDirectories: true)
        for n in ["Z.md", "deep/Y.md"] { try Data("see [[A]]".utf8).write(to: away.appending(path: n)) }
        try fm.moveItem(at: away, to: here)
        try await seen("a folder moved in", ["sub/moved in/Z.md", "sub/moved in/deep/Y.md"])
        try expect(lib.files == Library.sorted(lib.files) && lib.backlinks(to: a).count == 5 && lib.resolve("Y", from: a) != nil, "links from the new folder, in order")
        try fm.moveItem(at: here, to: there2)
        try await seen("a folder renamed", ["moved on/Z.md", "moved on/deep/Y.md"])
        try fm.moveItem(at: there2, to: away)
        try await seen("a folder moved out", [])
        try expect(lib.backlinks(to: a).count == 3 && lib.resolve("Y", from: a) == nil, "nothing left of it")

        // renaming the open note: the window follows, shows the corrected links and still saves
        let docs = NSDocumentController.shared as! Documents, there = dir.appending(path: "Moved B.md")
        try await ready()
        docs.show(b)
        func until(_ what: String, _ ok: () async throws -> Bool) async throws {
            for _ in 0..<80 { if try await ok() { return }; try await Task.sleep(for: .milliseconds(50)) }
            throw Failure(what: what)
        }
        try await until("open") { (docs.documents.first as? Document)?.editor != nil }
        let doc = docs.documents.first as! Document, ed = doc.editor!
        try await until("shown") { try await ed.text() == before[1] }
        try Edits.apply("Move", lib.relink(b, to: there), move: (b, there))
        try await until("the open note shows its new links") { try await ed.text().contains("[A](A.md)") }
        try expect(doc.fileURL?.path == there.path && !doc.isDocumentEdited && ed.window?.attachedSheet == nil, "the window follows the file")
        try await ed.page.call("view.dispatch({ changes: { from: 0, insert: 'X' } })")
        try await until("edited") { doc.isDocumentEdited }
        do { try Edits.apply("Blocked", [Change(there) { $0 + "y" }!]); throw Failure(what: "changed a file with unsaved edits") } catch is Edits.Refused {}
        doc.save(nil)
        try await until("saved after the move") { !doc.isDocumentEdited && get("Moved B.md").hasPrefix("X# B") }
        try await ed.page.call("view.dispatch({ changes: { from: 0, insert: 'Y' } })")
        try await until("edited again") { doc.isDocumentEdited }
        doc.save(nil)
        try await until("saved a second time") { !doc.isDocumentEdited && get("Moved B.md").hasPrefix("YX# B") }
        prefs.register(defaults: ["autosave": true]) // seen by this process only
        try await ed.page.call("view.dispatch({ changes: { from: 0, insert: 'Z' } })")
        try await until("saved by itself") { get("Moved B.md").hasPrefix("ZYX# B") && !doc.isDocumentEdited }
        prefs.register(defaults: ["autosave": false])
        if Git.ready {
            for c in [["init", "-q"], ["config", "user.name", "Test"], ["config", "user.email", "test@example.org"], ["config", "commit.gpgsign", "false"], ["config", "core.hooksPath", "/dev/null"]] { let r = await Git.run(c, in: dir); try expect(r.ok, "git \(c)") }
            func commit() async throws {
                ed.commit(nil)
                try await until("asked for a message") { ed.window?.attachedSheet != nil }
                func find<T: NSView>(_ v: NSView, _ ok: (T) -> Bool) -> T? { if let t = v as? T, ok(t) { return t }; for s in v.subviews { if let t = find(s, ok) { return t } }; return nil }
                let sheet = ed.window!.attachedSheet!.contentView!
                (find(sheet) { (f: NSTextField) in f.isEditable })!.stringValue = "First"
                (find(sheet) { (b: NSButton) in b.title == "Commit" })!.performClick(nil)
            }
            try await commit()
            try await until("committed") { await Git.committed(there) == (try? Data(contentsOf: there)) }
            let files = await Git.run(["ls-files"], in: dir)
            try expect(String(decoding: files.out, as: UTF8.self) == "Moved B.md\n", "only this file is committed")
            try await ed.page.call("view.dispatch({ changes: { from: 0, insert: 'W' } })")
            ed.changesSinceCommit(nil)
            try await until("changes since the commit") { ed.comparing == "commit" }
            ed.changesSinceCommit(nil)
            try expect(ed.comparing == nil, "comparing ends")
        }
        docs.documents.forEach { $0.close() }
        try fm.removeItem(at: there) // the test's own file
        for (n, t) in zip(["A.md", "sub/B.md", "sub/C (1).md"], before) { try put(n, t) }
        try await ready()

        // a file changed in between must stop everything
        let two = [Change(a) { $0 + "x" }!, Change(c) { $0 + "x" }!]
        try Data("other".utf8).write(to: c)
        do { try Edits.apply("Late", two); throw Failure(what: "wrote over a newer file") } catch is Edits.Refused {}
        try expect(get("A.md") == before[0] && get("sub/C (1).md") == "other", "nothing may be written when one file is newer")
        try Data(before[2].utf8).write(to: c)
        try await ready()
        Files.finish(lib.tasks.first { $0.text.hasPrefix("second") }!)
        try expect(get("sub/B.md").contains("* [x] second #topic"), "tick a task")
        Files.finish(lib.tasks.first { $0.text.hasPrefix("first") }!)
        try expect(get("A.md") == before[0].replacingOccurrences(of: "[ ] first", with: "[x] first"), "tick a task in a file with Windows line endings")
        let report = await Files.check()
        try expect(report.contains("nowhere: 2") && report.contains("`gone.md`") && report.contains("uses: 1") && report.contains("unused.png"), report)
        try expect(try Files.create("Neu", in: dir, template: lib.vault.templateFiles[0]).lastPathComponent == "Neu.md" && get("Neu.md") == "# Neu\n", "template")
        print("pass folder: index, backlinks, search, rename, move, tags, undo, folders, tasks, check, autosave, git, map")
    }

    /// Our own format in a folder: found, linked, renamed, opened, saved as what it is, and copied as Markdown.
    static func eider(_ out: URL) async throws {
        let dir = URL(filePath: realPath(out.path)).appending(path: "own"), fm = FileManager.default, lib = Library.shared, docs = NSDocumentController.shared as! Documents
        try? fm.removeItem(at: dir)
        try fm.createDirectory(at: dir, withIntermediateDirectories: true)
        func put(_ n: String, _ t: String) throws { try Data(t.utf8).write(to: dir.appending(path: n)) }
        func get(_ n: String) -> String { (try? String(contentsOf: dir.appending(path: n), encoding: .utf8)) ?? "missing" }
        let text = "@eider 0.1\n  title: My report\n@ai claude  Claude\n\nSee {link Note.md: the note} and {link https://example.org/a: a page}, #notatag [[Note]].\n  id: a\n  by: claude\n"
        try put("Report.eider", text); try put("Report.md", "# Twin\n"); try put("Note.md", "[[Report.eider]] [r](Report.eider) [[Report]]\n")
        lib.open(dir)
        for _ in 0..<100 where lib.notes.count != 3 || lib.scanning { try await Task.sleep(for: .milliseconds(20)) }
        let n = lib.notes["Report.eider"]!, note = dir.appending(path: "Note.md"), report = dir.appending(path: "Report.eider")
        try expect(n.title == "My report" && n.links.map(\.target) == ["Note.md"] && n.tags.isEmpty, "index: \(n)")
        try expect(lib.notes["Note.md"]!.links.map { lib.target(of: $0, in: note)?.lastPathComponent } == ["Report.eider", "Report.eider", "Report.md"], "a bare name means the Markdown note")
        try await web()
        try Edits.apply("Rename", lib.relink(note, to: dir.appending(path: "New note.md")), move: (note, dir.appending(path: "New note.md")))
        try expect(get("Report.eider") == text.replacingOccurrences(of: "{link Note.md:", with: "{link New%20note.md:"), "link after a rename: \(get("Report.eider"))")
        docs.show(report)
        for _ in 0..<60 where docs.documents.isEmpty { try await Task.sleep(for: .milliseconds(50)) }
        let doc = docs.documents.first as! Document, ed = doc.editor!
        try expect(doc.own && doc.writableTypes(for: .saveAsOperation) == ["com.isoglu.eiderdown.document"] && doc.fileNameExtension(forType: doc.fileType!, saveOperation: .saveAsOperation) == "eider", "the document keeps its format")
        let button = try await ed.page.call("await new Promise(r => setTimeout(r, 100)); const b = document.querySelector('aside button'); b?.click(); return b?.title") as? String
        try expect(button?.contains(NSFullUserName()) == true, "check button: \(button ?? "none")")
        for _ in 0..<40 where !doc.isDocumentEdited { try await Task.sleep(for: .milliseconds(25)) }
        try expect(!get("Report.eider").contains("checked:"), "nothing is written before saving")
        doc.save(nil)
        for _ in 0..<80 where doc.isDocumentEdited { try await Task.sleep(for: .milliseconds(25)) }
        try expect(get("Report.eider").contains("  checked: ") && get("Report.eider").contains("  \(NSFullUserName())\n"), "the check is saved: \(get("Report.eider"))")
        func item(_ a: Selector, _ name: String? = nil) -> Bool { let i = NSMenuItem(title: "", action: a, keyEquivalent: ""); i.representedObject = name; return ed.validateMenuItem(i) }
        try expect(item(#selector(Editor.saveMarkdown)) && item(#selector(Editor.editorCommand), "bold") && !item(#selector(Editor.editorCommand), "h1") && !item(#selector(Editor.insertPicture)), "menu for our own format")
        let md = try await ed.page.call("return eider.markdown()") as? String ?? ""
        try expect(md == "# My report\n\nSee [the note](New%20note.md) and [a page](https://example.org/a), \\#notatag \\[\\[Note\\]\\].\n\n", "Markdown copy: \(md)")
        docs.show(dir.appending(path: "New note.md"), in: ed)
        for _ in 0..<60 where (ed.document as? Document)?.own != false { try await Task.sleep(for: .milliseconds(50)) }
        try expect(!item(#selector(Editor.saveMarkdown)) && item(#selector(Editor.editorCommand), "h1"), "menu for Markdown")
        docs.documents.forEach { $0.close() }
        print("pass own format: folder, links, rename, check, save, menu, Markdown copy")
    }

    /// Eiderdown --selftest <folder> --js script.js file.md [--dark]: runs a script on the open file, prints what it returns, takes a picture.
    static func probe(_ out: URL, _ js: URL, _ md: URL, _ dark: Bool) async throws {
        Library.shared.open(md.deletingLastPathComponent())
        while Library.shared.notes.isEmpty { try await Task.sleep(for: .milliseconds(20)) }
        (NSDocumentController.shared as! Documents).show(md)
        while (NSDocumentController.shared.documents.first as? Document)?.editor == nil { try await Task.sleep(for: .milliseconds(50)) }
        let doc = NSDocumentController.shared.documents.first as! Document, ed = doc.editor!
        ed.window!.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
        ed.window!.setFrame(NSRect(x: -4000, y: 0, width: 1240, height: 1300), display: true)
        while try await ed.text() != doc.text { try await Task.sleep(for: .milliseconds(50)) } // or the page would load it over the test's own texts
        let r = try await ed.page.call(try String(contentsOf: js, encoding: .utf8), ["DIR": md.deletingLastPathComponent().path])
        if let r { print(JSONSerialization.isValidJSONObject(r) ? String(decoding: try JSONSerialization.data(withJSONObject: r, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]), as: UTF8.self) : r) }
        try await Task.sleep(for: .milliseconds(400))
        try expect(!ed.side.outline.isEmpty, "the sidebar has no outline")
        try await shot(ed.page.view, out.appending(path: "probe.png"))
    }
    static func check(_ url: URL, _ out: URL) async throws {
        let name = url.deletingPathExtension().lastPathComponent, own = url.pathExtension == "eider", data = try Data(contentsOf: url)
        guard let (text, encoding) = decode(data) else { throw Failure(what: "cannot decode") }
        let w = NSWindow(contentRect: NSRect(x: -4000, y: 0, width: 1000, height: 1300), styleMask: .borderless, backing: .buffered, defer: false)
        w.isReleasedWhenClosed = false
        let p = Page("editor", frame: w.contentLayoutRect)
        p.answer = Page.beside(url.deletingLastPathComponent())
        w.contentView = p.view
        w.orderBack(nil)
        try await p.call("return 1") // the page itself has loaded
        var clock = ContinuousClock.now
        func ms() -> Int { let d = ContinuousClock.now - clock; clock = .now; return Int(d / .milliseconds(1)) }
        try await p.call("eider.load({text, dir, eider: own}); view.measure(); await new Promise(r => setTimeout(r))", ["text": text, "own": own, "dir": url.deletingLastPathComponent().path])
        let load = ms()
        let back = try await p.call("return eider.text()") as? String
        try expect(back?.data(using: encoding) == data, "text came back different")
        try await Task.sleep(for: .milliseconds(900))
        try await shot(p.view, out.appending(path: "\(name).png"))
        _ = ms()
        try await p.call("view.scrollDOM.scrollTop = view.scrollDOM.scrollHeight / 2; await new Promise(r => setTimeout(r, 60)); eider.reload(text)", ["text": text + "\nadded by another program\n"])
        let after = try await p.call("return [eider.text(), view.scrollDOM.scrollTop > 0 || view.scrollDOM.scrollHeight <= view.scrollDOM.clientHeight + 1, view.scrollDOM.scrollTop, view.scrollDOM.scrollHeight, view.scrollDOM.clientHeight]") as! [Any]
        try expect(after[0] as? String == text + "\nadded by another program\n" && after[1] as? Bool == true, "outside edit: \(after)".suffix(300).description)
        try await p.call("eider.reload(text)", ["text": text])
        let typing = try await p.call("""
            const at = view.state.doc.line(Math.ceil(view.state.doc.lines / 2)).to, t = performance.now()
            for (let i = 0; i < 20; i++) view.dispatch({ changes: { from: at + i, insert: 'x' } })
            const ms = (performance.now() - t) / 20
            eider.reload(text)
            return ms
            """, ["text": text]) as? Double ?? 0
        if name == "Welcome" { try await touch(p, text) }
        _ = ms()
        let paper = try await Export(text: text, own: own, dir: url.deletingLastPathComponent().path, title: name)
        let pdf = out.appending(path: "\(name).pdf")
        try await paper.pdf(to: pdf)
        let pages = PDFDocument(url: pdf)?.pageCount ?? 0
        let letters = PDFDocument(url: pdf)?.string?.count ?? 0
        try expect(pages > 0 && letters > text.count / 3, "empty PDF: \(letters) letters on \(pages) pages")
        if name == "All" {
            let doc = PDFDocument(url: pdf)!, inside = doc.page(at: 0)!.annotations.filter { $0.type == "Link" && $0.action is PDFActionGoTo }.count
            try expect(doc.outlineRoot?.child(at: 0)?.numberOfChildren == 6 && doc.outlineRoot?.child(at: 0)?.child(at: 3)?.destination?.page.map(doc.index) == 2, "PDF bookmarks")
            try expect(inside == 6 && pages == 3, "PDF contents links: \(inside), \(pages) pages")
        }
        let pdfTime = ms()
        try await Export.word(p, title: name).write(to: out.appending(path: "\(name).docx"))
        try await paper.html(to: out.appending(path: "\(name).html"))
        print("pass \(name): \(data.count / 1000) KB, shown in \(load) ms, a keystroke takes \(String(format: "%.1f", typing)) ms, PDF \(pages) pages in \(pdfTime) ms, Word in \(ms()) ms")
        w.close()
    }
    /// Clicks and typing, on the welcome page.
    static func touch(_ p: Page, _ text: String) async throws {
        let r = try await p.call("""
            const wait = ms => new Promise(r => setTimeout(r, ms)), out = {}
            eider.goto('write'); await wait(120)
            const boxes = [...document.querySelectorAll('.i-task input')]
            boxes[1].click(); await wait(20)
            out.tick = eider.text() === text.replace('[ ] Tick', '[x] Tick')
            document.querySelectorAll('.i-task input')[1].click(); await wait(20)
            const td = [...document.querySelectorAll('.table td')].find(t => t.textContent === 'Italic')
            td.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
            const open = td.contentEditable
            td.textContent = 'A | B'; td.dispatchEvent(new InputEvent('input', { bubbles: true })); await wait(20)
            out.cell = open === 'plaintext-only' && td.isConnected && eider.text() === text.replace('| Italic |', '| A \\\\| B |')
            td.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); await wait(20)
            out.painted = td.textContent === 'A | B' && td.contentEditable === 'inherit' && td.nextSibling.contentEditable === 'plaintext-only'
            td.nextSibling.blur()
            eider.reload(text); await wait(20)
            const bold = text.indexOf('**⌘O**')
            const shown = () => [...document.querySelectorAll('.cm-line')].find(l => l.textContent.includes('whole folder')).textContent
            out.hidden = !shown().includes('**')
            view.focus(); view.dispatch({ selection: { anchor: bold + 3 } }); await wait(60)
            out.revealed = !document.hasFocus() || shown().includes('**')
            const end = text.indexOf('exactly as you typed it.') + 24
            view.dispatch({ selection: { anchor: end } })
            view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true })); await wait(20)
            out.enter = eider.text() === text.slice(0, end) + '\\n\\n' + text.slice(end)
            eider.run('undo'); await wait(20)
            out.undo = eider.text() === text
            view.contentDOM.blur(); eider.reload(text)
            return out
            """, ["text": text]) as! [String: Any]
        for (k, v) in r { try expect(v as? Bool == true, "interaction: \(k)") }
    }
    static func shot(_ v: WKWebView, _ url: URL) async throws {
        let img = try await v.takeSnapshot(configuration: nil)
        try NSBitmapImageRep(data: img.tiffRepresentation!)!.representation(using: .png, properties: [:])!.write(to: url)
    }
}
