import { config } from '../config/env.js';
import { getStoreData } from '../services/storeData.js';
import { listOrders, getOrderCost, getOrderAmountReceived } from '../services/orderStore.js';
import {
  getCrmData,
  saveCustomerRecord,
  deleteCustomerRecord,
  syncCustomersFromOrders,
  recordNewsletterCampaign,
  normEmail,
  normPhone,
} from '../services/crmStore.js';
import { sendNewsletterCampaign } from '../services/mailer.js';
import { httpError } from '../services/fsUtil.js';

function matchOrderCustomer(customer, order) {
  const oc = order?.customer || {};
  const ce = normEmail(customer.email);
  const oe = normEmail(oc.email);
  if (ce && oe && ce === oe) return true;
  const cp = normPhone(customer.phone);
  const op = normPhone(oc.phone);
  return cp.length >= 10 && op.length >= 10 && cp === op;
}

function computeOverview(crm, orders, storeData) {
  const catalog = new Map((storeData?.products || []).filter((p) => p?.id).map((p) => [String(p.id), p]));
  const activeSourceOrders = (orders || []).filter((o) => !o?.trashed);

  let amountReceived = 0;
  let pendingReceivables = 0;
  let totalRefunded = 0;
  let totalCost = 0;
  let totalShipping = 0;
  let totalDiscounts = 0;
  let paidOrdersCount = 0;
  let activeOrdersCount = 0;
  let cancelledCount = 0;

  const decoratedOrders = activeSourceOrders.map((order) => {
    const isCancelled = order.status === 'cancelled' || order.fulfillment_status === 'cancelled';
    const isRefunded = order.status === 'refunded';
    const received = getOrderAmountReceived(order);
    const cost = getOrderCost(order, catalog);
    const shipping = Math.max(0, Math.round(Number(order.shipping) || 0));
    const discount = Math.max(0, Math.round(Number(order.discount) || 0));
    const total = Math.max(0, Math.round(Number(order.total) || 0));

    if (isCancelled) {
      cancelledCount += 1;
    } else {
      activeOrdersCount += 1;
      if (isRefunded) {
        totalRefunded += Math.max(0, total - received);
      }
      amountReceived += received;
      if (received > 0) {
        paidOrdersCount += 1;
        totalCost += cost;
        totalShipping += shipping;
        totalDiscounts += discount;
      } else if (!isRefunded && total > received) {
        pendingReceivables += Math.max(0, total - received);
      }
    }

    return {
      receipt: order.receipt,
      status: order.status,
      fulfillment_status: order.fulfillment_status || 'new',
      created_at: order.created_at,
      paid_at: order.paid_at,
      total,
      cost,
      shipping,
      discount,
      coupon_code: order.coupon_code || '',
      amount_received: received,
      profit: received > 0 ? received - cost - shipping : 0,
      customer: order.customer || {},
      items: order.items || [],
    };
  });

  const grossProfit = amountReceived - totalCost;
  const netProfit = amountReceived - totalCost - totalShipping;
  const profitMarginPct = amountReceived > 0 ? Number(((netProfit / amountReceived) * 100).toFixed(1)) : 0;

  const customers = crm.customers.map((cust) => {
    const custOrders = decoratedOrders.filter((o) => matchOrderCustomer(cust, o));
    const activeCustOrders = custOrders.filter((o) => o.status !== 'cancelled' && o.fulfillment_status !== 'cancelled');
    const custReceived = activeCustOrders.reduce((s, o) => s + o.amount_received, 0);
    const custCost = activeCustOrders.reduce((s, o) => s + (o.amount_received > 0 ? o.cost : 0), 0);
    const custShipping = activeCustOrders.reduce((s, o) => s + (o.amount_received > 0 ? o.shipping : 0), 0);
    const custNetProfit = custReceived - custCost - custShipping;
    const custPending = activeCustOrders.reduce(
      (s, o) => s + (o.status !== 'refunded' && o.amount_received === 0 ? o.total : 0),
      0,
    );

    return {
      ...cust,
      orderCount: activeCustOrders.length,
      paidOrderCount: activeCustOrders.filter((o) => o.amount_received > 0).length,
      amountReceived: custReceived,
      pendingAmount: custPending,
      totalCost: custCost,
      shippingTotal: custShipping,
      netProfit: custNetProfit,
      orders: custOrders.slice(0, 20),
    };
  });

  return {
    metrics: {
      totalCustomers: customers.length,
      subscribedCustomers: customers.filter((c) => c.subscribed !== false && normEmail(c.email)).length,
      repeatCustomers: customers.filter((c) => c.paidOrderCount >= 2).length,
      activeOrdersCount,
      paidOrdersCount,
      cancelledCount,
      amountReceived,
      pendingReceivables,
      totalRefunded,
      totalCost,
      totalShipping,
      totalDiscounts,
      grossProfit,
      netProfit,
      profitMarginPct,
    },
    customers,
    newsletters: crm.newsletters || [],
    recentOrderFinancials: decoratedOrders.filter((o) => o.status !== 'cancelled' && o.fulfillment_status !== 'cancelled').slice(0, 30),
    smtpConfigured: config.mail.enabled,
  };
}

