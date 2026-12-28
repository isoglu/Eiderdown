// Markdown to a real Word file: heading styles, repeating table headers, native equations and footnotes.
import * as D from 'docx'
import { tokens, math, slug, split, headingsOf, sized, readMacros, refTitle, isImage, ANCHOR } from './md.js'
import { references } from './cite.js'
import { imageURL, diagram, isDiagram } from './dom.js'

const FONT = 'Arial', MONO = 'Courier New', WIDTH = 600 // px of text width on A4 with 2.5 cm margins

// KaTeX already produces MathML; Word's equation objects map onto it almost one to one.
function omml(src) {
  const box = document.createElement('div')
  box.innerHTML = math(src, true)
  const kids = n => [...n.children].flatMap(conv), grp = n => conv(n)
  const run = t => t ? [new D.MathRun(t)] : []
  function conv(n) {
    const c = n.children
    switch (n.localName) {
      case 'annotation': case 'mspace': case 'mphantom': return n.localName === 'mspace' ? run(' ') : []
      case 'mi': case 'mn': case 'mo': case 'mtext': return run(n.textContent)
      case 'mfrac': return [new D.MathFraction({ numerator: grp(c[0]), denominator: grp(c[1]) })]
      case 'msqrt': return [new D.MathRadical({ children: kids(n) })]
      case 'mroot': return [new D.MathRadical({ children: grp(c[0]), degree: grp(c[1]) })]
      case 'msup': return [new D.MathSuperScript({ children: grp(c[0]), superScript: grp(c[1]) })]
      case 'msub': return [new D.MathSubScript({ children: grp(c[0]), subScript: grp(c[1]) })]
      case 'msubsup': case 'munderover': return [new D.MathSubSuperScript({ children: grp(c[0]), subScript: grp(c[1]), superScript: grp(c[2]) })]
      case 'munder': return [new D.MathLimitLower({ children: grp(c[0]), limit: grp(c[1]) })]
      case 'mover': return [new D.MathLimitUpper({ children: grp(c[0]), limit: grp(c[1]) })]
      case 'mtr': return [...kids(n), ...run('  ')]
      default: return kids(n)
    }
  }
  const root = box.querySelector('math semantics > mrow')
  return new D.Math({ children: root ? conv(root) : run(src) })
}

