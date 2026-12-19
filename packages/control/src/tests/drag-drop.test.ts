import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BaseComponent } from '../base-component';
import {
  attachDraggable,
  attachDropZone,
  DragDropManager,
  DraggableComponent,
  DropZoneComponent,
  makeDraggable,
  makeDropZone,
} from '../dnd/index';

const hitTest = vi.fn<(x: number, y: number) => Element | null>();
const originalHitTest = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');

beforeEach(() => {
  hitTest.mockReset().mockReturnValue(null);
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: hitTest });
});

afterEach(() => {
  document.dispatchEvent(new MouseEvent('mouseup'));
  DragDropManager.reset();
  document.body.replaceChildren();
  if (originalHitTest) {
    Object.defineProperty(document, 'elementFromPoint', originalHitTest);
  } else {
    Reflect.deleteProperty(document, 'elementFromPoint');
  }
});

function mouse(target: EventTarget, type: string, x: number, y: number): void {
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
}

function keydown(target: EventTarget, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

function touch(
  target: EventTarget,
  type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
  x: number,
  y: number,
): void {
  const point = { clientX: x, clientY: y } as Touch;
  const event = new TouchEvent(type, {
    bubbles: true,
    cancelable: true,
    touches: type === 'touchend' || type === 'touchcancel' ? [] : [point],
    changedTouches: [point],
  });
  target.dispatchEvent(event);
}

describe('drop position', () => {
  it.each([
    { orientation: 'vertical', start: 0, pointer: 50, position: 2, order: ['B', 'C', 'A'] },
    { orientation: 'vertical', start: 2, pointer: 4, position: 0, order: ['C', 'A', 'B'] },
    { orientation: 'horizontal', start: 0, pointer: 32, position: 1, order: ['B', 'A', 'C'] },
  ] as const)('uses the same position for the $orientation indicator and drop at $pointer', (scenario) => {
    const onDrop = vi.fn();
    const onDragEnd = vi.fn();
    const items = ['A', 'B', 'C'].map((id, index) => {
      const item = new DraggableComponent({ id }, { onDragEnd });
      const offset = index * 20;
      vi.spyOn(item.node, 'getBoundingClientRect').mockReturnValue(new DOMRect(offset, offset, 10, 10));
      return item;
    });
    const dragged = items[scenario.start];
    if (!dragged) throw new Error('Missing draggable fixture');
    const zone = new DropZoneComponent({}, { onDrop, orientation: scenario.orientation }, ...items);
    document.body.append(zone.node);
    hitTest.mockReturnValue(zone.node);

    mouse(dragged.node, 'mousedown', 0, 0);
    const x = scenario.orientation === 'horizontal' ? scenario.pointer : 0;
    const y = scenario.orientation === 'vertical' ? scenario.pointer : 0;
    mouse(document, 'mousemove', x, y);
    const indicator = zone.node.querySelector('.drop-indicator');
    const previewOrder = [...zone.node.children]
      .filter((node) => node !== dragged.node)
      .map((node) => (node === indicator ? dragged.node.id : node.id));
    mouse(document, 'mouseup', x, y);

    expect(indicator).not.toBeNull();
    expect(previewOrder).toEqual(scenario.order);
    expect([...zone.node.children].map((node) => node.id)).toEqual(scenario.order);
    expect(zone.children.map((child) => child.node.id)).toEqual(scenario.order);
    expect(onDrop).toHaveBeenCalledExactlyOnceWith(dragged, zone, scenario.position);
    expect(onDragEnd).toHaveBeenCalledExactlyOnceWith(dragged, true);
    expect(zone.node.querySelector('.drop-indicator')).toBeNull();
  });

  it('inserts into another zone at the indicated position', () => {
    const onDrop = vi.fn();
    const onClick = vi.fn();
    const button = new BaseComponent({ tag: 'button', onclick: onClick });
    const dragged = new DraggableComponent({ id: 'moved' }, {}, button);
    const source = new DropZoneComponent({}, {}, dragged);
    const before = new BaseComponent({ id: 'before' });
    const after = new BaseComponent({ id: 'after' });
    vi.spyOn(before.node, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 10, 10));
    vi.spyOn(after.node, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 20, 10, 10));
    const target = new DropZoneComponent({}, { onDrop }, before, after);
    document.body.append(source.node, target.node);
    button.node.focus();
    hitTest.mockReturnValue(target.node);

    mouse(dragged.node, 'mousedown', 0, 0);
    mouse(document, 'mousemove', 0, 15);
    const indicator = target.node.querySelector('.drop-indicator');
    const reference = indicator?.nextElementSibling;
    mouse(document, 'mouseup', 0, 15);

    expect(reference).toBe(after.node);
    expect(source.children).toEqual([]);
    expect(target.children).toEqual([before, dragged, after]);
    expect(onDrop).toHaveBeenCalledExactlyOnceWith(dragged, target, 1);
    expect(document.activeElement).toBe(button.node);
    button.node.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('drop result', () => {
  it.each([
    { release: 'outside', success: false },
    { release: 'rejected', success: false },
    { release: 'accepted without a move event', success: true },
  ])('reports success=$success when released $release', ({ release, success }) => {
    const onDragEnd = vi.fn();
    const onDrop = vi.fn();
    const accepts = vi.fn().mockReturnValue(true);
    const dragged = new DraggableComponent({}, { onDragEnd });
    const source = new DropZoneComponent({}, {}, dragged);
    const target = new DropZoneComponent({}, { accepts, onDrop });
    document.body.append(source.node, target.node);
    hitTest.mockReturnValue(target.node);

    mouse(dragged.node, 'mousedown', 0, 0);
    if (!success) mouse(document, 'mousemove', 1, 1);
    if (release === 'outside') hitTest.mockReturnValue(null);
    if (release === 'rejected') accepts.mockReturnValue(false);
    mouse(document, 'mouseup', 2, 2);

    expect(onDragEnd).toHaveBeenCalledExactlyOnceWith(dragged, success);
    expect(onDrop).toHaveBeenCalledTimes(success ? 1 : 0);
    expect(dragged.parent).toBe(success ? target : source);
    expect(target.node.querySelector('.drop-indicator')).toBeNull();
    expect(target.node.classList.contains('drop-zone-active')).toBe(false);
    expect(dragged.node.classList.contains('drag-source')).toBe(false);
    expect(document.querySelector('.dragging-ghost')).toBeNull();
    expect(DragDropManager.getInstance().getCurrentDrag()).toBeNull();
  });

  it('uses the mouseup position even when the pointer stayed in the same zone', () => {
    const onDrop = vi.fn();
    const dragged = new DraggableComponent({ id: 'moved' }, {});
    const source = new DropZoneComponent({}, {}, dragged);
    const existing = new BaseComponent({ id: 'existing' });
    vi.spyOn(existing.node, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 10, 10, 10));
    const target = new DropZoneComponent({}, { onDrop }, existing);
    document.body.append(source.node, target.node);
    hitTest.mockReturnValue(target.node);

    mouse(dragged.node, 'mousedown', 0, 0);
    mouse(document, 'mousemove', 0, 5);
    mouse(document, 'mouseup', 0, 25);

    expect(target.children).toEqual([existing, dragged]);
    expect(onDrop).toHaveBeenCalledExactlyOnceWith(dragged, target, 1);
  });

  it('accepts a drop in the current position without detaching the focused node', () => {
    const onDrop = vi.fn();
    const onDragEnd = vi.fn();
    const dragged = new DraggableComponent({ tabIndex: 0 }, { onDragEnd });
    const zone = new DropZoneComponent({}, { onDrop }, dragged);
    document.body.append(zone.node);
    dragged.node.focus();
    hitTest.mockReturnValue(dragged.node);

    mouse(dragged.node, 'mousedown', 0, 0);
    mouse(document, 'mouseup', 0, 0);

    expect(document.activeElement).toBe(dragged.node);
    expect(onDrop).toHaveBeenCalledExactlyOnceWith(dragged, zone, 0);
    expect(onDragEnd).toHaveBeenCalledExactlyOnceWith(dragged, true);
  });

  it('cancels the session if the dragged component is destroyed', () => {
    const onDrop = vi.fn();
    const onDragEnd = vi.fn();
    const dragged = new DraggableComponent({}, { onDragEnd });
    const source = new DropZoneComponent({}, {}, dragged);
    const target = new DropZoneComponent({}, { onDrop });
    document.body.append(source.node, target.node);
    hitTest.mockReturnValue(target.node);

    mouse(dragged.node, 'mousedown', 0, 0);
    mouse(document, 'mousemove', 1, 1);
    expect(target.node.querySelector('.drop-indicator')).not.toBeNull();
    dragged.destroy();
    mouse(document, 'mouseup', 1, 1);

    expect(onDrop).not.toHaveBeenCalled();
    expect(onDragEnd).not.toHaveBeenCalled();
    expect(DragDropManager.getInstance().getCurrentDrag()).toBeNull();
    expect(target.node.querySelector('.drop-indicator')).toBeNull();
    expect(target.node.classList.contains('drop-zone-active')).toBe(false);
    expect(dragged.node.classList.contains('drag-source')).toBe(false);
    expect(document.querySelector('.dragging-ghost')).toBeNull();
  });

  it('cancels the ghost and active zone without waiting for mouseup', () => {
    const onDrop = vi.fn();
    const dragged = new DraggableComponent({}, {});
    const source = new DropZoneComponent({}, {}, dragged);
    const target = new DropZoneComponent({}, { onDrop });
    document.body.append(source.node, target.node);
    hitTest.mockReturnValue(target.node);

    mouse(dragged.node, 'mousedown', 0, 0);
    mouse(document, 'mousemove', 1, 1);
    DragDropManager.getInstance().cancelDrag(dragged);

    expect(document.querySelector('.dragging-ghost')).toBeNull();
    expect(target.node.querySelector('.drop-indicator')).toBeNull();
    mouse(document, 'mouseup', 1, 1);
    expect(dragged.parent).toBe(source);
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('cleans up a failed drag start and lets the same component start again', () => {
    const error = new Error('start failed');
    const onDragStart = vi.fn().mockImplementationOnce(() => {
      throw error;
    });
    const dragged = new DraggableComponent({}, { onDragStart, dragClass: 'custom-drag' });
    const source = new DropZoneComponent({}, {}, dragged);
    const target = new DropZoneComponent({}, {});
    document.body.append(source.node, target.node);
    hitTest.mockReturnValue(target.node);
    const errors: unknown[] = [];
    const capture = (event: ErrorEvent) => {
      errors.push(event.error);
      event.preventDefault();
    };

    window.addEventListener('error', capture);
    try {
      mouse(dragged.node, 'mousedown', 0, 0);
    } finally {
      window.removeEventListener('error', capture);
    }

    expect(errors).toEqual([error]);
    expect(document.querySelector('.dragging-ghost')).toBeNull();
    expect(dragged.node.classList.contains('custom-drag')).toBe(false);
    expect(DragDropManager.getInstance().getCurrentDrag()).toBeNull();

    mouse(dragged.node, 'mousedown', 0, 0);
    mouse(document, 'mouseup', 1, 1);
    expect(onDragStart).toHaveBeenCalledTimes(2);
    expect(dragged.parent).toBe(target);
  });

  it('does not drop into a zone that was destroyed during the drag', () => {
    const onDrop = vi.fn();
    const onDragLeave = vi.fn();
    const onDragEnd = vi.fn();
    const dragged = new DraggableComponent({}, { onDragEnd });
    const source = new DropZoneComponent({}, {}, dragged);
    const target = new DropZoneComponent({}, { onDrop, onDragLeave });
    document.body.append(source.node, target.node);
    hitTest.mockReturnValue(target.node);

    mouse(dragged.node, 'mousedown', 0, 0);
    mouse(document, 'mousemove', 1, 1);
    target.destroy();
    mouse(document, 'mouseup', 1, 1);

    expect(dragged.parent).toBe(source);
    expect(onDrop).not.toHaveBeenCalled();
    expect(onDragLeave).toHaveBeenCalledTimes(1);
    expect(onDragEnd).toHaveBeenCalledExactlyOnceWith(dragged, false);
    expect(target.node.querySelector('.drop-indicator')).toBeNull();
    expect(target.node.classList.contains('drop-zone-active')).toBe(false);
  });

  it('preserves a drag started by the previous zone’s leave callback', () => {
    const manager = DragDropManager.getInstance();
    const first = new DraggableComponent({}, {});
    const second = new DraggableComponent({}, {});
    const fromLeave = new DraggableComponent({}, {});
    const originalParent = new BaseComponent({}, first, second, fromLeave);
    const start = (draggable: DraggableComponent, stop: () => void) =>
      manager.startDrag({ draggable, originalParent, dropZone: null, mouseX: 0, mouseY: 0 }, stop);
    const stopFirst = vi.fn();
    const stopSecond = vi.fn();
    const stopFromLeave = vi.fn();
    const zone = new DropZoneComponent({}, { onDragLeave: () => start(fromLeave, stopFromLeave) });
    document.body.append(originalParent.node, zone.node);
    hitTest.mockReturnValue(zone.node);

    start(first, stopFirst);
    manager.updateDrag(0, 0);
    start(second, stopSecond);

    expect(manager.getCurrentDrag()?.draggable).toBe(fromLeave);
    expect(stopFirst).toHaveBeenCalledTimes(1);
    expect(stopSecond).toHaveBeenCalledTimes(1);
    expect(second.node.classList.contains('drag-source')).toBe(false);
    manager.cancelDrag(fromLeave);
    expect(stopFromLeave).toHaveBeenCalledTimes(1);
    expect(fromLeave.node.classList.contains('drag-source')).toBe(false);
  });
});

describe('attachable DnD without replacing nodes', () => {
  it('makeDraggable and makeDropZone preserve identity, node, text, subclass methods, handlers, and focus', () => {
    class CardComponent extends BaseComponent {
      public readonly cardId: string;

      constructor(cardId: string, label: string, onClick: () => void) {
        super({ tag: 'div', txt: label, tabIndex: 0, onclick: onClick });
        this.cardId = cardId;
      }

      public getLabel(): string {
        return `card:${this.cardId}:${this.node.textContent ?? ''}`;
      }
    }

    const onClick = vi.fn();
    const onDrop = vi.fn();
    const rawCard = new CardComponent('c1', 'Task 1', onClick);
    const rawCardNode = rawCard.node;
    const rawZone = new BaseComponent({ tag: 'section', id: 'col-1' });
    const rawZoneNode = rawZone.node;
    const rawTarget = new BaseComponent({ tag: 'section', id: 'col-2' });
    rawZone.append(rawCard);

    const card = makeDraggable(rawCard, { dragClass: 'is-dragging' });
    const source = makeDropZone(rawZone, {});
    const target = makeDropZone(rawTarget, { onDrop });

    expect(card).toBe(rawCard);
    expect(card.node).toBe(rawCardNode);
    expect(card.node.textContent).toBe('Task 1');
    expect(card.getLabel()).toBe('card:c1:Task 1');
    expect(source).toBe(rawZone);
    expect(source.node).toBe(rawZoneNode);
    expect(source.children).toEqual([card]);
    expect(card.parent).toBe(source);

    document.body.append(source.node, target.node);
    card.node.focus();
    hitTest.mockReturnValue(target.node);

    mouse(card.node, 'mousedown', 0, 0);
    mouse(document, 'mousemove', 5, 5);
    mouse(document, 'mouseup', 5, 5);

    expect(card.parent).toBe(target);
    expect(target.children).toEqual([card]);
    expect(onDrop).toHaveBeenCalledExactlyOnceWith(card, target, 0);
    expect(document.activeElement).toBe(card.node);
    card.node.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('detach() cleans up listeners and unregisters drop zone without destroying, and re-attaching is idempotent', () => {
    const onFirstStart = vi.fn();
    const onSecondStart = vi.fn();
    const onFirstDrop = vi.fn();
    const onSecondDrop = vi.fn();
    const item = new BaseComponent({ tag: 'div', txt: 'Item' });
    const zone = new BaseComponent({ tag: 'div' });
    zone.append(item);
    document.body.append(zone.node);

    const firstDrag = attachDraggable(item, { onDragStart: onFirstStart });
    const secondDrag = attachDraggable(item, { onDragStart: onSecondStart });
    const firstZone = attachDropZone(zone, { onDrop: onFirstDrop });
    const secondZone = attachDropZone(zone, { onDrop: onSecondDrop });

    expect(DragDropManager.getInstance().getDropZones()).toEqual([secondZone]);

    mouse(item.node, 'mousedown', 0, 0);
    expect(onFirstStart).not.toHaveBeenCalled();
    expect(onSecondStart).toHaveBeenCalledTimes(1);
    mouse(document, 'mouseup', 0, 0);

    firstDrag.detach();
    firstZone.detach();
    expect(DragDropManager.getInstance().getDropZones()).toEqual([secondZone]);

    secondDrag.detach();
    secondZone.detach();
    expect(DragDropManager.getInstance().getDropZones()).toEqual([]);
    expect(item.node.style.cursor).toBe('');
    expect(item.node.isConnected).toBe(true);
    expect(zone.node.isConnected).toBe(true);

    onSecondStart.mockClear();
    mouse(item.node, 'mousedown', 0, 0);
    expect(onSecondStart).not.toHaveBeenCalled();
    expect(onFirstDrop).not.toHaveBeenCalled();
    expect(onSecondDrop).not.toHaveBeenCalled();
  });

  it('cancels mouse drag on Escape without calling onDrop or changing order', () => {
    const onDrop = vi.fn();
    const onDragEnd = vi.fn();
    const a = makeDraggable(new BaseComponent({ id: 'A' }), { onDragEnd, dragClass: 'dragging' });
    const b = makeDraggable(new BaseComponent({ id: 'B' }), { onDragEnd });
    vi.spyOn(a.node, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 10, 10));
    vi.spyOn(b.node, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 20, 10, 10));
    const zone = makeDropZone(new BaseComponent({}, a, b), { onDrop });
    document.body.append(zone.node);
    hitTest.mockReturnValue(zone.node);

    mouse(a.node, 'mousedown', 0, 0);
    mouse(document, 'mousemove', 0, 30);
    expect(zone.node.querySelector('.drop-indicator')).not.toBeNull();
    expect(document.querySelector('.dragging-ghost')).not.toBeNull();

    keydown(document, 'Escape');

    expect(onDrop).not.toHaveBeenCalled();
    expect(onDragEnd).toHaveBeenCalledExactlyOnceWith(a, false);
    expect(zone.children).toEqual([a, b]);
    expect(a.node.classList.contains('dragging')).toBe(false);
    expect(a.node.classList.contains('drag-source')).toBe(false);
    expect(zone.node.querySelector('.drop-indicator')).toBeNull();
    expect(document.querySelector('.dragging-ghost')).toBeNull();
    expect(DragDropManager.getInstance().getCurrentDrag()).toBeNull();
  });

  it('supports touch drag (touchstart, touchmove, touchend) and cancels on touchcancel', () => {
    const onDrop = vi.fn();
    const onDragEnd = vi.fn();
    const a = makeDraggable(new BaseComponent({ id: 'A' }), { onDragEnd, dragClass: 'dragging' });
    const b = makeDraggable(new BaseComponent({ id: 'B' }), { onDragEnd });
    vi.spyOn(a.node, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 10, 10));
    vi.spyOn(b.node, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 20, 10, 10));
    const zone = makeDropZone(new BaseComponent({}, a, b), { onDrop });
    document.body.append(zone.node);
    hitTest.mockReturnValue(zone.node);

    touch(a.node, 'touchstart', 0, 0);
    touch(document, 'touchmove', 0, 30);
    expect(zone.node.querySelector('.drop-indicator')).not.toBeNull();
    touch(document, 'touchend', 0, 30);

    expect(zone.children).toEqual([b, a]);
    expect(onDrop).toHaveBeenCalledExactlyOnceWith(a, zone, 1);
    expect(onDragEnd).toHaveBeenCalledExactlyOnceWith(a, true);

    onDrop.mockClear();
    onDragEnd.mockClear();

    touch(b.node, 'touchstart', 0, 0);
    touch(document, 'touchmove', 0, 30);
    touch(document, 'touchcancel', 0, 30);

    expect(zone.children).toEqual([b, a]);
    expect(onDrop).not.toHaveBeenCalled();
    expect(onDragEnd).toHaveBeenCalledExactlyOnceWith(b, false);
    expect(zone.node.querySelector('.drop-indicator')).toBeNull();
    expect(document.querySelector('.dragging-ghost')).toBeNull();
    expect(DragDropManager.getInstance().getCurrentDrag()).toBeNull();
  });

  it('reorders and transfers across columns with keyboard DnD matching mouse indices and preserving focus', () => {
    const onDropCol1 = vi.fn();
    const onDropCol2 = vi.fn();
    const onDragEnd = vi.fn();
    const a = makeDraggable(new BaseComponent({ id: 'A', tabIndex: 0 }), { onDragEnd, dragClass: 'dragging' });
    const b = makeDraggable(new BaseComponent({ id: 'B', tabIndex: 0 }), { onDragEnd });
    const c = makeDraggable(new BaseComponent({ id: 'C', tabIndex: 0 }), { onDragEnd });
    const d = makeDraggable(new BaseComponent({ id: 'D', tabIndex: 0 }), {});
    const col1 = makeDropZone(new BaseComponent({ id: 'col-1' }, a, b, c), {
      onDrop: onDropCol1,
      orientation: 'vertical',
    });
    const col2 = makeDropZone(new BaseComponent({ id: 'col-2' }, d), {
      onDrop: onDropCol2,
      orientation: 'vertical',
    });
    document.body.append(col1.node, col2.node);

    // Reorder A -> end of col1 (matching mouse scenario: ['B', 'C', 'A'], position 2)
    a.node.focus();
    keydown(a.node, ' ');
    expect(a.node.getAttribute('aria-grabbed')).toBe('true');
    keydown(document, 'ArrowDown');
    keydown(document, 'ArrowDown');
    keydown(document, ' ');

    expect(col1.children).toEqual([b, c, a]);
    expect(onDropCol1).toHaveBeenCalledExactlyOnceWith(a, col1, 2);
    expect(onDragEnd).toHaveBeenCalledExactlyOnceWith(a, true);
    expect(a.node.hasAttribute('aria-grabbed')).toBe(false);
    expect(document.activeElement).toBe(a.node);

    // Transfer B from col1 to col2 at index 1 using Enter -> ArrowRight -> ArrowDown -> Enter
    onDragEnd.mockClear();
    b.node.focus();
    keydown(b.node, 'Enter');
    keydown(document, 'ArrowRight');
    keydown(document, 'ArrowDown');
    keydown(document, 'Enter');

    expect(col1.children).toEqual([c, a]);
    expect(col2.children).toEqual([d, b]);
    expect(onDropCol2).toHaveBeenCalledExactlyOnceWith(b, col2, 1);
    expect(onDragEnd).toHaveBeenCalledExactlyOnceWith(b, true);
    expect(document.activeElement).toBe(b.node);

    // Cancel keyboard drag with Escape without moving node or calling onDrop
    onDropCol1.mockClear();
    onDropCol2.mockClear();
    onDragEnd.mockClear();
    c.node.focus();
    keydown(c.node, ' ');
    keydown(document, 'ArrowRight');
    keydown(document, 'Escape');

    expect(col1.children).toEqual([c, a]);
    expect(col2.children).toEqual([d, b]);
    expect(onDropCol1).not.toHaveBeenCalled();
    expect(onDropCol2).not.toHaveBeenCalled();
    expect(onDragEnd).toHaveBeenCalledExactlyOnceWith(c, false);
    expect(c.node.hasAttribute('aria-grabbed')).toBe(false);
    expect(col2.node.querySelector('.drop-indicator')).toBeNull();
    expect(col2.node.classList.contains('drop-zone-active')).toBe(false);
  });

  it('ignores keyboard drag start from inputs and unrelated inner buttons, but allows handle buttons', () => {
    const onDragStart = vi.fn();
    const zone = makeDropZone(new BaseComponent({}), {});
    const innerInput = new BaseComponent({ tag: 'input' });
    const deleteBtn = new BaseComponent({ tag: 'button', className: 'delete', txt: 'Delete' });
    const handleBtn = new BaseComponent({ tag: 'button', className: 'handle', txt: 'Move' });
    const card = makeDraggable(new BaseComponent({ tabIndex: 0 }), { handle: '.handle', onDragStart });
    card.append(innerInput);
    card.append(deleteBtn);
    card.append(handleBtn);
    zone.append(card);
    document.body.append(zone.node);

    keydown(innerInput.node, ' ');
    keydown(deleteBtn.node, 'Enter');
    expect(onDragStart).not.toHaveBeenCalled();

    keydown(handleBtn.node, ' ');
    expect(onDragStart).toHaveBeenCalledExactlyOnceWith(card);
    keydown(document, 'Escape');
  });

  it('cleans up session, ghost, and indicator when an attached draggable or drop zone is destroyed mid-drag', () => {
    const onDragEnd = vi.fn();
    const onDrop = vi.fn();
    const item = makeDraggable(new BaseComponent({ tag: 'div' }), { onDragEnd, dragClass: 'dragging' });
    const source = makeDropZone(new BaseComponent({ tag: 'div' }), {});
    const target = makeDropZone(new BaseComponent({ tag: 'div' }), { onDrop });
    source.append(item);
    document.body.append(source.node, target.node);
    hitTest.mockReturnValue(target.node);

    // Destroy attached draggable mid-drag
    mouse(item.node, 'mousedown', 0, 0);
    mouse(document, 'mousemove', 1, 1);
    expect(target.node.querySelector('.drop-indicator')).not.toBeNull();
    expect(document.querySelector('.dragging-ghost')).not.toBeNull();

    item.destroy();
    mouse(document, 'mouseup', 1, 1);

    expect(onDrop).not.toHaveBeenCalled();
    expect(onDragEnd).not.toHaveBeenCalled();
    expect(DragDropManager.getInstance().getCurrentDrag()).toBeNull();
    expect(target.node.querySelector('.drop-indicator')).toBeNull();
    expect(target.node.classList.contains('drop-zone-active')).toBe(false);
    expect(document.querySelector('.dragging-ghost')).toBeNull();

    // Destroy attached drop zone mid-drag
    const item2 = makeDraggable(new BaseComponent({ tag: 'div' }), { onDragEnd });
    source.append(item2);
    const ephemeralTarget = makeDropZone(new BaseComponent({ tag: 'div' }), { onDrop });
    document.body.append(ephemeralTarget.node);
    hitTest.mockReturnValue(ephemeralTarget.node);

    mouse(item2.node, 'mousedown', 0, 0);
    mouse(document, 'mousemove', 2, 2);
    ephemeralTarget.destroy();
    mouse(document, 'mouseup', 2, 2);

    expect(item2.parent).toBe(source);
    expect(onDrop).not.toHaveBeenCalled();
    expect(onDragEnd).toHaveBeenCalledExactlyOnceWith(item2, false);
    expect(ephemeralTarget.node.querySelector('.drop-indicator')).toBeNull();
    expect(ephemeralTarget.node.classList.contains('drop-zone-active')).toBe(false);
    expect(DragDropManager.getInstance().getCurrentDrag()).toBeNull();
  });
});
