// Builds m1u.org: every file in this repository exactly as it is, plus what is published in the
// M1U CMS: Site settings (contact email, links, footer message), events, Our Impact cards, the
// About section and the team. Run by Vercel (see vercel.json): node build.mjs
//
// Environment (Vercel project m1u-website):
//   CMS_URL      Config  address of the CMS admin, for example https://m1u-cms-admin.vercel.app
//   CMS_API_KEY  Secret  API key of the CMS "Website builder (read-only robot)" account
//
// Safety rules:
// - Hand-maintained files are copied byte for byte. assets/content.js keeps every byte and
//   only gains lines appended at the end (CMS events, and the Our Impact cards, which replace
//   its impact list); events/manifest.json only gains CMS pages.
// - A CMS event can never replace a hand-maintained event or page. An Our Impact card can never
//   take an element id already used on the home page or the Our Impact page.
// - index.html changes only between its <!-- cms:about --> and <!-- cms:team --> markers, which
//   are filled from the CMS About Us text and team.
// - Events that moved from this repository into the CMS (MOVED_TO_CMS) may never come back as
//   hand-maintained copies, so unpublishing one in the CMS takes it off the website for good.
// - Pages may contain {{site.<name>}} placeholders, filled from the published Site settings
//   (escaped). Nothing else in a page changes, and an unknown or unfilled placeholder stops the
//   build. The Site settings never include a donate link: donateUrl is always null.
// - Any problem stops the build. Vercel then keeps serving the previous deployment.

import { createHash } from 'node:crypto'
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import vm from 'node:vm'

const ROOT = path.dirname(new URL(import.meta.url).pathname)
const DIST = path.resolve(ROOT, process.env.OUT_DIR || 'dist')
const CMS_URL = (process.env.CMS_URL || '').trim().replace(/\/$/, '')
const CMS_API_KEY = (process.env.CMS_API_KEY || '').trim()

// Files and folders used only to build the site, plus README.md, which the live site has never
// served (it returned 404 before the CMS build). Everything else is published as it is.
const BUILD_ONLY = new Set(['.git', '.github', '.vercel', 'node_modules', 'dist', '_build', 'tests', 'build.mjs', 'vercel.json', 'package.json', '.gitignore', 'README.md'])

