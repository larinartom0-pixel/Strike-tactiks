#!/usr/bin/env python3
"""
Generates verified HDiffPatch (.hdiff) delta APK patches and update-delta.json
against the most recent stable GitHub Releases.

Always emits <out-dir>/update-delta.json (even when no patches are produced) so
the Android updater can still verify targetSha256 and fall back cleanly to the
full APK.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional


MAX_DELTA_RATIO = 0.85


def log(msg: str) -> None:
    print(f"[delta] {msg}", flush=True)


def compute_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        while True:
            chunk = fh.read(1024 * 1024)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest().lower()


def run_cmd(cmd: List[str], check: bool = False) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, text=True, capture_output=True, check=check)


def is_executable(path: Optional[str]) -> bool:
    return bool(path) and Path(path).is_file() and os.access(path, os.X_OK)


def list_previous_releases(repo: str, new_tag: str, max_prev: int) -> List[str]:
    cmd = [
        "gh",
        "release",
        "list",
        "--repo",
        repo,
        "--exclude-drafts",
        "--exclude-pre-releases",
        "--limit",
        "15",
        "--json",
        "tagName",
    ]
    proc = run_cmd(cmd)
    if proc.returncode != 0:
        log(f"WARN: gh release list failed ({proc.returncode}): {proc.stderr.strip()}")
        return []
    try:
        items = json.loads(proc.stdout or "[]")
    except json.JSONDecodeError as exc:
        log(f"WARN: invalid JSON from gh release list: {exc}")
        return []

    tags: List[str] = []
    for item in items:
        tag = str(item.get("tagName", "")).strip()
        if not tag or tag == new_tag:
            continue
        if tag.lower().startswith("downloader-"):
            continue
        tags.append(tag)
        if len(tags) >= max(max_prev * 2, max_prev):
            break
    return tags


def pick_apk_asset(repo: str, tag: str) -> Optional[str]:
    cmd = [
        "gh",
        "release",
        "view",
        tag,
        "--repo",
        repo,
        "--json",
        "assets",
    ]
    proc = run_cmd(cmd)
    if proc.returncode != 0:
        log(f"WARN: gh release view {tag} failed: {proc.stderr.strip()}")
        return None
    try:
        data = json.loads(proc.stdout or "{}")
    except json.JSONDecodeError:
        return None

    best: Optional[str] = None
    for asset in data.get("assets", []):
        name = str(asset.get("name", "")).strip()
        if not name.lower().endswith(".apk"):
            continue
        if best is None or "striketactics" in name.lower():
            best = name
    return best


def download_release_apk(repo: str, tag: str, asset_name: str, dest_dir: Path) -> Optional[Path]:
    cmd = [
        "gh",
        "release",
        "download",
        tag,
        "--repo",
        repo,
        "--pattern",
        asset_name,
        "--dir",
        str(dest_dir),
        "--clobber",
    ]
    proc = run_cmd(cmd)
    if proc.returncode != 0:
        log(f"WARN: failed to download {asset_name} from {tag}: {proc.stderr.strip()}")
        return None
    path = dest_dir / asset_name
    if not path.is_file() or path.stat().st_size < 100_000:
        log(f"WARN: downloaded APK {path} is missing or incomplete")
        return None
    return path


def normalize_version(tag: str) -> str:
    return tag.strip().lstrip("vV")


def build_verified_patch(
    hdiffz: str,
    hpatchz: str,
    old_apk: Path,
    new_apk: Path,
    target_sha256: str,
    target_size: int,
    patch_out: Path,
    verify_out: Path,
) -> Optional[int]:
    diff_cmd = [hdiffz, "-f", "-c-zlib", str(old_apk), str(new_apk), str(patch_out)]
    diff_proc = run_cmd(diff_cmd)
    if diff_proc.returncode != 0 or not patch_out.is_file():
        log(f"WARN: hdiffz failed ({diff_proc.returncode}): {diff_proc.stderr.strip()}")
        patch_out.unlink(missing_ok=True)
        return None

    patch_size = patch_out.stat().st_size
    if patch_size <= 0 or patch_size >= int(target_size * MAX_DELTA_RATIO):
        log(
            f"Skipping patch ({patch_size} B >= {int(MAX_DELTA_RATIO * 100)}% of "
            f"{target_size} B full APK)."
        )
        patch_out.unlink(missing_ok=True)
        return None

    patch_cmd = [hpatchz, "-f", str(old_apk), str(patch_out), str(verify_out)]
    patch_proc = run_cmd(patch_cmd)
    if patch_proc.returncode != 0 or not verify_out.is_file():
        log(f"WARN: round-trip hpatchz failed ({patch_proc.returncode}): {patch_proc.stderr.strip()}")
        patch_out.unlink(missing_ok=True)
        verify_out.unlink(missing_ok=True)
        return None

    verify_sha = compute_sha256(verify_out)
    verify_out.unlink(missing_ok=True)
    if verify_sha != target_sha256:
        log(f"ERROR: round-trip SHA-256 mismatch (got {verify_sha}, expected {target_sha256})")
        patch_out.unlink(missing_ok=True)
        return None

    return patch_size


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Generate HDiffPatch APK delta updates")
    parser.add_argument("--new-apk", required=True, help="Path to newly built APK")
    parser.add_argument("--new-version", required=True, help="Version name without leading v")
    parser.add_argument("--new-tag", required=True, help="GitHub release tag, e.g. v1.3.2")
    parser.add_argument("--repo", required=True, help="GitHub repo owner/name")
    parser.add_argument("--hdiffz", default="", help="Path to hdiffz executable")
    parser.add_argument("--hpatchz", default="", help="Path to hpatchz executable")
    parser.add_argument("--out-dir", required=True, help="Output directory (e.g. dist)")
    parser.add_argument("--max-prev", type=int, default=2, help="Max previous releases to diff against")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    new_apk = Path(args.new_apk)
    out_dir = Path(args.out_dir)

    if not new_apk.is_file():
        log(f"ERROR: new APK not found: {new_apk}")
        return 1

    out_dir.mkdir(parents=True, exist_ok=True)
    target_size = new_apk.stat().st_size
    target_sha256 = compute_sha256(new_apk)
    log(f"Target APK: {new_apk.name} ({target_size} B, sha256={target_sha256})")

    patches: List[Dict[str, Any]] = []
    seen_from_sha = set()

    if not (is_executable(args.hdiffz) and is_executable(args.hpatchz)):
        log("WARN: hdiffz/hpatchz binaries unavailable; emitting manifest without patches.")
    elif shutil.which("gh") is None:
        log("WARN: gh CLI not found; emitting manifest without patches.")
    elif args.max_prev <= 0:
        log("max-prev <= 0; emitting manifest without patches.")
    else:
        tags = list_previous_releases(args.repo, args.new_tag, args.max_prev)
        log(f"Candidate previous releases: {tags}")
        with tempfile.TemporaryDirectory(prefix="st-delta-") as tmp:
            tmp_dir = Path(tmp)
            for tag in tags:
                if len(patches) >= args.max_prev:
                    break
                asset_name = pick_apk_asset(args.repo, tag)
                if not asset_name:
                    log(f"Skipping {tag}: no APK asset found.")
                    continue
                old_dir = tmp_dir / tag.replace("/", "_")
                old_dir.mkdir(parents=True, exist_ok=True)
                old_apk = download_release_apk(args.repo, tag, asset_name, old_dir)
                if old_apk is None:
                    continue

                from_sha256 = compute_sha256(old_apk)
                if from_sha256 == target_sha256 or from_sha256 in seen_from_sha:
                    log(f"Skipping {tag}: identical or duplicate base APK SHA-256.")
                    old_apk.unlink(missing_ok=True)
                    continue
                seen_from_sha.add(from_sha256)

                from_version = normalize_version(tag)
                patch_name = f"patch-{from_version}-to-{args.new_version}.hdiff"
                patch_tmp = tmp_dir / patch_name
                verify_tmp = tmp_dir / f"verify-{from_version}.apk"

                log(f"Generating delta {from_version} -> {args.new_version}...")
                patch_size = build_verified_patch(
                    hdiffz=args.hdiffz,
                    hpatchz=args.hpatchz,
                    old_apk=old_apk,
                    new_apk=new_apk,
                    target_sha256=target_sha256,
                    target_size=target_size,
                    patch_out=patch_tmp,
                    verify_out=verify_tmp,
                )
                old_apk.unlink(missing_ok=True)

                if patch_size is None:
                    continue

                patch_sha256 = compute_sha256(patch_tmp)
                final_patch = out_dir / patch_name
                shutil.move(str(patch_tmp), str(final_patch))
                patch_url = (
                    f"https://github.com/{args.repo}/releases/download/"
                    f"{args.new_tag}/{patch_name}"
                )
                patches.append(
                    {
                        "fromVersion": from_version,
                        "fromTag": tag,
                        "fromSha256": from_sha256,
                        "patchName": patch_name,
                        "patchUrl": patch_url,
                        "patchSize": patch_size,
                        "patchSha256": patch_sha256,
                    }
                )
                ratio = (patch_size / target_size) * 100.0 if target_size > 0 else 0.0
                log(
                    f"Verified patch ready: {patch_name} "
                    f"({patch_size / (1024 * 1024):.2f} MB, {ratio:.1f}% of full APK)"
                )

    manifest = {
        "schemaVersion": 1,
        "algorithm": "hdiffpatch-zlib",
        "targetVersion": args.new_version,
        "targetTag": args.new_tag,
        "targetApkName": new_apk.name,
        "targetApkSize": target_size,
        "targetSha256": target_sha256,
        "patches": patches,
    }
    manifest_path = out_dir / "update-delta.json"
    tmp_manifest = out_dir / "update-delta.json.tmp"
    tmp_manifest.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    tmp_manifest.replace(manifest_path)
    log(f"Wrote {manifest_path} with {len(patches)} verified delta patch(es).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
