// A file's exact text in and out of the editor, with nothing normalised on the way.

/** Splits off what CodeMirror would lose: the BOM and the line ending. */
export function open(text) {
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  text = text.slice(bom.length)
  const crlf = text.split('\r\n').length - 1, lf = text.split('\n').length - 1
  // all CRLF: edit as LF, save as CRLF. Mixed or stray CR: keep every character, split on LF only.
  return { bom, doc: text, separator: crlf && crlf === lf && !/\r(?!\n)/.test(text) ? '\r\n' : '\n' }
}

/** The one changed span between two versions, in editor positions (a line break counts as one). */
export function diff(now, next, separator) {
  if (now === next) return null
  let a = 0, b = 0
  const max = Math.min(now.length, next.length)
  while (a < max && now[a] === next[a]) a++
  while (b < max - a && now[now.length - 1 - b] === next[next.length - 1 - b]) b++
  // never cut a CRLF pair or a surrogate pair in half
  while (a > 0 && /[\r\uD800-\uDBFF]/.test(now[a - 1])) a--
  while (b > 0 && /[\n\uDC00-\uDFFF]/.test(now[now.length - b])) b--
  const at = i => separator === '\r\n' ? i - (now.slice(0, i).split('\r\n').length - 1) : i
  return { from: at(a), to: at(now.length - b), insert: next.slice(a, next.length - b) }
}
