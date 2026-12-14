// Карта OpenStreetMap (Leaflet). Грузится отдельным файлом только на этом экране. Без картинок-маркеров: кружки.
import { useEffect, useRef, useState } from 'preact/hooks';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Org } from '../../geo';

export default function OrgMap({ center, orgs, label, unavailable, onPick }: { center: { lat: number; lon: number }; orgs: Org[]; label: string; unavailable: string; onPick: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const [tileProblem, setTileProblem] = useState(false);
  useEffect(() => {
    if (!box.current || map.current) return;
    const m = L.map(box.current, { zoomControl: true, attributionControl: true, preferCanvas: true }).setView([center.lat, center.lon], 11);
    m.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' });
    let failures = 0;
    tiles.on('tileerror', () => {
      failures += 1;
      if (failures >= 4) { tiles.setOpacity(0); setTileProblem(true); }
    });
    tiles.addTo(m);
    L.circleMarker([center.lat, center.lon], { radius: 9, color: '#0F1020', weight: 3, fillColor: '#5EEAD4', fillOpacity: 1 }).addTo(m).bindTooltip(label);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []);
  useEffect(() => {
    const g = layer.current; const m = map.current;
    if (!g || !m) return;
    g.clearLayers();
    const pts: L.LatLngExpression[] = [[center.lat, center.lon]];
    for (const o of orgs) {
      const mk = L.circleMarker([o.lat, o.lon], { radius: 7, color: '#fff', weight: 2, fillColor: '#3730A3', fillOpacity: 1 });
      mk.bindTooltip(o.name);
      mk.on('click', () => onPick(o.id));
      mk.addTo(g);
      pts.push([o.lat, o.lon]);
    }
    if (pts.length > 1) m.fitBounds(L.latLngBounds(pts), { padding: [24, 24], maxZoom: 14 });
    else m.setView([center.lat, center.lon], 11);
  }, [orgs]);
  return <div class={`map${tileProblem ? ' tile-unavailable' : ''}`} role="region" aria-label={label}>
    <div ref={box} class="map-canvas" />
    {tileProblem && <p class="map-fallback" role="status">{unavailable}</p>}
  </div>;
}
