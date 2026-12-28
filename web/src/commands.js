// Everything the Format menu does to the text.
import { EditorSelection } from '@codemirror/state'
import { syntaxTree, ensureSyntaxTree } from '@codemirror/language'
import { moveLineUp, moveLineDown } from '@codemirror/commands'
import { CRITIC } from './md.js'

const put = (v, spec) => { v.dispatch({ userEvent: 'input', scrollIntoView: true, ...spec }); return true }
/** Rewrites every selected line. */
const eachLine = f => v => {
  const { state } = v, changes = [], seen = new Set(), all = []
  for (const r of state.selection.ranges) for (let p = r.from; p <= r.to;) { const l = state.doc.lineAt(p); if (!seen.has(l.from)) { seen.add(l.from); all.push(l) } p = l.to + 1 }
  const lines = all.length > 1 ? all.filter(l => l.text.trim()) : all
  lines.forEach((l, i) => {
    const next = f(l.text, i, lines)
    if (next === l.text) return
    // change only the prefix, so the cursor stays in its word
    let b = 0
    while (b < Math.min(l.text.length, next.length) && l.text.at(-1 - b) === next.at(-1 - b)) b++
    changes.push({ from: l.from, to: l.to - b, insert: next.slice(0, next.length - b) })
  })
  return changes.length ? put(v, { changes }) : true
}
export const wrapWith = (a, b = a) => v => {
  const td = document.activeElement?.closest('td, th')
  if (td) { document.execCommand('insertText', false, a + getSelection().toString() + b); return true }
  v.dispatch(v.state.changeByRange(r => {
    const n = a.length, on = v.state.sliceDoc(r.from - n, r.from) === a && v.state.sliceDoc(r.to, r.to + b.length) === b
    const changes = on ? [{ from: r.from - n, to: r.from }, { from: r.to, to: r.to + b.length }] : [{ from: r.from, insert: a }, { from: r.to, insert: b }]
    const by = on ? -n : n
    return { changes, range: EditorSelection.range(r.anchor + by, r.head + by) }
  }), { userEvent: 'input', scrollIntoView: true })
  return true
}
const PREFIX = /^(\s*)(?:[-*+] \[[ xX/-]\] |[-*+] |\d+[.)] |>\s?|#{1,6} )?/
const heading = n => eachLine(t => t.match(/^#{1,6} /)?.[0].length === n + 1 ? t.slice(n + 1) : `${'#'.repeat(n)}${n ? ' ' : ''}${t.replace(/^\s*#{1,6}\s+/, '')}`)
const list = (mark, is) => eachLine((t, i, all) => all.every(l => is.test(l.text)) ? t.replace(PREFIX, '$1') : t.replace(PREFIX, `$1${mark(i)}`))
const shift = by => eachLine(t => { const m = /^(#{1,6}) /.exec(t); return m ? '#'.repeat(Math.min(6, Math.max(1, m[1].length + by))) + t.slice(m[1].length) : t })

/** Inserts a block on its own, with a blank line around it. ‸ marks the cursor. */
export const insertBlock = text => v => {
  const { state } = v, l = state.doc.lineAt(state.selection.main.head), empty = !l.text.trim()
  const gap = n => n < 1 || n > state.doc.lines || !state.doc.line(n).text.trim()
  const lead = empty ? (gap(l.number - 1) ? '' : '\n') : '\n\n', tail = gap(l.number + 1) ? '\n' : '\n\n', at = empty ? l.from : l.to
  const full = lead + text + (l.number === state.doc.lines ? '\n' : tail.slice(1)), cur = full.indexOf('‸'), clean = cur < 0 ? full : full.slice(0, cur) + full.slice(cur + 1)
  return put(v, { changes: { from: at, to: empty ? l.to : at, insert: state.toText(clean) }, selection: { anchor: at + (cur < 0 ? clean.length : cur) } })
}
export function insertInline(v, text) { return put(v, v.state.replaceSelection(v.state.toText(text))) }

export function link(v) {
  const { from, to } = v.state.selection.main, s = v.state.sliceDoc(from, to), web = /^(https?:\/\/|www\.)\S+$/.test(s)
  return put(v, { changes: { from, to, insert: web ? `[](${s})` : `[${s}]()` }, selection: { anchor: web || !s ? from + 1 : to + 3 } })
}
function footnote(v) {
  const text = v.state.doc.toString()
  let n = 1
  while (text.includes(`[^${n}]`)) n++
  const at = v.state.selection.main.to, end = v.state.doc.length, tail = (/\n\s*$/.test(text) ? '' : '\n') + (/\[\^[^\]]+\]:.*\s*$/.test(text) ? '' : '\n') + `[^${n}]: `
  return put(v, { changes: [{ from: at, insert: `[^${n}]` }, { from: end, insert: v.state.toText(tail) }], selection: { anchor: end + `[^${n}]`.length + tail.length } })
}

// MARK: list items and blocks move with everything that belongs to them

const itemAt = state => { let n = syntaxTree(state).resolveInner(state.doc.lineAt(state.selection.main.head).to, -1); while (n && n.name !== 'ListItem') n = n.parent; return n }
const span = (state, n) => ({ from: state.doc.lineAt(n.from).from, to: state.doc.lineAt(n.to).to })
const move = up => v => {
  const { state } = v, pos = state.selection.main.head
  let n = itemAt(state)
  if (!n) { n = syntaxTree(state).resolveInner(state.doc.lineAt(pos).to, -1); while (n.parent && n.parent.name !== 'Document') n = n.parent }
  if (!n.parent || /Code/.test(n.name)) return (up ? moveLineUp : moveLineDown)(v)
  const o = up ? n.prevSibling : n.nextSibling
  if (!o || n.name === 'ListItem' && o.name !== 'ListItem') return true
  const [a, b] = [span(state, up ? o : n), span(state, up ? n : o)]
  let A = state.sliceDoc(a.from, a.to), B = state.sliceDoc(b.from, b.to)
  if (n.name === 'ListItem' && n.parent.name === 'OrderedList') { // the numbers stay in order, the text moves
    const re = /^(\s*)(\d+)/, x = re.exec(A)[2], y = re.exec(B)[2]
    A = A.replace(re, `$1${y}`); B = B.replace(re, `$1${x}`)
  }
  const mid = state.sliceDoc(a.to, b.from), mine = up ? b : a, len = s => state.toText(s).length
  return put(v, { changes: { from: a.from, to: b.to, insert: state.toText(B + mid + A) }, selection: { anchor: Math.min(pos - mine.from, len(up ? B : A)) + (up ? a.from : a.from + len(B) + len(mid)) } })
}
const indent = out => v => {
  const { state } = v, n = itemAt(state)
  if (!n || state.selection.ranges.length > 1) return false
  const col = x => { const l = state.doc.lineAt(x.from); return x.from - l.from }
  const outer = n.parent.parent?.name === 'ListItem' ? n.parent.parent : null, before = n.prevSibling
  if (out ? !outer : !before) return true
  const text = m => state.sliceDoc(m.getChild('ListMark').from, state.doc.lineAt(m.from).to)
  const by = out ? col(outer) - col(n) : col(before) + /^\S+\s+/.exec(text(before) + ' ')[0].length - col(n)
  if (!by) return true
  const { from, to } = span(state, n), changes = []
  for (let p = from; p <= to;) {
    const l = state.doc.lineAt(p), lead = /^\s*/.exec(l.text)[0].length
    if (l.text.trim()) changes.push(by > 0 ? { from: l.from, insert: ' '.repeat(by) } : { from: l.from, to: l.from + Math.min(lead, -by) })
    p = l.to + 1
  }
  return put(v, { changes })
}

// MARK: comments and suggestions (CriticMarkup)

export function settle(src, yes) {
  const [, add, del, old, neu, mark] = CRITIC.exec(src)
  return add != null ? (yes ? add : '') : del != null ? (yes ? '' : del) : old != null ? (yes ? neu : old) : mark ?? ''
}
/** Accepts or rejects the suggestion at the cursor, those in the selection, or all of them. Comments go with "all". */
const review = (yes, all) => v => {
  const { state } = v, sel = state.selection.main, changes = []
  ensureSyntaxTree(state, state.doc.length, 5000)?.iterate({ enter(n) {
    if (n.name !== 'Critic' || !all && !(n.from <= sel.to && n.to >= sel.from)) return
    changes.push({ from: n.from, to: n.to, insert: settle(state.sliceDoc(n.from, n.to), yes) })
  } })
  return changes.length ? put(v, { changes }) : true
}
function comment(v) {
  const { from, to } = v.state.selection.main, s = v.state.sliceDoc(from, to)
  const a = s ? `{==${s}==}{>>` : '{>>'
  return put(v, { changes: { from, to, insert: v.state.toText(a + '<<}') }, selection: { anchor: from + a.length } })
}
const suggest = v => {
  const { from, to } = v.state.selection.main, s = v.state.sliceDoc(from, to)
  return s ? put(v, { changes: { from, to, insert: `{~~${s}~>~~}` }, selection: { anchor: to + 5 } }) : put(v, { changes: { from, insert: '{++++}' }, selection: { anchor: from + 3 } })
}

export const commands = {
  bold: wrapWith('**'), italic: wrapWith('_'), code: wrapWith('`'), strike: wrapWith('~~'), highlight: wrapWith('=='), note: wrapWith('%%'), math: wrapWith('$'),
  h0: heading(0), h1: heading(1), h2: heading(2), h3: heading(3), h4: heading(4), h5: heading(5), h6: heading(6), promote: shift(-1), demote: shift(1),
  bullets: list(() => '- ', /^\s*[-*+] (?!\[)/), numbered: list(i => `${i + 1}. `, /^\s*\d+[.)] /), tasks: list(() => '- [ ] ', /^\s*[-*+] \[/), quote: list(() => '> ', /^\s*>/),
  link, footnote, table: insertBlock('| Column 1 | Column 2 |\n| -------- | -------- |\n|          |          |'), fence: insertBlock('```\n‸\n```'), formula: insertBlock('$$\n‸\n$$'), rule: insertBlock('---'), pagebreak: insertBlock('\\newpage'), toc: insertBlock('[TOC]'),
  up: move(true), down: move(false), indent: indent(false), outdent: indent(true),
  comment, suggest, accept: review(true), reject: review(false), acceptAll: review(true, true), rejectAll: review(false, true),
}
