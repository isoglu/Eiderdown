// Live editor. The document is always the file's own text; everything rendered is a decoration on top of it.
import 'katex/dist/katex.min.css'
import './style.css'
import { EditorState, StateField, StateEffect, Annotation, Transaction, Compartment, Facet, Text } from '@codemirror/state'
import * as CMState from '@codemirror/state'
import * as CMView from '@codemirror/view'
import { EditorView, Decoration, WidgetType, ViewPlugin, keymap, drawSelection, lineNumbers, rectangularSelection } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab, undo, redo } from '@codemirror/commands'
import { syntaxTree, syntaxHighlighting, codeFolding, foldable, foldEffect, unfoldEffect, foldedRanges, foldAll, unfoldAll, foldKeymap } from '@codemirror/language'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { languages } from '@codemirror/language-data'
import { search, searchKeymap, openSearchPanel, highlightSelectionMatches } from '@codemirror/search'
import { autocompletion } from '@codemirror/autocomplete'
import { unifiedMergeView, getChunks, goToNextChunk, goToPreviousChunk } from '@codemirror/merge'
import { classHighlighter } from '@lezer/highlight'
import { dialect } from './syntax.js'
import { propsHTML, math, readMacros, toHTML, blockHTML, inlineHTML, tableCells, tokens, split, outline, anchors, numbers, tocHTML, slug, emoji, sized, isImage, refTitle, WIKI, CALLOUT, MATH_INLINE, CRITIC, TOC, BREAK, DEF, BLOCK_ID, isTerm, ANCHOR } from './md.js'
import { cite, references } from './cite.js'
import { fill, finish, diagram, isDiagram, fences, imageURL, ask, answer, post, loadBib } from './dom.js'
import { EMBED, section, expand } from './embed.js'
import { tableOp } from './table.js'
import { commands, insertInline, insertBlock } from './commands.js'
import { completions } from './complete.js'
import { toMarkdown, isRich, fromTabs } from './paste.js'
import { style, plugins } from './look.js'
import { open, diff } from './text.js'
import { eiderMode, parsed, sections, words } from './eider.js'
import { asMarkdown, toMarkdown as printed } from '../../format/eider.mjs'

let view, dir = '/', file = open(''), bib = null, heads = [], me = ''
/** What the View menu and the settings switch on. */
const on = { vim: false, lines: false, number: false, source: false, lock: false, compare: null, eider: false }
/** A nested editor shows another folder's file. */
const folder = Facet.define({ combine: v => v[0] ?? null })
const redraw = StateEffect.define()

// Nothing shows its source until the page has the cursor: an opened file reads as a finished page.
const setFocus = StateEffect.define()
const focused = StateField.define({
  create: () => false,
  update: (v, tr) => tr.effects.reduce((v, e) => e.is(setFocus) ? e.value : v, v),
})
const touched = (state, from, to) => state.field(focused) && state.selection.ranges.some(r => r.from <= to && r.to >= from)

// MARK: widgets

class Box extends WidgetType {
  constructor(src, cls, draw, height = -1) { super(); Object.assign(this, { src, cls, draw, height }) }
  eq(o) { return o.src === this.src && o.cls === this.cls }
  get estimatedHeight() { return this.height }
  toDOM(view) {
    const el = document.createElement(this.cls.startsWith('i-') ? 'span' : 'div')
    el.className = this.cls
    this.draw(el, view)
    return el
  }
  ignoreEvent(e) { return e.type !== 'mousedown' || !!e.target.closest('a, summary, input, button, .grip, .cm-editor .cm-editor') }
}

class Table extends WidgetType {
  constructor(src, align, widths, top) { super(); Object.assign(this, { src, align, widths, top }) }
  eq(o) { return o.src === this.src && o.top === this.top && String(o.widths) === String(this.widths) }
  get estimatedHeight() { return this.src.split('\n').length * 37 }
  ignoreEvent() { return true }
  rows() {
    const t = tableCells(this.top ? this.src : `|\n|\n${this.src}`), shift = this.top ? 0 : 4
    const body = t.rows.map(r => r.map(c => ({ ...c, from: c.from - shift, to: c.to - shift })))
    return this.top ? [t.head, ...body] : body
  }
  toDOM(view) {
    const wrap = document.createElement('div'), table = wrap.appendChild(document.createElement('table'))
    wrap.className = 'table'
    if (this.widths) {
      table.className = 'fixed'
      table.createTHead().before(document.createElement('colgroup'))
      for (const w of this.widths) table.firstChild.append(Object.assign(document.createElement('col'), { style: `width:${w}ch` }))
    }
    const rows = this.rows(), n = Math.max(...rows.map(r => r.length))
    rows.forEach((cells, r) => {
      const head = this.top && r === 0
      const tr = (head ? table.createTHead() : table.tBodies[0] ?? table.createTBody()).insertRow()
      for (let c = 0; c < n; c++) {
        const td = tr.appendChild(document.createElement(head ? 'th' : 'td'))
        if (this.align[c]) td.style.textAlign = this.align[c]
        if (cells[c]) place(td, cells[c]), paint(td)
      }
    })
    if (this.top) {
      const b = Object.assign(document.createElement('button'), { className: 'source', textContent: '‹›', title: 'Edit table source' })
      b.onclick = () => { view.focus(); view.dispatch({ selection: { anchor: view.posAtDOM(wrap) } }) }
      wrap.append(b)
    }
    wrap.addEventListener('click', e => { if (e.target.localName === 'input') e.preventDefault() })
    wrap.addEventListener('mousedown', e => {
      const td = e.target.closest('td, th')
      if (!td || view.state.readOnly) return
      if (e.target.localName === 'input') {
        e.preventDefault()
        const at = view.posAtDOM(wrap) + td.from + 1
        return view.dispatch({ changes: { from: at, to: at + 1, insert: e.target.checked ? ' ' : 'x' }, userEvent: 'input' })
      }
      if (td.isContentEditable && td.contentEditable !== 'inherit' || e.target.closest('a')) return
      e.preventDefault()
      editCell(view, wrap, td)
    })
    return wrap
  }
  // A keystroke in a cell changes the source under a live DOM: keep the DOM, move the offsets.
  updateDOM(wrap) {
    const live = wrap.contains(document.activeElement) && document.activeElement.closest('td, th')
    const tds = [...wrap.querySelectorAll('tr')], rows = this.rows()
    if (!live || tds.length !== rows.length || rows.some((r, i) => r.length > tds[i].cells.length)) return false
    rows.forEach((r, i) => r.forEach((c, j) => {
      const td = tds[i].cells[j], changed = td.raw !== c.text
      place(td, c)
      if (changed && td !== live) paint(td)
    }))
    return true
  }
}
const place = (td, c) => Object.assign(td, { from: c.from, to: c.to, raw: c.text })
function paint(td) {
  const box = /^\[([ xX])\](?=\s|$)/.exec(td.raw)
  fill(td, inlineHTML((box ? td.raw.slice(3) : td.raw).replace(/\\\|/g, '|'), { bib }), dir)
  if (box) td.prepend(Object.assign(document.createElement('input'), { type: 'checkbox', checked: box[1] !== ' ' }))
}

