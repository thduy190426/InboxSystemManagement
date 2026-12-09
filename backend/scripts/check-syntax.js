const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

const roots = [path.join(__dirname, '..', 'src'), path.join(__dirname, '..', 'tests')]
const swPath = path.join(__dirname, '..', '..', 'src', 'push-service-worker.js')

function walkJsFiles(dir) {
  const files = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...walkJsFiles(full))
    } else if (entry.isFile() && (entry.name.endsWith('.js') || entry.name.endsWith('.mjs'))) {
      files.push(full)
    }
  }
  return files
}

const targets = roots.flatMap((dir) => (fs.existsSync(dir) ? walkJsFiles(dir) : []))
if (fs.existsSync(swPath)) {
  targets.push(swPath)
}

for (const file of targets) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' })
}

console.log(`Syntax check passed for ${targets.length} JS/MJS files.`)
