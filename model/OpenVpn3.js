.pragma library
.import "Shared.js" as Shared

// OpenVPN 3 Linux (`openvpn3`), the D-Bus client OpenVPN Inc. ships for
// Linux. It is a separate stack from NetworkManager's OpenVPN plugin, and the
// one that can finish an Access Server login done in the browser (SAML/SSO,
// the WEB_AUTH auth-pending method): networkmanager-openvpn has no handler for
// it and fails such a profile with "Unhandled pending authentication".
// Parsing and row-building only; the process plumbing lives in
// OpenVpn3Backend.qml.
//
// Everything here runs unprivileged: profiles and sessions belong to the user
// who imported and started them, and polkit governs the D-Bus services.

// `openvpn3 configs-list --json`: an object keyed by the profile's D-Bus path.
// The path is what session-start is given, because `--config NAME` also
// accepts a file name and would load a file of that name from the working
// directory instead of the imported profile. Sorted by name: the object's key
// order is the order of randomly generated paths, which is no order at all.
// Returns null for output that is not that object, so the caller can keep the
// last good list rather than empty the panel on a hiccup.
function parseOpenVpn3Configs(raw) {
  var data
  try {
    data = JSON.parse(String(raw || ""))
  } catch (e) {
    return null
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return null

  var configs = []
  for (var path in data) {
    var entry = data[path] || {}
    var name = String(entry.name || "").trim()
    if (name === "" || path.indexOf("/net/openvpn/v3/configuration/") !== 0) continue
    configs.push({ path: path, name: name })
  }
  configs.sort(function(a, b) { return a.name.localeCompare(b.name) })
  return configs
}

// `sessions-list` and `session-auth` print the same layout: records between
// rows of dashes, one right-aligned `Key: value` per line, except that some
// lines carry two fields separated by a run of spaces:
//
//        Created: 2026-12-14 12:23:26                       PID: 439915
//          Owner: alice                                 Device: tun0
//
// A field whose value is empty still prints its key ("Device: " while a
// session is waiting for its login). `Config name` and `Status` are free text
// and always alone on their line, so they take the rest of it, a name with a
// double space in it included.
function parseOpenVpn3Records(raw) {
  var records = []
  var current = null
  var lines = String(raw || "").split("\n")
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim()
    if (/^-{10,}$/.test(line)) {
      current = null
      continue
    }
    if (line === "") continue

    var whole = /^(Config name|Status):\s*(.*)$/.exec(line)
    var segments = whole ? [line] : line.split(/\s{2,}/)
    for (var j = 0; j < segments.length; j++) {
      var field = /^([A-Za-z][A-Za-z ]*?):\s*(.*)$/.exec(segments[j])
      if (!field) continue
      if (!current) {
        current = {}
        records.push(current)
      }
      current[field[1]] = field[2].trim()
    }
  }
  return records.filter(function(record) { return record.Path !== undefined })
}

// "Connection, Client connected" is the only status with a working tunnel
// behind it. A browser login in progress reads "Web authentication required
// to connect" — the session exists, holds no device, and carries nothing
// until the login lands. Statuses that mean the session is finished
// ("Client disconnected", "Client connection failed", "Authentication
// failed", "Client process exited") read as down, so a dead session does not
// keep the switch on; everything else is on its way up.
function openVpn3SessionState(status) {
  var text = String(status || "")
  if (/Client connected$/.test(text)) return "connected"
  if (/web authentication/i.test(text)) return "auth"
  if (/failed|disconnected|exited|halt/i.test(text)) return "down"
  return "connecting"
}

// `openvpn3 sessions-list`. "No sessions available" is a real answer and
// parses to []; output with neither that line nor a session record in it is
// not, and returns null so the caller keeps its last reading.
function parseOpenVpn3Sessions(raw) {
  var text = String(raw || "")
  if (/No sessions available/.test(text)) return []
  var records = parseOpenVpn3Records(text)
  if (records.length === 0) return null
  return records.map(function(record) {
    return {
      path: record.Path,
      config: String(record["Config name"] || ""),
      status: String(record.Status || ""),
      state: openVpn3SessionState(record.Status),
      device: String(record.Device || ""),
      remote: String(record["Connected to"] || ""),
      created: String(record.Created || "")
    }
  })
}

// `openvpn3 session-auth` lists the logins still waiting in a browser, each
// with the URL that finishes it. session-start opens that URL itself, but a
// tab closed before the login finished leaves the session waiting with no way
// back to it, so the backend reopens it from here. Only https URLs are kept:
// the server chooses this string, and it is about to be handed to whatever
// opens URLs on the desktop.
function parseOpenVpn3AuthRequests(raw) {
  return parseOpenVpn3Records(raw).map(function(record) {
    var url = String(record["Auth URL"] || "")
    return {
      path: record.Path,
      config: String(record["Config name"] || ""),
      url: /^https:\/\/\S+$/.test(url) ? url : ""
    }
  }).filter(function(request) { return request.url !== "" })
}