// Same rules as the CMS (admin/src/lib/youtube.ts and admin/src/lib/eventLinks.ts).
const YOUTUBE_URL =
  /^https:\/\/(?:(?:www\.|m\.)?youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|embed\/|shorts\/|live\/)|www\.youtube-nocookie\.com\/embed\/|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[?&#][^\s]*)?$/
const isSafeEventLink = (value) => {
  if (typeof value !== 'string') return false
  const v = value.trim()
  if (!v || /\s/.test(v)) return false
  let u
  try {
    u = new URL(v)
  } catch {
    return false
  }
  if (u.protocol === 'https:') return Boolean(u.hostname) && u.hostname.includes('.') && !u.username && !u.password
  if (u.protocol === 'mailto:') return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(decodeURIComponent(u.pathname))
  return false
}
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
// Same rules as the CMS (admin/src/collections/Events.ts).
const EVENT_WEBSITE_IMAGE = /^\/images\/(?:[a-z0-9][a-z0-9._-]*\/)*[a-z0-9][a-z0-9._-]*\.(?:jpe?g|png|webp)$/
const isSafeExtraLink = (v) => typeof v === 'string' && ((/^\/(?!\/)[^\s]*$/.test(v) && v.trim() === v) || (v.startsWith('https://') && isSafeEventLink(v)))
// Same rules as the CMS (admin/src/lib/siteSettings.ts).
const isSiteEmail = (v) =>
  typeof v === 'string' && v.length <= 254 && /^[^@\s<>"'()\\,;:]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(v)
const isSiteLink = (v) => {
  if (typeof v !== 'string' || v.length > 500 || !v.startsWith('https://') || /[\s"'<>\\`]/.test(v)) return false
  let u
  try {
    u = new URL(v)
  } catch {
    return false
  }
  return u.protocol === 'https:' && u.hostname.includes('.') && !u.hostname.startsWith('.') && !u.hostname.endsWith('.') && !u.username && !u.password
}
const isPlainLine = (v) => typeof v === 'string' && !/[\r\n<>]/.test(v)
// The Site settings the build writes into window.M1U.site, and the CMS fields they come from.
const SITE_SETTINGS = { email: 'contactEmail', bookingUrl: 'bookingUrl', volunteerUrl: 'volunteerUrl', instagram: 'instagramUrl', youtube: 'youtubeUrl', minar360: 'minar360Url' }

// Events that used to live in assets/content.js and events/<page>/ and were moved into the CMS
// (CMS migration 20261223_150000_events_into_cms). Their only copy is the CMS one now.
const MOVED_TO_CMS = ['thabaat-dinner-2026', 'imam-training-conflict-resolution-2026', 'imam-financial-literacy-2026']

// Width and height of a JPEG or PNG, for the sharing tags. null if unknown.
const imageSize = (buf) => {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null
  let i = 2
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null
    const marker = buf[i + 1]
    const len = buf.readUInt16BE(i + 2)
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) }
    i += 2 + len
  }
  return null
}

const fail = (msg) => {
  console.error(`BUILD FAILED: ${msg}\nNothing was changed on the website; the previous deployment stays live.`)
  process.exit(1)
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const sha = (buf) => createHash('sha256').update(buf).digest('hex')
const isoDay = (v) => {
  if (!v) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime())
    ? null
    : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}
const cropParam = (c) => {
  if (!c || typeof c !== 'object') return ''
  const v = [c.x, c.y, c.w, c.h]
  if (!v.every((n) => typeof n === 'number' && Number.isFinite(n))) return ''
  return v.map((n) => Math.round(n * 1000) / 1000).join(',')
}
const idOf = (v) => (v && typeof v === 'object' ? v.id : v)
const present = (v) => v !== undefined && v !== null && v !== ''

// Network requests retry twice (the database may be waking up) and time out after 60 seconds.
async function request(url, opts = {}) {
  let last
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(60_000) })
      if (res.status < 500) return res
      last = `HTTP ${res.status}`
    } catch (err) {
      last = err.message
    }
    if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 3000))
  }
  fail(`${url.split('?')[0]} could not be reached (${last})`)
}
const auth = { Authorization: `users API-Key ${CMS_API_KEY}` }
async function cmsJson(pathAndQuery) {
  const res = await request(`${CMS_URL}${pathAndQuery}`, { headers: auth })
  if (!res.ok) fail(`The CMS returned HTTP ${res.status} for ${pathAndQuery.split('?')[0]}${res.status === 401 || res.status === 403 ? ' (check CMS_API_KEY)' : ''}`)
  return res.json()
}
// A public file exists if its first byte can be downloaded.
async function publicFileExists(url) {
  try {
    const res = await fetch(url, { headers: { Range: 'bytes=0-0' }, signal: AbortSignal.timeout(30_000) })
    await res.arrayBuffer()
    return res.status === 206 || res.status === 200
  } catch {
    return false
  }
}
async function save(rel, data) {
  const file = path.join(DIST, rel)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, data)
}
async function listFiles(dir, rel = '') {
  const out = []
  for (const ent of await readdir(dir, { withFileTypes: true })) {
    if (!rel && BUILD_ONLY.has(ent.name)) continue
    const r = rel ? `${rel}/${ent.name}` : ent.name
    if (ent.isDirectory()) out.push(...(await listFiles(path.join(dir, ent.name), r)))
    else if (ent.isFile()) out.push(r)
  }
  return out
}

