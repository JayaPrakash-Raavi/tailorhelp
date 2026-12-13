// A demo shop's month of work, so every screen and question has something true to show: today's sales or jobs
// (cash, UPI, credit and a part payment), about fifty more over the last thirty days (busier at the weekend), a
// handful of customers who owe and some who paid part of it back later, and, for a job shop, work at every stage
// with one customer who has two orders open. Its supply orders to the demo sellers are planned here too.
//
// Everything is dated from the shop's today and drawn from a fixed-seed generator (one seed per kind of shop), so
// the same shop on the same day always gets the same data: tests and live demos can count on it. Nothing here
// touches a database; db.js (the shop's own orders) and market.js (its supply orders) put the plans in.
import { lineTotal, unitOf } from '../public/units.js';

// Customers by their place in CUSTOMERS + MORE_CUSTOMERS (seed-data.js). The first eight are the sample's own,
// whose open orders the tests and the pitch know by heart (Fatima late, Kavya's lehenga, Arjun's order #6): new
// open work goes only to the newer customers, and the older ones get only finished, paid work.
const OLD = [0, 1, 2, 3, 4, 5, 6, 7];
const NEW = [8, 9, 10, 11, 12, 14, 16, 17, 18, 20]; // Sravani (13), Bhavana (15) and Radha (19) are placed by hand
const ALL = [...OLD, ...NEW, 19];
const C = { lakshmi: 0, deepa: 8, swapna: 9, imran: 10, venkatesh: 12, sravani: 13, bhavana: 15, usha: 16, naveen: 17 };

// How many days a job takes, by the kind of work
const TURNAROUND = { tailor: [3, 8], mechanic: [0, 2], mobile: [1, 3], laundry: [1, 3], electrician: [0, 2], carpenter: [3, 8] };
// How many lines a counter sale has, at most, by the kind of shop
const LINES = { kirana: 4, vegetables: 4, dairy: 3, tiffin: 3, pharmacy: 3, petrol: 2, salon: 2, flowers: 2, stationery: 2 };

