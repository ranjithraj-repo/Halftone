import { getStoreData, toEmbeddedJson } from '../services/storeData.js';

const PAGES = {
  home: {
    view: 'pages/home',
    title: (s) => s.homeTitle || 'Halftoned.in — Print, With a Human Touch',
    description: (s) =>
      s.homeMetaDesc ||
      'Hand screen-printed and full-colour calendars, planners, books and stationery by Umamaheswari Prints, Choolaimedu, Chennai.',
  },
  shop: {
    view: 'pages/shop',
    title: (s) => `Shop — ${s.brandName || 'Halftoned.in'}`,
    description: (s) =>
      s.shopMetaDesc || 'Shop hand screen-printed and full-colour calendars, planners, books and stationery from Halftoned.in.',
  },
  about: {
    view: 'pages/about',
    title: () => 'About Us — Halftoned.in · Umamaheswari Prints (Est. 1995)',
    description: () =>
      'The story of Halftoned.in and Umamaheswari Prints, Choolaimedu, Chennai — three decades of screen printing, offset work, in-house bookbinding, and print with a human touch.',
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
  const embeddedData = isAdminPage || !settings.orderNotifyEmail
    ? data
    : { ...data, settings: { ...settings, orderNotifyEmail: '' } };
  res.set('Cache-Control', 'no-cache');
  res.render(page.view, {
    title: page.title(settings),
    description: page.description(settings),
    storeDataJson: toEmbeddedJson(embeddedData),
  });
};
