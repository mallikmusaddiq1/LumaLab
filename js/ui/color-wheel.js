window.LumaLab = window.LumaLab || {};

window.LumaLab.ColorWheel = (function () {
  const SIZE = 92;
  const CX = 46;
  const CY = 46;
  const RING_R = 40;
  const RING_W = 10;
  const BX = 22;
  const BY = 22;
  const BW = 48;
  const BH = 48;

  function hsv2hex(h, s, v) {
    const f = (n, k = (n + h / 60) % 6) => v - v * s * Math.max(Math.min(k, 4 - k, 1), 0);
    const r = Math.round(f(5) * 255);
    const g = Math.round(f(3) * 255);
    const b = Math.round(f(1) * 255);
    return '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0').toUpperCase()).join('');
  }

  function hex2hsv(hex) {
    const clean = (hex || '#00FFFF').replace('#', '');
    const r = parseInt(clean.substr(0, 2), 16) / 255;
    const g = parseInt(clean.substr(2, 2), 16) / 255;
    const b = parseInt(clean.substr(4, 2), 16) / 255;
    const v = Math.max(r, g, b);
    const c = v - Math.min(r, g, b);
    const h = c && (v === r ? (g - b) / c : v === g ? 2 + (b - r) / c : 4 + (r - g) / c);
    return [60 * (h < 0 ? h + 6 : h) || 0, v && c / v, v];
  }

  function create(opts) {
    const { canvas, hhnd, svhnd, ngc, gcpv, isEditable, onStart, onChange, onCommit } = opts;
    const ctx = canvas.getContext('2d');
    let ch = 180;
    let cs = 1;
    let cv = 1;
    let dragMode = 0;

    function draw(emit) {
      if (!ctx) return;
      ctx.clearRect(0, 0, SIZE, SIZE);
      for (let j = 0; j < 360; j++) {
        ctx.beginPath();
        ctx.lineWidth = RING_W;
        ctx.strokeStyle = `hsl(${j},100%,50%)`;
        ctx.arc(CX, CY, RING_R, (j - 0.5) * Math.PI / 180, (j + 1.5) * Math.PI / 180);
        ctx.stroke();
      }
      ctx.fillStyle = `hsl(${ch},100%,50%)`;
      ctx.fillRect(BX, BY, BW, BH);

      const g1 = ctx.createLinearGradient(BX, 0, BX + BW, 0);
      g1.addColorStop(0, '#fff');
      g1.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g1;
      ctx.fillRect(BX, BY, BW, BH);

      const g2 = ctx.createLinearGradient(0, BY, 0, BY + BH);
      g2.addColorStop(0, 'rgba(0,0,0,0)');
      g2.addColorStop(1, '#000');
      ctx.fillStyle = g2;
      ctx.fillRect(BX, BY, BW, BH);

      const hr = ch * Math.PI / 180;
      if (hhnd) {
        hhnd.style.left = (CX + RING_R * Math.cos(hr)) + 'px';
        hhnd.style.top = (CY + RING_R * Math.sin(hr)) + 'px';
      }
      if (svhnd) {
        svhnd.style.left = (BX + cs * BW) + 'px';
        svhnd.style.top = (BY + (1 - cv) * BH) + 'px';
      }
      if (emit) {
        const hx = hsv2hex(ch, cs, cv);
        if (ngc) ngc.value = hx;
        if (gcpv) gcpv.style.background = hx;
        onChange(hx);
      }
    }

    function setHex(hx, emit) {
      const [h, s, v] = hex2hsv(hx);
      ch = h;
      cs = s;
      cv = v;
      draw(!!emit);
    }

    function handleMove(e) {
      if (!dragMode) return;
      e.stopPropagation();
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) * SIZE) / rect.width;
      const y = ((e.clientY - rect.top) * SIZE) / rect.height;
      if (dragMode === 1) {
        const a = Math.atan2(y - CY, x - CX) * 180 / Math.PI;
        ch = a < 0 ? a + 360 : a;
      } else {
        cs = Math.max(0, Math.min(1, (x - BX) / BW));
        cv = 1 - Math.max(0, Math.min(1, (y - BY) / BH));
      }
      draw(true);
    }

    canvas.addEventListener('pointerdown', (e) => {
      if (!isEditable()) return;
      e.stopPropagation();
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) * SIZE) / rect.width;
      const y = ((e.clientY - rect.top) * SIZE) / rect.height;
      const d = Math.hypot(x - CX, y - CY);
      const inRing = d >= 33 && d <= 48;
      const inBox = x >= BX - 2 && x <= BX + BW + 2 && y >= BY - 2 && y <= BY + BH + 2;
      if (inRing || inBox) {
        dragMode = inRing ? 1 : 2;
        canvas.setPointerCapture(e.pointerId);
        onStart();
        handleMove(e);
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      if (dragMode) handleMove(e);
    });

    canvas.addEventListener('pointerup', (e) => {
      if (dragMode) {
        onCommit();
        dragMode = 0;
        try {
          canvas.releasePointerCapture(e.pointerId);
        } catch {}
      }
    });

    draw(false);
    return { setHex };
  }

  return { create };
})();