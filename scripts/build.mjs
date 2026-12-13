import { build } from 'esbuild'
import fs from 'node:fs'
fs.mkdirSync('dist', { recursive: true })
for (const file of ['index.html', 'icon.svg']) fs.copyFileSync('public/' + file, 'dist/' + file)
for (const font of ['inter', 'manrope']) {
  fs.copyFileSync(
    'node_modules/@fontsource-variable/' + font + '/files/' + font + '-latin-wght-normal.woff2',
    'dist/' + font + '.woff2',
  )
  fs.copyFileSync('node_modules/@fontsource-variable/' + font + '/LICENSE', 'dist/' + font + '-license.txt')
}
await build({
  entryPoints: ['web/app.jsx'],
  bundle: true,
  external: ['/*.woff2'],
  minify: true,
  legalComments: 'external',
  outfile: 'dist/app.js',
  target: 'es2022',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
})
