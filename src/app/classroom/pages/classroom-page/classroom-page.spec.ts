import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';

import { provideI18n } from '@core/i18n';
import { Session } from '@core/models/auth.model';
import { LanguageStore } from '@core/store/language/language.store';
import { provideMockAuth } from '@core/services/provide-mock-auth';
import { SessionStore } from '@core/store/session/session.store';
import { restoreSession, seedSession, storedRecord } from '@core/testing/session';
import { ThemeStore } from '@core/store/theme/theme.store';
import {
  AccountSheetComponent,
  AccountSheetEvent,
} from '@shared/account/account-sheet/account-sheet';
import { AccountSheetActions } from '@shared/account/enums/account-sheet-actions.enum';

import { AssignmentStore } from '../../../assignment/state/assignment.store';
import { GradeEntryStore } from '../../../grade-entry/state/grade-entry.store';
import { ClassroomStore } from '../../state/classroom.store';

import { ClassroomPageComponent } from './classroom-page';

describe('ClassroomPageComponent — assignment rows', () => {
  let fixture: ComponentFixture<ClassroomPageComponent>;

  const rows = () =>
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('app-list-row'));

  beforeEach(async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideI18n(), provideMockAuth()],
    });
    fixture = TestBed.createComponent(ClassroomPageComponent);
    await fixture.whenStable();
  });

  afterEach(() => localStorage.clear());

  it('labels the value of each assignment as the class average (RM-11 as amended)', () => {
    const first = rows()[0];
    expect(first.querySelector('.tertiary')!.textContent!.trim()).toBe('Class average');
    expect(first.querySelector('.value')!.textContent!.trim()).toBe('12.4');
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('not calculated');
  });

  it('never ranks: no assignment row says rank or position', () => {
    const text = (fixture.nativeElement as HTMLElement).textContent!.toLowerCase();
    for (const word of ['rank', 'position', 'quartile', 'above', 'below the class']) {
      expect(text).not.toContain(word);
    }
  });
});

describe('ClassroomPageComponent — report card notice (US-P09)', () => {
  let fixture: ComponentFixture<ClassroomPageComponent>;

  const notice = () =>
    (fixture.nativeElement as HTMLElement)
      .querySelector('.report-card')!
      .textContent!.replace(/\u00a0/g, ' ')
      .trim();

  beforeEach(async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideI18n(), provideMockAuth()],
    });
    fixture = TestBed.createComponent(ClassroomPageComponent);
    TestBed.inject(ClassroomStore).setView(2);
    await fixture.whenStable();
  });

  afterEach(() => localStorage.clear());

  it('takes the term and its closing date from the class, in the interface language', async () => {
    expect(notice()).toContain(
      'The term 2 report card will be available once the term closes, on 27 March 2026.',
    );

    await TestBed.inject(LanguageStore).setLanguage('fr');
    await fixture.whenStable();
    expect(notice()).toContain(
      'Le bulletin du trimestre 2 sera disponible après sa clôture, le 27 mars 2026.',
    );
  });

  it('states the limit: the class average per subject, and no rank (RM-11 as amended)', () => {
    expect(notice()).toContain('the class average beside the student');
    expect(notice()).toMatch(/no rank\.$/);
  });
});

