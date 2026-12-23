# How m1u.org is built

Vercel runs `node build.mjs` (settings in `vercel.json`) and publishes the `dist/` folder.

- Every file in this repository is published exactly as it is, except the build files
  (`build.mjs`, `vercel.json`, `.gitignore`, `_build/`) and the repository's `README.md`, which
  the site has never served.
- **Site settings** come from the M1U CMS (Website text > Site settings): the contact email, the
  booking link, the volunteer form, Instagram, YouTube, the Minar360 link and the footer message.
  Only a Publisher edits and publishes them. Pages hold placeholders where a link was typed
  (`href="{{site.bookingUrl}}"`, `href="mailto:{{site.email}}"`, `{{site.volunteerUrl}}`,
  `{{site.minar360}}`); the build fills them, escaped, and stops on an unknown placeholder. The
  values are added at the end of `assets/content.js` (`window.M1U.site`), where `site.js` reads
  them for the menu, the footer and the footer message. Those keys must not be typed in
  `assets/content.js` again: the build stops if one is. There is no donate link: the build always
  writes `donateUrl: null`. Navigation (menu and footer labels, destinations, order) stays in
  `site.js`. If Site settings are not published, the build stops and the previous site stays.
- Events come from the M1U CMS: their entries at the end of `assets/content.js`, their photos
  (`images/cms/<address>/`) and, for events whose card links to a page (photos, a recording,
  topics, a speaker profile or a flyer), their pages (`events/<address>/`) and entries in
  `events/manifest.json`. An event without any of those stays a card only, like the Thabaat
  dinner. A flyer can be an image already in this repository (`images/events/...`). The page's
  search and sharing description and image text come from the event's "Search and sharing"
  fields. Hand-maintained events and pages are never replaced. A CMS event that would use an
  existing address stops the build.
- Since December 2026 the file has no hand-maintained events: the three earlier ones (Thabaat
  Dinner, Conflict Resolution & Mediation, Grow Your Wealth) were moved into the CMS. Their
  addresses are listed in `MOVED_TO_CMS` in `build.mjs`, and the build stops if a copy of one
  ever comes back here, so unpublishing one in the CMS always takes it off the website.
- Our Impact cards published in the CMS (title, description, optional website link, in their
  order) are added at the end of `assets/content.js` as the site's impact list. The list in the
  file itself stays empty: edit the cards in the CMS under **Our Impact**. A card whose anchor
  is already an element id on the home page or the Our Impact page stops the build.
- The home page's About section and team come from the CMS (About Us, Team groups, Team members):
  the build fills the regions between `<!-- cms:about -->` and `<!-- cms:team -->` in `index.html`
  with the published content, in the same markup. Nothing else in `index.html` may change. The
  text between the markers in this repository is only the starting copy; edit it in the CMS.
- `build-manifest.json` records when the site was built and which CMS events, Our Impact cards,
  team members and Site settings version it contains. The CMS reads it to show "Live on the website".
- If anything fails (CMS unreachable, wrong key, a clash), the build stops and Vercel keeps the
  previous deployment online.

## Settings (Vercel project m1u-website)

| Name | Kind | Environments |
| --- | --- | --- |
| `CMS_URL` | Config | Production, Preview |
| `CMS_API_KEY` | Secret (CMS "Website builder" account key) | Production, Preview |

The CMS starts a new build through a Vercel deploy hook after every publish, unpublish or delete
(`WEBSITE_DEPLOY_HOOK_URL` in the CMS project). Hand edits to this repository deploy as before.

## Rollback

In Vercel, open the last good production deployment and choose **Instant Rollback**. That stops
new builds from going live automatically until a deployment is promoted again.

## Editing hand-maintained content

Edit `assets/content.js` and the HTML files as before, except events, Our Impact cards, the
About section, the team and the Site settings, which are edited in the CMS. A new link to the
contact email or the booking page in a page uses the placeholder, not the typed address. To move another hand-maintained event
into the CMS later: a CMS migration creates it as published, the CMS list
`admin/src/lib/eventSlugs.ts` drops its address, and this repository removes its entry, its
manifest line and its page and adds its address to `MOVED_TO_CMS`. Deploy the CMS first, then
this repository; in between, website builds stop on the clash and the site stays as it is.
