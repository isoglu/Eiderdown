// node test.mjs [folder]: the dialect's own checks, then every .md in a folder: byte-exact round trip, cell offsets, rendering
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { EditorState } from '@codemirror/state'
import { markdownLanguage } from '@codemirror/lang-markdown'
import { open, diff } from './src/text.js'
import { toHTML, inlineHTML, tableCells, props, split, slug, numbers, anchors, outline } from './src/md.js'
import { parseBib } from './src/cite.js'
import { tableOp, makeTable, number } from './src/table.js'
import { section, expand } from './src/embed.js'
import { fromTabs } from './src/paste.js'
import { dialect } from './src/syntax.js'
import { asMarkdown } from '../format/eider.mjs'

const parser = markdownLanguage.parser.configure(dialect)
const names = s => { const out = []; parser.parse(s).iterate({ enter: n => { out.push(n.name) } }); return out }
const state = t => { const f = open(t); return { f, s: EditorState.create({ doc: f.doc, extensions: EditorState.lineSeparator.of(f.separator) }) } }
const back = ({ f, s }) => f.bom + s.sliceDoc()

for (const t of ['', '\n', 'a\r\nb\r\n', 'a\r\nb\nc\r', '\uFEFFx\r\ny', 'a\rb', '😀\r\n\r\n']) assert.equal(back(state(t)), t)
for (const [a, b] of [['a\r\nb\r\nc', 'a\r\nX\r\nc'], ['one\ntwo\nthree', 'one\nthree'], ['a\r\nb', 'a\r\nb\r\nb'], ['😀x', '😁x'], ['', 'x'], ['aaa', 'aa'], ['a\r\n\r\nb', 'a\r\nb']]) {
  const { s, f } = state(a), c = diff(a, b, f.separator)
  assert.equal(s.update({ changes: { ...c, insert: s.toText(c.insert) } }).state.sliceDoc(), b)
}
// both engines must agree on what is math, and money is not math
for (const [t, yes] of [['costs $5 and $10', false], ['$x$', true], ['from $5 billion ($3 net)', false], ['$\\frac{a}{b}$ is', true], ['\\$x$', false], ['$ x$', false]]) {
  assert.equal(names(t).includes('InlineMath'), yes, t)
  assert.equal(inlineHTML(t).includes('katex'), yes, t)
}
for (const [t, yes] of [['$$\nx\n$$', true], ['$$\nx\n\nnot math', false], ['a\n$$x$$\nb', true]]) {
  assert.equal(names(t).includes('BlockMath'), yes, t)
  assert.equal(toHTML(t).includes('class="math"'), yes, t)
}
for (const [t, yes] of [['---\na: 1\n---\n# H', true], ['---\n\nText\n\n---', false], ['---\na: 1\nno end', false]]) {
  assert.equal(names(t).includes('FrontMatter'), yes, t)
  assert.equal(!!split(t).front, yes, t)
}
assert.deepEqual(props('---\na: "x: y"\nb:\n  - 1\n  - 2\nc: >\n  long\n  text\n---'), [['a', 'x: y'], ['b', '1, 2'], ['c', 'long text']])
const T = '| a | b\\|c |  |\n|---|:-:|--:|\n| 1 |  | `x` |\n| 2 |'
const cells = tableCells(T)
for (const r of [cells.head, ...cells.rows]) for (const c of r) assert.equal(T.slice(c.from, c.to), c.text)
assert.deepEqual([cells.head.map(c => c.text), cells.rows.map(r => r.map(c => c.text)), cells.align], [['a', 'b\\|c', ''], [['1', '', '`x`'], ['2']], ['', 'center', 'right']])
assert.match(toHTML('- [x] done'), /class="task".*checked/s)
assert.match(toHTML('> [!NOTE]\n> hi'), /callout-note.*<strong>Note<\/strong>/s)
assert.match(toHTML('[[A b|c]]'), /data-wiki="A b">c</)
assert.equal(slug('Was ist „Goodharts Gesetz“?'), 'was-ist-goodharts-gesetz')

