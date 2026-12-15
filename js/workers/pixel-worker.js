let wasmExports = null;
let wasmInitPromise = null;

async function ensureWasm() {
  if (wasmExports) return wasmExports;
  if (!wasmInitPromise) {
    wasmInitPromise = (async () => {
      try {
        const res = await fetch('../../wasm/luma-core.wasm');
        if (!res.ok) return null;
        const bytes = await res.arrayBuffer();
        const mod = await WebAssembly.instantiate(bytes, {});
        wasmExports = mod.instance.exports;
        return wasmExports;
      } catch {
        return null;
      }
    })();
  }
  return wasmInitPromise;
}

function ensureWasmMem(exp, neededBytes) {
  const mem = exp.memory;
  if (mem.buffer.byteLength < neededBytes) {
    const pages = Math.ceil((neededBytes - mem.buffer.byteLength) / 65536);
    mem.grow(pages);
  }
  return new Uint8Array(mem.buffer);
}

function jsBoxBlur(src, w, h, r) {
  if (r <= 0) return src;
  const n = w * h;
  const tmp = new Uint8Array(n);
  const dst = new Uint8Array(n);
  const diam = r * 2 + 1;
  const maxX = w - 1;
  const maxY = h - 1;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let x = -r; x <= r; x++) {
      sum += src[row + (x < 0 ? 0 : x > maxX ? maxX : x)];
    }
    for (let x = 0; x < w; x++) {
      tmp[row + x] = (sum / diam) | 0;
      const ax = x + r + 1;
      const sx = x - r;
      sum += src[row + (ax > maxX ? maxX : ax)] - src[row + (sx < 0 ? 0 : sx)];
    }
  }

  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = -r; y <= r; y++) {
      sum += tmp[(y < 0 ? 0 : y > maxY ? maxY : y) * w + x];
    }
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = (sum / diam) | 0;
      const ay = y + r + 1;
      const sy = y - r;
      sum += tmp[(ay > maxY ? maxY : ay) * w + x] - tmp[(sy < 0 ? 0 : sy) * w + x];
    }
  }
  return dst;
}

function jsSobel(g, w, h) {
  const e = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const r0 = (y - 1) * w;
    const r1 = y * w;
    const r2 = (y + 1) * w;
    for (let x = 1; x < w - 1; x++) {
      const tl = g[r0 + x - 1], tc = g[r0 + x], tr = g[r0 + x + 1];
      const ml = g[r1 + x - 1], mr = g[r1 + x + 1];
      const bl = g[r2 + x - 1], bc = g[r2 + x], br = g[r2 + x + 1];
      const px = -tl + tr - (ml << 1) + (mr << 1) - bl + br;
      const py = -tl - (tc << 1) - tr + bl + (bc << 1) + br;
      const mg = Math.sqrt(px * px + py * py);
      e[r1 + x] = mg > 255 ? 255 : mg | 0;
    }
  }
  return e;
}

function processWithJs(rgba, w, h, yOffset, modeId, art, adj) {
  const n = w * h;
  if (modeId > 0) {
    const gray = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const idx = i << 2;
      gray[i] = (77 * rgba[idx] + 150 * rgba[idx + 1] + 29 * rgba[idx + 2] + 128) >> 8;
    }
    const lb = Math.max(0, Math.round(art.lb || 0));
    let bl = gray;
    let ed = gray;
    if (modeId === 1) {
      bl = jsBoxBlur(gray, w, h, lb);
      ed = jsSobel(gray, w, h);
    } else if (modeId === 2) {
      ed = jsSobel(lb > 0 ? jsBoxBlur(gray, w, h, lb) : gray, w, h);
    } else if (modeId === 3 || modeId === 5) {
      bl = jsBoxBlur(gray, w, h, lb);
    } else if (modeId === 4) {
      bl = jsBoxBlur(gray, w, h, lb);
      ed = jsBoxBlur(gray, w, h, lb + Math.max(1, Math.round(lb * 0.5)));
    }

    const lcSafe = Math.max(-250, Math.min(250, art.lc || 0));
    const lbr = art.lbr || 0;
    const cF = (259 * (lcSafe + 255)) / (255 * (259 - lcSafe));
    const ep = (art.le || 0) / 50;

    for (let j = 0; j < n; j++) {
      let fp = 255;
      const gV = gray[j];
      const blV = bl[j];
      if (modeId === 3) {
        fp = blV > 0.001 ? Math.min(255, (gV * 256) / blV) : 255;
      } else if (modeId === 2) {
        fp = Math.max(0, Math.min(255, 255 - ed[j] * ep));
      } else if (modeId === 1) {
        const dg = blV > 0.001 ? Math.min(255, (gV * 256) / blV) : 255;
        fp = (dg * (255 - ed[j] * ep)) / 255;
      } else if (modeId === 4) {
        const df = blV - ed[j];
        fp = df > 0 ? 255 : Math.max(0, 255 + df * (ep * 10));
      } else if (modeId === 5) {
        const ofs = ep * 30 - 15;
        fp = gV < blV - ofs ? 0 : 255;
      }
      if (modeId !== 5 || lbr !== 0 || lcSafe !== 0) {
        fp = cF * ((fp + lbr) - 128) + 128;
      }
      const v = fp < 0 ? 0 : fp > 255 ? 255 : fp | 0;
      const idx = j << 2;
      rgba[idx] = v;
      rgba[idx + 1] = v;
      rgba[idx + 2] = v;
      rgba[idx + 3] = 255;
    }
  }

  const { brExp, ct, sat, gry, inv, op, grn } = adj;

  for (let y = 0; y < h; y++) {
    const gy = (y + yOffset) >>> 0;
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) << 2;
      let r = rgba[idx] / 255;
      let g = rgba[idx + 1] / 255;
      let b = rgba[idx + 2] / 255;
      let a = rgba[idx + 3] / 255;

      r = Math.min(1, Math.max(0, r * brExp));
      g = Math.min(1, Math.max(0, g * brExp));
      b = Math.min(1, Math.max(0, b * brExp));

      r = Math.min(1, Math.max(0, (r - 0.5) * ct + 0.5));
      g = Math.min(1, Math.max(0, (g - 0.5) * ct + 0.5));
      b = Math.min(1, Math.max(0, (b - 0.5) * ct + 0.5));

      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = Math.min(1, Math.max(0, lum + (r - lum) * sat));
      g = Math.min(1, Math.max(0, lum + (g - lum) * sat));
      b = Math.min(1, Math.max(0, lum + (b - lum) * sat));

      if (gry > 0) {
        const gl = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r += (gl - r) * gry;
        g += (gl - g) * gry;
        b += (gl - b) * gry;
      }
      if (inv > 0) {
        r += ((1 - r) - r) * inv;
        g += ((1 - g) - g) * inv;
        b += ((1 - b) - b) * inv;
      }
      if (grn > 0) {
        let hv = (Math.imul(x >>> 0, 747796405) + Math.imul(gy, 2891336453) + 277803737) >>> 0;
        hv = Math.imul(((hv >>> ((hv >>> 28) + 4)) ^ hv) >>> 0, 277803737) >>> 0;
        hv = ((hv >>> 22) ^ hv) >>> 0;
        const nv = (hv & 255) / 255;
        const or_ = r < 0.5 ? 2 * r * nv : 1 - 2 * (1 - r) * (1 - nv);
        const og_ = g < 0.5 ? 2 * g * nv : 1 - 2 * (1 - g) * (1 - nv);
        const ob_ = b < 0.5 ? 2 * b * nv : 1 - 2 * (1 - b) * (1 - nv);
        r += (or_ - r) * grn;
        g += (og_ - g) * grn;
        b += (ob_ - b) * grn;
      }
      a = Math.min(1, Math.max(0, a * op));

      rgba[idx] = (r * 255 + 0.5) | 0;
      rgba[idx + 1] = (g * 255 + 0.5) | 0;
      rgba[idx + 2] = (b * 255 + 0.5) | 0;
      rgba[idx + 3] = (a * 255 + 0.5) | 0;
    }
  }
  return rgba;
}

