(() => {
  'use strict';

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canvas = document.getElementById('scene');
  const ctx = canvas.getContext('2d');

  let W = 0;
  let H = 0;
  let DPR = 1;
  let snow = [];
  let bokeh = [];
  let tree = { points: [], cx: 0, top: 0, height: 0, maxR: 0, mobile: false };
  let lightsOn = false;
  let transition = null;
  let starFlash = 0;
  let starFlashStart = 0;
  const glowSprites = {};

  /* ---------- Светящиеся спрайты ---------- */

  function makeGlowSprite(rgb) {
    const size = 64;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(' + rgb + ', 1)');
    grad.addColorStop(0.22, 'rgba(' + rgb + ', 0.55)');
    grad.addColorStop(0.55, 'rgba(' + rgb + ', 0.12)');
    grad.addColorStop(1, 'rgba(' + rgb + ', 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  function initSprites() {
    const colors = [
      '255,244,220',
      '255,248,235',
      '255,236,205',
      '190,220,255',
      '180,210,255',
      '255,220,180',
      '160,200,255'
    ];
    for (const c of colors) glowSprites[c] = makeGlowSprite(c);
  }

  /* ---------- Снег ---------- */

  function makeSnow(randomY) {
    const depth = Math.random();
    return {
      x: Math.random() * W,
      y: randomY ? Math.random() * H : -10,
      r: 0.5 + depth * 1.8,
      speed: 0.15 + depth * 0.55,
      drift: (Math.random() - 0.5) * 0.25,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.15 + depth * 0.5,
      sway: 0.3 + Math.random() * 0.8
    };
  }

  function buildSnow() {
    const count = reduceMotion
      ? 40
      : Math.min(160, Math.max(70, Math.floor((W * H) / 16000)));
    snow = Array.from({ length: count }, () => makeSnow(true));
  }

  /* ---------- Боке ---------- */

  function buildBokeh() {
    const colors = ['180,210,255', '255,236,205', '255,248,235', '160,200,255'];
    const count = W < 820 ? 10 : 16;
    bokeh = Array.from({ length: count }, () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      r: 40 + Math.random() * 140,
      alpha: 0.025 + Math.random() * 0.05,
      vx: (Math.random() - 0.5) * 0.08,
      vy: -0.05 - Math.random() * 0.12,
      color: colors[Math.floor(Math.random() * colors.length)],
      phase: Math.random() * Math.PI * 2
    }));
  }

  /* ---------- Светящаяся ёлка из частиц ---------- */

  function buildTree() {
    const mobile = W < 820;
    const cx = mobile ? W * 0.5 : W * 0.78;
    const top = mobile ? H * 0.08 : H * 0.14;
    const height = mobile ? H * 0.32 : H * 0.64;
    const maxR = mobile ? Math.min(W * 0.28, 130) : Math.min(W * 0.14, H * 0.2, 200);
    const N = mobile ? 180 : 300;
    const turns = 7.5;
    const points = [];

    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      const y = top + t * height;
      const radius = maxR * (0.08 + 0.92 * t);
      const angle = t * turns * Math.PI * 2;
      const z = Math.sin(angle);
      const x = cx + Math.cos(angle) * radius;
      const depth = (z + 1) / 2;
      const size = (mobile ? 1.1 : 1.5) + depth * (mobile ? 2.0 : 3.0);
      const alpha = 0.16 + depth * 0.55;

      let color = '255,248,235';
      if (i % 17 === 0) color = '255,236,205';
      else if (i % 11 === 0) color = '190,220,255';

      points.push({
        x,
        y,
        t,
        size,
        alpha,
        color,
        phase: Math.random() * Math.PI * 2
      });
    }

    tree = { points, cx, top, height, maxR, mobile };
  }

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    buildSnow();
    buildBokeh();
    buildTree();
  }

  /* ---------- Волна зажигания ---------- */

  function getPointState(index, t, now) {
    if (!transition) {
      return { level: lightsOn ? 1 : 0, local: 0 };
    }

    const tr = transition;
    const elapsed = now - tr.start;
    const from = tr.fromLevels ? tr.fromLevels[index] : (tr.to ? 0 : 1);
    const target = tr.to ? 1 : 0;

    // Зажигание идёт от основания (t = 1) к вершине (t = 0),
    // затухание — в обратном порядке, от вершины к основанию.
    const delay = tr.to
      ? (1 - t) * (tr.duration - tr.ramp)
      : t * (tr.duration - tr.ramp);

    const local = Math.max(0, Math.min(1, (elapsed - delay) / tr.ramp));
    const eased = local * local * (3 - 2 * local);

    return { level: from + (target - from) * eased, local };
  }

  /* ---------- Отрисовка ---------- */

  function drawBokeh(t) {
    const time = t * 0.001;
    ctx.globalCompositeOperation = 'lighter';

    for (const b of bokeh) {
      b.x += b.vx;
      b.y += b.vy;
      if (b.y < -b.r * 2) {
        b.y = H + b.r * 2;
        b.x = Math.random() * W;
      }
      if (b.x < -b.r * 2) b.x = W + b.r * 2;
      if (b.x > W + b.r * 2) b.x = -b.r * 2;

      const pulse = 0.7 + 0.3 * Math.sin(time * 0.3 + b.phase);
      ctx.globalAlpha = b.alpha * pulse;
      ctx.drawImage(glowSprites[b.color], b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
    }

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  function drawTree(t) {
    const time = t * 0.001;
    const now = performance.now();

    let flash = 0;

    if (transition) {
      const elapsed = now - transition.start;

      if (transition.to) {
        flash = Math.exp(-Math.pow((elapsed - transition.duration) / 220, 2)) * 0.55;
      }

      if (elapsed >= transition.duration) {
        if (transition.to) {
          starFlash = 1;
          starFlashStart = now;
        }
        transition = null;
      }
    }

    if (!transition && starFlash > 0) {
      const age = now - starFlashStart;
      flash = Math.max(flash, starFlash * Math.exp(-age / 520));
      if (age > 3000) starFlash = 0;
    }

    let avgLevel = 0;
    for (let i = 0; i < tree.points.length; i++) {
      avgLevel += getPointState(i, tree.points[i].t, now).level;
    }
    avgLevel /= tree.points.length || 1;

    const haloR = tree.maxR * 2.4;
    const haloAlpha = 0.08 + 0.08 * avgLevel;
    const halo = ctx.createRadialGradient(
      tree.cx,
      tree.top + tree.height * 0.55,
      0,
      tree.cx,
      tree.top + tree.height * 0.55,
      haloR
    );
    halo.addColorStop(0, 'rgba(150, 190, 240, ' + haloAlpha + ')');
    halo.addColorStop(0.5, 'rgba(120, 160, 220, ' + (haloAlpha * 0.375) + ')');
    halo.addColorStop(1, 'rgba(120, 160, 220, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(
      tree.cx - haloR,
      tree.top + tree.height * 0.55 - haloR,
      haloR * 2,
      haloR * 2
    );

    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < tree.points.length; i++) {
      const p = tree.points[i];
      const state = getPointState(i, p.t, now);
      const spark = transition && transition.to
        ? Math.sin(Math.PI * state.local) * 0.35
        : 0;

      const tw = 0.72 + 0.28 * Math.sin(time * 1.1 + p.phase);
      const a = p.alpha * tw * (0.42 + 0.58 * state.level + spark);
      const r = p.size
        * (1 + 0.12 * Math.sin(time * 0.8 + p.phase))
        * (0.82 + 0.38 * state.level + spark * 0.5);

      ctx.globalAlpha = Math.min(1, a);
      ctx.drawImage(glowSprites[p.color], p.x - r * 2, p.y - r * 2, r * 4, r * 4);
    }

    const starState = getPointState(0, 0, now);
    const starLevel = starState.level;
    const sx = tree.cx;
    const sy = tree.top - (tree.mobile ? 8 : 14);
    const baseStarR = tree.mobile ? 9 : 15;
    const starR = baseStarR * (1 + flash * 0.35);

    ctx.globalAlpha = Math.min(1, 0.5 + 0.45 * starLevel + flash * 0.45);
    ctx.drawImage(
      glowSprites['255,244,220'],
      sx - starR * 2,
      sy - starR * 2,
      starR * 4,
      starR * 4
    );

    ctx.globalAlpha = Math.min(1, 0.25 + 0.3 * starLevel + flash * 0.5);
    ctx.strokeStyle = 'rgba(255,244,220,0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sx - starR * 2.4, sy);
    ctx.lineTo(sx + starR * 2.4, sy);
    ctx.moveTo(sx, sy - starR * 2.4);
    ctx.lineTo(sx, sy + starR * 2.4);
    ctx.stroke();

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  function drawSnow(t) {
    const time = t * 0.001;

    for (const f of snow) {
      f.y += f.speed;
      f.x += f.drift;
      if (f.y > H + 8) {
        f.y = -8;
        f.x = Math.random() * W;
      }
      if (f.x < -10) f.x = W + 10;
      if (f.x > W + 10) f.x = -10;

      const x = f.x + Math.sin(time * 0.6 + f.phase) * f.sway * 14;
      ctx.beginPath();
      ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 250, 240, ' + f.alpha + ')';
      ctx.fill();
    }
  }

  function render(t) {
    ctx.clearRect(0, 0, W, H);
    drawBokeh(t);
    drawTree(t);
    drawSnow(t);
  }

  function frame(t) {
    render(t);
    requestAnimationFrame(frame);
  }

  initSprites();
  resize();
  window.addEventListener('resize', resize);

  if (reduceMotion) {
    render(0);
  } else {
    requestAnimationFrame(frame);
  }

  /* ---------- Свет ---------- */

  const lightsBtn = document.getElementById('lightsBtn');
  const lightsLabel = lightsBtn.querySelector('.control-label');

  lightsBtn.addEventListener('click', () => {
    const now = performance.now();
    const fromLevels = tree.points.map((p, i) => getPointState(i, p.t, now).level);

    lightsOn = !lightsOn;
    starFlash = 0;

    transition = {
      to: lightsOn,
      start: now,
      duration: lightsOn ? 2400 : 2000,
      ramp: lightsOn ? 500 : 420,
      fromLevels
    };

    lightsBtn.setAttribute('aria-pressed', String(lightsOn));
    lightsLabel.textContent = lightsOn ? 'Погасить свет' : 'Зажечь свет';

    if (reduceMotion) {
      transition = null;
      starFlash = 0;
      render(0);
    }
  });
})();
