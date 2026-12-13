/**
 * Shared catalog availability and tiered bulk-discount evaluation helpers
 * used across server order pricing and staging aggregation.
 */

export function getValidVariants(prod) {
  if (!prod || prod.productType === 'standalone') return [];
  return Array.isArray(prod.variants)
    ? prod.variants.filter((v) => v && String(v.label || '').trim())
    : [];
}

/**
 * Normalizes a single or multi-tier bulk discount config into sorted ascending tiers.
 * Backward compatible with legacy `{ enabled, minQty, discountPercent, label }`.
 */
export function normalizeBulkTiers(rawBd) {
  if (!rawBd || typeof rawBd !== 'object') return [];
  const rawList = Array.isArray(rawBd.tiers) && rawBd.tiers.length
    ? rawBd.tiers
    : (rawBd.minQty !== undefined || rawBd.discountPercent !== undefined
      ? [{ minQty: rawBd.minQty ?? 10, discountPercent: rawBd.discountPercent ?? 0 }]
      : []);

  const byMinQty = new Map();
  for (const row of rawList) {
    if (!row || typeof row !== 'object') continue;
    const minQty = Math.max(2, Math.min(10_000, Math.round(Number(row.minQty) || 0)));
    const pct = Math.min(99, Math.max(0, Number(row.discountPercent) || 0));
    if (pct <= 0) continue;
    const prev = byMinQty.get(minQty) || 0;
    if (pct > prev) byMinQty.set(minQty, pct);
  }

  return [...byMinQty.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([minQty, discountPercent]) => ({ minQty, discountPercent }));
}

export function evaluateBulkDiscountForQty(rawBd, baseUnitPrice, quantity = 1) {
  const tiers = normalizeBulkTiers(rawBd);
  const enabled = Boolean(rawBd && rawBd.enabled === true && tiers.length > 0);
  const qty = Math.max(1, Math.round(Number(quantity) || 1));

  if (!enabled) {
    return {
      enabled: false,
      applied: false,
      minQty: tiers[0]?.minQty || 10,
      discountPercent: 0,
      tiers,
      unitPrice: baseUnitPrice,
      label: String(rawBd?.label || '').trim(),
    };
  }

  let matched = null;
  for (const t of tiers) {
    if (qty >= t.minQty) matched = t;
  }

  const applied = Boolean(matched);
  const discountPercent = matched ? matched.discountPercent : 0;
  const minQty = matched ? matched.minQty : tiers[0].minQty;
  const unitPrice = applied && baseUnitPrice > 0
    ? Math.max(1, Math.round((baseUnitPrice * (100 - discountPercent)) / 100))
    : baseUnitPrice;

  return {
    enabled: true,
    applied,
    minQty,
    discountPercent,
    tiers,
    unitPrice,
    label: String(rawBd?.label || '').trim(),
  };
}

/**
 * Determines availability status for a product or selected variant:
 * 'sold_out' | 'launching_soon' | 'available'.
 */
export function getSelectionAvailability(prod, variant = null) {
  if (!prod) return 'available';
  const variants = getValidVariants(prod);

  if (prod.soldOut === true) return 'sold_out';
  if (variant && variant.soldOut === true) return 'sold_out';
  if (variants.length > 0 && variants.every((v) => v.soldOut === true)) return 'sold_out';

  if (prod.launchingSoon === true) return 'launching_soon';
  if (variant && variant.launchingSoon === true) return 'launching_soon';
  if (
    variants.length > 0
    && variants.every((v) => v.soldOut === true || v.launchingSoon === true)
    && variants.some((v) => v.launchingSoon === true)
  ) {
    return 'launching_soon';
  }

  return 'available';
}
