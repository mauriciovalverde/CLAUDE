import { useEffect, useRef, useState } from "react";
import { Siren, X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Botão SOS grande e vermelho: segurar 3 segundos, com contagem regressiva e cancelamento (soltar ou tocar em Cancelar). */
export function SosBotao({ onAcionar, compacto = false }: { onAcionar: () => void; compacto?: boolean }) {
  const [restante, setRestante] = useState<number | null>(null);   // milissegundos até acionar
  const t = useRef<number | null>(null);
  const inicio = useRef(0);
  useEffect(() => () => { if (t.current) clearInterval(t.current); }, []);

  function iniciar() {
    if (t.current) return;
    inicio.current = Date.now(); setRestante(3000);
    try { navigator.vibrate?.(40); } catch { /* sem vibração */ }
    t.current = window.setInterval(() => {
      const r = 3000 - (Date.now() - inicio.current);
      if (r <= 0) { parar(); try { navigator.vibrate?.([80, 60, 80]); } catch { /* */ } onAcionar(); return; }
      setRestante(r);
    }, 50);
  }
  function parar() { if (t.current) { clearInterval(t.current); t.current = null; } setRestante(null); }
  const seg = restante == null ? null : Math.ceil(restante / 1000);
  const pct = restante == null ? 0 : 100 - (restante / 3000) * 100;

  return (
    <div className="flex flex-col items-center gap-2">
      <button type="button"
        onPointerDown={(e) => { e.preventDefault(); iniciar(); }} onPointerUp={parar} onPointerLeave={parar} onPointerCancel={parar}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); iniciar(); } }} onKeyUp={parar}
        aria-label="SOS invasão de terra. Segure por 3 segundos para pedir ajuda."
        className={cn("relative grid select-none place-items-center overflow-hidden rounded-full bg-emergency font-display font-extrabold text-white shadow-2xl ring-8 ring-emergency/20 transition active:scale-[.98] touch-none",
          compacto ? "h-36 w-36 text-2xl" : "h-56 w-56 text-4xl sm:h-64 sm:w-64")}
        style={{ WebkitTouchCallout: "none", WebkitUserSelect: "none" }}>
        <span aria-hidden="true" className="absolute inset-x-0 bottom-0 bg-white/30" style={{ height: `${pct}%` }} />
        <span className="relative flex flex-col items-center gap-1">
          {seg == null ? <><Siren className={compacto ? "h-9 w-9" : "h-14 w-14"} /> SOS</> : <span className={compacto ? "text-6xl" : "text-8xl"} aria-live="assertive">{seg}</span>}
        </span>
      </button>
      {seg == null
        ? <p className="text-center text-sm font-semibold text-navy">Segure por 3 segundos para pedir ajuda</p>
        : <button type="button" onClick={parar} className="tap inline-flex items-center gap-2 rounded-full border border-border bg-card px-5 font-bold text-navy"><X className="h-5 w-5" /> Cancelar</button>}
    </div>
  );
}
