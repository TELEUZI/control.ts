import { describe, expect, it, vi } from 'vitest';

import { applySvgProps, circle, foreignObject, g, path, svg, SVG_NS, svgTitle, text } from '../svg';

describe('svg namespace factories', () => {
  it('creates real SVG namespace elements', () => {
    const titleEl = svgTitle({ txt: 'Icon' });
    const pathEl = path({ d: 'M0 0h24v24H0z' });
    const circleEl = circle({ cx: 12, cy: 12, r: 8 });
    const groupEl = g({}, pathEl, circleEl);
    const foEl = foreignObject({ x: 0, y: 0, width: 10, height: 10 });
    const svgEl = svg({ viewBox: '0 0 24 24', width: 24, height: 24 }, titleEl, groupEl, foEl);

    for (const el of [svgEl, groupEl, pathEl, circleEl, titleEl, foEl]) {
      expect(el.namespaceURI).toBe(SVG_NS);
    }
    expect(svgEl.tagName).toBe('svg');
    expect(titleEl.tagName).toBe('title');
    expect(foEl.tagName).toBe('foreignObject');
  });

  it('applies SVG attributes, numeric props, className, style, text, aria/data, and events', () => {
    const onClick = vi.fn();
    const el = svg(
      {
        viewBox: '0 0 24 24',
        width: 24,
        height: 24,
        className: 'icon icon-check',
        'stroke-width': 2,
        'aria-hidden': true,
        'data-testid': 'check-icon',
        style: {
          color: 'red',
          '--stroke-color': 'currentColor',
        },
        onclick: onClick,
      },
      null,
      circle({ cx: 12, cy: 12, r: 10 }),
      null,
    );

    expect(el.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(el.getAttribute('width')).toBe('24');
    expect(el.getAttribute('height')).toBe('24');
    expect(el.getAttribute('class')).toBe('icon icon-check');
    expect(el.getAttribute('stroke-width')).toBe('2');
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(el.getAttribute('data-testid')).toBe('check-icon');
    expect(el.style.color).toBe('red');
    expect(el.style.getPropertyValue('--stroke-color')).toBe('currentColor');
    expect(el.children).toHaveLength(1);

    el.dispatchEvent(new MouseEvent('click'));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('handles txt precedence over textContent and removes null/undefined attributes', () => {
    const withTxt = text({ txt: 'Primary', textContent: 'Fallback' });
    expect(withTxt.textContent).toBe('Primary');

    const withTextContent = text({ txt: undefined, textContent: 'Secondary' });
    expect(withTextContent.textContent).toBe('Secondary');

    const el = path({ d: 'M0 0', fill: 'red', stroke: 'blue' });
    expect(el.getAttribute('fill')).toBe('red');
    expect(el.getAttribute('stroke')).toBe('blue');

    applySvgProps(el, { fill: null, stroke: undefined });
    expect(el.hasAttribute('fill')).toBe(false);
    expect(el.hasAttribute('stroke')).toBe(false);
    expect(el.getAttribute('d')).toBe('M0 0');
  });

  it('does not mutate frozen props objects', () => {
    const frozenProps = Object.freeze({
      viewBox: '0 0 16 16',
      className: 'frozen-svg',
      txt: 'Label',
      style: Object.freeze({ display: 'block', '--size': '16px' }),
    });

    const el = svg(frozenProps);
    expect(el.getAttribute('viewBox')).toBe('0 0 16 16');
    expect(el.getAttribute('class')).toBe('frozen-svg');
    expect(el.textContent).toBe('Label');
    expect(el.style.display).toBe('block');
  });
});
