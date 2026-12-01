"""Optional local Chromium integration; fake API data only, no Google/Cloudflare calls.
Requires Python playwright and an installed Chromium. Not a replacement for device tests.
"""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
import json,time
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parent.parent
ART=ROOT/'.test-artifacts';ART.mkdir(exist_ok=True)
class Handler(SimpleHTTPRequestHandler):
 def __init__(self,*args,**kwargs):super().__init__(*args,directory=str(ROOT/'public'),**kwargs)
 def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',8790),Handler)
Thread(target=server.serve_forever,daemon=True).start()
origin='http://127.0.0.1:8790'
secret=' test-only <img src=x onerror=alert(1)> 123 '
base_row={'id':'11111111-2222-4333-8444-555555555555','email_masked':'fi••••e@gmail.com','status':'pending','created_at':'2026-12-01T01:00:00.000Z','received_at':None,'credentials_expires_at':'2099-12-01T01:00:00.000Z','credentials_deleted_at':None,'credentials_available':True,'submitter_username':'Thành viên thử','submitter_email':'member@example.test'}
checks=0
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
 def setup(role,width,height):
  context=browser.new_context(viewport={'width':width,'height':height},device_scale_factor=1,is_mobile=width<600,has_touch=width<600)
  view='gmail-submissions' if role=='member' else 'admin-gmail-submissions';uid='fixture-'+role
  context.add_init_script('sessionStorage.setItem('+json.dumps('tram-lua.menu.v1.'+role+'.'+uid)+','+json.dumps(json.dumps({'view':view,'filter':'link','payoutMethod':'bank','leftAt':0}))+');')
  page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  state={'rows':[dict(base_row)],'posts':[],'configured':True,'fail_submit':False,'hold_submit':False,'hold_reveal':False,'held':None}
  def fulfill(route,data,status=200):route.fulfill(status=status,content_type='application/json',body=json.dumps(data))
  def api(route):
   req=route.request;path=urlparse(req.url).path;method=req.method
   if path=='/api/meta':return fulfill(route,{'site_name':'Trạm Có Lúa','setup_required':False,'google_auth_enabled':False})
   if path=='/api/me':return fulfill(route,{'user':{'id':uid,'role':role,'status':'active','name':'Người kiểm thử','email':role+'@example.test','created_at':'2026-12-01T01:00:00Z'},'balance':0,'device_registered':True,'device_code':'test-device'})
   if path in ['/api/gmail-submissions','/api/admin/gmail-submissions'] and method=='GET':return fulfill(route,{'submissions':state['rows'],'configured':state['configured'],'retention_days':7,'page':1,'has_more':False})
   if path=='/api/gmail-submissions' and method=='POST':
    state['posts'].append(req.post_data_json)
    if state['hold_submit']:state['held']=route;return
    if state['fail_submit']:return fulfill(route,{'error':'Lỗi thử có kiểm soát'},500)
    return fulfill(route,{'id':base_row['id'],'status':'pending','message':'Đã gửi thử và đang chờ kiểm tra.'},201)
   if path.endswith('/reveal'):
    if state['hold_reveal']:state['held']=route;return
    state['rows'][0]['status']='received';return fulfill(route,{'email':'fixturecreated@gmail.com','temporary_password':secret,'status':'received'})
   if path.endswith('/credentials') and method=='DELETE':
    state['rows'][0].update({'credentials_available':False,'credentials_deleted_at':'2026-12-01T02:00:00Z'});return fulfill(route,{'ok':True,'message':'Đã xóa thông tin đăng nhập.'})
   if path=='/api/auth/logout':return fulfill(route,{'ok':True})
   if path=='/api/public-paid-announcements':return fulfill(route,{'recent_payments':[]})
   if path=='/api/admin/overview':return fulfill(route,{'pending_evidence':0,'withdrawals_to_process':0,'shop_orders_to_process':0,'cards_to_process':0})
   if path=='/api/tasks':return fulfill(route,{'tasks':[]})
   return fulfill(route,{'unread':0,'count':0,'recent_payments':[],'completions':[]})
  page.route('**/api/**',api)
  page.route('https://**/*',lambda route:route.abort())
  page.goto(origin);page.wait_for_selector('.gmail-page')
  return context,page,state,errors
 for width,height in [(360,800),(390,844),(1280,900)]:
  context,page,state,errors=setup('member',width,height)
  expect(page.locator('form[data-form="gmail-submit"]')).to_be_visible()
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1');checks+=1
  assert page.locator('#gmail-temporary-password').evaluate('(e)=>getComputedStyle(e).fontSize')=='16px';checks+=1
  page.screenshot(path=str(ART/f'gmail-member-{width}.png'),full_page=True)
  page.fill('#gmail-email','fixturecreated@gmail.com');page.fill('#gmail-temporary-password',secret);page.check('input[name="consent"]')
  page.click('form[data-form="gmail-submit"] button[type="submit"]')
  expect(page.locator('#gmail-temporary-password')).to_have_value('');expect(page.locator('#gmail-email')).to_have_value('')
  expect(page.locator('.tl-inline-notice')).to_contain_text('Đã gửi thử')
  assert state['posts'][0]['temporary_password']==secret;checks+=1
  assert secret not in page.content();assert secret not in page.evaluate('JSON.stringify({...localStorage})+JSON.stringify({...sessionStorage})');checks+=1
  # Failure clears input too and remains near the same form.
  state['fail_submit']=True
  page.fill('#gmail-email','fixturesecond@gmail.com');page.fill('#gmail-temporary-password',secret)
  page.check('input[name="consent"]');page.click('form[data-form="gmail-submit"] button[type="submit"]')
  expect(page.locator('.tl-inline-notice')).to_contain_text('Lỗi thử có kiểm soát');expect(page.locator('#gmail-temporary-password')).to_have_value('');checks+=1
  # A retained detached DOM reference must be cleared before navigation, not just removed.
  page.fill('#gmail-temporary-password',secret);page.evaluate('window.oldPrivateInput=document.querySelector("#gmail-temporary-password")')
  page.evaluate('document.querySelector("[data-go=profile]").click()');page.wait_for_selector('form[data-form="password"]')
  assert page.evaluate('window.oldPrivateInput.value')=='';checks+=1
  # Restore route and test late failure must not lock a newer view/session.
  page.evaluate('document.querySelector("[data-go=gmail-submissions]").click()');page.wait_for_selector('#gmail-email')
  state['hold_submit']=True
  page.fill('#gmail-email','fixturethird@gmail.com');page.fill('#gmail-temporary-password',secret);page.check('input[name="consent"]')
  page.click('form[data-form="gmail-submit"] button[type="submit"]');page.wait_for_timeout(100)
  assert state['held'] is not None
  page.evaluate('document.querySelector("[data-go=profile]").click()');page.wait_for_selector('form[data-form="password"]')
  state['held'].fulfill(status=403,content_type='application/json',body=json.dumps({'error':'OLD_RESPONSE_SENTINEL','account_status':'suspended'}));state['held']=None
  page.wait_for_timeout(150);expect(page.locator('form[data-form="password"]')).to_be_visible();assert 'OLD_RESPONSE_SENTINEL' not in page.locator('#viewContent').inner_text();checks+=1
  assert not errors,errors;context.close()
 # Admin reveal must be explicit, literal text, cleaned even in detached code refs.
 context,page,state,errors=setup('admin',390,844)
 assert secret not in page.content();assert page.locator('form[data-form="gmail-submit"]').count()==0;checks+=1
 page.click('[data-action="gmail-reveal"]');expect(page.locator('.tl-inline-dialog')).to_be_visible();assert secret not in page.content();checks+=1
 page.locator('.tl-inline-dialog').get_by_role('button',name='Hủy',exact=True).click();assert page.locator('[data-gmail-reveal-panel]').is_hidden();checks+=1
 page.click('[data-action="gmail-reveal"]');page.locator('.tl-inline-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
 expect(page.locator('[data-gmail-reveal-panel] code').nth(1)).to_be_visible()
 assert page.locator('[data-gmail-reveal-panel] code').nth(1).text_content()==secret
 assert page.locator('[data-gmail-reveal-panel] img').count()==0;checks+=1
 page.evaluate('window.oldCode=document.querySelectorAll("[data-gmail-reveal-panel] code")[1]')
 page.click('[data-action="gmail-hide"]');assert page.evaluate('window.oldCode.textContent')=='';checks+=1
 # Delayed successful reveal may not reinsert credentials after navigation.
 state['hold_reveal']=True;page.click('[data-action="gmail-reveal"]');page.locator('.tl-inline-dialog').get_by_role('button',name='Xác nhận',exact=True).click();page.wait_for_timeout(100)
 assert state['held'] is not None
 page.evaluate('document.querySelector("[data-go=profile]").click()');page.wait_for_selector('form[data-form="password"]')
 state['held'].fulfill(status=200,content_type='application/json',body=json.dumps({'email':'fixturecreated@gmail.com','temporary_password':secret,'status':'received'}));state['held']=None
 page.wait_for_timeout(150);assert secret not in page.content();checks+=1
 assert not errors,errors;context.close();browser.close()
server.shutdown()
print(f'PASS: Chromium local fake-API browser integration, {checks} checks, mobile360/390 + desktop1280, no horizontal overflow, private-field cleanup, submit failures, late responses and literal Admin reveal.')
