import { useEffect, useRef } from "react";

/** Enfeite de Natal: vale de 1º de dezembro até o Dia de Reis (6 de janeiro). */
function epocaDeNatal(d = new Date()) {
  const m = d.getMonth();
  return m === 11 || (m === 0 && d.getDate() <= 6);
}

/**
 * Neve caindo por cima das páginas do site. Não pega cliques, para quando a aba
 * fica escondida e não aparece para quem pediu menos movimento no sistema.
 */
export default function NeveNatal() {
  const tela = useRef(null);
  const ligado = epocaDeNatal();

  useEffect(() => {
    const c = tela.current;
    if (!ligado || !c || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    let w = 0, h = 0, raf = 0, antes = performance.now();
    let flocos = [];
    const novo = (topo) => {
      const r = Math.random() < 0.15 ? 2.4 + Math.random() * 1.6 : 0.8 + Math.random() * 1.6;
      return { x: Math.random() * w, y: topo ? -10 : Math.random() * h, r, vy: 18 + r * 14 + Math.random() * 10, fase: Math.random() * Math.PI * 2, amp: 10 + Math.random() * 22, a: 0.45 + Math.random() * 0.5 };
    };
    const medir = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth; h = window.innerHeight;
      c.width = w * dpr; c.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // mais tela, mais neve (com teto; no celular fica bem leve)
      const total = Math.round(Math.min(120, (w * h) / 15000));
      flocos = Array.from({ length: total }, (_, i) => flocos[i] ?? novo(false));
    };
    const quadro = (agora) => {
      const dt = Math.min(0.05, (agora - antes) / 1000);
      antes = agora;
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < flocos.length; i++) {
        const f = flocos[i];
        f.y += f.vy * dt;
        f.fase += dt * 0.9;
        if (f.y > h + 10) flocos[i] = novo(true);
        ctx.beginPath();
        ctx.fillStyle = `rgba(255,255,255,${f.a})`;
        ctx.arc(f.x + Math.sin(f.fase) * f.amp, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(quadro);
    };
    const visivel = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) { antes = performance.now(); raf = requestAnimationFrame(quadro); }
    };
    medir();
    visivel();
    window.addEventListener("resize", medir);
    document.addEventListener("visibilitychange", visivel);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", medir);
      document.removeEventListener("visibilitychange", visivel);
    };
  }, [ligado]);

  if (!ligado) return null;
  return (
    <canvas
      ref={tela}
      aria-hidden="true"
      // acima do cabeçalho (50), abaixo das janelas/modais (80)
      style={{ position: "fixed", inset: 0, width: "100vw", height: "100vh", pointerEvents: "none", zIndex: 60 }}
    />
  );
}
