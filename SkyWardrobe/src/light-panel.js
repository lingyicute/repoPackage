// 「自由光影」面板：直接编辑一份 lighting 状态，改完调用 setState。
const ROWS = [
  { k: 'ambientInt', label: '环境光强度', min: 0, max: 2, step: 0.05 },
  { k: 'keyInt', label: '主光强度', min: 0, max: 5, step: 0.1 },
  { k: 'key', label: '主光颜色', color: true },
  { k: 'az', label: '主光方位角', min: 0, max: 360, step: 1, unit: '°' },
  { k: 'el', label: '主光仰角', min: 0, max: 90, step: 1, unit: '°' },
  { k: 'fillInt', label: '补光强度', min: 0, max: 3, step: 0.05 },
  { k: 'fill', label: '补光颜色', color: true },
  { k: 'ambient', label: '环境光颜色', color: true },
  { k: 'bg', label: '背景色', color: true },
];

export function createLightPanel({ container = document.body, anchorEl = null, getState, setState, reset, onToggle } = {}) {
  const el = document.createElement('div');
  el.className = 'light-panel';
  el.hidden = true;
  el.innerHTML = `
    <div class="light-head">光影调节<button class="light-close" title="关闭" aria-label="关闭">×</button></div>
    ${ROWS.map((r) => `
      <div class="light-row"><label for="light-${r.k}">${r.label}</label>
        <input id="light-${r.k}" data-k="${r.k}" ${r.color ? 'type="color"' : `type="range" min="${r.min}" max="${r.max}" step="${r.step}"`}>
        <span class="light-val" data-v="${r.k}"></span></div>`).join('')}
    <div class="light-actions"><button class="light-btn" data-act="reset">重置预设</button></div>`;
  container.append(el);

  const refs = ROWS.map((r) => ({
    ...r,
    input: el.querySelector(`input[data-k="${r.k}"]`),
    val: el.querySelector(`[data-v="${r.k}"]`),
  }));

  const position = () => {
    if (!anchorEl || el.hidden) return;
    const top = anchorEl.offsetTop + anchorEl.offsetHeight + 8;
    el.style.top = top + 'px';
    el.style.maxHeight = `calc(100% - ${top + 12}px)`;
  };

  if (anchorEl && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(position).observe(anchorEl);
  }

  const sync = (key) => {
    const s = getState();
    for (const r of refs) {
      if (key && key !== r.k) continue;
      if (!key) r.input.value = s[r.k];
      r.val.textContent = r.color ? s[r.k] : Math.round(s[r.k] * 100) / 100 + (r.unit ?? '');
    }
  };
  const setOpen = (open) => {
    el.hidden = !open;
    if (open) { sync(); position(); }
    onToggle?.(open);
  };
  el.addEventListener('input', (e) => {
    const k = e.target.dataset.k;
    if (!k) return;
    setState({ [k]: e.target.type === 'range' ? Number(e.target.value) : e.target.value });
    sync(k);
  });
  el.querySelector('.light-close').onclick = () => setOpen(false);
  el.querySelector('[data-act="reset"]').onclick = () => { reset(); sync(); };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el.hidden) setOpen(false);
  });

  return {
    toggle() { setOpen(el.hidden); },
    refresh() { if (!el.hidden) sync(); },
    get open() { return !el.hidden; },
  };
}
