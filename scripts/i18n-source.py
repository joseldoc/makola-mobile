# Source of the interface texts, one entry per key: (English, French).
# Generates src/i18n/en.json and src/i18n/fr.json — both always hold the same keys.
#   python3 scripts/i18n-source.py
# Voice (@makola content rules): plain and factual, "you" ("vous"), never playful,
# never "we"; a message always says what the user can do and states the limits.
#
# Typography (text review of 7 November 2026):
# - English: British spelling (recognised, revise), like the en-GB dates and
#   Kenya; sentence case; curly quotes around a quoted value; no contractions.
# - French: guillemets « » ; a non-breaking space (U+00A0) before : ; ? ! and
#   inside « » — added by `fr_typography()` when the JSON is written, so the
#   source keeps ordinary spaces and the rule cannot be forgotten; « n° 3 » ;
#   hours « 19:00 », as in the design system mock-ups.
# - Both: straight apostrophe ('), as in the design system and in the data typed
#   by teachers (N'GUESSAN) — never the curly one; figures for counts
#   ("6 digits", « 6 chiffres »); a non-breaking space written as \u00a0 between
#   a number and its unit ("45 s", "2 min") or a symbol ("2 / 6").
#
# Glossary (en / fr) — one object, one name, everywhere:
#   teacher / professeur (never « enseignant ») · student / élève · parent / parent
#   school / établissement (never « école ») · class / classe · subject / matière
#   assignment / devoir · test / contrôle (an announced test) · grade / note
#   scale / barème · coefficient, "coef 2" / coefficient, « coef 2 »
#   average / moyenne · class average / moyenne de la classe · rank / rang
#   pass mark / moyenne de passage (half the scale) · closing / clôture
#   term / trimestre (primary to upper secondary) · semester / semestre (university, RM-02)
#   period / période — the word of the code, never shown: the screens name a term or a semester
#   report card / bulletin · grade entry, enter / saisie, saisir · feed / fil
#   alert / alerte · link / rattachement · invitation code / code d'invitation
#   consent / consentement · space / espace · calling code / indicatif
#   school management / direction · offline / hors ligne · network / réseau
#   appearance / apparence · system / système · light / clair · dark / sombre
#   (the dark mode, 9 November 2026: the phone's setting by default, or a choice)
import json, os, re

