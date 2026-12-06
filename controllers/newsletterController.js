import { upsertSubscriber } from '../services/crmStore.js';

/** POST /api/newsletter — collects storefront footer email signups into CRM. */
export async function subscribeNewsletter(req, res) {
  const subscriber = await upsertSubscriber({
    email: req.body.email,
    name: req.body.name || '',
  });
  return res.status(201).json({
    ok: true,
    message: 'Subscribed! We will send pressroom updates and offers to your inbox.',
    email: subscriber?.email || req.body.email,
  });
}
