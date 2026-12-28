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
| `api_version` | optional | `1` | Target modding API version (currently `2`). |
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
- `history[0]` is the initial position: `{ grid, last_move: null, move: null, turn: "w", mod_state: {} }`
- `history[i]` (`i >= 1`) is the snapshot after turn `i` (`{ grid, last_move, move, turn, mod_state }`)
- `history_index` is the currently viewed snapshot index
- Turn is stored explicitly on each snapshot as `snap.turn` (`"w"` or `"b"`), falling back to parity if missing
- `mod_state` stores per-mod JSON-cloneable state at each snapshot so rewinds and history navigation restore mod state automatically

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
- `mod_api.on_turn_switch(handler, options = {})` — intercept a turn switch before it commits. Supports `{ priority }` (higher runs first, default `0`) so multiple mods resolve in deterministic order. Receives `{ prev_turn, next_turn, actor, reason, move, is_remote, grid, last_move, history_index, locked, locked_by, lock_turn(color, reason) }`. Return a turn token, `{ next_turn, lock?, reason? }`, mutate `ctx.next_turn`, or call `ctx.lock_turn(color, reason)` to prevent lower-priority hooks from overriding the turn (e.g. stun/freeze/extra turn).
- `mod_api.on_can_pick_up(handler, options = {})` — return `true`/`false` to allow picking up neutral/mind-controlled pieces or block picking up frozen ones.
- `mod_api.on_can_move(handler, options = {})` — return `true`/`false` to allow friendly fire, block lava/shielded squares, or override normal move legality.
- `mod_api.on_before_move(handler, options = {})` — inspect or cancel a move before it applies (`return false` or `ctx.cancel(reason)`), or modify `ctx.captured` (e.g. shields/HP).
- `mod_api.on_promotion(handler, options = {})` — return `{ is_promo, choices }` to customize which pieces promote, on which ranks, and what options appear in the picker.
- `mod_api.on_render_square(handler, options = {})` — re-apply custom square classes or `dataset` flags inside `render_board()` so they are never wiped on re-render. Note: only `el.className` is reset each render — if you append a child element (like a coin/icon overlay), always remove any previous one first (e.g. `el.querySelector(".my-icon")?.remove()`).
- `mod_api.set_targeting_mode({ on_select, on_cancel?, filter?, once? })` / `mod_api.clear_targeting_mode()` — capture the next board click for spells/abilities without fighting drag-and-drop (right-click cancels). Both `filter` and `on_select` receive an object: `({ row, col, piece, grid, event? })`.
- `mod_api.set_test_setup(fn)` — register a quick sandbox setup function run when the user clicks **`test`** on the mod (use it to place your custom pieces in a ready-to-play demo position)

Built-in emitted events:
| Event | Payload | When |
| --- | --- | --- |
| `"mods_loaded"` | `{ mods }` | After all enabled mods have finished loading |
| `"game_start"` | `{ online }` | When entering the board screen (local or online) |
| `"after_move"` | `{ grid, piece, from, to, captured, promotion, is_remote, next_turn }` | Right after a normal piece move (local or remote) is applied |
| `"turn_change"` | `{ prev_turn, turn, actor, reason, move, history_index, ply, is_remote, grid }` | Whenever the turn switches via move, pass, `end_turn`, rewind, navigation, reset, or online sync |
| `"rewind"` | `{ index, prev_index, prev_turn, turn, is_remote, history }` | When the latest move/turn is rewound |
| `"sync"` | `{ history, history_index, turn }` | When an online `sync` replaces board history |
| `"reset"` | `{ is_remote }` | When the board is reset |
| `"history_change"` | `{ index, prev_index, history, reason }` | When stepping through or rewinding move history |
| `"host_options_change"` | `{ values }` | When a host option toggle/select changes or syncs from the host |
| `"premove_set"` | `{ from, to, piece }` | When the local player queues a premove |
| `"premove_clear"` | `{ prev, reason }` | When a queued premove is cancelled or cleared by rewind |
| `"premove_exec"` | `{ from, to, piece }` | Right before a queued premove executes on turn switch |
| `"board_shape_change"` | `{ rows, cols, row?, col?, enabled? }` | When a mod resizes the board or toggles tiles on/off |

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
- `mod_api.find_king(grid, color)` / `mod_api.find_kings(grid, color)`
- `mod_api.is_square_attacked(grid, row, col, by_color, last_move?)`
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

