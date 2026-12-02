// Shared permanent public reference namespace, independent of financial UUIDs.
const ID_PREFIX='payout_ref_id:',CODE_PREFIX='payout_ref_code:';
const key=(kind,id)=>ID_PREFIX+kind+':'+id;
const legacy=id=>'#'+String(id||'').replace(/-/g,'').slice(0,12).toUpperCase();
// A single SQLite statement creates both keys or neither. The settings primary
// key serializes concurrent allocations; fixed-width keys sort numerically.
function allocate(db,kind,id){
 const k=key(kind,id);
 return db.prepare(`INSERT INTO settings(key,value)
 WITH next(n) AS (SELECT COALESCE(CAST(substr(MAX(key),?) AS INTEGER),-1)+1
   FROM settings WHERE key>=? AND key<?),
 pair(k,v) AS (
   SELECT ?,printf('%05d',n) FROM next
   UNION ALL SELECT ?||printf('%05d',n),? FROM next
 )
 SELECT k,v FROM pair WHERE (SELECT n FROM next)<100000
 AND NOT EXISTS(SELECT 1 FROM settings WHERE key=?)`)
 .bind(CODE_PREFIX.length+1,CODE_PREFIX,CODE_PREFIX+'99999~',k,CODE_PREFIX,k,k);
}
async function lookup(db,kind,ids){
 const result=new Map();
 for(let i=0;i<ids.length;i+=80){
  const chunk=ids.slice(i,i+80),keys=chunk.map(id=>key(kind,id));
  const rows=await db.prepare('SELECT key,value FROM settings WHERE key IN ('+keys.map(()=>'?').join(',')+')').bind(...keys).all();
  for(const r of rows.results||[])if(/^\d{5}$/.test(r.value))result.set(r.key.slice((ID_PREFIX+kind+':').length),'#'+r.value);
 }
 return result;
}
// Lazy backfill only on authenticated reads / actual persisted transactions.
// Failure must never undo a payment; retain the old full reference as fallback.
export async function payoutReferences(env,kind,ids){
 const unique=[...new Set(ids.filter(Boolean))];
 if(!unique.length)return new Map();
 let refs=new Map();
 try{
  refs=await lookup(env.DB,kind,unique);
  const missing=unique.filter(id=>!refs.has(id));
  for(let i=0;i<missing.length;i+=40)await env.DB.batch(missing.slice(i,i+40).map(id=>allocate(env.DB,kind,id)));
  if(missing.length)for(const [id,code] of await lookup(env.DB,kind,missing))refs.set(id,code);
 }catch{} 
 for(const id of unique)if(!refs.has(id))refs.set(id,legacy(id));
 return refs;
}
export async function attachPayoutReferences(env,kind,rows){
 const refs=await payoutReferences(env,kind,rows.map(r=>r.id));
 return rows.map(r=>({...r,public_code:refs.get(r.id)}));
}
export async function payoutReference(env,kind,id){
 return (await payoutReferences(env,kind,[id])).get(id)||legacy(id);
}
