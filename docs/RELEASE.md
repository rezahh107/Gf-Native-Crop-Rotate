# Release lifecycle (not a public release)

The standalone GFNCR plugin has one version authority: the PHP Version header. The
first public version is a reserved Owner choice; do not automatically promote
0.1.1-dev. For later stable versions use patch/minor/major, calculated with
`python3 scripts/release.py next --previous X.Y.Z --intent patch`. Add the
matching first CHANGELOG heading and truthful notes. Normal source/PR review
and merge are sufficient; no automatic post-release dev bump.

## Prepare and qualify

Update the PHP header and CHANGELOG in a reviewable source change; add the
actual Owner-selected LICENSE before preparing a stable public candidate.
Keep consumer documentation accurate and free of private information; internal
README and lab material are excluded from release archives. No public release
license is chosen by this system. Verify third-party rights before authorization.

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

For the accepted baseline the earlier authentic native installation/upgrade and
legacy preservation remain valid. The new release-shaped ZIP is not asserted
installed. Only the docs and packaging change; runtime bytes are preserved.

## Explicit publish (future authorized mandate only)

The workflow is disabled unless repository variable
GFNCR_PUBLICATION_ENABLED is exactly true. The reserved first public
publication/rights decision must occur before enabling it. This is a one-time
technical enablement, not a recurring approval chain. No credentials beyond
the native short-lived GITHUB_TOKEN. Select Actions > Publish GFNCR (explicit
only), branch main; enter the exact integrated SHA and ZIP digest printed by
its successful Foundation push run. The job checks both, reads the actual
successful run and matching logged candidate identity, and reconstructs the
ZIP using the same builder; it stops if bytes differ. It refuses dev versions,
missing LICENSE, stale runtime evidence, moved Main and collisions.
It uses a draft bound to the exact commit, verifies all three assets by
download, then publishes and retrieves the same assets from the public
unauthenticated consumer URL. A normal push or PR cannot publish.
No public publication has been performed to test this lifecycle.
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
