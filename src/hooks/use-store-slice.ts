import { useCallback, useRef, useSyncExternalStore } from "react";
import type { StoreApi } from "zustand/vanilla";

interface SnapshotCache<TState, TSlice> {
  hasValue: boolean;
  state?: TState;
  selector?: (state: TState) => TSlice;
  slice?: TSlice;
}

/**
 * Subscribe to a Zustand vanilla store slice with referential stability
 * when the selected value is unchanged (===).
 */
export function useStoreSlice<TState, TSlice>(
  store: StoreApi<TState>,
  selector: (state: TState) => TSlice,
): TSlice {
  const cacheRef = useRef<SnapshotCache<TState, TSlice>>({ hasValue: false });

  const getSnapshot = useCallback(() => {
    const state = store.getState();
    const cache = cacheRef.current;

    if (cache.hasValue && cache.state === state && cache.selector === selector) {
      return cache.slice as TSlice;
    }

    const slice = selector(state);

    if (cache.hasValue && Object.is(slice, cache.slice)) {
      cache.state = state;
      cache.selector = selector;
      return cache.slice as TSlice;
    }

    cache.hasValue = true;
    cache.state = state;
    cache.selector = selector;
    cache.slice = slice;
    return slice;
  }, [store, selector]);

  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}
