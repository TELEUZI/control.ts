import type { AnyBaseComponent } from '../base-component';
import { BaseComponent } from '../base-component';
import type { Props } from '../control';
import type { DropZoneTarget } from './drag-drop-manager';
import { DragDropManager } from './drag-drop-manager';

export interface DropZoneOptions {
  accepts?: (draggable: AnyBaseComponent) => boolean;
  onDrop?: (draggable: AnyBaseComponent, dropZone: AnyBaseComponent, index: number) => void;
  onDragOver?: (draggable: AnyBaseComponent) => void;
  onDragLeave?: () => void;
  dropIndicatorClass?: string;
  orientation?: 'vertical' | 'horizontal';
}

export interface DropZoneController extends DropZoneTarget {
  detach(): void;
}

const dropZoneControllers = new WeakMap<AnyBaseComponent, DropZoneController>();

function createDropZoneController(
  component: AnyBaseComponent,
  options: DropZoneOptions = {},
  targetForRegistration?: DropZoneTarget,
): DropZoneController {
  dropZoneControllers.get(component)?.detach();

  const dropOptions: DropZoneOptions = {
    orientation: 'vertical',
    ...options,
  };
  let dropIndicator: HTMLElement | null = null;
  let detached = false;

  const isDescendantOf = (candidate: AnyBaseComponent): boolean => {
    let current: AnyBaseComponent | null = component;
    while (current) {
      if (current === candidate) return true;
      current = current.parent;
    }
    return false;
  };

  const detach = (): void => {
    if (detached) return;
    detached = true;

    if (dropZoneControllers.get(component) === controller) {
      dropZoneControllers.delete(component);
    }

    const subIndex = component.subscriptions.indexOf(detach);
    if (subIndex !== -1) {
      component.subscriptions.splice(subIndex, 1);
    }

    try {
      DragDropManager.getInstance().unregisterDropZone(registrationTarget);
    } finally {
      dropIndicator?.remove();
      dropIndicator = null;
    }
  };

  const controller: DropZoneController = {
    get node() {
      return component.node;
    },
    get children() {
      return component.children;
    },
    get component() {
      return component;
    },
    canAccept(draggable: AnyBaseComponent): boolean {
      if (draggable === component) return false;
      if (isDescendantOf(draggable)) return false;
      if (dropOptions.accepts) {
        return dropOptions.accepts(draggable);
      }
      return true;
    },
    showDropIndicator(index: number): void {
      if (!dropIndicator) {
        dropIndicator = document.createElement('div');
        dropIndicator.className = dropOptions.dropIndicatorClass || 'drop-indicator';
        dropIndicator.classList.add(dropOptions.orientation || 'vertical');
      }

      if (index < component.children.length) {
        const referenceChild = component.children[index];
        if (!referenceChild) {
          throw new Error('Reference child node not found');
        }
        component.node.insertBefore(dropIndicator, referenceChild.node);
      } else {
        component.node.appendChild(dropIndicator);
      }

      const dragData = DragDropManager.getInstance().getCurrentDrag();
      if (dragData) {
        dropOptions.onDragOver?.(dragData.draggable);
      }
    },
    hideDropIndicator(): void {
      if (dropIndicator && dropIndicator.parentNode) {
        dropIndicator.remove();
      }
      dropOptions.onDragLeave?.();
    },
    handleDrop(draggable: AnyBaseComponent, index: number): void {
      const currentIndex = draggable.parent === component ? component.children.indexOf(draggable) : -1;
      const adjustedIndex = currentIndex >= 0 && currentIndex < index ? index - 1 : index;
      if (currentIndex !== adjustedIndex) {
        const { ownerDocument } = draggable.node;
        const focused = ownerDocument.activeElement;
        draggable.moveTo(component, adjustedIndex);
        if (
          focused instanceof HTMLElement &&
          focused !== ownerDocument.activeElement &&
          draggable.node.contains(focused)
        ) {
          focused.focus({ preventScroll: true });
        }
      }

      dropOptions.onDrop?.(draggable, component, adjustedIndex);
    },
    getOrientation(): 'vertical' | 'horizontal' {
      return dropOptions.orientation || 'vertical';
    },
    detach,
  };

  const registrationTarget: DropZoneTarget = targetForRegistration ?? controller;
  dropZoneControllers.set(component, controller);
  component.subscribe(detach);
  DragDropManager.getInstance().registerDropZone(registrationTarget);

  return controller;
}

export function attachDropZone(component: AnyBaseComponent, options: DropZoneOptions = {}): DropZoneController {
  return createDropZoneController(component, options);
}

export class DropZoneComponent<T extends HTMLElement = HTMLElement> extends BaseComponent<T> implements DropZoneTarget {
  private controller: DropZoneController;

  constructor(props: Props<T>, options: DropZoneOptions, ...children: AnyBaseComponent[]) {
    super(props, ...children);
    this.controller = createDropZoneController(this, options, this);
  }

  public get component(): AnyBaseComponent {
    return this;
  }

  public canAccept(draggable: AnyBaseComponent): boolean {
    return this.controller.canAccept(draggable);
  }

  public showDropIndicator(index: number): void {
    this.controller.showDropIndicator(index);
  }

  public hideDropIndicator(): void {
    this.controller.hideDropIndicator();
  }

  public handleDrop(draggable: AnyBaseComponent, index: number): void {
    this.controller.handleDrop(draggable, index);
  }

  public getOrientation(): 'vertical' | 'horizontal' {
    return this.controller.getOrientation();
  }

  public override destroy(): void {
    try {
      this.controller.detach();
    } finally {
      super.destroy();
    }
  }
}
