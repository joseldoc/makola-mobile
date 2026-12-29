import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import { FormField, form, submit, validate } from '@angular/forms/signals';
import { TranslocoPipe } from '@jsverse/transloco';

import { Channel, Identifier, Intent } from '@core/models/auth.model';
import { emailIdentifier, phoneIdentifier } from '@core/models/identifier';
import {
  COUNTRIES,
  CountryCode,
  DEFAULT_COUNTRY,
  countryByCode,
  countryOfNumber,
} from '@core/models/country';
import { injectTranslate } from '@core/i18n/translate';
import { TextFieldComponent } from '@shared/forms/text-field/text-field';
import { KeypadComponent } from '@shared/forms/keypad/keypad';
import { FooterActionComponent } from '@shared/actions/footer-action/footer-action';

import {
  AuthBannerComponent,
  CountrySheetComponent,
  CountrySheetEvent,
  PhoneFieldComponent,
} from '../../components';
import { CountrySheetActions } from '../../enums/country-sheet-actions.enum';
import { ContactNext } from '../../models/auth.model';
import { AuthFlowStore } from '../../state/auth.store';
import { injectFlowErrorText } from '../flow-error-text';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** The parental consents when the server asks for some (RI-20), else the code. */
const NEXT_ROUTES: Record<ContactNext, string> = {
  consents: '/auth/invitation/consents',
  code: '/auth/code',
};

/**
 * "Identifier" step container (@makola mock-up 24c). Phone by default, typed on
 * the dedicated keypad; email stays possible (US-P01) with the system keyboard.
 * Signal form; the server's refusal shows under the field.
 *
 * A signed-in account joining an invitation (A-23) finds its own contact
 * already entered: the acceptance is made for the account of that contact.
 */
