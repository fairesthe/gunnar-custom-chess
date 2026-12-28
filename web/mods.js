// --------------------
// mod loader and ui
// --------------------

const mods_btn = document.getElementById("title-mods-btn")
const mods_screen = document.getElementById("mods-screen")
const install_mod_btn = document.getElementById("install-mod-btn")
const mods_list_el = document.getElementById("mods-list")
const mods_close_btn = document.getElementById("mods-close-btn")

let installed_mods = []
let enabled_mod_ids = load_enabled_mods()
let using_temp_mods = false
let temp_mods_loaded = []
let active_merged_mods = []

function compare_mod_versions(a, b) {
    const pa = String(a || "0").split(".").map((n) => parseInt(n, 10) || 0)
    const pb = String(b || "0").split(".").map((n) => parseInt(n, 10) || 0)
    const len = Math.max(pa.length, pb.length)
    for (let i = 0; i < len; i++) {
        const na = pa[i] || 0
        const nb = pb[i] || 0
        if (na !== nb) return na > nb ? 1 : -1
    }
    return 0
}

function get_effective_mods() {
    const by_id = new Map()
    for (const m of installed_mods) {
        if (!m.has_code || !enabled_mod_ids.includes(m.id)) continue
        by_id.set(m.id, { ...m, is_temp: false, _from_temp: false })
    }
    for (const tm of temp_mods_loaded) {
        const prev = by_id.get(tm.id)
        if (!prev || compare_mod_versions(tm.version, prev.version) >= 0) {
            by_id.set(tm.id, { ...tm, is_temp: true, _from_temp: true })
        }
    }
    return Array.from(by_id.values())
}

function get_effective_mod_manifest() {
    return get_effective_mods().map((m) => ({
        id: m.id,
        name: m.name || m.id,
        version: m.version || "1.0.0",
        folder: m.folder,
        is_temp: Boolean(m.is_temp),
    }))
}

function get_active_mod_list() {
    return active_merged_mods.length ? active_merged_mods : get_effective_mods()
}

function exit_temp_mods_if_active() {
    if (!using_temp_mods) return false
    using_temp_mods = false
    if (window.pywebview && window.pywebview.api && window.pywebview.api.clear_temp_mods) {
        window.pywebview.api.clear_temp_mods().finally(() => {
            window.location.reload()
        })
    } else {
        window.location.reload()
    }
    return true
}

// switch straight to mods screen before first paint on toggle reload
try {
    if (sessionStorage.getItem("cc_open_mods")) {
        sessionStorage.removeItem("cc_open_mods")
        title_screen.hidden = true
        mods_screen.hidden = false
        document.documentElement.classList.remove("mods-preload")
        const cached = sessionStorage.getItem("cc_mods_cache")
        if (cached) {
            mods_list_el.innerHTML = cached
            sessionStorage.removeItem("cc_mods_cache")
        }
    }
} catch {}

function load_enabled_mods() {
    try {
        const raw = localStorage.getItem("cc_enabled_mods")
        const parsed = raw ? JSON.parse(raw) : []
        return Array.isArray(parsed) ? parsed : []
    } catch {
        return []
    }
}

function save_enabled_mods() {
    try {
        localStorage.setItem("cc_enabled_mods", JSON.stringify(enabled_mod_ids))
    } catch {}
    if (window.pywebview && window.pywebview.api && window.pywebview.api.save_user_state) {
        return window.pywebview.api.save_user_state({ enabled_mods: enabled_mod_ids })
    }
    return Promise.resolve()
}

function get_enabled_mod_sigs() {
    if (using_temp_mods) {
        return get_effective_mods()
            .map((m) => `${m.id}@${m.version}`)
            .sort()
    }
    return installed_mods
        .filter((m) => m.has_code && enabled_mod_ids.includes(m.id))
        .map((m) => `${m.id}@${m.version}`)
        .sort()
}

function mods_match(remote_sigs) {
    const mine = get_enabled_mod_sigs()
    const theirs = Array.isArray(remote_sigs) ? [...remote_sigs].sort() : []
    if (mine.length !== theirs.length) return false
    return mine.every((sig, i) => sig === theirs[i])
}

// --------------------
// mod lifecycle hooks
// --------------------

const mod_hooks = {}
const mod_turn_hooks = []
const mod_can_pick_up_hooks = []
const mod_can_move_hooks = []
const mod_before_move_hooks = []
const mod_promotion_hooks = []
const mod_render_square_hooks = []
const mod_test_setups = {}
const mod_host_options = []
let host_option_values = load_host_option_values()
let active_host_option_values = { ...host_option_values }
let mod_targeting_mode = null
let mod_watch_timer = null

const mod_api_version = 2
const mod_max_errors = 3
const mod_error_counts = new Map()
const mod_disabled_runtime = new Set()
let mods_safe_mode = false

try {
    const params = new URLSearchParams(window.location.search)
    if (params.get("safe") === "1" || sessionStorage.getItem("cc_safe_mode") === "1") {
        mods_safe_mode = true
        sessionStorage.removeItem("cc_safe_mode")
    }
} catch {}

// --------------------
// mod ui slots
// --------------------

const mod_slot_ids = {
    left: "mod-slot-left",
    right: "mod-slot-right",
    top: "mod-slot-top",
    bottom: "mod-slot-bottom",
    side: "mod-slot-side",
}

function get_mod_slot_el(slot) {
    const id = mod_slot_ids[slot]
    return id ? document.getElementById(id) : null
}

function refresh_mod_slot_visibility(slot_el) {
    if (!slot_el) return
    slot_el.hidden = slot_el.children.length === 0
}

function mount_mod_ui(mod_id, slot, el, options = {}) {
    const slot_el = get_mod_slot_el(slot)
    if (!slot_el || !el) return null
    const wrapper = document.createElement("div")
    wrapper.className = "mod-slot-item"
    wrapper.dataset.modId = mod_id
    wrapper.dataset.slotOrder = String(Number.isFinite(options.order) ? options.order : 0)
    if (options.title) {
        const title = document.createElement("span")
        title.className = "mod-slot-item-title"
        title.textContent = String(options.title)
        wrapper.appendChild(title)
    }
    wrapper.appendChild(el)

    // insert sorted by order so multiple mods stack deterministically
    const order = Number(wrapper.dataset.slotOrder)
    const before = Array.from(slot_el.children).find((c) => Number(c.dataset.slotOrder || 0) > order)
    if (before) {
        slot_el.insertBefore(wrapper, before)
    } else {
        slot_el.appendChild(wrapper)
    }
    refresh_mod_slot_visibility(slot_el)

    return () => {
        wrapper.remove()
        refresh_mod_slot_visibility(slot_el)
    }
}

function show_speech_bubble(row, col, text, options = {}, is_remote = false) {
    if (!board_el || text === undefined || text === null) return null
    const size = typeof get_board_size === "function" ? get_board_size() : { rows: 8, cols: 8 }
    const { vr, vc } = get_visual_coords(row, col)
    const duration = Math.max(400, Number(options.duration) || 3200)

    const el = document.createElement("div")
    el.className = "mod-speech-bubble"
    el.textContent = String(text)
    el.style.left = `${(vc + 0.5) * (100 / size.cols)}%`
    el.style.top = `${vr * (100 / size.rows)}%`
    board_el.appendChild(el)

    const timer = setTimeout(() => el.remove(), duration)
    if (!is_remote && options.sync !== false && typeof send_net_event === "function" && typeof net_state !== "undefined" && net_state.status === "connected") {
        send_net_event("mod_fx_bubble", { row, col, text: String(text), duration })
    }
    return () => {
        clearTimeout(timer)
        el.remove()
    }
}

function show_floating_text(row, col, text, options = {}, is_remote = false) {
    if (!board_el || text === undefined || text === null) return null
    const size = typeof get_board_size === "function" ? get_board_size() : { rows: 8, cols: 8 }
    const { vr, vc } = get_visual_coords(row, col)
    const duration = Math.max(300, Number(options.duration) || 950)

    const el = document.createElement("div")
    el.className = "mod-floating-text"
    el.textContent = String(text)
    if (options.color) el.style.color = String(options.color)
    el.style.left = `${(vc + 0.5) * (100 / size.cols)}%`
    el.style.top = `${(vr + 0.35) * (100 / size.rows)}%`
    el.style.animationDuration = `${duration}ms`
    board_el.appendChild(el)

    const timer = setTimeout(() => el.remove(), duration + 40)
    if (!is_remote && options.sync !== false && typeof send_net_event === "function" && typeof net_state !== "undefined" && net_state.status === "connected") {
        send_net_event("mod_fx_float", { row, col, text: String(text), color: options.color || "", duration })
    }
    return () => {
        clearTimeout(timer)
        el.remove()
    }
}

function spawn_particles(row, col, options = {}, is_remote = false) {
    if (!board_el) return null
    const size = typeof get_board_size === "function" ? get_board_size() : { rows: 8, cols: 8 }
    const { vr, vc } = get_visual_coords(row, col)
    const count = Math.max(1, Math.min(40, Math.round(Number(options.count) || 10)))
    const duration = Math.max(200, Math.min(2400, Number(options.duration) || 550))
    const speed = Math.max(10, Math.min(180, Number(options.speed) || 48))
    const p_size = Math.max(2, Math.min(20, Number(options.size) || 6))
    const spread = Math.max(0.1, Math.min(Math.PI * 2, Number(options.spread) || Math.PI * 2))
    const gravity = Number.isFinite(options.gravity) ? options.gravity : 26
    const color = options.color ? String(options.color) : "#ffffff"
    const emoji = options.emoji ? String(options.emoji) : ""
    const seed = Number.isFinite(options.seed) ? options.seed : Math.floor(Math.random() * 1e9)

    // deterministic prng so both players see the exact same burst
    let s = seed >>> 0
    const rand = () => {
        s = (s * 1664525 + 1013904223) >>> 0
        return s / 4294967296
    }

    const layer = document.createElement("div")
    layer.className = "mod-particle-layer"
    layer.style.left = `${(vc + 0.5) * (100 / size.cols)}%`
    layer.style.top = `${(vr + 0.5) * (100 / size.rows)}%`

    for (let i = 0; i < count; i++) {
        const el = document.createElement("span")
        el.className = "mod-particle"
        const angle = -Math.PI / 2 + (rand() - 0.5) * spread
        const dist = speed * (0.45 + rand() * 0.75)
        const dx = Math.cos(angle) * dist
        const dy = Math.sin(angle) * dist + gravity
        el.style.setProperty("--dx", `${dx.toFixed(1)}px`)
        el.style.setProperty("--dy", `${dy.toFixed(1)}px`)
        el.style.animationDuration = `${duration}ms`
        if (emoji) {
            el.textContent = emoji
            el.style.fontSize = `${Math.max(10, p_size * 2)}px`
            el.style.background = "none"
        } else {
            el.style.width = `${p_size}px`
            el.style.height = `${p_size}px`
            el.style.background = color
        }
        layer.appendChild(el)
    }

    board_el.appendChild(layer)
    const timer = setTimeout(() => layer.remove(), duration + 40)

    if (!is_remote && options.sync !== false && typeof send_net_event === "function" && typeof net_state !== "undefined" && net_state.status === "connected") {
        send_net_event("mod_fx_particles", {
            row,
            col,
            count,
            duration,
            speed,
            size: p_size,
            spread,
            gravity,
            color,
            emoji,
            seed,
        })
    }
    return () => {
        clearTimeout(timer)
        layer.remove()
    }
}

let mod_shake_timer = null

function shake_board(options = {}, is_remote = false) {
    const target = document.querySelector(".board-wrap") || board_el
    if (!target) return null
    const intensity = Math.max(1, Math.min(20, Number(options.intensity) || 6))
    const duration = Math.max(100, Math.min(1500, Number(options.duration) || 320))

    target.style.setProperty("--shake-amp", `${intensity}px`)
    target.style.animationDuration = `${duration}ms`
    target.classList.remove("mod-board-shake")
    void target.offsetWidth
    target.classList.add("mod-board-shake")

    if (mod_shake_timer) clearTimeout(mod_shake_timer)
    mod_shake_timer = setTimeout(() => {
        target.classList.remove("mod-board-shake")
        mod_shake_timer = null
    }, duration + 20)

    if (!is_remote && options.sync !== false && typeof send_net_event === "function" && typeof net_state !== "undefined" && net_state.status === "connected") {
        send_net_event("mod_fx_shake", { intensity, duration })
    }
    return () => {
        if (mod_shake_timer) {
            clearTimeout(mod_shake_timer)
            mod_shake_timer = null
        }
        target.classList.remove("mod-board-shake")
    }
}

function flash_square(row, col, options = {}, is_remote = false) {
    if (!board_el) return null
    const size = typeof get_board_size === "function" ? get_board_size() : { rows: 8, cols: 8 }
    const { vr, vc } = get_visual_coords(row, col)
    const color = options.color ? String(options.color) : "rgba(255, 220, 90, 0.75)"
    const duration = Math.max(150, Math.min(2400, Number(options.duration) || 450))

    const el = document.createElement("div")
    el.className = "mod-square-flash"
    el.style.left = `${vc * (100 / size.cols)}%`
    el.style.top = `${vr * (100 / size.rows)}%`
    el.style.width = `${100 / size.cols}%`
    el.style.height = `${100 / size.rows}%`
    el.style.setProperty("--flash-color", color)
    el.style.animationDuration = `${duration}ms`
    board_el.appendChild(el)

    const timer = setTimeout(() => el.remove(), duration + 30)
    if (!is_remote && options.sync !== false && typeof send_net_event === "function" && typeof net_state !== "undefined" && net_state.status === "connected") {
        send_net_event("mod_fx_flash", { row, col, color, duration })
    }
    return () => {
        clearTimeout(timer)
        el.remove()
    }
}

function show_banner(text, options = {}, is_remote = false) {
    const layer = get_fx_layer()
    if (!layer || text === undefined || text === null) return null
    const duration = Math.max(500, Math.min(5000, Number(options.duration) || 1800))
    const color = options.color ? String(options.color) : ""

    const el = document.createElement("div")
    el.className = "mod-fx-banner"
    el.textContent = String(text)
    if (color) el.style.color = color
    el.style.animationDuration = `${duration}ms`
    layer.appendChild(el)

    const timer = setTimeout(() => el.remove(), duration + 40)
    if (!is_remote && options.sync !== false && typeof send_net_event === "function" && typeof net_state !== "undefined" && net_state.status === "connected") {
        send_net_event("mod_fx_banner", { text: String(text), color, duration })
    }
    return () => {
        clearTimeout(timer)
        el.remove()
    }
}

if (typeof register_net_event === "function") {
    register_net_event("mod_fx_bubble", (p) => {
        if (!p) return
        show_speech_bubble(p.row, p.col, p.text, { duration: p.duration, sync: false }, true)
    })
    register_net_event("mod_fx_float", (p) => {
        if (!p) return
        show_floating_text(p.row, p.col, p.text, { color: p.color, duration: p.duration, sync: false }, true)
    })
    register_net_event("mod_fx_particles", (p) => {
        if (!p) return
        spawn_particles(p.row, p.col, { ...p, sync: false }, true)
    })
    register_net_event("mod_fx_shake", (p) => {
        if (!p) return
        shake_board({ intensity: p.intensity, duration: p.duration, sync: false }, true)
    })
    register_net_event("mod_fx_flash", (p) => {
        if (!p) return
        flash_square(p.row, p.col, { color: p.color, duration: p.duration, sync: false }, true)
    })
    register_net_event("mod_fx_banner", (p) => {
        if (!p) return
        show_banner(p.text, { color: p.color, duration: p.duration, sync: false }, true)
    })
}

function clear_mod_ui(mod_id) {
    for (const id of Object.values(mod_slot_ids)) {
        const slot_el = document.getElementById(id)
        if (!slot_el) continue
        for (const child of Array.from(slot_el.querySelectorAll(`[data-mod-id="${mod_id}"]`))) {
            child.remove()
        }
        refresh_mod_slot_visibility(slot_el)
    }
}

function show_mod_crash_toast(label, reason) {
    let toast = document.getElementById("mod-crash-toast")
    if (!toast) {
        toast = document.createElement("div")
        toast.id = "mod-crash-toast"
        toast.className = "mod-toast mod-toast-error"
        document.body.appendChild(toast)
    }
    toast.innerHTML = ""
    const text = document.createElement("span")
    text.className = "mod-toast-text"
    text.textContent = `${label} was auto-disabled (${reason})`
    toast.appendChild(text)
    const btn = document.createElement("button")
    btn.type = "button"
    btn.className = "btn"
    btn.style.padding = "4px 10px"
    btn.style.fontSize = "12px"
    btn.textContent = "reload"
    btn.addEventListener("click", () => window.location.reload())
    toast.appendChild(btn)
    toast.hidden = false
}

