import rsSchoolLogo from '@assets/rs_school.svg';
import type { RouterLinkTarget } from '@control.ts/router';
import { RouterLink$ } from '@control.ts/router/signals';
import { a$, div$, h2$, header$, img$, nav$ } from '@control.ts/signals';

import styles from './header.module.scss';

export const Header = (router: RouterLinkTarget) => {
  return header$(
    { className: styles.header },
    RouterLink$(
      router,
      { to: '/', exact: true, className: styles.link },
      h2$({
        className: styles.title,
        textContent: 'Movie app',
      }),
    ),
    nav$(
      { className: styles.nav, 'aria-label': 'Primary navigation' },
      RouterLink$(router, {
        to: '/',
        exact: true,
        className: styles.navLink,
        activeClass: styles.navLinkActive,
        txt: 'Movies',
      }),
      RouterLink$(router, {
        to: '/favorites',
        className: styles.navLink,
        activeClass: styles.navLinkActive,
        txt: 'Favorites',
      }),
      RouterLink$(router, {
        to: '/about',
        prefetchOnHover: true,
        className: styles.navLink,
        activeClass: styles.navLinkActive,
        txt: 'About',
      }),
    ),
    div$(
      {
        className: styles.logo,
      },
      a$(
        { href: 'https://rs.school/js/', target: '_blank' },
        img$({
          src: rsSchoolLogo,
          alt: 'rs-school-logo',
        }),
      ),
    ),
  );
};
