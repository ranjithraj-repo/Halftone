# Storyboard — "How Screen Printing Works"

An interactive 2D explainer for **Halftoned.in**. It starts as an inline banner on the landing page and turns into a hands-on modal of the same size, which walks the visitor through printing their own word.

---

## 0. Design system (inherited from the website)

The explainer must look like part of Halftoned.in, not an embedded widget. All values below are taken from `styles.css`.

| Token | Value | Use in the explainer |
| --- | --- | --- |
| Paper | `#F5F3EE` (off-white) | Banner/modal background, fabric swatch, film positive base |
| Ink | `#000000` / `#111111` | Line art, frame, squeegee, UI borders, primary buttons |
| Muted ink | `#55524B` | Secondary labels, dialogue body copy |
| Accent ink | `#C63626` (Vermilion Red, same as cart badge) | Default print ink, progress "active" fill, temperature gauge |
| Alt inks (Step 2 picker) | Black `#111111`, Signal Orange `#D95D24` | The three ink choices. They match the Hand Crafted product palette |
| Hairline | `rgba(0,0,0,0.14)` | Dividers inside the dialogue card |
| Display type | `Instrument Serif` 400 | Step titles, banner headline, the printed word |
| UI type | `Google Sans` 600, 11px, `0.1em` tracking, UPPERCASE | Kickers, progress labels, button text |
| Borders | `1.5px solid #000`, square corners (radius 0) | Banner/modal frame, buttons, dialogue card |
| Hard shadow | `8px 8px 0 #000` | Used once only, on the modal frame while it is "lifted" |
| Easing | `cubic-bezier(0.16, 1, 0.3, 1)` (`--ease-out-expo`) | All UI transitions |

### Halftone art direction

All tone in the illustration is built from **dot screens**, never gradients or soft shadows. This keeps it flat and matches the dotted page gutters.

- **Base screen:** `radial-gradient(circle, rgba(0,0,0,.32) 1.1px, transparent 1.5px)` at `9px` pitch. This is the same pattern as the site gutters and is used as the stage backdrop.
- **Tone scale:** Light = 1.1px dots, mid = 2px dots, dark = 3px dots, solid = flat fill. Each surface gets exactly one tone.
- **Materials:**
  - **Mesh:** Fine 4px black cross-hatch at 20% opacity inside the frame.
  - **Emulsion:** A mid-tone halftone in black. No green or blue, to stay within the two-colour palette.
  - **Wet ink:** Solid accent fill plus a 2px off-white specular stripe (gloss). It becomes matte by removing the stripe.
  - **Fabric:** Off-white fill with a 6px dotted weave at 10% opacity.
  - **Wood frame:** Black outline with a light-tone halftone fill.
  - **UV light:** Concentric halftone rings that expand outward.
  - **Heat:** Wavy rows of dots that drift upward.
- **Line weight:** 1.5px outlines everywhere, matching the UI borders.

---

## 1. Footprint & layout grid

**Banner = Modal = 960 × 360 px** (a 16:6 ratio that fits inside the 1080px site container with 24px side padding).

- **On the page:** The banner sits on the landing page between **Categories** and the **Story strip**.
- **Smaller screens:** Below 960px the whole stage scales as one unit with `aspect-ratio: 16 / 6` and `width: 100%`. Coordinates below are design pixels at 960 wide.
- **Phones (under 640px):** The stage switches to a stacked 4:5 layout. The canvas sits on top and the dialogue card becomes a bottom strip; this is described at the end.

```
┌──────────────────────────────────────────────────────────────────────────────┐ y=0
│  TOP BAR  (h 44)   ● STEP 1 ─── ○ 2 ─── ○ 3 ─── ○ 4              [ × ]     │
├───────────────────────────────────────────────┬──────────────────────────────┤ y=44
│                                               │  DIALOGUE CARD (w 320)       │
│   STAGE / 2D CANVAS                           │  kicker  · STEP 1 OF 4       │
│   x 0–640, y 44–360  (640 × 316)              │  title   (Instrument Serif)  │
│   halftone dot backdrop                       │  copy    (≤ 2 sentences)     │
│                                               │  ─────────────────────────   │
│                                               │  controls / input            │
│                                               │  [ NEXT: POUR INK → ]        │
└───────────────────────────────────────────────┴──────────────────────────────┘ y=360
                                              x=640                          x=960
```

