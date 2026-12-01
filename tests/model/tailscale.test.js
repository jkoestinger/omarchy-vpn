// Tailscale: what `tailscale status --json` and `tailscale get --json` print,
// and the rows built from them. The three status payloads are real tailscale
// 1.104.2 output with identifiers, names and addresses anonymised; the prefs are
// real with the operator renamed. Exit-node payloads are constructed (see EXIT).
const { test, eq, Shared, Tailscale } = require("../harness.js")

// Running, two peers, neither an exit node.
const RUNNING = `
{
  "Version": "1.104.2",
  "TUN": true,
  "BackendState": "Running",
  "HaveNodeKey": true,
  "AuthURL": "",
  "TailscaleIPs": [
    "100.64.0.1",
    "fd7a:115c:a1e0::1"
  ],
  "Self": {
    "ID": "redacted",
    "NodeID": 1,
    "PublicKey": "redacted",
    "HostName": "host-7",
    "DNSName": "host.tail0000.ts.net.",
    "OS": "linux",
    "UserID": 1,
    "TailscaleIPs": [
      "100.64.0.1",
      "fd7a:115c:a1e0::1"
    ],
    "AllowedIPs": [
      "100.64.0.1/32",
      "fd7a:115c:a1e0::1/128"
    ],
    "Addrs": [
      "192.0.2.1:41641"
    ],
    "CurAddr": "",
    "Relay": "fra",
    "PeerRelay": "",
    "RxBytes": 0,
    "TxBytes": 0,
    "Created": "2026-09-07T10:45:49.318704393Z",
    "LastWrite": "0001-01-01T00:00:00Z",
    "LastSeen": "0001-01-01T00:00:00Z",
    "LastHandshake": "0001-01-01T00:00:00Z",
    "Online": true,
    "ExitNode": false,
    "ExitNodeOption": false,
    "Active": false,
    "PeerAPIURL": [
      "http://100.64.0.1:12345"
    ],
    "TaildropTarget": 0,
    "NoFileSharingReason": "",
    "Capabilities": null,
    "CapMap": null,
    "InNetworkMap": true,
    "InMagicSock": false,
    "InEngine": false,
    "KeyExpiry": "2027-03-06T10:45:49Z"
  },
  "Health": [],
  "MagicDNSSuffix": "tail0000.ts.net",
  "CurrentTailnet": {
    "Name": "user@example.com",
    "StableID": "redacted",
    "MagicDNSSuffix": "tail0000.ts.net",
    "MagicDNSEnabled": true
  },
  "CertDomains": [
    "host.tail0000.ts.net"
  ],
  "ExtraRecords": null,
  "Peer": {
    "nodekey:redactedlinux": {
      "ID": "redacted",
      "NodeID": 1,
      "PublicKey": "redacted",
      "HostName": "host-13",
      "DNSName": "host.tail0000.ts.net.",
      "OS": "linux",
      "UserID": 1,
      "TailscaleIPs": [
        "100.64.0.1",
        "fd7a:115c:a1e0::1"
      ],
      "AllowedIPs": [
        "100.64.0.1/32",
        "fd7a:115c:a1e0::1/128"
      ],
      "Addrs": null,
      "CurAddr": "",
      "Relay": "fra",
      "PeerRelay": "",
      "RxBytes": 0,
      "TxBytes": 0,
      "Created": "2026-03-01T21:52:24.850646442Z",
      "LastWrite": "0001-01-01T00:00:00Z",
      "LastSeen": "2026-11-15T14:55:00.1Z",
      "LastHandshake": "0001-01-01T00:00:00Z",
      "Online": false,
      "ExitNode": false,
      "ExitNodeOption": false,
      "Active": false,
      "PeerAPIURL": [
        "http://100.64.0.1:12345"
      ],
      "TaildropTarget": 5,
      "NoFileSharingReason": "",
      "InNetworkMap": true,
      "InMagicSock": true,
      "InEngine": false
    },
    "nodekey:redactedandroid": {
      "ID": "redacted",
      "NodeID": 1,
      "PublicKey": "redacted",
      "HostName": "host-8",
      "DNSName": "host.tail0000.ts.net.",
      "OS": "android",
      "UserID": 1,
      "TailscaleIPs": [
        "100.64.0.1",
        "fd7a:115c:a1e0::1"
      ],
      "AllowedIPs": [
        "100.64.0.1/32",
        "fd7a:115c:a1e0::1/128"
      ],
      "Addrs": null,
      "CurAddr": "",
      "Relay": "fra",
      "PeerRelay": "",
      "RxBytes": 0,
      "TxBytes": 0,
      "Created": "2026-11-30T18:03:08.309888798Z",
      "LastWrite": "0001-01-01T00:00:00Z",
      "LastSeen": "0001-01-01T00:00:00Z",
      "LastHandshake": "0001-01-01T00:00:00Z",
      "Online": true,
      "ExitNode": false,
      "ExitNodeOption": false,
      "Active": false,
      "PeerAPIURL": [
        "http://100.64.0.1:12345"
      ],
      "TaildropTarget": 1,
      "NoFileSharingReason": "",
      "InNetworkMap": true,
      "InMagicSock": true,
      "InEngine": false,
      "KeyExpiry": "2027-05-29T18:03:08Z"
    }
  },
  "User": {},
  "ClientVersion": null
}
`

