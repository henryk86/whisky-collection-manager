# Changelog

## 1.36.2 - 2026-12-27

- fix: match help instructions to map, collection, storage and tasting controls
- fix: explain when to repeat the inventory check after a manual backup
- docs: clarify backup timing before image deletion and list detail page budgets
- fix: update in-app help and load its translations only on demand
- docs: align maintenance, data quality and startup budgets with current behavior
- fix: select maintenance images with checkboxes and delete orphan selections
- fix: review active photo variants and safely delete individual orphan images
- fix: align quality list actions and open the relevant editors
- fix: edit whisky regions at the producing distillery
- fix: restore maintenance lists on return and align settings controls
- fix: align data quality rows and restore standard list pagination
- fix: unify bottling search in bottle entry and quick capture
- fix: turn data quality findings into filtered work lists
- fix: review and retry photo processing without replacing originals
- fix: add read-only inventory checks and storage reports
- fix: reuse photo IDs when retrying quick capture uploads
- fix: optimize bottling and physical bottle metadata updates with selective copying
- fix: reduce collection save latency by caching serialized snapshots and computing delta metadata selectively

## 1.36.1 - 2026-12-26

- test: cover samples in the visual collection comparison
- fix: show bottles and samples separately in the collection overview
- chore: switch script and server console output to English
- docs: document the accepted insurance export limitation
- fix: keep backups restorable with damaged capture profiles and enforce a consistent profile size limit
- fix: update opened bottle scope labels and improve accessibility in insurance controls
- fix: enforce release soak gate and restore export control geometry
- fix: unify opened bottle scope and category errors
- refactor: reuse resources and scoped events in capture profiles
- fix: protect capture profile references against category deletion
- fix: unify capture profile and collection field validation
- fix: validate and recover quick capture profile sidecar
- fix: complete capture profile JSDoc contracts
- fix: protect capture profile edits and resolve revision conflicts
- fix: stabilize visual filter captures and reduce combobox startup payload
- fix: prevent merchant combobox listener leaks

## 1.36.0 - 2026-12-26

- test: align locale resource budgets with updated translations
- feat: enhance search functionality with minimum character requirement and feedback messages
- feat: implement profile selection persistence and enhance search feedback in quick capture
- fix: show pending captures before completed captures
- fix: enhance quick capture UI with unified item rendering and improved styling
- feat: link completed capture entries to bottle details and cover expanded list visually
- fix: guard combobox binding for lightweight form test doubles
- fix: add comments for closing suggestion list and filtering merchant suggestions
- fix: ensure form exists before binding input suggestions in createEditors
- fix: reuse merchant combobox in quick capture and disable autofill
- fix: implement merchant field as single editable combobox
- fix: replace merchant datalist with editable standard selection
- fix: update playwright-core to version 1.66.1 in package.json and package-lock.json
- test: fix warehouse option locator and capture settings visual selector
- fix: enhance controlled select reconciliation to reset live values after repeated selections
- test: synchronize analytics filter selections before reset
- chore(deps-dev): bump typescript from 7.0.2 to 7.1.2
- fix: enhance focus handling for insurance controls and update return type in insurance snapshot
- fix: clean up quick capture styles and improve test assertions for session management
- fix: remove redundant capture hint and localize bottling ABV
- fix: add styling for existing capture entry context in quick capture
- feat: extend insurance and finance scopes and improve quick capture workflows
- fix: repair quick capture checks and photo editor dirty state
- fix: update sharedBytes value for accurate performance testing
- fix: correct formatting of quick capture device identity outer element
- fix: improve quick capture layout and enhance device status display
- fix: enhance quick capture workspace layout and add device connection heading
- fix: add shelf location support to quick capture profiles and enhance related functionality
- fix: align quick capture workspace with approved layout
- feat: add configurable profiles to quick capture

## 1.35.1 - 2026-12-22

- fix: add closed bottle purchase price table to insurance reports
- refactor: update insurance stock handling and remove deprecated file
- fix: resolve backup and mobile form regressions and reduce settings startup payload
- fix: prevent iOS focus zoom on mobile form fields
- fix: reuse shared settings list for restore safety backups
- fix: confirm restores, allow safe cancellation and manage safety archives

## 1.35.0 - 2026-12-21

- fix: use TypeScript-compatible visual fixture provider types
- fix: document custom categories visual fixture provider
- refactor: seed visual fixtures from checkout scenario dependencies
- fix: restore visual comparison compatibility and guarded modal interactions
- refactor: use shared fullscreen naming across map and warehouse
- test: adjust shared CSS startup budget and documentation
- docs: refresh README screenshots
- docs: synchronize project documentation with current implementation
- feat: add shared fullscreen mode to distillery map and update documentation
- fix: correct settings pagination JSDoc and DOM element types
- fix: restore settings edit guard and stabilize pagination browser checks
- fix: add missing line in MockFormData class for entries method
- fix: align pagination browser tests and startup budgets
- fix: default paginated lists to 24 items
- refactor: reuse collection pagination controls across settings and insurance
- feat: paginate settings lists and missing insurance evidence
- refactor: align category management with distillery settings UI
- feat: add standard whisky categories and configurable custom categories
- fix: prevent false unsaved changes warnings in forms
- fix: place new make before gin in category selectiongit
- fix: display readable category names in import preview

## 1.34.0 - 2026-12-20

- fix: populate distillery country from OpenStreetMap location search
- feat: update map total calculation to count only mapped blends and entitlements once
- fix: prevent double counting blends in map stock total

## 1.33.0 - 2026-12-20

- feat: add gin and new make as additional bottling categories
- docs: synchronize warehouse JavaScript budget with performance tests

## 1.32.1 - 2026-12-18

- fix: show icons and expand mobile collection navigation
- fix: update navigation assertions to reflect shared collection toggle usage
- fix: define typed collection response for cask participation count
- fix: match active cask icon color in collection toggle
- fix: update cask browser assertions and updated startup budget
- fix: place saved view selector before collection navigation
- fix: preserve overview navigation anchor position across views
- fix: align collection navigation instantly across views
- fix: prevent cask navigation overlap on mobile
- fix: integrate cask shares into collection navigation

## 1.32.0 - 2026-12-18

- fix: handle missing revision in cask fixture requests and improve error messages
- fix: ensure flavor editor loads only when its tab is opened in flight planner tests
- perf: lazy-load collection flavor filters and restore JSDoc contracts
- fix: restrict file role assignment to 'primaryImage' in setContractImage function
- fix: align cask cover image star button with shared design system
- fix: refine cask cover image actions and correct map label singulars
- feat: support participation cover images from existing cask documents
- test: align empty distillery map assertion with updated stock labels
- fix: update JSDoc for optional parameter in mapStockLabel function
- fix: align cask API contracts, map labels and navigation with existing patterns
- refactor: improve variable descriptions and localization for clarity
- docs: remove manual entries in changelog
- fix: protect cask delivery records and support selectable receipt dates
- feat: integrate cask entitlements into distillery map and resolve review findings
- docs: remove cask shares section from README
- docs: document cask shares in German and English README
- chore(deps-dev): bump acorn from 8.19.0 to 8.19.2
- chore(deps-dev): bump playwright-core from 1.65.2 to 1.66.0
- chore(deps-dev): bump @types/node from 26.6.11 to 26.6.12
- refactor: align cask participation sections with shared detail layout
- fix: restore collection cask button and white drawer navigation
- fix: align cask navigation with collection header and restore CI budgets
- refactor: align cask editors with shared form and modal layout
- fix: restore shared button geometry and prevent cask subtitle wrapping, add cask overview metrics and shared distillery heading
- fix: migrate collections to schema 13 and update cask shares heading
- fix: enhance document handling in cask views and improve mobile responsiveness
- fix: align cask management with design system and stabilize CI tests
- fix: move cask panel actions into shared headers
- fix: omit empty cask detail fields entirely
- fix: align cask management with shared WCM components
- feat: add cask participation and whole cask management

## 1.31.3 - 2026-12-17

- fix: preserve derived image caches across manual backups

## 1.31.2 - 2026-12-17

- fix: use consistent cancel icon for background operations
- fix: create fresh manual backups after interrupted downloads
- fix: support cancellation of long-running operations
- fix: derive visual comparison scenarios dynamically from each revision

## 1.31.1 - 2026-12-17

- fix: recover manual backup jobs after page reload and protect active browser operations

## 1.31.0 - 2026-12-17

- fix: preserve base visual captures with overridden readiness selectors
- fix: keep photo upload progress modal non-minimizable
- feat: allow minimizing operation dialogs into grouped task toast
- feat: run long-running operations in background toasts

## 1.30.5 - 2026-12-17

- docs: document OpenPGP signing in Windows dev containers
- chore: support OpenPGP signing in dev container
- chore: add VS Code development container
- fix: display purchase evidence in document table
- fix: unify localized date and number display
- fix: localize bottle prices and dates

## 1.30.4 - 2026-12-16

- chore: trigger CodeQL analysis
- test: address CodeQL findings in visual tooling and regression tests

## 1.30.3 - 2026-12-16

- test: fix nginx certificate reload test fixture
- fix: harden reverse proxy TLS and host validation

## 1.30.2 - 2026-12-15

- fix: handle stale first-run setup and document environment syntax

## 1.30.1 - 2026-12-15

- test: replace backup warning regex with native DOM assertions
- fix: decouple password visibility from lazy authentication controller
- test: support null-prototype objects from native env parser
- fix: lazy-load authentication UI to reduce startup payload
- fix: correct backup retention callback JSDoc type
- fix: compact locale JSON in immutable build snapshots
- fix: verify remote backup publication before retention
- fix: separate backup publication from retention failures
- fix: gracefully terminate timed-out backup commands
- docs: clarify required content security policy exceptions
- fix: improve allowed host configuration diagnostics
- refactor: use native Node.js environment file parsing
- fix: enable login protection directly during first-run setup

## 1.30.0 - 2026-12-15

- fix: replace system theme monitor icon with half-filled circle
- feat(ui): add automatic system theme to header toggle
- test(warehouse): adjust startup budget for furniture groups
- fix(warehouse): respect manual camera direction during group focus
- fix(warehouse): align group focus with furniture fronts
- feat(warehouse): add furniture groups with collective visibility and 3D focus

## 1.29.4 - 2026-12-14

- fix(security): defer COOP pending browser cache compatibility
- fix(security): address security audit findings SA-1 through SA-6
- fix(visual): await warehouse plan readiness before subsequent actions
- fix: address code review findings and disambiguate export dates
- fix(a11y): correct photo target sizes, text contrast and map semantics
- test: stabilize visual themes and expand accessibility coverage
- docs: align documentation with consolidated architecture and production use
- test: update localized export download selectors
- fix(i18n): localize exports using the active application language
- refactor(i18n): replace localized domain values with language-independent identifiers
- refactor: consolidate remaining media, backup, analytics and formatting helpers
- refactor: consolidate backup target validation and collection selectors
- refactor: consolidate country mapping, photo actions and section navigation
- refactor: consolidate inventory rules, bottle creation and confirmation dialogs
- fix(quick-capture): enable photo editing and deletion

## 1.29.3 - 2026-12-13

- fix(icons): update dark theme icon SVG path
- fix(analytics): unify cask classification with tasting flights

## 1.29.2 - 2026-12-13

- chore(docs): add hero images to README for enhanced visual appeal
- chore(docs): update README and images for clarity and consistency
- fix(ci): validate develop image check evidence before publishing

## 1.29.1 - 2026-12-12

- fix(ci): exclude offscreen geometry from visual comparisons
- fix(ui): expand labelled mobile collection view switch
- fix(ui): restore quick capture photo sorting and gallery geometry

## 1.29.0 - 2026-12-11

- fix(ui): restore full-width planned flight detail actions on mobile
- test(deploy): align certbot tests with latest image policy
- fix(ui): preserve native select labels during DOM updates
- fix(deploy): update netcup DNS provider image to latest version and enforce image pull
- fix(ui): align mobile actions and constrain select labels
- fix(ui): enforce consistent mobile action layouts across forms
- fix(ui): unify mobile dialog action widths and spacing
- fix(ui): use equal-width mobile attachment actions
- fix(auth): right-align password form actions
- fix(ui): fill mobile action rows with labelled buttons
- fix(ci): use compatible JSDoc callback signatures
- fix(ci): support relocated room transfer in visual comparisons
- build(deps-dev): bump playwright-core from 1.65.1 to 1.65.2
- build(deps): bump html5-qrcode from 2.3.8 to 2.3.9
- fix(media): correct JSDoc contract and attachment regression tests
- fix(ui): resolve responsive action regressions and align browser tests
- feat(media): reuse attachment controls and resume bottle saves
- feat(ui): unify responsive actions and dialog layouts

## 1.28.0 - 2026-12-10

- fix(ui): ensure safe SVG inset for core range system tag icon
- fix(ui): replace core range icon with circled bottle
- feat(map): add button to refocus selected distillery
- fix(ui): replace comma-separated distillation inputs with repeatable native fields
- feat(collection): support multiple distillation years and exact dates in schema 12
- fix(capture): preserve expanded device settings during polling
- feat(collection): extend bottling and physical bottle metadata with schema 11
- docs(tastings): update technical paper and bilingual help for alternative flight planning
- fix(tastings): show flight planning progress and generate distinct alternative proposals
- fix(pdf): add distillery and bottling names inside glass placement circles
- fix(ui): align native calendar indicators to the right edge of date fields
- fix(ui): defer editor media selection and correct form submission tests
- fix(ui): unify photo and document upload controls across bottle forms and detail views

## 1.27.0 - 2026-12-09

- fix(ui): increase mobile header buttons to 40px
- fix(ui): default icon-only buttons and pagination select to compact size
- test(ui): align mobile header geometry assertions with small button size
- fix(ui): use compact header and close buttons and remove nested visual report scrolling
- test(ui): await analytics timeline rendering before checking field states
- ci: publish develop Docker images only after successful application checks
- fix(ui): use warm off-white input backgrounds in light mode
- fix(ui): improve dark mode input contrast across surfaces
- fix(ui): unify date field styles and restore square icon buttons
- test(import): await completion of asynchronous external import actions
- fix(ci): handle large visual regression reports and approval artifacts
- fix(auth): clarify password recovery error when no administrator exists
- perf(http): enable selective Brotli and gzip response compression
- feat: add capture session management, per-account quotas and QR encoder integrity checks
- fix: harden backup download tickets, enforce XLSX cell limits, support targeted admin password recovery and restore soak test coverage
- test(map): align location edit button assertions with 44px standard
- refactor: remove action-specific compact button allowlist
- fix: restore compact navigation, shelf actions and inline filter reset
- refactor: standardize action buttons on shared 44px controls
- fix: use consistent camera icon for photo capture controls
- test: align control background assertion with shared surface token
- fix: vertically center native select labels and chevrons
- fix: unify application select controls and hide complete bottling status
- fix: unify collection filter field appearance across themes
- fix: reset collection filters across all tabs
- feat: add optional QR links to printable tasting flights
- fix: align tasting flight header buttons and omit missing inventory numbers
- fix: align flight and room plan controls and update browser regression tests
- fix: register deferred tasting flight export actions
- fix: preserve selected tasting notes layout and resolve undefined CSS token
- fix: defer feature actions and restore startup resource budgets
- feat: add printable tasting flight sheets
- feat: extend collection columns and filters with cask groups
- fix: add OCI image description to multi-arch Docker images
- ci: publish multi-architecture develop Docker images

## 1.26.4 - 2026-12-07

- ci: skip redundant checks for verified release synchronization
- docs: streamline technical documentation and clarify open-source benefits

## 1.26.3 - 2026-12-07

- fix: classify edge rounding by local density instead of global pixel budget
- fix: scale edge rounding tolerance with full capture height

## 1.26.2 - 2026-12-06

- fix: correct QR pairing callback JSDoc syntax
- fix: improve QR pairing image decoding robustness
- fix: pass explicit visual capture side literals
- fix: stabilize Chromium rasterization across visual captures
- ci: parallelize base and candidate visual captures
- fix: distinguish SVG rasterization rounding noise from visual regressions
- fix: handle cancelled CDP requests and expired interception IDs
- test: expand visual regression coverage for all major UI states
- docs: introduce WCM technical papers for bottle geometry and tasting flight planning
- fix: align quick capture page heading with shared editorial design

## 1.26.1 - 2026-12-06

- test: eliminate WebP compression artifacts in visual photo fixtures
- docs: synchronize documentation with current quick capture and backup behavior
- fix: consolidate quick capture polling and preserve login expiry

## 1.26.0 - 2026-12-06

- fix: integrate responsive quick capture status into global header and fix JSDoc
- feat(capture): add cross-device quick capture workflow with mobile photo queue
- fix(i18n): localize destructive confirmations, bottle editor titles and navigation errors

## 1.25.0 - 2026-12-04

- docs: align export and backup documentation with current functionality
- fix(test): replace malformed PNG fixture in warehouse contour integration test
- fix(i18n): restore missing restoreDirectoryLocked translations
- fix(warehouse): increase bottle spacing to 1cm between adjacent bottles
- feat(warehouse): estimate bottle dimensions from silhouettes and pack shelves dynamically
- fix(warehouse): crop transparent bottle margins and preserve image proportions
- fix(warehouse): enforce bottle grid density without reducing model height
- fix(warehouse): preserve bottle dimensions and reduce spacing between bottles
- fix(backup): drain photo prewarming and handle directory locks during restore
- feat(warehouse): add configurable bottle footprint for 3D shelf rendering

## 1.24.0 - 2026-12-04

- fix: use standard control height for tasting delete buttons
- fix: isolate visual scenarios and validate guarded modal dismissal
- fix: tune automatic photo correction for brighter and more contrast-rich images
- fix: localize distillery search result count
- fix: guard flight modal initialization and verify conflict cancellation
- fix: persist rendering preferences immediately and test guarded cancellation
- fix: reject negative values in numeric collection fields
- fix: correct export assertions and defer insurance resources
- feat: protect unsaved edits and explicitly save tastings
- feat: separate personal collection preferences from saved views
- feat(exports): replace legacy JSON transfer with CSV, XLSX and insurance exports
- fix(ui): unify checkbox focus indicators and modal accent styling
- fix(backup): reuse shared operation progress modal during backup restoration
- fix(backup): add linebreak
- fix(backup): reuse shared export progress modal and enforce consistent UX guidelines
- feat(backup): support ZIP64 archives, resumable downloads and byte-based progress tracking
- fix(backup): stream native downloads and recover from interrupted transfers

## 1.23.0 - 2026-12-03