let cell = null
function editCell(view, wrap, td) {
  if (td.from == null) return
  cell = td
  td.contentEditable = 'plaintext-only'
  td.textContent = td.raw
  td.focus()
  getSelection().selectAllChildren(td)
  getSelection().collapseToEnd()
  td.oninput = () => {
    const insert = td.textContent.replace(/\s*\n\s*/g, ' ').replace(/(?<!\\)\|/g, '\\|').trim()
    if (insert === td.raw || !wrap.isConnected) return
    const at = view.posAtDOM(wrap)
    view.dispatch({ changes: { from: at + td.from, to: at + td.to, insert }, userEvent: 'input.type' })
  }
  td.onblur = () => { td.contentEditable = 'inherit'; paint(td) }
  td.onkeydown = e => {
    if (e.key === 'Escape') return td.blur()
    if (e.key !== 'Tab' && e.key !== 'Enter' || e.isComposing) return
    e.preventDefault()
    const all = [...wrap.querySelectorAll('td, th')]
    const next = all[all.indexOf(td) + (e.key === 'Enter' ? td.parentElement.cells.length : 1) * (e.shiftKey ? -1 : 1)]
    td.blur()
    if (next) return editCell(view, wrap, next)
    if (e.shiftKey) return
    // past the last cell: a new row
    const col = e.key === 'Enter' ? td.cellIndex : 0, line = view.state.doc.lineAt(view.posAtDOM(wrap) + td.from)
    const pad = /^\s*/.exec(line.text)[0]
    view.dispatch({ changes: { from: line.to, insert: `\n${pad}|${'   |'.repeat(td.parentElement.cells.length)}` }, userEvent: 'input' })
    requestAnimationFrame(() => {
      const w = [...view.dom.querySelectorAll('.table')].find(w => { const p = view.posAtDOM(w); return p <= line.to && p + 1 >= line.from - line.to + p && w.querySelector('tr:last-child td')?.from + p > line.to })
      if (w) editCell(view, w, w.querySelector('tr:last-child').cells[col])
    })
  }
}

/** One of table.js's operations on the table around the active cell or the cursor. */
function runTable(op) {
  const td = cell?.isConnected && (document.activeElement === cell || !view.hasFocus) ? cell : null
  const pos = td ? view.posAtDOM(td.closest('.table')) + td.from : view.state.selection.main.head, { doc } = view.state
  let n = syntaxTree(view.state).resolveInner(pos, 1)
  while (n && n.name !== 'Table') n = n.parent
  if (!n || view.state.readOnly) return
  const first = doc.lineAt(n.from), last = doc.lineAt(n.to), l = doc.lineAt(pos), row = l.number - first.number
  const col = td ? td.cellIndex : Math.max(0, tableCells(`|\n|\n${l.text}`).rows[0].filter(c => c.from - 4 <= pos - l.from).length - 1)
  const t = tableOp(doc.sliceString(first.from, last.to, '\n'), op, row ? Math.max(1, row - 1) : 0, col)
  td?.blur()
  view.dispatch({ changes: { from: first.from, to: last.to, insert: view.state.toText(t.src) }, userEvent: 'input' })
  if (td) requestAnimationFrame(() => {
    const line = view.state.doc.line(first.number + (t.r ? t.r + 1 : 0))
    for (const w of view.dom.querySelectorAll('.table')) for (const c of w.querySelectorAll('td, th')) if (c.cellIndex === t.c && c.from != null) {
      const at = view.posAtDOM(w) + c.from
      if (at >= line.from && at <= line.to) return editCell(view, w, c)
    }
  })
}

// MARK: blocks (tables, diagrams, display math, HTML, front matter)

const CHUNK = 100 // rows per widget: CodeMirror only draws the widgets near the viewport
function tableBlocks(src, from) {
  const lines = src.split('\n')
  if (lines.length <= CHUNK * 2) return [{ from, to: from + src.length, widget: new Table(src, tableCells(src).align, null, true) }]
  const { head, rows, align } = tableCells(src)
  // separate widgets share no layout, so long tables get widths from their text
  const widths = head.map((h, c) => Math.min(48, Math.max(6, h.text.length + 3, ...rows.map(r => Math.min(48, (r[c]?.text.length ?? 0) * 0.6 + 4)))))
  const out = []
  for (let i = 0, at = from; i < lines.length;) {
    const part = lines.slice(i, i + CHUNK).join('\n')
    out.push({ from: at, to: at + part.length, widget: new Table(part, align, widths, i === 0) })
    at += part.length + 1
    i += CHUNK
  }
  return out
}
const cache = new Map()
function widgets(name, src, from, info) {
  if (name === 'Table') {
    if (!cache.has(src)) { if (cache.size > 100) cache.clear(); cache.set(src, tableBlocks(src, 0)) }
    return cache.get(src).map(b => ({ from: b.from + from, to: b.to + from, widget: b.widget }))
  }
  const one = (cls, draw, h) => [{ from, to: from + src.length, widget: new Box(src, cls, draw, h) }]
  if (name === 'FrontMatter') return one('meta', (el, view) => { fill(el, propsHTML(src), dir).addEventListener('toggle', () => view.requestMeasure(), true) })
  if (name === 'BlockMath') return one('math', el => { el.innerHTML = math(src.trim().slice(2, -2), true) }, 80)
  if (name === 'FencedCode' && isDiagram(info)) return one('diagram', async (el, view) => { await diagram(el, src.trim().split('\n').slice(1, -1).join('\n'), info); view.requestMeasure() }, 300)
  if (name === 'Embed') return one('embed', (el, view) => drawEmbed(el, view, EMBED.exec(src.trim())[1]), 160)
  if (name === 'Break') return one('break', el => { el.textContent = 'Page break' }, 30)
  if (name === 'Contents') {
    const list = tocHTML(anchors(heads).map((h, i) => ({ ...h, n: on.number && numbers(heads.map(h => h.level))[i] })))
    return [{ from, to: from + src.length, widget: new Box(list, 'contents', el => fill(el, heads.length ? list : 'Table of contents: no headings yet', dir), heads.length * 26) }]
  }
  if (name === 'HTMLBlock') {
    const probe = fill(document.createElement('div'), src, dir)
    if (probe.textContent.trim() || probe.querySelector('img, hr, video')) return one('html', el => fill(el, blockHTML(src), dir))
  }
  return []
}
function findBlocks(state) {
  const out = [], doc = state.doc
  let done = 0
  const push = (name, from, to, info) => {
    const list = widgets(name, doc.sliceString(from, to), from, info)
    if (list.length) out.push({ from, to, list })
  }
  syntaxTree(state).iterate({
    enter(n) {
      if (n.to <= done) return false
      if (/^(Document|BulletList|OrderedList|ListItem)$/.test(n.name)) return true
      if (/^(Paragraph|CommentBlock)$/.test(n.name) && n.to - n.from < 300 && /^(!\[|\[|\\[np]|<!)/.test(doc.sliceString(n.from, n.from + 2))) {
        const l = doc.lineAt(n.from), name = n.to > l.to ? null : EMBED.test(l.text) && !isImage(EMBED.exec(l.text)[1]) ? 'Embed' : TOC.test(l.text) ? 'Contents' : BREAK.test(l.text) ? 'Break' : null
        if (name) push(name, l.from, l.to)
        return false
      }
      if (n.name === 'HTMLBlock') {
        const l = doc.lineAt(n.from), src = doc.sliceString(n.from, Math.min(doc.length, n.from + 50000))
        if (BREAK.test(doc.sliceString(n.from, n.to).trim())) { push('Break', l.from, doc.lineAt(n.to).to); return false }
        const end = /^<details/i.test(src) ? /<\/details>[ \t]*(?=\n|$)/i.exec(src) : null // folds may hold any Markdown
        if (end) { done = n.from + end.index + end[0].length; push('HTMLBlock', l.from, done); return false }
      }
      if (/^(Table|FencedCode|BlockMath|HTMLBlock|FrontMatter)$/.test(n.name)) {
        const line = doc.lineAt(n.from), info = n.node.getChild('CodeInfo')
        // a block widget owns whole lines
        if (!doc.sliceString(line.from, n.from).trim() && (n.name !== 'FencedCode' || info)) {
          const to = doc.lineAt(n.to).to
          const list = widgets(n.name, doc.sliceString(line.from, to), line.from, info && doc.sliceString(info.from, info.to))
          if (list.length) out.push({ from: line.from, to, list })
        }
      }
      return false
    },
  })
  return out
}
/** While comparing versions, a changed table or diagram shows its source, where the change is visible. */
const isDrawn = (state, b) => !touched(state, b.from, b.to) && !(on.compare != null && getChunks(state)?.chunks.some(c => c.fromB <= b.to && c.endB >= b.from))
const showBlocks = (state, blocks) => Decoration.set(blocks.filter(b => isDrawn(state, b)).flatMap(b =>
  b.list.map(w => Decoration.replace({ widget: w.widget, block: true }).range(w.from, w.to))))
const blockField = StateField.define({
  create(state) { const blocks = findBlocks(state); return { blocks, deco: showBlocks(state, blocks) } },
  update(v, tr) {
    const parsed = tr.docChanged || syntaxTree(tr.startState) !== syntaxTree(tr.state) || tr.effects.some(e => e.is(redraw))
    if (!parsed && !tr.selection && !tr.effects.length) return v
    const blocks = parsed ? findBlocks(tr.state) : v.blocks
    return { blocks, deco: showBlocks(tr.state, blocks) }
  },
  provide: f => EditorView.decorations.from(f, v => v.deco),
})

// The reference list, drawn after the last line; it is never written into the file.
const setRefs = StateEffect.define()
const refsField = StateField.define({
  create: () => Decoration.none,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setRefs)) return e.value ? Decoration.set([Decoration.widget({ widget: new Box(e.value, 'refs', el => fill(el, e.value, dir)), block: true, side: 1 }).range(tr.state.doc.length)]) : Decoration.none
    return v.map(tr.changes)
  },
  provide: f => EditorView.decorations.from(f),
})

