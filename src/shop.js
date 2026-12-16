// Giới hạn miền Zalo thật; chấp nhận cả link hồ sơ và link QR chia sẻ trên iPhone.
export function normalizeZaloContact(raw) {
  const value=String(raw||'').trim();
  if(!value)return '';
  if(/^0[0-9]{9}$/.test(value))return 'https://zalo.me/'+value;
  let u;
  try { u=new URL(value); } catch { return null; }
  if(u.protocol!=='https:' || u.username || u.password || u.hash || (u.port && u.port!=='443'))return null;
  const host=u.hostname.toLowerCase();
  if(['zalo.me','www.zalo.me'].includes(host) && u.pathname.length>1)return u.href;
  if(['zaloapp.com','www.zaloapp.com'].includes(host)
    && /^\/qr\/p\/[A-Za-z0-9_-]+\/?$/.test(u.pathname)
    && (!u.search || (u.searchParams.size===1 && u.searchParams.get('src')==='qr')))
    return u.href;
  return null;
}

// Link trang trưng bày TikTok Shop do Admin cung cấp, không nhận website ngoài.
export function normalizeShopShowcaseURL(raw) {
  const value=String(raw||'').trim();
  if(!value)return '';
  if(value.length>900)return null;
  let u;
  try{u=new URL(value);}catch{return null;}
  const host=u.hostname.toLowerCase();
  const allowed=host==='tiktok.com'||host.endsWith('.tiktok.com')
    ||host==='tiktokshop.com'||host.endsWith('.tiktokshop.com');
  if(u.protocol!=='https:'||!allowed||u.username||u.password
     ||(u.port&&u.port!=='443')||u.pathname==='/')return null;
  return u.href;
}

// Ảnh sản phẩm được nén thành JPEG nhỏ và lưu trong settings của D1.
// Không cần migration hay R2; chỉ tải ảnh khi trình duyệt thực sự cần.
// Sidecar settings preserve the existing channel CHECK and all historical requests.
const DIRECT_REQUEST_PREFIX='shop_request_direct:';
const DIRECT_REPLY_PREFIX='shop_request_reply:';
const SHOP_IMAGE_PREFIX='shop_product_image:';
const SHOP_GUIDE_IMAGE_PREFIX='shop_guide_image:';
const SHOP_GUIDES=['showcase','catalog','request','order'];
const SHOP_IMAGE_MAX_BYTES=160000;
function shopImageBase64(raw,fail){
 const value=String(raw||'');
 const match=/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
 if(!match||match[1].length>215000)
   fail(400,'Ảnh sản phẩm cần là JPEG đã nén, tối đa 160 KB.');
 let binary;
 try{binary=atob(match[1]);}
 catch{fail(400,'Ảnh sản phẩm không hợp lệ.');}
 if(binary.length<1000||binary.length>SHOP_IMAGE_MAX_BYTES||
   binary.charCodeAt(0)!==255||binary.charCodeAt(1)!==216||binary.charCodeAt(2)!==255||
   binary.charCodeAt(binary.length-2)!==255||binary.charCodeAt(binary.length-1)!==217)
   fail(400,'Ảnh JPEG không hợp lệ hoặc vượt 160 KB.');
 return match[1];
}
const productImageColumn=`CASE WHEN EXISTS(SELECT 1 FROM settings si WHERE si.key='shop_product_image:'||shop_products.id)
 THEN '/api/shop/images/'||shop_products.id ELSE '' END AS image_url`;

