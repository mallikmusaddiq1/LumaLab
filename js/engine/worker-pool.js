window.LumaLab = window.LumaLab || {};

window.LumaLab.WorkerPool = (function () {
  const C = window.LumaLab.Config;
  let workers = [];
  let jobId = 0;

  function ensureWorkers() {
    if (workers.length) return workers;
    const count = Math.max(2, Math.min(navigator.hardwareConcurrency || 2, 4));
    try {
      for (let i = 0; i < count; i++) {
        workers.push(new Worker('js/workers/pixel-worker.js'));
      }
    } catch {
      workers = [];
    }
    return workers;
  }

  function runSingleWorker(worker, payload) {
    return new Promise((resolve, reject) => {
      const id = ++jobId;
      const onMsg = (e) => {
        if (e.data && e.data.id === id) {
          worker.removeEventListener('message', onMsg);
          worker.removeEventListener('error', onErr);
          resolve(new Uint8Array(e.data.buffer));
        }
      };
      const onErr = (err) => {
        worker.removeEventListener('message', onMsg);
        worker.removeEventListener('error', onErr);
        reject(err);
      };
      worker.addEventListener('message', onMsg);
      worker.addEventListener('error', onErr);
      worker.postMessage({ id, ...payload }, [payload.buffer]);
    });
  }

  async function processImageData(srcImageData, pass) {
    const w = srcImageData.width;
    const h = srcImageData.height;
    const pool = ensureWorkers();
    const modeId = C.MODE_IDS[pass.lm || 'none'] || 0;
    const art = pass.art || C.BASE_DEF[pass.lm] || {};
    const adj = C.computeAdjParams(pass.adj || C.DEF_ADJ);
    const lb = modeId > 0 ? Math.max(0, Math.round(art.lb || 0)) : 0;
    const halo = modeId === 4
      ? lb + Math.max(1, Math.round(lb * 0.5)) + 2
      : (modeId > 0 ? lb + 2 : 0);

    const out = new Uint8ClampedArray(w * h * 4);
    const numStrips = pool.length > 0 && h >= 64 ? Math.min(pool.length, Math.floor(h / 32)) : 1;
    const stripH = Math.ceil(h / numStrips);

    const tasks = [];
    for (let s = 0; s < numStrips; s++) {
      const y0 = s * stripH;
      const y1 = Math.min(h, y0 + stripH);
      if (y0 >= y1) break;

      const padTop = Math.min(y0, halo);
      const padBot = Math.min(h - y1, halo);
      const sy0 = y0 - padTop;
      const sy1 = y1 + padBot;
      const sh = sy1 - sy0;

      const slice = new Uint8Array(w * sh * 4);
      slice.set(srcImageData.data.subarray(sy0 * w * 4, sy1 * w * 4));

      const worker = pool[s % pool.length];
      tasks.push(
        runSingleWorker(worker, {
          buffer: slice.buffer,
          w,
          h: sh,
          yOffset: sy0,
          modeId,
          art,
          adj
        }).then(result => {
          const validStart = padTop * w * 4;
          const validEnd = (padTop + (y1 - y0)) * w * 4;
          out.set(result.subarray(validStart, validEnd), y0 * w * 4);
        })
      );
    }

    await Promise.all(tasks);
    return new ImageData(out, w, h);
  }

  return { processImageData };
})();
