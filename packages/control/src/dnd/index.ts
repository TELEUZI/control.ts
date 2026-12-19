import type { AnyBaseComponent } from '../base-component';
import type { Props } from '../control';
import type { DraggableOptions } from './draggable';
import { attachDraggable, DraggableComponent } from './draggable';
import type { DropZoneOptions } from './drop-zone';
import { attachDropZone, DropZoneComponent } from './drop-zone';

/**
 * Attach draggable behavior to an existing BaseComponent without replacing its node or instance.
 * Works with components from both `@control.ts/min` and `@control.ts/signals`.
 *
 * @param component - The component to make draggable
 * @param options - Draggable configuration options
 * @returns The same component with draggable functionality
 */
export function makeDraggable<T extends AnyBaseComponent>(component: T, options: DraggableOptions = {}): T {
  attachDraggable(component, options);
  return component;
}

/**
 * Attach drop zone behavior to an existing BaseComponent without replacing its node or instance.
 * Works with components from both `@control.ts/min` and `@control.ts/signals`.
 *
 * @param component - The component to make a drop zone
 * @param options - Drop zone configuration options
 * @returns The same component with drop zone functionality
 */
export function makeDropZone<T extends AnyBaseComponent>(component: T, options: DropZoneOptions = {}): T {
  attachDropZone(component, options);
  return component;
}

/**
 * Create a new draggable component directly.
 * Works with both `@control.ts/min` and `@control.ts/signals`.
 *
 * @param props - Component properties
 * @param options - Draggable configuration options
 * @param children - Child components
 * @returns A new DraggableComponent
 */
export function createDraggable<T extends HTMLElement = HTMLElement>(
  props: Props<T>,
  options: DraggableOptions = {},
  ...children: AnyBaseComponent[]
): DraggableComponent<T> {
  return new DraggableComponent<T>(props, options, ...children);
}

/**
 * Create a new drop zone component directly.
 * Works with both `@control.ts/min` and `@control.ts/signals`.
 *
 * @param props - Component properties
 * @param options - Drop zone configuration options
 * @param children - Child components
 * @returns A new DropZoneComponent
 */
export function createDropZone<T extends HTMLElement = HTMLElement>(
  props: Props<T>,
  options: DropZoneOptions = {},
  ...children: AnyBaseComponent[]
): DropZoneComponent<T> {
  return new DropZoneComponent<T>(props, options, ...children);
}

// Export all DND classes and types
export type { DragEventData, DropZoneTarget } from './drag-drop-manager';
export { DragDropManager } from './drag-drop-manager';
export type { DraggableController, DraggableOptions } from './draggable';
export { attachDraggable, DraggableComponent } from './draggable';
export type { DropZoneController, DropZoneOptions } from './drop-zone';
export { attachDropZone, DropZoneComponent } from './drop-zone';
