import { apiRequest } from '@/lib/api';

const HKDF_INFO = new TextEncoder().encode('dhuarrow-auth-aes256gcm-v1');

interface PublicKeyResponse {
  algorithm: string;
  public_key: string;
  key_id: string;
  max_skew_seconds: number;
}

export interface EncryptedAuthPayload {
  v: 1;
  epk: string;
  iv: string;
  ct: string;
}

let cachedServerKeyPromise: Promise<CryptoKey> | null = null;

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function getSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('当前页面非 HTTPS 安全上下文，浏览器已禁用加密模块，请使用 HTTPS 访问。');
  }
  return subtle;
}

async function fetchServerPublicKey(): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const data = await apiRequest<PublicKeyResponse>('/auth/public-key/', {
    method: 'GET',
    auth: false,
    silent: true,
  });
  const spkiBytes = base64ToBytes(data.public_key);
  return subtle.importKey(
    'spki',
    spkiBytes.buffer as ArrayBuffer,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
}

async function getServerPublicKey(): Promise<CryptoKey> {
  if (!cachedServerKeyPromise) {
    cachedServerKeyPromise = fetchServerPublicKey().catch((err) => {
      cachedServerKeyPromise = null;
      throw err;
    });
  }
  return cachedServerKeyPromise;
}

export function clearCachedPublicKey(): void {
  cachedServerKeyPromise = null;
}

/**
 * Encrypt sensitive authentication fields using ECDH (P-256) + HKDF-SHA256 + AES-256-GCM.
 * Generates a fresh ephemeral keypair and random 12-byte IV per request.
 */
export async function encryptAuthPayload(
  payload: Record<string, unknown>,
): Promise<EncryptedAuthPayload> {
  const subtle = getSubtleCrypto();
  const serverPublicKey = await getServerPublicKey();

  const ephemeralKeyPair = await subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  );

  const sharedBits = await subtle.deriveBits(
    { name: 'ECDH', public: serverPublicKey },
    ephemeralKeyPair.privateKey,
    256,
  );

  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const hkdfKey = await subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  const aesKey = await subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: iv,
      info: HKDF_INFO,
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  );

  const plaintext = new TextEncoder().encode(
    JSON.stringify({
      ...payload,
      ts: Date.now(),
    }),
  );
  const ctBuf = await subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plaintext);
  const epkDer = await subtle.exportKey('spki', ephemeralKeyPair.publicKey);

  return {
    v: 1,
    epk: bytesToBase64(new Uint8Array(epkDer)),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ctBuf)),
  };
}
