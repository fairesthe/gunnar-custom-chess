# Gunnar's Custom Chess

A desktop chess app built with Python (`pywebview`) and HTML/CSS/JS, designed for playing online with friends and rapidly creating/sharing custom chess mods with AI agents.

## Features

- **Wood-themed chessboard** with Chess.com-style right-click annotations:
  - **Right-click square:** Red (default), Orange (`Ctrl`), Blue (`Alt`), Green (`Shift`)
  - **Right-click & drag arrow:** Orange (default), Red (`Ctrl`), Blue (`Alt`), Green (`Shift`)
- **Smooth click-to-move & pointer drag-and-drop** with exponential slide animations, legal move dots, and sound effects (move, capture, check)
- **Full standard chess rules:** castling, en passant, pawn promotion picker, check, checkmate, stalemate, threefold repetition, 50-move rule, insufficient material
- **Move history panel** (newest first) with piece icons, captured pieces bar, keyboard arrows, and `|< < > >|` navigation
- **Peer-to-peer online multiplayer** (PeerJS + Google/Cloudflare public STUN servers):
  - 4-digit room codes
  - Configurable time controls (`No limit`, `20 min`, or custom minutes)
  - Pause/resume, rewind move, resign, draw offers, 2-minute disconnect timer
  - Persistent profile (name + center-cropped `128x128` avatar) with single-instance `save.lock`
  - Export/import games as JSON
  - Automatic **temporary multi-mod sync** over WebRTC with an overall progress bar (`mods_temp/`, auto-cleaned on exit)
- **Local sandbox mode** with drag-and-drop piece toolbar, `clear`, `default setup`, and `move pieces anywhere` toggle
- **Built-in Mod System & Mod Designer:**
  - Install `.zip` mods, toggle enabled/disabled, edit templates, test in sandbox
  - **Mod Designer** generates `mods/<id>/` with `mod.json`, `mod.js`, `mod.css`, `icon.png`, `assets/`, and a self-contained `AGENTS.md` (with embedded modding docs and strict scope rules)
  - One-click **open in Antigravity IDE** / **open in Cursor**
  - Built-in **PNG asset editor** (pencil, eraser, smart anti-aliased paint bucket, 8-handle select/resize/rotate with `Shift` lock, `Ctrl+V` paste, `Ctrl+Z` undo, 20-color palette, and local `rembg` background removal)
  - Auto-refreshes when a mod gets code so you can click **test in sandbox** right away

## Setup & Usage

### Requirements
- Python 3.10+
- `pywebview`
- `pillow`
- `rembg[cpu]` (optional, for AI background removal in the asset editor)

### Run
```powershell
python main.py
```

Press `F5` to reload while developing (active games and mod designer sessions persist across reloads). Press `Esc` in-game to toggle the menu.

## Modding Helpers

- **Pack a mod to `.zip`:**
  ```powershell
  python pack_mod.py <mod_id>
  ```
  Outputs `dist/<mod_id>.zip` (excludes `AGENTS.md`, `PROMPT.md`, and `mod_template.json`).

- **Generate missing white/black team piece variants:**
  ```powershell
  python forgotcolors.py <input_image> [output_dir] [base_name]
  ```
  Creates `w_<base_name>.png` and `b_<base_name>.png` with thick contrasting outlines.

- **Mod API docs:** See [web/assets/modding-docs.md](web/assets/modding-docs.md) (also auto-embedded into every generated mod's `AGENTS.md`).

## Project Structure

```text
customchess/
├── main.py              # pywebview launcher, save lock, mod/temp-mod/bg-removal api
├── pack_mod.py          # zips mods/<id>/ into dist/<id>.zip
├── forgotcolors.py      # generates white/black outlined piece variants
├── mods/                # installed user mods
├── mods_temp/           # temporary synced mods from online host (auto-cleared)
├── models/              # local rembg u2net weights
├── dist/                # packed mod zips
└── web/
    ├── index.html
    ├── style.css
    ├── board.js         # board state, rendering, timers, history, sounds
    ├── pieces.js        # open piece registry & move/check/castling rules
    ├── net.js           # peerjs multiplayer & open event system
    ├── mods.js          # mod loader, designer, temp sync, png asset editor
    ├── vendor/          # local peerjs.min.js
    └── assets/          # piece svgs, rasterized pngs, sounds, icons, modding-docs.md
```
