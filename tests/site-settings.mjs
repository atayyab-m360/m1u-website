// LOCAL test of the website build with Site settings from the CMS. Never run it against
// production: it publishes test values in the CMS, builds the site several times into temporary
// folders, and puts the original values back by restoring their version.
//
//   CMS_URL=http://localhost:3000 PUBLISHER_EMAIL=... PUBLISHER_PASSWORD=... node tests/site-settings.mjs
//
// Checks: every typed copy is filled from the published settings and nothing else changes;
// drafts never reach a build; unpublished settings stop the build; restoring the earlier version
// brings back the same site byte for byte; donations stay off; a stray copy of a setting in
// assets/content.js, or an unknown placeholder, stops the build.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import vm from 'node:vm'

const run = promisify(execFile)
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const B = (process.env.CMS_URL || 'http://localhost:3000').replace(/\/$/, '')
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(B)) {
  console.error('This test changes CMS content. It only runs against a local CMS (http://localhost...).')
  process.exit(2)
}
const { PUBLISHER_EMAIL: EMAIL, PUBLISHER_PASSWORD: PASSWORD } = process.env
if (!EMAIL || !PASSWORD) {
  console.error('Set PUBLISHER_EMAIL and PUBLISHER_PASSWORD (the local Publisher).')
  process.exit(2)
}
const results = []
const check = (name, ok, detail = '') => {
  results.push(Boolean(ok))
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `  [${detail}]` : ''}`)
}
const api = async (method, p, { token, json } = {}) => {
  const headers = {}
  if (token) headers.Authorization = `JWT ${token}`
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
const G = '/api/globals/site-settings'
const work = await mkdtemp(path.join(tmpdir(), 'm1u-site-settings-'))
let key = ''
const build = async (name, root = ROOT) => {
  const out = path.join(work, name)
  try {
    const r = await run(process.execPath, [path.join(root, 'build.mjs')], { cwd: root, env: { ...process.env, CMS_URL: B, CMS_API_KEY: key, OUT_DIR: out }, maxBuffer: 1 << 24 })
    return { ok: true, out, log: r.stdout + r.stderr }
  } catch (err) {
    return { ok: false, out, log: String(err.stdout || '') + String(err.stderr || '') }
  }
}
const filesOf = async (dir, rel = '') => {
  const list = []
  for (const e of await readdir(path.join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name
    if (e.isDirectory()) list.push(...(await filesOf(dir, r)))
    else list.push(r)
  }
  return list.sort()
}
const siteOf = async (dir) => {
  const s = { window: {} }
  vm.runInNewContext(await readFile(path.join(dir, 'assets/content.js'), 'utf8'), s)
  return s.window.M1U.site
}
const ORIGINAL = {
  email: 'abdul@m1u.org',
  bookingUrl: 'https://book.m1u.org',
  volunteerUrl: 'https://form.jotform.com/262165355132048',
  instagram: 'https://www.instagram.com/m1u_mission1ummah/',
  youtube: 'https://www.youtube.com/@MissionUmmah',
  minar360: 'https://minar360.com',
}
const tag = randomUUID().slice(0, 8)
const NEW = {
  email: `owner-${tag}@example.org`,
  bookingUrl: `https://example.org/book-${tag}`,
  volunteerUrl: `https://example.org/volunteer-${tag}`,
  instagram: `https://example.org/instagram-${tag}`,
  youtube: `https://example.org/youtube-${tag}`,
  minar360: `https://example.org/minar-${tag}`,
}
const NEW_FOOTER = { before: `Test words ${tag}, please`, linkText: `write to us ${tag}`, after: 'and we will reply.' }
const FIELD = { email: 'contactEmail', bookingUrl: 'bookingUrl', volunteerUrl: 'volunteerUrl', instagram: 'instagramUrl', youtube: 'youtubeUrl', minar360: 'minar360Url' }
// Where each value is typed in the pages (count of href="..." occurrences).
const EXPECTED_HREFS = {
  'index.html': { 'mailto:email': 4, bookingUrl: 3, volunteerUrl: 1, minar360: 1 },
  'initiatives/index.html': { 'mailto:email': 1, bookingUrl: 1 },
  'initiatives/food4thought/index.html': { 'mailto:email': 1 },
  'calls-to-action/index.html': { 'mailto:email': 1 },
}
const hrefCount = (html, value) => html.split(`href="${value}"`).length - 1

