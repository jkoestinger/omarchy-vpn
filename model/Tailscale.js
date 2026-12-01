.pragma library
.import "Shared.js" as Shared

// Tailscale, via the `tailscale` CLI talking to `tailscaled`. Parsing and
// row-building only — the process plumbing lives in TailscaleBackend.qml.
//
// Tailscale being up is the tunnel this tool brings up: the machine joins the
// tailnet. Whether the machine's *public* traffic goes through it as well is a
// separate choice, the exit node, so that is what the target list picks and
// what the summary spells out.
//
// Every top-level name carries the `tailscale` prefix: the test harness loads
// every model into one global scope, and a bare `parseStatus` would collide.

// nf-md-dots-grid. Nerd Fonts has no Tailscale mark, and a 3×3 grid of dots is
// what the Tailscale logo is.
var TAILSCALE_GLYPH = String.fromCodePoint(0xF15FC)
// nf-md-server, for the user's own machines offered as exit nodes, so they read
// differently from the country rows next to them.
var TAILSCALE_GLYPH_NODE = String.fromCodePoint(0xF048B)

// BackendState values (tailscale 1.104 ipn/backend.go) that mean this machine
// has nothing to bring up yet, each mapped to its TAILSCALE_SETUP key. They are
// setup hints, never something a verb may run into; see tailscaleUpAllowed.
var TAILSCALE_SETUP_STATES = {
  NoState: "login",
  NeedsLogin: "login",
  NeedsMachineAuth: "machineAuth",
  InUseOtherUser: "otherUser"
}

// The four `tailscale set` flags offered as switches. `get --json` names its
// keys after the same flags, so one key serves the read and the write.
var TAILSCALE_TOGGLES = [
  { key: "shields-up", label: "Block incoming connections", detail: "Other tailnet devices cannot reach this one" },
  { key: "accept-routes", label: "Use subnet routes", detail: "Reach networks other devices advertise" },
  { key: "accept-dns", label: "Use Tailscale DNS", detail: "MagicDNS names and the tailnet's resolvers" },
  { key: "exit-node-allow-lan-access", label: "Allow LAN access with exit node", detail: "Reach printers and NAS while routed" }
]

function tailscaleJson(raw) {
  var text = String(raw || "").trim()
  if (text === "" || text.charAt(0) !== "{") return null
  try {
    var parsed = JSON.parse(text)
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null
  } catch (error) {
    return null
  }
}

// The first IPv4 in a TailscaleIPs list. Peer lists carry bare addresses;
// ExitNodeStatus carries prefixes ("100.101.102.103/32"), so the length is cut.
// Strictly dotted-quad: this is what ends up after `--exit-node=`.
function tailscaleIpv4(list) {
  if (!Array.isArray(list)) return ""
  for (var i = 0; i < list.length; i++) {
    var address = String(list[i] || "").split("/")[0]
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(address)) return address
  }
  return ""
}

function tailscaleLocation(location) {
  if (!location || typeof location !== "object") return null
  var code = String(location.CountryCode || "").trim().toUpperCase()
  if (code === "") return null
  return {
    country: String(location.Country || code),
    countryCode: code,
    city: String(location.City || ""),
    cityCode: String(location.CityCode || ""),
    priority: typeof location.Priority === "number" ? location.Priority : 0
  }
}

