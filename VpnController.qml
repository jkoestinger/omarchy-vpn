import QtQuick
import Quickshell.Io
import "model/Shared.js" as Shared

// Owns every VPN backend, decides which one the panel is looking at, and polls
// the detected ones. The panel talks to `active` and never to a specific tool.
//
// Backend contract (duck-typed — a backend is any Item exposing these):
//
//   backendId, label, glyph          identity for the switcher chips
//   lockdownMode, lockdownHint       optional: this tool blocks all traffic
//                                    while it is down, and how to stop it
//   supportsFilter, filterPlaceholder whether the panel shows its filter field
//   filter                           panel writes the current filter text here
//   detected                         tool is installed and has something to offer
//   setupHint                        optional: what to do about being undetected
//   setupCommand                     optional: terminal command that resolves setupHint
//   connected, summary               headline state
//   details                          [{ label, value }] shown while connected
//   targets                          [{ key, label, detail, glyph, args }]
//   emptyText                        shown when targets is empty
//   toggles                          [{ key, label, detail, value, busy }] tool settings
//   busy, actionStatus, lastError    transient feedback
//   detect(force)                    is the tool here? probing only — a hidden
//                                    backend gets this and nothing else
//   refresh()                        ask the tool where it stands
//   connectTo(target), disconnect(), toggleConnection()
//   setToggle(key, value)            flip one of the tool's own settings
Item {
  id: root
  visible: false

  property var settings: ({})

  // Set when the user picks a chip; "" follows `preferredBackend`.
  property string selectedId: ""

  // The order of the chips, and of the setup hints: the first hint wins.
  readonly property var backends: [proton, mullvad, windscribe, warp, networkManager, amneziaWg]
  // Tools this machine has. Hiding one is a statement about the widget, not
  // about the machine, so the settings view lists these — including the hidden
  // ones, which would otherwise be unreachable once they were switched off.
  readonly property var detectedBackends: backends.filter(function(backend) { return backend.detected })
  readonly property var hiddenBackendIds: Shared.parseBackendIds(setting("hiddenBackends", ""))
  readonly property var availableBackends: detectedBackends.filter(function(backend) {
    return !root.isHidden(backend.backendId)
  })
  readonly property int refreshIntervalSec: intSetting("refreshIntervalSec", 15, 5, 600)

  function isHidden(backendId) {
    return hiddenBackendIds.indexOf(String(backendId)) !== -1
  }

  readonly property var active: {
    var available = availableBackends
    if (available.length === 0) return null

    for (var i = 0; i < available.length; i++) {
      if (available[i].backendId === selectedId) return available[i]
    }

    var preferred = preferredId()
    if (preferred !== "") {
      for (var j = 0; j < available.length; j++) {
        if (available[j].backendId === preferred) return available[j]
      }
    }

    // Auto: whichever tool is actually carrying traffic wins, so the panel
    // opens on the connection you are using rather than on a list order.
    for (var k = 0; k < available.length; k++) {
      if (available[k].connected) return available[k]
    }
    return available[0]
  }

  readonly property bool anyConnected: availableBackends.some(function(backend) { return backend.connected })
  readonly property bool anyDetected: availableBackends.length > 0

  readonly property var connectedBackend: {
    var available = availableBackends
    for (var i = 0; i < available.length; i++) {
      if (available[i].connected) return available[i]
    }
    return null
  }

  readonly property string barSummary: {
    if (!anyDetected) {
      return detectedBackends.length > 0 ? "Every VPN tool is hidden" : "No VPN tool installed"
    }
    var backend = connectedBackend
    if (!backend) return "Not connected"
    return backend.label + " · " + backend.summary
  }

  readonly property var switcherOptions: availableBackends.map(function(backend) {
    return { value: backend.backendId, label: backend.label }
  })

  // An installed tool with nothing to show hides itself, so the panel would
  // otherwise tell you to install what you already have. Optional: a backend
  // without the property simply has nothing to say.
  //
  // `setupCommand` resolves that hint and comes from the same backend, so the
  // panel can run it when the hint is clicked. Empty when that backend has no
  // command to offer; the hint is then text and nothing more. The properties are
  // read here rather than inside Shared.pickSetup so the binding tracks them.
  readonly property var _setup: Shared.pickSetup(backends.map(function(backend) {
    return { id: backend.backendId, detected: backend.detected, hint: backend.setupHint, command: backend.setupCommand }
  }), hiddenBackendIds)
  readonly property string setupHint: _setup.hint
  readonly property string setupCommand: _setup.command

  // ------------------------------------------------------------- public IP

  property string publicIp: ""
  property bool ipFetching: false
  property bool ipFailed: false

  // Identifies the tunnel currently carrying traffic. Any change to it — a
  // connect, a disconnect, a server switch — means the exit address changed,
  // which is the only thing that should cost a network round trip. No polling.
  readonly property string connectionKey: {
    var backend = connectedBackend
    return backend ? backend.backendId + "|" + backend.summary : "direct"
  }

  onConnectionKeyChanged: ipSettle.restart()

  // A shell restart inherits whatever tunnel was already up, so no change ever
  // fires. One request at startup gives the bar tooltip something to say.
  Component.onCompleted: ipSettle.restart()

  function refreshPublicIp() {
    if (ipProcess.running) return
    ipFetching = true
    ipFailed = false
    ipProcess.running = true
  }

  // Routes take a moment to settle after the tunnel reports up; asking too
  // early returns the old address.
  Timer {
    id: ipSettle
    interval: 2000
    repeat: false
    onTriggered: root.refreshPublicIp()
  }

  // Over HTTPS, and not by accident: a bare hostname would leave curl on plain
  // HTTP, where anyone between this machine and the exit — the very party a
  // VPN is run against — could hand back any address they liked and have the
  // panel present it as proof the tunnel works. `--fail` keeps an error body
  // out of the answer; the parser rejects anything that is not an address.
  Process {
    id: ipProcess
    running: false
    command: ["curl", "--silent", "--fail", "--max-time", "6", "https://checkip.amazonaws.com"]
    stdout: StdioCollector { id: ipStdout; waitForEnd: true }
    onExited: function(exitCode) {
      root.ipFetching = false
      var address = Shared.parsePublicIp(String(ipStdout.text || ""))
      if (exitCode === 0 && address !== "") {
        root.publicIp = address
        root.ipFailed = false
      } else {
        root.ipFailed = true
      }
    }
  }

  function setting(name, fallback) {
    var value = settings ? settings[name] : undefined
    return value === undefined || value === null ? fallback : value
  }

  function intSetting(name, fallback, min, max) {
    var n = parseInt(String(setting(name, fallback)), 10)
    if (!isFinite(n)) n = fallback
    if (n < min) n = min
    if (n > max) n = max
    return n
  }

  // The setting stores the label rather than the id, because it is written by
  // Omarchy's settings dialog from the enum in manifest.json and a user reading
  // that list should see the tool's name. Matching against the backends
  // themselves keeps the two ends of that mapping from drifting apart: a
  // backend is the only thing that knows its own label, and "Auto" — along with
  // a stale name left behind by a backend that has since been renamed or
  // removed — falls through to "" and lets the usual precedence decide.
  function preferredId() {
    var preferred = String(setting("preferredBackend", "Auto"))
    for (var i = 0; i < root.backends.length; i++) {
      if (root.backends[i].label === preferred) return root.backends[i].backendId
    }
    return ""
  }

  function selectBackend(backendId) {
    root.selectedId = String(backendId || "")
    var backend = root.active
    if (backend) backend.refresh()
  }

  // Two tunnels up at once is never what anyone means by "connect". Bringing
  // one up therefore takes every other backend down first, and the new
  // connection waits for them so the tools do not fight over the routes.
  function connectVia(backend, target) {
    runExclusive(backend, function() { backend.connectTo(target) })
  }

  function toggleActive() {
    var backend = root.active
    if (!backend) return
    if (backend.connected) {
      disconnectActive()
      return
    }
    runExclusive(backend, function() { backend.toggleConnection() })
  }

  // Every disconnect goes through here rather than straight to the backend,
  // because a connect still queued behind somebody else's teardown is part of
  // the request being withdrawn. Left in place it lands seconds later and
  // reconnects the tunnel the user just asked to bring down.
  function disconnectActive() {
    var backend = root.active
    if (!backend) return
    cancelPending()
    clearNotice()
    backend.disconnect()
  }

  // A warning about the connect that is about to run, kept here rather than on
  // the backend's lastError — connectTo() clears that as its first act, so the
  // action being warned about would wipe the warning on its way out. Expires on
  // its own, since it describes one attempt and not a standing condition.
  property string notice: ""

  Timer {
    id: noticeTimer
    interval: 12000
    repeat: false
    onTriggered: root.notice = ""
  }

  function setNotice(text) {
    root.notice = text
    noticeTimer.restart()
  }

  function clearNotice() {
    root.notice = ""
    noticeTimer.stop()
  }

  function cancelPending() {
    exclusiveWait.running = false
    exclusiveWait.ticks = 0
    root._pendingAction = null
    root._pendingBackend = null
    root._disconnectTaken = []
  }

  function runExclusive(backend, action) {
    clearNotice()

    var others = otherConnected(backend)
    if (others.length === 0) {
      // Nothing to wait for — but something queued behind an earlier teardown
      // may still be waiting, and it is the request this one replaces. Running
      // both lands on the first target after the second one was asked for.
      cancelPending()
      action()
      return
    }

    for (var i = 0; i < others.length; i++) {
      // Mullvad's lockdown mode and Windscribe's firewall both drop all traffic
      // the moment their tunnel goes down, which is exactly when the incoming
      // connect needs the network. Say so up front rather than let it fail as a
      // timeout. The command to undo it is the backend's to name — a backend
      // that offers no hint still gets the warning.
      if (others[i].lockdownMode === true) {
        var undo = String(others[i].lockdownHint || "")
        setNotice(others[i].label + " blocks all traffic while it is disconnected, "
          + "so connecting will not get through."
          + (undo !== "" ? " Turn it off with: " + undo : ""))
      }
    }
    // Picking a second target while the first is still waiting means the second
    // one: nobody clicks two countries wanting both. The deadline stays where
    // the first click put it, though — resetting it on every click would let an
    // impatient user push the bail-out back indefinitely and leave the panel
    // waiting on a teardown that is never going to land.
    if (!exclusiveWait.running) {
      exclusiveWait.ticks = 0
      root._disconnectTaken = []
    }
    sendDisconnects(backend)
    root._pendingAction = action
    root._pendingBackend = backend
    exclusiveWait.restart()
  }

  function otherConnected(backend) {
    return availableBackends.filter(function(candidate) {
      return candidate !== backend && candidate.connected
    })
  }

  property var _pendingAction: null
  property var _pendingBackend: null
  // Backends that accepted this wait's disconnect; see sendDisconnects.
  property var _disconnectTaken: []

  // A backend busy with its own command (a connect still in flight, say)
  // returns from disconnect() without doing anything, and a single call would
  // leave its tunnel up beside the new one. So every tick asks again until the
  // call takes — visible at once, because an accepted disconnect sets
  // `_desired = 0` and `connected` drops synchronously. One that took and then
  // failed is not asked again: a retry every 700ms would mean a fresh pkexec
  // prompt from AmneziaWG each time the user dismisses one.
  function sendDisconnects(backend) {
    var others = otherConnected(backend)
    for (var i = 0; i < others.length; i++) {
      if (root._disconnectTaken.indexOf(others[i]) !== -1) continue
      others[i].disconnect()
      if (!others[i].connected) root._disconnectTaken = root._disconnectTaken.concat([others[i]])
    }
  }

  // The backends report their new state through their own polling, so wait for
  // them to actually report down rather than assuming the disconnect landed.
  // Giving up after ~10s still runs the action: a stuck teardown should not
  // silently swallow the connect the user asked for.
  Timer {
    id: exclusiveWait
    property int ticks: 0
    interval: 700
    repeat: true
    running: false
    onTriggered: {
      ticks += 1
      var action = root._pendingAction
      if (!action) { exclusiveWait.running = false; return }

      if (root.otherConnected(root._pendingBackend).length === 0 || ticks >= 15) {
        exclusiveWait.running = false
        root._pendingAction = null
        root._pendingBackend = null
        root._disconnectTaken = []
        action()
        return
      }
      root.sendDisconnects(root._pendingBackend)
    }
  }

  // A hidden tool is still probed — the settings view has to list it for you to
  // switch it back on — but never polled: not asking is the point of hiding it.
  // The two calls are kept separate here rather than chained inside a backend,
  // because a `detect()` that falls through to a refresh once probed would poll
  // a hidden tool forever through the detect branch alone.
  //
  // Binaries do not come and go while the shell runs, so a tool that answered
  // "not installed" is asked once and then left alone; the poll would otherwise
  // spawn a probe per missing tool every interval, forever, to re-answer a
  // question whose answer never changed. `force` is the user asking — opening
  // the panel, pressing r, middle-clicking the icon — which is exactly when
  // something might have been installed since, and the one time a hidden tool
  // is looked at again so the settings view is not listing a stale machine.
  function refreshAll(force) {
    var recheck = force === true
    for (var i = 0; i < backends.length; i++) {
      backends[i].detect(recheck)
      if (isHidden(backends[i].backendId)) continue
      backends[i].refresh()
    }
  }

  ProtonBackend {
    id: proton
    settings: root.settings
  }

  MullvadBackend {
    id: mullvad
    settings: root.settings
  }

  WindscribeBackend {
    id: windscribe
    settings: root.settings
  }

  WarpBackend {
    id: warp
    settings: root.settings
  }

  NetworkManagerBackend {
    id: networkManager
    settings: root.settings
  }

  AmneziaWgBackend {
    id: amneziaWg
    settings: root.settings
  }

  Timer {
    interval: root.refreshIntervalSec * 1000
    repeat: true
    running: true
    triggeredOnStart: true
    onTriggered: root.refreshAll()
  }
}