// `tailscale down` after the above. Peers stay listed while stopped.
const STOPPED = `
{
  "Version": "1.104.2",
  "TUN": true,
  "BackendState": "Stopped",
  "HaveNodeKey": true,
  "AuthURL": "",
  "TailscaleIPs": [
    "100.64.0.1",
    "fd7a:115c:a1e0::1"
  ],
  "Self": {
    "ID": "redacted",
    "NodeID": 1,
    "PublicKey": "redacted",
    "HostName": "host-7",
    "DNSName": "host.tail0000.ts.net.",
    "OS": "linux",
    "UserID": 1,
    "TailscaleIPs": [
      "100.64.0.1",
      "fd7a:115c:a1e0::1"
    ],
    "AllowedIPs": [
      "100.64.0.1/32",
      "fd7a:115c:a1e0::1/128"
    ],
    "Addrs": [
      "192.0.2.1:41641"
    ],
    "CurAddr": "",
    "Relay": "fra",
    "PeerRelay": "",
    "RxBytes": 0,
    "TxBytes": 0,
    "Created": "2026-09-07T10:45:49.318704393Z",
    "LastWrite": "0001-01-01T00:00:00Z",
    "LastSeen": "0001-01-01T00:00:00Z",
    "LastHandshake": "0001-01-01T00:00:00Z",
    "Online": false,
    "ExitNode": false,
    "ExitNodeOption": false,
    "Active": false,
    "PeerAPIURL": [
      "http://100.64.0.1:12345"
    ],
    "TaildropTarget": 0,
    "NoFileSharingReason": "",
    "Capabilities": null,
    "CapMap": null,
    "InNetworkMap": true,
    "InMagicSock": false,
    "InEngine": false,
    "KeyExpiry": "2027-03-06T10:45:49Z"
  },
  "Health": [
    "Tailscale is stopped.",
    "Tailscale could not connect to the 'Frankfurt' relay server. Your Internet connection might be down, or the server might be temporarily unavailable."
  ],
  "MagicDNSSuffix": "tail0000.ts.net",
  "CurrentTailnet": {
    "Name": "user@example.com",
    "StableID": "redacted",
    "MagicDNSSuffix": "tail0000.ts.net",
    "MagicDNSEnabled": true
  },
  "CertDomains": [
    "host.tail0000.ts.net"
  ],
  "ExtraRecords": null,
  "Peer": {
    "nodekey:redacted": {
      "ID": "redacted",
      "NodeID": 1,
      "PublicKey": "redacted",
      "HostName": "host-13",
      "DNSName": "host.tail0000.ts.net.",
      "OS": "linux",
      "UserID": 1,
      "TailscaleIPs": [
        "100.64.0.1",
        "fd7a:115c:a1e0::1"
      ],
      "AllowedIPs": [
        "100.64.0.1/32",
        "fd7a:115c:a1e0::1/128"
      ],
      "Addrs": null,
      "CurAddr": "",
      "Relay": "fra",
      "PeerRelay": "",
      "RxBytes": 0,
      "TxBytes": 0,
      "Created": "2026-03-01T21:52:24.850646442Z",
      "LastWrite": "0001-01-01T00:00:00Z",
      "LastSeen": "2026-11-15T14:55:00.1Z",
      "LastHandshake": "0001-01-01T00:00:00Z",
      "Online": false,
      "ExitNode": false,
      "ExitNodeOption": false,
      "Active": false,
      "PeerAPIURL": [
        "http://100.64.0.1:12345"
      ],
      "TaildropTarget": 3,
      "NoFileSharingReason": "",
      "InNetworkMap": true,
      "InMagicSock": true,
      "InEngine": false
    }
  },
  "User": {},
  "ClientVersion": null
}
`

// A fresh daemon nobody has logged into.
const NEEDS_LOGIN = `
{
  "Version": "1.104.2",
  "TUN": false,
  "BackendState": "NeedsLogin",
  "AuthURL": "",
  "TailscaleIPs": null,
  "Self": {
    "ID": "",
    "NodeID": 0,
    "PublicKey": "nodekey:0000000000000000000000000000000000000000000000000000000000000000",
    "HostName": "omarchy",
    "DNSName": "",
    "OS": "linux",
    "UserID": 0,
    "TailscaleIPs": null,
    "Addrs": [],
    "CurAddr": "",
    "Relay": "",
    "PeerRelay": "",
    "RxBytes": 0,
    "TxBytes": 0,
    "Created": "0001-01-01T00:00:00Z",
    "LastWrite": "0001-01-01T00:00:00Z",
    "LastSeen": "0001-01-01T00:00:00Z",
    "LastHandshake": "0001-01-01T00:00:00Z",
    "Online": false,
    "ExitNode": false,
    "ExitNodeOption": false,
    "Active": false,
    "PeerAPIURL": null,
    "TaildropTarget": 0,
    "NoFileSharingReason": "",
    "InNetworkMap": false,
    "InMagicSock": false,
    "InEngine": false
  },
  "Health": [
    "Tailscale is stopped."
  ],
  "MagicDNSSuffix": "",
  "CurrentTailnet": null,
  "CertDomains": null,
  "ExtraRecords": null,
  "Peer": null,
  "User": null,
  "ClientVersion": null
}`

// `tailscale get --json`.
const PREFS = `
{
  "accept-dns": true,
  "accept-routes": false,
  "advertise-connector": false,
  "advertise-exit-node": false,
  "advertise-routes": "",
  "auto-update": false,
  "exit-node": "",
  "exit-node-allow-lan-access": false,
  "hostname": "",
  "netfilter-mode": "on",
  "nickname": "",
  "operator": "someuser",
  "relay-server-port": "",
  "relay-server-static-endpoints": "",
  "report-posture": false,
  "shields-up": false,
  "snat-subnet-routes": true,
  "ssh": false,
  "stateful-filtering": false,
  "update-check": true,
  "webclient": false
}
`

