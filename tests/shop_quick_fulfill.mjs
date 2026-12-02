// Kiểm thử thao tác Admin thêm sản phẩm và thông báo đúng tài khoản trong một giao dịch.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { shopAPI } from '../src/shop.js';
import { adminShopPage, shopCard, shopPage } from '../public/shop-ui.js';

const sql=new DatabaseSync(':memory:');
sql.exec(readFileSync(new URL('../migrations/0001_init.sql',import.meta.url),'utf8'));
sql.exec(readFileSync(new URL('../migrations/0002_shop.sql',import.meta.url),'utf8'));
sql.prepare("INSERT INTO users(id,email,name,password_hash,password_salt,referral_code,role) VALUES(?,?,?,?,?,?,?)")
  .run('u1','u1@example.com','Khách A','pw','salt','REFU1','member');
sql.prepare("INSERT INTO users(id,email,name,password_hash,password_salt,referral_code,role) VALUES(?,?,?,?,?,?,?)")
  .run('u2','u2@example.com','Khách B','pw','salt','REFU2','member');
const req1=randomUUID(),req2=randomUUID(),req3=randomUUID();
const addReq=sql.prepare("INSERT INTO shop_requests(id,code,user_id,channel,note,status) VALUES(?,?,?,?,?,'pending')");
addReq.run(req1,'SP-TEST1','u1','zalo','Mua áo xanh');
addReq.run(req2,'SP-TEST2','u2','telegram','Mua sạc');
addReq.run(req3,'SP-TEST3','u1','zalo','Mua đồ chơi');
class Statement{
 constructor(q){this.q=q;this.values=[];}
 bind(...values){this.values=values;return this;}
 async first(){return sql.prepare(this.q).get(...this.values)||null;}
 async all(){return {results:sql.prepare(this.q).all(...this.values)};}
 async run(){const r=sql.prepare(this.q).run(...this.values);return {meta:{changes:r.changes}};}
}
const DB={
 prepare:q=>new Statement(q),
 async batch(commands){
   sql.exec('BEGIN');
   try{
     const result=[];
     for(const cmd of commands)result.push(await cmd.run());
     sql.exec('COMMIT');return result;
   }catch(e){sql.exec('ROLLBACK');throw e;}
 }
};
const env={DB};
const H={
 auth:async(req,env,role)=>{
   const user=req.headers.get('X-User')||'u1';
   if(role==='admin'&&user!=='admin')throw Object.assign(new Error('Forbidden'),{status:403});
   return {id:user,role:user==='admin'?'admin':'member'};
 },
 readBody:req=>req.json(),
 fail:(status,message)=>{throw Object.assign(new Error(message),{status});},
 json:(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}}),
 id:randomUUID,
 str:(v,max=300)=>String(v??'').trim().slice(0,max)
};
async function call(path,method='GET',body,user='u1'){
 const req=new Request('https://example.org'+path,{
   method,headers:{'X-User':user,...(body?{'Content-Type':'application/json'}:{})},
   body:body?JSON.stringify(body):undefined
 });
 try{
   const res=await shopAPI(req,env,H);
   assert.ok(res);return {status:res.status,data:await res.json()};
 }catch(e){
   if(e.status)return {status:e.status,data:{error:e.message}};
   throw e;
 }
}
const payload={status:'ready_new',title:'Áo xanh',link:'https://vt.tiktok.com/ZS123456/',category:'fashion'};
const form=await adminShopPage({
 api:async()=>({products:[],requests:[{id:req1,code:'SP-TEST1',name:'Khách A',email:'u1@example.com',note:'Mua áo xanh',channel:'zalo',status:'pending'}],contacts:{zalo:'',telegram:''}}),
 esc:x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
 field:(name,label)=>'<label>'+label+'</label><input name="'+name+'">',select:()=>'',heading:()=>'',state:{shopEdit:null}
});
assert.match(form,/data-action="shop-showcase-ready"/);
assert.match(form,/data-form="shop-showcase"/);
assert.doesNotMatch(form,/data-form="shop-fulfill"|name="shop-product-photo"|data-form="shop-contact"/);
assert.doesNotMatch(form,/shop-guide-image|Ảnh hướng dẫn/);
const mockGuidePhoto=Buffer.concat([Buffer.from([255,216,255,224]),Buffer.alloc(1200,55),Buffer.from([255,217])]);
const mockImage='data:image/jpeg;base64,'+mockGuidePhoto.toString('base64');
const unauthorized=await call('/api/admin/shop/guide-images/showcase','PUT',{image_data:mockImage});
assert.equal(unauthorized.status,403,'Members cannot change guide images.');
const malformed=await call('/api/admin/shop/guide-images/showcase','PUT',{image_data:'data:image/png;base64,ABCD'},'admin');
assert.equal(malformed.status,400);
for(const type of ['showcase','catalog','request','order']){
 const put=await call('/api/admin/shop/guide-images/'+type,'PUT',{image_data:mockImage},'admin');
 assert.equal(put.status,200);
 assert.equal(put.data.image_url,'/api/shop/guide-images/'+type);
 const res=await shopAPI(new Request('https://example.org/api/shop/guide-images/'+type,{headers:{'X-User':'u1'}}),env,H);
 assert.equal(res.status,200);
 assert.equal(res.headers.get('Content-Type'),'image/jpeg');
 assert.equal(Buffer.from(await res.arrayBuffer()).equals(mockGuidePhoto),true);
}
const guidesAvailable=(await call('/api/shop')).data;
assert.deepEqual(guidesAvailable.guide_images,{showcase:true,catalog:true,request:true,order:true});
assert.equal(JSON.stringify(guidesAvailable).includes(mockImage),false,'Guide payload must never be embedded in listing JSON.');
const guidesPage=await shopPage({api:async()=>guidesAvailable,esc:x=>String(x),state:{shopCategory:'all'}});
assert.doesNotMatch(guidesPage,/shop\/guide-images|Xem ảnh hướng dẫn|Chạm vào ảnh để xem lớn/);
assert.match(guidesPage,/Bấm Vào trang trưng bày TikTok/);
assert.match(guidesPage,/Website tạo mã yêu cầu riêng/);
assert.match(guidesPage,/không phải ID sản phẩm hay mã yêu cầu/);
assert.doesNotMatch(readFileSync(new URL('../public/shop-orders-ui.js',import.meta.url),'utf8'),/shop\/guide-images|guide_images/);
assert.doesNotMatch(await adminShopPage({api:async()=>({...guidesAvailable,requests:[]}),esc:x=>String(x),heading:()=>''}),/shop-guide-image|Ảnh hướng dẫn/);
assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM wallet_entries').get().n,0,'Saving tutorials must never touch wallets.');
const eraseGuide=await call('/api/admin/shop/guide-images/request','PUT',{image_data:''},'admin');
assert.equal(eraseGuide.status,200);
assert.equal((await call('/api/shop')).data.guide_images.request,false);
assert.equal((await call('/api/shop')).data.guide_images.showcase,true);
assert.equal((await call('/api/shop')).data.guide_images.catalog,true);

