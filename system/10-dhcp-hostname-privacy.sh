#!/bin/bash
# /etc/NetworkManager/dispatcher.d/10-dhcp-hostname-privacy.sh
# Managed by omarchy-plugin-wifi-privacy
# Rotates realistic consumer hostnames on untrusted Wi-Fi disconnects so every
# subsequent connection receives a fresh hostname before DHCP starts.

export PATH="/usr/bin:/bin"
export LC_ALL=C
set -euo pipefail

SYS_NET_DIR="${SYS_NET_DIR:-/sys/class/net}"

generate_fake_hostname() {
  local exclude="${1:-}"
  local prefix="LAPTOP"
  local rand_id candidate attempt
  for attempt in 1 2 3 4 5; do
    rand_id=$({ head -c 256 /dev/urandom 2>/dev/null | tr -dc 'A-Z0-9' || true; } | head -c 6)
    if [[ ${#rand_id} -lt 6 ]]; then
      rand_id=$(printf '%04X%02X' "$RANDOM" "$((RANDOM % 256))")
    fi
    candidate="${prefix}-${rand_id:0:6}"
    if [[ -z "$exclude" || "$candidate" != "$exclude" ]]; then
      echo "$candidate"
      return 0
    fi
  done
  echo "$candidate"
}

is_wireless_connection() {
  local iface="$1"
  local uuid="$2"
  if [[ -d "${SYS_NET_DIR}/${iface}/wireless" ]]; then
    return 0
  fi
  local conn_type
  conn_type=$(timeout 3s nmcli --escape no -g connection.type connection show "$uuid" 2>/dev/null | head -n 1 || true)
  [[ "$conn_type" == "802-11-wireless" ]]
}

handle_dispatch() {
  local iface="${1:-}"
  local action="${2:-}"

  # Rotate only on deactivation (down) so the next connection gets a fresh
  # hostname before DHCP ip-config begins.
  [[ "$action" == "down" ]] || return 0
  [[ "${CONNECTION_EXTERNAL:-0}" == "1" ]] && return 0
  [[ -n "$iface" ]] || return 0

  local uuid="${CONNECTION_UUID:-}"
  [[ -n "$uuid" ]] || return 0

  is_wireless_connection "$iface" "$uuid" || return 0

  # Guard against race condition during immediate reactivation (e.g. `randomize`)
  if timeout 3s nmcli --escape no -t -f UUID connection show --active 2>/dev/null | grep -Fxq "$uuid"; then
    return 0
  fi

  # Check if connection is explicitly configured to preserve physical MAC (trusted)
  local cloned_mac
  cloned_mac=$(timeout 3s nmcli --escape no -g 802-11-wireless.cloned-mac-address connection show "$uuid" 2>/dev/null | head -n 1 || true)
  if [[ "$cloned_mac" == "preserve" ]]; then
    # Trusted network: keep real system hostname
    return 0
  fi

  local current_host fake_name
  current_host=$(timeout 3s nmcli --escape no -g ipv4.dhcp-hostname connection show "$uuid" 2>/dev/null | head -n 1 || true)
  fake_name=$(generate_fake_hostname "$current_host")

  timeout 3s nmcli connection modify "$uuid" \
    ipv4.dhcp-send-hostname "true" \
    ipv6.dhcp-send-hostname "true" \
    ipv4.dhcp-hostname "$fake_name" \
    ipv6.dhcp-hostname "$fake_name" 2>/dev/null || true

  return 0
}

if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
  handle_dispatch "$@"
fi
