// Runs the reader against what the spec promises: node check.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { parse, toMarkdown, asMarkdown, toHtml, addIds, check, apply, me, sha256 } from './eider.mjs'

const spec = readFileSync(new URL('SPEC.md', import.meta.url), 'utf8').match(/```\n(@eider[\s\S]*?)```/)[1]
const clean = t => { const d = parse(t); assert.deepEqual(d.errors, []); return d }
const confirm = (t, id, who, date) => apply(t, check(t, parse(t).blocks.find(b => b.id === id).line, { id: who }, date))
const errors = t => parse('@eider 0.1\n' + t).errors.map(e => `${e.line} ${e.message}`)

// The example in the spec is valid, and its check holds.
let d = clean(spec)
assert.deepEqual(d.warnings, [])

// The check notices a new wording, a new value and a new source, and ignores a move and a bold word.
const outdated = t => clean(t).warnings.some(w => w.message.startsWith('changed since mara'))
assert(outdated(spec.replace('Revenue rose', 'Revenue fell')))
assert(outdated(spec.replace('growth = 12', 'growth = 14')))
assert(outdated(spec.replace('audit, page 4\n  checked', 'audit, page 5\n  checked')))
assert(!outdated(spec.replace('Revenue rose', '{bold: Revenue} rose')))
const moved = spec.split('\n\n'); assert(!outdated([moved[0], moved[2], moved[1]].join('\n\n')))
assert(!outdated(confirm(spec.replace('Revenue rose', 'Revenue fell'), 'r2', 'mara', '2026-12-26')))
assert.equal(confirm(spec, 'r2', 'mara', '2026-12-26').match(/checked: mara/g).length, 1)
const table = confirm('@eider 0.1\n@ai c  C\n@table T\n  id: t\n  | a\n  | b\n', 't', 'c', '2026-12-26')
assert.match(table, /id: t\n  checked: c 2026-12-26 [0-9a-f]{8}\n  \| a\n  \| b\n$/); assert.equal(clean(table).warnings.length, 0)
assert(!toHtml(clean(table)).includes('class="ok"') && toHtml(clean(spec)).includes('class="ok"')) // an AI check never looks like a person's

// Our own SHA-256 agrees with the standard one, at every length around a chunk's edge.
for (let n = 0; n < 200; n++) { const t = randomBytes(n).toString('base64').slice(0, n) + 'ü€😀'.slice(0, n % 5); assert.equal(sha256(t), createHash('sha256').update(new TextEncoder().encode(t)).digest('hex')) }

// Whoever checks is found by name, or declared once under an id that is free.
assert.deepEqual(me(clean(spec), 'mara lind'), { id: 'mara', name: 'mara lind' })
assert.equal(me(clean(spec), 'Mara Olsen').id, 'mara-2'); assert.equal(me(parse('@eider 0.1'), 'Élodie Ü').id, 'elodie'); assert.equal(me(parse('@eider 0.1'), '李').id, 'me')
const signed = t => { const d = parse(t), who = me(d, 'Jo Lind'); return apply(t, check(t, d.blocks.at(-1).line, who, '2026-12-26')) }
assert.match(signed(spec), /@ai claude  Claude\n@person jo  Jo Lind\n|@person mara .*\n@person jo  Jo Lind\n/)
assert.equal(clean(signed(signed(spec))).blocks.at(-1).checked.filter(c => c.who === 'jo').length, 1)
assert.match(signed('@eider 0.1\n\nOnly text'), /^@eider 0\.1\n@person jo  Jo Lind\n\nOnly text\n  checked: jo 2026-12-26 [0-9a-f]{8}$/)
assert.throws(() => check('@eider 0.1\nA {x}', 2, { id: 'jo' }, '2026-12-26'), /error/)
assert.throws(() => asMarkdown('@eider 0.1\nA {x}'), /^Error: This file has a mistake in line 2: the value "x" is not declared\.$/)

