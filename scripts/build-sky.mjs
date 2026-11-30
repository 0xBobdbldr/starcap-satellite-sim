// Rebuild data/sky.json from CelesTrak's active satellite element sets.
// Node 20+, no dependencies.
//
//   node scripts/build-sky.mjs          refresh if the last build is over 2 hours old
//   node scripts/build-sky.mjs --force  refresh now
//
// CelesTrak asks automated clients not to poll: the 2 hour floor and the
// User-Agent below are there to keep this a well behaved client.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKY_PATH = resolve(root, 'data/sky.json');
const META_PATH = resolve(root, 'data/meta.json');

const SOURCE = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=json';
const UA = 'StarCap-sim/1.0 (iq@starcap.xyz)';
const MIN_AGE_MS = 2 * 60 * 60 * 1000;
const MIN_COUNT_RATIO = 0.8;      // a smaller download than this is treated as a bad feed
const MIN_AGREEMENT = 0.98;       // classification must still match the previous file

const B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const enc62 = i => B62[i];
const dec62 = c => B62.indexOf(c);

/* ---------- classification -------------------------------------------------
   Order matters: the first rule that matches wins. The category lists are the
   ones the original snapshot used, and their index order is fixed, because the
   station and company views read coN by index. ---------------------------- */

const CO_RULES = [
  [/^STARLINK/, 'SpaceX Starlink'],
  [/^ONEWEB/, 'Eutelsat OneWeb'],
  [/^KUIPER/, 'Amazon Kuiper'],
  [/^QIANFAN/, 'Qianfan (China)'],
  [/^HULIANWAN/, 'Guowang (China)'],
  [/^RASSVET/, 'Bureau 1440 (Russia)'],
  [/^(FLOCK|SKYSAT|PELICAN|TANAGER)/, 'Planet'],
  [/^LEMUR/, 'Spire'],
  [/^IRIDIUM/, 'Iridium'],
  [/^GLOBALSTAR/, 'Globalstar'],
  [/^ORBCOMM/, 'Orbcomm'],
  [/^GEESAT/, 'Geespace (China)'],
  [/^ICEYE/, 'ICEYE'],
  [/^JILIN/, 'Chang Guang (China)'],
  [/^SITRO/, 'Sitronics (Russia)'],
  [/^(INTELSAT|GALAXY)/, 'Intelsat'],
  [/^HAWK\b|^HAWK[- ]?\d/, 'HawkEye 360'],
  [/^GSAT0\d{3}/, 'EU Galileo'],          // Galileo is GSAT0210 style
  [/^IRIDE/, 'IRIDE (Italy)'],
  [/^TIANQI/, 'Tianqi (China)'],
  [/^KINEIS/, 'Kineis'],
  [/^SATELIOT/, 'Sateliot'],
  [/^ASTROCAST/, 'Astrocast'],
  [/^(NUSAT|NEWSAT)/, 'Satellogic'],
  [/^(BLACKSKY|GLOBAL-\d)/, 'BlackSky'],
  [/^BRO-/, 'Unseenlabs'],
  [/^(CONNECTA|PLANTATION)/, 'Plan-S'],
  [/^(STRIX|QPS-SAR)/, 'iQPS'],
  [/^(GRUS|AXELSPACE)/, 'Axelspace'],
  [/^(UMBRA|UMBRA-SAR)/, 'Umbra'],
  [/^CAPELLA/, 'Capella Space'],
  [/^GHGSAT/, 'GHGSat'],
  [/^SYNSPECTIVE|^STRIX/, 'Synspective'],
  [/^(KEPLER|GEN1|TARS)/, 'Kepler'],
  [/^(BLUEWALKER|BLUEBIRD|SPACEMOBILE)/, 'AST SpaceMobile'],
  [/^LYNK/, 'Lynk'],
  [/^TOMORROW/, 'Tomorrow.io'],
  [/^(NAVSTAR|GPS )/, 'US government and defense'],
  [/^(SDA |USA |WGS |AEHF|MUOS|NROL)/, 'US government and defense'],
  [/^(COSMOS|GONETS|MERIDIAN|GLONASS)/, 'Russia (state programmes)'],
  [/^(EXPRESS|YAMAL|LUCH|ELEKTRO)/, 'Russia (state programmes)'],
  [/^(ZHONGXING|CHINASAT)/, 'China Satcom'],
  [/^(BEIDOU|YAOGAN|SHIYAN|GAOFEN|CENTISPACE|SHIJIAN|TJS|TIANLIAN|TIANMU|YUNHAI|FENGYUN)/, 'China (state programmes)'],
  [/^(GSAT|CARTOSAT|IRNSS|EOS-|INSAT|RISAT|OCEANSAT)/, 'India (ISRO)'],
  [/^(SES|ASTRA|NSS|AMC|O3B)/, 'SES'],
  [/^EUTELSAT|^HOTBIRD/, 'Eutelsat'],
  [/^(VIASAT|WILDBLUE|INMARSAT)/, 'Viasat'],   // Inmarsat is Viasat since 2023
  [/^(ECHOSTAR|SPACEWAY)/, 'EchoStar'],
  [/^(TELESAT|ANIK|NIMIQ)/, 'Telesat'],
  [/^(SENTINEL|COPERNICUS|CRYOSAT|SWARM|AEOLUS|BIOMASS)/, 'ESA and EU Copernicus'],
  [/^(METOP|METEOSAT|MSG-)/, 'EUMETSAT'],
  [/^(NOAA|GOES|JPSS|SUOMI)/, 'NOAA (US weather)'],
  [/^TERRASAR|^TANDEM-X/, 'Airbus'],           // German radar pair, not NASA's TERRA
  [/^(TERRA$|TERRA |AQUA|AURA|LANDSAT|ICESAT|PACE|TESS|SWOT|NISAR)/, 'NASA'],
  [/^(WORLDVIEW|GEOEYE|LEGION)/, 'Maxar (Vantor)'],
  [/^(ARABSAT|BADR)/, 'Arabsat'],
  [/^(YAHSAT|AL YAH|THURAYA)/, 'Space42 (Yahsat)'],
  [/^TURKSAT/, 'Turksat'],
  [/^(PLEIADES|SPOT|AIRBUS)/, 'Airbus'],
  [/^(HIMAWARI|IGS|QZS|MICHIBIKI|ALOS)/, 'Japan (government)'],
  [/^(ISS |CSS |SZ-|PROGRESS|TIANZHOU|SOYUZ|CREW DRAGON|SHENZHOU)/, 'Space agencies (crewed)'],
  [/^(JCSAT|DIRECTV|ASIASAT|KOREASAT|ABS-|APSTAR|MEASAT|THAICOM|OPTUS|INMARSAT|SKY MUSTER)/, 'Other high-orbit operators'],
];

