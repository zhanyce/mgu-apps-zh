"""Publish checked packages first, then replace the small catalog on GitHub."""
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

from release_notes import release_notes
from release_spec import REPO, batch_tag, check_plan

API = f"https://api.github.com/repos/{REPO}/"
UPLOAD = f"https://uploads.github.com/repos/{REPO}/"
MARKER = "<!-- mgu-apps-zh:catalog-publisher-v1 -->"
NOTICE = "MGU Store 自动发布。请保留各版本附件，当前目录可能仍引用这些文件。"


def batch_body(previous, current):
    return f"{MARKER}\n{release_notes(previous, current)}\n\n{NOTICE}"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def request(path, method="GET", body=None, *, upload=False, binary=False):
    url = (UPLOAD if upload else API) + path
    req = Request(url, method=method)
    # Never send the token to the storage host on an asset redirect.
    req.add_unredirected_header("Authorization", "Bearer " + os.environ["GH_TOKEN"])
    req.add_header("Accept", "application/octet-stream" if binary else "application/vnd.github+json")
    req.add_header("X-GitHub-Api-Version", "2022-11-28")
    if upload:
        req.add_header("Content-Type", "application/gzip" if path.endswith(".tgz") else "application/json")
        req.data = body
    elif body is not None:
        req.add_header("Content-Type", "application/json")
        req.data = json.dumps(body).encode()
    for attempt in range(4):
        try:
            with urlopen(req, timeout=150) as resp:
                result = resp.read()
                return result if binary else json.loads(result or b"null")
        except HTTPError as err:
            if err.code == 404 and method == "GET" and path.startswith("releases/tags/"):
                return None
            if (attempt == 3 or method == "POST" or
                    err.code not in (429, 500, 502, 503, 504) and not err.headers.get("Retry-After")):
                raise
            time.sleep(int(err.headers.get("Retry-After", 3 ** (attempt + 1))))
        except (URLError, TimeoutError, ConnectionError):
            if method == "POST" or attempt == 3:
                raise
            time.sleep(3 ** (attempt + 1))


def pages(path):
    page = 1
    while True:
        items = request(f"{path}?per_page=100&page={page}")
        yield from items
        if len(items) < 100:
            break
        page += 1


def next_batch_title(releases):
    prefix = datetime.now(ZoneInfo("Asia/Shanghai")).strftime("v%Y.%m.%d.")
    latest = 0
    for rel in releases:
        if rel["draft"] or not rel["tag_name"].startswith("packages-"):
            continue
        name = rel.get("name") or ""
        if name.startswith(prefix):
            number = name[len(prefix):]
            if number.isdecimal():
                latest = max(latest, int(number))
    return f"{prefix}{latest + 1}"


def release(tag, commit, create=False):
    result = request("releases/tags/" + tag)
    existing = []
    if not result:
        for item in pages("releases"):
            if item["tag_name"] == tag:
                result = item
                break
            existing.append({key: item[key] for key in ("tag_name", "name", "draft")})
    if result:
        if MARKER not in (result.get("body") or ""):
            raise ValueError(f"Refusing to edit unmanaged release {tag}")
        return result
    if create:
        title = next_batch_title(existing) if tag.startswith("packages-") else tag
        return request("releases", "POST", {
            "tag_name": tag, "target_commitish": commit, "name": title,
            "draft": True, "make_latest": "false",
            "body": MARKER + "\n" + NOTICE,
        })


def activate(rel, body=None):
    if rel["draft"]:
        # 工作流串行发布。上传和重试可能跨日，发布前按已公开批次重新计算序号。
        fields = {"draft": False, "make_latest": "false"}
        if rel["tag_name"].startswith("packages-"):
            fields["make_latest"] = "true"
            fields["name"] = next_batch_title(pages("releases"))
            if body is not None:
                fields["body"] = body
        result = request(f"releases/{rel['id']}", "PATCH", fields)
        if (result["draft"] or result["tag_name"] != rel["tag_name"] or
                "name" in fields and result.get("name") != fields["name"] or
                "body" in fields and (result.get("body") or "").replace("\r\n", "\n") != fields["body"]):
            raise RuntimeError("Publication failed")


def assets(rel):
    return {a["name"]: a for a in pages(f"releases/{rel['id']}/assets")}


