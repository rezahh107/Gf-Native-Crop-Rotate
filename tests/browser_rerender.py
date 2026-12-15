"""Isolated real Chromium regression: removed field must not veto a live form."""
from io import BytesIO
from pathlib import Path
import shutil, os
from PIL import Image
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
out=BytesIO(); Image.new('RGB',(400,200),'purple').save(out,'PNG')
fixture=(ROOT/'tests/browser-fixture.html').read_text().replace('<script src="../assets/js/handoff.js"></script>','')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('GFNCR_CHROMIUM') or shutil.which('chromium'),args=['--no-sandbox'])
    page=browser.new_page(); page.set_content(fixture)
    page.evaluate("window.fieldMarkup=document.querySelector('.gfncr-editor').closest('.gfield').outerHTML")
    page.add_script_tag(content=(ROOT/'assets/js/handoff.js').read_text())
    payload={'name':'test.png','mimeType':'image/png','buffer':out.getvalue()}
    def select():
        page.locator('#input_1_1').set_input_files(payload)
        page.wait_for_function("!document.querySelector('.gfncr-controls').hidden")
    def submit(): return page.evaluate("document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))")
    select(); assert not submit(), 'active pending field must block'
    page.evaluate("document.querySelector('.gfncr-editor').closest('.gfield').setAttribute('data-conditional-logic','hidden')")
    assert submit(), 'conditionally hidden pending field vetoed submission'
    page.evaluate("document.querySelector('.gfncr-editor').closest('.gfield').setAttribute('data-conditional-logic','visible')")
    assert not submit(), 'visible pending field bypassed confirmation'
    page.evaluate("document.querySelector('#input_1_1').disabled=true")
    assert submit(), 'host-disabled input vetoed submission'
    page.evaluate("document.querySelector('#input_1_1').disabled=false")
    assert not submit(), 'reenabled pending input bypassed confirmation' 
    page.evaluate("document.querySelector('.gfncr-editor').closest('.gfield').remove();document.dispatchEvent(new CustomEvent('gform/post_render'))")
    assert submit(), 'removed pending field still blocks live form'
    page.evaluate("document.querySelector('form').insertAdjacentHTML('afterbegin',window.fieldMarkup);document.dispatchEvent(new CustomEvent('gform/post_render'))")
    select(); assert not submit(), 'new pending field must block'
    page.locator('.gfncr-confirm').click(); page.wait_for_function("document.querySelector('[name=gfncr_confirm_1_1]').value==='confirmed'")
    assert submit(), 'confirmed current field should allow submit'
    # Active asynchronous decode must not write a retired controller after rerender.
    page.evaluate("""() => {const real=createImageBitmap;window.decoding=false;window.createImageBitmap=(...args)=>{window.decoding=true;return new Promise((resolve,reject)=>setTimeout(()=>real(...args).then(resolve,reject),300));};}""")
    page.locator('#input_1_1').set_input_files(payload);page.wait_for_function('window.decoding')
    page.evaluate("""() => {window.retired=document.querySelector('.gfncr-editor').closest('.gfield');window.retired.remove();document.querySelector('form').insertAdjacentHTML('afterbegin',window.fieldMarkup);document.dispatchEvent(new CustomEvent('gform/post_render'));}""")
    page.wait_for_timeout(450)
    assert page.evaluate("window.retired.querySelector('.gfncr-controls').hidden && !window.retired.querySelector('.gfncr-preview').getAttribute('src')"), 'retired decode changed detached editor'
    assert submit(), 'untouched replacement should not be blocked'
    page.evaluate("""() => {const old=document.querySelector('#input_1_1');old.replaceWith(old.cloneNode(true));document.dispatchEvent(new CustomEvent('gform/post_render'));}""")
    assert page.locator('.gfncr-crop-height').count()==1, 'input-only replacement duplicated controls'
    select(); assert not submit(), 'replacement input pending must block'
    page.locator('.gfncr-confirm').click();page.wait_for_function("document.querySelector('[name=gfncr_confirm_1_1]').value==='confirmed'")
    assert submit(), 'confirmed replacement input should allow submit'
    print('PASS conditional visibility, host disabled, detached pending, replacement pending/confirmed, retired async decode, input-only replacement', browser.version)
    browser.close()
