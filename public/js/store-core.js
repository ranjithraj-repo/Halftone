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

    const DEFAULT_BLOG_SETTINGS = {
      showFooterCard: true,
      footerCardKicker: 'Pressroom Blogs',
      footerCardTitle: 'Stories on ink, paper & craft',
      footerCardDesc: 'Field notes from our Chennai pressroom — screen printing, tactile paper GSMs, travel rituals, and daily memory keeping.',
      footerCardImage: {
        id: 'photo-1456456496250-d5e7c0a9b44d',
        alt: 'Half Tone pressroom blog journal and screen frame',
      },
      footerCardCtaLabel: 'Read Blogs →',
      footerCardOpenInNewTab: false,
      footerCardExternalLabel: 'Instagram Pressroom ↗',
      footerCardExternalUrl: '',
      pageKicker: 'Pressroom Journal · Notes & Craft',
      pageTitle: 'Half Tone Blogs',
      pageDesc: 'Essays, pressroom walkthroughs, and community discussions from Umamaheswari Prints, Chennai — built for Half-Toned People.',
      showTopDiscussion: true,
      topDiscussionKicker: 'Top Discussion · Open Thread',
      topDiscussionTopic: 'Memory Keeping',
      topDiscussionTitle: 'Why writing one line a day on heavy paper beats 1,000 forgotten phone photos',
      topDiscussionSummary: 'Camera rolls hold thousands of snapshots we rarely revisit. Pairing a numbered A4 Daily Memory Journal with tactile photo stickers turns ordinary routines into a physical archive you can flip through years later.',
      topDiscussionPoints: [
        'Do you prefer undated weekly blocks (Sun–Sat) or numbered 365-day spreads?',
        'Stamp-ridged sticker borders vs clean plain edges — which fits your journal layout?',
        'How do you preserve concert tickets, boarding passes, and tiny desk keepsakes?',
      ],
      topDiscussionAuthor: 'Umamaheswari Pressroom',
      topDiscussionDate: 'Dec 2026',
      topDiscussionPostId: 'why-one-line-a-day-beats-camera-roll',
      topDiscussionCtaLabel: 'Join Discussion on WhatsApp ↗',
      topDiscussionCtaHref: '',
      showOnAbout: true,
      aboutKicker: 'From the Pressroom',
      aboutHeading: 'Pressroom Blogs & Notes',
      aboutDesc: 'Stories on hand screen printing, tactile paper weights, and keeping everyday memories alive.',
    };

    const DEFAULT_BLOGS = [
      {
        id: 'why-one-line-a-day-beats-camera-roll',
        title: 'Why Writing One Line a Day on Heavy Paper Beats 1,000 Phone Photos',
        topic: 'Memory Keeping',
        tags: ['Daily Journal', 'Photo Stickers', '365 Days'],
        excerpt: 'Your phone holds thousands of unviewed pictures. Here is why a single printed thumbnail and two honest sentences on 600 GSM backed board stay with you for decades.',
        content: 'Every evening we take dozens of photos and tell ourselves we will organize them someday. Most never leave the camera roll.\n\n## The tactile pause\nWhen you print one small square photo sticker and stick it inside a numbered day box, you make a tiny editorial choice: **this was the moment worth keeping today.**\n\n## Built to lie flat on a desk\nWe bind our A4 Landscape Daily Memory Journal with Wire-O loops and a **600 GSM Kraft backing board** so the spread stays steady whether you are sketching with ink, writing a quick note, or pasting travel receipts.\n\n> Paper does not ask for your attention with notifications — it waits quietly until you sit down with a pen.',
        coverImage: {
          id: 'photo-1483546416237-76fd26bbcdd1',
          alt: 'Open daily memory journal on a wooden desk',
          caption: 'A4 Landscape Daily Memory Journal spread',
        },
        author: 'Halftoned Pressroom',
        authorRole: 'Umamaheswari Prints, Chennai',
        publishedAt: '20 Dec 2026',
        readTime: '4 min read',
        featured: true,
        topDiscussion: true,
        published: true,
        externalUrl: '',
        relatedProductIds: ['tc-greeting-set', 'stickers-size-a'],
      },
      {
        id: 'two-colour-hand-screen-printing-post-office-red',
        title: 'Black & Post Office Red: Inside Our Two-Colour Hand Screen-Printed Desk Easel',
        topic: 'Screen Printing',
        tags: ['Screen Print', '300 GSM', 'Natural Evolution'],
        excerpt: 'Why we print our 31-day desk easel calendar by pulling two spot inks by hand across 300 GSM Natural Evolution cotton-feel board.',
        content: 'Digital printing excels at gradients and photographs, while hand screen printing rewards restraint. Every extra colour means a new screen, fresh registration marks, and another pass of the squeegee.\n\n## Why two inks are enough\nPairing deep carbon **Black** with **Post Office Red** keeps dates unmistakable from across a desk while leaving generous breathing room inside each of the 31 boxes.\n\n## Felt in the grain\nScreen ink sits slightly proud on **300 GSM Natural Evolution paper**, giving every card a crisp physical edge you can feel with your fingertips.',
        coverImage: {
          id: 'photo-1456456496250-d5e7c0a9b44d',
          alt: 'Checking silk screen mesh against daylight in the pressroom',
          caption: 'Inspecting mesh registration before pulling Post Office Red',
        },
        author: 'Umamaheswari Prints',
        authorRole: 'Est. 1995 · Choolaimedu',
        publishedAt: '16 Dec 2026',
        readTime: '5 min read',
        featured: true,
        topDiscussion: false,
        published: true,
        externalUrl: '',
        relatedProductIds: ['tc-greeting-setw'],
      },
      {
        id: 'choosing-paper-weights-130-to-600-gsm',
        title: '130 GSM to 600 GSM: How We Match Paper Thickness to Everyday Desk Habits',
        topic: 'Paper & GSM',
        tags: ['Paper Craft', 'Radius Corners', 'Tactile Stock'],
        excerpt: 'Why tearable weekly sheets, pocket trip cards, and rigid desk backing boards each demand a completely different paper weight and corner finish.',
        content: 'Paper weight changes how you behave around stationery. Too flimsy, and a calendar curls in monsoon humidity; too stiff, and sheets refuse to turn cleanly.\n\n- **130 GSM inner sheets** for crisp weekly flips without bulk.\n- **300–350 GSM boards** for pocketable Trip-Based cards and hand-pulled desk calendars.\n- **600 GSM Kraft backing** for rigid support with **radius-cut corners** that never dog-ear in a backpack.\n\nEvery sheet leaves Choolaimedu only after passing an in-house trim and corner inspection.',
        coverImage: {
          id: 'photo-1581079289196-67865ea83118',
          alt: 'Fan deck of paper swatches and heavy print stocks',
          caption: 'Comparing board weights and surface textures',
        },
        author: 'Pressroom Team',
        authorRole: 'Production & Binding',
        publishedAt: '11 Dec 2026',
        readTime: '3 min read',
        featured: true,
        topDiscussion: false,
        published: true,
        externalUrl: '',
        relatedProductIds: ['weekly-calendar-2027', 'tearable-a5-calendar'],
      },
      {
        id: 'go-there-bring-memory-back-trip-calendar',
        title: 'Go There. Bring a Memory Back: Designing Our Reverse Trip-Based Calendar',
        topic: 'Travel & Journals',
        tags: ['Trip Calendar', 'Hidden Gems', 'Destinations'],
        excerpt: 'Twelve curated Indian destinations on the front, a ruled memory log on the back — turning each month into a travel prompt you actually finish.',
        content: 'Most travel calendars show pretty places you never visit. Our **Trip-Based Calendar** flips the idea into an active checklist for all 12 months.\n\n## Front for inspiration, reverse for your story\nThe front pairs a destination artwork with its ideal travel season; the back gives you space to jot who went with you, the route, a roadside chai stop, and a pasted sticker from the trip.',
        coverImage: {
          id: 'photo-1526614180703-827d23e7c8f2',
          alt: 'Printed travel card kept alongside desk notes',
          caption: 'Twelve monthly travel prompts with reverse log sheets',
        },
        author: 'Halftoned Studio',
        authorRole: 'Editorial & Travel',
        publishedAt: '05 Dec 2026',
        readTime: '4 min read',
        featured: false,
        topDiscussion: false,
        published: true,
        externalUrl: '',
        relatedProductIds: ['trip-based-calendar', 'card-calendar-small-size'],
      },
    ];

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
      const fallbackBlogs = Array.isArray(defaultData.blogs) ? defaultData.blogs : DEFAULT_BLOGS;
      const baseBlogSettings = mergeSection(DEFAULT_BLOG_SETTINGS, defaultData.blogSettings);
      const data = {
        _savedAt: Number(raw._savedAt || defaultData._savedAt || 0),
        settings: mergeSection(defaultData.settings, raw.settings),
        announcement: mergeSection(defaultData.announcement, raw.announcement),
        homeSections: mergeSection(defaultData.homeSections, raw.homeSections),
        packedGuide: mergeSection(defaultData.packedGuide || {}, raw.packedGuide),
        blogSettings: mergeSection(baseBlogSettings, raw.blogSettings),
        blogs: Array.isArray(raw.blogs) ? clone(raw.blogs) : clone(fallbackBlogs),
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
      if (!Array.isArray(data.blogSettings.topDiscussionPoints)) {
        data.blogSettings.topDiscussionPoints = clone(DEFAULT_BLOG_SETTINGS.topDiscussionPoints);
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
        if (!stored) return normalizeData(defaultData);
        const parsed = JSON.parse(stored);
        const fileTs = Number(defaultData._savedAt || 0);
        const localTs = Number((parsed && parsed._savedAt) || 0);
        if (fileTs > localTs) {
          localStorage.removeItem(STORAGE_KEY);
          return normalizeData(defaultData);
        }
        return normalizeData(parsed);
      } catch {
        return normalizeData(defaultData);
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

    function blogTopicSlug(topic) {
      const raw = String(topic || 'pressroom')
        .trim()
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      return raw || 'pressroom';
    }

    function blogTopicPath(topic) {
      const t = String(topic || '').trim();
      if (!t || t.toLowerCase() === 'all') return '/blogs';
      return `/blogs/${blogTopicSlug(t)}`;
    }

    function blogPostPath(post) {
      if (!post || !post.id) return '/blogs';
      return `/blogs/${blogTopicSlug(post.topic)}/${encodeURIComponent(String(post.id))}`;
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
      blogTopicSlug,
      blogTopicPath,
      blogPostPath,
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
