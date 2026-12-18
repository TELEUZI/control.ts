import { expect, it } from 'vitest';

import { div$ } from '../component-tags';
import { mount } from '../mount';
import { $ } from '../signals';

it('stops property and child slot subscriptions when replacing a managed root', () => {
  const container = document.createElement('section');
  const text = $('before');
  const hidden = div$({ txt: text });
  const branch = $<typeof hidden | null>(hidden);
  const previous = div$({ title: text }, branch);
  const next = div$({ txt: text });
  mount(container, previous);
  branch.value = null;

  mount(container, next);
  text.value = 'after';
  const later = div$({});
  branch.value = later;

  expect(container.firstChild).toBe(next.node);
  expect(next.node.textContent).toBe('after');
  expect(previous.node.title).toBe('before');
  expect(previous.node.childNodes).toHaveLength(0);
  expect(hidden.node.textContent).toBe('before');
  expect(later.parent).toBeNull();
});
