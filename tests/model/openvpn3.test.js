// OpenVPN 3 Linux: profiles from `configs-list --json`, sessions from
// `sessions-list`, pending browser logins from `session-auth`. The fixtures are
// openvpn3 v27.2 output against an OpenVPN Access Server profile that logs in
// through SAML in the browser, with the owner, server address and auth URL
// replaced and the spacing left exactly as printed.
const { test, eq, OpenVpn3 } = require("../harness.js")

const CONFIGS_JSON = [
  "{",
  '\t"/net/openvpn/v3/configuration/3a562602x4322x473dxaed1x41f1170c7892" : ',
  "\t{",
  '\t\t"acl" : ',
  "\t\t{",
  '\t\t\t"locked_down" : false,',
  '\t\t\t"owner" : "alice",',
  '\t\t\t"public_access" : false',
  "\t\t},",
  '\t\t"dco" : false,',
  '\t\t"imported" : "2026-12-14 12:21:47",',
  '\t\t"imported_tstamp" : 1797243707,',
  '\t\t"lastused" : "",',
  '\t\t"lastused_tstamp" : 0,',
  '\t\t"name" : "VPN Staging",',
  '\t\t"transfer_owner_session" : false,',
  '\t\t"use_count" : 0,',
  '\t\t"valid" : true',
  "\t},",
  '\t"/net/openvpn/v3/configuration/5d369171x1d95x428ax93aexd024250f6d87" : ',
  "\t{",
  '\t\t"name" : "VPN Prod",',
  '\t\t"use_count" : 1,',
  '\t\t"valid" : true',
  "\t},",
  '\t"/net/openvpn/v3/configuration/dfb032b6xd5dbx4c96xaae8xcd18e20e1302" : ',
  "\t{",
  '\t\t"name" : "VPN EU",',
  '\t\t"use_count" : 0,',
  '\t\t"valid" : true',
  "\t}",
  "}"
].join("\n")

const PROD = "/net/openvpn/v3/configuration/5d369171x1d95x428ax93aexd024250f6d87"
const EU = "/net/openvpn/v3/configuration/dfb032b6xd5dbx4c96xaae8xcd18e20e1302"
const STAGING = "/net/openvpn/v3/configuration/3a562602x4322x473dxaed1x41f1170c7892"

const SESSIONS_CONNECTED = [
  "-----------------------------------------------------------------------------",
  "        Path: /net/openvpn/v3/sessions/79e14b0as4eb6s4f43s8d71s5185388b361a",
  "     Created: 2026-12-14 12:23:26                       PID: 439915",
  "       Owner: alice                                  Device: tun0",
  " Config name: VPN Prod",
  "Connected to: udp:203.0.113.10:1194",
  "      Status: Connection, Client connected",
  "-----------------------------------------------------------------------------",
  ""
].join("\n")

// The same layout while the login is still open in the browser: no device yet,
// no "Connected to" line, and a Device key with nothing after it.
const SESSIONS_AWAITING_LOGIN = [
  "-----------------------------------------------------------------------------",
  "        Path: /net/openvpn/v3/sessions/6fc0f430s9e00s4e07sb676s6046f9763a35",
  "     Created: 2026-12-14 12:25:17                       PID: 446683",
  "       Owner: alice                                  Device: ",
  " Config name: VPN EU",
  "      Status: Web authentication required to connect",
  "-----------------------------------------------------------------------------",
  ""
].join("\n")

const SESSION_AUTH = [
  "-----------------------------------------------------------------------------",
  "        Path: /net/openvpn/v3/sessions/6fc0f430s9e00s4e07sb676s6046f9763a35",
  "Auth Request: 446683",
  "     Created: 2026-12-14 12:25:17",
  " Config name: VPN EU",
  " Auth status: On-going web authentication",
  "    Auth URL: https://vpn.example.com/saml/login?state=Zm9vYmFy",
  "-----------------------------------------------------------------------------",
  ""
].join("\n")

const CONNECTED_PATH = "/net/openvpn/v3/sessions/79e14b0as4eb6s4f43s8d71s5185388b361a"
const PENDING_PATH = "/net/openvpn/v3/sessions/6fc0f430s9e00s4e07sb676s6046f9763a35"

function configs() {
  return OpenVpn3.parseOpenVpn3Configs(CONFIGS_JSON)
}

test("parseOpenVpn3Configs keys each profile by its D-Bus path, sorted by name", () => {
  eq(configs(), [
    { path: EU, name: "VPN EU" },
    { path: PROD, name: "VPN Prod" },
    { path: STAGING, name: "VPN Staging" }
  ])
})

test("parseOpenVpn3Configs returns null for output that is not the profile object", () => {
  eq(OpenVpn3.parseOpenVpn3Configs(""), null)
  eq(OpenVpn3.parseOpenVpn3Configs("Could not connect to net.openvpn.v3.configuration"), null)
  eq(OpenVpn3.parseOpenVpn3Configs("[]"), null)
  eq(OpenVpn3.parseOpenVpn3Configs("{}"), [])
})

test("parseOpenVpn3Sessions reads a connected session, two-field lines included", () => {
  eq(OpenVpn3.parseOpenVpn3Sessions(SESSIONS_CONNECTED), [{
    path: CONNECTED_PATH,
    config: "VPN Prod",
    status: "Connection, Client connected",
    state: "connected",
    device: "tun0",
    remote: "udp:203.0.113.10:1194",
    created: "2026-12-14 12:23:26"
  }])
})

