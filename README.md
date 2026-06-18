<div align="center">

# 📡 WiFi WaveMap

**Turn your router's live signal into a map — see how WiFi spreads through your room and how walls cast radio "shadows".**

<br>

[![▶ Live Demo](https://img.shields.io/badge/▶%20Live%20Demo-1f6feb?style=for-the-badge&logo=githubpages&logoColor=white)](https://elkhan-isayev.github.io/wifi-wavemap/)
[![Run locally](https://img.shields.io/badge/Run%20locally-238636?style=for-the-badge&logo=node.js&logoColor=white)](#-run-locally)

![Node](https://img.shields.io/badge/Node.js-0%20dependencies-3fb950?logo=node.js&logoColor=white)
![Platform](https://img.shields.io/badge/Live%20readout-macOS-black?logo=apple)
![Model](https://img.shields.io/badge/Model-log--distance%20%2B%20ray--cast-8957e5)

</div>

---

> ### ⚠️ The map is approximate
> The colored map is a **physics estimate**, not a real measurement of your room.
> It's generated from approximate calculations (log-distance path loss + ray-cast
> wall attenuation) on top of a floor plan **you draw**. The only real, measured
> value is the router's RSSI at your computer. Treat distances, the coverage field
> and the inferred number of walls as rough engineering estimates — not exact truth.

## ✨ What it does

- 📶 **Reads your real router** — live RSSI, channel, frequency, PHY, Tx rate (macOS, no sudo).
- 🗺️ **Draws a coverage map** — heatmap of signal strength across a floor plan you sketch.
- 🌊 **Animates the wavefronts** — watch the wave expand and fade, with shadows behind walls.
- 🧱 **Models obstacles** — drywall, glass, brick, concrete, metal… each with real-world attenuation.
- 📏 **Real-case panel** — emitted (Tx) vs received (RSSI) → inferred obstruction & number of walls.
- 🎯 **Calibration** — fits the model to your actual measured signal at the «You» marker.
- 🖱️ **Hover readout** — point anywhere to read the estimated dBm at that spot.
- ↻ **Auto-refresh** — re-reads the router and recomputes every 10 s.

## 🌐 Live demo

👉 **[elkhan-isayev.github.io/wifi-wavemap](https://elkhan-isayev.github.io/wifi-wavemap/)**

GitHub Pages serves static files only, so the demo has **no backend** and can't read
a real router — it runs in **Demo mode** (everything approximate, fabricated from the
model). For real live-router readout, run it locally.

<details>
<summary><b>Enable Pages (one-time, repo owner)</b></summary>

Repo **Settings → Pages → Source: _Deploy from a branch_ → branch `main`, folder
`/docs` → Save**. The site goes live at the URL above in ~1 minute.
</details>

## 🚀 Run locally

```bash
cd wifi-wavemap
node server.js
# open http://localhost:4173
```

No dependencies — just Node (tested on v23). The server binds to `127.0.0.1` only.

## 🎮 How to use

1. **↻ Read my router** — pulls the real RSSI/channel (also done automatically on load).
2. Draw the plan: pick a material → **🧱 Wall** tool → drag with the mouse.
   **📶 Router** and **📍 You** are placed with a click. **✖ Erase** — click on a wall.
3. **🎯 Calibrate to «You»** — tunes the model power so the computed RSSI at the
   «You» marker matches the actually measured RSSI.
4. Modes: **🔥 Coverage** (static heatmap) and **🌊 Waves** (animated wavefronts).

## 🧠 The model

```
RSSI(p) = Ptx − [ FSPL(1m,f) + 10·n·log10(d) ] − Σ wall_attenuation(ray AP→p)
FSPL(1m,f) = 20·log10(f_MHz) − 27.55   (dB)
```

A ray from the router to each map point crosses walls — the total attenuation of
those walls produces the shadowing behind obstacles. Materials: drywall 3 dB …
metal 30 dB (×1.6 on 5 GHz).

> **Why this isn't real wall-scanning:** a laptop + router can't see room geometry —
> that needs a CSI radar (like [RuView](https://github.com/ruvnet/ruview) with ESP32)
> or LiDAR. The computer gives **one real anchor** (the RSSI where it sits); the rest
> of the field is computed from a well-established radio model fitted to that point.

## 📊 What's real vs. modeled

| Part | Source |
|------|--------|
| RSSI, channel, frequency, PHY, Tx rate | **Real** — macOS `system_profiler`, no sudo |
| Floor plan & wall materials | You draw it |
| Coverage field / heatmap / wavefronts | **Estimated** — physics model fitted to the real RSSI |

## 🔌 API

`GET /api/wifi` → JSON with live data of the associated router.

## ⚠️ Limitations

- Live WiFi readout is **macOS-only**. Elsewhere `/api/wifi` returns `{ok:false}` and
  the app falls back to manual/demo mode.
- 2D model — no reflections/multipath or height. It's an engineering coverage
  **estimate**, not exact ray tracing.

---

<div align="center">
<sub>Built as an honest visualizer — real where it can be, clearly approximate everywhere else.</sub>
</div>
