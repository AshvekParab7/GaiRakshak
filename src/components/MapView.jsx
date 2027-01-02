import { useEffect, useRef } from 'react'
import L from 'leaflet'
import * as leafletHeat from 'leaflet.heat'
import goaBoundary from '../data/goa-boundary.json'
import { groupReportsByRadius } from '../lib.js'

const GOA_MAX_BOUNDS = [[14.78, 73.50], [15.92, 74.50]]
const WORLD_RING = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]
const HEAT_GRADIENT = { 0.15: '#1d4ed8', 0.35: '#22c55e', 0.55: '#facc15', 0.78: '#f97316', 1.0: '#ef4444' }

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
  if (typeof L.heatLayer === 'function') return L.heatLayer(points, options)
  if (typeof leafletHeat.HeatLayer === 'function') return new leafletHeat.HeatLayer(points, options)
  throw new Error('leaflet.heat could not be initialized')
}

function getVillageStyle(zoom) {
  if (zoom < 11) return { color: '#fb923c', weight: 0.75, opacity: 0, fillColor: '#f97316', fillOpacity: 0, lineJoin: 'round' }
  if (zoom < 13) return { color: '#fb923c', weight: 0.7, opacity: 0.18, fillColor: '#f97316', fillOpacity: 0, lineJoin: 'round' }
  return { color: '#fb923c', weight: 1.0, opacity: 0.30, fillColor: '#f97316', fillOpacity: 0, lineJoin: 'round' }
}

function getVillageName(props) {
  return props?.NAME || props?.name || props?.VILLAGE || props?.GP_NAME || ''
}

