import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { config } from '../config/env.js';

let cachedLogoSvg = null;
function getLogoSvg() {
  if (cachedLogoSvg !== null) return cachedLogoSvg;
  try {
    const raw = fs.readFileSync(path.join(config.paths.publicDir, 'images', 'logo.svg'), 'utf8');
    cachedLogoSvg = raw.replace(/<\?xml[^?]*\?>\s*/i, '').trim();
  } catch {
    cachedLogoSvg = '';
  }
  return cachedLogoSvg;
}

let cachedLogoVector = null;
function getLogoVectorData() {
  if (cachedLogoVector !== null) return cachedLogoVector;
  const svg = getLogoSvg();
  const paths = [...svg.matchAll(/<path[^>]*\bd="([^"]+)"/gi)].map((m) => m[1]);
  const vbMatch = /viewBox="([^"]+)"/i.exec(svg);
  let width = 230.7;
  let height = 105.42;
  if (vbMatch) {
    const parts = vbMatch[1].trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      width = parts[2];
      height = parts[3];
    }
  }
  cachedLogoVector = { width, height, paths };
  return cachedLogoVector;
}

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

function formatDocDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return esc(iso);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function getPaymentBadge(order) {
  if (order.qa_mode || order.source === 'qa') return 'QA TEST';
  if (order.status === 'paid') return 'PREPAID';
  if (order.status === 'cod') return 'COD';
  if (order.status === 'refunded') return 'REFUNDED';
  if (order.status === 'cancelled') return 'CANCELLED';
  return 'PENDING';
}

function formatAddrLines(c = {}) {
  const street = String(c.address || '').trim();
  const cityState = [c.city, c.state].filter((v) => String(v || '').trim()).join(', ');
  const pin = String(c.pincode || '').trim();
  return { street, cityState, pin };
}

