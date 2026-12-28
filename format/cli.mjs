#!/usr/bin/env node
// node cli.mjs check|fix|md|html FILE, or: node cli.mjs confirm FILE BLOCK PERSON
import { readFileSync, writeFileSync } from 'node:fs'
import { parse, asMarkdown, toHtml, summary, addIds, check, apply, today } from './eider.mjs'

const [command, file, id, who] = process.argv.slice(2), stop = s => { console.error(s); process.exit(1) }
if (!['check', 'fix', 'md', 'html', 'confirm'].includes(command) || !file) stop('usage: cli.mjs check|fix|md|html FILE, or confirm FILE BLOCK PERSON')
const text = readFileSync(file, 'utf8'), doc = parse(text), crlf = text.includes('\r\n')
const save = t => writeFileSync(file, crlf ? t.replace(/\n/g, '\r\n') : t), plain = crlf ? text.replace(/\r\n/g, '\n') : text
for (const e of doc.errors) console.error(`${file}:${e.line}: ${e.message}`)
if (command === 'check') for (const w of doc.warnings) console.error(`${file}:${w.line}: ${w.message}`)
if (doc.errors.length) stop(`${doc.errors.length} ${doc.errors.length === 1 ? 'error' : 'errors'}, nothing written`)
if (command === 'check') console.log(summary(doc))
if (command === 'md') process.stdout.write(asMarkdown(text))
if (command === 'html') process.stdout.write(toHtml(doc))
if (command === 'fix') save(addIds(plain))
if (command === 'confirm') {
  const block = doc.blocks.find(b => b.id === id)
  if (!block) stop(`there is no block "${id}"`)
  if (!Object.hasOwn(doc.people, who ?? '')) stop(`"${who}" is not declared in the file`)
  save(apply(plain, check(plain, block.line, { id: who }, today())))
}
