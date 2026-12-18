import { useEffect, useRef } from 'react';

interface FluidWaveAuraProps {
  isPlaying: boolean;
  trackKey: string;
  coverUrl?: string;
  pointerPos: { x: number; y: number; active: boolean };
}

interface RGB {
  r: number;
  g: number;
  b: number;
}

interface TrackPalette {
  deep: RGB;
  mid: RGB;
  bright: RGB;
  rim: RGB;
}

function hslToRgb(h: number, s: number, l: number): RGB {
  const hue = ((h % 360) + 360) % 360;
  const sat = s / 100;
  const lig = l / 100;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hue < 60) {
    r1 = c;
    g1 = x;
  } else if (hue < 120) {
    r1 = x;
    g1 = c;
  } else if (hue < 180) {
    g1 = c;
    b1 = x;
  } else if (hue < 240) {
    g1 = x;
    b1 = c;
  } else if (hue < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }
  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

function hashString(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function boostRgb(r: number, g: number, b: number, factor: number): RGB {
  return {
    r: Math.min(255, Math.max(0, Math.round(r * factor))),
    g: Math.min(255, Math.max(0, Math.round(g * factor))),
    b: Math.min(255, Math.max(0, Math.round(b * factor))),
  };
}

async function sampleCoverPalette(coverUrl: string): Promise<TrackPalette | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 3500);

    img.onload = () => {
      clearTimeout(timer);
      try {
        const size = 16;
        const off = document.createElement('canvas');
        off.width = size;
        off.height = size;
        const ctx = off.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let count = 0;
        let bestSat = -1;
        let vibrant: RGB = { r: 120, g: 190, b: 225 };

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          if (max < 24) continue; // skip pure black borders
          const sat = max === 0 ? 0 : (max - min) / max;
          const lum = (r + g + b) / 3;
          sumR += r;
          sumG += g;
          sumB += b;
          count += 1;
          const score = sat * 1.4 + (lum > 45 && lum < 235 ? 0.5 : 0);
          if (score > bestSat) {
            bestSat = score;
            vibrant = { r, g, b };
          }
        }

        if (count === 0) {
          resolve(null);
          return;
        }

        const avg = {
          r: Math.round(sumR / count),
          g: Math.round(sumG / count),
          b: Math.round(sumB / count),
        };
        resolve({
          deep: boostRgb(avg.r, avg.g, avg.b, 0.35),
          mid: boostRgb(vibrant.r, vibrant.g, vibrant.b, 0.85),
          bright: {
            r: Math.min(255, Math.round(vibrant.r * 0.85 + 55)),
            g: Math.min(255, Math.round(vibrant.g * 0.85 + 55)),
            b: Math.min(255, Math.round(vibrant.b * 0.85 + 65)),
          },
          rim: {
            r: Math.min(255, Math.round(vibrant.r * 0.65 + 95)),
            g: Math.min(255, Math.round(vibrant.g * 0.65 + 95)),
            b: Math.min(255, Math.round(vibrant.b * 0.65 + 100)),
          },
        });
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };

    img.src = coverUrl;
  });
}

function drawSmoothClosedCurve(ctx: CanvasRenderingContext2D, pts: Array<{ x: number; y: number }>) {
  const n = pts.length;
  if (n < 3) return;
  ctx.beginPath();
  const firstMidX = (pts[n - 1].x + pts[0].x) * 0.5;
  const firstMidY = (pts[n - 1].y + pts[0].y) * 0.5;
  ctx.moveTo(firstMidX, firstMidY);
  for (let i = 0; i < n; i += 1) {
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const midX = (curr.x + next.x) * 0.5;
    const midY = (curr.y + next.y) * 0.5;
    ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
  }
  ctx.closePath();
}

