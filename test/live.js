// Runs inside the real editor page, on test/notes/All.md: ./build.sh starts it. Every line is one function a user can reach.
const wait = (ms = 30) => new Promise(r => setTimeout(r, ms)), bad = [], all = eider.text()
const ok = (what, yes, seen = '') => { if (!yes) bad.push(`${what} ${JSON.stringify(seen)?.slice(0, 300)}`) }
const until = async (what, f) => { for (let i = 0; i < 60; i++) { const v = f(); if (v) return v; await wait(50) } bad.push(`never: ${what}`) }
const q = s => document.querySelector(s), qa = s => [...document.querySelectorAll(s)]
/** A short text, a selection ("a|b" is the cursor, "a[b]c" a selection), a command, the text after it. */
const load = async (t, line) => { eider.load({ text: t, dir: DIR, line }); await wait() }
async function cmd(name, before, after) {
  const a = before.indexOf('‹'), b = before.indexOf('›'), t = before.replace(/[‹›]/g, '')
  await load(t)
  view.dispatch({ selection: a < 0 ? { anchor: b } : { anchor: a, head: b - 1 } })
  eider.run(name)
  const now = eider.text()
  ok(name, now === after, now)
}

// what the page draws
view.scrollDOM.scrollTop = 0; await wait(300)
ok('table of contents', qa('.toc a').length === 5, qa('.toc a').map(a => a.textContent))
ok('highlight', q('.t-mark')?.textContent === 'a highlight')
ok('emoji', q('.i-emoji')?.textContent === '🚀')
ok('citation', qa('.i-cite').map(e => e.textContent).join('|') === '(Eisenhardt, 1989, p. 534; Yin, 2018)|Yin (2018)', qa('.i-cite').map(e => e.textContent))
ok('comment', q('.i-comment')?.textContent === 'Is this right?', q('.i-comment')?.textContent)
ok('definition', q('.dt')?.textContent === 'Term' && qa('.dd').length === 2)
ok('half done', qa('.i-task input').map(i => i.indeterminate).join() === 'false,true,false')
eider.goto('table'); await wait(200)
const boxes = qa('.table input')
boxes[1].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); await wait()
ok('tick in a table', eider.text() === all.replace('| 3 | [ ] |', '| 3 | [x] |'))
eider.reload(all)
eider.goto('code-and-diagrams'); await until('mermaid', () => q('.diagram svg'))
await until('graphviz', () => { view.scrollDOM.scrollTop += 60; return qa('.diagram svg').length > 1 || qa('.diagram svg').some(s => s.querySelector('.node ellipse')) })
await until('reference list', () => { eider.goto('references'); return qa('.refs p').length === 2 }) // again and again: diagrams still being drawn push it away
ok('ordinal', q('.refs').textContent.includes('(6th ed.)'))
ok('right to left', q('[dir=rtl]'))

// another note, edited in place
const edit = await until('embed', () => { eider.goto('embeds'); return q('.embed .bar button') })
ok('embedded text', q('.embed .static').textContent.includes('Some bold words'))
edit.click(); await wait(100)
const inner = q('.embed .cm-content').cmTile?.view ?? q('.embed .cm-content').cmView?.view ?? q('.embed .cm-content').cmView?.rootView?.view
if (inner) {
  inner.dispatch({ changes: { from: inner.state.doc.toString().indexOf('bold'), insert: 'very ' } })
  qa('.embed .bar button')[1].click()
  await until('embed saved', () => q('.embed .static')?.textContent.includes('Some very bold words'))
  const back = await until('edit again', () => q('.embed .bar button')?.textContent === 'Edit' && q('.embed .bar button')); back.click(); await wait(100)
  const again = q('.embed .cm-content').cmTile?.view ?? q('.embed .cm-content').cmView?.view ?? q('.embed .cm-content').cmView?.rootView?.view
  again.dispatch({ changes: { from: again.state.doc.toString().indexOf('very '), to: again.state.doc.toString().indexOf('very ') + 5 } })
  qa('.embed .bar button')[1].click(); await wait(300)
} else bad.push('no inner editor')
ok('the outer text is untouched', eider.text() === all)

