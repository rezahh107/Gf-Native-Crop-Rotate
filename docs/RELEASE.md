# Release lifecycle

The standalone GFNCR plugin has one version authority: the PHP Version header. The
first public version v0.1.1 and GPL-2.0-or-later were expressly authorized by the Owner on 2026-12-16, subject to rights and exact qualification. Future release intent must remain explicit. For later stable versions use patch/minor/major, calculated with
`python3 scripts/release.py next --previous X.Y.Z --intent patch`. Add the
matching first CHANGELOG heading and truthful notes. Normal source/PR review
and merge are sufficient; no automatic post-release dev bump.

## Prepare and qualify

Update the PHP header and CHANGELOG in a reviewable source change; add the
actual Owner-selected LICENSE before preparing a stable public candidate.
Keep consumer documentation accurate and free of private information; internal
README and lab material are excluded from release archives. The authorized license is GPL-2.0-or-later; other license choices are not inferred. Verify third-party rights before authorization.

Foundation checks run on the exact PR head and integrated Main. They use the
canonical builder and validate the actual release-shaped archive; no unreleased
ZIP is uploaded to public Actions artifacts. The manifest in the
GFNCR_CANDIDATE log records commit/tree, version, ZIP size/hash, member hashes,
builder identity and bounded authentic runtime evidence. Keep that run reference.
Existing runtime evidence is reused only for identical PHP/JS/MO apart from the
inert PHP Version header; changes to runtime require the actual authorized lab
and an updated release-qualification.json with its pinned tested subject, lab
commit, successful real-consumer step and accurate scope. The script checks
GitHub run/job identity and the pinned lab workflow; the specialist must inspect
the actual evidence and establish installed identity and affected behavior.
Do not promote a generic successful run as runtime proof. New metadata or
package behavior requiring a real host smoke must be exercised before publication.

For v0.1.1 the exact licensed release ZIP was actually installed via native WordPress upgrade on the existing disposable Demo, with PHP/JS/MO readback and native cropped image Entry persistence. [Run 49784054046](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49784054046), subject `be7aea672dc4946c0d105bdf4dd24fc92c4e0161`, ZIP SHA-256 `c1388dd22c02403df2900347a618af8f5cbafe8f6a0d7e491974a9b9d58699f3`. The prior broad bounded acceptance is retained for unchanged behavior; a targeted stable-package smoke replaced unnecessary full regression. The first attempt failed on HTTP 503 before mutation (49783787698); bounded retry applied only to safe reads. The record now binds the observed stable ZIP and its scoped proof.

## Explicit publish (future authorized mandate only)

The manual dispatch route remains disabled unless repository variable
GFNCR_PUBLICATION_ENABLED is exactly true. An equivalent explicit executor
route is an authorized push of the exact qualified Main commit to a ref named
publish/vVERSION/COMMIT_SHA/ZIP_SHA256. This is not a normal feature push or
merge and cannot publish an arbitrary branch or changed Main. It is supported
because the connected GitHub executor can create/update branch refs but cannot
manually dispatch workflows or set repository variables. The publication
script binds the actual push event and ref, version, source, digest, license
metadata and successful exact Main run. The two routes share publication
logic and a single concurrency group. Do not create the publication ref
without a valid release mandate and actual rights. No credentials beyond
the native short-lived GITHUB_TOKEN. Select Actions > Publish GFNCR (explicit
only), branch main; enter the exact integrated SHA and ZIP digest printed by
its successful Foundation push run. The job checks both, reads the actual
successful run and matching logged candidate identity, and reconstructs the
ZIP using the same builder; it stops if bytes differ. It refuses dev versions,
missing LICENSE, stale runtime evidence, moved Main and collisions.
It uses a draft bound to the exact commit, verifies all three assets by
download, then publishes and retrieves the same assets from the public
unauthenticated consumer URL. A normal push or PR cannot publish.
Release qualification before first publication used only nonpublishing tests. A real release uses the same logic; a separate read-only recovery job retrieves and validates the actual public assets after success.
The workflow serializes publication jobs without cancellation of a running job.
External administrators are not covered by this concurrency control; enable
GitHub immutable releases if available before first publication (actual setting
not yet verified). No custom signing or SBOM: the small plugin bundles no
third-party runtime library. Native immutable-release attestation, if enabled,
is preferred. Checksums prove integrity, not origin by themselves.