- fix(test): correct subprocess imports in development backup tests
- fix(backup): add password visibility toggles using shared controls
- fix(backup): provision persistent backup credentials for local development
- refactor(backup): simplify backup management and centralize authentication and encryption settings
- fix(warehouse): guard fullscreen binding and disambiguate camera test selectors
- fix(backup): prepare encrypted archives asynchronously and provide download feedback
- refactor(warehouse): update parameter types for redraw and priority callbacks
- fix(warehouse): preserve 3D scene and texture cache on furniture selection
- feat(warehouse): add fullscreen mode for interactive 3D room views
- feat(warehouse): add free perspective camera with keyboard and touch navigation
- fix(warehouse): allow upward camera rotation in 3D room view
- fix(warehouse): exclude bottles from room overview previews
- feat(warehouse): add configurable view-dependent texture management and instanced bottle rendering
- fix: enhance warehouse bottle image handling with cutout photo candidates and alpha requirements
- feat(warehouse): enhance 3D bottle rendering with cutout textures

## 1.22.0 - 2026-12-03

- fix: include WCM logo in immutable build assets for insurance exports
- feat: redesign insurance PDF and improve evidence ZIP exports
- docs: strengthen project guidance and review criteria
- docs: refresh README screenshots and feature overview
- fix: remove redundant tasting editor heading

## 1.21.0 - 2026-12-03

- fix: add table characteristics and align collection controls
- fix: display inline bottling icons and correct Firefox CI home
- fix: restore startup budget and refine bottling tag presentation
- fix: redraw bottling characteristic icons without clipped strokes
- fix: integrate bottling system tags and stabilize photo zoom and pan
- fix: display confirmed bottling characteristics inside the cover photo frame
- feat: add tri-state bottling properties for colouring, chill filtration, cask strength and single cask
- fix: audit docker image sizes and track changed layer download volume
- fix: add internal padding to table thumbnails
- fix: add lazy-loaded bottle thumbnails to collection tables
- feat: add local development debug toolbar
- fix: handle new role management dialog in visual base comparison
- docs: prioritize collection management and tasting features in readme
- fix: coordinate navigation and modal interaction locks
- test: expand visual coverage and eliminate redundant capture combinations
- fix: stabilize account menu alignment and browser assertions
- fix: restore circular account icon
- feat: serve live frontend assets in development mode
- fix: integrate account actions into navigation drawer
- fix: improve drawer account profile and align action buttons
- fix: reload user management data after reauthentication
- feat: allow administrators to manage user roles
- fix: enhance tasting metadata assertions in tests
- fix: isolate password visibility toggle in reset dialog
- fix: integrate tasting metadata and flight membership
- fix: distinguish collection entry from contextual back navigation
- refactor: unify segmented controls across collection and warehouse
- fix: remove unnecessary blank line in core.css
- fix: style server connection fallback as themed status card
- build(deps-dev): bump @types/node from 26.6.7 to 26.6.11
- build(deps): bump sharp from 0.35.5 to 0.35.6

## 1.20.2 - 2026-12-01

- fix: update various documentation images for improved clarity and consistency
- fix: add bottom elevation field to warehouse and update related templates
- fix: integrate bottling tags and Whiskybase link into detail panel
- fix: display inventory badge only for numbered bottles
- fix: sort map bottlings and add read-only detail preview

## 1.20.1 - 2026-12-01

- fix: preserve legacy import references and extend AST listener detection
- fix: address code review findings and harden security
- docs: modified readmes
- docs: resized logo
- docs: replace readme wcm logo

## 1.20.0 - 2026-11-30

- ci: avoid duplicate push and pull request test suites
- fix: improve light theme text contrast
- test: update photo cutout tests to use fixture images for consistency
- fix: correct deletion callback JSDoc type
- feat: protect destructive actions and extend automated quality assurance
- fix: extend optimistic concurrency and improve photo recovery
- refactor: protect concurrent edits and optimize derived caches
- test: stabilize browser request interception lifecycle

## 1.19.6 - 2026-11-30

- fix: reuse default bottle silhouette for photo loading
- test: isolate startup migrations from running server processes
- ci: use version-matched Playwright containers for browser tests

## 1.19.5 - 2026-11-30

- fix: stabilize cover geometry and preserve navigation shell
- fix: eliminate navigation flicker and improve photo loading feedback
- fix: use cross-platform photo processing and provider-neutral imports
- test: extend performance budgets and add WebKit regression coverage
- refactor: consolidate resource lifecycle and persistent asset caches

## 1.19.4 - 2026-11-30

- test: synchronize asynchronous browser navigation and dialogs
- test: await asynchronous collection navigation and mode restoration
- test: await asynchronous warehouse finder navigation
- fix: resolve asynchronous browser regressions and unnecessary flight resource loading
- perf: introduce route-specific data projections and startup budgets
- fix: use design system loading state for page navigation
- fix: synchronize nested warehouse dialogs after mutations
- fix: remove empty photo slot and correct bulk assignment labels
- fix: refresh bottle preview after warehouse relocation
- perf: introduce lazy feature loading and targeted detail resources

## 1.19.3 - 2026-11-30

- fix: use shared full-page capture harness for visual comparisons
- test: capture full-page visual regressions without viewport distortion
- fix: make display image resolution independently configurable
- fix: prevent oversized photo uploads and limit display image resolution

## 1.19.2 - 2026-11-29

- fix: stream large insurance exports using ZIP64 with bounded memory

## 1.19.1 - 2026-11-29

- fix: reuse bottle placeholder icon in photo cutout animation
- fix: correct photo progress heading and remove native dialog outline
- fix: replace photo progress notifications with animated modal overlay

## 1.19.0 - 2026-11-29

- fix: allow automatic photo adjustments independently of background removal
- fix: improve photo settings descriptions and layout
- feat: add photo processing feedback and configurable image size limit

## 1.18.0 - 2026-11-29

- fix: maximize shelf bottle previews based on available width
- feat: add configurable automatic photo editing and reorder editor tabs
- test: verify subtitle visibility and persistence when creating bottlings
- fix: revalidate collection data before resolving scanned inventory numbers
- fix: stream large photo uploads through the HTTPS reverse proxy

## 1.17.0 - 2026-11-28

- test: align browser component tests with centralized filters and tag management
- fix: harden tag filtering and deletion and extend visual regression coverage
- fix: improve mobile collection filter layout and reset control
- fix: balance spacing between filter tab labels and underline
- fix: refine collection filter tabs with compact gold underline
- fix: refine filter accents, align general controls and improve sorting presentation
- fix: consolidate collection filters into a single tabbed panel
- fix: use fluid responsive layouts for collection filter panels
- fix: refine collection filter density and introduce dual-range flavor sliders
- fix: unify flavor and tag filters using shared inline filter panels
- fix: integrate tag filters and refine tag presentation across the collection UI
- fix: align tag dialogs with design system and hide internal identifiers
- feat: add direct bottling and bottle tags with collection filtering and management
- feat: add split edit button for direct bottling completion updates

## 1.16.1 - 2026-11-28

- chore(deps-dev): bump @types/node from 26.6.6 to 26.6.7
- chore(deps-dev): bump acorn from 8.15.0 to 8.19.0

## 1.16.0 - 2026-11-28

- fix: isolate browser storage access and assert expected transaction warnings
- fix: stabilize expanded flight planner screenshots and validate modal backdrop rendering
- feat: upgrade runtime and development tooling to Node.js 26 LTS

## 1.15.2 - 2026-11-28

- fix: respect platform-specific optional dependencies during startup

## 1.15.1 - 2026-11-27

- fix: resolve TypeScript 7 semantic JSDoc diagnostics
- fix: decouple quality tooling from TypeScript compiler API and synchronize English README releases
- fix: synchronize English README with release metadata
- chore(deps-dev): bump typescript from 5.8.3 to 7.0.2
- build(deps-dev): bump @types/node from 22.15.33 to 26.6.6

## 1.15.0 - 2026-11-27

- test: fix import form fixture for composition inference
- fix: revalidate inferred composition and support full bottling name searches
- feat: infer complete composition for single malt and single grain
- fix: improve bottling subtitle placeholder
- fix: mark single malt composition complete on matched distillery import
- chore: ignore patch files
- fix: separate current shelf occupancy from relocation destination
- fix: preserve subtitle hierarchy above collection card metadata
- fix: integrate bottling subtitle into detail page heading
- refactor: expose derived bottling fullName as API metadata
- feat: add optional bottling subtitles and migrate collection schema to version 10

## 1.14.2 - 2026-11-26

- fix: prevent analytics card text and chevron overflow
- docs: simplify README badges and showcase tasting editor with flavor radar

## 1.14.1 - 2026-11-26

- fix: apply canonical CSS formatting
- docs: provide localized screenshots for English README
- fix: reuse existing WCM application icon in README files
- fix: insurance action spacing

## 1.14.0 - 2026-11-26

- fix: clarify README description of data storage
- feat: separate distillery storage, harden collection transactions and generate searchable PDFs
- refactor: split settings, external tastings and tasting flights into versioned JSON stores
- fix: migrate collection schema to version 7 for purchase evidence
- feat: add insurance documentation and evidence export

## 1.13.1 - 2026-11-26

- fix: distinguish committed restore outcomes and expand persistence fault coverage
- fix: enforce restore validation, implement crash recovery and harden storage durability
- fix: make login throttling concurrency-safe and harden backend security
- refactor: organize backend routes by domain and enforce architectural boundaries
- refactor: enforce complete production JavaScript type checks and finalize JSDoc contracts
- refactor: improve production JSDoc contracts, expand semantic type checks and relax test documentation requirements
- refactor: eliminate synchronous rendering test workers and separate native DOM tests from unit tests
- refactor: stabilize browser tests, enforce semantic JSDoc contracts and simplify native DOM rendering
- refactor: improve JSDoc contracts and strengthen documentation validation
- refactor: separate photo editor and warehouse responsibilities and consolidate view models
- fix: migrate browser test fixtures to native RenderPlan mounting
- refactor: consolidate native rendering, semantic template bindings and frontend responsibilities
- refactor: simplify template bindings, unify rendering and separate frontend responsibilities
- refactor: centralize HTML templates and enforce directory structure
- refactor: remove strict line length enforcement and restore readable JavaScript formatting
- refactor: migrate frontend rendering to native DOM bindings and introduce view models
- refactor: extract frontend markup into external HTML templates
- fix: resolve formatting violations and improve JSDoc contracts
- fix: prevent accidental modal dismissal during text selection
- fix: correct cask classification and maturation phase preferences
- fix: eliminate port allocation race in TLS integration test

## 1.13.0 - 2026-11-25

- test: cover fully expanded tasting planner in visual regression
- fix: restore spacing below flight completion action
- feat: unify cask classification and update tasting planning help

## 1.12.6 - 2026-11-25

- fix(docs): remove redundant information about JSON file usability in README

## 1.12.5 - 2026-11-25

- style(ci): fix JavaScript formatting in visual comparison tests
- fix(ci): consistently apply visual pixel tolerance
- fix(ci): tolerate isolated rendering noise in visual comparisons
- fix(ci): enforce successful visual comparison before visual approval
- fix(ci): correct visual approval permissions and decouple status reporting from PR comments
- fix: clarify README description of JSON file usage

## 1.12.4 - 2026-11-25

- fix(ci): implement dynamic visual regression comparison and PR approval
- fix: correct dark mode contrast for filters and Whiskybase badges
- refactor: consolidate similar design system colors
- refactor: centralize UI colors and feature palettes
- refactor: consolidate UI buttons and remove cross-feature CSS dependencies

## 1.12.3 - 2026-11-24

- fix: standardize test status messages in release generator

## 1.12.2 - 2026-11-24

- refactor: remove documentation impact checks and update related guidelines
- style(css): format stylesheets and enforce formatting in CI
- docs(jsdoc): document named functions and enforce complete contracts
- style(javascript): rebase Google formatting and JSDoc checks onto develop

## 1.12.1 - 2026-11-23

- test(design-system): stabilize visual regression checks and update artifact action
- style(javascript): enforce Google formatting and document public UI APIs
- docs: align documentation with current implementation and enforce updates
- fix(design-system): prevent trailing period in bottling titles
- refactor(design-system): simplify component structure and remove unused abstractions
- test(design-system): add final browser and visual regression safeguards
- refactor(design-system): clean up legacy styles and migrate remaining views
- refactor(design-system): unify content panels, detail fields and empty states
- fix(modals): honor explicit assignment dialog width
- refactor(design-system): unify modal controls, form fields and dialogs
- refactor(design-system): unify page headers, section headings and navigation
- refactor(design-system): centralize design tokens and shared layout foundations

## 1.12.0 - 2026-11-23

- fix: improve modal behavior to preserve scrollbar track and prevent content shift during modal opening
- feat: enhance flight planning help functionality and preserve modal state
- docs: update README to streamline features and improve clarity on installation and security
- feat: enhance flight planning help and cask classification
- docs: update README with enhanced features and functionality descriptions; remove outdated code review documents
- feat: add file preview functionality for various document types with download fallback

## 1.11.0 - 2026-11-22

- fix: Missing schema update, harmonized various back link implementations
- feat(tasting): add optional rating comment field and update UI
- feat: update tasting summary layout to improve navigation and display of latest tastings
- refactor: remove unused whisky color display and update tasting summary layout for improved clarity
- fix: tasting summary layout and styles for improved UI/UX
- feat: enhance tasting summary to include compact flavor radar and color display, with responsive styles
- test: enhance overview quick filters to include flavor filter visibility and accessibility checks
- feat: Implement planned tasting flights with validation and persistence, added new filtering for tasting profiles
- feat: enhance toast notifications with dismissible close button and accessibility features

## 1.10.0 - 2026-11-21

- test: verify column configuration persistence across page reloads in collection table
- fix: persist collection view and correct sorting test
- test: improve collection table and layout tests for visibility and positioning
- fix: fix toolbar visibility checks and enhance advanced filter functionality in tests
- feat: enhance collection table with configurable columns and sorting
- feat: enhance collection filters with toggle functionality and improved UI

## 1.9.0 - 2026-11-21

- feat: add emptied date tracking for bottles, including validation and export support
- feat: enhance warehouse bottle navigation with return to bottling support and localization updates
- feat: add photo zoom functionality with controls and localization support
- fix: support PNG format as fallback for edited images and update error messages
- fix: show missing bottling and bottle details

## 1.8.0 - 2026-11-20

- fix: enhance warehouse finder tests with additional bottle dimming assertions
- fix: enhance warehouse UI with improved furniture photo management and actions
- feat: implement warehouse bottle finder with pagination and location assignment

## 1.7.0 - 2026-11-19

- feat: update branding to "Whisky Collection Manager" across multiple files and enhance authentication UI
- fix(docs): correct heading formatting in TESTSTATUS.md and update test assertions for changelog validation
- fix(docs): correct title formatting in TESTSTATUS.md
- feat(auth): implement optional login and user management features

## 1.6.2 - 2026-11-18

- fix: ensure NGINX tmpfs directories are writable by non-root user

## 1.6.1 - 2026-11-18

- fix: fix Let's Encrypt configuration

## 1.6.0 - 2026-11-18

- fix: improve custom whisky picker interaction with viewport-aware clicking and HEX value comparison
- feat: enhance whisky color management with custom HEX support and improved UI
- feat: update flavor profile to support ten axes and enhance tasting functionality
- feat: Add optional Let's Encrypt support with DNS-01 for public HTTPS endpoint

## 1.5.3 - 2026-11-17

- docs: update README and add new images for enhanced whisky collection management visuals
- fix: add error handling for missing backup management configuration and update localization for error messages
- fix: enhance backup diagnostics and error handling, including structured error codes and sensitive data redaction
- fix: ensure frontend imports are served and validate against HTTP allowlist
- fix: enhance backup worker diagnostics and error handling
- fix: prevent duplicate saves and use stable API error codes
- docs: update README to streamline project description and clarify development workflow
- docs(release): align documentation with protected main workflow
- chore(deps-dev): bump playwright-core from 1.65.0 to 1.65.1

## 1.5.2 - 2026-11-16

- fix(ci): correct generated release test status
- fix(ci): implement version PR workflow and synchronization for protected main

## 1.5.1 - 2026-11-16

- fix(release): synchronize versions on main and develop

## 1.5.0 - 2026-11-16

- fix(ci): make release cutover deterministic
- feat: implement local commit message validation with git hooks
- fix(ci): exclude historical commits from first release
- fix(ci): correct initial release transition and PR validation
- feat(release-automation): implement automated release planning and snapshot creation

## 1.4.0 - 2026-11-16

- B-5 abgeschlossen: historische CSS-/JS-Quelltexttests durch Browser-, Domain- und Deployment-Vertragspruefungen ersetzt

## 1.3.3 - 2026-11-16

- Flaschendetails: Der bisherige Button „Lagerort“ heißt nun „Umlagern“; beide Einstiegspunkte verwenden denselben sofort bedienbaren Dialog.
- Umlagerungsdialog kompakter: Flaschenkontext und bisheriger Lagerort auf Desktop in einer Zeile, darunter Raum/Möbel/Fach in einer Zeile; mobil übersichtlich gestapelt. Keine Änderung von Datenmodell, API oder Speicherverhalten.
- Browserregression für direkte Umlagerung aus den Flaschendetails und responsive Dialogmaße ergänzt.

## 1.3.2 - 2026-11-16

- Der Umlagerdialog zeigt den bisherigen Lagerort sowie Raum-, Möbel- und Fachauswahl sofort. Die zusaetzliche Aufklappaktion „Lagerort ändern“ und die daran gekoppelte Ausblendung des Speichern-Buttons entfallen, auch bei Mehrfachzuordnung.
- Browserregression fuer direktes Umlagern in ein anderes Fach und anschliessendes Entfernen der Zuordnung; beide Abläufe wurden zusaetzlich im Chromium-DOM-Modus gegen den echten Testserver getestet.
- B-5: Alte CSS-Regex-Pruefung fuer Lagerort-Radiobuttons entfernt und durch Messung der berechneten Darstellung im Chromium ersetzt; Source-Regex-Budget 754 -> 751. Keine Aenderung an Datenmodell, Migration oder API.

## 1.3.1 - 2026-11-16

- B-5: Redundante CSS-/Quelltext-Unit-Tests entfernt, fachliche Verhaltenspruefungen erhalten. Acht neue Chromium-Tests messen mobile/desktop Layouts, Navigation, Kartenfarben und Einstellungen zur Laufzeit.
- Bestehendes Regex-Assertion-Budget von 933 auf 754 gesenkt; Altbestand (insbesondere Lager/3D) verbleibt bis zu gleichwertiger Laufzeitabdeckung.
- Architekturregeln verbieten neue native Browser-Bestaetigungsdialoge und historische Versionsueberschriften in aktuellen Fachdokumenten. Keine Aenderung an Schema, Persistenz oder API.

## 1.3.0 - 2026-11-16

