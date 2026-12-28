import SwiftUI

struct Heading: Identifiable { let id: Int, level: Int, text: String, line: Int, number: String }

@MainActor @Observable final class SideModel {
    enum Tab: String, CaseIterable { case files = "Files", outline = "Outline", links = "Links", tags = "Tags", tasks = "Tasks"
        var icon: String { [.files: "folder", .outline: "list.bullet.indent", .links: "link", .tags: "number", .tasks: "checklist"][self]! } }
    var tab = Library.shared.root == nil ? Tab.outline : .files
    var query = ""
    var focus = 0
    var outline: [Heading] = []
    var words = 0
    var current: URL?
    var unfolded: Set<String> = []
    @ObservationIgnored var open: (URL, Int?, _ tab: Bool) -> Void = { _, _, _ in }
    @ObservationIgnored var jump: (Int) -> Void = { _ in }
    @ObservationIgnored var rename: (Heading) -> Void = { _ in }
}

struct Sidebar: View {
    @Bindable var model: SideModel
    @State private var names: [File] = []
    @State private var hits: [Hit] = []
    @State private var pdfs: [URL] = []
    @State private var answered = "" // the search whose results are shown
    @State private var replacing = false
    @State private var replacement = ""
    @State private var mentions: [Hit] = []
    @FocusState private var typing: Bool
    private var library: Library { .shared }

