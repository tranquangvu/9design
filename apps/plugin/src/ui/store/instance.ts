import { useStore } from "zustand";
import { postToMain } from "../plugin-bridge";
import { createAppStore, type AppState } from "./app-store";
import { createAppController } from "./app-controller";

/** The plugin UI's one store and controller (tests build their own with the factories). */
export const appStore = createAppStore();
export const app = createAppController({ store: appStore, toMain: postToMain });

/**
 * Reads the store in a component, which re-renders only when the selected value changes. Select
 * primitives or references already in the state: a new object or array on every call re-renders forever
 * (use `useShallow` from zustand for those).
 */
export function useAppStore<T>(selector: (s: AppState) => T): T {
  return useStore(appStore, selector);
}
