"""Synthetic image output sizes and quality; isolated Chromium, not native GF policy proof."""
from io import BytesIO
from pathlib import Path
import math
import os
import random
import shutil
from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

def encode(image, fmt):
    out = BytesIO()
    image.save(out, fmt, quality=95)
    return out.getvalue()

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('GFNCR_CHROMIUM') or shutil.which('chromium'), args=['--no-sandbox'])
    page = browser.new_page(viewport={'width':390,'height':844})
    page.set_content((ROOT/'tests/browser-fixture.html').read_text().replace('<script src="../assets/js/handoff.js"></script>', ''))
    page.add_script_tag(content=(ROOT/'assets/js/handoff.js').read_text())
    field = page.locator('#input_1_1')
    def export(image, fmt):
        data = encode(image,fmt)
        field.set_input_files({'name':'test.'+('png' if fmt=='PNG' else 'jpg'),'mimeType':'image/'+fmt.lower(),'buffer':data})
        page.wait_for_function("!document.querySelector('.gfncr-controls').hidden")
        page.locator('.gfncr-crop').fill('100')
        page.locator('.gfncr-confirm').click()
        page.wait_for_function("document.querySelector('[name=gfncr_confirm_1_1]').value==='confirmed'")
        # Base64 is used only inside the synthetic test to avoid a huge JSON integer list.
        import base64
        encoded = page.evaluate('''async()=>await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(document.querySelector('#input_1_1').files[0]);})''')
        result = base64.b64decode(encoded)
        return data, result, Image.open(BytesIO(result)).copy()
    adequate = Image.new('RGBA',(1400,800),(50,100,150,128))
    raw, result, decoded = export(adequate,'PNG')
    assert decoded.size == adequate.size, decoded.size
    observed = decoded.getpixel((700,400))
    assert observed[3] == 128 and max(abs(a-b) for a,b in zip(observed[:3],(50,100,150))) <= 1, observed
    assert len(result) <= 1024*1024
    print('ADEQUATE PNG, full resolution and alpha',len(raw),len(result),decoded.size)
    rng = random.Random(20261215)
    # Broad gradient plus deterministic texture, enough entropy to exercise the size policy.
    large = Image.new('RGB',(2000,1500))
    large.putdata([(min(255,max(0,int(40+170*x/1999)+rng.randrange(-45,46))), min(255,max(0,int(40+170*y/1499)+rng.randrange(-45,46))),rng.randrange(40,210)) for y in range(1500) for x in range(2000)])
    for fmt in ('PNG','JPEG'):
        raw,result,decoded=export(large,fmt)
        assert decoded.size==(1200,900), (fmt,decoded.size)
        assert len(result)<len(raw), (fmt,len(raw),len(result))
        reference=Image.open(BytesIO(raw)).convert('RGB').resize(decoded.size,Image.Resampling.BILINEAR)
        rms=ImageStat.Stat(ImageChops.difference(decoded.convert('RGB'),reference)).rms
        psnr=20*math.log10(255/max(1,math.sqrt(sum(v*v for v in rms)/3)))
        assert psnr>20, (fmt,psnr)
        print('CONDITIONAL OPTIMIZATION',fmt,len(raw),len(result),decoded.size,'PSNR',round(psnr,2))
    browser.close()