    var body: some View {
        VStack(spacing: 8) {
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField(library.root.map { "Search \($0.lastPathComponent)" } ?? "Search", text: $model.query)
                    .textFieldStyle(.plain).focused($typing)
                    .onKeyPress(.escape) { model.query = ""; typing = false; return .handled }
                    .onSubmit { if let f = names.first { open(f) } else if let h = hits.first { open(h.file, h.line) } }
                if !model.query.isEmpty { Button { model.query = "" } label: { Image(systemName: "xmark.circle.fill") }.buttonStyle(.plain).foregroundStyle(.secondary).accessibilityLabel("Clear search") }
            }
            .padding(.horizontal, 9).padding(.vertical, 6)
            .background(.quaternary.opacity(0.6), in: .rect(cornerRadius: 8)).padding(.horizontal, 10)
            .disabled(library.root == nil)
            if model.query.isEmpty {
                Picker("", selection: $model.tab) { ForEach(SideModel.Tab.allCases, id: \.self) { t in Image(systemName: t.icon).help(t.rawValue).accessibilityLabel(t.rawValue).tag(t) } }
                    .pickerStyle(.segmented).labelsHidden().padding(.horizontal, 10)
                switch model.tab {
                case .files: FileTree(model: model)
                case .outline: outline
                case .links: links
                case .tags: tags
                case .tasks: tasks
                }
            } else {
                if !names.isEmpty || !hits.isEmpty { replaceBar }
                results
            }
        }
        .padding(.top, 4)
        .onChange(of: model.focus) { typing = true }
        .task(id: "\(model.query)|\(library.files.count)|\(library.version)") {
            let q = model.query.trimmingCharacters(in: .whitespaces)
            let all = library.files, quick = q.isEmpty || q.contains(":") ? [] : await Task.detached { Library.names(q, in: all) }.value
            if Task.isCancelled { return }
            names = quick
            guard q.count > 1 else { hits = []; pdfs = []; answered = model.query; return }
            try? await Task.sleep(for: .milliseconds(120))
            if Task.isCancelled { return }
            let found = await library.find(q)
            if Task.isCancelled { return }
            (names, hits, pdfs) = found
            answered = model.query
        }
    }
    private func open(_ f: File, _ line: Int? = nil) { model.open(f.url, line, NSEvent.modifierFlags.contains(.command)) }

    private var replaceBar: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button { replacing.toggle() } label: { Label("Replace in these notes", systemImage: replacing ? "chevron.down" : "chevron.right").font(.caption) }.buttonStyle(.plain).foregroundStyle(.secondary)
            if replacing {
                HStack {
                    TextField("Replace with", text: $replacement).textFieldStyle(.roundedBorder)
                    Button("Replace…") {
                        let words = model.query.split(separator: " ").filter { !$0.hasPrefix("tag:") && !$0.hasPrefix("path:") }, find = words.joined(separator: " ")
                        Files.replace(find, with: replacement, in: words.count < model.query.split(separator: " ").count ? names + hits.map(\.file).filter { !names.contains($0) }.uniqued() : library.files)
                    }
                }
            }
        }.frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 12)
    }
    private func note(_ f: File, _ text: String, _ line: Int) -> some View {
        Button { open(f, line) } label: {
            VStack(alignment: .leading, spacing: 2) { Text(f.stem).font(.callout.weight(.medium)).lineLimit(1); Text(text).font(.caption).foregroundStyle(.secondary).lineLimit(3) }
                .frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect)
        }.buttonStyle(.plain)
    }
    private var links: some View {
        let _ = library.version, back = (model.current.map { library.backlinks(to: $0) } ?? []).reduce(into: [(file: File, link: Link)]()) { list, l in if list.last?.file != l.file || list.last?.link.line != l.link.line { list.append(l) } }
        let out = model.current.flatMap { library.rel($0) }.flatMap { library.notes[$0]?.links } ?? []
        let outgoing = out.compactMap { l in model.current.flatMap { library.target(of: l, in: $0) }.map { URL(filePath: realPath($0.path)) } }.uniqued().filter { noteExtensions.contains($0.pathExtension.lowercased()) }
        return List {
            Section("Links to this note (\(back.count))") { ForEach(Array(back.enumerated()), id: \.offset) { note($1.file, $1.link.text, $1.link.line) } }
            if !mentions.isEmpty { Section("Mentions without a link") { ForEach(mentions) { note($0.file, $0.text, $0.line) } } }
            if !outgoing.isEmpty { Section("Links in this note") { ForEach(outgoing, id: \.self) { u in Button(u.deletingPathExtension().lastPathComponent) { model.open(u, nil, NSEvent.modifierFlags.contains(.command)) }.buttonStyle(.plain) } } }
        }
        .task(id: "\(model.current?.path ?? "")|\(library.version)") {
            guard let u = model.current, case let stem = u.deletingPathExtension().lastPathComponent, stem.count > 3, !["readme", "index"].contains(stem.lowercased()) else { mentions = []; return }
            let linked = Set(library.backlinks(to: u).map { "\($0.file.rel):\($0.link.line)" })
            mentions = await Library.search(stem, in: library.files, limit: 60).filter { !linked.contains($0.id) && $0.file.url != u && !$0.text.contains("[[\(stem)") }
        }
        .overlay { if model.current == nil || library.root == nil { ContentUnavailableView("Open a folder to see links", systemImage: "link") } }
    }
    private var tags: some View {
        let list = library.tags
        return List(list, id: \.name) { t in
            Button { model.query = "tag:\(t.name)" } label: { HStack { Text("#\(t.name)").lineLimit(1); Spacer(); Text("\(t.count)").foregroundStyle(.secondary).monospacedDigit() }.contentShape(.rect) }.buttonStyle(.plain)
                .contextMenu { Button("Rename…") { Files.renameTag(t.name) } }
        }.overlay { if list.isEmpty { ContentUnavailableView("No tags", systemImage: "number", description: Text("Write #topic anywhere in a note.")) } }
    }
    private var tasks: some View {
        let all = library.tasks, here = model.current.flatMap { library.rel($0) }, mine = all.filter { $0.file.rel == here }, rest = all.filter { $0.file.rel != here }
        func row(_ t: Todo) -> some View {
            HStack(alignment: .firstTextBaseline) {
                Button { Files.finish(t) } label: { Image(systemName: "square") }.buttonStyle(.plain).foregroundStyle(.secondary).accessibilityLabel("Done")
                note(t.file, t.text, t.line)
            }
        }
        return List {
            if !mine.isEmpty { Section("In this note") { ForEach(mine) { row($0) } } }
            if !rest.isEmpty { Section(rest.count > 500 ? "In the folder (first 500 of \(rest.count))" : "In the folder (\(rest.count))") { ForEach(rest.prefix(500)) { row($0) } } }
        }.overlay { if all.isEmpty { ContentUnavailableView("No open tasks", systemImage: "checklist") } }
    }

    private var outline: some View {
        List(model.outline) { h in
            Button { model.jump(h.line) } label: {
                (Text(h.number.isEmpty ? "" : h.number + "  ").foregroundStyle(.secondary) + Text(h.text)).font(h.level == 1 ? .body.weight(.semibold) : .body).foregroundStyle(h.level > 2 ? .secondary : .primary)
                    .lineLimit(2).padding(.leading, CGFloat(h.level - 1) * 12).frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect)
            }.buttonStyle(.plain).contextMenu { Button("Rename…") { model.rename(h) } }
        }
        .safeAreaInset(edge: .bottom) { if model.words > 0 { Text("\(model.words.formatted()) words, about \(max(1, model.words / 230)) min").font(.caption).foregroundStyle(.secondary).padding(6) } }
        .overlay { if model.outline.isEmpty { ContentUnavailableView("No headings", systemImage: "list.bullet.indent") } }
    }
    private var results: some View {
        List {
            if !names.isEmpty { Section("Files") { ForEach(names) { f in Button { open(f) } label: { row(f) }.buttonStyle(.plain) } } }
            if !hits.isEmpty { Section(hits.count >= 300 ? "In the text (first 300)" : "In the text") {
                ForEach(hits) { h in
                    Button { open(h.file, h.line) } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(h.file.stem).font(.callout.weight(.medium)).lineLimit(1)
                            Text(marked(h.text)).font(.caption).foregroundStyle(.secondary).lineLimit(2)
                        }.frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect)
                    }.buttonStyle(.plain)
                }
            } }
            if !pdfs.isEmpty { Section("In PDFs") { ForEach(pdfs, id: \.self) { u in Button { NSWorkspace.shared.open(u) } label: { Label(u.lastPathComponent, systemImage: "doc.richtext").lineLimit(1) }.buttonStyle(.plain).help(u.path) } } }
        }
        .overlay { if names.isEmpty && hits.isEmpty && pdfs.isEmpty { if answered != model.query { ProgressView().controlSize(.small) } else { ContentUnavailableView.search(text: model.query) } } }
    }
    private func row(_ f: File) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(f.stem).lineLimit(1)
            if f.rel.contains("/") { Text((f.rel as NSString).deletingLastPathComponent).font(.caption).foregroundStyle(.secondary).lineLimit(1).truncationMode(.head) }
        }.frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect)
    }
    private func marked(_ s: String) -> AttributedString {
        var a = AttributedString(s)
        if let r = a.range(of: model.query.trimmingCharacters(in: .whitespaces), options: .caseInsensitive) { a[r].foregroundColor = .primary; a[r].font = .caption.bold() }
        return a
    }
}

