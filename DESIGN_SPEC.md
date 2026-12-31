# 2027 KLCC New Year Countdown — Design & Technical Specification

Audience: the engineer building this. Everything here is a decision, not a suggestion; where a value is a starting point to tune by eye, it is marked **(tune)**.
Sources: `/Users/j/Downloads/klcc_countdown_agent_handoff.md` (requirements) and `/Users/j/Desktop/2027/2027_klcc.html` (prototype, cited below as `P:line`).

**What was checked while writing this.** Package versions were read from npm on 2026‑12‑31. The type contracts in §5.3 pass `tsc --strict`. The tower, water, bloom and firework shaders in Appendix A were built with Vite, rendered in Chrome without GL errors, and tuned from screenshots. Camera framings were computed by projecting scene points at 16:10, 16:9 and phone portrait. Not checked: frame rate on real hardware, the stage/crowd, the collapse, and the HUD. Those exist only as design here.

**The idea in one paragraph.** The twin towers are the clock. In the countdown they stand on the exact centre axis and the digits flank them, `DD HH ‖ MM SS`, so the towers read as the colon. In the last ten seconds the camera flies in until the towers become a gateway, with each numeral burning in the gap under the skybridge. At zero it pulls back to reveal the whole sky. Nothing covers the towers until they fall.

---

## 0. Ground rules

1. TypeScript, vanilla, no UI framework, no Tailwind, no runtime CDN.
2. UI copy is **Traditional Chinese**, as in the prototype. All strings live in `src/content/strings.ts`.
3. No emoji in UI chrome. Icons are Lucide. Users may type emoji in danmaku; ours contain none.
4. No Firebase dependency. The seam is `SyncAdapter` (§5.3).
5. The event is tonight's midnight, so build in the milestone order of §6. Every milestone ends in something shippable.

---

## 1. Visual direction & tokens

Obsidian and champagne gold: black stone, brushed steel, warm window light. **Gold is light, not paint.** It belongs to the windows, the numerals and one primary action. Everything else is platinum on obsidian. Colour arrives only in fireworks, which is why they feel like an event.

### 1.1 Tokens — `src/styles/tokens.css`

```css
:root {
  /* obsidian */
  --obsidian-950:#04060B; --obsidian-900:#080B13; --obsidian-800:#0E131E; --obsidian-700:#171D2B;
  /* champagne */
  --gold-100:#F7E7B4; --gold-300:#E8C97B; --gold-500:#C49A4A; --gold-700:#7D5F2B;
  /* platinum */
  --plat-50:#F4F6FA; --plat-200:#D3D9E4; --plat-400:#98A2B5; --plat-600:#5E687B;
  /* semantic */
  --text:var(--plat-50); --text-2:rgb(211 217 228 / .78); --text-3:#98A2B5;
  --accent:var(--gold-300); --danger:#E2674A; --ok:#A9C6A0;
  /* glass */
  --glass:rgb(9 12 20 / .56); --glass-strong:rgb(9 12 20 / .82);
  --hairline:rgb(247 231 180 / .16); --hairline-strong:rgb(247 231 180 / .38);
  --glass-blur:blur(22px) saturate(1.25);
  /* type */
  --font-display:'Cormorant Variable','Noto Serif TC Variable','Songti TC',serif;
  --font-ui:'Jost Variable','Noto Sans TC Variable','PingFang TC',system-ui,sans-serif;
  --fs-micro:11px; --fs-label:12px; --fs-body:14px; --fs-lead:16px; --fs-title:22px;
  --fs-digit:clamp(96px,16.4vh,176px);
  --fs-headline:clamp(40px,7.2vw,112px);
  /* space, shape */
  --s1:4px; --s2:8px; --s3:12px; --s4:16px; --s5:24px; --s6:32px; --s7:48px;
  --r-panel:20px; --r-ctl:12px; --r-dock:22px;
  /* elevation: two shadows exist, no others */
  --shadow-float:0 18px 48px rgb(0 0 0 / .48), inset 0 1px 0 rgb(255 255 255 / .05);
  --glow-gold:0 0 28px rgb(232 201 123 / .28);
  /* motion */
  --ease-out:cubic-bezier(.16,1,.3,1); --ease-in-out:cubic-bezier(.65,0,.35,1);
  --ease-strike:cubic-bezier(.2,1.4,.4,1);
  --t-fast:140ms; --t-ui:320ms; --t-panel:520ms; --t-scene:1400ms;
  /* z */
  --z-canvas:0; --z-vignette:10; --z-danmaku:20; --z-hero:30; --z-panel:40; --z-dock:50; --z-top:50;
  --z-confetti:60; --z-toast:70; --z-modal:80; --z-gate:90;
}
```

### 1.2 Typography

| Role | Face | Setting |
| --- | --- | --- |
| Countdown and final numerals | Cormorant Variable 400 | `font-variant-numeric: lining-nums tabular-nums` |
| Celebration headline | Cormorant 500 + Noto Serif TC 500 | tracking `.02em` |
| UI, labels, body | Jost Variable 400/500 + Noto Sans TC 400/500 | labels `.14em` tracking for Latin, `.06em` for CJK |

- **Cormorant defaults to old-style, proportional figures** (measured: the digit 1 is 332 units wide, 0 is 477, and heights vary). Without `lining-nums tabular-nums` the clock will jitter and sit crooked. With both, every digit is 0.491em wide and about 0.64em tall. Set it globally on `.num`.
- Import `@fontsource-variable/cormorant`, `/jost`, `/noto-serif-tc`, `/noto-sans-tc` (their `index.css`). The CJK packages are split by `unicode-range`, so only the glyph blocks in use download.
- Before drawing text to any canvas texture: `await document.fonts.load("500 96px 'Noto Serif TC Variable'", text)`.
- Numerals: solid `--plat-50`. SEC only: `--gold-100`. No animated gradient text.

### 1.3 Surfaces, glow, icons, motion

- **One glass recipe:** `background:var(--glass); backdrop-filter:var(--glass-blur); box-shadow:0 0 0 .5px var(--hairline),var(--shadow-float)`. Used by dock, drawers, YouTube panel, modals. Text placed straight on the scene gets `text-shadow:0 0 24px rgb(4 6 11 / .7)` and no box.
- On `low` quality tier replace `backdrop-filter` with `--glass-strong`: blur over an animating canvas is expensive.
- **Glow** (`--glow-gold`) appears on at most one HUD element at a time: the active primary action.
- **Icons:** Lucide, 20px, `stroke-width:1.5`, `currentColor`. Import named icons and use `createElement`; do not ship the whole set. Verified to exist in 1.97: `Sparkles Building2 MonitorPlay Grape SlidersHorizontal MessageSquareText Send Volume2 VolumeX Share2 Settings2 Eye EyeOff X Maximize2 Minimize2 Heart PartyPopper Megaphone Flame Music2 Timer RotateCcw Hammer Crosshair Bell Check Copy AudioLines Play`. **`Youtube` does not exist** (brand icons were removed); use `MonitorPlay`.
- Buttons: hover raises text from `--text-2` to `--text` plus `--hairline-strong`; press `scale(.97)`; focus-visible `outline:1.5px solid var(--gold-300); outline-offset:3px`. Touch targets ≥44px.
- Panels enter with 12px translate + opacity over `--t-panel` `--ease-out`; exit in `--t-ui`. No bounce except final numerals.
- `prefers-reduced-motion`: no camera shake, parallax, drift or danmaku travel (danmaku fades in place); camera moves become 400ms fades through black.
- **Photosensitivity:** full-screen flash is capped at 3 per second and peak opacity .35, always (the prototype reached .78, `P:1441`).

---

## 2. HUD & layout

### 2.1 The 85% rule

In the default state of every phase (no drawer, panel or modal the user opened), the union of HUD bounding boxes covers ≤15% of the viewport. Budget at 1440×900: hero groups 7.3%, dock 2.4%, top bar 2.0% = **11.7%**. Panels a user opens are outside the budget, but the 3D composition re-centres in the space left over (§2.6).

### 2.2 Desktop zones (1440×900 reference)

```
┌──────────────────────────────────────────────────────────────┐ 0
│ KL·27            2027 KLCC 跨年狂歡倒數          ♪  ⤴  ⚙  ◉ │ 24–60   top bar
│                          │ │                                 │
│  · · · danmaku band 12–34vh, passes behind HUD · · · · · ·   │
│                          ┃ ┃                    ┌──────────┐ │ 80      YouTube panel
│  ┌grapes┐    00   23     ┃ ┃     36   03        │ (if open)│ │         top-right
│  │drawer│    天   時     ┃━┃     分   秒        └──────────┘ │ ~46vh   hero flanks
│  └──────┘                ┃ ┃                                 │
│                          ┃ ┃                                 │
│                     ▁▁▁▁ stage ▁▁▁▁                          │ 74–89vh
│            [ context slot: actions OR grape strip ]          │ bottom 100
│              [齊射 雙塔 舞台 葡萄 │ 特效 彈幕]               │ bottom 24, h 64
└──────────────────────────────────────────────────────────────┘
```

| Zone | Position | Contents |
| --- | --- | --- |
| Top bar | inset 24px, h 36, no background | Left: monogram `KL·27`; beneath it a 96px integrity hairline that exists only while HP<100. Centre: event title (`--fs-lead`, display face). Right: 4 icon buttons — sound, share, settings, zen. |
| Hero | see 2.3 | Phase-dependent. |
| Dock | bottom 24, centred, h 64, max-w 560, glass | 5 controls + danmaku trigger. |
| Context slot | bottom 100, centred, max-w 520, h ≤72 | **One occupant.** Grape strip outranks action buttons. |
| FX drawer | bottom 100, centred, 560×≤232, glass | Opens upward from the dock and replaces the context slot while open. |
| Grape drawer | left 24, top 80, w 340, max-h `calc(100dvh - 200px)`, scrolls inside | |
| YouTube panel | right 24, top 80, w 400 (expanded 640) | Header 40 + 16:9 player; the source chooser expands below. |
| Audio pill | right 24, top 80 | Exactly where the video was. |
| Toast | top 72, centred | One at a time, 2.4s, `role="status"`. |

