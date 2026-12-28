// Strict reader for the Eiderdown format, see SPEC.md. No dependencies; the app and the command line (cli.mjs) share it.

const DECLARED = ['person', 'ai', 'source', 'value']
const BLOCKS = ['section', 'item', 'step', 'quote', 'table', 'code', 'image']
const COMMON = ['id', 'by', 'from', 'checked', 'note', 'suggest']
const KEYS = {
  eider: ['title', 'language', 'by'], person: [], ai: [], source: ['link'], value: ['as of', 'from'],
  section: [...COMMON, 'level'], image: [...COMMON, 'shows'],
}
const REPEAT = ['from', 'checked', 'note', 'suggest']
const ID = '[a-z0-9][a-z0-9-]*'
const day = s => /^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s)
const safeLink = s => /^(https?:|mailto:|#|[^:]*$)/i.test(s) && !s.startsWith('//')

export function parse(text) {
  const doc = { head: {}, people: {}, sources: {}, values: {}, blocks: [], parts: [], errors: [], warnings: [] }
  const bad = (line, message) => doc.errors.push({ line, message })
  const all = []
  let last = null
  text.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, i) => {
    const n = i + 1
    if (n === 1 && !/^@eider 0\.1$/.test(raw)) bad(1, 'the file must start with "@eider 0.1"')
    if (!raw.trim()) return
    if (/^\s/.test(raw)) {
      if (last) last.end = n
      const row = raw.match(/^  \|(?: (.*))?$/), prop = raw.match(/^  ([a-z]+(?: [a-z]+)?): +(\S.*)$/)
      if (!last) return bad(n, 'nothing above this line for it to belong to')
      if (row) {
        if (!['table', 'code'].includes(last.kind)) return bad(n, 'only @table and @code have lines that start with "|"')
        return last.rows.push({ line: n, text: row[1] ?? '' })
      }
      if (!prop) return bad(n, 'expected two spaces and then "name: something"')
      const [, key, value] = prop, allowed = KEYS[last.kind] ?? COMMON
      if (!allowed.includes(key)) return bad(n, `"${key}" is not known here, only: ${allowed.join(', ') || 'nothing'}`)
      if (REPEAT.includes(key)) return (last[key] ??= []).push({ line: n, text: value.trim() })
      if (last[key] !== undefined) return bad(n, `"${key}" is given twice`)
      last[key] = value.trim()
      return
    }
    const word = raw.match(/^@([a-z]+)(?: +(.*))?$/)
    if (raw[0] === '@' && !word) return bad(n, 'expected a word after "@"; write "\\@" for a paragraph that starts with it')
    const kind = word ? word[1] : 'text', rest = (word ? word[2] ?? '' : raw.replace(/^\\@/, '@')).trim()
    doc.parts.push(last = { kind, line: n, end: n, text: rest, rows: [] })
    if (kind === 'eider') { if (n > 1) bad(n, '"@eider" belongs in the first line only'); doc.head = last; return }
    if (word && !DECLARED.includes(kind) && !BLOCKS.includes(kind)) return bad(n, `"@${kind}" is not known, only: @${[...DECLARED, ...BLOCKS].join(', @')}`)
    if (BLOCKS.includes(kind) || kind === 'text') { doc.blocks.push(last); return all.push(last) }
    const m = kind === 'value' ? rest.match(`^(${ID}) = (\\S.*)$`) : rest.match(`^(${ID}) +(\\S.*)$`)
    if (!m) return bad(n, kind === 'value' ? 'expected "@value name = amount unit"' : `expected "@${kind} id  Name"`)
    const into = { value: doc.values, source: doc.sources }[kind] ?? doc.people
    if (Object.hasOwn(into, m[1])) return bad(n, `"${m[1]}" is declared twice`)
    into[m[1]] = Object.assign(last, { name: m[1], text: m[2] })
    all.push(last)
  })

  const ids = new Set()
  for (const b of doc.blocks) {
    if (b.id === undefined) { doc.warnings.push({ line: b.line, message: 'no id yet, "fix" adds one' }); continue }
    if (!RegExp(`^${ID}$`).test(b.id)) bad(b.line, `"${b.id}" is not a valid id`)
    if (ids.has(b.id)) bad(b.line, `the id "${b.id}" is used twice`)
    ids.add(b.id)
  }
  const used = new Set()
  const known = (table, name, line, what) => Object.hasOwn(table, name) || void bad(line, `${what} "${name}" is not declared`)
  if (doc.head.by) known(doc.people, doc.head.by, 1, 'the writer')
  for (const b of all) {
    for (const f of b.from ?? []) {
      f.source = f.text.split(',')[0].trim(); f.place = f.text.slice(f.source.length).replace(/^\s*,\s*/, '')
      if (known(doc.sources, f.source, f.line, 'the source')) used.add(f.source)
    }
    if (b['as of'] && !day(b['as of'])) bad(b.line, '"as of" needs a date like 2026-09-30')
    if (b.link && !safeLink(b.link)) bad(b.line, 'only web, mail and file links are allowed')
    if (DECLARED.includes(b.kind)) continue
    if (b.by) known(doc.people, b.by, b.line, 'the writer')
    if (b.level && !/^[123]$/.test(b.level)) bad(b.line, '"level" is 1, 2 or 3')
    if (b.kind === 'image' && !(b.text && b.shows)) bad(b.line, '@image needs a file and "shows:", its description')
    if (b.kind === 'image' && !safeLink(b.text)) bad(b.line, 'only web and file images are allowed')
    if (['section', 'item', 'step', 'quote'].includes(b.kind) && !b.text) bad(b.line, `@${b.kind} needs text`)
    if (['table', 'code'].includes(b.kind) && !b.rows.length) bad(b.line, `@${b.kind} has no lines below it`)
    const inline = (s, line) => { try { return spans(s, doc, ids, used) } catch (e) { bad(line, e.message); return [] } }
    b.spans = ['code', 'image'].includes(b.kind) ? [b.text] : inline(b.text, b.line)
    if (b.kind === 'table') b.rows.forEach((r, i) => {
      r.cells = r.text.split(' | ').map(c => inline(c.trim(), r.line))
      if (r.cells.length !== b.rows[0].cells.length) bad(r.line, `${r.cells.length} cells, but the header has ${b.rows[0].cells.length}`)
    })
    b.print = fingerprint(b)
    for (const key of ['checked', 'note', 'suggest']) for (const c of b[key] ?? []) {
      const m = c.text.match(key === 'checked' ? /^(\S+) (\S+) ([0-9a-f]{8})$/ : /^(\S+) (\S+) (\S.*)$/)
      if (!m || !day(m[2])) { bad(c.line, `expected "${key}: person 2026-12-20 ${key === 'checked' ? 'fingerprint", the "confirm" command writes it' : 'text"'}`); continue }
      known(doc.people, m[1], c.line, 'the person')
      Object.assign(c, { who: m[1], date: m[2], rest: m[3] })
      if (key === 'suggest') c.spans = inline(m[3], c.line)
      if (key === 'checked' && (c.outdated = m[3] !== b.print)) doc.warnings.push({ line: c.line, message: `changed since ${m[1]} checked it on ${m[2]}` })
    }
  }
  for (const v of Object.values(doc.values)) if (!used.has('value ' + v.name)) doc.warnings.push({ line: v.line, message: `no block uses the value "${v.name}"` })
  for (const s of Object.values(doc.sources)) if (!used.has(s.name)) doc.warnings.push({ line: s.line, message: `no block uses the source "${s.name}"` })
  doc.errors.sort((a, b) => a.line - b.line); doc.warnings.sort((a, b) => a.line - b.line)
  return doc
}

