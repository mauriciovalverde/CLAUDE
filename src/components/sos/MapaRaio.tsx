import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

type P = { lat: number; lng: number };
/** Mapa (OpenStreetMap/Leaflet) com o ponto central e o círculo do raio. Tocar no mapa ou arrastar o marcador move o centro. */
export function MapaRaio({ centro, raioM, onCentro, pontos = [], altura = "h-80", rotulo = "Mapa do raio do alerta" }:
  { centro: P; raioM?: number | null; onCentro?: (p: P) => void; pontos?: (P & { id: string; cor?: string; titulo?: string })[]; altura?: string; rotulo?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const m = useRef<{ L: any; map: any; marker: any; circle: any; grupo: any } | null>(null);
  const cb = useRef(onCentro); cb.current = onCentro;
  const ult = useRef({ centro, raioM }); ult.current = { centro, raioM };

  useEffect(() => {
    let vivo = true;
    (async () => {
      const L = (await import("leaflet")).default;
      if (!vivo || !ref.current || m.current) return;
      const { centro, raioM } = ult.current;
      const map = L.map(ref.current, { scrollWheelZoom: false }).setView([centro.lat, centro.lng], 13);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "&copy; OpenStreetMap", maxZoom: 18 }).addTo(map);
      const icone = L.divIcon({ className: "", iconSize: [28, 28], iconAnchor: [14, 14],
        html: '<div style="width:28px;height:28px;border-radius:50%;background:#E92E35;border:4px solid #fff;box-shadow:0 0 0 3px rgba(233,46,53,.35)"></div>' });
      const marker = L.marker([centro.lat, centro.lng], { icon: icone, draggable: !!cb.current, title: "Ponto central" }).addTo(map);
      marker.on("dragend", () => { const p = marker.getLatLng(); cb.current?.({ lat: p.lat, lng: p.lng }); });
      map.on("click", (e: any) => { if (cb.current) cb.current({ lat: e.latlng.lat, lng: e.latlng.lng }); });
      const circle = L.circle([centro.lat, centro.lng], { radius: raioM ?? 0, color: "#E92E35", weight: 2, fillColor: "#E92E35", fillOpacity: 0.12 }).addTo(map);
      m.current = { L, map, marker, circle, grupo: L.layerGroup().addTo(map) };
      setTimeout(() => { map.invalidateSize(); if (raioM) map.fitBounds(circle.getBounds(), { padding: [20, 20], maxZoom: 15 }); }, 50);
    })();
    return () => { vivo = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const x = m.current; if (!x) return;
    x.marker.setLatLng([centro.lat, centro.lng]); x.circle.setLatLng([centro.lat, centro.lng]); x.circle.setRadius(raioM ?? 0);
    if (raioM) x.map.fitBounds(x.circle.getBounds(), { padding: [20, 20], maxZoom: 15 }); else x.map.setView([centro.lat, centro.lng], Math.max(x.map.getZoom(), 13));
  }, [centro.lat, centro.lng, raioM]);

  useEffect(() => {
    const x = m.current; if (!x) return;
    x.grupo.clearLayers();
    for (const p of pontos) x.L.circleMarker([p.lat, p.lng], { radius: 7, color: "#fff", weight: 2, fillColor: p.cor ?? "#0868D0", fillOpacity: 1 }).bindTooltip(p.titulo ?? "").addTo(x.grupo);
  }, [pontos]);

  useEffect(() => () => { m.current?.map.remove(); m.current = null; }, []);
  return <div ref={ref} className={cn("relative z-0 w-full overflow-hidden rounded-3xl border border-border", altura)} role="region" aria-label={rotulo} />;
}
