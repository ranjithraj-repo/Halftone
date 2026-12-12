import { config } from '../config/env.js';
import { getStoreData, toEmbeddedJson } from '../services/storeData.js';

function sanitizePublicStoreData(data) {
  const settings = data?.settings && typeof data.settings === 'object'
    ? { ...data.settings, orderNotifyEmail: '' }
    : { orderNotifyEmail: '' };
  const products = Array.isArray(data?.products)
    ? data.products.map((prod) => {
        if (!prod || typeof prod !== 'object') return prod;
        const { costPrice: _c, ...publicProd } = prod;
        if (Array.isArray(publicProd.variants)) {
          publicProd.variants = publicProd.variants.map((variant) => {
            if (!variant || typeof variant !== 'object') return variant;
            const { costPrice: _vc, ...publicVariant } = variant;
            return publicVariant;
          });
        }
        return publicProd;
      })
    : [];
  return {
    ...data,
    settings,
    coupons: [],
    products,
  };
}

const PAGES = {
  home: {
    view: 'pages/home',
    title: (s) => s.homeTitle || 'Halftoned.in | Leave Your Mark — Paper Stationery & Memory Keepsakes',
    description: (s) =>
      s.homeMetaDesc ||
      'Half Tone (Halftoned.in) crafts tactile calendars, daily memory journals, and photo stickers designed for Half-Toned People to write, sketch, explore, and leave their mark.',
  },
  shop: {
    view: 'pages/shop',
    title: (s) => `Shop — ${s.brandName || 'Halftoned.in'}`,
    description: (s) =>
      s.shopMetaDesc ||
      'Shop Half Tone weekly calendars, trip-based calendars, daily memory journals, hand screen-printed desk calendars, and photo stickers.',
  },
  about: {
    view: 'pages/about',
    title: () => 'About Us — Half Tone (Halftoned.in) · Umamaheswari Prints (Est. 1995)',
    description: () =>
      'The story of Half Tone (Halftoned.in) and Umamaheswari Prints, Choolaimedu, Chennai — paper stationery built to help Half-Toned People ink their moments and leave their mark.',
  },
  editor: {
    view: 'pages/editor',
    title: () => 'Halftoned.in — Storefront Editor',
    description: () => '',
  },
  oms: {
    view: 'pages/oms',
    title: () => 'Halftoned.in — Order Management (OMS)',
    description: () => '',
  },
  crm: {
    view: 'pages/crm',
    title: () => 'Halftoned.in — Customer & Revenue CRM',
    description: () => '',
  },
};

export const renderPage = (key) => async (_req, res) => {
  const page = PAGES[key];
  const data = await getStoreData();
  const settings = data.settings || {};
  const isAdminPage = ['editor', 'oms', 'crm'].includes(key);
  const embeddedData = isAdminPage ? data : sanitizePublicStoreData(data);
  if (isAdminPage) {
    res.set('Cache-Control', 'no-store');
    res.set('X-Robots-Tag', 'noindex, nofollow');
  } else {
    res.set('Cache-Control', 'no-cache');
  }
  res.render(page.view, {
    title: page.title(settings),
    description: page.description(settings),
    storeDataJson: toEmbeddedJson(embeddedData),
    adminPaths: isAdminPage ? config.admin.paths : null,
  });
};
