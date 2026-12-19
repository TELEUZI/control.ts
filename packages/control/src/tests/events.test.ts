import { describe, expect, it, vi } from 'vitest';

import { BaseComponent } from '../base-component';

describe('Control event lifecycle (on / once / off / listen)', () => {
  it('on() attaches listener, returns working Unsubscribe, and auto-removes on destroy()', () => {
    const component = new BaseComponent({ tag: 'button', txt: 'Click' });
    const onClick = vi.fn();

    const unsubscribe = component.on('click', onClick);
    expect(component.subscriptions).toContain(unsubscribe);

    component.node.dispatchEvent(new MouseEvent('click'));
    expect(onClick).toHaveBeenCalledTimes(1);

    unsubscribe();
    expect(component.subscriptions).not.toContain(unsubscribe);

    // Idempotent unsubscribe
    unsubscribe();

    component.node.dispatchEvent(new MouseEvent('click'));
    expect(onClick).toHaveBeenCalledTimes(1);

    // Auto-cleanup on destroy()
    const onFocus = vi.fn();
    component.on('focus', onFocus);
    expect(component.subscriptions).toHaveLength(1);

    component.destroy();
    expect(component.subscriptions).toHaveLength(0);

    component.node.dispatchEvent(new FocusEvent('focus'));
    expect(onFocus).not.toHaveBeenCalled();
  });

  it('off() removes listener and cleans up matching subscription respecting capture option', () => {
    const parent = new BaseComponent({ tag: 'div' });
    const child = new BaseComponent({ tag: 'button' });
    parent.append(child);

    const onCapture = vi.fn();
    const onBubble = vi.fn();

    const unsubCapture = parent.on('click', onCapture, { capture: true });
    const unsubBubble = parent.on('click', onBubble);
    expect(parent.subscriptions).toHaveLength(2);

    // Removing bubble listener must not remove capture listener
    parent.off('click', onBubble);
    expect(parent.subscriptions).not.toContain(unsubBubble);
    expect(parent.subscriptions).toContain(unsubCapture);

    child.node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onBubble).not.toHaveBeenCalled();
    expect(onCapture).toHaveBeenCalledTimes(1);

    // Removing with capture: false does not remove capture: true listener
    parent.off('click', onCapture, false);
    expect(parent.subscriptions).toContain(unsubCapture);

    // Removing with capture: true cleans up capture listener
    parent.off('click', onCapture, true);
    expect(parent.subscriptions).toHaveLength(0);

    child.node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onCapture).toHaveBeenCalledTimes(1);

    // Fallback: removing a listener attached directly via addEventListener
    const rawHandler = vi.fn();
    parent.node.addEventListener('click', rawHandler);
    parent.off('click', rawHandler);
    parent.node.dispatchEvent(new MouseEvent('click'));
    expect(rawHandler).not.toHaveBeenCalled();

    parent.destroy();
  });

  it('once() fires only once, cleans up subscription after firing, and cancels on destroy()', () => {
    const component = new BaseComponent({ tag: 'button' });
    const onOnce = vi.fn();

    const unsubscribe = component.once('click', onOnce);
    expect(component.subscriptions).toContain(unsubscribe);

    component.node.dispatchEvent(new MouseEvent('click'));
    expect(onOnce).toHaveBeenCalledTimes(1);
    expect(component.subscriptions).not.toContain(unsubscribe);

    component.node.dispatchEvent(new MouseEvent('click'));
    expect(onOnce).toHaveBeenCalledTimes(1);

    // Supports EventListenerObject ({ handleEvent })
    const listenerObj = {
      handleEvent: vi.fn(),
    };
    component.once('custom-event', listenerObj);
    component.node.dispatchEvent(new CustomEvent('custom-event'));
    component.node.dispatchEvent(new CustomEvent('custom-event'));
    expect(listenerObj.handleEvent).toHaveBeenCalledTimes(1);
    expect(component.subscriptions).toHaveLength(0);

    // Removes pending once listener if destroy() runs before it fires
    const pendingOnce = vi.fn();
    component.once('click', pendingOnce);
    expect(component.subscriptions).toHaveLength(1);
    component.destroy();
    expect(component.subscriptions).toHaveLength(0);

    component.node.dispatchEvent(new MouseEvent('click'));
    expect(pendingOnce).not.toHaveBeenCalled();
  });

  it('listen() attaches to window/document, supports Unsubscribe, and auto-cleans on destroy()', () => {
    const component = new BaseComponent({ tag: 'div' });
    const onResize = vi.fn();
    const onKeydown = vi.fn();

    const unsubResize = component.listen(window, 'resize', onResize);
    const unsubKeydown = component.listen(document, 'keydown', onKeydown);

    expect(component.subscriptions).toEqual([unsubResize, unsubKeydown]);

    window.dispatchEvent(new Event('resize'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(onResize).toHaveBeenCalledTimes(1);
    expect(onKeydown).toHaveBeenCalledTimes(1);

    // Explicit unsubscribe on window only
    unsubResize();
    expect(component.subscriptions).toHaveLength(1);

    window.dispatchEvent(new Event('resize'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(onResize).toHaveBeenCalledTimes(1);
    expect(onKeydown).toHaveBeenCalledTimes(2);

    // destroy() cleans up remaining document listener
    component.destroy();
    expect(component.subscriptions).toHaveLength(0);

    window.dispatchEvent(new Event('resize'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(onResize).toHaveBeenCalledTimes(1);
    expect(onKeydown).toHaveBeenCalledTimes(2);
  });
});
