import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()
const CSV_PATH = path.join(ROOT, 'data/goa_village_panchayat_emails_191.csv')
const OUT_PATH = path.join(ROOT, 'data/panchayats.json')

const TALUKA_NAMES = new Set([
  'bardez',
  'bicholim',
  'canacona',
  'dharbandora',
  'mormugao',
  'pernem',
  'ponda',
  'quepem',
  'salcete',
  'sanguem',
  'satari',
  'tiswadi',
])

// Preserve compound single-place names so we don't split them into meaningless words.
const COMPOUND_NAMES = new Set([
  'penha de france',
  'penha de franca',
  'reis magos',
  'salvador do mundo',
  'sao jose de areal',
  'sao matias',
  'se old goa',
  'goa velha',
  'old goa',
  'st andre',
  'st cruz',
  'st estevam',
  'st lawrence',
])

// Explicit taluka-specific overrides for combined Panchayats whose sub-villages share names across talukas.
const TALUKA_OVERRIDES = [
  { village: 'nagoa', taluka: 'bardez', panchayat: 'Arpora-Nagoa' },
  { village: 'nagoa', taluka: 'salcete', panchayat: 'Nagoa' },
  { village: 'paliem', taluka: 'pernem', panchayat: 'Paliem' },
  { village: 'paliem', taluka: 'bardez', panchayat: 'Ucassaim-Paliem-Punola' },
  { village: 'pale', taluka: 'bicholim', panchayat: 'Pale Cotombi' },
  { village: 'pale', taluka: 'mormugao', panchayat: 'Velsao-Pale-Issorcim' },
  { village: 'ugvem', taluka: 'pernem', panchayat: 'Tamboxe Mopa Ugvem' },
  { village: 'uguem', taluka: 'pernem', panchayat: 'Tamboxe Mopa Ugvem' },
  { village: 'uguem', taluka: 'sanguem', panchayat: 'Uguem' },
  { village: 'navelim', taluka: 'tiswadi', panchayat: 'Golti-Navelim' },
  { village: 'talaulim', taluka: 'tiswadi', panchayat: 'Curca-Bambolim-Talaulim' },
  { village: 'talaulim', taluka: 'ponda', panchayat: 'Wadi-Talaulim' },
  { village: 'cotombi', taluka: 'bicholim', panchayat: 'Pale Cotombi' },
  { village: 'cotombi', taluka: 'quepem', panchayat: 'Avedem-Cotombi-Chaifi' },
]

// Common GeoJSON Census vs Panchayat spelling aliases.
const ALIASES = {
  'adwalpale': 'advalpal',
  'agassaim': 'st. lawrence (agassaim)',
  'agarvado': 'agarwada-chopdem',
  'amberem': 'khajne amere poroscadem',
  'amere': 'khajne amere poroscadem',
  'amone': 'amona',
  'bali': 'balli-adnem',
  'bati': 'bhati',
  'birondem': 'bhirondem',
  'bogmalo': 'chicolna bogmalo',
  'boma': 'bhoma-adcolna',
  'adcolna': 'bhoma-adcolna',
  'calapor': 'st. cruz',
  'calem': 'kalay',
  'canca': 'verla canca',
  'candepar': 'curti-khandepar',
  'cansarvornem': 'casarvarnem',
  'carapur': 'karapur sarvan',
  'caurem': 'caurem-pirla',
  'cavorem': 'caurem-pirla',
  'chandel': 'chandel hasapur',
  'chicolna': 'chicolna bogmalo',
  'chorao': 'chodan-madel',
  'colem': 'collem-sigao',
  'cumbarjua': 'cumbharjua',
  'curchirem': 'ona maulinguem kudchirem',
  'darbandora': 'dharbandora',
  'dargalim': 'dhargalim',
  'dongurli': 'dongurali-thane',
  'dumacem': 'mencure-dhumashem',
  'ella': 'se old goa',
  'gangem': 'usgao-ganjem',
  'gaodongrem': 'gaondongrem',
  'goa velha': 'st. andre (goa velha)',
  'goltim': 'golti-navelim',
  'gululem': 'guleli',
  'hankhane': 'ibrampur hankhane',
  'hasapur': 'chandel hasapur',
  'ibrampur': 'ibrampur hankhane',
  'jua': 'st. estevam',
  'khajne': 'khajne amere poroscadem',
  'kudchirem': 'ona maulinguem kudchirem',
  'loutulim': 'loutolim',
  'macasana': 'macazana',
  'maem': 'mayem-vaiginim',
  'malar': 'sao matias',
  'maulinguem': 'ona maulinguem kudchirem',
  'maulinguem north': 'ona maulinguem kudchirem',
  'mauzi': 'mauxi',
  'mayem': 'mayem-vaiginim',
  'mencurem': 'mencure-dhumashem',
  'molcarnem': 'molcornem',
  'molem': 'mollem',
  'mopa': 'tamboxe mopa ugvem',
  'morgim': 'morjim',
  'morpila': 'morpirla',
  'nagzar': 'warkhand nagzar',
  'naquerim': 'naqueri-betul',
  'netorli': 'netorlim',
  'neura-o-grande': 'neura',
  'neura-o-pequeno': 'neura',
  'nirancal': 'betora-nirankal',
  'ona': 'ona maulinguem kudchirem',
  'onda': 'honda',
  'orgao': 'tivre-orgao',
  'ozorim': 'ozarim',
  'penha-de-franca': 'penha-de-france',
  'pirla': 'caurem-pirla',
  'ponchavadi': 'panchawadi',
  'ponolem': 'ucassaim-paliem-punola',
  'poroscadem': 'khajne amere poroscadem',
  'santa cruz': 'st. cruz',
  'sanvordem': 'sanvordem',
  'sao jose-de-areal': 'sao jose de areal',
  'sarvona': 'karapur sarvan',
  'savoi-verem': 'verem-vaghurme',
  'serula': 'socorro',
  'sircaim': 'sirsaim',
  'siroda': 'shiroda',
  'socorro (serula)': 'socorro',
  'st. cruz': 'st. cruz',
  'tamboxem': 'tamboxe mopa ugvem',
  'thane': 'dongurali-thane',
  'tiracol': 'querim tiracol',
  'tivre': 'tivre-orgao',
  'tivrem': 'tivre-orgao',
  'ugvem': 'tamboxe mopa ugvem',
  'vadi': 'wadi-talaulim',
  'vagurbem': 'verem-vaghurme',
  'vainguinim': 'mayem-vaiginim',
  'varconda': 'warkhand nagzar',
  'velinga': 'veling-priol-cuncoliem',
  'verla': 'verla canca',
  'virnora': 'virnoda',
  'warkhand': 'warkhand nagzar',
}