- **Top bar** (`0–960 × 0–44`): The progress rail on the left, starting at x=24, has 4 square nodes 10px wide joined by 1px rules. Labels read `Screen · Ink · Squeegee · Cure`. The close `×` is a 32px square button at x=912. A 1.5px black rule runs below the bar.
- **Stage** (`0–640 × 44–360`): The illustration lives here. The **press bed** baseline is fixed at y=300 in every scene, so objects never jump between steps.
- **Dialogue card** (`640–960 × 44–360`): It has a 1.5px black left border and 24px inner padding. The parts stack top to bottom: kicker (11px caps), title (Instrument Serif 30px), body copy (Google Sans 14px/1.5, muted ink), a hairline, the controls, and the primary button pinned to the bottom at y=312.
- **The rule:** Nothing ever scrolls. Copy is capped at 2 sentences so it always fits the card.

---

## 2. State machine

```
BANNER ──Yes──▶ STEP1_INPUT ──Prepare──▶ STEP1_ANIM ──done──▶ STEP1_DONE
   ▲                                                            │ Next
   │                                                            ▼
   │            STEP2_PICK ──hold──▶ STEP2_POURING ──≥100%──▶ STEP2_DONE
   │                                                            │ Next
   │                                                            ▼
   │            STEP3_READY ──drag──▶ STEP3_SCRUB ──release≥92%──▶ STEP3_LIFT ──▶ STEP3_DONE
   │                                                            │ Next
   │                                                            ▼
   │            STEP4_READY ──Start Dryer──▶ STEP4_CURING ──done──▶ FINAL
   │                                                            │
   └──────────────── Close (from any state) ◀───────────────────┤
                     Print Another Word ──▶ STEP1_INPUT ◀───────┘
```

- The typed word is kept in `state.word` (uppercased, at most 8 characters, A–Z/0–9 and spaces). It is re-rendered in every scene as **live SVG text** in Instrument Serif. That way the stencil, the print and the final reveal are always the exact word the user typed.
- The ink colour is kept in `state.ink` (defaults to Vermilion Red).
- The **Back** route is not offered, to keep the flow linear. The **progress nodes are not clickable**.

---

## Scene 0 — Inline banner (initial state)

### 1. Frame layout

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ · · · · · · · · · · · · · · · · · · · ·│  HOW IT'S MADE                       │
│ ·   ┌──────────────────────┐   · · · ·│                                       │
│ ·   │ ▒▒▒▒ mesh ▒▒▒▒▒▒▒▒▒▒ │  ╲ squeegee│  Want to know how                    │
│ ·   │ ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒ │   ╲ (idle) │  screen printing works?              │
│ ·   └──────────────────────┘    · · · │                                       │
│ ·  ═══════════ press bed ════════ · · │  [  YES  ]   Takes 1 minute           │
└──────────────────────────────────────────────────────────────────────────────┘
```

- **Shell:** It uses the full 960 × 360 footprint, with a 1.5px black border and an off-white fill. **There is no top bar** in the banner state.
- **Left, stage zone** (`0–600`):
  - Halftone dot backdrop, fading toward the right with the same mask technique as the site gutters.
  - A screen frame (300 × 180) centred at x=280, y=190.
  - A squeegee resting at an angle on the right edge of the frame.
  - The press bed line at y=300.
- **Right, copy zone** (`600–960`, left-aligned at x=624):
  - Kicker `HOW IT'S MADE`, 11px caps.
  - Headline in Instrument Serif at 40px/1.02, max width 300px: *"Want to know how screen printing works?"*
  - A **Yes** button (black fill, off-white text, 46px tall, 120px wide), with a muted caption beside it: `Takes 1 minute`.

### 2. Interaction & trigger

- **Click/tap "Yes":** The banner turns into the modal (`STEP1_INPUT`).
- **Keyboard:** The Yes button is reachable by `Tab` and works with `Enter`/`Space`.
- **Hover:** The Yes button inverts to an off-white fill with black text, like `.btn-primary` on the site.

### 3. Motion notes