// `tailscale status --json`, full or `--peers=false`. Shape, from real 1.104.2
// output (see the test fixtures):
//
//   { BackendState, Health[], Self{HostName, TailscaleIPs}, Peer{…},
//     ExitNodeStatus{ID, Online, TailscaleIPs} | absent, CurrentTailnet{Name} | null }
//
// Only peers with ExitNodeOption are kept, as `exitNodes`: they are the only
// peers the widget does anything with, and keeping no other peer is what makes
// tailscaleExitNodeArgs's "never an address that is not an exit node" hold by
// construction.
//
// Anything without a string BackendState is "no idea" (`loaded` false), never
// "stopped". An unfamiliar state string is kept as-is.
function tailscaleParseStatus(raw) {
  var result = {
    loaded: false,
    state: "",
    health: [],
    tailnet: "",
    hostName: "",
    ipv4: "",
    exitNode: null,
    exitNodes: [],
    // Whether `exitNodes` came from a full read, and which exit node was in
    // use at that moment; see tailscaleNeedsFullRead.
    peersRead: false,
    peersExitId: ""
  }

  var payload = tailscaleJson(raw)
  if (!payload || typeof payload.BackendState !== "string") return result

  result.loaded = true
  result.state = payload.BackendState
  if (Array.isArray(payload.Health)) {
    result.health = payload.Health.map(function(line) { return String(line || "").trim() })
      .filter(function(line) { return line !== "" })
  }
  if (payload.CurrentTailnet && typeof payload.CurrentTailnet === "object") {
    result.tailnet = String(payload.CurrentTailnet.Name || "")
  }
  if (payload.Self && typeof payload.Self === "object") {
    result.hostName = String(payload.Self.HostName || "")
    result.ipv4 = tailscaleIpv4(payload.Self.TailscaleIPs)
  }

  var exit = payload.ExitNodeStatus
  if (exit && typeof exit === "object" && String(exit.ID || "") !== "") {
    result.exitNode = { id: String(exit.ID), online: exit.Online === true, ipv4: tailscaleIpv4(exit.TailscaleIPs) }
  }

  var peers = payload.Peer && typeof payload.Peer === "object" ? payload.Peer : {}
  for (var key in peers) {
    var peer = peers[key]
    if (!peer || typeof peer !== "object" || peer.ExitNodeOption !== true) continue
    var ipv4 = tailscaleIpv4(peer.TailscaleIPs)
    if (String(peer.ID || "") === "" || ipv4 === "") continue
    result.exitNodes.push({
      id: String(peer.ID),
      hostName: String(peer.HostName || peer.DNSName || ipv4),
      os: String(peer.OS || ""),
      ipv4: ipv4,
      online: peer.Online === true,
      location: tailscaleLocation(peer.Location)
    })
  }
  return result
}

// `tailscale get --json`: flat prefs named after the `set` flags. Only the
// exit-node pref and the toggle keys are read. `seen` is which toggles were
// answered with a boolean, so a key a future release drops shows no switch
// rather than a confident "off".
function tailscaleParsePrefs(raw) {
  var result = { loaded: false, exitNode: "", values: {}, seen: {} }
  var payload = tailscaleJson(raw)
  if (!payload) return result

  result.loaded = true
  result.exitNode = typeof payload["exit-node"] === "string" ? payload["exit-node"].trim() : ""
  for (var i = 0; i < TAILSCALE_TOGGLES.length; i++) {
    var key = TAILSCALE_TOGGLES[i].key
    if (typeof payload[key] !== "boolean") continue
    result.values[key] = payload[key]
    result.seen[key] = true
  }
  return result
}

// tailscaled is down or not installed: the CLI exits 1 with text, not JSON.
// Real 1.104.2 output from `status`; `get` prints the same from "Failed to
// connect" on, for /localapi/v0/prefs:
//
//   failed to connect to local tailscaled (which appears to be running as tailscaled, pid 988). Got error: Failed to connect to local Tailscale daemon for /localapi/v0/status; not running? Error: dial unix /var/run/tailscale/tailscaled.sock: connect: no such file or directory
function tailscaleDaemonUnreachable(output) {
  return /failed to connect to local tailscale/i.test(String(output || ""))
}

// A user who is neither root nor the configured operator can read but not
// write. `up`, `down` and `set` say "Access denied: … access denied" and exit 1,
// but `switch --list` says the same with exit 0, so the text is what decides.
function tailscaleAccessDenied(output) {
  return /access denied/i.test(String(output || ""))
}

// For the write commands only, whose output is a line of text. A read is
// judged by whether it parses: its JSON carries Health lines and host names,
// and one that happened to contain "access denied" would otherwise fail every
// read. A refused read is not JSON, so it still fails.
function tailscaleCommandFailed(exitCode, output) {
  return exitCode !== 0 || tailscaleAccessDenied(output)
}

// One stage of connectTo/toggleConnection/disconnect. `up` runs under
// `timeout 20`, and a 124 from it is not a verdict: `up` waits for tailscaled to
// report Running, which can take longer on a slow network while Tailscale is
// still coming up. The settle polls that follow say how it ended. Only the text
// of a real refusal, or the login prompt `up` prints before blocking, makes a
// timed-out `up` a failure.
function tailscaleStageFailed(stage, exitCode, output) {
  if (stage === "up" && exitCode === 124) {
    return tailscaleAccessDenied(output) || /to authenticate, visit/i.test(String(output || ""))
  }
  return tailscaleCommandFailed(exitCode, output)
}

