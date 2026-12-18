import type { ReadonlySignal } from '@preact/signals-core';

export function isSignal<T>(value: unknown | ReadonlySignal<T>): value is ReadonlySignal<T> {
  return value != null && typeof value === 'object' && 'subscribe' in value;
}

export function getValue$<T>(value: T | ReadonlySignal<T>): T {
  return isSignal(value) ? value.value : value;
}

export type Signalize<T> = T | ReadonlySignal<T>;
