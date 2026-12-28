// node build.mjs → dist/: the editor, the static page, and the libraries each loads on demand
import { build } from 'esbuild'
import { readFileSync, readdirSync, writeFileSync, rmSync, mkdirSync } from 'node:fs'
const root = import.meta.dirname
rmSync(`${root}/dist`, { recursive: true, force: true })
mkdirSync(`${root}/dist`)
const { metafile } = await build({
  metafile: true, absWorkingDir: root,
  entryPoints: [`${root}/src/editor.js`, `${root}/src/page.js`], outdir: `${root}/dist`, bundle: true, splitting: true, format: 'esm',
  minify: true, target: 'safari17', loader: { '.woff2': 'file' }, logLevel: 'warning', legalComments: 'linked', chunkNames: 'c/[hash]', assetNames: 'c/[name]-[hash]',
  // KaTeX lists every font three times; WebKit only needs woff2
  plugins: [{ name: 'katex-fonts', setup: b => b.onLoad({ filter: /katex\.min\.css$/ }, a => ({ loader: 'css', contents: readFileSync(a.path, 'utf8').replace(/,url\([^)]+\.(woff|ttf)\) format\("\w+"\)/g, '') })) }],
})
const csp = "default-src 'none'; script-src eiderdown: 'wasm-unsafe-eval'; style-src eiderdown: 'unsafe-inline'; font-src eiderdown:; img-src eiderdown: https: data: blob:; connect-src eiderdown:"
for (const [name, body] of [['editor', ''], ['page', '<main></main>']])
  writeFileSync(`${root}/dist/${name}.html`, `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><link rel="stylesheet" href="${name}.css"><body>${body}<script type="module" src="${name}.js"></script>`)
// the licenses of everything that ends up in the bundle must travel with it
const used = new Set(Object.values(metafile.outputs).flatMap(o => Object.keys(o.inputs)).map(f => /^.*node_modules\/(@[^/]+\/)?[^/]+/.exec(f)?.[0]).filter(Boolean))
const viz = readFileSync(`${root}/viz-licenses.txt`, 'utf8') // that package has no license files of its own
writeFileSync(`${root}/dist/licenses.txt`, [...used].sort().map(dir => {
  const { name, version, license, main } = JSON.parse(readFileSync(`${root}/${dir}/package.json`, 'utf8')), files = readdirSync(`${root}/${dir}`).filter(f => /^(licen[sc]e|copying|notice)/i.test(f))
  if (name === '@viz-js/viz' && !viz.startsWith(`Viz.js ${version} `)) throw Error(`viz-licenses.txt is not for ${version}: check which Graphviz and Expat it contains`)
  return `${name} ${version} (${license})\n\n${name === '@viz-js/viz' ? viz : files.map(f => readFileSync(`${root}/${dir}/${f}`, 'utf8')).join('\n') || /\/\*!?([^]*?)\*\//.exec(readFileSync(`${root}/${dir}/${main}`, 'utf8'))[1]}\n\n----\n\n`
}).join(''))
