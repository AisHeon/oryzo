# ORYZO AI — website replica

A one-to-one browser replica of [oryzo.ai](https://oryzo.ai/), the satirical
"unnecessarily sophisticated cork coaster" product story by Lusion. The live
site runs on Vercel and the source is on GitHub.

## Run

```bash
npm start
```

Open <http://localhost:3000>. You can also set `PORT` if needed:

```bash
PORT=4000 npm start
```

## Live deployment

Hosted on Vercel as project `oryzo`: <https://oryzo-ruby.vercel.app>. The source is on GitHub: <https://github.com/AisHeon/oryzo>. The deployment is a static upload of `public/`. After `vercel login`, redeploy changes with:

```bash
vercel deploy public --prod --project oryzo --yes
```

There is no build step and there are no npm dependencies. `server.js` is a
small static file server with byte-range support for video, Brotli/gzip
compression for text, and ETag revalidation.

## What is included

- All 12 scroll sections, from the desk-top hero to the open-weight paper and
  footer, with the original WebGL scenes, camera route, scroll smoothing,
  micro-interactions and copy.
- All 3D models, textures, splats, gallery videos, photos, icons, PDFs and the
  Rive preloader stored locally under `public/` (28 MB, 164 files).
- Self-hosted Halyard Display/Text variable fonts, Literata and DM Mono.
- Self-hosted Rive WASM runtime (2.37.0).
- The founder-video overlay uses the same public Vimeo embed as the original
  site. This is the only third-party content in the replica: the embed loads
  from Vimeo at page load, so playback needs an internet connection. Everything
  else runs locally. The newsletter form does not contact Mailchimp: it
  validates locally and shows a demo confirmation ("Thanks! This local replica
  does not send email.") without transmitting the address anywhere.

## Local changes from the live page

- Removed the Cloudflare analytics beacon.
- Replaced the Adobe Typekit CSS/font requests and the unpkg/jsDelivr Rive CDN
  requests with local files in `public/fonts/` and `public/rive/`.
- Pointed the preview image, icons and manifest at local files. The web app
  manifest was rebuilt for ORYZO AI; its 192 and 512 maskable icons are derived
  from the original brand ring icon.
- "Copy URL" copies the current page address. It uses the Clipboard API when
  available, falls back to `execCommand("copy")`, then to a manual-copy prompt,
  and shows "COPIED!" only after a copy succeeds.
- The newsletter form no longer calls Mailchimp (the upstream code had a
  malformed endpoint with literal `&amp;` entities). The real endpoint was
  removed from the bundle.
- Added a zero-dependency Node static server with compression, caching and
  byte-range support.

## Patched upstream files

Original bundle filenames are kept. The local edits are limited to:

- `public/index.html` — analytics and canonical tag removed, local metadata
  paths, and a `?v=local1` cache-buster on the patches below.
- `public/_astro/index.TL6TuoJb.css` — Typekit `@import` changed to
  `/fonts/typekit.css`.
- `public/_astro/hoisted.CRsATKbF.js` — local Rive WASM URLs, same-origin
  Copy URL handler, client-only newsletter submit, and removal of the Mailchimp
  endpoint.
- `public/meta/site.webmanifest` — rewritten manifest plus generated 192/512
  icons.

## Credits and disclaimer

ORYZO is a fictional creative project by [Lusion](https://lusion.co/). No
product exists, nothing is for sale, and all claims are satirical. This
replica is an independent study and demonstration; it is not affiliated with
or endorsed by Lusion. The original concept, design, copy and assets belong
to their respective creators.
