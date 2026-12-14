import QtQuick
import Quickshell.Io
import "model/Shared.js" as Shared
import "model/OpenVpn3.js" as OpenVpn3

// OpenVPN 3 Linux backend, driven by the unprivileged `openvpn3` CLI.
// Implements the backend contract documented in VpnController.qml.
//
// This is the backend for profiles that log in through the browser — OpenVPN
// Access Server with SAML/SSO, which NetworkManager's OpenVPN plugin cannot
// finish. `session-start` asks the server, learns a browser login is needed,
// opens the login page itself, prints "Session running, awaiting external
// authentication." and exits 0 — while the session waits in openvpn3's
// session manager until the login lands. So a successful start is not a
// connection: the session is polled until it reports "Client connected".
Item {
  id: root
  visible: false

  property var settings: ({})
  property string filter: ""

  readonly property string backendId: "openvpn3"
  readonly property string label: "OpenVPN 3"
  readonly property var installNames: ["OpenVPN 3"]
  readonly property string glyph: Shared.GLYPH_LOCK
  readonly property bool supportsFilter: false
  readonly property string filterPlaceholder: ""

  property var configs: []
  property var sessions: []
  property string actionStatus: ""
  property string lastError: ""

  property bool _present: false
  property bool _probed: false
  property bool _listed: false
  // The configs read's failure, carried into the sessions read that follows it,
  // and whether the last error on show came from a read rather than an action:
  // only that kind is cleared by the next good read, so a failed connect stays
  // on screen instead of vanishing under the refresh it triggers.
  property string _configsError: ""
  property bool _readFailed: false

  readonly property var profiles: OpenVpn3.buildOpenVpn3Profiles(configs, sessions)

  // A chip leading to an empty list is not drawn, as for NetworkManager and
  // AmneziaWG. A session counts even with no profile behind it, so a tunnel
  // that is up can always be taken down from here.
  readonly property bool detected: _present && profiles.length > 0
  readonly property string emptyText: "No profiles yet. Import one with: openvpn3 config-import --config <file.ovpn> --name <name> --persistent"
  readonly property string setupHint: _present && _listed && profiles.length === 0 ? emptyText : ""

  // -1 follows openvpn3, 0/1 while a start or disconnect is in flight.
  property int _desired: -1
  readonly property bool _connectedNow: OpenVpn3.activeOpenVpn3Profile(profiles) !== null
  readonly property bool connected: _desired === -1 ? _connectedNow : (_desired === 1)
  readonly property bool _working: actionProcess.running || chainTimer.running || _stage !== ""
  readonly property bool busy: _working || configsProcess.running || sessionsProcess.running
  readonly property string summary: OpenVpn3.openVpn3Summary(profiles)
  readonly property var details: OpenVpn3.openVpn3Details(profiles)
  readonly property var targets: OpenVpn3.openVpn3Targets(profiles)
  readonly property string currentKey: {
    var active = OpenVpn3.activeOpenVpn3Profile(profiles)
    return active ? "profile:" + active.name : ""
  }

  // "teardown" while existing sessions are being disconnected, "start" while
  // the picked profile's session is being started.
  property string _stage: ""
  property var _teardown: []
  property var _pendingTarget: null
  property string _authSessionPath: ""

  function detect(force) {
    if (presenceProcess.running) return
    if (_probed && force !== true) return
    presenceProcess.running = true
  }

  function refresh() {
    if (!_present || configsProcess.running || sessionsProcess.running) return
    configsProcess.running = true
  }

  function connectTo(target) {
    if (!detected || _working || !target) return

    // Starting another session would only open a second login next to the one
    // already waiting; bringing the waiting one back to the screen is what a
    // click on it means.
    if (target.state === "auth") {
      reopenSignIn(target)
      return
    }
    if (target.state === "connected") return
    if (target.configPath === "") {
      lastError = target.label + " has no imported profile to start"
      return
    }

    _desired = 1
    _pendingTarget = target
    lastError = ""
    actionStatus = "Connecting to " + target.label + "…"
    // openvpn3 runs as many sessions as it is asked to. Picking a profile is
    // never a request for two, so whatever is up, waiting or failed goes first.
    _teardown = OpenVpn3.openVpn3SessionPaths(profiles)
    nextStep()
  }

  function disconnect() {
    if (!_present || _working) return
    var paths = OpenVpn3.openVpn3SessionPaths(profiles)
    if (paths.length === 0) return
    _desired = 0
    _pendingTarget = null
    lastError = ""
    actionStatus = "Disconnecting…"
    _teardown = paths
    nextStep()
  }

  function toggleConnection() {
    if (connected) {
      disconnect()
      return
    }
    var pending = OpenVpn3.pendingOpenVpn3Profile(profiles)
    if (pending) {
      reopenSignIn({ label: pending.name, sessionPath: pending.session.path })
      return
    }
    if (configs.length === 1) {
      connectTo(targets.filter(function(target) { return !target.external })[0])
      return
    }
    actionStatus = configs.length === 0 ? emptyText : "Pick a profile below"
    actionStatusTimer.restart()
  }

  function reopenSignIn(target) {
    if (authProcess.running) return
    _authSessionPath = target.sessionPath
    lastError = ""
    actionStatus = "Opening the sign-in page for " + target.label + "…"
    authProcess.running = true
  }

  function nextStep() {
    if (_teardown.length > 0) {
      var path = _teardown[0]
      _teardown = _teardown.slice(1)
      _stage = "teardown"
      actionProcess.command = ["openvpn3", "session-manage", "--path", path, "--disconnect"]
      actionProcess.running = true
      return
    }
    if (_pendingTarget) {
      _stage = "start"
      actionProcess.command = ["openvpn3", "session-start", "--config-path", _pendingTarget.configPath]
      actionProcess.running = true
      return
    }
    _stage = ""
  }

  Timer {
    id: actionStatusTimer
    interval: 2600
    repeat: false
    onTriggered: root.actionStatus = ""
  }

  // Starting the next command from inside onExited would re-enter the process
  // that is still finishing, so each step hops through the event loop first.
  Timer {
    id: chainTimer
    interval: 0
    repeat: false
    onTriggered: root.nextStep()
  }

  // A tunnel comes up a second or two after session-start returns. A browser
  // login takes as long as the person takes, so polling carries on while one
  // is waiting — for up to two minutes — rather than leaving the panel on
  // "sign in" until the next regular refresh. The optimistic state lapses at
  // the usual ten seconds either way: a login nobody finished is not a tunnel.
  Timer {
    id: settleTimer
    property int ticks: 0
    interval: 1000
    repeat: true
    running: false
    onTriggered: {
      settleTimer.ticks += 1
      root.refresh()
      if (settleTimer.ticks === 10) root._desired = -1
      var waiting = OpenVpn3.pendingOpenVpn3Profile(root.profiles) !== null
      if ((settleTimer.ticks >= 10 && !waiting) || settleTimer.ticks >= 120) {
        settleTimer.ticks = 0
        settleTimer.running = false
      }
    }
  }

  Process {
    id: presenceProcess
    command: ["omarchy-cmd-present", "openvpn3"]
    running: true
    onExited: function(exitCode) {
      root._present = exitCode === 0
      root._probed = true
      // `detected` depends on the profile list, so the probe lists once, the
      // way NetworkManager and AmneziaWG do — otherwise a backend hidden at
      // startup could never appear in the settings view to be switched back on.
      if (root._present) root.refresh()
    }
  }

  Process {
    id: configsProcess
    running: false
    command: ["openvpn3", "configs-list", "--json"]
    stdout: StdioCollector { id: configsStdout; waitForEnd: true }
    stderr: StdioCollector { id: configsStderr; waitForEnd: true }
    onExited: function(exitCode) {
      var parsed = exitCode === 0 ? OpenVpn3.parseOpenVpn3Configs(String(configsStdout.text || "")) : null
      // Stale, not empty: an empty list would hide the chip, and with it the
      // only control for a tunnel that may still be up.
      if (parsed !== null) root.configs = parsed
      root._configsError = parsed === null
        ? OpenVpn3.describeOpenVpn3Failure(String(configsStderr.text || ""), "Could not list OpenVPN 3 profiles")
        : ""
      sessionsProcess.running = true
    }
  }

  Process {
    id: sessionsProcess
    running: false
    command: ["openvpn3", "sessions-list"]
    stdout: StdioCollector { id: sessionsStdout; waitForEnd: true }
    stderr: StdioCollector { id: sessionsStderr; waitForEnd: true }
    onExited: function(exitCode) {
      root._listed = true
      var parsed = exitCode === 0 ? OpenVpn3.parseOpenVpn3Sessions(String(sessionsStdout.text || "")) : null
      if (parsed !== null) root.sessions = parsed
      var readError = parsed === null
        ? OpenVpn3.describeOpenVpn3Failure(String(sessionsStderr.text || ""), "Could not read OpenVPN 3 sessions")
        : root._configsError
      if (readError !== "") root.lastError = readError
      else if (root._readFailed) root.lastError = ""
      root._readFailed = readError !== ""
      if (parsed === null) return
      if (root._desired !== -1 && root._connectedNow === (root._desired === 1)) root._desired = -1
    }
  }

  // The login URL lives with the session, not with session-start's output, so
  // a tab closed halfway through can be opened again for as long as the
  // session waits.
  Process {
    id: authProcess
    running: false
    command: ["openvpn3", "session-auth"]
    stdout: StdioCollector { id: authStdout; waitForEnd: true }
    onExited: function(exitCode) {
      var requests = exitCode === 0 ? OpenVpn3.parseOpenVpn3AuthRequests(String(authStdout.text || "")) : []
      var url = OpenVpn3.openVpn3AuthUrlFor(requests, root._authSessionPath)
      root._authSessionPath = ""
      if (url === "") {
        root.actionStatus = ""
        root.lastError = "openvpn3 has no sign-in page waiting for this session"
        return
      }
      Qt.openUrlExternally(url)
      root.actionStatus = "Finish signing in from your browser"
      actionStatusTimer.restart()
      settleTimer.ticks = 0
      settleTimer.restart()
    }
  }

  Process {
    id: actionProcess
    running: false
    command: []
    stdout: StdioCollector { id: actionStdout; waitForEnd: true }
    stderr: StdioCollector { id: actionStderr; waitForEnd: true }
    onExited: function(exitCode) {
      var output = String(actionStdout.text || "") + "\n" + String(actionStderr.text || "")
      var stage = root._stage
      root._stage = ""

      if (exitCode !== 0) {
        var name = root._pendingTarget ? root._pendingTarget.label : "the session"
        var fallback = stage === "start" ? "Could not start " + name : "Could not disconnect " + name
        root.lastError = OpenVpn3.describeOpenVpn3Failure(output, fallback)
      }

      // A session that refused to come down is not a reason to swallow the
      // connect that was asked for, so the chain carries on regardless.
      if (stage === "teardown" && (root._teardown.length > 0 || root._pendingTarget)) {
        chainTimer.restart()
        return
      }

      if (exitCode !== 0) root._desired = -1
      root._pendingTarget = null
      root.actionStatus = ""
      settleTimer.ticks = 0
      settleTimer.restart()
      root.refresh()
    }
  }
}
