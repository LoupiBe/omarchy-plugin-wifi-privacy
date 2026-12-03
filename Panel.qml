import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Ui
import "Model.js" as Model

Panel {
  id: root
  moduleName: "io.github.loupibe.omarchy-wifi-privacy"
  manageIpc: false

  property var anchorItem: null
  property var hostWidget: null

  readonly property color foreground: bar ? bar.foreground : Color.foreground
  readonly property string fontFamily: bar ? bar.fontFamily : Style.font.family
  readonly property string cliPath: Qt.resolvedUrl("bin/omarchy-wifi-privacy").toString().replace(/^file:\/\//, "")
  readonly property int refreshIntervalSec: (settings && settings.refreshIntervalSec) ? settings.refreshIntervalSec : 10

  property var privacyStatus: Model.defaultStatus()
  property bool actionRunning: false

  function open() {
    root.controller.show()
    refresh()
  }

  function close() {
    root.controller.hide()
  }

  function toggle() {
    if (root.opened) root.close()
    else root.open()
  }

  function switchPanel(direction) {
    if (root.bar && typeof root.bar.switchPanelFrom === "function")
      return root.bar.switchPanelFrom(root.hostWidget || root, direction)
    return false
  }

  // 0-ms fresh data on startup and popup open
  Component.onCompleted: refresh()

  onOpenedChanged: {
    if (opened) {
      refresh()
    }
  }

  // Destruction cleanup: kill running subprocesses to prevent orphans on reload
  Component.onDestruction: {
    if (statusProcess.running) statusProcess.kill()
    if (actionProcess.running) actionProcess.kill()
    statusWatchdog.stop()
    actionWatchdog.stop()
    pollTimer.stop()
  }

  function refresh() {
    // Prevent overlapping processes
    if (!statusProcess.running) {
      statusWatchdog.restart()
      statusProcess.running = true
    }
  }

  function runCli(action) {
    if (actionRunning || actionProcess.running) return
    actionRunning = true
    actionProcess.command = [root.cliPath, action]
    actionWatchdog.restart()
    actionProcess.running = true
  }

  // Deterministic watchdog timer for recurring status collector (3.0s deadline)
  Timer {
    id: statusWatchdog
    interval: 3000
    repeat: false
    running: false
    onTriggered: {
      if (statusProcess.running) {
        console.warn("wifi-privacy: status collector watchdog timeout reached; terminating process")
        statusProcess.kill()
      }
    }
  }

  // Deterministic watchdog timer for actions (35.0s deadline to accommodate pkexec Polkit auth)
  Timer {
    id: actionWatchdog
    interval: 35000
    repeat: false
    running: false
    onTriggered: {
      if (actionProcess.running) {
        console.warn("wifi-privacy: action watchdog timeout reached; terminating process")
        actionProcess.kill()
      }
      root.actionRunning = false
    }
  }

  // Status collector process
  Process {
    id: statusProcess
    running: false
    command: [root.cliPath, "status", "--json"]

    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        statusWatchdog.stop()
        root.privacyStatus = Model.parseStatus(text, root.privacyStatus)
      }
    }

    onExited: function(exitCode) {
      statusWatchdog.stop()
    }
  }

  // Action process (trust / untrust / randomize)
  Process {
    id: actionProcess
    running: false
    command: []

    onExited: function(exitCode) {
      actionWatchdog.stop()
      root.actionRunning = false
      root.refresh()
    }
  }

  // Lock-screen battery saver: throttle poll interval while screen is locked
  Timer {
    id: pollTimer
    interval: (root.bar && root.bar.screenLocked) ? Math.max(60000, root.refreshIntervalSec * 1000) : (root.refreshIntervalSec * 1000)
    running: true
    repeat: true
    onTriggered: root.refresh()
  }

  // Popup panel
  KeyboardPanel {
    id: panel
    anchorItem: root.anchorItem
    owner: root.hostWidget || root
    bar: root.bar
    open: root.opened
    focusTarget: keyCatcher
    contentWidth: panel.fittedContentWidth(Style.space(360))
    contentHeight: panel.fittedContentHeight(mainColumn.implicitHeight, Style.space(520))

    PanelKeyCatcher {
      id: keyCatcher
      anchors.fill: parent
      onCloseRequested: root.close()
      onTabRequested: function(direction) { root.switchPanel(direction) }

      Flickable {
        anchors.fill: parent
        contentWidth: width
        contentHeight: mainColumn.implicitHeight
        clip: true
        boundsBehavior: Flickable.StopAtBounds

        Column {
          id: mainColumn
          width: parent.width
          spacing: Style.space(12)
          topPadding: Style.space(4)
          bottomPadding: Style.space(12)

          // Header
          PanelHero {
            width: parent.width
            title: "Wi-Fi Privacy"
            meta: {
              if (!root.privacyStatus) return "Reading status..."
              if (!root.privacyStatus.active) return "Wi-Fi Disconnected"
              if (root.privacyStatus.is_trusted && root.privacyStatus.is_mac_randomized) return "Trusted (Random MAC until reconnect)"
              if (root.privacyStatus.is_trusted) return "Trusted Network"
              if (root.privacyStatus.is_mac_randomized) return "Identity Cloaked & Protected"
              return "Warning: Hardware MAC Exposed"
            }
            foreground: root.foreground
            fontFamily: root.fontFamily
            iconComponent: Component {
              Text {
                textFormat: Text.PlainText
                text: "󰒃"
                font.family: root.fontFamily
                font.pixelSize: Style.font.display
                color: root.foreground
              }
            }
          }

          // Urgent alert banner when kill-switch is disabled or captive portal is open on untrusted Wi-Fi
          BorderSurface {
            visible: Boolean(root.privacyStatus && root.privacyStatus.netguard_present && (root.privacyStatus.killswitch_mode === "MANUAL_OFF" || root.privacyStatus.killswitch_mode === "CAPTIVE_PORTAL"))
            width: parent.width
            implicitHeight: alertText.implicitHeight + Style.space(14)
            radius: Style.cornerRadius
            color: Style.selectedFillFor(root.foreground, Color.urgent)
            borderSpec: Border.controlSpec("selected", root.foreground, Color.urgent)

            Text {
              id: alertText
              textFormat: Text.PlainText
              anchors.fill: parent
              anchors.margins: Style.space(7)
              wrapMode: Text.WordWrap
              font.family: root.fontFamily
              font.pixelSize: Style.font.caption
              font.bold: true
              color: Color.urgent
              text: {
                if (!root.privacyStatus) return ""
                if (root.privacyStatus.killswitch_mode === "MANUAL_OFF") {
                  return "UNPROTECTED: Wi-Fi Kill-Switch is disabled — direct Internet bypass active."
                }
                if (root.privacyStatus.killswitch_mode === "CAPTIVE_PORTAL") {
                  var secs = root.privacyStatus.captive_remaining_sec || 0
                  var mins = Math.floor(secs / 60)
                  var rem = secs % 60
                  return "CAPTIVE PORTAL OPEN (" + mins + "m " + rem + "s remaining) — Re-lock once signed in."
                }
                return ""
              }
            }
          }

          PanelSeparator { foreground: root.foreground }

          // Active Connection Details
          Column {
            width: parent.width
            spacing: Style.space(6)

            PanelSectionHeader {
              text: "CONNECTION DETAILS"
              foreground: root.foreground
              fontFamily: root.fontFamily
            }

            RowLayout {
              width: parent.width
              Text {
                textFormat: Text.PlainText
                text: "Network (SSID):"
                color: Qt.darker(root.foreground, 1.4)
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
              }
              Item { Layout.fillWidth: true }
              Text {
                textFormat: Text.PlainText
                text: root.privacyStatus && root.privacyStatus.ssid ? root.privacyStatus.ssid : "--"
                color: root.foreground
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
                font.bold: true
              }
            }

            RowLayout {
              width: parent.width
              Text {
                textFormat: Text.PlainText
                text: "Status:"
                color: Qt.darker(root.foreground, 1.4)
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
              }
              Item { Layout.fillWidth: true }
              Text {
                textFormat: Text.PlainText
                text: {
                  if (!root.privacyStatus || !root.privacyStatus.active) return "Inactive"
                  if (root.privacyStatus.is_trusted) {
                    return root.privacyStatus.is_mac_randomized ? "Trusted (Random MAC until reconnect)" : "Trusted (Hardware MAC)"
                  }
                  return root.privacyStatus.is_mac_randomized ? "Untrusted (Random MAC)" : "Untrusted (Hardware MAC — Rotate Now)"
                }
                color: root.foreground
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
              }
            }
          }

          PanelSeparator { foreground: root.foreground }

          // Identity & Anti-Tracking Posture
          Column {
            width: parent.width
            spacing: Style.space(6)

            PanelSectionHeader {
              text: "IDENTITY & ANTI-TRACKING"
              foreground: root.foreground
              fontFamily: root.fontFamily
            }

            RowLayout {
              width: parent.width
              Text {
                textFormat: Text.PlainText
                text: "Active MAC:"
                color: Qt.darker(root.foreground, 1.4)
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
              }
              Item { Layout.fillWidth: true }
              Text {
                textFormat: Text.PlainText
                text: {
                  if (!root.privacyStatus) return "--"
                  var tag = root.privacyStatus.is_mac_randomized ? " [Random]" : " [Hardware]"
                  return root.privacyStatus.current_mac + tag
                }
                color: root.foreground
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
                font.bold: root.privacyStatus ? root.privacyStatus.is_mac_randomized : false
              }
            }

            RowLayout {
              width: parent.width
              Text {
                textFormat: Text.PlainText
                text: "Hardware MAC:"
                color: Qt.darker(root.foreground, 1.4)
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
              }
              Item { Layout.fillWidth: true }
              Text {
                textFormat: Text.PlainText
                text: {
                  if (!root.privacyStatus || !root.privacyStatus.hw_mac || root.privacyStatus.hw_mac === "UNKNOWN") return "--"
                  return root.privacyStatus.hw_mac
                }
                color: Qt.darker(root.foreground, 1.2)
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
              }
            }

            RowLayout {
              width: parent.width
              Text {
                textFormat: Text.PlainText
                text: "DHCP Hostname:"
                color: Qt.darker(root.foreground, 1.4)
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
              }
              Item { Layout.fillWidth: true }
              Text {
                textFormat: Text.PlainText
                text: {
                  if (!root.privacyStatus) return "--"
                  return root.privacyStatus.dhcp_hostname
                }
                color: root.foreground
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
              }
            }

            RowLayout {
              width: parent.width
              Text {
                textFormat: Text.PlainText
                text: "IPv6:"
                color: Qt.darker(root.foreground, 1.4)
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
              }
              Item { Layout.fillWidth: true }
              Text {
                textFormat: Text.PlainText
                text: {
                  if (!root.privacyStatus) return "--"
                  if (root.privacyStatus.ipv6_disabled) return "Disabled (Hardened)"
                  return root.privacyStatus.ipv6_tempaddr ? "Active (RFC 4941)" : "Standard"
                }
                color: root.foreground
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
              }
            }

            RowLayout {
              width: parent.width
              Text {
                textFormat: Text.PlainText
                text: "mDNS Broadcast:"
                color: Qt.darker(root.foreground, 1.4)
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
              }
              Item { Layout.fillWidth: true }
              Text {
                textFormat: Text.PlainText
                text: root.privacyStatus && root.privacyStatus.avahi_hidden ? "Hidden (Silent)" : "Broadcasting"
                color: root.foreground
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
              }
            }

            RowLayout {
              width: parent.width
              visible: Boolean(root.privacyStatus && root.privacyStatus.netguard_present)
              Text {
                textFormat: Text.PlainText
                text: "Kill-Switch:"
                color: Qt.darker(root.foreground, 1.4)
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
              }
              Item { Layout.fillWidth: true }
              Text {
                textFormat: Text.PlainText
                text: {
                  if (!root.privacyStatus) return "--"
                  var m = root.privacyStatus.killswitch_mode
                  if (m === "ARMED") return "Armed (VPN-Only)"
                  if (m === "DISARMED") return "Disarmed (Trusted LAN)"
                  if (m === "CAPTIVE_PORTAL") {
                    var s = root.privacyStatus.captive_remaining_sec || 0
                    return "Captive Portal (" + Math.floor(s / 60) + "m " + (s % 60) + "s)"
                  }
                  if (m === "MANUAL_OFF") return "Disabled (Unprotected)"
                  return m || "--"
                }
                color: (root.privacyStatus && (root.privacyStatus.killswitch_mode === "MANUAL_OFF" || root.privacyStatus.killswitch_mode === "CAPTIVE_PORTAL")) ? Color.urgent : root.foreground
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
                font.bold: Boolean(root.privacyStatus && (root.privacyStatus.killswitch_mode === "MANUAL_OFF" || root.privacyStatus.killswitch_mode === "CAPTIVE_PORTAL"))
              }
            }

            RowLayout {
              width: parent.width
              visible: Boolean(root.privacyStatus && root.privacyStatus.netguard_present)
              Text {
                textFormat: Text.PlainText
                text: "Tailscale LAN Access:"
                color: Qt.darker(root.foreground, 1.4)
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
              }
              Item { Layout.fillWidth: true }
              Text {
                textFormat: Text.PlainText
                text: root.privacyStatus && root.privacyStatus.lan_access ? "Allowed" : "Blocked"
                color: root.foreground
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
              }
            }
          }

          PanelSeparator { foreground: root.foreground }

          // Actions
          Column {
            width: parent.width
            spacing: Style.space(8)

            Button {
              width: parent.width
              visible: Boolean(root.privacyStatus && root.privacyStatus.netguard_present && root.privacyStatus.killswitch_mode === "ARMED")
              text: "Open Captive Portal (5 min)"
              iconText: "󰖟"
              enabled: !root.actionRunning
              onClicked: root.runCli("captive-portal")
            }

            Button {
              width: parent.width
              visible: Boolean(root.privacyStatus && root.privacyStatus.netguard_present && root.privacyStatus.killswitch_mode === "ARMED")
              text: "Disable Kill-Switch (Unprotected)"
              iconText: "󰦞"
              enabled: !root.actionRunning
              onClicked: root.runCli("disable-killswitch")
            }

            Button {
              width: parent.width
              visible: Boolean(root.privacyStatus && root.privacyStatus.netguard_present && (root.privacyStatus.killswitch_mode === "CAPTIVE_PORTAL" || root.privacyStatus.killswitch_mode === "MANUAL_OFF"))
              text: "Re-arm Kill-Switch Now"
              iconText: "󰒃"
              enabled: !root.actionRunning
              onClicked: root.runCli("lock")
            }

            Button {
              width: parent.width
              text: {
                if (!root.privacyStatus || !root.privacyStatus.active) return "No Active Wi-Fi"
                return root.privacyStatus.is_trusted ? "Set Untrusted (Next Connect: Random MAC)" : "Set Trusted (Next Connect: Hardware MAC)"
              }
              iconText: root.privacyStatus && root.privacyStatus.is_trusted ? "󰌾" : "󰒃"
              enabled: root.privacyStatus && root.privacyStatus.active && !root.actionRunning
              onClicked: {
                if (root.privacyStatus.is_trusted) {
                  root.runCli("untrust")
                } else {
                  root.runCli("trust")
                }
              }
            }

            Button {
              width: parent.width
              text: "Rotate Identity Now (New MAC & Hostname)"
              iconText: "󰑐"
              enabled: root.privacyStatus && root.privacyStatus.active && !root.actionRunning
              onClicked: {
                root.runCli("randomize")
              }
            }

            Button {
              width: parent.width
              text: "Refresh Status"
              iconText: "󰓦"
              enabled: !root.actionRunning
              onClicked: {
                root.refresh()
              }
            }
          }
        }
      }
    }
  }
}
