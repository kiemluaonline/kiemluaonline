// Shared permanent public reference namespace, independent of financial UUIDs.
const ID_PREFIX='payout_ref_id:',CODE_PREFIX='payout_ref_code:';
const key=(kind,id)=>ID_PREFIX+kind+':'+id;
const legacy=id=>'#'+String(id||'').replace(/-/g,'').slice(0,12).toUpperCase();
const CODE_MIN=10000,CODE_RANGE=90000;
const CODE_LIMIT=Math.floor(0x100000000/CODE_RANGE)*CODE_RANGE;
function randomCode(){
 const sample=new Uint32Array(1);
 do{crypto.getRandomValues(sample);}while(sample[0]>=CODE_LIMIT);
 return String(CODE_MIN+(sample[0]%CODE_RANGE));
}
// Both keys are written in one SQLite statement. A primary-key collision on
// either the request ID or the shared code key inserts neither row; retry with
// a fresh cryptographically-random five-digit code.
function allocate(db,kind,id){
 const idKey=key(kind,id),code=randomCode(),codeKey=CODE_PREFIX+code;
 return db.prepare(`WITH candidate(id_key,code_key,code) AS (VALUES(?,?,?))
   INSERT INTO settings(key,value)
   SELECT id_key,code FROM candidate
     WHERE NOT EXISTS(SELECT 1 FROM settings WHERE key IN (id_key,code_key))
   UNION ALL
   SELECT code_key,id_key FROM candidate
     WHERE NOT EXISTS(SELECT 1 FROM settings WHERE key IN (id_key,code_key))`)
  .bind(idKey,codeKey,code);
}
async function allocateOne(db,kind,id){
 for(let attempt=0;attempt<100;attempt++){
  const result=await allocate(db,kind,id).run();
  if(Number(result.meta?.changes)===2)return;
  // Another request may have allocated this same ID concurrently.
  if((await lookup(db,kind,[id])).has(id))return;
 }
 throw new Error('Unable to allocate a unique five-digit payout reference.');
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
  for(let i=0;i<missing.length;i+=40){
   const chunk=missing.slice(i,i+40);
   await env.DB.batch(chunk.map(id=>allocate(env.DB,kind,id)));
   const resolved=await lookup(env.DB,kind,chunk);
   for(const [id,code] of resolved)refs.set(id,code);
   // Retry only rare random-code collisions or concurrent allocations not
   // visible to the first lookup; normal backfills remain batched.
   for(const id of chunk)if(!refs.has(id))await allocateOne(env.DB,kind,id);
   for(const [id,code] of await lookup(env.DB,kind,chunk))refs.set(id,code);
  }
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
