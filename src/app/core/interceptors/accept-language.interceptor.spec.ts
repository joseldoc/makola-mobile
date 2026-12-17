import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { Language } from '@core/i18n';
import { provideApiEndpoints } from '@core/services/api-endpoints';
import { LanguageStore } from '@core/store/language/language.store';

import { acceptLanguageInterceptor } from './accept-language.interceptor';

describe('acceptLanguageInterceptor — the interface language, to @makola only', () => {
  const language = signal<Language>('fr');

  beforeEach(() => {
    language.set('fr');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([acceptLanguageInterceptor])),
        provideHttpClientTesting(),
        provideApiEndpoints({ identity: 'https://identity.test' }),
        { provide: LanguageStore, useValue: { language } },
      ],
    });
  });
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  const http = () => TestBed.inject(HttpClient);
  const backend = () => TestBed.inject(HttpTestingController);

  it('sends the interface language to Identity, and follows a change of language', () => {
    http().get('https://identity.test/v1/me').subscribe();
    expect(
      backend().expectOne('https://identity.test/v1/me').request.headers.get('Accept-Language'),
    ).toBe('fr');

    language.set('en');
    http().get('https://identity.test/v1/me').subscribe();
    expect(
      backend().expectOne('https://identity.test/v1/me').request.headers.get('Accept-Language'),
    ).toBe('en');
  });

  it('tells nothing to another address', () => {
    http().get('https://elsewhere.example/data').subscribe();
    http().get('https://identity.test.example/v1/me').subscribe();

    expect(
      backend().expectOne('https://elsewhere.example/data').request.headers.has('Accept-Language'),
    ).toBe(false);
    expect(
      backend()
        .expectOne('https://identity.test.example/v1/me')
        .request.headers.has('Accept-Language'),
    ).toBe(false);
  });

  it('keeps a language the caller set', () => {
    http()
      .get('https://identity.test/v1/me', { headers: { 'Accept-Language': 'en' } })
      .subscribe();
    expect(
      backend().expectOne('https://identity.test/v1/me').request.headers.get('Accept-Language'),
    ).toBe('en');
  });
});