const showroom='https://www.tiktok.com/@tramcolua/shop?tab=products';
const invalidShowcase=await call('/api/admin/shop/showcase','PUT',{url:'https://tiktok.com.evil.example/shop'},'admin');
assert.equal(invalidShowcase.status,400,'Do not allow fake TikTok domains.');
assert.equal((await call('/api/admin/shop/showcase','PUT',{url:showroom})).status,403,
 'Members must not edit the showcase URL.');
const savedShowcase=await call('/api/admin/shop/showcase','PUT',{url:showroom},'admin');
assert.equal(savedShowcase.status,200);
assert.equal(savedShowcase.data.showcase_url,showroom);
assert.equal(sql.prepare("SELECT value FROM settings WHERE key='shop_showcase_url'").get().value,showroom);
const readStorefront=(await call('/api/shop')).data;
assert.equal(readStorefront.showcase_url,showroom,'Members should receive the Admin storefront URL.');
assert.equal((await call('/api/admin/shop','GET',undefined,'admin')).data.showcase_url,showroom);
const showcasePage=await shopPage({
 api:async()=>readStorefront,esc:x=>String(x),state:{shopCategory:'all'}
});
assert.match(showcasePage,/href="https:\/\/www\.tiktok\.com\/@tramcolua\/shop\?tab=products"/);
assert.match(showcasePage,/Vào trang trưng bày/);
assert.match(showcasePage,/Hướng dẫn &amp; quy định/);
assert.match(showcasePage,/Đã mua – Báo ID đơn hàng/);
assert.match(showcasePage,/data-action="shop-paste-link"/);
assert.match(showcasePage,/data-action="shop-report-order"/);
assert.match(showcasePage,/data-action="shop-history-requests"/);
assert.match(showcasePage,/data-action="shop-history-orders"/);
assert.doesNotMatch(showcasePage,/shop-catalog|shop-product-card|shop-start-request|Zalo|Telegram/);
assert.doesNotMatch(showcasePage,/hoa hồng|tiếp thị liên kết|Affiliate/i);
const hiddenShowcase=await call('/api/admin/shop/showcase','PUT',{url:''},'admin');
assert.equal(hiddenShowcase.status,200);
assert.equal((await call('/api/shop')).data.showcase_url,'');
const hiddenPage=await shopPage({
 api:async()=>({products:[],requests:[],contacts:{zalo:'',telegram:''},showcase_url:''}),
 esc:x=>String(x),state:{shopCategory:'all'}
});
assert.match(hiddenPage,/Trang trưng bày đang được cập nhật/);
assert.match(hiddenPage,/data-action="shop-report-order"/);
assert.doesNotMatch(hiddenPage,/shop-catalog|shop-product-card/);
const created=await call('/api/admin/shop/requests/'+req1,'POST',payload,'admin');
assert.equal(created.status,200);
assert.equal(sql.prepare('SELECT COUNT(*) n FROM shop_products').get().n,1);
const done=sql.prepare('SELECT status,product_id,seen_at FROM shop_requests WHERE id=?').get(req1);
assert.equal(done.status,'ready');
assert.ok(done.product_id);
assert.equal(done.seen_at,null);
assert.equal(sql.prepare('SELECT is_active FROM shop_products WHERE id=?').get(done.product_id).is_active,1);

