/* ERP file (ERPNext "Bulk Edit Items" CSV): puts a branch count into the qty column and touches nothing else.
   No screen code here: used by js/app.js, and can be tested on its own.
   The file is kept as text and only the qty cells are cut and replaced, so quotes, line ends and every other column stay exactly as they came. */
(function(root){
const NEED=['item_code','warehouse','qty','batch_no'];
const HEAD=7;/* the template: 7 lines, column names in the third */
const EPS=1e-6;
const bad=(m,x)=>Object.assign(new Error(m),{erp:true},x||{});
const round=n=>{const r=Math.round(n*1e6)/1e6;return r===0?0:r};
/* cells as [start,end,value,quoted] over the text */
function cells(s){const rows=[];let r=[],i=0;const N=s.length;
 while(i<N){let a=i,v,q=false;
  if(s[i]==='"'){q=true;let j=i+1;for(;;){j=s.indexOf('"',j);if(j<0)throw bad('الملف مقطوع أو فيه علامة تنصيص مفتوحة في السطر '+(rows.length+1));if(s[j+1]==='"'){j+=2;continue}break}
   v=s.slice(i+1,j).replace(/""/g,'"');i=j+1;
   if(i<N&&s[i]!==','&&s[i]!=='\r'&&s[i]!=='\n')throw bad('شكل السطر '+(rows.length+1)+' مش مظبوط')}
  else{while(i<N&&s[i]!==','&&s[i]!=='\r'&&s[i]!=='\n')i++;v=s.slice(a,i)}
  r.push([a,i,v,q]);
  if(i<N&&s[i]===','){i++;if(i===N)r.push([i,i,'',false]);else if(s[i]==='\r'||s[i]==='\n'){r.push([i,i,'',false])}else continue}
  if(s[i]==='\r')i++;if(s[i]==='\n')i++;
  rows.push(r);r=[]}
 if(r.length)rows.push(r);return rows}
function parse(buf){const b=new Uint8Array(buf);
 if(b[0]===0x50&&b[1]===0x4b||b[0]===0xd0&&b[1]===0xcf)throw bad('ده ملف Excel. محتاج ملف الـ CSV زي ما نزل من ERP');
 let text;try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b)}catch(e){throw bad('ترميز الملف مش UTF-8. غالبًا اتفتح في Excel واتحفظ — نزّله من ERP تاني')}
 const rows=cells(text);const H=(rows[2]||[]).map(c=>c[2].trim());
 const miss=NEED.filter(n=>!H.includes(n));
 if(miss.length)throw bad(miss.length===NEED.length?'ده مش قالب ERP: أسماء الأعمدة ('+NEED.join('، ')+') مش موجودة في السطر 3':(miss.length===1?'الشيت ناقص عمود: ':'الشيت ناقص أعمدة: ')+miss.join('، '),{miss});
 const twice=NEED.filter(n=>H.filter(h=>h===n).length>1);if(twice.length)throw bad('العمود ده متكرر في الشيت: '+twice.join('، '));
 const at=Object.fromEntries(NEED.concat('item_name').map(n=>[n,H.indexOf(n)]));const last=Math.max(...NEED.map(n=>at[n]));
 const D=[],byCode=new Map(),W=new Set();
 rows.forEach((r,i)=>{if(i<HEAD)return;if(r.length===1&&!r[0][2].trim())return;/* empty line */
  if(r.length<=last)throw bad('السطر '+(i+1)+' في الشيت ناقص أعمدة');
  const g=n=>at[n]<0?'':r[at[n]][2].trim();const qc=r[at.qty];
  const o={line:i+1,c:g('item_code'),n:g('item_name'),w:g('warehouse'),b:g('batch_no'),q:qc[2].trim(),cell:qc};
  if(o.w)W.add(o.w);D.push(o);if(!byCode.has(o.c))byCode.set(o.c,[]);byCode.get(o.c).push(o)});
 if(!D.length)throw bad('الشيت مفيهوش أصناف');
 if(!W.size)throw bad('عمود warehouse فاضي في الشيت');
 if(W.size>1)throw bad('الشيت فيه أكتر من مخزن: '+[...W].join('، ')+'. لازم شيت لكل فرع لوحده');
 return {text,rows:D,byCode,wh:[...W][0],batch:D.filter(x=>x.b).length,plain:D.filter(x=>!x.b).length}}
