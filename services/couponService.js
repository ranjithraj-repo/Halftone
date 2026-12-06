/** Evaluates a coupon code against an INR subtotal and store catalog data. */
export function evaluateCoupon(rawCode, subtotal, storeData) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return { ok: false, error: 'Please enter a coupon code.' };

  const coupons = Array.isArray(storeData?.coupons) ? storeData.coupons : [];
  const coupon = coupons.find((c) => String(c?.code || '').trim().toUpperCase() === code);
  if (!coupon || coupon.active === false) {
    return { ok: false, error: 'Invalid or inactive coupon code.' };
  }

  if (coupon.expiresAt) {
    const today = new Date().toISOString().slice(0, 10);
    if (String(coupon.expiresAt).slice(0, 10) < today) {
      return { ok: false, error: `Coupon "${code}" has expired.` };
    }
  }

  const sub = Math.max(0, Math.round(Number(subtotal) || 0));
  const minOrder = Math.max(0, Math.round(Number(coupon.minOrder) || 0));
  if (sub < minOrder) {
    return { ok: false, error: `Minimum order of ₹${minOrder.toLocaleString('en-IN')} required for ${code}.` };
  }

  const type = coupon.type === 'fixed' ? 'fixed' : 'percent';
  const value = Math.max(0, Number(coupon.value) || 0);
  let discount = type === 'fixed' ? Math.round(value) : Math.round((sub * Math.min(100, value)) / 100);
  const maxDiscount = Math.max(0, Math.round(Number(coupon.maxDiscount) || 0));
  if (type === 'percent' && maxDiscount > 0) {
    discount = Math.min(discount, maxDiscount);
  }
  discount = Math.max(0, Math.min(sub, discount));

  return {
    ok: true,
    coupon: {
      code,
      type,
      value,
      minOrder,
      maxDiscount,
      note: String(coupon.note || ''),
    },
    discount,
  };
}
