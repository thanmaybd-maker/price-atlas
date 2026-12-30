import { afterEach, expect, it, vi } from 'vitest';
import { ownAddress } from '../apps/web/lib/own-address';
afterEach(() => vi.unstubAllEnvs());
it('sends a visitor back to the public address, not to the one inside the machine', () => {
  vi.stubEnv('APP_ORIGIN', 'https://atlas.test');
  expect(ownAddress('/alerts', 'https://0.0.0.0:3000').href).toBe('https://atlas.test/alerts');
});
it('uses the address of the request when no own address is set', () => {
  vi.stubEnv('APP_ORIGIN', '');
  expect(ownAddress('/', 'http://localhost:3000').href).toBe('http://localhost:3000/');
});
