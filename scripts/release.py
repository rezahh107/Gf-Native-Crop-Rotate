#!/usr/bin/env python3
"""GFNCR release lifecycle. Only the explicit publish command may mutate GitHub."""
import argparse
import gettext
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile

REPO = "rezahh107/Gf-Native-Crop-Rotate"
ROOT = Path(__file__).resolve().parents[1]
PHP = "gf-native-crop-rotate.php"
RUNTIME = (PHP, "assets/js/handoff.js", "languages/gf-native-crop-rotate-fa_IR.mo")
PREFIX = "gf-native-crop-rotate/"
VERSION = re.compile(r"(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-dev)?")
HEADER = re.compile(rb"(?m)^([ \t]*\*[ \t]*Version:[ \t]*)([^\r\n]+)(\r?)$")
SHA = re.compile(r"[0-9a-f]{40}")
DIGEST = re.compile(r"[0-9a-f]{64}")
LAB = ".github/workflows/gfncr-authentic-p1.yml"
FOUNDATION = ".github/workflows/foundation.yml"


class Hold(RuntimeError):
    pass


def require(condition, message):
    if not condition:
        raise Hold(message)


def command(*args, cwd=ROOT, timeout=120):
    return subprocess.check_output(args, cwd=cwd, timeout=timeout)


def git(*args, root=ROOT):
    return command("git", *args, cwd=root).decode().strip()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def header(data):
    matches = HEADER.findall(data)
    require(len(matches) == 1, "PHP version header must be unique")
    version = matches[0][1].decode()
    require(VERSION.fullmatch(version), "invalid version: expected X.Y.Z or X.Y.Z-dev")
    return version


def stable_tuple(version):
    require(VERSION.fullmatch(version) and not version.endswith("-dev"), "stable version required")
    return tuple(map(int, version.split(".")))


def next_version(previous, intent):
    a, b, c = stable_tuple(previous)
    require(intent in ("major", "minor", "patch"), "unknown version intent")
    return ".".join(map(str, {"major": (a+1, 0, 0), "minor": (a, b+1, 0), "patch": (a, b, c+1)}[intent]))


def normalized_php(data):
    header(data)
    return HEADER.sub(rb"\g<1>VERSION\g<3>", data)


def notes(root, version):
    text = (root / "CHANGELOG.md").read_text(encoding="utf-8")
    headings = list(re.finditer(r"(?m)^## \[([^\]]+)\]\s*$", text))
    require(headings and headings[0][1] == version, "changelog head does not match PHP version")
    versions = [m[1] for m in headings]
    require(len(versions) == len(set(versions)) and all(VERSION.fullmatch(v) for v in versions),
            "invalid or duplicate changelog version")
    body = text[headings[0].end():headings[1].start() if len(headings)>1 else len(text)].strip()
    require(body, "release notes are empty")
    return body


def source_bytes(root, commit, path):
    return command("git", "show", f"{commit}:{path}", cwd=root)


def source_identity(root):
    require(not git("status", "--porcelain", "--untracked-files=no", root=root), "tracked source is dirty")
    return git("rev-parse", "HEAD", root=root), git("rev-parse", "HEAD^{tree}", root=root)


def package_members(root, production):
    members = {PREFIX+p: (root/p).read_bytes() for p in RUNTIME}
    members[PREFIX+"README.md"] = (root/"docs/RELEASE_README.md").read_bytes()
    if production:
        license_file = root/"LICENSE"
        require(license_file.is_file() and license_file.stat().st_size > 0, "Owner-selected LICENSE missing")
        members[PREFIX+"LICENSE"] = license_file.read_bytes()
    return members


def check_zip(path, members):
    with zipfile.ZipFile(path) as archive:
        entries = archive.infolist()
        require(len(entries) == len(members) and set(archive.namelist()) == set(members),
                "archive members missing, extra, duplicate or unsafe")
        require(archive.testzip() is None, "corrupt archive")
        for item in entries:
            require(not item.is_dir() and (item.external_attr >> 16 & 0o170000) in (0, 0o100000),
                    "archive contains nonregular file")
            require(archive.read(item) == members[item.filename], "archive member mismatch: "+item.filename)
    return sha(path.read_bytes())


