/* Minimal native input handoff experiment. No independent uploader or GF submit override. */
(() => {
  'use strict';
  const controllers = new Map();
  const registeredSubmissionUtils = new WeakSet();

  // Conservative provisional decoder budget, not an output optimization target.
  const MAX_EDGE = 6000;
  const MAX_PIXELS = 16000000;
  function withinBudget(width, height) {
    return width > 0 && height > 0 && width <= MAX_EDGE && height <= MAX_EDGE && width * height <= MAX_PIXELS;
  }
  async function checkImageHeader(file) {
    // The existing 12 MiB input cap bounds this read. Never ask the decoder to discover dimensions.
    const bytes = new Uint8Array(await file.arrayBuffer());
    const view = new DataView(bytes.buffer);
    let width = 0, height = 0;
    if (file.type === 'image/png') {
      if (bytes.length < 33 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a ||
          view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) throw new Error('Invalid PNG header');
      width = view.getUint32(16);
      height = view.getUint32(20);
    } else if (file.type === 'image/jpeg') {
      if (bytes.length < 4 || view.getUint16(0) !== 0xffd8) throw new Error('Invalid JPEG header');
      let offset = 2;
      while (offset < bytes.length) {
        if (bytes[offset++] !== 0xff) throw new Error('Invalid JPEG segment');
        while (offset < bytes.length && bytes[offset] === 0xff) offset++;
        if (offset >= bytes.length) break;
        const marker = bytes[offset++];
        if (marker === 0xda || marker === 0xd9) break;
        if (marker === 0x01) continue;
        if (offset + 2 > bytes.length) break;
        const length = view.getUint16(offset);
        if (length < 2 || offset + length > bytes.length) throw new Error('Invalid JPEG segment length');
        // SOF markers, excluding DHT (C4), JPG (C8) and DAC (CC).
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          if (length < 8) throw new Error('Invalid JPEG frame');
          height = view.getUint16(offset + 3);
          width = view.getUint16(offset + 5);
          break;
        }
        offset += length;
      }
    }
    if (!withinBudget(width, height)) throw new Error('Image exceeds decoder budget or has invalid dimensions');
  }

  function attach(editor) {
    if (controllers.has(editor)) return;
    const form = editor.closest('form');
    const field = editor.closest('.gfield');
    if (!form || !field) return;
    const input = field.querySelector('input[type="file"]');
    const marker = editor.querySelector('input[type="hidden"]');
    const controls = editor.querySelector('.gfncr-controls');
    const preview = editor.querySelector('.gfncr-preview');
    const crop = editor.querySelector('.gfncr-crop');
    const rotate = editor.querySelector('.gfncr-rotate');
    const confirm = editor.querySelector('.gfncr-confirm');
    const cancel = editor.querySelector('.gfncr-cancel');
    const status = editor.querySelector('.gfncr-status');
    if (!input || input.multiple || !marker || !controls || !confirm) return;
    if (typeof AbortController !== 'function' || typeof createImageBitmap !== 'function' ||
        typeof File !== 'function' || typeof DataTransfer !== 'function' ||
        typeof HTMLCanvasElement === 'undefined' || typeof HTMLCanvasElement.prototype.toBlob !== 'function') {
      status.textContent = /^fa(?:-|$)/i.test(document.documentElement.lang)
        ? 'مرورگر شما از ویرایش تصویر پشتیبانی نمی‌کند. از مرورگر دیگری استفاده کنید.'
        : 'Image editing is unavailable in this browser. Use another supported browser.';
      return; // Server validation still rejects an unconfirmed new native file.
    }
    const initialEditor = editor.cloneNode(true); // Plugin-owned markup for input-only replacement.
    // Discard must remain reachable while decode/export fails or is pending.
    controls.after(cancel);
    cancel.hidden = true;
    // Reserve a square for every quarter-turn; the rotated preview must not cover controls.
    const previewFrame = document.createElement('div');
    previewFrame.style.cssText = 'display:grid;place-items:center;width:100%;max-width:240px;aspect-ratio:1;overflow:hidden';
    preview.before(previewFrame);
    previewFrame.append(preview);
    preview.style.maxWidth = '100%';
    preview.style.maxHeight = '100%';
    preview.style.minWidth = '0';
    preview.style.minHeight = '0';
    const state = { generation: 0, source: null, bitmap: null, edited: null, busy: false, failed: false, assigning: false, angle: 0, url: null, previewTransform: null };
    const lifetime = new AbortController();
    let resizeObserver = null;
    function current() { return editor.isConnected && form.contains(editor) && field.contains(input); }
    function dispose() {
      if (lifetime.signal.aborted) return;
      lifetime.abort();
      if (resizeObserver) resizeObserver.disconnect();
      cleanup(); // Invalidate pending decode/export before releasing source resources.
      controllers.delete(editor);
      if (editor.isConnected) editor.replaceWith(initialEditor);
    }
    controllers.set(editor, { form, current, dispose, requireConfirmation });

    // Native range controls are keyboard/touch operable; crop coordinates refer to the displayed orientation.
    const fa = /^fa(?:-|$)/i.test(document.documentElement.lang);
    function labelText(en, persian) { return fa ? persian : en; }
    if (fa) {
      rotate.textContent = 'چرخش ۹۰ درجه';
      confirm.textContent = 'تأیید برش تصویر';
      cancel.textContent = 'انصراف';
      status.textContent = 'یک تصویر JPG یا PNG انتخاب کنید و پیش از ارسال فرم، برش را تأیید کنید.';
    }
    function range(name, label, min, max, value) {
      const wrapper = document.createElement('label');
      wrapper.style.cssText = 'display:block;margin-block:0.5em';
      wrapper.textContent = label;
      const range = document.createElement('input');
      range.className = name;
      range.type = 'range';
      range.min = String(min);
      range.max = String(max);
      range.value = String(value);
      range.style.cssText = 'display:block;width:100%;direction:ltr';
      wrapper.append(range);
      rotate.before(wrapper);
      return range;
    }
    const cropLabel = crop.closest('label');
    if (cropLabel) {
      const text = document.createTextNode(labelText('Crop width (%)', 'عرض برش (درصد)'));
      cropLabel.replaceChildren(text, crop);
      cropLabel.style.cssText = 'display:block;margin-block:0.5em';
    }
    crop.min = '10';
    crop.max = '100';
    crop.step = '1';
    crop.style.cssText = 'display:block;width:100%;direction:ltr';
    const cropHeight = range('gfncr-crop-height', labelText('Crop height (%)', 'ارتفاع برش (درصد)'), 10, 100, 75);
    const cropX = range('gfncr-crop-x', labelText('Horizontal position (left to right)', 'موقعیت افقی (چپ به راست)'), 0, 100, 50);
    const cropY = range('gfncr-crop-y', labelText('Vertical position (top to bottom)', 'موقعیت عمودی (بالا به پایین)'), 0, 100, 50);
    const linkLabel = document.createElement('label');
    linkLabel.style.cssText = 'display:block;margin-block:0.5em';
    const linkSize = document.createElement('input');
    linkSize.type = 'checkbox';
    linkSize.checked = true;
    linkLabel.append(linkSize, document.createTextNode(labelText(' Keep original proportions', ' حفظ نسبت اصلی تصویر')));
    cropHeight.closest('label').before(linkLabel);
    const selection = document.createElement('div');
    selection.className = 'gfncr-crop-selection';
    selection.setAttribute('aria-hidden', 'true');
    selection.style.cssText = 'position:absolute;box-sizing:border-box;border:2px solid white;outline:1px solid #222;box-shadow:0 0 0 1000px rgba(0,0,0,.45);pointer-events:none';
    selection.hidden = true;
    previewFrame.style.position = 'relative';
    previewFrame.append(selection);
    preview.style.touchAction = 'none';
    preview.draggable = false;

    function cropRect() {
      const swapped = state.angle % 180 !== 0;
      const width = swapped ? state.bitmap.height : state.bitmap.width;
      const height = swapped ? state.bitmap.width : state.bitmap.height;
      const w = Math.max(1, Math.floor(width * Number(crop.value) / 100));
      const h = Math.max(1, Math.floor(height * Number(cropHeight.value) / 100));
      return { width, height, w, h, x: (width - w) * Number(cropX.value) / 100, y: (height - h) * Number(cropY.value) / 100 };
    }
    function sourceRect(rect) {
      const {x, y, w, h} = rect;
      const bitmap = state.bitmap;
      switch (state.angle) {
        case 90: return [y, bitmap.height - x - w, h, w];
        case 180: return [bitmap.width - x - w, bitmap.height - y - h, w, h];
        case 270: return [bitmap.width - y - h, x, h, w];
        default: return [x, y, w, h];
      }
    }
    function showSelection() {
      if (!state.bitmap || controls.hidden) { selection.hidden = true; return; }
      const rect = cropRect();
      const image = preview.getBoundingClientRect();
      const frame = previewFrame.getBoundingClientRect();
      if (!image.width || !image.height) { selection.hidden = true; return; }
      selection.style.left = (image.left - frame.left + rect.x / rect.width * image.width) + 'px';
      selection.style.top = (image.top - frame.top + rect.y / rect.height * image.height) + 'px';
      selection.style.width = (rect.w / rect.width * image.width) + 'px';
      selection.style.height = (rect.h / rect.height * image.height) + 'px';
      selection.hidden = false;
    }
    function moveSelection(event) {
      if (!state.bitmap || state.busy) return;
      const rect = cropRect();
      const image = preview.getBoundingClientRect();
      if (!image.width || !image.height) return;
      const x = (event.clientX - image.left) / image.width * rect.width - rect.w / 2;
      const y = (event.clientY - image.top) / image.height * rect.height - rect.h / 2;
      const position = (v, span) => span ? Math.max(0, Math.min(100, Math.round(v / span * 100))) : 50;
      cropX.value = String(position(x, rect.width - rect.w));
      cropY.value = String(position(y, rect.height - rect.h));
      showSelection();
    }
    crop.addEventListener('input', () => { if (linkSize.checked) cropHeight.value = crop.value; showSelection(); });
    cropHeight.addEventListener('input', () => { if (linkSize.checked) crop.value = cropHeight.value; showSelection(); });
    linkSize.addEventListener('change', () => { if (linkSize.checked) cropHeight.value = crop.value; showSelection(); });
    cropX.addEventListener('input', showSelection);
    cropY.addEventListener('input', showSelection);
    preview.addEventListener('load', showSelection);
    preview.addEventListener('pointerdown', event => { if (event.button !== 0) return; preview.setPointerCapture(event.pointerId); moveSelection(event); });
    preview.addEventListener('pointermove', event => { if (preview.hasPointerCapture(event.pointerId)) moveSelection(event); });
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => { if (!current()) dispose(); else showSelection(); });
      resizeObserver.observe(previewFrame);
    }

    function message(text) { status.textContent = text; }
    function cleanup() {
      state.generation++;
      if (state.bitmap) state.bitmap.close();
      if (state.url) URL.revokeObjectURL(state.url);
      state.bitmap = null;
      preview.removeAttribute('src');
      state.url = null;
      state.source = null;
      state.edited = null;
      state.busy = false;
      state.failed = false;
      state.angle = 0;
      // Restore only our editor rotation, keeping any pre-existing layout transform.
      if (state.previewTransform !== null) preview.style.transform = state.previewTransform;
      state.previewTransform = null;
      marker.value = '';
      input.value = ''; // Critical: original file never remains eligible for native submission.
      controls.hidden = true;
      selection.hidden = true;
      confirm.disabled = false;
      cancel.hidden = true;
    }
    function ready() { return !!state.edited && !state.busy && input.files.length === 1 && input.files[0] === state.edited && marker.value === 'confirmed'; }
    function blocksSubmission() {
      // Optional, untouched field is allowed; file selected or pending requires a confirmed edited File.
      return !!(state.source || state.busy || state.failed || input.files.length) && !ready();
    }
    function requireConfirmation() {
      if (!current()) { dispose(); return false; }
      // GF owns conditional visibility and disables hidden inputs. Do not veto unrelated fields/pages.
      if (input.matches(':disabled') || field.closest('[data-conditional-logic="hidden"]')) return false;
      if (!blocksSubmission()) return false;
      message(labelText('Confirm the image crop before continuing.', 'پیش از ادامه، برش تصویر را تأیید کنید.'));
      return true;
    }
    function guard(event) {
      if (!requireConfirmation()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    form.addEventListener('submit', guard, {capture: true, signal: lifetime.signal});
    form.addEventListener('reset', event => {
      const gen = state.generation;
      // Native reset is cancellable; wait until dispatch/default action completes.
      setTimeout(() => {
        if (event.defaultPrevented || lifetime.signal.aborted || gen !== state.generation) return;
        if (!current()) { dispose(); return; }
        cleanup();
        message(labelText('Choose an image to edit.', 'تصویری برای ویرایش انتخاب کنید.'));
      }, 0);
    }, {signal: lifetime.signal});
    form.addEventListener('click', (event) => {
      if (event.target.closest('button[type="submit"], input[type="submit"]')) guard(event);
    }, {capture: true, signal: lifetime.signal});

    input.addEventListener('change', async () => {
      if (state.assigning || lifetime.signal.aborted) return;
      const picked = input.files[0] || null;
      cleanup();
      if (!picked) { message(labelText('Choose an image to edit.', 'تصویری برای ویرایش انتخاب کنید.')); return; }
      state.source = picked; // Retained only in browser memory, never in the native input.
      marker.value = 'pending'; // Distinguish an in-progress edit from an untouched optional field at the server.
      cancel.hidden = false;
      const gen = state.generation;
      if (!['image/png', 'image/jpeg'].includes(picked.type) || picked.size > 12 * 1024 * 1024) {
        message(labelText('Only JPG/PNG up to 12 MB is supported in this prototype.', 'فقط تصویر JPG یا PNG تا ۱۲ مگابایت قابل انتخاب است.'));
        state.source = null;
        state.failed = true;
        return;
      }
      message(labelText('Preparing image…', 'در حال آماده‌سازی تصویر…'));
      try {
        await checkImageHeader(picked);
        if (gen !== state.generation) return;
        if (!current()) { dispose(); return; }
        const bitmap = await createImageBitmap(picked);
        if (gen !== state.generation) { bitmap.close(); return; }
        if (!current()) { bitmap.close(); dispose(); return; }
        if (!withinBudget(bitmap.width, bitmap.height)) {
          bitmap.close(); state.source = null;
          throw new Error('Image exceeds the decoder budget.');
        }
        state.bitmap = bitmap;
        // Only the processing bitmap retains full source resolution. Derive a bounded
        // preview from the same oriented pixels, not another decode of the input file.
        const previewCanvas = document.createElement('canvas');
        const previewScale = Math.min(1, 480 / Math.max(bitmap.width, bitmap.height));
        previewCanvas.width = Math.max(1, Math.round(bitmap.width * previewScale));
        previewCanvas.height = Math.max(1, Math.round(bitmap.height * previewScale));
        try {
          const previewContext = previewCanvas.getContext('2d');
          if (!previewContext) throw new Error('Preview canvas unavailable');
          previewContext.drawImage(bitmap, 0, 0, previewCanvas.width, previewCanvas.height);
          const previewBlob = await new Promise(resolve => previewCanvas.toBlob(resolve, 'image/png'));
          if (gen !== state.generation) return;
          if (!current()) { dispose(); return; }
          if (!previewBlob || previewBlob.type !== 'image/png' || !previewBlob.size) throw new Error('Preview export failed');
          state.url = URL.createObjectURL(previewBlob);
          preview.src = state.url;
        } finally {
          previewCanvas.width = previewCanvas.height = 0;
        }
        controls.hidden = false;
        crop.value = '75';
        cropHeight.value = '75';
        cropX.value = cropY.value = '50';
        linkSize.checked = true;
        showSelection();
        message(labelText('Select the crop area, rotate if needed, then confirm.', 'ناحیه برش را مشخص کنید، در صورت نیاز بچرخانید و سپس تأیید کنید.'));
      } catch (error) {
        if (gen !== state.generation) return;
        // A failure after decoding must release pixels and keep the mandatory field pending.
        cleanup();
        state.failed = true;
        marker.value = 'pending';
        cancel.hidden = false;
        message(labelText('Could not open this image. Select a valid JPG/PNG within 6000 pixels per edge and 16 megapixels.', 'تصویر باز نشد. یک JPG یا PNG معتبر با حداکثر ۶۰۰۰ پیکسل در هر ضلع و ۱۶ مگاپیکسل انتخاب کنید.'));
      }
    }, {signal: lifetime.signal});

    rotate.addEventListener('click', () => {
      if (!state.bitmap || state.busy) return;
      if (state.previewTransform === null) state.previewTransform = preview.style.transform;
      // Rotate the chosen region with the image, in display coordinates.
      const oldWidth = crop.value;
      crop.value = cropHeight.value;
      cropHeight.value = oldWidth;
      const oldX = cropX.value;
      cropX.value = String(100 - Number(cropY.value));
      cropY.value = oldX;
      state.angle = (state.angle + 90) % 360;
      preview.style.transform = state.previewTransform + (state.previewTransform ? ' ' : '') + 'rotate(' + state.angle + 'deg)';
      showSelection();
      message(labelText('Rotation ' + state.angle + '°. Confirm to apply.', 'چرخش ' + state.angle + ' درجه. برای اعمال تأیید کنید.'));
    });
    cancel.addEventListener('click', () => { cleanup(); message(labelText('Editing cancelled. No image will be uploaded.', 'ویرایش لغو شد؛ تصویری بارگذاری نمی‌شود.')); input.focus(); });

    confirm.addEventListener('click', async () => {
      if (state.busy || !state.source || !state.bitmap) return;
      state.busy = true;
      confirm.disabled = true;
      const gen = state.generation;
      marker.value = 'pending';
      message(labelText('Exporting edited image…', 'در حال آماده‌سازی تصویر نهایی…'));
      try {
        const bitmap = state.bitmap;
        const rect = cropRect();
        const [sx, sy, sw, sh] = sourceRect(rect);
        const canvas = document.createElement('canvas');
        const mime = state.source.type === 'image/png' ? 'image/png' : 'image/jpeg';
        const angle = state.angle;
        async function render(width, height, quality) {
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Canvas not available');
          ctx.translate(width / 2, height / 2);
          ctx.scale(width / rect.w, height / rect.h);
          ctx.rotate(angle * Math.PI / 180);
          ctx.drawImage(bitmap, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh);
          const blob = await new Promise(resolve => canvas.toBlob(resolve, mime, quality));
          if (!blob || blob.type !== mime || !blob.size) throw new Error('Export failed');
          return blob;
        }
        let blob = await render(rect.w, rect.h, 0.92);
        let outputWidth = rect.w, outputHeight = rect.h;
        if (gen !== state.generation) return;
        if (!current()) { dispose(); return; }
        // Provisional soft output policy: keep adequate images at full crop resolution.
        // A second encoding, when justified, starts from the original bitmap, not lossy output.
        const longEdge = Math.max(rect.w, rect.h);
        if (blob.size > 1024 * 1024 && longEdge > 1200) {
          const scale = 1200 / longEdge;
          const width = Math.max(1, Math.round(rect.w * scale));
          const height = Math.max(1, Math.round(rect.h * scale));
          const optimized = await render(width, height, 0.85);
          if (gen !== state.generation) return;
          if (!current()) { dispose(); return; }
          if (optimized.size < blob.size) { blob = optimized; outputWidth = width; outputHeight = height; }
        }
        // Gravity Forms still owns its configured maximum size/type and server validation.
        const extension = mime === 'image/png' ? '.png' : '.jpg';
        const originalName = state.source.name.replace(/\.[^/.]+$/, '').slice(0, 100) || 'image';
        const edited = new File([blob], originalName + '-edited' + extension, { type: mime, lastModified: Date.now() });
        const transfer = new DataTransfer();
        transfer.items.add(edited);
        input.files = transfer.files;
        if (input.files.length !== 1 || input.files[0] !== edited) throw new Error('Native FileList replacement failed');
        // Release source pixels once the native input owns the confirmed File.
        state.bitmap.close();
        state.bitmap = null;
        if (state.url) URL.revokeObjectURL(state.url);
        state.url = null;
        preview.removeAttribute('src');
        state.source = null;
        state.edited = edited;
        marker.value = 'confirmed';
        controls.hidden = true;
        cancel.hidden = true;
        state.busy = false;
        state.assigning = true;
        try { input.dispatchEvent(new Event('change', { bubbles: true })); } // Notify GF/other native listeners.
        finally { state.assigning = false; }
        message(labelText('Edited file ready: ' + outputWidth + '×' + outputHeight + ', ' + edited.size + ' bytes.', 'تصویر ویرایش‌شده آماده است: ' + outputWidth + '×' + outputHeight + ' پیکسل.'));
      } catch (error) {
        if (gen !== state.generation) return;
        cleanup();
        state.failed = true;
        marker.value = 'pending';
        cancel.hidden = false;
        message(labelText('Edited file could not be handed to the native upload input. Please select again.', 'تحویل تصویر ویرایش‌شده به فیلد بارگذاری انجام نشد. دوباره تصویر را انتخاب کنید.'));
      } finally {
        if (gen === state.generation) { state.busy = false; confirm.disabled = false; }
      }
    });
  }

  // GF 2.9+ can submit directly through its native API without a DOM submit/click event.
  // Use the supported pre-submission filter; the older DOM guards remain as a fallback.
  function registerNativeSubmissionGuard() {
    const utils = window.gform && window.gform.utils;
    if (!utils || typeof utils.addAsyncFilter !== 'function' || registeredSubmissionUtils.has(utils)) return;
    utils.addAsyncFilter('gform/submission/pre_submission', async data => {
      if (!data || data.abort || !['submit', 'next', 'save-continue'].includes(data.submissionType)) return data;
      for (const controller of controllers.values()) {
        if (controller.form === data.form && controller.requireConfirmation()) data.abort = true;
      }
      return data;
    });
    registeredSubmissionUtils.add(utils);
  }
  document.addEventListener('gform/theme/scripts_loaded', registerNativeSubmissionGuard);
  function scan() {
    registerNativeSubmissionGuard();
    for (const controller of controllers.values()) {
      if (!controller.current()) controller.dispose();
    }
    document.querySelectorAll('.gfncr-editor').forEach(attach);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan);
  else scan();
  document.addEventListener('gform/post_render', scan);
  document.addEventListener('gform/ajax/post_page_change', scan);
  // Legacy Gravity Forms renders use jQuery events, not native CustomEvents.
  if (window.jQuery) window.jQuery(document).on('gform_post_render gform_page_loaded', scan);
})();
