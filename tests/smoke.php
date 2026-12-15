<?php
/** Host-independent callback/validation contract probes; NOT a Gravity Forms runtime. */
declare(strict_types=1);

$entry = dirname(__DIR__) . '/gf-native-crop-rotate.php';
$contents = file_get_contents($entry);
if ($contents === false) { throw new RuntimeException('Missing entrypoint'); }
foreach (['Plugin Name','Description','Version','Requires PHP','Text Domain','Update URI'] as $header) {
    if (!preg_match('/^\s*\*\s*'.preg_quote($header,'/').':\s*\S.*$/m',$contents)) {
        throw new RuntimeException("Missing header: $header");
    }
}
$lines=[]; $exit=0;
exec(escapeshellarg(PHP_BINARY).' '.escapeshellarg($entry).' 2>&1',$lines,$exit);
if ($exit!==0 || $lines!==[]) { throw new RuntimeException('Direct bootstrap unsafe'); }

define('ABSPATH','/synthetic-wordpress/');
$GLOBALS['hooks']=[];
function add_action($hook,$callback,...$args) { $GLOBALS['hooks'][$hook]=$callback; }
function add_filter($hook,$callback,...$args) { $GLOBALS['hooks'][$hook]=$callback; }
function is_admin() { return false; }
function wp_doing_ajax() { return false; }
function esc_attr($s) { return htmlspecialchars((string)$s,ENT_QUOTES); }
function esc_html__($s,$d) { return $s; }
function __($s,$d) { return $s; }
function wp_unslash($s) { return stripslashes($s); }
function wp_enqueue_script(...$args) { $GLOBALS['enqueued'][]=$args[0]; }
function plugin_dir_url($file) { return 'https://invalid.example/'; }

ob_start(); require $entry; $output=ob_get_clean();
if ($output!=='' || ($GLOBALS['hooks']['plugins_loaded']??'')!=='gfncr_bootstrap') {
    throw new RuntimeException('Unexpected bootstrap registration');
}
class GFForms {}
gfncr_bootstrap();
foreach (['gform_field_standard_settings','gform_editor_js','gform_field_content','gform_enqueue_scripts','gform_field_validation'] as $hook) {
    if (empty($GLOBALS['hooks'][$hook])) { throw new RuntimeException("Hook not registered: $hook"); }
}
$field=(object)['id'=>3,'type'=>'fileupload','multipleFiles'=>false,'gfncrEnabled'=>true];
$disabled=clone $field; $disabled->gfncrEnabled=false;
$multi=clone $field; $multi->multipleFiles=true;
if (!gfncr_enabled($field) || gfncr_enabled($disabled) || gfncr_eligible($multi)) { throw new RuntimeException('Eligibility failed'); }
if (gfncr_field_content('<input>', $disabled,'',0,5)!=='<input>') { throw new RuntimeException('Opt-out drift'); }
$html=gfncr_field_content('<input>',$field,'',0,5);
if (!str_contains($html,'gfncr_confirm_5_3') || !str_contains($html,'gfncr-editor')) { throw new RuntimeException('Editor not rendered'); }
$invalidHtml=gfncr_field_content('<input>',$multi,'',0,5);
if (!str_contains($invalidHtml,'Submission is blocked')) { throw new RuntimeException('Missing invalid-state warning'); }
$GLOBALS['enqueued']=[];
gfncr_enqueue(['fields'=>[$disabled]],false);
if ($GLOBALS['enqueued']!==[]) { throw new RuntimeException('Opt-out enqueues assets'); }
gfncr_enqueue(['fields'=>[$field]],false);
if ($GLOBALS['enqueued']!==['gfncr-handoff']) { throw new RuntimeException('Eligible asset not enqueued'); }

$_FILES=['input_3'=>['name'=>'original.png']]; $_POST=[];
$form=['id'=>5,'fields'=>[$field,$disabled,$multi]];
$result=['is_valid'=>true,'message'=>''];
$validate=$GLOBALS['hooks']['gform_field_validation'];
if (isset($GLOBALS['hooks']['gform_validation'])) { throw new RuntimeException('Unexpected whole-form validation veto'); }
if ($validate($result,'',$form,$field)['is_valid']!==false) { throw new RuntimeException('Raw original not rejected'); }
$_POST=['gfncr_confirm_5_3'=>'confirmed'];
if ($validate($result,'',$form,$field)['is_valid']!==false) { throw new RuntimeException('Fake upload accepted by marker alone'); }
if ($validate($result,'',$form,$disabled)!==$result) { throw new RuntimeException('Opt-out validation drift'); }
$native=['is_valid'=>false,'message'=>'native error'];
if ($validate($native,'',$form,$field)!==$native) { throw new RuntimeException('Native error overridden'); }
$_FILES=[]; $_POST=[];
if ($validate($result,'',$form,$field)!==$result) { throw new RuntimeException('Optional empty field rejected or unrelated invalid field veto'); }
if ($validate($result,'',$form,$multi)['is_valid']!==false) { throw new RuntimeException('Multi-file bypass'); }
// A stale imported Perk flag can conflict even when multipleFiles is false.
foreach (['gpfupEnable','gpfupUpgradeToMultipleFiles'] as $property) {
    foreach ([true,1,'1','false'] as $active) {
        $conflict=clone $field; $conflict->$property=$active;
        $before=serialize($conflict);
        if (gfncr_eligible($conflict)) { throw new RuntimeException("Perk conflict admitted: $property"); }
        $html=gfncr_field_content('<input>',$conflict,'',0,5);
        if (str_contains($html,'gfncr-editor') || !str_contains($html,'GP File Upload Pro')) { throw new RuntimeException('Conflict did not fail safely'); }
        $GLOBALS['enqueued']=[]; gfncr_enqueue(['fields'=>[$conflict]],false);
        if ($GLOBALS['enqueued']!==[]) { throw new RuntimeException('Conflicting field enqueued editor'); }
        if ($validate($result,'',['id'=>5,'fields'=>[$conflict]],$conflict)['is_valid']!==false) { throw new RuntimeException('Conflict validation bypass'); }
        if (serialize($conflict)!==$before) { throw new RuntimeException('Perk field settings mutated'); }
        $conflict->gfncrEnabled=false;
        if (gfncr_field_content('<input>',$conflict,'',0,5)!=='<input>' || $validate($result,'',['id'=>5],$conflict)!==$result) { throw new RuntimeException('Perk-only field changed'); }
        $GLOBALS['enqueued']=[];gfncr_enqueue(['fields'=>[$conflict,$field]],false);
        if ($GLOBALS['enqueued']!==['gfncr-handoff']) { throw new RuntimeException('Independent native field suppressed'); }
    }
    foreach ([false,0,0.0,'0','',null] as $off) {
        $clean=clone $field; $clean->$property=$off;
        if (!gfncr_eligible($clean)) { throw new RuntimeException('Inactive Perk flag rejected'); }
    }
}
echo "Bootstrap, field-scoped eligibility, handoff marker contract PASS (stubbed host, not GF).\n";
