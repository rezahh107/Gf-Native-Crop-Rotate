'use strict';
// Authorized synthetic fixture only; never emit target URL, account, page HTML or raw errors.
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
async function main() {
  const raw = process.env.GFNCR_DEMO_URL;
  const user = process.env.GFNCR_DEMO_USERNAME;
  const password = process.env.GFNCR_DEMO_PASSWORD;
  if (!raw || !user || !password) throw Error('MISSING_DEMO_CONFIGURATION');
  let base;
  try { base = new URL(raw); } catch { throw Error('INVALID_DEMO_BASE_URL'); }
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash || base.port ||
      !/^[a-z0-9.-]+$/i.test(base.hostname) || !/[a-z]/i.test(base.hostname) || !base.hostname.includes('.') ||
      base.hostname.endsWith('.localhost') || base.hostname.endsWith('.local')) throw Error('INVALID_DEMO_BASE_URL');
  base.pathname = base.pathname.replace(/\/+$/, '') + '/';
  // Accept the ordinary site root, wp-admin/ or wp-login.php URL without changing the origin.
  for (const suffix of ['wp-admin/', 'wp-login.php/']) {
    if (base.pathname.endsWith('/' + suffix)) {
      base.pathname = base.pathname.slice(0, -suffix.length);
      console.log('DEMO_BASE_NORMALIZED_FROM_ADMIN_OR_LOGIN');
      break;
    }
  }
  const url = path => new URL(path, base).href;
  const browser = await chromium.launch({headless:true});
  let stage = 'NETWORK_OR_LOGIN_PAGE';
  try {
    const context = await browser.newContext({serviceWorkers:'block'});
    // Credentials must never be sent to a different origin, including redirected login forms.
    await context.route('**/*', route => {
      try { return new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort(); }
      catch { return route.abort(); }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const sameOrigin = () => { if (new URL(page.url()).origin !== base.origin) throw Error('WRONG_ORIGIN'); };
    async function open(path) {
      let response;
      try {
        response = await page.goto(url(path), {waitUntil:'commit',timeout:25000});
      } catch (error) {
        const match = String(error.message).match(/net::(ERR_[A-Z_]+)/);
        const permitted = new Set(['ERR_NAME_NOT_RESOLVED','ERR_CONNECTION_TIMED_OUT','ERR_CONNECTION_REFUSED','ERR_CONNECTION_RESET','ERR_CERT_AUTHORITY_INVALID','ERR_CERT_COMMON_NAME_INVALID','ERR_ABORTED','ERR_TIMED_OUT','ERR_BLOCKED_BY_CLIENT','ERR_TOO_MANY_REDIRECTS','ERR_HTTP_RESPONSE_CODE_FAILURE']);
        console.log('DEMO_BROWSER_NAVIGATION stage=' + stage + ' error=' + (match && permitted.has(match[1]) ? match[1] : error.name === 'TimeoutError' ? 'TIMEOUT' : 'OTHER'));
        throw Error('NAVIGATION_FAILED');
      }
      sameOrigin();
      console.log('DEMO_BROWSER_HTTP stage=' + stage + ' status=' + (response ? response.status() : 0));
      if (!response || !response.ok()) throw Error('HTTP_NOT_OK');
      await page.waitForLoadState('domcontentloaded',{timeout:15000});
    }
    await open('wp-login.php');
    stage = 'NATIVE_LOGIN_FORM';
    const form = page.locator('#loginform');
    await form.waitFor({state:'visible'});
    const action = await form.evaluate(el => el.action);
    if (new URL(action).origin !== base.origin) throw Error('WRONG_LOGIN_ORIGIN');
    await form.locator('#user_login').fill(user);
    await form.locator('#user_pass').fill(password);
    stage = 'AUTHENTICATED_ADMIN';
    await form.locator('#wp-submit').click();
    await page.waitForURL(u => u.origin === base.origin && u.pathname.includes('/wp-admin'), {timeout:25000});
    await page.locator('#wpadminbar').waitFor({state:'visible'});
    stage = 'GRAVITY_FORMS_ACTIVE';
    await open('wp-admin/plugins.php');
    const gf = page.locator('tr[data-plugin="gravityforms/gravityforms.php"].active');
    await gf.waitFor({state:'visible'});
    const info = await gf.locator('.plugin-version-author-uri').innerText();
    const version = info.match(/\b\d+\.\d+(?:\.\d+){0,3}\b/);
    if (!version) throw Error('GF_VERSION_UNREADABLE');
    console.log('REMOTE_HOST_AUTHENTICATED gravityforms=' + version[0] + ' chromium=' + browser.version());
    if (!process.env.GFNCR_DEMO_PRODUCT_ZIP) return;
    stage='EXISTING_PRODUCT_READBACK';
    // Already on the plugin list; do not repeat installation or upload preflight.
    const productRow=page.locator('tr[data-plugin="gf-native-crop-rotate/gf-native-crop-rotate.php"].active');
    assert.equal(await productRow.count(),1);
    assert.ok((await productRow.locator('.plugin-version-author-uri').innerText()).includes('0.1.0-dev'));
    const directAsset=await context.request.get(url('wp-content/plugins/gf-native-crop-rotate/assets/js/handoff.js'),{maxRedirects:0});
    assert.ok(directAsset.ok());
    assert.equal(hash(await directAsset.body()),hash(readFileSync(process.env.GFNCR_DEMO_PRODUCT_JS)));
    console.log('INSTALLED_PRODUCT_READBACK_PASS prior_native_install=true served_js_match=true');
    // Retain already-proven fixture and Entry; independent tests do not depend on editor UI.
    const failures=[];
    async function test(name,fn){
      try{await fn();console.log('QUALIFICATION_PASS '+name);}
      catch(e){failures.push(name);console.log('QUALIFICATION_INCOMPLETE '+name+' stage='+stage+' kind='+(e.name==='TimeoutError'?'TIMEOUT':e.code==='ERR_ASSERTION'?'ASSERTION':'OTHER'));}
    }
    const label='GFNCR synthetic image';
    const editorPath=id=>'wp-admin/admin.php?page=gf_edit_forms&id='+id;
    const entriesPath=id=>'wp-admin/admin.php?page=gf_entries&id='+id;
    async function meta(id,title){
      await open(editorPath(id));
      await page.waitForFunction(()=>Array.isArray(window.form?.fields));
      const m=await page.evaluate(()=>({id:Number(window.form.id),title:window.form.title,fields:window.form.fields.map(f=>({id:Number(f.id),type:f.type,label:f.label,enabled:f.gfncrEnabled,required:f.isRequired,multiple:f.multipleFiles,extensions:f.allowedExtensions,storageType:f.storageType}))}));
      assert.equal(m.id,id);assert.equal(m.title,title);
      return m;
    }
    function field(m,id){const f=m.fields.find(f=>f.id===id);assert.ok(f);return f;}
    const enabled=f=>[true,1,'1'].includes(f.enabled);
    async function entryIds(id){
      await open(entriesPath(id));
      await page.locator('#entry_list_form').waitFor({state:'attached'});
      return await page.locator('#entry_list_form input[name="entry[]"]').evaluateAll(nodes=>nodes.map(el=>Number(el.value)).filter(Number.isSafeInteger));
    }
    async function savedFile(id,entry,label){
      await open('wp-admin/admin.php?page=gf_entries&view=entry&id='+id+'&lid='+entry);
      assert.equal(Number(await page.locator('#entry_id').inputValue()),entry);
      const n=page.locator('.entry-view-field-name').filter({hasText:label});assert.equal(await n.count(),1);
      const link=n.locator('xpath=../following-sibling::tr[1]//a').first();
      await link.waitFor({state:'visible'});
      const u=new URL(await link.getAttribute('href'),page.url());assert.equal(u.origin,base.origin);
      const r=await context.request.get(u.href,{maxRedirects:0});assert.ok(r.ok());
      const b=await r.body();return {size:b.length,sha:hash(b)};
    }
    const oldHash='082adfd741ef1e369b91cc756c5702d4a109b2981d8f3c1387a969bc54aa7a58';
    let coreOk=false;
    await test('CORE_EXISTING_STATE',async()=>{
      stage='CORE_READBACK';
      const m=await meta(21,'GFNCR core qualification 16d10cb');
      assert.ok(enabled(field(m,1)));assert.equal(field(m,1).type,'fileupload');
      const ids=await entryIds(21);assert.ok(ids.includes(2223));
      const v=await savedFile(21,2223,label);assert.equal(v.sha,oldHash);assert.equal(v.size,1091);
      await open('wp-admin/admin.php?page=gf_edit_forms&view=settings&subview=notification&id=21');
      await page.locator('#notification_list_form').waitFor({state:'attached'});
      assert.equal(await page.locator('#notification_list_form .gform-status--active').count(),0);
      coreOk=true;
    });
    await test('EDITOR_NATURAL_OPT_IN',async()=>{
      stage='EDITOR_IDENTITY';
      const m=await meta(20,'GFNCR qualification 49746861071-1');
      assert.equal(field(m,1).type,'fileupload');
      assert.ok(m.fields.every(f=>f.id===1&&f.type==='fileupload'||f.type==='submit'));
      assert.equal(field(m,1).label,label);
      const diagnostics=async()=>page.evaluate(()=>{
        const desc=e=>e?{tag:e.tagName,visible:!!(e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'),selected:e.classList.contains('field_selected'),click_handler:(e.getAttribute('onclick')||'').includes('FieldClick'),edit_handler:(e.getAttribute('onclick')||'').includes('EditField')}:null;
        const f=document.querySelector('#field_1'),e=document.querySelector('#gfield_edit_1'),c=document.querySelector('#gfncr_enabled');
        return {field_count:document.querySelectorAll('#field_1').length,field:desc(f),edit:desc(e),checkbox:desc(c),selected:typeof GetSelectedField==='function'?Number(GetSelectedField()?.id)||0:0,registered:typeof fieldSettings!=='undefined'&&String(fieldSettings.fileupload).includes('.gfncr_setting'),fieldClick:typeof FieldClick,frames:document.querySelectorAll('iframe').length};
      });
      const sel=async()=>{
        stage='EDITOR_UI_OBSERVATION';
        const d=await diagnostics();console.log('EDITOR_OBSERVATION '+JSON.stringify(d));
        assert.ok(d.registered);
        if(d.selected!==1||!d.checkbox?.visible){
          const candidates=page.locator('#field_1:visible');
          if(await candidates.count()===1){
            stage='EDITOR_CLICK_FIELD';
            await candidates.click({timeout:5000});
            await page.waitForTimeout(500);
          }
          let now=await diagnostics();console.log('EDITOR_AFTER_CLICK '+JSON.stringify(now));
          if(now.selected!==1||!now.checkbox?.visible){
            const edit=page.locator('#gfield_edit_1:visible');
            if(await edit.count()===1){
              stage='EDITOR_CLICK_SETTINGS';await edit.click({timeout:5000});await page.waitForTimeout(500);
            }
          }
        }
        let now=await diagnostics();console.log('EDITOR_SELECTED_STATE '+JSON.stringify(now));
        assert.equal(now.selected,1);
        if(!now.checkbox?.visible){
          const general=page.locator('#general_tab_toggle:visible');
          if(await general.count()===1){stage='EDITOR_OPEN_GENERAL';await general.click({timeout:5000});}
        }
        await page.locator('#gfncr_enabled:visible').waitFor({state:'visible',timeout:8000});
      };
      await sel();
      const cb=page.locator('#gfncr_enabled:visible');
      assert.equal(await cb.isChecked(),enabled(field(m,1)));
      async function save(){
        stage='EDITOR_SAVE_NATIVE';
        const button=page.locator('#ajax-save-form-menu-bar:visible,.update-form:not(.update-form-ajax):visible').first();
        const response=page.waitForResponse(r=>{
          const req=r.request(),u=new URL(r.url()),data=req.postData()||'';
          return req.method()==='POST'&&u.origin===base.origin&&((u.pathname.endsWith('/admin-ajax.php')&&(data.includes('form_editor_save_form')||data.includes('gform_meta')))||(req.isNavigationRequest()&&u.searchParams.get('page')==='gf_edit_forms'&&Number(u.searchParams.get('id'))===20&&data.includes('gform_meta=')));
        },{timeout:25000});
        await button.click({timeout:5000});const r=await response;assert.ok(r.ok());await r.finished();
      }
      // Prove both directions while preserving native setting identity.
      for(const wanted of enabled(field(m,1))?[false,true]:[true,false,true]){
        stage='EDITOR_TOGGLE_NATIVE';
        await page.locator('#gfncr_enabled:visible').setChecked(wanted);
        assert.equal(await page.evaluate(()=>[true,1,'1'].includes(window.form.fields.find(f=>Number(f.id)===1).gfncrEnabled)),wanted);
        await save();
        stage='EDITOR_PERSISTED_READBACK';
        const after=await meta(20,'GFNCR qualification 49746861071-1');
        assert.equal(enabled(field(after,1)),wanted);
        assert.equal(field(after,1).storageType,field(m,1).storageType);
        assert.equal(field(after,1).multiple,field(m,1).multiple);
        await sel();assert.equal(await page.locator('#gfncr_enabled:visible').isChecked(),wanted);
        console.log('NATIVE_EDITOR_SETTING_PERSISTED value='+wanted);
      }
    });
    let nonce;
    async function rest(method,route,data){
      stage='WP_REST_'+method;
      if(!nonce){
        const r=await context.request.get(url('wp-admin/admin-ajax.php?action=rest-nonce'),{maxRedirects:0});
        assert.ok(r.ok());nonce=(await r.text()).trim();assert.ok(/^[a-z0-9]{10}$/i.test(nonce));
      }
      const u=new URL(base);const q=route.split('?');u.searchParams.set('rest_route',q[0]);if(q[1])for(const [k,v] of new URLSearchParams(q[1]))u.searchParams.set(k,v);
      const r=await context.request.fetch(u.href,{method,headers:{'X-WP-Nonce':nonce},...(data?{data}:{}),maxRedirects:0});
      console.log('WP_REST_STATUS method='+method+' status='+r.status());
      assert.ok(r.ok());return await r.json();
    }
    async function publicPage(slug,title,ajax){
      const content='[gravityform id="21" title="false" description="false" ajax="'+(ajax?'true':'false')+'"]';
      let found=await rest('GET','/wp/v2/pages?context=edit&slug='+slug+'&per_page=5');
      assert.ok(Array.isArray(found)&&found.length<=1);
      if(!found.length){
        // Native authorized WordPress REST create, synthetic public page only.
        const made=await rest('POST','/wp/v2/pages',{slug,title,content,status:'publish'});
        assert.ok(Number.isSafeInteger(made.id));
        found=[await rest('GET','/wp/v2/pages/'+made.id+'?context=edit')];
      }
      const p=found[0];assert.equal(p.slug,slug);assert.equal(p.title.raw,title);assert.equal(p.content.raw,content);assert.equal(p.status,'publish');
      const u=new URL(p.link);assert.equal(u.origin,base.origin);
      console.log('SYNTHETIC_PUBLIC_PAGE_READBACK id='+p.id+' ajax='+ajax);
      return u.href;
    }
    const anon=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    await anon.route('**/*',r=>{try{return new URL(r.request().url()).origin===base.origin?r.continue():r.abort()}catch{return r.abort()}});
    const original=readFileSync(process.env.GFNCR_DEMO_SYNTHETIC_PNG);
    async function submitPublic(mode,percent,dim){
      assert.ok(coreOk);
      stage='PUBLIC_PAGE_SETUP';
      const iframe=mode==='iframe';
      const publicUrl=await publicPage(iframe?'gfncr-qualification-iframe-16d10cb':'gfncr-qualification-public-16d10cb',iframe?'GFNCR synthetic iframe 16d10cb':'GFNCR synthetic public 16d10cb',iframe);
      const before=await entryIds(21);
      const visitor=await anon.newPage();visitor.setDefaultTimeout(15000);
      try{
        stage='PUBLIC_FORM_'+mode.toUpperCase();
        const nav=await visitor.goto(publicUrl,{waitUntil:'domcontentloaded',timeout:30000});assert.ok(nav?.ok());
        assert.equal(new URL(visitor.url()).origin,base.origin);
        assert.equal(await visitor.locator('#wpadminbar').count(),0);
        const f=visitor.locator('#gform_21');await f.waitFor({state:'visible'});
        const rendered=await f.locator('input[name="gform_submission_method"]').inputValue();
        assert.equal(rendered,iframe?'iframe':'postback');
        assert.equal(await f.locator('.gfncr-editor').count(),1);
        const input=f.locator('#input_21_1');assert.equal(await input.getAttribute('name'),'input_1');
        const requests=[];
        visitor.on('request',req=>{
          if(req.method()!=='POST'||new URL(req.url()).origin!==base.origin)return;
          let frame='unknown';try{frame=req.frame().parentFrame()?'subframe':'main';}catch{}
          requests.push({type:req.resourceType(),frame});
        });
        if(mode==='ajax'){
          // Documented GF pre_submission filter; scoped only to this browser and form.
          await visitor.evaluate(()=>{gform.utils.addAsyncFilter('gform/submission/pre_submission',async d=>{if(d.form?.id==='gform_21'&&!d.abort)d.submissionMethod=gform.submission.SUBMISSION_METHOD_AJAX;return d;},20);});
        }
        await visitor.evaluate(()=>{window.gfncrObservedMethod=null;gform.utils.addFilter('gform/submission/submission_started',d=>{if(d.form?.id==='gform_21')window.gfncrObservedMethod=d.submissionMethod;return d;});});
        stage='PUBLIC_IMAGE_EDIT_'+mode.toUpperCase();
        await input.setInputFiles({name:'synthetic-'+mode+'.png',mimeType:'image/png',buffer:original});
        await f.locator('.gfncr-controls').waitFor({state:'visible'});
        await f.locator('.gfncr-crop').fill(String(percent));
        await f.locator('.gfncr-rotate').click();await f.locator('.gfncr-confirm').click();
        await visitor.waitForFunction(()=>document.querySelector('#gform_21 .gfncr-editor input[type=hidden]')?.value==='confirmed');
        const out=await visitor.evaluate(async()=>{
          const f=document.querySelector('#gform_21'),file=new FormData(f).get('input_1'),b=await createImageBitmap(file),bytes=Array.from(new Uint8Array(await file.arrayBuffer()));const result={bytes,w:b.width,h:b.height,name:file.name,mime:file.type};b.close();return result;
        });
        assert.deepEqual([out.w,out.h],dim);assert.equal(out.name,'synthetic-'+mode+'-edited.png');assert.equal(out.mime,'image/png');
        const sha=hash(Buffer.from(out.bytes));assert.notEqual(sha,oldHash);assert.notEqual(sha,hash(original));
        console.log('PUBLIC_EDITED_FILE mode='+mode+' sha='+sha+' size='+out.bytes.length+' dimensions='+dim.join('x'));
        stage='PUBLIC_NATIVE_SUBMIT_'+mode.toUpperCase();
        await visitor.locator('#gform_submit_button_21').click();
        await visitor.locator('#gform_confirmation_message_21').waitFor({state:'visible',timeout:45000});
        assert.ok(requests.length>0);
        if(mode==='iframe')assert.ok(requests.some(r=>r.frame==='subframe'&&r.type==='document'));
        if(mode==='ajax'){
          assert.equal(await visitor.evaluate(()=>window.gfncrObservedMethod),'ajax');
          assert.ok(requests.some(r=>['fetch','xhr'].includes(r.type)));
        }
        if(mode==='postback')assert.ok(requests.some(r=>r.frame==='main'&&r.type==='document'));
        stage='PUBLIC_ENTRY_READBACK_'+mode.toUpperCase();
        const after=await entryIds(21),added=after.filter(id=>!before.includes(id));assert.equal(added.length,1);assert.ok(before.every(id=>after.includes(id)));
        const saved=await savedFile(21,added[0],label);assert.equal(saved.sha,sha);assert.equal(saved.size,out.bytes.length);
        console.log('REAL_PUBLIC_ENTRY_PASS mode='+mode+' form=21 field=1 entry='+added[0]+' size='+saved.size+' sha='+sha+' anonymous=true mobile_viewport=true');
      }finally{await visitor.close();}
    }
    // A failure in a given mode never justifies a repeat of that write.
    for(const [mode,percent,dim] of [['postback',55,[110,220]],['iframe',60,[120,240]],['ajax',70,[140,280]]])
      await test('PUBLIC_'+mode.toUpperCase(),()=>submitPublic(mode,percent,dim));
    await anon.close();
    await test('HISTORICAL_ENTRY_PRESERVED',async()=>{
      stage='OLD_ENTRY_READBACK';assert.ok(coreOk);
      const v=await savedFile(21,2223,label);assert.equal(v.sha,oldHash);assert.equal(v.size,1091);
      console.log('OLD_ENTRY_EXACT_BYTES_PRESERVED entry=2223 sha='+v.sha);
    });
    await test('COEXISTENCE_HOST_INVENTORY',async()=>{
      stage='PLUGIN_INVENTORY';await open('wp-admin/plugins.php');
      const x=await page.evaluate(()=>{
        const selectors={perks:'gravityperks/gravityperks.php',fup:'gp-file-upload-pro/gp-file-upload-pro.php',flow:'gravityflow/gravityflow.php',persian:'persiangravity/persiangravity.php'};
        return Object.fromEntries(Object.entries(selectors).map(([k,v])=>{const e=document.querySelector('tr[data-plugin="'+v+'"]');return [k,e?{present:true,active:e.classList.contains('active')}:{present:false,active:false}]}));
      });
      console.log('COEXISTENCE_HOST_INVENTORY '+JSON.stringify(x));
    });
    console.log('QUALIFICATION_SUMMARY failures='+JSON.stringify(failures));
    if(failures.length){stage='QUALIFICATION_INCOMPLETE';throw Error('PARTIAL');}

  } catch { throw Error('REMOTE_HOST_PREFLIGHT_FAILED stage=' + stage); }
  finally { await browser.close(); }
}
main().catch(error => {
  const safe = /^(MISSING_DEMO_CONFIGURATION|INVALID_DEMO_BASE_URL|REMOTE_HOST_PREFLIGHT_FAILED stage=[A-Z_]+)$/.test(error.message) ? error.message : 'REMOTE_HOST_PREFLIGHT_FAILED setup';
  console.error(safe); process.exitCode = 1;
});
