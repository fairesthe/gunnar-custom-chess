// --------------------
// board state and refs
// --------------------

const files = ["a", "b", "c", "d", "e", "f", "g", "h"]
const default_avatar = "assets/default-pfp.png"
const board_el = document.getElementById("board")
const arrow_layer = document.getElementById("arrow-layer")
const drag_ghost = document.getElementById("drag-ghost")
const move_list_el = document.getElementById("move-list")

const title_screen = document.getElementById("title-screen")
const game_screen = document.getElementById("game-screen")
const avatar_btn = document.getElementById("avatar-btn")
const avatar_input = document.getElementById("avatar-input")
const title_avatar = document.getElementById("title-avatar")
const name_input = document.getElementById("name-input")
const play_local_btn = document.getElementById("play-local-btn")
const title_host_btn = document.getElementById("title-host-btn")
const title_join_input = document.getElementById("title-join-input")
const title_join_btn = document.getElementById("title-join-btn")
const join_error_el = document.getElementById("join-error")

const host_modal = document.getElementById("host-modal")
const host_code_text = document.getElementById("host-code-text")
const copy_code_btn = document.getElementById("copy-code-btn")
const cancel_host_btn = document.getElementById("cancel-host-btn")
const tc_btns = Array.from(document.querySelectorAll(".tc-btn"))
const tc_custom_row = document.getElementById("tc-custom-row")
const tc_custom_input = document.getElementById("tc-custom-input")

const hamburger_btn = document.getElementById("hamburger-btn")
const menu_modal = document.getElementById("menu-modal")
const actions_modal = document.getElementById("actions-modal")
const actions_code_box = document.getElementById("actions-code-box")
const actions_code_text = document.getElementById("actions-code-text")
const actions_copy_btn = document.getElementById("actions-copy-btn")
const open_actions_btn = document.getElementById("open-actions-btn")
const actions_back_btn = document.getElementById("actions-back-btn")
const resign_btn = document.getElementById("resign-btn")
const offer_draw_btn = document.getElementById("offer-draw-btn")
const export_btn = document.getElementById("export-btn")
const import_btn = document.getElementById("import-btn")
const json_modal = document.getElementById("json-modal")
const json_modal_title = document.getElementById("json-modal-title")
const json_textarea = document.getElementById("json-textarea")
const json_close_btn = document.getElementById("json-close-btn")
const json_action_btn = document.getElementById("json-action-btn")
const draw_modal = document.getElementById("draw-modal")
const draw_decline_btn = document.getElementById("draw-decline-btn")
const draw_accept_btn = document.getElementById("draw-accept-btn")
const pause_btn = document.getElementById("pause-btn")
const pause_overlay = document.getElementById("pause-overlay")
const rewind_btn = document.getElementById("rewind-btn")
const reset_btn = document.getElementById("reset-btn")
const menu_title_btn = document.getElementById("menu-title-btn")
const menu_close_btn = document.getElementById("menu-close-btn")
const confirm_modal = document.getElementById("confirm-modal")
const confirm_msg = document.getElementById("confirm-msg")
const confirm_cancel_btn = document.getElementById("confirm-cancel-btn")
const confirm_ok_btn = document.getElementById("confirm-ok-btn")
let pending_confirm = null

const gameover_modal = document.getElementById("gameover-modal")
const gameover_avatar = document.getElementById("gameover-avatar")
const gameover_title = document.getElementById("gameover-title")
const gameover_reason = document.getElementById("gameover-reason")
const gameover_title_btn = document.getElementById("gameover-title-btn")
const promo_modal = document.getElementById("promo-modal")
const promo_choices = document.getElementById("promo-choices")
const disconnect_banner = document.getElementById("disconnect-banner")

const opp_bar = document.getElementById("opp-bar")
const opp_avatar = document.getElementById("opp-avatar")
const opp_name = document.getElementById("opp-name")
const opp_captured_el = document.getElementById("opp-captured")
const opp_clock_el = document.getElementById("opp-clock")
const opp_clock_text = document.getElementById("opp-clock-text")
const self_avatar = document.getElementById("self-avatar")
const self_name = document.getElementById("self-name")
const self_captured_el = document.getElementById("self-captured")
const self_clock_el = document.getElementById("self-clock")
const self_clock_text = document.getElementById("self-clock-text")
const piece_toolbar = document.getElementById("piece-toolbar")
let toolbar_drag = null
let sandbox_free_move = false

// --------------------
// sound effects
// --------------------

const sound_files = {
    move: "assets/sounds/move.mp3",
    capture: "assets/sounds/capture.mp3",
    check: "assets/sounds/check.mp3",
    notify: "assets/sounds/genericnotify.mp3",
}

// preload small pools so rapid moves never drop sounds while decoding
const sound_pools = {}
const sound_pool_idx = {}

for (const [name, src] of Object.entries(sound_files)) {
    const pool = []
    for (let i = 0; i < 4; i++) {
        const a = new Audio(src)
        a.preload = "auto"
        a.volume = 0.65
        a.load()
        pool.push(a)
    }
    sound_pools[name] = pool
    sound_pool_idx[name] = 0
}

function play_sound(name) {
    const pool = sound_pools[name]
    if (!pool || !pool.length) return
    const idx = sound_pool_idx[name]
    sound_pool_idx[name] = (idx + 1) % pool.length
    const audio = pool[idx]
    try {
        audio.currentTime = 0
        const p = audio.play()
        if (p && typeof p.catch === "function") {
            p.catch(() => {})
        }
    } catch {}
}

let json_mode = "export"

const first_btn = document.getElementById("first-btn")
const prev_btn = document.getElementById("prev-btn")
const next_btn = document.getElementById("next-btn")
const last_btn = document.getElementById("last-btn")

// chess.com arrow colors
const arrow_colors = {
    orange: "rgba(255, 170, 0, 0.85)",
    red: "rgba(235, 97, 80, 0.85)",
    blue: "rgba(82, 176, 220, 0.85)",
    green: "rgba(172, 206, 89, 0.85)",
}

let grid = build_start_position()
let selected = null
let legal_moves = []
let last_move = null
let flipped = false
let square_els = []

// history stores snapshots and structured move data so custom pieces need no letter codes
let history = [{ grid: clone_grid(grid), last_move: null, move: null }]
let history_index = 0

// right click annotations
let marked_squares = new Map()
let arrows = []
let right_drag = null

// left click pointer drag
let piece_drag = null

// profile state
let my_profile = load_profile()
let opp_profile = null

// timer and disconnect state
let selected_tc_min = 0
let selected_host_color = "w"
let time_control_ms = 0
let clocks = { w: 0, b: 0 }
let clock_timer = null
let last_tick = 0
let game_over = false
let paused = false
let in_online_game = false
let disconnect_timer = null
let disconnect_left_ms = 0

// --------------------
// profile helpers
// --------------------

function make_default_name() {
    const num = Math.floor(Math.random() * 90) + 10
    return `chess${num}`
}

function load_profile() {
    let name = ""
    let avatar = default_avatar
    try {
        name = localStorage.getItem("cc_name") || ""
        avatar = localStorage.getItem("cc_avatar") || default_avatar
    } catch {
        // storage unavailable
    }
    if (!name) {
        name = make_default_name()
        try { localStorage.setItem("cc_name", name) } catch {}
    }
    return { name, avatar }
}

function save_profile() {
    try {
        localStorage.setItem("cc_name", my_profile.name)
        localStorage.setItem("cc_avatar", my_profile.avatar)
    } catch {
        // quota or storage unavailable
    }
    if (window.pywebview && window.pywebview.api && window.pywebview.api.save_user_state) {
        window.pywebview.api.save_user_state({
            name: my_profile.name,
            avatar: my_profile.avatar,
        })
    }
}

