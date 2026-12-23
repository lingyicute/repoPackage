const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

// Login page shown in the client's WebView. Accounts are created in the admin console, never here.
export const loginPage = error => `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,interactive-widget=resizes-content">
<title>登录 梨のSky</title><style>
*{box-sizing:border-box}body{margin:0;background:white;color:#192534;font:16px/1.4 system-ui,sans-serif}
main{width:min(100%,400px);padding:16px;margin:auto;transform-origin:top center;overflow-wrap:anywhere}
h1{font-size:26px;line-height:1.25;margin:0 0 20px}form,label{display:grid;gap:14px;min-width:0}
label{gap:5px;font-size:14px;color:#485568}input,button{font:inherit;font-size:16px;width:100%;min-width:0;border-radius:7px;padding:10px 12px}
input{background:#fff;border:1px solid #cbd3dc;color:inherit}button{background:#1965da;border:0;color:white;cursor:pointer;font-weight:600;margin-top:5px}
:focus-visible{outline:2px solid #1965da;outline-offset:2px}button:active{background:#114aa5}
[role=alert]{font-size:14px;color:#b12432;margin:0 0 10px}
@media(max-height:360px){main{padding:8px 12px}h1{font-size:20px;margin-bottom:8px}form{gap:8px}label{gap:2px}input,button{padding:7px 9px}button{margin:0}}
@media(max-height:300px) and (min-width:400px){main{width:min(100%,680px)}form{grid-template-columns:1fr 1fr;align-items:end}button{grid-column:1/-1}}
@media(max-height:180px) and (min-width:400px){form{grid-template-columns:1fr 1fr .6fr}button{grid-column:auto}}
</style></head><body><main><h1>登录 梨のSky</h1>
${error ? `<p role="alert">${esc(error)}</p>` : ''}
<form method="post" action="/account/auth/sky_signin">
<label>账号<input name="username" autocomplete="username" autocapitalize="off" spellcheck="false" required></label>
<label>密码<input name="password" type="password" autocomplete="current-password" required></label>
<button type="submit">登录</button></form></main>
<script>
const panel=document.querySelector('main'), view=window.visualViewport;
const form=document.querySelector('form'), submit=form.querySelector('button');
let retry;
function ready(){clearTimeout(retry);submit.disabled=false;submit.textContent='登录'}
form.addEventListener('submit',event=>{
  if(submit.disabled){event.preventDefault();return}
  submit.disabled=true;submit.textContent='登录中…';
  retry=setTimeout(ready,15000);
});
addEventListener('pageshow',ready);
function fit(){
  const h=view?view.height:innerHeight, scale=Math.min(1,h/panel.offsetHeight);
  panel.style.transform='scale('+scale+')';
  panel.style.marginTop=Math.max(0,(h-panel.offsetHeight*scale)/2)+'px';
  document.body.style.height=h+'px';document.body.style.overflow='hidden';
}
fit();addEventListener('resize',fit);if(view)view.addEventListener('resize',fit);
</script></body></html>`

