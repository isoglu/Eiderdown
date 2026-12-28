// Your settings, your own style sheet and your plugins, on whichever page.
/** look: { font, size, width, css, plugins } */
export function style(look) {
  const r = document.documentElement.style
  const font = { system: '-apple-system, "SF Pro Text", system-ui, sans-serif', serif: '"New York", ui-serif, Georgia, serif', mono: 'var(--mono)' }[look.font] ?? (look.font ? `"${look.font.replace(/["\\]/g, '')}", system-ui, sans-serif` : '')
  font ? r.setProperty('--font', font) : r.removeProperty('--font')
  r.setProperty('--width', `${look.width || 46}rem`)
  r.fontSize = `${look.size || 16}px`
  let own = document.getElementById('own')
  if (look.css && !own) document.head.append(own = Object.assign(document.createElement('link'), { id: 'own', rel: 'stylesheet' }))
  if (own) look.css ? own.href = `/~/custom.css?${look.css}` : own.remove()
}
const done = new Set()
/** A plugin is a script you put in the plugins folder yourself: export default api => { … } */
export async function plugins(names = [], api) {
  for (const n of names) if (!done.has(n)) {
    done.add(n)
    try { await (await import(/* @vite-ignore */ `/~/plugins/${encodeURIComponent(n)}`)).default?.(api) } catch (e) { console.error(e); window.dispatchEvent(new ErrorEvent('error', { message: `plugin ${n}: ${e.message}` })) }
  }
}