function processWithWasm(exp, rgba, w, h, yOffset, modeId, art, adj) {
  const n = w * h;
  const rgbaBytes = n * 4;
  const pRgba = 64;
  const pGray = pRgba + rgbaBytes;
  const pTmp = pGray + n;
  const pBl = pTmp + n;
  const pEd = pBl + n;
  const totalBytes = pEd + n + 64;

  const heap = ensureWasmMem(exp, totalBytes);
  heap.set(rgba, pRgba);

  if (modeId > 0) {
    exp.rgba_to_gray(pRgba, pGray, n);
    const lb = Math.max(0, Math.round(art.lb || 0));
    let blPtr = pGray;
    let edPtr = pGray;

    if (modeId === 1) {
      exp.box_blur_h(pGray, pTmp, w, h, lb);
      exp.box_blur_v(pTmp, pBl, w, h, lb);
      exp.sobel_edges(pGray, pEd, w, h);
      blPtr = pBl;
      edPtr = pEd;
    } else if (modeId === 2) {
      if (lb > 0) {
        exp.box_blur_h(pGray, pTmp, w, h, lb);
        exp.box_blur_v(pTmp, pBl, w, h, lb);
        exp.sobel_edges(pBl, pEd, w, h);
      } else {
        exp.sobel_edges(pGray, pEd, w, h);
      }
      edPtr = pEd;
    } else if (modeId === 3 || modeId === 5) {
      exp.box_blur_h(pGray, pTmp, w, h, lb);
      exp.box_blur_v(pTmp, pBl, w, h, lb);
      blPtr = pBl;
    } else if (modeId === 4) {
      exp.box_blur_h(pGray, pTmp, w, h, lb);
      exp.box_blur_v(pTmp, pBl, w, h, lb);
      const lb2 = lb + Math.max(1, Math.round(lb * 0.5));
      exp.box_blur_h(pGray, pTmp, w, h, lb2);
      exp.box_blur_v(pTmp, pEd, w, h, lb2);
      blPtr = pBl;
      edPtr = pEd;
    }

    exp.compose_art(
      modeId,
      pGray,
      blPtr,
      edPtr,
      pRgba,
      n,
      art.le || 0,
      art.lc || 0,
      art.lbr || 0
    );
  }

  exp.apply_adjustments(
    pRgba,
    w,
    h,
    yOffset,
    adj.brExp,
    adj.ct,
    adj.sat,
    adj.gry,
    adj.inv,
    adj.op,
    adj.grn
  );

  const freshHeap = new Uint8Array(exp.memory.buffer);
  rgba.set(freshHeap.subarray(pRgba, pRgba + rgbaBytes));
  return rgba;
}

self.onmessage = async (e) => {
  const { id, buffer, w, h, yOffset, modeId, art, adj } = e.data;
  const rgba = new Uint8Array(buffer);
  const exp = await ensureWasm();
  if (exp) {
    processWithWasm(exp, rgba, w, h, yOffset, modeId, art, adj);
  } else {
    processWithJs(rgba, w, h, yOffset, modeId, art, adj);
  }
  self.postMessage({ id, buffer: rgba.buffer }, [rgba.buffer]);
};