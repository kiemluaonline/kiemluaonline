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
  state={'submitted':False,'posts':[],'fail':False,'hold':False,'held':None,'rows':[{'id':'review-test','task_id':'gmail-task','category':'gmail','title':task['title'],'name':'Thành viên thử','email':'member@example.test','reward':731,'status':'pending','created_at':'2026-12-02T01:00:00Z','evidence':'[Thông tin Gmail đã gửi]','gmail_credentials':{'email':'fixturecreated@gmail.com','temporary_password':secret}}]}
  def fulfill(route,data,status=200):route.fulfill(status=status,content_type='application/json',body=json.dumps(data))
  def api(route):
   req=route.request;u=urlparse(req.url);path=u.path;method=req.method;q=parse_qs(u.query)
   if path=='/api/meta':return fulfill(route,{'site_name':'Trạm Có Lúa','setup_required':False,'google_auth_enabled':False})
   if path=='/api/me':return fulfill(route,{'user':{'id':uid,'role':role,'status':'active','name':'Người kiểm thử','email':role+'@example.test','created_at':'2026-12-02T01:00:00Z'},'balance':0,'device_registered':True,'device_code':'test-device'})
   if path=='/api/tasks':return fulfill(route,{'tasks':[{**task,**({'my_status':'pending'} if state['submitted'] else {})}]})
   if path=='/api/tasks/gmail-task/start':return fulfill(route,{'attempt_id':'attempt-test','category':'gmail','review_mode':'manual','reward':731})
   if path=='/api/tasks/gmail-task/submit':
    state['posts'].append(req.post_data_json)
    if state['hold']:state['held']=route;return
    if state['fail']:return fulfill(route,{'error':'Lỗi mạng thử nghiệm'},500)
    state['submitted']=True;return fulfill(route,{'status':'pending','reward':731,'message':'Đã gửi, chờ Admin duyệt.'})
   if path=='/api/admin/reviews':
    status=q.get('status',['pending'])[0];cat=q.get('category',['link'])[0];rows=[r for r in state['rows'] if r['status']==status and cat=='gmail'];return fulfill(route,{'reviews':rows,'status_counts':{'pending':sum(r['status']=='pending' for r in state['rows']),'approved':sum(r['status']=='approved' for r in state['rows']),'rejected':0},'page':1,'page_size':150,'total':len(rows),'task_options':[]})
   if path=='/api/admin/reviews/review-test' and method=='POST':
    state['posts'].append(req.post_data_json);state['rows'][0]['status']=req.post_data_json['status'];return fulfill(route,{'ok':True})
   if path=='/api/admin/tasks':return fulfill(route,{'tasks':[task]})
   if path=='/api/admin/link-sources':return fulfill(route,{'sources':[]})
   if path=='/api/auth/logout':return fulfill(route,{'ok':True})
   if path=='/api/public-paid-announcements':return fulfill(route,{'recent_payments':[]})
   if path=='/api/admin/overview':return fulfill(route,{'pending_evidence':0,'withdrawals_to_process':0,'shop_orders_to_process':0,'cards_to_process':0})
   return fulfill(route,{'unread':0,'count':0,'recent_payments':[],'completions':[],'ip':'192.0.2.1','tasks':[],'sources':[]})
  page.route('**/api/**',api);page.route('https://**/*',lambda r:r.abort());page.goto(origin)
  page.wait_for_selector('#viewContent');return context,page,state,errors
 for width,height in [(360,800),(390,844),(1280,900)]:
  context,page,state,errors=setup('member',width,height)
  expect(page.locator('.task-card-gmail')).to_be_visible();assert page.locator('[data-go="tasks"][data-filter="gmail"]').count()==1
  page.screenshot(path=str(ART/f'gmail-tasks-member-{width}.png'),full_page=True,animations="disabled")
  page.click('[data-action="start-task"]');expect(page.locator('.gmail-task-modal')).to_be_visible()
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1');checks+=1
  assert page.locator('[name="gmail_password"]').evaluate('(e)=>getComputedStyle(e).fontSize')=='16px'
  page.screenshot(path=str(ART/f'gmail-tasks-form-{width}.png'),full_page=True,animations="disabled")
  page.fill('[name="gmail_email"]','fixturecreated@gmail.com');page.fill('[name="gmail_password"]',secret);page.check('[name="gmail_consent"]')
  page.click('.gmail-task-submit');expect(page.locator('.task-result-modal')).to_be_visible()
  assert state['posts'][0]['gmail_password']==secret and state['posts'][0]['gmail_consent'] is True
  assert state['submitted'] is True
  assert secret not in page.content();assert secret not in page.evaluate('JSON.stringify({...localStorage})+JSON.stringify({...sessionStorage})');checks+=1
  page.click('[data-action="task-result-close"]') if page.locator('[data-action="task-result-close"]').count() else page.locator('.task-result-primary').click()
  expect(page.locator('.task-card-gmail')).to_contain_text('Đang chờ');checks+=1
  # Reload restores Gmail child navigation, not Overview.
  page.reload();expect(page.locator('.task-card-gmail')).to_be_visible();checks+=1
  assert not errors,errors;context.close()
 # Network errors stay at the same ordinary form; private inputs are cleared.
 context,page,state,errors=setup('member',390,844)
 page.click('[data-action="start-task"]');expect(page.locator('.gmail-task-modal')).to_be_visible();state['fail']=True
 page.fill('[name="gmail_email"]','fixturefailure@gmail.com');page.fill('[name="gmail_password"]',secret);page.check('[name="gmail_consent"]');page.click('.gmail-task-submit')
 expect(page.locator('.gmail-task-modal .tl-inline-notice')).to_contain_text('Lỗi mạng thử nghiệm');expect(page.locator('[name="gmail_password"]')).to_have_value('');checks+=1
 # Delayed 403 after navigating away must not lock or overwrite the new view.
 state['fail']=False;state['hold']=True
 page.fill('[name="gmail_email"]','fixturelate@gmail.com');page.fill('[name="gmail_password"]',secret);page.check('[name="gmail_consent"]');page.click('.gmail-task-submit')
 page.wait_for_timeout(100);assert state['held'] is not None
 page.evaluate('document.querySelector("[data-go=profile]").click()');page.wait_for_selector('form[data-form="password"]')
 state['held'].fulfill(status=403,content_type='application/json',body=json.dumps({'error':'OLD_RESPONSE_TEST','account_status':'suspended'}));state['held']=None
 page.wait_for_timeout(100);expect(page.locator('form[data-form="password"]')).to_be_visible();assert 'OLD_RESPONSE_TEST' not in page.content();checks+=1
 assert not errors,errors;context.close()
 context,page,state,errors=setup('admin',390,844)
 page.click('[data-action="admin-review-filter"][data-filter="gmail"]')
 expect(page.locator('.gmail-review-credentials')).to_be_visible();inputs=page.locator('.gmail-review-credentials input')
 expect(inputs.nth(0)).to_have_value('fixturecreated@gmail.com');expect(inputs.nth(1)).to_have_value(secret)
 assert inputs.nth(1).get_attribute('type')=='text';assert page.locator('.gmail-review-credentials img').count()==0
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1');checks+=1
 page.screenshot(path=str(ART/'gmail-tasks-admin-390.png'),full_page=True,animations="disabled")
 page.click('[data-action="review"][data-status="approved"]');expect(page.locator('.tl-inline-dialog')).to_be_visible()
 page.locator('.tl-inline-dialog').get_by_role('button',name='Hủy',exact=True).click();assert not state['posts'];checks+=1
 page.click('[data-action="review"][data-status="approved"]');page.locator('.tl-inline-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
 page.wait_for_timeout(200);assert state['posts']==[{'status':'approved'}];checks+=1
 page.click('[data-action="admin-review-status"][data-status="approved"]');expect(page.locator('.gmail-review-credentials input').nth(0)).to_have_value('fixturecreated@gmail.com')
 page.evaluate('window.oldInput=document.querySelectorAll(".gmail-review-credentials input")[1]')
 page.evaluate('document.querySelector("[data-go=profile]").click()');page.wait_for_selector('form[data-form="password"]')
 assert page.evaluate('oldInput.value==="" && oldInput.defaultValue==="" && oldInput.getAttribute("value")===null');checks+=1
 assert not errors,errors;context.close();browser.close()
server.shutdown()
print(f'PASS: Chromium actual UI / fake API, {checks} checks: 360/390/1280, normal Gmail send/pending, restore menu, direct Admin values, financial confirmation, approve and navigation cleanup.')
