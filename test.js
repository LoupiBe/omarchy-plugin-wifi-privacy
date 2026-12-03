#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const assert = require('assert');

// Load Model.js in a clean JS environment
const modelPath = path.join(__dirname, 'Model.js');
let modelCode = fs.readFileSync(modelPath, 'utf8');
// Strip .pragma library for Node environment
modelCode = modelCode.replace('.pragma library', '');
const Model = {};
new Function('exports', modelCode + '\nexports.sanitizeString = sanitizeString; exports.parseStatus = parseStatus; exports.defaultStatus = defaultStatus;')(Model);

console.log('=== Running Omarchy Plugin Security & Guardrails Tests ===\n');

// -------------------------------------------------------------
// Test 1: String Sanitization
// -------------------------------------------------------------
console.log('[Test 1] Testing Model.sanitizeString()...');
{
  // HTML tags stripping
  const htmlInput = '<script>alert("xss")</script><b>Wi-Fi Network</b>';
  assert.strictEqual(Model.sanitizeString(htmlInput), 'alert("xss")Wi-Fi Network');

  // ANSI escape codes stripping
  const ansiInput = '\x1B[31mRed\x1B[0m \x1B[1mBold\x1B[0m';
  assert.strictEqual(Model.sanitizeString(ansiInput), 'Red Bold');

  // Control characters stripping
  const ctrlInput = 'Hello\x00\x07\x1BWorld';
  assert.strictEqual(Model.sanitizeString(ctrlInput), 'HelloWorld');

  // Length bounding (maxLen = 10)
  const longInput = 'A'.repeat(50);
  assert.strictEqual(Model.sanitizeString(longInput, 10).length, 10);

  console.log('  ✓ Model.sanitizeString() properly strips HTML, ANSI, control chars, and caps length.');
}

// -------------------------------------------------------------
// Test 2: Input Length Guard (> 8192 bytes)
// -------------------------------------------------------------
console.log('\n[Test 2] Testing consumer-side byte length limit (8192 bytes)...');
{
  const oversizedJson = JSON.stringify({
    active: true,
    ssid: 'A'.repeat(9000)
  });
  const fallback = Model.defaultStatus();
  const res = Model.parseStatus(oversizedJson, fallback);
  assert.deepStrictEqual(res, fallback, 'Should return fallback when payload exceeds 8192 bytes');
  console.log('  ✓ Oversized payload (> 8192 bytes) correctly rejected.');
}

// -------------------------------------------------------------
// Test 3: Line Count Guard (> 128 lines)
// -------------------------------------------------------------
console.log('\n[Test 3] Testing consumer-side line count limit (128 lines)...');
{
  const multiline = '{\n' + '  "active": true,\n'.repeat(130) + '  "ssid": "test"\n}';
  const fallback = Model.defaultStatus();
  const res = Model.parseStatus(multiline, fallback);
  assert.deepStrictEqual(res, fallback, 'Should return fallback when lines exceed 128');
  console.log('  ✓ Excessive line count (> 128 lines) correctly rejected.');
}

// -------------------------------------------------------------
// Test 4: Malformed JSON recovery
// -------------------------------------------------------------
console.log('\n[Test 4] Testing recovery from malformed JSON...');
{
  const brokenJson = '{"active": true, ssid: broken';
  const fallback = Model.defaultStatus();
  const res = Model.parseStatus(brokenJson, fallback);
  assert.deepStrictEqual(res, fallback, 'Should return fallback when JSON is malformed');
  console.log('  ✓ Malformed JSON handled gracefully without uncaught exceptions.');
}

