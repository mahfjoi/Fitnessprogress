// Nachbau der benötigten PocketBase-API (Login, fitness_data) + Auslieferung von dist/ – nur für Tests.
// Testnutzer: a@test.de / geheim123. Zustand abrufbar unter /__state.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
const DIST = process.argv[2] || new URL("../../dist", import.meta.url).pathname
const PORT = Number(process.env.PORT || 4173)
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const token = (id) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ id, exp: Math.floor(Date.now() / 1000) + 86400, type: 'auth', collectionId: 'users' })}.sig`
const users = { 'a@test.de': { id: 'u1', pw: 'geheim123' } }
const records = {}
let n = 0
const log = []
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
const authId = (req) => { const t = req.headers.authorization; if (!t) return null; try { return JSON.parse(Buffer.from(t.split('.')[1], 'base64url')).id } catch { return null } }
http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    const u = new URL(req.url, 'http://x')
    if (u.pathname.startsWith('/api/')) log.push(`${req.method} ${u.pathname}`)
    if (u.pathname === '/__state') return json(res, 200, { records, log })
    if (u.pathname === '/api/collections/users/auth-with-password') {
      const b = JSON.parse(body); const usr = users[b.identity]
      if (!usr || usr.pw !== b.password) return json(res, 400, { message: 'Failed to authenticate.', status: 400, data: {} })
      return json(res, 200, { token: token(usr.id), record: { id: usr.id, email: b.identity, collectionId: 'users', collectionName: 'users' } })
    }
    if (u.pathname === '/api/collections/users/auth-refresh') {
      const id = authId(req); if (!id) return json(res, 401, { message: 'x', status: 401, data: {} })
      return json(res, 200, { token: token(id), record: { id, email: 'a@test.de', collectionId: 'users', collectionName: 'users' } })
    }
    if (u.pathname.startsWith('/api/collections/fitness_data/records')) {
      const id = authId(req); if (!id) return json(res, 401, { message: 'x', status: 401, data: {} })
      const rid = u.pathname.split('/')[5]
      if (req.method === 'GET') { const items = Object.values(records).filter((r) => r.user === id); return json(res, 200, { page: 1, perPage: 1, totalItems: items.length, totalPages: 1, items }) }
      if (req.method === 'POST') { const b = JSON.parse(body); if (Object.values(records).some((r) => r.user === b.user)) return json(res, 400, { message: 'unique', status: 400, data: {} }); const r = { id: 'r' + ++n, ...b }; records[r.id] = r; return json(res, 200, r) }
      if (req.method === 'PATCH') { const r = records[rid]; if (!r || r.user !== id) return json(res, 404, { message: 'nf', status: 404, data: {} }); Object.assign(r, JSON.parse(body)); return json(res, 200, r) }
    }
    if (u.pathname.startsWith('/api/')) return json(res, 404, { message: 'nf', status: 404, data: {} })
    let f = path.join(DIST, u.pathname)
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html')
    const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' }
    res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res)
  })
}).listen(PORT, () => console.log("Mock-PocketBase auf http://localhost:" + PORT))
