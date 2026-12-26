# Changelog

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions are git tags (`X.Y.Z`) and match the Docker image tags on GHCR.

## [Unreleased]

### Added
- `scripts/backup.sh` and `scripts/restore.sh`: a checked copy of the database and photos, and a restore that keeps the previous data aside.

### Changed
- Gemini calls use `gemini-3.5-flash-lite`, ahead of the retirement of `gemini-2.5-flash`, and the model is declared in one place.
- Hosted instances reach public Home Assistant addresses only; list the private hosts to keep in `HOME_ASSISTANT_ALLOWED_HOSTS`. Self-hosted instances are unchanged.
- A household member who subscribes gets their own Stripe customer instead of the previous payer's.
- Scan photos are read in memory by the scan routes, once the session is checked, instead of going through temporary files.
- Docker Compose passes the AI task queue settings and `AI_QUOTA_EXEMPT_HOUSEHOLD_IDS` to the backend.
- Docker Compose: Postgres is only published on the machine itself (`POSTGRES_BIND` to change it), and Expo Go (`exp://`) must now be added to `CORS_ORIGIN` to be allowed.
- Removing a household member changes the invite code, so the old one no longer lets them back in.
- The web app opens more than twice as fast: its files are compressed, kept by the browser between visits, and its images are lighter. The home page of the site is half as heavy.
- The web app loads the password meter and the empty-list animations only on the screens that show them.
- The backend image is about half its former size.

### Fixed
- The exported web app starts again instead of showing a blank page, and the web image build now fails if that regresses.
- Scan review screens stop waiting forever: a scan already imported or expired says so, and a dropped connection no longer hides one that is still running.
- A failed AI task says why (service busy, request refused, too slow, no recipe found) instead of one generic message, refusals are no longer retried for nothing, and a fridge scan keeps the photos already read when the service becomes busy partway.
- One unreadable field no longer costs the whole scan: unusable lines are dropped, a missing date or total is filled in for review, and weighed quantities (0.456 kg) become whole ones (456 g).
- AI tasks: an answer that arrives after the time limit is dropped, so it can no longer save recipes twice or use the monthly quota, and a retry never counts the same task a second time.
- Receipt scans: a retry after a storage error reads the photo again instead of producing an empty receipt.
- AI task queue: an update lets a running task finish, an interrupted one starts again within three minutes instead of ten, and one that keeps crashing the server is given up.
- Importing a scan writes the receipt, its products and the spent draft together or not at all: two taps, or two members at once, no longer fill the fridge twice.
- Photos are deleted with the failed or dismissed scan they belong to, and with a deleted household. A photo shown by a receipt is kept, even when the draft is discarded while someone imports it.
- Fridge scans: a photo the AI refuses no longer stops the next ones, and an interrupted retry keeps the photos it had read.
- Fridge scans: five photos of 10 MB each now go through (the server stopped at 20 MB in all), and a refused photo says whether it is too large or in the wrong format.
- Deleting a household cancels its card subscription, whoever pays it. A cancellation the payment service refuses is now reported as an error.
- Home Assistant two-way sync: an item ticked or renamed in Home Assistant now shows up in the app, an edit made during a sync is kept, and a list Home Assistant cannot find no longer empties the shopping list.

### Security
- Server errors, AI and payment logs no longer carry technical details or the content of a scan.
- Third-party packages updated to versions without known serious vulnerabilities.

## [1.1.0]

Changes since `1.0.2`.

### Added
- Restock finished products from the inventory: finishing a product can add it to the household shopping list in one step, with quantity and unit, a merge prompt when the item is already listed, and safe retries that never add the item twice.
- Recipe shopping plans: compute the missing ingredients for one or more recipes against shared stock and the shopping list, edit quantities and units before adding, and reconcile the plan when stock or the list changes meanwhile.
- Household shopping routines: suggest items that are regularly checked off, with an estimated next purchase date, and let households pin, ignore or hide a suggestion for 7 days. Preferences are stored in the new `shopping_routine_preference` table.
- Assisted grocery Drive export: copy the items to buy and open the official Carrefour, E.Leclerc, Auchan, Intermarché or Courses U site. No retailer account or cart is accessed; every line stays in the app. Retailer feasibility is documented in `docs/drive-feasibility.md`.
- Offline mode on mobile: household data is persisted for offline cold starts, household edits are queued and replayed on reconnect, and a connectivity banner shows pending changes, synchronization progress and retry.
- Pending offline changes can be reviewed as a change receipt, cancelled individually, or explicitly overwritten when they conflict with a newer server version.
- Domain-level cache freshness with background revalidation when the app comes back online (see `docs/cache-freshness.md`).
- An official-server retry when the app cannot reach its server at startup, while keeping self-hosted server entry available.
- Structured contextual logging across backend requests, jobs, mobile telemetry and the landing site, with request/trace, household and entity IDs, durations, outcomes and allowlisted business parameters.

