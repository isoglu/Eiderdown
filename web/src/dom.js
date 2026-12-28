// The only way rendered Markdown reaches a page: sanitised, images resolved, code coloured, diagrams drawn.
import DOMPurify from 'dompurify'
import { languages } from '@codemirror/language-data'
import { LanguageDescription } from '@codemirror/language'
import { highlightCode, classHighlighter } from '@lezer/highlight'
import { parseBib } from './cite.js'
import { split, props } from './md.js'
import { asMarkdown } from '../../format/eider.mjs'

export const post = m => window.webkit?.messageHandlers.eider?.postMessage(m)
const waiting = new Map()
let asked = 0
/** A question to the app, for what a page cannot know: other notes, tags, the literature file. */
export const ask = async (kind, q = {}) => {
  const a = await new Promise(ok => { waiting.set(++asked, ok); post({ type: 'ask', id: asked, kind, ...q }) })
  return kind === 'note' && /\.eider$/i.test(a?.path) ? { path: a.path, text: preview(a.text), own: true } : a
}
/** A .eider file as Markdown for reading, or what is wrong with it. */
export const preview = text => { try { return asMarkdown(text) } catch (e) { return e.message.replace(/[\\`*_{}[\]<>]/g, '\\$&') } }
export const answer = (id, value) => { waiting.get(id)?.(value); waiting.delete(id) }

let read = '', parsed = null
/** The bibliography of a document, or null. Asked for only when something looks like a citation. */
export async function loadBib(text) {
  if (!/(^|[\s;(\[-])@[\p{L}\d]/mu.test(text)) return null
  const src = await ask('bib', { names: props(split(text).front || '-\n-').filter(([k]) => k === 'bibliography').flatMap(([, v]) => v.split(/,\s*/)) })
  if (!src) return null
  if (src !== read) [read, parsed] = [src, parseBib(src)]
  return parsed
}

/** Local images go through the app's scheme handler; web and data images load as they are. */
export function imageURL(src, dir) {
  if (/^(https?|data|eiderdown):/i.test(src)) return src
  const base = src.startsWith('/') ? '' : dir.split('/').map(encodeURIComponent).join('/')
  return new URL(`eiderdown://app/@${base}/${src.replace(/^\/+/, '')}`).href
}
// "Links", "Images" or "Forms" as a heading's anchor is harmless; DOMPurify drops them because they are also names in the DOM
DOMPurify.addHook('uponSanitizeAttribute', (n, a) => { if (a.attrName === 'id' && /^H[1-6]$/.test(n.nodeName)) a.forceKeepAttr = true })
export function fill(el, html, dir) {
  el.innerHTML = DOMPurify.sanitize(html, { FORBID_TAGS: ['style', 'form'], ADD_ATTR: ['data-wiki', 'data-n'] })
  for (const img of el.querySelectorAll('img[src]')) img.src = imageURL(img.getAttribute('src'), dir)
  for (const b of el.querySelectorAll('input.part')) b.indeterminate = true
  return el
}

export const isDiagram = lang => /^(mermaid|dot|graphviz)$/.test(lang) || fences.has(lang)
/** Block languages that plugins draw: name → (element, source) */
export const fences = new Map()
let mermaid, viz, count = 0
export async function diagram(el, src, lang = 'mermaid', paper = false) {
  Object.assign(el.dataset, { src, lang })
  const dark = !paper && matchMedia('(prefers-color-scheme: dark)').matches
  try {
    if (fences.has(lang)) { el.textContent = ''; return await fences.get(lang)(el, src) }
    if (lang !== 'mermaid') {
      viz ??= (await import('@viz-js/viz')).instance()
      const ink = dark ? '#e9e9ec' : '#1d1d1f', def = { color: ink, fontcolor: ink, fontname: 'Helvetica' }
      el.replaceChildren((await viz).renderSVGElement(src, { graphAttributes: { bgcolor: 'transparent', ...def }, nodeAttributes: def, edgeAttributes: def }))
      return
    }
    mermaid ??= (await import('mermaid')).default
    mermaid.initialize({
      startOnLoad: false, securityLevel: 'strict', htmlLabels: false, flowchart: { htmlLabels: false }, // foreignObject labels would taint the Word export's canvas
      theme: dark ? 'dark' : 'neutral', fontFamily: '-apple-system, sans-serif',
    })
    const id = `m${++count}`
    try { el.innerHTML = (await mermaid.render(id, src)).svg } finally { document.getElementById('d' + id)?.remove() }
  } catch (e) {
    el.classList.add('bad')
    el.textContent = `${src}\n\n${e.message ?? e}`
  }
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  for (const el of document.querySelectorAll('[data-src]')) diagram(el, el.dataset.src, el.dataset.lang)
})

/** Colours fenced code and draws diagrams in static HTML. */
export async function finish(root) {
  await Promise.all([...root.querySelectorAll('pre > code[class*="language-"]')].map(async code => {
    const name = /language-(\S+)/.exec(code.className)[1], text = code.textContent
    if (isDiagram(name)) {
      const box = document.createElement('div')
      box.className = 'diagram'
      code.parentElement.replaceWith(box)
      return diagram(box, text, name)
    }
    const lang = LanguageDescription.matchLanguageName(languages, name, true)
    if (!lang) return
    const { language } = await lang.load()
    code.textContent = ''
    highlightCode(text, language.parser.parse(text), classHighlighter, (t, cls) => {
      if (!cls) return code.append(t)
      code.append(Object.assign(document.createElement('span'), { className: cls, textContent: t }))
    }, () => code.append('\n'))
  }))
  // Hebrew, Arabic and the like read from the right
  if (/[\u0590-\u08FF]/.test(root.textContent)) for (const el of root.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, td, th, blockquote, dt, dd')) el.dir = 'auto'
}
