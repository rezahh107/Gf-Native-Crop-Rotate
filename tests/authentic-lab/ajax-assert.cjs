'use strict';
// Actual mode-to-Entry identity is independent of enumeration order.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=process.env.GFNCR_LAB_DIR;
const read=name=>JSON.parse(fs.readFileSync(path.join(root,name),'utf8'));
const standard=read('browser.json');
const first=read('readback.json');
const iframe=read('ajax-iframe.json');
const modern=read('ajax-ajax.json');
const readback=read('ajax-readback.json');
const fixture=read('fixture.json');
const validations=fs.readFileSync(path.join(root,'validation.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
assert.ok(standard.positive.confirmation_visible && iframe.passed && modern.passed,'Missing browser confirmation');
assert.equal(iframe.rendered_method,'iframe');
assert.equal(modern.rendered_method,'ajax');
assert.equal(first.entry_count,1);
assert.equal(first.entry_form_id,fixture.form_id);
assert.equal(readback.form_id,fixture.form_id);
assert.equal(readback.entry_count,3);
assert.equal(readback.entries.length,3);
const expected=[
  {mode:'postback',edited:standard.positive.edited,id:first.entry_id,dims:[100,200]},
  {mode:'iframe',edited:iframe.edited,id:iframe.receipt.entry_id,dims:[120,240],receipt:iframe.receipt},
  {mode:'ajax',edited:modern.edited,id:modern.receipt.entry_id,dims:[140,280],receipt:modern.receipt},
];
assert.equal(new Set(expected.map(x=>x.edited.sha256)).size,3,'Output hashes must distinguish the three modes');
assert.equal(new Set(expected.map(x=>x.id)).size,3,'Submission receipts must identify distinct Entries');
const byId=new Map(readback.entries.map(e=>[e.entry_id,e]));
assert.equal(byId.size,3,'Duplicate persisted Entry identity');
const modes=[];
for(const x of expected){
  assert.ok(Number.isSafeInteger(x.id)&&x.id>0,'Invalid submission Entry identity');
  if(x.receipt){assert.equal(x.receipt.form_id,fixture.form_id);assert.equal(x.receipt.field_1_nonempty,true);}
  assert.deepEqual([x.edited.width,x.edited.height],x.dims,'Wrong transformed dimensions for '+x.mode);
  assert.equal(x.edited.mime,'image/png');
  assert.equal(x.edited.marker,'confirmed');
  const entry=byId.get(x.id);
  assert.ok(entry,'Missing receipt-linked Entry for '+x.mode);
  assert.equal(entry.form_id,fixture.form_id);
  assert.equal(entry.sha256,x.edited.sha256,'Wrong persisted bytes for '+x.mode);
  assert.equal(entry.size,x.edited.size);
  assert.deepEqual([entry.width,entry.height],x.dims);
  assert.equal(entry.mime,'image/png');
  const observations=validations.filter(v=>v.form_id===fixture.form_id && v.file_present && v.marker_confirmed && v.result_valid_at_priority_20 && v.tmp_sha256===x.edited.sha256);
  assert.ok(observations.length,'Missing validated native incoming file for '+x.mode);
  modes.push({mode:x.mode,entry_id:x.id,sha256:entry.sha256,size:entry.size,dimensions:x.dims});
}
const out={status:'REAL_GF_ALL_THREE_METHODS_SAVED_ENTRY_PASS',form_id:fixture.form_id,modes,all_entry_associations:true,byte_exact:true};
fs.writeFileSync(path.join(root,'ajax-assertion.json'),JSON.stringify(out,null,2));
console.log('REAL_GF_ALL_THREE_METHODS_SAVED_ENTRY_PASS',JSON.stringify(out));
