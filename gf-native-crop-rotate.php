<?php
/**
 * Plugin Name: GF Native Crop & Rotate
 * Description: Mandatory image crop confirmation, rotation and conditional optimization for opted-in native Gravity Forms single-file fields.
 * Version: 0.1.1
 * License: GPL-2.0-or-later
 * License URI: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
 * Requires PHP: 8.2
 * Text Domain: gf-native-crop-rotate
 * Domain Path: /languages
 * Update URI: https://github.com/rezahh107/Gf-Native-Crop-Rotate
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

// The minimum is the authenticated host baseline, not a list of admitted patch versions.
// A new major API generation requires qualification; a version is not proof of compatibility.
function gfncr_host_supported(): bool {
    if ( ! class_exists( 'GFForms' ) || ! class_exists( 'GFAPI' ) || ! is_callable( array( 'GFAPI', 'get_form' ) ) ) {
        return false;
    }
    $version = GFForms::$version ?? null;
    return is_string( $version ) && version_compare( $version, '3.1.3', '>=' )
        && version_compare( $version, '4.0', '<' );
}

/** The Gravity Forms callback is registered only once all plugins are loaded. */
add_action( 'plugins_loaded', 'gfncr_bootstrap' );
add_action( 'init', 'gfncr_load_textdomain' );

function gfncr_load_textdomain(): void {
    load_plugin_textdomain( 'gf-native-crop-rotate', false, dirname( plugin_basename( __FILE__ ) ) . '/languages' );
}

function gfncr_bootstrap(): void {
    if ( ! class_exists( 'GFForms' ) ) {
        add_action( 'admin_notices', 'gfncr_missing_dependency_notice' );
        return;
    }
    // Retain native field-scoped safety callbacks even on an unsupported present host.
    // Unknown host APIs cannot be guaranteed to invoke them; the admin notice is explicit.
    add_filter( 'gform_field_content', 'gfncr_field_content', 10, 5 );
    add_filter( 'gform_field_validation', 'gfncr_validate_field', 10, 4 );
    if ( ! gfncr_host_supported() ) {
        add_action( 'admin_notices', 'gfncr_unsupported_dependency_notice' );
        return;
    }
    add_action( 'gform_field_standard_settings', 'gfncr_editor_setting', 10, 2 );
    add_action( 'gform_editor_js', 'gfncr_editor_script' );
    add_action( 'gform_enqueue_scripts', 'gfncr_enqueue', 10, 2 );
}

/** Report a missing host only to users who can manage plugins. */
function gfncr_missing_dependency_notice(): void {
    if ( class_exists( 'GFForms' ) || ! current_user_can( 'activate_plugins' ) ) {
        return;
    }
    echo '<div class="notice notice-warning"><p>' . esc_html__( 'GF Native Crop & Rotate is inactive because Gravity Forms is not active. Activate Gravity Forms to enable image editing.', 'gf-native-crop-rotate' ) . '</p></div>';
}

function gfncr_unsupported_dependency_notice(): void {
    if ( gfncr_host_supported() || ! current_user_can( 'activate_plugins' ) ) {
        return;
    }
    echo '<div class="notice notice-warning"><p>' . esc_html__( 'GF Native Crop & Rotate is unavailable on this Gravity Forms version. Use a supported host before enabling image editing.', 'gf-native-crop-rotate' ) . '</p></div>';
}

/** Avoid truthy string "false" enabling a field from malformed imports. */
function gfncr_enabled( $field ): bool {
    return is_object( $field ) && in_array( $field->gfncrEnabled ?? null, array( true, 1, '1' ), true );
}

/** Reject configured Perk conflicts even when the Perk is temporarily inactive. */
function gfncr_perk_conflict( $field ): bool {
    $off = array( false, 0, 0.0, '0', '', null );
    return is_object( $field ) && (
        ! in_array( $field->gpfupEnable ?? null, $off, true )
        || ! in_array( $field->gpfupUpgradeToMultipleFiles ?? null, $off, true )
    );
}

function gfncr_eligible( $field ): bool {
    return is_object( $field )
        && ( $field->type ?? null ) === 'fileupload'
        && in_array( $field->multipleFiles ?? false, array( false, 0, '0', null ), true )
        && ! gfncr_perk_conflict( $field );
}