// What one status read leaves the backend holding.
//
// A read that fails keeps the previous reading rather than a blank one:
// `detected` follows the reading, and blanking it would take away the chip —
// and with it the only way to bring Tailscale down — the moment tailscaled
// hiccups. `--peers=false` (full false) answers everything but the peers, so
// the exit-node list from the last full read is carried over.
//
// tailscaled being unreachable is the one failure that says something: with
// the daemon gone the tunnel is gone and traffic goes out directly, so the kept
// reading becomes Stopped with no exit node. Claiming an exit node that is not
// routing is the one thing the summary must never do. A logged-out reading is
// left alone, since Stopped would make it detected. Any other failure — a hung
// daemon (`timeout` exits 124), output that does not parse — proves nothing,
// and the reading stays as it was.
// Returns { status, daemonDown, failed }.
function tailscaleStatusResult(exitCode, stdout, stderr, previous, full) {
  var output = String(stdout || "") + "\n" + String(stderr || "")
  var prior = previous || tailscaleParseStatus("")
  var parsed = exitCode !== 0 ? tailscaleParseStatus("") : tailscaleParseStatus(stdout)

  if (!parsed.loaded) {
    var daemonDown = tailscaleDaemonUnreachable(output)
    if (!daemonDown || !prior.loaded || tailscaleInSetup(prior)) {
      return { status: prior, daemonDown: daemonDown, failed: true }
    }
    var kept = tailscaleCopy(prior)
    kept.state = "Stopped"
    kept.exitNode = null
    return { status: kept, daemonDown: true, failed: true }
  }

  if (full) {
    parsed.peersRead = true
    parsed.peersExitId = parsed.exitNode ? parsed.exitNode.id : ""
  } else {
    parsed.exitNodes = prior.exitNodes
    parsed.peersRead = prior.peersRead
    parsed.peersExitId = prior.peersExitId
  }
  return { status: parsed, daemonDown: false, failed: false }
}

// Shallow copy, so marking a kept reading Stopped never mutates the object the
// QML property still holds (a binding would not see the change).
function tailscaleCopy(object) {
  var copy = {}
  for (var key in object) copy[key] = object[key]
  return copy
}

// The prefs counterpart: a failed `get --json` keeps the previous prefs, so the
// switches do not all read "off" while tailscaled restarts.
function tailscalePrefsResult(exitCode, stdout, stderr, previous) {
  var parsed = exitCode !== 0 ? tailscaleParsePrefs("") : tailscaleParsePrefs(stdout)
  if (parsed.loaded) return parsed
  return previous || parsed
}

// Whether the cheap `--peers=false` poll is not enough and the full peer list
// (hundreds of rows with Mullvad) must be read. The QML also reads it fully on
// detect(force) and after its own connect or disconnect; this covers what
// happens outside the widget:
//   - no full read yet;
//   - Tailscale came up (from a terminal, say) since the last reading;
//   - the exit node in use is not in the cached list, and was not already
//     missing from it at the last full read — that last condition is what stops
//     an exit node the list never shows from forcing a full read every poll.
function tailscaleNeedsFullRead(previous, status) {
  if (!status || !status.loaded) return false
  if (!status.peersRead) return true
  if (status.state === "Running" && (!previous || previous.state !== "Running")) return true
  if (!status.exitNode) return false
  if (tailscaleFindNode(status.exitNodes, status.exitNode.id) !== null) return false
  return status.exitNode.id !== status.peersExitId
}

function tailscaleFindNode(nodes, id) {
  for (var i = 0; i < (nodes || []).length; i++) {
    if (nodes[i].id === id) return nodes[i]
  }
  return null
}

function tailscaleFindNodeByIp(nodes, ipv4) {
  for (var i = 0; i < (nodes || []).length; i++) {
    if (nodes[i].ipv4 === ipv4) return nodes[i]
  }
  return null
}

function tailscaleInSetup(status) {
  return !!status && status.loaded && TAILSCALE_SETUP_STATES.hasOwnProperty(status.state)
}

// Installed, answered at least once, and past login. A reading kept from
// before a failed read counts, on purpose; see tailscaleStatusResult.
function tailscaleDetected(present, status) {
  return present === true && !!status && status.loaded && !tailscaleInSetup(status)
}

function tailscaleConnected(status) {
  return !!status && status.state === "Running"
}

function tailscaleConnecting(status) {
  return !!status && status.state === "Starting"
}

// `tailscale up` with no flags brings Tailscale online with the stored prefs.
// It is only safe once logged in: in NeedsLogin or NoState it does not fail but
// prints "To authenticate, visit:" and a login URL nobody sees, then blocks
// forever.
function tailscaleUpAllowed(status) {
  return !!status && status.loaded && !tailscaleInSetup(status)
}