// text commands
await cmd('highlight', 'a ‹word› b', 'a ==word== b')
await cmd('highlight', 'a ==‹word›== b', 'a word b')
await cmd('h2', 'a› line', '## a line')
await cmd('h2', '## a› line', 'a line')
await cmd('demote', '‹# a\n\ntext\n\n## b›', '## a\n\ntext\n\n### b')
await cmd('promote', '## a›', '# a')
await cmd('bullets', '‹a\nb›', '- a\n- b')
await cmd('numbered', '‹- a\n- b›', '1. a\n2. b')
await cmd('tasks', '‹1. a\n2. b›', '- [ ] a\n- [ ] b')
await cmd('quote', '‹a\nb›', '> a\n> b')
await cmd('link', 'see ‹this›', 'see [this]()')
await cmd('footnote', 'a› b', 'a[^1] b\n\n[^1]: ')
await cmd('pagebreak', 'a›', 'a\n\n\\newpage\n')
await cmd('down', '- a›\n  - a1\n- b\n', '- b\n- a\n  - a1\n')
await cmd('up', '1. a\n2. b›\n   - x\n', '1. b\n   - x\n2. a\n')
await cmd('indent', '- a\n- b›\n  - c\n', '- a\n  - b\n    - c\n')
await cmd('outdent', '- a\n  - b›\n    - c\n', '- a\n- b\n  - c\n')
await cmd('comment', 'a ‹b› c', 'a {==b==}{>><<} c')
await cmd('suggest', 'a ‹b› c', 'a {~~b~>~~} c')
await cmd('accept', 'a {~~b~>d›~~} {--x--}', 'a d {--x--}')
await cmd('reject', 'a {~~b~>d›~~} {--x--}', 'a b {--x--}')
await cmd('acceptAll', '› {++a++} {--b--}{>>c<<} {==d==}', ' a  d')
const T = '| A | B |\n| --- | ---: |\n| x | 2 |\n| y› | 10 |\n'
await cmd('table:rowAbove', T, '| A   |   B |\n| --- | --: |\n| x   |   2 |\n|     |     |\n| y   |  10 |\n')
for (const [op, test] of [['rowBelow', t => t.split('\n').length === 6], ['colLeft', t => t.split('\n')[0].split('|').length === 5], ['deleteRow', t => !t.includes('y') && t.includes('x')], ['deleteCol', t => !t.includes('A')], ['rowUp', t => t.indexOf('y') < t.indexOf('x')], ['moveRight', t => t.indexOf('B') < t.indexOf('A')], ['sortDown', t => t.indexOf('y') < t.indexOf('x')], ['center', t => /:-+:/.test(t)]]) {
  await load(T.replace('›', '')); view.dispatch({ selection: { anchor: T.indexOf('›') } }); eider.run(`table:${op}`)
  ok(`table ${op}`, test(eider.text().trimEnd() + (op === 'rowBelow' ? '\n' : '')), eider.text())
}

// folding, find, numbers, source, lock, compare
await load('# A\n\ntext\n\n## B\n\nmore\n\n- a\n  - b\n')
eider.run('foldAll'); await wait(); ok('fold', q('.cm-foldPlaceholder') && !view.dom.textContent.includes('more'), view.dom.textContent)
eider.goto('b'); await wait(60); ok('a folded heading can be reached', view.dom.textContent.includes('B'))
eider.run('unfoldAll'); await wait(); ok('unfold', !q('.cm-foldPlaceholder'))
const LOOK = { font: '', size: 16, width: 46, css: 0, plugins: [], vim: false, lines: false, number: false }
await eider.settings({ ...LOOK, number: true, lines: true }); await wait(350)
ok('numbered headings', qa('[data-n]').map(e => e.dataset.n).join() === '1', qa('[data-n]').map(e => e.dataset.n))
ok('line numbers', q('.cm-lineNumbers'))
await eider.settings({ ...LOOK, vim: true }); await wait(50); view.focus()
ok('vim', q('.cm-vim-panel, .cm-fat-cursor, .cm-vimMode'), view.dom.className)
await eider.settings(LOOK); await wait(350)
ok('settings back', !q('[data-n]') && !q('.cm-lineNumbers'))
eider.set('source', true); await wait(); ok('source', view.dom.textContent.includes('## B')); eider.set('source', false); await wait()
eider.set('lock', true); await wait(); ok('reading only', view.contentDOM.contentEditable === 'false'); eider.set('lock', false); await wait()
ok('compare', eider.compare(eider.text().replace('text', 'old words').replace('- a\n', '')) === 2)
await wait(100); ok('compare shows it', q('.cm-deletedChunk, .cm-deletedLine, .cm-deletedText'))
eider.compare(null); await wait(); ok('compare ends', !q('.cm-deletedChunk'))
eider.run('find'); await wait(); ok('find and replace', q('.cm-search [name=replace]')); q('.cm-search [name=close]')?.click()