const TY_RULES = [
  [/^(STARLINK|ONEWEB|KUIPER|QIANFAN|HULIANWAN|RASSVET)/, 'Broadband internet'],
  [/^(FLOCK|SKYSAT|PELICAN|TANAGER|ICEYE|JILIN|GAOFEN|IRIDE|NUSAT|NEWSAT|BLACKSKY|CAPELLA|UMBRA|STRIX|QPS-SAR|GRUS|WORLDVIEW|GEOEYE|LEGION|PLEIADES|SPOT|CARTOSAT|RISAT|SYNSPECTIVE|GHGSAT)/, 'Earth imaging'],
  [/^(LEMUR|SITRO|HAWK|BRO-|UNSEEN)/, 'Radio monitoring'],
  [/^(GEESAT|TIANQI|KINEIS|CONNECTA|ORBCOMM|SATELIOT|ASTROCAST|KEPLER|PLANTATION)/, 'Internet of things and messaging'],
  [/^(IRIDIUM|GLOBALSTAR|SPACEMOBILE|BLUEWALKER|BLUEBIRD|LYNK|THURAYA|INMARSAT)/, 'Phone and mobile links'],
  [/^(BEIDOU|NAVSTAR|GPS |GSAT0\d{3}|CENTISPACE|IRNSS|QZS|MICHIBIKI|GLONASS)/, 'Navigation'],
  [/^(TIANMU|YUNHAI|FENGYUN|TOMORROW|YUNYAO|METEOSAT|METOP|NOAA|GOES|JPSS|SUOMI|HIMAWARI|TERRA|AQUA|AURA|LANDSAT|ICESAT|PACE|TESS|SWOT|NISAR|SENTINEL|CRYOSAT|SWARM|AEOLUS|BIOMASS)/, 'Weather and science'],
  [/^(AETHER|TIANLIAN|TDRS|LUCH)/, 'Data relay'],
  [/^(ISS |CSS |SZ-|PROGRESS|TIANZHOU|SOYUZ|CREW DRAGON|SHENZHOU)/, 'Space stations and crew'],
  [/^(YAOGAN|COSMOS|SDA |SHIYAN|SHIJIAN|TJS|USA |WGS |AEHF|MUOS|NROL|IGS)/, 'Military and government'],
  [/^(EUTELSAT|INTELSAT|GALAXY|SES|ASTRA|NSS|AMC|O3B|ZHONGXING|CHINASAT|GSAT|INSAT|JCSAT|DIRECTV|ASIASAT|KOREASAT|ABS-|APSTAR|MEASAT|THAICOM|OPTUS|HOTBIRD|VIASAT|ECHOSTAR|SPACEWAY|TELESAT|ANIK|NIMIQ|ARABSAT|BADR|YAHSAT|AL YAH|TURKSAT|EXPRESS|YAMAL|ELEKTRO)/, 'TV and telecom, high orbit'],
];