async function bitmap(url, maxWidth = WIDTH) {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = url
  await img.decode()
  const w = img.naturalWidth || 600, h = img.naturalHeight || 400, k = Math.min(1, maxWidth / w)
  const c = Object.assign(document.createElement('canvas'), { width: Math.min(w, WIDTH * 3), height: Math.min(w, WIDTH * 3) * h / w })
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
  const data = await (await new Promise(ok => c.toBlob(ok, 'image/png'))).arrayBuffer()
  return new D.ImageRun({ type: 'png', data, transformation: { width: Math.round(w * k), height: Math.round(h * k) } })
}
async function drawing(src, lang) {
  const box = document.body.appendChild(Object.assign(document.createElement('div'), { style: 'position:fixed;left:-9999px;width:800px' }))
  try {
    await diagram(box, src, lang, true)
    const svg = box.querySelector('svg')
    if (!svg) return null
    const { width, height } = svg.viewBox.baseVal
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    svg.setAttribute('width', width * 2); svg.setAttribute('height', height * 2); svg.style.maxWidth = ''
    return await bitmap('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg)))
  } finally { box.remove() }
}

/** env: { bib, number, clean }. Suggestions become tracked changes and comments become Word comments. */
export async function toDocx(text, dir, title, env = {}) {
  const notes = {}, numbering = [], comments = [], who = { author: 'Eiderdown', date: new Date().toISOString() }
  let change = 1000
  readMacros(text)
  const toks = tokens(text, env)

  async function inline(list, base = {}) {
    const out = [], style = { ...base }
    let link = null
    let track = null
    const run = o => track ? new D[track]({ ...o, id: change++, ...who }) : new D.TextRun(o)
    const push = r => (link ? link.children : out).push(r)
    for (const t of list) switch (t.type) {
      case 'text': case 'text_special': push(run({ text: t.content, ...style, ...(link && { style: 'Hyperlink' }) })); break
      case 'mark_open': style.highlight = 'yellow'; break
      case 'mark_close': style.highlight = undefined; break
      case 'ins_open': t.meta.critic ? track = 'InsertedTextRun' : style.underline = {}; break
      case 'ins_close': t.meta.critic ? track = null : style.underline = undefined; break
      case 'del_open': track = 'DeletedTextRun'; break
      case 'del_close': track = null; break
      case 'comment': {
        const id = comments.length
        comments.push({ id, ...who, date: new Date(), children: [new D.Paragraph({ children: [new D.TextRun(t.content)] })] })
        out.push(new D.CommentRangeStart(id), new D.CommentRangeEnd(id), new D.TextRun({ children: [new D.CommentReference(id)] }))
        break
      }
      case 'tag': case 'cite': push(new D.TextRun({ text: t.content, ...style })); break
      case 'softbreak': push(run({ text: ' ', ...style })); break
      case 'hardbreak': push(new D.TextRun({ break: 1 })); break
      case 'code_inline': push(new D.TextRun({ text: t.content, ...style, font: MONO, size: 19, shading: { type: 'clear', fill: 'F2F2F4' } })); break
      case 'strong_open': style.bold = true; break
      case 'strong_close': style.bold = base.bold; break
      case 'em_open': style.italics = true; break
      case 'em_close': style.italics = base.italics; break
      case 's_open': style.strike = true; break
      case 's_close': style.strike = false; break
      case 'link_open': link = { href: t.attrGet('href'), children: [] }; break
      case 'link_close': {
        const { href, children } = link
        link = null
        out.push(/^(https?|mailto):/.test(href) ? new D.ExternalHyperlink({ link: href, children })
          : href.startsWith('#') ? new D.InternalHyperlink({ anchor: slug(decodeURIComponent(href)).slice(0, 40), children }) : null)
        if (out.at(-1) === null) { out.pop(); out.push(...children) } // a relative link means nothing in a Word file
        break
      }
      case 'image': {
        const src = t.attrGet('src')
        push(await bitmap(imageURL(src, dir), sized(t.content).width ?? undefined).catch(() => new D.TextRun({ text: `[Image: ${t.content || src}]`, italics: true })))
        break
      }
      case 'math_inline': push(omml(t.content)); break
      case 'wiki': if (t.meta.embed && isImage(t.meta.target)) { push(await bitmap(imageURL(encodeURI(t.meta.target), dir), sized(t.content).width ?? undefined).catch(() => new D.TextRun(`[Image: ${t.meta.target}]`))); break }
        push(new D.TextRun({ text: t.content, ...style })); break
      case 'task': push(new D.TextRun({ text: t.meta.done ? '☒ ' : t.meta.part ? '◪ ' : '☐ ' })); break
      case 'footnote_ref': out.push(new D.FootnoteReferenceRun(t.meta.id + 1)); break
      case 'html_inline': {
        const id = /^<a id="([^"]+)">$/.exec(t.content)?.[1]
        if (id) { out.push(new D.Bookmark({ id: id.slice(0, 40), children: [] })); break }
        const tag = /^<(\/?)(\w+)/.exec(t.content), key = { b: 'bold', strong: 'bold', i: 'italics', em: 'italics', sub: 'subScript', sup: 'superScript', u: 'u', s: 'strike', del: 'strike' }[tag?.[2].toLowerCase()]
        if (/^<br/i.test(t.content)) push(new D.TextRun({ break: 1 }))
        else if (key === 'u') style.underline = tag[1] ? undefined : {}
        else if (key) style[key] = !tag[1]
        break
      }
    }
    return out
  }

  // walks i forward until `end`, returning Word blocks
  let i = 0
  async function blocks(end, ctx = {}) {
    const out = []
    for (; i < toks.length && toks[i].type !== end; i++) {
      const t = toks[i]
      switch (t.type) {
        case 'heading_open': {
          const children = await inline(toks[++i].children), n = +t.tag[1]
          if (t.attrGet('data-n')) children.unshift(new D.TextRun(`${t.attrGet('data-n')}  `))
          out.push(new D.Paragraph({ heading: D.HeadingLevel[`HEADING_${n}`], keepNext: true, children: [new D.Bookmark({ id: t.attrGet('id').slice(0, 40), children })] }))
          i++
          break
        }
        case 'paragraph_open': {
          const children = await inline(toks[++i].children, ctx.run)
          out.push(new D.Paragraph({ children, ...ctx.para, ...(ctx.list && { numbering: ctx.first ? ctx.list : undefined, indent: ctx.first ? undefined : { left: 480 * (ctx.list.level + 1) }, contextualSpacing: true }) }))
          ctx.first = false
          i++
          break
        }
        case 'dt_open': out.push(new D.Paragraph({ keepNext: true, spacing: { after: 40 }, children: await inline(toks[++i].children, { bold: true }) })); i++; break
        case 'dd_open': i++; out.push(...await blocks('dd_close', { para: { indent: { left: 480 } } })); break
        case 'pagebreak': out.push(new D.Paragraph({ children: [new D.PageBreak()] })); break
        case 'toc': {
          const heads = headingsOf(toks), top = Math.min(...heads.map(h => h.level))
          for (const h of heads) out.push(new D.Paragraph({ indent: { left: 300 * (h.level - top) }, spacing: { after: 40 }, children: [new D.InternalHyperlink({ anchor: h.id.slice(0, 40), children: [new D.TextRun(`${h.n ? h.n + '  ' : ''}${h.text}`)] })] }))
          break
        }
        case 'bullet_list_open': case 'ordered_list_open': {
          const ordered = t.type[0] === 'o', level = Math.min(8, (ctx.list?.level ?? -1) + 1), reference = ordered ? `n${numbering.length}` : 'bullets'
          if (ordered) numbering.push({ reference, start: +(t.attrGet('start') ?? 1) })
          i++
          out.push(...await blocks(t.type.replace('open', 'close'), { ...ctx, list: { reference, level } }))
          break
        }
        case 'list_item_open': i++; out.push(...await blocks('list_item_close', { ...ctx, first: true })); break
        case 'blockquote_open': {
          i++
          const para = { indent: { left: 360 }, border: { left: { style: 'single', size: 18, color: 'C7C7CC', space: 10 } } }
          out.push(...await blocks('blockquote_close', { para, run: { color: '55555A' } }))
          break
        }
        case 'fence': case 'code_block': {
          const lang = t.info.trim(), image = isDiagram(lang) && await drawing(t.content, lang)
          if (image) { out.push(new D.Paragraph({ alignment: 'center', children: [image] })); break }
          const rows = t.content.replace(/\n$/, '').split('\n')
          out.push(new D.Paragraph({ shading: { type: 'clear', fill: 'F6F6F8' }, spacing: { before: 120, after: 200, line: 260 }, children: rows.map((r, k) => new D.TextRun({ text: r, font: MONO, size: 18, break: k ? 1 : 0 })) }))
          break
        }
        case 'math_block': out.push(new D.Paragraph({ alignment: 'center', children: [omml(t.content)] })); break
        case 'hr': out.push(new D.Paragraph({ border: { bottom: { style: 'single', size: 6, color: 'C7C7CC' } }, children: [] })); break
        case 'html_block': {
          const el = new DOMParser().parseFromString(t.content, 'text/html').body, s = el.textContent.trim(), id = ANCHOR.exec(t.content.trim())?.[1]
          if (id && !s) out.push(new D.Paragraph({ keepNext: true, spacing: { after: 0 }, children: [new D.Bookmark({ id: id.slice(0, 40), children: [] })] }))
          if (s) out.push(new D.Paragraph({ children: [new D.TextRun(s.replace(/\s+/g, ' '))] }))
          break
        }
        case 'table_open': {
          const rows = []
          let row, head = true
          for (i++; toks[i].type !== 'table_close'; i++) {
            const c = toks[i]
            if (c.type === 'tr_open') row = []
            else if (c.type === 'tr_close') { rows.push(new D.TableRow({ children: row, tableHeader: head, cantSplit: true })) }
            else if (c.type === 'thead_close') head = false
            else if (/^t[hd]_open$/.test(c.type)) {
              const alignment = /right|center/.exec(c.attrGet('style') ?? '')?.[0]
              row.push(new D.TableCell({
                margins: { top: 60, bottom: 60, left: 100, right: 100 }, ...(head && { shading: { type: 'clear', fill: 'F2F2F4' } }),
                children: [new D.Paragraph({ alignment, spacing: { after: 0, line: 252 }, children: await inline(toks[++i].children, { size: 19, ...(head && { bold: true }) }) })],
              }))
            }
          }
          const line = { style: 'single', size: 4, color: 'D1D1D6' }
          out.push(new D.Table({ rows, width: { size: 100, type: 'pct' }, borders: { top: line, bottom: line, left: line, right: line, insideHorizontal: line, insideVertical: line } }), new D.Paragraph({ spacing: { after: 80 }, children: [] }))
          break
        }
        case 'footnote_open': { const id = t.meta.id + 1; i++; notes[id] = { children: await blocks('footnote_close') }; break }
      }
    }
    return out
  }
  const children = await blocks()
  if (env.cited?.size) {
    children.push(new D.Paragraph({ heading: D.HeadingLevel.HEADING_2, children: [new D.TextRun(new DOMParser().parseFromString(refTitle(split(text).front), 'text/html').body.textContent)] }))
    for (const r of references(env.cited, env.bib)) {
      const p = new DOMParser().parseFromString(r, 'text/html').body
      children.push(new D.Paragraph({ indent: { left: 480, hanging: 480 }, children: [...p.childNodes].map(n => n.localName === 'a' ? new D.ExternalHyperlink({ link: n.getAttribute('href'), children: [new D.TextRun({ text: n.textContent, style: 'Hyperlink' })] }) : new D.TextRun({ text: n.textContent, italics: n.localName === 'em' })) }))
    }
  }
  const levels = (format, text, start) => Array.from({ length: 9 }, (_, level) => ({ level, format, text: text(level), start, alignment: 'left', style: { paragraph: { indent: { left: 480 * (level + 1), hanging: 360 } } } }))
  const head = (n, size, before) => ({ [`heading${n}`]: { run: { font: FONT, size, bold: true, color: '1D1D1F' }, paragraph: { spacing: { before, after: 120 } } } })
  const doc = new D.Document({
    title, footnotes: notes, ...(comments.length && { comments: { children: comments } }),
    styles: { default: { document: { run: { font: FONT, size: 22, color: '1D1D1F' }, paragraph: { spacing: { after: 160, line: 300 } } }, ...head(1, 40, 0), ...head(2, 30, 360), ...head(3, 25, 280), ...head(4, 22, 240), ...head(5, 22, 200), ...head(6, 20, 200) }, paragraphStyles: [{ id: 'Normal', name: 'Normal', run: { font: FONT, size: 22 } }] },
    numbering: { config: [{ reference: 'bullets', levels: levels('bullet', l => ['•', '◦', '▪'][l % 3], 1) }, ...numbering.map(n => ({ reference: n.reference, levels: levels('decimal', l => `%${l + 1}.`, n.start) }))] },
    sections: [{ properties: { page: { margin: { top: 1417, right: 1417, bottom: 1417, left: 1417 } } }, children }],
  })
  return D.Packer.toBase64String(doc)
}