function auto_disable_mod(mod_id, reason = "error", is_temp = false) {
    if (!mod_id || mod_disabled_runtime.has(mod_id)) return
    mod_disabled_runtime.add(mod_id)
    clear_mod_ui(mod_id)
    // clean up stylesheet, targeting mode, and host options owned by this mod
    for (const link of Array.from(document.head.querySelectorAll(`link[data-mod-id="${mod_id}"]`))) {
        link.remove()
    }
    if (mod_targeting_mode && mod_targeting_mode.id === mod_id) {
        clear_targeting_mode(false)
    }
    let removed_opt = false
    for (let i = mod_host_options.length - 1; i >= 0; i--) {
        if (mod_host_options[i].mod_id === mod_id) {
            mod_host_options.splice(i, 1)
            removed_opt = true
        }
    }
    if (removed_opt && typeof render_host_mod_options === "function") {
        render_host_mod_options()
    }
    if (!is_temp && enabled_mod_ids.includes(mod_id)) {
        enabled_mod_ids = enabled_mod_ids.filter((id) => id !== mod_id)
        save_enabled_mods()
    }
    const found = installed_mods.find((m) => m.id === mod_id)
    const label = found ? (found.name || mod_id) : mod_id
    show_mod_crash_toast(label, reason)
    if (typeof net_state !== "undefined" && net_state.status === "connected" && typeof send_net_event === "function") {
        send_net_event("mod_auto_disabled", { mod_id, label, reason })
    }
    if (typeof render_mods_list === "function") {
        try { render_mods_list() } catch {}
    }
}

if (typeof register_net_event === "function") {
    register_net_event("mod_auto_disabled", (payload) => {
        if (!payload || !payload.mod_id) return
        const label = payload.label || payload.mod_id
        show_mod_crash_toast(`opponent disabled ${label}`, payload.reason || "error")
    })
}

function record_mod_error(mod_id, err, context = "hook") {
    console.error(`mod ${context} error (${mod_id})`, err)
    if (!mod_id || mod_id === "mod") return
    const next = (mod_error_counts.get(mod_id) || 0) + 1
    mod_error_counts.set(mod_id, next)
    if (next >= mod_max_errors) {
        const active = get_active_mod_list().find((m) => m.id === mod_id)
        const is_temp = Boolean(active && active._from_temp)
        auto_disable_mod(mod_id, `repeated ${context} errors`, is_temp)
    }
}

function register_priority_hook(list, handler, options = {}) {
    if (typeof handler !== "function") return
    const priority = Number.isFinite(options.priority) ? options.priority : 0
    const id = String(options.id || "mod")
    list.push({ handler, priority, id })
    // break priority ties by id so hook order matches across host and guest
    list.sort((a, b) => (b.priority - a.priority) || a.id.localeCompare(b.id))
}

let fx_input_locked = false
let fx_lock_timer = null
let fx_active_count = 0

function is_live_play() {
    if (!Array.isArray(history) || !history.length) return true
    return history_index === history.length - 1
}

function get_fx_layer() {
    const wrap = document.querySelector(".board-wrap") || board_el
    if (!wrap) return null
    let layer = wrap.querySelector(".board-fx-layer")
    if (!layer) {
        layer = document.createElement("div")
        layer.className = "board-fx-layer"
        wrap.appendChild(layer)
    }
    return layer
}

function clear_fx_lock() {
    fx_input_locked = false
    if (fx_lock_timer) {
        clearTimeout(fx_lock_timer)
        fx_lock_timer = null
    }
}

function play_fx(fn, options = {}) {
    if (typeof fn !== "function") return null
    if (!options.allow_history && !is_live_play()) return null
    const layer = get_fx_layer()
    if (!layer) return null

    const duration = Math.max(100, Math.min(6000, Number(options.duration) || 1200))
    const block_input = Boolean(options.block_input)
    let done = false

    fx_active_count += 1
    if (block_input) {
        fx_input_locked = true
        if (fx_lock_timer) clearTimeout(fx_lock_timer)
        // hard safety cap so a broken fx callback can never freeze a match
        fx_lock_timer = setTimeout(() => {
            clear_fx_lock()
        }, duration + 50)
    }

    const fx_root = document.createElement("div")
    fx_root.className = "mod-fx-instance"
    layer.appendChild(fx_root)

    const cleanup = () => {
        if (done) return
        done = true
        fx_root.remove()
        fx_active_count = Math.max(0, fx_active_count - 1)
        if (block_input && fx_active_count === 0) {
            clear_fx_lock()
        }
    }

    const timer = setTimeout(cleanup, duration + 20)

    try {
        const res = fn({ layer: fx_root, duration, done: cleanup })
        if (res && typeof res.then === "function") {
            res.finally(() => {
                clearTimeout(timer)
                cleanup()
            })
        }
    } catch (err) {
        console.error("mod play_fx error", err)
        clearTimeout(timer)
        cleanup()
    }

    return () => {
        clearTimeout(timer)
        cleanup()
    }
}

function run_can_pick_up_hooks(ctx) {
    if (fx_input_locked) return false
    for (const entry of mod_can_pick_up_hooks) {
        if (mod_disabled_runtime.has(entry.id)) continue
        try {
            const res = entry.handler(ctx)
            if (typeof res === "boolean") return res
        } catch (err) {
            record_mod_error(entry.id, err, "can_pick_up")
        }
    }
    return null
}

function run_can_move_hooks(ctx) {
    if (fx_input_locked) return false
    for (const entry of mod_can_move_hooks) {
        if (mod_disabled_runtime.has(entry.id)) continue
        try {
            const res = entry.handler(ctx)
            if (typeof res === "boolean") return res
        } catch (err) {
            record_mod_error(entry.id, err, "can_move")
        }
    }
    return null
}

function run_before_move_hooks(ctx) {
    ctx.cancelled = false
    ctx.cancel = (reason = "") => {
        ctx.cancelled = true
        ctx.cancel_reason = reason
    }
    for (const entry of mod_before_move_hooks) {
        if (mod_disabled_runtime.has(entry.id)) continue
        try {
            const res = entry.handler(ctx)
            if (res === false || ctx.cancelled) {
                ctx.cancelled = true
                return ctx
            }
        } catch (err) {
            record_mod_error(entry.id, err, "before_move")
        }
    }
    return ctx
}

function run_promotion_hooks(ctx) {
    for (const entry of mod_promotion_hooks) {
        if (mod_disabled_runtime.has(entry.id)) continue
        try {
            const res = entry.handler(ctx)
            if (res && typeof res === "object") {
                if (typeof res.is_promo === "boolean") ctx.is_promo = res.is_promo
                if (Array.isArray(res.choices)) ctx.choices = res.choices
            }
        } catch (err) {
            record_mod_error(entry.id, err, "promotion")
        }
    }
    return ctx
}

function run_render_square_hooks(ctx) {
    for (const entry of mod_render_square_hooks) {
        if (mod_disabled_runtime.has(entry.id)) continue
        try {
            entry.handler(ctx)
        } catch (err) {
            record_mod_error(entry.id, err, "render_square")
        }
    }
}

function set_targeting_mode(config) {
    if (!config || typeof config.on_select !== "function") {
        mod_targeting_mode = null
        return false
    }
    mod_targeting_mode = {
        id: config.id || "mod",
        on_select: config.on_select,
        on_cancel: typeof config.on_cancel === "function" ? config.on_cancel : null,
        filter: typeof config.filter === "function" ? config.filter : null,
        once: config.once !== false,
    }
    if (typeof render_board === "function") render_board()
    return true
}

function clear_targeting_mode(notify = false) {
    if (!mod_targeting_mode) return
    const prev = mod_targeting_mode
    mod_targeting_mode = null
    if (notify && prev.on_cancel) {
        try { prev.on_cancel() } catch {}
    }
    if (typeof render_board === "function") render_board()
}

function handle_targeting_click(sq, event) {
    if (!mod_targeting_mode) return false
    const tm = mod_targeting_mode
    const piece = grid[sq.row][sq.col]
    if (tm.filter && !tm.filter({ row: sq.row, col: sq.col, piece, grid })) {
        return true
    }
    if (tm.once) {
        mod_targeting_mode = null
    }
    try {
        tm.on_select({ row: sq.row, col: sq.col, piece, grid, event })
    } catch (err) {
        console.error(`mod targeting error (${tm.id})`, err)
    }
    if (typeof render_board === "function") render_board()
    return true
}

// --------------------
// host screen mod options
// --------------------

function load_host_option_values() {
    try {
        const raw = localStorage.getItem("cc_host_options")
        const parsed = raw ? JSON.parse(raw) : {}
        return parsed && typeof parsed === "object" ? parsed : {}
    } catch {
        return {}
    }
}

function save_host_option_values() {
    try {
        localStorage.setItem("cc_host_options", JSON.stringify(host_option_values))
    } catch {}
}

function make_host_option_key(mod_id, opt_id) {
    return `${mod_id}:${String(opt_id || "").trim()}`
}

function register_host_option(mod, def = {}) {
    const raw_id = String(def.id || "").trim()
    if (!raw_id) return
    const key = make_host_option_key(mod.id, raw_id)
    const type = def.type === "select" ? "select" : "toggle"
    const default_val = def.default !== undefined ? def.default : (type === "toggle" ? false : "")
    const existing_idx = mod_host_options.findIndex((o) => o.key === key)
    const entry = {
        key,
        id: raw_id,
        mod_id: mod.id,
        mod_name: mod.name || mod.id,
        label: String(def.label || raw_id),
        description: String(def.description || ""),
        type,
        default: default_val,
        options: Array.isArray(def.options) ? def.options : [],
        on_change: typeof def.on_change === "function" ? def.on_change : null,
    }
    if (existing_idx >= 0) {
        mod_host_options[existing_idx] = entry
    } else {
        mod_host_options.push(entry)
    }
    if (!Object.prototype.hasOwnProperty.call(host_option_values, key)) {
        host_option_values[key] = default_val
    }
    if (!Object.prototype.hasOwnProperty.call(active_host_option_values, key)) {
        active_host_option_values[key] = host_option_values[key]
    }
    render_host_mod_options()
}

function get_host_option_value(mod_id, opt_id, fallback = null) {
    const key = make_host_option_key(mod_id, opt_id)
    if (Object.prototype.hasOwnProperty.call(active_host_option_values, key)) {
        return active_host_option_values[key]
    }
    const found = mod_host_options.find((o) => o.key === key)
    if (found) return found.default
    return fallback
}

function get_mod_host_options(mod_id) {
    const prefix = `${mod_id}:`
    const out = {}
    for (const opt of mod_host_options) {
        if (opt.key.startsWith(prefix)) {
            out[opt.id] = get_host_option_value(mod_id, opt.id, opt.default)
        }
    }
    return out
}

function get_all_host_option_values() {
    const out = {}
    for (const opt of mod_host_options) {
        out[opt.key] = Object.prototype.hasOwnProperty.call(host_option_values, opt.key)
            ? host_option_values[opt.key]
            : opt.default
    }
    return out
}

function apply_synced_host_options(remote_values) {
    if (!remote_values || typeof remote_values !== "object") return
    active_host_option_values = { ...active_host_option_values, ...remote_values }
    for (const opt of mod_host_options) {
        if (Object.prototype.hasOwnProperty.call(remote_values, opt.key) && opt.on_change) {
            try { opt.on_change(remote_values[opt.key], get_mod_host_options(opt.mod_id)) } catch {}
        }
    }
    emit_mod_event("host_options_change", { values: { ...active_host_option_values } })
}

function reset_active_host_options_to_local() {
    active_host_option_values = get_all_host_option_values()
}

function render_host_mod_options() {
    const wrap = document.getElementById("host-mod-options")
    const list = document.getElementById("host-mod-options-list")
    if (!wrap || !list) return
    if (!mod_host_options.length) {
        wrap.hidden = true
        list.innerHTML = ""
        return
    }
    wrap.hidden = false
    list.innerHTML = ""
    for (const opt of mod_host_options) {
        const row = document.createElement("label")
        row.className = "host-mod-option-row"

        const info = document.createElement("div")
        info.className = "host-mod-option-info"

        const lbl = document.createElement("span")
        lbl.className = "host-mod-option-label"
        lbl.textContent = opt.label
        info.appendChild(lbl)

        if (opt.description) {
            const desc = document.createElement("span")
            desc.className = "host-mod-option-desc"
            desc.textContent = opt.description
            info.appendChild(desc)
        }

        const meta = document.createElement("span")
        meta.className = "host-mod-option-meta"
        meta.textContent = opt.mod_name
        info.appendChild(meta)

        row.appendChild(info)

        const cur_val = Object.prototype.hasOwnProperty.call(host_option_values, opt.key)
            ? host_option_values[opt.key]
            : opt.default

        if (opt.type === "select") {
            const sel = document.createElement("select")
            sel.className = "host-mod-select"
            for (const choice of opt.options) {
                const c_val = typeof choice === "object" ? choice.value : choice
                const c_lbl = typeof choice === "object" ? (choice.label || String(choice.value)) : String(choice)
                const o = document.createElement("option")
                o.value = String(c_val)
                o.textContent = c_lbl
                if (String(cur_val) === String(c_val)) o.selected = true
                sel.appendChild(o)
            }
            sel.addEventListener("change", () => {
                host_option_values[opt.key] = sel.value
                active_host_option_values[opt.key] = sel.value
                save_host_option_values()
                if (opt.on_change) {
                    try { opt.on_change(sel.value, get_mod_host_options(opt.mod_id)) } catch {}
                }
                emit_mod_event("host_options_change", { values: { ...active_host_option_values } })
            })
            row.appendChild(sel)
        } else {
            const cb = document.createElement("input")
            cb.type = "checkbox"
            cb.className = "host-mod-toggle"
            cb.checked = Boolean(cur_val)
            cb.addEventListener("change", () => {
                host_option_values[opt.key] = cb.checked
                active_host_option_values[opt.key] = cb.checked
                save_host_option_values()
                if (opt.on_change) {
                    try { opt.on_change(cb.checked, get_mod_host_options(opt.mod_id)) } catch {}
                }
                emit_mod_event("host_options_change", { values: { ...active_host_option_values } })
            })
            row.appendChild(cb)
        }

        list.appendChild(row)
    }
}

function register_turn_switch_hook(handler, options = {}) {
    if (typeof handler !== "function") return
    const priority = Number.isFinite(options.priority) ? options.priority : 0
    const id = String(options.id || "mod")
    mod_turn_hooks.push({ handler, priority, id })
    // higher priority runs first and ties break by id for deterministic sync
    mod_turn_hooks.sort((a, b) => (b.priority - a.priority) || a.id.localeCompare(b.id))
}

function run_turn_switch_hooks(ctx) {
    ctx.locked = false
    ctx.locked_by = null
    ctx.lock_turn = (color, lock_reason = "") => {
        if (typeof color !== "string" || !color) return false
        ctx.next_turn = color
        ctx.locked = true
        ctx.locked_by = lock_reason || "mod"
        return true
    }

    for (const entry of mod_turn_hooks) {
        if (ctx.locked) break
        if (mod_disabled_runtime.has(entry.id)) continue
        try {
            const prev_next = ctx.next_turn
            const res = entry.handler(ctx)
            if (ctx.locked) break
            if (res && typeof res === "object" && typeof res.next_turn === "string" && res.next_turn) {
                ctx.next_turn = res.next_turn
                if (res.lock) {
                    ctx.locked = true
                    ctx.locked_by = res.reason || entry.id
                }
            } else if (typeof res === "string" && res) {
                ctx.next_turn = res
            } else if (!ctx.next_turn) {
                ctx.next_turn = prev_next
            }
        } catch (err) {
            record_mod_error(entry.id, err, "turn_switch")
        }
    }

    if (typeof normalize_turn === "function") {
        ctx.next_turn = normalize_turn(ctx.next_turn, next_default_turn(ctx.prev_turn))
    } else if (ctx.next_turn !== "w" && ctx.next_turn !== "b") {
        ctx.next_turn = ctx.prev_turn === "w" ? "b" : "w"
    }
    return ctx
}