// one dialect, two engines: what the editor marks must be what the renderer draws
for (const [t, node, html] of [
  ['a ==b *c*== d', 'Highlight', '<mark>b <em>c</em></mark>'], ['a == b == c', null, null], ['x === y === z', null, null],
  ['{++new++}', 'Critic', '<ins class="critic">new</ins>'], ['{~~a~>b~~}', 'Critic', '<del class="critic">a</del><ins class="critic">b</ins>'], ['{>>why<<}', 'Critic', 'class="comment">why<'],
  ['see #topic/sub now', 'Tag', 'class="tag">#topic/sub<'], ['colour #F3F1EC and #fff', null, null], ['issue #123', null, null], ['a#b', null, null], ['#2026goals', 'Tag', 'class="tag"'],
  [':rocket: go', 'Emoji', '🚀'], ['at 10:30:45', null, null], [':nonsense_x:', null, null],
  ['a %%hidden%% b', 'Hidden', '<p>a  b</p>'], ['text ^abc-1', 'BlockId', 'id="^abc-1">text<'], ['2^10', null, null], ['- [/] half', 'TaskMarker', 'class="part"'],
]) {
  const extra = names(t).filter(n => /^(Highlight|Critic|Tag|Emoji|Hidden|BlockId|TaskMarker)$/.test(n))
  assert.deepEqual([...new Set(extra)], node ? [node] : [], t)
  if (html) assert.ok(toHTML(t).includes(html), `${t} → ${toHTML(t)}`)
  else assert.ok(!/<mark|class="(tag|comment|critic)/.test(toHTML(t)) && !/\p{Extended_Pictographic}(?<!\d)/u.test(toHTML(t)), t)
}
assert.match(toHTML('Term\n: What it means'), /<dt>Term<\/dt>\s*<dd>What it means/)
assert.ok(!toHTML('This is an ordinary sentence that was wrapped by hand at eighty columns\n: and goes on').includes('<dl>'))
for (const b of ['\\newpage', '<!-- pagebreak -->', '<div style="page-break-after: always;"></div>']) assert.match(toHTML(`a\n\n${b}\n\nb`), /class="pagebreak"/, b)
assert.match(toHTML('[TOC]\n\n# A b'), /class="toc"><a href="#a-b"/)
assert.deepEqual(numbers([1, 2, 3, 3, 2]), ['', '1', '1.1', '1.2', '2'])
assert.deepEqual(numbers([1, 2, 1]), ['1', '1.1', '2'])
assert.match(toHTML('![a|300](x.png)'), /width="300"/)
assert.match(toHTML('![[x.png|120]]'), /src="x\.png" alt="" width="120"/)
assert.ok(!toHTML('![Figure 12](x.png)').includes('width'))
assert.equal((toHTML('$\\newcommand{\\R}{\\mathbb{R}}$ and $\\R$').match(/katex-error/g) ?? []).length, 0)
assert.match(toHTML('| a |\n|---|\n| [x] done |'), /<td><input type="checkbox" disabled checked>/)

assert.equal(toHTML('a ==b== {--c--}{++d++}{>>e<<} %%f%%\n\n> [!todo]\n> g\n\nh', { clean: true }).replace(/\s+/g, ' ').trim(), '<p>a b d </p> <p>h</p>')
const bib = parseBib(`@string{jm = "Journal of M"} @comment{x}
@article{mu20, author = {M{\\"u}ller, Anna-Lena and van der Berg, Jan and Li, Wei}, title={On {Trust}}, journal=jm, volume=3, number=2, pages={10--20}, year=2020, doi={10.1/x}}
@book{who, author={{World Health Organization}}, title="Health {"}all{"}", publisher={WHO}, year={2019}}
@article{two, author={Jan van der Berg and Doe, J.}, title={T}, year=1999} @article{broken`)
const c = t => /class="cite">([^<]*)</.exec(toHTML(t, { bib }))?.[1]
assert.equal(c('[see @mu20, p. 3; @who]'), '(see Müller et al., 2020, p. 3; World Health Organization, 2019)')
assert.equal(c('@two say'), 'van der Berg and Doe (1999)')
assert.equal(c('[-@two]'), '(1999)')
assert.equal(c('[@two; @nobody]'), '(van der Berg &amp; Doe, 1999; nobody?)')
assert.equal(c('[@nobody]'), undefined)
assert.equal(c('mail me@two.com'), undefined)
assert.match(toHTML('[@mu20]', { bib }), /References<\/h2><p>Müller, A\.-L\., van der Berg, J\., &amp; Li, W\. \(2020\)\. On Trust\. <em>Journal of M<\/em>, <em>3<\/em>\(2\), 10–20\. <a href="https:\/\/doi\.org\/10\.1\/x">/)
assert.ok(!toHTML('[@mu20]').includes('References'))

const G = '| n | v |\n|---|--:|\n| b | 1.200,50 € |\n| a | 30,00 € |\n| c |  |'
const op = (o, r, c) => tableOp(G, o, r, c).src.split('\n').map(l => l.split('|').slice(1, -1).map(s => s.trim()))
assert.deepEqual(op('sortUp', 1, 1).slice(2).map(r => r[0]), ['a', 'b', 'c'])
assert.deepEqual(op('sortDown', 1, 0).slice(2).map(r => r[0]), ['c', 'b', 'a'])
assert.deepEqual(op('colRight', 0, 0).map(r => r.length), [3, 3, 3, 3, 3])
assert.deepEqual(op('moveLeft', 0, 1)[0], ['v', 'n'])
assert.deepEqual(op('deleteRow', 1, 0).slice(2).map(r => r[0]), ['a', 'c'])
assert.deepEqual(op('deleteCol', 1, 0).map(r => r[0]), ['v', '---------:', '1.200,50 €', '30,00 €', ''])
assert.equal(tableOp('| a\\|b |\n|---|\n| x |', 'rowBelow', 1, 0).src, '| a\\|b |\n| ---- |\n| x    |\n|      |')
assert.deepEqual(['1.234,56', '1,234.56', '12%', '−3', '1.5', '1,5', 'v1', ''].map(number), [1234.56, 1234.56, 12, -3, 1.5, 1.5, null, null])
assert.equal(fromTabs('a\tb\r\n1\t2\r\n'), '| a   | b   |\n| --- | --- |\n| 1   | 2   |')
assert.equal(fromTabs('one line\twith a tab'), null)

const N = '---\na: 1\n---\n# A\nintro\n\n## B\ntext one\nline two ^q1\n\n## C\nend\n'
const cut = a => { const s = section(N, a); return s && N.slice(s.from, s.to) }
assert.deepEqual([cut('B'), cut('^q1'), cut('C'), cut('nope'), cut('').startsWith('# A')], ['## B\ntext one\nline two ^q1', 'text one\nline two ^q1', '## C\nend', null, true])
const notes = { n: { path: '/x y/n.md', text: 'N ![i](i.png)\n\n![[loop]]' }, loop: { path: '/loop.md', text: '![[loop]]' } }
assert.equal((await expand('a\n![[n]]\n![[gone]]\n```\n![[n]]\n```', async k => notes[k] ?? null)).replace(/\n+/g, '\n'), 'a\nN ![i](/x%20y/i.png)\n![[loop]]\n![[gone]]\n```\n![[n]]\n```')

// In the Markdown copy of an .eider file every link inside the document finds its place, on the page and in the editor's list of headings.
const copy = asMarkdown('@eider 0.1\n  title: T\n@source s  S\n@section Über uns, {bold: 2}\n  id: a\n  from: s\n{link #a: up} {link #b: down} {link #c: code}\n  id: p\n@item One\n  id: b\n@code\n  id: c\n  | x'), page = toHTML(copy)
const hrefs = [...page.matchAll(/href="#([^"]+)"/g)].map(m => decodeURIComponent(m[1])).filter(h => !/^fn/.test(h))
assert.deepEqual(hrefs, ['über-uns-2', 'b', 'c'])
for (const h of hrefs) assert(page.includes(` id="${h}"`), h)
assert.equal(anchors(outline(copy.split('\n')))[1].id, hrefs[0])

if (process.argv[2]) {
  const part = +(process.argv[3] ?? 0), of = +(process.argv[4] ?? 1), seen = new Set()
  let n = 0, tables = 0, slow = [0, '']
  readdirSync(process.argv[2], { recursive: true }).filter(f => /\.md$/i.test(f) && !/node_modules|\.git\//.test(f)).sort().forEach((f, i) => {
    if (i % of !== part) return
    let t
    try { t = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(`${process.argv[2]}/${f}`)) } catch { return }
    assert.equal(back(state(t)), t, f)
    const start = performance.now()
    toHTML(t)
    const ms = performance.now() - start
    if (ms > slow[0]) slow = [Math.round(ms), f]
    parser.parse(t).iterate({ enter(node) {
      if (node.name !== 'Table') return
      const src = t.slice(node.from, node.to), c = tableCells(src)
      for (const r of [c.head, ...c.rows]) for (const x of r) assert.equal(src.slice(x.from, x.to), x.text, f)
      tables++
    } })
    n++
  })
  console.log(`part ${part}: ${n} files byte-exact, ${tables} tables, slowest render ${slow[0]} ms (${slow[1]})`)
}
console.log('ok')
