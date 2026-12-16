'use strict';
// Independent synthetic evidence controls; do not claim a GF run from these.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'gfncr-oracle-'));
const write=(name,value)=>fs.writeFileSync(path.join(root,name),JSON.stringify(value));
const a={sha256:'a'.repeat(64),size:11,width:100,height:200,mime:'image/png',marker:'confirmed'};
const b={...a,sha256:'b'.repeat(64),size:12,width:120,height:240};
const c={...a,sha256:'c'.repeat(64),size:13,width:140,height:280};
const receipt=id=>({entry_id:id,form_id:7,field_1_nonempty:true});
const row=(edited,id)=>({...edited,entry_id:id,form_id:7});
const original=[row(c,43),row(a,41),row(b,42)];
const run=()=>spawnSync(process.execPath,[path.join(__dirname,'ajax-assert.cjs')],{env:{...process.env,GFNCR_LAB_DIR:root},encoding:'utf8'});
try{
  write('fixture.json',{form_id:7});
  write('browser.json',{positive:{confirmation_visible:true,edited:a}});
  write('readback.json',{entry_count:1,entry_form_id:7,entry_id:41});
  write('ajax-iframe.json',{passed:true,rendered_method:'iframe',edited:b,receipt:receipt(42)});
  write('ajax-ajax.json',{passed:true,rendered_method:'ajax',edited:c,receipt:receipt(43)});
  fs.writeFileSync(path.join(root,'validation.jsonl'),[a,b,c].map(x=>JSON.stringify({form_id:7,file_present:true,marker_confirmed:true,result_valid_at_priority_20:true,tmp_sha256:x.sha256})).join('\n'));
  write('ajax-readback.json',{form_id:7,entry_count:3,entries:original});
  assert.equal(run().status,0,'valid unordered mode/Entry map rejected');
  for(const [label,entries] of [
    ['swapped files',[row(c,42),row(a,41),row(b,43)]],
    ['duplicate entry',[row(c,43),row(a,41),row(b,41)]],
    ['wrong form',[row(c,43),row(a,41),{...row(b,42),form_id:8}]],
    ['wrong dimensions',[row(c,43),row(a,41),{...row(b,42),width:100}]],
  ]){
    write('ajax-readback.json',{form_id:7,entry_count:3,entries});
    assert.notEqual(run().status,0,label+' accepted');
    console.log('REJECT',label);
  }
  write('ajax-readback.json',{form_id:7,entry_count:3,entries:original});
  write('ajax-ajax.json',{passed:true,rendered_method:'ajax',edited:c,receipt:receipt(42)});
  assert.notEqual(run().status,0,'stale receipt accepted');
  write('ajax-ajax.json',{passed:true,rendered_method:'ajax',edited:c,receipt:receipt(43)});
  fs.writeFileSync(path.join(root,'validation.jsonl'),[a,b].map(x=>JSON.stringify({form_id:7,file_present:true,marker_confirmed:true,result_valid_at_priority_20:true,tmp_sha256:x.sha256})).join('\n'));
  assert.notEqual(run().status,0,'missing native incoming file accepted');
  console.log('PASS valid mapping and six falsifying controls (synthetic only)');
} finally {fs.rmSync(root,{recursive:true,force:true});}