def download(item):
    return request(f"releases/assets/{item['id']}", binary=True)


def verify(item, name, data):
    if item["state"] != "uploaded" or item["name"] != name or item["size"] != len(data):
        raise ValueError(f"Wrong remote name, state or size for {name}")
    if item.get("digest"):
        if item["digest"] != "sha256:" + sha(data):
            raise ValueError(f"Wrong remote checksum for {name}")
    elif download(item) != data:
        raise ValueError(f"Wrong remote data for {name}")


def upload(rel, existing, name, data):
    for attempt in range(5):
        item = existing.get(name)
        if item and item["state"] == "starter" and not item["size"]:
            # Only discard GitHub's empty placeholder after an interrupted POST.
            request(f"releases/assets/{item['id']}", "DELETE")
            item = None
        if item is None:
            time.sleep(1)
            try:
                item = request(f"releases/{rel['id']}/assets?name={quote(name, safe='')}",
                               "POST", data, upload=True)
            except (URLError, TimeoutError, ConnectionError) as err:
                if attempt == 4:
                    raise
                if isinstance(err, HTTPError) and err.code not in (403, 422, 429, 500, 502, 503, 504):
                    raise
                delay = int(err.headers.get("Retry-After", 60)) if isinstance(err, HTTPError) and err.code in (403, 429) else 3 ** (attempt + 1)
                time.sleep(delay)
                existing = assets(rel)
                continue
        verify(item, name, data)
        return item


def rename(item, name):
    result = request(f"releases/assets/{item['id']}", "PATCH", {"name": name})
    if result["name"] != name:
        raise ValueError(f"Rename failed for {name}")
    return result


def switch(rel, previous, candidate, data):
    # Keep an addressable, known-good backup until the next run. Each batch
    # also has a permanent snapshot independent of the rolling release.
    try:
        if previous:
            rename(previous, "previous-" + str(previous["id"]) + ".json")
        current = rename(candidate, "catalog.json")
        verify(current, "catalog.json", data)
        activate(rel)
    except Exception:
        actual = assets(rel).get("catalog.json")
        if previous and not actual:
            rename(previous, "catalog.json")
        raise


def main(out):
    if (os.environ.get("GITHUB_REPOSITORY") != REPO or
            os.environ.get("GITHUB_REF") != "refs/heads/main"):
        raise RuntimeError("Only main can publish")
    commit = os.environ["GITHUB_SHA"]

    def latest():
        if request("git/ref/heads/main")["object"]["sha"] != commit:
            print("Newer main detected, leaving the active catalog untouched")
            return False
        return True

    if not latest():
        return
    live = release("catalog", commit)
    have = assets(live) if live else {}
    previous = have.get("catalog.json")
    if live and not live["draft"] and not previous:
        # Recover a cancelled job between renaming the two assets.
        backups = [item for name, item in have.items() if name.startswith("previous-")]
        if not backups:
            raise RuntimeError("Missing live catalog and backup")
        rename(max(backups, key=lambda a: a["id"]), "catalog.json")
        raise RuntimeError("Restored catalog after interruption. Re-run the build.")
    old = {"components": []}
    base = "initial"
    data = (out / "catalog.json").read_bytes()
    if previous:
        raw = download(previous)
        if raw == data:
            activate(live)
            return
        old, base = json.loads(raw), sha(raw)
    if base != (out / "base.sha256").read_text():
        raise ValueError("Catalog changed after build, run again on latest main")
    changed = check_plan(out, commit, old)
    body = batch_body(old, json.loads(data))
    batch = release(batch_tag(commit), commit, create=True)
    known = assets(batch)
    for i, row in enumerate(changed, 1):
        name = row["artifact"]["name"]
        upload(batch, known, name, (out / name).read_bytes())
        if i % 25 == 0:
            print(f"Verified {i}/{len(changed)} new packages", flush=True)
    upload(batch, known, "catalog.json", data)
    if not latest():
        return
    activate(batch, body)
    if not live:
        live = release("catalog", commit, create=True)
    candidate = upload(live, have, "candidate-" + commit + ".json", data)
    if latest():
        switch(live, previous, candidate, data)
        print(f"Published {commit} with {len(changed)} new packages")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
