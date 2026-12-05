const { chromium } = require('playwright')
const URL = process.env.BASE_URL || 'http://localhost:4173/'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
;(async () => {
  const browser = await chromium.launch()
  const c = await browser.newContext()
  const p = await c.newPage()
  p.on('dialog', (d) => d.accept())
  await p.goto(URL)
  await p.fill('input[type=email]', 'a@test.de'); await p.fill('input[type=password]', 'geheim123'); await p.click('button[type=submit]')
  await p.waitForSelector('.tabbar')
  await p.evaluate(() => navigator.serviceWorker.ready)
  await p.reload(); await p.waitForSelector('.tabbar'); await sleep(1500) // SW kontrolliert die Seite, Cache gefüllt
  await c.setOffline(true)
  await p.reload()
  await p.waitForSelector('.tabbar', { timeout: 10000 })
  await sleep(1500)
  await p.click('.tab:has-text("Plan")')
  const found = (await p.locator('text=Alter Tag').count()) > 0
  console.log((found ? 'OK   ' : 'FAIL ') + 'Offline-Neustart mit Service Worker: App und Daten da')
  if (!found) process.exitCode = 1
  await p.click('.tab:has-text("Daten")')
  console.log('Status:', await p.textContent('.sync-status'))
  await browser.close()
})()
