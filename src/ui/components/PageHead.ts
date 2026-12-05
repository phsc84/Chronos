/** Page head with eyebrow, title, arrows and description (§17.4). */
import { h, uniqueId, type Child } from '../dom.ts';
import { icon, type IconName } from '../icons.ts';

/** A previous/next arrow; disabled outside the navigation range. */
export function navArrow(href: string | null, label: string, name: IconName): HTMLElement {
  return href
    ? h('a', { href, class: 'workspace-icon', 'aria-label': label, title: label }, icon(name))
    : h(
        'span',
        {
          class: 'workspace-icon disabled',
          role: 'link',
          'aria-disabled': 'true',
          'aria-label': label,
          title: `${label}: outside the navigation range`,
        },
        icon(name),
      );
}

function titleMenu(id: string, content: Child): HTMLDivElement {
  const menu: HTMLDivElement = h(
    'div',
    {
      id,
      popover: 'auto',
      class: 'title-menu',
      onclick: (event: Event) => {
        if ((event.target as Element).closest('a')) menu.hidePopover();
      },
    },
    content,
  );
  return menu;
}

export interface PageHeadOptions {
  eyebrow: string;
  title: string;
  /** Widest texts of the title, so the arrows don't move. */
  sizers?: string[];
  description?: string;
  before?: HTMLElement;
  after?: HTMLElement;
  /** Content of a popover opened by the title. */
  menu?: HTMLElement;
}

export function pageHead(options: PageHeadOptions, ...content: Child[]): HTMLElement {
  const titleId = uniqueId('page-title');
  const { menu } = options;
  const menuId = menu ? uniqueId('title-menu') : undefined;
  const chevron = (): SVGElement | null => (menu ? icon('chevronDown') : null);
  const face = menuId
    ? h(
        'button',
        { type: 'button', class: 'title-face title-button', popovertarget: menuId },
        h('span', null, options.title),
        chevron(),
      )
    : h('span', null, options.title);
  const title = options.sizers?.length
    ? h(
        'h1',
        { id: titleId, class: 'sized-title' },
        face,
        options.sizers.map((sizer) =>
          h('span', { class: 'title-face title-sizer', 'aria-hidden': 'true' }, h('span', null, sizer), chevron()),
        ),
      )
    : h('h1', { id: titleId }, face);
  const head = h(
    'div',
    { class: 'workspace-page-head' },
    h(
      'div',
      null,
      h('p', { class: 'workspace-eyebrow' }, options.eyebrow),
      h(
        'div',
        { class: 'page-title-row' },
        options.before ?? null,
        title,
        options.after ?? null,
        menuId && menu ? titleMenu(menuId, menu) : null,
      ),
      options.description === undefined ? null : h('p', { class: 'page-description' }, options.description),
    ),
  );
  return h('section', { 'aria-labelledby': titleId }, head, content);
}
