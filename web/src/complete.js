// What to offer while you type: notes after [[ or ](, headings after #, tags, literature after @, emoji.
import { languages } from '@codemirror/language-data'
import { syntaxTree } from '@codemirror/language'
import EMOJI from 'markdown-it-emoji/lib/data/full.mjs'
import { ask, loadBib } from './dom.js'
import { outline, slug } from './md.js'
import { plain } from './cite.js'

const inCode = cx => { let n = syntaxTree(cx.state).resolveInner(cx.pos, -1); while (n) { if (/Code|Math|FrontMatter/.test(n.name)) return true; n = n.parent } return false }
const fits = (q, ...texts) => { const t = texts.join(' ').toLowerCase(); return q.toLowerCase().split(/\s+/).every(w => t.includes(w)) }
/** `doc()` gives the open document's { bib, heads }. */
export const completions = doc => [async cx => {
  let m
  if ((m = cx.matchBefore(/^ {0,3}(```|~~~)\w*$/))) {
    const from = m.from + /[`~]+/.exec(m.text).index + 3
    return { from, options: [...languages.map(l => l.name.toLowerCase()), 'mermaid', 'dot'].map(label => ({ label })) }
  }
  if (inCode(cx)) return null
  // the rest of a closed link goes with what you pick
  const until = close => cx.state.sliceDoc(cx.pos, cx.pos + close.length) === close ? cx.pos + close.length : cx.pos
  const pick = (text, close) => (view, _, from) => view.dispatch({ changes: { from, to: until(close), insert: text }, selection: { anchor: from + text.length }, userEvent: 'input.complete' })
  if ((m = cx.matchBefore(/\[\[[^\[\]\n|]*#[^\[\]\n|]*$/))) {
    const [name, want] = m.text.slice(2).split('#'), note = name ? await ask('note', { target: name }) : null
    const list = name ? (note ? outline(note.text.split('\n')) : []) : doc().heads
    return { from: m.from, filter: false, options: list.filter(h => fits(want, h.text)).slice(0, 60).map(h => ({ label: h.text, detail: '#'.repeat(h.level), apply: pick(`[[${name}#${h.text}]]`, ']]') })) }
  }
  if ((m = cx.matchBefore(/\[\[[^\[\]\n|]*$/))) {
    const list = await ask('names', { q: m.text.slice(2) }) ?? []
    return { from: m.from, filter: false, options: list.map(f => ({ label: f.label, detail: f.detail, apply: pick(cx.state.sliceDoc(m.from - 1, m.from) === '!' ? f.wiki : f.insert, ']]') })) }
  }
  if ((m = cx.matchBefore(/\]\([^()\s]*$/)) && !/^\]\((\w+:|#)/.test(m.text)) {
    const list = await ask('names', { q: decodeURI(m.text.slice(2)) }) ?? []
    return { from: m.from + 2, filter: false, options: list.map(f => ({ label: f.label, detail: f.detail, apply: pick(f.path, '') })) }
  }
  if ((m = cx.matchBefore(/\]\(#[^()\s]*$/))) return { from: m.from + 2, filter: false, options: doc().heads.filter(h => fits(m.text.slice(3), slug(h.text))).map(h => ({ label: h.text, apply: `#${slug(h.text)}` })) }
  if ((m = cx.matchBefore(/(?<=^|\s)#[\p{L}\p{N}_/-]+$/u))) {
    const tags = await ask('tags') ?? []
    return { from: m.from, options: tags.filter(t => `#${t}` !== m.text).map(t => ({ label: `#${t}` })), validFor: /^#[\p{L}\p{N}_/-]*$/u }
  }
  if ((m = cx.matchBefore(/(?<=^|[\s;(\[-])@[\p{L}\p{N}_:.-]*$/u))) {
    const q = m.text.slice(1), out = []
    for (const [key, e] of doc().bib ?? await loadBib(cx.state.sliceDoc()) ?? []) if (fits(q, key, plain(e.author ?? e.editor ?? ''), e.title ?? '')) { out.push({ label: `@${key}`, detail: `${plain(e.author ?? e.editor ?? '').split(/,| and /)[0]} ${e.year ?? e.date ?? ''} · ${plain(e.title ?? '').slice(0, 60)}` }); if (out.length > 60) break }
    return { from: m.from, filter: false, options: out }
  }
  if ((m = cx.matchBefore(/(?<=^|\s):[a-z_+-][a-z\d_+-]+$/))) return { from: m.from, options: Object.entries(EMOJI).map(([k, v]) => ({ label: `:${k}`, detail: v, apply: `:${k}:` })), validFor: /^:[a-z\d_+-]*$/ }
  return null
}]
