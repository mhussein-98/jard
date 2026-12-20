/* PDF for printing a count (branch, equipment, warehouse, assets), drawn page by page on a canvas (so Arabic shapes right)
   and wrapped in a small PDF of page images. No outside library. Used by the app and by the print page (print.html). */
(function(){
const PW=1654,PH=2339,M=96;            /* A4 at 200 dpi, margin ~12 mm */
const FONT='"IBM Plex Sans Arabic", system-ui, sans-serif';
const INK='#111',MUTE='#666',LINE='#8c8c8c',SOFT='#f0f0f0';
/* columns right to left: [title, width, what goes in it]; each set adds up to the page width between the margins (1462) */
const COLS_BR=[['م',64,'no'],['الكود',140,'c'],['الصنف',540,'n'],['الوحدة',220,'u'],['الجرد الفعلي',320,'ex'],['الإجمالي',178,'v']];
const COLS_WH=[['م',64,'no'],['الكود',130,'c'],['الصنف',380,'n'],['الوحدة',150,'u'],['الرصيد الدفتري',190,'b'],['الجرد الفعلي',268,'ex'],['الإجمالي',140,'v'],['الفرق',140,'d']];
const COLS_AS=[['م',64,'no'],['اسم الأصل',460,'n'],['الفئة',210,'u'],['العدد الدفتري',190,'b'],['الجرد الفعلي',268,'ex'],['الإجمالي',135,'v'],['الفرق',135,'d']];
const RH=60,GH=54,HH=58;

const SC=.75;   /* page image at 150 dpi: plenty for printed text, and a much smaller file */
function newPage(){const c=document.createElement('canvas');c.width=Math.round(PW*SC);c.height=Math.round(PH*SC);c.dir='rtl';const x=c.getContext('2d');
 x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.scale(SC,SC);try{x.direction='rtl'}catch(e){}x.textBaseline='middle';return {c,x}}
const f=(x,w,s)=>{x.font=`${w} ${s}px ${FONT}`};
function fit(x,t,w){t=String(t??'');if(x.measureText(t).width<=w)return t;while(t.length>1&&x.measureText(t+'…').width>w)t=t.slice(0,-1);return t+'…'}
function wrap2(x,t,w){t=String(t??'');if(x.measureText(t).width<=w)return [t];const ws=t.split(' ');let a='';let i=0;
 for(;i<ws.length;i++){const n=a?a+' '+ws[i]:ws[i];if(x.measureText(n).width>w)break;a=n}
 if(!a)return [fit(x,t,w)];return [a,fit(x,ws.slice(i).join(' '),w)]}
/* the entries (math) read left to right, split at "+" over two lines when long */
function wrapEx(x,t,w){t=String(t??'');if(x.measureText(t).width<=w)return [t];const p=t.split(/(?=\+)/);let a='';let i=0;
 for(;i<p.length;i++){if(x.measureText(a+p[i]).width>w)break;a+=p[i]}
 if(!a)return [fit(x,t,w)];return [a,fit(x,p.slice(i).join(''),w)]}
function ltr(x,t,c,y){const d=x.direction;try{x.direction='ltr'}catch(e){}x.textAlign='center';x.fillText('\u202A'+t+'\u202C',c,y);try{x.direction=d}catch(e){}}
function txt(x,t,r,y,al){x.textAlign=al||'right';x.fillText(t,r,y)}
function hline(x,y,c,w){x.strokeStyle=c||LINE;x.lineWidth=w||1.5;x.beginPath();x.moveTo(M,y);x.lineTo(PW-M,y);x.stroke()}

/* d = {title, sub, info, cols, groups:[{g, rows:[{c,n,u,b,ex,v,d}]}], sign:[{l,name}] | null, foot} */
async function build(d){
 try{await Promise.all(['400','700'].map(w=>document.fonts.load(`${w} 30px "IBM Plex Sans Arabic"`,'جرد')))}catch(e){}
 const pages=[];let P,y;
 const COLS=d.cols||COLS_BR;const colX=[];{let r=PW-M;for(const [,w] of COLS){colX.push([r,r-w]);r-=w}}
 const ci=k=>COLS.findIndex(c=>c[2]===k),iN=ci('n'),iE=ci('ex');const mid=i=>(colX[i][0]+colX[i][1])/2;
 const head=(x,y0)=>{x.fillStyle=INK;f(x,700,25);
  COLS.forEach(([t,w],i)=>txt(x,fit(x,t,w-10),mid(i),y0+HH/2,'center'));hline(x,y0+HH,INK,2);return y0+HH};
 const start=first=>{P=newPage();pages.push(P);const x=P.x;y=M;
  if(first){x.fillStyle=INK;f(x,700,46);txt(x,d.title,PW-M,y+28);y+=70;
   f(x,400,28);x.fillStyle=MUTE;txt(x,d.sub,PW-M,y+16);y+=46;
   if(d.info){f(x,700,26);x.fillStyle=INK;txt(x,d.info,PW-M,y+16);y+=46}
   hline(x,y+6,INK,3);y+=26}
  else{f(x,700,26);x.fillStyle=MUTE;txt(x,d.title+(d.tag?' — '+d.tag:''),PW-M,y+14);y+=44}
  y=head(x,y)};
 const bottom=PH-M-60;
 start(true);let no=0;
 for(const G of d.groups){
  if(y+GH+RH>bottom)start(false);
  {const x=P.x;x.fillStyle=INK;f(x,700,28);txt(x,fit(x,G.g,PW-2*M-30),PW-M-8,y+GH/2+4);hline(x,y+GH,INK,2);y+=GH}
  for(const r of G.rows){no++;const x=P.x;f(x,400,27);
   const nm=wrap2(x,r.n,COLS[iN][1]-24);f(x,400,25);const ex=r.ex?wrapEx(x,r.ex,COLS[iE][1]-24):[];f(x,400,27);const h=nm.length>1||ex.length>1?RH+30:RH;
   if(y+h>bottom){start(false)}
   const X=P.x;const cy=y+h/2;
   COLS.forEach(([,w,k],i)=>{const v=k==='no'?String(no):r[k];if(v==null||v==='')return;
    if(k==='no'){f(X,400,24);X.fillStyle=MUTE;txt(X,v,mid(i),cy,'center')}
    else if(k==='c'){f(X,400,25);X.fillStyle=INK;txt(X,fit(X,v,w-16),mid(i),cy,'center')}
    else if(k==='n'){f(X,400,27);X.fillStyle=INK;if(nm.length>1){txt(X,nm[0],colX[i][0]-12,cy-17);txt(X,nm[1],colX[i][0]-12,cy+17)}else txt(X,nm[0],colX[i][0]-12,cy)}
    else if(k==='u'){f(X,400,23);X.fillStyle=MUTE;txt(X,fit(X,v,w-20),colX[i][0]-10,cy)}
    else if(k==='ex'){f(X,400,25);X.fillStyle=INK;if(ex.length>1){ltr(X,ex[0],mid(i),cy-15);ltr(X,ex[1],mid(i),cy+15)}else ltr(X,ex[0],mid(i),cy)}
    /* numbers drawn left to right so a minus stays in front */
    else{f(X,k==='b'?400:700,k==='v'?30:27);X.fillStyle=INK;ltr(X,String(v),mid(i),cy)}});
   /* row lines and column lines */
   X.strokeStyle=LINE;X.lineWidth=2;X.beginPath();X.moveTo(M,y+h);X.lineTo(PW-M,y+h);
   for(const [r0] of colX.slice(1)){X.moveTo(r0,y);X.lineTo(r0,y+h)}X.stroke();
   y+=h}}
 /* signatures at the very end: a signed box shows the picture, the name and when; an empty one has lines to sign on paper */
 const imgs=new Map();await Promise.all((d.sign||[]).filter(s=>s.img).map(s=>new Promise(r=>{const i=new Image();i.onload=()=>{imgs.set(s,i);r()};i.onerror=r;i.src=s.img})));
 if(d.sign&&d.sign.length){
  const bw=(PW-2*M-2*30)/3,bh=230,rows=Math.ceil(d.sign.length/3),need=70+rows*(bh+30);
  if(y+need>bottom)start(false);
  const x=P.x;y+=50;x.fillStyle=INK;f(x,700,32);txt(x,'الإمضاءات',PW-M,y);y+=40;
  d.sign.forEach((s,i)=>{const col=i%3,row=Math.floor(i/3);const r=PW-M-col*(bw+30),t=y+row*(bh+30);
   x.strokeStyle=INK;x.lineWidth=2;x.strokeRect(r-bw,t,bw,bh);
   x.fillStyle=INK;f(x,700,27);txt(x,fit(x,s.l,bw-24),r-bw/2,t+30,'center');x.lineWidth=1.5;x.beginPath();x.moveTo(r-bw,t+58);x.lineTo(r,t+58);x.stroke();
   const im=imgs.get(s);
   /* signed: the name, then the signature under it, then the time at the bottom */
   if(im){f(x,700,24);x.fillStyle=INK;txt(x,fit(x,s.name||'',bw-40),r-bw/2,t+90,'center');
    const aw=bw-40,ah=96,k=Math.min(aw/im.width,ah/im.height,2.2),w=im.width*k,h=im.height*k;x.drawImage(im,r-bw/2-w/2,t+100+(ah-h)/2,w,h);
    if(s.when){f(x,400,20);x.fillStyle=MUTE;ltr(x,s.when,r-bw/2,t+218)}return}
   f(x,400,23);x.fillStyle=MUTE;txt(x,'الاسم:',r-18,t+100);
   if(s.name){x.fillStyle=INK;f(x,700,24);txt(x,fit(x,s.name,bw-130),r-110,t+100)}
   else{x.strokeStyle=LINE;x.lineWidth=1.5;x.beginPath();x.moveTo(r-110,t+114);x.lineTo(r-bw+24,t+114);x.stroke()}
   f(x,400,23);x.fillStyle=MUTE;txt(x,'التوقيع:',r-18,t+175);
   x.strokeStyle=LINE;x.lineWidth=1.5;x.beginPath();x.moveTo(r-120,t+192);x.lineTo(r-bw+24,t+192);x.stroke()});
  y+=rows*(bh+30)}
 /* footer with page numbers */
 pages.forEach((p,i)=>{const x=p.x;hline(x,PH-M-34,LINE,1.5);f(x,400,22);x.fillStyle=MUTE;
  txt(x,d.foot,PW-M,PH-M-6);txt(x,`صفحة ${i+1} من ${pages.length}`,M,PH-M-6,'left')});
 return pages.map(p=>p.c)}

/* --- a small PDF of page images (gray + deflate, or JPEG where deflate isn't available) --- */
const enc=new TextEncoder();
async function deflate(u8){const s=new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'));return new Uint8Array(await new Response(s).arrayBuffer())}
async function pageImage(c){
 if(typeof CompressionStream==='function'){const W=c.width,H=c.height,d=c.getContext('2d').getImageData(0,0,W,H).data;
  /* few gray levels packed in a byte: text stays smooth enough to print, and the file is small */
  const B=2,L=(1<<B)-1,per=8/B,rb=Math.ceil(W/per);const g=new Uint8Array(rb*H);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4;const v=Math.round((d[i]*299+d[i+1]*587+d[i+2]*114)/1000/255*L);g[y*rb+Math.floor(x/per)]|=v<<(8-B*(x%per+1))}
  return {dict:`/ColorSpace /DeviceGray /BitsPerComponent ${B} /Filter /FlateDecode`,data:await deflate(g)}}
 const b=await new Promise(r=>c.toBlob(r,'image/jpeg',.8));return {dict:`/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,data:new Uint8Array(await b.arrayBuffer())}}
async function toPdf(canvases,title){
 const parts=[];let len=0;const off=[];const push=x=>{const u=typeof x==='string'?enc.encode(x):x;parts.push(u);len+=u.length};
 const obj=(n,body)=>{off[n]=len;push(`${n} 0 obj\n`);for(const b of body)push(b);push(`\nendobj\n`)};
 push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
 const N=canvases.length,W=595.28,H=841.89;const kids=[];for(let i=0;i<N;i++)kids.push(`${3+i*3} 0 R`);
 obj(1,['<< /Type /Catalog /Pages 2 0 R >>']);
 obj(2,[`<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${N} >>`]);
 for(let i=0;i<N;i++){const p=3+i*3,im=p+1,ct=p+2;const c=canvases[i];const I=await pageImage(c);
  obj(p,[`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${im} 0 R >> >> /Contents ${ct} 0 R >>`]);
  obj(im,[`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} ${I.dict} /Length ${I.data.length} >>\nstream\n`,I.data,'\nendstream']);
  const cs=`q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;obj(ct,[`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`]);
  await new Promise(r=>setTimeout(r,0))}
 const n=3+N*3;obj(n,[`<< /Producer (jard) /Title <FEFF${[...String(title||'')].map(ch=>ch.charCodeAt(0).toString(16).padStart(4,'0')).join('')}> >>`]);
 const xref=len;push(`xref\n0 ${n+1}\n0000000000 65535 f \n`);for(let i=1;i<=n;i++)push(String(off[i]).padStart(10,'0')+' 00000 n \n');
 push(`trailer\n<< /Size ${n+1} /Root 1 0 R /Info ${n} 0 R >>\nstartxref\n${xref}\n%%EOF`);
 return new Blob(parts,{type:'application/pdf'})}

/* --- what goes in the PDF, the same in the app and on the print page --- */
const MON=['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
const EPS=1e-9;
const num=n=>{const r=Math.round(n*1000)/1000;return (Math.abs(r)<EPS?0:r).toLocaleString('en-US',{maximumFractionDigits:3})};
const ymd=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
function expr(en){const many=en.length>1;return en.map(e=>{let p=e.z?'0':String(e.e||e.v).replace(/\*/g,'×').replace(/\//g,'÷');if(many&&/[×÷+\-]/.test(p.replace(/^-/,'')))p='('+p+')';return p}).reduce((a,p,i)=>i===0?p:a+(p.startsWith('-')?p:'+'+p),'')}
const lr=t=>'\u202A'+t+'\u202C';
const kindOf=m=>m.as?'as':m.kind==='eq'?'eq':m.kind==='br'?'br':'wh';
/* branch: the chefs and the accountant; equipment: the one person who counted it; warehouse: whoever is responsible for each group,
   assets: for each location, and the accountant */
const SIGN_BR=['شيف المطبخ','شيف الشواية','مسئول التيك اوي','مسئول الصالة','مسئول جرد اللحوم الفريش','المحاسب'],SIGN_EQ=['مسئول الجرد'];
/* a signature made on the phone for one of these places fills that box instead of adding one */
const BOX_OF={'المطبخ':'شيف المطبخ','الشواية':'شيف الشواية','التيك اوي':'مسئول التيك اوي','الصالة':'مسئول الصالة'};
const when=t=>{const d=new Date(t);return isNaN(d)?'':lr(ymd(d)+' '+d.toTimeString().slice(0,5))};
const eBox=(l,g)=>({l,name:g.n,img:g.img,when:when(g.t)});
function title(m){const k=kindOf(m);const d=new Date(((k==='br'||k==='eq')?m.month+'-01':m.date)+'T00:00:00');const mo=isNaN(d)?'':MON[d.getMonth()]+' '+d.getFullYear();
 return k==='br'?'جرد فرع '+(m.branch||'')+' — '+mo:k==='eq'?'جرد عدة فرع '+(m.branch||'')+' — '+mo:k==='as'?'جرد الأصول — '+mo:'جرد المخزن — '+mo}
/* sections: groups (g), or locations (w) for assets */
const secOf=m=>m.as?(i=>i.w||'بدون موقع'):(i=>i.g||'بدون قسم');
/* o = {m, all: every item of the count, items: what to print, get: item -> {en, t} | null, names: notes ('@g|group' -> name),
        part: one group / location / area printed on its own, tag: what the screen filter shows (no signatures then),
        label: added to the title only (what an employee's print code covers),
        signs: [{n, p, img, t}] signatures made on the phone } */
function sheet(o){const m=o.m,k=kindOf(m),sec=secOf(m),wh=k==='wh',as=k==='as';
 const pos=new Map(o.all.map((it,i)=>[it,i]));const sOrd=[...new Set(o.all.map(sec))];
 const its=[...o.items].sort((a,b)=>sOrd.indexOf(sec(a))-sOrd.indexOf(sec(b))||(pos.get(a)??0)-(pos.get(b)??0));
 const manyW=wh&&new Set(o.all.map(i=>i.w)).size>1;
 const groups=[];for(const it of its){const g=sec(it);let G=groups[groups.length-1];if(!G||G.g!==g){G={g,rows:[]};groups.push(G)}
  const c=o.get(it),has=!!(c&&c.en&&c.en.length),t=has?c.t:0;
  const row={c:String(it.c||'').startsWith('x-')||as?'':it.c,n:it.n+(manyW&&it.w?' · '+it.w:''),u:as?(it.g||''):(it.u||''),ex:has?expr(c.en):'',v:has?num(t):''};
  if(wh||as){row.b=num(+it.b||0);const d=has?t-(+it.b||0):null;row.d=d==null?'':Math.abs(d)<EPS?'0':(d>0?'+':'')+num(d)}
  G.rows.push(row)}
 const S=(o.signs||[]).filter(g=>g&&g.img);let sign=null;
 if(!o.tag){
  if(k==='br'||k==='eq'){if(!o.part){
   const e=S.map(g=>eBox(g.p?(BOX_OF[g.p]||g.p):'إمضاء',g));const done=new Set(S.map(g=>BOX_OF[g.p]||g.p).filter(Boolean));
   sign=[...e,...(k==='eq'?(S.length?[]:SIGN_EQ):SIGN_BR.filter(l=>!done.has(l))).map(l=>({l,name:''}))]}}
  else{const gs=o.part?[o.part]:groups.map(G=>G.g);sign=[];
   for(const g of gs){const e=S.filter(x=>x.p===g);if(e.length)e.forEach(x=>sign.push(eBox('مسئول '+g,x)));else sign.push({l:'مسئول '+g,name:wh?(o.names?.['@g|'+g]||''):''})}
   sign.push({l:'المحاسب',name:''})}}
 const now=new Date();const extra=o.part||o.tag||o.label||'';
 return {title:title(m)+(extra?' — '+extra:''),tag:'',sub:(k==='br'||k==='eq')?'الموظف: '+(m.by||'—'):'تاريخ الجرد: '+(m.date?lr(m.date):'—'),info:'',
  cols:wh?COLS_WH:as?COLS_AS:COLS_BR,groups,sign,foot:'اتطبع '+lr(ymd(now)+' '+now.toTimeString().slice(0,5))}}

window.JardPDF={SIGN_BR,SIGN_EQ,make:async d=>toPdf(await build(d),d.title),pages:build,sheet,title,kindOf,secOf,expr};
})();
