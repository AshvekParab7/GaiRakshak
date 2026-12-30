import { useEffect, useRef } from 'react'
import L from 'leaflet'
import * as leafletHeat from 'leaflet.heat'
import goaBoundary from '../data/goa-boundary.json'
import { groupReportsByRadius } from '../lib.js'

const GOA_MAX_BOUNDS = [[14.78, 73.50], [15.92, 74.50]]
const WORLD_RING = [[-180, -90], [180, -90], [180, 90], [-180, 90], [-180, -90]]
const HEAT_GRADIENT = { 0.3: '#f59e0b', 0.65: '#f97316', 1.0: '#ef4444' }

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

function createHeatLayer(points, options) {
  if (typeof leafletHeat.HeatLayer === 'function') return new leafletHeat.HeatLayer(points, options)
  if (typeof L.heatLayer === 'function') return L.heatLayer(points, options)
  throw new Error('leaflet.heat could not be initialized')
}

export default function MapView({ reports, mode, heatmap, onSelect, focus, resetKey }) {
  const el = useRef(), map = useRef(), layer = useRef(), borderLayer = useRef(), heatLayer = useRef()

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

    const maskPane = map.current.createPane('goa-mask')
    maskPane.style.zIndex = 350
    maskPane.style.pointerEvents = 'none'

    const heatPane = map.current.createPane('heatmap')
    heatPane.style.zIndex = 370
    heatPane.style.pointerEvents = 'none'

    const borderPane = map.current.createPane('goa-border')
    borderPane.style.zIndex = 390
    borderPane.style.pointerEvents = 'none'

    L.geoJSON(buildSpotlightMask(goaBoundary), {
      pane: 'goa-mask',
      stroke: false,
      fillColor: '#050608',
      fillOpacity: 0.72,
      interactive: false,
    }).addTo(map.current)

    L.geoJSON(goaBoundary, {
      pane: 'goa-border',
      fill: false,
      color: '#ff6b00',
      weight: 10,
      opacity: 0.22,
      interactive: false,
    }).addTo(map.current)

    const goaBorderLayer = L.geoJSON(goaBoundary, {
      pane: 'goa-border',
      fill: false,
      color: '#ff6b00',
      weight: 3.5,
      opacity: 0.95,
      interactive: false,
    }).addTo(map.current)
    borderLayer.current = goaBorderLayer

    map.current.fitBounds(goaBorderLayer.getBounds(), { padding: [24, 24] })
    layer.current = L.layerGroup().addTo(map.current)
    return () => {
      if (heatLayer.current) { heatLayer.current.remove(); heatLayer.current = null }
      map.current.remove()
    }
  }, [])

  useEffect(() => {
    layer.current.clearLayers()
    const groups = groupReportsByRadius(reports, 250)
    if (mode === 'live') {
      for (const g of groups) {
        const n = g.riderCount, hot = n >= 3, size = hot ? 34 : 28
        L.marker([g.lat, g.lng], {
          title: `${n} ${n === 1 ? 'rider' : 'riders'} reported, ${g.area}`,
          icon: L.divIcon({
            className: '',
            iconSize: [size, size],
            html: `<div class="pin ${hot ? 'hot' : ''}" style="width:${size}px;height:${size}px">${n}</div>`,
          }),
        }).on('click', () => onSelect(g.id)).addTo(layer.current)
      }
    } else {
      for (const g of groups) {
        const n = g.riderCount, color = n >= 3 ? '#ff2e2e' : '#ff6b00'
        L.circle([g.lat, g.lng], { radius: 180 + Math.min(n, 10) * 60, stroke: false, fillColor: color, fillOpacity: 0.18 }).addTo(layer.current)
        L.circleMarker([g.lat, g.lng], { radius: 6 + Math.min(n, 10), color, fillOpacity: 0.7 })
          .bindTooltip(`${n} rider report${n === 1 ? '' : 's'} this week`)
          .on('click', () => onSelect(g.id))
          .addTo(layer.current)
      }
    }
  }, [reports, mode, onSelect])

  useEffect(() => {
    if (heatLayer.current) {
      heatLayer.current.remove()
      heatLayer.current = null
    }
    if (!heatmap || !reports.length || !map.current) return
    const points = reports.map(r => [r.lat, r.lng, 1])
    heatLayer.current = createHeatLayer(points, {
      pane: 'heatmap',
      radius: 28,
      blur: 20,
      maxZoom: 16,
      minOpacity: 0.35,
      gradient: HEAT_GRADIENT,
    }).addTo(map.current)
    return () => {
      if (heatLayer.current) {
        heatLayer.current.remove()
        heatLayer.current = null
      }
    }
  }, [reports, heatmap])

  useEffect(() => { if (focus) map.current.flyTo([focus.lat, focus.lng], 14) }, [focus])
  useEffect(() => {
    if (resetKey && borderLayer.current) map.current.flyToBounds(borderLayer.current.getBounds(), { padding: [24, 24] })
  }, [resetKey])

  return <div ref={el} className="absolute inset-0 z-0" />
}
