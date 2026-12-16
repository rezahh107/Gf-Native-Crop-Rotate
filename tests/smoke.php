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
function plugin_basename($file) { return 'gf-native-crop-rotate/'.basename($file); }
function load_plugin_textdomain(...$args) { $GLOBALS['textdomain_load']=$args; }
function current_user_can($cap) { return $cap==='activate_plugins' ? ($GLOBALS['can_activate_plugins']??false) : in_array($cap,$GLOBALS['caps']??[],true); }
function is_network_admin() { return $GLOBALS['network']??false; }
function esc_html($s) { return htmlspecialchars((string)$s,ENT_QUOTES); }
function esc_url($s) { return esc_html($s); }
function admin_url($s) { return 'https://invalid.example/wp-admin/'.$s; }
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
if (($GLOBALS['hooks']['init']??'')!=='gfncr_load_textdomain') { throw new RuntimeException('Translation loader not registered on init'); }
gfncr_load_textdomain();
if ($GLOBALS['textdomain_load']!==['gf-native-crop-rotate',false,'gf-native-crop-rotate/languages']) { throw new RuntimeException('Translation path mismatch'); }
// Missing host: show a useful administrator notice, never register host callbacks.
$GLOBALS['can_activate_plugins']=true;
gfncr_bootstrap();
$notice=$GLOBALS['hooks']['admin_notices']??null;
if ($notice!=='gfncr_missing_dependency_notice' || isset($GLOBALS['hooks']['gform_field_validation'])) { throw new RuntimeException('Missing GF dependency is silent or GF hooks registered prematurely'); }
ob_start(); $notice(); $warning=ob_get_clean();
if (!str_contains($warning,'Gravity Forms') || !str_contains($warning,'notice-warning')) { throw new RuntimeException('Missing host notice absent'); }
ob_start();gfncr_plugin_guide(plugin_basename($entry));$guide=ob_get_clean();
if (!str_contains($guide,'Gravity Forms is not active') || str_contains($guide,'gfncr-forms-link')) throw new RuntimeException('Missing-host guide not actionable');
ob_start();gfncr_plugin_guide('unrelated/plugin.php');$guide=ob_get_clean();
if ($guide!=='' || gfncr_plugin_links([])!==[]) throw new RuntimeException('Guide leaked to unrelated row or missing-host navigation exposed');
$GLOBALS['can_activate_plugins']=false;
ob_start(); $notice(); $warning=ob_get_clean();
if ($warning!=='') { throw new RuntimeException('Dependency warning leaked to unauthorized role'); }
$GLOBALS['can_activate_plugins']=true;
if (!class_exists('GFForms',false)) { class GFForms { public static $version='3.1.3'; } }
class GFAPI { public static function get_form($id) {} }
ob_start(); $notice(); $warning=ob_get_clean();
if ($warning!=='') { throw new RuntimeException('Dependency warning remained after host became available'); }
$GLOBALS['hooks']=[];
foreach (['2.8.9','3.1.2','4.0','invalid',null] as $unsupported) {
    GFForms::$version=$unsupported;
    $GLOBALS['hooks']=[];
    gfncr_bootstrap();
    if (isset($GLOBALS['hooks']['gform_editor_js']) || isset($GLOBALS['hooks']['gform_enqueue_scripts'])
        || ($GLOBALS['hooks']['admin_notices']??'')!=='gfncr_unsupported_dependency_notice'
        || empty($GLOBALS['hooks']['gform_field_validation'])) {
        throw new RuntimeException('Unsupported host admitted or safety callback missing');
    }
    ob_start(); gfncr_unsupported_dependency_notice(); $warning=ob_get_clean();
    if (!str_contains($warning,'Gravity Forms')) throw new RuntimeException('Unsupported host silent');
    $on=(object)['id'=>3,'type'=>'fileupload','gfncrEnabled'=>true,'multipleFiles'=>false];
    $off=clone $on; $off->gfncrEnabled=false;
    $valid=['is_valid'=>true,'message'=>''];
    if (str_contains(gfncr_field_content('<input>',$on,'',0,5),'gfncr-editor')
        || gfncr_validate_field($valid,'',['id'=>5],$on)['is_valid']!==false
        || gfncr_field_content('<input>',$off,'',0,5)!=='<input>'
        || gfncr_validate_field($valid,'',['id'=>5],$off)!==$valid) {
        throw new RuntimeException('Unsupported host failed field isolation or safe rejection');
    }
}
foreach (['3.1.3','3.1.4','3.2.0'] as $candidate) {
    GFForms::$version=$candidate;
    if (!gfncr_host_supported()) throw new RuntimeException('Eligible host generation rejected');
}
GFForms::$version='3.1.3';
$GLOBALS['hooks']=[];
gfncr_bootstrap();
if (isset($GLOBALS['hooks']['admin_notices'])) { throw new RuntimeException('Healthy host received dependency warning'); }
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
$GLOBALS['caps']=['gravityforms_edit_forms'];
$links=gfncr_plugin_links(['deactivate'=>'existing']);
if (!str_contains($links['gfncr_forms'],'page=gf_edit_forms') || $links['deactivate']!=='existing') throw new RuntimeException('Navigation absent or native links altered');
ob_start();gfncr_plugin_guide(plugin_basename($entry));$guide=ob_get_clean();
if (!str_contains($guide,'<details') || !str_contains($guide,'3.1.3') || !str_contains($guide,'12 MiB')) throw new RuntimeException('Local guide incomplete');
GFForms::$version='4.0';if (isset(gfncr_plugin_links([])['gfncr_forms'])) throw new RuntimeException('Unsupported host edit link');
ob_start();gfncr_plugin_guide(plugin_basename($entry));$guide=ob_get_clean();
if (!str_contains($guide,'Host not admitted') || str_contains($guide,'gfncr-forms-link')) throw new RuntimeException('Incorrect unsupported status');
GFForms::$version='3.1.3';$GLOBALS['caps']=[];$GLOBALS['can_activate_plugins']=false;
ob_start();gfncr_plugin_guide(plugin_basename($entry));$guide=ob_get_clean();
if ($guide!=='' || gfncr_plugin_links([])!==[]) throw new RuntimeException('Unauthorized guide/link');
$GLOBALS['can_activate_plugins']=true;
ob_start();gfncr_plugin_guide(plugin_basename($entry));$guide=ob_get_clean();
if (!str_contains($guide,'do not have permission') || str_contains($guide,'gfncr-forms-link')) throw new RuntimeException('Capability explanation missing');
$GLOBALS['caps']=['gravityforms_edit_forms'];$GLOBALS['network']=true;
if (gfncr_plugin_links([])!==[]) throw new RuntimeException('Network context wrong');
$GLOBALS['network']=false;
echo "Bootstrap, field-scoped eligibility, handoff marker contract PASS (stubbed host, not GF).\n";
