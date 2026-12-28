// The editor for .eider files: the text in the column, what the file knows about it in the margin. The reader is format/eider.mjs.
import { EditorState, StateField, Transaction, Text } from '@codemirror/state'
import { EditorView, Decoration, WidgetType, keymap } from '@codemirror/view'
import { standardKeymap, historyKeymap } from '@codemirror/commands'
import { searchKeymap } from '@codemirror/search'
import { parse, check, declare, me, blockHtml, marginHtml, summary, about, plain, stateOf, today } from '../../format/eider.mjs'
import { fill } from './dom.js'
import { wrapWith } from './commands.js'

/** What the file says, read again after every change. shortcut: the whole file each time, fine up to a few thousand blocks */
export const parsed = StateField.define({ create: s => parse(s.doc.toString()), update: (d, tr) => tr.docChanged ? parse(tr.newDoc.toString()) : d })
export const sections = state => state.field(parsed).blocks.filter(b => b.kind === 'section').map(b => ({ level: +(b.level ?? 1), text: plain(b.spans ?? []), line: b.line }))
export const words = state => state.field(parsed).blocks.map(b => plain(b.spans ?? [])).join('\n')

const PROSE = /^(text|section|item|step|quote)$/, PREFIX = /^@(?:section|item|step|quote) +/, DECLARED = /^@(eider|person|ai|source|value)\b/, KNOWN = /^@(eider|person|ai|source|value|section|item|step|quote|table|code|image)\b/m
const TOKEN = /\\[\\{}|@]|\{(?:(bold|italic|code): |link (\S+): |([a-z0-9][a-z0-9-]*)\})|\}/g
const line = (cls, style) => Decoration.line({ class: cls, attributes: style ? { style } : undefined }), hide = Decoration.replace({})
const T = s => Text.of(s.split('\n'))
const start = l => l.from + (PREFIX.exec(l.text)?.[0].length ?? 0)

