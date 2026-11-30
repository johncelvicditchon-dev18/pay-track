# Static student portal

This folder contains the standalone HTML/CSS/JavaScript student portal for TCGC
PayTrack. It is the site deployed at the root of the domain: `npm run build`
copies this folder into `dist/`, and Vercel serves `dist/` at `/`.

Run it locally with `npx serve site` and open `index.html`.

## Accounts

Sign-up creates a real **Firebase Authentication** login and a Firestore profile
in the `users` collection (document ID = the Auth UID). Because Firebase Auth
needs an email-shaped identifier, each Student ID gets a deterministic internal
address (`<student-id>@students.tcgc.local`) built in
`assets/js/firebase-client.js`. The plain password is never stored locally or in
Firestore — Firebase Auth keeps its own hash.

Login is Firebase-only: the account must also have a `users/{uid}` Firestore
profile. Auth logins without a profile, and legacy browser-only accounts without
a Firestore record, are denied and returned to the login page. The officer
dashboard re-checks the profile on every load, and the student portal only opens
for Student IDs that exist in the `students` or `paymentRecords` collections.
After login, the session keeps the Firebase ID token so the dashboard can read
the council-scoped Firestore data.

When an account is created, the browser also derives a **PBKDF2-SHA256** digest
of the password with a random per-user salt. Firestore stores only the single
`passwordHash` field on the `users/{uid}` document, formatted as
`pbkdf2_sha256$<iterations>$<salt>$<digest>`. This is reference metadata only —
Firebase Authentication still owns the real credential and all sign-in checks.
The `users` read rule is restricted to the document owner so the digest stays
private.

Enable **Email/Password** under Authentication → Sign-in method, add the site's
domain under Authentication → Settings → Authorized domains, and deploy
`firestore.rules` so the `users` profile write and council-scoped reads work.

## Officer account card

Clicking the officer name/position card in the dashboard's upper-right opens an
account dialog. It shows the officer's details and provides:

- **Profile photo** — upload, replace, or remove an image. The browser crops and
  resizes it to a small square data URL, stores it on the `users/{uid}` document,
  and mirrors it in the local session so the header avatar updates instantly.
- **Change password** — verifies the current password through Firebase
  Authentication, then updates it through the Auth REST API. Accounts created
  before Firebase still fall back to their browser-local password.

The dialog is a native `<dialog>` and adapts to small screens (full-screen sheet
below 420px, stacked fields below 640px).

## Student records (dashboard)

The dashboard's **Students** tab imports class lists from Excel (`.xlsx`, `.xls`)
or CSV, using the bundled SheetJS 0.18.5 library
(`assets/vendor/xlsx.full.min.js`, Apache-2.0 — see `xlsx.LICENSE`). Imported
rows are written to the Firestore `students` collection (document ID =
`COUNCIL::STUDENTID`) through the REST client in `assets/js/firebase-client.js`,
with a per-council `localStorage` cache under
`tcgc_paytrack_students:<council>`. Re-importing a Student ID updates that row.
Columns: Student ID, Last Name, First Name, Middle Initial, Program, Year,
Classification. A starter CSV is available from the **Download template** button.
Students are linked to the term selected in the filter when they are imported,
so the MIDTERM and FINAL rosters stay separate.

The dashboard requires a signed-in account and uses that account's Firebase
token for its Firestore reads and writes, so records stay scoped to the
officer's council. If no Firebase session is available, imports are saved
locally and the page explains what to enable.

## Student payment lookup

Students don't create accounts. On the home page they enter their Student ID;
the tracker matches it against the `students` roster (imported by officers) and
only then opens `pages/student.html`, which shows their balance and charges
grouped by semester and payment type, plus official receipts. Unknown Student
IDs stay on the landing page with an error, and `pages/student.html` re-checks
the ID before showing the portal, so it cannot be opened without a record.

Both lookups use public reads of `students`/`paymentRecords`, so
`firestore.rules` keeps writes disabled — only signed-in officers can add or
change data.

## Semester / academic year / term catalog

Officers use the **Semester / Academic Year / Term** tab to create catalog
entries. Each entry combines a semester (`1ST SEMESTER`, `2ND SEMESTER`,
`SUMMER`), an academic year (`2026-2027`), and a term (`MIDTERM` or `FINAL`), so
the same semester/year can be created once per term. Catalog entries are stored
in the `semesters` collection and drive the combined options shown in every
Semester / Academic Year / Term filter (such as
`1ST SEMESTER · 2026-2027 · MIDTERM`). Hiding an entry removes it from those
filters without deleting the payment types already created under it.

The selected term is shared across the dashboard tabs, so moving between
Analytics, Students, Payment Record, Transaction, and Payment Types keeps the
same Semester / Academic Year / Term filter.

## Payment types and charges

Officers use the **Payments** tab to:

- create payment types such as
  `2ND SEMESTER - 2026-2027 (MIDTERM) | MEMBERSHIP FEE` (semester, academic
  year, term, name, scope, category), stored in `paymentTypes`;
- post a charge to one of their council's students, which merges a new entry
  into that student's `paymentRecords/<council>::<studentId>` document with the
  semester, academic year, term, type label, amount, paid amount, and due date.

Official Receipt (OR) numbers have no format restriction (for example `1`, `2`,
`300`, or `OR-001`) but must be unique per **council + semester + academic year
+ term + payment type**. Each payment type keeps its own series, so the same OR
number may appear under a different payment type. The Record Payment field
checks existing `paymentRecords` for duplicates before saving, and stores the OR
as `payments[].ref` on the student's payment record.

Students then see those charges grouped by semester, term, and type in their
portal, and can filter by semester / term.
