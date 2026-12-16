<?php
/** Test-only HTTP adapter; real PHP multipart upload, synthetic GF callback inputs. */
if ( PHP_SAPI !== 'cli-server' ) { exit; }
define( 'ABSPATH', '/synthetic/' );
function add_action( ...$args ) {}
function __( $message, $domain ) { return $message; }
function wp_unslash( $value ) { return stripslashes( $value ); }
class GFForms { public static $version='3.1.3'; }
class GFAPI { public static function get_form($id) {} }
require dirname( __DIR__ ) . '/gf-native-crop-rotate.php';
$field = (object) array( 'id' => 3, 'type' => 'fileupload', 'multipleFiles' => false,
    'gfncrEnabled' => ! isset( $_GET['off'] ), 'failed_validation' => isset( $_GET['native_error'] ),
    'validation_message' => isset( $_GET['native_error'] ) ? 'native failure' : '' );
$result = gfncr_validate_field( array( 'is_valid' => ! $field->failed_validation, 'message' => $field->validation_message ), '', array( 'id' => 5, 'fields' => array( $field ) ), $field );
header( 'Content-Type: application/json' );
echo json_encode( array( 'valid' => $result['is_valid'], 'message' => $result['message'],
    'actual_upload' => is_string( $_FILES['input_3']['tmp_name'] ?? null ) && is_uploaded_file( $_FILES['input_3']['tmp_name'] ) ) );
