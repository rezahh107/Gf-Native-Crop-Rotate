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

    await test('REST_NATIVE_FILE_SHAPES',async()=>{
      const f=await rest('GET','/gf/v2/forms/22'),e=await rest('GET','/gf/v2/entries/2227');
      assert.equal(Number(e.id),2227);assert.equal(Number(e.form_id),22);
      assert.equal(Number(f.id),22);
      const mf=f.fields.find(x=>Number(x.id)===2);assert.ok(mf.multipleFiles);
      assert.equal(typeof e['1'],'string');assert.equal(typeof e['4'],'string');
      assert.ok(Array.isArray(e['2'])&&e['2'].length===1);
      const cases=[[e['1'],'8a9535d7e235c0899e19561c92b756200a8e995f24f0d1bde4cc906d5c00d19e'],[e['2'][0],'9a5dfe80174455e84132501a2b889440e0f67cb28434043b8fbd1945d7693e87'],[e['4'],'9a5dfe80174455e84132501a2b889440e0f67cb28434043b8fbd1945d7693e87']];
      for(const [v,sha] of cases){const u=new URL(v);assert.equal(u.origin,base.origin);const r=await context.request.get(u.href,{maxRedirects:0});assert.ok(r.ok());assert.equal(hash(await r.body()),sha);}
      console.log('NATIVE_REST_FILE_SHAPES_PASS entry=2227 single_urls=2 multi_array=1 storage_type='+(['json','JSON',''].includes(mf.storageType)?mf.storageType:'OTHER')+' bytes_verified=3 raw_database=NOT_PROVEN');
    });
    await test('CONFLICT_API_RUNTIME',async()=>{
      const title='GFNCR invalid runtime 16d10cb',lab='GFNCR invalid native settings';
      const collection=await rest('GET','/gf/v2/forms');
      const matches=Object.values(collection).filter(v=>v?.title===title);
      assert.ok(matches.length<=1);
      let id;
      if(matches.length)id=Number(matches[0].id);
      else{
        const f=await rest('POST','/gf/v2/forms',{title,description:'Synthetic only',fields:[{id:1,type:'fileupload',label:lab, isRequired:false,multipleFiles:true,maxFiles:1,storageType:'json',allowedExtensions:'png',gfncrEnabled:true,gpfupEnable:true},{id:2,type:'text',label:'Synthetic control',isRequired:true}],button:{type:'text',text:'Submit synthetic control'},notifications:[],confirmations:[{id:'gfncr-confirmation',name:'Default Confirmation',isDefault:true,type:'message',message:'GFNCR synthetic receipt'}]});
        id=Number(f.id);
      }
      assert.ok(Number.isSafeInteger(id)&&id>22);
      const f=await rest('GET','/gf/v2/forms/'+id);
      assert.equal(f.title,title);assert.equal(Number(f.id),id);
      const v=f.fields.find(x=>Number(x.id)===1);
      assert.equal(v.label,lab);assert.ok(v.multipleFiles&&v.gpfupEnable&&enabled(v));
      assert.ok(Object.values(f.notifications||{}).every(n=>n.isActive===false)); // no notifications for fixture
      const pub=await publicPage('gfncr-invalid-runtime-16d10cb','GFNCR synthetic invalid runtime 16d10cb',id);
      assert.deepEqual(await entryIds(id),[]);
      const anon=await browser.newContext({serviceWorkers:'block'});await anon.route('**/*',r=>{try{return new URL(r.request().url()).origin===base.origin?r.continue():r.abort()}catch{return r.abort()}});
      try{
        const page=await anon.newPage();stage='CONFLICT_PUBLIC_RENDER';
        const nav=await page.goto(pub,{waitUntil:'domcontentloaded',timeout:30000});assert.ok(nav?.ok());
        const form=page.locator('#gform_'+id);await form.waitFor({state:'visible'});
        assert.equal(await form.locator('.gfncr-editor').count(),0);
        await form.locator('#field_'+id+'_1 [role=alert]').waitFor({state:'visible'});
        assert.equal(await page.locator('script[src*="/gf-native-crop-rotate/assets/js/handoff.js"]').count(),0);
        stage='CONFLICT_PUBLIC_REJECT';
        await form.locator('#input_'+id+'_2').fill('Synthetic control');
        await page.locator('#gform_submit_button_'+id).click();
        await form.locator('#field_'+id+'_1 .gfield_validation_message').waitFor({state:'visible',timeout:40000});
        assert.deepEqual(await entryIds(id),[]);
        console.log('NATIVE_API_CONFLICT_RUNTIME_PASS form='+id+' no_entry=true no_editor=true no_asset=true');
      }finally{await anon.close();}
    });
    await test('NATURAL_EDITOR_DIAGNOSIS',async()=>{
      stage='EDITOR_NATURAL_IDENTITY';
      const m=await meta(20,'GFNCR qualification 49746861071-1');
      assert.equal(field(m,1).type,'fileupload');assert.equal(field(m,1).label,label);
      const snapshot=()=>page.evaluate(()=>{
        const safe=s=>String(s||'').replace(/[^a-zA-Z0-9 _-]/g,'').slice(0,120);
        const info=e=>e?{tag:e.tagName,id:safe(e.id),class:safe(typeof e.className==='string'?e.className:''),pointer:getComputedStyle(e).pointerEvents,inert:!!e.inert,disabled:!!e.disabled,ariaDisabled:e.getAttribute('aria-disabled')==='true'}:null;
        const diag=selector=>{const e=document.querySelector(selector);if(!e)return null;const p=e.getBoundingClientRect(),hit=document.elementFromPoint(p.x+p.width/2,p.y+p.height/2);const chain=[];for(let x=e;x&&chain.length<9;x=x.parentElement)chain.push(info(x));return {visible:!!e.getClientRects().length,focused:document.activeElement===e,hit:info(hit),chain};};
        const visible=e=>!!e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
        const modal=[...document.querySelectorAll('[aria-modal="true"],.gform-locking-dialog,.gform-editor-lock,.gform-locking-modal')].filter(visible).map(info);
        return {edit:diag('#gfield_edit_1'),checkbox:diag('#gfncr_enabled'),general:diag('#general_tab_toggle'),modal,selected:typeof GetSelectedField==='function'?Number(GetSelectedField()?.id)||0:0};
      });
      let before=await snapshot();console.log('EDITOR_NATIVE_DIAG '+JSON.stringify(before));
      assert.equal(before.modal.length,0);
      assert.ok(before.edit&&!before.edit.chain.some(x=>x.inert||x.disabled||x.ariaDisabled));
      // Do not bypass actual disabled/covered controls. Natural browser interaction only.
      const edit=page.locator('#gfield_edit_1');
      stage='EDITOR_NATURAL_POINTER';
      if(before.edit.chain[0].pointer!=='none'&&before.edit.hit?.id==='gfield_edit_1')await edit.click({timeout:5000});
      else{
        console.log('EDITOR_POINTER_BLOCKED_NATIVE_BUTTON');
        throw Error('NATIVE_EDITOR_POINTER_BLOCKED');
      }
      await page.waitForTimeout(500);
      before=await snapshot();console.log('EDITOR_NATIVE_AFTER_SELECT '+JSON.stringify(before));
      const cb=page.locator('#gfncr_enabled:visible');assert.equal(before.selected,1);assert.equal(before.modal.length,0);
      assert.ok(before.checkbox?.visible&&!before.checkbox.chain.some(x=>x.inert||x.disabled||x.ariaDisabled||x.pointer==='none'));
      assert.equal(await cb.isChecked(),enabled(field(m,1)));
      const wanted=!enabled(field(m,1));stage='EDITOR_NATURAL_CHECKBOX';
      await cb.setChecked(wanted,{timeout:5000});
      assert.equal(await page.evaluate(()=>[true,1,'1'].includes(window.form.fields.find(f=>Number(f.id)===1).gfncrEnabled)),wanted);
      stage='EDITOR_NATURAL_SAVE';
      const response=page.waitForResponse(r=>{const q=r.request(),u=new URL(r.url()),data=q.postData()||'';return q.method()==='POST'&&u.origin===base.origin&&((u.pathname.endsWith('/admin-ajax.php')&&(data.includes('form_editor_save_form')||data.includes('gform_meta')))||(q.isNavigationRequest()&&u.searchParams.get('page')==='gf_edit_forms'&&Number(u.searchParams.get('id'))===20&&data.includes('gform_meta=')));},{timeout:25000});
      await page.locator('#ajax-save-form-menu-bar:visible,.update-form:not(.update-form-ajax):visible').first().click({timeout:5000});const r=await response;assert.ok(r.ok());await r.finished();
      const f=await rest('GET','/gf/v2/forms/20');assert.equal(enabled(field(f,1)),wanted);
      console.log('NATIVE_EDITOR_NATURAL_SAVE_PASS value='+wanted);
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