describe('ClassroomPageComponent — the bar keeps the feature, the account sheet the account (8 November 2026)', () => {
  const identifier = { channel: 'phone', value: '+242066123456' } as const;
  let fixture: ComponentFixture<ClassroomPageComponent>;
  let navigateByUrl: ReturnType<typeof vi.fn>;

  async function open(stored: Session): Promise<void> {
    TestBed.resetTestingModule();
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideI18n(), provideMockAuth()],
    });
    seedSession(stored);
    await restoreSession();
    navigateByUrl = vi.fn().mockResolvedValue(true);
    TestBed.inject(Router).navigateByUrl = navigateByUrl as unknown as Router['navigateByUrl'];
    fixture = TestBed.createComponent(ClassroomPageComponent);
    await fixture.whenStable();
  }

  const root = () => fixture.nativeElement as HTMLElement;
  const barLabels = () =>
    Array.from(root().querySelectorAll<HTMLButtonElement>('app-bar-target button')).map((b) =>
      b.getAttribute('aria-label'),
    );
  const accountButton = () =>
    root().querySelector<HTMLButtonElement>('app-bar app-account-button button')!;
  const sheet = () => fixture.debugElement.query(By.directive(AccountSheetComponent));
  const rowLabels = () =>
    Array.from(root().querySelectorAll('app-account-sheet .row .label')).map((l) =>
      l.textContent!.trim(),
    );
  const emit = (event: AccountSheetEvent) =>
    (sheet().componentInstance as AccountSheetComponent).sheetAction.emit(event);
  const session = () => TestBed.inject(SessionStore);

  async function openSheet(): Promise<void> {
    accountButton().click();
    await fixture.whenStable();
    expect(sheet()).toBeTruthy();
  }

  const teacherOnly: Session = {
    id: 'a1',
    identifier,
    name: 'NKOUKA Joseph',
    activeRole: 'teacher',
    roles: { teacher: 'ready' },
  };
  const twoRoles: Session = { ...teacherOnly, roles: { teacher: 'ready', parent: 'ready' } };

  afterEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-mk-theme');
  });

  it('the bar carries the class actions only, with one role or two — never space nor sign out', async () => {
    await open(teacherOnly);
    expect(barLabels()).toEqual(['Change class', 'Search']);

    await open(twoRoles);
    expect(barLabels()).toEqual(['Change class', 'Search']);
  });

  it('the account button shows the account’s initials, at the end of the bar', async () => {
    await open(twoRoles);

    expect(accountButton().getAttribute('aria-label')).toBe('Your account');
    expect(accountButton().textContent!.trim()).toBe('NJ');
    const bar = root().querySelector('app-bar .app-bar')!;
    expect(bar.lastElementChild!.tagName.toLowerCase()).toBe('app-account-button');
    expect(sheet()).toBeNull();
  });

  it('teacher only: the sheet offers no other space', async () => {
    await open(teacherOnly);
    await openSheet();

    expect(rowLabels()).toEqual([
      'Join with an invitation code',
      'Language',
      'Appearance',
      'Sign out',
    ]);
  });

  it('two roles: the sheet offers the parent space, first', async () => {
    await open(twoRoles);
    await openSheet();

    expect(rowLabels()).toEqual([
      'Parent space',
      'Join with an invitation code',
      'Language',
      'Appearance',
      'Sign out',
    ]);
  });

  it('SwitchSpace: shows the parent space, kept for the next launch; the sheet closes', async () => {
    await open(twoRoles);
    await openSheet();

    emit({ action: AccountSheetActions.SwitchSpace, role: 'parent' });
    await fixture.whenStable();

    expect(session().activeRole()).toBe('parent');
    expect(storedRecord()?.activeRole).toBe('parent');
    expect(navigateByUrl).toHaveBeenCalledWith('/parent-feed', { replaceUrl: true });
    expect(sheet()).toBeNull();
  });

  it('SwitchSpace: the parent alerts first when they are still to set', async () => {
    await open({ ...teacherOnly, roles: { teacher: 'ready', parent: 'setup' } });
    await openSheet();

    emit({ action: AccountSheetActions.SwitchSpace, role: 'parent' });

    expect(navigateByUrl).toHaveBeenCalledWith('/auth/alerts', { replaceUrl: true });
  });

  it('JoinInvitation: the invitation flow opens to the account, the session stays (A-23)', async () => {
    await open(teacherOnly);
    await openSheet();

    emit({ action: AccountSheetActions.JoinInvitation });
    await fixture.whenStable();

    expect(navigateByUrl).toHaveBeenCalledWith('/auth/join');
    expect(session().signedIn()).toBe(true);
    expect(sheet()).toBeNull();
  });

  it('ChangeLanguage: the interface changes at once, the sheet stays open', async () => {
    await open(teacherOnly);
    await openSheet();

    emit({ action: AccountSheetActions.ChangeLanguage, language: 'fr' });
    await fixture.whenStable();
    await TestBed.inject(LanguageStore).setLanguage('fr');
    await fixture.whenStable();

    expect(TestBed.inject(LanguageStore).language()).toBe('fr');
    expect(sheet()).toBeTruthy();
    expect(barLabels()).toEqual(['Changer de classe', 'Rechercher']);
    expect(rowLabels()).toContain('Se déconnecter');
  });

  it('ChangeAppearance: the theme changes at once and is kept; the sheet stays open', async () => {
    await open(teacherOnly);
    await openSheet();

    emit({ action: AccountSheetActions.ChangeAppearance, appearance: 'dark' });
    await fixture.whenStable();

    expect(TestBed.inject(ThemeStore).appearance()).toBe('dark');
    expect(localStorage.getItem('mk.appearance')).toBe('dark');
    expect(document.documentElement.getAttribute('data-mk-theme')).toBe('sombre');
    expect(sheet()).toBeTruthy();

    emit({ action: AccountSheetActions.ChangeAppearance, appearance: 'light' });
    await fixture.whenStable();
    expect(document.documentElement.hasAttribute('data-mk-theme')).toBe(false);
  });

  it('SignOut: every role at once, back to the welcome screen', async () => {
    await open(twoRoles);
    await openSheet();

    emit({ action: AccountSheetActions.SignOut });

    expect(session().signedIn()).toBe(false);
    expect(navigateByUrl).toHaveBeenCalledWith('/auth', { replaceUrl: true });
  });

  it('Close: the sheet closes, nothing else changes', async () => {
    await open(twoRoles);
    await openSheet();

    emit({ action: AccountSheetActions.Close });
    await fixture.whenStable();

    expect(sheet()).toBeNull();
    expect(session().activeRole()).toBe('teacher');
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('search still opens the students view', async () => {
    await open(twoRoles);

    root().querySelector<HTMLButtonElement>('app-bar-target button[aria-label="Search"]')!.click();
    await fixture.whenStable();

    expect(root().querySelector('app-search-field')).toBeTruthy();
    expect(navigateByUrl).not.toHaveBeenCalled();
  });
});