// -------------------------------------------------------------
// Test 5: Valid Payload Parsing & Sanitization
// -------------------------------------------------------------
console.log('\n[Test 5] Testing valid JSON parsing with field sanitization...');
{
  const validJson = JSON.stringify({
    active: true,
    iface: 'wlan0\x1B[31m',
    ssid: '<danger>Public-Guest-WiFi</danger>',
    hw_mac: '02:00:00:00:00:01',
    current_mac: '02:00:00:00:00:02',
    is_mac_randomized: true,
    is_trusted: false,
    real_hostname: 'desktop-host',
    dhcp_hostname: 'LAPTOP-7F4K2A',
    ipv6_disabled: true,
    ipv6_tempaddr: false,
    avahi_hidden: true,
    netguard_present: true,
    killswitch_mode: 'CAPTIVE_PORTAL',
    captive_remaining_sec: 185,
    lan_access: false
  });
  const res = Model.parseStatus(validJson);
  assert.strictEqual(res.active, true);
  assert.strictEqual(res.iface, 'wlan0');
  assert.strictEqual(res.ssid, 'Public-Guest-WiFi');
  assert.strictEqual(res.hw_mac, '02:00:00:00:00:01');
  assert.strictEqual(res.current_mac, '02:00:00:00:00:02');
  assert.strictEqual(res.is_mac_randomized, true);
  assert.strictEqual(res.dhcp_hostname, 'LAPTOP-7F4K2A');
  assert.strictEqual(res.ipv6_disabled, true);
  assert.strictEqual(res.ipv6_tempaddr, false);
  assert.strictEqual(res.avahi_hidden, true);
  assert.strictEqual(res.netguard_present, true);
  assert.strictEqual(res.killswitch_mode, 'CAPTIVE_PORTAL');
  assert.strictEqual(res.captive_remaining_sec, 185);
  assert.strictEqual(res.lan_access, false);
  console.log('  ✓ Valid JSON parsed with all fields sanitized and upper-cased MACs.');
}