function stop_mod_watcher() {
    if (mod_watch_timer) {
        clearInterval(mod_watch_timer)
        mod_watch_timer = null
    }
}

function start_mod_watcher(folder) {
    stop_mod_watcher()
    if (!folder) return
    mod_watch_timer = setInterval(async () => {
        if (create_mod_screen.hidden || !window.pywebview || !window.pywebview.api) {
            stop_mod_watcher()
            return
        }
        try {
            const list = await window.pywebview.api.list_mods()
            const match = list.find((m) => m.folder === folder)
            if (match && match.has_code) {
                stop_mod_watcher()
                save_create_mod_session()
                window.location.reload()
            }
        } catch {}
    }, 1500)
}

const back_to_mod_btn = document.getElementById("back-to-mod-btn")
let testing_mod_folder = ""

function run_mod_test(mod_id) {
    disconnect_net()
    in_online_game = false
    flipped = false
    start_clock(0)
    reset_board(true)
    const found = installed_mods.find((m) => m.id === mod_id)
    testing_mod_folder = found ? found.folder : mod_id
    if (back_to_mod_btn) back_to_mod_btn.hidden = false
    const back_hint = document.getElementById("back-to-mod-hint")
    if (back_hint) back_hint.hidden = false
    title_screen.hidden = true
    mods_screen.hidden = true
    create_mod_screen.hidden = true
    show_game_screen()
    const fn = mod_test_setups[mod_id]
    if (typeof fn === "function") {
        try {
            fn()
            // snapshot the mod's test position as history[0] while keeping any mod_state and shape it set
            const saved_mod_state = history[history_index] && history[history_index].mod_state ? clone_mod_state(history[history_index].mod_state) : {}
            const saved_shape = typeof get_board_shape_snapshot === "function" ? get_board_shape_snapshot() : { rows: 8, cols: 8, disabled: [] }
            history = [{ grid: clone_grid(grid), last_move: null, move: null, turn: "w", mod_state: saved_mod_state, shape: saved_shape, turn_id: "0-init" }]
            history_index = 0
            last_move = null
            render_board()
            render_history()
            render_captured()
            update_turn_ui()
        } catch (err) {
            console.error(`mod test ${mod_id} failed`, err)
        }
    }
}

if (back_to_mod_btn) {
    back_to_mod_btn.addEventListener("click", () => {
        back_to_mod_btn.hidden = true
        stop_clock()
        stop_disconnect_timer()
        set_paused(false, true)
        close_all_modals()
        game_screen.hidden = true
        create_mod_screen.hidden = true
        title_screen.hidden = true
        mods_screen.hidden = false
        render_mods_list()
    })
}

function on_mod_event(event_name, handler, mod_id = "mod") {
    if (typeof handler !== "function") return
    if (!mod_hooks[event_name]) {
        mod_hooks[event_name] = []
    }
    mod_hooks[event_name].push({ handler, id: String(mod_id || "mod") })
}

function emit_mod_event(event_name, payload = {}) {
    const list = mod_hooks[event_name]
    if (!list) return
    for (const entry of list) {
        const fn = typeof entry === "function" ? entry : entry.handler
        const id = typeof entry === "function" ? "mod" : entry.id
        if (id !== "mod" && mod_disabled_runtime.has(id)) continue
        try {
            fn(payload)
        } catch (err) {
            record_mod_error(id, err, event_name)
        }
    }
}

async function fetch_and_load_mods() {
    if (!window.pywebview || !window.pywebview.api || !window.pywebview.api.list_mods) {
        return
    }
    let temp_rejoin = null
    try {
        const raw = sessionStorage.getItem("cc_temp_rejoin")
        if (raw) {
            sessionStorage.removeItem("cc_temp_rejoin")
            temp_rejoin = JSON.parse(raw)
        }
    } catch {}

    try {
        if (window.pywebview.api.get_save_state) {
            const s = await window.pywebview.api.get_save_state()
            if (s && Array.isArray(s.enabled_mods)) {
                enabled_mod_ids = s.enabled_mods
            }
        }
        installed_mods = await window.pywebview.api.list_mods()
    } catch (err) {
        console.error("list_mods failed", err)
        installed_mods = []
    }

    const read_local_fn = window.pywebview.api.read_mod_entry.bind(window.pywebview.api)
    const read_temp_fn = window.pywebview.api.read_temp_mod_entry
        ? window.pywebview.api.read_temp_mod_entry.bind(window.pywebview.api)
        : read_local_fn

    if (temp_rejoin && window.pywebview.api.list_temp_mods) {
        using_temp_mods = true
        temp_mods_loaded = await window.pywebview.api.list_temp_mods()
    }

    const mods_to_load = mods_safe_mode ? [] : get_effective_mods()
    active_merged_mods = mods_to_load
    if (mods_safe_mode) {
        show_mod_crash_toast("safe mode active - mods", "skipped for this launch")
    }

    for (const mod of mods_to_load) {
        if (mod.css_url) {
            const link = document.createElement("link")
            link.rel = "stylesheet"
            link.href = mod.css_url
            link.dataset.modId = mod.id
            document.head.appendChild(link)
        }

        try {
            const reader = mod._from_temp ? read_temp_fn : read_local_fn
            const code = await reader(mod.folder, mod.entry)
            if (!code) continue
            const mod_api = {
                id: mod.id,
                name: mod.name,
                version: mod.version,
                api_version: mod_api_version,
                base_url: mod.base_url,
                asset: (rel) => mod.base_url + String(rel).replace(/^\/+/, ""),

                // lifecycle hooks
                on: (event_name, handler) => on_mod_event(event_name, handler, mod.id),
                emit: emit_mod_event,
                on_turn_switch: (handler, options = {}) => {
                    register_turn_switch_hook(handler, { ...options, id: options.id || mod.id })
                },
                on_can_pick_up: (handler, options = {}) => {
                    register_priority_hook(mod_can_pick_up_hooks, handler, { ...options, id: options.id || mod.id })
                },
                on_can_move: (handler, options = {}) => {
                    register_priority_hook(mod_can_move_hooks, handler, { ...options, id: options.id || mod.id })
                },
                on_before_move: (handler, options = {}) => {
                    register_priority_hook(mod_before_move_hooks, handler, { ...options, id: options.id || mod.id })
                },
                on_promotion: (handler, options = {}) => {
                    register_priority_hook(mod_promotion_hooks, handler, { ...options, id: options.id || mod.id })
                },
                on_render_square: (handler, options = {}) => {
                    register_priority_hook(mod_render_square_hooks, handler, { ...options, id: options.id || mod.id })
                },
                set_targeting_mode: (config) => set_targeting_mode({ ...config, id: mod.id }),
                clear_targeting_mode,
                set_test_setup: (fn) => {
                    if (typeof fn === "function") {
                        mod_test_setups[mod.id] = fn
                    }
                },

                // piece and move helpers
                register_piece,
                get_piece_def,
                get_piece_sprite,
                piece_registry,
                create_piece,
                get_board_size,
                set_board_size,
                set_tile_enabled,
                is_tile_enabled,
                set_board_shape,
                reset_board_shape,
                in_bounds,
                slide_moves,
                step_moves,
                pawn_moves,
                ortho_dirs,
                diag_dirs,
                knight_offsets,
                king_offsets,
                find_king,
                find_kings,
                is_square_attacked,
                is_in_check,
                get_legal_moves,
                has_any_legal_move,

                // host screen options
                register_host_option: (def) => register_host_option(mod, def),
                get_host_option: (id, fallback = null) => get_host_option_value(mod.id, id, fallback),
                get_host_options: () => get_mod_host_options(mod.id),

                // networking
                register_net_event,
                send_net_event,
                net_state,

                // state accessors
                get_grid: () => grid,
                set_grid: (next) => { grid = next },
                get_history: () => history,
                get_history_index: () => history_index,
                get_snapshot: get_history_snapshot,
                get_last_move: () => last_move,
                get_premove: () => (pending_premove ? { from: { ...pending_premove.from }, to: { ...pending_premove.to } } : null),
                clear_premove: (reason = "mod") => clear_premove(reason),
                get_turn,
                get_turn_number,
                end_turn: commit_turn,
                pass_turn,
                get_state: (fallback = null) => get_mod_state_for(mod.id, fallback),
                set_state: (value) => set_mod_state_for(mod.id, value),
                is_online: () => net_state.status === "connected" || in_online_game,
                is_flipped: () => flipped,
                get_my_color: () => (net_state.status === "connected" ? net_state.color : "w"),
                get_my_profile: () => my_profile,
                get_opp_profile: () => opp_profile,

                // actions and rendering
                render_board,
                render_history,
                render_captured,
                render_arrows,
                render_clocks,
                render_piece_toolbar,
                update_turn_ui,
                animate_piece_move,
                play_sound,
                end_game,
                end_draw,
                get_square_center,
                get_visual_coords,
                get_display_coords,
                to_algebraic,

                // ui slots and in-world fx
                mount_ui: (slot, el, options = {}) => mount_mod_ui(mod.id, slot, el, options),
                clear_ui: () => clear_mod_ui(mod.id),
                show_speech_bubble: (row, col, text, options = {}) => show_speech_bubble(row, col, text, options, false),
                show_floating_text: (row, col, text, options = {}) => show_floating_text(row, col, text, options, false),
                spawn_particles: (row, col, options = {}) => spawn_particles(row, col, options, false),
                shake_board: (options = {}) => shake_board(options, false),
                flash_square: (row, col, options = {}) => flash_square(row, col, options, false),
                banner: (text, options = {}) => show_banner(text, options, false),
                play_fx,
                is_live_play,
                get_fx_layer,

                // dom handles
                board_el,
                board_wrap: document.querySelector(".board-wrap"),
                board_column: document.querySelector(".board-column"),
                side_panel: document.querySelector(".side-panel"),
                game_screen,
                title_screen,
                arrow_layer,
                piece_toolbar,
            }
            const fn = new Function("mod_api", code)
            fn(mod_api)
        } catch (err) {
            console.error(`mod ${mod.id} error`, err)
            auto_disable_mod(mod.id, "load error", Boolean(mod._from_temp))
        }
    }

    render_mods_list()
    if (typeof render_piece_toolbar === "function") {
        render_piece_toolbar()
    }
    try {
        const pending_test = sessionStorage.getItem("cc_test_mod")
        if (pending_test) {
            sessionStorage.removeItem("cc_test_mod")
            run_mod_test(pending_test)
            emit_mod_event("mods_loaded", { mods: installed_mods })
            return
        }
    } catch {}
    restore_create_mod_session()
    emit_mod_event("mods_loaded", { mods: installed_mods })

    if (temp_rejoin && temp_rejoin.code) {
        title_screen.hidden = false
        game_screen.hidden = true
        mods_screen.hidden = true
        create_mod_screen.hidden = true
        if (typeof update_active_mods_btn === "function") update_active_mods_btn()
        show_sync_waiting(
            temp_rejoin.role === "host" ? "reopening room" : "joining room",
            `connecting to ${temp_rejoin.code}...`
        )
        if (temp_rejoin.role === "host") {
            if (typeof temp_rejoin.tc_min === "number") {
                selected_tc_min = temp_rejoin.tc_min
            }
            if (temp_rejoin.host_color === "w" || temp_rejoin.host_color === "b") {
                selected_host_color = temp_rejoin.host_color
            }
            begin_rejoin("host", temp_rejoin.code)
        } else {
            begin_rejoin("guest", temp_rejoin.code)
        }
    } else if (typeof update_active_mods_btn === "function") {
        update_active_mods_btn()
    }
}

// --------------------
// temporary mod sync
// --------------------

const mod_sync_modal = document.getElementById("mod-sync-modal")
const mod_sync_title = document.getElementById("mod-sync-title")
const mod_sync_desc = document.getElementById("mod-sync-desc")
const mod_sync_list = document.getElementById("mod-sync-list")
const mod_sync_progress_wrap = document.getElementById("mod-sync-progress-wrap")
const mod_sync_progress_bar = document.getElementById("mod-sync-progress-bar")
const mod_sync_progress_text = document.getElementById("mod-sync-progress-text")
const mod_sync_buttons = document.getElementById("mod-sync-buttons")
const mod_sync_cancel_btn = document.getElementById("mod-sync-cancel-btn")
const mod_sync_accept_btn = document.getElementById("mod-sync-accept-btn")

const chunk_size = 48 * 1024
let rejoin_target_code = ""
let rejoin_target_role = ""
let rejoin_retries_left = 0
let rejoin_retry_timer = null
let sync_state = create_empty_sync_state()

function create_empty_sync_state() {
    return {
        hello_received: false,
        peer_accepted: false,
        sending_started: false,
        to_send: [],
        need_from_peer: [],
        rx_buffers: {},
        rx_total_bytes: 0,
        rx_received_bytes: 0,
        rx_total_mods: 0,
        rx_done: false,
        tx_done: false,
        sent_ready: false,
        peer_ready: false,
        downloaded_any: false,
        finished: false,
    }
}

function clear_rejoin_retry() {
    if (rejoin_retry_timer) {
        clearTimeout(rejoin_retry_timer)
        rejoin_retry_timer = null
    }
    rejoin_target_code = ""
    rejoin_target_role = ""
    rejoin_retries_left = 0
}

function begin_rejoin(role, code) {
    clear_rejoin_retry()
    rejoin_target_role = role
    rejoin_target_code = code
    rejoin_retries_left = 8
    if (role === "host") {
        host_game(code)
    } else {
        join_game(code)
    }
}

function handle_rejoin_retry() {
    if (!rejoin_target_code || rejoin_retries_left <= 0) {
        clear_rejoin_retry()
        return false
    }
    rejoin_retries_left -= 1
    show_sync_waiting(
        rejoin_target_role === "host" ? "reopening room" : "joining room",
        rejoin_target_role === "host"
            ? `reopening ${rejoin_target_code}...`
            : `waiting for host (${rejoin_target_code})...`
    )
    const role = rejoin_target_role
    const code = rejoin_target_code
    rejoin_retry_timer = setTimeout(() => {
        rejoin_retry_timer = null
        if (!rejoin_target_code) return
        if (role === "host") {
            host_game(code)
        } else {
            join_game(code)
        }
    }, 1000)
    return true
}