T = {
  "common": {
    "back": ("Back", "Retour"),
    "close": ("Close", "Fermer"),
    "clear": ("Clear", "Effacer"),
    "continue": ("Continue", "Continuer"),
    "search": ("Search", "Rechercher"),
    "signOut": ("Sign out", "Se déconnecter"),
  },
  # The period of a class follows its level (RM-02, `periodSplit`): every text that
  # names it has one sentence per kind, `<key>.term` and `<key>.semester`.
  # Non-breaking space: the number never wraps away from its word ("Term / 2"),
  # e.g. in an app-bar subtitle narrowed by a third action (ID-02).
  "period": {
    "term": ("Term\u00a0{{n}}", "Trimestre\u00a0{{n}}"),
    "semester": ("Semester\u00a0{{n}}", "Semestre\u00a0{{n}}"),
  },
  "language": {"label": ("Language", "Langue")},
  # Dark mode (9 November 2026): beside the language — account sheet, welcome,
  # onboarding. Short labels: three segments must fit beside the language at 360 dp.
  # "System" follows the phone's setting, and is the default.
  "appearance": {
    "label": ("Appearance", "Apparence"),
    "system": ("System", "Système"),
    "light": ("Light", "Clair"),
    "dark": ("Dark", "Sombre"),
  },
  # Row of the account sheet towards the account's other space (RM-19, ID-02), shown
  # only when it holds both roles — an app-bar action until 8 November 2026.
  "spaces": {
    "teacher": ("Teacher space", "Espace professeur"),
    "parent": ("Parent space", "Espace parent"),
  },
  # Account sheet (8 November 2026), opened by the account button of each space's home:
  # what concerns the account, not the space shown.
  "account": {
    "open": ("Your account", "Votre compte"),
    "spaceDetail": {
      "teacher": ("Your classes and grade entry.", "Vos classes et la saisie des notes."),
      "parent": ("The grades of the children you follow.", "Les notes des enfants que vous suivez."),
    },
    # A-23: in both spaces — a parent invited for a second child, or by a second
    # teacher, needs it as much as a teacher. States the limit (A-19: one subject).
    "join": ("Join with an invitation code", "Rejoindre avec un code d'invitation"),
    "joinDetail": ("The code a teacher sent you, to follow a child in their subject.",
                   "Le code envoyé par un professeur, pour suivre un enfant dans sa matière."),
    # Shown only with two roles: signing out closes both spaces at once.
    "signOutAll": ("Closes both spaces on this phone.", "Ferme les deux espaces sur ce téléphone."),
  },
  "network": {
    "offline": ("Offline · you can keep entering grades; they will be sent when the network is back.",
                "Hors ligne · la saisie fonctionne ; les notes partiront au retour du réseau."),
    "offlinePending": ("Offline · entries waiting to be sent: {{count}}. You can keep entering grades.",
                       "Hors ligne · saisies en attente d'envoi : {{count}}. Vous pouvez continuer la saisie."),
    "synced": ("Everything is synced.", "Tout est synchronisé."),
  },
  # Refusals every server call shares (HTTP foundation, `refusalMessage`). Shown
  # only when the server gave no `detail` of its own — its `detail` comes first,
  # already in the interface language. A route's own codes get their texts with
  # its adapter. {{time}}: when the server allows a new try (`Retry-After`),
  # « 14:05 ». Nothing is retried by itself: each text says what to do.
  "refusal": {
    "network": ("Offline · this action needs the network. Try again when it is back.",
                "Hors ligne · cette action demande le réseau. Réessayez à son retour."),
    "tooManyRequests": {
      "at": ("Too many requests in a short time. Try again at {{time}}.",
             "Trop de demandes en peu de temps. Réessayez à {{time}}."),
      "later": ("Too many requests in a short time. Try again in a few minutes.",
                "Trop de demandes en peu de temps. Réessayez dans quelques minutes."),
    },
    # 30 failed invitation codes from one network in an hour (Identity §10).
    "tooManyAttempts": {
      "at": ("Too many attempts from this network. Try again at {{time}}.",
             "Trop d'essais depuis ce réseau. Réessayez à {{time}}."),
      "later": ("Too many attempts from this network. Try again in a few minutes.",
                "Trop d'essais depuis ce réseau. Réessayez dans quelques minutes."),
    },
    # The provider refused the message or did not answer: trying again sends a new code.
    "deliveryFailed": ("The message could not be sent. Try again in a moment: a new code will be sent.",
                       "Le message n'a pas pu partir. Réessayez dans un instant : un nouveau code partira."),
    "unknown": ("This action did not go through. Try again in a moment.",
                "Cette action n'a pas abouti. Réessayez dans un instant."),
    # The end of a session (issue #21): a renewal refused for good, shown on the
    # welcome screen. Identity's own `detail` comes first; these texts follow its
    # messages (messages*.properties) for when it gives none. `sessionExpired` is
    # also the text of a session end without a code of its own.
    "sessionExpired": ("Your session has ended. Sign in again with a new code.",
                       "Votre session a pris fin. Reconnectez-vous avec un nouveau code."),
    "accountSuspended": ("This account is suspended. Contact @makola support.",
                         "Ce compte est suspendu. Contactez le support @makola."),
    "accountClosed": ("This account is closed: it can no longer be used.",
                      "Ce compte est clos : il ne sert plus."),
    "accountClosurePending": ("This account is being closed: it can no longer be used until the closure takes effect. Contact @makola support to cancel it.",
                              "La clôture de ce compte est en cours : il ne sert plus jusqu'à son échéance. Contactez le support @makola pour l'annuler."),
  },
  "keypad": {
    "absent": ("Absent", "Absent"),
    "ungraded": ("Not graded", "Non noté"),
    "backspace": ("Erase", "Effacer"),
  },
  "progressDots": {"position": ("{{current}} of {{total}}", "{{current}} sur {{total}}")},
  "countries": {
    "CG": ("Republic of the Congo", "République du Congo"),
    "KE": ("Kenya", "Kenya"),
  },
  "subjects": {
    "maths": ("Mathematics", "Mathématiques"),
    "physics": ("Physics and chemistry", "Physique-chimie"),
    "biology": ("Life and Earth sciences", "Sciences de la vie et de la Terre"),
    "french": ("French", "Français"),
    "english": ("English", "Anglais"),
    "history": ("History and geography", "Histoire-géographie"),
    "philosophy": ("Philosophy", "Philosophie"),
    "sport": ("Physical education", "Éducation physique et sportive"),
  },
  "levels": {
    "primary": ("Primary", "Primaire"),
    # British / international terms (ISCED), not the American "middle / high school".
    "middle": ("Lower secondary", "Collège"),
    "high": ("Upper secondary", "Lycée"),
    "university": ("University", "Université"),
    "terms": ("Terms", "Trimestres"),
    "semesters": ("Semesters", "Semestres"),
  },
  "onboarding": {
    "screen": ("screen", "écran"),
    "skip": ("Skip", "Passer"),
    "next": ("Next", "Suivant"),
    "start": ("Get started", "Commencer"),
    "dotsLabel": ("Onboarding screens", "Écrans de présentation"),
    "slides": {
      "classrooms": {
        "kicker": ("The teacher's gradebook", "Le carnet de notes du professeur"),
        "title": ("Your classes, sorted by school", "Vos classes, rangées par établissement"),
        # The grade entry screen does not show the school: the text says where it is shown.
        "text": ("Each class belongs to a school, named at the top of the class screen: two schools never get mixed up.",
                 "Chaque classe appartient à un établissement, dont le nom figure en tête de l'écran de la classe : deux établissements ne se mélangent jamais."),
      },
      "offline": {
        "kicker": ("Offline", "Hors ligne"),
        "title": ("Grade entry carries on without a network", "La saisie continue sans réseau"),
        "text": ("Grades are saved on the phone and sent when the network is back. A banner always tells you how many entries are waiting.",
                 "Les notes sont enregistrées sur le téléphone et partent au retour du réseau. Un bandeau vous dit toujours combien de saisies attendent."),
      },
      "parents": {
        "kicker": ("Parents", "Parents"),
        "title": ("Each parent follows their child", "Chaque parent suit son enfant"),
        # RM-12 (SMS by default, email by choice) and A-19 (the inviting teacher's subject only).
        "text": ("You invite a parent with a 6-digit code, sent by SMS or email. They see their child's grades in your subject, never those of other students.",
                 "Vous invitez un parent par un code à 6\u00a0chiffres, envoyé par SMS ou par email. Il voit les notes de son enfant dans votre matière, jamais celles des autres élèves."),
      },
      "reportCards": {
        "kicker": ("Report cards", "Bulletins"),
        # RM-11 / US-P09 as amended on 7 November 2026: the class average per subject
        # appears on the report card; the rank never does — the slide states that limit.
        "title": ("Averages, never a rank", "Des moyennes, jamais de rang"),
        "text": ("Report cards show the student's averages and, for each subject, the class average — never a rank. Submitting them to the school management stays your decision.",
                 "Les bulletins portent les moyennes de l'élève et, par matière, la moyenne de la classe — jamais de rang. Leur transmission à la direction reste votre décision."),
      },
    },
  },
  "auth": {
    "errors": {
      "unknown-account": ("No account uses {{identifier}}. Check it or create an account.",
                          "Aucun compte n'utilise {{identifier}}. Vérifiez la saisie ou créez un compte."),
      # ACCOUNT_ALREADY_EXISTS; the mock's refusal of a sign-up for a teacher.
      "existing-account": ("An account already uses {{identifier}}. Sign in with it instead.",
                           "Un compte utilise déjà {{identifier}}. Connectez-vous plutôt."),
      "wrong-code": ("This code does not match the one sent. Check the message or ask for a new code.",
                     "Ce code ne correspond pas à celui envoyé. Vérifiez le message ou demandez un nouveau code."),
      # The invitation may come by SMS or by email (RM-12): "the message", not "the SMS".
      "unknown-invitation": ("This code matches no current invitation. Check the message you received or ask the teacher for a new code.",
                             "Ce code ne correspond à aucune invitation en cours. Vérifiez le message reçu ou demandez un nouveau code au professeur."),
      "offline": ("Offline · sending and checking the code need the network. Try again when it is back.",
                  "Hors ligne · l'envoi et la vérification du code demandent le réseau. Réessayez à son retour."),
      "invitation-declined": ("No link was made. Ask the teacher to check the student concerned, then enter the new code.",
                              "Aucun rattachement n'a été fait. Demandez au professeur de vérifier l'élève concerné, puis saisissez le nouveau code."),
      # Kenyan parental consents (RI-20) — see the warning above `auth.consents`.
      "parental-consent-required": ("A consent required for this invitation is missing. Go back, continue again and tick each box shown.",
                                    "Il manque un consentement demandé pour cette invitation. Revenez en arrière, continuez de nouveau et cochez chaque case affichée."),
      "consents-declined": ("No link was made: without the consents requested, your child cannot be followed in @makola. If you change your mind, enter the code again before it expires.",
                            "Aucun rattachement n'a été fait : sans les consentements demandés, votre enfant ne peut pas être suivi dans @makola. Si vous changez d'avis, saisissez de nouveau le code avant son échéance."),
      # A-23: signed in, the invitation is accepted for the account's own contact —
      # another one would open another account. Refused before any SMS.
      "other-account": ("This phone is signed in with {{account}}: the invitation is accepted for that contact. If it was sent to {{identifier}}, sign out, then enter the code again from the welcome screen.",
                        "Ce téléphone est connecté avec {{account}} : l'invitation s'accepte pour ce contact. Si elle a été envoyée à {{identifier}}, déconnectez-vous, puis saisissez de nouveau le code depuis l'écran d'accueil."),
      "unexpected": ("The server did not answer. Try again in a moment.", "Le serveur n'a pas répondu. Réessayez dans un instant."),
      # Identity (issue #22): each text below shows only when the server gives no
      # `detail` of its own — its `detail` comes first, already translated.
      # CODE_EXPIRED, CODE_EXHAUSTED: the challenge no longer serves.
      "code-expired": ("This code can no longer be used. Ask for a new code.",
                       "Ce code ne sert plus. Demandez un nouveau code."),
      # A sign-up found a teacher account (A-21, ROLE_ALREADY_HELD): shown on the
      # sign-in screen, the contact already entered.
      "sign-in-instead": ("{{identifier}} already has a teacher account: sign in with it. Ask for a new code below.",
                          "{{identifier}} a déjà un compte professeur : connectez-vous avec lui. Demandez un nouveau code ci-dessous."),
      # REGISTRATION_TOKEN_INVALID: 10 minutes between the code and the account.
      "registration-expired": ("The time to create the account has run out. Ask for a new code: what you entered is kept.",
                               "Le délai pour créer le compte est passé. Demandez un nouveau code : votre saisie est gardée."),
      "session-expired": ("Your session has ended. Sign in again with a new code.",
                          "Votre session a pris fin. Reconnectez-vous avec un nouveau code."),
      # ACCOUNT_CLOSURE_REQUESTED (RI-15): its cancellation from the app is #27.
      "closure-requested": ("You asked for this account to be closed: it no longer opens until the closure takes effect. Cancelling it from the app is not possible yet: contact @makola support.",
                            "Vous avez demandé la clôture de ce compte : il ne s'ouvre plus d'ici son échéance. L'annulation depuis l'application n'est pas encore possible : contactez le support @makola."),
      # ACCOUNT_RECOVERY_PENDING (RI-12).
      "recovery-pending": ("@makola support is recovering this account: it now opens only with the new contact chosen. Sign in with that contact.",
                           "Le support @makola récupère ce compte : il ne s'ouvre plus qu'avec le nouveau contact désigné. Connectez-vous avec ce contact."),
      # A school owner or an admin alone (#34): ID-14 lets any account add the teacher role.
      "no-space": ("This account has neither a teacher nor a parent space: for now, the app serves teachers and parents only. To teach with this account, use “Create a teacher account”.",
                   "Ce compte n'a ni espace professeur ni espace parent : pour l'instant, l'application ne sert que les professeurs et les parents. Pour enseigner avec ce compte, passez par « Créer un compte professeur »."),
      # ID-06: a sign-in by SMS to an account unused for 6 months waits for a code
      # on another contact; its screen is #27. A sign-in by email is not concerned.
      "confirmation-required": ("This account has not been used for over 6 months: a sign-in by SMS must be confirmed with a code sent to its other contact, which the app cannot ask for yet. If the account has an email address, sign in with it.",
                                "Ce compte n'a pas servi depuis plus de 6 mois : une connexion par SMS doit être confirmée par un code envoyé à son autre contact, ce que l'application ne permet pas encore. Si le compte a une adresse email, connectez-vous avec elle."),
      # An admin's session waits for its second factor (§10): no admin space here.
      "second-factor-required": ("This is an administration account: its sign-in needs a second factor, which the app does not offer. Sign in with a teacher or parent account.",
                                 "C'est un compte d'administration : sa connexion demande un second facteur, que l'application ne propose pas. Connectez-vous avec un compte professeur ou parent."),
      # Identity's adapter until #24: the invitation flow follows Identity's contract there.
      "invitation-unavailable": ("Joining with an invitation code is not available in this version of the app yet. Keep the code: it stays valid until its expiry date.",
                                 "Rejoindre avec un code d'invitation n'est pas encore possible dans cette version de l'application. Gardez le code : il reste valable jusqu'à son échéance."),
    },
    "phone": {
      "label": ("Phone", "Téléphone"),
      "changeCountry": ("Calling code +{{code}}, {{country}}. Change country", "Indicatif +{{code}}, {{country}}. Changer de pays"),
    },
    "country": {
      "title": ("Calling code", "Indicatif du pays"),
      "text": ("It sets your country: you will not be asked for it again.", "Il détermine votre pays : il ne vous sera plus demandé."),
      "digits": ("+{{code}} · {{length}}\u00a0digits after the calling code", "+{{code}} · {{length}}\u00a0chiffres après l'indicatif"),
    },
    "welcome": {
      "promise": ("Your students' grades, entered and kept on your phone — with or without a network.",
                  "Les notes de vos élèves, saisies et gardées sur votre téléphone — avec ou sans réseau."),
      "signUp": ("Create a teacher account", "Créer un compte professeur"),
      "signIn": ("I already have an account", "J'ai déjà un compte"),
      "parent": ("Parent? Enter the code you received", "Parent d'élève ? Saisir le code reçu"),
    },
    "identifier": {
      "sign-up": {
        "phone": {
          "step": ("Account creation", "Création du compte"),
          "title": ("Create your account", "Créer votre compte"),
          "text": ("Your number is enough. A 6-digit code will be sent to you: no password to remember.",
                   "Votre numéro suffit. Un code à 6\u00a0chiffres vous sera envoyé : pas de mot de passe à retenir."),
        },
        "email": {
          "step": ("Account creation", "Création du compte"),
          "title": ("Create your account", "Créer votre compte"),
          "text": ("Your address is enough. A 6-digit code will be sent to you: no password to remember.",
                   "Votre adresse suffit. Un code à 6\u00a0chiffres vous sera envoyé : pas de mot de passe à retenir."),
        },
      },
      "sign-in": {
        "phone": {
          "step": ("", ""),
          "title": ("Your number", "Votre numéro"),
          "text": ("A 6-digit code will be sent to you: no password to remember.",
                   "Un code à 6\u00a0chiffres vous sera envoyé : pas de mot de passe à retenir."),
        },
        "email": {
          "step": ("", ""),
          "title": ("Your email address", "Votre adresse email"),
          "text": ("A 6-digit code will be sent to you: no password to remember.",
                   "Un code à 6\u00a0chiffres vous sera envoyé : pas de mot de passe à retenir."),
        },
      },
      "invitation": {
        "phone": {
          "step": ("Step 2 of 3 · Parent account", "Étape 2 sur 3 · Compte parent"),
          "title": ("Your number", "Votre numéro"),
          "text": ("It is used to sign in and to receive alerts. A confirmation code will be sent to you.",
                   "Il sert à vous connecter et à recevoir les alertes. Un code de confirmation vous sera envoyé."),
        },
        "email": {
          "step": ("Step 2 of 3 · Parent account", "Étape 2 sur 3 · Compte parent"),
          "title": ("Your email address", "Votre adresse email"),
          "text": ("It is used to sign in. A confirmation code will be sent to you.",
                   "Elle sert à vous connecter. Un code de confirmation vous sera envoyé."),
        },
      },
      "phoneRequired": ("Enter your number on the keypad.", "Saisissez votre numéro sur le pavé."),
      "phoneFormat": ("A mobile number (+{{code}}) starts with {{prefixes}}. Erase and correct it or change the calling code.",
                      "Un numéro mobile (+{{code}}) commence par {{prefixes}}. Effacez et corrigez ou changez d'indicatif."),
      "phoneComplete": ("Number complete. The code will be sent by SMS.", "Numéro complet. Le code partira par SMS."),
      "phoneProgress": ("{{total}}\u00a0digits after the calling code · {{count}} of {{total}}.",
                        "{{total}}\u00a0chiffres après l'indicatif · {{count}} sur {{total}}."),
      "emailRequired": ("Enter your address to receive the code.", "Saisissez votre adresse pour recevoir le code."),
      "emailFormat": ("Part of the address is missing: it looks like firstname.lastname@example.com.",
                      "Il manque une partie de l'adresse : elle prend la forme prenom.nom@exemple.cg."),
      "emailLabel": ("Email address", "Adresse email"),
      "emailHint": ("The code will be sent by email.", "Le code partira par email."),
      "emailPlaceholder": ("firstname.lastname@example.com", "prenom.nom@exemple.cg"),
      "sending": ("Sending the code…", "Envoi du code…"),
      "checkingInvitation": ("Checking the invitation…", "Vérification de l'invitation…"),
      "missingPhone": ("Enter your number", "Saisissez votre numéro"),
      "digitsLeft": ("Digits left: {{count}}", "Chiffres restants : {{count}}"),
      "fixPhone": ("Correct your number", "Corrigez votre numéro"),
      "missingEmail": ("Enter your address", "Saisissez votre adresse"),
      "fixEmail": ("Correct your address", "Corrigez votre adresse"),
      "getCode": ("Get the code", "Recevoir le code"),
      "useEmail": ("Use an email address", "Utiliser une adresse email"),
      "usePhone": ("Use a phone number", "Utiliser un numéro de téléphone"),
    },
    "code": {
      "step": {
        "sign-up": ("Account creation", "Création du compte"),
        "sign-in": ("", ""),
        "invitation": ("Step 3 of 3 · Parent account", "Étape 3 sur 3 · Compte parent"),
      },
      # « à » and not « au »: the identifier may be an email address.
      "sentTo": ("Sent to {{identifier}}. It expires in 10\u00a0minutes.", "Envoyé à {{identifier}}. Il expire dans 10\u00a0minutes."),
      "titleSms": ("Code received by SMS", "Code reçu par SMS"),
      "titleEmail": ("Code received by email", "Code reçu par email"),
      "checking": ("Checking the code…", "Vérification du code…"),
      "missing": ("Enter the code you received", "Saisissez le code reçu"),
      # No plural in Transloco: the count comes after a label (« 1 chiffres » never appears).
      "progress": ("Digits entered: {{count}} of {{total}}.", "Chiffres saisis : {{count}} sur {{total}}."),
      "resendIn": ("Nothing received? You can ask for a new code in {{seconds}}\u00a0s.",
                   "Rien reçu ? Vous pourrez demander un nouveau code dans {{seconds}}\u00a0s."),
      "nothingReceived": ("Nothing received?", "Rien reçu ?"),
      "resend": ("Resend the code", "Renvoyer le code"),
      # Not "Enter": in English that is the verb of typing a code or a grade.
      "enter": ("Open @makola", "Entrer dans @makola"),
      "changePhone": ("Change number", "Changer de numéro"),
      "changeEmail": ("Change address", "Changer d'adresse"),
    },
    "invitation": {
      "step": ("Step 1 of 3 · Parent account", "Étape 1 sur 3 · Compte parent"),
      "title": ("Invitation code", "Code d'invitation"),
      "text": ("The 6-digit code sent by your child's teacher, by SMS or email.",
               "Le code à 6\u00a0chiffres envoyé par le professeur de votre enfant, par SMS ou par email."),
      "searching": ("Looking for the invitation…", "Recherche de l'invitation…"),
      "validity": ("The code is valid for 7\u00a0days and works only once.", "Le code est valable 7\u00a0jours et ne sert qu'une fois."),
      "seeStudent": ("See the student", "Voir l'élève concerné"),
    },
    "child": {
      "title": ("Your child", "Votre enfant"),
      "subtitle": ("Step 1 of 3 · Check", "Étape 1 sur 3 · Vérification"),
      "intro": ("Check before continuing: this code links your account to a single student.",
                "Vérifiez avant de continuer : ce code rattache votre compte à un seul élève."),
      "linkedStudent": ("Linked student", "Élève rattaché"),
      "invitedBy": ("Invited by {{teacher}} · {{subject}}", "Invitation de {{teacher}} · {{subject}}"),
      # A-19: only the subject of the teacher who invites — the screen states that limit.
      "youWillSee": ("You will see {{name}}'s grades, announced tests and report cards in {{subject}}.",
                     "Vous verrez les notes, les contrôles annoncés et les bulletins de {{name}} en {{subject}}."),
      "neverOthers": ("Never the grades of other students.", "Jamais les notes des autres élèves."),
      "confirm": ("Yes, this is {{name}}", "Oui, c'est {{name}}"),
      "decline": ("This is not my child", "Ce n'est pas mon enfant"),
    },
    # Kenyan parental consents (RI-20, DPA Kenya). NOT VALIDATED LEGAL TEXTS:
    # ID-10 (hosting in the EU) and ID-13 (pseudonymised grades until consent) are
    # acted "subject to a formal legal opinion". Plain wording on purpose — no
    # article number, no document version, nothing presented as the official
    # text. To be reviewed by counsel before opening in Kenya. Kenya is named
    # because it is the only country whose `country_config` asks for these
    # consents: a new country asking for them means revisiting these sentences.
    # English and French only at the MVP (ID-11): no Kiswahili.
    "consents": {
      "title": ("Your consent", "Votre consentement"),
      "subtitle": ("Step 2 of 3 · Consent", "Étape 2 sur 3 · Consentement"),
      "intro": ("Before the code is sent, @makola asks for your consent on each point below. Every box must be ticked to follow {{name}}.",
                "Avant l'envoi du code, @makola vous demande votre consentement sur chaque point ci-dessous. Chaque case doit être cochée pour suivre {{name}}."),
      "group": ("Consents requested", "Consentements demandés"),
      "documents": {
        "CHILD_DATA": {
          "title": ("{{name}}'s school data", "Données scolaires de {{name}}"),
          "text": ("You agree that @makola processes {{name}}'s school data: name, class, grades, announced tests and report cards.",
                   "Vous acceptez que @makola traite les données scolaires de {{name}} : nom, classe, notes, contrôles annoncés et bulletins."),
        },
        "CROSS_BORDER_TRANSFER": {
          "title": ("Storage outside Kenya", "Hébergement hors du Kenya"),
          "text": ("You agree that your link with {{name}}, and {{name}}'s school data, are stored in Europe, outside Kenya.",
                   "Vous acceptez que le lien qui vous rattache à {{name}}, et ses données scolaires, soient hébergés en Europe, hors du Kenya."),
        },
      },
      "withdrawal": ("You can withdraw each consent later: the link with {{name}} then ends, and you will no longer see their grades.",
                     "Vous pourrez retirer chaque consentement plus tard : le rattachement à {{name}} prend alors fin, et ses notes ne vous sont plus montrées."),
      "left": ("Boxes left to tick: {{count}}", "Cases restantes à cocher : {{count}}"),
      "decline": ("I do not consent", "Je ne consens pas"),
    },
    "alerts": {
      "title": ("Your alerts", "Vos alertes"),
      "subtitle": ("Can be changed at any time", "Modifiables à tout moment"),
      "intro": ("Choose what you receive by SMS about {{name}}.", "Choisissez ce que vous recevez par SMS au sujet de {{name}}."),
      "yourChild": ("your child", "votre enfant"),
      "noSms": ("No SMS: you will check the feed yourself.", "Aucun SMS : vous consulterez le fil vous-même."),
      "smsPerMonth": ("About {{count}} SMS a month with these settings.", "Environ {{count}} SMS par mois avec ces réglages."),
      "guarantee": ("Turning an alert off never removes access: the feed stays available.",
                    "Désactiver une alerte n'ôte jamais l'accès : le fil reste consultable."),
      "openFeed": ("Open {{name}}'s feed", "Ouvrir le fil de {{name}}"),
      "saving": ("Saving alerts…", "Enregistrement des alertes…"),
      "options": {
        "newGrade": {"label": ("New grade", "Nouvelle note"),
                     "detail": ("As soon as the teacher publishes a graded assignment.", "Dès que le professeur publie un devoir noté.")},
        # « moyenne de passage »: since RM-11 as amended, « la moyenne » alone could be
        # read as the class average — never a comparison (RM-11). The pass mark is half
        # the scale (8 November 2026; 2.5 out of 5 deduced): the numbers come from
        # `passMark`, never written here.
        "gradeBelowPass": {"label": ("Grade below the pass mark", "Note sous la moyenne de passage"),
                           "detail": ("Half the scale: {{mark20}} out of 20, {{mark10}} out of 10, {{mark5}} out of 5.",
                                      "La moitié du barème : {{mark20}} sur 20, {{mark10}} sur 10, {{mark5}} sur 5.")},
        "testAnnounced": {"label": ("Test announced", "Contrôle annoncé"),
                          "detail": ("With the chapters to revise.", "Avec les chapitres à réviser.")},
        "reportCardAvailable": {"label": ("Report card available", "Bulletin disponible"),
                                # The alerts are set before the feed, whatever the child's level.
                                "detail": ("Once a term, or once a semester at university.",
                                           "Une fois par trimestre, ou par semestre à l'université.")},
        "weeklySummary": {"label": ("Weekly summary", "Résumé hebdomadaire"),
                          "detail": ("One SMS every Sunday at 19:00.", "Un SMS chaque dimanche à 19:00.")},
      },
    },
    "profile": {
      # {{n}} of {{total}}: three steps for an account to create, two for an account
      # that exists (A-21) — its name is already known.
      "steps": {
        "identity": {"title": ("Who are you?", "Qui êtes-vous ?"),
                     "subtitle": ("Step {{n}} of {{total}} · Identity", "Étape {{n}} sur {{total}} · Identité"),
                     "intro": ("Your name as parents and schools will read it.", "Votre nom tel que les parents et les établissements le liront.")},
        "subjects": {"title": ("Your subjects", "Vos matières"),
                     "subtitle": ("Step {{n}} of {{total}} · Teaching", "Étape {{n}} sur {{total}} · Enseignement"),
                     "intro": ("What you teach, and at which level. You can add more later.",
                               "Ce que vous enseignez, et à quel niveau. Vous pourrez compléter plus tard.")},
        "city": {"title": ("Where do you teach?", "Où enseignez-vous ?"),
                 "subtitle": ("Step {{n}} of {{total}} · City", "Étape {{n}} sur {{total}} · Ville"),
                 "intro": ("Your city is enough: you will never be asked for your exact address.",
                           "Votre ville suffit : votre adresse exacte ne vous sera jamais demandée.")},
      },
      # Identity: « I already have an account », but no account uses the contact
      # (registration_required, RI-01 answers the same either way).
      "noAccountYet": ("No account uses this contact yet: these steps create a teacher account.",
                       "Aucun compte n'utilise encore ce contact : ces étapes créent un compte professeur."),
      # RI-16, at the creation of the account. NOT VALIDATED LEGALLY, and the
      # documents themselves are not published yet: to review with them.
      "documentsTitle": ("Conditions of use", "Conditions d'utilisation"),
      "terms": ("I accept the terms of use", "J'accepte les conditions générales d'utilisation"),
      "privacy": ("I accept the privacy policy", "J'accepte la politique de confidentialité"),
      "newCode": ("Ask for a new code", "Demander un nouveau code"),
      # A-21: a parent who signs up as a teacher keeps their account — said once, soberly.
      "keepsParentSpace": ("Your account already has a parent space: it stays as it is. Once your profile is done, you will go from one space to the other from your account, at the top of the screen.",
                           "Votre compte a déjà un espace parent : il reste tel quel. Une fois votre profil rempli, vous passerez d'un espace à l'autre depuis votre compte, en haut de l'écran."),
      "lastName": ("Last name", "Nom de famille"),
      "firstName": ("First name", "Prénom"),
      "previewLabel": ("On class lists", "Sur les listes de classe"),
      "subjectsTitle": ("Subjects taught", "Matières enseignées"),
      "levelsTitle": ("Levels taught", "Niveaux enseignés"),
      "country": ("Country", "Pays"),
      "countryFromNumber": ("Deduced from your number {{number}}.", "Déduit de votre numéro {{number}}."),
      "city": ("City", "Ville"),
      "cityHint": ("Your city only, never your exact address.", "Votre ville seulement, jamais votre adresse exacte."),
      "frequentCities": ("Frequent cities", "Villes fréquentes"),
      "activate": ("Activate my account", "Activer mon compte"),
      "activating": ("Activating the account…", "Activation du compte…"),
      "errors": {
        "lastName": ("Enter your last name.", "Saisissez votre nom de famille."),
        "firstName": ("Enter your first name.", "Saisissez votre prénom."),
        "city": ("Enter the city where you teach.", "Indiquez la ville où vous enseignez."),
        # Identity's rule (ID-15): letters, spaces, dashes, apostrophes, dots.
        "cityFormat": ("Enter the name of the city only, without figures or commas.",
                       "Indiquez le nom de la ville seule, sans chiffre ni virgule."),
        "nameTooLong": ("{{max}} characters at most.", "{{max}} caractères au plus."),
      },
      "missing": {
        "lastName": ("Enter your last name", "Saisissez votre nom de famille"),
        "firstName": ("Enter your first name", "Saisissez votre prénom"),
        "subjects": ("Choose at least one subject", "Choisissez au moins une matière"),
        "levels": ("Choose at least one level", "Choisissez au moins un niveau"),
        "city": ("Enter your city", "Indiquez votre ville"),
        "cityFormat": ("Correct the city", "Corrigez la ville"),
        "nameTooLong": ("Shorten the name", "Raccourcissez le nom"),
        "country": ("Choose your country", "Choisissez votre pays"),
        "terms": ("Accept the terms of use", "Acceptez les conditions générales d'utilisation"),
        "privacy": ("Accept the privacy policy", "Acceptez la politique de confidentialité"),
      },
    },
  },
  "classroom": {
    "tabs": {
      "assignments": ("Assignments", "Devoirs"),
      "students": ("Students", "Élèves"),
      "reportCard": ("Report card", "Bulletin"),
    },
    "assignmentMeta": ("coef {{coefficient}} · /{{scale}} · {{date}}", "coef {{coefficient}} · /{{scale}} · {{date}}"),
    "classAverage": ("Class average", "Moyenne de la classe"),
    "switchClassroom": ("Change class", "Changer de classe"),
    "periodAverage": {
      "term": ("Term average", "Moyenne du trimestre"),
      "semester": ("Semester average", "Moyenne du semestre"),
    },
    "noMatch": ("No student is named “{{query}}”. Try a last name alone or clear the search.",
                "Aucun élève ne porte « {{query}} ». Essayez un nom de famille seul ou effacez la recherche."),
    # RM-11 / US-P09 as amended on 7 November 2026: what the report card shows, and the limit (no rank).
    # Period and closing date are data of the class (RM-14, A-20), formatted by the page.
    "reportCardNotice": {
      "term": ("The term {{n}} report card will be available once the term closes, on {{date}}. It will show, for each subject, the class average beside the student's, and no rank.",
               "Le bulletin du trimestre {{n}} sera disponible après sa clôture, le {{date}}. Il portera, par matière, la moyenne de la classe à côté de celle de l'élève, et aucun rang."),
      "semester": ("The semester {{n}} report card will be available once the semester closes, on {{date}}. It will show, for each subject, the class average beside the student's, and no rank.",
                   "Le bulletin du semestre {{n}} sera disponible après sa clôture, le {{date}}. Il portera, par matière, la moyenne de la classe à côté de celle de l'élève, et aucun rang."),
    },
    "searchPlaceholder": ("Student name", "Nom d'élève"),
    "newAssignment": ("+ Assignment", "+ Devoir"),
  },
  "assignment": {
    "title": ("New assignment", "Nouveau devoir"),
    "titleLabel": ("Assignment title", "Intitulé du devoir"),
    "titlePlaceholder": ("Test 3", "Contrôle n°\u00a03"),
    "titleErrors": {
      "empty": ("Give it a title: it is what students and parents will see.", "Donnez un intitulé : c'est ce que verront les élèves et les parents."),
      # A refusal says what to do: the minimum (RM-13, 3 to 60 characters).
      "tooShort": ("Too short to be recognised in the list of assignments: 3\u00a0characters minimum.",
                   "Trop court pour être reconnaissable dans la liste des devoirs : 3\u00a0caractères minimum."),
      "duplicate": {
        "term": ("“{{title}}” already exists in this class this term. Change the number or the date.",
                 "« {{title}} » existe déjà dans cette classe ce trimestre. Changez le numéro ou la date."),
        "semester": ("“{{title}}” already exists in this class this semester. Change the number or the date.",
                     "« {{title}} » existe déjà dans cette classe ce semestre. Changez le numéro ou la date."),
      },
      "tooLong": ("{{max}}\u00a0characters maximum: beyond that, the title is cut off on the report card.",
                  "{{max}}\u00a0caractères maximum : au-delà, l'intitulé est coupé sur le bulletin."),
      "long": ("Long for a report card: readable, but tight.", "Long pour un bulletin : il sera lisible, mais serré."),
    },
    "scale": ("Scale", "Barème"),
    "coefficient": {
      "decrease": ("Decrease the coefficient", "Diminuer le coefficient"),
      "increase": ("Increase the coefficient", "Augmenter le coefficient"),
      "max": ("Maximum coefficient. Beyond it, a single assignment would decide the average.",
              "Coefficient maximal. Au-delà, un seul devoir déciderait de la moyenne."),
      "base": ("Counts like a standard assignment.", "Compte comme un devoir ordinaire."),
      "weight": ("Weighs {{count}} times as much as a coefficient 1 assignment.", "Pèse {{count}} fois plus qu'un devoir de coefficient 1."),
    },
    "dateLabel": ("Assignment date", "Date du devoir"),
    "changeDate": ("Change", "Changer"),
    "create": ("Create and enter grades", "Créer et saisir les notes"),
    "fixField": ("Correct the flagged field", "Corrigez le champ signalé"),
    "date": {
      "today": ("Today · {{date}}", "Aujourd'hui · {{date}}"),
      # RM-14, checked against the calendar of the class (`checkAssignmentDate`).
      "inPeriod": {
        "term": ("In term {{n}}, which runs until {{end}}.", "Dans le trimestre {{n}}, en cours jusqu'au {{end}}."),
        "semester": ("In semester {{n}}, which runs until {{end}}.", "Dans le semestre {{n}}, en cours jusqu'au {{end}}."),
      },
      "afterClose": {
        "term": ("After term {{n}} closes: this assignment will count for term {{next}}.",
                 "Après la clôture du trimestre {{n}} : ce devoir comptera pour le trimestre {{next}}."),
        "semester": ("After semester {{n}} closes: this assignment will count for semester {{next}}.",
                     "Après la clôture du semestre {{n}} : ce devoir comptera pour le semestre {{next}}."),
      },
      # After the last period of the year (term 3, semester 2) no period of the class
      # follows: the alert names none rather than a term 4 or a semester 3.
      "afterLastClose": {
        "term": ("After term {{n}} closes, the last of the school year: no term of this class follows. Check the date.",
                 "Après la clôture du trimestre {{n}}, le dernier de l'année scolaire : aucun trimestre de cette classe ne suit. Vérifiez la date."),
        "semester": ("After semester {{n}} closes, the last of the academic year: no semester of this class follows. Check the date.",
                     "Après la clôture du semestre {{n}}, le dernier de l'année universitaire : aucun semestre de cette classe ne suit. Vérifiez la date."),
      },
      "closed": {
        "term": ("Term {{n}} is closed. Choose a date after {{after}}.", "Le trimestre {{n}} est clôturé. Choisissez une date après le {{after}}."),
        "semester": ("Semester {{n}} is closed. Choose a date after {{after}}.", "Le semestre {{n}} est clôturé. Choisissez une date après le {{after}}."),
      },
    },
  },
  "gradeEntry": {
    "progress": ("{{count}}\u00a0/\u00a0{{total}} entered", "{{count}}\u00a0/\u00a0{{total}} saisis"),
    # App-bar subtitle: class, scale, coefficient, progress (US-P06) — was built in TypeScript.
    "subtitle": ("{{classroom}} · /{{scale}} · coef\u00a0{{coefficient}} · {{progress}}",
                 "{{classroom}} · /{{scale}} · coef\u00a0{{coefficient}} · {{progress}}"),
    "inProgress": ("Being entered", "En cours de saisie"),
    "nextStudent": ("Next student", "Élève suivant"),
  },
  "parentFeed": {
    "switchChild": ("Switch child", "Changer d'enfant"),
    "subjectAverage": ("Average · {{subject}}", "Moyenne · {{subject}}"),
    # Period card: a fact of the period (its closing, RM-14), never a judgement of the child —
    # « en progression » in green, with an arrow, rewarded the student (removed on 7 November 2026).
    "periodCloses": ("Closes on {{date}}", "Clôture le {{date}}"),
    "weeklySummary": ("Weekly summary", "Résumé hebdomadaire"),
    "weeklySummaryOn": ("One SMS every Sunday at 19:00.", "Un SMS chaque dimanche à 19:00."),
    "weeklySummaryOff": ("Off — the feed stays available.", "Désactivé — le fil reste consultable."),
    # Twin buttons of the footer: « Toutes les notes » was cut at 360 dp (126 px for 134).
    "allGrades": ("Grades", "Notes"),
    "reportCards": ("Report cards", "Bulletins"),
    "reportCardMeta": {
      "term": ("Term {{n}} · {{subject}}", "Trimestre {{n}} · {{subject}}"),
      "semester": ("Semester {{n}} · {{subject}}", "Semestre {{n}} · {{subject}}"),
    },
    # Non-breaking spaces: the label and its value wrap as one block, never "Class / average 12.4".
    "classAverage": ("Class\u00a0average\u00a0{{value}}", "Moyenne\u00a0de\u00a0la\u00a0classe\u00a0{{value}}"),
    # Subject card (RM-11, 7 November 2026): ordinary spaces on purpose. The card is half
    # the width at 360 dp; unbreakable, the French line (159 px) would widen it and squeeze
    # the period card beside it. Here it wraps before the number, which never splits.
    "classSubjectAverage": ("Class average {{value}}", "Moyenne de la classe {{value}}"),
    "types": {
      "newGrade": ("New grade", "Nouvelle note"),
      # The pass mark of the grade's own scale (`passMark`): 10 on /20, 5 on /10.
      "gradeBelowPass": ("Grade below {{mark}}", "Note en dessous de {{mark}}"),
      "testAnnounced": ("Test announced", "Contrôle annoncé"),
      "reportCard": ("Report card available", "Bulletin disponible"),
    },
    "when": {
      "minutesAgo": ("{{count}}\u00a0min ago", "il y a {{count}}\u00a0min"),
      "yesterdayAt": ("yesterday, {{time}}", "hier, {{time}}"),
    },
  },
  # A student's page (US-P08, A-11 decided on 8 November 2026), in the teacher's space and in
  # the parent's (their child, in the subject of the teacher who invited them, A-19). The class
  # average stands beside the student's, on the curve as a reference line, never compared
  # (RM-11 as amended): no sentence here relates one to the other, and none names a rank.
  "student": {
    "loading": ("Loading the grades…", "Chargement des notes…"),
    "errors": {
      "unknown-record": ("These grades cannot be shown. Go back and open them again from the previous screen.",
                         "Ces notes ne peuvent pas être affichées. Revenez à l'écran précédent et ouvrez-les de nouveau."),
      # Nothing reloads by itself yet: the message says what to do, not what will happen.
      "offline": ("These grades could not be loaded without network. Open this page again once the network is back.",
                  "Ces notes n'ont pas pu être chargées sans réseau. Rouvrez cette page au retour du réseau."),
    },
    "empty": ("No assignment yet in this subject. Grades will show here once they are entered.",
              "Aucun devoir dans cette matière pour l'instant. Les notes s'afficheront ici dès leur saisie."),
    # Same words as the classroom screen and the parent's subject card.
    "average": {
      "term": ("Term average", "Moyenne du trimestre"),
      "semester": ("Semester average", "Moyenne du semestre"),
    },
    # The average is not a zero (RM-15): without a grade, it is not shown.
    "noGrade": {
      "term": ("No grade yet this term.", "Pas encore de note ce trimestre."),
      "semester": ("No grade yet this semester.", "Pas encore de note ce semestre."),
    },
    "classSubjectAverage": ("Class average {{value}}", "Moyenne de la classe {{value}}"),
    "assignmentMeta": ("coef {{coefficient}} · /{{scale}} · {{date}}", "coef {{coefficient}} · /{{scale}} · {{date}}"),
    # Non-breaking spaces, as in the parent feed: the label and its value wrap as one block.
    "classAverage": ("Class\u00a0average\u00a0{{value}}", "Moyenne\u00a0de\u00a0la\u00a0classe\u00a0{{value}}"),
    "curve": {
      "title": ("Grades over the year", "Évolution des notes"),
      # Short names of the periods, over the bounds of the curve.
      "period": {
        "term": ("T{{n}}", "T{{n}}"),
        "semester": ("S{{n}}", "S{{n}}"),
      },
      "reference": ("Class average", "Moyenne de la classe"),
      # Non-breaking spaces: the example never wraps inside « 7 sur 10 ».
      "scaleNote": ("Grades shown out of 20, whatever the scale: 7\u00a0out\u00a0of\u00a010 reads 14.",
                    "Notes ramenées sur 20, quel que soit le barème : 7\u00a0sur\u00a010 se lit 14."),
      # Read by screen readers instead of the drawing (role="img"); the list gives each grade.
      "summary": ("Grade curve out of 20, with the class average of each assignment. Assignments: {{count}}, from {{first}} to {{last}}.",
                  "Courbe des notes sur 20, avec la moyenne de la classe à chaque devoir. Devoirs : {{count}}, du {{first}} au {{last}}."),
      "grades": ("First grade {{first}}, last grade {{last}}.", "Première note {{first}}, dernière note {{last}}."),
      "noGrade": ("No grade on the curve yet.", "Aucune note sur la courbe pour l'instant."),
      "codes": ("Without a grade: {{count}}, absent or not graded.", "Sans note : {{count}}, absent ou non noté."),
      "average": {
        "term": ("Term average {{value}}.", "Moyenne du trimestre {{value}}."),
        "semester": ("Semester average {{value}}.", "Moyenne du semestre {{value}}."),
      },
      "classAverage": ("Class average {{value}}.", "Moyenne de la classe {{value}}."),
      "detail": ("Each grade is in the list below.", "Chaque note figure dans la liste ci-dessous."),
    },
  },
}

def fr_typography(text):
    """Non-breaking space before : ; ? ! and inside « » — never a line starting with them."""
    text = re.sub(r' ([:;?!»])', '\u00a0\\1', text)
    return text.replace('« ', '«\u00a0')

def pick(node, i):
    finish = fr_typography if i == 1 else (lambda t: t)
    return {k: (finish(v[i]) if isinstance(v, tuple) else pick(v, i)) for k, v in node.items()}

root = os.path.join(os.path.dirname(__file__), '..', 'src', 'i18n')
for i, lang in enumerate(['en', 'fr']):
    with open(os.path.join(root, f'{lang}.json'), 'w', encoding='utf-8') as f:
        json.dump(pick(T, i), f, ensure_ascii=False, indent=2)
        f.write('\n')
print('written')
