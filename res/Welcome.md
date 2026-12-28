# Welcome to Eiderdown

Eiderdown shows Markdown as a finished page and lets you write directly in it. Your file stays plain text, exactly as you typed it.

> [!TIP]
> This page is a normal document. Click anywhere and try things out. Nothing is saved unless you press ⌘S.

## Read

- Open a file or a whole folder with **⌘O**
- Click a link to follow it, press **⌘[** to go back, or rest the pointer on it to read the note in place
- The sidebar has five views, **⌘1** to **⌘5**: files, outline, links, tags and tasks
- Eiderdown remembers where you stopped reading in every file

When another program changes the file, the page updates and stays where you were. Press **⌥⌘D** to see what changed, and keep or undo each change.

## Write

Click into a word and its Markdown appears. Move away and it is a page again.

- [x] Open Eiderdown
- [ ] Tick this box
- [ ] Edit a cell in the table below: click it, then use Tab and Return

| Key | What it does | Works in tables |
|:----|:-------------|:---------------:|
| ⌘B | Bold | no |
| ⌘I | Italic | no |
| ⌘E | Code | no |
| ⌘Z | Undo | yes |

Right-click a table to add, move, sort or delete rows and columns. Paste from a web page or a spreadsheet and it becomes Markdown. Paste a picture and it is saved beside your document.

Type `[[` for a note, `#` for a tag, `@` for a source from your .bib file, or `:` for an emoji :sparkles:.

## Work in a folder

Search with **⇧⌘F**. Words are found in any order, also in PDFs. Narrow it down with `tag:idea` or `path:2026`, or write a pattern like `/colou?r/`. You can replace the text in all notes from there.

Rename or move a note in the sidebar and Eiderdown corrects the links to it. If you change your mind, use *Undo* in the File menu.

Press **⌃⌘G** for a map of how your notes link to each other. Click a dot to open the note, pinch to zoom, and drag to move around.

## Review

Suggest a change {~~with~>through~~} the Format menu, {++add words++} or {--take them away--}, and leave a comment.{>>Like this one.<<} Word shows them as tracked changes.

## An experiment: Eiderdown documents

Eiderdown also opens `.eider` files, a new kind of plain text file that remembers where each paragraph comes from: who or which AI wrote it, its source, and who has checked it. You see this in the margin, and one click marks a paragraph as checked. If the text changes later, the mark says so.

Your Markdown files stay Markdown. *Save a Copy as Markdown* in the File menu turns a `.eider` file into Markdown, without the notes in the margin. The format can still change, so keep important work in Markdown for now.

## Everything renders

Math such as $e^{i\pi} + 1 = 0$ sits in the line, or on its own:

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

Code is coloured, and diagrams are drawn:

```swift
let pages = files.filter { $0.hasSuffix(".md") }
print("\(pages.count) pages")
```

```mermaid
flowchart LR
  A[Plain text] --> B[Eiderdown] --> C[PDF]
  B --> D[Word]
```

Export to PDF, Word or a web page from the File menu, or show the document as slides with **⌥⌘P**. In Finder, select a Markdown file and press Space to read it without opening it.
