// Lezer extensions for what CommonMark + GFM lack. Same regexes as the renderer.
import { FRONT, MATH_BLOCK, MATH_INLINE, WIKI, HIGHLIGHT, CRITIC, HIDDEN, TAG, EMO, CITE, CITE_BARE, emoji } from './md.js'

const block = (name, re, ok) => ({
  name, before: 'HorizontalRule',
  parse(cx, line) {
    if (!ok(cx, line)) return false
    const from = cx.lineStart + line.pos
    const m = re.exec(cx.input.read(from, Math.min(cx.input.length, from + 20000)))
    if (!m) return false
    const to = from + m[0].trimEnd().length
    while (cx.lineStart + line.text.length < to && cx.nextLine());
    cx.nextLine()
    cx.addElement(cx.elt(name, from, to))
    return true
  },
  endLeaf: (cx, line) => ok(cx, line) && name !== 'FrontMatter',
})
const start = (cx, pos) => pos === cx.offset || /[\s(\[{,;"'„“‘–—-]/.test(cx.slice(pos - 1, pos))
const inline = (name, re, chars, before, ok, build) => ({
  name, before,
  parse(cx, next, pos) {
    if (!chars.includes(next) || ok && !ok(cx, pos)) return -1
    const m = re.exec(cx.slice(pos, Math.min(cx.end, pos + 2000)))
    if (!m || name === 'Emoji' && !emoji(m[1])) return -1
    return cx.addElement(cx.elt(name, pos, pos + m[0].length, build?.(cx, pos, m)))
  },
})
// "[/]" started and "[-]" dropped, beside GFM's own two
const part = {
  name: 'TaskPart', after: 'TaskList',
  leaf: (cx, leaf) => /^\[[/-]\][ \t]/.test(leaf.content) && cx.parentType().name === 'ListItem' ? {
    nextLine: () => false,
    finish(cx, leaf) {
      cx.addLeafElement(leaf, cx.elt('Task', leaf.start, leaf.start + leaf.content.length, [cx.elt('TaskMarker', leaf.start, leaf.start + 3), ...cx.parser.parseInline(leaf.content.slice(3), leaf.start + 3)]))
      return true
    },
  } : null,
}
export const dialect = {
  defineNodes: [{ name: 'FrontMatter', block: true }, { name: 'BlockMath', block: true }, 'InlineMath', 'WikiLink', 'Highlight', 'HighlightMark', 'Critic', 'Hidden', 'Tag', 'Emoji', 'Citation', 'CiteBare', 'BlockId'],
  parseBlock: [
    block('FrontMatter', FRONT, (cx, line) => cx.lineStart === 0 && line.text.startsWith('---')),
    block('BlockMath', MATH_BLOCK, (_, line) => line.text.startsWith('$$', line.pos)),
    part,
  ],
  parseInline: [
    inline('InlineMath', MATH_INLINE, [36], 'Escape'), inline('WikiLink', WIKI, [91, 33], 'Link'),
    inline('Highlight', HIGHLIGHT, [61], 'Emphasis', null, (cx, pos, m) => {
      const end = pos + m[0].length
      return [cx.elt('HighlightMark', pos, pos + 2), ...cx.parser.parseInline(m[1], pos + 2), cx.elt('HighlightMark', end - 2, end)]
    }),
    inline('Critic', CRITIC, [123], 'Emphasis'), inline('Hidden', HIDDEN, [37], 'Emphasis'), inline('Tag', TAG, [35], 'Emphasis', start), inline('Emoji', EMO, [58], 'Emphasis'),
    inline('Citation', CITE, [91], 'Link'), inline('CiteBare', CITE_BARE, [64], 'Emphasis', start),
    inline('BlockId', /^\^[\w-]+[ \t]*$/, [94], 'Emphasis', (cx, pos) => pos > cx.offset && /[ \t]/.test(cx.slice(pos - 1, pos))),
  ],
}