export async function shopAPI(req, env, H) {
  const {auth, readBody, fail, json, id, str} = H;
  const path = new URL(req.url).pathname;
  const method = req.method;
  if (!(path === '/api/shop' || path.startsWith('/api/shop/') || path === '/api/admin/shop' || path.startsWith('/api/admin/shop/'))) return null;
  const db = env.DB;
  const goodLink = (input) => {
    let parsed;
    try { parsed = new URL(String(input || '')); } catch { return false; }
    const host = parsed.hostname.toLowerCase();
    return parsed.protocol === 'https:' && (host === 'tiktok.com' || host.endsWith('.tiktok.com') || host === 'tiktokshop.com' || host.endsWith('.tiktokshop.com')) && !parsed.username && !parsed.password;
  };
  const categories = ['beauty','fashion','home','technology','other'];
  const validateProduct = (body) => {
    const title = str(body.title, 110), description = str(body.description, 330);
    const link = str(body.link, 900), category = str(body.category, 30);
    if (title.length < 3) fail(400, 'Tên sản phẩm phải có ít nhất 3 ký tự.');
    if (!categories.includes(category)) fail(400, 'Nhóm sản phẩm không hợp lệ.');
    if (!goodLink(link)) fail(400, 'Cần link TikTok Shop HTTPS hợp lệ.');
    return {title, description, link, category, active:body.is_active === true || String(body.is_active) === '1' ? 1 : 0};
  };
  const shopContacts = async () => {
    const rows = await db.prepare("SELECT key,value FROM settings WHERE key IN ('shop_contact_zalo','shop_contact_telegram','shop_showcase_url')").all();
    const values = Object.fromEntries(rows.results.map(r => [r.key, r.value]));
    return {
      zalo:values.shop_contact_zalo || '',
      telegram:values.shop_contact_telegram || '',
      showcase_url:normalizeShopShowcaseURL(values.shop_showcase_url)||''
    };
  };
  const guideImageMatch=path.match(/^\/api\/shop\/guide-images\/(showcase|catalog|request|order)$/);
  if(guideImageMatch&&method==='GET'){
    await auth(req,env);
    const row=await db.prepare('SELECT value FROM settings WHERE key=?')
      .bind(SHOP_GUIDE_IMAGE_PREFIX+guideImageMatch[1]).first();
    if(!row?.value)fail(404,'Ảnh hướng dẫn chưa được đăng.');
    const bytes=Uint8Array.from(atob(row.value),x=>x.charCodeAt(0));
    return new Response(bytes,{headers:{
      'Content-Type':'image/jpeg','X-Content-Type-Options':'nosniff',
      'Cache-Control':'private, no-store',
      'Content-Disposition':'inline; filename="tram-co-lua-huong-dan.jpg"'
    }});
  }
  const guideImages=async()=>{
    const rows=await db.prepare("SELECT key FROM settings WHERE key IN ('shop_guide_image:showcase','shop_guide_image:catalog','shop_guide_image:request','shop_guide_image:order')").all();
    const found=new Set(rows.results.map(x=>x.key));
    return Object.fromEntries(SHOP_GUIDES.map(type=>[type,found.has(SHOP_GUIDE_IMAGE_PREFIX+type)]));
  };
  const imageMatch=path.match(/^\/api\/shop\/images\/([0-9a-f-]{36})$/i);
  if(imageMatch && method==='GET'){
    const visitor=await auth(req,env);
    const product=await db.prepare('SELECT is_active FROM shop_products WHERE id=?').bind(imageMatch[1]).first();
    if(!product||(!product.is_active&&visitor.role!=='admin'))
      fail(404,'Không tìm thấy ảnh sản phẩm.');
    const row=await db.prepare('SELECT value FROM settings WHERE key=?')
      .bind(SHOP_IMAGE_PREFIX+imageMatch[1]).first();
    if(!row?.value)fail(404,'Sản phẩm chưa có ảnh.');
    const binary=atob(row.value);
    const bytes=Uint8Array.from(binary,x=>x.charCodeAt(0));
    return new Response(bytes,{headers:{
      'Content-Type':'image/jpeg','X-Content-Type-Options':'nosniff',
      'Cache-Control':'private, no-store',
      'Content-Disposition':'inline; filename="tram-lua-product.jpg"'
    }});
  }
  if (path === '/api/shop' && method === 'GET') {
    const user = await auth(req,env);
    const [products, requests, contacts, guides] = await Promise.all([
      db.prepare(`SELECT id,title,description,link,category,created_at,${productImageColumn} FROM shop_products WHERE is_active=1 ORDER BY created_at DESC LIMIT 100`).all(),
      db.prepare("SELECT r.id,r.code,r.note,CASE WHEN d.key IS NOT NULL THEN 'web' ELSE r.channel END AS channel,d.value AS requested_link,CASE WHEN sc.key IS NOT NULL THEN 1 ELSE 0 END AS showcase_confirmed,r.status,r.product_id,r.created_at,r.updated_at,r.seen_at,CASE WHEN a.key IS NOT NULL THEN 'Sản phẩm theo yêu cầu' ELSE p.title END AS product_title,COALESCE(a.value,CASE WHEN p.is_active=1 THEN p.link ELSE NULL END) AS product_link FROM shop_requests r LEFT JOIN shop_products p ON p.id=r.product_id LEFT JOIN settings d ON d.key='shop_request_direct:'||r.id LEFT JOIN settings a ON a.key='shop_request_reply:'||r.id LEFT JOIN settings sc ON sc.key='shop_request_showcase:'||r.id WHERE r.user_id=? AND (r.status='pending' OR r.updated_at>=datetime('now','-7 days')) ORDER BY CASE WHEN r.status IN ('ready','rejected') AND r.seen_at IS NULL THEN 0 ELSE 1 END,r.created_at DESC LIMIT 60").bind(user.id).all(),
      shopContacts(),guideImages()
    ]);
    return json({products:products.results,requests:requests.results,contacts,showcase_url:contacts.showcase_url,guide_images:guides});
  }
  if (path === '/api/shop/alerts' && method === 'GET') {
    const user = await auth(req,env);
    const [count,items]=await Promise.all([
      db.prepare("SELECT COUNT(*) AS n FROM shop_requests WHERE user_id=? AND status IN ('ready','rejected') AND updated_at>=datetime('now','-7 days') AND seen_at IS NULL").bind(user.id).first(),
      db.prepare("SELECT r.id,r.code,r.status,r.updated_at,CASE WHEN sc.key IS NOT NULL THEN 1 ELSE 0 END AS showcase_confirmed FROM shop_requests r LEFT JOIN settings sc ON sc.key='shop_request_showcase:'||r.id WHERE r.user_id=? AND r.status IN ('ready','rejected') AND r.updated_at>=datetime('now','-7 days') AND r.seen_at IS NULL ORDER BY r.updated_at DESC,r.id DESC LIMIT 12").bind(user.id).all()
    ]);
    return json({unread:Number(count?.n||0),items:items.results});
  }
  if (path === '/api/shop/requests/read' && method === 'POST') {
    const user = await auth(req,env);
    const body=await readBody(req);
    const ids=Array.isArray(body.ids)?[...new Set(body.ids.filter(x=>typeof x==='string'&&/^[0-9a-f-]{36}$/i.test(x)))].slice(0,60):null;
    if(ids){
      if(ids.length)await db.prepare("UPDATE shop_requests SET seen_at=CURRENT_TIMESTAMP WHERE user_id=? AND status IN ('ready','rejected') AND seen_at IS NULL AND id IN ("+ids.map(()=>'?').join(',')+")").bind(user.id,...ids).run();
    }else await db.prepare("UPDATE shop_requests SET seen_at=CURRENT_TIMESTAMP WHERE user_id=? AND status IN ('ready','rejected') AND seen_at IS NULL").bind(user.id).run();
    return json({ok:true});
  }
  if (path === '/api/shop/requests' && method === 'POST') {
    const user = await auth(req,env), body = await readBody(req);
    const channel = str(body.channel,16);
    if(channel==='web'){
      const raw=typeof body.link==='string'?body.link.trim():'';
      const link=normalizeShopShowcaseURL(raw);
      if(!link)fail(400,'Hãy nhập link sản phẩm TikTok Shop HTTPS hợp lệ.');
      const requestId=id(),code='SP-'+requestId.replaceAll('-','').slice(0,10).toUpperCase();
      // The historical channel column requires zalo/telegram. A transactional sidecar
      // is authoritative for web requests; neither contact channel is invoked.
      await db.batch([
        db.prepare("INSERT INTO shop_requests(id,code,user_id,channel,note,status) VALUES(?,?,?,'zalo','','pending')").bind(requestId,code,user.id),
        db.prepare('INSERT INTO settings(key,value) VALUES(?,?)').bind(DIRECT_REQUEST_PREFIX+requestId,link)
      ]);
      return json({ok:true,id:requestId,code,message:'Đã gửi yêu cầu mua sắm. Admin sẽ phản hồi tại Lịch sử yêu cầu.'},201);
    }
    if (!['zalo','telegram'].includes(channel)) fail(400,'Chọn Zalo hoặc Telegram.');
    const contacts = await shopContacts();
    if (!contacts[channel]) fail(409,'Kênh liên hệ này chưa được Admin thiết lập.');
    const note = str(body.note,240) || 'Khách gửi ảnh hoặc liên kết sản phẩm qua tin nhắn.';
    // Yêu cầu mua sắm không áp dụng hạn mức lượt/ngày hay số yêu cầu chờ.
    // Quy định này chỉ thuộc /api/shop/requests, không ảnh hưởng hạn mức nhiệm vụ khác.
    const requestId = id(), code = 'SP-'+requestId.replaceAll('-','').slice(0,10).toUpperCase();
    await db.prepare("INSERT INTO shop_requests(id,code,user_id,channel,note,status) VALUES(?,?,?,?,?,'pending')").bind(requestId,code,user.id,channel,note).run();
    return json({ok:true,code,contact_url:contacts[channel],message:'Đã tạo mã yêu cầu. Hãy gửi mã cùng ảnh hoặc link sản phẩm cho Admin.'},201);
  }
  if (!path.startsWith('/api/admin/shop')) return null;
  const admin = await auth(req,env,'admin');
  if(path==='/api/admin/shop/alerts'&&method==='GET'){
    const [count,items]=await Promise.all([
      db.prepare("SELECT COUNT(*) AS n FROM shop_requests WHERE status='pending'").first(),
      db.prepare("SELECT r.id,r.code,r.created_at,u.name FROM shop_requests r JOIN users u ON u.id=r.user_id WHERE r.status='pending' ORDER BY r.created_at DESC,r.rowid DESC LIMIT 12").all()
    ]);
    return json({pending:Number(count?.n||0),items:items.results});
  }
  if (path === '/api/admin/shop' && method === 'GET') {
    const [products, requests, contacts, guides] = await Promise.all([
      db.prepare(`SELECT id,title,description,link,category,is_active,created_at,${productImageColumn} FROM shop_products WHERE id!='shop-order-unassigned' ORDER BY created_at DESC LIMIT 200`).all(),
      db.prepare("SELECT r.id,r.code,CASE WHEN d.key IS NOT NULL THEN 'web' ELSE r.channel END AS channel,d.value AS requested_link,CASE WHEN sc.key IS NOT NULL THEN 1 ELSE 0 END AS showcase_confirmed,a.value AS reply_link,r.note,r.status,r.product_id,r.created_at,r.updated_at,u.name,u.email,p.title AS product_title FROM shop_requests r JOIN users u ON u.id=r.user_id LEFT JOIN shop_products p ON p.id=r.product_id LEFT JOIN settings d ON d.key='shop_request_direct:'||r.id LEFT JOIN settings a ON a.key='shop_request_reply:'||r.id LEFT JOIN settings sc ON sc.key='shop_request_showcase:'||r.id ORDER BY CASE WHEN r.status='pending' THEN 0 ELSE 1 END,r.created_at DESC LIMIT 200").all(),
      shopContacts(),guideImages()
    ]);
    return json({products:products.results,requests:requests.results,contacts,showcase_url:contacts.showcase_url,guide_images:guides});
  }
  const guideEdit=path.match(/^\/api\/admin\/shop\/guide-images\/(showcase|catalog|request|order)$/);
  if(guideEdit&&method==='PUT'){
    const body=await readBody(req,230000);
    const value=String(body.image_data||'');
    if(value){
      const jpeg=shopImageBase64(value,fail);
      await db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
        .bind(SHOP_GUIDE_IMAGE_PREFIX+guideEdit[1],jpeg).run();
    }else{
      await db.prepare("DELETE FROM settings WHERE key=?").bind(SHOP_GUIDE_IMAGE_PREFIX+guideEdit[1]).run();
    }
    return json({ok:true,image_url:value?'/api/shop/guide-images/'+guideEdit[1]:''});
  }
  if(path === '/api/admin/shop/showcase' && method === 'PUT'){
    const body=await readBody(req);
    const url=normalizeShopShowcaseURL(body.url);
    if(url===null)fail(400,'Link trưng bày chưa hợp lệ. Hãy dán link HTTPS từ TikTok Shop, không phải website khác.');
    await db.prepare("INSERT INTO settings(key,value) VALUES('shop_showcase_url',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
      .bind(url).run();
    return json({ok:true,showcase_url:url});
  }
  if (path === '/api/admin/shop/contact' && method === 'PUT') {
    const body = await readBody(req);
    const zaloRaw = str(body.zalo,180), telegramRaw = str(body.telegram,180);
    const zalo = normalizeZaloContact(zaloRaw);
    if(zalo===null)fail(400,'Link Zalo chưa hợp lệ. Hãy dùng số điện thoại Zalo, link zalo.me hoặc link QR zaloapp.com/qr/p/...');
    let telegram = '';
    if (telegramRaw) {
      let name=telegramRaw.replace(/^@/,'');
      if (telegramRaw.startsWith('https://')) {
        try {
          const u=new URL(telegramRaw);
          if (u.protocol!=='https:' || !['t.me','www.t.me','telegram.me'].includes(u.hostname) || u.search || u.hash || u.username || u.password) fail(400,'Link Telegram chưa hợp lệ.');
          name=u.pathname.replace(/^\/|\/$/g,'');
        } catch(e) { if(e.status) throw e; fail(400,'Link Telegram chưa hợp lệ.'); }
      }
      if (!/^[A-Za-z0-9_]{5,32}$/.test(name)) fail(400,'Telegram cần tên người dùng từ 5–32 ký tự.');
      telegram='https://t.me/'+name;
    }
    await db.batch([
      db.prepare("INSERT INTO settings(key,value) VALUES('shop_contact_zalo',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(zalo),
      db.prepare("INSERT INTO settings(key,value) VALUES('shop_contact_telegram',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(telegram)
    ]);
    return json({ok:true,contacts:{zalo,telegram}});
  }
  const imageEdit=path.match(/^\/api\/admin\/shop\/products\/([0-9a-f-]{36})\/image$/i);
  if(imageEdit && method==='PUT'){
    const product=await db.prepare('SELECT id FROM shop_products WHERE id=?').bind(imageEdit[1]).first();
    if(!product)fail(404,'Không tìm thấy sản phẩm để lưu ảnh.');
    const body=await readBody(req,230000);
    const raw=String(body.image_data||'');
    if(raw){
      const base64=shopImageBase64(raw,fail);
      await db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
        .bind(SHOP_IMAGE_PREFIX+imageEdit[1],base64).run();
      return json({ok:true,image_url:'/api/shop/images/'+imageEdit[1]});
    }
    await db.prepare('DELETE FROM settings WHERE key=?').bind(SHOP_IMAGE_PREFIX+imageEdit[1]).run();
    return json({ok:true,image_url:''});
  }
  if (path === '/api/admin/shop/products' && method === 'POST') {
    const data = validateProduct(await readBody(req)), productId=id();
    await db.prepare("INSERT INTO shop_products(id,title,description,link,category,is_active) VALUES(?,?,?,?,?,?)").bind(productId,data.title,data.description,data.link,data.category,data.active).run();
    return json({ok:true,id:productId},201);
  }
  const productMatch = path.match(/^\/api\/admin\/shop\/products\/([0-9a-f-]{36})$/i);
  if (productMatch && method === 'PATCH') {
    const data=validateProduct(await readBody(req));
    const changed=await db.prepare("UPDATE shop_products SET title=?,description=?,link=?,category=?,is_active=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(data.title,data.description,data.link,data.category,data.active,productMatch[1]).run();
    if (!changed.meta?.changes) fail(404,'Không tìm thấy sản phẩm.');
    return json({ok:true});
  }
  const requestMatch = path.match(/^\/api\/admin\/shop\/requests\/([0-9a-f-]{36})$/i);
  if (requestMatch && method === 'POST') {
    const body=await readBody(req), status=str(body.status,16);
    if (!['ready','ready_new','ready_link','ready_showcase','rejected'].includes(status)) fail(400,'Trạng thái yêu cầu không hợp lệ.');
    if(status==='ready_showcase'){
      const contacts=await shopContacts();
      if(!contacts.showcase_url)fail(409,'Hãy lưu link trang trưng bày TikTok trước.');
      const rid=requestMatch[1],key='shop_request_showcase:'+rid;
      const result=await db.batch([
        db.prepare("INSERT INTO settings(key,value) SELECT ?, '1' WHERE EXISTS(SELECT 1 FROM shop_requests WHERE id=? AND status='pending')").bind(key,rid),
        db.prepare("UPDATE shop_requests SET status='ready',updated_at=CURRENT_TIMESTAMP,seen_at=NULL WHERE id=? AND status='pending' AND EXISTS(SELECT 1 FROM settings WHERE key=?)").bind(rid,key)
      ]);
      if(!result[0].meta?.changes||!result[1].meta?.changes)fail(409,'Yêu cầu đã được xử lý hoặc không tồn tại.');
      return json({ok:true,message:'Đã thông báo thành viên vào trang trưng bày TikTok.'});
    }
    if(status==='ready_link'){
      const link=normalizeShopShowcaseURL(typeof body.link==='string'?body.link:'');
      if(!link)fail(400,'Nhập link mua sản phẩm TikTok Shop HTTPS hợp lệ.');
      const rid=requestMatch[1];
      const result=await db.batch([
        db.prepare(`INSERT INTO settings(key,value) SELECT ?,? WHERE EXISTS (SELECT 1 FROM shop_requests r JOIN settings d ON d.key='shop_request_direct:'||r.id WHERE r.id=? AND r.status='pending')`).bind(DIRECT_REPLY_PREFIX+rid,link,rid),
        db.prepare(`UPDATE shop_requests SET status='ready',updated_at=CURRENT_TIMESTAMP,seen_at=NULL WHERE id=? AND status='pending' AND EXISTS(SELECT 1 FROM settings WHERE key=?)`).bind(rid,DIRECT_REPLY_PREFIX+rid)
      ]);
      if(!result[0].meta?.changes||!result[1].meta?.changes)fail(409,'Yêu cầu đã xử lý hoặc không phải yêu cầu trực tiếp.');
      return json({ok:true,message:'Đã gửi link mua hàng cho thành viên.'});
    }
    // Cách nhanh: Admin tạo sản phẩm và hoàn tất yêu cầu trong MỘT giao dịch D1.
    // Không tạo sản phẩm mồ côi, không cập nhật lại yêu cầu đã được xử lý.
    if (status==='ready_new') {
      const data=validateProduct({...body,category:body.category||'other',is_active:true});
      const productId=id();
      const result=await db.batch([
        db.prepare(`INSERT INTO shop_products(id,title,description,link,category,is_active)
          SELECT ?,?,?,?,?,1 WHERE EXISTS
          (SELECT 1 FROM shop_requests WHERE id=? AND status='pending')`)
          .bind(productId,data.title,data.description,data.link,data.category,requestMatch[1]),
        db.prepare(`UPDATE shop_requests SET status='ready',product_id=?,
          updated_at=CURRENT_TIMESTAMP,seen_at=NULL
          WHERE id=? AND status='pending'`).bind(productId,requestMatch[1])
      ]);
      if (!result[0].meta?.changes || !result[1].meta?.changes)
        fail(409,'Yêu cầu đã được xử lý hoặc không tồn tại. Hãy tải lại danh sách.');
      return json({ok:true,product_id:productId,
        message:'Đã thêm sản phẩm và gửi thông báo trên website cho khách.'});
    }
    const productId=status==='ready'?str(body.product_id,50):null;
    if (status==='ready') {
      if (!productId) fail(400,'Hãy chọn sản phẩm đã thêm vào danh sách trước.');
      const product=await db.prepare("SELECT id FROM shop_products WHERE id=? AND is_active=1").bind(productId).first();
      if (!product) fail(400,'Sản phẩm chưa được bật công khai.');
    }
    const changed=await db.prepare("UPDATE shop_requests SET status=?,product_id=?,updated_at=CURRENT_TIMESTAMP,seen_at=NULL WHERE id=? AND status='pending'").bind(status,productId,requestMatch[1]).run();
    if (!changed.meta?.changes) fail(409,'Yêu cầu đã được xử lý hoặc không tồn tại.');
    return json({ok:true,message:status==='ready'?'Đã có sản phẩm. Website sẽ thông báo cho khách.':'Đã từ chối yêu cầu.'});
  }
  return null;
}
