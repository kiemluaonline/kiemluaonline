"""Optional Chromium integration, actual public app with fake API only."""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from urllib.parse import urlparse,parse_qs
import json
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parent.parent
ART=ROOT/'.test-artifacts';ART.mkdir(exist_ok=True)
class Handler(SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(ROOT/'public'),**kw)
 def log_message(self,*a):pass
server=ThreadingHTTPServer(('127.0.0.1',8790),Handler)
Thread(target=server.serve_forever,daemon=True).start()
origin='http://127.0.0.1:8790'
secret='TEST-only <img src=x onerror=alert(1)> & 123'
task={'id':'gmail-task','category':'gmail','title':'Gmail thử nghiệm','description':'Nội dung do Admin đặt. Thông tin kiểm thử, không phải tài khoản thật.','reward':731,'repeat_policy':'once','review_mode':'manual','is_active':1,'min_seconds':5}
checks=0
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
 def setup(role,width,height):
  context=browser.new_context(viewport={'width':width,'height':height},device_scale_factor=1,is_mobile=width<600,has_touch=width<600)
  uid='fixture-'+role;view='tasks' if role=='member' else 'admin-reviews'
  context.add_init_script('sessionStorage.setItem('+json.dumps('tram-lua.menu.v1.'+role+'.'+uid)+','+json.dumps(json.dumps({'view':view,'filter':'gmail','payoutMethod':'bank','leftAt':0}))+');')
  page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  state={'submitted':False,'posts':[],'fail':False,'hold':False,'held':None,'history_fail':False,'start_calls':0,'history':[{'id':'prior-proof','task_id':'gmail-task','title':task['title'],'gmail_email':'fixtureprior@gmail.com','status':'pending','reward':731,'created_at':'2026-12-02T01:00:00Z'}],'rows':[{'id':'review-test','task_id':'gmail-task','category':'gmail','title':task['title'],'name':'Thành viên thử','email':'member@example.test','reward':731,'status':'pending','created_at':'2026-12-02T01:00:00Z','evidence':'[Thông tin Gmail đã gửi]','gmail_credentials':{'email':'fixturecreated@gmail.com','temporary_password':secret}}]}
  def fulfill(route,data,status=200):route.fulfill(status=status,content_type='application/json',body=json.dumps(data))
  def api(route):
   req=route.request;u=urlparse(req.url);path=u.path;method=req.method;q=parse_qs(u.query)
   if path=='/api/meta':return fulfill(route,{'site_name':'Trạm Có Lúa','setup_required':False,'google_auth_enabled':False})
   if path=='/api/me':return fulfill(route,{'user':{'id':uid,'role':role,'status':'active','name':'Người kiểm thử','email':role+'@example.test','created_at':'2026-12-02T01:00:00Z'},'balance':0,'device_registered':True,'device_code':'test-device'})
   if path=='/api/tasks':return fulfill(route,{'tasks':[{**task,'my_status':'pending'},*([{**task,'id':'gmail-task-two','title':'Gmail nhiệm vụ thứ hai'}] if state.get('extra_task') else [])]})
   if path=='/api/tasks/gmail-task/start':state['start_calls']+=1;return fulfill(route,{'error':'NO_START_EXPECTED'},500)
   if path=='/api/tasks/gmail/history':
    if state.get('hold_history'):state['held_history']=route;return
    if state['history_fail']:return fulfill(route,{'error':'HISTORY_TEST'},500)
    current=int(q.get('page',['1'])[0]);return fulfill(route,{'submissions':state['history'][(current-1)*20:current*20],'page':current,'has_more':len(state['history'])>current*20})
   if path=='/api/tasks/gmail-task/submit':
    state['posts'].append(req.post_data_json)
    if state['hold']:state['held']=route;return
    if state['fail']:return fulfill(route,{'error':'Lỗi mạng thử nghiệm'},500)
    state['submitted']=True;proof_id='proof-'+str(len(state['posts']));state['history'].insert(0,{'id':proof_id,'task_id':'gmail-task','title':task['title'],'gmail_email':req.post_data_json['gmail_email'],'status':'pending','reward':731,'created_at':'2026-12-02T02:00:00Z'});return fulfill(route,{'id':proof_id,'status':'pending','reward':731,'message':'Đã gửi, chờ Admin duyệt.'})
   if path=='/api/admin/reviews':
    status=q.get('status',['pending'])[0];cat=q.get('category',['link'])[0];rows=[r for r in state['rows'] if r['status']==status and cat=='gmail'];return fulfill(route,{'reviews':rows,'status_counts':{'pending':sum(r['status']=='pending' for r in state['rows']),'approved':sum(r['status']=='approved' for r in state['rows']),'rejected':0},'page':1,'page_size':150,'total':len(rows),'task_options':[]})
   if path=='/api/admin/reviews/review-test' and method=='POST':
    state['posts'].append(req.post_data_json);state['rows'][0]['status']=req.post_data_json['status'];return fulfill(route,{'ok':True})
   if path=='/api/admin/tasks':return fulfill(route,{'tasks':[state.get('admin_task',task)]})
   if path=='/api/admin/tasks/gmail-task' and method=='PATCH':
    state.setdefault('task_updates',[]).append(req.post_data_json);state['admin_task']={**task,**req.post_data_json,'gmail_daily_limit':int(req.post_data_json['gmail_daily_limit'])};return fulfill(route,{'ok':True})
   if path=='/api/admin/link-sources':return fulfill(route,{'sources':[]})
   if path=='/api/auth/logout':
    if state.get('hold_logout'):state['held_logout']=route;return
    return fulfill(route,{'ok':True})
   if path=='/api/public-paid-announcements':return fulfill(route,{'recent_payments':[]})
   if path=='/api/admin/overview':return fulfill(route,{'pending_evidence':0,'withdrawals_to_process':0,'shop_orders_to_process':0,'cards_to_process':0})
   return fulfill(route,{'unread':0,'count':0,'recent_payments':[],'completions':[],'ip':'192.0.2.1','tasks':[],'sources':[]})
  page.route('**/api/**',api);page.route('https://**/*',lambda r:r.abort());page.goto(origin)
  page.wait_for_selector('#viewContent');return context,page,state,errors
 for width,height in [(360,800),(390,844),(1280,900)]:
  context,page,state,errors=setup('member',width,height)
  expect(page.locator('form[data-form="gmail-task-submit"]')).to_be_visible()
  assert page.locator('[name="gmail_consent"]').count()==0
  expect(page.locator('.gmail-task-warning')).to_contain_text('Gửi đúng mật khẩu và đăng xuất ngay sau khi gửi.')
  assert page.locator('[data-action="start-task"]').count()==0 and page.locator('[role="progressbar"]').count()==0
  expect(page.locator('.gmail-history-list')).to_contain_text('fixtureprior@gmail.com');checks+=1
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1');checks+=1
  assert page.locator('[name="gmail_password"]').evaluate('(e)=>getComputedStyle(e).fontSize')=='16px'
  page.screenshot(path=str(ART/f'gmail-inline-member-{width}.png'),full_page=True,animations="disabled")
  page.fill('[name="gmail_email"]','fixturecreated@gmail.com');page.fill('[name="gmail_password"]',secret)
  page.click('.gmail-task-submit');expect(page.locator('form .tl-inline-notice')).to_contain_text('Bạn có thể tiếp tục gửi')
  assert state['posts'][0]['gmail_password']==secret and state['posts'][0]['gmail_consent'] is True and 'attempt_id' not in state['posts'][0]
  expect(page.locator('.gmail-history-list')).to_contain_text('fixturecreated@gmail.com');expect(page.locator('[name="gmail_password"]')).to_have_value('');checks+=1
  assert secret not in page.content();assert secret not in page.evaluate('JSON.stringify({...localStorage})+JSON.stringify({...sessionStorage})');checks+=1
  # A prior pending proof never gates the next submission, without navigating/reopening.
  page.fill('[name="gmail_email"]','fixturesecond@gmail.com');page.fill('[name="gmail_password"]',secret);page.click('.gmail-task-submit')
  expect(page.locator('.gmail-history-list')).to_contain_text('fixturesecond@gmail.com');assert len(state['posts'])==2 and state['start_calls']==0;checks+=1
  page.screenshot(path=str(ART/f'gmail-inline-history-{width}.png'),full_page=True,animations="disabled")
  page.reload();expect(page.locator('form[data-form="gmail-task-submit"]')).to_be_visible();expect(page.locator('.gmail-history-list')).to_contain_text('fixturesecond@gmail.com');checks+=1
  assert not errors,errors;context.close()
 # Network errors stay beside the same inline form and clear private inputs.
 context,page,state,errors=setup('member',390,844)
 state['fail']=True
 page.fill('[name="gmail_email"]','fixturefailure@gmail.com');page.fill('[name="gmail_password"]',secret);page.click('.gmail-task-submit')
 expect(page.locator('form .tl-inline-notice')).to_contain_text('Lỗi mạng thử nghiệm');expect(page.locator('[name="gmail_password"]')).to_have_value('');checks+=1
 # Accepted submission remains accepted even if the separate history request fails.
 state['fail']=False;state['history_fail']=True
 page.fill('[name="gmail_email"]','fixturehistory@gmail.com');page.fill('[name="gmail_password"]',secret);page.click('.gmail-task-submit')
 expect(page.locator('form .tl-inline-notice')).to_contain_text('Bạn có thể tiếp tục gửi');expect(page.locator('#gmail-task-history-content')).to_contain_text('Chưa tải được lịch sử');checks+=1
 state['history_fail']=False;page.click('[data-action="gmail-history-page"]');expect(page.locator('.gmail-history-list')).to_contain_text('fixturehistory@gmail.com');checks+=1
 # A delayed 403 after navigation must not lock or overwrite the new view.
 state['hold']=True
 page.fill('[name="gmail_email"]','fixturelate@gmail.com');page.fill('[name="gmail_password"]',secret);page.click('.gmail-task-submit')
 page.wait_for_timeout(100);assert state['held'] is not None
 page.evaluate('document.querySelector("[data-go=profile]").click()');page.wait_for_selector('form[data-form="password"]')
 state['held'].fulfill(status=403,content_type='application/json',body=json.dumps({'error':'OLD_RESPONSE_TEST','account_status':'suspended'}));state['held']=None
 page.wait_for_timeout(100);expect(page.locator('form[data-form="password"]')).to_be_visible();assert 'OLD_RESPONSE_TEST' not in page.content();checks+=1
 assert not errors,errors;context.close()
 # Slow history must not delay the next submission or erase newly typed values.
 context,page,state,errors=setup('member',390,844);state['hold_history']=True
 page.fill('[name="gmail_email"]','fixtureslowhistory@gmail.com');page.fill('[name="gmail_password"]',secret);page.click('.gmail-task-submit')
 expect(page.locator('.gmail-task-submit')).to_be_enabled();expect(page.locator('form .tl-inline-notice')).to_contain_text('Bạn có thể tiếp tục gửi')
 page.fill('[name="gmail_email"]','fixturenextentry@gmail.com');page.fill('[name="gmail_password"]','NEXT-PASSWORD-123')
 assert state.get('held_history') is not None
 state['held_history'].fulfill(status=200,content_type='application/json',body=json.dumps({'submissions':state['history'],'page':1,'has_more':False}));state['held_history']=None
 expect(page.locator('.gmail-history-list')).to_contain_text('fixtureslowhistory@gmail.com');expect(page.locator('[name="gmail_password"]')).to_have_value('NEXT-PASSWORD-123');checks+=1
 assert not errors,errors;context.close()
 # Clicking logout immediately invalidates an earlier pending submit, even before logout responds.
 context,page,state,errors=setup('member',390,844);state['hold']=True;state['hold_logout']=True
 page.fill('[name="gmail_email"]','fixturelogout@gmail.com');page.fill('[name="gmail_password"]',secret);page.click('.gmail-task-submit')
 page.wait_for_timeout(100);assert state['held'] is not None
 page.evaluate('document.querySelector("[data-action=logout]").click()');page.wait_for_timeout(100);assert state.get('held_logout') is not None
 state['held'].fulfill(status=200,content_type='application/json',body=json.dumps({'id':'late-logout-proof','status':'pending','reward':731}));state['held']=None
 page.wait_for_timeout(100);assert page.locator('form .tl-inline-notice').count()==0;checks+=1
 state['held_logout'].fulfill(status=200,content_type='application/json',body=json.dumps({'ok':True}));state['held_logout']=None
 expect(page.locator('form[data-form="gmail-task-submit"]')).to_have_count(0);assert not errors,errors;context.close()
 # One submitted form must not clear another task's unfinished input.
 context,page,state,errors=setup('member',390,844);state['extra_task']=True;page.reload()
 forms=page.locator('form[data-form="gmail-task-submit"]');expect(forms).to_have_count(2)
 forms.nth(1).locator('[name="gmail_password"]').fill('OTHER-FORM-TEST-PASSWORD')
 forms.nth(0).locator('[name="gmail_email"]').fill('fixtureisolated@gmail.com');forms.nth(0).locator('[name="gmail_password"]').fill(secret);forms.nth(0).locator('button[type="submit"]').click()
 expect(forms.nth(0).locator('.tl-inline-notice')).to_contain_text('Bạn có thể tiếp tục gửi');expect(forms.nth(1).locator('[name="gmail_password"]')).to_have_value('OTHER-FORM-TEST-PASSWORD');checks+=1
 ids=page.locator('[data-gmail-private]').evaluate_all('(els)=>els.map(e=>e.id)');assert len(ids)==len(set(ids));checks+=1
 assert not errors,errors;context.close()
 context,page,state,errors=setup('admin',390,844)
 page.click('[data-action="admin-review-filter"][data-filter="gmail"]')
 expect(page.locator('.gmail-review-credentials')).to_be_visible();inputs=page.locator('.gmail-review-credentials input')
 expect(inputs.nth(0)).to_have_value('fixturecreated@gmail.com');expect(inputs.nth(1)).to_have_value(secret)
 assert inputs.nth(1).get_attribute('type')=='text';assert page.locator('.gmail-review-credentials img').count()==0
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1');checks+=1
 # Copy controls read their own field, preserve exact text and never use real OS clipboard.
 page.evaluate("window.copyWrites=[];Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.copyWrites.push(value);}}})")
 page.get_by_role('button',name='Sao chép địa chỉ Gmail',exact=True).click()
 expect(page.locator('.gmail-copy-row .tl-inline-notice')).to_contain_text('Đã sao chép địa chỉ Gmail.')
 page.get_by_role('button',name='Sao chép mật khẩu Gmail',exact=True).click()
 expect(page.locator('.gmail-copy-row .tl-inline-notice')).to_contain_text('Đã sao chép mật khẩu.')
 assert page.evaluate('copyWrites')==['fixturecreated@gmail.com',secret];checks+=1
 assert page.locator('.gmail-copy-button[data-value]').count()==0;checks+=1
 page.set_viewport_size({'width':360,'height':800});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1');checks+=1
 page.evaluate("Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined});document.execCommand=command=>{window.fallbackCopy={command,value:document.activeElement.value};return true;}")
 page.get_by_role('button',name='Sao chép mật khẩu Gmail',exact=True).click()
 assert page.evaluate('fallbackCopy')=={'command':'copy','value':secret};checks+=1
 page.evaluate("Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('TEST_DENIED')}}});document.execCommand=()=>false")
 page.get_by_role('button',name='Sao chép mật khẩu Gmail',exact=True).click()
 expect(page.locator('.gmail-copy-row .tl-inline-notice')).to_contain_text('Không thể sao chép tự động')
 assert secret not in page.locator('.gmail-copy-row .tl-inline-notice').inner_text();checks+=1
 page.screenshot(path=str(ART/'gmail-tasks-admin-390.png'),full_page=True,animations="disabled")
 page.click('[data-action="review"][data-status="approved"]');expect(page.locator('.tl-inline-dialog')).to_be_visible()
 page.locator('.tl-inline-dialog').get_by_role('button',name='Hủy',exact=True).click();assert not state['posts'];checks+=1
 page.click('[data-action="review"][data-status="approved"]');page.locator('.tl-inline-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
 page.wait_for_timeout(200);assert state['posts']==[{'status':'approved'}];checks+=1
 page.click('[data-action="admin-review-status"][data-status="approved"]');expect(page.locator('.gmail-review-credentials input').nth(0)).to_have_value('fixturecreated@gmail.com')
 page.evaluate("Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>new Promise(resolve=>window.finishCopy=resolve)}})")
 page.get_by_role('button',name='Sao chép mật khẩu Gmail',exact=True).click()
 page.evaluate('window.oldInput=document.querySelectorAll(".gmail-review-credentials input")[1]')
 page.evaluate('document.querySelector("[data-go=profile]").click()');page.wait_for_selector('form[data-form="password"]')
 assert page.evaluate('oldInput.value==="" && oldInput.defaultValue==="" && oldInput.getAttribute("value")===null');checks+=1
 page.evaluate('finishCopy()');page.wait_for_timeout(100);assert 'Đã sao chép mật khẩu.' not in page.locator('#viewContent').inner_text();checks+=1
 assert not errors,errors;context.close()
 # A pending clipboard action cannot show feedback after logout initiation.
 context,page,state,errors=setup('admin',390,844)
 page.click('[data-action="admin-review-filter"][data-filter="gmail"]');state['hold_logout']=True
 page.evaluate("Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>new Promise(resolve=>window.finishLogoutCopy=resolve)}})")
 page.get_by_role('button',name='Sao chép mật khẩu Gmail',exact=True).click()
 page.evaluate('document.querySelector("[data-action=logout]").click()');page.wait_for_timeout(100)
 assert state.get('held_logout') is not None
 page.evaluate('finishLogoutCopy()');page.wait_for_timeout(100)
 assert page.locator('.gmail-copy-row .tl-inline-notice').count()==0;checks+=1
 state['held_logout'].fulfill(status=200,content_type='application/json',body=json.dumps({'ok':True}));state['held_logout']=None
 expect(page.locator('.gmail-review-credentials')).to_have_count(0);assert not errors,errors;context.close()
 # Admin can explicitly select unlimited or edit a daily numeric limit and reopen it.
 context,page,state,errors=setup('admin',390,844)
 page.evaluate('document.querySelector("[data-go=admin-tasks]").click()')
 page.click('[data-action="admin-task-filter"][data-filter="gmail"]')
 page.click('[data-action="edit-task"][data-id="gmail-task"]')
 editor=page.locator('.gmail-task-editor');mode=editor.locator('[name="gmail_limit_mode"]');limit=editor.locator('[name="gmail_daily_limit"]')
 expect(mode).to_have_value('unlimited');expect(limit).to_be_disabled();checks+=1
 mode.select_option('daily');expect(limit).to_be_enabled();limit.fill('1000')
 page.screenshot(path=str(ART/'gmail-admin-daily-390.png'),full_page=True,animations='disabled')
 editor.locator('button[type="submit"]').click();expect(page.locator('.admin-task-metrics')).to_contain_text('1.000 lượt/thành viên/ngày')
 assert int(state['task_updates'][-1]['gmail_daily_limit'])==1000;checks+=1
 page.click('[data-action="edit-task"][data-id="gmail-task"]');expect(mode).to_have_value('daily');expect(limit).to_have_value('1000')
 mode.select_option('unlimited');expect(limit).to_be_disabled();editor.locator('button[type="submit"]').click()
 expect(page.locator('.admin-task-metrics')).to_contain_text('Không giới hạn lượt gửi');assert state['task_updates'][-1]['gmail_daily_limit']==0;checks+=1
 assert not errors,errors;context.close();browser.close()
server.shutdown()
print(f'PASS: Chromium actual UI / fake API, {checks} checks: 360/390/1280, inline form, no start/progress gate, successive pending proofs, isolated multiple forms, history/failures, restore menu, direct Admin values and approval confirmation.')