/** Another note's text, shown in place. Edit opens an editor right there; Save writes to that note. */
async function drawEmbed(el, outer, target) {
  const [name, ...rest] = target.split('#'), note = await ask('note', { target: name }), s = note && section(note.text, rest.join('#'))
  el.dataset.embed = note?.path ?? ''
  el.redraw = () => drawEmbed(el, outer, target)
  if (!s) { el.className = 'embed missing'; el.textContent = `Not found: ${target}`; return outer.requestMeasure() }
  const button = (textContent, onclick) => Object.assign(document.createElement('button'), { textContent, onclick })
  const bar = Object.assign(document.createElement('div'), { className: 'bar' }), body = Object.assign(document.createElement('div'), { className: 'static' }), home = note.path.replace(/\/[^/]*$/, '')
  const title = Object.assign(document.createElement('a'), { className: 'wiki', textContent: target.replace(/#\^?/g, ' › ') })
  title.dataset.wiki = target
  el.className = 'embed'
  el.replaceChildren(bar, body)
  bar.append(title)
  const part = note.text.slice(s.from, s.to)
  fill(body, toHTML(await expand(part, target => ask('note', { target })), { front: false, bib }), home)
  await finish(body)
  if (!outer.state.readOnly && !note.own) bar.append(button('Edit', () => {
    const f = open(part)
    body.replaceChildren()
    const inner = new EditorView({ parent: body, state: EditorState.create({ doc: f.doc, extensions: [EditorState.lineSeparator.of(f.separator), folder.of(home), core(), rendering] }) })
    bar.lastChild.replaceWith(button('Cancel', el.redraw), button(`Save to ${note.path.split('/').at(-1)}`, async () => {
      const r = await ask('write', { path: note.path, old: note.text, text: note.text.slice(0, s.from) + inner.state.sliceDoc() + note.text.slice(s.to) })
      if (r === true) el.redraw(); else title.after(Object.assign(document.createElement('span'), { className: 'warn', textContent: r ?? 'Not saved' }))
    }))
    inner.focus()
    outer.requestMeasure()
  }))
  outer.requestMeasure()
}

// A single newline inside a paragraph is a space, as in every renderer; the newline itself stays in the file.
const joint = Decoration.replace({ widget: new Box(' ', 'i-space', el => { el.textContent = ' ' }) })
/** Is the line after this break ": a definition"? The first line of the paragraph must then be a term. */
const defined = (text, i) => DEF.test(text) || isTerm(text.slice(0, text.indexOf('\n'))) && (text.indexOf('\n') === i || DEF.test(text.slice(text.indexOf('\n') + 1)))
const hardBreak = text => /( {2}|\\)$/.test(text)
function findJoints(state) {
  const out = [], { doc } = state
  syntaxTree(state).iterate({
    enter(n) {
      if (n.name === 'Paragraph' || n.name === 'Task') {
        const text = doc.sliceString(n.from, n.to, '\n')
        for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) {
          if (hardBreak(text.slice(Math.max(0, i - 2), i)) || DEF.test(text.slice(i + 1, i + 40)) && defined(text, i)) continue
          let end = i + 1
          while (text[end] === ' ' || text[end] === '\t') end++
          out.push(joint.range(n.from + i, n.from + end))
        }
        return false
      }
      return /^(Document|BulletList|OrderedList|ListItem)$/.test(n.name)
    },
  })
  return Decoration.set(out)
}
const jointField = StateField.define({
  create: findJoints,
  update: (v, tr) => tr.docChanged || syntaxTree(tr.startState) !== syntaxTree(tr.state) ? findJoints(tr.state) : v,
  provide: f => EditorView.decorations.from(f),
})
/** Return starts a new paragraph; Shift-Return breaks the line. In lists and quotes the Markdown keymap goes first. */
const enter = text => v => {
  const { from, empty } = v.state.selection.main
  let n = syntaxTree(v.state).resolveInner(from, -1)
  while (n && n.name !== 'Paragraph') n = n.parent
  if (!empty || !n || text === '\n\n' && n.parent.name !== 'Document') return false
  v.dispatch(v.state.replaceSelection(v.state.toText(text)), { userEvent: 'input', scrollIntoView: true })
  return true
}

// MARK: inline

class Arrow extends WidgetType {
  constructor(shut) { super(); this.shut = shut }
  eq(o) { return o.shut === this.shut }
  ignoreEvent() { return true }
  toDOM(view) {
    const b = Object.assign(document.createElement('span'), { className: `i-fold${this.shut ? ' shut' : ''}`, title: this.shut ? 'Unfold' : 'Fold' })
    b.onmousedown = e => { e.preventDefault(); e.stopPropagation(); toggleFold(view, view.posAtDOM(b)) }
    return b
  }
}
function toggleFold(view, pos) {
  const l = view.state.doc.lineAt(pos), shut = []
  foldedRanges(view.state).between(l.from, l.to, (from, to) => { shut.push(unfoldEffect.of({ from, to })) })
  const range = foldable(view.state, l.from, l.to)
  if (shut.length || range) view.dispatch({ effects: shut.length ? shut : foldEffect.of(range) })
}
class Copy extends WidgetType {
  eq() { return true }
  ignoreEvent() { return true }
  toDOM(view) {
    const b = Object.assign(document.createElement('button'), { className: 'copy', textContent: 'Copy', tabIndex: -1 })
    b.onmousedown = e => {
      e.preventDefault(); e.stopPropagation()
      let n = syntaxTree(view.state).resolveInner(view.posAtDOM(b), -1)
      while (n && n.name !== 'FencedCode') n = n.parent
      if (!n) return
      const { doc } = view.state, a = doc.lineAt(n.from), z = doc.lineAt(n.to)
      post({ type: 'copy', text: doc.sliceString(a.to + 1, n.getChildren('CodeMark').length > 1 ? Math.max(a.to + 1, z.from - 1) : z.to, '\n') })
      b.textContent = 'Copied'
      setTimeout(() => { b.textContent = 'Copy' }, 1200)
    }
    return b
  }
}
/** An image with a corner to drag; the new width goes into the Markdown as "|300". */
const picture = (src, alt, width, source) => (el, view) => {
  const img = el.appendChild(Object.assign(new Image(), { src, alt, title: alt })), grip = el.appendChild(Object.assign(document.createElement('span'), { className: 'grip' }))
  if (width) img.width = width
  img.onload = () => view.requestMeasure()
  grip.onpointerdown = e => {
    if (view.state.readOnly) return
    e.preventDefault(); e.stopPropagation()
    grip.setPointerCapture(e.pointerId)
    const from = img.getBoundingClientRect().width, x = e.clientX
    grip.onpointermove = m => { img.width = Math.max(40, Math.round(from + m.clientX - x)) }
    grip.onpointerup = () => {
      grip.onpointermove = grip.onpointerup = null
      const at = view.posAtDOM(el), n = syntaxTree(view.state).resolveInner(at, 1)
      let i = n
      while (i && !/^(Image|WikiLink)$/.test(i.name)) i = i.parent
      if (i && img.width !== Math.round(from)) view.dispatch({ changes: { from: i.from, to: i.to, insert: source(img.width) }, userEvent: 'input' })
    }
  }
}

const hide = Decoration.replace({})
const mark = (cls, attributes) => Decoration.mark({ class: cls, attributes })
const line = (cls, style) => Decoration.line({ class: cls, attributes: style ? { style } : undefined })
const PAIRS = new Set(['sub', 'sup', 'kbd', 'mark', 'u', 'b', 'i', 'em', 'strong', 'small', 's', 'del', 'ins'])

function inlineDeco(view) {
  const out = [], { state } = view, { doc } = state, seen = new Set()
  const add = (d, from, to = from) => { if (to > from || d.spec.class && from === to) out.push(d.range(from, to)) }
  const lines = (from, to, f) => {
    for (let p = Math.max(from, view.viewport.from); p <= Math.min(to, view.viewport.to);) { const l = doc.lineAt(p); f(l); p = l.to + 1 }
  }
  const drawn = state.field(blockField).blocks.filter(b => isDrawn(state, b)), home = state.facet(folder) ?? dir
  const at = (widget, pos, side) => out.push(Decoration.widget({ widget, side }).range(pos))
  const arrow = l => {
    let shut = false
    foldedRanges(state).between(l.from, l.to, () => { shut = true })
    if (shut || foldable(state, l.from, l.to)) at(new Arrow(shut), l.from, -1)
  }
  for (const { from, to } of view.visibleRanges) syntaxTree(state).iterate({
    from, to,
    enter(n) {
      const key = `${n.name}:${n.from}`, node = n.node
      if (n.name !== 'Document' && drawn.some(b => b.from <= n.from && b.to >= n.to)) return false
      if (seen.has(key)) return true
      seen.add(key)
      const src = () => doc.sliceString(n.from, n.to), live = touched(state, n.from, n.to)
      const h = /^(ATX|Setext)Heading(\d)$/.exec(n.name)
      if (h) {
        const first = doc.lineAt(n.from), num = on.number && view.nums?.get(first.number)
        lines(n.from, n.to, l => out.push(Decoration.line({ class: `h${h[2]}`, attributes: num && l.from === first.from ? { 'data-n': num } : undefined }).range(l.from)))
        if (n.from === first.from) arrow(first)
        if (!live) for (const m of node.getChildren('HeaderMark')) {
          const lead = m.from === n.from
          add(hide, lead ? m.from : m.from - /\s*$/.exec(doc.sliceString(n.from, m.from).split('\n').at(-1))[0].length, lead ? Math.min(n.to, m.to + /^\s*/.exec(doc.sliceString(m.to, n.to))[0].length) : m.to)
        }
        return true
      }
      switch (n.name) {
        case 'StrongEmphasis': add(mark('strong'), n.from, n.to); break
        case 'Emphasis': add(mark('em'), n.from, n.to); break
        case 'Strikethrough': add(mark('strike'), n.from, n.to); break
        case 'InlineCode': add(mark('code'), n.from, n.to); break
        case 'EmphasisMark': case 'StrikethroughMark':
          if (!touched(state, node.parent.from, node.parent.to)) add(hide, n.from, n.to); break
        case 'CodeMark':
          if (node.parent.name === 'InlineCode' && !touched(state, node.parent.from, node.parent.to)) add(hide, n.from, n.to); break
        case 'Highlight': add(mark('t-mark'), n.from, n.to); break
        case 'HighlightMark': if (!touched(state, node.parent.from, node.parent.to)) add(hide, n.from, n.to); break
        case 'Critic': {
          const text = src(), [, a, d, old, neu, m, note] = CRITIC.exec(text), p = n.from + 3, e = n.to - 3
          if (note != null) { live ? add(mark('comment'), n.from, n.to) : add(Decoration.replace({ widget: new Box(note, 'i-comment comment', el => { el.textContent = note.trim() }) }), n.from, n.to); break }
          const cut = old != null ? p + old.length : e
          if (a == null && m == null) add(mark('t-del critic'), p, cut)
          if (d == null && m == null) add(mark('t-ins critic'), old != null ? cut + 2 : p, e)
          if (m != null) add(mark('t-mark'), p, e)
          for (const [x, y] of [[n.from, p], ...(old != null ? [[cut, cut + 2]] : []), [e, n.to]]) add(live ? mark('dim') : hide, x, y)
          break
        }
        case 'Hidden': add(live || src().includes('\n') ? mark('dim') : mark('dim comment-inline'), n.from, n.to); break
        case 'Tag': add(mark('tag', { 'data-tag': src().slice(1) }), n.from, n.to); break
        case 'Emoji': { const e = emoji(src().slice(1, -1)); if (!live) add(Decoration.replace({ widget: new Box(e, 'i-emoji', el => { el.textContent = e }) }), n.from, n.to); break }
        case 'BlockId': if (!live) add(hide, n.from - 1, n.to); else add(mark('dim'), n.from, n.to); break
        case 'Citation': case 'CiteBare': {
          const text = src(), bare = n.name === 'CiteBare', shown = bib && (!bare || bib.has(text.slice(1))) && cite(bare ? text : text.slice(1, -1), bib, null, bare)
          if (shown) add(live ? mark('cite') : Decoration.replace({ widget: new Box(shown, 'i-cite cite', el => { el.textContent = shown; el.title = text }) }), n.from, n.to)
          return !shown
        }
        case 'Paragraph': if (n.to - n.from < 20000) {
          const text = doc.sliceString(n.from, n.to, '\n')
          if (/(^|\n):[ \t]/.test(text)) lines(n.from, n.to, l => {
            const i = l.from - n.from
            if (!DEF.test(l.text) || i && !defined(text, i - 1) || !i && !(l.number > 2 && isTerm(doc.line(l.number - 2).text) && !doc.line(l.number - 1).text)) return
            if (!i || !DEF.test(doc.lineAt(l.from - 1).text)) add(line('dt'), doc.line(l.number - (i ? 1 : 2)).from)
            add(line('dd'), l.from)
            if (!touched(state, l.from, l.to)) add(hide, l.from, l.from + /^:\s+/.exec(l.text)[0].length)
          })
          break
        } break
        case 'Escape': if (!live) add(hide, n.from, n.from + 1); break
        case 'HardBreak': if (!live) add(hide, n.from, doc.lineAt(n.from).to); break
        case 'URL':
          if (!/^(Link|Image|LinkReference)$/.test(node.parent.name)) add(mark('link', { 'data-href': src() }), n.from, n.to); break
        case 'Autolink':
          if (!live) { add(hide, n.from, n.from + 1); add(hide, n.to - 1, n.to) } break
        case 'Link': {
          const text = src(), url = node.getChild('URL'), label = node.getChild('LinkLabel'), marks = node.getChildren('LinkMark')
          if (/^\[\^[^\]\s]+\]$/.test(text)) { add(mark('note', { 'data-note': text.slice(2, -1) }), n.from, n.to); break }
          // "[text]" alone is a link only if a definition exists; it stays as written
          if (!url && !label || marks.length < 2) break
          const a = marks[0].to, b = marks[1].from
          add(mark('link', url ? { 'data-href': doc.sliceString(url.from, url.to) } : { 'data-ref': doc.sliceString(label.from + 1, label.to - 1) || doc.sliceString(a, b) }), a, b)
          if (!live) { add(hide, n.from, a); if (!doc.sliceString(b, n.to).includes('\n')) add(hide, b, n.to) }
          break
        }
        case 'Image': {
          const url = node.getChild('URL'), text = src()
          if (live || !url || text.includes('\n')) return false
          const href = doc.sliceString(url.from, url.to).replace(/^<|>$/g, ''), { alt, width } = sized(/^!\[([^\]]*)/.exec(text)[1])
          add(Decoration.replace({ widget: new Box(text, 'i-image', picture(imageURL(href, home), alt, width, w => text.replace(/^!\[[^\]]*/, `![${alt}|${w}`))) }), n.from, n.to)
          return false
        }
        case 'WikiLink': {
          const m = WIKI.exec(src())
          if (live) { add(mark('wiki', { 'data-wiki': m[2] }), n.from, n.to); break }
          if (m[1] && isImage(m[2])) add(Decoration.replace({ widget: new Box(m[0], 'i-image', picture(imageURL(encodeURI(m[2]), home), '', sized(m[3] ?? '').width, w => `![[${m[2]}|${w}]]`)) }), n.from, n.to)
          else {
            const shown = m[3] ?? m[2], at = n.to - 2 - shown.length
            add(hide, n.from, at); add(mark('wiki', { 'data-wiki': m[2] }), at, n.to - 2); add(hide, n.to - 2, n.to)
          }
          break
        }
        case 'InlineMath': {
          if (live) { add(mark('code'), n.from, n.to); break }
          const m = MATH_INLINE.exec(src())
          if (m && !m[0].includes('\n')) add(Decoration.replace({ widget: new Box(m[0], 'i-math', el => { el.innerHTML = math(m[1] ?? m[2], m[1] != null) }) }), n.from, n.to)
          break
        }
        case 'HTMLTag': {
          const m = /^<(\w+)>$/.exec(src()), a = ANCHOR.exec(doc.sliceString(n.from, n.to + 4))
          if (a && !touched(state, n.from, n.to + 4)) { add(hide, n.from, n.to + 4); break }
          if (m && PAIRS.has(m[1].toLowerCase())) {
            const close = `</${m[1]}>`, stop = node.parent.to, i = doc.sliceString(n.to, stop).indexOf(close)
            if (i > 0) {
              add(mark(`t-${m[1].toLowerCase()}`), n.to, n.to + i)
              if (!touched(state, n.from, n.to + i + close.length)) { add(hide, n.from, n.to); add(hide, n.to + i, n.to + i + close.length) }
              break
            }
          } else if (/^<br\s*\/?>$/i.test(src()) && !live) { add(hide, n.from, n.to); break }
          if (!/^<\/\w+>$/.test(src()) || !PAIRS.has(src().slice(2, -1).toLowerCase())) add(mark('dim'), n.from, n.to)
          break
        }
        case 'Comment': // standalone comments stay visible, dimmed: an editor should not hide whole blocks
          if (!live && !src().includes('\n')) add(hide, n.from, n.to); else add(mark('dim'), n.from, n.to); break
        case 'CommentBlock': case 'ProcessingInstruction': add(mark('dim'), n.from, n.to); break
        case 'HTMLBlock': lines(n.from, n.to, l => add(line('dim'), l.from)); return false
        case 'HorizontalRule': {
          const l = doc.lineAt(n.from)
          if (!live) { add(line('hr'), l.from); add(hide, n.from, n.to) }
          break
        }
        case 'Blockquote': {
          if (node.parent.name === 'Document' && n.to > doc.lineAt(n.from).to && /^>\s?\[!/.test(doc.sliceString(n.from, n.from + 5))) arrow(doc.lineAt(n.from))
          const c = CALLOUT.exec(doc.lineAt(n.from).text.slice(n.from - doc.lineAt(n.from).from).replace(/^>\s?/, ''))
          lines(n.from, n.to, l => add(line(c ? `quote callout callout-${c[1].toLowerCase()}${l.to >= n.to ? ' end' : ''}` : 'quote'), l.from))
          if (c) {
            const l = doc.lineAt(n.from), at = l.text.indexOf('[!'), end = at + c[1].length + 3
            add(line('callout-title'), l.from)
            if (!touched(state, l.from, l.to)) {
              if (c[2]) add(hide, l.from + at, l.from + end + (l.text[end] === ' '))
              else add(Decoration.replace({ widget: new Box(c[1][0].toUpperCase() + c[1].slice(1).toLowerCase(), 'i-title', el => { el.textContent = c[1][0].toUpperCase() + c[1].slice(1).toLowerCase() }) }), l.from + at, l.from + end)
            }
          }
          break
        }
        case 'QuoteMark': {
          const l = doc.lineAt(n.from)
          if (!touched(state, l.from, l.to)) add(hide, n.from, Math.min(l.to, n.to + (l.text[n.to - l.from] === ' ')))
          break
        }
        case 'ListItem': {
          let depth = 0, quoted = false
          for (let p = node; p; p = p.parent) { if (p.name === 'ListItem') depth++; if (p.name === 'Blockquote') quoted = true }
          const m = node.getChild('ListMark'), first = doc.lineAt(m.from), pad = `--d:${depth}`
          const task = node.getChild('Task')?.getChild('TaskMarker')
          const end = Math.min(first.to, (task ?? m).to + 1), start = quoted ? m.from : first.from
          add(line('li', pad), first.from)
          if (n.to > first.to && !quoted) arrow(first)
          // the marker shows its source only while the cursor is inside it, so typing in an item never shifts it
          if (!(state.field(focused) && state.selection.ranges.some(r => r.from < end && r.to > start || r.empty && r.from >= start && r.from < end))) {
            const label = task ? doc.sliceString(task.from, task.to) : doc.sliceString(m.from, m.to), at = task?.from
            add(Decoration.replace({ widget: new Box(label, task ? 'i-mark i-task' : 'i-mark', (el, view) => {
              if (!task) { el.textContent = /\d/.test(label) ? label : ['•', '◦', '▪'][(depth - 1) % 3]; return }
              const box = el.appendChild(Object.assign(document.createElement('input'), { type: 'checkbox', checked: /x/i.test(label), indeterminate: /[/-]/.test(label), disabled: view.state.readOnly }))
              box.onclick = () => {
                const p = view.posAtDOM(el), l = view.state.doc.lineAt(p), i = l.text.search(/\[[ xX/-]\]/)
                if (i >= 0) view.dispatch({ changes: { from: l.from + i + 1, to: l.from + i + 2, insert: box.checked ? 'x' : ' ' }, userEvent: 'input' })
              }
            }) }), start, end)
          }
          lines(first.to + 1, n.to, l => {
            const before = doc.lineAt(l.from - 1).text
            const inner = syntaxTree(state).resolveInner(l.from + /^\s*/.exec(l.text)[0].length, 1)
            for (let p = inner; p && p.from >= n.from; p = p.parent) if (p.name === 'ListItem' && p.from !== n.from || /^(Paragraph|Task)$/.test(p.name) && p.from < l.from && !hardBreak(before) || /^(FencedCode|Table|HTMLBlock|BlockMath)$/.test(p.name)) return
            add(line('li more', pad), l.from)
            if (!quoted && !touched(state, l.from, l.to)) add(hide, l.from, l.from + /^\s*/.exec(l.text)[0].length)
          })
          break
        }
        case 'FencedCode': {
          const a = doc.lineAt(n.from), b = doc.lineAt(n.to), info = node.getChild('CodeInfo')
          lines(n.from, n.to, l => add(line(`fence${l.from === a.from ? ' first' : ''}${l.to === b.to ? ' last' : ''}${!live && l.from === b.from && b.from > a.from ? ' shut' : ''}`), l.from))
          if (b.number - a.number > 12) arrow(a)
          if (!live) {
            if (b.from > a.from) at(new Copy(), a.to, 1)
            add(hide, n.from, info ? info.from : a.to)
            if (info) add(mark('lang'), info.from, a.to)
            if (b.from > a.from && node.getChildren('CodeMark').length > 1) add(hide, b.from, b.to)
          }
          break
        }
        case 'CodeBlock': lines(n.from, n.to, l => add(line('fence'), l.from)); return false
        case 'Table': case 'BlockMath': case 'FrontMatter': lines(n.from, n.to, l => add(line('raw'), l.from)); return false
      }
    },
  })
  for (const { from, to } of view.visibleRanges) lines(from, to, l => { const c = /[\p{L}]/u.exec(l.text); if (c && /[\u0590-\u08FF]/.test(c[0])) out.push(Decoration.line({ attributes: { dir: 'rtl' } }).range(l.from)) })
  for (const { from, to } of view.visibleRanges) lines(from, to, l => { if (!l.length && syntaxTree(state).resolve(l.from, 1).name === 'Document') add(line('blank'), l.from) })
  return Decoration.set(out, true)
}
const inlinePlugin = ViewPlugin.fromClass(class {
  constructor(v) { this.decorations = inlineDeco(v) }
  update(u) {
    if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged || syntaxTree(u.startState) !== syntaxTree(u.state)
      || u.transactions.some(t => t.effects.length)) this.decorations = inlineDeco(u.view)
  }
}, { decorations: v => v.decorations })

// MARK: links

function follow(a, tab = false) {
  const d = a.dataset
  if (d.tag) return post({ type: 'tag', tag: d.tag })
  if (d.wiki) return d.wiki.startsWith('#') ? eider.goto(d.wiki) : post({ type: 'open', wiki: d.wiki, tab })
  if (d.note) return goto(lineOf(new RegExp(`^\\[\\^${d.note.replace(/[^\w-]/g, '\\$&')}\\]:`)))
  let href = d.href ?? a.getAttribute('href')
  if (d.ref) {
    const l = lineOf(new RegExp(`^ {0,3}\\[${d.ref.replace(/[^\w ]/g, '\\$&')}\\]:`, 'i'))
    href = l && /\]:\s*<?([^\s>]+)/.exec(view.state.doc.line(l).text)?.[1]
  }
  if (!href) return
  if (href.startsWith('#')) return eider.goto(decodeURIComponent(href))
  post({ type: 'open', tab, href: /^[\w.+-]+@[\w.-]+$/.test(href) ? `mailto:${href}` : /^www\./.test(href) ? `https://${href}` : href })
}
function lineOf(re) {
  let n = 0
  for (const t of view.state.doc.iterLines()) { n++; if (re.test(t)) return n }
}
document.addEventListener('mousedown', e => {
  const a = e.button < 2 && !e.altKey && !e.ctrlKey && e.target.closest?.('a[href], [data-href], [data-ref], [data-wiki], [data-note], [data-tag]')
  if (!a || a.isContentEditable && a.closest('td, th')?.contentEditable === 'plaintext-only') return
  e.preventDefault(); e.stopPropagation()
  follow(a, e.metaKey || e.button === 1)
}, true)

