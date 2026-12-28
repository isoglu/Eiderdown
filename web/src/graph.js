// A map of notes: dots for notes, lines for links, on a canvas. Springs and repulsion lay it out,
// always from the same start, so the same folder looks the same each time.
import { post } from './dom.js'

const make = (tag, o) => Object.assign(document.createElement(tag), o)
const canvas = make('canvas'), c = canvas.getContext('2d'), label = make('p', { id: 'said' })
const one = make('button', { textContent: 'This note', onclick: () => post({ type: 'scope', whole: false }) }), all = make('button', { textContent: 'Whole folder', onclick: () => post({ type: 'scope', whole: true }) })
const bar = make('nav', { id: 'scope' })
bar.append(one, all)
const calm = matchMedia('(prefers-reduced-motion: reduce)'), SQUARE = 160
let nodes = [], lines = [], here, hot, grab, start, moved, heat = 0, frame = 0, length = 40, text = '', shown = ''
/** What part of the map is on screen: its middle and its scale. Yours once you have moved it. */
const view = { x: 0, y: 0, k: 1, yours: false }

/** d: { ids, names, sizes, edges (pairs of places in ids), here, whole, note, text } */
export function graph(d) {
  if (!canvas.isConnected) { document.body.replaceChildren(canvas, bar, label); document.body.classList.add('map') }
  const old = new Map(nodes.map(n => [n.id, n])), before = lines.length, scope = `${d.whole}|${d.ids[d.here]}`
  nodes = d.ids.map((id, i) => {
    const o = old.get(id), r = length * .6 * Math.sqrt(i + .5)
    return { id, name: d.names[i].length > 34 ? d.names[i].slice(0, 32) + '…' : d.names[i], size: 2 + 1.2 * Math.log2(1 + d.sizes[i]), x: o?.x ?? r * Math.cos(i * 2.4), y: o?.y ?? r * Math.sin(i * 2.4), vx: 0, vy: 0, near: [], known: !!o }
  })
  lines = []
  for (let i = 0; i < d.edges.length; i += 2) { const a = nodes[d.edges[i]], b = nodes[d.edges[i + 1]]; a.near.push(b); b.near.push(a); lines.push([a, b]) }
  // a new note starts beside one that is already there
  const known = nodes.filter(n => n.known).length
  if (known) nodes.forEach((n, i) => { const o = !n.known && n.near.find(m => m.known); if (o) { n.x = o.x + 20 * Math.cos(i * 2.4); n.y = o.y + 20 * Math.sin(i * 2.4) } })
  length = nodes.length < 40 ? 90 : nodes.length < 400 ? 60 : 40
  here = nodes[d.here]; hot = grab = null; text = d.text
  one.disabled = !d.note
  one.ariaPressed = String(!d.whole); all.ariaPressed = String(d.whole)
  canvas.setAttribute('role', 'img'); canvas.ariaLabel = `${text.replace(/\.$/, '')}. The Links view in the sidebar lists the links of a note.`
  if (scope !== shown) { shown = scope; view.yours = false }
  heat = known === nodes.length && known === old.size && before === lines.length ? 0 : known ? .6 : 1
  // settle a little before the first picture; with reduced motion, completely
  for (const end = performance.now() + 250; heat > .02 && (calm.matches || performance.now() < end);) tick()
  if (!known || calm.matches) fit(1)
  say(); draw(); go()
  return nodes.length
}
/** Where a note is on screen, or the one you are reading, for the self-test. */
canvas.spot = (id = here?.id) => { const n = nodes.find(n => n.id === id); return n && [(n.x - view.x) * view.k + innerWidth / 2, (n.y - view.y) * view.k + innerHeight / 2] }

