import base64
import ctypes
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request
import webbrowser
import zipfile
import webview

# --------------------
# app launch setup
# --------------------

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODS_DIR = os.path.join(BASE_DIR, "mods")
MODS_TEMP_DIR = os.path.join(BASE_DIR, "mods_temp")
MODELS_DIR = os.path.join(BASE_DIR, "models")
SAVE_PATH = os.path.join(BASE_DIR, "save.json")
LOCK_PATH = os.path.join(BASE_DIR, "save.lock")
VERSION_PATH = os.path.join(BASE_DIR, "version.txt")
GITHUB_REPO = "fairesthe/gunnar-custom-chess"
GITHUB_BRANCH = "main"
UPDATE_SKIP = {"mods", "mods_temp", "models", "dist", "save.json", "save.lock", ".git"}
_app_window = None
_rembg_session = None
_save_lock_file = None
_owns_save = False


def acquire_save_lock():
    global _save_lock_file, _owns_save
    try:
        f = open(LOCK_PATH, "a+")
        f.seek(0)
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        _save_lock_file = f
        _owns_save = True
    except Exception:
        _owns_save = False


def release_save_lock():
    global _save_lock_file, _owns_save
    if _save_lock_file is not None:
        try:
            _save_lock_file.seek(0)
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(_save_lock_file.fileno(), msvcrt.LK_UNLCK, 1)
        except Exception:
            pass
        try:
            _save_lock_file.close()
        except Exception:
            pass
        _save_lock_file = None
    _owns_save = False


