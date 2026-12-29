import { AccountDetails, TeachingProfile } from '@core/models/auth.model';

import { ProfileForm } from './auth.model';

/**
 * The teacher profile screen's steps and rules (US-P01, ID-15) — the rules are
 * Identity's (`AccountCreationBody`, `TeacherProfileBody`), checked while typing
 * so that the server's refusal is the exception.
 */

/** A step — translation root `auth.profile.steps.<step>`. */
export type Step = 'identity' | 'subjects' | 'city';

/** An account to create asks for its name and the documents first; an account that exists has them. */
export const ACCOUNT_STEPS: readonly Step[] = ['identity', 'subjects', 'city'];
export const PROFILE_STEPS: readonly Step[] = ['subjects', 'city'];

/** The step of each field the server may refuse (`field`, contract names). */
export const FIELD_STEPS: Readonly<Record<string, Step>> = {
  lastName: 'identity',
  firstName: 'identity',
  consents: 'identity',
  subjects: 'subjects',
  levels: 'subjects',
  country: 'city',
  city: 'city',
};

/** Identity's rule for a name (`firstName`, `lastName`): 100 characters at most. */
export const NAME_MAX = 100;
/** Identity's rule for a city (ID-15): a letter, then letters, dashes, spaces, apostrophes or dots. */
export const CITY = /^[\p{L}\p{M}][\p{L}\p{M}\p{Pd} '’ʼ.]*$/u;
export const CITY_MAX = 100;

/** The city as Identity keeps it: spaces trimmed and folded into one. */
export function normalizedCity(city: string): string {
  return city.normalize('NFC').replace(/\s+/gu, ' ').trim();
}

/** `list` with `value` added, or taken out if it was there. */
export function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/**
 * What the screen sends: the teaching profile, and the new account's details
 * when one is created — names trimmed, the city as Identity keeps it.
 */
export function profileParts(
  form: ProfileForm,
  creating: boolean,
): { teaching: TeachingProfile; details: AccountDetails | null } {
  const teaching = {
    subjects: form.subjects,
    levels: form.levels,
    city: normalizedCity(form.city),
  };
  const details = creating
    ? {
        lastName: form.lastName.trim(),
        firstName: form.firstName.trim(),
        country: form.country,
        accepted: { terms: form.terms, privacy: form.privacy },
      }
    : null;
  return { teaching, details };
}