The top bar is `pointer-events:none` except its buttons, so clicking the sky works everywhere else.

### 2.3 Hero

**`flank`** (free width ≥1090px and landscape): two groups of two units.
```css
.hero--flank .group { position:fixed; top:46vh; transform:translateY(-50%); display:flex; gap:48px }
/* tower pair half-width ≈ 14.4vh in the countdown shot, plus air */
.group--l { right:calc(100vw - var(--axis-x) + 15vh + 48px) }
.group--r { left: calc(var(--axis-x) + 15vh + 48px) }
```
`--axis-x` is the screen x of the tower axis, written by `HudController` from the insets. Labels 天 時 分 秒 sit under the digits in `--text-3`. Under the right group, one `--fs-label` line: `2027.01.01 00:00`. When a digit changes, it cross-fades with 6px of vertical travel in 260ms; unchanged digits do not move.

**`stack`** (portrait, or free width <1090 with nothing open): one row of four units at `top:66vh`, centred; digits `clamp(44px,14.5vw,72px)`; gap 5vw. The portrait camera puts the tower bases at 65vh, so the row sits over the dark lake. Hide the stage banner text here.

**`mini`** (any panel open that leaves <1090 free, or phone with panel open): the top-bar title is replaced by `00 : 23 : 36 : 03` at 22px.

**final10:** one numeral, centred on `--axis-x` at 58vh (phone 60vh). Size: `10` = `min(40vh,42vw)`, single digits = `min(56vh,60vw)`. Colour `--gold-100`; last three `--plat-50`. Each numeral: 0ms scale 1.28, opacity 0, blur 10px → 240ms scale 1 (`--ease-strike`) → hold → last 200ms opacity .0, scale .94. Animate `transform`/`opacity` on two alternating elements; never force reflow. No badge, no caption.

**celebrating:** 0–6s, headline (`state.headline`) centred at 30vh, letters rising 24px with 30ms stagger, a 1px gold rule drawing outward beneath. At 6s it shrinks and travels into the top-bar centre, replacing the title, and the sky is clear.

### 2.4 Dock and FX drawer

Dock (left→right), icon over 11px label; labels hide below 420px width but stay as `aria-label`:

| # | Label | Icon | Action | Prototype source |
| --- | --- | --- | --- | --- |
| 1 | 齊射 | Sparkles | 7-shell salvo. Gold primary. | salvoBtn |
| 2 | 雙塔 | Building2 | `tower:ignite`. When collapsed → 重建, Hammer, `tower:rebuild`. Disabled while collapsing/rebuilding. | towerShootBtn, rebuild |
| 3 | 舞台 | MonitorPlay | closed→visible→audioOnly→visible. A 4px gold dot when audio is live. | ytStageBtn |
| 4 | 葡萄 | Grape | toggle drawer | grapeTimerBtn |
| 5 | 特效 | SlidersHorizontal | toggle FX drawer | — |
| \| | 彈幕 | MessageSquareText | the dock morphs into a text field (same box, 220ms): input `maxlength=40`, Send, X. Enter sends and keeps focus; Esc restores. | danmakuForm |

FX drawer, three rows:
1. **煙花** — segmented picker, 8 chips: 自動 菊花 金柳 雙環 星芒 閃爍 愛心 終極. Sets the shell type used by sky clicks and salvos.
2. **現場** — 愛心齊放 `Heart`, 彩帶 `PartyPopper`, 派對喇叭 `Megaphone`, 轟炸雙塔 `Crosshair` (in `--danger` text), 終極禮花 `Flame`.
3. **模式** — switches: 狂歡過載, 現場電音. Text buttons: 十秒預演 `Timer`, 直接慶祝 `Play`, 返回倒數 `RotateCcw`.

Nothing from the prototype's 8-button bar or its hero buttons is lost; see §4.2.

Context slot actions: `countdown` — none. `celebrating` standing — 終極禮花. `collapsed` — 重建雙塔 (primary) and 返回倒數.

Keyboard (ignored while typing): Space salvo, T towers, S stage, G grapes, F FX, D danmaku, M mute, Z zen; Esc closes the topmost thing, then exits zen.

### 2.5 Panel exclusivity

- `DrawerId` is single-valued: FX and grape drawers can never both be open.
- YouTube may coexist with either on desktop. Opening FX collapses the source chooser and the 640px size, so YouTube ends at y=345 and FX starts at `100vh-332`. Minimum supported desktop height is 700px; below that, use the phone rules.
- Expanded YouTube requires width ≥1280 and closes the grape drawer if they would touch.

### 2.6 Composition follows the panels

`HudController` measures open panels and emits `ui:insets`. `CameraDirector` springs (0.8s critically damped) to `camera.setViewOffset(w,h, dx,dy, w,h)` with `dx=(insets.right-insets.left)/2`, `dy=(insets.bottom-insets.top)/2`, so the towers glide to the middle of the free area. Positive `dx` moves the picture left. `--axis-x = w/2 - dx`. three's `Reflector` mirrors this offset itself. Raycasts through `camera` stay correct.

### 2.7 Phone portrait (<720px wide, or height <700px)

Reference 390×844, `100dvh`, `env(safe-area-inset-*)` on all edges.

| y | Zone |
| --- | --- |
| 12–48 | top bar: monogram, title (ellipsis, 1 line), sound, zen, `⋯` holding share + settings |
| 56–302 | YouTube, if visible: full width −24, header 36 + 16:9 |
| 8–65vh | towers |
| 66–76vh | hero `stack` |
| above dock | grape strip (h 96) or context action |
| bottom 12 | dock h 60, full width −24, six equal cells |

- Grape and FX drawers are bottom sheets that **cover** the dock, max-h 56dvh, drag-down to close. Sheet top is ≥371px at 844; YouTube ends at 302. They cannot meet.
- Any sheet or YouTube open → hero `mini`.
- Landscape phone: hero `mini`, YouTube 280px wide top-right, sheets become 320px side sheets.

### 2.8 State table

`zen` is an independent flag over any phase, not a fourth phase; toggling it must never disturb the clock.

| | `countdown` | `final10` | `celebrating` | `zen` (overlay) |
| --- | --- | --- | --- | --- |
| Enters | diff >10s | diff ≤10s | diff ≤0, or 直接慶祝 | Eye button / Z |
| Hero | digits flank towers | single numeral in the gateway | headline 6s → top bar | hidden, except final numerals and the 6s headline |
| Top bar | full | opacity .35, title hidden | headline as title | hidden; the exit button shows for 2s after pointer movement |
| Dock | full | slides away (returns at 0+6s) | full | hidden |
| Context slot | empty | empty | grape strip → actions | grape strip stays only if running |
| Fireworks (auto) | none, only a facade shimmer every 24–32s | facade jets every second; single high ring at 5…1 | choreography §3.8, then sustained | unchanged |
| Manual fireworks | allowed: single shells, combo capped at normal size | allowed | full combo escalation | allowed |
| Vignette | none | pulses once per second, .25→.6 | none | same as phase |
| Audio | quiet; EDM if on | heartbeat + rising tick; music ducks 6dB | fanfare, airhorn, shells | unchanged |
| Bloom strength | .45 | .50 | .60 | same |
| YouTube video | user's choice | auto → audioOnly | stays audioOnly unless the user restores it | visually hidden, sound continues |
| Danmaku | user's only | paused | user + ambient every 2.4s, max 6 live | hidden |
| Crowd | slow sway, 30% lit | rises, claps on beat | full sea | same |
| Camera | `countdown` drift | `final10` push-in | `celebrating`/`collapse` | same + slow ±10u arc |

### 2.9 Entry gate

Browsers block audio until a gesture. First load shows the live scene with one centred button, `進入現場` (Enter), and a text link `靜音進入`. Clicking runs `audio.unlock()`. If midnight comes first, the gate dissolves by itself, visuals run, and a pill reads `輕觸開啟聲音`. Never block the countdown on the gate.

---

## 3. 3D scene (Three.js r188, WebGLRenderer)

**1 unit = 5 m. +Y up. Camera looks toward −Z. Ground y=0.** Left tower x=−10.4, right tower x=+10.4, both z=0.

Two r188 changes that will bite anyone writing from memory: `THREE.Clock` is deprecated (use `THREE.Timer`), and `PCFSoftShadowMap` has been removed. This design uses **no shadow maps at all**.

### 3.1 Layout

| Element | Position |
| --- | --- |
| Skyline silhouettes | z −120 … −260 |
| Firework volume | x ±75, y 62–108, z −50 … −10 (behind the towers, so they silhouette) |
| Towers, plaza podium (box 44×2.4×18, dark stone) | z 0 |
| Lake (Reflector 700×300, y −0.4, centre z 160) | from z 10 to the horizon behind camera |
| Stage deck, floating on the lake | x ±15, z 40–50 |
| Crowd on the near promenade | z 56–84, y 0.6 rising to 2.2 |
| Countdown camera | z 176 |

### 3.2 Petronas Towers — `KlccTowers`

Real proportions: 452 m to the tip, bridge at 170 m, setbacks at floors 60/73/82/85/88. All merged into units:

| Part | y0–y1 | Radius (bottom→top) |
| --- | --- | --- |
| T1 | 0–51 | 4.62 → 4.62 |
| T2 | 51–62 | 4.15 → 4.05 |
| T3 | 62–70 | 3.55 → 3.45 |
| T4 | 70–72.6 | 2.85 → 2.80 |
| T5 | 72.6–75 | 2.10 → 1.90 |
| Cone, mast | 75–78, 78–85 | 1.7→.9, .8→.28 |
| Ring ball | y 85.4 | r .62, plus 5 thin tori |
| Spire, beacon | 85.8–90.4 | .22→.05, beacon sphere r .22 |