export function normalizeName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\bsattari\b/g, 'satari')
    .replace(/[.'’]/g, '')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractParts(rawVillage) {
  const parenMatch = rawVillage.match(/^(.+?)\s*\(([^)]+)\)\s*$/)
  if (parenMatch) {
    const base = parenMatch[1].trim()
    const inner = parenMatch[2].trim()
    const innerNorm = normalizeName(inner)
    if (TALUKA_NAMES.has(innerNorm)) {
      return { base, taluka: innerNorm, extraNames: [] }
    }
    return { base, taluka: null, extraNames: [inner] }
  }
  return { base: rawVillage.trim(), taluka: null, extraNames: [] }
}

function buildLookup() {
  const lines = readFileSync(CSV_PATH, 'utf8')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)

  const rows = []
  for (const line of lines.slice(1)) {
    const idx = line.indexOf(',')
    if (idx === -1) continue
    const village = line.slice(0, idx).trim()
    const email = line.slice(idx + 1).trim()
    if (!village || !email) continue
    rows.push({ village, email })
  }

  const byExactPanchayat = new Map()
  const byVillage = {}
  const byVillageTaluka = {}

  for (const row of rows) {
    byExactPanchayat.set(normalizeName(row.village), row)
  }

  for (const row of rows) {
    const entry = { panchayat: row.village, email: row.email }
    const { base, taluka, extraNames } = extractParts(row.village)
    const baseNorm = normalizeName(base)

    if (taluka) {
      byVillageTaluka[`${baseNorm}|${taluka}`] = entry
    } else {
      byVillage[baseNorm] = entry
    }

    for (const extra of extraNames) {
      byVillage[normalizeName(extra)] = entry
    }

    if (!taluka) {
      // Split hyphenated Panchayat names (e.g. Agarwada-Chopdem -> Agarwada, Chopdem).
      if (base.includes('-') && !COMPOUND_NAMES.has(baseNorm)) {
        for (const part of base.split('-')) {
          const pNorm = normalizeName(part)
          if (pNorm && !byVillage[pNorm]) byVillage[pNorm] = entry
        }
      } else if (base.includes(' ') && !COMPOUND_NAMES.has(baseNorm)) {
        // Also index space-separated combined Panchayats (e.g. Chandel Hasapur, Verla Canca).
        for (const part of base.split(/\s+/)) {
          const pNorm = normalizeName(part)
          if (pNorm && pNorm.length > 2 && !byVillage[pNorm]) byVillage[pNorm] = entry
        }
      }
    }
  }

  // Handle "Querim Tiracol" -> Querim (Pernem)
  const querimPernem = byExactPanchayat.get('querim tiracol')
  if (querimPernem) {
    byVillageTaluka['querim|pernem'] = { panchayat: querimPernem.village, email: querimPernem.email }
  }

  for (const ov of TALUKA_OVERRIDES) {
    const found = byExactPanchayat.get(normalizeName(ov.panchayat))
    if (found) {
      byVillageTaluka[`${ov.village}|${ov.taluka}`] = { panchayat: found.village, email: found.email }
    }
  }

  for (const [alias, target] of Object.entries(ALIASES)) {
    const found = byExactPanchayat.get(normalizeName(target)) || byVillage[normalizeName(target)]
    if (found) {
      const targetEntry = found.panchayat ? found : { panchayat: found.village, email: found.email }
      const aliasNorm = normalizeName(alias)
      if (!byVillage[aliasNorm]) byVillage[aliasNorm] = targetEntry
    }
  }

  return { byVillage, byVillageTaluka }
}

const lookup = buildLookup()
writeFileSync(OUT_PATH, JSON.stringify(lookup, null, 2) + '\n', 'utf8')
console.log(
  `Generated ${OUT_PATH}: ${Object.keys(lookup.byVillage).length} village keys, ${Object.keys(lookup.byVillageTaluka).length} taluka-disambiguated keys`
)
