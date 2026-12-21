const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const css = 'body{margin:0;font-family:system-ui,sans-serif;background:#181433;color:#f5f1ff}input,button{padding:9px 11px;border-radius:8px;border:1px solid #4a3f8f;background:#171233;color:#fff;font-size:15px}button{background:#ffd66e;color:#3a2b00;font-weight:700;cursor:pointer;border:0}'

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

export const adminPage = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Sky 控制台</title>
<style>${css}main{max-width:760px;margin:0 auto;padding:16px}table{width:100%;border-collapse:collapse}td{padding:6px;border-bottom:1px solid #342a66}.on{color:#7dff9a}h3{margin-top:28px}</style>
<main><h2>Sky 私服控制台</h2><h3>用户</h3><table id=users></table>
<p><input id=n placeholder=用户名> <input id=p type=password autocomplete=new-password maxlength=128 placeholder="密码（8–128 位）"> <button onclick="act('POST','user',{name:n.value,password:p.value})">创建用户</button></p>
<h3>歌曲广播</h3>
<form id=radioForm>
<p><input id=songUrl type=url required maxlength=4096 style="width:100%;box-sizing:border-box" placeholder="HTTPS 歌曲文件直链（推荐 MP3，最多 64 MiB）"></p>
<p><label>歌词（可选，UTF-8） <input type=file accept=".lrc" id=lyrics></label></p>
<p><button type=submit>发布广播</button> <button type=button id=stopRadio>停止</button> <output id=radioStatus></output></p>
</form>
<h3>好友关系</h3><table id=fr></table>
<p><select id=a></select> ↔ <select id=b></select> <button onclick="act('POST','friend',{a:a.value,b:b.value})">加为好友</button></p>
<script>
const api=(m,p,b)=>fetch('/admin/api/'+p,{method:m,headers:{'content-type':'application/json'},body:b&&JSON.stringify(b)}).then(async r=>{const data=await r.json().catch(()=>null);if(!r.ok||!data)throw new Error(data?.error||'请求失败，请刷新后重试');return data})
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
async function act(m,path,body){try{await api(m,path,body);if(path==='user'&&m==='POST')document.getElementById('p').value='';await load()}catch(e){alert(e.message)}}
async function load(){const s=await api('GET','state'),nm=Object.fromEntries(s.users.map(u=>[u.id,u.name]))
users.innerHTML=s.users.map(u=>'<tr><td>'+esc(u.name)+(u.online?' <span class=on>●在线</span>':'')+'<td><button onclick="pw(\\''+u.id+'\\')">改密码</button> <button onclick="del(\\''+u.id+'\\')">删除</button>').join('')
fr.innerHTML=s.friends.map(f=>'<tr><td>'+esc(nm[f[0]]||'')+' ↔ '+esc(nm[f[1]]||'')+'<td><button onclick="act(\\'DELETE\\',\\'friend\\',{a:\\''+f[0]+'\\',b:\\''+f[1]+'\\'})">解除</button>').join('')
a.innerHTML=b.innerHTML=s.users.map(u=>'<option value='+u.id+'>'+esc(u.name)+'</option>').join('')}
function pw(id){const p=prompt('新密码(≥8位)');if(p)act('POST','password',{id,password:p})}
function del(id){if(confirm('删除该用户及其好友关系？'))act('DELETE','user',{id})}
async function refreshRadio(){
  try{
    const r=await api('GET','radio')
    radioStatus.textContent=r.phase+(r.total?' · 就绪 '+r.ready+'/'+r.total+' · 结束 '+r.done:'')
    stopRadio.disabled=!r.total
  }catch{radioStatus.textContent='状态获取失败'}
}
radioForm.onsubmit=async e=>{
  e.preventDefault()
  try{
    const f=lyrics.files[0]
    if(f&&f.size>49152)throw new Error('LRC 文件超过 48 KiB')
    const lrc=f?new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer()):''
    const body={url:songUrl.value.trim(),lrc}
    if(new Blob([JSON.stringify(body)]).size>65536)throw new Error('请求超过 64 KiB，请缩短直链或歌词')
    await api('POST','radio',body)
    await refreshRadio()
  }catch(e){alert(e.message)}
}
stopRadio.onclick=()=>api('DELETE','radio',{}).then(refreshRadio).catch(e=>alert(e.message))
refreshRadio();setInterval(refreshRadio,2000)
load().catch(e=>alert(e.message))
</script>`