// A line becomes plain strings and { type, target, children }.
function spans(s, doc, ids, used) {
  let i = 0
  const read = depth => {
    const out = []; let run = ''
    const flush = () => { if (run) out.push(run); run = '' }
    while (i < s.length) {
      const c = s[i]
      if (c === '\\') { if (!'\\{}|'.includes(s[i + 1] ?? ' ')) throw Error('a single "\\"; write "\\\\"'); run += s[i + 1]; i += 2; continue }
      if (c === '}') { if (!depth) throw Error('"}" without "{"; write "\\}"'); flush(); i++; return out }
      if (c !== '{') { run += c; i++; continue }
      flush()
      const m = s.slice(i).match(/^\{(?:(bold|italic|code): |link (\S+): |([a-z0-9][a-z0-9-]*)\})/)
      if (!m) throw Error(`"${s.slice(i, i + 24)}" is not a known bracket; write "\\{" for the character`)
      i += m[0].length
      if (m[3]) {
        if (!Object.hasOwn(doc.values, m[3])) throw Error(`the value "${m[3]}" is not declared`)
        used.add('value ' + m[3]); out.push({ type: 'value', target: m[3], children: [doc.values[m[3]].text] }); continue
      }
      if (m[2]?.startsWith('#') && !ids.has(m[2].slice(1))) throw Error(`the link points to "${m[2]}", which does not exist`)
      if (m[2] && !safeLink(m[2])) throw Error('only web, mail and file links are allowed')
      const children = read(depth + 1), inside = plain(children)
      if (!inside || inside !== inside.trim()) throw Error(`"${m[0]}" needs text without a space at its edges`)
      out.push({ type: m[1] ?? 'link', target: m[2], children })
    }
    if (depth) throw Error('"{" is never closed; write "\\{" for the character')
    flush(); return out
  }
  return read(0)
}