- **Plan section:** two overlapping squares (8-point star) with a semicircular lobe in each inner corner. For outer radius R the notch radius is `0.7654·R` and the lobe radius `0.17·R`. `profile()` and `loft()` in Appendix A generate it (8 points + 8×6 arc points).
- Add a setback ledge per tier: a loft 0.25 high, radius +0.12, brighter steel.
- **Annex ("bustle"):** each tower has a 44-storey cylinder beside it: r 2.3, height 37, at x ±(10.4+5.2), z −2.5, same material.
- **Facade:** one `MeshStandardMaterial` (`#AAB3C2`, metalness .92, roughness .34) with floors, window cells, crown gradient and fissures injected in `onBeforeCompile`. Floor pitch 0.85u. Bands are `fwidth`-filtered and fade to their average before they can shimmer. **Clone the material per tower**, each with its own `uHits`, and set a `customProgramCacheKey`. `uPower` is per tower.
- **Skybridge:** two decks, 12 long, at y 33.6 and 34.5, each with a warm glazed strip; four struts from (±6.0, 24, ±.35) up to (±.3, 33.4, ±.35), forming the inverted V. Group pivot at bridge centre.
- **Beacons:** red `(5,.35,.2)`; on for .18s every 1.6s, the two towers offset by .8s.
- **Hit proxies:** two invisible cylinders (r 5.2, h 90) and one box for the bridge, for raycasting.

### 3.3 Lake, plaza, skyline

- **Lake:** `Reflector` at half resolution (512×320 on medium) with the custom shader in Appendix A: vertical 7-tap smear, small ripples, Fresnel clamped to .62. Hide the crowd and stage beams from the mirror: in `onBeforeRender` wrap, or put them on layer 1 and call `lake.getReflectionCamera(camera).layers.set(0)` once, with `camera.layers.enable(1)` — **do this right after creating the lake**, since the reflection camera is cloned from the main camera on first use.
- `low` tier: no Reflector. Use a dark plane with two vertical gold gradient quads faking the tower reflections.
- **Lake Symphony:** 24 fountain emitters along an arc at z 22, 2–7u high following `beat`. Off in `countdown` except a gentle 6-jet swell every 30s.
- **Skyline:** one merged mesh of ~90 boxes in `#0A0E17`, heights 6–28, with sparse 1.5% window dots. Three recognisable silhouettes: KL Tower (x −95, 60 high, pod near the top), Merdeka 118 (x 120, 105 high, faceted, spire), Exchange 106 (x 78, 68 high). None may cross x ±30. Fog does the rest.
- **Sky:** gradient dome (Appendix A) and 600 stars above y 60, no twinkle faster than 3s. No moon.

### 3.4 Stage & crowd — `ConcertStage`

A black architectural portal, not a neon box.

- Deck 30×1×10 at z 45. Portal truss 30w×12h: four box-truss towers and a double header from one `InstancedMesh` of 0.14-thick bars, matte black, with a single gold LED line along the header's inner edge.
- **LED screen** 22×8 at z 41: shader plane. 48 vertical bars, height from `beat` and an FFT texture; colour ramps `--gold-700`→`--gold-100`, platinum peak caps. Banner text `KUALA LUMPUR 2027` comes from a canvas texture. Peak HDR value 1.6 so it blooms lightly.
- **Audio-reactive source:** `AnalyserNode` (fftSize 128) on the master bus. A YouTube iframe's audio **cannot be analysed** (cross-origin), so while YouTube plays, drive the bars from a synthetic 128 BPM envelope.
- Two line-array speaker stacks. Three performer silhouettes (singer, guitar, DJ) as flat black shapes with rim light, bobbing on the beat.
- **Searchlights:** 6 open cones (h 90, r .3→5) with an additive shader: brightness falls along length and toward the edge, `depthWrite:false`. Colour `#F7E7B4` at .05 opacity in `countdown` (2 lit, 40s sweep), .10 in `celebrating` (6 lit, 9s sweep). They fade out within 12u of the camera.
- **Crowd:** instanced points in the promenade area; per-instance phase; vertex-shader sway. 90% warm gold/champagne, 10% platinum. High 2400, medium 1200, low 500. In front, one strip of 60 head-and-arm silhouettes in near black.

### 3.5 Light and post

- Environment: a five-panel studio scene through `PMREMGenerator` (Appendix A), `environmentIntensity .38`. Without it the metal renders black.
- Cool key `#DFE8FF` 0.9 from (−60,80,90); gold fill `#E8C97B` 0.7 from (70,20,50). In `final10` drop both to 40%: up close the steel edges otherwise blow out behind the numeral (seen in the render test).
- **Burst light:** one pooled set of 3 `PointLight`s (never add or remove lights at runtime; it recompiles shaders). Each burst takes the oldest, sets colour and intensity, decays over .5s.
- Chain: `RenderPass → UnrealBloomPass(half res, strength .45, radius .55, threshold 1.0) → OutputPass`. Composer target `HalfFloatType, samples:4`. `renderer.toneMapping = ACESFilmicToneMapping`, exposure 1.0; `OutputPass` applies it.
- **The bloom contract:** threshold is 1.0 in linear HDR. Lit surfaces stay below 1; only things meant to glow go above. Fireworks 1.5–3, windows ≤1.05, beacons 5, fissures 5. If towers wash out, lower their emission; do not raise the threshold.
- Sky flash: a uniform added in the sky dome, tinted by the shell, decaying in .25s. No white DOM overlay except at the moment of collapse, within the §1.3 cap.

### 3.6 Fireworks — `FireworksSystem`

**Stateless GPU particles.** Each star is one instance of an 8-segment ribbon. JS writes its birth data once; the vertex shader solves its whole path in closed form with drag:

`p(t) = p0 + (v0 − vt)·(1 − e^(−kt))/k + vt·t`, with `vt = (0, −g/k, 0)`

The ribbon samples the same function at earlier times, so trails are exact and cost no CPU. Particles are never iterated in JS. Shader: Appendix A.

- Ring buffer capacity: high 24 576, medium 12 288, low 5 120. Upload only what changed via `attribute.addUpdateRange()` and `clearUpdateRanges()` after render; split the range when it wraps. Keep the running sum of live stars; if a burst would overwrite living ones, scale its count down.
- Keep `uTime` small: `performance` time since scene start, rebased when idle past 30 min.
- All randomness comes from `mulberry32(seed)` in the event, so every client sees the same shell.
- **Rocket:** the same instance type. Flight T = 1.3–1.7s, k=.02, g=2; `v0 = vt + (target − p0 − vt·T)·k/(1 − e^(−kT))`; size 1.6, trail .35, plus 14 falling sparks. Launch points: barges at (±34, 0, 18), (±20, 0, 24) and the plaza. Schedule the burst at T in the FX scheduler, not with `setTimeout`.
- Extent ≈ v0/k. Do not trust v0 alone: 58/1.5 ≈ 39u eventual radius, 26u at 1.15s.

| Type | Stars (mega ×1.6) | Launch velocity | k | g | Life | Trail | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Chrysanthemum | 420 | sphere, 58 ±4% | 1.5 | 5 | 3.2 | .42 | inner 90-star pistil at 24 in the second colour |
| Golden willow | 340 | sphere, 28–50 | 1.1 | 6 | 5.2 | 1.10 | always champagne→ember, strobe .3 |
| Dual ring | 110+80 | two circles, 62 and 40 | 1.6 | 3 | 2.6 | .25 | planes tilted ±35° to each other |
| Starburst | 5×44 + 60 | radius of a 5-point star, 26–62, in the camera plane | 1.5 | 3 | 2.8 | .30 | crisp arms |
| Strobe | 260 | sphere, 20–52 | 1.3 | 4 | 3.8 | .08 | strobe 1, platinum, crackle audio |
| Heart | 200 | `x=16sin³t, y=13cos t−5cos2t−2cos3t−cos4t`, ×3.2 | 1.5 | 2 | 3.4 | .30 | camera plane, rose palette |
| Mega finale | 700 + 9 children | sphere 78; at .9s, 9 sub-shells of 90 | 1.4 | 5 | 4.2 | .60 | flash, shake .35 |

Palettes, linear HDR `[hot, cooling]`: champagne `(2.6,1.75,.62)→(1.5,.62,.12)`; platinum `(2,2.2,2.6)→(.9,1.1,1.8)`; rose `(2.6,.95,.9)→(1.4,.25,.35)`; ember `(2.8,.95,.22)→(1.2,.2,.04)`; sapphire `(.55,1.2,2.8)→(.12,.3,1.4)`. Auto weights: champagne 45, platinum 25, ember 12, rose 10, sapphire 8. One shell uses one palette.

**Shockwave ring:** a pool of 12 camera-facing quads with a ring shader; mega and tower hits only; .7s to r 22, additive .25.

**Pointer.** Pointerdown on the canvas: raycast the proxies first. A tower hit launches a shell at the hit point with `hitsTower:true`. Otherwise intersect the ray with the plane z=−25, clamp to y 45–112, x ±80. Dragging repeats every 160ms. More than 8px of finger movement in the first 90ms still counts as drag fire; the page never scrolls (`touch-action:none` on canvas).

**Combo.** Window 2.2s. Shown from ×3 as `×3` in 22px display type beside the last click, fading as the window runs out; no badge. In `celebrating`, every third shell from ×5 is mega; ×10 and ×20 add confetti and one danmaku. Outside `celebrating` the counter shows but shells do not escalate.

**Overdrive.** One random shell every .27s (35% mega, at most 14 rockets in flight), facade fire every 2.5s, beams at full. After 90s sustained, spacing eases to .6s to protect laptops.

### 3.7 Tower firing, destruction, rebuild

**Ignite (`tower:ignite`)**

| Emitter | Placement | Calm shimmer | Intense |
| --- | --- | --- | --- |
| Side tiers | outer and inner faces at y 20, 31, 42, 53, 64 | 2 tiers, 8 stars, outer faces | 5 tiers, 16 stars, both sides; ripple upward 90ms per tier |
| Spire fountains | y 91, ±27° cone, speed 16–30 | — | 60 stars each over .6s |
| Bridge waterfall | 24 points under the deck, v≈(±.6,−2,±.4), g 7, life 2.6, trail .7 | — | 240 stars over 1.8s, champagne |

