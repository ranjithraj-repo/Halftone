/* ==========================================================================
   Halftoned.in — About Us: printer feed engine + interactions
   - Scroll drives A4 sheets out of the printer slot onto a pile
   - Printer LCD status, Instagram reels (open in new tab), gallery lightbox
   - Four pressroom easter eggs
   ========================================================================== */

(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const smooth = (t) => t * t * (3 - 2 * t);

  const store = window.HalftonedStore;
  const DATA = store ? store.load() : null;
  const igProfileUrl = ((DATA && DATA.settings && DATA.settings.instagramUrl) || 'https://www.instagram.com/halftoned.in').replace(/\/+$/, '');

  const printer = $('printer');
  const run = $('print-run');
  const stage = $('print-stage');
  const wraps = Array.from(document.querySelectorAll('.sheet-wrap'));
  const statusEl = $('printer-status');
  const pageEl = $('printer-page');
  const TOTAL = wraps.length;
  const SHEET_W = 794;
  const SHEET_H = 561;
  const pad2 = (n) => String(n).padStart(2, '0');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const tilts = wraps.map((w) => {
    const cs = getComputedStyle(w);
    return {
      rot: parseFloat(cs.getPropertyValue('--tilt')) || 0,
      dx: parseFloat(cs.getPropertyValue('--dx')) || 0,
    };
  });

  /* ------------------------------------------------------------------------
     Toast (shared #toast from app.js overlays)
     ------------------------------------------------------------------------ */
  let toastTimer = null;
  function notify(message) {
    const toast = $('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('is-visible');
    toast.setAttribute('aria-hidden', 'false');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove('is-visible');
      toast.setAttribute('aria-hidden', 'true');
    }, 3200);
  }

  /* ------------------------------------------------------------------------
     Printer LCD
     ------------------------------------------------------------------------ */
  let statusOverride = '';
  let statusOverrideTimer = null;
  let lastPrinting = false;
  let lastPage = 0;

  function setPrinterState(printing, pageIdx) {
    lastPrinting = printing;
    lastPage = pageIdx;
    printer.classList.toggle('is-printing', printing);
    let status = 'READY';
    if (document.body.classList.contains('is-proof-mode')) status = 'PROOF · CMYK';
    else if (printing) status = 'PRINTING…';
    else if (pageIdx === TOTAL - 1) status = 'JOB COMPLETE';
    if (statusOverride) status = statusOverride;
    statusEl.textContent = status;
    pageEl.textContent = `PAGE ${pad2(pageIdx + 1)} / ${pad2(TOTAL)}`;
  }

  function flashStatus(text, ms = 1800) {
    statusOverride = text;
    setPrinterState(lastPrinting, lastPage);
    clearTimeout(statusOverrideTimer);
    statusOverrideTimer = setTimeout(() => {
      statusOverride = '';
      setPrinterState(lastPrinting, lastPage);
    }, ms);
  }

  /* ------------------------------------------------------------------------
     Feed engine (desktop) / flow mode (narrow screens, reduced motion)
     ------------------------------------------------------------------------ */
  let geo = null;
  let flow = false;
  let introP = 0;
  let flowObserver = null;

  function layout() {
    const vw = document.documentElement.clientWidth;
    const root = document.documentElement.style;
    // Fall back to stacked flow only when sheets would get too small to read.
    flow = reduceMotion || (vw - 48) / SHEET_W < 0.62;
    document.body.classList.toggle('is-flow', flow);

    if (flow) {
      geo = null;
      run.style.height = '';
      root.setProperty('--sheet-w', `${Math.min(794, vw - 28)}px`);
      wraps.forEach((w) => {
        w.style.transform = '';
        w.style.visibility = '';
      });
      setupFlowObserver();
      return;
    }

    teardownFlowObserver();
    const gapTop = 22;
    const gapBottom = 40;
    const stageH = stage.clientHeight;
    // Fit the whole sheet on screen when possible, but never shrink text below 75%.
    const fitW = (vw - 48) / SHEET_W;
    const fitH = (stageH - gapTop - gapBottom) / SHEET_H;
    const s = Math.min(fitW, 1.15, Math.max(fitH, 0.75));
    const W = SHEET_W * s;
    const H = SHEET_H * s;
    root.setProperty('--sheet-s', s.toFixed(4));
    root.setProperty('--sheet-w', `${W}px`);
    root.setProperty('--sheet-h', `${H}px`);

    const overflow = Math.max(0, gapTop + H + gapBottom - stageH);
    const travel = gapTop + H + 14;
    const feedLen = travel * 0.9;
    const dwell = Math.max(90, stageH * 0.14);

    let start = 0;
    const segs = wraps.map((_, i) => {
      const seg = { start, feed: i === 0 ? 0 : feedLen, read: overflow };
      start += seg.feed + seg.read + dwell;
      return seg;
    });

    geo = { gapTop, overflow, travel, segs, total: start };
    run.style.height = `${stageH + start}px`;
  }

  function update() {
    rafPending = false;
    if (flow) {
      updateFlowStatus();
      return;
    }
    if (!geo) return;

    const printerH = printer.offsetHeight;
    const scrolled = clamp(printerH - run.getBoundingClientRect().top, 0, geo.total);
    let printing = introP > 0 && introP < 1;
    let top = 0;
    const feeds = geo.segs.map((seg, i) => {
      if (i === 0) return introP;
      return seg.feed ? clamp((scrolled - seg.start) / seg.feed, 0, 1) : 1;
    });

    feeds.forEach((f, i) => {
      if (f > 0 && f < 1) printing = true;
      if (f >= 0.5) top = i;
    });

    wraps.forEach((w, i) => {
      const seg = geo.segs[i];
      const f = feeds[i];
      // Pages buried deep in the pile are fully covered; skip painting them.
      if (f <= 0 || i < top - 3) {
        w.style.visibility = 'hidden';
        return;
      }
      const readP = geo.overflow ? clamp((scrolled - seg.start - seg.feed) / geo.overflow, 0, 1) : 0;
      const settle = smooth(clamp((f - 0.7) / 0.3, 0, 1));
      const y = geo.gapTop - (1 - f) * geo.travel - readP * geo.overflow;
      const { rot, dx } = tilts[i];
      w.style.visibility = 'visible';
      w.style.zIndex = String(i + 1);
      w.style.transform = `translate3d(${(dx * settle).toFixed(2)}px, ${y.toFixed(2)}px, 0) rotate(${(rot * settle).toFixed(3)}deg)`;
    });

    setPrinterState(printing, top);
  }

  let rafPending = false;
  function requestUpdate() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(update);
  }

  function runIntro() {
    if (flow) return;
    const duration = 1500;
    const t0 = performance.now();
    const step = (now) => {
      const t = clamp((now - t0) / duration, 0, 1);
      introP = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      update();
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function setupFlowObserver() {
    if (flowObserver) return;
    flowObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting || entry.target.classList.contains('is-printed')) return;
        entry.target.classList.add('is-printed');
        printer.classList.add('is-printing');
        setTimeout(() => printer.classList.remove('is-printing'), reduceMotion ? 0 : 1100);
      });
    }, { threshold: 0.04 });
    wraps.forEach((w) => flowObserver.observe(w));
  }

  function teardownFlowObserver() {
    if (!flowObserver) return;
    flowObserver.disconnect();
    flowObserver = null;
    wraps.forEach((w) => w.classList.remove('is-printed'));
  }

  function updateFlowStatus() {
    const mid = window.innerHeight * 0.5;
    let current = 0;
    wraps.forEach((w, i) => {
      if (w.getBoundingClientRect().top < mid) current = i;
    });
    setPrinterState(printer.classList.contains('is-printing'), current);
  }

  function gotoPage(n) {
    const idx = clamp(n - 1, 0, TOTAL - 1);
    if (flow || !geo) {
      wraps[idx].scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      return;
    }
    const seg = geo.segs[idx];
    const runTop = run.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: runTop - printer.offsetHeight + seg.start + seg.feed + 2, behavior: 'smooth' });
  }

  document.querySelectorAll('[data-goto-page]').forEach((btn) => {
    btn.addEventListener('click', () => gotoPage(Number(btn.dataset.gotoPage)));
  });

  window.addEventListener('scroll', requestUpdate, { passive: true });
  window.addEventListener('resize', () => {
    layout();
    update();
  });

  layout();
  setPrinterState(false, 0);
  statusEl.textContent = 'WARMING UP';
  if (flow) {
    update();
  } else {
    update();
    setTimeout(runIntro, 850);
  }

  $('printer-power').addEventListener('click', () => {
    flashStatus('NICE TRY');
    notify('This press has been running since 1995. It doesn\u2019t switch off.');
  });

  /* ------------------------------------------------------------------------
     Instagram reels — every thumbnail opens in a new tab.
     Swap `url` for individual reel links when they are ready.
     ------------------------------------------------------------------------ */
  const INSTAGRAM_REELS = [
    {
      title: '365 Days. 365 Little Memories — Daily Journal + Stickers',
      duration: '0:28',
      tag: 'Daily Journal',
      thumb: 'https://images.unsplash.com/photo-1483546416237-76fd26bbcdd1?auto=format&fit=crop&w=500&q=75',
      alt: 'Open A4 landscape daily memory journal filled with daily photos and notes',
      url: `${igProfileUrl}/reels/`,
    },
    {
      title: 'Less, but better — Pulling Black & Post Office Red by hand',
      duration: '0:34',
      tag: 'Screen print',
      thumb: 'https://images.unsplash.com/photo-1456456496250-d5e7c0a9b44d?auto=format&fit=crop&w=500&q=75',
      alt: 'Silk screen frame being pulled in two-colour ink',
      url: `${igProfileUrl}/reels/`,
    },
    {
      title: 'Go There. Bring a Memory Back — Trip-Based Calendar',
      duration: '0:24',
      tag: 'Trip Calendar',
      thumb: 'https://images.unsplash.com/photo-1526614180703-827d23e7c8f2?auto=format&fit=crop&w=500&q=75',
      alt: 'Hand holding a reverse travel memory print card',
      url: `${igProfileUrl}/reels/`,
    },
    {
      title: 'A Little Detail Makes a Memory — Stamp-ridged vs. plain stickers',
      duration: '0:29',
      tag: 'Stickers',
      thumb: 'https://images.unsplash.com/photo-1577201872570-cf905a1a318e?auto=format&fit=crop&w=500&q=75',
      alt: 'Comparison of stamp-ridged and plain photo stickers',
      url: `${igProfileUrl}/reels/`,
    },
  ];

  const reelsGrid = $('reels-grid');
  const followLink = $('reels-follow-link');
  if (followLink) followLink.href = igProfileUrl;

  if (reelsGrid) {
    reelsGrid.innerHTML = INSTAGRAM_REELS.map((reel) => `
      <a href="${reel.url}" target="_blank" rel="noopener noreferrer" class="reel-card" aria-label="Watch on Instagram (opens in a new tab): ${reel.title}">
        <span class="reel-thumb">
          <img src="${reel.thumb}" alt="${reel.alt}" loading="lazy" decoding="async" />
          <span class="reel-top-row">
            <span class="reel-badge">Reel · ${reel.tag}</span>
            <span class="reel-duration">${reel.duration}</span>
          </span>
          <span class="reel-play" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="7,4 20,12 7,20" /></svg>
          </span>
          <span class="reel-caption">${reel.title}</span>
        </span>
        <span class="reel-foot"><span>Watch</span><span aria-hidden="true">↗</span></span>
      </a>`).join('');
  }

  /* ------------------------------------------------------------------------
     "Browse" buttons pre-select the craft mode for the shop
     ------------------------------------------------------------------------ */
  document.querySelectorAll('[data-set-mode-link]').forEach((link) => {
    link.addEventListener('click', () => {
      try {
        localStorage.setItem('halftoned_mode', link.dataset.setModeLink);
      } catch {
        /* storage unavailable */
      }
    });
  });

  /* ------------------------------------------------------------------------
     Easter eggs (4 pressroom secrets)
     ------------------------------------------------------------------------ */
  const TOTAL_EGGS = 4;
  const found = new Set();
  const eggCounter = $('egg-counter');
  const eggCounterText = $('egg-counter-text');

  function unlockEgg(id, message) {
    const isNew = !found.has(id);
    found.add(id);
    eggCounterText.textContent = `${found.size} / ${TOTAL_EGGS} pressroom secrets found`;
    if (found.size === TOTAL_EGGS) {
      eggCounter.classList.add('is-complete');
      if (isNew) {
        flashStatus('ALL SECRETS ✓', 2600);
        notify('All 4 pressroom secrets found — certified Choolaimedu pressman!');
        return;
      }
    }
    if (message) notify(message);
  }

  const hints = [
    'Hint: the registration mark at the top of page 1 is clickable.',
    'Hint: tap the “Est. 1995” pill on page 1 three times.',
    'Hint: drag the squeegee all the way across on page 10.',
    'Hint: type “ink” or “1995” on your keyboard.',
  ];
  let hintIdx = 0;
  eggCounter.addEventListener('click', () => {
    if (found.size === TOTAL_EGGS) {
      notify('You found every secret. Thanks for exploring Umamaheswari Prints!');
      return;
    }
    notify(hints[hintIdx % hints.length]);
    hintIdx += 1;
  });

  // #1 Registration mark: knock the screen out of register
  const regMark = $('egg-reg-mark');
  const coverTitle = $('cover-title');
  regMark.addEventListener('click', () => {
    const bumped = coverTitle.classList.toggle('is-misregistered');
    regMark.classList.toggle('is-misregistered', bumped);
    flashStatus(bumped ? 'MISREGISTER!' : 'REGISTERED');
    unlockEgg('reg', bumped ? 'Whoops — the screen frame got bumped. Click ⊕ again to re-register.' : 'Back in perfect register.');
  });

  // #2 Triple-click "Est. 1995" → founder's rubber stamp
  const badge1995 = $('egg-1995-badge');
  const stamp = $('founder-stamp');
  let clicks1995 = 0;
  let reset1995 = null;
  badge1995.addEventListener('click', () => {
    clicks1995 += 1;
    clearTimeout(reset1995);
    if (clicks1995 >= 3) {
      clicks1995 = 0;
      const on = stamp.classList.toggle('is-stamped');
      stamp.setAttribute('aria-hidden', String(!on));
      unlockEgg('stamp', on ? 'Stamped! Our very first 1995 runs were hand-pulled visiting cards.' : 'Stamp tucked away.');
    } else {
      reset1995 = setTimeout(() => { clicks1995 = 0; }, 1600);
    }
  });

  // #3 Squeegee pull
  const bench = $('squeegee-bench');
  const slider = $('squeegee-slider');
  const pullBtn = $('squeegee-pull-btn');
  const resetBtn = $('squeegee-reset-btn');
  let squeegeeDone = false;

  function setPull(pct) {
    const v = clamp(Number(pct) || 0, 0, 100);
    bench.style.setProperty('--pull', `${v}%`);
    slider.value = String(v);
    resetBtn.hidden = v < 15;
    if (v >= 92 && !squeegeeDone) {
      squeegeeDone = true;
      unlockEgg('squeegee', 'Clean pull! Test sheet #001 printed.');
    }
  }

  slider.addEventListener('input', (e) => setPull(e.target.value));
  pullBtn.addEventListener('click', () => {
    let v = Number(slider.value);
    const step = () => {
      v = Math.min(100, v + 4);
      setPull(v);
      if (v < 100) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  resetBtn.addEventListener('click', () => {
    setPull(0);
    squeegeeDone = false;
  });

  // #4 Type "ink" or "1995" → press proof mode (CMYK inks load, halftone overlays)
  let keyBuffer = '';
  document.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1) return;
    keyBuffer = (keyBuffer + e.key.toLowerCase()).slice(-6);
    if (keyBuffer.endsWith('ink') || keyBuffer.endsWith('1995')) {
      keyBuffer = '';
      const on = document.body.classList.toggle('is-proof-mode');
      setPrinterState(lastPrinting, lastPage);
      if (on) unlockEgg('proof', 'Press proof mode — CMYK cartridges loaded, halftone screens visible.');
      else notify('Proof mode off. Back to two spot inks.');
    }
  });

  /* ------------------------------------------------------------------------
     Contact sheet: halftone loupe + lightbox
     ------------------------------------------------------------------------ */
  const gallery = $('proof-gallery');
  const loupeBtn = $('egg-loupe-btn');
  loupeBtn.addEventListener('click', () => {
    const on = gallery.classList.toggle('is-loupe');
    loupeBtn.setAttribute('aria-pressed', String(on));
    loupeBtn.textContent = on ? '◎ Exit loupe' : '◎ Inspect halftone dots';
  });

  const frames = Array.from(gallery.querySelectorAll('.proof-frame'));
  const lightbox = $('about-lightbox');
  const lbImg = $('lightbox-img');
  const lbCaption = $('lightbox-caption');
  const lbMeta = $('lightbox-meta');
  let lbIdx = 0;

  function openLightbox(idx) {
    lbIdx = (idx + frames.length) % frames.length;
    const frame = frames[lbIdx];
    const img = frame.querySelector('img');
    lbImg.src = img.src.replace(/w=\d+/, 'w=1400');
    lbImg.alt = img.alt;
    lbCaption.textContent = frame.querySelector('figcaption span').textContent;
    lbMeta.textContent = `${pad2(lbIdx + 1)} / ${pad2(frames.length)} · Pressroom archive`;
    lightbox.classList.add('is-open');
    lightbox.setAttribute('aria-hidden', 'false');
    $('lightbox-close').focus({ preventScroll: true });
  }

  function closeLightbox() {
    lightbox.classList.remove('is-open');
    lightbox.setAttribute('aria-hidden', 'true');
  }

  frames.forEach((frame, idx) => {
    frame.addEventListener('click', () => openLightbox(idx));
    frame.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openLightbox(idx);
      }
    });
  });

  $('lightbox-close').addEventListener('click', closeLightbox);
  $('lightbox-prev').addEventListener('click', () => openLightbox(lbIdx - 1));
  $('lightbox-next').addEventListener('click', () => openLightbox(lbIdx + 1));
  lightbox.addEventListener('click', (e) => {
    if (e.target === lightbox) closeLightbox();
  });
  document.addEventListener('keydown', (e) => {
    if (!lightbox.classList.contains('is-open')) return;
    if (e.key === 'Escape') closeLightbox();
    if (e.key === 'ArrowLeft') openLightbox(lbIdx - 1);
    if (e.key === 'ArrowRight') openLightbox(lbIdx + 1);
  });
})();
