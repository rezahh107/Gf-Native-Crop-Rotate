'use strict';
// Exact old/new product JavaScript, synthetic images, real Chromium. No host or credentials.
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { deflateSync } = require('node:zlib');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const previous = process.argv[2];
assert.ok(previous, 'provide the exact previous handoff.js');
const fixture = readFileSync(path.join(__dirname,'browser-fixture.html'),'utf8').replace('<script src="../assets/js/handoff.js"></script>','');
const scripts = [readFileSync(previous,'utf8'),readFileSync(path.join(root,'assets/js/handoff.js'),'utf8')];
const hash = b => createHash('sha256').update(b).digest('hex');
function chunk(type, data) {
  const b=Buffer.concat([Buffer.from(type),data]);
  let crc=0xffffffff;
  for(const x of b){crc^=x;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  const header=Buffer.alloc(4),tail=Buffer.alloc(4);
  header.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);
  return Buffer.concat([header,b,tail]);
}
function png(w,h) {
  const header=Buffer.alloc(13);header.writeUInt32BE(w,0);header.writeUInt32BE(h,4);header[8]=8;header[9]=6;
  const stride=w*4+1,rows=Buffer.alloc(stride*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    let i=y*stride+1+x*4;
    // Block texture keeps compressed source under the 12 MiB admission limit,
    // while still allocating 12 million decoded pixels and preserving asymmetry.
    const tx=Math.floor(x/16),ty=Math.floor(y/16);
    rows[i]=(tx*3+ty)%256;
    rows[i+1]=(ty*5+tx)%256;
    rows[i+2]=(tx+ty*2)%256;
    rows[i+3]=(x<w/2)?128:255;
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(rows,{level:3})),chunk('IEND',Buffer.alloc(0))]);
}
function rssMiB(){
  const rows=execFileSync('ps',['-eo','pid=,ppid=,rss=,comm='],{encoding:'utf8'}).trim().split('\n').map(s=>s.trim().split(/\s+/));
  const descendants=new Set([String(process.pid)]);
  for(let i=0;i<rows.length;i++){let found=false;for(const [pid,ppid] of rows){if(descendants.has(ppid)&&!descendants.has(pid)){descendants.add(pid);found=true;}}if(!found)break;}
  return rows.filter(([pid,ppid,rss,comm])=>descendants.has(pid)&&/chrom|headless_shell/.test(comm)).reduce((n,r)=>n+Number(r[2]),0)/1024;
}
async function result(page,id) {
  const r=await page.evaluate(async id=>{
    const f=document.querySelector('#'+id).files[0];
    const b=await createImageBitmap(f);
    const canvas=document.createElement('canvas');canvas.width=b.width;canvas.height=b.height;
    const ctx=canvas.getContext('2d');ctx.drawImage(b,0,0);
    const out={width:b.width,height:b.height,alpha:ctx.getImageData(1,1,1,1).data[3],type:f.type};
    b.close();canvas.width=canvas.height=0;
    out.bytes=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject;reader.readAsDataURL(f);});
    return out;
  },id);
  const bytes=Buffer.from(r.bytes,'base64');delete r.bytes;
  return {...r,bytes:bytes.length,sha:hash(bytes)};
}
async function run(source, candidate, input, pair=false) {
  const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  let peak=0, baseline=0, sampler;
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    await page.setContent(fixture);
    if(pair)await page.evaluate(()=>{
      const first=document.querySelector('.gfncr-editor').closest('.gfield');
      const second=first.cloneNode(true);
      second.querySelector('input[type=file]').id='input_1_3';
      second.querySelector('input[type=file]').name='input_3';
      second.querySelector('.gfncr-editor').dataset.gfncrField='3';
      second.querySelector('input[type=hidden]').name='gfncr_confirm_1_3';
      first.after(second);
    });
    await page.addScriptTag({content:source});
    await page.waitForTimeout(300);
    baseline=rssMiB();assert.ok(baseline>0,'Chromium process measurement unavailable');
    peak=baseline;sampler=setInterval(()=>{peak=Math.max(peak,rssMiB());},100);
    const fields=pair?['input_1_1','input_1_3']:['input_1_1'];
    for(const id of fields){
      const f=page.locator('#'+id), parent=f.locator('xpath=..');
      await f.setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:input});
      await parent.locator('.gfncr-controls').waitFor({state:'visible'});
      await page.waitForFunction(id=>{const img=document.querySelector('#'+id).parentElement.querySelector('.gfncr-preview');return img.complete&&img.naturalWidth>0;},id);
      const dimensions=await parent.locator('.gfncr-preview').evaluate(i=>[i.naturalWidth,i.naturalHeight]);
      if(candidate) assert.ok(Math.max(...dimensions)<=480,'unbounded preview');
      if(pair&&!candidate)assert.equal(dimensions[0],4000,'baseline preview does not exercise large source');
      await parent.locator('.gfncr-controls input[type=checkbox]').uncheck();
      await parent.locator('.gfncr-crop').fill('40');
      await parent.locator('.gfncr-crop-height').fill('30');
      await parent.locator('.gfncr-crop-x').fill('75');
      await parent.locator('.gfncr-crop-y').fill('25');
      await parent.locator('.gfncr-rotate').click();
      const bounds=await parent.locator('.gfncr-crop-selection').boundingBox();
      const img=await parent.locator('.gfncr-preview').boundingBox();
      assert.ok(Math.abs(bounds.width/img.width-.3)<.03&&Math.abs(bounds.height/img.height-.4)<.03,'preview geometry');
    }
    await page.waitForTimeout(450);
    const ready=rssMiB();peak=Math.max(peak,ready);
    clearInterval(sampler);sampler=null;
    const outputs=[];
    for(const id of fields){
      const parent=page.locator('#'+id).locator('xpath=..');
      await parent.locator('.gfncr-confirm').click();
      await page.waitForFunction(id=>document.querySelector('#'+id).parentElement.querySelector('input[type=hidden]').value==='confirmed',id);
      outputs.push(await result(page,id));
    }
    console.log(JSON.stringify({candidate,pair,chromium:browser.version(),previewReadyDeltaMiB:Math.round((ready-baseline)*10)/10,previewPeakDeltaMiB:Math.round((peak-baseline)*10)/10,outputs}));
    return {outputs,ready:ready-baseline,peak:peak-baseline};
  }finally{if(sampler)clearInterval(sampler);await browser.close();}
}
(async()=>{
  const large=png(4000,3000);
  assert.ok(large.length<12*1024*1024);
  const small=png(400,200);
  const old=await run(scripts[0],false,small),now=await run(scripts[1],true,small);
  assert.deepEqual(now.outputs,old.outputs);
  assert.deepEqual([now.outputs[0].width,now.outputs[0].height,now.outputs[0].alpha],[60,160,128]);
  const oldPair=await run(scripts[0],false,large,true),newPair=await run(scripts[1],true,large,true);
  assert.deepEqual(newPair.outputs,oldPair.outputs,'preview change altered actual edited files');
  // Do not turn noisy process RSS into a deterministic gate; report actual observed resource delta.
  console.log('PREVIEW_RESOURCE_OBSERVATION old_peak_mib='+oldPair.peak.toFixed(1)+' new_peak_mib='+newPair.peak.toFixed(1)+' decoded_preview_surface_bound=480px');
  // Independently construct a JPEG with EXIF orientation 6 (90 degrees clockwise).
  const jpegBrowser=await chromium.launch({headless:true,args:['--no-sandbox']});
  let jpeg;
  try{
    const p=await jpegBrowser.newPage();
    const raw=Buffer.from(await p.evaluate(()=>{
      const c=document.createElement('canvas');c.width=400;c.height=200;
      const x=c.getContext('2d');x.fillStyle='#ff0000';x.fillRect(0,0,200,100);x.fillStyle='#00ff00';x.fillRect(200,0,200,100);x.fillStyle='#0000ff';x.fillRect(0,100,200,100);x.fillStyle='#ffff00';x.fillRect(200,100,200,100);
      return c.toDataURL('image/jpeg',.95).split(',')[1];
    }),'base64');
    const exif=Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000','hex');
    assert.equal(raw.subarray(0,2).toString('hex'),'ffd8');
    jpeg=Buffer.concat([raw.subarray(0,2),exif,raw.subarray(2)]);
  }finally{await jpegBrowser.close();}
  const exifOutputs=[];
  for(const [index,source] of scripts.entries()){
    const b=await chromium.launch({headless:true,args:['--no-sandbox']});
    try{
      const p=await b.newPage();await p.setContent(fixture);await p.addScriptTag({content:source});
      await p.locator('#input_1_1').setInputFiles({name:'portrait.jpg',mimeType:'image/jpeg',buffer:jpeg});
      await p.locator('.gfncr-controls').waitFor({state:'visible'});
      await p.waitForFunction(()=>document.querySelector('.gfncr-preview').naturalWidth===200&&document.querySelector('.gfncr-preview').naturalHeight===400);
      await p.locator('.gfncr-crop').fill('100');await p.locator('.gfncr-rotate').click();await p.locator('.gfncr-confirm').click();
      await p.waitForFunction(()=>document.querySelector('[name=gfncr_confirm_1_1]').value==='confirmed');
      const out=await result(p,'input_1_1');assert.deepEqual([out.width,out.height,out.type],[400,200,'image/jpeg']);
      exifOutputs.push(out);console.log('EXIF_ORIENTATION_PASS candidate='+index+' sha='+out.sha);
    }finally{await b.close();}
  }
  assert.deepEqual(exifOutputs[0],exifOutputs[1],'preview change altered JPEG result');
  // Failure before handoff must be visible, pending, and recoverable; no original File remains.
  const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  try{
    const p=await browser.newPage();await p.setContent(fixture);await p.addScriptTag({content:scripts[1]});
    await p.evaluate(()=>{window.realToBlob=HTMLCanvasElement.prototype.toBlob;HTMLCanvasElement.prototype.toBlob=function(cb){cb(null);};});
    const input=p.locator('#input_1_1');
    await input.setInputFiles({name:'small.png',mimeType:'image/png',buffer:small});
    await p.waitForFunction(()=>document.querySelector('.gfncr-status').textContent.includes('Could not open'));
    assert.equal(await input.evaluate(i=>i.files.length),0);
    assert.equal(await p.locator('[name=gfncr_confirm_1_1]').inputValue(),'pending');
    assert.equal(await p.evaluate(()=>document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))),false);
    await p.evaluate(()=>{HTMLCanvasElement.prototype.toBlob=window.realToBlob;});
    await input.setInputFiles({name:'small.png',mimeType:'image/png',buffer:small});
    await p.locator('.gfncr-controls').waitFor({state:'visible'});
    await p.locator('.gfncr-confirm').click();
    await p.waitForFunction(()=>document.querySelector('[name=gfncr_confirm_1_1]').value==='confirmed');
    console.log('PREVIEW_FAILURE_RECOVERY_PASS');
  }finally{await browser.close();}
  console.log('PREVIEW_OUTPUT_EQUIVALENCE_AND_GEOMETRY_PASS');
})().catch(e=>{console.error(e);process.exitCode=1;});
