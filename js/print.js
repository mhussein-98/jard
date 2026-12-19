/* print page: opens one branch / equipment count from a secret link (print.html#t=…) on the branch computer,
   no account. Read only: it builds the same PDF as the app, the whole count or one place. */
(function(){
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MON=['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
const SIGN=[['شيف المطبخ','k'],['شيف الشواية','g'],['مسئول التيك اوي','t'],['مسئول الصالة','h'],['المحاسب','']];
const EPS=1e-9;
const fmt=n=>{const r=Math.round(n*1000)/1000;return r.toLocaleString('en-US',{maximumFractionDigits:3})};
const ymd=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const key=it=>it.c+'|'+it.w+(it.k?'|'+it.k:'');
function exprOf(en){const many=en.length>1;return en.map(e=>{let p=e.z?'0':String(e.e||e.v).replace(/\*/g,'×').replace(/\//g,'÷');if(many&&/[×÷+\-]/.test(p.replace(/^-/,'')))p='('+p+')';return p}).reduce((a,p,i)=>i===0?p:a+(p.startsWith('-')?p:'+'+p),'')}
const show=h=>{$('app').innerHTML=h};
const fail=(t,p)=>show(`<div class="msg"><b>${esc(t)}</b><p class="muted">${esc(p)}</p></div>`);

const tok=(new URLSearchParams(location.hash.slice(1))).get('t')||'';
/* another link pasted in the same tab: start over with it */
addEventListener('hashchange',()=>location.reload());
const cfg=window.JARD_CONFIG||{};
if(!tok)return fail('الرابط ناقص','اطلب من اللي عمل الجرد يبعتلك رابط الطباعة تاني.');
if(!cfg.supabaseUrl||!cfg.supabaseKey)return fail('الصفحة مش متوصلة بالسيرفر','');

let S=null;
fetch(cfg.supabaseUrl.replace(/\/$/,'')+'/rest/v1/rpc/print_sheet',{method:'POST',cache:'no-store',headers:{apikey:cfg.supabaseKey,'Content-Type':'application/json'},body:JSON.stringify({tok})})
 .then(r=>r.ok?r.text():Promise.reject(r.status)).then(t=>{try{return JSON.parse(t||'null')}catch(e){return null}}).then(p=>{if(!p)return fail('الرابط ده مش شغال','يا إما خلص (الرابط بيعيش 7 أيام)، يا إما الجرد اتمسح. اطلب رابط جديد من التطبيق.');S=load(p);page()})
 .catch(()=>fail('معرفتش أفتح الجرد','اتأكد إن النت شغال وجرّب تاني.'));

function load(p){const d=p.data||{};const kind=p.kind==='eq'?'eq':'br';const w=d.branch||'';
 const items=(d.items||[]).map(i=>({...i,w:i.w??w}));
 for(const x of p.extra||[]){const it={...x,w:x.w??w};if(!items.some(i=>key(i)===key(it)))items.push(it)}
 const C={};for(const e of p.entries||[]){(C[e.k]=C[e.k]||[]).push(e)}
 return {kind,d,items,C,names:p.names||{},exp:p.expires_at?new Date(p.expires_at):null}}

const mo=()=>{const t=new Date((S.d.month||'')+'-01T00:00:00');return isNaN(t)?'':MON[t.getMonth()]+' '+t.getFullYear()};
const title=()=>(S.kind==='eq'?'جرد عدة فرع ':'جرد فرع ')+(S.d.branch||'')+' — '+mo();

function page(){
 const areas=S.kind==='br'?JardAreas.list.map(a=>[a,S.items.filter(i=>JardAreas.of(i).includes(a)).length]).filter(([,n])=>n):[];
 show(`<div class="hd"><img src="icons/icon.svg" alt=""><div><h1>${esc(title())}</h1><p class="sub">الموظف: ${esc(S.d.by||'—')}</p></div></div>
 <div class="card"><button class="bt pri" data-p="" type="button"><span>اطبع الجرد كله<small>${S.items.length} صنف، وخانات الإمضاء في الآخر</small></span><em>PDF</em></button></div>
 ${areas.length?`<div class="card"><h2>أو مكان واحد</h2><p class="muted">من غير إمضاءات</p><div class="grid">${areas.map(([a,n])=>`<button class="bt" data-p="${esc(a)}" type="button"><span>${esc(a)}</span><em>${n} صنف</em></button>`).join('')}</div></div>`:''}
 <p class="ft">الملف بيتفتح في صفحة جديدة، اطبعه من هناك (Ctrl + P).${S.exp?' · الرابط شغال لحد '+esc(ymd(S.exp)):''}</p>`);
 document.querySelectorAll('[data-p]').forEach(b=>b.onclick=()=>go(b.dataset.p,b))}

function data(area){
 const its=area?S.items.filter(i=>JardAreas.of(i).includes(area)):[...S.items];
 const gOrd=[...new Set(S.items.map(i=>i.g))];its.sort((a,b)=>gOrd.indexOf(a.g)-gOrd.indexOf(b.g)||(a.o||0)-(b.o||0));
 const groups=[];for(const it of its){let G=groups[groups.length-1];const g=it.g||'بدون قسم';if(!G||G.g!==g){G={g,rows:[]};groups.push(G)}
  const en=S.C[key(it)]||[];const tot=en.reduce((s,e)=>s+(e.z?0:+e.v||0),0);
  G.rows.push({c:String(it.c||'').startsWith('x-')?'':it.c,n:it.n,u:it.u||'',v:en.length?fmt(Math.abs(tot)<EPS?0:tot):'',ex:en.length?exprOf(en):'',note:''})}
 const now=new Date();
 return {title:title()+(area?' — '+area:''),tag:'',sub:'الموظف: '+(S.d.by||'—'),info:'',groups,
  sign:area?null:SIGN.map(([l,k])=>({l,name:S.kind==='br'&&k?(S.names['@r|'+k]||''):''})),
  foot:'اتطبع '+ymd(now)+' '+now.toTimeString().slice(0,5)}}

async function go(area,b){
 /* open the tab now (a click), fill it when the file is ready, so the browser doesn't block it */
 const w=window.open('','_blank');const t=b.innerHTML;b.disabled=true;b.innerHTML='<span>بيجهّز الملف…</span>';
 try{const blob=await JardPDF.make(data(area));const url=URL.createObjectURL(blob);
  if(w&&!w.closed)w.location.href=url;
  else{const a=document.createElement('a');a.href=url;a.download=(title()+(area?' - '+area:'')).replace(/[\\/:*?"<>|]+/g,'-')+'.pdf';document.body.appendChild(a);a.click();a.remove()}
  setTimeout(()=>URL.revokeObjectURL(url),120000)}
 catch(e){if(w&&!w.closed)w.close();alert('معرفتش أعمل الملف — جرّب تاني')}
 finally{b.disabled=false;b.innerHTML=t}}
})();
