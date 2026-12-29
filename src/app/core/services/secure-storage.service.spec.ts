import { TestBed } from '@angular/core/testing';
import { Capacitor } from '@capacitor/core';
import { KeychainAccess } from '@aparajita/capacitor-secure-storage';

import {
  INSTALLATION_KEY,
  NATIVE_SECURE_STORAGE,
  NativeSecureStorage,
  SecureStorageService,
} from './secure-storage.service';

/** The Keychain or the Keystore, in memory; what was asked of it, in order. */
function fakeNative(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  const calls: string[] = [];
  const native: NativeSecureStorage = {
    setKeyPrefix: async (prefix) => void calls.push(`prefix ${prefix}`),
    setDefaultKeychainAccess: async (access) => void calls.push(`access ${access}`),
    setSynchronize: async (sync) => void calls.push(`sync ${sync}`),
    getItem: async (key) => items.get(key) ?? null,
    setItem: async (key, value) => void items.set(key, value),
    removeItem: async (key) => void items.delete(key),
    clear: async () => {
      calls.push('clear');
      items.clear();
    },
  };
  return { native, items, calls };
}

function launch(native: NativeSecureStorage) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [{ provide: NATIVE_SECURE_STORAGE, useValue: native }],
  });
  return TestBed.inject(SecureStorageService);
}

describe('SecureStorageService', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('web preview: localStorage, under the app’s prefix', async () => {
    expect(Capacitor.isNativePlatform()).toBe(false);
    const { native, calls } = fakeNative();
    const storage = launch(native);

    await storage.write('session-tokens', 'value');
    expect(localStorage.getItem('mk.session-tokens')).toBe('value');
    expect(await storage.read('session-tokens')).toBe('value');
    await storage.remove('session-tokens');
    expect(await storage.read('session-tokens')).toBeNull();
    expect(calls).toEqual([]);
  });

  describe('on a phone', () => {
    beforeEach(() => vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true));

    it('the Keychain or the Keystore — never Web Storage', async () => {
      const { native, items } = fakeNative();
      const storage = launch(native);

      await storage.write('session-tokens', 'secret');

      expect(items.get('session-tokens')).toBe('secret');
      expect(await storage.read('session-tokens')).toBe('secret');
      const web = Object.keys(localStorage).map((key) => localStorage.getItem(key));
      expect(web).not.toContain('secret');
      await storage.remove('session-tokens');
      expect(items.has('session-tokens')).toBe(false);
    });

    it('configured once: the prefix, this device only after the first unlock, no iCloud', async () => {
      const { native, calls } = fakeNative();
      localStorage.setItem(INSTALLATION_KEY, '1');
      const storage = launch(native);

      await storage.read('a');
      await storage.write('b', 'x');

      expect(calls).toEqual([
        'prefix mk.',
        `access ${KeychainAccess.afterFirstUnlockThisDeviceOnly}`,
        'sync false',
      ]);
    });

    it('a new installation erases what an earlier one left in the Keychain (iOS keeps it)', async () => {
      const { native, items, calls } = fakeNative({ 'session-tokens': 'from before' });

      expect(await launch(native).read('session-tokens')).toBeNull();
      expect(calls).toContain('clear');
      expect(localStorage.getItem(INSTALLATION_KEY)).toBe('1');

      // The next launch of the same installation keeps what it wrote.
      items.set('session-tokens', 'mine');
      calls.length = 0;
      expect(await launch(native).read('session-tokens')).toBe('mine');
      expect(calls).not.toContain('clear');
    });

    it('a failure of the system storage rejects — and is tried again at the next call', async () => {
      const { native } = fakeNative();
      localStorage.setItem(INSTALLATION_KEY, '1');
      const failing = {
        ...native,
        setKeyPrefix: vi.fn().mockRejectedValueOnce(new Error('osError')),
      };
      const storage = launch(failing);

      await expect(storage.read('a')).rejects.toThrow('osError');
      await expect(storage.read('a')).resolves.toBeNull();
      expect(failing.setKeyPrefix).toHaveBeenCalledTimes(2);
    });
  });
});
