// Operations on a table's source. Only called when you ask for one; nothing else ever rewrites a table.
import { tableCells } from './md.js'

/** r: 0 is the header, 1 the first body row. Returns the new source and where the cursor belongs. */
export function tableOp(src, op, r, c) {
  const pad = /^\s*/.exec(src)[0], t = tableCells(src), n = Math.max(...[t.head, ...t.rows].map(x => x.length))
  const rows = [t.head, ...t.rows].map(row => Array.from({ length: n }, (_, i) => row[i]?.text ?? '')), align = Array.from({ length: n }, (_, i) => t.align[i] ?? '')
  const cols = f => { rows.forEach(f); f(align) }, move = (list, a, b) => list.splice(b, 0, ...list.splice(a, 1))
  switch (op) {
    case 'rowAbove': r = Math.max(1, r); rows.splice(r, 0, Array(n).fill('')); break
    case 'rowBelow': rows.splice(++r, 0, Array(n).fill('')); break
    case 'colLeft': cols(x => x.splice(c, 0, '')); break
    case 'colRight': c++; cols(x => x.splice(c, 0, '')); break
    case 'deleteRow': if (r > 0) { rows.splice(r, 1); r = Math.min(r, rows.length - 1) } break
    case 'deleteCol': if (n > 1) { cols(x => x.splice(c, 1)); c = Math.min(c, n - 2) } break
    case 'rowUp': if (r > 1) move(rows, r, --r); break
    case 'rowDown': if (r > 0 && r < rows.length - 1) move(rows, r, ++r); break
    case 'moveLeft': if (c > 0) { cols(x => move(x, c, c - 1)); c-- } break
    case 'moveRight': if (c < n - 1) { cols(x => move(x, c, c + 1)); c++ } break
    case 'left': case 'center': case 'right': align[c] = op; break
    case 'sortUp': case 'sortDown': {
      const key = x => x[c].replace(/[*_`~]/g, '').trim(), num = s => number(s), body = rows.splice(1)
      const all = body.filter(x => key(x)).every(x => num(key(x)) != null)
      body.sort((a, b) => !key(a) - !key(b) || (all ? num(key(a)) - num(key(b)) : key(a).localeCompare(key(b), undefined, { numeric: true })) * (op === 'sortUp' ? 1 : -1))
      rows.push(...body)
      break
    }
  }
  const w = align.map((_, i) => Math.max(3, ...rows.map(x => [...x[i]].length))), wide = w.reduce((a, b) => a + b, 0) > 160
  const cell = (s, i) => wide ? s : align[i] === 'right' ? s.padStart(w[i] - [...s].length + s.length) : s.padEnd(w[i] - [...s].length + s.length)
  const rule = align.map((a, i) => { const d = '-'.repeat(Math.max(3, wide ? 3 : w[i]) - (a === 'center' ? 2 : a ? 1 : 0)); return { left: `:${d}`, right: `${d}:`, center: `:${d}:` }[a] ?? d })
  const line = x => `${pad}| ${x.join(' | ')} |`
  return { src: [line(rows[0].map(cell)), line(rule), ...rows.slice(1).map(x => line(x.map(cell)))].join('\n'), r, c }
}
/** 1.234,56 and 1,234.56, with a currency or percent sign, as a number; null if it is not one. */
export function number(s) {
  s = s.replace(/[€$£%\s\u00A0]|EUR|USD/g, '').replace(/^[−–]/, '-')
  if (!/^[-+]?[\d.,]+$/.test(s) || !/\d/.test(s)) return null
  const dot = s.lastIndexOf('.'), comma = s.lastIndexOf(',')
  if (dot >= 0 && comma >= 0) s = dot > comma ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.')
  else if (comma >= 0) s = /^[-+]?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.')
  else if (/^[-+]?\d{1,3}(\.\d{3})+$/.test(s) && (s.match(/\./g).length > 1)) s = s.replace(/\./g, '')
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}
/** Rows of text to a table, first row as the header. */
export function makeTable(rows) {
  const n = Math.max(...rows.map(r => r.length)), cell = s => (s ?? '').trim().replace(/\s*\n\s*/g, '<br>').replace(/(?<!\\)\|/g, '\\|')
  const [head, ...body] = rows.map(r => Array.from({ length: n }, (_, i) => cell(r[i])))
  return tableOp([head, Array(n).fill('---'), ...body].map(r => `| ${r.join(' | ')} |`).join('\n'), 'tidy', 0, 0).src
}
