# Omarchy Wi-Fi Privacy Plugin (`omarchy-plugin-wifi-privacy`)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Omarchy Plugin Schema](https://img.shields.io/badge/schemaVersion-1-brightgreen.svg)](manifest.json)

An **anti-tracking and privacy hardening plugin for Omarchy Linux**. It prevents Wi-Fi network operators, routers, and local subnet snoopers from identifying or tracking your machine across locations.

![Wi-Fi Privacy preview](preview.png)

---

## Prerequisites

No separate setup script is required before running `install.sh` — all system configuration is handled by `sudo ./install.sh`. Ensure the following standard packages/services are available (included by default on Omarchy):

- **Omarchy Quattro** (`omarchy-shell` and `omarchy` CLI)
- **NetworkManager** (`networkmanager` package, with `NetworkManager.service` active)
- **iproute2** (`ip`) & **coreutils** (`timeout`)
- **Avahi** (`avahi`, optional — used to suppress local mDNS hostname broadcasts)

---

## Features

- 🛡️ **Per-Association MAC Randomization**: Automatically generates a completely fresh, randomized MAC address every time you connect or reconnect to untrusted Wi-Fi networks.
- 🏷️ **Per-Association DHCP Hostname Rotation**: Silently suppresses hostname leaks (`dhcp-send-hostname=false`) on initial join, then automatically rotates a realistic consumer hostname (e.g. `LAPTOP-7F4K2A`) on every disconnect (`down` dispatcher event) so each subsequent connection gets a fresh identity before DHCP starts.
- 🏠 **Trusted Network Preservation**: Maintains your permanent hardware MAC address and real hostname on designated trusted networks (e.g. home or office). Toggling trust updates the profile cleanly without dropping your active connection.
- 🌐 **IPv6 & DHCPv6 Hardening (RFC 4941 / RFC 7217)**: Enables rotating temporary IPv6 addresses (`ip6-privacy=2`), enforces `RFC 7217` (`stable-privacy`) SLAAC addressing without EUI-64 fallback, and binds DHCPv6 `DUID-LL` and `IAID` to the active MAC address instead of `/etc/machine-id` or interface names.
- 🔕 **Silent Local Discovery (mDNS)**: Configures Avahi (`disable-publishing=yes`) to stop broadcasting your hostname to other devices on the local subnet.
- 📊 **Dynamic Omarchy Bar Widget & Popup**: Status bar icon dynamically reflects protection state (protected, trusted, exposed alert, disconnected) and the popup displays both active and permanent hardware (`permaddr`) MACs.
- 💻 **CLI Management Utility**: Fast, scriptable command-line tool (`omarchy-wifi-privacy`) for checking status, toggling trust, and rotating identities.

---

## Architecture

```mermaid
graph TD
    A["Wi-Fi Event (Join / Reconnect)"] --> B{"Is SSID Trusted?"}
    
    B -- "YES (e.g. Home / Work)" --> C["Trusted Profile"]
    C --> C1["Preserve Hardware MAC"]
    C --> C2["Use Real Hostname"]
    
    B -- "NO (Public / Untrusted)" --> D["Untrusted Profile"]
    D --> D1["Fresh Random MAC Address"]
    D --> D2["Silent on 1st Connect; Rotated 'LAPTOP-XXXXXX' on Every Disconnect"]
    
    A --> E["Global Privacy Posture"]
    E --> E1["Wi-Fi Probe Scanning: Randomized MAC"]
    E --> E2["IPv6 & DHCPv6: RFC 4941 temp + RFC 7217 SLAAC + DUID-LL & IAID bound to active MAC"]
    E --> E3["Avahi: disable-publishing=yes (mDNS Silent)"]
```

---

## Installation

No external pre-install scripts are needed; `sudo ./install.sh` handles all NetworkManager drop-ins, dispatcher hooks, Avahi configuration, CLI installation, and plugin setup in a single step:

```bash
git clone https://github.com/LoupiBe/omarchy-plugin-wifi-privacy.git
cd omarchy-plugin-wifi-privacy
sudo ./install.sh
```

Then enable the widget in your bar:

```bash
omarchy bar add io.github.loupibe.omarchy-wifi-privacy --section right
```

> **Note**: Because this plugin configures root-owned NetworkManager rules (`/etc/NetworkManager/conf.d/` and `/etc/NetworkManager/dispatcher.d/`), installing via `sudo ./install.sh` is required rather than `omarchy plugin add` alone.



## CLI Usage

The plugin installs a companion CLI utility `omarchy-wifi-privacy`:

```bash
# Check current privacy and identity posture
omarchy-wifi-privacy status

# Output machine-readable JSON (used by the bar popup widget)
omarchy-wifi-privacy status --json

# Mark current Wi-Fi network as trusted (preserves physical MAC)
omarchy-wifi-privacy trust

# Mark a specific SSID as trusted
omarchy-wifi-privacy trust "MyHomeWiFi"

# Mark network as untrusted (randomizes MAC and generates cloaked hostname)
omarchy-wifi-privacy untrust

# Force an immediate identity rotation (generates fresh MAC + fake hostname)
omarchy-wifi-privacy randomize
```

---

## Repository Structure

```
├── manifest.json                  # Omarchy plugin manifest (schemaVersion 1)
├── omarchy-plugin.json            # Marketplace manifest copy
├── BarWidget.qml                  # Status bar entry point & panel lifecycle forwarder
├── Panel.qml                      # Popup control panel & details
├── Model.js                       # QML helper functions and JSON parsers
├── bin/
│   └── omarchy-wifi-privacy       # Standalone privacy management CLI
├── system/
│   ├── 30-wifi-privacy.conf       # NetworkManager global privacy rules
│   └── 10-dhcp-hostname-privacy.sh # NM dispatcher hook (down) for per-association hostname rotation
├── test.js                        # Security & hardening regression test suite
├── preview.png                    # Marketplace preview screenshot
├── .github/
│   └── workflows/ci.yml          # Automated CI verification workflow
├── install.sh                     # Automated system & plugin installer
├── uninstall.sh                   # Clean removal and settings restore
├── LICENSE                        # MIT License
└── README.md                      # Documentation
```

---

## Publishing to plugins.omarchy.org

This plugin complies with the Omarchy plugin manifest schema and passes `omarchy plugin validate`:

```bash
omarchy plugin validate .
```

To submit or update the listing in the Omarchy plugin directory:
1. Ensure the repository is publicly accessible on GitHub: `https://github.com/LoupiBe/omarchy-plugin-wifi-privacy`.
2. Submit a listing or verification update to the Omarchy plugin marketplace at [omarchyplugins.com](https://omarchyplugins.com/).

---

## Uninstallation

To cleanly revert all system configurations and remove the plugin:

```bash
sudo ./uninstall.sh
```

---

## License

[MIT](LICENSE) © 2026 Loupi (LoupiBe)