// What connectTo does once `set --exit-node=` has gone through: nothing more
// when Tailscale is already up or on its way (the new exit node applies live),
// `up` when it may run, and otherwise refuse, with tailscaleSetupFailure as the
// reason.
function tailscaleAfterExitNode(status) {
  if (tailscaleConnected(status) || tailscaleConnecting(status)) return "done"
  return tailscaleUpAllowed(status) ? "up" : "refuse"
}

// The cases that keep Tailscale off the chip list, each with what fixes it.
// The commands need a person at the keyboard: sudo's password, a browser login.
var TAILSCALE_SETUP = {
  daemon: {
    hint: "Tailscale: tailscaled is not running. Start it with sudo systemctl enable --now tailscaled",
    command: "sudo systemctl enable --now tailscaled",
    failure: "tailscaled is not running. Start it with: sudo systemctl enable --now tailscaled"
  },
  // A fresh install has no operator, so a plain `tailscale login` as the user
  // is refused with "Access denied". `--operator` is a login flag: one sudo'd
  // command signs in and lets this user bring Tailscale up and down from then
  // on. `$USER` is expanded by the bash the terminal launcher runs it in.
  login: {
    summary: "Logged out",
    hint: "Tailscale is logged out. Sign in with sudo tailscale login --operator=$USER",
    command: "sudo tailscale login --operator=$USER",
    failure: "Tailscale is logged out. Run: sudo tailscale login --operator=$USER"
  },
  machineAuth: {
    summary: "Waiting for approval",
    hint: "Tailscale is waiting for a tailnet admin to approve this device",
    command: "",
    failure: "Tailscale is waiting for a tailnet admin to approve this device"
  },
  otherUser: {
    summary: "In use by another user",
    hint: "Tailscale: tailscaled is in use by another user on this machine",
    command: "",
    failure: "tailscaled is in use by another user on this machine"
  },
  operator: {
    hint: "",
    command: "",
    failure: "Tailscale refused: this user may not change its settings. Allow it once with: sudo tailscale set --operator=$USER"
  }
}

// probe: { present, status, daemonDown }. Returns a TAILSCALE_SETUP key or "".
// A detected backend has nothing to set up, even with tailscaled down since:
// that is an error on its chip, not a hint.
function tailscaleSetupState(probe) {
  if (!probe || probe.present !== true) return ""
  var status = probe.status
  if (status && status.loaded) return tailscaleInSetup(status) ? TAILSCALE_SETUP_STATES[status.state] : ""
  return probe.daemonDown === true ? "daemon" : ""
}

// Why `up` was refused: the setup blocker if there is one, else "logged out",
// the state that makes tailscaleUpAllowed say no while nothing else explains it.
function tailscaleSetupFailure(probe) {
  var state = tailscaleSetupState(probe)
  return TAILSCALE_SETUP[state !== "" ? state : "login"].failure
}

function tailscaleSetupHint(probe) {
  var state = tailscaleSetupState(probe)
  return state === "" ? "" : TAILSCALE_SETUP[state].hint
}

function tailscaleSetupCommand(probe) {
  var state = tailscaleSetupState(probe)
  return state === "" ? "" : TAILSCALE_SETUP[state].command
}

// "Squamish, Canada" for a located node (a Mullvad exit node, typically), its
// host name otherwise.
function tailscaleNodeName(node) {
  if (!node) return ""
  if (node.location) {
    return node.location.city !== "" ? node.location.city + ", " + node.location.country : node.location.country
  }
  return node.hostName
}

// The exit node in use, named from the cached list, else by its address.
function tailscaleExitName(status) {
  if (!status || !status.exitNode) return ""
  var node = tailscaleFindNode(status.exitNodes, status.exitNode.id)
  return node ? tailscaleNodeName(node) : status.exitNode.ipv4
}

// One line that answers "is my public traffic going through anything?".
function tailscaleSummary(status, prefs) {
  if (!status || !status.loaded) return "Checking…"
  var state = status.state
  if (state === "Running") {
    var auto = !!prefs && prefs.exitNode === "auto:any"
    var name = tailscaleExitName(status)
    if (auto) return "Auto exit node · " + (name !== "" ? name : "choosing…")
    if (status.exitNode) return "Exit node · " + (name !== "" ? name : "connected")
    if (prefs && prefs.exitNode !== "") {
      // Set but not in use: tailscaled has not reached that node yet.
      var wanted = tailscaleFindNodeByIp(status.exitNodes, prefs.exitNode)
      return "Exit node · " + (wanted ? tailscaleNodeName(wanted) : prefs.exitNode) + " · not routing yet"
    }
    // Kept short for the hero, which elides; the "Tailnet only" row already
    // says public traffic goes out directly.
    return "Tailnet only · no exit node"
  }
  if (state === "Starting") return "Connecting…"
  if (state === "Stopped") return "Not connected"
  if (tailscaleInSetup(status)) return TAILSCALE_SETUP[TAILSCALE_SETUP_STATES[state]].summary
  return state
}

