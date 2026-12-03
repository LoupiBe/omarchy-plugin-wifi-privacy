import QtQuick
import Quickshell
import qs.Commons as Commons
import qs.Ui

BarWidget {
  id: root
  moduleName: "io.github.loupibe.omarchy-wifi-privacy"

  readonly property bool opened: panelLoader.item ? panelLoader.item.opened === true : false
  readonly property bool popoutSwitchClosing: panelLoader.item ? panelLoader.item.popoutSwitchClosing === true : false
  readonly property var privacyStatus: panelLoader.item ? panelLoader.item.privacyStatus : null

  function open() {
    if (panelLoader.item) panelLoader.item.open()
  }

  function close() {
    if (panelLoader.item) panelLoader.item.close()
  }

  function toggle() {
    if (panelLoader.item) panelLoader.item.toggle()
  }

  function closeForPopoutSwitch() {
    if (panelLoader.item) panelLoader.item.closeForPopoutSwitch()
  }

  function injectPanel() {
    if (!panelLoader.item) return
    panelLoader.item.bar = root.bar
    panelLoader.item.anchorItem = button
    panelLoader.item.hostWidget = root
  }

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight
  onBarChanged: injectPanel()

  Loader {
    id: panelLoader
    active: true
    source: Qt.resolvedUrl("Panel.qml")
    visible: false
    onLoaded: {
      root.injectPanel()
      Qt.callLater(root.injectPanel)
    }
  }

  BarIconButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    useActiveColor: true
    activeColor: Commons.Color.urgent
    dimmed: !(root.privacyStatus && root.privacyStatus.active)
    active: Boolean(root.privacyStatus && root.privacyStatus.active && (
      (!root.privacyStatus.is_trusted && !root.privacyStatus.is_mac_randomized) ||
      (root.privacyStatus.netguard_present && (root.privacyStatus.killswitch_mode === "MANUAL_OFF" || root.privacyStatus.killswitch_mode === "CAPTIVE_PORTAL"))
    ))
    text: {
      if (!root.privacyStatus || !root.privacyStatus.active) return "󰒃"
      if (root.privacyStatus.is_trusted) return "󰌾"
      return root.privacyStatus.is_mac_randomized ? "󰒃" : "󰌾"
    }
    tooltipText: {
      if (!root.privacyStatus || !root.privacyStatus.active) return "Wi-Fi Privacy: Disconnected"
      if (root.privacyStatus.netguard_present && root.privacyStatus.killswitch_mode === "MANUAL_OFF") {
        return "Wi-Fi Privacy: UNPROTECTED — Kill-Switch Disabled (" + root.privacyStatus.ssid + ")"
      }
      if (root.privacyStatus.netguard_present && root.privacyStatus.killswitch_mode === "CAPTIVE_PORTAL") {
        return "Wi-Fi Privacy: Captive Portal Open (" + root.privacyStatus.ssid + ")"
      }
      if (root.privacyStatus.is_trusted) {
        return root.privacyStatus.is_mac_randomized
          ? "Wi-Fi Privacy: Trusted (Random MAC until reconnect)"
          : "Wi-Fi Privacy: Trusted (" + root.privacyStatus.ssid + ")"
      }
      return root.privacyStatus.is_mac_randomized
        ? "Wi-Fi Privacy: Protected (" + root.privacyStatus.ssid + ")"
        : "Wi-Fi Privacy: Hardware MAC Exposed (" + root.privacyStatus.ssid + ")"
    }
    onPressed: function(buttonCode) {
      if (buttonCode === Qt.LeftButton) {
        root.toggle()
      } else if (buttonCode === Qt.RightButton && panelLoader.item) {
        panelLoader.item.refresh()
      }
    }
  }
}
