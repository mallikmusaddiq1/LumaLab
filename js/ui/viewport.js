window.LumaLab = window.LumaLab || {};

window.LumaLab.Viewport = (function () {
  function init(opts) {
    const { el, getState, onTransform, onTransformEnd, onZoomAround, onGestureUndo } = opts;
    let panning = false;
    let spx = 0, spy = 0, stx = 0, sty = 0;
    let ipd = null, ipa = null, ipr = 0, ips = 1;
    let rotStart = null;
    let preRotState = null;
    let wheelEndTimer = null;

    el.addEventListener('wheel', (e) => {
      const st = getState();
      if (st.locked || !st.loaded) return;
      e.preventDefault();
      onZoomAround(st.t.s * Math.exp(-e.deltaY * 0.001), e.clientX, e.clientY, true);
      clearTimeout(wheelEndTimer);
      wheelEndTimer = setTimeout(() => {
        if (onTransformEnd) onTransformEnd();
      }, 140);
    }, { passive: false });

    el.addEventListener('pointerdown', (e) => {
      const st = getState();
      if (st.locked || !st.loaded || e.button !== 0 || e.target.closest('#botbar') || e.target.closest('.pointer-events-auto')) return;
      panning = true;
      spx = e.clientX;
      spy = e.clientY;
      stx = st.t.x;
      sty = st.t.y;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {}
    });

    el.addEventListener('pointermove', (e) => {
      const st = getState();
      if (!panning || st.locked) return;
      st.t.x = stx + (e.clientX - spx);
      st.t.y = sty + (e.clientY - spy);
      onTransform(true);
    });

    const endPan = (e) => {
      if (!panning) return;
      panning = false;
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {}
      if (onTransformEnd) onTransformEnd();
    };

    el.addEventListener('pointerup', endPan);
    el.addEventListener('pointercancel', endPan);

    el.addEventListener('touchstart', (e) => {
      const st = getState();
      if (st.locked || !st.loaded || e.target.closest('#botbar') || e.target.closest('.pointer-events-auto')) return;
      if (e.touches.length === 2) {
        panning = false;
        const t1 = e.touches[0], t2 = e.touches[1];
        ipd = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
        ipa = Math.atan2(t2.clientY - t1.clientY, t2.clientX - t1.clientX) * 180 / Math.PI;
        ips = st.t.s;
        ipr = st.t.r;
        spx = (t1.clientX + t2.clientX) / 2;
        spy = (t1.clientY + t2.clientY) / 2;
        stx = st.t.x;
        sty = st.t.y;
        rotStart = st.t.r;
        preRotState = opts.captureState();
      }
    }, { passive: false });

    el.addEventListener('touchmove', (e) => {
      const st = getState();
      if (st.locked || !st.loaded) return;
      if (e.touches.length === 2 && ipd) {
        e.preventDefault();
        const t1 = e.touches[0], t2 = e.touches[1];
        const cx = (t1.clientX + t2.clientX) / 2;
        const cy = (t1.clientY + t2.clientY) / 2;
        const ns = ips * (Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY) / ipd);
        const ca = Math.atan2(t2.clientY - t1.clientY, t2.clientX - t1.clientX) * 180 / Math.PI;
        const dt = (ca - ipa) * Math.PI / 180;
        const nr = ((ipr + (ca - ipa)) % 360 + 360) % 360;
        const r1 = ipr * Math.PI / 180;
        const dx = st.t.fx * (st.nw / 2);
        const dy = st.t.fy * (st.nh / 2);
        const icx = stx + ips * (dx * Math.cos(r1) - dy * Math.sin(r1));
        const icy = sty + ips * (dx * Math.sin(r1) + dy * Math.cos(r1));
        const vx = icx - spx;
        const vy = icy - spy;
        const vnx = (vx * Math.cos(dt) - vy * Math.sin(dt)) * (ns / ips);
        const vny = (vx * Math.sin(dt) + vy * Math.cos(dt)) * (ns / ips);
        const r2 = nr * Math.PI / 180;

        st.t.x = cx + vnx - ns * (dx * Math.cos(r2) - dy * Math.sin(r2));
        st.t.y = cy + vny - ns * (dx * Math.sin(r2) + dy * Math.cos(r2));
        st.t.s = ns;
        st.t.r = nr;
        onTransform(true);
      }
    }, { passive: false });

    el.addEventListener('touchend', () => {
      const st = getState();
      const wasPinch = ipd !== null;
      ipd = null;
      ipa = null;
      if (rotStart !== null && Math.abs(st.t.r - rotStart) > 0.5 && preRotState) {
        onGestureUndo(preRotState);
      }
      rotStart = null;
      preRotState = null;
      if (wasPinch && onTransformEnd) onTransformEnd();
    });
  }

  return { init };
})();