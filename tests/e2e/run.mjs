// Startet den Mock-Server und führt die Playwright-Tests nacheinander aus (offline.test baut auf sync.test auf).
// Voraussetzung: dist/ gebaut, Playwright + Chromium verfügbar (in der Cloud-Umgebung vorinstalliert).
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const dir = fileURLToPath(new URL('.', import.meta.url))
const server = spawn(process.execPath, [dir + 'mock-server.mjs'], { stdio: 'inherit' })
await new Promise((r) => setTimeout(r, 800))
let failed = false
for (const t of ['sync.test.cjs', 'offline.test.cjs']) {
  const res = spawnSync(process.execPath, [dir + t], { stdio: 'inherit' })
  if (res.status !== 0) failed = true
}
server.kill()
process.exit(failed ? 1 : 0)