async function hydrate_profile_from_save() {
    if (!window.pywebview || !window.pywebview.api || !window.pywebview.api.get_save_state) return
    try {
        const s = await window.pywebview.api.get_save_state()
        if (s && s.owns_save) {
            if (s.name) my_profile.name = s.name
            if (s.avatar) my_profile.avatar = s.avatar
            update_profile_ui()
        }
    } catch {}
}

window.addEventListener("pywebviewready", hydrate_profile_from_save)

function update_profile_ui() {
    title_avatar.src = my_profile.avatar || default_avatar
    name_input.value = my_profile.name
    self_avatar.src = my_profile.avatar || default_avatar
    self_name.textContent = my_profile.name

    if (net_state.status === "connected" || in_online_game) {
        opp_bar.hidden = false
        resign_btn.hidden = false
        offer_draw_btn.hidden = false
        piece_toolbar.hidden = true
        opp_avatar.src = (opp_profile && opp_profile.avatar) || default_avatar
        opp_name.textContent = (opp_profile && opp_profile.name) || "opponent"
    } else {
        opp_bar.hidden = true
        resign_btn.hidden = true
        offer_draw_btn.hidden = true
        piece_toolbar.hidden = false
        render_piece_toolbar()
    }
}

function format_clock(ms) {
    const safe = Math.max(0, Math.ceil(ms / 1000))
    const mins = Math.floor(safe / 60)
    const secs = safe % 60
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
}

function render_clocks() {
    if (time_control_ms <= 0 || game_screen.hidden) {
        opp_clock_el.hidden = true
        self_clock_el.hidden = true
        return
    }
    const my_color = net_state.status === "connected" ? net_state.color : "w"
    const opp_color = my_color === "w" ? "b" : "w"
    const turn = get_turn()

    self_clock_el.hidden = false
    opp_clock_el.hidden = false
    self_clock_text.textContent = format_clock(clocks[my_color])
    opp_clock_text.textContent = format_clock(clocks[opp_color])

    self_clock_el.className = `clock mono${!game_over && turn === my_color ? " active" : ""}${clocks[my_color] <= 10000 ? " low" : ""}`
    opp_clock_el.className = `clock mono${!game_over && turn === opp_color ? " active" : ""}${clocks[opp_color] <= 10000 ? " low" : ""}`
}

const pause_icon_svg = `<svg class="btn-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`
const resume_icon_svg = `<svg class="btn-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>`

function set_paused(next, is_remote = false) {
    paused = Boolean(next)
    pause_overlay.hidden = !paused
    pause_btn.innerHTML = paused
        ? `${resume_icon_svg}<span>resume game</span>`
        : `${pause_icon_svg}<span>pause game</span>`
    last_tick = Date.now()
    if (paused) {
        selected = null
        piece_drag = null
        drag_ghost.hidden = true
        document.body.classList.remove("is-dragging")
    }
    render_board()
    render_clocks()

    if (!is_remote && net_state.status === "connected") {
        send_net_event("pause", { paused })
    }
}

function stop_clock() {
    if (clock_timer) {
        clearInterval(clock_timer)
        clock_timer = null
    }
}

function stop_disconnect_timer() {
    if (disconnect_timer) {
        clearInterval(disconnect_timer)
        disconnect_timer = null
    }
    disconnect_left_ms = 0
    disconnect_banner.hidden = true
}

function start_disconnect_timer() {
    if (game_over || !in_online_game || disconnect_timer) return
    disconnect_left_ms = 120000
    disconnect_banner.hidden = false
    disconnect_banner.textContent = `opponent left, ends in ${format_clock(disconnect_left_ms)}`
    let prev = Date.now()
    disconnect_timer = setInterval(() => {
        if (game_over || !in_online_game) {
            stop_disconnect_timer()
            return
        }
        const now = Date.now()
        disconnect_left_ms = Math.max(0, disconnect_left_ms - (now - prev))
        prev = now
        disconnect_banner.textContent = `opponent left, ends in ${format_clock(disconnect_left_ms)}`
        if (disconnect_left_ms <= 0) {
            stop_disconnect_timer()
            const winner = net_state.color || "w"
            end_game(winner, "opponent disconnected", false)
        }
    }, 250)
}

function render_captured() {
    const my_color = net_state.status === "connected" ? net_state.color : "w"
    const by_color = { w: [], b: [] }
    for (let i = 1; i <= history_index; i++) {
        const mv = history[i].move
        if (mv && mv.captured) {
            by_color[mv.piece.color].push(mv.captured)
        }
    }
    const fill = (el, list) => {
        el.innerHTML = ""
        for (const p of list) {
            const img = document.createElement("img")
            img.src = get_piece_sprite(p)
            img.alt = p.type
            el.appendChild(img)
        }
    }
    fill(self_captured_el, by_color[my_color])
    fill(opp_captured_el, by_color[my_color === "w" ? "b" : "w"])
}

function position_key(g, turn) {
    return turn + ":" + g.map((r) => r.map((p) => (p ? p.color + p.type : ".")).join("")).join("/")
}

function is_insufficient_material(g) {
    const minors = []
    for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
            const p = g[r][c]
            if (!p || p.type === "k") continue
            if (p.type === "p" || p.type === "r" || p.type === "q") return false
            minors.push(p)
        }
    }
    return minors.length <= 1
}

function is_threefold_repetition() {
    const counts = new Map()
    for (let i = 0; i < history.length; i++) {
        const turn = i % 2 === 0 ? "w" : "b"
        const key = position_key(history[i].grid, turn)
        const next = (counts.get(key) || 0) + 1
        if (next >= 3) return true
        counts.set(key, next)
    }
    return false
}

function is_fifty_move_draw() {
    let half_moves = 0
    for (let i = history.length - 1; i >= 1; i--) {
        const mv = history[i].move
        if (!mv || mv.captured || mv.piece.type === "p") break
        half_moves++
    }
    return half_moves >= 100
}

function end_draw(reason, send_event = false) {
    if (game_over) return
    game_over = true
    stop_clock()
    stop_disconnect_timer()
    gameover_avatar.hidden = true
    gameover_title.textContent = "Draw!"
    gameover_reason.textContent = reason
    gameover_reason.hidden = false
    gameover_modal.hidden = false
    play_sound("notify")
    render_clocks()
    if (send_event && net_state.status === "connected") {
        send_net_event("draw_accept", { reason })
    }
}

function end_game(winner_color, reason = "", send_event = false, event_type = "timeout") {
    if (game_over) return
    game_over = true
    stop_clock()
    stop_disconnect_timer()

    const my_color = net_state.color || "w"
    const is_me = winner_color === my_color
    const winner_name = is_me
        ? my_profile.name
        : (opp_profile ? opp_profile.name : "opponent")
    const winner_pfp = is_me
        ? (my_profile.avatar || default_avatar)
        : (opp_profile && opp_profile.avatar ? opp_profile.avatar : default_avatar)

    gameover_avatar.src = winner_pfp
    gameover_avatar.hidden = false
    gameover_title.textContent = `${winner_name} Won!`
    if (reason) {
        gameover_reason.textContent = reason
        gameover_reason.hidden = false
    } else {
        gameover_reason.hidden = true
    }
    gameover_modal.hidden = false
    play_sound("notify")
    render_clocks()

    if (send_event && net_state.status === "connected") {
        send_net_event(event_type, { winner: winner_color, reason })
    }
}