export function FluidWaveAura({ isPlaying, trackKey, coverUrl, pointerPos }: FluidWaveAuraProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ isPlaying, pointerPos });

  const hueIndexRef = useRef(0);
  const targetPaletteRef = useRef<TrackPalette>({
    deep: hslToRgb(198, 65, 16),
    mid: hslToRgb(200, 76, 46),
    bright: hslToRgb(194, 88, 66),
    rim: hslToRgb(198, 92, 76),
  });
  const currentPaletteRef = useRef<TrackPalette>({
    deep: { ...targetPaletteRef.current.deep },
    mid: { ...targetPaletteRef.current.mid },
    bright: { ...targetPaletteRef.current.bright },
    rim: { ...targetPaletteRef.current.rim },
  });

  const expansionRef = useRef(0);
  const cursorRef = useRef({ x: 0.72, y: 0.5 });

  useEffect(() => {
    stateRef.current = { isPlaying, pointerPos };
  }, [isPlaying, pointerPos]);

  useEffect(() => {
    let cancelled = false;
    hueIndexRef.current += 1;
    const isInitialState = trackKey === 'monq_init' && !coverUrl;
    const baseHue = isInitialState
      ? 198
      : (198 + hueIndexRef.current * 137.508 + (hashString(trackKey) % 45)) % 360;
    const accentHue = isInitialState
      ? 212
      : (baseHue + 28 + (hashString(trackKey + '_2') % 30)) % 360;
    const fallbackPalette: TrackPalette = {
      deep: hslToRgb(baseHue, 70, 18),
      mid: hslToRgb(baseHue, 82, 46),
      bright: hslToRgb(accentHue, 88, 64),
      rim: hslToRgb((baseHue + 10) % 360, 92, 74),
    };
    targetPaletteRef.current = fallbackPalette;

    if (coverUrl) {
      sampleCoverPalette(coverUrl).then((sampled) => {
        if (!cancelled && sampled) {
          targetPaletteRef.current = sampled;
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [trackKey, coverUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    let time = 0;

    const lerpColor = (curr: RGB, target: RGB, amt: number) => {
      curr.r += (target.r - curr.r) * amt;
      curr.g += (target.g - curr.g) * amt;
      curr.b += (target.b - curr.b) * amt;
    };

    const rgbStr = (c: RGB, a: number) =>
      `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${a})`;

    const render = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        rafId = 0;
        return;
      }

      const { isPlaying: playing, pointerPos: ptr } = stateRef.current;
      const rect = canvas.getBoundingClientRect();
      const isDesktopView = rect.width >= 1024;
      const dpr = isDesktopView ? Math.min(window.devicePixelRatio || 1, 1.5) : 1;
      const w = Math.max(320, Math.floor(rect.width * dpr));
      const h = Math.max(240, Math.floor(rect.height * dpr));

      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      ctx.clearRect(0, 0, w, h);

      const currPal = currentPaletteRef.current;
      const tgtPal = targetPaletteRef.current;
      lerpColor(currPal.deep, tgtPal.deep, 0.05);
      lerpColor(currPal.mid, tgtPal.mid, 0.05);
      lerpColor(currPal.bright, tgtPal.bright, 0.05);
      lerpColor(currPal.rim, tgtPal.rim, 0.05);

      const targetExp = playing ? 1 : 0;
      const expSpeed = playing ? 0.045 : 0.055;
      expansionRef.current += (targetExp - expansionRef.current) * expSpeed;
      const rawExp = prefersReducedMotion ? targetExp : expansionRef.current;
      const exp = rawExp * rawExp * (3 - 2 * rawExp);
      const minDim = Math.min(w, h);

      if (!isDesktopView) {
        // MOBILE CHOREOGRAPHY (no cursor):
        // Idle -> soft breathing semicircle rising from the bottom edge.
        // Playing -> light smoothly glides upward behind the centered album cover and blooms.
        const idle = 1 - exp;
        const breathe = 1 + Math.sin(time * 1.1) * 0.035;

        if (idle > 0.01) {
          const semiCX = w * 0.5;
          const semiCY = h * 1.01;
          const semiR = Math.max(w * 0.78, h * 0.37) * breathe * (1 - exp * 0.12);

          const bottomDome = ctx.createRadialGradient(
            semiCX,
            semiCY,
            semiR * 0.04,
            semiCX,
            semiCY,
            semiR
          );
          bottomDome.addColorStop(0, rgbStr(currPal.rim, 0.34 * idle));
          bottomDome.addColorStop(0.32, rgbStr(currPal.bright, 0.24 * idle));
          bottomDome.addColorStop(0.62, rgbStr(currPal.mid, 0.15 * idle));
          bottomDome.addColorStop(0.84, rgbStr(currPal.deep, 0.06 * idle));
          bottomDome.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = bottomDome;
          ctx.fillRect(0, 0, w, h);

          // Soft upper crest of the bottom semicircle
          const semiCrest = ctx.createRadialGradient(
            semiCX + Math.sin(time * 0.65) * w * 0.025,
            h * 0.99,
            semiR * 0.18,
            semiCX,
            h * 0.99,
            semiR * 0.94
          );
          semiCrest.addColorStop(0, rgbStr(currPal.bright, 0.16 * idle));
          semiCrest.addColorStop(0.55, rgbStr(currPal.mid, 0.12 * idle));
          semiCrest.addColorStop(0.76, rgbStr(currPal.rim, 0.14 * idle));
          semiCrest.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = semiCrest;
          ctx.fillRect(0, 0, w, h);
        }

        if (exp > 0.01) {
          // Smooth glide from bottom semicircle center (0.96*h) up behind the album cover (0.35*h)
          const coverCX = w * 0.5;
          const coverCY = h * (0.96 - 0.61 * exp);

          const ambientR = Math.max(w, h) * (0.36 + exp * 0.52);
          const coverAmbient = ctx.createRadialGradient(
            coverCX,
            coverCY,
            ambientR * 0.04,
            coverCX,
            coverCY,
            ambientR
          );
          coverAmbient.addColorStop(0, rgbStr(currPal.bright, 0.42 * exp));
          coverAmbient.addColorStop(0.32, rgbStr(currPal.mid, 0.3 * exp));
          coverAmbient.addColorStop(0.68, rgbStr(currPal.deep, 0.16 * exp));
          coverAmbient.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = coverAmbient;
          ctx.fillRect(0, 0, w, h);

          // Volumetric pulsing halo directly behind the playing cover
          const pulseScale = 1 + Math.sin(time * 1.35) * 0.05;
          const coverHalo = ctx.createRadialGradient(
            coverCX + Math.sin(time * 0.7) * w * 0.02,
            coverCY + Math.cos(time * 0.85) * h * 0.018,
            minDim * 0.06,
            coverCX,
            coverCY,
            minDim * (0.58 * exp * pulseScale)
          );
          coverHalo.addColorStop(0, rgbStr(currPal.rim, 0.44 * exp));
          coverHalo.addColorStop(0.42, rgbStr(currPal.bright, 0.24 * exp));
          coverHalo.addColorStop(0.76, rgbStr(currPal.mid, 0.1 * exp));
          coverHalo.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = coverHalo;
          ctx.fillRect(0, 0, w, h);
        }
      } else {
        // DESKTOP CHOREOGRAPHY (cursor-reactive orb -> right-stage cover bloom)
        const idleFocalX = 0.72;
        const idleFocalY = 0.48;
        const targetCursorX = ptr.active ? ptr.x : idleFocalX + Math.cos(time * 0.6) * 0.025;
        const targetCursorY = ptr.active ? ptr.y : idleFocalY + Math.sin(time * 0.8) * 0.025;
        cursorRef.current.x += (targetCursorX - cursorRef.current.x) * 0.1;
        cursorRef.current.y += (targetCursorY - cursorRef.current.y) * 0.1;

        const orbX = cursorRef.current.x * w;
        const orbY = cursorRef.current.y * h;
        const orbBaseR = minDim * 0.085;

        const trackOriginX = w * 0.72;
        const trackOriginY = h * 0.46;
        const glowCX = orbX + (trackOriginX - orbX) * exp;
        const glowCY = orbY + (trackOriginY - orbY) * exp;

        if (exp > 0.02) {
          const outerR = Math.max(w, h) * (0.48 + exp * 0.44);
          const trackBloom = ctx.createRadialGradient(
            glowCX,
            glowCY,
            outerR * 0.03,
            glowCX,
            glowCY,
            outerR
          );
          trackBloom.addColorStop(0, rgbStr(currPal.bright, 0.36 * exp));
          trackBloom.addColorStop(0.32, rgbStr(currPal.mid, 0.28 * exp));
          trackBloom.addColorStop(0.68, rgbStr(currPal.deep, 0.16 * exp));
          trackBloom.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = trackBloom;
          ctx.fillRect(0, 0, w, h);

          const pulseScale = 1 + Math.sin(time * 1.35) * 0.045;
          const innerBloom = ctx.createRadialGradient(
            glowCX + Math.sin(time * 0.7) * w * 0.018,
            glowCY + Math.cos(time * 0.8) * h * 0.018,
            minDim * 0.05,
            glowCX,
            glowCY,
            Math.max(w, h) * (0.42 * exp * pulseScale)
          );
          innerBloom.addColorStop(0, rgbStr(currPal.rim, 0.3 * exp));
          innerBloom.addColorStop(0.45, rgbStr(currPal.bright, 0.16 * exp));
          innerBloom.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = innerBloom;
          ctx.fillRect(0, 0, w, h);
        }

        const n = 14;
        const points: Array<{ x: number; y: number }> = [];
        const radiusX = orbBaseR + (minDim * 0.34 - orbBaseR) * exp;
        const radiusY = orbBaseR + (minDim * 0.32 - orbBaseR) * exp;

        for (let i = 0; i < n; i += 1) {
          const angle = (i / n) * Math.PI * 2;
          const wave =
            1 +
            Math.sin(angle * 3 + time * 1.45) * (0.07 + exp * 0.08) +
            Math.cos(angle * 2 - time * 1.1) * (0.05 + exp * 0.07);
          points.push({
            x: glowCX + Math.cos(angle) * radiusX * wave,
            y: glowCY + Math.sin(angle) * radiusY * wave,
          });
        }

        const auraRadius = Math.max(radiusX, radiusY) * 1.45;
        const softAura = ctx.createRadialGradient(glowCX, glowCY, orbBaseR * 0.15, glowCX, glowCY, auraRadius);
        softAura.addColorStop(0, rgbStr(currPal.mid, playing ? 0.34 : 0.22));
        softAura.addColorStop(0.55, rgbStr(currPal.deep, playing ? 0.16 : 0.1));
        softAura.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = softAura;
        ctx.fillRect(0, 0, w, h);

        if (exp < 0.95) {
          ctx.save();
          drawSmoothClosedCurve(ctx, points);
          ctx.lineWidth = 1.6 * dpr;
          ctx.strokeStyle = rgbStr(currPal.rim, (1 - exp) * 0.26);
          ctx.stroke();
          ctx.restore();
        }
      }

      if (!prefersReducedMotion) {
        time += playing ? 0.022 : 0.014;
        rafId = requestAnimationFrame(render);
      }
    };

    const handleVisibility = () => {
      if (!document.hidden && !rafId && !prefersReducedMotion) {
        render();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    render();
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="absolute inset-0 w-full h-full pointer-events-none"
    />
  );
}