/* can a quantity go to this code? '' = yes, else why not */
function why(S,c){if(!c)return 'nocode';const R=S.byCode.get(c);if(!R)return 'miss';const P=R.filter(x=>!x.b);return !P.length?'batch':P.length>1?'dup':''}
/* items: [{id,c,n,g,u,fresh,counted,total}] (c empty = no code); links: {id:{c}}.
   Every item with a quantity ends in exactly one of: moved, left (nowhere to put it), skip (fresh meat).
   Fresh meat never goes to ERP: its quantities stay out, and the rows of codes that only fresh items have are left exactly as they came (P.keep) */
function plan(S,items,links){links=links||{};
 const raw=new Set(items.filter(i=>!i.fresh&&i.c).map(i=>i.c));
 const P={counted:[],moved:[],left:[],skip:[],neg:[],none:[],zero:[],put:new Map()};
 for(const it of items){if(it.fresh){if(it.counted&&Math.abs(round(it.total))>=EPS){P.counted.push(it);P.skip.push(it)}continue}
  if(!it.counted){P.none.push(it);continue}
  const t=round(it.total);if(Math.abs(t)<EPS){P.zero.push(it);continue}
  P.counted.push(it);if(t<0)P.neg.push(it);
  const lk=links[it.id]?.c||'';const code=lk||it.c;const y=it.orphan?'orphan':why(S,code);
  if(y){P.left.push({it,why:y,lk,code});continue}
  P.moved.push({it,lk,code});if(!P.put.has(code))P.put.set(code,{t:0,its:[]});const x=P.put.get(code);x.t=round(x.t+t);x.its.push(it)}
 P.keep=new Set(items.filter(i=>i.fresh&&i.c&&!raw.has(i.c)&&!P.put.has(i.c)).map(i=>i.c));
 P.sum=[...P.put].filter(([,x])=>x.its.length>1).map(([c,x])=>({c,...x}));
 P.negOut=[...P.put].filter(([,x])=>x.t<0).map(([c,x])=>({c,...x}));
 P.gone=S.rows.filter(r=>!r.b&&!P.keep.has(r.c)&&Number(r.q)&&!(P.put.get(r.c)?.t)).map(r=>({c:r.c,n:r.n,q:Number(r.q)}));
 P.ok=P.counted.length===P.moved.length+P.left.length+P.skip.length;return P}
/* the new file as bytes. Checks itself against the original before giving it back */
function build(S,P){let out='',at=0;
 for(const r of S.rows){if(r.b||P.keep.has(r.c))continue;const v=P.put.get(r.c)?.t??0;const [a,b,,quoted]=r.cell;
  if(r.q!==''&&Number(r.q)===v)continue;/* the same number already */
  const t=quoted&&r.q!==''?'"'+v+'"':String(v);out+=S.text.slice(at,a)+t;at=b}
 out+=S.text.slice(at);const bytes=new TextEncoder().encode(out);check(S,P,bytes);return bytes}
function check(S,P,bytes){const no=()=>{throw bad('المراجعة الأخيرة للملف مطلعتش مظبوطة، فمنزّلتوش. جرّب ترفع الشيت من الأول')};
 const text=new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes);const A=cells(S.text),B=cells(text);if(A.length!==B.length)no();
 const q=A[2].findIndex(c=>c[2].trim()==='qty');const R=new Map(S.rows.map(r=>[r.line-1,r]));const cut=(s,rs,i)=>{const c=rs[i],n=rs[i+1];return s.slice(c[0][0],n?n[0][0]:s.length)};
 const seen=new Set();
 for(let i=0;i<A.length;i++){const r=R.get(i);if(!r||r.b||P.keep.has(r.c)){if(cut(S.text,A,i)!==cut(text,B,i))no();continue}
  const x=cut(S.text,A,i),y=cut(text,B,i),o=A[i][0][0],p=B[i][0][0];
  if(x.slice(0,A[i][q][0]-o)!==y.slice(0,B[i][q][0]-p)||x.slice(A[i][q][1]-o)!==y.slice(B[i][q][1]-p))no();
  const put=P.put.get(r.c);if(put)seen.add(r.c);if(B[i][q][2].trim()===''||Number(B[i][q][2])!==(put?.t??0))no()}
 if(seen.size!==P.put.size||!P.ok)no()}
root.JardERP={parse,plan,build,why,cells};
})(typeof window!=='undefined'?window:globalThis);