function start_clock(minutes) {
    stop_clock()
    time_control_ms = Math.max(0, Number(minutes) || 0) * 60 * 1000
    clocks = { w: time_control_ms, b: time_control_ms }
    game_over = false
    gameover_modal.hidden = true
    render_clocks()

    if (time_control_ms <= 0) return

    last_tick = Date.now()
    clock_timer = setInterval(() => {
        if (game_over || paused || game_screen.hidden) {
            last_tick = Date.now()
            return
        }
        const now = Date.now()
        const dt = now - last_tick
        last_tick = now
        const turn = get_turn()
        clocks[turn] = Math.max(0, clocks[turn] - dt)
        render_clocks()
        if (clocks[turn] <= 0) {
            const winner = turn === "w" ? "b" : "w"
            end_game(winner, "time out", true, "timeout")
        }
    }, 100)
}

function crop_and_resize_avatar(file, size = 128) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = reject
        reader.onload = () => {
            const img = new Image()
            img.onerror = reject
            img.onload = () => {
                const canvas = document.createElement("canvas")
                canvas.width = size
                canvas.height = size
                const ctx = canvas.getContext("2d")
                // center crop to square before scaling down for small payloads
                const side = Math.min(img.width, img.height)
                const sx = (img.width - side) / 2
                const sy = (img.height - side) / 2
                ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size)
                resolve(canvas.toDataURL("image/jpeg", 0.82))
            }
            img.src = reader.result
        }
        reader.readAsDataURL(file)
    })
}

// --------------------
// coordinate helpers
// --------------------

function clone_grid(source) {
    return source.map((row) => row.map((cell) => (cell ? { ...cell } : null)))
}

function clone_move(move) {
    if (!move) return null
    return {
        from: { ...move.from },
        to: { ...move.to },
    }
}

function to_algebraic(row, col) {
    return `${files[col]}${8 - row}`
}

function sq_key(row, col) {
    return `${row},${col}`
}

function is_same_sq(a, b) {
    return Boolean(a && b && a.row === b.row && a.col === b.col)
}

function get_display_coords(visual_row, visual_col) {
    if (flipped) {
        return { row: 7 - visual_row, col: 7 - visual_col }
    }
    return { row: visual_row, col: visual_col }
}

function get_visual_coords(row, col) {
    if (flipped) {
        return { vr: 7 - row, vc: 7 - col }
    }
    return { vr: row, vc: col }
}

function get_square_from_point(client_x, client_y) {
    const rect = board_el.getBoundingClientRect()
    if (
        client_x < rect.left ||
        client_x >= rect.right ||
        client_y < rect.top ||
        client_y >= rect.bottom
    ) {
        return null
    }
    const vc = Math.floor(((client_x - rect.left) / rect.width) * 8)
    const vr = Math.floor(((client_y - rect.top) / rect.height) * 8)
    return get_display_coords(vr, vc)
}

function get_mark_color(event, is_arrow) {
    // chess.com mapping differs between square highlight and arrow default
    if (event.ctrlKey) return is_arrow ? "red" : "orange"
    if (event.altKey) return "blue"
    if (event.shiftKey) return "green"
    return is_arrow ? "orange" : "red"
}

// --------------------
// movement and history
// --------------------

function get_turn() {
    // even ply count means white to move, odd means black
    if (!Array.isArray(history) || history.length === 0) return "w"
    return (history.length - 1) % 2 === 0 ? "w" : "b"
}

function ensure_valid_turn_state() {
    if (!Array.isArray(history) || history.length === 0) {
        history = [{ grid: clone_grid(grid), last_move: null, move: null }]
        history_index = 0
        return
    }
    if (!Number.isInteger(history_index) || history_index < 0 || history_index >= history.length) {
        history_index = history.length - 1
    }
}

function can_pick_up(piece) {
    if (!piece || game_over || paused) return false
    if (in_online_game && net_state.status !== "connected") return false
    if (net_state.status === "connected") {
        if (history_index !== history.length - 1) return false
        if (piece.color !== net_state.color) return false
    }

    return true
}

function update_turn_ui() {
    ensure_valid_turn_state()
    const my_color = net_state.status === "connected" ? net_state.color : "w"
    const turn = get_turn() === "b" ? "b" : "w"
    const online = net_state.status === "connected"
    self_name.classList.toggle("waiting", online && turn !== my_color)
    opp_name.classList.toggle("waiting", online && turn === my_color)
    render_clocks()
}

function is_premove_turn(piece) {
    if (!piece || game_over || paused) return false
    if (net_state.status !== "connected") return false
    if (history_index !== history.length - 1) return false
    return piece.color === net_state.color && get_turn() !== net_state.color
}

let pending_premove = null

function clear_premove() {
    if (!pending_premove) return
    pending_premove = null
    render_board()
}

function can_move(piece, from, to, is_remote = false) {
    if (!piece || game_over || paused) return false
    if (is_same_sq(from, to)) return false

    // local sandbox follows legal moves unless free-move is checked
    if (!in_online_game && net_state.status !== "connected" && sandbox_free_move) {
        return true
    }

    // lock the board while disconnected during an online game
    if (!is_remote && in_online_game && net_state.status !== "connected") {
        return false
    }

    if (!is_remote && net_state.status === "connected") {
        if (history_index !== history.length - 1) return false
        if (piece.color !== net_state.color) return false
        if (get_turn() !== net_state.color) return false
    }

    const allowed = get_legal_moves(grid, from, piece, last_move)
    if (Array.isArray(allowed)) {
        return allowed.some((sq) => sq.row === to.row && sq.col === to.col)
    }

    return true
}

function get_square_center(row, col) {
    const rect = board_el.getBoundingClientRect()
    const { vr, vc } = get_visual_coords(row, col)
    const sq_w = rect.width / 8
    const sq_h = rect.height / 8
    return {
        x: rect.left + (vc + 0.5) * sq_w,
        y: rect.top + (vr + 0.5) * sq_h,
    }
}

function animate_piece_move(piece, from, to) {
    const start = get_square_center(from.row, from.col)
    const end = get_square_center(to.row, to.col)
    const el = document.createElement("img")
    el.className = "anim-piece"
    el.src = get_piece_sprite(piece)
    el.alt = ""
    el.style.left = `${start.x}px`
    el.style.top = `${start.y}px`
    document.body.appendChild(el)

    // keep destination hidden while the clone slides in
    const { vr, vc } = get_visual_coords(to.row, to.col)
    const dest_slot = square_els[vr * 8 + vc]
    if (dest_slot && dest_slot.img_el) {
        dest_slot.img_el.style.opacity = "0"
    }

    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            el.style.left = `${end.x}px`
            el.style.top = `${end.y}px`
        })
    })

    const finish = () => {
        el.remove()
        if (dest_slot && dest_slot.img_el) {
            dest_slot.img_el.style.opacity = ""
        }
    }

    el.addEventListener("transitionend", finish, { once: true })
    setTimeout(finish, 300)
}

function select_square(sq) {
    selected = sq
    legal_moves = []
    if (!sq) return
    const piece = grid[sq.row][sq.col]
    if (!piece) return

    const moves = get_legal_moves(grid, sq, piece, last_move)
    if (Array.isArray(moves)) {
        legal_moves = moves
    }

    const def = get_piece_def(piece.type)
    if (def && typeof def.on_select === "function") {
        def.on_select({
            grid,
            square: sq,
            piece,
            legal_moves,
            send_event: send_net_event,
        })
    }
}

function prompt_promotion(color, on_pick) {
    promo_choices.innerHTML = ""
    for (const type of ["q", "r", "b", "n"]) {
        const btn = document.createElement("button")
        btn.type = "button"
        btn.className = "btn promo-btn"
        const img = document.createElement("img")
        img.src = get_piece_sprite({ type, color })
        img.alt = type
        btn.appendChild(img)
        btn.addEventListener("click", () => {
            promo_modal.hidden = true
            on_pick(type)
        })
        promo_choices.appendChild(btn)
    }
    promo_modal.hidden = false
}