// Exit nodes: constructed from ipnstate.go field docs; no real exit-node output
// available (the tailnet the fixtures came from has no exit nodes). The top
// level and Self follow the real running fixture above; each peer carries the
// PeerStatus fields the model reads — ID, HostName, OS, TailscaleIPs, Online,
// ExitNode, ExitNodeOption and, on Mullvad-style nodes only, Location.
// ExitNodeStatus.TailscaleIPs are prefixes (netip.Prefix), not bare addresses.
function peer(id, hostName, ip, extra) {
  return Object.assign({
    ID: id, HostName: hostName, DNSName: hostName + ".tail0000.ts.net.", OS: "linux",
    TailscaleIPs: [ip, "fd7a:115c:a1e0::" + id.length], Online: true,
    ExitNode: false, ExitNodeOption: true, Active: false
  }, extra || {})
}
function located(country, code, city, cityCode, priority) {
  return { Location: { Country: country, CountryCode: code, City: city, CityCode: cityCode, Latitude: 0, Longitude: 0, Priority: priority } }
}
const EXIT_PEERS = {
  "nodekey:ca1": peer("nCA1", "ca-yvr-wg-001", "100.90.0.1", located("Canada", "CA", "Vancouver", "YVR", 100)),
  // Highest priority in Canada, but offline: must not be picked.
  "nodekey:ca2": peer("nCA2", "ca-yvr-wg-002", "100.90.0.2", Object.assign(located("Canada", "CA", "Vancouver", "YVR", 200), { Online: false })),
  "nodekey:ca3": peer("nCA3", "ca-yul-wg-001", "100.90.0.3", located("Canada", "CA", "Montreal", "YUL", 150)),
  // Equal priority: the first host name wins, whatever the map order.
  "nodekey:ch2": peer("nCH2", "ch-zrh-wg-002", "100.90.1.2", located("Switzerland", "CH", "Zurich", "ZRH", 50)),
  "nodekey:ch1": peer("nCH1", "ch-zrh-wg-001", "100.90.1.1", Object.assign(located("Switzerland", "CH", "Zurich", "ZRH", 50), { ExitNode: true })),
  "nodekey:de1": peer("nDE1", "de-fra-wg-001", "100.90.2.1", Object.assign(located("Germany", "DE", "Frankfurt", "FRA", 10), { Online: false })),
  "nodekey:home": peer("nHome", "homeserver", "100.100.0.5"),
  "nodekey:old": peer("nOld", "oldbox", "100.100.0.6", { OS: "windows", Online: false }),
  // Not an exit node: its address must never reach `--exit-node=`.
  "nodekey:laptop": peer("nLaptop", "laptop", "100.100.0.9", { ExitNodeOption: false })
}
function constructed(overrides) {
  const base = JSON.parse(RUNNING)
  base.Peer = EXIT_PEERS
  base.ExitNodeStatus = { ID: "nCH1", Online: true, TailscaleIPs: ["100.90.1.1/32"] }
  return JSON.stringify(Object.assign(base, overrides || {}))
}
const EXIT = constructed()
// `--peers=false` while using an exit node: same top level, no Peer map.
const EXIT_NO_PEERS = constructed({ Peer: undefined })

const DAEMON_DOWN = "failed to connect to local tailscaled (which appears to be running as tailscaled, pid 988). Got error: Failed to connect to local Tailscale daemon for /localapi/v0/status; not running? Error: dial unix /var/run/tailscale/tailscaled.sock: connect: no such file or directory"
// The CLI's other wording, when it finds no tailscaled process at all. Not
// captured: this machine always has tailscaled running, so the line comes from
// the CLI's own message rather than a run. Replace with real output if seen.
const DAEMON_DOWN_NO_PROCESS = "failed to connect to local tailscaled; it doesn't appear to be running"
const DAEMON_DOWN_GET = "Failed to connect to local Tailscale daemon for /localapi/v0/prefs; not running? Error: dial unix /var/run/tailscale/tailscaled.sock: connect: no such file or directory"
const DENIED_UP = "Access denied: prefs write access denied\n\nUse 'sudo tailscale up'.\nTo not require root, use 'sudo tailscale set --operator=$USER' once."
const DENIED_SWITCH = "Access denied: profiles access denied"
const UP_LOGGED_OUT = "\nTo authenticate, visit:\n\n\thttps://login.tailscale.com/a/g1c9df5979e91f6fc\n\ncontext canceled"
const BAD_EXIT = 'invalid value "nosuchnode" for --exit-node; must be IP or peer hostname'

const full = raw => Tailscale.tailscaleStatusResult(0, raw, "", undefined, true).status
const prefsWith = exitNode => Tailscale.tailscaleParsePrefs(JSON.stringify(Object.assign(JSON.parse(PREFS), { "exit-node": exitNode })))

test("tailscaleParseStatus reads a running tailnet", () => {
  const status = Tailscale.tailscaleParseStatus(RUNNING)
  eq(status.loaded, true)
  eq(status.state, "Running")
  eq(status.tailnet, "user@example.com")
  eq(status.hostName, "host-7")
  eq(status.ipv4, "100.64.0.1")
  eq(status.health, [])
  eq(status.exitNode, null)
  // Two peers, neither offers to be an exit node.
  eq(status.exitNodes, [])
  eq(Tailscale.tailscaleConnected(status), true)
})

test("tailscaleParseStatus reads a stopped one with its health lines", () => {
  const status = Tailscale.tailscaleParseStatus(STOPPED)
  eq(status.state, "Stopped")
  eq(status.health.length, 2)
  eq(status.health[0], "Tailscale is stopped.")
  eq(Tailscale.tailscaleConnected(status), false)
})

test("tailscaleParseStatus reads a logged-out daemon", () => {
  const status = Tailscale.tailscaleParseStatus(NEEDS_LOGIN)
  eq(status.loaded, true)
  eq(status.state, "NeedsLogin")
  eq(status.tailnet, "")
  eq(status.ipv4, "")
  eq(status.exitNodes, [])
})

test("tailscaleParseStatus treats anything but a status object as no idea", () => {
  for (const raw of ["", DAEMON_DOWN, "[]", "{", '{"Peer":{}}', '{"BackendState":5}']) {
    eq(Tailscale.tailscaleParseStatus(raw).loaded, false)
  }
  eq(Tailscale.tailscaleSummary(Tailscale.tailscaleParseStatus(""), null), "Checking…")
})

test("tailscaleParseStatus keeps an unfamiliar BackendState as it is", () => {
  const status = Tailscale.tailscaleParseStatus('{"BackendState":"Hibernating"}')
  eq(status.state, "Hibernating")
  eq(Tailscale.tailscaleConnected(status), false)
  eq(Tailscale.tailscaleSummary(status, null), "Hibernating")
})

