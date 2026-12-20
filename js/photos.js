/* photos on the phone: the picture files live in IndexedDB (localStorage is far too small), the list of photos lives with the count.
   JardPhotos.shrink(file) -> JPEG Blob, longest side at most 1280px, quality .75, turned the right way up.
   put/get/del by photo id; all() for the backup. */
(function(){
const DB='jard-photos',ST='p';let dbp=null;
function db(){if(!dbp)dbp=new Promise((res,rej)=>{if(!self.indexedDB)return rej(new Error('no indexedDB'));const r=indexedDB.open(DB,1);
 r.onupgradeneeded=()=>r.result.createObjectStore(ST);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}).catch(e=>{dbp=null;throw e});return dbp}
async function tx(mode,fn){const d=await db();return new Promise((res,rej)=>{const t=d.transaction(ST,mode);const s=t.objectStore(ST);let out;const r=fn(s);
 if(r)r.onsuccess=()=>{out=r.result};t.oncomplete=()=>res(out);t.onerror=t.onabort=()=>rej(t.error||new Error('idb'))})}
const put=(id,blob)=>tx('readwrite',s=>s.put(blob,id));
const get=id=>tx('readonly',s=>s.get(id)).catch(()=>null);
const del=id=>tx('readwrite',s=>s.delete(id)).catch(()=>{});
const keys=()=>tx('readonly',s=>s.getAllKeys()).catch(()=>[]);

async function decode(file){
 if(self.createImageBitmap){try{return await createImageBitmap(file,{imageOrientation:'from-image'})}catch(e){}}
 return new Promise((res,rej)=>{const u=URL.createObjectURL(file);const i=new Image();i.onload=()=>{URL.revokeObjectURL(u);res(i)};i.onerror=()=>{URL.revokeObjectURL(u);rej(new Error('bad image'))};i.src=u});
}
async function shrink(file,max=1280,q=.75){
 const im=await decode(file);const w=im.width||im.naturalWidth,h=im.height||im.naturalHeight;if(!w||!h)throw new Error('bad image');
 const k=Math.min(1,max/Math.max(w,h));const c=document.createElement('canvas');c.width=Math.round(w*k);c.height=Math.round(h*k);
 const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(im,0,0,c.width,c.height);im.close?.();
 const b=await new Promise(r=>c.toBlob(r,'image/jpeg',q));if(!b)throw new Error('encode');return b}
const toData=b=>new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>rej(r.error);r.readAsDataURL(b)});
const fromData=async u=>(await fetch(u)).blob();
window.JardPhotos={put,get,del,keys,shrink,toData,fromData};
})();