function move_piece(from, to, animate = false, is_remote = false, promotion = null) {
    if (is_remote && history_index !== history.length - 1) {
        go_to_history(history.length - 1)
    }

    const piece = grid[from.row][from.col]
    // queue premove when dragging or clicking our own piece on opponent turn
    if (!is_remote && is_premove_turn(piece) && !is_same_sq(from, to)) {
        pending_premove = { from: { row: from.row, col: from.col }, to: { row: to.row, col: to.col } }
        selected = null
        legal_moves = []
        render_board()
        return true
    }
    if (!can_move(piece, from, to, is_remote)) return false

    const is_promo = piece.type === "p" && (to.row === 0 || to.row === 7)
    if (is_promo && !is_remote && !promotion) {
        prompt_promotion(piece.color, (chosen) => {
            move_piece(from, to, animate, false, chosen)
        })
        return true
    }

    let captured = grid[to.row][to.col]
    // en passant capture removes the passed pawn
    if (piece.type === "p" && from.col !== to.col && !captured) {
        captured = grid[from.row][to.col]
        grid[from.row][to.col] = null
    }

    const final_type = is_promo ? (promotion || "q") : piece.type
    grid[to.row][to.col] = { ...piece, type: final_type, moved: true }
    grid[from.row][from.col] = null

    last_move = { from, to }

    // branch off if we moved while viewing an older snapshot
    if (history_index < history.length - 1) {
        history = history.slice(0, history_index + 1)
    }

    history.push({
        grid: clone_grid(grid),
        last_move: clone_move(last_move),
        move: {
            piece: { ...piece },
            from: { ...from },
            to: { ...to },
            captured: captured ? { ...captured } : null,
            promotion: is_promo ? final_type : null,
        },
    })
    history_index = history.length - 1

    const def = get_piece_def(piece.type)
    if (def && typeof def.on_move === "function") {
        def.on_move({
            grid,
            piece: grid[to.row][to.col],
            from,
            to,
            captured,
            is_remote,
            animate: animate_piece_move,
            send_event: send_net_event,
        })
    }

    select_square(null)
    clear_annotations()
    render_board()
    render_history()
    render_captured()
    update_turn_ui()

    if (animate) {
        animate_piece_move(piece, from, to)
    }

    if (!is_remote && net_state.status === "connected") {
        send_net_event("move", { from, to, promotion: is_promo ? final_type : null })
    }

    const next_turn = get_turn()
    if (typeof emit_mod_event === "function") {
        emit_mod_event("after_move", {
            grid,
            piece: grid[to.row][to.col],
            from,
            to,
            captured,
            promotion: is_promo ? final_type : null,
            is_remote,
            next_turn,
        })
    }
    const next_in_check = is_in_check(grid, next_turn)
    if (next_in_check) {
        play_sound("check")
    } else if (captured) {
        play_sound("capture")
    } else {
        play_sound("move")
    }

    render_captured()

    if (in_online_game || net_state.status === "connected") {
        // backup win check in case a mod lets the king get captured or removed
        if ((captured && captured.type === "k") || !find_king(grid, next_turn)) {
            end_game(piece.color, "king captured", false)
        } else if (!has_any_legal_move(grid, next_turn, last_move)) {
            if (next_in_check) {
                end_game(piece.color, "checkmate", false)
            } else {
                end_draw("stalemate", false)
            }
        } else if (is_insufficient_material(grid)) {
            end_draw("insufficient material", false)
        } else if (is_threefold_repetition()) {
            end_draw("threefold repetition", false)
        } else if (is_fifty_move_draw()) {
            end_draw("50-move rule", false)
        }
    }

    if (is_remote && !game_over && !paused && pending_premove && get_turn() === net_state.color) {
        const pm = pending_premove
        pending_premove = null
        move_piece(pm.from, pm.to, true, false, null)
    }

    return true
}

function rewind_move(is_remote = false) {
    if (history.length <= 1) return
    history.pop()
    history_index = history.length - 1
    const snap = history[history_index]
    grid = clone_grid(snap.grid)
    last_move = clone_move(snap.last_move)
    selected = null
    clear_annotations()
    render_board()
    render_history()
    render_captured()
    update_turn_ui()

    if (!is_remote && net_state.status === "connected") {
        send_net_event("rewind", {})
    }
}

function go_to_history(index) {
    const clamped = Math.max(0, Math.min(history.length - 1, index))
    if (clamped === history_index) return
    const prev_index = history_index
    history_index = clamped
    const snap = history[history_index]
    grid = clone_grid(snap.grid)
    last_move = clone_move(snap.last_move)
    selected = null
    clear_annotations()
    render_board()
    render_history()
    render_captured()

    if (clamped === prev_index + 1 && snap.move) {
        animate_piece_move(snap.move.piece, snap.move.from, snap.move.to)
        if (is_in_check(grid, clamped % 2 === 0 ? "w" : "b")) {
            play_sound("check")
        } else if (snap.move.captured) {
            play_sound("capture")
        } else {
            play_sound("move")
        }
    } else if (clamped === prev_index - 1 && history[prev_index] && history[prev_index].move) {
        const prev_move = history[prev_index].move
        animate_piece_move(prev_move.piece, prev_move.to, prev_move.from)
        play_sound(prev_move.captured ? "capture" : "move")
    }
    if (typeof emit_mod_event === "function") {
        emit_mod_event("history_change", { index: history_index, prev_index, history })
    }
}

function clear_annotations() {
    marked_squares.clear()
    arrows = []
    render_arrows()
}

function toggle_marked_square(row, col, color) {
    const key = sq_key(row, col)
    if (marked_squares.get(key) === color) {
        marked_squares.delete(key)
    } else {
        marked_squares.set(key, color)
    }
    render_board()
}

function toggle_arrow(from, to, color) {
    const idx = arrows.findIndex(
        (a) => is_same_sq(a.from, from) && is_same_sq(a.to, to) && a.color === color
    )
    if (idx >= 0) {
        arrows.splice(idx, 1)
    } else {
        arrows.push({ from, to, color })
    }
    render_arrows()
}

function reset_board(is_remote = false) {
    if (typeof testing_mod_folder !== "undefined") {
        testing_mod_folder = ""
    }
    if (typeof back_to_mod_btn !== "undefined" && back_to_mod_btn) {
        back_to_mod_btn.hidden = true
    }
    const back_hint = document.getElementById("back-to-mod-hint")
    if (back_hint) back_hint.hidden = true
    grid = build_start_position()
    selected = null
    last_move = null
    pending_premove = null
    set_paused(false, true)
    history = [{ grid: clone_grid(grid), last_move: null, move: null }]
    history_index = 0
    piece_drag = null
    right_drag = null
    drag_ghost.hidden = true
    document.body.classList.remove("is-dragging")
    clear_annotations()
    render_board()
    render_history()
    render_captured()
    update_turn_ui()
    if (time_control_ms > 0) {
        start_clock(time_control_ms / 60000)
    }

    if (!is_remote && net_state.status === "connected") {
        send_net_event("reset", {})
    }
    if (typeof emit_mod_event === "function") {
        emit_mod_event("reset", { is_remote })
    }
}

// --------------------
// rendering helpers
// --------------------

function create_coord_label(text, kind) {
    const span = document.createElement("span")
    span.className = `coord ${kind}`
    span.textContent = text
    return span
}

