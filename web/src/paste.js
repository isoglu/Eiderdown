// Rich text from the clipboard to Markdown. Takes any DOM (the browser's or a test's).
import { makeTable } from './table.js'

const STRUCTURE = 'a[href], strong, b, em, i, h1, h2, h3, h4, h5, h6, li, table, blockquote, img, code'
/** Worth converting only if it carries structure; code copied from an editor is styled plain text. */
export const isRich = root => !!root.querySelector(STRUCTURE) && !(root.querySelectorAll('pre').length === 1 && root.textContent.trim() === root.querySelector('pre').textContent.trim())

const text = s => s.replace(/[\s\u200B]+/g, ' ').replace(/([\\`*_[\]])/g, '\\$1')
const wrap = (s, m) => { const [, a, b, c] = /^(\s*)([\s\S]*?)(\s*)$/.exec(s); return b ? `${a}${m}${b}${m}${c}` : s }
const heavy = n => n.style && (/^(bold|[6-9]00)$/.test(n.style.fontWeight) || n.localName.match(/^(b|strong)$/) && !/^(normal|[1-5]00)$/.test(n.style.fontWeight))
const slanted = n => n.style?.fontStyle === 'italic' || /^(i|em)$/.test(n.localName) && n.style?.fontStyle !== 'normal'

export function toMarkdown(root) {
  const inline = n => [...n.childNodes].map(c => {
    if (c.nodeType === 3) return text(c.data)
    if (c.nodeType !== 1 || /^(style|script|meta|title)$/.test(c.localName)) return ''
    switch (c.localName) {
      case 'br': return '\\\n'
      case 'img': { const s = c.getAttribute('src') ?? ''; return /^https?:/.test(s) ? `![${c.getAttribute('alt') ?? ''}](${s})` : '' }
      case 'code': case 'tt': return c.textContent ? '`' + c.textContent.trim() + '`' : ''
      case 'a': { const t = inline(c).trim(), h = c.getAttribute('href') ?? ''; return !t ? '' : /^(https?|mailto):/.test(h) ? (t === text(h) ? `<${h}>` : `[${t}](${h.replace(/[()\s]/g, encodeURIComponent)})`) : t }
      case 's': case 'del': case 'strike': return wrap(inline(c), '~~')
      case 'mark': return wrap(inline(c), '==')
      case 'sub': case 'sup': return `<${c.localName}>${inline(c)}</${c.localName}>`
    }
    let s = inline(c)
    if (slanted(c)) s = wrap(s, '_')
    if (heavy(c)) s = wrap(s, '**')
    return s
  }).join('')
  const BLOCK = /^(p|div|h[1-6]|ul|ol|li|table|blockquote|pre|hr|section|article|main|header|footer|figure|figcaption|dl|dt|dd|tbody|body|html)$/
  const tidy = s => s.replace(/(\\\n)+\s*$/, '').replace(/^\s+|\s+$/g, '')
  function list(n, depth) {
    let i = Number(n.getAttribute('start') ?? 1)
    return [...n.children].map(li => {
      if (/^(ul|ol)$/.test(li.localName)) return list(li, depth + 1) // Word and Google Docs nest lists directly
      const mark = n.localName === 'ol' ? `${i++}. ` : '- ', body = blocks(li).replace(/\n{2,}(?=\s*(?:[-*]|\d+\.) )/g, '\n')
      return mark + body.replace(/\n(?!\n|$)/g, '\n' + ' '.repeat(mark.length))
    }).join('\n')
  }
  function blocks(n) {
    const out = []
    let run = null
    const flush = () => { if (run) { const s = tidy(inline(run)); if (s) out.push(s) } run = null }
    for (const c of [...n.childNodes]) {
      const name = c.localName
      if (c.nodeType !== 1 || !BLOCK.test(name) && !c.querySelector?.('p, div, ul, ol, table, h1, h2, h3, h4, blockquote, pre')) { run ??= { childNodes: [] }; run.childNodes.push(c); continue }
      flush()
      if (/^h[1-6]$/.test(name)) { const s = tidy(inline(c)).replace(/\\\n/g, ' ').replace(/^\*\*(.*)\*\*$/, '$1'); if (s) out.push('#'.repeat(+name[1]) + ' ' + s) }
      else if (name === 'ul' || name === 'ol') out.push(list(c, 0))
      else if (name === 'hr') out.push('---')
      else if (name === 'pre') out.push('```\n' + c.textContent.replace(/\n$/, '') + '\n```')
      else if (name === 'blockquote') out.push(blocks(c).replace(/^/gm, '> ').replace(/^> $/gm, '>'))
      else if (name === 'table') out.push(makeTable([...c.querySelectorAll('tr')].map(tr => [...tr.children].map(td => tidy(inline(td)).replace(/\\\n/g, '<br>').replace(/\s*\n\s*/g, ' ')))))
      else { const s = blocks(c); if (s) out.push(s) }
    }
    flush()
    return out.join('\n\n')
  }
  return blocks(root)
}
/** Cells copied as plain text from a spreadsheet. */
export function fromTabs(s) {
  const rows = s.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n').map(l => l.split('\t'))
  return rows.length > 1 && rows[0].length > 1 && rows.every(r => r.length === rows[0].length) ? makeTable(rows) : null
}