const rawPhoto=Buffer.concat([Buffer.from([255,216,255,224]),Buffer.alloc(1190,99),Buffer.from([255,217])]);
const encodedPhoto='data:image/jpeg;base64,'+rawPhoto.toString('base64');
const imagePath='/api/shop/images/'+done.product_id;
const notYet=await call(imagePath,'GET');
assert.equal(notYet.status,404,'Need image upload before the photo is shown.');
const invalidImage=await call('/api/admin/shop/products/'+done.product_id+'/image','PUT',{image_data:'data:image/png;base64,AAAA'},'admin');
assert.equal(invalidImage.status,400,'Only compressed JPEG is accepted.');
assert.equal((await call('/api/admin/shop/products/'+done.product_id+'/image','PUT',{image_data:encodedPhoto})).status,403,
 'Members must never upload product images.');
const uploadedImage=await call('/api/admin/shop/products/'+done.product_id+'/image','PUT',{image_data:encodedPhoto},'admin');
assert.equal(uploadedImage.status,200);
assert.equal(uploadedImage.data.image_url,imagePath);
const imgResponse=await shopAPI(new Request('https://example.org'+imagePath,{
 headers:{'X-User':'u1'}}),env,H);
assert.equal(imgResponse.status,200);
assert.equal(imgResponse.headers.get('Content-Type'),'image/jpeg');
assert.equal(imgResponse.headers.get('Cache-Control'),'private, no-store');
assert.equal(Buffer.from(await imgResponse.arrayBuffer()).equals(rawPhoto),true,'Image body should be identical to uploaded bytes.');
const displayedPhoto=(await call('/api/shop')).data.products.find(x=>x.id===done.product_id);
assert.equal(displayedPhoto.image_url,imagePath,'Member list should use image URL, not embed base64 images.');
assert.ok(!JSON.stringify((await call('/api/shop')).data).includes(encodedPhoto),'Do not download image bytes in API listing.');
const displayedCard=shopCard(displayedPhoto,x=>String(x));
assert.match(displayedCard,/class="shop-product-photo"/,'Real product photo must replace decorative emoji.');
assert.match(displayedCard,/shop-has-photo/,'Product photos should have a separate uncropped frame.');
const responsiveStyles=readFileSync(new URL('../public/shop.css',import.meta.url),'utf8');
assert.match(responsiveStyles,/\.shop-product-art\.shop-has-photo\s*\{[^}]*aspect-ratio:1\/1/,
 'Actual product photos must use an aspect-ratio instead of fixed crop height.');
assert.match(responsiveStyles,/\.shop-product-art \.shop-product-photo\s*\{[^}]*object-fit:contain/,
 'Image must fit completely inside the frame, not be cropped.');
