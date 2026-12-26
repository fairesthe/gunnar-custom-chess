import json
import os
import sys
import zipfile

# --------------------
# mod zipper script
# --------------------

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODS_DIR = os.path.join(BASE_DIR, "mods")
DIST_DIR = os.path.join(BASE_DIR, "dist")
SKIP_FILES = {"AGENTS.md", "PROMPT.md", "mod_template.json", ".DS_Store", "Thumbs.db"}


def pack_mod(mod_folder):
    mod_dir = os.path.join(MODS_DIR, mod_folder)
    manifest_path = os.path.join(mod_dir, "mod.json")
    if not os.path.isdir(mod_dir) or not os.path.isfile(manifest_path):
        print(f"error: mod folder or mod.json not found at {mod_dir}")
        return False

    with open(manifest_path, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    mod_id = str(manifest.get("id") or mod_folder)
    os.makedirs(DIST_DIR, exist_ok=True)
    zip_path = os.path.join(DIST_DIR, f"{mod_id}.zip")

    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for root, _, files in os.walk(mod_dir):
            for name in files:
                if name in SKIP_FILES:
                    continue
                full = os.path.join(root, name)
                rel = os.path.relpath(full, mod_dir)
                zf.write(full, arcname=rel)

    print(f"packed {mod_id} --> {zip_path}")
    return True


def main():
    if len(sys.argv) < 2:
        print("usage: python pack_mod.py <mod_id>")
        sys.exit(1)
    ok = pack_mod(sys.argv[1])
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