test("tailscaleParseStatus keeps only peers that offer to be exit nodes", () => {
  const status = Tailscale.tailscaleParseStatus(EXIT)
  eq(status.exitNodes.map(n => n.hostName).sort(), [
    "ca-yul-wg-001", "ca-yvr-wg-001", "ca-yvr-wg-002", "ch-zrh-wg-001", "ch-zrh-wg-002", "de-fra-wg-001", "homeserver", "oldbox"
  ])
  // ExitNodeStatus addresses are prefixes; the /32 is cut.
  eq(status.exitNode, { id: "nCH1", online: true, ipv4: "100.90.1.1" })
  const ca = status.exitNodes.find(n => n.id === "nCA1")
  eq(ca.location, { country: "Canada", countryCode: "CA", city: "Vancouver", cityCode: "YVR", priority: 100 })
  eq(status.exitNodes.find(n => n.id === "nHome").location, null)
})

test("tailscaleParseStatus drops an exit node with no IPv4 to pass", () => {
  const raw = constructed({ Peer: { k: peer("nV6", "v6only", "fd7a::1") } })
  eq(Tailscale.tailscaleParseStatus(raw).exitNodes, [])
})

test("tailscaleParsePrefs reads the exit node and the four switches", () => {
  const prefs = Tailscale.tailscaleParsePrefs(PREFS)
  eq(prefs.loaded, true)
  eq(prefs.exitNode, "")
  eq(prefs.values, { "shields-up": false, "accept-routes": false, "accept-dns": true, "exit-node-allow-lan-access": false })
  eq(prefsWith("auto:any").exitNode, "auto:any")
  eq(Tailscale.tailscaleParsePrefs(DAEMON_DOWN_GET).loaded, false)
})

test("tailscaleToggles draws a switch only for what tailscaled answered", () => {
  eq(Tailscale.tailscaleToggles(Tailscale.tailscaleParsePrefs(PREFS)).map(t => [t.key, t.value]), [
    ["shields-up", false], ["accept-routes", false], ["accept-dns", true], ["exit-node-allow-lan-access", false]
  ])
  eq(Tailscale.tailscaleToggles(Tailscale.tailscaleParsePrefs('{"shields-up":true,"accept-dns":"yes"}')).map(t => t.key), ["shields-up"])
  eq(Tailscale.tailscaleToggles(Tailscale.tailscaleParsePrefs("")), [])
  eq(Tailscale.tailscaleToggles(null), [])
})

test("tailscaleToggles takes the pending overlay like every other backend", () => {
  const toggles = Shared.applyPendingToggles(Tailscale.tailscaleToggles(Tailscale.tailscaleParsePrefs(PREFS)), { "shields-up": true })
  eq(toggles[0].value, true)
  eq(toggles[0].busy, true)
  eq(toggles[1].busy, false)
})

test("tailscaleToggleArgs writes the flag it read, and nothing else", () => {
  eq(Tailscale.tailscaleToggleArgs("shields-up", true), ["set", "--shields-up=true"])
  eq(Tailscale.tailscaleToggleArgs("accept-dns", false), ["set", "--accept-dns=false"])
  eq(Tailscale.tailscaleToggleArgs("exit-node-allow-lan-access", true), ["set", "--exit-node-allow-lan-access=true"])
  eq(Tailscale.tailscaleToggleArgs("exit-node", true), [])
  eq(Tailscale.tailscaleToggleArgs("operator", true), [])
})

test("tailscalePrefsResult keeps the previous prefs when a read fails", () => {
  const known = Tailscale.tailscaleParsePrefs(PREFS)
  eq(Tailscale.tailscalePrefsResult(1, "", DAEMON_DOWN_GET, known), known)
  eq(Tailscale.tailscalePrefsResult(0, PREFS, "", undefined).loaded, true)
  eq(Tailscale.tailscalePrefsResult(1, "", DAEMON_DOWN_GET, undefined).loaded, false)
})

test("tailscaleStatusResult carries the exit-node list across a --peers=false poll", () => {
  const first = Tailscale.tailscaleStatusResult(0, EXIT, "", undefined, true)
  eq(first.failed, false)
  eq(first.status.peersRead, true)
  eq(first.status.peersExitId, "nCH1")
  const cheap = Tailscale.tailscaleStatusResult(0, EXIT_NO_PEERS, "", first.status, false)
  eq(cheap.status.exitNodes, first.status.exitNodes)
  eq(cheap.status.peersRead, true)
  eq(cheap.status.exitNode.id, "nCH1")
  // A full read replaces the list, even with an empty one.
  eq(Tailscale.tailscaleStatusResult(0, RUNNING, "", first.status, true).status.exitNodes, [])
})

test("tailscaled gone keeps the chip but drops the tunnel and the exit node", () => {
  const good = full(EXIT)
  eq(good.exitNode.id, "nCH1")
  const down = Tailscale.tailscaleStatusResult(1, "", DAEMON_DOWN, good, false)
  eq(down.failed, true)
  eq(down.daemonDown, true)
  eq(down.status.state, "Stopped")
  eq(down.status.exitNode, null)
  eq(down.status.exitNodes, good.exitNodes)
  // The QML still holds `good`; it must not have been changed in place.
  eq(good.state, "Running")
  eq(good.exitNode.id, "nCH1")
  // Still listed, so the chip stays, and a listed tool has nothing to set up;
  // but nothing is routing, and the summary must not claim an exit node.
  eq(Tailscale.tailscaleDetected(true, down.status), true)
  eq(Tailscale.tailscaleConnected(down.status), false)
  eq(Tailscale.tailscaleSummary(down.status, Tailscale.tailscaleParsePrefs(PREFS)), "Not connected")
  eq(Tailscale.tailscaleSetupHint({ present: true, status: down.status, daemonDown: true }), "")
  // Logged out stays logged out: Stopped would list a tool with nothing to bring up.
  const loggedOut = Tailscale.tailscaleStatusResult(1, "", DAEMON_DOWN, full(NEEDS_LOGIN), false)
  eq(loggedOut.status.state, "NeedsLogin")
  eq(Tailscale.tailscaleDetected(true, loggedOut.status), false)
})

