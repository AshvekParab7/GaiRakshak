import { useEffect, useRef } from 'react'
import L from 'leaflet'
import goaBoundary from '../data/goa-boundary.json'

// Group reports into grid cells of roughly 300 m.
function cluster(reports) {
  const cells = {}
  for (const r of reports) {
    const c = cells[`${Math.round(r.lat / 0.003)}:${Math.round(r.lng / 0.003)}`] ||= { items: [], lat: 0, lng: 0 }
    c.items.push(r); c.lat += r.lat; c.lng += r.lng
  }
  return Object.values(cells).map(c => ({ ...c, lat: c.lat / c.items.length, lng: c.lng / c.items.length }))
}

const GOA_MAX_BOUNDS = [[14.78, 73.50], [15.92, 74.50]]
const WORLD_RING = [[-180, -90], [180, -90], [180, 90], [-180, 90], [-180, -90]]

function buildSpotlightMask(boundary) {
  const geom = boundary.features?.[0]?.geometry ?? boundary.geometry
  const outerRings =
    geom?.type === 'Polygon'
      ? [geom.coordinates[0]]
      : geom?.type === 'MultiPolygon'
        ? geom.coordinates.map(poly => poly[0])
        : []
  return { type: 'Polygon', coordinates: [WORLD_RING, ...outerRings] }
}

export default function MapView({ reports, mode, onSelect, focus, resetKey }) {
  const el = useRef(), map = useRef(), layer = useRef(), borderLayer = useRef()
  useEffect(() => {
    map.current = L.map(el.current, {
      center: [15.36, 74.00],
      zoom: 10,
      minZoom: 10,
      maxZoom: 18,
      maxBounds: GOA_MAX_BOUNDS,
      maxBoundsViscosity: 1.0,
      zoomControl: false,
    })
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap contributors', maxZoom: 18 }).addTo(map.current)

    const backdropPane = map.current.createPane('goa-backdrop')
    backdropPane.style.zIndex = 350
    backdropPane.style.pointerEvents = 'none'

    L.geoJSON(buildSpotlightMask(goaBoundary), {
      pane: 'goa-backdrop',
      stroke: false,
      fillColor: '#050608',
      fillOpacity: 0.72,
      interactive: false,
    }).addTo(map.current)

    L.geoJSON(goaBoundary, {
      pane: 'goa-backdrop',
      fill: false,
      color: '#ff6b00',
      weight: 10,
      opacity: 0.22,
      interactive: false,
    }).addTo(map.current)

    const goaBorderLayer = L.geoJSON(goaBoundary, {
      pane: 'goa-backdrop',
      fill: false,
      color: '#ff6b00',
      weight: 3.5,
      opacity: 0.95,
      interactive: false,
    }).addTo(map.current)
    borderLayer.current = goaBorderLayer

    map.current.fitBounds(goaBorderLayer.getBounds(), { padding: [24, 24] })
    layer.current = L.layerGroup().addTo(map.current)
    return () => map.current.remove()
  }, [])

  useEffect(() => {
    layer.current.clearLayers()
    if (mode === 'live') {
      for (const r of reports) {
        const herd = r.count >= 3, size = herd ? 34 : 28
        L.marker([r.lat, r.lng], { title: `${r.count} cattle, ${r.area}`, icon: L.divIcon({ className: '', iconSize: [size, size], html: `<div class="pin ${herd ? 'herd' : ''}" style="width:${size}px;height:${size}px">${Number(r.count)}</div>` }) })
          .on('click', () => onSelect(r.id)).addTo(layer.current)
      }
    } else {
      for (const c of cluster(reports)) {
        const n = c.items.length, color = n >= 3 ? '#ff2e2e' : '#ff6b00'
        L.circle([c.lat, c.lng], { radius: 180 + Math.min(n, 10) * 60, stroke: false, fillColor: color, fillOpacity: 0.18 }).addTo(layer.current)
        L.circleMarker([c.lat, c.lng], { radius: 6 + Math.min(n, 10), color, fillOpacity: 0.7 })
          .bindTooltip(`${n} report${n > 1 ? 's' : ''} this week`).on('click', () => onSelect(c.items[0].id)).addTo(layer.current)
      }
    }
  }, [reports, mode, onSelect])

  useEffect(() => { if (focus) map.current.flyTo([focus.lat, focus.lng], 14) }, [focus])
  useEffect(() => {
    if (resetKey && borderLayer.current) map.current.flyToBounds(borderLayer.current.getBounds(), { padding: [24, 24] })
  }, [resetKey])

  return <div ref={el} className="absolute inset-0 z-0" />
}
