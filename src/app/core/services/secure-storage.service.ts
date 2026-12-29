import { InjectionToken, Service, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import {
  KeychainAccess,
  SecureStorage,
  SecureStoragePlugin,
} from '@aparajita/capacitor-secure-storage';

/** What the service uses of the plugin — a test stands in for the Keychain and the Keystore. */
export type NativeSecureStorage = Pick<
  SecureStoragePlugin,
  | 'setKeyPrefix'
  | 'setDefaultKeychainAccess'
  | 'setSynchronize'
  | 'getItem'
  | 'setItem'
  | 'removeItem'
  | 'clear'
>;

/**
 * The plugin, method by method. Never the plugin object itself in DI: it is a
 * proxy that turns any property into a native call — Angular would take its
 * `ngOnDestroy` for a hook, and call it.
 */
export const NATIVE_SECURE_STORAGE = new InjectionToken<NativeSecureStorage>(
  'NATIVE_SECURE_STORAGE',
  {
    factory: () => ({
      setKeyPrefix: (prefix) => SecureStorage.setKeyPrefix(prefix),
      setDefaultKeychainAccess: (access) => SecureStorage.setDefaultKeychainAccess(access),
      setSynchronize: (sync) => SecureStorage.setSynchronize(sync),
      getItem: (key) => SecureStorage.getItem(key),
      setItem: (key, value) => SecureStorage.setItem(key, value),
      removeItem: (key) => SecureStorage.removeItem(key),
      clear: (sync) => SecureStorage.clear(sync),
    }),
  },
);

/** Prefix of every key, in the Keychain, the Keystore and the web fallback alike. */
export const SECURE_KEY_PREFIX = 'mk.';

/** Web Storage marker of this installation (see `SecureStorageService`): no data, only its presence. */
export const INSTALLATION_KEY = 'mk.installation';

/**
 * Secure storage of the device — the only place that imports
 * `@aparajita/capacitor-secure-storage` (decision to validate, issue #21).
 *
 * - iOS: Keychain, readable after the first unlock of the phone and on this
 *   device only — never carried to another phone by a backup, never synchronised
 *   with iCloud.
 * - Android: Keystore — each value encrypted (AES-GCM) under a key the system
 *   keeps; the plugin fails rather than write a value in clear.
 * - Web preview only (`ng serve`): `localStorage`. The web has no secure storage,
 *   and is not a target for real accounts.
 *
 * iOS keeps Keychain items after the app is deleted: a value found at the first
 * launch of an installation — no marker yet in Web Storage, which is deleted with
 * the app — belongs to an earlier one, and is erased before anything is read.
 *
 * Every method rejects when the system storage fails: the caller decides what a
 * failure means for its data (`TokenVault`).
 */
@Service()
export class SecureStorageService {
  private readonly native = inject(NATIVE_SECURE_STORAGE);
  private prepared: Promise<void> | null = null;

  async read(key: string): Promise<string | null> {
    if (!Capacitor.isNativePlatform()) return localStorage.getItem(SECURE_KEY_PREFIX + key);
    await this.prepare();
    return this.native.getItem(key);
  }

  async write(key: string, value: string): Promise<void> {
    if (!Capacitor.isNativePlatform()) return localStorage.setItem(SECURE_KEY_PREFIX + key, value);
    await this.prepare();
    await this.native.setItem(key, value);
  }

  async remove(key: string): Promise<void> {
    if (!Capacitor.isNativePlatform()) return localStorage.removeItem(SECURE_KEY_PREFIX + key);
    await this.prepare();
    await this.native.removeItem(key);
  }

  /** Once per launch; tried again at the next call if it failed. */
  private prepare(): Promise<void> {
    this.prepared ??= this.configure().catch((error: unknown) => {
      this.prepared = null;
      throw error;
    });
    return this.prepared;
  }

  private async configure(): Promise<void> {
    await this.native.setKeyPrefix(SECURE_KEY_PREFIX);
    await this.native.setDefaultKeychainAccess(KeychainAccess.afterFirstUnlockThisDeviceOnly);
    await this.native.setSynchronize(false);
    if (localStorage.getItem(INSTALLATION_KEY) === null) {
      // A new installation: what the Keychain still holds is an earlier one's.
      await this.native.clear();
      localStorage.setItem(INSTALLATION_KEY, '1');
    }
  }
}
