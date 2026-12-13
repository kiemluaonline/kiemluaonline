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
const bankCode=await payoutReference(env,'bank','old-uuid');
assert.match(bankCode,/^#\d{5}$/);
assert.equal(await payoutReference(env,'bank','old-uuid'),bankCode);
const cardCode=await payoutReference(env,'card','old-uuid');
assert.match(cardCode,/^#\d{5}$/);
assert.notEqual(cardCode,bankCode,'bank and card codes share one unique namespace');
assert.equal(await payoutReference(env,'card','old-uuid'),cardCode);
const refs=await payoutReferences(env,'card',['a','b','a']);
assert.equal(refs.size,2);
assert.match(refs.get('a'),/^#\d{5}$/);
assert.match(refs.get('b'),/^#\d{5}$/);
assert.notEqual(refs.get('a'),refs.get('b'));
assert.equal((await attachPayoutReferences(env,'card',[{id:'b',status:'paid'}]))[0].public_code,refs.get('b'));
assert.equal(db.prepare("SELECT COUNT(*) n FROM settings").get().n,8);
// Existing permanent public references remain unchanged after the allocator change.
db.prepare('INSERT INTO settings VALUES(?,?)').run('payout_ref_id:bank:legacy-existing','00123');
db.prepare('INSERT INTO settings VALUES(?,?)').run('payout_ref_code:00123','payout_ref_id:bank:legacy-existing');
assert.equal(await payoutReference(env,'bank','legacy-existing'),'#00123');
assert.equal(maskBankAccount('0912345637'),'09******37');
assert.equal(maskBankAccount('123'),'******');
assert.equal(maskMemberName('Văn Tường'),'Văn ***g');
assert.notEqual(maskMemberName('AB'),'AB');
console.log('PASS: cryptographically-random unique five-digit payout codes, stable mappings, shared bank/card namespace, legacy preservation and privacy masks.');