if (!CMS_URL) fail('CMS_URL is not set')
if (!/^https:\/\//.test(CMS_URL) && !/^http:\/\/(127\.0\.0\.1|localhost)(:|$)/.test(CMS_URL)) fail('CMS_URL must start with https://')
if (!CMS_API_KEY) fail('CMS_API_KEY is not set')

// 1. The website as it is in this repository.
await rm(DIST, { recursive: true, force: true })
const files = await listFiles(ROOT)
for (const f of files) {
  await mkdir(path.dirname(path.join(DIST, f)), { recursive: true })
  await copyFile(path.join(ROOT, f), path.join(DIST, f))
}
const contentJs = await readFile(path.join(ROOT, 'assets/content.js'), 'utf8')
const sandbox = { window: {} }
vm.runInNewContext(contentJs, sandbox)
const M = sandbox.window.M1U
if (!M || !Array.isArray(M.events) || !M.site) fail('assets/content.js did not define window.M1U with site and events')
const SITE_URL = String(M.site.url || '').replace(/\/$/, '')
if (!/^https:\/\//.test(SITE_URL)) fail('site.url in assets/content.js is not an https address')
for (const k of [...Object.keys(SITE_SETTINGS), 'footerMessage']) {
  if (k in M.site) fail(`site.${k} in assets/content.js comes from the CMS Site settings now. Remove it from assets/content.js`)
}

// 1b. Site settings published in the CMS: contact email, links and the footer message.
const settings = await cmsJson(`/api/globals/site-settings?${new URLSearchParams({ depth: '0', draft: 'false' })}`)
if (settings._status !== 'published') fail('Site settings have not been published in the CMS (or were unpublished). Publish them to build the website')
const siteValues = {}
for (const [key, field] of Object.entries(SITE_SETTINGS)) {
  const v = String(settings[field] ?? '').trim()
  if (key === 'email' ? !isSiteEmail(v) : !isSiteLink(v)) fail(`Site settings: ${field} is missing or not valid`)
  siteValues[key] = v
}
const fm = settings.footerMessage || {}
const footerMessage = { before: String(fm.before ?? '').trim(), linkText: String(fm.linkText ?? '').trim(), after: String(fm.after ?? '').trim() }
if (!footerMessage.before || !footerMessage.linkText || !Object.values(footerMessage).every(isPlainLine)) fail('Site settings: the footer message is missing or not plain text')
// Filled into {{site.<name>}} placeholders in the pages, escaped for an attribute.
const fillSite = (html, file) =>
  html.replace(/\{\{site\.([A-Za-z0-9]+)\}\}/g, (m, k) => (k in siteValues ? String(siteValues[k]).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : fail(`Unknown placeholder ${m} in ${file}`)))
const filledPages = new Map()
for (const f of files.filter((x) => x.endsWith('.html'))) {
  const src = await readFile(path.join(ROOT, f), 'utf8')
  if (!src.includes('{{site.')) continue
  const out = fillSite(src, f)
  if (out.includes('{{site.')) fail(`${f} still has a {{site. placeholder after filling`)
  filledPages.set(f, out)
  if (f !== 'index.html') await save(f, out)
}
console.log(`CMS: Site settings (published ${settings.updatedAt}) filled into ${filledPages.size} page(s)`)
const handIds = new Set(M.events.map((e) => e.id))
const handManifest = JSON.parse(await readFile(path.join(ROOT, 'events/manifest.json'), 'utf8'))
const handPages = handManifest.pages || []
const pageTemplate = await readFile(path.join(ROOT, '_build/event-page.html'), 'utf8')
const isTaken = (slug) =>
  handIds.has(slug) || handPages.includes(`/events/${slug}/`) || files.some((f) => f.startsWith(`events/${slug}/`) || f.startsWith(`images/cms/${slug}/`))
for (const slug of MOVED_TO_CMS) {
  if (handIds.has(slug) || handPages.includes(`/events/${slug}/`) || files.some((f) => f.startsWith(`events/${slug}/`))) {
    fail(`The event ${slug} is edited in the CMS now. Remove its old copy from assets/content.js, events/manifest.json and events/${slug}/`)
  }
}
console.log(`Website: ${files.length} files copied unchanged, ${handIds.size} hand-maintained event(s), ${handPages.length} event page(s)`)

// 2. Published events from the CMS.
const query = new URLSearchParams({ 'where[_status][equals]': 'published', depth: '0', limit: '500', draft: 'false', trash: 'false', sort: 'date' })
const list = await cmsJson(`/api/events?${query}`)
const docs = (list.docs || []).filter((d) => d._status === 'published' && !d.deletedAt)
if (typeof list.totalDocs === 'number' && list.totalDocs > (list.docs || []).length) fail(`The CMS has ${list.totalDocs} published events; this build reads at most 500`)
console.log(`CMS: ${docs.length} published event(s) from ${CMS_URL}`)

const cmsEvents = []
const report = []
const seen = new Set()
let photoCount = 0
for (const doc of docs) {
  if (!SLUG.test(doc.slug || '')) fail(`CMS event ${doc.id} has an invalid page address`)
  if (seen.has(doc.slug)) fail(`Two CMS events use the page address /events/${doc.slug}/`)
  seen.add(doc.slug)
  if (isTaken(doc.slug)) fail(`CMS event "${doc.title}" uses the page address /events/${doc.slug}/, which belongs to the website itself`)
  const date = isoDay(doc.date)
  if (!date) fail(`CMS event "${doc.title}" has no valid date`)

  const photos = []
  let cover = null
  for (const p of doc.photos || []) {
    const mediaId = idOf(p?.image)
    if (!present(mediaId)) {
      console.warn(`WARNING: skipped a missing photo in "${doc.title}"`)
      continue
    }
    if (!String(p.alt || '').trim()) fail(`A photo in "${doc.title}" has no alt text`)
    const crop = cropParam(p.crop)
    const out = {}
    let gone = false
    for (const size of ['card', 'large']) {
      const q = new URLSearchParams({ size })
      if (crop) q.set('crop', crop)
      const res = await request(`${CMS_URL}/api/photo-render/${encodeURIComponent(mediaId)}?${q}`, { headers: auth })
      if (res.status === 404) {
        gone = true
        break
      }
      if (!res.ok) fail(`Photo ${mediaId} in "${doc.title}" could not be prepared (HTTP ${res.status})`)
      const rel = `images/cms/${doc.slug}/${photos.length + 1}-${mediaId}-${size}.jpg`
      const buf = Buffer.from(await res.arrayBuffer())
      await save(rel, buf)
      out[size] = `/${rel}`
      if (size === 'large') out.largeSize = imageSize(buf)
    }
    if (gone) {
      console.warn(`WARNING: skipped photo ${mediaId} in "${doc.title}" because it was permanently deleted`)
      continue
    }
    photos.push({ src: out.card, alt: p.alt, caption: p.caption || '' })
    if (p.isCover) cover = { src: out.large, alt: p.alt, size: out.largeSize }
    photoCount++
  }

  let recording = null
  const yt = typeof doc.recording?.youtubeUrl === 'string' ? doc.recording.youtubeUrl.trim() : ''
  if (yt && YOUTUBE_URL.test(yt)) recording = { label: (doc.recording?.label || '').trim() || 'Watch on YouTube', href: yt }
  else if (yt) console.warn(`WARNING: left out the recording of "${doc.title}" because it is not a YouTube video address`)
  const videoId = idOf(doc.recording?.video)
  if (present(videoId)) {
    recording = null
    const vres = await request(`${CMS_URL}/api/videos/${encodeURIComponent(videoId)}?depth=0`, { headers: auth })
    const v = vres.ok ? await vres.json() : null
    const base = typeof v?.publicBase === 'string' ? v.publicBase : null
    const href = base ? `${base}/video.mp4` : null
    if (!href || !(await publicFileExists(href))) {
      console.warn(`WARNING: left out the video of "${doc.title}" because its public copy was not found`)
    } else {
      let poster = null
      const posterId = idOf(doc.recording?.poster)
      if (present(posterId)) {
        const pres = await request(`${CMS_URL}/api/photo-render/${encodeURIComponent(posterId)}?size=large`, { headers: auth })
        if (pres.ok) {
          const rel = `images/cms/${doc.slug}/poster-${posterId}.jpg`
          await save(rel, Buffer.from(await pres.arrayBuffer()))
          poster = `/${rel}`
        } else console.warn(`WARNING: left out the poster of "${doc.title}" (HTTP ${pres.status})`)
      }
      let captions = null
      if (String(doc.recording?.captions || '').trim()) {
        const cUrl = `${base}/captions-${doc.slug}.vtt`
        if (await publicFileExists(cUrl)) captions = cUrl
        else console.warn(`WARNING: left out the captions of "${doc.title}" because the public captions file was not found`)
      }
      recording = { type: 'video', label: 'Recording', href, poster, captions }
    }
  }

  let registration = null
  const reg = typeof doc.registration?.url === 'string' ? doc.registration.url.trim() : ''
  if (reg && isSafeEventLink(reg)) registration = { label: (doc.registration?.label || '').trim() || 'Register Now', href: reg }
  else if (reg) console.warn(`WARNING: left out the registration link of "${doc.title}" because it is not an https or mailto: address`)

  // Flyer: a photo from the CMS library, or an image that is already part of this website.
  let flyer = null
  let flyerSize = null
  const flyerAlt = String(doc.flyer?.alt || '').trim()
  const flyerId = idOf(doc.flyer?.image)
  const flyerPath = String(doc.flyer?.websiteImage || '').trim()
  if (present(flyerId)) {
    const res = await request(`${CMS_URL}/api/photo-render/${encodeURIComponent(flyerId)}?size=large`, { headers: auth })
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer())
      const rel = `images/cms/${doc.slug}/flyer-${flyerId}.jpg`
      await save(rel, buf)
      flyer = { src: `/${rel}`, alt: flyerAlt }
      flyerSize = imageSize(buf)
      photoCount++
    } else console.warn(`WARNING: left out the flyer of "${doc.title}" (HTTP ${res.status})`)
  } else if (flyerPath) {
    if (EVENT_WEBSITE_IMAGE.test(flyerPath) && files.includes(flyerPath.slice(1))) {
      flyer = { src: flyerPath, alt: flyerAlt }
      flyerSize = imageSize(await readFile(path.join(ROOT, flyerPath.slice(1))))
    } else console.warn(`WARNING: left out the flyer of "${doc.title}" because ${flyerPath} is not an image in this website`)
  }
  const text = (v) => String(v ?? '').trim() || null
  const speakers = (doc.speakers || [])
    .map((p) => {
      const name = String(p?.name || '').trim()
      const title = text(p?.title)
      const bio = text(p?.bio)
      if (!name) return null
      return title || bio ? { name, ...(title ? { title } : {}), ...(bio ? { bio } : {}) } : name
    })
    .filter(Boolean)
  const links = []
  for (const l of doc.links || []) {
    const label = String(l?.label || '').trim()
    const href = String(l?.url || '').trim()
    if (label && isSafeExtraLink(href)) links.push({ label, href })
    else if (label || href) console.warn(`WARNING: left out the link "${label || href}" of "${doc.title}"`)
  }
  const topics = (doc.topics || []).map((t) => String(t?.topic || '').trim()).filter(Boolean)
  const status = doc.eventStatus || 'scheduled'

  const event = {
    id: doc.slug,
    title: doc.title,
    program: doc.program || null,
    highlight: text(doc.highlight),
    date,
    time: doc.time || null,
    location: doc.location || null,
    format: String(doc.format || '').trim() || null,
    audience: text(doc.audience),
    presenter: text(doc.presenter),
    speakerLabel: text(doc.speakerLabel),
    speakers,
    description: doc.description || null,
    topics,
    status,
    featured: Boolean(doc.featured),
    registration,
    links,
    flyer,
    summary: String(doc.summary || '').trim() || null,
    useSummaryAfterEvent: Boolean(doc.useSummaryAfterEvent),
    recap: null,
    photos,
    recording,
    resources: [],
    outcomes: [],
    source: 'cms',
  }
  // Same rule as hasDetails() in assets/site.js: an event gets its own page only when its card
  // links to one. Otherwise it stays a card (for example a dinner with no flyer or recording).
  const hasPage =
    status !== 'canceled' &&
    Boolean(photos.length || recording?.href || topics.length || speakers.some((s) => typeof s === 'object') || flyer)
  cmsEvents.push(event)
  report.push({ id: doc.id, slug: doc.slug, version: doc.updatedAt, page: hasPage, photos: photos.length, recording: recording ? recording.type || 'youtube' : null })
  if (!hasPage) continue

  const url = `${SITE_URL}/events/${doc.slug}/`
  let desc = String(doc.sharing?.description || '').replace(/\s+/g, ' ').trim()
  if (!desc) {
    desc = String(doc.description || doc.summary || `${doc.title}, ${date}`).replace(/\s+/g, ' ').trim()
    if (desc.length > 160) desc = desc.slice(0, 159).replace(/\s+\S*$/, '') + '…'
  }
  // Sharing image: the flyer, otherwise the cover photo.
  const share = flyer ? { src: flyer.src, alt: flyer.alt, size: flyerSize } : cover ? { src: cover.src, alt: cover.alt, size: cover.size } : null
  const shareAlt = share ? String(doc.sharing?.imageAlt || '').trim() || share.alt : ''
  const ogImageTags = share
    ? `\n<meta property="og:image" content="${esc(SITE_URL + share.src)}">` +
      (share.size ? `\n<meta property="og:image:width" content="${share.size.width}">\n<meta property="og:image:height" content="${share.size.height}">` : '') +
      `\n<meta property="og:image:alt" content="${esc(shareAlt)}">`
    : ''
  const twitterImageTags = share ? `\n<meta name="twitter:image" content="${esc(SITE_URL + share.src)}">\n<meta name="twitter:image:alt" content="${esc(shareAlt)}">` : ''
  const values = { TITLE: esc(doc.title), DESCRIPTION: esc(desc), URL: esc(url), ID: esc(doc.slug), OG_IMAGE_TAGS: ogImageTags, TWITTER_IMAGE_TAGS: twitterImageTags, TWITTER_CARD: share ? 'summary_large_image' : 'summary' }
  const page = pageTemplate.replace(/\{\{([A-Z_]+)\}\}/g, (m, k) => (k in values ? values[k] : fail(`Unknown placeholder ${m} in _build/event-page.html`)))
  await save(`events/${doc.slug}/index.html`, page)
}