Side jets: speed 11–20 mostly outward and slightly up, k 1.2, g 11, life 1.7.

**Integrity.** HP 100. Normal shell 16, mega 26 (prototype values). Damage counts only while `standing`. `StateMachine` owns HP; `KlccTowers` only displays it. Collapse is derived from HP reaching 0 and is never itself broadcast.

| HP | Visual |
| --- | --- |
| each hit | next `uHits` slot (5 per tower, oldest replaced): `x`=azimuth, `y`=height, `w` easing 0→1 in .3s. **Azimuth π/2 faces the camera.** Plus 40 sparks, 12 debris chunks, 6 smoke puffs, ring, shake .25 |
| ≤70 | thin smoke from the last two hits |
| ≤50 | `uPower` flickers; bridge sways ±.15u; danmaku `空中天橋開始晃動` |
| ≤25 | windows fail floor by floor from the top; sparks rain from the bridge; low rumble |

**Collapse** is a function of seconds since start, `t`, so it replays identically and never depends on frame rate.

| t (s) | Event |
| --- | --- |
| 0 | Silence for 120ms, lights out. Metallic snap. Flash .3. The bridge breaks at the middle. |
| 0–2.7 | **Bridge falls first.** Two halves: `y = 34 − 4.5t²`, rolling ∓1.1 rad/s; struts detach .1s later. Splash and dust at landing. |
| .4–2.4 | Six chained mega bursts, .35s apart, alternating towers, low to high. |
| .7 → | **Lean:** `θ = min(1.25, .010·cosh(1.12·(t−.7)))`. Left tower `rotation.z=+θ` (falls left), right `−θ` (falls right). Gives 2° at 2.5s, 14° at 4.2s, 35° at 5.0s. |
| 1.6 → | **Sink:** `y = −1.1·(t−1.6)^2.2`. −4.5 at 3.5s, −16 at 5.0s. |
| 2.6, 3.2, 3.8 | Tiers T5/T4, T3, T2 shear off: re-parent to the scene keeping world transform, then ballistic with the tangential velocity θ̇·r and random spin. |
| 1.2–5.4 | 420 debris chunks from the break lines (one `InstancedMesh`, analytic path + one bounce). |
| 3.0–6.0 | Dust: 90 soft billboards spreading from the bases as a low ring to r 55, 18 high, lit warm beneath, `depthWrite:false`. |
| 5.2 | Towers hidden behind dust → swap to rubble. Largest boom, confetti. `status='collapsed'`. |
| 6–12 | Dust thins. Rubble: 160 instanced slabs, two broken stumps (loft 0–7, jagged), one spire leaning out, 30 pulsing embers. |

Shake: trauma .5 at 0, .3 floor from 1.6, 1.0 at 5.2, decaying 1.1/s. Offset = trauma²·(1.4u, 1.1u, 0) of smooth noise at 14 Hz, roll trauma²·1.2°.

**Rebuild** (4.2s, `rebuilding`, inputs that need the tower are disabled):
0–.6 embers lift off and rubble dissolves into gold motes → .4–3.0 a horizontal gold **clip line** climbs from 0 to 91 (`uBuildY`: discard above it, emissive 3.0 within .5u below), tiers appearing with dark windows → 2.8 bridge halves slide in from both sides and lock with a chime and 40 sparks → 3.2–4.0 windows switch on floor by floor, bottom to top → 4.2 spire fountains, HP 100, `standing`. Camera: `rebuild`.

`tower.reset()` for rehearsal/reset is instant and does not play this.

### 3.8 Climax choreography — `ClimaxDirector`

Seconds after zero. One cancellable timeline; leaving `celebrating` cancels everything.

| t | |
| --- | --- |
| 0 | 7-mega salvo, fanfare, ignite intense, confetti, headline, camera pull-back. **Grape bell 1 if auto is on.** |
| .5 | airhorn (skipped if grapes are running) |
| 2, 4.5 | salvos of 6; ignite |
| 6 | headline docks; dock returns; overdrive on |
| 9 | danmaku `煙花往雙塔飛過去了`; camera begins toward `collapse` framing |
| 10–18 | five tower hits, 2s apart, 20 HP each, alternating sides |
| 18 | HP 0 → collapse |
| 26 | `aftermath`; context slot offers 重建雙塔 |
| 30 → | sustained overdrive until the user stops it |

Users who click the towers bring them down sooner; the timeline skips remaining hits if status is not `standing`. A user who rebuilds after the show gets a standing tower that stays standing: **automatic bombardment runs once per climax.**

The prototype dropped the towers about 4–5s after midnight (`P:2436`). It is stretched here so the opening sky, the towers' own show, and the fall each get their moment.

### 3.9 Camera — `CameraDirector`

| Shot | Desktop: fov, position → target | Portrait (aspect <.8) | Move |
| --- | --- | --- | --- |
| `countdown` | 36, (0,8,176) → (0,43,0) | 50, (0,10,172) → (0,24,0) | drift: x ±5 over 40s |
| `approach` | T−16s → T−10s, via (0,26,96) and (0,22,39), ending at final10-A | same | in-out |
| `final10` A→B | 54→50, (0,4,37)→(0,20,0) to (0,3,30)→(0,17,0) | 74→70, (0,4,37)→(0,20,0) to (0,3,31)→(0,17,0) | linear over 10s, plus 1.2u thrust on each second |
| `celebrating` | 46, (−26,8,176) → (0,58,0), arcing to (26,12,176) | 64, (−12,8,178) → (0,50,0) | 1.6s pull-back, then 40s arc, ping-pong |
| `collapse` | 42, (34,7,142) → (0,40,0) | 60, (24,7,150) → (0,34,0) | 3s ease; target y drops to 22 as they fall |
| `aftermath` | 40, (18,20,130) → (0,18,0) | 60, (10,20,140) → (0,20,0) | 5s, then joins the celebrating arc |
| `rebuild` | 40, (−40,14,150) → (0,40,0) | 60, (−24,14,155) → (0,34,0) | 4.2s orbit of 14° |

Computed framing, in % of viewport: `countdown` desktop — towers x 41–59, spire top 12, base 88, bridge 58, stage 74–89. Portrait — x 29–71, top 10, base 65. `final10-B` desktop — bridge at y 9 and a clear gap from x 37–63 below it, which is where the numeral goes; portrait bridge at y 23, gap x 22–78. `celebrating` — spire tops at 31, leaving the upper third for shells.

- The path from `countdown` to `final10` crosses the stage at z 40–50, so it **must** pass over it through (0,26,96) and (0,22,39), then descend behind the LED screen. Stay above y 15 until z<39.5. Both `final10` shots lie wholly between stage and towers (z ≤37), so the stage is behind the camera for the last ten seconds.
- A rehearsal starts at T−10.4s: skip `approach`, use a 1.4s move through the same waypoint.
- Interpolate position on a Catmull-Rom curve, target and fov separately. Pointer parallax: x ±2.4, y ±1.2 at the camera, critically damped .6s, off on touch.
- On intermediate aspects (.8–1.4) interpolate the two columns by aspect.

### 3.10 Quality

| | high | medium | low |
| --- | --- | --- | --- |
| Pixel ratio cap | 2 | 1.5 | 1 |
| MSAA samples | 4 | 2 | 0 |
| Bloom | half res | half res | quarter res |
| Reflection | half res | 512 | faked |
| Searchlights | 6 | 4 | 2 |

Start `high` on desktop, `medium` on touch. If the median frame over 2s exceeds 20ms, step down; never step up automatically. Lock changes from T−15s to T+6s. `?q=low|medium|high` overrides. Targets: 60fps on an M-series laptop at `high`; 30fps or better on a mid-range phone at `medium`; under 150 draw calls. On `webglcontextlost`: `preventDefault`, keep the DOM clock running, rebuild on restore. If WebGL is unavailable, show the HUD over a CSS gradient.

---

## 4. Feature parity

### 4.1 Requirements (all nine rows of the handoff; "8 implemented" + #9 deferred)

| # | Requirement | Where | Acceptance |
| --- | --- | --- | --- |
| 1 | Countdown, fireworks, big celebration | §2.3, §3.6, §3.8 | Rehearsal runs 10→0→climax unattended. |
| 2 | **Restraint before zero** | §2.8 | Idle in `countdown` for 2 minutes: zero rockets launched. Only facade shimmer. |
| 3 | Concert stage and crowd | §3.4 | Visible in `countdown` and `celebrating` framings. |
| 4 | Building fires fireworks, then collapses | §3.7–3.8 | Ignite precedes first hit; collapse at HP 0. |
| 5 | YouTube presets and any link | §4.3 | 4 presets + every URL form parse. |
| 6 | The building is KLCC | §3.2 | Star plan, setbacks, bridge with inverted-V struts, spires. |
| 7 | **Hide video, keep sound** | §4.3 | iframe element identity and `src` unchanged across the transition. |
| 8 | 12 grapes with correct rules | §4.4 | Bell 1 within 50ms of zero in auto mode; 12th bell at 33s. |
| 9 | Hosting + real-time with friends | §5.4 | Out of scope now. Seam only; `dist/` ready. |

### 4.2 Prototype controls → new home

電音/音效 → FX switch / top bar · 找朋友 → Share · 自訂 → Settings · 純淨 → zen · KLCC 噴煙花 → dock 雙塔 · 轟炸 → FX · 重建 → dock 雙塔 + context slot · 7 連齊射 → dock 齊射 · 彩帶, 喇叭, 過載, 愛心 → FX · 葡萄 → dock · 10 秒倒數, 直接引爆, 返回倒數 → FX · 終極禮花 → FX + context slot · HP bar → hairline under the monogram · Combo → near the pointer · danmaku form → dock morph.

### 4.3 YouTube stage

