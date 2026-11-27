/* Backpacks spot — animated concept ad
 * ---------------------------------------------------------------------------
 * A ~31 second spot drawn entirely on one <canvas>. Every frame is a pure
 * function of time `t` (no accumulated state), which is what makes looping,
 * scrubbing and frame-exact video export straightforward.
 *
 *    0.0 – 12.6   Dawn over the range; a lone hiker crosses the ridge
 *   11.7 – 18.8   Iris cut from the hiker's pack to the hero pack + callouts
 *   18.2 – 24.9   Night camp: fire, tent, Milky Way
 *   24.2 – 31.0   End card
 *
 * All drawing happens in a fixed 1920×1080 logical space that is scaled to
 * whatever size the canvas is displayed at.
 */
(() => {
  'use strict';

  const W = 1920;
  const H = 1080;
  const DURATION = 31;

  const SERIF = '"Fraunces", Georgia, "Times New Roman", serif';
  const COND = '"Barlow Condensed", "Arial Narrow", "Helvetica Neue", sans-serif';
  const CREAM = '#f4ecdf';
  const RUST = '#c4562f';
  const TAU = Math.PI * 2;

  /* =========================================================================
     Math, easing, colour, randomness
     ========================================================================= */

  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  /** 0→1 progress of `t` through the window [start, start + dur]. */
  const prog = (t, start, dur) => clamp((t - start) / dur);

  const ease = {
    in: (t) => t * t * t,
    out: (t) => 1 - Math.pow(1 - t, 3),
    inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    outBack: (t) => {
      const c = 1.6;
      return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
    },
  };

  /** Seeded PRNG (mulberry32) so every random layout is identical each run. */
  function rng(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const gauss = (r) => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(TAU * r());

  /** Smooth 1D value noise in [-1, 1]. */
  const NOISE = (() => {
    const r = rng(7);
    return Array.from({ length: 256 }, () => r() * 2 - 1);
  })();
  function noise(x) {
    const i = Math.floor(x);
    const f = x - i;
    const u = f * f * (3 - 2 * f);
    return lerp(NOISE[i & 255], NOISE[(i + 1) & 255], u);
  }

  const hex = (c) => {
    const n = parseInt(c.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const rgba = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const mixHex = (a, b, t) => rgba(mix(hex(a), hex(b), t));

  /* =========================================================================
     Drawing helpers
     ========================================================================= */

  function rrect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function ellipse(ctx, x, y, rx, ry, rot = 0) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
  }

  /** Soft radial glow. */
  function glow(ctx, x, y, r, color, alpha, sx = 1, sy = 1) {
    if (alpha <= 0) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sx, sy);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, rgba(color, alpha));
    g.addColorStop(0.35, rgba(color, alpha * 0.45));
    g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  }

  /** Draw text with explicit letter-spacing (canvas has no portable tracking). */
  function tracked(ctx, text, x, y, spacing, align = 'left') {
    const chars = [...text];
    const widths = chars.map((ch) => ctx.measureText(ch).width);
    const total = widths.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);
    let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
    ctx.textAlign = 'left';
    chars.forEach((ch, i) => {
      ctx.fillText(ch, cx, y);
      cx += widths[i] + spacing;
    });
    return total;
  }

  /**
   * A line of copy that reveals word by word (fade + rise) from t0 and fades
   * out as a whole ending at t1.
   */
  function words(ctx, text, x, y, o) {
    const { t, t0, t1, font, color = CREAM, align = 'center', stagger = 0.09, rise = 26, shadow = 0 } = o;
    if (t < t0 || t > t1) return;
    ctx.save();
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    if (shadow) {
      ctx.shadowColor = `rgba(8, 10, 24, ${shadow})`;
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 2;
    }
    const parts = text.split(' ');
    const space = ctx.measureText(' ').width;
    const widths = parts.map((p) => ctx.measureText(p).width);
    const total = widths.reduce((a, b) => a + b, 0) + space * (parts.length - 1);
    let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
    const out = 1 - ease.in(prog(t, t1 - 0.6, 0.6));
    parts.forEach((p, i) => {
      const k = ease.out(prog(t, t0 + i * stagger, 0.8));
      if (k > 0) {
        ctx.globalAlpha = k * out;
        ctx.fillText(p, cx, y + (1 - k) * rise);
      }
      cx += widths[i] + space;
    });
    ctx.restore();
  }

  /* =========================================================================
     Terrain: midpoint-displacement ridgelines
     ========================================================================= */

  /**
   * Build a ridge profile. `spires` adds sharp granite towers on top of the
   * fractal base (the skyline is the tallest tower at each x, with ridged-noise
   * rock detail scaled by `jag`); `shape(x)` adds a hand-tuned offset (used
   * where the hiker walks).
   */
  function makeRidge(seed, { width, step = 8, base, amp, rough = 0.55, spires = [], jag = 0, shape = null }) {
    const r = rng(seed);
    let n = 2;
    while (n * step < width) n *= 2;
    n += 1;
    const v = new Float32Array(n);
    v[0] = r() * 2 - 1;
    v[n - 1] = r() * 2 - 1;
    let d = 1;
    for (let size = n - 1; size > 1; size >>= 1) {
      const half = size >> 1;
      for (let i = half; i < n; i += size) v[i] = (v[i - half] + v[i + half]) / 2 + (r() * 2 - 1) * d;
      d *= rough;
    }
    let max = 0;
    for (let i = 0; i < n; i++) max = Math.max(max, Math.abs(v[i]));
    const ys = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = i * step;
      let y = base - (v[i] / max) * amp;
      let tower = 0;
      for (const s of spires) {
        const k = 1 - Math.abs(x - s.x) / s.w;
        if (k > 0) tower = Math.max(tower, s.h * Math.pow(k, s.p || 1));
      }
      if (tower > 0) {
        const env = tower / 400;
        y -= tower + jag * env * (Math.abs(noise(x / 11 + seed)) * 1.5 + noise(x / 4.3 + seed) * 0.45);
      }
      if (shape) y += shape(x);
      ys[i] = y;
    }
    return {
      step,
      ys,
      n,
      spires,
      at(x) {
        const f = clamp(x / step, 0, n - 1.001);
        const i = f | 0;
        return lerp(ys[i], ys[i + 1], f - i);
      },
    };
  }

  /** Closed silhouette path for a ridge viewed with horizontal offset `ox`. */
  function ridgePath(ctx, ridge, ox, bottom = H + 20) {
    const i0 = Math.max(0, Math.floor(ox / ridge.step) - 1);
    const i1 = Math.min(ridge.n - 1, Math.ceil((ox + W) / ridge.step) + 1);
    ctx.beginPath();
    ctx.moveTo(i0 * ridge.step - ox, bottom);
    for (let i = i0; i <= i1; i++) ctx.lineTo(i * ridge.step - ox, ridge.ys[i]);
    ctx.lineTo(i1 * ridge.step - ox, bottom);
    ctx.closePath();
  }

  /** Just the skyline edge (for rim light strokes). */
  function ridgeEdge(ctx, ridge, ox) {
    const i0 = Math.max(0, Math.floor(ox / ridge.step) - 1);
    const i1 = Math.min(ridge.n - 1, Math.ceil((ox + W) / ridge.step) + 1);
    ctx.beginPath();
    ctx.moveTo(i0 * ridge.step - ox, ridge.ys[i0]);
    for (let i = i0 + 1; i <= i1; i++) ctx.lineTo(i * ridge.step - ox, ridge.ys[i]);
  }

  function fillRidge(ctx, ridge, ox, top, bottom, topY = 300, botY = H) {
    ridgePath(ctx, ridge, ox);
    const g = ctx.createLinearGradient(0, topY, 0, botY);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    ctx.fillStyle = g;
    ctx.fill();
  }

  function makeStars(seed, n, maxY) {
    const r = rng(seed);
    return Array.from({ length: n }, () => ({
      x: r() * W,
      y: Math.pow(r(), 1.25) * maxY,
      r: 0.5 + Math.pow(r(), 3) * 1.9,
      b: 0.35 + r() * 0.65,
      ph: r() * TAU,
      sp: 0.8 + r() * 3,
    }));
  }

  function drawStars(ctx, stars, t, alpha) {
    if (alpha <= 0.002) return;
    ctx.save();
    ctx.fillStyle = '#fff';
    for (const s of stars) {
      const tw = 0.6 + 0.4 * Math.sin(t * s.sp + s.ph);
      ctx.globalAlpha = alpha * s.b * tw;
      if (s.r < 1.3) {
        ctx.fillRect(s.x - s.r, s.y - s.r, s.r * 2, s.r * 2);
      } else {
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function makeParticles(seed, n, f) {
    const r = rng(seed);
    return Array.from({ length: n }, (_, i) => f(r, i));
  }

  /* =========================================================================
     The pack — one illustration reused for the hero shot and the night camp.
     Local coordinates: centred on the body, ~360 × 560 units.
     ========================================================================= */

  const PACK = {
    body: '#c4562f',
    lid: '#a8441f',
    pocket: '#b44c27',
    strap: '#2a2927',
    buckle: '#141414',
    zip: '#1d1c1b',
    mesh: '#3b3a37',
    patch: '#e2cda6',
    patchInk: '#5b3a22',
  };

  function packBodyPath(ctx) {
    ctx.beginPath();
    ctx.moveTo(-90, -245);
    ctx.lineTo(90, -245);
    ctx.quadraticCurveTo(155, -245, 160, -180);
    ctx.lineTo(180, 190);
    ctx.quadraticCurveTo(184, 252, 120, 255);
    ctx.lineTo(-120, 255);
    ctx.quadraticCurveTo(-184, 252, -180, 190);
    ctx.lineTo(-160, -180);
    ctx.quadraticCurveTo(-155, -245, -90, -245);
    ctx.closePath();
  }

  function packLidPath(ctx) {
    ctx.beginPath();
    ctx.moveTo(-100, -262);
    ctx.lineTo(100, -262);
    ctx.quadraticCurveTo(172, -262, 172, -192);
    ctx.lineTo(174, -140);
    ctx.quadraticCurveTo(174, -106, 140, -103);
    ctx.quadraticCurveTo(0, -86, -140, -103);
    ctx.quadraticCurveTo(-174, -106, -174, -140);
    ctx.lineTo(-172, -192);
    ctx.quadraticCurveTo(-172, -262, -100, -262);
    ctx.closePath();
  }

  function packPocketPath(ctx) {
    ctx.beginPath();
    ctx.moveTo(-128, 30);
    ctx.quadraticCurveTo(0, 6, 128, 30);
    ctx.lineTo(148, 205);
    ctx.quadraticCurveTo(152, 238, 115, 240);
    ctx.lineTo(-115, 240);
    ctx.quadraticCurveTo(-152, 238, -148, 205);
    ctx.closePath();
  }

  function packMeshPath(ctx) {
    ctx.beginPath();
    ctx.moveTo(-170, 10);
    ctx.bezierCurveTo(-214, 22, -222, 150, -180, 172);
    ctx.lineTo(-176, 172);
    ctx.lineTo(-168, 10);
    ctx.closePath();
  }

  /** Fill a part, then shade it with a left-lit/right-shadow gradient for volume. */
  function packPart(ctx, path, color, lightL, lightR, stitch, stitchCenter) {
    path(ctx);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.save();
    path(ctx);
    ctx.clip();
    const g = ctx.createLinearGradient(-210, 0, 210, 0);
    g.addColorStop(0, lightL);
    g.addColorStop(0.45, 'rgba(0,0,0,0)');
    g.addColorStop(1, lightR);
    ctx.fillStyle = g;
    ctx.fillRect(-260, -320, 520, 640);
    const v = ctx.createLinearGradient(0, -260, 0, 260);
    v.addColorStop(0, 'rgba(255,255,255,0.05)');
    v.addColorStop(1, 'rgba(0,0,0,0.16)');
    ctx.fillStyle = v;
    ctx.fillRect(-260, -320, 520, 640);
    ctx.restore();
    if (stitch) {
      // Stitching: the same path shrunk a few percent towards its centre.
      ctx.save();
      ctx.translate(stitchCenter[0], stitchCenter[1]);
      ctx.scale(stitchCenter[2], stitchCenter[3]);
      ctx.translate(-stitchCenter[0], -stitchCenter[1]);
      path(ctx);
      ctx.restore();
      ctx.save();
      ctx.setLineDash([9, 7]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = stitch;
      ctx.stroke();
      ctx.restore();
    }
  }

  function zipper(ctx, x0, y0, cx, cy, x1, y1, pullX, pullY, c) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.strokeStyle = c.zip;
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.setLineDash([2, 4]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.stroke();
    ctx.restore();
    // pull tab
    ctx.save();
    ctx.translate(pullX, pullY);
    ctx.rotate(0.12);
    rrect(ctx, -6, -4, 12, 30, 5);
    ctx.fillStyle = c.zip;
    ctx.fill();
    rrect(ctx, -3, 10, 6, 12, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fill();
    ctx.restore();
  }

  /**
   * @param c      colour palette (see PACK)
   * @param light  { l, r } gradient colours for the volume shading
   */
  function drawPack(ctx, c = PACK, light = {}) {
    const lightL = light.l || 'rgba(255,255,255,0.16)';
    const lightR = light.r || 'rgba(0,0,0,0.24)';
    const stitch = light.stitch || 'rgba(255,230,210,0.5)';
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Shoulder straps peeking out behind the body
    ctx.strokeStyle = c.strap;
    ctx.lineWidth = 36;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 118, -205);
      ctx.bezierCurveTo(s * 192, -150, s * 198, 20, s * 166, 150);
      ctx.stroke();
    }
    // Haul loop
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(-34, -250);
    ctx.bezierCurveTo(-30, -300, 30, -300, 34, -250);
    ctx.stroke();

    // Mesh bottle pocket
    packMeshPath(ctx);
    ctx.fillStyle = c.mesh;
    ctx.fill();
    ctx.save();
    packMeshPath(ctx);
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1.5;
    for (let k = -260; k < 260; k += 9) {
      ctx.beginPath();
      ctx.moveTo(-240, k);
      ctx.lineTo(-140, k + 100);
      ctx.moveTo(-240, k + 100);
      ctx.lineTo(-140, k);
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = c.strap;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-170, 12);
    ctx.quadraticCurveTo(-200, 14, -210, 40);
    ctx.stroke();

    // Body
    packPart(ctx, packBodyPath, c.body, lightL, lightR, stitch, [0, 5, 0.94, 0.965]);

    // Daisy chain
    ctx.fillStyle = c.strap;
    for (let i = 0; i < 3; i++) {
      rrect(ctx, -15, -78 + i * 26, 30, 15, 4);
      ctx.fill();
    }

    // Front pocket
    packPart(ctx, packPocketPath, c.pocket, lightL, lightR, stitch, [0, 125, 0.92, 0.9]);
    zipper(ctx, -118, 46, 0, 24, 118, 46, 104, 46, c);

    // Compression straps + buckles
    for (const s of [-1, 1]) {
      ctx.fillStyle = c.strap;
      ctx.fillRect(s * 82 - 11, -110, 22, 362);
      rrect(ctx, s * 82 - 20, -66, 40, 28, 6);
      ctx.fillStyle = c.buckle;
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(s * 82 - 12, -56, 24, 3);
      ctx.fillRect(s * 82 - 12, -48, 24, 3);
    }

    // Lid
    packPart(ctx, packLidPath, c.lid, lightL, lightR, stitch, [0, -175, 0.93, 0.86]);
    zipper(ctx, -140, -134, 0, -116, 140, -134, 124, -134, c);

    // Patch: a small sun-over-horizon mark
    rrect(ctx, -50, -224, 100, 50, 8);
    ctx.fillStyle = c.patch;
    ctx.fill();
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = c.patchInk;
    ctx.globalAlpha = 0.5;
    rrect(ctx, -44, -218, 88, 38, 5);
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(-40, -226, 80, 34);
    ctx.clip();
    ctx.beginPath();
    ctx.arc(0, -192, 12, 0, TAU);
    ctx.fillStyle = c.patchInk;
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = c.patchInk;
    ctx.fillRect(-28, -191, 56, 3);

    ctx.restore();
  }

  /* =========================================================================
     Scene 1 — Dawn ridge
     ========================================================================= */

  const Land = (() => {
    const far = makeRidge(11, { width: 2400, base: 640, amp: 110, rough: 0.6 });
    const spires = makeRidge(23, {
      width: 2600,
      step: 5,
      base: 780,
      amp: 50,
      rough: 0.7,
      jag: 34,
      spires: [
        { x: 430, h: 190, w: 170, p: 1.3 },
        { x: 640, h: 290, w: 82 },
        { x: 735, h: 420, w: 94 },
        { x: 800, h: 352, w: 52 },
        { x: 862, h: 384, w: 70 },
        { x: 930, h: 296, w: 60 },
        { x: 1010, h: 226, w: 92 },
        { x: 1420, h: 205, w: 140, p: 1.2 },
        { x: 1640, h: 300, w: 84 },
        { x: 1702, h: 342, w: 74 },
        { x: 1772, h: 262, w: 58 },
        { x: 2100, h: 220, w: 180, p: 1.2 },
        { x: 2350, h: 160, w: 150, p: 1.2 },
      ],
    });
    const mid = makeRidge(5, { width: 3000, base: 850, amp: 75, rough: 0.5 });
    const near = makeRidge(3, {
      width: 3400,
      base: 900,
      amp: 14,
      rough: 0.45,
      shape: (x) => -34 * Math.sin((x - 500) / 520) - 14 * Math.sin(x / 170 + 1.3),
    });

    const stars = makeStars(101, 260, 720);
    const snow = makeParticles(202, 150, (r) => ({
      x: r() * (W + 80),
      y: r() * (H + 80),
      vx: 60 + r() * 140,
      vy: 25 + r() * 50,
      s: 0.8 + r() * 2.2,
      a: 0.3 + r() * 0.6,
      ph: r() * TAU,
    }));

    const SKY = [
      { top: hex('#070b1f'), mid: hex('#1c2550'), low: hex('#3b3a6e') }, // pre-dawn
      { top: hex('#1a2a5a'), mid: hex('#7a5b8f'), low: hex('#f29a6a') }, // first light
      { top: hex('#3d6ea3'), mid: hex('#d9a888'), low: hex('#ffd59e') }, // golden hour
    ];
    function sky(d) {
      const s = d * (SKY.length - 1);
      const i = Math.min(SKY.length - 2, Math.floor(s));
      const f = s - i;
      const a = SKY[i];
      const b = SKY[i + 1];
      return { top: mix(a.top, b.top, f), mid: mix(a.mid, b.mid, f), low: mix(a.low, b.low, f) };
    }

    const dawn = (t) => ease.inOut(prog(t, 0, 11));
    const camX = (t) => 900 * ease.inOut(prog(t, 4.2, 7.8));
    const zoom = (t) => 1 + 0.06 * ease.inOut(prog(t, 0, 12.6));
    const hikerWorldX = (t) => 760 + 92 * t;
    const LEAN = 0.14;

    function hiker(t) {
      const wx = hikerWorldX(t);
      return { x: wx - camX(t), y: near.at(wx) + 3, phase: wx / 34 };
    }

    /** Where the hiker's pack is on screen — the centre of the iris transition. */
    function packPoint(t) {
      const h = hiker(t);
      const bob = (1 - Math.abs(Math.cos(h.phase))) * 5;
      const hipY = h.y - 74 + bob;
      const mx = h.x + Math.sin(LEAN) * 25;
      const my = hipY - Math.cos(LEAN) * 25;
      const px = mx + Math.cos(LEAN) * -19 - Math.sin(LEAN) * -9;
      const py = my + Math.sin(LEAN) * -19 + Math.cos(LEAN) * -9;
      const z = zoom(t);
      return { x: W / 2 + (px - W / 2) * z, y: H / 2 + (py - H / 2) * z };
    }

    function drawHiker(ctx, x, y, phase, fill, packFill) {
      const bob = (1 - Math.abs(Math.cos(phase))) * 5;
      const hipX = x;
      const hipY = y - 74 + bob;
      const shX = hipX + Math.sin(LEAN) * 50;
      const shY = hipY - Math.cos(LEAN) * 50;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = fill;
      ctx.fillStyle = fill;

      const arm = (off) => {
        const s = Math.sin(phase + off);
        const a = -0.5 * s;
        const ex = shX + Math.sin(a) * 26;
        const ey = shY + Math.cos(a) * 26;
        const b = a + 0.55;
        const hx = ex + Math.sin(b) * 23;
        const hy = ey + Math.cos(b) * 23;
        ctx.lineWidth = 9;
        ctx.beginPath();
        ctx.moveTo(shX, shY);
        ctx.lineTo(ex, ey);
        ctx.lineTo(hx, hy);
        ctx.stroke();
        // trekking pole
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(hx - 3, hy - 8);
        ctx.lineTo(hx + 14 + 16 * s, y + 2);
        ctx.stroke();
      };
      const leg = (off) => {
        const s = Math.sin(phase + off);
        const c = Math.cos(phase + off);
        const a = 0.36 * s;
        const bend = 0.08 + 0.75 * Math.max(0, c);
        const kx = hipX + Math.sin(a) * 37;
        const ky = hipY + Math.cos(a) * 37;
        const b = a - bend;
        const fx = kx + Math.sin(b) * 37;
        const fy = ky + Math.cos(b) * 37;
        ctx.lineWidth = 11;
        ctx.beginPath();
        ctx.moveTo(hipX, hipY);
        ctx.lineTo(kx, ky);
        ctx.lineTo(fx, fy);
        ctx.stroke();
        ctx.lineWidth = 9;
        ctx.beginPath();
        ctx.moveTo(fx - 3, fy);
        ctx.lineTo(fx + 10, fy + 1);
        ctx.stroke();
      };

      arm(Math.PI);
      leg(Math.PI);

      // Pack (behind the torso)
      ctx.save();
      ctx.translate((hipX + shX) / 2, (hipY + shY) / 2);
      ctx.rotate(LEAN);
      rrect(ctx, -35, -42, 31, 64, 9);
      ctx.fillStyle = packFill;
      ctx.fill();
      rrect(ctx, -37, -46, 34, 18, 7);
      ctx.fill();
      ctx.restore();

      leg(0);
      // torso
      ctx.lineWidth = 19;
      ctx.beginPath();
      ctx.moveTo(hipX, hipY);
      ctx.lineTo(shX, shY);
      ctx.stroke();
      // head
      ctx.beginPath();
      ctx.arc(shX + Math.sin(LEAN) * 15 + 3, shY - 16, 10.5, 0, TAU);
      ctx.fill();
      arm(0);
      ctx.restore();
    }

    function mist(ctx, y, h, color, a) {
      const g = ctx.createLinearGradient(0, y - h / 2, 0, y + h / 2);
      g.addColorStop(0, rgba(color, 0));
      g.addColorStop(0.5, rgba(color, a));
      g.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, y - h / 2, W, h);
    }

    function puffs(ctx, t, y, ox, color, a, seed) {
      const r = rng(seed);
      for (let k = 0; k < 7; k++) {
        const span = W + 900;
        const x0 = r() * span;
        const x = ((((x0 + t * (10 + r() * 16) - ox) % span) + span) % span) - 450;
        glow(ctx, x, y + (r() - 0.5) * 50, 110, color, a * (0.5 + r() * 0.5), 3.6, 0.8);
      }
    }

    function draw(ctx, t) {
      const d = dawn(t);
      const pal = sky(d);
      const cx = camX(t);
      const z = zoom(t);

      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.scale(z, z);
      ctx.translate(-W / 2, -H / 2);

      // Sky
      const g = ctx.createLinearGradient(0, -40, 0, 880);
      g.addColorStop(0, rgba(pal.top));
      g.addColorStop(0.55, rgba(pal.mid));
      g.addColorStop(1, rgba(pal.low));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      drawStars(ctx, stars, t, clamp(1 - d * 1.9));

      // Sun, glow and rays (all behind the mountains)
      const sunX = 1240 - cx * 0.05;
      const sunY = lerp(930, 470, ease.out(prog(t, 0.5, 10.5)));
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      glow(ctx, sunX, sunY, 1000, [255, 196, 140], 0.2 + 0.4 * d);
      glow(ctx, sunX, sunY, 300, [255, 226, 180], 0.25 + 0.5 * d);
      if (d > 0.25) {
        ctx.save();
        ctx.translate(sunX, sunY);
        ctx.rotate(t * 0.02);
        ctx.beginPath();
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * TAU + Math.sin(i * 7.3) * 0.14;
          const w = 0.012 + 0.024 * (0.5 + 0.5 * Math.sin(i * 3.1));
          ctx.moveTo(0, 0);
          ctx.arc(0, 0, 1500, a - w, a + w);
          ctx.closePath();
        }
        const rg = ctx.createRadialGradient(0, 0, 40, 0, 0, 1000);
        const ra = 0.075 * prog(d, 0.25, 0.5);
        rg.addColorStop(0, `rgba(255,228,186,${ra})`);
        rg.addColorStop(0.5, `rgba(255,228,186,${ra * 0.35})`);
        rg.addColorStop(1, 'rgba(255,228,186,0)');
        ctx.fillStyle = rg;
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
      ctx.beginPath();
      ctx.arc(sunX, sunY, 46, 0, TAU);
      ctx.fillStyle = rgba(mix([255, 190, 140], [255, 246, 226], d));
      ctx.fill();

      // Birds
      if (t > 2 && t < 11) {
        ctx.save();
        ctx.strokeStyle = rgba(mix([20, 22, 45], [60, 40, 50], d), 0.75);
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        for (let i = 0; i < 5; i++) {
          const bx = -60 + (t - 2) * 150 + i * 46 - (i % 2) * 20;
          const by = 360 + i * 17 + Math.sin(t * 1.2 + i) * 7 - (t - 2) * 6;
          const wing = Math.sin(t * 9 + i * 1.7) * 8;
          ctx.beginPath();
          ctx.moveTo(bx - 12, by - wing * 0.6);
          ctx.quadraticCurveTo(bx - 5, by - 3, bx, by + 2);
          ctx.quadraticCurveTo(bx + 5, by - 3, bx + 12, by - wing * 0.6);
          ctx.stroke();
        }
        ctx.restore();
      }

      const haze = (base, amt) => mix(hex(base), pal.low, amt);
      const rimCol = mix(pal.low, [255, 240, 214], 0.55);
      const rimA = 0.12 + 0.6 * d;
      const rim = rgba(rimCol, rimA);
      // Rim light that is strongest on edges near the sun and fades away from it.
      const rimFalloff = (strength) => {
        const g = ctx.createLinearGradient(sunX - 1100, 0, sunX + 1100, 0);
        g.addColorStop(0, rgba(rimCol, rimA * strength * 0.12));
        g.addColorStop(0.5, rgba(rimCol, rimA * strength));
        g.addColorStop(1, rgba(rimCol, rimA * strength * 0.12));
        return g;
      };

      // Far range
      let ox = cx * 0.15;
      fillRidge(ctx, far, ox, rgba(haze('#56679a', 0.5)), rgba(haze('#3a4672', 0.42)), 480, 760);
      puffs(ctx, t, 690, ox, pal.low, 0.18 + 0.12 * d, 5);

      // Granite spires + snow
      ox = cx * 0.3;
      fillRidge(ctx, spires, ox, rgba(haze('#323c5e', 0.3)), rgba(haze('#1c2238', 0.18)), 330, 820);
      ctx.save();
      ridgePath(ctx, spires, ox);
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(-20, -20);
      for (let x = -20; x <= W + 20; x += 12) {
        ctx.lineTo(x, 545 + noise((x + ox) / 55) * 40 + noise((x + ox) / 14) * 12);
      }
      ctx.lineTo(W + 20, -20);
      ctx.closePath();
      const snowCol = mix(mix([238, 240, 250], pal.low, 0.3), [44, 48, 86], (1 - d) * 0.6);
      const sg = ctx.createLinearGradient(0, 330, 0, 600);
      sg.addColorStop(0, rgba(mix(snowCol, [255, 250, 240], 0.35 * d)));
      sg.addColorStop(1, rgba(mix(snowCol, [70, 74, 110], 0.3)));
      ctx.fillStyle = sg;
      ctx.fill();
      // Shadowed face of each tower: the side facing away from the sun.
      ctx.fillStyle = `rgba(14,16,38,${0.22 + 0.12 * d})`;
      for (const s of spires.spires) {
        if (s.h < 200) continue;
        const px = s.x - ox;
        const py = spires.at(s.x);
        const dir = px < sunX ? -1 : 1;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + dir * s.w * 1.1, 900);
        ctx.lineTo(px - dir * s.w * 0.14, 900);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      ridgeEdge(ctx, spires, ox);
      ctx.strokeStyle = rimFalloff(1);
      ctx.lineWidth = 2;
      ctx.stroke();

      mist(ctx, 790, 190, pal.low, 0.3 + 0.15 * d);
      puffs(ctx, t, 790, cx * 0.45, mix(pal.low, [255, 255, 255], 0.3), 0.18 + 0.1 * d, 9);

      // Mid hills
      ox = cx * 0.6;
      fillRidge(ctx, mid, ox, rgba(haze('#222a46', 0.2)), rgba(haze('#12172a', 0.08)), 760, 980);
      ridgeEdge(ctx, mid, ox);
      ctx.strokeStyle = rimFalloff(0.7);
      ctx.lineWidth = 1.5;
      ctx.stroke();

      mist(ctx, 875, 150, mix(pal.low, [255, 255, 255], 0.2), 0.22 + 0.12 * d);

      // Foreground ridge + hiker
      ox = cx;
      fillRidge(ctx, near, ox, rgba(mix([14, 16, 28], pal.low, 0.05)), '#07080e', 820, 1080);
      ridgeEdge(ctx, near, ox);
      ctx.strokeStyle = rimFalloff(0.9);
      ctx.lineWidth = 2;
      ctx.stroke();

      const h = hiker(t);
      const side = Math.sign(sunX - h.x) || 1;
      const packTint = rgba(mix([18, 16, 24], hex(RUST), 0.3 + 0.25 * d));
      ctx.save();
      ctx.translate(side * 2.4, -1.4);
      drawHiker(ctx, h.x, h.y, h.phase, rim, rim);
      ctx.restore();
      drawHiker(ctx, h.x, h.y, h.phase, '#0b0c14', packTint);

      // Wind-blown spindrift
      const sa = ease.out(prog(t, 4.5, 2));
      if (sa > 0) {
        ctx.save();
        ctx.fillStyle = rgba(mix([255, 255, 255], pal.low, 0.3));
        for (const p of snow) {
          const x = ((p.x + t * p.vx) % (W + 80)) - 40;
          const y = ((p.y + t * p.vy + Math.sin(t * 1.7 + p.ph) * 12) % (H + 80)) - 40;
          ctx.globalAlpha = sa * p.a * 0.7;
          ctx.fillRect(x, y, p.s, p.s);
        }
        ctx.restore();
      }

      ctx.restore(); // end camera

      // Copy (screen space)
      words(ctx, "Some places don't come to you.", W / 2, 205, {
        t, t0: 1.0, t1: 5.4, font: `300 80px ${SERIF}`, shadow: 0.45,
      });
      words(ctx, 'So you go to them.', W / 2, 205, {
        t, t0: 6.1, t1: 11.2, font: `italic 300 80px ${SERIF}`, shadow: 0.35,
      });
    }

    return { draw, packPoint };
  })();

  /* =========================================================================
     Scene 2 — The hero pack on a topographic map
     ========================================================================= */

  /**
   * Topographic contour lines: marching squares over a hills-plus-noise height
   * field, traced once into two Path2Ds (regular + every 5th "index" contour).
   * Each frame only strokes them with a slow drift.
   */
  const TOPO = (() => {
    const CELL = 12;
    const PAD = 160;
    const cols = Math.ceil((W + PAD * 2) / CELL);
    const rows = Math.ceil((H + PAD * 2) / CELL);
    const hash = (i, j) => {
      let h = (i * 374761393 + j * 668265263) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };
    const noise2 = (x, y) => {
      const i = Math.floor(x);
      const j = Math.floor(y);
      const fx = x - i;
      const fy = y - j;
      const u = fx * fx * (3 - 2 * fx);
      const v = fy * fy * (3 - 2 * fy);
      return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
    };
    const hills = [
      [1560, 240, 330, 1], [250, 950, 300, 0.9], [980, 600, 560, 0.35],
      [1760, 1000, 260, 0.6], [520, 170, 230, 0.55],
    ];
    const field = (x, y) => {
      let f = 0;
      for (const [cx, cy, s, a] of hills) f += a * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * s * s));
      return f + 0.24 * noise2(x / 260, y / 260) + 0.08 * noise2(x / 90 + 7, y / 90 + 3);
    };

    const v = new Float32Array((cols + 1) * (rows + 1));
    let lo = Infinity;
    let hi = -Infinity;
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const f = field(c * CELL - PAD, r * CELL - PAD);
        v[r * (cols + 1) + c] = f;
        lo = Math.min(lo, f);
        hi = Math.max(hi, f);
      }
    }

    const minor = new Path2D();
    const major = new Path2D();
    const STEP = 0.045;
    let n = 0;
    for (let L = Math.ceil(lo / STEP) * STEP; L < hi; L += STEP, n++) {
      const path = n % 5 === 0 ? major : minor;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const a = v[r * (cols + 1) + c];            // top-left
          const b = v[r * (cols + 1) + c + 1];        // top-right
          const cc = v[(r + 1) * (cols + 1) + c + 1]; // bottom-right
          const d = v[(r + 1) * (cols + 1) + c];      // bottom-left
          const code = (a > L) * 8 + (b > L) * 4 + (cc > L) * 2 + (d > L);
          if (code === 0 || code === 15) continue;
          const x0 = c * CELL - PAD;
          const y0 = r * CELL - PAD;
          const T = [x0 + (CELL * (L - a)) / (b - a), y0];
          const R = [x0 + CELL, y0 + (CELL * (L - b)) / (cc - b)];
          const B = [x0 + (CELL * (L - d)) / (cc - d), y0 + CELL];
          const Lf = [x0, y0 + (CELL * (L - a)) / (d - a)];
          const seg = (p, q) => {
            path.moveTo(p[0], p[1]);
            path.lineTo(q[0], q[1]);
          };
          const centre = (a + b + cc + d) / 4 > L;
          switch (code) {
            case 1: case 14: seg(Lf, B); break;
            case 2: case 13: seg(B, R); break;
            case 3: case 12: seg(Lf, R); break;
            case 4: case 11: seg(T, R); break;
            case 6: case 9: seg(T, B); break;
            case 7: case 8: seg(T, Lf); break;
            case 5:
              if (centre) { seg(T, Lf); seg(B, R); } else { seg(T, R); seg(Lf, B); }
              break;
            case 10:
              if (centre) { seg(T, R); seg(Lf, B); } else { seg(T, Lf); seg(B, R); }
              break;
          }
        }
      }
    }
    return { minor, major };
  })();

  function drawTopo(ctx, t, color, alpha) {
    ctx.save();
    ctx.translate(-(t - 11) * 4, -(t - 11) * 2);
    ctx.strokeStyle = color;
    ctx.lineJoin = 'round';
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 1.2;
    ctx.stroke(TOPO.minor);
    ctx.globalAlpha = Math.min(1, alpha * 1.8);
    ctx.lineWidth = 2.2;
    ctx.stroke(TOPO.major);
    ctx.restore();
  }

  const Hero = (() => {
    const T0 = 11.7;
    const PX = 1010;
    const PY = 555;
    const CALLOUTS = [
      { at: 1.5, ax: 112, ay: -168, ly: 330, title: 'WEATHER-READY LID', sub: 'Sheds rain, snow and spindrift.' },
      { at: 2.5, ax: 168, ay: 60, ly: 560, title: 'RECYCLED RIPSTOP', sub: 'Tough fabric, lighter footprint.' },
      { at: 3.5, ax: 82, ay: 196, ly: 790, title: 'BUILT TO BE REPAIRED', sub: 'Every seam, strap and buckle.' },
    ];
    const LX = 1340;

    function transform(t) {
      const lt = t - T0;
      const s = lerp(1.14, 1, ease.out(prog(lt, 0, 1.6)));
      return {
        x: PX,
        y: PY + Math.sin(lt * 1.5) * 6,
        s,
        rot: Math.sin(lt * 1.05) * 0.012,
      };
    }

    function callout(ctx, t, c, tr) {
      const lt = t - T0;
      if (lt < c.at) return;
      const cos = Math.cos(tr.rot);
      const sin = Math.sin(tr.rot);
      const ax = tr.x + (c.ax * cos - c.ay * sin) * tr.s;
      const ay = tr.y + (c.ax * sin + c.ay * cos) * tr.s;
      const ink = '#1f2622';

      // anchor dot with a pulse ring
      const dp = ease.outBack(prog(lt, c.at, 0.45));
      const pulse = (lt - c.at) % 1.8 / 1.8;
      ctx.save();
      ctx.beginPath();
      ctx.arc(ax, ay, 18 * pulse + 6, 0, TAU);
      ctx.strokeStyle = `rgba(244,236,223,${0.8 * (1 - pulse)})`;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ax, ay, 8 * dp, 0, TAU);
      ctx.fillStyle = CREAM;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ax, ay, 4 * dp, 0, TAU);
      ctx.fillStyle = ink;
      ctx.fill();

      // leader line: anchor → elbow → label
      const ex = LX - 56;
      const pts = [[ax, ay], [ex, c.ly], [LX - 16, c.ly]];
      const segs = [Math.hypot(ex - ax, c.ly - ay), LX - 16 - ex];
      const total = segs[0] + segs[1];
      let len = total * ease.inOut(prog(lt, c.at + 0.15, 0.6));
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      for (let i = 0; i < 2 && len > 0; i++) {
        const k = Math.min(1, len / segs[i]);
        ctx.lineTo(lerp(pts[i][0], pts[i + 1][0], k), lerp(pts[i][1], pts[i + 1][1], k));
        len -= segs[i];
      }
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2;
      ctx.stroke();

      // label
      const la = ease.out(prog(lt, c.at + 0.55, 0.6));
      ctx.globalAlpha = la;
      ctx.fillStyle = ink;
      ctx.font = `600 34px ${COND}`;
      tracked(ctx, c.title, LX + (1 - la) * 16, c.ly - 10, 3.5);
      ctx.fillStyle = '#5d5144';
      ctx.font = `italic 300 27px ${SERIF}`;
      ctx.fillText(c.sub, LX + (1 - la) * 16, c.ly + 30);
      ctx.restore();
    }

    function draw(ctx, t) {
      const lt = t - T0;

      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#efe5d3');
      bg.addColorStop(1, '#e3d4ba');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
      drawTopo(ctx, t, '#8a6a42', 0.16);

      const tr = transform(t);

      // ground shadow
      glow(ctx, tr.x, PY + 290, 230, [70, 45, 20], 0.38 - Math.sin(lt * 1.5) * 0.03, 1, 0.16);

      ctx.save();
      ctx.translate(tr.x, tr.y);
      ctx.rotate(tr.rot);
      ctx.scale(tr.s, tr.s);
      drawPack(ctx);
      ctx.restore();

      for (const c of CALLOUTS) callout(ctx, t, c, tr);

      // headline
      const ka = ease.out(prog(lt, 0.6, 0.7));
      ctx.save();
      ctx.globalAlpha = ka;
      ctx.fillStyle = RUST;
      ctx.font = `600 30px ${COND}`;
      tracked(ctx, 'BACKPACKS', 140, 335 + (1 - ka) * 10, 9);
      ctx.restore();
      const hl = { t, t1: 19.2, font: `400 104px ${SERIF}`, color: '#1f2622', align: 'left', stagger: 0.07 };
      words(ctx, 'Built for', 134, 450, { ...hl, t0: T0 + 0.8 });
      words(ctx, 'the long', 134, 560, { ...hl, t0: T0 + 1.05 });
      words(ctx, 'way around.', 134, 670, { ...hl, t0: T0 + 1.3, font: `italic 400 104px ${SERIF}` });
    }

    return { draw };
  })();

  /* =========================================================================
     Scene 3 — Night camp
     ========================================================================= */

  const Night = (() => {
    const T0 = 18.2;
    const stars = makeStars(303, 420, 820);
    const farR = makeRidge(41, {
      width: 2200, base: 720, amp: 120, rough: 0.6,
      spires: [{ x: 1330, h: 210, w: 170 }, { x: 1520, h: 150, w: 120 }, { x: 420, h: 120, w: 200 }],
    });
    const nearR = makeRidge(42, { width: 2200, base: 830, amp: 60, rough: 0.5 });
    const ground = makeRidge(43, { width: 2200, base: 910, amp: 16, rough: 0.4 });
    const sparks = makeParticles(404, 46, (r) => ({ o: r(), dx: (r() - 0.5) * 50, w: r() * 10, s: 1 + r() * 2.2 }));
    const tongues = [
      { dx: -30, w: 48, h: 120, s: 1.3 },
      { dx: 0, w: 66, h: 190, s: 1.0 },
      { dx: 30, w: 46, h: 136, s: 1.6 },
      { dx: -12, w: 34, h: 150, s: 2.1 },
      { dx: 16, w: 30, h: 112, s: 2.6 },
    ];
    let milkyWay = null;

    function buildMilkyWay() {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d');
      const r = rng(99);
      const ax = 120, ay = 1000, bx = 1780, by = -140;
      const dx = bx - ax, dy = by - ay;
      const len = Math.hypot(dx, dy);
      const nx = -dy / len, ny = dx / len;
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 40; i++) {
        const u = (i + r()) / 40;
        const off = gauss(r) * 40;
        const x = ax + dx * u + nx * off;
        const y = ay + dy * u + ny * off;
        const rad = 90 + r() * 170;
        const col = r() < 0.5 ? [140, 150, 220] : [200, 160, 210];
        const rg = g.createRadialGradient(x, y, 0, x, y, rad);
        rg.addColorStop(0, rgba(col, 0.075));
        rg.addColorStop(1, rgba(col, 0));
        g.fillStyle = rg;
        g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      }
      for (let i = 0; i < 3200; i++) {
        const u = r();
        const off = gauss(r) * 62 * (0.5 + 0.8 * Math.sin(u * Math.PI));
        const x = ax + dx * u + nx * off;
        const y = ay + dy * u + ny * off;
        const s = r() < 0.92 ? 1 : 1.8;
        g.fillStyle = `rgba(235,235,255,${0.08 + r() * 0.42})`;
        g.fillRect(x, y, s, s);
      }
      return c;
    }

    function flame(ctx, x, y, w, h, sway) {
      ctx.beginPath();
      ctx.moveTo(x - w / 2, y);
      ctx.bezierCurveTo(x - w / 2, y - h * 0.45, x + sway * 0.5 - w * 0.18, y - h * 0.72, x + sway, y - h);
      ctx.bezierCurveTo(x + sway * 0.5 + w * 0.18, y - h * 0.72, x + w / 2, y - h * 0.45, x + w / 2, y);
      ctx.quadraticCurveTo(x, y + w * 0.25, x - w / 2, y);
      ctx.closePath();
    }

    function draw(ctx, t) {
      const lt = t - T0;
      const flick = 0.82 + 0.18 * noise(t * 4.3) + 0.06 * Math.sin(t * 23);
      const z = 1 + 0.05 * ease.inOut(prog(lt, 0, 7));
      if (!milkyWay) milkyWay = buildMilkyWay();

      ctx.save();
      ctx.translate(1000, 820);
      ctx.scale(z, z);
      ctx.translate(-1000 - lt * 6, -820);

      const sky = ctx.createLinearGradient(0, 0, 0, 860);
      sky.addColorStop(0, '#060a1a');
      sky.addColorStop(0.55, '#141b3a');
      sky.addColorStop(1, '#343663');
      ctx.fillStyle = sky;
      ctx.fillRect(-200, -200, W + 400, H + 400);
      ctx.drawImage(milkyWay, 0, 0);
      drawStars(ctx, stars, t, 1);

      // shooting star
      const sp = prog(lt, 2.9, 0.8);
      if (sp > 0 && sp < 1) {
        const k = ease.out(sp);
        const hx = lerp(1840, 1470, k);
        const hy = lerp(60, 245, k);
        const tx = hx + 260 * (1 - sp * 0.4);
        const ty = hy - 131 * (1 - sp * 0.4);
        const sg = ctx.createLinearGradient(hx, hy, tx, ty);
        const a = Math.sin(sp * Math.PI);
        sg.addColorStop(0, `rgba(255,255,255,${a})`);
        sg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.strokeStyle = sg;
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(hx, hy);
        ctx.lineTo(tx, ty);
        ctx.stroke();
      }

      fillRidge(ctx, farR, 0, '#151a36', '#0e1228', 450, 800);
      ridgeEdge(ctx, farR, 0);
      ctx.strokeStyle = 'rgba(170,180,230,0.22)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      const m = ctx.createLinearGradient(0, 730, 0, 880);
      m.addColorStop(0, 'rgba(70,80,130,0)');
      m.addColorStop(0.5, 'rgba(70,80,130,0.22)');
      m.addColorStop(1, 'rgba(70,80,130,0)');
      ctx.fillStyle = m;
      ctx.fillRect(-200, 730, W + 400, 150);
      fillRidge(ctx, nearR, 0, '#0d1022', '#090b17', 760, 920);
      fillRidge(ctx, ground, 0, '#0a0c14', '#050609', 900, 1080);

      // Firelight on the ground
      const FX = 1030, FY = 925;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      glow(ctx, FX, FY + 10, 560, [255, 130, 55], 0.42 * flick, 1, 0.3);
      glow(ctx, 640, 915, 360, [255, 160, 80], 0.3, 1, 0.22);
      ctx.restore();

      // Tent, glowing from inside
      const tg = 0.88 + 0.12 * noise(t * 1.3 + 40);
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(612, 712);
      ctx.lineTo(772, 700);
      ctx.lineTo(908, 894);
      ctx.lineTo(752, 905);
      ctx.closePath();
      const side = ctx.createLinearGradient(700, 700, 840, 900);
      side.addColorStop(0, rgba([120, 52, 20], tg));
      side.addColorStop(1, rgba([196, 92, 34], tg));
      ctx.fillStyle = side;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(612, 712);
      ctx.lineTo(462, 905);
      ctx.lineTo(752, 905);
      ctx.closePath();
      const front = ctx.createLinearGradient(0, 712, 0, 905);
      front.addColorStop(0, rgba([170, 74, 26], tg));
      front.addColorStop(1, rgba([236, 128, 52], tg));
      ctx.fillStyle = front;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(612, 738);
      ctx.lineTo(556, 905);
      ctx.lineTo(668, 905);
      ctx.closePath();
      const door = ctx.createLinearGradient(0, 738, 0, 905);
      door.addColorStop(0, rgba([255, 196, 120], tg));
      door.addColorStop(1, rgba([255, 232, 170], tg));
      ctx.fillStyle = door;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,200,140,0.28)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(612, 712);
      ctx.lineTo(410, 914);
      ctx.moveTo(772, 700);
      ctx.lineTo(980, 902);
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      glow(ctx, 640, 820, 320, [255, 150, 70], 0.2 * tg);
      ctx.restore();

      // Fire ring, logs, flames, sparks
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      glow(ctx, FX, FY - 70, 300, [255, 140, 50], 0.5 * flick);
      ctx.restore();
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU;
        const sx = FX + Math.cos(a) * 92;
        const sy = FY + 6 + Math.sin(a) * 22;
        ellipse(ctx, sx, sy, 22, 13);
        ctx.fillStyle = '#16171d';
        ctx.fill();
        ellipse(ctx, sx, sy - 4, 15, 6);
        ctx.fillStyle = `rgba(255,140,70,${0.22 * flick})`;
        ctx.fill();
      }
      for (const r of [-0.32, 0.32]) {
        ctx.save();
        ctx.translate(FX, FY - 4);
        ctx.rotate(r);
        rrect(ctx, -78, -11, 156, 22, 10);
        ctx.fillStyle = '#2a1a12';
        ctx.fill();
        ctx.strokeStyle = `rgba(255,120,40,${0.7 * flick})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-60, -10);
        ctx.lineTo(60, -10);
        ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      tongues.forEach((f, i) => {
        const h = f.h * (0.78 + 0.32 * (noise(t * 3 * f.s + i * 10) * 0.5 + 0.5));
        const sway = noise(t * 2.2 * f.s + i * 5) * 24;
        const x = FX + f.dx;
        const y = FY - 6;
        flame(ctx, x, y, f.w, h, sway);
        ctx.fillStyle = 'rgba(255,92,20,0.8)';
        ctx.fill();
        flame(ctx, x, y, f.w * 0.66, h * 0.72, sway * 0.8);
        ctx.fillStyle = 'rgba(255,170,60,0.75)';
        ctx.fill();
        flame(ctx, x, y, f.w * 0.36, h * 0.42, sway * 0.6);
        ctx.fillStyle = 'rgba(255,240,190,0.85)';
        ctx.fill();
      });
      for (const s of sparks) {
        const age = (t * 0.55 + s.o) % 1;
        const x = FX + s.dx * (0.3 + age) + noise(s.w + age * 3) * 50 * age;
        const y = FY - 50 - age * 380;
        ctx.globalAlpha = (1 - age) * 0.9;
        ctx.fillStyle = '#ffc56a';
        ctx.beginPath();
        ctx.arc(x, y, s.s * (1 - age * 0.6), 0, TAU);
        ctx.fill();
      }
      ctx.restore();

      // Foreground: boulder + the pack leaning on it, lit by the fire
      // Faceted boulder: an outline plus two inner facets, each lit by how
      // much it faces the fire (to the left).
      const poly = (pts, fill) => {
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      };
      poly([[1462, 1046], [1474, 968], [1520, 916], [1596, 892], [1668, 900], [1726, 884],
        [1790, 914], [1832, 972], [1848, 1046]], '#14151d');
      poly([[1462, 1046], [1474, 968], [1520, 916], [1560, 960], [1548, 1046]],
        rgba(mix([22, 22, 30], [120, 62, 34], 0.75 * flick)));
      poly([[1520, 916], [1596, 892], [1668, 900], [1640, 940], [1560, 960]],
        rgba(mix([24, 24, 32], [96, 54, 34], 0.5 * flick)));
      poly([[1668, 900], [1726, 884], [1790, 914], [1832, 972], [1700, 958], [1640, 940]], '#191a23');

      glow(ctx, 1470, 1022, 120, [0, 0, 0], 0.6, 1.3, 0.2);
      const nightPack = {};
      for (const k in PACK) nightPack[k] = mixHex(PACK[k], '#120c12', 0.5);
      ctx.save();
      ctx.translate(1470, 1012 - 255 * 0.42);
      ctx.rotate(0.1);
      ctx.scale(0.42, 0.42);
      drawPack(ctx, nightPack, {
        l: `rgba(255,150,70,${0.42 * flick})`,
        r: 'rgba(4,4,14,0.55)',
        stitch: 'rgba(255,200,150,0.3)',
      });
      ctx.restore();

      ctx.restore(); // end camera

      words(ctx, 'Carry what matters.', W / 2, 190, {
        t, t0: T0 + 0.7, t1: 25.2, font: `300 84px ${SERIF}`, shadow: 0.5,
      });
      words(ctx, 'Leave the rest.', W / 2, 300, {
        t, t0: T0 + 1.9, t1: 25.2, font: `italic 300 84px ${SERIF}`, shadow: 0.5,
      });
    }

    return { draw };
  })();

  /* =========================================================================
     Scene 4 — End card
     ========================================================================= */

  const EndCard = (() => {
    const T0 = 24.2;

    function draw(ctx, t) {
      const lt = t - T0;
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#121815');
      bg.addColorStop(1, '#0a0d0c');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
      drawTopo(ctx, t, CREAM, 0.035);

      const cx = W / 2;
      const HY = 372;

      // horizon line + rising sun (bookends the opening shot)
      const hp = ease.inOut(prog(lt, 0.3, 1.0));
      ctx.strokeStyle = CREAM;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      if (hp > 0) {
        ctx.beginPath();
        ctx.moveTo(cx - 130 * hp, HY);
        ctx.lineTo(cx + 130 * hp, HY);
        ctx.stroke();
      }
      const sp = ease.out(prog(lt, 0.8, 1.2));
      if (sp > 0) {
        glow(ctx, cx, HY - 10, 260, [232, 116, 59], 0.16 * sp, 1, 0.55);
        ctx.save();
        ctx.beginPath();
        ctx.rect(cx - 200, HY - 200, 400, 198);
        ctx.clip();
        ctx.beginPath();
        ctx.arc(cx, HY + 36 - 62 * sp, 32, 0, TAU);
        ctx.fillStyle = '#e8743b';
        ctx.fill();
        ctx.restore();
      }

      // wordmark
      const wa = ease.out(prog(lt, 1.0, 1.2));
      if (wa > 0) {
        ctx.save();
        ctx.globalAlpha = wa;
        ctx.fillStyle = CREAM;
        ctx.font = `700 150px ${COND}`;
        ctx.textBaseline = 'alphabetic';
        tracked(ctx, 'PATAGONIA', cx, 548, lerp(70, 26, ease.out(prog(lt, 1.0, 2.2))), 'center');
        ctx.restore();
      }
      const ba = ease.out(prog(lt, 1.7, 0.8));
      if (ba > 0) {
        ctx.save();
        ctx.globalAlpha = ba;
        ctx.fillStyle = '#e8743b';
        ctx.font = `600 36px ${COND}`;
        tracked(ctx, 'BACKPACKS', cx, 620, lerp(30, 19, ba), 'center');
        ctx.restore();
      }

      words(ctx, 'Wear it out. Repair it. Pass it on.', cx, 742, {
        t, t0: T0 + 2.3, t1: 99, font: `italic 300 52px ${SERIF}`, stagger: 0.11,
      });

      // CTA
      const ca = ease.out(prog(lt, 3.6, 0.7));
      if (ca > 0) {
        ctx.save();
        ctx.globalAlpha = ca;
        const y = 850 + (1 - ca) * 14;
        rrect(ctx, cx - 200, y - 38, 400, 76, 38);
        ctx.strokeStyle = 'rgba(244,236,223,0.75)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = CREAM;
        ctx.font = `600 30px ${COND}`;
        ctx.textBaseline = 'middle';
        const w = tracked(ctx, 'EXPLORE PACKS', cx - 22, y + 1, 4.5, 'center');
        const nudge = Math.max(0, Math.sin((lt - 3.6) * 3)) * 6;
        const axp = cx - 22 + w / 2 + 26 + nudge;
        ctx.strokeStyle = CREAM;
        ctx.lineWidth = 2.6;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(axp, y);
        ctx.lineTo(axp + 26, y);
        ctx.moveTo(axp + 17, y - 9);
        ctx.lineTo(axp + 26, y);
        ctx.lineTo(axp + 17, y + 9);
        ctx.stroke();
        ctx.restore();
      }
    }

    return { draw };
  })();

  /* =========================================================================
     Timeline + compositor
     ========================================================================= */

  const SEGMENTS = [
    { draw: Land.draw, start: 0, end: 12.6 },
    { draw: Hero.draw, start: 11.7, end: 19.0, enter: 'iris', dur: 0.9 },
    { draw: Night.draw, start: 18.2, end: 25.0, enter: 'fade', dur: 0.8 },
    { draw: EndCard.draw, start: 24.2, end: DURATION + 1, enter: 'fade', dur: 0.8 },
  ];

  const canvas = document.getElementById('ad');
  const ctx = canvas.getContext('2d');
  const layer = document.createElement('canvas');
  const lctx = layer.getContext('2d');
  let scale = 1;

  const grain = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    const img = g.createImageData(256, 256);
    const r = rng(1234);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = (r() * 255) | 0;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  })();
  let grainPattern = null;

  function setSize(pxW, pxH) {
    for (const c of [canvas, layer]) {
      if (c.width !== pxW || c.height !== pxH) {
        c.width = pxW;
        c.height = pxH;
      }
    }
    scale = pxW / W;
  }

  function fitToDisplay() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(320, Math.round(rect.width * dpr));
    setSize(w, Math.round((w * H) / W));
  }

  function postFX(t) {
    // vignette
    const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 1.05);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.42)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);

    // film grain, re-jittered 24 times a second
    if (!grainPattern) grainPattern = ctx.createPattern(grain, 'repeat');
    const f = Math.floor(t * 24);
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.07;
    ctx.translate(-((f * 97) % 256), -((f * 61) % 256));
    ctx.fillStyle = grainPattern;
    ctx.fillRect(0, 0, W + 256, H + 256);
    ctx.restore();

    // fade up from / down to black so the loop is seamless
    const black = Math.max(1 - prog(t, 0, 1.0), prog(t, DURATION - 0.8, 0.8));
    if (black > 0) {
      ctx.fillStyle = `rgba(0,0,0,${black})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function render(t) {
    t = clamp(t, 0, DURATION);
    const active = SEGMENTS.filter((s) => t >= s.start && t < s.end);
    // Skip anything fully covered by a segment that has finished entering.
    let first = 0;
    active.forEach((s, i) => {
      if (!s.enter || t >= s.start + s.dur) first = i;
    });

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    for (let i = first; i < active.length; i++) {
      const s = active[i];
      const p = i === first ? 1 : ease.inOut(prog(t, s.start, s.dur));
      if (p >= 1) {
        s.draw(ctx, t);
      } else if (s.enter === 'iris') {
        const c = Land.packPoint(s.start);
        ctx.save();
        ctx.beginPath();
        ctx.arc(c.x, c.y, Math.max(0.1, p * 1350), 0, TAU);
        ctx.clip();
        s.draw(ctx, t);
        ctx.restore();
      } else {
        lctx.setTransform(1, 0, 0, 1, 0, 0);
        lctx.clearRect(0, 0, layer.width, layer.height);
        lctx.setTransform(scale, 0, 0, scale, 0, 0);
        s.draw(lctx, t);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = p;
        ctx.drawImage(layer, 0, 0);
        ctx.restore();
      }
    }
    postFX(t);
  }

  /* =========================================================================
     Playback, controls, export
     ========================================================================= */

  const params = new URLSearchParams(location.search);
  const capture = params.has('capture');
  const reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const $ = (s) => document.querySelector(s);
  const stage = $('#stage');
  const playBtn = $('#play');
  const scrub = $('#scrub');
  const timeEl = $('#time');
  const exportBtn = $('#export');

  let t = clamp(parseFloat(params.get('t')) || 0, 0, DURATION);
  let playing = !capture && !reduceMotion && !params.has('paused');
  let last = null;
  let dirty = true;
  let scrubbing = false;
  let recorder = null;

  if (reduceMotion && !params.has('t')) t = 28.5; // open on the end card

  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  function syncUI() {
    stage.classList.toggle('paused', !playing);
    playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    playBtn.classList.toggle('is-playing', playing);
    if (!scrubbing) scrub.value = t.toFixed(2);
    scrub.style.setProperty('--p', `${(t / DURATION) * 100}%`);
    timeEl.textContent = `${fmt(t)} / ${fmt(DURATION)}`;
  }

  function seek(v) {
    t = clamp(v, 0, DURATION);
    last = null;
    dirty = true;
  }
  function setPlaying(p) {
    if (recorder) return;
    playing = p;
    last = null;
    dirty = true;
  }

  function frame(now) {
    if (playing) {
      if (last !== null) t += Math.min(0.1, (now - last) / 1000);
      last = now;
      if (t >= DURATION) {
        if (recorder) {
          t = DURATION;
          stopRecording();
        } else {
          t %= DURATION;
        }
      }
      dirty = true;
    }
    if (dirty) {
      render(t);
      syncUI();
      dirty = false;
    }
    requestAnimationFrame(frame);
  }

  function startRecording() {
    if (!canvas.captureStream || !window.MediaRecorder) {
      alert('Video export needs a browser with MediaRecorder support (Chrome, Edge, Firefox or Safari 14.1+).');
      return;
    }
    const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']
      .find((m) => MediaRecorder.isTypeSupported(m));
    if (!type) {
      alert('This browser cannot record canvas video.');
      return;
    }
    setSize(W, H); // record at full 1080p regardless of display size
    const chunks = [];
    const rec = new MediaRecorder(canvas.captureStream(60), { mimeType: type, videoBitsPerSecond: 16e6 });
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      const blob = new Blob(chunks, { type: type.split(';')[0] });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `backpacks-spot.${type.includes('mp4') ? 'mp4' : 'webm'}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    };
    recorder = rec;
    seek(0);
    playing = true;
    rec.start();
    exportBtn.classList.add('recording');
    exportBtn.querySelector('.label').textContent = 'Recording…';
    exportBtn.disabled = true;
  }

  function stopRecording() {
    recorder.stop();
    recorder = null;
    playing = false;
    exportBtn.classList.remove('recording');
    exportBtn.querySelector('.label').textContent = 'Export';
    exportBtn.disabled = false;
    fitToDisplay();
    dirty = true;
  }

  playBtn.addEventListener('click', () => setPlaying(!playing));
  stage.addEventListener('click', () => setPlaying(!playing));
  $('#replay').addEventListener('click', () => {
    seek(0);
    setPlaying(true);
  });
  exportBtn.addEventListener('click', startRecording);

  let wasPlaying = false;
  scrub.addEventListener('pointerdown', () => {
    scrubbing = true;
    wasPlaying = playing;
    setPlaying(false);
  });
  scrub.addEventListener('input', () => seek(parseFloat(scrub.value)));
  const endScrub = () => {
    if (!scrubbing) return;
    scrubbing = false;
    if (wasPlaying) setPlaying(true);
  };
  scrub.addEventListener('pointerup', endScrub);
  scrub.addEventListener('pointercancel', endScrub);

  document.addEventListener('keydown', (e) => {
    if (e.target === scrub || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === ' ' || e.key === 'k') {
      e.preventDefault();
      setPlaying(!playing);
    } else if (e.key === 'ArrowRight') {
      seek(t + 2);
    } else if (e.key === 'ArrowLeft') {
      seek(t - 2);
    } else if (e.key === 'Home' || e.key === 'r') {
      seek(0);
    }
  });

  if (capture) {
    document.body.classList.add('capture');
    setSize(W, H);
  } else {
    fitToDisplay();
    new ResizeObserver(() => {
      if (!recorder) {
        fitToDisplay();
        dirty = true;
      }
    }).observe(canvas);
  }

  // Hook for automation / frame-exact rendering: window.ad.renderAt(12.5)
  window.ad = {
    duration: DURATION,
    renderAt(time) {
      render(time);
    },
    seek,
    play: () => setPlaying(true),
    pause: () => setPlaying(false),
  };

  // Wait (briefly) for the web fonts so canvas text never flashes a fallback.
  const fonts = [`300 80px ${SERIF}`, `italic 300 80px ${SERIF}`, `400 104px ${SERIF}`,
    `italic 400 104px ${SERIF}`, `600 34px ${COND}`, `700 150px ${COND}`];
  const ready = document.fonts
    ? Promise.all(fonts.map((f) => document.fonts.load(f))).catch(() => {})
    : Promise.resolve();
  Promise.race([ready, new Promise((r) => setTimeout(r, 2500))]).then(() => {
    window.ad.ready = true;
    dirty = true;
    if (!capture) requestAnimationFrame(frame);
    else render(t);
  });
})();