// links, headings, completion, pictures, paste
await load('# Old name\n\nSee [x](#old-name) and [[#Old name]].\n'); eider.renameHeading(1, 'New one')
ok('rename heading', eider.text() === '# New one\n\nSee [x](#new-one) and [[#New one]].\n', eider.text())
view.focus()
async function complete(typed, want) {
  await load('\n\ntext\n'); view.focus()
  for (const c of typed) { view.dispatch(view.state.replaceSelection(c), { userEvent: 'input.type' }); view.dispatch({ userEvent: 'input.type' }) }
  view.dispatch({ changes: { from: typed.length, insert: '' } })
  view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, bubbles: true }))
  await until(`completion ${typed}`, () => qa('.cm-tooltip-autocomplete li').some(l => l.textContent.includes(want)))
}
await complete('[[Oth', 'Other'); await complete('#top', 'topic'); await complete('[@eis', 'eisenhardt1989'); await complete(':rock', 'rocket')
function paste(type, data, file) {
  const d = new DataTransfer()
  if (file) d.items.add(file); else for (const [k, v] of Object.entries(data)) d.setData(k, v)
  view.contentDOM.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }))
}
await load(''); paste('', { 'text/html': '<h2>Hi</h2><p>a <b>bold</b> <a href="https://x.org">link</a></p><ul><li>one</li></ul>', 'text/plain': 'Hi' }); await wait()
ok('paste from a web page', eider.text().trim() === '## Hi\n\na **bold** [link](https://x.org)\n\n- one', eider.text())
await load(''); paste('', { 'text/plain': 'a\tb\n1\t2' }); await wait(); ok('paste from a spreadsheet', /\| a +\| b +\|\n\|[ -]+\|[ -]+\|\n\| 1 +\| 2 +\|/.test(eider.text()), eider.text())
await load('see this'); view.dispatch({ selection: { anchor: 4, head: 8 } }); paste('', { 'text/plain': 'https://x.org/a' }); await wait(); ok('paste a link on a word', eider.text() === 'see [this](https://x.org/a)', eider.text())
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), c => c.charCodeAt(0))
await load(''); paste('', null, new File([png], 'dot (1).png', { type: 'image/png' })); await until('paste a picture', () => eider.text() === '![](assets/dot%20%281%29.png)')
await until('its picture', () => q('.i-image img')?.naturalWidth === 1)

await load('![[icon.png|40]]'); await until('a picture found by its name', () => q('.i-image img')?.naturalWidth === 64 && q('.i-image img').width === 40)

await load('![[Loop]]'); await until('notes that embed each other', () => q('.embed .static')?.textContent.includes('round and'))

// WebKit reports no hover in a window that is not in front, so the page is told there is one
const matches = Element.prototype.matches
Element.prototype.matches = function (s) { return s === ':hover' || matches.call(this, s) }
await load('see [[Other]] here')
q('[data-wiki]').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
await until('preview of a link', () => q('.peek')?.textContent.includes('Second part'))
q('.cm-content').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
ok('the preview goes away', !q('.peek'))
Element.prototype.matches = matches

// the last state is for the picture
await load('[down](#days)\n\n' + 'x\n\n'.repeat(200) + '<a id="days"></a>**Days** end\n'); eider.goto('#days'); await wait(60)
ok('a link reaches an anchor, and the anchor stays out of sight', q('.cm-content').textContent.includes('Days end') && !q('.cm-content').textContent.includes('<a id'), q('.cm-content').textContent.slice(-80))
await load(all); eider.goto('text'); await wait(500)
if (bad.length) throw new Error(`${bad.length} failed\n${bad.join('\n')}`)
return 'pass live: every editor function'
