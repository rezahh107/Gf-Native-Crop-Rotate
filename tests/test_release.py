#!/usr/bin/env python3
"""Real canonical builder, Git and ZIP; isolated double only for external GitHub effects."""
import contextlib
import io
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import warnings
import zipfile

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("release", ROOT/"scripts/release.py")
r = importlib.util.module_from_spec(spec)
spec.loader.exec_module(r)


class Remote:
    def __init__(self, source):
        self.source = source
        self.tagmap = {}
        self.items = []
        self.saved = {}
        self.effects = []
        self.qualified = True
        self.lab_ok = True
        self.fail_upload = False
        self.move_after_upload = False
        self.bad_public = False

    def lab_evidence(self, record):
        r.require(self.lab_ok, "stale or missing lab evidence")

    def main(self):
        return self.source

    def tags(self):
        return dict(self.tagmap)

    def releases(self):
        return [dict(i) for i in self.items]

    def assets(self, release):
        return [{"name":name, "id":name, "size":len(data), "state":"uploaded"} for name,data in self.saved.items()]

    def read_asset(self, asset):
        return self.saved[asset["id"]]

    def foundation(self, source, digest):
        r.require(self.qualified and source == self.source, "no exact Main evidence")
        return 81

    def create(self, manifest, body):
        self.effects.append("create")
        item = {"id":1, "tag_name":"v"+manifest["version"], "target_commitish":manifest["source"],
                "name":"GFNCR "+manifest["version"], "body":body, "draft":True, "prerelease":False}
        self.items.append(item)
        return dict(item)

    def upload(self, release, path):
        r.require(path.name not in self.saved, "asset already exists")
        self.saved[path.name] = path.read_bytes()
        self.effects.append("upload:"+path.name)
        if self.move_after_upload:
            self.source = "f"*40
        if self.fail_upload:
            self.fail_upload = False
            raise r.Hold("ambiguous response after asset write")

    def publish(self, release):
        self.effects.append("publish")
        self.items[0]["draft"] = False
        self.tagmap[release["tag_name"]] = release["target_commitish"]

    def public_asset(self, tag, name, size):
        return b"tampered" if self.bad_public else self.saved[name]