function create_piece_el(piece) {
    const img = document.createElement("img")
    img.className = "piece"
    img.src = get_piece_sprite(piece)
    img.alt = `${piece.color} ${piece.type}`
    img.draggable = false
    return img
}

function init_board_dom() {
    board_el.innerHTML = ""
    square_els = []

    for (let vr = 0; vr < 8; vr++) {
        for (let vc = 0; vc < 8; vc++) {
            const sq_el = document.createElement("div")
            sq_el.className = "square"

            const rank_el = create_coord_label("", "rank")
            const file_el = create_coord_label("", "file")
            const dot_el = document.createElement("span")
            dot_el.className = "move-dot"
            dot_el.hidden = true
            sq_el.appendChild(rank_el)
            sq_el.appendChild(file_el)
            sq_el.appendChild(dot_el)

            board_el.appendChild(sq_el)
            square_els.push({ sq_el, rank_el, file_el, dot_el, img_el: null, sprite_src: "" })
        }
    }
}

function render_board() {
    if (!square_els.length) {
        init_board_dom()
    }

    let idx = 0
    for (let vr = 0; vr < 8; vr++) {
        for (let vc = 0; vc < 8; vc++) {
            const slot = square_els[idx++]
            const { sq_el, rank_el, file_el, dot_el } = slot
            const { row, col } = get_display_coords(vr, vc)
            const is_light = (row + col) % 2 === 0
            const piece = grid[row][col]

            const is_legal = legal_moves.some((m) => m.row === row && m.col === col)
            dot_el.hidden = !is_legal
            dot_el.classList.toggle("capture", Boolean(is_legal && piece))

            sq_el.className = `square ${is_light ? "light" : "dark"}`
            if (can_pick_up(piece)) {
                sq_el.classList.add("has-piece")
            }
            sq_el.dataset.row = String(row)
            sq_el.dataset.col = String(col)

            if (last_move && (is_same_sq(last_move.from, { row, col }) || is_same_sq(last_move.to, { row, col }))) {
                sq_el.classList.add("last-move")
            }

            if (pending_premove && (is_same_sq(pending_premove.from, { row, col }) || is_same_sq(pending_premove.to, { row, col }))) {
                sq_el.classList.add("sq-premove")
            }

            if (is_same_sq(selected, { row, col })) {
                sq_el.classList.add("selected")
            }

            if (piece && piece.type === "k" && is_in_check(grid, piece.color)) {
                sq_el.classList.add("in-check")
            }

            const mark = marked_squares.get(sq_key(row, col))
            if (mark) {
                sq_el.classList.add(`mark-${mark}`)
            }

            if (piece_drag && piece_drag.hover && is_same_sq(piece_drag.hover, { row, col })) {
                sq_el.classList.add("drag-over")
            }

            rank_el.textContent = vc === 0 ? String(8 - row) : ""
            file_el.textContent = vr === 7 ? files[col] : ""

            if (piece) {
                const src = get_piece_sprite(piece)
                if (!slot.img_el) {
                    slot.img_el = create_piece_el(piece)
                    slot.sprite_src = src
                    sq_el.appendChild(slot.img_el)
                } else {
                    if (slot.sprite_src !== src) {
                        slot.img_el.src = src
                        slot.sprite_src = src
                    }
                    slot.img_el.alt = `${piece.color} ${piece.type}`
                }
                slot.img_el.classList.toggle("hidden-drag", Boolean(piece_drag && piece_drag.active && is_same_sq(piece_drag.from, { row, col })))
            } else if (slot.img_el) {
                slot.img_el.remove()
                slot.img_el = null
                slot.sprite_src = ""
            }
        }
    }
}

function draw_svg_arrow(from, to, color_name) {
    const start = get_visual_coords(from.row, from.col)
    const end = get_visual_coords(to.row, to.col)
    const x1 = start.vc * 100 + 50
    const y1 = start.vr * 100 + 50
    const x2 = end.vc * 100 + 50
    const y2 = end.vr * 100 + 50

    const dx = x2 - x1
    const dy = y2 - y1
    const len = Math.hypot(dx, dy)
    if (len < 1) return

    const ux = dx / len
    const uy = dy / len
    const head_len = 34
    const head_half = 24
    const shaft_half = 10
    const start_offset = 16

    const sx = x1 + ux * start_offset
    const sy = y1 + uy * start_offset
    const bx = x2 - ux * head_len
    const by = y2 - uy * head_len

    const px = -uy
    const py = ux

    const pts = [
        `${sx + px * shaft_half},${sy + py * shaft_half}`,
        `${bx + px * shaft_half},${by + py * shaft_half}`,
        `${bx + px * head_half},${by + py * head_half}`,
        `${x2},${y2}`,
        `${bx - px * head_half},${by - py * head_half}`,
        `${bx - px * shaft_half},${by - py * shaft_half}`,
        `${sx - px * shaft_half},${sy - py * shaft_half}`,
    ].join(" ")

    const poly = document.createElementNS("http://www.w3.org/2000/svg", "polygon")
    poly.setAttribute("points", pts)
    poly.setAttribute("fill", arrow_colors[color_name] || arrow_colors.orange)
    arrow_layer.appendChild(poly)
}

function render_arrows() {
    arrow_layer.innerHTML = ""
    for (const arrow of arrows) {
        draw_svg_arrow(arrow.from, arrow.to, arrow.color)
    }
    if (right_drag && right_drag.current && !is_same_sq(right_drag.from, right_drag.current)) {
        draw_svg_arrow(right_drag.from, right_drag.current, right_drag.color)
    }
}

function create_move_icon(piece) {
    const img = document.createElement("img")
    img.className = "move-icon"
    img.src = get_piece_sprite(piece)
    const def = get_piece_def(piece.type)
    img.alt = def ? def.name : String(piece.type)
    img.draggable = false
    return img
}

function render_history() {
    move_list_el.innerHTML = ""

    for (let i = history.length - 1; i >= 1; i--) {
        const entry = history[i].move
        const li = document.createElement("li")
        if (i === history_index) {
            li.classList.add("active")
        }

        const num = document.createElement("span")
        num.className = "move-num"
        num.textContent = `${i}.`
        li.appendChild(num)

        li.appendChild(create_move_icon(entry.piece))

        const text = document.createElement("span")
        text.textContent = `${to_algebraic(entry.from.row, entry.from.col)} \u2192 ${to_algebraic(entry.to.row, entry.to.col)}`
        li.appendChild(text)

        if (entry.captured) {
            const cap = document.createElement("span")
            cap.className = "move-capture"
            cap.textContent = "x"
            li.appendChild(cap)
            li.appendChild(create_move_icon(entry.captured))
        }

        li.addEventListener("click", () => go_to_history(i))
        move_list_el.appendChild(li)
    }

    first_btn.disabled = history_index === 0
    prev_btn.disabled = history_index === 0
    next_btn.disabled = history_index === history.length - 1
    last_btn.disabled = history_index === history.length - 1
    rewind_btn.disabled = history.length <= 1

    const active_li = move_list_el.querySelector(".active")
    if (active_li) {
        active_li.scrollIntoView({ block: "nearest" })
    }
}

// --------------------
// screens and menus
// --------------------

function show_game_screen() {
    host_modal.hidden = true
    menu_modal.hidden = true
    const sync_modal = document.getElementById("mod-sync-modal")
    if (sync_modal) sync_modal.hidden = true
    if (typeof title_screen !== "undefined" && title_screen) title_screen.hidden = true
    if (typeof game_screen !== "undefined" && game_screen) game_screen.hidden = false
    gameover_modal.hidden = true
    title_screen.hidden = true
    game_screen.hidden = false
    update_profile_ui()
    render_board()
    render_arrows()
    render_history()
    update_turn_ui()
    render_clocks()
    if (typeof emit_mod_event === "function") {
        emit_mod_event("game_start", { online: in_online_game })
    }
}

