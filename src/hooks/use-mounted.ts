import { useSyncExternalStore } from "react"

const noopSubscribe = () => () => {}

// True once past hydration on the client, false on the server and on the client's first
// (hydration-matching) render — the standard lint-clean way to gate UI that depends on
// client-only state (localStorage, zustand persist) without a `setState` inside a mount effect,
// which React's set-state-in-effect rule flags as a cascading-render risk. Kept out of
// src/lib/utils.ts deliberately — that file's `cn` is imported by Server Components too, and
// pulling `useSyncExternalStore` in there poisons every one of them.
export function useMounted(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false)
}
