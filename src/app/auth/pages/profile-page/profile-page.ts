import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { FieldTree, FormField, form, submit, validate } from '@angular/forms/signals';
import { TranslocoPipe } from '@jsverse/transloco';

import { Level } from '@core/models/auth.model';
import { formatIdentifier } from '@core/models/identifier';
import {
  COUNTRIES,
  CountryCode,
  DEFAULT_COUNTRY,
  countryByCode,
  countryOfNumber,
} from '@core/models/country';
import { injectTranslate } from '@core/i18n/translate';
import { accountName } from '@core/models/session';
import { SessionStore } from '@core/store/session/session.store';
import { AppBarComponent } from '@shared/navigation/app-bar/app-bar';
import { TextFieldComponent } from '@shared/forms/text-field/text-field';
import { CheckboxComponent } from '@shared/forms/checkbox/checkbox';
import { RadioButtonComponent } from '@shared/forms/radio-button/radio-button';
import { FooterActionComponent } from '@shared/actions/footer-action/footer-action';

import { AuthFlowStore } from '../../state/auth.store';
import { injectFlowErrorText } from '../flow-error-text';
import { LEVELS, ProfileForm, SUBJECTS } from '../../models/auth.model';
import {
  ACCOUNT_STEPS,
  CITY,
  CITY_MAX,
  FIELD_STEPS,
  NAME_MAX,
  PROFILE_STEPS,
  Step,
  normalizedCity,
  profileParts,
  toggle,
} from '../../models/profile-form';

/**
 * Teacher profile container, mandatory after the code (US-P01). For an account
 * to create (no account for the contact): identity and documents, subjects,
 * city — the account is created at the end, then the profile saved. For an
 * account that exists (A-21: a parent becoming a teacher; a teacher whose
 * profile is missing): subjects and city — its name is already known. The
 * country comes from the phone number's calling code and is never asked again,
 * except for an email sign-up. A single signal form; each step only validates
 * its own fields, with Identity's rules, so that a refusal comes while typing.
 */
