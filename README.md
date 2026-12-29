<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/hero-night.svg"><img src="docs/hero.svg" alt="An eider duck in a nightcap sleeps under a patchwork quilt. One patch is a finished page, a packing list with check marks. The corner of the quilt folds back, and under it is the same list as plain text." width="100%"></picture>
</p>

<p align="center"><strong>A Markdown reader and editor for the Mac that shows you the finished page and lets you write in it.</strong></p>

<p align="center">
The file stays plain text, exactly as you typed it.<br>
Eiderdown never converts or reformats it, asks for no account and does no tracking.
</p>

<p align="center">
  <a href="https://github.com/isoglu/Eiderdown"><img alt="GitHub stars" src="https://img.shields.io/github/stars/isoglu/Eiderdown?style=flat&logo=github&label=stars&color=1b5a6b"></a>
  <a href="https://github.com/isoglu/Eiderdown/actions/workflows/tests.yml"><img alt="Tests" src="https://github.com/isoglu/Eiderdown/actions/workflows/tests.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-1b5a6b"></a>
  <img alt="macOS 14 or later" src="https://img.shields.io/badge/macOS-14%2B-1b5a6b?logo=apple&logoColor=white">
  <img alt="Written in Swift with AppKit" src="https://img.shields.io/badge/Swift-AppKit-1b5a6b?logo=swift&logoColor=white">
  <img alt="Beta version" src="https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Fisoglu%2FEiderdown%2Fmain%2FVERSION&search=.%2B&label=beta&color=d9a93f">
  <a href="https://isoglu.com"><img alt="By Sinan Isoglu" src="https://img.shields.io/badge/by-Sinan%20Isoglu-8aa0ad"></a>
</p>

<p align="center"><a href="#what-it-does">What it does</a> · <a href="#get-it">Get it</a> · <a href="#an-experiment-eider-files">The .eider format</a> · <a href="#make-it-yours">Make it yours</a> · <a href="#build-it">Build it</a></p>

<p align="center">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/window.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/demo-dark.webp">
  <img src="docs/demo.webp" alt="A page in Eiderdown while someone writes: two equals signs on each side of a phrase turn into a highlight, a task is ticked, a new one added, and a typed formula turns into a set one" width="100%">
</picture>
</p>

## What it does

<table>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/write-night.svg"><img src="docs/write.svg" alt="A click into the bold word of a sentence, and two stars appear on each side of it" width="100%"></picture>
<h3>Reads and writes in one place</h3>
<p>Click into a word and its Markdown appears. Move away and it is a page again. Tables, formulas, diagrams, code and footnotes are all drawn.</p>
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/changed-night.svg"><img src="docs/changed.svg" alt="A line in a page is replaced from outside, and a click on Keep accepts it" width="100%"></picture>
<h3>Keeps up with other programs</h3>
<p>When something else changes the file, the page updates and stays where you were. You can see what changed, and keep or undo each change.</p>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/cite-night.svg"><img src="docs/cite.svg" alt="The key of a book turns into a citation, and the book appears in the references" width="100%"></picture>
<h3>Handles sources</h3>
<p>Cite from a <code>.bib</code> file and get a reference list in APA style.</p>
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/export-night.svg"><img src="docs/export.svg" alt="Three papers slide out from under the quilt: PDF, Word and HTML" width="100%"></picture>
<h3>Exports</h3>
<p>To PDF, Word and web pages, also from the command line, and shows a document as slides.</p>
</td>
</tr>
</table>

And there is more under the quilt:

- **It works with a whole folder.** Search it, also inside PDFs. Follow links, tags and open tasks. Rename a note and the links to it are corrected.
- **It reviews text.** Suggest changes and leave comments. Word shows them as tracked changes.
- **It previews in Finder.** Select a Markdown file and press Space.

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/window-dark.png">
  <img src="docs/window.png" alt="A note in Eiderdown: the folder on the left, and a page with a highlighted box, a table, a formula, a diagram and a task list" width="100%">
</picture>
</p>

<table>
<tr>
<td width="50%" valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/map-dark.png">
  <img src="docs/map.png" alt="A map of 25 notes, drawn as dots with lines between the notes that link to each other" width="100%">
</picture>
<p><strong>A map of your notes.</strong> See how they link to each other, for one note or the whole folder.</p>
</td>
<td width="50%" valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/review-dark.png">
  <img src="docs/review.png" alt="A letter with suggested changes: deleted words in red, new ones in green, and two comments" width="100%">
</picture>
<p><strong>Suggestions and comments.</strong> They live in the text file itself, so they go wherever the file goes.</p>
</td>
</tr>
</table>

Eiderdown goes online only for pictures that a document loads from the web and, in downloaded copies, for the daily update check.

## Get it

There is no download yet, so [build it yourself](#build-it); that takes one command. Downloads will be for Macs with Apple silicon only. On an Intel Mac you can build it too, but nobody has tried that yet.

> [!NOTE]
> Eiderdown is a beta. It has been tested on one Apple silicon Mac with macOS 26, and it should run on macOS 14 or later.

## An experiment: `.eider` files

Eiderdown also opens a plain text format of our own. Each paragraph can say who or which AI wrote it, where it comes from, and who has checked it. If the text changes after a check, the margin says so.

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/margin-dark.png">
  <img src="docs/margin.png" alt="An .eider file: every paragraph has a margin that names its writer and sources and says whether it was checked, or changed since the check" width="100%">
</picture>
</p>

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

---

<p align="center"><sub>The quilt, the duck and the pencil are drawn by <a href="docs/draw.py">320 lines of Python</a>, not by an image model.<br>They also sleep at night: switch GitHub to dark mode.</sub></p>
