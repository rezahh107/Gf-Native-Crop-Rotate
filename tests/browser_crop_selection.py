"""Independent pixel oracle for movable, variable aspect ratio crop and quarter turns; isolated DOM."""
from io import BytesIO
from pathlib import Path
import os
import shutil
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
# Non-symmetric pixels distinguish the area and rotation, even when output dimensions match.
source = Image.new('RGB', (400, 200))
source.putdata([(x % 256, y, (x + 3*y) % 256) for y in range(200) for x in range(400)])
buf = BytesIO()
source.save(buf, 'PNG')
fixture = (ROOT/'tests/browser-fixture.html').read_text().replace('<script src="../assets/js/handoff.js"></script>', '')

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('GFNCR_CHROMIUM') or shutil.which('chromium'), args=['--no-sandbox'])
    print('Chromium', browser.version)
    page = browser.new_page(viewport={'width':390,'height':844}, has_touch=True, is_mobile=True)
    page.set_content(fixture.replace('lang="en"', 'lang="fa" dir="rtl"').replace('<meta charset="utf-8">', '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'))
    page.add_script_tag(content=(ROOT/'assets/js/handoff.js').read_text())
    field = page.locator('#input_1_1')
    assert page.locator('.gfncr-confirm').inner_text() == 'تأیید برش تصویر'
    for turn in range(4):
        field.set_input_files({'name':'asymmetric.png','mimeType':'image/png','buffer':buf.getvalue()})
        page.wait_for_function("!document.querySelector('.gfncr-crop-selection').hidden && document.querySelector('.gfncr-preview').naturalWidth===400")
        page.locator('.gfncr-controls input[type=checkbox]').uncheck()
        page.locator('.gfncr-crop').fill('40')
        page.locator('.gfncr-crop-height').fill('30')
        page.locator('.gfncr-crop-x').fill('75')
        page.locator('.gfncr-crop-y').fill('25')
        for _ in range(turn):
            page.locator('.gfncr-rotate').tap()
        sel = page.locator('.gfncr-crop-selection').bounding_box()
        img = page.locator('.gfncr-preview').bounding_box()
        assert abs(sel['width']/img['width'] - (.3 if turn%2 else .4)) < .015, (sel,img)
        assert abs(sel['height']/img['height'] - (.4 if turn%2 else .3)) < .015, (sel,img)
        page.locator('.gfncr-confirm').tap()
        page.wait_for_function("document.querySelector('[name=gfncr_confirm_1_1]').value==='confirmed'")
        data = bytes(page.evaluate("async()=>Array.from(new Uint8Array(await document.querySelector('#input_1_1').files[0].arrayBuffer()))"))
        with Image.open(BytesIO(data)) as decoded:
            expected = source.crop((180,35,340,95)).rotate(-90*turn, expand=True)
            assert decoded.size == expected.size, (turn,decoded.size,expected.size)
            assert ImageChops.difference(decoded.convert('RGB'),expected).getbbox() is None, turn
        print('EXACT PIXELS', turn*90, expected.size)
    # Direct touch selects a new area; output is not still center crop.
    field.set_input_files({'name':'asymmetric.png','mimeType':'image/png','buffer':buf.getvalue()})
    page.wait_for_function("!document.querySelector('.gfncr-crop-selection').hidden && document.querySelector('.gfncr-preview').naturalWidth===400")
    page.locator('.gfncr-crop').fill('50')
    img = page.locator('.gfncr-preview').bounding_box()
    page.touchscreen.tap(img['x']+img['width']*.1,img['y']+img['height']*.1)
    assert page.locator('.gfncr-crop-x').input_value() == '0'
    assert page.locator('.gfncr-crop-y').input_value() == '0'
    page.locator('.gfncr-confirm').tap()
    page.wait_for_function("document.querySelector('[name=gfncr_confirm_1_1]').value==='confirmed'")
    data = bytes(page.evaluate("async()=>Array.from(new Uint8Array(await document.querySelector('#input_1_1').files[0].arrayBuffer()))"))
    with Image.open(BytesIO(data)) as decoded:
        assert ImageChops.difference(decoded.convert('RGB'),source.crop((0,0,200,100))).getbbox() is None
    print('TOUCH SELECT EXACT PIXELS PASS')
    browser.close()
