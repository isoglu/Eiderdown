// ![[note]], ![[note#Heading]] and ![[note#^block]]: finding the part, and putting it in place for print and export.
import { outline, split, slug, isImage, BLOCK_ID } from './md.js'

export const EMBED = /^!\[\[([^\[\]|\n]+)(?:\|[^\[\]\n]*)?\]\][ \t]*$/
/** The span of a note that an anchor names; null if it is not there. */
export function section(text, anchor) {
  const lines = text.split('\n'), front = split(text).front, skip = front ? front.split('\n').length : 0
  const at = n => lines.slice(0, n).join('\n').length + (n > 0 ? 1 : 0)
  if (!anchor) { const from = at(skip); return { from: Math.min(from, text.length), to: text.length } }
  if (anchor.startsWith('^')) {
    let b = lines.findIndex(l => BLOCK_ID.exec(l)?.[1] === anchor.slice(1)), a = b
    if (b < 0) return null
    if (!/^\s*([-*+]|\d+[.)])\s/.test(lines[b])) while (a > 0 && lines[a - 1].trim() && !/^#/.test(lines[a - 1])) a--
    return { from: at(a), to: at(b) + lines[b].length }
  }
  const heads = outline(lines, skip), i = heads.findIndex(h => slug(h.text) === slug(anchor.split('#').at(-1)))
  if (i < 0) return null
  const end = heads.slice(i + 1).find(h => h.level <= heads[i].level)
  const to = end ? at(end.line - 1) - 1 : text.length
  return { from: at(heads[i].line - 1), to: at(heads[i].line - 1) + text.slice(at(heads[i].line - 1), to).trimEnd().length }
}
const absolute = (text, dir) => text.replace(/(!\[[^\]\n]*\]\(<?)(?![a-z]+:|\/|#)([^)\s>]+)/gi, (_, a, b) => `${a}${dir.split('/').map(encodeURIComponent).join('/')}/${b}`)

/** Replaces embeds that stand on their own line by the text they name. `ask` returns { path, text } or null. */
export async function expand(text, ask, seen = []) {
  if (!text.includes('![[')) return text
  let fence = null
  const out = await Promise.all(text.split('\n').map(line => {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line)
    if (f) { if (!fence) fence = f[1]; else if (f[1][0] === fence[0] && f[1].length >= fence.length) fence = null }
    const cr = line.endsWith('\r') ? '\r' : '', m = !fence && EMBED.exec(line.replace(/\r$/, ''))
    return !m || isImage(m[1]) ? line : (async () => {
      const [name, ...anchor] = m[1].split('#'), note = await ask(name)
      // a note inside itself, or too deep, stays as written
      if (!note || seen.length > 4 || seen.includes(note.path + '#' + anchor)) return line
      const s = section(note.text, anchor.join('#'))
      return s ? '\n' + absolute(await expand(note.text.slice(s.from, s.to).trim(), ask, [...seen, note.path + '#' + anchor]), note.path.replace(/\/[^/]*$/, '')) + '\n' + cr : line
    })()
  }))
  return out.join('\n')
}