## Recover

If an effect fails or times out, inspect actual tag/release/assets before retry.
Retry the same exact qualified source and digest only if still the intended
authorized candidate. A matching incomplete draft can resume missing assets;
different content, orphan tag, wrong source or unexpected assets stops the
operation. Never force tags, clobber assets, delete releases or silently reuse
a conflicting version. A published matching release may be read back and
verified without mutating it. If Main moved after publication, inspect/download
the existing release directly rather than publish the newer Main under the
old version. If verification fails after publication, report PUBLISHED_NOT_VERIFIED;
do not erase history. Correct defects with a successor release. For recovery
download the named plugin ZIP (not GitHub's automatic source archive) and
SHA256SUMS.txt and manifest.json from the verified release; compare SHA-256 and
manifest identity before installing. The specialist can perform this in one
read-only operation from a full clone with authenticated gh:

```sh
GITHUB_REPOSITORY=rezahh107/Gf-Native-Crop-Rotate python3 scripts/release.py recover --version X.Y.Z --out /new/recovery-directory
```

This works even when Main has advanced; it checks the actual public assets,
source tree, checksum and every ZIP member, without changing any GitHub state. See the consumer README for data-safe
WordPress recovery. Private delivery of the accepted development baseline is
a separate completed operation and is not public publication.

## Release-system engineering qualification (2026-12-16)

- [Initial PR qualification 49777759641](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49777759641): 13 contract tests and exact release preview passed.
- [Adapter discriminator 49778191793](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49778191793): 15 lifecycle tests and preview passed; real job log read initially failed because gh refuses terminal escape sequences. Fixed by capturing raw output without terminal rendering.
- [Successful affected-path qualification 49778414651](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49778414651), exact subject `b0e761e800242561d447bec8d0f6d941baf7d480`: 15 contract tests, actual nonpublishing package and authenticated read-only CI log retrieval passed. Temporary probe removed after observation; no historical probe dependency in routine Foundation. Preview ZIP SHA-256 `71bf8769e792ac411f2fff7ad10e651ad810d3b5ef15a459ac3aa6b52e29e731`, 14454 bytes. This is the consumer-documentation preview, not the previously delivered private ZIP. The three runtime members were identical to the accepted authentic runtime subject. No product ZIP uploaded to Actions artifacts. Synthetic external effects exercised first publication, recovery and conflicting attempts; real public mutation/consumer delivery remains unexercised by design.

## First official release execution — 2026-12-16

Published [v0.1.1](https://github.com/rezahh107/Gf-Native-Crop-Rotate/releases/tag/v0.1.1) under GPL-2.0-or-later. Tag points to exact integrated commit `ef951549df814ab1043103d43c373c39233d9030`; release ID 484683676; installable ZIP 21323 bytes, SHA-256 `c1388dd22c02403df2900347a618af8f5cbafe8f6a0d7e491974a9b9d58699f3`. [Exact Main Foundation 49784775201](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49784775201) passed 17 lifecycle tests and bound the ZIP to the authentic installed package. [Real publication and public recovery 49784916381](https://github.com/rezahh107/Gf-Native-Crop-Rotate/actions/runs/49784916381) passed on attempt 2. Attempt 1 acknowledged creation of the exact draft but the immediate list read did not see it; no tag or asset was created at that point. Read back the matching draft and resumed the same run without creating a second release or overwriting anything. The published tag and all three public assets matched; a separate read-only recovery job downloaded and validated them against the tag's source tree and member hashes. GitHub reported immutable=false for this release; script-level no-clobber/no-force behavior is not platform-enforced immutability. No operational deployment. Subsequent Main-only release-engineering maintenance must not retag or replace the published package.

## v0.1.2 first-use qualification

Exact runtime subject `70db4137432fa8befa53b274136bb031ff171c62`, package SHA-256 `efa24e64af5c7a71734c278476a564da4cc93b0a9a4b809266d2dd5a974aea9b`; native upgrade/discovery evidence 49790227114 and targeted completion 49791199018 together bind the same ZIP, installed runtime and fixture. The intermediate recovery run 49790769170 hit a form-list lookup timeout, without rewriting the installation or fixture. The successful final step completes only the previously missing native configuration and Entry evidence. Prior v0.1.1 publication and tag are preserved. No production deployment.