test("a hung or garbled status read keeps the previous reading unchanged", () => {
  const good = full(EXIT)
  for (const [code, out] of [[124, ""], [0, "garbage"]]) {
    const result = Tailscale.tailscaleStatusResult(code, out, "", good, false)
    eq(result.failed, true)
    eq(result.daemonDown, false)
    eq(result.status, good)
  }
})

test("a first failed status read leaves Tailscale undetected with the daemon hint", () => {
  const result = Tailscale.tailscaleStatusResult(1, "", DAEMON_DOWN, undefined, true)
  eq(result.status.loaded, false)
  eq(Tailscale.tailscaleDetected(true, result.status), false)
  const probe = { present: true, status: result.status, daemonDown: result.daemonDown }
  eq(Tailscale.tailscaleSetupCommand(probe), "sudo systemctl enable --now tailscaled")
})

test("tailscaleStatusResult does not believe output from a failed command", () => {
  const good = full(RUNNING)
  const result = Tailscale.tailscaleStatusResult(1, STOPPED, "", good, true)
  eq(result.failed, true)
  eq(result.status.state, "Running")
})

test("tailscaleDetected follows every BackendState", () => {
  const cases = { NoState: false, NeedsLogin: false, NeedsMachineAuth: false, InUseOtherUser: false, Stopped: true, Starting: true, Running: true, Hibernating: true }
  for (const state of Object.keys(cases)) {
    const status = Tailscale.tailscaleParseStatus(JSON.stringify({ BackendState: state }))
    eq([state, Tailscale.tailscaleDetected(true, status)], [state, cases[state]])
    eq([state, Tailscale.tailscaleUpAllowed(status)], [state, cases[state]])
    eq([state, Tailscale.tailscaleDetected(false, status)], [state, false])
  }
  eq(Tailscale.tailscaleUpAllowed(Tailscale.tailscaleParseStatus("")), false)
})

test("tailscaleSetupHint and command name each blocker", () => {
  const probe = (state, extra) => Object.assign({ present: true, status: Tailscale.tailscaleParseStatus(state ? JSON.stringify({ BackendState: state }) : "") }, extra || {})
  eq(Tailscale.tailscaleSetupState(probe("NeedsLogin")), "login")
  eq(Tailscale.tailscaleSetupState(probe("NoState")), "login")
  eq(Tailscale.tailscaleSetupCommand(probe("NeedsLogin")), "sudo tailscale login --operator=$USER")
  eq(Tailscale.tailscaleSetupHint(probe("NeedsLogin")), "Tailscale is logged out. Sign in with sudo tailscale login --operator=$USER")
  eq(Tailscale.tailscaleSetupHint(probe("NeedsMachineAuth")), "Tailscale is waiting for a tailnet admin to approve this device")
  eq(Tailscale.tailscaleSetupCommand(probe("NeedsMachineAuth")), "")
  eq(Tailscale.tailscaleSetupState(probe("InUseOtherUser")), "otherUser")
  eq(Tailscale.tailscaleSetupCommand(probe("InUseOtherUser")), "")
  eq(Tailscale.tailscaleSetupState(probe("", { daemonDown: true })), "daemon")
  // Nothing to say: not installed, detected, or a failure that is not the daemon.
  eq(Tailscale.tailscaleSetupHint(probe("NeedsLogin", { present: false })), "")
  eq(Tailscale.tailscaleSetupHint(probe("Stopped")), "")
  eq(Tailscale.tailscaleSetupHint(probe("Running", { daemonDown: true })), "")
  eq(Tailscale.tailscaleSetupHint(probe("")), "")
  eq(Tailscale.tailscaleSetupHint(null), "")
  // Every hint with a command names it.
  for (const state of Object.keys(Tailscale.TAILSCALE_SETUP)) {
    const entry = Tailscale.TAILSCALE_SETUP[state]
    if (entry.command !== "") eq(entry.hint.indexOf(entry.command) !== -1, true)
  }
})

test("tailscaleSummary says whether public traffic is routed", () => {
  const prefs = Tailscale.tailscaleParsePrefs(PREFS)
  eq(Tailscale.tailscaleSummary(full(RUNNING), prefs), "Tailnet only · no exit node")
  eq(Tailscale.tailscaleSummary(full(EXIT), prefs), "Exit node · Zurich, Switzerland")
  eq(Tailscale.tailscaleSummary(full(EXIT), prefsWith("auto:any")), "Auto exit node · Zurich, Switzerland")
  // auto:any before tailscaled has picked: ExitNodeStatus is still null.
  eq(Tailscale.tailscaleSummary(full(constructed({ ExitNodeStatus: undefined })), prefsWith("auto:any")), "Auto exit node · choosing…")
  // An own node is named by host; one not in the cached list by its address.
  eq(Tailscale.tailscaleSummary(full(constructed({ ExitNodeStatus: { ID: "nHome", Online: true, TailscaleIPs: ["100.100.0.5/32"] } })), prefs), "Exit node · homeserver")
  eq(Tailscale.tailscaleSummary(Tailscale.tailscaleParseStatus(EXIT_NO_PEERS), prefs), "Exit node · 100.90.1.1")
  eq(Tailscale.tailscaleSummary(full(constructed({ ExitNodeStatus: undefined })), prefsWith("100.90.0.3")), "Exit node · Montreal, Canada · not routing yet")
  eq(Tailscale.tailscaleSummary(full(STOPPED), prefs), "Not connected")
  eq(Tailscale.tailscaleSummary(full(NEEDS_LOGIN), prefs), "Logged out")
  eq(Tailscale.tailscaleSummary(Tailscale.tailscaleParseStatus('{"BackendState":"Starting"}'), prefs), "Connecting…")
  eq(Tailscale.tailscaleSummary(Tailscale.tailscaleParseStatus('{"BackendState":"NeedsMachineAuth"}'), prefs), "Waiting for approval")
  eq(Tailscale.tailscaleSummary(Tailscale.tailscaleParseStatus('{"BackendState":"InUseOtherUser"}'), prefs), "In use by another user")
  // Prefs not read yet: the status alone still says something true.
  eq(Tailscale.tailscaleSummary(full(RUNNING), null), "Tailnet only · no exit node")
})