- B-1: Einheitlicher DOM-Abgleich fuer regulaere Ansichten; normale Startseiten- und Kartenereignisse zentral delegiert. Interaktive Karten-, Lager-, SVG-, Drag- und 3D-Inseln werden mit eindeutigem Widget-Lebenszyklus aktualisiert.
- B-2: Revisionsgepruefte, ID-basierte Mutationsdeltas fuer Sammlung und Lager; bestehende API bleibt ohne opt-in unveraendert. Der Client vermeidet nach erfolgreichen Schreibvorgaengen Komplettabrufe und laedt bei veralteter Revision sicher neu.
- B-5: Neue Integrationstests fuer unveraenderte API-Vertraege, Cache-/Delta-Rekonstruktion und Manifest-Sicherheit; neue Quelltext-Regex-Assertions per Architekturregel untersagt. CSS-Quelltextpruefungen durch echte Chromium-Layoutpruefungen ersetzt. Der historische Bestand an Regex-Tests bleibt als kontrolliertes Abbaubudget erhalten.
- B-6: Testhistorie als kompakter Index statt duplizierter Langberichte; aktuelle Architektur-, API-, Foto- und Upgrade-Dokumentation konsolidiert. SHA-256-Quellmanifest pro Release mit nichtdestruktivem ZIP-Upgrade-Audit; keine Bestandsdateien werden entfernt.
- Datenhaltung, Schema 5 und Backup-/Restore-Migration unveraendert. Chromium-DOM-Suite und CI-Abnahme werden im jeweiligen Teststatus getrennt ausgewiesen.

## 1.2.1 - 2026-11-16

- CI-Regression bei mehreren datierten Verkostungen: Waehrend eines noch laufenden POST-Speichervorgangs werden Ruecknavigation und erneutes Speichern gesperrt; kein veralteter Listenstand oder spaetes Zurueckspringen in den Editor.
- Browser-Regressionstests pruefen explizit einen verzögerten POST, den Erhalt beider Verkostungen und die Wiederholbarkeit nach einem HTTP-500-Fehler.

## 1.2.0 - 2026-11-16

- Review B-1: Generischen DOM-Abgleich fuer die Verkostungsstartseite und Verkostungslisten aktiviert, nicht fuer den Editor oder die Flight-Drag-Ansicht.
- Review B-2: Verkostungs-/Flight-Mutationen und gespeicherte Fotoreihenfolgen laden nur die Sammlung; unbeteiligte Lagerdaten werden nicht erneut abgefragt.
- Review B-5: Zwei fragile CSS-/Quelltext-Regex-Tests durch Browser-Pruefungen berechneter Layoutregeln ersetzt; Chromium-Test fuer Verkostungs-UI und scoped Refresh ergaenzt.
- Review B-6: Kuenftige Release-Bumps archivieren kompakte historische Testergebnisse statt den ganzen alten Teststatus zu duplizieren.

## 1.1.0 - 2026-11-16

- Review B-1/B-2/B-6: DOM-Abgleich fuer Settings/Hilfe, gezielter Sammlungsrefresh und sicheres Upgrade-Audit

## 1.0.2 - 2026-11-16

- CI-Browserregressionen: eindeutige Foto-Keys beim DOM-Abgleich, Schema-5-Testdaten und Verkostungs-Loeschtest korrigiert

## 1.0.1 - 2026-11-16

- B-3: verlustfreie Schema-5-Migration aller Bestands- und Lagerdaten; ausschliesslich alte Verkostungsdaten entfallen

## 1.0.0 - 2026-11-16

- **Zurueckgezogen: Diese fehlerhafte Version darf nicht installiert werden; sie setzt Sammlungs- und Lagerdaten bei Schema 4 zurueck. Korrigierter Nachfolger: v1.0.1.**
- Schema 5 ohne Altdatenmigration; gemeinsame Fachmodule, API-Cache mit ETags, DOM-Regionen und fachlich getrennte Browsertests

## 0.28.9 - 2026-11-16

- Code-Review A-3: Aktionen geben einen expliziten Erfolgs-/Fehlerstatus zurueck; fehlgeschlagene Mutationen loesen keine Navigation, kein Modal-Schliessen und keine Erfolgsmeldung mehr aus. Bestaetigungen bleiben fuer erneuten Versuch offen.
- Code-Review A-4: Statische Dateien inklusive AI-Modell, WASM und Vendor-JavaScript erhalten `ETag` und `Last-Modified`; bedingte GETs liefern `304 Not Modified`. Unversionierte Dateien bleiben revalidierungspflichtig.
- B-1.1: Statische Schutzregel fuer neue Direktlistener in Views mit expliziter Bestands-Ausnahmeliste.
- CI-Regression: `teststatus.test.js` akzeptiert korrekte Browserergebnisse mit Zahlenangaben (`80 bestanden`), ohne fehlgeschlagene/laengst nicht absolvierte Browserpruefungen als bestanden auszugeben.
- Neue Unit-/Integrationstests fuer Aktionsausgaenge und HTTP-Cache sowie Browser-Regression fuer fehlgeschlagenes Verkostungs-DELETE.

## 0.28.8 - 2026-11-16

- Review-Fixes: doppelte Datei- und Foto-Uploads verhindern, Browser-Tests und Flight-Validierung korrigieren.

## 0.28.7 - 2026-11-16

- Race-Condition in der Testserver-Portvergabe beseitigt: Jeder isolierte Integrationstest-Server bindet selbst einen freien Port und meldet ihn erst nach erfolgreichem Start per IPC.
- Regressionstest fuer parallele Testserver und getrennte Sammlungsdaten ergaenzt.

## 0.28.6 - 2026-11-16

- Beim Loeschen von Fotos und Dateien sowie anderen Aktualisierungen derselben Seite bleibt die Scrollposition ohne Sprung oder sanftes Zurueckscrollen erhalten.
- Gemeinsames App-Rendering behaelt Header, modale Ebene und unveraenderte Detailabschnitte im DOM; bei einem geaenderten Abfuellungsfoto bleibt die Bildhoehe waehrend des Ladens stabil.
- Dialog- und Navigations-Scrollpositionen werden sofort statt animiert wiederhergestellt; Fotogalerien erhalten keine doppelten Drag-Handler.

## 0.28.5 - 2026-11-16

- Flaschenkarte: ein Kartenrahmen, dreispaltige Daten ohne Linien und volle Breite fuer Fotos und Nachweise

## 0.28.4 - 2026-11-16

- Flaschendaten an Abfuellungsdaten angepasst und Fotogalerie platzsparend neben der Bildvorschau angeordnet.

## 0.28.3 - 2026-11-16

- Flaschenkarte mit grosser Fotovorschau, geordneten Stammdaten und vollstaendiger Foto- und Nachweisverwaltung neu gestaltet.

## 0.28.2 - 2026-11-16

- Integrierte Hilfe um aktuelle Verkostungsnotizen und Tasting-Flights erweitert und veraltete Abfuellungsanleitungen korrigiert.

## 0.28.1 - 2026-11-16

- Tasting-Flight: Glencairn-Bewertungen einheitlich ausrichten und Verkostungsreihenfolge per Drag-and-drop ändern.

## 0.28.0 - 2026-11-15

- Tasting-Flights als optionale Gruppierung von Verkostungsnotizen mit Reihenfolge und gemeinsamem Kommentar; maximal ein Flight pro Notiz.

## 0.27.12 - 2026-11-15

- Fehlenden Benachrichtigungsimport bei Flaschen-Anhaengen und Foto-Uploads behoben; nach dem Upload wird die Detailansicht wieder aktualisiert.
- Browserregressionstests fuer Filter, Verkostungen, Dialoge und Fotoaktionen an die aktuelle Bedienung angepasst; im DOM-Browsermodus bleibt der simulierte KI-Lauf erreichbar.

## 0.27.11 - 2026-11-15

- Filterleiste der Sammlung so angepasst, dass die Select-Texte nicht abgeschnitten werden.

## 0.27.10 - 2026-11-15

- Verkostungsdetails: Optional-Hinweis beim Titel nur im Bearbeitungsmodus anzeigen.

## 0.27.9 - 2026-11-15

- Verkostungsdatum, Titel und Editieraktionen in einer Zeile angeordnet; Neue Verkostung auf der Abfuellungsdetailseite oberhalb der Kachel platziert.

## 0.27.8 - 2026-11-15

- Verkostungsaktionen in die Kacheln verschoben, Abstaende und Glencairn-Ausrichtung korrigiert sowie Plus-Icons vereinheitlicht

## 0.27.7 - 2026-11-15

- Verkostungsdarstellung vereinheitlicht: Bearbeiten im Datenblock, Ausrichtung von Bewertungen, Farbe und Radar sowie Navigation und Abfuellungsfoto korrigiert.

## 0.27.6 - 2026-11-15

- Abfüllungsfoto (dasselbe Titelbild wie in den Abfüllungsdetails) im Verkostungs-Infoblock und dezentere Glencairn-Anzeige ohne Badge-Hintergrund in der Sammlung
- Verkostungsnotizen nach dem Speichern zunächst nur lesend öffnen; Stift-Button schaltet den Editor frei, „Fertig“ schaltet zurück. Neue Verkostungen bleiben direkt bearbeitbar.
- Link „Zu den Abfüllungsdetails“ im Infoblock vorhandener Sammlungsabfüllungen auf Verkostungsseiten; keine Verknüpfung bei externen Einzelverkostungen.

## 0.27.5 - 2026-11-15

- Bereich und Navigation heißen „Verkostungsnotizen“ (englisch „Tasting notes“); keine redundanten Seitentitel.
- Zurück-Links auf allen Verkostungsunterseiten oberhalb des kompletten Seitenkopfs; ganze Listenzeilen sind direkt und per Tastatur öffenbar.
- Letzte Bewertung erscheint als fünf anteilig gefüllte Glencairn-Gläser im Bild der Sammlungskarte. Neuer Schnellfilter nach Bewertungsbereich bzw. unbewerteten Abfüllungen.
- Glencairn-Symbol in der Seitennavigation für ein mit den übrigen Icons vergleichbares optisches Gewicht angepasst.
- Externe Einzelverkostungen lassen sich über einen Auswahldialog einer vorhandenen Sammlungsabfüllung zuordnen; serverseitig atomar verschoben, ohne Duplikate oder Verlust von Datum und Notizen.

## 0.27.4 - 2026-11-15

- Verkostungsseiten: Navigation unter dem Header, flache Listen wie im Lager und externe Abfuellungsinfos mit getrenntem Bearbeitungsmodus

## 0.27.3 - 2026-11-15

- Verkostungsseiten: allgemeine Seitenüberschriften ohne Icon, Abfüllungsinformationen als erster Inhaltsblock, Notizfelder dauerhaft am oberen Label ausgerichtet; globaler App-Header und Abfüllungsdetails unverändert

## 0.27.2 - 2026-11-15

- Verkostungsseiten vereinheitlicht, Glencairn-Seitenicon und Abfüllungsangaben ergänzt; externe Verkostungen ohne separate Flaschenverwaltung.

## 0.27.1 - 2026-11-15

- Überschriftenbereich der Verkostungsstartseite an Analyse und andere Hauptseiten angeglichen; globaler App-Header unverändert.

## 0.27.0 - 2026-11-15

- Eigenständige Verkostungsstartseite, externe Whisky-Verkostungen ohne Sammlungseintrag und Zurücksetzen des Geschmacksprofils

## 0.26.0 - 2026-11-15

- Eigenständige Verkostungen je Abfüllung mit chronologischer Übersicht und Bewertungszusammenfassung

## 0.25.5 - 2026-11-15

- Verkostung: Farbauswahl eindeutig markieren, Entfernen-Aktionen in Panel-Titelleisten und Bewertung als einzelnes editierbares Punktefeld

## 0.25.4 - 2026-11-15

- Verkostung in vier konsistente Inhaltsbereiche gliedern: Farbe separat, Radar und Regler gemeinsam, Notizen und Gesamtbewertung darunter; keine redundante Bewertungserklaerung

## 0.25.3 - 2026-11-15

- Verkostungsblock im Analyse-Stil einheitlich abgesetzt; Glencairn-Gläser zeigen Bewertungsanteile durch goldene Füllhöhe im Kelch und exakte Punktzahl.

## 0.25.2 - 2026-11-15

- Verkostungsansicht: Farben links im 3x4-Raster, Radardiagramm mittig und kompakte 2x4-Achsenregler rechts; responsive Ansicht vereinheitlicht

## 0.25.1 - 2026-11-15

- Abfüllungsdetails: Bild- und Datenblock gleich hoch, ohne das Flaschenbild zu beschneiden.
- Geschmacksprofil als kompakte dreispaltige Ansicht mit Radardiagramm und zwei Vierergruppen verkürzter Regler.
- Originalgetreue Glencairn-Bewertungsicons nach der gelieferten Vorlage; manuelle Werte von 0 bis 100 mit einer Nachkommastelle (z. B. 87,5) ergänzen die Glas-Auswahl.
- Zwölfstufige, optionale Whiskyfarbskala auf Abfüllungsebene mit unveränderlichen Farben in Light- und Darkmode.
- Verkostungsablauf: Farbe, Geschmacksprofil, Notizen, Gesamtbewertung; Undo/Redo nur als Icon-Buttons und mit gemeinsamer seitenlokaler Historie.
- Serverseitige Farbvalidierung, zweisprachige Beschriftung sowie zusätzliche Unit- und Browser-Regressionstests.

## 0.25.0 - 2026-11-15

- Abfuellungsbezogene Verkostung mit Glencairn-Bewertung, verlustfreier Migration, direkter Detailbearbeitung und bereinigter Hilfe sowie Moebelfotos

## 0.24.0 - 2026-11-15

- Abfuellungsbezogenes interaktives Geschmacksprofil mit acht sprachabhaengig beschrifteten Achsen (0–10), SVG-Radar und nativen Reglern; englisch **Feinty**, deutsch **Alkoholisch**.
- Fachbearbeitung: Vorheriges/Naechstes mit Speichern/Verwerfen/Abbrechen bei ungespeicherten Eingaben; geaenderte Kapazitaeten sofort in der offenen Regalansicht sichtbar.
- Moebelfotos: bis zu 24 Bilder je Moebel hochladen, ansehen, sortieren und loeschen; Bilddateien und Zuordnungen Bestandteil des verschluesselten ZIP-Backups.
- Modals: zentrale Scrollsperre fuer den Seitenhintergrund mit Erhalt der Seitenposition und scrollbar bleibendem Modalinhalt.
- Hilfe: konkrete aufklappbare technische Backup-Anleitungen fuer zentrales Passwort, Admin-Schluessel, USB, NAS, Dropbox/OneDrive und weitere Rclone-Ziele samt Restore; weitere Hilfethemen ergaenzt.

## 0.23.6 - 2026-11-14

- Browser-Regressionstests an Einstellungsnavigation und geaendertes Karten-Zoomverhalten angepasst; Kartenmarker uebernehmen Destillerie-Anzeigemodus ohne Rezentrierung

## 0.23.5 - 2026-11-14

- Einstellungen: Abstand zwischen Allgemein-Ueberschrift und Inhaltsblock um 2 px angleichen

## 0.23.4 - 2026-11-14

- Analyse: Filterleiste verwendet im Darkmode dunkle Flaeche und themengerechte Rahmenfarbe.

## 0.23.3 - 2026-11-14

- Lager-Ablage: Suche exakt zwischen Flaschenzaehler und Seitennavigation in derselben Footer-Zeile; Suchfokus bleibt beim Filtern erhalten. Allgemeine Einstellungen: gleicher Abstand zwischen Bereichsueberschrift und Panel wie in den anderen Gruppen. Raumkopf: eckiger Rahmen. Hilfe: freigegebene Darstellung des rechten Inhalts als eckiges, weisses Analyse-Panel mit Abschnittsueberschrift ausserhalb; linke Navigation unveraendert.

## 0.23.2 - 2026-11-14

- Die vollstaendige unveraenderte Startseitenbeschreibung steht auf Desktopbreiten in einer einzigen Zeile (bei schmalen Telefonansichten weiterhin responsiver Umbruch).
- Suche nach nicht zugeordneten Flaschen in den Footer der Ablage verschoben, ohne sichtbares Label; Placeholder benennt Flaschenname und Inventarnummer.
- Einstellungen erhalten dieselben eckigen, weiss hinterlegten Analyse-Panels; Inhaltspaneele in Sammlung, Analyse, Hilfe, Lager und Karte verwenden eine gemeinsame eckige Formensprache statt abwechselnd gerundeter Rahmen.
- Seitenabhaengige Breiten der linken Navigation; Hilfe nutzt auf Tablets den Bereichswaehler, um lange Themenbezeichnungen nicht umzubrechen. Browser-Favicon zeigt das goldene Logo transparent, iOS-Icon unveraendert.

## 0.23.1 - 2026-11-14

- Lager-Ablagehinweis entfernt, Hero-Saetze auf Desktop einzeilig und Destillerienliste ohne eigenen Scrollbereich; Einstellungen als flache Inhaltsbereiche.

## 0.23.0 - 2026-11-14

- Gemeinsame Seitennavigation fuer Lager und Einstellungen; Hilfe als ruhiger Analyse-Inhaltsbereich, einheitliche Abstaende und korrigierte Textumbrueche ohne Aenderung der Originaltexte.
- iOS-PWA-Icon mit deckendem Logo und Apple-Touch-Icon-Rootpfad; Lagerort-Modal mit hervorgehobener aktueller Position und standardmaessig eingeklappter Bearbeitung.

## 0.22.0 - 2026-11-14

- Analyse und Hilfe: gemeinsame Desktop-Seitennavigation mit gerader goldener Aktivlinie; unter 1181 px ein mobiler Bereichswaehler statt horizontaler Reiter.
- Hilfe: breitere Navigation ohne umgebrochene Desktop-Themennamen und gegliederte, nummerierte Anleitungen im eckigen Inhaltsfeld.
- Sammlung: Filterbereich mit gleichmaessigen responsiven Zeilen; originaler Hero-Text bleibt erhalten und bricht auf Desktopbreite zwischen den beiden Saetzen um.
- Analyse: Filterraster ohne isolierten Zuruecksetzen-Button bei Tabletbreite; Kennzahlen und Inhaltselemente orientieren sich weiter an der Sammlungsseite, die feste Punchline bleibt bestehen.

## 0.21.4 - 2026-11-14

- Hilfe mit denselben horizontalen Themenreitern wie Analyse: jeweils ein Themenbereich sichtbar, inklusive Tastaturbedienung
- Hilfeseite ohne eingeschraenkte Inhaltsbreite und lange Erklaertexte im Inhalt statt im Seitenkopf
- Originaltexte der Startseiten- und Hilfebeschreibung unveraendert beibehalten
- Einheitliche Kennzahlen-Kacheln in Analyse und Lager auf Basis der vier Sammlungs-Kacheln (goldene Oberkante, Typografie, Abstaende, mobile Spalten)
- Analyse: feste Punchline "Das Wichtigste auf einen Blick." unabhaengig vom aktiven Reiter

