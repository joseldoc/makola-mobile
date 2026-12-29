import { Service } from '@angular/core';

import { ROLES, Role } from '@core/models/auth.model';

const KEY = 'mk.device-steps';

/**
 * The steps 2 this device has seen done, per account, for the roles whose
 * service does not keep them yet (decision of 17 December 2026, issue #22): the
 * parent's alert settings belong to Notification (RM-16), whose contract is not
 * published (#42). Until then the device keeps that the parent set them — and
 * only that: the five settings themselves are sent nowhere.
 *
 * Outlives the session on purpose, like `SpaceMemory`: signing out and in again
 * on this phone does not ask the alerts again. Another phone asks them — the
 * limit of a step kept on a device. No sensitive data: account ids and roles.
 */
@Service()
export class DeviceSteps {
  /** The roles of `accountId` whose step 2 this device has seen done. */
  recall(accountId: string): Role[] {
    const roles = this.read()[accountId];
    return Array.isArray(roles) ? ROLES.filter((role) => roles.includes(role)) : [];
  }

  remember(accountId: string, role: Role): void {
    const all = this.read();
    const done = this.recall(accountId);
    if (done.includes(role)) return;
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...all, [accountId]: [...done, role] }));
    } catch {
      // Storage unavailable: the step is asked again at the next sign-in.
    }
  }

  private read(): Record<string, unknown> {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
      return typeof stored === 'object' && stored !== null && !Array.isArray(stored)
        ? (stored as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
}
