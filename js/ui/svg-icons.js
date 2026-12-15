window.LumaLab = window.LumaLab || {};

window.LumaLab.SvgIcons = (function () {
  const cache = new Map();
  const pending = new Map();
  const SAFE_NAME = /^[a-z0-9-]+$/i;

  async function fetchSvg(name) {
    if (!SAFE_NAME.test(name)) return '';
    if (cache.has(name)) return cache.get(name);
    if (pending.has(name)) return pending.get(name);

    const p = fetch(`svg/${name}.svg`)
      .then(res => (res.ok ? res.text() : ''))
      .then(txt => {
        cache.set(name, txt);
        pending.delete(name);
        return txt;
      })
      .catch(() => {
        pending.delete(name);
        return '';
      });

    pending.set(name, p);
    return p;
  }

  async function mount(el, name, size, strokeWidth) {
    if (!el || !name || !SAFE_NAME.test(name)) return;
    const raw = await fetchSvg(name);
    if (!raw) return;
    el.innerHTML = raw;
    const svg = el.querySelector('svg');
    if (svg) {
      const s = size || Number(el.dataset.size) || 16;
      svg.setAttribute('width', String(s));
      svg.setAttribute('height', String(s));
      if (strokeWidth) {
        svg.setAttribute('stroke-width', String(strokeWidth));
      }
    }
  }

  function hydrate(root) {
    const scope = root || document;
    const slots = scope.querySelectorAll('[data-svg]');
    const jobs = [];
    slots.forEach(el => {
      const name = el.dataset.svg;
      const size = Number(el.dataset.size) || 16;
      const sw = el.dataset.stroke ? Number(el.dataset.stroke) : null;
      jobs.push(mount(el, name, size, sw));
    });
    return Promise.all(jobs);
  }

  return { mount, hydrate };
})();