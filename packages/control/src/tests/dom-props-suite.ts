import { describe, expect, it } from 'vitest';

import type { AriaAndDataAttributes, StyleProps } from '../dom-props';

export interface DomPropsTestFactories {
  div: (
    props: {
      id?: string;
      txt?: string;
      textContent?: string;
      style?: StyleProps;
    } & AriaAndDataAttributes,
    ...children: HTMLElement[]
  ) => HTMLElement | { node: HTMLElement };
  input: (
    props: {
      type?: string;
      checked?: boolean;
      disabled?: boolean;
    } & AriaAndDataAttributes,
  ) => HTMLInputElement | { node: HTMLInputElement };
  button: (
    props: {
      disabled?: boolean;
    } & AriaAndDataAttributes,
  ) => HTMLButtonElement | { node: HTMLButtonElement };
}

function getNode<T extends HTMLElement>(target: T | { node: T }): T {
  return target instanceof HTMLElement ? target : target.node;
}

export function testDomPropsSuite(suiteName: string, factories: DomPropsTestFactories): void {
  describe(`${suiteName} DOM props`, () => {
    it('applies textContent when txt is not provided', () => {
      const node = getNode(factories.div({ textContent: 'title' }));
      expect(node.textContent).toBe('title');
    });

    it('applies empty txt and gives txt precedence over textContent', () => {
      const emptyTxtNode = getNode(factories.div({ txt: '' }));
      expect(emptyTxtNode.textContent).toBe('');

      const overridingEmptyNode = getNode(factories.div({ txt: '', textContent: 'fallback' }));
      expect(overridingEmptyNode.textContent).toBe('');

      const overridingNode = getNode(factories.div({ textContent: 'fallback', txt: 'preferred' }));
      expect(overridingNode.textContent).toBe('preferred');
    });

    it('keeps txt text node before appended children', () => {
      const child = document.createElement('span');
      const node = getNode(factories.div({ txt: 'hello' }, child));

      expect(node.childNodes).toHaveLength(2);
      expect(node.childNodes[0]?.textContent).toBe('hello');
      expect(node.childNodes[1]).toBe(child);
      expect(node.children[0]).toBe(child);
    });

    it('does not throw or mutate frozen props or frozen style objects', () => {
      const style = Object.freeze({ color: 'red', '--accent': 'blue' } as StyleProps);
      const props = Object.freeze({
        txt: 'frozen',
        textContent: 'ignored',
        style,
        'data-state': 'ready',
      });

      const node = getNode(factories.div(props));

      expect(node.textContent).toBe('frozen');
      expect(node.style.color).toBe('red');
      expect(node.style.getPropertyValue('--accent')).toBe('blue');
      expect(node.getAttribute('data-state')).toBe('ready');
      expect(props.textContent).toBe('ignored');
      expect(props.txt).toBe('frozen');
    });

    it('applies standard CSS properties and CSS custom properties via style', () => {
      const node = getNode(
        factories.div({
          style: {
            color: 'red',
            fontSize: '16px',
            '--accent': '#123456',
          },
        }),
      );

      expect(node.style.color).toBe('red');
      expect(node.style.fontSize).toBe('16px');
      expect(node.style.getPropertyValue('--accent')).toBe('#123456');
    });

    it('applies boolean properties on input and button', () => {
      const uncheckedInput = getNode(factories.input({ type: 'checkbox', checked: false }));
      const checkedInput = getNode(factories.input({ type: 'checkbox', checked: true }));
      const enabledButton = getNode(factories.button({ disabled: false }));
      const disabledButton = getNode(factories.button({ disabled: true }));

      expect(uncheckedInput.checked).toBe(false);
      expect(checkedInput.checked).toBe(true);
      expect(enabledButton.disabled).toBe(false);
      expect(disabledButton.disabled).toBe(true);
    });

    it('sets and omits aria-* and data-* attributes properly', () => {
      const node = getNode(
        factories.div({
          'aria-expanded': false,
          'aria-label': null,
          'aria-hidden': undefined,
          'data-count': 3,
          'data-empty': null,
          'data-missing': undefined,
        }),
      );

      expect(node.getAttribute('aria-expanded')).toBe('false');
      expect(node.getAttribute('data-count')).toBe('3');
      expect(node.hasAttribute('aria-label')).toBe(false);
      expect(node.hasAttribute('aria-hidden')).toBe(false);
      expect(node.hasAttribute('data-empty')).toBe(false);
      expect(node.hasAttribute('data-missing')).toBe(false);
    });

    it('does not coerce undefined property values to string "undefined"', () => {
      const node = getNode(factories.div({ id: undefined }));
      expect(node.id).toBe('');
      expect(node.hasAttribute('id')).toBe(false);
    });
  });
}