// Rest the pointer on a link to a note or on a footnote to read it without leaving.
let peek, resting
const unpeek = () => { clearTimeout(resting); peek?.remove(); peek = null }
document.addEventListener('mouseover', e => {
  const a = e.target.closest?.('[data-wiki], [data-href], [data-note], a[href]')
  if (e.target.closest?.('.peek')) return
  unpeek()
  if (!a || a.closest('.bar')) return
  resting = setTimeout(async () => {
    const d = a.dataset, href = d.href ?? a.getAttribute('href') ?? ''
    let html, home = dir
    if (d.note) { const n = lineOf(new RegExp(`^\\[\\^${d.note.replace(/[^\w-]/g, '\\$&')}\\]:`)); html = n && inlineHTML(view.state.doc.line(n).text.replace(/^\[\^[^\]]+\]:\s*/, '')) }
    else if (d.wiki || !/^([a-z]+:|#|www\.)/i.test(href) && href) {
      const [name, ...rest] = (d.wiki ?? href).split('#'), note = await ask('note', d.wiki ? { target: name } : { href: name }), s = note && section(note.text, decodeURIComponent(rest.join('#')))
      if (s) { html = toHTML(note.text.slice(s.from, Math.min(s.to, s.from + 4000)), { front: false, bib }); home = note.path.replace(/\/[^/]*$/, '') }
    }
    if (!html || !a.isConnected || !a.matches(':hover')) return
    unpeek()
    peek = fill(Object.assign(document.createElement('div'), { className: 'peek static' }), html, home)
    document.body.append(peek)
    finish(peek)
    const r = a.getBoundingClientRect(), h = Math.min(peek.offsetHeight, 320)
    peek.style.left = `${Math.max(12, Math.min(r.left, innerWidth - peek.offsetWidth - 12))}px`
    peek.style.top = `${r.bottom + h + 12 > innerHeight && r.top > h ? r.top - h - 6 : r.bottom + 6}px`
  }, 450)
})
for (const t of ['keydown', 'mousedown', 'wheel']) document.addEventListener(t, e => { if (!e.target.closest?.('.peek')) unpeek() }, true)
document.addEventListener('click', e => { if (e.target.closest?.('a')) e.preventDefault() }, true)