function format_bytes(b) {
    if (b < 1024) return `${b} B`
    if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`
    return `${(b / (1024 * 1024)).toFixed(1)} MB`
}

function show_sync_waiting(title, desc) {
    mod_sync_title.textContent = title
    mod_sync_desc.textContent = desc
    mod_sync_list.innerHTML = ""
    mod_sync_progress_wrap.hidden = true
    mod_sync_buttons.hidden = true
    mod_sync_modal.hidden = false
    if (typeof game_screen !== "undefined" && game_screen) game_screen.hidden = true
    if (typeof title_screen !== "undefined" && title_screen) title_screen.hidden = false
}

function show_sync_prompt(need_mods) {
    mod_sync_list.innerHTML = ""
    for (const m of need_mods) {
        const row = document.createElement("div")
        row.className = "mod-sync-item"
        row.textContent = `${m.id}@${m.version}`
        mod_sync_list.appendChild(row)
    }
    mod_sync_title.textContent = "mods required to sync"
    mod_sync_desc.textContent = "download missing or newer mods temporarily for this game?"
    mod_sync_progress_wrap.hidden = true
    mod_sync_buttons.hidden = false
    mod_sync_accept_btn.hidden = false
    mod_sync_accept_btn.disabled = false
    mod_sync_modal.hidden = false
    if (typeof game_screen !== "undefined" && game_screen) game_screen.hidden = true
    if (typeof title_screen !== "undefined" && title_screen) title_screen.hidden = false
}

function maybe_send_sync_ready() {
    if (sync_state.rx_done && sync_state.tx_done && !sync_state.sent_ready) {
        sync_state.sent_ready = true
        send_net_event("mod_sync_ready", {})
    }
}

function check_union_complete() {
    maybe_send_sync_ready()
    if (!sync_state.rx_done || !sync_state.tx_done || !sync_state.peer_ready) return
    if (sync_state.finished) return
    sync_state.finished = true

    if (sync_state.downloaded_any) {
        const code = net_state.code
        const role = net_state.role
        const tc_min = typeof selected_tc_min === "number" ? selected_tc_min : 0
        const host_color = typeof selected_host_color === "string" ? selected_host_color : "w"
        try {
            sessionStorage.setItem("cc_temp_rejoin", JSON.stringify({ code, role, tc_min, host_color }))
        } catch {}
        show_sync_waiting("syncing mods", "reloading with synced mods...")
        setTimeout(() => window.location.reload(), 150)
        return
    }

    if (sync_state.to_send.length > 0) {
        // peer downloaded our mods and is reloading so keep waiting until they reconnect
        show_sync_waiting("syncing mods", "waiting for opponent to reload...")
        return
    }

    mod_sync_modal.hidden = true
    if (typeof show_game_screen === "function") {
        show_game_screen()
    }
}

async function maybe_start_sending_mods() {
    if (!sync_state.hello_received || !sync_state.peer_accepted || sync_state.sending_started) return
    if (!sync_state.to_send.length) {
        sync_state.tx_done = true
        check_union_complete()
        return
    }
    if (!window.pywebview || !window.pywebview.api || !window.pywebview.api.pack_mod_base64) {
        sync_state.tx_done = true
        send_net_event("mod_sync_done", {})
        check_union_complete()
        return
    }

    sync_state.sending_started = true
    const bundles = []
    let total_bytes = 0
    for (const m of sync_state.to_send) {
        const packed = await window.pywebview.api.pack_mod_base64(m.folder)
        if (packed && packed.ok) {
            bundles.push(packed)
            total_bytes += packed.b64.length
        }
    }

    const show_tx_bar = sync_state.need_from_peer.length === 0
    if (show_tx_bar) {
        mod_sync_title.textContent = "syncing mods"
        mod_sync_desc.textContent = `opponent is downloading ${bundles.length} mod(s)...`
        mod_sync_list.innerHTML = ""
        mod_sync_buttons.hidden = true
        mod_sync_progress_wrap.hidden = false
        mod_sync_progress_bar.style.width = "0%"
        mod_sync_progress_text.textContent = "0%"
        mod_sync_modal.hidden = false
    }

    send_net_event("mod_sync_start", { total_bytes, total_mods: bundles.length })

    let sent_bytes = 0
    const safe_total = Math.max(1, total_bytes)
    for (const b of bundles) {
        const total_chunks = Math.max(1, Math.ceil(b.b64.length / chunk_size))
        for (let i = 0; i < total_chunks; i++) {
            const slice = b.b64.slice(i * chunk_size, (i + 1) * chunk_size)
            send_net_event("mod_sync_chunk", {
                id: b.id,
                name: b.name,
                version: b.version,
                chunk_idx: i,
                total_chunks,
                data: slice,
            })
            sent_bytes += slice.length
            if (show_tx_bar) {
                const pct = Math.min(100, Math.round((sent_bytes / safe_total) * 100))
                mod_sync_progress_bar.style.width = `${pct}%`
                mod_sync_progress_text.textContent = `${pct}%`
            }
            // brief yield keeps ui and webrtc buffer responsive
            await new Promise((r) => setTimeout(r, 8))
        }
    }
    send_net_event("mod_sync_done", {})
    sync_state.tx_done = true
    check_union_complete()
}

mod_sync_cancel_btn.addEventListener("click", () => {
    clear_rejoin_retry()
    mod_sync_modal.hidden = true
    sync_state = create_empty_sync_state()
    disconnect_net()
    show_title_screen()
})

mod_sync_accept_btn.addEventListener("click", () => {
    mod_sync_title.textContent = "syncing mods"
    mod_sync_desc.textContent = "downloading temporary mod bundle..."
    mod_sync_buttons.hidden = true
    mod_sync_progress_wrap.hidden = false
    mod_sync_progress_bar.style.width = "0%"
    mod_sync_progress_text.textContent = "0%"
    send_net_event("mod_sync_accept", {})
})

register_net_event("version_mismatch", () => {
    clear_rejoin_retry()
    mod_sync_modal.hidden = true
    sync_state = create_empty_sync_state()
    disconnect_net()
    show_title_screen()
    if (typeof show_join_error === "function") {
        show_join_error("version mismatch!")
    } else {
        const join_err = document.getElementById("join-error")
        if (join_err) {
            join_err.textContent = "version mismatch!"
            join_err.hidden = false
        }
    }
})

register_net_event("mod_sync_hello", (payload) => {
    const my_ver = Number(window.app_version) || 0
    const peer_ver = Number(payload && payload.app_version) || 0
    if (my_ver > 0 && peer_ver > 0 && my_ver !== peer_ver) {
        send_net_event("version_mismatch", { host_version: my_ver, peer_version: peer_ver })
        clear_rejoin_retry()
        mod_sync_modal.hidden = true
        sync_state = create_empty_sync_state()
        if (net_state.role === "guest") {
            disconnect_net()
            show_title_screen()
            if (typeof show_join_error === "function") {
                show_join_error("version mismatch!")
            }
        }
        return
    }

    const mine = get_effective_mod_manifest()
    const peer_mods = Array.isArray(payload && payload.mods) ? payload.mods : []
    const mine_map = new Map(mine.map((m) => [m.id, m.version || "0"]))
    const peer_map = new Map(peer_mods.map((m) => [m.id, m.version || "0"]))

    // latest version wins on id conflicts
    const need_from_peer = peer_mods.filter((m) => {
        if (!mine_map.has(m.id)) return true
        return compare_mod_versions(m.version, mine_map.get(m.id)) > 0
    })
    const to_send = mine.filter((m) => {
        if (!peer_map.has(m.id)) return true
        return compare_mod_versions(m.version, peer_map.get(m.id)) > 0
    })

    sync_state.hello_received = true
    sync_state.need_from_peer = need_from_peer
    sync_state.to_send = to_send
    if (!to_send.length) sync_state.tx_done = true
    if (!need_from_peer.length) sync_state.rx_done = true

    if (need_from_peer.length > 0) {
        show_sync_prompt(need_from_peer)
    } else if (to_send.length > 0) {
        show_sync_waiting("syncing mods", `waiting for opponent to accept ${to_send.length} mod(s)...`)
    }

    maybe_start_sending_mods()
    check_union_complete()
})

register_net_event("mod_sync_accept", () => {
    sync_state.peer_accepted = true
    maybe_start_sending_mods()
})

register_net_event("mod_sync_start", (payload) => {
    sync_state.rx_total_bytes = Math.max(1, Number(payload.total_bytes) || 1)
    sync_state.rx_total_mods = Number(payload.total_mods) || 0
    mod_sync_desc.textContent = `downloading ${sync_state.rx_total_mods} mod(s) (${format_bytes(sync_state.rx_total_bytes * 0.75)})`
})

register_net_event("mod_sync_chunk", (payload) => {
    if (!payload || !payload.id) return
    if (!sync_state.rx_buffers[payload.id]) {
        sync_state.rx_buffers[payload.id] = new Array(payload.total_chunks)
    }
    sync_state.rx_buffers[payload.id][payload.chunk_idx] = payload.data || ""
    sync_state.rx_received_bytes += (payload.data || "").length
    const pct = Math.min(100, Math.round((sync_state.rx_received_bytes / Math.max(1, sync_state.rx_total_bytes)) * 100))
    mod_sync_progress_bar.style.width = `${pct}%`
    mod_sync_progress_text.textContent = `${pct}%`
})

register_net_event("mod_sync_done", async () => {
    const entries = Object.entries(sync_state.rx_buffers)
    if (entries.length && window.pywebview && window.pywebview.api && window.pywebview.api.install_temp_mod) {
        mod_sync_desc.textContent = "installing temporarily..."
        for (const [mod_id, parts] of entries) {
            if (parts.some((p) => typeof p !== "string")) {
                show_sync_waiting("sync failed", `missing chunk for ${mod_id} - click cancel and retry`)
                mod_sync_buttons.hidden = false
                mod_sync_accept_btn.hidden = true
                return
            }
            const b64 = parts.join("")
            try {
                const res = await window.pywebview.api.install_temp_mod(b64, mod_id)
                if (!res || !res.ok) {
                    const err = (res && res.error) || "install failed"
                    show_sync_waiting("sync failed", `${mod_id}: ${err}`)
                    mod_sync_buttons.hidden = false
                    mod_sync_accept_btn.hidden = true
                    return
                }
            } catch (err) {
                show_sync_waiting("sync failed", `${mod_id}: ${err && err.message ? err.message : "install failed"}`)
                mod_sync_buttons.hidden = false
                mod_sync_accept_btn.hidden = true
                return
            }
        }
        sync_state.downloaded_any = true
    }
    sync_state.rx_buffers = {}
    sync_state.rx_done = true
    check_union_complete()
})

register_net_event("mod_sync_ready", () => {
    sync_state.peer_ready = true
    check_union_complete()
})

if (typeof on_net_status === "function") {
    on_net_status((status) => {
        if (status === "connected") {
            clear_rejoin_retry()
            sync_state = create_empty_sync_state()
            send_net_event("mod_sync_hello", {
                app_version: Number(window.app_version) || 0,
                mods: get_effective_mod_manifest(),
            })
        }
    })
}

const title_mods_count = document.getElementById("title-mods-count")

function update_mods_count() {
    if (!title_mods_count) return
    const total = installed_mods.length
    const enabled = installed_mods.filter((m) => m.has_code && enabled_mod_ids.includes(m.id)).length
    const word = enabled === 1 ? "mod" : "mods"
    title_mods_count.textContent = `${enabled} ${word} enabled (out of ${total})`
}

function render_mods_list() {
    update_mods_count()
    mods_list_el.innerHTML = ""
    if (!installed_mods.length) {
        const empty = document.createElement("p")
        empty.className = "muted"
        empty.style.fontSize = "13px"
        empty.style.textAlign = "center"
        empty.textContent = "no mods installed"
        mods_list_el.appendChild(empty)
        return
    }

    for (const mod of installed_mods) {
        const is_on = enabled_mod_ids.includes(mod.id)
        const row = document.createElement("div")
        row.className = "mod-row"

        if (mod.has_code) {
            const check = document.createElement("button")
            check.type = "button"
            check.className = `mod-check${is_on ? " checked" : ""}`
            check.title = is_on ? "disable mod" : "enable mod"
            check.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`
            check.addEventListener("click", async () => {
                if (enabled_mod_ids.includes(mod.id)) {
                    enabled_mod_ids = enabled_mod_ids.filter((id) => id !== mod.id)
                } else {
                    enabled_mod_ids.push(mod.id)
                }
                await save_enabled_mods()
                check.classList.toggle("checked", enabled_mod_ids.includes(mod.id))
                try {
                    sessionStorage.setItem("cc_open_mods", "1")
                    sessionStorage.setItem("cc_mods_cache", mods_list_el.innerHTML)
                } catch {}
                window.location.reload()
            })
            row.appendChild(check)
        } else {
            const dash = document.createElement("span")
            dash.className = "mod-check-spacer"
            dash.title = "template - no mod code"
            dash.textContent = "-"
            row.appendChild(dash)
        }

        const img = document.createElement("img")
        img.className = "avatar avatar-sm"
        img.src = mod.icon_url || "assets/default-mod.png"
        img.alt = mod.name
        row.appendChild(img)

        const meta = document.createElement("div")
        meta.className = "mod-meta"
        const name = document.createElement("span")
        name.className = "mod-name"
        name.textContent = mod.name
        meta.appendChild(name)
        if (mod.has_code && !mod.is_empty) {
            const mod_api_ver = Number(mod.api_version) || 1
            if (mod_api_ver !== mod_api_version) {
                const badge = document.createElement("span")
                badge.className = "mod-api-warn"
                badge.textContent = mod_api_ver < mod_api_version ? "older api" : "newer api"
                badge.title = `made for mod api v${mod_api_ver} (current v${mod_api_version})`
                name.appendChild(badge)
            }
        }
        if (mod.is_empty) {
            const sub = document.createElement("span")
            sub.className = "mod-author"
            sub.textContent = "empty folder"
            meta.appendChild(sub)
        } else if (mod.author) {
            const author = document.createElement("span")
            author.className = "mod-author"
            author.textContent = `by ${mod.author}`
            meta.appendChild(author)
        }
        row.appendChild(meta)

        if (mod.has_code && !mod.is_empty) {
            const test_btn = document.createElement("button")
            test_btn.type = "button"
            test_btn.className = "btn mod-btn"
            test_btn.textContent = "test"
            test_btn.addEventListener("click", () => {
                if (!enabled_mod_ids.includes(mod.id)) {
                    enabled_mod_ids.push(mod.id)
                    save_enabled_mods()
                    try {
                        sessionStorage.setItem("cc_test_mod", mod.id)
                    } catch {}
                    window.location.reload()
                    return
                }
                run_mod_test(mod.id)
            })
            row.appendChild(test_btn)
        }

        const edit_btn = document.createElement("button")
        edit_btn.type = "button"
        edit_btn.className = `btn mod-btn${mod.is_empty ? " btn-primary" : ""}`
        edit_btn.textContent = mod.is_empty ? "create template" : "edit"
        edit_btn.addEventListener("click", () => {
            if (mod.is_empty) {
                reset_create_form()
                create_mod_name.value = mod.name
                create_mod_id.value = mod.folder
                create_mod_id.readOnly = true
                mods_screen.hidden = true
                create_mod_screen.hidden = false
                return
            }
            open_edit_mod(mod.folder)
        })
        row.appendChild(edit_btn)

        const del = document.createElement("button")
        del.type = "button"
        del.className = "btn mod-btn"
        del.textContent = "delete"
        del.addEventListener("click", () => {
            if (!window.pywebview || !window.pywebview.api) return
            const do_delete = async () => {
                const res = await window.pywebview.api.delete_mod(mod.folder)
                if (res && res.ok === false) {
                    if (typeof ask_confirm === "function") {
                        ask_confirm(res.error || "could not delete mod", () => {})
                    }
                    return
                }
                enabled_mod_ids = enabled_mod_ids.filter((id) => id !== mod.id)
                save_enabled_mods()
                installed_mods = await window.pywebview.api.list_mods()
                render_mods_list()
            }
            if (typeof ask_confirm === "function") {
                ask_confirm(`delete "${mod.name}" permanently?`, do_delete)
            } else {
                do_delete()
            }
        })
        row.appendChild(del)

        mods_list_el.appendChild(row)
    }
}

mods_btn.addEventListener("click", async () => {
    if (window.pywebview && window.pywebview.api && window.pywebview.api.list_mods) {
        installed_mods = await window.pywebview.api.list_mods()
    }
    render_mods_list()
    title_screen.hidden = true
    mods_screen.hidden = false
})

mods_close_btn.addEventListener("click", () => {
    mods_screen.hidden = true
    title_screen.hidden = false
})

install_mod_btn.addEventListener("click", async () => {
    if (!window.pywebview || !window.pywebview.api || !window.pywebview.api.install_mod) return
    const res = await window.pywebview.api.install_mod()
    if (res && res.ok) {
        if (res.id && !enabled_mod_ids.includes(res.id)) {
            enabled_mod_ids.push(res.id)
            save_enabled_mods()
        }
        window.location.reload()
    }
})

window.addEventListener("pywebviewready", fetch_and_load_mods)

// --------------------
// create mod screen
// --------------------

const create_mod_btn = document.getElementById("create-mod-btn")
const create_mod_screen = document.getElementById("create-mod-screen")
const mod_state_badge = document.getElementById("mod-state-badge")
const create_back_btn = document.getElementById("create-back-btn")
const create_mod_icon = document.getElementById("create-mod-icon")
const pick_mod_icon_btn = document.getElementById("pick-mod-icon-btn")
const create_mod_name = document.getElementById("create-mod-name")
const create_mod_id = document.getElementById("create-mod-id")
const create_mod_author = document.getElementById("create-mod-author")
const create_mod_version = document.getElementById("create-mod-version")
const create_mod_rules = document.getElementById("create-mod-rules")
const pick_mod_assets_btn = document.getElementById("pick-mod-assets-btn")
const asset_drop_zone = document.getElementById("asset-drop-zone")
const create_assets_list = document.getElementById("create-assets-list")
const asset_name_modal = document.getElementById("asset-name-modal")
const asset_name_preview = document.getElementById("asset-name-preview")
const asset_name_input = document.getElementById("asset-name-input")
const asset_modal_rmbg_btn = document.getElementById("asset-modal-rmbg-btn")
const asset_name_cancel_btn = document.getElementById("asset-name-cancel-btn")
const asset_name_save_btn = document.getElementById("asset-name-save-btn")
const cancel_create_mod_btn = document.getElementById("cancel-create-mod-btn")
const submit_create_mod_btn = document.getElementById("submit-create-mod-btn")
const create_mod_result = document.getElementById("create-mod-result")
const create_result_text = document.getElementById("create-result-text")
const create_steps_el = document.getElementById("create-steps")
const open_ide_row = document.getElementById("open-ide-row")
const test_created_mod_btn = document.getElementById("test-created-mod-btn")

