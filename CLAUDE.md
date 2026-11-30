# Satellite Network Simulator: project brief for Claude Code

Claude Code reads this file automatically. When I say "start", run the phases below.

Owner: Ibrahim Quabboua, StarCap Corp (iq@starcap.xyz)
Goal: take the "Satellite network simulator" artifact and ship it as a public, self-updating website on a StarCap domain, embeddable on starcap.xyz, with live satellite data, clean sharing previews and basic analytics.

Work through the phases in order. Stop and ask me only where this file says "ASK".

---

## Phase 0. Source

`index.html` in this folder is the complete original page (about 1.4 MB, most of it inline satellite and coastline data). It is already the full working site: opening it in a browser works with no build step.

First action: `git init && git add index.html CLAUDE.md README.md && git commit -m "Original artifact"` so every later change is a clean diff.

## Phase 1. Understand the page (read only, change nothing)

- Five modes in the left nav (`.navbtn[data-mode]`): `starlink` (Starlink mesh), `laser` (Laser ground network), `sky` (Every active satellite), `companies` (Ground station companies), `cooper` (Cooper Labs).
- All orbital and routing maths sits between `/*CORE_START*/` and `/*CORE_END*/`. Never edit that block.
- `const LAND=[...]` is the coastline polygon set. Leave it inline.
- `const SKY={...}` is a frozen snapshot of active satellites:
  ```
  e0     epoch reference, ms since 1970
  names  array of satellite names
  el     flat array, 7 numbers per satellite:
         meanMotion rev/day, eccentricity, inclination deg,
         RAAN deg, arg of perigee deg, mean anomaly deg,
         epoch offset from e0 in minutes
  ty     string, one base62 char per satellite = index into the type list
  co     string, one base62 char per satellite = index into coN
  coN    operator names (includes "Kepler", which the station-pass maths uses)
  other  any further fields: keep them, same names, same meaning
  ```
  Base62 alphabet: `0-9A-Za-z`.
- `skyPrep(SKY)` builds propagation arrays (two-body plus J2). Pass prediction runs in chunks via `skyJob` / `skyRun`.
- Light and dark themes come from `prefers-color-scheme` and `data-theme` on `<html>`.

Write a short `NOTES.md` listing every top-level constant and the mode render functions you find, so later phases have a map.

## Phase 2. Split into a clean static project

Target layout:
```
/index.html          markup + CSS + app JS (SKY removed)
/data/sky.json       satellite snapshot, compact JSON
/data/meta.json      { "generated": ISO time, "count": n, "source": "CelesTrak GP active" }
/scripts/build-sky.mjs
/scripts/extract-sky.mjs
/assets/og.png       sharing image (Phase 6)
/README.md
```

1. `scripts/extract-sky.mjs`: parse the original `index.html`, pull out the `SKY` object literal exactly, write it to `data/sky.json`. Use a small bracket-matching scan, not a regex on the whole file.
2. In `index.html`, replace `const SKY={...};` with `let SKY=null;` and wrap the startup so it runs after:
   ```js
   (async () => {
     const hint = document.getElementById('hint');
     if (hint) hint.textContent = 'Loading satellites...';
     SKY = await fetch('data/sky.json', {cache: 'no-cache'}).then(r => r.json());
     // existing init code here, unchanged
   })();
   ```
   Only the `sky` and `companies` modes need SKY. If the existing code builds `skyPrep(SKY)` eagerly, move that into the async block. The other modes must still work if the fetch fails; show "Satellite data failed to load" in the hint instead of crashing.
3. Verify with `npx serve .` that the page looks and behaves exactly like the original in all five modes before going further. Commit.

## Phase 3. Live satellite data

`scripts/build-sky.mjs` (Node 20, zero dependencies):

1. Fetch `https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=json`.
   - Header `User-Agent: StarCap-sim/1.0 (iq@starcap.xyz)`.
   - If `data/meta.json` says the last build was under 2 hours ago, exit without fetching (CelesTrak asks clients not to hammer it).
2. For each record build the 7 numbers from `MEAN_MOTION, ECCENTRICITY, INCLINATION, RA_OF_ASC_NODE, ARG_OF_PERICENTER, MEAN_ANOMALY, EPOCH`. Set `e0` to the earliest epoch (floored to the minute) and the 7th number to minutes since `e0`, rounded to 0.1.
3. Round angles to 4 decimals, eccentricity to 7, mean motion to 8, to keep the file small.
4. Classification: reuse the original `coN` list in the same order so indexes stay stable. Assign `co` by name pattern, for example:
   `STARLINK -> SpaceX/Starlink`, `ONEWEB -> OneWeb/Eutelsat`, `IRIDIUM`, `GLOBALSTAR`, `ORBCOMM`, `KEPLER -> Kepler`, `FLOCK|SKYSAT|PLANET`, `LEMUR -> Spire`, `O3B`, `NAVSTAR|GPS`, `GSAT0|GALILEO`, `BEIDOU`, `COSMOS .*GLONASS`, `KUIPER|LEO \d -> Amazon`, `QIANFAN|G60 -> Qianfan`, `GUOWANG|SATNET`, anything else `Other`.
   Before finalising, compare against the original snapshot: for satellites present in both, at least 98% must get the same `co` as before. Print the mismatches and fix the patterns until that holds.
   Assign `ty` the same way, using whatever type list the original file defines.
