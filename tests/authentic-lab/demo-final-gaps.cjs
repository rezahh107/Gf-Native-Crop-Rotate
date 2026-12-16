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
    async function publicPage(slug,title,id){
      const content='[gravityform id="'+id+'" title="false" description="false" ajax="false"]';
      let found=await rest('GET','/wp/v2/pages?context=edit&slug='+slug+'&per_page=5');
      assert.ok(Array.isArray(found)&&found.length<=1);
      if(!found.length){
        const made=await rest('POST','/wp/v2/pages',{slug,title,content,status:'publish'});
        assert.ok(Number.isSafeInteger(made.id));found=[await rest('GET','/wp/v2/pages/'+made.id+'?context=edit')];
      }
      const p=found[0];assert.equal(p.slug,slug);assert.equal(p.title.raw,title);assert.equal(p.content.raw,content);assert.equal(p.status,'publish');
      const u=new URL(p.link);assert.equal(u.origin,base.origin);console.log('SYNTHETIC_PUBLIC_PAGE_READBACK id='+p.id+' form='+id);return u.href;
    }



    const {execFileSync}=require('node:child_process');
    const original=readFileSync(process.env.GFNCR_DEMO_SYNTHETIC_PNG);
    const schema=f=>f.fields.filter(x=>x.type!=='submit').map(x=>({id:Number(x.id),type:x.type,label:x.label,enabled:[true,1,'1'].includes(x.gfncrEnabled),multiple:!!x.multipleFiles,fup:!!x.gpfupEnable,storage:x.storageType||''})).sort((a,b)=>a.id-b.id);
    await test('HOST_VERSION_READBACK',async()=>{
      stage='GF_SYSTEM_REPORT';
      await open('wp-admin/admin.php?page=gf_system_status&subview=system_report');
      const report=await page.evaluate(()=>{
        const read=(caption,label)=>{
          const tables=[...document.querySelectorAll('table.gform_system_report')];
          const t=tables.find(x=>x.querySelector('caption')?.textContent.trim()===caption);
          const r=[...(t?.querySelectorAll('tr')||[])].find(x=>x.cells[0]?.textContent.trim()===label);
          const m=r?.cells[1]?.textContent.match(/\d+\.\d+(?:\.\d+){0,3}(?:-MariaDB)?/i);
          return m?.[0]||null;
        };
        return {wordpress:read('WordPress','WordPress Version'),php:read('PHP','Version'),database:read('Database Server','Version')};
      });
      console.log('HOST_RUNTIME_VERSIONS '+JSON.stringify(report));
      assert.ok(report.wordpress&&report.php&&report.database);
    });
    await test('EDITOR_INVALID_SAVE_DIALOG',async()=>{
      const f=await rest('GET','/gf/v2/forms/23');assert.equal(f.title,'GFNCR invalid runtime 16d10cb');const x=f.fields.find(v=>Number(v.id)===1);
      assert.ok(x.multipleFiles&&x.gpfupEnable&&[true,1,'1'].includes(x.gfncrEnabled));
      await meta(23,f.title);
      await page.waitForFunction(()=>document.querySelector('#general_tab_toggle')?.classList.contains('ui-accordion-header'));
      stage='INVALID_EDITOR_SAVE_OBSERVE';
      const msg='Native Crop & Rotate requires native Single File Upload without GP File Upload Pro or pending Multi-File conversion.';
      // Native GF ValidateForm uses gform.instances.dialogAlert, not window.alert.
      const oracle=await page.evaluate(()=>{const e=gform.applyFilters('gform_validation_error_form_editor','',window.form,false,false);return typeof e==='string'&&e.includes('Native Crop & Rotate requires native Single File Upload');});
      console.log('NATIVE_EDITOR_VALIDATION_FILTER_OBSERVED '+oracle);assert.ok(oracle);
      let posted=0;const listener=q=>{const u=new URL(q.url()),d=q.postData()||'';if(q.method()==='POST'&&u.origin===base.origin&&((u.pathname.endsWith('/admin-ajax.php')&&(d.includes('form_editor_save_form')||d.includes('gform_meta')))||(q.isNavigationRequest()&&u.searchParams.get('page')==='gf_edit_forms'&&Number(u.searchParams.get('id'))===23&&d.includes('gform_meta='))))posted++;};
      page.on('request',listener);
      try{
        const save=page.locator('#ajax-save-form-menu-bar:visible,.update-form:not(.update-form-ajax):visible').first();
        await save.click({timeout:10000});
        let visible=false;const until=Date.now()+10000;
        while(Date.now()<until&&!posted&&!visible){
          visible=await page.evaluate(m=>document.body.innerText.includes(m),msg);
          if(!visible)await page.waitForTimeout(200);
        }
        console.log('NATIVE_INVALID_EDITOR_SAVE_OBSERVATION visible='+visible+' save_post_count='+posted);
        assert.ok(visible);assert.equal(posted,0);
      }finally{page.off('request',listener);}
      const after=await rest('GET','/gf/v2/forms/23');assert.deepEqual(schema(after),schema(f));
      console.log('NATIVE_INVALID_EDITOR_SAVE_REJECT_PASS form=23 no_save_request=true unchanged=true');
    });
    await test('EDITOR_INVALID_OPT_IN',async()=>{
      const f=await rest('GET','/gf/v2/forms/25');assert.ok(f.title.includes('GFNCR synthetic distinct 49762015701-1'));
      const before=schema(f);assert.ok(before.some(x=>x.id===2&&x.fup&&!x.enabled));
      await meta(25,f.title);await page.waitForFunction(()=>document.querySelector('#general_tab_toggle')?.classList.contains('ui-accordion-header'));
      stage='INVALID_EDITOR_OPT_IN';
      const ed=page.locator('#gfield_edit_2');await ed.focus();assert.ok(await ed.evaluate(e=>document.activeElement===e&&!e.disabled));
      await page.keyboard.press('Enter');await page.waitForFunction(()=>typeof GetSelectedField==='function'&&Number(GetSelectedField()?.id)===2);
      const cb=page.locator('#gfncr_enabled:visible');await cb.waitFor({state:'visible'});assert.equal(await cb.isChecked(),false);
      let rejected=false;const d=async x=>{if(x.type()==='alert'&&x.message().includes('Only native Single File Upload'))rejected=true;await x.dismiss();};page.on('dialog',d);
      try{await cb.focus();await page.keyboard.press('Space');await page.waitForTimeout(400);assert.ok(rejected);assert.equal(await cb.isChecked(),false);assert.equal(await page.evaluate(()=>!!window.form.fields.find(f=>Number(f.id)===2).gfncrEnabled),false);}
      finally{page.off('dialog',d);}
      assert.deepEqual(schema(await rest('GET','/gf/v2/forms/25')),before);
      console.log('NATIVE_INVALID_EDITOR_OPT_IN_REJECT_PASS form=25 field=2 unchanged=true');
    });
    await test('GFBRC_REAL_ALL_NEW_CONSUMER',async()=>{
      stage='CONSUMER_BASELINE';
      const f=await rest('GET','/gf/v2/forms/24');assert.equal(f.title,'GFNCR synthetic distinct 49762015701-1');
      const want=[
        '0ac7ea5678885d9a77e70eb04026a0b97a0fbd79c6ab5030f38c5c6890db800f',
        '3419b4042d11276038994a65270b873a1b86371637c159d8c2697fe72715aa62',
        '9a5dfe80174455e84132501a2b889440e0f67cb28434043b8fbd1945d7693e87',
        'd9b803c1cd78648f2bd3140eae1016a9a3af6409e908a5af329fbb48a33edad5',
        '9a5dfe80174455e84132501a2b889440e0f67cb28434043b8fbd1945d7693e87',
        '51950ada967e4be2724532c5530bc3ee51f10a5e402ca227f0723683c37c11c7',
        '9a5dfe80174455e84132501a2b889440e0f67cb28434043b8fbd1945d7693e87'
      ].sort();
      assert.deepEqual((await entryIds(24)).sort((a,b)=>a-b),[2228,2229,2230]);
      const plugin='gf-bulk-rename-counter/gf-bulk-rename-counter.php';
      await open('wp-admin/plugins.php');const row=page.locator('tr[data-plugin="'+plugin+'"]');
      let activatedHere=false;
      try{
        if(!await row.count()){
          stage='GFBRC_AUTHORIZED_RELEASE_INSTALL';
          const p=process.env.GFNCR_CONSUMER_ZIP;
          assert.equal(hash(readFileSync(p)),'0829609a0cda299ec523677b66abb4f617e8fb114c16085a8e783d12de2a076a');
          await open('wp-admin/plugin-install.php?tab=upload');
          await page.locator('input[type=file][name=pluginzip]').setInputFiles(p);
          await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:45000}),page.locator('#install-plugin-submit').click()]);
          sameOrigin();
          const on=page.locator('a[href*="action=activate"][href*="gf-bulk-rename-counter"]');await on.waitFor({state:'visible'});
          const u=new URL(await on.getAttribute('href'),page.url());assert.equal(u.origin,base.origin);assert.equal(u.searchParams.get('plugin'),plugin);
          // Set cleanup obligation before the write, so ambiguous activation is reconciled.
          activatedHere=true;
          await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:45000}),on.click()]);sameOrigin();
          await open('wp-admin/plugins.php');
        }
        stage='GFBRC_INSTALLED_IDENTITY';
        assert.equal(await row.count(),1);assert.ok(await row.evaluate(e=>e.classList.contains('active')));
        assert.ok((await row.locator('.plugin-version-author-uri').innerText()).includes('2.4.2'));
        console.log('GFBRC_RELEASE_ACTIVE version=2.4.2 installed_here='+activatedHere);
        for(const mode of ['all','new']){
          stage='GFBRC_'+mode.toUpperCase()+'_PREPARE';
          await open(entriesPath(24));
          const prepare=page.locator('#gfbrc-'+mode+'-prepare');await prepare.waitFor({state:'visible'});
          const res=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).origin===base.origin&&(r.request().postData()||'').includes('action=gfbrc_'+mode+'_prepare'),{timeout:45000});
          await prepare.click();const r=await res;assert.ok(r.ok());const body=await r.json();assert.equal(body.success,true);
          stage='GFBRC_'+mode.toUpperCase()+'_DOWNLOAD';
          const download=page.locator('#gfbrc-'+mode+'-download');await download.waitFor({state:'visible'});
          const dp=page.waitForEvent('download',{timeout:90000});await download.click();const d=await dp;
          const file=await d.path();assert.ok(file);
          const raw=execFileSync('python3',['-c','import zipfile,hashlib,json,sys; z=zipfile.ZipFile(sys.argv[1]); f=[x for x in z.infolist() if not x.is_dir()]; assert z.testzip() is None; assert len({x.filename for x in f})==len(f); print(json.dumps(sorted(hashlib.sha256(z.read(x)).hexdigest() for x in f)))',file],{encoding:'utf8'});
          assert.deepEqual(JSON.parse(raw),want);
          console.log('GFBRC_NATIVE_'+mode.toUpperCase()+'_ZIP_PASS form=24 entries=3 files=7 exact_independent_hash_multiset=true');
          // No NEW acknowledgement: the test proves access, not an operator decision to commit coverage.
        }
      }finally{
        if(activatedHere){
          stage='GFBRC_RESTORE_INACTIVE';
          await open('wp-admin/plugins.php');
          if(await row.count()&&await row.evaluate(e=>e.classList.contains('active'))){
            const off=row.locator('a[href*="action=deactivate"]');assert.equal(await off.count(),1);
            const u=new URL(await off.getAttribute('href'),page.url());assert.equal(u.origin,base.origin);assert.equal(u.searchParams.get('plugin'),plugin);
            await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:45000}),off.click()]);sameOrigin();await open('wp-admin/plugins.php');
          }
          assert.ok(!await row.evaluate(e=>e.classList.contains('active')));
          console.log('GFBRC_TEST_PLUGIN_DEACTIVATED');
        }
      }
    });
    await test('INTERRUPTED_NATIVE_SUBMISSION_RECOVERY',async()=>{
      stage='INTERRUPTED_BASELINE';
      const id=24,f=await rest('GET','/gf/v2/forms/24');assert.equal(f.title,'GFNCR synthetic distinct 49762015701-1');
      const ps=await rest('GET','/wp/v2/pages/948?context=edit');assert.ok(ps.content.raw.includes('[gravityform id="24"'));const pub=new URL(ps.link);assert.equal(pub.origin,base.origin);
      const before=(await entryIds(id)).sort((a,b)=>a-b);
      const anon=await browser.newContext({serviceWorkers:'block'});await anon.route('**/*',r=>{try{return new URL(r.request().url()).origin===base.origin?r.continue():r.abort()}catch{return r.abort()}});
      const v=await anon.newPage();const key='GFNCR-network-'+process.env.GITHUB_RUN_ID+'-'+process.env.GITHUB_RUN_ATTEMPT;
      const prepare=async()=>{
        const r=await v.goto(pub.href,{waitUntil:'domcontentloaded'});assert.ok(r?.ok());
        const form=v.locator('#gform_24');await form.waitFor({state:'visible'});
        const input=form.locator('#input_24_1');await input.setInputFiles({name:'synthetic-network.png',mimeType:'image/png',buffer:original});
        await form.locator('.gfncr-controls').waitFor({state:'visible'});await form.locator('.gfncr-crop').fill('85');await form.locator('.gfncr-rotate').click();await form.locator('.gfncr-confirm').click();
        await v.waitForFunction(()=>document.querySelector('[name=gfncr_confirm_24_1]')?.value==='confirmed');
        await form.locator('#input_24_3').fill(key);
        const bytes=await input.evaluate(async e=>Array.from(new Uint8Array(await e.files[0].arrayBuffer())));
        return {form,sha:hash(Buffer.from(bytes)),size:bytes.length};
      };
      try{
        const f=await prepare();
        const action=await f.form.evaluate(e=>e.action);assert.equal(new URL(action).origin,base.origin);
        let aborted=false;
        const stop=async r=>{const q=r.request();if(q.method()==='POST'&&q.isNavigationRequest()&&q.url()===action&&!aborted){aborted=true;await r.abort('failed');}else await r.continue();};
        stage='INTERRUPTED_POST_BEFORE_TRANSPORT';
        await v.route('**/*',stop);
        try{await v.locator('#gform_submit_button_24').click({timeout:20000});}catch(e){if(!aborted)throw e;}
        const until=Date.now()+8000;while(!aborted&&Date.now()<until)await v.waitForTimeout(100);
        assert.ok(aborted);
        await v.unroute('**/*',stop);
        assert.deepEqual((await entryIds(id)).sort((a,b)=>a-b),before);
        console.log('NATIVE_INTERRUPTED_PRETRANSPORT_NO_ENTRY_PASS');
        stage='INTERRUPTED_RESELECT_RETRY';
        const r=await prepare();assert.equal(r.sha,f.sha);
        let delayed=false;
        const delay=async route=>{const q=route.request();if(q.method()==='POST'&&q.isNavigationRequest()&&q.url()===action&&!delayed){delayed=true;await new Promise(resolve=>setTimeout(resolve,1500));}await route.continue();};
        await v.route('**/*',delay);
        await v.locator('#gform_submit_button_24').click();
        await v.locator('#gform_confirmation_message_24').waitFor({state:'visible',timeout:45000});assert.ok(delayed);
        const ids=await entryIds(id),added=ids.filter(x=>!before.includes(x));assert.equal(added.length,1);
        const e=await rest('GET','/gf/v2/entries/'+added[0]);assert.equal(e['3'],key);assert.equal(Number(e.form_id),id);assert.equal(typeof e['1'],'string');
        const u=new URL(e['1']);assert.equal(u.origin,base.origin);const resp=await context.request.get(u.href,{maxRedirects:0});assert.ok(resp.ok());const bytes=await resp.body();assert.equal(hash(bytes),r.sha);assert.equal(bytes.length,r.size);
        console.log('NATIVE_DELAYED_RESELECT_RETRY_ENTRY_PASS entry='+added[0]+' sha='+r.sha+' delayed_before_transport_ms=1500');
      }finally{await anon.close();}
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
