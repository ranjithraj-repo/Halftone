import crypto from 'node:crypto';

export function isClosedOrder(order) {
  if (!order) return true;
  if (order.trashed) return true;
  const f = String(order.fulfillment_status || '').toLowerCase();
  const s = String(order.status || '').toLowerCase();
  return s === 'cancelled' || s === 'refunded' || f === 'cancelled';
}

export function getOrderItemKey(item, catalog = new Map()) {
  const pid = String(item?.productId || '').trim();
  if (pid && pid !== 'custom' && catalog.has(pid)) {
    return `product:${pid}`;
  }
  const customName = String(item?.name || pid || 'Custom Item').trim().toLowerCase() || 'item';
  return `custom:${customName}`;
}

export function getItemStagingCounts(order, item) {
  const qty = Math.max(1, Math.round(Number(item?.quantity) || 1));
  const processedQty = Math.min(qty, Math.max(0, Math.round(Number(item?.processed_qty) || 0)));
  const pendingQty = order?.staged && !isClosedOrder(order) ? Math.max(0, qty - processedQty) : 0;
  return { qty, processedQty, pendingQty };
}

export function getOrderStagingCounts(order) {
  const items = Array.isArray(order?.items) ? order.items : [];
  let totalQty = 0;
  let processedQty = 0;
  let pendingQty = 0;
  for (const item of items) {
    const counts = getItemStagingCounts(order, item);
    totalQty += counts.qty;
    processedQty += counts.processedQty;
    pendingQty += counts.pendingQty;
  }
  return { totalQty, processedQty, pendingQty };
}

function getLeadImageObj(product) {
  if (!product) return null;
  if (product.productType === 'variants' && Array.isArray(product.variants)) {
    const vars = product.variants.filter((v) => v && String(v.label || '').trim());
    const def = vars.find((v) => v.isDefault) || vars[0];
    if (def) {
      if (def.useCustomThumbnail === true && def.thumbnailImage?.id) return def.thumbnailImage;
      if (Array.isArray(def.images) && def.images[0]?.id) return def.images[0];
      if (def.image?.id) return def.image;
    }
  }
  if (product.useCustomThumbnail === true && product.thumbnailImage?.id) return product.thumbnailImage;
  return Array.isArray(product.images) && product.images[0]?.id ? product.images[0] : null;
}

function accumulateSpec(map, item, addQty) {
  if (addQty <= 0) return;
  const variant = String(item?.variant || '').trim();
  const color = String(item?.color || 'Standard').trim() || 'Standard';
  const texture = String(item?.texture || 'Standard Stock').trim() || 'Standard Stock';
  const specKey = [variant, color, texture].join(' | ');
  const prev = map.get(specKey);
  if (prev) {
    prev.qty += addQty;
  } else {
    map.set(specKey, { specKey, variant, color, texture, qty: addQty });
  }
}

function accumulateOrderRef(map, order, addQty) {
  if (addQty <= 0) return;
  const receipt = String(order.receipt || '');
  const prev = map.get(receipt);
  const c = order.customer || {};
  if (prev) {
    prev.qty += addQty;
  } else {
    map.set(receipt, {
      receipt,
      customerName: String(c.name || 'Customer'),
      fulfillment_status: String(order.fulfillment_status || 'new'),
      qty: addQty,
      notes: String(order.admin_notes || c.notes || '').trim(),
    });
  }
}