- **Idle loop (only while the banner is in view):**
  - The squeegee does a slow pendulum rock of ±3° over 3.2s (`ease-in-out`, infinite).
  - The frame "breathes" with a 1px rise and fall every 4s.
  - The halftone backdrop drifts 9px diagonally over 12s, one full dot pitch, so the loop is seamless.
  - An `IntersectionObserver` pauses all of this when the banner is off-screen.
- **Morph to modal (total 620ms):**
  1. **0–180ms:** The page backdrop dims to `rgba(0,0,0,0.55)`. The banner **stays exactly in place and keeps the same size**; a placeholder of the same height is left in the page flow so nothing jumps.
  2. **0–420ms:** The banner gets `position: fixed` at its current rect (FLIP technique), lifts by `translate(-4px,-4px)` and gains the `8px 8px 0 #000` hard shadow. Easing is `ease-out-expo`.
  3. **180–420ms:** The right-hand copy zone cross-fades out (opacity 1 → 0, 12px upward) while the dialogue card slides in from x+24.
  4. **300–620ms:**
     - The top bar unfolds from height 0 to 44.
     - The stage's idle squeegee slides off to the right.
     - The frame glides to its Step 1 position.
- **Sound (optional, muted by default):** A soft paper "thup" when the modal locks.
- **Reduced motion** (`prefers-reduced-motion`): The banner is swapped for the modal instantly. The idle loop is a static frame.

### 4. Dialogue copy

*(Banner has no dialogue box.)* Headline: **"Want to know how screen printing works?"** · CTA: **"Yes"**

---

## Scene 1 — Step 1: Make the screen ready

### 1. Frame layout

```
TOP BAR:  ■ SCREEN ─── □ INK ─── □ SQUEEGEE ─── □ CURE                    [×]
┌───────────────────────────────────────────────┬──────────────────────────────┐
│                                               │ STEP 1 OF 4                  │
│   [film positive]      [screen frame]         │ Make the screen ready        │
│    ┌─────────┐        ┌────────────────┐      │ We coat the mesh with light- │
│    │  HELLO  │  ───▶  │ ▒▒▒▒▒▒▒▒▒▒▒▒▒▒ │      │ sensitive emulsion and …     │
│    └─────────┘        │ ▒▒▒▒▒▒▒▒▒▒▒▒▒▒ │      │ ──────────────────────────── │
│                       └────────────────┘      │ ┌──────────────────────────┐ │
│                 ☀ UV lamp (parked top)        │ │ HELLO                    │ │
│  ══════════════ press bed ══════════════      │ └──────────────────────────┘ │
│                                               │ [ PREPARE SCREEN ]           │
└───────────────────────────────────────────────┴──────────────────────────────┘
```

- **Stage:**
  - The **film positive** (140 × 90, a translucent off-white sheet with a black border) sits at x=110, y=150.
  - The **screen frame** (280 × 170) sits at x=380, y=170 with the mesh visible.
  - The **UV lamp** is parked off-canvas at the top (y=-60).
  - A **water spray nozzle** is parked off-canvas on the right.
- **Dialogue card controls:**
  - A text input, 272 × 44, square, 1.5px black border, with the placeholder `Type a short word (e.g. HELLO)`.
  - A **Prepare Screen** button below it, full card width and 46px tall.
- **After the animation:** The input is replaced by a single line showing the typed word as a chip (e.g. `YOUR WORD: HELLO`). The button becomes **Next: Pour Ink →**.

### 2. Interaction & trigger

- **Type:** As the user types, the word appears live on the film positive in Instrument Serif. The text auto-shrinks so it always fits the film.
  - Input is uppercased and limited to 8 characters.
  - Disallowed characters are dropped silently.
  - An empty value keeps the button disabled (40% opacity, `not-allowed` cursor).
- **Click "Prepare Screen"** (or press `Enter` in the input): The input locks and the 4-part animation plays. The **Next** button stays disabled until it finishes.
- **Skip:** Pressing the `Esc`-adjacent `Skip ⏭` text link (11px caps, bottom-right of the stage) jumps straight to the end state. This is for repeat visitors.

### 3. Motion notes (total ≈ 4.2s, auto-plays)

