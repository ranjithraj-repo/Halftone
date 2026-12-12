import { z } from 'zod';

export const PAYMENT_STATUSES = ['pending', 'paid', 'cod', 'refunded', 'cancelled'];
export const FULFILLMENT_STATUSES = ['new', 'confirmed', 'printing', 'packed', 'shipped', 'delivered', 'cancelled'];

const manualItemSchema = z.object({
  productId: z.string().trim().max(120).optional().default('custom'),
  name: z.string().trim().min(1, 'Item name is required.').max(200),
  sku: z.string().trim().max(80).optional().default(''),
  modeLabel: z.string().trim().max(80).optional().default(''),
  color: z.string().trim().max(120).optional().default('Standard'),
  texture: z.string().trim().max(120).optional().default('Standard Stock'),
  variant: z.string().trim().max(120).optional().default(''),
  quantity: z.coerce.number().int().min(1).max(999),
  price: z.coerce.number().min(0).max(10_000_000),
  costPrice: z.coerce.number().min(0).max(10_000_000).optional(),
});

const orderCustomerSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required.').max(120),
  phone: z.string().trim().max(30).optional().default(''),
  email: z.string().trim().max(254).optional().default(''),
  address: z.string().trim().max(500).optional().default(''),
  city: z.string().trim().max(100).optional().default(''),
  state: z.string().trim().max(100).optional().default(''),
  pincode: z.string().trim().max(20).optional().default(''),
  notes: z.string().trim().max(1000).optional().default(''),
});

export const createManualOrderSchema = z.object({
  source: z.string().trim().max(40).optional().default('manual'),
  status: z.enum(PAYMENT_STATUSES).optional().default('paid'),
  fulfillment_status: z.enum(FULFILLMENT_STATUSES).optional().default('confirmed'),
  couponCode: z.string().trim().max(40).optional().default(''),
  discount: z.coerce.number().min(0).max(10_000_000).optional(),
  shipping: z.coerce.number().min(0).max(100_000).optional(),
  cost: z.coerce.number().min(0).max(10_000_000).optional(),
  amount_received: z.coerce.number().min(0).max(10_000_000).optional(),
  admin_notes: z.string().trim().max(2000).optional().default(''),
  items: z.array(manualItemSchema).min(1, 'Add at least one item.').max(50),
  customer: orderCustomerSchema,
});

export const updateOmsOrderSchema = z.object({
  status: z.enum(PAYMENT_STATUSES).optional(),
  fulfillment_status: z.enum(FULFILLMENT_STATUSES).optional(),
  discount: z.coerce.number().min(0).max(10_000_000).optional(),
  shipping: z.coerce.number().min(0).max(100_000).optional(),
  total: z.coerce.number().min(0).max(10_000_000).optional(),
  cost: z.coerce.number().min(0).max(10_000_000).optional(),
  amount_received: z.coerce.number().min(0).max(10_000_000).optional(),
  coupon_code: z.string().trim().max(40).optional(),
  shiprocket_courier: z.string().trim().max(120).optional(),
  shiprocket_awb: z.string().trim().max(120).optional(),
  tracking_url: z.string().trim().max(500).optional(),
  admin_notes: z.string().trim().max(2000).optional(),
  customer: orderCustomerSchema.partial().optional(),
});

export const crmCustomerSchema = z.object({
  id: z.string().trim().max(80).optional(),
  name: z.string().trim().min(1, 'Customer name is required.').max(120),
  email: z.string().trim().max(254).optional().default(''),
  phone: z.string().trim().max(30).optional().default(''),
  address: z.string().trim().max(500).optional().default(''),
  city: z.string().trim().max(100).optional().default(''),
  state: z.string().trim().max(100).optional().default(''),
  pincode: z.string().trim().max(20).optional().default(''),
  subscribed: z.boolean().optional(),
  source: z.string().trim().max(40).optional(),
  tags: z.array(z.string().trim().max(40)).max(20).optional(),
  notes: z.string().trim().max(2000).optional().default(''),
});

export const newsletterCampaignSchema = z.object({
  subject: z.string().trim().min(1, 'Subject line is required.').max(200),
  body: z.string().trim().min(1, 'Newsletter message is required.').max(20_000),
  audience: z.enum(['subscribed', 'repeat', 'paid', 'all', 'custom']).default('subscribed'),
  recipientIds: z.array(z.string().trim().max(80)).max(500).optional().default([]),
});

export const orderBatchSchema = z.object({
  receipts: z.array(z.string().trim().min(1).max(80)).min(1, 'Select at least one order.').max(500),
});

export const toggleStageOrderSchema = z.object({
  staged: z.boolean().optional(),
});

export const processStagedItemsSchema = z.object({
  selections: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(200),
        qty: z.coerce.number().int().min(1).max(100_000).optional(),
      }),
    )
    .min(1, 'Select at least one staged product to move to Processed.')
    .max(200),
  markPrinting: z.boolean().optional(),
  note: z.string().trim().max(300).optional(),
});

export const revertProcessedProductSchema = z.object({
  key: z.string().trim().min(1).max(200),
});