describe('ClassroomPageComponent — a university class has semesters (RM-02, A-12)', () => {
  let fixture: ComponentFixture<ClassroomPageComponent>;

  const root = () => fixture.nativeElement as HTMLElement;
  const clean = (text: string | null | undefined) => (text ?? '').replace(/\u00a0/g, ' ').trim();
  const bar = (part: string) => clean(root().querySelector(`app-bar .${part}`)?.textContent);
  const press = (label: string) =>
    Array.from(root().querySelectorAll<HTMLButtonElement>('app-bar-target button'))
      .find((b) => b.getAttribute('aria-label') === label)!
      .click();
  const store = () => TestBed.inject(ClassroomStore);

  beforeEach(async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideI18n(), provideMockAuth()],
    });
    TestBed.inject(Router).navigate = vi.fn().mockResolvedValue(true);
    fixture = TestBed.createComponent(ClassroomPageComponent);
    await fixture.whenStable();
  });

  afterEach(() => localStorage.clear());

  it('4ème B shows its term; « Change class » shows the university class and its semester', async () => {
    expect(bar('title')).toBe('4ème B · Maths');
    expect(bar('subtitle')).toBe('Lycée Chaminade · Term 2');

    press('Change class');
    await fixture.whenStable();

    expect(bar('title')).toBe('L1 Mathématiques · Analyse');
    expect(bar('subtitle')).toBe('Université du Djoué · Semester 2');

    await TestBed.inject(LanguageStore).setLanguage('fr');
    await fixture.whenStable();
    expect(bar('subtitle')).toBe('Université du Djoué · Semestre 2');

    press('Changer de classe');
    await fixture.whenStable();
    expect(bar('subtitle')).toBe('Lycée Chaminade · Trimestre 2');
  });

  it('students: a semester average, in danger under the pass mark of 20 only', async () => {
    store().nextClassroom();
    store().setView(1);
    await fixture.whenStable();

    const rows = Array.from(root().querySelectorAll('app-list-row'));
    expect(clean(rows[0].querySelector('.secondary')?.textContent)).toBe('Semester average');
    const tones = rows.map((r) => r.querySelector<HTMLElement>('.value')!.style.color);
    // ELENGA 9.6 and MAKAYA 7.85 are under 10 out of 20.
    expect(tones).toEqual([
      'var(--mk-text)',
      'var(--mk-refus)',
      'var(--mk-text)',
      'var(--mk-refus)',
      'var(--mk-text)',
    ]);

    await TestBed.inject(LanguageStore).setLanguage('fr');
    await fixture.whenStable();
    expect(clean(root().querySelector('app-list-row .secondary')?.textContent)).toBe(
      'Moyenne du semestre',
    );
  });

  it('report card: the semester and its closing date, in both languages', async () => {
    store().nextClassroom();
    store().setView(2);
    await fixture.whenStable();
    const notice = () => clean(root().querySelector('.report-card')?.textContent);

    expect(notice()).toContain(
      'The semester 2 report card will be available once the semester closes, on 12 June 2026.',
    );
    await TestBed.inject(LanguageStore).setLanguage('fr');
    await fixture.whenStable();
    expect(notice()).toContain(
      'Le bulletin du semestre 2 sera disponible après sa clôture, le 12 juin 2026.',
    );
  });

  it('the new assignment sheet opens on the calendar of the class shown', async () => {
    store().nextClassroom();
    await fixture.whenStable();

    press('Change class');
    press('Change class');
    // Back on L1 Mathématiques after a full turn.
    expect(store().current().name).toBe('L1 Mathématiques');

    root().querySelector<HTMLButtonElement>('app-footer-action button')!.click();
    const sheet = TestBed.inject(AssignmentStore);
    expect(sheet.classroom()).toBe('L1 Mathématiques');
    expect(sheet.currentDate().message.key).toBe('assignment.date.inPeriod.semester');
    sheet.nextDate();
    expect(sheet.currentDate().message.key).toBe('assignment.date.afterLastClose.semester');
    sheet.nextDate();
    expect(sheet.currentDate().state).toBe('error');
    sheet.setTitle('Partiel n°1');
    expect(sheet.titleMessage()?.key).toBe('assignment.titleErrors.duplicate.semester');
  });

  it('a row opens the grade entry of that assignment, on its scale', async () => {
    store().nextClassroom();
    await fixture.whenStable();

    root().querySelectorAll<HTMLElement>('app-list-row .list-row')[1].click();
    const entry = TestBed.inject(GradeEntryStore);
    expect(entry.assignment()).toBe('TD n°4');
    expect(entry.classroom()).toBe('L1 Mathématiques');
    expect(entry.scale()).toBe(10);
    expect(entry.names()).toHaveLength(5);
    expect(entry.entered()).toBe(0);
  });
});

describe('ClassroomPageComponent — a student row opens the student’s page (US-P08)', () => {
  let fixture: ComponentFixture<ClassroomPageComponent>;
  const root = () => fixture.nativeElement as HTMLElement;
  const store = () => TestBed.inject(ClassroomStore);

  beforeEach(async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideI18n(), provideMockAuth()],
    });
    fixture = TestBed.createComponent(ClassroomPageComponent);
    await fixture.whenStable();
  });

  afterEach(() => localStorage.clear());

  it('in 4ème B: the class and the student are in the address', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    store().setView(1);
    await fixture.whenStable();

    root().querySelectorAll<HTMLElement>('app-list-row .list-row')[0].click();
    expect(navigate).toHaveBeenCalledWith(['/student', '4b-maths', 'ilunga-marie']);
  });

  it('in L1, after a search: the row tapped, not its index in the class', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    store().nextClassroom();
    store().setView(1);
    store().setSearch('makaya');
    await fixture.whenStable();

    root().querySelector<HTMLElement>('app-list-row .list-row')!.click();
    expect(navigate).toHaveBeenCalledWith(['/student', 'l1-maths', 'makaya-prince']);
  });
});