| Beat | Time | Animation | Easing |
| --- | --- | --- | --- |
| **1. Film positive** | 0–600ms | The film lifts 8px, slides right and lands over the screen, centred on the mesh. The word stays visible through the film. | ease-out-expo |
| **2. Emulsion coat** | 600–1500ms | A trough coater slides left to right across the mesh. Behind it, the mesh fills with a **mid-tone halftone** (2px dots) from left to right, like a wipe. | linear sweep, ease-out end |
| **3. UV exposure** | 1500–2500ms | The UV lamp drops in from the top in 200ms. A flash fades the stage to off-white at 60% opacity for 120ms. Then **3 concentric halftone rings** expand from the lamp over 600ms. Areas **not** covered by the letters harden: their dots fill to **solid black**. Areas under the letters stay mid-tone (soft). | flash: ease-out · rings: ease-out-expo |
| **4. Washout** | 2500–3800ms | The film slides away and the lamp retracts. A nozzle enters from the right and sweeps a **dotted spray cone** across the screen. The unhardened letter areas dissolve dot by dot, revealing the **open mesh** in the shape of the user's word. Tiny dots drip off the bottom edge. | spray sweep: linear · dot dissolve: random stagger 0–200ms |
| **Settle** | 3800–4200ms | The screen gives a slight 4px bounce. A small black ✓ stamp appears top-right of the frame. The Next button enables with a 180ms colour flip and a subtle 1.06 scale pop. | ease-out-expo |

- **Progress rail:** The node for step 1 fills **solid vermilion** at the settle beat.
- **Sound (optional):** A soft click when the lamp switches on, a short hiss for the spray, and a "tick" at the end.
- **Reduced motion:** Each beat cross-fades as a 200ms still frame.

### 4. Dialogue copy

- **Kicker:** `STEP 1 OF 4`
- **Title:** *Make the screen ready*
- **Before the animation:**
  > We coat the mesh with light-sensitive emulsion and expose it under UV light with your word on film. Everywhere the light hits hardens; your letters stay soft.
- **After the animation:**
  > Water washes the soft emulsion out of your letters, leaving an open stencil. Ink can now pass through only where your word is.
- **Button:** `Next: Pour Ink →`

---

## Scene 2 — Step 2: Pour the ink

### 1. Frame layout

```
TOP BAR:  ■ SCREEN ─── ■ INK ─── □ SQUEEGEE ─── □ CURE                    [×]
┌───────────────────────────────────────────────┬──────────────────────────────┐
│        ◐ ink cup (follows pointer)            │ STEP 2 OF 4                  │
│   ┌──────────────────────────────────┐        │ Pour the ink                 │
│   │ ┄┄┄┄┄┄┄┄ pour zone (dashed) ┄┄┄┄┄ │        │ Ink is laid along the top …  │
│   │                                  │        │ ──────────────────────────── │
│   │         open stencil: HELLO      │        │ INK COLOUR                   │
│   │                                  │        │ [■ Red] [■ Black] [■ Orange] │
│   └──────────────────────────────────┘        │ ▓▓▓▓▓▓▓░░░░  ink bead 64%    │
│  ░░░░░░░░░ fabric swatch on press bed ░░░░    │ [ NEXT: USE SQUEEGEE → ]     │
└───────────────────────────────────────────────┴──────────────────────────────┘
```

- **Stage:**
  - The screen frame **lowers onto the press bed** and widens to 440 × 190, centred at x=320.
  - A **fabric swatch** (off-white with the 6px dotted weave and a tiny 3-tone t-shirt silhouette outline) is visible under the mesh.
  - A dashed **pour zone** strip, 400 × 22, runs along the top inside edge of the frame.
- **Dialogue card controls:**
  - `INK COLOUR` label above **3 square swatches** (36 × 36): Vermilion Red is selected by default, then Black and Signal Orange. The selected swatch gets a 1.5px black outer ring plus a 2px gap.
  - An **ink bead meter** below: a 272 × 8 bar with a black outline that fills with the chosen ink.
  - The **Next** button stays disabled until the meter is full.

### 2. Interaction & trigger

- **Pick a colour** (optional): Click a swatch. The cup's ink and the meter recolour within 160ms.
- **Pour:**
  - **Mouse:** Press and hold inside the pour zone, then drag left↔right. Ink pours only while the button is held **and** the cursor is inside the zone.
  - **Touch:** Press and hold, then drag the same way.
  - **Keyboard:** Focus the stage and hold `Space` to pour. Arrow keys move the cup.