// MARK: outline

let timer, wrote = ''
const headings = () => { if (on.eider) return sections(view.state); const front = split(view.state.doc.sliceString(0, 20000)).front; return outline(view.state.doc.iterLines(), front && front.split('\n').length) }
const WORD = /[\p{L}\p{N}]+(?:['’.,-][\p{L}\p{N}]+)*/gu
/** Everything that depends on the whole text, a moment after you stop typing. */
function settled() {
  heads = headings()
  const text = view.state.doc.toString(), effects = [], n = numbers(heads.map(h => h.level))
  if (text.includes('newcommand')) readMacros(text)
  view.nums = new Map(heads.map((h, i) => [h.line, n[i]]))
  const key = JSON.stringify([on.number, heads.map(h => [h.level, h.text])])
  if (key !== wrote) { wrote = key; effects.push(redraw.of(null)) }
  if (on.eider) return post({ type: 'outline', items: heads.map((h, i) => ({ ...h, n: on.number ? n[i] : '' })), words: words(view.state).match(WORD)?.length ?? 0 }), effects.length && view.dispatch({ effects })
  if (bib) {
    const env = { bib }
    tokens(text, env)
    const refs = references(env.cited, bib)
    effects.push(setRefs.of(refs.length ? `<h2>${refTitle(split(text).front)}</h2>${refs.map(r => `<p>${r}</p>`).join('')}` : null))
  }
  if (effects.length) view.dispatch({ effects })
  if (!bib) readBib() // the first citation may have just been written
  post({ type: 'outline', items: heads.map((h, i) => ({ ...h, n: on.number ? n[i] : '' })), words: text.length > 3e6 ? 0 : split(text).body.match(WORD)?.length ?? 0 })
}
const sendOutline = () => { clearTimeout(timer); timer = setTimeout(settled, 250) }
async function readBib() {
  if (on.eider) return
  const now = await loadBib(view.state.sliceDoc())
  if (now === bib) return
  bib = now
  view.dispatch({ effects: [redraw.of(null), ...(bib ? [] : [setRefs.of(null)])] })
  if (bib) sendOutline()
}
addEventListener('focus', () => view && readBib())

// MARK: the app's side

const External = Annotation.define()
const code = state => { let n = syntaxTree(state).resolveInner(state.selection.main.head, -1); while (n) { if (/Code|FrontMatter|Math/.test(n.name)) return true; n = n.parent } return false }
async function addImages(v, files) {
  for (const f of files) {
    const data = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(f) })
    const path = await ask('image', { name: f.name ?? '', mime: f.type, data })
    if (path) insertInline(v, `![](${path})`)
  }
}
const intake = EditorView.domEventHandlers({
  paste(e, v) {
    const d = e.clipboardData, text = d.getData('text/plain'), html = d.getData('text/html'), images = [...d.files].filter(f => f.type.startsWith('image/')), sel = v.state.selection.main
    if (v.state.readOnly || code(v.state)) return false
    if (images.length && !text) { addImages(v, images); return true }
    if (!sel.empty && /^https?:\/\/\S+$/.test(text.trim()) && !v.state.sliceDoc(sel.from, sel.to).includes('\n')) return insertInline(v, `[${v.state.sliceDoc(sel.from, sel.to)}](${text.trim()})`)
    const root = html && new DOMParser().parseFromString(html, 'text/html').body, md = root && isRich(root) ? toMarkdown(root) : fromTabs(text)
    if (!md) return false
    return md.includes('\n') && v.state.doc.lineAt(sel.from).text.trim() ? insertBlock(md)(v) : insertInline(v, md)
  },
  drop(e, v) {
    const images = [...e.dataTransfer.files].filter(f => f.type.startsWith('image/'))
    if (!images.length || v.state.readOnly) return false
    const at = v.posAtCoords({ x: e.clientX, y: e.clientY })
    if (at != null) v.dispatch({ selection: { anchor: at } })
    addImages(v, images)
    return true
  },
})