let pending_icon_path = ""
let pending_icon_data_url = ""
let pending_assets = []
let saved_prompt_text = ""
let asset_queue = []
let current_naming_asset = null
let last_created_folder = ""
let editing_mod_mode = false

function is_image_name(name) {
    return /\.(png|jpe?g|webp|gif|svg)$/i.test(String(name || ""))
}

function split_name_ext(filename) {
    const clean = String(filename || "asset.png")
    const dot = clean.lastIndexOf(".")
    if (dot <= 0) return { base: clean, ext: ".png" }
    return { base: clean.slice(0, dot), ext: clean.slice(dot).toLowerCase() }
}

function slug_asset_base(val) {
    return String(val || "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "_")
        .replace(/[^a-z0-9_-]/g, "")
}

function read_file_data_url(file) {
    return new Promise((resolve, reject) => {
        const r = new FileReader()
        r.onload = () => resolve(r.result)
        r.onerror = reject
        r.readAsDataURL(file)
    })
}

function make_auto_filename(ext) {
    const clean_ext = ext || ".png"
    let n = 1
    while (pending_assets.some((a) => a.filename === `asset_${n}${clean_ext}`)) {
        n++
    }
    return `asset_${n}${clean_ext}`
}

function process_next_asset_in_queue() {
    if (!asset_queue.length) {
        current_naming_asset = null
        asset_name_modal.hidden = true
        return
    }
    const next = asset_queue.shift()
    const is_img = is_image_name(next.filename)

    // images (including svgs) open straight in the png editor
    if (is_img && (next.data_url || next.preview_url || next.path)) {
        current_naming_asset = next
        open_asset_editor_for_new(next)
        return
    }

    current_naming_asset = next
    const { ext } = split_name_ext(current_naming_asset.filename)
    current_naming_asset.ext = ext
    asset_name_input.value = current_naming_asset.description || ""
    asset_name_preview.hidden = true
    asset_modal_rmbg_btn.hidden = true
    asset_name_modal.hidden = false
    asset_name_input.focus()
}

asset_modal_rmbg_btn.addEventListener("click", async () => {
    if (!current_naming_asset || !window.pywebview || !window.pywebview.api.remove_image_bg) return
    asset_modal_rmbg_btn.disabled = true
    asset_modal_rmbg_btn.textContent = "removing..."
    const slow_timer = setTimeout(() => {
        asset_modal_rmbg_btn.textContent = "downloading model..."
    }, 1500)
    const res = await window.pywebview.api.remove_image_bg({
        path: current_naming_asset.path || "",
        data_url: current_naming_asset.data_url || "",
    })
    clearTimeout(slow_timer)
    asset_modal_rmbg_btn.disabled = false
    if (res && res.ok && res.data_url) {
        current_naming_asset.data_url = res.data_url
        current_naming_asset.ext = ".png"
        current_naming_asset.path = ""
        asset_name_preview.src = res.data_url
        asset_modal_rmbg_btn.textContent = "bg removed"
    } else {
        asset_modal_rmbg_btn.textContent = "failed"
    }
})

asset_name_cancel_btn.addEventListener("click", () => {
    process_next_asset_in_queue()
})

asset_name_save_btn.addEventListener("click", () => {
    if (!current_naming_asset) return
    const desc = asset_name_input.value.trim()
    if (!desc) {
        asset_name_input.style.borderColor = "#eb6150"
        asset_name_input.placeholder = "description is required"
        asset_name_input.focus()
        setTimeout(() => { asset_name_input.style.borderColor = "" }, 1200)
        return
    }
    if (typeof current_naming_asset.edit_index === "number") {
        const target = pending_assets[current_naming_asset.edit_index]
        if (target) {
            target.description = desc
            if (current_naming_asset.data_url) {
                target.data_url = current_naming_asset.data_url
                target.path = ""
                const { base } = split_name_ext(target.filename)
                target.filename = `${base}${current_naming_asset.ext || ".png"}`
            }
        }
    } else {
        const auto_name = make_auto_filename(current_naming_asset.ext || ".png")
        pending_assets.push({
            filename: auto_name,
            description: desc,
            path: current_naming_asset.path || "",
            data_url: current_naming_asset.data_url || "",
        })
    }
    render_pending_assets()
    process_next_asset_in_queue()
})

asset_name_input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") asset_name_save_btn.click()
})

asset_drop_zone.addEventListener("dragover", (e) => {
    e.preventDefault()
    asset_drop_zone.classList.add("drag-over")
})

asset_drop_zone.addEventListener("dragleave", () => {
    asset_drop_zone.classList.remove("drag-over")
})

asset_drop_zone.addEventListener("drop", async (e) => {
    e.preventDefault()
    asset_drop_zone.classList.remove("drag-over")
    const files = Array.from((e.dataTransfer && e.dataTransfer.files) || [])
    if (!files.length) return
    for (const file of files) {
        try {
            const data_url = await read_file_data_url(file)
            asset_queue.push({ filename: file.name, data_url, path: "" })
        } catch {}
    }
    if (!current_naming_asset) {
        process_next_asset_in_queue()
    }
})

function slugify_mod_id(val) {
    return String(val || "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "_")
        .replace(/[^a-z0-9_-]/g, "")
}

function render_pending_assets() {
    create_assets_list.innerHTML = ""
    if (typeof create_mod_rules !== "undefined" && create_mod_rules) {
        create_mod_rules.querySelectorAll("img.prompt-asset-chip").forEach((img) => {
            const fn = img.dataset.asset
            const src = get_asset_preview_src(fn)
            if (src && img.src !== src) img.src = src
        })
    }
    if (!pending_assets.length) {
        const empty = document.createElement("span")
        empty.className = "muted"
        empty.style.fontSize = "12px"
        empty.textContent = "no assets added yet"
        create_assets_list.appendChild(empty)
        return
    }
    pending_assets.forEach((item, idx) => {
        const row = document.createElement("div")
        row.className = "create-asset-row"

        const left = document.createElement("div")
        left.className = "asset-row-left"
        const is_img = is_image_name(item.filename)
        if (is_img && (item.data_url || item.path)) {
            const thumb = document.createElement("img")
            thumb.className = "asset-row-thumb"
            thumb.src = item.data_url || `file:///${item.path.replace(/\\/g, "/")}`
            thumb.alt = item.filename
            thumb.draggable = false
            thumb.addEventListener("pointerdown", (e) => {
                if (e.button !== 0) return
                e.preventDefault()
                start_thumb_drag(idx, thumb.src, e)
            })
            left.appendChild(thumb)
        }
        const label = document.createElement("span")
        label.className = "mono"
        label.textContent = item.description ? `${item.description}` : item.filename
        label.title = item.filename
        left.appendChild(label)

        const actions = document.createElement("div")
        actions.className = "asset-row-actions"

        if (is_img) {
            const edit_asset = document.createElement("button")
            edit_asset.type = "button"
            edit_asset.className = "btn mod-btn"
            edit_asset.textContent = "edit"
            edit_asset.addEventListener("click", () => {
                open_asset_editor(idx)
            })
            actions.appendChild(edit_asset)
        } else {
            const edit_asset = document.createElement("button")
            edit_asset.type = "button"
            edit_asset.className = "btn mod-btn"
            edit_asset.textContent = "edit"
            edit_asset.addEventListener("click", () => {
                asset_queue.unshift({
                    filename: item.filename,
                    description: item.description || "",
                    path: item.path || "",
                    data_url: item.data_url || "",
                    preview_url: "",
                    edit_index: idx,
                })
                process_next_asset_in_queue()
            })
            actions.appendChild(edit_asset)
        }

        const rem = document.createElement("button")
        rem.type = "button"
        rem.className = "btn mod-btn"
        rem.textContent = "remove"
        rem.addEventListener("click", () => {
            pending_assets.splice(idx, 1)
            render_pending_assets()
        })
        actions.appendChild(rem)

        row.appendChild(left)
        row.appendChild(actions)
        create_assets_list.appendChild(row)
    })
}

function bump_patch_version(ver) {
    const parts = String(ver || "1.0.0").trim().split(".")
    if (!parts.length) return "1.0.1"
    const last_idx = parts.length - 1
    const num = Number.parseInt(parts[last_idx], 10)
    if (Number.isFinite(num)) {
        parts[last_idx] = String(num + 1)
        return parts.join(".")
    }
    return `${ver}.1`
}

function save_create_mod_session() {
    if (!mods_screen.hidden) {
        try {
            sessionStorage.setItem("cc_open_mods", "1")
            sessionStorage.setItem("cc_mods_cache", mods_list_el.innerHTML)
        } catch {}
        return
    }
    if (create_mod_screen.hidden) return
    try {
        sessionStorage.setItem("cc_create_mod", JSON.stringify({
            folder: last_created_folder || "",
            name: create_mod_name.value,
            id: create_mod_id.value,
            author: create_mod_author.value,
            version: editing_mod_mode ? create_mod_version.value : create_mod_version.value,
            rules: create_mod_rules.value,
            icon_src: create_mod_icon.src,
            editing_mod_mode,
            result_visible: !create_mod_result.hidden,
            assets: pending_assets,
        }))
    } catch {}
}

function restore_create_mod_session() {
    let raw = null
    try { raw = sessionStorage.getItem("cc_create_mod") } catch {}
    if (!raw) return
    try { sessionStorage.removeItem("cc_create_mod") } catch {}
    try {
        const s = JSON.parse(raw)
        if (!s) return
        title_screen.hidden = true
        mods_screen.hidden = true
        create_mod_screen.hidden = false
        create_mod_name.value = s.name || ""
        create_mod_id.value = s.id || ""
        create_mod_author.value = s.author || ""
        create_mod_version.value = s.version || "1.0.0"
        create_mod_rules.value = s.rules || ""
        editing_mod_mode = Boolean(s.editing_mod_mode)
        create_mod_id.readOnly = editing_mod_mode || Boolean(s.folder)
        if (s.icon_src) create_mod_icon.src = s.icon_src
        pending_assets = Array.isArray(s.assets) ? s.assets : []
        render_pending_assets()

        if (editing_mod_mode && !s.result_visible) {
            const match = installed_mods.find((m) => m.id === s.id || m.folder === s.id)
            set_mod_state_badge(Boolean(match && match.has_code), Boolean(match))
            cancel_create_mod_btn.hidden = false
            submit_create_mod_btn.textContent = "save template changes"
            submit_create_mod_btn.hidden = false
            create_mod_result.hidden = true
            return
        }

        if (s.folder) {
            const match = installed_mods.find((m) => m.folder === s.folder)
            if (match) {
                last_created_folder = s.folder
                create_mod_icon.src = match.icon_url || s.icon_src || "assets/default-mod.png"
                set_mod_state_badge(Boolean(match.has_code), true)
                cancel_create_mod_btn.hidden = true
                submit_create_mod_btn.hidden = true
                create_result_text.classList.add("mod-created-msg")
                create_result_text.textContent = match.has_code ? "Mod complete!" : "Mod created!"
                create_mod_result.hidden = false
                render_ide_buttons(s.folder)
                if (!match.has_code) start_mod_watcher(s.folder)
            }
        }
    } catch {}
}

function set_mod_state_badge(has_code, visible = true) {
    mod_state_badge.hidden = !visible
    saved_prompt_text = create_mod_rules.value
    test_created_mod_btn.hidden = !has_code
    if (has_code) {
        mod_state_badge.className = "mod-state-badge ready"
        mod_state_badge.textContent = "mod complete!"
    } else {
        mod_state_badge.className = "mod-state-badge template"
        mod_state_badge.textContent = "template - no mod code"
    }
}

function reset_create_form() {
    stop_mod_watcher()
    pending_icon_path = ""
    pending_icon_data_url = ""
    pending_assets = []
    last_created_folder = ""
    editing_mod_mode = false
    set_mod_state_badge(false, false)
    create_mod_icon.src = "assets/default-mod.png"
    create_mod_name.value = ""
    create_mod_id.value = ""
    create_mod_id.readOnly = false
    create_mod_author.value = (typeof my_profile !== "undefined" && my_profile.name) ? my_profile.name : ""
    create_mod_version.value = "1.0.0"
    create_mod_rules.value = ""
    create_result_text.classList.remove("mod-created-msg")
    create_mod_result.hidden = true
    cancel_create_mod_btn.hidden = true
    submit_create_mod_btn.textContent = "create mod template"
    submit_create_mod_btn.hidden = false
    render_pending_assets()
}

async function open_edit_mod(folder) {
    if (!window.pywebview || !window.pywebview.api || !window.pywebview.api.get_mod_template) return
    const tpl = await window.pywebview.api.get_mod_template(folder)
    if (!tpl) return
    reset_create_form()
    editing_mod_mode = true
    set_mod_state_badge(Boolean(tpl.has_code))
    create_mod_name.value = tpl.name
    create_mod_id.value = tpl.id
    create_mod_id.readOnly = true
    create_mod_author.value = tpl.author || ""
    create_mod_version.value = tpl.version || "1.0.0"
    create_mod_rules.value = tpl.rules || ""
    create_mod_icon.src = tpl.icon_url || "assets/default-mod.png"
    pending_assets = Array.isArray(tpl.assets) ? tpl.assets : []
    render_pending_assets()
    cancel_create_mod_btn.hidden = false
    submit_create_mod_btn.textContent = "save template changes"
    mods_screen.hidden = true
    create_mod_screen.hidden = false
}

// --------------------
// png asset editor
// --------------------

const draw_asset_btn = document.getElementById("draw-asset-btn")
const asset_editor_modal = document.getElementById("asset-editor-modal")
const asset_canvas = document.getElementById("asset-canvas")
const editor_ctx = asset_canvas.getContext("2d")
const editor_overlay = document.getElementById("editor-overlay")
const overlay_ctx = editor_overlay.getContext("2d")
const overlay_pad = 128
const editor_color = document.getElementById("editor-color")
const editor_current_swatch = document.getElementById("editor-current-swatch")
const editor_palette = document.getElementById("editor-palette")
const editor_color_row = document.querySelector(".editor-color-row")
const editor_size_row = document.querySelector(".editor-size-row")
const editor_size = document.getElementById("editor-size")
const editor_size_dot = document.getElementById("editor-size-dot")
const editor_size_label = document.getElementById("editor-size-label")
const editor_brush_btn = document.getElementById("editor-brush-btn")
const editor_erase_btn = document.getElementById("editor-erase-btn")
const editor_fill_btn = document.getElementById("editor-fill-btn")
const editor_select_btn = document.getElementById("editor-select-btn")
const editor_undo_btn = document.getElementById("editor-undo-btn")
const editor_clear_btn = document.getElementById("editor-clear-btn")
const editor_rmbg_btn = document.getElementById("editor-rmbg-btn")
const editor_desc = document.getElementById("editor-desc")
const editor_cancel_btn = document.getElementById("editor-cancel-btn")
const editor_save_btn = document.getElementById("editor-save-btn")

let editor_edit_index = null
let editor_drawing = false
let editor_erasing = false
let editor_tool = "brush"
let editor_undo_stack = []
let editor_last_pt = null

// selection state (move, resize, rotate)
let editor_base_canvas = null
let editor_sel = null
let editor_sel_mode = null
let editor_sel_handle = null
let editor_sel_start = null
let editor_sel_snap = null

function get_sel_handles(sel) {
    const hw = sel.w / 2
    const hh = sel.h / 2
    return [
        { name: "nw", x: -hw, y: -hh },
        { name: "n", x: 0, y: -hh },
        { name: "ne", x: hw, y: -hh },
        { name: "e", x: hw, y: 0 },
        { name: "se", x: hw, y: hh },
        { name: "s", x: 0, y: hh },
        { name: "sw", x: -hw, y: hh },
        { name: "w", x: -hw, y: 0 },
    ]
}

function ensure_base_canvas() {
    if (!editor_base_canvas) {
        editor_base_canvas = document.createElement("canvas")
        editor_base_canvas.width = asset_canvas.width
        editor_base_canvas.height = asset_canvas.height
    }
    return editor_base_canvas
}

function redraw_with_selection() {
    const base = ensure_base_canvas()
    editor_ctx.clearRect(0, 0, asset_canvas.width, asset_canvas.height)
    editor_ctx.drawImage(base, 0, 0)
    overlay_ctx.clearRect(0, 0, editor_overlay.width, editor_overlay.height)
    if (!editor_sel) return

    if (editor_sel_mode === "marquee") {
        overlay_ctx.save()
        overlay_ctx.translate(overlay_pad, overlay_pad)
        overlay_ctx.strokeStyle = "#111111"
        overlay_ctx.lineWidth = 1.5
        overlay_ctx.setLineDash([4, 3])
        overlay_ctx.strokeRect(editor_sel.x, editor_sel.y, editor_sel.w, editor_sel.h)
        overlay_ctx.restore()
        return
    }

    const cx = editor_sel.x + editor_sel.w / 2
    const cy = editor_sel.y + editor_sel.h / 2

    // draw the image clipped to the actual canvas
    if (editor_sel.img) {
        editor_ctx.save()
        editor_ctx.translate(cx, cy)
        editor_ctx.rotate(editor_sel.angle || 0)
        editor_ctx.drawImage(editor_sel.img, -editor_sel.w / 2, -editor_sel.h / 2, editor_sel.w, editor_sel.h)
        editor_ctx.restore()
    }

    // draw selection outline and handles on the larger overlay so they never clip
    overlay_ctx.save()
    overlay_ctx.translate(cx + overlay_pad, cy + overlay_pad)
    overlay_ctx.rotate(editor_sel.angle || 0)

    overlay_ctx.strokeStyle = "#ffffff"
    overlay_ctx.lineWidth = 3.5
    overlay_ctx.setLineDash([])
    overlay_ctx.strokeRect(-editor_sel.w / 2, -editor_sel.h / 2, editor_sel.w, editor_sel.h)

    overlay_ctx.strokeStyle = "#a3d96b"
    overlay_ctx.lineWidth = 2
    overlay_ctx.setLineDash([6, 4])
    overlay_ctx.strokeRect(-editor_sel.w / 2, -editor_sel.h / 2, editor_sel.w, editor_sel.h)
    overlay_ctx.setLineDash([])

    // 8 resize handles (4 corners + 4 edges)
    overlay_ctx.fillStyle = "#a3d96b"
    overlay_ctx.strokeStyle = "#161514"
    overlay_ctx.lineWidth = 2
    for (const h of get_sel_handles(editor_sel)) {
        overlay_ctx.fillRect(h.x - 5, h.y - 5, 10, 10)
        overlay_ctx.strokeRect(h.x - 5, h.y - 5, 10, 10)
    }

    // rotate handle (top-center)
    overlay_ctx.strokeStyle = "#a3d96b"
    overlay_ctx.lineWidth = 2.5
    overlay_ctx.beginPath()
    overlay_ctx.moveTo(0, -editor_sel.h / 2)
    overlay_ctx.lineTo(0, -editor_sel.h / 2 - 22)
    overlay_ctx.stroke()
    overlay_ctx.beginPath()
    overlay_ctx.arc(0, -editor_sel.h / 2 - 22, 7, 0, Math.PI * 2)
    overlay_ctx.fill()
    overlay_ctx.strokeStyle = "#161514"
    overlay_ctx.lineWidth = 2
    overlay_ctx.stroke()
    overlay_ctx.restore()
}

function commit_selection() {
    overlay_ctx.clearRect(0, 0, editor_overlay.width, editor_overlay.height)
    if (!editor_sel || editor_sel_mode === "marquee") {
        editor_sel = null
        editor_sel_mode = null
        return
    }
    const base = ensure_base_canvas()
    const bctx = base.getContext("2d")
    const cx = editor_sel.x + editor_sel.w / 2
    const cy = editor_sel.y + editor_sel.h / 2
    bctx.save()
    bctx.translate(cx, cy)
    bctx.rotate(editor_sel.angle || 0)
    if (editor_sel.img) {
        bctx.drawImage(editor_sel.img, -editor_sel.w / 2, -editor_sel.h / 2, editor_sel.w, editor_sel.h)
    }
    bctx.restore()
    editor_sel = null
    editor_sel_mode = null
    editor_ctx.clearRect(0, 0, asset_canvas.width, asset_canvas.height)
    editor_ctx.drawImage(base, 0, 0)
}

function pt_to_sel_local(pt, sel) {
    const cx = sel.x + sel.w / 2
    const cy = sel.y + sel.h / 2
    const dx = pt.x - cx
    const dy = pt.y - cy
    const cos = Math.cos(-(sel.angle || 0))
    const sin = Math.sin(-(sel.angle || 0))
    return { x: dx * cos - dy * sin, y: dx * sin + dy * cos }
}

function update_size_preview() {
    const sz = Number(editor_size.value) || 8
    const vis = Math.max(2, Math.min(24, sz * 0.68))
    editor_size_dot.style.width = `${vis}px`
    editor_size_dot.style.height = `${vis}px`
    editor_size_dot.style.background = editor_color.value
    editor_size_label.textContent = `${sz}px`
}

editor_size.addEventListener("input", update_size_preview)

function hex_to_rgba(hex) {
    const clean = hex.replace("#", "")
    const r = Number.parseInt(clean.slice(0, 2), 16) || 0
    const g = Number.parseInt(clean.slice(2, 4), 16) || 0
    const b = Number.parseInt(clean.slice(4, 6), 16) || 0
    return [r, g, b, 255]
}

function smart_flood_fill(sx, sy, fill_hex, tolerance = 24) {
    const w = asset_canvas.width
    const h = asset_canvas.height
    const ix = Math.floor(sx)
    const iy = Math.floor(sy)
    if (ix < 0 || ix >= w || iy < 0 || iy >= h) return

    const img_data = editor_ctx.getImageData(0, 0, w, h)
    const data = img_data.data
    const start_idx = (iy * w + ix) * 4
    const sr = data[start_idx]
    const sg = data[start_idx + 1]
    const sb = data[start_idx + 2]
    const sa = data[start_idx + 3]
    const [fr, fg, fb, fa] = hex_to_rgba(fill_hex)

    if (sa > 200 && Math.abs(sr - fr) <= 2 && Math.abs(sg - fg) <= 2 && Math.abs(sb - fb) <= 2) {
        return
    }

    const dist = (idx) => {
        if (sa < 20) return Math.abs(data[idx + 3] - sa) * 0.75
        const dr = data[idx] - sr
        const dg = data[idx + 1] - sg
        const db = data[idx + 2] - sb
        const da = data[idx + 3] - sa
        return Math.sqrt(dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11 + da * da * 0.35)
    }

    const visited = new Uint8Array(w * h)
    const filled = new Uint8Array(w * h)
    const stack = [iy * w + ix]
    visited[iy * w + ix] = 1
    const soft = tolerance * 1.25

    while (stack.length) {
        const pos = stack.pop()
        const idx = pos * 4
        const d = dist(idx)
        if (d > soft) continue

        // anti-aliased edge blending reaches cleanly through brush stroke edges
        const blend = d <= tolerance ? 1 : 1 - (d - tolerance) / (soft - tolerance)
        data[idx] = Math.round(data[idx] * (1 - blend) + fr * blend)
        data[idx + 1] = Math.round(data[idx + 1] * (1 - blend) + fg * blend)
        data[idx + 2] = Math.round(data[idx + 2] * (1 - blend) + fb * blend)
        data[idx + 3] = Math.round(Math.max(data[idx + 3], fa * blend))
        filled[pos] = 1

        const x = pos % w
        const y = (pos - x) / w
        if (x > 0 && !visited[pos - 1]) { visited[pos - 1] = 1; stack.push(pos - 1) }
        if (x < w - 1 && !visited[pos + 1]) { visited[pos + 1] = 1; stack.push(pos + 1) }
        if (y > 0 && !visited[pos - w]) { visited[pos - w] = 1; stack.push(pos - w) }
        if (y < h - 1 && !visited[pos + w]) { visited[pos + w] = 1; stack.push(pos + w) }
    }

    // 1px fringe pass closes tiny seam gaps against anti-aliased brush edges
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const pos = y * w + x
            if (filled[pos]) continue
            const touches_fill =
                (x > 0 && filled[pos - 1]) ||
                (x < w - 1 && filled[pos + 1]) ||
                (y > 0 && filled[pos - w]) ||
                (y < h - 1 && filled[pos + w])
            if (!touches_fill) continue
            const idx = pos * 4
            if (data[idx + 3] < 245) {
                const a = Math.max(data[idx + 3], 180)
                data[idx] = Math.round((data[idx] + fr * 2) / 3)
                data[idx + 1] = Math.round((data[idx + 1] + fg * 2) / 3)
                data[idx + 2] = Math.round((data[idx + 2] + fb * 2) / 3)
                data[idx + 3] = a
            }
        }
    }

    editor_ctx.putImageData(img_data, 0, 0)
}

