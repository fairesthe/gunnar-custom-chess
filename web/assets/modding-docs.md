# Gunnar's Custom Chess — Modding Docs

This guide is the complete technical reference for creating mods for **Gunnar's Custom Chess**. It is designed so a developer or AI agent can generate working, self-contained mods that drop directly into the app via **Mods → Install Mod (`.zip`)**.

---

## 1. Runtime & Architecture

The app is a `pywebview` desktop window running plain HTML/CSS/JS:
- `main.py` — launches the window, manages the `mods/` directory, unzips installed mods, serves `list_mods()`, `install_mod()`, `delete_mod()`, `read_mod_entry()`.
- `web/net.js` — PeerJS (WebRTC) multiplayer layer with an open event registry (`register_net_event`, `send_net_event`).
- `web/pieces.js` — open piece registry (`piece_registry`, `register_piece`), move helpers (`slide_moves`, `step_moves`, `pawn_moves`), check/castling/legal move logic.
- `web/board.js` — board state, DOM rendering, drag-and-drop, click-to-move, animations, history, timers, sounds, modals, sandbox piece toolbar.
- `web/mods.js` — loads enabled mods, auto-injects `mod.css`, executes `mod.js` with `new Function("mod_api", code)` in the full page context.

Mods are **unrestricted**: `mod.js` has full access to `document`, `window`, CSS, Web Audio, Canvas/SVG, and every global function/variable in the app.

---

## 2. Mod Package Structure

A mod is a `.zip` file containing a `mod.json` at the root (or inside a single top-level folder — the installer handles both).

```text
my_mod.zip
├── mod.json            # required manifest
├── mod.js              # entry script (default: "mod.js")
├── mod.css             # optional stylesheet (auto-injected if present)
├── icon.png            # optional mod list icon (png/svg/jpg/webp)
└── assets/
    ├── w_wizard.svg    # custom piece sprites
    ├── b_wizard.svg
    └── zap.mp3         # custom sound effects
```

### `mod.json` Schema

```json
{
    "id": "wizard_mod",
    "name": "Wizard Chess",
    "version": "1.0.0",
    "icon": "icon.png",
    "entry": "mod.js",
    "css": "mod.css"
}
```

| Field | Required | Default | Notes |
| --- | --- | --- | --- |
| `id` | recommended | zip filename | Lowercase alphanumeric + `-` or `_`. Used for multiplayer compatibility (`id@version`). |
| `name` | recommended | folder name | Shown in the Mods list UI. |
| `version` | recommended | `"1.0"` | Both players must have the **exact same sorted list** of `id@version` enabled to join online. |
| `icon` | optional | default pawn pfp | Relative path to an image inside the mod folder. |
| `entry` | optional | `"mod.js"` | Relative path to the JS entry file. |
| `css` | optional | `"mod.css"` | Relative path to a CSS file. Auto-injected into `<head>` if the file exists. |

---

## 3. Data Model

