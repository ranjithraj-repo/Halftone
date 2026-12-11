import { z } from 'zod';

const MSG_CART_EMPTY = 'Your cart is empty.';
const MSG_NO_CUSTOMER = 'Please enter your shipping details.';
const MSG_BAD_ITEM = 'Invalid product or quantity in cart. Please refresh and try again.';
const MSG_BAD_FIELDS = 'Please fill in all required shipping fields (valid email, 10+ digit phone, and 6-digit PIN code).';

const required = (max) => z.string(MSG_BAD_FIELDS).trim().min(1, MSG_BAD_FIELDS).max(max, MSG_BAD_FIELDS);

const itemSchema = z.object(
  {
    productId: z.string(MSG_BAD_ITEM).trim().min(1, MSG_BAD_ITEM).max(120, MSG_BAD_ITEM),
    quantity: z.coerce.number(MSG_BAD_ITEM).int(MSG_BAD_ITEM).min(1, MSG_BAD_ITEM).max(99, MSG_BAD_ITEM),
    color: z.string().trim().max(120).optional().default('Standard'),
    texture: z.string().trim().max(120).optional().default('Standard Stock'),
    variant: z.string().trim().max(120).optional().default(''),
    isFreeGift: z.boolean().optional().default(false),
    isCartOffer: z.boolean().optional().default(false),
    offerRuleId: z.string().trim().max(120).optional().default(''),
  },
  MSG_BAD_ITEM,
);

const customerSchema = z.object(
  {
    name: required(120),
    phone: z
      .string(MSG_BAD_FIELDS)
      .transform((s) => s.replace(/\s+/g, ''))
      .pipe(z.string().min(10, MSG_BAD_FIELDS).max(20, MSG_BAD_FIELDS).regex(/^\+?[\d-]+$/, MSG_BAD_FIELDS)),
    email: z.string(MSG_BAD_FIELDS).trim().max(254, MSG_BAD_FIELDS).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, MSG_BAD_FIELDS),
    address: required(500),
    city: required(100),
    state: required(100),
    pincode: z.string(MSG_BAD_FIELDS).trim().regex(/^\d{6}$/, MSG_BAD_FIELDS),
    notes: z.string().trim().max(1000).optional().default(''),
  },
  MSG_NO_CUSTOMER,
);

export const createOrderSchema = z.object({
  items: z.array(itemSchema, MSG_CART_EMPTY).min(1, MSG_CART_EMPTY).max(50, MSG_BAD_ITEM),
  customer: customerSchema,
  couponCode: z.string().trim().max(40).optional().default(''),
});

export const validateCouponSchema = z.object({
  code: z.string().trim().min(1, 'Please enter a coupon code.').max(40),
  subtotal: z.coerce.number().min(0).max(10_000_000),
});

export const newsletterSchema = z.object({
  email: z.string('Please enter a valid email address.').trim().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please enter a valid email address.'),
  name: z.string().trim().max(120).optional().default(''),
});

export const verifyPaymentSchema = z.object({
  razorpay_order_id: z.string().trim().min(1).max(100),
  razorpay_payment_id: z.string().trim().min(1).max(100),
  razorpay_signature: z.string().trim().min(1).max(200),
}, 'Missing Razorpay verification fields.');
