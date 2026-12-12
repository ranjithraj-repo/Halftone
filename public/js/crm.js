/* ==========================================================================
   Halftoned.in — Customer & Revenue CRM
   Profits & amount received dashboard, customer directory, and newsletters.
   ========================================================================== */

(() => {
  'use strict';

  const store = window.HalftonedStore;
  const storeData = store ? store.load() : { coupons: [], settings: {} };
  const esc = store ? store.escapeHtml : (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);
  const omsBasePath = (document.body.dataset.omsPath || '').replace(/\/+$/, '');
  const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

  let state = {
    tab: 'overview',
    loading: true,
    loadError: '',
    metrics: {},
    customers: [],
    newsletters: [],
    recentOrderFinancials: [],
    smtpConfigured: false,
    search: '',
    segment: 'all',
    selectedCustomerId: null,
    nlAudience: 'subscribed',
    nlSubject: '',
    nlBody: 'Hello {{name}},\n\nFresh hand screen-printed editions are now on the press at Halftoned.in.\n\nWarm regards,\nUmamaheswari Prints · Halftoned.in',
    nlSelectedIds: new Set(),
    sendingNl: false,
    lastCampaignResult: null,
  };

  const els = {
    main: $('crm-main'),
    statusPill: $('crm-status-pill'),
    toast: $('crm-toast'),
    modalBackdrop: $('crm-modal-backdrop'),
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
    }, 3200);
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return esc(iso);
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function updateSidebarCounts() {
    const subs = state.customers.filter((c) => c.subscribed !== false && String(c.email || '').trim()).length;
    $('crm-count-customers').textContent = String(state.customers.length);
    $('crm-count-subscribers').textContent = String(subs);
    els.statusPill.textContent = `${state.customers.length} customers · ${inr(state.metrics.amountReceived || 0)} received`;

    document.querySelectorAll('#crm-nav [data-tab]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tab === state.tab);
    });
  }

  function getFilteredCustomers() {
    const q = state.search.trim().toLowerCase();
    return state.customers.filter((c) => {
      if (state.segment === 'subscribed' && (c.subscribed === false || !c.email)) return false;
      if (state.segment === 'unsubscribed' && c.subscribed !== false) return false;
      if (state.segment === 'repeat' && c.paidOrderCount < 2) return false;
      if (state.segment === 'paid' && c.paidOrderCount < 1) return false;
      if (state.segment === 'newsletter' && c.orderCount > 0) return false;
      if (q) {
        const hay = `${c.name} ${c.email} ${c.phone} ${c.city} ${c.state} ${(c.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function getSelectedCustomer() {
    const filtered = getFilteredCustomers();
    let cust = filtered.find((c) => c.id === state.selectedCustomerId)
      || state.customers.find((c) => c.id === state.selectedCustomerId);
    if (!cust && filtered.length) {
      cust = filtered[0];
      state.selectedCustomerId = cust.id;
    }
    return cust || null;
  }

  /* ---------------- 1. Profits & Revenue Tab ---------------- */
  function renderOverviewTab() {
    const m = state.metrics || {};
    const topCustomers = [...state.customers]
      .filter((c) => c.amountReceived > 0 || c.orderCount > 0)
      .sort((a, b) => (b.amountReceived - a.amountReceived) || (b.orderCount - a.orderCount))
      .slice(0, 10);
    const orders = state.recentOrderFinancials || [];

    els.main.innerHTML = `
      <div class="ed-section-head">
        <div>
          <p class="ed-kicker">Financial Snapshot</p>
          <h1 class="ed-title">Profits &amp; Amount Received</h1>
          <p class="ed-subtitle">Live summary of money received, production costs, shipping, discounts, and net profit across all orders.</p>
        </div>
      </div>

      <div class="adm-kpi-grid">
        <div class="adm-kpi-card">
          <span class="adm-kpi-label">Amount Received</span>
          <span class="adm-kpi-val">${inr(m.amountReceived)}</span>
          <span class="adm-kpi-sub">Across ${Number(m.paidOrdersCount || 0)} paid order(s)</span>
        </div>
        <div class="adm-kpi-card">
          <span class="adm-kpi-label">Estimated Net Profit</span>
          <span class="adm-kpi-val" style="color:${(m.netProfit || 0) >= 0 ? 'var(--ok)' : 'var(--danger)'}">${inr(m.netProfit)}</span>
          <span class="adm-kpi-sub">${Number(m.profitMarginPct || 0)}% margin (Received − Cost − Shipping)</span>
        </div>
        <div class="adm-kpi-card">
          <span class="adm-kpi-label">Gross Profit</span>
          <span class="adm-kpi-val">${inr(m.grossProfit)}</span>
          <span class="adm-kpi-sub">Received − Production Cost</span>
        </div>
        <div class="adm-kpi-card">
          <span class="adm-kpi-label">Production Cost</span>
          <span class="adm-kpi-val">${inr(m.totalCost)}</span>
          <span class="adm-kpi-sub">Product cost across paid orders</span>
        </div>
        <div class="adm-kpi-card">
          <span class="adm-kpi-label">Pending Receivables</span>
          <span class="adm-kpi-val">${inr(m.pendingReceivables)}</span>
          <span class="adm-kpi-sub">Unpaid / COD orders</span>
        </div>
        <div class="adm-kpi-card">
          <span class="adm-kpi-label">Shipping &amp; Discounts</span>
          <span class="adm-kpi-val">${inr(m.totalShipping)}</span>
          <span class="adm-kpi-sub">${inr(m.totalDiscounts)} coupon discounts · ${inr(m.totalRefunded)} refunded</span>
        </div>
      </div>

      <div class="ed-card">
        <div class="ed-card-header">
          <h2 class="ed-card-title">Top Customers by Amount Received</h2>
          <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-goto-customers">Manage All Customers →</button>
        </div>
        ${topCustomers.length ? `
          <div class="adm-table-wrap">
            <table class="adm-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Contact</th>
                  <th class="is-num">Orders</th>
                  <th class="is-num">Received</th>
                  <th class="is-num">Cost</th>
                  <th class="is-num">Net Profit</th>
                </tr>
              </thead>
              <tbody>
                ${topCustomers.map((c) => `
                  <tr>
                    <td>
                      <button type="button" class="ed-btn-mini" data-jump-customer="${esc(c.id)}">${esc(c.name || 'Customer')}</button>
                    </td>
                    <td>${esc(c.email || '—')}<br /><span class="ed-help">${esc(c.phone || '')}</span></td>
                    <td class="is-num">${c.paidOrderCount} / ${c.orderCount}</td>
                    <td class="is-num"><strong>${inr(c.amountReceived)}</strong></td>
                    <td class="is-num">${inr(c.totalCost)}</td>
                    <td class="is-num"><strong>${inr(c.netProfit)}</strong></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>` : '<div class="ed-empty">No customer orders recorded yet.</div>'}
      </div>

      <div class="ed-card">
        <div class="ed-card-header">
          <h2 class="ed-card-title">Order Profit Breakdown (${orders.length})</h2>
          <a href="${esc(omsBasePath)}" class="ed-btn ed-btn-secondary ed-btn-sm">Open OMS →</a>
        </div>
        ${orders.length ? `
          <div class="adm-table-wrap">
            <table class="adm-table">
              <thead>
                <tr>
                  <th>Receipt</th>
                  <th>Customer</th>
                  <th>Status</th>
                  <th class="is-num">Total</th>
                  <th class="is-num">Received</th>
                  <th class="is-num">Cost</th>
                  <th class="is-num">Shipping</th>
                  <th class="is-num">Net Profit</th>
                </tr>
              </thead>
              <tbody>
                ${orders.map((o) => `
                  <tr>
                    <td><strong>${esc(o.receipt)}</strong><br /><span class="ed-help">${formatDate(o.paid_at || o.created_at)}</span></td>
                    <td>${esc((o.customer && o.customer.name) || '—')}</td>
                    <td><span class="adm-badge ${o.status === 'paid' ? 'is-ok' : 'is-warn'}">${esc(o.status)}</span></td>
                    <td class="is-num">${inr(o.total)}</td>
                    <td class="is-num"><strong>${inr(o.amount_received)}</strong></td>
                    <td class="is-num">${inr(o.cost)}</td>
                    <td class="is-num">${inr(o.shipping)}</td>
                    <td class="is-num"><strong>${inr(o.profit)}</strong></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>` : '<div class="ed-empty">No active orders yet.</div>'}
      </div>
    `;
  }

  /* ---------------- 2. Customers Tab ---------------- */
  function renderCustomerDetail(c) {
    if (!c) {
      return `
        <div class="ed-card">
          <div class="ed-empty">No customers match this filter. Click <strong>+ Add Customer</strong> or <strong>Sync Orders → CRM</strong>.</div>
        </div>`;
    }

    const orders = Array.isArray(c.orders) ? c.orders : [];
    return `
      <form id="crm-customer-form" data-cust-id="${esc(c.id)}">
        <div class="ed-card">
          <div class="ed-card-header">
            <div>
              <h2 class="ed-card-title">${esc(c.name || 'Customer')}</h2>
              <p class="ed-help" style="margin:2px 0 0">Source: <strong>${esc(c.source || 'order')}</strong> · Added ${formatDate(c.created_at)}</p>
            </div>
            <label class="ed-checkbox-row" style="font-size:0.82rem">
              <input type="checkbox" name="subscribed" ${c.subscribed !== false ? 'checked' : ''} />
              <span>Subscribed to Newsletter</span>
            </label>
          </div>

          <div class="adm-kpi-grid" style="margin-bottom:16px">
            <div class="adm-kpi-card">
              <span class="adm-kpi-label">Amount Received</span>
              <span class="adm-kpi-val">${inr(c.amountReceived)}</span>
              <span class="adm-kpi-sub">${c.paidOrderCount} paid / ${c.orderCount} orders</span>
            </div>
            <div class="adm-kpi-card">
              <span class="adm-kpi-label">Net Profit</span>
              <span class="adm-kpi-val" style="color:${c.netProfit >= 0 ? 'var(--ok)' : 'var(--danger)'}">${inr(c.netProfit)}</span>
              <span class="adm-kpi-sub">Cost ${inr(c.totalCost)} · Ship ${inr(c.shippingTotal)}</span>
            </div>
            <div class="adm-kpi-card">
              <span class="adm-kpi-label">Pending</span>
              <span class="adm-kpi-val">${inr(c.pendingAmount)}</span>
              <span class="adm-kpi-sub">Last order: ${formatDate(c.last_order_at)}</span>
            </div>
          </div>

          <div class="ed-form-grid">
            <div class="ed-field">
              <label>Full Name *</label>
              <input class="ed-input" name="name" required value="${esc(c.name || '')}" />
            </div>
            <div class="ed-field">
              <label>Email</label>
              <input class="ed-input" name="email" type="email" value="${esc(c.email || '')}" />
            </div>
            <div class="ed-field">
              <label>Phone / WhatsApp</label>
              <input class="ed-input" name="phone" value="${esc(c.phone || '')}" />
            </div>
            <div class="ed-field">
              <label>Tags (comma separated)</label>
              <input class="ed-input" name="tags" value="${esc((c.tags || []).join(', '))}" placeholder="VIP, Wholesale" />
            </div>
            <div class="ed-field is-full">
              <label>Address</label>
              <input class="ed-input" name="address" value="${esc(c.address || '')}" />
            </div>
            <div class="ed-field">
              <label>City</label>
              <input class="ed-input" name="city" value="${esc(c.city || '')}" />
            </div>
            <div class="ed-field">
              <label>State</label>
              <input class="ed-input" name="state" value="${esc(c.state || '')}" />
            </div>
            <div class="ed-field">
              <label>PIN Code</label>
              <input class="ed-input" name="pincode" value="${esc(c.pincode || '')}" />
            </div>
            <div class="ed-field is-full">
              <label>CRM Notes</label>
              <textarea class="ed-textarea" name="notes" placeholder="Preferences, follow-up notes...">${esc(c.notes || '')}</textarea>
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:16px;gap:12px">
            <button type="button" class="ed-btn ed-btn-danger" id="btn-delete-customer">Delete Customer</button>
            <button type="submit" class="ed-btn ed-btn-primary">Save Customer</button>
          </div>
        </div>
      </form>

      <div class="ed-card">
        <div class="ed-card-header">
          <h3 class="ed-card-title">Order History (${orders.length})</h3>
          <a href="${esc(omsBasePath)}" class="ed-btn ed-btn-secondary ed-btn-sm">Manage in OMS →</a>
        </div>
        ${orders.length ? `
          <div class="adm-table-wrap">
            <table class="adm-table">
              <thead>
                <tr>
                  <th>Receipt</th>
                  <th>Date</th>
                  <th>Items</th>
                  <th>Status</th>
                  <th class="is-num">Total</th>
                  <th class="is-num">Received</th>
                </tr>
              </thead>
              <tbody>
                ${orders.map((o) => `
                  <tr>
                    <td><strong>${esc(o.receipt)}</strong></td>
                    <td>${formatDate(o.paid_at || o.created_at)}</td>
                    <td>${esc((o.items || []).map((i) => `${i.name} ×${i.quantity}`).join(', ') || '—')}</td>
                    <td><span class="adm-badge ${o.status === 'paid' ? 'is-ok' : 'is-warn'}">${esc(o.status)} / ${esc(o.fulfillment_status)}</span></td>
                    <td class="is-num">${inr(o.total)}</td>
                    <td class="is-num"><strong>${inr(o.amount_received)}</strong></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>` : '<div class="ed-empty">No orders linked to this customer yet.</div>'}
      </div>
    `;
  }

  function renderCustomersTab() {
    const filtered = getFilteredCustomers();
    const selected = getSelectedCustomer();

    els.main.innerHTML = `
      <div class="ed-section-head">
        <div>
          <p class="ed-kicker">Directory &amp; LTV</p>
          <h1 class="ed-title">Customers</h1>
          <p class="ed-subtitle">Automatically collected from checkout orders and newsletter signups.</p>
        </div>
      </div>

      <div class="ed-products-layout">
        <div class="ed-product-list-panel">
          <div class="ed-list-filters">
            <input class="ed-input" id="crm-cust-search" type="search" placeholder="Search name, email, phone, city..." value="${esc(state.search)}" />
            <select class="ed-select" id="crm-cust-segment">
              <option value="all"${state.segment === 'all' ? ' selected' : ''}>All Customers (${state.customers.length})</option>
              <option value="subscribed"${state.segment === 'subscribed' ? ' selected' : ''}>Newsletter Subscribed</option>
              <option value="repeat"${state.segment === 'repeat' ? ' selected' : ''}>Repeat Buyers (2+)</option>
              <option value="paid"${state.segment === 'paid' ? ' selected' : ''}>Paid Buyers</option>
              <option value="newsletter"${state.segment === 'newsletter' ? ' selected' : ''}>Newsletter Only (0 orders)</option>
              <option value="unsubscribed"${state.segment === 'unsubscribed' ? ' selected' : ''}>Unsubscribed</option>
            </select>
          </div>
          <div class="ed-product-items">
            ${filtered.length ? filtered.map((c) => `
              <button type="button" class="adm-list-item${selected && c.id === selected.id ? ' is-selected' : ''}" data-select-cust="${esc(c.id)}">
                <div class="adm-list-item-top">
                  <span class="adm-list-item-title">${esc(c.name || c.email || 'Customer')}</span>
                  <span class="adm-list-item-amount">${inr(c.amountReceived)}</span>
                </div>
                <div class="adm-list-item-meta">
                  ${esc(c.email || c.phone || 'No contact')} · ${c.orderCount} orders${c.subscribed !== false ? ' · Subscribed' : ' · Unsub'}
                </div>
              </button>
            `).join('') : '<div class="ed-empty">No customers found.</div>'}
          </div>
        </div>

        <div class="ed-product-editor">
          ${renderCustomerDetail(selected)}
        </div>
      </div>
    `;
  }

  /* ---------------- 3. Newsletter Tab ---------------- */
  function getNewsletterRecipients() {
    const withEmail = state.customers.filter((c) => String(c.email || '').trim());
    if (state.nlAudience === 'custom') {
      return withEmail.filter((c) => state.nlSelectedIds.has(c.id) && c.subscribed !== false);
    }
    if (state.nlAudience === 'all') return withEmail;
    const subs = withEmail.filter((c) => c.subscribed !== false);
    if (state.nlAudience === 'repeat') return subs.filter((c) => c.paidOrderCount >= 2);
    if (state.nlAudience === 'paid') return subs.filter((c) => c.paidOrderCount >= 1);
    return subs;
  }

  function renderNewsletterTab() {
    const recipients = getNewsletterRecipients();
    const activeCoupons = (storeData.coupons || []).filter((c) => c.active !== false);
    const allSubscribed = state.customers.filter((c) => c.subscribed !== false && String(c.email || '').trim());
    const emailListStr = recipients.map((r) => r.email).join(', ');
    const mailtoHref = `mailto:?bcc=${encodeURIComponent(recipients.map((r) => r.email).join(','))}&subject=${encodeURIComponent(state.nlSubject || '')}&body=${encodeURIComponent(state.nlBody || '')}`;

    els.main.innerHTML = `
      <div class="ed-section-head">
        <div>
          <p class="ed-kicker">Email Campaigns</p>
          <h1 class="ed-title">Newsletter Sender</h1>
          <p class="ed-subtitle">Send announcements, new editions, and coupon codes to subscribed customers.</p>
        </div>
      </div>

      ${state.smtpConfigured
        ? '<div class="adm-notice is-ok">SMTP is configured — campaigns sent here will deliver directly to each recipient.</div>'
        : '<div class="adm-notice">SMTP is not configured in <code>.env</code> yet (<code>SMTP_HOST</code>, <code>SMTP_USER</code>, <code>SMTP_PASS</code>). You can still compose &amp; log campaigns here, copy recipient emails, or open in your default email app.</div>'}

      ${state.lastCampaignResult ? `
        <div class="adm-notice ${state.lastCampaignResult.smtpConfigured ? 'is-ok' : ''}">
          <strong>Last campaign:</strong> ${esc(state.lastCampaignResult.message)}
        </div>` : ''}

      <form id="crm-newsletter-form" class="ed-card">
        <div class="ed-card-header">
          <h2 class="ed-card-title">Compose Newsletter</h2>
          <span class="ed-pill-tag" id="nl-recipient-count">${recipients.length} recipient(s)</span>
        </div>
        <div class="ed-form-grid">
          <div class="ed-field">
            <label for="nl-audience">Audience Segment</label>
            <select class="ed-select" id="nl-audience">
              <option value="subscribed"${state.nlAudience === 'subscribed' ? ' selected' : ''}>All Subscribed Customers (${allSubscribed.length})</option>
              <option value="paid"${state.nlAudience === 'paid' ? ' selected' : ''}>Paid Customers (Subscribed)</option>
              <option value="repeat"${state.nlAudience === 'repeat' ? ' selected' : ''}>Repeat Buyers 2+ (Subscribed)</option>
              <option value="all"${state.nlAudience === 'all' ? ' selected' : ''}>All Contacts With Email</option>
              <option value="custom"${state.nlAudience === 'custom' ? ' selected' : ''}>Custom Selection</option>
            </select>
          </div>
          <div class="ed-field">
            <label for="nl-subject">Email Subject *</label>
            <input class="ed-input" id="nl-subject" required value="${esc(state.nlSubject)}" placeholder="New screen-printed editions + 10% off" />
          </div>

          ${state.nlAudience === 'custom' ? `
            <div class="ed-field is-full">
              <label>Select Subscribed Recipients</label>
              <div class="adm-check-list">
                ${allSubscribed.length ? allSubscribed.map((c) => `
                  <label class="ed-checkbox-row" style="font-size:0.78rem">
                    <input type="checkbox" data-nl-pick="${esc(c.id)}" ${state.nlSelectedIds.has(c.id) ? 'checked' : ''} />
                    <span>${esc(c.name || c.email)} (${esc(c.email)})</span>
                  </label>
                `).join('') : '<span class="ed-help">No subscribed customers with email addresses.</span>'}
              </div>
            </div>` : ''}

          <div class="ed-field is-full">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">
              <label for="nl-body" style="margin:0">Message Body * (supports <code>{{name}}</code>)</label>
              <div class="adm-chips">
                <button type="button" class="ed-btn-mini" data-nl-insert="{{name}}">+ {{name}}</button>
                ${activeCoupons.map((c) => {
                  const lbl = c.type === 'fixed' ? `₹${c.value} off` : `${c.value}% off`;
                  return `<button type="button" class="ed-btn-mini" data-nl-insert="Use code ${esc(c.code)} for ${lbl}!">+ Coupon ${esc(c.code)}</button>`;
                }).join('')}
              </div>
            </div>
            <textarea class="ed-textarea" id="nl-body" required style="min-height:160px">${esc(state.nlBody)}</textarea>
          </div>

          <div class="ed-field is-full">
            <label>Recipients Preview</label>
            <input class="ed-input" readonly value="${esc(emailListStr || 'No matching recipients')}" />
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:16px">
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-nl-copy"${recipients.length ? '' : ' disabled'}>Copy Emails</button>
            ${recipients.length ? `<a href="${mailtoHref}" class="ed-btn ed-btn-secondary ed-btn-sm">Open in Mail App ↗</a>` : ''}
          </div>
          <button type="submit" class="ed-btn ed-btn-primary" id="btn-nl-send"${state.sendingNl || !recipients.length ? ' disabled' : ''}>
            ${state.sendingNl ? 'Sending…' : `Send Newsletter (${recipients.length})`}
          </button>
        </div>
      </form>

      <div class="ed-card">
        <div class="ed-card-header">
          <h2 class="ed-card-title">Campaign History (${state.newsletters.length})</h2>
        </div>
        ${state.newsletters.length ? `
          <div class="adm-table-wrap">
            <table class="adm-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Subject</th>
                  <th>Audience</th>
                  <th class="is-num">Recipients</th>
                  <th class="is-num">Sent</th>
                  <th>Mode</th>
                </tr>
              </thead>
              <tbody>
                ${state.newsletters.map((nl) => `
                  <tr>
                    <td>${formatDate(nl.created_at)}</td>
                    <td><strong>${esc(nl.subject)}</strong></td>
                    <td>${esc(nl.audience)}</td>
                    <td class="is-num">${Number(nl.recipient_count || 0)}</td>
                    <td class="is-num">${Number(nl.sent_count || 0)}</td>
                    <td><span class="adm-badge ${nl.mode === 'smtp' ? 'is-ok' : 'is-warn'}">${nl.mode === 'smtp' ? 'Sent via SMTP' : 'Logged (no SMTP)'}</span></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>` : '<div class="ed-empty">No newsletter campaigns sent yet.</div>'}
      </div>
    `;
  }

  function render() {
    updateSidebarCounts();
    if (state.loading && !state.customers.length && !state.loadError) {
      els.main.innerHTML = '<div class="ed-card"><div class="ed-empty">Loading CRM &amp; revenue data…</div></div>';
      return;
    }
    if (state.loadError) {
      els.main.innerHTML = `
        <div class="adm-notice" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <span><strong>Error loading CRM:</strong> ${esc(state.loadError)}</span>
          <button type="button" class="ed-btn ed-btn-secondary ed-btn-sm" id="btn-crm-retry">Retry</button>
        </div>`;
      return;
    }
    if (state.tab === 'overview') renderOverviewTab();
    else if (state.tab === 'customers') renderCustomersTab();
    else if (state.tab === 'newsletter') renderNewsletterTab();
  }

  async function fetchCrm({ sync = false, silent = false } = {}) {
    try {
      const res = await fetch(sync ? '/api/admin/crm/sync' : '/api/admin/crm', {
        method: sync ? 'POST' : 'GET',
        credentials: 'same-origin',
      });
      const out = await res.json().catch(() => null);
      if (!res.ok || !out?.ok) throw new Error(out?.error || `Could not load CRM data (HTTP ${res.status}).`);
      state.metrics = out.metrics || {};
      state.customers = out.customers || [];
      state.newsletters = out.newsletters || [];
      state.recentOrderFinancials = out.recentOrderFinancials || [];
      state.smtpConfigured = Boolean(out.smtpConfigured);
      state.loading = false;
      state.loadError = '';
      render();
      if (!silent) {
        showToast(sync ? `Synced from orders (${out.added || 0} added, ${out.updated || 0} updated).` : 'CRM refreshed.');
      }
    } catch (err) {
      state.loading = false;
      state.loadError = err.message || 'Could not load CRM data.';
      render();
      if (!silent) showToast(state.loadError);
    }
  }

  function csvCell(v) {
    let s = String(v ?? '');
    if (/^[=@\t\r]/.test(s) || /^[+-](?![\d\s]*$)/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  }

  function exportCustomersCsv() {
    const header = [
      'Name', 'Email', 'Phone', 'Subscribed', 'Source', 'Tags', 'Address', 'City', 'State', 'PIN',
      'Orders', 'Paid Orders', 'Amount Received (INR)', 'Pending (INR)', 'Cost (INR)', 'Net Profit (INR)', 'Last Order',
    ];
    const rows = state.customers.map((c) => [
      c.name, c.email, c.phone, c.subscribed !== false ? 'Yes' : 'No', c.source, (c.tags || []).join(', '),
      c.address, c.city, c.state, c.pincode, c.orderCount, c.paidOrderCount, c.amountReceived, c.pendingAmount,
      c.totalCost, c.netProfit, c.last_order_at,
    ]);
    const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `halftoned-customers-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------------- Event Listeners ---------------- */
  $('crm-nav').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    state.tab = btn.dataset.tab;
    render();
  });

  $('btn-crm-sync').addEventListener('click', () => fetchCrm({ sync: true, silent: false }));
  $('btn-crm-export').addEventListener('click', exportCustomersCsv);

  $('btn-crm-add-cust').addEventListener('click', () => {
    $('crm-add-cust-form').reset();
    $('new-cust-subscribed').checked = true;
    els.modalBackdrop.hidden = false;
  });
  $('btn-crm-modal-close').addEventListener('click', () => { els.modalBackdrop.hidden = true; });
  $('btn-crm-modal-cancel').addEventListener('click', () => { els.modalBackdrop.hidden = true; });
  els.modalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.modalBackdrop) els.modalBackdrop.hidden = true;
  });

  $('crm-add-cust-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('btn-crm-create-submit');
    btn.disabled = true;
    const payload = {
      name: $('new-cust-name').value.trim(),
      email: $('new-cust-email').value.trim(),
      phone: $('new-cust-phone').value.trim(),
      tags: $('new-cust-tags').value.split(',').map((s) => s.trim()).filter(Boolean),
      address: $('new-cust-address').value.trim(),
      city: $('new-cust-city').value.trim(),
      state: $('new-cust-state').value.trim(),
      pincode: $('new-cust-pincode').value.trim(),
      subscribed: $('new-cust-subscribed').checked,
      notes: $('new-cust-notes').value.trim(),
      source: 'manual',
    };
    try {
      const res = await fetch('/api/admin/crm/customers', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const out = await res.json().catch(() => null);
      if (!res.ok || !out?.ok) throw new Error(out?.error || 'Could not save customer.');
      els.modalBackdrop.hidden = true;
      state.selectedCustomerId = out.customer.id;
      state.tab = 'customers';
      await fetchCrm({ silent: true });
      showToast(`Saved ${out.customer.name}`);
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  els.main.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'crm-cust-search') {
      state.search = t.value;
      renderCustomersTab();
      const next = $('crm-cust-search');
      if (next) {
        next.focus();
        next.setSelectionRange(next.value.length, next.value.length);
      }
      return;
    }
    if (t.id === 'nl-subject') state.nlSubject = t.value;
    if (t.id === 'nl-body') state.nlBody = t.value;
  });

  els.main.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'crm-cust-segment') {
      state.segment = t.value;
      renderCustomersTab();
      return;
    }
    if (t.id === 'nl-audience') {
      state.nlAudience = t.value;
      renderNewsletterTab();
      return;
    }
    if (t.dataset.nlPick) {
      if (t.checked) state.nlSelectedIds.add(t.dataset.nlPick);
      else state.nlSelectedIds.delete(t.dataset.nlPick);
      renderNewsletterTab();
    }
  });

  els.main.addEventListener('click', async (e) => {
    const t = e.target;
    if (t.id === 'btn-crm-retry') {
      fetchCrm({ silent: false });
      return;
    }
    if (t.id === 'btn-goto-customers') {
      state.tab = 'customers';
      render();
      return;
    }

    const jumpBtn = t.closest('[data-jump-customer]');
    if (jumpBtn) {
      state.selectedCustomerId = jumpBtn.dataset.jumpCustomer;
      state.tab = 'customers';
      render();
      return;
    }

    const selectBtn = t.closest('[data-select-cust]');
    if (selectBtn) {
      state.selectedCustomerId = selectBtn.dataset.selectCust;
      renderCustomersTab();
      return;
    }

    const insertBtn = t.closest('[data-nl-insert]');
    if (insertBtn) {
      const token = insertBtn.dataset.nlInsert;
      state.nlBody = `${state.nlBody}${state.nlBody.endsWith('\n') || !state.nlBody ? '' : ' '}${token}`;
      const bodyEl = $('nl-body');
      if (bodyEl) bodyEl.value = state.nlBody;
      return;
    }

    if (t.id === 'btn-nl-copy') {
      const emails = getNewsletterRecipients().map((r) => r.email).join(', ');
      if (emails && navigator.clipboard) {
        await navigator.clipboard.writeText(emails);
        showToast('Copied recipient emails to clipboard.');
      }
      return;
    }

    if (t.id === 'btn-delete-customer') {
      const cust = getSelectedCustomer();
      if (!cust || !confirm(`Delete ${cust.name || cust.email} from CRM? (Orders in OMS are kept.)`)) return;
      try {
        const res = await fetch(`/api/admin/crm/customers/${encodeURIComponent(cust.id)}`, {
          method: 'DELETE',
          credentials: 'same-origin',
        });
        const out = await res.json().catch(() => null);
        if (!res.ok || !out?.ok) throw new Error(out?.error || 'Could not delete customer.');
        state.selectedCustomerId = null;
        await fetchCrm({ silent: true });
        showToast('Customer removed.');
      } catch (err) {
        showToast(err.message);
      }
    }
  });

  els.main.addEventListener('submit', async (e) => {
    if (e.target.id === 'crm-customer-form') {
      e.preventDefault();
      const form = e.target;
      const id = form.dataset.custId;
      const payload = {
        name: form.name.value.trim(),
        email: form.email.value.trim(),
        phone: form.phone.value.trim(),
        address: form.address.value.trim(),
        city: form.city.value.trim(),
        state: form.state.value.trim(),
        pincode: form.pincode.value.trim(),
        subscribed: form.subscribed.checked,
        tags: form.tags.value.split(',').map((s) => s.trim()).filter(Boolean),
        notes: form.notes.value.trim(),
      };
      try {
        const res = await fetch(`/api/admin/crm/customers/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const out = await res.json().catch(() => null);
        if (!res.ok || !out?.ok) throw new Error(out?.error || 'Could not save customer.');
        await fetchCrm({ silent: true });
        showToast('Customer updated.');
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    if (e.target.id === 'crm-newsletter-form') {
      e.preventDefault();
      state.sendingNl = true;
      state.lastCampaignResult = null;
      renderNewsletterTab();
      try {
        const res = await fetch('/api/admin/crm/newsletters', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subject: state.nlSubject.trim(),
            body: state.nlBody.trim(),
            audience: state.nlAudience,
            recipientIds: Array.from(state.nlSelectedIds),
          }),
        });
        const out = await res.json().catch(() => null);
        if (!res.ok || !out?.ok) throw new Error(out?.error || 'Newsletter send failed.');
        state.lastCampaignResult = {
          smtpConfigured: out.smtpConfigured,
          message: out.smtpConfigured
            ? `Sent to ${out.sentCount} recipient(s)${out.failedCount ? ` (${out.failedCount} failed)` : ''}.`
            : `Logged campaign for ${out.campaign.recipient_count} recipient(s) (SMTP not configured in .env).`,
        };
        state.sendingNl = false;
        await fetchCrm({ silent: true });
        showToast(out.smtpConfigured ? `Newsletter sent to ${out.sentCount} subscriber(s)!` : 'Campaign logged (SMTP not configured).');
      } catch (err) {
        state.sendingNl = false;
        renderNewsletterTab();
        showToast(err.message);
      }
    }
  });

  render();
  fetchCrm({ silent: true });
})();