test("tailscaleConnecting is Starting only", () => {
  eq(Tailscale.tailscaleConnecting(Tailscale.tailscaleParseStatus('{"BackendState":"Starting"}')), true)
  eq(Tailscale.tailscaleConnecting(full(RUNNING)), false)
  eq(Tailscale.tailscaleConnected(Tailscale.tailscaleParseStatus('{"BackendState":"Starting"}')), false)
})

test("tailscaleDetails shows the tailnet, this device and the exit node while up", () => {
  eq(Tailscale.tailscaleDetails(full(RUNNING)), [
    { label: "Tailnet", value: "user@example.com" },
    { label: "This device", value: "host-7 · 100.64.0.1" }
  ])
  eq(Tailscale.tailscaleDetails(full(EXIT))[2], { label: "Exit node", value: "Zurich, Switzerland" })
  eq(Tailscale.tailscaleDetails(full(STOPPED)), [])
})

test("tailscaleDetails warns about an offline exit node and lists health issues", () => {
  const rows = Tailscale.tailscaleDetails(full(constructed({
    ExitNodeStatus: { ID: "nCH1", Online: false, TailscaleIPs: ["100.90.1.1/32"] },
    Health: ["Tailscale could not connect to the 'Frankfurt' relay server."]
  })))
  eq(rows[2], { label: "Exit node", value: "Zurich, Switzerland · offline, no internet" })
  eq(rows[3], { label: "Health", value: "Tailscale could not connect to the 'Frankfurt' relay server." })
})

test("tailscaleTargets offers only the tailnet when nothing is an exit node", () => {
  const targets = Tailscale.tailscaleTargets(full(RUNNING), [], "")
  eq(targets.map(t => t.key), ["tailnet"])
  eq(targets[0].args, [""])
  eq(Tailscale.tailscaleTargets(Tailscale.tailscaleParseStatus(""), [], "").map(t => t.key), ["tailnet"])
})

test("tailscaleTargets groups located exit nodes by country and lists own nodes", () => {
  const targets = Tailscale.tailscaleTargets(full(EXIT), [], "")
  eq(targets.map(t => t.key), ["tailnet", "auto", "country:CA", "country:DE", "country:CH", "node:nHome", "node:nOld"])
  const byKey = Object.fromEntries(targets.map(t => [t.key, t]))
  eq(byKey.auto.args, ["auto:any"])
  // Online, then highest Priority: the offline 200 loses to Montreal's 150.
  eq(byKey["country:CA"], { key: "country:CA", label: "Canada", detail: "CA · 2 cities", glyph: Shared.GLYPH_VPN, args: ["100.90.0.3"] })
  // Equal priority: the first host name, though the map lists it second.
  eq(byKey["country:CH"].args, ["100.90.1.1"])
  eq(byKey["country:CH"].detail, "CH · 1 city")
  // Nothing online in Germany: blocked, and nothing to pass.
  eq(byKey["country:DE"].blocked, true)
  eq(byKey["country:DE"].args, [])
  eq(byKey["country:DE"].detail, "DE · 1 city · offline")
  eq(byKey["node:nHome"], { key: "node:nHome", label: "homeserver", detail: "linux", glyph: Tailscale.TAILSCALE_GLYPH_NODE, args: ["100.100.0.5"] })
  eq(byKey["node:nOld"].blocked, true)
  eq(byKey["node:nOld"].args, [])
  eq(byKey["node:nOld"].detail, "windows · offline")
  eq(byKey["country:CA"].blocked, undefined)
})

test("tailscaleTargets pins favourite countries and filters by city and host", () => {
  const status = full(EXIT)
  const favorites = Shared.favoriteCodes("ch, de")
  eq(Tailscale.tailscaleTargets(status, favorites, "").map(t => t.key),
    ["tailnet", "auto", "country:DE", "country:CH", "country:CA", "node:nHome", "node:nOld"])
  // Filtering: the tailnet and auto rows stay; pinning is off while typing.
  eq(Tailscale.tailscaleTargets(status, favorites, "zurich").map(t => t.key), ["tailnet", "auto", "country:CH"])
  eq(Tailscale.tailscaleTargets(status, [], "yul").map(t => t.key), ["tailnet", "auto", "country:CA"])
  eq(Tailscale.tailscaleTargets(status, [], "ca-yvr").map(t => t.key), ["tailnet", "auto", "country:CA"])
  eq(Tailscale.tailscaleTargets(status, [], "HOME").map(t => t.key), ["tailnet", "auto", "node:nHome"])
  eq(Tailscale.tailscaleTargets(status, [], "windows").map(t => t.key), ["tailnet", "auto", "node:nOld"])
})

test("tailscaleCurrentKey ticks what is in use", () => {
  const prefs = Tailscale.tailscaleParsePrefs(PREFS)
  eq(Tailscale.tailscaleCurrentKey(full(STOPPED), prefs), "")
  eq(Tailscale.tailscaleCurrentKey(Tailscale.tailscaleParseStatus('{"BackendState":"Starting"}'), prefs), "")
  eq(Tailscale.tailscaleCurrentKey(full(RUNNING), prefs), "tailnet")
  eq(Tailscale.tailscaleCurrentKey(full(RUNNING), null), "tailnet")
  eq(Tailscale.tailscaleCurrentKey(full(EXIT), prefs), "country:CH")
  // auto:any ticks the auto row even once a node is chosen.
  eq(Tailscale.tailscaleCurrentKey(full(EXIT), prefsWith("auto:any")), "auto")
  eq(Tailscale.tailscaleCurrentKey(full(constructed({ ExitNodeStatus: { ID: "nHome", Online: true, TailscaleIPs: ["100.100.0.5/32"] } })), prefs), "node:nHome")
  // Set but not routing yet: the row the prefs name.
  eq(Tailscale.tailscaleCurrentKey(full(constructed({ ExitNodeStatus: undefined })), prefsWith("100.100.0.5")), "node:nHome")
  // An exit node the cached list does not know ticks nothing rather than a wrong row.
  eq(Tailscale.tailscaleCurrentKey(Tailscale.tailscaleParseStatus(EXIT_NO_PEERS), prefs), "")
})

