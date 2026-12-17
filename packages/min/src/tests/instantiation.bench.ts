import { bench, describe, expect } from 'vitest';

import { div } from '../element-tags';
import { createElementFactory } from '../factories';

describe('Element Instantiation', () => {
  const props = { id: 'test', className: 'container', txt: 'Hello World' };
  const customDivFactory = createElementFactory('div');

  function createNativeDiv() {
    const node = document.createElement('div');
    node.id = props.id;
    node.className = props.className;
    node.textContent = props.txt;
    return node;
  }

  const cases = [
    { name: 'vanilla document.createElement', create: createNativeDiv },
    { name: 'createElementFactory (raw)', create: () => customDivFactory({ ...props }) },
    { name: 'element-tags (div)', create: () => div({ ...props }) },
  ];

  for (const { name, create } of cases) {
    bench(
      name,
      () => {
        create();
      },
      {
        setup() {
          expect(create().outerHTML).toBe('<div id="test" class="container">Hello World</div>');
        },
      },
    );
  }
});