class GitHub:
    def __init__(self):
        require(os.environ.get("GITHUB_REPOSITORY") == REPO, "wrong repository")
        self.base = "repos/"+REPO

    def api(self, endpoint, *args):
        return json.loads(command("gh", "api", self.base+"/"+endpoint, *args))

    def pages(self, endpoint):
        pages = self.api(endpoint, "--paginate", "--slurp")
        result = []
        for page in pages:
            if isinstance(page, dict):
                key = "workflow_runs" if "workflow_runs" in page else "jobs"
                page = page[key]
            require(isinstance(page, list), "unexpected paginated response")
            result.extend(page)
        return result

    def main(self):
        return self.api("git/ref/heads/main")["object"]["sha"]

    def tags(self):
        return {r["name"]: r["commit"]["sha"] for r in self.pages("tags?per_page=100")}

    def releases(self):
        return self.pages("releases?per_page=100")

    def assets(self, release):
        return self.pages(f"releases/{release['id']}/assets?per_page=100")

    def read_asset(self, asset):
        return command("gh", "api", self.base+f"/releases/assets/{asset['id']}",
                       "-H", "Accept: application/octet-stream", "--allow-escape-sequences")

    def create(self, manifest, body):
        return self.api("releases", "-X", "POST", "-f", "tag_name=v"+manifest["version"],
                        "-f", "target_commitish="+manifest["source"], "-f", "name=GFNCR "+manifest["version"],
                        "-f", "body="+body, "-F", "draft=true", "-F", "prerelease=false")

    def upload(self, release, path):
        # No --clobber. Any ambiguous write stops; next invocation rereads.
        command("gh", "release", "upload", release["tag_name"], str(path), "--repo", REPO)

    def publish(self, release):
        return self.api(f"releases/{release['id']}", "-X", "PATCH", "-F", "draft=false")

    def public_asset(self, tag, name, size):
        # Public, unauthenticated consumer path. No credentials sent.
        url = f"https://github.com/{REPO}/releases/download/{tag}/{name}"
        with urllib.request.urlopen(url, timeout=60) as response:
            return response.read(size+1)

    def lab_evidence(self, record):
        run = self.api(f"actions/runs/{record['run_id']}")
        require(run["head_sha"] == record["lab_head"] and run["head_branch"] == "lab/authentic-pr2-gf"
                and run["path"].split("@")[0] == LAB and run["conclusion"] == "success"
                and run["event"] == "push", "authentic lab run missing or not successful")
        jobs = self.pages(f"actions/runs/{record['run_id']}/jobs?per_page=100")
        require(any(j["name"] == "Authorized remote WordPress / GF connection" and j["conclusion"] == "success"
                    and any(s["name"] == record["step"] and s["conclusion"] == "success"
                            for s in j["steps"]) for j in jobs), "authentic lab consumer step not successful")

    def candidate_evidence(self, run_id, source, expected_digest, event, production):
        run = self.api(f"actions/runs/{run_id}")
        require(run["head_sha"] == source and run["event"] == event
                and run["conclusion"] == "success" and run["path"].split("@")[0] == FOUNDATION
                and (event != "push" or run["head_branch"] == "main"), "Foundation run identity mismatch")
        jobs = self.pages(f"actions/runs/{run_id}/jobs?per_page=100")
        records = []
        for job in jobs:
            if job["name"] != "PHP lint, bootstrap and package" or job["conclusion"] != "success":
                continue
            if not any(s["name"] == "Qualify exact release package without publication" and s["conclusion"] == "success"
                       for s in job["steps"]):
                continue
            # gh output is captured as bytes, not printed to a terminal.
            logs = command("gh", "api", self.base+f"/actions/jobs/{job['id']}/logs",
                           "--allow-escape-sequences").decode()
            for line in logs.splitlines():
                if "GFNCR_CANDIDATE " in line:
                    try:
                        data = json.loads(line.split("GFNCR_CANDIDATE ", 1)[1])
                    except ValueError:
                        continue
                    if data.get("source") == source:
                        records.append(data)
        require(len(records) == 1 and records[0]["sha256"] == expected_digest
                and records[0]["production_shaped"] is production, "exact logged candidate identity missing or ambiguous")
        return records[0]

    def foundation(self, source, expected_digest):
        runs = self.pages(f"actions/workflows/foundation.yml/runs?head_sha={source}&event=push&per_page=100")
        for run in sorted(runs, key=lambda r:r["id"]):
            if (run["head_sha"] != source or run["head_branch"] != "main"
                    or run["event"] != "push" or run["conclusion"] != "success"
                    or run["path"].split("@")[0] != FOUNDATION):
                continue
            try:
                self.candidate_evidence(run["id"], source, expected_digest, "push", True)
                return run["id"]
            except Hold:
                continue
        raise Hold("no exact successful Main qualification with observed ZIP digest")


