const EARTH_RADIUS_M = 6371000
const FALLBACK_MAX_DIST_M = 1500
const indexCache = new WeakMap()

export function haversineMetres(aLat, aLng, bLat, bLng) {
  const r = Math.PI / 180
  const h =
    Math.sin(((bLat - aLat) * r) / 2) ** 2 +
    Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLng - aLng) * r) / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h))
}

function pointInRing(lat, lng, ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1]
    const xj = ring[j][0], yj = ring[j][1]
    const intersect = (yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi
    if (intersect) inside = !inside
  }
  return inside
}

function pointInPolygon(lat, lng, rings) {
  if (!rings?.length || !pointInRing(lat, lng, rings[0])) return false
  for (let i = 1; i < rings.length; i++) {
    if (pointInRing(lat, lng, rings[i])) return false
  }
  return true
}

function pointInGeometry(lat, lng, geometry) {
  if (!geometry) return false
  if (geometry.type === 'Polygon') return pointInPolygon(lat, lng, geometry.coordinates)
  if (geometry.type === 'MultiPolygon') return geometry.coordinates.some(poly => pointInPolygon(lat, lng, poly))
  return false
}

function getOuterRings(geometry) {
  if (!geometry) return []
  if (geometry.type === 'Polygon') return geometry.coordinates?.length ? [geometry.coordinates[0]] : []
  if (geometry.type === 'MultiPolygon') return geometry.coordinates.map(poly => poly[0]).filter(Boolean)
  return []
}

function buildFeatureIndex(geojson) {
  const features = geojson?.features || []
  const indexed = []
  for (const f of features) {
    const outerRings = getOuterRings(f.geometry)
    if (!outerRings.length) continue
    let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity
    let sumLng = 0, sumLat = 0, count = 0
    const vertices = []
    for (const ring of outerRings) {
      for (const pt of ring) {
        const lng = pt[0], lat = pt[1]
        if (lng < minLng) minLng = lng
        if (lng > maxLng) maxLng = lng
        if (lat < minLat) minLat = lat
        if (lat > maxLat) maxLat = lat
        sumLng += lng
        sumLat += lat
        count++
        vertices.push(pt)
      }
    }
    if (!count) continue
    const props = f.properties || {}
    indexed.push({
      geometry: f.geometry,
      minLng,
      minLat,
      maxLng,
      maxLat,
      centroidLng: sumLng / count,
      centroidLat: sumLat / count,
      vertices,
      meta: {
        name: props.NAME || props.name || props.VILLAGE || props.GP_NAME || 'Goa',
        subDist: props.SUB_DIST || '',
        district: props.DISTRICT || '',
      },
    })
  }
  return indexed
}

function getFeatureIndex(geojson) {
  let indexed = indexCache.get(geojson)
  if (!indexed) {
    indexed = buildFeatureIndex(geojson)
    indexCache.set(geojson, indexed)
  }
  return indexed
}

/**
 * Resolve exact Goa village metadata (`name`, `subDist`, `district`) for `(lat, lng)`.
 * Falls back to nearest village vertex/centroid within 1.5 km (for bridges/coastlines), or "Goa".
 */
export function findVillageForCoords(lat, lng, geojson) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !geojson?.features?.length) {
    return { name: 'Goa', subDist: '', district: '' }
  }

  const indexed = getFeatureIndex(geojson)
  for (const item of indexed) {
    if (lng < item.minLng || lng > item.maxLng || lat < item.minLat || lat > item.maxLat) continue
    if (pointInGeometry(lat, lng, item.geometry)) return item.meta
  }

  // Fallback for pins on bridges, river edges, or coastline just outside polygon edges.
  let bestDist = Infinity
  let bestMeta = null
  const bboxMarginDeg = 0.03 // ~3.3 km rough prefilter
  for (const item of indexed) {
    if (
      lng < item.minLng - bboxMarginDeg ||
      lng > item.maxLng + bboxMarginDeg ||
      lat < item.minLat - bboxMarginDeg ||
      lat > item.maxLat + bboxMarginDeg
    ) {
      continue
    }
    const centroidDist = haversineMetres(lat, lng, item.centroidLat, item.centroidLng)
    if (centroidDist < bestDist) {
      bestDist = centroidDist
      bestMeta = item.meta
    }
    for (const [vLng, vLat] of item.vertices) {
      const d = haversineMetres(lat, lng, vLat, vLng)
      if (d < bestDist) {
        bestDist = d
        bestMeta = item.meta
      }
    }
  }

  if (bestMeta && bestDist <= FALLBACK_MAX_DIST_M) return bestMeta
  return { name: 'Goa', subDist: '', district: '' }
}
