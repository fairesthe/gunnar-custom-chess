# Gunnar's Custom Chess

A desktop chess app for playing online with friends and making custom chess mods with AI agents.

## First-Time Setup (Windows)

If you have never used Python or Git before, follow these steps in order. You only have to do this once.

### 1. Install Git *(optional)*
You do **not** need Git to play or receive updates — if you skip this step, just download the ZIP in step 3 and the in-app update button will download updates directly from GitHub.
1. Go to https://git-scm.com/download/win
2. Download the **64-bit Git for Windows Setup** installer and run it.
3. Click **Next** through all the default options until it finishes.

### 2. Install Python
1. Go to https://www.python.org/downloads/
2. Download the latest **Python 3** installer (3.10 or newer) and run it.
3. **Important:** On the very first screen of the installer, check the box at the bottom that says **"Add python.exe to PATH"**.
4. Click **Install Now** and wait for it to finish.

### 3. Download the Game
1. Open **PowerShell** (press the Windows key, type `PowerShell`, and press Enter).
2. Pick a folder where you want to keep the game (for example, your `Documents` folder) and clone the repo:
   ```powershell
   cd "$env:USERPROFILE\Documents"
   git clone https://github.com/fairesthe/gunnar-custom-chess.git
   cd gunnar-custom-chess
   ```

### 4. Install Python Packages
Still inside the `gunnar-custom-chess` folder in PowerShell, run:
```powershell
pip install pywebview pillow
```

*(Optional)* If you want AI background removal inside the built-in PNG asset editor, also run:
```powershell
pip install "rembg[cpu]"
```

### 5. Run the Game
```powershell
python main.py
```

If a newer version is available on GitHub, an **update available** button will appear in the bottom-right corner of the title screen. Click it to pull the latest version and restart automatically.

---

## Setting Up an AI Editor for Modding (Antigravity or Cursor)

The built-in **Mod Designer** generates a `mods/<id>/` folder with an `AGENTS.md` file that gives the AI all the modding docs and rules it needs. You only need one of these editors installed.

### Option A: Antigravity
1. Download and install **Antigravity** and sign in with your account.
2. In the game, open the **Mod Designer**, create a mod, and click **open in Antigravity IDE**.
3. If the button does not open it automatically, open Antigravity manually, choose **Open Folder**, and select your mod folder inside `gunnar-custom-chess\mods\<your-mod-name>`.
4. Ask the AI agent what custom piece, rule, or visual change you want. It will automatically read `AGENTS.md` in that folder.
5. Switch back to the game — it auto-refreshes when the mod gets code — and click **test in sandbox**.

### Option B: Cursor
1. Download and install **Cursor** from https://www.cursor.com and sign in.
2. In the game, open the **Mod Designer**, create a mod, and click **open in Cursor**.
3. If the button does not open it automatically, open Cursor manually, go to **File -> Open Folder**, and select `gunnar-custom-chess\mods\<your-mod-name>`.
4. Open the AI chat/agent panel, describe your mod idea, and let it edit the files in that folder.
5. Switch back to the game and click **test in sandbox**.

---

## Troubleshooting

- **`python` or `git` is not recognized:** Close PowerShell and open a brand new window after installing them. If `python` still fails, re-run the Python installer and make sure **"Add python.exe to PATH"** is checked.
- **Auto-update says pull failed:** If you edited any tracked files in the main repo, run `git status` in PowerShell to see what changed. Custom mods inside `mods/` are separate from the main app files.
- **Reload during development:** Press `F5` inside the app window to reload. Press `Esc` in-game to toggle the menu.

## Modding Helper Scripts

- **Pack a mod to `.zip`:**
  ```powershell
  python tools/pack_mod.py <mod_id>
  ```
  Outputs `dist/<mod_id>.zip`.

- **Generate white/black team piece variants:**
  ```powershell
  python tools/forgotcolors.py <input_image> [output_dir] [base_name]
  ```
  Creates `w_<base_name>.png` and `b_<base_name>.png` with contrasting outlines.

- **Mod API docs:** See [web/assets/modding-docs.md](web/assets/modding-docs.md).
