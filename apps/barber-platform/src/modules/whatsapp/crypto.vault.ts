import crypto from 'node:crypto';
import { getEnv } from '../../config/env';

function deriveKeyBuffer(rawKey: string): Buffer {
  if (rawKey.length === 64 && /^[0-9a-fA-F]+$/.test(rawKey)) {
    return Buffer.from(rawKey, 'hex');
  }
  return Buffer.from(rawKey, 'utf8');
}

export function encryptWabaToken(plaintext: string): {
  cipher: Buffer;
  iv: Buffer;
  tag: Buffer;
} {
  const key = deriveKeyBuffer(getEnv().WABA_TOKEN_ENCRYPTION_KEY);
  const iv = crypto.randomBytes(12);
  const cipherObj = crypto.createCipheriv('aes-256-gcm', key, iv);
  const cipher = Buffer.concat([cipherObj.update(plaintext, 'utf8'), cipherObj.final()]);
  const tag = cipherObj.getAuthTag();
  return { cipher, iv, tag };
}

export function decryptWabaToken(cipher: Buffer, iv: Buffer, tag: Buffer): string {
  const key = deriveKeyBuffer(getEnv().WABA_TOKEN_ENCRYPTION_KEY);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(cipher), decipher.final()]).toString('utf8');
}
