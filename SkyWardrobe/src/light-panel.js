// 「自由光影」面板：直接编辑一份 lighting 状态，改完调用 onChange。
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

export function createLightPanel({ getState, setState, reset }) {
  const el = document.createElement('div');
  el.className = 'light-panel';
  el.hidden = true;
  el.innerHTML = `
    <div class="light-head">光影调节<button class="light-close" title="关闭" aria-label="关闭">×</button></div>
    ${ROWS.map((r) => `
      <div class="light-row"><label>${r.label}</label>
        <input data-k="${r.k}" ${r.color ? 'type="color"' : `type="range" min="${r.min}" max="${r.max}" step="${r.step}"`}>
        <span class="light-val" data-v="${r.k}"></span></div>`).join('')}
    <div class="light-actions"><button class="light-btn" data-act="reset">重置</button></div>`;
  document.body.append(el);

  const sync = () => {
    const s = getState();
    for (const r of ROWS) {
      el.querySelector(`input[data-k="${r.k}"]`).value = s[r.k];
      el.querySelector(`[data-v="${r.k}"]`).textContent = r.color ? s[r.k] : Math.round(s[r.k] * 100) / 100 + (r.unit ?? '');
    }
  };
  el.addEventListener('input', (e) => {
    const k = e.target.dataset.k;
    if (!k) return;
    setState({ [k]: e.target.type === 'range' ? Number(e.target.value) : e.target.value });
    sync();
  });
  el.querySelector('.light-close').onclick = () => { el.hidden = true; };
  el.querySelector('[data-act="reset"]').onclick = () => { reset(); sync(); };

  return {
    toggle() { el.hidden = !el.hidden; if (!el.hidden) sync(); },
    refresh() { if (!el.hidden) sync(); },
  };
}