def qualification(root, api):
    record = json.loads((root/"release-qualification.json").read_text())
    for k in ("runtime_subject", "lab_head"):
        require(SHA.fullmatch(record[k]), "invalid evidence identity")
    require(type(record["run_id"]) is int and record["run_id"] > 0, "invalid evidence run")
    subject = record["runtime_subject"]
    # Reuse runtime proof only for byte identity, or a sole inert PHP header version change.
    for path in RUNTIME:
        tested = source_bytes(root, subject, path)
        current = (root/path).read_bytes()
        if path == PHP:
            require(normalized_php(tested) == normalized_php(current), "PHP runtime changed; requalification required")
        else:
            require(tested == current, path+" changed; requalification required")
    workflow = source_bytes(root, record["lab_head"], LAB).decode()
    require(re.search(r"(?m)^\s+ref:\s*"+subject+r"\s*$", workflow), "lab does not pin runtime subject")
    require(record["step"] in workflow, "lab step not in pinned workflow")
    api.lab_evidence(record)
    evidence = {"runtime_subject": subject, "authentic_run": record["run_id"],
                "scope": record["scope"], "reuse": "runtime bytes identical except PHP Version header if changed"}
    if "package_sha256" in record:
        require(DIGEST.fullmatch(record["package_sha256"]), "invalid installed package digest")
        evidence["tested_zip_sha256"] = record["package_sha256"]
    return evidence


def prepare(root, out, api, production=False):
    source, tree = source_identity(root)
    version = header((root/PHP).read_bytes())
    # No second active version authority; internal README historical versions are not mirrors.
    consumer = (root/"docs/RELEASE_README.md").read_text()
    require(not re.search(r"docs\.google\.com|drive\.google\.com|Entry \d+|/actions/runs/", consumer),
            "internal evidence reference in consumer README")
    require(not re.search(r"(?m)^Version:", consumer), "unexpected consumer version mirror")
    if production:
        stable_tuple(version)
    release_notes = notes(root, version)
    evidence = qualification(root, api)
    for public_text in (release_notes, evidence["scope"]):
        require(not re.search(r"docs\.google\.com|drive\.google\.com|Entry \d+|/actions/runs/", public_text),
                "internal evidence reference in public notes or scope")
    members = package_members(root, production)
    for name, data in members.items():
        relative = name.removeprefix(PREFIX)
        source_path = "docs/RELEASE_README.md" if relative == "README.md" else relative
        require(source_bytes(root, source, source_path) == data, "untracked or changed member: "+source_path)
    out.mkdir(parents=True, exist_ok=False)
    filename = "gf-native-crop-rotate-"+version+".zip"
    archive = out/filename
    command("sh", "scripts/package.sh", str(archive), "release" if production else "release-preview", cwd=root)
    digest = check_zip(archive, members)
    if "tested_zip_sha256" in evidence:
        evidence["exact_zip_installed"] = digest == evidence["tested_zip_sha256"]
    manifest = {"schema": 1, "product": "GF Native Crop & Rotate", "version": version,
                "source": source, "tree": tree, "filename": filename, "sha256": digest,
                "size": archive.stat().st_size, "members": {p:sha(b) for p,b in sorted(members.items())},
                "qualification": evidence, "builder": sha((root/"scripts/package.sh").read_bytes()),
                "zip_tool": next(line.strip() for line in command("zip", "-v", cwd=root).decode().splitlines()
                                 if line.startswith("This is Zip")),
                "production_shaped": production}
    (out/"SHA256SUMS.txt").write_text(digest+"  "+filename+"\n")
    (out/"manifest.json").write_text(json.dumps(manifest, sort_keys=True, indent=2)+"\n")
    return manifest, release_notes


