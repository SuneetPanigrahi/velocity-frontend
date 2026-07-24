import { create } from "zustand"
import { persist } from "zustand/middleware"

import type { AuthUser } from "@/lib/auth"

type AuthState = {
  // Kept for a future backend that issues a real bearer token — the current Java backend's
  // /login just returns the matched user record, no token, so this stays null for now (see
  // src/lib/api-client.ts, which already attaches it as a header whenever it's set).
  token: string | null
  user: AuthUser | null
  setToken: (token: string | null) => void
  setUser: (user: AuthUser | null) => void
  clearToken: () => void
  // Signed-in state is really `user !== null` today (see above) — logout() clears both so
  // nothing gets left half-signed-in if a token ever does show up later.
  logout: () => void
}

const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      setToken: (token) => set({ token }),
      setUser: (user) => set({ user }),
      clearToken: () => set({ token: null }),
      logout: () => set({ token: null, user: null }),
    }),
    { name: "auth-storage" }
  )
)

export { useAuthStore }
