# 📡 WiFi WaveMap

A local system that runs on your computer, **reads your router's live data**
(RSSI, channel, frequency), and shows on a map how the radio wave propagates
through a room — where the signal is strong, and how **obstacles (walls) attenuate
the wave and cast a "shadow"** behind them.

> ### ⚠️ The map is approximate
> The colored map is a **physics estimate**, not a real measurement of your room.
> It is generated from approximate calculations (log-distance path loss + ray-cast
> wall attenuation) on top of a floor plan **you draw**. The only real, measured
> value is the router's RSSI at your computer. Treat distances, the coverage field,
> and the inferred number of walls as rough engineering estimates — not exact truth.

## 🌐 Live demo

A static demo runs on **GitHub Pages**: `https://elkhan-isayev.github.io/wifi-wavemap/`

Pages serves static files only, so the demo has **no backend** and cannot read a
real router — it runs in **Demo mode** (everything approximate, fabricated from the
model). For real live-router readout, run it locally (`node server.js`).

Enable Pages once: repo **Settings → Pages → Source: Deploy from a branch →
`main` / `/docs`**.

## What is real vs. modeled (honest)

| Part | Source |
|------|--------|
| RSSI of the current router at your PC, channel, frequency, PHY, Tx rate | **Real data** from macOS (`system_profiler`, no sudo) |
| Floor plan and wall materials | You draw it yourself |
| Propagation field / heatmap / wavefronts | **Physics simulation** (log-distance path loss + ray-cast wall attenuation), calibrated to the real RSSI |

> Why this is not "real wall scanning": a regular laptop + router physically cannot
> see the room geometry — that requires a CSI radar (like RuView with ESP32) or
> LiDAR. Here the computer provides **one real anchor** (the RSSI where it sits),
> and propagation over the whole area is computed from a well-established radio
> model fitted to that measurement.

## Model

```
RSSI(p) = Ptx − [FSPL(1m,f) + 10·n·log10(d)] − Σ wall_attenuation(ray AP→p)
FSPL(1m,f) = 20·log10(f_MHz) − 27.55  (dB)
```

A ray from the router to each map point crosses walls — the total attenuation of
those walls produces the shadowing behind obstacles. Materials: drywall 3 dB …
metal 30 dB (×1.6 on 5 GHz).

## Run

```bash
cd wifi-wavemap
node server.js
# open http://localhost:4173
```

No dependencies — just Node (tested on v23). The server binds to `127.0.0.1` only.

## How to use

1. **↻ Read my router** — pulls the real RSSI/channel (also done automatically on load).
2. Draw the plan: pick a material → **🧱 Wall** tool → drag with the mouse.
   **📶 Router** and **📍 You** are placed with a click. **✖ Erase** — click on a wall.
3. **🎯 Calibrate to «You»** — tunes the model power so the computed RSSI at the
   «You» marker matches the actually measured RSSI.
4. Modes: **🔥 Coverage** (static heatmap) and **🌊 Waves** (animated wavefronts that
   fade and cast a shadow behind walls).

## Endpoint

`GET /api/wifi` → JSON with live data of the associated router.

## Limitations

- WiFi readout is implemented for **macOS**. On other OSes `/api/wifi` returns
  `{ok:false}`, and the visualizer keeps working on manual parameters.
- 2D model, no reflections/multipath or height (an engineering coverage estimate,
  not exact ray tracing).
