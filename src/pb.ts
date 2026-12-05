import PocketBase, { ClientResponseError } from 'pocketbase'

/** API und App liegen auf derselben Domain (Caddy leitet /api/* an PocketBase weiter) */
export const pb = new PocketBase(window.location.origin)
pb.autoCancellation(false)

/** Netzwerkfehler (offline, Server nicht erreichbar) – kein Grund, den Nutzer abzumelden */
export const isNetworkError = (e: unknown) =>
  e instanceof ClientResponseError ? e.status === 0 || e.status >= 500 : true

export const isAuthError = (e: unknown) =>
  e instanceof ClientResponseError && e.status === 401

export const currentUser = () => pb.authStore.record

export async function login(email: string, password: string) {
  await pb.collection('users').authWithPassword(email.trim(), password)
}

/**
 * Verlängert die Anmeldung beim Start. Ohne Netz bleibt der Nutzer angemeldet (Offline-Nutzung).
 * Gibt false zurück, wenn der Server die Anmeldung abgelehnt hat.
 */
export async function refreshAuth(): Promise<boolean> {
  if (!pb.authStore.record) return false
  try {
    await pb.collection('users').authRefresh()
    return true
  } catch (e) {
    return !isAuthError(e)
  }
}