/// The folder as rows: only open folders contribute rows, so 80,000 files cost nothing until you look at them.
struct FileTree: View {
    let model: SideModel
    private var open: Set<String> { get { model.unfolded } nonmutating set { model.unfolded = newValue } }
    /// A big folder takes a moment to sort, so a view that comes back starts with what was last shown.
    private static var last: [String: (dirs: [String], files: [File])] = [:]
    @State private var tree = FileTree.last
    private var library: Library { .shared }
    private struct Row: Identifiable { let id: String, depth: Int, file: File?; var pin = false }
    enum Order: String, CaseIterable, Sendable { case name = "Name", modified = "Date Modified", created = "Date Created", own = "Your Order" }
    @AppStorage("order", store: prefs) private var order = Order.name
    @AppStorage("titles", store: prefs) private var titles = false
    @State private var pins: [String] = []
    /// Your own order, by folder: names, first to last.
    @State private var mine: [String: [String]] = [:]

    private var rows: [Row] {
        var out: [Row] = []
        func add(_ dir: String, _ depth: Int) {
            guard let n = tree[dir] else { return }
            for d in n.dirs { out.append(Row(id: d + "/", depth: depth, file: nil)); if open.contains(d) { add(d, depth + 1) } }
            for f in n.files { out.append(Row(id: f.rel, depth: depth, file: f)) }
        }
        for p in pins { if let f = library.files.first(where: { $0.rel == p }) { out.append(Row(id: "pin:" + p, depth: 0, file: f, pin: true)) } }
        add("", 0)
        return out
    }
    private func name(_ f: File) -> String { titles ? library.notes[f.rel]?.title ?? f.stem : f.stem }
    private func key(_ s: String) -> String { "\(s):\(library.root?.path ?? "")" }
    private func remember() { prefs.set(pins, forKey: key("pins")); prefs.set(mine, forKey: key("order")) }
    /// Moves one row up or down among its neighbours and keeps that order.
    private func shift(_ path: String, _ by: Int) {
        let dir = (path as NSString).deletingLastPathComponent, name = (path as NSString).lastPathComponent
        guard let n = tree[dir] else { return }
        var list = n.dirs.map { ($0 as NSString).lastPathComponent } + n.files.map(\.url.lastPathComponent)
        guard let i = list.firstIndex(of: name), list.indices.contains(i + by) else { return }
        list.swapAt(i, i + by)
        mine[dir] = list
        order = .own
        remember()
        Task { await build() }
    }
    var body: some View {
        VStack(spacing: 0) {
        ScrollViewReader { scroll in
            List(rows) { r in
                let dir = String(r.id.dropLast())
                Button {
                    if let f = r.file { model.open(f.url, nil, NSEvent.modifierFlags.contains(.command)) } else if open.remove(dir) == nil { open.insert(dir) }
                } label: {
                    HStack(spacing: 5) {
                        Image(systemName: r.pin ? "pin.fill" : r.file != nil ? "doc.text" : "chevron.right").font(.system(size: r.file != nil ? 12 : 9, weight: r.file != nil ? .regular : .semibold)).foregroundStyle(.secondary)
                            .rotationEffect(.degrees(r.file == nil && open.contains(dir) ? 90 : 0)).frame(width: 14)
                        Text(r.file.map(name) ?? (dir as NSString).lastPathComponent).lineLimit(1).truncationMode(.middle)
                    }
                    .padding(.leading, CGFloat(r.depth) * 13).frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect)
                }
                .buttonStyle(.plain).help(r.id)
                .listRowBackground(r.file != nil && r.file?.url == model.current ? RoundedRectangle(cornerRadius: 6).fill(Color.accentColor.opacity(0.18)).padding(.horizontal, 10) : nil)
                .draggable(r.file?.url ?? library.root!.appending(path: dir))
                .dropDestination(for: URL.self) { urls, _ in
                    let to = r.file.map { $0.url.deletingLastPathComponent() } ?? library.root!.appending(path: dir)
                    guard let u = urls.first, noteExtensions.contains(u.pathExtension.lowercased()), library.rel(u) != nil, u.deletingLastPathComponent().path != to.path else { return false }
                    Files.move(u, to: to.appending(path: u.lastPathComponent))
                    return true
                }
                .contextMenu {
                    let home = r.file.map { $0.url.deletingLastPathComponent() } ?? library.root!.appending(path: dir)
                    Button("New Note…") { Files.newNote(in: home) { model.open($0, nil, false) } }
                    Button("New Folder…") { Files.newFolder(in: home) }
                    Divider()
                    if let f = r.file {
                        Button("Open in New Tab") { model.open(f.url, nil, true) }
                        Button("Rename…") { Files.rename(f) }
                        Button("Duplicate") { Files.duplicate(f.url) }
                        Button(pins.contains(f.rel) ? "Unpin" : "Pin to Top") { if let i = pins.firstIndex(of: f.rel) { pins.remove(at: i) } else { pins.append(f.rel) }; remember() }
                        Button("Move to Trash") { Files.trash(f) }
                        Divider()
                        Button("Copy Path") { NSPasteboard.general.clearContents(); NSPasteboard.general.setString(f.url.path, forType: .string) }
                    }
                    if !r.pin { Button("Move Up") { shift(r.file?.rel ?? dir, -1) }; Button("Move Down") { shift(r.file?.rel ?? dir, 1) } }
                    Button("Show in Finder") { NSWorkspace.shared.activateFileViewerSelecting([r.file?.url ?? library.root!.appending(path: dir)]) }
                }
            }
            .onChange(of: model.current, initial: true) { reveal(scroll) }
            .task(id: "\(library.listed)|\(order)") {
                pins = prefs.stringArray(forKey: key("pins")) ?? []
                mine = prefs.dictionary(forKey: key("order")) as? [String: [String]] ?? [:]
                await build()
                if !Task.isCancelled { reveal(scroll) }
            }
        }
        if library.root != nil {
            HStack {
                Menu { Picker("", selection: $order) { ForEach(Order.allCases, id: \.self) { Text($0.rawValue) } }.pickerStyle(.inline).labelsHidden() } label: { Label("Sort: \(order.rawValue)", systemImage: "arrow.up.arrow.down").font(.caption) }
                    .menuStyle(.borderlessButton).fixedSize().foregroundStyle(.secondary)
                Spacer()
                Button { Files.newNote(in: model.current?.deletingLastPathComponent() ?? library.root!) { model.open($0, nil, false) } } label: { Image(systemName: "square.and.pencil") }.buttonStyle(.plain).foregroundStyle(.secondary).help("New Note").accessibilityLabel("New Note")
            }.padding(.horizontal, 12).padding(.vertical, 6)
        }
        }
        .overlay {
            if library.root == nil {
                ContentUnavailableView { Label("No folder open", systemImage: "folder") } description: { Text("Open a folder to browse and search every Markdown file in it.") } actions: { Button("Open…") { NSDocumentController.shared.openDocument(nil) } }
            } else if library.scanning { ProgressView("Looking for Markdown files…").controlSize(.small) }
            else if library.files.isEmpty { ContentUnavailableView("No Markdown files here", systemImage: "folder") }
        }
    }
    private func build() async {
        let files = library.files, order = order, mine = mine, t = await Task.detached { Self.tree(files, order, mine) }.value
        if !Task.isCancelled { tree = t; Self.last = t }
    }
    nonisolated static func tree(_ files: [File], _ order: Order, _ mine: [String: [String]]) -> [String: (dirs: [String], files: [File])] {
        var t: [String: (dirs: [String], files: [File])] = ["": ([], [])], seen: Set<String> = []
        func up(_ s: String) -> String { s.utf8.lastIndex(of: 47).map { String(s[..<$0]) } ?? "" }
        for f in files { // sorted by path, so folders come out sorted too
            var dir = up(f.rel)
            t[dir, default: ([], [])].files.append(f)
            while !dir.isEmpty, seen.insert(dir).inserted {
                t[up(dir), default: ([], [])].dirs.append(dir)
                dir = up(dir)
            }
        }
        switch order {
        case .name: break
        case .modified, .created:
            let k: URLResourceKey = order == .modified ? .contentModificationDateKey : .creationDateKey
            func at(_ f: File) -> Date { let v = try? f.url.resourceValues(forKeys: [k]); return (order == .modified ? v?.contentModificationDate : v?.creationDate) ?? .distantPast }
            for d in t.keys { t[d]!.files = t[d]!.files.map { ($0, at($0)) }.sorted { $0.1 > $1.1 }.map(\.0) }
        case .own:
            for (d, list) in mine where t[d] != nil {
                func place(_ n: String) -> Int { list.firstIndex(of: n) ?? .max }
                t[d]!.dirs = t[d]!.dirs.enumerated().sorted { (place(($0.1 as NSString).lastPathComponent), $0.0) < (place(($1.1 as NSString).lastPathComponent), $1.0) }.map(\.1)
                t[d]!.files = t[d]!.files.enumerated().sorted { (place($0.1.url.lastPathComponent), $0.0) < (place($1.1.url.lastPathComponent), $1.0) }.map(\.1)
            }
        }
        return t
    }
    private func reveal(_ scroll: ScrollViewProxy) {
        guard let root = library.root, let p = model.current?.path, p.hasPrefix(root.path + "/") else { return }
        let rel = String(p.dropFirst(root.path.count + 1))
        var dir = (rel as NSString).deletingLastPathComponent
        while !dir.isEmpty { open.insert(dir); dir = (dir as NSString).deletingLastPathComponent }
        DispatchQueue.main.async { scroll.scrollTo(rel) }
    }
}

extension Sequence where Element: Hashable {
    func uniqued() -> [Element] { var seen = Set<Element>(); return filter { seen.insert($0).inserted } }
}
