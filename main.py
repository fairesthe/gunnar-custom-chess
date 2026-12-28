import ctypes
import os
import subprocess
import sys
import threading
import webbrowser
import webview

from mods_api import MODS_DIR, ModsMixin, get_asset_path
from save_state import acquire_save_lock, get_save_state, owns_save, release_save_lock, save_user_state
from updater import (
    apply_update_any,
    get_cached_update,
    refresh_update_status,
    start_update_check_bg,
)

# --------------------
# app launch setup
# --------------------

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
WEBVIEW_STORAGE_DIR = os.path.join(BASE_DIR, ".webview_storage")
_app_window = None


def set_windows_app_id():
    if os.name != "nt":
        return
    try:
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("fisheater.customchess.app")
    except Exception:
        pass


class api(ModsMixin):
    def __init__(self):
        os.makedirs(MODS_DIR, exist_ok=True)
        self._window = None

    def set_window(self, window):
        self._window = window

    def log(self, level, msg):
        print(f"[web {level}] {msg}", flush=True)

    def get_save_state(self):
        return get_save_state()

    def save_user_state(self, patch):
        return save_user_state(patch)

    def open_url(self, url):
        target = str(url or "").strip()
        if not (target.startswith("https://") or target.startswith("http://")):
            return False
        webbrowser.open(target)
        return True

    def check_for_update(self):
        return get_cached_update()

    def force_check_for_update(self):
        return refresh_update_status()

    def apply_update(self):
        res = apply_update_any()
        if not res.get("ok"):
            return res

        def restart():
            release_save_lock()
            subprocess.Popen([sys.executable, *sys.argv], cwd=BASE_DIR)
            if _app_window:
                _app_window.destroy()

        threading.Timer(0.2, restart).start()
        return {"ok": True}


def main():
    global _app_window
    acquire_save_lock()
    js_api = api()
    js_api.clear_temp_mods()
    set_windows_app_id()
    start_update_check_bg()
    html_path = get_asset_path("index.html")
    icon_path = get_asset_path("assets", "pawn.ico")
    _app_window = webview.create_window(
        title="Gunnar's Custom Chess",
        url=f"file:///{html_path.replace(os.sep, '/')}",
        js_api=js_api,
        width=920,
        height=760,
        min_size=(640, 560),
        background_color="#161514",
    )
    js_api.set_window(_app_window)
    # only the primary instance uses persistent storage so a second instance gets a fresh profile
    if owns_save():
        os.makedirs(WEBVIEW_STORAGE_DIR, exist_ok=True)
        webview.start(debug=False, icon=icon_path, private_mode=False, storage_path=WEBVIEW_STORAGE_DIR)
    else:
        webview.start(debug=False, icon=icon_path, private_mode=True)


if __name__ == "__main__":
    main()