Presets: `3o0T4z6oT4Y` Tomorrowland 2026 主舞台 (default) · `TidwOi0NMI0` Alesso · Tomorrowland 2026 · `Fpn1imb9qZg` Coldplay · A Sky Full Of Stars · `uzWj241wjvA` Coachella 2026.

Parser: port `extractYouTubeId` (`P:2947`): bare 11-character ID, `watch?v=`, `youtu.be/`, `embed/`, `live/`, `shorts/`. Also accept `m.` and `music.` hosts. Reject others with a toast. Validate against `/^[\w-]{11}$/` before building any URL, **including IDs arriving in a share code**.

```html
<iframe id="yt-frame" title="YouTube 演唱會" allowfullscreen
  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
  referrerpolicy="strict-origin-when-cross-origin"></iframe>
<!-- src: https://www.youtube-nocookie.com/embed/ID?autoplay=1&rel=0&playsinline=1&enablejsapi=1&origin=<location.origin> -->
```

**The keep-audio contract**
```css
.yt[data-mode="audioOnly"] { opacity:0; pointer-events:none; transform:scale(.05); transform-origin:100% 0; visibility:visible }
.yt[data-mode="closed"]    { display:none } /* the only state allowed to clear src */
```
1. The iframe is created once and **never moved in the DOM**. Re-parenting reloads it and kills the sound. Every layout (panel, expanded, phone, zen) is CSS on the same element.
2. In `audioOnly`: never `display:none`, `visibility:hidden`, `content-visibility`, a zero size, or a change to `src`. Set `inert` on the panel so focus cannot enter it.
3. Auto-hide fires once on entering `final10`, and on `celebrating` only if `final10` was skipped. If the user restores the video during the show, it stays.
4. The pill `AudioLines · 現場聲音播放中` restores it on click. Only X stops playback.
5. Loading a video stops the EDM loop, and starting EDM while YouTube is live asks nothing: it simply shows `YouTube 播放中` and stays off.
6. Our mute button mutes our synth. Also forward it best-effort: `postMessage(JSON.stringify({event:'command',func:muted?'mute':'unMute',args:[]}),'https://www.youtube-nocookie.com')`.
7. Test over `http://localhost` or HTTPS. YouTube refuses embeds from `file://`.

Note for the owner: hiding a playing YouTube video is what was asked for, but YouTube's developer policies discourage background-only playback. That is fine for a private party; reconsider it before promoting the site publicly.

### 4.4 Twelve grapes

- Modes: `spain` 3000ms (12 bells, 36s) and `fast` 1000ms (12s). Options, all persisted: 預備鐘 (on), 跨年自動開始 (on), 桌底模式 (off).
- Prep: 4 double chimes 950ms apart, labelled `先別吃`; then bell 1. **Auto-start at midnight skips prep.**
- Timing: absolute. `startedAt` is fixed once and index = `floor((now−startedAt)/interval)+1`; audio is scheduled ahead on `AudioContext` time. No chained intervals.
- Drawer: mode segment, large `n / 12` numeral, wish line, 6×2 progress dots, options, start/reset. Dots: hairline ring (waiting), gold fill with one pulse (now), platinum check (eaten). No green or purple.
- Strip (used when auto-started, or when the drawer closes while running): 12 dots in a row, `第 4 響 · 心情愉快、遠離煩惱`, X. It keeps the sky clear. X asks once: `停止葡萄計時？`.
- Wishes: copy the 12 strings from `P:3129` into `strings.ts`. Under-table suffix `（桌底加油）`; prep text `快坐到桌子底下`.
- Finish: bell 12 rings at G4, +1 interval → confetti, danmaku, `12 顆完成，慢慢吃再乾杯`. Show once in the drawer: `小心噎到，幼童請勿整顆食用`.
- While running, airhorn is suppressed and explosions duck 5dB, so the bells are heard.

### 4.5 Audio engine

Port every voice from `PartyAudioEngine` (`P:834–1184`) with its frequencies and envelopes unchanged; change the plumbing.

```
voices → sfxBus ─┐
bells ─→ bellBus ─┼→ master → DynamicsCompressor(−14dB, 6:1) → analyser → destination
edm  ─→ edmBus ──┘
```

| File | Voices |
| --- | --- |
| `voices/fireworks.ts` | launch, explosion, crackle |
| `voices/ceremony.ts` | tick, airhorn, fanfare, and new `heartbeat`: two sines 58→38Hz, .11s, 180ms apart |
| `voices/collapse.ts` | collapse (extend the 2s rumble to 5.5s in three swells), new `rebuild`: rising filtered noise + G5 chime |
| `voices/bells.ts` | bell (E4; 12th G4), prepChime |
| `edm.ts` | 8-step 130 BPM loop |

- EDM: replace `setInterval` with a 25ms look-ahead scheduler (120ms horizon) at `60/130/2` = .2308s per step. Emit `audio:beat`.
- Cap polyphony: 10 explosions, 6 launches; drop the quietest. Vary explosion power with distance, delay .1–.3s for depth, pan by x.
- `unlock()` creates/resumes the context inside a gesture. Muting ramps `master` to 0 in 40ms instead of refusing to play, so schedules stay aligned.

### 4.6 Settings, share, danmaku

- **Settings modal:** title (≤28), headline (≤28), datetime-local, presets 2027 跨年 / 1 分鐘 / 10 秒. Saving resets the tower and returns to `countdown`. Persist `{title, headline, targetTime, ytVideoId, muted, grapes}` under `klcc2027.v3`; import title/headline once from `celebration_countdown_v2` if present.
- **Share modal:** code + copy, and an import field. Payload `{t,h,ts,yt}`, Base64 of UTF‑8 JSON, byte-compatible with the prototype so old codes work. Encode with `TextEncoder` rather than `unescape`. On import, treat it as untrusted: check types, trim to 28, require finite `ts`, validate `yt`. Also accept `#p=<code>` in the URL, showing the import modal prefilled; do not apply silently.
- Modals use `<dialog>` with `showModal()`: focus trap, Esc and top layer come free.
- **Danmaku:** 5 fixed lanes between 12 and 34vh; a lane is reused only after its previous item has cleared the right edge, so text never overlaps. Ambient: Jost/Noto Sans 400, 18px, `rgb(211 217 228/.72)`. User's own: 22px `--gold-100`, 1px hairline rule beneath, no box. 11s crossing (WAAPI transform). Always `textContent`. Ambient lines: reuse `P:2251` with emoji removed.

### 4.7 Prototype defects not to carry over

| Prototype | Do instead |
| --- | --- |
| Grape auto-start sits inside `launchTowerBarrage` (`P:2195`), so it began ~2.4s late, restarted at 3.9s, and fired whenever someone bombed the tower | Trigger only from `phase:changed → celebrating` |
| Default target is always *next* January 1 (`P:2298`): reloading at 00:05 on New Year's Day shows a 365-day countdown | Default is fixed: `new Date(2027,0,1)` local time. If already past on load → `celebrating` with `late:true`: headline docked, towers standing, no automatic bombardment, button `重播跨年時刻` |
| Many uncancelled `setTimeout`s; reset mid-climax still explodes | One `Scheduler` with scopes; `scope.cancel()` on phase change |
| Physics per frame, so 120Hz screens run twice as fast | Everything is a function of time |
| Any random shell near the towers could damage them, so overdrive wrecked them unasked | Damage only when `hitsTower` is true |
| Dozens of shells each trigger CSS shake on the entire UI | Only the camera shakes; the HUD stays still |

---

## 5. Project

### 5.1 `package.json`

```json
{
  "name": "klcc-2027-countdown",
  "private": true,
  "version": "1.0.0",
  "type": "module",
  "engines": { "node": "^20.19.0 || >=22.12.0" },
  "scripts": {
    "dev": "vite",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "@fontsource-variable/cormorant": "6.0.2",
    "@fontsource-variable/jost": "6.0.1",
    "@fontsource-variable/noto-sans-tc": "6.0.1",
    "@fontsource-variable/noto-serif-tc": "6.0.1",
    "canvas-confetti": "1.9.4",
    "lucide": "1.97.0",
    "three": "0.188.0"
  },
  "devDependencies": {
    "@types/canvas-confetti": "1.9.0",
    "@types/three": "0.188.0",
    "typescript": "7.1.2",
    "vite": "8.4.6",
    "vitest": "5.1.2"
  }
}
```

`vite.config.ts`: `base:'./'`, `build:{outDir:'dist', target:'es2022'}`. `tsconfig.json`: `strict`, `noUncheckedIndexedAccess`, `target ES2022`, `module ESNext`, `moduleResolution bundler`, `lib ["ES2023","DOM","DOM.Iterable"]`, `types ["vite/client"]`, `skipLibCheck`. Import addons from `three/addons/...`. Confetti uses the five palette golds/platinum only.

### 5.2 Files

```
countdown anniversary/
├─ index.html            package.json  tsconfig.json  vite.config.ts  .gitignore
├─ public/favicon.svg
├─ tests/                stateMachine · youtubeId · partyCode · grapeTimer · collapse · eventBus
└─ src/
   ├─ main.ts            composition root: creates everything, wires the bus, no logic
   ├─ core/
   │  ├─ types.ts  PartyEventBus.ts  SyncAdapter.ts (Local + Memory)  StateMachine.ts
   │  ├─ Scheduler.ts    scoped, cancellable timelines driven by one clock
   │  ├─ ClimaxDirector.ts  prefs.ts  partyCode.ts  rng.ts
   ├─ scene/
   │  ├─ SceneManager.ts  CameraDirector.ts  PostFX.ts  Environment.ts  QualityManager.ts
   │  ├─ towers/   KlccTowers.ts  towerGeometry.ts  facadeMaterial.ts  collapse.ts  Rubble.ts
   │  ├─ fireworks/ FireworksSystem.ts  starShader.ts  shells.ts  palettes.ts  Shockwaves.ts
   │  ├─ stage/    ConcertStage.ts  LedScreen.ts  Searchlights.ts  Crowd.ts
   │  ├─ world/    Lake.ts  Skyline.ts  Sky.ts
   │  ├─ Smoke.ts  Debris.ts
   │  └─ PointerInput.ts
   ├─ audio/       AudioEngine.ts  edm.ts  voices/{fireworks,ceremony,collapse,bells}.ts
   ├─ features/    YouTubeStage.ts  youtubeId.ts  GrapeTimer.ts  Danmaku.ts  Combo.ts  Confetti.ts
   ├─ ui/          HudController.ts  TopBar.ts  Hero.ts  Dock.ts  FxDrawer.ts  GrapePanel.ts
   │               SettingsModal.ts  ShareModal.ts  EntryGate.ts  Toast.ts  icons.ts  dom.ts
   ├─ content/strings.ts
   └─ styles/      tokens.css  base.css  hud.css  panels.css
```

