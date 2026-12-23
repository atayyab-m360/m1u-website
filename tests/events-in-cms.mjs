// LOCAL test for the events that moved from this repository into the CMS. Never run it against
// the production CMS: it publishes, unpublishes and edits those events.
//
//   CMS_URL=http://localhost:3000 PUBLISHER_EMAIL=... PUBLISHER_PASSWORD=... node tests/events-in-cms.mjs
//
// Needs a local CMS with migration 20261223_150000_events_into_cms applied. It creates a website
// key for itself and deletes it at the end, and puts every event back as it found it.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const B = (process.env.CMS_URL || 'http://localhost:3000').replace(/\/$/, '')
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(B)) {
  console.error('This test changes events. It only runs against a local CMS (http://localhost...).')
  process.exit(2)
}
const { PUBLISHER_EMAIL: EMAIL, PUBLISHER_PASSWORD: PASSWORD } = process.env
if (!EMAIL || !PASSWORD) {
  console.error('Set PUBLISHER_EMAIL and PUBLISHER_PASSWORD (the local Publisher).')
  process.exit(2)
}
const MOVED = ['thabaat-dinner-2026', 'imam-training-conflict-resolution-2026', 'imam-financial-literacy-2026']
const results = []
const check = (name, ok, detail = '') => {
  results.push(Boolean(ok))
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `  [${detail}]` : ''}`)
}
const api = async (method, p, { token, json } = {}) => {
  const headers = token ? { Authorization: `JWT ${token}` } : {}
  if (json) headers['Content-Type'] = 'application/json'
  const res = await fetch(B + p, { method, headers, body: json ? JSON.stringify(json) : undefined })
  const text = await res.text()
  let data = null
  try {
    data = JSON.parse(text)
  } catch {
    /* not JSON */
  }
  return { status: res.status, data, text }
}
const work = mkdtempSync(path.join(tmpdir(), 'events-in-cms-'))
let n = 0
const build = (key, site = ROOT) => {
  const out = path.join(work, `out${++n}`)
  try {
    const log = execFileSync('node', [path.join(site, 'build.mjs')], { env: { ...process.env, CMS_URL: B, CMS_API_KEY: key, OUT_DIR: out }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, out, log }
  } catch (e) {
    return { ok: false, out, log: `${e.stdout || ''}${e.stderr || ''}` }
  }
}
const events = (out) => {
  const s = { window: {} }
  vm.runInNewContext(readFileSync(path.join(out, 'assets/content.js'), 'utf8'), s)
  return s.window.M1U.events
}
const pagesOf = (out) => JSON.parse(readFileSync(path.join(out, 'events/manifest.json'), 'utf8')).pages
const last = (r) => r.log.trim().split('\n').filter((l) => /BUILD FAILED|Built/.test(l)).pop() || ''

let T = null
let builder = null
const saved = {}
try {
  T = (await api('POST', '/api/users/login', { json: { email: EMAIL, password: PASSWORD } })).data?.token
  check('Publisher signs in', Boolean(T))
  const key = randomUUID() + randomUUID()
  builder = (await api('POST', '/api/users', { token: T, json: { email: `builder-${randomUUID().slice(0, 8)}@events.test`, password: randomUUID(), role: 'builder', enableAPIKey: true, apiKey: key } })).data?.doc?.id
  const docs = {}
  for (const slug of MOVED) {
    const r = await api('GET', `/api/events?where[slug][equals]=${slug}&depth=0&trash=true`, { token: T })
    check(`The CMS has exactly one ${slug}, published`, r.data?.totalDocs === 1 && r.data.docs[0]._status === 'published', `${r.data?.totalDocs} found`)
    docs[slug] = r.data?.docs?.[0]
    saved[slug] = docs[slug]
  }
  const dup = await api('POST', '/api/events?draft=true', { token: T, json: { title: 'Duplicate', slug: MOVED[0], date: '2026-12-06T12:00:00.000Z' } })
  check('A second event with the same page address is refused', dup.status === 400, `${dup.status}`)

  const b0 = build(key)
  const ev0 = b0.ok ? events(b0.out) : []
  check('Website builds', b0.ok, last(b0))
  for (const slug of MOVED) check(`${slug} appears exactly once`, ev0.filter((e) => e.id === slug).length === 1)
  check('Thabaat Dinner stays a card: no page of its own', !existsSync(path.join(b0.out, 'events/thabaat-dinner-2026')) && !pagesOf(b0.out).includes('/events/thabaat-dinner-2026/'))
  check('The two training pages exist', ['imam-training-conflict-resolution-2026', 'imam-financial-literacy-2026'].every((s) => existsSync(path.join(b0.out, `events/${s}/index.html`)) && pagesOf(b0.out).includes(`/events/${s}/`)))
  check('Conflict Resolution has no recording yet', ev0.find((e) => e.id === 'imam-training-conflict-resolution-2026')?.recording === null)

  // Unpublish each: it leaves the website completely; no old copy comes back.
  for (const slug of MOVED) {
    const u = await api('PATCH', `/api/events/${docs[slug].id}`, { token: T, json: { _status: 'draft' } })
    if (u.status !== 200) check(`Unpublish ${slug}`, false, `${u.status} ${u.text.slice(0, 120)}`)
  }
  const b1 = build(key)
  const ev1 = b1.ok ? events(b1.out) : [{ id: 'build failed' }]
  check('After unpublishing all three, none of them is on the website', b1.ok && MOVED.every((s) => !ev1.some((e) => e.id === s)), last(b1))
  check('...and none of their pages exists', b1.ok && MOVED.every((s) => !existsSync(path.join(b1.out, `events/${s}`))) && pagesOf(b1.out).length === 0)
  check('...and their names are nowhere in the built site', b1.ok && !readFileSync(path.join(b1.out, 'assets/content.js'), 'utf8').match(/Thabaat Dinner|Conflict Resolution &|Grow Your Wealth/))

  // A copy coming back into this repository (for example by reverting a file) stops the build.
  const site = path.join(work, 'site')
  cpSync(ROOT, site, { recursive: true, filter: (p) => !/[\\/](\.git|dist|node_modules)$/.test(p) })
  const cj = readFileSync(path.join(site, 'assets/content.js'), 'utf8').replace('"events": [],', '"events": [{ "id": "thabaat-dinner-2026", "title": "Thabaat Dinner", "date": "2026-12-06", "status": "scheduled" }],')
  writeFileSync(path.join(site, 'assets/content.js'), cj)
  const b2 = build(key, site)
  check('An old copy in assets/content.js stops the build', !b2.ok && /edited in the CMS now/.test(b2.log), last(b2))

  // Publish again: back exactly as before.
  for (const slug of MOVED) await api('PATCH', `/api/events/${docs[slug].id}`, { token: T, json: { _status: 'published' } })
  const b3 = build(key)
  check('Published again, all three are back once, unchanged', b3.ok && JSON.stringify(events(b3.out)) === JSON.stringify(ev0), last(b3))
  check('...with the same pages', b3.ok && ['imam-training-conflict-resolution-2026', 'imam-financial-literacy-2026'].every((s) => readFileSync(path.join(b3.out, `events/${s}/index.html`), 'utf8') === readFileSync(path.join(b0.out, `events/${s}/index.html`), 'utf8')))

  // What the owner will do next: add the YouTube recording to Conflict Resolution and publish.
  const cr = docs['imam-training-conflict-resolution-2026']
  const rec = await api('PATCH', `/api/events/${cr.id}`, { token: T, json: { _status: 'published', recording: { youtubeUrl: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', label: 'Watch on YouTube' } } })
  const b4 = build(key)
  const crLive = b4.ok ? events(b4.out).find((e) => e.id === cr.slug) : null
  check('Adding a YouTube recording in the CMS puts it on the event', rec.status === 200 && crLive?.recording?.href === 'https://www.youtube.com/watch?v=aaaaaaaaaaa', `${rec.status} ${last(b4)}`)

  // An event that gains details gets its page (the card then links to it), and loses it again.
  const th = docs['thabaat-dinner-2026']
  await api('PATCH', `/api/events/${th.id}`, { token: T, json: { _status: 'published', topics: [{ topic: 'Test topic' }] } })
  const b5 = build(key)
  check('Thabaat with a topic gets a page', b5.ok && existsSync(path.join(b5.out, 'events/thabaat-dinner-2026/index.html')), last(b5))
} finally {
  // Put every event back exactly as it was (all fields of the version found at the start).
  if (T) {
    for (const [slug, doc] of Object.entries(saved)) {
      if (!doc) continue
      const { id, createdAt: _c, updatedAt: _u, ...rest } = doc
      const r = await api('PATCH', `/api/events/${id}`, { token: T, json: { ...rest, _status: 'published' } })
      if (r.status !== 200) console.log(`WARNING: could not restore ${slug} (${r.status})`)
    }
  }
  if (T && process.env.KEEP_KEY !== '1') {
    const key2 = randomUUID() + randomUUID()
    const tmp = (await api('POST', '/api/users', { token: T, json: { email: `builder-${randomUUID().slice(0, 8)}@events.test`, password: randomUUID(), role: 'builder', enableAPIKey: true, apiKey: key2 } })).data?.doc?.id
    const b9 = build(key2)
    const restored = b9.ok ? events(b9.out) : []
    check('Clean-up: all three events restored as they were', b9.ok && MOVED.every((s) => restored.filter((e) => e.id === s).length === 1) && !existsSync(path.join(b9.out, 'events/thabaat-dinner-2026')) && restored.find((e) => e.id === 'imam-training-conflict-resolution-2026')?.recording === null, last(b9))
    for (const u of [tmp, builder]) if (u) await api('DELETE', `/api/users/${u}`, { token: T })
  }
  rmSync(work, { recursive: true, force: true })
}
const passed = results.filter(Boolean).length
console.log(`RESULT ${passed} / ${results.length}`)
process.exit(passed === results.length ? 0 : 1)