### Host Game Options (Recommended for Toggles & Modes)
If your mod has optional rules, difficulty settings, or game modes, register them on the **Host Game** screen instead of inventing a separate settings modal. The host's choices are saved locally and **automatically synced to the guest** when the game connects:

- `mod_api.register_host_option(def)` — adds a control under **mod options** in the Host Game modal (hidden automatically when no options are registered).
- `mod_api.get_host_option(id, fallback = null)` — reads the active value for this mod's option (uses the host's synced value during online play).
- `mod_api.get_host_options()` — returns an object of all option values for this mod.

```js
mod_api.register_host_option({
    id: "chaos_mode",
    label: "chaos mode",
    description: "spawn an extra piece every 3 turns",
    type: "toggle", // "toggle" (default) or "select"
    default: false,
    on_change: (value, all_options) => {
        // optional callback when changed or synced from host
    },
})

// select example
mod_api.register_host_option({
    id: "speed",
    label: "event speed",
    type: "select",
    default: "normal",
    options: [
        { value: "slow", label: "slow" },
        { value: "normal", label: "normal" },
        { value: "fast", label: "fast" },
    ],
})

// read anywhere in gameplay hooks
if (mod_api.get_host_option("chaos_mode", false)) {
    // ...
}
```

### Networking (Multiplayer Sync)
- `mod_api.register_net_event(type, handler)` — handler signature: `(payload, msg) => {}`
- `mod_api.send_net_event(type, payload)` — returns `true` if sent over an open PeerJS connection
- `mod_api.net_state` — `{ role, color, code, status, ... }`

**Important for multiplayer mods:**
- Prefix custom event names with your mod ID (e.g. `"wizard_mod:zap"`) to avoid collisions.
- Do not rely on `Math.random()` independently on both clients — have the acting player compute the random result and send it in `send_net_event(...)`.
- Both players must have the exact same `id@version` enabled; otherwise the joiner is automatically kicked back to the title screen with `incompatible mods`.

### State Accessors & Turn Controls
- `mod_api.get_grid()` / `mod_api.set_grid(next)`
- `mod_api.get_history()` / `mod_api.get_history_index()` / `mod_api.get_snapshot(index?)`
- `mod_api.get_last_move()`
- `mod_api.get_premove()` / `mod_api.clear_premove(reason?)`
- `mod_api.get_turn()` — `"w"` or `"b"` (reads explicit snapshot `turn`)
- `mod_api.get_turn_number()` — current ply (`history_index`)
- `mod_api.end_turn(options)` — commit a turn through the core pipeline (snapshots `grid`, `last_move`, `turn`, and `mod_state` into `history`, runs `on_turn_switch` hooks, emits `turn_change`, checks game-end conditions, and optionally syncs online with `sync: true`). For custom actions, pass `{ move: { piece, from, to, label }, actor, reason, next_turn, mod_state, sync: true }`.
- `mod_api.pass_turn(options)` — convenience wrapper around `end_turn` that records a pass entry in history and switches the turn.
- `mod_api.get_state(fallback)` / `mod_api.set_state(value)` — per-mod state stored directly inside `history[history_index].mod_state[mod.id]`, automatically carried forward on the next turn and restored on rewind/navigation.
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
- `mod_api.play_sound(name)` — built-in names: `"move"`, `"capture"`, `"check"`, `"notify"`, `"error"`, `"boom"`, `"coin"`, `"buy"`, `"pickup"`, `"click"`, `"splash"`, `"teleport"`
- For custom sounds: `new Audio(mod_api.asset("assets/boom.mp3")).play()`
- `mod_api.end_game(winner_color, reason = "", send_event = false, event_type = "timeout")`
- `mod_api.end_draw(reason, send_event = false)`
- `mod_api.get_square_center(row, col)` — returns `{ x, y }` viewport coords
- `mod_api.get_visual_coords(row, col)` — returns `{ vr, vc }` accounting for flip
- `mod_api.get_display_coords(vr, vc)` — returns `{ row, col }` accounting for flip
- `mod_api.to_algebraic(row, col)` — e.g. `"e4"`

