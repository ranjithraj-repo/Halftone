/* ==========================================================================
   Halftoned.in ? Storefront Data & Persistence Layer (client)
   Store data is rendered by the server into <script id="halftoned-store-data">.
   ========================================================================== */

(() => {
  'use strict';

  let HALFTONED_DEFAULT_DATA = {};
  try {
    const el = document.getElementById('halftoned-store-data');
    HALFTONED_DEFAULT_DATA = el ? JSON.parse(el.textContent) : {};
  } catch (err) {
    console.error('Could not parse store data.', err);
  }

  function initHalftonedStore(defaultData) {
    const STORAGE_KEY = 'halftoned_store_data_v1';

    const clone = (value) => JSON.parse(JSON.stringify(value));

    const isPlainObject = (val) => val !== null && typeof val === 'object' && !Array.isArray(val);

    function mergeSection(defaults, saved) {
      if (!isPlainObject(saved)) return clone(defaults);
      const out = clone(defaults);
      Object.keys(saved).forEach((k) => {
        if (isPlainObject(saved[k]) && isPlainObject(out[k])) {
          out[k] = mergeSection(out[k], saved[k]);
        } else {
          out[k] = clone(saved[k]);
        }
      });
      return out;
    }

    function normalizeData(raw) {
      if (!isPlainObject(raw)) return clone(defaultData);
      const data = {
        _savedAt: Number(raw._savedAt || defaultData._savedAt || 0),
        settings: mergeSection(defaultData.settings, raw.settings),
        announcement: mergeSection(defaultData.announcement, raw.announcement),
        homeSections: mergeSection(defaultData.homeSections, raw.homeSections),
        packedGuide: mergeSection(defaultData.packedGuide || {}, raw.packedGuide),
        modes: mergeSection(defaultData.modes, raw.modes),
        categories: isPlainObject(raw.categories) && Object.keys(raw.categories).length
          ? clone(raw.categories)
          : clone(defaultData.categories),
        products: Array.isArray(raw.products) ? clone(raw.products) : clone(defaultData.products),
        coupons: Array.isArray(raw.coupons) ? clone(raw.coupons) : clone(defaultData.coupons || []),
        cartSuggestions: Array.isArray(raw.cartSuggestions)
          ? clone(raw.cartSuggestions)
          : clone(defaultData.cartSuggestions || []),
        freeGift: mergeSection(defaultData.freeGift || {}, raw.freeGift),
        infoContent: mergeSection(defaultData.infoContent, raw.infoContent),
      };
      if (!Array.isArray(data.homeSections.storyTags)) {
        data.homeSections.storyTags = clone(defaultData.homeSections.storyTags);
      }
      const LEGACY_SLIDE_KEYS = ['layout', 'editionTag', 'title', 'desc', 'primaryCtaLabel', 'primaryCtaHref', 'secondaryCtaLabel', 'secondaryCtaHref', 'hero'];
      Object.keys(data.modes).forEach((key) => {
        const mode = data.modes[key];
        const rawMode = isPlainObject(raw.modes) ? raw.modes[key] : null;
        // Older saves stored a single hero banner directly on the mode — convert it to slide 1.
        if (isPlainObject(rawMode) && !Array.isArray(rawMode.slides) && rawMode.title !== undefined) {
          const legacy = {};
          LEGACY_SLIDE_KEYS.forEach((k) => { if (rawMode[k] !== undefined) legacy[k] = clone(rawMode[k]); });
          mode.slides = [legacy];
        }
        if (!Array.isArray(mode.slides) || !mode.slides.length) {
          const fallback = defaultData.modes[key] && defaultData.modes[key].slides;
          mode.slides = fallback ? clone(fallback) : [{ title: mode.label || key, hero: { id: '', alt: '', caption: '' } }];
        }
        LEGACY_SLIDE_KEYS.forEach((k) => { delete mode[k]; });
      });
      return data;
    }

    function load() {
      try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (!stored) return clone(defaultData);
        const parsed = JSON.parse(stored);
        const fileTs = Number(defaultData._savedAt || 0);
        const localTs = Number((parsed && parsed._savedAt) || 0);
        if (fileTs > localTs) {
          localStorage.removeItem(STORAGE_KEY);
          return clone(defaultData);
        }
        return normalizeData(parsed);
      } catch {
        return clone(defaultData);
      }
    }

    function hasOverrides() {
      try {
        return Boolean(localStorage.getItem(STORAGE_KEY));
      } catch {
        return false;
      }
    }

    function save(data) {
      const normalized = normalizeData(data);
      normalized._savedAt = Date.now();
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
      } catch (err) {
        throw new Error('Could not save to browser storage (storage may be full or disabled).');
      }
      return normalized;
    }

    function reset() {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        /* ignore */
      }
      return clone(defaultData);
    }

    function resolveImageUrl(image, width = 1000) {
      const raw = typeof image === 'string' ? image : (image && image.id) || '';
      const val = String(raw).trim();
      if (!val) return '';
      if (/^(https?:\/\/|data:|blob:|\/|\.\.?\/)/i.test(val) || /\.(png|jpe?g|webp|gif|svg|avif)(\?.*)?$/i.test(val)) {
        return val;
      }
      return `https://images.unsplash.com/${val}?auto=format&fit=crop&w=${width}&q=75`;
    }

    function escapeHtml(str) {
      return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function formatInlineText(str) {
      return escapeHtml(str).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    }

    function serializeAsJs(data) {
      const normalized = normalizeData(data);
      normalized._savedAt = Number(data && data._savedAt) || Date.now();
      return [
        '/* ==========================================================================',
        '   Halftoned.in — Storefront Data & Persistence Layer',
        '   Shared by index.html, shop.html, and editor.html',
        '   ========================================================================== */',
        '',
        '(() => {',
        "  'use strict';",
        '',
        `  const HALFTONED_DEFAULT_DATA = ${JSON.stringify(normalized, null, 2)};`,
        '',
        `  ${initHalftonedStore.toString()}`,
        '',
        '  initHalftonedStore(HALFTONED_DEFAULT_DATA);',
        '})();',
        '',
      ].join('\n');
    }

    function normalizeBulkTiers(rawBd, { preserveEmpty = false } = {}) {
      if (!rawBd || typeof rawBd !== 'object') return [];
      const rawList = Array.isArray(rawBd.tiers) && rawBd.tiers.length
        ? rawBd.tiers
        : (rawBd.minQty !== undefined || rawBd.discountPercent !== undefined
          ? [{ minQty: rawBd.minQty ?? 10, discountPercent: rawBd.discountPercent ?? 0 }]
          : []);
      if (preserveEmpty) {
        return rawList
          .filter((row) => row && typeof row === 'object')
          .map((row) => ({
            minQty: Math.max(2, Math.min(10000, Math.round(Number(row.minQty) || 2))),
            discountPercent: Math.min(99, Math.max(0, Number(row.discountPercent ?? 0))),
          }));
      }
      const byMinQty = new Map();
      rawList.forEach((row) => {
        if (!row || typeof row !== 'object') return;
        const minQty = Math.max(2, Math.min(10000, Math.round(Number(row.minQty) || 0)));
        const pct = Math.min(99, Math.max(0, Number(row.discountPercent) || 0));
        if (pct <= 0) return;
        const prev = byMinQty.get(minQty) || 0;
        if (pct > prev) byMinQty.set(minQty, pct);
      });
      return [...byMinQty.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([minQty, discountPercent]) => ({ minQty, discountPercent }));
    }

    function normalizeBulkDiscount(rawBd, { preserveEmpty = false } = {}) {
      const tiers = normalizeBulkTiers(rawBd, { preserveEmpty });
      const first = tiers[0] || { minQty: 10, discountPercent: 50 };
      return {
        enabled: Boolean(rawBd && rawBd.enabled === true && (preserveEmpty || tiers.length > 0)),
        minQty: first.minQty,
        discountPercent: tiers[0] ? first.discountPercent : 0,
        label: String((rawBd && rawBd.label) || ''),
        tiers,
      };
    }

    function evaluateBulkDiscount(rawBd, baseUnitPrice, quantity = 1) {
      const tiers = normalizeBulkTiers(rawBd, { preserveEmpty: false });
      const enabled = Boolean(rawBd && rawBd.enabled === true && tiers.length > 0);
      const qty = Math.max(1, Math.round(Number(quantity) || 1));
      const base = Number(baseUnitPrice || 0);
      if (!enabled) {
        return {
          enabled: false,
          applied: false,
          minQty: tiers[0]?.minQty || 10,
          discountPercent: 0,
          tiers,
          nextTier: null,
          discountedUnit: base,
          unitPrice: base,
          regularUnit: base,
          label: String((rawBd && rawBd.label) || '').trim(),
        };
      }
      let matched = null;
      let nextTier = null;
      for (let i = 0; i < tiers.length; i += 1) {
        if (qty >= tiers[i].minQty) matched = tiers[i];
        else if (!nextTier) nextTier = tiers[i];
      }
      const applied = Boolean(matched);
      const discountPercent = matched ? matched.discountPercent : 0;
      const minQty = matched ? matched.minQty : tiers[0].minQty;
      const discountedUnit = base > 0
        ? Math.max(1, Math.round((base * (100 - discountPercent)) / 100))
        : 0;
      return {
        enabled: true,
        applied,
        minQty,
        discountPercent,
        tiers,
        nextTier,
        discountedUnit,
        unitPrice: applied ? discountedUnit : base,
        regularUnit: base,
        label: String((rawBd && rawBd.label) || '').trim(),
      };
    }

    function getAvailabilityStatus(product, variant = null, variants = null) {
      if (!product) return 'available';
      const list = Array.isArray(variants)
        ? variants
        : (product.productType === 'standalone'
          ? []
          : (Array.isArray(product.variants) ? product.variants.filter((v) => v && String(v.label || '').trim()) : []));
      if (product.soldOut === true) return 'sold_out';
      if (variant && variant.soldOut === true) return 'sold_out';
      if (list.length > 0 && list.every((v) => v.soldOut === true)) return 'sold_out';

      if (product.launchingSoon === true) return 'launching_soon';
      if (variant && variant.launchingSoon === true) return 'launching_soon';
      if (
        list.length > 0
        && list.every((v) => v.soldOut === true || v.launchingSoon === true)
        && list.some((v) => v.launchingSoon === true)
      ) {
        return 'launching_soon';
      }
      return 'available';
    }

    window.HalftonedStore = {
      STORAGE_KEY,
      DEFAULTS: clone(defaultData),
      load,
      save,
      reset,
      hasOverrides,
      normalizeData,
      clone,
      resolveImageUrl,
      escapeHtml,
      formatInlineText,
      serializeAsJs,
      normalizeBulkTiers,
      normalizeBulkDiscount,
      evaluateBulkDiscount,
      getAvailabilityStatus,
    };
  }

  initHalftonedStore(HALFTONED_DEFAULT_DATA);

  // Keep --topbar-h synced to the rendered sticky header height so wrapped navbars don't overlap sidebars.
  const syncAdminTopbarHeight = () => {
    const topbar = document.querySelector('.ed-topbar');
    if (!topbar) return;
    const apply = () => {
      const h = Math.max(52, Math.round(topbar.getBoundingClientRect().height));
      document.documentElement.style.setProperty('--topbar-h', `${h}px`);
    };
    apply();
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(apply).observe(topbar);
    } else {
      window.addEventListener('resize', apply, { passive: true });
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncAdminTopbarHeight);
  } else {
    syncAdminTopbarHeight();
  }
})();
