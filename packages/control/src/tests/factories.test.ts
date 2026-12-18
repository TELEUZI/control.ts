import { describe, expect, it } from 'vitest';

import { BaseComponent } from '../base-component';
import type { Props } from '../control';
import { button, div, input } from '../element-tags';
import { createElementFactory, createElementFactoryFabric } from '../factories';
import { testDomPropsSuite } from './dom-props-suite';

it('preserves the factory tag when props specify undefined', () => {
  const factory = createElementFactoryFabric(BaseComponent)('input');
  expect(factory({ tag: undefined }).node).toBeInstanceOf(HTMLInputElement);
});

describe('createElementFactory', () => {
  // should return a function that creates an HTMLElement with given tag and props
  it('should return a function that creates an HTMLElement with given tag and props when called with valid arguments', () => {
    const factory = createElementFactory('div');
    const props = { id: 'myDiv', className: 'container' };
    const element = factory(props);

    expect(element).toBeInstanceOf(HTMLElement);
    expect(element.tagName).toBe('DIV');
    expect(element.id).toBe('myDiv');
    expect(element.className).toBe('container');
  });

  // should create an HTMLElement with given tag and props
  it('should create an HTMLElement with given tag and props when called with valid arguments', () => {
    const factory = createElementFactory('button');
    const props = { id: 'myButton', disabled: true };
    const element = factory(props);

    expect(element).toBeInstanceOf(HTMLElement);
    expect(element.tagName).toBe('BUTTON');
    expect(element.id).toBe('myButton');
    expect(element.disabled).toBe(true);
  });

  // should append children to the created HTMLElement
  it('should append children to the created HTMLElement when called with valid arguments', () => {
    const factory = createElementFactory('div');
    const child1 = document.createElement('span');
    const child2 = document.createElement('p');
    const element = factory({}, child1, child2);

    expect(element).toBeInstanceOf(HTMLElement);
    expect(element.tagName).toBe('DIV');
    expect(element.children.length).toBe(2);
    expect(element.children[0]).toBe(child1);
    expect(element.children[1]).toBe(child2);
  });
});

testDomPropsSuite('control element factories', { div, input, button });
testDomPropsSuite('control BaseComponent', {
  div: (props, ...children) => new BaseComponent({ ...props, tag: 'div' }, ...children),
  input: (props) => new BaseComponent<HTMLInputElement, Props<HTMLInputElement>>({ ...props, tag: 'input' }),
  button: (props) => new BaseComponent<HTMLButtonElement, Props<HTMLButtonElement>>({ ...props, tag: 'button' }),
});