test("parseOpenVpn3Sessions reads a session waiting for its browser login", () => {
  const [session] = OpenVpn3.parseOpenVpn3Sessions(SESSIONS_AWAITING_LOGIN)
  eq(session.state, "auth")
  eq(session.device, "")
  eq(session.remote, "")
  eq(session.config, "VPN EU")
})

test("parseOpenVpn3Sessions tells no sessions apart from an unreadable answer", () => {
  eq(OpenVpn3.parseOpenVpn3Sessions("No sessions available\n"), [])
  eq(OpenVpn3.parseOpenVpn3Sessions(""), null)
  eq(OpenVpn3.parseOpenVpn3Sessions("** ERROR ** Could not connect to net.openvpn.v3.sessions"), null)
})

test("openVpn3SessionState only calls a session connected when the client is", () => {
  eq(OpenVpn3.openVpn3SessionState("Connection, Client connected"), "connected")
  eq(OpenVpn3.openVpn3SessionState("Web authentication required to connect"), "auth")
  eq(OpenVpn3.openVpn3SessionState("Connection, Client connecting"), "connecting")
  eq(OpenVpn3.openVpn3SessionState("Connection, Client disconnected"), "down")
  eq(OpenVpn3.openVpn3SessionState("Connection, Client connection failed"), "down")
  eq(OpenVpn3.openVpn3SessionState("Connection, Authentication failed"), "down")
})

test("parseOpenVpn3AuthRequests finds the URL that finishes a pending login", () => {
  const requests = OpenVpn3.parseOpenVpn3AuthRequests(SESSION_AUTH)
  eq(requests, [{ path: PENDING_PATH, config: "VPN EU", url: "https://vpn.example.com/saml/login?state=Zm9vYmFy" }])
  eq(OpenVpn3.openVpn3AuthUrlFor(requests, PENDING_PATH), "https://vpn.example.com/saml/login?state=Zm9vYmFy")
  eq(OpenVpn3.openVpn3AuthUrlFor(requests, CONNECTED_PATH), "")
  eq(OpenVpn3.parseOpenVpn3AuthRequests("No sessions requires authentication interaction\n"), [])
})

test("parseOpenVpn3AuthRequests drops anything but an https URL", () => {
  for (const url of ["http://vpn.example.com/login", "file:///etc/passwd", "javascript:alert(1)"]) {
    eq(OpenVpn3.parseOpenVpn3AuthRequests(SESSION_AUTH.replace("https://vpn.example.com/saml/login?state=Zm9vYmFy", url)), [])
  }
})

test("buildOpenVpn3Profiles attaches each session to its profile", () => {
  const sessions = OpenVpn3.parseOpenVpn3Sessions(SESSIONS_CONNECTED)
  const profiles = OpenVpn3.buildOpenVpn3Profiles(configs(), sessions)
  eq(profiles.map(p => [p.name, p.session ? p.session.state : null, p.external]), [
    ["VPN EU", null, false],
    ["VPN Prod", "connected", false],
    ["VPN Staging", null, false]
  ])
  eq(OpenVpn3.activeOpenVpn3Profile(profiles).name, "VPN Prod")
  eq(OpenVpn3.pendingOpenVpn3Profile(profiles), null)
})

test("buildOpenVpn3Profiles keeps a row for a session whose profile is gone", () => {
  const sessions = OpenVpn3.parseOpenVpn3Sessions(SESSIONS_CONNECTED)
  const profiles = OpenVpn3.buildOpenVpn3Profiles([], sessions)
  eq(profiles.length, 1)
  eq(profiles[0].external, true)
  eq(profiles[0].name, "VPN Prod")
  eq(OpenVpn3.openVpn3SessionPaths(profiles), [CONNECTED_PATH])
})

test("openVpn3Targets and summary describe a login still open in the browser", () => {
  const profiles = OpenVpn3.buildOpenVpn3Profiles(configs(), OpenVpn3.parseOpenVpn3Sessions(SESSIONS_AWAITING_LOGIN))
  const eu = OpenVpn3.openVpn3Targets(profiles).find(t => t.label === "VPN EU")
  eq(eu.key, "profile:VPN EU")
  eq(eu.state, "auth")
  eq(eu.sessionPath, PENDING_PATH)
  eq(eu.configPath, EU)
  eq(OpenVpn3.openVpn3Summary(profiles), "Sign in from your browser to connect VPN EU")
  // Waiting for a login is not a tunnel: no detail rows, nothing to check.
  eq(OpenVpn3.openVpn3Details(profiles), [])
  eq(OpenVpn3.activeOpenVpn3Profile(profiles), null)
})

test("openVpn3Details describes the connected session", () => {
  const profiles = OpenVpn3.buildOpenVpn3Profiles(configs(), OpenVpn3.parseOpenVpn3Sessions(SESSIONS_CONNECTED))
  eq(OpenVpn3.openVpn3Summary(profiles), "VPN Prod")
  eq(OpenVpn3.openVpn3Details(profiles).map(row => [row.label, row.value]), [
    ["Profile", "VPN Prod"],
    ["Server", "203.0.113.10:1194 · UDP"],
    ["Interface", "tun0"],
    ["Connected since", "2026-12-14 12:23:26"],
    ["Managed by", "openvpn3"]
  ])
})

test("describeOpenVpn3Failure skips the statistics block a disconnect prints", () => {
  const output = [
    "Initiated session shutdown.",
    "",
    "Connection statistics:",
    "     BYTES_IN..................213468",
    "     BYTES_OUT.................107537",
    ""
  ].join("\n")
  eq(OpenVpn3.describeOpenVpn3Failure(output, "fallback"), "Initiated session shutdown.")
  eq(OpenVpn3.describeOpenVpn3Failure("", "fallback"), "fallback")
})
