#!/usr/bin/env node
// WiFi WaveMap — tiny zero-dependency local server.
// Serves the propagation visualizer (docs/) and exposes ONE real-data
// endpoint: /api/wifi reads the live RSSI/channel of the router this
// computer is currently associated with (macOS, no sudo).
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const PORT = process.env.PORT || 4173;
const PUBLIC = path.join(__dirname, 'docs');   // shared with GitHub Pages (main /docs)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

// channel -> center frequency (MHz)
function channelToFreq(ch, band) {
  if (!ch) return null;
  if (band && band.includes('5')) return 5000 + ch * 5;       // 5 GHz
  if (band && band.includes('6')) return 5950 + ch * 5;       // 6 GHz
  if (ch >= 32) return 5000 + ch * 5;                         // assume 5 GHz
  return 2407 + ch * 5;                                       // 2.4 GHz (ch1=2412)
}

function parseChannel(s) {
  // "44 (5GHz, 80MHz)" -> {ch:44, band:'5GHz', width:80}
  if (!s) return {};
  const m = String(s).match(/^(\d+)\s*\(([^,]+)(?:,\s*(\d+)MHz)?\)/);
  if (!m) return {};
  return { ch: +m[1], band: m[2].trim(), width: m[3] ? +m[3] : null };
}

function parseSignalNoise(s) {
  if (!s) return {};
  const m = String(s).match(/(-?\d+)\s*dBm\s*\/\s*(-?\d+)\s*dBm/);
  if (!m) return {};
  return { rssi: +m[1], noise: +m[2] };
}

// Read current WiFi via macOS system_profiler (no sudo needed).
function readWifi() {
  return new Promise((resolve) => {
    if (process.platform !== 'darwin') {
      return resolve({ ok: false, reason: `unsupported platform: ${process.platform}` });
    }
    execFile('system_profiler', ['-json', 'SPAirPortDataType'], { maxBuffer: 8 << 20 },
      (err, stdout) => {
        if (err) return resolve({ ok: false, reason: String(err.message || err) });
        let data;
        try { data = JSON.parse(stdout); } catch (e) { return resolve({ ok: false, reason: 'json parse failed' }); }
        try {
          const ifaces = data.SPAirPortDataType[0].spairport_airport_interfaces || [];
          const wifi = ifaces.find((i) => i.spairport_current_network_information);
          if (!wifi) return resolve({ ok: false, reason: 'not associated to any network' });
          const cur = wifi.spairport_current_network_information;
          const chan = parseChannel(cur.spairport_network_channel);
          const sn = parseSignalNoise(cur.spairport_signal_noise);
          const freq = channelToFreq(chan.ch, chan.band);
          const others = (wifi.spairport_airport_other_local_wireless_networks || []).length;
          resolve({
            ok: true,
            iface: wifi._name,
            ssid: cur._name || null,
            rssi: sn.rssi ?? null,
            noise: sn.noise ?? null,
            snr: (sn.rssi != null && sn.noise != null) ? sn.rssi - sn.noise : null,
            channel: chan.ch ?? null,
            band: chan.band ?? null,
            widthMHz: chan.width ?? null,
            freqMHz: freq,
            phyMode: cur.spairport_network_phymode || null,
            txRateMbps: cur.spairport_network_rate ?? null,
            security: (cur.spairport_security_mode || '').replace('spairport_security_mode_', '') || null,
            neighborCount: others,
            ts: Date.now(),
          });
        } catch (e) {
          resolve({ ok: false, reason: 'unexpected structure: ' + e.message });
        }
      });
  });
}

function serveStatic(req, res) {
  let rel = decodeURIComponent(req.url.split('?')[0]);
  if (rel === '/') rel = '/index.html';
  const fp = path.normalize(path.join(PUBLIC, rel));
  if (!fp.startsWith(PUBLIC)) { res.writeHead(403); return res.end('forbidden'); }
  fs.readFile(fp, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.url.startsWith('/api/wifi')) {
    const data = await readWifi();
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(data));
  }
  serveStatic(req, res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  WiFi WaveMap → http://localhost:${PORT}`);
  console.log(`  Live router readout: http://localhost:${PORT}/api/wifi`);
  console.log(`  (bound to 127.0.0.1 only — local use)\n`);
});