## 0.21.3 - 2026-11-14

- Seitenheader und Inhaltsbreite vereinheitlicht; Hilfeseite besser lesbar und Einstellungen mit Untertitel

## 0.21.2 - 2026-11-14

- Analyse: Untertitel auf der Uebersichtsseite mit abschliessendem Punkt versehen
- Hilfe: kurze Punchline statt einer langen Themenaufzaehlung; konkrete Einleitung im Seiteninhalt beibehalten

## 0.21.1 - 2026-11-14

- Hilfeseite: Einleitung durch konkrete Themen und Anwendungsbeispiele ersetzen

## 0.21.0 - 2026-11-14

- Landkarte: Umschalten zwischen Bestands- und Gesamtkatalog aktualisiert nur Marker, Legende und Zaehler und behaelt Kartenmittelpunkt sowie Zoom
- Neue Hauptseite Hilfe (Deutsch/Englisch) mit Bedienhinweisen zu Sammlung, Blends, Lager, Landkarte, Fotos, Analysen, Backups und Datenhaltung
- Lange Erklaertexte aus Raumplan, Regalwand, Fach- und Abfuellungsformularen, Einstellungen und Analyse entfernt; wichtige Sicherheitswarnungen bleiben sichtbar

## 0.20.1 - 2026-11-14

- GitHub-Release-Upload der Offline-Docker-Archive ohne lokalen Git-Checkout reparieren; Repository fuer beide Upload-Schritte explizit setzen und Regressionstest ergaenzen

## 0.20.0 - 2026-11-14

- Offline-Release-Artefakte fuer npm, KI-Modelle und ARM64/AMD64-Docker-Images mit verifizierter Wiederherstellung
- Release-Archive mit SHA-256-Pruefung auf konfigurierten USB-/NAS-Backupzielen ablegen, ohne die verschluesselten Sammlungsbackups zu vergroessern

## 0.19.16 - 2026-11-14

- Raumloeschung mit belegten Faechern: Bestaetigung zum atomaren Entfernen aller Lagerzuordnungen und anschliessendem Loeschen des Raums

## 0.19.15 - 2026-11-14

- Browser-Regressionstests fuer Raumplan, verschachtelte Modals und Moebelverwaltung an aktuelle Oberflaeche anpassen

## 0.19.14 - 2026-11-14

- Fachuebersicht: Flaschenbilder ohne Dialogaktion; direkte Aktionen und Modal-Rueckkehr bleiben erhalten

## 0.19.13 - 2026-11-14

- Regalwand-Flaschen per Doppelklick oeffnen; verschachtelte Modals bewahren ihre Vorgänger und kehren beim Schliessen zurueck

## 0.19.12 - 2026-11-14

- Moebelmodal: Klick auf eine Flasche oeffnet wieder die Einzel-Flaschenvorschau mit Umlagern und Zu den Flaschendetails, nicht die Fachuebersicht; redundanten Flaschen-anzeigen-Button entfernen
- Regalwand: Vorschau einer einzelnen markierten Flasche zeigt deren Einzeldaten statt des ganzen Fachs; Fach-Doppelklick und Mehrfachauswahl bleiben erhalten

## 0.19.11 - 2026-11-14

- Fachinhalt-Modal ohne Flaschenauswahl; Markierung in der Regalwand innerhalb der Flaschenplaetze halten

## 0.19.10 - 2026-11-14

- Platzhaltergrafik in Sammlungskacheln an die sichtbare Hoehe echter Flaschenfotos angleichen, ohne deren Darstellung zu veraendern
- Platzhaltergrafik auf der Detailseite farblich an die Sammlung angleichen; im Dark Mode bleibt das Goldmotiv sichtbar

## 0.19.9 - 2026-11-14

- Platzhaltergrafik in Uebersichtskacheln verkleinern und im Fachinhalt-Modal vereinheitlichen
- README als kompakten Projekteinstieg ueberarbeiten; versionsspezifische Aenderungen und technische Details auf Changelog/Fachdokumentation verweisen

## 0.19.8 - 2026-11-14

- Fachinhalt in Raumplan und Regalansicht mit direkten Flaschenaktionen, Inventarnummer, Alkoholgehalt und Status

## 0.19.7 - 2026-11-14

- 3D-Raumplan: Doppelklick auf belegtes Fach oeffnet Fachinhalt als Modal ohne Reiterwechsel; leere Faecher bleiben geschlossen
- README: Vollstaendige Programmierung durch ChatGPT sowie Anforderungs-/Korrekturvorgaben durch den Projektinitiator und regelmaessige Code-Reviews mit Claude dokumentiert

## 0.19.6 - 2026-11-14

- Oberstes Fach: Abstand zwischen Holzrahmen und Fachbeschriftung angleichen

## 0.19.5 - 2026-11-14

- Regalwand: Hinweis fuer leere belegbare Faecher auf dieselbe Schriftgroesse wie Nicht belegbar reduzieren

## 0.19.4 - 2026-11-14

- Regalwand: Moebelmodal ueber internes Bearbeiten-Icon mit Namens-Tooltip oeffnen; bei Kapazitaet 0 keine 0/0-Anzeige

## 0.19.3 - 2026-11-14

- Kapazitaetsueberschreitungen werden per deutschem/englischem Anwendungsmodal bestaetigt; beim Schliessen bleibt die vorherige Zuordnung unveraendert und ein bestehender Zuordnungsdialog erhalten.
- Gestapelte Moebel zeigen ihre Namen vor der Fachbezeichnung im normalen Layout statt in einer ueberlappenden absoluten Position; Regressionstests fuer beide Faelle.

## 0.19.2 - 2026-11-14

- Nicht belegbare Faecher ohne Fachmodal; optional bestaetigte automatische Kapazitaetserhoehung beim Umlagern

## 0.19.1 - 2026-11-14

- Fachmodal per Doppelklick auf die Fachflaeche statt einfachem Klick; Flaschenauswahl und Drag-and-drop bleiben unveraendert

## 0.19.0 - 2026-11-14

- Auswahlaktionen und die standardmaessig eingeklappte Ablage "Nicht zugeordnet" teilen sich in der Regalwand eine kompakte Werkzeugleiste. Die Ablage klappt ohne zweite Kopfzeile innerhalb desselben Bereichs auf.
- Kompakter gemeinsamer Raumtransfer-Dialog mit Export- und Import-Reitern, statt separater Aktionen; optionaler Transfer von Flaschenzuordnungen und komplette Fachbelegung in eigenem Modal statt horizontalem Fach-Scrollen.
- Raumtransfer als JSON mit Mehrfachauswahl, Importvorschau, sicherem Ueberspringen bestehender Raeume, optionalem Ersetzen leerer Raeume, ID-/Inventarnummer-Abgleich und atomarer Uebernahme.
- Regalwand zeigt maximal fuenf Flaschen in der Frontansicht und eine Restzahl. Neues Fachmodal zeigt alle Flaschen eines Fachs sowie vorhandene Metadaten und Auswahl-/Detailfunktionen.
- API-, Integrations- und Unit-Regressionstests fuer beide Funktionen hinzugefuegt.

## 0.18.6 - 2026-11-14

- Flaschenbilder und Flaschensymbole in den Faecherlisten des einzelnen Moebelmodals wiederhergestellt, ohne die Regalwand zu duplizieren.

## 0.18.5 - 2026-11-14

- Virtuelle Ablage „Nicht zugeordnet“ ist initial eingeklappt und behaelt ihren Aufklappzustand beim Neuzeichnen der Regalwand.
- Unter „Flaschen finden“ sind die Zeilen wieder linksbuendig; Alter, Erscheinungsjahr und Fasstyp werden in der Liste und der virtuellen Ablage aus bestehenden Abfuellungsdaten angezeigt.
- Lesende Lager-API um diese drei Metadaten ergaenzt, ohne Lagerdaten oder Zuordnungen zu veraendern; Regressionstests hinzugefuegt.

## 0.18.4 - 2026-11-14

- Virtuelle, global durchsuchbare Ablage fuer nicht zugeordnete Flaschen mit 24 Eintraegen je Seite und direktem Drag-and-drop in ein Fach; oberer Leerraum der Regalwand reduziert.
- Einzelmoebel-Modals enthalten nur das angeklickte Moebel und dessen Faecher. Mehrfachbearbeitung wurde in ein eigenes Modal mit hervorgehobenen Auswahlkacheln verlegt, ohne Checkboxen.
- Regressionstests fuer grosse Ablagen, Auswahl, Moebel-Modal und getrennte Mehrfachbearbeitung.

## 0.18.3 - 2026-11-14

- Regalwand nur einmal anzeigen, breite Obermoebel korrekt stapeln, Auswahl im Raumplan sichtbar machen und Scrollposition beim Umlagern behalten; Moebel- und Fachbearbeitung als Modal statt ausklappbarem Bereich.

## 0.18.2 - 2026-11-14

- Regalwand nach realen Raumpositionen und Montageebenen anordnen; Flaschen per Hervorhebung statt Checkboxen mehrfach auswaehlen.
- Lager-Unterseiten fachlich getrennt: Raumpläne nur für Raumgeometrie/2D/3D-Positionierung, Regalwand und Möbel-/Fach-/Flaschenverwaltung ausschließlich unter Regale & Fächer; direkter Wechsel aus Raumplan möglich.

## 0.18.1 - 2026-11-14

- Regalwand mit durchgehender Hoehe, massstabsgetreuen Schrank- und Fachhoehen sowie atomarer Mehrfachzuordnung von Flaschen

## 0.18.0 - 2026-11-14

- Raumweite virtuelle Regalwand mit Frontansichten aller Fachmoebel; Flaschen per Maus/Touch innerhalb und zwischen Regalen umlagern (inklusive Kapazitaetspruefung und Auto-Scroll)

## 0.17.15 - 2026-11-14

- npm start prepares missing dependencies, local cutout assets and initial HTTPS setup before launching the server

## 0.17.14 - 2026-11-14

- Erklaerende Klammerzusätze aus Abfüllungs- und Flaschenfeldbeschriftungen entfernt (DE/EN).

## 0.17.13 - 2026-11-13

- Beim Import-Refactoring umbenannte Browser-Foto-Fixture physisch in `photo-import-reference.png` umbenannt (Bildinhalt unverändert); alle fünf bestehenden Browserfälle behalten.
- `npm run check` prüft statisch referenzierte Test-Fixtures auf Existenz, sodass fehlende Dateien vor den Browser-Tests auffallen.

## 0.17.12 - 2026-11-13

- CI-Korrektur beim Upgrade von 0.17.10: Die zwei ersetzten Module `whiskybase/choice-template.js` und `whiskybase/distillery-matching.js` muessen aus dem Git-Index entfernt werden; ein ZIP-Ueberschreiben allein entfernt keine Dateien.
- Ausschliesslich auf das Fehlen des Wortes „Whiskybase“ im Quelltext oder in Markdown pruefende Tests entfernt. Verhaltenstests fuer Import, Quellenmarkierung und Payloads bleiben bestehen.
- README ergaenzt den konkreten `git rm`-Schritt fuer bestehende Arbeitsverzeichnisse.

## 0.17.11 - 2026-11-13

- Generische Importsteuerung in `public/js/features/import/` ausgelagert (Feldvorschau, Payload-Normalisierung, Destillerie-Abgleich, Bestätigung, Bildzuordnung). Quellenspezifischer Adapter übernimmt ausschließlich Payload-Validierung und Dublettenabgleich.
- `importReferencePhoto`, `fromImport`, `import-`-Selektoren und neutrale Übersetzungsschlüssel in allgemeinen Formularen und Ereignissen durch neutrale Bezeichnungen ersetzt.
- Bild-Zwischenspeicher unterstützt Referenzbilder ohne Anbieter-Markierung; alte Uploads, Quellenangaben, externe URLs, API-Pfade und Fragmentformat bleiben kompatibel.
- Tests für generische Importquellen und Kompatibilität bestehender Imports ergänzt; README und Architektur dokumentiert.

## 0.17.10 - 2026-11-13

- Fehlermeldungen lokalisiert: Fotoeditor, Dateien und API-Validierung mit deutschen/englischen Texten und englischem Fallback

## 0.17.9 - 2026-11-13

- Fotoeditor: Vorher/Nachher rendert sofort das unbeschnittene Original; gespeicherte Freistellungen ohne Verlust der Originalkorrekturen umschalten und loeschen.

## 0.17.8 - 2026-11-13

- Bildeditor: Vorschau und rechte Regler-/Tab-Spalte schließen auf Desktop wieder exakt bündig ab; die fehlerhafte zusätzliche Höhe von 44 Pixeln entfällt. Nur die Tab-Inhalte scrollen, Status- und Aktionsleiste bleiben klar getrennt.
- Statusmeldung unterhalb beider Spalten kompakt eingefasst; Abstände in der Dialogüberschrift und vor dem Speichern reduziert. Responsive Layout bei 1366×900, 1366×768, 1152×648, 844×390, 390×844 und 320×568 in Chromium geprüft.

## 0.17.7 - 2026-11-13

- Vorher/Nachher vergleicht auch bei einer neu erzeugten oder bereits gespeicherten Freistellung das vollständige Original mit dem transparenten Ergebnis. Bildkorrekturen, Auswahl und Speicherzustand bleiben unangetastet.
- Weißabgleich-Pipette als gut unterscheidbares SVG mit Glaskörper, Ballon und schmaler Spitze überarbeitet. Browser-Regression für die Freistellungs-Vorher/Nachher-Ansicht ergänzt.

## 0.17.6 - 2026-11-13

- Fotoeditor für neue Fotos ohne Freistellung oder bisherige Bildkorrekturen repariert: fehlende `cutout`-/`adjustment`-Daten werden korrekt erkannt und mit neutralen Reglerwerten initialisiert. Alte Freistellungen behalten ihre Einstellungen.
- Regressionstests für unbearbeitete neue Fotos und vorhandene Original-/Freistellungswerte ergänzt; gezielt in Chromium auf Desktop und Mobil geprüft.

## 0.17.5 - 2026-11-13

- Bildvarianten im Fotoeditor nur lokal umschalten; Auswahl und Korrekturen erst beim Speichern uebernehmen.
- Zoom und Vorher/Nachher als überlagernde Bedienelemente am Bildrand; Statushinweis unter der gesamten Editorbreite, ohne die feste Bildgröße zu verändern. Der rechte Reglerbereich nutzt die frei gewordene Höhe.

## 0.17.4 - 2026-11-13

- Bildeditor rechts in zwei Tabs aufgeteilt: Bildanpassungen und Freistellung (einschließlich Pinsel, Wiederherstellen und Entfernen); links bleibt das einzelne Vorschaubild beim Umschalten gleich groß. Mobile Ansicht bleibt separat scrollbar; Tabs unterstützen Pfeiltasten.
- Korrekturwerte bleiben beim Freistellen, nach dem gemeinsamen Speichern und beim erneuten Öffnen erhalten. Für ältere Freistellungen ohne eigene Korrekturwerte übernimmt der Editor beim Öffnen die bereits gespeicherten Werte des Originals, ohne dessen Bild als neue Freistellungsgrundlage zu verwenden.
- Freistellungen werden wieder in der Pixelauflösung des Original-Ausschnitts berechnet (bis maximal 4096 px statt pauschal 1600 px); nur bei der 10-MB-Dateigrenze wird stufenweise verkleinert. Der korrigierte WebP-Export nutzt bis zu 4096 px und versucht zuerst höhere Kompression bei gleichen Bildmaßen.
- Neue Regressionstests für Exportauflösung und Wiederherstellung älterer Bildkorrekturen; gezielter Chromium-Test mit synthetischer Maske belegt, dass freigestelltes WebP tatsächlich korrigierte Pixel und dieselben Bildmaße wie das PNG besitzt.

## 0.17.3 - 2026-11-13

- Ein einzelner Stift-Button öffnet den kombinierten Bildeditor; den redundanten Freistell-Button in der Galerie entfernt. Eine bestehende Freistellung lässt sich separat löschen, ohne die Originalbild-Korrekturen anzutasten.
- Weißabgleich-Pipette im Farbblock direkt links neben dem gruppenweisen Reset-Symbol platziert.
- Reiner Vorschau-Zoom (100–600 %, Mausrad, Touch und Schaltflächen) mit Verschieben ohne Änderung der gespeicherten Pixel.
- Neue Freistellmasken-Werkzeuge: Radierer, Wiederherstellen, anpassbare Pinselgröße und Strich-Rückgängig. Pinselstriche werden unabhängig von der Zoomstufe in Bildkoordinaten gespeichert und beim Export in voller Quellauflösung auf die Alpha-Maske angewendet. Original und Farbkorrekturen bleiben getrennt.
- Responsive Anordnung der Pinselwerkzeuge, überarbeitete ältere Browser-Selektoren und neue Brush-Unit- sowie Browser-Regressionstests.

## 0.17.2 - 2026-11-13

- Bildeditor und automatische Flaschenfreistellung in einem Dialog mit einer einzigen Vorschau vereint; das Scheren-Symbol öffnet denselben Editor wie der Stift.
- Freistellen nach Belichtung/Weißabgleich/weiteren Korrekturen übernimmt die aktuelle Bearbeitung ohne doppelte Anwendung; Freistellung und Original behalten getrennte nachbearbeitbare WebP-Ableitungen. Ein gemeinsamer API-Speichervorgang sichert Freistellung und Korrektur atomar.
- Scheren- und Stift-Button in der Galerie auf identische 28 × 28 Pixel gebracht; Reset-Symbole der Reglergruppen in der Kopfzeile platziert, ohne Schieberegler zu überlagern.
- Bestehende Bilddaten bleiben ohne Migration kompatibel; neue Unit-/Integrationstests und Chromium-Prüfungen sichern Speicherung und Bedienung.

## 0.17.1 - 2026-11-13

- Flaschenbild bearbeiten: Textschaltflaeche durch Stift-Icon ersetzt, analog Freistellungs-Icon.
- Eigener Reset-Icon-Button fuer die drei Reglergruppen Licht, Farbe und Details; andere Korrekturen bleiben erhalten.
- Weißabgleich-Pipette: Eine neutrale Flaeche per Ziehen oder Tippen im Foto markieren; Temperatur und Toenung werden aus den Originalpixeln berechnet. Transparente, ausgebrannte und zu dunkle Pixel werden ignoriert.

## 0.17.0 - 2026-11-13