assert.doesNotMatch(responsiveStyles,/\.shop-product-art \.shop-product-photo\s*\{[^}]*object-fit:cover/,
 'Product photos must never use cover cropping.');
assert.match(responsiveStyles,/@media\(max-width:570px\)\s*\{\s*\.shop-product-art\.shop-has-photo[^}]*\}\s*\.shop-product-art \.shop-product-photo\{object-fit:contain/,
 'Mobile layout should also show whole photo.');
assert.match(displayedCard,/loading="lazy"/,'Do not eagerly load all product images.');
assert.doesNotMatch(displayedCard,/shop-art-icon/,'Do not duplicate emoji when a product has a photo.');
const updatedAdmin=(await call('/api/admin/shop','GET',undefined,'admin')).data.products;
assert.equal(updatedAdmin.find(x=>x.id===done.product_id).image_url,imagePath,'Admin can preview saved image.');

const adminWithPhoto=await adminShopPage({
 api:async()=>({products:updatedAdmin,requests:[],contacts:{zalo:'',telegram:''}}),
 esc:x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
 field:()=>'',select:()=>'',heading:()=>'',state:{shopEdit:null}
});
assert.doesNotMatch(adminWithPhoto,/shop-admin-product-icon|shop-product-form/,'Saved product data is retained but no catalogue UI.');
const imageRemoval=await call('/api/admin/shop/products/'+done.product_id+'/image','PUT',{image_data:''},'admin');
assert.equal(imageRemoval.status,200);
assert.equal((await call('/api/shop')).data.products.find(x=>x.id===done.product_id).image_url,'');
assert.equal(sql.prepare("SELECT COUNT(*) n FROM settings WHERE key=?").get('shop_product_image:'+done.product_id).n,0);
assert.equal(sql.prepare('SELECT COUNT(*) n FROM shop_products WHERE id=?').get(done.product_id).n,1,
 'Removing image must preserve the product.');
assert.equal(sql.prepare('SELECT COUNT(*) n FROM wallet_entries').get().n,0,
 'Photos must never change the member wallet.');
console.log('PASS: product images upload, member viewing, lightweight listing, photo removal and wallet unchanged.');

