/* ==========================================================================
   Halftoned.in — Storefront Editor Logic
   Manages products, reviews, banners, categories, story, footer & policies.
   ========================================================================== */

(() => {
  'use strict';

  const store = window.HalftonedStore;
  if (!store) {
    alert('store-data.js failed to load.');
    return;
  }

  const esc = store.escapeHtml;
  const resolveImage = (img, width = 600) => store.resolveImageUrl(img, width);
  const $ = (id) => document.getElementById(id);

  /* ------------------------------------------------------------------------
     Presets for quick product creation / editing
     ------------------------------------------------------------------------ */
  const HAND_COLOR_PRESETS = [
    { name: 'Black + Vermilion Red', primary: '#111111', accent: '#C63626' },
    { name: 'Black + Signal Orange', primary: '#111111', accent: '#D95D24' },
    { name: 'Carbon Black on Natural', primary: '#111111', accent: '#E2DDD1' },
  ];

  const TECH_COLOR_PRESETS = [
    { name: 'Bauhaus Primary', primary: '#1E4D8C', accent: '#D95D24' },
    { name: 'Botanical Multi', primary: '#2D5A3D', accent: '#C9A227' },
    { name: 'Monsoon Indigo', primary: '#223354', accent: '#C63626' },
  ];

  const HAND_TEXTURE_PRESETS = ['Evolution Board 350gsm', 'Raw Board 320gsm', 'Cotton Uncoated 300gsm'];
  const TECH_TEXTURE_PRESETS = ['Archival Matte 300gsm', 'Silk Smooth 320gsm', 'Natural Uncoated 300gsm'];

  /* ------------------------------------------------------------------------
     Editor State
     ------------------------------------------------------------------------ */
  let data = store.load();
  let dirty = false;
  let activeTab = 'products';
  let selectedProductId = data.products[0] ? data.products[0].id : null;
  let selectedVariantEditIdx = 0;
  let productFilter = { search: '', mode: 'all', category: 'all' };
  let blogFilter = { search: '', topic: 'all' };
  let selectedBlogId = Array.isArray(data.blogs) && data.blogs[0] ? data.blogs[0].id : null;
  let reviewFilter = { productId: 'all', rating: 'all', search: '' };
  let pendingQuickReviewImages = [];
  let previewOpen = false;
  let previewSrc = '/';

  const els = {
    shell: $('ed-shell'),
    main: $('ed-main'),
    statusPill: $('ed-status-pill'),
    previewPane: $('ed-preview-pane'),
    previewFrame: $('ed-preview-frame'),
    togglePreviewBtn: $('btn-toggle-preview'),
    backupMenuBtn: $('btn-backup-menu'),
    backupMenu: $('ed-backup-menu'),
    jsonImportInput: $('json-import-input'),
    toast: $('ed-toast'),
  };

  /* ------------------------------------------------------------------------
     Helpers
     ------------------------------------------------------------------------ */
  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add('is-visible');
    els.toast.setAttribute('aria-hidden', 'false');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.remove('is-visible');
      els.toast.setAttribute('aria-hidden', 'true');
    }, 2800);
  }

  function updateStatusUI() {
    const totalReviews = data.products.reduce((sum, p) => sum + ((p.reviews && p.reviews.length) || 0), 0);
    const couponCount = Array.isArray(data.coupons) ? data.coupons.length : 0;
    const suggestionCount = Array.isArray(data.cartSuggestions) ? data.cartSuggestions.length : 0;
    const blogCount = Array.isArray(data.blogs) ? data.blogs.length : 0;
    $('nav-count-products').textContent = String(data.products.length);
    $('nav-count-reviews').textContent = String(totalReviews);
    $('nav-count-categories').textContent = String(Object.keys(data.categories).length);
    if ($('nav-count-blogs')) $('nav-count-blogs').textContent = String(blogCount);
    if ($('nav-count-suggestions')) $('nav-count-suggestions').textContent = String(suggestionCount);
    if ($('nav-count-coupons')) $('nav-count-coupons').textContent = String(couponCount);

    const maintChk = $('chk-maintenance-mode');
    const maintWrap = $('ed-maint-toggle');
    const maintState = $('ed-maint-state');
    const maintOn = Boolean(data.settings && data.settings.maintenanceMode);
    if (maintChk) maintChk.checked = maintOn;
    if (maintWrap) maintWrap.classList.toggle('is-on', maintOn);
    if (maintState) maintState.textContent = maintOn ? 'ON' : 'OFF';

    const qaChk = $('chk-qa-mode');
    const qaWrap = $('ed-qa-toggle');
    const qaState = $('ed-qa-state');
    const qaOn = Boolean(data.settings && data.settings.qaMode);
    if (qaChk) qaChk.checked = qaOn;
    if (qaWrap) qaWrap.classList.toggle('is-on', qaOn);
    if (qaState) qaState.textContent = qaOn ? 'ON' : 'OFF';

    if (dirty) {
      els.statusPill.dataset.state = 'dirty';
      els.statusPill.textContent = 'Unsaved changes';
    } else if (store.hasOverrides()) {
      els.statusPill.dataset.state = 'dirty';
      els.statusPill.textContent = 'Draft — not published';
    } else {
      els.statusPill.dataset.state = 'saved';
      els.statusPill.textContent = 'Published';
    }
  }

  function markDirty({ pushPreview = true } = {}) {
    dirty = true;
    updateStatusUI();
    if (pushPreview) postPreviewData();
  }

  function slugify(str) {
    return String(str || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'item';
  }

  function formatTodayDate() {
    return new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function postPreviewData() {
    if (!previewOpen || !els.previewFrame.contentWindow) return;
    try {
      els.previewFrame.contentWindow.postMessage(
        { type: 'HALFTONED_PREVIEW_DATA', payload: store.clone(data) },
        '*',
      );
    } catch {
      /* ignore cross-frame issues */
    }
  }

  function saveToBrowser() {
    try {
      data = store.save(data);
      dirty = false;
      updateStatusUI();
      postPreviewData();
      showToast('Draft saved in this browser. Click "Publish to Website" to make it live.');
    } catch (err) {
      showToast(err.message || 'Failed to save changes.');
    }
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  let publishing = false;
  let currentEnvInfo = null;

  async function publishToServer() {
    if (publishing) return;
    if (currentEnvInfo && currentEnvInfo.catalogReadOnly) {
      showToast('Live catalog is read-only. Edit on Staging and merge stag → master in Git.');
      return;
    }
    publishing = true;
    const btn = $('btn-publish');
    const label = btn ? btn.textContent : '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Publishing…';
    }
    try {
      const res = await fetch('/api/admin/store-data', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(store.normalizeData(data)),
      });
      const out = await res.json().catch(() => null);
      if (!res.ok || !out || !out.ok) {
        throw new Error((out && out.error) || `Publish failed (HTTP ${res.status}).`);
      }
      data = store.normalizeData(out.data);
      try {
        localStorage.removeItem(store.STORAGE_KEY);
      } catch {
        /* ignore */
      }
      dirty = false;
      updateStorageBadge(out.storageMode, out.environment);
      updateStatusUI();
      postPreviewData();
      const gs = out.gitSync;
      if (gs && gs.enabled && gs.synced && !gs.skipped) {
        showToast(`Published to Staging & committed to Git ${gs.branch} (${gs.shortSha})!`);
      } else if (gs && gs.enabled && gs.synced && gs.skipped) {
        showToast(`Published to Staging (Git ${gs.branch} already up to date).`);
      } else if (gs && gs.enabled && gs.error) {
        showToast(`Saved on Staging, but Git commit failed: ${gs.error}`);
      } else if (out.environment && out.environment.siteRole === 'local') {
        showToast('Published to local sandbox (.local-data/). Local data will NOT be pushed to Git/Staging.');
      } else {
        showToast('Published! Your changes are now live on the website.');
      }
    } catch (err) {
      showToast(`Not published: ${err.message || 'unknown error'}`);
    } finally {
      publishing = false;
      if (btn) {
        btn.disabled = Boolean(currentEnvInfo && currentEnvInfo.catalogReadOnly);
        btn.textContent = label;
      }
    }
  }

  function dataUrlToBlob(dataUrl) {
    const [meta, b64] = dataUrl.split(',');
    const type = (meta.match(/^data:([^;]+)/) || [])[1] || 'application/octet-stream';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type });
  }

  // Compresses in the browser, then stores the file on the server and returns its /uploads/... URL.
  async function uploadImage(file, { quiet = false } = {}) {
    const dataUrl = await readAndCompressImage(file);
    if (dataUrl.startsWith('data:image/svg+xml')) return dataUrl;
    const blob = dataUrlToBlob(dataUrl);
    const form = new FormData();
    form.append('image', blob, blob.type === 'image/png' ? 'image.png' : 'image.jpg');
    if (!quiet) showToast('Uploading image…');
    const res = await fetch('/api/admin/uploads', { method: 'POST', credentials: 'same-origin', body: form });
    const out = await res.json().catch(() => null);
    if (!res.ok || !out || !out.ok) {
      throw new Error((out && out.error) || `Image upload failed (HTTP ${res.status}).`);
    }
    return out.url;
  }

  const MAX_GALLERY_IMAGES = 50;
  let bulkImageUploading = false;

  function renderProductsTabPreservingScroll() {
    const y = window.scrollY;
    renderProductsTab();
    window.scrollTo(0, y);
  }

  async function handleBulkProductImages(fileList, triggerEl) {
    if (bulkImageUploading) {
      showToast('A bulk upload is already in progress. Please wait.');
      return;
    }
    const p = getSelectedProduct();
    const model = getEditableScopeModel(p, triggerEl);
    if (!model) return;

    const rawFiles = Array.from(fileList || []);
    const imageFiles = rawFiles.filter(
      (f) => (f.type && f.type.startsWith('image/')) || /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(f.name || ''),
    );
    const skippedNonImages = rawFiles.length - imageFiles.length;
    if (!imageFiles.length) {
      showToast('Please select image files (JPG, PNG, WebP, AVIF, GIF, or SVG).');
      return;
    }

    model.images = Array.isArray(model.images) ? model.images : [];
    const remainingSlots = Math.max(0, MAX_GALLERY_IMAGES - model.images.length);
    if (remainingSlots <= 0) {
      showToast(`Gallery limit reached (${MAX_GALLERY_IMAGES} images max). Remove an image first.`);
      return;
    }

    const queue = imageFiles.slice(0, remainingSlots);
    const truncatedCount = imageFiles.length - queue.length;
    const cardEl = triggerEl && triggerEl.closest ? triggerEl.closest('.ed-card') : null;
    const dropEl = cardEl ? cardEl.querySelector('[data-img-bulk-drop]') : null;
    const statusEl = cardEl ? cardEl.querySelector('[data-img-bulk-status]') : null;
    const defaultAlt = String(model.name || p?.name || 'Product image').trim().slice(0, 200);

    bulkImageUploading = true;
    if (dropEl) dropEl.classList.add('is-uploading');

    let uploadedCount = 0;
    const failed = [];

    try {
      for (let i = 0; i < queue.length; i += 1) {
        const file = queue[i];
        if (statusEl) {
          statusEl.hidden = false;
          statusEl.textContent = `Uploading ${i + 1} of ${queue.length}: ${file.name}…`;
        }
        try {
          const url = await uploadImage(file, { quiet: true });
          model.images.push({ id: url, alt: defaultAlt, caption: 'View' });
          if (model !== p && model.images.length === 1) {
            model.image = store.clone(model.images[0]);
          }
          uploadedCount += 1;
          markDirty();
        } catch (err) {
          failed.push(`${file.name} (${err.message || 'failed'})`);
        }
      }
    } finally {
      bulkImageUploading = false;
      if (dropEl) dropEl.classList.remove('is-uploading');
      if (activeTab === 'products') renderProductsTabPreservingScroll();
    }

    const notes = [];
    if (skippedNonImages) notes.push(`${skippedNonImages} non-image skipped`);
    if (truncatedCount) notes.push(`${truncatedCount} over ${MAX_GALLERY_IMAGES}-image limit skipped`);
    if (failed.length) notes.push(`${failed.length} failed`);

    if (uploadedCount > 0 && !notes.length) {
      showToast(`Uploaded ${uploadedCount} ${uploadedCount === 1 ? 'image' : 'images'}! Use ↑ / ↓ below to arrange.`);
    } else if (uploadedCount > 0) {
      showToast(`Uploaded ${uploadedCount} of ${queue.length} images (${notes.join('; ')}).`);
    } else {
      showToast(`Bulk upload failed: ${failed[0] || notes.join('; ') || 'No images uploaded.'}`);
    }
  }

  function readAndCompressImage(file) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('No file selected.'));
      if (file.type === 'image/svg+xml') {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read SVG file.'));
        reader.readAsDataURL(file);
        return;
      }

      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const MAX_DIM = 1200;
          let { width, height } = img;
          if (width > MAX_DIM || height > MAX_DIM) {
            if (width >= height) {
              height = Math.round((height * MAX_DIM) / width);
              width = MAX_DIM;
            } else {
              width = Math.round((width * MAX_DIM) / height);
              height = MAX_DIM;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          const outType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
          resolve(canvas.toDataURL(outType, 0.82));
        };
        img.onerror = () => reject(new Error('Could not decode image.'));
        img.src = String(reader.result);
      };
      reader.onerror = () => reject(new Error('Could not read file.'));
      reader.readAsDataURL(file);
    });
  }

  function getSelectedProduct() {
    let p = data.products.find((item) => item.id === selectedProductId);
    if (!p && data.products.length) {
      p = data.products[0];
      selectedProductId = p.id;
    }
    return p || null;
  }

  function isVariantModeProduct(p) {
    if (!p) return false;
    if (p.productType === 'standalone') return false;
    if (p.productType === 'variants') return true;
    return Array.isArray(p.variants) && p.variants.some((v) => v && String(v.label || '').trim());
  }

  function createVariantFromProduct(p, label = 'Option 1', isDefault = false) {
    const baseImgs = Array.isArray(p?.images) && p.images.length
      ? store.clone(p.images)
      : [{ id: 'photo-1543168256-4ae2229821f1', alt: p?.name || label, caption: label }];
    return {
      label,
      name: String(p?.name || ''),
      price: Math.max(0, Number(p?.price || 0)),
      compareAtPrice: Number(p?.compareAtPrice || 0),
      showCompareAtPrice: p?.showCompareAtPrice === true,
      offerTag: String(p?.offerTag || ''),
      showOfferTag: p?.showOfferTag === true,
      soldOut: false,
      launchingSoon: false,
      costPrice: Math.max(0, Number(p?.costPrice || 0)),
      sku: String(p?.sku || ''),
      badge: String(p?.badge || ''),
      shortDesc: String(p?.shortDesc || ''),
      description: String(p?.description || ''),
      specs: Array.isArray(p?.specs) ? store.clone(p.specs) : [],
      images: baseImgs,
      useCustomThumbnail: p?.useCustomThumbnail === true,
      thumbnailImage: p?.thumbnailImage && typeof p.thumbnailImage === 'object'
        ? store.clone(p.thumbnailImage)
        : { id: '', alt: p?.name || label },
      colors: Array.isArray(p?.colors) ? store.clone(p.colors) : [],
      textures: Array.isArray(p?.textures) ? store.clone(p.textures) : [],
      bulkDiscount: p?.bulkDiscount && typeof p.bulkDiscount === 'object'
        ? store.clone(p.bulkDiscount)
        : { enabled: true, minQty: 10, discountPercent: 50, label: '', tiers: [{ minQty: 10, discountPercent: 50 }] },
      shipping: p?.shipping && typeof p.shipping === 'object'
        ? store.clone(p.shipping)
        : { weightKg: 0.25, lengthCm: 22, breadthCm: 16, heightCm: 2 },
      isDefault,
    };
  }

  function ensureVariantFullFields(p, v) {
    if (!p || !v) return v;
    if (v.name === undefined) v.name = String(p.name || '');
    if (v.badge === undefined) v.badge = String(p.badge || '');
    if (v.offerTag === undefined) v.offerTag = String(p.offerTag || '');
    if (v.showOfferTag === undefined) v.showOfferTag = p.showOfferTag === true;
    if (v.soldOut === undefined) v.soldOut = false;
    if (v.launchingSoon === undefined) v.launchingSoon = false;
    if (v.showCompareAtPrice === undefined) v.showCompareAtPrice = p.showCompareAtPrice === true;
    if (v.shortDesc === undefined) v.shortDesc = String(p.shortDesc || '');
    if (v.description === undefined) v.description = String(p.description || '');
    if (!Array.isArray(v.specs)) v.specs = Array.isArray(p.specs) ? store.clone(p.specs) : [];
    if (!Array.isArray(v.images)) {
      if (v.image && v.image.id) {
        v.images = [{ id: v.image.id, alt: v.image.alt || v.label || p.name, caption: v.image.caption || v.label || '' }];
      } else {
        v.images = Array.isArray(p.images) ? store.clone(p.images) : [];
      }
    }
    if (v.useCustomThumbnail === undefined) v.useCustomThumbnail = false;
    if (!v.thumbnailImage || typeof v.thumbnailImage !== 'object') {
      v.thumbnailImage = { id: '', alt: v.name || p.name || v.label || '' };
    }
    if (!Array.isArray(v.colors)) v.colors = Array.isArray(p.colors) ? store.clone(p.colors) : [];
    if (!Array.isArray(v.textures)) v.textures = Array.isArray(p.textures) ? store.clone(p.textures) : [];
    if (!v.bulkDiscount || typeof v.bulkDiscount !== 'object') {
      v.bulkDiscount = p.bulkDiscount && typeof p.bulkDiscount === 'object'
        ? store.clone(p.bulkDiscount)
        : { enabled: false, minQty: 10, discountPercent: 50, label: '', tiers: [{ minQty: 10, discountPercent: 50 }] };
    }
    if (!v.shipping || typeof v.shipping !== 'object') {
      v.shipping = p.shipping && typeof p.shipping === 'object'
        ? store.clone(p.shipping)
        : { weightKg: 0.25, lengthCm: 22, breadthCm: 16, heightCm: 2 };
    }
    return v;
  }

  function getEditableScopeModel(p, target) {
    if (target && target.closest && target.closest('[data-edit-scope="variant"]') && isVariantModeProduct(p)) {
      const vars = Array.isArray(p.variants) ? p.variants : [];
      const activeVar = vars[selectedVariantEditIdx] || vars[0] || null;
      if (activeVar) return ensureVariantFullFields(p, activeVar);
    }
    return p;
  }

  function isProductSoldOut(p) {
    if (!p) return false;
    if (p.soldOut === true) return true;
    if (isVariantModeProduct(p)) {
      const vars = Array.isArray(p.variants) ? p.variants.filter((v) => v && String(v.label || '').trim()) : [];
      if (vars.length > 0 && vars.every((v) => v.soldOut === true)) return true;
    }
    return false;
  }

  function isProductLaunchingSoon(p) {
    if (!p || isProductSoldOut(p)) return false;
    if (p.launchingSoon === true) return true;
    if (isVariantModeProduct(p)) {
      const vars = Array.isArray(p.variants) ? p.variants.filter((v) => v && String(v.label || '').trim()) : [];
      if (
        vars.length > 0
        && vars.every((v) => v.soldOut === true || v.launchingSoon === true)
        && vars.some((v) => v.launchingSoon === true)
      ) {
        return true;
      }
    }
    return false;
  }

  function renderProductListNameHtml(p) {
    if (isProductSoldOut(p)) return `${esc(p.name)} <span class="adm-badge is-danger ed-soldout-mini">Sold Out</span>`;
    if (isProductLaunchingSoon(p)) return `${esc(p.name)} <span class="adm-badge is-warn ed-launching-mini">Launching Soon</span>`;
    return esc(p.name);
  }

  function renderVariantTabInnerHtml(v, idx) {
    const tag = v.soldOut ? ' · Sold Out' : (v.launchingSoon ? ' · Launching Soon' : '');
    return `<span>${v.isDefault ? '★ ' : ''}${esc(v.label || `Variant ${idx + 1}`)}${tag}</span> <small style="opacity:0.8">· ${Number(v.price || 0) > 0 ? `₹${Number(v.price).toLocaleString('en-IN')}` : 'Rate TBA'}</small>`;
  }

  function getProductDisplayPrice(p) {
    if (!isVariantModeProduct(p)) return Number(p?.price || 0);
    const vars = Array.isArray(p?.variants) ? p.variants.filter((v) => v && String(v.label || '').trim()) : [];
    if (!vars.length) return Number(p?.price || 0);
    const def = vars.find((v) => v.isDefault) || vars[0];
    return Number(def.price || 0);
  }

  function getProductLeadThumb(p) {
    if (isVariantModeProduct(p)) {
      const vars = Array.isArray(p?.variants) ? p.variants.filter((v) => v && String(v.label || '').trim()) : [];
      const def = vars.find((v) => v.isDefault) || vars[0];
      if (def) {
        if (Array.isArray(def.images) && def.images[0] && resolveImage(def.images[0], 120)) return def.images[0];
        if (def.image && resolveImage(def.image, 120)) return def.image;
      }
    }
    return p?.images && p.images[0] ? p.images[0] : null;
  }

  function syncProductPriceFromVariants(p) {
    if (!isVariantModeProduct(p)) return;
    const vars = Array.isArray(p?.variants) ? p.variants.filter((v) => v && String(v.label || '').trim()) : [];
    if (!vars.length) return;
    let def = vars.find((v) => v.isDefault);
    if (!def) {
      def = vars[0];
      def.isDefault = true;
    }
    p.price = Math.max(0, Number(def.price) || 0);
    if (def.costPrice !== undefined) p.costPrice = Math.max(0, Number(def.costPrice) || 0);
    const listPriceEl = els.main.querySelector(`[data-select-product="${CSS.escape(p.id)}"] .ed-product-item-price`);
    if (listPriceEl) listPriceEl.textContent = `₹${Number(p.price || 0).toLocaleString('en-IN')}`;
  }

  function makeUniqueProductId(base) {
    const clean = slugify(base);
    if (!data.products.some((p) => p.id === clean)) return clean;
    let i = 2;
    while (data.products.some((p) => p.id === `${clean}-${i}`)) i += 1;
    return `${clean}-${i}`;
  }

  function createBlankProduct() {
    const mode = productFilter.mode !== 'all' ? productFilter.mode : 'hand-crafted';
    const catKeys = Object.keys(data.categories);
    const category = productFilter.category !== 'all' && data.categories[productFilter.category]
      ? productFilter.category
      : (catKeys[0] || 'calendars');
    const prefix = mode === 'tech-crafted' ? 'HT-TC' : 'HT-HC';
    const num = data.products.length + 1;

    return {
      id: makeUniqueProductId(`${mode === 'tech-crafted' ? 'tc' : 'hc'}-new-product-${num}`),
      sku: `${prefix}-${String(num).padStart(2, '0')}`,
      mode,
      category,
      productType: 'standalone',
      name: 'New Stationery Piece',
      price: 450,
      compareAtPrice: 0,
      showCompareAtPrice: false,
      offerTag: '',
      showOfferTag: false,
      soldOut: false,
      launchingSoon: false,
      bulkDiscount: { enabled: true, minQty: 10, discountPercent: 50, label: '', tiers: [{ minQty: 10, discountPercent: 50 }] },
      costPrice: 0,
      badge: mode === 'tech-crafted' ? 'Full-colour print' : 'Hand screen-printed',
      featured: false,
      shortDesc: 'Short summary displayed on the product card.',
      description: 'Detailed product story and print specifications displayed inside the product modal.',
      specs: [
        ['Size', '148 × 210 mm (A5)'],
        ['Print', mode === 'tech-crafted' ? '4-colour precision print' : '2-colour spot screen print'],
      ],
      images: [
        { id: 'photo-1543168256-4ae2229821f1', alt: 'New stationery piece', caption: 'Front view' },
      ],
      useCustomThumbnail: false,
      thumbnailImage: { id: '', alt: 'New stationery piece' },
      colors: store.clone(mode === 'tech-crafted' ? TECH_COLOR_PRESETS.slice(0, 2) : HAND_COLOR_PRESETS.slice(0, 2)),
      textures: store.clone(mode === 'tech-crafted' ? TECH_TEXTURE_PRESETS.slice(0, 2) : HAND_TEXTURE_PRESETS.slice(0, 2)),
      shipping: { weightKg: 0.25, lengthCm: 22, breadthCm: 16, heightCm: 2 },
      reviews: [],
      suggestedHeading: '',
      suggestedProductIds: [],
    };
  }

  function getSlideFromEl(slideEl) {
    if (!slideEl) return null;
    const block = slideEl.closest('[data-mode-block]');
    const modeObj = block && data.modes[block.dataset.modeBlock];
    return (modeObj && Array.isArray(modeObj.slides) && modeObj.slides[Number(slideEl.dataset.slideIdx)]) || null;
  }

  function renderImageThumbnailHtml(imageObj, width = 300) {
    const src = resolveImage(imageObj, width);
    if (!src) return '<div class="ed-image-preview"></div>';
    return `<img class="ed-image-preview" src="${esc(src)}" alt="${esc((imageObj && imageObj.alt) || '')}" />`;
  }

  /* ------------------------------------------------------------------------
     Tab Renderers
     ------------------------------------------------------------------------ */
  function renderActiveTab() {
    updateStatusUI();
    document.querySelectorAll('.ed-nav-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tab === activeTab);
    });

    if (activeTab === 'products') renderProductsTab();
    else if (activeTab === 'reviews') renderReviewsTab();
    else if (activeTab === 'banners') renderBannersTab();
    else if (activeTab === 'categories') renderCategoriesTab();
    else if (activeTab === 'home') renderHomeTab();
    else if (activeTab === 'blogs') renderBlogsTab();
    else if (activeTab === 'settings') renderSettingsTab();
    else if (activeTab === 'suggestions') renderSuggestionsTab();
    else if (activeTab === 'coupons') renderCouponsTab();
    else if (activeTab === 'policies') renderPoliciesTab();
  }

  /* ---------------- 1. Products Tab ---------------- */
  function getFilteredProducts() {
    const q = productFilter.search.trim().toLowerCase();
    return data.products.filter((p) => {
      if (productFilter.mode !== 'all' && p.mode !== productFilter.mode) return false;
      if (productFilter.category !== 'all' && p.category !== productFilter.category) return false;
      if (q) {
        const hay = `${p.name} ${p.sku} ${p.id} ${p.shortDesc}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  const OFFER_PRESETS = ['Best Value', 'New Launch', 'Best Seller', 'Limited Edition', 'Hand Pulled', 'Flagship', 'Special Offer', '2027 Edition', 'Save 20%'];

  function renderPricingAndCopyCardHtml(model, opts = {}) {
    const isVar = Boolean(opts.isVariant);
    const scopeLabel = isVar ? 'Variant' : 'Product';
    const curOfferTag = String(model.offerTag || '');
    const presetMatch = OFFER_PRESETS.includes(curOfferTag) ? curOfferTag : '';
    const fieldAttr = (name) => (isVar ? `data-variant-field="${name}"` : `data-prod-field="${name}"`);
    const presetId = isVar ? 'var-offer-preset' : 'prod-offer-preset';
    const offerInputId = isVar ? 'var-offer-tag' : 'prod-offer-tag';
    const headerHtml = isVar
      ? `
        <div class="ed-card-header">
          <div>
            <p class="ed-kicker">Variant #${opts.varIndex + 1} Details</p>
            <h3 class="ed-card-title">${esc(model.label || 'Untitled Variant')}</h3>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            <label class="ed-variant-default" style="padding-bottom:0" title="Selected automatically when opening product page">
              <input type="radio" name="prod-default-var" data-variant-default ${model.isDefault ? 'checked' : ''} />
              <span>Default</span>
            </label>
            <button type="button" class="ed-btn-mini" data-variant-move="-1" ${opts.varIndex === 0 ? 'disabled' : ''}>←</button>
            <button type="button" class="ed-btn-mini" data-variant-move="1" ${opts.varIndex >= opts.varCount - 1 ? 'disabled' : ''}>→</button>
            <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-dup-variant">Duplicate</button>
            <button type="button" class="ed-btn ed-btn-danger ed-btn-sm" data-variant-del ${opts.varCount <= 1 ? 'disabled title="At least one variant is required — switch Product Type to Standalone instead."' : ''}>Delete</button>
          </div>
        </div>`
      : `
        <div class="ed-card-header">
          <div>
            <h3 class="ed-card-title">Pricing, Offer &amp; Descriptions</h3>
            <p class="ed-help" style="margin:2px 0 0">Standalone pricing, SKU, badge, and copy shown across cards &amp; modal.</p>
          </div>
        </div>`;

    return `
      <div class="ed-card">
        ${headerHtml}
        <div class="ed-form-grid">
          ${isVar ? `
            <div class="ed-field">
              <label>Variant Option Label (button text)</label>
              <input class="ed-input" ${fieldAttr('label')} value="${esc(model.label || '')}" placeholder="e.g. 12 Months, Stamp Finish" />
            </div>
            <div class="ed-field">
              <label>Variant Display Title (Product Page headline)</label>
              <input class="ed-input" ${fieldAttr('name')} value="${esc(model.name || '')}" placeholder="Leave blank to use base Product Name" />
            </div>` : ''}
          <div class="ed-field">
            <label>${scopeLabel} SKU</label>
            <input class="ed-input" ${fieldAttr('sku')} value="${esc(model.sku || '')}" placeholder="HT-..." />
          </div>
          <div class="ed-field">
            <label>${scopeLabel} Price (INR ₹)</label>
            <input class="ed-input" type="number" min="0" step="1" ${fieldAttr('price')} value="${Number(model.price || 0)}" />
          </div>
          <div class="ed-field">
            <label>Strike-out Price (INR ₹ · opt)</label>
            <input class="ed-input" type="number" min="0" step="1" ${fieldAttr('compareAtPrice')} value="${model.compareAtPrice !== undefined ? Number(model.compareAtPrice) : 0}" placeholder="0" />
          </div>
          <div class="ed-field">
            <label>Production Cost (INR ₹ · for CRM profit)</label>
            <input class="ed-input" type="number" min="0" step="1" ${fieldAttr('costPrice')} value="${model.costPrice !== undefined ? Number(model.costPrice) : 0}" placeholder="0" />
          </div>
          <div class="ed-field is-full">
            <label class="ed-checkbox-row">
              <input type="checkbox" ${fieldAttr('showCompareAtPrice')} ${model.showCompareAtPrice ? 'checked' : ''} />
              <span>Show strike-out price near rate on cards &amp; product page</span>
            </label>
          </div>
          <div class="ed-field">
            <label>Modal Meta Tag / Badge Label</label>
            <input class="ed-input" ${fieldAttr('badge')} value="${esc(model.badge || '')}" placeholder="e.g. Flagship · 12 Months" />
          </div>
          <div class="ed-field">
            <label for="${presetId}">Card Offer Tag Preset</label>
            <select class="ed-select" id="${presetId}">
              <option value="">Custom tag…</option>
              ${OFFER_PRESETS.map((tag) => `<option value="${esc(tag)}"${presetMatch === tag ? ' selected' : ''}>${esc(tag)}</option>`).join('')}
            </select>
          </div>
          <div class="ed-field">
            <label for="${offerInputId}">Card Offer Tag Text</label>
            <input class="ed-input" id="${offerInputId}" ${fieldAttr('offerTag')} value="${esc(curOfferTag)}" placeholder="e.g. Best Value, New Launch" />
          </div>
          <div class="ed-field" style="display:flex;align-items:flex-end;padding-bottom:6px">
            <label class="ed-checkbox-row">
              <input type="checkbox" ${fieldAttr('showOfferTag')} ${model.showOfferTag ? 'checked' : ''} />
              <span>Show Offer Tag badge</span>
            </label>
          </div>
          ${isVar ? `
            <div class="ed-field is-full" style="display:flex;align-items:center;gap:18px;flex-wrap:wrap">
              <label class="ed-checkbox-row ed-soldout-toggle">
                <input type="checkbox" ${fieldAttr('soldOut')} ${model.soldOut ? 'checked' : ''} />
                <span>Sold Out (out of stock &amp; disable ordering)</span>
              </label>
              <label class="ed-checkbox-row ed-launching-toggle">
                <input type="checkbox" ${fieldAttr('launchingSoon')} ${model.launchingSoon ? 'checked' : ''} />
                <span>Launching Soon (coming soon &amp; disable ordering)</span>
              </label>
            </div>` : ''}
          <div class="ed-field is-full">
            <label>Short Description (Product Card)</label>
            <textarea class="ed-textarea" ${fieldAttr('shortDesc')}>${esc(model.shortDesc || '')}</textarea>
          </div>
          <div class="ed-field is-full">
            <label>Full Description (About This Piece)</label>
            <textarea class="ed-textarea" style="min-height:105px" ${fieldAttr('description')}>${esc(model.description || '')}</textarea>
          </div>
        </div>
      </div>`;
  }

  function renderSharedProductSectionsHtml(model, opts = {}) {
    const scopeLabel = opts.isVariant ? 'Variant ' : '';
    const imgs = Array.isArray(model.images) ? model.images : [];
    const specs = Array.isArray(model.specs) ? model.specs : [];
    const colors = Array.isArray(model.colors) ? model.colors : [];
    const textures = Array.isArray(model.textures) ? model.textures : [];
    const bd = model.bulkDiscount && typeof model.bulkDiscount === 'object' ? model.bulkDiscount : {};
    const ship = model.shipping && typeof model.shipping === 'object' ? model.shipping : {};

    const useCustomThumb = model.useCustomThumbnail === true;
    const thumbObj = model.thumbnailImage && typeof model.thumbnailImage === 'object'
      ? model.thumbnailImage
      : { id: '', alt: model.name || '' };

    return `
      <!-- ${scopeLabel}Images -->
      <div class="ed-card">
        <div class="ed-card-header">
          <div>
            <h3 class="ed-card-title">${scopeLabel}Images (${imgs.length})</h3>
            <p class="ed-help" style="margin:2px 0 0">${useCustomThumb ? 'Custom thumbnail image is active on cards &amp; previews; gallery stack below opens inside the product page.' : 'First uploaded image in the stack (#1) is used as the product thumbnail.'}</p>
          </div>
          <div class="ed-card-header-actions">
            <label class="ed-btn ed-btn-primary ed-btn-sm ed-bulk-upload-btn" title="Select multiple images at once to append to the gallery">
              + Bulk Upload Images
              <input type="file" accept="image/*" multiple data-img-bulk-upload hidden />
            </label>
            <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-add-prod-img">+ Add Image</button>
          </div>
        </div>
        <div class="ed-bulk-dropzone" data-img-bulk-drop role="button" tabindex="0" aria-label="Bulk upload ${scopeLabel.toLowerCase()}images">
          <input type="file" accept="image/*" multiple data-img-bulk-upload hidden />
          <div class="ed-bulk-dropzone-body">
            <strong>Drop multiple images here</strong> or <span class="ed-bulk-dropzone-link">browse files</span>
            <small>Select multiple images at once — they append in order below so you can arrange them with ↑ / ↓.</small>
          </div>
          <div class="ed-bulk-progress" data-img-bulk-status hidden></div>
        </div>
        <div style="margin-bottom:14px">
          <label class="ed-checkbox-row">
            <input type="checkbox" data-thumb-toggle ${useCustomThumb ? 'checked' : ''} />
            <span>Use custom thumbnail image <small style="font-weight:400;opacity:0.75">(unchecked = first image in the stack is the thumbnail)</small></span>
          </label>
          ${useCustomThumb ? `
            <div class="ed-image-row ed-thumb-custom-row" style="margin-top:10px;border:1.5px solid var(--ink,#111111);background:var(--paper-alt,#FAF8F4)">
              ${renderImageThumbnailHtml(thumbObj, 240)}
              <div class="ed-image-fields">
                <div class="ed-field is-full">
                  <label>Thumbnail Image URL / Photo ID / Upload</label>
                  <div class="ed-url-upload-wrap">
                    <input class="ed-input" data-thumb-field="id" value="${esc(thumbObj.id || '')}" placeholder="photo-... or https://..." />
                    <label class="ed-upload-label">
                      Upload
                      <input type="file" accept="image/*" data-thumb-upload hidden />
                    </label>
                  </div>
                </div>
                <div class="ed-field is-full">
                  <label>Thumbnail Alt Text</label>
                  <input class="ed-input" data-thumb-field="alt" value="${esc(thumbObj.alt || '')}" placeholder="Describe thumbnail image" />
                </div>
              </div>
            </div>` : ''}
        </div>
        <div class="ed-repeat-list">
          ${imgs.map((img, i) => `
            <div class="ed-image-row" data-img-idx="${i}">
              ${renderImageThumbnailHtml(img, 240)}
              <div class="ed-image-fields">
                <div class="ed-field is-full">
                  <label>Image #${i + 1}${i === 0 && !useCustomThumb ? ' <span class="adm-badge" style="margin-left:6px">Active Thumbnail</span>' : ''} · URL / Photo ID / Upload</label>
                  <div class="ed-url-upload-wrap">
                    <input class="ed-input" data-img-field="id" value="${esc(img.id || '')}" placeholder="photo-... or https://..." />
                    <label class="ed-upload-label">
                      Upload
                      <input type="file" accept="image/*" data-img-upload="${i}" hidden />
                    </label>
                  </div>
                </div>
                <div class="ed-field">
                  <label>Caption</label>
                  <input class="ed-input" data-img-field="caption" value="${esc(img.caption || '')}" placeholder="e.g. Desk view" />
                </div>
                <div class="ed-field">
                  <label>Alt Text</label>
                  <input class="ed-input" data-img-field="alt" value="${esc(img.alt || '')}" placeholder="Describe image" />
                </div>
              </div>
              <div class="ed-row-actions">
                <button type="button" class="ed-btn-mini" data-img-move="-1" ${i === 0 ? 'disabled' : ''}>↑</button>
                <button type="button" class="ed-btn-mini" data-img-move="1" ${i === imgs.length - 1 ? 'disabled' : ''}>↓</button>
                <button type="button" class="ed-btn-mini" style="color:var(--danger)" data-img-del>✕</button>
              </div>
            </div>
          `).join('') || '<div class="ed-empty">No images yet. Click + Add Image.</div>'}
        </div>
      </div>

      <!-- ${scopeLabel}Bulk Quantity Discount -->
      ${(() => {
        const tiers = Array.isArray(bd.tiers) && bd.tiers.length
          ? bd.tiers
          : [{ minQty: Number(bd.minQty || 10), discountPercent: Number(bd.discountPercent ?? 50) }];
        return `
        <div class="ed-card">
          <div class="ed-card-header">
            <div>
              <h3 class="ed-card-title">${scopeLabel}Bulk Order Discounts (${tiers.length} ${tiers.length === 1 ? 'tier' : 'tiers'})</h3>
              <p class="ed-help" style="margin:2px 0 0">Add multiple bulk tiers (e.g. 5+ → 50% off, 10+ → 60% off). Highest matching tier applies automatically.</p>
            </div>
            <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
              <label class="ed-checkbox-row" style="font-size:0.84rem">
                <input type="checkbox" data-bulk-field="enabled" ${bd.enabled ? 'checked' : ''} />
                <span>Enable Bulk Offer</span>
              </label>
              <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-add-bulk-tier">+ Add Tier</button>
            </div>
          </div>
          <div class="ed-repeat-list" style="margin-bottom:12px">
            ${tiers.map((t, i) => `
              <div class="ed-bulk-tier-row" data-bulk-tier-idx="${i}">
                <div class="ed-field">
                  <label>Min Qty</label>
                  <input class="ed-input" type="number" min="2" max="10000" step="1" data-bulk-tier-field="minQty" value="${Number(t.minQty || 2)}" />
                </div>
                <div class="ed-field">
                  <label>Discount (%)</label>
                  <input class="ed-input" type="number" min="0" max="99" step="1" data-bulk-tier-field="discountPercent" value="${Number(t.discountPercent ?? 0)}" />
                </div>
                <span class="ed-bulk-tier-summary">Buy ${Number(t.minQty || 2)}+ → ${Number(t.discountPercent ?? 0)}% off</span>
                <button type="button" class="ed-btn-mini" style="color:var(--danger)" data-bulk-tier-del title="Remove bulk tier">✕</button>
              </div>
            `).join('') || '<div class="ed-empty">No bulk tiers configured yet. Click + Add Tier.</div>'}
          </div>
          <div class="ed-form-grid">
            <div class="ed-field is-full">
              <label>Custom Description Note (optional — leave blank to list all tiers automatically)</label>
              <input class="ed-input" data-bulk-field="label" value="${esc(bd.label || '')}" placeholder="e.g. Bulk pricing: 5+ → 50% off · 10+ → 60% off!" />
            </div>
          </div>
          <div style="margin-top:10px;display:flex;justify-content:flex-end">
            <button type="button" class="ed-btn ed-btn-ghost ed-btn-sm" id="btn-apply-bulk-all">Apply Bulk Rules to All Products</button>
          </div>
        </div>`;
      })()}

      <!-- ${scopeLabel}Specifications -->
      <div class="ed-card">
        <div class="ed-card-header">
          <h3 class="ed-card-title">${scopeLabel}Specifications (${specs.length})</h3>
          <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-add-spec">+ Add Spec</button>
        </div>
        <div class="ed-repeat-list">
          ${specs.map((pair, i) => `
            <div class="ed-inline-row" data-spec-idx="${i}">
              <input class="ed-input" data-spec-part="0" value="${esc(pair[0] || '')}" placeholder="Label (e.g. Size)" />
              <input class="ed-input" data-spec-part="1" value="${esc(pair[1] || '')}" placeholder="Value (e.g. 105 × 148 mm)" />
              <div style="display:flex;gap:4px">
                <button type="button" class="ed-btn-mini" data-spec-move="-1" ${i === 0 ? 'disabled' : ''}>↑</button>
                <button type="button" class="ed-btn-mini" data-spec-move="1" ${i === specs.length - 1 ? 'disabled' : ''}>↓</button>
                <button type="button" class="ed-btn-mini" style="color:var(--danger)" data-spec-del>✕</button>
              </div>
            </div>
          `).join('') || '<div class="ed-empty">No specifications yet.</div>'}
        </div>
      </div>

      <!-- ${scopeLabel}Shiprocket Parcel Weight & Dimensions -->
      <div class="ed-card">
        <div class="ed-card-header">
          <div>
            <h3 class="ed-card-title">${scopeLabel}Shipping Weight &amp; Box Size (Shiprocket)</h3>
            <p class="ed-help" style="margin:2px 0 0">Used automatically when pushing paid orders to Shiprocket.</p>
          </div>
        </div>
        <div class="ed-form-grid">
          <div class="ed-field">
            <label>Weight (kg)</label>
            <input class="ed-input" type="number" min="0.05" step="0.01" data-prod-ship="weightKg" value="${Number(ship.weightKg || 0.25)}" />
          </div>
          <div class="ed-field">
            <label>Length (cm)</label>
            <input class="ed-input" type="number" min="1" step="0.5" data-prod-ship="lengthCm" value="${Number(ship.lengthCm || 22)}" />
          </div>
          <div class="ed-field">
            <label>Breadth (cm)</label>
            <input class="ed-input" type="number" min="1" step="0.5" data-prod-ship="breadthCm" value="${Number(ship.breadthCm || 16)}" />
          </div>
          <div class="ed-field">
            <label>Height (cm)</label>
            <input class="ed-input" type="number" min="0.5" step="0.5" data-prod-ship="heightCm" value="${Number(ship.heightCm || 2)}" />
          </div>
        </div>
      </div>

      <!-- ${scopeLabel}Colours & Textures -->
      <div class="ed-card">
        <div class="ed-card-header">
          <h3 class="ed-card-title">${scopeLabel}Colours &amp; Paper Textures</h3>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-add-color">+ Add Colour</button>
            <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-add-texture">+ Add Texture</button>
          </div>
        </div>

        <p class="ed-kicker" style="margin-bottom:8px">Colours</p>
        <div class="ed-repeat-list" style="margin-bottom:10px">
          ${colors.map((c, i) => `
            <div class="ed-color-row" data-color-idx="${i}">
              <input class="ed-input" data-color-field="name" value="${esc(c.name || '')}" placeholder="Colour name" />
              <label class="ed-color-picker-wrap">
                <span>Ink 1</span>
                <input type="color" class="ed-color-picker" data-color-field="primary" value="${esc(c.primary || '#111111')}" />
              </label>
              <label class="ed-color-picker-wrap">
                <span>Ink 2</span>
                <input type="color" class="ed-color-picker" data-color-field="accent" value="${esc(c.accent || '#C63626')}" />
              </label>
              <button type="button" class="ed-btn-mini" style="color:var(--danger)" data-color-del>✕</button>
            </div>
          `).join('') || '<div class="ed-empty">No colours added.</div>'}
        </div>
        <div class="ed-chip-row" style="margin-bottom:18px">
          <button type="button" class="ed-btn-mini" id="btn-preset-hand-colors">+ Apply Hand Crafted Palette</button>
          <button type="button" class="ed-btn-mini" id="btn-preset-tech-colors">+ Apply Tech Crafted Palette</button>
        </div>

        <p class="ed-kicker" style="margin-bottom:8px">Paper / Texture Options</p>
        <div class="ed-repeat-list">
          ${textures.map((t, i) => `
            <div class="ed-inline-row" style="grid-template-columns:1fr auto" data-tex-idx="${i}">
              <input class="ed-input" data-tex-val value="${esc(t)}" placeholder="e.g. Evolution Board 350gsm" />
              <button type="button" class="ed-btn-mini" style="color:var(--danger)" data-tex-del>✕</button>
            </div>
          `).join('') || '<div class="ed-empty">No paper textures added.</div>'}
        </div>
        <div class="ed-chip-row">
          <button type="button" class="ed-btn-mini" id="btn-preset-hand-textures">+ Apply Hand Board Presets</button>
          <button type="button" class="ed-btn-mini" id="btn-preset-tech-textures">+ Apply Tech Stock Presets</button>
        </div>
      </div>`;
  }

  function renderProductsTab() {
    const filtered = getFilteredProducts();
    const selected = getSelectedProduct();
    const catEntries = Object.entries(data.categories);
    const modeEntries = Object.entries(data.modes);

    const listHtml = filtered.length
      ? filtered.map((p) => {
        const thumbObj = getProductLeadThumb(p);
        const thumb = thumbObj ? resolveImage(thumbObj, 120) : '';
        const catLabel = (data.categories[p.category] && data.categories[p.category].label) || p.category;
        const active = selected && selected.id === p.id;
        const pIsVar = isVariantModeProduct(p);
        const vCount = Array.isArray(p.variants) ? p.variants.filter((v) => v && String(v.label || '').trim()).length : 0;
        return `
          <button type="button" class="ed-product-item${active ? ' is-selected' : ''}" data-select-product="${esc(p.id)}">
            ${thumb ? `<img class="ed-product-thumb" src="${esc(thumb)}" alt="" />` : '<div class="ed-product-thumb"></div>'}
            <div style="min-width:0">
              <div class="ed-product-item-name">${renderProductListNameHtml(p)}</div>
              <div class="ed-product-item-meta">
                <span>${esc(catLabel)} · ${p.mode === 'tech-crafted' ? 'Tech' : 'Hand'} · ${pIsVar ? `${vCount} variants` : 'Standalone'}</span>
                <span class="ed-product-item-price">₹${Number(getProductDisplayPrice(p)).toLocaleString('en-IN')}</span>
              </div>
            </div>
          </button>`;
      }).join('')
      : '<div class="ed-empty">No products match your filter.</div>';

    let detailHtml = '<div class="ed-empty">Select a product or click <strong>+ Add Product</strong> to create one.</div>';
    if (selected) {
      const idxInAll = data.products.findIndex((p) => p.id === selected.id);
      const isVarMode = isVariantModeProduct(selected);
      if (isVarMode) {
        if (!Array.isArray(selected.variants) || !selected.variants.length) {
          selected.variants = [createVariantFromProduct(selected, 'Option 1', true)];
        }
        if (selectedVariantEditIdx >= selected.variants.length || selectedVariantEditIdx < 0) {
          const defIdx = selected.variants.findIndex((v) => v.isDefault);
          selectedVariantEditIdx = defIdx === -1 ? 0 : defIdx;
        }
      }

      const variantOptions = [];
      (selected.colors || []).forEach((c) => {
        (selected.textures || []).forEach((t) => {
          variantOptions.push(`${c.name} · ${t}`);
        });
      });
      if (isVarMode) {
        (selected.variants || []).forEach((v) => {
          if (v && v.label) variantOptions.push(v.label);
        });
      }

      const matchingSugg = ensureSuggestionsArr().filter((r) => r.active !== false && String(r.productId || '') === selected.id);
      const freeGiftBanner = matchingSugg.length
        ? `<div class="ed-info-note" style="margin-bottom:14px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
            <span><strong>Cart Suggestion Active:</strong> ${matchingSugg.map((r) => `${r.rewardType === 'discounted' ? `₹${Number(r.offerPrice || 0)} offer` : 'FREE'} on ₹${Number(r.minOrder || 0).toLocaleString('en-IN')}+`).join(' · ')}</span>
            <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-goto-suggestions">Manage Cart Suggestions →</button>
          </div>`
        : '';

      let modeBodyHtml = '';
      if (!isVarMode) {
        modeBodyHtml = `
          <div data-edit-scope="product">
            ${renderPricingAndCopyCardHtml(selected, { isVariant: false })}
            ${renderSharedProductSectionsHtml(selected, { isVariant: false })}
          </div>`;
      } else {
        const activeVar = ensureVariantFullFields(selected, selected.variants[selectedVariantEditIdx]);
        const tabsHtml = selected.variants.map((v, i) => `
          <button type="button" class="ed-var-tab-btn${i === selectedVariantEditIdx ? ' is-active' : ''}${v.soldOut ? ' is-soldout' : (v.launchingSoon ? ' is-launching' : '')}" data-select-variant-tab="${i}">
            ${renderVariantTabInnerHtml(v, i)}
          </button>`).join('');

        modeBodyHtml = `
          <div class="ed-card">
            <div class="ed-card-header">
              <div>
                <h3 class="ed-card-title">Variants (${selected.variants.length})</h3>
                <p class="ed-help" style="margin:2px 0 0">Select a variant pill below to edit its own separate rate, SKU, gallery images, specifications, descriptions, and shipping size.</p>
              </div>
              <button type="button" class="ed-btn ed-btn-primary ed-btn-sm" id="btn-add-variant">+ Add Variant</button>
            </div>
            <div class="ed-form-grid">
              <div class="ed-field is-full">
                <label for="prod-variant-label">Option Selector Title (shown above variant choices on Product page)</label>
                <input class="ed-input" id="prod-variant-label" data-prod-field="variantLabel" value="${esc(selected.variantLabel || '')}" placeholder="e.g. Duration, Edge Finish, Edition (defaults to Option)" />
              </div>
            </div>
            <div class="ed-var-tabs" role="tablist" aria-label="Product variants">${tabsHtml}</div>
          </div>

          <div class="ed-var-editor-shell" data-edit-scope="variant" data-variant-idx="${selectedVariantEditIdx}">
            ${renderPricingAndCopyCardHtml(activeVar, { isVariant: true, varIndex: selectedVariantEditIdx, varCount: selected.variants.length })}
            ${renderSharedProductSectionsHtml(activeVar, { isVariant: true })}
          </div>`;
      }

      detailHtml = `
        <div class="ed-card">
          <div class="ed-card-header">
            <div>
              <p class="ed-kicker">Editing product #${idxInAll + 1}</p>
              <h2 class="ed-card-title" id="ed-prod-heading">${esc(selected.name)}</h2>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="ed-btn ed-btn-ghost ed-btn-sm" data-prod-move="-1" ${idxInAll <= 0 ? 'disabled' : ''}>↑ Up</button>
              <button type="button" class="ed-btn ed-btn-ghost ed-btn-sm" data-prod-move="1" ${idxInAll >= data.products.length - 1 ? 'disabled' : ''}>↓ Down</button>
              <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-dup-product">Duplicate</button>
              <button type="button" class="ed-btn ed-btn-danger ed-btn-sm" id="btn-del-product">Delete</button>
            </div>
          </div>
          ${freeGiftBanner}

          <div class="ed-form-grid">
            <div class="ed-field is-full">
              <label for="prod-name">Product Card Name (Base Listing Title)</label>
              <input class="ed-input" id="prod-name" data-prod-field="name" value="${esc(selected.name)}" />
            </div>
            <div class="ed-field">
              <label for="prod-id">Product ID (URL slug)</label>
              <input class="ed-input" id="prod-id" data-prod-field="id" value="${esc(selected.id)}" />
            </div>
            <div class="ed-field">
              <label for="prod-mode">Craft Mode</label>
              <select class="ed-select" id="prod-mode" data-prod-field="mode">
                ${modeEntries.map(([k, m]) => `<option value="${esc(k)}"${selected.mode === k ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}
              </select>
            </div>
            <div class="ed-field">
              <label for="prod-category">Category</label>
              <select class="ed-select" id="prod-category" data-prod-field="category">
                ${catEntries.map(([k, c]) => `<option value="${esc(k)}"${selected.category === k ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}
              </select>
            </div>
            <div class="ed-field" style="display:flex;align-items:flex-end;gap:16px;flex-wrap:wrap;padding-bottom:6px">
              <label class="ed-checkbox-row">
                <input type="checkbox" data-prod-field="featured" ${selected.featured ? 'checked' : ''} />
                <span>Pin on Home page</span>
              </label>
              <label class="ed-checkbox-row ed-soldout-toggle">
                <input type="checkbox" data-prod-field="soldOut" ${selected.soldOut ? 'checked' : ''} />
                <span>Sold Out tag</span>
              </label>
              <label class="ed-checkbox-row ed-launching-toggle">
                <input type="checkbox" data-prod-field="launchingSoon" ${selected.launchingSoon ? 'checked' : ''} />
                <span>Launching Soon</span>
              </label>
            </div>
            <div class="ed-field is-full">
              <label>Product Type <small style="font-weight:400;opacity:0.7">(Only one mode can be active)</small></label>
              <div class="ed-prod-type-switch" role="radiogroup" aria-label="Product Type">
                <label class="ed-prod-type-opt${!isVarMode ? ' is-selected' : ''}">
                  <input type="radio" name="prod-type-radio" data-prod-type-choice="standalone" ${!isVarMode ? 'checked' : ''} />
                  <div>
                    <strong>Standalone Product</strong>
                    <span>Single fixed price, gallery, specs &amp; details (no variant picker)</span>
                  </div>
                </label>
                <label class="ed-prod-type-opt${isVarMode ? ' is-selected' : ''}">
                  <input type="radio" name="prod-type-radio" data-prod-type-choice="variants" ${isVarMode ? 'checked' : ''} />
                  <div>
                    <strong>Product with Variants</strong>
                    <span>Switchable options where every variant has its own images, specs, pricing &amp; details</span>
                  </div>
                </label>
              </div>
            </div>
          </div>
        </div>

        ${modeBodyHtml}

        <!-- Product Reviews -->
        <div class="ed-card">
          <div class="ed-card-header">
            <div>
              <h3 class="ed-card-title">Product Reviews (${(selected.reviews || []).length})</h3>
              <p class="ed-help" style="margin:2px 0 0">Add, edit, or delete customer reviews for this product.</p>
            </div>
            <button type="button" class="ed-btn ed-btn-primary ed-btn-sm" id="btn-add-prod-review">+ Add Review</button>
          </div>
          <div class="ed-repeat-list">
            ${(selected.reviews || []).map((r, i) => renderReviewCardHtml(r, i, variantOptions)).join('')
              || '<div class="ed-empty">No reviews on this product yet. Click <strong>+ Add Review</strong> to create one.</div>'}
          </div>
        </div>

        <!-- Suggested Products (Below Reviews) -->
        <div class="ed-card">
          <div class="ed-card-header">
            <div>
              <h3 class="ed-card-title">Suggested Products (${(selected.suggestedProductIds || []).length})</h3>
              <p class="ed-help" style="margin:2px 0 0">Displayed at the bottom of this product page right after Customer Reviews.</p>
            </div>
            <button type="button" class="ed-btn ed-btn-ghost ed-btn-sm" id="btn-clear-prod-sugg">Clear All</button>
          </div>
          <div class="ed-form-grid" style="margin-bottom:12px">
            <div class="ed-field is-full">
              <label for="prod-suggested-heading">Section Heading (optional — defaults to "You May Also Like")</label>
              <input class="ed-input" id="prod-suggested-heading" data-prod-field="suggestedHeading" value="${esc(selected.suggestedHeading || '')}" placeholder="You May Also Like" />
            </div>
          </div>
          <label class="ed-kicker" id="ed-prod-sugg-label" style="display:block;margin-bottom:8px">Select Products to Suggest (${(selected.suggestedProductIds || []).length} selected)</label>
          <div class="ed-trigger-grid">
            ${data.products.filter((other) => other.id !== selected.id).map((other) => {
              const catLabel = (data.categories[other.category] && data.categories[other.category].label) || other.category;
              const checked = Array.isArray(selected.suggestedProductIds) && selected.suggestedProductIds.includes(other.id);
              return `
                <label class="ed-checkbox-row" style="font-size:0.82rem">
                  <input type="checkbox" data-prod-sugg-id="${esc(other.id)}" ${checked ? 'checked' : ''} />
                  <span>${esc(other.name)} <small style="opacity:0.65">(${esc(catLabel)})</small></span>
                </label>`;
            }).join('') || '<div class="ed-empty">Add more products to the catalog to cross-sell here.</div>'}
          </div>
        </div>
      `;
    }

    els.main.innerHTML = `
      <div class="ed-section-head">
        <div>
          <p class="ed-kicker">Catalog Management</p>
          <h1 class="ed-title">Products</h1>
          <p class="ed-subtitle">Update existing products, add new items, change prices/images/variants, delete or reorder products, and manage their reviews.</p>
        </div>
        <button type="button" class="ed-btn ed-btn-primary" id="btn-add-product">+ Add Product</button>
      </div>

      <div class="ed-products-layout">
        <div class="ed-product-list-panel">
          <div class="ed-list-filters">
            <input class="ed-input" id="prod-filter-search" type="search" placeholder="Search name, SKU, ID..." value="${esc(productFilter.search)}" />
            <div class="ed-filter-row">
              <select class="ed-select" id="prod-filter-mode">
                <option value="all"${productFilter.mode === 'all' ? ' selected' : ''}>All Modes</option>
                ${modeEntries.map(([k, m]) => `<option value="${esc(k)}"${productFilter.mode === k ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}
              </select>
              <select class="ed-select" id="prod-filter-category">
                <option value="all"${productFilter.category === 'all' ? ' selected' : ''}>All Categories</option>
                ${catEntries.map(([k, c]) => `<option value="${esc(k)}"${productFilter.category === k ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="ed-product-items" id="ed-product-items">${listHtml}</div>
        </div>

        <div class="ed-product-editor" id="ed-product-editor">${detailHtml}</div>
      </div>
    `;
  }

  function renderReviewCardHtml(r, idx, variantOptions = [], productBadge = null) {
    const rating = Number(r.rating || 5);
    const starsHtml = [1, 2, 3, 4, 5].map((n) =>
      `<button type="button" class="ed-star-btn${n <= rating ? ' is-on' : ''}" data-rev-star="${n}" aria-label="${n} star">★</button>`
    ).join('');

    return `
      <div class="ed-review-card" data-rev-idx="${idx}" ${productBadge ? `data-rev-prod="${esc(productBadge.id)}"` : ''}>
        <div class="ed-review-top">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            ${productBadge ? `<span class="ed-pill-tag">${esc(productBadge.name)}</span>` : ''}
            <div class="ed-star-picker" title="Click to set star rating">${starsHtml}</div>
            <label class="ed-checkbox-row" style="font-size:0.8rem">
              <input type="checkbox" data-rev-field="featuredOnHome" ${r.featuredOnHome ? 'checked' : ''} />
              <span>Show on Homepage</span>
            </label>
          </div>
          <button type="button" class="ed-btn ed-btn-danger ed-btn-sm" data-rev-del>Delete Review</button>
        </div>
        <div class="ed-form-grid">
          <div class="ed-field">
            <label>Author Name</label>
            <input class="ed-input" data-rev-field="author" value="${esc(r.author || '')}" placeholder="Customer name" />
          </div>
          <div class="ed-field">
            <label>Location</label>
            <input class="ed-input" data-rev-field="location" value="${esc(r.location || '')}" placeholder="City / Area" />
          </div>
          <div class="ed-field">
            <label>Date</label>
            <input class="ed-input" data-rev-field="date" value="${esc(r.date || '')}" placeholder="e.g. 02 Dec 2026" />
          </div>
          <div class="ed-field">
            <label>Purchased Variant</label>
            <input class="ed-input" data-rev-field="variant" list="rev-variants-${idx}" value="${esc(r.variant || '')}" placeholder="Colour · Paper texture" />
            ${variantOptions.length ? `<datalist id="rev-variants-${idx}">${variantOptions.map((v) => `<option value="${esc(v)}"></option>`).join('')}</datalist>` : ''}
          </div>
          <div class="ed-field is-full">
            <label>Review Text</label>
            <textarea class="ed-textarea" data-rev-field="text" placeholder="Customer feedback...">${esc(r.text || '')}</textarea>
          </div>
          <div class="ed-field is-full">
            <label>Review Photos (${(r.images || []).length} · shown inside Product Details only, hidden on Homepage)</label>
            <div class="ed-rev-photos-bar">
              ${(r.images || []).map((im, imgIdx) => {
                const src = resolveImage(im, 200);
                return `<div class="ed-rev-thumb-wrap">${src ? `<img src="${esc(src)}" alt="" />` : ''}<button type="button" class="ed-rev-thumb-del" data-rev-img-del="${imgIdx}" title="Remove photo">✕</button></div>`;
              }).join('')}
              <label class="ed-upload-label">
                + Upload Photo
                <input type="file" accept="image/*" data-rev-img-upload hidden />
              </label>
              <div class="ed-url-upload-wrap" style="flex:1;min-width:200px">
                <input class="ed-input" data-rev-img-url placeholder="Or paste image URL / photo ID..." />
                <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" data-rev-img-add>+ Add</button>
              </div>
            </div>
          </div>
        </div>
      </div>`;
  }

  /* ---------------- 2. Global Reviews Tab ---------------- */
  function renderReviewsTab() {
    const q = reviewFilter.search.trim().toLowerCase();
    const cards = [];
    let homeSelectedCount = 0;

    data.products.forEach((p) => {
      (p.reviews || []).forEach((r) => {
        if (r.featuredOnHome) homeSelectedCount += 1;
      });
      if (reviewFilter.productId !== 'all' && p.id !== reviewFilter.productId) return;
      (p.reviews || []).forEach((r, idx) => {
        const rating = Number(r.rating || 5);
        if (reviewFilter.rating === 'featured' && !r.featuredOnHome) return;
        if (reviewFilter.rating !== 'all' && reviewFilter.rating !== 'featured') {
          if (reviewFilter.rating === 'low' && rating > 3) return;
          if (reviewFilter.rating !== 'low' && rating !== Number(reviewFilter.rating)) return;
        }
        if (q) {
          const hay = `${r.author} ${r.location} ${r.text} ${r.variant} ${p.name}`.toLowerCase();
          if (!hay.includes(q)) return;
        }
        cards.push(renderReviewCardHtml(r, idx, [], { id: p.id, name: p.name }));
      });
    });

    els.main.innerHTML = `
      <div class="ed-section-head">
        <div>
          <p class="ed-kicker">Customer Feedback</p>
          <h1 class="ed-title">Reviews Manager</h1>
          <p class="ed-subtitle">Add reviews to any product, edit ratings/quotes, or remove reviews across your entire store.</p>
        </div>
      </div>

      <div class="ed-card">
        <div class="ed-card-header">
          <h2 class="ed-card-title">Quick Add Review</h2>
        </div>
        <div class="ed-form-grid">
          <div class="ed-field">
            <label for="new-rev-prod">Product</label>
            <select class="ed-select" id="new-rev-prod">
              ${data.products.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${p.mode === 'tech-crafted' ? 'Tech' : 'Hand'})</option>`).join('')}
            </select>
          </div>
          <div class="ed-field">
            <label for="new-rev-rating">Rating</label>
            <select class="ed-select" id="new-rev-rating">
              <option value="5">5 ★ — Excellent</option>
              <option value="4">4 ★ — Very Good</option>
              <option value="3">3 ★ — Good</option>
              <option value="2">2 ★ — Fair</option>
              <option value="1">1 ★ — Poor</option>
            </select>
          </div>
          <div class="ed-field">
            <label for="new-rev-author">Author</label>
            <input class="ed-input" id="new-rev-author" placeholder="e.g. Meenakshi S." />
          </div>
          <div class="ed-field">
            <label for="new-rev-location">Location</label>
            <input class="ed-input" id="new-rev-location" placeholder="e.g. Adyar, Chennai" />
          </div>
          <div class="ed-field">
            <label for="new-rev-date">Date</label>
            <input class="ed-input" id="new-rev-date" value="${esc(formatTodayDate())}" />
          </div>
          <div class="ed-field">
            <label for="new-rev-variant">Variant (optional)</label>
            <input class="ed-input" id="new-rev-variant" placeholder="e.g. Black + Vermilion Red · Evolution Board 350gsm" />
          </div>
          <div class="ed-field is-full">
            <label for="new-rev-text">Review Text</label>
            <textarea class="ed-textarea" id="new-rev-text" placeholder="Write the customer review..."></textarea>
          </div>
          <div class="ed-field is-full">
            <label>Review Photos (${pendingQuickReviewImages.length} · shown in Product Details only, hidden on Homepage)</label>
            <div class="ed-rev-photos-bar">
              ${pendingQuickReviewImages.map((im, idx) => {
                const src = resolveImage(im, 200);
                return `<div class="ed-rev-thumb-wrap">${src ? `<img src="${esc(src)}" alt="" />` : ''}<button type="button" class="ed-rev-thumb-del" data-new-rev-img-del="${idx}" title="Remove photo">✕</button></div>`;
              }).join('')}
              <label class="ed-upload-label">
                + Upload Photo
                <input type="file" accept="image/*" id="new-rev-img-upload" hidden />
              </label>
              <div class="ed-url-upload-wrap" style="flex:1;min-width:200px">
                <input class="ed-input" id="new-rev-img-url" placeholder="Or paste image URL / photo ID..." />
                <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-new-rev-img-add">+ Add</button>
              </div>
            </div>
          </div>
          <div class="ed-field is-full">
            <label class="ed-checkbox-row">
              <input type="checkbox" id="new-rev-home" />
              <span>Feature on Homepage (as a notification card)</span>
            </label>
          </div>
        </div>
        <div style="margin-top:12px">
          <button type="button" class="ed-btn ed-btn-primary" id="btn-quick-add-review">+ Add Review to Product</button>
        </div>
      </div>

      <div class="ed-card">
        <div class="ed-card-header">
          <div>
            <h2 class="ed-card-title">All Reviews (${cards.length})</h2>
            <p class="ed-help" style="margin:2px 0 0"><strong id="ed-home-rev-count">${homeSelectedCount}</strong> selected to show as notification cards on the Homepage.</p>
          </div>
          <label class="ed-checkbox-row" title="Controls whether the Homepage Reviews section is visible on the landing page (synced with Home &amp; Story)">
            <input type="checkbox" data-hs-field="showHomeReviews" ${data.homeSections?.showHomeReviews !== false ? 'checked' : ''} />
            <span>Show section on Homepage</span>
          </label>
        </div>
        <div class="ed-form-grid-3" style="margin-bottom:14px">
          <div class="ed-field">
            <label for="rev-filter-search">Search</label>
            <input class="ed-input" id="rev-filter-search" type="search" placeholder="Search author, text, product..." value="${esc(reviewFilter.search)}" />
          </div>
          <div class="ed-field">
            <label for="rev-filter-prod">Filter by Product</label>
            <select class="ed-select" id="rev-filter-prod">
              <option value="all"${reviewFilter.productId === 'all' ? ' selected' : ''}>All Products</option>
              ${data.products.map((p) => `<option value="${esc(p.id)}"${reviewFilter.productId === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}
            </select>
          </div>
          <div class="ed-field">
            <label for="rev-filter-rating">Filter by Rating / Homepage</label>
            <select class="ed-select" id="rev-filter-rating">
              <option value="all"${reviewFilter.rating === 'all' ? ' selected' : ''}>All Reviews</option>
              <option value="featured"${reviewFilter.rating === 'featured' ? ' selected' : ''}>Selected for Homepage (${homeSelectedCount})</option>
              <option value="5"${reviewFilter.rating === '5' ? ' selected' : ''}>5 Stars</option>
              <option value="4"${reviewFilter.rating === '4' ? ' selected' : ''}>4 Stars</option>
              <option value="low"${reviewFilter.rating === 'low' ? ' selected' : ''}>3 Stars &amp; below</option>
            </select>
          </div>
        </div>
        <div class="ed-repeat-list">
          ${cards.join('') || '<div class="ed-empty">No reviews match your filter.</div>'}
        </div>
      </div>
    `;
  }

  /* ---------------- 3. Banners & Hero Tab ---------------- */
  const HERO_LAYOUTS = [
    {
      id: 'split-classic',
      name: 'Split Editorial',
      desc: 'Copy & specs on the left, framed photo on the right.',
      thumb: `
        <div class="ed-layout-thumb is-split" aria-hidden="true">
          <div class="ed-lt-col">
            <div style="display:flex;flex-direction:column;gap:4px">
              <div class="ed-lt-line" style="width:36%;height:5px"></div>
              <div class="ed-lt-line" style="width:92%;height:7px"></div>
              <div class="ed-lt-line is-sm"></div>
            </div>
            <div class="ed-lt-line" style="width:100%;height:3px;opacity:0.3"></div>
          </div>
          <div class="ed-lt-img"></div>
        </div>`,
    },
    {
      id: 'poster-overlay',
      name: 'Full-Bleed Poster',
      desc: 'Edge-to-edge hero image with light editorial overlay.',
      thumb: `
        <div class="ed-layout-thumb is-poster" aria-hidden="true">
          <div style="display:flex;flex-direction:column;gap:4px">
            <div class="ed-lt-line is-light" style="width:32%;height:5px"></div>
            <div class="ed-lt-line is-light" style="width:74%;height:7px"></div>
            <div class="ed-lt-line is-light is-sm"></div>
            <div class="ed-lt-line is-light" style="width:100%;height:2px;opacity:0.4"></div>
          </div>
        </div>`,
    },
    {
      id: 'stacked-broadsheet',
      name: 'Centered Broadsheet',
      desc: 'Centered headline & specs above a wide panoramic photo.',
      thumb: `
        <div class="ed-layout-thumb is-broadsheet" aria-hidden="true">
          <div style="width:70%;display:flex;flex-direction:column;align-items:center;gap:3px">
            <div class="ed-lt-line" style="width:45%;height:5px"></div>
            <div class="ed-lt-line" style="width:90%;height:4px"></div>
          </div>
          <div class="ed-lt-img" style="width:100%"></div>
        </div>`,
    },
  ];

  function renderHeroSlideEditor(modeKey, slide, idx, total) {
    const hero = slide.hero || {};
    const activeLayout = slide.layout || 'split-classic';
    return `
      <div class="ed-slide-card" data-slide-idx="${idx}">
        <div class="ed-card-header">
          <div>
            <p class="ed-kicker">Banner ${idx + 1} of ${total}</p>
            <h3 class="ed-card-title ed-slide-title">${esc(slide.title || 'Untitled banner')}</h3>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="ed-btn ed-btn-ghost ed-btn-sm" data-slide-move="-1" ${idx === 0 ? 'disabled' : ''}>↑ Up</button>
            <button type="button" class="ed-btn ed-btn-ghost ed-btn-sm" data-slide-move="1" ${idx === total - 1 ? 'disabled' : ''}>↓ Down</button>
            <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" data-slide-dup>Duplicate</button>
            <button type="button" class="ed-btn ed-btn-danger ed-btn-sm" data-slide-del ${total <= 1 ? 'disabled' : ''}>Delete</button>
          </div>
        </div>

        <p class="ed-kicker" style="margin:0 0 8px">Banner Layout Design</p>
        <div class="ed-layout-picker" role="radiogroup" aria-label="Banner ${idx + 1} layout">
          ${HERO_LAYOUTS.map((l) => `
            <button type="button" class="ed-layout-card${activeLayout === l.id ? ' is-selected' : ''}" role="radio" aria-checked="${activeLayout === l.id}" data-mode-layout="${esc(l.id)}">
              ${l.thumb}
              <div>
                <div class="ed-layout-name">${esc(l.name)}</div>
                <div class="ed-layout-desc">${esc(l.desc)}</div>
              </div>
            </button>
          `).join('')}
        </div>

        <div class="ed-form-grid">
          <div class="ed-field is-full">
            <label>Edition Pill Tag</label>
            <input class="ed-input" data-slide-field="editionTag" value="${esc(slide.editionTag || '')}" />
          </div>
          <div class="ed-field is-full">
            <label>Banner Headline</label>
            <input class="ed-input" data-slide-field="title" value="${esc(slide.title || '')}" />
          </div>
          <div class="ed-field is-full">
            <label>Banner Description</label>
            <textarea class="ed-textarea" data-slide-field="desc">${esc(slide.desc || '')}</textarea>
          </div>
          <div class="ed-field">
            <label>Primary CTA Button Text</label>
            <input class="ed-input" data-slide-field="primaryCtaLabel" value="${esc(slide.primaryCtaLabel || '')}" />
          </div>
          <div class="ed-field">
            <label>Primary CTA Link</label>
            <input class="ed-input" data-slide-field="primaryCtaHref" value="${esc(slide.primaryCtaHref || '')}" />
          </div>
          <div class="ed-field">
            <label>Secondary CTA Button Text</label>
            <input class="ed-input" data-slide-field="secondaryCtaLabel" value="${esc(slide.secondaryCtaLabel || '')}" />
          </div>
          <div class="ed-field">
            <label>Secondary CTA Link</label>
            <input class="ed-input" data-slide-field="secondaryCtaHref" value="${esc(slide.secondaryCtaHref || '')}" />
          </div>
        </div>

        <p class="ed-kicker" style="margin:18px 0 8px">Banner Image</p>
        <div class="ed-image-row">
          ${renderImageThumbnailHtml(hero, 300)}
          <div class="ed-image-fields">
            <div class="ed-field is-full">
              <label>Image URL / Unsplash Photo ID / Upload</label>
              <div class="ed-url-upload-wrap">
                <input class="ed-input" data-slide-hero="id" value="${esc(hero.id || '')}" />
                <label class="ed-upload-label">
                  Upload
                  <input type="file" accept="image/*" data-slide-upload="${esc(modeKey)}:${idx}" hidden />
                </label>
              </div>
            </div>
            <div class="ed-field">
              <label>Caption Badge</label>
              <input class="ed-input" data-slide-hero="caption" value="${esc(hero.caption || '')}" />
            </div>
            <div class="ed-field">
              <label>Alt Text</label>
              <input class="ed-input" data-slide-hero="alt" value="${esc(hero.alt || '')}" />
            </div>
          </div>
          <div></div>
        </div>
      </div>`;
  }

  function renderModeHeroEditor(modeKey, modeObj) {
    const slides = Array.isArray(modeObj.slides) ? modeObj.slides : [];

    return `
      <div class="ed-card" data-mode-block="${esc(modeKey)}">
        <div class="ed-card-header">
          <div>
            <p class="ed-kicker">Mode Key: ${esc(modeKey)} · ${slides.length} ${slides.length === 1 ? 'banner' : 'banners'}</p>
            <h2 class="ed-card-title">${esc(modeObj.label)} Hero Banners</h2>
          </div>
          <button type="button" class="ed-btn ed-btn-primary ed-btn-sm" data-slide-add>+ Add Banner</button>
        </div>

        <div class="ed-form-grid">
          <div class="ed-field">
            <label>Mode Switcher Label</label>
            <input class="ed-input" data-mode-field="label" value="${esc(modeObj.label || '')}" />
          </div>
          <div class="ed-field">
            <label>Mobile Short Label</label>
            <input class="ed-input" data-mode-field="shortLabel" value="${esc(modeObj.shortLabel || '')}" />
          </div>
        </div>

        <div class="ed-slide-list">
          ${slides.map((slide, i) => renderHeroSlideEditor(modeKey, slide, i, slides.length)).join('')}
        </div>
      </div>`;
  }

  function renderVisibleModesCard(s) {
    const modeVal = s.visibleModes || 'both';
    const hcLabel = (data.modes['hand-crafted'] && data.modes['hand-crafted'].label) || 'Hand Crafted';
    const tcLabel = (data.modes['tech-crafted'] && data.modes['tech-crafted'].label) || 'Tech Crafted';
    return `
      <div class="ed-card">
        <div class="ed-card-header">
          <div>
            <h2 class="ed-card-title">Storefront Craft Modes (Handmade / Machine-made)</h2>
            <p class="ed-help" style="margin:2px 0 0">Choose whether visitors can browse Handmade (${esc(hcLabel)}), Machine-made (${esc(tcLabel)}), or both.</p>
          </div>
        </div>
        <div class="ed-form-grid">
          <div class="ed-field">
            <label>Show on Storefront</label>
            <select class="ed-select" data-setting-field="visibleModes">
              <option value="both"${modeVal === 'both' ? ' selected' : ''}>Both (Handmade &amp; Machine-made)</option>
              <option value="hand-crafted"${modeVal === 'hand-crafted' ? ' selected' : ''}>Handmade Only (${esc(hcLabel)})</option>
              <option value="tech-crafted"${modeVal === 'tech-crafted' ? ' selected' : ''}>Machine-made Only (${esc(tcLabel)})</option>
            </select>
          </div>
        </div>
      </div>`;
  }

  function renderBannersTab() {
    const ann = data.announcement || {};
    els.main.innerHTML = `
      <div class="ed-section-head">
        <div>
          <p class="ed-kicker">Storefront Visuals</p>
          <h1 class="ed-title">Banners &amp; Hero</h1>
          <p class="ed-subtitle">Manage the top announcement banner, craft mode visibility, Hand Crafted &amp; Tech Crafted hero banners, images, and CTAs.</p>
        </div>
      </div>

      ${renderVisibleModesCard(data.settings || {})}

      <div class="ed-card">
        <div class="ed-card-header">
          <h2 class="ed-card-title">Top Announcement Banner</h2>
          <label class="ed-checkbox-row">
            <input type="checkbox" data-ann-field="enabled" ${ann.enabled ? 'checked' : ''} />
            <span>Show on storefront</span>
          </label>
        </div>

        <div class="ed-banner-preview${ann.theme === 'light' ? ' is-light' : ''}${ann.layout === 'split' ? ' is-split' : ann.layout === 'boxed' ? ' is-boxed' : ''}" id="ed-ann-preview">
          <span style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap">
            ${ann.badge ? `<span class="ed-banner-preview-badge">${esc(ann.badge)}</span>` : ''}
            <span>${esc(ann.text || 'Announcement text preview')}</span>
          </span>
          ${ann.ctaLabel ? `<span style="text-decoration:underline;font-weight:600">${esc(ann.ctaLabel)}</span>` : ''}
        </div>

        <div class="ed-form-grid">
          <div class="ed-field">
            <label>Banner Layout</label>
            <select class="ed-select" data-ann-field="layout">
              <option value="centered"${!ann.layout || ann.layout === 'centered' ? ' selected' : ''}>Centered Strip (Default)</option>
              <option value="split"${ann.layout === 'split' ? ' selected' : ''}>Split Bar (Text Left · Button Right)</option>
              <option value="boxed"${ann.layout === 'boxed' ? ' selected' : ''}>Editorial Framed Card</option>
            </select>
          </div>
          <div class="ed-field">
            <label>Banner Theme</label>
            <select class="ed-select" data-ann-field="theme">
              <option value="dark"${ann.theme !== 'light' ? ' selected' : ''}>Dark (Black ink)</option>
              <option value="light"${ann.theme === 'light' ? ' selected' : ''}>Light (Off-white paper)</option>
            </select>
          </div>
          <div class="ed-field">
            <label>Badge Tag</label>
            <input class="ed-input" data-ann-field="badge" value="${esc(ann.badge || '')}" placeholder="e.g. New / Sale / Notice" />
          </div>
          <div class="ed-field">
            <label>Link Button Text</label>
            <input class="ed-input" data-ann-field="ctaLabel" value="${esc(ann.ctaLabel || '')}" />
          </div>
          <div class="ed-field">
            <label>Banner Message</label>
            <input class="ed-input" data-ann-field="text" value="${esc(ann.text || '')}" />
          </div>
          <div class="ed-field">
            <label>Link Destination</label>
            <input class="ed-input" data-ann-field="ctaHref" value="${esc(ann.ctaHref || '')}" placeholder="e.g. /shop" />
          </div>
        </div>
      </div>

      <div class="ed-card">
        <div class="ed-card-header">
          <div>
            <h2 class="ed-card-title">Hero Banner Rotation</h2>
            <p class="ed-help" style="margin:2px 0 0">When a mode has more than one banner, the home page rotates through them automatically. Rotation pauses while visitors hover over the banner.</p>
          </div>
          <label class="ed-checkbox-row">
            <input type="checkbox" data-setting-field="heroAutoplay" ${data.settings.heroAutoplay !== false ? 'checked' : ''} />
            <span>Auto-rotate banners</span>
          </label>
        </div>
        <div class="ed-form-grid">
          <div class="ed-field">
            <label>Seconds per banner</label>
            <input class="ed-input" type="number" min="2" max="60" step="1" data-setting-field="heroIntervalSeconds" value="${esc(data.settings.heroIntervalSeconds || 6)}" />
          </div>
        </div>
      </div>

      ${Object.entries(data.modes).map(([key, modeObj]) => renderModeHeroEditor(key, modeObj)).join('')}
    `;
  }

  /* ---------------- 4. Categories Tab ---------------- */
  function renderCategoriesTab() {
    const entries = Object.entries(data.categories);
    els.main.innerHTML = `
      <div class="ed-section-head">
        <div>
          <p class="ed-kicker">Store Structure</p>
          <h1 class="ed-title">Categories</h1>
          <p class="ed-subtitle">Add new product categories, edit descriptions and images, reorder, or remove categories.</p>
        </div>
        <button type="button" class="ed-btn ed-btn-primary" id="btn-add-category">+ Add Category</button>
      </div>

      <div class="ed-repeat-list">
        ${entries.map(([key, c], i) => {
          const prodCount = data.products.filter((p) => p.category === key).length;
          return `
            <div class="ed-card" data-cat-key="${esc(key)}">
              <div class="ed-card-header">
                <div>
                  <p class="ed-kicker">Key: ${esc(key)} · ${prodCount} ${prodCount === 1 ? 'product' : 'products'}</p>
                  <h2 class="ed-card-title">${esc(c.label)}</h2>
                </div>
                <div style="display:flex;gap:6px">
                  <button type="button" class="ed-btn ed-btn-ghost ed-btn-sm" data-cat-move="-1" ${i === 0 ? 'disabled' : ''}>↑ Up</button>
                  <button type="button" class="ed-btn ed-btn-ghost ed-btn-sm" data-cat-move="1" ${i === entries.length - 1 ? 'disabled' : ''}>↓ Down</button>
                  <button type="button" class="ed-btn ed-btn-danger ed-btn-sm" data-cat-del ${entries.length <= 1 ? 'disabled' : ''}>Delete</button>
                </div>
              </div>
              <div class="ed-form-grid" style="margin-bottom:14px">
                <div class="ed-field">
                  <label>Category Label</label>
                  <input class="ed-input" data-cat-field="label" value="${esc(c.label || '')}" />
                </div>
                <div class="ed-field">
                  <label>Description</label>
                  <input class="ed-input" data-cat-field="desc" value="${esc(c.desc || '')}" />
                </div>
              </div>
              <div class="ed-image-row">
                ${renderImageThumbnailHtml(c.image || {}, 240)}
                <div class="ed-image-fields">
                  <div class="ed-field is-full">
                    <label>Image URL / Unsplash ID / Upload</label>
                    <div class="ed-url-upload-wrap">
                      <input class="ed-input" data-cat-img="id" value="${esc((c.image && c.image.id) || '')}" />
                      <label class="ed-upload-label">
                        Upload
                        <input type="file" accept="image/*" data-cat-upload="${esc(key)}" hidden />
                      </label>
                    </div>
                  </div>
                  <div class="ed-field is-full">
                    <label>Image Alt Text</label>
                    <input class="ed-input" data-cat-img="alt" value="${esc((c.image && c.image.alt) || '')}" />
                  </div>
                </div>
                <div></div>
              </div>
            </div>`;
        }).join('')}
      </div>
    `;
  }

  /* ---------------- 5. Home & Story Tab ---------------- */
  function ensurePackedGuide() {
    if (!data.packedGuide || typeof data.packedGuide !== 'object') {
      data.packedGuide = {
        kicker: 'Studio Packaging · Safe Dispatch',
        title: 'How It’s Packed',
        description: 'Every Halftoned.in order is wrapped by hand in Choolaimedu so crisp edges, 350–600 GSM boards, and archival prints arrive spotless.',
        slides: [],
      };
    }
    if (!Array.isArray(data.packedGuide.slides)) {
      data.packedGuide.slides = [];
    }
    return data.packedGuide;
  }

  function renderHomeTab() {
    const hs = data.homeSections || {};
    const pg = ensurePackedGuide();
    const packedSlides = pg.slides;
    const homeRevCount = data.products.reduce(
      (sum, p) => sum + (p.reviews || []).filter((r) => r.featuredOnHome).length,
      0,
    );
    els.main.innerHTML = `
      <div class="ed-section-head">
        <div>
          <p class="ed-kicker">Editorial Content</p>
          <h1 class="ed-title">Home &amp; Story</h1>
          <p class="ed-subtitle">Customize the floating screen-printing button, section headings, homepage review notification cards, and the pressroom story block.</p>
        </div>
      </div>

      <div class="ed-card">
        <div class="ed-card-header">
          <div>
            <h2 class="ed-card-title">Floating “How screen printing works” Button</h2>
            <p class="ed-help" style="margin:2px 0 0">The round logo button at the bottom-right of the Home page. It opens a chat prompt that launches the interactive screen-printing walkthrough.</p>
          </div>
          <label class="ed-checkbox-row">
            <input type="checkbox" data-setting-field="showExplainer" ${data.settings.showExplainer !== false ? 'checked' : ''} />
            <span>Show floating button</span>
          </label>
        </div>
      </div>

      <div class="ed-card">
        <div class="ed-card-header">
          <div>
            <h2 class="ed-card-title">“How It’s Packed” Carousel Modal (${packedSlides.length} slides)</h2>
            <p class="ed-help" style="margin:2px 0 0">Opened via the left ↓ arrow on the floating button and the “How It’s Packed” footer link.</p>
          </div>
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
            <label class="ed-checkbox-row">
              <input type="checkbox" data-setting-field="showHowItsPacked" ${data.settings.showHowItsPacked !== false ? 'checked' : ''} />
              <span>Enable in Floating Bar &amp; Footer</span>
            </label>
            <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-add-packed-slide">+ Add Slide</button>
          </div>
        </div>
        <div class="ed-form-grid" style="margin-bottom:14px">
          <div class="ed-field">
            <label>Modal Kicker</label>
            <input class="ed-input" data-packed-field="kicker" value="${esc(pg.kicker || '')}" placeholder="Studio Packaging · Safe Dispatch" />
          </div>
          <div class="ed-field">
            <label>Modal Title</label>
            <input class="ed-input" data-packed-field="title" value="${esc(pg.title || '')}" placeholder="How It’s Packed" />
          </div>
          <div class="ed-field is-full">
            <label>Intro Description</label>
            <textarea class="ed-textarea" data-packed-field="description" placeholder="Describe how orders are wrapped &amp; dispatched...">${esc(pg.description || '')}</textarea>
          </div>
        </div>
        <div class="ed-repeat-list">
          ${packedSlides.map((slide, i) => `
            <div class="ed-image-row" data-packed-idx="${i}">
              ${renderImageThumbnailHtml(slide, 240)}
              <div class="ed-image-fields">
                <div class="ed-field is-full">
                  <label>Slide Photo URL / Unsplash ID / Upload</label>
                  <div class="ed-url-upload-wrap">
                    <input class="ed-input" data-packed-slide="id" value="${esc(slide.id || '')}" placeholder="photo-... or https://..." />
                    <label class="ed-upload-label">
                      Upload
                      <input type="file" accept="image/*" data-packed-upload="${i}" hidden />
                    </label>
                  </div>
                </div>
                <div class="ed-field">
                  <label>Step Caption</label>
                  <input class="ed-input" data-packed-slide="caption" value="${esc(slide.caption || '')}" placeholder="01 · Rigid kraft board backing" />
                </div>
                <div class="ed-field">
                  <label>Alt Text</label>
                  <input class="ed-input" data-packed-slide="alt" value="${esc(slide.alt || '')}" placeholder="Describe packaging photo" />
                </div>
              </div>
              <div class="ed-row-actions">
                <button type="button" class="ed-btn-mini" data-packed-move="-1" ${i === 0 ? 'disabled' : ''}>↑</button>
                <button type="button" class="ed-btn-mini" data-packed-move="1" ${i === packedSlides.length - 1 ? 'disabled' : ''}>↓</button>
                <button type="button" class="ed-btn-mini" style="color:var(--danger)" data-packed-del>✕</button>
              </div>
            </div>
          `).join('') || '<div class="ed-empty">No packaging slides yet — storefront uses default slides until you add custom slides here.</div>'}
        </div>
      </div>

      <div class="ed-card">
        <div class="ed-card-header">
          <div>
            <h2 class="ed-card-title">Homepage Reviews (Notification Cards)</h2>
            <p class="ed-help" style="margin:2px 0 0">${homeRevCount} review(s) currently selected to display on the Home page.</p>
          </div>
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
            <label class="ed-checkbox-row">
              <input type="checkbox" data-hs-field="showHomeReviews" ${hs.showHomeReviews !== false ? 'checked' : ''} />
              <span>Show on Homepage</span>
            </label>
            <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-goto-reviews">Select Reviews →</button>
          </div>
        </div>
        <div class="ed-form-grid">
          <div class="ed-field">
            <label>Reviews Kicker</label>
            <input class="ed-input" data-hs-field="homeReviewsKicker" value="${esc(hs.homeReviewsKicker || '')}" />
          </div>
          <div class="ed-field">
            <label>Reviews Section Heading</label>
            <input class="ed-input" data-hs-field="homeReviewsHeading" value="${esc(hs.homeReviewsHeading || '')}" />
          </div>
        </div>
      </div>

      <div class="ed-card">
        <div class="ed-card-header"><h2 class="ed-card-title">Section Headings</h2></div>
        <div class="ed-form-grid">
          <div class="ed-field">
            <label>Suggested Section Heading</label>
            <input class="ed-input" data-hs-field="suggestedHeading" value="${esc(hs.suggestedHeading || '')}" />
          </div>
          <div class="ed-field">
            <label>Suggested "View All" Link Label</label>
            <input class="ed-input" data-hs-field="suggestedLinkLabel" value="${esc(hs.suggestedLinkLabel || '')}" />
          </div>
          <div class="ed-field">
            <label>Categories Kicker</label>
            <input class="ed-input" data-hs-field="categoriesKicker" value="${esc(hs.categoriesKicker || '')}" />
          </div>
          <div class="ed-field">
            <label>Categories Heading</label>
            <input class="ed-input" data-hs-field="categoriesHeading" value="${esc(hs.categoriesHeading || '')}" />
          </div>
        </div>
      </div>

      <div class="ed-card">
        <div class="ed-card-header">
          <div>
            <h2 class="ed-card-title">Bulk Corporate &amp; Party Order Banner</h2>
            <p class="ed-help" style="margin:2px 0 0">Shown right above the About Halftoned pressroom story banner on the Home page.</p>
          </div>
          <label class="ed-checkbox-row">
            <input type="checkbox" data-hs-field="bulkEnabled" ${hs.bulkEnabled !== false ? 'checked' : ''} />
            <span>Show Banner</span>
          </label>
        </div>
        <div class="ed-form-grid">
          <div class="ed-field">
            <label>Banner Kicker Badge</label>
            <input class="ed-input" data-hs-field="bulkKicker" value="${esc(hs.bulkKicker || 'Corporate · Weddings · Events')}" />
          </div>
          <div class="ed-field">
            <label>Headline</label>
            <input class="ed-input" data-hs-field="bulkHeading" value="${esc(hs.bulkHeading || 'Looking for a bulk corporate or party order?')}" />
          </div>
          <div class="ed-field is-full">
            <label>Description</label>
            <textarea class="ed-textarea" data-hs-field="bulkDesc">${esc(hs.bulkDesc || '')}</textarea>
          </div>
          <div class="ed-field">
            <label>Quote Button Label</label>
            <input class="ed-input" data-hs-field="bulkQuoteLabel" value="${esc(hs.bulkQuoteLabel || 'Request Quote')}" />
          </div>
          <div class="ed-field">
            <label>Contact Button Label</label>
            <input class="ed-input" data-hs-field="bulkContactLabel" value="${esc(hs.bulkContactLabel || 'Contact Us')}" />
          </div>
        </div>
      </div>

      <div class="ed-card">
        <div class="ed-card-header">
          <div>
            <h2 class="ed-card-title">Pressroom Story Section</h2>
            <p class="ed-help" style="margin:2px 0 0">Wrap words in <code>**bold**</code> to highlight them.</p>
          </div>
        </div>
        <div class="ed-form-grid">
          <div class="ed-field">
            <label>Story Kicker</label>
            <input class="ed-input" data-hs-field="storyKicker" value="${esc(hs.storyKicker || '')}" />
          </div>
          <div class="ed-field">
            <label>Story Headline</label>
            <input class="ed-input" data-hs-field="storyHeading" value="${esc(hs.storyHeading || '')}" />
          </div>
          <div class="ed-field is-full">
            <label>Paragraph 1</label>
            <textarea class="ed-textarea" data-hs-field="storyParagraph1">${esc(hs.storyParagraph1 || '')}</textarea>
          </div>
          <div class="ed-field is-full">
            <label>Paragraph 2</label>
            <textarea class="ed-textarea" data-hs-field="storyParagraph2">${esc(hs.storyParagraph2 || '')}</textarea>
          </div>
        </div>

        <p class="ed-kicker" style="margin:18px 0 8px">Story Picture (leave URL empty to hide)</p>
        <div class="ed-image-row" id="ed-story-image-row">
          ${renderImageThumbnailHtml(hs.storyImage || {}, 300)}
          <div class="ed-image-fields">
            <div class="ed-field is-full">
              <label>Image URL / Unsplash Photo ID / Upload</label>
              <div class="ed-url-upload-wrap">
                <input class="ed-input" data-hs-img="id" value="${esc((hs.storyImage && hs.storyImage.id) || '')}" />
                <label class="ed-upload-label">
                  Upload
                  <input type="file" accept="image/*" data-hs-img-upload hidden />
                </label>
              </div>
            </div>
            <div class="ed-field is-full">
              <label>Alt Text</label>
              <input class="ed-input" data-hs-img="alt" value="${esc((hs.storyImage && hs.storyImage.alt) || '')}" />
            </div>
          </div>
          <div></div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;margin:18px 0 8px">
          <p class="ed-kicker" style="margin:0">Story Tags</p>
          <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-add-story-tag">+ Add Tag</button>
        </div>
        <div class="ed-repeat-list">
          ${(hs.storyTags || []).map((tag, i) => `
            <div class="ed-inline-row" style="grid-template-columns:1fr auto" data-story-tag-idx="${i}">
              <input class="ed-input" data-story-tag-val value="${esc(tag)}" />
              <button type="button" class="ed-btn-mini" style="color:var(--danger)" data-story-tag-del>✕</button>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  /* ---------------- 5b. Blogs Tab ---------------- */
  const BLOG_TOPIC_PRESETS = ['Memory Keeping', 'Screen Printing', 'Paper & GSM', 'Travel & Journals', 'Pressroom Notes'];

  function ensureBlogSettings() {
    if (!data.blogSettings || typeof data.blogSettings !== 'object') {
      data.blogSettings = {};
    }
    if (!data.blogSettings.footerCardImage || typeof data.blogSettings.footerCardImage !== 'object') {
      data.blogSettings.footerCardImage = { id: 'photo-1456456496250-d5e7c0a9b44d', alt: 'Half Tone pressroom blog journal' };
    }
    if (!Array.isArray(data.blogSettings.topDiscussionPoints)) {
      data.blogSettings.topDiscussionPoints = [];
    }
    return data.blogSettings;
  }

  function ensureBlogsArr() {
    if (!Array.isArray(data.blogs)) data.blogs = [];
    return data.blogs;
  }

  function getSelectedBlog() {
    const list = ensureBlogsArr();
    return list.find((b) => b.id === selectedBlogId) || list[0] || null;
  }

  function makeUniqueBlogId(base) {
    const clean = slugify(base);
    const list = ensureBlogsArr();
    if (!list.some((b) => b.id === clean)) return clean;
    let i = 2;
    while (list.some((b) => b.id === `${clean}-${i}`)) i += 1;
    return `${clean}-${i}`;
  }

  function createBlankBlog() {
    const n = ensureBlogsArr().length + 1;
    return {
      id: makeUniqueBlogId(`pressroom-note-${n}`),
      title: `New Pressroom Blog #${n}`,
      topic: 'Pressroom Notes',
      tags: ['Half Tone', 'Chennai'],
      excerpt: 'A short summary shown on blog cards in /blogs and /about.',
      content: 'Write your story here.\n\n## Subheading\nAdd another paragraph or highlight **important phrases**.\n\n- Bullet point one\n- Bullet point two\n\n> Pull quote from the pressroom.',
      coverImage: { id: 'photo-1456456496250-d5e7c0a9b44d', alt: 'Half Tone pressroom desk', caption: 'From Umamaheswari Prints' },
      author: 'Halftoned Pressroom',
      authorRole: 'Umamaheswari Prints, Chennai',
      publishedAt: formatTodayDate(),
      readTime: '3 min read',
      featured: false,
      topDiscussion: false,
      published: true,
      externalUrl: '',
      relatedProductIds: [],
    };
  }

  function renderBlogsTab() {
    const bs = ensureBlogSettings();
    const posts = ensureBlogsArr();
    const topics = Array.from(new Set(posts.map((b) => String(b.topic || '').trim()).filter(Boolean)));
    const q = blogFilter.search.trim().toLowerCase();
    const filtered = posts.filter((b) => {
      if (blogFilter.topic !== 'all' && String(b.topic || '').trim() !== blogFilter.topic) return false;
      if (!q) return true;
      return [b.title, b.topic, b.excerpt, b.author, ...(b.tags || [])].filter(Boolean).join(' ').toLowerCase().includes(q);
    });
    const selected = getSelectedBlog();
    if (selected) selectedBlogId = selected.id;

    const postListHtml = filtered.length
      ? filtered.map((b) => {
        const thumbSrc = resolveImage(b.coverImage || {}, 120);
        const active = selected && selected.id === b.id;
        const badge = b.published === false
          ? '<span class="adm-badge is-warn">Draft</span>'
          : (b.topDiscussion ? '<span class="adm-badge">Top Discussion</span>' : '');
        return `
          <button type="button" class="ed-product-item${active ? ' is-selected' : ''}" data-select-blog="${esc(b.id)}">
            ${thumbSrc ? `<img class="ed-product-thumb" src="${esc(thumbSrc)}" alt="" />` : '<div class="ed-product-thumb"></div>'}
            <div style="min-width:0">
              <div class="ed-product-item-name">${esc(b.title || 'Untitled Post')} ${badge}</div>
              <div class="ed-product-item-meta">
                <span>${esc(b.topic || 'Pressroom')}</span>
                <span>${esc(b.publishedAt || '')}</span>
              </div>
            </div>
          </button>`;
      }).join('')
      : '<div class="ed-empty">No blog posts match your filter.</div>';

    let postDetailHtml = '<div class="ed-empty">Select a blog post or click <strong>+ New Blog Post</strong> to publish your first article.</div>';
    if (selected) {
      const idx = posts.findIndex((b) => b.id === selected.id);
      const cover = selected.coverImage || { id: '', alt: '', caption: '' };
      const relSet = new Set(Array.isArray(selected.relatedProductIds) ? selected.relatedProductIds : []);
      postDetailHtml = `
        <div class="ed-card">
          <div class="ed-card-header">
            <div>
              <p class="ed-kicker">Blog Post #${idx + 1}</p>
              <h2 class="ed-card-title" id="ed-blog-heading">${esc(selected.title || 'Untitled Post')}</h2>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              <a href="${esc(store.blogPostPath ? store.blogPostPath(selected) : `/blogs/${encodeURIComponent(selected.id || '')}`)}" target="_blank" rel="noopener noreferrer" class="ed-btn ed-btn-ghost ed-btn-sm">Open Page ↗</a>
              <button type="button" class="ed-btn ed-btn-ghost ed-btn-sm" data-blog-move="-1" ${idx <= 0 ? 'disabled' : ''}>↑ Up</button>
              <button type="button" class="ed-btn ed-btn-ghost ed-btn-sm" data-blog-move="1" ${idx >= posts.length - 1 ? 'disabled' : ''}>↓ Down</button>
              <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-dup-blog">Duplicate</button>
              <button type="button" class="ed-btn ed-btn-danger ed-btn-sm" id="btn-del-blog">Delete</button>
            </div>
          </div>

          <div class="ed-form-grid">
            <div class="ed-field is-full">
              <label>Article Title</label>
              <input class="ed-input" data-blog-field="title" value="${esc(selected.title || '')}" />
            </div>
            <div class="ed-field">
              <label>URL Slug (${esc(store.blogPostPath ? store.blogPostPath(selected) : `/blogs/<topic>/${selected.id || 'slug'}`)})</label>
              <input class="ed-input" data-blog-field="id" value="${esc(selected.id || '')}" />
            </div>
            <div class="ed-field">
              <label>Topic</label>
              <input class="ed-input" id="blog-topic-input" data-blog-field="topic" value="${esc(selected.topic || '')}" placeholder="e.g. Screen Printing" />
              <div class="ed-chip-row">
                ${BLOG_TOPIC_PRESETS.map((tp) => `<button type="button" class="ed-btn-mini" data-blog-topic-preset="${esc(tp)}">${esc(tp)}</button>`).join('')}
              </div>
            </div>
            <div class="ed-field">
              <label>Tags (comma-separated)</label>
              <input class="ed-input" data-blog-field="tags" value="${esc((selected.tags || []).join(', '))}" placeholder="300 GSM, Screen Print, Chennai" />
            </div>
            <div class="ed-field">
              <label>External Blog Link (optional)</label>
              <input class="ed-input" data-blog-field="externalUrl" value="${esc(selected.externalUrl || '')}" placeholder="https://..." />
            </div>
            <div class="ed-field">
              <label>Author</label>
              <input class="ed-input" data-blog-field="author" value="${esc(selected.author || '')}" />
            </div>
            <div class="ed-field">
              <label>Author Role / Studio</label>
              <input class="ed-input" data-blog-field="authorRole" value="${esc(selected.authorRole || '')}" />
            </div>
            <div class="ed-field">
              <label>Published Date</label>
              <input class="ed-input" data-blog-field="publishedAt" value="${esc(selected.publishedAt || '')}" placeholder="20 Dec 2026" />
            </div>
            <div class="ed-field">
              <label>Read Time</label>
              <input class="ed-input" data-blog-field="readTime" value="${esc(selected.readTime || '')}" placeholder="4 min read" />
            </div>
            <div class="ed-field is-full" style="display:flex;gap:18px;flex-wrap:wrap;flex-direction:row;align-items:center">
              <label class="ed-checkbox-row">
                <input type="checkbox" data-blog-field="published" ${selected.published !== false ? 'checked' : ''} />
                <span>Published (visible on /blogs &amp; /about)</span>
              </label>
              <label class="ed-checkbox-row">
                <input type="checkbox" data-blog-field="featured" ${selected.featured ? 'checked' : ''} />
                <span>Featured (prioritise on About page)</span>
              </label>
              <label class="ed-checkbox-row">
                <input type="checkbox" data-blog-field="topDiscussion" ${selected.topDiscussion ? 'checked' : ''} />
                <span>Top Discussion candidate</span>
              </label>
            </div>
          </div>

          <p class="ed-kicker" style="margin:18px 0 8px">Cover Image</p>
          <div class="ed-image-row" id="ed-blog-cover-row">
            ${renderImageThumbnailHtml(cover, 300)}
            <div class="ed-image-fields">
              <div class="ed-field is-full">
                <label>Image URL / Unsplash Photo ID / Upload</label>
                <div class="ed-url-upload-wrap">
                  <input class="ed-input" data-blog-cover="id" value="${esc(cover.id || '')}" />
                  <label class="ed-upload-label">
                    Upload
                    <input type="file" accept="image/*" data-blog-cover-upload hidden />
                  </label>
                </div>
              </div>
              <div class="ed-field">
                <label>Alt Text</label>
                <input class="ed-input" data-blog-cover="alt" value="${esc(cover.alt || '')}" />
              </div>
              <div class="ed-field">
                <label>Caption</label>
                <input class="ed-input" data-blog-cover="caption" value="${esc(cover.caption || '')}" />
              </div>
            </div>
            <div></div>
          </div>

          <div class="ed-form-grid" style="margin-top:16px">
            <div class="ed-field is-full">
              <label>Excerpt (shown on blog cards)</label>
              <textarea class="ed-textarea" data-blog-field="excerpt">${esc(selected.excerpt || '')}</textarea>
            </div>
            <div class="ed-field is-full">
              <label>Article Content <small style="font-weight:400;text-transform:none">(Blank lines separate paragraphs; use <code>## Heading</code>, <code>- Bullet</code>, <code>&gt; Quote</code>, <code>**bold**</code>)</small></label>
              <textarea class="ed-textarea" style="min-height:220px" data-blog-field="content">${esc(selected.content || '')}</textarea>
            </div>
            <div class="ed-field is-full">
              <label>Related Stationery Products (${relSet.size} selected)</label>
              <div class="ed-sugg-prod-grid">
                ${data.products.map((prod) => `
                  <label class="ed-sugg-prod-chip">
                    <input type="checkbox" data-blog-rel-prod="${esc(prod.id)}" ${relSet.has(prod.id) ? 'checked' : ''} />
                    <span>${esc(prod.name)}</span>
                  </label>`).join('')}
              </div>
            </div>
          </div>
        </div>`;
    }

    els.main.innerHTML = `
      <div class="ed-section-head">
        <div>
          <p class="ed-kicker">Editorial &amp; Community</p>
          <h1 class="ed-title">Blogs &amp; Discussions</h1>
          <p class="ed-subtitle">Publish blogs with topics, manage the Top Discussion spotlight on /blogs, control the /about blog showcase, and customize the Footer Blogs Card.</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <a href="/blogs" target="_blank" rel="noopener noreferrer" class="ed-btn ed-btn-secondary">Open /blogs ↗</a>
          <button type="button" class="ed-btn ed-btn-primary" id="btn-add-blog">+ New Blog Post</button>
        </div>
      </div>

      <div class="ed-card">
        <div class="ed-card-header">
          <div>
            <h2 class="ed-card-title">Footer Blogs Card (Left Column Below Socials)</h2>
            <p class="ed-help" style="margin:2px 0 0">Shown in the site footer under Instagram &amp; WhatsApp with an image, summary, /blogs button, and optional external blog link.</p>
          </div>
          <label class="ed-checkbox-row">
            <input type="checkbox" data-blog-setting="showFooterCard" ${bs.showFooterCard !== false ? 'checked' : ''} />
            <span>Show Card in Footer</span>
          </label>
        </div>
        <div class="ed-image-row" id="ed-blog-footer-img-row" style="margin-bottom:14px">
          ${renderImageThumbnailHtml(bs.footerCardImage || {}, 300)}
          <div class="ed-image-fields">
            <div class="ed-field is-full">
              <label>Card Image URL / Unsplash ID / Upload</label>
              <div class="ed-url-upload-wrap">
                <input class="ed-input" data-blog-footer-img="id" value="${esc((bs.footerCardImage && bs.footerCardImage.id) || '')}" />
                <label class="ed-upload-label">
                  Upload
                  <input type="file" accept="image/*" data-blog-footer-img-upload hidden />
                </label>
              </div>
            </div>
            <div class="ed-field is-full">
              <label>Card Image Alt Text</label>
              <input class="ed-input" data-blog-footer-img="alt" value="${esc((bs.footerCardImage && bs.footerCardImage.alt) || '')}" />
            </div>
          </div>
          <div></div>
        </div>
        <div class="ed-form-grid">
          <div class="ed-field">
            <label>Card Kicker</label>
            <input class="ed-input" data-blog-setting="footerCardKicker" value="${esc(bs.footerCardKicker || '')}" />
          </div>
          <div class="ed-field">
            <label>Card Title</label>
            <input class="ed-input" data-blog-setting="footerCardTitle" value="${esc(bs.footerCardTitle || '')}" />
          </div>
          <div class="ed-field is-full">
            <label>About Our Blogs (Footer Card Copy)</label>
            <textarea class="ed-textarea" data-blog-setting="footerCardDesc">${esc(bs.footerCardDesc || '')}</textarea>
          </div>
          <div class="ed-field">
            <label>/blogs Button Label</label>
            <input class="ed-input" data-blog-setting="footerCardCtaLabel" value="${esc(bs.footerCardCtaLabel || 'Read Blogs →')}" />
          </div>
          <div class="ed-field" style="justify-content:flex-end;padding-bottom:6px">
            <label class="ed-checkbox-row">
              <input type="checkbox" data-blog-setting="footerCardOpenInNewTab" ${bs.footerCardOpenInNewTab === true ? 'checked' : ''} />
              <span>Open /blogs link in new tab</span>
            </label>
          </div>
          <div class="ed-field">
            <label>External Blog Link Label (optional)</label>
            <input class="ed-input" data-blog-setting="footerCardExternalLabel" value="${esc(bs.footerCardExternalLabel || '')}" placeholder="External Blog ↗" />
          </div>
          <div class="ed-field">
            <label>External Blog URL (optional)</label>
            <input class="ed-input" data-blog-setting="footerCardExternalUrl" value="${esc(bs.footerCardExternalUrl || '')}" placeholder="https://..." />
          </div>
        </div>
      </div>

      <div class="ed-card">
        <div class="ed-card-header">
          <div>
            <h2 class="ed-card-title">/blogs Page, Top Discussion &amp; /about Section</h2>
            <p class="ed-help" style="margin:2px 0 0">Controls the Top Discussion spotlight on /blogs and the blog cards section on /about.</p>
          </div>
          <div style="display:flex;gap:16px;flex-wrap:wrap">
            <label class="ed-checkbox-row">
              <input type="checkbox" data-blog-setting="showTopDiscussion" ${bs.showTopDiscussion !== false ? 'checked' : ''} />
              <span>Show Top Discussion</span>
            </label>
            <label class="ed-checkbox-row">
              <input type="checkbox" data-blog-setting="showOnAbout" ${bs.showOnAbout !== false ? 'checked' : ''} />
              <span>Show Blogs on /about</span>
            </label>
          </div>
        </div>
        <div class="ed-form-grid">
          <div class="ed-field">
            <label>/blogs Page Kicker</label>
            <input class="ed-input" data-blog-setting="pageKicker" value="${esc(bs.pageKicker || '')}" />
          </div>
          <div class="ed-field">
            <label>/blogs Page Heading</label>
            <input class="ed-input" data-blog-setting="pageTitle" value="${esc(bs.pageTitle || '')}" />
          </div>
          <div class="ed-field is-full">
            <label>/blogs Page Description</label>
            <textarea class="ed-textarea" data-blog-setting="pageDesc">${esc(bs.pageDesc || '')}</textarea>
          </div>
          <div class="ed-field">
            <label>Top Discussion Kicker</label>
            <input class="ed-input" data-blog-setting="topDiscussionKicker" value="${esc(bs.topDiscussionKicker || '')}" />
          </div>
          <div class="ed-field">
            <label>Top Discussion Topic</label>
            <input class="ed-input" data-blog-setting="topDiscussionTopic" value="${esc(bs.topDiscussionTopic || '')}" />
          </div>
          <div class="ed-field is-full">
            <label>Top Discussion Headline</label>
            <input class="ed-input" data-blog-setting="topDiscussionTitle" value="${esc(bs.topDiscussionTitle || '')}" />
          </div>
          <div class="ed-field is-full">
            <label>Top Discussion Summary</label>
            <textarea class="ed-textarea" data-blog-setting="topDiscussionSummary">${esc(bs.topDiscussionSummary || '')}</textarea>
          </div>
          <div class="ed-field">
            <label>Linked Featured Post</label>
            <select class="ed-select" data-blog-setting="topDiscussionPostId">
              <option value="">Auto (first Top Discussion post)</option>
              ${posts.map((b) => `<option value="${esc(b.id)}"${bs.topDiscussionPostId === b.id ? ' selected' : ''}>${esc(b.title)}</option>`).join('')}
            </select>
          </div>
          <div class="ed-field">
            <label>Discussion Author / Date</label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <input class="ed-input" data-blog-setting="topDiscussionAuthor" value="${esc(bs.topDiscussionAuthor || '')}" placeholder="Author" />
              <input class="ed-input" data-blog-setting="topDiscussionDate" value="${esc(bs.topDiscussionDate || '')}" placeholder="Dec 2026" />
            </div>
          </div>
          <div class="ed-field">
            <label>Discussion CTA Label</label>
            <input class="ed-input" data-blog-setting="topDiscussionCtaLabel" value="${esc(bs.topDiscussionCtaLabel || '')}" />
          </div>
          <div class="ed-field">
            <label>Discussion CTA URL (blank = WhatsApp)</label>
            <input class="ed-input" data-blog-setting="topDiscussionCtaHref" value="${esc(bs.topDiscussionCtaHref || '')}" placeholder="https://..." />
          </div>
          <div class="ed-field">
            <label>/about Blogs Kicker</label>
            <input class="ed-input" data-blog-setting="aboutKicker" value="${esc(bs.aboutKicker || '')}" />
          </div>
          <div class="ed-field">
            <label>/about Blogs Heading</label>
            <input class="ed-input" data-blog-setting="aboutHeading" value="${esc(bs.aboutHeading || '')}" />
          </div>
          <div class="ed-field is-full">
            <label>/about Blogs Description</label>
            <input class="ed-input" data-blog-setting="aboutDesc" value="${esc(bs.aboutDesc || '')}" />
          </div>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin:16px 0 8px">
          <p class="ed-kicker" style="margin:0">Top Discussion Prompts</p>
          <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-add-top-point">+ Add Prompt</button>
        </div>
        <div class="ed-repeat-list">
          ${(bs.topDiscussionPoints || []).map((pt, i) => `
            <div class="ed-inline-row" style="grid-template-columns:1fr auto" data-top-point-idx="${i}">
              <input class="ed-input" data-top-point-val value="${esc(pt)}" />
              <button type="button" class="ed-btn-mini" style="color:var(--danger)" data-top-point-del>✕</button>
            </div>
          `).join('') || '<div class="ed-empty">No discussion prompts yet.</div>'}
        </div>
      </div>

      <div class="ed-products-layout">
        <div class="ed-product-list-panel">
          <div class="ed-list-filters">
            <input class="ed-input" id="blog-search" type="search" placeholder="Search blogs…" value="${esc(blogFilter.search)}" />
            <select class="ed-select" id="blog-filter-topic">
              <option value="all">All topics</option>
              ${topics.map((tp) => `<option value="${esc(tp)}"${blogFilter.topic === tp ? ' selected' : ''}>${esc(tp)}</option>`).join('')}
            </select>
          </div>
          <div class="ed-product-items">${postListHtml}</div>
        </div>
        <div class="ed-product-editor">${postDetailHtml}</div>
      </div>
    `;
  }

  /* ---------------- 6. Store & Footer Tab ---------------- */
  function renderSettingsTab() {
    const s = data.settings || {};
    els.main.innerHTML = `
      <div class="ed-section-head">
        <div>
          <p class="ed-kicker">Identity &amp; Checkout</p>
          <h1 class="ed-title">Store &amp; Footer</h1>
          <p class="ed-subtitle">Update brand name, craft mode visibility, WhatsApp checkout number, contact address, social links, SEO metadata, and footer text.</p>
        </div>
      </div>

      ${renderVisibleModesCard(s)}

      <div class="ed-card">
        <div class="ed-card-header">
          <div>
            <h2 class="ed-card-title">Under Construction / Maintenance Mode</h2>
            <p class="ed-help" style="margin:2px 0 0">You can also toggle this anytime from the top editor header.</p>
          </div>
          <label class="ed-checkbox-row">
            <input type="checkbox" data-setting-field="maintenanceMode" ${s.maintenanceMode ? 'checked' : ''} />
            <span>Enable Maintenance Mode</span>
          </label>
        </div>
        <div class="ed-form-grid">
          <div class="ed-field">
            <label>Kicker Pill</label>
            <input class="ed-input" data-setting-field="maintenanceKicker" value="${esc(s.maintenanceKicker || '')}" placeholder="Site Under Maintenance" />
          </div>
          <div class="ed-field">
            <label>Headline</label>
            <input class="ed-input" data-setting-field="maintenanceTitle" value="${esc(s.maintenanceTitle || '')}" placeholder="We'll be back soon" />
          </div>
          <div class="ed-field is-full">
            <label>Message</label>
            <textarea class="ed-textarea" data-setting-field="maintenanceMessage">${esc(s.maintenanceMessage || '')}</textarea>
          </div>
          <div class="ed-field is-full">
            <label>Footer / Contact Note</label>
            <input class="ed-input" data-setting-field="maintenanceEta" value="${esc(s.maintenanceEta || '')}" />
          </div>
        </div>
      </div>

      <div class="ed-card">
        <div class="ed-card-header">
          <div>
            <h2 class="ed-card-title">Razorpay &amp; Automated Checkout</h2>
            <p class="ed-help" style="margin:2px 0 0">Put your secret key (<code>RAZORPAY_KEY_SECRET</code>) only in <code>.env</code> on your server — never in browser JS.</p>
          </div>
          <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center">
            <label class="ed-checkbox-row" title="Confirm checkout orders directly in OMS without opening the payment gateway">
              <input type="checkbox" data-setting-field="qaMode" ${s.qaMode ? 'checked' : ''} />
              <span>QA Mode (Bypass Payment Gateway)</span>
            </label>
            <label class="ed-checkbox-row">
              <input type="checkbox" data-setting-field="razorpayEnabled" ${s.razorpayEnabled !== false ? 'checked' : ''} />
              <span>Enable Razorpay Checkout</span>
            </label>
          </div>
        </div>
        <div class="ed-form-grid">
          <div class="ed-field">
            <label>Flat Shipping Fee per Order (INR ₹)</label>
            <input class="ed-input" type="number" min="0" step="1" data-setting-field="shippingFee" value="${Number(s.shippingFee ?? 80)}" />
          </div>
          <div class="ed-field">
            <label>Free Delivery Above Order Value (INR ₹, 0 = off)</label>
            <input class="ed-input" type="number" min="0" step="1" data-setting-field="freeShippingThreshold" value="${Number(s.freeShippingThreshold ?? 500)}" />
            <p class="ed-help" style="margin:4px 0 0">Shown inside the Checkout screen only; waives delivery fee when subtotal reaches this amount.</p>
          </div>
          <div class="ed-field">
            <label>Razorpay Public Key ID</label>
            <input class="ed-input" data-setting-field="razorpayKeyId" value="${esc(s.razorpayKeyId || '')}" placeholder="rzp_test_... or rzp_live_..." />
          </div>
        </div>
      </div>

      <div class="ed-card">
        <div class="ed-card-header"><h2 class="ed-card-title">Brand &amp; SEO</h2></div>
        <div class="ed-form-grid">
          <div class="ed-field">
            <label>Brand Name (Header &amp; Footer)</label>
            <input class="ed-input" data-setting-field="brandName" value="${esc(s.brandName || '')}" />
          </div>
          <div class="ed-field">
            <label>Home Page Title</label>
            <input class="ed-input" data-setting-field="homeTitle" value="${esc(s.homeTitle || '')}" />
          </div>
          <div class="ed-field is-full">
            <label>Home Meta Description</label>
            <textarea class="ed-textarea" data-setting-field="homeMetaDesc">${esc(s.homeMetaDesc || '')}</textarea>
          </div>
          <div class="ed-field is-full">
            <label>Shop Meta Description</label>
            <textarea class="ed-textarea" data-setting-field="shopMetaDesc">${esc(s.shopMetaDesc || '')}</textarea>
          </div>
        </div>
      </div>

      <div class="ed-card">
        <div class="ed-card-header"><h2 class="ed-card-title">Contact &amp; WhatsApp Checkout</h2></div>
        <div class="ed-form-grid">
          <div class="ed-field">
            <label>WhatsApp Number (Country code + number, digits only)</label>
            <input class="ed-input" data-setting-field="whatsappNumber" value="${esc(s.whatsappNumber || '')}" placeholder="919840019950" />
          </div>
          <div class="ed-field">
            <label>Contact Email (Public &amp; Fallback)</label>
            <input class="ed-input" type="email" data-setting-field="email" value="${esc(s.email || '')}" />
          </div>
          <div class="ed-field">
            <label>Owner Order Alert Email</label>
            <input class="ed-input" type="email" data-setting-field="orderNotifyEmail" value="${esc(s.orderNotifyEmail || '')}" placeholder="${esc(s.email || 'you@example.com')}" />
            <p class="ed-help" style="margin:4px 0 0">Receives confirmed order alerts alongside the customer confirmation email (falls back to Contact Email; requires <code>SMTP_*</code> in <code>.env</code>).</p>
          </div>
          <div class="ed-field">
            <label>Address Line 1</label>
            <input class="ed-input" data-setting-field="addressLine1" value="${esc(s.addressLine1 || '')}" />
          </div>
          <div class="ed-field">
            <label>Address Line 2</label>
            <input class="ed-input" data-setting-field="addressLine2" value="${esc(s.addressLine2 || '')}" />
          </div>
          <div class="ed-field">
            <label>Instagram URL</label>
            <input class="ed-input" data-setting-field="instagramUrl" value="${esc(s.instagramUrl || '')}" />
          </div>
          <div class="ed-field">
            <label>Facebook URL</label>
            <input class="ed-input" data-setting-field="facebookUrl" value="${esc(s.facebookUrl || '')}" />
          </div>
        </div>
      </div>

      <div class="ed-card">
        <div class="ed-card-header"><h2 class="ed-card-title">Footer Copy</h2></div>
        <div class="ed-form-grid">
          <div class="ed-field is-full">
            <label>Footer Tagline</label>
            <textarea class="ed-textarea" data-setting-field="footerTagline">${esc(s.footerTagline || '')}</textarea>
          </div>
          <div class="ed-field">
            <label>Copyright Line</label>
            <input class="ed-input" data-setting-field="copyrightText" value="${esc(s.copyrightText || '')}" />
          </div>
          <div class="ed-field">
            <label>Bottom Right Credit</label>
            <input class="ed-input" data-setting-field="footerCredit" value="${esc(s.footerCredit || '')}" />
          </div>
        </div>
      </div>
    `;
  }

  /* ---------------- 7. Cart Suggestions Tab ---------------- */
  function ensureSuggestionsArr() {
    if (!Array.isArray(data.cartSuggestions)) {
      if (data.freeGift && data.freeGift.productId) {
        data.cartSuggestions = [{
          id: 'sg-card-cal-500',
          active: data.freeGift.enabled === true,
          productId: data.freeGift.productId,
          variant: '',
          matchMode: 'all',
          triggerProductIds: [],
          minOrder: Number(data.freeGift.minOrder || 500),
          rewardType: 'free',
          offerPrice: 0,
          headline: data.freeGift.headline || 'Cart Offer · Orders {min}+',
          upsellText: data.freeGift.upsellText || 'Add {remaining} more to make {min} above and get {product} FREE!',
          unlockedText: data.freeGift.unlockedText || 'Cart reached {min}+ — get {product} FREE!',
        }];
      } else {
        data.cartSuggestions = [];
      }
    }
    return data.cartSuggestions;
  }

  function renderSuggestionsTab() {
    const rules = ensureSuggestionsArr();
    els.main.innerHTML = `
      <div class="ed-section-head">
        <div>
          <p class="ed-kicker">Cart Rewards &amp; Upsell Rules</p>
          <h1 class="ed-title">Cart Suggestions</h1>
          <p class="ed-subtitle">Select products to suggest below the customer cart based on cart product selection and minimum amount — offer them <strong>Free (₹0)</strong> or at a <strong>Minimized Rate</strong>. Claimed items are automatically removed if cart quantity drops below the rule requirement.</p>
        </div>
        <button type="button" class="ed-btn ed-btn-primary" id="btn-add-suggestion">+ Add Suggestion Rule</button>
      </div>

      ${rules.length ? rules.map((r, idx) => {
        const rewardType = r.rewardType === 'discounted' ? 'discounted' : 'free';
        const matchMode = r.matchMode === 'selected' ? 'selected' : 'all';
        const triggerSet = new Set(Array.isArray(r.triggerProductIds) ? r.triggerProductIds : []);
        const sugProd = data.products.find((p) => p.id === r.productId) || null;
        const regPrice = sugProd ? Number(sugProd.price || 0) : 0;
        return `
        <div class="ed-card" data-sugg-idx="${idx}">
          <div class="ed-card-header">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
              <span class="ed-pill-tag">Rule #${idx + 1} · ${esc(sugProd ? sugProd.name : 'Select Product')}</span>
              <label class="ed-checkbox-row" style="font-size:0.84rem">
                <input type="checkbox" data-sugg-field="active" ${r.active !== false ? 'checked' : ''} />
                <span>Active</span>
              </label>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="ed-btn ed-btn-ghost ed-btn-sm" data-sugg-move="-1" ${idx === 0 ? 'disabled' : ''}>↑ Up</button>
              <button type="button" class="ed-btn ed-btn-ghost ed-btn-sm" data-sugg-move="1" ${idx === rules.length - 1 ? 'disabled' : ''}>↓ Down</button>
              <button type="button" class="ed-btn ed-btn-danger ed-btn-sm" data-sugg-del>Delete</button>
            </div>
          </div>

          <div class="ed-form-grid">
            <div class="ed-field">
              <label>Suggested Product (shown in Cart)</label>
              <select class="ed-select" data-sugg-field="productId">
                <option value="">Choose a product…</option>
                ${data.products.map((p) => `<option value="${esc(p.id)}"${p.id === r.productId ? ' selected' : ''}>${esc(p.name)} (${Number(p.price) > 0 ? `₹${Number(p.price)}` : 'Rate TBA'})</option>`).join('')}
              </select>
              ${sugProd ? `<div style="margin-top:6px"><button type="button" class="ed-btn ed-btn-ghost ed-btn-sm" data-sugg-edit-prod="${esc(sugProd.id)}">Edit "${esc(sugProd.name)}" →</button></div>` : ''}
            </div>
            <div class="ed-field">
              <label>Minimum Cart Value Trigger (INR ₹)</label>
              <input class="ed-input" type="number" min="0" step="1" data-sugg-field="minOrder" value="${Number(r.minOrder || 0)}" />
            </div>

            <div class="ed-field">
              <label>Offer Pricing Mode</label>
              <select class="ed-select" data-sugg-field="rewardType">
                <option value="free"${rewardType === 'free' ? ' selected' : ''}>Give for Free (₹0)</option>
                <option value="discounted"${rewardType === 'discounted' ? ' selected' : ''}>Minimize Rate (Special Offer ₹)</option>
              </select>
            </div>
            ${rewardType === 'discounted' ? `
              <div class="ed-field">
                <label>Minimized Offer Price (INR ₹${regPrice > 0 ? ` · Regular ₹${regPrice}` : ''})</label>
                <input class="ed-input" type="number" min="1" step="1" data-sugg-field="offerPrice" value="${Math.max(1, Number(r.offerPrice || 1))}" />
              </div>
            ` : `
              <div class="ed-field">
                <label>Customer Pays</label>
                <input class="ed-input" value="₹0 (FREE)" disabled />
              </div>
            `}

            <div class="ed-field is-full">
              <label>Cart Product Trigger Condition</label>
              <select class="ed-select" data-sugg-field="matchMode">
                <option value="all"${matchMode === 'all' ? ' selected' : ''}>Trigger for ANY products in cart once subtotal reaches minimum</option>
                <option value="selected"${matchMode === 'selected' ? ' selected' : ''}>Trigger ONLY when selected product(s) below are in cart</option>
              </select>
            </div>

            ${matchMode === 'selected' ? `
              <div class="ed-field is-full">
                <label>Select Required Products in Customer Cart (${triggerSet.size} selected)</label>
                <div class="ed-trigger-grid">
                  ${data.products.map((p) => `
                    <label class="ed-checkbox-row" style="font-size:0.82rem">
                      <input type="checkbox" data-sugg-trigger-id="${esc(p.id)}" ${triggerSet.has(p.id) ? 'checked' : ''} />
                      <span>${esc(p.name)}</span>
                    </label>
                  `).join('')}
                </div>
              </div>
            ` : ''}

            <div class="ed-field is-full">
              <label>Suggestion Badge / Title</label>
              <input class="ed-input" data-sugg-field="headline" value="${esc(r.headline || '')}" placeholder="Cart Offer · Orders {min}+" />
            </div>
            <div class="ed-field is-full">
              <label>Message Before Reaching Minimum (<code>{remaining}</code>, <code>{min}</code>, <code>{product}</code>, <code>{offerPrice}</code>)</label>
              <input class="ed-input" data-sugg-field="upsellText" value="${esc(r.upsellText || '')}" placeholder="Add {remaining} more to make {min} above and get {product} FREE!" />
            </div>
            <div class="ed-field is-full">
              <label>Message When Unlocked</label>
              <input class="ed-input" data-sugg-field="unlockedText" value="${esc(r.unlockedText || '')}" placeholder="Cart reached {min}+ — get {product} FREE!" />
            </div>
          </div>
        </div>`;
      }).join('') : `
        <div class="ed-card">
          <div class="ed-empty">
            No cart suggestion rules yet. Click <strong>+ Add Suggestion Rule</strong> to set up a free or minimized-rate cart suggestion, then click <strong>Publish to Website</strong>.
          </div>
        </div>
      `}
    `;
  }

  /* ---------------- 8. Coupons Tab ---------------- */
  function renderCouponsTab() {
    data.coupons = Array.isArray(data.coupons) ? data.coupons : [];
    const coupons = data.coupons;
    els.main.innerHTML = `
      <div class="ed-section-head">
        <div>
          <p class="ed-kicker">Promotions &amp; Discounts</p>
          <h1 class="ed-title">Coupon Codes</h1>
          <p class="ed-subtitle">Create discount codes customers can apply in checkout Step 3 (verified server-side).</p>
        </div>
        <button type="button" class="ed-btn ed-btn-primary" id="btn-add-coupon">+ Add Coupon Code</button>
      </div>

      ${coupons.length ? coupons.map((c, idx) => `
        <div class="ed-card" data-coupon-idx="${idx}">
          <div class="ed-card-header">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
              <span class="ed-pill-tag">${esc(c.code || 'NEWCODE')}</span>
              <label class="ed-checkbox-row" style="font-size:0.82rem">
                <input type="checkbox" data-coupon-field="active" ${c.active !== false ? 'checked' : ''} />
                <span>Active</span>
              </label>
            </div>
            <button type="button" class="ed-btn ed-btn-danger ed-btn-sm" data-coupon-del>Delete Coupon</button>
          </div>
          <div class="ed-form-grid">
            <div class="ed-field">
              <label>Coupon Code (A-Z, 0-9, -, _)</label>
              <input class="ed-input" data-coupon-field="code" value="${esc(c.code || '')}" placeholder="WELCOME10" style="text-transform:uppercase" />
            </div>
            <div class="ed-field">
              <label>Discount Type</label>
              <select class="ed-select" data-coupon-field="type">
                <option value="percent"${c.type !== 'fixed' ? ' selected' : ''}>Percentage (%)</option>
                <option value="fixed"${c.type === 'fixed' ? ' selected' : ''}>Flat Amount (INR ₹)</option>
              </select>
            </div>
            <div class="ed-field">
              <label>Discount Value (${c.type === 'fixed' ? '₹' : '%'})</label>
              <input class="ed-input" type="number" min="0" step="1" data-coupon-field="value" value="${Number(c.value || 0)}" />
            </div>
            <div class="ed-field">
              <label>Minimum Order Subtotal (INR ₹, 0 = none)</label>
              <input class="ed-input" type="number" min="0" step="1" data-coupon-field="minOrder" value="${Number(c.minOrder || 0)}" />
            </div>
            <div class="ed-field">
              <label>Max Discount Cap (INR ₹, for % coupons, 0 = none)</label>
              <input class="ed-input" type="number" min="0" step="1" data-coupon-field="maxDiscount" value="${Number(c.maxDiscount || 0)}" />
            </div>
            <div class="ed-field">
              <label>Expiry Date (optional)</label>
              <input class="ed-input" type="date" data-coupon-field="expiresAt" value="${esc(c.expiresAt || '')}" />
            </div>
            <div class="ed-field is-full">
              <label>Internal / Campaign Note</label>
              <input class="ed-input" data-coupon-field="note" value="${esc(c.note || '')}" placeholder="e.g. Launch 10% off newsletter promo" />
            </div>
          </div>
        </div>
      `).join('') : `
        <div class="ed-card">
          <div class="ed-empty">
            No coupon codes yet. Click <strong>+ Add Coupon Code</strong> to create your first promo code, then click <strong>Publish to Website</strong>.
          </div>
        </div>
      `}
    `;
  }

  /* ---------------- 8. Policies & Modals Tab ---------------- */
  function renderPoliciesTab() {
    const info = data.infoContent || {};
    const track = info.track || {};
    const policyKeys = ['shipping', 'returns', 'privacy', 'terms'];

    els.main.innerHTML = `
      <div class="ed-section-head">
        <div>
          <p class="ed-kicker">Footer Dialogs</p>
          <h1 class="ed-title">Policies &amp; Modals</h1>
          <p class="ed-subtitle">Edit Track Order dialog and all customer policy modals. Use <code>**bold**</code> for emphasis.</p>
        </div>
      </div>

      <div class="ed-card" data-policy-key="track">
        <div class="ed-card-header"><h2 class="ed-card-title">Track Your Order Dialog</h2></div>
        <div class="ed-form-grid">
          <div class="ed-field">
            <label>Kicker</label>
            <input class="ed-input" data-track-field="kicker" value="${esc(track.kicker || '')}" />
          </div>
          <div class="ed-field">
            <label>Title</label>
            <input class="ed-input" data-track-field="title" value="${esc(track.title || '')}" />
          </div>
          <div class="ed-field is-full">
            <label>Description</label>
            <textarea class="ed-textarea" data-track-field="description">${esc(track.description || '')}</textarea>
          </div>
          <div class="ed-field">
            <label>Input Placeholder</label>
            <input class="ed-input" data-track-field="placeholder" value="${esc(track.placeholder || '')}" />
          </div>
          <div class="ed-field">
            <label>Submit Button Label</label>
            <input class="ed-input" data-track-field="buttonLabel" value="${esc(track.buttonLabel || '')}" />
          </div>
        </div>
      </div>

      ${policyKeys.map((key) => {
        const item = info[key] || { kicker: 'Customer policy', title: key, paragraphs: [] };
        const paragraphs = Array.isArray(item.paragraphs) ? item.paragraphs : [];
        return `
          <div class="ed-card" data-policy-key="${esc(key)}">
            <div class="ed-card-header">
              <h2 class="ed-card-title">${esc(item.title || key)}</h2>
              <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" data-policy-add-p="${esc(key)}">+ Add Paragraph</button>
            </div>
            <div class="ed-form-grid" style="margin-bottom:14px">
              <div class="ed-field">
                <label>Kicker</label>
                <input class="ed-input" data-pol-field="kicker" value="${esc(item.kicker || '')}" />
              </div>
              <div class="ed-field">
                <label>Modal Title</label>
                <input class="ed-input" data-pol-field="title" value="${esc(item.title || '')}" />
              </div>
            </div>
            <div class="ed-repeat-list">
              ${paragraphs.map((p, idx) => `
                <div class="ed-inline-row" style="grid-template-columns:1fr auto;align-items:start" data-pol-p-idx="${idx}">
                  <textarea class="ed-textarea" data-pol-p-val>${esc(p)}</textarea>
                  <button type="button" class="ed-btn-mini" style="color:var(--danger)" data-pol-p-del>✕</button>
                </div>
              `).join('')}
            </div>
          </div>`;
      }).join('')}
    `;
  }

  /* ------------------------------------------------------------------------
     Event Delegation for Editor Main Workspace
     ------------------------------------------------------------------------ */
  els.main.addEventListener('input', (e) => {
    const target = e.target;

    // Product filters
    if (target.id === 'prod-filter-search') {
      productFilter.search = target.value;
      const listEl = $('ed-product-items');
      if (listEl) {
        const scrollTop = listEl.scrollTop;
        renderProductsTab();
        const nextSearch = $('prod-filter-search');
        if (nextSearch) {
          nextSearch.focus();
          nextSearch.setSelectionRange(nextSearch.value.length, nextSearch.value.length);
        }
        const nextList = $('ed-product-items');
        if (nextList) nextList.scrollTop = scrollTop;
      }
      return;
    }

    // Review filters
    if (target.id === 'rev-filter-search') {
      reviewFilter.search = target.value;
      renderReviewsTab();
      const next = $('rev-filter-search');
      if (next) {
        next.focus();
        next.setSelectionRange(next.value.length, next.value.length);
      }
      return;
    }

    // Mutually-exclusive Product Type selector (Standalone vs Variants)
    if (target.dataset.prodTypeChoice) {
      const p = getSelectedProduct();
      if (!p) return;
      const choice = target.dataset.prodTypeChoice;
      if (choice === 'variants') {
        p.productType = 'variants';
        if (!Array.isArray(p.variants) || !p.variants.length) {
          p.variants = [createVariantFromProduct(p, 'Option 1', true)];
        } else {
          p.variants.forEach((v) => ensureVariantFullFields(p, v));
        }
        const defIdx = p.variants.findIndex((v) => v.isDefault);
        selectedVariantEditIdx = defIdx === -1 ? 0 : defIdx;
        syncProductPriceFromVariants(p);
      } else {
        p.productType = 'standalone';
        const vars = Array.isArray(p.variants) ? p.variants : [];
        const def = vars.find((v) => v.isDefault) || vars[0];
        if (def) {
          if (!Number(p.price) && Number(def.price) > 0) p.price = Number(def.price);
          if ((!Array.isArray(p.images) || !p.images.length) && Array.isArray(def.images) && def.images.length) {
            p.images = store.clone(def.images);
          }
          if ((!Array.isArray(p.specs) || !p.specs.length) && Array.isArray(def.specs) && def.specs.length) {
            p.specs = store.clone(def.specs);
          }
          if (!String(p.description || '').trim() && String(def.description || '').trim()) {
            p.description = def.description;
          }
        }
      }
      markDirty();
      renderProductsTab();
      return;
    }

    // Offer tag preset selector (standalone product OR active variant)
    if (target.id === 'prod-offer-preset') {
      const p = getSelectedProduct();
      if (!p) return;
      p.offerTag = target.value;
      const input = $('prod-offer-tag');
      if (input) input.value = target.value;
      markDirty();
      return;
    }

    if (target.id === 'var-offer-preset') {
      const p = getSelectedProduct();
      const v = p && Array.isArray(p.variants) ? p.variants[selectedVariantEditIdx] : null;
      if (!v) return;
      v.offerTag = target.value;
      const input = $('var-offer-tag');
      if (input) input.value = target.value;
      markDirty();
      return;
    }

    // Product fields
    if (target.dataset.prodField) {
      const p = getSelectedProduct();
      if (!p) return;
      const field = target.dataset.prodField;
      if (field === 'price' || field === 'costPrice' || field === 'compareAtPrice') {
        p[field] = Math.max(0, Number(target.value || 0));
      } else if (field === 'featured' || field === 'showCompareAtPrice' || field === 'showOfferTag' || field === 'soldOut' || field === 'launchingSoon') {
        p[field] = target.checked;
        if (field === 'soldOut' && target.checked) {
          p.launchingSoon = false;
          const sibling = els.main.querySelector('[data-prod-field="launchingSoon"]');
          if (sibling) sibling.checked = false;
        } else if (field === 'launchingSoon' && target.checked) {
          p.soldOut = false;
          const sibling = els.main.querySelector('[data-prod-field="soldOut"]');
          if (sibling) sibling.checked = false;
        }
      } else if (field === 'id') {
        const nextId = target.value.trim();
        if (nextId && !data.products.some((other) => other !== p && other.id === nextId)) {
          const prevId = p.id;
          p.id = nextId;
          selectedProductId = nextId;
          ensureSuggestionsArr().forEach((rule) => {
            if (rule.productId === prevId) rule.productId = nextId;
            if (Array.isArray(rule.triggerProductIds)) {
              rule.triggerProductIds = rule.triggerProductIds.map((id) => (id === prevId ? nextId : id));
            }
          });
          data.products.forEach((other) => {
            if (Array.isArray(other.suggestedProductIds)) {
              other.suggestedProductIds = other.suggestedProductIds.map((id) => (id === prevId ? nextId : id));
            }
          });
        }
      } else {
        p[field] = target.value;
      }
      if (field === 'name' || field === 'soldOut' || field === 'launchingSoon') {
        const h = $('ed-prod-heading');
        if (h && field === 'name') h.textContent = p.name || 'Untitled Product';
        const listBtn = els.main.querySelector(`[data-select-product="${CSS.escape(p.id)}"] .ed-product-item-name`);
        if (listBtn) listBtn.innerHTML = renderProductListNameHtml(p);
      }
      markDirty();
      return;
    }

    // Product or Variant shipping weight & box dimensions
    if (target.dataset.prodShip) {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      if (!model) return;
      if (!model.shipping || typeof model.shipping !== 'object') {
        model.shipping = { weightKg: 0.25, lengthCm: 22, breadthCm: 16, heightCm: 2 };
      }
      const key = target.dataset.prodShip;
      model.shipping[key] = Math.max(key === 'weightKg' ? 0.05 : 0.5, Number(target.value || 0));
      markDirty();
      return;
    }

    // Product or Variant custom thumbnail toggle & fields
    if (target.dataset.thumbToggle !== undefined) {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      if (!model) return;
      model.useCustomThumbnail = target.checked;
      if (!model.thumbnailImage || typeof model.thumbnailImage !== 'object') {
        model.thumbnailImage = { id: '', alt: model.name || p?.name || '' };
      }
      markDirty();
      renderProductsTab();
      return;
    }

    if (target.dataset.thumbField) {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      const row = target.closest('.ed-thumb-custom-row');
      if (!model) return;
      if (!model.thumbnailImage || typeof model.thumbnailImage !== 'object') {
        model.thumbnailImage = { id: '', alt: model.name || p?.name || '' };
      }
      model.thumbnailImage[target.dataset.thumbField] = target.value;
      if (target.dataset.thumbField === 'id' && row) {
        const prev = row.querySelector('.ed-image-preview');
        const nextSrc = resolveImage(model.thumbnailImage, 240);
        if (prev && prev.tagName === 'IMG') prev.src = nextSrc;
      }
      markDirty();
      return;
    }

    // Product or Variant image fields
    if (target.dataset.imgField) {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      const row = target.closest('[data-img-idx]');
      if (!model || !row || !Array.isArray(model.images)) return;
      const idx = Number(row.dataset.imgIdx);
      const imgObj = model.images[idx];
      if (!imgObj) return;
      imgObj[target.dataset.imgField] = target.value;
      if (model !== p && idx === 0) {
        model.image = imgObj.id ? store.clone(imgObj) : undefined;
      }
      if (target.dataset.imgField === 'id') {
        const prev = row.querySelector('.ed-image-preview');
        const nextSrc = resolveImage(imgObj, 240);
        if (prev && prev.tagName === 'IMG') prev.src = nextSrc;
      }
      markDirty();
      return;
    }

    // Active variant detail fields
    if (target.dataset.variantField) {
      const p = getSelectedProduct();
      const row = target.closest('[data-variant-idx]');
      if (!p || !row || !Array.isArray(p.variants)) return;
      const varIdx = Number(row.dataset.variantIdx);
      const v = p.variants[varIdx];
      if (!v) return;
      const field = target.dataset.variantField;
      if (field === 'showCompareAtPrice' || field === 'showOfferTag' || field === 'soldOut' || field === 'launchingSoon') {
        v[field] = target.checked;
        if (field === 'soldOut' && target.checked) {
          v.launchingSoon = false;
          const sibling = row.querySelector('[data-variant-field="launchingSoon"]');
          if (sibling) sibling.checked = false;
        } else if (field === 'launchingSoon' && target.checked) {
          v.soldOut = false;
          const sibling = row.querySelector('[data-variant-field="soldOut"]');
          if (sibling) sibling.checked = false;
        }
      } else if (field === 'price' || field === 'costPrice' || field === 'compareAtPrice') {
        if ((field === 'costPrice' || field === 'compareAtPrice') && target.value.trim() === '') delete v[field];
        else v[field] = Math.max(0, Number(target.value || 0));
      } else {
        v[field] = target.value;
      }
      if (field === 'label' || field === 'price' || field === 'soldOut' || field === 'launchingSoon') {
        const tabBtn = els.main.querySelector(`.ed-var-tab-btn[data-select-variant-tab="${varIdx}"]`);
        if (tabBtn) {
          tabBtn.classList.toggle('is-soldout', v.soldOut === true);
          tabBtn.classList.toggle('is-launching', v.launchingSoon === true && v.soldOut !== true);
          tabBtn.innerHTML = renderVariantTabInnerHtml(v, varIdx);
        }
        const shellTitle = row.querySelector('.ed-card-title');
        if (shellTitle && field === 'label') shellTitle.textContent = v.label || 'Untitled Variant';
        if (field === 'soldOut' || field === 'launchingSoon') {
          const listBtn = els.main.querySelector(`[data-select-product="${CSS.escape(p.id)}"] .ed-product-item-name`);
          if (listBtn) listBtn.innerHTML = renderProductListNameHtml(p);
        }
      }
      syncProductPriceFromVariants(p);
      markDirty();
      return;
    }

    // Product or Variant specs
    if (target.dataset.specPart !== undefined) {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      const row = target.closest('[data-spec-idx]');
      if (!model || !row || !Array.isArray(model.specs)) return;
      model.specs[Number(row.dataset.specIdx)][Number(target.dataset.specPart)] = target.value;
      markDirty();
      return;
    }

    // Product or Variant colors
    if (target.dataset.colorField) {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      const row = target.closest('[data-color-idx]');
      if (!model || !row || !Array.isArray(model.colors)) return;
      model.colors[Number(row.dataset.colorIdx)][target.dataset.colorField] = target.value;
      markDirty();
      return;
    }

    // Product or Variant textures
    if (target.dataset.texVal !== undefined) {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      const row = target.closest('[data-tex-idx]');
      if (!model || !row || !Array.isArray(model.textures)) return;
      model.textures[Number(row.dataset.texIdx)] = target.value;
      markDirty();
      return;
    }

    // Reviews (in product tab OR global reviews tab)
    if (target.dataset.revField) {
      const card = target.closest('[data-rev-idx]');
      if (!card) return;
      const prod = card.dataset.revProd
        ? data.products.find((item) => item.id === card.dataset.revProd)
        : getSelectedProduct();
      if (!prod) return;
      const rev = prod.reviews[Number(card.dataset.revIdx)];
      if (!rev) return;
      rev[target.dataset.revField] = target.type === 'checkbox' ? target.checked : target.value;
      if (target.dataset.revField === 'featuredOnHome') {
        const countEl = $('ed-home-rev-count');
        if (countEl) {
          const totalHome = data.products.reduce(
            (sum, p) => sum + (p.reviews || []).filter((r) => r.featuredOnHome).length,
            0,
          );
          countEl.textContent = String(totalHome);
        }
      }
      markDirty();
      return;
    }

    // Announcement fields
    if (target.dataset.annField) {
      const field = target.dataset.annField;
      data.announcement[field] = target.type === 'checkbox' ? target.checked : target.value;
      const prev = $('ed-ann-preview');
      if (prev) {
        prev.classList.toggle('is-light', data.announcement.theme === 'light');
        prev.classList.toggle('is-split', data.announcement.layout === 'split');
        prev.classList.toggle('is-boxed', data.announcement.layout === 'boxed');
        prev.innerHTML = `
          <span style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap">
            ${data.announcement.badge ? `<span class="ed-banner-preview-badge">${esc(data.announcement.badge)}</span>` : ''}
            <span>${esc(data.announcement.text || 'Announcement text preview')}</span>
          </span>
          ${data.announcement.ctaLabel ? `<span style="text-decoration:underline;font-weight:600">${esc(data.announcement.ctaLabel)}</span>` : ''}
        `;
      }
      markDirty();
      return;
    }

    // Modes / Hero Banners
    if (target.dataset.modeField) {
      const block = target.closest('[data-mode-block]');
      if (!block) return;
      const modeObj = data.modes[block.dataset.modeBlock];
      if (!modeObj) return;
      modeObj[target.dataset.modeField] = target.value;
      markDirty();
      return;
    }

    if (target.dataset.slideField || target.dataset.slideHero) {
      const slideEl = target.closest('[data-slide-idx]');
      const slide = getSlideFromEl(slideEl);
      if (!slide) return;
      if (target.dataset.slideField) {
        slide[target.dataset.slideField] = target.value;
        if (target.dataset.slideField === 'title') {
          const h = slideEl.querySelector('.ed-slide-title');
          if (h) h.textContent = target.value || 'Untitled banner';
        }
      } else {
        if (!slide.hero) slide.hero = { id: '', alt: '', caption: '' };
        slide.hero[target.dataset.slideHero] = target.value;
        if (target.dataset.slideHero === 'id') {
          const prev = slideEl.querySelector('.ed-image-preview');
          if (prev && prev.tagName === 'IMG') prev.src = resolveImage(slide.hero, 300);
        }
      }
      markDirty();
      return;
    }

    // Categories
    if (target.dataset.catField || target.dataset.catImg) {
      const card = target.closest('[data-cat-key]');
      if (!card) return;
      const cat = data.categories[card.dataset.catKey];
      if (!cat) return;
      if (target.dataset.catField) {
        cat[target.dataset.catField] = target.value;
        if (target.dataset.catField === 'label') {
          const h = card.querySelector('.ed-card-title');
          if (h) h.textContent = target.value || card.dataset.catKey;
        }
      } else if (target.dataset.catImg) {
        if (!cat.image) cat.image = { id: '', alt: '' };
        cat.image[target.dataset.catImg] = target.value;
        if (target.dataset.catImg === 'id') {
          const prev = card.querySelector('.ed-image-preview');
          if (prev && prev.tagName === 'IMG') prev.src = resolveImage(cat.image, 240);
        }
      }
      markDirty();
      return;
    }

    // Home sections
    if (target.dataset.hsField) {
      if (!data.homeSections) data.homeSections = {};
      data.homeSections[target.dataset.hsField] = target.type === 'checkbox' ? target.checked : target.value;
      markDirty();
      return;
    }

    if (target.dataset.hsImg) {
      if (!data.homeSections.storyImage) data.homeSections.storyImage = { id: '', alt: '' };
      data.homeSections.storyImage[target.dataset.hsImg] = target.value;
      if (target.dataset.hsImg === 'id') {
        const row = $('ed-story-image-row');
        const prev = row && row.querySelector('.ed-image-preview');
        if (prev && prev.tagName === 'IMG') prev.src = resolveImage(data.homeSections.storyImage, 300);
      }
      markDirty();
      return;
    }

    if (target.dataset.storyTagVal !== undefined) {
      const row = target.closest('[data-story-tag-idx]');
      if (!row) return;
      data.homeSections.storyTags[Number(row.dataset.storyTagIdx)] = target.value;
      markDirty();
      return;
    }

    // How It's Packed modal copy & slides
    if (target.dataset.packedField) {
      const pg = ensurePackedGuide();
      pg[target.dataset.packedField] = target.value;
      markDirty();
      return;
    }

    if (target.dataset.packedSlide) {
      const row = target.closest('[data-packed-idx]');
      if (!row) return;
      const slide = ensurePackedGuide().slides[Number(row.dataset.packedIdx)];
      if (!slide) return;
      slide[target.dataset.packedSlide] = target.value;
      if (target.dataset.packedSlide === 'id') {
        const prev = row.querySelector('.ed-image-preview');
        const nextSrc = resolveImage(slide, 240);
        if (prev && prev.tagName === 'IMG') prev.src = nextSrc;
      }
      markDirty();
      return;
    }

    // Settings
    if (target.dataset.settingField) {
      const field = target.dataset.settingField;
      if (target.type === 'checkbox') {
        data.settings[field] = target.checked;
      } else if (field === 'shippingFee' || field === 'freeShippingThreshold') {
        data.settings[field] = Math.max(0, Math.round(Number(target.value || 0)));
      } else {
        data.settings[field] = target.value;
      }
      markDirty();
      return;
    }

    // Bulk quantity discount (per product OR per active variant)
    if (target.dataset.bulkTierField) {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      const row = target.closest('[data-bulk-tier-idx]');
      if (!model || !row) return;
      if (!model.bulkDiscount || typeof model.bulkDiscount !== 'object') {
        model.bulkDiscount = { enabled: false, minQty: 10, discountPercent: 50, label: '', tiers: [{ minQty: 10, discountPercent: 50 }] };
      }
      if (!Array.isArray(model.bulkDiscount.tiers) || !model.bulkDiscount.tiers.length) {
        model.bulkDiscount.tiers = [{
          minQty: Math.max(2, Math.round(Number(model.bulkDiscount.minQty) || 10)),
          discountPercent: Math.min(99, Math.max(0, Number(model.bulkDiscount.discountPercent ?? 50))),
        }];
      }
      const idx = Number(row.dataset.bulkTierIdx);
      const tier = model.bulkDiscount.tiers[idx];
      if (!tier) return;
      const tField = target.dataset.bulkTierField;
      if (tField === 'minQty') {
        tier.minQty = Math.max(2, Math.min(10000, Math.round(Number(target.value || 2))));
      } else if (tField === 'discountPercent') {
        tier.discountPercent = Math.min(99, Math.max(0, Number(target.value || 0)));
      }
      const sorted = store.normalizeBulkDiscount(model.bulkDiscount, { preserveEmpty: true });
      model.bulkDiscount.minQty = sorted.minQty;
      model.bulkDiscount.discountPercent = sorted.tiers[0]?.discountPercent ?? tier.discountPercent;
      const summaryEl = row.querySelector('.ed-bulk-tier-summary');
      if (summaryEl) summaryEl.textContent = `Buy ${tier.minQty}+ → ${tier.discountPercent}% off`;
      markDirty();
      return;
    }

    if (target.dataset.bulkField) {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      if (!model) return;
      if (!model.bulkDiscount || typeof model.bulkDiscount !== 'object') {
        model.bulkDiscount = { enabled: false, minQty: 10, discountPercent: 50, label: '', tiers: [{ minQty: 10, discountPercent: 50 }] };
      }
      const field = target.dataset.bulkField;
      if (field === 'enabled') {
        model.bulkDiscount.enabled = target.checked;
      } else if (field === 'minQty') {
        model.bulkDiscount.minQty = Math.max(2, Math.round(Number(target.value || 10)));
      } else if (field === 'discountPercent') {
        model.bulkDiscount.discountPercent = Math.min(99, Math.max(0, Number(target.value || 0)));
      } else {
        model.bulkDiscount[field] = target.value;
      }
      markDirty();
      return;
    }

    // Per-product cross-sell suggestions (shown below reviews on product modal)
    if (target.dataset.prodSuggId) {
      const p = getSelectedProduct();
      if (!p) return;
      const pid = target.dataset.prodSuggId;
      const set = new Set(Array.isArray(p.suggestedProductIds) ? p.suggestedProductIds : []);
      if (target.checked) set.add(pid);
      else set.delete(pid);
      p.suggestedProductIds = Array.from(set);
      const count = p.suggestedProductIds.length;
      const lbl = $('ed-prod-sugg-label');
      if (lbl) lbl.textContent = `Select Products to Suggest (${count} selected)`;
      const titleEl = lbl && lbl.closest('.ed-card')?.querySelector('.ed-card-title');
      if (titleEl) titleEl.textContent = `Suggested Products (${count})`;
      markDirty();
      return;
    }

    // Cart Suggestions rules
    if (target.dataset.suggField) {
      const card = target.closest('[data-sugg-idx]');
      if (!card) return;
      const rule = ensureSuggestionsArr()[Number(card.dataset.suggIdx)];
      if (!rule) return;
      const field = target.dataset.suggField;
      if (field === 'active') {
        rule.active = target.checked;
      } else if (field === 'minOrder' || field === 'offerPrice') {
        rule[field] = Math.max(0, Math.round(Number(target.value || 0)));
      } else if (field === 'rewardType') {
        const prev = rule.rewardType;
        rule.rewardType = target.value;
        if (rule.rewardType === 'discounted' && prev !== 'discounted') {
          if (!Number(rule.offerPrice)) rule.offerPrice = 29;
          if (!rule.upsellText || rule.upsellText.includes('get {product} FREE')) {
            rule.upsellText = 'Add {remaining} more to make {min} above and get {product} at {offerPrice}!';
          }
          if (!rule.unlockedText || rule.unlockedText.includes('get {product} FREE')) {
            rule.unlockedText = 'Cart reached {min}+ — get {product} for {offerPrice}!';
          }
        } else if (rule.rewardType === 'free' && prev !== 'free') {
          rule.offerPrice = 0;
          if (!rule.upsellText || rule.upsellText.includes('at {offerPrice}')) {
            rule.upsellText = 'Add {remaining} more to make {min} above and get {product} FREE!';
          }
          if (!rule.unlockedText || rule.unlockedText.includes('for {offerPrice}')) {
            rule.unlockedText = 'Cart reached {min}+ — get {product} FREE!';
          }
        }
      } else {
        rule[field] = target.value;
      }
      markDirty();
      if (field === 'productId' || field === 'rewardType' || field === 'matchMode' || field === 'active') {
        renderSuggestionsTab();
      }
      return;
    }

    if (target.dataset.suggTriggerId) {
      const card = target.closest('[data-sugg-idx]');
      if (!card) return;
      const rule = ensureSuggestionsArr()[Number(card.dataset.suggIdx)];
      if (!rule) return;
      const pid = target.dataset.suggTriggerId;
      const set = new Set(Array.isArray(rule.triggerProductIds) ? rule.triggerProductIds : []);
      if (target.checked) set.add(pid);
      else set.delete(pid);
      rule.triggerProductIds = Array.from(set);
      markDirty();
      return;
    }

    // Coupons
    if (target.dataset.couponField) {
      const card = target.closest('[data-coupon-idx]');
      if (!card) return;
      const coupon = data.coupons[Number(card.dataset.couponIdx)];
      if (!coupon) return;
      const field = target.dataset.couponField;
      if (field === 'active') {
        coupon.active = target.checked;
      } else if (field === 'code') {
        const clean = target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        target.value = clean;
        coupon.code = clean;
        const badge = card.querySelector('.ed-pill-tag');
        if (badge) badge.textContent = clean || 'NEWCODE';
      } else if (field === 'value' || field === 'minOrder' || field === 'maxDiscount') {
        coupon[field] = Math.max(0, Math.round(Number(target.value || 0)));
      } else {
        coupon[field] = target.value;
      }
      markDirty();
      if (field === 'type') renderCouponsTab();
      return;
    }

    // Policies
    if (target.dataset.trackField) {
      data.infoContent.track[target.dataset.trackField] = target.value;
      markDirty();
      return;
    }

    // Blogs & Blog Settings
    if (target.id === 'blog-search') {
      blogFilter.search = target.value;
      renderBlogsTab();
      const sInp = $('blog-search');
      if (sInp) {
        sInp.focus();
        sInp.setSelectionRange(sInp.value.length, sInp.value.length);
      }
      return;
    }

    if (target.dataset.blogSetting) {
      const bs = ensureBlogSettings();
      const field = target.dataset.blogSetting;
      bs[field] = target.type === 'checkbox' ? target.checked : target.value;
      markDirty();
      return;
    }

    if (target.dataset.blogFooterImg) {
      const bs = ensureBlogSettings();
      bs.footerCardImage[target.dataset.blogFooterImg] = target.value;
      if (target.dataset.blogFooterImg === 'id') {
        const img = $('ed-blog-footer-img-row')?.querySelector('.ed-image-preview');
        if (img && img.tagName === 'IMG') img.src = resolveImage(bs.footerCardImage, 300);
      }
      markDirty();
      return;
    }

    if (target.dataset.topPointVal !== undefined) {
      const row = target.closest('[data-top-point-idx]');
      const bs = ensureBlogSettings();
      if (row) bs.topDiscussionPoints[Number(row.dataset.topPointIdx)] = target.value;
      markDirty();
      return;
    }

    if (target.dataset.blogField) {
      const post = getSelectedBlog();
      if (!post) return;
      const field = target.dataset.blogField;
      if (field === 'published' || field === 'featured' || field === 'topDiscussion') {
        post[field] = target.checked;
      } else if (field === 'tags') {
        post.tags = target.value.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 20);
      } else if (field === 'id') {
        const clean = target.value.trim().replace(/[^A-Za-z0-9_-]/g, '');
        if (clean && !ensureBlogsArr().some((b) => b !== post && b.id === clean)) {
          const prevId = post.id;
          post.id = clean;
          selectedBlogId = clean;
          if (ensureBlogSettings().topDiscussionPostId === prevId) {
            ensureBlogSettings().topDiscussionPostId = clean;
          }
        }
      } else {
        post[field] = target.value;
      }
      if (field === 'title' || field === 'topic') {
        const heading = $('ed-blog-heading');
        if (heading && field === 'title') heading.textContent = post.title || 'Untitled Post';
        const listBtn = els.main.querySelector(`[data-select-blog="${CSS.escape(post.id)}"] .ed-product-item-name`);
        if (listBtn && field === 'title') listBtn.textContent = post.title || 'Untitled Post';
      }
      markDirty();
      return;
    }

    if (target.dataset.blogCover) {
      const post = getSelectedBlog();
      if (!post) return;
      if (!post.coverImage || typeof post.coverImage !== 'object') post.coverImage = { id: '', alt: '', caption: '' };
      post.coverImage[target.dataset.blogCover] = target.value;
      if (target.dataset.blogCover === 'id') {
        const img = $('ed-blog-cover-row')?.querySelector('.ed-image-preview');
        if (img && img.tagName === 'IMG') img.src = resolveImage(post.coverImage, 300);
      }
      markDirty();
      return;
    }

    if (target.dataset.blogRelProd) {
      const post = getSelectedBlog();
      if (!post) return;
      const set = new Set(Array.isArray(post.relatedProductIds) ? post.relatedProductIds : []);
      if (target.checked) set.add(target.dataset.blogRelProd);
      else set.delete(target.dataset.blogRelProd);
      post.relatedProductIds = Array.from(set);
      markDirty();
      return;
    }

    if (target.dataset.polField || target.dataset.polPVal !== undefined) {
      const card = target.closest('[data-policy-key]');
      if (!card) return;
      const pol = data.infoContent[card.dataset.policyKey];
      if (!pol) return;
      if (target.dataset.polField) {
        pol[target.dataset.polField] = target.value;
      } else {
        const row = target.closest('[data-pol-p-idx]');
        if (row) pol.paragraphs[Number(row.dataset.polPIdx)] = target.value;
      }
      markDirty();
    }
  });

  // Select dropdown changes & file uploads
  els.main.addEventListener('change', async (e) => {
    const target = e.target;

    if (target.id === 'prod-filter-mode') {
      productFilter.mode = target.value;
      renderProductsTab();
      return;
    }
    if (target.id === 'prod-filter-category') {
      productFilter.category = target.value;
      renderProductsTab();
      return;
    }
    if (target.id === 'rev-filter-prod') {
      reviewFilter.productId = target.value;
      renderReviewsTab();
      return;
    }
    if (target.id === 'rev-filter-rating') {
      reviewFilter.rating = target.value;
      renderReviewsTab();
      return;
    }
    if (target.id === 'blog-filter-topic') {
      blogFilter.topic = target.value;
      renderBlogsTab();
      return;
    }

    // Blog footer card image upload & blog cover image upload
    if (target.dataset.blogFooterImgUpload !== undefined && target.files && target.files[0]) {
      const bs = ensureBlogSettings();
      try {
        const url = await uploadImage(target.files[0]);
        bs.footerCardImage.id = url;
        markDirty();
        renderBlogsTab();
        showToast('Footer blog card image uploaded!');
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    if (target.dataset.blogCoverUpload !== undefined && target.files && target.files[0]) {
      const post = getSelectedBlog();
      if (!post) return;
      try {
        const url = await uploadImage(target.files[0]);
        if (!post.coverImage || typeof post.coverImage !== 'object') post.coverImage = { id: '', alt: '', caption: '' };
        post.coverImage.id = url;
        markDirty();
        renderBlogsTab();
        showToast('Blog cover image uploaded!');
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    // Variant image upload
    if (target.dataset.variantImgUpload !== undefined && target.files && target.files[0]) {
      const p = getSelectedProduct();
      if (!p || !Array.isArray(p.variants)) return;
      const v = p.variants[Number(target.dataset.variantImgUpload)];
      if (!v) return;
      try {
        const dataUrl = await uploadImage(target.files[0]);
        v.image = { id: dataUrl, alt: v.label || p.name, caption: v.label || '' };
        markDirty();
        renderProductsTab();
        showToast(`Uploaded image for ${v.label || 'variant'}!`);
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    // Review photo upload (existing review or quick add)
    if (target.dataset.revImgUpload !== undefined && target.files && target.files[0]) {
      const revCard = target.closest('[data-rev-idx]');
      if (!revCard) return;
      const prod = revCard.dataset.revProd
        ? data.products.find((item) => item.id === revCard.dataset.revProd)
        : getSelectedProduct();
      const rev = prod && prod.reviews && prod.reviews[Number(revCard.dataset.revIdx)];
      if (!rev) return;
      try {
        const dataUrl = await uploadImage(target.files[0]);
        rev.images = Array.isArray(rev.images) ? rev.images : [];
        rev.images.push({ id: dataUrl, alt: `${rev.author || 'Customer'} review photo` });
        markDirty();
        renderActiveTab();
        showToast('Review photo uploaded!');
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    if (target.id === 'new-rev-img-upload' && target.files && target.files[0]) {
      try {
        const dataUrl = await uploadImage(target.files[0]);
        pendingQuickReviewImages.push({ id: dataUrl, alt: 'Customer review photo' });
        renderReviewsTab();
        showToast('Photo attached to draft review.');
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    // Product or Variant custom thumbnail upload
    if (target.dataset.thumbUpload !== undefined && target.files && target.files[0]) {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      if (!model) return;
      try {
        const dataUrl = await uploadImage(target.files[0]);
        if (!model.thumbnailImage || typeof model.thumbnailImage !== 'object') {
          model.thumbnailImage = { id: dataUrl, alt: model.name || p?.name || '' };
        } else {
          model.thumbnailImage.id = dataUrl;
        }
        model.useCustomThumbnail = true;
        markDirty();
        renderProductsTab();
        showToast('Custom thumbnail image uploaded!');
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    // Product or Variant bulk image upload
    if (target.dataset.imgBulkUpload !== undefined && target.files && target.files.length) {
      const files = Array.from(target.files);
      target.value = '';
      await handleBulkProductImages(files, target);
      return;
    }

    // Product or Variant image upload
    if (target.dataset.imgUpload !== undefined && target.files && target.files[0]) {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      if (!model || !Array.isArray(model.images)) return;
      const idx = Number(target.dataset.imgUpload);
      try {
        const dataUrl = await uploadImage(target.files[0]);
        if (model.images[idx]) {
          model.images[idx].id = dataUrl;
          if (model !== p && idx === 0) model.image = store.clone(model.images[0]);
        }
        markDirty();
        renderProductsTab();
        showToast('Image uploaded!');
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    // Hero banner image upload
    if (target.dataset.slideUpload && target.files && target.files[0]) {
      const [modeKey, idxStr] = target.dataset.slideUpload.split(':');
      const modeObj = data.modes[modeKey];
      const slide = modeObj && modeObj.slides && modeObj.slides[Number(idxStr)];
      if (!slide) return;
      try {
        const dataUrl = await uploadImage(target.files[0]);
        if (!slide.hero) slide.hero = { id: '', alt: '', caption: '' };
        slide.hero.id = dataUrl;
        markDirty();
        renderBannersTab();
        showToast('Banner image uploaded!');
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    // Story image upload
    if (target.dataset.hsImgUpload !== undefined && target.files && target.files[0]) {
      try {
        const dataUrl = await uploadImage(target.files[0]);
        if (!data.homeSections.storyImage) data.homeSections.storyImage = { id: '', alt: '' };
        data.homeSections.storyImage.id = dataUrl;
        markDirty();
        renderHomeTab();
        showToast('Story image uploaded!');
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    // How It's Packed slide image upload
    if (target.dataset.packedUpload !== undefined && target.files && target.files[0]) {
      const pg = ensurePackedGuide();
      const idx = Number(target.dataset.packedUpload);
      if (!pg.slides[idx]) return;
      try {
        const dataUrl = await uploadImage(target.files[0]);
        pg.slides[idx].id = dataUrl;
        markDirty();
        renderHomeTab();
        showToast('Packaging slide uploaded!');
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    // Category image upload
    if (target.dataset.catUpload && target.files && target.files[0]) {
      const cat = data.categories[target.dataset.catUpload];
      if (!cat) return;
      try {
        const dataUrl = await uploadImage(target.files[0]);
        if (!cat.image) cat.image = { id: '', alt: cat.label };
        cat.image.id = dataUrl;
        markDirty();
        renderCategoriesTab();
        showToast('Category image uploaded!');
      } catch (err) {
        showToast(err.message);
      }
    }
  });

  // Keyboard & drag-and-drop support for bulk gallery image upload
  els.main.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const bulkDrop = e.target?.closest?.('[data-img-bulk-drop]');
    if (!bulkDrop) return;
    e.preventDefault();
    if (bulkImageUploading) {
      showToast('A bulk upload is already in progress. Please wait.');
      return;
    }
    const inp = bulkDrop.querySelector('[data-img-bulk-upload]');
    if (inp) inp.click();
  });

  els.main.addEventListener('dragenter', (e) => {
    const bulkDrop = e.target?.closest?.('[data-img-bulk-drop]');
    if (!bulkDrop || !Array.from(e.dataTransfer?.types || []).includes('Files')) return;
    e.preventDefault();
    bulkDrop.classList.add('is-dragover');
  });

  els.main.addEventListener('dragover', (e) => {
    const bulkDrop = e.target?.closest?.('[data-img-bulk-drop]');
    if (!bulkDrop || !Array.from(e.dataTransfer?.types || []).includes('Files')) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    bulkDrop.classList.add('is-dragover');
  });

  els.main.addEventListener('dragleave', (e) => {
    const bulkDrop = e.target?.closest?.('[data-img-bulk-drop]');
    if (!bulkDrop) return;
    if (e.relatedTarget && bulkDrop.contains(e.relatedTarget)) return;
    bulkDrop.classList.remove('is-dragover');
  });

  els.main.addEventListener('drop', (e) => {
    const bulkDrop = e.target?.closest?.('[data-img-bulk-drop]');
    if (!bulkDrop) return;
    e.preventDefault();
    bulkDrop.classList.remove('is-dragover');
    if (e.dataTransfer?.files?.length) {
      handleBulkProductImages(e.dataTransfer.files, bulkDrop);
    }
  });

  // Click actions inside main workspace
  els.main.addEventListener('click', (e) => {
    const target = e.target;

    // Select product from sidebar list
    const selectProdBtn = target.closest('[data-select-product]');
    if (selectProdBtn) {
      selectedProductId = selectProdBtn.dataset.selectProduct;
      selectedVariantEditIdx = 0;
      renderProductsTab();
      return;
    }

    // Switch active variant tab in Product Editor
    const selectVarTab = target.closest('[data-select-variant-tab]');
    if (selectVarTab) {
      selectedVariantEditIdx = Number(selectVarTab.dataset.selectVariantTab);
      renderProductsTab();
      return;
    }

    // Add / Duplicate / Delete / Move product
    if (target.id === 'btn-add-product') {
      const created = createBlankProduct();
      data.products.unshift(created);
      selectedProductId = created.id;
      productFilter = { search: '', mode: 'all', category: 'all' };
      markDirty();
      renderProductsTab();
      showToast('Added new product — edit details on the right.');
      return;
    }

    if (target.id === 'btn-dup-product') {
      const p = getSelectedProduct();
      if (!p) return;
      const copy = store.clone(p);
      copy.id = makeUniqueProductId(`${p.id}-copy`);
      copy.sku = `${p.sku}-COPY`;
      copy.name = `${p.name} (Copy)`;
      const idx = data.products.indexOf(p);
      data.products.splice(idx + 1, 0, copy);
      selectedProductId = copy.id;
      markDirty();
      renderProductsTab();
      showToast('Product duplicated.');
      return;
    }

    if (target.id === 'btn-clear-prod-sugg') {
      const p = getSelectedProduct();
      if (!p) return;
      p.suggestedProductIds = [];
      markDirty();
      renderProductsTab();
      showToast('Cleared suggested products for this item.');
      return;
    }

    if (target.id === 'btn-del-product') {
      const p = getSelectedProduct();
      if (!p) return;
      if (!confirm(`Delete "${p.name}" (${p.sku})? This cannot be undone unless you reload without saving.`)) return;
      const deletedId = p.id;
      const idx = data.products.indexOf(p);
      data.products.splice(idx, 1);
      data.products.forEach((other) => {
        if (Array.isArray(other.suggestedProductIds)) {
          other.suggestedProductIds = other.suggestedProductIds.filter((id) => id !== deletedId);
        }
      });
      selectedProductId = data.products[Math.min(idx, data.products.length - 1)]?.id || null;
      markDirty();
      renderProductsTab();
      showToast('Product deleted.');
      return;
    }

    const prodMoveBtn = target.closest('[data-prod-move]');
    if (prodMoveBtn) {
      const p = getSelectedProduct();
      if (!p) return;
      const idx = data.products.indexOf(p);
      const next = idx + Number(prodMoveBtn.dataset.prodMove);
      if (next >= 0 && next < data.products.length) {
        [data.products[idx], data.products[next]] = [data.products[next], data.products[idx]];
        markDirty();
        renderProductsTab();
      }
      return;
    }

    // Product or Variant Images actions
    if (target.closest('.ed-bulk-upload-btn') && bulkImageUploading) {
      e.preventDefault();
      showToast('A bulk upload is already in progress. Please wait.');
      return;
    }

    const bulkDrop = target.closest('[data-img-bulk-drop]');
    if (bulkDrop) {
      if (bulkImageUploading) {
        showToast('A bulk upload is already in progress. Please wait.');
        return;
      }
      if (target.tagName !== 'INPUT') {
        const inp = bulkDrop.querySelector('[data-img-bulk-upload]');
        if (inp) inp.click();
      }
      return;
    }

    if (target.id === 'btn-add-prod-img') {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      if (!model) return;
      model.images = model.images || [];
      model.images.push({ id: 'photo-1543168256-4ae2229821f1', alt: model.name || p.name, caption: 'View' });
      if (model !== p && model.images.length === 1) model.image = store.clone(model.images[0]);
      markDirty();
      renderProductsTabPreservingScroll();
      return;
    }

    const imgRow = target.closest('[data-img-idx]');
    if (imgRow) {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      const idx = Number(imgRow.dataset.imgIdx);
      if (target.closest('[data-img-del]')) {
        model.images.splice(idx, 1);
        if (model !== p) model.image = model.images[0] ? store.clone(model.images[0]) : undefined;
        markDirty();
        renderProductsTabPreservingScroll();
        return;
      }
      const moveBtn = target.closest('[data-img-move]');
      if (moveBtn) {
        const next = idx + Number(moveBtn.dataset.imgMove);
        if (next >= 0 && next < model.images.length) {
          [model.images[idx], model.images[next]] = [model.images[next], model.images[idx]];
          if (model !== p) model.image = model.images[0] ? store.clone(model.images[0]) : undefined;
          markDirty();
          renderProductsTabPreservingScroll();
        }
        return;
      }
    }

    // Product Variants actions
    if (target.id === 'btn-add-variant') {
      const p = getSelectedProduct();
      if (!p) return;
      p.variants = Array.isArray(p.variants) ? p.variants : [];
      const hasDefault = p.variants.some((v) => v.isDefault);
      const seed = p.variants[selectedVariantEditIdx] || p;
      const newVar = createVariantFromProduct(seed, `Variant ${p.variants.length + 1}`, !hasDefault);
      newVar.sku = '';
      p.variants.push(newVar);
      selectedVariantEditIdx = p.variants.length - 1;
      syncProductPriceFromVariants(p);
      markDirty();
      renderProductsTab();
      return;
    }

    if (target.id === 'btn-dup-variant') {
      const p = getSelectedProduct();
      if (!p || !Array.isArray(p.variants)) return;
      const cur = p.variants[selectedVariantEditIdx];
      if (!cur) return;
      const cloneVar = store.clone(cur);
      cloneVar.label = `${cur.label || 'Variant'} (Copy)`;
      cloneVar.sku = cur.sku ? `${cur.sku}-COPY` : '';
      cloneVar.isDefault = false;
      p.variants.splice(selectedVariantEditIdx + 1, 0, cloneVar);
      selectedVariantEditIdx += 1;
      markDirty();
      renderProductsTab();
      showToast('Variant duplicated.');
      return;
    }

    const varRow = target.closest('[data-variant-idx]');
    if (varRow) {
      const p = getSelectedProduct();
      const idx = Number(varRow.dataset.variantIdx);
      if (target.closest('[data-variant-img-clear]')) {
        if (p.variants[idx]) delete p.variants[idx].image;
        markDirty();
        renderProductsTab();
        return;
      }
      if (target.matches('[data-variant-default]')) {
        p.variants.forEach((v, i) => { v.isDefault = i === idx; });
        syncProductPriceFromVariants(p);
        markDirty();
        renderProductsTab();
        return;
      }
      if (target.closest('[data-variant-del]')) {
        if (p.variants.length <= 1) {
          showToast('At least one variant is required — switch Product Type to Standalone instead.');
          return;
        }
        const wasDefault = Boolean(p.variants[idx]?.isDefault);
        p.variants.splice(idx, 1);
        if (wasDefault && p.variants.length) p.variants[0].isDefault = true;
        selectedVariantEditIdx = Math.max(0, Math.min(idx, p.variants.length - 1));
        syncProductPriceFromVariants(p);
        markDirty();
        renderProductsTab();
        return;
      }
      const moveBtn = target.closest('[data-variant-move]');
      if (moveBtn) {
        const next = idx + Number(moveBtn.dataset.variantMove);
        if (next >= 0 && next < p.variants.length) {
          [p.variants[idx], p.variants[next]] = [p.variants[next], p.variants[idx]];
          selectedVariantEditIdx = next;
          syncProductPriceFromVariants(p);
          markDirty();
          renderProductsTab();
        }
        return;
      }
    }

    // Product or Variant Specs actions
    if (target.id === 'btn-add-spec') {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      if (!model) return;
      model.specs = model.specs || [];
      model.specs.push(['Feature', 'Detail']);
      markDirty();
      renderProductsTab();
      return;
    }

    const specRow = target.closest('[data-spec-idx]');
    if (specRow) {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      const idx = Number(specRow.dataset.specIdx);
      if (target.closest('[data-spec-del]')) {
        model.specs.splice(idx, 1);
        markDirty();
        renderProductsTab();
        return;
      }
      const moveBtn = target.closest('[data-spec-move]');
      if (moveBtn) {
        const next = idx + Number(moveBtn.dataset.specMove);
        if (next >= 0 && next < model.specs.length) {
          [model.specs[idx], model.specs[next]] = [model.specs[next], model.specs[idx]];
          markDirty();
          renderProductsTab();
        }
        return;
      }
    }

    // Product or Variant Colors & Textures actions
    if (target.id === 'btn-add-color') {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      if (!model) return;
      model.colors = model.colors || [];
      model.colors.push({ name: 'New Colour', primary: '#111111', accent: '#C63626' });
      markDirty();
      renderProductsTab();
      return;
    }

    if (target.id === 'btn-preset-hand-colors') {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      if (!model) return;
      model.colors = store.clone(HAND_COLOR_PRESETS);
      markDirty();
      renderProductsTab();
      return;
    }

    if (target.id === 'btn-preset-tech-colors') {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      if (!model) return;
      model.colors = store.clone(TECH_COLOR_PRESETS);
      markDirty();
      renderProductsTab();
      return;
    }

    const colorRow = target.closest('[data-color-idx]');
    if (colorRow && target.closest('[data-color-del]')) {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      model.colors.splice(Number(colorRow.dataset.colorIdx), 1);
      markDirty();
      renderProductsTab();
      return;
    }

    if (target.id === 'btn-add-texture') {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      if (!model) return;
      model.textures = model.textures || [];
      model.textures.push('Uncoated Board 300gsm');
      markDirty();
      renderProductsTab();
      return;
    }

    if (target.id === 'btn-preset-hand-textures') {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      if (!model) return;
      model.textures = store.clone(HAND_TEXTURE_PRESETS);
      markDirty();
      renderProductsTab();
      return;
    }

    if (target.id === 'btn-preset-tech-textures') {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      if (!model) return;
      model.textures = store.clone(TECH_TEXTURE_PRESETS);
      markDirty();
      renderProductsTab();
      return;
    }

    const texRow = target.closest('[data-tex-idx]');
    if (texRow && target.closest('[data-tex-del]')) {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      model.textures.splice(Number(texRow.dataset.texIdx), 1);
      markDirty();
      renderProductsTab();
      return;
    }

    // Add Review inside Product Editor
    if (target.id === 'btn-add-prod-review') {
      const p = getSelectedProduct();
      if (!p) return;
      p.reviews = p.reviews || [];
      const activeScope = isVariantModeProduct(p)
        ? ensureVariantFullFields(p, p.variants[selectedVariantEditIdx] || p.variants[0])
        : p;
      const firstColor = activeScope.colors && activeScope.colors[0] ? activeScope.colors[0].name : '';
      const firstTex = activeScope.textures && activeScope.textures[0] ? activeScope.textures[0] : '';
      const varHint = firstColor && firstTex
        ? `${firstColor} · ${firstTex}`
        : (isVariantModeProduct(p) && activeScope.label ? activeScope.label : '');
      p.reviews.unshift({
        author: 'Customer Name',
        location: 'Chennai',
        rating: 5,
        date: formatTodayDate(),
        variant: varHint,
        text: 'Lovely paper weight and crisp printing.',
      });
      markDirty();
      renderProductsTab();
      return;
    }

    // Quick add review image URL / delete
    if (target.id === 'btn-new-rev-img-add') {
      const urlInput = $('new-rev-img-url');
      const val = (urlInput?.value || '').trim();
      if (!val) return;
      pendingQuickReviewImages.push({ id: val, alt: 'Customer review photo' });
      renderReviewsTab();
      return;
    }

    const delQuickRevImg = target.closest('[data-new-rev-img-del]');
    if (delQuickRevImg) {
      pendingQuickReviewImages.splice(Number(delQuickRevImg.dataset.newRevImgDel), 1);
      renderReviewsTab();
      return;
    }

    // Quick Add Review in Global Reviews Tab
    if (target.id === 'btn-quick-add-review') {
      const prodId = $('new-rev-prod')?.value;
      const prod = data.products.find((p) => p.id === prodId);
      if (!prod) return;
      const author = $('new-rev-author').value.trim();
      const text = $('new-rev-text').value.trim();
      if (!author || !text) {
        showToast('Please enter both author name and review text.');
        return;
      }
      prod.reviews = prod.reviews || [];
      prod.reviews.unshift({
        author,
        location: $('new-rev-location').value.trim() || 'India',
        rating: Number($('new-rev-rating').value || 5),
        date: $('new-rev-date').value.trim() || formatTodayDate(),
        variant: $('new-rev-variant').value.trim(),
        featuredOnHome: Boolean($('new-rev-home')?.checked),
        images: pendingQuickReviewImages.length ? store.clone(pendingQuickReviewImages) : [],
        text,
      });
      pendingQuickReviewImages = [];
      markDirty();
      renderReviewsTab();
      showToast(`Added review to ${prod.name}`);
      return;
    }

    // Review star rating, photos, or delete
    const revCard = target.closest('[data-rev-idx]');
    if (revCard) {
      const prod = revCard.dataset.revProd
        ? data.products.find((item) => item.id === revCard.dataset.revProd)
        : getSelectedProduct();
      if (!prod) return;
      const idx = Number(revCard.dataset.revIdx);
      const rev = prod.reviews[idx];

      if (target.closest('[data-rev-img-add]')) {
        const input = revCard.querySelector('[data-rev-img-url]');
        const val = (input?.value || '').trim();
        if (!val || !rev) return;
        rev.images = Array.isArray(rev.images) ? rev.images : [];
        rev.images.push({ id: val, alt: `${rev.author || 'Customer'} review photo` });
        markDirty();
        renderActiveTab();
        return;
      }

      const delRevImg = target.closest('[data-rev-img-del]');
      if (delRevImg && rev && Array.isArray(rev.images)) {
        rev.images.splice(Number(delRevImg.dataset.revImgDel), 1);
        markDirty();
        renderActiveTab();
        return;
      }

      const starBtn = target.closest('[data-rev-star]');
      if (starBtn) {
        prod.reviews[idx].rating = Number(starBtn.dataset.revStar);
        markDirty();
        renderActiveTab();
        return;
      }
      if (target.closest('[data-rev-del]')) {
        if (!confirm('Delete this review?')) return;
        prod.reviews.splice(idx, 1);
        markDirty();
        renderActiveTab();
        return;
      }
    }

    // Hero Banner layout picker (per banner slide)
    const layoutBtn = target.closest('[data-mode-layout]');
    if (layoutBtn) {
      const slideEl = layoutBtn.closest('[data-slide-idx]');
      const slide = getSlideFromEl(slideEl);
      if (!slide) return;
      slide.layout = layoutBtn.dataset.modeLayout;
      slideEl.querySelectorAll('[data-mode-layout]').forEach((btn) => {
        const selected = btn === layoutBtn;
        btn.classList.toggle('is-selected', selected);
        btn.setAttribute('aria-checked', String(selected));
      });
      markDirty();
      return;
    }

    // Hero banner slides: add / duplicate / move / delete
    const slideBlock = target.closest('[data-mode-block]');
    if (slideBlock) {
      const modeObj = data.modes[slideBlock.dataset.modeBlock];
      if (modeObj && !Array.isArray(modeObj.slides)) modeObj.slides = [];

      if (modeObj && target.closest('[data-slide-add]')) {
        const last = modeObj.slides[modeObj.slides.length - 1] || {};
        modeObj.slides.push({
          layout: last.layout || 'split-classic',
          editionTag: last.editionTag || '',
          title: 'New banner headline',
          desc: 'Describe this banner — a new edition, a seasonal offer, or a featured collection.',
          primaryCtaLabel: 'Explore Collection',
          primaryCtaHref: '#suggested',
          secondaryCtaLabel: 'Browse Categories',
          secondaryCtaHref: '#categories',
          hero: store.clone(last.hero || { id: '', alt: '', caption: '' }),
        });
        markDirty();
        renderBannersTab();
        showToast(`Added banner ${modeObj.slides.length} to ${modeObj.label}.`);
        return;
      }

      const slideEl = target.closest('[data-slide-idx]');
      if (modeObj && slideEl) {
        const idx = Number(slideEl.dataset.slideIdx);
        if (target.closest('[data-slide-dup]')) {
          modeObj.slides.splice(idx + 1, 0, store.clone(modeObj.slides[idx]));
          markDirty();
          renderBannersTab();
          return;
        }
        const moveBtn = target.closest('[data-slide-move]');
        if (moveBtn) {
          const next = idx + Number(moveBtn.dataset.slideMove);
          if (next >= 0 && next < modeObj.slides.length) {
            [modeObj.slides[idx], modeObj.slides[next]] = [modeObj.slides[next], modeObj.slides[idx]];
            markDirty();
            renderBannersTab();
          }
          return;
        }
        if (target.closest('[data-slide-del]')) {
          if (modeObj.slides.length <= 1) {
            showToast('Each mode needs at least one banner.');
            return;
          }
          if (!confirm(`Delete banner ${idx + 1} ("${modeObj.slides[idx].title || 'Untitled'}")?`)) return;
          modeObj.slides.splice(idx, 1);
          markDirty();
          renderBannersTab();
          return;
        }
      }
    }

    // Jump from Home & Story tab to Reviews Manager
    if (target.id === 'btn-goto-reviews') {
      activeTab = 'reviews';
      renderActiveTab();
      return;
    }

    // Blogs Manager actions
    const selectBlogBtn = target.closest('[data-select-blog]');
    if (selectBlogBtn) {
      selectedBlogId = selectBlogBtn.dataset.selectBlog;
      renderBlogsTab();
      return;
    }

    if (target.id === 'btn-add-blog') {
      const post = createBlankBlog();
      ensureBlogsArr().unshift(post);
      selectedBlogId = post.id;
      markDirty();
      renderBlogsTab();
      showToast('Created new blog draft.');
      return;
    }

    if (target.id === 'btn-dup-blog') {
      const post = getSelectedBlog();
      if (!post) return;
      const copy = store.clone(post);
      copy.id = makeUniqueBlogId(`${post.id}-copy`);
      copy.title = `${post.title} (Copy)`;
      const idx = ensureBlogsArr().findIndex((b) => b.id === post.id);
      ensureBlogsArr().splice(idx + 1, 0, copy);
      selectedBlogId = copy.id;
      markDirty();
      renderBlogsTab();
      showToast('Blog post duplicated.');
      return;
    }

    if (target.id === 'btn-del-blog') {
      const post = getSelectedBlog();
      if (!post) return;
      if (!confirm(`Delete blog "${post.title}"?`)) return;
      const list = ensureBlogsArr();
      const idx = list.findIndex((b) => b.id === post.id);
      if (idx !== -1) list.splice(idx, 1);
      selectedBlogId = list[0] ? list[0].id : null;
      markDirty();
      renderBlogsTab();
      showToast('Blog post deleted.');
      return;
    }

    const blogMoveBtn = target.closest('[data-blog-move]');
    if (blogMoveBtn) {
      const list = ensureBlogsArr();
      const post = getSelectedBlog();
      const idx = post ? list.findIndex((b) => b.id === post.id) : -1;
      const next = idx + Number(blogMoveBtn.dataset.blogMove);
      if (idx !== -1 && next >= 0 && next < list.length) {
        [list[idx], list[next]] = [list[next], list[idx]];
        markDirty();
        renderBlogsTab();
      }
      return;
    }

    const topicPresetBtn = target.closest('[data-blog-topic-preset]');
    if (topicPresetBtn) {
      const post = getSelectedBlog();
      if (!post) return;
      post.topic = topicPresetBtn.dataset.blogTopicPreset;
      const inp = $('blog-topic-input');
      if (inp) inp.value = post.topic;
      markDirty();
      return;
    }

    if (target.id === 'btn-add-top-point') {
      ensureBlogSettings().topDiscussionPoints.push('New discussion prompt question?');
      markDirty();
      renderBlogsTab();
      return;
    }

    const topPointRow = target.closest('[data-top-point-idx]');
    if (topPointRow && target.closest('[data-top-point-del]')) {
      ensureBlogSettings().topDiscussionPoints.splice(Number(topPointRow.dataset.topPointIdx), 1);
      markDirty();
      renderBlogsTab();
      return;
    }

    // Categories actions
    if (target.id === 'btn-add-category') {
      const label = prompt('New category name (e.g. Posters, Stickers):');
      if (!label || !label.trim()) return;
      let key = slugify(label);
      if (data.categories[key]) {
        let n = 2;
        while (data.categories[`${key}-${n}`]) n += 1;
        key = `${key}-${n}`;
      }
      data.categories[key] = {
        label: label.trim(),
        desc: `Explore our ${label.trim().toLowerCase()} collection.`,
        image: { id: 'photo-1456735190827-d1262f71b8a3', alt: label.trim() },
      };
      markDirty();
      renderCategoriesTab();
      showToast(`Added category "${label.trim()}"`);
      return;
    }

    const catCard = target.closest('[data-cat-key]');
    if (catCard) {
      const key = catCard.dataset.catKey;
      const keys = Object.keys(data.categories);
      const idx = keys.indexOf(key);

      if (target.closest('[data-cat-del]')) {
        if (keys.length <= 1) {
          showToast('At least one category must remain.');
          return;
        }
        const affected = data.products.filter((p) => p.category === key);
        const fallbackKey = keys.find((k) => k !== key);
        const msg = affected.length
          ? `Delete category "${data.categories[key].label}"? Its ${affected.length} product(s) will be moved to "${data.categories[fallbackKey].label}".`
          : `Delete category "${data.categories[key].label}"?`;
        if (!confirm(msg)) return;
        affected.forEach((p) => { p.category = fallbackKey; });
        delete data.categories[key];
        markDirty();
        renderCategoriesTab();
        showToast('Category deleted.');
        return;
      }

      const moveBtn = target.closest('[data-cat-move]');
      if (moveBtn) {
        const nextIdx = idx + Number(moveBtn.dataset.catMove);
        if (nextIdx >= 0 && nextIdx < keys.length) {
          [keys[idx], keys[nextIdx]] = [keys[nextIdx], keys[idx]];
          const reordered = {};
          keys.forEach((k) => { reordered[k] = data.categories[k]; });
          data.categories = reordered;
          markDirty();
          renderCategoriesTab();
        }
        return;
      }
    }

    // How It's Packed slides add / move / delete
    if (target.id === 'btn-add-packed-slide') {
      const pg = ensurePackedGuide();
      const n = pg.slides.length + 1;
      pg.slides.push({
        id: 'photo-1503694978374-8a2fa686963a',
        alt: `Studio packaging step ${n}`,
        caption: `${String(n).padStart(2, '0')} · Hand-wrapped dispatch layer`,
      });
      markDirty();
      renderHomeTab();
      return;
    }

    const packedRow = target.closest('[data-packed-idx]');
    if (packedRow) {
      const pg = ensurePackedGuide();
      const idx = Number(packedRow.dataset.packedIdx);
      if (target.closest('[data-packed-del]')) {
        pg.slides.splice(idx, 1);
        markDirty();
        renderHomeTab();
        return;
      }
      const movePacked = target.closest('[data-packed-move]');
      if (movePacked) {
        const next = idx + Number(movePacked.dataset.packedMove);
        if (next >= 0 && next < pg.slides.length) {
          [pg.slides[idx], pg.slides[next]] = [pg.slides[next], pg.slides[idx]];
          markDirty();
          renderHomeTab();
        }
        return;
      }
    }

    // Story tags
    if (target.id === 'btn-add-story-tag') {
      data.homeSections.storyTags.push('New tag');
      markDirty();
      renderHomeTab();
      return;
    }

    const storyTagRow = target.closest('[data-story-tag-idx]');
    if (storyTagRow && target.closest('[data-story-tag-del]')) {
      data.homeSections.storyTags.splice(Number(storyTagRow.dataset.storyTagIdx), 1);
      markDirty();
      renderHomeTab();
      return;
    }

    if (target.id === 'btn-add-bulk-tier') {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      if (!model) return;
      if (!model.bulkDiscount || typeof model.bulkDiscount !== 'object') {
        model.bulkDiscount = { enabled: true, minQty: 5, discountPercent: 50, label: '', tiers: [] };
      }
      if (!Array.isArray(model.bulkDiscount.tiers) || !model.bulkDiscount.tiers.length) {
        const baseMin = Number(model.bulkDiscount.minQty || 5);
        const basePct = Number(model.bulkDiscount.discountPercent ?? 50);
        model.bulkDiscount.tiers = basePct > 0 ? [{ minQty: baseMin, discountPercent: basePct }] : [];
      }
      const prevMaxQty = model.bulkDiscount.tiers.reduce((m, t) => Math.max(m, Number(t.minQty || 0)), 0);
      const prevMaxPct = model.bulkDiscount.tiers.reduce((m, t) => Math.max(m, Number(t.discountPercent || 0)), 40);
      const nextQty = prevMaxQty > 0 ? prevMaxQty + 5 : 5;
      const nextPct = Math.min(95, prevMaxQty > 0 ? prevMaxPct + 10 : 50);
      model.bulkDiscount.enabled = true;
      model.bulkDiscount.tiers.push({ minQty: nextQty, discountPercent: nextPct });
      const first = model.bulkDiscount.tiers[0];
      if (first) {
        model.bulkDiscount.minQty = first.minQty;
        model.bulkDiscount.discountPercent = first.discountPercent;
      }
      markDirty();
      renderProductsTab();
      return;
    }

    const bulkTierDel = target.closest('[data-bulk-tier-del]');
    if (bulkTierDel) {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, bulkTierDel);
      const row = bulkTierDel.closest('[data-bulk-tier-idx]');
      if (!model || !row || !model.bulkDiscount) return;
      if (!Array.isArray(model.bulkDiscount.tiers) || !model.bulkDiscount.tiers.length) {
        model.bulkDiscount.tiers = [{
          minQty: Number(model.bulkDiscount.minQty || 10),
          discountPercent: Number(model.bulkDiscount.discountPercent ?? 50),
        }];
      }
      model.bulkDiscount.tiers.splice(Number(row.dataset.bulkTierIdx), 1);
      const first = model.bulkDiscount.tiers[0];
      model.bulkDiscount.minQty = first ? first.minQty : 10;
      model.bulkDiscount.discountPercent = first ? first.discountPercent : 0;
      markDirty();
      renderProductsTab();
      return;
    }

    if (target.id === 'btn-apply-bulk-all') {
      const p = getSelectedProduct();
      const model = getEditableScopeModel(p, target);
      if (!model) return;
      const normalized = store.normalizeBulkDiscount(model.bulkDiscount || { enabled: true, tiers: [{ minQty: 10, discountPercent: 50 }] });
      const bd = {
        enabled: model.bulkDiscount?.enabled !== false && normalized.tiers.length > 0,
        minQty: normalized.minQty,
        discountPercent: normalized.tiers[0]?.discountPercent ?? 0,
        label: String(model.bulkDiscount?.label || ''),
        tiers: normalized.tiers,
      };
      data.products.forEach((prod) => {
        prod.bulkDiscount = store.clone(bd);
        if (Array.isArray(prod.variants)) {
          prod.variants.forEach((v) => { v.bulkDiscount = store.clone(bd); });
        }
      });
      markDirty();
      const summary = bd.tiers.map((t) => `${t.minQty}+→${t.discountPercent}%`).join(', ') || 'disabled';
      showToast(`Applied bulk tiers (${summary}) to all ${data.products.length} products.`);
      return;
    }

    if (target.id === 'btn-goto-suggestions') {
      activeTab = 'suggestions';
      renderActiveTab();
      return;
    }

    const editSuggProd = target.closest('[data-sugg-edit-prod]');
    if (editSuggProd) {
      selectedProductId = editSuggProd.dataset.suggEditProd;
      activeTab = 'products';
      renderActiveTab();
      return;
    }

    if (target.id === 'btn-add-suggestion') {
      const rules = ensureSuggestionsArr();
      let n = rules.length + 1;
      let id = `sg-rule-${n}`;
      while (rules.some((r) => r.id === id)) {
        n += 1;
        id = `sg-rule-${n}`;
      }
      rules.push({
        id,
        active: true,
        productId: (data.products[0] && data.products[0].id) || '',
        variant: '',
        matchMode: 'all',
        triggerProductIds: [],
        minOrder: 500,
        rewardType: 'free',
        offerPrice: 29,
        headline: 'Cart Offer · Orders {min}+',
        upsellText: 'Add {remaining} more to make {min} above and get {product} FREE!',
        unlockedText: 'Cart reached {min}+ — get {product} FREE!',
      });
      markDirty();
      renderSuggestionsTab();
      return;
    }

    const suggCard = target.closest('[data-sugg-idx]');
    if (suggCard) {
      const idx = Number(suggCard.dataset.suggIdx);
      const rules = ensureSuggestionsArr();
      if (target.closest('[data-sugg-del]')) {
        rules.splice(idx, 1);
        markDirty();
        renderSuggestionsTab();
        return;
      }
      const moveSugg = target.closest('[data-sugg-move]');
      if (moveSugg) {
        const nextIdx = idx + Number(moveSugg.dataset.suggMove);
        if (nextIdx >= 0 && nextIdx < rules.length) {
          [rules[idx], rules[nextIdx]] = [rules[nextIdx], rules[idx]];
          markDirty();
          renderSuggestionsTab();
        }
        return;
      }
    }

    // Coupon add / delete
    if (target.id === 'btn-add-coupon') {
      data.coupons = Array.isArray(data.coupons) ? data.coupons : [];
      let n = data.coupons.length + 1;
      let code = `HALFTONE${n * 5}`;
      while (data.coupons.some((c) => String(c.code || '').toUpperCase() === code)) {
        n += 1;
        code = `HALFTONE${n * 5}`;
      }
      data.coupons.unshift({
        code,
        type: 'percent',
        value: 10,
        minOrder: 0,
        maxDiscount: 0,
        active: true,
        expiresAt: '',
        note: '',
      });
      markDirty();
      renderCouponsTab();
      return;
    }

    const couponCard = target.closest('[data-coupon-idx]');
    if (couponCard && target.closest('[data-coupon-del]')) {
      const idx = Number(couponCard.dataset.couponIdx);
      data.coupons.splice(idx, 1);
      markDirty();
      renderCouponsTab();
      return;
    }

    // Policy paragraphs
    const addPolP = target.closest('[data-policy-add-p]');
    if (addPolP) {
      const pol = data.infoContent[addPolP.dataset.policyAddP];
      if (!pol) return;
      pol.paragraphs = pol.paragraphs || [];
      pol.paragraphs.push('New policy paragraph.');
      markDirty();
      renderPoliciesTab();
      return;
    }

    const polPRow = target.closest('[data-pol-p-idx]');
    if (polPRow && target.closest('[data-pol-p-del]')) {
      const card = target.closest('[data-policy-key]');
      const pol = data.infoContent[card.dataset.policyKey];
      pol.paragraphs.splice(Number(polPRow.dataset.polPIdx), 1);
      markDirty();
      renderPoliciesTab();
    }
  });

  /* ------------------------------------------------------------------------
     Topbar, Navigation & Live Preview Events
     ------------------------------------------------------------------------ */
  $('ed-nav').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    activeTab = btn.dataset.tab;
    renderActiveTab();
  });

  $('btn-save-browser').addEventListener('click', saveToBrowser);
  $('btn-publish').addEventListener('click', publishToServer);

  const maintChkEl = $('chk-maintenance-mode');
  if (maintChkEl) {
    maintChkEl.addEventListener('change', () => {
      data.settings.maintenanceMode = maintChkEl.checked;
      markDirty();
      if (activeTab === 'settings') renderSettingsTab();
      showToast(
        maintChkEl.checked
          ? 'Maintenance mode ON — click "Publish to Website" to apply (checkout is blocked).'
          : 'Maintenance mode OFF — click "Publish to Website" to reopen the store.',
      );
    });
  }

  const qaChkEl = $('chk-qa-mode');
  if (qaChkEl) {
    qaChkEl.addEventListener('change', () => {
      data.settings.qaMode = qaChkEl.checked;
      markDirty();
      if (activeTab === 'settings') renderSettingsTab();
      showToast(
        qaChkEl.checked
          ? 'QA Mode ON — click "Publish to Website" to confirm checkout orders without payment gateway.'
          : 'Live Payment Mode ON — click "Publish to Website" to take real payments via Razorpay.',
      );
    });
  }

  // Backup / Export dropdown
  els.backupMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = els.backupMenu.hidden;
    els.backupMenu.hidden = !open;
    els.backupMenuBtn.setAttribute('aria-expanded', String(open));
  });

  document.addEventListener('click', () => {
    if (!els.backupMenu.hidden) {
      els.backupMenu.hidden = true;
      els.backupMenuBtn.setAttribute('aria-expanded', 'false');
    }
  });

  function updateStorageBadge(mode, env = currentEnvInfo) {
    if (env && typeof env === 'object') currentEnvInfo = env;
    const info = currentEnvInfo || {};
    const noteEl = $('ed-storage-note-text');
    const bannerEl = $('ed-env-banner');
    const publishBtn = $('btn-publish');

    if (publishBtn) {
      if (info.catalogReadOnly) {
        publishBtn.disabled = true;
        publishBtn.title = 'Live storefront catalog is read-only — edit on Staging and merge stag → master in Git.';
        publishBtn.textContent = 'Live Read-Only';
      } else {
        publishBtn.disabled = false;
        publishBtn.textContent = info.siteRole === 'local'
          ? 'Save Locally'
          : (info.gitSync && info.gitSync.enabled ? 'Publish & Commit to stag' : 'Publish to Website');
      }
    }

    if (bannerEl) {
      if (info.siteRole === 'local') {
        bannerEl.hidden = false;
        bannerEl.className = 'ed-env-banner is-local';
        bannerEl.innerHTML = '<strong>LOCAL SANDBOX (<code>' + esc(info.dataDirName || '.local-data') + '/</code>):</strong> Any products, blogs, or images edited here stay <strong>on your computer only</strong> and will NOT be committed or pushed to Staging/Live.';
      } else if (info.catalogReadOnly) {
        bannerEl.hidden = false;
        bannerEl.className = 'ed-env-banner is-live';
        bannerEl.innerHTML = '<strong>LIVE ENVIRONMENT (Read-Only Catalog):</strong> Live storefront data can only be changed on <strong>Staging</strong> and deployed by merging <code>stag → master</code> in Git. Orders (OMS) &amp; Customers (CRM) remain active on Live.';
      } else if (info.siteRole === 'staging') {
        bannerEl.hidden = false;
        bannerEl.className = 'ed-env-banner is-staging';
        if (info.gitSync && info.gitSync.enabled) {
          bannerEl.innerHTML = '<strong>STAGING (Single Source of Truth):</strong> Clicking <em>Publish &amp; Commit to stag</em> updates Staging and commits <code>data/store-data.json</code> to Git branch <code>' + esc(info.gitSync.branch || 'stag') + '</code>. Merge <code>stag → master</code> on GitHub to deploy to Live.';
        } else {
          bannerEl.innerHTML = '<strong>STAGING:</strong> Saved to Staging server storage. Add <code>GITHUB_TOKEN</code> in Hostinger Staging env vars to auto-commit <code>data/store-data.json</code> to branch <code>stag</code>, or use <em>Export Seed data/store-data.json</em>.';
        }
      } else {
        bannerEl.hidden = true;
      }
    }

    if (!noteEl) return;
    if (info.siteRole === 'local') {
      noteEl.innerHTML = '<strong>Storage: Local Sandbox (<code>' + esc(info.dataDirName || '.local-data') + '/</code>)</strong> — Isolated &amp; gitignored so feature commits never overwrite Staging. Run <code>npm run pull-staging</code> to refresh local sandbox from Staging.';
    } else if (info.catalogReadOnly) {
      noteEl.innerHTML = '<strong>Storage: Live MySQL (Read-Only Catalog)</strong> — Catalog syncs from deployed Git <code>data/store-data.json</code> on merge to <code>master</code> while OMS &amp; CRM stay safe in MySQL.';
    } else if (mode === 'mysql') {
      noteEl.innerHTML = '<strong>Storage: Live MySQL</strong> — Published edits, OMS orders, CRM &amp; uploads stay saved across deploys.';
    } else if (info.gitSync && info.gitSync.enabled) {
      noteEl.innerHTML = '<strong>Storage: Staging -> Git (<code>' + esc(info.gitSync.branch || 'stag') + '</code>)</strong> — Every publish commits <code>data/store-data.json</code> + uploads cleanly for PR review into <code>master</code>.';
    } else {
      noteEl.innerHTML = '<strong>Storage: JSON (<code>' + esc(info.dataDirName || 'data') + '/</code>)</strong> — Configure <code>GITHUB_TOKEN</code> on Staging to auto-commit published changes to <code>stag</code>.';
    }
  }

  async function refreshStorageStatus() {
    try {
      const res = await fetch('/api/admin/store-data', { credentials: 'same-origin' });
      const out = await res.json().catch(() => null);
      if (res.ok && out?.storageMode) {
        updateStorageBadge(out.storageMode, out.environment);
      }
    } catch {
      /* ignore */
    }
  }

  $('btn-export-json').addEventListener('click', () => {
    downloadFile('halftoned-backup.json', JSON.stringify(data, null, 2), 'application/json;charset=utf-8');
    showToast('Exported storefront JSON backup.');
  });

  if ($('btn-export-seed-json')) {
    $('btn-export-seed-json').addEventListener('click', () => {
      const normalized = store.normalizeData(data);
      downloadFile('store-data.json', `${JSON.stringify(normalized, null, 2)}\n`, 'application/json;charset=utf-8');
      showToast('Exported store-data.json ready for data/store-data.json.');
    });
  }

  if ($('btn-export-full-snapshot')) {
    $('btn-export-full-snapshot').addEventListener('click', async () => {
      try {
        showToast('Preparing full snapshot…');
        const res = await fetch('/api/admin/sync/snapshot', { credentials: 'same-origin' });
        const out = await res.json().catch(() => null);
        if (!res.ok || !out?.ok) throw new Error(out?.error || `HTTP ${res.status}`);
        const stamp = new Date().toISOString().slice(0, 10);
        downloadFile(`halftoned-full-snapshot-${stamp}.json`, JSON.stringify(out, null, 2), 'application/json;charset=utf-8');
        showToast(`Downloaded full snapshot (${(out.orders || []).length} orders, ${(out.crm?.customers || []).length} CRM contacts).`);
      } catch (err) {
        showToast(`Snapshot failed: ${err.message || 'unknown error'}`);
      }
    });
  }

  $('btn-import-json').addEventListener('click', () => {
    els.jsonImportInput.value = '';
    els.jsonImportInput.click();
  });

  els.jsonImportInput.addEventListener('change', () => {
    const file = els.jsonImportInput.files && els.jsonImportInput.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (parsed && typeof parsed === 'object' && parsed.storeData && (Array.isArray(parsed.orders) || parsed.crm)) {
          if (!confirm(`Restore full snapshot (${(parsed.orders || []).length} OMS orders + CRM + Storefront)? This updates server data cleanly.`)) return;
          const res = await fetch('/api/admin/sync/import', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(parsed),
          });
          const out = await res.json().catch(() => null);
          if (!res.ok || !out?.ok) throw new Error(out?.error || `HTTP ${res.status}`);
          data = store.normalizeData(out.storeData);
          selectedProductId = data.products[0] ? data.products[0].id : null;
          dirty = false;
          updateStorageBadge(out.storageMode, out.environment);
          updateStatusUI();
          renderActiveTab();
          const gs = out.gitSync;
          if (gs && gs.enabled && gs.synced && !gs.skipped) {
            showToast(`Snapshot restored & committed to ${gs.branch} (${gs.shortSha})!`);
          } else {
            showToast(`Snapshot restored (${out.importedOrders || 0} orders imported)!`);
          }
          return;
        }
        data = store.normalizeData(parsed);
        selectedProductId = data.products[0] ? data.products[0].id : null;
        markDirty();
        renderActiveTab();
        showToast('Imported JSON backup! Click Publish to Website to apply.');
      } catch (err) {
        showToast(err?.message || 'Invalid JSON backup file.');
      }
    };
    reader.readAsText(file);
  });

  $('btn-reset-defaults').addEventListener('click', () => {
    if (!confirm('Discard your unpublished draft and reload the version currently live on the website?')) return;
    data = store.reset();
    dirty = false;
    selectedProductId = data.products[0] ? data.products[0].id : null;
    renderActiveTab();
    updateStatusUI();
    postPreviewData();
    showToast('Draft discarded — showing the published version.');
  });

  // Live preview split pane
  function setPreviewOpen(open) {
    previewOpen = open;
    els.shell.classList.toggle('has-preview', open);
    els.previewPane.hidden = !open;
    els.togglePreviewBtn.setAttribute('aria-pressed', String(open));
    if (open && (!els.previewFrame.getAttribute('src') || els.previewFrame.getAttribute('src') === 'about:blank')) {
      els.previewFrame.src = previewSrc;
    } else if (open) {
      postPreviewData();
    }
  }

  els.togglePreviewBtn.addEventListener('click', () => setPreviewOpen(!previewOpen));
  $('btn-close-preview').addEventListener('click', () => setPreviewOpen(false));
  $('btn-refresh-preview').addEventListener('click', () => {
    els.previewFrame.src = previewSrc;
  });

  els.previewPane.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-preview-src]');
    if (!tab) return;
    previewSrc = tab.dataset.previewSrc;
    els.previewPane.querySelectorAll('[data-preview-src]').forEach((b) => {
      b.classList.toggle('is-active', b === tab);
    });
    els.previewFrame.src = previewSrc;
  });

  els.previewFrame.addEventListener('load', () => {
    postPreviewData();
  });

  // Keyboard shortcut Ctrl+S / Cmd+S to save in browser
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveToBrowser();
    }
  });

  window.addEventListener('beforeunload', (e) => {
    const maintChk = $('chk-maintenance-mode');
    const maintWrap = $('ed-maint-toggle');
    const maintState = $('ed-maint-state');
    const maintOn = Boolean(data.settings && data.settings.maintenanceMode);
    if (maintChk) maintChk.checked = maintOn;
    if (maintWrap) maintWrap.classList.toggle('is-on', maintOn);
    if (maintState) maintState.textContent = maintOn ? 'ON' : 'OFF';

    const qaChk = $('chk-qa-mode');
    const qaWrap = $('ed-qa-toggle');
    const qaState = $('ed-qa-state');
    const qaOn = Boolean(data.settings && data.settings.qaMode);
    if (qaChk) qaChk.checked = qaOn;
    if (qaWrap) qaWrap.classList.toggle('is-on', qaOn);
    if (qaState) qaState.textContent = qaOn ? 'ON' : 'OFF';

    if (dirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  /* ------------------------------------------------------------------------
     Init
     ------------------------------------------------------------------------ */
  renderActiveTab();
  refreshStorageStatus();
})();