function select_whole_canvas() {
    const w = asset_canvas.width
    const h = asset_canvas.height
    const data = editor_ctx.getImageData(0, 0, w, h).data

    let min_x = w
    let min_y = h
    let max_x = -1
    let max_y = -1
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (data[(y * w + x) * 4 + 3] > 8) {
                if (x < min_x) min_x = x
                if (x > max_x) max_x = x
                if (y < min_y) min_y = y
                if (y > max_y) max_y = y
            }
        }
    }

    if (max_x < min_x || max_y < min_y) {
        return
    }

    const bw = max_x - min_x + 1
    const bh = max_y - min_y + 1
    const base = ensure_base_canvas()
    const bctx = base.getContext("2d")
    const lift = document.createElement("canvas")
    lift.width = bw
    lift.height = bh
    lift.getContext("2d").drawImage(asset_canvas, min_x, min_y, bw, bh, 0, 0, bw, bh)

    if (editor_undo_stack.length >= 25) editor_undo_stack.shift()
    editor_undo_stack.push(asset_canvas.toDataURL("image/png"))
    bctx.clearRect(0, 0, base.width, base.height)
    bctx.drawImage(asset_canvas, 0, 0)
    bctx.clearRect(min_x, min_y, bw, bh)

    editor_sel = {
        x: min_x,
        y: min_y,
        w: bw,
        h: bh,
        angle: 0,
        img: lift,
    }
    editor_sel_mode = "ready"
    redraw_with_selection()
}

function set_editor_tool(tool) {
    if (editor_sel && tool !== "select") {
        commit_selection()
    }
    editor_tool = tool
    editor_erasing = tool === "erase"
    editor_brush_btn.classList.toggle("tool-active", tool === "brush")
    editor_erase_btn.classList.toggle("tool-active", tool === "erase")
    editor_fill_btn.classList.toggle("tool-active", tool === "fill")
    editor_select_btn.classList.toggle("tool-active", tool === "select")
    if (editor_size_row) {
        editor_size_row.classList.toggle("is-collapsed", tool !== "brush" && tool !== "erase")
    }
    if (editor_color_row) {
        editor_color_row.classList.toggle("is-collapsed", tool !== "brush" && tool !== "fill")
    }
    if (tool === "select" && !editor_sel) {
        select_whole_canvas()
    }
}

function push_editor_undo() {
    commit_selection()
    if (editor_undo_stack.length >= 25) editor_undo_stack.shift()
    editor_undo_stack.push(asset_canvas.toDataURL("image/png"))
}

function load_data_url_to_canvas(src) {
    return new Promise((resolve) => {
        const img = new Image()
        img.onload = () => {
            editor_ctx.clearRect(0, 0, asset_canvas.width, asset_canvas.height)
            // fit image inside square preserving aspect ratio
            const scale = Math.min(asset_canvas.width / img.width, asset_canvas.height / img.height)
            const dw = img.width * scale
            const dh = img.height * scale
            const dx = (asset_canvas.width - dw) / 2
            const dy = (asset_canvas.height - dh) / 2
            editor_ctx.drawImage(img, dx, dy, dw, dh)
            resolve()
        }
        img.onerror = resolve
        img.src = src
    })
}

async function open_asset_editor(edit_index = null) {
    editor_edit_index = edit_index
    editor_erasing = false
    editor_brush_btn.classList.add("tool-active")
    editor_erase_btn.classList.remove("tool-active")
    editor_rmbg_btn.title = "remove background"
    editor_undo_stack = []
    editor_ctx.clearRect(0, 0, asset_canvas.width, asset_canvas.height)

    if (typeof edit_index === "number" && pending_assets[edit_index]) {
        const item = pending_assets[edit_index]
        editor_desc.value = item.description || ""
        const src = item.data_url || (item.path ? `file:///${item.path.replace(/\\/g, "/")}` : "")
        if (src) await load_data_url_to_canvas(src)
    } else {
        editor_desc.value = ""
    }

    asset_editor_modal.hidden = false
}

function get_canvas_pt(e) {
    const rect = asset_canvas.getBoundingClientRect()
    return {
        x: ((e.clientX - rect.left) / rect.width) * asset_canvas.width,
        y: ((e.clientY - rect.top) / rect.height) * asset_canvas.height,
    }
}

window.addEventListener("pointerdown", (e) => {
    if (asset_editor_modal.hidden || editor_tool !== "select" || !editor_sel || editor_sel_mode === "marquee") return
    const pt = get_canvas_pt(e)
    const loc = pt_to_sel_local(pt, editor_sel)
    if (Math.hypot(loc.x, loc.y - (-editor_sel.h / 2 - 22)) <= 12) {
        e.preventDefault()
        editor_sel_mode = "rotate"
        editor_sel_handle = null
        editor_sel_start = pt
        editor_sel_snap = { ...editor_sel }
        return
    }
    for (const h of get_sel_handles(editor_sel)) {
        if (Math.hypot(loc.x - h.x, loc.y - h.y) <= 10) {
            e.preventDefault()
            editor_sel_mode = "resize"
            editor_sel_handle = h.name
            editor_sel_start = pt
            editor_sel_snap = { ...editor_sel }
            return
        }
    }
})

asset_canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return
    const pt = get_canvas_pt(e)

    if (editor_tool === "fill") {
        push_editor_undo()
        smart_flood_fill(pt.x, pt.y, editor_color.value)
        return
    }

    if (editor_tool === "select") {
        if (editor_sel && editor_sel_mode !== "marquee") {
            const loc = pt_to_sel_local(pt, editor_sel)
            // rotate handle
            if (Math.hypot(loc.x, loc.y - (-editor_sel.h / 2 - 22)) <= 12) {
                editor_sel_mode = "rotate"
                editor_sel_handle = null
                editor_sel_start = pt
                editor_sel_snap = { ...editor_sel }
                return
            }
            // 8 resize handles
            for (const h of get_sel_handles(editor_sel)) {
                if (Math.hypot(loc.x - h.x, loc.y - h.y) <= 10) {
                    editor_sel_mode = "resize"
                    editor_sel_handle = h.name
                    editor_sel_start = pt
                    editor_sel_snap = { ...editor_sel }
                    return
                }
            }
            // move inside
            if (Math.abs(loc.x) <= editor_sel.w / 2 && Math.abs(loc.y) <= editor_sel.h / 2) {
                editor_sel_mode = "move"
                editor_sel_handle = null
                editor_sel_start = pt
                editor_sel_snap = { ...editor_sel }
                return
            }
            commit_selection()
        }

        // start marquee selection
        const base = ensure_base_canvas()
        base.getContext("2d").clearRect(0, 0, base.width, base.height)
        base.getContext("2d").drawImage(asset_canvas, 0, 0)
        editor_sel = { x: pt.x, y: pt.y, w: 0, h: 0, angle: 0, img: null }
        editor_sel_mode = "marquee"
        editor_sel_start = pt
        return
    }

    push_editor_undo()
    editor_drawing = true
    editor_last_pt = pt
    editor_ctx.save()
    editor_ctx.globalCompositeOperation = editor_erasing ? "destination-out" : "source-over"
    editor_ctx.fillStyle = editor_color.value
    editor_ctx.beginPath()
    editor_ctx.arc(editor_last_pt.x, editor_last_pt.y, Number(editor_size.value) / 2, 0, Math.PI * 2)
    editor_ctx.fill()
    editor_ctx.restore()
})