// Every mistake is reported with its line; nothing is guessed.
for (const [text, expected] of [
  ['@heading x', /^2 "@heading" is not known/], [' one space', /^2 /], ['Text\n   three: spaces', /^3 expected two spaces/], ['Text\n\tid: a', /^3 /],
  ['Text\n  autor: x', /^3 "autor" is not known here/], ['A\n  id: a\nB\n  id: a', /^4 the id "a" is used twice/], ['A\n  id: a\n  id: b', /^4 "id" is given twice/],
  ['A {bold: b', /never closed/], ['A } b', /without "\{"/], ['A {nope}', /"nope" is not declared/], ['A {Bold: x}', /not a known bracket/], ['A {bold: x }', /space at its edges/],
  ['A {link #zz: b}', /does not exist/], ['A {link javascript:alert(1): b}', /only web/], ['@source s  S\n  link: javascript:alert(1)', /^2 only web/],
  ['A\n  from: nobody', /^3 the source "nobody"/], ['A\n  by: nobody', /the writer "nobody"/], ['A\n  by: constructor', /not declared/],
  ['@person p  P\nA\n  checked: p 2026-02-30 00000000', /^4 expected/], ['@person p  P\nA\n  checked: p 2026-12-20', /^4 expected/],
  ['@table T\n  | a | b\n  | 1', /^4 1 cells, but the header has 2/], ['@table T', /has no lines/], ['@image a.png', /its description/], ['  id: a', /^2 "id" is not known here/],
]) assert.match(errors(text)[0] ?? 'no error', expected, text)
assert.equal(errors('@x\n@y\nfine\n  z: 1').length, 3)
assert.match(parse('# Markdown').errors[0].message, /must start with/)

// Fences inside code cannot break anything, and Markdown special characters stay text.
d = clean('@eider 0.1\n@code md\n  | ```js\n  |   a|b\n  |\n  | ```\n\n1. not *a* list with {code: a`b} and \\{x\\} &amp;\n\\@mail\n@table\n  | a | b\n  | x \\| y | <i>')
assert.equal(toMarkdown(d), '````md\n```js\n  a|b\n\n```\n````\n\n1\\. not \\*a\\* list with `` a`b `` and {x} \\&amp;\n\n@mail\n\n| a | b |\n| --- | --- |\n| x \\| y | \\<i\\> |\n\n')
assert(toHtml(d).includes('&#60;i&#62;') && !toHtml(d).includes('<i>'))
const twice = toMarkdown(clean(spec + '\nOther\n  from: audit, page 9\nMore\n  from: audit, page 4\n'))
assert.match(twice, /Other\[\^audit-2\]\n\nMore\[\^audit\]/); assert.match(twice, /\[\^audit\]: .* page 4\n\[\^audit-2\]: .* page 9\n$/)
assert(!/mara|claude/i.test(twice))
assert.match(toMarkdown(clean(spec)), /Revenue rose by 12 %, \*\*more than planned\*\*\.\[\^audit\]/)

// A link inside the document still leads somewhere in the copy: to a heading by its name, to anything else by an anchor.
d = clean('@eider 0.1\n  title: Next\n@section Next: {code: x}\n  id: a\nGo {link #a: up}, {link #t: there}, {link #next: here}, {link #c: down}.\n  id: next\n@table\n  id: t\n  | a\n  | {link #i: b}\n@item {bold: One}\n  id: i\n@code\n  id: c\n  | x')
assert.equal(toMarkdown(d), '# Next\n\n## Next: `x`\n\n<a id="next-1"></a>Go [up](#next-x), [there](#t), [here](#next-1), [down](#c).\n\n<a id="t"></a>\n\n| a |\n| --- |\n| [b](#i) |\n\n- <a id="i"></a>**One**\n\n<a id="c"></a>\n\n```\nx\n```\n\n')

// Missing ids are added once and nothing else changes.
const bare = '@eider 0.1\nOne\n@table T\n  | a\n  | b\n@item Two\n', full = addIds(bare)
assert.equal(clean(full).warnings.length, 0); assert.equal(addIds(full), full)
assert.equal(full.replace(/  id: \w{5}\n/g, ''), bare)
console.log('pass format')
