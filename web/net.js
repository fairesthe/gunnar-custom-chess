// --------------------
// peerjs network layer
// --------------------

const room_prefix = "customchess-"
const ice_servers = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
]

// custom game events can plug in here via register_net_event
const net_handlers = {}
const net_status_listeners = []

function on_net_status(fn) {
    if (typeof fn === "function") net_status_listeners.push(fn)
}

const net_state = {
    peer: null,
    conn: null,
    role: null,
    color: null,
    code: "",
    status: "offline",
    on_status: null,
    heartbeat_timer: null,
    last_seen: 0,
}

function register_net_event(type, handler) {
    net_handlers[type] = handler
}

function set_net_status(status, detail = "") {
    net_state.status = status
    if (typeof net_state.on_status === "function") {
        net_state.on_status(status, detail, net_state)
    }
    for (const fn of net_status_listeners) {
        try { fn(status, detail, net_state) } catch {}
    }
}

function make_room_code() {
    return String(Math.floor(1000 + Math.random() * 9000))
}

function create_peer(id = undefined) {
    return new Peer(id, {
        config: {
            iceServers: ice_servers,
        },
    })
}

function send_net_event(type, payload = {}) {
    if (!net_state.conn || !net_state.conn.open) return false
    net_state.conn.send({ type, payload })
    return true
}

function stop_heartbeat() {
    if (net_state.heartbeat_timer) {
        clearInterval(net_state.heartbeat_timer)
        net_state.heartbeat_timer = null
    }
}

function start_heartbeat() {
    stop_heartbeat()
    net_state.last_seen = Date.now()
    net_state.heartbeat_timer = setInterval(() => {
        if (!net_state.conn || !net_state.conn.open) return
        send_net_event("_ping", {})
        if (Date.now() - net_state.last_seen > 6000) {
            handle_peer_disconnect()
        }
    }, 2000)
}

function handle_peer_disconnect() {
    stop_heartbeat()
    if (net_state.conn) {
        try { net_state.conn.close() } catch {}
        net_state.conn = null
    }
    if (net_state.role === "host" && net_state.peer) {
        set_net_status("hosting", net_state.code)
    } else {
        set_net_status("offline", "disconnected")
    }
}

function attach_connection(conn) {
    net_state.conn = conn

    conn.on("open", () => {
        set_net_status("connected", net_state.code)
        start_heartbeat()
        if (typeof net_handlers._on_connected === "function") {
            net_handlers._on_connected(net_state)
        }
        if (net_state.role === "host" && typeof net_handlers._on_host_connected === "function") {
            net_handlers._on_host_connected()
        }
    })

    conn.on("data", (msg) => {
        net_state.last_seen = Date.now()
        if (!msg || !msg.type) return
        if (msg.type === "_ping") return
        if (msg.type === "_leave") {
            handle_peer_disconnect()
            return
        }
        const handler = net_handlers[msg.type]
        if (typeof handler === "function") {
            handler(msg.payload || {}, msg)
        }
    })

    conn.on("iceStateChanged", (state) => {
        if (state === "disconnected" || state === "failed" || state === "closed") {
            handle_peer_disconnect()
        }
    })

    conn.on("close", () => {
        handle_peer_disconnect()
    })

    conn.on("error", () => {
        set_net_status("error", "connection error")
    })
}

function disconnect_net() {
    stop_heartbeat()
    if (net_state.conn && net_state.conn.open) {
        try { send_net_event("_leave", {}) } catch {}
    }
    if (net_state.conn) {
        try { net_state.conn.close() } catch {}
        net_state.conn = null
    }
    if (net_state.peer) {
        net_state.peer.destroy()
        net_state.peer = null
    }
    net_state.role = null
    net_state.color = null
    net_state.code = ""
    set_net_status("offline", "")
}

window.addEventListener("beforeunload", () => {
    if (net_state.conn && net_state.conn.open) {
        try { send_net_event("_leave", {}) } catch {}
    }
})

function host_game(custom_code = null) {
    disconnect_net()
    const code = custom_code ? String(custom_code).trim().toLowerCase() : make_room_code()
    net_state.role = "host"
    net_state.color = "w"
    net_state.code = code
    set_net_status("connecting", code)

    const peer = create_peer(room_prefix + code)
    net_state.peer = peer

    peer.on("open", () => {
        set_net_status("hosting", code)
    })

    peer.on("connection", (conn) => {
        if (net_state.conn && net_state.conn.open) {
            conn.close()
            return
        }
        attach_connection(conn)
    })

    peer.on("error", (err) => {
        set_net_status("error", err.type || "peer error")
    })
}

function join_game(raw_code) {
    const code = (raw_code || "").trim().toLowerCase()
    if (!code) {
        set_net_status("error", "enter code")
        return
    }

    disconnect_net()
    net_state.role = "guest"
    net_state.color = "b"
    net_state.code = code
    set_net_status("connecting", code)

    const peer = create_peer()
    net_state.peer = peer

    peer.on("open", () => {
        const conn = peer.connect(room_prefix + code, { reliable: true })
        attach_connection(conn)
    })

    peer.on("error", (err) => {
        set_net_status("error", err.type || "peer error")
    })
}
