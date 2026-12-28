// Static page for Quick Look, printing, PDF, web pages, slides and the map of notes.
import 'katex/dist/katex.min.css'
import './style.css'
import { toHTML } from './md.js'
import { fill, finish, ask, answer, post, loadBib, fences, preview } from './dom.js'
import { asMarkdown } from '../../format/eider.mjs'
import { expand } from './embed.js'
import { style, plugins } from './look.js'

const main = document.querySelector('main')
/** eider: the file is in our own format */
async function show({ text, dir, eider = false, front = false, number = false, clean = false, look }) {
  if (look) { style(look); await plugins(look.plugins, { command() {}, extension() {}, fence: (name, draw) => fences.set(name, draw) }) }
  if (eider) text = front ? preview(text) : asMarkdown(text)
  text = await expand(text, target => ask('note', { target }))
  fill(main, toHTML(text, { front, number, clean, bib: await loadBib(text) }), dir)
  for (const t of main.querySelectorAll('table:not(.props)')) {
    const wrap = Object.assign(document.createElement('div'), { className: 'table' })
    t.replaceWith(wrap)
    wrap.append(t)
  }
  await finish(main)
  await Promise.all([document.fonts.ready, ...[...main.querySelectorAll('img')].map(i => i.decode().catch(() => {}))])
  // what the PDF needs for its bookmarks: each heading and the words after it
  const words = el => el.innerText.replace(/\s+/g, ' ').trim()
  return {
    text: main.textContent.trim().length,
    headings: [...main.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter(words).map(h => ({ text: words(h), level: +h.localName[1], id: h.id, next: h.nextElementSibling?.textContent.replace(/\s+/g, '').slice(0, 24) ?? '' })),
  }
}

const dataURL = async url => {
  const b = await (await fetch(url)).blob()
  return new Promise((ok, no) => Object.assign(new FileReader(), { onload() { ok(this.result) }, onerror: no }).readAsDataURL(b))
}
/** The shown page as one file: styles, pictures and maths fonts inside it, no scripts. */
async function html(title) {
  for (const img of main.querySelectorAll('img')) if (img.src.startsWith('eiderdown:')) img.src = await dataURL(img.src).catch(() => img.src.replace('eiderdown://app/@', 'file://'))
  let css = [...document.styleSheets].flatMap(s => [...s.cssRules]).filter(r => main.querySelector('.katex') || !/katex/i.test(r.cssText)).map(r => r.cssText).join('\n')
  const fonts = [...new Set(css.match(/url\("[^"]+woff2"\)/g) ?? [])]
  for (const f of fonts) css = css.replaceAll(f, `url("${await dataURL(new URL(f.slice(5, -2), document.styleSheets[0].href))}")`)
  const esc = document.createElement('title')
  esc.textContent = title
  return `<!doctype html>\n<html lang="${/[äöüß]/i.test(main.textContent) ? 'de' : 'en'}">\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width">\n${esc.outerHTML}\n<style>${css.replace(/<\/style/gi, '')}\nhtml, body { height: auto }</style>\n<main>${main.innerHTML}</main>\n</html>\n`
}

/** One slide per part between dividers; without dividers, one per heading of the two top levels. */
async function slides(what) {
  await show(what)
  const parts = [[]], rules = main.querySelector(':scope > hr')
  for (const el of [...main.children]) {
    if (rules ? el.localName === 'hr' : /^h[12]$/.test(el.localName)) { if (parts.at(-1).length) parts.push([]); if (rules) continue }
    parts.at(-1).push(el)
  }
  const all = parts.filter(p => p.length).map(p => { const s = document.createElement('section'); s.append(...p); return s })
  main.replaceChildren(...all)
  document.body.classList.add('slides')
  let at = 0
  const go = n => {
    at = Math.max(0, Math.min(all.length - 1, n))
    all.forEach((s, i) => { s.hidden = i !== at })
    document.body.dataset.at = `${at + 1} / ${all.length}`
    const s = all[at] // too much for one screen: shrink until it fits
    s.style.zoom = 1
    for (let z = 0.95; z > 0.4 && s.scrollHeight * (+s.style.zoom) > innerHeight * 0.98; z -= 0.05) s.style.zoom = z
  }
  addEventListener('keydown', e => {
    if (/^(ArrowRight|ArrowDown|PageDown| |Enter)$/.test(e.key)) go(at + 1)
    else if (/^(ArrowLeft|ArrowUp|PageUp|Backspace)$/.test(e.key)) go(at - 1)
    else if (e.key === 'Home') go(0); else if (e.key === 'End') go(all.length - 1)
    else if (e.key === 'Escape') post({ type: 'close' }); else return
    e.preventDefault()
  })
  addEventListener('click', e => { if (!e.target.closest('a')) go(at + (e.clientX < innerWidth / 3 ? -1 : 1)) })
  addEventListener('resize', () => go(at))
  go(0)
  return all.length
}
document.addEventListener('click', e => {
  const a = e.target.closest?.('a[href]')
  if (!a) return
  e.preventDefault()
  const h = a.getAttribute('href')
  if (h.startsWith('#')) document.getElementById(decodeURIComponent(h.slice(1)))?.scrollIntoView(); else post({ type: 'open', href: h })
}, true)
const graph = async d => { style(d.look); return (await import('./graph.js')).graph(d) }
window.eider = { show, html, slides, graph, answer }
post({ type: 'ready' })
