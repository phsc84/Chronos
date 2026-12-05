/** Top bar with brand, version and account menu (§17.3). */
import { h } from '../dom.ts';
import { appIconUrl, icon, topbarPattern } from '../icons.ts';

export interface Account {
  name: string;
  userId: string;
  fallback: boolean;
  location: string;
}

/** Initials of the first and last word, or the first two letters; `?` if empty. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? `${words[0]?.[0] ?? ''}${words.at(-1)?.[0] ?? ''}` : (words[0] ?? '?').slice(0, 2);
  return letters.toUpperCase();
}

export function greeting(now: Date): string {
  const hour = now.getHours();
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

function accountMenu(account: Account): HTMLDivElement {
  const avatar = (): HTMLSpanElement =>
    h(
      'span',
      { class: 'account-avatar', 'aria-hidden': 'true', dataset: { account: 'initials' } },
      initials(account.name || account.userId),
    );
  const panel = h(
    'div',
    { id: 'account-panel', class: 'account-panel', hidden: true },
    h(
      'div',
      { class: 'account-panel-header' },
      avatar(),
      h(
        'div',
        null,
        h('b', { dataset: { account: 'name' } }, account.name || account.userId),
        h('small', null, account.userId),
      ),
    ),
    h(
      'dl',
      { class: 'account-details' },
      h('dt', null, account.fallback ? 'Storage' : 'Data folder'),
      h('dd', null, account.fallback ? 'Fallback mode, saved as downloads' : account.location),
    ),
  );
  const button = h(
    'button',
    {
      id: 'account-button',
      type: 'button',
      class: 'account-button',
      'aria-expanded': 'false',
      'aria-controls': 'account-panel',
      title: account.name,
    },
    avatar(),
    h(
      'span',
      { class: 'account-text' },
      h('small', { dataset: { account: 'greeting' } }, greeting(new Date())),
      h('b', { dataset: { account: 'name' } }, account.name || account.userId),
    ),
    icon('chevronDown'),
  );
  const container = h('div', { class: 'account' }, button, panel);
  const setOpen = (open: boolean): void => {
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  };
  button.addEventListener('click', () => setOpen(panel.hidden === true));
  document.addEventListener('click', (event) => {
    if (!panel.hidden && event.target instanceof Node && !container.contains(event.target)) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || panel.hidden) return;
    setOpen(false);
    button.focus();
  });
  return container;
}

/** Updates the name, initials and greeting after a change or every minute. */
export function refreshAccount(topbar: HTMLElement, name: string, userId: string, now: Date): void {
  const shown = name || userId;
  const set = (key: string, text: string): void =>
    topbar.querySelectorAll(`[data-account="${key}"]`).forEach((element) => {
      element.textContent = text;
    });
  set('name', shown);
  set('initials', initials(shown));
  set('greeting', greeting(now));
  topbar.querySelector('#account-button')?.setAttribute('title', name);
}

export function topbar(account?: Account): HTMLElement {
  return h(
    'header',
    { class: 'topbar' },
    topbarPattern(),
    h(
      'a',
      { class: 'brand', href: '#/report', 'aria-label': 'Chronos, go to Report times' },
      h('img', { class: 'brand-icon', src: appIconUrl(), alt: '' }),
      h(
        'div',
        null,
        h('span', { class: 'brand-name' }, 'CHRONOS'),
        h('p', { class: 'brand-subtitle' }, 'Working-time logger'),
      ),
    ),
    account
      ? h(
          'div',
          { class: 'topbar-actions' },
          h('span', { class: 'status-pill', title: 'Chronos version' }, `v${__CHRONOS_VERSION__}`),
          accountMenu(account),
        )
      : null,
  );
}
