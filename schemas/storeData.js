import { z } from 'zod';

const productSchema = z.looseObject({
  id: z.string().trim().min(1).max(120).regex(/^[A-Za-z0-9_-]+$/, 'Product IDs may only contain letters, numbers, - and _'),
  name: z.string().max(200),
  mode: z.string().max(60),
  price: z.coerce.number().min(0).max(10_000_000),
});

export const storeDataSchema = z
  .looseObject({
    settings: z.looseObject({
      brandName: z.string().max(120).optional(),
      maintenanceMode: z.boolean().optional(),
      shippingFee: z.coerce.number().min(0).max(100_000).optional(),
    }),
    announcement: z.looseObject({}).optional(),
    homeSections: z.looseObject({}).optional(),
    modes: z.record(z.string(), z.looseObject({})),
    categories: z.record(z.string(), z.looseObject({})),
    products: z.array(productSchema).max(1000),
    infoContent: z.looseObject({}).optional(),
  })
  .superRefine((data, ctx) => {
    const seen = new Set();
    data.products.forEach((p, i) => {
      if (seen.has(p.id)) {
        ctx.addIssue({ code: 'custom', path: ['products', i, 'id'], message: `Duplicate product ID "${p.id}"` });
      }
      seen.add(p.id);
    });
  });
