import { mount } from '@control.ts/signals';

import { PageWrapper } from './page';
import { appRouter } from './router';

mount(document.querySelector<HTMLDivElement>('#app')!, PageWrapper());
appRouter.start();
