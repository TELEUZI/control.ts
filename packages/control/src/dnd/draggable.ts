import type { AnyBaseComponent } from '../base-component';
import { BaseComponent } from '../base-component';
import type { Props } from '../control';
import type { DropZoneTarget } from './drag-drop-manager';
import { DragDropManager } from './drag-drop-manager';

export interface DraggableOptions {
  handle?: string; // CSS selector for drag handle
  dragClass?: string; // Class applied during drag
  ghostClass?: string; // Class for drag preview
  onDragStart?: (component: AnyBaseComponent) => void;
  onDragEnd?: (component: AnyBaseComponent, success: boolean) => void;
  disabled?: boolean;
}

export interface DraggableController {
  readonly component: AnyBaseComponent;
  setDraggable(enabled: boolean): void;
  isDraggableEnabled(): boolean;
  refreshDragListeners(): void;
  detach(): void;
}

const draggableControllers = new WeakMap<AnyBaseComponent, DraggableController>();

function isEditableTarget(target: Element): boolean {
  return (
    (target instanceof HTMLElement && target.isContentEditable) ||
    target.closest('[contenteditable]:not([contenteditable="false"])') !== null
  );
}

function isInteractivePointerTarget(target: Element): boolean {
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') {
    return true;
  }
  if (target.closest('button')) return true;
  return isEditableTarget(target);
}

function isKeyboardIgnoredTarget(target: Element, root: HTMLElement, handleSelector?: string): boolean {
  if (target.closest('input, select, textarea') || isEditableTarget(target)) {
    return true;
  }
  if (target !== root) {
    const buttonOrLink = target.closest('button, a');
    if (buttonOrLink && buttonOrLink !== root) {
      const handle = handleSelector ? target.closest(handleSelector) : null;
      if (!handle || !root.contains(handle)) {
        return true;
      }
    }
  }
  return false;
}

function restoreFocusIfNeeded(focused: Element | null, component: AnyBaseComponent): void {
  const { ownerDocument } = component.node;
  if (focused instanceof HTMLElement && focused !== ownerDocument.activeElement && component.node.contains(focused)) {
    focused.focus({ preventScroll: true });
  }
}