export function buildStagingSnapshot(orders = [], storeData = {}, stagingData = { batches: [] }) {
  const catalogList = Array.isArray(storeData?.products) ? storeData.products : [];
  const catalog = new Map(catalogList.filter((p) => p?.id).map((p) => [String(p.id), p]));
  const modes = storeData?.modes || {};
  const categories = storeData?.categories || {};

  const buckets = new Map();

  catalogList.forEach((p, idx) => {
    if (!p?.id) return;
    const key = `product:${p.id}`;
    buckets.set(key, {
      key,
      catalogIndex: idx,
      isCatalogProduct: true,
      productId: String(p.id),
      name: String(p.name || p.id),
      sku: String(p.sku || ''),
      mode: String(p.mode || ''),
      modeLabel: String(modes[p.mode]?.label || p.mode || ''),
      category: String(p.category || ''),
      categoryLabel: String(categories[p.category]?.label || p.category || ''),
      soldOut: Boolean(p.soldOut),
      launchingSoon: Boolean(p.launchingSoon),
      image: getLeadImageObj(p),
      stagedQty: 0,
      processedQty: 0,
      stagedSpecsMap: new Map(),
      stagedOrdersMap: new Map(),
      processedSpecsMap: new Map(),
      processedOrdersMap: new Map(),
    });
  });

  const activeStagedOrders = new Set();
  const stagedOrdersWithPending = new Set();
  let unstagedOpenOrdersCount = 0;

  for (const order of orders) {
    if (!order || order.trashed) continue;
    const closed = isClosedOrder(order);
    const f = String(order.fulfillment_status || 'new');
    if (!closed && !order.staged && ['new', 'confirmed', 'printing', 'packed'].includes(f)) {
      unstagedOpenOrdersCount += 1;
    }
    if (order.staged && !closed) {
      activeStagedOrders.add(order.receipt);
    }

    const items = Array.isArray(order.items) ? order.items : [];
    for (const item of items) {
      if (!item) continue;
      const { processedQty, pendingQty } = getItemStagingCounts(order, item);
      const key = getOrderItemKey(item, catalog);

      if (!buckets.has(key)) {
        if (pendingQty <= 0 && processedQty <= 0) continue;
        buckets.set(key, {
          key,
          catalogIndex: 10_000 + buckets.size,
          isCatalogProduct: false,
          productId: String(item.productId || 'custom'),
          name: String(item.name || 'Custom Item'),
          sku: String(item.sku || ''),
          mode: '',
          modeLabel: String(item.modeLabel || 'Custom'),
          category: 'custom',
          categoryLabel: 'Custom',
          soldOut: false,
          image: null,
          stagedQty: 0,
          processedQty: 0,
          stagedSpecsMap: new Map(),
          stagedOrdersMap: new Map(),
          processedSpecsMap: new Map(),
          processedOrdersMap: new Map(),
        });
      }

      const b = buckets.get(key);
      if (pendingQty > 0) {
        b.stagedQty += pendingQty;
        stagedOrdersWithPending.add(order.receipt);
        accumulateSpec(b.stagedSpecsMap, item, pendingQty);
        accumulateOrderRef(b.stagedOrdersMap, order, pendingQty);
      }
      if (processedQty > 0) {
        b.processedQty += processedQty;
        accumulateSpec(b.processedSpecsMap, item, processedQty);
        accumulateOrderRef(b.processedOrdersMap, order, processedQty);
      }
    }
  }

  const products = [...buckets.values()]
    .map((b) => ({
      key: b.key,
      catalogIndex: b.catalogIndex,
      isCatalogProduct: b.isCatalogProduct,
      productId: b.productId,
      name: b.name,
      sku: b.sku,
      mode: b.mode,
      modeLabel: b.modeLabel,
      category: b.category,
      categoryLabel: b.categoryLabel,
      soldOut: b.soldOut,
      launchingSoon: b.launchingSoon,
      image: b.image,
      stagedQty: b.stagedQty,
      processedQty: b.processedQty,
      stagedSpecs: [...b.stagedSpecsMap.values()].sort((a, z) => z.qty - a.qty),
      stagedOrders: [...b.stagedOrdersMap.values()],
      processedSpecs: [...b.processedSpecsMap.values()].sort((a, z) => z.qty - a.qty),
      processedOrders: [...b.processedOrdersMap.values()],
    }))
    .sort((a, z) => {
      if ((a.stagedQty > 0) !== (z.stagedQty > 0)) return a.stagedQty > 0 ? -1 : 1;
      if (a.stagedQty !== z.stagedQty && (a.stagedQty > 0 || z.stagedQty > 0)) return z.stagedQty - a.stagedQty;
      return a.catalogIndex - z.catalogIndex;
    });

  const batches = Array.isArray(stagingData?.batches) ? stagingData.batches : [];
  const todayStr = new Date().toISOString().slice(0, 10);
  const todayProcessedUnits = batches
    .filter((b) => String(b.createdAt || '').slice(0, 10) === todayStr)
    .reduce((sum, b) => sum + Math.max(0, Number(b.totalQty) || 0), 0);

  return {
    summary: {
      pendingUnits: products.reduce((sum, p) => sum + p.stagedQty, 0),
      pendingProductsCount: products.filter((p) => p.stagedQty > 0).length,
      totalCatalogProductsCount: catalogList.length,
      stagedOrdersCount: stagedOrdersWithPending.size,
      totalStagedOrdersCount: activeStagedOrders.size,
      unstagedOpenOrdersCount,
      processedUnits: products.reduce((sum, p) => sum + p.processedQty, 0),
      processedProductsCount: products.filter((p) => p.processedQty > 0).length,
      batchesCount: batches.length,
      todayProcessedUnits,
    },
    products,
    batches,
  };
}

