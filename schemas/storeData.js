import { z } from 'zod';

const variantSchema = z.looseObject({
  label: z.string().trim().min(1, 'Variant option label is required').max(120),
  price: z.coerce.number().min(0).max(10_000_000),
  compareAtPrice: z.coerce.number().min(0).max(10_000_000).optional(),
  costPrice: z.coerce.number().min(0).max(10_000_000).optional(),
  sku: z.string().trim().max(80).optional(),
  image: z
    .looseObject({
      id: z.string().trim().max(500).optional(),
      alt: z.string().trim().max(200).optional(),
      caption: z.string().trim().max(200).optional(),
    })
    .optional(),
  isDefault: z.boolean().optional(),
});

const bulkDiscountSchema = z.looseObject({
  enabled: z.boolean().optional(),
  minQty: z.coerce.number().int().min(2).max(10_000).optional(),
  discountPercent: z.coerce.number().min(0).max(99).optional(),
  label: z.string().trim().max(200).optional(),
});

const productSchema = z.looseObject({
  id: z.string().trim().min(1).max(120).regex(/^[A-Za-z0-9_-]+$/, 'Product IDs may only contain letters, numbers, - and _'),
  name: z.string().max(200),
  mode: z.string().max(60),
  price: z.coerce.number().min(0).max(10_000_000),
  compareAtPrice: z.coerce.number().min(0).max(10_000_000).optional(),
  showCompareAtPrice: z.boolean().optional(),
  offerTag: z.string().trim().max(80).optional(),
  showOfferTag: z.boolean().optional(),
  bulkDiscount: bulkDiscountSchema.optional(),
  costPrice: z.coerce.number().min(0).max(10_000_000).optional(),
  variantLabel: z.string().max(120).optional(),
  variants: z.array(variantSchema).max(50).optional(),
});

const couponSchema = z.looseObject({
  code: z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/, 'Coupon codes may only contain letters, numbers, - and _'),
  type: z.enum(['percent', 'fixed']).default('percent'),
  value: z.coerce.number().min(0).max(1_000_000),
  minOrder: z.coerce.number().min(0).max(10_000_000).optional(),
  maxDiscount: z.coerce.number().min(0).max(10_000_000).optional(),
  active: z.boolean().optional(),
  expiresAt: z.string().max(20).optional(),
  note: z.string().max(200).optional(),
});

const freeGiftSchema = z.looseObject({
  enabled: z.boolean().optional(),
  minOrder: z.coerce.number().min(0).max(10_000_000).optional(),
  productId: z.string().trim().max(120).optional(),
  headline: z.string().trim().max(200).optional(),
  upsellText: z.string().trim().max(300).optional(),
  unlockedText: z.string().trim().max(300).optional(),
});

const cartSuggestionRuleSchema = z.looseObject({
  id: z.string().trim().min(1).max(120).regex(/^[A-Za-z0-9_-]+$/, 'Rule IDs may only contain letters, numbers, - and _'),
  active: z.boolean().optional(),
  productId: z.string().trim().max(120).optional(),
  variant: z.string().trim().max(120).optional(),
  matchMode: z.enum(['all', 'selected']).optional(),
  triggerProductIds: z.array(z.string().trim().max(120)).max(200).optional(),
  minOrder: z.coerce.number().min(0).max(10_000_000).optional(),
  rewardType: z.enum(['free', 'discounted']).optional(),
  offerPrice: z.coerce.number().min(0).max(10_000_000).optional(),
  headline: z.string().trim().max(200).optional(),
  upsellText: z.string().trim().max(300).optional(),
  unlockedText: z.string().trim().max(300).optional(),
});

export const storeDataSchema = z
  .looseObject({
    settings: z.looseObject({
      brandName: z.string().max(120).optional(),
      email: z.string().max(200).optional(),
      orderNotifyEmail: z.string().max(200).optional(),
      maintenanceMode: z.boolean().optional(),
      qaMode: z.boolean().optional(),
      shippingFee: z.coerce.number().min(0).max(100_000).optional(),
      freeShippingThreshold: z.coerce.number().min(0).max(10_000_000).optional(),
      visibleModes: z.enum(['both', 'hand-crafted', 'tech-crafted']).optional(),
    }),
    announcement: z.looseObject({}).optional(),
    homeSections: z.looseObject({}).optional(),
    modes: z.record(z.string(), z.looseObject({})),
    categories: z.record(z.string(), z.looseObject({})),
    products: z.array(productSchema).max(1000),
    coupons: z.array(couponSchema).max(200).optional(),
    cartSuggestions: z.array(cartSuggestionRuleSchema).max(100).optional(),
    freeGift: freeGiftSchema.optional(),
    infoContent: z.looseObject({}).optional(),
  })
  .superRefine((data, ctx) => {
    const seen = new Set();
    data.products.forEach((p, i) => {
      if (seen.has(p.id)) {
        ctx.addIssue({ code: 'custom', path: ['products', i, 'id'], message: `Duplicate product ID "${p.id}"` });
      }
      seen.add(p.id);
      const seenVars = new Set();
      (p.variants || []).forEach((v, vi) => {
        const key = String(v.label || '').trim().toLowerCase();
        if (seenVars.has(key)) {
          ctx.addIssue({
            code: 'custom',
            path: ['products', i, 'variants', vi, 'label'],
            message: `Duplicate variant option "${v.label}" on product "${p.name || p.id}"`,
          });
        }
        seenVars.add(key);
      });
    });
    const seenCoupons = new Set();
    (data.coupons || []).forEach((c, i) => {
      const code = c.code.toUpperCase();
      if (seenCoupons.has(code)) {
        ctx.addIssue({ code: 'custom', path: ['coupons', i, 'code'], message: `Duplicate coupon code "${code}"` });
      }
      seenCoupons.add(code);
    });
  });