- Nicht-destruktiven Flaschenbildeditor mit Live-Vorschau, Belichtung, Kontrast, Lichtern/Tiefen, Weißabgleich, Details, automatischer Korrektur und Vorher/Nachher ergänzt; getrennte, reversible WebP-Ableitung und sichere API mit Backup-Unterstützung.

- Achtung: Die neue Bildbearbeitung erweitert bestehende Bildobjekte optional um `adjustment` mit Einstellungen, Quellenpfad und WebP-Ableitung; Altbestände bleiben ohne Migration kompatibel.
- Umfangreiche Tests für die nicht-destruktive Speicherung und die Chromium-Bedienung; keine neue Laufzeit-Abhängigkeit.

## 0.16.17 - 2026-11-13

- Radio- und Checkbox-Markierungen in der Lagerzuordnung auf normale 18-Pixel-Groesse begrenzt; keine Layoutaenderungen.

## 0.16.16 - 2026-11-13

- Flaschenvorschau im Lagerort-Zuordnungsdialog korrigiert: Hochformatige Flaschenfotos bleiben vollständig innerhalb des festen Bildrahmens (72 × 96 Pixel, mobil 58 × 77 Pixel), ohne Verzerrung oder Abschneiden.
- CSS-Grid-Mindestgrößenproblem in Chrome durch unabhängig begrenzte Bildpositionierung behoben; Browser-Regressionstest prüft große Hochformatbilder auf Desktop und Smartphone.

## 0.16.15 - 2026-11-13

- Lagerort-Dialog neu gestaltet: betroffene Flasche und bisheriger Lagerort als kompakte Übersicht, getrennte Auswahl für Raum, Möbel und Fach, sichtbare Fachbelegung, klare Option „Ohne Lagerort“ und responsive Darstellung.
- Kartenfehler aus v0.16.14 behoben: Nach dem Speichern wird die bestehende Karteninstanz mit ihren Koordinaten und ihrer Zoomstufe beibehalten. Nur tatsächlich geänderte Destillenkoordinaten führen zum gezielten Zentrieren.
- Die Karten-Sidebar, Marker und Statistik werden nach einer Datenänderung direkt aktualisiert, ohne den Kartenausschnitt neu aufzubauen.
- Zusätzliche Unit- und Chromium-Regressionstests für Lagerort-Dialog und Kartenmittelpunkt; keine Änderung an Datenmodell, Importprotokoll oder Docker-Konfiguration.

## 0.16.14 - 2026-11-13

- Kartenansicht behaelt beim Speichern einer Destillenposition die Zoomstufe und zentriert nur den korrigierten Standort.

## 0.16.13 - 2026-11-13

- Fotos auf der Abfuellungsdetailseite lassen sich in Chrome jetzt per Pointer-Events statt nativem HTML-Drag-and-Drop umsortieren; das Ziel wird beim Loslassen bestimmt und ein abgebrochener Drag speichert nichts.
- Mit der Maus kann auch am Vorschaubild gezogen werden; ein normaler Klick oeffnet weiterhin die Grossansicht. Touch-Bedienung ueber den Griff und Pfeiltasten-Buttons bleiben erhalten. Browser-Regressionstest und Unit-Tests fuer die Reihenfolge hinzugefuegt.

## 0.16.12 - 2026-11-12

- Release-Bump synchronisiert jetzt automatisch docs/TESTSTATUS.md, archiviert den vorherigen Pruefbericht und markiert neue Pruefungen als ausstehend. release:check validiert den Teststatus ebenfalls; Regressionstests ergaenzt. Anwendungslogik und Deployment bleiben unveraendert.

## 0.16.11 - 2026-11-13

- Dependabot-Update von playwright-core auf 1.65.0 uebernommen und Release-/Docker-Tests auf konsistente, fest gepinnte Versionen umgestellt.

## 0.16.10 - 2026-11-12

- Alten HTML-Import und vorherige Fragmentformate entfernt; nur neues generisches Importprotokoll, externe Erweiterung ausgelagert und Dokumentation neutralisiert

## 0.16.9 - 2026-11-12

- Optionale Browsererweiterung in separates privates Paket ausgelagert; Importoberflaeche nur noch bei eingehenden Daten sichtbar

## 0.16.8 - 2026-11-12

- Fehlenden analyzeBottleMask-Import im Regressionstest für transparente Flaschen ergänzt; CI-ReferenceError behoben.

## 0.16.7 - 2026-11-12

- Freistellung richtet Flaschen mit moderater Neigung bis 20 Grad aus statt sie ab 12 Grad unveraendert zu lassen; Regressionstests fuer beide Drehrichtungen.

## 0.16.6 - 2026-11-12

- Docker-Laufzeit auf Debian Slim umgestellt, damit Node.js 22 auf Raspberry Pi 4 ARM64 startet; Restic, Rclone und SSH-Client weiter enthalten

## 0.16.5 - 2026-11-12

- Regalfaecher: Flaschenklick zeigt Detail-Modal mit Foto, Lagerangaben, separatem Umlagern und Link zur gezielt markierten Flasche auf der Detailseite

## 0.16.4 - 2026-11-12

- Freistellung: breite halbtransparente Maskensaume auf eine schmale Antialias-Kante reduzieren

## 0.16.3 - 2026-11-12

- Freistellung: zentrale zusammenhaengende Flaschenkontur isolieren, leichte Schraeglage automatisch ausrichten und das transparente 2:3-Ergebnis oben/unten pixelgenau beschneiden

## 0.16.2 - 2026-11-12

- Freigestellte Flaschen anhand der erkannten Kontur automatisch auf transparentes 2:3 zuschneiden; redundanten Button „Neu freistellen“ aus der Vorschau entfernen.
- Freistellungsdialog: Original und Ergebnis werden vollständig ohne Bildbeschnitt angezeigt; größere Vorschau auf Desktop, untereinander angeordnete Bilder auf kleinen Bildschirmen. Browser-Regressionstest für unterschiedliche Bildformate und Viewports.

## 0.16.1 - 2026-11-12

- ONNX-Runtime-Module (.mjs) mit korrektem JavaScript-MIME-Typ ausliefern, damit die lokale Flaschenfreistellung im Browser starten kann

## 0.16.0 - 2026-11-12

- Lokale KI-Freistellung für Flaschenfotos mit ONNX Runtime Web und U²-Netp: Foto per Kamera oder Upload, Original-/Ergebnisvergleich, bestätigte Speicherung, Umschalten und Entfernen der Freistellung.
- Optionale transparente PNG-Ableitungen je Foto in Schema 4. Sammlung, Detail und Lager verwenden die gewählte Bildvariante; Originaldateien bleiben erhalten. Vorhandene AES-ZIP-Backups enthalten beide Dateien.
- Neue JSON- und Origin-geschützte Foto-Endpunkte; Validierung und Regressionstests für Speicherung, Original-Erhalt, ZIP-Backup und Bildauswahl.
- KI-Dateien werden beim Docker-Build oder über `npm run cutout:prepare` fest versioniert und lokal bereitgestellt. Die tatsächliche ONNX-Inferenz benötigt eine separate Browser-/Geräteabnahme; die Dateien konnten in der Arbeitsumgebung nicht heruntergeladen werden.

## 0.15.15 - 2026-11-12

- Dauerhafte Scrollbar-Spur statt hellem Gutter-Streifen, engerer initialer 3D-Raumausschnitt und README-Galerie mit GUI-Screenshots

- Die Root-Scrollbar verwendet `overflow-y: scroll` statt `scrollbar-gutter: stable`: weniger auffaelliger rechter Rand bei kurzen Seiten und offenen Menues, bei weiterhin stabilem Seitenlayout.
- Initiale orthografische 3D-Raumansicht vergroessert: Der gesamte Raum wird mit kleiner Sicherheitsreserve eingepasst und nutzt mehr der verfuegbaren 3D-Flaeche; bestehende Zoom- und Blickwinkelsteuerung bleiben unveraendert.
- README-Galerie mit vier echten GUI-Screenshots (Sammlung hell/dunkel, Mobil und synthetischer Lagerraum in 2D) hinzugefuegt.
- Regressionstests und technische Dokumentation zur Scrollbar-Spur und initialen Kameraframing erweitert.

## 0.15.14 - 2026-11-12

- Browser-Layouttests messen horizontalen Ueberlauf nun relativ zur tatsaechlichen Body-Breite (`getBoundingClientRect().width`) statt zu `body.clientWidth`, das mit stabilem Scrollbar-Gutter die Fensterbreite liefern kann.
- Der 8-px-Regressionstest verwendet eine Testflaeche im normalen Dokumentfluss und prueft sowohl deren sichtbare Ueberlappung als auch die Scrollbreite; responsive Breitentests folgen derselben Messregel.
- Teststatus, Testhistorie und Entwicklerdokumentation um das konkrete CI-Fehlerbild und die getrennten DOM-/HTTP-Browserpruefungen ergaenzt. Keine Aenderung an Produkt-CSS, Datenformaten oder API.

## 0.15.13 - 2026-11-12

- Test 24: Breite des tatsaechlichen Body-Layouts statt `document.documentElement.clientWidth` als Referenz bei `scrollbar-gutter: stable` verwendet.
- Rechtes Seitenmenue relativ zum fixierten Backdrop gemessen; alle Browser-Ueberlaufpruefungen auf die nutzbare Body-Breite umgestellt.
- Neuer Browser-Negativtest: 8 px horizontaler Ueberlauf muessen erkannt werden; Scrollbar-Test nutzt dieselbe Layoutmetrik. Keine Produkt-CSS-Aenderung.

- Browser-Layouttests messen die tatsaechlich nutzbare Seitenbreite inklusive Scrollbar-Gutter, pruefen Seitenmenue und erkennen kleine horizontale Ueberlaeufe.

## 0.15.12 - 2026-11-12

- Host-Warnlimit: Nach 20 verschiedenen abgelehnten Namen wird genau einmal erklaert, dass weitere Ablehnungen nicht mehr einzeln geloggt werden.
- Der Container-Supervisor verwendet fuer die HTTPS-Bereitschaftspruefung wie Docker `/api/version` statt `/api/collection`.
- Abgebrochene eingehende JSON-Uploads verursachen keine erwartbaren internen Fehler-Stacktraces; unvollstaendige Importe bleiben ohne Datenaenderung. Regressionstest hinzugefuegt.
- Browser-Test fuer die gemeinsame Breite von Sammlung und Landkarte vergleicht mit `document.documentElement.clientWidth` statt mit der Fensterbreite einschliesslich reserviertem Scrollbar-Gutter (15 px auf klassischen Systemen).

## 0.15.11 - 2026-11-12

- Host-Allowlist mit Upgrade-Diagnose, abgebrochene Downloads ohne Log-Flut und Betriebsdokumentation verbessert.
- HTTP-421-Ablehnungen werden einmalig pro Host protokolliert, beim Start erscheint die aktive Allowlist; Upgrade-Hinweise fuer Pi und lokale Installationen.
- Reverse Proxy mit HTTPS zum Backend und erhaltenem Host dokumentiert; HTTP-Upstream bleibt ohne Vertrauen in Forwarded-Header nicht unterstuetzt.
- Erwartete Verbindungsabbrueche beim Download erzeugen keine Stacktraces, echte Dateilesefehler bleiben sichtbar; Integrationstest.
- Testhistorie um v0.15.9/v0.15.10 ergaenzt (alter Scrollbar-Test war nicht aussagekraeftig), Schuldenliste und `tHtml()`-Migrationshinweise aktualisiert.

## 0.15.10 - 2026-11-12

- Security review: CSRF und Host-Haertung, sichere statische Antworten, CSV-Schutz, schnellere Lagerzuweisung und verbesserte Tests
- JSON-Schreibzugriffe mit Medientyp- und Origin-Pruefung abgesichert; Host-Allowlist gegen DNS-Rebinding, auch fuer Docker-Zertifikatsnamen.
- CSP mit Hashes der Inline-Skripte, Frame-Schutz und OSM-kompatible Referrer-Policy ergaenzt.
- CSV-Formelschutz, sichere Stream-Fehlerbehandlung, 400 bei defekten Pfadkodierungen, optimierte Fachzuweisung und Healthcheck.
- Optionales `EXTENSION_IDS`, sichere `tHtml()`-Parameter und aktuelle Nominatim-Version.
- Scrollbar-Browsertest um echten Negativfall ergaenzt; ungetestete visuelle Nebenwirkungen und Legacy-AES-Archive dokumentiert.

## 0.15.9 - 2026-11-12

- Globale Scrollbar-Breite stabilisiert, damit zentrierte Seiten beim Wechsel zwischen kurzen und langen Inhalten nicht horizontal springen; Browser-Regressionstest ergaenzt.

## 0.15.8 - 2026-11-12

- Einstellungsseite: Header an die uebrigen Hauptseiten mit Eyebrow, einheitlicher Typografie und Akzentpunkt angeglichen.

## 0.15.7 - 2026-11-12

- Interne Modulgrenzen, Dokumentation und Markdown-Linkpruefung ohne Funktionsaenderung bereinigt

## 0.15.6 - 2026-11-12

- Kartenlegende und zugehoerige Standorttexte vollstaendig ueber Sprachschluessel lokalisieren; englischen Regressionstest ergaenzen

## 0.15.5 - 2026-11-11

- Asynchronen Browser-Sprachtest synchronisieren und echten englischen Sprachkatalog pruefen

## 0.15.4 - 2026-11-11

- Untranslated English UI labels corrected across collection, analytics, warehouse, forms and dialogs; rendering regression tests added

## 0.15.3 - 2026-11-11

- Vollstaendigen englischen GUI-Sprachkatalog mit 790 Schluesseln ergaenzt und Englisch in der Sprachauswahl aktiviert.

## 0.15.2 - 2026-11-11

- Erzeugte, fehlerhafte i18n-Schlüssel durch sprechende fachliche englische Schlüssel ersetzt und alle Referenzen umgestellt.
- Dynamische Möbeltypen, Fachfronten, Blickachsen und Raum-Tabs auf explizite Schlüsselzuordnungen umgestellt; technische Konstanten aus den Übersetzungen entfernt.
- Browser-Sprachtest korrigiert: englische Testkataloge werden sowohl im normalen Chromium-Modus als auch im DOM-Modus geladen. Zusätzliche Schlüssel- und Regressionstests ergänzt.

## 0.15.1 - 2026-11-11

- GUI-Lokalisierung auf benannte Schluessel und Platzhalter umgestellt, dynamische Texte migriert und automatische Schluesselpruefung ergaenzt

## 0.15.0 - 2026-11-11

- Lokalisierung über de.json und Sprachwahl vorbereitet; Analyse und Lager nutzen dieselbe Seitenbreite wie die übrigen Hauptseiten.

## 0.14.7 - 2026-11-11

- Lager: freie Inventarnummern erneut vergeben; Raumplan-Kopfzeile und kompakte Werkzeuge; einheitliche Mehrfachbuttons und Wand-Toggles

## 0.14.6 - 2026-11-11

- Lager: kompakte 3D-Raumansicht mit daneben angeordneter scrollbarer Moebelliste, mobiler Leiste und Alle-einblenden-Aktion

## 0.14.5 - 2026-11-11

- Lager: grosses Augen-Icon schaltet jedes Moebel in 3D unabhaengig ein und aus, ohne Kamera-Reset

## 0.14.4 - 2026-11-11

- Raumplaene 3D als Standard, Freistellen per Augen-Icon, Moebel-Hover, korrekte Checkbox-Markierung, kleinere Raumvorschauen neben Text und Raumaktionen nur unter Raumplaene

## 0.14.3 - 2026-11-11

- Lager: gemeinsame Moebelliste, Doppelklick/Scrollziel und statische 3D-Raumvorschau in der Uebersicht

## 0.14.2 - 2026-11-11

- Lager: 3D-Kollisionspruefung bei Platzierung, Verschieben und Mehrfachbearbeitung; 10-cm-Raster im 2D-Raumplan

## 0.14.1 - 2026-11-11

- 2D-Raumplan mit massstabsgetreuem Raster (0,5 m und 1 m) unter den Moebeln

## 0.14.0 - 2026-11-11

- Durchgehende Holz- und Glastueren ueber frei definierbare Fachbereiche mit Moebelstandards und 3D-Darstellung; Null-Kapazitaet ohne Leerstandshinweis

## 0.13.4 - 2026-11-11

- Tuerfluegel und Glasrahmen auch auf Moebelstueck-Ebene und in der Mehrfachbearbeitung konfigurierbar; Fach-Overrides bleiben erhalten

## 0.13.3 - 2026-11-11

- Fachtueren ein- oder zweifluegelig konfigurieren; Glastueren mit optionalem Rahmen in der 3D-Ansicht

## 0.13.2 - 2026-11-11

- Lager: Einzelnes Löschen direkt am Möbel und Mehrfachlöschung über die Auswahl mit atomarer Prüfung belegter Fächer.
- Linke und rechte Seitenwand sowie Rückwand unabhängig in Einzel- und Mehrfachbearbeitung konfigurierbar, rotieren in der 3D-Darstellung mit; bestehende Lagerdateien bleiben kompatibel.

## 0.13.1 - 2026-11-11

- Mehrfachbearbeitung ohne Eigenschafts-Checkboxen; Fachkapazität 0 zulassen

## 0.13.0 - 2026-11-11

- Lager: Gemischte Möbel mit je Fach wählbarer offener Front, Holztür, Glastür oder Schublade; individuelle Fachhöhen in Zentimetern mit automatischer Resthöhenverteilung.
- Fachreihenfolge mit Hoch-/Runter-Aktionen verändern; vollständige Übernahme von Front und Höhe bei Fach- und Möbelkopien ohne Flaschenzuordnungen.
- Mehrfachbearbeitung der Möbelparameter (Drehung, Unterkante, Höhe, Breite, Tiefe) mit atomarer API-Validierung; Schrank-, Vitrinen- und Schubladenfronten drehen sich in allen vier Ausrichtungen korrekt mit.
- Alte `warehouse.json`-Dateien ohne neue Fachattribute bleiben lesbar, `collection.json` bleibt unverändert; neue API-/Geometrietests hinzugefügt.

## 0.12.0 - 2026-11-11

- 3D-Lageransicht vollständig mit Three.js/WebGL2 neu aufgebaut: echte Regalgeometrie, hardwaregestützte Tiefenverdeckung, Orbit-Kamera und lokaler Lazy-Load statt SVG-Projektion und Masken.

## 0.11.6 - 2026-11-11

- 3D-Regale: echte SVG-Verdeckungsmasken fuer hoeher montierte Moebel bei ueberlappender Grundflaeche; darunterliegende Linien werden in den betroffenen Bildbereichen ausgeblendet.
- Regressionstests für alle vier 3D-Blickrichtungen, übereinanderliegende und gedrehte Möbel, exklusive Berührung der Grundflächen sowie drei Höhenstufen. Die 2D-Ansicht und beide JSON-Datenmodelle bleiben unverändert.

