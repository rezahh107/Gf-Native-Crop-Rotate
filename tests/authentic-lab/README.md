# Authentic GF laboratory — current operational route (2026-12-16)

The authorized disposable Demo route is now operational. Do not execute or rehost the held modified Gravity Forms 3.1.1.1 archive. Historical notes below are retained for provenance, not current provisioning instructions.

- Current accepted runtime subject: `2b8a8f9f79b28ca0bbba09a4ec12dae7a0c28892` (native-upgraded ZIP SHA-256 `4e19ada2adfc70a46812eaa4ae8fc1361ca57cc68340536f836c7e3e89797718`). The README-only product revision `cd5c4796f0ad9cd712dfdceb503a4340f3fa48b4` has byte-identical runtime members; its package is not the installed ZIP.
- Use only a genuine authorized disposable WordPress/GF host, no production data. The existing `gfncr-authentic-qualification` environment is restricted to `lab/authentic-pr2-gf`; three existing Demo secrets are URL, username, password. No secret values in Git, logs, artifacts or screenshots. Host boundary is same-origin.
- The trusted branch push executes the Demo job; the separate manual package job is not the selected path. Keep the product ref pinned; check installed exact runtime identity and build. If the plugin is absent, the native install procedure at [run 49746861071](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49746861071) and [its exact script](https://github.com/rezahh107/Gf-Native-Crop-Rotate/blob/1ca75768f8a0484607d2c32036e761628890f406/tests/authentic-lab/demo-connect.cjs) is retained. The current runner requires the exact already-installed active candidate and never overwrites it.
- Reusable fixture path in `demo-connect.cjs`: without `GFNCR_DEMO_REUSE_TAG` and `GFNCR_DEMO_ONLY_REMAINING`, create a unique synthetic form and public page keyed by Actions run ID/attempt; no hardcoded fixture IDs in the fresh path. Verify exact field schema, disable notifications by empty synthetic definition, use unique receipt key per submission, read actual Entry through authenticated native REST and verify per-field independent hashes. Do not blindly rerun a write. Reuse tag is a bounded recovery option, not a way to claim a fresh fixture. The trusted push workflow selects the fresh fixture path by default, installs Chromium, Firefox and WebKit, and leaves both recovery variables unset. Its restored wiring is inspected, not a new successful runtime run. The same script's fresh fixture and distinct Chromium path and its browser recovery paths have separately passed; an exact full run of the restored combined default is not claimed. The targeted `demo-final-gaps.cjs` remains available for the specific documented historical fixtures, not a general fresh run. No new account or infrastructure needed.
- Reuse independent successful outcomes, not overall job color. Existing precise test source commits and run IDs:
  - 49753457603 (`b3bc4f4`): genuine preview postback and negative original; Entry 2223.
  - 49755429029 (`2b775a8`): anonymous public postback, iframe and modern Ajax; Entries 2224–2226.
  - 49756541485 (`0b7089f`): native temporary retry, FUP 1.5.17 coexistence, Entry 2227, deactivate/reactivate preservation.
  - 49758464451 (`0b85f00`): native REST shape and bytes, not raw database JSON.
  - 49759363746 (`5e98e42`): natural editor save readback and combined invalid runtime rejection.
  - [49762015701](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49762015701) (`6c540ca`): independently provisioned form 24/page 948; Entry 2228 with three DISTINCT hashes; native duplicate 25, export/import 26, natural OFF/ON of form 20. Firefox/WebKit initially NOT_RUN because browser installation was mistakenly changed in the inactive job; the two browsers subsequently passed in 49763305630.
  - [49763305630](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49763305630) (`e69a2e2`): Firefox 141.0 and WebKit 26.0 actual public native submissions, Entries 2229/2230, independent byte readback; mobile viewport, not physical iPhone Safari. Invalid editor save case remained open until the final targeted run.
  - [49764323279](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49764323279) (`b2c9c4b`): interrupted POST before transport created no Entry; new selection and delayed retry produced Entry 2231 with exact bytes. Not a mid-stream transport fault test.
  - [49765268517](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49765268517) (`ea0a9c5`): all targeted remaining assertions PASS. Native report WordPress 7.2, PHP 8.3.37, database 11.4.14, GF 3.1.3. Persian editor validation visible and invalid save produced zero save requests, unchanged schema; same-field invalid FUP opt-in rejected, unchanged schema. Active GFBRC 2.4.2 ALL and NEW actually downloaded four Entries/eight files (Form 24), exact independent hash multiset, no NEW ACK. No GFBRC installation or settings changes in this run.
- Runtime evidence is scoped to GF 3.1.3, the actual installed subject and observed browser versions; record WP/PHP/database where observable, do not infer them from the historical local lab. Distinguish mobile viewport simulation from physical device testing.
- License/publication remain reserved. No proprietary assets are added or published. The following original P1 notes are historical.

# Authentic Gravity Forms P1 laboratory (separate from PR #2)

## Current continuation — 2026-12-15 (NOT_RUN)

The historical licensed-package source below is retained solely as dated evidence. It is not authorized for another run. The workflow now has no GPP checkout or public fallback; automatic vendor execution is removed while provisioning is unresolved. The current immutable subject is `16d10cb33a1b97044950eb5affaef41e78b87324`. The existing WP/MariaDB/WP-CLI/browser setup and sanitized evidence collection are retained. The branch-only manual workflow cannot dispatch until registered on the default branch or given a trusted branch trigger; do not change that before verifying rights and environment restrictions.

The Owner reconfirmed laboratory use of the historical archive on 2026-12-15. Actual byte inspection matched its recorded SHA-256 and ZIP structure, but confirmed modified license-response handling and an alternate management endpoint in the vendor entrypoint. This is a technical integrity issue independent of Owner permission. Do not execute the modified archive or expose it. The hold and hash rejection remain effective. No vendor code has been modified.

A clean, authorized Gravity Forms ZIP must be delivered through a direct HTTPS endpoint restricted to the approved archive. Before enabling the workflow, establish source/license rights, inspect the actual package and expected version/size/SHA-256, trusted exact lab and subject revisions, and configure the existing-repository environment `gfncr-authentic-qualification` restricted to the lab branch (no untrusted PR or fork code). The URL belongs only in environment secret `GFNCR_GF_ZIP_URL`; environment variables `GFNCR_GF_SOURCE_HOST`, `GFNCR_GF_VERSION`, `GFNCR_GF_BYTES`, `GFNCR_GF_SHA256` identify the authorized input. The workflow rejects missing or mismatched inputs and redirects; it never includes licensed bytes in artifacts. A private endpoint is not itself proof of licensing. No source, secret, environment or trigger has been activated by this change.

The three modes now use 50/60/70% crop respectively and 90-degree rotation. The standard readback and each Ajax confirmation receipt bind Entry IDs to different edited hashes, dimensions and incoming native upload observations. Run `node tests/authentic-lab/ajax-oracle-check.cjs` for independent synthetic evidence controls; these do not prove actual GF submissions. Historical exact-run evidence below remains valid only within its original conditions.

## Historical laboratory design and evidence

**Scope:** This is a bounded CI integration harness, independent of the product in Draft PR #2. The **standard postback** proof succeeded on lab commit `2e2c2a034b65a09d118487e3384f08846b09e014` in [Actions run 43020195608](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/43020195608). Later tests are qualified only if their own run/Head succeeds.

## Source and trust boundary

- Target repository: `rezahh107/Gf-Native-Crop-Rotate`.
- Immutable product under test: PR #2 Head `93739dbfa1efc7999bbbd7d063147d3ced3775fe`; checked out in `subject/` and packaged through its existing `scripts/package.sh`.
- Licensed Gravity Forms input: the **already present** Owner-approved exact package in the GPP WU21 repository source, pinned to GPP commit `34fe6da2bde580869d357ddab82b13fbec6bb846`. It is not checked into, uploaded from, re-hosted, or linked directly from this repository. SHA-256 `542f56ae0747f3661d1474996527298027db3fb8ed3e6469a6391aaabf61069b`; size `5300290`. The same Owner-supplied Google Drive original was independently retrieved through the connected Drive service and its bytes were verified locally. Runtime CI must independently verify the GPP-carried bytes again before using them.
- No access tokens, licensed packages, original media, WordPress database or server logs in uploaded artifacts. Evidence upload is a short allowlist of sanitized JSON only. Runner is disposable.
- Workflow runs only for PRs from the named **same-repository lab branch** into main, with read-only GitHub token. No `pull_request_target`, no forked-user execution, no secrets, no production deploy, no merge or release.
- The pre-existing source repository stores a licensed fixture. This work does **not** treat that repo's visibility as a private security boundary or endorse additional licensed material publication. No new public download URL is introduced.

## Reused verified patterns

SRWF: pinned WordPress 6.8.3, MariaDB 11.4.8 and WP-CLI 2.12.0 CI lab; exact package/hash checks. GPP WU21: manifest/package identity, exact-Head audit and no network fallback for proprietary packages. Gravity Notification Manager: actual GF/Flow integration against genuine plugin source. Vazir: real browser test against WordPress + saved state, with strictly scoped evidence.

## Actual test sequence and falsification

1. Verify lab identity, exact PR #2 SHA, pinned GPP source and authentic Gravity Forms archive size/hash/ZIP integrity before install. Build and verify PR2's exact development ZIP; preserve `sh scripts/verify.sh` as a separate check.
2. Install actual WordPress, MariaDB, GF 3.1.1.1 and PR2 `0.1.0-dev` from that ZIP. Record versions/identity.
3. Via real `GFAPI::add_form`, create synthetic native Single File Upload, `gfncrEnabled=true`. Reopen with `GFAPI::get_form` to prove stored field setting; this **does not prove the Form Editor checkbox's save UI**.
4. Real Chromium on an actual WordPress-served page performs an unconfirmed original-file POST bypassing JS interception; require HTTP/visible GF validation rejection and zero Entry.
5. Fresh page performs synthetic PNG selection → clear original input → center crop 50% → rotate 90° → explicit confirmation → actual native file input → real HTTP standard postback.
6. Require GF confirmation, real HTTP multipart POST, server-observed edited filename and marker from `$_FILES['input_1']` and `$_POST` at validation, and `GFAPI::get_entry`-verified one Entry. Compare incoming temporary upload digest, browser edited File digest and on-disk persisted file digest; all must be exact byte matches. Assert 100×200 PNG and same form identity.
7. FAIL if the raw/original submission creates an Entry, confirmation is missing, `$_FILES` is absent, stored bytes/entry are wrong, or runtime cannot be established. No fixture-only green.
8. After that decisive postback proof, create dedicated synthetic pages for legacy `iframe` and modern `ajax` submission methods (the latter via the documented `gform_form_args` filter). Use genuine browser interactions, assert the installed GF rendered method, successful AJAX confirmation and observable HTTP POST, then independently read all three persisted Entries and compare each file's bytes/dimensions against the edited browser File.
9. The Ajax extension must fail if either method is unsupported by actual GF or the edited File fails to persist. In this case report method-specific evidence; do not label a failure `NOT_APPLICABLE` without inspecting real host behavior. Native Form Editor checkbox save via UI, extra client races/retries, GP FUP coexistence and tamper-proof crop provenance remain independent `NOT_PROVEN` until exercised.

**Limit:** Browser marker can be forged; client opt-in is not tamper-proof proof of physical user cropping. The unconfirmed negative control is narrower: does the real server reject a request with a file but no marker? Mark result accordingly.

## Retained exact standard postback proof (2026-11-11)

Actions run [43020195608](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/43020195608), lab Head `2e2c2a034b65a09d118487e3384f08846b09e014`, subject Head `93739dbfa1efc7999bbbd7d063147d3ced3775fe`:

- Actual WordPress `6.8.3`, PHP `8.2.35`, Gravity Forms `3.1.1.1`, MariaDB `11.4.8`, Chromium `140.0.7339.16`.
- Real browser native POST with synthetic original `400×200` PNG, `827` bytes, SHA-256 `9a5dfe80174455e84132501a2b889440e0f67cb28434043b8fbd1945d7693e87`: server observer saw the file but no marker; `gform_validation` rejected it; no Entry was created.
- Same field, explicit center crop `50%` and manual `90°` rotation: edited native PNG `100×200`, `1091` bytes, SHA-256 `082adfd741ef1e369b91cc756c5702d4a109b2981d8f3c1387a969bc54aa7a58`.
- Actual PHP `$_FILES['input_1']` and server-side confirmation marker were observed. Uploaded temporary file, browser File and stored Entry file matched **exact SHA-256**. Genuine `GFAPI::get_entry(1)`, form ID `1`, field `1`, stored Entry/file dimensions matched. `REAL_GF_EDITED_ENTRY_PASS`.
- Real request evidence: browser observed HTTP multipart POSTs, but Playwright did **not** expose the multipart request body; filename/bytes proof comes from the PHP observer plus persisted file. Do not claim the browser captured the opaque POST bytes.
- The setup exercised `GFAPI::add_form` → `GFAPI::get_form` readback of opt-in; it did **not** exercise the interactive Form Editor Save button.
- Sanitized exact-run evidence: Actions artifact `gfncr-authentic-p1-43020195608-1`. Contains JSON only, no licensed package, real user data or image bytes.

## Local developer commands (requires actual installed host)

`sh scripts/verify.sh` remains independent of licensed assets. The authentic integration workflow does not run in the present assistant container (no MySQL or required PHP extension). Reproduce by running the trusted workflow in an authorized GitHub runner. Do not invoke the browser harness against a mock HTML substitute and call it authentic. The runner's step conclusions, logs and sanitized JSON determine its actual result.

### Remote official Demo preflight (2026-12-15)

The public checksum manifest reachability probe succeeded for GF 3.1.1.1 (1094 records) and 3.1.0.4 (1093 records); the public Demo landing page returned HTTP 403. This does not establish access to a provisioned Demo. The temporary public-source workflow was removed after its observed run; evidence is Actions run 49613679428. The held vendor archive was not executed.

The existing qualification workflow now includes a bounded trusted-branch push preflight for an authorized, disposable Demo only. Before configuring secrets, restrict the existing qualification environment to the dedicated lab branch. Add GFNCR_DEMO_URL (HTTPS WordPress base URL, not a login token), GFNCR_DEMO_USERNAME and GFNCR_DEMO_PASSWORD as environment secrets for a disposable authorized account; never use production credentials. Login and read-only observation of active GF/version and the native plugin upload UI are the only remote operations in the preflight. It fails on missing configuration, denied access, different-origin requests or missing expected controls. No raw page data, credentials, trace or session state are published. Success is a connectivity/capability observation, not product qualification. The existing private package path remains manual-only, subject to all previous source rights and integrity constraints. No changes to main, live WordPress, or vendor archives.

## 0.1.1-dev accepted bounded upgrade and reusable next path

Run [49770125393](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49770125393) passed on lab `cd1130f800fceae7ed1e6b7fdb66e4cfc03878ef` and runtime `2b8a8f9f79b28ca0bbba09a4ec12dae7a0c28892`: native ZIP upgrade, PHP/JS/MO readback, legacy form 27 Entry 2232 preserved before and after upgrade and opt-in, new submissions in Chromium/Firefox/WebKit. Active FUP 1.5.17, PersianGravity 5.0.0, Gravity Flow 3.1.0, GFBRC 2.4.2; actual GF 3.1.3. Tested ZIP SHA-256 `4e19ada2adfc70a46812eaa4ae8fc1361ca57cc68340536f836c7e3e89797718`. The current routine Demo path uses documentation descendant `cd5c4796f0ad9cd712dfdceb503a4340f3fa48b4`, whose PHP, JS and MO were verified byte-identical to the installed runtime.

Restored default: fresh synthetic fixture qualification via `demo-connect.cjs`, now checking installed PHP, JS and MO independently against the pinned checkout before fixture mutation. The exact executed upgrade script remains intact for future intentional upgrades. Do not rerun it against already upgraded state. The restored routine wiring is inspected/read back, not claimed as a new successful integration run. No redundant browser/host suite was triggered just to restore this path. The earlier held vendor source/manual package path remains held and unused.

## Historical upgrade setup (executed as above)

The existing trusted Demo workflow now selects `demo-upgrade.cjs` for a deliberately bounded upgrade from the installed 0.1.0-dev baseline to exact product `2b8a8f9f79b28ca0bbba09a4ec12dae7a0c28892`. It verifies foundation and differential real-browser preview behavior before touching the host; records a synthetic legacy Entry with native URL and FUP array plus file hashes before overwrite; performs native WordPress upload/replace, verifies the active version, served JS and native PHP/MO readback when available; checks legacy values and field settings before/after enabling; and submits through all three browser families on the same form. No credentials, real data or vendor archives are retained. The upgrade refuses to overwrite an unexpected installed version or ambiguous prior fixture. Do not blindly rerun after an upgrade; reconcile actual installed state first. The exact run has completed successfully as recorded above; the fresh-fixture routine path is restored.