assert.equal((await call('/api/shop/alerts')).data.unread,1);
assert.equal((await call('/api/shop/alerts','GET',undefined,'u2')).data.unread,0);
const myShop=(await call('/api/shop')).data;
assert.equal(myShop.requests.find(r=>r.code==='SP-TEST1').status,'ready');
assert.equal(myShop.requests.find(r=>r.code==='SP-TEST1').product_title,'Áo xanh');
assert.equal((await call('/api/shop','GET',undefined,'u2')).data.requests.length,1);
const same=await call('/api/admin/shop/requests/'+req1,'POST',payload,'admin');
assert.equal(same.status,409,'Repeated submission must fail');
assert.equal(sql.prepare('SELECT COUNT(*) n FROM shop_products').get().n,1,'Do not leave duplicate products');
const invalid=await call('/api/admin/shop/requests/'+req3,'POST',{...payload,link:'https://bad.example/phishing'},'admin');
assert.equal(invalid.status,400);
assert.equal(sql.prepare('SELECT status FROM shop_requests WHERE id=?').get(req3).status,'pending');
const missing=await call('/api/admin/shop/requests/'+randomUUID(),'POST',payload,'admin');
assert.equal(missing.status,409);
assert.equal(sql.prepare('SELECT COUNT(*) n FROM shop_products').get().n,1,'Do not leave orphan products');
assert.equal((await call('/api/shop/requests/read','POST',{},'u1')).status,200);
assert.equal((await call('/api/shop/alerts')).data.unread,0);
assert.equal(sql.prepare('SELECT COUNT(*) n FROM wallet_entries').get().n,0,'Product announcements must not credit Lúa');
// Không áp giới hạn lượt/ngày hay số yêu cầu đang chờ đối với mua sắm.
sql.prepare("INSERT INTO settings(key,value) VALUES('shop_contact_zalo','https://zalo.me/0988734511')").run();
for(let i=0;i<21;i++){
 const result=await call('/api/shop/requests','POST',{channel:'zalo',note:'Yêu cầu sản phẩm thứ '+(i+1)});
 assert.equal(result.status,201,'Yêu cầu thứ '+(i+1)+' phải thành công, không hạn mức ngày/chờ');
 assert.match(result.data.code,/^SP-/);
}
assert.equal(sql.prepare("SELECT COUNT(*) n FROM shop_requests WHERE user_id='u1' AND status='pending'").get().n,22);
assert.equal(sql.prepare('SELECT COUNT(*) n FROM wallet_entries').get().n,0);
console.log('PASS: shop requests have no daily or pending-count quota; wallet remains untouched.');
// Public shopping cards must not reveal affiliate-program wording even by default.
const product={id:'p123',title:'Dầu gội',description:'',link:'https://vt.tiktok.com/ZS123456/',category:'beauty'};
const memberCard=shopCard(product,x=>String(x));
assert.match(memberCard,/🛍️ Xem & mua ngay – Tích Lúa 🌾/,'Chosen shopping CTA is present');
assert.match(memberCard,/class="shop-cta-label"/,'Long CTA is wrapped for mobile readability');
assert.match(memberCard,/Đơn hợp lệ, đã giải quyết mới nhận Lúa/,'Rewards are issued only on eligible resolved orders');
assert.doesNotMatch(memberCard,/Nhận Lúa ngay|nhận Lúa ngay/i,'Do not promise instant rewards');
assert.doesNotMatch(memberCard,/Affiliate|tiếp thị liên kết|hoa hồng|lợi nhuận|đối soát/i);
const memberShop=await shopPage({
 api:async path=>({products:[product],requests:[],contacts:{zalo:'',telegram:''}}),
 esc:x=>String(x),state:{shopCategory:'all'}
});
assert.doesNotMatch(memberShop,/Affiliate|tiếp thị liên kết|hoa hồng|lợi nhuận|đối soát/i);
assert.match(memberShop,/Quy định quan trọng để nhận Lúa/);
assert.match(memberShop,/trang trưng bày TikTok Shop của Admin/);
assert.match(memberShop,/dù là cùng sản phẩm và có gửi ID đơn hàng/);
assert.match(memberShop,/Mua ngoài rồi gửi ID không được tính/);
assert.doesNotMatch(memberShop,/shop-product-card|ZS123456/,'No product catalogue on member page');
const adminShop=await adminShopPage({
 api:async()=>({products:[],requests:[],contacts:{zalo:'',telegram:''}}),
 esc:x=>String(x),field:()=>'',select:()=>'',heading:(title,sub)=>title+sub,
 state:{shopEdit:null}
});
assert.doesNotMatch(adminShop,/TikTok Shop Affiliate|Link TikTok Shop Affiliate/);

console.log('PASS: buyer-facing product cards and shopping page do not disclose affiliate arrangements.');
console.log('PASS: direct product creation, one-time fulfillment, per-member notification, protected links and unchanged wallet.');

// Direct requests use the same history and notifications without a migration or public product.
{
 const link='https://vt.tiktok.com/ZSDirect123/';
 assert.equal((await call('/api/shop/requests','POST',{channel:'web',link:'https://evil.example/a'})).status,400);
 const submitted=await call('/api/shop/requests','POST',{channel:'web',link});
 assert.equal(submitted.status,201);
 const rid=submitted.data.id;
 const own=(await call('/api/shop')).data.requests.find(x=>x.id===rid);
 assert.equal(own.channel,'web');assert.equal(own.requested_link,link);
 assert.ok(!(await call('/api/shop','GET',undefined,'u2')).data.requests.some(x=>x.id===rid));
 const a=(await call('/api/admin/shop','GET',undefined,'admin')).data.requests.find(x=>x.id===rid);
 assert.equal(a.requested_link,link);assert.equal(a.channel,'web');
 assert.equal((await call('/api/admin/shop/requests/'+rid,'POST',{status:'ready_link',link},'u2')).status,403);
 assert.equal((await call('/api/admin/shop/requests/'+rid,'POST',{status:'ready_link',link:'https://evil.example/a'},'admin')).status,400);
 const n=sql.prepare('SELECT COUNT(*) n FROM shop_products').get().n;
 const reply='https://vt.tiktok.com/ZSReply123/';
 assert.equal((await call('/api/admin/shop/requests/'+rid,'POST',{status:'ready_link',link:reply},'admin')).status,200);
 assert.equal((await call('/api/admin/shop/requests/'+rid,'POST',{status:'ready_link',link},'admin')).status,409);
 assert.equal((await call('/api/shop')).data.requests.find(x=>x.id===rid).product_link,reply);
 assert.equal((await call('/api/shop/alerts')).data.unread,1);
 assert.equal((await call('/api/shop/alerts','GET',undefined,'u2')).data.unread,0);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM shop_products').get().n,n);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM wallet_entries').get().n,0);
 const member=await shopPage({api:async()=> (await call('/api/shop')).data,esc:x=>String(x),state:{shopCategory:'all'}});
 assert.match(member,/data-form="shop-direct-request"/);
 assert.ok(!member.includes(reply));
 console.log('PASS: direct product request, private reply, ownership, notification, duplicate resolution and no wallet mutation.');
}