### Custom Board Shapes & Sizes
- `mod_api.get_board_size()` — returns `{ rows, cols }` (default `{ rows: 8, cols: 8 }`).
- `mod_api.set_board_size(rows, cols, { preserve?, preserve_mask?, keep_history? })` — resizes the board (1–100), updates the CSS grid, SVG arrow layer `viewBox`, and coordinates automatically. Boards larger than `12 × 12` stay capped inside the board viewport and enable right-click drag panning + scroll zoom (with a hint beneath the board).
- `mod_api.set_tile_enabled(row, col, enabled)` / `mod_api.is_tile_enabled(row, col)` — enable or disable individual tiles (holes, trimmed corners, bridges, extra alcoves). Tile masks and dimensions are stored on every `history` snapshot, so rewinding, history stepping, and `turn_action` / `sync` restore dynamic board shapes automatically.
- `mod_api.set_board_shape(mask)` — pass a function `(row, col) => boolean` or an array of `{ row, col }` tiles to disable.
- `mod_api.reset_board_shape()` — restores standard `8 × 8` with all tiles enabled.

### UI Slots (Preferred over Raw `side_panel` Appends)
To prevent mods from overflowing the 240px sidebar or colliding with other enabled mods, mount HUD elements into dedicated auto-hiding slots:

- `mod_api.mount_ui(slot, el, { title?, order? })` — mounts `el` inside a bounded, scrollable container and returns a `remove()` cleanup function.
  - `slot`: `"left"`, `"right"`, `"top"`, `"bottom"`, or `"side"` (bounded scrollable section below `#move-list`)
  - `order`: optional number (lower stacks first)
- `mod_api.clear_ui()` — removes all elements mounted by this mod.
- `mod_api.show_speech_bubble(row, col, text, { duration?, sync? })` — renders an auto-dismissing speech bubble anchored to the tile inside `mod_api.board_el` (flip-aware and synced to both players by default).
- `mod_api.show_floating_text(row, col, text, { color?, duration?, sync? })` — renders brief floating text anchored to the tile and synced to both players by default. **Reserve this for specific needed text info feedback** (like `+1 coin`, `-2 hp`, `frozen!`, `blocked`) — do not spam it for generic juice or move feedback.
- `mod_api.spawn_particles(row, col, { count?, color?, speed?, size?, duration?, spread?, gravity?, emoji?, sync? })` — spawns a lightweight, deterministic particle burst anchored to the tile inside `mod_api.board_el` and synced to both players by default (uses a seeded PRNG so both clients see the exact same burst). **Prefer `spawn_particles` for visual juice** (splashes, sparks, impacts, teleports, explosions, harvests, captures).
- `mod_api.shake_board({ intensity?, duration?, sync? })` — shakes `.board-wrap` briefly for heavy impacts/explosions/captures and syncs to both players by default.
- `mod_api.flash_square(row, col, { color?, duration?, sync? })` — flashes/pulses a single tile (flip-aware, auto-cleaned, synced to both players by default).
- `mod_api.banner(text, { color?, duration?, sync? })` — shows a brief non-blocking announcement centered over the board inside `.board-fx-layer` (synced to both players by default).
- `mod_api.play_fx(({ layer, duration, done }) => { ... }, { duration?, block_input?, allow_history? })` — **strongly preferred for custom multi-step animations.** Automatically skips during history scrubbing (`!is_live_play()`), mounts inside a persistent `.board-fx-layer` sibling that `render_board()` never clears, auto-cleans up after `duration` (max 6s) or when the returned promise resolves, and supports an optional auto-expiring `block_input: true` lock so a broken animation can never freeze the game.
- `mod_api.is_live_play()` — returns `true` only when viewing the latest move (`history_index === history.length - 1`). Skip cosmetic animations when this is `false`.
- `mod_api.get_fx_layer()` — returns the persistent `.board-fx-layer` inside `.board-wrap` (not cleared by `render_board()`).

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
- **Sounds:** `assets/sounds/move.mp3`, `capture.mp3`, `check.mp3`, `genericnotify.mp3`, `error.mp3`, `boom.mp3`, `coin.mp3`, `buy.mp3`, `pickup.mp3`, `click.mp3`, `splash.mp3`, `teleport.mp3`
- **Icons:** `assets/clock.svg`, `assets/default-pfp.png`, `assets/default-mod.png`