// -------------------------------------------------------------
// Test 6: AST / Regex PlainText Sink Assertion in Panel.qml
// -------------------------------------------------------------
console.log('\n[Test 6] Verifying mandatory textFormat: Text.PlainText on all Text elements...');
{
  const panelPath = path.join(__dirname, 'Panel.qml');
  const panelCode = fs.readFileSync(panelPath, 'utf8');

  // Match every "Text {" block up to its closing or next sibling property
  // Split on "Text {" to inspect every single Text component
  const textBlocks = panelCode.split(/\bText\s*\{/).slice(1);
  assert(textBlocks.length > 0, 'Panel.qml should contain Text elements');

  for (let i = 0; i < textBlocks.length; i++) {
    // Find the end of this Text declaration block (up to matching braces or top properties)
    const blockContent = textBlocks[i].slice(0, 500);
    const hasPlainText = /textFormat\s*:\s*Text\.PlainText/.test(blockContent);
    assert(hasPlainText, `Text block #${i + 1} does NOT declare textFormat: Text.PlainText:\n${blockContent.slice(0, 150)}...`);
  }
  console.log(`  ✓ All ${textBlocks.length} Text element(s) in Panel.qml declare textFormat: Text.PlainText.`);
}

// -------------------------------------------------------------
// Test 7: Process Watchdogs and Destruction Cleanup
// -------------------------------------------------------------
console.log('\n[Test 7] Verifying Process Watchdog Timers and Component.onDestruction in Panel.qml...');
{
  const panelPath = path.join(__dirname, 'Panel.qml');
  const panelCode = fs.readFileSync(panelPath, 'utf8');

  assert(panelCode.includes('Component.onDestruction'), 'Panel.qml must implement Component.onDestruction');
  assert(panelCode.includes('statusProcess.kill()'), 'Component.onDestruction must kill statusProcess');
  assert(panelCode.includes('actionProcess.kill()'), 'Component.onDestruction must kill actionProcess');
  assert(panelCode.includes('statusWatchdog'), 'Panel.qml must have statusWatchdog timer');
  assert(panelCode.includes('onOpenedChanged'), 'Panel.qml must implement 0-ms onOpenedChanged fresh data pattern');
  assert(panelCode.includes('screenLocked'), 'Panel.qml must implement screenLocked battery saver check');

  console.log('  ✓ Process watchdog timers, destruction cleanup, 0-ms fresh data, and battery saver verified.');
}

// -------------------------------------------------------------
// Helper for hermetic CLI & dispatcher tests
// -------------------------------------------------------------
const os = require('os');
const { execFileSync } = require('child_process');

function runBashHarness(bashSnippet, extraEnv = {}) {
  return execFileSync('bash', ['-c', bashSnippet], {
    encoding: 'utf8',
    env: {
      PATH: '/usr/bin:/bin',
      LC_ALL: 'C',
      ...extraEnv
    }
  });
}

// -------------------------------------------------------------
// Test 8: Hermetic CLI tests (permaddr, LAA fallback, SSID ':', trust/untrust, entropy)
// -------------------------------------------------------------
console.log('\n[Test 8] Testing bin/omarchy-wifi-privacy with hermetic mocks...');
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wifi-privacy-cli-test-'));
  try {
    const cliPath = path.join(__dirname, 'bin', 'omarchy-wifi-privacy');
    const sysNetDir = path.join(tmpDir, 'sys_net');
    fs.mkdirSync(path.join(sysNetDir, 'wlan0'), { recursive: true });
    fs.writeFileSync(path.join(sysNetDir, 'wlan0', 'address'), '02:00:00:00:00:02\n');
    const hostFile = path.join(tmpDir, 'hostname');
    fs.writeFileSync(hostFile, 'desktop-host\n');
    const nmConf = path.join(tmpDir, '30-wifi-privacy.conf');
    fs.writeFileSync(nmConf, 'ipv4.dhcp-send-hostname=false\n');
    const avahiConf = path.join(tmpDir, 'avahi-daemon.conf');
    fs.writeFileSync(avahiConf, '[publish]\ndisable-publishing=yes\n');
    const nmLog = path.join(tmpDir, 'nmcli.log');

    const baseEnv = {
      SYS_NET_DIR: sysNetDir,
      HOSTNAME_FILE: hostFile,
      WIFI_PRIVACY_CONF: nmConf,
      AVAHI_CONF: avahiConf,
      NM_LOG: nmLog
    };

    // 8a: ip permaddr without ethtool + SSID containing colons + dhcp-send-hostname=-1
    const out8a = runBashHarness(`
      timeout() { shift; "$@"; }
      ethtool() { return 127; }
      sysctl() { echo "2"; }
      ip() {
        echo '3: wlan0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500\\    link/ether 02:00:00:00:00:02 brd ff:ff:ff:ff:ff:ff permaddr aa:bb:cc:dd:ee:ff'
      }
      nmcli() {
        if [[ "$*" == *"device status"* ]]; then
          echo "wlan0:wifi"
        elif [[ "$*" == *"GENERAL.CONNECTION"* ]]; then
          echo "Cafe:Guest:WiFi"
        elif [[ "$*" == *"GENERAL.CON-UUID"* ]]; then
          echo "11111111-2222-3333-4444-555555555555"
        elif [[ "$*" == *"802-11-wireless.cloned-mac-address"* ]]; then
          echo "random"
        elif [[ "$*" == *"ipv4.dhcp-hostname"* ]]; then
          echo ""
        elif [[ "$*" == *"ipv4.dhcp-send-hostname"* ]]; then
          echo "-1"
        fi
      }
      source "${cliPath}"
      cmd_status --json
    `, baseEnv);

    const parsed8a = JSON.parse(out8a);
    assert.strictEqual(parsed8a.active, true);
    assert.strictEqual(parsed8a.iface, 'wlan0');
    assert.strictEqual(parsed8a.ssid, 'Cafe:Guest:WiFi');
    assert.strictEqual(parsed8a.hw_mac, 'aa:bb:cc:dd:ee:ff');
    assert.strictEqual(parsed8a.current_mac, '02:00:00:00:00:02');
    assert.strictEqual(parsed8a.is_mac_randomized, true);
    assert.strictEqual(parsed8a.is_trusted, false);
    assert.strictEqual(parsed8a.dhcp_hostname, 'Hidden (not sent)');
    assert.strictEqual(parsed8a.ipv6_tempaddr, true);
    assert.strictEqual(parsed8a.avahi_hidden, true);

    // 8b: Fallback to ethtool -P when ip has no permaddr
    const out8b = runBashHarness(`
      timeout() { shift; "$@"; }
      ethtool() { echo "Permanent address: aa:bb:cc:dd:ee:01"; }
      sysctl() { echo "2"; }
      ip() { echo '3: wlan0: <UP> mtu 1500\\    link/ether 02:00:00:00:00:02 brd ff:ff:ff:ff:ff:ff'; }
      nmcli() {
        if [[ "$*" == *"device status"* ]]; then echo "wlan0:wifi"
        elif [[ "$*" == *"GENERAL.CONNECTION"* ]]; then echo "Public-Guest-WiFi"
        elif [[ "$*" == *"GENERAL.CON-UUID"* ]]; then echo "11111111-2222-3333-4444-555555555555"
        elif [[ "$*" == *"802-11-wireless.cloned-mac-address"* ]]; then echo "random"
        elif [[ "$*" == *"ipv4.dhcp-hostname"* ]]; then echo "LAPTOP-9Z4K2M"
        elif [[ "$*" == *"ipv4.dhcp-send-hostname"* ]]; then echo "1"
        fi
      }
      source "${cliPath}"
      cmd_status --json
    `, baseEnv);
    const parsed8b = JSON.parse(out8b);
    assert.strictEqual(parsed8b.hw_mac, 'aa:bb:cc:dd:ee:01');
    assert.strictEqual(parsed8b.is_mac_randomized, true);
    assert.strictEqual(parsed8b.dhcp_hostname, 'LAPTOP-9Z4K2M');

    // 8c: Fallback to LAA bit when neither permaddr nor ethtool exists
    const out8c = runBashHarness(`
      timeout() { shift; "$@"; }
      ethtool() { return 1; }
      sysctl() { echo "0"; }
      ip() { echo '3: wlan0: <UP> mtu 1500\\    link/ether 02:00:00:00:00:09 brd ff:ff:ff:ff:ff:ff'; }
      nmcli() {
        if [[ "$*" == *"device status"* ]]; then echo "wlan0:wifi"
        elif [[ "$*" == *"GENERAL.CONNECTION"* ]]; then echo "Public-Guest-WiFi"
        elif [[ "$*" == *"GENERAL.CON-UUID"* ]]; then echo "11111111-2222-3333-4444-555555555555"
        elif [[ "$*" == *"802-11-wireless.cloned-mac-address"* ]]; then echo "random"
        elif [[ "$*" == *"ipv4.dhcp-hostname"* ]]; then echo "LAPTOP-1A2B3C"
        elif [[ "$*" == *"ipv4.dhcp-send-hostname"* ]]; then echo "1"
        fi
      }
      source "${cliPath}"
      cmd_status --json
    `, baseEnv);
    const parsed8c = JSON.parse(out8c);
    assert.strictEqual(parsed8c.hw_mac, 'unknown');
    assert.strictEqual(parsed8c.is_mac_randomized, true);

    // 8d: Non-disruptive trust / untrust (no connection up/reapply) + SSID with ':'
    fs.writeFileSync(nmLog, '');
    runBashHarness(`
      timeout() { shift; "$@"; }
      nmcli() {
        echo "$*" >> "$NM_LOG"
        if [[ "$*" == *"device status"* ]]; then echo "wlan0:wifi"
        elif [[ "$*" == *"UUID,TYPE,NAME connection show"* ]]; then echo "aaaa1111-bbbb-cccc-dddd-eeeeeeeeeeee:802-11-wireless:Cafe:Guest:WiFi"
        elif [[ "$*" == *"ipv4.dhcp-hostname"* ]]; then echo "LAPTOP-1A2B3C"
        fi
      }
      source "${cliPath}"
      cmd_trust "Cafe:Guest:WiFi" >/dev/null
      cmd_untrust "Cafe:Guest:WiFi" >/dev/null
    `, baseEnv);
    const nmCommands = fs.readFileSync(nmLog, 'utf8');
    assert(nmCommands.includes('connection modify aaaa1111-bbbb-cccc-dddd-eeeeeeeeeeee 802-11-wireless.cloned-mac-address preserve'), 'trust should modify target UUID');
    assert(nmCommands.includes('connection modify aaaa1111-bbbb-cccc-dddd-eeeeeeeeeeee 802-11-wireless.cloned-mac-address random'), 'untrust should modify target UUID');
    assert(!nmCommands.includes('connection up'), 'trust/untrust must not tear down or reconnect active Wi-Fi');
    assert(!nmCommands.includes('device reapply'), 'trust/untrust must not reapply active Wi-Fi');

    // 8e: Entropy & exclusion check for generate_fake_hostname
    const out8e = runBashHarness(`
      source "${cliPath}"
      for i in $(seq 1 25); do
        generate_fake_hostname "LAPTOP-ABCDEF"
      done
    `, baseEnv);
    const names = out8e.trim().split('\n');
    assert.strictEqual(names.length, 25);
    assert(names.every(n => /^LAPTOP-[A-Z0-9]{6}$/.test(n) && n !== 'LAPTOP-ABCDEF'), 'Generated hostnames must match LAPTOP-[A-Z0-9]{6} and avoid excluded value');
    assert(names.some(n => /[G-Z]/.test(n.slice(7))), 'Entropy check: urandom alphanumeric pool should produce non-hex letters [G-Z]');

    console.log('  ✓ CLI permaddr, ethtool/LAA fallbacks, SSID colon handling, non-disruptive trust/untrust, and entropy PASSED.');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// -------------------------------------------------------------
// Test 9: Hermetic NetworkManager dispatcher hook tests
// -------------------------------------------------------------
console.log('\n[Test 9] Testing system/10-dhcp-hostname-privacy.sh dispatcher hook...');
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wifi-privacy-hook-test-'));
  try {
    const hookPath = path.join(__dirname, 'system', '10-dhcp-hostname-privacy.sh');
    const sysNetDir = path.join(tmpDir, 'sys_net');
    fs.mkdirSync(path.join(sysNetDir, 'wlan0', 'wireless'), { recursive: true });
    const nmLog = path.join(tmpDir, 'hook_nmcli.log');

    const baseEnv = {
      SYS_NET_DIR: sysNetDir,
      NM_LOG: nmLog,
      CONNECTION_UUID: '99999999-8888-7777-6666-555555555555',
      CONNECTION_EXTERNAL: '0'
    };

    // 9a: Untrusted disconnect (down, UUID not active) rotates hostname
    fs.writeFileSync(nmLog, '');
    runBashHarness(`
      timeout() { shift; "$@"; }
      nmcli() {
        echo "$*" >> "$NM_LOG"
        if [[ "$*" == *"UUID connection show --active"* ]]; then echo ""
        elif [[ "$*" == *"802-11-wireless.cloned-mac-address"* ]]; then echo "random"
        elif [[ "$*" == *"ipv4.dhcp-hostname"* ]]; then echo "LAPTOP-OLD123"
        fi
      }
      source "${hookPath}"
      handle_dispatch "wlan0" "down"
    `, baseEnv);
    const log9a = fs.readFileSync(nmLog, 'utf8');
    const modMatch = log9a.match(/connection modify 99999999-8888-7777-6666-555555555555 ipv4\.dhcp-send-hostname true ipv6\.dhcp-send-hostname true ipv4\.dhcp-hostname (LAPTOP-[A-Z0-9]{6}) ipv6\.dhcp-hostname \1/);
    assert(modMatch, 'down event on untrusted inactive Wi-Fi must rotate LAPTOP-XXXXXX');
    assert.notStrictEqual(modMatch[1], 'LAPTOP-OLD123', 'Rotated hostname must differ from previous hostname');

    // 9b: Race-condition guard when UUID is active (e.g., randomize)
    fs.writeFileSync(nmLog, '');
    runBashHarness(`
      timeout() { shift; "$@"; }
      nmcli() {
        echo "$*" >> "$NM_LOG"
        if [[ "$*" == *"UUID connection show --active"* ]]; then echo "99999999-8888-7777-6666-555555555555"
        fi
      }
      source "${hookPath}"
      handle_dispatch "wlan0" "down"
    `, baseEnv);
    assert(!fs.readFileSync(nmLog, 'utf8').includes('connection modify'), 'Must skip rotation if UUID is active (randomize guard)');

    // 9c: Trusted network (preserve), up/pre-up events, and non-wireless interface ignored
    fs.writeFileSync(nmLog, '');
    runBashHarness(`
      timeout() { shift; "$@"; }
      nmcli() {
        echo "$*" >> "$NM_LOG"
        if [[ "$*" == *"UUID connection show --active"* ]]; then echo ""
        elif [[ "$*" == *"802-11-wireless.cloned-mac-address"* ]]; then echo "preserve"
        elif [[ "$*" == *"connection.type"* ]]; then echo "802-3-ethernet"
        fi
      }
      source "${hookPath}"
      handle_dispatch "wlan0" "down"
      handle_dispatch "wlan0" "up"
      handle_dispatch "wlan0" "pre-up"
      handle_dispatch "eth0" "down"
    `, baseEnv);
    assert(!fs.readFileSync(nmLog, 'utf8').includes('connection modify'), 'Trusted, non-down, and wired events must not modify hostname');

    console.log('  ✓ Dispatcher down rotation, anti-race guard, and trusted/non-down skips PASSED.');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// -------------------------------------------------------------
// Test 10: QML PlainText & PanelHero Contract Checks across BarWidget & Panel
// -------------------------------------------------------------
console.log('\n[Test 10] Verifying BarWidget.qml and Panel.qml QML safety contracts...');
{
  const barCode = fs.readFileSync(path.join(__dirname, 'BarWidget.qml'), 'utf8');
  const panelCode = fs.readFileSync(path.join(__dirname, 'Panel.qml'), 'utf8');

  const barTextBlocks = barCode.split(/\bText\s*\{/).slice(1);
  for (let i = 0; i < barTextBlocks.length; i++) {
    assert(/textFormat\s*:\s*Text\.PlainText/.test(barTextBlocks[i].slice(0, 500)), `BarWidget.qml Text #${i + 1} missing Text.PlainText`);
  }
  const heroBlocks = panelCode.split(/\bPanelHero\s*\{/).slice(1);
  assert(heroBlocks.length > 0, 'Panel.qml should contain PanelHero');
  for (const hb of heroBlocks) {
    assert(!/\biconText\s*:/.test(hb.slice(0, 600)), 'PanelHero must use iconComponent, never iconText');
  }
  assert(panelCode.includes('Hardware MAC:'), 'Panel.qml must display Hardware MAC');
  console.log('  ✓ BarWidget.qml PlainText, PanelHero contract, and Hardware MAC display verified.');
}

// -------------------------------------------------------------
// Test 11: IPv6 disabled & optional NET_GUARD_BIN integration
// -------------------------------------------------------------
console.log('\n[Test 11] Testing ipv6_disabled and optional NET_GUARD_BIN collector/actions...');
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wifi-privacy-ng-test-'));
  try {
    const cliPath = path.join(__dirname, 'bin', 'omarchy-wifi-privacy');
    const sysNetDir = path.join(tmpDir, 'sys_net');
    fs.mkdirSync(path.join(sysNetDir, 'wlan0'), { recursive: true });
    fs.writeFileSync(path.join(sysNetDir, 'wlan0', 'address'), '02:00:00:00:00:02\n');
    const hostFile = path.join(tmpDir, 'hostname');
    fs.writeFileSync(hostFile, 'desktop-host\n');
    const nmConf = path.join(tmpDir, '30-wifi-privacy.conf');
    fs.writeFileSync(nmConf, 'ipv4.dhcp-send-hostname=false\n');
    const avahiConf = path.join(tmpDir, 'avahi-daemon.conf');
    fs.writeFileSync(avahiConf, '[publish]\ndisable-publishing=yes\n');
    const fakeNg = path.join(tmpDir, 'fake-net-guard');
    const fakePkexec = path.join(tmpDir, 'fake-pkexec');
    const ngLog = path.join(tmpDir, 'ng.log');
    fs.writeFileSync(fakeNg, `#!/bin/bash
if [[ "$1" == "status" ]]; then
  echo '{"mode":"ARMED","captive_remaining_sec":0,"lan_access":false}'
else
  echo "$*" >> "${ngLog}"
fi
`, { mode: 0o755 });
    fs.writeFileSync(fakePkexec, `#!/bin/bash
exec "$@"
`, { mode: 0o755 });

    const outDisabled = runBashHarness(`
      timeout() { shift; "$@"; }
      ethtool() { return 1; }
      sysctl() {
        if [[ "$*" == *"disable_ipv6"* ]]; then echo "1"
        else echo "2"
        fi
      }
      ip() { echo '3: wlan0: <UP> mtu 1500\\    link/ether 02:00:00:00:00:02 brd ff:ff:ff:ff:ff:ff permaddr aa:bb:cc:dd:ee:ff'; }
      nmcli() {
        if [[ "$*" == *"device status"* ]]; then echo "wlan0:wifi"
        elif [[ "$*" == *"GENERAL.CONNECTION"* ]]; then echo "Public-Guest-WiFi"
        elif [[ "$*" == *"GENERAL.CON-UUID"* ]]; then echo "11111111-2222-3333-4444-555555555555"
        elif [[ "$*" == *"802-11-wireless.cloned-mac-address"* ]]; then echo "random"
        elif [[ "$*" == *"ipv4.dhcp-hostname"* ]]; then echo "LAPTOP-9Z4K2M"
        elif [[ "$*" == *"ipv4.dhcp-send-hostname"* ]]; then echo "1"
        fi
      }
      source "${cliPath}"
      cmd_status --json
    `, {
      SYS_NET_DIR: sysNetDir,
      HOSTNAME_FILE: hostFile,
      WIFI_PRIVACY_CONF: nmConf,
      AVAHI_CONF: avahiConf,
      NET_GUARD_BIN: fakeNg,
      PKEXEC_BIN: fakePkexec
    });
    const parsedNg = JSON.parse(outDisabled);
    assert.strictEqual(parsedNg.ipv6_disabled, true);
    assert.strictEqual(parsedNg.ipv6_tempaddr, false);
    assert.strictEqual(parsedNg.netguard_present, true);
    assert.strictEqual(parsedNg.killswitch_mode, 'ARMED');
    assert.strictEqual(parsedNg.lan_access, false);

    // Without NET_GUARD_BIN present
    const outAbsent = runBashHarness(`
      timeout() { shift; "$@"; }
      ethtool() { return 1; }
      sysctl() { echo "0"; }
      ip() { echo '3: wlan0: <UP> mtu 1500\\    link/ether 02:00:00:00:00:02 brd ff:ff:ff:ff:ff:ff permaddr aa:bb:cc:dd:ee:ff'; }
      nmcli() {
        if [[ "$*" == *"device status"* ]]; then echo "wlan0:wifi"
        elif [[ "$*" == *"GENERAL.CONNECTION"* ]]; then echo "Public-Guest-WiFi"
        elif [[ "$*" == *"GENERAL.CON-UUID"* ]]; then echo "11111111-2222-3333-4444-555555555555"
        elif [[ "$*" == *"802-11-wireless.cloned-mac-address"* ]]; then echo "random"
        elif [[ "$*" == *"ipv4.dhcp-hostname"* ]]; then echo "LAPTOP-9Z4K2M"
        elif [[ "$*" == *"ipv4.dhcp-send-hostname"* ]]; then echo "1"
        fi
      }
      source "${cliPath}"
      cmd_status --json
    `, {
      SYS_NET_DIR: sysNetDir,
      HOSTNAME_FILE: hostFile,
      WIFI_PRIVACY_CONF: nmConf,
      AVAHI_CONF: avahiConf,
      NET_GUARD_BIN: path.join(tmpDir, 'nonexistent-guard')
    });
    const parsedAbsent = JSON.parse(outAbsent);
    assert.strictEqual(parsedAbsent.netguard_present, false);
    assert.strictEqual(parsedAbsent.killswitch_mode, 'NONE');

    // Actions via pkexec wrapper
    fs.writeFileSync(ngLog, '');
    runBashHarness(`
      timeout() { shift; "$@"; }
      source "${cliPath}"
      run_net_guard_action captive-portal 5
      run_net_guard_action disable-killswitch
      run_net_guard_action lock
    `, {
      SYS_NET_DIR: sysNetDir,
      HOSTNAME_FILE: hostFile,
      WIFI_PRIVACY_CONF: nmConf,
      AVAHI_CONF: avahiConf,
      NET_GUARD_BIN: fakeNg,
      PKEXEC_BIN: fakePkexec
    });
    const actionLog = fs.readFileSync(ngLog, 'utf8');
    assert(actionLog.includes('captive-portal 5'));
    assert(actionLog.includes('disable-killswitch'));
    assert(actionLog.includes('lock'));

    console.log('  ✓ ipv6_disabled, optional NET_GUARD_BIN telemetry, and pkexec action delegation PASSED.');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// -------------------------------------------------------------
// Test 12: NetworkManager Privacy Drop-In Configuration (30-wifi-privacy.conf)
// -------------------------------------------------------------
console.log('\n[Test 12] Verifying system/30-wifi-privacy.conf directives...');
{
  const confPath = path.join(__dirname, 'system', '30-wifi-privacy.conf');
  const confContent = fs.readFileSync(confPath, 'utf8');

  const sections = {};
  let currentSection = null;
  for (const rawLine of confContent.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      currentSection = line;
      if (!sections[currentSection]) sections[currentSection] = [];
      continue;
    }
    if (currentSection) {
      sections[currentSection].push(line);
    }
  }

  const expectedBySection = {
    '[device-mac-randomization]': [
      'wifi.scan-rand-mac-address=yes'
    ],
    '[connection-mac-randomization]': [
      'wifi.cloned-mac-address=random',
      'ethernet.cloned-mac-address=preserve'
    ],
    '[connection-privacy]': [
      'ipv6.ip6-privacy=2',
      'ipv6.addr-gen-mode=stable-privacy',
      'ipv6.dhcp-duid=ll',
      'ipv6.dhcp-iaid=mac',
      'ipv4.dhcp-send-hostname=false',
      'ipv6.dhcp-send-hostname=false'
    ]
  };

  for (const [section, directives] of Object.entries(expectedBySection)) {
    assert(
      Array.isArray(sections[section]),
      `30-wifi-privacy.conf must declare uncommented section header ${section}`
    );
    for (const directive of directives) {
      assert(
        sections[section].includes(directive),
        `30-wifi-privacy.conf section ${section} must contain uncommented directive: ${directive}`
      );
    }
  }

  console.log('  ✓ system/30-wifi-privacy.conf sections and MAC/DHCP/IPv6 privacy directives verified.');
}

console.log('\n=============================================================');
console.log('All Omarchy Marketplace Security & Hardening checks PASSED! ✨');
console.log('=============================================================\n');
