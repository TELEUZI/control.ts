import { $, a$, button$, div$, input, input$ } from '@control.ts/signals';

input({ value: 'ok' });
input$({ value: 'ok' });
div$({ style: $({ color: 'red', '--accent': 'blue' }) });
div$({
  'aria-expanded': $(false),
  'data-count': $(3),
  style: {
    color: 'red',
    '--accent': 'blue',
  },
});
export const inputValue: string = input$({ value: $('ok') }).node.value;
export const anchorHref: string = a$({ href: '/' }).node.href;
export const buttonDisabled: boolean = button$({ disabled: $(true) }).node.disabled;
// @ts-expect-error div has no value
div$({ value: 'bad' });
// @ts-expect-error incorrect node type cannot be specified
div$<HTMLInputElement>({});
// @ts-expect-error input value is a string
input$({ value: 42 });
// @ts-expect-error input value signal must be string
input$({ value: $(42) });