def release_state(api, manifest, body):
    tag = "v"+manifest["version"]
    tags = api.tags()
    releases = api.releases()
    matches = [r for r in releases if r["tag_name"] == tag]
    require(len(matches) <= 1, "duplicate release identity")
    release = matches[0] if matches else None
    if tag in tags:
        require(tags[tag] == manifest["source"], "conflicting tag source")
        require(release is not None, "orphan tag: hold, no automatic adoption")
    if release:
        require(release["target_commitish"] == manifest["source"] and release["body"] == body
                and release["name"] == "GFNCR "+manifest["version"] and not release["prerelease"],
                "existing release identity conflicts")
        require(release["draft"] or tag in tags, "published release missing exact tag")
    # Existing public stable release determines legal next version. First release has no predecessor.
    older = [stable_tuple(r["tag_name"][1:]) for r in releases
             if not r["draft"] and not r["prerelease"] and r["tag_name"] != tag
             and r["tag_name"].startswith("v") and VERSION.fullmatch(r["tag_name"][1:])
             and not r["tag_name"].endswith("-dev")]
    if older:
        last = ".".join(map(str,max(older)))
        require(manifest["version"] in {next_version(last,i) for i in ("major","minor","patch")},
                "version is not next stable patch/minor/major")
    return release


def observe_created_draft(api, manifest, body, expected_id):
    """Retry reads only after an acknowledged create; never repeat creation."""
    for delay in (0, 1, 2, 4):
        if delay:
            time.sleep(delay)
        current = release_state(api, manifest, body)
        if current is None:
            continue
        require(current["id"] == expected_id and current["draft"], "created draft identity changed")
        return current
    raise Hold("acknowledged draft not yet visible; read back remote state before retry")


def check_assets(api, release, out, manifest, complete):
    expected = {manifest["filename"], "SHA256SUMS.txt", "manifest.json"}
    assets = api.assets(release)
    actual = {a["name"]: a for a in assets}
    require(len(actual) == len(assets) and set(actual) <= expected, "conflicting release asset names")
    if complete:
        require(set(actual) == expected, "incomplete release assets")
    for name, asset in actual.items():
        local = (out/name).read_bytes()
        require(asset["state"] == "uploaded" and asset["size"] == len(local)
                and api.read_asset(asset) == local, "release asset bytes conflict: "+name)
    return expected-set(actual)


def publish_candidate(api, out, manifest, notes_text, expected_source, expected_digest):
    require(manifest["production_shaped"], "development package cannot publish")
    require(sha((out/manifest["filename"]).read_bytes()) == manifest["sha256"], "local package changed before publish")
    stable_tuple(manifest["version"])
    require(manifest["source"] == expected_source and api.main() == expected_source, "integrated source moved")
    require(manifest["sha256"] == expected_digest, "rebuilt ZIP differs from qualified digest")
    run = api.foundation(expected_source, expected_digest)
    manifest["foundation_run"] = run
    (out/"manifest.json").write_text(json.dumps(manifest, sort_keys=True, indent=2)+"\n")
    body = notes_text+"\n\nSource: "+expected_source+"\nZIP SHA-256: "+expected_digest+"\n"
    release = release_state(api, manifest, body)
    if release is None:
        require(api.main() == expected_source, "Main moved before draft creation")
        receipt = api.create(manifest, body)
        release = observe_created_draft(api, manifest, body, receipt["id"])
    current = release_state(api, manifest, body)
    require(current is not None and current["id"] == release["id"], "draft identity moved")
    if release["draft"]:
        for name in sorted(check_assets(api, release, out, manifest, False)):
            current = release_state(api, manifest, body)
            require(current["id"] == release["id"] and current["draft"] and api.main() == expected_source,
                    "draft or Main changed before upload")
            if name in check_assets(api, current, out, manifest, False):
                api.upload(current, out/name)
        current = release_state(api, manifest, body)
        require(current and current["id"] == release["id"] and current["draft"], "draft changed")
        check_assets(api, current, out, manifest, True)
        require(api.main() == expected_source, "Main moved before publication")
        api.publish(current)
    # Any failure beyond this point is potentially PUBLISHED_NOT_VERIFIED; never delete/overwrite.
    current = release_state(api, manifest, body)
    require(current and not current["draft"] and api.tags().get(current["tag_name"]) == expected_source,
            "publication readback incomplete")
    check_assets(api, current, out, manifest, True)
    for name in (manifest["filename"], "SHA256SUMS.txt", "manifest.json"):
        local = (out/name).read_bytes()
        require(api.public_asset(current["tag_name"], name, len(local)) == local,
                "public consumer readback mismatch: "+name)
    print("PUBLISHED_AND_VERIFIED", current["tag_name"], expected_digest)