function classify(name, rules, names, fallback) {
  const up = name.toUpperCase();
  for (const [re, label] of rules) {
    if (re.test(up)) {
      const idx = names.indexOf(label);
      if (idx === -1) throw new Error(`category "${label}" is not in the stored list`);
      return idx;
    }
  }
  return fallback;
}

/* ---------- element sets ------------------------------------------------- */

function toMillis(epoch) {
  // CelesTrak OMM epochs are UTC but carry no zone marker.
  const ms = Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(epoch) ? epoch : epoch + 'Z');
  if (Number.isNaN(ms)) throw new Error(`bad epoch ${epoch}`);
  return ms;
}

const r = (v, places) => Number(Number(v).toFixed(places));

/* ---------- main ---------------------------------------------------------- */

const force = process.argv.includes('--force');

let prev = null, prevMeta = null;
if (existsSync(SKY_PATH)) prev = JSON.parse(readFileSync(SKY_PATH, 'utf8'));
if (existsSync(META_PATH)) prevMeta = JSON.parse(readFileSync(META_PATH, 'utf8'));

if (!prev) throw new Error('data/sky.json is missing, run scripts/extract-sky.mjs first');

if (!force && prevMeta?.built) {
  const age = Date.now() - Date.parse(prevMeta.built);
  if (age < MIN_AGE_MS) {
    const mins = Math.round((MIN_AGE_MS - age) / 60000);
    console.log(`last build was ${Math.round(age / 60000)} min ago, skipping (try again in ${mins} min, or pass --force)`);
    process.exit(0);
  }
}

