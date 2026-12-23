import { readFileSync } from 'node:fs'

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

// Admin console: markup, styles and script live in admin/ as plain files (no template-literal escaping pitfalls).
// The console CSP only allows nonce'd inline <style>/<script> and forbids inline style attributes, so keep them out of admin/.
const asset = name => readFileSync(new URL(`./admin/${name}`, import.meta.url), 'utf8')
const ADMIN_CSS = asset('admin.css'), ADMIN_JS = asset('admin.js')
const [ADMIN_HEAD, ADMIN_MID, ADMIN_TAIL] = asset('admin.html').split(/<!--STYLE-->|<!--SCRIPT-->/)
if (ADMIN_TAIL === undefined || /<\/(style|script)/i.test(ADMIN_CSS + ADMIN_JS)) throw new Error('admin assets are malformed')

export const adminPage = (nonce = '') => {
  const n = esc(nonce)
  return `${ADMIN_HEAD}<style nonce="${n}">\n${ADMIN_CSS}</style>${ADMIN_MID}<script nonce="${n}">\n${ADMIN_JS}</script>${ADMIN_TAIL}`
}