function gfncr_editor_setting( $position, $form_id ): void {
    if ( 25 !== (int) $position ) {
        return;
    }
    ?>
    <li class="gfncr_setting field_setting">
        <input type="checkbox" id="gfncr_enabled" onclick="gfncrSetEnabled(this)" />
        <label for="gfncr_enabled"><?php esc_html_e( 'Enable Native Crop & Rotate (single-file only)', 'gf-native-crop-rotate' ); ?></label>
        <p class="description"><?php esc_html_e( 'Do not enable GP File Upload Pro on this same field.', 'gf-native-crop-rotate' ); ?></p>
    </li>
    <?php
}

function gfncr_editor_script(): void {
    ?>
    <script>
    // Do not admit new opt-ins when the native editor registration seam is absent.
    if (typeof gform !== 'undefined' && typeof gform.addFilter === 'function' &&
        typeof fieldSettings !== 'undefined' && typeof fieldSettings.fileupload === 'string') {
        fieldSettings.fileupload += ', .gfncr_setting';
    }
    function gfncrIsEnabled(field) {
        return !!field && [true, 1, '1'].includes(field.gfncrEnabled);
    }
    function gfncrIsEligible(field) {
        const off = [false, 0, '0', '', null, undefined];
        return !!field && field.type === 'fileupload' && [false, 0, '0', null, undefined].includes(field.multipleFiles)
            && off.includes(field.gpfupEnable) && off.includes(field.gpfupUpgradeToMultipleFiles);
    }
    function gfncrSetEnabled(input) {
        const field = GetSelectedField();
        if (input.checked && (typeof gform === 'undefined' || typeof gform.addFilter !== 'function' || !gfncrIsEligible(field))) {
            input.checked = false;
            window.alert(<?php echo wp_json_encode( __( 'Only native Single File Upload without GP File Upload Pro or pending Multi-File conversion is supported; no configuration was changed.', 'gf-native-crop-rotate' ) ); ?>);
            return;
        }
        SetFieldProperty('gfncrEnabled', input.checked);
    }
    jQuery(document).on('gform_load_field_settings', function(event, field) {
        jQuery('#gfncr_enabled').prop('checked', gfncrIsEnabled(field));
    });
    // Also cover changes made after activation; preserve native editor errors and field settings.
    if (typeof gform !== 'undefined' && typeof gform.addFilter === 'function') gform.addFilter('gform_validation_error_form_editor', function(error, form) {
        if (error || !form || !Array.isArray(form.fields)) return error;
        if (form.fields.some(field => gfncrIsEnabled(field) && !gfncrIsEligible(field))) {
            return <?php echo wp_json_encode( __( 'Native Crop & Rotate requires native Single File Upload without GP File Upload Pro or pending Multi-File conversion. Resolve the conflict or turn off Crop & Rotate before saving; no field settings were changed.', 'gf-native-crop-rotate' ) ); ?>;
        }
        return error;
    });
    </script>
    <?php
}

function gfncr_field_content( $content, $field, $value, $entry_id, $form_id ) {
    if ( ! gfncr_enabled( $field ) || (int) $entry_id > 0 || ( is_admin() && ! wp_doing_ajax() ) ) {
        return $content;
    }
    if ( ! gfncr_host_supported() ) {
        return $content . '<p role="alert">' . esc_html__( 'Native Crop & Rotate is unavailable on this host. Submission is blocked for this field until a supported host is restored or Crop & Rotate is turned off.', 'gf-native-crop-rotate' ) . '</p>';
    }
    if ( ! gfncr_eligible( $field ) ) {
        return $content . '<p role="alert">' . esc_html__( 'Native Crop & Rotate is unavailable: this field must be native Single File Upload without GP File Upload Pro or pending Multi-File conversion. Submission is blocked until the field configuration is corrected.', 'gf-native-crop-rotate' ) . '</p>';
    }
    $form = (int) $form_id;
    $id = (int) $field->id;
    $name = 'gfncr_confirm_' . $form . '_' . $id;
    return $content . sprintf(
        '<div class="gfncr-editor" data-gfncr-field="%1$d" dir="auto"><input type="hidden" name="%2$s" value="" />' .
        '<div class="gfncr-controls" hidden><img class="gfncr-preview" alt="" style="max-width:240px;max-height:180px;display:block" />' .
        '<label>%3$s <input class="gfncr-crop" type="range" min="50" max="95" step="5" value="75" /></label>' .
        '<button type="button" class="gfncr-rotate">%4$s</button> <button type="button" class="gfncr-confirm">%5$s</button> <button type="button" class="gfncr-cancel">%6$s</button></div>' .
        '<p class="gfncr-status" role="status" aria-live="polite">%7$s</p></div>',
        $id,
        esc_attr( $name ),
        esc_html__( 'Center crop (%)', 'gf-native-crop-rotate' ),
        esc_html__( 'Rotate 90°', 'gf-native-crop-rotate' ),
        esc_html__( 'Confirm edited image', 'gf-native-crop-rotate' ),
        esc_html__( 'Cancel', 'gf-native-crop-rotate' ),
        esc_html__( 'Select one JPG or PNG image; confirm the crop before submitting.', 'gf-native-crop-rotate' )
    );
}

