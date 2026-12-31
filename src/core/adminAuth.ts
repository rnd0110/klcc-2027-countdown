/**
 * Only the holder of the admin password can steer the show: the console signs each command and
 * viewers check the signature, so writing to the public relay directly achieves nothing.
 */
export type Sign = (payload: string) => Promise<string>;
export type Verify = (payload: string, signature: string) => Promise<boolean>;

const CURVE = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const ALGO = { name: 'ECDSA', hash: 'SHA-256' } as const;
const bytes = (b64: string) => Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
const utf8 = (s: string) => new TextEncoder().encode(s);

export function createVerifier(publicKey: string): Verify {
  const key = crypto.subtle.importKey('raw', bytes(publicKey), CURVE, false, ['verify']);
  return async (payload, signature) => {
    try { return await crypto.subtle.verify(ALGO, await key, bytes(signature), utf8(payload)); } catch { return false; }
  };
}

/** Rejects when the password is wrong. */
export async function unlockSigner(password: string, locked: { salt: string; iv: string; data: string }): Promise<Sign> {
  const base = await crypto.subtle.importKey('raw', utf8(password), 'PBKDF2', false, ['deriveKey']);
  const aes = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: bytes(locked.salt), iterations: 600_000 },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt'],
  );
  const pkcs8 = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(locked.iv) }, aes, bytes(locked.data));
  const key = await crypto.subtle.importKey('pkcs8', pkcs8, CURVE, false, ['sign']);
  return async (payload) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign(ALGO, key, utf8(payload)))));
}