const rendering = [blockField, jointField, refsField, inlinePlugin], mode = eiderMode({ touched, Box, dir: () => dir, name: () => me })
const own = [] // commands and extensions from plugins
const extra = new Compartment()
/** What every editor has, the main one and the ones inside embeds. */
const core = () => [
  focused, history(), drawSelection(), EditorState.allowMultipleSelections.of(true), rectangularSelection(), EditorView.lineWrapping, EditorView.perLineTextDirection.of(true),
  EditorView.focusChangeEffect.of((_, on) => setFocus.of(on)),
  codeFolding(), syntaxHighlighting(classHighlighter), search({ top: true }), highlightSelectionMatches(),
  EditorView.contentAttributes.of({ spellcheck: 'true', 'aria-label': 'Document' }),
  ...on.eider ? [parsed, mode.keys] : [markdown({ base: markdownLanguage, codeLanguages: languages, extensions: dialect }), intake,
  autocompletion({ override: completions(() => ({ bib, heads })), icons: false }),
  keymap.of([{ key: 'Enter', run: enter('\n\n'), shift: enter('\\\n') }, { key: 'Mod-b', run: commands.bold }, { key: 'Mod-i', run: commands.italic }, { key: 'Mod-e', run: commands.code },
    { key: 'Tab', run: commands.indent, shift: commands.outdent }, { key: 'Alt-ArrowUp', run: commands.up }, { key: 'Alt-ArrowDown', run: commands.down },
    ...foldKeymap, ...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab])],
]
const slots = { vim: new Compartment(), lines: new Compartment(), render: new Compartment(), lock: new Compartment(), compare: new Compartment() }
let vim = null
const setting = {
  vim: () => on.vim && vim ? vim : [],
  lines: () => on.lines ? lineNumbers() : [],
  render: () => on.source || on.eider && on.compare != null ? EditorView.editorAttributes.of({ class: 'plain' }) : on.eider ? mode.rendering : rendering,
  lock: () => on.lock ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : [],
  compare: () => on.compare == null ? [] : unifiedMergeView({ original: Text.of(open(on.compare).doc.split(file.separator === '\r\n' ? /\r?\n/ : '\n')), allowInlineDiffs: true, mergeControls: !on.lock }),
}
const configure = (...names) => view.dispatch({ effects: [...names.map(n => slots[n].reconfigure(setting[n]())), redraw.of(null)] })
const extensions = () => [
  ...Object.keys(slots).map(n => slots[n].of(setting[n]())), extra.of(own), core(),
  EditorView.updateListener.of(u => {
    if (!u.docChanged) return
    if (!u.transactions.some(t => t.annotation(External))) post({ type: 'dirty' })
    sendOutline()
  }),
]

