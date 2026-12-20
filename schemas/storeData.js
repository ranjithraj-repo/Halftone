import { z } from 'zod';

const imageSchema = z.looseObject({
  id: z.string().trim().max(500).optional(),
  alt: z.string().trim().max(200).optional(),
  caption: z.string().trim().max(200).optional(),
});

const colorOptionSchema = z.looseObject({
  name: z.string().trim().max(120).optional(),
  primary: z.string().trim().max(40).optional(),
  accent: z.string().trim().max(40).optional(),
});

const shippingDimsSchema = z.looseObject({
  weightKg: z.coerce.number().min(0.05).max(1000).optional(),
  lengthCm: z.coerce.number().min(1).max(1000).optional(),
  breadthCm: z.coerce.number().min(1).max(1000).optional(),
  heightCm: z.coerce.number().min(0.5).max(1000).optional(),
});

const bulkTierSchema = z.looseObject({
  minQty: z.coerce.number().int().min(2).max(10_000),
  discountPercent: z.coerce.number().min(0).max(99),
});

const bulkDiscountSchema = z.looseObject({
  enabled: z.boolean().optional(),
  minQty: z.coerce.number().int().min(2).max(10_000).optional(),
  discountPercent: z.coerce.number().min(0).max(99).optional(),
  label: z.string().trim().max(200).optional(),
  tiers: z.array(bulkTierSchema).max(20).optional(),
});

const variantSchema = z.looseObject({
  label: z.string().trim().min(1, 'Variant option label is required').max(120),
  name: z.string().trim().max(200).optional(),
  price: z.coerce.number().min(0).max(10_000_000),
  compareAtPrice: z.coerce.number().min(0).max(10_000_000).optional(),
  showCompareAtPrice: z.boolean().optional(),
  offerTag: z.string().trim().max(80).optional(),
  showOfferTag: z.boolean().optional(),
  soldOut: z.boolean().optional(),
  launchingSoon: z.boolean().optional(),
  useCustomThumbnail: z.boolean().optional(),
  thumbnailImage: imageSchema.optional(),
  costPrice: z.coerce.number().min(0).max(10_000_000).optional(),
  sku: z.string().trim().max(80).optional(),
  badge: z.string().trim().max(120).optional(),
  shortDesc: z.string().max(1000).optional(),
  description: z.string().max(10_000).optional(),
  specs: z.array(z.array(z.string().max(500))).max(100).optional(),
  image: imageSchema.optional(),
  images: z.array(imageSchema).max(50).optional(),
  useCustomThumbnail: z.boolean().optional(),
  thumbnailImage: imageSchema.optional(),
  colors: z.array(colorOptionSchema).max(50).optional(),
  textures: z.array(z.string().max(200)).max(50).optional(),
  bulkDiscount: bulkDiscountSchema.optional(),
  shipping: shippingDimsSchema.optional(),
  isDefault: z.boolean().optional(),
});