{
 const url='https://www.tiktok.com/@tramcolua/shop';
 const request=await call('/api/shop/requests','POST',{channel:'web',link:'https://vt.tiktok.com/ZSNew123/'});
 assert.equal(request.status,201);
 const rid=request.data.id;
 assert.equal((await call('/api/admin/shop/requests/'+rid,'POST',{status:'ready_showcase'},'admin')).status,409);
 assert.equal((await call('/api/admin/shop/showcase','PUT',{url},'admin')).status,200);
 assert.equal((await call('/api/admin/shop/requests/'+rid,'POST',{status:'ready_showcase'},'u2')).status,403);
 assert.equal((await call('/api/admin/shop/requests/'+rid,'POST',{status:'ready_showcase'},'admin')).status,200);
 assert.equal((await call('/api/admin/shop/requests/'+rid,'POST',{status:'ready_showcase'},'admin')).status,409);
 const own=(await call('/api/shop')).data;
 assert.equal(own.requests.find(r=>r.id===rid).showcase_confirmed,1);
 assert.equal(own.requests.find(r=>r.id===rid).status,'ready');
 assert.ok(!(await call('/api/shop','GET',undefined,'u2')).data.requests.some(r=>r.id===rid));
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM wallet_entries').get().n,0);
 const {shopRequestHistory}=await import('../public/shop-ui.js');
 const html=shopRequestHistory(own,x=>String(x));
 assert.ok(html.includes(url));assert.ok(!html.includes('ZSReply123'));assert.match(html,/Đã thêm/);
}

 // Clipboard states never show a red error or change the value on failure.
 {
  const {pasteShopField}=await import('../public/shop-ui.js');
  const previous=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  let raw='',denied=false;
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{readText:async()=>{if(denied)throw Error('denied');return raw;}}}});
  try{
   for(const kind of ['id','link']){
    let listener;
    const hint={textContent:''};
    const input={value:'',isConnected:true,addEventListener:(type,fn)=>{listener=fn;},dispatchEvent:()=>listener?.(),focus:()=>{throw Error('must not focus');}};
    const el={closest:()=>({querySelector:q=>q==='[data-shop-paste-hint]'?hint:input})};
    raw='';denied=false;
    await pasteShopField(el,kind);
    assert.match(hint.textContent,/Bạn chưa sao chép/);
    assert.equal(input.value,'');
    raw='not a valid clipboard value!';
    await pasteShopField(el,kind);
    assert.match(hint.textContent,/Hãy sao chép đúng/);
    assert.equal(input.value,'');
    denied=true;await pasteShopField(el,kind);
    assert.match(hint.textContent,/dán thủ công/);
    denied=false;raw=kind==='id'?' 1234 567890 ':' https://vt.tiktok.com/ZS123456/ ';
    await pasteShopField(el,kind);
    assert.equal(input.value,kind==='id'?'1234567890':'https://vt.tiktok.com/ZS123456/');
    assert.equal(hint.textContent,'');
    raw='';await pasteShopField(el,kind);
    assert.ok(input.value);
    listener();assert.equal(hint.textContent,'');
   }
  }finally{if(previous)Object.defineProperty(globalThis,'navigator',previous);else delete globalThis.navigator;}
  const css=readFileSync(new URL('../public/shop.css',import.meta.url),'utf8');
  assert.match(css,/\.shop-direct-form\{display:grid/);
  assert.match(css,/\.shop-direct-fields\{display:flex/);
  assert.match(showcasePage,/<\/button><\/div><div class="shop-paste-hint"/);
  assert.match(readFileSync(new URL('../public/shop-orders-ui.js',import.meta.url),'utf8'),/<\/button><\/div><div class="shop-paste-hint"/);
  console.log('PASS: neutral clipboard hints for empty, invalid, denied, and valid ID/link; input row stays separate.');
 }

// Six concise, collapsible guides; no unrelated credential language in shopping rules.
assert.equal((memberShop.match(/class="shop-guide-points"/g)||[]).length,6);
assert.equal((memberShop.match(/<ol class="shop-guide-points">/g)||[]).length,3);
assert.equal((memberShop.match(/<ul class="shop-guide-points">/g)||[]).length,3);
const guideSix=memberShop.split('6. Lưu ý khi mua sắm')[1].split('</details>')[0];
assert.equal((guideSix.match(/<li>/g)||[]).length,5);
assert.doesNotMatch(guideSix,/OTP|mật khẩu|rút tiền/);
assert.match(guideSix,/Lúa chỉ được cộng vào ví khi đơn hàng đã giải quyết/);

{
 const request=await call('/api/shop/requests','POST',{channel:'web',link:'https://vt.tiktok.com/ZSNotify123/'},'u2');
 assert.equal(request.status,201);
 const rid=request.data.id;
 assert.equal((await call('/api/admin/shop/alerts','GET',undefined,'u2')).status,403);
 const adminAlerts=(await call('/api/admin/shop/alerts','GET',undefined,'admin')).data;
 assert.ok(adminAlerts.items.some(x=>x.id===rid&&x.code===request.data.code));
 assert.equal((await call('/api/admin/shop/requests/'+rid,'POST',{status:'rejected'},'admin')).status,200);
 const buyer=(await call('/api/shop/alerts','GET',undefined,'u2')).data;
 assert.ok(buyer.items.some(x=>x.id===rid&&x.status==='rejected'));
 assert.ok(!(await call('/api/shop/alerts')).data.items.some(x=>x.id===rid));
 await call('/api/shop/requests/read','POST',{ids:[rid]},'u1');
 assert.ok((await call('/api/shop/alerts','GET',undefined,'u2')).data.items.some(x=>x.id===rid));
 await call('/api/shop/requests/read','POST',{ids:[rid]},'u2');
 assert.ok(!(await call('/api/shop/alerts','GET',undefined,'u2')).data.items.some(x=>x.id===rid));
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM wallet_entries').get().n,0);
}

{
 const {handleShopSubmit}=await import('../public/shop-ui.js');
 const input={value:'https://vt.tiktok.com/ZSSubmitTest/',addEventListener:(event,fn)=>{input.clear=fn;}};
 const hint={textContent:'hint'};let removed=false;
 const form={isConnected:true,querySelector:q=>q==='[name="link"]'?input:q==='[data-shop-paste-hint]'?hint:{remove:()=>{removed=true;}}};
 const calls=[],notices=[];
 const context={form,api:async(...args)=>{calls.push(args);return {ok:true};},navigate:async()=>{throw Error('must not reload');},toast:m=>notices.push(m)};
 await handleShopSubmit('shop-direct-request',{link:input.value},context);
 assert.equal(input.value,'');assert.equal(hint.textContent,'');assert.equal(calls.length,1);
 assert.match(notices[0],/Đã gửi thành công/);input.clear();assert.equal(removed,true);
 input.value='https://vt.tiktok.com/ZSSubmitTest/';
 await assert.rejects(handleShopSubmit('shop-direct-request',{link:input.value},{...context,api:async()=>{throw Error('network');}}),/network/);
 assert.ok(input.value);assert.equal(notices.length,1);
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 assert.match(app,/if\(slot\)\{slot\.append\(notice\);return;\}/);
 assert.match(showcasePage,/<\/div><div class="shop-submit-notice" data-shop-submit-notice><\/div><\/form>/);
 console.log('PASS: direct request confirmation stays under inputs, preserves form on failure, no reload.');
}

{
 const {shopOrderIdSteps}=await import('../public/shop-ui.js');
 assert.deepEqual(shopOrderIdSteps,["Mở ứng dụng TikTok.","Bấm vào Cửa hàng.","Bấm vào Đơn hàng.","Chọn đơn hàng bạn đã mua.","Tìm ID đơn hàng rồi bấm Sao chép."]);
 const html=showcasePage.split('3. Cách báo ID đơn hàng')[1].split('</details>')[0];
 let pos=-1;
 for(const step of shopOrderIdSteps){const next=html.indexOf(step);assert.ok(next>pos);pos=next;}
 assert.match(readFileSync(new URL('../public/shop-orders-ui.js',import.meta.url),'utf8'),/shopOrderIdSteps\.map\(step=>/);
}