function goto(n) {
  if (!n) return
  const l = view.state.doc.line(Math.min(n, view.state.doc.lines)), shut = []
  foldedRanges(view.state).between(l.from, l.to, (from, to) => { if (from < l.from) shut.push(unfoldEffect.of({ from, to })) })
  view.dispatch({ effects: [...shut, EditorView.scrollIntoView(l.from, { y: 'start', yMargin: 40 })] })
  setTimeout(() => {
    for (const w of view.dom.querySelectorAll('.table')) {
      const at = view.posAtDOM(w)
      for (const tr of w.querySelectorAll('tr')) if (at + tr.cells[0]?.from >= l.from && at + tr.cells[0]?.from <= l.to) {
        tr.scrollIntoView({ block: 'center' })
        tr.animate([{ background: 'var(--hit)' }, { background: 'transparent' }], 1800)
      }
    }
  }, 120)
}
let scrolled
document.addEventListener('scroll', e => {
  if (e.target !== view.scrollDOM) return
  clearTimeout(scrolled)
  scrolled = setTimeout(() => post({ type: 'place', line: view.scrollDOM.scrollTop < 40 ? 0 : view.state.doc.lineAt(view.lineBlockAtHeight(view.scrollDOM.scrollTop + 40).from).number }), 400)
}, true)

