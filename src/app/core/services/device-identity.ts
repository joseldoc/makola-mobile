import { Service } from '@angular/core';
import { Capacitor } from '@capacitor/core';

import { newUuid } from '@core/models/idempotency-key';

const KEY = 'mk.device';

/**
 * The device as Identity asks for it when a session opens (`device_id`,
 * `device_platform` of the grant `urn:makola:otp`): it names the session in the
 * account's list of devices, and lets a replayed grant be recognised.
 *
 * - `id`: drawn once per installation, kept in Web Storage — not a secret, and
 *   never sent anywhere else. Deleted with the app: a reinstalled app is a new
 *   device, as the contract means it (« tiré par l'application à l'installation »).
 * - `platform`: `android`, `ios` or `web`, from Capacitor — the only place that
 *   asks it.
 */
@Service()
export class DeviceIdentity {
  /** In memory too: a device without Web Storage keeps one id for the launch. */
  private drawn: string | null = null;

  id(): string {
    if (this.drawn) return this.drawn;
    try {
      const kept = localStorage.getItem(KEY);
      if (kept) return (this.drawn = kept);
    } catch {
      // Storage unavailable: an id for this launch only.
    }
    this.drawn = newUuid();
    try {
      localStorage.setItem(KEY, this.drawn);
    } catch {
      // Storage unavailable: the next launch draws another — a new device for Identity.
    }
    return this.drawn;
  }

  platform(): string {
    return Capacitor.getPlatform();
  }
}