function tick() {
  heat *= .977
  for (const [a, b] of lines) {
    const x = b.x + b.vx - a.x - a.vx || .1, y = b.y + b.vy - a.y - a.vy, l = Math.hypot(x, y), f = (l - length) / l * heat / Math.min(a.near.length, b.near.length), s = a.near.length / (a.near.length + b.near.length)
    b.vx -= x * f * s; b.vy -= y * f * s; a.vx += x * f * (1 - s); a.vy += y * f * (1 - s)
  }
  // all notes push each other away: those in squares side by side one by one, squares further off as a whole
  const push = length * 1.6 * heat
  const squares = new Map()
  for (const n of nodes) { const k = Math.floor(n.x / SQUARE) * 1e5 + Math.floor(n.y / SQUARE), s = squares.get(k); s ? s.push(n) : squares.set(k, [n]) }
  for (const [k, s] of squares) for (const o of [0, 1, 1e5 - 1, 1e5, 1e5 + 1]) {
    const t = squares.get(k + o)
    if (t) s.forEach((a, i) => { for (let j = o ? 0 : i + 1; j < t.length; j++) {
      const b = t[j], x = b.x - a.x || .1, y = b.y - a.y, f = push / Math.max(x * x + y * y, 30)
      a.vx -= x * f; a.vy -= y * f; b.vx += x * f; b.vy += y * f
    } })
  }
  const all = [...squares].map(([k, s]) => { let x = 0, y = 0; for (const n of s) { x += n.x; y += n.y } return { k, s, n: s.length, x: x / s.length, y: y / s.length, vx: 0, vy: 0 } })
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j], o = Math.abs(a.k - b.k)
    if (o <= 1 || Math.abs(o - 1e5) <= 1) continue
    const x = b.x - a.x, y = b.y - a.y, f = push / (x * x + y * y)
    a.vx -= x * f * b.n; a.vy -= y * f * b.n; b.vx += x * f * a.n; b.vy += y * f * a.n
  }
  for (const a of all) for (const n of a.s) { n.vx += a.vx; n.vy += a.vy }
  for (const n of nodes) {
    n.vx = (n.vx - n.x * .02 * heat) * .6; n.vy = (n.vy - n.y * .02 * heat) * .6
    if (n !== grab) { n.x += n.vx; n.y += n.vy }
  }
}
/** Moves the view towards showing everything; true while it is still on its way. */
function fit(step) {
  if (view.yours || !nodes.length) return false
  let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const n of nodes) { l = Math.min(l, n.x); r = Math.max(r, n.x); t = Math.min(t, n.y); b = Math.max(b, n.y) }
  const k = Math.min(1.6, (innerWidth - 120) / (r - l + 1), (innerHeight - 140) / (b - t + 1)), dx = (l + r) / 2 - view.x, dy = (t + b) / 2 - view.y, dk = k - view.k
  view.x += dx * step; view.y += dy * step; view.k += dk * step
  return Math.abs(dk) > .002 * k || Math.hypot(dx, dy) * k > .5
}
const go = () => { frame ||= requestAnimationFrame(() => { frame = 0; if (heat > .02) tick(); const more = fit(.15); draw(); if (more || heat > .02) go() }) }

function draw() {
  const w = innerWidth, h = innerHeight, d = devicePixelRatio, css = getComputedStyle(document.body), col = n => css.getPropertyValue(n), near = hot && new Set([hot, ...hot.near])
  if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d) }
  c.setTransform(d, 0, 0, d, 0, 0)
  c.clearRect(0, 0, w, h)
  const X = n => (n.x - view.x) * view.k + w / 2, Y = n => (n.y - view.y) * view.k + h / 2
  const stroke = (some, colour, alpha) => { c.beginPath(); for (const [a, b] of some) { c.moveTo(X(a), Y(a)); c.lineTo(X(b), Y(b)) } c.strokeStyle = colour; c.globalAlpha = alpha; c.lineWidth = 1; c.stroke() }
  stroke(lines, col('--soft'), (near ? .4 : 1) * Math.max(.14, Math.min(.45, 300 / lines.length)))
  if (hot) stroke(hot.near.map(n => [hot, n]), col('--link'), .8)
  const size = n => Math.max(n === here ? 5 : 1.4, n.size * Math.min(1.2, view.k ** .7))
  for (const n of [...nodes, here, hot]) {
    if (!n) continue
    c.globalAlpha = near && !near.has(n) ? .25 : 1
    c.fillStyle = n === here || n === hot ? col('--link') : col('--soft')
    c.beginPath(); c.arc(X(n), Y(n), size(n), 0, 7); c.fill()
  }
  // names where there is room for them, the most linked first
  c.font = `12px ${css.fontFamily}`; c.textAlign = 'center'; c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = col('--bg'); c.globalAlpha = 1
  const taken = here ? [{ x: X(here), y: Y(here) + 4, r: size(here) }] : [], most = w * h / 18000
  for (const n of [hot, here, ...(near ?? nodes)]) {
    if (!n || taken.length > most) continue
    const x = X(n), y = Y(n) + size(n) + 15
    const r = c.measureText(n.name).width / 2 + 4
    if (n !== hot && n !== here && (x < r || x > w - r) || y < 50 || y > h - 30) continue
    if (taken.some(t => Math.abs(t.x - x) < t.r + r && Math.abs(t.y - y) < 16)) continue
    taken.push({ x, y, r })
    c.fillStyle = col(n === here || n === hot ? '--text' : '--soft')
    c.strokeText(n.name, x, y); c.fillText(n.name, x, y)
  }
}
const say = () => { label.textContent = hot?.id ?? text }

