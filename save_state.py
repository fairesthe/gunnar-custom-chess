import json
import os

# --------------------
# save file and lock
# --------------------

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
SAVE_PATH = os.path.join(BASE_DIR, "save.json")
LOCK_PATH = os.path.join(BASE_DIR, "save.lock")
_save_lock_file = None
_owns_save = False


def owns_save():
    return _owns_save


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


def get_save_state():
    data = read_save_file()
    return {
        "owns_save": _owns_save,
        "name": str(data.get("name") or ""),
        "avatar": str(data.get("avatar") or ""),
        "enabled_mods": data.get("enabled_mods") if isinstance(data.get("enabled_mods"), list) else [],
    }


def save_user_state(patch):
    if not _owns_save or not isinstance(patch, dict):
        return False
    data = read_save_file()
    for k in ("name", "avatar", "enabled_mods"):
        if k in patch:
            data[k] = patch[k]
    return write_save_file(data)