function selectAudienceRecipients(customers, audience, recipientIds = []) {
  const withEmail = customers.filter((c) => normEmail(c.email));
  if (audience === 'custom') {
    const idSet = new Set(recipientIds);
    return withEmail.filter((c) => idSet.has(c.id) && c.subscribed !== false);
  }
  if (audience === 'all') {
    return withEmail;
  }
  const subscribed = withEmail.filter((c) => c.subscribed !== false);
  if (audience === 'repeat') return subscribed.filter((c) => c.paidOrderCount >= 2);
  if (audience === 'paid') return subscribed.filter((c) => c.paidOrderCount >= 1);
  return subscribed;
}

/** GET /api/admin/crm */
export async function getCrmOverview(_req, res) {
  const [orders, storeData] = await Promise.all([listOrders(), getStoreData()]);
  const activeOrders = orders.filter((o) => !o?.trashed);
  const { crm } = await syncCustomersFromOrders(activeOrders, { force: false });
  return res.json({ ok: true, ...computeOverview(crm, activeOrders, storeData) });
}

/** POST /api/admin/crm/sync */
export async function syncCrmOrders(_req, res) {
  const [orders, storeData] = await Promise.all([listOrders(), getStoreData()]);
  const activeOrders = orders.filter((o) => !o?.trashed);
  const { crm, added, updated } = await syncCustomersFromOrders(activeOrders, { force: true });
  return res.json({ ok: true, added, updated, ...computeOverview(crm, activeOrders, storeData) });
}

/** POST /api/admin/crm/customers & PATCH /api/admin/crm/customers/:id */
export async function saveCrmCustomer(req, res) {
  const id = req.params.id || req.body.id;
  const saved = await saveCustomerRecord({ ...req.body, ...(id ? { id } : {}) });
  return res.status(req.params.id ? 200 : 201).json({ ok: true, customer: saved });
}

/** DELETE /api/admin/crm/customers/:id */
export async function deleteCrmCustomer(req, res) {
  const ok = await deleteCustomerRecord(req.params.id);
  if (!ok) throw httpError(404, 'Customer not found.');
  return res.json({ ok: true });
}

/** POST /api/admin/crm/newsletters */
export async function sendCrmNewsletter(req, res) {
  const { subject, body, audience, recipientIds } = req.body;
  const [orders, storeData] = await Promise.all([listOrders(), getStoreData()]);
  const crm = await getCrmData();
  const overview = computeOverview(crm, orders, storeData);
  const recipients = selectAudienceRecipients(overview.customers, audience, recipientIds);

  if (!recipients.length) {
    return res.status(400).json({ ok: false, error: 'No matching subscribed recipients with an email address.' });
  }

  const sendResult = await sendNewsletterCampaign({ subject, body, recipients, storeData });
  const mode = sendResult.smtpConfigured ? 'smtp' : 'logged_no_smtp';
  const campaign = await recordNewsletterCampaign({
    subject,
    body,
    audience,
    recipient_count: recipients.length,
    recipients: recipients.map((r) => r.email),
    sent_count: sendResult.sentCount,
    failed_count: sendResult.failedCount,
    mode,
  });

  return res.json({
    ok: true,
    campaign,
    smtpConfigured: sendResult.smtpConfigured,
    sentCount: sendResult.sentCount,
    failedCount: sendResult.failedCount,
    errors: sendResult.errors,
  });
}
