# Satellite Network Simulator

Route a packet through a Starlink style mesh, land it by laser, watch every active
satellite move on its real orbit, and see who owns the ground stations underneath.

Seven views: Starlink mesh, Laser ground network, Every active satellite,
Ground station companies, Launch pads, Reentry and recovery, and Launch cost.
The Cooper Labs view is built but held back, shown in the nav as coming soon.

Each view can be linked to directly: add #starlink, #laser, #sky, #companies,
#launch, #reentry or #cost to the address.

The last three are hand compiled tables, not feeds: 27 orbital launch sites with
their 2025 launch counts, 13 recovery areas including Point Nemo, and a chart of
dollars a kilogram to low orbit for nine providers from 2016 to now. Every
figure says how good it is, and the cost chart is list prices divided by
headline payload, which is not what anyone actually pays.

Launch cost is the one view that draws a chart instead of a map. It sets
chart:true, which hides the zoom control, turns off panning and paints the
canvas itself.

Static site. No build step, no backend, no API keys.

## Run it

```
npx serve .
```

Then open the address it prints. It has to be served over http, not opened as a
file, because the page fetches `data/sky.json` at startup.

## Layout

```
index.html              markup, styles and app code
data/sky.json           the satellite snapshot, compact JSON
data/meta.json          when it was built, how many satellites, where from
scripts/extract-sky.mjs one off: lifts SKY out of the original artifact
scripts/build-sky.mjs   rebuilds sky.json from CelesTrak
```

## The satellite data

`data/sky.json` holds one element set per satellite, seven numbers each: mean
motion, eccentricity, inclination, right ascension of the ascending node,
argument of perigee, mean anomaly, and minutes since the shared epoch `e0`.
The page propagates them with two body motion plus J2.

Refresh it:

```
node scripts/build-sky.mjs
```

It fetches CelesTrak's active group, rebuilds the operator and type indexes by
name pattern, and writes `data/sky.json` and `data/meta.json`. Guards:

- It will not fetch if the last build was under two hours ago. Pass `--force`
  only when you mean it. CelesTrak returns 403 if you ask too often.
- It refuses to write if the download holds under 80% of the satellites already
  on file, so a truncated response cannot wipe good data.
- It refuses to write if the operator classification agrees with the previous
  file on under 98% of the satellites they share, so a bad pattern edit is
  caught before it lands.

Satellites whose names match no pattern keep the classification they had in the
previous file, so hand checked answers survive a refresh.

`.github/workflows/refresh.yml` runs the same script every six hours and commits
`data/` only when something changed.

## Style

White paper, black ink, Verdana, hairline rules, square corners, no webfont,
no em dashes. The whole look hangs off the custom properties in `:root`, and the
map reads the same values, so the palette is the one place to change it.

The page chrome is black on white. The map is the exception: the sea, the land
and the data markers are coloured, so the Earth reads as the Earth and the
operators, types and companies are told apart by hue and by the swatch beside
each name in the list.
