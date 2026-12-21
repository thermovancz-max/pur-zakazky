from playwright.sync_api import sync_playwright
from pathlib import Path
import mimetypes,json
root=Path(__file__).resolve().parents[1]; out=Path(__file__).parent
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/opt/pw-browsers/chromium-current/chrome-linux64/chrome',headless=True,args=['--no-sandbox']); report=[]
 for w,h in [(1920,1080),(1440,900),(1024,768),(768,900),(390,844),(320,700)]:
  page=b.new_page(viewport={'width':w,'height':h},locale='cs-CZ');errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   from urllib.parse import urlparse
   u=urlparse(r.request.url); f=root/(u.path.lstrip('/') or 'index.html')
   if u.hostname=='localhost' and f.is_file():return r.fulfill(path=str(f),content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
   return r.abort()
  page.route('**/*',route);page.goto('http://localhost:8797/');page.wait_for_timeout(700)
  def snapshot(name):
   page.wait_for_timeout(250); data=page.evaluate('''()=>({width:innerWidth,docWidth:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,visibleButtons:[...document.querySelectorAll('button')].filter(e=>e.getBoundingClientRect().width&&e.getBoundingClientRect().height).length,topButtons:[...document.querySelectorAll('button')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.height&&r.top>=0&&r.bottom<=innerHeight}).map(e=>e.textContent.trim().slice(0,60))})''');report.append(dict(view=name,viewport=w,**data));page.screenshot(path=str(out/f'{name}-{w}.png'))
  snapshot('calc')
  for selector,name in [('#tab_customer','customer'),('#tab_comparison','comparison'),('#uxOffers','offers'),('#orderList','orders')]:
   try:page.locator(selector).click(timeout=2500);snapshot(name)
   except Exception as e:report.append(dict(view=name,viewport=w,error=str(e).splitlines()[0]))
  try:page.locator('#uxPerson').click(timeout=2000);page.locator('#settingsBtn').click(timeout=2000);snapshot('settings');page.locator('#settingsSearch').fill('doprava');assert page.locator('#mapySettings').is_visible();assert page.locator('.purSettingsFiltered').count()>0;page.locator('#settingsSearch').fill('');assert page.locator('.purSettingsFiltered').count()==0;page.locator('#closeSettings').click();page.locator('#uxPerson').click();page.locator('#uxCalendar').click();page.locator('#calendarDays').wait_for(timeout=5000);snapshot('calendar');assert page.locator('#uxAccountMenu').is_hidden()
  except Exception as e:report.append(dict(view='settings/calendar',viewport=w,error=str(e).splitlines()[0]))
  report.append(dict(viewport=w,errors=errors));page.close()
 b.close()
(out/'verified.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));print(json.dumps(report,ensure_ascii=False))