export const adminPage = (nonce = '') => `<!doctype html>
<html lang="zh-CN" data-theme="sky" data-mode="auto">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>梨のSky 控制台</title>
<style nonce="${esc(nonce)}">
:root {
  --md-sys-shape-xs: 8px;
  --md-sys-shape-sm: 12px;
  --md-sys-shape-md: 16px;
  --md-sys-shape-lg: 24px;
  --md-sys-shape-xl: 28px;
  --md-sys-shape-full: 9999px;
  --md-sys-motion: cubic-bezier(0.2, 0, 0, 1);

  /* Default Sky Cobalt Light */
  --md-primary: #395BA9;
  --md-on-primary: #FFFFFF;
  --md-primary-container: #DAE2FF;
  --md-on-primary-container: #001848;
  --md-secondary: #575E71;
  --md-on-secondary: #FFFFFF;
  --md-secondary-container: #DBE2F9;
  --md-on-secondary-container: #141B2C;
  --md-tertiary: #715573;
  --md-on-tertiary: #FFFFFF;
  --md-tertiary-container: #FCD7FB;
  --md-on-tertiary-container: #2A132D;
  --md-error: #BA1A1A;
  --md-on-error: #FFFFFF;
  --md-error-container: #FFDAD6;
  --md-on-error-container: #410002;
  --md-success: #1B6D3A;
  --md-success-container: #B9F0C4;
  --md-on-success-container: #00210D;

  --md-surface: #FAF8FF;
  --md-surface-container-lowest: #FFFFFF;
  --md-surface-container-low: #F4F3FA;
  --md-surface-container: #EEEDF4;
  --md-surface-container-high: #E8E7EF;
  --md-surface-container-highest: #E2E2E9;
  --md-on-surface: #1A1B21;
  --md-on-surface-variant: #44464F;
  --md-outline: #757780;
  --md-outline-variant: #C5C6D0;
  --md-inverse-surface: #2F3036;
  --md-inverse-on-surface: #F1F0F7;
  --md-shadow: rgba(16, 20, 40, 0.08);
}

/* Theme Palettes */
:root[data-theme="sakura"] {
  --md-primary: #984061;
  --md-primary-container: #FFD9E2;
  --md-on-primary-container: #3E001D;
  --md-secondary: #74565F;
  --md-secondary-container: #FFD9E2;
  --md-on-secondary-container: #2B151C;
  --md-tertiary: #7C5635;
  --md-tertiary-container: #FFDCC1;
  --md-on-tertiary-container: #2E1500;
  --md-surface: #FFF8F8;
  --md-surface-container-low: #FCF0F2;
  --md-surface-container: #F6EAEC;
  --md-surface-container-high: #F0E4E6;
  --md-surface-container-highest: #EAE0E1;
}
:root[data-theme="sage"] {
  --md-primary: #2B6B46;
  --md-primary-container: #AFF2C4;
  --md-on-primary-container: #002110;
  --md-secondary: #4F6354;
  --md-secondary-container: #D1E8D5;
  --md-on-secondary-container: #0C1F13;
  --md-tertiary: #3A6470;
  --md-tertiary-container: #BEEAF7;
  --md-on-tertiary-container: #001F27;
  --md-surface: #F6FBF4;
  --md-surface-container-low: #F0F5EE;
  --md-surface-container: #EAEFE8;
  --md-surface-container-high: #E5EAE3;
  --md-surface-container-highest: #DFE4DD;
}
:root[data-theme="amber"] {
  --md-primary: #825500;
  --md-primary-container: #FFDDB3;
  --md-on-primary-container: #291800;
  --md-secondary: #6F5B40;
  --md-secondary-container: #FADBBC;
  --md-on-secondary-container: #271904;
  --md-tertiary: #51643F;
  --md-tertiary-container: #D4EABB;
  --md-on-tertiary-container: #102004;
  --md-surface: #FFF8F4;
  --md-surface-container-low: #FAF2EA;
  --md-surface-container: #F4ECE4;
  --md-surface-container-high: #EFE7DF;
  --md-surface-container-highest: #E9E1D9;
}

/* Dark mode overrides */
@media (prefers-color-scheme: dark) {
  :root[data-mode="auto"] {
    --md-primary: #B2C5FF;
    --md-on-primary: #002C72;
    --md-primary-container: #1B428F;
    --md-on-primary-container: #DAE2FF;
    --md-secondary: #BFC6DC;
    --md-on-secondary: #293042;
    --md-secondary-container: #404659;
    --md-on-secondary-container: #DBE2F9;
    --md-tertiary: #DFBBDE;
    --md-on-tertiary: #402743;
    --md-tertiary-container: #583E5B;
    --md-on-tertiary-container: #FCD7FB;
    --md-error: #FFB4AB;
    --md-on-error: #690005;
    --md-error-container: #93000A;
    --md-on-error-container: #FFDAD6;
    --md-success: #82DB9C;
    --md-success-container: #005228;
    --md-on-success-container: #B9F0C4;
    --md-surface: #121318;
    --md-surface-container-lowest: #0D0E13;
    --md-surface-container-low: #1A1B21;
    --md-surface-container: #1E1F25;
    --md-surface-container-high: #282A30;
    --md-surface-container-highest: #33343B;
    --md-on-surface: #E3E2E9;
    --md-on-surface-variant: #C5C6D0;
    --md-outline: #8E9099;
    --md-outline-variant: #44464F;
    --md-inverse-surface: #E3E2E9;
    --md-inverse-on-surface: #2F3036;
    --md-shadow: rgba(0, 0, 0, 0.36);
  }
  :root[data-mode="auto"][data-theme="sakura"] {
    --md-primary: #FFB1C8; --md-on-primary: #5E1133; --md-primary-container: #7B2949; --md-on-primary-container: #FFD9E2;
    --md-secondary: #E3BDC6; --md-secondary-container: #5B3F47; --md-on-secondary-container: #FFD9E2;
    --md-tertiary: #EEBE94; --md-tertiary-container: #623F20; --md-on-tertiary-container: #FFDCC1;
    --md-surface: #191113; --md-surface-container-lowest: #140C0E; --md-surface-container-low: #22191B; --md-surface-container: #261D20; --md-surface-container-high: #31272A; --md-surface-container-highest: #3C3235;
  }
  :root[data-mode="auto"][data-theme="sage"] {
    --md-primary: #93D5A9; --md-on-primary: #00391D; --md-primary-container: #0C5230; --md-on-primary-container: #AFF2C4;
    --md-secondary: #B6CCB9; --md-secondary-container: #384B3D; --md-on-secondary-container: #D1E8D5;
    --md-tertiary: #A2CDDB; --md-tertiary-container: #214C57; --md-on-tertiary-container: #BEEAF7;
    --md-surface: #101511; --md-surface-container-lowest: #0B0F0C; --md-surface-container-low: #181D19; --md-surface-container: #1C211D; --md-surface-container-high: #272C27; --md-surface-container-highest: #313632;
  }
  :root[data-mode="auto"][data-theme="amber"] {
    --md-primary: #FFB951; --md-on-primary: #452B00; --md-primary-container: #633F00; --md-on-primary-container: #FFDDB3;
    --md-secondary: #DDC2A1; --md-secondary-container: #56442A; --md-on-secondary-container: #FADBBC;
    --md-tertiary: #B8CEA0; --md-tertiary-container: #3A4C2A; --md-on-tertiary-container: #D4EABB;
    --md-surface: #17130D; --md-surface-container-lowest: #120E08; --md-surface-container-low: #201B15; --md-surface-container: #241F18; --md-surface-container-high: #2F2922; --md-surface-container-highest: #3A342D;
  }
}

:root[data-mode="dark"] {
  --md-primary: #B2C5FF; --md-on-primary: #002C72; --md-primary-container: #1B428F; --md-on-primary-container: #DAE2FF;
  --md-secondary: #BFC6DC; --md-on-secondary: #293042; --md-secondary-container: #404659; --md-on-secondary-container: #DBE2F9;
  --md-tertiary: #DFBBDE; --md-on-tertiary: #402743; --md-tertiary-container: #583E5B; --md-on-tertiary-container: #FCD7FB;
  --md-error: #FFB4AB; --md-on-error: #690005; --md-error-container: #93000A; --md-on-error-container: #FFDAD6;
  --md-success: #82DB9C; --md-success-container: #005228; --md-on-success-container: #B9F0C4;
  --md-surface: #121318; --md-surface-container-lowest: #0D0E13; --md-surface-container-low: #1A1B21; --md-surface-container: #1E1F25; --md-surface-container-high: #282A30; --md-surface-container-highest: #33343B;
  --md-on-surface: #E3E2E9; --md-on-surface-variant: #C5C6D0; --md-outline: #8E9099; --md-outline-variant: #44464F;
  --md-inverse-surface: #E3E2E9; --md-inverse-on-surface: #2F3036; --md-shadow: rgba(0, 0, 0, 0.36);
}
:root[data-mode="dark"][data-theme="sakura"] {
  --md-primary: #FFB1C8; --md-on-primary: #5E1133; --md-primary-container: #7B2949; --md-on-primary-container: #FFD9E2;
  --md-secondary: #E3BDC6; --md-secondary-container: #5B3F47; --md-on-secondary-container: #FFD9E2;
  --md-tertiary: #EEBE94; --md-tertiary-container: #623F20; --md-on-tertiary-container: #FFDCC1;
  --md-surface: #191113; --md-surface-container-lowest: #140C0E; --md-surface-container-low: #22191B; --md-surface-container: #261D20; --md-surface-container-high: #31272A; --md-surface-container-highest: #3C3235;
}
:root[data-mode="dark"][data-theme="sage"] {
  --md-primary: #93D5A9; --md-on-primary: #00391D; --md-primary-container: #0C5230; --md-on-primary-container: #AFF2C4;
  --md-secondary: #B6CCB9; --md-secondary-container: #384B3D; --md-on-secondary-container: #D1E8D5;
  --md-tertiary: #A2CDDB; --md-tertiary-container: #214C57; --md-on-tertiary-container: #BEEAF7;
  --md-surface: #101511; --md-surface-container-lowest: #0B0F0C; --md-surface-container-low: #181D19; --md-surface-container: #1C211D; --md-surface-container-high: #272C27; --md-surface-container-highest: #313632;
}
:root[data-mode="dark"][data-theme="amber"] {
  --md-primary: #FFB951; --md-on-primary: #452B00; --md-primary-container: #633F00; --md-on-primary-container: #FFDDB3;
  --md-secondary: #DDC2A1; --md-secondary-container: #56442A; --md-on-secondary-container: #FADBBC;
  --md-tertiary: #B8CEA0; --md-tertiary-container: #3A4C2A; --md-on-tertiary-container: #D4EABB;
  --md-surface: #17130D; --md-surface-container-lowest: #120E08; --md-surface-container-low: #201B15; --md-surface-container: #241F18; --md-surface-container-high: #2F2922; --md-surface-container-highest: #3A342D;
}

* { box-sizing: border-box; }
html, body { height: 100%; }
body {
  margin: 0;
  background: var(--md-surface);
  color: var(--md-on-surface);
  font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Noto Sans SC", sans-serif;
  -webkit-font-smoothing: antialiased;
  transition: background-color .25s var(--md-motion), color .25s var(--md-motion);
}

svg.ic { width: 20px; height: 20px; fill: currentColor; flex-shrink: 0; }
svg.ic-sm { width: 16px; height: 16px; }
svg.ic-lg { width: 24px; height: 24px; }

/* App Shell */
.shell {
  display: grid;
  grid-template-columns: 88px 1fr;
  min-height: 100dvh;
}
.rail {
  position: sticky;
  top: 0;
  height: 100dvh;
  background: var(--md-surface-container-low);
  border-right: 1px solid var(--md-outline-variant);
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 16px 8px;
  gap: 12px;
  z-index: 20;
}
.rail-brand {
  width: 48px; height: 48px;
  border-radius: 16px;
  background: var(--md-primary-container);
  color: var(--md-on-primary-container);
  display: grid; place-items: center;
  font-weight: 800; font-size: 18px;
  margin-bottom: 8px;
}
.nav-item {
  width: 100%;
  border: 0;
  background: transparent;
  color: var(--md-on-surface-variant);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 4px 0;
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
}
.nav-pill {
  width: 56px; height: 32px;
  border-radius: var(--md-sys-shape-full);
  display: grid; place-items: center;
  transition: background-color .2s var(--md-motion), transform .15s var(--md-motion);
}
.nav-item:hover .nav-pill { background: color-mix(in srgb, var(--md-on-surface) 8%, transparent); }
.nav-item[aria-selected="true"] { color: var(--md-on-surface); }
.nav-item[aria-selected="true"] .nav-pill {
  background: var(--md-secondary-container);
  color: var(--md-on-secondary-container);
}
.rail-spacer { flex: 1; }

.workspace {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.topbar {
  position: sticky;
  top: 0;
  z-index: 15;
  background: color-mix(in srgb, var(--md-surface) 88%, transparent);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--md-outline-variant);
  padding: 12px 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.topbar-title { display: flex; align-items: center; gap: 12px; min-width: 0; }
.topbar h1 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.01em; }
.topbar-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

.palette-dots {
  display: flex; align-items: center; gap: 6px;
  background: var(--md-surface-container);
  padding: 4px 8px;
  border-radius: var(--md-sys-shape-full);
}
.dot {
  width: 20px; height: 20px; border-radius: 50%; border: 2px solid transparent;
  cursor: pointer; padding: 0; transition: transform .15s var(--md-motion);
}
.dot:hover { transform: scale(1.12); }
.dot[aria-pressed="true"] { border-color: var(--md-on-surface); transform: scale(1.1); }
.dot-sky { background: #395BA9; }
.dot-sakura { background: #984061; }
.dot-sage { background: #2B6B46; }
.dot-amber { background: #825500; }

.content {
  width: min(100%, 1120px);
  margin: 0 auto;
  padding: 20px 24px 88px;
  display: grid;
  gap: 20px;
}

.panel[hidden] { display: none; }

/* M3 Cards */
.card {
  background: var(--md-surface-container-low);
  border-radius: var(--md-sys-shape-xl);
  padding: 20px 24px;
  border: 1px solid color-mix(in srgb, var(--md-outline-variant) 55%, transparent);
}
.card-elevated {
  background: var(--md-surface-container);
  box-shadow: 0 2px 10px var(--md-shadow);
}
.card-hero {
  background: var(--md-primary-container);
  color: var(--md-on-primary-container);
  border: none;
}
.card-tertiary {
  background: var(--md-tertiary-container);
  color: var(--md-on-tertiary-container);
  border: none;
}
.card-head {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  margin-bottom: 14px;
}
.card-head h2, .card-head h3 { margin: 0; font-size: 18px; font-weight: 700; display: flex; align-items: center; gap: 8px; }
.sub { margin: 2px 0 0; font-size: 13px; color: var(--md-on-surface-variant); }
.card-hero .sub { color: color-mix(in srgb, var(--md-on-primary-container) 80%, transparent); }

/* M3 Chips & Badges */
.chip {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 4px 12px;
  border-radius: var(--md-sys-shape-xs);
  font-size: 12px; font-weight: 600;
  background: var(--md-surface-container-highest);
  color: var(--md-on-surface-variant);
}
.chip-pill { border-radius: var(--md-sys-shape-full); }
.chip-online { background: var(--md-success-container); color: var(--md-on-success-container); }
.chip-primary { background: var(--md-primary-container); color: var(--md-on-primary-container); }
.chip-tertiary { background: var(--md-tertiary-container); color: var(--md-on-tertiary-container); }

/* M3 Buttons */
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  height: 40px; padding: 0 20px;
  border-radius: var(--md-sys-shape-full);
  border: 0;
  font: inherit; font-weight: 600; font-size: 14px;
  cursor: pointer;
  white-space: nowrap;
  transition: filter .15s var(--md-motion), background-color .15s var(--md-motion), transform .1s var(--md-motion);
}
.btn:active:not(:disabled) { transform: scale(0.98); }
.btn:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-sm { height: 34px; padding: 0 14px; font-size: 13px; }
.btn-icon { width: 40px; padding: 0; }

.btn-filled { background: var(--md-primary); color: var(--md-on-primary); }
.btn-filled:hover:not(:disabled) { filter: brightness(1.08); }
.btn-tonal { background: var(--md-secondary-container); color: var(--md-on-secondary-container); }
.btn-tonal:hover:not(:disabled) { filter: brightness(0.96); }
.btn-outlined {
  background: transparent;
  color: var(--md-primary);
  border: 1px solid var(--md-outline);
}
.btn-outlined:hover:not(:disabled) { background: color-mix(in srgb, var(--md-primary) 8%, transparent); }
.btn-danger { background: var(--md-error-container); color: var(--md-on-error-container); }
.btn-danger:hover:not(:disabled) { filter: brightness(0.96); }
.btn-text { background: transparent; color: var(--md-primary); padding: 0 12px; }
.btn-text:hover:not(:disabled) { background: color-mix(in srgb, var(--md-primary) 8%, transparent); }

/* M3 Inputs */
.field { display: grid; gap: 6px; min-width: 0; }
.field-label { font-size: 12px; font-weight: 600; color: var(--md-on-surface-variant); padding-left: 4px; }
.input, .select, .textarea {
  width: 100%; min-width: 0;
  background: var(--md-surface-container-lowest);
  color: var(--md-on-surface);
  border: 1px solid var(--md-outline);
  border-radius: var(--md-sys-shape-sm);
  padding: 10px 14px;
  font: inherit; font-size: 14px;
  transition: border-color .15s, box-shadow .15s;
}
.input:focus, .select:focus, .textarea:focus {
  outline: none;
  border-color: var(--md-primary);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--md-primary) 24%, transparent);
}
.textarea { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; resize: vertical; }

.searchbar {
  display: flex; align-items: center; gap: 10px;
  height: 50px; padding: 0 16px;
  background: var(--md-surface-container-high);
  border-radius: var(--md-sys-shape-full);
  border: 1px solid transparent;
}
.searchbar:focus-within {
  border-color: var(--md-primary);
  background: var(--md-surface-container-lowest);
}
.searchbar input {
  flex: 1; min-width: 0; border: 0; background: transparent; color: var(--md-on-surface);
  font: inherit; font-size: 15px; outline: none;
}

/* Grids & Lists */
.stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 12px;
}
.stat-card {
  background: var(--md-surface-container);
  border-radius: var(--md-sys-shape-lg);
  padding: 16px 18px;
}
.stat-val { font-size: 26px; font-weight: 800; line-height: 1.2; margin-top: 4px; }

.radio-grid {
  display: grid;
  grid-template-columns: 1.15fr 0.85fr;
  gap: 16px;
  align-items: start;
}
.song-list {
  display: grid;
  gap: 6px;
  max-height: 430px;
  overflow-y: auto;
  padding-right: 4px;
}
.song-item {
  width: 100%;
  text-align: left;
  border: 1px solid transparent;
  background: var(--md-surface-container-lowest);
  color: var(--md-on-surface);
  border-radius: var(--md-sys-shape-md);
  padding: 10px 14px;
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  cursor: pointer;
  font: inherit;
  transition: background-color .15s, border-color .15s;
}
.song-item:hover { background: var(--md-surface-container-high); }
.song-item[aria-current="true"] {
  background: var(--md-primary-container);
  color: var(--md-on-primary-container);
  border-color: var(--md-primary);
}
.song-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.song-artist { font-size: 12px; color: var(--md-on-surface-variant); flex-shrink: 0; }
.song-item[aria-current="true"] .song-artist { color: inherit; opacity: 0.85; }

.song-detail {
  background: var(--md-surface-container);
  border-radius: var(--md-sys-shape-lg);
  padding: 18px;
  display: grid;
  gap: 14px;
}
.song-header { display: flex; gap: 14px; align-items: center; }
.song-cover {
  width: 72px; height: 72px;
  border-radius: var(--md-sys-shape-md);
  background: var(--md-surface-container-highest);
  object-fit: cover;
  display: grid; place-items: center;
  flex-shrink: 0;
  color: var(--md-on-surface-variant);
}
.lrc-preview {
  max-height: 150px;
  overflow-y: auto;
  background: var(--md-surface-container-lowest);
  border-radius: var(--md-sys-shape-sm);
  padding: 10px 12px;
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  color: var(--md-on-surface-variant);
  border: 1px solid var(--md-outline-variant);
}

.progress-track {
  height: 8px; border-radius: var(--md-sys-shape-full);
  background: color-mix(in srgb, var(--md-on-primary-container) 16%, transparent);
  overflow: hidden;
  margin-top: 10px;
}
.progress-bar {
  height: 100%; width: 0%;
  background: var(--md-primary);
  border-radius: var(--md-sys-shape-full);
  transition: width .3s var(--md-motion);
}

.user-list, .friend-list { display: grid; gap: 10px; }
.user-row {
  background: var(--md-surface-container-lowest);
  border-radius: var(--md-sys-shape-lg);
  padding: 14px 16px;
  border: 1px solid color-mix(in srgb, var(--md-outline-variant) 55%, transparent);
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
}
.user-meta { display: flex; align-items: center; gap: 12px; min-width: 0; }
.avatar {
  width: 42px; height: 42px; border-radius: 50%;
  background: var(--md-primary-container); color: var(--md-on-primary-container);
  display: grid; place-items: center; font-weight: 700; font-size: 16px; flex-shrink: 0;
  position: relative;
}
.avatar-dot {
  position: absolute; right: 0; bottom: 0;
  width: 11px; height: 11px; border-radius: 50%;
  background: #22c55e; border: 2px solid var(--md-surface-container-lowest);
}
.user-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.row-inline { display: flex; gap: 10px; flex-wrap: wrap; align-items: end; }
.row-inline > .field { flex: 1 1 190px; }

.slot-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(145px, 1fr));
  gap: 8px;
}
.slot-chip {
  background: var(--md-surface-container-lowest);
  border: 1px solid var(--md-outline-variant);
  border-radius: var(--md-sys-shape-sm);
  padding: 8px 10px;
  font-size: 12px;
}
.slot-chip b { display: block; color: var(--md-primary); font-size: 11px; text-transform: uppercase; }

/* Dialogs & Snackbar */
dialog {
  border: 0;
  border-radius: var(--md-sys-shape-xl);
  background: var(--md-surface-container-high);
  color: var(--md-on-surface);
  padding: 24px;
  width: min(94vw, 560px);
  box-shadow: 0 12px 32px var(--md-shadow);
}
dialog::backdrop { background: rgba(0, 0, 0, 0.45); backdrop-filter: blur(2px); }
.dlg-title { margin: 0 0 8px; font-size: 20px; font-weight: 700; }
.dlg-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; flex-wrap: wrap; }

.snackbar {
  position: fixed;
  left: 50%; bottom: 24px;
  transform: translate(-50%, 16px);
  background: var(--md-inverse-surface);
  color: var(--md-inverse-on-surface);
  padding: 12px 20px;
  border-radius: var(--md-sys-shape-sm);
  font-weight: 500;
  box-shadow: 0 6px 18px var(--md-shadow);
  opacity: 0; pointer-events: none;
  transition: opacity .2s, transform .2s var(--md-motion);
  z-index: 90;
  max-width: min(92vw, 520px);
}
.snackbar.show { opacity: 1; transform: translate(-50%, 0); }

:focus-visible { outline: 2px solid var(--md-primary); outline-offset: 2px; }

@media (max-width: 900px) {
  .radio-grid { grid-template-columns: 1fr; }
}
@media (max-width: 839px) {
  .shell { grid-template-columns: 1fr; }
  .rail {
    position: fixed; bottom: 0; top: auto; left: 0; right: 0;
    height: 68px; width: 100%;
    flex-direction: row; justify-content: space-around;
    border-right: 0; border-top: 1px solid var(--md-outline-variant);
    padding: 6px 8px;
  }
  .rail-brand, .rail-spacer { display: none; }
  .content { padding: 16px 14px 92px; }
  .topbar { padding: 10px 14px; }
  .snackbar { bottom: 82px; }
}
</style>
</head>
<body>
<div class="shell">
  <nav class="rail" aria-label="主导航">
    <div class="rail-brand" title="梨のSky">梨</div>
    <button class="nav-item" type="button" data-tab="radio" aria-selected="true">
      <span class="nav-pill"><svg class="ic" viewBox="0 0 24 24"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg></span>
      <span>点歌台</span>
    </button>
    <button class="nav-item" type="button" data-tab="users" aria-selected="false">
      <span class="nav-pill"><svg class="ic" viewBox="0 0 24 24"><path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5s-3 1.34-3 3 1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/></svg></span>
      <span>玩家装扮</span>
    </button>
    <button class="nav-item" type="button" data-tab="friends" aria-selected="false">
      <span class="nav-pill"><svg class="ic" viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg></span>
      <span>好友</span>
    </button>
    <div class="rail-spacer"></div>
  </nav>

  <div class="workspace">
    <header class="topbar">
      <div class="topbar-title">
        <h1>梨のSky 控制台</h1>
        <span class="chip chip-pill chip-primary" id="topOnlineChip">在线 0</span>
        <span class="chip chip-pill" id="topRadioChip">广播: 空闲</span>
      </div>
      <div class="topbar-actions">
        <div class="palette-dots" role="group" aria-label="Material You 主题色">
          <button class="dot dot-sky" type="button" data-palette="sky" aria-pressed="true" title="天际蓝"></button>
          <button class="dot dot-sakura" type="button" data-palette="sakura" aria-pressed="false" title="樱花粉"></button>
          <button class="dot dot-sage" type="button" data-palette="sage" aria-pressed="false" title="青草绿"></button>
          <button class="dot dot-amber" type="button" data-palette="amber" aria-pressed="false" title="烛火琥珀"></button>
        </div>
        <button class="btn btn-tonal btn-sm" type="button" id="modeToggle" title="切换浅色/深色">
          <svg class="ic ic-sm" viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 9 9c0-.46-.04-.92-.1-1.36a5.389 5.389 0 0 1-4.4 2.26 5.403 5.403 0 0 1-3.14-9.8c-.44-.06-.9-.1-1.36-.1z"/></svg>
          <span id="modeLabel">自动</span>
        </button>
      </div>
    </header>

    <main class="content">
      <!-- TAB 1: RADIO & MUSIC LIBRARY -->
      <section class="panel" id="panel-radio">
        <div class="card card-hero" id="radioStatusCard">
          <div class="card-head">
            <div>
              <h2 id="radioPhaseTitle">电台广播 · 空闲</h2>
              <p class="sub" id="radioPhaseSub">从下方曲库选择歌曲或粘贴 HTTPS 直链即可同步广播给全房在线玩家</p>
            </div>
            <button class="btn btn-danger btn-sm" type="button" id="stopRadioBtn" disabled>停止广播</button>
          </div>
          <div class="progress-track"><div class="progress-bar" id="radioProgress"></div></div>
        </div>

        <div class="card" style="margin-top:16px">
          <div class="card-head">
            <div>
              <h3>曲库点歌 · musicdb.92li.uk</h3>
              <p class="sub">自动拉取 list.txt 目录，按目录读取 info.json 歌曲文件名与 lyric.lrc 歌词</p>
            </div>
            <div style="display:flex;gap:8px;align-items:center">
              <span class="chip chip-pill" id="libCountChip">未加载</span>
              <button class="btn btn-tonal btn-sm" type="button" id="reloadLibBtn">刷新曲库</button>
            </div>
          </div>

          <div class="searchbar" style="margin-bottom:14px">
            <svg class="ic" viewBox="0 0 24 24"><path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>
            <input id="libSearch" type="search" placeholder="搜索歌名或歌手（支持实时过滤全部曲库）" autocomplete="off" spellcheck="false">
            <button class="btn btn-text btn-sm" type="button" id="clearSearchBtn" hidden>清除</button>
          </div>

          <div id="libError" class="card" style="display:none;background:var(--md-error-container);color:var(--md-on-error-container);margin-bottom:12px"></div>

          <div class="radio-grid">
            <div>
              <div class="song-list" id="songList" role="listbox" aria-label="歌曲库列表"></div>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;gap:8px">
                <span class="sub" id="libPageInfo"></span>
                <button class="btn btn-outlined btn-sm" type="button" id="showMoreBtn" hidden>显示更多</button>
              </div>
            </div>

            <div class="song-detail" id="songDetail">
              <div class="sub" id="songEmptyHint">点击左侧任意歌曲，将获取 info.json 中的音频文件与 lyric.lrc 歌词。</div>
              <div id="songMetaBox" hidden>
                <div class="song-header">
                  <div class="song-cover" id="songCoverWrap">
                    <svg class="ic ic-lg" viewBox="0 0 24 24"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg>
                  </div>
                  <div style="min-width:0">
                    <div id="songTitle" style="font-weight:700;font-size:16px;overflow-wrap:anywhere"></div>
                    <div id="songAuthor" class="sub"></div>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
                      <span class="chip" id="songAudioFile"></span>
                      <span class="chip" id="songDuration"></span>
                      <span class="chip" id="songLrcStat"></span>
                    </div>
                  </div>
                </div>
                <audio id="songPreviewAudio" controls preload="none" style="width:100%;margin-top:12px"></audio>
                <div class="lrc-preview" id="songLrcPreview" style="margin-top:10px"></div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
                  <button class="btn btn-filled" type="button" id="playLibSongBtn">立即点歌广播</button>
                  <button class="btn btn-tonal" type="button" id="fillFormBtn">填入下方表单</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="card" style="margin-top:16px">
          <div class="card-head">
            <div>
              <h3>手动 / 自定义直链广播</h3>
              <p class="sub">支持任意 HTTPS 音频直链（最大 64 MiB）与可选 UTF-8 LRC 歌词（最大 48 KiB）</p>
            </div>
          </div>
          <form id="radioForm" style="display:grid;gap:12px">
            <label class="field">
              <span class="field-label">HTTPS 歌曲直链</span>
              <input class="input" id="songUrl" type="url" required maxlength="4096" placeholder="https://example.com/song.mp3">
            </label>
            <div class="row-inline">
              <label class="field">
                <span class="field-label">导入本地 .lrc 文件（可选，覆盖下方歌词文本框）</span>
                <input class="input" id="lyricsFile" type="file" accept=".lrc,text/plain">
              </label>
              <label class="field">
                <span class="field-label">广播显示标题（可选）</span>
                <input class="input" id="customTitle" maxlength="120" placeholder="例如：7 - 陈奕迅">
              </label>
            </div>
            <label class="field">
              <span class="field-label">歌词内容（UTF-8 LRC，可选）</span>
              <textarea class="textarea" id="lyricsText" rows="4" placeholder="[00:00.00] 歌词内容..."></textarea>
            </label>
            <div style="display:flex;gap:10px;flex-wrap:wrap">
              <button class="btn btn-filled" type="submit" id="publishManualBtn">发布广播</button>
              <button class="btn btn-text" type="button" id="clearManualBtn">清空表单</button>
            </div>
          </form>
        </div>
      </section>

      <!-- TAB 2: USERS & OUTFIT COPY/PASTE -->
      <section class="panel" id="panel-users" hidden>
        <div class="stats-grid">
          <div class="stat-card">
            <div class="sub">注册玩家总数</div>
            <div class="stat-val" id="statTotalUsers">0</div>
          </div>
          <div class="stat-card">
            <div class="sub">当前房间在线</div>
            <div class="stat-val" id="statOnlineUsers">0</div>
          </div>
          <div class="stat-card">
            <div class="sub">已同步装扮玩家</div>
            <div class="stat-val" id="statSavedOutfits">0</div>
          </div>
        </div>

        <div class="card card-tertiary" id="outfitBufferBanner" style="margin-top:16px" hidden>
          <div class="card-head" style="margin-bottom:6px">
            <div>
              <h3>装扮暂存槽已就绪</h3>
              <p class="sub" id="outfitBufferDesc" style="color:inherit;opacity:0.9"></p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="btn btn-tonal btn-sm" type="button" id="viewBufferBtn">查看 JSON</button>
              <button class="btn btn-outlined btn-sm" type="button" id="clearBufferBtn">清空暂存</button>
            </div>
          </div>
        </div>

        <div class="card" style="margin-top:16px">
          <div class="card-head">
            <div>
              <h3>创建玩家账号</h3>
              <p class="sub">邀请制准入：只有此处创建的账号可从客户端网页登录</p>
            </div>
          </div>
          <form id="createUserForm" class="row-inline">
            <label class="field">
              <span class="field-label">用户名（3–32 位字母/数字/_.-）</span>
              <input class="input" id="newUserName" required minlength="3" maxlength="32" pattern="[A-Za-z0-9_.-]{3,32}" autocomplete="off">
            </label>
            <label class="field">
              <span class="field-label">初始密码（8–128 位）</span>
              <input class="input" id="newUserPass" type="password" required minlength="8" maxlength="128" autocomplete="new-password">
            </label>
            <button class="btn btn-filled" type="submit">创建用户</button>
          </form>
        </div>

        <div class="card" style="margin-top:16px">
          <div class="card-head">
            <div>
              <h3>玩家列表与装扮管理</h3>
              <p class="sub">支持复制任意玩家装扮定义（同步写入剪贴板与浏览器暂存），并随时粘贴恢复到任意玩家</p>
            </div>
          </div>
          <div class="searchbar" style="margin-bottom:14px">
            <svg class="ic" viewBox="0 0 24 24"><path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>
            <input id="userSearch" type="search" placeholder="筛选玩家用户名…" autocomplete="off" spellcheck="false">
          </div>
          <div class="user-list" id="usersList"></div>
        </div>
      </section>

      <!-- TAB 3: FRIENDS -->
      <section class="panel" id="panel-friends" hidden>
        <div class="card">
          <div class="card-head">
            <div>
              <h3>配对好友关系</h3>
              <p class="sub">双方立刻互通星盘与全套 75 项永久好友动作能力</p>
            </div>
          </div>
          <form id="friendForm" class="row-inline">
            <label class="field">
              <span class="field-label">玩家 A</span>
              <select class="select" id="friendA"></select>
            </label>
            <label class="field">
              <span class="field-label">玩家 B</span>
              <select class="select" id="friendB"></select>
            </label>
            <button class="btn btn-filled" type="submit">加为好友</button>
          </form>
        </div>

        <div class="card" style="margin-top:16px">
          <div class="card-head">
            <div>
              <h3>现有好友关系</h3>
              <p class="sub" id="friendsCountSub">共 0 对好友</p>
            </div>
          </div>
          <div class="friend-list" id="friendsList"></div>
        </div>
      </section>
    </main>
  </div>
</div>

<!-- Dialogs -->
<dialog id="pwDialog">
  <h3 class="dlg-title">修改玩家密码</h3>
  <p class="sub" id="pwDialogTarget"></p>
  <form id="pwForm" style="margin-top:14px;display:grid;gap:12px">
    <label class="field">
      <span class="field-label">新密码（8–128 位，修改后将立即踢出当前在线会话）</span>
      <input class="input" id="pwInput" type="password" required minlength="8" maxlength="128" autocomplete="new-password">
    </label>
    <div class="dlg-actions">
      <button class="btn btn-text" type="button" data-close="pwDialog">取消</button>
      <button class="btn btn-filled" type="submit">确认修改</button>
    </div>
  </form>
</dialog>

<dialog id="confirmDialog">
  <h3 class="dlg-title" id="confirmTitle">确认操作</h3>
  <p class="sub" id="confirmBody" style="font-size:14px;margin-top:8px"></p>
  <div class="dlg-actions">
    <button class="btn btn-text" type="button" data-close="confirmDialog">取消</button>
    <button class="btn btn-danger" type="button" id="confirmOkBtn">确认</button>
  </div>
</dialog>

<dialog id="outfitDialog">
  <h3 class="dlg-title" id="outfitDlgTitle">粘贴并恢复玩家装扮定义</h3>
  <p class="sub" id="outfitDlgSub"></p>
  <div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0">
    <button class="btn btn-tonal btn-sm" type="button" id="useBufferBtn">填入暂存装扮</button>
    <button class="btn btn-outlined btn-sm" type="button" id="readClipBtn">从系统剪贴板读取</button>
    <label class="btn btn-outlined btn-sm" style="cursor:pointer">
      导入 .json
      <input type="file" id="importOutfitFile" accept=".json,application/json" hidden>
    </label>
    <button class="btn btn-text btn-sm" type="button" id="downloadOutfitBtn">下载为 JSON</button>
  </div>
  <label class="field">
    <span class="field-label">装扮定义 JSON（支持直接粘贴先前复制的 JSON）</span>
    <textarea class="textarea" id="outfitJsonInput" rows="7" placeholder='{"format":"sky-outfit-v1","outfit":{"body":{"id":...},...}}'></textarea>
  </label>
  <div id="outfitPreviewBox" style="margin-top:12px"></div>
  <div class="dlg-actions">
    <button class="btn btn-danger btn-sm" type="button" id="resetOutfitBtn" style="margin-right:auto">重置为默认装扮</button>
    <button class="btn btn-text" type="button" data-close="outfitDialog">取消</button>
    <button class="btn btn-filled" type="button" id="applyOutfitBtn">确认恢复装扮</button>
  </div>
</dialog>

<div class="snackbar" id="snackbar" role="status" aria-live="polite"></div>

<script nonce="${esc(nonce)}">
(() => {
  const MUSICDB_ORIGIN = 'https://musicdb.92li.uk';
  const BUFFER_KEY = 'sky_admin_outfit_buffer_v1';
  const THEME_KEY = 'sky_admin_theme_v1';
  const MODE_KEY = 'sky_admin_mode_v1';
  const OUTFIT_SLOTS = ['body', 'wing', 'hair', 'mask', 'neck', 'feet', 'horn', 'face', 'prop', 'hat'];
  const SLOT_LABELS = {
    body: '裤子/身体', wing: '斗篷/翼', hair: '发型', mask: '面具', neck: '项链/围巾',
    feet: '鞋子', horn: '头饰/角', face: '脸饰', prop: '背饰/道具', hat: '帽子'
  };

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let snackTimer;
  function toast(msg) {
    const el = $('snackbar');
    el.textContent = String(msg || '');
    el.classList.add('show');
    clearTimeout(snackTimer);
    snackTimer = setTimeout(() => el.classList.remove('show'), 3200);
  }

  async function api(method, path, body) {
    const res = await fetch('/admin/api/' + path, {
      method,
      headers: method === 'GET' ? {} : { 'content-type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {})
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) throw new Error(data?.error || '请求失败，请检查网络或刷新重试');
    return data;
  }

  // Theme & Mode
  const root = document.documentElement;
  const savedTheme = localStorage.getItem(THEME_KEY);
  const savedMode = localStorage.getItem(MODE_KEY);
  function setTheme(theme) {
    const t = ['sky', 'sakura', 'sage', 'amber'].includes(theme) ? theme : 'sky';
    root.dataset.theme = t;
    localStorage.setItem(THEME_KEY, t);
    document.querySelectorAll('[data-palette]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.palette === t)));
  }
  function setMode(mode) {
    const m = ['auto', 'light', 'dark'].includes(mode) ? mode : 'auto';
    root.dataset.mode = m;
    localStorage.setItem(MODE_KEY, m);
    $('modeLabel').textContent = m === 'auto' ? '自动' : m === 'dark' ? '深色' : '浅色';
  }
  if (savedTheme) setTheme(savedTheme);
  if (savedMode) setMode(savedMode);
  document.querySelectorAll('[data-palette]').forEach(btn => {
    btn.addEventListener('click', () => setTheme(btn.dataset.palette));
  });
  $('modeToggle').addEventListener('click', () => {
    const order = ['auto', 'dark', 'light'];
    const next = order[(order.indexOf(root.dataset.mode || 'auto') + 1) % order.length];
    setMode(next);
  });

  // Navigation Tabs
  let currentTab = 'radio';
  function switchTab(tab) {
    currentTab = tab;
    document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    document.querySelectorAll('.panel').forEach(p => { p.hidden = p.id !== 'panel-' + tab; });
  }
  document.querySelectorAll('[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Dialog close buttons
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => $(btn.dataset.close).close());
  });

  function openConfirm({ title, body, okLabel = '确认', onConfirm }) {
    $('confirmTitle').textContent = title;
    $('confirmBody').textContent = body;
    const okBtn = $('confirmOkBtn');
    okBtn.textContent = okLabel;
    const handler = async () => {
      okBtn.disabled = true;
      try {
        await onConfirm();
        $('confirmDialog').close();
      } catch (e) {
        toast(e.message);
      } finally {
        okBtn.disabled = false;
      }
    };
    okBtn.onclick = handler;
    $('confirmDialog').showModal();
  }

  // State: Users & Friends
  let state = { users: [], friends: [] };
  let radioState = { phase: '空闲' };

  function renderState() {
    const users = state.users || [];
    const friends = state.friends || [];
    const nameMap = Object.fromEntries(users.map(u => [u.id, u.name]));
    const onlineCount = users.filter(u => u.online).length;
    const savedOutfitCount = users.filter(u => u.hasOutfit).length;

    $('topOnlineChip').textContent = '在线 ' + onlineCount;
    $('statTotalUsers').textContent = String(users.length);
    $('statOnlineUsers').textContent = String(onlineCount);
    $('statSavedOutfits').textContent = String(savedOutfitCount);
    $('friendsCountSub').textContent = '共 ' + friends.length + ' 对好友';

    const q = $('userSearch').value.trim().toLowerCase();
    const filteredUsers = q ? users.filter(u => u.name.toLowerCase().includes(q)) : users;

    const usersBox = $('usersList');
    if (!filteredUsers.length) {
      usersBox.innerHTML = '<div class="sub" style="padding:12px 4px">' + (users.length ? '没有匹配该关键字的玩家' : '还没有玩家账号，请先在上方创建') + '</div>';
    } else {
      usersBox.innerHTML = filteredUsers.map(u => {
        const initial = esc(Array.from(u.name)[0] || '?').toUpperCase();
        return '<div class="user-row" data-uid="' + esc(u.id) + '" data-uname="' + esc(u.name) + '">' +
          '<div class="user-meta">' +
            '<div class="avatar">' + initial + (u.online ? '<span class="avatar-dot" title="在线"></span>' : '') + '</div>' +
            '<div style="min-width:0">' +
              '<div style="font-weight:700;font-size:15px;overflow-wrap:anywhere">' + esc(u.name) + '</div>' +
              '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">' +
                (u.online ? '<span class="chip chip-online">● 房间在线</span>' : '<span class="chip">离线</span>') +
                (u.hasOutfit ? '<span class="chip chip-primary">已保存装扮</span>' : '<span class="chip">默认装扮</span>') +
                '<span class="chip">好友 ' + Number(u.friendCount || 0) + '</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="user-actions">' +
            '<button class="btn btn-tonal btn-sm" type="button" data-act="copy-outfit">复制装扮</button>' +
            '<button class="btn btn-outlined btn-sm" type="button" data-act="paste-outfit">粘贴恢复</button>' +
            '<button class="btn btn-text btn-sm" type="button" data-act="password">改密码</button>' +
            '<button class="btn btn-danger btn-sm" type="button" data-act="delete-user">删除</button>' +
          '</div>' +
        '</div>';
      }).join('');
    }

    const opts = users.map(u => '<option value="' + esc(u.id) + '">' + esc(u.name) + '</option>').join('');
    const prevA = $('friendA').value, prevB = $('friendB').value;
    $('friendA').innerHTML = opts;
    $('friendB').innerHTML = opts;
    if (users.some(u => u.id === prevA)) $('friendA').value = prevA;
    if (users.some(u => u.id === prevB)) $('friendB').value = prevB;
    else if (users.length > 1 && $('friendA').value === $('friendB').value) $('friendB').value = users[1].id;

    const frBox = $('friendsList');
    if (!friends.length) {
      frBox.innerHTML = '<div class="sub" style="padding:8px 4px">暂无好友配对</div>';
    } else {
      frBox.innerHTML = friends.map(([a, b]) =>
        '<div class="user-row" data-fa="' + esc(a) + '" data-fb="' + esc(b) + '">' +
          '<div style="font-weight:600">' + esc(nameMap[a] || a) + ' <span style="opacity:.55">↔</span> ' + esc(nameMap[b] || b) + '</div>' +
          '<button class="btn btn-outlined btn-sm" type="button" data-act="unfriend">解除好友</button>' +
        '</div>'
      ).join('');
    }
  }

  async function loadState() {
    state = await api('GET', 'state');
    renderState();
  }

  $('userSearch').addEventListener('input', renderState);

  $('createUserForm').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('newUserName').value.trim();
    const password = $('newUserPass').value;
    try {
      await api('POST', 'user', { name, password });
      $('newUserName').value = '';
      $('newUserPass').value = '';
      await loadState();
      toast('已创建玩家 ' + name);
    } catch (err) {
      toast(err.message);
    }
  });

  $('friendForm').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await api('POST', 'friend', { a: $('friendA').value, b: $('friendB').value });
      await loadState();
      toast('好友配对成功');
    } catch (err) {
      toast(err.message);
    }
  });

  $('friendsList').addEventListener('click', e => {
    const btn = e.target.closest('[data-act="unfriend"]');
    if (!btn) return;
    const row = btn.closest('[data-fa]');
    const a = row.dataset.fa, b = row.dataset.fb;
    openConfirm({
      title: '解除好友关系',
      body: '确定要解除这两位玩家的好友关系吗？',
      okLabel: '解除',
      onConfirm: async () => {
        await api('DELETE', 'friend', { a, b });
        await loadState();
        toast('已解除好友关系');
      }
    });
  });

  // Outfit Buffer + Copy/Paste Restore
  function getBufferedOutfit() {
    try {
      const raw = localStorage.getItem(BUFFER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }
  function setBufferedOutfit(payload) {
    try { localStorage.setItem(BUFFER_KEY, JSON.stringify(payload)); } catch {}
    renderOutfitBuffer();
  }
  function renderOutfitBuffer() {
    const buf = getBufferedOutfit();
    const banner = $('outfitBufferBanner');
    if (!buf || !buf.outfit) {
      banner.hidden = true;
      return;
    }
    banner.hidden = false;
    const when = buf.copiedAt ? new Date(buf.copiedAt).toLocaleString() : '刚刚';
    const tag = buf.saved === false ? '（默认装扮）' : '';
    $('outfitBufferDesc').textContent = '来源：' + (buf.sourceName || '未知玩家') + tag + ' · 复制于 ' + when + ' · 可直接点击任意玩家的「粘贴恢复」';
  }

  async function writeClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try { await navigator.clipboard.writeText(text); return true; } catch {}
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    ta.remove();
    return ok;
  }

  function extractOutfitPreview(text) {
    if (!text.trim()) return { ok: false, error: '请先粘贴或填入装扮定义 JSON' };
    let parsed;
    try { parsed = JSON.parse(text); } catch { return { ok: false, error: 'JSON 语法无效，请检查括号与引号' }; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, error: '顶层必须是 JSON 对象' };
    const outfit = parsed.outfit && typeof parsed.outfit === 'object' ? parsed.outfit
      : parsed.set_outfit && typeof parsed.set_outfit === 'object' ? parsed.set_outfit : parsed;
    for (const slot of OUTFIT_SLOTS) {
      if (!outfit[slot] || typeof outfit[slot] !== 'object' || !Number.isInteger(outfit[slot].id)) {
        return { ok: false, error: '缺少合法槽位: ' + slot + '（需要完整 10 槽装扮定义）' };
      }
    }
    return { ok: true, outfit, sourceName: parsed.sourceName || '' };
  }

  function renderOutfitPreview() {
    const box = $('outfitPreviewBox');
    const info = extractOutfitPreview($('outfitJsonInput').value);
    if (!info.ok) {
      box.innerHTML = '<div class="chip" style="background:var(--md-error-container);color:var(--md-on-error-container)">' + esc(info.error) + '</div>';
      $('applyOutfitBtn').disabled = true;
      return;
    }
    $('applyOutfitBtn').disabled = false;
    const o = info.outfit;
    const chips = OUTFIT_SLOTS.map(s =>
      '<div class="slot-chip"><b>' + esc(SLOT_LABELS[s] || s) + '</b>ID: ' + esc(o[s].id) + '</div>'
    ).join('');
    const meta = '身高 ' + Number(o.height || 0).toFixed(2) + ' · 体型 ' + Number(o.scale || 0).toFixed(2) +
      ' · 声音 ' + Number(o.voice || 0) + ' · 站姿 ' + Number(o.attitude || 0);
    box.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:6px">' +
        '<span class="chip chip-online">✓ 装扮定义有效' + (info.sourceName ? ' · 来自 ' + esc(info.sourceName) : '') + '</span>' +
        '<span class="sub">' + esc(meta) + '</span>' +
      '</div>' +
      '<div class="slot-grid">' + chips + '</div>';
  }

  let outfitTarget = null;
  let pwTarget = null;

  $('usersList').addEventListener('click', async e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const row = btn.closest('[data-uid]');
    const uid = row.dataset.uid, uname = row.dataset.uname;
    const act = btn.dataset.act;

    if (act === 'copy-outfit') {
      try {
        const res = await api('GET', 'outfit?id=' + encodeURIComponent(uid));
        const bundle = {
          format: 'sky-outfit-v1',
          sourceId: res.id,
          sourceName: res.name,
          saved: res.saved,
          copiedAt: new Date().toISOString(),
          outfit: res.outfit
        };
        const jsonText = JSON.stringify(bundle, null, 2);
        setBufferedOutfit(bundle);
        const copied = await writeClipboard(jsonText);
        if (copied) {
          toast(res.saved ? '已复制「' + res.name + '」的装扮定义到剪贴板并暂存' : '该玩家尚未保存自定义装扮，已复制默认装扮并暂存');
        } else {
          toast('已将「' + res.name + '」的装扮写入浏览器暂存槽（系统剪贴板受限，可在粘贴弹窗查看/下载）');
        }
      } catch (err) {
        toast(err.message);
      }
    } else if (act === 'paste-outfit') {
      outfitTarget = { id: uid, name: uname };
      $('outfitDlgTitle').textContent = '恢复装扮 → ' + uname;
      $('outfitDlgSub').textContent = '粘贴先前复制的装扮定义 JSON 并应用到该玩家账号，在线好友的星盘雕像会同步刷新。';
      const buf = getBufferedOutfit();
      $('outfitJsonInput').value = buf ? JSON.stringify(buf, null, 2) : '';
      $('useBufferBtn').disabled = !buf;
      renderOutfitPreview();
      $('outfitDialog').showModal();
    } else if (act === 'password') {
      pwTarget = { id: uid, name: uname };
      $('pwDialogTarget').textContent = '目标玩家：' + uname;
      $('pwInput').value = '';
      $('pwDialog').showModal();
    } else if (act === 'delete-user') {
      openConfirm({
        title: '删除玩家账号',
        body: '确定要永久删除「' + uname + '」及其所有好友关系和装扮存档吗？',
        okLabel: '删除账号',
        onConfirm: async () => {
          await api('DELETE', 'user', { id: uid });
          await loadState();
          toast('已删除玩家 ' + uname);
        }
      });
    }
  });

  $('viewBufferBtn').addEventListener('click', () => {
    const buf = getBufferedOutfit();
    if (!buf) return;
    const firstUser = state.users[0] || { id: '', name: '未选择玩家' };
    outfitTarget = state.users.length ? { id: firstUser.id, name: firstUser.name } : null;
    $('outfitDlgTitle').textContent = outfitTarget ? '查看暂存装扮（可恢复至 ' + outfitTarget.name + '）' : '查看暂存装扮';
    $('outfitDlgSub').textContent = '下方为当前浏览器暂存的装扮定义 JSON。';
    $('outfitJsonInput').value = JSON.stringify(buf, null, 2);
    $('useBufferBtn').disabled = false;
    $('applyOutfitBtn').style.display = outfitTarget ? '' : 'none';
    $('resetOutfitBtn').style.display = outfitTarget ? '' : 'none';
    renderOutfitPreview();
    $('outfitDialog').showModal();
  });

  $('clearBufferBtn').addEventListener('click', () => {
    localStorage.removeItem(BUFFER_KEY);
    renderOutfitBuffer();
    toast('已清空暂存装扮');
  });

  $('outfitJsonInput').addEventListener('input', renderOutfitPreview);
  $('useBufferBtn').addEventListener('click', () => {
    const buf = getBufferedOutfit();
    if (!buf) return toast('暂存槽为空');
    $('outfitJsonInput').value = JSON.stringify(buf, null, 2);
    renderOutfitPreview();
  });
  $('readClipBtn').addEventListener('click', async () => {
    if (!navigator.clipboard?.readText) return toast('当前环境不支持读取系统剪贴板，请直接在文本框中 Ctrl+V 粘贴');
    try {
      const txt = await navigator.clipboard.readText();
      $('outfitJsonInput').value = txt;
      renderOutfitPreview();
    } catch {
      toast('剪贴板读取被拒绝，请直接手动粘贴');
    }
  });
  $('importOutfitFile').addEventListener('change', async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 32768) return toast('文件过大（超过 32 KiB）');
    try {
      $('outfitJsonInput').value = await file.text();
      renderOutfitPreview();
    } catch { toast('读取文件失败'); }
    e.target.value = '';
  });
  $('downloadOutfitBtn').addEventListener('click', () => {
    const info = extractOutfitPreview($('outfitJsonInput').value);
    if (!info.ok) return toast(info.error);
    const blob = new Blob([$('outfitJsonInput').value], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'sky-outfit-' + (info.sourceName || 'export').replace(/[^\\w.-]+/g, '_') + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('applyOutfitBtn').addEventListener('click', async () => {
    if (!outfitTarget) return;
    const info = extractOutfitPreview($('outfitJsonInput').value);
    if (!info.ok) return toast(info.error);
    $('applyOutfitBtn').disabled = true;
    try {
      await api('POST', 'outfit', { id: outfitTarget.id, outfit: info.outfit });
      $('outfitDialog').close();
      await loadState();
      toast('已恢复「' + outfitTarget.name + '」的装扮定义');
    } catch (err) {
      toast(err.message);
    } finally {
      $('applyOutfitBtn').disabled = false;
    }
  });
  $('resetOutfitBtn').addEventListener('click', async () => {
    if (!outfitTarget) return;
    try {
      await api('DELETE', 'outfit', { id: outfitTarget.id });
      $('outfitDialog').close();
      await loadState();
      toast('已将「' + outfitTarget.name + '」重置为未同步默认装扮');
    } catch (err) {
      toast(err.message);
    }
  });
  $('outfitDialog').addEventListener('close', () => {
    $('applyOutfitBtn').style.display = '';
    $('resetOutfitBtn').style.display = '';
  });

  $('pwForm').addEventListener('submit', async e => {
    e.preventDefault();
    if (!pwTarget) return;
    try {
      await api('POST', 'password', { id: pwTarget.id, password: $('pwInput').value });
      $('pwDialog').close();
      await loadState();
      toast('已修改「' + pwTarget.name + '」的密码并吊销旧会话');
    } catch (err) {
      toast(err.message);
    }
  });

  // Radio Status
  function renderRadioStatus(r) {
    radioState = r || { phase: '空闲' };
    const track = r.title ? (r.artist ? r.title + ' - ' + r.artist : r.title) : '';
    const detail = r.total ? '就绪 ' + r.ready + '/' + r.total + ' · 结束 ' + r.done + '/' + r.total : '当前无进行中的广播';
    $('radioPhaseTitle').textContent = '电台广播 · ' + r.phase + (track ? '（' + track + '）' : '');
    $('radioPhaseSub').textContent = detail;
    $('topRadioChip').textContent = '广播: ' + r.phase + (r.total ? ' ' + r.ready + '/' + r.total : '');
    $('stopRadioBtn').disabled = !r.total;
    const pct = r.total ? Math.round(((r.phase === '播放中' ? r.total : r.ready) / r.total) * 100) : 0;
    $('radioProgress').style.width = pct + '%';
  }

  async function refreshRadio() {
    try {
      const r = await api('GET', 'radio');
      renderRadioStatus(r);
    } catch {
      $('topRadioChip').textContent = '广播: 状态异常';
    }
  }

  $('stopRadioBtn').addEventListener('click', async () => {
    try {
      renderRadioStatus(await api('DELETE', 'radio', {}));
      toast('已停止广播');
    } catch (err) { toast(err.message); }
  });

  // Music Library (musicdb.92li.uk)
  let catalog = [];
  let filteredCatalog = [];
  let visibleLimit = 60;
  let selectedDir = null;
  let selectedSong = null;

  function safeRelUrl(dir, rel) {
    if (typeof rel !== 'string' || !rel.trim()) return null;
    const cleaned = rel.trim();
    if (cleaned.startsWith('/') || cleaned.includes('\\\\') || /[\\x00-\\x1f\\x7f]/.test(cleaned)) return null;
    const segs = cleaned.split('/');
    if (segs.some(s => !s || s === '.' || s === '..')) return null;
    const built = MUSICDB_ORIGIN + '/' + encodeURIComponent(dir) + '/' + segs.map(encodeURIComponent).join('/');
    try {
      const u = new URL(built);
      return u.origin === MUSICDB_ORIGIN ? u.href : null;
    } catch { return null; }
  }

  function trimLrcToLimit(text, maxBytes = 49152) {
    const enc = new TextEncoder();
    if (enc.encode(text).length <= maxBytes) return { text, trimmed: false };
    const lines = text.split(/\\r?\\n/);
    let out = '';
    for (const line of lines) {
      const candidate = out ? out + '\\n' + line : line;
      if (enc.encode(candidate).length > maxBytes) break;
      out = candidate;
    }
    return { text: out, trimmed: true };
  }

  function renderSongList() {
    const q = $('libSearch').value.trim().toLowerCase();
    $('clearSearchBtn').hidden = !q;
    filteredCatalog = q ? catalog.filter(item => item.lower.includes(q)) : catalog;
    const slice = filteredCatalog.slice(0, visibleLimit);
    const listEl = $('songList');
    if (!catalog.length) {
      listEl.innerHTML = '<div class="sub" style="padding:12px">曲库暂无数据</div>';
    } else if (!slice.length) {
      listEl.innerHTML = '<div class="sub" style="padding:12px">未找到匹配“' + esc(q) + '”的歌曲</div>';
    } else {
      listEl.innerHTML = slice.map(item => {
        const idx = item.dir.lastIndexOf('-');
        const name = idx > 0 ? item.dir.slice(0, idx) : item.dir;
        const artist = idx > 0 ? item.dir.slice(idx + 1) : '';
        return '<button class="song-item" type="button" role="option" data-dir="' + esc(item.dir) + '" aria-current="' + String(selectedDir === item.dir) + '">' +
          '<span class="song-name">' + esc(name) + '</span>' +
          '<span class="song-artist">' + esc(artist) + '</span>' +
        '</button>';
      }).join('');
    }
    $('libPageInfo').textContent = filteredCatalog.length
      ? '显示 ' + slice.length + ' / ' + filteredCatalog.length + ' 首'
      : '0 首结果';
    $('showMoreBtn').hidden = slice.length >= filteredCatalog.length;
  }

  async function loadLibrary() {
    $('reloadLibBtn').disabled = true;
    $('libError').style.display = 'none';
    $('libCountChip').textContent = '加载中…';
    try {
      const res = await fetch(MUSICDB_ORIGIN + '/list.txt', { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const text = await res.text();
      catalog = text.split(/\\r?\\n/).map(s => s.trim()).filter(Boolean).map(dir => ({ dir, lower: dir.toLowerCase() }));
      visibleLimit = 60;
      $('libCountChip').textContent = catalog.length + ' 首';
      renderSongList();
    } catch (err) {
      $('libCountChip').textContent = '加载失败';
      $('libError').style.display = 'block';
      $('libError').textContent = '曲库列表加载失败（' + (err.message || '网络错误') + '），可点击“刷新曲库”重试或使用下方手动直链广播。';
    } finally {
      $('reloadLibBtn').disabled = false;
    }
  }

  async function selectSong(dir) {
    selectedDir = dir;
    renderSongList();
    $('songEmptyHint').textContent = '正在读取歌曲元数据与歌词…';
    $('songEmptyHint').hidden = false;
    $('songMetaBox').hidden = true;
    selectedSong = null;

    try {
      const baseDirUrl = MUSICDB_ORIGIN + '/' + encodeURIComponent(dir);
      const infoRes = await fetch(baseDirUrl + '/info.json');
      if (!infoRes.ok) throw new Error('info.json 获取失败（HTTP ' + infoRes.status + '）');
      const info = await infoRes.json();
      const audioFile = info?.files?.audio;
      const audioUrl = safeRelUrl(dir, audioFile);
      if (!audioUrl) throw new Error('info.json 中缺少合法的 files.audio 文件名');

      let lrc = '', lrcNote = '无歌词';
      try {
        const lrcRes = await fetch(baseDirUrl + '/lyric.lrc');
        if (lrcRes.ok) {
          const buf = await lrcRes.arrayBuffer();
          const rawLrc = new TextDecoder('utf-8', { fatal: true }).decode(buf);
          const fitted = trimLrcToLimit(rawLrc);
          lrc = fitted.text;
          const kb = (new TextEncoder().encode(lrc).length / 1024).toFixed(1);
          lrcNote = fitted.trimmed ? '歌词已截断至 ' + kb + ' KiB' : '歌词 ' + kb + ' KiB';
        }
      } catch {
        lrc = '';
        lrcNote = '歌词解码失败，已跳过';
      }

      if (selectedDir !== dir) return;
      const title = String(info.title || dir);
      const author = String(info.author || '');
      const coverUrl = safeRelUrl(dir, info?.files?.cover);
      selectedSong = { dir, title, author, audioFile, audioUrl, lrc, duration: Number(info.duration) || 0 };

      $('songEmptyHint').hidden = true;
      $('songMetaBox').hidden = false;
      $('songTitle').textContent = title;
      $('songAuthor').textContent = author || dir;
      $('songAudioFile').textContent = audioFile;
      $('songDuration').textContent = selectedSong.duration
        ? Math.floor(selectedSong.duration / 60) + ':' + String(Math.floor(selectedSong.duration % 60)).padStart(2, '0')
        : '未知时长';
      $('songLrcStat').textContent = lrcNote;

      const coverWrap = $('songCoverWrap');
      coverWrap.innerHTML = '';
      if (coverUrl) {
        const img = document.createElement('img');
        img.className = 'song-cover';
        img.alt = title;
        img.referrerPolicy = 'no-referrer';
        img.src = coverUrl;
        img.addEventListener('error', () => {
          coverWrap.innerHTML = '<svg class="ic ic-lg" viewBox="0 0 24 24"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg>';
        }, { once: true });
        coverWrap.appendChild(img);
      } else {
        coverWrap.innerHTML = '<svg class="ic ic-lg" viewBox="0 0 24 24"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg>';
      }

      const audio = $('songPreviewAudio');
      audio.pause();
      audio.src = audioUrl;

      $('songLrcPreview').textContent = lrc ? lrc : '（暂无歌词）';
      $('playLibSongBtn').textContent = radioState.total ? '停止当前并切换广播' : '立即点歌广播';
    } catch (err) {
      if (selectedDir !== dir) return;
      $('songEmptyHint').hidden = false;
      $('songEmptyHint').textContent = '加载失败：' + err.message;
      toast(err.message);
    }
  }

  $('songList').addEventListener('click', e => {
    const item = e.target.closest('[data-dir]');
    if (item) selectSong(item.dataset.dir);
  });
  $('libSearch').addEventListener('input', () => { visibleLimit = 60; renderSongList(); });
  $('clearSearchBtn').addEventListener('click', () => { $('libSearch').value = ''; visibleLimit = 60; renderSongList(); });
  $('showMoreBtn').addEventListener('click', () => { visibleLimit += 80; renderSongList(); });
  $('reloadLibBtn').addEventListener('click', loadLibrary);

  async function publishBroadcast({ url, lrc, title, artist, switchIfActive }) {
    const payload = { url, lrc, title, artist };
    if (new Blob([JSON.stringify(payload)]).size > 65000) {
      throw new Error('请求体超过 64 KiB 上限，请缩短直链或歌词');
    }
    if (switchIfActive && radioState.total) {
      await api('DELETE', 'radio', {});
    }
    const r = await api('POST', 'radio', payload);
    renderRadioStatus(r);
  }

  $('playLibSongBtn').addEventListener('click', async () => {
    if (!selectedSong) return;
    $('playLibSongBtn').disabled = true;
    try {
      await publishBroadcast({
        url: selectedSong.audioUrl,
        lrc: selectedSong.lrc,
        title: selectedSong.title,
        artist: selectedSong.author,
        switchIfActive: true
      });
      toast('已发布广播：' + selectedSong.title);
    } catch (err) {
      toast(err.message);
    } finally {
      $('playLibSongBtn').disabled = false;
      $('playLibSongBtn').textContent = radioState.total ? '停止当前并切换广播' : '立即点歌广播';
    }
  });

  $('fillFormBtn').addEventListener('click', () => {
    if (!selectedSong) return;
    $('songUrl').value = selectedSong.audioUrl;
    $('lyricsText').value = selectedSong.lrc;
    $('customTitle').value = selectedSong.author ? selectedSong.title + ' - ' + selectedSong.author : selectedSong.title;
    toast('已填入下方自定义表单');
  });

  $('lyricsFile').addEventListener('change', async e => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      if (f.size > 49152) throw new Error('LRC 文件超过 48 KiB');
      $('lyricsText').value = new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer());
      toast('已加载本地 LRC 歌词');
    } catch (err) {
      toast(err.message || 'LRC 文件必须是有效的 UTF-8 编码');
    }
  });

  $('radioForm').addEventListener('submit', async e => {
    e.preventDefault();
    $('publishManualBtn').disabled = true;
    try {
      const lrc = $('lyricsText').value;
      if (new TextEncoder().encode(lrc).length > 49152) throw new Error('歌词超过 48 KiB 上限');
      await publishBroadcast({
        url: $('songUrl').value.trim(),
        lrc,
        title: $('customTitle').value.trim(),
        artist: '',
        switchIfActive: false
      });
      toast('已发布自定义广播');
    } catch (err) {
      toast(err.message);
    } finally {
      $('publishManualBtn').disabled = false;
    }
  });

  $('clearManualBtn').addEventListener('click', () => {
    $('songUrl').value = '';
    $('lyricsText').value = '';
    $('customTitle').value = '';
    $('lyricsFile').value = '';
  });

  // Init
  renderOutfitBuffer();
  refreshRadio();
  setInterval(refreshRadio, 2000);
  loadState().catch(e => toast(e.message));
  loadLibrary();
})();
</script>
</body>
</html>`