function buildA4InvoiceSection(order, storeData) {
  const s = storeData?.settings || {};
  const brand = String(s.brandName || 'Halftoned.in');
  const sellerLines = [s.addressLine1, s.addressLine2].filter(Boolean).map(esc).join('<br />');
  const sellerContacts = [s.whatsappNumber, s.email].filter(Boolean).map(esc).join(' · ');
  const c = order.customer || {};
  const { street, cityState, pin } = formatAddrLines(c);
  const items = Array.isArray(order.items) ? order.items : [];
  const logoSvg = getLogoSvg();
  const isQa = Boolean(order.qa_mode || order.source === 'qa');
  const amountReceived = Number(order.amount_received ?? (order.status === 'paid' ? order.total : 0)) || 0;

  return `
    <article class="doc-sheet doc-invoice">
      <header class="inv-head">
        <div class="inv-brand-block">
          ${logoSvg ? `<div class="inv-logo">${logoSvg}</div>` : ''}
          <div class="inv-brand-name">${esc(brand)}</div>
          ${sellerLines ? `<div class="inv-seller-meta">${sellerLines}</div>` : ''}
          ${sellerContacts ? `<div class="inv-seller-meta">${sellerContacts}</div>` : ''}
        </div>
        <div class="inv-title-block">
          <div class="inv-kicker">Tax / Order Invoice${isQa ? ' · QA Mode' : ''}</div>
          <h1 class="inv-heading">INVOICE</h1>
          <table class="inv-meta-table">
            <tr><th>Invoice / Order #</th><td><strong>${esc(order.receipt)}</strong></td></tr>
            <tr><th>Order Date</th><td>${esc(formatDocDate(order.paid_at || order.created_at))}</td></tr>
            <tr><th>Payment Status</th><td>${esc(getPaymentBadge(order))}</td></tr>
            ${order.razorpay_payment_id ? `<tr><th>Payment Ref</th><td>${esc(order.razorpay_payment_id)}</td></tr>` : ''}
          </table>
        </div>
      </header>

      <section class="inv-parties">
        <div class="inv-party-card">
          <div class="inv-label">Billed &amp; Delivered To</div>
          <div class="inv-party-name">${esc(c.name || 'Customer')}</div>
          ${street ? `<div>${esc(street)}</div>` : ''}
          ${cityState ? `<div>${esc(cityState)}${pin ? ` — <strong>${esc(pin)}</strong>` : ''}</div>` : (pin ? `<div>PIN: <strong>${esc(pin)}</strong></div>` : '')}
          ${c.phone ? `<div>Phone: ${esc(c.phone)}</div>` : ''}
          ${c.email ? `<div>Email: ${esc(c.email)}</div>` : ''}
        </div>
        <div class="inv-party-card">
          <div class="inv-label">Dispatch &amp; Summary</div>
          <div><strong>Fulfillment:</strong> ${esc((order.fulfillment_status || 'confirmed').toUpperCase())}</div>
          ${order.shiprocket_courier || order.shiprocket_awb
            ? `<div><strong>Courier:</strong> ${esc([order.shiprocket_courier, order.shiprocket_awb].filter(Boolean).join(' · '))}</div>`
            : '<div><strong>Craft Press:</strong> Umamaheswari Prints</div>'}
          ${order.coupon_code ? `<div><strong>Coupon Applied:</strong> ${esc(order.coupon_code)}</div>` : ''}
          ${c.notes ? `<div style="margin-top:6px"><strong>Customer Note:</strong> ${esc(c.notes)}</div>` : ''}
        </div>
      </section>

      <table class="inv-items">
        <thead>
          <tr>
            <th style="width:36px">#</th>
            <th>Description &amp; Specifications</th>
            <th class="is-center" style="width:62px">Qty</th>
            <th class="is-right" style="width:95px">Rate</th>
            <th class="is-right" style="width:105px">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${items.map((item, idx) => {
            const qty = Number(item.quantity) || 1;
            const rate = Number(item.price) || 0;
            const lineTotal = item.lineTotal ?? rate * qty;
            const specs = [item.modeLabel, item.variant, item.color, item.texture, item.sku].filter(Boolean).join(' · ');
            return `
              <tr>
                <td>${idx + 1}</td>
                <td>
                  <strong>${esc(item.name || 'Item')}</strong>
                  ${specs ? `<div class="inv-item-sub">${esc(specs)}</div>` : ''}
                </td>
                <td class="is-center">${qty}</td>
                <td class="is-right">${esc(inr(rate))}</td>
                <td class="is-right"><strong>${esc(inr(lineTotal))}</strong></td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>

      <div class="inv-totals-wrap">
        <table class="inv-totals">
          <tr><td>Subtotal</td><td>${esc(inr(order.subtotal))}</td></tr>
          ${Number(order.discount) > 0 ? `<tr><td>Discount${order.coupon_code ? ` (${esc(order.coupon_code)})` : ''}</td><td>−${esc(inr(order.discount))}</td></tr>` : ''}
          <tr><td>Shipping &amp; Packaging</td><td>${Number(order.shipping) > 0 ? esc(inr(order.shipping)) : 'Free'}</td></tr>
          <tr class="inv-grand-row"><td>Grand Total</td><td>${esc(inr(order.total))}</td></tr>
          <tr><td>Amount Paid</td><td>${esc(inr(amountReceived))}</td></tr>
        </table>
      </div>

      <footer class="inv-footer">
        <div>
          <strong>Thank you for choosing ${esc(brand)}.</strong><br />
          Every sheet is printed and finished at our Chennai workshop.
        </div>
        <div class="inv-sign">
          For ${esc(brand)}<br />
          <span>Computer-generated invoice</span>
        </div>
      </footer>
    </article>`;
}

function buildA6StickerSection(order, storeData) {
  const s = storeData?.settings || {};
  const brand = String(s.brandName || 'Halftoned.in');
  const fromLine = [s.addressLine1, s.addressLine2].filter(Boolean).map(esc).join(' · ');
  const fromPhone = String(s.whatsappNumber || '').trim();
  const c = order.customer || {};
  const { street, cityState, pin } = formatAddrLines(c);
  const items = Array.isArray(order.items) ? order.items : [];
  const totalQty = items.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0);
  const itemsBrief = items.map((i) => `${i.name || 'Item'}${i.variant ? ` (${i.variant})` : ''} ×${Number(i.quantity) || 1}`).join(', ');
  const logoSvg = getLogoSvg();
  const paymentTag = getPaymentBadge(order);

  return `
    <article class="doc-sheet doc-sticker">
      <header class="stk-head">
        <div class="stk-brand">
          ${logoSvg ? `<div class="stk-logo">${logoSvg}</div>` : ''}
          <div>
            <div class="stk-brand-name">${esc(brand)}</div>
            <div class="stk-sub">Dispatch Label</div>
          </div>
        </div>
        <div class="stk-order-box">
          <div class="stk-pay-badge">${esc(paymentTag)}</div>
          <div class="stk-receipt">${esc(order.receipt)}</div>
        </div>
      </header>

      <section class="stk-to-box">
        <div class="stk-section-tag">DELIVER TO</div>
        <div class="stk-cust-name">${esc(c.name || 'Customer')}</div>
        <div class="stk-addr">
          ${street ? `${esc(street)}<br />` : ''}
          ${cityState ? `${esc(cityState)}` : ''}
        </div>
        <div class="stk-pin-row">
          <div class="stk-pin">PIN: ${esc(pin || '—')}</div>
          <div class="stk-phone">Ph: ${esc(c.phone || '—')}</div>
        </div>
      </section>

      <section class="stk-meta-box">
        <div><strong>Contents (${totalQty}):</strong> ${esc(itemsBrief || 'Stationery')}</div>
        ${order.package && order.package.weight ? `<div><strong>Wt:</strong> ${esc(order.package.weight)} kg</div>` : ''}
        ${order.shiprocket_courier || order.shiprocket_awb
          ? `<div><strong>Courier:</strong> ${esc([order.shiprocket_courier, order.shiprocket_awb].filter(Boolean).join(' · '))}</div>`
          : ''}
      </section>

      <footer class="stk-from-box">
        <div>
          <div class="stk-section-tag">FROM (RETURN ADDRESS)</div>
          <div class="stk-from-text"><strong>${esc(brand)}</strong>${fromLine ? ` · ${fromLine}` : ''}</div>
          ${fromPhone ? `<div class="stk-from-text">Contact: ${esc(fromPhone)}</div>` : ''}
        </div>
        <div class="stk-care-tag">PAPER GOODS<br />DO NOT BEND</div>
      </footer>
    </article>`;
}

const PRINT_STYLES = `
  *, *::before, *::after { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #EAE6DD; color: #111111; font-family: Arial, Helvetica, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .print-toolbar { position: sticky; top: 0; z-index: 20; background: #111111; color: #F5F3EE; padding: 10px 18px; display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 13px; }
  .print-toolbar-meta { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .print-pill { border: 1px solid rgba(255,255,255,0.35); padding: 2px 8px; font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; }
  .print-toolbar-actions { display: flex; gap: 8px; }
  .print-btn { border: 1px solid #F5F3EE; background: transparent; color: #F5F3EE; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; }
  .print-btn.is-primary { background: #F5F3EE; color: #111111; }
  .doc-stack { padding: 20px; display: flex; flex-direction: column; align-items: center; gap: 20px; }
  .doc-sheet { background: #FFFFFF; border: 1px solid #C8C2B5; box-shadow: 0 4px 18px rgba(0,0,0,0.08); }

  /* A4 Invoice */
  .doc-invoice { width: 210mm; min-height: 270mm; padding: 14mm; display: flex; flex-direction: column; font-size: 10.5pt; line-height: 1.45; }
  .inv-head { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2px solid #111111; padding-bottom: 12px; margin-bottom: 14px; }
  .inv-logo svg { display: block; width: auto; height: 34px; }
  .inv-brand-name { font-size: 15pt; font-weight: 700; margin-top: 6px; }
  .inv-seller-meta { font-size: 9pt; color: #4A4842; margin-top: 2px; }
  .inv-title-block { text-align: right; }
  .inv-kicker { font-size: 8pt; letter-spacing: 0.1em; text-transform: uppercase; color: #55524B; }
  .inv-heading { margin: 2px 0 8px; font-size: 20pt; letter-spacing: 0.04em; }
  .inv-meta-table { margin-left: auto; border-collapse: collapse; font-size: 9pt; }
  .inv-meta-table th { text-align: right; padding: 2px 8px 2px 0; color: #55524B; font-weight: 600; }
  .inv-meta-table td { text-align: right; padding: 2px 0; }
  .inv-parties { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px; }
  .inv-party-card { border: 1px solid #D5CFC2; background: #FAF8F4; padding: 10px 12px; font-size: 9.5pt; }
  .inv-label { font-size: 8pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #55524B; margin-bottom: 5px; }
  .inv-party-name { font-size: 11pt; font-weight: 700; margin-bottom: 3px; }
  .inv-items { width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 9.5pt; }
  .inv-items th, .inv-items td { padding: 8px 8px; border-bottom: 1px solid #E1DCD0; text-align: left; vertical-align: top; }
  .inv-items th { border-top: 1.5px solid #111111; border-bottom: 1.5px solid #111111; font-size: 8pt; text-transform: uppercase; letter-spacing: 0.06em; color: #4A4842; background: #FAF8F4; }
  .inv-item-sub { font-size: 8.5pt; color: #55524B; margin-top: 2px; }
  .is-center { text-align: center !important; }
  .is-right { text-align: right !important; white-space: nowrap; }
  .inv-totals-wrap { display: flex; justify-content: flex-end; margin-bottom: 20px; }
  .inv-totals { width: 250px; border-collapse: collapse; font-size: 9.5pt; }
  .inv-totals td { padding: 5px 4px; border-bottom: 1px solid #EAE5D9; }
  .inv-totals td:last-child { text-align: right; font-weight: 600; }
  .inv-grand-row td { border-top: 2px solid #111111; border-bottom: 2px solid #111111; font-size: 11.5pt; font-weight: 700; padding: 7px 4px; }
  .inv-footer { margin-top: auto; border-top: 1px solid #C8C2B5; padding-top: 10px; display: flex; justify-content: space-between; align-items: flex-end; font-size: 8.5pt; color: #55524B; }
  .inv-sign { text-align: right; font-weight: 600; color: #111111; }
  .inv-sign span { font-weight: 400; color: #55524B; font-size: 8pt; }

  /* A6 Sticker (105mm x 148mm) */
  .doc-sticker { width: 105mm; min-height: 148mm; padding: 5.5mm; border: 1.5pt solid #111111; display: flex; flex-direction: column; justify-content: space-between; gap: 3.5mm; font-size: 9.5pt; line-height: 1.35; }
  .stk-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; border-bottom: 1.5pt solid #111111; padding-bottom: 3mm; }
  .stk-brand { display: flex; align-items: center; gap: 7px; }
  .stk-logo svg { display: block; width: auto; height: 24px; }
  .stk-brand-name { font-size: 12pt; font-weight: 700; line-height: 1.1; }
  .stk-sub { font-size: 7pt; text-transform: uppercase; letter-spacing: 0.08em; color: #55524B; }
  .stk-order-box { text-align: right; }
  .stk-pay-badge { display: inline-block; padding: 1.5px 6px; border: 1pt solid #111111; font-size: 7.5pt; font-weight: 700; letter-spacing: 0.06em; }
  .stk-receipt { font-family: ui-monospace, Consolas, monospace; font-size: 8.5pt; font-weight: 700; margin-top: 3px; }
  .stk-to-box { border: 1.2pt solid #111111; padding: 3.5mm 4mm; flex: 1; display: flex; flex-direction: column; justify-content: space-between; background: #FAF8F4; }
  .stk-section-tag { font-size: 7pt; font-weight: 700; letter-spacing: 0.09em; text-transform: uppercase; color: #4A4842; margin-bottom: 2px; }
  .stk-cust-name { font-size: 14pt; font-weight: 700; line-height: 1.2; margin-bottom: 4px; }
  .stk-addr { font-size: 10pt; line-height: 1.38; margin-bottom: 6px; }
  .stk-pin-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; border-top: 1pt dashed #999386; padding-top: 3mm; margin-top: auto; }
  .stk-pin { font-size: 12.5pt; font-weight: 700; letter-spacing: 0.04em; background: #111111; color: #FFFFFF; padding: 2px 7px; }
  .stk-phone { font-size: 10pt; font-weight: 700; }
  .stk-meta-box { border: 1px solid #C8C2B5; padding: 2.5mm 3.5mm; font-size: 8pt; line-height: 1.35; display: flex; flex-direction: column; gap: 2px; }
  .stk-from-box { border-top: 1.2pt solid #111111; padding-top: 2.5mm; display: flex; justify-content: space-between; align-items: flex-end; gap: 6px; }
  .stk-from-text { font-size: 7.8pt; line-height: 1.3; }
  .stk-care-tag { border: 1pt solid #111111; padding: 2.5px 5px; font-size: 6.8pt; font-weight: 700; text-align: center; line-height: 1.2; flex-shrink: 0; }

  /* A4 Pressroom Staged Sheet */
  .doc-pressroom { width: 210mm; min-height: 297mm; padding: 12mm 14mm; display: flex; flex-direction: column; }
  .prs-kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px; }
  .prs-kpi { border: 1px solid #C8C2B5; background: #FAF8F4; padding: 7px 9px; }
  .prs-kpi-l { font-size: 7.5pt; text-transform: uppercase; letter-spacing: 0.06em; color: #55524B; font-weight: 600; }
  .prs-kpi-v { font-size: 14pt; font-weight: 700; margin-top: 2px; }
  .prs-box { width: 15px; height: 15px; border: 1.5pt solid #111111; display: inline-block; }

  @media print {
    html, body { background: #FFFFFF; }
    .no-print { display: none !important; }
    .doc-stack { padding: 0; gap: 0; display: block; }
    .doc-sheet { border: none; box-shadow: none; margin: 0; page-break-after: always; break-after: page; }
    .doc-sheet:last-child { page-break-after: auto; break-after: auto; }
    .doc-invoice { width: 100%; min-height: auto; padding: 0; }
    .doc-sticker { width: 97mm; min-height: 138mm; border: 1.5pt solid #111111; }
  }
`;

function wrapPrintableDocument({ title, pageRuleCss, toolbarTitle, sizeTag, sections, scriptHref }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(title)}</title>
  <style>${PRINT_STYLES}\n${pageRuleCss}</style>
</head>
<body>
  <div class="print-toolbar no-print">
    <div class="print-toolbar-meta">
      <strong>${esc(toolbarTitle)}</strong>
      <span class="print-pill">${esc(sizeTag)}</span>
      <span>${sections.length} sheet${sections.length === 1 ? '' : 's'}</span>
    </div>
    <div class="print-toolbar-actions">
      <button type="button" class="print-btn is-primary" id="btn-doc-print">Print / Save PDF</button>
      <button type="button" class="print-btn" id="btn-doc-close">Close</button>
    </div>
  </div>
  <main class="doc-stack">
    ${sections.join('\n')}
  </main>
  <script src="${esc(scriptHref)}" defer></script>
</body>
</html>`;
}

export function renderInvoicePrintDocument(orders, storeData, { scriptHref = '/js/oms-print.js' } = {}) {
  const brand = String(storeData?.settings?.brandName || 'Halftoned.in');
  const sections = orders.map((o) => buildA4InvoiceSection(o, storeData));
  return wrapPrintableDocument({
    title: orders.length === 1 ? `Invoice ${orders[0].receipt} — ${brand}` : `Invoices (${orders.length}) — ${brand}`,
    pageRuleCss: '@media print { @page { size: A4 portrait; margin: 12mm; } }',
    toolbarTitle: `${brand} · Order Invoice`,
    sizeTag: 'A4 Portrait',
    sections,
    scriptHref,
  });
}

export function renderStickerPrintDocument(orders, storeData, { scriptHref = '/js/oms-print.js' } = {}) {
  const brand = String(storeData?.settings?.brandName || 'Halftoned.in');
  const sections = orders.map((o) => buildA6StickerSection(o, storeData));
  return wrapPrintableDocument({
    title: orders.length === 1 ? `A6 Sticker ${orders[0].receipt} — ${brand}` : `A6 Stickers (${orders.length}) — ${brand}`,
    pageRuleCss: '@media print { @page { size: A6 portrait; margin: 4mm; } }',
    toolbarTitle: `${brand} · Delivery Box Sticker`,
    sizeTag: 'A6 · 105 × 148 mm',
    sections,
    scriptHref,
  });
}

export function renderPressroomSheetDocument(stagingSnapshot, storeData, { modeFilter = 'all', scriptHref = '/js/oms-print.js' } = {}) {
  const brand = String(storeData?.settings?.brandName || 'Halftoned.in');
  const s = storeData?.settings || {};
  const logoSvg = getLogoSvg();
  const ready = (stagingSnapshot?.products || [])
    .filter((p) => p.stagedQty > 0 && (modeFilter === 'all' || p.mode === modeFilter));
  const totalUnits = ready.reduce((sum, p) => sum + p.stagedQty, 0);
  const nowStr = new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  const rowsHtml = ready.length
    ? ready.map((p, idx) => {
        const specsHtml = (p.stagedSpecs || [])
          .map((sp) => `<div><strong>${sp.qty}×</strong> ${esc(sp.variant || 'Standard')} · ${esc(sp.color)} · ${esc(sp.texture)}</div>`)
          .join('');
        const ordersHtml = (p.stagedOrders || [])
          .map((o) => `${esc(o.receipt)} (×${o.qty})`)
          .join(', ');
        return `
          <tr>
            <td class="is-center">${idx + 1}</td>
            <td>
              <strong>${esc(p.name)}</strong>
              <div class="inv-item-sub">${esc(p.sku || 'No SKU')} · ${esc(p.modeLabel || 'Studio')}</div>
            </td>
            <td><div class="inv-item-sub" style="margin:0;color:#111111">${specsHtml || 'Standard stock'}</div></td>
            <td><div class="inv-item-sub" style="margin:0">${ordersHtml}</div></td>
            <td class="is-right" style="font-size:12pt;font-weight:700">${p.stagedQty}</td>
            <td class="is-center"><span class="prs-box" aria-hidden="true"></span></td>
          </tr>`;
      }).join('')
    : '<tr><td colspan="6" class="is-center" style="padding:20px;color:#55524B">No staged items waiting to print.</td></tr>';

  const sectionHtml = `
    <section class="doc-sheet doc-pressroom">
      <header class="inv-header">
        <div class="inv-brand-block">
          <div class="inv-logo-row">
            ${logoSvg ? `<div class="inv-logo">${logoSvg}</div>` : ''}
            <span class="inv-brand-name">${esc(brand)}</span>
          </div>
          <div class="inv-seller-meta">${esc(s.addressLine1 || 'Umamaheswari Prints')} · ${esc(s.addressLine2 || 'Chennai')}</div>
        </div>
        <div class="inv-title-block">
          <div class="inv-kicker">Pressroom Production</div>
          <h1 class="inv-heading">PRINT RUN SHEET</h1>
          <table class="inv-meta-table">
            <tr><th>Generated:</th><td><strong>${esc(nowStr)}</strong></td></tr>
            <tr><th>Craft Filter:</th><td>${esc(modeFilter === 'all' ? 'All Modes' : modeFilter)}</td></tr>
          </table>
        </div>
      </header>
      <div class="prs-kpis">
        <div class="prs-kpi"><div class="prs-kpi-l">Products to Print</div><div class="prs-kpi-v">${ready.length}</div></div>
        <div class="prs-kpi"><div class="prs-kpi-l">Total Units</div><div class="prs-kpi-v">${totalUnits}</div></div>
        <div class="prs-kpi"><div class="prs-kpi-l">Staged Orders</div><div class="prs-kpi-v">${Number(stagingSnapshot?.summary?.stagedOrdersCount || 0)}</div></div>
        <div class="prs-kpi"><div class="prs-kpi-l">Operator Check</div><div class="prs-kpi-v" style="font-size:10pt;color:#55524B">Initial: ________</div></div>
      </div>
      <table class="inv-items">
        <thead>
          <tr>
            <th class="is-center" style="width:28px">#</th>
            <th>Product</th>
            <th>Print Spec / Ink / Board</th>
            <th>Staged Orders</th>
            <th class="is-right">Qty to Print</th>
            <th class="is-center" style="width:52px">Done</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <footer class="inv-footer">
        <div>Printed from Halftoned.in OMS Staged Items queue.</div>
        <div class="inv-sign">${esc(brand)} Pressroom</div>
      </footer>
    </section>`;

  return wrapPrintableDocument({
    title: `Pressroom Run Sheet — ${brand}`,
    pageRuleCss: '@media print { @page { size: A4 portrait; margin: 12mm; } }',
    toolbarTitle: `${brand} · Pressroom Print Run Sheet`,
    sizeTag: 'A4 Portrait',
    sections: [sectionHtml],
    scriptHref,
  });
}

export function buildInvoiceEmailDocument(order, storeData) {
  const brand = String(storeData?.settings?.brandName || 'Halftoned.in');
  const sectionHtml = buildA4InvoiceSection(order, storeData);
  const fullHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Invoice ${esc(order.receipt)} — ${esc(brand)}</title>
  <style>${PRINT_STYLES}\n@media print { @page { size: A4 portrait; margin: 12mm; } }</style>
</head>
<body style="background:#f5f3ee;padding:16px">
  ${sectionHtml}
</body>
</html>`;

  const c = order.customer || {};
  const lines = [
    `Invoice — ${brand}`,
    `Invoice / Order #: ${order.receipt || ''}`,
    `Date: ${formatDocDate(order.paid_at || order.created_at)}`,
    `Billed To: ${c.name || ''} (${c.phone || ''})`,
    '',
    'Items:',
    ...(order.items || []).map((i, idx) => {
      const qty = Number(i.quantity) || 1;
      const lineTotal = i.lineTotal ?? Number(i.price || 0) * qty;
      return `${idx + 1}. ${i.name || ''} x${qty} = ${inr(lineTotal)}`;
    }),
    '',
    `Subtotal: ${inr(order.subtotal)}`,
    ...(Number(order.discount) > 0 ? [`Discount: -${inr(order.discount)}`] : []),
    `Shipping: ${Number(order.shipping) > 0 ? inr(order.shipping) : 'Free'}`,
    `Grand Total: ${inr(order.total)}`,
  ];

  const safeReceipt = String(order.receipt || 'order').replace(/[^A-Za-z0-9_-]/g, '');
  return {
    subject: `Invoice ${order.receipt || ''} — ${brand} (${inr(order.total)})`,
    text: `Hello ${c.name || 'there'},\r\n\r\nPlease find your A4 PDF invoice from ${brand} attached and summarized below.\r\n\r\n${lines.join('\r\n')}`,
    html: fullHtml,
    pdfFilename: `invoice-${safeReceipt}.pdf`,
    attachmentFilename: `Invoice-${safeReceipt}.html`,
  };
}

const pdfAmt = (n) => `Rs. ${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

/** Generates a real A4 PDF invoice Buffer using PDFKit for email attachment & OMS download. */
export function createInvoicePdf(order, storeData) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 42 });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const s = storeData?.settings || {};
    const brand = String(s.brandName || 'Halftoned.in');
    const c = order.customer || {};
    const { street, cityState, pin } = formatAddrLines(c);
    const items = Array.isArray(order.items) ? order.items : [];
    const amountReceived = Number(order.amount_received ?? (order.status === 'paid' ? order.total : 0)) || 0;
    const leftX = 42;
    const rightX = 553;
    const pageW = rightX - leftX;

    // Header: Full Vector Logo + Brand & Invoice Meta
    const logoVec = getLogoVectorData();
    let sellerStartY = 42;
    if (logoVec.paths.length) {
      const targetLogoW = 88;
      const logoScale = targetLogoW / logoVec.width;
      const renderedLogoH = logoVec.height * logoScale;
      doc.save();
      doc.translate(leftX, 36).scale(logoScale);
      logoVec.paths.forEach((d) => doc.path(d).fill('#0B0B09', 'even-odd'));
      doc.restore();
      sellerStartY = 36 + renderedLogoH + 6;
    }

    doc.fillColor('#111111').font('Helvetica-Bold').fontSize(15).text(brand, leftX, sellerStartY);
    doc.font('Helvetica').fontSize(9.5).fillColor('#4A4842');
    const sellerLines = [s.addressLine1, s.addressLine2, [s.whatsappNumber, s.email].filter(Boolean).join('  |  ')].filter(Boolean);
    sellerLines.forEach((ln) => doc.text(String(ln), leftX, doc.y + 2, { width: 270 }));
    const leftEndY = doc.y;

    doc.font('Helvetica-Bold').fontSize(20).fillColor('#111111').text('INVOICE', 330, 42, { width: 223, align: 'right' });
    doc.font('Helvetica').fontSize(9.5).fillColor('#4A4842');
    doc.text(`Order / Invoice #: ${order.receipt || ''}`, 330, 68, { width: 223, align: 'right' });
    doc.text(`Date: ${formatDocDate(order.paid_at || order.created_at)}`, 330, doc.y + 2, { width: 223, align: 'right' });
    doc.text(`Status: ${getPaymentBadge(order)}`, 330, doc.y + 2, { width: 223, align: 'right' });
    if (order.razorpay_payment_id) {
      doc.text(`Payment Ref: ${order.razorpay_payment_id}`, 330, doc.y + 2, { width: 223, align: 'right' });
    }
    const headerBottom = Math.max(leftEndY, doc.y) + 14;
    doc.moveTo(leftX, headerBottom).lineTo(rightX, headerBottom).lineWidth(1.5).strokeColor('#111111').stroke();

    // Parties Box (height adapts cleanly to long addresses)
    const partyTop = headerBottom + 14;
    const addrText = [
      street,
      [cityState, pin ? `PIN: ${pin}` : ''].filter(Boolean).join(' - '),
      [c.phone ? `Ph: ${c.phone}` : '', c.email || ''].filter(Boolean).join('  |  '),
    ].filter(Boolean).join('\n');
    const metaLines = [
      `Fulfillment: ${String(order.fulfillment_status || 'confirmed').toUpperCase()}`,
      order.shiprocket_courier || order.shiprocket_awb
        ? `Courier: ${[order.shiprocket_courier, order.shiprocket_awb].filter(Boolean).join(' · ')}`
        : 'Pressroom: Umamaheswari Prints',
      order.coupon_code ? `Coupon: ${order.coupon_code}` : '',
      c.notes ? `Note: ${c.notes}` : '',
    ].filter(Boolean).join('\n');

    const addrH = doc.font('Helvetica').fontSize(9).heightOfString(addrText || '—', { width: 250 });
    const metaH = doc.font('Helvetica').fontSize(9).heightOfString(metaLines, { width: 220 });
    const partyH = Math.max(88, Math.max(addrH, metaH) + 36);
    doc.rect(leftX, partyTop, pageW, partyH).fillAndStroke('#FAF8F4', '#D5CFC2');

    doc.fillColor('#55524B').font('Helvetica-Bold').fontSize(8).text('BILLED & DELIVERED TO', leftX + 12, partyTop + 10);
    doc.fillColor('#111111').font('Helvetica-Bold').fontSize(10.5).text(String(c.name || 'Customer'), leftX + 12, partyTop + 23, { width: 245 });
    doc.font('Helvetica').fontSize(9).fillColor('#333333').text(addrText || '—', leftX + 12, doc.y + 2, { width: 250 });

    const col2X = leftX + 278;
    doc.fillColor('#55524B').font('Helvetica-Bold').fontSize(8).text('ORDER & DISPATCH DETAILS', col2X, partyTop + 10);
    doc.fillColor('#111111').font('Helvetica').fontSize(9).text(metaLines, col2X, partyTop + 25, { width: 220 });

    // Items Table Header
    let y = partyTop + partyH + 14;
    doc.rect(leftX, y, pageW, 22).fill('#111111');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.5);
    doc.text('#', leftX + 8, y + 7, { width: 22 });
    doc.text('ITEM & SPECIFICATIONS', leftX + 32, y + 7, { width: 280 });
    doc.text('QTY', leftX + 320, y + 7, { width: 42, align: 'center' });
    doc.text('RATE', leftX + 368, y + 7, { width: 82, align: 'right' });
    doc.text('AMOUNT', leftX + 454, y + 7, { width: 91, align: 'right' });
    y += 24;

    items.forEach((item, idx) => {
      if (y > 700) {
        doc.addPage();
        y = 48;
      }
      const qty = Number(item.quantity) || 1;
      const rate = Number(item.price) || 0;
      const lineTotal = item.lineTotal ?? rate * qty;
      const specs = [item.modeLabel, item.variant, item.color, item.texture, item.sku].filter(Boolean).join(' · ');
      const titleText = String(item.name || 'Item');
      const titleH = doc.font('Helvetica-Bold').fontSize(9.5).heightOfString(titleText, { width: 280 });
      const specsH = specs ? doc.font('Helvetica').fontSize(8).heightOfString(specs, { width: 280 }) + 2 : 0;
      const rowH = Math.max(24, titleH + specsH + 10);

      doc.fillColor('#111111').font('Helvetica').fontSize(9).text(String(idx + 1), leftX + 8, y + 5, { width: 22 });
      doc.font('Helvetica-Bold').fontSize(9.5).text(titleText, leftX + 32, y + 5, { width: 280 });
      if (specs) {
        doc.fillColor('#55524B').font('Helvetica').fontSize(8).text(specs, leftX + 32, y + 6 + titleH, { width: 280 });
      }
      doc.fillColor('#111111').font('Helvetica').fontSize(9);
      doc.text(String(qty), leftX + 320, y + 5, { width: 42, align: 'center' });
      doc.text(pdfAmt(rate), leftX + 368, y + 5, { width: 82, align: 'right' });
      doc.font('Helvetica-Bold').text(pdfAmt(lineTotal), leftX + 454, y + 5, { width: 91, align: 'right' });

      y += rowH;
      doc.moveTo(leftX, y).lineTo(rightX, y).lineWidth(0.6).strokeColor('#E1DCD0').stroke();
    });

    // Totals Block
    if (y > 680) {
      doc.addPage();
      y = 48;
    }
    y += 14;
    const sumX = 335;
    const sumW = 120;
    const valX = 455;
    const valW = 90;

    const addTotalRow = (label, value, { bold = false } = {}) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 11 : 9.5).fillColor('#111111');
      doc.text(label, sumX, y, { width: sumW });
      doc.text(value, valX, y, { width: valW, align: 'right' });
      y += bold ? 20 : 16;
    };

    addTotalRow('Subtotal', pdfAmt(order.subtotal));
    if (Number(order.discount) > 0) {
      addTotalRow(`Discount${order.coupon_code ? ` (${order.coupon_code})` : ''}`, `- ${pdfAmt(order.discount)}`);
    }
    addTotalRow('Shipping', Number(order.shipping) > 0 ? pdfAmt(order.shipping) : 'Free');
    doc.moveTo(sumX, y - 2).lineTo(rightX, y - 2).lineWidth(1.5).strokeColor('#111111').stroke();
    y += 5;
    addTotalRow('Grand Total', pdfAmt(order.total), { bold: true });
    doc.moveTo(sumX, y - 3).lineTo(rightX, y - 3).lineWidth(1.5).strokeColor('#111111').stroke();
    y += 4;
    addTotalRow('Amount Paid', pdfAmt(amountReceived));

    // Footer
    if (y > 725) {
      doc.addPage();
      y = 48;
    }
    const footerY = Math.max(y + 24, 745);
    doc.moveTo(leftX, footerY).lineTo(rightX, footerY).lineWidth(0.8).strokeColor('#C8C2B5').stroke();
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#111111').text(`Thank you for choosing ${brand}.`, leftX, footerY + 10);
    doc.font('Helvetica').fontSize(8.5).fillColor('#55524B').text(
      `Printed and finished at ${s.addressLine1 || 'Umamaheswari Prints'}, ${s.addressLine2 || 'Chennai'}. Computer-generated A4 tax/order invoice.`,
      leftX,
      footerY + 23,
      { width: pageW },
    );

    doc.end();
  });
}
