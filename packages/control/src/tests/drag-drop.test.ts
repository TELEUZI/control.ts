import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BaseComponent } from '../base-component';
import { DragDropManager } from '../dnd/drag-drop-manager';
import { DraggableComponent } from '../dnd/draggable';
import { DropZoneComponent } from '../dnd/drop-zone';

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