test("tailscaleExitNodeArgs resolves each row from the current status", () => {
  const status = full(EXIT)
  const targets = Tailscale.tailscaleTargets(status, [], "")
  const byKey = Object.fromEntries(targets.map(t => [t.key, t]))
  eq(Tailscale.tailscaleExitNodeArgs(byKey.tailnet, status), ["set", "--exit-node="])
  eq(Tailscale.tailscaleExitNodeArgs(byKey.auto, status), ["set", "--exit-node=auto:any"])
  eq(Tailscale.tailscaleExitNodeArgs(byKey["country:CA"], status), ["set", "--exit-node=100.90.0.3"])
  eq(Tailscale.tailscaleExitNodeArgs(byKey["node:nHome"], status), ["set", "--exit-node=100.100.0.5"])
  // Blocked rows are refused, with a reason.
  eq(Tailscale.tailscaleExitNodeArgs(byKey["country:DE"], status), null)
  eq(Tailscale.tailscaleExitNodeArgs(byKey["node:nOld"], status), null)
  eq(Tailscale.tailscaleRefusal(byKey["country:DE"]), "Germany has no exit node online right now")
  // So is auto, with no exit node to pick.
  eq(Tailscale.tailscaleExitNodeArgs({ key: "auto" }, full(RUNNING)), null)
})

test("never pass an address that is not from an ExitNodeOption peer", () => {
  const status = full(EXIT)
  const allowed = status.exitNodes.filter(n => n.online).map(n => n.ipv4)
  for (const target of Tailscale.tailscaleTargets(status, [], "")) {
    const args = Tailscale.tailscaleExitNodeArgs(target, status)
    if (args === null) continue
    const value = args[1].replace("--exit-node=", "")
    eq([target.key, value === "" || value === "auto:any" || allowed.includes(value)], [target.key, true])
  }
  // A peer that is not an exit node, a forged address, a stale row whose node
  // is gone, an unknown key: all refused. The row's own args are never trusted.
  eq(Tailscale.tailscaleExitNodeArgs({ key: "node:nLaptop", args: ["100.100.0.9"] }, status), null)
  eq(Tailscale.tailscaleExitNodeArgs({ key: "country:CH", args: ["1.2.3.4"] }, status), ["set", "--exit-node=100.90.1.1"])
  eq(Tailscale.tailscaleExitNodeArgs({ key: "country:FR", args: ["100.90.9.9"] }, status), null)
  eq(Tailscale.tailscaleExitNodeArgs({ key: "node:nHome", args: ["100.100.0.5"] }, full(RUNNING)), null)
  eq(Tailscale.tailscaleExitNodeArgs({ key: "100.100.0.5" }, status), null)
  eq(Tailscale.tailscaleExitNodeArgs(null, status), null)
  eq(status.exitNodes.some(n => n.ipv4 === "100.100.0.9"), false)
})

test("tailscaleNeedsFullRead asks for peers only when the cached list falls short", () => {
  const known = full(EXIT)
  const poll = raw => Tailscale.tailscaleStatusResult(0, raw, "", known, false).status
  // Nothing read yet.
  eq(Tailscale.tailscaleNeedsFullRead(undefined, Tailscale.tailscaleStatusResult(0, RUNNING, "", undefined, false).status), true)
  // Same exit node, already listed.
  eq(Tailscale.tailscaleNeedsFullRead(known, poll(EXIT_NO_PEERS)), false)
  // Switched (from a terminal) to a node the list does not have.
  const elsewhere = poll(constructed({ Peer: undefined, ExitNodeStatus: { ID: "nNew", Online: true, TailscaleIPs: ["100.90.5.5/32"] } }))
  eq(Tailscale.tailscaleNeedsFullRead(known, elsewhere), true)
  // ...but once a full read also lacked it, it does not ask every poll.
  const lacking = full(constructed({ ExitNodeStatus: { ID: "nNew", Online: true, TailscaleIPs: ["100.90.5.5/32"] } }))
  eq(Tailscale.tailscaleNeedsFullRead(lacking, Tailscale.tailscaleStatusResult(0, EXIT_NO_PEERS.replace(/nCH1/g, "nNew"), "", lacking, false).status), false)
  // Came up since the last reading.
  const stopped = full(STOPPED)
  eq(Tailscale.tailscaleNeedsFullRead(stopped, Tailscale.tailscaleStatusResult(0, RUNNING, "", stopped, false).status), true)
  eq(Tailscale.tailscaleNeedsFullRead(known, Tailscale.tailscaleParseStatus("")), false)
})

test("tailscaleCommandFailed trusts the Access denied text over the exit code", () => {
  eq(Tailscale.tailscaleCommandFailed(0, ""), false)
  eq(Tailscale.tailscaleCommandFailed(1, ""), true)
  eq(Tailscale.tailscaleCommandFailed(1, DENIED_UP), true)
  // `switch --list` refuses with exit 0.
  eq(Tailscale.tailscaleCommandFailed(0, DENIED_SWITCH), true)
  // `down` while already down is not a failure.
  eq(Tailscale.tailscaleCommandFailed(0, "Tailscale was already stopped."), false)
})