def recover(root, api, version, out):
    """Retrieve a published stable package, even when Main has advanced. No writes to GitHub."""
    stable_tuple(version)
    tag = "v"+version
    releases = [item for item in api.releases() if item["tag_name"] == tag]
    require(len(releases) == 1 and not releases[0]["draft"] and not releases[0]["prerelease"],
            "published stable release not found")
    release = releases[0]
    source = api.tags().get(tag, "")
    require(SHA.fullmatch(source) and release["target_commitish"] == source, "published source/tag mismatch")
    filename = "gf-native-crop-rotate-"+version+".zip"
    names = {filename, "SHA256SUMS.txt", "manifest.json"}
    assets = api.assets(release)
    by_name = {asset["name"]:asset for asset in assets}
    require(len(assets) == len(names) and set(by_name) == names, "published assets missing or conflicting")
    data = {}
    for name in sorted(names):
        asset = by_name[name]
        require(asset["state"] == "uploaded" and type(asset["size"]) is int and asset["size"] > 0,
                "invalid published asset state")
        data[name] = api.public_asset(tag, name, asset["size"])
        require(len(data[name]) == asset["size"], "published asset size mismatch")
    manifest = json.loads(data["manifest.json"])
    require(manifest["schema"] == 1 and manifest["version"] == version
            and manifest["source"] == source and manifest["filename"] == filename
            and manifest["production_shaped"] is True
            and manifest["tree"] == git("rev-parse", source+"^{tree}", root=root)
            and manifest["size"] == len(data[filename]), "published manifest identity mismatch")
    digest = sha(data[filename])
    require(manifest["sha256"] == digest and data["SHA256SUMS.txt"] == (digest+"  "+filename+"\n").encode(),
            "published checksum mismatch")
    members = {PREFIX+p:source_bytes(root, source, p) for p in (*RUNTIME,"LICENSE")}
    members[PREFIX+"README.md"] = source_bytes(root, source, "docs/RELEASE_README.md")
    require(header(members[PREFIX+PHP]) == version
            and manifest["members"] == {p:sha(b) for p,b in members.items()}, "published member identity mismatch")
    out.parent.mkdir(parents=True, exist_ok=True)
    require(not out.exists(), "recovery destination already exists")
    with tempfile.TemporaryDirectory(dir=out.parent) as temp:
        stage = Path(temp)/"recovered"
        stage.mkdir()
        for name, content in data.items():
            (stage/name).write_bytes(content)
        require(check_zip(stage/filename,members) == digest, "recovered archive validation failed")
        # Never replace an existing destination; a new directory is reserved atomically.
        out.mkdir()
        for name in sorted(names):
            (stage/name).rename(out/name)
    print("RECOVERED_VERIFIED", tag, source, digest)
    return manifest