// MARK: mouse, trackpad, keys

const under = e => {
  const x = (e.clientX - innerWidth / 2) / view.k + view.x, y = (e.clientY - innerHeight / 2) / view.k + view.y
  let best = null, least = Infinity
  for (const n of nodes) { const l = Math.hypot(n.x - x, n.y - y) * view.k - n.size; if (l < 8 && l < least) { least = l; best = n } }
  return best
}
/** Scales around a point on screen, which stays where it is. */
function zoom(by, x = innerWidth / 2, y = innerHeight / 2) {
  const k = Math.max(.02, Math.min(8, view.k * by)), f = 1 / view.k - 1 / k
  view.x += (x - innerWidth / 2) * f; view.y += (y - innerHeight / 2) * f; view.k = k; view.yours = true
  go()
}
canvas.onpointerdown = e => { if (e.button || e.ctrlKey) return; canvas.setPointerCapture(e.pointerId); grab = under(e) ?? 'view'; start = { x: e.clientX, y: e.clientY }; moved = false }
canvas.onpointermove = e => {
  if (!grab) { const n = under(e); if (n !== hot) { hot = n; canvas.style.cursor = n ? 'pointer' : ''; say(); go() } return }
  const dx = e.clientX - start.x, dy = e.clientY - start.y
  if (!moved && Math.hypot(dx, dy) < 4) return
  moved = view.yours = true
  start = { x: e.clientX, y: e.clientY }
  if (grab === 'view') { view.x -= dx / view.k; view.y -= dy / view.k } else { grab.x += dx / view.k; grab.y += dy / view.k; heat = Math.max(heat, calm.matches ? 0 : .3) }
  go()
}
canvas.onpointerup = e => { const n = grab; grab = null; if (!moved && n?.id) post({ type: 'open', id: n.id, tab: e.metaKey }) }
canvas.onpointercancel = () => { grab = null }
canvas.onpointerleave = () => { if (hot && !grab) { hot = null; say(); go() } }
canvas.ondblclick = e => { if (!under(e)) { view.yours = false; go() } }
canvas.addEventListener('wheel', e => {
  e.preventDefault()
  if (e.ctrlKey || e.metaKey) return zoom(Math.exp(-e.deltaY * .01), e.clientX, e.clientY)
  view.x += e.deltaX / view.k; view.y += e.deltaY / view.k; view.yours = true
  go()
}, { passive: false })
// WebKit reports a pinch as a gesture with the scale since it began
let pinch = 1
addEventListener('gesturestart', e => { e.preventDefault(); pinch = 1 })
addEventListener('gesturechange', e => { e.preventDefault(); zoom(e.scale / pinch, e.clientX, e.clientY); pinch = e.scale })
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.key === '+' || e.key === '=') zoom(1.25); else if (e.key === '-') zoom(.8); else if (e.key === '0') { view.yours = false; go() } else return
  e.preventDefault()
})
addEventListener('resize', () => { draw(); go() })
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw)