test("tailscaleDescribeFailure names the fix", () => {
  eq(Tailscale.tailscaleDescribeFailure(DENIED_UP, "x"),
    "Tailscale refused: this user may not change its settings. Allow it once with: sudo tailscale set --operator=$USER")
  eq(Tailscale.tailscaleDescribeFailure(DENIED_SWITCH, "x"), Tailscale.TAILSCALE_SETUP.operator.failure)
  eq(Tailscale.tailscaleDescribeFailure(DAEMON_DOWN, "x"), "tailscaled is not running. Start it with: sudo systemctl enable --now tailscaled")
  eq(Tailscale.tailscaleDescribeFailure(DAEMON_DOWN_GET, "x"), Tailscale.TAILSCALE_SETUP.daemon.failure)
  eq(Tailscale.tailscaleDescribeFailure(UP_LOGGED_OUT, "x"), "Tailscale is logged out. Run: sudo tailscale login --operator=$USER")
  eq(Tailscale.tailscaleDescribeFailure(BAD_EXIT, "x"), BAD_EXIT)
  eq(Tailscale.tailscaleDescribeFailure("", "Tailscale command failed"), "Tailscale command failed")
})

test("tailscaleDaemonUnreachable matches tailscale's own messages only", () => {
  eq(Tailscale.tailscaleDaemonUnreachable(DAEMON_DOWN), true)
  eq(Tailscale.tailscaleDaemonUnreachable(DAEMON_DOWN_GET), true)
  eq(Tailscale.tailscaleDaemonUnreachable(DAEMON_DOWN_NO_PROCESS), true)
  eq(Tailscale.tailscaleDescribeFailure(DAEMON_DOWN_NO_PROCESS, "x"), Tailscale.TAILSCALE_SETUP.daemon.failure)
  eq(Tailscale.tailscaleStatusResult(1, "", DAEMON_DOWN_NO_PROCESS, undefined, true).daemonDown, true)
  eq(Tailscale.tailscaleDaemonUnreachable(BAD_EXIT), false)
  eq(Tailscale.tailscaleDaemonUnreachable(DENIED_UP), false)
})

// Every BackendState, plus one tailscaled may add later and a status never read.
const STATE_CASES = {
  NoState: { up: false, after: "refuse", failure: "login" },
  InUseOtherUser: { up: false, after: "refuse", failure: "otherUser" },
  NeedsLogin: { up: false, after: "refuse", failure: "login" },
  NeedsMachineAuth: { up: false, after: "refuse", failure: "machineAuth" },
  Stopped: { up: true, after: "up" },
  Starting: { up: true, after: "done" },
  Running: { up: true, after: "done" },
  Hibernating: { up: true, after: "up" }
}
const stateStatus = state => Tailscale.tailscaleParseStatus(JSON.stringify({ BackendState: state }))

test("tailscaleUpAllowed never lets `up` near a logged-out daemon", () => {
  for (const state of Object.keys(STATE_CASES)) {
    eq([state, Tailscale.tailscaleUpAllowed(stateStatus(state))], [state, STATE_CASES[state].up])
  }
  eq(Tailscale.tailscaleUpAllowed(Tailscale.tailscaleParseStatus("")), false)
  eq(Tailscale.tailscaleUpAllowed(null), false)
})

test("tailscaleAfterExitNode decides what follows a successful set", () => {
  for (const state of Object.keys(STATE_CASES)) {
    eq([state, Tailscale.tailscaleAfterExitNode(stateStatus(state))], [state, STATE_CASES[state].after])
  }
  eq(Tailscale.tailscaleAfterExitNode(Tailscale.tailscaleParseStatus("")), "refuse")
})

test("tailscaleSetupFailure gives the refusal its reason", () => {
  for (const state of Object.keys(STATE_CASES)) {
    const wanted = STATE_CASES[state].failure
    if (!wanted) continue
    eq([state, Tailscale.tailscaleSetupFailure({ present: true, status: stateStatus(state) })],
      [state, Tailscale.TAILSCALE_SETUP[wanted].failure])
  }
  // Never read: the daemon when that is known, else logged out.
  const unread = Tailscale.tailscaleParseStatus("")
  eq(Tailscale.tailscaleSetupFailure({ present: true, status: unread, daemonDown: true }), Tailscale.TAILSCALE_SETUP.daemon.failure)
  eq(Tailscale.tailscaleSetupFailure({ present: true, status: unread }), Tailscale.TAILSCALE_SETUP.login.failure)
})

test("a status whose Health mentions Access denied still reads", () => {
  // Constructed: real output with one Health line that happens to hold the words.
  const raw = JSON.stringify(Object.assign(JSON.parse(STOPPED), { Health: ["Access denied by the DNS server at 192.0.2.53"] }))
  const result = Tailscale.tailscaleStatusResult(0, raw, "", undefined, true)
  eq(result.failed, false)
  eq(result.status.state, "Stopped")
  eq(result.status.health, ["Access denied by the DNS server at 192.0.2.53"])
  const prefs = JSON.stringify(Object.assign(JSON.parse(PREFS), { hostname: "access-denied-lab" }))
  eq(Tailscale.tailscalePrefsResult(0, prefs, "", undefined).loaded, true)
  // A refusal is not JSON, so it still fails, even with exit 0.
  eq(Tailscale.tailscaleStatusResult(0, DENIED_SWITCH, "", undefined, true).failed, true)
})

test("tailscaleStageFailed leaves a timed-out up to the settle polls", () => {
  eq(Tailscale.tailscaleStageFailed("up", 124, "\n"), false)
  // ...unless what it printed says why it never came up.
  eq(Tailscale.tailscaleStageFailed("up", 124, UP_LOGGED_OUT), true)
  eq(Tailscale.tailscaleStageFailed("up", 124, DENIED_UP), true)
  // Every other stage keeps its timeout as a failure.
  eq(Tailscale.tailscaleStageFailed("exit", 124, ""), true)
  eq(Tailscale.tailscaleStageFailed("down", 124, ""), true)
  eq(Tailscale.tailscaleStageFailed("up", 1, DENIED_UP), true)
  eq(Tailscale.tailscaleStageFailed("up", 0, ""), false)
  eq(Tailscale.tailscaleStageFailed("exit", 0, DENIED_SWITCH), true)
})
