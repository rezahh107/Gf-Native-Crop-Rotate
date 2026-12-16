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
    // Independent core fixture. Form 20 is reserved for the natural editor qualification.
    const title='GFNCR core qualification 16d10cb';
    const label='GFNCR synthetic image';
    const fixture={0:{title,description:'Synthetic core qualification only; no personal data',labelPlacement:'top_label',descriptionPlacement:'below',validationPlacement:'below',button:{type:'text',text:'Submit synthetic image'},fields:[{id:1,type:'fileupload',label,isRequired:true,multipleFiles:false,allowedExtensions:'png,jpg,jpeg',gfncrEnabled:true}],notifications:[],confirmations:[{id:'gfncr-confirmation',name:'Default Confirmation',isDefault:true,type:'message',message:'GFNCR synthetic receipt'}]},version:version[0]};
    const formsPath='wp-admin/admin.php?page=gf_edit_forms&s='+encodeURIComponent(title);
    async function lookup(){
      await open(formsPath);
      return page.locator('#form_list_form strong a[href*="page=gf_edit_forms"][href*="id="]').filter({hasText:new RegExp('^'+title+'$')});
    }
    stage='CORE_FIXTURE_LOOKUP';
    let link=await lookup();
    let count=await link.count();
    assert.ok(count<=1);
    console.log('CORE_FIXTURE_COUNT='+count);
    if(!count){
      stage='CORE_NATIVE_IMPORT';
      await open('wp-admin/admin.php?page=gf_export&view=import_form&subview=import_form');
      const uploadForm=page.locator('form').filter({has:page.locator('input[name="gf_import_forms_nonce"]')});
      assert.equal(await uploadForm.count(),1);
      const importAction=new URL(await uploadForm.evaluate(el=>el.action),page.url());
      assert.equal(importAction.origin,base.origin);
      assert.equal(importAction.searchParams.get('subview'),'import_form');
      await uploadForm.locator('#gf_import_file').setInputFiles({name:'gfncr-core-synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
      const responsePromise=page.waitForResponse(r=>r.request().method()==='POST'&&r.request().isNavigationRequest()&&r.url()===importAction.href,{timeout:45000});
      await uploadForm.locator('[name="import_forms"]').click();
      const response=await responsePromise;
      assert.ok(response.ok());await response.finished();await page.waitForLoadState('domcontentloaded');
      sameOrigin();
      assert.equal(await page.locator('.gf-notice.notice-error').count(),0);
      stage='CORE_IMPORT_READBACK';
      link=await lookup();await link.waitFor({state:'visible'});assert.equal(await link.count(),1);
    }
    const editorUrl=new URL(await link.getAttribute('href'),page.url());
    assert.equal(editorUrl.origin,base.origin);
    const id=Number(editorUrl.searchParams.get('id'));
    assert.ok(Number.isSafeInteger(id)&&id>0&&id!==20);
    const editorPath='wp-admin/admin.php?page=gf_edit_forms&id='+id;
    stage='CORE_EDITOR_META_READBACK';
    await open(editorPath);
    await page.waitForFunction(()=>Array.isArray(window.form?.fields));
    const meta=await page.evaluate(()=>{
      const f=window.form.fields.find(f=>Number(f.id)===1);
      return {id:Number(window.form.id),title:window.form.title,types:window.form.fields.map(f=>f.type),field:f?{id:Number(f.id),type:f.type,label:f.label,required:f.isRequired,multiple:f.multipleFiles,extensions:f.allowedExtensions,enabled:f.gfncrEnabled}:null};
    });
    assert.equal(meta.id,id);assert.equal(meta.title,title);
    assert.ok(meta.types.every(t=>['fileupload','submit'].includes(t))&&meta.types.filter(t=>t==='fileupload').length===1);
    assert.equal(meta.field.id,1);assert.equal(meta.field.type,'fileupload');assert.equal(meta.field.label,label);
    assert.ok([true,1,'1'].includes(meta.field.required));assert.ok([true,1,'1'].includes(meta.field.enabled));
    assert.ok([false,0,'0',null,undefined].includes(meta.field.multiple));
    assert.equal(String(meta.field.extensions).replace(/\s/g,''),'png,jpg,jpeg');
    console.log('CORE_FIXTURE_NATIVE_IMPORT_READBACK_PASS form='+id+' field=1 opt_in=true natural_editor=NOT_PROVEN');
    stage='CORE_NOTIFICATIONS_READBACK';
    await open('wp-admin/admin.php?page=gf_edit_forms&view=settings&subview=notification&id='+id);
    await page.locator('#notification_list_form').waitFor({state:'attached'});
    assert.equal(await page.locator('#notification_list_form .gform-status--active').count(),0);
    console.log('CORE_SYNTHETIC_NOTIFICATIONS_OFF_PASS');
    // The real GF preview exercises native postback. It is not proof of an anonymous embedded page.
    const preview='?gf_page=preview&id='+id;
    const entries='wp-admin/admin.php?page=gf_entries&id='+id;
    const formSelector='#gform_'+id, inputSelector='#input_'+id+'_1';
    const entryIds=async()=>{
      await open(entries);
      await page.locator('#entry_list_form').waitFor({state:'attached'});
      return await page.locator('#entry_list_form input[name="entry[]"]').evaluateAll(nodes=>nodes.map(el=>Number(el.value)).filter(Number.isSafeInteger));
    };
    stage='FRESH_FORM_NO_ENTRIES';
    assert.deepEqual(await entryIds(),[]);
    const original=readFileSync(process.env.GFNCR_DEMO_SYNTHETIC_PNG);
    const fixtureName='synthetic-original.png';
    stage='REAL_GF_NEGATIVE_ORIGINAL';
    await open(preview);
    await page.locator(inputSelector).waitFor({state:'visible'});
    assert.equal(await page.locator('.gfncr-editor').count(),1);
    assert.equal(await page.locator(inputSelector).getAttribute('name'),'input_1');
    assert.equal(await page.locator(inputSelector).evaluate(el=>el.multiple),false);
    // Verify the served JS of the installed package against the exact subject bytes.
    const servedScript=await page.locator('script[src*="/gf-native-crop-rotate/assets/js/handoff.js"]').getAttribute('src');
    const asset=new URL(servedScript,page.url()); assert.equal(asset.origin,base.origin);
    const jsResponse=await context.request.get(asset.href,{maxRedirects:0});
    assert.ok(jsResponse.ok()); assert.equal(hash(await jsResponse.body()),hash(readFileSync(process.env.GFNCR_DEMO_PRODUCT_JS)));
    console.log('INSTALLED_ASSET_BYTE_MATCH_PASS');
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:45000}),page.evaluate(({bytes,sel,name})=>{
      const input=document.querySelector(sel);
      const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(bytes)],name,{type:'image/png'}));input.files=dt.files;
      setTimeout(()=>HTMLFormElement.prototype.submit.call(input.form),0);
    },{bytes:Array.from(original),sel:inputSelector,name:fixtureName})]);
    sameOrigin();
    assert.ok(await page.locator(formSelector+' .gfield_validation_message, '+formSelector+' .gform_validation_errors, #gform_wrapper_'+id+' .gform_validation_errors').count());
    assert.deepEqual(await entryIds(),[]);
    console.log('NATIVE_SERVER_REJECTS_UNCONFIRMED_ORIGINAL_NO_ENTRY_PASS');
    stage='REAL_GF_EDIT_AND_SUBMIT';
    await open(preview);
    await page.locator(inputSelector).setInputFiles({name:fixtureName,mimeType:'image/png',buffer:original});
    await page.locator('.gfncr-controls').waitFor({state:'visible',timeout:15000});
    assert.equal(await page.locator(inputSelector).evaluate(el=>el.files.length),0);
    await page.locator('.gfncr-crop').fill('50');
    await page.locator('.gfncr-rotate').click();
    await page.locator('.gfncr-confirm').click();
    await page.waitForFunction(()=>document.querySelector('.gfncr-editor input[type="hidden"]')?.value==='confirmed');
    const edited=await page.evaluate(async sel=>{
      const input=document.querySelector(sel),file=new FormData(input.form).get('input_1');
      const bytes=Array.from(new Uint8Array(await file.arrayBuffer()));
      const bitmap=await createImageBitmap(file);const result={bytes,name:file.name,mime:file.type,width:bitmap.width,height:bitmap.height};bitmap.close();return result;
    },inputSelector);
    assert.deepEqual([edited.width,edited.height],[100,200]);
    assert.equal(edited.name,'synthetic-original-edited.png'); assert.equal(edited.mime,'image/png');
    const editedHash=hash(Buffer.from(edited.bytes));assert.notEqual(editedHash,hash(original));
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:45000}),page.locator('#gform_submit_button_'+id).click()]);
    sameOrigin();
    await page.locator('#gform_confirmation_message_'+id).waitFor({state:'visible'});
    console.log('NATIVE_POSTBACK_CONFIRMATION_PASS dimensions=100x200 edited_sha256='+editedHash);
    stage='REAL_ENTRY_FILE_READBACK';
    const ids=await entryIds();assert.equal(ids.length,1);const entry=ids[0];assert.ok(entry>0);
    await open('wp-admin/admin.php?page=gf_entries&view=entry&id='+id+'&lid='+entry);
    assert.equal(Number(await page.locator('#entry_id').inputValue()),entry);
    const fieldName=page.locator('.entry-view-field-name').filter({hasText:label});
    assert.equal(await fieldName.count(),1);
    const fileLink=fieldName.locator('xpath=../following-sibling::tr[1]//a').first();
    await fileLink.waitFor({state:'visible'});
    const fileUrl=new URL(await fileLink.getAttribute('href'),page.url());
    assert.equal(fileUrl.origin,base.origin);
    const persisted=await context.request.get(fileUrl.href,{maxRedirects:0});
    assert.ok(persisted.ok());
    const body=await persisted.body();
    assert.equal(hash(body),editedHash);
    assert.equal(body.length,edited.bytes.length);
    console.log('REAL_GF_ENTRY_EXACT_EDITED_BYTES_PASS form='+id+' field=1 entry='+entry+' size='+body.length+' sha256='+editedHash+' preview_postback=true');

  } catch { throw Error('REMOTE_HOST_PREFLIGHT_FAILED stage=' + stage); }
  finally { await browser.close(); }
}
main().catch(error => {
  const safe = /^(MISSING_DEMO_CONFIGURATION|INVALID_DEMO_BASE_URL|REMOTE_HOST_PREFLIGHT_FAILED stage=[A-Z_]+)$/.test(error.message) ? error.message : 'REMOTE_HOST_PREFLIGHT_FAILED setup';
  console.error(safe); process.exitCode = 1;
});
