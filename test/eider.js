// Runs inside the real editor page, on format/example.eider: ./build.sh starts it. What a user can do with a .eider file.
const wait = (ms = 30) => new Promise(r => setTimeout(r, ms)), bad = [], all = eider.text()
const ok = (what, yes, seen = '') => { if (!yes) bad.push(`${what} ${JSON.stringify(seen)?.slice(0, 420)}`) }
const q = s => document.querySelector(s), qa = s => [...document.querySelectorAll(s)], me = 'Jo Lind'
const load = async (text, lock = false) => { eider.load({ text, dir: DIR, eider: true, me, lock }); view.focus(); await wait() }
const at = s => { const i = view.state.doc.toString().indexOf(s); if (i < 0) throw Error(`not there: ${s}`); return i }
const cursor = (a, b = a) => view.dispatch({ selection: { anchor: a, head: b } })
const key = (key, more = {}) => view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode: { Enter: 13, Backspace: 8, Delete: 46, ArrowDown: 40, ArrowUp: 38, ArrowRight: 39, ArrowLeft: 37 }[key], bubbles: true, cancelable: true, ...more }))
const type = s => { for (const c of s) view.dispatch(view.state.replaceSelection(c), { userEvent: 'input.type' }) }
const is = (what, want) => ok(what, eider.text() === want, eider.text())
const file = body => `@eider 0.1\n  title: T\n  by: claude\n@ai claude  Claude\n@source s  A source\n@value n = 12 %\n  from: s, page 1\n\n${body}`
const clip = (name, data) => { const d = new DataTransfer(); for (const [k, v] of Object.entries(data ?? {})) d.setData(k, v); view.contentDOM.dispatchEvent(new ClipboardEvent(name, { clipboardData: d, bubbles: true, cancelable: true })); return d }

