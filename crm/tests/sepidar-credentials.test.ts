import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decryptSepidarCredentialBundle,
  encryptSepidarCredentialBundle,
  parseSepidarEncryptionKey,
  validateSepidarCredentialSettings,
} from '../server/sepidarCredentials.ts';

const key = Buffer.alloc(32, 7);

test('Sepidar credentials are encrypted with AES-256-GCM and round-trip correctly', () => {
  const bundle = { apiKey: 'private-api-key-value', loginToken: 'pre-issued-login-token' };
  const encrypted = encryptSepidarCredentialBundle(bundle, key);
  assert.notEqual(encrypted.ciphertext.toString('utf8'), JSON.stringify(bundle));
  assert.deepEqual(decryptSepidarCredentialBundle(encrypted, key), bundle);
});

test('tampered Sepidar ciphertext fails closed', () => {
  const encrypted = encryptSepidarCredentialBundle(
    { apiKey: 'private-api-key-value', loginToken: 'pre-issued-login-token' },
    key,
  );
  const tampered = { ...encrypted, ciphertext: Buffer.from(encrypted.ciphertext) };
  tampered.ciphertext[0] ^= 1;
  assert.throws(() => decryptSepidarCredentialBundle(tampered, key), (error: any) => error?.code === 'SEPIDAR_CREDENTIALS_DECRYPT_FAILED');
});

test('encryption key must be a valid base64-encoded 32-byte value', () => {
  assert.equal(parseSepidarEncryptionKey(key.toString('base64')).length, 32);
  assert.throws(() => parseSepidarEncryptionKey('short'), (error: any) => error?.code === 'SEPIDAR_ENCRYPTION_KEY_INVALID');
  assert.throws(() => parseSepidarEncryptionKey(''), (error: any) => error?.code === 'SEPIDAR_ENCRYPTION_KEY_REQUIRED');
});

test('Sepidar base URL and auth header names are validated before storage', () => {
  const valid = validateSepidarCredentialSettings({
    baseUrl: 'https://accounting.example.test/api/',
    apiKeyHeaderName: 'X-API-Key',
    loginTokenHeaderName: 'Authorization',
    loginTokenPrefix: 'Bearer',
  });
  assert.equal(valid.baseUrl, 'https://accounting.example.test/api');
  assert.throws(() => validateSepidarCredentialSettings({
    baseUrl: 'https://user:pass@example.test/api',
    apiKeyHeaderName: 'X-API-Key',
    loginTokenHeaderName: 'Authorization',
    loginTokenPrefix: 'Bearer',
  }), (error: any) => error?.code === 'SEPIDAR_BASE_URL_INVALID');
  assert.throws(() => validateSepidarCredentialSettings({
    baseUrl: 'https://example.test/api',
    apiKeyHeaderName: 'X-API-Key\r\nX-Evil: true',
    loginTokenHeaderName: 'Authorization',
    loginTokenPrefix: 'Bearer',
  }), (error: any) => error?.code === 'SEPIDAR_API_KEY_HEADER_INVALID');
  assert.throws(() => validateSepidarCredentialSettings({
    baseUrl: 'https://example.test/api',
    apiKeyHeaderName: 'Authorization',
    loginTokenHeaderName: 'authorization',
    loginTokenPrefix: 'Bearer',
  }), (error: any) => error?.code === 'SEPIDAR_AUTH_HEADERS_MUST_DIFFER');
});