## 0.11.5 - 2026-11-11

- 3D-Raumplan: höher montierte Möbel verdecken bei überlappender Grundfläche darunterliegende Möbel unabhängig vom Kamerabstand; Tiefensortierung für getrennte Möbel erhalten.

## 0.11.4 - 2026-11-11

- Lager-3D als minimalistische offene Regalstruktur mit duennen Fachboeden und Wandkonsolen neu zeichnen, ueberdeckende Dachmarker entfernen und Perspektivtests erweitern

## 0.11.3 - 2026-11-11

- Lager-3D: gesamten Raum bei 100 Prozent einpassen, proportionalen Zoom beider Achsen korrigieren und integrierte Browser-Regressionspruefung ergaenzen

## 0.11.2 - 2026-11-11

- Lager-3D: offene Regalfronten mit Fachboeden, Seitenstuetzen und Tiefe darstellen; Schrank, Vitrine und Kommode unterscheiden

## 0.11.1 - 2026-11-11

- Lager-3D: echten SVG-Zoom mit zentriertem Scrollen, nummerierte Regale und Freistellung verdeckter Moebel ergaenzen

## 0.11.0 - 2026-11-11

- Lager: schematische 3D-Raumansicht mit vier Kamerablickwinkeln und Fachbelegung

## 0.10.3 - 2026-11-11

- Raumkapazitaeten anzeigen und Haengeregale ueber Schrankmoebeln per Hoehenlage unterstuetzen

## 0.10.2 - 2026-11-11

- Lagerregale mit oder ohne Faecher sowie einzelne Faecher ohne Flaschenzuordnungen kopieren; vorhandene Flaschenfotos in der Regalansicht anzeigen

## 0.10.1 - 2026-11-11

- Lagerverwaltung: Kopfbereich und Tab-Navigation an die Analyse angeglichen

## 0.10.0 - 2026-11-10

- Lagerverwaltung mit Raumplan, Regalen, Faechern und separater Lagerdatei

## 0.9.11 - 2026-11-09

- iOS-Datumsfelder in Abfüllungseditor und Analyse einheitlich, bündig und ohne Breitenüberlauf darstellen

## 0.9.10 - 2026-11-09

- Sämtliche 14 Markdown-Dateien mit Quellcode, Datenmodell, Deployment und den aktuellen Funktionen abgeglichen; die ursprüngliche Anforderungsspezifikation durch den tatsächlich implementierten Stand ersetzt. Historische Versions- und Testberichte bleiben im Archiv erhalten.
- Analyse: „Von“ und „Bis“ wieder als einzelne, responsive Datumsfelder (`input[type="date"]`) statt getrennten Monats-/Jahres-Selects; auch bei WebKit-Mindestbreiten werden die Felder in ihrem Container begrenzt.
- Zeitreihen nach tatsächlichem Kalendertag filtern, erst anschließend nach Monat/Jahr aggregieren; ungültige Daten und Schaltjahre werden validiert.
- Regressionstests für Datumsfilter und mobile Formularbreiten ergänzt; Teststatus unterscheidet automatische Prüfungen, isoliertes Chromium und ausstehende iOS-/Android-Abnahmen.

## 0.9.9 - 2026-11-09

- Analyse: iOS-ueberbreite Monatsfelder durch kompakte Monats- und Jahresauswahl ersetzen

## 0.9.8 - 2026-11-09

- iOS Safari: Monatsfelder in der Analyse vertikal zentrieren und ihre native Monatsauswahl beibehalten.
- Mobil plattformübergreifend: Eingabefelder, Auswahlfelder und Formularkontainer gegen horizontales Überlaufen absichern (Analyse, Sammlung, Destilleriedialog, Backups).
- Responsive Zeitfilter als breitenbegrenztes Grid, kompakte und weiterhin gut lesbare Filter der Sammlungsübersicht.
- Zusätzliche Unit- und Browser-Regressionen für mehrere kleine Viewport-Breiten.

## 0.9.7 - 2026-11-09

- Mobil: Abfüllungsname auf voller Breite; Kartenbutton und Bearbeiten/Löschen werden unter dem Titel ohne horizontalen Überlauf angeordnet.
- Analyse: Horizontale Unterseiten-Navigation hält den aktiven Tab nach Seitenwechsel und Neuladen sichtbar.
- Mobil: Einheitliche 44-px-Höhe für Zeitraumfelder sowie Suchfeld, Dropdowns und Kachel-/Listenumschalter der Sammlungsübersicht.
- Regressionstests für die mobilen Layouts ergänzt.

## 0.9.6 - 2026-11-09

- Analyse-Seiten: überflüssigen Abstand zwischen Hinweistext und Footer reduziert

## 0.9.5 - 2026-11-09

- Abstaende zwischen Eingabefeldern im Destillerie-Dialog korrigiert.

## 0.9.4 - 2026-11-09

- Bottling detail actions right-aligned and map button gets a location icon

## 0.9.3 - 2026-11-09

- Analyse: In den Top-Destillerien sind alle verlinkten Zeilen durchgehend inklusive der letzten per Hover und Tastatur bedienbar.

## 0.9.2 - 2026-11-09

- Analyse: Links einheitlich ohne Unterstreichung; Abfuellungsdetails verlinken auf zugehoerige Landkartenstandorte einschliesslich mehrerer Destillerien.

## 0.9.1 - 2026-11-09

- Analyse: Nummern aus den Statistiküberschriften entfernt und Herkunft aus den Destilleriestandorten statt den Abfüllungsfeldern abgeleitet.
- Destillerienkatalog: 450 Länderangaben (Schottland statt UK/GB) und 287 schottische Whiskyregionen; bestehende Datensätze werden schonend ergänzt.
- „Distillery Bottling“ und übereinstimmende Destillerienamen werden als Originalabfüllung gezählt; Regressionstests ergänzt.

## 0.9.0 - 2026-11-09

- Neuer Analysebereich mit Dashboard, sechs Unterseiten, 38 Statistiken und gemeinsamen Filtern

## 0.8.20 - 2026-11-09

- Uebersicht: Destillerie- und Flaschentypfilter ohne Zusatzlabels in die bestehende Filterzeile integrieren und Kachel-/Tabellenumschalter auf Feldhoehe angleichen.

## 0.8.19 - 2026-11-09

- Sammlungsuebersicht: kombinierbare Schnellfilter fuer genutzte Destillerien und Flaschentypen Standard/Sample ergaenzt.

## 0.8.18 - 2026-11-08

- Browser-Test fuer geclusterte Bestandsmarker korrigiert und Teststatus nach aktuellem Stand neu strukturiert

## 0.8.17 - 2026-11-08

- Landkarte: kompakte responsive Legende und runde Gruppenmarker statt Hexagon; Status und Flaschen-Skalierung bleiben erhalten.

## 0.8.16 - 2026-11-08

- Landkarte: Legendenbeschriftungen mit und ohne Flaschen vereinheitlicht, Gruppierungen als Hexagone und Umbruch stabilisiert.

## 0.8.15 - 2026-11-08

- Landkarte: Legende fuer aktive und geschlossene Destillerien mit Flaschen ergaenzen; Beispielgroessen und Cluster exakt an echte Marker anpassen.

## 0.8.14 - 2026-11-08

- Landkarte: Legende logisch nach Einzelstandorten, Gruppen und optionalen unbestueckten Destillerien ordnen; Marker im Hell-/Dunkelmodus ohne Schatten oder Glow darstellen.

## 0.8.13 - 2026-11-08

- Landkarte: Alter, Alkoholgehalt und beschriftete Jahresangaben pro Abfuellung in der Standortliste anzeigen.

## 0.8.12 - 2026-11-08

- Sammlung: Abfuellungen bzw. Flaschen pro Seite werden im Browser gespeichert und nach F5 wiederhergestellt.
- Landkarte: Legendenicon „Gruppiert“ nutzt in Light- und Dark-Mode den echten Clusterstil; kein zusätzliches Legendenicon für aktive Einzelmarker.

## 0.8.11 - 2026-11-08

- Landkarte: Cluster bei maximalem Zoom aufloesen, ueberlappende Einzelmarker trennen und Legende auf 'Gruppiert' kuerzen.

## 0.8.10 - 2026-11-08

- Landkarte: Zoom-abhaengiges Marker-Clustering. Gruppen zeigen die Summe der physischen Flaschen; ein Klick zoomt hinein. Einzelmarker und Filter bleiben erhalten.
- Versionsrichtlinie im Repository dokumentiert: kleine Aenderungen als Patch, groessere Funktionen (beispielsweise neue Seiten) als Minor.

## 0.8.9 - 2026-11-08

- Release-Metadaten und README-Titel auf v0.8.9 synchronisiert; Release-Skript repariert abweichende README-Titel mit `release:sync` und beim Bump.
- Persistente Docker-Daten und Zertifikate aus dem Git-Checkout in ein externes Datenverzeichnis verlagert; keine automatische Datenmigration.


## 0.8.7 - 2026-11-08

- Browser-Testfix: Marker behalten das kompatible `Destilleriename:`-Praefix in `aria-label` und Tooltip; Status folgt nach den Flaschenangaben. Legendentest erwartet zwei getrennte Pagodenicons.

- Unterschiedliche Kartenmarker fuer aktive, geschlossene und wiedereroeffnete Destillerien. 158 internationale Destillerien aus mehr als 26 Laendern und Regionen ergaenzt; bestehende Sammlungen werden additiv aktualisiert, Status im Editor bearbeitbar.

## 0.8.6 - 2026-11-08

- externer Katalog: mehrere Destillerien einzeln zuordnen; Landkarte: alle Destillerien per Schalter anzeigen, ohne Flaschen mit Pagodendach-Marker.

## 0.8.5 - 2026-11-08

- Einheitliche SVG-Symbole fuer den Theme-Schalter auf Mobilgeraeten und Desktop; mehr Abstand zwischen Logo und Wortmarke im mobilen Header.

## 0.8.4 - 2026-11-08

- Dunkles OpenStreetMap-Kartenbild aufgehellt: Geländeflächen, Straßen und Ortsnamen besser lesbar; Marker und Kartenfunktionen unverändert.

## 0.8.3 - 2026-11-08

- OpenStreetMap-Karte folgt dem Hell/Dunkel-Theme; Mausradzoom haelt den Standort unter dem Mauszeiger fest.

## 0.8.2 - 2026-11-08

- Landkarte und Sammlung nutzen dieselbe Inhaltsbreite bei unveraendertem zweispaltigem Kartenlayout. Seitenmenue oeffnet rechts; Karten- und Einstellungsseite verwenden denselben Zur-Sammlung-Button.

## 0.8.1 - 2026-11-08

- Historische Ortsreferenzen ergaenzt: alle 292 Katalog-Destillerien in der Karte verortbar, ungenaue historische Positionen gekennzeichnet und manuelle Korrekturen priorisiert.
- Einstellungen ausschliesslich im Seitenmenue; Menuebutton ganz rechts. Standort-Korrektur als kleines Stift-SVG neben dem Destillerienamen, Rubrik fuer fehlende Standorte nur bei Anzahl > 0, ueberfluessige Karten-Erklaertexte entfernt.

## 0.8.0 - 2026-11-08

- OpenStreetMap-Landkarte mit automatisch an den Destilleriestandorten ausgerichtetem Zoom, markergrößen nach physischem Flaschenbestand, paginierter Standortliste, Standortsuche und erweiterbarem Seitenmenü.

## 0.7.1 - 2026-11-08

- Neue Flasche kann einer vorhandenen Abfüllung zugeordnet oder mit einer neuen Abfüllung angelegt werden; Suche und getrennte Flaschendaten.

## 0.7.0 - 2026-11-08

- Umschalter in die Sammlungsüberschrift verschoben; Flaschen ohne eigenes Foto zeigen das Titelbild der Abfüllung.

## 0.6.51 - 2026-11-08

- Sammlungsübersicht zwischen Abfüllungen und einzelnen Flaschen umschaltbar: eigene Metadaten, Filter, Tabelle, Paging und direkte Detailnavigation.

## 0.6.50 - 2026-11-08

- Der Etikett-Scanner im Bearbeiten-Dialog einer physischen Flasche verwendet jetzt dasselbe Scanner-SVG wie die Aktionen im Header und auf der Startseite, statt des alten Zeichens.
- Auf der Abfüllungsdetailseite zeigen Bearbeiten- und Löschen-Schaltflächen für Abfüllungen, einzelne Flaschen und Dateianhänge einheitliche Stift-/Papierkorb-SVGs vor den Texten.
- Der überflüssige Hinweistext zur Zuordnung der Fotos zu physischen Flaschen unter dem Titelbild wurde entfernt.


## 0.6.49 - 2026-11-08

- Beschädigtes Einstellungs-Zahnrad durch ein korrekt gezeichnetes, symmetrisches SVG ersetzt; mobil und am Desktop identisch.
- Die Erfassungsaktion heißt einheitlich „Neue Flasche“ in Header und Startseite sowie „Neue Flasche erfassen“ im Dialog. Scanner, Backup und übrige Bereiche bleiben unverändert.

## 0.6.48 - 2026-11-08

- Einheitliche Aktionen in Header und Startseite: „Neue Abfüllung“ und „Inventar scannen“ nutzen jeweils dasselbe SVG-Icon und dieselbe Beschriftung; kein Plus- oder Scanner-Textzeichen mehr.
- „Verwaltung“ heißt jetzt „Einstellungen“; Zahnrad-Icon im Desktop- und Mobile-Header sichtbar, mobil als Icon-Button.

## 0.6.47 - 2026-11-08

- Mobiler Header in einer kompakten Zeile: responsive Wortmarke, vier gut erreichbare Icon-Aktionen und eindeutiges Scanner-Symbol ohne Umbruch.

## 0.6.46 - 2026-11-08

- Hero-Bild auf der Startseite wieder dauerhaft dunkel dargestellt, unabhängig vom Theme; Photo-Viewer und responsives Grid unverändert.

## 0.6.45 - 2026-11-08

- Responsive Kachelhoehen korrigiert: Alle Karten innerhalb derselben sichtbaren CSS-Grid-Zeile werden auf die Hoehe der groessten Karte dieser Zeile gestreckt; andere Zeilen behalten unabhaengige Hoehen. Beim Umbruch von vier auf drei, zwei oder eine Spalte werden die Zeilen ohne JavaScript neu gebildet. Der Titel steht weiterhin unmittelbar vor seinen Fakten, ohne reservierte feste Titelhoehe.

## 0.6.44 - 2026-11-08

- Die Statistik zeigt **Geschlossen** vor **Geöffnet**; ohne Destillerie erscheint nur der Abfüllername (ohne Präfix) in Übersicht und Detailseite.
- Auf Mobilgeräten öffnet ein beschriftetes Einstellungs-Icon die Verwaltung; die Schaltfläche bleibt barrierefrei bedienbar.
- Das Startseitenbild und der Foto-Viewer verwenden im hellen Theme helle Hintergründe, im dunklen Theme weiterhin dunkle Overlays.
- Fehlende Alters-, Alkohol- und Jahresangaben erscheinen in der Übersicht nicht mehr als Platzhalter. Namen reservieren keine feste Höhe mehr; darunterliegende Daten folgen direkt, und die Kachelhöhen passen sich der jeweiligen responsiven Zeile an.

## 0.6.43 - 2026-11-08

- Mobile Theme-Umschaltung sichtbar, Gründungsjahr in Verwaltung speicherbar, Layout-Abstände optimiert, Statuskacheln getrennt und Abfüller-Fallback in Übersicht und Details ergänzt.

## 0.6.42 - 2026-11-07

- Docker-Build und GHCR-Release pruefen die Paketkonfiguration im echten Container auf ARM64 und AMD64 vor Freigabe von latest.

## 0.6.41 - 2026-11-07

- Versionsanzeige im Footer und einheitliche AES-256-verschluesselte ZIP-Backups fuer Download, Zeitplaene, Altbestand-Konvertierung und Wiederherstellung

## 0.6.40 - 2026-11-07

- Browser-Navigationstest fuer standardmaessig eingeklappten JSON-Import korrigiert; Einstellungen nach Vorwaerts-Navigation sichtbar pruefen und Importbereich explizit oeffnen.

## 0.6.39 - 2026-11-07

- **Eine Datensicherung für alle drei Wege:** vollständiges lesbares ZIP direkt herunterladen, automatische USB-/NAS-/Cloud-Sicherungen per Zeitplan und komplette Wiederherstellung in der App.
- ZIP-Generator zentralisiert; manueller Download und Backup-Worker verwenden denselben Archivcode inklusive CRC-Prüfung. Vor dem Einspielen erfolgt eine Vorschau mit gesonderter Bestätigung und Sicherheitskopie.
- Alte verschlüsselte Restic-Profile und Bestände bleiben für Prüfung und Wiederherstellung erhalten; vorhandene Stände lassen sich in lesbares ZIP umwandeln. Keine neuen Restic-Backups und keine zweite tägliche JSON-Sicherung beim Serverstart.
- USB-Setup für temporäres Einbinden ohne `/etc/fstab`; Backup-Oberfläche und Docker-Betriebsanleitung vereinfacht.

## 0.6.38 - 2026-11-07

- GitHub-Actions-Zertifikatstest OpenSSL-unabhaengig gemacht: SAN-Hostname/IP-Pruefung per Node X509Certificate statt Exit-Code

## 0.6.37 - 2026-11-07

- README aufgeräumt: Docker-Schnellstart, Konfiguration, Backups und Entwicklung klar strukturiert

## 0.6.36 - 2026-11-07

- Zertifikatsnamen und IPv4-Adressen in zentraler .env konfigurierbar; sichere Erneuerung und Tests

## 0.6.35 - 2026-11-07

- HTTPS-Zertifikat um home-pi und home-pi.local erweitert und sichere Zertifikatserneuerung ergänzt

## 0.6.34 - 2026-11-07

- Docker-Deployment auf einen einzigen GHCR-Container mit HTTPS 3543 umgestellt. Der integrierte Backup-Hintergrundprozess nutzt Restic und Rclone, verifiziert TLS auf der Loopback-Verbindung und benoetigt weder SSH-Tunnel noch einen HTTP-Port 3100. Vollstaendige docker-compose.yml im Repository-Stamm; Release-Workflow veroeffentlicht nur noch das App-Image.


## 0.6.33 - 2026-11-07

- GitHub-Ruleset fuer `main` als importierbares JSON: PR-Pflicht, Pflichtcheck `test`, aktuelle Branchbasis, Loesch- und Force-Push-Schutz ohne Bypass. Die CI erfordert `develop` aus demselben Repository als PR-Quelle; dokumentierte GitHub-Importanleitung.