function close_all_modals() {
    host_modal.hidden = true
    menu_modal.hidden = true
    actions_modal.hidden = true
    json_modal.hidden = true
    confirm_modal.hidden = true
    draw_modal.hidden = true
    promo_modal.hidden = true
    gameover_modal.hidden = true
    const sync_m = document.getElementById("mod-sync-modal")
    if (sync_m) sync_m.hidden = true
}

function show_title_screen() {
    stop_clock()
    stop_disconnect_timer()
    set_paused(false, true)
    in_online_game = false
    game_over = false
    const back_btn = document.getElementById("back-to-mod-btn")
    if (back_btn) back_btn.hidden = true
    close_all_modals()
    if (typeof exit_temp_mods_if_active === "function" && exit_temp_mods_if_active()) {
        return
    }
    game_screen.hidden = true
    title_screen.hidden = false
    update_profile_ui()
}

function toggle_menu(force_open = null) {
    if (game_screen.hidden) return
    const next = typeof force_open === "boolean" ? force_open : menu_modal.hidden
    menu_modal.hidden = !next
}

function ask_confirm(message, on_confirm) {
    pending_confirm = on_confirm
    confirm_msg.textContent = message
    confirm_modal.hidden = false
}

function close_confirm() {
    pending_confirm = null
    confirm_modal.hidden = true
}

// --------------------
// pointer and key events
// --------------------

board_el.addEventListener("contextmenu", (e) => {
    e.preventDefault()
})

board_el.addEventListener("mousedown", (e) => {
    const sq = get_square_from_point(e.clientX, e.clientY)
    if (!sq) return

    // right click starts highlight or arrow
    if (e.button === 2) {
        e.preventDefault()
        clear_premove()
        right_drag = {
            from: sq,
            current: sq,
            color: get_mark_color(e, true),
        }
        return
    }

    if (e.button !== 0) return

    clear_annotations()

    const piece = grid[sq.row][sq.col]
    if (selected && !is_same_sq(selected, sq)) {
        const moved = move_piece(selected, sq, true)
        if (moved) return
    }

    // clicking the premove destination cancels it
    if (pending_premove && is_same_sq(pending_premove.to, sq)) {
        clear_premove()
        select_square(null)
        return
    }

    if (pending_premove && !can_pick_up(piece)) {
        clear_premove()
    }

    if (can_pick_up(piece)) {
        const was_selected = is_same_sq(selected, sq)
        select_square(sq)
        piece_drag = {
            from: sq,
            hover: sq,
            start_x: e.clientX,
            start_y: e.clientY,
            active: false,
            was_selected,
        }
        drag_ghost.src = get_piece_sprite(piece)
        drag_ghost.style.left = `${e.clientX}px`
        drag_ghost.style.top = `${e.clientY}px`
        render_board()
    } else {
        select_square(null)
        render_board()
    }
})

function render_piece_toolbar() {
    piece_toolbar.innerHTML = ""
    const ids = Object.keys(piece_registry)
    const add_group = (color) => {
        for (const id of ids) {
            const p = create_piece(id, color)
            const slot = document.createElement("div")
            slot.className = "toolbar-piece"
            slot.title = `${color === "w" ? "white" : "black"} ${piece_registry[id].name}`
            const img = document.createElement("img")
            img.src = get_piece_sprite(p)
            img.alt = slot.title
            img.draggable = false
            slot.appendChild(img)
            slot.addEventListener("mousedown", (e) => {
                if (e.button !== 0) return
                e.preventDefault()
                toolbar_drag = { type: id, color }
                document.body.classList.add("is-dragging")
                drag_ghost.src = get_piece_sprite(p)
                drag_ghost.style.left = `${e.clientX}px`
                drag_ghost.style.top = `${e.clientY}px`
                drag_ghost.hidden = false
            })
            piece_toolbar.appendChild(slot)
        }
    }
    add_group("w")
    const sep = document.createElement("div")
    sep.className = "toolbar-sep"
    piece_toolbar.appendChild(sep)
    add_group("b")

    const controls = document.createElement("div")
    controls.className = "toolbar-controls"

    const clear_btn = document.createElement("button")
    clear_btn.type = "button"
    clear_btn.className = "btn"
    clear_btn.style.padding = "4px 10px"
    clear_btn.style.fontSize = "12px"
    clear_btn.textContent = "clear"
    clear_btn.addEventListener("click", () => {
        grid = Array.from({ length: 8 }, () => Array(8).fill(null))
        selected = null
        last_move = null
        history = [{ grid: clone_grid(grid), last_move: null, move: null }]
        history_index = 0
        clear_annotations()
        render_board()
        render_history()
        render_captured()
    })
    controls.appendChild(clear_btn)

    const default_btn = document.createElement("button")
    default_btn.type = "button"
    default_btn.className = "btn"
    default_btn.style.padding = "4px 10px"
    default_btn.style.fontSize = "12px"
    default_btn.textContent = "default setup"
    default_btn.addEventListener("click", () => {
        reset_board(true)
    })
    controls.appendChild(default_btn)

    const free_wrap = document.createElement("label")
    free_wrap.className = "toolbar-free-toggle"
    const free_cb = document.createElement("input")
    free_cb.type = "checkbox"
    free_cb.checked = sandbox_free_move
    free_cb.addEventListener("change", () => {
        sandbox_free_move = free_cb.checked
    })
    const free_lbl = document.createElement("span")
    free_lbl.textContent = "move pieces anywhere"
    free_wrap.appendChild(free_cb)
    free_wrap.appendChild(free_lbl)
    controls.appendChild(free_wrap)

    piece_toolbar.appendChild(controls)
}

function is_over_toolbar(client_x, client_y) {
    if (piece_toolbar.hidden) return false
    const rect = piece_toolbar.getBoundingClientRect()
    return (
        client_x >= rect.left &&
        client_x <= rect.right &&
        client_y >= rect.top &&
        client_y <= rect.bottom
    )
}

window.addEventListener("mousemove", (e) => {
    if (toolbar_drag) {
        drag_ghost.style.left = `${e.clientX}px`
        drag_ghost.style.top = `${e.clientY}px`
        return
    }
    if (right_drag) {
        const sq = get_square_from_point(e.clientX, e.clientY)
        if (sq && !is_same_sq(right_drag.current, sq)) {
            right_drag.current = sq
            render_arrows()
        }
        return
    }

    if (!piece_drag) return

    if (!piece_drag.active) {
        const moved_dist = Math.hypot(e.clientX - piece_drag.start_x, e.clientY - piece_drag.start_y)
        if (moved_dist <= 4) return
        piece_drag.active = true
        document.body.classList.add("is-dragging")
        drag_ghost.hidden = false
        render_board()
    }

    drag_ghost.style.left = `${e.clientX}px`
    drag_ghost.style.top = `${e.clientY}px`
    const sq = get_square_from_point(e.clientX, e.clientY)
    if (!is_same_sq(piece_drag.hover, sq)) {
        piece_drag.hover = sq
        render_board()
    }
})