// 3. Our Impact cards published in the CMS. They replace the impact list in assets/content.js.
const impactQuery = new URLSearchParams({ 'where[_status][equals]': 'published', depth: '0', limit: '200', draft: 'false', trash: 'false', sort: 'order' })
const impactList = await cmsJson(`/api/impact?${impactQuery}`)
const impactDocs = (impactList.docs || []).filter((d) => d._status === 'published' && !d.deletedAt)
if (typeof impactList.totalDocs === 'number' && impactList.totalDocs > (impactList.docs || []).length) fail(`The CMS has ${impactList.totalDocs} published Our Impact cards; this build reads at most 200`)
// Ids already on the pages that show the cards, and ids site.js gives other items there.
const pageIds = new Set()
for (const f of ['index.html', 'impact/index.html', 'assets/site.js']) {
  for (const m of (await readFile(path.join(ROOT, f), 'utf8')).matchAll(/\bid="([A-Za-z0-9_-]+)"/g)) pageIds.add(m[1].toLowerCase())
}
for (const list of [M.events, M.initiatives || [], M.callsToAction || [], cmsEvents]) for (const x of list) if (x && x.id) pageIds.add(String(x.id).toLowerCase())
const impactCards = []
const impactReport = []
const anchors = new Set()
for (const doc of impactDocs) {
  const anchor = String(doc.anchor || '')
  const title = String(doc.title || '').trim()
  const contribution = String(doc.description || '').trim()
  if (!SLUG.test(anchor)) fail(`Our Impact card ${doc.id} has an invalid anchor`)
  if (anchors.has(anchor)) fail(`Two Our Impact cards use the anchor #${anchor}`)
  if (pageIds.has(anchor) || anchor.startsWith('hl-') || anchor.startsWith('session-')) fail(`Our Impact card "${title}" uses the anchor #${anchor}, which the website already uses`)
  if (!title || !contribution) fail(`Our Impact card ${doc.id} has no title or description`)
  anchors.add(anchor)
  const card = { id: anchor, org: title, contribution }
  const url = typeof doc.link?.url === 'string' ? doc.link.url.trim() : ''
  const label = typeof doc.link?.label === 'string' ? doc.link.label.trim() : ''
  if (url && label && isSafeEventLink(url) && url.startsWith('https://')) card.link = { label, href: url }
  else if (url || label) console.warn(`WARNING: left out the website link of "${title}" because it is incomplete or not an https address`)
  impactCards.push(card)
  impactReport.push({ id: doc.id, anchor, version: doc.updatedAt })
}
console.log(`CMS: ${impactCards.length} published Our Impact card(s)`)

