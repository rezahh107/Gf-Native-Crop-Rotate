"""GF 3.1.1.1 native JS component regression, not a WordPress/GF installation.
Run with an authorized archive, the publisher checksum artifact ZIP and local jQuery.
No vendor files are extracted to disk or published; the browser is offline except for
in-memory, allowlisted responses. The observation stops before transport/server/Entry.
"""
import argparse, zipfile, hashlib, shutil, os
from io import BytesIO
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('archive',type=Path)
parser.add_argument('reference',type=Path)
parser.add_argument('jquery',type=Path)
args=parser.parse_args()
z=zipfile.ZipFile(args.archive)
with zipfile.ZipFile(args.reference) as m:b=m.read('gravityforms_3.1.1.1.md5')
assert hashlib.sha256(b).hexdigest()=='9f48833e5bda90ff7fd066efc9dd5cda8ba4952346c96981b80a29abc59c7283'
manifest={n:h for h,n in (s.split('  ',1) for s in b.decode().splitlines() if s)}
allowed={'js/gforms_hooks.js','assets/js/dist/utils.min.js','assets/js/dist/vendor-theme.min.js','assets/js/dist/scripts-theme.min.js','js/conditional_logic.js','js/gravityforms.js'}
def gf(path):
 assert path in allowed,path
 b=z.read('gravityforms/'+path);assert hashlib.sha1(b).hexdigest()==manifest[path],path;return b.decode()
root=Path(__file__).resolve().parents[1]; src=Path(os.environ.get('GFNCR_JS',str(root/'assets/js/handoff.js'))).read_text()
out=BytesIO();Image.new('RGB',(400,200),'purple').save(out,'PNG');payload={'name':'test.png','mimeType':'image/png','buffer':out.getvalue()}
fixture=(root/'tests/browser-fixture.html').read_text().replace('<script src="../assets/js/handoff.js"></script>','').replace('id="gform_1"','id="gform_1" data-formid="1"').replace('<div class="gfield"><input type="file" id="input_1_1"','<div class="gfield" id="field_1_1"><input type="file" id="input_1_1"')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('GFNCR_CHROMIUM') or shutil.which('chromium'),args=['--no-sandbox']);page=browser.new_page();page.route('**/*',lambda route: route.fulfill(status=200,content_type='application/javascript',body=gf(route.request.url.split('/gf/',1)[1])) if route.request.url.startswith('http://gfncr.invalid/gf/') and route.request.url.split('/gf/',1)[1] in allowed else route.abort());errors=[];page.on('pageerror',lambda e: errors.append(str(e)));page.set_content(fixture)
 page.evaluate('window.gform=null; window.gform_theme_config={common:{form:{honeypot:{version_hash:"synthetic-fixture"}}}};window.gf_global={};window.gform_gravityforms={};window.gf_legacy={is_legacy:"0"};')
 page.add_script_tag(path=str(args.jquery))
 early=os.environ.get('GFNCR_EARLY')=='1'
 if early:page.add_script_tag(content=src)
 for name in ['js/gforms_hooks.js','assets/js/dist/utils.min.js','assets/js/dist/vendor-theme.min.js','assets/js/dist/scripts-theme.min.js']:
  page.add_script_tag(url='http://gfncr.invalid/gf/'+name)
 assert page.evaluate('typeof gform.submission.submitForm === "function"')
 source=gf('js/gravityforms.js'); start=source.index('function gformIsHidden('); end=source.index('function gformFormatMoney(',start); page.add_script_tag(content=source[start:end]);page.add_script_tag(url='http://gfncr.invalid/gf/js/conditional_logic.js')
 page.evaluate('''() => {window.started=0;window.sent=0;window.stopped=0;window.observedFile=null;window.observedMarker=null;
    // Observe the actual host's submission_started boundary; never send a real request.
    gform.utils.addFilter('gform/submission/submission_started', data=>{window.started++;const f=new FormData(data.form).get('input_1');window.observedFile=f instanceof File?{name:f.name,size:f.size}:null;window.observedMarker=new FormData(data.form).get('gfncr_confirm_1_1');throw new Error('OBSERVED_SUBMISSION_BOUNDARY');});
    jQuery(document).on('gform/submission/submission_aborted',()=>window.stopped++);
    window.attempt=async(type,method,formId='gform_1')=>{let before=window.started;let error=null;try{await gform.submission.submitForm(document.getElementById(formId),type,method)}catch(e){if(!String(e).includes('OBSERVED_SUBMISSION_BOUNDARY')) error=String(e.stack)};return {started:window.started-before,error,file:window.observedFile,marker:window.observedMarker};};
 }''')
 if not early:page.add_script_tag(content=src)
 def attempt(kind='submit',mode='postback',form='gform_1'):
  r=page.evaluate('([kind,mode,form])=>attempt(kind,mode,form)',[kind,mode,form]);assert r['error'] is None,r;return r
 def select():
  page.locator('#input_1_1').set_input_files(payload);page.wait_for_function("!document.querySelector('.gfncr-controls').hidden")
 select();r=attempt();print('pending postback',r);assert r['started']==0,'native GF submitForm reached submission_started while editing pending'
 for method in ['postback','iframe','ajax']:
  for kind in ['submit','next','save-continue']:
   assert attempt(kind,method)['started']==0,(kind,method)
 page.evaluate("gf_do_action('hide','#field_1_1',false,null,false,null,1)")
 assert page.locator('#input_1_1').is_disabled()
 r=attempt(); assert r['started']==1 and r['marker'] is None,'hidden pending field blocks unrelated submission or leaks marker'
 page.evaluate("gf_do_action('show','#field_1_1',false,null,false,null,1)")
 assert page.locator('#input_1_1').is_enabled()
 assert attempt()['started']==0
 assert page.locator('[name=gfncr_confirm_1_1]').input_value()=='pending'
 page.locator('.gfncr-confirm').click();page.wait_for_function("document.querySelector('[name=gfncr_confirm_1_1]').value==='confirmed'")
 for method in ['postback','iframe','ajax']:
  r=attempt('submit',method);assert r['started']==1 and r['file']['name']=='test-edited.png' and r['file']['size']>0 and r['marker']=='confirmed',r
 page.evaluate("document.querySelector('form').insertAdjacentHTML('afterend','<form id=\"other\" data-formid=\"2\"><input name=\"something\" value=\"x\"></form>')")
 select();assert attempt(form='other')['started']==1,'other form blocked'
 assert attempt()['started']==0
 # A later hypothetical Filter can still clear an abort; marker must retain pending.
 page.evaluate("window.clearAbort=true;gform.utils.addAsyncFilter('gform/submission/pre_submission', async data=>{if(window.clearAbort)data.abort=false;return data}, 999)")
 r=attempt(); assert r['started']==1 and r['marker']=='pending' and r['file']['size']==0,r
 page.evaluate("window.clearAbort=false")
 # Earlier abort must stay abort even for a confirmed or untouched field.
 page.locator('.gfncr-cancel').click();r=attempt();assert r['started']==1 and r['marker']==''
 page.evaluate("gform.utils.addAsyncFilter('gform/submission/pre_submission', async data=>{data.abort=true;return data}, 5)")
 assert attempt()['started']==0
 assert not errors,errors
 print('PASS actual GF submitForm boundary; all three method choices, next/save-continue, native hide/show, confirmed, independent form, earlier abort, late abort override retains pending; no transport',browser.version,'jQuery',page.evaluate('jQuery.fn.jquery'),'early',early)
 browser.close()