## 0.6.32 - 2026-11-07

- **Release-Workflow:** `develop` als Entwicklungsbranch; `develop -> main` wird nach erfolgreicher CI zu einem versionierten GitHub Release. Tags und Draft-Releases werden idempotent behandelt; Freigabe erst nach erfolgreich gebautem ZIP und beiden Container-Images. Manuell veroeffentlichte Releases koennen dieselbe Pipeline ausloesen.
- **GitHub Actions/Container:** GHCR-Multiarchitektur-Builds fuer App und Backup-Worker laufen nur noch als Release, statt bei jedem Push auf `main`/`master`; Docker Compose kann `latest` oder einen festen Release-Tag ueber `IMAGE_TAG` ziehen. `docker-publish.yml` durch `release.yml` ersetzt.
- **Release-Dateien:** ZIP und SHA256 als GitHub-Release-Assets, Versionskonsistenz von App/Lockfile/Erweiterungsmanifest, `npm run release:bump` und `npm run release:check`, zusaetzliche Schutzpruefungen gegen versehentlich gepackte Sammlungsdaten/Secrets und Dokumentation fuer Branchschutz und GHCR.
- `.gitignore`/`.dockerignore` korrigiert, damit `public/js/features/backups/` beim Git-Archivieren und Docker-Build erhalten bleibt, waehrend private Sicherungen weiterhin ausgeschlossen sind.
- Keine Aenderung an `collection.json`, Backups, HTTPS-Port, externer Katalog-Freistellung oder Anwendungsoberflaeche. Dependabot-Merges bleiben erhalten.


## 0.6.31 - 2026-11-07

- **Neue Backup-Verwaltung in der App** unter Verwaltung & Datensicherung: getrennt entsperrte Backup-Administration, 1–n Profile für lokale/USB/NAS- und Rclone-Ziele (Dropbox, Google Drive, OneDrive, SFTP/VPS, S3 und WebDAV), unabhängige stündliche/tägliche/wöchentliche Zeitpläne, Aufbewahrungsregeln, manuelle Aufträge, Zieltest, Snapshotliste, Integritätsprüfung und nicht-destruktive Wiederherstellung in einen Prüf-Ordner.
- **Separater Backup-Worker** mit Restic-Verschlüsselung, Rclone-Cloud-Unterstützung und Jobwarteschlange. Er hat keine Zugangsdaten in der Sammlungsdatei, kein Direkt-Mount der laufenden Sammlung und fordert über ein separat authentifiziertes internes API einen konsistenten, temporären Quellstand (`collection.json`, Fotos und Dokumente) an. Keine ungefragte Überschreibung bei Restore.
- **Raspberry-Pi-4-Deployment mit Docker Compose**: zwei Container, persistente Host-Volumes, getrennte Schlüssel/Zertifikate, keine öffentlichen internen Worker-Ports, lokales HTTPS weiterhin 3543. `deploy/setup-pi.sh`, Dockerfiles und Schritt-für-Schritt-Anleitung in `docs/DOCKER_BACKUP.md`.
- **GitHub Actions → GHCR**: Multiarchitektur-Images (ARM64/AMD64) für App und Backup-Worker auf `main`/`master` und Versionstags; anschließend `docker compose pull && docker compose up -d` auf dem Pi. Die zuvor gemergten Dependabot-Updates `actions/checkout@v7`, `actions/setup-node@v7` und `playwright-core@1.64.1` bleiben erhalten.
- Tests für Backup-Validierung/Traversal-Schutz, Admin-/Worker-Authentifizierung, CRUD und Aufträge, Snapshot-Konsistenz, Worker-Jobpipeline mit simulierten Restic-/Rclone-Binaries, Restore-Ziel, Zeitplanung und Secrets-Isolation. JSON-Schema weiterhin 4, Flaschenbild-Freistellung bleibt bei v0.6.27 (v0.6.28 wird nicht übernommen).
- **Prüfgrenze:** Die tatsächlichen GitHub-GHCR-Pushes, der Docker-Build sowie ein Dropbox-OAuth-/Restic-Livelauf erfordern GitHub, Docker und echte Credentials; hier wurden sie nicht live ausgeführt.


## 0.6.30 - 2026-11-06

- GitHub-Actions-Browsertest `browser: 450 bottlings keep a fixed page size with only divisor-friendly grid widths` repariert: Die Seite-19-Schaltflaeche wird nun eindeutig ueber `aria-label="Seite 19"` ausgewaehlt, da sowohl die nummerierte Seite als auch die Schaltflaeche "Letzte Seite" den gleichen `data-page-to="19"`-Wert besitzen.
- Zweiten, im selben Test verdeckten Fehler behoben: Nach dem Wechsel auf 360 px Fensterbreite erwartet der Test beim Seitenwechsel korrekt **eine** Grid-Spalte; nach dem Zurueckwechsel auf 1660 px werden wieder **vier** Spalten geprueft.
- Nur Browsertests und Versions-/Release-Dokumentation geaendert. UI, Pagination, Bildfreistellung (wie v0.6.27) und JSON-Schema bleiben unveraendert.

## 0.6.29 - 2026-11-06

- Flaschenfotos werden in einem **Overlay innerhalb der App** statt mit `target="_blank"` in einem neuen Tab angezeigt. Das betrifft die Fotokacheln jeder physischen Flasche sowie das grosse Flaschenfoto auf der Abfuellungsdetailseite.
- Die Bildvorschau beim externer Katalog-Import kann ebenfalls im Overlay vergroessert werden. Der vorhandene App-Modalmechanismus sichert dabei Eingaben und bereits ausgewaehlte Dateien in darunterliegenden Formularen.
- Im Fotodialog innerhalb einer Flasche per Pfeiltasten oder Vor-/Zurueck-Schaltflaechen blaettern; Schliessen durch Kreuz, Escape oder Klick auf den abgedunkelten Hintergrund. Bildinhalte, JSON-Daten und die Bildfreistellung sind unveraendert (Basis v0.6.27; v0.6.28 verworfen).

## 0.6.27 - 2026-11-06

- externer Katalog-Erweiterung verwendet einen **bereits geöffneten Collection-Manager-Tab** anstatt für jede Übernahme einen weiteren Tab anzulegen. Falls kein Tab für die exakt konfigurierte App-Adresse (einschließlich HTTPS/HTTP und Port) vorhanden ist, wird wie bisher einmalig ein neuer geöffnet. Der Manager-Tab wird bevorzugt im aktuellen Browserfenster gesucht, andernfalls wird das andere Fenster fokussiert.
- Die Importdaten werden im vorhandenen Tab durch **Änderung des URL-Fragments** übergeben; der Manager verarbeitet diese jetzt zusätzlich bei `hashchange`, ohne die komplette App neu laden zu müssen. Die bisherige Bildkopie auf den lokalen Server und die Importvorschau bleiben erhalten.
- **Ungespeicherte Formulare werden geschützt:** Wenn beim Import bereits ein App-Dialog offen ist, fragt ein verschachteltes App-Modal nach, ob der alte Dialog verworfen werden darf. Ablehnen stellt ihn samt Eingaben wieder her; native Browser-`confirm`/`prompt` werden nicht verwendet.
- Zusätzlich ist ein Validierungsfehler behoben: Beim Import ohne Bild darf der interne `imageToken: null` in der Übernahmevorschau nicht als ungültig behandelt werden. Neue Unit-Tests prüfen Tab-Wiederverwendung, exakte Origin-Prüfung, Fensterfokus, Bildimport, URL-Payload und offene Formulare. Keine Änderung am Datenmodell, Scanner oder HTTPS.

## 0.6.26 - 2026-11-06

- externer Katalog-Bildfreistellung **neu implementiert**: Ausgangspunkt ist wieder die in den meisten Fällen bessere Hintergrundentfernung durch Flood Fill vom äußeren Bildrand. Ein global über sämtliche Bildzeilen verbreiterter oder morphologisch geschlossener Flaschenumriss entfällt vollständig. Natürliche Kanten, Schultern sowie die Rundungen an Kapsel und Boden werden damit nicht mehr pauschal verändert.
- **Nur wirkliche Ausnahmen reparieren:** Wenn eine weiße Etikettenfläche oder ein heller Flaschenhals mit dem weißen Hintergrund verbunden ist, werden ausschließlich nach oben und unten begrenzte Einschnitte zwischen erkennbaren Randankern geschlossen. Das funktioniert sowohl für kurze helle Stellen am Verschluss als auch für längere, unregelmäßig ausgeschnittene Etikettbereiche. Die originalen RGB-Farbwerte bleiben erhalten.
- Kleine, abgesetzte Randartefakte werden bei der Bestimmung der Flaschenform ignoriert. Die sichtbare Außenkante wird nur um höchstens etwa einen Pixel geglättet und über zwei schmale Alphastufen weich ausgeblendet. **Keine extrapolierten Endkappen, keine künstlichen Farben, keine globale Konturverbreiterung.**
- Bildprüfung mit dem tatsächlich hochgeladenen weißen **Lochindaal-Futures-Ausgangsbild** sowie einem aus dem bereits beschädigten Screenshot rekonstruierten Hepburn-Bild; beide nach Verarbeitung auf dunklem Hintergrund kontrolliert. Neuer Regressionstest für einen komplett weißen Halsabschnitt und längere, unregelmäßige Etiketteinschnitte mit glatter wiederhergestellter Kante. **112 Unit-/Integrationstests bestanden.** Ein Live-Test in einer angemeldeten externer Katalog-Sitzung steht noch aus.
- Die Browser-Erweiterung übernimmt weiterhin lokal kopierte Bildbytes (oder die sichtbare Screenshot-Kopie), nicht bloß Bild-URLs; nur der Bildtransparenzalgorithmus wurde geändert. Datenstruktur, HTTPS 3543, Scanner und Dependabot unverändert. Bereits beschädigte PNG-Dateien müssen aus der ursprünglichen Bildquelle erneut importiert werden.

## 0.6.25 - 2026-11-06

- externer Katalog-Bildimport: Fehler bei hellen Flaschenverschlüssen korrigiert. Ein kurzer, von intakten Konturabschnitten eingerahmter weißer Bereich wurde bisher als Flaschenhintergrund ausgeschnitten und erschien als seitliche Kerbe. Zusätzlich zur bisherigen breiten Etikett-Korrektur werden jetzt **kurze lokale Konturaussetzer** separat erkannt und zwischen ihren beiden Randankern interpoliert.
- Die Reparatur greift **nicht** bei realen, zum oberen oder unteren Flaschenende offenen Verjüngungen; die Flaschenform bleibt schmal und der Boden abgerundet. RGB-Pixel innerhalb der rekonstruierbaren Außenkontur werden weiterhin nicht künstlich ersetzt.
- Neuer Regressionstest mit einer 14-Pixel-Einkerbung an einem hellen Flaschenhals auf weißem Hintergrund; die bisherigen Tests für breite weiße Etiketten, Kapseln, Rundungen und Artefakte bleiben bestehen. **111 Unit-/Integrationstests bestanden.**
- Die neue Freistellung wird für direkt kopierte Bilder und für den Screenshot-Fallback verwendet. JSON-Datenschema, Fotoablage, Dependabot und HTTPS 3543 unverändert. Bereits beschädigte Fotos müssen aus dem ursprünglichen externer Katalog-Bild erneut importiert werden.

## 0.6.24 - 2026-11-06

- externer Katalog-Bildfreistellung am Beispiel des hochgeladenen Lochindaal-Futures-Screenshots ueberarbeitet und visuell gegen die bisherige Version geprueft: Die weissen rechteckigen Ecken oben und unten wurden durch einen Fehler in der **globalen Konturverbreiterung** verursacht. Die Silhouette blieb am Flaschenboden auf nahezu voller Koerperbreite, obwohl der echte Boden abgerundet ist.
- Die Konturreparatur greift jetzt **nur noch bei beidseitig vertikal begrenzten Einbuchtungen** (beispielsweise bei einem weissen, mit dem Hintergrund verbundenen Etikett). Die natuerliche Verjuengung von Kapsel, Flaschenhals und Flaschenboden wird nicht mehr uebersteuert; kuenstlich verlaengerte Endkappen wurden entfernt.
- Schmale getrennte vertikale Randartefakte aus Bild- und Screenshot-Kopien werden nicht mehr als durchgehende Flaschenaussenkante gewertet, wenn eine klar groessere zusammenhaengende Motivflaeche sichtbar ist. Die weiche Alphakante sowie die unveraenderten Pixel innerhalb der Silhouette bleiben erhalten.
- Zwei gezielte Regressionstests decken nun **abgerundete Kopf-/Bodenbereiche** und **duenne, abgesetzte vertikale Randreste** ab. 110 Unit-/Integrationstests bestanden; Vergleichsbilder wurden ausschliesslich fuer den Test erstellt und nicht in das Anwendungspaket aufgenommen. Der Test verwendet ein aus dem Benutzerscreenshot rekonstruiertes weisses Bild, nicht das unbearbeitete externer Katalog-Original. Ein echter externer Katalog-Live-Test steht weiterhin aus.
- Das Datenformat (Schema 4), die Dateiablage, die Scanner- und Bestandsfunktionen sowie HTTPS auf Port 3543 bleiben unveraendert.

## 0.6.23 - 2026-11-06

- externer Katalog-Flaschenbildimport: Die Freistellung nutzt jetzt zusaetzlich eine **hintergrundbezogene Kantenabtastung**. Der tatsaechliche Foto-Hintergrund wird aus dem Bildrand geschaetzt; pro Zeile wird dann die erste sichtbare Abweichung von diesem Hintergrund als zusaetzlicher Hinweis fuer die aeussere Flaschenkontur verwendet.
- Dadurch werden **weisse Ecken an oberen und unteren Rundungen** besser entfernt, wenn die eigentliche Flaschenkante nur aus sehr hellen oder anti-aliasten Pixeln besteht. Die Kontur bleibt weiterhin weich ausgeblendet, helle Etiketten innerhalb der Flasche bleiben erhalten.
- Die zusaetzliche Kantenabtastung wird nur bei echten Flaschenbildern mit sinnvoller Groesse aktiviert, damit der vorhandene 2x2-Regressionstest fuer den generischen Alpha-Pfad unveraendert stabil bleibt. Die Gesamtsuite bleibt bei **109/109 bestandenen Tests**. Bereits fehlerhaft freigestellte PNGs muessen erneut aus dem externer Katalog-Originalbild importiert werden.

## 0.6.22 - 2026-11-06

- externer Katalog-Flaschenbildimport: Die Konturmaske wurde an den **oberen und unteren Rundungen** verbessert. Fehlende helle Kopf- oder Bodenbereiche, die optisch mit dem weißen Hintergrund verschmelzen, werden nun als **abgerundete Endkappen** aus der bereits erkannten Silhouette rekonstruiert statt flach abgeschnitten.
- Die Entscheidung für diese Erweiterung orientiert sich an der tatsächlichen Breitenzunahme innerhalb der Flasche: nur wenn sich die Silhouette nach innen deutlich verbreitert, wird der Rand nach oben oder unten vorsichtig fortgesetzt. Dadurch bleiben weiße Kapseln, helle Glasböden und runde Abschlüsse besser erhalten, ohne den Flaschenkörper pauschal zu verbreitern.
- Neuer Regressionstest für helle, vollständig weiß erscheinende Rundungen an Kopf und Boden; die bestehende Prüfung für breite weiße Etiketten am Außenrand bleibt erhalten. Die Gesamtsuite umfasst jetzt **109 bestandene Tests**. Bereits fehlerhaft freigestellte PNGs müssen weiterhin aus dem externer Katalog-Original neu importiert werden.

## 0.6.21 - 2026-11-06

- externer Katalog-Flaschenbildimport: Die bisherige Pixel-Loeschung plus nachtraegliche Reparatur einzelner Einbuchtungen wurde durch eine echte **Konturmaske** ersetzt. Pro Bildzeile wird die linke/rechte Flaschenkante ermittelt und anhand benachbarter Zeilen stabilisiert; so bleibt eine typische Flaschenform mit Hals, Schultern und Boden erhalten.
- Weiss oder fast weiss, das **innerhalb** der erkannten Flaschensilhouette liegt (auch ein bis an den Bildrand reichendes helles Etikett), bleibt **farblich unveraendert und sichtbar**. Nur der Bereich ausserhalb der Kontur wird transparent; die aeussersten 1-2 Pixel werden weich ausgeblendet. Keine kuenstlich aus Nachbarpixeln berechneten Flaschenfarben mehr.
- Neue Regressionstests fuer ein breites, mit dem weissen Hintergrund verbundenes Etikett, feine Konturstoerungen, einen schmalen Flaschenhals, sanfte Schultern, weisse Manschetten und isolierte Artefakte ausserhalb der Silhouette. Beide Bildimportpfade (geladenes Bild und Screenshot-Fallback) verwenden dieselbe Funktion.
- Bereits gespeicherte, falsch freigestellte Fotos muessen neu von der originalen Quellseite importiert werden; bereits entfernte Bildinformationen lassen sich aus der beschaedigten PNG-Datei allein nicht rekonstruieren. Keine Aenderung am Schema, am Scanner oder an HTTPS auf Port 3543.

## 0.6.20 - 2026-11-06

- Die Freistellung von externer Katalog-Flaschenbildern wurde weiter verbessert: Nach dem Entfernen des weissen/#FFF-Hintergrunds wird die Flaschensilhouette nun zeilenweise geglättet. Dadurch werden groessere, unnatuerliche Einbuchtungen am Rand besser geschlossen.
- Wiederhergestellte Randpixel uebernehmen ihre Farbe jetzt aus mehreren benachbarten Flaschenpixeln statt aus nur einem Einzelpixel. Das reduziert harte Artefakte oder dunkle Zacken an Etikett- und Flaschenkanten.
- Bereits importierte Fotos muessen fuer den neuen Effekt erneut ueber externer Katalog uebernommen werden.

## 0.6.19 - 2026-11-06

- externer Katalog-Bildimport robuster gemacht: nach dem Entfernen des weissen/#FFF-Hintergrunds wird die Flaschensilhouette mit einer kleinen morphologischen Glättung stabilisiert. Schmale, versehentlich ausgeschnittene Einbuchtungen am Flaschenrand werden wieder geschlossen.
- Die weiche Kantenbehandlung bleibt erhalten; echte Hintergrundbereiche bleiben transparent, helle Flaschendetails am Rand werden jedoch besser bewahrt.
- Neue Unit-Tests decken nun auch randverbundene weisse Notches am Flaschenumriss ab.

## 0.6.18 - 2026-11-06