def read_save_file():
    if not os.path.isfile(SAVE_PATH):
        return {}
    try:
        with open(SAVE_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def write_save_file(data):
    if not _owns_save:
        return False
    try:
        with open(SAVE_PATH, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
        return True
    except Exception:
        return False


def set_windows_app_id():
    if os.name != "nt":
        return
    try:
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("fisheater.customchess.app")
    except Exception:
        pass


def get_asset_path(*parts):
    return os.path.join(BASE_DIR, "web", *parts)


def to_file_url(path):
    return f"file:///{os.path.abspath(path).replace(os.sep, '/')}"


class api:
    def __init__(self):
        os.makedirs(MODS_DIR, exist_ok=True)

    def log(self, level, msg):
        print(f"[web {level}] {msg}", flush=True)

    def get_save_state(self):
        data = read_save_file()
        return {
            "owns_save": _owns_save,
            "name": str(data.get("name") or ""),
            "avatar": str(data.get("avatar") or ""),
            "enabled_mods": data.get("enabled_mods") if isinstance(data.get("enabled_mods"), list) else [],
        }

    def save_user_state(self, patch):
        if not _owns_save or not isinstance(patch, dict):
            return False
        data = read_save_file()
        for k in ("name", "avatar", "enabled_mods"):
            if k in patch:
                data[k] = patch[k]
        return write_save_file(data)

    def _mod_has_code(self, mod_dir, entry_rel):
        target = os.path.normpath(os.path.join(mod_dir, entry_rel))
        if not target.startswith(os.path.normpath(mod_dir)) or not os.path.isfile(target):
            return False
        try:
            with open(target, "r", encoding="utf-8") as f:
                src = f.read()
        except Exception:
            return False
        # strip line/block comments and whitespace
        import re
        clean = re.sub(r"/\*[\s\S]*?\*/", "", src)
        clean = re.sub(r"//.*", "", clean)
        clean = re.sub(r"\s+", "", clean)
        if not clean:
            return False
        if clean == "mod_api.on('game_start',()=>{})" or clean == 'mod_api.on("game_start",()=>{})':
            return False
        return True

    def list_mods(self):
        os.makedirs(MODS_DIR, exist_ok=True)
        mods = []
        for entry in sorted(os.listdir(MODS_DIR)):
            mod_dir = os.path.join(MODS_DIR, entry)
            if not os.path.isdir(mod_dir):
                continue
            manifest_path = os.path.join(mod_dir, "mod.json")
            if not os.path.isfile(manifest_path):
                mods.append({
                    "id": entry,
                    "name": entry,
                    "author": "",
                    "author_avatar": "",
                    "version": "1.0.0",
                    "entry": "mod.js",
                    "has_code": False,
                    "is_empty": True,
                    "css_url": "",
                    "icon_url": "",
                    "base_url": to_file_url(mod_dir) + "/",
                    "folder": entry,
                })
                continue
            try:
                with open(manifest_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                icon_rel = data.get("icon", "")
                icon_path = os.path.join(mod_dir, icon_rel) if icon_rel else ""
                author_av_rel = data.get("author_avatar", "")
                author_av_path = os.path.join(mod_dir, author_av_rel) if author_av_rel and not author_av_rel.startswith("data:") else ""
                entry_rel = data.get("entry", "mod.js")
                css_rel = data.get("css", "mod.css")
                css_path = os.path.join(mod_dir, css_rel) if css_rel else ""
                mods.append({
                    "id": str(data.get("id") or entry),
                    "name": str(data.get("name") or entry),
                    "author": str(data.get("author") or ""),
                    "author_avatar": to_file_url(author_av_path) if author_av_path and os.path.isfile(author_av_path) else "",
                    "version": str(data.get("version") or "1.0"),
                    "entry": entry_rel,
                    "has_code": self._mod_has_code(mod_dir, entry_rel),
                    "css_url": to_file_url(css_path) if css_path and os.path.isfile(css_path) else "",
                    "icon_url": to_file_url(icon_path) if icon_path and os.path.isfile(icon_path) else "",
                    "base_url": to_file_url(mod_dir) + "/",
                    "folder": entry,
                })
            except Exception as err:
                print(f"[mods] failed to read {entry}: {err}", flush=True)
        return mods

    def install_mod(self):
        if not _app_window:
            return {"ok": False, "error": "no window"}
        result = _app_window.create_file_dialog(
            webview.FileDialog.OPEN,
            allow_multiple=False,
            file_types=("Mod Zip (*.zip)", "All files (*.*)"),
        )
        if not result:
            return {"ok": False, "cancelled": True}
        zip_path = result[0]
        try:
            with zipfile.ZipFile(zip_path, "r") as zf:
                names = [n for n in zf.namelist() if not n.startswith("__MACOSX")]
                manifest_name = next((n for n in names if n.endswith("mod.json")), None)
                if not manifest_name:
                    return {"ok": False, "error": "missing mod.json"}
                prefix = os.path.dirname(manifest_name)
                if prefix:
                    prefix = prefix.replace("\\", "/") + "/"
                manifest = json.loads(zf.read(manifest_name).decode("utf-8"))
                mod_id = str(manifest.get("id") or "").strip().lower()
                if not mod_id:
                    mod_id = os.path.splitext(os.path.basename(zip_path))[0].lower()
                safe_id = "".join(c for c in mod_id if c.isalnum() or c in "-_") or "mod"
                target_dir = os.path.join(MODS_DIR, safe_id)
                if os.path.isdir(target_dir):
                    shutil.rmtree(target_dir)
                os.makedirs(target_dir, exist_ok=True)
                for member in names:
                    if prefix and not member.startswith(prefix):
                        continue
                    rel = member[len(prefix):] if prefix else member
                    if not rel or rel.endswith("/"):
                        continue
                    dest = os.path.normpath(os.path.join(target_dir, rel))
                    if not dest.startswith(os.path.normpath(target_dir)):
                        continue
                    os.makedirs(os.path.dirname(dest), exist_ok=True)
                    with zf.open(member) as src, open(dest, "wb") as dst:
                        shutil.copyfileobj(src, dst)
            return {"ok": True, "id": safe_id}
        except Exception as err:
            return {"ok": False, "error": str(err)}

    def delete_mod(self, folder):
        safe = os.path.basename(str(folder))
        target = os.path.normpath(os.path.join(MODS_DIR, safe))
        if not target.startswith(os.path.normpath(MODS_DIR)) or not os.path.isdir(target):
            return {"ok": False, "error": "mod folder not found"}
        try:
            shutil.rmtree(target)
            return {"ok": True}
        except PermissionError:
            return {"ok": False, "error": "folder is open in another app — close it in your IDE or Explorer and try again"}
        except Exception as err:
            return {"ok": False, "error": str(err)}

    def read_mod_entry(self, folder, entry="mod.js"):
        safe = os.path.basename(str(folder))
        mod_dir = os.path.normpath(os.path.join(MODS_DIR, safe))
        target = os.path.normpath(os.path.join(mod_dir, entry))
        if not target.startswith(mod_dir) or not os.path.isfile(target):
            return ""
        with open(target, "r", encoding="utf-8") as f:
            return f.read()

    def _scan_mods_dir(self, base_dir, include_empty=True):
        if not os.path.isdir(base_dir):
            return []
        mods = []
        for entry in sorted(os.listdir(base_dir)):
            mod_dir = os.path.join(base_dir, entry)
            if not os.path.isdir(mod_dir):
                continue
            manifest_path = os.path.join(mod_dir, "mod.json")
            if not os.path.isfile(manifest_path):
                if include_empty:
                    mods.append({
                        "id": entry,
                        "name": entry,
                        "author": "",
                        "author_avatar": "",
                        "version": "1.0.0",
                        "entry": "mod.js",
                        "has_code": False,
                        "is_empty": True,
                        "css_url": "",
                        "icon_url": "",
                        "base_url": to_file_url(mod_dir) + "/",
                        "folder": entry,
                    })
                continue
            try:
                with open(manifest_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                icon_rel = data.get("icon", "")
                icon_path = os.path.join(mod_dir, icon_rel) if icon_rel else ""
                author_av_rel = data.get("author_avatar", "")
                author_av_path = os.path.join(mod_dir, author_av_rel) if author_av_rel and not author_av_rel.startswith("data:") else ""
                entry_rel = data.get("entry", "mod.js")
                css_rel = data.get("css", "mod.css")
                css_path = os.path.join(mod_dir, css_rel) if css_rel else ""
                mods.append({
                    "id": str(data.get("id") or entry),
                    "name": str(data.get("name") or entry),
                    "author": str(data.get("author") or ""),
                    "author_avatar": to_file_url(author_av_path) if author_av_path and os.path.isfile(author_av_path) else "",
                    "version": str(data.get("version") or "1.0"),
                    "entry": entry_rel,
                    "has_code": self._mod_has_code(mod_dir, entry_rel),
                    "css_url": to_file_url(css_path) if css_path and os.path.isfile(css_path) else "",
                    "icon_url": to_file_url(icon_path) if icon_path and os.path.isfile(icon_path) else "",
                    "base_url": to_file_url(mod_dir) + "/",
                    "folder": entry,
                })
            except Exception as err:
                print(f"[mods] failed to read {entry}: {err}", flush=True)
        return mods

    def list_temp_mods(self):
        return self._scan_mods_dir(MODS_TEMP_DIR, include_empty=False)

    def read_temp_mod_entry(self, folder, entry="mod.js"):
        safe = os.path.basename(str(folder))
        mod_dir = os.path.normpath(os.path.join(MODS_TEMP_DIR, safe))
        target = os.path.normpath(os.path.join(mod_dir, entry))
        if not target.startswith(mod_dir) or not os.path.isfile(target):
            return ""
        with open(target, "r", encoding="utf-8") as f:
            return f.read()

    def clear_temp_mods(self):
        if os.path.isdir(MODS_TEMP_DIR):
            try:
                shutil.rmtree(MODS_TEMP_DIR)
            except Exception as err:
                print(f"[mods_temp] clear failed: {err}", flush=True)
                return False
        return True

    def pack_mod_base64(self, folder):
        import io
        safe = os.path.basename(str(folder))
        mod_dir = os.path.normpath(os.path.join(MODS_DIR, safe))
        if not os.path.isfile(os.path.join(mod_dir, "mod.json")):
            mod_dir = os.path.normpath(os.path.join(MODS_TEMP_DIR, safe))
        manifest_path = os.path.join(mod_dir, "mod.json")
        if not os.path.isdir(mod_dir) or not os.path.isfile(manifest_path):
            return {"ok": False, "error": "mod not found"}
        skip = {"AGENTS.md", "PROMPT.md", "mod_template.json", ".DS_Store", "Thumbs.db"}
        try:
            with open(manifest_path, "r", encoding="utf-8") as f:
                manifest = json.load(f)
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
                for root, _, files in os.walk(mod_dir):
                    for name in files:
                        if name in skip:
                            continue
                        full = os.path.join(root, name)
                        rel = os.path.relpath(full, mod_dir)
                        zf.write(full, arcname=rel)
            raw = buf.getvalue()
            return {
                "ok": True,
                "id": str(manifest.get("id") or safe),
                "name": str(manifest.get("name") or safe),
                "version": str(manifest.get("version") or "1.0"),
                "size": len(raw),
                "b64": base64.b64encode(raw).decode("ascii"),
            }
        except Exception as err:
            return {"ok": False, "error": str(err)}

    def install_temp_mod(self, b64_data, mod_id):
        import io
        safe = "".join(c for c in str(mod_id).lower() if c.isalnum() or c in "-_") or "mod"
        target_dir = os.path.normpath(os.path.join(MODS_TEMP_DIR, safe))
        if not target_dir.startswith(os.path.normpath(MODS_TEMP_DIR)):
            return {"ok": False, "error": "invalid mod id"}
        try:
            if os.path.isdir(target_dir):
                shutil.rmtree(target_dir)
            os.makedirs(target_dir, exist_ok=True)
            raw = base64.b64decode(b64_data)
            with zipfile.ZipFile(io.BytesIO(raw), "r") as zf:
                for member in zf.namelist():
                    if not member or member.endswith("/") or member.startswith("__MACOSX"):
                        continue
                    dest = os.path.normpath(os.path.join(target_dir, member))
                    if not dest.startswith(target_dir):
                        continue
                    os.makedirs(os.path.dirname(dest), exist_ok=True)
                    with zf.open(member) as src, open(dest, "wb") as dst:
                        shutil.copyfileobj(src, dst)
            return {"ok": True, "id": safe}
        except Exception as err:
            return {"ok": False, "error": str(err)}

    def pick_mod_icon(self):
        if not _app_window:
            return None
        result = _app_window.create_file_dialog(
            webview.FileDialog.OPEN,
            allow_multiple=False,
            file_types=("Images (*.png;*.jpg;*.jpeg;*.webp;*.svg)", "All files (*.*)"),
        )
        if not result:
            return None
        path = result[0]
        return {"path": path, "preview_url": to_file_url(path)}

    def pick_mod_assets(self):
        if not _app_window:
            return []
        raster_dir = get_asset_path("assets", "pieces")
        os.makedirs(raster_dir, exist_ok=True)
        result = _app_window.create_file_dialog(
            webview.FileDialog.OPEN,
            directory=raster_dir,
            allow_multiple=True,
            file_types=("Assets (*.png;*.jpg;*.jpeg;*.webp;*.svg;*.mp3;*.wav;*.ogg)", "All files (*.*)"),
        )
        if not result:
            return []
        return [{"path": p, "filename": os.path.basename(p)} for p in result]

    def _build_agents_md(self, manifest, safe_id, rules, copied_assets, asset_descs=None, is_edit=False, using_default_icon=False, prompt_changed=False):
        asset_descs = asset_descs or {}
        if copied_assets:
            lines = []
            for fn in copied_assets:
                desc = str(asset_descs.get(fn) or "").strip()
                suffix = f" — {desc}" if desc else ""
                lines.append(f'- `{fn}` -> `mod_api.asset("assets/{fn}")`{suffix}')
            asset_lines = "\n".join(lines)
        else:
            asset_lines = "- (no extra assets added yet)"
        docs_path = get_asset_path("assets", "modding-docs.md")
        embedded_docs = ""
        if os.path.isfile(docs_path):
            with open(docs_path, "r", encoding="utf-8") as df:
                embedded_docs = df.read().strip()

        update_notice = (
            f"> **UPDATE NOTICE:** This mod template was updated (now version `{manifest['version']}`). "
            + (
                "The **Rules & Goal (prompt) HAVE CHANGED** since the previous version. "
                if prompt_changed
                else ""
            )
            + f"Update the existing `mod.js` and `mod.css` to match the Rules & Goal and Available Mod Assets below, "
            f"then re-pack with `python tools/pack_mod.py {safe_id}`.\n\n"
            if is_edit
            else ""
        )

        icon_line = (
            f"- **No custom icon was provided** (currently using the default placeholder `{manifest['icon']}`). "
            f"Generate a custom icon matching the mod theme (a crisp `.svg` or `128x128` `.png`), save it in this mod folder, and update `\"icon\"` in `mod.json`.\n"
            if using_default_icon
            else f"- A custom mod icon (`{manifest['icon']}`) is already provided — keep it unless the user asks to change it.\n"
        )

        return (
            f"# {manifest['name']} (`{safe_id}`)\n\n"
            f"{update_notice}"
            f"Build this mod for **Gunnar's Custom Chess**.\n\n"
            f"## Strict Scope Rules\n\n"
            f"- Only create, edit, or delete files inside this mod folder (`mods/{safe_id}/`).\n"
            f"- **Do NOT modify, overwrite, or delete anything in `../../web/` or the base game.**\n"
            f"- You may read or **copy** base assets from `../../web/assets/` into this mod's `assets/` folder.\n"
            f"- Do not rename existing files inside `assets/`.\n"
            f"- If a custom asset is not provided, generate a crisp `.svg` inside `assets/` or copy and edit an existing `.svg`/`.png` with Python/Pillow.\n"
            f"- If the user only provided one image for a custom piece (missing white or black team variant), run `python ../../tools/forgotcolors.py assets/<image> assets <piece_name>` to generate `w_<piece_name>.png` and `b_<piece_name>.png` with thick contrasting outlines.\n"
            f"{icon_line}"
            f"- **If anything in the Rules & Goal or assets is ambiguous or has open ends, ask brief, direct clarifying questions before coding.**\n"
            f"- When finished, run `python tools/pack_mod.py {safe_id}` from the project root to build `dist/{safe_id}.zip`.\n"
            f"- In your final reply, be brief and direct: confirm the mod is complete and packed, and clearly tell the user to return to **Gunnar's Custom Chess** (it auto-reloads) and click **test in sandbox** to try it out.\n\n"
            f"## Rules & Goal\n\n"
            f"{rules or '(describe the custom rules or pieces here)'}\n\n"
            f"## Available Mod Assets\n\n"
            f"{asset_lines}\n\n"
            f"---\n\n"
            f"{embedded_docs}\n"
        )

    def create_mod(self, payload):
        name = str(payload.get("name") or "").strip()
        raw_id = str(payload.get("id") or name).strip().lower()
        safe_id = "".join(c for c in raw_id.replace(" ", "_") if c.isalnum() or c in "-_")
        if not safe_id:
            return {"ok": False, "error": "enter a mod name or id"}
        version = str(payload.get("version") or "1.0.0").strip() or "1.0.0"
        author = str(payload.get("author") or "").strip()
        author_avatar = str(payload.get("author_avatar") or "").strip()
        rules = str(payload.get("rules") or "").strip()
        icon_src = str(payload.get("icon_path") or "").strip()
        assets = payload.get("assets") or []
        is_edit = bool(payload.get("is_edit"))

        target_dir = os.path.join(MODS_DIR, safe_id)
        assets_dir = os.path.join(target_dir, "assets")
        os.makedirs(assets_dir, exist_ok=True)

        # keep existing icon on edit if no new icon was picked
        default_icon = get_asset_path("assets", "default-mod.png")
        existing_icon = ""
        manifest_path = os.path.join(target_dir, "mod.json")
        if is_edit and os.path.isfile(manifest_path):
            try:
                with open(manifest_path, "r", encoding="utf-8") as mf:
                    existing_icon = json.load(mf).get("icon", "")
            except Exception:
                pass

        using_default_icon = False
        if icon_src and os.path.isfile(icon_src):
            icon_ext = os.path.splitext(icon_src)[1].lower() or ".png"
            icon_filename = f"icon{icon_ext}"
            shutil.copy2(icon_src, os.path.join(target_dir, icon_filename))
        elif existing_icon and os.path.isfile(os.path.join(target_dir, existing_icon)):
            icon_filename = existing_icon
            if os.path.isfile(default_icon):
                try:
                    with open(default_icon, "rb") as df, open(os.path.join(target_dir, existing_icon), "rb") as ef:
                        using_default_icon = df.read() == ef.read()
                except Exception:
                    pass
        else:
            icon_filename = "icon.png"
            using_default_icon = True
            if os.path.isfile(default_icon):
                shutil.copy2(default_icon, os.path.join(target_dir, icon_filename))

        asset_descs = {}
        for item in assets:
            fname = str(item.get("filename") or "").strip()
            desc = str(item.get("description") or "").strip()
            data_url = str(item.get("data_url") or "")
            src_path = str(item.get("path") or "")
            if data_url.startswith("data:") and "," in data_url:
                try:
                    _, b64data = data_url.split(",", 1)
                    if not fname:
                        fname = "asset.png"
                    out_name = os.path.basename(fname)
                    dest = os.path.join(assets_dir, out_name)
                    with open(dest, "wb") as df:
                        df.write(base64.b64decode(b64data))
                    if desc:
                        asset_descs[out_name] = desc
                    continue
                except Exception as err:
                    print(f"[mods] failed to write asset {fname}: {err}", flush=True)
                    continue
            if not src_path or not os.path.isfile(src_path):
                continue
            out_name = os.path.basename(fname) if fname else os.path.basename(src_path)
            dest = os.path.join(assets_dir, out_name)
            if os.path.abspath(src_path) != os.path.abspath(dest):
                shutil.copy2(src_path, dest)
            if desc:
                asset_descs[out_name] = desc

        copied_assets = sorted(
            f for f in os.listdir(assets_dir)
            if os.path.isfile(os.path.join(assets_dir, f))
        )

        # save author avatar as a file in the mod root so mod.json stays clean
        existing_author_av = ""
        if is_edit and os.path.isfile(manifest_path):
            try:
                with open(manifest_path, "r", encoding="utf-8") as mf:
                    existing_author_av = json.load(mf).get("author_avatar", "")
            except Exception:
                pass

        author_avatar_file = existing_author_av
        if author_avatar.startswith("data:image/"):
            try:
                header, b64data = author_avatar.split(",", 1)
                ext = "jpg" if "jpeg" in header else ("png" if "png" in header else "webp")
                author_avatar_file = f"author.{ext}"
                with open(os.path.join(target_dir, author_avatar_file), "wb") as af:
                    af.write(base64.b64decode(b64data))
            except Exception:
                author_avatar_file = existing_author_av
        elif not author_avatar_file:
            default_pfp = get_asset_path("assets", "default-pfp.png")
            if os.path.isfile(default_pfp):
                author_avatar_file = "author.png"
                shutil.copy2(default_pfp, os.path.join(target_dir, author_avatar_file))

        manifest = {
            "id": safe_id,
            "name": name or safe_id,
            "author": author,
            "author_avatar": author_avatar_file,
            "version": version,
            "icon": icon_filename,
            "entry": "mod.js",
            "css": "mod.css",
        }
        with open(manifest_path, "w", encoding="utf-8") as f:
            json.dump(manifest, f, indent=4)

        tpl_path = os.path.join(target_dir, "mod_template.json")
        prev_rules = ""
        if is_edit and os.path.isfile(tpl_path):
            try:
                with open(tpl_path, "r", encoding="utf-8") as f:
                    prev_rules = str(json.load(f).get("rules") or "")
            except Exception:
                prev_rules = ""
        prompt_changed = bool(is_edit and prev_rules.strip() != rules.strip())

        with open(tpl_path, "w", encoding="utf-8") as f:
            json.dump({"rules": rules, "asset_descs": asset_descs}, f, indent=2)

        mod_js_path = os.path.join(target_dir, "mod.js")
        if not os.path.isfile(mod_js_path):
            with open(mod_js_path, "w", encoding="utf-8") as f:
                f.write(
                    f"// {manifest['name']} ({safe_id})\n"
                    "// see AGENTS.md for full api details\n\n"
                    "mod_api.on('game_start', () => {\n"
                    "    // runs when a game starts\n"
                    "})\n"
                )

        mod_css_path = os.path.join(target_dir, "mod.css")
        if not os.path.isfile(mod_css_path):
            with open(mod_css_path, "w", encoding="utf-8") as f:
                f.write(f"/* styles for {manifest['name']} */\n")

        with open(os.path.join(target_dir, "AGENTS.md"), "w", encoding="utf-8") as f:
            f.write(self._build_agents_md(manifest, safe_id, rules, copied_assets, asset_descs=asset_descs, is_edit=is_edit, using_default_icon=using_default_icon, prompt_changed=prompt_changed))

        return {"ok": True, "id": safe_id, "folder": safe_id}

    def get_mod_template(self, folder):
        safe = os.path.basename(str(folder))
        mod_dir = os.path.normpath(os.path.join(MODS_DIR, safe))
        manifest_path = os.path.join(mod_dir, "mod.json")
        if not os.path.isdir(mod_dir) or not os.path.isfile(manifest_path):
            return None
        with open(manifest_path, "r", encoding="utf-8") as f:
            manifest = json.load(f)
        rules = ""
        asset_descs = {}
        tpl_path = os.path.join(mod_dir, "mod_template.json")
        if os.path.isfile(tpl_path):
            try:
                with open(tpl_path, "r", encoding="utf-8") as tf:
                    tdata = json.load(tf)
                    rules = str(tdata.get("rules") or "")
                    if isinstance(tdata.get("asset_descs"), dict):
                        asset_descs = tdata["asset_descs"]
            except Exception:
                pass
        assets_dir = os.path.join(mod_dir, "assets")
        assets = []
        if os.path.isdir(assets_dir):
            for fn in sorted(os.listdir(assets_dir)):
                full = os.path.join(assets_dir, fn)
                if os.path.isfile(full):
                    assets.append({
                        "path": full,
                        "filename": fn,
                        "description": str(asset_descs.get(fn) or ""),
                        "existing": True,
                    })
        icon_rel = manifest.get("icon", "")
        icon_path = os.path.join(mod_dir, icon_rel) if icon_rel else ""
        return {
            "id": str(manifest.get("id") or safe),
            "name": str(manifest.get("name") or safe),
            "author": str(manifest.get("author") or ""),
            "version": str(manifest.get("version") or "1.0.0"),
            "rules": rules,
            "has_code": self._mod_has_code(mod_dir, manifest.get("entry", "mod.js")),
            "icon_url": to_file_url(icon_path) if icon_path and os.path.isfile(icon_path) else "",
            "assets": assets,
            "folder": safe,
        }

    def detect_ides(self):
        local = os.environ.get("LOCALAPPDATA", "")
        candidates = [
            {
                "id": "antigravity",
                "name": "Antigravity IDE",
                "cmds": ["antigravity-ide", "agy"],
                "paths": [
                    os.path.join(local, "Programs", "Antigravity IDE", "bin", "antigravity-ide.cmd"),
                    os.path.join(local, "Programs", "Antigravity IDE", "Antigravity IDE.exe"),
                ],
            },
            {
                "id": "cursor",
                "name": "Cursor",
                "cmds": ["cursor"],
                "paths": [
                    os.path.join(local, "Programs", "cursor", "resources", "app", "bin", "cursor.cmd"),
                    os.path.join(local, "Programs", "Cursor", "resources", "app", "bin", "cursor.cmd"),
                    os.path.join(local, "Programs", "cursor", "Cursor.exe"),
                    os.path.join(local, "Programs", "Cursor", "Cursor.exe"),
                ],
            },
        ]
        found = []
        for item in candidates:
            exe = None
            for cmd in item["cmds"]:
                hit = shutil.which(cmd)
                if hit:
                    exe = hit
                    break
            if not exe:
                for p in item["paths"]:
                    if p and os.path.isfile(p):
                        exe = p
                        break
            if exe:
                found.append({"id": item["id"], "name": item["name"], "exe": exe})
        return found

    def open_mod_in_ide(self, folder, ide_id):
        safe = os.path.basename(str(folder))
        target = os.path.normpath(os.path.join(MODS_DIR, safe))
        if not target.startswith(os.path.normpath(MODS_DIR)) or not os.path.isdir(target):
            return False
        ides = self.detect_ides()
        match = next((i for i in ides if i["id"] == ide_id), None)
        if not match:
            return self.open_mod_folder(folder)
        try:
            exe = match["exe"]
            if exe.lower().endswith(".cmd"):
                subprocess.Popen(["cmd", "/c", exe, target], creationflags=0x08000000 if os.name == "nt" else 0)
            else:
                subprocess.Popen([exe, target])
            return True
        except Exception as err:
            print(f"[ide] failed to launch {ide_id}: {err}", flush=True)
            return self.open_mod_folder(folder)

    def remove_image_bg(self, payload):
        global _rembg_session
        try:
            import io
            from PIL import Image

            src_path = str(payload.get("path") or "")
            data_url = str(payload.get("data_url") or "")

            if data_url.startswith("data:") and "," in data_url:
                _, b64data = data_url.split(",", 1)
                img = Image.open(io.BytesIO(base64.b64decode(b64data))).convert("RGBA")
            elif src_path and os.path.isfile(src_path):
                img = Image.open(src_path).convert("RGBA")
            else:
                return {"ok": False, "error": "no image source"}

            # try rembg with weights stored inside models/
            try:
                os.makedirs(MODELS_DIR, exist_ok=True)
                os.environ["U2NET_HOME"] = MODELS_DIR
                from rembg import new_session, remove
                if _rembg_session is None:
                    _rembg_session = new_session("u2net")
                out_img = remove(img, session=_rembg_session)
            except Exception as rembg_err:
                print(f"[bg] rembg unavailable, using flood fill: {rembg_err}", flush=True)
                from collections import deque
                tolerance = int(payload.get("tolerance") or 38)
                w, h = img.size
                px = img.load()

                def color_dist(c1, c2):
                    return max(abs(c1[0] - c2[0]), abs(c1[1] - c2[1]), abs(c1[2] - c2[2]))

                corners = [px[0, 0], px[w - 1, 0], px[0, h - 1], px[w - 1, h - 1]]
                bg = (
                    sum(c[0] for c in corners) // 4,
                    sum(c[1] for c in corners) // 4,
                    sum(c[2] for c in corners) // 4,
                )
                visited = set()
                q = deque()
                for x in range(w):
                    for y in (0, h - 1):
                        if (x, y) not in visited and (px[x, y][3] == 0 or color_dist(px[x, y], bg) <= tolerance):
                            visited.add((x, y))
                            q.append((x, y))
                for y in range(h):
                    for x in (0, w - 1):
                        if (x, y) not in visited and (px[x, y][3] == 0 or color_dist(px[x, y], bg) <= tolerance):
                            visited.add((x, y))
                            q.append((x, y))
                while q:
                    x, y = q.popleft()
                    px[x, y] = (0, 0, 0, 0)
                    for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                        if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in visited:
                            if color_dist(px[nx, ny], bg) <= tolerance:
                                visited.add((nx, ny))
                                q.append((nx, ny))
                out_img = img

            buf = io.BytesIO()
            out_img.save(buf, format="PNG")
            out_b64 = base64.b64encode(buf.getvalue()).decode("ascii")
            return {"ok": True, "data_url": f"data:image/png;base64,{out_b64}"}
        except Exception as err:
            return {"ok": False, "error": str(err)}

    def keep_temp_mod(self, folder):
        safe = os.path.basename(str(folder))
        src = os.path.normpath(os.path.join(MODS_TEMP_DIR, safe))
        dst = os.path.normpath(os.path.join(MODS_DIR, safe))
        if not src.startswith(os.path.normpath(MODS_TEMP_DIR)) or not os.path.isdir(src):
            return {"ok": False, "error": "temp mod not found"}
        if not dst.startswith(os.path.normpath(MODS_DIR)):
            return {"ok": False, "error": "invalid destination"}
        try:
            if os.path.isdir(dst):
                shutil.rmtree(dst)
            shutil.copytree(src, dst)
            return {"ok": True, "folder": safe}
        except Exception as err:
            return {"ok": False, "error": str(err)}

    def open_url(self, url):
        target = str(url or "").strip()
        if not (target.startswith("https://") or target.startswith("http://")):
            return False
        webbrowser.open(target)
        return True

    def open_mod_folder(self, folder):
        safe = os.path.basename(str(folder))
        target = os.path.normpath(os.path.join(MODS_DIR, safe))
        if not target.startswith(os.path.normpath(MODS_DIR)) or not os.path.isdir(target):
            return False
        if os.name == "nt":
            os.startfile(target)
        return True

    def check_for_update(self):
        return {**_cached_update, "checked": _update_checked}

    def force_check_for_update(self):
        global _cached_update, _update_checked
        info = check_for_update_any()
        if isinstance(info, dict):
            info["local_count"] = get_local_commit_count()
        _cached_update = info
        _update_checked = True
        return {**_cached_update, "checked": True}

    def apply_update(self):
        res = apply_update_any()
        if not res.get("ok"):
            return res
        import threading
        def restart():
            release_save_lock()
            subprocess.Popen([sys.executable, *sys.argv], cwd=BASE_DIR)
            if _app_window:
                _app_window.destroy()
        threading.Timer(0.2, restart).start()
        return {"ok": True}


# --------------------
# git auto updater
# --------------------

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


_cached_update = {"available": False}
_update_checked = False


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


def start_update_check_bg():
    import threading
    def worker():
        global _cached_update, _update_checked
        info = check_for_update_any()
        if isinstance(info, dict):
            info["local_count"] = get_local_commit_count()
        _cached_update = info
        _update_checked = True
    threading.Thread(target=worker, daemon=True).start()


def main():
    global _app_window
    acquire_save_lock()
    api().clear_temp_mods()
    set_windows_app_id()
    start_update_check_bg()
    html_path = get_asset_path("index.html")
    icon_path = get_asset_path("assets", "pawn.ico")
    js_api = api()
    _app_window = webview.create_window(
        title="Gunnar's Custom Chess",
        url=f"file:///{html_path.replace(os.sep, '/')}",
        js_api=js_api,
        width=920,
        height=760,
        min_size=(640, 560),
        background_color="#161514",
    )
    # no debug popup unless we actually need it
    webview.start(debug=False, icon=icon_path)


if __name__ == "__main__":
    main()
