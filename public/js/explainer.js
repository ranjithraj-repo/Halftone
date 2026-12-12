/* ==========================================================================
   Halftoned.in — "How screen printing works" interactive explainer
   A floating chat button asks "Want to know how screen printing works?";
   "Yes" opens a centered modal that walks the visitor through Steps 1–4 and a
   final reveal. See STORYBOARD_SCREEN_PRINTING.md.
   ========================================================================== */

(() => {
  'use strict';

  const root = document.getElementById('explainer');
  const slot = document.getElementById('explainer-slot');
  const backdrop = document.getElementById('explainer-backdrop');
  if (!root || !slot) return;

  /* ------------------------------------------------------------------------
     Config
     ------------------------------------------------------------------------ */
  const INKS = [
    { key: 'red', name: 'Vermilion Red', hex: '#C63626' },
    { key: 'black', name: 'Black', hex: '#111111' },
    { key: 'orange', name: 'Signal Orange', hex: '#D95D24' },
  ];

  const PAPER = '#F5F3EE';
  const INK = '#111111';

  // Screen geometry in its own local coordinates (400 × 190, mesh inset 16px).
  const MESH = { x: 16, y: 16, w: 368, h: 158 };
  const SCREEN_POS = {
    step1: { x: 330, y: 80, s: 0.7 },
    press: { x: 120, y: 70, s: 1 },
  };
  const BEAD_COLS = 10;
  const BEAD_MAX = 18;
  const SQUEEGEE_TOP = 14;
  const SQUEEGEE_BOTTOM = 170;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const BASE_SPEED = reduceMotion ? 0.15 : 1;

  /* ------------------------------------------------------------------------
     State
     ------------------------------------------------------------------------ */
  const state = {
    step: 'banner',
    word: 'HELLO',
    ink: INKS[0],
    open: false,
    compact: false,
    beads: new Array(BEAD_COLS).fill(0),
    cupX: 320,
    pouring: false,
    squeegeeP: 0,
    squeegeeMax: 0,
    dragging: false,
    lastPrinted: '',
  };

  let speed = BASE_SPEED; // multiplied into every tween/wait; 0 = instant (Skip)
  let runToken = 0; // invalidates in-flight sequences on reset/close
  let idleTimer = 0;

  /* ------------------------------------------------------------------------
     Helpers
     ------------------------------------------------------------------------ */
  const $ = (sel) => root.querySelector(sel);
  const easeOutExpo = (t) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t));
  const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const linear = (t) => t;
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  function wait(ms) {
    const d = ms * speed;
    return new Promise((resolve) => (d <= 0 ? resolve() : setTimeout(resolve, d)));
  }

  function tween(ms, onUpdate, ease = easeOutExpo) {
    return new Promise((resolve) => {
      const d = ms * speed;
      if (d <= 0) {
        onUpdate(1);
        resolve();
        return;
      }
      const start = performance.now();
      const frame = (now) => {
        const t = Math.min(1, (now - start) / d);
        onUpdate(ease(t));
        if (t < 1) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
  }

  const setTransform = (el, value) => {
    el.style.transform = value;
  };

  const placeScreen = (pos) =>
    setTransform(els.screen, `translate(${pos.x}px, ${pos.y}px) scale(${pos.s})`);

  function fontSizeFor(word) {
    return Math.min(92, Math.floor(560 / Math.max(word.length, 1)));
  }

  function announce(text) {
    els.live.textContent = text;
  }

  function vibrate(ms) {
    if (navigator.vibrate) navigator.vibrate(ms);
  }

  /* ------------------------------------------------------------------------
     Markup
     ------------------------------------------------------------------------ */
  const SHIRT_PATH = 'M150 0 Q210 42 270 0 L360 22 L420 80 L372 112 L345 95 L345 250 L75 250 L75 95 L48 112 L0 80 L60 22 Z';

  root.innerHTML = `
    <div class="ex-canvas">
      <div class="ex-topbar">
        <ol class="ex-progress" aria-label="Progress">
          <li data-node="1"><span class="ex-node"></span><span class="ex-node-label">Screen</span></li>
          <li data-node="2"><span class="ex-node"></span><span class="ex-node-label">Ink</span></li>
          <li data-node="3"><span class="ex-node"></span><span class="ex-node-label">Squeegee</span></li>
          <li data-node="4"><span class="ex-node"></span><span class="ex-node-label">Cure</span></li>
        </ol>
        <span class="ex-done-label">All done</span>
        <button type="button" class="ex-close" data-action="close" aria-label="Close explainer">&times;</button>
      </div>

      <div class="ex-stage" tabindex="-1" aria-label="Screen printing illustration">
        <svg class="ex-svg" viewBox="0 0 640 316" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
          <defs>
            <pattern id="exDotsLight" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="4.5" cy="4.5" r="1.1" fill="#000" fill-opacity=".32"/></pattern>
            <pattern id="exDotsMid" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.5" fill="#111"/></pattern>
            <pattern id="exDotsFine" width="3" height="3" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r=".55" fill="#000" fill-opacity=".55"/></pattern>
            <pattern id="exMesh" width="4" height="4" patternUnits="userSpaceOnUse"><path d="M0 .3H4M.3 0V4" stroke="#000" stroke-opacity=".22" stroke-width=".6"/></pattern>
            <pattern id="exWeave" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r=".8" fill="#000" fill-opacity=".12"/></pattern>
            <pattern id="exWood" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="2.5" cy="2.5" r=".9" fill="#000" fill-opacity=".35"/></pattern>
            <pattern id="exVent" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="3.5" cy="3.5" r="1.8" fill="#F5F3EE"/></pattern>

            <mask id="exStencilMask" maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="190">
              <rect x="${MESH.x}" y="${MESH.y}" width="${MESH.w}" height="${MESH.h}" fill="#fff"/>
              <text class="ex-word" data-word x="200" y="95" fill="#000"></text>
            </mask>
            <clipPath id="exCoatClip"><rect id="exCoatRect" x="${MESH.x}" y="${MESH.y}" width="0" height="${MESH.h}"/></clipPath>
            <clipPath id="exWashClip"><rect id="exWashRect" x="${MESH.x}" y="${MESH.y}" width="${MESH.w}" height="${MESH.h}"/></clipPath>
            <clipPath id="exMeshClip"><rect x="${MESH.x}" y="${MESH.y}" width="${MESH.w}" height="${MESH.h}"/></clipPath>
            <clipPath id="exThroughClip"><rect id="exThroughRect" x="${MESH.x}" y="${MESH.y}" width="${MESH.w}" height="0"/></clipPath>
            <clipPath id="exPrintClip"><text class="ex-word" data-word x="320" y="165"></text></clipPath>
          </defs>

          <!-- Halftone backdrop -->
          <rect class="ex-backdrop-dots" x="-9" y="-9" width="658" height="334" fill="url(#exDotsLight)"/>
          <!-- Press bed -->
          <line class="ex-bed" x1="24" y1="290" x2="616" y2="290" stroke="#000" stroke-width="1.5"/>

          <!-- Garment (t-shirt) + print -->
          <g class="ex-garment" id="exGarment">
            <path class="ex-shirt-shadow" d="${SHIRT_PATH}" transform="translate(118 48)" fill="#000"/>
            <g transform="translate(110 40)">
              <path d="${SHIRT_PATH}" fill="${PAPER}" stroke="#000" stroke-width="1.5" stroke-linejoin="round"/>
              <path d="${SHIRT_PATH}" fill="url(#exWeave)"/>
              <path d="M150 0 Q210 42 270 0" fill="none" stroke="#000" stroke-width="1.5"/>
            </g>
            <g class="ex-print" id="exPrint">
              <text class="ex-word ex-print-text" data-word data-ink-fill x="320" y="165"></text>
              <g clip-path="url(#exPrintClip)">
                <rect class="ex-matte" x="0" y="0" width="640" height="316" fill="url(#exDotsFine)"/>
                <rect class="ex-gloss" id="exGloss" x="0" y="150" width="640" height="3" fill="${PAPER}" fill-opacity=".75"/>
              </g>
            </g>
            <g class="ex-sparks" id="exSparks"></g>
          </g>

          <!-- Screen frame (local 400 × 190) -->
          <g class="ex-screen" id="exScreen">
            <g class="ex-screen-inner" id="exScreenInner">
              <rect x="0" y="0" width="400" height="190" fill="${PAPER}"/>
              <rect x="0" y="0" width="400" height="190" fill="url(#exWood)"/>
              <rect x="${MESH.x}" y="${MESH.y}" width="${MESH.w}" height="${MESH.h}" fill="${PAPER}" class="ex-mesh-base"/>
              <rect x="${MESH.x}" y="${MESH.y}" width="${MESH.w}" height="${MESH.h}" fill="url(#exMesh)"/>
              <g clip-path="url(#exCoatClip)">
                <g clip-path="url(#exWashClip)">
                  <rect x="${MESH.x}" y="${MESH.y}" width="${MESH.w}" height="${MESH.h}" fill="url(#exDotsMid)" class="ex-soft"/>
                </g>
              </g>
              <rect class="ex-hard" id="exHard" x="${MESH.x}" y="${MESH.y}" width="${MESH.w}" height="${MESH.h}" fill="#1a1a1a" mask="url(#exStencilMask)"/>
              <g clip-path="url(#exMeshClip)">
                <rect class="ex-ink-film" id="exInkFilm" data-ink-fill x="${MESH.x}" y="${MESH.y}" width="${MESH.w}" height="0" fill-opacity=".35"/>
              </g>
              <g clip-path="url(#exThroughClip)">
                <text class="ex-word" data-word data-ink-fill x="200" y="95"></text>
              </g>
              <rect x=".75" y=".75" width="398.5" height="188.5" fill="none" stroke="#000" stroke-width="1.5"/>
              <rect x="${MESH.x}" y="${MESH.y}" width="${MESH.w}" height="${MESH.h}" fill="none" stroke="#000" stroke-width="1.5"/>

              <!-- Emulsion coater (Step 1) -->
              <g class="ex-coater" id="exCoater">
                <rect x="-7" y="6" width="14" height="178" fill="#111"/>
                <rect x="-7" y="6" width="14" height="178" fill="url(#exDotsLight)"/>
              </g>

              <!-- Film positive (Step 1) -->
              <g class="ex-film" id="exFilm">
                <rect x="${MESH.x}" y="${MESH.y}" width="${MESH.w}" height="${MESH.h}" fill="#ffffff" fill-opacity=".72" stroke="#000" stroke-width="1.5" stroke-dasharray="6 4"/>
                <text class="ex-word" data-word x="200" y="95" fill="#000"></text>
                <text x="26" y="34" class="ex-svg-label">FILM POSITIVE</text>
              </g>

              <!-- Ink bead (Steps 2–3) -->
              <g class="ex-bead-group" id="exBeadGroup">
                <path class="ex-bead" id="exBead" data-ink-fill d=""/>
                <path class="ex-bead-gloss" id="exBeadGloss" d="" fill="none" stroke="${PAPER}" stroke-width="2" stroke-linecap="round" stroke-opacity=".8"/>
              </g>

              <!-- Pour zone (Step 2) -->
              <rect class="ex-pour-zone" id="exPourZone" x="${MESH.x}" y="${MESH.y}" width="${MESH.w}" height="26" fill="none" stroke="#000" stroke-width="1" stroke-dasharray="4 4"/>

              <!-- Squeegee (Step 3) -->
              <g class="ex-squeegee" id="exSqueegee">
                <rect x="10" y="-10" width="380" height="10" fill="${PAPER}" stroke="#000" stroke-width="1.5"/>
                <rect x="150" y="-34" width="100" height="24" fill="#111"/>
                <rect x="150" y="-34" width="100" height="24" fill="url(#exDotsLight)"/>
                <g class="ex-handle" id="exHandle">
                  <circle class="ex-handle-pulse" cx="200" cy="-22" r="14" fill="none" stroke="#000" stroke-width="1.5"/>
                  <circle cx="200" cy="-22" r="14" fill="${PAPER}" stroke="#000" stroke-width="1.5"/>
                  <circle cx="200" cy="-22" r="6" data-ink-fill/>
                </g>
              </g>

              <!-- Done stamp -->
              <g class="ex-stamp" id="exStamp" transform="translate(372 -6)">
                <rect x="-18" y="-12" width="36" height="24" fill="#111"/>
                <path d="M-8 0 L-2 6 L9 -6" fill="none" stroke="${PAPER}" stroke-width="2.5"/>
              </g>
            </g>
          </g>

          <!-- Squeegee drag arrows (Step 3) -->
          <g class="ex-arrows" id="exArrows">
            <path d="M560 120 l10 12 l10 -12" />
            <path d="M560 150 l10 12 l10 -12" />
            <path d="M560 180 l10 12 l10 -12" />
          </g>

          <!-- Idle squeegee (banner) -->
          <g class="ex-idle-squeegee" id="exIdleSqueegee">
            <g class="ex-idle-rock">
              <rect x="-6" y="0" width="12" height="150" fill="${PAPER}" stroke="#000" stroke-width="1.5"/>
              <rect x="6" y="45" width="22" height="60" fill="#111"/>
              <rect x="6" y="45" width="22" height="60" fill="url(#exDotsLight)"/>
            </g>
          </g>

          <!-- UV lamp (Step 1) -->
          <g class="ex-uv" id="exUv">
            <g class="ex-uv-body">
              <rect x="400" y="10" width="140" height="28" fill="#111"/>
              <rect x="408" y="38" width="124" height="8" fill="url(#exDotsMid)"/>
              <text x="470" y="29" class="ex-svg-label ex-svg-label-light" text-anchor="middle">UV LAMP</text>
            </g>
            <g class="ex-rings" id="exRings"></g>
          </g>
          <rect class="ex-flash" id="exFlash" x="0" y="0" width="640" height="316" fill="#fff"/>

          <!-- Washout nozzle (Step 1) -->
          <g class="ex-nozzle" id="exNozzle">
            <polygon points="0,0 -46,96 46,96" fill="url(#exDotsMid)" opacity=".55"/>
            <rect x="-10" y="-34" width="20" height="34" fill="#111"/>
            <rect x="-4" y="-80" width="8" height="46" fill="#111"/>
            <g class="ex-drips" id="exDrips"></g>
          </g>

          <!-- Ink cup (Step 2) -->
          <g class="ex-cup" id="exCup">
            <g class="ex-cup-body" id="exCupBody">
              <path d="M-22 -26 L22 -26 L17 12 L-17 12 Z" fill="${PAPER}" stroke="#000" stroke-width="1.5"/>
              <path d="M-20 -14 L20 -14 L17 12 L-17 12 Z" data-ink-fill/>
              <path d="M-26 -26 L26 -26" stroke="#000" stroke-width="2"/>
            </g>
          </g>
          <rect class="ex-stream" id="exStream" x="0" y="0" width="6" height="0" data-ink-fill/>

          <!-- Flash dryer (Step 4) -->
          <g class="ex-dryer" id="exDryer">
            <rect x="150" y="10" width="340" height="44" fill="#111"/>
            <rect x="160" y="40" width="320" height="10" fill="url(#exVent)" class="ex-vent"/>
            <text x="320" y="31" class="ex-svg-label ex-svg-label-light" text-anchor="middle">FLASH DRYER</text>
          </g>
          <g class="ex-heat" id="exHeat">
            <path d="M190 80 q20 -10 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0" />
            <path d="M190 100 q20 -10 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0" />
            <path d="M190 120 q20 -10 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0" />
            <path d="M190 140 q20 -10 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0" />
          </g>

          <!-- Thermometer (Step 4) -->
          <g class="ex-thermo" id="exThermo">
            <rect x="560" y="70" width="16" height="180" fill="${PAPER}" stroke="#000" stroke-width="1.5"/>
            <rect id="exThermoFill" x="562" y="248" width="12" height="0" fill="#C63626"/>
            <g class="ex-ticks"></g>
            <line x1="552" x2="584" y1="90" y2="90" stroke="#C63626" stroke-width="2"/>
            <text x="590" y="94" class="ex-svg-label" fill="#C63626">160°</text>
            <circle cx="568" cy="262" r="13" fill="#C63626" stroke="#000" stroke-width="1.5"/>
          </g>

          <!-- Confetti (Final) -->
          <g class="ex-confetti" id="exConfetti"></g>
        </svg>
        <button type="button" class="ex-skip" data-action="skip">Skip ⏭</button>
      </div>

      <div class="ex-card" id="exCard"></div>
    </div>
    <div class="ex-live" aria-live="polite"></div>`;

  const els = {
    canvas: $('.ex-canvas'),
    stage: $('.ex-stage'),
    svg: $('.ex-svg'),
    card: $('#exCard'),
    live: $('.ex-live'),
    skip: $('.ex-skip'),
    progress: [...root.querySelectorAll('[data-node]')],
    screen: $('#exScreen'),
    screenInner: $('#exScreenInner'),
    coatRect: $('#exCoatRect'),
    washRect: $('#exWashRect'),
    throughRect: $('#exThroughRect'),
    hard: $('#exHard'),
    inkFilm: $('#exInkFilm'),
    coater: $('#exCoater'),
    film: $('#exFilm'),
    beadGroup: $('#exBeadGroup'),
    bead: $('#exBead'),
    beadGloss: $('#exBeadGloss'),
    pourZone: $('#exPourZone'),
    squeegee: $('#exSqueegee'),
    handle: $('#exHandle'),
    stamp: $('#exStamp'),
    arrows: $('#exArrows'),
    idleSqueegee: $('#exIdleSqueegee'),
    uv: $('#exUv'),
    rings: $('#exRings'),
    flash: $('#exFlash'),
    nozzle: $('#exNozzle'),
    drips: $('#exDrips'),
    cup: $('#exCup'),
    cupBody: $('#exCupBody'),
    stream: $('#exStream'),
    garment: $('#exGarment'),
    print: $('#exPrint'),
    gloss: $('#exGloss'),
    sparks: $('#exSparks'),
    dryer: $('#exDryer'),
    heat: $('#exHeat'),
    thermo: $('#exThermo'),
    thermoFill: $('#exThermoFill'),
    confetti: $('#exConfetti'),
  };

  // Thermometer ticks every 40°C (0–160 over 160px of the 180px tube).
  els.thermo.querySelector('.ex-ticks').innerHTML = [0, 40, 80, 120]
    .map((t) => `<line x1="576" x2="582" y1="${250 - t}" y2="${250 - t}" stroke="#000" stroke-width="1"/>`)
    .join('');

  /* ------------------------------------------------------------------------
     Word & ink rendering
     ------------------------------------------------------------------------ */
  function renderWord() {
    const word = state.word || ' ';
    const size = fontSizeFor(word);
    root.querySelectorAll('[data-word]').forEach((t) => {
      t.textContent = word;
      t.setAttribute('font-size', size);
    });
    // Gloss stripe sits across the upper third of the letters.
    els.gloss.setAttribute('y', String(165 - size * 0.18));
  }

  function renderInk() {
    root.querySelectorAll('[data-ink-fill]').forEach((el) => el.setAttribute('fill', state.ink.hex));
    root.style.setProperty('--ex-ink', state.ink.hex);
  }

  /* ------------------------------------------------------------------------
     Stage resets
     ------------------------------------------------------------------------ */
  function resetStage() {
    state.beads.fill(0);
    state.squeegeeP = 0;
    state.squeegeeMax = 0;
    state.pouring = false;
    state.dragging = false;

    els.screen.style.opacity = '';
    els.screenInner.classList.remove('is-lifted');
    els.coatRect.setAttribute('width', '0');
    els.washRect.setAttribute('width', String(MESH.w));
    els.hard.style.opacity = '0';
    els.inkFilm.setAttribute('height', '0');
    els.throughRect.setAttribute('height', '0');
    setTransform(els.coater, `translate(${MESH.x}px, 0)`);
    els.coater.style.opacity = '0';
    setTransform(els.film, 'translate(-390px, 0)');
    els.film.style.opacity = '1';
    els.stamp.classList.remove('is-on');
    els.rings.innerHTML = '';
    els.drips.innerHTML = '';
    els.sparks.innerHTML = '';
    els.confetti.innerHTML = '';
    setTransform(els.uv, 'translate(0, -120px)');
    setTransform(els.nozzle, 'translate(700px, 120px)');
    els.flash.style.opacity = '0';
    renderBead(1, 0);
    setTransform(els.squeegee, `translate(0, ${SQUEEGEE_TOP}px)`);
    setTransform(els.dryer, 'translate(0, -90px)');
    els.thermoFill.setAttribute('height', '0');
    els.thermoFill.setAttribute('y', '248');
    els.print.classList.remove('is-cured', 'is-pop');
    els.print.style.opacity = '';
    els.squeegee.style.opacity = '';
    els.squeegee.classList.remove('is-exiting');
    els.beadGroup.style.opacity = '';
    setTransform(els.garment, 'translate(0, 0) scale(1)');
    els.stream.setAttribute('height', '0');
    els.heat.classList.remove('is-on');
  }

  /* ------------------------------------------------------------------------
     Ink bead
     ------------------------------------------------------------------------ */
  function renderBead(heightScale = 1, offsetY = 0) {
    const baseY = 40;
    const step = MESH.w / BEAD_COLS;
    const pts = state.beads.map((f, i) => ({
      x: MESH.x + step * (i + 0.5),
      y: baseY - f * BEAD_MAX * heightScale,
    }));

    if (state.beads.every((f) => f <= 0.001)) {
      els.bead.setAttribute('d', '');
      els.beadGloss.setAttribute('d', '');
    } else {
      // Smooth curve through column tops (quadratic segments between midpoints).
      let top = `M${MESH.x} ${baseY} L${MESH.x} ${pts[0].y} L${pts[0].x} ${pts[0].y}`;
      for (let i = 1; i < pts.length; i += 1) {
        const mx = (pts[i - 1].x + pts[i].x) / 2;
        const my = (pts[i - 1].y + pts[i].y) / 2;
        top += ` Q${pts[i - 1].x} ${pts[i - 1].y} ${mx} ${my}`;
      }
      const last = pts[pts.length - 1];
      top += ` L${last.x} ${last.y} L${MESH.x + MESH.w} ${last.y} L${MESH.x + MESH.w} ${baseY} Z`;
      els.bead.setAttribute('d', top);

      const glossPts = pts.filter((p) => baseY - p.y > 7);
      els.beadGloss.setAttribute(
        'd',
        glossPts.length > 1 ? `M${glossPts[0].x} ${glossPts[0].y + 4} ${glossPts.slice(1).map((p) => `L${p.x} ${p.y + 4}`).join(' ')}` : ''
      );
    }
    setTransform(els.beadGroup, `translate(0, ${offsetY}px)`);
  }

  const beadAverage = () => state.beads.reduce((a, b) => a + b, 0) / BEAD_COLS;
  const beadReady = () => beadAverage() >= 0.85 && Math.min(...state.beads) >= 0.5;

  /* ------------------------------------------------------------------------
     Progress, card & scene switching
     ------------------------------------------------------------------------ */
  function setProgress(done, active) {
    els.progress.forEach((li) => {
      const n = Number(li.dataset.node);
      li.classList.toggle('is-done', n <= done);
      li.classList.toggle('is-active', n === active);
    });
  }

  function setCard(html) {
    els.card.classList.remove('is-in');
    els.card.innerHTML = html;
    void els.card.offsetWidth;
    els.card.classList.add('is-in');
  }

  function cardHTML({ kicker, title, body, controls = '', actions = '', titleClass = '' }) {
    return `
      ${kicker ? `<span class="ex-kicker">${kicker}</span>` : ''}
      <h3 class="ex-title ${titleClass}" id="ex-title">${title}</h3>
      ${body ? `<p class="ex-body" id="ex-body">${body}</p>` : ''}
      ${controls ? `<div class="ex-rule"></div><div class="ex-controls">${controls}</div>` : ''}
      <div class="ex-actions">${actions}</div>`;
  }

  function setStep(step) {
    state.step = step;
    root.dataset.step = step;
    clearTimeout(idleTimer);
  }

  function inkSwatchesHTML() {
    return `<div class="ex-swatches" role="radiogroup" aria-label="Ink colour">
      ${INKS.map((ink) => `
        <button type="button" class="ex-swatch${ink.key === state.ink.key ? ' is-selected' : ''}" data-ink="${ink.key}" role="radio" aria-checked="${ink.key === state.ink.key}" aria-label="${ink.name}" title="${ink.name}">
          <span style="background:${ink.hex}"></span>
        </button>`).join('')}
    </div>`;
  }

  // "Do it for me" appears after 8s of inactivity on interactive steps.
  function armIdleHelper() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      const slotEl = els.card.querySelector('.ex-auto-slot');
      if (slotEl && !slotEl.innerHTML) {
        slotEl.innerHTML = '<button type="button" class="ex-link" data-action="auto">Do it for me</button>';
      }
    }, 8000);
  }

  /* ------------------------------------------------------------------------
     Scene 0 — Banner
     ------------------------------------------------------------------------ */
  function showBanner() {
    runToken += 1;
    speed = BASE_SPEED;
    setStep('banner');
    resetStage();
    placeScreen({ x: 150, y: 70, s: 0.75 });
    setTransform(els.film, 'translate(-390px, 0)');
    els.film.style.opacity = '0';
    setProgress(0, 0);
    setCard(cardHTML({
      kicker: "How it's made",
      title: 'Want to know how screen printing works?',
      titleClass: 'ex-title-lg',
      actions: '<button type="button" class="btn btn-primary ex-yes" data-action="yes">Yes</button><span class="ex-caption">Takes 30 seconds</span>',
    }));
  }

  /* ------------------------------------------------------------------------
     Scene 1 — Make the screen ready
     ------------------------------------------------------------------------ */
  function showStep1(prefill = '') {
    runToken += 1;
    speed = BASE_SPEED;
    setStep('step1-input');
    resetStage();
    placeScreen(SCREEN_POS.step1);
    setProgress(0, 1);
    renderWord();
    announce('Step 1 of 4, Make the screen ready');

    setCard(cardHTML({
      kicker: 'Step 1 of 4',
      title: 'Make the screen ready',
      body: 'We coat the mesh with light-sensitive emulsion and expose it under UV light with your word on film. Everywhere the light hits hardens; your letters stay soft.',
      controls: `<label class="ex-input-label" for="ex-word-input">Type a short word to print</label>
        <input id="ex-word-input" class="ex-input" type="text" maxlength="8" autocomplete="off" spellcheck="false" placeholder="e.g. HELLO" value="${prefill}" />`,
      actions: `<button type="button" class="btn btn-primary btn-full" data-action="prepare" ${prefill ? '' : 'disabled'}>Prepare Screen</button>`,
    }));

    const input = $('#ex-word-input');
    if (prefill) {
      state.word = prefill;
      renderWord();
    } else {
      state.word = '';
      renderWord();
    }
    requestAnimationFrame(() => {
      input.focus({ preventScroll: true });
      if (prefill) input.select();
    });
  }

  async function runStep1() {
    const token = ++runToken;
    const alive = () => token === runToken;
    setStep('step1-anim');
    els.skip.classList.add('is-visible');

    const input = $('#ex-word-input');
    if (input) input.disabled = true;
    const prepareBtn = els.card.querySelector('[data-action="prepare"]');
    if (prepareBtn) {
      prepareBtn.disabled = true;
      prepareBtn.textContent = 'Preparing…';
    }

    // 1. Film positive slides onto the screen.
    els.film.style.opacity = '1';
    setTransform(els.film, 'translate(0, 0)');
    await wait(620);
    if (!alive()) return;

    // 2. Emulsion coat sweeps left → right with the trough coater.
    els.coater.style.opacity = '1';
    await tween(900, (t) => {
      const w = MESH.w * t;
      els.coatRect.setAttribute('width', String(w));
      setTransform(els.coater, `translate(${MESH.x + w}px, 0)`);
    }, easeInOut);
    if (!alive()) return;
    els.coater.style.opacity = '0';

    // 3. UV lamp drops in, flashes, rings expand; exposed emulsion hardens.
    setTransform(els.uv, 'translate(0, 0)');
    await wait(220);
    if (!alive()) return;
    els.flash.style.opacity = '.6';
    await wait(120);
    els.flash.style.opacity = '0';
    const rings = [0, 1, 2].map(() => {
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', '470');
      c.setAttribute('cy', '46');
      c.setAttribute('r', '0');
      c.setAttribute('class', 'ex-ring');
      els.rings.appendChild(c);
      return c;
    });
    await tween(650, (t) => {
      rings.forEach((c, i) => {
        const local = clamp(t * 1.4 - i * 0.2, 0, 1);
        c.setAttribute('r', String(20 + local * 170));
        c.style.opacity = String(1 - local);
      });
      els.hard.style.opacity = String(t);
    });
    if (!alive()) return;
    els.rings.innerHTML = '';

    // 4. Film away, lamp up, nozzle washes the soft (letter) emulsion out right → left.
    setTransform(els.film, 'translate(-390px, 0)');
    els.film.style.opacity = '0';
    setTransform(els.uv, 'translate(0, -120px)');
    const pos = SCREEN_POS.step1;
    const nozzleXFor = (t) => pos.x + (MESH.x + MESH.w * (1 - t)) * pos.s;
    setTransform(els.nozzle, `translate(${nozzleXFor(0)}px, 70px)`);
    await wait(260);
    if (!alive()) return;
    let lastDrip = 0;
    await tween(1050, (t) => {
      els.washRect.setAttribute('width', String(MESH.w * (1 - t)));
      setTransform(els.nozzle, `translate(${nozzleXFor(t)}px, 70px)`);
      if (t - lastDrip > 0.12) {
        lastDrip = t;
        spawnDrip();
      }
    }, linear);
    if (!alive()) return;
    setTransform(els.nozzle, 'translate(700px, 120px)');

    // Settle: bounce + check stamp.
    els.screenInner.classList.add('is-bounce');
    els.stamp.classList.add('is-on');
    await wait(400);
    els.screenInner.classList.remove('is-bounce');
    if (!alive()) return;

    finishStep1();
  }

  function spawnDrip() {
    const d = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    d.setAttribute('cx', String((Math.random() - 0.5) * 60));
    d.setAttribute('cy', '96');
    d.setAttribute('r', String(1.5 + Math.random() * 1.5));
    d.setAttribute('class', 'ex-drip');
    els.drips.appendChild(d);
    setTimeout(() => d.remove(), 700);
  }

  function finishStep1() {
    speed = BASE_SPEED;
    els.skip.classList.remove('is-visible');
    root.classList.remove('is-instant');
    setStep('step1-done');
    setProgress(1, 1);
    els.stamp.classList.add('is-on');
    els.hard.style.opacity = '1';
    els.coatRect.setAttribute('width', String(MESH.w));
    els.washRect.setAttribute('width', '0');
    els.film.style.opacity = '0';
    setTransform(els.film, 'translate(-390px, 0)');
    setTransform(els.uv, 'translate(0, -120px)');
    setTransform(els.nozzle, 'translate(700px, 120px)');
    els.coater.style.opacity = '0';

    setCard(cardHTML({
      kicker: 'Step 1 of 4',
      title: 'Make the screen ready',
      body: 'Water washes the soft emulsion out of your letters, leaving an open stencil. Ink can now pass through only where your word is.',
      controls: `<div class="ex-chip">Your word: <strong>${state.word}</strong></div>`,
      actions: '<button type="button" class="btn btn-primary btn-full ex-pop" data-action="to-step2">Next: Pour Ink →</button>',
    }));
    focusPrimary();
  }

  /* ------------------------------------------------------------------------
     Scene 2 — Pour the ink
     ------------------------------------------------------------------------ */
  function showStep2() {
    runToken += 1;
    setStep('step2');
    setProgress(1, 2);
    announce('Step 2 of 4, Pour the ink');
    els.stamp.classList.remove('is-on');
    placeScreen(SCREEN_POS.press);
    els.screenInner.classList.add('is-landing');
    setTimeout(() => els.screenInner.classList.remove('is-landing'), 600);
    state.beads.fill(0);
    state.cupX = 320;
    renderBead();
    updateCup(false);

    setCard(cardHTML({
      kicker: 'Step 2 of 4',
      title: 'Pour the ink',
      body: 'Ink is laid in a bead along the top edge so the squeegee can push it across in one pass. The ink is thick, so the fine mesh holds it until pressure is applied.',
      controls: `<div class="ex-row"><span class="ex-input-label">Ink colour</span>${inkSwatchesHTML()}</div>
        <span class="ex-hint" id="ex-pour-hint">Hold &amp; drag along the top edge</span>
        <div class="ex-meter" role="progressbar" aria-label="Ink bead" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span id="ex-meter-fill"></span></div>`,
      actions: '<button type="button" class="btn btn-primary btn-full" data-action="to-step3" disabled>Next: Use Squeegee →</button><span class="ex-auto-slot"></span>',
    }));
    els.stage.tabIndex = 0;
    armIdleHelper();
    requestAnimationFrame(pourLoop);
  }

  let lastPourTime = 0;
  let lastHaptic = 0;
  function pourLoop(now) {
    if (state.step !== 'step2') return;
    const dt = lastPourTime ? Math.min(0.05, (now - lastPourTime) / 1000) : 0;
    lastPourTime = now;

    const pos = SCREEN_POS.press;
    const localX = (state.cupX - pos.x) / pos.s;
    const inZone = localX >= MESH.x && localX <= MESH.x + MESH.w;

    if (state.pouring && inZone && !beadReady()) {
      const col = clamp(Math.floor(((localX - MESH.x) / MESH.w) * BEAD_COLS), 0, BEAD_COLS - 1);
      state.beads[col] = Math.min(1, state.beads[col] + dt * 1.6);
      if (col > 0) state.beads[col - 1] = Math.min(1, state.beads[col - 1] + dt * 0.55);
      if (col < BEAD_COLS - 1) state.beads[col + 1] = Math.min(1, state.beads[col + 1] + dt * 0.55);
      renderBead();
      updateMeter();
      if (now - lastHaptic > 200) {
        vibrate(8);
        lastHaptic = now;
      }
      if (beadReady()) completePour();
    }
    updateCup(state.pouring && inZone && !beadReady());
    requestAnimationFrame(pourLoop);
  }

  function updateCup(pouring) {
    const x = state.cupX;
    setTransform(els.cup, `translate(${x}px, 44px)`);
    els.cupBody.style.transform = pouring ? 'rotate(35deg)' : 'rotate(0deg)';
    if (pouring) {
      const pos = SCREEN_POS.press;
      const localX = (x - pos.x) / pos.s;
      const col = clamp(Math.floor(((localX - MESH.x) / MESH.w) * BEAD_COLS), 0, BEAD_COLS - 1);
      const beadTop = pos.y + (40 - state.beads[col] * BEAD_MAX) * pos.s;
      const wobble = Math.sin(performance.now() / 20) * 1;
      els.stream.setAttribute('x', String(x + 12 + wobble));
      els.stream.setAttribute('y', '52');
      els.stream.setAttribute('height', String(Math.max(0, beadTop - 52)));
    } else {
      els.stream.setAttribute('height', '0');
    }
  }

  function updateMeter() {
    const pct = Math.round(Math.min(1, beadAverage() / 0.85) * 100);
    const fill = $('#ex-meter-fill');
    if (fill) fill.style.width = `${pct}%`;
    const meter = els.card.querySelector('.ex-meter');
    if (meter) meter.setAttribute('aria-valuenow', String(pct));
  }

  function completePour() {
    state.pouring = false;
    updateMeter();
    setProgress(2, 2);
    const hint = $('#ex-pour-hint');
    if (hint) hint.textContent = 'Bead ready ✓';
    const meter = els.card.querySelector('.ex-meter');
    if (meter) meter.classList.add('is-full');
    const next = els.card.querySelector('[data-action="to-step3"]');
    if (next) {
      next.disabled = false;
      next.classList.add('ex-pop');
    }
    clearTimeout(idleTimer);
    const token = runToken;
    // Auto-advance 1.2s after the bead is ready, but never while the visitor is still holding.
    const tryAdvance = () => {
      if (token !== runToken || state.step !== 'step2') return;
      if (state.holding) setTimeout(tryAdvance, 300);
      else setTimeout(() => {
        if (token === runToken && state.step === 'step2' && !state.holding) showStep3();
      }, 1200);
    };
    tryAdvance();
  }

  async function autoPour() {
    const token = runToken;
    for (let i = 0; i < BEAD_COLS; i += 1) {
      if (token !== runToken) return;
      state.cupX = SCREEN_POS.press.x + MESH.x + (MESH.w / BEAD_COLS) * (i + 0.5);
      state.beads[i] = 1;
      renderBead();
      updateMeter();
      await wait(70);
    }
    state.beads.fill(1);
    renderBead();
    completePour();
  }

  /* ------------------------------------------------------------------------
     Scene 3 — Squeegee
     ------------------------------------------------------------------------ */
  function showStep3() {
    runToken += 1;
    setStep('step3-ready');
    setProgress(2, 3);
    announce('Step 3 of 4, Slide with the squeegee');
    els.stream.setAttribute('height', '0');
    state.squeegeeP = 0;
    state.squeegeeMax = 0;
    renderSqueegee(0);

    setCard(cardHTML({
      kicker: 'Step 3 of 4',
      title: 'Slide with the squeegee',
      body: 'Hold the blade at about 75° and pull it down with steady, even pressure. The pressure forces ink through the open stencil and onto the fabric below.',
      controls: `<span class="ex-hint" id="ex-drag-hint">Drag down to print</span>
        <div class="ex-pressure-row">
          <div class="ex-pressure" id="ex-pressure" aria-hidden="true">${'<i></i>'.repeat(8)}</div>
          <span class="ex-angle">Angle 75°</span>
        </div>`,
      actions: '<button type="button" class="btn btn-primary btn-full" data-action="to-step4" disabled>Next: Dry the Print →</button><span class="ex-auto-slot"></span>',
    }));
    els.stage.tabIndex = 0;
    armIdleHelper();
  }

  function renderSqueegee(p) {
    const y = lerp(SQUEEGEE_TOP, SQUEEGEE_BOTTOM, p);
    setTransform(els.squeegee, `translate(0, ${y}px) rotate(${(state.dragging ? 1 : 0) * 0.6}deg)`);
    // Bead rides in front of the blade and thins out as ink is spent.
    state.squeegeeMax = Math.max(state.squeegeeMax, p);
    renderBead(1 - state.squeegeeMax * 0.6, y - SQUEEGEE_TOP);
    const spent = Math.max(0, lerp(SQUEEGEE_TOP, SQUEEGEE_BOTTOM, state.squeegeeMax) - MESH.y);
    els.inkFilm.setAttribute('height', String(spent));
    els.throughRect.setAttribute('height', String(spent));
  }

  function setPressure(segments, tooFast) {
    const bar = $('#ex-pressure');
    if (!bar) return;
    [...bar.children].forEach((seg, i) => {
      seg.classList.toggle('is-on', i < segments);
      seg.classList.toggle('is-good', segments >= 6 && segments <= 7);
    });
    const hint = $('#ex-drag-hint');
    if (hint) hint.textContent = tooFast ? 'Slow down' : state.squeegeeP > 0.02 ? 'Keep going…' : 'Drag down to print';
  }

  function springBack() {
    const from = state.squeegeeP;
    const token = runToken;
    setPressure(0, false);
    const hint = $('#ex-drag-hint');
    if (hint) hint.textContent = 'All the way down';
    tween(420, (t) => {
      if (token !== runToken) return;
      state.squeegeeP = lerp(from, 0, t);
      renderSqueegee(state.squeegeeP);
    }, easeOutExpo);
  }

  async function finishStroke() {
    const token = ++runToken;
    setStep('step3-lift');
    state.dragging = false;
    const from = state.squeegeeP;
    vibrate(12);
    await tween(180, (t) => {
      state.squeegeeP = lerp(from, 1, t);
      renderSqueegee(state.squeegeeP);
    });
    if (token !== runToken) return;

    // Squeegee out, ink lands on the fabric, screen lifts on its hinge.
    els.print.style.opacity = '1';
    els.squeegee.classList.add('is-exiting');
    setTransform(els.squeegee, `translate(440px, ${SQUEEGEE_BOTTOM}px)`);
    els.squeegee.style.opacity = '0';
    els.beadGroup.style.opacity = '0';
    await wait(150);
    if (token !== runToken) return;
    els.screenInner.classList.add('is-lifted');
    await wait(750);
    if (token !== runToken) return;
    burstSparks();
    setProgress(3, 3);
    setStep('step3-done');
    announce('Printed. The ink is still wet.');
    const body = $('#ex-body');
    if (body) body.textContent = "That's your word, printed by hand. The ink is still wet, so it needs heat to set.";
    const hint = $('#ex-drag-hint');
    if (hint) hint.textContent = 'Printed ✓';
    const next = els.card.querySelector('[data-action="to-step4"]');
    if (next) {
      next.disabled = false;
      next.classList.add('ex-pop');
      next.focus({ preventScroll: true });
    }
    const autoSlot = els.card.querySelector('.ex-auto-slot');
    if (autoSlot) autoSlot.innerHTML = '';
  }

  function burstSparks() {
    els.sparks.innerHTML = '';
    for (let i = 0; i < 6; i += 1) {
      const a = (Math.PI * 2 * i) / 6;
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', '320');
      c.setAttribute('cy', '165');
      c.setAttribute('r', '3');
      c.setAttribute('class', 'ex-spark');
      c.style.setProperty('--dx', `${Math.cos(a) * 150}px`);
      c.style.setProperty('--dy', `${Math.sin(a) * 60}px`);
      els.sparks.appendChild(c);
    }
  }

  async function autoSqueegee() {
    const token = runToken;
    await tween(900, (t) => {
      if (token !== runToken) return;
      state.squeegeeP = t * 0.95;
      renderSqueegee(state.squeegeeP);
    }, easeInOut);
    if (token === runToken) finishStroke();
  }

  /* ------------------------------------------------------------------------
     Scene 4 — Dry & cure
     ------------------------------------------------------------------------ */
  function showStep4() {
    runToken += 1;
    setStep('step4-ready');
    setProgress(3, 4);
    announce('Step 4 of 4, Dry and cure the print');
    els.screen.style.opacity = '0';
    els.sparks.innerHTML = '';
    setTransform(els.garment, 'translate(105px, 100px) scale(0.66)');
    els.stage.tabIndex = -1;

    setCard(cardHTML({
      kicker: 'Step 4 of 4',
      title: 'Dry &amp; cure the print',
      body: 'Heat at about 160°C / 320°F cures the ink so it bonds into the fabric fibres. Once cured, the print won\u2019t crack or wash out.',
      controls: `<span class="ex-hint" id="ex-temp-label">Ready · 24°C / 75°F</span>
        <div class="ex-meter ex-meter-temp"><span id="ex-temp-fill"></span></div>`,
      actions: '<button type="button" class="btn btn-primary btn-full" data-action="start-dryer">Start Dryer</button>',
    }));
    focusPrimary();
  }

  async function runCure() {
    const token = ++runToken;
    const alive = () => token === runToken;
    setStep('step4-curing');
    const btn = els.card.querySelector('[data-action="start-dryer"]');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Curing…';
      btn.classList.add('is-busy');
    }

    setTransform(els.dryer, 'translate(0, 0)');
    els.dryer.classList.add('is-on');
    await wait(400);
    if (!alive()) return;
    els.heat.classList.add('is-on');

    const label = $('#ex-temp-label');
    const fill = $('#ex-temp-fill');
    let matteStarted = false;
    await tween(2400, (t) => {
      const c = Math.round(lerp(24, 160, t) / 2) * 2;
      const f = Math.round(c * 9 / 5 + 32);
      if (label) label.textContent = `Heating… ${c}°C / ${f}°F`;
      if (fill) fill.style.width = `${(c / 160) * 100}%`;
      const h = (c / 160) * 160;
      els.thermoFill.setAttribute('height', String(h));
      els.thermoFill.setAttribute('y', String(250 - h));
      if (!matteStarted && t > 0.5) {
        matteStarted = true;
        els.print.classList.add('is-cured');
      }
    }, (t) => t * t * (3 - 2 * t));
    if (!alive()) return;

    await wait(600);
    if (!alive()) return;
    setTransform(els.dryer, 'translate(0, -90px)');
    els.dryer.classList.remove('is-on');
    els.heat.classList.remove('is-on');
    if (label) label.textContent = 'Cured ✓ 160°C / 320°F';
    setProgress(4, 4);
    root.classList.add('is-rail-flash');
    setTimeout(() => root.classList.remove('is-rail-flash'), 500);
    burstSparks();
    await wait(800);
    if (!alive()) return;
    showFinal();
  }

  /* ------------------------------------------------------------------------
     Scene 5 — Final reveal
     ------------------------------------------------------------------------ */
  function showFinal() {
    runToken += 1;
    setStep('final');
    setProgress(4, 0);
    announce(`Finished. Your print of ${state.word} is ready.`);
    state.lastPrinted = state.word;
    els.sparks.innerHTML = '';
    setTransform(els.garment, 'translate(-4px, -14px) scale(1)');
    els.print.classList.remove('is-pop');
    void els.print.getBoundingClientRect();
    els.print.classList.add('is-pop');
    if (!reduceMotion) dropConfetti();

    setCard(cardHTML({
      kicker: 'Finished',
      title: 'Your print is ready',
      body: 'That\u2019s exactly how every Hand Crafted piece at Halftoned.in is made \u2014 one pull at a time. No two prints are ever perfectly identical.',
      actions: `<button type="button" class="btn btn-primary btn-full" data-action="again">Print Another Word</button>
        <button type="button" class="btn btn-secondary btn-full" data-action="close">Close</button>
        <a class="ex-link" href="/shop" data-action="shop">Shop hand-printed pieces →</a>`,
    }));
    focusPrimary();
  }

  function dropConfetti() {
    els.confetti.innerHTML = '';
    for (let i = 0; i < 12; i += 1) {
      const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      r.setAttribute('x', String(40 + Math.random() * 560));
      r.setAttribute('y', '-10');
      r.setAttribute('width', '6');
      r.setAttribute('height', '6');
      r.setAttribute('fill', i % 2 ? '#111' : state.ink.hex);
      r.setAttribute('class', 'ex-confetto');
      r.style.setProperty('--delay', `${Math.random() * 400}ms`);
      r.style.setProperty('--rot', `${Math.random() * 540 - 270}deg`);
      els.confetti.appendChild(r);
    }
  }

  /* ------------------------------------------------------------------------
     Open / close (centered modal launched from the floating chat button)
     ------------------------------------------------------------------------ */
  function open() {
    if (state.open) return;
    state.open = true;
    hideChat();
    slot.classList.add('is-open');
    document.body.classList.add('no-scroll');
    backdrop.classList.add('is-open');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'ex-title');
    root.classList.add('is-open');
    fit();
    showStep1('');
  }

  function close() {
    if (!state.open) return;
    state.open = false;
    runToken += 1;
    state.pouring = false;
    state.dragging = false;
    els.skip.classList.remove('is-visible');
    root.classList.remove('is-open', 'is-instant');
    slot.classList.remove('is-open');
    backdrop.classList.remove('is-open');
    root.removeAttribute('role');
    root.removeAttribute('aria-modal');
    root.removeAttribute('aria-labelledby');
    document.body.classList.remove('no-scroll');
    setTimeout(() => { if (!state.open) showBanner(); }, reduceMotion ? 0 : 320);
    if (fab) fab.focus({ preventScroll: true });
  }

  /* ------------------------------------------------------------------------
     Floating button + chat prompt ("Want to know…?" Yes / No)
     ------------------------------------------------------------------------ */
  const fab = document.getElementById('explainer-fab');
  const chat = document.getElementById('explainer-chat');
  const DISMISS_KEY = 'halftoned_explainer_dismissed';
  const AUTO_PROMPT_DELAY = 4000;

  const isDismissed = () => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  };

  function showChat({ focus = false } = {}) {
    if (!chat || state.open) return;
    chat.hidden = false;
    fab.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => chat.classList.add('is-visible'));
    if (focus) document.getElementById('explainer-chat-yes').focus({ preventScroll: true });
  }

  function hideChat() {
    if (!chat || chat.hidden) return;
    chat.classList.remove('is-visible');
    chat.hidden = true;
    fab.setAttribute('aria-expanded', 'false');
  }

  if (fab && chat) {
    const chatKicker = document.getElementById('explainer-chat-kicker');
    const chatTitle = document.getElementById('explainer-chat-title');
    const chatCaption = document.getElementById('explainer-chat-caption');
    const chatArrows = document.getElementById('explainer-chat-arrows');
    const chatUp = document.getElementById('explainer-chat-up');
    const chatDown = document.getElementById('explainer-chat-down');
    let chatTopic = chat.dataset.topic === 'packed' ? 'packed' : 'made';

    const syncChatTopic = () => {
      if (chat.dataset.packedEnabled === 'false') chatTopic = 'made';
      chat.dataset.topic = chatTopic;
      if (chatArrows) chatArrows.hidden = chat.dataset.packedEnabled === 'false';
      if (chatUp) chatUp.classList.toggle('is-active', chatTopic === 'made');
      if (chatDown) chatDown.classList.toggle('is-active', chatTopic === 'packed');
      if (chatTopic === 'packed') {
        if (chatKicker) chatKicker.textContent = chat.dataset.packedKicker || "How it's packed";
        if (chatTitle) chatTitle.textContent = chat.dataset.packedTitle || 'Want to see how every order is packed?';
        if (chatCaption) chatCaption.textContent = chat.dataset.packedCaption || 'Rigid boards, sleeves & studio boxes.';
      } else {
        if (chatKicker) chatKicker.textContent = "How it's made";
        if (chatTitle) chatTitle.textContent = 'Want to know how screen printing works?';
        if (chatCaption) chatCaption.textContent = 'A 30-second interactive walkthrough.';
      }
    };

    const toggleChatTopic = (preferredTopic = null) => {
      if (chat.dataset.packedEnabled === 'false') {
        chatTopic = 'made';
      } else if (preferredTopic && preferredTopic !== chatTopic) {
        chatTopic = preferredTopic;
      } else {
        chatTopic = chatTopic === 'made' ? 'packed' : 'made';
      }
      syncChatTopic();
    };

    if (chatUp) {
      chatUp.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleChatTopic();
      });
    }
    if (chatDown) {
      chatDown.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleChatTopic();
      });
    }
    document.addEventListener('halftoned:sync-chat-topic', syncChatTopic);
    document.addEventListener('halftoned:reset-chat-topic', () => {
      chatTopic = 'made';
      syncChatTopic();
    });
    syncChatTopic();

    fab.addEventListener('click', () => {
      if (chat.hidden) showChat({ focus: true });
      else hideChat();
    });

    document.getElementById('explainer-chat-yes').addEventListener('click', () => {
      if (chatTopic === 'packed' && chat.dataset.packedEnabled !== 'false') {
        hideChat();
        document.dispatchEvent(new CustomEvent('halftoned:open-packed'));
      } else {
        open();
      }
    });

    document.getElementById('explainer-chat-no').addEventListener('click', () => {
      try {
        localStorage.setItem(DISMISS_KEY, '1');
      } catch {
        /* storage unavailable */
      }
      hideChat();
      fab.focus({ preventScroll: true });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !chat.hidden) {
        hideChat();
        fab.focus({ preventScroll: true });
      }
    });

    document.addEventListener('click', (e) => {
      if (!chat.hidden && !e.target.closest('#explainer-fab-wrap')) hideChat();
    });

    // Prompt automatically once per visit unless the visitor previously chose "No".
    if (!isDismissed()) {
      setTimeout(() => {
        const wrap = document.getElementById('explainer-fab-wrap');
        const blocked = document.body.classList.contains('no-scroll') || (wrap && wrap.hidden);
        if (!blocked) showChat();
      }, AUTO_PROMPT_DELAY);
    }
  }

  function focusPrimary() {
    requestAnimationFrame(() => {
      const btn = els.card.querySelector('.btn-primary:not([disabled])');
      if (btn) btn.focus({ preventScroll: true });
    });
  }

  /* ------------------------------------------------------------------------
     Scaling: fixed design canvas (960×360 wide, 360×500 compact) scaled to fit
     ------------------------------------------------------------------------ */
  function fit() {
    const width = root.clientWidth;
    if (!width) return;
    const compact = width < 600;
    if (compact !== state.compact) {
      state.compact = compact;
      root.classList.toggle('is-compact', compact);
    }
    const designW = compact ? 360 : 960;
    root.style.setProperty('--ex-scale', String(width / designW));
  }

  new ResizeObserver(fit).observe(root);

  // Idle banner animation runs only while visible.
  new IntersectionObserver((entries) => {
    entries.forEach((e) => root.classList.toggle('is-visible', e.isIntersecting));
  }).observe(root);

  /* ------------------------------------------------------------------------
     Pointer → SVG coordinates
     ------------------------------------------------------------------------ */
  function svgPoint(evt) {
    const pt = els.svg.createSVGPoint();
    pt.x = evt.clientX;
    pt.y = evt.clientY;
    const m = els.svg.getScreenCTM();
    return m ? pt.matrixTransform(m.inverse()) : { x: 0, y: 0 };
  }

  let dragStartY = 0;
  let dragStartP = 0;
  let lastMoveY = 0;
  let lastMoveT = 0;

  els.stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.ex-skip')) return;
    const p = svgPoint(e);
    if (state.step === 'step2') {
      armIdleHelper();
      state.cupX = clamp(p.x, 60, 580);
      state.pouring = true;
      state.holding = true;
      els.stage.setPointerCapture(e.pointerId);
      e.preventDefault();
    } else if (state.step === 'step3-ready') {
      armIdleHelper();
      state.dragging = true;
      dragStartY = p.y;
      dragStartP = state.squeegeeP;
      lastMoveY = p.y;
      lastMoveT = performance.now();
      els.stage.setPointerCapture(e.pointerId);
      root.classList.add('is-dragging');
      e.preventDefault();
    }
  });

  els.stage.addEventListener('pointermove', (e) => {
    const p = svgPoint(e);
    if (state.step === 'step2') {
      state.cupX = clamp(p.x, 60, 580);
    } else if (state.step === 'step3-ready' && state.dragging) {
      const range = SQUEEGEE_BOTTOM - SQUEEGEE_TOP;
      state.squeegeeP = clamp(dragStartP + (p.y - dragStartY) / range, 0, 1);
      renderSqueegee(state.squeegeeP);
      const now = performance.now();
      const v = Math.abs(p.y - lastMoveY) / Math.max(1, now - lastMoveT);
      lastMoveY = p.y;
      lastMoveT = now;
      const segments = clamp(Math.round(v * 9) + 3, 0, 8);
      setPressure(segments, v > 1.1);
    }
  });

  const endPointer = () => {
    state.holding = false;
    if (state.step === 'step2') {
      state.pouring = false;
    } else if (state.step === 'step3-ready' && state.dragging) {
      state.dragging = false;
      root.classList.remove('is-dragging');
      if (state.squeegeeP >= 0.92) finishStroke();
      else springBack();
    }
  };
  els.stage.addEventListener('pointerup', endPointer);
  els.stage.addEventListener('pointercancel', endPointer);

  /* ------------------------------------------------------------------------
     Keyboard
     ------------------------------------------------------------------------ */
  els.stage.addEventListener('keydown', (e) => {
    if (state.step === 'step2') {
      if (e.key === ' ') {
        e.preventDefault();
        state.pouring = true;
        state.holding = true;
        armIdleHelper();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        state.cupX = clamp(state.cupX + (e.key === 'ArrowLeft' ? -18 : 18), 60, 580);
      }
    } else if (state.step === 'step3-ready' && e.key === 'ArrowDown') {
      e.preventDefault();
      armIdleHelper();
      state.squeegeeP = clamp(state.squeegeeP + 0.05, 0, 1);
      renderSqueegee(state.squeegeeP);
      setPressure(6, false);
      if (state.squeegeeP >= 0.92) finishStroke();
    }
  });

  els.stage.addEventListener('keyup', (e) => {
    if (state.step === 'step2' && e.key === ' ') {
      state.pouring = false;
      state.holding = false;
    }
  });

  root.addEventListener('keydown', (e) => {
    if (!state.open) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === 'Tab') {
      const focusables = [...root.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href], [tabindex="0"]')]
        .filter((el) => el.offsetParent !== null || el === els.stage);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  /* ------------------------------------------------------------------------
     Card actions & input
     ------------------------------------------------------------------------ */
  root.addEventListener('click', (e) => {
    const swatch = e.target.closest('[data-ink]');
    if (swatch) {
      state.ink = INKS.find((i) => i.key === swatch.dataset.ink) || INKS[0];
      renderInk();
      els.card.querySelectorAll('.ex-swatch').forEach((s) => {
        const on = s.dataset.ink === state.ink.key;
        s.classList.toggle('is-selected', on);
        s.setAttribute('aria-checked', String(on));
      });
      return;
    }

    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;

    switch (action) {
      case 'yes':
        open();
        break;
      case 'close':
        close();
        break;
      case 'prepare':
        if (state.word.trim()) runStep1();
        break;
      case 'skip':
        speed = 0;
        root.classList.add('is-instant');
        break;
      case 'to-step2':
        showStep2();
        break;
      case 'to-step3':
        showStep3();
        break;
      case 'to-step4':
        showStep4();
        break;
      case 'start-dryer':
        runCure();
        break;
      case 'again':
        showStep1(state.word);
        break;
      case 'auto':
        if (state.step === 'step2') autoPour();
        else if (state.step === 'step3-ready') autoSqueegee();
        break;
      case 'shop':
        e.preventDefault();
        close();
        setTimeout(() => { window.location.href = '/shop'; }, 300);
        break;
      default:
        break;
    }
  });

  root.addEventListener('input', (e) => {
    if (e.target.id !== 'ex-word-input') return;
    const clean = e.target.value.toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 8);
    if (clean !== e.target.value) e.target.value = clean;
    state.word = clean;
    renderWord();
    const btn = els.card.querySelector('[data-action="prepare"]');
    if (btn) btn.disabled = !clean.trim();
  });

  root.addEventListener('keydown', (e) => {
    if (e.target.id === 'ex-word-input' && e.key === 'Enter' && state.word.trim()) {
      e.preventDefault();
      runStep1();
    }
  });

  backdrop.addEventListener('click', close);

  /* ------------------------------------------------------------------------
     Init
     ------------------------------------------------------------------------ */
  renderInk();
  renderWord();
  showBanner();
  fit();
})();
