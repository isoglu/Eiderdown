// The Markdown dialect, once: the regexes here drive both the live editor (Lezer) and the static renderer (markdown-it).
import MarkdownIt from 'markdown-it'
import footnote from 'markdown-it-footnote'
import deflist from 'markdown-it-deflist'
import EMOJI from 'markdown-it-emoji/lib/data/full.mjs'
import katex from 'katex'
import 'katex/contrib/mhchem'
import { cite, references, KEYS } from './cite.js'
import { slug } from '../../format/eider.mjs'

export const FRONT = /^---[ \t]*\r?\n(?=[^\s:#-][^\n]*:|#)[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?=\r?\n|$)/
// a blank line ends the search, so a stray $$ cannot swallow the rest of the file
export const MATH_BLOCK = /^\$\$(?:(?!\n[ \t]*\r?\n)[\s\S])+?\$\$[ \t]*(?=\r?\n|$)/
// Pandoc's rule: no space inside the dollars, no digit after them, so "$5 and $10" stays text
export const MATH_INLINE = /^\$\$((?:\\.|[^\\$])+?)\$\$|^\$(?![\s$])((?:\\[^\n]|[^\\$\n])+)(?<!\s)\$(?!\d)/
export const WIKI = /^(!?)\[\[([^\[\]|\n\\]+)(?:\\?\|([^\[\]\n]+))?\]\]/
export const CALLOUT = /^\[!(\w+)\][+-]?[ \t]*(.*)/

export const HIGHLIGHT = /^==(?=[^\s=])((?:[^=\n]|=(?!=))*[^\s=])==(?!=)/
/** CriticMarkup: {++added++} {--removed--} {~~old~>new~~} {==marked==} {>>comment<<} */
export const CRITIC = /^\{(?:\+\+([^\n]+?)\+\+|--([^\n]+?)--|~~([^\n]*?)~>([^\n]*?)~~|==([^\n]+?)==|>>([^\n]+?)<<)\}/
export const HIDDEN = /^%%[\s\S]*?%%/
// a letter is required, and a colour code is not a tag
export const TAG = /^#(?![\da-f]{3}(?:[\da-f]{3}(?:[\da-f]{2})?)?(?![\p{L}\p{N}_/-]))(?=[\p{N}_/-]*\p{L})[\p{L}\p{N}_/-]+/iu
export const EMO = /^:([a-z\d_+-]+):/
export const CITE = /^\[([^\[\]\n]*@[^\[\]\n]+)\](?![(\[:])/
export const CITE_BARE = /^@([\p{L}\d_](?:[\p{L}\d_:.#$%&+?<>~\/-]*[\p{L}\d_])?)/u
export const BLOCK_ID = /[ \t]\^([\w-]+)[ \t]*$/
export const TOC = /^\[(?:\[_?toc_?\]|toc)\]\s*$/i
export const BREAK = /^(?:\\(?:newpage|pagebreak)|<!--\s*page-?break\s*-->|<div\s+style="(?:page-break-after:\s*always|break-after:\s*page);?"\s*>\s*<\/div>)\s*$/i
export const DEF = /^:[ \t]+\S/
/** A term is one short line; a wrapped sentence that happens to continue with a colon is not one. */
export const isTerm = s => s.length <= 60 && !/^\s*(?:[-*+>|#:]|\d+[.)]\s|$)/.test(s)
export const emoji = name => Object.hasOwn(EMOJI, name) ? EMOJI[name] : null
/** "alt|300" or "alt|300x200": the width an image is shown at. */
export const sized = alt => { const m = /^(.*?)\|?(?<=^|\|)(\d{2,4})(?:x\d+)?$/.exec(alt); return m ? { alt: m[1], width: +m[2] } : { alt, width: null } }

export const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
export { slug }
/** An invisible place to link to. */
export const ANCHOR = /<a id="([^"<>]+)"><\/a>/
// \newcommand in one formula holds for the whole document. Taken out by hand: KaTeX refuses to define a name twice.
let macros = {}
const COMMAND = /\\(?:re|provide)?newcommand\*?\s*\{?(\\[a-zA-Z]+)\}?\s*(?:\[\d\])?\s*\{((?:[^{}]|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*)\}/g
const define = src => src.includes('newcommand') ? src.replace(COMMAND, (_, name, body) => { macros[name] = body; return '' }) : src
export const math = (src, displayMode) => (src = define(src)).trim() ? katex.renderToString(src, { displayMode, throwOnError: false, strict: false, macros: { ...macros } }) : ''
/** The editor draws formulas in any order, so definitions are read ahead. */
export const readMacros = text => { macros = {}; define(text) }
/** Heading numbers 1, 1.1, …; a single level-1 heading is the title and stays without one. */
export function numbers(levels) {
  const top = levels.filter(l => l === 1).length === 1 ? 2 : Math.min(...levels), n = []
  return levels.map(l => {
    if (l < top) return ''
    n.length = l - top + 1
    for (let i = 0; i < n.length; i++) n[i] ??= 0
    n[l - top]++
    return n.join('.')
  })
}

const plain = v => v.replace(/^[|>][+-]?$/, '').replace(/^\[(.*)\]$/, '$1').replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, (_, s) => s.replace(/''/g, "'"))
/** Front matter as [key, value] rows. Display only: the file's own text is never rebuilt from this. */
export function props(raw) {
  const rows = []
  for (const l of raw.split(/\r?\n/).slice(1, -1)) {
    const m = /^("[^"]+"|[^\s#:-][^:]*):(?:\s+(.*))?$/.exec(l)
    if (m) rows.push([m[1].replace(/"/g, ''), plain(m[2] ?? '')])
    else if (rows.length && l.trim()) {
      const last = rows.at(-1), v = l.trim(), item = v.startsWith('- ')
      last[1] += (last[1] ? (item ? ', ' : ' ') : '') + (item ? plain(v.slice(2)) : v)
    }
  }
  return rows
}
const propsTable = rows => `<table class="props"><tbody>${rows.map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>`
/** Long front matter folds, so the document itself starts on the first screen. */
export function propsHTML(raw) {
  const rows = props(raw), n = rows.length > 5 ? 3 : rows.length
  return `<div class="front">${propsTable(rows.slice(0, n))}${n < rows.length ? `<details><summary>${rows.length - n} more properties</summary>${propsTable(rows.slice(n))}</details>` : ''}</div>`
}

const md = new MarkdownIt({ html: true, linkify: true }).use(footnote).use(deflist)
const dl = md.block.ruler.__rules__.find(r => r.name === 'deflist').fn
md.block.ruler.at('deflist', (s, start, end, silent) => {
  const line = n => s.src.slice(s.bMarks[n] + s.tShift[n], s.eMarks[n])
  return silent ? dl(s, start, end, silent) : isTerm(line(start)) && start + 1 < end && DEF.test(line(start + 1) || (start + 2 < end ? line(start + 2) : '')) && dl(s, start, end, silent)
}, { alt: ['paragraph', 'reference', 'blockquote'] })

md.block.ruler.before('fence', 'math_block', (s, start, _end, silent) => {
  const pos = s.bMarks[start] + s.tShift[start]
  if (!s.src.startsWith('$$', pos)) return false
  const m = MATH_BLOCK.exec(s.src.slice(pos, pos + 20000))
  if (!m) return false
  if (silent) return true
  const t = s.push('math_block', '', 0)
  t.content = m[0].trim().slice(2, -2)
  s.line = start + m[0].split('\n').length
  t.map = [start, s.line]
  return true
}, { alt: ['paragraph', 'blockquote', 'list'] })

md.inline.ruler.before('escape', 'math_inline', (s, silent) => {
  const m = s.src[s.pos] === '$' && MATH_INLINE.exec(s.src.slice(s.pos, s.pos + 2000))
  if (!m) return false
  if (!silent) Object.assign(s.push('math_inline', '', 0), { content: m[1] ?? m[2], meta: { display: m[1] != null } })
  s.pos += m[0].length
  return true
})

md.inline.ruler.before('link', 'wiki', (s, silent) => {
  const m = (s.src[s.pos] === '[' || s.src[s.pos] === '!') && WIKI.exec(s.src.slice(s.pos, s.pos + 1000))
  if (!m) return false
  if (!silent) Object.assign(s.push('wiki', '', 0), { content: m[3] ?? m[2], meta: { target: m[2], embed: !!m[1] } })
  s.pos += m[0].length
  return true
})

/** An inline rule from one of the regexes above. `make` pushes tokens; it returns false to leave the text alone. */
const rule = (name, char, re, make, ok) => md.inline.ruler.before('emphasis', name, (s, silent) => {
  if (s.src[s.pos] !== char || ok && !ok(s)) return false
  const m = re.exec(s.src.slice(s.pos, s.posMax))
  if (!m || make(s, m, silent) === false) return false
  s.pos += m[0].length
  return true
})
/** Content between an open and a close token, with its own Markdown inside. */
const nest = (s, tag, text, cls) => {
  const bare = s.env.clean
  if (bare && tag === 'del') return
  const o = bare ? {} : s.push(`${tag}_open`, tag, 1)
  if (cls && !bare) o.attrSet('class', cls)
  o.meta = { critic: cls }
  const { pos, posMax, src } = s
  Object.assign(s, { src: text, pos: 0, posMax: text.length })
  s.md.inline.tokenize(s)
  Object.assign(s, { src, pos, posMax })
  if (!bare) s.push(`${tag}_close`, tag, -1).meta = { critic: cls }
}
const start = s => s.pos === 0 || /[\s(\[{,;"'„“‘–—-]/.test(s.src[s.pos - 1])
rule('highlight', '=', HIGHLIGHT, (s, m, silent) => { if (!silent) nest(s, 'mark', m[1]) })
rule('critic', '{', CRITIC, (s, m, silent) => {
  if (silent) return
  if (m[1] != null) nest(s, 'ins', m[1], 'critic')
  if (m[2] != null || m[3]) nest(s, 'del', m[2] ?? m[3], 'critic')
  if (m[4]) nest(s, 'ins', m[4], 'critic')
  if (m[5] != null) nest(s, 'mark', m[5], 'critic')
  if (m[6] != null && !s.env.clean) s.push('comment', '', 0).content = m[6].trim()
})
rule('hidden', '%', HIDDEN, () => {})
rule('tag', '#', TAG, (s, m, silent) => { if (!silent) s.push('tag', '', 0).content = m[0] }, start)
rule('emoji', ':', EMO, (s, m, silent) => { const e = emoji(m[1]); if (!e) return false; if (!silent) s.push('text', '', 0).content = e })
rule('cite', '[', CITE, (s, m, silent) => {
  const text = s.env.bib && cite(m[1], s.env.bib, s.env.cited)
  if (!text) return false
  if (!silent) s.push('cite', '', 0).content = text
})
rule('cite_bare', '@', CITE_BARE, (s, m, silent) => {
  const text = s.env.bib?.has(m[1]) && cite(m[0], s.env.bib, s.env.cited, true)
  if (!text) return false
  if (!silent) s.push('cite', '', 0).content = text
}, start)

md.core.ruler.before('inline', 'marks', s => {
  s.env.cited ??= new Set()
  s.tokens.forEach((t, i) => {
    if (t.type === 'html_block' && BREAK.test(t.content.trim())) { t.type = 'pagebreak'; return }
    if (t.type !== 'inline') return
    if (s.tokens[i - 1]?.type === 'paragraph_open' && (TOC.test(t.content) || BREAK.test(t.content))) {
      s.tokens[i - 1].type = TOC.test(t.content) ? 'toc' : 'pagebreak'
      s.tokens[i - 1].hidden = false
      s.tokens[i - 1].nesting = 0
      t.children = []; t.content = ''; s.tokens[i + 1].hidden = true; t.dead = s.tokens[i + 1].dead = true
      return
    }
    const id = BLOCK_ID.exec(t.content)
    if (id && !/\n/.test(t.content.slice(id.index))) { t.content = t.content.slice(0, id.index); s.tokens[i - 1]?.attrSet?.('id', `^${id[1]}`) }
  })
  s.tokens = s.tokens.filter(t => !t.dead)
})
md.core.ruler.before('inline', 'callout', s => {
  s.tokens.forEach((t, i) => {
    const text = s.tokens[i + 2]
    if (t.type !== 'blockquote_open' || text?.type !== 'inline') return
    const m = CALLOUT.exec(text.content)
    if (!m) return
    if (s.env.clean && /^todo$/i.test(m[1])) { for (let j = i; ; j++) { s.tokens[j].dead = true; if (s.tokens[j].type === 'blockquote_close' && s.tokens[j].level === t.level) break } return }
    t.attrJoin('class', `callout callout-${m[1].toLowerCase()}`)
    text.content = `**${m[2] || m[1][0].toUpperCase() + m[1].slice(1).toLowerCase()}**` + text.content.slice(m[0].length).replace(/^\n/, '  \n')
  })
  s.tokens = s.tokens.filter(t => !t.dead)
})

md.core.ruler.push('tasks_and_anchors', s => {
  const used = new Map()
  s.tokens.forEach((t, i) => {
    if (t.type === 'heading_open') {
      const id = slug(s.tokens[i + 1].children.map(c => c.content).join('')), n = used.get(id) ?? 0
      used.set(id, n + 1)
      t.attrSet('id', n ? `${id}-${n}` : id)
    }
    const text = s.tokens[i + 2]?.children?.[0], m = /^\[([ xX/-])\]\s/.exec(text?.content ?? '')
    const cell = t.type === 'td_open' && s.tokens[i + 1].children[0], box = cell?.type === 'text' && /^\[([ xX])\](?=\s|$)/.exec(cell.content)
    if (box) { cell.content = cell.content.slice(3); s.tokens[i + 1].children.unshift(Object.assign(new s.Token('task', '', 0), { meta: { done: box[1] !== ' ' } })) }
    if (t.type !== 'list_item_open' || text?.type !== 'text' || !m) return
    t.attrJoin('class', 'task')
    text.content = text.content.slice(m[0].length)
    s.tokens[i + 2].children.unshift(Object.assign(new s.Token('task', '', 0), { meta: { done: /x/i.test(m[1]), part: /[/-]/.test(m[1]) } }))
  })
})

const R = md.renderer.rules
R.math_block = (t, i) => `<div class="math">${math(t[i].content, true)}</div>\n`
R.math_inline = (t, i) => math(t[i].content, t[i].meta.display)
R.task = (t, i) => `<input type="checkbox" disabled${t[i].meta.done ? ' checked' : ''}${t[i].meta.part ? ' class="part"' : ''}> `
export const isImage = f => /\.(png|jpe?g|gif|svg|webp|heic|avif)$/i.test(f)
R.wiki = (t, i) => {
  const { target, embed } = t[i].meta, { width } = sized(t[i].content)
  return embed && isImage(target) ? `<img src="${esc(encodeURI(target))}" alt=""${width ? ` width="${width}"` : ''}>`
    : `<a class="wiki" href="#" data-wiki="${esc(target)}">${esc(t[i].content)}</a>`
}
const image = R.image
R.image = (t, i, o, env, self) => {
  const { alt, width } = sized(t[i].content)
  if (!width) return image(t, i, o, env, self)
  t[i].attrSet('width', String(width))
  return `<img${self.renderAttrs({ attrs: [...t[i].attrs.filter(a => a[0] !== 'alt'), ['alt', alt]] })}>`
}
R.comment = (t, i) => `<span class="comment">${esc(t[i].content)}</span>`
R.tag = (t, i) => `<span class="tag">${esc(t[i].content)}</span>`
R.cite = (t, i) => `<span class="cite">${esc(t[i].content)}</span>`
R.pagebreak = () => '<div class="pagebreak"></div>\n'
R.toc = tokens => tocHTML(headingsOf(tokens))
export const headingsOf = tokens => tokens.flatMap((t, i) => t.type === 'heading_open' ? [{ level: +t.tag[1], id: t.attrGet('id'), n: t.attrGet('data-n'), text: tokens[i + 1].children.map(c => c.type === 'cite' || !c.type.startsWith('html') ? c.content : '').join('') }] : [])
export function tocHTML(items) {
  const top = Math.min(...items.map(h => h.level))
  return `<nav class="toc">${items.map(h => `<a href="#${esc(h.id)}" style="--l:${h.level - top}">${h.n ? `<span class="n">${h.n}</span>` : ''}${esc(h.text)}</a>`).join('')}</nav>\n`
}

export function split(text) {
  text = text.replace(/^\uFEFF/, '')
  const front = FRONT.exec(text)?.[0] ?? ''
  return { front, body: text.slice(front.length) }
}
/** The document as tokens. env: { bib, number } */
export function tokens(text, env = {}) {
  const list = md.parse(split(text).body, env)
  if (env.number) {
    const heads = list.filter(t => t.type === 'heading_open'), n = numbers(heads.map(t => +t.tag[1]))
    heads.forEach((t, i) => n[i] && t.attrSet('data-n', n[i]))
  }
  return list
}
/** Whole document to HTML. NOT sanitised: only dom.js may put this on a page. */
export function toHTML(text, { front = true, ...env } = {}) {
  readMacros('')
  const p = split(text), body = md.renderer.render(tokens(text, env), md.options, env), refs = env.cited?.size ? references(env.cited, env.bib) : []
  return (front && p.front ? propsHTML(p.front) : '') + body + (refs.length ? `<section class="refs"><h2 id="references">${refTitle(p.front)}</h2>${refs.map(r => `<p>${r}</p>`).join('')}</section>` : '')
}
export const refTitle = front => esc(props(front || '-\n-').find(([k]) => k === 'reference-section-title')?.[1] ?? (/^lang:\s*["']?de/m.test(front) ? 'Literatur' : 'References'))
export const inlineHTML = (text, env = {}) => md.renderInline(text, env)
export const blockHTML = (text, env = {}) => md.render(text, env)
export { KEYS }

const bare = s => s.replace(/\[\^[^\]\s]+\]/g, '').replace(/!?\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`]|==|(?<!\w)_|_(?!\w)/g, '').replace(BLOCK_ID, '').trim()
/** Headings from the raw lines; `skip` lines of front matter do not count. */
export function outline(lines, skip = 0) {
  const items = []
  let n = 0, fence = null, prev = ''
  for (const t of lines) {
    n++
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(t)
    if (f) { if (!fence) fence = f[1]; else if (f[1][0] === fence[0] && f[1].length >= fence.length) fence = null }
    else if (!fence && n > skip) {
      const h = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(t), s = /^ {0,3}(=+|-+)\s*$/.exec(t)
      if (h) items.push({ level: h[1].length, text: bare(h[2]), line: n })
      else if (s && prev.trim() && !/^\s*([-*+>|#]|\d+[.)])/.test(prev)) items.push({ level: s[1][0] === '=' ? 1 : 2, text: bare(prev), line: n - 1 })
    }
    prev = t
  }
  return items
}
/** Every heading with the anchor the renderer gives it. */
export function anchors(items) {
  const used = new Map()
  return items.map(h => { const id = slug(h.text), n = used.get(id) ?? 0; used.set(id, n + 1); return { ...h, id: n ? `${id}-${n}` : id } })
}

/** Table source to rows of cells with exact offsets, so an edit touches only its own cell. */
export function tableCells(src) {
  const rows = []
  let at = 0
  for (const line of src.split('\n')) {
    const cells = []
    let i = line.length - line.trimStart().length
    if (line[i] === '|') i++
    const end = line.trimEnd().length
    for (let from = i, j = i; j <= end && from < end; j++) {
      if (line[j] === '\\') { j++; if (j < end) continue }
      if (j < end && line[j] !== '|') continue
      const stop = Math.min(j, end), raw = line.slice(from, stop), text = raw.trim()
      const a = at + from + (text ? raw.indexOf(text) : Math.min(1, raw.length))
      cells.push({ from: a, to: a + text.length, text })
      from = j + 1
    }
    rows.push(cells)
    at += line.length + 1
  }
  const align = (rows[1] ?? []).map(c => c.text.startsWith(':') ? (c.text.endsWith(':') ? 'center' : 'left') : c.text.endsWith(':') ? 'right' : '')
  return { head: rows[0], rows: rows.slice(2), align }
}