window.eider = {
  /** eider: the file is in our own format; me: who is sitting here */
  load({ text, dir: d, line, lock = on.lock, eider = false, me: name = '' }) {
    dir = d
    me = name
    file = open(text)
    Object.assign(on, { compare: null, lock, eider })
    document.body.classList.toggle('eider', eider)
    heads = []; wrote = ''; bib = null
    if (!eider) readMacros(text)
    view.setState(EditorState.create({ doc: file.doc, extensions: [EditorState.lineSeparator.of(file.separator), extensions()] }))
    heads = headings()
    view.contentDOM.blur() // a newly opened file is for reading first
    view.scrollDOM.scrollTop = 0
    if (line) goto(line)
    if (!eider && /^\s*\[(\[_?)?toc/im.test(text)) view.dispatch({ effects: redraw.of(null) })
    sendOutline()
    readBib()
  },
  answer,
  /** look: { font, size, width, css, plugins, vim, lines, number } */
  async settings(look) {
    style(look)
    if (look.vim && !vim) {
      const m = await import('@replit/codemirror-vim')
      vim = m.vim({ status: true })
      m.Vim.defineEx('write', 'w', () => post({ type: 'save' }))
      m.Vim.defineEx('quit', 'q', () => post({ type: 'close' }))
    }
    const changed = ['vim', 'lines', 'number'].filter(k => !!look[k] !== on[k])
    for (const k of changed) on[k] = !!look[k]
    if (changed.length) configure(...changed.filter(k => slots[k]))
    if (changed.includes('number')) sendOutline()
    const had = own.length + fences.size
    await plugins(look.plugins, {
      state: CMState, view: CMView, editor: () => view,
      extension: e => own.push(e), fence: (name, draw) => fences.set(name, draw),
      command: (title, run) => { commands[`plugin:${title}`] = run; post({ type: 'command', title }) },
    })
    if (own.length + fences.size !== had) view.dispatch({ effects: [extra.reconfigure(own.slice()), redraw.of(null)] })
  },
  set(name, value) { on[name] = value; configure(name === 'source' ? 'render' : name) },
  /** Marks what differs from an earlier version; returns how many places. null ends it. */
  compare(text) {
    on.compare = text
    configure('compare', 'render')
    const n = getChunks(view.state)?.chunks.length ?? 0
    if (n) goToNextChunk(view)
    return n
  },
  /** A file shown inside this page changed. */
  changed(paths) { for (const el of document.querySelectorAll('[data-embed]')) if (paths.includes(el.dataset.embed) && !el.querySelector('.cm-editor')) el.redraw() },
  insert(text) { insertInline(view, text) },
  rich() {
    const s = view.state.selection.main
    if (on.eider) { // whole blocks: a piece of one is not a document
      asMarkdown(view.state.doc.toString())
      const d = view.state.field(parsed), at = n => view.state.doc.line(n)
      return document.createElement('div').appendChild(fill(document.createElement('div'), toHTML(printed(s.empty ? d : { ...d, head: {}, blocks: d.blocks.filter(b => at(b.line).from <= s.to && at(b.end).to >= s.from) }), { front: false }), dir)).innerHTML
    }
    return document.createElement('div').appendChild(fill(document.createElement('div'), toHTML(s.empty ? view.state.sliceDoc() : view.state.sliceDoc(s.from, s.to), { front: false, bib }), dir)).innerHTML
  },
  /** New text for the heading on a line, and for every link to it in this document. */
  renameHeading(line, next) {
    const l = view.state.doc.line(line), old = heads.find(h => h.line === line), changes = []
    if (!old) return
    const m = (on.eider ? /^(@section\s+)(.*?)(\s*)$/ : /^( {0,3}#{1,6}\s+)(.*?)(\s*#*\s*)$/).exec(l.text)
    changes.push(m ? { from: l.from + m[1].length, to: l.from + m[1].length + m[2].length, insert: next } : { from: l.from, to: l.to, insert: next })
    if (!on.eider) for (const x of view.state.doc.toString().matchAll(/\]\(#([^)\s]+)\)|\[\[#([^\]|]+)/g)) {
      const to = x[1] ?? x[2]
      if (slug(decodeURIComponent(to)) === slug(old.text)) changes.push({ from: x.index + x[0].indexOf(to), to: x.index + x[0].indexOf(to) + to.length, insert: x[1] ? slug(next) : next })
    }
    view.dispatch({ changes, userEvent: 'input' })
  },
  /** The file changed on disk: apply only what differs, so scroll position, cursor and undo survive. */
  reload(text) {
    const next = open(text)
    if (next.separator !== file.separator) return eider.load({ text, dir, eider: on.eider, me })
    const change = diff(view.state.sliceDoc(), next.doc, file.separator)
    file = next
    if (change) view.dispatch({
      changes: { ...change, insert: view.state.toText(change.insert) },
      annotations: [External.of(true), Transaction.addToHistory.of(false)],
    })
  },
  text: () => file.bom + view.state.sliceDoc(),
  goto(at) {
    if (typeof at === 'number') return goto(at)
    const want = at.replace(/^#/, ''), named = on.eider && view.state.field(parsed).blocks.find(b => b.id === want)
    if (named) return goto(named.line)
    if (want.startsWith('^')) return goto(lineOf(new RegExp(`\\s\\^${want.slice(1).replace(/[^\w-]/g, '')}\\s*$`)))
    if (want === 'references') return view.scrollDOM.scrollTo(0, view.scrollDOM.scrollHeight)
    const list = anchors(headings()), last = slug(want.split('#').at(-1))
    goto((list.find(h => h.id === last) ?? list.find(h => slug(h.text) === last))?.line ?? (last && lineOf(new RegExp(`<a id="${last}"></a>`))))
  },
  run(name) {
    const inCell = document.activeElement?.closest('td, th')
    if (/^(undo|redo)$/.test(name) && inCell) return document.execCommand(name)
    if (name.startsWith('table:')) return runTable(name.slice(6))
    if (!inCell && !/^(find|foldAll|unfoldAll|nextChange|prevChange)$/.test(name)) view.focus()
    const here = document.activeElement?.closest('.embed .cm-editor')
    ;(on.eider && mode.commands[name] || commands[name])(here ? EditorView.findFromDOM(here) : view)
  },
  /** A .eider file as Markdown, without what is in the margin. */
  markdown: () => asMarkdown(view.state.doc.toString()),
  async docx(title, clean) { return (await import('./docx.js')).toDocx(await expand(on.eider ? eider.markdown() : eider.text(), target => ask('note', { target })), dir, title, { clean, number: on.number, bib }) },
}
Object.assign(commands, { undo, redo, find: openSearchPanel, foldAll, unfoldAll, fold: v => { toggleFold(v, v.state.selection.main.head); return true }, nextChange: goToNextChunk, prevChange: goToPreviousChunk })
view = new EditorView({ parent: document.body, state: EditorState.create({ extensions: extensions() }) })
window.view = view
post({ type: 'ready' })