5. Copy every other SKY field from the original unchanged.
6. Write `data/sky.json` (no whitespace) and `data/meta.json`. Print count and file size.
7. If the new count is below 80% of the previous count, exit with an error and leave the old file in place (protects against a bad download).

In the page, add a line under the readout: `Orbits from CelesTrak, updated <generated> UTC` read from `data/meta.json`.

## Phase 4. Hosting

Default: GitHub Pages. ASK me only if `gh auth status` fails.

1. `gh repo create starcap-satellite-sim --public --source . --push`
2. `.github/workflows/refresh.yml`:
   ```yaml
   name: Refresh satellite data
   on:
     schedule: [{ cron: "17 */6 * * *" }]
     workflow_dispatch:
   permissions:
     contents: write
   jobs:
     refresh:
       runs-on: ubuntu-latest
       steps:
         - uses: actions/checkout@v4
         - uses: actions/setup-node@v4
           with: { node-version: 20 }
         - run: node scripts/build-sky.mjs
         - run: |
             git config user.name "starcap-bot"
             git config user.email "iq@starcap.xyz"
             git add data/
             git diff --cached --quiet || (git commit -m "Refresh satellite data" && git push)
   ```
3. Enable Pages from `main`, root:
   `gh api repos/{owner}/starcap-satellite-sim/pages -X POST -f "source[branch]=main" -f "source[path]=/"`
4. Run the workflow once: `gh workflow run refresh.yml`, wait, confirm green.

If I ask for Vercel or Netlify instead, deploy the same folder as a static site and keep the GitHub Action for data.

## Phase 5. Domain

Target: `sim.starcap.xyz` (ASK me to confirm or give another subdomain).

1. Add a `CNAME` file containing the domain, commit, push.
2. Tell me the exact DNS record to add at my registrar: `CNAME  sim  -> <owner>.github.io`.
3. After DNS resolves, enable "Enforce HTTPS":
   `gh api repos/{owner}/starcap-satellite-sim/pages -X PUT -F https_enforced=true`

## Phase 6. Sharing, SEO, small polish

Add to `<head>`, without touching visible design:
```html
<meta name="description" content="Route a packet through a satellite mesh, watch every active satellite in real orbits, and see who owns the ground stations. By StarCap.">
<meta property="og:title" content="Satellite Network Simulator | StarCap">
<meta property="og:description" content="Live orbits, laser links, ground stations.">
<meta property="og:image" content="https://sim.starcap.xyz/assets/og.png">
<meta property="og:url" content="https://sim.starcap.xyz/">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🛰️</text></svg>">
```
Make `assets/og.png` (1200x630) by taking a headless screenshot of the "Every active satellite" view: `npx playwright screenshot --viewport-size=1200,630 --wait-for-timeout=4000 "http://localhost:3000/#sky" assets/og.png`. If the page has no hash routing, add it: reading `location.hash` on load selects the matching mode, and clicking a mode updates the hash. That also gives me shareable links per mode.

## Phase 7. Analytics

Add privacy-friendly analytics with no cookie banner needed. Default: GoatCounter (free).
```html
<script data-goatcounter="https://starcap-sim.goatcounter.com/count" async src="//gc.zgo.at/count.js"></script>
```
ASK me to create the GoatCounter account, or skip this phase if I say no. Also send a custom event when the mode changes (`goatcounter.count({path: 'mode-' + mode, event: true})`).

## Phase 8. Embed on starcap.xyz

Give me a ready snippet:
```html
<iframe src="https://sim.starcap.xyz/#sky" title="StarCap satellite network simulator"
  style="width:100%;height:900px;border:0;border-radius:12px" loading="lazy"></iframe>
```
Add `?embed=1` support: when present, hide the left nav title area margins and the footer panels below the map so the iframe stays compact. Do not change the normal page.

## Phase 9. Checks before you say done

- All five modes render locally and on the live URL, light and dark.
- Map pans, zooms, Fit works; Time selector changes speed.
- "Every active satellite" shows thousands of moving dots and the "updated" line shows today's date.
- No console errors. Lighthouse performance score reported (do not chase it, just report).
- Mobile width 390 px works (nav collapses as before).
- Workflow ran green at least once and committed new data.
- `data/sky.json` size reported. If over 3 MB, also serve a gzip-friendly version is fine (Pages gzips automatically), just report it.

## Phase 10. Report back

One short message with: live URL, custom domain status, satellite count, data timestamp, refresh schedule, repo URL, embed snippet, anything I still need to do (DNS, GoatCounter account).

## Rules

- Do not change the design, wording or the CORE maths. Additions only where this file says.
- Static site only. No backend, no API keys, no paid services.
- Small commits with clear messages, one per phase.
- Writing style for any new text on the page: plain, no em dashes.
