// Fake data for Build 6. Each event has the fields the real API returns, plus its tiers.
// Prices are whole cents (500000 = ₦5,000). The real API has no event images or
// descriptions, so none are stored here; the posters are drawn by poster.js.

export const events = [
  {
    id: 'evt-lagos-tech-meetup',
    title: 'Lagos Tech Meetup',
    city: 'Lagos',
    venue: 'Yaba Hub',
    startsAt: '2026-12-19T16:00:00Z',
    status: 'published',
    tiers: [
      { id: 'tier-ltm-general', name: 'General', priceCents: 500000, capacity: 100, sold: 16 },
      { id: 'tier-ltm-vip', name: 'VIP', priceCents: 1500000, capacity: 20, sold: 14 },
      { id: 'tier-ltm-early', name: 'Early bird', priceCents: 500000, capacity: 50, sold: 50 },
    ],
  },
  {
    id: 'evt-rooftop-afrobeats',
    title: 'Rooftop Afrobeats Night',
    city: 'Lagos',
    venue: 'The Rooftop, Victoria Island',
    startsAt: '2027-01-08T19:00:00Z',
    status: 'published',
    tiers: [{ id: 'tier-raf-general', name: 'General', priceCents: 1200000, capacity: 200, sold: 60 }],
  },
  {
    id: 'evt-abuja-jazz-night',
    title: 'Abuja Jazz Night',
    city: 'Abuja',
    venue: 'City Hall',
    startsAt: '2027-01-16T18:00:00Z',
    status: 'published',
    tiers: [{ id: 'tier-ajn-general', name: 'General', priceCents: 750000, capacity: 80, sold: 0 }],
  },
  {
    id: 'evt-port-harcourt-comedy',
    title: 'Port Harcourt Comedy Live',
    city: 'Port Harcourt',
    venue: 'Hotel Presidential',
    startsAt: '2027-01-29T17:30:00Z',
    status: 'published',
    tiers: [{ id: 'tier-phc-general', name: 'General', priceCents: 1000000, capacity: 120, sold: 120 }],
  },
  {
    id: 'evt-ibadan-food-fair',
    title: 'Ibadan Food Fair',
    city: 'Ibadan',
    venue: 'Cultural Centre',
    startsAt: '2027-02-13T09:00:00Z',
    status: 'published',
    tiers: [{ id: 'tier-ibf-entry', name: 'Entry', priceCents: 200000, capacity: 200, sold: 0 }],
  },
  {
    id: 'evt-kano-design-week',
    title: 'Kano Design Week',
    city: 'Kano',
    venue: 'Murtala Square',
    startsAt: '2027-02-25T08:00:00Z',
    status: 'published',
    tiers: [{ id: 'tier-kdw-pass', name: 'Pass', priceCents: 400000, capacity: 60, sold: 0 }],
  },
];