`collapse.ts` holds pure functions `(t) → {theta, sink, bridgeY}` so it can be unit tested.

### 5.3 Contracts (type-checked)

```ts
import type * as THREE from 'three';

// ───────── src/core/types.ts ─────────
export type Phase = 'countdown' | 'final10' | 'celebrating';
export type TowerStatus = 'standing' | 'collapsing' | 'collapsed' | 'rebuilding';
export type ShellType = 'chrysanthemum' | 'willow' | 'ring' | 'starburst' | 'strobe' | 'heart' | 'mega';
export type PaletteId = 'champagne' | 'platinum' | 'rose' | 'ember' | 'sapphire';
export type CameraShot = 'countdown' | 'approach' | 'final10' | 'celebrating' | 'collapse' | 'aftermath' | 'rebuild';
export type QualityTier = 'high' | 'medium' | 'low';
export type YouTubeMode = 'closed' | 'visible' | 'audioOnly';
export type DrawerId = 'fx' | 'grapes' | null;
export type GrapeMode = 'spain' | 'fast';
export type Vec3 = [x: number, y: number, z: number];

export interface PartyConfig { title: string; headline: string; targetTime: number; ytVideoId: string }

// ───────── src/core/PartyEventBus.ts ─────────
/** SHARED events: serialisable user intents. The only things a SyncAdapter ever transports. */
export interface SharedEvents {
  'fx:launch':      { type: ShellType; palette: PaletteId; target: Vec3; hitsTower: boolean };
  'fx:salvo':       { count: number; mega: boolean };
  'fx:heart':       Record<string, never>;
  'fx:finale':      Record<string, never>;
  'fx:confetti':    { intense: boolean };
  'fx:airhorn':     Record<string, never>;
  'tower:ignite':   Record<string, never>;
  'tower:barrage':  Record<string, never>;
  'tower:damage':   { amount: number; side: 'L' | 'R'; azimuth: number; y: number };
  'tower:rebuild':  Record<string, never>;
  'danmaku:send':   { text: string; author?: string };
  'config:apply':   PartyConfig;
  'countdown:rehearse': { targetTime: number };
  'countdown:celebrate': Record<string, never>;
  'countdown:reset': { targetTime: number };
  'yt:load':        { videoId: string };
}
/** LOCAL events: derived state and per-viewer UI. Never transported. */
export interface LocalEvents {
  'phase:changed':  { from: Phase | null; to: Phase; late: boolean };
  'countdown:tick': { totalSec: number; days: number; hours: number; mins: number; secs: number };
  'countdown:second': { sec: number };              // 10 … 1, once each
  'tower:hp':       { hp: number; status: TowerStatus };
  'tower:status':   { status: TowerStatus };
  'shell:burst':    { position: Vec3; type: ShellType; mega: boolean };
  'audio:beat':     { step: number; kick: boolean };
  'audio:state':    { muted: boolean; edm: boolean };
  'yt:mode':        { mode: YouTubeMode; videoId: string };
  'grapes:tick':    { index: number; prep: number; done: boolean };
  'combo:changed':  { count: number };
  'ui:drawer':      { open: DrawerId };
  'ui:zen':         { on: boolean };
  'ui:overdrive':   { on: boolean };
  'ui:insets':      { top: number; right: number; bottom: number; left: number };
  'ui:toast':       { text: string };
  'quality:changed': { tier: QualityTier };
}
export type AllEvents = SharedEvents & LocalEvents;

export interface EventMeta { id: string; origin: string; at: number; seed: number; remote: boolean }
export type Handler<K extends keyof AllEvents> = (payload: AllEvents[K], meta: EventMeta) => void;

export interface PartyEventBus {
  on<K extends keyof AllEvents>(type: K, fn: Handler<K>): () => void;
  /** Local-only events. */
  emit<K extends keyof LocalEvents>(type: K, payload: LocalEvents[K]): void;
  /** Shared intents: stamps id/origin/at/seed, delivers locally at once, then hands to the adapter. */
  dispatch<K extends keyof SharedEvents>(type: K, payload: SharedEvents[K]): void;
  attach(adapter: SyncAdapter): Promise<void>;
}

// ───────── src/core/SyncAdapter.ts ─────────
export type SyncEnvelope = { [K in keyof SharedEvents]: {
  v: 1; id: string; type: K; payload: SharedEvents[K]; origin: string; at: number; seed: number } }[keyof SharedEvents];
export interface SyncAdapter {
  readonly kind: 'local' | 'memory' | 'firebase';
  connect(onRemote: (e: SyncEnvelope) => void): Promise<void>;
  publish(e: SyncEnvelope): void;
  /** Milliseconds to add to Date.now(); 0 for local. Firebase: .info/serverTimeOffset. */
  clockOffset(): number;
  disconnect(): void;
}

// ───────── src/core/StateMachine.ts ─────────
export interface AppState extends PartyConfig {
  phase: Phase; zen: boolean; overdrive: boolean; tower: { hp: number; status: TowerStatus };
}
export interface StateMachine {
  readonly state: Readonly<AppState>;
  start(): void;
  /** Called every 100 ms and on visibilitychange. */
  evaluate(now: number): void;
  setZen(on: boolean): void;
  setOverdrive(on: boolean): void;
}

// ───────── src/scene ─────────
export interface FrameContext { time: number; dt: number; phase: Phase; beat: number; tier: QualityTier; reducedMotion: boolean }
export interface SceneModule { readonly root: THREE.Object3D; update(ctx: FrameContext): void; setQuality(t: QualityTier): void; dispose(): void }
export interface SceneManager {
  readonly scene: THREE.Scene; readonly camera: THREE.PerspectiveCamera; readonly renderer: THREE.WebGLRenderer;
  add(m: SceneModule): void; start(): void; resize(w: number, h: number): void;
}
export interface CameraDirector {
  cut(shot: CameraShot): void;
  moveTo(shot: CameraShot, seconds?: number): void;
  /** trauma 0..1, additive, clamped */
  shake(trauma: number): void;
  setPointer(nx: number, ny: number): void;
  setInsets(i: LocalEvents['ui:insets']): void;
}
export interface KlccTowers extends SceneModule {
  readonly status: TowerStatus;
  readonly hitProxies: readonly THREE.Mesh[];
  ignite(intense: boolean, seed: number): void;
  applyHit(hit: SharedEvents['tower:damage'], hpAfter: number): void;
  collapse(seed: number): void;
  rebuild(): void;
}
export interface ShellSpec { type: ShellType; palette: PaletteId; target: Vec3; seed: number; mega: boolean; hitsTower: boolean; from?: Vec3 }
export interface EmitterSpec { origin: Vec3; dir: Vec3; spread: number; speed: [number, number]; count: number;
  life: [number, number]; drag: number; gravity: number; palette: PaletteId; size: number; trail: number }
export interface FireworksSystem extends SceneModule {
  launch(s: ShellSpec): void; burst(s: ShellSpec): void; emit(e: EmitterSpec, seed: number): void; clear(): void;
}
export interface ConcertStage extends SceneModule { setVideoAccent(on: boolean): void; setBannerText(t: string): void }

// ───────── src/audio/AudioEngine.ts ─────────
export type SfxName = 'launch' | 'explosion' | 'crackle' | 'tick' | 'airhorn' | 'fanfare' | 'collapse' | 'bell' | 'prepChime' | 'heartbeat' | 'rebuild';
export interface AudioEngine {
  unlock(): Promise<void>;
  play(name: SfxName, opts?: { power?: number; sec?: number; last?: boolean; pan?: number; at?: number }): void;
  setMuted(m: boolean): void; readonly muted: boolean;
  startEdm(): void; stopEdm(): void; readonly edmPlaying: boolean;
  duck(db: number, seconds: number): void;
  readonly now: number;
}

// ───────── src/features ─────────
export interface YouTubeStage {
  readonly mode: YouTubeMode; readonly videoId: string;
  load(id: string): void; show(): void; hideKeepAudio(): void; close(): void; toggleSize(): void;
}
export interface GrapeTimer {
  readonly running: boolean; mode: GrapeMode; prep: boolean; auto: boolean; underTable: boolean;
  start(o?: { skipPrep?: boolean }): void; reset(): void; update(now: number): void;
}
export interface HudController { mount(root: HTMLElement): void; setPhase(p: Phase): void; openDrawer(d: DrawerId): void; setZen(on: boolean): void }
```

### 5.4 Ownership and flow

```
Pointer / HUD ──dispatch(shared intent)──▶ PartyEventBus ──▶ SyncAdapter ⇢ (later) Firebase ⇢ others
                                              │  same handler for local and remote
        ┌───────────────┬─────────────────────┼──────────────┬───────────────┐
   StateMachine    FireworksSystem       KlccTowers      AudioEngine      Danmaku …
        └─ emits phase:changed, tower:hp, countdown:second ─▶ HUD, Camera, Climax, Grapes, YouTube
```