// Rows while connected. An offline exit node is called out on its row: traffic
// set to go through it goes nowhere.
function tailscaleDetails(status) {
  if (!tailscaleConnected(status)) return []
  var rows = []
  rows.push(Shared.detail("Tailnet", status.tailnet))
  rows.push(Shared.detail("This device", [status.hostName, status.ipv4].filter(function(part) { return part !== "" }).join(" · ")))
  if (status.exitNode) {
    rows.push(Shared.detail("Exit node", tailscaleExitName(status) + (status.exitNode.online ? "" : " · offline, no internet")))
  }
  if (status.health.length > 0) rows.push(Shared.detail("Health", Shared.elide(status.health.join("; "), 140)))
  return rows.filter(function(row) { return row.value !== "" })
}

// The node a country row connects to: the online one with the highest
// Priority (Tailscale's own "best within a location"), ties broken by host
// name so the choice is stable between polls. null when none is online.
function tailscaleBestNode(nodes) {
  var best = null
  for (var i = 0; i < nodes.length; i++) {
    var node = nodes[i]
    if (!node.online) continue
    if (best === null
        || node.location.priority > best.location.priority
        || (node.location.priority === best.location.priority && node.hostName < best.hostName)) {
      best = node
    }
  }
  return best
}

// Located exit nodes grouped by country code, sorted by country name.
function tailscaleCountries(status) {
  var byCode = {}
  var countries = []
  var nodes = status && status.exitNodes ? status.exitNodes : []
  for (var i = 0; i < nodes.length; i++) {
    var location = nodes[i].location
    if (!location) continue
    var country = byCode[location.countryCode]
    if (!country) {
      country = { code: location.countryCode, name: location.country, nodes: [], cities: [] }
      byCode[location.countryCode] = country
      countries.push(country)
    }
    country.nodes.push(nodes[i])
    if (location.city !== "" && country.cities.indexOf(location.city) === -1) country.cities.push(location.city)
  }
  return countries.sort(function(a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0 })
}

// The connectable list:
//   "tailnet"      — Tailscale up, no exit node. Always offered.
//   "auto"         — `auto:any`, only when there is an exit node to pick.
//   "country:<CC>" — one row per country of located (Mullvad) exit nodes:
//                    Mullvad lists hundreds of servers. Cities stay searchable.
//   "node:<ID>"    — each unlocated exit node, i.e. the user's own machines.
// `args[0]` is the value for `tailscale set --exit-node=`; a row with nothing
// online to route through has no args and is `blocked`.
// `favorites` is Shared.favoriteCodes(...); favourite countries come first
// while no filter is typed.
function tailscaleTargets(status, favorites, filter) {
  var nodes = status && status.exitNodes ? status.exitNodes : []
  var favored = favorites || []
  var needle = String(filter || "").trim().toLowerCase()
  var targets = [
    { key: "tailnet", label: "Tailnet only", detail: "Public traffic goes out directly", glyph: TAILSCALE_GLYPH, args: [""] }
  ]
  if (nodes.length === 0) return targets
  targets.push({ key: "auto", label: "Auto exit node", detail: "Tailscale picks the best exit node", glyph: Shared.GLYPH_BOLT, args: ["auto:any"] })

  var pinned = []
  var rest = []
  var countries = tailscaleCountries(status)
  for (var c = 0; c < countries.length; c++) {
    var country = countries[c]
    if (needle !== "") {
      var haystack = [country.name, country.code].concat(country.cities, country.nodes.map(function(node) {
        return node.hostName + " " + node.location.cityCode
      })).join(" ").toLowerCase()
      if (haystack.indexOf(needle) < 0) continue
    }
    var best = tailscaleBestNode(country.nodes)
    var count = country.cities.length
    var row = {
      key: "country:" + country.code,
      label: country.name,
      detail: country.code + (count > 0 ? " · " + count + (count === 1 ? " city" : " cities") : "") + (best ? "" : " · offline"),
      glyph: Shared.GLYPH_VPN,
      args: best ? [best.ipv4] : []
    }
    if (!best) row.blocked = true
    if (needle === "" && favored.indexOf(country.code) !== -1) pinned.push(row)
    else rest.push(row)
  }

  for (var i = 0; i < nodes.length; i++) {
    var node = nodes[i]
    if (node.location) continue
    if (needle !== "" && (node.hostName + " " + node.os).toLowerCase().indexOf(needle) < 0) continue
    var own = {
      key: "node:" + node.id,
      label: node.hostName,
      detail: node.os + (node.online ? "" : " · offline"),
      glyph: TAILSCALE_GLYPH_NODE,
      args: node.online ? [node.ipv4] : []
    }
    if (!node.online) own.blocked = true
    rest.push(own)
  }
  return targets.concat(pinned, rest)
}