export function allocateStagingProcess(orders = [], storeData = {}, selections = [], { markPrinting = false, note = '' } = {}) {
  const catalogList = Array.isArray(storeData?.products) ? storeData.products : [];
  const catalog = new Map(catalogList.filter((p) => p?.id).map((p) => [String(p.id), p]));

  const clonedOrders = new Map();
  const getMutableOrder = (order) => {
    if (!clonedOrders.has(order.receipt)) {
      clonedOrders.set(order.receipt, JSON.parse(JSON.stringify(order)));
    }
    return clonedOrders.get(order.receipt);
  };

  // FIFO chronological allocation (oldest orders printed first)
  const stagedOrders = orders
    .filter((o) => o && o.staged && !isClosedOrder(o))
    .slice()
    .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));

  const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const allocations = [];
  const touchedReceipts = new Set();

  for (const sel of selections) {
    const key = String(sel?.key || '').trim();
    if (!key) continue;

    let remainingWanted = sel.qty !== undefined ? Math.max(1, Math.round(Number(sel.qty) || 0)) : Infinity;

    for (const rawOrder of stagedOrders) {
      if (remainingWanted <= 0) break;
      const mutOrder = getMutableOrder(rawOrder);
      const items = Array.isArray(mutOrder.items) ? mutOrder.items : [];

      for (let i = 0; i < items.length; i += 1) {
        if (remainingWanted <= 0) break;
        const item = items[i];
        if (getOrderItemKey(item, catalog) !== key) continue;
        const { qty, processedQty, pendingQty } = getItemStagingCounts(mutOrder, item);
        if (pendingQty <= 0) continue;

        const allocQty = Math.min(pendingQty, remainingWanted);
        item.processed_qty = Math.min(qty, processedQty + allocQty);
        remainingWanted -= allocQty;
        touchedReceipts.add(mutOrder.receipt);

        allocations.push({
          receipt: mutOrder.receipt,
          itemIdx: i,
          productKey: key,
          productId: String(item.productId || 'custom'),
          name: String(item.name || 'Item'),
          sku: String(item.sku || ''),
          modeLabel: String(item.modeLabel || ''),
          variant: String(item.variant || ''),
          color: String(item.color || 'Standard'),
          texture: String(item.texture || 'Standard Stock'),
          qty: allocQty,
        });
      }
    }
  }

  if (!allocations.length) {
    return { ok: false, error: 'No pending staged quantities matched your selection.', modifiedOrders: [], batch: null };
  }

  const modifiedOrders = [];
  for (const receipt of touchedReceipts) {
    const order = clonedOrders.get(receipt);
    if (!order) continue;
    if (markPrinting && ['new', 'confirmed'].includes(String(order.fulfillment_status || '').toLowerCase())) {
      order.fulfillment_status = 'printing';
    }
    order.updated_at = now;
    modifiedOrders.push(order);
  }

  const batch = {
    id: `BATCH-${Date.now().toString(36).toUpperCase()}-${crypto.randomInt(100, 1000)}`,
    createdAt: now,
    totalQty: allocations.reduce((s, a) => s + a.qty, 0),
    note: String(note || '').trim(),
    allocations,
  };

  return { ok: true, modifiedOrders, batch };
}