window.addEventListener("pointermove", (e) => {
    if (asset_editor_modal.hidden) return
    const pt = get_canvas_pt(e)
    if (editor_tool === "select" && editor_sel && editor_sel_mode && editor_sel_mode !== "ready") {
        if (editor_sel_mode === "marquee") {
            editor_sel.x = Math.min(editor_sel_start.x, pt.x)
            editor_sel.y = Math.min(editor_sel_start.y, pt.y)
            editor_sel.w = Math.abs(pt.x - editor_sel_start.x)
            editor_sel.h = Math.abs(pt.y - editor_sel_start.y)
        } else if (editor_sel_mode === "move") {
            let dx = pt.x - editor_sel_start.x
            let dy = pt.y - editor_sel_start.y
            if (e.shiftKey) {
                if (Math.abs(dx) >= Math.abs(dy)) dy = 0
                else dx = 0
            }
            editor_sel.x = editor_sel_snap.x + dx
            editor_sel.y = editor_sel_snap.y + dy
        } else if (editor_sel_mode === "resize") {
            const dx = pt.x - editor_sel_start.x
            const dy = pt.y - editor_sel_start.y
            const h = editor_sel_handle || "se"
            let nx = editor_sel_snap.x
            let ny = editor_sel_snap.y
            let nw = editor_sel_snap.w
            let nh = editor_sel_snap.h

            if (h.includes("e")) nw = Math.max(8, editor_sel_snap.w + dx)
            if (h.includes("s")) nh = Math.max(8, editor_sel_snap.h + dy)
            if (h.includes("w")) {
                nw = Math.max(8, editor_sel_snap.w - dx)
                nx = editor_sel_snap.x + (editor_sel_snap.w - nw)
            }
            if (h.includes("n")) {
                nh = Math.max(8, editor_sel_snap.h - dy)
                ny = editor_sel_snap.y + (editor_sel_snap.h - nh)
            }

            if (e.shiftKey && h.length === 2 && editor_sel_snap.w > 0 && editor_sel_snap.h > 0) {
                const ratio = editor_sel_snap.w / editor_sel_snap.h
                if (Math.abs(dx) >= Math.abs(dy)) {
                    const prev_h = nh
                    nh = Math.max(8, nw / ratio)
                    if (h.includes("n")) ny += prev_h - nh
                } else {
                    const prev_w = nw
                    nw = Math.max(8, nh * ratio)
                    if (h.includes("w")) nx += prev_w - nw
                }
            }

            editor_sel.x = nx
            editor_sel.y = ny
            editor_sel.w = nw
            editor_sel.h = nh
        } else if (editor_sel_mode === "rotate") {
            const cx = editor_sel_snap.x + editor_sel_snap.w / 2
            const cy = editor_sel_snap.y + editor_sel_snap.h / 2
            let angle = Math.atan2(pt.y - cy, pt.x - cx) + Math.PI / 2
            if (e.shiftKey) {
                const step = Math.PI / 12
                angle = Math.round(angle / step) * step
            }
            editor_sel.angle = angle
        }
        redraw_with_selection()
        return
    }

    if (!editor_drawing || !editor_last_pt) return
    editor_ctx.save()
    editor_ctx.globalCompositeOperation = editor_erasing ? "destination-out" : "source-over"
    editor_ctx.strokeStyle = editor_color.value
    editor_ctx.lineWidth = Number(editor_size.value)
    editor_ctx.lineCap = "round"
    editor_ctx.lineJoin = "round"
    editor_ctx.beginPath()
    editor_ctx.moveTo(editor_last_pt.x, editor_last_pt.y)
    editor_ctx.lineTo(pt.x, pt.y)
    editor_ctx.stroke()
    editor_ctx.restore()
    editor_last_pt = pt
})

window.addEventListener("pointerup", () => {
    if (editor_sel && editor_sel_mode === "marquee") {
        if (editor_sel.w < 4 || editor_sel.h < 4) {
            editor_sel = null
            editor_sel_mode = null
            return
        }
        // lift marquee region into floating canvas
        const base = ensure_base_canvas()
        if (editor_undo_stack.length >= 25) editor_undo_stack.shift()
        editor_undo_stack.push(base.toDataURL("image/png"))
        const lift = document.createElement("canvas")
        lift.width = Math.max(1, Math.round(editor_sel.w))
        lift.height = Math.max(1, Math.round(editor_sel.h))
        lift.getContext("2d").drawImage(
            base,
            editor_sel.x, editor_sel.y, editor_sel.w, editor_sel.h,
            0, 0, lift.width, lift.height
        )
        base.getContext("2d").clearRect(editor_sel.x, editor_sel.y, editor_sel.w, editor_sel.h)
        editor_sel.img = lift
        editor_sel_mode = "ready"
        redraw_with_selection()
        return
    }
    if (editor_sel_mode === "move" || editor_sel_mode === "resize" || editor_sel_mode === "rotate") {
        editor_sel_mode = "ready"
        return
    }
    editor_drawing = false
    editor_last_pt = null
})

const palette_colors = [
    "#f0eeeb", "#c7c4be", "#8c8982", "#4a4844", "#161514",
    "#eb6150", "#c93b2b", "#ffaa00", "#f6f669", "#81b64c",
    "#4b7a32", "#4ecdc4", "#52b0dc", "#2c6ea8", "#9b72cf",
    "#6b439e", "#f08fb5", "#d9b98c", "#8c5a32", "#4a2e19",
]

function set_editor_color(hex) {
    editor_color.value = hex
    editor_current_swatch.style.background = hex
    update_size_preview()
    if (editor_tool === "erase" || editor_tool === "select") {
        set_editor_tool("brush")
    }
    for (const s of editor_palette.querySelectorAll(".swatch-btn")) {
        s.classList.toggle("selected", s.dataset.color === hex)
    }
}

for (const hex of palette_colors) {
    const sw = document.createElement("button")
    sw.type = "button"
    sw.className = `swatch-btn${hex === editor_color.value ? " selected" : ""}`
    sw.style.background = hex
    sw.dataset.color = hex
    sw.title = hex
    sw.addEventListener("click", () => set_editor_color(hex))
    editor_palette.appendChild(sw)
}

editor_color.addEventListener("input", () => set_editor_color(editor_color.value))
editor_brush_btn.addEventListener("click", () => set_editor_tool("brush"))
editor_erase_btn.addEventListener("click", () => set_editor_tool("erase"))
editor_fill_btn.addEventListener("click", () => set_editor_tool("fill"))
editor_select_btn.addEventListener("click", () => set_editor_tool("select"))
update_size_preview()

editor_undo_btn.addEventListener("click", async () => {
    editor_sel = null
    editor_sel_mode = null
    const prev = editor_undo_stack.pop()
    if (!prev) return
    await load_data_url_to_canvas(prev)
})

window.addEventListener("paste", async (e) => {
    if (asset_editor_modal.hidden) return
    const items = Array.from((e.clipboardData && e.clipboardData.items) || [])
    const img_item = items.find((it) => it.type && it.type.startsWith("image/"))
    if (!img_item) return
    const file = img_item.getAsFile()
    if (!file) return
    e.preventDefault()

    try {
        const data_url = await read_file_data_url(file)
        const img = await new Promise((resolve, reject) => {
            const i = new Image()
            i.onload = () => resolve(i)
            i.onerror = reject
            i.src = data_url
        })

        commit_selection()
        const base = ensure_base_canvas()
        if (editor_undo_stack.length >= 25) editor_undo_stack.shift()
        editor_undo_stack.push(asset_canvas.toDataURL("image/png"))
        base.getContext("2d").clearRect(0, 0, base.width, base.height)
        base.getContext("2d").drawImage(asset_canvas, 0, 0)

        const scale = Math.min(1, asset_canvas.width / img.width, asset_canvas.height / img.height)
        const dw = Math.max(8, Math.round(img.width * scale))
        const dh = Math.max(8, Math.round(img.height * scale))
        const lift = document.createElement("canvas")
        lift.width = dw
        lift.height = dh
        lift.getContext("2d").drawImage(img, 0, 0, dw, dh)

        editor_sel = {
            x: (asset_canvas.width - dw) / 2,
            y: (asset_canvas.height - dh) / 2,
            w: dw,
            h: dh,
            angle: 0,
            img: lift,
        }
        editor_sel_mode = "ready"
        set_editor_tool("select")
        redraw_with_selection()
    } catch (err) {
        console.error("paste image failed", err)
    }
})

window.addEventListener("keydown", (e) => {
    if (asset_editor_modal.hidden) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault()
        editor_undo_btn.click()
    } else if (e.key === "Enter" && editor_sel && document.activeElement !== editor_desc) {
        commit_selection()
    } else if ((e.key === "Delete" || e.key === "Backspace") && editor_sel && document.activeElement !== editor_desc) {
        editor_sel = null
        editor_sel_mode = null
        redraw_with_selection()
    }
})

editor_clear_btn.addEventListener("click", () => {
    push_editor_undo()
    editor_ctx.clearRect(0, 0, asset_canvas.width, asset_canvas.height)
})

editor_rmbg_btn.addEventListener("click", async () => {
    if (!window.pywebview || !window.pywebview.api.remove_image_bg) return
    editor_rmbg_btn.disabled = true
    const orig_html = editor_rmbg_btn.innerHTML
    editor_rmbg_btn.textContent = "removing..."
    const slow_timer = setTimeout(() => {
        editor_rmbg_btn.textContent = "downloading model..."
    }, 1500)

    if (editor_sel && editor_sel.img && editor_sel_mode !== "marquee") {
        const sel_data_url = editor_sel.img.toDataURL("image/png")
        const res = await window.pywebview.api.remove_image_bg({ data_url: sel_data_url })
        clearTimeout(slow_timer)
        if (res && res.ok && res.data_url) {
            const img = await new Promise((resolve, reject) => {
                const i = new Image()
                i.onload = () => resolve(i)
                i.onerror = reject
                i.src = res.data_url
            })
            const next_lift = document.createElement("canvas")
            next_lift.width = img.width
            next_lift.height = img.height
            next_lift.getContext("2d").drawImage(img, 0, 0)
            editor_sel.img = next_lift
            redraw_with_selection()
        }
        editor_rmbg_btn.innerHTML = orig_html
        editor_rmbg_btn.disabled = false
        return
    }

    push_editor_undo()
    const data_url = asset_canvas.toDataURL("image/png")
    const res = await window.pywebview.api.remove_image_bg({ data_url })
    clearTimeout(slow_timer)
    if (res && res.ok && res.data_url) {
        await load_data_url_to_canvas(res.data_url)
    }
    editor_rmbg_btn.innerHTML = orig_html
    editor_rmbg_btn.disabled = false
})

async function open_asset_editor_for_new(item) {
    editor_edit_index = null
    editor_erasing = false
    editor_brush_btn.classList.add("tool-active")
    editor_erase_btn.classList.remove("tool-active")
    editor_undo_stack = []
    editor_desc.value = item.description || ""
    editor_ctx.clearRect(0, 0, asset_canvas.width, asset_canvas.height)
    const src = item.data_url || item.preview_url || (item.path ? `file:///${item.path.replace(/\\/g, "/")}` : "")
    if (src) await load_data_url_to_canvas(src)
    asset_editor_modal.hidden = false
    editor_desc.focus()
}

editor_cancel_btn.addEventListener("click", () => {
    asset_editor_modal.hidden = true
    if (current_naming_asset) {
        process_next_asset_in_queue()
    }
})

editor_save_btn.addEventListener("click", () => {
    const desc = editor_desc.value.trim()
    if (!desc) {
        editor_desc.style.borderColor = "#eb6150"
        editor_desc.placeholder = "description is required"
        editor_desc.focus()
        setTimeout(() => { editor_desc.style.borderColor = "" }, 1200)
        return
    }
    commit_selection()
    const data_url = asset_canvas.toDataURL("image/png")
    if (typeof editor_edit_index === "number" && pending_assets[editor_edit_index]) {
        const target = pending_assets[editor_edit_index]
        const { base } = split_name_ext(target.filename)
        target.filename = `${base}.png`
        target.data_url = data_url
        target.path = ""
        target.description = desc
    } else {
        pending_assets.push({
            filename: make_auto_filename(".png"),
            description: desc,
            data_url,
            path: "",
        })
    }
    asset_editor_modal.hidden = true
    render_pending_assets()
    if (current_naming_asset) {
        process_next_asset_in_queue()
    }
})

draw_asset_btn.addEventListener("click", () => open_asset_editor(null))

create_mod_btn.addEventListener("click", () => {
    reset_create_form()
    mods_screen.hidden = true
    create_mod_screen.hidden = false
})

cancel_create_mod_btn.addEventListener("click", () => {
    create_mod_screen.hidden = true
    mods_screen.hidden = false
})

create_back_btn.addEventListener("click", async () => {
    stop_mod_watcher()
    create_mod_screen.hidden = true
    mods_screen.hidden = false
    if (window.pywebview && window.pywebview.api && window.pywebview.api.list_mods) {
        try {
            installed_mods = await window.pywebview.api.list_mods()
            render_mods_list()
        } catch {}
    }
})

test_created_mod_btn.addEventListener("click", () => {
    const id = create_mod_id.value || last_created_folder
    if (!id) return
    stop_mod_watcher()
    try { sessionStorage.setItem("cc_test_mod", id) } catch {}
    window.location.reload()
})

create_mod_rules.addEventListener("input", () => {
    if (create_mod_rules.value !== saved_prompt_text) {
        test_created_mod_btn.hidden = true
    } else if (mod_state_badge.classList.contains("ready")) {
        test_created_mod_btn.hidden = false
    }
})

create_mod_name.addEventListener("input", () => {
    if (!editing_mod_mode) {
        create_mod_id.value = slugify_mod_id(create_mod_name.value)
    }
})

pick_mod_icon_btn.addEventListener("click", async () => {
    if (!window.pywebview || !window.pywebview.api || !window.pywebview.api.pick_mod_icon) return
    const res = await window.pywebview.api.pick_mod_icon()
    if (res && res.path) {
        pending_icon_path = res.path
        pending_icon_data_url = ""
        create_mod_icon.src = res.preview_url
    }
})

pick_mod_assets_btn.addEventListener("click", async () => {
    if (!window.pywebview || !window.pywebview.api || !window.pywebview.api.pick_mod_assets) return
    const picked = await window.pywebview.api.pick_mod_assets()
    if (Array.isArray(picked) && picked.length) {
        for (const item of picked) {
            asset_queue.push({
                filename: item.filename,
                path: item.path,
                preview_url: `file:///${item.path.replace(/\\/g, "/")}`,
                data_url: "",
            })
        }
        if (!current_naming_asset) {
            process_next_asset_in_queue()
        }
    }
})

const ide_icons = {
    antigravity: `<svg class="btn-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 3 21 19 12 15 3 19 12 3"/></svg>`,
    cursor: `<svg class="btn-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3l14 9-7 2-3 7-4-18z"/></svg>`,
    folder: `<svg class="btn-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg>`,
}

async function render_ide_buttons(folder) {
    open_ide_row.innerHTML = ""
    let ides = []
    if (window.pywebview && window.pywebview.api && window.pywebview.api.detect_ides) {
        try { ides = await window.pywebview.api.detect_ides() } catch {}
    }
    if (!ides.length) {
        const btn = document.createElement("button")
        btn.type = "button"
        btn.className = "btn btn-icon-row full-w"
        btn.innerHTML = `${ide_icons.folder}<span>open folder</span>`
        btn.addEventListener("click", () => {
            window.pywebview.api.open_mod_folder(folder)
        })
        open_ide_row.appendChild(btn)
        return
    }
    for (const ide of ides) {
        const btn = document.createElement("button")
        btn.type = "button"
        btn.className = "btn btn-icon-row full-w"
        const icon = ide_icons[ide.id] || ide_icons.folder
        btn.innerHTML = `${icon}<span>open in ${ide.name}</span>`
        btn.addEventListener("click", () => {
            window.pywebview.api.open_mod_in_ide(folder, ide.id)
        })
        open_ide_row.appendChild(btn)
    }
}