// The row an exit node belongs to.
function tailscaleNodeKey(node) {
  return node.location ? "country:" + node.location.countryCode : "node:" + node.id
}

// Which row to tick: nothing unless Tailscale is up; "auto" whenever the prefs
// say auto:any (even with a node chosen, since that is what was asked for);
// then the row holding the exit node in use, or the one the prefs name.
function tailscaleCurrentKey(status, prefs) {
  if (!tailscaleConnected(status)) return ""
  var wanted = prefs && prefs.loaded ? prefs.exitNode : ""
  if (wanted === "auto:any") return "auto"
  if (status.exitNode) {
    var node = tailscaleFindNode(status.exitNodes, status.exitNode.id)
    return node ? tailscaleNodeKey(node) : ""
  }
  if (wanted !== "") {
    var byIp = tailscaleFindNodeByIp(status.exitNodes, wanted)
    return byIp ? tailscaleNodeKey(byIp) : ""
  }
  return "tailnet"
}

// The arguments for `tailscale set` that select `target`, resolved again from
// the current status rather than trusted from the row: the row may be from an
// older list, and `set --exit-node=<any IP>` exits 0 for an address that is no
// exit node at all, silently leaving the machine with no internet. So the only
// addresses that can come out of here are IPv4s of peers that offer to be exit
// nodes and are online. null means refuse; see tailscaleRefusal for why.
function tailscaleExitNodeArgs(target, status) {
  var key = target ? String(target.key || "") : ""
  if (key === "tailnet") return ["set", "--exit-node="]
  var nodes = status && status.exitNodes ? status.exitNodes : []
  if (key === "auto") return nodes.length > 0 ? ["set", "--exit-node=auto:any"] : null

  var node = null
  if (key.indexOf("country:") === 0) {
    var code = key.substring("country:".length)
    node = tailscaleBestNode(nodes.filter(function(entry) { return entry.location && entry.location.countryCode === code }))
  } else if (key.indexOf("node:") === 0) {
    node = tailscaleFindNode(nodes, key.substring(5))
    if (node && !node.online) node = null
  }
  return node ? ["set", "--exit-node=" + node.ipv4] : null
}

// The error for a target tailscaleExitNodeArgs refused.
function tailscaleRefusal(target) {
  var label = target && target.label ? String(target.label) : "That exit node"
  return label + " has no exit node online right now"
}

function tailscaleToggles(prefs) {
  if (!prefs || !prefs.loaded) return []
  var toggles = []
  for (var i = 0; i < TAILSCALE_TOGGLES.length; i++) {
    var entry = TAILSCALE_TOGGLES[i]
    if (prefs.seen[entry.key] !== true) continue
    toggles.push(Shared.toggle(entry.key, entry.label, entry.detail, prefs.values[entry.key]))
  }
  return toggles
}

// `tailscale set --<key>=<bool>`; [] for a key that is not one of ours.
function tailscaleToggleArgs(key, value) {
  for (var i = 0; i < TAILSCALE_TOGGLES.length; i++) {
    if (TAILSCALE_TOGGLES[i].key === key) return ["set", "--" + key + "=" + (value ? "true" : "false")]
  }
  return []
}

// A failed command's output, in the words of what fixes it.
function tailscaleDescribeFailure(output, fallback) {
  var text = String(output || "").trim()
  if (tailscaleAccessDenied(text)) return TAILSCALE_SETUP.operator.failure
  if (tailscaleDaemonUnreachable(text)) return TAILSCALE_SETUP.daemon.failure
  // What `up` prints while logged out, before blocking.
  if (/to authenticate, visit/i.test(text)) return TAILSCALE_SETUP.login.failure
  return Shared.elide(text || fallback, 140)
}
