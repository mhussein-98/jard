/* signing pad: a full screen canvas at the screen's real resolution (devicePixelRatio), smooth strokes (quadratic curves through
   the midpoints) that get thinner when the hand moves fast, undo the last stroke, clear, and an empty signature is refused.
   The page doesn't move while signing. On phones it asks for landscape (works where the browser allows it, Android in full screen).
   JardSign.open({title, places, placeReq, names}) -> Promise<{name, place, img} | null>; img is a cropped PNG (data URL) */
(function(){
const INK='#10162f',MINW=1.1,MAXW=4.4;
let el=null;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function make(){
 el=document.createElement('div');el.id='sgPad';el.className='sgp';el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');
 el.innerHTML=`<div class="sgTop">
   <div class="sgH"><b id="sgpT">إمضاء</b><button class="x" id="sgpX" type="button" aria-label="إلغاء">✕</button></div>
   <div class="sgF"><input class="srch" id="sgpN" placeholder="اسم اللي بيمضي" autocomplete="off" enterkeyhint="done" list="sgpNL" maxlength="80"><datalist id="sgpNL"></datalist></div>
   <div class="sgPl" id="sgpP"></div><input class="srch" id="sgpO" placeholder="اكتب المكان" maxlength="80" hidden>
  </div>
  <div class="sgCv" id="sgpC"><canvas id="sgpCv"></canvas><div class="sgLn"></div><span class="sgHint" id="sgpHint">امضي هنا</span><span class="sgRot" id="sgpRot" hidden>لف الموبايل بالعرض عشان المساحة تكبر</span></div>
  <div class="sgBot"><button class="bt" id="sgpU" type="button">تراجع</button><button class="bt" id="sgpE" type="button">امسح</button><button class="bt pri" id="sgpS" type="button">احفظ الإمضاء</button></div>`;
 document.body.appendChild(el)}

function open(o){o=o||{};if(!el)make();
 const $=id=>el.querySelector('#'+id);const cv=$('sgpCv'),box=$('sgpC'),x=cv.getContext('2d');
 let strokes=[],cur=null,dpr=1,W=0,H=0,place=o.place||'';
 $('sgpT').textContent=o.title||'إمضاء';$('sgpN').value='';$('sgpO').value='';$('sgpO').hidden=true;
 $('sgpNL').innerHTML=(o.names||[]).map(n=>`<option value="${esc(n)}">`).join('');
 const P=o.places||[];const other=!!o.other;
 $('sgpP').innerHTML=P.length||other?`<span class="sgPh">${esc(o.placeHead||(o.placeReq?'المكان':'المكان (اختياري)'))}</span>`+P.map(p=>`<button type="button" class="chip${p===place?' on':''}" data-p="${esc(p)}">${esc(p)}</button>`).join('')+(other?`<button type="button" class="chip" data-p="__o">مكان تاني</button>`:''):'';
 $('sgpP').hidden=!P.length&&!other;
 $('sgpP').onclick=e=>{const b=e.target.closest('[data-p]');if(!b)return;const v=b.dataset.p;
  const on=b.classList.contains('on');$('sgpP').querySelectorAll('.chip').forEach(c=>c.classList.remove('on'));
  if(on&&!o.placeReq){place='';$('sgpO').hidden=true;return}
  b.classList.add('on');if(v==='__o'){place='';$('sgpO').hidden=false;$('sgpO').focus()}else{place=v;$('sgpO').hidden=true}};

 /* canvas sized to its box in real pixels */
 function size(){const r=box.getBoundingClientRect();dpr=Math.max(1,Math.min(3,window.devicePixelRatio||1));W=r.width;H=r.height;
  cv.width=Math.round(W*dpr);cv.height=Math.round(H*dpr);cv.style.width=W+'px';cv.style.height=H+'px';x.setTransform(dpr,0,0,dpr,0,0);redraw();
  $('sgpRot').hidden=!(matchMedia('(orientation: portrait)').matches&&matchMedia('(pointer: coarse)').matches)}
 const seg=(a,b,c,w)=>{/* curve from the middle of a-b to the middle of b-c, bending at b */
  x.beginPath();x.lineWidth=w;x.moveTo((a.x+b.x)/2,(a.y+b.y)/2);x.quadraticCurveTo(b.x,b.y,(b.x+c.x)/2,(b.y+c.y)/2);x.stroke()};
 const dot=(p,w)=>{x.beginPath();x.arc(p.x,p.y,w*.6,0,Math.PI*2);x.fill()};
 function drawStroke(s){const p=s.p;if(p.length===1)return dot(p[0],p[0].w);
  for(let i=1;i<p.length;i++){const a=p[i-2]||p[i-1],b=p[i-1],c=p[i];seg(a,b,c,(b.w+c.w)/2)}}
 function redraw(){x.clearRect(0,0,W,H);x.strokeStyle=x.fillStyle=INK;x.lineCap=x.lineJoin='round';strokes.forEach(drawStroke);$('sgpHint').hidden=strokes.length>0}
 const pt=e=>{const r=cv.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top,t:e.timeStamp||performance.now()}};
 cv.onpointerdown=e=>{if(e.button>0)return;e.preventDefault();try{cv.setPointerCapture(e.pointerId)}catch(x){}const p=pt(e);p.w=(MINW+MAXW)/2;cur={p:[p]};strokes.push(cur);x.strokeStyle=x.fillStyle=INK;x.lineCap=x.lineJoin='round';dot(p,p.w);$('sgpHint').hidden=true};
 cv.onpointermove=e=>{if(!cur)return;e.preventDefault();
  const L=e.getCoalescedEvents?.();for(const ev of (L&&L.length?L:[e])){const p=pt(ev),q=cur.p[cur.p.length-1];const d=Math.hypot(p.x-q.x,p.y-q.y);if(d<.8)continue;
   const v=d/Math.max(1,p.t-q.t);/* px per ms: fast = thin */const tw=Math.max(MINW,Math.min(MAXW,MAXW-v*1.5));p.w=q.w*.65+tw*.35;
   cur.p.push(p);const n=cur.p.length;seg(cur.p[n-3]||cur.p[n-2],cur.p[n-2],p,(q.w+p.w)/2)}};
 const end=()=>{cur=null};cv.onpointerup=cv.onpointercancel=end;
 const stop=e=>{if(e.target===cv||el.contains(e.target)&&e.cancelable&&e.target.closest('.sgCv'))e.preventDefault()};
 $('sgpU').onclick=()=>{strokes.pop();redraw()};
 $('sgpE').onclick=()=>{strokes=[];redraw()};
 const ink=()=>{let L=0;for(const s of strokes)for(let i=1;i<s.p.length;i++)L+=Math.hypot(s.p[i].x-s.p[i-1].x,s.p[i].y-s.p[i-1].y);return L};
 /* the signature cropped to what was drawn, at most 900 x 360 px, on a clear background */
 function png(){let a=1e9,b=1e9,c=-1e9,d=-1e9;for(const s of strokes)for(const p of s.p){a=Math.min(a,p.x);b=Math.min(b,p.y);c=Math.max(c,p.x);d=Math.max(d,p.y)}
  const pad=MAXW+4;a=Math.max(0,a-pad);b=Math.max(0,b-pad);c=Math.min(W,c+pad);d=Math.min(H,d+pad);const w=c-a,h=d-b;
  const k=Math.min(900/w,360/h,dpr);const o2=document.createElement('canvas');o2.width=Math.max(1,Math.round(w*k));o2.height=Math.max(1,Math.round(h*k));
  o2.getContext('2d').drawImage(cv,a*dpr,b*dpr,w*dpr,h*dpr,0,0,o2.width,o2.height);return o2.toDataURL('image/png')}

 const ro=new ResizeObserver(()=>size());
 return new Promise(res=>{
  const close=v=>{ro.disconnect();document.removeEventListener('touchmove',stop,{passive:false});el.classList.remove('on');document.body.classList.remove('sgLock');
   try{screen.orientation?.unlock?.()}catch(e){}if(document.fullscreenElement===el)document.exitFullscreen?.().catch(()=>{});res(v)};
  $('sgpX').onclick=()=>{if(strokes.length&&!confirm('تلغي الإمضاء ده؟'))return;close(null)};
  $('sgpS').onclick=()=>{const name=$('sgpN').value.replace(/\s+/g,' ').trim();const pl=($('sgpO').hidden?place:$('sgpO').value.replace(/\s+/g,' ').trim())||'';
   if(!strokes.length||ink()<40){o.toast?.('الإمضاء فاضي — امضي في المربع الأول');return}
   if(!name){o.toast?.('اكتب اسم اللي بيمضي');$('sgpN').focus();return}
   if(o.placeReq&&!pl){o.toast?.('اختار '+(o.placeWord||'المكان'));return}
   close({name,place:pl||null,img:png()})};
  document.addEventListener('touchmove',stop,{passive:false});document.body.classList.add('sgLock');
  el.classList.add('on');ro.observe(box);size();
  /* landscape when the browser lets us (full screen first, Android); otherwise the hint asks to turn the phone */
  if(matchMedia('(pointer: coarse)').matches&&el.requestFullscreen){el.requestFullscreen({navigationUI:'hide'}).then(()=>screen.orientation?.lock?.('landscape')).catch(()=>{})}
 })}
window.JardSign={open};
})();
