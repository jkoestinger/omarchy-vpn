import QtQuick
import Quickshell.Io
import "model/Shared.js" as Shared
import "model/Tailscale.js" as Tailscale

// Tailscale backend, driven by the `tailscale` CLI talking to `tailscaled`.
// Implements the backend contract documented in VpnController.qml.
//
// "Connected" means Tailscale is up, i.e. this machine is on the tailnet. The
// targets pick the exit node, which is what decides whether public traffic is
// routed too; the summary spells that out.
//
// Exclusivity cuts both ways here: connecting another tool runs `tailscale
// down`, which also drops tailnet access (SSH to a home server and the like).
// That is the contract working as designed — two tunnels fighting over the
// default route is what it exists to prevent.
//
// `tailscale` is a Go binary that answers in milliseconds, so every refresh
// reads status and prefs. Only the peer list is rationed: with Mullvad exit
// nodes it runs to hundreds of entries, so the poll uses `--peers=false` and
// the full read happens when tailscaleNeedsFullRead says so, on detect(force),
// and after the widget's own connect or disconnect.
Item {
  id: root
  visible: false

  property var settings: ({})
  property string filter: ""

  readonly property string backendId: "tailscale"
  readonly property string label: "Tailscale"
  readonly property var installNames: ["Tailscale"]
  readonly property string glyph: Tailscale.TAILSCALE_GLYPH
  readonly property bool supportsFilter: true
  readonly property string filterPlaceholder: "Filter exit nodes — press / to search"

  property var status: Tailscale.tailscaleParseStatus("")
  property var prefs: Tailscale.tailscaleParsePrefs("")
  property string actionStatus: ""
  property string lastError: ""

  property bool _present: false
  property bool _probed: false
  property bool _daemonDown: false
  // The next status read fetches the peer list too; see the header.
  property bool _fullNext: true
  // Whether the read in flight is the full one, for tailscaleStatusResult.
  property bool _readingFull: false
  // The error a failed read raised, so the next good read clears that one and
  // not a connect or toggle refusal raised a second earlier.
  property string _readError: ""

  // Every call goes through `timeout`. `tailscale up` blocks forever while
  // logged out, and a wedged tailscaled socket would hang reads the same way;
  // either would hold `busy` and the process slot for the life of the shell.
  // tailscaleUpAllowed is the guard; this is the backstop.
  readonly property var _cli: ["timeout", "20", "tailscale"]

  readonly property bool detected: Tailscale.tailscaleDetected(_present, status)

  readonly property var _probe: ({
    present: _present,
    status: status,
    daemonDown: _daemonDown
  })
  readonly property string setupHint: Tailscale.tailscaleSetupHint(_probe)
  // What the panel runs in a terminal when that hint is clicked.
  readonly property string setupCommand: Tailscale.tailscaleSetupCommand(_probe)

  // Switches for the tool's own `set` flags, as tailscaled last reported them.
  readonly property var toggles: Shared.applyPendingToggles(Tailscale.tailscaleToggles(prefs), _pendingToggles)
  property var _pendingToggles: ({})
  // Which switch is in flight, so a refusal rolls back the right one.
  property string _toggleKey: ""
  // A `set` finished while a prefs read was already running, and that read may
  // have started before the `set` landed; one more read follows it, or the
  // stale answer leaves the switch pending until pendingTimer calls it failed.
  property bool _prefsAgain: false

  // Optimistic connection state so the switch flips the instant you click it.
  // -1 follows tailscaled, 0/1 while an up/down is still in flight.
  property int _desired: -1

  // Starting counts as up: tailscaled already wants to run, and the switch
  // should offer `down`, not another `up`.
  readonly property bool _live: Tailscale.tailscaleConnected(status) || Tailscale.tailscaleConnecting(status)
  readonly property bool connected: _desired === -1 ? _live : (_desired === 1)
  readonly property bool _working: commandProcess.running || chainTimer.running || _stage !== ""
  readonly property bool busy: _working || statusProcess.running
  readonly property string summary: Tailscale.tailscaleSummary(status, prefs)
  readonly property var details: Tailscale.tailscaleDetails(status)
  readonly property var favorites: Shared.favoriteCodes(setting("favoriteCountries", "CH,NL,US"))
  readonly property var targets: Tailscale.tailscaleTargets(status, favorites, filter)
  readonly property string currentKey: Tailscale.tailscaleCurrentKey(status, prefs)
  // "Tailnet only" is listed whatever the filter, so the list is never empty.
  readonly property string emptyText: ""

  // What connectTo() is in the middle of: "exit", then "up".
  property string _stage: ""
  property var _pendingTarget: null

  function setting(name, fallback) {
    var value = settings ? settings[name] : undefined
    return value === undefined || value === null ? fallback : value
  }

  // Presence, then one status read, since `detected` needs tailscaled's
  // answer and not just the binary. Never refresh(): a hidden backend gets
  // detect() alone. `force` is the user opening the panel or pressing r, so the
  // peer list is read in full on the next read too.
  function detect(force) {
    if (force === true) _fullNext = true
    if (presenceProcess.running) return
    if (_probed && force !== true) return
    presenceProcess.running = true
  }

  // Polls status whenever the CLI is present, detected or not: a first read
  // that failed, or a `sudo tailscale login` finished in a terminal, would
  // otherwise leave Tailscale off the chips until the panel is reopened.
  // Prefs are only worth reading once there is something to show them on.
  function refresh() {
    if (!_present) return
    readStatus()
    if (detected && !prefsProcess.running) prefsProcess.running = true
  }

  function readStatus() {
    if (statusProcess.running) return
    _readingFull = _fullNext
    statusProcess.command = _cli.concat(_readingFull ? ["status", "--json"] : ["status", "--json", "--peers=false"])
    statusProcess.running = true
  }

  // Two commands: `set --exit-node=` records the choice, and `up` brings
  // Tailscale online if it is not already. A refused `set` stops the chain, or
  // the panel would report the clicked exit node over whatever was set before.
  // The address comes from the current status, never the row; see
  // tailscaleExitNodeArgs.
  function connectTo(target) {
    if (!detected || _working || !target) return

    var args = Tailscale.tailscaleExitNodeArgs(target, status)
    if (args === null) {
      lastError = Tailscale.tailscaleRefusal(target)
      return
    }

    stopSettle()
    _desired = 1
    _pendingTarget = target
    lastError = ""
    actionStatus = "Connecting with " + target.label + "…"
    runStage("exit", args)
  }

  function disconnect() {
    if (!detected || _working) return
    stopSettle()
    _desired = 0
    lastError = ""
    actionStatus = "Disconnecting…"
    runStage("down", ["down"])
  }

  // Tailscale's own default: `up` with the stored prefs, exit node included.
  // Never `up` with flags, which must restate every setting or reset it.
  function toggleConnection() {
    if (connected) {
      disconnect()
      return
    }
    // `detected` implies tailscaleUpAllowed, so a logged-out daemon never
    // gets here.
    if (!detected || _working) return

    stopSettle()
    _desired = 1
    _pendingTarget = null
    lastError = ""
    actionStatus = "Connecting…"
    runStage("up", ["up"])
  }

  function setToggle(key, value) {
    if (!detected || toggleProcess.running) return

    var args = Tailscale.tailscaleToggleArgs(key, value)
    if (args.length === 0) return

    var pending = {}
    for (var name in _pendingToggles) pending[name] = _pendingToggles[name]
    pending[key] = value
    _pendingToggles = pending

    lastError = ""
    _toggleKey = key
    toggleProcess.command = _cli.concat(args)
    toggleProcess.running = true
    pendingTimer.restart()
  }

  function runStage(stage, args) {
    root._stage = stage
    commandProcess.command = _cli.concat(args)
    commandProcess.running = true
  }

  // The previous action's settle polls would otherwise reach their last tick
  // mid-command and reset `_desired`, flicking the switch back.
  function stopSettle() {
    settleTimer.running = false
    settleTimer.ticks = 0
  }

  function applyPrefs(parsed) {
    root.prefs = parsed
    // Drop the optimistic value only for the switches tailscaled now agrees
    // with, so a poll landing mid-flight cannot flick the others back.
    var pending = {}
    var changed = false
    for (var key in _pendingToggles) {
      if (parsed.seen[key] === true && parsed.values[key] === _pendingToggles[key]) changed = true
      else pending[key] = _pendingToggles[key]
    }
    if (changed) _pendingToggles = pending
  }

  function clearPending(key) {
    var pending = {}
    for (var name in _pendingToggles) {
      if (name !== key) pending[name] = _pendingToggles[name]
    }
    _pendingToggles = pending
  }

  // A `set` that exits clean but does not take would otherwise leave the
  // switch in the asked-for position, marked busy, indefinitely.
  Timer {
    id: pendingTimer
    interval: 10000
    repeat: false
    onTriggered: {
      if (Object.keys(root._pendingToggles).length === 0) return
      root._pendingToggles = ({})
      root.lastError = "Tailscale did not apply that setting."
    }
  }

  // `up` returns once tailscaled reports Running, but the exit node and peer
  // list settle a beat later, so poll for a little while before trusting the
  // answer — the same window WARP uses.
  Timer {
    id: settleTimer
    property int ticks: 0
    interval: 1000
    repeat: true
    running: false
    onTriggered: {
      settleTimer.ticks += 1
      root.refresh()
      if (settleTimer.ticks >= 10) {
        settleTimer.ticks = 0
        settleTimer.running = false
        root._desired = -1
      }
    }
  }

  // Starting the next command from inside onExited would re-enter the process
  // that is still finishing, so the chain hops through the event loop first.
  // A Timer rather than Qt.callLater because `_working` reads its `running`,
  // which covers the gap between the two commands.
  Timer {
    id: chainTimer
    interval: 0
    repeat: false
    onTriggered: root.runStage("up", ["up"])
  }

  Process {
    id: presenceProcess
    command: ["omarchy-cmd-present", "tailscale"]
    running: true
    onExited: function(exitCode) {
      root._present = exitCode === 0
      root._probed = true
      // The probe's status read. If refresh() already has one in flight it
      // answers the same question.
      if (root._present) root.readStatus()
    }
  }

  Process {
    id: statusProcess
    running: false
    command: []
    stdout: StdioCollector { id: statusStdout; waitForEnd: true }
    stderr: StdioCollector { id: statusStderr; waitForEnd: true }
    onExited: function(exitCode) {
      var full = root._readingFull
      var previous = root.status
      var result = Tailscale.tailscaleStatusResult(exitCode, statusStdout.text, statusStderr.text, previous, full)
      root.status = result.status
      root._daemonDown = result.daemonDown

      if (result.failed) {
        root._readError = Tailscale.tailscaleDescribeFailure(
          String(statusStdout.text || "") + "\n" + String(statusStderr.text || ""),
          "Could not read Tailscale status")
        root.lastError = root._readError
        return
      }

      if (root._readError !== "" && root.lastError === root._readError) root.lastError = ""
      root._readError = ""
      if (full) root._fullNext = false
      if (root._desired !== -1 && root._live === (root._desired === 1)) root._desired = -1
      // The probe's read can be what makes the backend detected, and the poll
      // that would read prefs ran before that; without this the switches and
      // the auto-exit-node summary would wait a whole interval.
      if (root.detected && !root.prefs.loaded && !prefsProcess.running) prefsProcess.running = true

      if (!full && Tailscale.tailscaleNeedsFullRead(previous, result.status)) {
        root._fullNext = true
        // Off this onExited first, as with chainTimer.
        Qt.callLater(root.readStatus)
      }
    }
  }

  Process {
    id: prefsProcess
    running: false
    command: root._cli.concat(["get", "--json"])
    stdout: StdioCollector { id: prefsStdout; waitForEnd: true }
    stderr: StdioCollector { id: prefsStderr; waitForEnd: true }
    onExited: function(exitCode) {
      var parsed = Tailscale.tailscalePrefsResult(exitCode, prefsStdout.text, prefsStderr.text, root.prefs)
      if (parsed !== root.prefs) root.applyPrefs(parsed)
      if (root._prefsAgain) {
        root._prefsAgain = false
        // Off this onExited first, as with chainTimer.
        Qt.callLater(function() { if (!prefsProcess.running) prefsProcess.running = true })
      }
    }
  }

  Process {
    id: toggleProcess
    running: false
    command: []
    stdout: StdioCollector { id: toggleStdout; waitForEnd: true }
    stderr: StdioCollector { id: toggleStderr; waitForEnd: true }
    onExited: function(exitCode) {
      var output = String(toggleStderr.text || "") + "\n" + String(toggleStdout.text || "")
      if (Tailscale.tailscaleCommandFailed(exitCode, output)) {
        root.lastError = Tailscale.tailscaleDescribeFailure(output, "Tailscale refused that setting")
        root.clearPending(root._toggleKey)
      }
      root._toggleKey = ""
      if (prefsProcess.running) root._prefsAgain = true
      else prefsProcess.running = true
    }
  }

  Process {
    id: commandProcess
    running: false
    command: []
    stdout: StdioCollector { id: commandStdout; waitForEnd: true }
    stderr: StdioCollector { id: commandStderr; waitForEnd: true }
    onExited: function(exitCode) {
      var output = String(commandStderr.text || "") + "\n" + String(commandStdout.text || "")
      var failed = Tailscale.tailscaleStageFailed(root._stage, exitCode, output)
      // `timeout` exits 124 and prints nothing of its own.
      var fallback = exitCode === 124 ? "Tailscale did not answer within 20 seconds" : "Tailscale command failed"

      if (root._stage === "exit") {
        if (failed) {
          var name = root._pendingTarget ? root._pendingTarget.label : "that exit node"
          fallback = "Tailscale rejected " + name
        } else {
          if (!prefsProcess.running) prefsProcess.running = true
          var next = Tailscale.tailscaleAfterExitNode(root.status)
          if (next === "up") {
            root._stage = ""
            chainTimer.restart()
            return
          }
          if (next === "refuse") {
            failed = true
            output = Tailscale.tailscaleSetupFailure(root._probe)
          }
        }
      }

      if (failed) {
        root._desired = -1
        root.lastError = Tailscale.tailscaleDescribeFailure(output, fallback)
      } else {
        root.lastError = ""
      }

      root._stage = ""
      root._pendingTarget = null
      root.actionStatus = ""
      // The peers may have changed under the action; read them in full once.
      root._fullNext = true
      settleTimer.ticks = 0
      settleTimer.restart()
      root.refresh()
    }
  }
}
