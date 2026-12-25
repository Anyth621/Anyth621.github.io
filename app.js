(() => {
  const NAT_W = 1752;
  const NAT_H = 2336;
  const stage = document.getElementById('stage');
  const orb = document.getElementById('fupanOrb');
  const veil = document.getElementById('portalVeil');
  const fgCanvas = document.getElementById('fgWeatherCanvas');

  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

  // ---------- 1. Fullscreen cover stage + Mouse-follow panning ----------
  let vw = window.innerWidth;
  let vh = window.innerHeight;
  let stageW = vw;
  let stageH = vh;
  let maxPanX = 0;
  let maxPanY = 0;

  let curX = 0;
  let curY = 0;
  let midX = 0;
  let midY = 0;
  let targetX = 0;
  let targetY = 0;
  let normMouseX = 0; // -1..1 (viewport/UI coordinates)
  let normMouseY = 0; // -1..1 (viewport/UI coordinates)
  let hoveringOrb = false;
  let orbClearBlend = 0; // 0..1 smooth mask that parts clouds cleanly right over the orb on hover

  // Ease-in S-curve: very gentle near UI center (slow start), reaches full edge at 50% distance from center to border
  function easePanRatio(n) {
    const sign = n < 0 ? -1 : 1;
    const t = clamp(Math.abs(n) / 0.5, 0, 1);
    const curved = t * t * (3 - 2 * t) * Math.pow(t, 0.35);
    return sign * clamp(curved, 0, 1);
  }

  function computeStageLayout(snap = false) {
    vw = window.innerWidth;
    vh = window.innerHeight;
    const scale = Math.max(vw / NAT_W, vh / NAT_H);
    stageW = NAT_W * scale;
    stageH = NAT_H * scale;
    maxPanX = Math.max(0, stageW - vw);
    maxPanY = Math.max(0, stageH - vh);

    stage.style.width = `${stageW}px`;
    stage.style.height = `${stageH}px`;

    // Default initial camera focuses slightly lower-center so both Xiaoxiao's face & palm orb appear welcomingly
    if (snap) {
      targetX = -maxPanX * 0.5;
      targetY = -maxPanY * 0.68;
      midX = targetX;
      midY = targetY;
      curX = targetX;
      curY = targetY;
      stage.style.transform = `translate3d(${curX}px, ${curY}px, 0)`;
    } else {
      updatePanTargets();
    }
  }

  function updatePanTargets() {
    // Strictly based on UI viewport coordinates: halfway from center to edge => reaches full edge
    const rx = easePanRatio(normMouseX);
    const ry = easePanRatio(normMouseY);
    targetX = -maxPanX * (rx + 1) * 0.5;
    targetY = -maxPanY * (ry + 1) * 0.5;
  }

  window.addEventListener('mousemove', (e) => {
    normMouseX = (e.clientX / Math.max(1, vw)) * 2 - 1;
    normMouseY = (e.clientY / Math.max(1, vh)) * 2 - 1;
    if (!hoveringOrb) updatePanTargets();
  }, { passive: true });

  // Touch drag fallback on mobile
  window.addEventListener('touchmove', (e) => {
    const t = e.touches[0];
    if (!t) return;
    normMouseX = (t.clientX / Math.max(1, vw)) * 2 - 1;
    normMouseY = (t.clientY / Math.max(1, vh)) * 2 - 1;
    updatePanTargets();
  }, { passive: true });

  if (orb) {
    orb.addEventListener('mouseenter', () => { hoveringOrb = true; });
    orb.addEventListener('mouseleave', () => {
      hoveringOrb = false;
      updatePanTargets();
    });
  }

  // ---------- 2. Foreground Strong Wind Streaks, Isolated Rotating Clouds & Motes ----------
  const ctx = fgCanvas.getContext('2d');

  // Exact wind direction matching user's red arrow (blowing steeply upward-right right along Xiaoxiao's body)
  const WIND_DX = 0.387;
  const WIND_DY = -0.922;

  // Load 4 standalone isolated irregular cloud sprites (zero straight cropped edges!)
  const cloudSprites = ['assets/cloud_1.png', 'assets/cloud_2.png', 'assets/cloud_3.png', 'assets/cloud_4.png'].map((src) => {
    const img = new Image();
    img.src = src;
    return img;
  });

  // Massive cinematic foreground clouds (2.5x–4x larger than before),
  // spawning from wide below left/right edges with varied upward drift speeds
  const makeCloudWisp = (scatter = false) => {
    const spriteIdx = Math.floor(Math.random() * cloudSprites.length);
    const baseSize = 0.62 + Math.random() * 0.44;
    const mult = 2.5 + Math.random() * 1.5; // 2.5x ~ 4.0x scale boost
    const size = baseSize * mult;
    const speed = 0.08 + Math.random() * 0.22; // wide random upward speed along wind arrow
    const life = 10 + Math.random() * 14; // seconds
    const vx = WIND_DX * speed + (Math.random() - 0.5) * 0.02;
    const vy = WIND_DY * speed + (Math.random() - 0.5) * 0.025;
    // Allow starting far outside left/right along the bottom so giant clouds drift through at least a corner
    const startX = scatter ? (-0.4 + Math.random() * 1.8) : (-0.75 + Math.random() * 2.5);
    const startY = scatter ? (0.0 + Math.random() * 1.35) : (1.28 + Math.random() * 0.6);
    return {
      spriteIdx,
      x: startX,
      y: startY,
      size,
      flip: Math.random() > 0.5 ? -1 : 1,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.014,
      vx,
      vy,
      age: scatter ? Math.random() * life : 0,
      life,
      peakAlpha: 0.28 + Math.random() * 0.28, // ethereal 若隐若现 veil at giant scale
    };
  };
  const cloudWisps = Array.from({ length: 5 }, () => makeCloudWisp(true));

  // Sunlit sky dust motes swept straight upward along the same wind arrow
  const motes = Array.from({ length: 28 }, () => {
    const spd = 0.16 + Math.random() * 0.28;
    return {
      x: Math.random(),
      y: Math.random(),
      r: 0.9 + Math.random() * 2.4,
      vx: WIND_DX * spd,
      vy: WIND_DY * spd,
      alpha: 0.28 + Math.random() * 0.46,
      phase: Math.random() * Math.PI * 2,
      tint: Math.random() > 0.38 ? '255,248,220' : '185,238,255',
    };
  });

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    fgCanvas.width = Math.max(1, Math.round(vw * dpr));
    fgCanvas.height = Math.max(1, Math.round(vh * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  let rafId = 0;
  let lastT = 0;
  function tick(t) {
    const dt = lastT ? Math.min(0.05, (t - lastT) / 1000) : 0.016;
    lastT = t;

    // 2-stage critically smooth low-pass filter (frame-rate independent):
    // GUARANTEED slow start from rest, silky acceleration, ZERO overshoot, ZERO edge bounce.
    const rate = hoveringOrb ? 2.2 : 5.2;
    const k = 1 - Math.exp(-rate * dt);
    midX += (targetX - midX) * k;
    midY += (targetY - midY) * k;
    curX += (midX - curX) * k;
    curY += (midY - curY) * k;
    // Snap imperceptible sub-pixel tail and keep strictly within bounds
    if (Math.abs(targetX - curX) < 0.08 && Math.abs(targetX - midX) < 0.08) { curX = targetX; midX = targetX; }
    if (Math.abs(targetY - curY) < 0.08 && Math.abs(targetY - midY) < 0.08) { curY = targetY; midY = targetY; }
    curX = clamp(curX, -maxPanX, 0);
    curY = clamp(curY, -maxPanY, 0);
    stage.style.transform = `translate3d(${curX.toFixed(2)}px, ${curY.toFixed(2)}px, 0)`;

    // Smooth cloud-parting blend when hovering orb (parts clouds seamlessly so orb renders crisp on TOP)
    const clearTarget = hoveringOrb ? 1 : 0;
    orbClearBlend += (clearTarget - orbClearBlend) * (1 - Math.exp(-8.5 * dt));

    ctx.clearRect(0, 0, vw, vh);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Draw standalone HD cloud sprites rotating randomly & sweeping upward along the arrow
    const baseDim = Math.max(vw, vh);
    const hasFilter = typeof ctx.filter === 'string';
    if (hasFilter) ctx.filter = 'blur(3.5px)';
    for (let i = 0; i < cloudWisps.length; i++) {
      const w = cloudWisps[i];
      w.age += dt;
      w.x += w.vx * dt;
      w.y += w.vy * dt;
      w.rot += w.rotSpeed * dt;
      if (w.age >= w.life || w.x > 2.2 || w.y < -1.15) {
        cloudWisps[i] = makeCloudWisp(false);
        continue;
      }
      const img = cloudSprites[w.spriteIdx];
      if (!img || !img.complete || !img.naturalWidth) continue;

      const p = w.age / w.life;
      const env = Math.sin(Math.PI * p);
      const alpha = w.peakAlpha * Math.pow(env, 0.72);
      if (alpha < 0.01) continue;

      const dw = baseDim * w.size;
      const dh = dw * (img.naturalHeight / img.naturalWidth);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(w.x * vw, w.y * vh);
      ctx.rotate(w.rot);
      ctx.scale(w.flip, 1);
      ctx.drawImage(img, -dw * 0.5, -dh * 0.5, dw, dh);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    if (hasFilter) ctx.filter = 'none';

    // Smoothly part drifting clouds in front of the crystal orb when hovered so orb + logo stay on TOP
    if (orb && orbClearBlend > 0.01) {
      const rect = orb.getBoundingClientRect();
      const ocx = rect.left + rect.width * 0.5;
      const ocy = rect.top + rect.height * 0.5;
      const outerR = rect.width * 0.92;
      const innerR = rect.width * 0.48;
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      const mask = ctx.createRadialGradient(ocx, ocy, innerR, ocx, ocy, outerR);
      mask.addColorStop(0, `rgba(0, 0, 0, ${orbClearBlend})`);
      mask.addColorStop(0.62, `rgba(0, 0, 0, ${orbClearBlend * 0.72})`);
      mask.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = mask;
      ctx.beginPath();
      ctx.arc(ocx, ocy, outerR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Draw fast wind-blown sparkling dust motes along the arrow
    for (const m of motes) {
      m.x += m.vx * dt;
      m.y += m.vy * dt + Math.sin(t * 0.001 + m.phase) * 0.00018;
      if (m.x > 1.08 || m.y < -0.08) {
        m.x = -0.05 + Math.random() * 1.1;
        m.y = 1.05 + Math.random() * 0.12;
      }
      const twinkle = 0.55 + 0.45 * Math.sin(t * 0.0024 + m.phase);
      const px = m.x * vw;
      const py = m.y * vh;
      const g = ctx.createRadialGradient(px, py, 0, px, py, m.r * 3.0);
      g.addColorStop(0, `rgba(${m.tint}, ${m.alpha * twinkle})`);
      g.addColorStop(1, `rgba(${m.tint}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, m.r * 3.0, 0, Math.PI * 2);
      ctx.fill();
    }

    rafId = requestAnimationFrame(tick);
  }

  computeStageLayout(true);
  resizeCanvas();
  window.addEventListener('resize', () => {
    computeStageLayout(false);
    resizeCanvas();
  });
  rafId = requestAnimationFrame(tick);
  window.addEventListener('beforeunload', () => cancelAnimationFrame(rafId));

  // ---------- 3. Click portal transition to Xiaoxiao Fupan ----------
  if (orb && veil) {
    let navigating = false;
    orb.addEventListener('click', () => {
      if (navigating) return;
      navigating = true;

      const rect = orb.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      veil.style.setProperty('--portal-x', `${cx}px`);
      veil.style.setProperty('--portal-y', `${cy}px`);
      veil.classList.add('active');

      const target = orb.getAttribute('data-href') || './Quantitative_Trading/material/web/index.html';
      setTimeout(() => {
        window.location.href = target;
      }, 420);
    });
  }
})();
