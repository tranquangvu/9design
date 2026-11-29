/**
 * API key storage in the OS keychain (macOS Keychain, Windows Credential
 * Manager, Secret Service on Linux) via @napi-rs/keyring. If the native module
 * or the keychain is unavailable, callers fall back to the 0600 config file.
 * Set NINEDESIGN_KEYCHAIN=off to disable (tests, headless machines).
 */

import type * as Keyring from "@napi-rs/keyring";

const SERVICE = "9design";

// The type only: the native module itself is loaded lazily (and may be missing).
type KeyringModule = typeof Keyring;
let keyring: KeyringModule | null | undefined;

async function load(): Promise<KeyringModule | null> {
  if (process.env.NINEDESIGN_KEYCHAIN === "off") return null;
  if (keyring === undefined) {
    try {
      keyring = await import("@napi-rs/keyring");
    } catch {
      keyring = null;
    }
  }
  return keyring;
}

/** Account names: "<provider>-api-key", e.g. "anthropic-api-key". */
export async function readKeychain(account: string): Promise<string | undefined> {
  const k = await load();
  if (!k) return undefined;
  try {
    return new k.Entry(SERVICE, account).getPassword() ?? undefined;
  } catch {
    return undefined;
  }
}

/** Returns true when the secret was stored in the keychain. */
export async function writeKeychain(account: string, secret: string): Promise<boolean> {
  const k = await load();
  if (!k) return false;
  try {
    const entry = new k.Entry(SERVICE, account);
    entry.setPassword(secret);
    return entry.getPassword() === secret; // some backends fail silently
  } catch {
    return false;
  }
}

export async function deleteKeychain(account: string): Promise<void> {
  const k = await load();
  if (!k) return;
  try {
    new k.Entry(SERVICE, account).deletePassword();
  } catch {
    // nothing stored
  }
}
