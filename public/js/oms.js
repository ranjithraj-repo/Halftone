/* ==========================================================================
   Halftoned.in — Order Management System (OMS)
   Receives live storefront & manual orders, manages statuses, tracking & costs.
   ========================================================================== */

(() => {
  'use strict';

  const store = window.HalftonedStore;
  const storeData = store ? store.load() : { products: [], settings: {} };
  const esc = store ? store.escapeHtml : (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);
  const omsBasePath = (document.body.dataset.omsPath || '').replace(/\/+$/, '');
  const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

  const PAYMENT_LABELS = {
    pending: 'Pending Payment',
    paid: 'Paid',
    cod: 'Cash on Delivery',
    refunded: 'Refunded',
    cancelled: 'Cancelled',
  };

  const FULFILLMENT_LABELS = {
    new: 'New',
    confirmed: 'Confirmed',
    printing: 'Printing',
    packed: 'Packed',
    shipped: 'Shipped',
    delivered: 'Delivered',
    cancelled: 'Cancelled',
  };

  const QUICK_FULFILLMENT_STEPS = ['new', 'confirmed', 'printing', 'packed', 'shipped', 'delivered'];

  let state = {
    orders: [],
    summary: {},
    staging: { summary: {}, products: [], batches: [] },
    shiprocketConfigured: false,
    smtpConfigured: false,
    textMessagingConfigured: false,
    loading: true,
    loadError: '',
    queue: 'all',
    paymentFilter: 'all',
    search: '',
    selectedReceipt: null,
    selectedReceipts: new Set(),
    bulkMenuOpen: false,
    dirtyOrder: false,
    saving: false,
    stagingBusyReceipts: new Set(),
    stageSubTab: 'staged',
    stageModeFilter: 'all',
    stageSearch: '',
    stageShowZero: true,
    stageMarkPrinting: false,
    stageNote: '',
    selectedStageKeys: new Set(),
    stageMoveQty: {},
    stageActionBusy: false,
    newItems: [],
  };

  function isQaOrder(order) {
    return Boolean(
      order &&
      (order.qa_mode === true ||
        order.source === 'qa' ||
        String(order.razorpay_order_id || '').startsWith('QA-') ||
        String(order.razorpay_payment_id || '').startsWith('QA-PAY-')),
    );
  }

  const els = {
    main: $('oms-main'),
    statusPill: $('oms-status-pill'),
    toast: $('oms-toast'),
    modalBackdrop: $('oms-modal-backdrop'),
  };

  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add('is-visible');
    els.toast.setAttribute('aria-hidden', 'false');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.remove('is-visible');
      els.toast.setAttribute('aria-hidden', 'true');
    }, 3000);
  }

  function paymentBadgeClass(status) {
    if (status === 'paid') return 'is-ok';
    if (status === 'pending' || status === 'cod') return 'is-warn';
    if (status === 'cancelled' || status === 'refunded') return 'is-danger';
    return '';
  }

  function fulfillmentBadgeClass(status) {
    if (status === 'delivered') return 'is-ok';
    if (status === 'shipped' || status === 'printing' || status === 'packed') return 'is-info';
    if (status === 'cancelled') return 'is-danger';
    return 'is-warn';
  }

  function fulfillmentPillClass(status) {
    const clean = String(status || 'new').toLowerCase();
    return ['new', 'confirmed', 'printing', 'packed', 'shipped', 'delivered', 'cancelled'].includes(clean)
      ? `is-${clean}`
      : 'is-new';
  }

  function canStageOrder(order) {
    if (!order || order.trashed) return false;
    const f = String(order.fulfillment_status || '').toLowerCase();
    return order.status !== 'cancelled' && order.status !== 'refunded' && f !== 'cancelled';
  }

  const STAGE_TICK_SVG = '<svg class="oms-stage-tick" viewBox="0 0 16 16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" d="M3.2 8.4l3.1 3.1L12.8 4.6"/></svg>';

  function renderStageButtonHtml(order, { compact = false, id = '' } = {}) {
    if (!order) return '';
    const staged = Boolean(order.staged);
    const busy = state.stagingBusyReceipts.has(order.receipt);
    const eligible = canStageOrder(order);
    const title = staged
      ? `Staged${order.staged_pending_qty > 0 ? ` (${order.staged_pending_qty} to print)` : ' (processed)'} — click to unstage`
      : 'Stage items from this order into Staged Items print queue';
    return `
      <button
        type="button"
        ${id ? `id="${esc(id)}"` : ''}
        class="oms-stage-btn${staged ? ' is-staged' : ''}${compact ? ' is-compact' : ''}"
        data-stage-toggle="${esc(order.receipt)}"
        title="${esc(title)}"
        aria-pressed="${staged ? 'true' : 'false'}"
        ${busy || (!eligible && !staged) ? 'disabled' : ''}
      >${staged ? `${STAGE_TICK_SVG}<span>Staged</span>` : '<span>Stage</span>'}</button>`;
  }

  function resolveCatalogThumb(imgObj) {
    if (!imgObj || !store || typeof store.resolveImageUrl !== 'function') return '';
    return store.resolveImageUrl(imgObj, 140);
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return esc(iso);
    return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function normalizeWaDigits(raw) {
    let digits = String(raw || '').replace(/\D+/g, '');
    if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
    if (digits.length === 10) digits = `91${digits}`;
    return digits.length >= 10 ? digits : '';
  }

  function buildCustomerWhatsAppConfirmation(order) {
    const brand = String((storeData.settings && storeData.settings.brandName) || 'Halftoned.in');
    const c = order.customer || {};
    const items = Array.isArray(order.items) ? order.items : [];
    const itemLines = items.map((i) => {
      const qty = Number(i.quantity) || 1;
      const variant = [i.modeLabel, i.variant, i.color, i.texture].filter(Boolean).join(', ');
      return `• ${i.name || 'Item'}${variant ? ` (${variant})` : ''} × ${qty} — ${inr(i.lineTotal ?? (Number(i.price || 0) * qty))}`;
    });
    const addr = [c.address, c.city, c.state, c.pincode].filter((v) => String(v || '').trim()).join(', ');
    const lines = [
      `Hi ${c.name || 'there'}, thank you for ordering from ${brand}!`,
      `Your order *${order.receipt}* is confirmed.`,
      '',
      ...itemLines,
    ];
    if (Number(order.discount) > 0) {
      lines.push(`Discount${order.coupon_code ? ` (${order.coupon_code})` : ''}: -${inr(order.discount)}`);
    }
    lines.push(`Total: *${inr(order.total)}*`);
    if (addr) lines.push('', `Delivering to: ${addr}`);
    if (order.tracking_url || order.shiprocket_awb) {
      lines.push(`Tracking: ${order.tracking_url || order.shiprocket_awb}`);
    } else {
      lines.push('', 'We will share dispatch & tracking details once your parcel is packed.');
    }
    return lines.join('\n');
  }

  function renderCustomerWhatsAppCard(order) {
    const phone = (order.customer && order.customer.phone) || '';
    const digits = normalizeWaDigits(phone);
    const waMessage = buildCustomerWhatsAppConfirmation(order);
    return `
      <div class="ed-card">
        <div class="ed-card-header">
          <div>
            <h3 class="ed-card-title">WhatsApp Order Confirmation</h3>
            <p class="ed-help" id="ord-wa-help" style="margin:2px 0 0">
              ${digits
        ? `Review or edit the confirmation message, then open WhatsApp to send it to <strong>${esc(phone)}</strong>.`
        : 'Add a valid 10-digit customer phone number below to send via WhatsApp.'}
            </p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-copy-wa-confirm">Copy Message</button>
            <button type="button" class="ed-btn ed-btn-primary ed-btn-sm" id="btn-send-wa-confirm"${digits ? '' : ' disabled'}>Send via WhatsApp ↗</button>
          </div>
        </div>
        <div class="ed-field">
          <label for="ord-wa-message">Message to Customer</label>
          <textarea class="ed-textarea" id="ord-wa-message" rows="6" style="font-size:0.84rem;line-height:1.45">${esc(waMessage)}</textarea>
        </div>
      </div>`;
  }

  function notifBadgeClass(status) {
    if (status === 'sent') return 'is-ok';
    if (status === 'failed') return 'is-danger';
    return 'is-warn';
  }

  function renderNotificationsCard(order) {
    const em = order.email_notifications;
    const tn = order.text_notifications;
    const hasOwnerText = Boolean(tn && tn.configured && tn.admin);
    if (!em && !hasOwnerText) return '';

    const statusLabel = (s) => ({
      sent: 'Sent',
      failed: 'Failed',
      not_configured: 'SMTP Not Configured',
      skipped_no_email: 'No Email',
      skipped_no_phone: 'No Phone',
    }[s] || s || 'Pending');

    const cust = (em && em.customer) || {};
    const owner = (em && em.owner) || {};
    const canResend = state.smtpConfigured;

    return `
      <div class="ed-card">
        <div class="ed-card-header">
          <div>
            <h3 class="ed-card-title">Order Email Notifications</h3>
            <p class="ed-help" style="margin:2px 0 0">
              ${em && em.configured
        ? `Processed ${formatDate(em.at)}${order.email_sent ? ' · Saved as email_sent (no duplicates)' : ''}`
        : 'SMTP not configured in .env — add SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, and SMTP_PASSWORD.'}
            </p>
          </div>
          ${canResend ? '<button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-resend-emails">Resend Order Emails</button>' : ''}
        </div>
        ${em ? `
          <div class="ed-form-grid">
            <div class="ed-field">
              <label>Customer Email (${esc(cust.to || (order.customer && order.customer.email) || 'Not provided')})</label>
              <div><span class="adm-badge ${notifBadgeClass(cust.status)}">${esc(statusLabel(cust.status))}</span>${cust.error ? ` <span class="ed-help">${esc(cust.error)}</span>` : ''}</div>
              ${cust.subject ? `<p class="ed-help" style="margin:6px 0 0">Subject: ${esc(cust.subject)}</p>` : ''}
            </div>
            <div class="ed-field">
              <label>Store Owner Email (${esc(owner.to || 'Not set')})</label>
              <div><span class="adm-badge ${notifBadgeClass(owner.status)}">${esc(statusLabel(owner.status))}</span>${owner.error ? ` <span class="ed-help">${esc(owner.error)}</span>` : ''}</div>
              ${owner.subject ? `<p class="ed-help" style="margin:6px 0 0">Subject: ${esc(owner.subject)}</p>` : ''}
            </div>
          </div>` : ''}
        ${hasOwnerText ? `
          <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border)">
            <p class="ed-help" style="margin:0 0 6px"><strong>Owner Text Alert (${esc(tn.provider)}):</strong> ${esc(tn.admin.to || '')} · <span class="adm-badge ${notifBadgeClass(tn.admin.status)}">${esc(statusLabel(tn.admin.status))}</span></p>
          </div>` : ''}
      </div>`;
  }

  function renderDocumentsCard(order) {
    const inv = order.invoice_email || null;
    const custEmail = String((order.customer && order.customer.email) || '').trim();
    const invStatusLabel = inv
      ? ({ sent: 'Sent', failed: 'Failed', not_configured: 'SMTP Not Configured', skipped_no_email: 'No Email' }[inv.status] || inv.status)
      : '';
    return `
      <div class="ed-card">
        <div class="ed-card-header">
          <div>
            <h3 class="ed-card-title">Invoice PDF &amp; Box Sticker (A6)</h3>
            <p class="ed-help" style="margin:2px 0 0">
              Print an A6 sticker with the Halftoned.in logo for the delivery box, download the A4 invoice PDF with logo, or email the PDF directly to the customer.
            </p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-print-sticker">Print A6 Sticker ↗</button>
            <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-download-invoice-pdf">Download A4 PDF ↗</button>
            <button type="button" class="ed-btn ed-btn-primary ed-btn-sm" id="btn-send-invoice-email"${custEmail ? '' : ' disabled title="Customer email required"'}>Email Invoice PDF</button>
          </div>
        </div>
        ${order.email_sent
        ? `<p class="ed-help" style="margin:6px 0 0"><span class="adm-badge is-ok">email_sent</span> Customer order email &amp; PDF invoice delivered${order.email_sent_at ? ` (${formatDate(order.email_sent_at)})` : ''}.</p>`
        : ''}
        ${inv
        ? `<p class="ed-help" style="margin:6px 0 0">
               <strong>Invoice Email (${esc(inv.to || custEmail || '—')}):</strong>
               <span class="adm-badge ${notifBadgeClass(inv.status)}">${esc(invStatusLabel)}</span>
               ${inv.at ? ` · ${formatDate(inv.at)}` : ''}
               ${inv.error ? ` · ${esc(inv.error)}` : ''}
             </p>`
        : (custEmail ? '' : '<p class="ed-help" style="margin:6px 0 0">Add a customer email below to enable Email Invoice.</p>')}
      </div>`;
  }

  function inQueue(order, queue) {
    if (queue === 'trash') return Boolean(order.trashed);
    if (order.trashed) return false;
    if (queue === 'qa') return isQaOrder(order);
    const f = order.fulfillment_status || 'new';
    const isCancelled = order.status === 'cancelled' || order.status === 'refunded' || f === 'cancelled';
    if (queue === 'all') return true;
    if (queue === 'cancelled') return isCancelled;
    if (isCancelled) return false;
    if (queue === 'new') return f === 'new' || f === 'confirmed';
    if (queue === 'production') return f === 'printing' || f === 'packed';
    if (queue === 'shipped') return f === 'shipped' || f === 'delivered';
    return true;
  }

  function getFilteredOrders() {
    const q = state.search.trim().toLowerCase();
    return state.orders.filter((o) => {
      if (!inQueue(o, state.queue)) return false;
      if (state.paymentFilter !== 'all' && o.status !== state.paymentFilter) return false;
      if (q) {
        const c = o.customer || {};
        const hay = `${o.receipt} ${c.name || ''} ${c.phone || ''} ${c.email || ''} ${c.city || ''} ${o.coupon_code || ''} ${o.shiprocket_awb || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function updateSidebarCounts() {
    const activeOrders = state.orders.filter((o) => !o.trashed);
    const trashCount = state.orders.length - activeOrders.length;
    const pendingPrintUnits = Number(state.staging?.summary?.pendingUnits || 0);
    $('oms-count-all').textContent = String(activeOrders.length);
    $('oms-count-new').textContent = String(state.orders.filter((o) => inQueue(o, 'new')).length);
    $('oms-count-production').textContent = String(state.orders.filter((o) => inQueue(o, 'production')).length);
    $('oms-count-shipped').textContent = String(state.orders.filter((o) => inQueue(o, 'shipped')).length);
    $('oms-count-cancelled').textContent = String(state.orders.filter((o) => inQueue(o, 'cancelled')).length);
    if ($('oms-count-qa')) $('oms-count-qa').textContent = String(state.orders.filter((o) => inQueue(o, 'qa')).length);
    if ($('oms-count-staged')) $('oms-count-staged').textContent = String(pendingPrintUnits);
    if ($('oms-count-trash')) $('oms-count-trash').textContent = String(trashCount);

    document.querySelectorAll('#oms-nav [data-queue]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.queue === state.queue);
    });

    if (state.dirtyOrder) {
      els.statusPill.dataset.state = 'dirty';
      els.statusPill.textContent = 'Unsaved edits';
    } else {
      els.statusPill.dataset.state = 'saved';
      els.statusPill.textContent = trashCount
        ? `Synced · ${activeOrders.length} active · ${trashCount} trashed`
        : `Synced · ${activeOrders.length} orders`;
    }
  }

  function getSelectedOrder() {
    const filtered = getFilteredOrders();
    if (!filtered.length) return null;
    let order = filtered.find((o) => o.receipt === state.selectedReceipt);
    if (!order) {
      order = filtered[0];
      state.selectedReceipt = order.receipt;
    }
    return order;
  }

  function renderOrderInspector(order) {
    if (!order) {
      return `
        <div class="ed-card">
          <div class="ed-empty">
            No orders match the current filter. Place a test checkout or click <strong>+ New Order</strong> to create a manual/WhatsApp order.
          </div>
        </div>`;
    }

    const c = order.customer || {};
    const items = Array.isArray(order.items) ? order.items : [];
    const profit = (Number(order.amount_received) || 0) > 0
      ? (Number(order.amount_received) || 0) - (Number(order.cost) || 0) - (Number(order.shipping) || 0)
      : 0;

    return `
      <form id="oms-order-form" data-receipt="${esc(order.receipt)}">
        ${order.trashed ? `
          <div class="adm-notice" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
            <span><strong>In Trash:</strong> Profit and revenue from this order are excluded from OMS &amp; CRM${order.trashed_at ? ` (moved ${formatDate(order.trashed_at)})` : ''}.</span>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-restore-order">Restore Order</button>
              <button type="button" class="ed-btn ed-btn-danger ed-btn-sm" id="btn-delete-forever-order">Delete Totally Forever</button>
            </div>
          </div>` : ''}
        <div class="ed-card">
          <div class="ed-card-header">
            <div>
              <h2 class="ed-card-title">${esc(order.receipt)}</h2>
              <p class="ed-help" style="margin:2px 0 0">
                Created: ${formatDate(order.created_at)} · Source: <strong>${esc(order.source || 'storefront')}</strong>
                ${order.paid_at ? ` · Paid: ${formatDate(order.paid_at)}` : ''}
              </p>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
              ${!order.trashed ? renderStageButtonHtml(order, { id: 'btn-inspector-stage' }) : ''}
              ${order.trashed ? '<span class="adm-badge is-danger">In Trash</span>' : ''}
              ${isQaOrder(order) ? '<span class="adm-badge is-info">QA Mode</span>' : ''}
              <span class="adm-badge ${paymentBadgeClass(order.status)}">${esc(PAYMENT_LABELS[order.status] || order.status)}</span>
              <span class="oms-fulfill-pill ${fulfillmentPillClass(order.fulfillment_status)}">${esc(FULFILLMENT_LABELS[order.fulfillment_status] || order.fulfillment_status)}</span>
            </div>
          </div>

          <div class="oms-fulfillment-spotlight ${fulfillmentPillClass(order.fulfillment_status)}">
            <div class="oms-fulfillment-spotlight-head">
              <div class="oms-fulfillment-spotlight-title">
                <span>Fulfillment Status *</span>
                <span class="oms-fulfill-pill ${fulfillmentPillClass(order.fulfillment_status)}" id="ord-fulfill-live-pill">${esc(FULFILLMENT_LABELS[order.fulfillment_status] || order.fulfillment_status)}</span>
              </div>
              <span class="ed-help" style="margin:0;font-weight:600">
                ${order.staged
        ? (order.staged_pending_qty > 0
          ? `Staged for printing (${order.staged_pending_qty} unit${order.staged_pending_qty === 1 ? '' : 's'} pending in Staged Items)`
          : 'Staged & all items processed')
        : 'Click Stage to add items to pressroom Staged Items queue'}
              </span>
            </div>
            <div class="ed-form-grid" style="grid-template-columns:minmax(220px, 1fr)">
              <div class="ed-field">
                <label for="ord-fulfillment">Update Fulfillment Status</label>
                <select class="ed-select oms-fulfillment-select" id="ord-fulfillment" name="fulfillment_status">
                  ${Object.entries(FULFILLMENT_LABELS).map(([k, label]) => `<option value="${esc(k)}"${order.fulfillment_status === k ? ' selected' : ''}>${esc(label)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="oms-fulfillment-chips" role="group" aria-label="Quick fulfillment status">
              ${QUICK_FULFILLMENT_STEPS.map((k) => `
                <button type="button" class="oms-fulfillment-chip${order.fulfillment_status === k ? ' is-active' : ''}" data-quick-fulfillment="${esc(k)}">${esc(FULFILLMENT_LABELS[k])}</button>`).join('')}
            </div>
          </div>

          <div class="ed-form-grid">
            <div class="ed-field">
              <label for="ord-payment">Payment Status</label>
              <select class="ed-select" id="ord-payment" name="status">
                ${Object.entries(PAYMENT_LABELS).map(([k, label]) => `<option value="${esc(k)}"${order.status === k ? ' selected' : ''}>${esc(label)}</option>`).join('')}
              </select>
            </div>
            <div class="ed-field">
              <label for="ord-received">Amount Received (INR ₹)</label>
              <input class="ed-input" id="ord-received" name="amount_received" type="number" min="0" step="1" value="${Number(order.amount_received || 0)}" />
            </div>
            <div class="ed-field">
              <label for="ord-cost">Production Cost (INR ₹)</label>
              <input class="ed-input" id="ord-cost" name="cost" type="number" min="0" step="1" value="${Number(order.cost || 0)}" />
            </div>
            <div class="ed-field">
              <label for="ord-discount">Discount (INR ₹)${order.coupon_code ? ` · ${esc(order.coupon_code)}` : ''}</label>
              <input class="ed-input" id="ord-discount" name="discount" type="number" min="0" step="1" value="${Number(order.discount || 0)}" />
            </div>
            <div class="ed-field">
              <label for="ord-shipping">Shipping Fee (INR ₹)</label>
              <input class="ed-input" id="ord-shipping" name="shipping" type="number" min="0" step="1" value="${Number(order.shipping || 0)}" />
            </div>
            <div class="ed-field">
              <label for="ord-total">Order Total (INR ₹)</label>
              <input class="ed-input" id="ord-total" name="total" type="number" min="0" step="1" value="${Number(order.total || 0)}" />
            </div>
            <div class="ed-field">
              <label>Estimated Net Profit (Received − Cost − Shipping)</label>
              <div class="ed-input" id="ord-profit-preview" style="background:var(--off-white);font-weight:700">${inr(profit)}</div>
            </div>
          </div>

          ${order.razorpay_order_id || order.razorpay_payment_id ? `
            <p class="ed-help" style="margin:12px 0 0">
              Razorpay Order: <code>${esc(order.razorpay_order_id || '—')}</code>
              ${order.razorpay_payment_id ? ` · Payment ID: <code>${esc(order.razorpay_payment_id)}</code>` : ''}
            </p>` : ''}
        </div>

        ${renderDocumentsCard(order)}

        ${renderCustomerWhatsAppCard(order)}

        ${renderNotificationsCard(order)}

        <div class="ed-card">
          <div class="ed-card-header">
            <div>
              <h3 class="ed-card-title">Courier &amp; Tracking</h3>
              <p class="ed-help" style="margin:2px 0 0">
                ${order.shiprocket_order_id
        ? `Shiprocket Order #${esc(order.shiprocket_order_id)} (Shipment #${esc(order.shiprocket_shipment_id || '—')})`
        : state.shiprocketConfigured
          ? 'Not yet pushed to Shiprocket.'
          : 'Enter courier / AWB manually, or configure Shiprocket in .env.'}
              </p>
            </div>
            ${!order.shiprocket_order_id && state.shiprocketConfigured
        ? '<button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-push-shiprocket">Push to Shiprocket</button>'
        : ''}
          </div>
          ${order.shiprocket_error ? `<div class="adm-notice">${esc(order.shiprocket_error)}</div>` : ''}
          <div class="ed-form-grid">
            <div class="ed-field">
              <label for="ord-courier">Courier Name</label>
              <input class="ed-input" id="ord-courier" name="shiprocket_courier" value="${esc(order.shiprocket_courier || '')}" placeholder="e.g. Delhivery / Blue Dart / India Post" />
            </div>
            <div class="ed-field">
              <label for="ord-awb">AWB / Tracking Number</label>
              <input class="ed-input" id="ord-awb" name="shiprocket_awb" value="${esc(order.shiprocket_awb || '')}" placeholder="Tracking ID" />
            </div>
            <div class="ed-field is-full">
              <label for="ord-track-url">Tracking Link (optional)</label>
              <input class="ed-input" id="ord-track-url" name="tracking_url" value="${esc(order.tracking_url || '')}" placeholder="https://..." />
            </div>
          </div>
        </div>

        <div class="ed-card">
          <div class="ed-card-header">
            <h3 class="ed-card-title">Customer &amp; Delivery Address</h3>
          </div>
          <div class="ed-form-grid">
            <div class="ed-field">
              <label for="ord-cust-name">Name</label>
              <input class="ed-input" id="ord-cust-name" name="cust_name" value="${esc(c.name || '')}" />
            </div>
            <div class="ed-field">
              <label for="ord-cust-phone">Phone / WhatsApp</label>
              <input class="ed-input" id="ord-cust-phone" name="cust_phone" value="${esc(c.phone || '')}" />
            </div>
            <div class="ed-field is-full">
              <label for="ord-cust-email">Email</label>
              <input class="ed-input" id="ord-cust-email" name="cust_email" value="${esc(c.email || '')}" />
            </div>
            <div class="ed-field is-full">
              <label for="ord-cust-address">Street Address</label>
              <input class="ed-input" id="ord-cust-address" name="cust_address" value="${esc(c.address || '')}" />
            </div>
            <div class="ed-field">
              <label for="ord-cust-city">City</label>
              <input class="ed-input" id="ord-cust-city" name="cust_city" value="${esc(c.city || '')}" />
            </div>
            <div class="ed-field">
              <label for="ord-cust-state">State</label>
              <input class="ed-input" id="ord-cust-state" name="cust_state" value="${esc(c.state || '')}" />
            </div>
            <div class="ed-field">
              <label for="ord-cust-pin">PIN Code</label>
              <input class="ed-input" id="ord-cust-pin" name="cust_pincode" value="${esc(c.pincode || '')}" />
            </div>
            <div class="ed-field">
              <label for="ord-cust-notes">Customer Note</label>
              <input class="ed-input" id="ord-cust-notes" name="cust_notes" value="${esc(c.notes || '')}" />
            </div>
            <div class="ed-field is-full">
              <label for="ord-admin-notes">Internal Pressroom Notes</label>
              <textarea class="ed-textarea" id="ord-admin-notes" name="admin_notes" placeholder="Printing instructions, dispatch remarks...">${esc(order.admin_notes || '')}</textarea>
            </div>
          </div>
        </div>

        <div class="ed-card">
          <div class="ed-card-header">
            <h3 class="ed-card-title">Items (${items.length})</h3>
            <span class="ed-help">Subtotal: <strong>${inr(order.subtotal)}</strong></span>
          </div>
          <div class="adm-table-wrap">
            <table class="adm-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Variant</th>
                  <th class="is-num">Qty</th>
                  <th class="is-num">Price</th>
                  <th class="is-num">Line Total</th>
                </tr>
              </thead>
              <tbody>
                ${items.map((item) => `
                  <tr>
                    <td><strong>${esc(item.name)}</strong><br /><span class="ed-help">${esc(item.sku || item.productId || '')}</span></td>
                    <td>${esc(item.modeLabel || '—')}${item.variant ? ` · <strong>${esc(item.variant)}</strong>` : ''}<br /><span class="ed-help">${esc(item.color || '')} · ${esc(item.texture || '')}</span></td>
                    <td class="is-num">${Number(item.quantity || 1)}</td>
                    <td class="is-num">${inr(item.price)}</td>
                    <td class="is-num"><strong>${inr(item.lineTotal ?? (item.price * item.quantity))}</strong></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          ${order.trashed
        ? '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="ed-btn ed-btn-secondary" id="btn-restore-order">Restore Order</button><button type="button" class="ed-btn ed-btn-danger" id="btn-delete-forever-order">Delete Totally Forever</button></div>'
        : '<button type="button" class="ed-btn ed-btn-danger" id="btn-trash-order">Move to Trash</button>'}
          <button type="submit" class="ed-btn ed-btn-primary" id="btn-save-order"${state.saving ? ' disabled' : ''}>${state.saving ? 'Saving…' : 'Save Order Changes'}</button>
        </div>
      </form>
    `;
  }

  function getReadyStageProducts() {
    const q = state.stageSearch.trim().toLowerCase();
    const list = Array.isArray(state.staging?.products) ? state.staging.products : [];
    return list.filter((p) => {
      if (state.stageModeFilter !== 'all' && p.mode !== state.stageModeFilter) return false;
      if (!state.stageShowZero && p.stagedQty <= 0) return false;
      if (q) {
        const specsHay = (p.stagedSpecs || []).map((s) => `${s.variant} ${s.color} ${s.texture}`).join(' ');
        const ordersHay = (p.stagedOrders || []).map((o) => `${o.receipt} ${o.customerName}`).join(' ');
        const hay = `${p.name} ${p.sku} ${p.modeLabel} ${p.categoryLabel} ${specsHay} ${ordersHay}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderStagedSpecsHtml(specs = []) {
    if (!specs.length) return '<span class="ed-help">—</span>';
    return `
      <div class="oms-spec-list">
        ${specs.map((sp) => `
          <span class="oms-spec-chip">
            <strong>${sp.qty}×</strong>
            <span>${esc(sp.variant || 'Standard')}</span>
            <span style="opacity:0.6">·</span>
            <span>${esc(sp.color)}</span>
            <span style="opacity:0.6">·</span>
            <span>${esc(sp.texture)}</span>
          </span>`).join('')}
      </div>`;
  }

  function renderStageOrdersHtml(orders = []) {
    if (!orders.length) return '<span class="ed-help">—</span>';
    return orders
      .map((o) => `<button type="button" class="oms-order-chip" data-jump-order="${esc(o.receipt)}" title="${esc(o.customerName)} (${esc(FULFILLMENT_LABELS[o.fulfillment_status] || o.fulfillment_status)})">${esc(o.receipt)} (×${o.qty})</button>`)
      .join('');
  }

  function renderStagedWorkspace() {
    const staging = state.staging || { summary: {}, products: [], batches: [] };
    const stSum = staging.summary || {};
    const filteredProducts = getReadyStageProducts();
    const selectableRows = filteredProducts.filter((p) => p.stagedQty > 0);
    const selectedReady = selectableRows.filter((p) => state.selectedStageKeys.has(p.key));
    const allReadySelected = selectableRows.length > 0 && selectedReady.length === selectableRows.length;
    const processedProducts = (staging.products || [])
      .filter((p) => p.processedQty > 0)
      .filter((p) => {
        if (state.stageModeFilter !== 'all' && p.mode !== state.stageModeFilter) return false;
        const q = state.stageSearch.trim().toLowerCase();
        if (!q) return true;
        return `${p.name} ${p.sku} ${p.modeLabel}`.toLowerCase().includes(q);
      });
    const batches = Array.isArray(staging.batches) ? staging.batches : [];
    const modeEntries = Object.entries(storeData.modes || {});

    const kpiHtml = `
      <div class="ed-section-head">
        <div>
          <p class="ed-kicker">Pressroom Print Queue</p>
          <h1 class="ed-title">Staged Items &amp; Processed Runs</h1>
          <p class="ed-subtitle">Click the black <strong>Stage</strong> button on orders to total exact quantities to print across your entire catalog, print a pressroom run sheet, and move completed quantities to <strong>Processed</strong>.</p>
        </div>
        <button type="button" class="ed-btn ed-btn-secondary" id="btn-print-pressroom-sheet">Print Pressroom Sheet ↗</button>
      </div>

      ${Number(stSum.unstagedOpenOrdersCount || 0) > 0 ? `
        <div class="adm-notice" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <span><strong>${Number(stSum.unstagedOpenOrdersCount)}</strong> active order(s) have not been staged yet. Review them in Orders and click <strong>Stage</strong> manually when ready to include them in your print batch.</span>
          <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-jump-unstaged-orders">View Orders →</button>
        </div>` : ''}

      <div class="adm-kpi-grid">
        <div class="adm-kpi-card">
          <span class="adm-kpi-label">Units To Print</span>
          <span class="adm-kpi-val">${Number(stSum.pendingUnits || 0)}</span>
          <span class="adm-kpi-sub">Across ${Number(stSum.pendingProductsCount || 0)} product(s)</span>
        </div>
        <div class="adm-kpi-card">
          <span class="adm-kpi-label">Staged Orders</span>
          <span class="adm-kpi-val">${Number(stSum.stagedOrdersCount || 0)}</span>
          <span class="adm-kpi-sub">${Number(stSum.unstagedOpenOrdersCount || 0)} open orders unstaged</span>
        </div>
        <div class="adm-kpi-card">
          <span class="adm-kpi-label">Processed Units</span>
          <span class="adm-kpi-val">${Number(stSum.processedUnits || 0)}</span>
          <span class="adm-kpi-sub">${Number(stSum.todayProcessedUnits || 0)} moved today</span>
        </div>
        <div class="adm-kpi-card">
          <span class="adm-kpi-label">Processed Batches</span>
          <span class="adm-kpi-val">${Number(stSum.batchesCount || 0)}</span>
          <span class="adm-kpi-sub">${Number(stSum.processedProductsCount || 0)} product(s) completed</span>
        </div>
      </div>

      <div class="oms-stage-tabs" role="tablist" aria-label="Pressroom stage views">
        <button type="button" class="oms-stage-tab-btn${state.stageSubTab === 'staged' ? ' is-active' : ''}" data-stage-subtab="staged" role="tab" aria-selected="${state.stageSubTab === 'staged'}">
          <span>Staged Items (To Print)</span>
          <span class="oms-stage-tab-count">${Number(stSum.pendingUnits || 0)}</span>
        </button>
        <button type="button" class="oms-stage-tab-btn${state.stageSubTab === 'processed' ? ' is-active' : ''}" data-stage-subtab="processed" role="tab" aria-selected="${state.stageSubTab === 'processed'}">
          <span>Processed</span>
          <span class="oms-stage-tab-count">${Number(stSum.processedUnits || 0)}</span>
        </button>
      </div>`;

    if (state.stageSubTab === 'staged') {
      const totalSelectedUnits = selectedReady.reduce((sum, p) => {
        const raw = state.stageMoveQty[p.key];
        const qty = raw !== undefined && raw !== '' ? Math.min(p.stagedQty, Math.max(1, Math.round(Number(raw) || 0))) : p.stagedQty;
        return sum + qty;
      }, 0);

      els.main.innerHTML = `
        ${kpiHtml}
        <div class="oms-stage-toolbar">
          <div class="oms-stage-filters">
            <input class="ed-input" id="stage-search" type="search" style="min-width:210px" placeholder="Search product, SKU, variant, order..." value="${esc(state.stageSearch)}" />
            <select class="ed-select" id="stage-mode-filter" style="width:auto">
              <option value="all"${state.stageModeFilter === 'all' ? ' selected' : ''}>All Craft Modes</option>
              ${modeEntries.map(([k, m]) => `<option value="${esc(k)}"${state.stageModeFilter === k ? ' selected' : ''}>${esc(m.label || k)}</option>`).join('')}
            </select>
            <label class="ed-checkbox-row" style="font-size:0.8rem">
              <input type="checkbox" id="chk-stage-show-zero"${state.stageShowZero ? ' checked' : ''} />
              <span>Show all website products (${(staging.products || []).length})</span>
            </label>
          </div>
          <div class="oms-stage-filters">
            <label class="ed-checkbox-row" style="font-size:0.78rem" title="Also advance touched New/Confirmed orders to Printing">
              <input type="checkbox" id="chk-stage-mark-printing"${state.stageMarkPrinting ? ' checked' : ''} />
              <span>Mark orders "Printing"</span>
            </label>
            <input class="ed-input" id="stage-batch-note" style="width:185px" placeholder="Batch note (optional)..." value="${esc(state.stageNote)}" />
            <button type="button" class="ed-btn ed-btn-primary" id="btn-move-to-processed"${selectedReady.length && !state.stageActionBusy ? '' : ' disabled'}>
              ${state.stageActionBusy ? 'Moving…' : `Move Selected to Processed (${totalSelectedUnits}) →`}
            </button>
          </div>
        </div>

        <div class="ed-card" style="padding:0;overflow:hidden">
          <div class="adm-list-toolbar">
            <label class="adm-select-all-label">
              <input type="checkbox" id="chk-stage-select-all"${allReadySelected ? ' checked' : ''}${selectableRows.length ? '' : ' disabled'} />
              <span>Select all ready to print (${selectableRows.length})</span>
            </label>
            <span class="ed-help" style="margin:0">Showing ${filteredProducts.length} product(s)</span>
          </div>
          <div class="adm-table-wrap">
            <table class="adm-table">
              <thead>
                <tr>
                  <th style="width:36px"></th>
                  <th>Product</th>
                  <th>Variant / Colour / Stock Breakdown</th>
                  <th>Orders</th>
                  <th class="is-num">To Print</th>
                  <th class="is-num">Move Qty</th>
                </tr>
              </thead>
              <tbody>
                ${filteredProducts.length ? filteredProducts.map((p) => {
                  const thumb = resolveCatalogThumb(p.image);
                  const isReady = p.stagedQty > 0;
                  const checked = isReady && state.selectedStageKeys.has(p.key);
                  const moveVal = state.stageMoveQty[p.key] !== undefined ? state.stageMoveQty[p.key] : (isReady ? p.stagedQty : 0);
                  return `
                    <tr class="${isReady ? '' : 'oms-stage-row-empty'}">
                      <td>
                        <input type="checkbox" class="adm-list-check" data-stage-select="${esc(p.key)}" aria-label="Select ${esc(p.name)}"${checked ? ' checked' : ''}${isReady ? '' : ' disabled'} />
                      </td>
                      <td>
                        <div class="oms-stage-prod-cell">
                          ${thumb ? `<img class="oms-stage-thumb" src="${esc(thumb)}" alt="" />` : '<div class="oms-stage-thumb"></div>'}
                          <div>
                            <strong>${esc(p.name)}</strong>${p.soldOut ? ' <span class="adm-badge is-danger">Sold Out</span>' : (p.launchingSoon ? ' <span class="adm-badge is-warn">Launching Soon</span>' : '')}
                            <div class="ed-help" style="margin:2px 0 0">${esc(p.sku || 'No SKU')} · ${esc(p.modeLabel || p.categoryLabel || 'Catalog')}</div>
                          </div>
                        </div>
                      </td>
                      <td>${renderStagedSpecsHtml(p.stagedSpecs)}</td>
                      <td>${renderStageOrdersHtml(p.stagedOrders)}</td>
                      <td class="is-num">
                        <span class="oms-qty-badge${isReady ? '' : ' is-zero'}">${p.stagedQty}</span>
                      </td>
                      <td class="is-num">
                        ${isReady ? `
                          <div class="oms-move-qty-wrap">
                            <input type="number" class="ed-input oms-move-qty-input" min="1" max="${p.stagedQty}" step="1" data-stage-qty="${esc(p.key)}" value="${esc(String(moveVal))}" aria-label="Move quantity for ${esc(p.name)}" />
                            <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" data-quick-process="${esc(p.key)}"${state.stageActionBusy ? ' disabled' : ''}>Move →</button>
                          </div>` : '<span class="ed-help">—</span>'}
                      </td>
                    </tr>`;
                }).join('') : '<tr><td colspan="6" class="ed-empty">No products match your filter.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>`;
      return;
    }

    // Processed Sub-Tab
    els.main.innerHTML = `
      ${kpiHtml}
      <div class="oms-stage-toolbar">
        <div class="oms-stage-filters">
          <input class="ed-input" id="stage-search" type="search" style="min-width:210px" placeholder="Search processed products..." value="${esc(state.stageSearch)}" />
          <select class="ed-select" id="stage-mode-filter" style="width:auto">
            <option value="all"${state.stageModeFilter === 'all' ? ' selected' : ''}>All Craft Modes</option>
            ${modeEntries.map(([k, m]) => `<option value="${esc(k)}"${state.stageModeFilter === k ? ' selected' : ''}>${esc(m.label || k)}</option>`).join('')}
          </select>
        </div>
        <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" data-stage-subtab="staged">← Back to Staged Items</button>
      </div>

      <div class="ed-card" style="margin-bottom:16px">
        <div class="ed-card-header">
          <div>
            <h2 class="ed-card-title">Processed Products Summary (${processedProducts.length})</h2>
            <p class="ed-help" style="margin:2px 0 0">Total quantities moved into Processed from your staged orders. Use Move Back if a batch needs re-printing.</p>
          </div>
        </div>
        <div class="adm-table-wrap">
          <table class="adm-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Processed Specs</th>
                <th>Orders</th>
                <th class="is-num">Processed Qty</th>
                <th class="is-num">Action</th>
              </tr>
            </thead>
            <tbody>
              ${processedProducts.length ? processedProducts.map((p) => {
                const thumb = resolveCatalogThumb(p.image);
                return `
                  <tr>
                    <td>
                      <div class="oms-stage-prod-cell">
                        ${thumb ? `<img class="oms-stage-thumb" src="${esc(thumb)}" alt="" />` : '<div class="oms-stage-thumb"></div>'}
                        <div>
                          <strong>${esc(p.name)}</strong>
                          <div class="ed-help" style="margin:2px 0 0">${esc(p.sku || 'No SKU')} · ${esc(p.modeLabel || p.categoryLabel || 'Catalog')}</div>
                        </div>
                      </div>
                    </td>
                    <td>${renderStagedSpecsHtml(p.processedSpecs)}</td>
                    <td>${renderStageOrdersHtml(p.processedOrders)}</td>
                    <td class="is-num"><span class="oms-qty-badge is-processed">${p.processedQty}</span></td>
                    <td class="is-num">
                      <button type="button" class="ed-btn ed-btn-ghost ed-btn-sm" data-revert-product="${esc(p.key)}"${state.stageActionBusy ? ' disabled' : ''}>Move Back to Staged</button>
                    </td>
                  </tr>`;
              }).join('') : '<tr><td colspan="5" class="ed-empty">No processed items yet. Select ready products in <strong>Staged Items</strong> and click <strong>Move Selected to Processed</strong>.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div class="ed-card">
        <div class="ed-card-header">
          <div>
            <h2 class="ed-card-title">Processed Batch History (${batches.length})</h2>
            <p class="ed-help" style="margin:2px 0 0">Timestamped production runs moved to Processed.</p>
          </div>
        </div>
        <div class="ed-repeat-list">
          ${batches.length ? batches.map((b) => {
            const allocs = Array.isArray(b.allocations) ? b.allocations : [];
            return `
              <div class="oms-batch-card">
                <div class="oms-batch-head">
                  <div>
                    <strong>${esc(b.id)}</strong> · <span class="adm-badge is-ok">${Number(b.totalQty || 0)} unit(s)</span>
                    <span class="ed-help" style="margin-left:8px">${formatDate(b.createdAt)}${b.note ? ` · Note: <em>${esc(b.note)}</em>` : ''}</span>
                  </div>
                  <button type="button" class="ed-btn ed-btn-ghost ed-btn-sm" data-revert-batch="${esc(b.id)}"${state.stageActionBusy ? ' disabled' : ''}>Revert Batch to Staged</button>
                </div>
                <div class="oms-spec-list">
                  ${allocs.map((a) => `
                    <span class="oms-spec-chip">
                      <strong>${a.qty}×</strong>
                      <span>${esc(a.name)}</span>
                      ${a.variant ? `<span style="opacity:0.75">(${esc(a.variant)})</span>` : ''}
                      <span style="opacity:0.6">· ${esc(a.color)} · ${esc(a.texture)} ·</span>
                      <button type="button" class="oms-order-chip" style="margin:0" data-jump-order="${esc(a.receipt)}">${esc(a.receipt)}</button>
                    </span>`).join('')}
                </div>
              </div>`;
          }).join('') : '<div class="ed-empty">No print batches recorded yet.</div>'}
        </div>
      </div>`;
  }

  function render() {
    updateSidebarCounts();
    if (state.loading && !state.orders.length) {
      els.main.innerHTML = '<div class="ed-card"><div class="ed-empty">Loading orders…</div></div>';
      return;
    }

    if (state.queue === 'staged') {
      renderStagedWorkspace();
      return;
    }

    const s = state.summary || {};
    const filtered = getFilteredOrders();
    const selected = getSelectedOrder();
    const isTrashView = state.queue === 'trash';
    const selectedInViewCount = filtered.filter((o) => state.selectedReceipts.has(o.receipt)).length;
    const allInViewSelected = filtered.length > 0 && selectedInViewCount === filtered.length;

    els.main.innerHTML = `
      <div class="ed-section-head">
        <div>
          <p class="ed-kicker">Fulfillment &amp; Dispatch</p>
          <h1 class="ed-title">Order Management (OMS)</h1>
          <p class="ed-subtitle">Track incoming orders, update payment and printing statuses, manage courier AWB tracking, and record manual orders.</p>
        </div>
      </div>

      ${state.loadError ? `
        <div class="adm-notice" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <span><strong>Error loading orders:</strong> ${esc(state.loadError)}</span>
          <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-oms-retry">Retry</button>
        </div>` : ''}

      <div class="adm-kpi-grid">
        <div class="adm-kpi-card">
          <span class="adm-kpi-label">Total Orders</span>
          <span class="adm-kpi-val">${Number(s.totalOrders || 0)}</span>
          <span class="adm-kpi-sub">${Number(s.cancelled || 0)} cancelled</span>
        </div>
        <div class="adm-kpi-card">
          <span class="adm-kpi-label">New / Confirmed</span>
          <span class="adm-kpi-val">${Number(s.newOrPending || 0)}</span>
          <span class="adm-kpi-sub">Awaiting pressroom</span>
        </div>
        <div class="adm-kpi-card">
          <span class="adm-kpi-label">In Production</span>
          <span class="adm-kpi-val">${Number(s.inProduction || 0)}</span>
          <span class="adm-kpi-sub">Printing or packed</span>
        </div>
        <div class="adm-kpi-card">
          <span class="adm-kpi-label">Shipped / Delivered</span>
          <span class="adm-kpi-val">${Number(s.shippedOrDelivered || 0)}</span>
          <span class="adm-kpi-sub">Dispatched orders</span>
        </div>
        <div class="adm-kpi-card">
          <span class="adm-kpi-label">Amount Received</span>
          <span class="adm-kpi-val">${inr(s.totalReceived || 0)}</span>
          <span class="adm-kpi-sub">Collected across orders</span>
        </div>
      </div>

      <div class="ed-products-layout">
        <div class="ed-product-list-panel">
          <div class="ed-list-filters">
            <input class="ed-input" id="oms-search" type="search" placeholder="Search receipt, customer, phone..." value="${esc(state.search)}" />
            <select class="ed-select" id="oms-pay-filter">
              <option value="all"${state.paymentFilter === 'all' ? ' selected' : ''}>All Payments</option>
              ${Object.entries(PAYMENT_LABELS).map(([k, lbl]) => `<option value="${esc(k)}"${state.paymentFilter === k ? ' selected' : ''}>${esc(lbl)}</option>`).join('')}
            </select>
          </div>
          <div class="adm-list-toolbar${isTrashView ? ' is-trash' : ''}" id="oms-list-toolbar">
            <label class="adm-select-all-label">
              <input type="checkbox" id="chk-oms-select-all"${allInViewSelected ? ' checked' : ''}${filtered.length ? '' : ' disabled'} />
              <span>${selectedInViewCount ? `${selectedInViewCount} selected` : `Select (${filtered.length})`}</span>
            </label>
            <div class="adm-more-wrap" id="oms-bulk-dropdown">
              <button type="button" class="adm-more-btn" id="btn-oms-bulk-menu" aria-haspopup="true" aria-expanded="${state.bulkMenuOpen ? 'true' : 'false'}" title="Actions for selected orders">⋯</button>
              <div class="adm-more-menu" id="oms-bulk-menu"${state.bulkMenuOpen ? '' : ' hidden'}>
                ${isTrashView ? `
                  <button type="button" id="act-bulk-restore"${selectedInViewCount ? '' : ' disabled'}>Restore Selected (${selectedInViewCount})</button>
                  <button type="button" class="is-danger" id="act-bulk-delete-forever"${selectedInViewCount ? '' : ' disabled'}>Delete Totally Forever (${selectedInViewCount})</button>
                ` : `
                  <button type="button" id="act-bulk-stickers"${selectedInViewCount ? '' : ' disabled'}>Print A6 Stickers (${selectedInViewCount})</button>
                  <hr />
                  <button type="button" class="is-danger" id="act-bulk-trash"${selectedInViewCount ? '' : ' disabled'}>Delete Selected (${selectedInViewCount})</button>
                `}
              </div>
            </div>
          </div>
          <div class="ed-product-items">
            ${filtered.length ? filtered.map((o) => {
      const qa = isQaOrder(o);
      const isSelected = selected && o.receipt === selected.receipt;
      const isChecked = state.selectedReceipts.has(o.receipt);
      return `
                <div class="adm-list-row">
                  <label class="adm-list-row-check">
                    <input type="checkbox" class="adm-list-check" data-order-select="${esc(o.receipt)}" aria-label="Select order ${esc(o.receipt)}"${isChecked ? ' checked' : ''} />
                  </label>
                  <button type="button" class="adm-list-item${isSelected ? ' is-selected' : ''}" data-select-receipt="${esc(o.receipt)}">
                    <div class="adm-list-item-top">
                      <span class="adm-list-item-title">${esc(o.receipt)}${qa ? ' [QA]' : ''}</span>
                      <span class="adm-list-item-amount">${inr(o.total)}</span>
                    </div>
                    <div class="adm-list-item-meta">
                      ${esc((o.customer && o.customer.name) || 'Unknown')} · <span class="oms-fulfill-pill ${fulfillmentPillClass(o.fulfillment_status)}">${esc(FULFILLMENT_LABELS[o.fulfillment_status] || o.fulfillment_status)}</span> · ${esc(PAYMENT_LABELS[o.status] || o.status)}
                    </div>
                  </button>
                  ${!o.trashed ? `<div class="adm-list-row-stage">${renderStageButtonHtml(o, { compact: true })}</div>` : ''}
                </div>`;
    }).join('') : `<div class="ed-empty">${isTrashView ? 'Trash is empty.' : (state.queue === 'qa' ? 'No QA Mode orders found.' : 'No orders found.')}</div>`}
          </div>
        </div>

        <div class="ed-product-editor">
          ${renderOrderInspector(selected)}
        </div>
      </div>
    `;
  }

  async function fetchOrders({ silent = false } = {}) {
    try {
      const res = await fetch('/api/admin/oms/orders', { credentials: 'same-origin' });
      const out = await res.json().catch(() => null);
      if (!res.ok || !out?.ok) throw new Error(out?.error || `Could not load orders (HTTP ${res.status}).`);
      state.orders = out.orders || [];
      const validReceipts = new Set(state.orders.map((o) => o.receipt));
      state.selectedReceipts = new Set([...state.selectedReceipts].filter((r) => validReceipts.has(r)));
      state.summary = out.summary || {};
      if (out.staging) {
        state.staging = out.staging;
        const readyKeys = new Set((out.staging.products || []).filter((p) => p.stagedQty > 0).map((p) => p.key));
        state.selectedStageKeys = new Set([...state.selectedStageKeys].filter((k) => readyKeys.has(k)));
      }
      state.shiprocketConfigured = Boolean(out.shiprocketConfigured);
      state.smtpConfigured = Boolean(out.smtpConfigured);
      state.textMessagingConfigured = Boolean(out.textMessagingConfigured);
      state.loading = false;
      state.loadError = '';
      state.dirtyOrder = false;
      render();
      if (!silent) showToast('Orders refreshed.');
    } catch (err) {
      state.loading = false;
      state.loadError = err.message || 'Could not load orders.';
      render();
      if (!silent) showToast(state.loadError);
    }
  }

  /* ---------------- New Manual Order Modal ---------------- */
  function createDefaultLineItem() {
    const p = (storeData.products && storeData.products[0]) || null;
    return {
      productId: p ? p.id : 'custom',
      name: p ? p.name : 'Custom Stationery Order',
      sku: p ? (p.sku || '') : '',
      price: p ? Number(p.price || 0) : 0,
      costPrice: p ? Number(p.costPrice || 0) : 0,
      quantity: 1,
      color: (p && p.colors && p.colors[0] && p.colors[0].name) || 'Standard',
      texture: (p && p.textures && p.textures[0]) || 'Standard Stock',
    };
  }

  function renderNewOrderItems() {
    const container = $('new-ord-items');
    if (!container) return;
    const products = Array.isArray(storeData.products) ? storeData.products : [];
    container.innerHTML = state.newItems.map((item, idx) => `
      <div class="adm-order-line-row" data-new-item-idx="${idx}">
        <div class="ed-field">
          <label>Product</label>
          <select class="ed-select" data-new-item-field="productId">
            ${products.map((p) => `<option value="${esc(p.id)}"${item.productId === p.id ? ' selected' : ''}>${esc(p.name)} (${inr(p.price)})</option>`).join('')}
            <option value="custom"${item.productId === 'custom' ? ' selected' : ''}>Custom Item</option>
          </select>
        </div>
        <div class="ed-field">
          <label>Qty</label>
          <input class="ed-input" type="number" min="1" step="1" data-new-item-field="quantity" value="${item.quantity}" />
        </div>
        <div class="ed-field">
          <label>Unit ₹</label>
          <input class="ed-input" type="number" min="0" step="1" data-new-item-field="price" value="${item.price}" />
        </div>
        <div class="ed-field">
          <label>Cost ₹</label>
          <input class="ed-input" type="number" min="0" step="1" data-new-item-field="costPrice" value="${item.costPrice}" />
        </div>
        <button type="button" class="ed-btn-mini" style="color:var(--danger);height:36px" data-new-item-del ${state.newItems.length <= 1 ? 'disabled' : ''}>✕</button>
      </div>
    `).join('');
  }

  function openNewOrderModal() {
    state.newItems = [createDefaultLineItem()];
    $('oms-new-order-form').reset();
    $('new-ord-shipping').value = String(Number(storeData.settings?.shippingFee ?? 80));
    renderNewOrderItems();
    els.modalBackdrop.hidden = false;
  }

  function closeNewOrderModal() {
    els.modalBackdrop.hidden = true;
  }

  /* ---------------- Export CSV ---------------- */
  function csvCell(v) {
    let s = String(v ?? '');
    if (/^[=@\t\r]/.test(s) || /^[+-](?![\d\s]*$)/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  }

  function exportCsv() {
    const header = [
      'Receipt', 'Created At', 'Paid At', 'Source', 'Payment Status', 'Fulfillment Status',
      'Customer', 'Phone', 'Email', 'City', 'State', 'PIN', 'Items', 'Subtotal', 'Discount',
      'Coupon', 'Shipping', 'Total', 'Amount Received', 'Cost', 'Net Profit', 'Courier', 'AWB',
    ];
    const rows = state.orders.filter((o) => !o.trashed).map((o) => {
      const c = o.customer || {};
      const itemsText = (o.items || []).map((i) => `${i.name} x${i.quantity}`).join(' | ');
      return [
        o.receipt, o.created_at, o.paid_at, o.source, o.status, o.fulfillment_status,
        c.name, c.phone, c.email, c.city, c.state, c.pincode, itemsText, o.subtotal, o.discount || 0,
        o.coupon_code || '', o.shipping, o.total, o.amount_received, o.cost, o.profit,
        o.shiprocket_courier || '', o.shiprocket_awb || '',
      ];
    });
    const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `halftoned-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------------- Event Listeners ---------------- */
  $('oms-nav').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-queue]');
    if (!btn) return;
    state.queue = btn.dataset.queue;
    state.bulkMenuOpen = false;
    state.dirtyOrder = false;
    render();
  });

  document.addEventListener('click', (e) => {
    if (state.bulkMenuOpen && !e.target.closest('#oms-bulk-dropdown')) {
      state.bulkMenuOpen = false;
      const menu = $('oms-bulk-menu');
      const btn = $('btn-oms-bulk-menu');
      if (menu) menu.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
  });

  $('btn-oms-refresh').addEventListener('click', () => fetchOrders({ silent: false }));
  $('btn-oms-export').addEventListener('click', exportCsv);
  $('btn-oms-new').addEventListener('click', openNewOrderModal);
  $('btn-oms-modal-close').addEventListener('click', closeNewOrderModal);
  $('btn-oms-modal-cancel').addEventListener('click', closeNewOrderModal);
  els.modalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.modalBackdrop) closeNewOrderModal();
  });

  $('btn-new-ord-add-item').addEventListener('click', () => {
    state.newItems.push(createDefaultLineItem());
    renderNewOrderItems();
  });

  $('new-ord-items').addEventListener('change', (e) => {
    const row = e.target.closest('[data-new-item-idx]');
    if (!row) return;
    const item = state.newItems[Number(row.dataset.newItemIdx)];
    if (!item) return;
    const field = e.target.dataset.newItemField;
    if (field === 'productId') {
      const prod = (storeData.products || []).find((p) => p.id === e.target.value);
      item.productId = e.target.value;
      if (prod) {
        item.name = prod.name;
        item.sku = prod.sku || '';
        item.price = Number(prod.price || 0);
        item.costPrice = Number(prod.costPrice || 0);
        item.color = (prod.colors && prod.colors[0] && prod.colors[0].name) || 'Standard';
        item.texture = (prod.textures && prod.textures[0]) || 'Standard Stock';
      } else {
        item.name = 'Custom Order Item';
      }
      renderNewOrderItems();
    } else if (field === 'quantity' || field === 'price' || field === 'costPrice') {
      item[field] = Math.max(field === 'quantity' ? 1 : 0, Math.round(Number(e.target.value || 0)));
    }
  });

  $('new-ord-items').addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-new-item-del]');
    if (!delBtn || state.newItems.length <= 1) return;
    const row = delBtn.closest('[data-new-item-idx]');
    state.newItems.splice(Number(row.dataset.newItemIdx), 1);
    renderNewOrderItems();
  });

  $('oms-new-order-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = $('btn-oms-create-submit');
    submitBtn.disabled = true;
    const payload = {
      source: $('new-ord-source').value,
      status: $('new-ord-payment').value,
      fulfillment_status: $('new-ord-fulfillment').value,
      shipping: Math.max(0, Number($('new-ord-shipping').value || 0)),
      couponCode: ($('new-ord-coupon').value || '').trim().toUpperCase(),
      admin_notes: ($('new-ord-notes').value || '').trim(),
      items: state.newItems,
      customer: {
        name: $('new-ord-name').value.trim(),
        phone: $('new-ord-phone').value.trim(),
        email: $('new-ord-email').value.trim(),
        address: $('new-ord-address').value.trim(),
        city: $('new-ord-city').value.trim(),
        state: $('new-ord-state').value.trim(),
        pincode: $('new-ord-pincode').value.trim(),
      },
    };
    const discRaw = $('new-ord-discount').value.trim();
    if (discRaw !== '') payload.discount = Math.max(0, Number(discRaw));

    try {
      const res = await fetch('/api/admin/oms/orders', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const out = await res.json().catch(() => null);
      if (!res.ok || !out?.ok) throw new Error(out?.error || 'Could not create order.');
      closeNewOrderModal();
      state.selectedReceipt = out.order.receipt;
      state.queue = 'all';
      await fetchOrders({ silent: true });
      showToast(`Order ${out.order.receipt} created!`);
    } catch (err) {
      showToast(err.message);
    } finally {
      submitBtn.disabled = false;
    }
  });

  els.main.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'ord-wa-message') return;
    if (t.id === 'oms-search') {
      state.search = t.value;
      render();
      const next = $('oms-search');
      if (next) {
        next.focus();
        next.setSelectionRange(next.value.length, next.value.length);
      }
      return;
    }

    if (t.id === 'stage-search') {
      state.stageSearch = t.value;
      render();
      const next = $('stage-search');
      if (next) {
        next.focus();
        next.setSelectionRange(next.value.length, next.value.length);
      }
      return;
    }
    if (t.id === 'stage-batch-note') {
      state.stageNote = t.value;
      return;
    }
    if (t.dataset && t.dataset.stageQty) {
      state.stageMoveQty[t.dataset.stageQty] = t.value;
      return;
    }

    const form = t.closest('#oms-order-form');
    if (form) {
      state.dirtyOrder = true;
      updateSidebarCounts();
      if (t.name === 'fulfillment_status') {
        const spot = form.querySelector('.oms-fulfillment-spotlight');
        const pill = $('ord-fulfill-live-pill');
        const pillCls = fulfillmentPillClass(t.value);
        if (spot) spot.className = `oms-fulfillment-spotlight ${pillCls}`;
        if (pill) {
          pill.className = `oms-fulfill-pill ${pillCls}`;
          pill.textContent = FULFILLMENT_LABELS[t.value] || t.value;
        }
        form.querySelectorAll('[data-quick-fulfillment]').forEach((btn) => {
          btn.classList.toggle('is-active', btn.dataset.quickFulfillment === t.value);
        });
      }
      const order = getSelectedOrder();
      if (order && (t.name === 'discount' || t.name === 'shipping')) {
        const sub = Number(order.subtotal || 0);
        const disc = Math.min(sub, Math.max(0, Number(form.discount.value || 0)));
        const ship = Math.max(0, Number(form.shipping.value || 0));
        form.total.value = String(Math.max(0, sub - disc) + ship);
      }
      if (t.name === 'status' && form.status.value === 'paid' && Number(form.amount_received.value || 0) === 0) {
        form.amount_received.value = form.total.value;
      }
      if (t.name === 'status' && form.status.value === 'cancelled') {
        form.amount_received.value = '0';
        form.fulfillment_status.value = 'cancelled';
      }
      const rec = Number(form.amount_received.value || 0);
      const cost = Number(form.cost.value || 0);
      const ship = Number(form.shipping.value || 0);
      const previewEl = $('ord-profit-preview');
      if (previewEl) previewEl.textContent = inr(rec > 0 ? rec - cost - ship : 0);
      if (t.id === 'ord-cust-phone') {
        const waBtn = $('btn-send-wa-confirm');
        if (waBtn) waBtn.disabled = !normalizeWaDigits(t.value);
      }
    }
  });

  els.main.addEventListener('change', (e) => {
    if (e.target.id === 'stage-mode-filter') {
      state.stageModeFilter = e.target.value;
      render();
      return;
    }

    if (e.target.id === 'chk-stage-show-zero') {
      state.stageShowZero = e.target.checked;
      render();
      return;
    }

    if (e.target.id === 'chk-stage-mark-printing') {
      state.stageMarkPrinting = e.target.checked;
      return;
    }

    if (e.target.id === 'chk-stage-select-all') {
      const readyKeys = getReadyStageProducts().filter((p) => p.stagedQty > 0).map((p) => p.key);
      if (e.target.checked) readyKeys.forEach((k) => state.selectedStageKeys.add(k));
      else readyKeys.forEach((k) => state.selectedStageKeys.delete(k));
      render();
      return;
    }

    const stageSelKey = e.target.dataset && e.target.dataset.stageSelect;
    if (stageSelKey) {
      if (e.target.checked) state.selectedStageKeys.add(stageSelKey);
      else state.selectedStageKeys.delete(stageSelKey);
      render();
      return;
    }

    if (e.target.id === 'oms-pay-filter') {
      state.paymentFilter = e.target.value;
      render();
      return;
    }

    if (e.target.id === 'chk-oms-select-all') {
      const visibleReceipts = getFilteredOrders().map((o) => o.receipt);
      if (e.target.checked) {
        visibleReceipts.forEach((r) => state.selectedReceipts.add(r));
      } else {
        visibleReceipts.forEach((r) => state.selectedReceipts.delete(r));
      }
      render();
      return;
    }

    const orderReceipt = e.target.dataset && e.target.dataset.orderSelect;
    if (orderReceipt) {
      if (e.target.checked) {
        state.selectedReceipts.add(orderReceipt);
      } else {
        state.selectedReceipts.delete(orderReceipt);
      }
      render();
    }
  });

  function openPrintWindow(type, receipts) {
    if (!receipts.length) {
      showToast('Select at least one order first.');
      return;
    }
    if (!omsBasePath) {
      showToast('OMS print path is unavailable.');
      return;
    }
    const url = `${omsBasePath}/print?type=${encodeURIComponent(type)}&receipts=${encodeURIComponent(receipts.join(','))}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async function runOrderBatchAction(endpoint, receipts, verbLabel) {
    if (!receipts.length) return;
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ receipts }),
      });
      const out = await res.json().catch(() => null);
      if (!res.ok || !out?.ok) throw new Error(out?.error || 'Order action failed.');
      receipts.forEach((r) => state.selectedReceipts.delete(r));
      if (receipts.includes(state.selectedReceipt)) state.selectedReceipt = null;
      state.bulkMenuOpen = false;
      await fetchOrders({ silent: true });
      showToast(`${verbLabel} ${receipts.length} order(s).`);
    } catch (err) {
      showToast(err.message);
      render();
    }
  }

  async function toggleOrderStage(receipt) {
    if (!receipt || state.stagingBusyReceipts.has(receipt)) return;
    state.stagingBusyReceipts.add(receipt);
    render();
    try {
      const res = await fetch(`/api/admin/oms/orders/${encodeURIComponent(receipt)}/stage`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const out = await res.json().catch(() => null);
      if (!res.ok || !out?.ok) throw new Error(out?.error || 'Could not update staging status.');
      if (out.orders) state.orders = out.orders;
      if (out.summary) state.summary = out.summary;
      if (out.staging) state.staging = out.staging;
      showToast(out.order?.staged
        ? `Staged ${receipt} — items added to Staged Items.`
        : `Unstaged ${receipt} — removed from Staged Items.`);
    } catch (err) {
      showToast(err.message || 'Could not stage order.');
    } finally {
      state.stagingBusyReceipts.delete(receipt);
      render();
    }
  }

  async function processStageSelections(selections) {
    if (!selections.length || state.stageActionBusy) return;
    state.stageActionBusy = true;
    render();
    try {
      const res = await fetch('/api/admin/oms/staging/process', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          selections,
          markPrinting: state.stageMarkPrinting,
          note: state.stageNote,
        }),
      });
      const out = await res.json().catch(() => null);
      if (!res.ok || !out?.ok) throw new Error(out?.error || 'Could not move items to Processed.');
      if (out.orders) state.orders = out.orders;
      if (out.summary) state.summary = out.summary;
      if (out.staging) state.staging = out.staging;
      selections.forEach((s) => {
        delete state.stageMoveQty[s.key];
        state.selectedStageKeys.delete(s.key);
      });
      state.stageNote = '';
      showToast(`Moved ${out.batch?.totalQty || 0} unit(s) to Processed (${out.batch?.id || ''}).`);
    } catch (err) {
      showToast(err.message || 'Failed to process staged items.');
    } finally {
      state.stageActionBusy = false;
      render();
    }
  }

  async function quickUpdateFulfillment(receipt, fulfillmentStatus) {
    if (!receipt || !fulfillmentStatus) return;
    if (state.dirtyOrder) {
      const sel = $('ord-fulfillment');
      if (sel) {
        sel.value = fulfillmentStatus;
        sel.dispatchEvent(new Event('input', { bubbles: true }));
      }
      showToast(`Selected "${FULFILLMENT_LABELS[fulfillmentStatus] || fulfillmentStatus}" — click Save Order Changes below.`);
      return;
    }
    state.saving = true;
    render();
    try {
      const res = await fetch(`/api/admin/oms/orders/${encodeURIComponent(receipt)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fulfillment_status: fulfillmentStatus }),
      });
      const out = await res.json().catch(() => null);
      if (!res.ok || !out?.ok) throw new Error(out?.error || 'Could not update fulfillment status.');
      state.saving = false;
      await fetchOrders({ silent: true });
      showToast(`Fulfillment updated to ${FULFILLMENT_LABELS[fulfillmentStatus] || fulfillmentStatus}.`);
    } catch (err) {
      state.saving = false;
      render();
      showToast(err.message);
    }
  }

  els.main.addEventListener('click', async (e) => {
    const stageToggleBtn = e.target.closest('[data-stage-toggle]');
    if (stageToggleBtn) {
      await toggleOrderStage(stageToggleBtn.dataset.stageToggle);
      return;
    }

    const quickFulfillBtn = e.target.closest('[data-quick-fulfillment]');
    if (quickFulfillBtn) {
      const order = getSelectedOrder();
      if (order) await quickUpdateFulfillment(order.receipt, quickFulfillBtn.dataset.quickFulfillment);
      return;
    }

    const subTabBtn = e.target.closest('[data-stage-subtab]');
    if (subTabBtn) {
      state.stageSubTab = subTabBtn.dataset.stageSubtab === 'processed' ? 'processed' : 'staged';
      render();
      return;
    }

    const jumpOrderBtn = e.target.closest('[data-jump-order]');
    if (jumpOrderBtn) {
      state.queue = 'all';
      state.selectedReceipt = jumpOrderBtn.dataset.jumpOrder;
      state.dirtyOrder = false;
      render();
      return;
    }

    if (e.target.id === 'btn-jump-unstaged-orders') {
      state.queue = 'all';
      state.dirtyOrder = false;
      render();
      return;
    }

    if (e.target.id === 'btn-print-pressroom-sheet') {
      if (!omsBasePath) return;
      const mode = state.stageModeFilter || 'all';
      window.open(`${omsBasePath}/print-staging?mode=${encodeURIComponent(mode)}`, '_blank', 'noopener,noreferrer');
      return;
    }

    if (e.target.id === 'btn-move-to-processed') {
      const ready = getReadyStageProducts().filter((p) => p.stagedQty > 0 && state.selectedStageKeys.has(p.key));
      const selections = ready.map((p) => {
        const raw = state.stageMoveQty[p.key];
        const qty = raw !== undefined && raw !== '' ? Math.min(p.stagedQty, Math.max(1, Math.round(Number(raw) || p.stagedQty))) : p.stagedQty;
        return { key: p.key, qty };
      });
      await processStageSelections(selections);
      return;
    }

    const quickProcessBtn = e.target.closest('[data-quick-process]');
    if (quickProcessBtn) {
      const key = quickProcessBtn.dataset.quickProcess;
      const p = (state.staging?.products || []).find((item) => item.key === key);
      if (!p || p.stagedQty <= 0) return;
      const raw = state.stageMoveQty[key];
      const qty = raw !== undefined && raw !== '' ? Math.min(p.stagedQty, Math.max(1, Math.round(Number(raw) || p.stagedQty))) : p.stagedQty;
      await processStageSelections([{ key, qty }]);
      return;
    }

    const revertBatchBtn = e.target.closest('[data-revert-batch]');
    if (revertBatchBtn) {
      const batchId = revertBatchBtn.dataset.revertBatch;
      if (!confirm(`Move batch ${batchId} back into Staged Items?`)) return;
      state.stageActionBusy = true;
      render();
      try {
        const res = await fetch(`/api/admin/oms/staging/batches/${encodeURIComponent(batchId)}/revert`, {
          method: 'POST',
          credentials: 'same-origin',
        });
        const out = await res.json().catch(() => null);
        if (!res.ok || !out?.ok) throw new Error(out?.error || 'Could not revert batch.');
        if (out.orders) state.orders = out.orders;
        if (out.summary) state.summary = out.summary;
        if (out.staging) state.staging = out.staging;
        showToast(`Moved batch ${batchId} back to Staged Items.`);
      } catch (err) {
        showToast(err.message);
      } finally {
        state.stageActionBusy = false;
        render();
      }
      return;
    }

    const revertProdBtn = e.target.closest('[data-revert-product]');
    if (revertProdBtn) {
      const key = revertProdBtn.dataset.revertProduct;
      if (!confirm('Move all processed units for this product back into Staged Items?')) return;
      state.stageActionBusy = true;
      render();
      try {
        const res = await fetch('/api/admin/oms/staging/revert-product', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key }),
        });
        const out = await res.json().catch(() => null);
        if (!res.ok || !out?.ok) throw new Error(out?.error || 'Could not revert product.');
        if (out.orders) state.orders = out.orders;
        if (out.summary) state.summary = out.summary;
        if (out.staging) state.staging = out.staging;
        showToast('Moved processed quantities back to Staged Items.');
      } catch (err) {
        showToast(err.message);
      } finally {
        state.stageActionBusy = false;
        render();
      }
      return;
    }

    if (e.target.id === 'btn-oms-retry') {
      fetchOrders({ silent: false });
      return;
    }

    const selectBtn = e.target.closest('[data-select-receipt]');
    if (selectBtn) {
      state.selectedReceipt = selectBtn.dataset.selectReceipt;
      state.dirtyOrder = false;
      render();
      return;
    }

    if (e.target.id === 'btn-copy-wa-confirm') {
      const msg = ($('ord-wa-message')?.value || '').trim();
      if (!msg) return;
      try {
        await navigator.clipboard.writeText(msg);
        showToast('WhatsApp confirmation message copied.');
      } catch {
        const area = $('ord-wa-message');
        if (area) {
          area.select();
          showToast('Message selected — press Ctrl+C to copy.');
        }
      }
      return;
    }

    if (e.target.id === 'btn-send-wa-confirm') {
      const order = getSelectedOrder();
      if (!order) return;
      const phoneRaw = ($('ord-cust-phone')?.value || (order.customer && order.customer.phone) || '').trim();
      const digits = normalizeWaDigits(phoneRaw);
      if (!digits) {
        showToast('Enter a valid 10-digit customer phone number first.');
        $('ord-cust-phone')?.focus();
        return;
      }
      const msg = ($('ord-wa-message')?.value || '').trim() || buildCustomerWhatsAppConfirmation(order);
      window.open(`https://wa.me/${digits}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
      return;
    }

    if (e.target.id === 'btn-push-shiprocket') {
      const order = getSelectedOrder();
      if (!order) return;
      e.target.disabled = true;
      try {
        const res = await fetch(`/api/admin/oms/orders/${encodeURIComponent(order.receipt)}/shiprocket`, {
          method: 'POST',
          credentials: 'same-origin',
        });
        const out = await res.json().catch(() => null);
        if (!res.ok || !out?.ok) throw new Error(out?.error || 'Shiprocket push failed.');
        await fetchOrders({ silent: true });
        showToast('Pushed to Shiprocket!');
      } catch (err) {
        showToast(err.message);
        e.target.disabled = false;
      }
      return;
    }

    if (e.target.id === 'btn-resend-emails') {
      const order = getSelectedOrder();
      if (!order) return;
      e.target.disabled = true;
      try {
        const res = await fetch(`/api/admin/oms/orders/${encodeURIComponent(order.receipt)}/resend-email`, {
          method: 'POST',
          credentials: 'same-origin',
        });
        const out = await res.json().catch(() => null);
        if (!res.ok || !out?.ok) throw new Error(out?.error || 'Could not send emails.');
        await fetchOrders({ silent: true });
        showToast('Order emails processed!');
      } catch (err) {
        showToast(err.message);
        e.target.disabled = false;
      }
      return;
    }

    if (e.target.id === 'btn-print-sticker') {
      const order = getSelectedOrder();
      if (order) openPrintWindow('sticker', [order.receipt]);
      return;
    }

    if (e.target.id === 'btn-download-invoice-pdf') {
      const order = getSelectedOrder();
      if (order && omsBasePath) {
        window.open(`${omsBasePath}/invoice/${encodeURIComponent(order.receipt)}.pdf`, '_blank', 'noopener,noreferrer');
      }
      return;
    }

    if (e.target.id === 'btn-send-invoice-email') {
      const order = getSelectedOrder();
      if (!order) return;
      e.target.disabled = true;
      try {
        const res = await fetch(`/api/admin/oms/orders/${encodeURIComponent(order.receipt)}/send-invoice`, {
          method: 'POST',
          credentials: 'same-origin',
        });
        const out = await res.json().catch(() => null);
        if (!res.ok || !out?.ok) throw new Error(out?.error || 'Could not email invoice.');
        await fetchOrders({ silent: true });
        showToast(`Invoice emailed to ${out.invoice_email?.to || 'customer'}!`);
      } catch (err) {
        showToast(err.message);
        e.target.disabled = false;
      }
      return;
    }

    if (e.target.closest('#btn-oms-bulk-menu')) {
      state.bulkMenuOpen = !state.bulkMenuOpen;
      const menu = $('oms-bulk-menu');
      const btn = $('btn-oms-bulk-menu');
      if (menu) menu.hidden = !state.bulkMenuOpen;
      if (btn) btn.setAttribute('aria-expanded', String(state.bulkMenuOpen));
      return;
    }

      if (e.target.id === 'act-bulk-stickers') {
        const selectedInView = getFilteredOrders()
          .filter((o) => state.selectedReceipts.has(o.receipt))
          .map((o) => o.receipt);
        state.bulkMenuOpen = false;
        openPrintWindow('sticker', selectedInView);
        const menu = $('oms-bulk-menu');
        if (menu) menu.hidden = true;
        return;
      }

      if (e.target.id === 'act-bulk-trash') {
        const selectedInView = getFilteredOrders()
          .filter((o) => state.selectedReceipts.has(o.receipt))
          .map((o) => o.receipt);
        if (!selectedInView.length) return;
        if (!confirm(`Move ${selectedInView.length} selected order(s) to Trash? Their profits will be hidden until restored.`)) return;
        await runOrderBatchAction('/api/admin/oms/orders/trash', selectedInView, 'Moved to Trash:');
        return;
      }

      if (e.target.id === 'act-bulk-restore') {
        const selectedInView = getFilteredOrders()
          .filter((o) => state.selectedReceipts.has(o.receipt))
          .map((o) => o.receipt);
        if (!selectedInView.length) return;
        await runOrderBatchAction('/api/admin/oms/orders/restore', selectedInView, 'Restored');
        return;
      }

      if (e.target.id === 'act-bulk-delete-forever') {
        const selectedInView = getFilteredOrders()
          .filter((o) => state.selectedReceipts.has(o.receipt))
          .map((o) => o.receipt);
        if (!selectedInView.length) return;
        if (!confirm(`Permanently delete ${selectedInView.length} order(s) forever? This erases all revenue & profit data and cannot be undone.`)) return;
        await runOrderBatchAction('/api/admin/oms/orders/delete-permanent', selectedInView, 'Deleted totally:');
        return;
      }

      if (e.target.id === 'btn-trash-order') {
        const order = getSelectedOrder();
        if (!order) return;
        if (!confirm(`Move order ${order.receipt} to Trash? Its profit will be removed from OMS & CRM.`)) return;
        await runOrderBatchAction('/api/admin/oms/orders/trash', [order.receipt], 'Moved to Trash:');
        return;
      }

      if (e.target.id === 'btn-restore-order') {
        const order = getSelectedOrder();
        if (!order) return;
        await runOrderBatchAction('/api/admin/oms/orders/restore', [order.receipt], 'Restored');
        return;
      }

      if (e.target.id === 'btn-delete-forever-order') {
        const order = getSelectedOrder();
        if (!order) return;
        if (!confirm(`Delete order ${order.receipt} totally forever? All profit and records for this order will be erased permanently.`)) return;
        await runOrderBatchAction('/api/admin/oms/orders/delete-permanent', [order.receipt], 'Deleted totally:');
      }
    });

  els.main.addEventListener('submit', async (e) => {
    if (e.target.id !== 'oms-order-form') return;
    e.preventDefault();
    const form = e.target;
    const receipt = form.dataset.receipt;
    const payload = {
      fulfillment_status: form.fulfillment_status.value,
      status: form.status.value,
      amount_received: Math.max(0, Number(form.amount_received.value || 0)),
      cost: Math.max(0, Number(form.cost.value || 0)),
      discount: Math.max(0, Number(form.discount.value || 0)),
      shipping: Math.max(0, Number(form.shipping.value || 0)),
      total: Math.max(0, Number(form.total.value || 0)),
      shiprocket_courier: form.shiprocket_courier.value.trim(),
      shiprocket_awb: form.shiprocket_awb.value.trim(),
      tracking_url: form.tracking_url.value.trim(),
      admin_notes: form.admin_notes.value.trim(),
      customer: {
        name: form.cust_name.value.trim(),
        phone: form.cust_phone.value.trim(),
        email: form.cust_email.value.trim(),
        address: form.cust_address.value.trim(),
        city: form.cust_city.value.trim(),
        state: form.cust_state.value.trim(),
        pincode: form.cust_pincode.value.trim(),
        notes: form.cust_notes.value.trim(),
      },
    };
    state.saving = true;
    render();
    try {
      const res = await fetch(`/api/admin/oms/orders/${encodeURIComponent(receipt)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const out = await res.json().catch(() => null);
      if (!res.ok || !out?.ok) throw new Error(out?.error || 'Could not update order.');
      state.saving = false;
      state.dirtyOrder = false;
      await fetchOrders({ silent: true });
      showToast(`Saved ${receipt}`);
    } catch (err) {
      state.saving = false;
      render();
      showToast(err.message);
    }
  });

  // Auto-refresh every 30s if not currently editing an order or selecting stage rows
  setInterval(() => {
    if (!state.dirtyOrder && !state.saving && !state.stageActionBusy && state.selectedStageKeys.size === 0 && els.modalBackdrop.hidden) {
      render();
      fetchOrders({ silent: true });
    }
  }, 30_000);

  render();
  fetchOrders({ silent: true });
})();
