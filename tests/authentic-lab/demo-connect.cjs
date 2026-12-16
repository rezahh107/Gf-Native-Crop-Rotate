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
    // Native editor route: use actual keyboard activation as a complementary human path.
    // Diagnostic direct FieldClick is distinguished from natural selection.
    let naturalEditor=false;
    await test('EDITOR_OPT_IN_RECOVERY',async()=>{
      stage='EDITOR_IDENTITY';
      const m=await meta(20,'GFNCR qualification 49746861071-1');
      assert.equal(field(m,1).type,'fileupload');assert.equal(field(m,1).label,label);
      assert.ok(m.fields.every(f=>f.id===1&&f.type==='fileupload'||f.type==='submit'));
      const cb=page.locator('#gfncr_enabled:visible');
      const edit=page.locator('#gfield_edit_1');
      const state=async()=>page.evaluate(()=>{
        const e=document.querySelector('#gfield_edit_1'),f=document.querySelector('#field_1'),c=document.querySelector('#gfncr_enabled');
        const rect=e?.getBoundingClientRect(),hit=rect&&document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
        return {edit_present:!!e,edit_visible:!!e?.getClientRects().length,edit_pointer:e?getComputedStyle(e).pointerEvents:null,edit_opacity:e?getComputedStyle(e).opacity:null,edit_hit:!!hit&&!!e?.contains(hit),hit_field:!!hit&&!!f?.contains(hit),edit_focused:document.activeElement===e,selected:typeof GetSelectedField==='function'?Number(GetSelectedField()?.id)||0:0,checkbox_visible:!!c?.getClientRects().length,registered:typeof fieldSettings!=='undefined'&&String(fieldSettings.fileupload).includes('.gfncr_setting')};
      });
      async function select(){
        stage='EDITOR_KEYBOARD_SELECT';
        const before=await state();console.log('EDITOR_SELECTION_BEFORE '+JSON.stringify(before));assert.ok(before.registered);
        if(before.selected===1&&before.checkbox_visible)return true;
        await edit.focus({timeout:5000});
        const focused=await state();console.log('EDITOR_FOCUS '+JSON.stringify(focused));
        if(focused.edit_focused){await page.keyboard.press('Enter');await page.waitForTimeout(600);}
        let now=await state();console.log('EDITOR_AFTER_KEYBOARD '+JSON.stringify(now));
        if(now.selected===1&&now.checkbox_visible)return true;
        stage='EDITOR_NATIVE_SELECTION_DIAGNOSTIC';
        // Same actual host function, without changing settings/DOM. Not natural selection proof.
        await page.evaluate(()=>{const f=document.querySelector('#field_1');if(f&&typeof FieldClick==='function')FieldClick(f);});
        now=await state();console.log('EDITOR_AFTER_NATIVE_FUNCTION '+JSON.stringify(now));assert.equal(now.selected,1);
        if(!now.checkbox_visible){
          const general=page.locator('#general_tab_toggle:visible');
          if(await general.count()===1)await general.click({timeout:5000});
        }
        await cb.waitFor({state:'visible',timeout:8000});return false;
      }
      naturalEditor=await select();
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
      for(const wanted of enabled(field(m,1))?[false,true]:[true,false,true]){
        stage='EDITOR_TOGGLE_NATIVE';
        await cb.setChecked(wanted);
        assert.equal(await page.evaluate(()=>[true,1,'1'].includes(window.form.fields.find(f=>Number(f.id)===1).gfncrEnabled)),wanted);
        await save();
        stage='EDITOR_PERSISTED_READBACK';
        const after=await meta(20,'GFNCR qualification 49746861071-1');
        assert.equal(enabled(field(after,1)),wanted);assert.equal(field(after,1).storageType,field(m,1).storageType);assert.equal(field(after,1).multiple,field(m,1).multiple);
        naturalEditor=(await select())&&naturalEditor;
        assert.equal(await cb.isChecked(),wanted);
        console.log('NATIVE_EDITOR_SETTING_PERSISTED value='+wanted+' natural_selection='+naturalEditor);
      }
      assert.ok(naturalEditor,'Native function diagnostic does not establish natural selection');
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
    async function importFixture(title,fields){
      const list='wp-admin/admin.php?page=gf_edit_forms&s='+encodeURIComponent(title);
      async function lookup(){await open(list);return page.locator('#form_list_form strong a[href*="page=gf_edit_forms"][href*="id="]').filter({hasText:new RegExp('^'+title+'$')});}
      stage='FIXTURE_LOOKUP';
      let link=await lookup();assert.ok(await link.count()<=1);
      if(!await link.count()){
        stage='FIXTURE_NATIVE_IMPORT';await open('wp-admin/admin.php?page=gf_export&view=import_form&subview=import_form');
        const uf=page.locator('form').filter({has:page.locator('input[name="gf_import_forms_nonce"]')});assert.equal(await uf.count(),1);
        const act=new URL(await uf.evaluate(e=>e.action),page.url());assert.equal(act.origin,base.origin);assert.equal(act.searchParams.get('subview'),'import_form');
        const fixture={0:{title,description:'Synthetic disposable qualification only',labelPlacement:'top_label',descriptionPlacement:'below',validationPlacement:'below',button:{type:'text',text:'Submit synthetic fixture'},fields,notifications:[],confirmations:[{id:'gfncr-confirmation',name:'Default Confirmation',isDefault:true,type:'message',message:'GFNCR synthetic receipt'}]},version:version[0]};
        await uf.locator('#gf_import_file').setInputFiles({name:'gfncr-synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
        const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.request().isNavigationRequest()&&r.url()===act.href,{timeout:45000});
        await uf.locator('[name=import_forms]').click();const r=await response;assert.ok(r.ok());await r.finished();await page.waitForLoadState('domcontentloaded');sameOrigin();
        stage='FIXTURE_IMPORT_READBACK';link=await lookup();await link.waitFor({state:'visible'});assert.equal(await link.count(),1);
      }
      const u=new URL(await link.getAttribute('href'),page.url());assert.equal(u.origin,base.origin);const id=Number(u.searchParams.get('id'));assert.ok(id>21);
      const m=await meta(id,title);
      for(const want of fields){const got=field(m,want.id);assert.equal(got.type,want.type);assert.equal(got.label,want.label);assert.equal(enabled(got),!!want.gfncrEnabled);}
      assert.equal(m.fields.filter(f=>f.type!=='submit').length,fields.length);
      await open('wp-admin/admin.php?page=gf_edit_forms&view=settings&subview=notification&id='+id);
      await page.locator('#notification_list_form').waitFor({state:'attached'});assert.equal(await page.locator('#notification_list_form .gform-status--active').count(),0);
      console.log('NATIVE_FIXTURE_READY form='+id+' synthetic_notifications_off=true');return id;
    }
    const anon=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    await anon.route('**/*',r=>{try{return new URL(r.request().url()).origin===base.origin?r.continue():r.abort()}catch{return r.abort()}});
    const original=readFileSync(process.env.GFNCR_DEMO_SYNTHETIC_PNG);
    const image=(id,label,enabled,more={})=>({id,type:'fileupload',label,isRequired:false,multipleFiles:false,allowedExtensions:'png,jpg,jpeg',gfncrEnabled:enabled,...more});
    let mixedId=null,mixedEntry=null,mixedSha=null;
    await test('RETRY_MIXED_NATIVE_FUP',async()=>{
      stage='FUP_INSTALLED_VERSION';await open('wp-admin/plugins.php');
      const fup=page.locator('tr[data-plugin="gp-file-upload-pro/gp-file-upload-pro.php"].active');assert.equal(await fup.count(),1);
      const fupVersion=(await fup.locator('.plugin-version-author-uri').innerText()).match(/\b\d+\.\d+(?:\.\d+){0,3}\b/);assert.ok(fupVersion);
      console.log('INSTALLED_FUP_VERSION '+fupVersion[0]);
      const title='GFNCR mixed retry qualification 16d10cb',nativeLabel='GFNCR retry image',fupLabel='GFNCR other-field FUP',plainLabel='GFNCR plain native image';
      mixedId=await importFixture(title,[image(1,nativeLabel,true,{isRequired:true}),image(2,fupLabel,false,{multipleFiles:true,maxFiles:1,storageType:'JSON',gpfupEnable:true,gpfupEnableCrop:false}),{id:3,type:'text',label:'GFNCR required synthetic text',isRequired:true},image(4,plainLabel,false)]);
      stage='MIXED_FUP_CONFIGURATION_READBACK';await open(editorPath(mixedId));
      assert.ok(await page.evaluate(()=>{const f=window.form.fields.find(f=>Number(f.id)===2);return !!f?.gpfupEnable&&!!f?.multipleFiles&&!f?.gfncrEnabled;}));
      const pub=await publicPage('gfncr-mixed-retry-16d10cb','GFNCR synthetic mixed retry 16d10cb',mixedId);
      const before=await entryIds(mixedId);assert.deepEqual(before,[]);
      const v=await anon.newPage();v.setDefaultTimeout(15000);
      try{
        stage='MIXED_PUBLIC_RENDER';const r=await v.goto(pub,{waitUntil:'domcontentloaded',timeout:30000});assert.ok(r?.ok());assert.equal(await v.locator('#wpadminbar').count(),0);
        const form=v.locator('#gform_'+mixedId);await form.waitFor({state:'visible'});assert.equal(await form.locator('.gfncr-editor').count(),1);
        const inp=n=>form.locator('#input_'+mixedId+'_'+n),fld=n=>form.locator('#field_'+mixedId+'_'+n);
        assert.equal(await fld(1).locator('.gfncr-editor').count(),1);assert.equal(await fld(2).locator('.gfncr-editor').count(),0);assert.equal(await fld(4).locator('.gfncr-editor').count(),0);
        // FUP may be installed without usable runtime; continue the independent retry case if so.
        let fupUploaded=false;
        try{
          stage='MIXED_FUP_RENDER';await fld(2).locator('.gpfup').waitFor({state:'visible',timeout:8000});
          console.log('REAL_FUP_WIDGET_PRESENT field=2');
          stage='MIXED_FUP_UPLOAD';
          const chooser=v.waitForEvent('filechooser',{timeout:8000});
          await fld(2).locator('.gpfup__select-files').click({timeout:5000});
          const fc=await chooser;await fc.setFiles({name:'synthetic-fup.png',mimeType:'image/png',buffer:original});
          await v.waitForFunction(({id})=>{const el=document.querySelector('#gform_'+id+' input[name="gform_uploaded_files"]');if(!el)return false;try{const val=JSON.parse(el.value);return Array.isArray(val.input_2)&&val.input_2.some(x=>x.uploaded_filename==='synthetic-fup.png'&&!!x.temp_filename)}catch{return false;}},{id:mixedId},{timeout:25000});
          fupUploaded=true;console.log('REAL_FUP_NATIVE_TEMP_UPLOAD_PASS field=2');
        }catch(e){console.log('FUP_WIDGET_OR_UPLOAD_INCOMPLETE stage='+stage+' kind='+(e.name==='TimeoutError'?'TIMEOUT':'OTHER'));failures.push('FUP_OTHER_FIELD');}
        stage='MIXED_NATIVE_EDIT';
        await inp(1).setInputFiles({name:'synthetic-retry.png',mimeType:'image/png',buffer:original});
        await fld(1).locator('.gfncr-controls').waitFor({state:'visible'});await fld(1).locator('.gfncr-crop').fill('80');await fld(1).locator('.gfncr-rotate').click();await fld(1).locator('.gfncr-confirm').click();
        await v.waitForFunction(({id})=>document.querySelector('[name="gfncr_confirm_'+id+'_1"]')?.value==='confirmed',{id:mixedId});
        const edit=await inp(1).evaluate(async el=>{const f=el.files[0],bmp=await createImageBitmap(f);const out={bytes:Array.from(new Uint8Array(await f.arrayBuffer())),w:bmp.width,h:bmp.height};bmp.close();return out;});
        assert.deepEqual([edit.w,edit.h],[160,320]);mixedSha=hash(Buffer.from(edit.bytes));assert.notEqual(mixedSha,hash(original));
        await inp(4).setInputFiles({name:'synthetic-plain.png',mimeType:'image/png',buffer:original});
        assert.equal(await inp(4).evaluate(el=>el.files[0]?.name),'synthetic-plain.png');
        stage='MIXED_REQUIRED_FAILURE';
        await v.locator('#gform_submit_button_'+mixedId).click();
        await fld(3).locator('.gfield_validation_message').waitFor({state:'visible',timeout:45000});
        assert.deepEqual(await entryIds(mixedId),[]);
        const temp=await form.locator('input[name="gform_uploaded_files"]').evaluate(el=>{try{const o=JSON.parse(el.value);return Object.fromEntries(['input_1','input_2','input_4'].map(k=>[k,Array.isArray(o[k])&&o[k].length>0&&o[k].some(x=>!!x.temp_filename)]))}catch{return {}}});
        console.log('NATIVE_RETRY_TEMP_STATE '+JSON.stringify(temp));
        assert.ok(temp.input_1);assert.ok(temp.input_4);if(fupUploaded)assert.ok(temp.input_2);
        assert.equal(await inp(1).evaluate(e=>e.files.length),0);
        stage='MIXED_RETRY_WITHOUT_RESELECT';
        await inp(3).fill('Synthetic retry completed');
        await v.locator('#gform_submit_button_'+mixedId).click();
        await v.locator('#gform_confirmation_message_'+mixedId).waitFor({state:'visible',timeout:45000});
        stage='MIXED_ENTRY_READBACK';
        const ids=await entryIds(mixedId);assert.equal(ids.length,1);mixedEntry=ids[0];
        const e=await savedFile(mixedId,mixedEntry,nativeLabel);assert.equal(e.sha,mixedSha);assert.equal(e.size,edit.bytes.length);
        const plain=await savedFile(mixedId,mixedEntry,plainLabel);assert.equal(plain.sha,hash(original));
        if(fupUploaded){const f=await savedFile(mixedId,mixedEntry,fupLabel);assert.equal(f.sha,hash(original));console.log('REAL_FUP_OTHER_FIELD_ENTRY_PASS form='+mixedId+' entry='+mixedEntry+' field=2 sha='+f.sha);}
        console.log('REAL_NATIVE_TEMP_RETRY_PASS form='+mixedId+' entry='+mixedEntry+' edited_sha='+e.sha+' plain_sha='+plain.sha+' fup='+fupUploaded);
      }finally{await v.close();}
    });
    await test('SAME_FIELD_CONFLICT_RUNTIME',async()=>{
      const title='GFNCR incompatible synthetic 16d10cb';
      const id=await importFixture(title,[image(1,'GFNCR same-field conflict',true,{gpfupEnable:true,multipleFiles:true,maxFiles:1,storageType:'JSON'}),{id:2,type:'text',label:'Synthetic control',isRequired:true}]);
      const pub=await publicPage('gfncr-invalid-16d10cb','GFNCR synthetic invalid 16d10cb',id);
      assert.deepEqual(await entryIds(id),[]);
      const v=await anon.newPage();
      try{
        stage='CONFLICT_RUNTIME_RENDER';await v.goto(pub,{waitUntil:'domcontentloaded',timeout:30000});
        const f=v.locator('#gform_'+id);await f.waitFor({state:'visible'});
        assert.equal(await f.locator('.gfncr-editor').count(),0);
        await f.locator('#field_'+id+'_1 [role=alert]').waitFor({state:'visible'});
        assert.equal(await v.locator('script[src*="/gf-native-crop-rotate/assets/js/handoff.js"]').count(),0);
        stage='CONFLICT_RUNTIME_REJECT';
        await f.locator('#input_'+id+'_2').fill('Synthetic conflict control');
        await v.locator('#gform_submit_button_'+id).click();
        await f.locator('.gfield_validation_message').waitFor({state:'visible',timeout:45000});
        assert.deepEqual(await entryIds(id),[]);
        console.log('NATIVE_SAME_FIELD_CONFLICT_FAIL_SAFE_PASS form='+id+' no_entry=true no_gfncr_asset=true');
      }finally{await v.close();}
    });
    await anon.close();
    await test('GF_REST_HISTORICAL_FORMAT_READBACK',async()=>{
      stage='GF_REST_EXISTING_ENTRY';const e=await rest('GET','/gf/v2/entries/2223');
      assert.equal(Number(e.id),2223);assert.equal(Number(e.form_id),21);assert.equal(typeof e['1'],'string');assert.ok(/^https?:/.test(e['1']));
      console.log('GF_REST_SINGLE_URL_ENTRY_PASS entry=2223');
      if(mixedId&&mixedEntry){
        const mixed=await rest('GET','/gf/v2/entries/'+mixedEntry);assert.equal(Number(mixed.form_id),mixedId);
        assert.ok(/^https?:/.test(mixed['1']));assert.ok(/^https?:/.test(mixed['4']));
        if(mixed['2']){const arr=JSON.parse(mixed['2']);assert.ok(Array.isArray(arr)&&arr.length===1&&typeof arr[0]==='string');console.log('GF_REST_HISTORICAL_JSON_SHAPE_PASS entry='+mixedEntry+' count='+arr.length);}
      }
    });
    await test('DEACTIVATE_REACTIVATE_PRESERVATION',async()=>{
      stage='PRESERVATION_BASELINE';
      const m=await meta(21,'GFNCR core qualification 16d10cb');assert.ok(enabled(field(m,1)));
      const v=await savedFile(21,2223,label);assert.equal(v.sha,oldHash);
      const plugin='tr[data-plugin="gf-native-crop-rotate/gf-native-crop-rotate.php"]';
      await open('wp-admin/plugins.php');
      const row=page.locator(plugin);assert.equal(await row.count(),1);assert.ok(await row.evaluate(el=>el.classList.contains('active')));
      try{
        stage='NATIVE_DEACTIVATION';
        const off=row.locator('a[href*="action=deactivate"]');assert.equal(await off.count(),1);
        const u=new URL(await off.getAttribute('href'),page.url());assert.equal(u.origin,base.origin);assert.equal(u.searchParams.get('plugin'),'gf-native-crop-rotate/gf-native-crop-rotate.php');
        await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:30000}),off.click()]);sameOrigin();
        await open('wp-admin/plugins.php');assert.ok(!await row.evaluate(el=>el.classList.contains('active')));
        stage='DEACTIVATED_ENTRY_PRESERVATION';const before=await meta(21,'GFNCR core qualification 16d10cb');assert.equal(field(before,1).enabled,field(m,1).enabled);assert.equal(field(before,1).storageType,field(m,1).storageType);
        const file=await savedFile(21,2223,label);assert.equal(file.sha,oldHash);
        console.log('DEACTIVATED_EXISTING_ENTRY_AND_SETTING_PRESERVED');
      }finally{
        // Always restore the previously active candidate, using native permission and nonce.
        stage='NATIVE_REACTIVATION';await open('wp-admin/plugins.php');
        if(!await row.evaluate(el=>el.classList.contains('active'))){
          const on=row.locator('a[href*="action=activate"]');assert.equal(await on.count(),1);
          const u=new URL(await on.getAttribute('href'),page.url());assert.equal(u.origin,base.origin);assert.equal(u.searchParams.get('plugin'),'gf-native-crop-rotate/gf-native-crop-rotate.php');
          await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:30000}),on.click()]);sameOrigin();await open('wp-admin/plugins.php');
        }
        assert.ok(await row.evaluate(el=>el.classList.contains('active')));console.log('NATIVE_REACTIVATION_CONFIRMED');
      }
      stage='REACTIVATED_PRESERVATION';const after=await meta(21,'GFNCR core qualification 16d10cb');assert.equal(field(after,1).enabled,field(m,1).enabled);assert.equal(field(after,1).storageType,field(m,1).storageType);
      const v2=await savedFile(21,2223,label);assert.equal(v2.sha,oldHash);assert.equal(v2.size,1091);
      if(mixedEntry&&mixedSha){const v3=await savedFile(mixedId,mixedEntry,'GFNCR retry image');assert.equal(v3.sha,mixedSha);}
      console.log('REACTIVATION_EXACT_HISTORICAL_ENTRY_PRESERVED entry=2223');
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
