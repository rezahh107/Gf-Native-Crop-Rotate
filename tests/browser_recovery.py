"""Chromium: cancel a rejected or pending selection without uploading original (no GF)."""
from io import BytesIO
from pathlib import Path
import os, shutil
from PIL import Image
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
fixture=(ROOT/'tests/browser-fixture.html').read_text().replace('<script src="../assets/js/handoff.js"></script>','')
source=(ROOT/'assets/js/handoff.js').read_text()
out=BytesIO(); Image.new('RGB',(400,200),'purple').save(out,'PNG')
valid={'name':'test.png','mimeType':'image/png','buffer':out.getvalue()}
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('GFNCR_CHROMIUM') or shutil.which('chromium'),args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':390,'height':844}); page.set_content(fixture); page.add_script_tag(content=source)
    field=page.locator('#input_1_1'); marker=page.locator('[name=gfncr_confirm_1_1]'); cancel=page.locator('.gfncr-cancel')
    # Observe the real guard before canceling transport at the document boundary.
    page.evaluate("document.addEventListener('submit', e => { window.reachedSubmit = !e.defaultPrevented; e.preventDefault(); })")
    def submit(): return page.evaluate("window.reachedSubmit=false;document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));window.reachedSubmit")
    def discard():
        assert field.evaluate('e=>e.files.length')==0 and marker.input_value()=='pending'
        assert not submit(), 'pending/failed selection must block until explicit discard'
        assert cancel.is_visible(), 'no usable cancel action for pending/failed selection'
        cancel.click()
        assert field.evaluate('e=>e.files.length')==0 and marker.input_value()==''
        assert submit(), 'explicit discard must allow an optional empty field'
        assert not cancel.is_visible()
    field.set_input_files({'name':'test.txt','mimeType':'text/plain','buffer':b'not an image'}); discard()
    field.set_input_files({'name':'bad.png','mimeType':'image/png','buffer':b'not PNG'})
    page.wait_for_function("document.querySelector('.gfncr-status').textContent.includes('Could not open')"); discard()
    page.evaluate("""() => {window.realDecode=createImageBitmap;window.createImageBitmap=(...args)=>new Promise((resolve,reject)=>{window.releaseDecode=()=>window.realDecode(...args).then(resolve,reject);});}""")
    field.set_input_files(valid);page.wait_for_function('typeof window.releaseDecode==="function"');discard()
    page.evaluate('() => {window.releaseDecode();window.createImageBitmap=window.realDecode;}');page.wait_for_timeout(200)
    assert page.locator('.gfncr-controls').evaluate('e=>e.hidden') and submit()
    field.set_input_files(valid);page.wait_for_function("!document.querySelector('.gfncr-controls').hidden")
    page.evaluate("() => {window.realToBlob=HTMLCanvasElement.prototype.toBlob;HTMLCanvasElement.prototype.toBlob=function(cb){cb(null)};}")
    page.locator('.gfncr-confirm').click();page.wait_for_function("document.querySelector('.gfncr-status').textContent.includes('could not be handed')");discard()
    page.evaluate('() => {HTMLCanvasElement.prototype.toBlob=window.realToBlob;}')
    field.set_input_files(valid);page.wait_for_function("!document.querySelector('.gfncr-controls').hidden");page.locator('.gfncr-confirm').click()
    page.wait_for_function("document.querySelector('[name=gfncr_confirm_1_1]').value==='confirmed'")
    assert submit() and field.evaluate('e=>e.files.length')==1 and not cancel.is_visible()
    print('PASS unsupported, bad header, pending decode, export failure discard, successful retry',browser.version)
    browser.close()
