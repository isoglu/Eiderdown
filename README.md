# Eiderdown

A Markdown reader and editor for the Mac. You see a finished page and write directly in it. The file stays plain text, exactly as you typed it: Eiderdown never converts or reformats it.

<p align="center"><img src="docs/window.png" alt="A note in Eiderdown: the folder on the left, and a page with a highlighted box, a table, a formula, a diagram and a task list" width="100%"></p>

Eiderdown is a beta. It has been tested on one Apple silicon Mac with macOS 26, and it should run on macOS 14 or later.

## Get it

There is no download yet, so [build it yourself](#build-it); that takes one command. Downloads will be for Macs with Apple silicon only. On an Intel Mac you can build it too, but nobody has tried that yet.

## What it does

- **Reads and writes in one place.** Click into a word and its Markdown appears. Move away and it is a page again. Tables, formulas, diagrams, code and footnotes are all drawn.
- **Keeps up with other programs.** When something else changes the file, the page updates and stays where you were. You can see what changed, and keep or undo each change.
- **Works with a whole folder.** Search it, also inside PDFs. Follow links, tags and open tasks, or look at a map of how the notes link to each other. Rename a note and the links to it are corrected.
- **Reviews text.** Suggest changes and leave comments. Word shows them as tracked changes.
- **Handles sources.** Cite from a `.bib` file and get a reference list in APA style.
- **Exports** to PDF, Word and web pages, also from the command line, and shows a document as slides.
- **Previews in Finder.** Select a Markdown file and press Space.

There is no account and no tracking. Eiderdown goes online only for pictures that a document loads from the web and, in downloaded copies, for the daily update check.

## An experiment: `.eider` files

Eiderdown also opens a plain text format of our own. Each paragraph can say who or which AI wrote it, where it comes from, and who has checked it. If the text changes after a check, the margin says so.

<p align="center"><img src="docs/margin.png" alt="An .eider file: every paragraph has a margin that names its writer and sources and says whether it was checked, or changed since the check" width="100%"></p>

Eiderdown never turns a Markdown file into this format. *Save a Copy as Markdown* goes the other way and leaves the margin out. The format can still change, so keep important work in Markdown for now. It is described in [format/SPEC.md](format/SPEC.md), with an [example](format/example.eider).

## Build it

```sh
./build.sh          # build into build/ and run every check
./build.sh install  # the same, then install in ~/Applications
```

This needs Xcode's command line tools and Node. The script downloads the libraries it needs, in fixed versions. A copy you build yourself never looks for updates.

To check the engine against a folder of your own files: `cd web && node test.mjs ~/notes`. To check the whole app against single files: `build/Eiderdown.app/Contents/MacOS/Eiderdown --selftest /tmp/out file.md`.

## Make it yours

`~/Library/Application Support/Eiderdown/custom.css` restyles every page and export. A script in `plugins/` there can add commands and block types:

```js
export default eider => {
  eider.command('Insert Signature', view => { view.dispatch(view.state.replaceSelection('Best regards')); return true })
  eider.fence('shout', (el, text) => { el.textContent = text.toUpperCase() })
}
```

Plugins can read your documents, so only use ones you trust.

## How the code is laid out

| Part | What it does |
|---|---|
| `web/src/md.js`, `syntax.js` | the Markdown dialect, one set of rules for the editor and the renderer |
| `web/src/editor.js` | the live editor (CodeMirror 6): embeds, folding, comparing, tables |
| `web/src/commands.js`, `complete.js`, `table.js`, `paste.js` | the Format menu, completion, table operations, paste as Markdown |
| `format/eider.mjs`, `web/src/eider.js` | the `.eider` format: one reader for the app and the command line, and its editor with the margin |
| `web/src/cite.js` | BibTeX and APA references |
| `web/src/page.js`, `docx.js` | the static page behind Quick Look, print, PDF, HTML and slides; Word export |
| `app/App.swift`, `Sidebar.swift`, `Menu.swift`, `Settings.swift` | documents, windows, sidebar, menus, settings |
| `app/Library.swift`, `Index.swift`, `Files.swift` | the folder: search, links, tags, tasks, and changes across many files with undo |
| `app/Graph.swift`, `web/src/graph.js` | the map of linked notes |
| `app/Export.swift` | exports, also from the command line: `eiderdown export pdf notes.md` |
| `test/live.js`, `test/eider.js` | drive every editor function in the real page, for Markdown and for `.eider` |

Changes to several files at once go through `Edits.apply`: it refuses if a file is newer than what was read or has unsaved edits, and it can be undone.

## Releases (maintainer)

Raise the number in `VERSION`, commit, and run `./release.sh`. It builds the disk image, the update and `appcast.xml` in `dist/`, and asks before it publishes them on GitHub. Released copies look for updates once a day with [Sparkle](https://sparkle-project.org), install them when you quit, and refuse any that is not signed with our key.

## License

[MIT](LICENSE). The libraries inside the app keep their own licenses. Their texts are in the app, in `Contents/Resources/web/licenses.txt`.
