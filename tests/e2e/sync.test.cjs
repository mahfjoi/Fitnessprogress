const { chromium } = require('playwright')
const URL = process.env.BASE_URL || 'http://localhost:4173/'
const state = () => fetch(URL + '__state').then((r) => r.json())
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) process.exitCode = 1 }

async function login(page, pw = 'geheim123') {
  await page.goto(URL)
  await page.fill('input[type=email]', 'a@test.de')
  await page.fill('input[type=password]', pw)
  await page.click('button[type=submit]')
}

;(async () => {
  const browser = await chromium.launch()
  // --- Gerät 1 ---
  const c1 = await browser.newContext({ serviceWorkers: 'block' })
  const p1 = await c1.newPage()
  p1.on('dialog', (d) => d.accept())
  p1.on('pageerror', (e) => console.log('PAGEERROR', e.message))
  await p1.goto(URL)
  ok(await p1.isVisible('text=Anmelden'), 'Login-Bildschirm ohne Anmeldung')
  await login(p1, 'falsch')
  await p1.waitForSelector('text=E-Mail oder Passwort ist falsch.')
  ok(true, 'Falsches Passwort wird gemeldet')
  await login(p1)
  await p1.waitForSelector('.tabbar')
  ok(true, 'Login erfolgreich, App sichtbar')
  await sleep(800)
  let s = await state()
  ok(Object.keys(s.records).length === 1, 'Leerer Datensatz wurde auf dem Server angelegt')

  // Plan importieren -> wird hochgeladen
  await p1.click('.tab:has-text("Daten")')
  await p1.fill('textarea.plan-text', 'Tag: Tag A\nBankdrücken | 3 | 8-10 | 120\nKniebeuge | 3 | 6-8 | 150')
  await p1.click('button:has-text("Plan importieren")')
  await sleep(2500)
  s = await state()
  let rec = Object.values(s.records)[0]
  ok(rec.data.days.length === 1 && rec.data.exercises.length === 2, 'Plan wurde hochgeladen')
  ok(await p1.isVisible('text=Alles gespeichert'), 'Status: Alles gespeichert')
  await p1.screenshot({ path: 'daten.png', fullPage: true })

  // Offline ändern
  await c1.setOffline(true)
  await p1.fill('textarea.plan-text', 'Tag: Tag B\nRudern | 3 | 10 | 90')
  await p1.click('button:has-text("Plan importieren")')
  await sleep(2500)
  ok(await p1.isVisible('text=Offline – Änderungen sind auf dem Gerät gespeichert'), 'Offline-Status mit ausstehenden Änderungen')
  ok(await p1.isVisible('.dot-pending'), 'Hinweispunkt am Reiter Daten')
  s = await state()
  ok(Object.values(s.records)[0].data.days.length === 1, 'Offline: Server unverändert')
  // Neu laden offline: Daten bleiben (localStorage)
  await c1.setOffline(false)
  await sleep(2500)
  s = await state()
  ok(Object.values(s.records)[0].data.days.length === 2, 'Nach Online-Werden hochgeladen')
  ok(!(await p1.isVisible('.dot-pending')), 'Hinweispunkt wieder weg')

  // --- Gerät 2: übernimmt Server-Daten ---
  const c2 = await browser.newContext({ serviceWorkers: 'block' })
  const p2 = await c2.newPage()
  p2.on('dialog', (d) => d.accept())
  await login(p2)
  await p2.waitForSelector('.tabbar')
  await sleep(1000)
  await p2.click('.tab:has-text("Plan")')
  ok(await p2.isVisible('text=Tag B'), 'Gerät 2 sieht die Daten von Gerät 1')

  // Gerät 2 ändert, Gerät 1 holt beim Zurückkehren ab
  await p2.click('.tab:has-text("Daten")')
  await p2.fill('textarea.plan-text', 'Tag: Tag C\nDips | 3 | 10 | 90')
  await p2.click('button:has-text("Plan importieren")')
  await sleep(2500)
  await p1.evaluate(() => window.dispatchEvent(new Event('online')))
  await sleep(1000)
  await p1.click('.tab:has-text("Plan")')
  ok(await p1.isVisible('text=Tag C'), 'Gerät 1 übernimmt neueren Stand von Gerät 2')

  // --- Gerät 3: Altdaten vor dem Login + Server hat Daten -> Rückfrage ---
  const c3 = await browser.newContext({ serviceWorkers: 'block' })
  const p3 = await c3.newPage()
  p3.on('dialog', (d) => d.accept())
  await p3.goto(URL)
  await p3.evaluate(() => localStorage.setItem('fitnessprogress:v1', JSON.stringify({ version: 1, exercises: [{ id: 'x', name: 'Altübung' }], days: [{ id: 'd', name: 'Alter Tag', items: [] }], sessions: [] })))
  await login(p3)
  await p3.waitForSelector('text=Welche Daten sollen gelten?')
  ok(true, 'Konflikt-Dialog beim ersten Login mit Daten auf beiden Seiten')
  await p3.screenshot({ path: 'konflikt.png' })
  await p3.click('button:has-text("Daten dieses Geräts hochladen")')
  await sleep(1500)
  s = await state()
  ok(Object.values(s.records)[0].data.days[0].name === 'Alter Tag', 'Gerätedaten nach Wahl hochgeladen')
  ok(await p3.evaluate(() => localStorage.getItem('fitnessprogress:v1') === null), 'Altbestand-Schlüssel aufgeräumt (Backup bleibt)')

  // Abmelden
  await p3.click('.tab:has-text("Daten")')
  await p3.click('button:has-text("Abmelden")')
  await p3.waitForSelector('button[type=submit]')
  ok(await p3.evaluate(() => !Object.keys(localStorage).some((k) => k.startsWith('fitnessprogress:v1:user:'))), 'Abmelden entfernt lokalen Nutzer-Cache')

  await browser.close()
  console.log('fertig')
})()
