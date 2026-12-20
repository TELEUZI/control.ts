import type { RouterLinkTarget } from '@control.ts/router';
import { RouterLink$ } from '@control.ts/router/signals';
import { article$, type BaseComponent, div$, h1$, h2$, p$, section$ } from '@control.ts/signals';

import styles from './about.module.scss';

const highlights = [
  {
    title: '@control.ts/signals',
    description:
      'Fine-grained reactivity powered by Preact Signals binds state directly to DOM text, attributes, styles, and conditional branches with automatic teardown.',
  },
  {
    title: 'syncKeyedList',
    description:
      'Keyed list reconciliation keeps existing movie card DOM nodes intact across filtering, pagination, and state updates without virtual DOM diffing.',
  },
  {
    title: '@control.ts/router',
    description:
      'Lightweight isomorphic routing with typed params, base-path support, lazy route preloading on hover, and reactive signal state.',
  },
] as const;

export const AboutPage = (router: RouterLinkTarget): BaseComponent =>
  section$(
    { className: styles.aboutPage },
    h1$({ className: styles.title, txt: 'About Movie App' }),
    p$({
      className: styles.subtitle,
      txt: 'A showcase application built with control.ts directly on top of standard DOM nodes.',
    }),
    div$(
      { className: styles.features },
      ...highlights.map((item) =>
        article$(
          { className: styles.card },
          h2$({ className: styles.cardTitle, txt: item.title }),
          p$({ className: styles.cardText, txt: item.description }),
        ),
      ),
    ),
    RouterLink$(router, { to: '/', exact: true, className: styles.backLink, txt: 'Back to Movies' }),
  );