const productSchema = z.looseObject({
  id: z.string().trim().min(1).max(120).regex(/^[A-Za-z0-9_-]+$/, 'Product IDs may only contain letters, numbers, - and _'),
  name: z.string().max(200),
  mode: z.string().max(60),
  productType: z.enum(['standalone', 'variants']).optional(),
  price: z.coerce.number().min(0).max(10_000_000),
  compareAtPrice: z.coerce.number().min(0).max(10_000_000).optional(),
  showCompareAtPrice: z.boolean().optional(),
  offerTag: z.string().trim().max(80).optional(),
  showOfferTag: z.boolean().optional(),
  soldOut: z.boolean().optional(),
  launchingSoon: z.boolean().optional(),
  useCustomThumbnail: z.boolean().optional(),
  thumbnailImage: imageSchema.optional(),
  bulkDiscount: bulkDiscountSchema.optional(),
  costPrice: z.coerce.number().min(0).max(10_000_000).optional(),
  variantLabel: z.string().max(120).optional(),
  variants: z.array(variantSchema).max(50).optional(),
  suggestedHeading: z.string().trim().max(120).optional(),
  suggestedProductIds: z.array(z.string().trim().max(120)).max(50).optional(),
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

const blogSettingsSchema = z.looseObject({
  showFooterCard: z.boolean().optional(),
  footerCardKicker: z.string().trim().max(120).optional(),
  footerCardTitle: z.string().trim().max(200).optional(),
  footerCardDesc: z.string().trim().max(600).optional(),
  footerCardImage: imageSchema.optional(),
  footerCardCtaLabel: z.string().trim().max(80).optional(),
  footerCardOpenInNewTab: z.boolean().optional(),
  footerCardExternalLabel: z.string().trim().max(80).optional(),
  footerCardExternalUrl: z.string().trim().max(500).optional(),
  pageKicker: z.string().trim().max(120).optional(),
  pageTitle: z.string().trim().max(200).optional(),
  pageDesc: z.string().trim().max(1000).optional(),
  showTopDiscussion: z.boolean().optional(),
  topDiscussionKicker: z.string().trim().max(120).optional(),
  topDiscussionTopic: z.string().trim().max(100).optional(),
  topDiscussionTitle: z.string().trim().max(240).optional(),
  topDiscussionSummary: z.string().trim().max(1500).optional(),
  topDiscussionPoints: z.array(z.string().trim().max(300)).max(12).optional(),
  topDiscussionAuthor: z.string().trim().max(120).optional(),
  topDiscussionDate: z.string().trim().max(60).optional(),
  topDiscussionPostId: z.string().trim().max(120).optional(),
  topDiscussionCtaLabel: z.string().trim().max(80).optional(),
  topDiscussionCtaHref: z.string().trim().max(500).optional(),
  showOnAbout: z.boolean().optional(),
  aboutKicker: z.string().trim().max(120).optional(),
  aboutHeading: z.string().trim().max(200).optional(),
  aboutDesc: z.string().trim().max(600).optional(),
});

const blogPostSchema = z.looseObject({
  id: z.string().trim().min(1).max(120).regex(/^[A-Za-z0-9_-]+$/, 'Blog slugs may only contain letters, numbers, - and _'),
  title: z.string().trim().min(1, 'Blog title is required').max(220),
  topic: z.string().trim().max(80).optional(),
  tags: z.array(z.string().trim().max(60)).max(20).optional(),
  excerpt: z.string().trim().max(1000).optional(),
  content: z.string().max(40_000).optional(),
  coverImage: imageSchema.optional(),
  author: z.string().trim().max(120).optional(),
  authorRole: z.string().trim().max(120).optional(),
  publishedAt: z.string().trim().max(60).optional(),
  readTime: z.string().trim().max(40).optional(),
  featured: z.boolean().optional(),
  topDiscussion: z.boolean().optional(),
  published: z.boolean().optional(),
  externalUrl: z.string().trim().max(500).optional(),
  relatedProductIds: z.array(z.string().trim().max(120)).max(20).optional(),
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
      showExplainer: z.boolean().optional(),
      showHowItsPacked: z.boolean().optional(),
    }),
    announcement: z.looseObject({}).optional(),
    homeSections: z.looseObject({}).optional(),
    blogSettings: blogSettingsSchema.optional(),
    blogs: z.array(blogPostSchema).max(500).optional(),
    packedGuide: z
      .looseObject({
        kicker: z.string().trim().max(120).optional(),
        title: z.string().trim().max(200).optional(),
        description: z.string().trim().max(1000).optional(),
        slides: z.array(imageSchema).max(20).optional(),
      })
      .optional(),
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
      const isVarMode = p.productType === 'variants';
      const varsList = Array.isArray(p.variants) ? p.variants : [];
      if (isVarMode && !varsList.length) {
        ctx.addIssue({
          code: 'custom',
          path: ['products', i, 'variants'],
          message: `Product "${p.name || p.id}" is set to Variants mode — add at least one variant or switch to Standalone.`,
        });
      }
      const seenVars = new Set();
      varsList.forEach((v, vi) => {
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
    const seenBlogs = new Set();
    (data.blogs || []).forEach((b, i) => {
      if (seenBlogs.has(b.id)) {
        ctx.addIssue({ code: 'custom', path: ['blogs', i, 'id'], message: `Duplicate blog slug "${b.id}"` });
      }
      seenBlogs.add(b.id);
    });
  });
