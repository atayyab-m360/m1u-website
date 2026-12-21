# How m1u.org is built

Vercel runs `node build.mjs` (settings in `vercel.json`) and publishes the `dist/` folder.

- Every file in this repository is published exactly as it is, except the build files
  (`build.mjs`, `vercel.json`, `.gitignore`, `_build/`) and the repository's `README.md`, which
  the site has never served.
- Events published in the M1U CMS are added: their pages (`events/<address>/`), their photos
  (`images/cms/<address>/`), and their entries at the end of `assets/content.js` and
  `events/manifest.json`. Hand-maintained events and pages are never replaced. A CMS event that
  would use an existing address stops the build.
- Our Impact cards published in the CMS (title, description, optional website link, in their
  order) are added at the end of `assets/content.js` as the site's impact list. The list in the
  file itself stays empty: edit the cards in the CMS under **Our Impact**. A card whose anchor
  is already an element id on the home page or the Our Impact page stops the build.
- The home page's About section and team come from the CMS (About Us, Team groups, Team members):
  the build fills the regions between `<!-- cms:about -->` and `<!-- cms:team -->` in `index.html`
  with the published content, in the same markup. Nothing else in `index.html` may change. The
  text between the markers in this repository is only the starting copy; edit it in the CMS.
- `build-manifest.json` records when the site was built and which CMS events, Our Impact cards
  and team members it contains. The CMS reads it to show "Live on the website".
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

Edit `assets/content.js` and the HTML files as before, except Our Impact cards, the About section
and the team, which are edited in the CMS. To move a hand-maintained event into the CMS later, remove it here and from
the CMS list `admin/src/lib/eventSlugs.ts` in the same release.