def publication_context(env, version, source, digest):
    stable_tuple(version)
    require(source and SHA.fullmatch(source) and digest and DIGEST.fullmatch(digest),
            "exact integrated source and qualified ZIP digest required")
    require(env.get("GITHUB_REPOSITORY") == REPO and env.get("GITHUB_SHA") == source,
            "wrong publication repository or event SHA")
    event, ref = env.get("GITHUB_EVENT_NAME"), env.get("GITHUB_REF")
    if event == "workflow_dispatch":
        require(ref == "refs/heads/main" and env.get("GFNCR_PUBLICATION_ENABLED") == "true",
                "manual publication not enabled")
    elif event == "push":
        require(ref == f"refs/heads/publish/v{version}/{source}/{digest}",
                "publication ref must bind version, exact integrated SHA and qualified ZIP digest")
    else:
        raise Hold("publication requires an explicit supported trigger")


def verify_release_metadata(root, version, production):
    php = (root/PHP).read_text(encoding="utf-8")
    assets = re.findall(r"wp_enqueue_script\(\s*'gfncr-handoff'.*?,\s*'([^']+)'\s*,\s*true\s*\)", php)
    require(assets == [version], "asset cache version mismatch")
    base = root/"languages/gf-native-crop-rotate-fa_IR"
    with base.with_suffix(".mo").open("rb") as stream:
        require(gettext.GNUTranslations(stream).info().get("project-id-version") == "GF Native Crop & Rotate "+version,
                "compiled translation version mismatch")
    require(("Project-Id-Version: GF Native Crop & Rotate "+version+"\\n") in base.with_suffix(".po").read_text(encoding="utf-8"),
            "translation source version mismatch")
    if production:
        require(re.search(r"(?m)^\s*\*\s*License:\s*GPL-2\.0-or-later\s*$", php),
                "Owner-selected GPL-2.0-or-later metadata missing")
        require("GPL-2.0-or-later" in (root/"docs/RELEASE_README.md").read_text(),
                "consumer license grant missing")
        require((root/"LICENSE").read_text().startswith("GNU GENERAL PUBLIC LICENSE\nVersion 2, June 1991"),
                "GPL license text missing")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["prepare", "publish", "next", "evidence", "recover", "version"])
    parser.add_argument("--out", type=Path)
    parser.add_argument("--source")
    parser.add_argument("--digest")
    parser.add_argument("--previous")
    parser.add_argument("--intent")
    parser.add_argument("--version")
    parser.add_argument("--run", type=int)
    parser.add_argument("--event", choices=["push","pull_request"], default="push")
    parser.add_argument("--production", action="store_true")
    args = parser.parse_args()
    if args.mode == "next":
        print(next_version(args.previous, args.intent))
        return
    if args.mode == "version":
        print(header((ROOT/PHP).read_bytes()))
        return
    api = GitHub()
    if args.mode == "evidence":
        require(args.run and args.source and SHA.fullmatch(args.source) and args.digest and DIGEST.fullmatch(args.digest),
                "exact run, source and digest required")
        api.candidate_evidence(args.run, args.source, args.digest, args.event, args.production)
        print("EXACT_CI_EVIDENCE_READBACK_PASS", args.run, args.source, args.digest)
        return
    require(args.out is not None and not args.out.exists(), "new output directory required")
    if args.mode == "recover":
        require(args.version, "published version required")
        recover(ROOT, api, args.version, args.out.resolve())
        return
    version = header((ROOT/PHP).read_bytes())
    production = not version.endswith("-dev")
    verify_release_metadata(ROOT, version, production)
    if args.mode == "publish":
        publication_context(os.environ, version, args.source, args.digest)
        require(production, "dev version cannot publish")
    manifest, release_notes = prepare(ROOT, args.out.resolve(), api, production)
    print("GFNCR_CANDIDATE "+json.dumps(manifest, sort_keys=True))
    if args.mode == "publish":
        publish_candidate(api, args.out.resolve(), manifest, release_notes, args.source, args.digest)


if __name__ == "__main__":
    try:
        main()
    except (Hold, OSError, ValueError, KeyError, subprocess.SubprocessError, zipfile.BadZipFile) as exc:
        print("HOLD / read back remote state before retry: "+str(exc), file=sys.stderr)
        sys.exit(1)
