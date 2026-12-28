# The Eiderdown format, draft 0.1

A plain text file, ending `.eider`, in which every paragraph can say who wrote it, where it comes from
and whether someone has checked the wording that stands there now. Experimental: it may still change.

## Four rules

1. A line that starts with `@` is structure.
2. A line that starts with two spaces belongs to the block above it.
3. Every other line is one paragraph. A paragraph is one line, however long. Blank lines mean nothing.
4. Anything else is an error, and the reader names the line. Nothing is guessed.

No block has an end mark, so none can be left open.

```
@eider 0.1
  title: Annual report
  language: en
@person mara  Mara Lind
@ai claude  Claude
@source audit  Audit report 2026
  link: https://example.org/audit.pdf
@value growth = 12 %
  as of: 2026-09-30
  from: audit, page 4

@section Results
  id: r1

Revenue rose by {growth}, {bold: more than planned}.
  id: r2
  by: claude
  from: audit, page 4
  checked: mara 2026-12-20 cb3ca690
```

## Declarations

`@person id  Name`, `@ai id  Name`, `@source id  Description` (with `link:`), and
`@value name = amount unit` (with `as of:` and `from:`). IDs and names: small letters, digits, hyphens.

## Blocks

| Line | Meaning |
| --- | --- |
| `@section Title` | Heading. `level: 2` or `3` for deeper ones |
| `@item Text`, `@step Text` | Bullet, numbered step. Each is a block of its own |
| `@quote Text` | Quotation |
| `@table Caption` | Rows below it: two spaces, a bar, a space, then cells separated by ` \| `. First row is the header, no line under it |
| `@code language` | Lines below it: two spaces, a bar, a space, then the code exactly as it is. An empty code line is the two spaces and the bar |
| `@image path` | Needs `shows:`, the description for people who cannot see it |

## What a block can carry

| Line | Meaning |
| --- | --- |
| `id: r2` | Fixed name. Survives rewriting and moving. Leave it out when writing by hand: `fix` adds it |
| `by: claude` | Who wrote it. Set `by:` under `@eider` for every block in the file and mark only exceptions |
| `from: audit, page 4` | A declared source, then the place in it. Can repeat |
| `checked: mara 2026-12-20 cb3ca690` | Who checked it, when, and the fingerprint of what they saw. Can repeat |
| `note: claude 2026-12-26 Text` | A comment. Can repeat |
| `suggest: claude 2026-12-26 Text` | A proposed new wording. Can repeat |

The fingerprint is the first 8 characters of the SHA-256 of the block as the reader sees it: its text with
all values filled in, its rows, and its `from:` lines. Change the wording, a value it uses or its source,
and the check shows as outdated. It is a record, not a signature: it does not prevent forgery.

## Inside a line

One kind of bracket: `{growth}` puts in a value, `{bold: …}`, `{italic: …}`, `{code: …}` format,
`{link https://example.org: …}` links, `{link #r2: …}` points to a block. Write `\{`, `\}` and `\\` for the
characters themselves, `\|` for a bar with spaces around it in a table cell, and `\@` for a paragraph that starts with `@`.

## What leaves the file

An export to Markdown, and from there to Word and PDF, holds the text, the values and the sources, which become
footnotes. Writers, checks, comments, suggestions and ids stay behind. Whoever gets the `.eider` file itself sees all of it.

## Not in this draft

Calculations between values, nested lists, footnotes, formulas, signatures, live editing by several people
at once. Two people can work on separate copies, and git joins them line by line, so paragraph by paragraph.