1. Only `StateMachine` writes `phase` and `hp`. Only `main.ts` knows concrete classes. Modules never import each other across folders; they use the bus or an injected interface.
2. UI never calls the scene directly. A click dispatches an intent; the effect happens in its handler. That is what makes multiplayer a drop-in.
3. `StateMachine.evaluate` uses `Date.now()+adapter.clockOffset()`; animation uses `performance.now()`.
4. Receivers drop duplicate `id`s (last 500) and FX intents older than 5s. The bus never re-publishes a `remote` event.
5. A shell that hits a tower: on burst, **only the originating client** dispatches `tower:damage`. Otherwise N viewers would do N× damage.
6. `ClimaxDirector` runs locally on every client from the shared target time with a seed derived from `targetTime`; its scripted effects are not broadcast, and its hits go to `StateMachine` directly.
7. Rate limits at dispatch: 8 `fx:launch`/s, 1 danmaku/s.

Later, `FirebaseSyncAdapter` maps `publish` to `rooms/{id}/events` (push), keeps config and HP under `rooms/{id}/state` (HP by transaction), and `clockOffset` to `.info/serverTimeOffset`. No other file should need to change. Hosting will need only `public: "dist"`.

---

## 6. Build order & verification

Run `npm run typecheck && npm test` after each milestone. If time runs short, stop after a finished milestone rather than half of the next.

- [ ] **M1 Core.** Scaffold, tokens, fonts, bus, state machine, scheduler, prefs, party code, YouTube parser, unit tests.
  *Check:* fake clock crosses 11→10→0 once each; an old prototype code imports; late load gives `late:true`.
- [ ] **M2 Towers on the lake.** Port Appendix A into modules, sky, environment, post, camera shots, quality.
  *Check:* matches the framing percentages in §3.9 at 1440×900 and 390×844. Windows do not shimmer during drift.
- [ ] **M3 HUD.** Top bar, hero in all modes, dock, FX drawer, modals, gate, toast, zen.
  *Check:* digits never touch the towers at 1440×900, 1280×720, 1920×1080. In the console, sum HUD rects ≤15%.
- [ ] **M4 Fireworks and audio.** Seven shells, pointer, combo, palettes; all voices.
  *Check:* each type identifiable from a still. Two minutes idle in `countdown` → no rockets.
- [ ] **M5 The show.** final10, climax, damage, collapse, rebuild.
  *Check:* rehearsal end to end. Bridge moves before the towers; left goes left, right goes right. Reset at t=12 stops everything. Rebuild → collapse → rebuild 3× with stable `renderer.info.memory`.
- [ ] **M6 YouTube and grapes.** ← **minimum complete product**
  *Check:* play a preset, run the rehearsal, sound continues uninterrupted through zero; `document.querySelector('#yt-frame')` is the same node with the same `src`. Grapes start with zero and finish at 36s with the tab in the background for 10 of them.
- [ ] **M7 Stage, crowd, searchlights, fountains, skyline.** (A plain dark deck and crowd points should exist from M2 so requirement 3 is never missing.)
- [ ] **M8 Polish.** Phone, reduced motion, keyboard, quality steps.

**Final pass**
- [ ] `npm run build`, then `npm run preview`: no console errors, no 404s, no external requests except YouTube.
- [ ] Screenshots of `countdown`, `final10` (at 5), `celebrating` (t=3 and t=8), collapse (t=2, 4, 5), rubble, rebuild, zen; at 1440×900 and 390×844.
- [ ] YouTube + grapes open together at both sizes: `getBoundingClientRect` shows no overlap between panels, dock and hero.
- [ ] Record fps for overdrive on this Mac with `?q=high`.
- [ ] Real phone: gate unlocks sound, safe areas respected.
- [ ] No emoji in `src/` outside tests. No `setTimeout` outside `Scheduler`, `Toast` and audio.

---

## 7. Decisions made on the user's behalf

Reasonable defaults that are easy to reverse:

1. The fall comes 18s after midnight instead of ~4s (§3.8).
2. Stray shells no longer damage the towers; only aimed ones do.
3. UI stays in Traditional Chinese, like the prototype.
4. Midnight means the **viewer's local** midnight, as before. For a shared moment across time zones, use a share code: it carries an absolute time.
5. An entry button was added, because browsers require a tap before any sound.

---

## Appendix A — Verified look-dev reference

This is the exact test page that rendered without GL errors in Chrome (three 0.188.0). Reuse the geometry, shaders and values; restructure into the modules of §5.2. It is a still-frame harness, not application code: fixed time, `Math.random`, no resize, one shared tower material. To view it, bundle with Vite and open `?s=count`, `?s=celeb`, `?s=final` or `?s=hit`.

Known gaps to close when porting: per-tower materials (§3.2), seeded randomness, update ranges, key/fill dimming in `final10`, and `uTime` for the lake.

```js
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
const W = innerWidth,
  H = innerHeight,
  shot = new URLSearchParams(location.search).get('s') || 'count';
const r = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
r.setSize(W, H);
r.toneMapping = THREE.ACESFilmicToneMapping;
r.toneMappingExposure = 1.0;
document.body.append(r.domElement);
const sc = new THREE.Scene();
sc.fog = new THREE.FogExp2(0x0b0f1a, 0.0016);
// sky + env
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  vertexShader: `varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `varying vec3 d;void main(){float h=clamp(d.y,0.,1.);vec3 c=mix(vec3(.013,.013,.019),vec3(.006,.009,.020),smoothstep(0.,.30,h));c=mix(c,vec3(.0015,.002,.005),smoothstep(.25,.9,h));c+=vec3(.050,.031,.012)*exp(-h*22.);gl_FragColor=vec4(c,1.);}`,
});
sc.add(new THREE.Mesh(new THREE.SphereGeometry(600, 48, 24), skyMat));
const es = new THREE.Scene();
es.add(
  new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.MeshBasicMaterial({ color: 0x05070d, side: THREE.BackSide })),
);
for (const [x, y, z, w, h, c, i] of [
  [-30, 12, 10, 6, 40, 0xcfd8e6, 5],
  [30, 8, 14, 5, 36, 0xe8c97b, 4],
  [0, 4, 38, 60, 3, 0xe8c97b, 2.2],
  [0, 38, 0, 30, 30, 0x8fa3c4, 0.7],
]) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: 2 }),
  );
  m.position.set(x, y, z);
  m.lookAt(0, 0, 0);
  es.add(m);
}
sc.environment = new THREE.PMREMGenerator(r).fromScene(es, 0.03).texture;
sc.environmentIntensity = 0.38;
// profile
function profile(R, arc = 5) {
  const p = [],
    n = R * 0.7654,
    c = Math.PI / 4;
  for (let i = 0; i < 8; i++) {
    const a = i * c;
    p.push([Math.cos(a) * R, Math.sin(a) * R]);
    const m = a + c / 2,
      rc = n * 1.0,
      br = R * 0.17;
    for (let j = 0; j <= arc; j++) {
      const t = -Math.PI / 2 + (Math.PI * j) / arc;
      const u = rc + Math.cos(t) * br,
        v = Math.sin(t) * br;
      p.push([Math.cos(m) * u - Math.sin(m) * v, Math.sin(m) * u + Math.cos(m) * v]);
    }
  }
  return p;
}
function loft(R0, R1, y0, y1) {
  const a = profile(R0),
    b = profile(R1),
    P = [],
    n = a.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const q = (s, y) => [s[0], y, s[1]];
    P.push(...q(a[i], y0), ...q(b[i], y1), ...q(b[j], y1), ...q(a[i], y0), ...q(b[j], y1), ...q(a[j], y0));
    P.push(0, y1, 0, b[j][0], y1, b[j][1], b[i][0], y1, b[i][1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.computeVertexNormals();
  return g;
}
const tu = {
  uTime: { value: 0 },
  uPower: { value: 1 },
  uHits: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, -99, 0, 0)) },
};
tu.uHits.value[0].set(1.45, 47, 0, shot == 'hit' ? 1 : 0);
const mat = new THREE.MeshStandardMaterial({ color: 0xaab3c2, metalness: 0.92, roughness: 0.34 });
mat.onBeforeCompile = (s) => {
  Object.assign(s.uniforms, tu);
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj=position;');
  s.fragmentShader = s.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
varying vec3 vObj;uniform float uTime,uPower;uniform vec4 uHits[5];
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}`,
    )
    .replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
{ const float FLOOR=0.85; float fy=vObj.y/FLOOR; float fw=fwidth(fy);
  float f=fract(fy); float band=smoothstep(.30-fw,.30+fw,f)*(1.-smoothstep(.74-fw,.74+fw,f));
  band=mix(band,.44,smoothstep(.35,.9,fw));
  float ang=atan(vObj.z,vObj.x); float cell=floor(ang*14.);
  float lit=step(.26,h21(vec2(cell,floor(fy))));
  float crown=smoothstep(50.,75.,vObj.y);
  float dmg=0.,crack=0.;
  for(int i=0;i<5;i++){ vec4 q=uHits[i]; if(q.w<=0.)continue;
    vec2 p=vec2(atan(sin(ang-q.x),cos(ang-q.x))*4.,vObj.y-q.y); float d=length(p);
    float n=abs(vn(p*.55+q.x*7.)-.5)+.22*abs(vn(p*1.9+3.)-.5);
    crack=max(crack,(1.-smoothstep(.0,.075,n))*(1.-smoothstep(3.,10.*q.w,d))*q.w);
    dmg=max(dmg,q.w*(1.-smoothstep(1.5,8.,d))); }
  vec3 warm=mix(vec3(1.,.70,.34),vec3(1.,.86,.62),crown);
  totalEmissiveRadiance+=warm*band*mix(.30,1.,lit)*mix(.26,1.05,crown)*uPower*(1.-.9*dmg);
  totalEmissiveRadiance+=vec3(5.,1.35,.20)*crack; diffuseColor.rgb*=1.-.75*dmg; }`,
    );
};
const TIERS = [
  [0, 51, 4.62, 4.62],
  [51, 62, 4.15, 4.05],
  [62, 70, 3.55, 3.45],
  [70, 72.6, 2.85, 2.8],
  [72.6, 75, 2.1, 1.9],
];
for (const x of [-10.4, 10.4]) {
  const g = new THREE.Group();
  g.position.x = x;
  for (const [a, b, c, d] of TIERS) g.add(new THREE.Mesh(loft(c, d, a, b), mat));
  const st = new THREE.MeshStandardMaterial({ color: 0xdfe5ee, metalness: 0.95, roughness: 0.22 });
  const add = (geo, y, m = st) => {
    const q = new THREE.Mesh(geo, m);
    q.position.y = y;
    g.add(q);
  };
  add(new THREE.CylinderGeometry(0.9, 1.7, 3, 16), 76.5);
  add(new THREE.CylinderGeometry(0.28, 0.8, 7, 12), 81.5);
  add(new THREE.SphereGeometry(0.62, 20, 14), 85.4);
  add(new THREE.CylinderGeometry(0.05, 0.22, 4.6, 8), 88.1);
  add(new THREE.SphereGeometry(0.22, 8, 8), 90.4, new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.35, 0.2) }));
  sc.add(g);
}
const bm = new THREE.MeshStandardMaterial({ color: 0xc6ccd8, metalness: 0.9, roughness: 0.3 }),
  gl = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.12, 0.62) });
