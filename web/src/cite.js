// [@key, p. 3] and @key against a BibTeX file, author-date as in APA 7.
import { esc } from './md.js'

const ACCENTS = { '"': '\u0308', "'": '\u0301', '`': '\u0300', '^': '\u0302', '~': '\u0303', '=': '\u0304', '.': '\u0307', c: '\u0327', v: '\u030C', u: '\u0306', H: '\u030B', r: '\u030A', k: '\u0328' }
const LETTERS = { ss: 'ß', o: 'ø', O: 'Ø', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', aa: 'å', AA: 'Å', l: 'ł', L: 'Ł', i: 'i', '&': '&', '%': '%', _: '_', $: '$', '#': '#' }
export const plain = s => s
  .replace(/\\(["'`^~=.])\s*\{?\\?([a-zA-Z])\}?|\\([cvuHrk])\s*(?:\{([a-zA-Z])\}|\s([a-zA-Z]))/g, (_, a, x, b, y, z) => ((x ?? y ?? z) + ACCENTS[a ?? b]).normalize('NFC'))
  .replace(/\\(ss|ae|AE|oe|OE|aa|AA|[oOlLi&%_$#])(?![a-zA-Z])\s*/g, (_, l) => LETTERS[l])
  .replace(/\\[a-zA-Z]+\s*/g, '').replace(/[{}]/g, '').replace(/---?/g, m => m.length === 3 ? '—' : '–').replace(/~/g, ' ').replace(/\s+/g, ' ').trim()

/** BibTeX to Map(key → { type, field: raw text }). Braces may nest; a broken entry is skipped, not guessed. */
export function parseBib(src) {
  const out = new Map(), strings = {}
  const re = /@(\w+)\s*[{(]/g
  for (let m; (m = re.exec(src));) {
    const type = m[1].toLowerCase()
    if (type === 'comment' || type === 'preamble') continue
    let i = re.lastIndex, key = ''
    if (type !== 'string') { const k = /^\s*([^\s,{}]+)\s*,/.exec(src.slice(i, i + 300)); if (!k) continue; key = k[1]; i += k[0].length }
    const e = { type }
    for (;;) {
      const f = /^[\s,]*([\w-]+)\s*=\s*/.exec(src.slice(i, i + 300))
      if (!f) break
      i += f[0].length
      let value = ''
      for (;;) {
        if (src[i] === '{' || src[i] === '"') {
          const quote = src[i] === '"', from = ++i
          for (let depth = 0; i < src.length; i++) {
            if (src[i] === '\\') i++
            else if (src[i] === '{') depth++
            else if (src[i] === '}' && depth-- === 0 && !quote) break
            else if (quote && src[i] === '"' && depth === 0) break
          }
          value += src.slice(from, i++)
        } else { const w = /^[^\s,#}]+/.exec(src.slice(i, i + 200))?.[0] ?? ''; value += strings[w.toLowerCase()] ?? w; i += w.length }
        const more = /^\s*#\s*/.exec(src.slice(i, i + 50))
        if (!more) break
        i += more[0].length
      }
      e[f[1].toLowerCase()] = value
    }
    if (type === 'string') Object.assign(strings, e); else out.set(key, e)
    re.lastIndex = i
  }
  return out
}

/** Names as [family, initials]. A name in its own braces is an organisation and stays whole. */
function people(raw = '') {
  const list = []
  let depth = 0, at = 0
  const s = raw.replace(/\s+/g, ' ').trim()
  for (let i = 0; i <= s.length; i++) {
    if (s[i] === '{') depth++; else if (s[i] === '}') depth--
    if (i === s.length || !depth && s.startsWith(' and ', i)) { if (s.slice(at, i).trim()) list.push(s.slice(at, i).trim()); at = i + 5 }
  }
  return list.map(n => {
    if (/^\{.*\}$/.test(n)) return [plain(n), '']
    if (n === 'others') return ['et al.', '']
    let family, given
    if (n.includes(',')) { const p = n.split(',').map(plain); [family, given] = [p[0], p.at(-1)] } else {
      const w = plain(n).split(' '), k = w.findIndex((x, i) => i > 0 && i < w.length - 1 && /^\p{Ll}/u.test(x)) // "van der Berg"
      family = w.slice(k > 0 ? k : -1).join(' '); given = w.slice(0, k > 0 ? k : -1).join(' ')
    }
    return [family, (given ?? '').split(/[\s.]+/).filter(Boolean).map(g => g.split('-').map(x => x[0]).join('.-') + '.').join(' ')]
  })
}
const who = e => people(e.author || e.editor)
const year = e => plain(e.year ?? '') || /\d{4}/.exec(e.date ?? '')?.[0] || 'n.d.'
const names = e => { const p = who(e).map(n => n[0]); return !p.length ? plain(e.title ?? '').split(' ').slice(0, 4).join(' ') : p.length > 2 ? `${p[0]} et al.` : p }
const sortKey = e => `${who(e).map(n => n.join(' ')).join(' ') || plain(e.title ?? '')} ${year(e)}`.toLowerCase()

export const KEYS = /(-?)@([\p{L}\d_](?:[\p{L}\d_:.#$%&+?<>~\/-]*[\p{L}\d_])?)/u
/** The text for one citation, or null if it names nothing we know. An unknown key among known ones shows as "key?". Adds the keys to `used`. */
export function cite(src, bib, used, narrative = false) {
  const parts = src.split(';').map(p => KEYS.exec(p) && { m: KEYS.exec(p), p })
  if (parts.some(x => !x) || !parts.some(x => bib.has(x.m[2]))) return null
  const out = parts.map(({ m, p }) => {
    const e = bib.get(m[2])
    if (!e) return `${m[2]}?`
    const n = names(e), y = year(e)
    used?.add(m[2])
    const pre = p.slice(0, m.index).trim(), post = p.slice(m.index + m[0].length).replace(/^\s*,?\s*/, '').trim(), name = Array.isArray(n) ? n.join(narrative ? ' and ' : ' & ') : n
    if (narrative) return `${name} (${y})`
    return `${pre ? pre + ' ' : ''}${m[1] ? '' : name + ', '}${y}${post ? ', ' + post : ''}`
  })
  return narrative ? out[0] : `(${out.join('; ')})`
}

/** The reference list as HTML paragraphs, sorted by author and year. */
export function references(used, bib) {
  const p = (s, end = '.') => s ? (/[.?!]$/.test(s) ? s : s + end) : ''
  return [...used].map(k => bib.get(k)).sort((a, b) => sortKey(a).localeCompare(sortKey(b))).map(e => {
    const f = k => esc(plain(e[k] ?? '')), it = s => s && `<em>${s}</em>`
    const list = who(e).map(([a, b]) => esc(b ? `${a}, ${b}` : a))
    const by = list.length > 20 ? [...list.slice(0, 19), `… ${list.at(-1)}`].join(', ') : list.length > 1 ? `${list.slice(0, -1).join(', ')}, &amp; ${list.at(-1)}` : list[0] ?? ''
    const pages = f('pages').replace(/-+/g, '–'), vol = it(f('volume')) + (f('number') ? `(${f('number')})` : '')
    const journal = f('journal') || f('journaltitle'), book = f('booktitle')
    const editors = e.author && e.editor ? people(e.editor).map(([a, b]) => esc(`${b} ${a}`.trim())).join(', ') : ''
    const title = journal || book ? p(f('title')) : p(it(f('title')) + (f('edition') ? ` (${f('edition').replace(/^\d+$/, n => n + (/1[123]$/.test(n) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'))} ed.)` : ''))
    const where = journal ? p([it(journal), vol, pages].filter(Boolean).join(', '))
      : book ? p(`In ${editors ? `${editors} (Ed${people(e.editor).length > 1 ? 's' : ''}.), ` : ''}${it(book)}${pages ? ` (pp. ${pages})` : ''}`) + (f('publisher') ? ' ' + p(f('publisher')) : '')
        : p(f('publisher') || f('institution') || f('school') || f('howpublished'))
    const link = f('doi') ? `https://doi.org/${f('doi').replace(/^https?:\/\/(dx\.)?doi\.org\//, '')}` : f('url')
    return [by ? p(by) : title, `(${year(e)}).`, by ? title : '', where, link && `<a href="${link}">${link}</a>`].filter(Boolean).join(' ')
  })
}