// 3b. The About section and the team, from the CMS, into the marked regions of index.html.
const escText = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escAttr = (v) => escText(v).replace(/"/g, '&quot;')
const paragraphsOf = (text) => String(text ?? '').split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean)
const WEBSITE_IMAGE = /^\/images\/[a-z0-9][a-z0-9._-]*\.(?:jpe?g|png|webp)$/
const indexHtml = filledPages.get('index.html') ?? (await readFile(path.join(ROOT, 'index.html'), 'utf8'))
const region = (html, name) => {
  const start = html.indexOf(`<!-- cms:${name} `)
  const end = html.indexOf(`<!-- /cms:${name} -->`)
  if (start < 0 || end < start) fail(`index.html has no <!-- cms:${name} --> region`)
  const from = html.indexOf('\n', start) + 1
  return { from, to: end }
}

const about = await cmsJson(`/api/globals/about-us?${new URLSearchParams({ depth: '0', draft: 'false' })}`)
if (about._status !== 'published') fail('About Us has never been published in the CMS')
const v = about.vision || {}
const mission = about.mission || {}
const note = about.note || {}
if (!String(v.label || '').trim() || !String(v.lead || '').trim() || !String(mission.label || '').trim() || !String(mission.statement || '').trim()) fail('About Us is missing its vision or mission')
let aboutHtml =
  `      <span class="vision-label">${escText(v.label.trim())}</span>\n` +
  `      <h2 class="vision-line">${escText(v.lead.trim())}${String(v.emphasis || '').trim() ? `<br><em>${escText(v.emphasis.trim())}</em>` : ''}</h2>\n` +
  `      <span class="eyebrow" style="display:block;">${escText(mission.label.trim())}</span>\n` +
  `      <blockquote class="mission-statement">${escText(mission.statement.trim())}</blockquote>\n`