### Grid & Coordinates
- `grid` is an `8 × 8` array: `grid[row][col]`
- `row = 0` is rank **8** (Black's back rank)
- `row = 7` is rank **1** (White's back rank)
- `col = 0` is file **a**, `col = 7` is file **h**
- Empty square is `null`.
- Occupied square is a piece object:

```js
{
    type: "p",      // piece id registered in piece_registry (any string, no 1-letter limit)
    color: "w",     // "w" or "b"
    moved: false,   // true after the piece has moved at least once
    // mods may attach any custom properties (hp, charges, frozen, etc.)
}
```

### Move Object (in `history[i].move`)
```js
{
    piece: { type, color, moved, ... },
    from: { row, col },
    to: { row, col },
    captured: { ... } | null,
    promotion: "q" | null
}
```

### History Array
- `history[0]` is the initial position: `{ grid, last_move: null, move: null }`
- `history[i]` (`i >= 1`) is the snapshot after move `i`
- `history_index` is the currently viewed snapshot index
- Turn is derived from `(history.length - 1) % 2 === 0 ? "w" : "b"`

---

## 4. `mod_api` Reference

Every enabled mod's `mod.js` receives `mod_api` as its argument:

### Metadata & Assets
- `mod_api.id` — mod ID string
- `mod_api.name` — mod display name
- `mod_api.version` — mod version string
- `mod_api.base_url` — `file:///` base URL ending in `/`
- `mod_api.asset(rel_path)` — resolves a relative asset path to a full `file:///` URL

### Lifecycle Hooks
- `mod_api.on(event_name, handler)`
- `mod_api.emit(event_name, payload)`
- `mod_api.set_test_setup(fn)` — register a quick sandbox setup function run when the user clicks **`test`** on the mod (use it to place your custom pieces in a ready-to-play demo position)

Built-in emitted events:
| Event | Payload | When |
| --- | --- | --- |
| `"mods_loaded"` | `{ mods }` | After all enabled mods have finished loading |
| `"game_start"` | `{ online }` | When entering the board screen (local or online) |
| `"after_move"` | `{ grid, piece, from, to, captured, promotion, is_remote, next_turn }` | Right after any move (local or remote) is applied |
| `"reset"` | `{ is_remote }` | When the board is reset |
| `"history_change"` | `{ index, prev_index, history }` | When stepping through move history |

### Pieces & Move Helpers
- `mod_api.register_piece(def)`
- `mod_api.get_piece_def(type_id)`
- `mod_api.get_piece_sprite(piece)`
- `mod_api.piece_registry` — direct map of all registered pieces
- `mod_api.create_piece(type, color, extra = {})`
- `mod_api.in_bounds(row, col)`
- `mod_api.slide_moves(grid, from, piece, dirs)`
- `mod_api.step_moves(grid, from, piece, offsets)`
- `mod_api.pawn_moves(grid, from, piece, last_move)`
- `mod_api.ortho_dirs` — `[[1,0],[-1,0],[0,1],[0,-1]]`
- `mod_api.diag_dirs` — `[[1,1],[1,-1],[-1,1],[-1,-1]]`
- `mod_api.knight_offsets`
- `mod_api.king_offsets`
- `mod_api.find_king(grid, color)`
- `mod_api.is_square_attacked(grid, row, col, by_color)`
- `mod_api.is_in_check(grid, color)`
- `mod_api.get_legal_moves(grid, from, piece, last_move)`
- `mod_api.has_any_legal_move(grid, color, last_move)`

### Registering a Custom Piece
Any registered piece automatically works in:
- Board rendering & dragging
- Move history (uses its sprite icon — no hardcoded letters)
- Captured pieces row
- Local sandbox piece palette toolbar

```js
mod_api.register_piece({
    id: "wizard",
    name: "Wizard",
    sprites: {
        w: mod_api.asset("assets/w_wizard.svg"),
        b: mod_api.asset("assets/b_wizard.svg"),
    },
    get_moves: (grid, from, piece, last_move) => {
        // return array of { row, col }
        return mod_api.step_moves(grid, from, piece, [[2, 2], [-2, 2], [2, -2], [-2, -2]])
    },
    on_select: ({ grid, square, piece, legal_moves, send_event }) => {
        // optional: show custom ability buttons or highlights
    },
    on_move: ({ grid, piece, from, to, captured, is_remote, animate, send_event }) => {
        // optional: spawn/delete pieces, trigger animations, play sounds, send net events
    },
    meta: {},
})
```

> **Note:** Returning `null` from `get_moves` allows free movement. Returning an array restricts moves to those squares (and automatically filters out moves that leave your own king in check during online games).

### Networking (Multiplayer Sync)
- `mod_api.register_net_event(type, handler)` — handler signature: `(payload, msg) => {}`
- `mod_api.send_net_event(type, payload)` — returns `true` if sent over an open PeerJS connection
- `mod_api.net_state` — `{ role, color, code, status, ... }`

**Important for multiplayer mods:**
- Prefix custom event names with your mod ID (e.g. `"wizard_mod:zap"`) to avoid collisions.
- Do not rely on `Math.random()` independently on both clients — have the acting player compute the random result and send it in `send_net_event(...)`.
- Both players must have the exact same `id@version` enabled; otherwise the joiner is automatically kicked back to the title screen with `incompatible mods`.

### State Accessors
- `mod_api.get_grid()` / `mod_api.set_grid(next)`
- `mod_api.get_history()` / `mod_api.get_history_index()`
- `mod_api.get_last_move()`
- `mod_api.get_turn()` — `"w"` or `"b"`
- `mod_api.is_online()` — boolean
- `mod_api.is_flipped()` — boolean
- `mod_api.get_my_color()` — `"w"` or `"b"`
- `mod_api.get_my_profile()` / `mod_api.get_opp_profile()` — `{ name, avatar }`

### Rendering, Animation & Audio
- `mod_api.render_board()`
- `mod_api.render_history()`
- `mod_api.render_captured()`
- `mod_api.render_arrows()`
- `mod_api.render_clocks()`
- `mod_api.render_piece_toolbar()`
- `mod_api.update_turn_ui()`
- `mod_api.animate_piece_move(piece, from, to)`
- `mod_api.play_sound(name)` — built-in names: `"move"`, `"capture"`, `"check"`, `"notify"`
- For custom sounds: `new Audio(mod_api.asset("assets/boom.mp3")).play()`
- `mod_api.end_game(winner_color, reason = "", send_event = false, event_type = "timeout")`
- `mod_api.end_draw(reason, send_event = false)`
- `mod_api.get_square_center(row, col)` — returns `{ x, y }` viewport coords
- `mod_api.get_visual_coords(row, col)` — returns `{ vr, vc }` accounting for flip
- `mod_api.get_display_coords(vr, vc)` — returns `{ row, col }` accounting for flip
- `mod_api.to_algebraic(row, col)` — e.g. `"e4"`

### DOM Handles
- `mod_api.board_el` — the 8×8 grid element (`#board`)
- `mod_api.board_wrap` — `.board-wrap` (good container for absolute-positioned animations/overlays)
- `mod_api.board_column` — `.board-column` (contains opponent bar, board, self bar, sandbox toolbar)
- `mod_api.side_panel` — `.side-panel` (contains the moves list; good spot to inject custom panels)
- `mod_api.game_screen` — `#game-screen`
- `mod_api.title_screen` — `#title-screen`
- `mod_api.arrow_layer` — `#arrow-layer` (`<svg viewBox="0 0 800 800">`)
- `mod_api.piece_toolbar` — `#piece-toolbar`

---

## 5. Complete Example Mod (`wizard_mod`)

### `mod.json`
```json
{
    "id": "wizard_mod",
    "name": "Wizard Mod",
    "version": "1.0.0",
    "entry": "mod.js",
    "css": "mod.css"
}
```

### `mod.css`
```css
.wizard-flash {
    position: absolute;
    width: 12.5%;
    height: 12.5%;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(160, 110, 255, 0.9), transparent 70%);
    pointer-events: none;
    z-index: 12;
    animation: wizard-pop 380ms ease-out forwards;
}

@keyframes wizard-pop {
    from { transform: scale(0.4); opacity: 1; }
    to { transform: scale(2.2); opacity: 0; }
}
```

### `mod.js`
```js
function spawn_flash(row, col) {
    const { vr, vc } = mod_api.get_visual_coords(row, col)
    const fx = document.createElement("div")
    fx.className = "wizard-flash"
    fx.style.left = `${vc * 12.5}%`
    fx.style.top = `${vr * 12.5}%`
    mod_api.board_wrap.appendChild(fx)
    setTimeout(() => fx.remove(), 400)
}

mod_api.register_piece({
    id: "wizard",
    name: "Wizard",
    sprites: {
        w: mod_api.asset("assets/w_wizard.svg"),
        b: mod_api.asset("assets/b_wizard.svg"),
    },
    get_moves: (grid, from, piece) =>
        mod_api.step_moves(grid, from, piece, [
            [2, 2], [-2, 2], [2, -2], [-2, -2],
            [0, 2], [0, -2], [2, 0], [-2, 0],
        ]),
    on_move: ({ to }) => {
        spawn_flash(to.row, to.col)
    },
})

// replace queens with wizards when a game starts
mod_api.on("game_start", () => {
    const grid = mod_api.get_grid()
    if (grid[0][3] && grid[0][3].type === "q") {
        grid[0][3] = mod_api.create_piece("wizard", "b")
    }
    if (grid[7][3] && grid[7][3].type === "q") {
        grid[7][3] = mod_api.create_piece("wizard", "w")
    }
    mod_api.render_board()
})
```

---

## 6. Built-in Assets & Asset Creation

Mods can reuse any asset already bundled in `web/assets/` directly by path (relative to `web/`):
- **Pieces:** `assets/pieces/wp.png`, `wr.png`, `wn.png`, `wb.png`, `wq.png`, `wk.png` (and `bp.png`–`bk.png`)
- **Sounds:** `assets/sounds/move.mp3`, `capture.mp3`, `check.mp3`, `genericnotify.mp3`, `error.mp3`
- **Icons:** `assets/clock.svg`, `assets/default-pfp.png`, `assets/default-mod.png`

If a mod needs an asset that wasn't provided:
- Generate a clean `.svg` directly inside the mod's `assets/` folder and load it via `mod_api.asset("assets/your_piece.svg")`.
- Or copy and modify existing `.svg` / `.png` files (for example with Python + Pillow) into the mod's `assets/` folder so the mod stays self-contained when packed with `python tools/pack_mod.py <id>`.
- Inline asset references written as `[asset: <filename>]` in the prompt refer to `assets/<filename>` inside the mod folder.

---

## 7. Best Practices for AI Mod Authors
- Always resolve files with `mod_api.asset("relative/path")`, never hardcoded absolute paths.
- Keep piece IDs unique and lowercase (e.g. `"wizard"`, `"cannon"`, `"bomb"`).
- Always provide both `"w"` and `"b"` entries in `sprites`.
- For visual overlays inside `mod_api.board_wrap`, use `pointer-events: none` so clicking/dragging isn't blocked.
- For custom multiplayer actions, call `mod_api.register_net_event("modid:event", ...)` and keep state changes deterministic.
- Never overwrite global functions destructively unless wrapping them (save original reference first).
- Put all CSS animations and panel styles in `mod.css` so they load cleanly alongside the app's dark theme variables (`--bg-panel`, `--bg-btn`, `--text-main`, `--text-muted`, `--accent-green`, `--border-subtle`).

## HUD & Styling Guide

When adding custom HUD elements (counters, currencies, cooldowns, shop panels, buttons), match the base game theme instead of inventing new colors or layouts:

- **CSS tokens (from `style.css`):**
  - Backgrounds: `var(--bg-main)`, `var(--bg-panel)`, `var(--bg-input)`, `var(--bg-btn)`, `var(--bg-btn-hover)`
  - Text: `var(--text-main)`, `var(--text-muted)`
  - Borders: `var(--border-subtle)`
  - Accent: `var(--accent-green)`, `var(--accent-green-hover)`
- **Reusable classes:** `.btn`, `.btn-primary`, `.card`, `.muted`, `.mono`, `.row-gap`, `.stack`
- **Mounting & cleanup:** Keep custom HUD elements inside `#game-screen` (or fixed to a corner with `pointer-events: auto` and low `z-index` below modals) and reset/update them on `game_start` and `reset`.
- **Online sync:** Never rely on local-only HUD state for shared gameplay values. Broadcast changes with `mod_api.send_event(type, payload)` and re-render both clients' HUDs inside the matching `mod_api.on(type, handler)` callback.

## Game History & Rewind Rules

Keep move history (`|< < > >|` navigation and rewind) clean:

- **Should be recorded as a move:** Anything that changes the board (`grid`) or ends/passes a turn (moves, captures, castling, en passant, promotions, or custom piece placements/removals/swaps that consume a turn).
- **Should NOT be recorded as a move:** UI/cosmetic actions (hover highlights, animations, sounds, opening shops/modals, selecting a piece) or non-turn previews/checks.
- **Custom state on rewind/navigation:** If your mod tracks extra gameplay state (coins, cooldowns, charges), derive it from history or reset/resync it cleanly when the board resets or rewinds so the HUD never desyncs from the board.

## Avoiding Mod Conflicts

Because multiple mods can be enabled together and synced across players, keep your mod self-contained and polite to other mods:

- **Replacing starting pieces:** Do not unconditionally overwrite the entire starting `grid` in `game_start` — replace only the specific piece/square your mod owns (and check if another mod already placed a custom piece there first).
- **Piece IDs & registries:** Use unique lowercase IDs for custom pieces (avoid overriding standard IDs like `p`, `r`, `n`, `b`, `q`, `k` unless the mod specifically intends to rework that base piece).
- **`get_moves()` and check/checkmate:** The base game's `is_in_check()` uses every piece's `get_moves()` to compute attacked squares. If a custom piece has a charged/teleport/blast move that can jump anywhere on the board, **do not let that move target the enemy king (`target.type === "k"`)** — otherwise it will immediately trigger unblockable check or checkmate from anywhere on the board.
- **Namespacing:** Prefix custom CSS classes, DOM IDs, and `register_net_event` / `send_net_event` names with your mod ID (e.g. `vegeta-bar`, `coin_buy`) so two mods never collide.