@Component({
  selector: 'app-profile-page',
  imports: [
    AppBarComponent,
    TextFieldComponent,
    CheckboxComponent,
    RadioButtonComponent,
    FooterActionComponent,
    FormField,
    TranslocoPipe,
  ],
  templateUrl: './profile-page.html',
  styleUrls: ['../auth-page.scss', './profile-page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfilePageComponent {
  protected readonly store = inject(AuthFlowStore);
  /** The flow's refusal, translated: the server's `detail` first. */
  protected readonly errorText = injectFlowErrorText();
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly t = injectTranslate();
  private readonly content = viewChild.required<ElementRef<HTMLElement>>('content');

  /** Read once: the steps do not change when the account gets created on the way. */
  protected readonly creating = this.store.registration() !== null && !this.session.signedIn();
  private readonly steps = this.creating ? ACCOUNT_STEPS : PROFILE_STEPS;
  /** A profile kept while a new code was asked for comes back on its last step. */
  private readonly draft = this.store.draft();

  protected readonly subjects = SUBJECTS;
  protected readonly levels = LEVELS;
  protected readonly countries = COUNTRIES;
  protected readonly step = signal(this.draft ? this.steps.length - 1 : 0);
  protected readonly stepName = computed(() => this.steps[this.step()]);
  protected readonly stepKey = computed(() => `auth.profile.steps.${this.stepName()}`);
  protected readonly position = computed(() => ({
    n: this.step() + 1,
    total: this.steps.length,
  }));
  protected readonly last = computed(() => this.step() === this.steps.length - 1);
  protected readonly scrolled = signal(false);
  /** The account already holds the parent role: the teacher role is added to it (A-21). */
  protected readonly keepsParentSpace = computed(() => this.session.hasRole('parent'));
  /** « I already have an account », but none uses this contact: these steps create one. */
  protected readonly noAccountYet = this.creating && this.store.intent() === 'sign-in';

  /** Account phone number → country. Absent for an email sign-up. */
  private readonly identifier = computed(
    () => this.session.session()?.identifier ?? this.store.identifier(),
  );
  protected readonly deducedCountry = computed(() => {
    const id = this.identifier();
    return id?.channel === 'phone' ? countryOfNumber(id.value) : undefined;
  });
  protected readonly phoneNumber = computed(() => {
    const id = this.identifier();
    return id ? formatIdentifier(id) : '';
  });

  protected readonly model = signal<ProfileForm>(
    this.draft ?? {
      lastName: '',
      firstName: '',
      terms: false,
      privacy: false,
      subjects: [],
      levels: [],
      city: '',
      country: this.deducedCountry()?.code ?? DEFAULT_COUNTRY,
    },
  );
  protected readonly form = form(this.model, (p) => {
    const name = (field: 'lastName' | 'firstName') =>
      validate(p[field], ({ value }) => {
        const v = value().trim();
        if (!this.creating || (v.length >= 2 && v.length <= NAME_MAX)) return null;
        const kind = v.length > NAME_MAX ? 'nameTooLong' : field;
        return { kind, message: this.t(`auth.profile.errors.${kind}`, { max: NAME_MAX }) };
      });
    name('lastName');
    name('firstName');
    validate(p.terms, ({ value }) => (this.creating && !value() ? { kind: 'terms' } : null));
    validate(p.privacy, ({ value }) => (this.creating && !value() ? { kind: 'privacy' } : null));
    validate(p.subjects, ({ value }) => (value().length ? null : { kind: 'subjects' }));
    validate(p.levels, ({ value }) => (value().length ? null : { kind: 'levels' }));
    validate(p.city, ({ value }) => {
      const city = normalizedCity(value());
      if (!city) return { kind: 'city', message: this.t('auth.profile.errors.city') };
      if (city.length > CITY_MAX || !CITY.test(city)) {
        return { kind: 'cityFormat', message: this.t('auth.profile.errors.cityFormat') };
      }
      return null;
    });
  });

  protected readonly country = computed(() => countryByCode(this.model().country));
  protected readonly selectedCity = computed(() => normalizedCity(this.model().city));

  /** « NKOUKA Joseph » — the name as it will appear on class lists. */
  protected readonly preview = computed(() => {
    const { lastName, firstName } = this.model();
    return accountName(firstName, lastName);
  });

  private readonly fieldsByStep = computed<Record<Step, FieldTree<unknown>[]>>(() => {
    const f = this.form;
    return {
      identity: [f.lastName, f.firstName, f.terms, f.privacy],
      subjects: [f.subjects, f.levels],
      city: [f.city, f.country],
    };
  });

  /** What is missing, said on the button. */
  protected readonly missing = computed(() => {
    if (this.store.busy()) return this.t('auth.profile.activating');
    const field = this.fieldsByStep()[this.stepName()].find((f) => f().invalid());
    const error = field?.().errors()[0];
    return error ? this.t(`auth.profile.missing.${error.kind}`) : '';
  });

  constructor() {
    // A field the server refused: back to its step, where its message makes sense.
    effect(() => {
      const field = this.store.errorField();
      const step = field ? FIELD_STEPS[field] : undefined;
      const index = step ? this.steps.indexOf(step) : -1;
      if (index >= 0) untracked(() => this.goTo(index));
    });
  }

  protected hasSubject(value: string): boolean {
    return this.model().subjects.includes(value);
  }

  protected hasLevel(value: Level): boolean {
    return this.model().levels.includes(value);
  }

  protected toggleSubject(value: string): void {
    this.form.subjects().value.update((list) => toggle(list, value));
  }

  protected toggleLevel(value: Level): void {
    this.form.levels().value.update((list) => toggle(list, value));
  }

  protected accept(document: 'terms' | 'privacy', accepted: boolean): void {
    this.form[document]().value.set(accepted);
  }

  protected chooseCity(city: string): void {
    this.form.city().value.set(city);
  }

  protected chooseCountry(code: CountryCode): void {
    this.form.country().value.set(code);
  }

  protected onScroll(event: Event): void {
    this.scrolled.set((event.currentTarget as HTMLElement).scrollTop > 0);
  }

  protected next(event?: Event): void {
    event?.preventDefault();
    if (this.missing()) return;
    if (this.last()) this.activate();
    else this.goTo(this.step() + 1);
  }

  protected previous(): void {
    if (this.step() > 0) this.goTo(this.step() - 1);
  }

  /** The registration expired: a new code, the profile typed kept for when it comes back. */
  protected async newCode(): Promise<void> {
    if (await this.store.restartSignUp(this.model())) {
      void this.router.navigateByUrl('/auth/code', { replaceUrl: true });
    }
  }

  private goTo(step: number): void {
    this.step.set(step);
    this.content().nativeElement.scrollTop = 0;
    this.scrolled.set(false);
  }

  private activate(): void {
    void submit(this.form, async () => {
      const { teaching, details } = profileParts(this.model(), this.creating);
      if (await this.store.completeProfile(teaching, details)) {
        void this.router.navigateByUrl('/classroom', { replaceUrl: true });
      }
      return undefined;
    });
  }
}