const noteTerm = String(note.term || '').trim()
const noteText = String(note.text || '').trim()
if (noteTerm || noteText) aboutHtml += `      <p class="waqf-note">${noteTerm ? `<strong>${escText(noteTerm)}</strong>${noteText ? ' ' : ''}` : ''}${escText(noteText)}</p>\n`
if (String(about.summary || '').trim()) aboutHtml += `      <p class="sec-sub" style="margin-top:34px;">${escText(about.summary.trim())}</p>\n`
const focus = (about.focusAreas || []).filter((f) => String(f?.label || '').trim())
if (focus.length) {
  aboutHtml += `      <div class="focus-pills">\n`
  for (const f of focus) aboutHtml += `        <span class="focus-pill">${escText([String(f.icon || '').trim(), f.label.trim()].filter(Boolean).join(' '))}</span>\n`
  aboutHtml += `      </div>\n`
}

const pubQuery = (sort) => new URLSearchParams({ 'where[_status][equals]': 'published', depth: '0', limit: '200', draft: 'false', trash: 'false', sort })
const groupList = await cmsJson(`/api/team-groups?${pubQuery('order')}`)
const memberList = await cmsJson(`/api/team?${pubQuery('order')}`)
for (const l of [groupList, memberList]) if (typeof l.totalDocs === 'number' && l.totalDocs > (l.docs || []).length) fail('The CMS has more than 200 published team members or groups; this build reads at most 200')
const groups = (groupList.docs || []).filter((g) => g._status === 'published' && !g.deletedAt)
const members = (memberList.docs || []).filter((m) => m._status === 'published' && !m.deletedAt)
const teamReport = []
const imageOf = async (m) => {
  const photoId = idOf(m.photo)
  if (present(photoId)) {
    const res = await request(`${CMS_URL}/api/photo-render/${encodeURIComponent(photoId)}?size=portrait`, { headers: auth })
    if (res.ok) {
      const rel = `images/cms/team/${encodeURIComponent(String(m.id))}-${encodeURIComponent(String(photoId))}.jpg`
      await save(rel, Buffer.from(await res.arrayBuffer()))
      photoCount++
      return `/${rel}`
    }
    console.warn(`WARNING: left out the photo of "${m.name}" (HTTP ${res.status})`)
    return null
  }
  const img = String(m.websiteImage || '').trim()
  if (!img) return null
  if (!WEBSITE_IMAGE.test(img) || !files.includes(img.slice(1))) {
    console.warn(`WARNING: left out the image of "${m.name}" because ${img} is not an image in this website`)
    return null
  }
  return img
}
let teamHtml =
  `    <span class="eyebrow">${escText(String(about.team?.eyebrow || '').trim())}</span>\n` +
  `    <h2 class="sec-title" style="margin-bottom:36px;">${escText(String(about.team?.heading || '').trim())}</h2>\n\n`