export function attachDraggable(component: AnyBaseComponent, options: DraggableOptions = {}): DraggableController {
  draggableControllers.get(component)?.detach();

  const dragOptions: DraggableOptions = { ...options };
  let isDragging = false;
  let isKeyboardDragging = false;
  let detached = false;
  let dragGhost: HTMLElement | null = null;
  let handleElement: HTMLElement | null = null;
  let grabOffsetX = 0;
  let grabOffsetY = 0;
  let keyboardZone: DropZoneTarget | null = null;
  let keyboardIndex = 0;
  let lastKeyboardTrigger: KeyboardEvent | null = null;

  const applyCursor = (cursor: string): void => {
    if (dragOptions.handle) {
      const handle = component.node.querySelector(dragOptions.handle);
      if (handle instanceof HTMLElement) {
        handleElement = handle;
        handleElement.style.cursor = cursor;
      }
    } else {
      component.node.style.cursor = cursor;
    }
  };

  const validatePointerTarget = (target: Element): boolean => {
    if (isInteractivePointerTarget(target)) return false;

    if (dragOptions.handle) {
      const handle = target.closest(dragOptions.handle);
      if (!(handle instanceof HTMLElement) || !component.node.contains(handle)) {
        return false;
      }
      handleElement = handle;
      handleElement.style.cursor = 'grab';
    }

    return true;
  };

  const clearDragPresentation = (): void => {
    if (!isDragging) return;
    isDragging = false;
    isKeyboardDragging = false;
    keyboardZone = null;
    keyboardIndex = 0;
    lastKeyboardTrigger = null;

    if (handleElement) {
      handleElement.style.cursor = dragOptions.disabled ? '' : 'grab';
    } else if (!dragOptions.handle) {
      component.node.style.cursor = dragOptions.disabled ? '' : 'grab';
    }

    dragGhost?.remove();
    dragGhost = null;

    if (dragOptions.dragClass) {
      component.node.classList.remove(dragOptions.dragClass);
    }

    component.node.removeAttribute('aria-grabbed');

    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
    document.removeEventListener('touchmove', onTouchMove);
    document.removeEventListener('touchend', onTouchEnd);
    document.removeEventListener('touchcancel', onTouchCancel);
    document.removeEventListener('keydown', onDocumentKeyDown);
  };

  const cancelActiveDrag = (): void => {
    clearDragPresentation();
    DragDropManager.getInstance().cancelDrag(component);
    dragOptions.onDragEnd?.(component, false);
  };

  const updatePointerDrag = (clientX: number, clientY: number): void => {
    if (dragGhost) {
      dragGhost.style.left = `${clientX - grabOffsetX}px`;
      dragGhost.style.top = `${clientY - grabOffsetY}px`;
    }

    const manager = DragDropManager.getInstance();
    if (manager.getCurrentDrag()?.draggable === component) {
      manager.updateDrag(clientX, clientY);
    }
  };

  const finishPointerDrag = (clientX: number, clientY: number): void => {
    clearDragPresentation();
    const manager = DragDropManager.getInstance();
    const success =
      manager.getCurrentDrag()?.draggable === component && manager.endDrag({ mouseX: clientX, mouseY: clientY });
    dragOptions.onDragEnd?.(component, success);
  };

  const handleKeyboardArrow = (
    key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight',
    manager: DragDropManager,
  ): void => {
    if (!keyboardZone) {
      const compatibleZones = manager.getDropZones().filter((z) => z.canAccept(component));
      const fallbackZone = compatibleZones[0];
      if (!fallbackZone) return;
      keyboardZone = fallbackZone;
      keyboardIndex = 0;
      manager.previewDropAt(keyboardZone, keyboardIndex);
      return;
    }

    const vertical = keyboardZone.getOrientation() === 'vertical';
    const isSameAxisPrev = vertical ? key === 'ArrowUp' : key === 'ArrowLeft';
    const isSameAxisNext = vertical ? key === 'ArrowDown' : key === 'ArrowRight';

    if (isSameAxisPrev || isSameAxisNext) {
      const otherChildrenCount = keyboardZone.children.filter((child) => child !== component).length;
      const delta = isSameAxisPrev ? -1 : 1;
      keyboardIndex = Math.max(0, Math.min(otherChildrenCount, keyboardIndex + delta));
      manager.previewDropAt(keyboardZone, keyboardIndex);
      return;
    }

    const isCrossAxisPrev = vertical ? key === 'ArrowLeft' : key === 'ArrowUp';
    const delta = isCrossAxisPrev ? -1 : 1;
    const compatibleZones = manager.getDropZones().filter((z) => z.canAccept(component));
    if (compatibleZones.length === 0) return;

    const currentZoneIndex = compatibleZones.indexOf(keyboardZone);
    const nextZoneIndex =
      currentZoneIndex === -1 ? 0 : Math.max(0, Math.min(compatibleZones.length - 1, currentZoneIndex + delta));
    const nextZone = compatibleZones[nextZoneIndex];
    if (!nextZone) return;

    const otherChildrenCount = nextZone.children.filter((child) => child !== component).length;
    keyboardZone = nextZone;
    keyboardIndex = Math.max(0, Math.min(otherChildrenCount, keyboardIndex));
    manager.previewDropAt(keyboardZone, keyboardIndex);
  };

  const onDocumentKeyDown = (e: KeyboardEvent): void => {
    if (!isDragging) return;
    if (e === lastKeyboardTrigger) {
      lastKeyboardTrigger = null;
      return;
    }
    lastKeyboardTrigger = null;

    if (e.key === 'Escape') {
      e.preventDefault();
      cancelActiveDrag();
      return;
    }

    if (!isKeyboardDragging) return;

    const manager = DragDropManager.getInstance();

    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      const zone = keyboardZone;
      const targetIndex = keyboardIndex;
      const focused = component.node.ownerDocument.activeElement;
      clearDragPresentation();
      const success = zone ? manager.commitDropAt(zone, targetIndex) : false;
      restoreFocusIfNeeded(focused, component);
      dragOptions.onDragEnd?.(component, success);
      return;
    }

    if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      handleKeyboardArrow(e.key, manager);
    }
  };

  const onMouseMove = (e: MouseEvent): void => {
    if (!isDragging || isKeyboardDragging) return;
    e.preventDefault();
    updatePointerDrag(e.clientX, e.clientY);
  };

  const onMouseUp = (e: MouseEvent): void => {
    if (!isDragging || isKeyboardDragging) return;
    e.preventDefault();
    finishPointerDrag(e.clientX, e.clientY);
  };

  const onTouchMove = (e: TouchEvent): void => {
    if (!isDragging || isKeyboardDragging) return;
    const touch = e.touches[0];
    if (!touch) return;
    e.preventDefault();
    updatePointerDrag(touch.clientX, touch.clientY);
  };

  const onTouchEnd = (e: TouchEvent): void => {
    if (!isDragging || isKeyboardDragging) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    e.preventDefault();
    finishPointerDrag(touch.clientX, touch.clientY);
  };

  const onTouchCancel = (): void => {
    if (!isDragging || isKeyboardDragging) return;
    cancelActiveDrag();
  };

  const startPointerDrag = (clientX: number, clientY: number, mode: 'mouse' | 'touch'): void => {
    if (dragOptions.disabled || isDragging || detached) return;

    isDragging = true;
    isKeyboardDragging = false;

    if (handleElement) {
      handleElement.style.cursor = 'grabbing';
    } else if (!dragOptions.handle) {
      component.node.style.cursor = 'grabbing';
    }

    const rect = component.node.getBoundingClientRect();
    grabOffsetX = clientX - rect.left;
    grabOffsetY = clientY - rect.top;

    dragGhost = component.node.cloneNode(true) as HTMLElement;
    dragGhost.classList.add(dragOptions.ghostClass || 'dragging-ghost');
    dragGhost.removeAttribute('id');
    dragGhost.querySelectorAll('[id]').forEach((el) => {
      el.removeAttribute('id');
    });
    dragGhost.style.position = 'fixed';
    dragGhost.style.pointerEvents = 'none';
    dragGhost.style.left = `${clientX - grabOffsetX}px`;
    dragGhost.style.top = `${clientY - grabOffsetY}px`;
    document.body.appendChild(dragGhost);

    if (dragOptions.dragClass) {
      component.node.classList.add(dragOptions.dragClass);
    }
    component.node.setAttribute('aria-grabbed', 'true');

    const manager = DragDropManager.getInstance();
    try {
      dragOptions.onDragStart?.(component);
      if (!isDragging) return;

      if (component.parent) {
        manager.startDrag(
          {
            draggable: component,
            dropZone: null,
            originalParent: component.parent,
            mouseX: clientX,
            mouseY: clientY,
          },
          () => clearDragPresentation(),
        );
      }

      if (!isDragging) return;
      if (mode === 'mouse') {
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
      } else {
        document.addEventListener('touchmove', onTouchMove, { passive: false });
        document.addEventListener('touchend', onTouchEnd);
        document.addEventListener('touchcancel', onTouchCancel);
      }
      document.addEventListener('keydown', onDocumentKeyDown);
    } catch (error) {
      clearDragPresentation();
      manager.cancelDrag(component);
      throw error;
    }
  };

  const startKeyboardDrag = (triggerEvent: KeyboardEvent): void => {
    if (dragOptions.disabled || isDragging || detached || !component.parent) return;

    isDragging = true;
    isKeyboardDragging = true;

    if (dragOptions.dragClass) {
      component.node.classList.add(dragOptions.dragClass);
    }
    component.node.setAttribute('aria-grabbed', 'true');

    const manager = DragDropManager.getInstance();
    try {
      dragOptions.onDragStart?.(component);
      if (!isDragging || !component.parent) return;

      const rect = component.node.getBoundingClientRect();
      manager.startDrag(
        {
          draggable: component,
          dropZone: null,
          originalParent: component.parent,
          mouseX: rect.left,
          mouseY: rect.top,
        },
        () => clearDragPresentation(),
      );

      if (!isDragging) return;

      keyboardZone = manager.findDropZoneForComponent(component.parent);
      if (keyboardZone) {
        const currentIndex = keyboardZone.children.indexOf(component);
        keyboardIndex = currentIndex >= 0 ? currentIndex : 0;
        manager.previewDropAt(keyboardZone, keyboardIndex);
      } else {
        keyboardIndex = 0;
      }

      if (!isDragging) return;
      lastKeyboardTrigger = triggerEvent;
      document.addEventListener('keydown', onDocumentKeyDown);
    } catch (error) {
      clearDragPresentation();
      manager.cancelDrag(component);
      throw error;
    }
  };

  const onMouseDownDelegate = (e: MouseEvent): void => {
    if (dragOptions.disabled || isDragging || detached) return;
    if (e.button !== 0) return;
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (!validatePointerTarget(target)) return;

    e.preventDefault();
    e.stopPropagation();
    startPointerDrag(e.clientX, e.clientY, 'mouse');
  };

  const onTouchStart = (e: TouchEvent): void => {
    if (dragOptions.disabled || isDragging || detached) return;
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    if (!touch) return;
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (!validatePointerTarget(target)) return;

    e.preventDefault();
    e.stopPropagation();
    startPointerDrag(touch.clientX, touch.clientY, 'touch');
  };

  const onNodeKeyDown = (e: KeyboardEvent): void => {
    if (dragOptions.disabled || isDragging || detached) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key !== ' ' && e.key !== 'Enter') return;

    const target = e.target;
    if (!(target instanceof Element)) return;
    if (isKeyboardIgnoredTarget(target, component.node, dragOptions.handle)) return;
    if (!component.parent) return;

    e.preventDefault();
    e.stopPropagation();
    startKeyboardDrag(e);
  };

  const detach = (): void => {
    if (detached) return;
    detached = true;

    if (draggableControllers.get(component) === controller) {
      draggableControllers.delete(component);
    }

    const subIndex = component.subscriptions.indexOf(detach);
    if (subIndex !== -1) {
      component.subscriptions.splice(subIndex, 1);
    }

    component.node.removeEventListener('mousedown', onMouseDownDelegate);
    component.node.removeEventListener('touchstart', onTouchStart);
    component.node.removeEventListener('keydown', onNodeKeyDown);

    clearDragPresentation();

    if (handleElement) {
      handleElement.style.cursor = '';
      handleElement = null;
    } else if (!dragOptions.handle) {
      component.node.style.cursor = '';
    }

    DragDropManager.getInstance().cancelDrag(component);
  };

  const controller: DraggableController = {
    component,
    setDraggable(enabled: boolean): void {
      dragOptions.disabled = !enabled;
      applyCursor(enabled ? 'grab' : '');
    },
    isDraggableEnabled(): boolean {
      return !dragOptions.disabled;
    },
    refreshDragListeners(): void {
      if (dragOptions.handle) {
        applyCursor(dragOptions.disabled ? '' : 'grab');
      }
    },
    detach,
  };

  draggableControllers.set(component, controller);
  component.subscribe(detach);

  component.node.addEventListener('mousedown', onMouseDownDelegate);
  component.node.addEventListener('touchstart', onTouchStart, { passive: false });
  component.node.addEventListener('keydown', onNodeKeyDown);

  if (!dragOptions.handle && !dragOptions.disabled) {
    component.node.style.cursor = 'grab';
  }

  return controller;
}

export class DraggableComponent<T extends HTMLElement = HTMLElement> extends BaseComponent<T> {
  private controller: DraggableController;

  constructor(props: Props<T>, options: DraggableOptions, ...children: AnyBaseComponent[]) {
    super(props, ...children);
    this.controller = attachDraggable(this, options);
  }

  /**
   * Refresh drag listeners (useful when handle styling needs to be updated)
   */
  public refreshDragListeners(): void {
    this.controller.refreshDragListeners();
  }

  public setDraggable(enabled: boolean): void {
    this.controller.setDraggable(enabled);
  }

  public isDraggableEnabled(): boolean {
    return this.controller.isDraggableEnabled();
  }

  public override destroy(): void {
    try {
      this.controller.detach();
    } finally {
      super.destroy();
    }
  }
}