function createSpotIcon(n) {
  if (n <= 1) {
    return L.divIcon({
      className: '',
      iconSize: [12, 12],
      iconAnchor: [6, 6],
      html: '<div class="pin" style="width:12px;height:12px"></div>',
    })
  }
  const size = n >= 5 ? 22 : n >= 3 ? 20 : 18
  const hotClass = n >= 3 ? 'hot' : ''
  return L.divIcon({
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div class="pin cluster ${hotClass}" style="width:${size}px;height:${size}px">${n}</div>`,
  })
}

export default function MapView({ reports, mode, heatmap, villageGeoJson, onSelect, focus, resetKey }) {
  const el = useRef()
  const map = useRef()
  const layer = useRef()
  const borderLayer = useRef()
  const heatLayer = useRef()
  const villageLayerRef = useRef(null)
  const villageRendererRef = useRef(null)
  const villageTooltipRef = useRef(null)
  const highlightLayerRef = useRef(null)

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
    maskPane.style.zIndex = 340
    maskPane.style.pointerEvents = 'none'

    const villagePane = map.current.createPane('villagePane')
    villagePane.style.zIndex = 350

    const heatPane = map.current.createPane('heatPane')
    heatPane.style.zIndex = 380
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

    villageRendererRef.current = L.canvas({ padding: 0.5, pane: 'villagePane' })
    const villageTooltip = L.tooltip({ direction: 'top', offset: [0, -8], className: 'village-tooltip' })
    villageTooltipRef.current = villageTooltip

    const syncVillageZoom = () => {
      const m = map.current
      const vl = villageLayerRef.current
      if (!m || !vl) return
      const z = m.getZoom()
      vl.setStyle(getVillageStyle(z))
      if (z < 11) m.closeTooltip(villageTooltip)
    }
    map.current.on('zoomend', syncVillageZoom)

    return () => {
      if (heatLayer.current) { heatLayer.current.remove(); heatLayer.current = null }
      if (highlightLayerRef.current) { highlightLayerRef.current.remove(); highlightLayerRef.current = null }
      if (villageLayerRef.current) { villageLayerRef.current.remove(); villageLayerRef.current = null }
      map.current.off('zoomend', syncVillageZoom)
      map.current.remove()
    }
  }, [])

  useEffect(() => {
    const m = map.current
    if (!m || !villageGeoJson || villageLayerRef.current) return
    const villageTooltip = villageTooltipRef.current
    const vl = L.geoJSON(villageGeoJson, {
      pane: 'villagePane',
      renderer: villageRendererRef.current,
      style: () => getVillageStyle(m.getZoom()),
      onEachFeature: (feature, poly) => {
        const name = getVillageName(feature.properties)
        poly.on({
          mouseover(e) {
            if (m.getZoom() < 11) return
            e.target.setStyle({ opacity: 0.65, weight: 1.2, fillOpacity: 0.08 })
            if (name && villageTooltip) villageTooltip.setContent(name).setLatLng(e.latlng).openOn(m)
          },
          mousemove(e) {
            if (m.getZoom() >= 11 && name && villageTooltip?.isOpen()) {
              villageTooltip.setLatLng(e.latlng)
            }
          },
          mouseout(e) {
            e.target.setStyle(getVillageStyle(m.getZoom()))
            if (villageTooltip) m.closeTooltip(villageTooltip)
          },
        })
      },
    }).addTo(m)
    villageLayerRef.current = vl
    vl.setStyle(getVillageStyle(m.getZoom()))
  }, [villageGeoJson])

  useEffect(() => {
    layer.current.clearLayers()
    const groups = groupReportsByRadius(reports, 250)
    if (mode === 'live') {
      for (const g of groups) {
        const n = g.riderCount
        const place = g.subDist ? `${g.area} • ${g.subDist}` : g.area
        L.marker([g.lat, g.lng], {
          title: `${n} ${n === 1 ? 'rider' : 'riders'} reported, ${place}`,
          icon: createSpotIcon(n),
        }).on('click', () => onSelect(g.id)).addTo(layer.current)
      }
    } else {
      for (const g of groups) {
        const n = g.riderCount
        const color = n >= 3 ? '#ef4444' : '#f97316'
        L.circleMarker([g.lat, g.lng], {
          radius: n === 1 ? 6 : Math.min(11, 8 + n),
          color: n >= 3 ? '#fecaca' : '#fed7aa',
          weight: 1.5,
          fillColor: color,
          fillOpacity: 0.9,
        })
          .bindTooltip(`${n} rider report${n === 1 ? '' : 's'} this week`)
          .on('click', () => onSelect(g.id))
          .addTo(layer.current)
      }
    }
  }, [reports, mode, onSelect])

  useEffect(() => {
    // Toggle via classList so React never overwrites Leaflet's own classes on `el.current`.
    el.current?.classList.toggle('heatmap-active', heatmap)
    if (heatLayer.current) {
      heatLayer.current.remove()
      heatLayer.current = null
    }
    if (!heatmap || !reports.length || !map.current) return
    const points = reports.map(r => [r.lat, r.lng, 0.55])
    heatLayer.current = createHeatLayer(points, {
      pane: 'heatPane',
      radius: 26,
      blur: 22,
      maxZoom: 15,
      minOpacity: 0.35,
      max: 1.0,
      gradient: HEAT_GRADIENT,
    }).addTo(map.current)
    return () => {
      if (heatLayer.current) {
        heatLayer.current.remove()
        heatLayer.current = null
      }
    }
  }, [reports, heatmap])

  useEffect(() => {
    const m = map.current
    if (!m || !focus) return
    if (highlightLayerRef.current) {
      highlightLayerRef.current.remove()
      highlightLayerRef.current = null
    }
    const matched = focus.name && villageGeoJson?.features?.find(f => getVillageName(f.properties) === focus.name)
    if (matched) {
      const hl = L.geoJSON(matched, {
        pane: 'villagePane',
        interactive: false,
        style: { color: '#ff6b00', weight: 2.5, opacity: 0.95, fillColor: '#ff6b00', fillOpacity: 0.12, lineJoin: 'round' },
      }).addTo(m)
      highlightLayerRef.current = hl
      m.flyToBounds(hl.getBounds(), { padding: [48, 48], maxZoom: 14 })
    } else {
      m.flyTo([focus.lat, focus.lng], 14)
    }
  }, [focus, villageGeoJson])

  useEffect(() => {
    if (!resetKey || !borderLayer.current || !map.current) return
    if (highlightLayerRef.current) {
      highlightLayerRef.current.remove()
      highlightLayerRef.current = null
    }
    map.current.flyToBounds(borderLayer.current.getBounds(), { padding: [24, 24] })
  }, [resetKey])

  return <div ref={el} className="absolute inset-0 z-0" />
}
