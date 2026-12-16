# GF Native Crop & Rotate

**[Download the latest verified release](https://github.com/rezahh107/Gf-Native-Crop-Rotate/releases/latest). GPL-2.0-or-later.** The PHP header is the version authority; the release tag identifies the historical source.

GFNCR enhances selected native Gravity Forms Single File Upload fields with mandatory crop confirmation, optional 90-degree rotation and conditional image optimization. Gravity Forms remains the sole owner of upload, server validation, file storage, Entry association and confirmation. No separate uploader, database, external processing service or front-end framework is used.

## Install and use (authorized test site)

1. Use a disposable or approved test WordPress site with genuine, authorized Gravity Forms active and PHP 8.2 or newer. Back up or use a disposable copy before experimenting with existing forms. The tested host had Gravity Forms 3.1.3 and GP File Upload Pro 1.5.17 active.
2. In Plugins > Add New > Upload Plugin, select the self-contained GFNCR ZIP, install and activate. There are no Composer, Node or build requirements on the WordPress server.
3. Open the local Getting started with Crop & Rotate guide on the installed plugins list. Follow Edit forms, then in Gravity Forms Form Editor select an actual native File Upload field, leave Multiple Files off, and ensure the same field does not use GP File Upload Pro or have pending conversion. Set suitable native JPG/JPEG/PNG extension, size and required-field settings.
4. In the field settings, enable **Enable Native Crop & Rotate (single-file only)**, save the form and reopen to verify the setting. The default is off; other fields remain native.
5. On the embedded form, choose a JPG or PNG, adjust the crop region and optional rotation, confirm, then submit. If editing fails or is cancelled, the original is not silently uploaded. Reselect or retry as appropriate.
6. Verify the saved file on the correct Gravity Forms Entry. To stop enhancing a field, turn off its option and save. Deactivating GFNCR does not migrate historical values; enforcement is absent while inactive. Preserve the previous ZIP and test data for rollback.

Do not turn on the feature for Multi-File (even maxFiles=1), or change an existing field's storage model as a workaround. Resolve a reported conflict or turn off GFNCR. Use File Upload Pro on other fields if needed.

## Product boundaries and current behavior

- [Owner-approved goals G-001–G-013](https://docs.google.com/document/d/11JLV8w9CjWFiL_jQ3Xn2qJr_2k73lUubYx9lLxFXyNI/edit) govern the product. The [project snapshot](https://docs.google.com/document/d/1BCqOw9_h9YEIEJ7UQ-mOC4-GEyVfYFUQMV6hlwu67-Y/edit) is progress context, not product authority.
- Native Single File only; explicit per-field opt-in. The editor/save guard and runtime validation recognize Multi-File and same-field File Upload Pro conflicts, including configured dormant flags `gpfupEnable` and `gpfupUpgradeToMultipleFiles`. No silent conversion or historical migration.
- PNG/JPEG only. The client checks headers before decode: input cap 12 MiB, max edge 6000 px and max 16 million pixels, with a second decoded-dimensions check. Unsupported formats or failed processing produce visible recoverable errors. These limits are conservative admission bounds, not a measured guarantee of memory safety on every device.
- The movable crop region, independent dimensions, linked aspect ratio option, touch controls and quarter-turn rotation use browser Canvas and native File/DataTransfer. Preview pixels are derived from the already oriented processing bitmap (long edge at most 480 px), avoiding a second full-resolution preview decode; the full-resolution processing bitmap remains the output source. Conditional optimization generates a smaller encoding directly from the source when the initial edited blob exceeds 1 MiB and its long edge exceeds 1200 px, and adopts it only if smaller. Normal JPEG quality is 0.92; optimized JPEG quality is 0.85. PNG transparency is retained. The native GF type and size policies remain authoritative.
- The original is removed from the native input while editing. Pending work blocks submission; cancellation does not restore original bytes. Controllers retire on replacement, invalidating stale decode/export; resets, disabled/hidden fields, rerenders and native temporary uploads retain their proper lifecycle boundaries.
- The server preserves GF's own validation failures, rejects observed pending edits and unconfirmed new native uploads, and checks uploaded JPEG/PNG header/type/extension. The client marker is **not** an unforgeable proof of human editing. There is no claim of complete malicious decoder-input defense.
- Missing Gravity Forms is handled by an admin dependency notice. The conservative admission floor is GF 3.1.3 and the current major API generation (below 4), with a native GFAPI capability check. Later 3.x versions are not claimed qualified merely by admission. Unsupported present hosts get an admin notice and no editor/assets; existing opted-in fields reject through the native field-validation hook where the host actually invokes it. No promise of enforcement on an unknown host lacking that hook. A browser missing necessary editing APIs receives visible feedback. The plugin ships a Persian MO catalog and local language-aware browser controls. Actual locale loading and physical-device behavior must be distinguished from isolated RTL/mobile-viewport evidence.

## First-use v0.1.2 qualification (2026-12-16)

Exact packaging subject `70db4137432fa8befa53b274136bb031ff171c62`, SHA-256 `efa24e64af5c7a71734c278476a564da4cc93b0a9a4b809266d2dd5a974aea9b`. [Native upgrade and discovery run 49790227114](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49790227114) installed the stable ZIP, read back exact runtime bytes, opened the local guide in fa-IR/RTL, followed the native list link to the form editor and observed the incompatible field disabled without configuration mutation. The subsequent step timed out. [Resume 49790769170](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49790769170) verified installed identity and the same synthetic form but encountered a list lookup timeout. [Targeted completion 49791199018](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49791199018) verified the same installed subject, native extension control and live feedback, keyboard opt-in, actual save/reopen, unchanged incompatible sibling, and persisted edited image bytes. The affected path passed collectively; no repeat upgrade or fixture creation. The earlier syntax-only lab setup failure 49790112930 made no host changes. Foundation covers permission, unavailable-host and conflict branches with isolated callback/DOM contracts; alternate-account and alternate-host runtime were not exercised. This is path and localization evidence, not proof of unassisted human comprehension. Existing image processing JS and frontend validation are unchanged except the cache version.

## Historical stable v0.1.1 package qualification (2026-12-16)

Exact stable packaging subject: `be7aea672dc4946c0d105bdf4dd24fc92c4e0161`. [Authentic stable release ZIP smoke 49784054046](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49784054046) passed: native WordPress upgrade from 0.1.1-dev to 0.1.1, installed PHP/JS/MO readback, served asset version 0.1.1, and actual native cropped/rotated image persistence in a fresh synthetic Entry. Exact licensed package SHA-256 `c1388dd22c02403df2900347a618af8f5cbafe8f6a0d7e491974a9b9d58699f3`. Only plugin metadata, asset cache version, translation project-version metadata and licensed consumer documentation changed; JavaScript and translated messages are unchanged. Earlier bounded behavior qualification below remains valid. No production deployment or wider support claim.

## Historical 0.1.1-dev qualification (2026-12-16)

Exact runtime subject: `2b8a8f9f79b28ca0bbba09a4ec12dae7a0c28892`. [Authentic upgrade and affected-path qualification 49770125393](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49770125393) passed on the authorized disposable Demo, with actual Gravity Forms 3.1.3, File Upload Pro 1.5.17, PersianGravity 5.0.0, Gravity Flow 3.1.0 and GF Bulk Rename Counter 2.4.2 active. The preceding system report on the same host recorded WordPress 7.2, PHP 8.3.37 and DB server 11.4.14. Browser families Chromium 140.0.7339.16, Firefox 141.0 and WebKit 26.0 were exercised in mobile viewports. Chromium also uploaded through FUP on another field of the same form.

- Native ZIP upgrade from 0.1.0-dev to active 0.1.1-dev: package SHA-256 `4e19ada2adfc70a46812eaa4ae8fc1361ca57cc68340536f836c7e3e89797718`. Installed PHP, JS and MO readback matched the exact subject. PHP SHA-256 `efe319a658a7541e93eba1fa9dd52263167202ffd4058a54796adf73d03c3308`, JS `5ae4e6ef36db11cc65f6a1a511c5fb6a844784cc56e1eb13009f8c8dd7dd9016`, MO `2559190e451105d0cb8fa0eeb7bbf0b51a683cd070514af96699a527c4c2cbad`.
- Synthetic legacy form 27, Entry 2232: native single URL, FUP array and independent saved-file digests preserved; exact API value digest `0ba1409212c508ea688dbf7ba8a9f1819c4da283446dbec88f520b7c004a0313` unchanged after upgrade, natural opt-in and new submissions. Form schema digest unchanged across upgrade, then only expected opt-in changed. This is native API and file evidence, not raw database inspection.
- Exact old/new product JavaScript browser differential: peak aggregate RSS increase 254.6 versus 151.0 MiB on the exercised workload; output geometry, byte equivalence, EXIF orientation, PNG transparency and preview failure recovery passed. This is not a universal device memory guarantee.
- [Foundation 49770091965](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49770091965) passed on the exact runtime subject, including the bounded unsupported-host behavior contracts.
- Previous real postback/iframe/modern AJAX, invalid configuration, FUP isolation, native recovery and GFBRC ALL/NEW evidence is retained for unchanged behavior. New qualification covers affected paths, not a replay of every prior test or an exhaustive audit of the coexisting plugins.

Technical acceptance is bounded to the demonstrated configuration and applicable native browser capabilities. The admission policy (GF 3.1.3 up to, but not including, 4) is not qualification of every 3.x release. Unknown major generations, other host combinations and physical low-memory devices are not asserted supported. Any README-only descendant may inherit this runtime evidence only if PHP, JS and MO are byte-identical; its archive digest differs from the native-upgraded ZIP and must be recorded separately. No production deployment or public distribution is authorized by this verdict.

## Earlier verified runtime baseline (2026-12-16)

The historical, qualified runtime subject is `16d10cb33a1b97044950eb5affaef41e78b87324`. The 0.1.1-dev correction changes PHP and JavaScript; affected-path qualification is recorded above. Its previously installed ZIP SHA-256 is `f3d5b75567e410114c210098dd3d1241d2eac1c0ac373fd8ade85cf4ca518a7d`. Documentation-only revisions must preserve the PHP, JavaScript and MO bytes if they reuse these runtime observations.

| Evidence | Actual scope |
|---|---|
| [49746861071](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49746861071) | Native WordPress ZIP installation and activation |
| [49753457603](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49753457603) | GF 3.1.3 native preview postback: reject unconfirmed original with zero Entry; exact edited PNG persisted in Entry 2223 |
| [49755429029](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49755429029) | Anonymous embedded postback, iframe and modern Ajax: distinct edited hashes in Entries 2224, 2225, 2226; Chromium 140.0.7339.16 mobile viewport. Modern Ajax selected through the host submission filter in the test browser. |
| [49756541485](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49756541485) | Mixed native/FUP 1.5.17 fields; validation failure, native temporary recovery, exact files in Entry 2227; deactivate/reactivate preservation. The two unedited file fixtures shared a digest, so this alone does not distinguish their content association. |
| [49758464451](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49758464451) | Genuine REST entry readback: two single URLs, one multi-file array, exact file bytes; not raw database JSON |
| [49759363746](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49759363746) | Natural keyboard checkbox/save and independent reopening/readback; incompatible API-created combined Multi-File/FUP state rejects submission with no Entry, editor or GFNCR asset |

Some multi-case runs had an overall failure due to other test cases; only individually observed successful assertions are retained. The test account, URLs, proprietary dependencies and synthetic media are not distributed. No production use, general compatibility range, physical-device acceptance, public publication or license selection is inferred from these results. See [lab PR #3](https://github.com/rezahh107/Gf-Native-Crop-Rotate/pull/3) for additional qualification and exact reusable test sources; [P1 evidence](docs/P1_HANDOFF_EVIDENCE.md) is historical, not the current runtime verdict.

## Source and verification

- `gf-native-crop-rotate.php`: native hooks, editor setting, conditional assets, validation; `assets/js/handoff.js`: browser controller and image processing.
- `languages/`: Persian PO/MO; only MO is installed.
- `scripts/verify.sh`: shared foundation checks, host-independent contracts, real loopback multipart PHP tests, translation integrity, deterministic package and allowlist. It does not itself execute installed GF.
- `scripts/package.sh`: atomic explicit-allowlist ZIP, normalized timestamps. No automatic release/deploy.
- `tests/`: isolated and component tests; `.github/workflows/foundation.yml`: matching CI.
- `AGENTS.md`: contributor guidance; no technical enforcement.

Developer prerequisites: POSIX shell, PHP CLI 8.2+, Node.js, Python 3, zip/unzip and standard CLI utilities.

```sh
sh scripts/verify.sh
sh scripts/package.sh
unzip -l dist/gf-native-crop-rotate-dev.zip
```

Optional browser checks require Python, Pillow, Playwright and Chromium:
```sh
python tests/browser_check.py
python tests/browser_decode_budget.py
python tests/browser_crop_selection.py
python tests/browser_rotation_regression.py
python tests/browser_optimization.py
python tests/browser_rerender.py
python tests/browser_reset.py
python tests/browser_recovery.py
```

The optional native component regression executes only checksum-matching Gravity Forms 3.1.1.1 JS components in an offline synthetic DOM; it stops before transport:
```sh
python tests/browser_native_submission.py /private/gf.zip /private/official-reference.zip /local/jquery.min.js
```
This does not execute a vendor PHP bootstrap or emulate license validation. Use only authorized source assets; no redistribution or execution of the held modified entrypoint. For genuine qualification, the existing trusted lab branch uses an authorized disposable host, restricted environment secrets, exact subject packaging and real browser/Entry readback. The lab README describes prerequisites and scope; fixture IDs and test outcomes are not assumed universal.

## Packaging and rights

The development version and Update URI are in the PHP header; GitHub auto-updates are not implemented. The normal development package contains PHP, JS, Persian MO and this README only. The explicit release mode uses consumer-safe documentation and the Owner-selected LICENSE. No vendor library or proprietary ZIP is packaged. Verify the exact commit, archive checksum and runtime member identity before using evidence across packaging revisions.

**License: GPL-2.0-or-later.** The Owner authorized first public release v0.1.1 on 2026-12-16, subject to final qualification and distribution rights. Other products and vendor assets are not included or relicensed. No release tag or public package is created by normal packaging or CI. The separately enabled explicit publication workflow is described in [Release engineering](docs/RELEASE.md). Production deployment requires the actual authorized target, relevant completed evidence, and real rights. Do not copy test credentials, vendor distributions, personal photos or production data to this repository, artifacts or logs.
