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
      // Only safe page reads; never replay upload, replace or form submission.
      for (let attempt=0; response?.status()===503 && attempt<2; attempt++){
        await page.waitForTimeout(3000*(attempt+1));
        response=await page.goto(url(path),{waitUntil:'commit',timeout:25000});sameOrigin();
        console.log('DEMO_GET_RECOVERY stage='+stage+' status='+response?.status());
      }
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
      if(!page.url().includes('/wp-admin/plugins.php')) await open('wp-admin/plugins.php');
      const row=page.locator(selector+'.active');
      assert.equal(await row.count(),1);
      const info=await row.locator('.plugin-version-author-uri').innerText();
      assert.equal(info.match(/\b\d+\.\d+\.\d+(?:-dev)?\b/)?.[0],want,'installed version mismatch; do not overwrite');
      const r=await context.request.get(url(asset+'?gfncr-verification='+encodeURIComponent(want)),{maxRedirects:0});
      assert.ok(r.ok());assert.equal(hash(await r.body()),hash(readFileSync(jsPath)));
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




    const expectedPhp=readFileSync(process.env.GFNCR_DEMO_PRODUCT_PHP,'utf8');
    const oldPhp=readFileSync(process.env.GFNCR_DEMO_OLD_PHP,'utf8');
    const oldMo=readFileSync(process.env.GFNCR_DEMO_OLD_MO);
    const newMo=readFileSync(process.env.GFNCR_DEMO_PRODUCT_MO);
    const root='wp-content/plugins/gf-native-crop-rotate/';
    async function readInstalled(php,mo,version){
      await installedVersion(version,process.env.GFNCR_DEMO_PRODUCT_JS);
      await open('wp-admin/plugin-editor.php?file='+encodeURIComponent(plugin)+'&plugin='+encodeURIComponent(plugin));
      assert.equal(await page.locator('textarea#newcontent').count(),1);
      assert.equal(await page.locator('textarea#newcontent').inputValue(),php);
      const response=await context.request.get(url(root+'languages/gf-native-crop-rotate-fa_IR.mo'),{maxRedirects:0});
      assert.ok(response.ok());assert.equal(hash(await response.body()),hash(mo));
      console.log('INSTALLED_IDENTITY_PASS version='+version+' php_sha='+hash(php)+' mo_sha='+hash(mo)+' js_sha='+hash(readFileSync(process.env.GFNCR_DEMO_PRODUCT_JS)));
    }
    stage='PRE_RELEASE_IDENTITY';
    await readInstalled(oldPhp,oldMo,'0.1.1');
    stage='NATIVE_RELEASE_ZIP_UPLOAD';
    const packagePath=process.env.GFNCR_DEMO_PRODUCT_ZIP;
    const packageHash=hash(readFileSync(packagePath));
    await open('wp-admin/plugin-install.php?tab=upload');
    await page.locator('input[type="file"][name="pluginzip"]').setInputFiles(packagePath);
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:45000}),page.locator('#install-plugin-submit').click()]);
    sameOrigin();
    stage='NATIVE_RELEASE_ZIP_COMPARE';
    const compare=page.locator('.update-from-upload-comparison');
    await compare.waitFor({state:'visible'});
    const comparison=await compare.innerText();
    assert.ok(comparison.includes('GF Native Crop & Rotate'));
    assert.ok(comparison.includes('0.1.1'));
    assert.ok(comparison.match(/\b0\.1\.2\b/));
    const replace=page.locator('a.update-from-upload-overwrite');
    assert.equal(await replace.count(),1);
    const href=new URL(await replace.getAttribute('href'),page.url());
    assert.equal(href.origin,base.origin);assert.equal(href.searchParams.get('overwrite'),'update-plugin');assert.ok(href.searchParams.has('_wpnonce'));
    stage='NATIVE_RELEASE_ZIP_REPLACE';
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:45000}),replace.click()]);
    sameOrigin();
    await open('wp-admin/plugins.php');
    const row=page.locator(selector);assert.equal(await row.count(),1);
    if(!await row.evaluate(el=>el.classList.contains('active'))){
      const activate=row.locator('a[href*="action=activate"]');
      const a=new URL(await activate.getAttribute('href'),page.url());assert.equal(a.origin,base.origin);assert.equal(a.searchParams.get('plugin'),plugin);
      await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:45000}),activate.click()]);
    }
    stage='POST_RELEASE_IDENTITY';
    await readInstalled(expectedPhp,newMo,'0.1.2');
    console.log('FINAL_RELEASE_ZIP_INSTALLED_PASS version=0.1.2 sha256='+packageHash);
    stage='NEW_SYNTHETIC_RELEASE_FIXTURE';
    const tag=String(process.env.GITHUB_RUN_ID)+'-'+String(process.env.GITHUB_RUN_ATTEMPT);
    assert.ok(/^\d+-\d+$/.test(tag));
    const title='GFNCR first use '+tag;
    const all=Object.values(await rest('GET','/gf/v2/forms')).filter(x=>Number(x?.id)>0);
    assert.equal(all.filter(x=>x.title===title).length,0);
    const fields=[{id:1,type:'fileupload',label:'GFNCR release image',isRequired:true,multipleFiles:false,allowedExtensions:'pdf',gfncrEnabled:false},{id:2,type:'fileupload',label:'GFNCR incompatible test',isRequired:false,multipleFiles:true,allowedExtensions:'png',gfncrEnabled:false},{id:3,type:'text',label:'GFNCR release receipt',isRequired:true}];
    const created=await rest('POST','/gf/v2/forms',{title,description:'Synthetic disposable release smoke only',fields,button:{type:'text',text:'Submit synthetic image'},notifications:[],confirmations:[{id:'gfncr-release',name:'Default Confirmation',isDefault:true,type:'message',message:'GFNCR release receipt'}]});
    const id=Number(created.id);assert.ok(Number.isSafeInteger(id)&&id>0);
    const m=await rest('GET','/gf/v2/forms/'+id);
    assert.equal(m.title,title);assert.ok(![true,1,'1'].includes(m.fields.find(f=>Number(f.id)===1).gfncrEnabled));assert.equal(Object.keys(m.notifications||{}).length,0);
    assert.deepEqual(await entryIds(id),[]);

    stage='FIRST_USE_PLUGIN_LIST';
    await open('wp-admin/plugins.php');
    const productRow=page.locator(selector+'.active');
    const guide=productRow.locator('details.gfncr-start-guide');
    assert.equal(await guide.count(),1);
    assert.equal(await guide.getAttribute('open'),null);
    const summary=guide.locator('summary');
    assert.ok((await summary.innerText()).trim().length>0);
    await summary.focus();await page.keyboard.press('Enter');
    assert.notEqual(await guide.getAttribute('open'),null);
    const guideText=await guide.innerText();
    assert.match(guideText,/3\.1\.3/);
    const locale=await page.locator('html').getAttribute('lang');
    const dir=await page.locator('html').getAttribute('dir');
    const persian=/^fa(?:-|$)/i.test(locale||'');
    if(persian){assert.equal(dir,'rtl');assert.match(guideText,/[آ-ی]/);assert.ok(!(await summary.innerText()).includes('Getting started'));}
    assert.equal(await guide.locator('ol li').count(),4);
    console.log('FIRST_USE_GUIDE_PASS locale='+locale+' dir='+dir+' translated='+persian);
    const navigation=guide.locator('a.gfncr-forms-link');
    assert.equal(await navigation.count(),1);
    const dest=new URL(await navigation.getAttribute('href'),page.url());
    assert.equal(dest.origin,base.origin);assert.equal(dest.searchParams.get('page'),'gf_edit_forms');
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:45000}),navigation.click()]);
    sameOrigin();
    stage='FIRST_USE_FORM_LIST';
    const listLink=page.locator('a').filter({hasText:title}).first();
    await listLink.waitFor({state:'visible'});
    const formHref=new URL(await listLink.getAttribute('href'),page.url());
    assert.equal(formHref.origin,base.origin);assert.equal(formHref.searchParams.get('id'),String(id));
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:45000}),listLink.click()]);
    sameOrigin();await page.waitForFunction(()=>Array.isArray(window.form?.fields));
    assert.equal(await page.evaluate(()=>Number(window.form.id)),id);
    async function selectField(fieldId){
      await page.waitForFunction(()=>document.querySelector('#general_tab_toggle')?.classList.contains('ui-accordion-header'));
      const ed=page.locator('#gfield_edit_'+fieldId);await ed.focus();
      assert.ok(await ed.evaluate(e=>document.activeElement===e&&!e.disabled));
      await page.keyboard.press('Enter');
      await page.waitForFunction(id=>typeof GetSelectedField==='function'&&Number(GetSelectedField()?.id)===id,fieldId);
      const cb=page.locator('#gfncr_enabled:visible');await cb.waitFor({state:'visible'});return cb;
    }
    stage='FIRST_USE_INCOMPATIBLE_FIELD';
    let cb=await selectField(2);assert.equal(await cb.isChecked(),false);assert.equal(await cb.isDisabled(),true);
    assert.match(await page.locator('#gfncr_field_status').innerText(),/Multiple Files|چند فایل/);
    assert.equal(await page.evaluate(()=>!!GetSelectedField().multipleFiles),true);
    console.log('FIRST_USE_INCOMPATIBLE_FIELD_PASS no_mutation=true');
    stage='FIRST_USE_ELIGIBLE_FIELD';
    cb=await selectField(1);assert.equal(await cb.isChecked(),false);assert.equal(await cb.isDisabled(),false);
    assert.match(await page.locator('#gfncr_extension_status').innerText(),/do not include|شامل/);
    const ext=page.locator('#field_allowed_extensions:visible');
    await ext.waitFor({state:'visible'});await ext.fill('jpg, jpeg, png');await ext.press('Tab');
    await page.waitForFunction(()=>String(GetSelectedField()?.allowedExtensions).includes('jpeg'));
    await page.waitForFunction(()=>/image-compatible|با تصویر سازگار/.test(document.querySelector('#gfncr_extension_status')?.textContent||''));
    assert.equal(await cb.isChecked(),false);
    await cb.focus();await page.keyboard.press('Space');assert.equal(await cb.isChecked(),true);
    await page.waitForFunction(()=>/Editing is enabled|ویرایش فعال است/.test(document.querySelector('#gfncr_field_status')?.textContent||''));
    assert.equal(await page.evaluate(()=>[true,1,'1'].includes(GetSelectedField()?.gfncrEnabled)),true);
    stage='FIRST_USE_NATIVE_SAVE';
    const response=page.waitForResponse(r=>{const q=r.request(),u=new URL(q.url()),data=q.postData()||'';return q.method()==='POST'&&u.origin===base.origin&&((u.pathname.endsWith('/admin-ajax.php')&&(data.includes('form_editor_save_form')||data.includes('gform_meta')))||(q.isNavigationRequest()&&u.searchParams.get('page')==='gf_edit_forms'&&Number(u.searchParams.get('id'))===id&&data.includes('gform_meta=')));},{timeout:30000});
    await page.locator('#ajax-save-form-menu-bar:visible,.update-form:not(.update-form-ajax):visible').first().click();const saveResponse=await response;assert.ok(saveResponse.ok());await saveResponse.finished();
    const after=await rest('GET','/gf/v2/forms/'+id);
    const f1=after.fields.find(f=>Number(f.id)===1),f2=after.fields.find(f=>Number(f.id)===2);
    assert.ok([true,1,'1'].includes(f1.gfncrEnabled));assert.ok(!f1.multipleFiles);
    assert.match(f1.allowedExtensions,/jpeg/);assert.ok(f2.multipleFiles);assert.ok(![true,1,'1'].includes(f2.gfncrEnabled));
    await meta(id,title);cb=await selectField(1);assert.equal(await cb.isChecked(),true);
    console.log('FIRST_USE_NATIVE_CONFIG_PASS form='+id+' persisted=true incompatible_field_unchanged=true');

    const publicUrl=await publicPage('gfncr-first-use-'+tag,title,id);
    const original=readFileSync(process.env.GFNCR_DEMO_SYNTHETIC_PNG);
    const anon=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    await anon.route('**/*',r=>{try{return new URL(r.request().url()).origin===base.origin?r.continue():r.abort()}catch{return r.abort()}});
    let digest,size;
    try{
      stage='RELEASE_BROWSER_ASSET_AND_CROP';
      const v=await anon.newPage();v.setDefaultTimeout(15000);
      assert.ok((await v.goto(publicUrl,{waitUntil:'domcontentloaded',timeout:30000}))?.ok());
      const f=v.locator('#gform_'+id);await f.waitFor({state:'visible'});
      assert.equal(await f.locator('.gfncr-editor').count(),1);
      const assetVersion=await v.locator('script[src*="/gf-native-crop-rotate/assets/js/handoff.js"]').first().getAttribute('src');
      assert.equal(new URL(assetVersion,v.url()).searchParams.get('ver'),'0.1.2');
      const input=f.locator('#input_'+id+'_1');
      await input.setInputFiles({name:'synthetic-release.png',mimeType:'image/png',buffer:original});
      await f.locator('.gfncr-controls').waitFor({state:'visible'});
      assert.equal(await input.evaluate(e=>e.files.length),0);
      await f.locator('.gfncr-crop').fill('65');
      await f.locator('.gfncr-rotate').click();await f.locator('.gfncr-confirm').click();
      await v.waitForFunction(({id})=>document.querySelector('[name="gfncr_confirm_'+id+'_1"]')?.value==='confirmed',{id});
      const out=await input.evaluate(async el=>{const f=el.files[0],bmp=await createImageBitmap(f);const out={bytes:Array.from(new Uint8Array(await f.arrayBuffer())),w:bmp.width,h:bmp.height};bmp.close();return out;});
      assert.deepEqual([out.w,out.h],[130,260]);digest=hash(Buffer.from(out.bytes));size=out.bytes.length;assert.notEqual(digest,hash(original));
      await f.locator('#input_'+id+'_3').fill('release-'+tag);
      stage='RELEASE_NATIVE_SUBMISSION';
      await v.locator('#gform_submit_button_'+id).click();
      await v.locator('#gform_confirmation_message_'+id).waitFor({state:'visible',timeout:45000});
    }finally{await anon.close();}
    stage='RELEASE_NATIVE_ENTRY_READBACK';
    const ids=await entryIds(id);assert.equal(ids.length,1);
    const e=await rest('GET','/gf/v2/entries/'+ids[0]);
    assert.equal(Number(e.form_id),id);assert.equal(e['3'],'release-'+tag);assert.equal(typeof e['1'],'string');
    const u=new URL(e['1']);assert.equal(u.origin,base.origin);
    const res=await context.request.get(u.href,{maxRedirects:0});assert.ok(res.ok());
    const saved=await res.body();assert.equal(hash(saved),digest);assert.equal(saved.length,size);
    console.log('FINAL_RELEASE_NATIVE_ENTRY_PASS form='+id+' entry='+ids[0]+' sha256='+digest+' bytes='+size+' enqueue_version=0.1.2');
    console.log('FIRST_USE_SMOKE_PASS sha256='+packageHash);
  }catch{throw Error('REMOTE_HOST_PREFLIGHT_FAILED stage='+stage);}
  finally{await browser.close();}
}
main().catch(error=>{
  const safe=/^(MISSING_DEMO_CONFIGURATION|INVALID_DEMO_BASE_URL|REMOTE_HOST_PREFLIGHT_FAILED stage=[A-Z_]+)$/.test(error.message)?error.message:'REMOTE_HOST_PREFLIGHT_FAILED setup';
  console.error(safe);process.exitCode=1;
});