- Sammlungskarten: die abfüllungsabhängige Drei-Spalten-Sonderregel aus v0.6.17 wurde entfernt. Auf Desktopbreite über 1020 px erscheinen **vier Kacheln pro Zeile**, auch wenn nur sechs oder 18 Abfüllungen gefunden werden. Nur die Bildschirmbreite bestimmt noch die Spaltenzahl (4/3/2/1).
- Pagination bleibt unverändert mit festen 12/24/48/96 Abfüllungen pro Seite (Standard 24). Die letzte Reihe darf bei gefilterten Treffern oder auf der letzten Seite unvollständig sein; dies verändert weder Seitengröße noch Spaltenzahl.
- Keine Änderungen an Datenformat, externer Katalog-Erweiterungsfunktion, Flaschenverwaltung oder HTTPS-Konfiguration.

## 0.6.17 - 2026-11-06

- Sammlungskarten auf großen Browserfenstern lesbarer: die Sechs-Spalten-Regel wurde entfernt, weil der Inhaltsbereich maximal 1350 px breit ist und die Karten sonst zu schmal werden.
- Die Spaltenzahl orientiert sich bei kleinen Treffermengen auch an der tatsächlich sichtbaren Anzahl: sechs Abfüllungen erscheinen in zwei Reihen zu je drei Karten; auch 9 oder 18 Abfüllungen lassen sich so ohne Restspalte darstellen.
- Die ausgewählte Anzahl pro Seite bleibt exakt erhalten (12, 24, 48 oder 96; Standard 24). Volle Seiten verwenden vier Spalten am Desktop, kleinere Bildschirme drei, zwei oder eine. Keine Änderung an Datenformat, Bildern, Erweiterung oder HTTPS.


## 0.6.16 - 2026-11-06

- Pagination wieder auf **feste Abfüllungszahlen** korrigiert: Standard 24 pro Seite, wählbar 12/24/48/96, in Kachel- und Tabellenansicht identisch. Die zuvor eingeführte dynamische Berechnung nach Anzahl der Reihen wurde entfernt.
- Das responsive Karten-Grid verwendet nur noch **1, 2, 3, 4 oder 6 Spalten**, die alle verfügbaren Seitengrößen ohne Rest teilen. Fünf Spalten sind ausgeschlossen, damit jede volle Seite aus vollständigen Kachelreihen besteht.
- Die aktuell angezeigte Seite und ihre Abfüllungen bleiben bei Fensterbreitenwechsel gleich; Suche, Sortierung, Filter, Bookmark-URLs, HTTPS und JSON-Struktur unverändert.

## 0.6.15 - 2026-11-06

- Die Kachelpagination richtet sich nach vollständig gefüllten **Reihen** statt nach einer starren 24er-Anzahl. Standard sind fünf Reihen pro Seite: 25 Abfüllungen bei fünf Spalten, 20 bei vier und 10 bei zwei Spalten. Auswahl zwischen 3/5/10/20 Reihen.
- Die Spaltenzahl wird aus dem tatsächlich berechneten CSS-Grid ermittelt und bei Breitenänderungen automatisch neu bewertet. Die Tabellenansicht behält unabhängig vom Fenster eine feste Pagination mit standardmäßig 25 Abfüllungen bei.
- Suche, Filter und Sortierung wirken weiter vor der Pagination; Seitenwechsel bleiben in der URL und Browser-History. Kein Datenbank-/JSON-Schema- oder HTTPS-Wechsel.

## 0.6.14 - 2026-11-06

- externer Katalog-Übernahmevorschau als kompakte, zweispaltige Auswahl (mobil einspaltig) statt versetzter Checkboxen und unverbundener Texte.
- Checkboxen auf 18 px begrenzt und an den jeweiligen Angaben zentriert; die bisherige globale Mindesthöhe von 44 px wird für die Importauswahl überschrieben.
- Feldname, importierter Wert und gegebenenfalls bestehender Wert werden in einer gemeinsam anklickbaren Zeile angezeigt. Markierte Optionen sind goldfarben hervorgehoben, unbekannte Destillerien als nicht auswählbar gekennzeichnet.
- Bildimport-Checkbox ebenfalls an die Textzeile angepasst. Übernahmelogik, Datenmodell, HTTPS und Dependabot bleiben unverändert.

## 0.6.13 - 2026-11-06

- Der goldene Destilleriename im Detailkopf ist jetzt genauso groß wie der danebenstehende Vollständigkeitsstatus (13 px statt der kleineren Kartenbeschriftung). Großschreibung, Goldfarbe und Buchstabenabstand bleiben erhalten.
- Die Schriftgröße wird im Detailkopf geerbt, damit die mobile Kartenregel die Destillerie nicht wieder verkleinert. Keine Daten- oder API-Änderungen.

## 0.6.12 - 2026-11-06

- Destilleriename oberhalb der Abfüllungsdetailseite verwendet jetzt exakt die `.card-kicker`-Darstellung der Sammlungskarten: goldfarben, in Versalien und mit Zeichenabstand. Der Vollständigkeitsstatus bleibt als separat gestalteter grauer Text daneben.
- Bei Abfüllungen ohne Destillerie steht nur der Status, ohne überflüssigen Punkt oder Leerzeichen; lange Destillerienamen können umbrechen.
- Die zuvor gewünschte Dependabot-Konfiguration (`npm` und `github-actions` wöchentlich) wird unter `.github/dependabot.yml` mitgeliefert.
- Keine Änderungen an Datenstruktur, Bildimport, Scanverhalten oder HTTPS-Standardwerten.

## 0.6.11 - 2026-11-06

- Fotoabstand in der Sammlungsübersicht korrigiert: 27 px Innenabstand am unteren Bildrand (auch mobil), damit zwischen realem Foto und der 13 px über dem Kartenende liegenden Trennlinie mindestens 14 px verbleiben. Der SVG-Platzhalter ist unverändert.
- Destillerieverwaltung kompakt gestaltet: alphabetisch sortierte Liste mit 360 px maximaler Höhe (mobil 310 px), internem Scrollen, Live-Suche und Trefferzahl; keine endlos lange Verwaltungsseite mehr.
- Anlegen und Umbenennen von Destillerien erfolgt über das bestehende Anwendungs-Modal, nicht über `prompt()`. Aus einem geöffneten Abfüllungsformular heraus wird dessen DOM (einschließlich ungespeicherter Werte und Dateiauswahl) bewahrt; die neu angelegte Destillerie wird automatisch markiert.
- Bisherige native `confirm()`-Abfragen für Löschvorgänge und vollständigen JSON-Import durch anwendungseigene Bestätigungs-Modals ersetzt. Kein Browser-Popup für diese Aktionen.
- Keine Änderung am JSON-Schema, API-Vertrag, Scanner oder der HTTPS-Konfiguration.

## 0.6.10 - 2026-11-06

- Auf der Abfüllungsdetailseite werden nur tatsächlich vorhandene Stammdaten angezeigt; leere Labels und Platzhalterwerte entfallen.
- Unbekannte Whisky-Kategorie, fehlende Destillerien und die standardmäßig unbekannte Blend-Zusammensetzung werden nicht mehr als ausgefüllte Angaben dargestellt.
- Vollständige Destillations-/Abfülldaten, numerische Werte und Einheiten bleiben erhalten. Bearbeitungsformular und JSON-Schema bleiben unverändert.
- Bereits vorhandene Flaschenfotos erhalten in der Einzelansicht, Galerie und externer Katalog-Vorschau einen Innenabstand von mindestens 8 px; die große Fotoansicht hat unten 12 px Abstand zum Rahmen.
- Abfüllungsübersicht mit echter Seiteneinteilung (Standard: 24 pro Seite, wählbar 12/24/48/96), Seitenzahlen und Vor-/Zurück-Steuerung oben und unten. Suche, Filter und Sortierung laufen vor der Aufteilung; die aktuelle Seitenzahl wird in der URL gespeichert. 450 Abfüllungen ergeben 19 Seiten.

## 0.6.9 - 2026-11-06

- Das neu hochgeladene SVG ersetzt den bisherigen leeren Bildplatzhalter in Sammlungskarten und auf der Detailseite. Statt des generischen Rechtecks erscheint nun das passende Flaschenmotiv, solange noch kein Foto zur Abfüllung vorhanden ist.
- Neuer statischer Platzhalter unter `public/assets/photo-placeholder.svg`; die Karten- und Detailansicht referenzieren diese Datei direkt.
- Darstellung des Platzhalters auf hellem und dunklem Hintergrund optisch zurückgenommen (zentriert, leicht transparent, mit dezenter Schattierung), ohne Änderungen am JSON-Schema, Foto-Upload oder HTTPS-Setup.


## 0.6.8 - 2026-11-06

- Das neu hochgeladene 80x80-SVG (dünnere Linien und überarbeitete Flaschen) ersetzt sämtliche App-, Favicon-, iPhone- und Erweiterungssymbole.
- externer Katalog-Import: weiße und nahezu weiße Hintergrundbereiche werden jetzt nur vom Bildrand aus entfernt; ein etwa zwei Pixel breiter, weich ausgeblendeter Rand reduziert harte Freistellkanten und Weißsäume.
- Weiße Etiketten innerhalb der Flaschensilhouette bleiben erhalten; PNG mit Alphakanal und lokale Bildspeicherung unverändert.
- Keine Änderung an Datenstruktur, Scanner oder HTTPS-Konfiguration.


## 0.6.7 - 2026-11-06

- Das neue SVG mit Whiskyglas und Flaschen ersetzt das Headerlogo, Browser-Favicon, iPhone-Home-Icon, Web-App-Icons und die Symbole der externer Katalog-Erweiterung. Das unveränderte Original liegt unter `public/assets/logo-original.svg`; kleine App-Icons verwenden denselben Goldton auf marineblauem Grund.
- externer Katalog-Bildimport: Exakt weiße Pixel (`#FFFFFF`) werden beim lokalen Kopieren transparent (Alpha 0) und als PNG mit Transparenz gespeichert. Die Umwandlung erfolgt bei direkt geladenen Bildern und beim Screenshot-Fallback; andere Farben und bestehende Transparenz bleiben erhalten.
- Eigene Foto-Uploads bleiben unverändert. Keine Änderung an JSON-Schema, Scanner, Flaschenverwaltung oder HTTPS-Konfiguration.


## 0.6.6 - 2026-11-06

- externer Katalog-Bildübernahme korrigiert: Die Erweiterung fordert die externe Bild-URL nicht mehr erneut an (dieser separate Abruf lieferte HTTP 403).
- Bereits geladene Bildpixel werden zuerst direkt aus dem offenen Browser-Tab als eigene lokale PNG-Datei übernommen. Bei browserseitigem Cross-Origin-Schutz erfolgt alternativ ein auf den sichtbaren Flaschenbild-Bereich zugeschnittener Tab-Screenshot. Die Seite wird danach an die ursprüngliche Scrollposition gesetzt.
- Dateien werden weiterhin lokal auf dem Server zwischengespeichert und erst nach Bestätigung einer physischen Flasche zugeordnet. Keine externen Bildlinks in `collection.json`.
- Zusätzliche Unit-Tests für die Bildauswahl, das pixelbasierte Kopieren, Screenshot-Zuschnitt und den lokalen Upload ohne externen Bild-Fetch.
- Screenshot-Fallback kann nur die sichtbare Bildauflösung liefern. Kein Echtbetrieb-Test mit externer Katalog in der Entwicklungsumgebung.

## 0.6.5 - 2026-11-06

- Hochgeladenes Whisky-SVG als neues Markenlogo im Header eingesetzt. Die Zeichnung ist unverändert; nur der SVG-Ansichtsbereich wurde für kleine Darstellungen optimiert.
- Favicon (SVG/PNG), iPhone-Home-Icon und Web-App-Icons hinzugefügt. Das Symbol der externer Katalog-Erweiterung und ihr Popup verwenden dasselbe Motiv.
- Keine Änderungen an Sammlung, JSON-Schema, Barcode-Scanner, Bild-Upload oder HTTPS-Standardeinstellungen.


## 0.6.4 - 2026-11-06

- Bestandslabels zusammengefasst: geschlossen als Standardfall („2 Standardflaschen“, „1 Sample“); offen explizit („1 offene Standardflasche“, „1 offenes Sample“). Leere Flaschen erhalten in der Übersicht keine Zählmarke mehr; kein zusätzliches Statuszähl-Label.
- Flaschenfotos per Drag-and-drop auf Desktop und Touch neu sortierbar, zusätzliche Links-/Rechts-Schaltflächen; die Reihenfolge wird atomar im `photos[]`-Array der konkreten Flasche gespeichert und bleibt beim ZIP-Export erhalten.
- Erweiterung kann beim manuellen Einzelimport ein sichtbares externer Katalog-Flaschenbild als **Bildbytes** in den lokalen Manager übertragen. Temporärer Bildtransfer (15 Minuten), Vorschau und explizite Zuordnung zur ersten, neuen oder vorhandenen physischen Flasche; kein serverseitiger Abruf von externer Katalog.
- Importierte Bilder sind im lokalen Fotoverzeichnis gespeichert und durch externe Fotoherkunft als Referenzbilder gekennzeichnet, nicht als Eigentumsnachweis.
- Tests für Statuszählung, Foto-Reihenfolge, Bildtransfer, Eingabeprüfung und ZIP-Aufnahme ergänzt. Keine Änderung des Collection-Schemas oder der HTTPS-Standardwerte.

## 0.6.3 - 2026-11-05

- Mengenanzeige in Sammlungskarten und Tabellen berichtigt: Standardflaschen und Samples werden getrennt und ohne Doppelzählung dargestellt (z. B. „1 Standardflasche“ + „1 Sample“ statt „2 Flaschen“ + „1 Sample“).
- Der Gesamtbestand bleibt intern korrekt; in der Übersicht wird die Kennzahl als „Bestand gesamt“ benannt.
- Detailüberschrift zu „Flaschen und Samples“ präzisiert.
- Tests für gemischten, reinen Sample- und reinen Standardbestand ergänzt.

## 0.6.2 - 2026-11-05

- Sample-Label ohne Rahmen, optisch an die übrigen Status-Labels angepasst.
- Auf der Detailseite 12 px Abstand zwischen Flaschenstatus und Sample-Label.
- Browser-DOM-Test prüft Abstand und rahmenlose Darstellung in Light- und Dark-Mode.

## 0.6.1 - 2026-11-05

### Dokumente und Versicherungsnachweise pro physischer Flasche

- Eigene Dateiablage `files[]` an jeder physischen Flasche für Rechnungen, PDF-Dokumente, Bilder und weitere Belege. Dateien bleiben außerhalb von `collection.json`, werden dort aber mit relativen Pfaden, Originaldateiname, Größe und SHA-256 referenziert.
- Dateien über die Flaschendetailseite und die Erfassungs-/Bearbeitungsformulare hochladen; Downloads und Löschen je Datei. Uploads nur aus einer Typ-Whitelist mit 15-MiB-Limit. Dateien sind nur über die zugehörige Flaschen-ID abrufbar, nicht öffentlich statisch ausgeliefert.
- JSON- und CSV-Export enthalten die Dateiverweise; das vollständige ZIP enthält weiterhin alle Fotos und **auch sämtliche hinterlegten Nachweise**. Keine zusätzliche Werthistorie.

### Sample und Flaschengröße je Flasche

- `volumeType` (`sample`/`standard`) von der Abfüllung auf **jede physische Flasche** verschoben; die tatsächliche `volumeMl` ist pro Flasche erfassbar. Die optional erhaltene `bottling.volumeMl` beschreibt nur die Hersteller-Nennfüllmenge.
- Samples in Kachel-, Tabellen- und Flaschendetailansicht über Labels erkennbar, auch bei gemischtem Bestand (Standardflaschen und Samples derselben Abfüllung).
- Datenmodell auf `schemaVersion: 4` erhöht. Bestehende Schema-3-Dateien werden vor der Migration gesichert und samt IDs, Inventarnummern und Bildern übernommen. Belege haben ein eigenes Unterverzeichnis `documents/`.
- Unit-, Integrations- und Browser-DOM-Tests für Migration, Sample-Anzeige, Datei-Uploads, Downloads, Löschung und ZIP-Export ergänzt.

## 0.6.0 - 2026-11-05

### Struktur und Lesbarkeit

- Browser-Einstieg auf Initialisierung und Verbindung der Controller reduziert; Seiten, Formulare, Scanner, Foto-Uploads, externer Katalog, Navigation und Theme in benannte Module getrennt.
- Backend in HTTP-Schicht, Anwendungsfälle, Fachregeln, JSON-/Bildspeicherung, Migrationen und Exportformate aufgeteilt.
- CSS nach Verantwortungen getrennt, bestehende Reihenfolge und Gestaltung erhalten.
- Komprimierten Code erweitert, Namen verdeutlicht, kritische Entscheidungen kommentiert und JSON-Modell mit JSDoc dokumentiert.
- Architektur-, Entwickler-, API- und Testdokumentation ergänzt; EditorConfig und GitHub-Prüfworkflow hinzugefügt.
- Plattformunabhängige Testsuche, Syntax-/Importprüfung und Importzyklusprüfung ergänzt. Laufzeitabhängigkeiten bleiben unverändert; Playwright ist nur ein Entwicklungswerkzeug.

### Absicherung und Korrekturen

- Quelltext-Stringprüfungen für zentrale UI-Abläufe durch Verhaltenstests ersetzt bzw. ergänzt.
- Neu angelegte Abfüllung vor Navigation in den aktuellen Datenstand laden, damit ihre Detailseite direkt verfügbar ist.
- Nach Scannen aus einem Flaschenformular bleiben Flaschen-ID und ungespeicherte Textwerte erhalten; es wird keine neue Flasche statt der bearbeiteten erzeugt.
- Gesperrter `localStorage` verhindert nicht mehr den Start der Oberfläche.
- Nicht-Objekte und defektes JSON erhalten eine 400-Antwort. Abgelehnte Schreibvorgänge blockieren folgende Änderungen nicht.
- Reservierte Inventarnummern beim Import innerhalb derselben Schreibtransaktion zusammenführen.

### Bewusst unverändert

- Schema 3, verschachtelte Flaschen, Bildpfade, UUIDs und die einzige Inventarnummer.
- Scanner-Erkennungsparameter des bisherigen 0.5.5-basierten Standes; kein neuer optischer Erkennungsansatz.
- Nach Scan Abfüllung oben anzeigen, Flasche markieren, kein automatischer Editiermodus.
- HTTPS 3543, HTTP deaktiviert, `.env`-Nutzung und Beibehaltung des Ports beim Zertifikatssetup.
- Benutzerfoto, Theme, vorhandene Import-/Exportfunktionen und externer Katalog-Erweiterung.

Ausgangsbasis: v0.5.9. Für tatsächlich ausgeführte Prüfungen und Grenzen siehe `docs/TESTSTATUS.md`.