submit_create_mod_btn.addEventListener("click", async () => {
    if (!window.pywebview || !window.pywebview.api || !window.pywebview.api.create_mod) return
    const res = await window.pywebview.api.create_mod({
        name: create_mod_name.value,
        id: create_mod_id.value,
        author: editing_mod_mode ? create_mod_author.value : ((typeof my_profile !== "undefined" && my_profile.name) || ""),
        author_avatar: (!editing_mod_mode && typeof my_profile !== "undefined" && my_profile.avatar) ? my_profile.avatar : "",
        version: editing_mod_mode ? bump_patch_version(create_mod_version.value) : create_mod_version.value,
        rules: create_mod_rules.value,
        icon_path: pending_icon_path,
        icon_data_url: pending_icon_data_url,
        assets: pending_assets,
        is_edit: editing_mod_mode,
    })
    if (!res || !res.ok) {
        submit_create_mod_btn.textContent = (res && res.error) || "failed"
        setTimeout(() => { submit_create_mod_btn.textContent = editing_mod_mode ? "save template changes" : "create mod template" }, 1400)
        return
    }
    last_created_folder = res.folder
    if (!editing_mod_mode) {
        set_mod_state_badge(false, true)
    }
    start_mod_watcher(res.folder)
    if (!enabled_mod_ids.includes(res.id)) {
        enabled_mod_ids.push(res.id)
        save_enabled_mods()
    }
    create_result_text.textContent = editing_mod_mode
        ? `updated mods/${res.folder} AGENTS.md (v${create_mod_version.value})`
        : `created mods/${res.folder} with AGENTS.md`
    create_steps_el.innerHTML = editing_mod_mode
        ? `<li>click an IDE above to reopen your mod folder</li><li>ask the AI agent to update the mod (it sees the update notice in <code>AGENTS.md</code>)</li>`
        : `<li>click an IDE above to open your mod folder</li><li>ask the AI agent to build the mod (it reads <code>AGENTS.md</code>)</li>`
    cancel_create_mod_btn.hidden = true
    submit_create_mod_btn.hidden = true
    create_mod_result.hidden = false
    render_ide_buttons(res.folder)
})

// --------------------
// active mods menu modal
// --------------------

const active_mods_btn = document.getElementById("active-mods-btn")
const active_mods_btn_text = document.getElementById("active-mods-btn-text")
const active_mods_modal = document.getElementById("active-mods-modal")
const active_mods_list = document.getElementById("active-mods-list")
const active_mods_close_btn = document.getElementById("active-mods-close-btn")

function get_active_game_mods() {
    return get_effective_mods()
}

function update_active_mods_btn() {
    if (!active_mods_btn_text) return
    const count = get_active_game_mods().length
    active_mods_btn_text.textContent = `mods (${count})`
}

function open_active_mods_modal() {
    if (!active_mods_modal || !active_mods_list) return
    const list = get_active_game_mods()
    update_active_mods_btn()
    active_mods_list.innerHTML = ""
    if (!list.length) {
        const empty = document.createElement("div")
        empty.className = "mod-sync-item muted"
        empty.textContent = "no active mods"
        active_mods_list.appendChild(empty)
    } else {
        for (const m of list) {
            const row = document.createElement("div")
            row.className = "mod-sync-item"
            row.style.display = "flex"
            row.style.alignItems = "center"
            row.style.justifyContent = "space-between"
            row.style.gap = "8px"

            const label = document.createElement("span")
            label.textContent = `${m.name || m.id} v${m.version || "1.0.0"}${m.is_temp ? " (temp)" : ""}`
            row.appendChild(label)

            if (m.is_temp && window.pywebview && window.pywebview.api && window.pywebview.api.keep_temp_mod) {
                const dl_btn = document.createElement("button")
                dl_btn.type = "button"
                dl_btn.className = "btn mod-btn"
                dl_btn.textContent = "download"
                dl_btn.addEventListener("click", async () => {
                    dl_btn.disabled = true
                    dl_btn.textContent = "saving..."
                    const res = await window.pywebview.api.keep_temp_mod(m.folder || m.id)
                    if (res && res.ok) {
                        dl_btn.textContent = "saved"
                    } else {
                        dl_btn.disabled = false
                        dl_btn.textContent = "failed"
                    }
                })
                row.appendChild(dl_btn)
            }
            active_mods_list.appendChild(row)
        }
    }
    if (typeof menu_modal !== "undefined" && menu_modal) menu_modal.hidden = true
    active_mods_modal.hidden = false
}

if (active_mods_btn) {
    active_mods_btn.addEventListener("click", open_active_mods_modal)
}
if (active_mods_close_btn && active_mods_modal) {
    active_mods_close_btn.addEventListener("click", () => {
        active_mods_modal.hidden = true
        if (typeof menu_modal !== "undefined" && menu_modal) menu_modal.hidden = false
    })
}
update_active_mods_btn()

if (typeof menu_btn !== "undefined" && menu_btn) {
    menu_btn.addEventListener("click", update_active_mods_btn)
}

// --------------------
// mod dev helpers (reload toast, copy prompt, error overlay)
// --------------------

const copy_ai_prompt_btn = document.getElementById("copy-ai-prompt-btn")
if (copy_ai_prompt_btn) {
    copy_ai_prompt_btn.addEventListener("click", async () => {
        const mod_id = (create_mod_id && create_mod_id.value) || last_created_folder || "<mod_id>"
        const has_code = mod_state_badge && mod_state_badge.classList.contains("ready")
        const msg = has_code
            ? "update this mod"
            : "build this mod"
        try {
            await navigator.clipboard.writeText(msg)
            const span = copy_ai_prompt_btn.querySelector("span")
            if (span) {
                const orig = span.textContent
                span.textContent = "copied!"
                setTimeout(() => { span.textContent = orig }, 1500)
            }
        } catch {}
    })
}

const mod_reload_toast = document.getElementById("mod-reload-toast")
const mod_reload_toast_btn = document.getElementById("mod-reload-toast-btn")
let test_watch_last_mtime = 0

if (mod_reload_toast_btn) {
    mod_reload_toast_btn.addEventListener("click", () => {
        const id = testing_mod_folder || ""
        if (id) {
            try { sessionStorage.setItem("cc_test_mod", id) } catch {}
        }
        window.location.reload()
    })
}

setInterval(async () => {
    if (!testing_mod_folder || !mod_reload_toast) return
    if (!window.pywebview || !window.pywebview.api || !window.pywebview.api.get_mod_status) return
    try {
        const st = await window.pywebview.api.get_mod_status(testing_mod_folder)
        const mt = Number(st && st.mtime) || 0
        if (!mt) return
        if (test_watch_last_mtime === 0) {
            test_watch_last_mtime = mt
        } else if (mt > test_watch_last_mtime) {
            test_watch_last_mtime = mt
            mod_reload_toast.hidden = false
        }
    } catch {}
}, 2000)

const mod_error_toast = document.getElementById("mod-error-toast")
const mod_error_toast_text = document.getElementById("mod-error-toast-text")
const mod_error_copy_btn = document.getElementById("mod-error-copy-btn")
const mod_error_close_btn = document.getElementById("mod-error-close-btn")
let last_mod_error = ""

function show_mod_error_toast(msg) {
    if (!testing_mod_folder || !mod_error_toast || !mod_error_toast_text) return
    last_mod_error = String(msg || "unknown error")
    mod_error_toast_text.textContent = last_mod_error
    mod_error_toast.hidden = false
}

window.addEventListener("error", (e) => {
    if (!testing_mod_folder) return
    show_mod_error_toast(`${e.message} (${e.filename}:${e.lineno}:${e.colno})`)
})

window.addEventListener("unhandledrejection", (e) => {
    if (!testing_mod_folder) return
    show_mod_error_toast(String(e.reason))
})

if (mod_error_copy_btn) {
    mod_error_copy_btn.addEventListener("click", async () => {
        if (!last_mod_error) return
        try {
            await navigator.clipboard.writeText(last_mod_error)
            mod_error_copy_btn.textContent = "copied!"
            setTimeout(() => { mod_error_copy_btn.textContent = "copy error" }, 1500)
        } catch {}
    })
}

if (mod_error_close_btn && mod_error_toast) {
    mod_error_close_btn.addEventListener("click", () => {
        mod_error_toast.hidden = true
    })
}

// --------------------
// canvas zoom and pan (ctrl+scroll and m3 drag)
// --------------------

const editor_canvas_stage = document.getElementById("editor-canvas-stage")
const editor_canvas_wrap = document.querySelector(".editor-canvas-wrap")
const editor_reset_view_btn = document.getElementById("editor-reset-view-btn")
let editor_zoom = 1
let editor_pan_x = 0
let editor_pan_y = 0
let editor_panning = false
let editor_pan_start = null

function apply_editor_view() {
    if (!editor_canvas_stage) return
    const tf = `translate(${editor_pan_x}px, ${editor_pan_y}px) scale(${editor_zoom})`
    editor_canvas_stage.style.transform = tf
    asset_canvas.style.imageRendering = editor_zoom > 1 ? "pixelated" : "auto"
    const ov = document.getElementById("editor-overlay")
    if (ov) {
        ov.style.transformOrigin = "center center"
        ov.style.transform = tf
    }
    if (editor_reset_view_btn) {
        const off = Math.abs(editor_zoom - 1) > 0.001 || Math.abs(editor_pan_x) > 0.5 || Math.abs(editor_pan_y) > 0.5
        editor_reset_view_btn.classList.toggle("visible", off)
    }
}

function reset_editor_view() {
    editor_zoom = 1
    editor_pan_x = 0
    editor_pan_y = 0
    apply_editor_view()
}

if (editor_reset_view_btn) {
    editor_reset_view_btn.addEventListener("click", reset_editor_view)
}

if (editor_canvas_wrap) {
    editor_canvas_wrap.addEventListener("wheel", (e) => {
        if (!e.ctrlKey) return
        e.preventDefault()
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15
        editor_zoom = Math.max(0.5, Math.min(8, editor_zoom * factor))
        apply_editor_view()
    }, { passive: false })

    editor_canvas_wrap.addEventListener("contextmenu", (e) => {
        e.preventDefault()
    })

    editor_canvas_wrap.addEventListener("mousedown", (e) => {
        if (e.button !== 1 && e.button !== 2) return
        e.preventDefault()
        editor_panning = true
        editor_pan_start = { x: e.clientX, y: e.clientY, px: editor_pan_x, py: editor_pan_y }
    })

    editor_canvas_wrap.addEventListener("dblclick", (e) => {
        if (e.button !== 1) return
        reset_editor_view()
    })
}

window.addEventListener("mousemove", (e) => {
    if (!editor_panning || !editor_pan_start) return
    editor_pan_x = editor_pan_start.px + (e.clientX - editor_pan_start.x)
    editor_pan_y = editor_pan_start.py + (e.clientY - editor_pan_start.y)
    apply_editor_view()
})

window.addEventListener("mouseup", (e) => {
    if (e.button === 1 || e.button === 2) {
        editor_panning = false
        editor_pan_start = null
    }
})

if (editor_canvas_wrap) {
    editor_canvas_wrap.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || asset_editor_modal.hidden || editor_tool !== "select") return
        if (e.target === asset_canvas) return
        const pt = get_canvas_pt(e)
        if (editor_sel && editor_sel_mode !== "marquee") {
            commit_selection()
        }
        editor_sel = { x: pt.x, y: pt.y, w: 0, h: 0 }
        editor_sel_mode = "marquee"
        editor_sel_drag = { start_x: pt.x, start_y: pt.y }
        redraw_with_selection()
    })
}

if (typeof create_mod_icon !== "undefined" && create_mod_icon) {
    create_mod_icon.addEventListener("dragover", (e) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = "copy"
    })
    create_mod_icon.addEventListener("drop", (e) => {
        e.preventDefault()
        const idx_str = e.dataTransfer.getData("text/plain")
        const idx = Number(idx_str)
        if (!Number.isInteger(idx) || !pending_assets[idx]) return
        const item = pending_assets[idx]
        if (item.path) {
            pending_icon_path = item.path
            pending_icon_data_url = ""
            create_mod_icon.src = item.data_url || `file:///${item.path.replace(/\\/g, "/")}`
        } else if (item.data_url) {
            pending_icon_path = ""
            pending_icon_data_url = item.data_url
            create_mod_icon.src = item.data_url
        }
    })
}

let thumb_drag_state = null

function start_thumb_drag(idx, src, start_evt) {
    const ghost = document.createElement("img")
    ghost.src = src
    ghost.style.position = "fixed"
    ghost.style.width = "44px"
    ghost.style.height = "44px"
    ghost.style.objectFit = "contain"
    ghost.style.pointerEvents = "none"
    ghost.style.zIndex = "9999"
    ghost.style.opacity = "0.9"
    ghost.style.left = `${start_evt.clientX - 22}px`
    ghost.style.top = `${start_evt.clientY - 22}px`
    document.body.appendChild(ghost)
    thumb_drag_state = { idx, ghost }
}

window.addEventListener("pointermove", (e) => {
    if (!thumb_drag_state) return
    thumb_drag_state.ghost.style.left = `${e.clientX - 22}px`
    thumb_drag_state.ghost.style.top = `${e.clientY - 22}px`
})

window.addEventListener("pointerup", (e) => {
    if (!thumb_drag_state) return
    const { idx, ghost } = thumb_drag_state
    thumb_drag_state = null
    ghost.remove()
    if (!pending_assets[idx]) return
    const item = pending_assets[idx]
    if (typeof create_mod_icon !== "undefined" && create_mod_icon) {
        const r = create_mod_icon.getBoundingClientRect()
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
            if (item.path) {
                pending_icon_path = item.path
                pending_icon_data_url = ""
                create_mod_icon.src = item.data_url || `file:///${item.path.replace(/\\/g, "/")}`
            } else if (item.data_url) {
                pending_icon_path = ""
                pending_icon_data_url = item.data_url
                create_mod_icon.src = item.data_url
            }
            return
        }
    }
    if (typeof create_mod_rules !== "undefined" && create_mod_rules) {
        const tr = create_mod_rules.getBoundingClientRect()
        if (e.clientX >= tr.left && e.clientX <= tr.right && e.clientY >= tr.top && e.clientY <= tr.bottom) {
            const src = item.data_url || (item.path ? `file:///${item.path.replace(/\\/g, "/")}` : "")
            const chip = build_asset_chip(item.filename, src)
            const space = document.createTextNode(" ")
            create_mod_rules.focus()
            const sel = window.getSelection()
            let range = null
            if (document.caretRangeFromPoint) {
                const caret = document.caretRangeFromPoint(e.clientX, e.clientY)
                if (caret && create_mod_rules.contains(caret.startContainer)) {
                    range = caret
                }
            }
            if (range) {
                range.deleteContents()
                range.insertNode(space)
                range.insertNode(chip)
                range.setStartAfter(space)
                range.collapse(true)
                if (sel) {
                    sel.removeAllRanges()
                    sel.addRange(range)
                }
            } else {
                create_mod_rules.appendChild(chip)
                create_mod_rules.appendChild(space)
            }
            create_mod_rules.dispatchEvent(new Event("input", { bubbles: true }))
        }
    }
})

// --------------------
// rich prompt box (inline asset chips)
// --------------------

function build_asset_chip(filename, src) {
    const img = document.createElement("img")
    img.className = "prompt-asset-chip"
    img.dataset.asset = filename
    img.src = src || ""
    img.alt = filename
    img.title = filename
    return img
}

function get_asset_preview_src(filename) {
    const found = (typeof pending_assets !== "undefined" ? pending_assets : []).find((a) => a.filename === filename)
    if (!found) return ""
    return found.data_url || (found.path ? `file:///${found.path.replace(/\\/g, "/")}` : "")
}

function serialize_rich_rules(el) {
    let out = ""
    el.childNodes.forEach((node) => {
        if (node.nodeType === Node.TEXT_NODE) {
            out += node.textContent
        } else if (node.nodeType === Node.ELEMENT_NODE) {
            if (node.dataset && node.dataset.asset) {
                out += `[asset: ${node.dataset.asset}]`
            } else if (node.tagName === "BR") {
                out += "\n"
            } else {
                out += serialize_rich_rules(node)
                if (node.tagName === "DIV" || node.tagName === "P") out += "\n"
            }
        }
    })
    return out
}

if (typeof create_mod_rules !== "undefined" && create_mod_rules && create_mod_rules.tagName !== "TEXTAREA") {
    Object.defineProperty(create_mod_rules, "value", {
        get() {
            return serialize_rich_rules(this)
        },
        set(text) {
            this.innerHTML = ""
            const str = String(text || "")
            const re = /\[asset:\s*([^\]]+)\]/g
            let last = 0
            let m
            while ((m = re.exec(str)) !== null) {
                if (m.index > last) {
                    this.appendChild(document.createTextNode(str.slice(last, m.index)))
                }
                const fn = m[1].trim()
                this.appendChild(build_asset_chip(fn, get_asset_preview_src(fn)))
                last = m.index + m[0].length
            }
            if (last < str.length) {
                this.appendChild(document.createTextNode(str.slice(last)))
            }
        },
    })
}
