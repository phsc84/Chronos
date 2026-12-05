/** Tiles of the navigable years, opened from the title of the Year view (§17.4). */
import { yearOf } from '../../domain/time.ts';
import type { NavigationRange } from '../../app/useCases.ts';
import { h } from '../dom.ts';
import { yearHash } from '../routes.ts';

function tile(label: string, href: string, current: boolean): HTMLAnchorElement {
  return h(
    'a',
    { href, class: 'period-tile', 'aria-label': label, 'aria-current': current ? 'page' : undefined },
    label,
  );
}

export function yearMenu(range: NavigationRange, current: number): HTMLDivElement {
  const first = yearOf(range.first);
  const last = yearOf(range.last);
  return h(
    'div',
    { class: 'period-grid' },
    Array.from({ length: last - first + 1 }, (_, index) => first + index).map((year) =>
      tile(String(year), yearHash(year), year === current),
    ),
  );
}
