(() => {
  'use strict';
  const FRAME = 328, COUNT = 150;
  // Gaze map built from the clip itself (1-based frame numbers → 0-based sprite index).
  // Each side is a path of consecutive real frames: centre → turn (to the "down" pose)
  // → rise through "level" → "up" pose. The cursor's X picks the turn amount, its Y the height.
  const f0 = a => a.map(n => n - 1);
  const GAZE = {
    left:  { frames: f0([90,32,33,34,35,36,37,38,39,40,54,56,58,59,60,64]), turn: 9, level: 13, up: 15 },
    right: { frames: f0([90,94,95,96,97,98,99,100,108,112,114,115,116,118,122]), turn: 7, level: 11, up: 14 }
  };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const easeOutSine = t => Math.sin(t * Math.PI / 2);
  const easeInOutCubic = t => t < .5 ? 4*t*t*t : 1-Math.pow(-2*t+2,3)/2;

  function poseIndex(side, a, v) {
    const t = clamp(a / 0.85, 0, 1);                      // full turn a bit before the screen edge
    const fv = v >= 0 ? side.level + (side.turn - side.level) * v
                      : side.level + (side.up - side.level) * -v;
    return t * side.turn + (fv - side.turn) * smoothstep(0.55, 1, t);
  }

  // One shared image request for every hero instance.
  const sheet = new Image();
  let sheetPromise = null;
  function loadSheet(src) {
    if (!sheetPromise) {
      sheet.src = src;
      sheetPromise = (async () => {
        try { await sheet.decode(); }
        catch (_) {
          if (!sheet.complete) await new Promise((resolve, reject) => {
            sheet.onload = resolve; sheet.onerror = reject;
          });
        }
        return sheet;
      })();
    }
    return sheetPromise;
  }

  function mount(host) {
    if (host.dataset.puppyMounted === 'true') return;
    host.dataset.puppyMounted = 'true';
    const controller = new AbortController();
    const { signal } = controller;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', '커서를 따라 시선이 움직이는 강아지');
    canvas.className = 'pph-canvas';
    const stage = document.createElement('div');
    stage.className = 'pph-stage';
    stage.appendChild(canvas);
    host.replaceChildren(stage);

    const windowScope = host.dataset.scope === 'window';
    const ctx = canvas.getContext('2d', { alpha: true });
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let imageReady = false, raf = 0, disposed = false;
    let tu = 0, tv = 0, uS = 0, vS = 0, active = false, tween = null;   // target / smoothed gaze (x, y)
    let pointerX = 0, pointerY = 0, pointerXS = 0, pointerYS = 0;
    let last = performance.now();

    function resize() {
      if (disposed) return;
      const rect = stage.getBoundingClientRect();
      const cssSize = Math.max(1, Math.min(rect.width, rect.height || rect.width));
      const size = Math.round(clamp(cssSize * Math.min(window.devicePixelRatio || 1, 2), 240, 720));
      if (canvas.width !== size || canvas.height !== size) {
        canvas.width = canvas.height = size;
      }
      draw();
    }
    function draw() {
      if (!imageReady || disposed) return;
      const side = uS < 0 ? GAZE.left : GAZE.right;
      const last = side.frames.length - 1;
      const p = clamp(poseIndex(side, Math.abs(uS), vS), 0, last), i = Math.min(Math.floor(p), last - 1), blend = p - i, w = canvas.width;
      const track = side.frames, maxPos = last;
      ctx.clearRect(0, 0, w, w);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.globalAlpha = 1;
      ctx.drawImage(sheet, track[i] * FRAME, 0, FRAME, FRAME, 0, 0, w, w);
      if (blend > .004 && i < maxPos) {
        ctx.globalAlpha = blend;
        ctx.drawImage(sheet, track[i + 1] * FRAME, 0, FRAME, FRAME, 0, 0, w, w);
        ctx.globalAlpha = 1;
      }
    }
    function setPointer(e) {
      const r = host.getBoundingClientRect();
      if (!r.width) return;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const ux = clamp((e.clientX - cx) / (windowScope ? window.innerWidth / 2 : r.width / 2), -1, 1);
      const vy = clamp((e.clientY - cy) / (windowScope ? window.innerHeight * 0.4 : r.height / 2), -1, 1);
      tu = Math.sign(ux) * easeOutSine(Math.abs(ux));
      tv = Math.sign(vy) * easeOutSine(Math.abs(vy));
      if (windowScope) {
        pointerX = clamp(e.clientX / window.innerWidth * 2 - 1, -1, 1);
        pointerY = clamp(e.clientY / window.innerHeight * 2 - 1, -1, 1);
      } else {
        pointerX = clamp((e.clientX - r.left) / r.width * 2 - 1, -1, 1);
        pointerY = clamp((e.clientY - r.top) / Math.max(1, r.height) * 2 - 1, -1, 1);
      }
      if (!active) { active = true; tween = null; }
    }
    function leave() {
      if (!active && !tween) return;
      active = false;
      tween = { fu: tu, fv: tv, start: performance.now(), duration: 950 };
      pointerX = pointerY = 0;
    }
    // data-scope="window": track the cursor anywhere on the page (default: only over the host)
    const scopeEl = windowScope ? window : host;
    scopeEl.addEventListener('pointermove', setPointer, { passive: true, signal });
    scopeEl.addEventListener('pointerdown', setPointer, { passive: true, signal });
    scopeEl.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') leave(); }, { signal });
    scopeEl.addEventListener('pointercancel', leave, { signal });
    (windowScope ? document.documentElement : host).addEventListener('mouseleave', leave, { signal });
    if (!windowScope) host.addEventListener('pointerleave', leave, { signal });
    window.addEventListener('blur', leave, { signal });
    window.addEventListener('resize', resize, { signal });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
      else if (!raf && !disposed && imageReady) { last = performance.now(); raf = requestAnimationFrame(tick); }
    }, { signal });

    function tick(now) {
      if (disposed || document.hidden) { raf = 0; return; }
      const dt = Math.min(.05, (now - last) / 1000);
      last = now;
      if (tween) {
        const t = clamp((now - tween.start) / tween.duration, 0, 1);
        const e = easeInOutCubic(t);
        tu = tween.fu * (1 - e); tv = tween.fv * (1 - e);
        if (t >= 1) tween = null;
      }
      const k = reduce ? 1000 : (active ? 9 : 14);
      uS += (tu - uS) * (1 - Math.exp(-dt * k));
      vS += (tv - vS) * (1 - Math.exp(-dt * k));
      if (Math.abs(tu - uS) < .0005) uS = tu;
      if (Math.abs(tv - vS) < .0005) vS = tv;
      pointerXS += (pointerX - pointerXS) * (1 - Math.exp(-dt * (reduce ? 1000 : 5)));
      pointerYS += (pointerY - pointerYS) * (1 - Math.exp(-dt * (reduce ? 1000 : 5)));
      if (!reduce) {
        canvas.style.transform = `translate3d(${(pointerXS*5).toFixed(2)}px,${(pointerYS*4).toFixed(2)}px,0) rotateY(${(pointerXS*8).toFixed(2)}deg) rotateX(${(-pointerYS*6).toFixed(2)}deg)`;
      } else {
        canvas.style.transform = 'none';
      }
      draw();
      raf = requestAnimationFrame(tick);
    }

    const observer = new MutationObserver(() => {
      if (!host.isConnected) {
        disposed = true;
        controller.abort();
        cancelAnimationFrame(raf);
        observer.disconnect();
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });

    const src = host.dataset.sheet || 'assets/puppy-spritesheet-150f-transparent.png';
    loadSheet(src).then(() => {
      if (disposed) return;
      imageReady = true;
      resize();
      host.classList.add('pph-ready');
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }).catch(err => {
      console.error('강아지 스프라이트를 불러오지 못했어.', err);
      host.dataset.puppyError = 'true';
    });
  }

  function init() {
    document.querySelectorAll('[data-puppy-hero]').forEach(mount);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else init();
})();