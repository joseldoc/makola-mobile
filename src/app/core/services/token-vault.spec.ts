import { ErrorHandler } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { HeldTokens } from '@core/models/session-tokens';

import { SecureStorageService } from './secure-storage.service';
import { TokenVault } from './token-vault';

const held = (refreshToken: string): HeldTokens => ({
  accessToken: 'jwt',
  refreshToken,
  expiresAt: 1_000,
});

describe('TokenVault — the session’s tokens in the secure storage', () => {
  let errors: { handleError: ReturnType<typeof vi.fn> };

  function vault(storage?: Partial<SecureStorageService>) {
    errors = { handleError: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        { provide: ErrorHandler, useValue: errors },
        ...(storage ? [{ provide: SecureStorageService, useValue: storage }] : []),
      ],
    });
    return TestBed.inject(TokenVault);
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('keeps the tokens for their issuer', async () => {
    const tokens = vault();
    await tokens.save('identity', { ...held('rt-1'), renewalKey: 'k-1' });

    expect(await tokens.load('identity')).toEqual({ ...held('rt-1'), renewalKey: 'k-1' });
  });

  it('tokens of another issuer are erased, never given', async () => {
    const tokens = vault();
    await tokens.save('mock', held('rt-mock'));

    expect(await tokens.load('identity')).toBeNull();
    expect(localStorage.getItem('mk.session-tokens')).toBeNull();
  });

  it('an unreadable record is no session', async () => {
    localStorage.setItem('mk.session-tokens', '{"issuer":"identity","accessToken":1}');

    expect(await vault().load('identity')).toBeNull();
  });

  it('writes land in the order asked: an older pair never over a newer one', async () => {
    const written: string[] = [];
    let release!: () => void;
    const slow = new Promise<void>((resolve) => (release = resolve));
    const tokens = vault({
      write: async (_key: string, value: string) => {
        // The first write is slow: the second must still land after it.
        if (!written.length) await slow;
        written.push(JSON.parse(value).refreshToken);
      },
      read: async () => null,
      remove: async () => undefined,
    });

    const first = tokens.save('identity', held('rt-1'));
    const second = tokens.save('identity', held('rt-2'));
    release();
    await Promise.all([first, second]);

    expect(written).toEqual(['rt-1', 'rt-2']);
  });

  it('a storage failure is reported, and the app goes on', async () => {
    const failure = new Error('Keystore unavailable');
    const tokens = vault({
      write: async () => Promise.reject(failure),
      read: async () => Promise.reject(failure),
      remove: async () => undefined,
    });

    await expect(tokens.save('identity', held('rt-1'))).resolves.toBeUndefined();
    await expect(tokens.load('identity')).resolves.toBeNull();
    expect(errors.handleError).toHaveBeenCalledWith(failure);
    expect(errors.handleError).toHaveBeenCalledTimes(2);
  });
});