- **Fill target:** Ink accumulates per 40px column (10 columns). The meter = the average fill across the columns. **Completion** = at least 85% overall **and** every column at least 50%. This nudges the user to pour evenly along the whole width.
- **On completion:** The meter flashes once. The **Next: Use Squeegee →** button enables and, after 1.2s, auto-advances unless the user is still holding.

### 3. Motion notes

- **Screen lowering** (on enter, 520ms, ease-out-expo):
  - The frame descends from y-40 and lands with a 2px compress-and-release squash, so it reads like a hinge closing.
  - Halftone dust dots puff from both lower corners (8 dots, 300ms, fade).
- **Ink cup:** It follows the pointer horizontally with a spring lag (`lerp 0.18` per frame) and tilts 35° while pouring.
- **Ink stream:** A solid accent ribbon, 6px wide, wobbles ±1px via a sine wave at 8Hz.
- **Ink bead:**
  - Each column's bead grows upward as a solid shape with a **glossy 2px off-white highlight stripe**.
  - Neighbouring columns blend with a cubic smoothing curve, so the bead reads as one continuous, viscous roll rather than bars.
  - A slight "ooze" overshoot of 1.5px settles in 240ms when pouring stops.
- **Mesh holds the ink:** **Zero** ink appears under the mesh or on the fabric in this step. This visually supports the dialogue copy.
- **Feedback:**
  - A soft "glug" loop while pouring (optional).
  - `navigator.vibrate(8)` pulses every 200ms on mobile while pouring, if haptics are enabled.
- **Progress rail:** Node 2 fills vermilion on completion.

### 4. Dialogue copy

- **Kicker:** `STEP 2 OF 4`
- **Title:** *Pour the ink*
- **Body:**
  > Ink is laid in a bead along the top edge so the squeegee can push it across in one pass. Screen-printing ink is thick, so the fine mesh holds it in place until pressure is applied.
- **Hint** (11px caps above the meter, swaps to `BEAD READY ✓` when full): `HOLD & DRAG ALONG THE TOP EDGE`
- **Button:** `Next: Use Squeegee →`

---

## Scene 3 — Step 3: Slide with the squeegee

### 1. Frame layout

```
TOP BAR:  ■ SCREEN ─── ■ INK ─── ■ SQUEEGEE ─── □ CURE                    [×]
┌───────────────────────────────────────────────┬──────────────────────────────┐
│   ┌──────────────────────────────────┐   ⇩    │ STEP 3 OF 4                  │
│   │▓▓▓▓▓▓▓▓▓ ink bead ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓│   ⇩    │ Slide with the squeegee      │
│   │══════════ squeegee [◉ handle] ═══│   ⇩    │ Hold the blade at about …    │
│   │                                  │        │ ──────────────────────────── │
│   │         stencil: HELLO           │        │ DRAG DOWN TO PRINT           │
│   │                                  │        │ pressure ▮▮▮▮▮▮▯▯  angle 75° │
│   └──────────────────────────────────┘        │ [ NEXT: DRY THE PRINT → ]    │
│  ░░░░░░░░░░░ fabric ░░░░░░░░░░░░░░░░░░░░░    │                              │
└───────────────────────────────────────────────┴──────────────────────────────┘
```

- **Stage:**
  - The squeegee (a black handle with a 420px off-white rubber blade) sits just **behind** the ink bead, at the top of the frame.
  - A **drag handle** (a 28px circle, black ring with a vermilion centre) sits at the squeegee's midpoint.
  - It **pulses** with a 2px ring outward every 1.4s.
  - Three chevrons `⇩` animate downward on the right side of the frame, in a staggered 600ms loop.
- **Dialogue card:**
  - Instruction label `DRAG DOWN TO PRINT`.
  - A live **pressure meter**: 8 segments that fill based on drag speed. They are vermilion in the "good" zone (6–7 segments) and black at the extremes.
  - The fixed text `ANGLE 75°`.

### 2. Interaction & trigger

- **Drag:**
  - **Pointer/touch:** Grab the handle and drag down. The squeegee's y position is **scrubbed 1:1** to the pointer, clamped to the frame's interior (0–100% progress). Horizontal movement is ignored.
  - **Keyboard:** Focus the handle. `↓` advances 5% per press; holding `↓` auto-repeats.