let P = null
let builderId = null
let restoreVersion = null
try {
  P = (await api('POST', '/api/users/login', { json: { email: EMAIL, password: PASSWORD } })).data?.token
  key = randomUUID() + randomUUID()
  const bu = await api('POST', '/api/users', { token: P, json: { email: `builder-${tag}@site.test`, password: randomUUID(), role: 'builder', enableAPIKey: true, apiKey: key } })
  builderId = bu.data?.doc?.id
  check('Publisher signs in and a website key is created', Boolean(P) && bu.status === 201)
  const start = (await api('GET', `${G}?depth=0&draft=false`, { token: P })).data
  check('Site settings are published with the current values', start?._status === 'published' && Object.entries(FIELD).every(([k, f]) => start[f] === ORIGINAL[k]))
  const versions = (await api('GET', `${G}/versions?sort=-updatedAt&depth=0&limit=50&where[version._status][equals]=published`, { token: P })).data?.docs || []
  restoreVersion = versions[0]?.id
  check('The published version to restore afterwards is known', Boolean(restoreVersion))

  // 1. The current values.
  const a = await build('a')
  check('Build with the current values succeeds', a.ok, a.ok ? '' : a.log.slice(-300))
  const aFiles = await filesOf(a.out)
  for (const [f, want] of Object.entries(EXPECTED_HREFS)) {
    const html = await readFile(path.join(a.out, f), 'utf8')
    const counts = Object.fromEntries(Object.keys(want).map((k) => [k, hrefCount(html, k.startsWith('mailto:') ? `mailto:${ORIGINAL.email}` : ORIGINAL[k])]))
    check(`${f}: every typed link is filled with today's value`, JSON.stringify(counts) === JSON.stringify(want) && !html.includes('{{'), JSON.stringify(counts))
  }
  for (const f of aFiles.filter((x) => x.endsWith('.html') || x.endsWith('.js'))) {
    if ((await readFile(path.join(a.out, f), 'utf8')).includes('{{site.')) check(`${f} has no unfilled placeholder`, false)
  }
  const aSite = await siteOf(a.out)
  check('content.js: settings, footer message and donateUrl null', Object.entries(ORIGINAL).every(([k, v]) => aSite[k] === v) && aSite.footerMessage?.linkText === 'contact us directly' && aSite.donateUrl === null)
  const aManifest = JSON.parse(await readFile(path.join(a.out, 'build-manifest.json'), 'utf8'))
  check('build-manifest.json records the Site settings version', aManifest.siteSettings?.version === start.updatedAt)

  // 2. A draft never reaches a build.
  const draftEmail = `draft-${tag}@example.org`
  const ds = await api('POST', `${G}?draft=true`, { token: P, json: { contactEmail: draftEmail, footerMessage: { ...start.footerMessage, linkText: `draft words ${tag}` } } })
  const d = await build('draft')
  let leaked = false
  for (const f of await filesOf(d.out)) if ((await readFile(path.join(d.out, f), 'utf8')).includes(tag)) leaked = true
  check('A saved draft does not reach the build', ds.status === 200 && d.ok && !leaked)

  // 3. Publishing new values changes every place they are used, and nothing else.
  const pub = await api('POST', G, { token: P, json: { ...Object.fromEntries(Object.entries(FIELD).map(([k, f]) => [f, NEW[k]])), footerMessage: NEW_FOOTER, _status: 'published' } })
  check('Publisher publishes new values', pub.status === 200, `${pub.status} ${pub.text.slice(0, 120)}`)
  const b = await build('b')
  check('Build with the new values succeeds', b.ok, b.ok ? '' : b.log.slice(-300))
  const bFiles = await filesOf(b.out)
  check('Same files in both builds', JSON.stringify(aFiles) === JSON.stringify(bFiles))
  const swap = (s) => {
    let out = s.split(`mailto:${ORIGINAL.email}`).join(`mailto:${NEW.email}`)
    for (const k of ['bookingUrl', 'volunteerUrl', 'minar360']) out = out.split(`href="${ORIGINAL[k]}"`).join(`href="${NEW[k]}"`)
    return out
  }
  let otherChanges = []
  for (const f of aFiles) {
    if (f === 'assets/content.js' || f === 'build-manifest.json') continue
    const [x, y] = await Promise.all([readFile(path.join(a.out, f)), readFile(path.join(b.out, f))])
    const same = f.endsWith('.html') ? swap(x.toString('utf8')) === y.toString('utf8') : x.equals(y)
    if (!same) otherChanges.push(f)
  }
  check('Pages change exactly where the settings are used, and nowhere else', otherChanges.length === 0, otherChanges.join(', '))
  let oldLeft = []
  for (const f of bFiles.filter((x) => x.endsWith('.html'))) {
    const html = await readFile(path.join(b.out, f), 'utf8')
    for (const v of Object.values(ORIGINAL)) if (html.includes(`href="${v}"`) || html.includes(`mailto:${v}`)) oldLeft.push(`${f}: ${v}`)
  }
  check('No page still links to an old value', oldLeft.length === 0, oldLeft.join(', '))
  const bSite = await siteOf(b.out)
  const aRest = { ...aSite }
  const bRest = { ...bSite }
  for (const k of [...Object.keys(ORIGINAL), 'footerMessage']) {
    delete aRest[k]
    delete bRest[k]
  }
  check('content.js: new values and footer message, everything else unchanged', Object.entries(NEW).every(([k, v]) => bSite[k] === v) && JSON.stringify(bSite.footerMessage) === JSON.stringify(NEW_FOOTER) && JSON.stringify(aRest) === JSON.stringify(bRest) && bSite.donateUrl === null)
  const sa = { window: {} }
  const sb = { window: {} }
  vm.runInNewContext(await readFile(path.join(a.out, 'assets/content.js'), 'utf8'), sa)
  vm.runInNewContext(await readFile(path.join(b.out, 'assets/content.js'), 'utf8'), sb)
  delete sa.window.M1U.site
  delete sb.window.M1U.site
  check('content.js: events, Impact cards and the rest are unchanged', JSON.stringify(sa.window.M1U) === JSON.stringify(sb.window.M1U))

  // 4. Unpublished settings stop the build.
  const un = await api('POST', G, { token: P, json: { _status: 'draft' } })
  const c = await build('unpublished')
  check('Unpublished Site settings stop the build', un.status === 200 && !c.ok && /Site settings have not been published/.test(c.log), c.log.slice(-160))

  // 5. Restoring the earlier version brings the same site back, byte for byte.
  const rs = await api('POST', `${G}/versions/${restoreVersion}`, { token: P })
  let now = (await api('GET', `${G}?depth=0&draft=false`, { token: P })).data
  if (now?._status !== 'published') await api('POST', G, { token: P, json: { _status: 'published' } })
  now = (await api('GET', `${G}?depth=0&draft=false`, { token: P })).data
  check('Publisher restores the earlier version', rs.status === 200 && now?._status === 'published' && Object.entries(FIELD).every(([k, f]) => now[f] === ORIGINAL[k]), `${rs.status}`)
  const r = await build('restored')
  let differ = []
  for (const f of aFiles) {
    if (f === 'build-manifest.json') continue
    const [x, y] = await Promise.all([readFile(path.join(a.out, f)), readFile(path.join(r.out, f))])
    if (!x.equals(y)) differ.push(f)
  }
  check('After the restore the built site is byte-identical to the first build', r.ok && differ.length === 0, differ.join(', '))

  // 6. Safety stops, on a temporary copy of the website.
  const copy = path.join(work, 'repo')
  await cp(ROOT, copy, { recursive: true, filter: (src) => !/[/\\](\.git|node_modules|dist)([/\\]|$)/.test(src.slice(ROOT.length)) })
  const contentJs = await readFile(path.join(copy, 'assets/content.js'), 'utf8')
  await writeFile(path.join(copy, 'assets/content.js'), contentJs.replace('"url": "https://m1u.org",', '"url": "https://m1u.org",\n    "email": "old@example.org",'))
  const s1 = await build('stray', copy)
  check('A setting typed again in assets/content.js stops the build', !s1.ok && /comes from the CMS Site settings now/.test(s1.log), s1.log.slice(-160))
  await writeFile(path.join(copy, 'assets/content.js'), contentJs)
  const page = await readFile(path.join(copy, 'impact/index.html'), 'utf8')
  await writeFile(path.join(copy, 'impact/index.html'), page.replace('</main>', '<a href="{{site.donate}}">x</a></main>'))
  const s2 = await build('unknown', copy)
  check('An unknown placeholder stops the build', !s2.ok && /Unknown placeholder \{\{site\.donate\}\}/.test(s2.log), s2.log.slice(-160))
  await writeFile(path.join(copy, 'impact/index.html'), page)
  const s3 = await build('copy-ok', copy)
  check('The unchanged copy builds again', s3.ok, s3.ok ? '' : s3.log.slice(-200))
} finally {
  if (P) {
    const now = (await api('GET', `${G}?depth=0&draft=true`, { token: P })).data
    const fine = now?._status === 'published' && Object.entries(FIELD).every(([k, f]) => now[f] === ORIGINAL[k])
    if (!fine && restoreVersion) {
      await api('POST', `${G}/versions/${restoreVersion}`, { token: P })
      await api('POST', G, { token: P, json: { _status: 'published' } })
      console.log('Restored Site settings after a failure.')
    }
    if (builderId) await api('DELETE', `/api/users/${builderId}`, { token: P })
  }
  await rm(work, { recursive: true, force: true })
}
const passed = results.filter(Boolean).length
console.log(`RESULT ${passed} / ${results.length}`)
process.exit(passed === results.length ? 0 : 1)