class Lifecycle(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)/"source"
        self.root.mkdir()
        for p in (*r.RUNTIME, "README.md", "docs/RELEASE_README.md", "scripts/package.sh"):
            dest = self.root/p
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT/p, dest)
        self.g("init", "-q")
        self.g("config", "user.email", "fixture@example.invalid")
        self.g("config", "user.name", "Fixture")
        self.commit("runtime")
        subject = self.g("rev-parse","HEAD")
        lab = self.root/r.LAB
        lab.parent.mkdir(parents=True)
        lab.write_text("steps:\n  - name: Actual synthetic lab step\n    with:\n      ref: "+subject+"\n")
        self.commit("lab fixture")
        lab_head = self.g("rev-parse","HEAD")
        (self.root/"release-qualification.json").write_text(json.dumps({
            "runtime_subject":subject,"lab_head":lab_head,"run_id":42,
            "step":"Actual synthetic lab step","scope":"fixture only"}))
        php = self.root/r.PHP
        php.write_bytes(r.HEADER.sub(rb"\g<1>1.0.0\g<3>", php.read_bytes()))
        (self.root/"CHANGELOG.md").write_text("# Changelog\n\n## [1.0.0]\n\nFirst version.\n")
        (self.root/"LICENSE").write_text("SYNTHETIC TEST ONLY -- not a real distribution license.\n")
        self.commit("stable candidate")
        self.source = self.g("rev-parse","HEAD")
        self.remote = Remote(self.source)
        self.out = Path(self.temp.name)/"output"

    def g(self,*args):
        return subprocess.check_output(["git",*args],cwd=self.root,text=True).strip()

    def commit(self,message):
        self.g("add",".")
        self.g("commit","-qm",message)

    def prepare(self):
        return r.prepare(self.root,self.out,self.remote,True)

    def publish(self,manifest,notes,digest=None):
        with contextlib.redirect_stdout(io.StringIO()):
            return r.publish_candidate(self.remote,self.out,manifest,notes,self.source,digest or manifest["sha256"])

    def test_first_release_reproducibility_and_exact_retry(self):
        m,n = self.prepare()
        other = self.out.parent/"again"
        m2,_ = r.prepare(self.root,other,self.remote,True)
        self.assertEqual(m,m2)
        self.assertEqual((self.out/m["filename"]).read_bytes(),(other/m["filename"]).read_bytes())
        self.publish(m,n)
        self.assertEqual(self.remote.effects.count("create"),1)
        self.assertEqual(self.remote.effects.count("publish"),1)
        self.assertEqual(self.remote.tagmap,{"v1.0.0":self.source})
        before = list(self.remote.effects)
        self.publish(m,n)
        self.assertEqual(before,self.remote.effects)

    def test_version_contract(self):
        self.assertEqual(r.next_version("1.2.3","patch"),"1.2.4")
        self.assertEqual(r.next_version("1.2.3","minor"),"1.3.0")
        self.assertEqual(r.next_version("1.2.3","major"),"2.0.0")
        for bad in ("1.02.3","1.2","1.2.3-rc1","1.2.3+build"):
            with self.assertRaises(r.Hold):
                r.header(("* Version: "+bad+"X").encode())
        with self.assertRaises(r.Hold):
            r.stable_tuple("1.0.0-dev")

    def test_dev_candidate_and_missing_license(self):
        (self.root/"LICENSE").unlink()
        self.commit("remove synthetic license")
        with self.assertRaises(r.Hold):
            self.prepare()
        php=self.root/r.PHP
        php.write_bytes(r.HEADER.sub(rb"\g<1>1.0.0-dev\g<3>",php.read_bytes()))
        (self.root/"CHANGELOG.md").write_text("## [1.0.0-dev]\n\nDevelopment.\n")
        self.commit("dev candidate")
        m,n=r.prepare(self.root,self.out,self.remote,False)
        with self.assertRaises(r.Hold):
            self.publish(m,n)
        self.assertFalse(self.remote.effects)

    def test_mismatched_changelog(self):
        (self.root/"CHANGELOG.md").write_text("## [2.0.0]\n\nWrong.\n")
        self.commit("wrong notes")
        with self.assertRaises(r.Hold):
            self.prepare()
        self.assertFalse(self.remote.effects)

    def test_stale_runtime_and_missing_lab(self):
        self.remote.lab_ok=False
        with self.assertRaises(r.Hold):
            self.prepare()
        self.remote.lab_ok=True
        p=self.root/r.RUNTIME[1]
        p.write_bytes(p.read_bytes()+b"\n// changed runtime")
        self.commit("changed runtime")
        with self.assertRaises(r.Hold):
            self.prepare()

    def test_dirty_source(self):
        p=self.root/"README.md"
        p.write_text("dirty")
        with self.assertRaises(r.Hold):
            self.prepare()

    def test_wrong_digest_unqualified_moved_main(self):
        m,n=self.prepare()
        with self.assertRaises(r.Hold):
            self.publish(m,n,"0"*64)
        self.remote.qualified=False
        with self.assertRaises(r.Hold):
            self.publish(m,n)
        self.remote.qualified=True
        self.remote.source="a"*40
        with self.assertRaises(r.Hold):
            self.publish(m,n)
        self.assertFalse(self.remote.effects)

    def test_archive_missing_extra_duplicate_and_changed_bytes(self):
        m,_=self.prepare()
        archive=self.out/m["filename"]
        members=r.package_members(self.root,True)
        for variant in ("missing","extra","duplicate","changed","traversal"):
            with zipfile.ZipFile(archive,"w") as z:
                for i,(name,data) in enumerate(members.items()):
                    if variant=="missing" and i==0: continue
                    z.writestr(name,b"wrong" if variant=="changed" and i==0 else data)
                if variant=="extra":z.writestr("extra","bad")
                if variant=="duplicate":
                    with warnings.catch_warnings():
                        warnings.simplefilter("ignore")
                        z.writestr(next(iter(members)),b"bad")
                if variant=="traversal":z.writestr("../bad","bad")
            with self.assertRaises(r.Hold,msg=variant):
                r.check_zip(archive,members)

    def test_existing_tag_and_conflicting_draft(self):
        m,n=self.prepare()
        for value in ("a"*40,self.source):
            self.remote.tagmap={"v1.0.0":value}
            with self.assertRaises(r.Hold):
                self.publish(m,n)
            self.assertFalse(self.remote.effects)
        self.remote.tagmap={}
        self.remote.create(m,"foreign draft")
        self.remote.effects.clear()
        with self.assertRaises(r.Hold):
            self.publish(m,n)
        self.assertFalse(self.remote.effects)

    def test_partial_draft_resume_without_overwrite(self):
        m,n=self.prepare()
        self.remote.fail_upload=True
        with self.assertRaises(r.Hold):
            self.publish(m,n)
        self.assertTrue(self.remote.items[0]["draft"])
        self.assertEqual(len(self.remote.saved),1)
        self.publish(m,n)
        self.assertEqual(self.remote.effects.count("create"),1)
        self.assertEqual(self.remote.effects.count("publish"),1)
        self.assertEqual(len([e for e in self.remote.effects if e.startswith("upload:")]),3)

    def test_tampered_draft_stops(self):
        m,n=self.prepare()
        self.remote.fail_upload=True
        with self.assertRaises(r.Hold):
            self.publish(m,n)
        key=next(iter(self.remote.saved))
        self.remote.saved[key]=b"wrong"
        before=list(self.remote.effects)
        with self.assertRaises(r.Hold):
            self.publish(m,n)
        self.assertEqual(before,self.remote.effects)

    def test_concurrent_main_movement_before_publish(self):
        m,n=self.prepare()
        self.remote.move_after_upload=True
        with self.assertRaises(r.Hold):
            self.publish(m,n)
        self.assertTrue(self.remote.items[0]["draft"])
        self.assertNotIn("publish",self.remote.effects)

    def test_public_failure_never_erases_history(self):
        m,n=self.prepare()
        self.remote.bad_public=True
        with self.assertRaises(r.Hold):
            self.publish(m,n)
        self.assertFalse(self.remote.items[0]["draft"])
        self.assertEqual(self.remote.tagmap,{"v1.0.0":self.source})
        self.remote.bad_public=False
        before=list(self.remote.effects)
        self.publish(m,n)
        self.assertEqual(before,self.remote.effects)

    def test_recover_published_after_main_moves_and_reject_corruption(self):
        m,n=self.prepare()
        self.publish(m,n)
        self.remote.source="a"*40
        destination=self.out.parent/"recovered"
        before=list(self.remote.effects)
        recovered=r.recover(self.root,self.remote,"1.0.0",destination)
        self.assertEqual(recovered["source"],self.source)
        self.assertEqual((destination/m["filename"]).read_bytes(),(self.out/m["filename"]).read_bytes())
        self.remote.bad_public=True
        with self.assertRaises((r.Hold,ValueError)):
            r.recover(self.root,self.remote,"1.0.0",self.out.parent/"corrupt")
        self.assertFalse((self.out.parent/"corrupt").exists())
        self.assertEqual(before,self.remote.effects)

    def test_competing_attempt_cannot_adopt_or_overwrite_foreign_draft(self):
        m,n=self.prepare()
        original=self.remote.create
        def race(manifest,body):
            original(manifest,"competing publisher")
            raise r.Hold("ambiguous create")
        self.remote.create=race
        with self.assertRaises(r.Hold):
            self.publish(m,n)
        before=list(self.remote.effects)
        with self.assertRaises(r.Hold):
            self.publish(m,n)
        self.assertEqual(before,self.remote.effects)
        self.assertFalse(self.remote.saved)
        self.assertTrue(self.remote.items[0]["draft"])

    def test_explicit_publication_trigger_identity(self):
        source, digest = "a"*40, "b"*64
        env={"GITHUB_REPOSITORY":r.REPO,"GITHUB_SHA":source,"GITHUB_EVENT_NAME":"push",
             "GITHUB_REF":"refs/heads/publish/v1.0.0/"+source+"/"+digest}
        r.publication_context(env,"1.0.0",source,digest)
        for override in ({"GITHUB_REF":"refs/heads/main"},{"GITHUB_SHA":"c"*40},
                         {"GITHUB_EVENT_NAME":"pull_request"},{"GITHUB_REPOSITORY":"other/repo"},
                         {"GITHUB_REF":"refs/heads/publish/v1.0.1/"+source+"/"+digest}):
            with self.assertRaises(r.Hold):
                r.publication_context(dict(env,**override),"1.0.0",source,digest)
        with self.assertRaises(r.Hold):
            r.publication_context(env,"1.0.0",source,"c"*64)
        manual=dict(env,GITHUB_EVENT_NAME="workflow_dispatch",GITHUB_REF="refs/heads/main")
        with self.assertRaises(r.Hold):
            r.publication_context(manual,"1.0.0",source,digest)
        r.publication_context(dict(manual,GFNCR_PUBLICATION_ENABLED="true"),"1.0.0",source,digest)

    def test_actual_release_metadata_and_wrong_version(self):
        version=r.header((ROOT/r.PHP).read_bytes())
        r.verify_release_metadata(ROOT,version,not version.endswith("-dev"))
        with self.assertRaises(r.Hold):
            r.verify_release_metadata(ROOT,"9.9.9",True)

    def test_acknowledged_draft_delayed_readback_only_reads_retry(self):
        m,n=self.prepare()
        original=self.remote.releases
        missing=0
        def delayed():
            nonlocal missing
            if self.remote.items and missing<2:
                missing+=1
                return []
            return original()
        self.remote.releases=delayed
        with patch.object(r.time,"sleep") as pause:
            self.publish(m,n)
        self.assertEqual(missing,2)
        self.assertEqual(pause.call_count,2)
        self.assertEqual(self.remote.effects.count("create"),1)
        self.assertEqual(self.remote.effects.count("publish"),1)

    def test_acknowledged_draft_not_visible_stops_without_duplicate_effect(self):
        m,n=self.prepare()
        self.remote.releases=lambda: []
        with patch.object(r.time,"sleep"), self.assertRaisesRegex(r.Hold,"not yet visible"):
            self.publish(m,n)
        self.assertEqual(self.remote.effects,["create"])
        self.assertTrue(self.remote.items[0]["draft"])
        self.assertFalse(self.remote.saved)


if __name__=="__main__":
    unittest.main(verbosity=2)
