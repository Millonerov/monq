import { useEffect, useRef } from 'react';
import { motion } from 'motion/react';

interface SplashLoaderProps {
  onComplete: () => void;
}

const AURORA_STOPS = [
  { r: 56, g: 189, b: 248 },   // Monq Cyan
  { r: 255, g: 0, b: 216 },    // Neon Magenta
  { r: 74, g: 253, b: 198 },   // Electric Mint
  { r: 234, g: 167, b: 40 },   // Gold Amber
  { r: 71, g: 87, b: 174 },    // Cobalt Blue
  { r: 194, g: 52, b: 36 },    // Deep Crimson
];

function TransparentMonqLogo() {
  const logoCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = logoCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;
    const img = new Image();
    img.src = '/assets/aistudio/Monq_Blue_Avatar_920ef078.jpg';

    img.onload = () => {
      if (cancelled) return;
      const size = 240;
      canvas.width = size;
      canvas.height = size;
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(img, 0, 0, size, size);

      try {
        const frame = ctx.getImageData(0, 0, size, size);
        const d = frame.data;
        const threshold = 20;

        for (let i = 0; i < d.length; i += 4) {
          const r = d[i];
          const g = d[i + 1];
          const b = d[i + 2];
          const maxChan = Math.max(r, g, b);

          if (maxChan <= threshold) {
            d[i + 3] = 0;
            continue;
          }

          const norm = (maxChan - threshold) / (255 - threshold);
          const alpha = Math.min(1, Math.pow(norm, 0.72) * 1.18);
          const boost = 1 / Math.max(norm, 0.24);

          d[i] = Math.min(255, Math.round(r * boost));
          d[i + 1] = Math.min(255, Math.round(g * boost));
          d[i + 2] = Math.min(255, Math.round(b * boost));
          d[i + 3] = Math.min(255, Math.round(alpha * 255));
        }

        ctx.putImageData(frame, 0, 0);
      } catch {
        // Ignore pixel errors if canvas tainted
      }
    };

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <canvas
      ref={logoCanvasRef}
      width={240}
      height={240}
      aria-label="Monq"
      role="img"
      className="w-24 h-24 sm:w-28 sm:h-28 object-contain pointer-events-none select-none"
    />
  );
}

export function SplashLoader({ onComplete }: SplashLoaderProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = prefersReducedMotion ? 700 : 2200;
    const timer = setTimeout(onComplete, duration);
    return () => clearTimeout(timer);
  }, [onComplete]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    let t = 0;

    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(320, Math.floor(rect.width * dpr));
      const h = Math.max(320, Math.floor(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      const baseGrad = ctx.createLinearGradient(
        w * (0.2 + Math.sin(t * 0.25) * 0.15),
        0,
        w * (0.8 + Math.cos(t * 0.22) * 0.15),
        h
      );
      baseGrad.addColorStop(0, '#0c1633');
      baseGrad.addColorStop(0.5, '#190f2e');
      baseGrad.addColorStop(1, '#0b1e29');
      ctx.fillStyle = baseGrad;
      ctx.fillRect(0, 0, w, h);

      const minDim = Math.min(w, h);
      const maxDim = Math.max(w, h);

      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      AURORA_STOPS.forEach((col, i) => {
        const phase = t * (0.42 + i * 0.08) + i * 1.15;
        const cx = w * (0.5 + Math.cos(phase) * (0.28 + (i % 2) * 0.1));
        const cy = h * (0.48 + Math.sin(phase * 1.18 + i) * 0.28);
        const radius = maxDim * (0.52 + Math.sin(t * 0.7 + i) * 0.08);
        const grad = ctx.createRadialGradient(cx, cy, minDim * 0.02, cx, cy, radius);
        grad.addColorStop(0, `rgba(${col.r}, ${col.g}, ${col.b}, 0.52)`);
        grad.addColorStop(0.5, `rgba(${col.r}, ${col.g}, ${col.b}, 0.22)`);
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      });

      ctx.restore();

      if (!prefersReducedMotion) {
        t += 0.026;
        rafId = requestAnimationFrame(render);
      }
    };

    render();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <motion.div
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.45, ease: [0.16, 1, 0.3, 1] } }}
      onClick={onComplete}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center px-6 cursor-pointer select-none overflow-hidden"
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 w-full h-full pointer-events-none"
      />

      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 flex flex-col items-center text-center max-w-md space-y-4"
      >
        <TransparentMonqLogo />

        <div className="space-y-2.5">
          <h1 className="font-display text-4xl sm:text-5xl text-white tracking-normal leading-none">
            Monq
          </h1>
          <p className="font-dela text-xs sm:text-sm text-white/95 leading-relaxed max-w-xs mx-auto">
            слушай свои любимые треки без цензуры!
          </p>
        </div>
      </motion.div>
    </motion.div>
  );
}
