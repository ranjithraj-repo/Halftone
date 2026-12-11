import { getStoreData } from '../services/storeData.js';
import { detectImageSignature } from '../services/imageSignatures.js';
import { sendQuoteRequestEmail } from '../services/mailer.js';

/** POST /api/quote — submits a bulk/custom quote request (with optional image) to hello@halftoned.in. */
export async function submitQuoteRequest(req, res) {
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const name = String(b.name || '').trim().slice(0, 120);
  const phone = String(b.phone || '').trim().slice(0, 30);
  const email = String(b.email || '').trim().slice(0, 160);
  const org = String(b.org || '').trim().slice(0, 160);
  const qty = String(b.qty || '').trim().slice(0, 80);
  const productId = String(b.productId || '').trim().slice(0, 120);
  const customProduct = String(b.customProduct || '').trim().slice(0, 300);
  const notes = String(b.notes || '').trim().slice(0, 2000);

  if (!name) {
    return res.status(400).json({ ok: false, error: 'Please enter your name.' });
  }
  const phoneDigits = phone.replace(/\D/g, '');
  if (phoneDigits.length < 8) {
    return res.status(400).json({ ok: false, error: 'Please enter a valid contact phone number (at least 8 digits).' });
  }
  if (!qty) {
    return res.status(400).json({ ok: false, error: 'Please enter the quantity needed.' });
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
  }

  let attachment = null;
  if (req.file?.buffer) {
    const match = detectImageSignature(req.file.buffer);
    if (!match) {
      return res.status(415).json({ ok: false, error: 'Reference image must be JPG, PNG, WebP, AVIF, or GIF.' });
    }
    const baseName = String(req.file.originalname || `quote-ref.${match.ext}`)
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '') || `quote-ref.${match.ext}`;
    attachment = {
      filename: baseName.includes('.') ? baseName : `${baseName}.${match.ext}`,
      mimeType: match.mime,
      buffer: req.file.buffer,
    };
  }

  const storeData = await getStoreData();
  const catalogProd = Array.isArray(storeData?.products)
    ? storeData.products.find((p) => String(p.id) === productId)
    : null;
  const isCustom = productId === 'custom' || !catalogProd;
  if (isCustom && !customProduct) {
    return res.status(400).json({ ok: false, error: 'Please specify the custom product or select a product from the list.' });
  }

  const mailRes = await sendQuoteRequestEmail(
    {
      name,
      phone,
      email,
      org,
      qty,
      productType: isCustom ? 'custom' : 'catalog',
      productId: catalogProd ? catalogProd.id : 'custom',
      productName: catalogProd ? catalogProd.name : '',
      customProduct,
      notes,
      attachment,
    },
    storeData,
  );

  if (!mailRes.configured || mailRes.status !== 'sent') {
    return res.status(503).json({
      ok: false,
      error: mailRes.error || 'Unable to send quote email right now. Please message us on WhatsApp.',
    });
  }

  return res.status(201).json({
    ok: true,
    message: `Thank you, ${name}! Your quote request has been emailed to ${mailRes.to}.`,
  });
}