for (const g of groups) {
  const people = members.filter((m) => String(idOf(m.group)) === String(g.id))
  if (!people.length) continue
  if (g.layout === 'featured') {
    for (const m of people) {
      const src = await imageOf(m)
      const paras = paragraphsOf(m.bio)
      teamHtml +=
        `    <div class="president-block">\n` +
        (src ? `      <div class="pres-photo"><img src="${escAttr(src)}" alt="${escAttr(m.name)}"></div>\n` : '') +
        `      <div class="pres-info">\n` +
        `        <h3>${escText(m.name)}</h3>\n` +
        `        <span class="pres-role">${escText(m.role)}</span>\n` +
        paras.map((p, i) => `        <p${i ? ' style="margin-top:14px;"' : ''}>${escText(p)}</p>\n`).join('') +
        `      </div>\n` +
        `    </div>\n\n`
      teamReport.push({ id: m.id, version: m.updatedAt })
    }
    continue
  }
  teamHtml +=
    `    <div class="people-group">\n` +
    `      <div class="group-head">\n` +
    `        <span class="group-title">${escText(g.title)}</span>\n` +
    (String(g.note || '').trim() ? `        <span class="group-note">${escText(g.note.trim())}</span>\n` : '') +
    `      </div>\n` +
    `      <div class="leader-grid${people.length >= 3 ? ' is-three' : ''}">\n`
  for (const m of people) {
    const src = await imageOf(m)
    teamHtml +=
      `        <div class="leader-card">\n` +
      `          <div class="leader-head">\n` +
      (src ? `            <div class="leader-photo"><img src="${escAttr(src)}" alt="${escAttr(m.name)}"></div>\n` : '') +
      `            <div>\n` +
      `              <h3>${escText(m.name)}</h3>\n` +
      `              <span class="person-role">${escText(m.role)}</span>\n` +
      `            </div>\n` +
      `          </div>\n` +
      `          <div class="leader-bio">\n` +
      paragraphsOf(m.bio).map((p) => `            <p>${escText(p)}</p>\n`).join('') +
      `          </div>\n` +
      `        </div>\n`
    teamReport.push({ id: m.id, version: m.updatedAt })
  }
  teamHtml += `      </div>\n    </div>\n\n`
}
const left = members.filter((m) => !teamReport.some((t) => String(t.id) === String(m.id)))
for (const m of left) console.warn(`WARNING: left out team member "${m.name}" because their group is not published`)
const ra = region(indexHtml, 'about')
let builtIndex = indexHtml.slice(0, ra.from) + aboutHtml + indexHtml.slice(ra.to)
const rt = region(builtIndex, 'team')
builtIndex = builtIndex.slice(0, rt.from) + teamHtml + builtIndex.slice(rt.to)
await save('index.html', builtIndex)
console.log(`CMS: About Us (published ${about.updatedAt}), ${groups.length} team group(s), ${teamReport.length} team member(s) shown`)

