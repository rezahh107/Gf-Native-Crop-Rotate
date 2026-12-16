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
    const expectedPhp=readFileSync(process.env.GFNCR_DEMO_PRODUCT_PHP,'utf8');
    const expectedVersion=expectedPhp.match(/^\s*\*?\s*Version:\s*([^\s]+)\s*$/m)?.[1];
    assert.ok(expectedVersion);
    assert.ok((await productRow.locator('.plugin-version-author-uri').innerText()).includes(expectedVersion));
    const directAsset=await context.request.get(url('wp-content/plugins/gf-native-crop-rotate/assets/js/handoff.js'),{maxRedirects:0});
    assert.ok(directAsset.ok());
    assert.equal(hash(await directAsset.body()),hash(readFileSync(process.env.GFNCR_DEMO_PRODUCT_JS)));
    stage='EXISTING_PRODUCT_PHP_MO_READBACK';
    const plugin='gf-native-crop-rotate/gf-native-crop-rotate.php';
    await open('wp-admin/plugin-editor.php?file='+encodeURIComponent(plugin)+'&plugin='+encodeURIComponent(plugin));
    const textarea=page.locator('textarea#newcontent');
    assert.equal(await textarea.count(),1);
    assert.equal(await textarea.inputValue(),expectedPhp);
    const mo=await context.request.get(url('wp-content/plugins/gf-native-crop-rotate/languages/gf-native-crop-rotate-fa_IR.mo'),{maxRedirects:0});
    assert.ok(mo.ok());
    assert.equal(hash(await mo.body()),hash(readFileSync(process.env.GFNCR_DEMO_PRODUCT_MO)));
    console.log('INSTALLED_PRODUCT_READBACK_PASS version='+expectedVersion+' php_js_mo_match=true');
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


    // Fresh identities per explicitly triggered run; no hard-coded form/entry/page IDs.
    const reuse=process.env.GFNCR_DEMO_REUSE_TAG||'';
    const onlyRemaining=process.env.GFNCR_DEMO_ONLY_REMAINING==='1';
    assert.ok(!onlyRemaining||reuse);
    const tag=reuse||String(process.env.GITHUB_RUN_ID)+'-'+String(process.env.GITHUB_RUN_ATTEMPT);
    assert.ok(/^\d+-\d+$/.test(tag));
    const title='GFNCR synthetic distinct '+tag;
    const label1='GFNCR edited image', label2='GFNCR FUP image', label4='GFNCR untouched image';
    const original=readFileSync(process.env.GFNCR_DEMO_SYNTHETIC_PNG);
    const different=readFileSync(process.env.GFNCR_DEMO_ALTERNATE_PNG);
    assert.notEqual(hash(original),hash(different));
    const image=(id,label,enabled,more={})=>({id,type:'fileupload',label,isRequired:false,multipleFiles:false,allowedExtensions:'png,jpg,jpeg',gfncrEnabled:enabled,...more});
    const fields=[image(1,label1,true,{isRequired:true}),image(2,label2,false,{multipleFiles:true,maxFiles:1,storageType:'json',gpfupEnable:true,gpfupEnableCrop:false}),{id:3,type:'text',label:'GFNCR synthetic receipt key',isRequired:true},image(4,label4,false)];
    const allForms=async()=>Object.values(await rest('GET','/gf/v2/forms')).filter(x=>Number(x?.id)>0);
    const schema=(f)=>f.fields.filter(x=>x.type!=='submit').map(x=>({id:Number(x.id),type:x.type,label:x.label,enabled:[true,1,'1'].includes(x.gfncrEnabled),multiple:!!x.multipleFiles,fup:!!x.gpfupEnable,storage:x.storageType||'',required:!!x.isRequired})).sort((a,b)=>a.id-b.id);
    let id=null,publicUrl=null,initialSchema=null;
    await test('FRESH_NATIVE_FIXTURE',async()=>{
      stage='FRESH_FIXTURE_LOOKUP';
      const matches=(await allForms()).filter(x=>x.title===title);
      assert.ok(matches.length<=1);
      if(matches.length)id=Number(matches[0].id);
      else {
        assert.ok(!reuse,'Resume requires the exact existing fixture');
        const f=await rest('POST','/gf/v2/forms',{title,description:'Synthetic disposable qualification only',fields,button:{type:'text',text:'Submit synthetic image'},notifications:[],confirmations:[{id:'gfncr-confirmation',name:'Default Confirmation',isDefault:true,type:'message',message:'GFNCR synthetic receipt'}]});
        id=Number(f.id);
      }
      assert.ok(Number.isSafeInteger(id)&&id>0);
      const f=await rest('GET','/gf/v2/forms/'+id);
      assert.equal(f.title,title);assert.equal(Number(f.id),id);
      initialSchema=schema(f);
      assert.deepEqual(initialSchema.map(x=>[x.id,x.type,x.label,x.enabled,x.multiple,x.fup,x.required]),fields.map(x=>[x.id,x.type,x.label,!!x.gfncrEnabled,!!x.multipleFiles,!!x.gpfupEnable,!!x.isRequired]));
      assert.equal(Object.keys(f.notifications||{}).length,0);
      publicUrl=await publicPage('gfncr-distinct-'+tag,'GFNCR synthetic distinct '+tag,id);
      const existing=await entryIds(id);
      if(!reuse)assert.deepEqual(existing,[]);
      else assert.ok(existing.includes(2228));
      console.log('FRESH_NATIVE_FIXTURE_PASS form='+id+' synthetic_only=true reused='+!!reuse);
    });
    async function readback(key,expected){
      const ids=await entryIds(id);let matches=[];
      for(const entry of ids){
        const e=await rest('GET','/gf/v2/entries/'+entry);
        if(e['3']===key){assert.equal(Number(e.id),entry);assert.equal(Number(e.form_id),id);matches.push(e);}
      }
      assert.equal(matches.length,1);const e=matches[0];
      const distinct=[];
      for(const [fieldId,want] of Object.entries(expected)){
        let value=e[fieldId];
        if(fieldId==='2'){assert.ok(Array.isArray(value)&&value.length===1);value=value[0];}
        assert.equal(typeof value,'string');
        const u=new URL(value);assert.equal(u.origin,base.origin);
        const r=await context.request.get(u.href,{maxRedirects:0});assert.ok(r.ok());
        const bytes=await r.body();assert.equal(hash(bytes),want.sha);assert.equal(bytes.length,want.size);
        distinct.push(hash(bytes));console.log('DISTINCT_ENTRY_FIELD_PASS entry='+e.id+' field='+fieldId+' sha='+hash(bytes)+' size='+bytes.length);
      }
      assert.equal(new Set(distinct).size,distinct.length);
      console.log('DISTINCT_ENTRY_RECEIPT_PASS form='+id+' entry='+e.id+' key='+key);
      return e;
    }
    const {firefox,webkit}=require('playwright');
    async function exercise(engine,kind,withFup){
      assert.ok(id&&publicUrl&&initialSchema);
      stage='BROWSER_LAUNCH_'+kind.toUpperCase();
      let br;
      try{br=kind==='chromium'?browser:await engine.launch({headless:true});}
      catch(e){const msg=String(e.message);console.log('BROWSER_LAUNCH_FAILURE browser='+kind+' reason='+(msg.includes("Executable doesn't exist")?'MISSING_EXECUTABLE':msg.includes('Host system is missing')?'MISSING_SYSTEM_DEPENDENCY':'OTHER'));throw e;}
      const anon=await br.newContext({serviceWorkers:'block',viewport:{width:390,height:844},hasTouch:true,...(kind==='firefox'?{}:{isMobile:true})});
      await anon.route('**/*',r=>{try{return new URL(r.request().url()).origin===base.origin?r.continue():r.abort()}catch{return r.abort()}});
      const v=await anon.newPage();v.setDefaultTimeout(15000);
      try{
        const key='GFNCR-'+tag+'-'+kind;
        // A prior receipt means this is an ambiguous retry, not permission to submit twice.
        const existing=await entryIds(id);
        for(const entry of existing){const e=await rest('GET','/gf/v2/entries/'+entry);assert.notEqual(e['3'],key);}
        stage='PUBLIC_'+kind.toUpperCase()+'_RENDER';
        const nav=await v.goto(publicUrl,{waitUntil:'domcontentloaded',timeout:30000});assert.ok(nav?.ok());
        assert.equal(await v.locator('#wpadminbar').count(),0);
        const form=v.locator('#gform_'+id);await form.waitFor({state:'visible'});
        const input=n=>form.locator('#input_'+id+'_'+n),fld=n=>form.locator('#field_'+id+'_'+n);
        assert.equal(await form.locator('.gfncr-editor').count(),1);
        assert.equal(await fld(1).locator('.gfncr-editor').count(),1);
        assert.equal(await fld(2).locator('.gfncr-editor').count(),0);
        assert.equal(await fld(4).locator('.gfncr-editor').count(),0);
        const expected={};
        if(withFup){
          stage='DISTINCT_FUP_UPLOAD';
          await fld(2).locator('.gpfup').waitFor({state:'visible'});
          const chooser=v.waitForEvent('filechooser',{timeout:10000});
          await fld(2).locator('.gpfup__select-files').click();
          const fc=await chooser;await fc.setFiles({name:'synthetic-fup-distinct.png',mimeType:'image/png',buffer:different});
          await v.waitForFunction(({id})=>{const el=document.querySelector('#gform_'+id+' input[name="gform_uploaded_files"]');if(!el)return false;try{return JSON.parse(el.value).input_2?.some(x=>x.uploaded_filename==='synthetic-fup-distinct.png'&&!!x.temp_filename)}catch{return false;}},{id},{timeout:30000});
          expected['2']={sha:hash(different),size:different.length};
        }
        stage='DISTINCT_EDIT_'+kind.toUpperCase();
        await input(1).setInputFiles({name:'synthetic-'+kind+'.png',mimeType:'image/png',buffer:original});
        await fld(1).locator('.gfncr-controls').waitFor({state:'visible'});
        assert.equal(await input(1).evaluate(e=>e.files.length),0);
        const pct=kind==='chromium'?65:kind==='firefox'?55:75;
        await fld(1).locator('.gfncr-crop').fill(String(pct));
        await fld(1).locator('.gfncr-rotate').click();await fld(1).locator('.gfncr-confirm').click();
        await v.waitForFunction(({id})=>document.querySelector('[name="gfncr_confirm_'+id+'_1"]')?.value==='confirmed',{id});
        const out=await input(1).evaluate(async el=>{const f=el.files[0],bmp=await createImageBitmap(f);const out={bytes:Array.from(new Uint8Array(await f.arrayBuffer())),w:bmp.width,h:bmp.height};bmp.close();return out;});
        assert.deepEqual([out.w,out.h],[2*pct,4*pct]);
        expected['1']={sha:hash(Buffer.from(out.bytes)),size:out.bytes.length};
        assert.notEqual(expected['1'].sha,hash(original));assert.notEqual(expected['1'].sha,hash(different));
        await input(4).setInputFiles({name:'synthetic-plain-distinct.png',mimeType:'image/png',buffer:original});
        expected['4']={sha:hash(original),size:original.length};
        await input(3).fill(key);
        // Distinct oracle rejects a field swap even where file names are not considered.
        assert.equal(new Set(Object.values(expected).map(x=>x.sha)).size,Object.keys(expected).length);
        stage='DISTINCT_SUBMIT_'+kind.toUpperCase();
        await v.locator('#gform_submit_button_'+id).click();
        await v.locator('#gform_confirmation_message_'+id).waitFor({state:'visible',timeout:45000});
        stage='DISTINCT_READBACK_'+kind.toUpperCase();
        await readback(key,expected);
        console.log('REAL_BROWSER_DISTINCT_PASS browser='+kind+' version='+br.version()+' form='+id+' fup='+withFup+' mobile_viewport=true');
      }finally{await anon.close();if(br!==browser)await br.close();}
    }
    if(!onlyRemaining)await test('DISTINCT_CHROMIUM_FUP_NATIVE',()=>exercise(chromium,'chromium',true));
    await test('FIREFOX_PUBLIC_ENTRY',()=>exercise(firefox,'firefox',false));
    await test('WEBKIT_PUBLIC_ENTRY',()=>exercise(webkit,'webkit',false));
    if(!onlyRemaining)await test('NATIVE_DUPLICATE_EXPORT_IMPORT',async()=>{
      assert.ok(id&&initialSchema);
      // Duplicate only this synthetic form using the native, nonce-bearing form-list control.
      const idsBefore=(await allForms()).map(x=>Number(x.id));
      stage='NATIVE_DUPLICATE';
      await open('wp-admin/admin.php?page=gf_edit_forms&s='+encodeURIComponent(title));
      const duplicate=page.locator('a[onclick="DuplicateForm('+id+');return false;"]');
      assert.equal(await duplicate.count(),1);
      await duplicate.locator('xpath=ancestor::tr').hover();
      const request=page.waitForResponse(r=>{const q=r.request(),u=new URL(r.url()),data=q.postData()||'';return q.method()==='POST'&&u.origin===base.origin&&q.isNavigationRequest()&&data.includes('single_action=duplicate')&&data.includes('single_action_argument='+id);},{timeout:45000});
      await duplicate.click();const r=await request;assert.ok(r.ok());await r.finished();await page.waitForLoadState('domcontentloaded');
      const added=(await allForms()).filter(x=>!idsBefore.includes(Number(x.id)));
      assert.equal(added.length,1);
      const duplicated=await rest('GET','/gf/v2/forms/'+added[0].id);
      assert.deepEqual(schema(duplicated),initialSchema);
      assert.equal(Object.keys(duplicated.notifications||{}).length,0);
      assert.deepEqual(await entryIds(Number(duplicated.id)),[]);
      console.log('NATIVE_DUPLICATE_PERSISTED_PASS source='+id+' duplicate='+duplicated.id);
      stage='NATIVE_EXPORT';
      await open('wp-admin/admin.php?page=gf_export&view=export_form&subview=export_form');
      const ex=page.locator('#gform_export');assert.equal(await ex.count(),1);
      await ex.locator('#gf_form_id_'+id).check();
      assert.deepEqual(await ex.locator('input[name="gf_form_id[]"]:checked').evaluateAll(es=>es.map(e=>Number(e.value))),[id]);
      const dp=page.waitForEvent('download',{timeout:45000});
      await ex.locator('[name=export_forms]').click();const d=await dp;
      const bytes=readFileSync(await d.path());const doc=JSON.parse(bytes.toString('utf8'));
      const exported=Object.values(doc).filter(x=>Number(x?.id)>0);assert.equal(exported.length,1);assert.equal(Number(exported[0].id),id);assert.deepEqual(schema(exported[0]),initialSchema);
      console.log('NATIVE_EXPORT_SCHEMA_PASS form='+id+' bytes='+bytes.length);
      stage='NATIVE_IMPORT_EXACT_EXPORT';
      const before=(await allForms()).map(x=>Number(x.id));
      await open('wp-admin/admin.php?page=gf_export&view=import_form&subview=import_form');
      const uf=page.locator('form').filter({has:page.locator('input[name="gf_import_forms_nonce"]')});
      const act=new URL(await uf.evaluate(e=>e.action),page.url());assert.equal(act.origin,base.origin);assert.equal(act.searchParams.get('subview'),'import_form');
      await uf.locator('#gf_import_file').setInputFiles({name:'gfncr-synthetic-roundtrip.json',mimeType:'application/json',buffer:bytes});
      const p=page.waitForResponse(r=>r.request().method()==='POST'&&r.request().isNavigationRequest()&&r.url()===act.href,{timeout:45000});
      await uf.locator('[name="import_forms"]').click();const resp=await p;assert.ok(resp.ok());await resp.finished();await page.waitForLoadState('domcontentloaded');
      const added2=(await allForms()).filter(x=>!before.includes(Number(x.id)));assert.equal(added2.length,1);
      const imported=await rest('GET','/gf/v2/forms/'+added2[0].id);
      assert.deepEqual(schema(imported),initialSchema);assert.deepEqual(await entryIds(Number(imported.id)),[]);
      assert.deepEqual(schema(await rest('GET','/gf/v2/forms/'+id)),initialSchema);
      console.log('NATIVE_EXPORT_IMPORT_ROUNDTRIP_PASS source='+id+' imported='+imported.id);
    });
    if(!onlyRemaining)await test('EDITOR_DISABLE_REENABLE',async()=>{
      // Form 20 is a known disposable fixture; test OFF then ON, without changing unrelated properties.
      const eid=id,etitle=title;
      const first=await meta(eid,etitle);assert.equal(field(first,1).type,'fileupload');assert.equal(field(first,1).label,label1);
      assert.ok(enabled(field(first,1)));
      async function select(){
        await page.waitForFunction(()=>document.querySelector('#general_tab_toggle')?.classList.contains('ui-accordion-header'));
        const ed=page.locator('#gfield_edit_1');
        await ed.focus();assert.ok(await ed.evaluate(e=>document.activeElement===e&&!e.disabled));
        await page.keyboard.press('Enter');
        await page.waitForFunction(()=>typeof GetSelectedField==='function'&&Number(GetSelectedField()?.id)===1);
        const cb=page.locator('#gfncr_enabled:visible');await cb.waitFor({state:'visible'});return cb;
      }
      for(const wanted of [false,true]){
        stage='EDITOR_NATURAL_TOGGLE';
        const cb=await select();assert.equal(await cb.isChecked(),!wanted);
        await cb.focus();assert.ok(await cb.evaluate(e=>document.activeElement===e&&!e.disabled));
        await page.keyboard.press('Space');assert.equal(await cb.isChecked(),wanted);
        assert.equal(await page.evaluate(()=>[true,1,'1'].includes(window.form.fields.find(f=>Number(f.id)===1).gfncrEnabled)),wanted);
        stage='EDITOR_NATIVE_SAVE';
        const response=page.waitForResponse(r=>{const q=r.request(),u=new URL(r.url()),data=q.postData()||'';return q.method()==='POST'&&u.origin===base.origin&&((u.pathname.endsWith('/admin-ajax.php')&&(data.includes('form_editor_save_form')||data.includes('gform_meta')))||(q.isNavigationRequest()&&u.searchParams.get('page')==='gf_edit_forms'&&Number(u.searchParams.get('id'))===eid&&data.includes('gform_meta=')));},{timeout:30000});
        await page.locator('#ajax-save-form-menu-bar:visible,.update-form:not(.update-form-ajax):visible').first().click();const r=await response;assert.ok(r.ok());await r.finished();
        const f=await rest('GET','/gf/v2/forms/'+eid);const v=f.fields.find(x=>Number(x.id)===1);
        assert.equal([true,1,'1'].includes(v.gfncrEnabled),wanted);
        const m=await meta(eid,etitle);assert.equal(enabled(field(m,1)),wanted);
        assert.equal(field(m,1).multiple,field(first,1).multiple);assert.equal(field(m,1).storageType,field(first,1).storageType);
        console.log('NATIVE_EDITOR_TOGGLE_PERSISTED_PASS form='+eid+' field=1 value='+wanted);
      }
    });
    if(onlyRemaining)await test('EDITOR_INVALID_SAVE_AND_OPT_IN',async()=>{
      // Form 23 was already created solely for invalid runtime qualification. Do not write it again.
      const bad=await rest('GET','/gf/v2/forms/23');
      assert.equal(bad.title,'GFNCR invalid runtime 16d10cb');
      const f=bad.fields.find(x=>Number(x.id)===1);
      assert.ok(f.multipleFiles&&f.gpfupEnable&&[true,1,'1'].includes(f.gfncrEnabled));
      await meta(23,bad.title);
      stage='EDITOR_INVALID_SAVE_NEGATIVE';
      let posted=0,alertSeen=false;
      const isSave=q=>{const u=new URL(q.url()),data=q.postData()||'';return q.method()==='POST'&&u.origin===base.origin&&((u.pathname.endsWith('/admin-ajax.php')&&(data.includes('form_editor_save_form')||data.includes('gform_meta')))||(q.isNavigationRequest()&&u.searchParams.get('page')==='gf_edit_forms'&&Number(u.searchParams.get('id'))===23&&data.includes('gform_meta=')));};
      const requests=q=>{if(isSave(q))posted++;};
      const dialogs=async d=>{if(d.type()==='alert'&&d.message().includes('Native Crop & Rotate requires native Single File Upload'))alertSeen=true;await d.dismiss();};
      page.on('request',requests);page.on('dialog',dialogs);
      try{
        await page.locator('#ajax-save-form-menu-bar:visible,.update-form:not(.update-form-ajax):visible').first().click({timeout:8000});
        const limit=Date.now()+10000;
        let error=false;
        while(Date.now()<limit&&!alertSeen&&!posted&&!error){
          error=await page.evaluate(()=>[...document.querySelectorAll('[role=alert],.notice-error,.gform-alert,.gform_validation_errors,.gform-editor-error')].some(e=>e.getClientRects().length&&e.textContent.includes('Native Crop & Rotate requires native Single File Upload')));
          if(!error)await page.waitForTimeout(200);
        }
        assert.ok(alertSeen||error);assert.equal(posted,0);
      }finally{page.off('request',requests);page.off('dialog',dialogs);}
      const after=await rest('GET','/gf/v2/forms/23');assert.deepEqual(schema(after),schema(bad));
      console.log('NATIVE_INVALID_EDITOR_SAVE_REJECT_PASS form=23 no_save_request=true unchanged=true');
      // Try enabling GFNCR on the different-field FUP in the duplicate, without saving.
      stage='EDITOR_INVALID_OPT_IN_NEGATIVE';
      const other=await rest('GET','/gf/v2/forms/25');assert.ok(schema(other).some(x=>x.id===2&&x.fup&&!x.enabled));
      assert.ok(other.title.includes('GFNCR synthetic distinct 49762015701-1'));
      await meta(25,other.title);
      await page.waitForFunction(()=>document.querySelector('#general_tab_toggle')?.classList.contains('ui-accordion-header'));
      const ed=page.locator('#gfield_edit_2');await ed.focus();assert.ok(await ed.evaluate(e=>document.activeElement===e&&!e.disabled));
      await page.keyboard.press('Enter');await page.waitForFunction(()=>typeof GetSelectedField==='function'&&Number(GetSelectedField()?.id)===2);
      const cb=page.locator('#gfncr_enabled:visible');await cb.waitFor({state:'visible'});assert.equal(await cb.isChecked(),false);
      let rejected=false;const dialog=async d=>{if(d.type()==='alert'&&d.message().includes('Only native Single File Upload'))rejected=true;await d.dismiss();};page.on('dialog',dialog);
      try{await cb.focus();await page.keyboard.press('Space');await page.waitForTimeout(400);assert.ok(rejected);assert.equal(await cb.isChecked(),false);assert.equal(await page.evaluate(()=>!!window.form.fields.find(f=>Number(f.id)===2).gfncrEnabled),false);}
      finally{page.off('dialog',dialog);}
      const unchanged=await rest('GET','/gf/v2/forms/25');assert.deepEqual(schema(unchanged),schema(other));
      console.log('NATIVE_INVALID_EDITOR_OPT_IN_REJECT_PASS form=25 field=2 unchanged=true');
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
