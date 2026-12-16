'use strict';
// Read-only except ordinary login. Never emit target URL, account, page HTML or raw errors.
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
  // No credentials in this bounded transport probe. Never follow a different-origin redirect.
  const allowedCodes = new Set(['ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET','ETIMEDOUT','ENETUNREACH','EHOSTUNREACH','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','CERT_HAS_EXPIRED','UNABLE_TO_VERIFY_LEAF_SIGNATURE','DEPTH_ZERO_SELF_SIGNED_CERT','ERR_TLS_CERT_ALTNAME_INVALID']);
  function safeNetworkCode(error) {
    const code = error?.cause?.code || error?.code;
    return allowedCodes.has(code) ? code : error?.name === 'TimeoutError' ? 'TIMEOUT' : 'OTHER';
  }
  console.log('DEMO_BASE_PATH=' + (base.pathname === '/' ? 'ROOT' : (base.pathname.endsWith('/wp-admin/') || base.pathname.endsWith('/wp-login.php/')) ? 'ADMIN_OR_LOGIN_PATH' : 'SUBPATH'));
  let target = url('wp-login.php');
  for (let hop=0; hop<4; hop++) {
    let response;
    try {
      response = await fetch(target,{redirect:'manual',signal:AbortSignal.timeout(15000)});
    } catch (error) {
      console.log('DEMO_HTTP_PROBE transport=' + safeNetworkCode(error));
      break;
    }
    const location = response.headers.get('location');
    const redirect = response.status >= 300 && response.status < 400 && !!location;
    let next;
    if (redirect) {
      try { next = new URL(location,target); } catch { next = null; }
    }
    console.log('DEMO_HTTP_PROBE hop=' + hop + ' status=' + response.status +
      ' redirect=' + (redirect ? next?.origin === base.origin ? 'SAME_ORIGIN' : 'OTHER_ORIGIN' : 'NONE'));
    if (response.body) await response.body.cancel();
    if (!redirect || !next || next.origin !== base.origin || next.username || next.password) break;
    target = next.href;
  }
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
    stage = 'PLUGIN_UPLOAD_AVAILABLE';
    await open('wp-admin/plugin-install.php?tab=upload');
    if (!(await page.locator('input[type="file"][name="pluginzip"]').isVisible())) throw Error('UPLOAD_CONTROL_UNAVAILABLE');
    console.log('REMOTE_HOST_PREFLIGHT_PASS gravityforms=' + version[0] + ' chromium=' + browser.version() + ' upload_control=true');
    // Resume the exact previously installed candidate. Never reinstall after an ambiguous result.
    if (!process.env.GFNCR_DEMO_PRODUCT_ZIP) return;
    stage='EXISTING_PRODUCT_READBACK';
    await open('wp-admin/plugins.php');
    const productRow=page.locator('tr[data-plugin="gf-native-crop-rotate/gf-native-crop-rotate.php"].active');
    assert.equal(await productRow.count(),1);
    assert.ok((await productRow.locator('.plugin-version-author-uri').innerText()).includes('0.1.0-dev'));
    const directAsset=await context.request.get(url('wp-content/plugins/gf-native-crop-rotate/assets/js/handoff.js'),{maxRedirects:0});
    assert.ok(directAsset.ok());
    assert.equal(hash(await directAsset.body()),hash(readFileSync(process.env.GFNCR_DEMO_PRODUCT_JS)));
    console.log('INSTALLED_PRODUCT_READBACK_PASS prior_native_install=true served_js_match=true');
    const title='GFNCR qualification 49746861071-1';
    const label='GFNCR synthetic image';
    const fixture={0:{title,description:'Synthetic disposable qualification only',labelPlacement:'top_label',descriptionPlacement:'below',validationPlacement:'below',button:{type:'text',text:'Submit synthetic image'},fields:[{id:1,type:'fileupload',label,isRequired:true,multipleFiles:false,allowedExtensions:'png,jpg,jpeg',gfncrEnabled:false}],notifications:[],confirmations:[{id:'gfncr-confirmation',name:'Default Confirmation',isDefault:true,type:'message',message:'GFNCR synthetic receipt'}]},version:version[0]};
    const formsPath='wp-admin/admin.php?page=gf_edit_forms&s='+encodeURIComponent(title);
    async function lookup(){
      await open(formsPath);
      return page.locator('a[href*="page=gf_edit_forms"][href*="id="]').filter({hasText:new RegExp('^'+title+'$')});
    }
    stage='SYNTHETIC_FORM_READBACK';
    let link=await lookup();
    let count=await link.count();
    assert.ok(count<=1);
    console.log('SYNTHETIC_FORM_READBACK count='+count);
    if(!count){
      stage='NATIVE_NEW_FORM_SCREEN';
      await open('wp-admin/admin.php?page=gf_new_form');
      const titleInput=page.locator('#template-library-form-title-input');
      const legacyTitle=page.locator('#new_form_title');
      const blank=page.locator('[class*="form-template-blank"] button').or(page.getByText('Create Blank Form',{exact:true}));
      await page.waitForFunction(()=>document.querySelector('#gf-template-library') || document.querySelector('#new_form_title'));
      const visible=async l=>await l.count()>0 && await l.first().isVisible();
      const until=Date.now()+15000;
      while(Date.now()<until && !await visible(titleInput) && !await visible(legacyTitle) && !await visible(blank))await page.waitForTimeout(300);
      console.log('NEW_FORM_CONTROLS legacy_title='+await visible(legacyTitle)+' flyout_title='+await visible(titleInput)+' blank_card='+await visible(blank));
      let button;
      if(await visible(legacyTitle)){
        await legacyTitle.fill(title);
        button=page.locator('#save_new_form');
      }else{
        stage='NATIVE_BLANK_TEMPLATE';
        if(!await visible(titleInput)){
          await blank.first().waitFor({state:'visible'});
          await blank.first().click();
        }
        await titleInput.waitFor({state:'visible'});
        await titleInput.fill(title);
        const flyout=page.locator('.gform-template-library__flyout');
        const primary=flyout.getByRole('button',{name:/^(Create Blank Form|Create Form)$/i});
        if(await primary.count()===1)button=primary;
        else{
          button=flyout.locator('button[class*="primary"]:visible');
          assert.equal(await button.count(),1);
        }
      }
      stage='NATIVE_NEW_FORM_CREATE';
      // Observe the actual native request rather than assuming a redirect. Do not retry a write.
      const responses=[];
      const requests=[];
      const onRequest=r=>{
        if(r.method()==='POST' && new URL(r.url()).origin===base.origin)requests.push(1);
      };
      const onResponse=async r=>{
        if(r.request().method()!=='POST' || new URL(r.url()).origin!==base.origin)return;
        let info={status:r.status(),success:null,form_id:null,error_kind:'NONE'};
        try{
          const body=await r.json();
          info.success=typeof body.success==='boolean'?body.success:null;
          const val=Number(body.data?.form_id ?? body.form_id);
          if(Number.isSafeInteger(val)&&val>0)info.form_id=val;
          if(body.success===false || body.error)info.error_kind='NATIVE_ERROR';
        }catch{info.error_kind='NON_JSON';}
        responses.push(info);
      };
      page.on('request',onRequest);page.on('response',onResponse);
      await button.click();
      const untilResponse=Date.now()+25000;
      while(Date.now()<untilResponse && !responses.length && new URL(page.url()).searchParams.get('page')!=='gf_edit_forms')await page.waitForTimeout(300);
      console.log('NATIVE_CREATE_OBSERVED post_count='+requests.length+' responses='+JSON.stringify(responses)+' editor_navigation='+(new URL(page.url()).searchParams.get('page')==='gf_edit_forms'));
      page.off('request',onRequest);page.off('response',onResponse);
      // A lookup is authoritative for the synthetic title. No second create if result is ambiguous.
      stage='NATIVE_NEW_FORM_READBACK';
      link=await lookup();
      await link.waitFor({state:'visible'});
      assert.equal(await link.count(),1);
    }
    const editorUrl = new URL(await link.getAttribute('href'),page.url());
    assert.equal(editorUrl.origin,base.origin);
    const id = Number(editorUrl.searchParams.get('id'));
    assert.ok(Number.isSafeInteger(id) && id>0);
    console.log('SYNTHETIC_FORM_CREATED id=' + id);
    stage = 'EDITOR_OPT_IN';
    const editorPath='wp-admin/admin.php?page=gf_edit_forms&id='+id;
    async function selectField(){
      await page.waitForFunction(()=>Array.isArray(window.form?.fields) && window.form.fields.length===1 && window.form.fields[0].type==='fileupload');
      const field=page.locator('#field_1');
      await field.click();
      await page.locator('#gfncr_enabled').waitFor({state:'visible'});
    }
    await open(editorPath);
    await page.waitForFunction(()=>Array.isArray(window.form?.fields));
    if(await page.evaluate(()=>window.form.fields.length===0)){
      stage='NATIVE_ADD_FILE_FIELD';
      const add=page.locator('button[data-type="fileupload"]');
      if(!await add.isVisible())await page.getByText('Advanced Fields',{exact:true}).first().click();
      await add.click();
    }
    await selectField();
    stage='NATIVE_FIELD_SETTINGS';
    const name=page.locator('#field_label');
    await name.fill(label);await name.press('Tab');
    const extensions=page.locator('#field_file_extension');
    await extensions.fill('png,jpg,jpeg');await extensions.press('Tab');
    const required=page.locator('#field_required');
    if(!await required.isChecked())await required.check();
    assert.equal(await page.locator('#gfncr_enabled').isChecked(),false);
    assert.equal(await page.locator('#field_multiple_files').isChecked(),false);
    await page.locator('#gfncr_enabled').check();
    assert.equal(await page.evaluate(()=>window.form.fields[0].gfncrEnabled),true);
    stage='EDITOR_SAVE';
    const save=page.locator('#ajax-save-form-menu-bar, .update-form:not(.update-form-ajax)').first();
    // Observe the actual save request and allow it to complete before reading back.
    const saveResponse=page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).origin===base.origin && /admin-ajax\.php|admin\.php|wp-json/.test(new URL(r.url()).pathname),{timeout:30000});
    await save.click();
    const saved=await saveResponse;
    assert.ok(saved.ok()); await saved.finished();
    await open(editorPath);
    await selectField();
    assert.equal(await page.locator('#gfncr_enabled').isChecked(),true);
    assert.equal(await page.evaluate(()=>window.form.fields[0].gfncrEnabled),true);
    assert.equal(await page.locator('#field_multiple_files').isChecked(),false);
    console.log('NATIVE_EDITOR_OPT_IN_SAVE_READBACK_PASS form=' + id + ' field=1');
    // Blank-form defaults may send email. Disable only this synthetic form's active notifications, then verify readback.
    stage='SYNTHETIC_NOTIFICATIONS_OFF';
    const notificationPath='wp-admin/admin.php?page=gf_edit_forms&view=settings&subview=notification&id='+id;
    await open(notificationPath);
    const toggles=page.locator('button.gform-status--active[onclick*="ToggleActive"]');
    for(let i=0;i<10 && await toggles.count();i++){
      const count=await toggles.count();
      await toggles.first().click();
      await page.waitForFunction(n=>document.querySelectorAll('button.gform-status--active[onclick*="ToggleActive"]').length<n,count);
    }
    await open(notificationPath);
    assert.equal(await toggles.count(),0);
    // Verify the form object itself, not just absence of controls, before submission.
    await open(editorPath);
    await page.waitForFunction(()=>Array.isArray(window.form?.fields));
    assert.ok(await page.evaluate(()=>Object.values(window.form.notifications||{}).every(n=>n.isActive===false)));
    console.log('SYNTHETIC_NOTIFICATIONS_DISABLED_PASS');
    // The real GF preview exercises native postback. It is not proof of an anonymous embedded page.
    const preview='?gf_page=preview&id='+id;
    const entries='wp-admin/admin.php?page=gf_entries&id='+id;
    const formSelector='#gform_'+id, inputSelector='#input_'+id+'_1';
    const entryIds=async()=>{
      await open(entries);
      return await page.locator('input[name="entry[]"]').evaluateAll(nodes=>nodes.map(el=>Number(el.value)).filter(Number.isSafeInteger));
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
