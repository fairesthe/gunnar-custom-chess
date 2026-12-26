// --------------------
// jesus piece helpers
// --------------------

function get_jesus_moves(grid, from, piece) {
    const moves = []

    // up and down up to 2 squares, stops at the first blocker
    for (const dr of [-1, 1]) {
        const r1 = from.row + dr
        if (!mod_api.in_bounds(r1, from.col)) continue
        const first = grid[r1][from.col]
        if (!first) {
            moves.push({ row: r1, col: from.col })
            const r2 = from.row + dr * 2
            if (mod_api.in_bounds(r2, from.col)) {
                const second = grid[r2][from.col]
                if (!second || second.color !== piece.color) {
                    moves.push({ row: r2, col: from.col })
                }
            }
        } else if (first.color !== piece.color) {
            moves.push({ row: r1, col: from.col })
        }
    }

    // one square left and right to finish the cross
    for (const dc of [-1, 1]) {
        const c = from.col + dc
        if (!mod_api.in_bounds(from.row, c)) continue
        const side = grid[from.row][c]
        if (!side || side.color !== piece.color) {
            moves.push({ row: from.row, col: c })
        }
    }

    return moves
}

function spawn_cross_flash(row, col) {
    if (!mod_api.board_wrap) return
    const { vr, vc } = mod_api.get_visual_coords(row, col)
    const fx = document.createElement("div")
    fx.className = "jesus-flash"
    fx.style.left = `${vc * 12.5}%`
    fx.style.top = `${vr * 12.5}%`
    mod_api.board_wrap.appendChild(fx)
    setTimeout(() => fx.remove(), 440)
}

function apply_jesus_promotion(row, col, color, chosen_type) {
    const grid = mod_api.get_grid()
    const target = grid[row] && grid[row][col]
    if (!target || target.color !== color) return
    grid[row][col] = { ...target, type: chosen_type, moved: true }

    const history = mod_api.get_history()
    const entry = history && history[history.length - 1]
    if (entry && entry.move && entry.move.to.row === row && entry.move.to.col === col) {
        entry.move.promotion = chosen_type
    }

    mod_api.render_board()
    mod_api.render_history()
    mod_api.render_captured()
    mod_api.update_turn_ui()
}

function place_starting_jesus_pieces() {
    const grid = mod_api.get_grid()
    if (grid[6][4] && grid[6][4].type === "p") {
        grid[6][4] = mod_api.create_piece("jesus", "w")
    }
    if (grid[1][4] && grid[1][4].type === "p") {
        grid[1][4] = mod_api.create_piece("jesus", "b")
    }
    mod_api.render_board()
}

// --------------------
// register piece and net sync
// --------------------

mod_api.register_piece({
    id: "jesus",
    name: "jesus",
    sprites: {
        w: mod_api.asset("assets/asset_1.png"),
        b: mod_api.asset("assets/b_jesus.png"),
    },
    get_moves: get_jesus_moves,
    on_move: ({ piece, to, is_remote, send_event }) => {
        spawn_cross_flash(to.row, to.col)

        const promo_row = piece.color === "w" ? 0 : 7
        if (to.row !== promo_row || is_remote) return

        if (typeof prompt_promotion === "function") {
            prompt_promotion(piece.color, (chosen) => {
                const pick = chosen || "q"
                apply_jesus_promotion(to.row, to.col, piece.color, pick)
                if (typeof send_event === "function") {
                    send_event("jesus_piece:promote", {
                        row: to.row,
                        col: to.col,
                        color: piece.color,
                        type: pick,
                    })
                }
            })
        } else {
            apply_jesus_promotion(to.row, to.col, piece.color, "q")
            if (typeof send_event === "function") {
                send_event("jesus_piece:promote", {
                    row: to.row,
                    col: to.col,
                    color: piece.color,
                    type: "q",
                })
            }
        }
    },
})

mod_api.register_net_event("jesus_piece:promote", (payload) => {
    if (!payload) return
    apply_jesus_promotion(payload.row, payload.col, payload.color, payload.type || "q")
})

// --------------------
// lifecycle and sandbox setup
// --------------------

mod_api.on("game_start", () => {
    place_starting_jesus_pieces()
})

mod_api.on("reset", () => {
    place_starting_jesus_pieces()
})

mod_api.set_test_setup(() => {
    const grid = Array.from({ length: 8 }, () => Array(8).fill(null))
    grid[0][4] = mod_api.create_piece("k", "b")
    grid[7][4] = mod_api.create_piece("k", "w")
    grid[4][3] = mod_api.create_piece("jesus", "w")
    grid[2][3] = mod_api.create_piece("p", "b")
    grid[3][5] = mod_api.create_piece("jesus", "b")
    grid[1][1] = mod_api.create_piece("jesus", "w")
    mod_api.set_grid(grid)
    mod_api.render_board()
})
