/** Lucide-style icons (§17.5) and the decorative top bar pattern. */

const SVG = 'http://www.w3.org/2000/svg';

interface IconShape {
  rects?: [number, number, number, number, number][];
  circles?: [number, number, number][];
  paths?: string[];
}

const ICONS = {
  today: { circles: [[12, 12, 10]], paths: ['M12 6v6l4 2'] },
  year: { paths: ['M3 3v18h18', 'M8 17v-5M13 17V8M18 17v-8'] },
  overview: { rects: [[3, 3, 18, 18, 2]], paths: ['M3 9h18M3 15h18M9 3v18'] },
  profile: { circles: [[12, 8, 4]], paths: ['M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1'] },
  settings: {
    circles: [
      [15, 6, 2],
      [9, 12, 2],
      [17, 18, 2],
    ],
    paths: ['M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1'],
  },
  chevronLeft: { paths: ['m15 18-6-6 6-6'] },
  chevronRight: { paths: ['m9 18 6-6-6-6'] },
  chevronsRight: { paths: ['m6 17 5-5-5-5', 'm13 17 5-5-5-5'] },
  chevronDown: { paths: ['m6 9 6 6 6-6'] },
  plus: { paths: ['M12 5v14M5 12h14'] },
  minus: { paths: ['M5 12h14'] },
  clear: { paths: ['M18 6 6 18M6 6l12 12'] },
  checkIn: { paths: ['M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4', 'm10 17 5-5-5-5', 'M15 12H3'] },
  checkOut: { paths: ['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'm16 17 5-5-5-5', 'M21 12H9'] },
  range: { rects: [[3, 4, 18, 18, 2]], paths: ['M16 2v4M8 2v4M3 10h18', 'M8 16h8', 'm13 13 3 3-3 3'] },
  menu: { paths: ['M4 6h16M4 12h16M4 18h16'] },
  download: { paths: ['M12 15V3', 'm7 10 5 5 5-5', 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4'] },
  folder: {
    paths: [
      'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z',
    ],
  },
} satisfies Record<string, IconShape>;

export type IconName = keyof typeof ICONS;

export function svg(tag: string, attributes: Record<string, string | number>, ...children: Node[]): SVGElement {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  element.append(...children);
  return element;
}

const ICON_ATTRIBUTES = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': 2,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
  'aria-hidden': 'true',
  focusable: 'false',
  class: 'icon',
};

export function icon(name: IconName): SVGElement {
  const shape: IconShape = ICONS[name];
  return svg(
    'svg',
    ICON_ATTRIBUTES,
    ...(shape.rects ?? []).map(([x, y, width, height, rx]) => svg('rect', { x, y, width, height, rx })),
    ...(shape.circles ?? []).map(([cx, cy, r]) => svg('circle', { cx, cy, r })),
    ...(shape.paths ?? []).map((d) => svg('path', { d })),
  );
}

/** The data URL of the favicon, inserted by the build; reused for the brand and setup icons. */
export function appIconUrl(): string {
  return document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href ?? '';
}

/** The decorative timeline of the top bar (§17.3). */
export function topbarPattern(): SVGElement {
  const ticks = Array.from(
    { length: 15 },
    (_, index) => `M${20 + index * 40} ${index % 3 === 0 ? 56 : 62}v${index % 3 === 0 ? 22 : 10}`,
  ).join('');
  const bars: [number, number][] = [
    [100, 230],
    [270, 400],
    [440, 540],
  ];
  return svg(
    'svg',
    {
      class: 'topbar-pattern',
      viewBox: '0 0 600 100',
      preserveAspectRatio: 'xMaxYMid slice',
      'aria-hidden': 'true',
      focusable: 'false',
    },
    svg('path', { d: `M20 72H580${ticks}`, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.2 }),
    ...bars.flatMap(([from, to]) => [
      svg('rect', { x: from, y: 34, width: to - from, height: 12, rx: 6, fill: 'currentColor', opacity: 0.55 }),
      svg('circle', { cx: from, cy: 40, r: 5, fill: 'currentColor' }),
      svg('circle', { cx: to, cy: 40, r: 5, fill: 'currentColor' }),
    ]),
  );
}