window.addEventListener("mouseup", (e) => {
    if (e.button === 0 && toolbar_drag) {
        const sq = get_square_from_point(e.clientX, e.clientY)
        if (sq) {
            grid[sq.row][sq.col] = create_piece(toolbar_drag.type, toolbar_drag.color)
            history = history.slice(0, history_index + 1)
            history[history_index].grid = clone_grid(grid)
            render_board()
        }
        toolbar_drag = null
        drag_ghost.hidden = true
        document.body.classList.remove("is-dragging")
        return
    }
    if (e.button === 2 && right_drag) {
        const sq = get_square_from_point(e.clientX, e.clientY) || right_drag.current
        if (sq && is_same_sq(right_drag.from, sq)) {
            toggle_marked_square(sq.row, sq.col, get_mark_color(e, false))
        } else if (sq) {
            toggle_arrow(right_drag.from, sq, right_drag.color)
        }
        right_drag = null
        render_arrows()
        return
    }

    if (e.button !== 0 || !piece_drag) return

    const was_dragging = piece_drag.active
    const was_selected = piece_drag.was_selected
    const from = piece_drag.from
    piece_drag = null
    drag_ghost.hidden = true
    document.body.classList.remove("is-dragging")

    if (!was_dragging && was_selected) {
        select_square(null)
        render_board()
        return
    }

    if (was_dragging) {
        const to = get_square_from_point(e.clientX, e.clientY)
        if (!to && !in_online_game && net_state.status !== "connected" && is_over_toolbar(e.clientX, e.clientY)) {
            grid[from.row][from.col] = null
            history[history_index].grid = clone_grid(grid)
            selected = null
            render_board()
            return
        }
        if (to && !is_same_sq(from, to)) {
            if (move_piece(from, to)) return
        }
    }

    render_board()
})

function save_session() {
    if (game_screen.hidden) return
    try {
        sessionStorage.setItem("cc_session", JSON.stringify({
            in_online_game,
            role: net_state.role,
            color: net_state.color,
            code: net_state.code,
            time_control_min: time_control_ms / 60000,
            clocks,
            history,
            history_index,
            opp_profile,
            flipped,
            paused,
        }))
    } catch {}
}

function clear_session() {
    try { sessionStorage.removeItem("cc_session") } catch {}
}

function restore_session() {
    let raw = null
    try { raw = sessionStorage.getItem("cc_session") } catch {}
    if (!raw) return false
    clear_session()
    try {
        const s = JSON.parse(raw)
        if (!Array.isArray(s.history) || !s.history.length) return false
        history = s.history
        history_index = Math.min(s.history_index || history.length - 1, history.length - 1)
        const snap = history[history_index]
        grid = clone_grid(snap.grid)
        last_move = clone_move(snap.last_move)
        flipped = Boolean(s.flipped)
        opp_profile = s.opp_profile || null
        in_online_game = Boolean(s.in_online_game)
        show_game_screen()
        if (s.time_control_min > 0) {
            start_clock(s.time_control_min)
            if (s.clocks) clocks = { ...s.clocks }
            render_clocks()
        }
        if (s.paused) set_paused(true, true)
        if (s.in_online_game && s.code) {
            if (s.role === "host") {
                host_game(s.code)
            } else {
                join_game(s.code)
            }
        }
        return true
    } catch {
        return false
    }
}

window.addEventListener("keydown", (e) => {
    if (e.key === "F5") {
        e.preventDefault()
        save_session()
        if (typeof save_create_mod_session === "function") {
            save_create_mod_session()
        }
        window.location.reload()
        return
    }
    if (e.key === "Escape") {
        toggle_menu()
        return
    }
    if (game_screen.hidden || !menu_modal.hidden) return
    if (e.key === "ArrowLeft") go_to_history(history_index - 1)
    if (e.key === "ArrowRight") go_to_history(history_index + 1)
    if (e.key === "ArrowUp") go_to_history(0)
    if (e.key === "ArrowDown") go_to_history(history.length - 1)
})

// --------------------
// startup and network
// --------------------

let join_error_timer = null

function hide_join_error() {
    if (join_error_timer) {
        clearTimeout(join_error_timer)
        join_error_timer = null
    }
    join_error_el.hidden = true
    join_error_el.classList.remove("fading")
}

function show_join_error(msg = "invalid room") {
    hide_join_error()
    join_error_el.textContent = msg
    join_error_el.hidden = false
    join_error_timer = setTimeout(() => {
        join_error_el.classList.add("fading")
        join_error_timer = setTimeout(hide_join_error, 450)
    }, 2200)
}

net_state.on_status = (status, detail, state) => {
    if (status === "offline") {
        if (in_online_game && !game_screen.hidden && detail === "disconnected") {
            start_disconnect_timer()
        } else {
            opp_profile = null
        }
    } else if (status === "hosting") {
        host_code_text.textContent = detail
        if (in_online_game && !game_screen.hidden) {
            start_disconnect_timer()
        }
    } else if (status === "connecting") {
        hide_join_error()
        host_code_text.textContent = detail || "----"
    } else if (status === "connected") {
        hide_join_error()
        in_online_game = true
        flipped = state.color === "b"
        stop_disconnect_timer()
    } else if (status === "error") {
        if ((detail === "peer-unavailable" || detail === "unavailable-id") && typeof handle_rejoin_retry === "function" && handle_rejoin_retry()) {
            return
        }
        if (detail === "peer-unavailable" || detail === "enter code") {
            show_join_error("invalid room")
        }
    }
    update_profile_ui()
    update_turn_ui()
}

register_net_event("_on_connected", () => {
    send_net_event("profile", {
        name: my_profile.name,
        avatar: my_profile.avatar,
    })
})

register_net_event("_on_host_connected", () => {
    net_state.color = selected_host_color
    flipped = selected_host_color === "b"
    start_clock(selected_tc_min)
    send_net_event("sync", { history, time_control_min: selected_tc_min, host_color: selected_host_color })
})

register_net_event("profile", (payload) => {
    opp_profile = {
        name: payload.name || "opponent",
        avatar: payload.avatar || default_avatar,
    }
    update_profile_ui()
})

register_net_event("sync", (payload) => {
    if (net_state.role === "guest" && (payload.host_color === "w" || payload.host_color === "b")) {
        net_state.color = payload.host_color === "w" ? "b" : "w"
        flipped = net_state.color === "b"
    }
    if (!Array.isArray(payload.history) || !payload.history.length) return
    history = payload.history.map((snap) => ({
        grid: clone_grid(snap.grid),
        last_move: clone_move(snap.last_move),
        move: snap.move ? { ...snap.move } : null,
    }))
    history_index = history.length - 1
    const latest = history[history_index]
    grid = clone_grid(latest.grid)
    last_move = clone_move(latest.last_move)
    selected = null
    clear_annotations()
    render_board()
    render_history()
    render_captured()
    update_turn_ui()
    if (typeof payload.time_control_min === "number") {
        start_clock(payload.time_control_min)
    }
})

register_net_event("timeout", (payload) => {
    if (payload.winner) {
        end_game(payload.winner, payload.reason || "time out", false)
    }
})

register_net_event("pause", (payload) => {
    set_paused(payload.paused, true)
})

register_net_event("resign", (payload) => {
    if (payload.winner) {
        end_game(payload.winner, "resignation", false)
    }
})

register_net_event("draw_offer", () => {
    if (game_over) return
    draw_modal.hidden = false
    play_sound("notify")
})

register_net_event("draw_accept", (payload) => {
    draw_modal.hidden = true
    end_draw(payload.reason || "by agreement", false)
})

open_actions_btn.addEventListener("click", () => {
    menu_modal.hidden = true
    if (net_state.code) {
        actions_code_box.hidden = false
        actions_code_text.textContent = net_state.code
    } else {
        actions_code_box.hidden = true
    }
    actions_modal.hidden = false
})