- **Release:**
  - **Below 92% progress:** The squeegee **springs back up** (`spring: stiffness 220, damping 22`). The partial ink stays on the mesh, but the print **does not happen**. The hint reads `ALL THE WAY DOWN`.
  - **At or above 92%:** The squeegee completes the stroke automatically to 100% in 180ms, then the **screen-lift reveal** plays.
- **On reveal complete:** The **Next: Dry the Print →** button enables.

### 3. Motion notes

- **Scrubbed during the drag:**
  - **Ink spreading:** The bead shrinks proportionally from top to bottom. A **thin, even ink film** (40% opacity solid accent) is drawn on the mesh above the blade.
  - **Ink through the stencil:** Where the blade passes over the open letters, the ink pushes through and appears on the fabric **below**. It is rendered as dots that grow from 1.1px to solid in a ~20px band right under the blade, so you literally see the halftone turning into solid ink.
  - **Squeegee tilt:** The blade leans 15° forward (a 75° working angle) and wobbles ±1° with drag velocity.
  - **Pressure meter:** Maps drag velocity to segments. Too fast flashes `SLOW DOWN` for 600ms. This is a visual cue only and never blocks progress.
- **Screen-lift reveal** (900ms, ease-out-expo):
  1. **0–150ms:** The squeegee lifts out to the right and fades.
  2. **150–650ms:** The screen frame **rotates up on a hinge** along its top edge (`rotateX` to -65° with a 600px perspective). The mesh still shows a faint ink ghost.
  3. **400–900ms:** The fabric is revealed: the user's word sits on it in **solid, glossy ink**, with the off-white gloss stripe across the letters.
  4. **On settle:** 6 small halftone "spark" dots radiate from the word (300ms). Progress node 3 fills vermilion.
- **Feedback (optional):**
  - A soft rubbery "shhhk" sound scrubbed to the drag speed.
  - On release at or above 92%, a 12ms haptic tap.
- **Reduced motion:** Dragging still scrubs (it is user-driven). The hinge lift becomes a 200ms cross-fade.

### 4. Dialogue copy

- **Kicker:** `STEP 3 OF 4`
- **Title:** *Slide with the squeegee*
- **Body:**
  > Hold the blade at about 75° and pull it down with steady, even pressure. The pressure forces ink through the open stencil and onto the fabric below.
- **After the reveal, the body swaps to:**
  > That's your word, printed by hand. The ink is still wet, so it needs heat to set.
- **Button:** `Next: Dry the Print →`

---

## Scene 4 — Step 4: Dry & cure the print

### 1. Frame layout

```
TOP BAR:  ■ SCREEN ─── ■ INK ─── ■ SQUEEGEE ─── ■ CURE                    [×]
┌───────────────────────────────────────────────┬──────────────────────────────┐
│            ┌────────────── flash dryer ──┐    │ STEP 4 OF 4                  │
│            │ ≋≋≋≋ heat lamp ≋≋≋≋≋≋≋≋≋≋≋≋ │    │ Dry & cure the print         │
│            └─────────────────────────────┘    │ Heat bonds the ink to …      │
│      ∿∿ ∿∿ ∿∿   (halftone heat waves)   ┃ 160° │ ──────────────────────────── │
│    ┌──────────────────────────┐            ┃     │  ┃▮▮▮▮▮▮▮▮▯▯┃ 132°C / 270°F │
│    │     HELLO  (wet, glossy) │            ┃     │                              │
│    └──────────────────────────┘                │ [ START DRYER ]              │
│  ═══════════ press bed ════════════════        │                              │
└───────────────────────────────────────────────┴──────────────────────────────┘
```

- **Stage:**
  - The screen and hinge are gone. The printed fabric (now a t-shirt front panel, 300 × 170) is centred at x=300.
  - A **flash dryer** (a black-outlined rectangle with a halftone vent grille) is parked **above the frame**, off-canvas.
  - A slim vertical **thermometer** (14 × 160) sits at x=560 with tick marks every 40°C. The `160°C` mark is drawn in vermilion.
- **Dialogue card:**
  - A horizontal temperature bar mirroring the stage thermometer, with a live label `°C / °F`.
  - A **Start Dryer** button.