### Changed
- Upgraded the mobile app to Expo SDK 58, with updated React Native and navigation APIs. Requires a new native build.
- Backend use cases are bound in providers and resolved by controllers; Stripe signature verification moved behind a domain port. Layer rules are documented in `docs/clean-architecture.md` and covered by tests.
- Offline and reconnect reliability is covered by dedicated tests, included in the mobile CI check.

### Fixed
- Synchronization preserves conflicting edits instead of overwriting them, and no longer replays actions on rows deleted in the meantime.
- Finishing a product keeps its consumption intent when the request is retried, and retries are serialized.
- Clearer English and French copy for pantry, receipt and recipe flows, with an estimated-date label on receipt items.
- Expo 58 regressions in the offline cache, animations, lists and swipeable rows.
- The connectivity banner animates on the UI thread, avoids a duplicate safe area, and stays visible until queued actions settle.

### Migration
- Run backend migrations before deploying: `1792500000001_create_shopping_routine_preferences` creates the routine preferences table.

## [1.0.2]

### Fixed
- Restore the landing Docker image's working directory before copying runtime files, fixing startup failures caused by a missing `srvx` module.
- Prevent stale authentication responses from invalidating a new sign-in session, and defer household queries until a session is available.

## [1.0.1]

Changes since `1.0.0`.

### Added
- Native iOS subscriptions through StoreKit, with localized App Store pricing, purchase restoration, subscription management and server-side transaction verification. Requires Apple subscription configuration and a new native build.
- Replayable first-run guidance with actionable prompts, segmented progress and a replay action in the debug menu.
- An accessible feedback page from Settings, with an illustrated layout, a guided email draft in the selected language, retry feedback and a selectable contact address.

### Changed
- The landing page links directly to the stable Android app on Google Play, replacing testing-group instructions in French and English; iOS remains available through TestFlight.
- iOS subscription screens clarify purchase, restoration and management actions, with direct links to the privacy policy and terms.
- Apple subscription setup, diagnostics and native build requirements are documented for operators.

### Fixed
- Camera permission handling across barcode, fridge, receipt and household-invitation scanners, and account-deletion navigation after signing out.
- OAuth callbacks preserve their return routes; native Apple sign-in uses the correct auth origin and reports failures.
- Apple subscription pricing remains available during receipt recovery, with clearer product errors and retry actions for existing subscribers.
- The privacy-policy link in Settings opens the English policy when English is selected.

### Security
- Updated vulnerable dependencies and container runtime images, reduced production-image dependencies, refreshed nginx packages and documented security audits.

## [1.0.0]

First stable release.

### Added
- Shared household inventory with expiry dates, invitation codes and a shared shopping list.
- AI-powered receipt and fridge scanning, PDF receipt import and sharing, and recipe generation with Gemini, OpenAI or a self-hosted Ollama model. AI tasks run in the background, with completion notifications.
- Recipe composition from pantry products, shared recipe favorites and archives, and filters for recipe states.
- French and English app translations, automatic language detection, and AI-generated recipes and scan results in the selected language.
- Configurable household expiry reminders, a weekly pantry check-up and Web Push support for compatible browsers.
- Apple sign-in, Google sign-in and passkeys on supported clients, account linking, email password recovery and account deletion with household ownership checks.
- Hosted and self-hosted operation, Docker images on GHCR, an Android APK and a self-hostable web app.
- iPad layouts, user avatars, an app-rating prompt, privacy and terms links, and dedicated not-found pages.
- EAS Update configuration for staging and production, plus installation, authentication, observability and App Store submission documentation.

### Changed
- Redesigned authentication, server selection and household onboarding, with refreshed branding, illustrations and reduced-motion support.
- Responsive navigation for mobile, tablet and web, shared native action sheets, and bundled web typography.
- Household-scoped AI settings and hosted subscription management, with web-based billing management on iOS in this baseline.

### Fixed
- Session persistence during transient network failures and Android Google sign-in callbacks.
- Household queries during authentication and onboarding, ownership transfers and safeguards when leaving a household.
- AI quota accounting for multi-photo and resumed fridge scans; failed recipe generation no longer creates a recipe.
- Notification preference loading, saving and device-permission refresh, web form focus and bottom-sheet scrolling, and recipe-composer selection and exit handling.

## [1.0.0-rc.4]

### Added
- Configurable household expiry reminders, with windows of 0, 1, 2, 3 or 7 days and a daily digest.
- Web Push notifications on supported browsers, with VAPID configuration and PWA assets for the self-hosted web app.
- Dedicated not-found pages on the landing site and in the app, with recovery links for unknown routes and deep links.
- Landing-page links to the web app, TestFlight and Google Play beta.
- Bundled Plus Jakarta Sans and Spectral fonts for the self-hosted web app.