for (const y of [33.6, 34.5]) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(12, 0.28, 1.3), bm);
  m.position.y = y;
  sc.add(m);
  const k = new THREE.Mesh(new THREE.BoxGeometry(12, 0.4, 1.0), gl);
  k.position.y = y + 0.42;
  sc.add(k);
}
for (const s of [-1, 1])
  for (const z of [-0.35, 0.35]) {
    const a = new THREE.Vector3(s * 6.0, 24, z),
      b = new THREE.Vector3(s * 0.3, 33.4, z);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, a.distanceTo(b), 8), bm);
    m.position.copy(a).lerp(b, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    sc.add(m);
  }
const k = new THREE.DirectionalLight(0xdfe8ff, 0.9);
k.position.set(-60, 80, 90);
sc.add(k);
const k2 = new THREE.DirectionalLight(0xe8c97b, 0.7);
k2.position.set(70, 20, 50);
sc.add(k2);
// fireworks ribbon
const CAP = 4096,
  SEG = 8;
const bp = [],
  idx = [];
for (let i = 0; i <= SEG; i++) {
  bp.push(i / SEG, -1, 0, i / SEG, 1, 0);
  if (i < SEG) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
}
const g = new THREE.InstancedBufferGeometry();
g.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
g.setIndex(idx);
const A = { aP0: 3, aV0: 3, aTime: 4, aColA: 3, aColB: 3, aMisc: 4 },
  B = {};
for (const n in A) {
  B[n] = new Float32Array(CAP * A[n]);
  g.setAttribute(n, new THREE.InstancedBufferAttribute(B[n], A[n]).setUsage(THREE.DynamicDrawUsage));
}
let hd = 0;
function emit(p, v, born, life, drag, grav, ca, cb, size, trail, strobe, seed) {
  const i = hd++ % CAP;
  B.aP0.set(p, i * 3);
  B.aV0.set(v, i * 3);
  B.aTime.set([born, life, drag, grav], i * 4);
  B.aColA.set(ca, i * 3);
  B.aColB.set(cb, i * 3);
  B.aMisc.set([size, trail, strobe, seed], i * 4);
}
const fm = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  uniforms: { uTime: { value: 0 }, uRes: { value: new THREE.Vector2(W, H) }, uPx: { value: H / 900 } },
  vertexShader: `attribute vec3 aP0,aV0,aColA,aColB;attribute vec4 aTime,aMisc;uniform float uTime,uPx;uniform vec2 uRes;varying vec3 vCol;varying float vA,vSide;
vec3 at(float t){float k=max(aTime.z,.02);vec3 vt=vec3(0.,-aTime.w/k,0.);return aP0+(aV0-vt)*(1.-exp(-k*t))/k+vt*t;}
void main(){float s=position.x,age=uTime-aTime.x,n=age/aTime.y;
if(age<0.||n>=1.){gl_Position=vec4(2.,2.,2.,1.);return;}
float t=max(age-s*aMisc.y,0.);vec4 a=projectionMatrix*viewMatrix*vec4(at(t),1.),b=projectionMatrix*viewMatrix*vec4(at(t+.03),1.);
vec2 d=(b.xy/b.w-a.xy/a.w)*uRes;float l=length(d);d=l>1e-4?d/l:vec2(0.,1.);vec2 nrm=vec2(-d.y,d.x);
float w=aMisc.x*uPx*(1.-.8*s);if(s==0.)a.xy+=d*w*2./uRes*a.w;a.xy+=nrm*position.y*w*2./uRes*a.w;gl_Position=a;
float fade=pow(1.-n,1.6)*smoothstep(0.,.03,n);float st=mix(1.,step(.5,fract(sin(floor(uTime*18.)*12.9898+aMisc.w*78.233)*43758.5453)),aMisc.z*step(.35,n));
vCol=mix(aColA,aColB,smoothstep(.05,.7,n));vCol=mix(vCol,vec3(3.),(1.-smoothstep(0.,.10,n))*(1.-s));vA=fade*st*pow(1.-s,1.5);vSide=position.y;}`,
  fragmentShader: `varying vec3 vCol;varying float vA,vSide;void main(){float e=1.-vSide*vSide;gl_FragColor=vec4(vCol*e*vA,1.);}`,
});
const fw = new THREE.Mesh(g, fm);
fw.frustumCulled = false;
sc.add(fw);
const G = [2.6, 1.75, 0.62],
  GG = [1.5, 0.62, 0.12],
  PL = [2.0, 2.2, 2.6];
function sph() {
  const u = Math.random() * 2 - 1,
    a = Math.random() * 6.283,
    q = Math.sqrt(1 - u * u);
  return [q * Math.cos(a), u, q * Math.sin(a)];
}
if (shot == 'celeb' || shot == 'final') {
  for (let i = 0; i < 420; i++) {
    const d = sph(),
      v = 58 * (0.92 + 0.08 * Math.random());
    emit(
      [-52, 74, -25],
      d.map((c) => c * v),
      0,
      3.2,
      1.5,
      5,
      G,
      GG,
      1.9,
      0.42,
      0,
      Math.random(),
    );
  }
  for (let i = 0; i < 340; i++) {
    const d = sph(),
      v = 50 * (0.55 + 0.45 * Math.random());
    emit(
      [56, 82, -20],
      d.map((c) => c * v),
      -0.6,
      5.2,
      1.1,
      6,
      G,
      GG,
      1.5,
      1.1,
      0.3,
      Math.random(),
    );
  }
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * 6.283;
    emit(
      [10, 104, -40],
      [Math.cos(a) * 62, Math.sin(a) * 62 * 0.8, Math.sin(a) * 12],
      0.2,
      2.6,
      1.6,
      3,
      PL,
      [0.9, 1.1, 1.8],
      1.6,
      0.25,
      0,
      Math.random(),
    );
  }
  for (const x of [-10.4, 10.4])
    for (let t = 0; t < 5; t++)
      for (const s of [-1, 1])
        for (let i = 0; i < 16; i++) {
          emit(
            [x + s * 4.6, 20 + t * 11, 3],
            [s * (9 + Math.random() * 7), 9 + Math.random() * 7, Math.random() * 4 - 2],
            0.45,
            1.7,
            1.2,
            11,
            G,
            GG,
            1.1,
            0.3,
            0,
            Math.random(),
          );
        }
}
for (const n in A) g.attributes[n].needsUpdate = true;
if (shot == 'hit') {
  tu.uHits.value[1].set(1.9, 58, 0, 1);
  tu.uHits.value[2].set(1.2, 30, 0, 0.6);
}
// water
const water = new Reflector(new THREE.PlaneGeometry(700, 300), {
  textureWidth: W / 2,
  textureHeight: H / 2,
  clipBias: 0.003,
  shader: {
    name: 'Lake',
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uTime: { value: 3 } },
    vertexShader: `uniform mat4 textureMatrix;varying vec4 vUv;varying vec3 vW;void main(){vUv=textureMatrix*vec4(position,1.);vW=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform sampler2D tDiffuse;uniform float uTime;varying vec4 vUv;varying vec3 vW;void main(){vec2 uv=vUv.xy/vUv.w;float r=sin(vW.z*1.9+uTime*1.3+sin(vW.x*.35)*2.)+.6*sin(vW.z*4.3-uTime*1.9+vW.x*.8);vec2 o=vec2(.0016,.0060)*r;vec3 c=vec3(0.);float ws=0.;for(int i=-3;i<=3;i++){float w=1.-abs(float(i))/4.;c+=texture2D(tDiffuse,uv+o+vec2(0.,float(i)*.0045)).rgb*w;ws+=w;}c/=ws;vec3 V=normalize(cameraPosition-vW);float F=.04+.96*pow(1.-max(V.y,0.),5.);gl_FragColor=vec4(mix(vec3(.0025,.0035,.006),c,clamp(F,.0,.62)),1.);}`,
  },
});
water.rotation.x = -Math.PI / 2;
water.position.set(0, -0.4, 160);
sc.add(water);
const V = {
  count: [36, [0, 8, 176], [0, 43, 0]],
  celeb: [46, [-26, 8, 176], [0, 58, 0]],
  hit: [30, [10, 30, 90], [-4, 45, 0]],
  final: [50, [0, 3, 30], [0, 17, 0]],
};
const v = V[shot];
const cam = new THREE.PerspectiveCamera(v[0], W / H, 0.5, 1500);
cam.position.set(...v[1]);
cam.lookAt(...v[2]);
const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
const co = new EffectComposer(r, rt);
co.addPass(new RenderPass(sc, cam));
co.addPass(new UnrealBloomPass(new THREE.Vector2(W / 2, H / 2), 0.45, 0.55, 1.0));
co.addPass(new OutputPass());
fm.uniforms.uTime.value = 1.15;
co.render();
const err = r.getContext().getError();
document.title = 'done ' + err + ' calls ' + r.info.render.calls;
```