actions_copy_btn.addEventListener("click", async () => {
    const code = net_state.code || actions_code_text.textContent
    if (!code || code === "----") return
    try {
        await navigator.clipboard.writeText(code)
        actions_copy_btn.textContent = "copied"
        setTimeout(() => { actions_copy_btn.textContent = "copy" }, 1200)
    } catch {
        actions_copy_btn.textContent = "failed"
    }
})

actions_back_btn.addEventListener("click", () => {
    actions_modal.hidden = true
    menu_modal.hidden = false
})

resign_btn.addEventListener("click", () => {
    toggle_menu(false)
    ask_confirm("resign this game?", () => {
        const my_color = net_state.status === "connected" ? net_state.color : get_turn()
        const winner = my_color === "w" ? "b" : "w"
        end_game(winner, "resignation", true, "resign")
    })
})

offer_draw_btn.addEventListener("click", () => {
    toggle_menu(false)
    if (net_state.status === "connected") {
        send_net_event("draw_offer", {})
    } else {
        end_draw("by agreement", false)
    }
})

draw_decline_btn.addEventListener("click", () => {
    draw_modal.hidden = true
})

draw_accept_btn.addEventListener("click", () => {
    draw_modal.hidden = true
    end_draw("by agreement", true)
})

export_btn.addEventListener("click", () => {
    actions_modal.hidden = true
    json_mode = "export"
    json_modal_title.textContent = "export game"
    json_action_btn.textContent = "copy"
    json_textarea.value = JSON.stringify({ history, time_control_min: time_control_ms / 60000 })
    json_textarea.readOnly = true
    json_modal.hidden = false
})

import_btn.addEventListener("click", () => {
    actions_modal.hidden = true
    json_mode = "import"
    json_modal_title.textContent = "import game"
    json_action_btn.textContent = "load"
    json_textarea.value = ""
    json_textarea.readOnly = false
    json_modal.hidden = false
})

json_close_btn.addEventListener("click", () => {
    json_modal.hidden = true
    actions_modal.hidden = false
})

json_action_btn.addEventListener("click", async () => {
    if (json_mode === "export") {
        try {
            await navigator.clipboard.writeText(json_textarea.value)
            json_action_btn.textContent = "copied"
            setTimeout(() => { json_action_btn.textContent = "copy" }, 1200)
        } catch {
            json_action_btn.textContent = "failed"
        }
        return
    }
    try {
        const parsed = JSON.parse(json_textarea.value)
        if (!Array.isArray(parsed.history) || !parsed.history.length) return
        history = parsed.history
        history_index = history.length - 1
        const latest = history[history_index]
        grid = clone_grid(latest.grid)
        last_move = clone_move(latest.last_move)
        selected = null
        clear_annotations()
        render_board()
        render_history()
        render_captured()
        update_turn_ui()
        if (net_state.status === "connected") {
            send_net_event("sync", { history, time_control_min: parsed.time_control_min || 0 })
        }
        json_modal.hidden = true
    } catch {
        json_action_btn.textContent = "invalid json"
        setTimeout(() => { json_action_btn.textContent = "load" }, 1200)
    }
})

register_net_event("move", (payload) => {
    if (!payload.from || !payload.to) return
    move_piece(payload.from, payload.to, true, true, payload.promotion || null)
})

register_net_event("rewind", () => {
    rewind_move(true)
})

register_net_event("reset", () => {
    reset_board(true)
})

avatar_btn.addEventListener("click", () => avatar_input.click())
avatar_input.addEventListener("change", async () => {
    const file = avatar_input.files && avatar_input.files[0]
    if (!file) return
    try {
        my_profile.avatar = await crop_and_resize_avatar(file, 128)
        save_profile()
        update_profile_ui()
    } catch (err) {
        console.error("avatar upload failed", err)
    }
    avatar_input.value = ""
})

name_input.addEventListener("input", () => {
    const val = name_input.value.trim()
    my_profile.name = val || make_default_name()
    save_profile()
    self_name.textContent = my_profile.name
})

play_local_btn.addEventListener("click", () => {
    disconnect_net()
    in_online_game = false
    flipped = false
    start_clock(0)
    reset_board(true)
    show_game_screen()
})

for (const btn of tc_btns) {
    btn.addEventListener("click", () => {
        for (const b of tc_btns) b.classList.remove("active")
        btn.classList.add("active")
        const val = btn.dataset.min
        if (val === "custom") {
            tc_custom_row.hidden = false
            selected_tc_min = Math.max(1, Number(tc_custom_input.value) || 10)
        } else {
            tc_custom_row.hidden = true
            selected_tc_min = Number(val) || 0
        }
    })
}

tc_custom_input.addEventListener("input", () => {
    selected_tc_min = Math.max(1, Number(tc_custom_input.value) || 1)
})

const host_color_btns = Array.from(document.querySelectorAll(".host-color-btn"))
for (const btn of host_color_btns) {
    btn.addEventListener("click", () => {
        for (const b of host_color_btns) b.classList.remove("active")
        btn.classList.add("active")
        selected_host_color = btn.dataset.color === "b" ? "b" : "w"
    })
}

title_host_btn.addEventListener("click", () => {
    copy_code_btn.textContent = "copy"
    host_modal.hidden = false
    host_game()
})

gameover_title_btn.addEventListener("click", () => {
    disconnect_net()
    show_title_screen()
})

cancel_host_btn.addEventListener("click", () => {
    host_modal.hidden = true
    disconnect_net()
})

copy_code_btn.addEventListener("click", async () => {
    const code = net_state.code || host_code_text.textContent
    if (!code || code === "----") return
    try {
        await navigator.clipboard.writeText(code)
        copy_code_btn.textContent = "copied"
        setTimeout(() => {
            copy_code_btn.textContent = "copy"
        }, 1200)
    } catch {
        copy_code_btn.textContent = "failed"
    }
})

title_join_input.addEventListener("input", hide_join_error)
title_join_btn.addEventListener("click", () => join_game(title_join_input.value))
title_join_input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") join_game(title_join_input.value)
})

hamburger_btn.addEventListener("click", () => toggle_menu())
menu_close_btn.addEventListener("click", () => toggle_menu(false))
menu_modal.addEventListener("click", (e) => {
    if (e.target === menu_modal) toggle_menu(false)
})

pause_btn.addEventListener("click", () => {
    set_paused(!paused, false)
    toggle_menu(false)
})

rewind_btn.addEventListener("click", () => {
    rewind_move(false)
    toggle_menu(false)
})

reset_btn.addEventListener("click", () => {
    toggle_menu(false)
    ask_confirm("this will reset the board for everyone", () => {
        reset_board(false)
    })
})

menu_title_btn.addEventListener("click", () => {
    toggle_menu(false)
    ask_confirm("leave this game and return to the title screen?", () => {
        disconnect_net()
        show_title_screen()
    })
})

confirm_cancel_btn.addEventListener("click", () => {
    close_confirm()
    toggle_menu(true)
})
confirm_modal.addEventListener("click", (e) => {
    if (e.target === confirm_modal) {
        close_confirm()
        toggle_menu(true)
    }
})
confirm_ok_btn.addEventListener("click", () => {
    const fn = pending_confirm
    close_confirm()
    if (typeof fn === "function") fn()
})

first_btn.addEventListener("click", () => go_to_history(0))
prev_btn.addEventListener("click", () => go_to_history(history_index - 1))
next_btn.addEventListener("click", () => go_to_history(history_index + 1))
last_btn.addEventListener("click", () => go_to_history(history.length - 1))

update_profile_ui()
if (!restore_session()) {
    render_board()
    render_history()
    update_turn_ui()
}

window.addEventListener("mousedown", (e) => {
    if (!pending_premove) return
    if (!board_el.contains(e.target)) {
        clear_premove()
    }
})
