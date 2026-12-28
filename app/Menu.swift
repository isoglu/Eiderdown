import AppKit
import Sparkle

/// Items built from the folder's templates each time the menu opens.
final class Templates: NSObject, NSMenuDelegate {
    @MainActor static let shared = Templates()
    func menuNeedsUpdate(_ m: NSMenu) {
        MainActor.assumeIsolated {
            m.items = Library.shared.vault.templateFiles.map { u in
                let i = NSMenuItem(title: u.deletingPathExtension().lastPathComponent, action: #selector(Editor.insertTemplate), keyEquivalent: "")
                i.representedObject = u
                return i
            }
            if m.items.isEmpty { m.items = [NSMenuItem(title: "Put notes in a folder called “\(Library.shared.vault.templates)”", action: nil, keyEquivalent: "")] }
        }
    }
}
@MainActor private func item(_ t: String, _ a: Selector?, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
    let i = NSMenuItem(title: t, action: a, keyEquivalent: key)
    i.keyEquivalentModifierMask = mods
    return i
}
@MainActor private func edit(_ t: String, _ name: String, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
    let i = item(t, #selector(Editor.editorCommand), key, mods)
    i.representedObject = name
    return i
}
@MainActor private func sub(_ t: String, _ items: [NSMenuItem]) -> NSMenuItem {
    let i = NSMenuItem(title: t, action: nil, keyEquivalent: "")
    i.submenu = NSMenu(title: t)
    i.submenu!.items = items
    return i
}
@MainActor func tableMenu() -> NSMenu {
    let up = String(UnicodeScalar(NSUpArrowFunctionKey)!), down = String(UnicodeScalar(NSDownArrowFunctionKey)!), left = String(UnicodeScalar(NSLeftArrowFunctionKey)!), right = String(UnicodeScalar(NSRightArrowFunctionKey)!), mods: NSEvent.ModifierFlags = [.command, .control]
    return sub("Table", [
        edit("Add Row Above", "table:rowAbove"), edit("Add Row Below", "table:rowBelow"), edit("Add Column Left", "table:colLeft"), edit("Add Column Right", "table:colRight"), .separator(),
        edit("Move Row Up", "table:rowUp", up, mods), edit("Move Row Down", "table:rowDown", down, mods), edit("Move Column Left", "table:moveLeft", left, mods), edit("Move Column Right", "table:moveRight", right, mods), .separator(),
        edit("Sort by This Column", "table:sortUp"), edit("Sort Descending", "table:sortDown"), .separator(),
        edit("Align Left", "table:left"), edit("Align Center", "table:center"), edit("Align Right", "table:right"), edit("Tidy Source", "table:tidy"), .separator(),
        edit("Delete Row", "table:deleteRow"), edit("Delete Column", "table:deleteCol"),
    ]).submenu!
}
/// Commands from plugins get a menu of their own, once each.
@MainActor func addPluginCommand(_ title: String) {
    guard let main = NSApp.mainMenu else { return }
    let host = main.item(withTitle: "Plugins") ?? { let i = sub("Plugins", []); main.insertItem(i, at: max(0, main.numberOfItems - 2)); return i }()
    if host.submenu!.item(withTitle: title) == nil { host.submenu!.addItem(edit(title, "plugin:\(title)")) }
}

@MainActor func makeMenu() -> NSMenu {
    let main = NSMenu()
    func menu(_ title: String, _ items: [NSMenuItem]) -> NSMenu { let i = sub(title, items); main.addItem(i); return i.submenu! }
    let sep = { NSMenuItem.separator() }, up = String(UnicodeScalar(NSUpArrowFunctionKey)!), down = String(UnicodeScalar(NSDownArrowFunctionKey)!), cmdOpt: NSEvent.ModifierFlags = [.command, .option], cmdCtrl: NSEvent.ModifierFlags = [.command, .control]
    let table = sub("Table", []), templates = sub("Insert Template", [])
    table.submenu = tableMenu()
    templates.submenu!.delegate = Templates.shared
    let services = sub("Services", [])
    NSApp.servicesMenu = services.submenu
    let check = item("Check for Updates…", #selector(SPUStandardUpdaterController.checkForUpdates(_:)))
    check.target = updater
    _ = menu("Eiderdown", [item("About Eiderdown", #selector(NSApplication.orderFrontStandardAboutPanel(_:)))] + (updater == nil ? [] : [check]) + [
        item("Settings…", #selector(Documents.settings), ","), item("Install ‘eiderdown’ Command…", #selector(Documents.installCommand)), sep(), services, sep(),
        item("Hide Eiderdown", #selector(NSApplication.hide(_:)), "h"), item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", cmdOpt), item("Show All", #selector(NSApplication.unhideAllApplications(_:))), sep(),
        item("Quit Eiderdown", #selector(NSApplication.terminate(_:)), "q"),
    ])
    _ = menu("File", [
        item("New", #selector(NSDocumentController.newDocument(_:)), "n"), item("Today’s Note", #selector(Documents.today), "n", cmdOpt), item("Open…", #selector(NSDocumentController.openDocument(_:)), "o"), sep(), // AppKit adds Open Recent itself
        item("Close", #selector(NSWindow.performClose(_:)), "w"), item("Save", #selector(NSDocument.save(_:)), "s"), item("Save As…", #selector(NSDocument.saveAs(_:)), "S"), item("Revert to Saved", #selector(NSDocument.revertToSaved(_:))), item("Commit This File…", #selector(Editor.commit)), sep(),
        item("Check Folder", #selector(Documents.checkFolder)), item("Undo Folder Change", #selector(Documents.undoFolder)), sep(),
        item("Save a Copy as Markdown…", #selector(Editor.saveMarkdown)), item("Export as PDF…", #selector(Editor.exportPDF), "E"), item("Export as Word…", #selector(Editor.exportWord)), item("Export as Web Page…", #selector(Editor.exportHTML)), item("Print…", #selector(Editor.printPage), "p"),
    ])
    _ = menu("Edit", [
        edit("Undo", "undo", "z"), edit("Redo", "redo", "Z"), sep(),
        item("Cut", #selector(NSText.cut(_:)), "x"), item("Copy", #selector(NSText.copy(_:)), "c"), item("Copy as Rich Text", #selector(Editor.copyRich), "c", cmdOpt), item("Paste", #selector(NSText.paste(_:)), "v"), item("Paste as Plain Text", #selector(NSTextView.pasteAsPlainText(_:)), "V", [.command, .option, .shift]), item("Select All", #selector(NSText.selectAll(_:)), "a"), sep(),
        edit("Find and Replace in Document…", "find", "f"), item("Search Folder…", #selector(Editor.searchFolder), "F"), item("Open Quickly…", #selector(Editor.searchFolder), "O"), sep(),
        sub("Spelling and Grammar", [
            item("Show Spelling and Grammar", #selector(NSText.showGuessPanel(_:)), ":"), item("Check Document Now", #selector(NSText.checkSpelling(_:)), ";"), sep(),
            item("Check Spelling While Typing", #selector(NSTextView.toggleContinuousSpellChecking(_:))), item("Check Grammar With Spelling", #selector(NSTextView.toggleGrammarChecking(_:))),
        ]),
    ])
    _ = menu("Insert", [
        edit("Link", "link", "k"), item("Picture…", #selector(Editor.insertPicture)), edit("Table", "table", "t", cmdOpt), edit("Footnote", "footnote"), sep(),
        edit("Code Block", "fence"), edit("Formula", "formula"), edit("Divider", "rule"), edit("Page Break", "pagebreak"), edit("Table of Contents", "toc"), sep(), templates,
    ])
    _ = menu("Format", [
        edit("Bold", "bold", "b"), edit("Italic", "italic", "i"), edit("Strikethrough", "strike", "x", cmdCtrl), edit("Highlight", "highlight", "h", [.command, .shift]), edit("Code", "code", "e"), edit("Hidden Note", "note"), sep(),
        sub("Heading", (1...6).map { edit("Level \($0)", "h\($0)", "\($0)", cmdOpt) } + [edit("No Heading", "h0", "0", cmdOpt), sep(), edit("Raise Level", "promote", "+", cmdOpt), edit("Lower Level", "demote", "-", cmdOpt)]),
        edit("Bulleted List", "bullets", "8", [.command, .shift]), edit("Numbered List", "numbered", "7", [.command, .shift]), edit("Tasks", "tasks", "9", [.command, .shift]), edit("Quote", "quote"), table, sep(),
        edit("Move Up", "up", up, .option), edit("Move Down", "down", down, .option), sep(),
        edit("Add Comment", "comment", "m", cmdOpt), edit("Suggest a Change", "suggest"), edit("Accept Suggestion", "accept"), edit("Reject Suggestion", "reject"), edit("Accept All and Remove Comments", "acceptAll"), edit("Reject All and Remove Comments", "rejectAll"),
    ])
    _ = menu("View", [
        item("Files", #selector(Editor.showFiles), "1"), item("Outline", #selector(Editor.showOutline), "2"), item("Links", #selector(Editor.showLinks), "3"), item("Tags", #selector(Editor.showTags), "4"), item("Tasks", #selector(Editor.showTasks), "5"), item("Toggle Sidebar", #selector(NSSplitViewController.toggleSidebar(_:)), "s", cmdCtrl), item("Graph", #selector(Documents.graph), "g", cmdCtrl), sep(),
        item("Back", #selector(Editor.goBack), "["), item("Forward", #selector(Editor.goForward), "]"), sep(),
        item("Changes Since Opened", #selector(Editor.changesSinceOpened), "d", cmdOpt), item("Changes Since Last Commit", #selector(Editor.changesSinceCommit), "g", cmdOpt), edit("Next Change", "nextChange", down, cmdOpt), edit("Previous Change", "prevChange", up, cmdOpt), sep(),
        edit("Fold or Unfold", "fold", ".", .command), edit("Fold All", "foldAll"), edit("Unfold All", "unfoldAll"), sep(),
        item("Reading Only", #selector(Editor.toggleLock), "r", cmdOpt), item("Source", #selector(Editor.toggleSource), "/"), item("Slides", #selector(Editor.present), "p", cmdOpt), item("Keep on Top", #selector(Editor.toggleFloat)), sep(),
        item("Zoom In", #selector(Editor.zoomIn), "+"), item("Zoom Out", #selector(Editor.zoomOut), "-"), item("Actual Size", #selector(Editor.zoomReset), "0"), sep(),
        item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", cmdCtrl),
    ])
    NSApp.windowsMenu = menu("Window", [item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"), item("Zoom", #selector(NSWindow.performZoom(_:)))])
    NSApp.helpMenu = menu("Help", [item("Welcome to Eiderdown", #selector(Documents.welcome))])
    return main
}