// 4. Add CMS events after the hand-maintained ones, then the Our Impact cards.
const json = (v) => JSON.stringify(v, null, 2).replace(/</g, '\\u003c')
let appended = `${contentJs}${contentJs.endsWith('\n') ? '' : '\n'}`
const siteFromCms = { ...siteValues, footerMessage, donateUrl: null }
appended += `\n// Site settings published in the M1U CMS, added by build.mjs. There is no donate link.\nObject.assign(window.M1U.site, ${json(siteFromCms)});\n`
if (cmsEvents.length) {
  appended += `\n// Events published in the M1U CMS, added by build.mjs.\nwindow.M1U.events = window.M1U.events.concat(${json(cmsEvents)});\n`
  const cmsPages = report.filter((r) => r.page).map((r) => `/events/${r.slug}/`)
  await save('events/manifest.json', JSON.stringify({ ...handManifest, pages: [...handPages, ...cmsPages] }, null, 2) + '\n')
}
appended += `\n// Our Impact cards published in the M1U CMS, added by build.mjs.\nwindow.M1U.impact = ${json(impactCards)};\n`
await save('assets/content.js', appended)

// 5. Check the result before Vercel publishes it.
for (const f of files) {
  if (f === 'assets/content.js' || f === 'events/manifest.json' || f === 'index.html') continue
  const [a, b] = await Promise.all([readFile(path.join(ROOT, f)), readFile(path.join(DIST, f))])
  const expected = filledPages.has(f) ? Buffer.from(filledPages.get(f), 'utf8') : a
  if (sha(expected) !== sha(b)) fail(`${f} changed during the build`)
  if (f.endsWith('.html') && b.includes('{{site.')) fail(`${f} has an unfilled {{site. placeholder`)
}
if ((await readFile(path.join(DIST, 'index.html'), 'utf8')).includes('{{site.')) fail('index.html has an unfilled {{site. placeholder')
const built = await readFile(path.join(DIST, 'assets/content.js'), 'utf8')
if (!built.startsWith(contentJs)) fail('assets/content.js lost hand-maintained content')
const check = { window: {} }
vm.runInNewContext(built, check)
const ids = check.window.M1U.events.map((e) => e.id)
for (const id of handIds) if (!ids.includes(id)) fail(`Hand-maintained event ${id} is missing`)
if (ids.length !== handIds.size + cmsEvents.length) fail('The number of events does not add up')
if (JSON.stringify(check.window.M1U.impact) !== JSON.stringify(impactCards)) fail('The Our Impact cards did not come through')
const builtSite = check.window.M1U.site
if (builtSite.donateUrl !== null) fail('donateUrl must stay null')
for (const [k, v] of Object.entries(siteValues)) if (builtSite[k] !== v) fail(`site.${k} did not come through`)
if (JSON.stringify(builtSite.footerMessage) !== JSON.stringify(footerMessage)) fail('The footer message did not come through')
for (const [k, v] of Object.entries(M.site)) if (k !== 'donateUrl' && builtSite[k] !== v) fail(`site.${k} from assets/content.js changed`)
const outside = (html) => {
  const a = region(html, 'about')
  const t = region(html, 'team')
  return html.slice(0, a.from) + html.slice(a.to, t.from) + html.slice(t.to)
}
if (outside(await readFile(path.join(DIST, 'index.html'), 'utf8')) !== outside(indexHtml)) fail('index.html changed outside its CMS regions')
const pages = JSON.parse(await readFile(path.join(DIST, 'events/manifest.json'), 'utf8')).pages
for (const pg of handPages) if (!pages.includes(pg)) fail(`Event page ${pg} is missing`)

await save(
  'build-manifest.json',
  JSON.stringify(
    {
      builtAt: new Date().toISOString(),
      commit: process.env.VERCEL_GIT_COMMIT_SHA || null,
      environment: process.env.VERCEL_ENV || 'local',
      handMaintainedEvents: [...handIds],
      events: report,
      impact: impactReport,
      team: teamReport,
      about: { version: about.updatedAt },
      siteSettings: { version: settings.updatedAt },
    },
    null,
    2,
  ) + '\n',
)
console.log(`Built ${files.length} website file(s) + ${cmsEvents.length} CMS event(s) (${report.filter((r) => r.page).length} with their own page) with ${photoCount} photo(s), ${impactCards.length} Our Impact card(s) and ${teamReport.length} team member(s) into ${path.relative(ROOT, DIST)}/`)
