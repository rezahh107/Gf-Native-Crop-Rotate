'use strict';
// Execute the actual PHP-rendered editor script in a synthetic host; not a GF lifecycle test.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const output = execFileSync('php', ['-r', `define('ABSPATH','/synthetic/');function add_action(...$a){}function wp_json_encode($v){return json_encode($v);}function __($s,$d){return $s;}require $argv[1];gfncr_editor_script();`, path.join(root,'gf-native-crop-rotate.php')], {encoding:'utf8'});
const script = output.match(/<script>([\s\S]*?)<\/script>/)[1];
let selected, alerts = [], saves = [], filter, refreshAction; const ui = {};
const sandbox = {
  fieldSettings: {fileupload: ''}, document: {},
  GetSelectedField: () => selected,
  SetFieldProperty: (name, value) => { saves.push([name,value]); selected[name]=value; },
  window: {alert: msg => alerts.push(msg)},
  jQuery: selector => ({on(){}, prop(key,value){ (ui[selector]??={})[key]=value; return this; }, text(value){ (ui[selector]??={}).text=value; return this; }}),
  gform: {addAction(name,callback){ if(name==='gform_post_set_field_property') refreshAction=callback; },addFilter(name, callback) { if (name==='gform_validation_error_form_editor') filter=callback; }},
};
vm.createContext(sandbox); vm.runInContext(script,sandbox);
assert.equal(typeof filter, 'function', 'editor save validation not registered');
const native = {id: 5, type:'fileupload', multipleFiles:false, gfncrEnabled:true};
const multi = {...native, multipleFiles:true};
assert.equal(filter('',{fields:[native]}),'');
assert.equal(filter('',{fields:[{...multi,gfncrEnabled:false}]}),'');
assert.equal(filter('native error',{fields:[multi]}),'native error');
assert.match(filter('',{fields:[multi]}), /Single File/);
assert.equal(multi.multipleFiles,true, 'must not convert field');
assert.equal(multi.gfncrEnabled,true, 'must not silently disable user setting');
assert.match(filter('',{fields:[{...native,type:'text'}]}), /Single File/);
selected={...multi,gfncrEnabled:false}; let input={checked:true}; sandbox.gfncrSetEnabled(input);
assert.equal(input.checked,false); assert.equal(saves.length,0); assert.equal(alerts.length,1);
selected={...native,multipleFiles:'0',gfncrEnabled:false};input={checked:true};sandbox.gfncrSetEnabled(input);
assert.equal(input.checked,true);assert.equal(selected.gfncrEnabled,true);
selected=multi;input={checked:false};sandbox.gfncrSetEnabled(input);assert.equal(selected.gfncrEnabled,false);assert.equal(selected.multipleFiles,true);
for (const property of ['gpfupEnable','gpfupUpgradeToMultipleFiles']) {
  for (const active of [true,1,'1','false']) {
    const conflict={...native,[property]:active};
    const before=JSON.stringify(conflict);
    assert.match(filter('',{fields:[conflict]}), /GP File Upload Pro/);
    assert.equal(JSON.stringify(conflict),before);
    assert.equal(filter('',{fields:[{...conflict,gfncrEnabled:false},native]}),'');
    selected={...conflict,gfncrEnabled:false}; input={checked:true};
    const saveCount=saves.length;
    sandbox.gfncrSetEnabled(input);
    assert.equal(input.checked,false); assert.equal(saves.length,saveCount);
    assert.equal(selected[property],active);
  }
  for (const off of [false,0,'0','',null,undefined]) assert.equal(filter('',{fields:[{...native,[property]:off}]}),'');
}
console.log('PASS editor opt-in, invalid save, existing error, no conversion, recovery (synthetic host)');

selected={...native,gfncrEnabled:false,allowedExtensions:'pdf',multipleFiles:true,gpfupEnable:true};
const before=JSON.stringify(selected);
sandbox.gfncrRefreshField(selected);
assert.equal(ui['#gfncr_enabled'].disabled,true);
assert.match(ui['#gfncr_field_status'].text,/Multiple Files/);
assert.match(ui['#gfncr_field_status'].text,/File Upload Pro/);
assert.match(ui['#gfncr_extension_status'].text,/do not include/);
assert.equal(JSON.stringify(selected),before);
selected.gfncrEnabled=true;refreshAction('gfncrEnabled',selected);
assert.equal(ui['#gfncr_enabled'].disabled,false,'must permit turning off incompatible existing opt-in');
assert.match(ui['#gfncr_field_status'].text,/before saving/);
selected.multipleFiles=false;selected.gpfupEnable=false;selected.allowedExtensions='jpg, jpeg, png';
refreshAction('allowedExtensions',selected);
assert.match(ui['#gfncr_extension_status'].text,/image-compatible/);
assert.match(ui['#gfncr_field_status'].text,/Editing is enabled/);
console.log('PASS contextual field feedback, live property change, no silent mutation (synthetic host)');