### Changed
- Redesigned welcome, authentication, server selection and household setup with explicit sign-in/sign-up and join/create paths.
- Authentication and onboarding share an animated garden background, transitions with reduced-motion support, refreshed illustrations and loading screens.
- Refreshed landing-page branding and food illustrations, app splash typography and App Store screenshots.
- Backend and mobile diagnostics now sanitize sensitive data, correlate requests and include build metadata; observability configuration and documentation have been updated.

### Fixed
- A fridge scan consumes one AI quota unit for the whole scan, including multiple photos and resumed jobs.
- Web login and sign-up fields retain focus and keyboard navigation, and remain visible in short windows.
- Dashboard greeting text and AI card illustrations stay correctly aligned.
- Expiry-reminder validation accepts all supported windows, and settings no longer render errors while reminder preferences are loading.
- Missing web font assets return a 404 instead of the app's HTML fallback.

## [1.0.0-rc.3]

### Added
- Sign in with Apple and passkeys on supported clients, including account linking and the domain-association endpoints needed for Apple and Android.
- Password recovery by email, configurable through SMTP.
- A public account-deletion page for requests made without the app.
- A self-hostable Expo web app, published as a Docker image by CI.
- Configuration and setup documentation for Apple sign-in, passkeys and password recovery.

### Changed
- Sign-in and sign-up now share a redesigned screen, with available authentication methods shown from instance configuration.
- Account deletion has a dedicated confirmation screen with household ownership checks.
- Push notifications for scans, recipes and expiring products now use more specific messages.
- Refreshed app icons, illustrations and authentication visuals.

## [1.0.0-rc.2]

### Added
- Receipts: scan a PDF, import one in-app, or share one straight into the app.
- Recipe composer: product cards picked from the whole pantry, a collapsible pantry card, "Affiner" folded away.
- Adding a shopping item and the Scanner open as sheets.
- iPad support with the sidebar layout.
- Links to the privacy policy and terms from Settings.
- iOS: subscribers are pointed to the web app to manage billing; Stripe billing and Google sign-in are hidden (App Store 3.1.1, 4.8).
- Backend: Sign in with Apple (off until configured), `seed:review-account` command and AI quota exemptions.
- Landing: working waitlist form, with a hint when the email is already subscribed.
- App Store listing, review notes and privacy answers in `docs/store/ios`.

### Changed
- Mobile app version is `1.0.0`: the App Store only accepts integer components in `CFBundleShortVersionString`, so release candidates are no longer reflected in `expo.version`.
- Expiry and receipt dates use a real date picker.
- Plain HTTP is allowed to self-hosted servers on the local network (iOS ATS); the README documents the limit for public servers.

### Fixed
- A failed recipe generation no longer creates a recipe, and the model can no longer answer "impossible" as a recipe.
- Recipe composer: exits are guarded, cards render in dark mode, picks are kept.
- Onboarding headlines were clipped.
- The scan button's haptic fired on touch-down.
- The debug screen is kept out of release builds.
- The /privacy page matches what the app actually does.

## [1.0.0-rc.1]

First release candidate.

### Added
- Shared household pantry: inventory, expiry dates, shared shopping list.
- Receipt and fridge scanning, and recipes with what's left, through Gemini, OpenAI or a local Ollama model.
- Self-hosting with Docker Compose (images on GHCR) and an official hosted instance.
- Android APK attached to the release.
- Waitlist form and reworked messaging on the landing site.

### Changed
- Install guide: minimal compose file, secrets in a `.env`, HTTPS with Caddy, versioned updates with a backup step.
- Application id is now `com.floriaaan.gardemanger` on iOS and Android.

[Unreleased]: https://github.com/floriaaan/garde-manger/compare/1.0.2...HEAD
[1.0.2]: https://github.com/floriaaan/garde-manger/compare/1.0.1...1.0.2
[1.0.1]: https://github.com/floriaaan/garde-manger/compare/1.0.0...1.0.1
[1.0.0]: https://github.com/floriaaan/garde-manger/tree/1.0.0
[1.0.0-rc.4]: https://github.com/floriaaan/garde-manger/compare/1.0.0-rc.3...1.0.0-rc.4
[1.0.0-rc.3]: https://github.com/floriaaan/garde-manger/compare/1.0.0-rc.2...1.0.0-rc.3
[1.0.0-rc.2]: https://github.com/floriaaan/garde-manger/compare/1.0.0-rc.1...1.0.0-rc.2
[1.0.0-rc.1]: https://github.com/floriaaan/garde-manger/releases/tag/1.0.0-rc.1
