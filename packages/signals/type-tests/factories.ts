import { $, a$, button$, div$, input, input$ } from '@control.ts/signals';
import { attachDraggable, attachDropZone } from '@control.ts/signals/dnd';
import { path as svgPath, svg } from '@control.ts/signals/svg';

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

export const svgNode: SVGSVGElement = svg(
  {
    viewBox: '0 0 24 24',
    width: 24,
    height: 24,
    'stroke-width': 2,
    'aria-hidden': true,
    onclick: (e) => {
      void e.clientX;
    },
  },
  svgPath({ d: 'M0 0h24v24H0z' }),
);
export const pathNode: SVGPathElement = svgPath({ d: 'M0 0L10 10' });

export const draggableController = attachDraggable(div$({}), {});
export const dropZoneController = attachDropZone(div$({}), {});