console.log(`fetching ${SOURCE}`);
const res = await fetch(SOURCE, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
if (!res.ok) throw new Error(`CelesTrak returned ${res.status} ${res.statusText}`);
const gp = await res.json();
if (!Array.isArray(gp) || !gp.length) throw new Error('CelesTrak returned no records');
console.log(`got ${gp.length} records`);

if (gp.length < prev.names.length * MIN_COUNT_RATIO) {
  throw new Error(`only ${gp.length} records, under ${Math.round(MIN_COUNT_RATIO * 100)}% of the ${prev.names.length} on file: leaving data/sky.json alone`);
}

// Keep the stored category lists and their index order.
const coN = prev.coN.slice();
const tyN = prev.tyN.slice();
const CO_OTHER = coN.indexOf('Other and not identified');
const TY_OTHER = tyN.indexOf('Other and not identified');
if (CO_OTHER === -1 || TY_OTHER === -1) throw new Error('the stored lists have no "Other and not identified" entry');

// What the previous file said, so new objects can inherit a hand checked answer.
const was = new Map();
prev.names.forEach((n, i) => was.set(n, { co: dec62(prev.co[i]), ty: dec62(prev.ty[i]) }));

const rows = [];
let skipped = 0;
for (const o of gp) {
  const name = (o.OBJECT_NAME || '').trim();
  if (!name || o.MEAN_MOTION == null || o.EPOCH == null) { skipped++; continue; }
  let epoch;
  try { epoch = toMillis(o.EPOCH); } catch { skipped++; continue; }
  rows.push({
    name,
    epoch,
    mm: Number(o.MEAN_MOTION),
    ec: Number(o.ECCENTRICITY),
    inc: Number(o.INCLINATION),
    raan: Number(o.RA_OF_ASC_NODE),
    argp: Number(o.ARG_OF_PERICENTER),
    ma: Number(o.MEAN_ANOMALY),
  });
}
if (skipped) console.log(`skipped ${skipped} records with missing fields`);

const e0 = Math.floor(Math.min(...rows.map(x => x.epoch)) / 60000) * 60000;

const names = [], el = [];
let co = '', ty = '';
let patterned = 0, inherited = 0, unknown = 0;
let agree = 0, compared = 0;
const misses = [];

for (const x of rows) {
  names.push(x.name);
  el.push(
    r(x.mm, 8), r(x.ec, 7), r(x.inc, 4), r(x.raan, 4), r(x.argp, 4), r(x.ma, 4),
    r((x.epoch - e0) / 60000, 1)
  );

  let ci = classify(x.name, CO_RULES, coN, -1);
  let ti = classify(x.name, TY_RULES, tyN, -1);
  const old = was.get(x.name);

  if (ci !== -1 || ti !== -1) patterned++;
  if (ci === -1) { ci = old ? old.co : CO_OTHER; if (old) inherited++; else unknown++; }
  if (ti === -1) ti = old ? old.ty : TY_OTHER;

  if (old) {
    compared++;
    if (old.co === ci) agree++;
    else if (misses.length < 25) misses.push(`${x.name}: was "${coN[old.co]}", now "${coN[ci]}"`);
  }
  co += enc62(ci);
  ty += enc62(ti);
}

const ratio = compared ? agree / compared : 1;
console.log(`classified by pattern: ${patterned}, inherited from the previous file: ${inherited}, unknown: ${unknown}`);
console.log(`operator agreement with the previous file: ${(ratio * 100).toFixed(2)}% of ${compared} shared satellites`);
if (misses.length) {
  console.log('mismatches:');
  for (const m of misses) console.log('  ' + m);
}
if (ratio < MIN_AGREEMENT) {
  throw new Error(`agreement ${(ratio * 100).toFixed(2)}% is under ${MIN_AGREEMENT * 100}%: fix the patterns before writing`);
}

const sky = { e0, names, co, ty, coN, tyN, el };
for (const k of Object.keys(prev)) if (!(k in sky)) sky[k] = prev[k];   // carry anything else across

const json = JSON.stringify(sky);
const newest = Math.max(...rows.map(x => x.epoch));

mkdirSync(resolve(root, 'data'), { recursive: true });
writeFileSync(SKY_PATH, json);
writeFileSync(META_PATH, JSON.stringify({
  generated: new Date(newest).toISOString(),
  built: new Date().toISOString(),
  count: names.length,
  source: 'CelesTrak GP active'
}));

console.log(`wrote ${names.length} satellites, newest epoch ${new Date(newest).toISOString()}`);
console.log(`data/sky.json ${(json.length / 1e6).toFixed(2)} MB`);