export const plain = list => list.map(x => typeof x === 'string' ? x : plain(x.children) + (x.type === 'link' ? ` (${x.target})` : '')).join('')
const canonical = b => [
  plain(b.spans).replace(/\s+/g, ' '), ...(b.shows ? [b.shows] : []),
  ...b.rows.map(r => r.cells ? r.cells.map(plain).join(' | ') : r.text), ...(b.from ?? []).map(f => f.text),
].join('\n')
const fingerprint = b => sha256(canonical(b)).slice(0, 8)

// SHA-256 as hex. The browser's own is asynchronous, and a check must be known while the text is drawn.
const primes = []
for (let n = 2; primes.length < 64; n++) if (primes.every(p => n % p)) primes.push(n)
const root = (n, k) => { const x = n ** (1 / k); return ((x - Math.floor(x)) * 2 ** 32) | 0 }, K = primes.map(n => root(n, 3))
export function sha256(text) {
  const H = primes.slice(0, 8).map(n => root(n, 2)), rot = (x, n) => x >>> n | x << 32 - n
  const src = new TextEncoder().encode(text), bytes = new Uint8Array((src.length + 72) >> 6 << 6), data = new DataView(bytes.buffer), w = new Int32Array(64)
  bytes.set(src); bytes[src.length] = 128
  data.setUint32(bytes.length - 8, src.length / 2 ** 29); data.setUint32(bytes.length - 4, src.length << 3)
  for (let at = 0; at < bytes.length; at += 64) {
    for (let i = 0; i < 64; i++) w[i] = i < 16 ? data.getInt32(at + i * 4) : (rot(w[i - 2], 17) ^ rot(w[i - 2], 19) ^ w[i - 2] >>> 10) + w[i - 7] + (rot(w[i - 15], 7) ^ rot(w[i - 15], 18) ^ w[i - 15] >>> 3) + w[i - 16]
    let [a, b, c, d, e, f, g, h] = H
    for (let i = 0; i < 64; i++) {
      const t = h + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + (e & f ^ ~e & g) + K[i] + w[i] | 0, u = (rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + (a & b ^ a & c ^ b & c) | 0;
      [h, g, f, e, d, c, b, a] = [g, f, e, d + t | 0, c, b, a, t + u | 0]
    }
    [a, b, c, d, e, f, g, h].forEach((x, i) => { H[i] = H[i] + x | 0 })
  }
  return H.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('')
}

/** What every export starts from. A file with errors is refused, so nothing leaves it half read. */
export function asMarkdown(text) {
  const doc = parse(text), e = doc.errors[0]
  if (e) throw Error(`This file has a mistake in line ${e.line}: ${e.message}.`)
  return toMarkdown(doc)
}

/** The name Markdown gives a heading, so that links can point to it. */
export const slug = s => s.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-')

export function toMarkdown(doc) {
  // Links inside the document: a section goes by its heading, any other block that is linked to gets an anchor.
  const words = list => list.map(x => typeof x === 'string' ? x : words(x.children)).join('')
  const linked = new Set(), names = new Map(), taken = new Map()
  const seek = list => list.forEach(x => { if (x.target?.startsWith('#')) linked.add(x.target.slice(1)); if (x.children) seek(x.children) })
  doc.blocks.forEach(b => { seek(b.spans); b.rows.forEach(r => r.cells?.forEach(seek)) })
  const name = (id, s) => { const n = taken.get(s) ?? 0; taken.set(s, n + 1); names.set(id, n ? `${s}-${n}` : s) }
  if (doc.head.title) name(null, slug(doc.head.title))
  for (const b of doc.blocks) if (b.kind === 'section') { name(b.id, slug(words(b.spans))); linked.delete(b.id) }
  linked.forEach(id => name(id, id))
  const cited = new Map() // "source, place" to its footnote, one per place so that page numbers survive
  const cite = f => { if (!cited.has(f.text)) { const n = [...cited.values()].filter(c => c.source === f.source).length; cited.set(f.text, { ...f, label: f.source + (n ? `-${n + 1}` : '') }) } return `[^${cited.get(f.text).label}]` }
  // Markdown and the extras Eiderdown and others read into it: maths, highlights, hidden notes, tags, emoji, suggestions, block ids
  const esc = s => s.replace(/[\\`*_[\]<>~$^]|&(?=#?\w+;)|=(?==)|%(?=%)|\{(?=[+\-~=>])|:(?=[a-z\d_+-]+:)|#(?=[\p{L}\d_/-])/giu, '\\$&')
  const ticks = (s, least) => '`'.repeat(Math.max(least, ...(s.match(/`+/g) ?? []).map(t => t.length + 1)))
  const md = list => list.map(x => typeof x === 'string' ? esc(x) : {
    bold: () => `**${md(x.children)}**`, italic: () => `*${md(x.children)}*`, value: () => md(x.children),
    code: () => { const c = plain(x.children), t = ticks(c, 1); return t.length > 1 ? `${t} ${c} ${t}` : t + c + t }, link: () => `[${md(x.children)}](${x.target.startsWith('#') ? '#' + names.get(x.target.slice(1)) : x.target})`,
  }[x.type]()).join('')
  const out = doc.blocks.map((b, i) => {
    const notes = [...new Set((b.from ?? []).map(cite))].join('')
    const t = md(b.spans), start = b.kind === 'text' ? t.replace(/^([#+-]|\d+[.)])/, m => m.length > 1 ? m.slice(0, -1) + '\\' + m.slice(-1) : '\\' + m) : t
    const fence = ticks(b.rows.map(r => r.text).join('\n'), 3)
    const a = linked.has(b.id) ? `<a id="${names.get(b.id)}"></a>` : '', above = a && a + '\n\n'
    const row = r => `| ${r.cells.map(c => md(c).replaceAll('|', '\\|')).join(' | ')} |`
    const body = {
      text: () => a + start + notes, section: () => '#'.repeat(1 + +(b.level ?? 1)) + ' ' + t + notes, quote: () => '> ' + a + t + notes,
      item: () => '- ' + a + t + notes, step: () => '1. ' + a + t + notes, image: () => `${above}![${esc(b.shows)}](${b.text})${notes}`,
      code: () => above + [fence + b.text, ...b.rows.map(r => r.text), fence].join('\n'),
      table: () => [...(t || notes ? [`${a}**${t}**${notes}`, ''] : a ? [a, ''] : []), row(b.rows[0]), '|' + ' --- |'.repeat(b.rows[0].cells.length), ...b.rows.slice(1).map(row)].join('\n'),
    }[b.kind]()
    return body + (['item', 'step'].includes(b.kind) && doc.blocks[i + 1]?.kind === b.kind ? '\n' : '\n\n')
  }).join('')
  const refs = [...cited.values()].map(c => { const s = doc.sources[c.source]; return `[^${c.label}]: ${esc(s.text)}${s.link ? ` <${s.link}>` : ''}${c.place ? `, ${esc(c.place)}` : ''}\n` }).join('')
  return (doc.head.title ? `# ${esc(doc.head.title)}\n\n` : '') + out + refs
}

const escape = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt()};`)
const html = (list, doc) => list.map(x => typeof x === 'string' ? escape(x) : {
  bold: () => `<b>${html(x.children, doc)}</b>`, italic: () => `<i>${html(x.children, doc)}</i>`, code: () => `<code>${html(x.children, doc)}</code>`,
  link: () => `<a href="${escape(x.target)}">${html(x.children, doc)}</a>`,
  value: () => `<span class="value" title="${escape(about(doc.values[x.target]))}">${html(x.children, doc)}</span>`,
}[x.type]()).join('')
/** Name, date and source of a value, for the pointer resting on it. */
export const about = v => [v.name, v['as of'] && `as of ${v['as of']}`, ...(v.from ?? []).map(f => `from ${f.text}`)].filter(Boolean).join(', ')

export function blockHtml(b, doc, step = 1) {
  const t = html(b.spans, doc), level = 1 + +(b.level ?? 1), numeric = c => b.rows.slice(1).every(r => /^[\d.,\s%x-]+$/.test(plain(r.cells[c]))) ? ' class="num"' : ''
  const row = (r, tag) => `<tr>${r.cells.map((c, i) => `<${tag}${numeric(i)}>${html(c, doc)}</${tag}>`).join('')}</tr>`
  return {
    text: () => `<p>${t}</p>`, section: () => `<h${level}>${t}</h${level}>`, quote: () => `<blockquote>${t}</blockquote>`,
    item: () => `<ul><li>${t}</li></ul>`, step: () => `<ol start="${step}"><li>${t}</li></ol>`, image: () => `<img src="${escape(b.text)}" alt="${escape(b.shows)}">`,
    code: () => `<pre><code>${escape(b.rows.map(r => r.text).join('\n'))}</code></pre>`,
    table: () => `<table>${t && `<caption>${t}</caption>`}<thead>${row(b.rows[0], 'th')}</thead><tbody>${b.rows.slice(1).map(r => row(r, 'td')).join('')}</tbody></table>`,
  }[b.kind]()
}

/** Who wrote a block, where it comes from, who checked it. */
export function marginHtml(b, doc) {
  const name = id => escape(doc.people[id]?.text ?? id), line = (c, s) => `<p${c && ` class="${c}"`}>${s}</p>`
  const by = b.by ?? (b.kind === 'section' ? null : doc.head.by), from = b.from ?? [], checks = b.checked ?? []
  return [
    by && line('', `Written by ${name(by)}`),
    ...[...new Set(from.map(f => f.source))].map(id => {
      const s = doc.sources[id], places = from.filter(f => f.source === id && f.place).map(f => f.place).join('; '), label = escape(s.text.length > 70 ? s.text.slice(0, 70).trim() + '…' : s.text)
      return line('', `From ${s.link ? `<a href="${escape(s.link)}" title="${escape(s.text)}">${label}</a>` : label}${places && ': ' + escape(places)}`)
    }),
    ...checks.map(c => c.outdated ? line('old', `Changed since ${name(c.who)} checked it, ${c.date}`) : line(doc.people[c.who].kind === 'person' ? 'ok' : '', `Checked by ${name(c.who)}, ${c.date}`)),
    b.kind !== 'section' && !checks.length && line('open', 'Not checked'),
    ...(b.note ?? []).map(c => line('note', `${name(c.who)}: ${escape(c.rest)}`)),
    ...(b.suggest ?? []).map(c => line('note', `${name(c.who)} suggests: ${html(c.spans, doc)}`)),
  ].filter(Boolean).join('')
}

export function toHtml(doc) {
  let step = 0
  const body = doc.blocks.map(b => {
    step = b.kind === 'step' ? step + 1 : 0
    return `<section class="${stateOf(b, doc)}"${b.id ? ` id="${escape(b.id)}"` : ''}><div>${blockHtml(b, doc, step)}</div><aside>${marginHtml(b, doc)}</aside></section>`
  }).join('\n')
  return `<!doctype html>
<html lang="${escape(doc.head.language ?? 'en')}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(doc.head.title ?? 'Untitled')}</title>
<style>
:root{color-scheme:light dark;--soft:light-dark(#5c5f66,#a4a8b0);--line:light-dark(#e3e4e8,#34363c);--ok:light-dark(#1a7340,#6fcf97);--old:light-dark(#a04400,#ffb067)}
body{font:17px/1.6 -apple-system,system-ui,sans-serif;max-width:62rem;margin:3rem auto;padding:0 1.5rem;color:light-dark(#1b1c1f,#e8e9ec);background:light-dark(#fff,#1b1c1f)}
section{display:grid;grid-template-columns:minmax(0,1fr) 15rem;gap:2.5rem;padding:.35rem 0}
section>div>*{margin:.3rem 0}h1{line-height:1.2}h2,h3,h4{line-height:1.3;padding-top:1.2rem}
aside{font-size:13px;line-height:1.45;color:var(--soft);border-left:2px solid var(--line);padding-left:.9rem}aside:empty{border:0}aside p{margin:.25rem 0}
.person>aside{border-color:var(--ok)}.outdated>aside{border-color:var(--old)}.ok{color:var(--ok)}.old{color:var(--old);font-weight:600}.note{color:light-dark(#1b1c1f,#e8e9ec)}
.value{border-bottom:1px dotted var(--soft)}a{color:light-dark(#0a58ca,#7ab0ff)}img{max-width:100%}pre{overflow:auto;background:var(--line);padding:.8rem;border-radius:6px}
table{border-collapse:collapse;font-size:15px;width:100%}caption{text-align:left;font-weight:600;padding-bottom:.4rem}th,td{text-align:left;vertical-align:top;padding:.45rem .6rem .45rem 0;border-bottom:1px solid var(--line)}.num{text-align:right;padding-right:1.4rem;font-variant-numeric:tabular-nums}
@media(max-width:44rem){section{grid-template-columns:1fr;gap:.2rem}}
</style>
<h1>${escape(doc.head.title ?? 'Untitled')}</h1>
<p style="color:var(--soft)">${escape(summary(doc))}</p>
${body}
</html>
`
}

export const stateOf = (b, doc) => {
  const checks = b.checked ?? [], good = checks.filter(c => !c.outdated)
  return good.some(c => doc.people[c.who]?.kind === 'person') ? 'person' : good.length ? 'ai' : checks.length ? 'outdated' : 'open'
}
export function summary(doc) {
  const blocks = doc.blocks.filter(b => b.kind !== 'section'), count = s => blocks.filter(b => stateOf(b, doc) === s).length
  return `${blocks.length} blocks: ${count('person')} checked by a person, ${count('ai')} by AI only, ${count('outdated')} changed since the check, ${count('open')} not checked. `
    + `${blocks.filter(b => b.from).length} name a source, ${blocks.filter(b => b.by ?? doc.head.by).length} name a writer.`
}

const ID_LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789'
export function addIds(text) {
  const doc = parse(text), lines = text.split('\n'), taken = new Set(doc.blocks.map(b => b.id))
  const fresh = () => { let id; do id = Array.from(crypto.getRandomValues(new Uint8Array(5)), n => ID_LETTERS[n % 32]).join(''); while (taken.has(id)); taken.add(id); return id }
  for (const b of doc.blocks.filter(b => b.id === undefined).reverse()) lines.splice(b.line, 0, `  id: ${fresh()}`)
  return lines.join('\n')
}

/** The person with this name in a file, or a new id for them. */
export function me(doc, name) {
  const known = Object.values(doc.people).find(p => p.kind === 'person' && p.text.toLowerCase() === name.toLowerCase())
  if (known) return { id: known.name, name }
  const first = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z0-9]+/)?.[0] ?? 'me'
  let id = first, n = 1
  while (Object.hasOwn(doc.people, id)) id = `${first}-${++n}`
  return { id, name, fresh: true }
}
/** The change that declares a person: below the other people, else below the file's own lines. */
export function declare(doc, text, { id, name }) {
  const own = doc.parts.slice(0, doc.parts.indexOf(doc.blocks[0]) >>> 0), at = lineEnd(text, (own.findLast(p => /^(person|ai)$/.test(p.kind)) ?? doc.parts[0]).end)
  return { from: at, to: at, insert: `\n@person ${id}  ${name}` }
}
const lineEnd = (text, n) => text.split('\n').slice(0, n).join('\n').length

/** The changes, as { from, to, insert }, that record a check of the block at a line. An older check by the same person goes. */
export function check(text, line, who, date) {
  const doc = parse(text), lines = text.split('\n'), b = doc.blocks.find(b => b.line === line)
  if (!b?.print || doc.errors.some(e => e.line >= b.line && e.line <= b.end)) throw Error('this block has an error')
  let end = b.line
  while (end < b.end && !/^  \|/.test(lines[end])) end++
  const at = lineEnd(text, end)
  return [
    ...(who.fresh ? [declare(doc, text, who)] : []),
    ...(b.checked ?? []).filter(c => c.who === who.id).map(c => ({ from: lineEnd(text, c.line - 1), to: lineEnd(text, c.line), insert: '' })),
    { from: at, to: at, insert: `\n  checked: ${who.id} ${date} ${b.print}` },
  ]
}
export const apply = (text, changes) => changes.toSorted((a, b) => b.from - a.from || b.to - a.to).reduce((t, c) => t.slice(0, c.from) + c.insert + t.slice(c.to), text)
export const today = (d = new Date()) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-')
