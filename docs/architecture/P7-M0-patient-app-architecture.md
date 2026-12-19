# P7-M0 FE: Patient app architecture and navigation contract

- Status: proposed architecture accepted for M1 implementation planning
- Date: 2026-12-19
- Frontend baseline reviewed: SaleemCastle/dental-booking master, Next.js 13 / React 18 / TypeScript 5.1
- Backend evidence reviewed: SaleemCastle/dental-booking-api P7 M0–M7 merged work (PRs #91–#98) and patient API contracts
- Scope: architecture, repository, session boundary, navigation and screen inventory only
- No Expo app code, patient routes, credentials, production configuration, or deployment are added in M0

## Decision

Create a separate repository named **dental-booking-patient-app** for a patient-facing mobile app. Do not place it in the staff Next.js repository or the Laravel API repository. The existing dental-booking app is a staff application: its package manifest identifies Next.js 13, React 18 and TypeScript 5.1; its README documents Laravel Sanctum SPA cookie authentication, staff tenant selection and staff permissions. Reuse visual patterns only after review; do not reuse its auth/session code, Redux store, API wrappers or permission model.

Target **iOS and Android** using the latest stable Expo SDK at the M1 implementation baseline (Expo SDK 58 is current as of this design date). Pin the SDK and its compatible React Native version; use Expo-managed compatible package versions and recheck current iOS/Android minimum OS requirements before the first device build. Use TypeScript and Expo Router. Web is not an M0 target; any later portal/web target needs an explicit security and UX review.

The new repository is the code boundary for independent app releases and mobile-specific dependencies. Keep API origin configuration environment-specific and non-secret. A public API base URL is configuration, not a credential. No API secret, signing key, provider credential, private certificate or patient data may be shipped in the application bundle.

## Navigation and session contracts

Use Expo Router's file-based route tree and typed routes. Organize the app around these boundaries:

    src/
      app/
        _layout.tsx
        (public)/
          sign-in.tsx
          recover-account.tsx
          enrollment.tsx
        (patient)/
          _layout.tsx
          clinic-select.tsx
          patient-select.tsx
          (tabs)/
            index.tsx
            appointments.tsx
            messages.tsx
            billing.tsx
            profile.tsx
          patients/[patientRef]/
            profile.tsx
            insurance.tsx
            consents.tsx
            appointments/
            conversations/
            invoices/
            treatment-plans/
            intake/
            documents/
          modal/
      src/
        api/
        auth/
        components/
        features/
        hooks/
        theme/
        types/
        accessibility/

The route groups are presentation boundaries, not authorization. A protected layout may check whether a local session exists and whether bootstrap completed, but the API must authorize every request. On resume, after session expiry, and before sensitive operations, refresh server session state according to the M1 contract. If the server rejects/revokes a session, clear local session state and return to sign-in. A deep link must resolve only after authentication and server-side relationship authorization; a route parameter never grants access.

Use a small typed API client built on fetch (one request/response boundary, explicit response envelope parsing, typed endpoint functions, bounded timeouts, cancellation, and normalized errors). Do not call endpoints directly from screens. Persist only the minimum opaque patient session credential needed by the M1 API contract with expo-secure-store; keep profile, patient records, messages, invoices, documents, checkout URLs and API responses in memory only. Do not put tokens or health data in AsyncStorage, Redux persistence, URL parameters, analytics, crash reports, logs, clipboard or notifications. Clear app-owned caches and transient data on logout, account switch, relationship revocation, or session rejection. Confirm platform backup and device-lock behavior during M7. Do not require biometric-gated token reads in M1 unless a native-device proof verifies the chosen flow on both OSes.

Keep a dedicated patient auth/session context and typed patient API boundary. Do not import the staff app's Sanctum CSRF-cookie flow, useAuth, tenant store, staff role permissions, or staff route guards. The server remains the authority for active clinic, patient ownership, guardian scope, age transition, consent, and every resource/action.

## Guardian and dependent switching

Represent the signed-in principal separately from the selected patient relationship. At bootstrap, load only the server-authorized clinic and relationship summaries. A clinic or dependent selector can choose among those returned relationships; it cannot create, search for, or elevate a relationship. Switching must clear the prior patient's in-memory queries and sensitive screen state before loading the next relationship. Every API call rechecks current relationship status and authorization; stale screens and deep links fail closed after revocation. Show whether a relationship is self or guardian and any server-provided pending/verification status without exposing verification evidence. Do not infer legal authority from demographics, contact verification, a token ability, clinic ID or patient ID.

## Patient screen inventory and BE dependencies

| Milestone | Planned patient screens / UX | Required backend contract and gate |
|---|---|---|
| M1 | Enrollment claim, sign-in, account recovery, session/device management, clinic and self/dependent selection, accessible shell | Patient-only auth/session endpoints from BE M1. Bearer guard isolated from staff Sanctum; rotation, expiry, logout, revocation and generic failures. External invitation/reset delivery remains disabled until separately approved. |
| M2 | Profile view and allowed address edits, coverage summary, contact verification status/request, consent history and decisions | BE M2 patient-scoped profile, insurance and consent APIs. Address-only edits; contact changes remain unverified; no insurance policy/member identifiers; consent writes are append-only and server-attributed. |
| M3 | Upcoming/past appointments, appointment details, available request slots, cancellation/reschedule request state | BE M3 patient appointment reads and policy-controlled request APIs. Pending requests are distinct from confirmed appointments; API/staff schedule is authoritative. Display in the clinic's configured timezone (Jamaica where applicable), including explicit timezone label. |
| M4 | Patient conversations and message compose; optional push opt-in/settings | BE M4 relationship-scoped messaging and device registration. No sensitive lock-screen text. Push UI is hidden/disabled unless server configuration reports an approved provider and delivery is enabled; current delivery remains deferred. |
| M5 | Invoice and receipt lists/details, balance state, hosted checkout handoff and verified return status | BE M5 patient invoice/receipt/checkout APIs. Amounts and currency come from the server; no card collection, invoice edits, or payment success based only on redirect. Use sandbox/fake provider for QA. |
| M6 | Published treatment plan summaries, versioned intake forms, explicitly shared documents and secure download action | BE M6 patient-safe published plan, consented intake and expiring document grant/download APIs. Never surface drafts, staff notes, arbitrary file IDs/paths, public URLs or another dependent's documents. |
| M7 | No new domain feature; accessibility, privacy, device lifecycle and release verification across all screens | BE M7 security/release gate plus real iOS/Android simulator/device E2E, revoked-session/cache-clearing and relationship IDOR cases. M7 is not satisfied by mock-only UI evidence. |

M1–M6 API work is merged in SaleemCastle/dental-booking-api (PRs #92–#97); backend M7 records its release QA evidence in PR #98. That does not mean the patient frontend or production services are released. Before each milestone starts, recheck the merged OpenAPI/API docs and current runtime flags against the planned UI. Missing, disabled or changed API behavior stays visibly unavailable and is recorded as deferred; the client must not simulate success.

## Shared component, accessibility and error contracts

Build mobile-native components in the new app: screen heading, labeled form field, primary/secondary action, loading/progress indicator, empty state, inline validation, retryable error, permission-denied state, relationship switcher and confirmation dialog. Start with platform navigation and system text scaling. Every control needs an accessible name, role/state, logical focus order and adequate touch target; status changes and validation errors must be announced. Support VoiceOver and TalkBack, reduced motion, keyboard/switch access where supported, and sufficient contrast. Calendar and money/date views must have a readable text alternative. Do not communicate pending/confirmed, verified/unverified, granted/withdrawn or failed/success states with color alone.

Use explicit loading, empty, offline, timeout, retry, stale-session and forbidden states. Cancel in-flight requests and discard responses when the session, clinic or relationship changes. Retry only safe reads automatically; mutation retries require the backend's idempotency contract. Do not display cached patient data after logout, revocation or a different relationship selection.

## Suggested project structure and M1 implementation guardrails

- src/app: layouts and route composition only.
- src/auth: patient session state machine and secure-storage adapter; no business data.
- src/api: typed transport, envelope/error handling and endpoint modules; no UI.
- src/features/<domain>: domain screens, data hooks and local validation.
- src/components, src/theme, src/accessibility: shared native UI and accessibility helpers.
- src/types: generated or hand-maintained API types, with source contract/version noted.
- Tests: pure client/authorization-state tests, component accessibility checks, and emulator/device flows added per M1 and M7 acceptance.

M1 must create the dedicated repository from a clean top-level baseline, pin compatible Expo dependencies, validate an iOS and Android development build, add a typed client against the published patient API docs, and prove token persistence/clear behavior on both platforms. Do not begin M2–M6 UI before its BE contract and the preceding FE milestone are accepted.

## M0 evidence and deferred work

- Reviewed the staff frontend package.json and README.md: Next.js 13 / React 18 / TypeScript 5.1, staff Sanctum cookie session, clinic context, and staff permission model.
- Reviewed backend [ADR-005](https://github.com/SaleemCastle/dental-booking-api/blob/main/docs/architecture/ADR-005-patient-identity-and-mobile-api-security.md), [P7-M0 coverage evidence](https://github.com/SaleemCastle/dental-booking-api/blob/main/docs/p7-m0-backend-feature-coverage.md), patient API OpenAPI, and merged P7 backend PRs #91–#98.
- Expo currently documents SDK 58 as stable and Expo Router as its supported file-based navigation option; recheck versions and OS floors at implementation time.
- Expo documents SecureStore as encrypted key-value storage. Platform backup, restore and lock-state behavior still need native-device validation in M7.
- M0 is architecture and contract planning only. The Expo repository, dependency installation, app implementation, emulator tests, device tests, accessibility verification, app-store declarations, provider configuration and production release remain M1/M7 work.

## Reference material

- [Expo SDK versions](https://docs.expo.dev/versions/latest/)
- [Expo Router introduction](https://docs.expo.dev/router/introduction/)
- [Expo SecureStore](https://docs.expo.dev/versions/latest/sdk/securestore/)
- [React Native accessibility](https://reactnative.dev/docs/accessibility)
- [Backend patient mobile security ADR-005](https://github.com/SaleemCastle/dental-booking-api/blob/main/docs/architecture/ADR-005-patient-identity-and-mobile-api-security.md)
- [Backend patient API OpenAPI](https://github.com/SaleemCastle/dental-booking-api/blob/main/docs/p7-patient-self-service.openapi.json)
