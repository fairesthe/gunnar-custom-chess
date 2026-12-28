// --------------------
// open piece registry
// --------------------

// custom pieces can plug in via register_piece with get_moves, on_select, and on_move
const piece_registry = {}

function register_piece(def) {
    piece_registry[def.id] = {
        id: def.id,
        name: def.name,
        sprites: def.sprites,
        get_moves: def.get_moves || null,
        on_select: def.on_select || null,
        on_move: def.on_move || null,
        meta: def.meta || {},
    }
}

function get_piece_def(type_id) {
    return piece_registry[type_id] || null
}

function get_piece_sprite(piece) {
    const def = get_piece_def(piece.type)
    if (!def || !def.sprites) {
        return ""
    }
    return def.sprites[piece.color] || ""
}

function create_piece(type, color, extra = {}) {
    return {
        type,
        color,
        moved: false,
        ...extra,
    }
}

// --------------------
// simple move helpers
// --------------------

// --------------------
// dynamic board geometry
// --------------------

let board_rows = 8
let board_cols = 8
const disabled_tiles = new Set()

function tile_key(row, col) {
    return `${row},${col}`
}

function get_board_size() {
    return { rows: board_rows, cols: board_cols }
}

function is_tile_enabled(row, col) {
    if (row < 0 || row >= board_rows || col < 0 || col >= board_cols) return false
    return !disabled_tiles.has(tile_key(row, col))
}

function in_bounds(row, col) {
    return is_tile_enabled(row, col)
}

function slide_moves(grid, from, piece, dirs) {
    const moves = []
    for (const [dr, dc] of dirs) {
        let r = from.row + dr
        let c = from.col + dc
        while (in_bounds(r, c)) {
            const target = grid[r][c]
            if (!target) {
                moves.push({ row: r, col: c })
            } else {
                if (target.color !== piece.color) {
                    moves.push({ row: r, col: c })
                }
                break
            }
            r += dr
            c += dc
        }
    }
    return moves
}

function step_moves(grid, from, piece, offsets) {
    const moves = []
    for (const [dr, dc] of offsets) {
        const r = from.row + dr
        const c = from.col + dc
        if (!in_bounds(r, c)) continue
        const target = grid[r][c]
        if (!target || target.color !== piece.color) {
            moves.push({ row: r, col: c })
        }
    }
    return moves
}

function pawn_moves(grid, from, piece, last_move = null) {
    const moves = []
    const dir = piece.color === "w" ? -1 : 1
    const start_row = piece.color === "w" ? 6 : 1

    const one_r = from.row + dir
    if (in_bounds(one_r, from.col) && !grid[one_r][from.col]) {
        moves.push({ row: one_r, col: from.col })
        const two_r = from.row + dir * 2
        if (from.row === start_row && !grid[two_r][from.col]) {
            moves.push({ row: two_r, col: from.col })
        }
    }

    for (const dc of [-1, 1]) {
        const c = from.col + dc
        if (!in_bounds(one_r, c)) continue
        const target = grid[one_r][c]
        if (target && target.color !== piece.color) {
            moves.push({ row: one_r, col: c })
        } else if (last_move && last_move.from && last_move.to) {
            const moved_piece = grid[last_move.to.row][last_move.to.col]
            const double_step = Math.abs(last_move.from.row - last_move.to.row) === 2
            if (
                moved_piece &&
                moved_piece.type === "p" &&
                moved_piece.color !== piece.color &&
                double_step &&
                last_move.to.row === from.row &&
                last_move.to.col === c
            ) {
                moves.push({ row: one_r, col: c })
            }
        }
    }

    return moves
}

const ortho_dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
const diag_dirs = [[1, 1], [1, -1], [-1, 1], [-1, -1]]
const knight_offsets = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1],
]
const king_offsets = [...ortho_dirs, ...diag_dirs]

// --------------------
// standard piece defs
// --------------------

const standard_pieces = [
    {
        id: "p",
        name: "pawn",
        get_moves: pawn_moves,
    },
    {
        id: "r",
        name: "rook",
        get_moves: (grid, from, piece) => slide_moves(grid, from, piece, ortho_dirs),
    },
    {
        id: "n",
        name: "knight",
        get_moves: (grid, from, piece) => step_moves(grid, from, piece, knight_offsets),
    },
    {
        id: "b",
        name: "bishop",
        get_moves: (grid, from, piece) => slide_moves(grid, from, piece, diag_dirs),
    },
    {
        id: "q",
        name: "queen",
        get_moves: (grid, from, piece) => slide_moves(grid, from, piece, [...ortho_dirs, ...diag_dirs]),
    },
    {
        id: "k",
        name: "king",
        get_moves: (grid, from, piece) => step_moves(grid, from, piece, king_offsets),
        on_move: ({ grid, from, to, animate }) => {
            if (Math.abs(to.col - from.col) !== 2) return
            const row = from.row
            const is_kingside = to.col > from.col
            const rook_from_col = is_kingside ? 7 : 0
            const rook_to_col = is_kingside ? 5 : 3
            const rook = grid[row][rook_from_col]
            if (!rook) return
            grid[row][rook_to_col] = { ...rook, moved: true }
            grid[row][rook_from_col] = null
            if (typeof animate === "function") {
                animate(rook, { row, col: rook_from_col }, { row, col: rook_to_col })
            }
        },
    },
]