function gfncr_enqueue( $form, $is_ajax ): void {
    if ( ! gfncr_host_supported() || empty( $form['fields'] ) || ! is_array( $form['fields'] ) ) {
        return;
    }
    foreach ( $form['fields'] as $field ) {
        if ( gfncr_enabled( $field ) && gfncr_eligible( $field ) ) {
            wp_enqueue_script( 'gfncr-handoff', plugin_dir_url( __FILE__ ) . 'assets/js/handoff.js', array(), '0.1.1', true );
            break;
        }
    }
}

/** Supplement GF's native validation with the product's JPEG/PNG-only contract.
 * This is a header/type check, not proof of complete decode or human crop provenance.
 */
function gfncr_supported_native_image( $upload ): bool {
    if ( ! is_array( $upload ) || ( $upload['error'] ?? null ) !== UPLOAD_ERR_OK
        || ! is_string( $upload['name'] ?? null ) || ! is_string( $upload['tmp_name'] ?? null )
        || ! is_uploaded_file( $upload['tmp_name'] ) ) {
        return false;
    }
    $extension = strtolower( pathinfo( $upload['name'], PATHINFO_EXTENSION ) );
    $image = @getimagesize( $upload['tmp_name'] );
    if ( ! is_array( $image ) || $image[0] < 1 || $image[1] < 1 ) {
        return false;
    }
    return ( $image[2] === IMAGETYPE_PNG && $extension === 'png' )
        || ( $image[2] === IMAGETYPE_JPEG && in_array( $extension, array( 'jpg', 'jpeg' ), true ) );
}

/** Run only when GF itself validates this field (including its page and visibility rules). */
function gfncr_validate_field( $result, $value, $form, $field ) {
    if ( ! gfncr_enabled( $field ) || empty( $result['is_valid'] ) ) {
        return $result;
    }
    $form_id = (int) $form['id'];
    $field_id = (int) $field->id;
    $upload = $_FILES[ 'input_' . $field_id ] ?? null;
    $marker = $_POST[ 'gfncr_confirm_' . $form_id . '_' . $field_id ] ?? null;
    $confirmed = is_string( $marker ) && 'confirmed' === wp_unslash( $marker );
    if ( ! gfncr_host_supported() ) {
        $message = __( 'Native Crop & Rotate is unavailable on this host. Submission is blocked for this field until a supported host is restored or Crop & Rotate is turned off.', 'gf-native-crop-rotate' );
    } elseif ( ! gfncr_eligible( $field ) ) {
        $message = __( 'Native Crop & Rotate requires a native Single File Upload field without GP File Upload Pro or pending Multi-File conversion.', 'gf-native-crop-rotate' );
    } elseif ( is_string( $marker ) && 'pending' === wp_unslash( $marker ) ) {
        // A selected image was removed from FileList for editing; do not silently treat it as untouched.
        $message = __( 'Confirm the edited image before submitting again.', 'gf-native-crop-rotate' );
    } elseif ( $upload === null || ( is_array( $upload ) && ( $upload['error'] ?? null ) === UPLOAD_ERR_NO_FILE && ( $upload['name'] ?? null ) === '' ) ) {
        return $result; // Required fields and host-owned temporary uploads remain native.
    } elseif ( ! $confirmed ) {
        $message = __( 'Confirm the edited image before submitting again.', 'gf-native-crop-rotate' );
    } elseif ( ! gfncr_supported_native_image( $upload ) ) {
        $message = __( 'Select and confirm a valid JPEG or PNG image.', 'gf-native-crop-rotate' );
    } else {
        return $result;
    }
    $result['is_valid'] = false;
    $result['message'] = $message;
    return $result;
}