function openVpn3AuthUrlFor(requests, sessionPath) {
  for (var i = 0; i < requests.length; i++) {
    if (requests[i].path === sessionPath) return requests[i].url
  }
  return ""
}

// One row per imported profile, carrying its session when it has one. A
// session whose profile is not in the list — started straight from a file, or
// left running after its profile was removed — still gets a row, so the tunnel
// it may be carrying can be taken down from the panel.
function buildOpenVpn3Profiles(configs, sessions) {
  var profiles = []
  var claimed = {}
  for (var i = 0; i < configs.length; i++) {
    var session = null
    for (var j = 0; j < sessions.length; j++) {
      if (claimed[sessions[j].path] || sessions[j].config !== configs[i].name) continue
      if (!session || sessions[j].state === "connected") session = sessions[j]
    }
    if (session) claimed[session.path] = true
    profiles.push({ name: configs[i].name, configPath: configs[i].path, session: session, external: false })
  }
  for (var k = 0; k < sessions.length; k++) {
    if (claimed[sessions[k].path]) continue
    profiles.push({
      name: sessions[k].config !== "" ? sessions[k].config : sessions[k].path.split("/").pop(),
      configPath: "",
      session: sessions[k],
      external: true
    })
  }
  return profiles
}

function openVpn3ProfileInState(profiles, state) {
  for (var i = 0; i < profiles.length; i++) {
    if (profiles[i].session && profiles[i].session.state === state) return profiles[i]
  }
  return null
}

function activeOpenVpn3Profile(profiles) {
  return openVpn3ProfileInState(profiles, "connected")
}

function pendingOpenVpn3Profile(profiles) {
  return openVpn3ProfileInState(profiles, "auth")
}

// Every session there is, finished ones included: a session that failed stays
// listed until it is told to go away, and connecting another profile is the
// moment to clear it.
function openVpn3SessionPaths(profiles) {
  var paths = []
  for (var i = 0; i < profiles.length; i++) {
    if (profiles[i].session) paths.push(profiles[i].session.path)
  }
  return paths
}

function openVpn3StateDetail(profile) {
  var state = profile.session ? profile.session.state : ""
  if (state === "connected") return "Connected"
  if (state === "auth") return "Waiting for browser sign-in · select to reopen it"
  if (state === "connecting") return "Connecting…"
  if (state === "down") return Shared.elide(profile.session.status, 60)
  return profile.external ? "Started outside the widget" : "OpenVPN 3 profile"
}

function openVpn3Targets(profiles) {
  return profiles.map(function(profile) {
    return {
      key: "profile:" + profile.name,
      label: profile.name,
      detail: openVpn3StateDetail(profile),
      glyph: Shared.GLYPH_LOCK,
      configPath: profile.configPath,
      external: profile.external,
      state: profile.session ? profile.session.state : "",
      sessionPath: profile.session ? profile.session.path : ""
    }
  })
}

function openVpn3Summary(profiles) {
  var active = activeOpenVpn3Profile(profiles)
  if (active) return active.name
  var pending = pendingOpenVpn3Profile(profiles)
  if (pending) return "Sign in from your browser to connect " + pending.name
  var connecting = openVpn3ProfileInState(profiles, "connecting")
  if (connecting) return "Connecting to " + connecting.name + "…"
  return profiles.length === 0 ? "No profiles" : "Not connected"
}

// "udp:203.0.113.10:1194" → "203.0.113.10:1194 · UDP". An address the CLI
// printed in some other shape is shown as it came.
function formatOpenVpn3Remote(remote) {
  var match = /^([a-z0-9]+):(.+)$/i.exec(String(remote || ""))
  return match ? match[2] + " · " + match[1].toUpperCase() : String(remote || "")
}

function openVpn3Details(profiles) {
  var active = activeOpenVpn3Profile(profiles)
  if (!active) return []
  var session = active.session
  var rows = [Shared.detail("Profile", active.name)]
  if (session.remote !== "") rows.push(Shared.detail("Server", formatOpenVpn3Remote(session.remote)))
  if (session.device !== "") rows.push(Shared.detail("Interface", session.device))
  if (session.created !== "") rows.push(Shared.detail("Connected since", session.created))
  rows.push(Shared.detail("Managed by", "openvpn3"))
  return rows
}

// The CLI's last word on a failed command. Disconnecting prints a statistics
// block after the line that matters, and that block is never the reason.
function describeOpenVpn3Failure(output, fallback) {
  var lines = String(output || "").split("\n")
  for (var i = lines.length - 1; i >= 0; i--) {
    var line = lines[i].trim()
    if (line === "" || /^Connection statistics:$/.test(line) || /\.{3,}\d+$/.test(line)) continue
    return Shared.elide(line, 140)
  }
  return fallback
}
