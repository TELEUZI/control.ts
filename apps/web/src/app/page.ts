import { RouterOutlet$ } from '@control.ts/router/signals';
import { BaseComponent } from '@control.ts/signals';

import { Header } from './components/header/header';
import { appRouter } from './router';

class PageWrapperComponent extends BaseComponent {
  constructor() {
    console.log('PageWrapperComponent');
    super(
      {
        className: 'page-wrapper',
      },
      Header(appRouter),
      RouterOutlet$(appRouter, { tag: 'main', className: 'main' }),
    );
  }
}

export const PageWrapper = () => new PageWrapperComponent();