for (const item of standard_pieces) {
    register_piece({
        id: item.id,
        name: item.name,
        sprites: {
            w: `assets/pieces/w${item.id}.png`,
            b: `assets/pieces/b${item.id}.png`,
        },
        get_moves: item.get_moves,
        on_select: item.on_select || null,
        on_move: item.on_move || null,
    })
}

// --------------------
// check, castling, legal moves
// --------------------

function find_kings(grid, color) {
    const kings = []
    for (let r = 0; r < grid.length; r++) {
        for (let c = 0; c < grid[r].length; c++) {
            const p = grid[r][c]
            if (p && p.type === "k" && p.color === color) {
                kings.push({ row: r, col: c })
            }
        }
    }
    return kings
}

function find_king(grid, color) {
    const kings = find_kings(grid, color)
    return kings.length ? kings[0] : null
}

function is_square_attacked(grid, row, col, by_color, last_move = null) {
    for (let r = 0; r < grid.length; r++) {
        for (let c = 0; c < grid[r].length; c++) {
            const p = grid[r][c]
            if (!p || p.color !== by_color) continue
            if (p.type === "p") {
                const dir = by_color === "w" ? -1 : 1
                if (r + dir === row && Math.abs(c - col) === 1) return true
                continue
            }
            const def = get_piece_def(p.type)
            if (!def || typeof def.get_moves !== "function") continue
            const moves = def.get_moves(grid, { row: r, col: c }, p, last_move)
            if (!Array.isArray(moves)) {
                // free-moving custom pieces returning null do not auto-check every square
                continue
            }
            if (moves.some((m) => m.row === row && m.col === col)) return true
        }
    }
    return false
}

function is_in_check(grid, color, last_move = null) {
    const kings = find_kings(grid, color)
    if (!kings.length) return false
    const enemy = color === "w" ? "b" : "w"
    return kings.some((k) => is_square_attacked(grid, k.row, k.col, enemy, last_move))
}

function simulate_move(grid, from, to) {
    const next = grid.map((row) => row.map((cell) => (cell ? { ...cell } : null)))
    const p = next[from.row][from.col]
    next[to.row][to.col] = p ? { ...p, moved: true } : null
    next[from.row][from.col] = null
    return next
}

function get_castle_moves(grid, from, piece) {
    if (piece.type !== "k" || piece.moved) return []
    const row = from.row
    const enemy = piece.color === "w" ? "b" : "w"
    if (is_square_attacked(grid, row, from.col, enemy)) return []

    const moves = []
    // kingside
    const k_rook = grid[row][7]
    if (k_rook && k_rook.type === "r" && k_rook.color === piece.color && !k_rook.moved) {
        if (!grid[row][5] && !grid[row][6]) {
            if (!is_square_attacked(grid, row, 5, enemy) && !is_square_attacked(grid, row, 6, enemy)) {
                moves.push({ row, col: 6 })
            }
        }
    }
    // queenside
    const q_rook = grid[row][0]
    if (q_rook && q_rook.type === "r" && q_rook.color === piece.color && !q_rook.moved) {
        if (!grid[row][1] && !grid[row][2] && !grid[row][3]) {
            if (!is_square_attacked(grid, row, 3, enemy) && !is_square_attacked(grid, row, 2, enemy)) {
                moves.push({ row, col: 2 })
            }
        }
    }
    return moves
}

function get_legal_moves(grid, from, piece, last_move = null) {
    if (!piece) return []
    const def = get_piece_def(piece.type)
    if (!def || typeof def.get_moves !== "function") return null

    const piece_moves = def.get_moves(grid, from, piece, last_move)
    if (!Array.isArray(piece_moves)) return null

    const raw = [
        ...piece_moves,
        ...get_castle_moves(grid, from, piece),
    ]

    return raw.filter((to) => {
        if (!to || !in_bounds(to.row, to.col)) return false
        const next = simulate_move(grid, from, to)
        // remove en passant pawn in simulation too
        if (piece.type === "p" && from.col !== to.col && !grid[to.row][to.col]) {
            next[from.row][to.col] = null
        }
        return !is_in_check(next, piece.color, last_move)
    })
}

function has_any_legal_move(grid, color, last_move = null) {
    for (let r = 0; r < grid.length; r++) {
        for (let c = 0; c < grid[r].length; c++) {
            const p = grid[r][c]
            if (!p || p.color !== color) continue
            const moves = get_legal_moves(grid, { row: r, col: c }, p, last_move)
            // free-moving custom pieces returning null always have a legal move
            if (moves === null) return true
            if (Array.isArray(moves) && moves.length > 0) return true
        }
    }
    return false
}

// --------------------
// default starting layout
// --------------------

function build_start_position() {
    const grid = Array.from({ length: 8 }, () => Array(8).fill(null))
    const back_rank = ["r", "n", "b", "q", "k", "b", "n", "r"]

    for (let col = 0; col < 8; col++) {
        grid[0][col] = create_piece(back_rank[col], "b")
        grid[1][col] = create_piece("p", "b")
        grid[6][col] = create_piece("p", "w")
        grid[7][col] = create_piece(back_rank[col], "w")
    }

    return grid
}
