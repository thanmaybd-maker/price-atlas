'use client';
// "Every category." Each card is one shelf: what must match before two listings count as the
// same product, one of our own 3D objects, real searches to try, and how many products it holds.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { Category } from '@domain/index';
import { TurnObject } from './objects';

type Note = {
  label: string;
  id: Category;
  g: 'tech' | 'care' | 'home' | 'more';
  note: string;
  m: string[];
  ex: string[];
};
const C: Note[] = [
  {
    label: 'Phones',
    id: 'phones',
    g: 'tech',
    note: 'Get a ping after a fresh matching check reaches your target. A 256 GB model never stands in for 128 GB.',
    m: ['Model', 'Storage', 'Memory', 'Colour'],
    ex: ['Apple iPhone 16 128 GB Black', 'Google Pixel 9 256 GB'],
  },
  {
    label: 'Laptops',
    id: 'laptops',
    g: 'tech',
    note: 'An M2 and an M4 MacBook Air are different products, even at the same price.',
    m: ['Model', 'Chip', 'Memory', 'Storage'],
    ex: ['Apple MacBook Air M2 16 GB 256 GB'],
  },
  {
    label: 'Tablets',
    id: 'tablets',
    g: 'tech',
    note: 'A tablet sold in a bundle is still a tablet, and Wi-Fi and 5G models are never mixed.',
    m: ['Model', 'Storage', 'Wi-Fi or 5G'],
    ex: ['Apple iPad Air M2 128 GB', 'Motorola Pad 70 Pro'],
  },
  {
    label: 'Smartwatches',
    id: 'wearables',
    g: 'tech',
    note: 'A 1.83 inch and a 2.01 inch watch are different products, and so are two strap colours.',
    m: ['Model', 'Display size', 'Colour'],
    ex: ['Fire-Boltt Ninja Call Pro Plus', 'Noise Pulse 4 Max'],
  },
  {
    label: 'Audio',
    id: 'audio',
    g: 'tech',
    note: 'AirPods with their case are audio, and an XM4 never stands in for an XM5.',
    m: ['Model number', 'Colour'],
    ex: ['Sony WH-1000XM5', 'Sony WF-C700N'],
  },
  {
    label: 'Monitors',
    id: 'monitors',
    g: 'tech',
    note: 'Screen size and resolution both have to agree.',
    m: ['Model', 'Size', 'Resolution'],
    ex: ['Samsung 24-inch QHD monitor'],
  },
  {
    label: 'Beauty & cosmetics',
    id: 'beauty',
    g: 'care',
    note: 'Every shade is its own product, matched shade by shade.',
    m: ['Shade', 'Size', 'Finish'],
    ex: ['Lakmé matte lipstick', 'Kay Beauty matte lipstick', 'RENEE matte lipstick'],
  },
  {
    label: 'Skin & hair care',
    id: 'personal-care',
    g: 'care',
    note: 'A 250 ml and a 400 ml bottle are different products. Cross-border prices retain their source currency; shipping and import costs may be extra.',
    m: ['Size', 'Variant'],
    ex: ['Minimalist face serum', 'Cetaphil relief cream'],
  },
  {
    label: 'Home & kitchen',
    id: 'home-kitchen',
    g: 'home',
    note: 'A 3 litre cooker is not a 5 litre one, and a set of two is not one piece.',
    m: ['Model', 'Capacity', 'Material', 'Pack size'],
    ex: ['Prestige pressure cooker 5 litre', 'Milton water bottle 1 litre'],
  },
  {
    label: 'Furniture',
    id: 'furniture',
    g: 'home',
    note: 'A queen bed never stands in for a king, and engineered wood is not solid wood.',
    m: ['Size', 'Material', 'Colour'],
    ex: ['Office chair under 8000', 'Study table with drawer'],
  },
  {
    label: 'Appliances',
    id: 'appliances',
    g: 'home',
    note: 'Kettles, irons and fryers are matched on model, wattage and capacity.',
    m: ['Model', 'Wattage', 'Capacity'],
    ex: ['Prestige electric kettle 1.5 L'],
  },
  {
    label: 'Servers & computers',
    id: 'computers',
    g: 'tech',
    note: 'The processor, the memory and the drive all have to be the same.',
    m: ['Processor', 'Memory', 'Storage'],
    ex: ['Mini PC 16 GB', 'Dell PowerEdge'],
  },
  {
    label: 'TVs',
    id: 'tvs',
    g: 'tech',
    note: 'Same screen size, same panel, same model year. A 43 inch never stands in for a 55.',
    m: ['Model', 'Screen size', 'Panel'],
    ex: ['Samsung 55 inch 4K TV', 'Sony Bravia 43 inch'],
  },
  {
    label: 'Computer accessories',
    id: 'accessories',
    g: 'tech',
    note: 'A phone case is an accessory even when it names the phone.',
    m: ['Model number', 'Colour'],
    ex: ['Logitech M331 mouse'],
  },
  {
    label: 'Fashion',
    id: 'fashion',
    g: 'care',
    note: 'Shirts, skirts and suits. Prices can change with size, so the size you pick is part of the match.',
    m: ['Size', 'Colour', 'Fit'],
    ex: ['Formal cotton shirt', 'A-line midi skirt', 'Two-piece suit'],
  },
  {
    label: 'Books',
    id: 'books',
    g: 'more',
    note: 'The ISBN check digit is verified, and a paperback never stands in for a hardcover.',
    m: ['ISBN-13', 'Format'],
    ex: ['Atomic Habits paperback'],
  },
  {
    label: 'Stationery',
    id: 'stationery',
    g: 'more',
    note: 'One letter apart is a different calculator: fx-991CW is kept, fx-991ES Plus is not.',
    m: ['Model number'],
    ex: ['Casio fx-991CW'],
  },
  {
    label: 'Warranty & services',
    id: 'services',
    g: 'more',
    note: 'A warranty plan is filed under services, never as the product it covers.',
    m: ['Plan', 'Covered product'],
    ex: ['Extended warranty for headphones'],
  },
  {
    label: 'Other products',
    id: 'other',
    g: 'more',
    note: 'Anything verified that fits no shelf yet lands here, and still needs decisive details before two stores are compared.',
    m: ['Brand', 'Model', 'Size'],
    ex: ['Philips steam iron'],
  },
];
const GROUPS = [
  ['all', 'All'],
  ['tech', 'Tech'],
  ['care', 'Beauty, care and fashion'],
  ['home', 'Home and kitchen'],
  ['more', 'Books and more'],
] as const;
export function CategoriesBoard() {
  const [group, setGroup] = useState<(typeof GROUPS)[number][0]>('all');
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    let alive = true;
    fetch('/api/v1/catalog/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (alive && Array.isArray(j?.categories))
          setCounts(
            Object.fromEntries(
              j.categories.map((c: { id: string; count: number }) => [c.id, c.count]),
            ),
          );
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return (
    <div className="cs">
      <main className="wrap">
        <div className="hd">
          <div>
            <h1>Every category.</h1>
            <p>
              Each card is one shelf. It shows what has to match there before two listings count as
              the same product, and a few real searches to try.
            </p>
          </div>
          <div className="filter" role="group" aria-label="Show">
            {GROUPS.map(([v, l]) => (
              <button
                key={v}
                type="button"
                className={group === v ? 'on' : ''}
                aria-pressed={group === v}
                onClick={() => setGroup(v)}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        <div className="board">
          {C.map((c, i) => (
            <article
              key={c.label}
              className={`note${group === 'all' || group === c.g ? '' : ' gone'}`}
            >
              <TurnObject name={c.id} delay={(i % 5) * 120} />
              <h2>
                <Link prefetch={false} href={`/category/${c.id}`}>
                  {c.label}
                </Link>
              </h2>
              <p>{c.note}</p>
              {counts && c.id in counts && (
                <p className="cnt">
                  {new Intl.NumberFormat('en-IN').format(counts[c.id])} product
                  {counts[c.id] === 1 ? '' : 's'}
                </p>
              )}
              <h3>Must match</h3>
              <div className="mm">
                {c.m.map((v) => (
                  <span key={v}>{v}</span>
                ))}
              </div>
              <div className="exs">
                {c.ex.map((q) => (
                  <Link prefetch={false} key={q} href={`/search?q=${encodeURIComponent(q)}`}>
                    {q}
                    <span>search</span>
                  </Link>
                ))}
              </div>
            </article>
          ))}
        </div>
      </main>
    </div>
  );
}
