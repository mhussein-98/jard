/* print page: opens one count from a short code (print.html#CODE, typed or in the link) on any computer, no account.
   Read only: it builds the same PDF as the app (JardPDF.sheet). The whole count, or one part on its own:
   an area of a branch count (no signatures), a group of the warehouse or a location of the assets (its own signature). */
(function(){
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const EPS=1e-9;
const key=it=>it.c+'|'+it.w+(it.k?'|'+it.k:'');
const show=h=>{$('app').innerHTML=h};
const fail=(t,p)=>show(`<div class="msg"><b>${esc(t)}</b><p class="muted">${esc(p)}</p></div>`);

/* the code comes in the link (#K7PM3XQA, or the older #t=…), or is typed in the box */
const h=decodeURIComponent(location.hash.slice(1));
const tok=((new URLSearchParams(h)).get('t')||h).toUpperCase().replace(/[^A-Z0-9]/g,'');
function ask(err){show(`<div class="hd"><img src="icons/icon.svg" alt=""><div><h1>طباعة الجرد</h1><p class="sub">اكتب الكود اللي ظهر في التطبيق</p></div></div>
 <form class="card" id="cf" autocomplete="off"><input id="ci" class="code" maxlength="12" placeholder="XXXX-XXXX" inputmode="latin" autocapitalize="characters" spellcheck="false" aria-label="الكود" value="${esc(err?fmtCode(tok):'')}">
 ${err?`<p class="err">${esc(err)}</p>`:''}<button class="bt pri" type="submit"><span>افتح الجرد</span></button></form>
 <p class="ft">الكود 8 حروف وأرقام، والكبير زي الصغير. بيشتغل ساعة واحدة من وقت ما اتعمل.</p>`);
 const i=$('ci');i.focus();i.select();
 i.oninput=()=>{const v=i.value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,8);const f=fmtCode(v);if(i.value!==f)i.value=f};
 $('cf').onsubmit=e=>{e.preventDefault();const v=i.value.toUpperCase().replace(/[^A-Z0-9]/g,'');if(v.length!==8){i.focus();return}location.hash=v}}
function fmtCode(v){return v.length>4?v.slice(0,4)+'-'+v.slice(4):v}
/* another link pasted in the same tab: start over with it */
addEventListener('hashchange',()=>location.reload());
const cfg=window.JARD_CONFIG||{};
if(!cfg.supabaseUrl||!cfg.supabaseKey)return fail('الصفحة مش متوصلة بالسيرفر','');
if(!tok)return ask('');

let S=null;
fetch(cfg.supabaseUrl.replace(/\/$/,'')+'/rest/v1/rpc/print_sheet',{method:'POST',cache:'no-store',headers:{apikey:cfg.supabaseKey,'Content-Type':'application/json'},body:JSON.stringify({tok})})
 .then(r=>r.ok?r.text():Promise.reject(r.status)).then(t=>{try{return JSON.parse(t||'null')}catch(e){return null}}).then(p=>{if(!p)return ask('الكود ده مش شغال: اتأكد من الحروف، أو يمكن خلص (بيعيش ساعة واحدة) أو الجرد اتمسح.');S=load(p);page()})
 .catch(()=>fail('معرفتش أفتح الجرد','اتأكد إن النت شغال وجرّب تاني.'));

function load(p){const d=p.data||{};const m={...d,kind:p.kind==='br'||p.kind==='eq'?p.kind:undefined};const w=m.kind?(d.branch||''):undefined;
 const items=(d.items||[]).map(i=>({...i,w:i.w??w}));
 for(const x of p.extra||[]){const it={...x,w:x.w??w};if(!items.some(i=>key(i)===key(it)))items.push(it)}
 const C={};for(const e of p.entries||[]){(C[e.k]=C[e.k]||[]).push(e)}
 return {m,k:JardPDF.kindOf(m),items,C,names:p.names||{},signs:(p.signs||[]).map(g=>({n:g.name,p:g.place,img:g.img,t:g.t})),scope:p.scope||null,exp:p.expires_at?new Date(p.expires_at):null}}

/* the parts you can print on their own */
function parts(){const k=S.k;
 if(k==='br')return JardAreas.list.map(a=>[a,S.items.filter(i=>JardAreas.of(i).includes(a)).length]).filter(([,n])=>n);
 if(k==='wh'||k==='as'){const sec=JardPDF.secOf(S.m),M=new Map();for(const i of S.items){const g=sec(i);M.set(g,(M.get(g)||0)+1)}return [...M]}
 return []}
const inPart=(p,i)=>S.k==='br'?JardAreas.of(i).includes(p):JardPDF.secOf(S.m)(i)===p;

function page(){const P=parts(),k=S.k,unit=k==='as'?'أصل':'صنف';
 const pt=k==='br'?['أو مكان واحد','من غير إمضاءات']:k==='wh'?['أو جروب واحد','وفي آخره إمضاء مسئول الجروب والمحاسب']:['أو موقع واحد','وفي آخره إمضاء مسئول الموقع والمحاسب'];
 const sub=k==='br'||k==='eq'?'الموظف: '+(S.m.by||'—'):'تاريخ الجرد: '+(S.m.date||'—');
 show(`<div class="hd"><img src="icons/icon.svg" alt=""><div><h1>${esc(JardPDF.title(S.m))}</h1><p class="sub">${esc(sub)}</p></div></div>
 <div class="card"><button class="bt pri" data-p="" type="button"><span>${S.scope?'اطبع الكل':'اطبع الجرد كله'}<small>${S.scope?esc(S.scope.join('، '))+' · ':''}${S.items.length} ${unit}، وخانات الإمضاء في الآخر</small></span><em>PDF</em></button></div>
 ${P.length>1?`<div class="card"><h2>${pt[0]}</h2><p class="muted">${pt[1]}</p><div class="grid">${P.map(([a,n])=>`<button class="bt" data-p="${esc(a)}" type="button"><span>${esc(a)}</span><em>${n} ${unit}</em></button>`).join('')}</div></div>`:''}
 <p class="ft">الملف بيتفتح في صفحة جديدة، اطبعه من هناك (Ctrl + P).${S.exp?' · الكود شغال لحد '+esc(S.exp.toLocaleTimeString('ar-EG',{hour:'numeric',minute:'2-digit'})):''} · <a href="#" id="other">كود تاني</a></p>`);
 $('other').onclick=e=>{e.preventDefault();location.hash=''};
 document.querySelectorAll('[data-p]').forEach(b=>b.onclick=()=>go(b.dataset.p,b))}

function data(part){
 return JardPDF.sheet({m:S.m,all:S.items,items:part?S.items.filter(i=>inPart(part,i)):S.items,names:S.names,signs:S.signs,part,label:S.scope?S.scope.join('، '):'',
  get:it=>{const en=S.C[key(it)];if(!en||!en.length)return null;const t=en.reduce((s,e)=>s+(e.z?0:+e.v||0),0);return {en,t:Math.abs(t)<EPS?0:t}}})}

async function go(part,b){
 /* open the tab now (a click), fill it when the file is ready, so the browser doesn't block it */
 const w=window.open('','_blank');const t=b.innerHTML;b.disabled=true;b.innerHTML='<span>بيجهّز الملف…</span>';
 try{const d=data(part);const blob=await JardPDF.make(d);const url=URL.createObjectURL(blob);
  if(w&&!w.closed)w.location.href=url;
  else{const a=document.createElement('a');a.href=url;a.download=d.title.replace(/[\\/:*?"<>|]+/g,'-')+'.pdf';document.body.appendChild(a);a.click();a.remove()}
  setTimeout(()=>URL.revokeObjectURL(url),120000)}
 catch(e){if(w&&!w.closed)w.close();alert('معرفتش أعمل الملف — جرّب تاني')}
 finally{b.disabled=false;b.innerHTML=t}}
})();
