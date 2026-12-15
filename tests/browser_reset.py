"""Chromium contract: reset invalidates pending/confirmed edits, not other fields (no GF)."""
from io import BytesIO
from pathlib import Path
import os, shutil
from PIL import Image
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
fixture=(ROOT/'tests/browser-fixture.html').read_text().replace('<script src="../assets/js/handoff.js"></script>','')
source=(ROOT/'assets/js/handoff.js').read_text()
out=BytesIO(); Image.new('RGB',(400,200),'purple').save(out,'PNG')
payload={'name':'test.png','mimeType':'image/png','buffer':out.getvalue()}
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('GFNCR_CHROMIUM') or shutil.which('chromium'),args=['--no-sandbox'])
    page=browser.new_page(); page.set_content(fixture)
    page.add_script_tag(content=source)
    def select():
        page.locator('#input_1_1').set_input_files(payload)
        page.wait_for_function("!document.querySelector('.gfncr-controls').hidden")
    def submit(): return page.evaluate("document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))")
    def reset():
        page.evaluate("document.querySelector('form').reset()")
        page.wait_for_timeout(30)
    def empty():
        assert page.locator('#input_1_1').evaluate('e=>e.files.length')==0
        assert page.locator('[name=gfncr_confirm_1_1]').input_value()==''
        assert page.locator('.gfncr-controls').evaluate('e=>e.hidden')
        assert submit(), 'reset must allow optional empty field'
    select(); assert not submit()
    page.evaluate("document.querySelector('form').addEventListener('reset',e=>e.preventDefault(),{once:true})")
    reset(); assert not submit(), 'cancelled reset discarded pending edit'
    assert not page.locator('.gfncr-controls').evaluate('e=>e.hidden')
    reset(); empty()
    select(); page.locator('.gfncr-confirm').click(); page.wait_for_function("document.querySelector('[name=gfncr_confirm_1_1]').value==='confirmed'")
    reset(); empty()
    # Reset during actual asynchronous decode; release the real decoder only after reset.
    page.evaluate("""() => {const real=createImageBitmap; window.createImageBitmap=(...args)=>new Promise((resolve,reject)=>{window.releaseDecode=()=>real(...args).then(resolve,reject);});}""")
    page.locator('#input_1_1').set_input_files(payload);page.wait_for_function('typeof window.releaseDecode==="function"')
    reset(); page.evaluate('window.releaseDecode()'); page.wait_for_timeout(200); empty()
    # Reset one form must not alter a second, independent form with pending crop.
    page.close(); page=browser.new_page(); page.set_content(fixture)
    page.evaluate("""() => {const other=document.querySelector('form').cloneNode(true);other.id='gform_2';other.querySelector('#input_1_1').id='input_2_1';other.querySelector('[name=gfncr_confirm_1_1]').name='gfncr_confirm_2_1';other.querySelector('#opted-out').id='opted-out-2';document.body.append(other);}""")
    page.add_script_tag(content=source)
    page.locator('#input_2_1').set_input_files(payload);page.wait_for_function("!document.querySelector('#gform_2 .gfncr-controls').hidden")
    reset(); assert not page.locator('#gform_2 .gfncr-controls').evaluate('e=>e.hidden')
    assert not page.evaluate("document.querySelector('#gform_2').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))")
    page.locator('#gform_2 .gfncr-confirm').click();page.wait_for_function("document.querySelector('[name=gfncr_confirm_2_1]').value==='confirmed'")
    assert page.locator('#input_2_1').evaluate('e=>e.files.length')==1
    assert page.locator('#input_1_1').evaluate('e=>e.files.length')==0
    print('PASS reset pending/confirmed/decode, cancelled reset, independent forms',browser.version)
    browser.close()