### 2. Interaction & trigger

- **Click "Start Dryer":** The dryer swings into position over the shirt and curing runs automatically for **2.8s**. The button becomes a disabled `CURING…` state with an indeterminate 2px vermilion line sweeping under it.
- **Alternative** (optional, same footprint): Replace the button with a **drag-the-lever** control: a vertical slider on the stage's right edge that the user pulls down from 0 to 100%. Curing progresses only while the lever is held down. The button version is the default; it is the lowest friction and works best for accessibility.
- **Completion:** When the temperature reaches **160°C / 320°F** and holds for 600ms, the scene auto-advances to the **Final Reveal** after an 800ms pause.

### 3. Motion notes

| Time | Animation |
| --- | --- |
| 0–400ms | The dryer slides down from the top (ease-out-expo). Its vent grille switches from a light to a dark halftone, so it reads as "on". |
| 400–2800ms | **Heat waves:** 4 rows of wavy dot strings rise from the lamp to the shirt and drift up and out. Each row is a sine path with dots spaced 9px apart, phase-offset by 90°, with an infinite 1.2s cycle. The **thermometer** fills from the bottom in vermilion with a slight ease-in, and its label counts up in steps of 2°C. |
| 1600–2600ms | **Wet → matte:** The gloss highlight stripe on the letters **fades out**. The ink fill shifts from a 100% solid to a very fine **1px halftone texture overlay at 8% opacity**, which reads as a cured, matte print. A subtle 2% contrast increase "locks" the colour. |
| 2800–3400ms | The dryer retracts upward. The thermometer holds at 160°C. A black **✓** stamp with 4 halftone sparkle dots appears beside the print (scale 0.6 → 1, 260ms, ease-out-expo). Progress node 4 fills vermilion and the whole progress rail flashes once. |

- **Sound (optional):** A low hum while drying, then a soft "ding" on completion.
- **Reduced motion:** The heat waves are static. The thermometer jumps straight to 160°C. Only the gloss-to-matte cross-fade (200ms) remains.

### 4. Dialogue copy

- **Kicker:** `STEP 4 OF 4`
- **Title:** *Dry & cure the print*
- **Body:**
  > Heat at about 160°C / 320°F cures the ink so it bonds into the fabric fibres. Once cured, the print won't crack or wash out.
- **Status line** (11px caps, live): `HEATING… 132°C / 270°F` → `CURED ✓ 160°C / 320°F`
- **Button:** `Start Dryer` → `Curing…`

---

## Scene 5 — Final reveal & loop

### 1. Frame layout

```
TOP BAR:  ■ SCREEN ─── ■ INK ─── ■ SQUEEGEE ─── ■ CURE        ALL DONE    [×]
┌───────────────────────────────────────────────┬──────────────────────────────┐
│ · · · · · · · · · · · · · · · · · · · · · · · │ FINISHED                     │
│ · ·        ╭───╮        ╭───╮        · · · · │ Your print is ready          │
│ · ·       ╱     ╲______╱     ╲       · · · · │ Every Hand Crafted piece …   │
│ · ·      │      H E L L O      │      · · · · │ ──────────────────────────── │
│ · ·      │                     │      · · · · │ [ PRINT ANOTHER WORD ]       │
│ · ·      └─────────────────────┘      · · · · │ [ CLOSE ]                    │
│ · · · · · · · · · · · · · · · · · · · · · · · │ Shop hand-printed pieces →   │
└───────────────────────────────────────────────┴──────────────────────────────┘
```

- **Stage:**
  - A flat t-shirt silhouette (off-white fill, 1.5px black outline, dotted weave) is centred and **floated** with the site's card hover treatment: `translate(-4px,-4px)` plus an `8px 8px 0 #000` hard shadow.
  - The user's word is printed matte on the chest in the chosen ink, in Instrument Serif.
  - The halftone dot backdrop returns at full strength, like the site gutters.
- **Dialogue card**, from top to bottom:
  - **Print Another Word** (primary, black fill).
  - **Close** (secondary, off-white fill with a black border).
  - A text link `Shop hand-printed pieces →` that goes to `shop.html`. It ties the explainer back to commerce.
- **Top bar:** An `ALL DONE` label (11px caps) appears to the left of the `×`.

