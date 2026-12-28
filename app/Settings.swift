// The settings window, and what the pages need to know from it.
import SwiftUI

@MainActor enum Look {
    static let defaults: [String: Any] = ["size": 16.0, "width": 46.0, "font": "system", "links": "auto", "theme": "system"]
    /// Sent to every page: fonts, your own style sheet, plugins, editing options.
    static var now: [String: Any] {
        let css = support.appending(path: "custom.css"), at = try? FileManager.default.attributesOfItem(atPath: css.path)[.modificationDate] as? Date
        let scripts = (try? FileManager.default.contentsOfDirectory(atPath: support.appending(path: "plugins").path))?.filter { $0.hasSuffix(".js") }.sorted() ?? []
        return ["font": prefs.string(forKey: "font") ?? "", "size": prefs.double(forKey: "size"), "width": prefs.double(forKey: "width"), "css": testing ? 0 : at?.timeIntervalSince1970 ?? 0, "plugins": testing ? [] : scripts,
                "vim": prefs.bool(forKey: "vim"), "lines": prefs.bool(forKey: "lines"), "number": prefs.bool(forKey: "number")]
    }
    static func apply() {
        NSApp.appearance = ["light": .aqua, "dark": .darkAqua][prefs.string(forKey: "theme") ?? ""].flatMap(NSAppearance.init(named:))
        for case let e as Editor in NSApp.windows.compactMap(\.windowController) { e.look() }
    }
    private static var window: NSWindow?
    static func open() {
        if window == nil {
            window = NSWindow(contentViewController: NSHostingController(rootView: SettingsView().defaultAppStorage(prefs)))
            window!.title = "Settings"
            window!.styleMask = [.titled, .closable]
            window!.isReleasedWhenClosed = false
            window!.center()
        }
        window!.makeKeyAndOrderFront(nil)
    }
}

private struct SettingsView: View {
    @AppStorage("theme") private var theme = "system"
    @AppStorage("font") private var font = "system"
    @AppStorage("size") private var size = 16.0
    @AppStorage("width") private var width = 46.0
    @AppStorage("number") private var number = false
    @AppStorage("lines") private var lines = false
    @AppStorage("vim") private var vim = false
    @AppStorage("autosave") private var autosave = false
    @AppStorage("locked") private var locked = false
    @AppStorage("tabs") private var tabs = false
    @AppStorage("titles") private var titles = false
    @AppStorage("hidden") private var hidden = false
    @AppStorage("exclude") private var exclude = ""
    @AppStorage("links") private var links = "auto"
    @AppStorage("attachments") private var attachments = ""
    private let fonts = NSFontManager.shared.availableFontFamilies

    var body: some View {
        TabView {
            Form {
                Picker("Appearance", selection: $theme) { Text("Like the system").tag("system"); Text("Light").tag("light"); Text("Dark").tag("dark") }
                Picker("Font", selection: $font) {
                    Text("System").tag("system"); Text("Serif").tag("serif"); Text("Monospaced").tag("mono")
                    Divider()
                    ForEach(fonts, id: \.self) { Text($0).tag($0) }
                }
                LabeledContent("Text size") { Slider(value: $size, in: 12...24, step: 1).frame(width: 180); Text("\(Int(size))").monospacedDigit().frame(width: 28, alignment: .trailing) }
                LabeledContent("Line width") { Slider(value: $width, in: 32...90, step: 2).frame(width: 180); Text("\(Int(width))").monospacedDigit().frame(width: 28, alignment: .trailing) }
                Toggle("Number headings", isOn: $number)
                Toggle("Open files for reading only", isOn: $locked)
            }.tabItem { Label("Reading", systemImage: "textformat") }
            Form {
                Toggle("Save automatically", isOn: $autosave)
                Text("Off, nothing is written until you press ⌘S.").font(.caption).foregroundStyle(.secondary)
                Toggle("Show line numbers", isOn: $lines)
                Toggle("Vim keys", isOn: $vim)
                Picker("New links are written as", selection: $links) { Text("In this folder’s Obsidian settings").tag("auto"); Text("[[Note]]").tag("wiki"); Text("[Note](Note.md)").tag("markdown") }
                TextField("Pictures go to", text: $attachments, prompt: Text("assets"))
                Text("A folder beside the document; {name} stands for the document’s name. Empty follows Obsidian’s setting if there is one.").font(.caption).foregroundStyle(.secondary)
            }.tabItem { Label("Writing", systemImage: "pencil") }
            Form {
                Toggle("Open links in a new tab", isOn: $tabs)
                Toggle("Show titles instead of file names", isOn: $titles)
                Toggle("Show hidden files and folders", isOn: $hidden)
                TextField("Leave out folders", text: $exclude, prompt: Text("archive, build"))
                LabeledContent("Style sheet and plugins") {
                    Button("Show Folder") {
                        try? FileManager.default.createDirectory(at: support.appending(path: "plugins"), withIntermediateDirectories: true)
                        let css = support.appending(path: "custom.css")
                        if !FileManager.default.fileExists(atPath: css.path) { try? "/* Your own styles, for every page and every export. Example:\n:root { --link: #b3261e; }\n*/\n".write(to: css, atomically: true, encoding: .utf8) }
                        NSWorkspace.shared.activateFileViewerSelecting([css])
                    }
                }
                Text("custom.css changes how everything looks. Scripts in “plugins” can add commands and block types; they can read your documents, so only use ones you trust.").font(.caption).foregroundStyle(.secondary)
            }.tabItem { Label("Folder", systemImage: "folder") }
        }
        .formStyle(.grouped).frame(width: 520, height: 400)
        .onChange(of: "\(theme)\(font)\(size)\(width)\(number)\(lines)\(vim)") { Look.apply() }
        .onChange(of: "\(hidden)\(exclude)\(links)\(attachments)") { Library.shared.reload() }
    }
}
