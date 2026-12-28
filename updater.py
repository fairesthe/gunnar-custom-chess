import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
import urllib.request
import zipfile

# --------------------
# git and zip updater
# --------------------

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
VERSION_PATH = os.path.join(BASE_DIR, "version.txt")
GITHUB_REPO = "fairesthe/gunnar-custom-chess"
GITHUB_BRANCH = "main"
UPDATE_SKIP = {"mods", "mods_temp", "models", "dist", "save.json", "save.lock", ".webview_storage", ".git"}

_cached_update = {"available": False}
_update_checked = False


def run_git(*args, timeout=8):
    git_bin = shutil.which("git")
    if not git_bin:
        return None
    flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    try:
        return subprocess.run(
            [git_bin, *args],
            cwd=BASE_DIR,
            capture_output=True,
            text=True,
            timeout=timeout,
            creationflags=flags,
        )
    except Exception:
        return None


def check_git_update():
    if not os.path.isdir(os.path.join(BASE_DIR, ".git")):
        return {"available": False}
    fetch = run_git("fetch", "origin", "main", timeout=8)
    if not fetch or fetch.returncode != 0:
        return {"available": False}

    local = run_git("rev-parse", "HEAD")
    remote = run_git("rev-parse", "origin/main")
    if not local or not remote or local.returncode != 0 or remote.returncode != 0:
        return {"available": False}

    local_sha = local.stdout.strip()
    remote_sha = remote.stdout.strip()
    if not local_sha or local_sha == remote_sha:
        return {"available": False}

    behind = run_git("merge-base", "--is-ancestor", local_sha, remote_sha)
    if not behind or behind.returncode != 0:
        return {"available": False}

    count_res = run_git("rev-list", "--count", f"{local_sha}..{remote_sha}")
    behind_count = int(count_res.stdout.strip()) if count_res and count_res.returncode == 0 and count_res.stdout.strip().isdigit() else 1
    return {"available": True, "behind": behind_count}


def pull_git_update():
    pull = run_git("pull", "--ff-only", "origin", "main", timeout=15)
    if not pull or pull.returncode != 0:
        err = (pull.stderr or "").strip() if pull else "git failed"
        print(f"[update] pull failed ({err})", flush=True)
        return {"ok": False, "error": err}
    print("[update] pulled latest version from github restarting", flush=True)
    return {"ok": True}


def fetch_github_head_sha(timeout=8):
    url = f"https://api.github.com/repos/{GITHUB_REPO}/commits/{GITHUB_BRANCH}"
    req = urllib.request.Request(url, headers={"User-Agent": "gunnar-custom-chess"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return str(data.get("sha") or "").strip()
    except Exception:
        return ""


def read_local_version():
    if not os.path.isfile(VERSION_PATH):
        return ""
    try:
        with open(VERSION_PATH, "r", encoding="utf-8") as f:
            return f.read().strip()
    except Exception:
        return ""


def write_local_version(sha):
    try:
        with open(VERSION_PATH, "w", encoding="utf-8") as f:
            f.write(sha.strip())
    except Exception:
        pass


def check_zip_update():
    remote_sha = fetch_github_head_sha()
    if not remote_sha:
        return {"available": False}
    local_sha = read_local_version()
    if not local_sha:
        # first run from a downloaded zip so save this as our baseline
        write_local_version(remote_sha)
        return {"available": False}
    if local_sha == remote_sha:
        return {"available": False}
    return {"available": True, "behind": 1}


def pull_zip_update():
    remote_sha = fetch_github_head_sha(timeout=15)
    url = f"https://github.com/{GITHUB_REPO}/archive/refs/heads/{GITHUB_BRANCH}.zip"
    req = urllib.request.Request(url, headers={"User-Agent": "gunnar-custom-chess"})
    try:
        with tempfile.TemporaryDirectory() as tmp:
            zip_path = os.path.join(tmp, "update.zip")
            with urllib.request.urlopen(req, timeout=30) as resp, open(zip_path, "wb") as out:
                shutil.copyfileobj(resp, out)
            with zipfile.ZipFile(zip_path, "r") as zf:
                zf.extractall(tmp)
                top = next(
                    (os.path.join(tmp, d) for d in os.listdir(tmp) if os.path.isdir(os.path.join(tmp, d))),
                    None,
                )
                if not top:
                    return {"ok": False, "error": "empty archive"}
                for entry in os.listdir(top):
                    if entry in UPDATE_SKIP:
                        continue
                    src = os.path.join(top, entry)
                    dst = os.path.join(BASE_DIR, entry)
                    if os.path.isdir(src):
                        shutil.copytree(src, dst, dirs_exist_ok=True)
                    else:
                        shutil.copy2(src, dst)
        if remote_sha:
            write_local_version(remote_sha)
        print("[update] downloaded latest zip from github restarting", flush=True)
        return {"ok": True}
    except Exception as err:
        print(f"[update] zip update failed ({err})", flush=True)
        return {"ok": False, "error": str(err)}


def can_use_git():
    return os.path.isdir(os.path.join(BASE_DIR, ".git")) and bool(shutil.which("git"))


def check_for_update_any():
    if can_use_git():
        return check_git_update()
    return check_zip_update()


def apply_update_any():
    if can_use_git():
        return pull_git_update()
    return pull_zip_update()


def fetch_github_commit_count(sha=GITHUB_BRANCH, timeout=8):
    url = f"https://api.github.com/repos/{GITHUB_REPO}/commits?sha={sha}&per_page=1"
    req = urllib.request.Request(url, headers={"User-Agent": "gunnar-custom-chess"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            link = resp.headers.get("Link", "")
            m = re.search(r'[?&]page=(\d+)>;\s*rel="last"', link)
            if m:
                return int(m.group(1))
            data = json.loads(resp.read().decode("utf-8"))
            return len(data) if isinstance(data, list) else 0
    except Exception:
        return 0


def get_local_commit_count():
    if can_use_git():
        res = run_git("rev-list", "--count", "HEAD")
        if res and res.returncode == 0 and res.stdout.strip().isdigit():
            return int(res.stdout.strip())
    local_sha = read_local_version()
    if local_sha:
        return fetch_github_commit_count(local_sha)
    return 0


def get_cached_update():
    return {**_cached_update, "checked": _update_checked}


def refresh_update_status():
    global _cached_update, _update_checked
    info = check_for_update_any()
    if isinstance(info, dict):
        info["local_count"] = get_local_commit_count()
    _cached_update = info
    _update_checked = True
    return {**_cached_update, "checked": True}


def start_update_check_bg():
    threading.Thread(target=refresh_update_status, daemon=True).start()