If a mod needs an asset that wasn't provided:
- Generate a clean `.svg` directly inside the mod's `assets/` folder and load it via `mod_api.asset("assets/your_piece.svg")`.
- Or copy and modify existing `.svg` / `.png` files (for example with Python + Pillow) into the mod's `assets/` folder so the mod stays self-contained.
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
- **Online sync:** Never rely on local-only HUD state for shared gameplay values. Broadcast changes with `mod_api.send_net_event(type, payload)` and re-render both clients' HUDs inside the matching `mod_api.register_net_event(type, handler)` callback.

## Game History & Rewind Rules

Keep move history (`|< < > >|` navigation and rewind) clean:

- **Should be recorded as a move:** Anything that changes the board (`grid`) or ends/passes a turn (moves, captures, castling, en passant, promotions, or custom piece placements/removals/swaps that consume a turn). Use `mod_api.end_turn({ move: { label: "...", piece, from, to }, sync: true })` or `mod_api.pass_turn({ label: "..." })` instead of mutating `history` or `turn` manually.
- **Should NOT be recorded as a move:** UI/cosmetic actions (hover highlights, animations, sounds, opening shops/modals, selecting a piece) or non-turn previews/checks.
- **Per-turn balance & state on rewind/navigation:** Store per-turn mod state (coins, cooldowns, charges, buffs) with `mod_api.set_state(obj)` / `mod_api.get_state(default_obj)` and update it inside `mod_api.on("turn_change", ...)` so it progresses deterministically per turn and stays 100% in sync on rewind, history stepping, reset, and online sync.
- **Custom turn rules:** Use `mod_api.on_turn_switch((ctx) => ..., { priority })` to implement extra turns or skipped turns cleanly without corrupting move history parity. Use `ctx.lock_turn(color, reason)` when a hard rule (freeze/stun) must win over lower-priority turn hooks. Always balance turn-altering abilities with cooldowns or costs stored via `mod_api.set_state()`.

## Keeping Clients Synced (Multiplayer)

Both regular moves and custom `end_turn` / `pass_turn` actions use the acting client as the source of truth:

- The acting client runs `on_turn_switch` hooks, commits the snapshot (with a unique `turn_id`), and sends the resolved `next_turn`, `mod_state`, `ply`, and `turn_id` to the opponent.
- The receiving client applies the move or `turn_action` with `skip_turn_hooks: true`, adopts the authoritative `next_turn` and `mod_state`, and ignores duplicate `turn_id` packets.
- **Do not run unseeded `Math.random()` independently on both clients** to decide board state, spawns, damage, or turn skips. Compute randomness on the acting client (inside `on_turn_switch` or before `end_turn`) and let the core sync payload carry the result.
- **Keep `mod_state` JSON-serializable** (plain objects, arrays, numbers, strings, booleans) because it is cloned into `history` and sent across PeerJS.
- **Never mutate `grid` or `history` directly in online games without committing a turn** — use `mod_api.end_turn({ ..., sync: true })` or broadcast a namespaced event with `mod_api.send_net_event("modid:event", payload)` and keep handlers idempotent.
- **Handle `turn_change`, `rewind`, `reset`, and `sync`:** Refresh your HUD from `mod_api.get_state()` inside those events so both clients always display the same turn, cooldowns, and resources.
- **Commit state first, animate second:** Never delay `mod_api.end_turn()` or block `on_can_pick_up` / `on_can_move` behind async timers or long animations. Apply the board change and call `end_turn` immediately so turn order and multiplayer state stay atomic, then play animations, particles, and board shake purely as non-blocking visual FX.
- **Update shared counters for both local and remote moves:** When tracking per-move or per-turn counters in `after_move` or `turn_change`, do not gate the increment behind `!payload.is_remote` — otherwise the two clients' states drift out of sync.
- **Don't cancel your own FX on `sync`:** If a mod plays a visual effect in response to an action, do not unconditionally abort it inside `on("sync")`, since the `sync` packet may be confirming that very action.
- **Show animations, sounds, and visual events to BOTH players:** Do not trigger explosions, flashes, floating text, screen shake, or custom sounds only inside local click/UI handlers. Trigger them inside shared lifecycle hooks (`after_move`, `turn_change`, `def.on_move`) or send a namespaced visual event via `mod_api.send_net_event("modid:fx", { ... })` so the opponent experiences the exact same feedback (using `get_visual_coords()` so overlays align correctly when the board is flipped).
- **Attach square-aligned FX to `mod_api.board_el` (not `mod_api.board_wrap`):** On rectangular or pannable boards, `mod_api.board_el` is centered/transformed inside `board_wrap`. Appending percentage-positioned effects (`vc * 100 / cols`, `vr * 100 / rows`) to `mod_api.board_el` keeps them locked onto the exact tile at any board shape or zoom.
- **Prefer in-world speech bubbles & visible buttons over modal overlays:** Avoid blocking fullscreen backdrop prompts when a character speaks or offers an action. Anchor a compact speech bubble near the piece/tile (inside `mod_api.board_el`) or mount crisp action buttons in a UI slot (`mod_api.mount_ui("top" | "bottom" | "left" | "right", el)`) so the board stays visible and playable.
- **Keep private action widgets scoped to the owning player:** Action buttons, shops, targeting banners, or choices that only one player can click should check `if (mod_api.is_online() && owner_color !== mod_api.get_my_color())` and stay hidden for the opponent — while keeping the resulting FX, speech bubbles, and board changes visible to both players.

## Avoiding Mod Conflicts

Because multiple mods can be enabled together and synced across players, keep your mod self-contained and polite to other mods:

- **Replacing starting pieces:** Do not unconditionally overwrite the entire starting `grid` in `game_start` — replace only the specific piece/square your mod owns (and check if another mod already placed a custom piece there first).
- **Piece IDs & registries:** Use unique lowercase IDs for custom pieces (avoid overriding standard IDs like `p`, `r`, `n`, `b`, `q`, `k` unless the mod specifically intends to rework that base piece).
- **`get_moves()` and check/checkmate:** The base game's `is_in_check()` uses every piece's `get_moves()` to compute attacked squares. If a custom piece has a charged/teleport/blast move that can jump anywhere on the board, **do not let that move target the enemy king (`target.type === "k"`)** — otherwise it will immediately trigger unblockable check or checkmate from anywhere on the board.
- **Namespacing:** Prefix custom CSS classes, DOM IDs, and `register_net_event` / `send_net_event` names with your mod ID (e.g. `vegeta-bar`, `coin_buy`) so two mods never collide.
