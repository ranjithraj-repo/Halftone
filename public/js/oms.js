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

  let state = {
    orders: [],
    summary: {},
    shiprocketConfigured: false,
    smtpConfigured: false,
    textMessagingConfigured: false,
    loading: true,
    loadError: '',
    queue: 'all',
    paymentFilter: 'all',
    search: '',
    selectedReceipt: null,
    dirtyOrder: false,
    saving: false,
    newItems: [],
  };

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

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return esc(iso);
    return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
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
                ? `Processed ${formatDate(em.at)}`
                : 'SMTP not configured in .env — add SMTP_HOST, SMTP_USER, and SMTP_PASS to send emails automatically.'}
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

  function inQueue(order, queue) {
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
    $('oms-count-all').textContent = String(state.orders.length);
    $('oms-count-new').textContent = String(state.orders.filter((o) => inQueue(o, 'new')).length);
    $('oms-count-production').textContent = String(state.orders.filter((o) => inQueue(o, 'production')).length);
    $('oms-count-shipped').textContent = String(state.orders.filter((o) => inQueue(o, 'shipped')).length);
    $('oms-count-cancelled').textContent = String(state.orders.filter((o) => inQueue(o, 'cancelled')).length);

    document.querySelectorAll('#oms-nav [data-queue]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.queue === state.queue);
    });

    if (state.dirtyOrder) {
      els.statusPill.dataset.state = 'dirty';
      els.statusPill.textContent = 'Unsaved edits';
    } else {
      els.statusPill.dataset.state = 'saved';
      els.statusPill.textContent = `Synced · ${state.orders.length} orders`;
    }
  }

  function getSelectedOrder() {
    const filtered = getFilteredOrders();
    let order = filtered.find((o) => o.receipt === state.selectedReceipt)
      || state.orders.find((o) => o.receipt === state.selectedReceipt);
    if (!order && filtered.length) {
      order = filtered[0];
      state.selectedReceipt = order.receipt;
    }
    return order || null;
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
              ${order.qa_mode || order.source === 'qa' ? '<span class="adm-badge is-info">QA Mode</span>' : ''}
              <span class="adm-badge ${paymentBadgeClass(order.status)}">${esc(PAYMENT_LABELS[order.status] || order.status)}</span>
              <span class="adm-badge ${fulfillmentBadgeClass(order.fulfillment_status)}">${esc(FULFILLMENT_LABELS[order.fulfillment_status] || order.fulfillment_status)}</span>
            </div>
          </div>

          <div class="ed-form-grid">
            <div class="ed-field">
              <label for="ord-fulfillment">Fulfillment Status</label>
              <select class="ed-select" id="ord-fulfillment" name="fulfillment_status">
                ${Object.entries(FULFILLMENT_LABELS).map(([k, label]) => `<option value="${esc(k)}"${order.fulfillment_status === k ? ' selected' : ''}>${esc(label)}</option>`).join('')}
              </select>
            </div>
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
                    <td>${esc(item.modeLabel || '—')}<br /><span class="ed-help">${esc(item.color || '')} · ${esc(item.texture || '')}</span></td>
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
          <button type="button" class="ed-btn ed-btn-danger" id="btn-delete-order">Delete Order</button>
          <button type="submit" class="ed-btn ed-btn-primary" id="btn-save-order"${state.saving ? ' disabled' : ''}>${state.saving ? 'Saving…' : 'Save Order Changes'}</button>
        </div>
      </form>
    `;
  }

  function render() {
    updateSidebarCounts();
    if (state.loading && !state.orders.length) {
      els.main.innerHTML = '<div class="ed-card"><div class="ed-empty">Loading orders…</div></div>';
      return;
    }

    const s = state.summary || {};
    const filtered = getFilteredOrders();
    const selected = getSelectedOrder();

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
          <div class="ed-product-items">
            ${filtered.length ? filtered.map((o) => `
              <button type="button" class="adm-list-item${selected && o.receipt === selected.receipt ? ' is-selected' : ''}" data-select-receipt="${esc(o.receipt)}">
                <div class="adm-list-item-top">
                  <span class="adm-list-item-title">${esc(o.receipt)}</span>
                  <span class="adm-list-item-amount">${inr(o.total)}</span>
                </div>
                <div class="adm-list-item-meta">
                  ${esc((o.customer && o.customer.name) || 'Unknown')} · ${esc(FULFILLMENT_LABELS[o.fulfillment_status] || o.fulfillment_status)} · ${esc(PAYMENT_LABELS[o.status] || o.status)}
                </div>
              </button>
            `).join('') : '<div class="ed-empty">No orders found.</div>'}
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
      state.summary = out.summary || {};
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
    const rows = state.orders.map((o) => {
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
    state.dirtyOrder = false;
    render();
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

    const form = t.closest('#oms-order-form');
    if (form) {
      state.dirtyOrder = true;
      updateSidebarCounts();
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
    }
  });

  els.main.addEventListener('change', (e) => {
    if (e.target.id === 'oms-pay-filter') {
      state.paymentFilter = e.target.value;
      render();
    }
  });

  els.main.addEventListener('click', async (e) => {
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

    if (e.target.id === 'btn-delete-order') {
      const order = getSelectedOrder();
      if (!order || !confirm(`Delete order ${order.receipt}? This cannot be undone.`)) return;
      try {
        const res = await fetch(`/api/admin/oms/orders/${encodeURIComponent(order.receipt)}`, {
          method: 'DELETE',
          credentials: 'same-origin',
        });
        const out = await res.json().catch(() => null);
        if (!res.ok || !out?.ok) throw new Error(out?.error || 'Could not delete order.');
        state.selectedReceipt = null;
        await fetchOrders({ silent: true });
        showToast(`Deleted ${order.receipt}`);
      } catch (err) {
        showToast(err.message);
      }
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

  // Auto-refresh every 30s if not currently editing an order
  setInterval(() => {
    if (!state.dirtyOrder && !state.saving && els.modalBackdrop.hidden) {
      render();
  fetchOrders({ silent: true });
    }
  }, 30_000);

  render();
  fetchOrders({ silent: true });
})();