// what the page shows
await load(file('@section Results\n  id: r1\n\nUp {n}, {bold: more} than \\{planned\\}.\n  id: r2\n  from: s, page 4\n  note: claude 2026-12-26 Look here\n@step One\n@step Two\n@table Caption\n  | a | b\n  | 1 | {n}\n')); view.contentDOM.blur(); await wait()
const line = s => qa('.cm-line').find(l => l.textContent.includes(s))
ok('heading', line('Results').classList.contains('h2') && !line('Results').textContent.includes('@'), line('Results')?.textContent)
ok('text', line('planned').textContent.endsWith('Up 12 %, more than {planned}.'), line('planned').textContent)
ok('margin', ['Written by Claude', 'From A source: page 4', 'Not checked', 'Claude: Look here', 'Mark as checked'].every(s => line('planned').querySelector('aside').textContent.includes(s)), line('planned').querySelector('aside').textContent)
ok('the lines behind the margin are folded', !q('.cm-content').textContent.includes('id: r2'))
ok('steps and table', qa('.i-mark').map(e => e.textContent).join() === '1.,2.' && q('.own .table td:last-child').textContent === '12 %' && q('.own .table caption').textContent === 'Caption')
ok('head', q('.meta h1').textContent === 'T' && q('.meta summary').textContent === '1 AI, 1 source, 1 value', q('.meta')?.textContent)
ok('margin beside the text', (() => { const a = line('planned').querySelector('aside').getBoundingClientRect(), t = line('planned').querySelector('.strong').getBoundingClientRect(); return a.left > t.right && a.top - t.top < 12 })())
// the check
const before = eider.text(), press = s => { const b = line(s).querySelector('aside button'); b?.click(); return b }
press('planned'); await wait()
ok('check', /\n@person jo  Jo Lind\n@source/.test(eider.text()) && /  note: .*\n  checked: jo \d{4}-\d\d-\d\d [0-9a-f]{8}\n/.test(eider.text()), eider.text())
ok('checked in the margin', q('aside.person .ok').textContent.startsWith('Checked by Jo Lind, ') && !line('planned').querySelector('button'), line('planned').querySelector('aside').textContent)
view.focus(); cursor(at('planned')); type('well '); await wait()
ok('an edit outdates it', line('well').querySelector('.old')?.textContent.startsWith('Changed since Jo Lind') && press('well').textContent === 'Check again'); await wait()
ok('one check per person', eider.text().match(/checked: jo/g).length === 1 && !!q('aside.person'))
q('.own .table').closest('.own').querySelector('button').click(); await wait()
ok('check of a table', /@table Caption\n  checked: jo .*\n  \| a/.test(eider.text()), eider.text())
for (let i = 0; i < 9; i++) eider.run('undo'); is('undo', before)
await load(before, true); ok('no button in Reading Only', !q('aside button') && !!q('aside'))
// Enter
const A = 'One two.\n  id: a\n  from: s\n'
await load(file(A + '\nB')); cursor(at('two') + 4); key('Enter'); type('New'); is('a new paragraph gets its writer', file('One two.\n  id: a\n  from: s\n\nNew\n  by: jo\n\nB').replace('Claude\n@s', 'Claude\n@person jo  Jo Lind\n@s'))
ok('the cursor stays in the text', view.state.selection.main.head === at('New') + 3, view.state.selection.main.head)
await load(file(A)); cursor(at('two')); key('Enter'); is('split', file('One \n  id: a\n  from: s\n\ntwo.\n')); ok('cursor after a split', view.state.selection.main.head === at('two.'))
await load(file(A)); cursor(at('One')); key('Enter'); is('Enter at the start', file('\n' + A))
await load(file('@item One\n  id: a')); cursor(at('One') + 3); key('Enter'); type('Two'); is('next item', file('@item One\n  id: a\n@item Two\n  by: jo').replace('Claude\n@s', 'Claude\n@person jo  Jo Lind\n@s'))
await load(file('@item One\n@item ')); cursor(view.state.doc.length); key('Enter'); is('out of the list', file('@item One\n'))
await load(file('@table T\n  | a')); cursor(view.state.doc.length); key('Enter'); is('next row', file('@table T\n  | a\n  | '))
// deleting
const B = '\nThree.\n  id: b\n  from: s, page 9\n'
await load(file(A + B)); cursor(at('Three')); key('Backspace'); is('two paragraphs become one', file('One two.Three.\n  id: a\n  from: s\n  from: s, page 9\n'))
await load(file(A + B)); cursor(at('two.') + 4); key('Delete'); is('the same with Delete', file('One two.Three.\n  id: a\n  from: s\n  from: s, page 9\n'))
await load(file(A + B)); cursor(at('two'), at('ree')); view.dispatch(view.state.replaceSelection(''), { userEvent: 'delete.selection' }); is('a selection across two', file('One ree.\n  id: a\n  from: s\n  from: s, page 9\n'))
await load(file(A + B)); cursor(at('One'), at('two.') + 4); view.dispatch(view.state.replaceSelection(''), { userEvent: 'delete.selection' }); is('an emptied paragraph takes its lines along', file('\n' + B))
await load(file(A + '\n' + B)); cursor(at('two.') + 4 + 19); key('Backspace'); is('an empty line', file(A + B))
await load(file('@section X\n  level: 2')); cursor(at('X')); key('Backspace'); is('a heading becomes text', file('X'))
// moving about
await load(file(A + B).trimEnd()); view.dispatch({ selection: { anchor: view.state.doc.length }, userEvent: 'select' }); ok('the end is the end of the text', view.state.selection.main.head === at('Three.') + 6, view.state.selection.main.head)
cursor(at('two.') + 4); key('ArrowRight'); ok('right goes past the folded lines', view.state.selection.main.head === at('\nThree'), view.state.selection.main.head)
key('ArrowLeft'); ok('and back', view.state.selection.main.head === at('two.') + 4, view.state.selection.main.head)
cursor(at('One')); key('ArrowDown'); key('ArrowDown'); ok('down', view.state.selection.main.head === at('Three'), view.state.selection.main.head); key('ArrowUp'); key('ArrowUp'); ok('up', view.state.selection.main.head === at('One'), view.state.selection.main.head)
line('One').querySelector('aside').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); await wait(); ok('a click on the margin opens its lines', document.hasFocus() ? q('.cm-content').textContent.includes('id: a') : true)
// copying
const all2 = file('Up {n}, {bold: more}.\n  id: a\n  from: s\n  note: claude 2026-12-26 Secret\n\n@item Two')
await load(all2); cursor(at('Up'), view.state.doc.length); ok('other programs get the text only', clip('copy').getData('text/plain') === 'Up 12 %, more.\n\nTwo', clip('copy').getData('text/plain'))
cursor(at('Up'), at('more}.') + 6); const d = clip('cut'); cursor(view.state.doc.length); key('Enter'); key('Enter'); clip('paste', { 'text/plain': d.getData('text/plain') }); is('a moved paragraph keeps its lines', file('\n\n@item Two\nUp {n}, {bold: more}.\n  id: a\n  from: s\n  note: claude 2026-12-26 Secret'))
await load(file('')); cursor(view.state.doc.length); clip('paste', { 'text/plain': 'a {b}\n\n  @c' }); is('pasted text stays text', file('a \\{b\\}\n  by: jo\n\n\\@c\n  by: jo').replace('Claude\n@s', 'Claude\n@person jo  Jo Lind\n@s'))
// marks, mistakes, ways out
await load(file(A)); cursor(at('two'), at('two') + 3); eider.run('bold'); is('bold', file(A.replace('two', '{bold: two}')))
await load(file('A {x}\n  form: s\n')); view.contentDOM.blur(); await wait()
ok('mistakes are told', qa('.mistake').map(e => e.textContent).join('|').startsWith('Line 9: the value "x" is not declared|Line 10: "form" is not known here') && !q('.own button'), qa('.mistake').map(e => e.textContent))
let said = ''; try { eider.markdown() } catch (e) { said = e.message } ok('nothing leaves with a mistake', said.includes('mistake in line 9'), said)
await load(all2); ok('Markdown', eider.markdown() === '# T\n\nUp 12 %, **more**.[^s]\n\n- Two\n\n[^s]: A source\n', eider.markdown())
cursor(0); ok('rich text', eider.rich().includes('<strong>more</strong>') && !eider.rich().includes('Secret'), eider.rich())
eider.set('source', true); ok('source', q('.cm-content').textContent.includes('  id: a') && !q('aside')); eider.set('source', false); ok('and back', !!q('aside'))
type('x'); eider.compare(all2); ok('changes show the source', !q('aside') && !!q('.cm-changedLine, .cm-inlineChangedLine')); eider.compare(null); ok('and end', !!q('aside'))
await load('# Markdown'); ok('not our format', q('.mistake')?.textContent.includes('must start with') || document.activeElement === view.contentDOM, q('.cm-content').textContent)
const big = file(Array.from({ length: 1500 }, (_, i) => `Paragraph ${i} with some words in it, {bold: as usual}, and {n}.\n  id: p${i}\n  from: s, page ${i}\n`).join('\n')); await load(big)
const t = performance.now(); cursor(at('Paragraph 700')); for (let i = 0; i < 10; i++) type('x'); const ms = (performance.now() - t) / 10
// the last state is for the picture
eider.load({ text: all, dir: DIR, eider: true, me }); await wait(300); press('This is an invented example'); await wait(200); view.contentDOM.blur()
if (bad.length) throw new Error(`${bad.length} failed\n${bad.join('\n')}`)
return `pass eider: margin, check, typing, copying, mistakes, ways out; a keystroke in 1500 paragraphs takes ${ms.toFixed(0)} ms`
