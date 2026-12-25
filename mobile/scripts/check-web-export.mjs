// Fails when an exported web bundle holds a module that imports itself: such a
// module is still empty when it reads itself, which blanks the app at startup.
// Usage: node mobile/scripts/check-web-export.mjs mobile/dist
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const dist = process.argv[2]
if (!dist) throw new Error('usage: check-web-export.mjs <dist>')

const chunks = readdirSync(dist, { recursive: true }).filter((file) => file.endsWith('.js'))
let modules = 0
const broken = []
for (const chunk of chunks) {
  const source = readFileSync(join(dist, chunk), 'utf8')
  // Metro closes every module with its id then its dependency ids: `},12,[3,4]);`
  for (const [, id, dependencies] of source.matchAll(/\},(\d+),\[([\d,]*)\]\);/g)) {
    modules++
    if (dependencies.split(',').includes(id)) broken.push(`${chunk}: module ${id} imports itself`)
  }
}

// An unreadable format must not look like a healthy bundle.
if (modules === 0) broken.push(`no Metro module found in ${dist}`)
if (broken.length > 0) {
  console.error(broken.join('\n'))
  process.exit(1)
}
console.log(`web export ok: ${modules} modules in ${chunks.length} chunks`)