/** touched(state, from, to), Box and dir() come from the editor; name() is who is sitting here. */
export function eiderMode({ touched, Box, dir, name }) {
  const who = state => me(state.field(parsed), name())

  // MARK: the margin
  class Margin extends WidgetType {
    constructor(html, state, button) { super(); Object.assign(this, { html, state, button }) }
    eq(o) { return o.html === this.html && o.state === this.state && o.button === this.button }
    ignoreEvent() { return true }
    // a cursor at the start of the paragraph stands before its first letter, not in the margin
    coordsAt(dom) { const r = dom.parentElement.getBoundingClientRect(), h = parseFloat(getComputedStyle(dom.parentElement).lineHeight); return { left: r.left, right: r.left, top: r.top, bottom: r.top + h } }
    toDOM(view) {
      const el = fill(document.createElement('aside'), this.html, dir())
      el.className = this.state
      if (this.button) el.append(Object.assign(document.createElement('button'), {
        textContent: this.button, title: `Writes ${name()} and today’s date into this file`,
        onclick: () => { const { state } = view; view.dispatch({ changes: check(state.doc.toString(), state.doc.lineAt(view.posAtDOM(el)).number, who(state), today()), userEvent: 'input', filter: false }) },
      }))
      // the lines behind the margin
      el.onmousedown = e => {
        if (e.target.closest('a, button')) return
        e.preventDefault(); e.stopPropagation()
        const l = view.state.doc.lineAt(view.posAtDOM(el)), next = l.number < view.state.doc.lines && view.state.doc.line(l.number + 1)
        view.focus()
        view.dispatch({ selection: { anchor: next && /^  /.test(next.text) ? next.to : l.to } })
      }
      return el
    }
  }
  function margin(b, state, doc, id, bad) {
    const checks = b.checked ?? [], mine = checks.find(c => c.who === id)
    const button = state.readOnly || bad.has(b.line) || b.kind === 'section' || mine && !mine.outdated ? '' : checks.some(c => c.outdated) ? 'Check again' : 'Mark as checked'
    return new Margin(marginHtml(b, doc), stateOf(b, doc), button)
  }
  const count = (n, one) => n && `${n} ${one}${n === 1 ? '' : 's'}`
  function head(run, doc) {
    const e = s => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt()};`), of = (...k) => run.filter(p => k.includes(p.kind) && p.name), top = run[0].kind === 'eider'
    const list = [...of('person', 'ai').map(p => [p.kind === 'ai' ? 'AI' : 'Person', p.text]), ...of('source').map(p => ['Source', p.text]), ...of('value').map(p => [p.name, [p.text, about({ ...p, name: '' })].filter(Boolean).join(', ')])]
    const people = of('person').length, what = [people && `${people} ${people === 1 ? 'person' : 'people'}`, count(of('ai').length, 'AI'), count(of('source').length, 'source'), count(of('value').length, 'value')].filter(Boolean).join(', ')
    return (top ? `<h1>${e(doc.head.title ?? 'Untitled')}</h1><p>${doc.head.by ? `Written by ${e(doc.people[doc.head.by]?.text ?? doc.head.by)} unless the margin says otherwise. ` : ''}${e(summary(doc))}</p>` : '')
      + (list.length ? `<details><summary>${what}</summary><table class="props">${list.map(([k, v]) => `<tr><th>${e(k)}</th><td>${e(v)}</td></tr>`).join('')}</table></details>` : '')
  }

  // MARK: drawing
  function inline(l, state, doc, out) {
    const open = [], near = (a, b) => touched(state, a, b), from = start(l)
    for (const m of l.text.slice(from - l.from).matchAll(TOKEN)) {
      const a = from + m.index, b = a + m[0].length
      if (m[0][0] === '\\') { if (!near(a, b)) out.push(hide.range(a, a + 1)) }
      else if (m[3]) { const v = Object.hasOwn(doc.values, m[3]) && doc.values[m[3]]; if (v && !near(a, b)) out.push(Decoration.replace({ widget: new Box(v.text + '\n' + about(v), 'i-value', el => { el.textContent = v.text; el.title = about(v) }) }).range(a, b)) }
      else if (m[0] !== '}') open.push({ a, b, type: m[1] ?? 'link', target: m[2] })
      else {
        const o = open.pop()
        if (!o || a === o.b) continue
        out.push(Decoration.mark({ class: { bold: 'strong', italic: 'em' }[o.type] ?? o.type, attributes: o.target && { 'data-href': o.target } }).range(o.b, a))
        if (!near(o.a, b)) out.push(hide.range(o.a, o.b), hide.range(a, b))
      }
    }
  }
  /** The decorations, and which lines are folded into the margin: { from, to } from the end of a block's text to the end of its last line. */
  function draw(state) {
    const doc = state.field(parsed), text = state.doc, out = [], hidden = [], atoms = [], sel = state.selection.ranges, id = who(state).id
    const bad = new Set(doc.errors.map(e => e.line)), wrong = p => { for (let n = p.line; n <= p.end; n++) if (bad.has(n)) return true; return false }
    const raw = (a, b) => { for (let n = a; n <= b; n++) out.push(line('raw').range(text.line(n).from)) }
    const block = (a, b, widget) => out.push(Decoration.replace({ widget, block: true }).range(text.line(a).from, text.line(b).to))
    let step = 0, run = []
    const flush = () => {
      if (!run.length) return
      const a = run[0].line, b = run.at(-1).end
      if (run.some(wrong) || touched(state, text.line(a).from, text.line(b).to)) raw(a, b)
      else { const html = head(run, doc); block(a, b, new Box(html, 'meta', (el, v) => { fill(el, html, dir()).addEventListener('toggle', () => v.requestMeasure(), true) })) }
      run = []
    }
    for (const p of doc.parts) {
      if (DECLARED.test('@' + p.kind)) { run.push(p); continue }
      flush()
      const first = text.line(p.line), last = text.line(p.end), err = wrong({ line: p.line + 1, end: p.end })
      step = p.kind === 'step' ? step + 1 : 0
      if (!PROSE.test(p.kind)) {
        if (wrong(p) || touched(state, first.from, last.to)) { raw(p.line, p.end); continue }
        const m = margin(p, state, doc, id, bad), html = blockHtml(p, doc)
        block(p.line, p.end, new Box(html + m.html + m.state + m.button, 'own', (el, v) => {
          fill(el, html, dir())
          const table = el.querySelector('table'), wrap = Object.assign(document.createElement('div'), { className: 'table' })
          if (table) { table.replaceWith(wrap); wrap.append(table) }
          for (const i of el.querySelectorAll('img')) i.onload = () => v.requestMeasure()
          el.prepend(m.toDOM(v))
        }))
        continue
      }
      const prefix = start(first), li = p.kind === 'item' || p.kind === 'step'
      out.push(line(`own ${p.kind === 'section' ? `h${1 + +(p.level ?? 1)}` : li ? 'li' : p.kind}`, li ? '--d:1' : '').range(first.from))
      if (!err) out.push(Decoration.widget({ widget: margin(p, state, doc, id, bad), side: -1 }).range(first.from))
      if (prefix > first.from && !(touched(state, first.from, prefix - 1))) {
        const label = p.kind === 'step' ? `${step}.` : '•'
        out.push((li ? Decoration.replace({ widget: new Box(label, 'i-mark', el => { el.textContent = label }) }) : hide).range(first.from, prefix))
      }
      inline(first, state, doc, out)
      if (p.end === p.line) continue
      if (err || touched(state, first.to + 1, last.to) && sel.some(r => r.from > first.to && r.from <= last.to)) // not when a selection only passes over them
        { raw(p.line + 1, p.end); continue }
      out.push(hide.range(first.to, last.to))
      hidden.push({ from: first.to, to: last.to })
      atoms.push(hide.range(first.to, Math.min(last.to + 1, text.length)))
    }
    flush()
    // a mistake is told below its line, once the cursor has left it
    for (const e of doc.errors) {
      const l = text.line(Math.min(e.line, text.lines))
      if (!touched(state, l.from, l.to)) out.push(Decoration.widget({ widget: new Box(e.message, 'mistake', el => { el.textContent = `Line ${e.line}: ${e.message}` }), block: true, side: 1 }).range(l.to))
    }
    let at = 0
    for (const l of text.iterLines()) { if (!l) out.push(line('blank').range(at)); at += l.length + 1 }
    return { deco: Decoration.set(out, true), atoms: Decoration.set(atoms, true), hidden }
  }
  const shown = StateField.define({
    create: draw, update: (v, tr) => tr.docChanged || tr.selection || tr.effects.length ? draw(tr.state) : v,
    provide: f => [EditorView.decorations.from(f, v => v.deco), EditorView.atomicRanges.of(v => v.state.field(f, false)?.atoms ?? Decoration.none)],
  })

  // MARK: typing. The lines behind the margin belong to their paragraph and stay with it, whatever happens to the text.
  /** New text gets its writer when the file names another one for everything. */
  function signed(text, state) {
    const by = state.field(parsed).head.by, id = by && who(state).id
    return !by || by === id || /^[ \t]+\S/m.test(text) ? text : text.replace(/^(?:@(?:item|step) +(?=\S)|[^\s@]).*$/gm, l => `${l}\n  by: ${id}`)
  }
  const guard = EditorState.transactionFilter.of(tr => {
    const state = tr.startState, { doc } = state, { blocks } = state.field(parsed)
    if (!tr.docChanged) {
      const last = state.field(shown).hidden.at(-1), r = tr.newSelection.main
      return tr.isUserEvent('select') && r.empty && last?.to === doc.length && r.head === last.to ? [tr, { selection: { anchor: last.from } }] : tr
    }
    if (!tr.isUserEvent('input') && !tr.isUserEvent('delete')) return tr
    const all = [], by = () => `\n  by: ${who(state).id}`
    tr.changes.iterChanges((from, to, _a, _b, insert) => all.push({ from, to, text: insert.toString() }))
    const c = all[0], a = doc.lineAt(c.from), prose = n => blocks.find(b => PROSE.test(b.kind) && b.line === n), Z = prose(a.number)
    if (all.length > 1) return tr
    const send = (changes, anchor) => {
      const set = state.changes(changes.map(x => ({ ...x, insert: T(x.insert) }))), p = who(state), text = changes.map(x => x.insert).join('\n')
      const d = p.fresh && text.includes(`\n  by: ${p.id}`) && declare(state.field(parsed), doc.toString(), p)
      return [{ changes: set, selection: { anchor }, userEvent: tr.annotation(Transaction.userEvent), scrollIntoView: true }, ...(d ? [{ changes: { from: set.mapPos(d.from), insert: T(d.insert) }, sequential: true }] : [])]
    }
    // the first letters on an empty line or in a new item, or paragraphs pasted there
    const fresh = /^(@(?:item|step) +)?\s*$/.exec(a.text), mark = fresh?.[1] ?? ''
    if (fresh && c.from >= a.from + mark.length && c.to <= a.to && c.text.trim() && !blocks.some(b => b.line <= a.number && b.end > a.number)) {
      const text = signed(mark + c.text, state)
      return text === mark + c.text && a.length === mark.length ? tr : send([{ from: a.from, to: a.to, insert: text }], a.from + text.length - (text.endsWith(by()) ? by().length : 0))
    }
    if (!Z) return tr
    const end = doc.line(Z.end).to, b = doc.lineAt(c.to), A = b.number !== a.number && prose(b.number), cut = c.text.indexOf('\n')
    if (b.number === a.number) {
      const tail = doc.sliceString(c.to, a.to), more = tail.trim(), text = a.text.slice(0, c.from - a.from) + c.text + tail
      if (cut >= 0 && !(c.from <= start(a) && more)) { // Enter, or several pasted lines: what follows the first one goes below the block's own lines
        const rest = more ? c.text.slice(cut) + tail + (Z.by ? `\n  by: ${Z.by}` : '') : signed(c.text.slice(cut), state)
        return send([{ from: c.from, to: a.to, insert: c.text.slice(0, cut) }, { from: end, insert: rest }], end - (a.to - c.from) + (more ? c.text.length : cut + rest.length - (rest.endsWith(by()) ? by().length : 0)))
      }
      if (end > a.to && !text.trim()) return send([{ from: a.from, to: end, insert: '' }], a.from) // no text left, so nothing for its lines to describe
      return cut < 0 && /^\s+\S/.test(text) ? send([{ from: a.from, to: a.to, insert: text.trimStart() }], a.from) : tr
    }
    // a deletion that starts in one paragraph and ends in another: the first keeps its lines and gets the sources and notes of the second
    if (c.from <= start(a) || c.to <= end || !A && b.length) return tr
    if (cut >= 0 || !A) return send([{ from: c.from, to: a.to, insert: cut < 0 ? c.text : c.text.slice(0, cut) }, { from: end, to: c.to, insert: cut < 0 ? '' : c.text.slice(cut) }], c.from + c.text.length + (cut < 0 ? 0 : end - a.to))
    const tail = doc.sliceString(Math.max(c.to, start(b)), b.to), extra = tail.trim() ? ['from', 'checked', 'note', 'suggest'].flatMap(k => (A[k] ?? []).map(x => '\n' + doc.line(x.line).text)).join('') : ''
    return send([{ from: c.from, to: a.to, insert: c.text + tail }, { from: end, to: doc.line(A.end).to, insert: extra }], c.from + c.text.length)
  })
  const say = (v, spec) => { v.dispatch({ scrollIntoView: true, ...spec }); return true }
  const enter = v => {
    const { state } = v, r = state.selection.main, l = state.doc.lineAt(r.from), mark = /^@(item|step) +/.exec(l.text)?.[0], at = start(l)
    if (/^\s+$/.test(l.text)) return say(v, { changes: { from: l.from, to: l.to, insert: T('\n') }, selection: { anchor: l.from + 1 }, userEvent: 'input' }) // out of a block's lines
    if (mark && r.empty && l.length === mark.length) return say(v, { changes: { from: l.from, to: l.to }, selection: { anchor: l.from }, userEvent: 'input' }) // out of the list
    if (r.empty && r.from === at && l.to > at && !/^\s/.test(l.text)) return say(v, { changes: { from: l.from, insert: T('\n') }, userEvent: 'input' }) // at the start: room above
    const text = /^  \|/.test(l.text) ? '\n  | ' : /^\s/.test(l.text) ? '\n  ' : mark && r.from > at ? '\n' + mark : !l.length || DECLARED.test(l.text) ? '\n' : '\n\n'
    return say(v, { changes: { from: r.from, to: r.to, insert: T(text) }, selection: { anchor: r.from + text.length }, userEvent: 'input' })
  }
  const back = v => {
    const { state } = v, r = state.selection.main, l = state.doc.lineAt(r.head), { parts, blocks } = state.field(parsed), b = blocks.find(b => b.line === l.number), Z = parts[parts.indexOf(b) - 1]
    if (!r.empty || !b || !PROSE.test(b.kind) || r.head !== start(l)) return false
    if (r.head > l.from) return say(v, { changes: [{ from: l.from, to: r.head }, ...(b.level ? lineOf(state, b, /^  level:/) : [])], userEvent: 'delete.backward', filter: false }) // the marker first
    if (!Z || l.number === 1) return false
    return PROSE.test(Z.kind) ? join(v, state.doc.line(Z.line).to, l.from) : true
  }
  const lineOf = (state, b, re) => { for (let n = b.line + 1; n <= b.end; n++) { const l = state.doc.line(n); if (re.test(l.text)) return [{ from: l.from - 1, to: l.to }] } return [] }
  const join = (v, from, to) => say(v, { changes: { from, to }, selection: { anchor: from }, userEvent: 'delete' })
  const ahead = v => {
    const { state } = v, r = state.selection.main, l = state.doc.lineAt(r.head), { parts, blocks } = state.field(parsed), b = blocks.find(b => b.line === l.number), A = b && parts[parts.indexOf(b) + 1]
    if (!r.empty || !b || !PROSE.test(b.kind) || r.head !== l.to) return false
    return A && PROSE.test(A.kind) ? join(v, l.to, start(state.doc.line(A.line))) : true
  }

  // MARK: copying. Other programs get the text a reader sees, never the lines behind the margin.
  const SOURCE = 'application/x-eider'
  let last = null
  function readable(slice, doc) {
    let code = false
    return slice.split('\n').filter(l => !DECLARED.test(l) && !/^  [a-z ]+:/.test(l)).map(l => {
      if (!/^\s/.test(l)) code = /^@code\b/.test(l)
      const t = l.replace(/^  \| ?/, '').replace(/^@[a-z]+ ?/, '')
      return code ? t : t.replace(TOKEN, (m, _t, _l, v) => m[0] === '\\' ? m[1] : v && Object.hasOwn(doc.values, v) ? doc.values[v].text : '')
    }).join('\n')
  }
  function copy(e, v) {
    const { state } = v, r = state.selection.main
    if (r.empty) return false
    // a whole paragraph takes its lines along, so moving it keeps its record
    const a = state.doc.lineAt(r.from), b = state.doc.lineAt(r.to), from = r.from === start(a) && r.to >= a.to ? a.from : r.from
    last = { source: state.doc.sliceString(from, from <= b.from ? state.field(shown).hidden.find(h => h.from === r.to)?.to ?? r.to : r.to) }
    last.text = readable(last.source, state.field(parsed))
    e.clipboardData.setData('text/plain', last.text)
    e.clipboardData.setData(SOURCE, last.source)
    e.preventDefault()
    return true
  }
  const clip = EditorView.domEventHandlers({
    copy,
    cut(e, v) { const done = copy(e, v); if (done && !v.state.readOnly) v.dispatch(v.state.replaceSelection(''), { userEvent: 'delete.cut', scrollIntoView: true }); return done },
    paste(e, v) {
      const { state } = v, r = state.selection.main, l = state.doc.lineAt(r.from), text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n'), own = e.clipboardData.getData(SOURCE) || (last?.text === text ? last.source : '')
      if (state.readOnly || !text && !own) return false
      const { blocks } = state.field(parsed), ids = new Set(blocks.map(b => b.id)), first = r.from === l.from, row = /^  \|/.test(l.text) && blocks.findLast(b => b.line < l.number)
      const words = row?.kind === 'code' ? text : text.replace(/[\\{}]/g, '\\$&').replace(/\n+$/, '')
      const insert = own ? own.replace(/\n  id: (\S+)/g, (m, id) => ids.has(id) ? '' : m) // a copy is a new block
        : row ? words.replace(/\n/g, '\n  | ') : /^\s/.test(l.text) ? words.replace(/\s*\n\s*/g, ' ') : KNOWN.test(text) ? text
        : words.replace(/\n[ \t]+/g, '\n').replace(first ? /^@/gm : /(?<=\n)@/g, '\\@')
      v.dispatch(state.replaceSelection(T(insert)), { userEvent: 'input.paste', scrollIntoView: true })
      e.preventDefault()
      return true
    },
  })
  const bold = wrapWith('{bold: ', '}'), italic = wrapWith('{italic: ', '}'), code = wrapWith('{code: ', '}')
  return {
    commands: { bold, italic, code },
    keys: keymap.of([{ key: 'Mod-b', run: bold }, { key: 'Mod-i', run: italic }, { key: 'Mod-e', run: code }, ...historyKeymap, ...searchKeymap, ...standardKeymap]),
    rendering: [shown, guard, clip, keymap.of([{ key: 'Enter', run: enter, shift: enter }, ...['', 'Alt-', 'Mod-'].flatMap(m => [{ key: `${m}Backspace`, run: back }, { key: `${m}Delete`, run: ahead }])])],
  }
}
