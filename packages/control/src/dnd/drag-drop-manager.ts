import type { AnyBaseComponent } from '../base-component';

export interface DropZoneTarget {
  readonly node: HTMLElement;
  readonly children: readonly AnyBaseComponent[];
  readonly component: AnyBaseComponent;
  canAccept(draggable: AnyBaseComponent): boolean;
  showDropIndicator(index: number): void;
  hideDropIndicator(): void;
  handleDrop(draggable: AnyBaseComponent, index: number): void;
  getOrientation(): 'vertical' | 'horizontal';
}

export interface DragEventData {
  draggable: AnyBaseComponent;
  dropZone: DropZoneTarget | null;
  originalParent: AnyBaseComponent;
  mouseX: number;
  mouseY: number;
}

export class DragDropManager {
  private static instance: DragDropManager;
  private currentDrag: DragEventData | null = null;
  private dropZones = new Set<DropZoneTarget>();
  private activeDropZone: DropZoneTarget | null = null;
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

  public registerDropZone(zone: DropZoneTarget): void {
    this.dropZones.add(zone);
  }

  public unregisterDropZone(zone: DropZoneTarget): void {
    this.dropZones.delete(zone);
    if (this.activeDropZone === zone) this.clearActiveZone();
  }

  public getDropZones(): DropZoneTarget[] {
    return [...this.dropZones];
  }

  public findDropZoneForComponent(component: AnyBaseComponent | null): DropZoneTarget | null {
    if (!component) return null;
    for (const zone of this.dropZones) {
      if (zone.component === component) return zone;
    }
    return null;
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

  public previewDropAt(zone: DropZoneTarget, targetIndex: number): boolean {
    const drag = this.currentDrag;
    if (!drag || !this.acceptsDrop(zone, drag)) return false;

    if (zone !== this.activeDropZone) {
      this.clearActiveZone();
      if (this.currentDrag !== drag || !this.acceptsDrop(zone, drag)) return false;
      this.activeDropZone = zone;
      this.activeDropZone.node.classList.add('drop-zone-active');
    }

    const dropIndex = this.getDropBoundaryForIndex(zone, targetIndex);
    zone.showDropIndicator(dropIndex);
    return true;
  }

  public commitDropAt(zone: DropZoneTarget, targetIndex: number): boolean {
    const drag = this.currentDrag;
    if (!drag) return false;

    try {
      if (!this.acceptsDrop(zone, drag)) return false;

      zone.handleDrop(drag.draggable, this.getDropBoundaryForIndex(zone, targetIndex));
      return true;
    } finally {
      if (this.currentDrag === drag) this.clearDrag();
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

  public cancelDrag(draggable: AnyBaseComponent): void {
    if (this.currentDrag?.draggable === draggable) this.clearDrag();
  }

  public getCurrentDrag(): DragEventData | null {
    return this.currentDrag;
  }

  private acceptsDrop(zone: DropZoneTarget | null, drag: DragEventData): zone is DropZoneTarget {
    return !!zone && zone.canAccept(drag.draggable) && this.currentDrag === drag && this.dropZones.has(zone);
  }

  private findDropZoneAtPoint(x: number, y: number): DropZoneTarget | null {
    for (let current = document.elementFromPoint?.(x, y); current; current = current.parentElement) {
      for (const zone of this.dropZones) {
        if (zone.node === current) return zone;
      }
    }
    return null;
  }

  private calculateDropIndex(zone: DropZoneTarget, mouseX: number, mouseY: number): number {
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

  private getDropBoundary(zone: DropZoneTarget, mouseX: number, mouseY: number): number {
    return this.getDropBoundaryForIndex(zone, this.calculateDropIndex(zone, mouseX, mouseY));
  }

  private getDropBoundaryForIndex(zone: DropZoneTarget, index: number): number {
    const draggable = this.currentDrag?.draggable;
    const sourceIndex = draggable ? zone.children.indexOf(draggable) : -1;
    // Drop zones expect a boundary in the list as it is currently displayed.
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