const hash = (s) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
// mulberry32: small, fast, and the same numbers from the same seed everywhere
function generator(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const shift = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const weekday = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 Sunday … 6 Saturday

// The plan: [{ c, status, created, due, items: [[key, qty]], worker: 0 | 1 | null, pays: [[amount, method, day]] }],
// oldest first. catalog: [{ key, kind, price, name }] from the shop's own price list; today: 'YYYY-MM-DD'.
export function demoPlan({ business, flow, catalog, today }) {
  const r = generator(hash(`vyaparihelp-demo:${business}`));
  const int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
  const pick = (list) => list[Math.floor(r() * list.length)];
  const day = (n) => shift(today, n);
  const price = Object.fromEntries(catalog.map((s) => [s.key, s.price]));
  const total = (items) => items.reduce((s, [k, q]) => s + lineTotal(q, price[k]), 0);
  const roundTo = (n, step) => Math.max(step, Math.round(n / step) * step);
  const method = () => (r() < 0.55 ? 'cash' : 'upi');
  // Everyday things more often than dear ones: a blouse more than a sherwani, a puncture more than a tyre
  const main = catalog.filter((s) => s.kind !== 'addon');
  const addons = catalog.filter((s) => s.kind === 'addon');
  const weightOf = (s) => (flow === 'sale' ? 1 : 1 / Math.sqrt(Math.max(5, s.price)));
  function weighted(list, not = []) {
    const pool = list.filter((s) => !not.includes(s.key));
    let x = r() * pool.reduce((n, s) => n + weightOf(s), 0);
    for (const s of pool) { x -= weightOf(s); if (x <= 0) return s; }
    return pool[pool.length - 1];
  }
  // A quantity that fits the item: kilos and litres as a shop sells them, a page of xerox by the dozen, one sherwani
  function qtyOf(s) {
    const unit = unitOf(s.name);
    if (flow === 'sale') {
      if (business === 'petrol') return unit === 'litre' ? pick([1, 2, 2, 3, 5, 10]) : 1;
      if (business === 'salon') return s.price <= 60 ? int(1, 2) : 1;
      if (unit === 'kg') return s.price >= 100 ? pick([0.25, 0.5, 0.5, 1]) : pick([0.5, 1, 2, 2, 5, 5, 10]);
      if (unit === 'litre') return pick([1, 1, 2, 2, 5]);
      if (unit === 'page') return pick([10, 12, 20, 25, 40, 50]);
      if (unit === 'dozen' || unit === 'bunch' || unit === 'moora') return int(1, 3);
      if (unit === 'plate') return int(1, 3);
      if (s.price <= 10) return pick([2, 4, 5, 6, 10, 12]);
      if (s.price <= 60) return int(1, 4);
      if (s.price <= 300) return int(1, 2);
      return 1;
    }
    if (s.price <= 10) return pick([10, 12, 15, 20, 25, 30]); // ironing: a bundle of clothes
    if (s.price <= 30) return int(4, 12);
    if (s.price <= 150) return int(1, 3);
    if (business === 'tailor' && s.price <= 600) return pick([1, 1, 1, 2, 2, 3]);
    return 1;
  }
  const line = (s) => [s.key, qtyOf(s)];
  function basket() {
    if (flow === 'sale') {
      const n = int(1, LINES[business] ?? 3);
      const got = [];
      for (let i = 0; i < n; i++) got.push(weighted(main, got.map((s) => s.key)));
      return got.map(line);
    }
    const first = weighted(main);
    const items = [line(first)];
    if (business === 'tailor' && addons.length && r() < 0.3) items.push(line(weighted(addons)));
    else if (r() < 0.25) items.push(line(weighted(main, [first.key])));
    return items;
  }
  const orders = [];
  const add = (o) => { orders.push(o); return o; };
  // Some of what is owed on an order paid back on a later day: credit collected, the rest still owed
  const partBack = (o, at, share) => {
    const owed = total(o.items) - o.pays.reduce((s, p) => s + p[0], 0);
    if (owed > 20) o.pays.push([Math.min(owed - 10, roundTo(owed * share, 10)), method(), day(at)]);
  };
  const first = main[0].key; // the shop's most usual thing: what both of Sravani's open orders have

  if (flow === 'sale') {
    // A sale paid on the spot, all of it; or on credit, with some of it paid back on later days
    const sale = (c, at, items, how = 'paid') => {
      const sum = total(items);
      const pays = how === 'paid' ? [[sum, method(), day(at)]] : [];
      return add({ c, status: 'delivered', created: day(at), due: null, items, worker: null, pays });
    };
    for (let at = -30; at <= -1; at++) {
      const wd = weekday(day(at));
      const n = wd === 6 || wd === 0 ? int(2, 3) : (r() < 0.15 ? 2 : 1);
      for (let i = 0; i < n; i++) sale(pick(ALL.filter((c) => c !== C.bhavana)), at, basket());
    }
    // Who owes: Lakshmi (twice, and paid part of the first back), Venkatesh (paid part back), Bhavana (no phone)
    const big = () => { let b = basket(); while (total(b) < 250) b = [...b, line(weighted(main, b.map(([k]) => k)))]; return b; };
    partBack(sale(C.lakshmi, -20, big(), 'credit'), -13, 0.5);
    sale(C.lakshmi, -9, big(), 'credit');
    partBack(sale(C.venkatesh, -16, big(), 'credit'), -6, 0.4);
    const bhavana = sale(C.bhavana, -12, big(), 'credit');
    orders.sort((a, b) => a.created.localeCompare(b.created));
    // Today: paid by cash and UPI, one on credit (Lakshmi again), one paid in part, and Bhavana paying some of hers back
    const now = [];
    for (const c of [C.swapna, 4, C.imran, 1, C.naveen, 18]) now.push(sale(c, 0, basket()));
    now[0].pays[0][1] = 'cash'; now[1].pays[0][1] = 'upi'; now[2].pays[0][1] = 'upi'; now[3].pays[0][1] = 'cash';
    sale(C.lakshmi, 0, big(), 'credit');
    const part = sale(C.venkatesh, 0, big(), 'credit');
    part.pays.push([roundTo(total(part.items) * 0.5, 10), 'cash', day(0)]);
    partBack(bhavana, 0, 0.5);
    return orders;
  }

  // ---- a job shop: work taken in, done, handed over
  const [fast, slow] = TURNAROUND[business] ?? [2, 5];
  const advanceOf = (sum, share) => (share >= 1 ? sum : Math.min(sum, roundTo(sum * share, sum >= 1000 ? 100 : 50)));
  const worker = () => (r() < 0.5 ? 0 : 1);
  const stageOf = (at, due) => { const f = (0 - at) / Math.max(1, due - at); return f < 0.34 ? 'received' : f < 0.67 ? 'cutting' : 'stitching'; };
  const job = (c, at, items, { due = at + int(fast, slow), status, advance = r() < 0.65 ? 0.3 + r() * 0.3 : 0, settled = true, handed = null } = {}) => {
    const sum = total(items);
    const pays = [];
    const adv = advance ? advanceOf(sum, advance) : 0;
    if (adv) pays.push([adv, method(), day(at)]);
    const st = status ?? (due >= 1 ? stageOf(at, due) : 'delivered');
    if (st === 'delivered' && settled && sum > adv) pays.push([sum - adv, method(), day(handed ?? Math.min(-1, due + int(0, 2)))]);
    return add({ c, status: st, created: day(at), due: day(due), items, worker: st === 'received' && r() < 0.5 ? null : worker(), pays });
  };
  for (let at = -30; at <= -1; at++) {
    const wd = weekday(day(at));
    const n = wd === 6 || wd === 0 ? int(2, 3) : (r() < 0.15 ? 2 : 1);
    for (let i = 0; i < n; i++) {
      const due = at + int(fast, slow);
      // Open work (not yet handed over) only for the newer customers; never late, and done ones wait as ready
      // (a third paid in full up front, by UPI as often as not; the rest an advance, or nothing yet)
      if (due >= 1) { job(pick(NEW), at, basket(), { due, advance: r() < 0.35 ? 1 : r() < 0.7 ? 0.3 + r() * 0.3 : 0 }); continue; }
      if (due >= -2 && r() < 0.5) { job(pick(NEW), at, basket(), { due, status: 'ready' }); continue; }
      job(pick(ALL.filter((c) => c !== C.bhavana)), at, basket(), { due: Math.min(due, -1) });
    }
  }
  // Handed over without being paid in full: Deepa, Imran and Usha (who paid part of it back later), Bhavana (no phone)
  const owing = (c, at, share) => job(c, at, basket(), { due: Math.min(at + slow, -2), advance: share, settled: false });
  owing(C.deepa, -24, 0.3);
  partBack(owing(C.imran, -18, 0), -5, 0.5);
  owing(C.bhavana, -14, 0.25);
  const usha = owing(C.usha, -11, 0.2);
  // Sravani has two open orders, both with the shop's usual thing: "Sravani ka … 2 din late" asks which one
  job(C.sravani, -3, [[first, 1]], { due: Math.max(2, -3 + slow), status: 'cutting', advance: 0.5 });
  job(C.sravani, -1, [[first, 2], ...basket().filter(([k]) => k !== first).slice(0, 1)], { due: Math.max(4, slow), status: 'received', advance: 0 });
  // Two ready jobs collected today, the rest paid as they leave the shop
  for (const c of [C.swapna, C.naveen]) job(c, -Math.max(2, slow - 1), basket(), { due: -1, handed: 0 });
  orders.sort((a, b) => a.created.localeCompare(b.created));
  // Today: new work taken in, with an advance by cash or UPI, one paid in full and one with nothing paid yet
  const takes = [[11, 0.5], [14, 0.4], [18, 0], [20, 1], [C.deepa, 0.5], [9, 0.3]];
  takes.forEach(([c, share], i) => {
    const o = job(c, 0, basket(), { due: Math.max(1, int(fast, slow)), status: 'received', advance: share });
    if (o.pays[0]) o.pays[0][1] = i % 2 ? 'upi' : 'cash';
  });
  // and a small job done while the customer waited (an alteration, a puncture), handed over and paid at once
  const quick = catalog.reduce((a, b) => (b.price < a.price ? b : a));
  job(C.naveen, 0, [[quick.key, 1]], { due: 0, status: 'delivered', advance: 1 });
  partBack(usha, 0, 0.4);
  return orders;
}

// A demo shop's supply orders to the demo sellers of its kind, one at each stage: two delivered weeks ago (its
// history), and one accepted, one out for delivery and one just sent. Open ones are for the things the shop uses
// least, so "running low" still has the everyday things (thread, rice) to suggest.
// items: the demo sellers' list for this kind of shop (catalogFor), in order. Returns
// [{ status, placed: days ago, moved: days ago, lines: [[item index, qty]], pay }]
export function supplyPlan(items) {
  const n = items.length;
  if (!n) return [];
  const at = (i) => ((i % n) + n) % n;
  const qty = (i) => (items[at(i)].price >= 1000 ? 1 : 2);
  const plan = [
    { status: 'delivered', placed: 24, moved: 23, lines: [[0, qty(0)], [1, 1]], pay: 'cod' },
    { status: 'delivered', placed: 13, moved: 12, lines: [[2, qty(2)], [0, 1]], pay: 'upi' },
    { status: 'accepted', placed: 2, moved: 1, lines: [[n - 1, qty(n - 1)]], pay: 'upi' },
    { status: 'out', placed: 1, moved: 0.1, lines: [[n - 2, qty(n - 2)]], pay: 'cod' },
    { status: 'placed', placed: 0.05, moved: 0.05, lines: [[n - 3, 1]], pay: 'upi' },
  ];
  // the same item twice in one order is one line
  return plan.map((p) => ({ ...p, lines: [...new Map(p.lines.map(([i, q]) => [at(i), [at(i), q]])).values()] }));
}
