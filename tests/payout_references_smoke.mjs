import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {payoutReferences,payoutReference,attachPayoutReferences} from '../src/payout-references.js';
import {maskMemberName,maskBankAccount} from '../src/telegram-cards.js';
const db=new DatabaseSync(':memory:');
db.exec('CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)');
class Stmt{
 constructor(sql){this.sql=sql;this.args=[];}
 bind(...args){this.args=args;return this;}
 async all(){return {results:db.prepare(this.sql).all(...this.args)};}
 async run(){return {meta:{changes:db.prepare(this.sql).run(...this.args).changes}};}
}
const env={DB:{prepare:s=>new Stmt(s),async batch(stmts){
 db.exec('BEGIN');try{const r=[];for(const s of stmts)r.push(await s.run());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}
}}};
assert.equal(await payoutReference(env,'bank','old-uuid'),'#00000');
assert.equal(await payoutReference(env,'card','old-uuid'),'#00001');
assert.equal(await payoutReference(env,'bank','old-uuid'),'#00000');
const refs=await payoutReferences(env,'card',['a','b','a']);
assert.equal(refs.size,2);assert.equal(refs.get('a'),'#00002');assert.equal(refs.get('b'),'#00003');
assert.equal((await attachPayoutReferences(env,'card',[{id:'b',status:'paid'}]))[0].public_code,'#00003');
assert.equal(db.prepare("SELECT COUNT(*) n FROM settings").get().n,8);
db.prepare('INSERT INTO settings VALUES(?,?)').run('payout_ref_code:99998','existing');
assert.equal(await payoutReference(env,'bank','last'),'#99999');
assert.equal(await payoutReference(env,'bank','overflow-uuid'),'#OVERFLOWUUID');
assert.equal(await payoutReference(env,'card','a'),'#00002');
assert.equal(maskBankAccount('0912345637'),'09******37');
assert.equal(maskBankAccount('123'),'******');
assert.equal(maskMemberName('Văn Tường'),'Văn ***g');
assert.notEqual(maskMemberName('AB'),'AB');
console.log('PASS: shared stable numeric payout codes, no reuse at exhaustion, legacy fallback and privacy masks.');
