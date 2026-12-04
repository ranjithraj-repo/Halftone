import { getStoreData } from '../services/storeData.js';

/** Blocks new checkouts while maintenance mode is switched on in the editor. */
export async function blockDuringMaintenance(req, res, next) {
  const data = await getStoreData();
  if (data?.settings?.maintenanceMode) {
    res.set('Retry-After', '3600');
    return res.status(503).json({
      ok: false,
      error: 'The store is temporarily under maintenance. Please try again soon or message us on WhatsApp.',
    });
  }
  return next();
}
