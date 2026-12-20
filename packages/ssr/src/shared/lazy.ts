import type { Control } from '@control.ts/control';

export interface LazyComponent<TArgs extends readonly unknown[], TComponent extends Control> {
  preload(): Promise<(...args: TArgs) => TComponent>;
  isLoaded(): boolean;
  render(...args: TArgs): TComponent;
}

export function lazy<TModule, TArgs extends readonly unknown[], TComponent extends Control>(
  importer: () => Promise<TModule>,
  pick: (mod: TModule) => (...args: TArgs) => TComponent,
): LazyComponent<TArgs, TComponent> {
  let loaded: ((...args: TArgs) => TComponent) | undefined;
  let pending: Promise<(...args: TArgs) => TComponent> | undefined;

  return {
    preload(): Promise<(...args: TArgs) => TComponent> {
      if (loaded) return Promise.resolve(loaded);
      if (!pending) {
        pending = Promise.resolve()
          .then(importer)
          .then((mod) => {
            loaded = pick(mod);
            pending = undefined;
            return loaded;
          })
          .catch((error: unknown) => {
            pending = undefined;
            throw error;
          });
      }
      return pending;
    },
    isLoaded(): boolean {
      return loaded !== undefined;
    },
    render(...args: TArgs): TComponent {
      if (!loaded) {
        throw new Error('LazyComponent.render() called before preload() resolved.');
      }
      return loaded(...args);
    },
  };
}
