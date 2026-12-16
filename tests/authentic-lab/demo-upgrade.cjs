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
    // Never replace a different or already upgraded installation.
    assert.equal(version[0],'3.1.3','this acceptance run targets the observed host baseline');
    assert.ok(process.env.GFNCR_DEMO_PRODUCT_ZIP&&process.env.GFNCR_DEMO_OLD_JS&&process.env.GFNCR_DEMO_PRODUCT_JS);
    const plugin='gf-native-crop-rotate/gf-native-crop-rotate.php';
    const selector='tr[data-plugin="'+plugin+'"]';
    const asset='wp-content/plugins/gf-native-crop-rotate/assets/js/handoff.js';
    async function installedVersion(want,jsPath) {
      await open('wp-admin/plugins.php');
      const row=page.locator(selector+'.active');
      assert.equal(await row.count(),1);
      const info=await row.locator('.plugin-version-author-uri').innerText();
      assert.ok(info.includes(want),'installed version mismatch; do not overwrite');
      const r=await context.request.get(url(asset+'?gfncr-verification='+encodeURIComponent(want)),{maxRedirects:0});
      assert.ok(r.ok());assert.equal(hash(await r.body()),hash(readFileSync(jsPath)));
    }
    stage='PRE_UPGRADE_IDENTITY';
    await installedVersion('0.1.0-dev',process.env.GFNCR_DEMO_OLD_JS);
    console.log('PRE_UPGRADE_IDENTITY_PASS old_version=0.1.0-dev served_js_sha='+hash(readFileSync(process.env.GFNCR_DEMO_OLD_JS)));
    const installed=await page.locator('tr[data-plugin].active').evaluateAll(rows=>rows.map(r=>({name:r.getAttribute('data-plugin')||'',label:r.querySelector('.plugin-title strong')?.textContent||'',info:r.querySelector('.plugin-version-author-uri')?.textContent||''})));
    for(const [name,re] of [['FileUploadPro',/file.upload.pro|gp-file-upload-pro/i],['PersianGravity',/persiangravity|persian.gravity/i],['GravityFlow',/gravityflow|gravity.flow/i],['GFBRC',/bulk.rename.counter/i]]){
      const found=installed.find(r=>re.test(r.name+' '+r.label));
      const v=found?.info.match(/\b\d+\.\d+(?:\.\d+){0,3}\b/);
      console.log('COEXISTENCE_HOST '+name+' active='+!!found+' version='+(v?.[0]||'NOT_OBSERVED'));
    }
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



    const tag=String(process.env.GITHUB_RUN_ID)+'-'+String(process.env.GITHUB_RUN_ATTEMPT);
    assert.ok(/^\d+-\d+$/.test(tag));
    const title='GFNCR pre-upgrade legacy '+tag;
    const label1='GFNCR edited image', label2='GFNCR FUP image', label4='GFNCR untouched image';
    const original=readFileSync(process.env.GFNCR_DEMO_SYNTHETIC_PNG);
    const different=readFileSync(process.env.GFNCR_DEMO_ALTERNATE_PNG);
    assert.notEqual(hash(original),hash(different));
    const image=(id,label,enabled,more={})=>({id,type:'fileupload',label,isRequired:false,multipleFiles:false,allowedExtensions:'png,jpg,jpeg',gfncrEnabled:enabled,...more});
    const fields=[image(1,label1,false,{isRequired:true}),image(2,label2,false,{multipleFiles:true,maxFiles:1,storageType:'json',gpfupEnable:true,gpfupEnableCrop:false}),{id:3,type:'text',label:'GFNCR synthetic receipt key',isRequired:true},image(4,label4,false)];
    const allForms=async()=>Object.values(await rest('GET','/gf/v2/forms')).filter(x=>Number(x?.id)>0);
    const schema=(f)=>f.fields.filter(x=>x.type!=='submit').map(x=>({id:Number(x.id),type:x.type,label:x.label,enabled:[true,1,'1'].includes(x.gfncrEnabled),multiple:!!x.multipleFiles,fup:!!x.gpfupEnable,storage:x.storageType||'',required:!!x.isRequired})).sort((a,b)=>a.id-b.id);

    let id=null,publicUrl=null,initialSchema=null;
    stage='LEGACY_FIXTURE_NEW';
    assert.equal((await allForms()).filter(x=>x.title===title).length,0,'ambiguous existing fixture: inspect before retry');
    const created=await rest('POST','/gf/v2/forms',{title,description:'Synthetic disposable pre-upgrade qualification only',fields,button:{type:'text',text:'Submit synthetic image'},notifications:[],confirmations:[{id:'gfncr-confirmation',name:'Default Confirmation',isDefault:true,type:'message',message:'GFNCR synthetic receipt'}]});
    id=Number(created.id);assert.ok(Number.isSafeInteger(id)&&id>0);
    const initial=await rest('GET','/gf/v2/forms/'+id);
    assert.equal(initial.title,title);assert.equal(Number(initial.id),id);
    initialSchema=schema(initial);
    assert.deepEqual(initialSchema.map(x=>[x.id,x.type,x.label,x.enabled,x.multiple,x.fup,x.required]),fields.map(x=>[x.id,x.type,x.label,!!x.gfncrEnabled,!!x.multipleFiles,!!x.gpfupEnable,!!x.isRequired]));
    assert.equal(Object.keys(initial.notifications||{}).length,0);
    assert.deepEqual(await entryIds(id),[]);
    publicUrl=await publicPage('gfncr-legacy-'+tag,title,id);
    console.log('LEGACY_FIXTURE_CREATED form='+id);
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

    stage='LEGACY_NATIVE_SUBMISSION';
    const legacyKey='GFNCR-legacy-'+tag;
    const legacyExpected={'1':{sha:hash(original),size:original.length},'2':{sha:hash(different),size:different.length}};
    const anon=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    await anon.route('**/*',r=>{try{return new URL(r.request().url()).origin===base.origin?r.continue():r.abort()}catch{return r.abort()}});
    try{
      const v=await anon.newPage();v.setDefaultTimeout(15000);
      assert.ok((await v.goto(publicUrl,{waitUntil:'domcontentloaded',timeout:30000}))?.ok());
      const form=v.locator('#gform_'+id);await form.waitFor({state:'visible'});
      assert.equal(await form.locator('.gfncr-editor').count(),0);
      assert.equal(await v.locator('script[src*="/gf-native-crop-rotate/assets/js/handoff.js"]').count(),0);
      await form.locator('#input_'+id+'_1').setInputFiles({name:'legacy-native.png',mimeType:'image/png',buffer:original});
      const fup=form.locator('#field_'+id+'_2');
      await fup.locator('.gpfup').waitFor({state:'visible'});
      const chooser=v.waitForEvent('filechooser',{timeout:10000});
      await fup.locator('.gpfup__select-files').click();
      await (await chooser).setFiles({name:'legacy-fup.png',mimeType:'image/png',buffer:different});
      await v.waitForFunction(({id})=>{const el=document.querySelector('#gform_'+id+' input[name="gform_uploaded_files"]');if(!el)return false;try{return JSON.parse(el.value).input_2?.some(x=>x.uploaded_filename==='legacy-fup.png'&&!!x.temp_filename)}catch{return false;}},{id},{timeout:30000});
      await form.locator('#input_'+id+'_3').fill(legacyKey);
      await form.locator('#gform_submit_button_'+id).click();
      await v.locator('#gform_confirmation_message_'+id).waitFor({state:'visible',timeout:45000});
    }finally{await anon.close();}
    const legacy=await readback(legacyKey,legacyExpected);
    // Compare exact exposed saved field values, not just file sizes. Do not log URLs or personal data.
    function values(e){return JSON.stringify([Number(e.id),Number(e.form_id),e['1'],e['2'],e['3'],e['4']]);}
    const beforeValues=values(legacy),beforeSchema=JSON.stringify(initialSchema);
    console.log('LEGACY_BEFORE form='+id+' entry='+legacy.id+' value_sha='+hash(beforeValues)+' schema_sha='+hash(beforeSchema)+' file1_sha='+legacyExpected['1'].sha+' file2_sha='+legacyExpected['2'].sha);
    // Only now is the pre-upgrade evidence retained. Perform WordPress's native ZIP update.
    stage='NATIVE_UPGRADE_UPLOAD';
    await installedVersion('0.1.0-dev',process.env.GFNCR_DEMO_OLD_JS);
    await open('wp-admin/plugin-install.php?tab=upload');
    const packagePath=process.env.GFNCR_DEMO_PRODUCT_ZIP;
    const packageHash=hash(readFileSync(packagePath));
    console.log('UPGRADE_EXACT_PACKAGE_SHA256='+packageHash);
    await page.locator('input[type="file"][name="pluginzip"]').setInputFiles(packagePath);
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:45000}),page.locator('#install-plugin-submit').click()]);
    sameOrigin();
    stage='NATIVE_UPGRADE_COMPARE';
    const compare=page.locator('.update-from-upload-comparison');
    await compare.waitFor({state:'visible'});
    const comparison=await compare.innerText();
    assert.ok(comparison.includes('GF Native Crop & Rotate')&&comparison.includes('0.1.0-dev')&&comparison.includes('0.1.1-dev'));
    const replace=page.locator('a.update-from-upload-overwrite');
    assert.equal(await replace.count(),1);
    const href=new URL(await replace.getAttribute('href'),page.url());
    assert.equal(href.origin,base.origin);assert.equal(href.searchParams.get('overwrite'),'update-plugin');assert.ok(href.searchParams.has('_wpnonce'));
    stage='NATIVE_UPGRADE_REPLACE';
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:45000}),replace.click()]);
    sameOrigin();
    await open('wp-admin/plugins.php');
    const row=page.locator(selector);
    assert.equal(await row.count(),1);assert.ok((await row.locator('.plugin-version-author-uri').innerText()).includes('0.1.1-dev'));
    if(!await row.evaluate(el=>el.classList.contains('active'))){
      const activate=row.locator('a[href*="action=activate"]');
      const a=new URL(await activate.getAttribute('href'),page.url());assert.equal(a.origin,base.origin);assert.equal(a.searchParams.get('plugin'),plugin);
      await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:45000}),activate.click()]);
    }
    stage='POST_UPGRADE_IDENTITY';
    await installedVersion('0.1.1-dev',process.env.GFNCR_DEMO_PRODUCT_JS);
    console.log('NATIVE_ZIP_UPGRADE_PASS active=true version=0.1.1-dev package_sha='+packageHash+' served_js_sha='+hash(readFileSync(process.env.GFNCR_DEMO_PRODUCT_JS)));
    // Read-only native Plugin Editor, where available; never submit an edit.
    const expectedPhp=readFileSync(process.env.GFNCR_DEMO_PRODUCT_PHP,'utf8');
    const editorUrl=url('wp-admin/plugin-editor.php?file='+encodeURIComponent(plugin)+'&plugin='+encodeURIComponent(plugin));
    const editorResponse=await page.goto(editorUrl,{waitUntil:'domcontentloaded',timeout:25000});sameOrigin();
    const textarea=page.locator('textarea#newcontent');
    if(editorResponse?.ok()&&await textarea.count()===1){
      const actual=await textarea.inputValue();
      assert.equal(actual,expectedPhp,'native PHP readback mismatch');
      console.log('INSTALLED_PHP_READBACK_PASS sha='+hash(actual));
    }else console.log('INSTALLED_PHP_READBACK_NOT_AVAILABLE native_upgrade_and_runtime_identity_retained=true');
    const mo=await context.request.get(url('wp-content/plugins/gf-native-crop-rotate/languages/gf-native-crop-rotate-fa_IR.mo'),{maxRedirects:0});
    if(mo.ok()){
      assert.equal(hash(await mo.body()),hash(readFileSync(process.env.GFNCR_DEMO_PRODUCT_MO)));
      console.log('INSTALLED_MO_READBACK_PASS sha='+hash(readFileSync(process.env.GFNCR_DEMO_PRODUCT_MO)));
    }else console.log('INSTALLED_MO_DIRECT_READBACK_NOT_AVAILABLE');
    nonce=null;
    stage='LEGACY_AFTER_UPGRADE';
    assert.equal(values(await readback(legacyKey,legacyExpected)),beforeValues);
    assert.equal(JSON.stringify(schema(await rest('GET','/gf/v2/forms/'+id))),beforeSchema);
    console.log('LEGACY_AFTER_UPGRADE_PASS entry='+legacy.id+' value_sha='+hash(beforeValues)+' schema_sha='+hash(beforeSchema));
    // Enable only the legacy native single-file field through the ordinary editor.
    stage='EDITOR_NATURAL_ENABLE_AFTER_UPGRADE';
    await meta(id,title);
    await page.waitForFunction(()=>document.querySelector('#general_tab_toggle')?.classList.contains('ui-accordion-header'));
    const ed=page.locator('#gfield_edit_1');
    await ed.focus();assert.ok(await ed.evaluate(e=>document.activeElement===e&&!e.disabled));
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>typeof GetSelectedField==='function'&&Number(GetSelectedField()?.id)===1);
    const cb=page.locator('#gfncr_enabled:visible');await cb.waitFor({state:'visible'});assert.equal(await cb.isChecked(),false);
    await cb.focus();await page.keyboard.press('Space');assert.equal(await cb.isChecked(),true);
    assert.ok(await page.evaluate(()=>[true,1,'1'].includes(window.form.fields.find(f=>Number(f.id)===1).gfncrEnabled)));
    const response=page.waitForResponse(r=>{const q=r.request(),u=new URL(q.url()),data=q.postData()||'';return q.method()==='POST'&&u.origin===base.origin&&((u.pathname.endsWith('/admin-ajax.php')&&(data.includes('form_editor_save_form')||data.includes('gform_meta')))||(q.isNavigationRequest()&&u.searchParams.get('page')==='gf_edit_forms'&&Number(u.searchParams.get('id'))===id&&data.includes('gform_meta=')));},{timeout:30000});
    await page.locator('#ajax-save-form-menu-bar:visible,.update-form:not(.update-form-ajax):visible').first().click();const saved=await response;assert.ok(saved.ok());await saved.finished();
    initialSchema=JSON.parse(beforeSchema).map(x=>x.id===1?{...x,enabled:true}:x);
    assert.deepEqual(schema(await rest('GET','/gf/v2/forms/'+id)),initialSchema);
    assert.ok([true,1,'1'].includes(field(await meta(id,title),1).enabled));
    assert.equal(values(await readback(legacyKey,legacyExpected)),beforeValues);
    console.log('LEGACY_AFTER_ENABLE_PASS entry='+legacy.id+' value_sha='+hash(beforeValues)+' only_opt_in_changed=true');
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
        const assetVersion=await v.locator('script[src*="/gf-native-crop-rotate/assets/js/handoff.js"]').first().getAttribute('src');
        assert.equal(new URL(assetVersion,v.url()).searchParams.get('ver'),'0.1.1-dev','server enqueue version mismatch');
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

    await exercise(chromium,'chromium',true);
    await exercise(firefox,'firefox',false);
    await exercise(webkit,'webkit',false);
    stage='FINAL_LEGACY_PRESERVATION';
    assert.equal(values(await readback(legacyKey,legacyExpected)),beforeValues);
    assert.deepEqual(schema(await rest('GET','/gf/v2/forms/'+id)),initialSchema);
    console.log('FINAL_LEGACY_PRESERVATION_PASS form='+id+' entry='+legacy.id+' value_sha='+hash(beforeValues));
    console.log('QUALIFICATION_UPGRADE_PASS');
  }catch{throw Error('REMOTE_HOST_PREFLIGHT_FAILED stage='+stage);}
  finally{await browser.close();}
}
main().catch(error=>{
  const safe=/^(MISSING_DEMO_CONFIGURATION|INVALID_DEMO_BASE_URL|REMOTE_HOST_PREFLIGHT_FAILED stage=[A-Z_]+)$/.test(error.message)?error.message:'REMOTE_HOST_PREFLIGHT_FAILED setup';
  console.error(safe);process.exitCode=1;
});