### 2. Interaction & trigger

- **Print Another Word:**
  - The stage resets to `STEP1_INPUT`. The progress rail nodes empty from right to left in 240ms.
  - The input is pre-filled with the previous word, all selected, so the user can type straight over it.
  - The ink colour is kept.
- **Close, or `×` (available in every scene), or `Esc`:** The modal turns back into the inline banner (the reverse of the Scene 0 morph).
- **Shop link:** Closes the modal, then navigates to the shop page.

### 3. Motion notes

- **Reveal on enter** (720ms, ease-out-expo):
  - The press bed and dryer fade away.
  - The shirt scales from 0.9 to 1 and rises into its "lifted" state, with the hard shadow growing from 0 to 8px.
  - The word does a subtle **ink-stamp** pop: 1.12 → 1 scale with 2 halftone ring ripples.
- **Celebration:**
  - 12 halftone confetti squares (6px, black and vermilion) fall from the top bar over 1.4s with randomised rotation, then fade.
  - This plays once and is skipped under reduced motion.
- **Close transition** (520ms, the reverse of the Scene 0 morph):
  1. The dialogue card fades out while the banner copy zone fades in.
  2. The top bar folds back to height 0.
  3. The hard shadow shrinks to 0 and the frame drops back by `translate(0,0)`.
  4. The backdrop un-dims. The fixed modal snaps back into its in-flow placeholder; FLIP makes this seamless.
  5. The banner's idle squeegee loop resumes.
  6. A tiny **"✓ You printed HELLO"** stamp is left in the banner's bottom-right corner as a souvenir. It is session-only.
- **Focus management:** On close, focus returns to the banner's **Yes** button.

### 4. Dialogue copy

- **Kicker:** `FINISHED`
- **Title:** *Your print is ready*
- **Body:**
  > That's exactly how every Hand Crafted piece at Halftoned.in is made — one pull at a time. No two prints are ever perfectly identical.
- **Buttons:** `Print Another Word` · `Close`
- **Link:** `Shop hand-printed pieces →`

---

## Mobile adaptation (under 640px)

The footprint changes from 16:6 to **4:5** (e.g. 360 × 450). It is still a fixed stage with no scrolling.

- **Top bar** (44px): The progress shows as 4 dots with no labels. The `×` stays on the right.
- **Stage:** The top 60% of the height. The illustration is scaled to fit and keeps the press bed baseline.
- **Dialogue strip:** The bottom 40%. It has a 1.5px black top border. The title is 22px, the body 13px, and the controls are inline.
- **Touch targets:** Every control is at least 44 × 44. Drag handles get a 64px invisible hit area.
- **Scene 0:** Renders as a full-width card on the landing page in the same 4:5 ratio, with the illustration on top and the headline and Yes button below.

---

## Accessibility & engineering notes

- **Modal semantics:** The modal is `role="dialog"` with `aria-modal="true"` and `aria-labelledby` pointing to the dialogue title. Focus is trapped inside while it is open.
- **Live announcements:** Each step change is announced via an `aria-live="polite"` region, e.g. "Step 2 of 4, Pour the ink".
- **Alternatives to gestures:** Every hold or drag has a keyboard equivalent (see each scene). A **"Do it for me"** text link appears after 8s of inactivity on Steps 2 and 3.
- **Rendering:**
  - The stage is a single inline **SVG**, which keeps vector line art crisp.
  - Halftone fills use SVG `<pattern>` dot tiles in 3 sizes.
  - The typed word is SVG `<text>`, rendered with Instrument Serif via `@font-face`, which is already loaded by the site.
- **Animation engine:**
  - CSS transitions handle the UI chrome.
  - `requestAnimationFrame` handles the scrubbed or physics parts: ink bead, squeegee drag, heat waves.
  - All durations come from a single `TIMING` object, so the whole explainer can be tuned in one place.
- **Theme coupling:** Use the site's CSS variables (`--off-white`, `--black`, `--ease-out-expo`, `--lift-shadow`) and add only one new token, `--ink-accent: #C63626`. The explainer then automatically follows any future theme change.
- **Analytics hooks** (optional): `explainer_open`, `explainer_step_{n}_complete`, `explainer_print_another`, `explainer_shop_click`.
