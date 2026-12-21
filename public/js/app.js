/* ==========================================================================
   Halftoned.in — storefront logic (shared by /, /shop and /about)
   Powered by HalftonedStore (store-data.js) for live CMS / Editor updates.
   ========================================================================== */

(() => {
  'use strict';

  const store = window.HalftonedStore;
  if (!store) {
    console.error('HalftonedStore is missing. Ensure store-data.js is loaded before app.js.');
    return;
  }

  let DATA = store.load();

  const CART_STORAGE_KEY = 'halftoned_cart_v2';
  const CUSTOMER_STORAGE_KEY = 'halftoned_customer_v1';
  const MODE_STORAGE_KEY = 'halftoned_mode';
  const PAGE = document.body.dataset.page;

  const esc = store.escapeHtml;
  const formatInline = store.formatInlineText;
  const resolveImage = (image, width = 1000) => store.resolveImageUrl(image, width);

  const $ = (id) => document.getElementById(id);

  function loadCustomer() {
    try {
      const saved = JSON.parse(localStorage.getItem(CUSTOMER_STORAGE_KEY));
      return saved && typeof saved === 'object' ? saved : {};
    } catch {
      return {};
    }
  }

  function saveCustomer(customer) {
    try {
      localStorage.setItem(CUSTOMER_STORAGE_KEY, JSON.stringify(customer));
    } catch {
      /* storage unavailable */
    }
  }

  /* ------------------------------------------------------------------------
     State
     ------------------------------------------------------------------------ */
  const state = {
    mode: loadMode(),
    category: 'all',
    cart: loadCart(),
    customer: loadCustomer(),
    lastPaidOrder: null,
    checkoutBusy: false,
    checkoutError: '',
    activeProduct: null,
    selectedVariantIdx: 0,
    selectedColorIdx: 0,
    selectedTextureIdx: 0,
    quantity: 1,
    carouselIdx: 0,
    packedIdx: 0,
    cartStep: 1,
    couponCode: '',
    appliedCoupon: null,
    couponError: '',
    blogTopic: 'all',
    blogQuery: '',
  };

  /* ------------------------------------------------------------------------
     Helpers
     ------------------------------------------------------------------------ */
  const categoryHref = (key) => `/shop?category=${encodeURIComponent(key)}`;
  const blogTopicSlug = (topic) =>
    store.blogTopicSlug
      ? store.blogTopicSlug(topic)
      : String(topic || 'pressroom')
          .trim()
          .toLowerCase()
          .replace(/&/g, ' and ')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'pressroom';
  const blogTopicHref = (topic) => {
    const t = String(topic || '').trim();
    if (!t || t.toLowerCase() === 'all') return '/blogs';
    return `/blogs/${blogTopicSlug(t)}`;
  };
  const blogPostHref = (post) =>
    post && post.id ? `/blogs/${blogTopicSlug(post.topic)}/${encodeURIComponent(String(post.id))}` : '/blogs';
  function safeHref(rawUrl, fallback = '#') {
    const raw = String(rawUrl ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
    if (!raw || raw.startsWith('//')) return fallback;
    if (raw.startsWith('#')) return raw;
    if (raw.startsWith('/') && !raw.startsWith('/\\')) return raw;
    try {
      const parsed = new URL(raw, window.location.origin);
      if (['https:', 'http:', 'mailto:', 'tel:'].includes(parsed.protocol)) {
        return raw;
      }
    } catch {
      /* invalid URL */
    }
    return fallback;
  }
  const formatINR = (amount) => `₹${Number(amount || 0).toLocaleString('en-IN')}`;
  const formatRate = (amount) => (Number(amount || 0) > 0 ? formatINR(amount) : 'Rate TBA');
  function renderPriceDisplayHtml(amount, product = null, variant = null) {
    const unitPrice = Number(amount || 0);
    if (unitPrice <= 0) return '<span>Rate TBA</span>';
    const compareRaw = Number((variant && variant.compareAtPrice !== undefined ? variant.compareAtPrice : (product && product.compareAtPrice)) || 0);
    const showFlag = variant && variant.showCompareAtPrice !== undefined
      ? variant.showCompareAtPrice === true
      : Boolean(product && product.showCompareAtPrice === true);
    const showStrike = Boolean(showFlag && compareRaw > unitPrice);
    if (showStrike) {
      return `<s class="price-strike">${esc(formatINR(compareRaw))}</s><span>${esc(formatINR(unitPrice))}</span>`;
    }
    return `<span>${esc(formatINR(unitPrice))}</span>`;
  }
  const pad2 = (n) => String(n).padStart(2, '0');
  const getWhatsappNumber = () => String(DATA.settings.whatsappNumber || '').replace(/[^\d]/g, '') || '919840019950';
  const whatsappUrl = (text) => `https://wa.me/${getWhatsappNumber()}?text=${encodeURIComponent(text)}`;

  function formatWhatsappDisplay(num) {
    if (num.length === 12 && num.startsWith('91')) {
      return `+${num.slice(0, 2)} ${num.slice(2, 7)} ${num.slice(7)}`;
    }
    return `+${num}`;
  }

  function getAverageRating(reviews) {
    if (!reviews || !reviews.length) return '5.0';
    return (reviews.reduce((acc, r) => acc + Number(r.rating || 5), 0) / reviews.length).toFixed(1);
  }

  function renderStars(score) {
    const full = Math.min(5, Math.max(0, Math.round(Number(score))));
    return '★'.repeat(full) + '☆'.repeat(5 - full);
  }

  function getAllowedModes() {
    const available = Object.keys(DATA.modes || {});
    const pref = DATA.settings && DATA.settings.visibleModes;
    if (pref === 'hand-crafted' && DATA.modes['hand-crafted']) return ['hand-crafted'];
    if (pref === 'tech-crafted' && DATA.modes['tech-crafted']) return ['tech-crafted'];
    return available.length ? available : ['hand-crafted'];
  }

  function loadMode() {
    const allowed = getAllowedModes();
    try {
      const saved = localStorage.getItem(MODE_STORAGE_KEY);
      return allowed.includes(saved) ? saved : allowed[0];
    } catch {
      return allowed[0];
    }
  }

  function loadCart() {
    try {
      return JSON.parse(localStorage.getItem(CART_STORAGE_KEY)) || [];
    } catch {
      return [];
    }
  }

  function saveCart() {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(state.cart));
    } catch {
      /* storage unavailable */
    }
  }

  const productsFor = (mode, category = 'all') =>
    DATA.products.filter((p) => p.mode === mode && (category === 'all' || p.category === category));

  function mediaImg(image, { eager = false, width = 1000 } = {}) {
    const src = resolveImage(image, width);
    if (!src) {
      return '<div class="media-img media-img-empty" aria-hidden="true"></div>';
    }
    const alt = esc((image && image.alt) || '');
    return `<img class="media-img" src="${esc(src)}" alt="${alt}" loading="${eager ? 'eager' : 'lazy'}" decoding="async" draggable="false" />`;
  }

  /* ------------------------------------------------------------------------
     Shared shell (announcement, header, overlays, footer)
     ------------------------------------------------------------------------ */
  function renderAnnouncement() {
    const slot = document.querySelector('[data-shell="announcement"]');
    if (!slot) return;
    const ann = DATA.announcement || {};
    if (!ann.enabled || (!ann.text && !ann.badge)) {
      slot.innerHTML = '';
      return;
    }
    const lightClass = ann.theme === 'light' ? ' is-light' : '';
    const layoutClass = ann.layout === 'split'
      ? ' is-split'
      : ann.layout === 'boxed'
        ? ' is-boxed'
        : '';
    const badgeHtml = ann.badge ? `<span class="announcement-badge">${esc(ann.badge)}</span>` : '';
    const safeCtaHref = safeHref(ann.ctaHref, '');
    const ctaHtml = ann.ctaLabel && safeCtaHref
      ? `<a class="announcement-cta" href="${esc(safeCtaHref)}">${esc(ann.ctaLabel)}</a>`
      : '';
    slot.innerHTML = `
      <div class="announcement-bar${lightClass}${layoutClass}" role="region" aria-label="Store announcement">
        <div class="container announcement-bar-inner">
          <span class="announcement-main">${badgeHtml}<span>${esc(ann.text || '')}</span></span>
          ${ctaHtml}
        </div>
      </div>`;
  }

  function renderHeader() {
    const headerSlot = document.querySelector('[data-shell="header"]');
    if (!headerSlot) return;
    const brandName = DATA.settings.brandName || 'Halftoned.in';
    const allowedModes = getAllowedModes();
    const hc = DATA.modes['hand-crafted'] || { label: 'Hand Crafted', shortLabel: 'Hand' };
    const tc = DATA.modes['tech-crafted'] || { label: 'Tech Crafted', shortLabel: 'Tech' };
    const staleBackdrop = $('search-backdrop');
    if (staleBackdrop) staleBackdrop.classList.remove('is-visible');
    document.body.classList.remove('is-search-open');

    const modeSwitcherHtml = allowedModes.length > 1
      ? `
        <div class="mode-switcher-wrap" role="tablist" aria-label="Craft mode switcher">
          <span class="mode-switcher-thumb" aria-hidden="true"></span>
          <button type="button" class="mode-btn" role="tab" data-mode-select="hand-crafted"><span class="mode-dot" aria-hidden="true"></span><span class="mode-label-full">${esc(hc.label)}</span><span class="mode-label-short">${esc(hc.shortLabel || 'Hand')}</span></button>
          <button type="button" class="mode-btn" role="tab" data-mode-select="tech-crafted"><span class="mode-dot" aria-hidden="true"></span><span class="mode-label-full">${esc(tc.label)}</span><span class="mode-label-short">${esc(tc.shortLabel || 'Tech')}</span></button>
        </div>`
      : '<div aria-hidden="true"></div>';

    const isBlogPage = PAGE === 'blogs' || PAGE === 'blog-post';
    const headerQuery = state.blogQuery || (PAGE === 'blogs' ? new URLSearchParams(window.location.search).get('q') || '' : '');
    const actionsHtml = isBlogPage
      ? `
          <form class="blogs-header-search-form" id="blogs-header-search-form" role="search">
            <label class="blogs-search-wrap header-blog-search" aria-label="Search articles or topics">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 5 5" /></svg>
              <input type="search" class="blogs-search-input" id="blogs-search-input" placeholder="Search articles or topics…" autocomplete="off" value="${esc(headerQuery)}" />
            </label>
          </form>
          <a href="/shop" class="btn btn-primary btn-sm header-shop-btn" id="header-our-shop-btn">Our Shop →</a>`
      : `
          <button type="button" class="cart-trigger search-trigger" id="search-toggle-btn" aria-label="Search products" aria-expanded="false" aria-controls="header-search">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 5 5" /></svg>
          </button>
          <button type="button" class="cart-trigger" id="cart-open-btn" aria-label="Open shopping cart" aria-haspopup="dialog" aria-controls="cart-overlay">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" aria-hidden="true"><path d="M5 7h14l-1.2 12H6.2L5 7Z" /><path d="M9 7V5a3 3 0 0 1 6 0v2" /></svg>
            <span class="cart-label">Cart</span>
            <span class="cart-badge" id="cart-count-badge">0</span>
          </button>`;

    headerSlot.innerHTML = `
      <div class="container header-inner">
        <a href="/" class="brand-logo" aria-label="${esc(brandName)} home">
          <img src="/images/logo.svg" alt="" class="brand-logo-mark" width="52" height="22" />
          <span class="brand-logo-divider" aria-hidden="true"></span>
          <span>${esc(brandName)}</span>
        </a>
        ${modeSwitcherHtml}
        <div class="header-actions">${actionsHtml}</div>
      </div>
      ${isBlogPage ? '' : `
      <div class="header-search" id="header-search" hidden>
        <form class="header-search-form" id="header-search-form" role="search">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 5 5" /></svg>
          <input type="search" class="header-search-input" id="header-search-input" placeholder="Search calendars, journals, stickers…" aria-label="Search products" autocomplete="off" />
          <button type="button" class="header-search-close" id="header-search-close" aria-label="Close search">✕</button>
        </form>
        <div class="header-search-results" id="header-search-results" aria-live="polite"></div>
      </div>`}`;
  }

  /* ------------------------------------------------------------------------
     Header search
     ------------------------------------------------------------------------ */
  function isSearchOpen() {
    const panel = $('header-search');
    return !!panel && !panel.hidden;
  }

  let searchScrollY = 0;

  function getSearchBackdrop() {
    let backdrop = $('search-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.className = 'search-backdrop';
      backdrop.id = 'search-backdrop';
      backdrop.setAttribute('aria-hidden', 'true');
      document.body.appendChild(backdrop);
    }
    return backdrop;
  }

  function openSearch() {
    const panel = $('header-search');
    if (!panel) return;
    panel.hidden = false;
    searchScrollY = window.scrollY;
    $('search-toggle-btn').setAttribute('aria-expanded', 'true');
    const backdrop = getSearchBackdrop();
    requestAnimationFrame(() => {
      panel.classList.add('is-open');
      backdrop.classList.add('is-visible');
      document.body.classList.add('is-search-open');
    });
    $('header-search-input').focus({ preventScroll: true });
    renderSearchResults();
  }

  function closeSearch() {
    const panel = $('header-search');
    getSearchBackdrop().classList.remove('is-visible');
    document.body.classList.remove('is-search-open');
    if (!panel || panel.hidden) return;
    panel.classList.remove('is-open');
    panel.hidden = true;
    $('header-search-input').value = '';
    $('header-search-results').innerHTML = '';
    const toggle = $('search-toggle-btn');
    toggle.setAttribute('aria-expanded', 'false');
  }

  window.addEventListener('scroll', () => {
    if (isSearchOpen() && Math.abs(window.scrollY - searchScrollY) > 8) closeSearch();
  }, { passive: true });

  function suggestedSearchProducts() {
    const inMode = DATA.products.filter((p) => p.mode === state.mode);
    return [...inMode.filter((p) => p.featured), ...inMode.filter((p) => !p.featured)];
  }

  function searchProducts(query) {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    const allowed = new Set(getAllowedModes());
    return DATA.products
      .filter((p) => {
        if (!allowed.has(p.mode)) return false;
        const cat = DATA.categories[p.category];
        const mode = DATA.modes[p.mode];
        const haystack = [p.name, p.shortDesc, p.description, p.sku, cat && cat.label, mode && mode.label]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return terms.every((t) => haystack.includes(t));
      })
      .sort((a, b) => (a.mode === state.mode ? 0 : 1) - (b.mode === state.mode ? 0 : 1));
  }

  function renderSearchResults() {
    const results = $('header-search-results');
    const query = $('header-search-input').value.trim();
    const matches = (query ? searchProducts(query) : suggestedSearchProducts()).slice(0, query ? 8 : 6);
    if (!matches.length) {
      results.innerHTML = query
        ? `<p class="header-search-empty">No products match “${esc(query)}”.</p>`
        : '';
      return;
    }
    const heading = query
      ? `${matches.length} ${matches.length === 1 ? 'result' : 'results'}`
      : `Suggested · ${esc((DATA.modes[state.mode] && DATA.modes[state.mode].label) || '')}`;
    results.innerHTML = `<p class="header-search-heading">${heading}</p><ul class="header-search-list">${matches
      .map((p) => {
        const cat = DATA.categories[p.category];
        const mode = DATA.modes[p.mode];
        const img = getProductLeadImage(p);
        const pAvail = getProductAvailability(p);
        const availTag = pAvail === 'sold_out'
          ? '<span class="search-soldout-tag">Sold Out</span>'
          : (pAvail === 'launching_soon' ? '<span class="search-launching-tag">Launching Soon</span>' : '');
        return `
          <li>
            <button type="button" class="header-search-item" data-search-product-id="${esc(p.id)}">
              <span class="header-search-thumb${pAvail === 'launching_soon' ? ' is-launching' : ''}" aria-hidden="true">${mediaImg(img, { width: 160 })}</span>
              <span class="header-search-info">
                <span class="header-search-name">${esc(p.name)}</span>
                <span class="header-search-meta">${esc(mode ? mode.label : p.mode)} · ${esc(cat ? cat.label : p.category)}${availTag}</span>
              </span>
              <span class="header-search-arrow" aria-hidden="true">→</span>
            </button>
          </li>`;
      })
      .join('')}</ul>`;
  }

  function renderFooterStoryHtml() {
    const hs = DATA.homeSections || {};
    const storyImg = hs.storyImage || {};
    const hasImg = Boolean(resolveImage(storyImg, 1400));
    const tags = Array.isArray(hs.storyTags)
      ? hs.storyTags.filter((t) => String(t).trim())
      : [];
    const kicker = hs.storyKicker !== undefined ? hs.storyKicker : 'Half Tone · Stay Inked';
    const heading = hs.storyHeading || 'Ordinary stationery ends in a drawer. Half Tone invites you to ink your moments.';
    const p1 = hs.storyParagraph1 || '';
    const p2 = hs.storyParagraph2 || '';

    return `
      <div class="footer-story-wrap" id="about" aria-labelledby="story-heading">
        <div class="story-box footer-story-box${hasImg ? ' has-media' : ''}">
          <div class="story-media" id="story-media"${hasImg ? '' : ' hidden'}>${hasImg ? mediaImg(storyImg, { width: 1400 }) : ''}</div>
          <div class="story-col-left">
            ${kicker ? `<span class="section-kicker" id="story-kicker">${esc(kicker)}</span>` : '<span class="section-kicker" id="story-kicker" hidden></span>'}
            <h2 class="story-title" id="story-heading">${esc(heading)}</h2>
          </div>
          <div class="story-col-right">
            ${p1 ? `<p id="story-p1">${formatInline(p1)}</p>` : ''}
            ${p2 ? `<p id="story-p2">${formatInline(p2)}</p>` : ''}
            ${tags.length ? `<div class="story-tags" id="story-tags">${tags.map((t) => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
            <div class="story-actions">
              <a href="/about" class="btn btn-primary story-cta">About Us →</a>
            </div>
          </div>
        </div>
      </div>`;
  }

  function renderFooterBlogCardHtml() {
    const bs = DATA.blogSettings || {};
    if (bs.showFooterCard === false) return '';
    const imgObj = bs.footerCardImage || {};
    const imgSrc = resolveImage(imgObj, 480);
    const kicker = String(bs.footerCardKicker || 'Pressroom Blogs').trim();
    const title = String(bs.footerCardTitle || 'Stories on ink, paper & craft').trim();
    const desc = String(bs.footerCardDesc || 'Field notes from our Chennai pressroom — screen printing, paper GSMs, travel calendars, and daily memory keeping.').trim();
    const ctaLabel = String(bs.footerCardCtaLabel || 'Read Blogs →').trim() || 'Read Blogs →';
    const openNewTab = bs.footerCardOpenInNewTab === true;
    const extUrl = safeHref(bs.footerCardExternalUrl, '');
    const extLabel = String(bs.footerCardExternalLabel || 'External Link ↗').trim() || 'External Link ↗';

    return `
      <aside class="footer-blog-card" aria-label="Pressroom blogs">
        ${imgSrc ? `<a href="/blogs"${openNewTab ? ' target="_blank" rel="noopener noreferrer"' : ''} class="footer-blog-media">${mediaImg(imgObj, { width: 480 })}</a>` : ''}
        <div class="footer-blog-body">
          ${kicker ? `<span class="footer-blog-kicker">${esc(kicker)}</span>` : ''}
          <h3 class="footer-blog-title">${esc(title)}</h3>
          ${desc ? `<p class="footer-blog-desc">${esc(desc)}</p>` : ''}
          <div class="footer-blog-actions">
            <a href="/blogs"${openNewTab ? ' target="_blank" rel="noopener noreferrer"' : ''} class="footer-blog-cta">${esc(ctaLabel)}</a>
            ${extUrl ? `<a href="${esc(extUrl)}" target="_blank" rel="noopener noreferrer" class="footer-blog-ext">${esc(extLabel)}</a>` : ''}
          </div>
        </div>
      </aside>`;
  }

  function renderFooter() {
    const footerSlot = document.querySelector('[data-shell="footer"]');
    if (!footerSlot) return;
    const s = DATA.settings;
    const brandName = s.brandName || 'Halftoned.in';
    const allowedModes = getAllowedModes();
    const hcLabel = (DATA.modes['hand-crafted'] && DATA.modes['hand-crafted'].label) || 'Hand Crafted';
    const tcLabel = (DATA.modes['tech-crafted'] && DATA.modes['tech-crafted'].label) || 'Tech Crafted';
    const waNum = getWhatsappNumber();
    const waHref = whatsappUrl(`Hi ${brandName}, I have a question about your stationery.`);
    const isBlogPage = PAGE === 'blogs' || PAGE === 'blog-post';

    footerSlot.innerHTML = `
      <div class="container">
        <div class="footer-grid">
          <div class="footer-brand-col">
            <a href="/" class="footer-logo">
              <img src="/images/logo.svg" alt="" class="footer-logo-mark" width="60" height="26" />
              <span class="footer-logo-divider" aria-hidden="true"></span>
              <span>${esc(brandName)}</span>
            </a>
            <p class="footer-tagline">${esc(s.footerTagline || '')}</p>
            <div class="footer-socials">
              ${safeHref(s.instagramUrl, '') ? `<a href="${esc(safeHref(s.instagramUrl, ''))}" target="_blank" rel="noopener noreferrer">Instagram ↗</a>` : ''}
              <a href="${esc(waHref)}" target="_blank" rel="noopener noreferrer">WhatsApp ↗</a>
              ${safeHref(s.facebookUrl, '') ? `<a href="${esc(safeHref(s.facebookUrl, ''))}" target="_blank" rel="noopener noreferrer">Facebook ↗</a>` : ''}
            </div>
            ${isBlogPage ? '' : renderFooterBlogCardHtml()}
          </div>
          ${renderFooterStoryHtml()}
        </div>
        <div class="footer-nav-grid">
          <div class="footer-col">
            <h3 class="footer-heading">Shop</h3>
            <ul class="footer-links">
              ${Object.entries(DATA.categories).map(([key, c]) => `<li><a href="${categoryHref(key)}">${esc(c.label)}</a></li>`).join('')}
              <li><a href="/shop">All Products</a></li>
            </ul>
          </div>
          <div class="footer-col">
            <h3 class="footer-heading">Navigation</h3>
            <ul class="footer-links">
              ${allowedModes.includes('hand-crafted') ? `<li><button type="button" class="footer-link-btn" data-footer-mode="hand-crafted">${esc(hcLabel)}</button></li>` : ''}
              ${allowedModes.includes('tech-crafted') ? `<li><button type="button" class="footer-link-btn" data-footer-mode="tech-crafted">${esc(tcLabel)}</button></li>` : ''}
              <li><a href="/about">About Us</a></li>
              <li><a href="/blogs">Blogs</a></li>
              ${s.showHowItsPacked !== false ? '<li><button type="button" class="footer-link-btn" id="footer-packed-btn" data-open-packed>How It’s Packed</button></li>' : ''}
            </ul>
          </div>
          <div class="footer-col">
            <h3 class="footer-heading">Policies</h3>
            <ul class="footer-links">
              <li><button type="button" class="footer-link-btn" data-info-modal="shipping">Shipping Policy</button></li>
              <li><button type="button" class="footer-link-btn" data-info-modal="returns">Returns &amp; Refunds</button></li>
              <li><button type="button" class="footer-link-btn" data-info-modal="privacy">Privacy Policy</button></li>
              <li><button type="button" class="footer-link-btn" data-info-modal="terms">Terms of Service</button></li>
            </ul>
          </div>
          <div class="footer-col">
            <h3 class="footer-heading">Contact</h3>
            <ul class="footer-links">
              ${s.addressLine1 ? `<li>${esc(s.addressLine1)}</li>` : ''}
              ${s.addressLine2 ? `<li>${esc(s.addressLine2)}</li>` : ''}
              <li><a id="footer-whatsapp-link" href="${esc(waHref)}" target="_blank" rel="noopener noreferrer">WhatsApp: ${esc(formatWhatsappDisplay(waNum))} ↗</a></li>
              ${s.email ? `<li><a href="mailto:${esc(s.email)}">${esc(s.email)}</a></li>` : ''}
            </ul>
          </div>
        </div>
        <div class="footer-bottom">
          <span>${esc(s.copyrightText || '')}</span>
          <span>${esc(s.footerCredit || '')}</span>
        </div>
      </div>`;
  }

  const OVERLAYS_HTML = `
    <div class="modal-backdrop" id="product-modal" role="dialog" aria-modal="true" aria-labelledby="modal-product-title" aria-hidden="true">
      <div class="modal-shell">
        <div class="modal-topbar">
          <div class="modal-topbar-meta"><span id="modal-mode-label"></span><span>·</span><span id="modal-sku-label"></span></div>
          <button type="button" class="icon-close-btn" id="modal-close-btn" aria-label="Close product details"><span aria-hidden="true">&times;</span></button>
        </div>
        <div class="modal-scroll-body" id="modal-scroll-body">
          <div class="modal-product-top">
            <div class="carousel-wrap">
              <div class="carousel-viewport" id="carousel-viewport">
                <div class="carousel-track" id="carousel-track"></div>
                <button type="button" class="carousel-nav carousel-prev" id="carousel-prev" aria-label="Previous image"><span aria-hidden="true">&#8592;</span></button>
                <button type="button" class="carousel-nav carousel-next" id="carousel-next" aria-label="Next image"><span aria-hidden="true">&#8594;</span></button>
                <div class="carousel-footer">
                  <div class="carousel-dots" id="carousel-dots" role="tablist" aria-label="Product images"></div>
                  <div class="carousel-counter" id="carousel-counter"></div>
                </div>
              </div>
            </div>
            <div class="modal-details-col">
              <section class="detail-section detail-head">
                <div class="detail-head-badges">
                  <button type="button" class="rating-pill" id="jump-to-reviews-btn">
                    <span id="modal-rating-stars"></span><span id="modal-rating-score"></span><span id="modal-review-count"></span><span aria-hidden="true">↓</span>
                  </button>
                  <span class="modal-soldout-tag" id="modal-soldout-tag" hidden>Sold Out</span>
                </div>
                <h2 class="modal-product-title" id="modal-product-title"></h2>
                <div class="modal-price-row"><span class="modal-price" id="modal-product-price"></span><span class="modal-tax-note">Incl. of all taxes</span></div>
              </section>
              <section class="detail-section" id="modal-about-section">
                <h3 class="detail-label">About this piece</h3>
                <p class="modal-description" id="modal-product-desc"></p>
                <div class="modal-bulk-callout" id="modal-bulk-callout" hidden></div>
              </section>
              <section class="detail-section" id="modal-specs-section">
                <h3 class="detail-label">Specifications</h3>
                <dl class="spec-table" id="modal-specs-list"></dl>
              </section>
              <section class="detail-section" id="modal-variant-section" hidden>
                <div class="detail-label-row"><h3 class="detail-label" id="modal-variant-heading">Option</h3><span class="detail-selected" id="selected-variant-label"></span></div>
                <div class="option-row" id="variant-options" role="radiogroup" aria-label="Select option"></div>
              </section>
              <section class="detail-section" id="modal-color-section">
                <div class="detail-label-row"><h3 class="detail-label">Colour</h3><span class="detail-selected" id="selected-color-label"></span></div>
                <div class="option-row" id="color-options" role="radiogroup" aria-label="Select colour"></div>
              </section>
              <section class="detail-section" id="modal-texture-section">
                <div class="detail-label-row"><h3 class="detail-label">Texture / Paper</h3><span class="detail-selected" id="selected-texture-label"></span></div>
                <div class="option-row" id="texture-options" role="radiogroup" aria-label="Select paper texture"></div>
              </section>
              <section class="detail-section" id="modal-purchase-section">
                <div class="detail-label-row modal-qty-label"><h3 class="detail-label">Quantity</h3></div>
                <div class="purchase-row">
                  <div class="qty-stepper" aria-label="Quantity">
                    <button type="button" class="qty-btn" id="qty-decrease" aria-label="Decrease quantity">−</button>
                    <span class="qty-value" id="qty-value">1</span>
                    <button type="button" class="qty-btn" id="qty-increase" aria-label="Increase quantity">+</button>
                  </div>
                  <button type="button" class="btn btn-primary add-to-cart-btn" id="modal-add-to-cart"><span>Add to Cart</span><span id="modal-add-price"></span></button>
                </div>
                <div class="modal-bulk-bar" id="modal-bulk-bar" hidden>
                  <span id="modal-bulk-hint" style="font-size:12px;color:var(--ink-muted)"></span>
                  <div class="modal-bulk-tiers" id="modal-bulk-tiers"></div>
                </div>
              </section>
            </div>
          </div>
          <section class="modal-reviews-section" id="modal-reviews-section" aria-labelledby="reviews-heading">
            <div class="reviews-header">
              <div><span class="section-kicker">Customer impressions</span><h3 class="reviews-title" id="reviews-heading">Ratings &amp; Reviews</h3></div>
              <div class="reviews-summary-box">
                <div class="reviews-big-score" id="reviews-avg-big"></div>
                <div><div class="reviews-stars" id="reviews-stars-big"></div><div class="reviews-total-label" id="reviews-total-label"></div></div>
              </div>
            </div>
            <div class="reviews-list" id="reviews-list"></div>
          </section>
          <section class="modal-suggested-section" id="modal-suggested-section" aria-labelledby="modal-suggested-heading" hidden>
            <div class="suggested-header">
              <div><span class="section-kicker">Complete the pairing</span><h3 class="reviews-title" id="modal-suggested-heading">You May Also Like</h3></div>
              <span class="suggested-count-label" id="modal-suggested-count"></span>
            </div>
            <div class="suggested-grid" id="modal-suggested-grid"></div>
          </section>
        </div>
      </div>
    </div>

    <div class="cart-backdrop" id="cart-overlay" role="dialog" aria-modal="true" aria-labelledby="cart-heading" aria-hidden="true">
      <div class="cart-panel">
        <div class="cart-header">
          <div><span class="section-kicker" id="cart-step-kicker">Your order</span><h2 class="cart-title" id="cart-heading">Cart (<span id="cart-header-count">0</span>)</h2></div>
          <button type="button" class="icon-close-btn" id="cart-close-btn" aria-label="Close cart"><span aria-hidden="true">&times;</span></button>
        </div>
        <nav class="cart-stepper" id="cart-stepper" aria-label="Checkout steps" hidden>
          <button type="button" class="cart-step-btn" data-cart-step="1">
            <span class="cart-step-num">1</span>
            <span class="cart-step-label">Cart</span>
          </button>
          <span class="cart-step-line" aria-hidden="true"></span>
          <button type="button" class="cart-step-btn" data-cart-step="2">
            <span class="cart-step-num">2</span>
            <span class="cart-step-label">Details</span>
          </button>
          <span class="cart-step-line" aria-hidden="true"></span>
          <button type="button" class="cart-step-btn" data-cart-step="3">
            <span class="cart-step-num">3</span>
            <span class="cart-step-label">Bill &amp; Pay</span>
          </button>
        </nav>
        <div class="cart-body" id="cart-body"></div>
        <div class="cart-footer" id="cart-footer">
          <div class="cart-summary-rows" id="cart-footer-summary">
            <div class="cart-summary-row" id="cart-subtotal-row"><span>Subtotal</span><span id="cart-subtotal">₹0</span></div>
            <div class="cart-summary-row cart-summary-total" id="cart-total-row"><span>Total</span><span id="cart-total">₹0</span></div>
          </div>
          <div class="cart-error" id="cart-checkout-error" style="margin:0 0 10px" hidden></div>
          <div class="cart-footer-actions">
            <button type="button" class="btn btn-secondary" id="cart-back-btn" hidden>← Back</button>
            <button type="button" class="btn btn-primary cart-primary-cta" id="cart-next-btn" hidden>Continue →</button>
            <button type="button" class="btn btn-primary cart-primary-cta" id="cart-proceed-btn" hidden><span>Pay with Razorpay</span><span aria-hidden="true">→</span></button>
          </div>
          <p class="cart-checkout-note" id="cart-checkout-note"></p>
        </div>
      </div>
    </div>

    <div class="modal-backdrop" id="info-modal" role="dialog" aria-modal="true" aria-labelledby="info-modal-title" aria-hidden="true">
      <div class="info-modal-shell">
        <div class="modal-topbar">
          <span class="modal-topbar-meta" id="info-modal-kicker"></span>
          <button type="button" class="icon-close-btn" id="info-modal-close" aria-label="Close dialog"><span aria-hidden="true">&times;</span></button>
        </div>
        <div class="info-modal-body">
          <h2 class="info-modal-title" id="info-modal-title"></h2>
          <div class="info-modal-content" id="info-modal-content"></div>
        </div>
      </div>
    </div>

    <div class="modal-backdrop" id="packed-modal" role="dialog" aria-modal="true" aria-labelledby="packed-modal-title" aria-hidden="true">
      <div class="info-modal-shell packed-modal-shell">
        <div class="modal-topbar">
          <span class="modal-topbar-meta" id="packed-modal-kicker">Studio Packaging</span>
          <button type="button" class="icon-close-btn" id="packed-modal-close" aria-label="Close How It's Packed"><span aria-hidden="true">&times;</span></button>
        </div>
        <div class="info-modal-body">
          <h2 class="info-modal-title" id="packed-modal-title">How It’s Packed</h2>
          <p class="packed-modal-desc" id="packed-modal-desc"></p>
          <div class="packed-carousel-viewport" id="packed-carousel-viewport">
            <div class="packed-carousel-track" id="packed-carousel-track"></div>
            <button type="button" class="carousel-nav carousel-prev" id="packed-carousel-prev" aria-label="Previous packing step"><span aria-hidden="true">&#8592;</span></button>
            <button type="button" class="carousel-nav carousel-next" id="packed-carousel-next" aria-label="Next packing step"><span aria-hidden="true">&#8594;</span></button>
            <div class="carousel-footer">
              <div class="carousel-dots" id="packed-carousel-dots" role="tablist" aria-label="Packing steps"></div>
              <div class="carousel-counter" id="packed-carousel-counter"></div>
            </div>
          </div>
          <p class="packed-slide-caption" id="packed-slide-caption"></p>
        </div>
      </div>
    </div>

    <div class="toast" id="toast" role="status" aria-live="polite" aria-hidden="true"></div>`;

  function renderMaintenance() {
    const s = DATA.settings || {};
    const enabled = Boolean(s.maintenanceMode);
    document.body.classList.toggle('is-maintenance', enabled);

    let screen = $('maintenance-screen');
    if (!enabled) {
      if (screen) screen.hidden = true;
      return;
    }

    if (!screen) {
      screen = document.createElement('section');
      screen.id = 'maintenance-screen';
      screen.className = 'maintenance-screen';
      screen.setAttribute('aria-label', 'Site under maintenance');
      document.body.appendChild(screen);
    }

    const brandName = s.brandName || 'Halftoned.in';
    const waHref = whatsappUrl(`Hi ${brandName}, reaching out while the site is under maintenance.`);
    document.title = `${s.maintenanceTitle || "We'll be back soon"} — ${brandName}`;

    screen.hidden = false;
    screen.innerHTML = `
      <div class="maintenance-card">
        <div class="maintenance-brand">
          <img src="/images/logo.svg" alt="" class="maintenance-brand-mark" width="52" height="22" />
          <span class="brand-logo-divider" aria-hidden="true"></span>
          <span class="maintenance-brand-name">${esc(brandName)}</span>
        </div>
        <span class="meta-pill">${esc(s.maintenanceKicker || 'Site Under Maintenance')}</span>
        <h1 class="maintenance-title">${esc(s.maintenanceTitle || "We'll be back soon")}</h1>
        <p class="maintenance-message">${esc(s.maintenanceMessage || 'We are currently under maintenance and will be back shortly.')}</p>
        ${s.maintenanceEta ? `<p class="maintenance-eta">${esc(s.maintenanceEta)}</p>` : ''}
        <div class="maintenance-actions">
          <a href="${esc(waHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">Message on WhatsApp ↗</a>
          ${s.email ? `<a href="mailto:${esc(s.email)}" class="btn btn-secondary">${esc(s.email)}</a>` : ''}
        </div>
      </div>`;
  }

  renderAnnouncement();
  renderHeader();
  const overlaysSlot = document.querySelector('[data-shell="overlays"]');
  if (overlaysSlot) overlaysSlot.innerHTML = OVERLAYS_HTML;
  renderFooter();

  const els = {
    body: document.body,
    productGrid: $('product-grid'),

    cartOverlay: $('cart-overlay'),
    cartCloseBtn: $('cart-close-btn'),
    cartStepper: $('cart-stepper'),
    cartStepKicker: $('cart-step-kicker'),
    cartBody: $('cart-body'),
    cartFooter: $('cart-footer'),
    cartSubtotalRow: $('cart-subtotal-row'),
    cartSubtotal: $('cart-subtotal'),
    cartTotalRow: $('cart-total-row'),
    cartTotal: $('cart-total'),
    cartBackBtn: $('cart-back-btn'),
    cartNextBtn: $('cart-next-btn'),
    cartProceedBtn: $('cart-proceed-btn'),

    modalBackdrop: $('product-modal'),
    modalCloseBtn: $('modal-close-btn'),
    modalScrollBody: $('modal-scroll-body'),
    carouselViewport: $('carousel-viewport'),
    carouselTrack: $('carousel-track'),
    carouselDots: $('carousel-dots'),
    carouselCounter: $('carousel-counter'),
    aboutSection: $('modal-about-section'),
    specsSection: $('modal-specs-section'),
    variantSection: $('modal-variant-section'),
    variantHeading: $('modal-variant-heading'),
    variantOptions: $('variant-options'),
    colorSection: $('modal-color-section'),
    colorOptions: $('color-options'),
    textureSection: $('modal-texture-section'),
    textureOptions: $('texture-options'),
    qtyValue: $('qty-value'),
    modalAddPrice: $('modal-add-price'),
    modalReviewsSection: $('modal-reviews-section'),
    modalSuggestedSection: $('modal-suggested-section'),
    modalSuggestedHeading: $('modal-suggested-heading'),
    modalSuggestedCount: $('modal-suggested-count'),
    modalSuggestedGrid: $('modal-suggested-grid'),

    infoModal: $('info-modal'),
    infoModalClose: $('info-modal-close'),
    infoModalContent: $('info-modal-content'),
    packedModal: $('packed-modal'),
    packedModalClose: $('packed-modal-close'),
    packedViewport: $('packed-carousel-viewport'),
    packedTrack: $('packed-carousel-track'),
    packedDots: $('packed-carousel-dots'),
    packedCounter: $('packed-carousel-counter'),
    toast: $('toast'),
  };

  let toastTimer = null;
  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.add('is-visible');
    els.toast.setAttribute('aria-hidden', 'false');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.remove('is-visible');
      els.toast.setAttribute('aria-hidden', 'true');
    }, 2400);
  }

  /* ------------------------------------------------------------------------
     Product cards & stacking
     ------------------------------------------------------------------------ */
  function getSelectionAvailability(product, variant = null) {
    return store.getAvailabilityStatus(product, variant, getProductVariants(product));
  }

  function getProductAvailability(product) {
    return store.getAvailabilityStatus(product, null, getProductVariants(product));
  }

  function isVariantSelectionSoldOut(product, variant = null) {
    return getSelectionAvailability(product, variant) === 'sold_out';
  }

  function isProductCompletelySoldOut(product) {
    return getProductAvailability(product) === 'sold_out';
  }

  function resolveVariantDetails(product, variant = null) {
    if (!product) {
      return {
        name: '',
        sku: '',
        badge: '',
        price: 0,
        compareAtPrice: 0,
        showCompareAtPrice: false,
        offerTag: '',
        showOfferTag: false,
        soldOut: false,
        launchingSoon: false,
        shortDesc: '',
        description: '',
        specs: [],
        images: [],
        thumbnailImage: null,
        colors: [],
        textures: [],
        bulkDiscount: null,
      };
    }
    const baseImages = Array.isArray(product.images) ? product.images : [];
    const baseSpecs = Array.isArray(product.specs) ? product.specs : [];
    const baseColors = Array.isArray(product.colors) ? product.colors : [];
    const baseTextures = Array.isArray(product.textures) ? product.textures : [];

    if (!variant) {
      const prodCustomThumb = product.useCustomThumbnail === true && resolveImage(product.thumbnailImage, 1200)
        ? product.thumbnailImage
        : null;
      return {
        name: String(product.name || ''),
        sku: String(product.sku || ''),
        badge: String(product.badge || ''),
        price: Number(product.price || 0),
        compareAtPrice: Number(product.compareAtPrice || 0),
        showCompareAtPrice: product.showCompareAtPrice === true,
        offerTag: String(product.offerTag || '').trim(),
        showOfferTag: product.showOfferTag === true,
        soldOut: product.soldOut === true,
        launchingSoon: product.soldOut !== true && product.launchingSoon === true,
        shortDesc: String(product.shortDesc || ''),
        description: String(product.description || product.shortDesc || ''),
        specs: baseSpecs,
        images: baseImages,
        thumbnailImage: prodCustomThumb || baseImages[0] || { id: '', alt: product.name || '' },
        colors: baseColors,
        textures: baseTextures,
        bulkDiscount: product.bulkDiscount && typeof product.bulkDiscount === 'object' ? product.bulkDiscount : null,
      };
    }

    const varGallery = Array.isArray(variant.images)
      ? variant.images.filter((im) => im && resolveImage(im, 1200))
      : [];
    let resolvedImages;
    if (varGallery.length) {
      resolvedImages = varGallery;
    } else if (variant.image && resolveImage(variant.image, 1200)) {
      const varSrc = resolveImage(variant.image, 1200);
      const varSlide = {
        id: variant.image.id,
        alt: variant.image.alt || `${variant.name || product.name} — ${variant.label}`,
        caption: variant.image.caption || variant.label,
      };
      resolvedImages = [varSlide, ...baseImages.filter((im) => resolveImage(im, 1200) !== varSrc)];
    } else {
      resolvedImages = baseImages;
    }

    const varCustomThumb = variant.useCustomThumbnail === true && resolveImage(variant.thumbnailImage, 1200)
      ? variant.thumbnailImage
      : null;
    const prodFallbackThumb = !varCustomThumb
      && product.useCustomThumbnail === true
      && resolveImage(product.thumbnailImage, 1200)
      && !varGallery.length
      && !(variant.image && resolveImage(variant.image, 1200))
      ? product.thumbnailImage
      : null;

    return {
      name: String(variant.name || '').trim() || String(product.name || ''),
      sku: String(variant.sku !== undefined && String(variant.sku).trim() ? variant.sku : (product.sku || '')),
      badge: String(variant.badge !== undefined && String(variant.badge).trim() ? variant.badge : (product.badge || '')),
      price: Number(variant.price !== undefined ? variant.price : (product.price || 0)),
      compareAtPrice: Number(variant.compareAtPrice !== undefined ? variant.compareAtPrice : (product.compareAtPrice || 0)),
      showCompareAtPrice: variant.showCompareAtPrice !== undefined ? variant.showCompareAtPrice === true : product.showCompareAtPrice === true,
      offerTag: String(variant.offerTag !== undefined ? variant.offerTag : (product.offerTag || '')).trim(),
      showOfferTag: variant.showOfferTag !== undefined ? variant.showOfferTag === true : product.showOfferTag === true,
      soldOut: getSelectionAvailability(product, variant) === 'sold_out',
      launchingSoon: getSelectionAvailability(product, variant) === 'launching_soon',
      shortDesc: variant.shortDesc !== undefined && String(variant.shortDesc).trim() !== ''
        ? String(variant.shortDesc)
        : String(product.shortDesc || ''),
      description: variant.description !== undefined && String(variant.description).trim() !== ''
        ? String(variant.description)
        : String(product.description || product.shortDesc || ''),
      specs: Array.isArray(variant.specs) ? variant.specs : baseSpecs,
      images: resolvedImages,
      thumbnailImage: varCustomThumb || prodFallbackThumb || resolvedImages[0] || { id: '', alt: variant.name || product.name || '' },
      colors: Array.isArray(variant.colors) ? variant.colors : baseColors,
      textures: Array.isArray(variant.textures) ? variant.textures : baseTextures,
      bulkDiscount: (variant.bulkDiscount && typeof variant.bulkDiscount === 'object')
        ? variant.bulkDiscount
        : (product.bulkDiscount && typeof product.bulkDiscount === 'object' ? product.bulkDiscount : null),
    };
  }

  function getProductLeadImage(product, variant = null) {
    const variants = getProductVariants(product);
    const chosenVar = variant || (variants.length ? variants[getDefaultVariantIdx(variants)] : null);
    const details = resolveVariantDetails(product, chosenVar);
    return details.thumbnailImage || (details.images && details.images[0]) || { id: '', alt: product?.name || '' };
  }

  function productCardHTML(product, index, animate) {
    const variants = getProductVariants(product);
    const defVar = variants.length ? variants[getDefaultVariantIdx(variants)] : null;
    const details = resolveVariantDetails(product, defVar);
    const displayPrice = Number(details.price || 0);
    const colors = Array.isArray(details.colors) ? details.colors : [];
    const swatches = colors
      .map((c) => `<span class="card-swatch-dot" style="background: linear-gradient(135deg, ${esc(c.primary)} 50%, ${esc(c.accent)} 50%);" title="${esc(c.name)}"></span>`)
      .join('');
    const cat = DATA.categories[product.category];
    const catLabel = cat ? cat.label : product.category;
    const leadImg = getProductLeadImage(product, defVar);
    const rateLabel = formatRate(displayPrice);
    const priceHtml = renderPriceDisplayHtml(displayPrice, product, defVar);
    const avail = getProductAvailability(product);
    const soldOut = avail === 'sold_out';
    const launchingSoon = avail === 'launching_soon';
    const offerTagText = avail === 'available' && details.showOfferTag === true ? String(details.offerTag || '').trim() : '';
    const statusSuffix = soldOut ? ', Sold Out' : (launchingSoon ? ', Launching Soon' : '');

    return `
      <div class="stack-item" style="--i:${index}">
        <article class="product-card${animate ? ' is-entering' : ''}${soldOut ? ' is-soldout' : ''}${launchingSoon ? ' is-launching' : ''}" style="--card-index:${index}" tabindex="0" role="button" data-product-id="${esc(product.id)}" aria-label="View ${esc(product.name)}, ${esc(rateLabel)}${statusSuffix}">
          <div class="product-card-media">
            ${mediaImg(leadImg, { eager: index < 2 })}
            <span class="product-card-tag">${esc(catLabel)}</span>
            <span class="product-card-rating">★ ${getAverageRating(product.reviews)}</span>
            ${offerTagText ? `<span class="product-card-offer">${esc(offerTagText)}</span>` : ''}
          </div>
          <div class="product-card-body">
            ${soldOut ? '<span class="product-card-soldout">Sold Out</span>' : (launchingSoon ? '<span class="product-card-launching">Launching Soon</span>' : '')}
            <div class="product-card-top">
              <h3 class="product-card-name">${esc(product.name)}</h3>
              <span class="product-card-price">${priceHtml}</span>
            </div>
            <p class="product-card-desc">${esc(details.shortDesc)}</p>
            <div class="product-card-footer">
              <div class="card-swatches" aria-label="Available colours">${swatches}</div>
              <span class="card-cta-label">View →</span>
            </div>
          </div>
        </article>
      </div>`;
  }

  function renderGrid(products, animate) {
    els.productGrid.innerHTML = products.map((p, i) => productCardHTML(p, i, animate)).join('');
    updateStack();
  }

  let stackRaf = 0;
  function updateStack() {
    stackRaf = 0;
    if (!els.productGrid) return;
    const items = els.productGrid.querySelectorAll('.stack-item');
    items.forEach((item, i) => {
      const next = items[i + 1];
      let progress = 0;
      if (next) {
        const rect = item.getBoundingClientRect();
        const nextTop = next.getBoundingClientRect().top;
        progress = Math.min(1, Math.max(0, (rect.bottom - nextTop) / (rect.height || 1)));
      }
      item.style.setProperty('--stack-p', progress.toFixed(3));
    });
  }

  const requestStackUpdate = () => {
    if (!stackRaf) stackRaf = requestAnimationFrame(updateStack);
  };
  window.addEventListener('scroll', requestStackUpdate, { passive: true });
  window.addEventListener('resize', requestStackUpdate);

  /* ------------------------------------------------------------------------
     Mode switching
     ------------------------------------------------------------------------ */
  function setMode(mode, { animate = true } = {}) {
    const allowed = getAllowedModes();
    const targetMode = allowed.includes(mode) ? mode : allowed[0];
    if (!DATA.modes[targetMode]) return;
    const changed = state.mode !== targetMode;
    state.mode = targetMode;
    els.body.dataset.mode = targetMode;
    try {
      localStorage.setItem(MODE_STORAGE_KEY, targetMode);
    } catch {
      /* storage unavailable */
    }

    document.querySelectorAll('[data-mode-select]').forEach((btn) => {
      const active = btn.dataset.modeSelect === targetMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    const shouldAnimate = animate && changed;
    if (PAGE === 'home') renderHome(shouldAnimate);
    if (PAGE === 'shop') renderShop(shouldAnimate);
    if (PAGE === 'blogs') renderBlogsPage();
    if (PAGE === 'blog-post') renderBlogPostPage();
    if (PAGE === 'about') renderAboutBlogs();
  }

  /* ------------------------------------------------------------------------
     Home page
     ------------------------------------------------------------------------ */
  function applyMeta() {
    const s = DATA.settings;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (PAGE === 'home') {
      if (s.homeTitle) document.title = s.homeTitle;
      if (metaDesc && s.homeMetaDesc) metaDesc.setAttribute('content', s.homeMetaDesc);
    } else if (PAGE === 'shop') {
      if (metaDesc && s.shopMetaDesc) metaDesc.setAttribute('content', s.shopMetaDesc);
    }
  }

  /* ------------------------------------------------------------------------
     Hero banner slider (multiple banners per mode, auto-rotating)
     ------------------------------------------------------------------------ */
  const hero = { idx: 0, mode: null, timer: 0, paused: false };

  const heroSlides = () => {
    const cfg = DATA.modes[state.mode] || {};
    return Array.isArray(cfg.slides) && cfg.slides.length ? cfg.slides : [{}];
  };

  function heroIntervalMs() {
    const secs = Number(DATA.settings.heroIntervalSeconds);
    return Math.max(2, Number.isFinite(secs) && secs > 0 ? secs : 6) * 1000;
  }

  function stopHeroTimer() {
    clearTimeout(hero.timer);
    hero.timer = 0;
  }

  function scheduleHeroTimer() {
    stopHeroTimer();
    const nav = $('hero-slider-nav');
    const autoplay = DATA.settings.heroAutoplay !== false && heroSlides().length > 1;
    if (nav) {
      nav.style.setProperty('--hero-interval', `${heroIntervalMs()}ms`);
      nav.classList.toggle('is-autoplay', autoplay && !hero.paused && !document.hidden);
    }
    if (!autoplay || hero.paused || document.hidden) return;
    hero.timer = setTimeout(() => goToHeroSlide(hero.idx + 1, 1), heroIntervalMs());
  }

  function renderHeroSlide(direction) {
    const slides = heroSlides();
    hero.idx = ((hero.idx % slides.length) + slides.length) % slides.length;
    const slide = slides[hero.idx] || {};

    const heroBanner = document.querySelector('.hero-banner');
    if (heroBanner) heroBanner.dataset.layout = slide.layout || 'split-classic';

    $('hero-edition-tag').textContent = slide.editionTag || '';
    $('hero-edition-tag').hidden = !slide.editionTag;
    $('hero-title').textContent = slide.title || '';
    $('hero-desc').textContent = slide.desc || '';

    const primaryCta = $('hero-primary-cta');
    const secondaryCta = $('hero-secondary-cta');
    if (primaryCta) {
      primaryCta.textContent = slide.primaryCtaLabel || 'Explore Collection';
      primaryCta.setAttribute('href', safeHref(slide.primaryCtaHref, '#suggested'));
      primaryCta.hidden = slide.primaryCtaLabel === '';
    }
    if (secondaryCta) {
      secondaryCta.textContent = slide.secondaryCtaLabel || 'Browse Categories';
      secondaryCta.setAttribute('href', safeHref(slide.secondaryCtaHref, '#categories'));
      secondaryCta.hidden = slide.secondaryCtaLabel === '';
    }

    const heroImg = slide.hero || { id: '', alt: '' };
    $('hero-visual').innerHTML = mediaImg(heroImg, { eager: true, width: 1200 });

    if (direction) {
      const heroGrid = document.querySelector('.hero-grid');
      heroGrid.classList.remove('slide-from-right', 'slide-from-left');
      void heroGrid.offsetWidth;
      heroGrid.classList.add(direction > 0 ? 'slide-from-right' : 'slide-from-left');
    }

    const nav = $('hero-slider-nav');
    if (nav) {
      nav.hidden = slides.length < 2;
      $('hero-dots').innerHTML = slides
        .map((s, i) => `<button type="button" class="hero-dot${i === hero.idx ? ' is-active' : ''}" data-hero-slide="${i}" aria-label="Show banner ${i + 1}${s.title ? `: ${esc(s.title)}` : ''}"${i === hero.idx ? ' aria-current="true"' : ''}><span class="hero-dot-fill"></span></button>`)
        .join('');
      $('hero-counter').textContent = `${pad2(hero.idx + 1)} / ${pad2(slides.length)}`;
    }
    scheduleHeroTimer();
  }

  function goToHeroSlide(idx, direction) {
    hero.idx = idx;
    renderHeroSlide(direction);
  }

  if (PAGE === 'home') {
    $('hero-slider-nav').addEventListener('click', (e) => {
      const dot = e.target.closest('[data-hero-slide]');
      if (dot) {
        const next = Number(dot.dataset.heroSlide);
        if (next !== hero.idx) goToHeroSlide(next, next > hero.idx ? 1 : -1);
        return;
      }
      if (e.target.closest('#hero-prev')) goToHeroSlide(hero.idx - 1, -1);
      if (e.target.closest('#hero-next')) goToHeroSlide(hero.idx + 1, 1);
    });

    const heroSection = document.querySelector('.hero-section');
    const setPaused = (paused) => {
      if (hero.paused === paused) return;
      hero.paused = paused;
      scheduleHeroTimer();
    };
    const keyboardFocusInside = () => {
      const active = document.activeElement;
      return heroSection.contains(active) && active.matches(':focus-visible');
    };
    heroSection.addEventListener('mouseenter', () => setPaused(true));
    heroSection.addEventListener('mouseleave', () => setPaused(keyboardFocusInside()));
    heroSection.addEventListener('focusin', () => setPaused(heroSection.matches(':hover') || keyboardFocusInside()));
    heroSection.addEventListener('focusout', (e) => {
      if (!heroSection.contains(e.relatedTarget)) setPaused(heroSection.matches(':hover'));
    });
    document.addEventListener('visibilitychange', scheduleHeroTimer);

    // Swipe between banners on touch devices
    let touchX = null;
    const heroBannerEl = document.querySelector('.hero-banner');
    heroBannerEl.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
    heroBannerEl.addEventListener('touchend', (e) => {
      if (touchX === null || heroSlides().length < 2) return;
      const dx = e.changedTouches[0].clientX - touchX;
      touchX = null;
      if (Math.abs(dx) > 50) goToHeroSlide(hero.idx + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
    }, { passive: true });
  }

  let homeReviewIdx = 0;
  let homeReviewTotal = 0;
  let homeReviewTimer = 0;
  let homeReviewPaused = false;

  function applyHomeReviewDeckPositions() {
    const grid = $('home-reviews-grid');
    if (!grid) return;
    const cards = [...grid.querySelectorAll('.review-notif-card[data-review-idx]')];
    const total = cards.length;
    homeReviewTotal = total;
    if (!total) return;

    const active = ((homeReviewIdx % total) + total) % total;
    homeReviewIdx = active;
    const prevIdx = (active - 1 + total) % total;
    const nextIdx = (active + 1) % total;

    cards.forEach((card, i) => {
      let slot = 'idle';
      if (i === active) slot = 'center';
      else if (total === 2) slot = 'right';
      else if (total >= 3 && i === prevIdx) slot = 'left';
      else if (total >= 3 && i === nextIdx) slot = 'right';
      card.dataset.slot = slot;
      card.setAttribute('aria-hidden', slot === 'idle' ? 'true' : 'false');
      card.tabIndex = slot === 'idle' ? -1 : 0;
    });

    const prevBtn = $('home-reviews-prev');
    const nextBtn = $('home-reviews-next');
    if (prevBtn) prevBtn.hidden = total < 2;
    if (nextBtn) nextBtn.hidden = total < 2;
  }

  function stopHomeReviewTimer() {
    if (homeReviewTimer) {
      clearInterval(homeReviewTimer);
      homeReviewTimer = 0;
    }
  }

  function startHomeReviewTimer() {
    stopHomeReviewTimer();
    if (PAGE !== 'home' || homeReviewTotal < 2) return;
    homeReviewTimer = setInterval(() => {
      if (homeReviewPaused || document.hidden || els.body.classList.contains('no-scroll')) return;
      if ($('home-reviews')?.hidden) return;
      homeReviewIdx = (homeReviewIdx + 1) % homeReviewTotal;
      applyHomeReviewDeckPositions();
    }, 3000);
  }

  function stepHomeReview(delta) {
    if (homeReviewTotal < 2) return;
    homeReviewIdx = (homeReviewIdx + delta + homeReviewTotal) % homeReviewTotal;
    applyHomeReviewDeckPositions();
    startHomeReviewTimer();
  }

  function syncExplainerChatConfig() {
    const chatEl = $('explainer-chat');
    if (!chatEl) return;
    const packedEnabled = DATA.settings.showHowItsPacked !== false;
    const pg = DATA.packedGuide || {};
    chatEl.dataset.packedEnabled = String(packedEnabled);
    chatEl.dataset.packedKicker = String(pg.kicker || "How it's packed").trim() || "How it's packed";
    chatEl.dataset.packedTitle = 'Want to see how every order is packed?';
    chatEl.dataset.packedCaption = 'Rigid boards, sleeves & studio dispatch boxes.';
    if (!packedEnabled) {
      document.dispatchEvent(new CustomEvent('halftoned:reset-chat-topic'));
    } else {
      document.dispatchEvent(new CustomEvent('halftoned:sync-chat-topic'));
    }
  }

  function renderHome(animate) {
    applyMeta();
    const cfg = DATA.modes[state.mode] || {};
    const hs = DATA.homeSections || {};

    if (hero.mode !== state.mode) {
      hero.mode = state.mode;
      hero.idx = 0;
    }
    renderHeroSlide(animate ? (state.mode === 'tech-crafted' ? 1 : -1) : 0);

    // Suggested: prefer explicitly featured products or lead product per category
    const modeProducts = productsFor(state.mode);
    const pickedIds = new Set();
    const suggested = [];
    Object.keys(DATA.categories).forEach((key) => {
      const catProducts = productsFor(state.mode, key);
      const pick = catProducts.find((p) => p.featured) || catProducts[0];
      if (pick && !pickedIds.has(pick.id)) {
        pickedIds.add(pick.id);
        suggested.push(pick);
      }
    });
    modeProducts.forEach((p) => {
      if (p.featured && !pickedIds.has(p.id)) {
        pickedIds.add(p.id);
        suggested.push(p);
      }
    });

    $('suggested-kicker').textContent = `Hand-picked · ${cfg.label}`;
    if ($('suggested-heading')) $('suggested-heading').textContent = hs.suggestedHeading || 'Suggested for you';
    if ($('suggested-view-all')) $('suggested-view-all').textContent = hs.suggestedLinkLabel || 'View all →';

    renderGrid(suggested, animate);

    const total = modeProducts.length;
    $('view-more-btn').textContent = `View all ${total} ${total === 1 ? 'product' : 'products'} →`;

    if ($('categories-kicker')) $('categories-kicker').textContent = hs.categoriesKicker || 'Shop by category';
    if ($('categories-heading')) $('categories-heading').textContent = hs.categoriesHeading || 'Categories';

    const catEntries = Object.entries(DATA.categories);
    const catGrid = $('category-grid');
    if (catGrid) {
      const catCols = catEntries.length === 6
        ? 3
        : Math.max(1, Math.min(5, catEntries.length));
      catGrid.style.setProperty('--cat-cols', String(catCols));
      catGrid.dataset.catCount = String(catEntries.length);
      catGrid.innerHTML = catEntries
        .map(([key, c], index) => {
          const count = productsFor(state.mode, key).length;
          return `
            <a class="category-tile${animate ? ' is-entering' : ''}" style="--card-index:${index}" href="${categoryHref(key)}">
              <div class="category-tile-media">${mediaImg(c.image || {}, { width: 700 })}</div>
              <div class="category-tile-body">
                <div>
                  <h3 class="category-tile-name">${esc(c.label)}</h3>
                  <span class="category-tile-count">${pad2(count)} ${count === 1 ? 'piece' : 'pieces'}</span>
                </div>
                <span class="category-tile-arrow" aria-hidden="true">→</span>
              </div>
            </a>`;
        })
        .join('');
    }

    // Explainer floating button & How It's Packed dialogue switcher
    const explainerFab = $('explainer-fab-wrap');
    if (explainerFab) {
      explainerFab.hidden = DATA.settings.showExplainer === false;
    }
    syncExplainerChatConfig();

    // Selected homepage reviews (3-card stacked carousel deck)
    const homeReviewsSection = $('home-reviews');
    const homeReviewsGrid = $('home-reviews-grid');
    if (homeReviewsSection && homeReviewsGrid) {
      const selectedReviews = [];
      DATA.products.forEach((p) => {
        (p.reviews || []).forEach((r) => {
          if (r.featuredOnHome) {
            selectedReviews.push({ product: p, review: r });
          }
        });
      });

      const showReviews = hs.showHomeReviews !== false && selectedReviews.length > 0;
      homeReviewsSection.hidden = !showReviews;
      if (showReviews) {
        if ($('home-reviews-kicker')) $('home-reviews-kicker').textContent = hs.homeReviewsKicker || 'Customer impressions';
        if ($('home-reviews-heading')) $('home-reviews-heading').textContent = hs.homeReviewsHeading || 'Notes from desks across India';
        if ($('home-reviews-count')) {
          $('home-reviews-count').textContent = `${pad2(selectedReviews.length)} ${selectedReviews.length === 1 ? 'review' : 'reviews'}`;
        }
        homeReviewsGrid.innerHTML = selectedReviews
          .map(({ product, review }, rIdx) => `
            <article class="review-notif-card" tabindex="0" role="button" data-review-idx="${rIdx}" data-review-product-id="${esc(product.id)}" aria-label="Read review by ${esc(review.author)} on ${esc(product.name)}">
              <div class="review-notif-head">
                <span class="review-notif-app">
                  <span class="review-notif-dot" aria-hidden="true"></span>
                  <span class="review-notif-product">${esc(product.name)}</span>
                </span>
                <span class="review-notif-time">${esc(review.date || '')}</span>
              </div>
              <div class="review-notif-bubble">
                <div class="review-notif-bubble-top">
                  <span class="review-notif-author">${esc(review.author || '')}</span>
                  <span class="review-notif-stars" aria-label="${esc(review.rating)} out of 5 stars">${renderStars(review.rating)}</span>
                </div>
                <p class="review-notif-quote">“${esc(review.text || '')}”</p>
              </div>
            </article>`)
          .join('');
        homeReviewIdx = 0;
        applyHomeReviewDeckPositions();
        startHomeReviewTimer();
      } else {
        stopHomeReviewTimer();
      }
    }

    // Bulk corporate & party order banner
    const bulkSection = $('bulk-orders');
    if (bulkSection) {
      bulkSection.hidden = hs.bulkEnabled === false;
      if ($('bulk-kicker')) $('bulk-kicker').textContent = hs.bulkKicker || 'Corporate · Weddings · Events';
      if ($('bulk-heading')) $('bulk-heading').textContent = hs.bulkHeading || 'Looking for a bulk corporate or party order?';
      if ($('bulk-desc')) $('bulk-desc').textContent = hs.bulkDesc || '';
      if ($('bulk-quote-btn')) $('bulk-quote-btn').textContent = `${hs.bulkQuoteLabel || 'Request Quote'} →`;
      if ($('bulk-contact-btn')) $('bulk-contact-btn').textContent = hs.bulkContactLabel || 'Contact Us';
    }

    if ($('story-tags')) $('story-tags').hidden = !(hs.storyTags || []).some((t) => String(t).trim());
  }

  /* ------------------------------------------------------------------------
     Shop page
     ------------------------------------------------------------------------ */
  function readCategoryFromUrl() {
    const key = new URLSearchParams(window.location.search).get('category');
    return DATA.categories[key] ? key : 'all';
  }

  function renderShop(animate) {
    applyMeta();
    if (state.category !== 'all' && !DATA.categories[state.category]) {
      state.category = 'all';
    }
    const { category } = state;
    const cat = DATA.categories[category];
    const products = productsFor(state.mode, category);
    const brandName = DATA.settings.brandName || 'Halftoned.in';

    document.title = `${cat ? cat.label : 'All Products'} — ${brandName}`;
    $('shop-kicker').textContent = `${DATA.modes[state.mode].label} edition`;
    $('shop-title').textContent = cat ? cat.label : 'All Products';
    $('shop-desc').textContent = cat ? cat.desc : 'Every calendar, daily journal, and sticker edition crafted to help you leave your mark.';
    $('shop-count').textContent = `${pad2(products.length)} ${products.length === 1 ? 'object' : 'objects'}`;
    $('breadcrumb-sep').hidden = !cat;
    $('breadcrumb-current').textContent = cat ? cat.label : '';

    const tabs = [['all', 'All'], ...Object.entries(DATA.categories).map(([k, c]) => [k, c.label])];
    $('category-tabs').innerHTML = tabs
      .map(([key, label]) => {
        const count = productsFor(state.mode, key).length;
        const href = key === 'all' ? '/shop' : categoryHref(key);
        const active = key === category;
        return `<a href="${href}" class="category-tab${active ? ' is-active' : ''}" data-category="${esc(key)}"${active ? ' aria-current="page"' : ''}>${esc(label)}<span>${count}</span></a>`;
      })
      .join('');

    $('shop-empty').hidden = products.length > 0;
    renderGrid(products, animate);
  }

  if (PAGE === 'shop') {
    state.category = readCategoryFromUrl();

    $('category-tabs').addEventListener('click', (e) => {
      const tab = e.target.closest('[data-category]');
      if (!tab) return;
      e.preventDefault();
      if (tab.dataset.category === state.category) return;
      state.category = tab.dataset.category;
      history.pushState({ category: state.category }, '', tab.getAttribute('href'));
      renderShop(true);
    });

    window.addEventListener('popstate', () => {
      state.category = readCategoryFromUrl();
      renderShop(true);
    });
  }

  /* ------------------------------------------------------------------------
     Blogs index, Topic pages, About page showcase & Standalone Article pages
     ------------------------------------------------------------------------ */
  function getPublishedBlogs() {
    return (Array.isArray(DATA.blogs) ? DATA.blogs : []).filter(
      (b) => b && b.published !== false && String(b.title || '').trim(),
    );
  }

  function getBlogTopics(posts) {
    const seen = new Map();
    posts.forEach((b) => {
      const t = String(b.topic || '').trim();
      if (!t) return;
      seen.set(t, (seen.get(t) || 0) + 1);
    });
    return [...seen.entries()];
  }

  function formatBlogBodyHtml(rawText) {
    const blocks = String(rawText || '').replace(/\r\n/g, '\n').split(/\n{2,}/);
    const out = [];
    const emitBlock = (lines) => {
      if (!lines.length) return;
      if (lines.every((l) => l.startsWith('> '))) {
        const quote = lines.map((line) => line.replace(/^>\s?/, '')).join(' ');
        out.push(`<blockquote>${formatInline(quote)}</blockquote>`);
        return;
      }
      if (lines.every((l) => /^[-*]\s+/.test(l))) {
        out.push(`<ul>${lines.map((l) => `<li>${formatInline(l.replace(/^[-*]\s+/, ''))}</li>`).join('')}</ul>`);
        return;
      }
      out.push(`<p>${lines.map((l) => formatInline(l)).join('<br />')}</p>`);
    };

    for (const rawBlock of blocks) {
      const lines = rawBlock
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      if (!lines.length) continue;

      let buffer = [];
      for (const line of lines) {
        if (line.startsWith('## ')) {
          emitBlock(buffer);
          buffer = [];
          out.push(`<h3>${formatInline(line.slice(3).trim())}</h3>`);
        } else if (line.startsWith('# ')) {
          emitBlock(buffer);
          buffer = [];
          out.push(`<h3>${formatInline(line.slice(2).trim())}</h3>`);
        } else {
          buffer.push(line);
        }
      }
      emitBlock(buffer);
    }
    return out.join('');
  }

  function blogCardHtml(post, { compact = false } = {}) {
    const topic = String(post.topic || 'Pressroom').trim();
    const postUrl = blogPostHref(post);
    const topicUrl = blogTopicHref(topic);
    const cover = post.coverImage || {};
    const coverSrc = resolveImage(cover, 900);
    const tags = Array.isArray(post.tags) ? post.tags.filter((t) => String(t).trim()).slice(0, compact ? 2 : 3) : [];
    const extUrl = safeHref(post.externalUrl, '');
    const metaParts = [post.author, post.publishedAt, post.readTime].filter((v) => String(v || '').trim());

    return `
      <article class="blog-card${post.topDiscussion ? ' is-top-discussion' : ''}" data-blog-card-id="${esc(post.id)}">
        <a href="${esc(postUrl)}" class="blog-card-media-link" aria-label="Read ${esc(post.title)}">
          <div class="blog-card-media">
            ${coverSrc ? mediaImg(cover, { width: 900 }) : '<div class="media-img media-img-empty" aria-hidden="true"></div>'}
            <span class="blog-card-topic-tag">${esc(topic)}</span>
            ${post.topDiscussion ? '<span class="blog-card-featured-tag">Top Discussion</span>' : (post.featured ? '<span class="blog-card-featured-tag">Featured</span>' : '')}
          </div>
        </a>
        <div class="blog-card-body">
          <div class="blog-card-top-row">
            <a href="${esc(topicUrl)}" class="blog-topic-chip" data-blog-topic-filter="${esc(topic)}">${esc(topic)}</a>
            ${post.readTime ? `<span class="blog-card-readtime">${esc(post.readTime)}</span>` : ''}
          </div>
          <h3 class="blog-card-title">
            <a href="${esc(postUrl)}">${esc(post.title)}</a>
          </h3>
          ${post.excerpt ? `<p class="blog-card-excerpt">${esc(post.excerpt)}</p>` : ''}
          ${tags.length ? `<div class="blog-card-tags">${tags.map((t) => `<span>#${esc(t)}</span>`).join('')}</div>` : ''}
          <div class="blog-card-footer">
            <span class="blog-card-meta">${esc(metaParts.slice(0, 2).join(' · ') || 'Halftoned Pressroom')}</span>
            <div class="blog-card-actions">
              ${extUrl ? `<a href="${esc(extUrl)}" target="_blank" rel="noopener noreferrer" class="blog-ext-link" aria-label="External link for ${esc(post.title)}">Link ↗</a>` : ''}
              <a href="${esc(postUrl)}" class="blog-read-btn">Read Blog →</a>
            </div>
          </div>
        </div>
      </article>`;
  }

  function renderAboutBlogs() {
    const section = $('about-blogs');
    const grid = $('about-blogs-grid');
    if (!section || !grid) return;
    const bs = DATA.blogSettings || {};
    const posts = getPublishedBlogs();
    const show = bs.showOnAbout !== false && posts.length > 0;
    section.hidden = !show;
    if (!show) {
      grid.innerHTML = '';
      return;
    }
    if ($('about-blogs-kicker')) $('about-blogs-kicker').textContent = bs.aboutKicker || 'From the Pressroom';
    if ($('about-blogs-heading')) $('about-blogs-heading').textContent = bs.aboutHeading || 'Pressroom Blogs & Notes';
    if ($('about-blogs-desc')) {
      $('about-blogs-desc').textContent = bs.aboutDesc || 'Stories on hand screen printing, tactile paper weights, and keeping everyday memories alive.';
    }
    const ordered = [
      ...posts.filter((p) => p.featured || p.topDiscussion),
      ...posts.filter((p) => !p.featured && !p.topDiscussion),
    ].slice(0, 3);
    grid.innerHTML = ordered.map((post) => blogCardHtml(post, { compact: true })).join('');
  }

  function readBlogTopicFromUrl() {
    const posts = getPublishedBlogs();
    const topics = getBlogTopics(posts).map(([name]) => name);
    const params = new URLSearchParams(window.location.search);
    const qParam = params.get('q');
    if (qParam !== null) {
      state.blogQuery = qParam;
      if ($('blogs-search-input')) $('blogs-search-input').value = qParam;
    }
    const pathMatch = window.location.pathname.match(/^\/blogs\/([^/]+)\/?$/);
    if (pathMatch) {
      const candidateSlug = decodeURIComponent(pathMatch[1]);
      const matched = topics.find((t) => blogTopicSlug(t) === blogTopicSlug(candidateSlug));
      state.blogTopic = matched || candidateSlug;
      return;
    }
    const topicParam = params.get('topic') || 'all';
    if (topicParam === 'all') {
      state.blogTopic = 'all';
      return;
    }
    const matched = topics.find((t) => t === topicParam || blogTopicSlug(t) === blogTopicSlug(topicParam));
    state.blogTopic = matched || 'all';
  }

  function renderBlogsPage() {
    if (PAGE !== 'blogs') return;
    const bs = DATA.blogSettings || {};
    const brandName = DATA.settings.brandName || 'Halftoned.in';
    const posts = getPublishedBlogs();
    const topics = getBlogTopics(posts);
    const hasTopicMatch = state.blogTopic === 'all' || topics.some(([name]) => name === state.blogTopic);
    const displayTopic = hasTopicMatch ? state.blogTopic : state.blogTopic.replace(/-/g, ' ');

    const pageTitle = bs.pageTitle || 'Half Tone Blogs';
    document.title = `${state.blogTopic !== 'all' ? `${displayTopic} · ` : ''}${pageTitle} — ${brandName}`;
    if ($('blogs-kicker')) $('blogs-kicker').textContent = bs.pageKicker || 'Pressroom Journal · Notes & Craft';
    if ($('blogs-title')) $('blogs-title').textContent = state.blogTopic !== 'all' ? displayTopic : pageTitle;
    if ($('blogs-desc')) {
      $('blogs-desc').textContent = bs.pageDesc || 'Stories from our Chennai pressroom — screen printing, tactile paper weights, and community discussions.';
    }
    if ($('blogs-breadcrumb-sep')) $('blogs-breadcrumb-sep').hidden = state.blogTopic === 'all';
    if ($('blogs-breadcrumb-current')) $('blogs-breadcrumb-current').textContent = state.blogTopic === 'all' ? '' : displayTopic;

    const tabsEl = $('blogs-topic-tabs');
    if (tabsEl) {
      const tabRows = [['all', 'All Topics', posts.length], ...topics.map(([name, count]) => [name, name, count])];
      tabsEl.innerHTML = tabRows
        .map(([key, label, count]) => {
          const active = key === state.blogTopic;
          const href = blogTopicHref(key);
          return `<a href="${esc(href)}" class="category-tab${active ? ' is-active' : ''}" data-blog-topic="${esc(key)}"${active ? ' aria-current="page"' : ''}>${esc(label)}<span>${count}</span></a>`;
        })
        .join('');
    }

    const topSection = $('blogs-top-discussion-section');
    const topCard = $('top-discussion-card');
    if (topSection && topCard) {
      const linkedPost = (bs.topDiscussionPostId && posts.find((b) => b.id === bs.topDiscussionPostId))
        || posts.find((b) => b.topDiscussion)
        || posts[0]
        || null;
      const topTitle = bs.topDiscussionTitle || (linkedPost && linkedPost.title) || '';
      const showTop = bs.showTopDiscussion !== false && Boolean(topTitle);
      topSection.hidden = !showTop;
      if (showTop) {
        const points = Array.isArray(bs.topDiscussionPoints)
          ? bs.topDiscussionPoints.filter((pt) => String(pt).trim())
          : [];
        const topTopic = bs.topDiscussionTopic || (linkedPost && linkedPost.topic) || 'Discussion';
        const topTopicUrl = blogTopicHref(topTopic);
        const ctaHref = safeHref(bs.topDiscussionCtaHref, '') || whatsappUrl(`Hi ${brandName}, joining the Top Discussion: "${topTitle}"`);
        const ctaLabel = bs.topDiscussionCtaLabel || 'Join Discussion on WhatsApp ↗';
        const topMeta = [bs.topDiscussionAuthor, bs.topDiscussionDate].filter((v) => String(v || '').trim()).join(' · ');

        topCard.innerHTML = `
          <div class="top-discussion-head">
            <span class="meta-pill">${esc(bs.topDiscussionKicker || 'Top Discussion · Open Thread')}</span>
            <a href="${esc(topTopicUrl)}" class="blog-topic-chip is-dark" data-blog-topic-filter="${esc(topTopic)}">${esc(topTopic)}</a>
            ${topMeta ? `<span class="top-discussion-meta">${esc(topMeta)}</span>` : ''}
          </div>
          <div class="top-discussion-grid">
            <div>
              <h2 class="top-discussion-title" id="top-discussion-title">${esc(topTitle)}</h2>
              ${bs.topDiscussionSummary ? `<p class="top-discussion-summary">${esc(bs.topDiscussionSummary)}</p>` : ''}
              <div class="top-discussion-actions">
                ${linkedPost ? `<a href="${esc(blogPostHref(linkedPost))}" class="btn btn-primary">Read Featured Essay →</a>` : ''}
                <a href="${esc(ctaHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary">${esc(ctaLabel)}</a>
              </div>
            </div>
            ${points.length ? `
              <div class="top-discussion-points">
                <p class="top-discussion-points-label">Discussion prompts</p>
                <ol>${points.map((pt) => `<li>${esc(pt)}</li>`).join('')}</ol>
              </div>` : ''}
          </div>`;
      } else {
        topCard.innerHTML = '';
      }
    }

    const q = state.blogQuery.trim().toLowerCase();
    const filtered = posts.filter((b) => {
      if (state.blogTopic !== 'all' && blogTopicSlug(b.topic) !== blogTopicSlug(state.blogTopic)) return false;
      if (!q) return true;
      const hay = [b.title, b.topic, b.excerpt, b.author, ...(Array.isArray(b.tags) ? b.tags : [])]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });

    if ($('blogs-count')) {
      $('blogs-count').textContent = `${pad2(filtered.length)} ${filtered.length === 1 ? 'article' : 'articles'}`;
    }
    const gridEl = $('blogs-grid');
    const emptyEl = $('blogs-empty');
    if (emptyEl) emptyEl.hidden = filtered.length > 0;
    if (gridEl) {
      gridEl.innerHTML = filtered.map((post) => blogCardHtml(post)).join('');
    }
  }

  function renderBlogPostPage() {
    if (PAGE !== 'blog-post') return;
    const brandName = DATA.settings.brandName || 'Halftoned.in';
    const isEditorPreview = window.parent !== window;
    const allBlogs = (Array.isArray(DATA.blogs) ? DATA.blogs : []).filter((b) => b && String(b.title || '').trim());
    const published = getPublishedBlogs();
    const pool = isEditorPreview ? allBlogs : published;

    const twoSeg = window.location.pathname.match(/^\/blogs\/[^/]+\/([^/]+)\/?$/);
    const oneSeg = window.location.pathname.match(/^\/blogs\/([^/]+)\/?$/);
    const slug = decodeURIComponent((twoSeg && twoSeg[1]) || (oneSeg && oneSeg[1]) || '').trim();
    const idxInPublished = published.findIndex((b) => b.id === slug);
    const post = (idxInPublished !== -1 ? published[idxInPublished] : pool.find((b) => b.id === slug)) || null;

    const notFoundEl = $('blog-post-not-found');
    const headerEl = $('blog-post-header');
    const coverEl = $('blog-post-cover');
    const bodySectionEl = $('blog-post-body-section');
    const moreSectionEl = $('blog-post-more');

    if (!post) {
      document.title = `Article Not Found — ${brandName}`;
      if ($('blog-post-crumb-topic-sep')) $('blog-post-crumb-topic-sep').hidden = true;
      if ($('blog-post-crumb-topic')) $('blog-post-crumb-topic').hidden = true;
      if ($('blog-post-crumb-title')) $('blog-post-crumb-title').textContent = 'Not Found';
      if (notFoundEl) notFoundEl.hidden = false;
      if (headerEl) headerEl.hidden = true;
      if (coverEl) coverEl.hidden = true;
      if (bodySectionEl) bodySectionEl.hidden = true;
      if (moreSectionEl) moreSectionEl.hidden = true;
      return;
    }

    if (notFoundEl) notFoundEl.hidden = true;
    if (headerEl) headerEl.hidden = false;
    if (bodySectionEl) bodySectionEl.hidden = false;

    const topic = String(post.topic || 'Pressroom').trim();
    const topicUrl = blogTopicHref(topic);

    document.title = `${post.title} — ${brandName}`;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc && post.excerpt) metaDesc.setAttribute('content', post.excerpt);

    if ($('blog-post-crumb-topic-sep')) $('blog-post-crumb-topic-sep').hidden = false;
    if ($('blog-post-crumb-topic')) {
      $('blog-post-crumb-topic').hidden = false;
      $('blog-post-crumb-topic').textContent = topic;
      $('blog-post-crumb-topic').setAttribute('href', topicUrl);
    }
    if ($('blog-post-crumb-title')) $('blog-post-crumb-title').textContent = post.title;

    const badgesEl = $('blog-post-badges');
    if (badgesEl) {
      badgesEl.innerHTML = `
        <a href="${esc(topicUrl)}" class="meta-pill">${esc(topic)}</a>
        ${post.topDiscussion ? '<span class="meta-pill meta-pill-outline">Top Discussion</span>' : ''}
        ${post.featured ? '<span class="meta-pill meta-pill-outline">Featured</span>' : ''}
        ${post.published === false ? '<span class="meta-pill meta-pill-outline">Draft Preview</span>' : ''}`;
    }

    if ($('blog-post-title')) $('blog-post-title').textContent = post.title;
    const excerptEl = $('blog-post-excerpt');
    if (excerptEl) {
      excerptEl.hidden = !String(post.excerpt || '').trim();
      excerptEl.textContent = post.excerpt || '';
    }

    const extUrl = safeHref(post.externalUrl, '');
    const bylineEl = $('blog-post-byline');
    if (bylineEl) {
      const bits = [
        post.author ? `<strong>${esc(post.author)}</strong>` : '',
        post.authorRole ? esc(post.authorRole) : '',
        post.publishedAt ? esc(post.publishedAt) : '',
        post.readTime ? esc(post.readTime) : '',
      ].filter(Boolean);
      bylineEl.innerHTML = `
        <div class="blog-post-byline-text">${bits.join(' · ') || esc(brandName)}</div>
        ${extUrl ? `<div class="blog-post-byline-actions"><a href="${esc(extUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">External Link ↗</a></div>` : ''}`;
    }

    if (coverEl) {
      const cover = post.coverImage || {};
      const src = resolveImage(cover, 1200);
      coverEl.hidden = !src;
      coverEl.innerHTML = src
        ? `${mediaImg(cover, { eager: true, width: 1200 })}${cover.caption ? `<figcaption>${esc(cover.caption)}</figcaption>` : ''}`
        : '';
    }

    const contentEl = $('blog-post-content');
    if (contentEl) {
      const bodyHtml = formatBlogBodyHtml(post.content || post.excerpt || '');
      contentEl.innerHTML = bodyHtml || `<p>${esc(post.excerpt || '')}</p>`;
    }

    const tagsEl = $('blog-post-tags');
    if (tagsEl) {
      const tags = Array.isArray(post.tags) ? post.tags.filter((t) => String(t).trim()) : [];
      tagsEl.hidden = !tags.length;
      tagsEl.innerHTML = tags.map((t) => `<span>#${esc(t)}</span>`).join('');
    }

    const extBoxEl = $('blog-post-external-box');
    if (extBoxEl) {
      extBoxEl.hidden = !extUrl;
      extBoxEl.innerHTML = extUrl
        ? `
          <div>
            <span class="detail-label">External Feature / Thread</span>
            <p>Read the companion post or discussion published outside ${esc(brandName)}.</p>
          </div>
          <a href="${esc(extUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">Open External Link ↗</a>`
        : '';
    }

    const navList = idxInPublished !== -1 ? published : pool;
    const navIdx = navList.findIndex((b) => b.id === post.id);
    const prevPost = navList.length > 1 ? navList[(navIdx - 1 + navList.length) % navList.length] : null;
    const nextPost = navList.length > 1 ? navList[(navIdx + 1) % navList.length] : null;
    const prevEl = $('blog-post-prev');
    const nextEl = $('blog-post-next');
    if (prevEl) {
      prevEl.hidden = !prevPost;
      if (prevPost) {
        prevEl.setAttribute('href', blogPostHref(prevPost));
        prevEl.title = prevPost.title;
      }
    }
    if (nextEl) {
      nextEl.hidden = !nextPost;
      if (nextPost) {
        nextEl.setAttribute('href', blogPostHref(nextPost));
        nextEl.title = nextPost.title;
      }
    }

    const infoCardEl = $('blog-post-info-card');
    if (infoCardEl) {
      infoCardEl.innerHTML = `
        <h2 class="detail-label">In This Article</h2>
        <dl class="blog-post-info-dl">
          <div><dt>Topic</dt><dd><a href="${esc(topicUrl)}">${esc(topic)}</a></dd></div>
          ${post.author ? `<div><dt>Author</dt><dd>${esc(post.author)}</dd></div>` : ''}
          ${post.publishedAt ? `<div><dt>Published</dt><dd>${esc(post.publishedAt)}</dd></div>` : ''}
          ${post.readTime ? `<div><dt>Read Time</dt><dd>${esc(post.readTime)}</dd></div>` : ''}
        </dl>
        <div class="blog-post-aside-actions">
          <a href="${esc(topicUrl)}" class="btn btn-secondary btn-sm">More in ${esc(topic)} →</a>
        </div>`;
    }

    const relSection = $('blog-post-related');
    const relGrid = $('blog-post-related-grid');
    if (relSection && relGrid) {
      const relIds = Array.isArray(post.relatedProductIds) ? post.relatedProductIds : [];
      const byId = new Map(DATA.products.filter((p) => p && p.id).map((p) => [p.id, p]));
      const relProducts = relIds.map((id) => byId.get(id)).filter(Boolean);
      relSection.hidden = !relProducts.length;
      relGrid.innerHTML = relProducts
        .map((sp) => {
          const variants = getProductVariants(sp);
          const defVar = variants.length ? variants[getDefaultVariantIdx(variants)] : null;
          const details = resolveVariantDetails(sp, defVar);
          const img = getProductLeadImage(sp, defVar);
          const imgSrc = resolveImage(img, 400);
          return `
            <button type="button" class="suggested-card" data-product-id="${esc(sp.id)}">
              <div class="suggested-card-media">
                ${imgSrc ? `<img src="${esc(imgSrc)}" alt="${esc(sp.name)}" loading="lazy" />` : '<div class="media-img media-img-empty" style="width:100%;height:100%"></div>'}
              </div>
              <div class="suggested-card-body">
                <span class="suggested-card-meta">${esc((DATA.categories[sp.category] && DATA.categories[sp.category].label) || sp.category)}</span>
                <h3 class="suggested-card-title">${esc(sp.name)}</h3>
                <div class="suggested-card-foot">
                  <span class="suggested-card-price">${renderPriceDisplayHtml(Number(details.price || 0), sp, defVar)}</span>
                  <span class="suggested-card-cta">View →</span>
                </div>
              </div>
            </button>`;
        })
        .join('');
    }

    const topicsCard = $('blog-post-topics-card');
    const topicsList = $('blog-post-topics-list');
    if (topicsCard && topicsList) {
      const topicRows = getBlogTopics(published);
      topicsCard.hidden = !topicRows.length;
      topicsList.innerHTML = topicRows
        .map(([name, count]) => {
          const active = blogTopicSlug(name) === blogTopicSlug(topic);
          return `<a href="${esc(blogTopicHref(name))}" class="blog-post-topic-row${active ? ' is-active' : ''}"><span>${esc(name)}</span><strong>${count}</strong></a>`;
        })
        .join('');
    }

    if (moreSectionEl && $('blog-post-more-grid')) {
      const others = published.filter((b) => b.id !== post.id);
      const sameTopic = others.filter((b) => blogTopicSlug(b.topic) === blogTopicSlug(topic));
      const diffTopic = others.filter((b) => blogTopicSlug(b.topic) !== blogTopicSlug(topic));
      const picks = [...sameTopic, ...diffTopic].slice(0, 3);
      moreSectionEl.hidden = !picks.length;
      $('blog-post-more-grid').innerHTML = picks.map((p) => blogCardHtml(p, { compact: true })).join('');
    }
  }

  if (PAGE === 'blogs') {
    readBlogTopicFromUrl();
    const searchInput = $('blogs-search-input');
    if (searchInput && state.blogQuery) {
      searchInput.value = state.blogQuery;
    }
    const tabsEl = $('blogs-topic-tabs');
    if (tabsEl) {
      tabsEl.addEventListener('click', (e) => {
        const tab = e.target.closest('[data-blog-topic]');
        if (!tab) return;
        e.preventDefault();
        const nextTopic = tab.dataset.blogTopic || 'all';
        if (nextTopic === state.blogTopic) return;
        state.blogTopic = nextTopic;
        history.pushState({ blogTopic: state.blogTopic }, '', tab.getAttribute('href'));
        renderBlogsPage();
      });
    }
    const resetBtn = $('blogs-reset-filters');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        state.blogTopic = 'all';
        state.blogQuery = '';
        if ($('blogs-search-input')) $('blogs-search-input').value = '';
        history.pushState({ blogTopic: 'all' }, '', '/blogs');
        renderBlogsPage();
      });
    }
    window.addEventListener('popstate', () => {
      readBlogTopicFromUrl();
      if ($('blogs-search-input')) $('blogs-search-input').value = state.blogQuery || '';
      renderBlogsPage();
    });
  }

  /* ------------------------------------------------------------------------
     Product modal
     ------------------------------------------------------------------------ */
  function syncModalBodyHeight() {
    if (!els.modalScrollBody) return;
    const h = els.modalScrollBody.clientHeight;
    if (h > 0) {
      els.modalScrollBody.style.setProperty('--modal-body-h', `${h}px`);
    }
  }

  window.addEventListener('resize', () => {
    if (state.activeProduct) syncModalBodyHeight();
  });

  function getProductVariants(product) {
    if (!product || product.productType === 'standalone') return [];
    return (Array.isArray(product.variants) ? product.variants : [])
      .filter((v) => v && String(v.label || '').trim());
  }

  function getDefaultVariantIdx(variants) {
    if (!variants.length) return 0;
    const idx = variants.findIndex((v) => v.isDefault === true);
    return idx === -1 ? 0 : idx;
  }

  function getDefaultProductPrice(product) {
    const variants = getProductVariants(product);
    if (variants.length) return Number(variants[getDefaultVariantIdx(variants)].price || 0);
    return Number(product?.price || 0);
  }

  function getActiveProductVariant(product = state.activeProduct) {
    const variants = getProductVariants(product);
    if (!variants.length) return null;
    return variants[state.selectedVariantIdx] || variants[getDefaultVariantIdx(variants)] || variants[0];
  }

  function getActiveUnitPrice(product = state.activeProduct) {
    const v = getActiveProductVariant(product);
    return Number(v ? v.price : product?.price || 0);
  }

  function renderModalVariantContent() {
    const product = state.activeProduct;
    if (!product) return;
    const activeVar = getActiveProductVariant(product);
    const details = resolveVariantDetails(product, activeVar);
    const modeLabel = (DATA.modes[product.mode] && DATA.modes[product.mode].label) || product.mode;
    const catLabel = (DATA.categories[product.category] && DATA.categories[product.category].label) || product.category;

    if ($('modal-mode-label')) {
      $('modal-mode-label').textContent = `${modeLabel} · ${catLabel}${details.badge ? ` · ${details.badge}` : ''}`;
    }
    if ($('modal-sku-label')) $('modal-sku-label').textContent = details.sku;
    if ($('modal-product-title')) $('modal-product-title').textContent = details.name;

    const aboutText = String(details.description || details.shortDesc || '').trim();
    const bdPreview = getBulkDiscountInfo(product, details.price, 1, activeVar);
    if (els.aboutSection) els.aboutSection.hidden = !aboutText && !bdPreview.enabled;
    if ($('modal-product-desc')) $('modal-product-desc').textContent = aboutText;

    const validSpecs = (Array.isArray(details.specs) ? details.specs : [])
      .filter((pair) => Array.isArray(pair) && (String(pair[0] || '').trim() || String(pair[1] || '').trim()));
    if (els.specsSection) els.specsSection.hidden = !validSpecs.length;
    if ($('modal-specs-list')) {
      $('modal-specs-list').innerHTML = validSpecs
        .map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`)
        .join('');
    }

    renderModalVariants();
    renderCarousel();
    updateModalPurchaseUI();
  }

  function openProductModal(productId) {
    const product = DATA.products.find((p) => p.id === productId);
    if (!product) return;

    const variants = getProductVariants(product);
    Object.assign(state, {
      activeProduct: product,
      selectedVariantIdx: getDefaultVariantIdx(variants),
      selectedColorIdx: 0,
      selectedTextureIdx: 0,
      quantity: 1,
      carouselIdx: 0,
    });

    const reviews = Array.isArray(product.reviews) ? product.reviews : [];
    const avg = getAverageRating(reviews);
    $('modal-rating-stars').textContent = renderStars(avg);
    $('modal-rating-score').textContent = avg;
    $('modal-review-count').textContent = `(${reviews.length} ${reviews.length === 1 ? 'review' : 'reviews'})`;
    $('reviews-avg-big').textContent = avg;
    $('reviews-stars-big').textContent = renderStars(avg);
    $('reviews-total-label').textContent = reviews.length
      ? `Based on ${reviews.length} ${reviews.length === 1 ? 'review' : 'reviews'}`
      : 'No customer reviews yet';
    $('reviews-list').innerHTML = reviews.length
      ? reviews
        .map((r) => {
          const revPhotos = (Array.isArray(r.images) ? r.images : []).filter((im) => resolveImage(im, 400));
          const photosHtml = revPhotos.length
            ? `<div class="review-photos">${revPhotos.map((im, iIdx) => {
              const fullSrc = resolveImage(im, 1200);
              const thumbSrc = resolveImage(im, 320);
              const cap = `${r.author || 'Customer'} · ${product.name}`;
              return `<button type="button" class="review-photo-thumb" data-review-photo="${esc(fullSrc)}" data-review-caption="${esc(cap)}" aria-label="View review photo ${iIdx + 1} by ${esc(r.author || 'Customer')}"><img src="${esc(thumbSrc)}" alt="${esc((im && im.alt) || cap)}" loading="lazy" decoding="async" /></button>`;
            }).join('')}</div>`
            : '';
          return `
          <article class="review-card">
            <div class="review-card-head">
              <div><div class="review-author">${esc(r.author)}</div><div class="review-meta">${esc(r.location)} · ${esc(r.date)}</div></div>
              <div class="review-stars" aria-label="${esc(r.rating)} out of 5 stars">${renderStars(r.rating)}</div>
            </div>
            <p class="review-text">${esc(r.text)}</p>
            ${photosHtml}
            ${r.variant ? `<div class="review-variant-tag">${esc(r.variant)}</div>` : ''}
          </article>`;
        })
        .join('')
      : '<p class="modal-description">Be the first to share your impression of this piece.</p>';

    renderModalVariantContent();
    renderModalSuggestedProducts(product);

    els.modalScrollBody.scrollTop = 0;
    els.modalBackdrop.classList.add('is-open');
    els.modalBackdrop.setAttribute('aria-hidden', 'false');
    els.body.classList.add('no-scroll');
    syncModalBodyHeight();
    requestAnimationFrame(syncModalBodyHeight);
    els.modalCloseBtn.focus({ preventScroll: true });
  }

  function renderModalSuggestedProducts(product) {
    if (!els.modalSuggestedSection || !els.modalSuggestedGrid) return;
    const rawIds = Array.isArray(product?.suggestedProductIds) ? product.suggestedProductIds : [];
    const allowedModes = getAllowedModes();
    const byId = new Map(DATA.products.filter((p) => p && p.id).map((p) => [p.id, p]));
    const seen = new Set();
    const suggested = [];

    for (const rawId of rawIds) {
      const id = String(rawId || '').trim();
      if (!id || id === product.id || seen.has(id)) continue;
      const sp = byId.get(id);
      if (!sp || !allowedModes.includes(sp.mode)) continue;
      seen.add(id);
      suggested.push(sp);
    }

    if (!suggested.length) {
      els.modalSuggestedSection.hidden = true;
      els.modalSuggestedGrid.innerHTML = '';
      if (els.modalSuggestedCount) els.modalSuggestedCount.textContent = '';
      return;
    }

    const heading = String(product.suggestedHeading || '').trim() || 'You May Also Like';
    if (els.modalSuggestedHeading) els.modalSuggestedHeading.textContent = heading;
    if (els.modalSuggestedCount) {
      els.modalSuggestedCount.textContent = `${suggested.length} ${suggested.length === 1 ? 'suggestion' : 'suggestions'}`;
    }

    els.modalSuggestedGrid.innerHTML = suggested
      .map((sp) => {
        const variants = getProductVariants(sp);
        const defVar = variants.length ? variants[getDefaultVariantIdx(variants)] : null;
        const details = resolveVariantDetails(sp, defVar);
        const unitPrice = Number(details.price || 0);
        const priceHtml = renderPriceDisplayHtml(unitPrice, sp, defVar);
        const leadImg = getProductLeadImage(sp, defVar);
        const imgSrc = resolveImage(leadImg, 600);
        const catObj = DATA.categories[sp.category];
        const catLabel = (catObj && catObj.label) || sp.category;
        const spAvail = getProductAvailability(sp);
        const spSoldOut = spAvail === 'sold_out';
        const spLaunching = spAvail === 'launching_soon';
        const offerTagText = spAvail === 'available' && details.showOfferTag === true ? String(details.offerTag || '').trim() : '';
        const spSuffix = spSoldOut ? ', Sold Out' : (spLaunching ? ', Launching Soon' : '');

        return `
          <button type="button" class="suggested-card${spSoldOut ? ' is-soldout' : ''}${spLaunching ? ' is-launching' : ''}" data-modal-suggest-id="${esc(sp.id)}" aria-label="View ${esc(sp.name)}${spSuffix}">
            <div class="suggested-card-media">
              ${imgSrc ? `<img src="${esc(imgSrc)}" alt="${esc((leadImg && leadImg.alt) || sp.name)}" loading="lazy" decoding="async" />` : '<div class="media-img media-img-empty" style="width:100%;height:100%"></div>'}
              ${offerTagText ? `<span class="suggested-card-offer">${esc(offerTagText)}</span>` : ''}
            </div>
            <div class="suggested-card-body">
              ${spSoldOut ? '<span class="suggested-card-soldout">Sold Out</span>' : (spLaunching ? '<span class="suggested-card-launching">Launching Soon</span>' : '')}
              <span class="suggested-card-meta">${esc(catLabel)}</span>
              <h4 class="suggested-card-title">${esc(sp.name)}</h4>
              <div class="suggested-card-foot">
                <span class="suggested-card-price">${priceHtml}</span>
                <span class="suggested-card-cta">View →</span>
              </div>
            </div>
          </button>`;
      })
      .join('');

    els.modalSuggestedSection.hidden = false;
  }

  function closeProductModal() {
    els.modalBackdrop.classList.remove('is-open');
    els.modalBackdrop.setAttribute('aria-hidden', 'true');
    els.body.classList.remove('no-scroll');
    state.activeProduct = null;
  }

  function renderModalVariants() {
    const product = state.activeProduct;
    if (!product) return;
    const variants = getProductVariants(product);
    if (state.selectedVariantIdx >= variants.length) state.selectedVariantIdx = getDefaultVariantIdx(variants);
    const activeVar = getActiveProductVariant(product);
    const details = resolveVariantDetails(product, activeVar);
    const colors = (Array.isArray(details.colors) ? details.colors : [])
      .filter((c) => c && String(c.name || '').trim());
    const textures = (Array.isArray(details.textures) ? details.textures : [])
      .filter((t) => String(t || '').trim());

    if (state.selectedColorIdx >= colors.length) state.selectedColorIdx = 0;
    if (state.selectedTextureIdx >= textures.length) state.selectedTextureIdx = 0;

    if (els.variantSection) els.variantSection.hidden = !variants.length;
    if (variants.length && els.variantOptions) {
      const vHeading = String(product.variantLabel || '').trim() || 'Option';
      if (els.variantHeading) els.variantHeading.textContent = vHeading;
      els.variantOptions.innerHTML = variants
        .map((v, idx) => {
          const vAvail = getSelectionAvailability(product, v);
          const vSoldOut = vAvail === 'sold_out';
          const vLaunching = vAvail === 'launching_soon';
          const pillHtml = vSoldOut
            ? '<span class="option-soldout-pill">Sold Out</span>'
            : (vLaunching ? '<span class="option-launching-pill">Launching Soon</span>' : '');
          return `
          <button type="button" class="option-btn${idx === state.selectedVariantIdx ? ' is-selected' : ''}${vSoldOut ? ' is-soldout' : ''}${vLaunching ? ' is-launching' : ''}" role="radio" aria-checked="${idx === state.selectedVariantIdx}" data-variant-idx="${idx}">
            <span>${esc(v.label)} · ${formatRate(v.price)}</span>${pillHtml}
          </button>`;
        })
        .join('');
      const selVar = variants[state.selectedVariantIdx];
      if ($('selected-variant-label')) $('selected-variant-label').textContent = selVar ? selVar.label : '';
    } else if (els.variantOptions) {
      els.variantOptions.innerHTML = '';
      if ($('selected-variant-label')) $('selected-variant-label').textContent = '';
    }

    if (els.colorSection) els.colorSection.hidden = !colors.length;
    if (colors.length) {
      els.colorOptions.innerHTML = colors
        .map((c, idx) => `
          <button type="button" class="option-btn${idx === state.selectedColorIdx ? ' is-selected' : ''}" role="radio" aria-checked="${idx === state.selectedColorIdx}" data-color-idx="${idx}">
            <span class="swatch-pair" aria-hidden="true"><span style="background:${esc(c.primary)}"></span><span style="background:${esc(c.accent)}"></span></span>
            <span>${esc(c.name)}</span>
          </button>`)
        .join('');
      $('selected-color-label').textContent = colors[state.selectedColorIdx].name;
    } else {
      els.colorOptions.innerHTML = '';
      $('selected-color-label').textContent = '';
    }

    if (els.textureSection) els.textureSection.hidden = !textures.length;
    if (textures.length) {
      els.textureOptions.innerHTML = textures
        .map((t, idx) => `<button type="button" class="option-btn${idx === state.selectedTextureIdx ? ' is-selected' : ''}" role="radio" aria-checked="${idx === state.selectedTextureIdx}" data-texture-idx="${idx}">${esc(t)}</button>`)
        .join('');
      $('selected-texture-label').textContent = textures[state.selectedTextureIdx];
    } else {
      els.textureOptions.innerHTML = '';
      $('selected-texture-label').textContent = '';
    }

    updateModalPurchaseUI();
  }

  function getModalCarouselImages() {
    if (!state.activeProduct) return [{ id: '', alt: '', caption: 'Preview' }];
    const product = state.activeProduct;
    const activeVar = getActiveProductVariant(product);
    const details = resolveVariantDetails(product, activeVar);
    const imgs = (Array.isArray(details.images) ? details.images : []).filter((im) => im && resolveImage(im, 1200));
    if (imgs.length) return imgs;
    if (details.thumbnailImage && resolveImage(details.thumbnailImage, 1200)) return [details.thumbnailImage];
    return [{ id: '', alt: details.name || product.name, caption: (activeVar && activeVar.label) || 'Preview' }];
  }

  function renderCarousel() {
    const images = getModalCarouselImages();

    els.carouselTrack.innerHTML = images
      .map((image, idx) => {
        const src = resolveImage(image, 1200);
        const imgHtml = src
          ? `<img src="${esc(src)}" alt="${esc(image.alt || state.activeProduct.name)}" loading="${idx === 0 ? 'eager' : 'lazy'}" decoding="async" draggable="false" />`
          : '<div class="media-img media-img-empty" style="width:100%;height:100%"></div>';
        return `
          <div class="carousel-slide">
            ${imgHtml}
            <span class="carousel-slide-caption">${pad2(idx + 1)} · ${esc(image.caption || '')}</span>
          </div>`;
      })
      .join('');

    els.carouselDots.innerHTML = images
      .map((_, idx) => `<button type="button" class="carousel-dot" role="tab" aria-label="View image ${idx + 1}" data-slide-idx="${idx}"></button>`)
      .join('');

    goToSlide(0);
  }

  const slideCount = () => {
    return getModalCarouselImages().length;
  };

  function goToSlide(index) {
    const total = slideCount();
    state.carouselIdx = (index + total) % total;
    els.carouselTrack.style.transform = `translate3d(-${state.carouselIdx * 100}%, 0, 0)`;
    els.carouselCounter.textContent = `${state.carouselIdx + 1} / ${total}`;

    els.carouselTrack.querySelectorAll('.carousel-slide').forEach((slide, idx) => slide.classList.toggle('is-current', idx === state.carouselIdx));
    els.carouselDots.querySelectorAll('.carousel-dot').forEach((dot, idx) => {
      dot.classList.toggle('is-active', idx === state.carouselIdx);
      dot.setAttribute('aria-selected', String(idx === state.carouselIdx));
    });
  }

  function getBulkDiscountInfo(product, baseUnitPrice, quantity = 1, variant = null) {
    const bd = resolveVariantDetails(product, variant).bulkDiscount;
    return store.evaluateBulkDiscount(bd, baseUnitPrice, quantity);
  }

  function updateModalPurchaseUI() {
    if (!state.activeProduct) return;
    const activeVar = getActiveProductVariant(state.activeProduct);
    const details = resolveVariantDetails(state.activeProduct, activeVar);
    const avail = getSelectionAvailability(state.activeProduct, activeVar);
    const soldOut = avail === 'sold_out';
    const launchingSoon = avail === 'launching_soon';
    const unavailable = avail !== 'available';
    const baseUnit = Number(details.price || 0);
    const bulk = getBulkDiscountInfo(state.activeProduct, baseUnit, state.quantity, activeVar);
    els.qtyValue.textContent = String(state.quantity);

    const soldOutTag = $('modal-soldout-tag');
    if (soldOutTag) {
      soldOutTag.hidden = !unavailable;
      soldOutTag.classList.toggle('is-launching', launchingSoon);
      if (soldOut) soldOutTag.textContent = 'Sold Out';
      else if (launchingSoon) soldOutTag.textContent = 'Launching Soon';
    }

    const modalPriceEl = $('modal-product-price');
    if (modalPriceEl) {
      if (!unavailable && bulk.applied && baseUnit > 0) {
        modalPriceEl.innerHTML = `<s class="price-strike">${esc(formatINR(baseUnit))}</s><span>${esc(formatINR(bulk.unitPrice))}</span><span class="bulk-discount-pill">${esc(bulk.discountPercent)}% Bulk Off</span>`;
      } else {
        modalPriceEl.innerHTML = renderPriceDisplayHtml(baseUnit, state.activeProduct, activeVar);
      }
    }

    const bulkCallout = $('modal-bulk-callout');
    if (bulkCallout) {
      bulkCallout.hidden = unavailable || !bulk.enabled;
      if (!unavailable && bulk.enabled) {
        const formatTierText = (t) => {
          if (baseUnit > 0) {
            const tierUnit = Math.max(1, Math.round((baseUnit * (100 - t.discountPercent)) / 100));
            return `${t.minQty}+ units → ${t.discountPercent}% off (${formatINR(tierUnit)}/unit)`;
          }
          return `${t.minQty}+ units → ${t.discountPercent}% off`;
        };
        let autoNote;
        if (bulk.tiers.length === 1) {
          const t = bulk.tiers[0];
          autoNote = baseUnit > 0
            ? `Bulk Order Offer: Order ${t.minQty}+ units & get ${t.discountPercent}% off (${formatINR(Math.max(1, Math.round((baseUnit * (100 - t.discountPercent)) / 100)))}/unit instead of ${formatINR(baseUnit)}).`
            : `Bulk Order Offer: Order ${t.minQty}+ units & get ${t.discountPercent}% off — enquire below for bulk pricing.`;
        } else {
          autoNote = `Bulk Order Offers: ${bulk.tiers.map(formatTierText).join(' · ')}.`;
        }
        bulkCallout.textContent = bulk.label || autoNote;
      }
    }

    const bulkBar = $('modal-bulk-bar');
    const bulkHint = $('modal-bulk-hint');
    const bulkTiersEl = $('modal-bulk-tiers');
    if (bulkBar && bulkTiersEl) {
      bulkBar.hidden = unavailable || !bulk.enabled;
      if (!unavailable && bulk.enabled) {
        bulkTiersEl.innerHTML = bulk.tiers
          .map((t) => {
            const isActiveTier = bulk.applied && bulk.minQty === t.minQty;
            return `<button type="button" class="modal-bulk-btn${isActiveTier ? ' is-active' : ''}" data-bulk-qty="${t.minQty}">${isActiveTier ? `✓ ${t.discountPercent}% Off (${t.minQty}+)` : `Order ${t.minQty}+ · ${t.discountPercent}% Off`}</button>`;
          })
          .join('');
        if (bulkHint) {
          if (bulk.applied) {
            const baseMsg = baseUnit > 0
              ? `Saving ${formatINR((baseUnit - bulk.unitPrice) * state.quantity)} (${bulk.discountPercent}% off)`
              : `Bulk ${bulk.discountPercent}% discount selected`;
            bulkHint.textContent = bulk.nextTier
              ? `${baseMsg} · Order ${bulk.nextTier.minQty}+ for ${bulk.nextTier.discountPercent}% off`
              : baseMsg;
          } else {
            bulkHint.textContent = bulk.tiers.length > 1
              ? `Select a bulk qty tier (${bulk.tiers[0].minQty}+ starts at ${bulk.tiers[0].discountPercent}% off)`
              : `Switch qty to ${bulk.minQty}+ for ${bulk.discountPercent}% bulk discount`;
          }
        }
      } else {
        bulkTiersEl.innerHTML = '';
      }
    }

    if ($('modal-sku-label')) $('modal-sku-label').textContent = details.sku;
    const taxNote = document.querySelector('#product-modal .modal-tax-note');
    if (taxNote) taxNote.hidden = baseUnit <= 0;
    const decBtn = $('qty-decrease');
    const incBtn = $('qty-increase');
    if (decBtn) decBtn.disabled = unavailable;
    if (incBtn) incBtn.disabled = unavailable;
    const purchaseSection = $('modal-purchase-section');
    if (purchaseSection) purchaseSection.classList.toggle('is-launching', launchingSoon);
    if (els.carouselViewport) els.carouselViewport.classList.toggle('is-launching', launchingSoon);
    const addBtn = $('modal-add-to-cart');
    if (addBtn) {
      const labelSpan = addBtn.querySelector('span:first-child');
      addBtn.disabled = unavailable;
      addBtn.classList.toggle('is-soldout', soldOut);
      addBtn.classList.toggle('is-launching', launchingSoon);
      if (soldOut) {
        if (labelSpan) labelSpan.textContent = 'Sold Out';
        els.modalAddPrice.textContent = '';
      } else if (launchingSoon) {
        if (labelSpan) labelSpan.textContent = 'Launching Soon';
        els.modalAddPrice.textContent = '';
      } else if (baseUnit <= 0) {
        if (labelSpan) labelSpan.textContent = 'Enquire on WhatsApp';
        els.modalAddPrice.textContent = bulk.applied ? `${bulk.discountPercent}% Bulk ↗` : '↗';
      } else {
        if (labelSpan) labelSpan.textContent = bulk.applied ? `Add Bulk (${bulk.discountPercent}% Off)` : 'Add to Cart';
        els.modalAddPrice.textContent = formatINR(bulk.unitPrice * state.quantity);
      }
    }
  }

  let dragStartX = 0;
  let dragStartTime = 0;
  let dragDeltaX = 0;
  let isDragging = false;

  els.carouselViewport.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    isDragging = true;
    dragStartX = e.clientX;
    dragStartTime = performance.now();
    dragDeltaX = 0;
    els.carouselTrack.classList.add('is-dragging');
    els.carouselViewport.setPointerCapture(e.pointerId);
  });

  els.carouselViewport.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    const raw = e.clientX - dragStartX;
    const atEdge = (state.carouselIdx === 0 && raw > 0) || (state.carouselIdx === slideCount() - 1 && raw < 0);
    dragDeltaX = atEdge ? raw * 0.32 : raw;
    const offsetPct = (dragDeltaX / (els.carouselViewport.clientWidth || 1)) * 100;
    els.carouselTrack.style.transform = `translate3d(${-state.carouselIdx * 100 + offsetPct}%, 0, 0)`;
  });

  function finishDrag() {
    if (!isDragging) return;
    isDragging = false;
    els.carouselTrack.classList.remove('is-dragging');
    const velocity = Math.abs(dragDeltaX) / Math.max(1, performance.now() - dragStartTime);
    const shouldMove = Math.abs(dragDeltaX) > 48 || (velocity > 0.35 && Math.abs(dragDeltaX) > 20);
    const next = state.carouselIdx + (dragDeltaX < 0 ? 1 : -1);
    goToSlide(shouldMove && next >= 0 && next < slideCount() ? next : state.carouselIdx);
    dragDeltaX = 0;
  }

  els.carouselViewport.addEventListener('pointerup', finishDrag);
  els.carouselViewport.addEventListener('pointercancel', finishDrag);

  /* ------------------------------------------------------------------------
     Cart & WhatsApp checkout
     ------------------------------------------------------------------------ */
  function addCurrentProductToCart() {
    const product = state.activeProduct;
    if (!product) return;

    const selectedVariant = getActiveProductVariant(product);
    const details = resolveVariantDetails(product, selectedVariant);
    const avail = getSelectionAvailability(product, selectedVariant);
    if (avail !== 'available') {
      const optSuffix = selectedVariant ? ` (${selectedVariant.label})` : '';
      showToast(avail === 'sold_out'
        ? `${details.name}${optSuffix} is currently sold out.`
        : `${details.name}${optSuffix} is launching soon and cannot be ordered yet.`);
      return;
    }
    const variant = selectedVariant ? String(selectedVariant.label).trim() : '';
    const variantLabel = variant ? (String(product.variantLabel || '').trim() || 'Option') : '';
    const unitPrice = Number(details.price || 0);
    if (unitPrice <= 0) {
      const bulk = getBulkDiscountInfo(product, 0, state.quantity, selectedVariant);
      const brandName = DATA.settings.brandName || 'Halftoned.in';
      const qtyLine = `${details.name}${variant ? ` (${variant})` : ''} × ${state.quantity}${bulk.applied ? ` [Bulk ${bulk.discountPercent}% Off]` : ''}`;
      window.open(
        whatsappUrl(`Hi ${brandName}, I'd like to know the rate / order:\n${qtyLine}`),
        '_blank',
        'noopener,noreferrer',
      );
      return;
    }
    const sku = details.sku;
    const colors = (Array.isArray(details.colors) ? details.colors : []).filter((c) => c && String(c.name || '').trim());
    const textures = (Array.isArray(details.textures) ? details.textures : []).filter((t) => String(t || '').trim());
    const color = colors[state.selectedColorIdx] ? colors[state.selectedColorIdx].name : 'Standard';
    const texture = textures[state.selectedTextureIdx] || 'Standard Stock';
    const modeLabel = (DATA.modes[product.mode] && DATA.modes[product.mode].label) || product.mode;

    const key = `${product.id}__${color}__${texture}__${variant}`;
    const existing = state.cart.find((item) => item.key === key);

    if (existing) {
      existing.quantity += state.quantity;
    } else {
      state.cart.push({
        key,
        productId: product.id,
        sku,
        modeLabel,
        name: details.name,
        variantLabel,
        variant,
        price: unitPrice,
        color,
        texture,
        quantity: state.quantity,
      });
    }

    saveCart();
    updateCartBadge(true);
    showToast(`Added ${details.name}${variant ? ` (${variant})` : ''} to cart`);
  }

  function updateCartBadge(bump = false) {
    const totalItems = state.cart.reduce((sum, item) => sum + item.quantity, 0);
    const badge = $('cart-count-badge');
    const headerCount = $('cart-header-count');
    if (badge) badge.textContent = String(totalItems);
    if (headerCount) headerCount.textContent = String(totalItems);
    if (bump && badge) {
      badge.classList.remove('is-bumped');
      void badge.offsetWidth;
      badge.classList.add('is-bumped');
    }
  }

  function isRazorpayEnabled() {
    return DATA.settings.razorpayEnabled !== false;
  }

  function isQaMode() {
    return DATA.settings.qaMode === true;
  }

  function getShippingInfo(subtotal = 0) {
    const baseFee = Math.max(0, Math.round(Number(DATA.settings.shippingFee ?? 80)));
    const freeAbove = Math.max(0, Math.round(Number(DATA.settings.freeShippingThreshold ?? 500)));
    const unlocked = freeAbove > 0 && subtotal >= freeAbove;
    const fee = unlocked ? 0 : baseFee;
    const remaining = unlocked || freeAbove <= 0 ? 0 : Math.max(0, freeAbove - subtotal);
    return { baseFee, freeAbove, unlocked, fee, remaining };
  }

  function findCartItemVariant(product, item) {
    if (!product) return null;
    const variants = getProductVariants(product);
    if (!variants.length) return null;
    return item && item.variant
      ? (variants.find((v) => String(v.label || '').trim().toLowerCase() === String(item.variant).trim().toLowerCase()) || null)
      : (variants[getDefaultVariantIdx(variants)] || null);
  }

  function getCartItemAvailability(item) {
    if (!item || isOfferCartItem(item)) return 'available';
    const product = DATA.products.find((p) => p.id === item.productId);
    if (!product) return 'available';
    const matchedVar = findCartItemVariant(product, item);
    return getSelectionAvailability(product, matchedVar);
  }

  function isCartItemSoldOut(item) {
    return getCartItemAvailability(item) === 'sold_out';
  }

  function getUnavailableCartItems() {
    return state.cart.filter((item) => getCartItemAvailability(item) !== 'available');
  }

  function getSoldOutCartItems() {
    return getUnavailableCartItems();
  }

  function resolveCartLinePricing(item) {
    const qty = Math.max(1, Number(item.quantity || 1));
    if (isOfferCartItem(item)) {
      const offerUnit = Math.max(0, Number(item.price || 0));
      return {
        baseUnit: offerUnit,
        unitPrice: offerUnit,
        lineTotal: offerUnit * qty,
        regularTotal: Number(item.regularPrice || offerUnit) * qty,
        bulkApplied: false,
        discountPercent: 0,
        minQty: 0,
      };
    }
    const product = DATA.products.find((p) => p.id === item.productId);
    let baseUnit = Number(item.price || 0);
    const matchedVar = findCartItemVariant(product, item);
    if (product) {
      const catalogUnit = Number(matchedVar ? matchedVar.price : product.price || 0);
      if (catalogUnit > 0) baseUnit = catalogUnit;
    }
    const bulk = getBulkDiscountInfo(product, baseUnit, qty, matchedVar);
    return {
      baseUnit,
      unitPrice: bulk.unitPrice,
      lineTotal: bulk.unitPrice * qty,
      regularTotal: baseUnit * qty,
      bulkApplied: bulk.applied,
      discountPercent: bulk.discountPercent,
      minQty: bulk.minQty,
    };
  }

  function getCartSuggestionRules() {
    if (Array.isArray(DATA.cartSuggestions) && DATA.cartSuggestions.length) {
      return DATA.cartSuggestions;
    }
    const fg = DATA.freeGift || {};
    if (fg.enabled && fg.productId) {
      return [{
        id: 'legacy-free-gift',
        active: true,
        productId: fg.productId,
        variant: '',
        matchMode: 'all',
        triggerProductIds: [],
        minOrder: fg.minOrder ?? 500,
        rewardType: 'free',
        offerPrice: 0,
        headline: fg.headline,
        upsellText: fg.upsellText,
        unlockedText: fg.unlockedText,
      }];
    }
    return [];
  }

  function formatGiftTemplate(tpl, { productName = '', minOrder = 500, remaining = 0, offerPrice = 0, regularPrice = 0 } = {}) {
    return String(tpl || '')
      .replace(/\{product\}/gi, productName)
      .replace(/\{min\}/gi, formatINR(minOrder))
      .replace(/\{remaining\}/gi, formatINR(Math.max(0, remaining)))
      .replace(/\{offerPrice\}/gi, offerPrice <= 0 ? 'FREE' : formatINR(offerPrice))
      .replace(/\{regularPrice\}/gi, formatINR(regularPrice));
  }

  function isOfferCartItem(item) {
    return Boolean(item && (item.isCartOffer || item.isFreeGift));
  }

  function getPaidCartSubtotal() {
    return state.cart
      .filter((i) => !isOfferCartItem(i))
      .reduce((s, i) => s + resolveCartLinePricing(i).lineTotal, 0);
  }

  function getPaidCartProductIds() {
    return new Set(state.cart.filter((i) => !isOfferCartItem(i)).map((i) => i.productId));
  }

  function evaluateSuggestionRule(rule, paidSubtotal, paidProductIds) {
    if (!rule || rule.active === false) return { active: false };
    const product = DATA.products.find((p) => p.id === String(rule.productId || ''));
    if (!product) return { active: false };

    const variants = getProductVariants(product);
    const chosenVar = rule.variant
      ? variants.find((v) => String(v.label).trim().toLowerCase() === String(rule.variant).trim().toLowerCase())
      : (variants.length ? variants[getDefaultVariantIdx(variants)] : null);
    if (getSelectionAvailability(product, chosenVar) !== 'available') return { active: false };
    const regularPrice = Math.round(Number(chosenVar ? chosenVar.price : product.price || 0));
    const minOrder = Math.max(0, Math.round(Number(rule.minOrder) || 0));
    const matchMode = rule.matchMode === 'selected' ? 'selected' : 'all';
    const triggerIds = Array.isArray(rule.triggerProductIds) ? rule.triggerProductIds.filter(Boolean) : [];
    const matchesTrigger = matchMode === 'selected'
      ? triggerIds.some((id) => paidProductIds.has(id))
      : true;
    const rewardType = rule.rewardType === 'discounted' ? 'discounted' : 'free';
    const rawOffer = Math.max(0, Math.round(Number(rule.offerPrice) || 0));
    const offerPrice = rewardType === 'free'
      ? 0
      : (regularPrice > 0 ? Math.max(1, Math.min(regularPrice, rawOffer || 1)) : Math.max(1, rawOffer || 1));

    const remaining = Math.max(0, minOrder - paidSubtotal);
    const hasPaidItems = paidProductIds.size > 0;
    const eligible = matchesTrigger && hasPaidItems && paidSubtotal >= minOrder;

    return {
      active: true,
      rule,
      product,
      chosenVar,
      regularPrice,
      minOrder,
      matchMode,
      matchesTrigger,
      rewardType,
      offerPrice,
      remaining,
      eligible,
    };
  }

  function syncCartOffers({ notifyOnRemoval = false } = {}) {
    const rules = getCartSuggestionRules();
    const paidSubtotal = getPaidCartSubtotal();
    const paidProductIds = getPaidCartProductIds();
    const removedNames = [];
    let changed = false;

    for (let i = state.cart.length - 1; i >= 0; i -= 1) {
      const item = state.cart[i];
      if (!isOfferCartItem(item)) continue;
      const rule = rules.find((r) => String(r.id) === String(item.offerRuleId || ''))
        || (item.isFreeGift ? rules.find((r) => r.active !== false && r.productId === item.productId) : null);
      const evalRes = evaluateSuggestionRule(rule, paidSubtotal, paidProductIds);
      if (!evalRes.active || !evalRes.eligible || item.productId !== evalRes.product.id) {
        removedNames.push(item.name || 'Offer item');
        state.cart.splice(i, 1);
        changed = true;
      } else {
        if (item.quantity !== 1 || Number(item.price) !== evalRes.offerPrice || !item.isCartOffer || !item.offerRuleId) {
          item.quantity = 1;
          item.price = evalRes.offerPrice;
          item.regularPrice = evalRes.regularPrice;
          item.isCartOffer = true;
          item.isFreeGift = evalRes.rewardType === 'free';
          item.offerRuleId = evalRes.rule.id;
          changed = true;
        }
      }
    }

    if (changed) saveCart();
    if (notifyOnRemoval && removedNames.length) {
      showToast(`Removed ${removedNames[0]} — cart went below offer minimum.`);
    }
    const evaluated = rules
      .map((r) => evaluateSuggestionRule(r, paidSubtotal, paidProductIds))
      .filter((res) => res.active);
    return { paidSubtotal, paidProductIds, evaluated };
  }

  function claimCartSuggestionToCart(ruleId) {
    const rules = getCartSuggestionRules();
    const rule = rules.find((r) => String(r.id) === String(ruleId));
    const evalRes = evaluateSuggestionRule(rule, getPaidCartSubtotal(), getPaidCartProductIds());
    if (!evalRes.active || !evalRes.eligible) return false;
    if (state.cart.some((i) => isOfferCartItem(i) && String(i.offerRuleId) === String(rule.id))) return true;

    const p = evalRes.product;
    const modeLabel = (DATA.modes[p.mode] && DATA.modes[p.mode].label) || p.mode;
    const isFree = evalRes.rewardType === 'free';
    const rewardLabel = isFree ? 'Free Gift' : 'Cart Offer';
    state.cart.push({
      key: `__cart_offer__${rule.id}__${p.id}`,
      productId: p.id,
      sku: (evalRes.chosenVar && evalRes.chosenVar.sku) || p.sku || '',
      modeLabel,
      name: p.name,
      variantLabel: rewardLabel,
      variant: evalRes.chosenVar
        ? `${evalRes.chosenVar.label} · ${isFree ? `Free ${formatINR(evalRes.minOrder)}+` : `Offer ${formatINR(evalRes.offerPrice)}`}`
        : (isFree ? `Free on ${formatINR(evalRes.minOrder)}+` : `Offer rate (${formatINR(evalRes.offerPrice)})`),
      price: evalRes.offerPrice,
      regularPrice: evalRes.regularPrice,
      color: 'Standard',
      texture: 'Standard Stock',
      quantity: 1,
      isCartOffer: true,
      isFreeGift: isFree,
      offerRuleId: String(rule.id),
    });
    saveCart();
    updateCartBadge(true);
    showToast(isFree ? `Added FREE ${p.name} to cart!` : `Added ${p.name} at ${formatINR(evalRes.offerPrice)}!`);
    return true;
  }

  function quickAddProductToCart(productId) {
    const product = DATA.products.find((p) => p.id === productId);
    if (!product) return;
    const variants = getProductVariants(product);
    const defVar = variants.length ? variants[getDefaultVariantIdx(variants)] : null;
    const details = resolveVariantDetails(product, defVar);
    const avail = getSelectionAvailability(product, defVar);
    if (avail !== 'available') {
      showToast(avail === 'sold_out'
        ? `${details.name} is currently sold out.`
        : `${details.name} is launching soon and cannot be ordered yet.`);
      return;
    }
    const variant = defVar ? String(defVar.label).trim() : '';
    const variantLabel = variant ? (String(product.variantLabel || '').trim() || 'Option') : '';
    const unitPrice = Number(details.price || 0);
    if (unitPrice <= 0) return;

    const sku = details.sku;
    const colors = (Array.isArray(details.colors) ? details.colors : []).filter((c) => c && String(c.name || '').trim());
    const textures = (Array.isArray(details.textures) ? details.textures : []).filter((t) => String(t || '').trim());
    const color = colors[0] ? colors[0].name : 'Standard';
    const texture = textures[0] || 'Standard Stock';
    const modeLabel = (DATA.modes[product.mode] && DATA.modes[product.mode].label) || product.mode;
    const key = `${product.id}__${color}__${texture}__${variant}`;
    const existing = state.cart.find((item) => item.key === key && !isOfferCartItem(item));

    if (existing) existing.quantity += 1;
    else {
      state.cart.push({
        key,
        productId: product.id,
        sku,
        modeLabel,
        name: details.name,
        variantLabel,
        variant,
        price: unitPrice,
        color,
        texture,
        quantity: 1,
      });
    }
    saveCart();
    updateCartBadge(true);
    showToast(`Added ${details.name} to cart`);
    renderCart();
  }

  function renderCartSuggestionsHtml(syncResult) {
    const { paidSubtotal, evaluated } = syncResult;
    if (!evaluated.length) return '';

    return evaluated
      .filter((ev) => ev.matchesTrigger)
      .map((ev) => {
        const { rule, product: p, regularPrice, minOrder, rewardType, offerPrice, remaining, eligible } = ev;
        const claimed = state.cart.find((i) => isOfferCartItem(i) && String(i.offerRuleId) === String(rule.id));
        const pct = minOrder > 0 ? Math.min(100, Math.round((paidSubtotal / minOrder) * 100)) : 100;
        const leadThumb = getProductLeadImage(p, ev.chosenVar);
        const thumbSrc = resolveImage(leadThumb, 160);
        const thumbHtml = thumbSrc ? `<img src="${esc(thumbSrc)}" alt="" />` : '';
        const defaultHeadline = rewardType === 'free' ? 'Free Gift on Orders {min}+' : 'Special Offer on Orders {min}+';
        const defaultUpsell = rewardType === 'free'
          ? 'Add {remaining} more to make {min} above and get {product} FREE!'
          : 'Add {remaining} more to make {min} above and get {product} at {offerPrice}!';
        const defaultUnlocked = rewardType === 'free'
          ? 'Order above {min} unlocked — get {product} FREE!'
          : 'Order above {min} unlocked — add {product} for {offerPrice}!';
        const tplCtx = { productName: p.name, minOrder, remaining, offerPrice, regularPrice };
        const badgeText = formatGiftTemplate(rule.headline || defaultHeadline, tplCtx);

        let statusText = '';
        let actionHtml = '';
        if (claimed) {
          statusText = rewardType === 'free'
            ? `Unlocked & added! Your ${p.name} is included FREE (₹0).`
            : `Unlocked & added at offer rate ${formatINR(offerPrice)}${regularPrice > offerPrice ? ` (was ${formatINR(regularPrice)})` : ''}.`;
        } else if (eligible) {
          statusText = formatGiftTemplate(rule.unlockedText || defaultUnlocked, tplCtx);
          if (rewardType === 'free') {
            actionHtml = `<button type="button" class="btn btn-primary btn-sm" data-claim-offer-rule="${esc(rule.id)}">+ Add Free (₹0)</button>`;
          } else {
            const strikeHtml = regularPrice > offerPrice ? `<s class="price-strike" style="margin-right:6px;opacity:0.75">${esc(formatINR(regularPrice))}</s>` : '';
            actionHtml = `<button type="button" class="btn btn-primary btn-sm" data-claim-offer-rule="${esc(rule.id)}">${strikeHtml}+ Add for ${esc(formatINR(offerPrice))}</button>`;
          }
        } else {
          statusText = formatGiftTemplate(rule.upsellText || defaultUpsell, tplCtx);
          const allowed = new Set(getAllowedModes());
          const picks = DATA.products
            .filter((cand) => cand.id !== p.id && allowed.has(cand.mode) && getProductAvailability(cand) === 'available' && getDefaultProductPrice(cand) > 0)
            .sort((a, b) => getDefaultProductPrice(a) - getDefaultProductPrice(b))
            .slice(0, 2);
          actionHtml = `
            <div class="cart-gift-upsell-actions">
              ${picks.map((pick) => `<button type="button" class="cart-quick-add-btn" data-cart-quick-add="${esc(pick.id)}">+ ${esc(pick.name)} (${formatINR(getDefaultProductPrice(pick))})</button>`).join('')}
              <a href="/shop" class="cart-gift-shop-link">Browse Shop →</a>
            </div>`;
        }

        const priceTag = rewardType === 'free'
          ? '<span class="cart-gift-pill">FREE</span>'
          : `<span class="cart-gift-pill">${esc(formatINR(offerPrice))}</span>`;

        return `
          <aside class="cart-gift-card${eligible ? ' is-unlocked' : ''}" aria-label="Cart suggestion offer">
            <div class="cart-gift-top">
              ${thumbHtml ? `<div class="cart-gift-thumb">${thumbHtml}</div>` : ''}
              <div class="cart-gift-copy">
                <span class="cart-gift-badge">${esc(badgeText)}</span>
                <h4 class="cart-gift-title">${esc(p.name)} ${priceTag}</h4>
                <p class="cart-gift-desc">${esc(statusText)}</p>
              </div>
            </div>
            <div class="cart-gift-meter" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Progress toward cart offer">
              <div class="cart-gift-meter-fill" style="width:${pct}%"></div>
            </div>
            ${actionHtml ? `<div class="cart-gift-actions">${actionHtml}</div>` : ''}
          </aside>`;
      })
      .join('');
  }

  function computeCouponDiscount(rawCode, subtotal) {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!code) return { ok: false, discount: 0, code: '', error: '' };
    const coupons = Array.isArray(DATA.coupons) ? DATA.coupons : [];
    const fromValidated = state.appliedCoupon && String(state.appliedCoupon.code || '').trim().toUpperCase() === code
      ? state.appliedCoupon
      : null;
    const coupon = fromValidated || coupons.find((c) => String(c?.code || '').trim().toUpperCase() === code);
    if (!coupon || coupon.active === false) {
      return { ok: false, discount: 0, code, error: 'Invalid or inactive coupon code.' };
    }
    if (coupon.expiresAt && String(coupon.expiresAt).slice(0, 10) < new Date().toISOString().slice(0, 10)) {
      return { ok: false, discount: 0, code, error: `Coupon "${code}" has expired.` };
    }
    const minOrder = Math.max(0, Math.round(Number(coupon.minOrder) || 0));
    if (subtotal < minOrder) {
      return { ok: false, discount: 0, code, error: `Minimum order of ${formatINR(minOrder)} required for ${code}.` };
    }
    const type = coupon.type === 'fixed' ? 'fixed' : 'percent';
    const val = Math.max(0, Number(coupon.value) || 0);
    let discount = type === 'fixed' ? Math.round(val) : Math.round((subtotal * Math.min(100, val)) / 100);
    const maxDisc = Math.max(0, Math.round(Number(coupon.maxDiscount) || 0));
    if (type === 'percent' && maxDisc > 0) discount = Math.min(discount, maxDisc);
    discount = Math.max(0, Math.min(subtotal, discount));
    return { ok: true, discount, code, error: '' };
  }

  function setCheckoutError(message) {
    state.checkoutError = message || '';
    const errEl = $('cart-checkout-error');
    if (errEl) {
      errEl.textContent = state.checkoutError;
      errEl.hidden = !state.checkoutError;
    }
  }

  function renderCart(syncOpts = {}) {
    const offerSync = syncCartOffers(syncOpts);
    updateCartBadge();

    if (state.lastPaidOrder && !state.cart.length) {
      if (els.cartStepper) els.cartStepper.hidden = true;
      if (els.cartStepKicker) els.cartStepKicker.textContent = 'Order confirmed';
      const ord = state.lastPaidOrder;
      const c = ord.customer || {};
      const isQaOrder = ord.source === 'qa' || ord.qa_mode === true || !ord.razorpay_payment_id || String(ord.razorpay_payment_id).startsWith('QA-PAY-');
      const refLabel = isQaOrder ? `QA Ref: ${ord.razorpay_payment_id || ord.receipt}` : `Payment ID: ${ord.razorpay_payment_id}`;
      const waText = `Hi ${DATA.settings.brandName || 'Halftoned.in'}, I just confirmed order ${ord.receipt} (${refLabel}).`;
      const emailStatus = ord.email_status || '';
      const emailNote = c.email
        ? (emailStatus === 'sent'
          ? `A confirmation email has been sent to <strong>${esc(c.email)}</strong>.`
          : (emailStatus === 'failed'
            ? `Your order is logged in OMS, though email delivery to <strong>${esc(c.email)}</strong> failed — our team can resend it from OMS.`
            : `Your order is logged in OMS for <strong>${esc(c.email)}</strong> (automatic email sends once SMTP is configured on the server).`))
        : 'Your order is confirmed and queued in OMS.';
      const tickSvg = '<svg class="pill-tick-icon" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M3.2 8.5l3.1 3.1L12.8 4.6"/></svg>';
      els.cartBody.innerHTML = `
        <div class="cart-confirmed">
          <span class="meta-pill is-confirmed-pill">${tickSvg}<span>${isQaOrder ? 'QA Order Confirmed' : 'Payment Confirmed'}</span></span>
          <h3 class="cart-confirmed-title">Thank you, ${esc(c.name || 'Friend')}.</h3>
          <p class="modal-description">${isQaOrder
          ? `QA Mode confirmed your order without opening the payment gateway. ${emailNote}`
          : `Your payment was verified and your order is now queued at our pressroom. ${emailNote}`}</p>
          <div class="cart-confirmed-meta">
            <div><span>Order Reference</span><strong>${esc(ord.receipt)}</strong></div>
            <div><span>${isQaOrder ? 'Checkout Mode' : 'Payment ID'}</span><strong>${esc(isQaOrder ? (ord.razorpay_payment_id || 'QA Direct → OMS') : ord.razorpay_payment_id)}</strong></div>
            <div><span>Total ${isQaOrder ? 'Value' : 'Paid'}</span><strong>${formatINR(ord.total)}</strong></div>
          </div>
          <p class="cart-item-variants" style="margin:0">Delivering to: ${esc(c.address || '')}, ${esc(c.city || '')}, ${esc(c.state || '')} — ${esc(c.pincode || '')}</p>
          <div class="cart-confirmed-actions">
            <button type="button" class="btn btn-primary btn-full" id="cart-confirmed-done">Continue Shopping</button>
            <a href="${esc(whatsappUrl(waText))}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-full">Share Note on WhatsApp ↗</a>
          </div>
        </div>`;
      els.cartFooter.hidden = true;
      return;
    }

    if (!state.cart.length) {
      state.cartStep = 1;
      if (els.cartStepper) els.cartStepper.hidden = true;
      if (els.cartStepKicker) els.cartStepKicker.textContent = 'Your order';
      const giftEmptyHtml = renderCartSuggestionsHtml(offerSync);
      els.cartBody.innerHTML = `
        <div class="cart-empty">
          <h3 class="cart-empty-title">Your cart is empty.</h3>
          <p>Explore calendars, daily journals, and stationery.</p>
          <a href="/shop" class="btn btn-primary">Browse all products</a>
        </div>${giftEmptyHtml}`;
      els.cartFooter.hidden = true;
      return;
    }

    const step = Math.min(3, Math.max(1, Number(state.cartStep) || 1));
    state.cartStep = step;
    els.cartFooter.hidden = false;

    if (els.cartStepper) {
      els.cartStepper.hidden = false;
      els.cartStepper.querySelectorAll('[data-cart-step]').forEach((btn) => {
        const sNum = Number(btn.dataset.cartStep);
        btn.classList.toggle('is-active', sNum === step);
        btn.classList.toggle('is-done', sNum < step);
        if (sNum === step) btn.setAttribute('aria-current', 'step');
        else btn.removeAttribute('aria-current');
      });
    }

    const stepKickers = {
      1: 'Step 1 of 3 · Cart',
      2: 'Step 2 of 3 · Details',
      3: 'Step 3 of 3 · Bill & Payment',
    };
    if (els.cartStepKicker) els.cartStepKicker.textContent = stepKickers[step];

    let subtotal = 0;
    const itemsHtml = state.cart
      .map((item, idx) => {
        const isOffer = isOfferCartItem(item);
        const isFree = isOffer && Number(item.price || 0) <= 0;
        const pricing = resolveCartLinePricing(item);
        const lineSubtotal = pricing.lineTotal;
        subtotal += lineSubtotal;
        const product = DATA.products.find((p) => p.id === item.productId);
        const matchedVar = findCartItemVariant(product, item);
        const itemAvail = getCartItemAvailability(item);
        const itemSoldOut = itemAvail === 'sold_out';
        const itemLaunching = itemAvail === 'launching_soon';
        const thumbImg = product ? getProductLeadImage(product, matchedVar) : null;
        const thumbSrc = thumbImg ? resolveImage(thumbImg, 200) : '';
        const thumb = thumbSrc ? `<img src="${esc(thumbSrc)}" alt="" />` : '';
        const soldOutPill = itemSoldOut
          ? '<span class="cart-soldout-pill">Sold Out</span>'
          : (itemLaunching ? '<span class="cart-launching-pill">Launching Soon</span>' : '');
        const offerPill = isFree
          ? '<span class="cart-gift-pill">FREE</span>'
          : (isOffer
            ? '<span class="cart-gift-pill">OFFER</span>'
            : (pricing.bulkApplied ? `<span class="bulk-discount-pill">${esc(pricing.discountPercent)}% BULK OFF</span>` : ''));
        const strikeAmt = isOffer ? pricing.regularTotal : (pricing.bulkApplied ? pricing.regularTotal : 0);
        const strikePriceHtml = strikeAmt > lineSubtotal
          ? `<s class="price-strike" style="margin-right:6px">${esc(formatINR(strikeAmt))}</s>`
          : '';

        return `
          <div class="cart-item${isOffer ? ' is-free-gift' : ''}${itemSoldOut ? ' is-soldout' : ''}${itemLaunching ? ' is-launching' : ''}">
            <div class="cart-item-thumb">${thumb}</div>
            <div class="cart-item-info">
              <div class="cart-item-top">
                <h3 class="cart-item-name">${esc(item.name)}${offerPill}${soldOutPill}</h3>
                <button type="button" class="cart-remove-btn" data-cart-remove="${idx}" aria-label="Remove ${esc(item.name)}">Remove</button>
              </div>
              <div class="cart-item-variants">
                <div>${esc(item.modeLabel)}${item.sku ? ` · ${esc(item.sku)}` : ''}</div>
                ${item.variant ? `<div>${esc(item.variantLabel || 'Option')}: <strong>${esc(item.variant)}</strong></div>` : ''}
                ${item.color && item.color !== 'Standard' ? `<div>Colour: ${esc(item.color)}</div>` : ''}
                ${item.texture && item.texture !== 'Standard Stock' ? `<div>Texture: ${esc(item.texture)}</div>` : ''}
              </div>
              <div class="cart-item-bottom">
                ${isOffer
            ? `<span class="cart-gift-qty">Unlocked offer · Qty 1</span>`
            : `<div class="cart-mini-qty" aria-label="Adjust quantity for ${esc(item.name)}">
                      <button type="button" data-cart-dec="${idx}" aria-label="Decrease quantity">−</button>
                      <span>${item.quantity}</span>
                      <button type="button" data-cart-inc="${idx}" aria-label="Increase quantity">+</button>
                    </div>`}
                <span class="cart-item-subtotal${isFree ? ' is-free' : ''}">${strikePriceHtml}${isFree ? 'FREE' : formatINR(lineSubtotal)}</span>
              </div>
            </div>
          </div>`;
      })
      .join('');
    const giftCardHtml = renderCartSuggestionsHtml(offerSync);

    const rzpEnabled = isRazorpayEnabled();
    const qaEnabled = isQaMode();
    const requiresCheckoutForm = qaEnabled || rzpEnabled;
    const couponEval = state.couponCode ? computeCouponDiscount(state.couponCode, subtotal) : { ok: false, discount: 0, code: '', error: '' };
    const discount = couponEval.ok ? couponEval.discount : 0;
    const shipInfo = getShippingInfo(subtotal);
    const shipping = requiresCheckoutForm ? shipInfo.fee : 0;
    const grandTotal = Math.max(0, subtotal - discount) + shipping;
    const c = state.customer || {};
    const reqMark = requiresCheckoutForm ? ' *' : '';
    const checkoutShippingBanner = requiresCheckoutForm && shipInfo.freeAbove > 0
      ? `<p class="cart-shipping-note${shipInfo.unlocked ? ' is-free' : ''}">${shipInfo.unlocked
        ? `Free delivery unlocked (order above ${formatINR(shipInfo.freeAbove)})!`
        : `Free delivery on orders above ${formatINR(shipInfo.freeAbove)} — add ${formatINR(shipInfo.remaining)} more to waive ${formatINR(shipInfo.baseFee)} delivery charge.`}</p>`
      : '';

    const formHtml = `
      <section class="cart-checkout-section" aria-label="Delivery details">
        <h3 class="cart-checkout-heading">Delivery Details</h3>
        <p class="cart-step-sub">${qaEnabled
        ? 'QA Mode active: enter your email &amp; delivery address for OMS and confirmation email.'
        : (rzpEnabled ? 'Enter your shipping address for Razorpay checkout and dispatch.' : 'Add your delivery details so we can include them in your order.')}</p>
        <div class="cart-form-grid" id="cart-customer-form">
          <div class="cart-field is-full">
            <label for="chk-name">Full Name${reqMark}</label>
            <input class="cart-input" id="chk-name" data-cust-field="name" value="${esc(c.name || '')}" placeholder="Your full name" autocomplete="name" ${requiresCheckoutForm ? 'required' : ''} />
          </div>
          <div class="cart-field">
            <label for="chk-phone">Phone / WhatsApp${reqMark}</label>
            <input class="cart-input" id="chk-phone" type="tel" data-cust-field="phone" value="${esc(c.phone || '')}" placeholder="10-digit mobile" autocomplete="tel" ${requiresCheckoutForm ? 'required' : ''} />
          </div>
          <div class="cart-field">
            <label for="chk-email">Email${reqMark}</label>
            <input class="cart-input" id="chk-email" type="email" data-cust-field="email" value="${esc(c.email || '')}" placeholder="you@example.com" autocomplete="email" ${requiresCheckoutForm ? 'required' : ''} />
          </div>
          <div class="cart-field is-full">
            <label for="chk-address">Street Address${reqMark}</label>
            <input class="cart-input" id="chk-address" data-cust-field="address" value="${esc(c.address || '')}" placeholder="House / Flat, Street, Landmark" autocomplete="street-address" ${requiresCheckoutForm ? 'required' : ''} />
          </div>
          <div class="cart-field">
            <label for="chk-city">City${reqMark}</label>
            <input class="cart-input" id="chk-city" data-cust-field="city" value="${esc(c.city || '')}" placeholder="e.g. Chennai" autocomplete="address-level2" ${requiresCheckoutForm ? 'required' : ''} />
          </div>
          <div class="cart-field">
            <label for="chk-state">State${reqMark}</label>
            <input class="cart-input" id="chk-state" data-cust-field="state" value="${esc(c.state || '')}" placeholder="e.g. Tamil Nadu" autocomplete="address-level1" ${requiresCheckoutForm ? 'required' : ''} />
          </div>
          <div class="cart-field">
            <label for="chk-pincode">PIN Code${reqMark}</label>
            <input class="cart-input" id="chk-pincode" inputmode="numeric" maxlength="6" data-cust-field="pincode" value="${esc(c.pincode || '')}" placeholder="600094" autocomplete="postal-code" ${requiresCheckoutForm ? 'required' : ''} />
          </div>
          <div class="cart-field">
            <label for="chk-notes">Order Note (optional)</label>
            <input class="cart-input" id="chk-notes" data-cust-field="notes" value="${esc(c.notes || '')}" placeholder="Custom text / delivery note" />
          </div>
        </div>
        ${checkoutShippingBanner}
      </section>`;

    const hasAnyCust = Boolean(c.name || c.phone || c.email || c.address);
    const addrParts = [c.address, c.city, c.state, c.pincode].filter((v) => String(v || '').trim()).join(', ');
    const deliverySummaryHtml = `
      <section class="cart-bill-section" aria-label="Delivery summary">
        <div class="cart-bill-head">
          <h3 class="cart-bill-title">Delivering To</h3>
          <button type="button" class="cart-edit-link" data-cart-step="2">Edit</button>
        </div>
        ${hasAnyCust ? `
          <div class="cart-bill-address">
            <div><strong>${esc(c.name || 'Customer')}</strong>${c.phone ? ` · ${esc(c.phone)}` : ''}</div>
            ${c.email ? `<div>${esc(c.email)}</div>` : ''}
            ${addrParts ? `<div>${esc(addrParts)}</div>` : ''}
            ${c.notes ? `<div class="cart-bill-note">Note: ${esc(c.notes)}</div>` : ''}
          </div>
        ` : '<p class="cart-bill-empty">No delivery details added yet. <button type="button" class="cart-edit-link" data-cart-step="2">Add details</button></p>'}
      </section>`;

    const billHtml = `
      <section class="cart-bill-section" aria-label="Order bill">
        <div class="cart-bill-head">
          <h3 class="cart-bill-title">Bill Summary</h3>
          <button type="button" class="cart-edit-link" data-cart-step="1">Edit Cart</button>
        </div>
        <div class="cart-bill-lines">
          ${state.cart.map((item) => {
      const isOffer = isOfferCartItem(item);
      const isFree = isOffer && Number(item.price || 0) <= 0;
      const itemSoldOut = isCartItemSoldOut(item);
      const pricing = resolveCartLinePricing(item);
      const amt = pricing.lineTotal;
      return `
            <div class="cart-bill-line">
              <div>
                <div class="cart-bill-item-name">${esc(item.name)} × ${item.quantity}${isFree ? ' <span class="cart-gift-pill">FREE</span>' : (isOffer ? ' <span class="cart-gift-pill">OFFER</span>' : (pricing.bulkApplied ? ` <span class="bulk-discount-pill">${esc(pricing.discountPercent)}% BULK OFF</span>` : ''))}${itemSoldOut ? ' <span class="cart-soldout-pill">Sold Out</span>' : ''}</div>
                <div class="cart-bill-item-meta">${esc([item.variant, item.color !== 'Standard' ? item.color : '', item.texture !== 'Standard Stock' ? item.texture : ''].filter(Boolean).join(' · ') || item.modeLabel)}</div>
              </div>
              <span>${pricing.bulkApplied && pricing.regularTotal > amt ? `<s class="price-strike" style="margin-right:6px">${esc(formatINR(pricing.regularTotal))}</s>` : ''}${isFree ? 'FREE' : formatINR(amt)}</span>
            </div>`;
    }).join('')}
        </div>
        <div class="cart-bill-totals">
          <div class="cart-summary-row"><span>Subtotal</span><span>${formatINR(subtotal)}</span></div>
          ${discount > 0 ? `<div class="cart-summary-row cart-summary-discount"><span>Coupon (${esc(couponEval.code)})</span><span>−${formatINR(discount)}</span></div>` : ''}
          <div class="cart-summary-row cart-summary-muted"><span>Shipping${requiresCheckoutForm && shipInfo.freeAbove > 0 && shipInfo.unlocked ? ' <span class="cart-gift-pill">FREE ₹' + esc(shipInfo.freeAbove) + '+</span>' : ''}</span><span>${requiresCheckoutForm ? (shipping > 0 ? formatINR(shipping) : 'Free') : 'Calculated on WhatsApp'}</span></div>
          <div class="cart-summary-row cart-summary-total"><span>Total Payable</span><span>${formatINR(grandTotal)}</span></div>
        </div>
        ${checkoutShippingBanner}
      </section>`;

    const couponMsgText = state.couponError || (couponEval.ok ? `Coupon ${couponEval.code} applied (−${formatINR(discount)}).` : couponEval.error);
    const couponHtml = `
      <section class="cart-bill-section" aria-label="Payment coupon">
        <h3 class="cart-bill-title" style="margin-bottom:10px">Payment Coupon</h3>
        <div class="cart-coupon-row">
          <input type="text" class="cart-input cart-coupon-input" id="cart-coupon-input" value="${esc(state.couponCode || '')}" placeholder="Enter coupon code" autocomplete="off" />
          <button type="button" class="btn btn-secondary btn-sm" id="cart-coupon-apply"${couponEval.ok ? ' hidden' : ''}>Apply</button>
          <button type="button" class="btn btn-secondary btn-sm" id="cart-coupon-clear"${state.couponCode ? '' : ' hidden'}>Remove</button>
        </div>
        <p class="cart-coupon-msg${state.couponError || (state.couponCode && !couponEval.ok) ? ' is-error' : ''}" id="cart-coupon-msg"${couponMsgText ? '' : ' hidden'}>${esc(couponMsgText || '')}</p>
      </section>`;

    if (step === 1) {
      els.cartBody.innerHTML = itemsHtml + giftCardHtml;
    } else if (step === 2) {
      els.cartBody.innerHTML = formHtml;
    } else {
      els.cartBody.innerHTML = deliverySummaryHtml + billHtml + couponHtml;
    }

    const soldOutItems = getUnavailableCartItems();
    const hasSoldOut = soldOutItems.length > 0;
    const effectiveCheckoutError = state.checkoutError
      || (hasSoldOut ? `Remove unavailable item${soldOutItems.length > 1 ? 's' : ''} (${soldOutItems.map((i) => i.name).join(', ')}) to continue checkout.` : '');
    setCheckoutError(effectiveCheckoutError);

    const summaryBox = $('cart-footer-summary');
    if (summaryBox) summaryBox.hidden = step === 2;
    if (els.cartSubtotalRow) els.cartSubtotalRow.hidden = step !== 1;
    if (els.cartTotalRow) els.cartTotalRow.hidden = step !== 3;
    els.cartSubtotal.textContent = formatINR(subtotal);
    els.cartTotal.textContent = formatINR(grandTotal);

    if (els.cartBackBtn) {
      els.cartBackBtn.hidden = step === 1;
      els.cartBackBtn.disabled = state.checkoutBusy;
    }
    if (els.cartNextBtn) {
      els.cartNextBtn.hidden = step === 3;
      els.cartNextBtn.disabled = hasSoldOut;
      els.cartNextBtn.textContent = step === 1 ? 'Continue to Details →' : 'Continue to Bill & Pay →';
    }
    els.cartProceedBtn.hidden = step !== 3;
    els.cartProceedBtn.disabled = state.checkoutBusy || hasSoldOut;

    if (step === 1) {
      if ($('cart-checkout-note')) $('cart-checkout-note').textContent = 'Next: enter delivery details, then review bill & apply coupons.';
    } else if (step === 2) {
      if ($('cart-checkout-note')) $('cart-checkout-note').textContent = 'Step 3 lets you review your bill, apply coupon codes, and pay.';
    } else if (qaEnabled) {
      els.cartProceedBtn.innerHTML = state.checkoutBusy
        ? '<span>Confirming QA Order…</span>'
        : `<span>Confirm Order (QA · ${formatINR(grandTotal)})</span><span aria-hidden="true">→</span>`;
      if ($('cart-checkout-note')) {
        $('cart-checkout-note').textContent = 'QA Mode is ON: confirms order directly to OMS without opening the payment gateway.';
      }
    } else if (rzpEnabled) {
      els.cartProceedBtn.innerHTML = state.checkoutBusy
        ? '<span>Opening Razorpay…</span>'
        : `<span>Pay ${formatINR(grandTotal)}</span><span aria-hidden="true">→</span>`;
      if ($('cart-checkout-note')) {
        $('cart-checkout-note').textContent = 'Secure checkout via Razorpay (UPI, Cards, Netbanking).';
      }
    } else {
      els.cartProceedBtn.innerHTML = '<span>Proceed via WhatsApp</span><span aria-hidden="true">↗</span>';
      if ($('cart-checkout-note')) {
        $('cart-checkout-note').textContent = 'Sends your itemized bill & coupon to our business WhatsApp.';
      }
    }
  }

  function validateCustomerDetails() {
    const c = state.customer || {};
    const name = String(c.name || '').trim();
    const phone = String(c.phone || '').replace(/[^\d+]/g, '');
    const email = String(c.email || '').trim();
    const address = String(c.address || '').trim();
    const city = String(c.city || '').trim();
    const stateName = String(c.state || '').trim();
    const pincode = String(c.pincode || '').trim();

    if (!name) return { ok: false, field: 'chk-name', error: 'Please enter your full name.' };
    if (phone.replace(/\D/g, '').length < 10) return { ok: false, field: 'chk-phone', error: 'Please enter a valid 10-digit phone number.' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, field: 'chk-email', error: 'Please enter a valid email address.' };
    if (!address) return { ok: false, field: 'chk-address', error: 'Please enter your street address.' };
    if (!city) return { ok: false, field: 'chk-city', error: 'Please enter your city.' };
    if (!stateName) return { ok: false, field: 'chk-state', error: 'Please enter your state.' };
    if (!/^\d{6}$/.test(pincode)) return { ok: false, field: 'chk-pincode', error: 'Please enter a valid 6-digit PIN code.' };

    return {
      ok: true,
      customer: { name, phone, email, address, city, state: stateName, pincode, notes: String(c.notes || '').trim() },
    };
  }

  function ensureRazorpayLoaded() {
    if (typeof window.Razorpay === 'function') return Promise.resolve();
    return new Promise((resolve, reject) => {
      const existing = document.querySelector('script[src*="checkout.razorpay.com"]');
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error('Could not load Razorpay Checkout script.')), { once: true });
        setTimeout(() => {
          if (typeof window.Razorpay === 'function') resolve();
          else reject(new Error('Razorpay Checkout script failed to load. Please reload and try again.'));
        }, 4000);
        return;
      }
      const s = document.createElement('script');
      s.src = 'https://checkout.razorpay.com/v1/checkout.js';
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('Could not load Razorpay Checkout script.'));
      document.head.appendChild(s);
    });
  }

  function validateCartForCheckout() {
    const check = validateCustomerDetails();
    if (check.ok) return check.customer;
    setCheckoutError(check.error);
    showToast(check.error);
    const badEl = $(check.field);
    if (badEl) {
      badEl.focus();
      badEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    return null;
  }

  function buildOrderRequestPayload(customer) {
    return {
      items: state.cart.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
        color: i.color,
        texture: i.texture,
        variant: i.variant || '',
        isFreeGift: Boolean(i.isFreeGift),
        isCartOffer: Boolean(i.isCartOffer),
        offerRuleId: String(i.offerRuleId || ''),
      })),
      customer,
      couponCode: state.couponCode || '',
    };
  }

  async function postOrderJson(url, payload, fallbackMsg) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const rawText = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
    if (!res.ok || !parsed || !parsed.ok) {
      throw new Error((parsed && parsed.error) || `${fallbackMsg} (HTTP ${res.status}).`);
    }
    return parsed;
  }

  function completeConfirmedOrder(order, toastMessage) {
    state.cart = [];
    state.couponCode = '';
    state.couponError = '';
    saveCart();
    state.lastPaidOrder = order;
    state.checkoutBusy = false;
    state.checkoutError = '';
    renderCart();
    showToast(toastMessage);
  }

  async function submitQaCheckout() {
    if (!state.cart.length || state.checkoutBusy) return;
    const customer = validateCartForCheckout();
    if (!customer) return;

    setCheckoutError('');
    state.checkoutBusy = true;
    renderCart();

    try {
      const qaPayload = await postOrderJson(
        '/api/orders/qa',
        buildOrderRequestPayload(customer),
        'Unable to confirm QA order'
      );
      completeConfirmedOrder(qaPayload.order, `QA Order ${qaPayload.order.receipt} confirmed in OMS!`);
    } catch (err) {
      state.checkoutBusy = false;
      const msg = err.message || 'Unable to confirm QA order.';
      setCheckoutError(msg);
      renderCart();
      showToast(msg);
    }
  }

  async function startRazorpayCheckout() {
    if (!state.cart.length || state.checkoutBusy) return;
    const customer = validateCartForCheckout();
    if (!customer) return;

    setCheckoutError('');
    state.checkoutBusy = true;
    renderCart();

    try {
      await ensureRazorpayLoaded();
      if (typeof window.Razorpay !== 'function') {
        throw new Error('Razorpay checkout script failed to load. Please check your connection and reload.');
      }

      const orderPayload = await postOrderJson(
        '/api/orders',
        buildOrderRequestPayload(customer),
        'Checkout error'
      );

      const rzp = new window.Razorpay({
        key: orderPayload.key_id,
        amount: orderPayload.amount,
        currency: orderPayload.currency || 'INR',
        name: orderPayload.brand_name || DATA.settings.brandName || 'Halftoned.in',
        description: `Order ${orderPayload.receipt}`,
        order_id: orderPayload.order_id,
        prefill: {
          name: customer.name,
          email: customer.email,
          contact: customer.phone,
        },
        notes: {
          receipt: orderPayload.receipt,
          pincode: customer.pincode,
        },
        theme: { color: '#111111' },
        modal: {
          ondismiss: () => {
            state.checkoutBusy = false;
            setCheckoutError('Payment cancelled. You can try again anytime.');
            renderCart();
            showToast('Payment cancelled');
          },
        },
        handler: async (paymentResp) => {
          try {
            const verified = await postOrderJson(
              '/api/orders/verify',
              {
                razorpay_order_id: paymentResp.razorpay_order_id,
                razorpay_payment_id: paymentResp.razorpay_payment_id,
                razorpay_signature: paymentResp.razorpay_signature,
              },
              'Payment received, but verification failed'
            );
            completeConfirmedOrder(verified.order, 'Payment successful! Order confirmed.');
          } catch (verifyErr) {
            state.checkoutBusy = false;
            setCheckoutError(verifyErr.message);
            renderCart();
          }
        },
      });

      rzp.on('payment.failed', (resp) => {
        state.checkoutBusy = false;
        const desc = resp && resp.error && resp.error.description ? resp.error.description : 'Payment was not completed.';
        setCheckoutError(desc);
        renderCart();
      });

      rzp.open();
    } catch (err) {
      state.checkoutBusy = false;
      const msg = err.message || 'Unable to start Razorpay checkout.';
      setCheckoutError(msg);
      renderCart();
      showToast(msg);
    }
  }

  function goToCartStep(targetStep) {
    if (!state.cart.length) return;
    const next = Math.min(3, Math.max(1, Number(targetStep) || 1));
    if (next > 1 && getSoldOutCartItems().length > 0) {
      state.cartStep = 1;
      renderCart();
      showToast('Remove sold out item(s) from cart to continue.');
      return;
    }
    if (next === 3 && (isRazorpayEnabled() || isQaMode())) {
      const check = validateCustomerDetails();
      if (!check.ok) {
        state.cartStep = 2;
        state.checkoutError = check.error;
        renderCart();
        showToast(check.error);
        const badEl = $(check.field);
        if (badEl) {
          badEl.focus();
          badEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
        return;
      }
    }
    state.checkoutError = '';
    state.cartStep = next;
    renderCart();
    els.cartBody.scrollTop = 0;
  }

  function openCart() {
    state.checkoutError = '';
    state.cartStep = 1;
    if (state.cart.length) state.lastPaidOrder = null;
    renderCart();
    els.cartBody.scrollTop = 0;
    els.cartOverlay.classList.add('is-open');
    els.cartOverlay.setAttribute('aria-hidden', 'false');
    els.body.classList.add('no-scroll');
    els.cartCloseBtn.focus({ preventScroll: true });
  }

  function closeCart() {
    els.cartOverlay.classList.remove('is-open');
    els.cartOverlay.setAttribute('aria-hidden', 'true');
    els.body.classList.remove('no-scroll');
  }

  function buildWhatsAppOrderMessage() {
    const brandName = DATA.settings.brandName || 'Halftoned.in';
    const lines = [`Hello ${brandName}! I would like to place an order:`, ''];
    let grandTotal = 0;

    state.cart.forEach((item, index) => {
      const pricing = resolveCartLinePricing(item);
      const isOffer = isOfferCartItem(item);
      const isFree = isOffer && Number(item.price || 0) <= 0;
      const subtotal = pricing.lineTotal;
      grandTotal += subtotal;
      lines.push(`${index + 1}. ${item.name} (${item.modeLabel})${isFree ? ' [FREE GIFT]' : (pricing.bulkApplied ? ` [BULK ${pricing.discountPercent}% OFF]` : '')}`);
      if (item.variant) lines.push(`   • ${item.variantLabel || 'Option'}: ${item.variant}`);
      if (item.color && item.color !== 'Standard') lines.push(`   • Colour: ${item.color}`);
      if (item.texture && item.texture !== 'Standard Stock') lines.push(`   • Texture: ${item.texture}`);
      lines.push(`   • Quantity: ${item.quantity} × ${isFree ? 'FREE (₹0)' : formatINR(pricing.unitPrice)} = ${isFree ? 'FREE (₹0)' : formatINR(subtotal)}`);
      lines.push('');
    });

    const couponEval = state.couponCode ? computeCouponDiscount(state.couponCode, grandTotal) : { ok: false, discount: 0 };
    if (couponEval.ok && couponEval.discount > 0) {
      lines.push(`Subtotal: ${formatINR(grandTotal)}`);
      lines.push(`Coupon (${couponEval.code}): -${formatINR(couponEval.discount)}`);
      grandTotal = Math.max(0, grandTotal - couponEval.discount);
    }
    lines.push(`Order Total: ${formatINR(grandTotal)}`);
    const c = state.customer || {};
    if (c.name || c.phone || c.address) {
      lines.push('', 'Delivery Details:');
      if (c.name) lines.push(`Name: ${c.name}`);
      if (c.phone) lines.push(`Phone: ${c.phone}`);
      if (c.email) lines.push(`Email: ${c.email}`);
      const addr = [c.address, c.city, c.state, c.pincode].filter((v) => String(v || '').trim()).join(', ');
      if (addr) lines.push(`Address: ${addr}`);
      if (c.notes) lines.push(`Note: ${c.notes}`);
    }
    lines.push('', 'Please share the shipping total and Razorpay payment link to confirm my order.');
    return lines.join('\n');
  }

  /* ------------------------------------------------------------------------
     Info dialog
     ------------------------------------------------------------------------ */
  function openInfoModal(key) {
    const data = (DATA.infoContent && DATA.infoContent[key]) || null;
    if (!data && key !== 'bulk-quote' && key !== 'contact') return;
    $('info-modal-kicker').textContent = (data && data.kicker) || '';
    $('info-modal-title').textContent = (data && data.title) || '';

    if (key === 'bulk-quote') {
      const hs = DATA.homeSections || {};
      const prodOptions = (Array.isArray(DATA.products) ? DATA.products : [])
        .map((p) => {
          const pPrice = getDefaultProductPrice(p);
          return `<option value="${esc(p.id)}">${esc(p.name)}${pPrice > 0 ? ` (${esc(formatINR(pPrice))})` : ''}</option>`;
        })
        .join('');
      $('info-modal-kicker').textContent = hs.bulkKicker || 'Bulk · Corporate · Party Orders';
      $('info-modal-title').textContent = 'Request a Bulk Quote';
      els.infoModalContent.innerHTML = `
        <p>${esc(hs.bulkDesc || 'Share your requirements below and we will email a custom studio quote to you promptly.')}</p>
        <form class="bulk-quote-form" id="bulk-quote-form">
          <div class="bulk-quote-field">
            <label for="bq-name">Your Name *</label>
            <input class="track-input" id="bq-name" required placeholder="Full name" />
          </div>
          <div class="bulk-quote-field">
            <label for="bq-phone">Phone Number *</label>
            <input class="track-input" id="bq-phone" type="tel" required placeholder="+91 98400 00000" />
          </div>
          <div class="bulk-quote-field">
            <label for="bq-email">Email Address</label>
            <input class="track-input" id="bq-email" type="email" placeholder="you@example.com" />
          </div>
          <div class="bulk-quote-field">
            <label for="bq-org">Company / Event Name</label>
            <input class="track-input" id="bq-org" placeholder="Corporate gift / Wedding / Party" />
          </div>
          <div class="bulk-quote-field">
            <label for="bq-qty">Quantity Needed *</label>
            <input class="track-input" id="bq-qty" type="number" min="1" required placeholder="e.g. 50" />
          </div>
          <div class="bulk-quote-field">
            <label for="bq-product">Select Product *</label>
            <select class="track-input" id="bq-product" required>
              ${prodOptions}
              <option value="custom">Custom / Customer Product (Specify below)</option>
            </select>
          </div>
          <div class="bulk-quote-field is-full" id="bq-custom-product-wrap" hidden>
            <label for="bq-custom-product">Your Custom Product Details *</label>
            <input class="track-input" id="bq-custom-product" placeholder="Describe your custom notebook, calendar, box, or size requirement" />
          </div>
          <div class="bulk-quote-field is-full">
            <label for="bq-ref-image">Image Reference (optional · max 5 MB)</label>
            <div class="bulk-quote-upload-wrap">
              <input class="track-input" id="bq-ref-image" type="file" accept="image/*" />
              <div class="bulk-quote-preview" id="bq-ref-preview" hidden>
                <img id="bq-ref-thumb" src="" alt="Reference preview" />
                <span id="bq-ref-name"></span>
                <button type="button" class="btn btn-secondary btn-sm" id="bq-ref-clear">Remove</button>
              </div>
            </div>
          </div>
          <div class="bulk-quote-field is-full">
            <label for="bq-notes">Customisation / Printing Notes</label>
            <textarea class="track-input" id="bq-notes" rows="3" placeholder="Screen-print logo colours, GSM, delivery date, city..."></textarea>
          </div>
          <div class="bulk-quote-status" id="bq-status-msg" hidden></div>
          <div class="bulk-quote-actions">
            <button type="submit" class="btn btn-primary" id="bq-submit-btn">Submit Quote Request →</button>
          </div>
        </form>`;
    } else if (key === 'contact') {
      const s = DATA.settings || {};
      const waNum = getWhatsappNumber();
      $('info-modal-kicker').textContent = 'Pressroom & Desk';
      $('info-modal-title').textContent = `Contact ${s.brandName || 'Halftoned.in'}`;
      els.infoModalContent.innerHTML = `
        <p>Reach our Choolaimedu pressroom team directly for bulk quotes, custom branding, or retail questions.</p>
        <div class="track-meta-grid" style="margin:14px 0 18px">
          ${s.addressLine1 ? `<div><span>Studio</span><strong>${esc(s.addressLine1)}${s.addressLine2 ? `, ${esc(s.addressLine2)}` : ''}</strong></div>` : ''}
          <div><span>WhatsApp</span><strong>${esc(formatWhatsappDisplay(waNum))}</strong></div>
          ${s.email ? `<div><span>Email</span><strong>${esc(s.email)}</strong></div>` : ''}
        </div>
        <div class="track-actions">
          <a href="${esc(whatsappUrl(`Hi ${s.brandName || 'Halftoned.in'}, I would like to get in touch regarding stationery / bulk orders.`))}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">Chat on WhatsApp ↗</a>
          ${s.email ? `<a href="mailto:${esc(s.email)}" class="btn btn-secondary">Email Us ↗</a>` : ''}
        </div>`;
    } else if (key === 'track') {
      els.infoModalContent.innerHTML = `
        <p>${formatInline(data.description || '')}</p>
        <form class="track-form" id="track-order-form">
          <input type="text" class="track-input" id="track-order-input" placeholder="${esc(data.placeholder || 'e.g. HT-20261204-123')}" required />
          <button type="submit" class="btn btn-primary" id="track-submit-btn">${esc(data.buttonLabel || 'Track Order')}</button>
        </form>
        <div class="track-result" id="track-order-result" hidden></div>`;
    } else if (Array.isArray(data.paragraphs)) {
      els.infoModalContent.innerHTML = data.paragraphs
        .filter((p) => String(p).trim())
        .map((p) => `<p>${formatInline(p)}</p>`)
        .join('');
    } else {
      els.infoModalContent.innerHTML = data.html || '';
    }

    els.infoModal.classList.add('is-open');
    els.infoModal.setAttribute('aria-hidden', 'false');
    els.body.classList.add('no-scroll');
    els.infoModalClose.focus({ preventScroll: true });
  }

  function closeInfoModal() {
    els.infoModal.classList.remove('is-open');
    els.infoModal.setAttribute('aria-hidden', 'true');
    els.body.classList.remove('no-scroll');
  }

  const DEFAULT_PACKED_SLIDES = [
    {
      id: 'photo-1503694978374-8a2fa686963a',
      alt: 'Rigid kraft backing board protection',
      caption: '01 · Rigid 600 GSM Kraft backing board prevents bending in transit',
    },
    {
      id: 'photo-1543168256-4ae2229821f1',
      alt: 'Moisture-sealed stationery sleeve',
      caption: '02 · Sealed inner wrap shields screen-printed inks & cotton fibers',
    },
    {
      id: 'photo-1513077202514-c511b41bd4c7',
      alt: 'Studio dispatch box with A6 parcel sticker',
      caption: '03 · Cushioned flat-pack box finished with our studio dispatch label',
    },
  ];

  function getPackedSlides() {
    const pg = DATA.packedGuide || {};
    const slides = Array.isArray(pg.slides) && pg.slides.length ? pg.slides : DEFAULT_PACKED_SLIDES;
    return slides.filter((s) => s && (resolveImage(s, 1200) || String(s.caption || '').trim()));
  }

  function goToPackedSlide(index) {
    if (!els.packedTrack || !els.packedDots || !els.packedCounter) return;
    const slides = getPackedSlides();
    const total = Math.max(1, slides.length);
    state.packedIdx = (index + total) % total;
    els.packedTrack.style.transform = `translate3d(-${state.packedIdx * 100}%, 0, 0)`;
    els.packedCounter.textContent = `${state.packedIdx + 1} / ${total}`;
    els.packedTrack.querySelectorAll('.carousel-slide').forEach((s, i) => s.classList.toggle('is-current', i === state.packedIdx));
    els.packedDots.querySelectorAll('.carousel-dot').forEach((d, i) => {
      d.classList.toggle('is-active', i === state.packedIdx);
      d.setAttribute('aria-selected', String(i === state.packedIdx));
    });
    const capEl = $('packed-slide-caption');
    if (capEl) capEl.textContent = (slides[state.packedIdx] && slides[state.packedIdx].caption) || '';
  }

  function openPackedModal() {
    if (!els.packedModal || DATA.settings.showHowItsPacked === false) return;
    const pg = DATA.packedGuide || {};
    const slides = getPackedSlides();
    if ($('packed-modal-kicker')) $('packed-modal-kicker').textContent = pg.kicker || 'Studio Packaging · Safe Dispatch';
    if ($('packed-modal-title')) $('packed-modal-title').textContent = pg.title || 'How It’s Packed';
    if ($('packed-modal-desc')) {
      $('packed-modal-desc').textContent =
        pg.description || 'Every Halftoned.in order is wrapped by hand in Choolaimedu so crisp edges and archival prints arrive spotless.';
    }

    els.packedTrack.innerHTML = (slides.length ? slides : [{ id: '', alt: 'Studio packaging', caption: '' }])
      .map((im, idx) => {
        const src = resolveImage(im, 1200);
        return `
          <div class="carousel-slide">
            ${src ? `<img src="${esc(src)}" alt="${esc(im.alt || `Packing step ${idx + 1}`)}" loading="${idx === 0 ? 'eager' : 'lazy'}" decoding="async" draggable="false" />` : '<div class="media-img media-img-empty" style="width:100%;height:100%"></div>'}
            <span class="carousel-slide-caption">${pad2(idx + 1)} · ${esc(im.caption || '')}</span>
          </div>`;
      })
      .join('');

    els.packedDots.innerHTML = slides
      .map((_, idx) => `<button type="button" class="carousel-dot" role="tab" aria-label="View packing step ${idx + 1}" data-packed-slide-idx="${idx}"></button>`)
      .join('');

    goToPackedSlide(0);
    els.packedModal.classList.add('is-open');
    els.packedModal.setAttribute('aria-hidden', 'false');
    els.body.classList.add('no-scroll');
    if (els.packedModalClose) els.packedModalClose.focus({ preventScroll: true });
  }

  function closePackedModal() {
    if (!els.packedModal) return;
    els.packedModal.classList.remove('is-open');
    els.packedModal.setAttribute('aria-hidden', 'true');
    els.body.classList.remove('no-scroll');
  }

  /* ------------------------------------------------------------------------
     Delegated shell events (survive re-rendering of header/footer)
     ------------------------------------------------------------------------ */
  document.addEventListener('click', (e) => {
    const modeBtn = e.target.closest('[data-mode-select]');
    if (modeBtn) {
      setMode(modeBtn.dataset.modeSelect);
      return;
    }

    if (e.target.closest('#search-toggle-btn')) {
      if (isSearchOpen()) closeSearch();
      else openSearch();
      return;
    }

    if (e.target.closest('#header-search-close')) {
      closeSearch();
      $('search-toggle-btn').focus({ preventScroll: true });
      return;
    }

    const searchItem = e.target.closest('[data-search-product-id]');
    if (searchItem) {
      const productId = searchItem.dataset.searchProductId;
      closeSearch();
      openProductModal(productId);
      return;
    }

    if (isSearchOpen() && !e.target.closest('#header-search')) {
      closeSearch();
    }

    if (e.target.closest('#cart-open-btn')) {
      openCart();
      return;
    }

    const footerModeBtn = e.target.closest('[data-footer-mode]');
    if (footerModeBtn) {
      setMode(footerModeBtn.dataset.footerMode);
      if (PAGE === 'about') {
        window.location.href = '/shop';
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    const revPhotoBtn = e.target.closest('[data-review-photo]');
    if (revPhotoBtn) {
      $('info-modal-kicker').textContent = 'Customer review photo';
      $('info-modal-title').textContent = revPhotoBtn.dataset.reviewCaption || 'Customer impression';
      els.infoModalContent.innerHTML = `<img class="review-lightbox-img" src="${esc(revPhotoBtn.dataset.reviewPhoto)}" alt="${esc(revPhotoBtn.dataset.reviewCaption || 'Review photo')}" />`;
      els.infoModal.classList.add('is-open');
      els.infoModal.setAttribute('aria-hidden', 'false');
      els.body.classList.add('no-scroll');
      els.infoModalClose.focus({ preventScroll: true });
      return;
    }

    const packedBtn = e.target.closest('[data-open-packed]');
    if (packedBtn) {
      openPackedModal();
      return;
    }

    if (e.target.closest('#home-reviews-prev')) {
      stepHomeReview(-1);
      return;
    }

    if (e.target.closest('#home-reviews-next')) {
      stepHomeReview(1);
      return;
    }

    if (e.target.closest('#packed-modal-close') || e.target === els.packedModal) {
      closePackedModal();
      return;
    }

    if (e.target.closest('#packed-carousel-prev')) {
      goToPackedSlide(state.packedIdx - 1);
      return;
    }

    if (e.target.closest('#packed-carousel-next')) {
      goToPackedSlide(state.packedIdx + 1);
      return;
    }

    const packedDot = e.target.closest('[data-packed-slide-idx]');
    if (packedDot) {
      goToPackedSlide(Number(packedDot.dataset.packedSlideIdx));
      return;
    }

    const infoBtn = e.target.closest('[data-info-modal]');
    if (infoBtn) {
      openInfoModal(infoBtn.dataset.infoModal);
      return;
    }

    if (e.target.closest('#bulk-quote-btn')) {
      openInfoModal('bulk-quote');
      return;
    }

    if (e.target.closest('#bulk-contact-btn')) {
      openInfoModal('contact');
      return;
    }

    if (e.target.closest('#cart-coupon-apply')) {
      const code = ($('cart-coupon-input')?.value || '').trim().toUpperCase();
      const subtotal = state.cart.reduce((s, item) => s + resolveCartLinePricing(item).lineTotal, 0);
      if (!code) {
        state.couponError = 'Enter a coupon code.';
        renderCart();
        return;
      }
      fetch('/api/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, subtotal }),
      })
        .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
        .then(({ ok, d }) => {
          if (!ok || !d?.ok) {
            state.couponCode = '';
            state.appliedCoupon = null;
            state.couponError = d?.error || 'Invalid coupon code.';
          } else {
            state.couponCode = d.coupon.code;
            state.appliedCoupon = d.coupon;
            state.couponError = '';
          }
          renderCart();
        })
        .catch(() => {
          state.couponError = 'Could not validate coupon right now.';
          renderCart();
        });
      return;
    }

    if (e.target.closest('#cart-coupon-clear')) {
      state.couponCode = '';
      state.appliedCoupon = null;
      state.couponError = '';
      renderCart();
      return;
    }

    const stepTrigger = e.target.closest('[data-cart-step]');
    if (stepTrigger) {
      goToCartStep(Number(stepTrigger.dataset.cartStep));
      return;
    }

    const blogProdCard = e.target.closest('#blog-post-related-grid [data-product-id]');
    if (blogProdCard) {
      openProductModal(blogProdCard.dataset.productId);
      return;
    }

    const blogTopicFilterBtn = e.target.closest('[data-blog-topic-filter]');
    if (blogTopicFilterBtn && PAGE === 'blogs') {
      e.preventDefault();
      const nextTopic = blogTopicFilterBtn.dataset.blogTopicFilter || 'all';
      state.blogTopic = nextTopic;
      const href = blogTopicHref(nextTopic);
      history.pushState({ blogTopic: nextTopic }, '', href);
      renderBlogsPage();
      const grid = $('blogs-grid');
      if (grid) grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  document.addEventListener('input', (e) => {
    if (e.target.id === 'header-search-input') {
      renderSearchResults();
      return;
    }
    if (e.target.id === 'blogs-search-input' && PAGE === 'blogs') {
      state.blogQuery = e.target.value;
      renderBlogsPage();
    }
  });

  document.addEventListener('submit', async (e) => {
    if (e.target.id === 'blogs-header-search-form') {
      e.preventDefault();
      const inputEl = $('blogs-search-input');
      const raw = (inputEl && inputEl.value ? inputEl.value : '').trim();
      if (PAGE === 'blogs') {
        state.blogQuery = raw;
        renderBlogsPage();
        const grid = $('blogs-grid');
        if (grid) grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.location.href = raw ? `/blogs?q=${encodeURIComponent(raw)}` : '/blogs';
      }
      return;
    }
    if (e.target.id !== 'header-search-form') return;
    e.preventDefault();
    const first = document.querySelector('[data-search-product-id]');
    if (first) first.click();
  });

  if (els.productGrid) {
    els.productGrid.addEventListener('click', (e) => {
      const card = e.target.closest('[data-product-id]');
      if (card) openProductModal(card.dataset.productId);
    });

    els.productGrid.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const card = e.target.closest('[data-product-id]');
      if (card) {
        e.preventDefault();
        openProductModal(card.dataset.productId);
      }
    });
  }

  document.addEventListener('halftoned:open-packed', () => openPackedModal());

  const homeReviewsWrap = $('home-reviews-wrap');
  const homeReviewsGrid = $('home-reviews-grid');
  if (homeReviewsWrap) {
    homeReviewsWrap.addEventListener('pointerenter', () => { homeReviewPaused = true; });
    homeReviewsWrap.addEventListener('pointerleave', () => { homeReviewPaused = false; });
    homeReviewsWrap.addEventListener('focusin', () => { homeReviewPaused = true; });
    homeReviewsWrap.addEventListener('focusout', () => { homeReviewPaused = false; });
  }
  if (homeReviewsGrid) {
    const openFromNotif = (card) => {
      if (card.dataset.slot === 'left') {
        stepHomeReview(-1);
        return;
      }
      if (card.dataset.slot === 'right') {
        stepHomeReview(1);
        return;
      }
      openProductModal(card.dataset.reviewProductId);
      requestAnimationFrame(() => {
        if (els.modalReviewsSection) {
          els.modalScrollBody.scrollTo({ top: els.modalReviewsSection.offsetTop, behavior: 'smooth' });
        }
      });
    };
    homeReviewsGrid.addEventListener('click', (e) => {
      const card = e.target.closest('[data-review-product-id]');
      if (card) openFromNotif(card);
    });
    homeReviewsGrid.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const card = e.target.closest('[data-review-product-id]');
      if (card) {
        e.preventDefault();
        openFromNotif(card);
      }
    });
    let swipeStartX = 0;
    let swipeStartY = 0;
    homeReviewsGrid.addEventListener('touchstart', (e) => {
      const t = e.touches && e.touches[0];
      if (!t) return;
      swipeStartX = t.clientX;
      swipeStartY = t.clientY;
    }, { passive: true });
    homeReviewsGrid.addEventListener('touchend', (e) => {
      const t = e.changedTouches && e.changedTouches[0];
      if (!t || !swipeStartX) return;
      const dx = t.clientX - swipeStartX;
      const dy = t.clientY - swipeStartY;
      swipeStartX = 0;
      swipeStartY = 0;
      if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy)) {
        stepHomeReview(dx < 0 ? 1 : -1);
      }
    }, { passive: true });
  }

  els.modalCloseBtn.addEventListener('click', closeProductModal);
  els.modalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.modalBackdrop) closeProductModal();
  });

  $('carousel-prev').addEventListener('click', () => goToSlide(state.carouselIdx - 1));
  $('carousel-next').addEventListener('click', () => goToSlide(state.carouselIdx + 1));
  els.carouselDots.addEventListener('click', (e) => {
    const dot = e.target.closest('[data-slide-idx]');
    if (dot) goToSlide(Number(dot.dataset.slideIdx));
  });

  if (els.variantOptions) {
    els.variantOptions.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-variant-idx]');
      if (!btn) return;
      state.selectedVariantIdx = Number(btn.dataset.variantIdx);
      state.selectedColorIdx = 0;
      state.selectedTextureIdx = 0;
      renderModalVariantContent();
    });
  }

  els.colorOptions.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-color-idx]');
    if (!btn) return;
    state.selectedColorIdx = Number(btn.dataset.colorIdx);
    renderModalVariants();
  });

  els.textureOptions.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-texture-idx]');
    if (!btn) return;
    state.selectedTextureIdx = Number(btn.dataset.textureIdx);
    renderModalVariants();
  });

  $('qty-decrease').addEventListener('click', () => {
    if (isVariantSelectionSoldOut(state.activeProduct, getActiveProductVariant(state.activeProduct))) return;
    if (state.quantity > 1) {
      state.quantity -= 1;
      updateModalPurchaseUI();
    }
  });

  $('qty-increase').addEventListener('click', () => {
    if (isVariantSelectionSoldOut(state.activeProduct, getActiveProductVariant(state.activeProduct))) return;
    if (state.quantity < 99) {
      state.quantity += 1;
      updateModalPurchaseUI();
    }
  });

  if ($('modal-bulk-tiers')) {
    $('modal-bulk-tiers').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-bulk-qty]');
      if (!btn || !state.activeProduct) return;
      const activeVar = getActiveProductVariant(state.activeProduct);
      if (getSelectionAvailability(state.activeProduct, activeVar) !== 'available') return;
      const bulk = getBulkDiscountInfo(state.activeProduct, getActiveUnitPrice(state.activeProduct), state.quantity, activeVar);
      if (!bulk.enabled) return;
      const tierQty = Math.max(2, Number(btn.dataset.bulkQty || bulk.minQty));
      state.quantity = bulk.applied && bulk.minQty === tierQty && state.quantity === tierQty ? 1 : tierQty;
      updateModalPurchaseUI();
    });
  }

  $('modal-add-to-cart').addEventListener('click', addCurrentProductToCart);

  $('jump-to-reviews-btn').addEventListener('click', () => {
    els.modalScrollBody.scrollTo({ top: els.modalReviewsSection.offsetTop, behavior: 'smooth' });
  });

  if (els.modalSuggestedGrid) {
    els.modalSuggestedGrid.addEventListener('click', (e) => {
      const card = e.target.closest('[data-modal-suggest-id]');
      if (!card) return;
      openProductModal(card.dataset.modalSuggestId);
    });
  }

  els.cartCloseBtn.addEventListener('click', closeCart);
  els.cartOverlay.addEventListener('click', (e) => {
    if (e.target === els.cartOverlay) closeCart();
  });

  els.cartBody.addEventListener('input', (e) => {
    const field = e.target.dataset.custField;
    if (!field) return;
    state.customer[field] = e.target.value;
    saveCustomer(state.customer);
    if (state.checkoutError) setCheckoutError('');
  });

  els.cartBody.addEventListener('click', (e) => {
    if (e.target.closest('#cart-confirmed-done')) {
      state.lastPaidOrder = null;
      closeCart();
      return;
    }

    const claimRuleBtn = e.target.closest('[data-claim-offer-rule]');
    if (claimRuleBtn) {
      if (claimCartSuggestionToCart(claimRuleBtn.dataset.claimOfferRule)) renderCart();
      return;
    }

    const quickAdd = e.target.closest('[data-cart-quick-add]');
    if (quickAdd) {
      quickAddProductToCart(quickAdd.dataset.cartQuickAdd);
      return;
    }

    const dec = e.target.closest('[data-cart-dec]');
    const inc = e.target.closest('[data-cart-inc]');
    const rem = e.target.closest('[data-cart-remove]');

    if (dec) {
      const idx = Number(dec.dataset.cartDec);
      if (state.cart[idx].quantity > 1) state.cart[idx].quantity -= 1;
      else state.cart.splice(idx, 1);
    } else if (inc) {
      state.cart[Number(inc.dataset.cartInc)].quantity += 1;
    } else if (rem) {
      state.cart.splice(Number(rem.dataset.cartRemove), 1);
    } else {
      return;
    }
    saveCart();
    renderCart({ notifyOnRemoval: true });
  });

  if (els.cartBackBtn) {
    els.cartBackBtn.addEventListener('click', () => goToCartStep(state.cartStep - 1));
  }
  if (els.cartNextBtn) {
    els.cartNextBtn.addEventListener('click', () => goToCartStep(state.cartStep + 1));
  }

  els.cartBody.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'cart-coupon-input') {
      e.preventDefault();
      const applyBtn = $('cart-coupon-apply');
      if (applyBtn) applyBtn.click();
    }
  });

  els.cartProceedBtn.addEventListener('click', () => {
    if (!state.cart.length) return;
    if (getSoldOutCartItems().length > 0) {
      showToast('Remove sold out item(s) from cart before checking out.');
      renderCart();
      return;
    }
    if (isQaMode()) {
      submitQaCheckout();
    } else if (isRazorpayEnabled()) {
      startRazorpayCheckout();
    } else {
      window.open(whatsappUrl(buildWhatsAppOrderMessage()), '_blank', 'noopener,noreferrer');
    }
  });

  els.infoModalClose.addEventListener('click', closeInfoModal);
  els.infoModal.addEventListener('click', (e) => {
    if (e.target === els.infoModal) closeInfoModal();
  });

  els.infoModalContent.addEventListener('change', (e) => {
    if (e.target.id === 'bq-product') {
      const wrap = $('bq-custom-product-wrap');
      const customInp = $('bq-custom-product');
      const isCustom = e.target.value === 'custom';
      if (wrap) wrap.hidden = !isCustom;
      if (customInp) customInp.required = isCustom;
    }
    if (e.target.id === 'bq-ref-image') {
      const file = e.target.files && e.target.files[0];
      const preview = $('bq-ref-preview');
      const thumb = $('bq-ref-thumb');
      const nameEl = $('bq-ref-name');
      if (!file || !preview || !thumb || !nameEl) {
        if (preview) preview.hidden = true;
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        showToast('Reference image must be 5 MB or smaller.');
        e.target.value = '';
        preview.hidden = true;
        return;
      }
      nameEl.textContent = file.name;
      const reader = new FileReader();
      reader.onload = () => {
        thumb.src = String(reader.result || '');
        preview.hidden = false;
      };
      reader.readAsDataURL(file);
    }
  });

  els.infoModalContent.addEventListener('click', (e) => {
    if (e.target.id === 'bq-ref-clear') {
      const inp = $('bq-ref-image');
      const prev = $('bq-ref-preview');
      if (inp) inp.value = '';
      if (prev) prev.hidden = true;
      return;
    }
    if (e.target.id === 'bq-done-btn') {
      closeInfoModal();
    }
  });

  els.infoModalContent.addEventListener('submit', async (e) => {
    if (e.target.id === 'bulk-quote-form') {
      e.preventDefault();
      const s = DATA.settings || {};
      const brandName = s.brandName || 'Halftoned.in';
      const name = ($('bq-name')?.value || '').trim();
      const phone = ($('bq-phone')?.value || '').trim();
      const email = ($('bq-email')?.value || '').trim();
      const org = ($('bq-org')?.value || '').trim();
      const qty = ($('bq-qty')?.value || '').trim();
      const productId = ($('bq-product')?.value || '').trim();
      const customProduct = ($('bq-custom-product')?.value || '').trim();
      const notes = ($('bq-notes')?.value || '').trim();
      const fileInp = $('bq-ref-image');
      const refFile = fileInp && fileInp.files && fileInp.files[0];
      const submitBtn = $('bq-submit-btn');
      const statusEl = $('bq-status-msg');

      const phoneDigits = phone.replace(/\D/g, '');
      if (phoneDigits.length < 8) {
        if (statusEl) {
          statusEl.hidden = false;
          statusEl.className = 'bulk-quote-status is-error';
          statusEl.textContent = 'Please enter a valid contact phone number (at least 8 digits).';
        }
        return;
      }

      const fd = new FormData();
      fd.append('name', name);
      fd.append('phone', phone);
      if (email) fd.append('email', email);
      if (org) fd.append('org', org);
      fd.append('qty', qty);
      fd.append('productId', productId);
      if (customProduct) fd.append('customProduct', customProduct);
      if (notes) fd.append('notes', notes);
      if (refFile) fd.append('image', refFile);

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Sending Quote…';
      }
      if (statusEl) {
        statusEl.hidden = true;
      }

      try {
        const res = await fetch('/api/quote', { method: 'POST', body: fd });
        const out = await res.json().catch(() => null);
        if (!res.ok || !out?.ok) throw new Error(out?.error || `Submission failed (HTTP ${res.status}).`);
        const selOpt = $('bq-product')?.selectedOptions?.[0]?.textContent || productId;
        const waMsg = [
          `Bulk Quote Request — ${brandName}`,
          `Name: ${name}`,
          `Phone: ${phone}`,
          `Qty: ${qty}`,
          `Product: ${productId === 'custom' ? customProduct : selOpt}`,
        ].join('\n');
        els.infoModalContent.innerHTML = `
          <div class="bulk-quote-status is-success" style="margin-bottom:16px">
            <strong>Quote Request Sent!</strong>
            <p style="margin:6px 0 0">${esc(out.message || 'Your quote request has been emailed to hello@halftoned.in.')}</p>
          </div>
          <div class="bulk-quote-actions">
            <a href="${esc(whatsappUrl(waMsg))}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary">Also Ping on WhatsApp ↗</a>
            <button type="button" class="btn btn-primary" id="bq-done-btn">Done</button>
          </div>`;
        showToast('Quote sent to hello@halftoned.in!');
      } catch (err) {
        if (statusEl) {
          statusEl.hidden = false;
          statusEl.className = 'bulk-quote-status is-error';
          statusEl.textContent = err.message || 'Could not send quote request. Please try WhatsApp.';
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Submit Quote Request →';
        }
      }
      return;
    }
    if (e.target.id !== 'track-order-form') return;
    e.preventDefault();
    const ref = $('track-order-input').value.trim();
    if (!ref) return;

    const brandName = DATA.settings.brandName || 'Halftoned.in';
    const waHref = whatsappUrl(`Hi ${brandName}, I would like to track my order: ${ref}`);
    const resultEl = $('track-order-result');
    const submitBtn = $('track-submit-btn');

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Checking…';
    }
    if (resultEl) {
      resultEl.hidden = false;
      resultEl.innerHTML = '<p style="margin:0">Looking up your shipment status…</p>';
    }

    try {
      const res = await fetch(`/api/orders/track?order_id=${encodeURIComponent(ref)}`);
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload || !payload.ok || !payload.tracking) {
        throw new Error((payload && payload.error) || 'Order reference not found.');
      }

      const t = payload.tracking;
      const itemsLine = (t.items || []).map((i) => `${esc(i.name)} × ${i.quantity}`).join(', ');
      const timelineHtml = (t.activities || []).length
        ? `<ul class="track-timeline">${t.activities.map((a) => `
            <li>
              <div><strong>${esc(a.activity || a.status)}</strong></div>
              <div class="track-timeline-date">${esc(a.date)}${a.location ? ` · ${esc(a.location)}` : ''}</div>
            </li>`).join('')}</ul>`
        : '<p style="margin:8px 0 0;font-size:13px;color:var(--ink-muted)">Courier tracking updates will appear here once dispatched.</p>';

      if (resultEl) {
        resultEl.innerHTML = `
          <div class="track-result-head">
            <span class="meta-pill">${esc(t.status)}</span>
            <strong>${esc(t.receipt)}</strong>
          </div>
          <div class="track-meta-grid">
            ${t.courier_name ? `<div><span>Courier</span><strong>${esc(t.courier_name)}</strong></div>` : ''}
            ${t.awb_code ? `<div><span>AWB</span><strong>${esc(t.awb_code)}</strong></div>` : ''}
            ${t.city ? `<div><span>Destination</span><strong>${esc(t.city)}${t.state ? `, ${esc(t.state)}` : ''}</strong></div>` : ''}
            ${t.etd ? `<div><span>Est. Delivery</span><strong>${esc(t.etd)}</strong></div>` : ''}
            ${itemsLine ? `<div><span>Items</span><strong>${itemsLine}</strong></div>` : ''}
          </div>
          ${timelineHtml}
          <div class="track-actions">
            ${safeHref(t.track_url, '') ? `<a href="${esc(safeHref(t.track_url, ''))}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">Live Courier Link ↗</a>` : ''}
            <a href="${esc(waHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary">Ask on WhatsApp ↗</a>
          </div>`;
      }
    } catch (err) {
      if (resultEl) {
        resultEl.innerHTML = `
          <p style="margin:0 0 10px">${esc(err.message || 'Could not fetch live tracking right now.')}</p>
          <a href="${esc(waHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary">Check on WhatsApp ↗</a>`;
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = (DATA.infoContent.track && DATA.infoContent.track.buttonLabel) || 'Track Order';
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (isSearchOpen()) {
        closeSearch();
        $('search-toggle-btn').focus({ preventScroll: true });
      } else if (els.packedModal && els.packedModal.classList.contains('is-open')) closePackedModal();
      else if (els.infoModal.classList.contains('is-open')) closeInfoModal();
      else if (els.cartOverlay.classList.contains('is-open')) closeCart();
      else if (els.modalBackdrop.classList.contains('is-open')) closeProductModal();
    } else if (els.packedModal && els.packedModal.classList.contains('is-open')) {
      if (e.key === 'ArrowLeft') goToPackedSlide(state.packedIdx - 1);
      if (e.key === 'ArrowRight') goToPackedSlide(state.packedIdx + 1);
    } else if (els.modalBackdrop.classList.contains('is-open')) {
      if (e.key === 'ArrowLeft') goToSlide(state.carouselIdx - 1);
      if (e.key === 'ArrowRight') goToSlide(state.carouselIdx + 1);
    }
  });

  if (els.packedViewport) {
    let pStartX = 0;
    let pDeltaX = 0;
    let pDragging = false;
    els.packedViewport.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      pDragging = true;
      pStartX = e.clientX;
      pDeltaX = 0;
    });
    els.packedViewport.addEventListener('pointermove', (e) => {
      if (pDragging) pDeltaX = e.clientX - pStartX;
    });
    const endPackedDrag = () => {
      if (!pDragging) return;
      pDragging = false;
      if (Math.abs(pDeltaX) > 40) goToPackedSlide(state.packedIdx + (pDeltaX < 0 ? 1 : -1));
      pDeltaX = 0;
    };
    els.packedViewport.addEventListener('pointerup', endPackedDrag);
    els.packedViewport.addEventListener('pointercancel', endPackedDrag);
  }

  /* ------------------------------------------------------------------------
     Live sync from Editor (storage events & postMessage)
     ------------------------------------------------------------------------ */
  function refreshFromStore(nextData) {
    DATA = nextData ? store.normalizeData(nextData) : store.load();
    renderAnnouncement();
    renderHeader();
    renderFooter();
    const explainerFab = $('explainer-fab-wrap');
    if (explainerFab) explainerFab.hidden = DATA.settings.showExplainer === false;
    syncExplainerChatConfig();
    const allowed = getAllowedModes();
    setMode(allowed.includes(state.mode) ? state.mode : allowed[0], { animate: false });
    renderMaintenance();
    updateCartBadge();
    if (state.activeProduct) {
      const updated = DATA.products.find((p) => p.id === state.activeProduct.id);
      if (updated) openProductModal(updated.id);
      else closeProductModal();
    }
  }

  window.addEventListener('storage', (e) => {
    if (e.key === store.STORAGE_KEY) {
      refreshFromStore();
    }
  });

  window.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'HALFTONED_PREVIEW_DATA' && e.data.payload) {
      refreshFromStore(e.data.payload);
    }
  });

  const loader = $('page-loader');
  if (loader) {
    const start = performance.now();
    const MIN_MS = 750;
    let dismissed = false;
    const hideLoader = () => {
      if (dismissed) return;
      dismissed = true;
      const delay = Math.max(0, MIN_MS - (performance.now() - start));
      setTimeout(() => {
        loader.classList.add('is-done');
        loader.setAttribute('aria-hidden', 'true');
      }, delay);
    };
    if (document.readyState === 'complete') hideLoader();
    else window.addEventListener('load', hideLoader, { once: true });
    setTimeout(hideLoader, 1600);
  }

  /* ------------------------------------------------------------------------
     Init
     ------------------------------------------------------------------------ */
  els.body.classList.add('is-booting');
  setMode(state.mode, { animate: false });
  renderMaintenance();
  requestAnimationFrame(() => requestAnimationFrame(() => els.body.classList.remove('is-booting')));
  updateCartBadge();
})();
