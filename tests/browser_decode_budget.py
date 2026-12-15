"""Real isolated Chromium; independently constructed image headers, not GF integration."""
from pathlib import Path
from io import BytesIO
import struct
import zlib
import shutil
import os
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

def image_bytes(fmt):
    out = BytesIO()
    Image.new('RGB', (400, 200), (128, 40, 190)).save(out, fmt)
    return out.getvalue()

def png_header(width, height):
    body = b'IHDR' + struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)
    return b'\x89PNG\r\n\x1a\n' + struct.pack('>I', 13) + body + struct.pack('>I', zlib.crc32(body))

def jpeg_header(width, height):
    return b'\xff\xd8\xff\xc0' + struct.pack('>HBHHB', 11, 8, height, width, 1) + b'\x01\x11\x00' + b'\xff\xd9'

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('GFNCR_CHROMIUM') or shutil.which('chromium'), args=['--no-sandbox'])
    print('Chromium', browser.version)
    page = browser.new_page(viewport={'width': 390, 'height': 844})
    page.set_content((ROOT/'tests/browser-fixture.html').read_text().replace('<script src="../assets/js/handoff.js"></script>', ''))
    page.add_script_tag(content=(ROOT/'assets/js/handoff.js').read_text())
    page.evaluate('''() => {window.decodeCalls=0; const real=createImageBitmap; window.createImageBitmap=(...args)=>{window.decodeCalls++; return real(...args);};}''')
    field = page.locator('#input_1_1')
    marker = page.locator('[name=gfncr_confirm_1_1]')
    for name, mime, data in [
        ('edge.png', 'image/png', png_header(6001, 200)),
        ('area.png', 'image/png', png_header(5000, 5000)),
        ('edge.jpg', 'image/jpeg', jpeg_header(6001, 200)),
        ('area.jpg', 'image/jpeg', jpeg_header(5000, 5000)),
        ('bad.png', 'image/png', b'not PNG'),
        ('bad.jpg', 'image/jpeg', b'\xff\xd8\xff\xe0\xff\xff'),
        ('mismatch.png', 'image/png', image_bytes('JPEG')),
    ]:
        field.set_input_files({'name':name, 'mimeType':mime, 'buffer':data})
        page.wait_for_function("document.querySelector('.gfncr-status').textContent.includes('Could not open')")
        assert page.evaluate('decodeCalls') == 0, name
        assert field.evaluate('(i)=>i.files.length') == 0 and marker.input_value() == 'pending', name
        assert not page.evaluate("document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))"), name
        print('PREDECODE REJECT', name)
    for fmt, mime, name in [('PNG','image/png','good.png'), ('JPEG','image/jpeg','good.jpg')]:
        field.set_input_files({'name':name,'mimeType':mime,'buffer':image_bytes(fmt)})
        page.wait_for_function("!document.querySelector('.gfncr-controls').hidden")
        page.locator('.gfncr-crop').fill('50')
        page.locator('.gfncr-rotate').click()
        page.locator('.gfncr-confirm').click()
        page.wait_for_function("document.querySelector('[name=gfncr_confirm_1_1]').value === 'confirmed'")
        result = page.evaluate('''async () => {const f=new FormData(document.querySelector('form')).get('input_1'); const b=await createImageBitmap(f); const result=[b.width,b.height,f.type]; b.close(); return result;}''')
        assert result == [100, 200, mime], result
        assert page.evaluate("document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))")
        print('VALID CROP ROTATE HANDOFF', result)
    browser.close()
