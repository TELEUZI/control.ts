import type { AnyBaseComponent } from '../base-component';
import type { DraggableComponent } from './draggable';
import type { DropZoneComponent } from './drop-zone';

export interface DragEventData {
  draggable: DraggableComponent;
  dropZone: DropZoneComponent | null;
  originalParent: AnyBaseComponent;
  mouseX: number;
  mouseY: number;
}

export class DragDropManager {
  private static instance: DragDropManager;
  private currentDrag: DragEventData | null = null;
  private dropZones = new Set<DropZoneComponent>();
  private activeDropZone: DropZoneComponent | null = null;
  private stopPresentation?: () => void;

  private constructor() {}

  public static getInstance(): DragDropManager {
    if (!DragDropManager.instance) {
      DragDropManager.instance = new DragDropManager();
    }
    return DragDropManager.instance;
  }

  public static reset(): void {
    const manager = DragDropManager.instance;
    manager?.dropZones.clear();
    manager?.clearDrag();
  }

  public registerDropZone(zone: DropZoneComponent): void {
    this.dropZones.add(zone);
  }

  public unregisterDropZone(zone: DropZoneComponent): void {
    this.dropZones.delete(zone);
    if (this.activeDropZone === zone) this.clearActiveZone();
  }

  public startDrag(data: DragEventData, stopPresentation?: () => void): void {
    this.clearDrag();
    // A leave callback can start a new drag while the old session is being cleared.
    if (this.currentDrag) {
      stopPresentation?.();
      return;
    }
    this.currentDrag = data;
    this.stopPresentation = stopPresentation;
    data.draggable.node.classList.add('drag-source');
  }

  public updateDrag(mouseX: number, mouseY: number): void {
    const drag = this.currentDrag;
    if (!drag) return;

    drag.mouseX = mouseX;
    drag.mouseY = mouseY;
    const zone = this.findDropZoneAtPoint(mouseX, mouseY);
    const dropZone = this.acceptsDrop(zone, drag) ? zone : null;
    if (this.currentDrag !== drag) return;

    if (dropZone !== this.activeDropZone) {
      this.clearActiveZone();
      if (this.currentDrag !== drag) return;
      this.activeDropZone = dropZone && this.dropZones.has(dropZone) ? dropZone : null;
      this.activeDropZone?.node.classList.add('drop-zone-active');
    }

    if (this.activeDropZone) {
      const dropIndex = this.getDropBoundary(this.activeDropZone, mouseX, mouseY);
      this.activeDropZone.showDropIndicator(dropIndex);
    }
  }

  public endDrag(position?: Pick<DragEventData, 'mouseX' | 'mouseY'>): boolean {
    const drag = this.currentDrag;
    if (!drag) return false;

    try {
      const { mouseX, mouseY } = position ?? drag;
      const zone = position ? this.findDropZoneAtPoint(mouseX, mouseY) : this.activeDropZone;
      if (!this.acceptsDrop(zone, drag)) return false;

      zone.handleDrop(drag.draggable, this.getDropBoundary(zone, mouseX, mouseY));
      return true;
    } finally {
      if (this.currentDrag === drag) this.clearDrag();
    }
  }

  public cancelDrag(draggable: DraggableComponent): void {
    if (this.currentDrag?.draggable === draggable) this.clearDrag();
  }

  public getCurrentDrag(): DragEventData | null {
    return this.currentDrag;
  }

  private acceptsDrop(zone: DropZoneComponent | null, drag: DragEventData): zone is DropZoneComponent {
    return !!zone && zone.canAccept(drag.draggable) && this.currentDrag === drag && this.dropZones.has(zone);
  }

  private findDropZoneAtPoint(x: number, y: number): DropZoneComponent | null {
    for (let current = document.elementFromPoint?.(x, y); current; current = current.parentElement) {
      for (const zone of this.dropZones) {
        if (zone.node === current) return zone;
      }
    }
    return null;
  }

  private calculateDropIndex(zone: DropZoneComponent, mouseX: number, mouseY: number): number {
    const draggingElement = this.currentDrag?.draggable;
    const children = zone.children.filter((child) => child !== draggingElement);
    const vertical = zone.getOrientation() === 'vertical';
    const pointer = vertical ? mouseY : mouseX;

    for (const [index, child] of children.entries()) {
      const rect = child.node.getBoundingClientRect();
      const midpoint = vertical ? rect.top + rect.height / 2 : rect.left + rect.width / 2;
      if (pointer < midpoint) return index;
    }

    return children.length;
  }

  private getDropBoundary(zone: DropZoneComponent, mouseX: number, mouseY: number): number {
    const index = this.calculateDropIndex(zone, mouseX, mouseY);
    const draggable = this.currentDrag?.draggable;
    const sourceIndex = draggable ? zone.children.indexOf(draggable) : -1;
    // DropZoneComponent expects a boundary in the list as it is currently displayed.
    return sourceIndex >= 0 && sourceIndex <= index ? index + 1 : index;
  }

  private clearActiveZone(): void {
    const zone = this.activeDropZone;
    this.activeDropZone = null;
    if (zone) {
      zone.node.classList.remove('drop-zone-active');
      zone.hideDropIndicator();
    }
  }

  private clearDrag(): void {
    const drag = this.currentDrag;
    const stopPresentation = this.stopPresentation;
    this.currentDrag = null;
    this.stopPresentation = undefined;
    drag?.draggable.node.classList.remove('drag-source');
    try {
      stopPresentation?.();
    } finally {
      this.clearActiveZone();
    }
  }
}
