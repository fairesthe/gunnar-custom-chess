// ween mod
// queen ween leads a squad of smaller weens

const ween_roles = {
    p: "smol ween",
    r: "tower ween",
    n: "knight ween",
    b: "bishop ween",
    q: "queen ween",
    k: "king ween",
}

// --------------------
// visual flair
// --------------------

function spawn_queen_sparkle(row, col) {
    if (!mod_api.board_wrap) return
    const { vr, vc } = mod_api.get_visual_coords(row, col)
    const fx = document.createElement("div")
    fx.className = "ween-sparkle"
    fx.style.left = `${vc * 12.5}%`
    fx.style.top = `${vr * 12.5}%`
    mod_api.board_wrap.appendChild(fx)
    setTimeout(() => fx.remove(), 420)
}

// --------------------
// override piece sprites and names
// --------------------

function apply_ween_pieces() {
    for (const [id, label] of Object.entries(ween_roles)) {
        const prev = mod_api.get_piece_def(id)
        if (!prev) continue

        const orig_on_move = prev.on_move || null

        mod_api.register_piece({
            id: prev.id,
            name: label,
            sprites: {
                w: mod_api.asset(`assets/w_${id}.png`),
                b: mod_api.asset(`assets/b_${id}.png`),
            },
            get_moves: prev.get_moves,
            on_select: prev.on_select || null,
            on_move: (ctx) => {
                if (typeof orig_on_move === "function") {
                    orig_on_move(ctx)
                }
                if (id === "q" && ctx && ctx.to) {
                    spawn_queen_sparkle(ctx.to.row, ctx.to.col)
                }
            },
            meta: { ...(prev.meta || {}), ween: true },
        })
    }
}

apply_ween_pieces()

// --------------------
// sandbox demo setup
// --------------------

mod_api.set_test_setup(() => {
    const grid = Array.from({ length: 8 }, () => Array(8).fill(null))
    const back = ["r", "n", "b", "q", "k", "b", "n", "r"]
    for (let col = 0; col < 8; col++) {
        grid[0][col] = mod_api.create_piece(back[col], "b")
        grid[1][col] = mod_api.create_piece("p", "b")
        grid[6][col] = mod_api.create_piece("p", "w")
        grid[7][col] = mod_api.create_piece(back[col], "w")
    }
    mod_api.set_grid(grid)
    mod_api.render_board()
    mod_api.render_piece_toolbar()
})

// --------------------
// refresh on load and game start
// --------------------

mod_api.on("game_start", () => {
    mod_api.render_board()
    mod_api.render_piece_toolbar()
})

mod_api.on("mods_loaded", () => {
    mod_api.render_board()
    mod_api.render_piece_toolbar()
})
