import { useSyncExternalStore } from "react";
import type { StoreApi } from "zustand/vanilla";

/**
 * Subscribe to a Zustand vanilla store slice with referential stability
 * when the selected value is unchanged (===).
 */
export function useStoreSlice<TState, TSlice>(
  store: StoreApi<TState>,
  selector: (state: TState) => TSlice,
): TSlice {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getState()),
    () => selector(store.getState()),
  );
}