@Component({
  selector: 'app-identifier-page',
  imports: [
    AuthBannerComponent,
    PhoneFieldComponent,
    CountrySheetComponent,
    TextFieldComponent,
    KeypadComponent,
    FooterActionComponent,
    FormField,
    TranslocoPipe,
  ],
  templateUrl: './identifier-page.html',
  styleUrls: ['../auth-page.scss'],
  host: { '(document:keydown)': 'onKey($event)' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IdentifierPageComponent implements OnInit {
  /** Provided by the route (`data`). */
  readonly intent = input.required<Intent>();

  protected readonly store = inject(AuthFlowStore);
  /** The flow's refusal, translated: the server's `detail` first. */
  protected readonly errorText = injectFlowErrorText();
  private readonly router = inject(Router);
  private readonly t = injectTranslate();

  protected readonly channel = signal<Channel>('phone');
  /** The calling code sets the account's country — never asked again in the profile. */
  protected readonly countries = COUNTRIES;
  protected readonly countryCode = signal<CountryCode>(DEFAULT_COUNTRY);
  protected readonly country = computed(() => countryByCode(this.countryCode()));
  protected readonly choosingCountry = signal(false);

  /** Translation root of the banner: `auth.identifier.<intent>.<channel>`. */
  protected readonly textsKey = computed(
    () => `auth.identifier.${this.intent()}.${this.channel()}`,
  );
  protected readonly role = computed(() => (this.intent() === 'invitation' ? 'parent' : 'school'));
  /**
   * An invitation may ask for parental consents before the code (RI-20): its
   * button continues rather than promising the code at once.
   */
  protected readonly actionLabel = computed(() =>
    this.t(this.intent() === 'invitation' ? 'common.continue' : 'auth.identifier.getCode'),
  );

  private readonly model = signal({ value: '' });
  protected readonly form = form(this.model, (p) => {
    validate(p.value, ({ value }) => {
      const v = value().trim();
      if (this.channel() === 'phone') {
        const country = this.country();
        if (!v) return { kind: 'required', message: this.t('auth.identifier.phoneRequired') };
        if (v.length < country.length) return { kind: 'incomplete', message: '' };
        if (!country.mobile.test(v)) {
          return {
            kind: 'format',
            message: this.t('auth.identifier.phoneFormat', {
              code: country.callingCode,
              prefixes: country.prefixes,
            }),
          };
        }
        return null;
      }
      if (!v) return { kind: 'required', message: this.t('auth.identifier.emailRequired') };
      if (!EMAIL.test(v)) return { kind: 'format', message: this.t('auth.identifier.emailFormat') };
      return null;
    });
  });

  protected readonly digits = computed(() => this.model().value);

  /** Hint under the phone field: progress, then the refusal if there is one. */
  protected readonly hint = computed(() => {
    const serverError = this.errorText();
    if (serverError) return serverError;
    const error = this.form.value().errors()[0];
    if (error?.kind === 'format') return error.message ?? '';
    const length = this.country().length;
    const n = this.digits().length;
    if (n === length) return this.t('auth.identifier.phoneComplete');
    return this.t('auth.identifier.phoneProgress', { count: n, total: length });
  });
  protected readonly hintIsError = computed(
    () => !!this.store.error() || this.form.value().errors()[0]?.kind === 'format',
  );

  /** The button says what is missing — never a greyed-out "Get the code". */
  protected readonly missing = computed(() => {
    if (this.store.busy()) {
      return this.t(
        this.intent() === 'invitation'
          ? 'auth.identifier.checkingInvitation'
          : 'auth.identifier.sending',
      );
    }
    const error = this.form.value().errors()[0];
    if (!error) return '';
    if (this.channel() === 'phone') {
      const left = this.country().length - this.digits().length;
      if (error.kind === 'required') return this.t('auth.identifier.missingPhone');
      if (error.kind === 'incomplete') return this.t('auth.identifier.digitsLeft', { count: left });
      return this.t('auth.identifier.fixPhone');
    }
    return this.t(
      error.kind === 'required' ? 'auth.identifier.missingEmail' : 'auth.identifier.fixEmail',
    );
  });

  /**
   * The value last sent. A refusal decided on the spot (another contact while
   * signed in, A-23) comes before the effect of the last keystroke: that effect
   * must not wipe it — only a new input does.
   */
  private submitted: string | null = null;

  constructor() {
    // Any new input clears the previous refusal.
    effect(() => {
      const { value } = this.model();
      untracked(() => {
        if (value !== this.submitted) this.store.clearError();
      });
    });
  }

  ngOnInit(): void {
    // A sign-up handed over to the sign-in (A-21) keeps its contact and its message.
    const carried = this.store.start(this.intent());
    const own = this.intent() === 'invitation' ? this.store.joiningContact() : null;
    const prefilled = carried ?? own;
    if (prefilled) this.prefill(prefilled);
  }

  /**
   * A contact already known, as if typed: the parent only confirms it (A-23),
   * the teacher sends it again (A-21). Not a new input: a message carried with it stays.
   */
  private prefill(identifier: Identifier): void {
    if (identifier.channel === 'email') {
      this.channel.set('email');
      this.submitted = identifier.value;
      this.model.set({ value: identifier.value });
      return;
    }
    const country = countryOfNumber(identifier.value);
    if (!country) return;
    this.countryCode.set(country.code);
    const digits = identifier.value.slice(1 + country.callingCode.length);
    this.submitted = digits;
    this.model.set({ value: digits });
  }

  protected digit(d: string): void {
    if (this.channel() !== 'phone' || this.store.busy()) return;
    const length = this.country().length;
    this.form.value().value.update((v) => (v.length < length ? v + d : v));
  }

  protected erase(): void {
    if (this.channel() !== 'phone' || this.store.busy()) return;
    this.form.value().value.update((v) => v.slice(0, -1));
  }

  /** The calling-code sheet's single event: this page decides what each action does. */
  protected onCountrySheet(event: CountrySheetEvent): void {
    switch (event.action) {
      case CountrySheetActions.Choose:
        this.chooseCountry(event.country);
        return;
      case CountrySheetActions.Close:
        this.choosingCountry.set(false);
        return;
    }
  }

  private chooseCountry(code: CountryCode): void {
    this.countryCode.set(code);
    this.choosingCountry.set(false);
    // Lengths differ from one country to another: keep what fits.
    const length = this.country().length;
    this.form.value().value.update((v) => v.slice(0, length));
  }

  protected switchChannel(): void {
    this.channel.update((c) => (c === 'phone' ? 'email' : 'phone'));
    this.form().reset({ value: '' });
  }

  /** Physical keyboard (web, tablet with keyboard) for the number. */
  protected onKey(event: KeyboardEvent): void {
    if (this.channel() !== 'phone' || this.choosingCountry()) return;
    if (/^\d$/.test(event.key)) this.digit(event.key);
    else if (event.key === 'Backspace') this.erase();
    else if (event.key === 'Enter') this.send();
  }

  protected send(event?: Event): void {
    event?.preventDefault();
    void submit(this.form, async () => {
      const value = this.model().value;
      this.submitted = value;
      const identifier =
        this.channel() === 'phone'
          ? phoneIdentifier(this.country(), value)
          : emailIdentifier(value);
      const next = await this.store.submitContact(identifier);
      if (next) void this.router.navigateByUrl(NEXT_ROUTES[next]);
      return undefined;
    });
  }

  protected goBack(): void {
    void this.router.navigateByUrl(
      this.intent() === 'invitation' ? '/auth/invitation/child' : '/auth',
    );
  }
}
