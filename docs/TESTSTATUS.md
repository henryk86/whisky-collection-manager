# Test status - Whisky Collection Manager v1.36.2

**Date:** 2026-12-27. Automated release snapshot v1.36.2 from merge 68cc5360ce65. Previous release: v1.36.1.

## Checks

- `npm test`: **Not run yet** on the release snapshot; the Node CI for the merge source had passed before the tag was created.
- `npm run test:browser`: **Not run locally** on the release snapshot; the browser CI for the merge source had passed before the tag was created.
- Before the tag was created: GitHub CI for the merge source with `npm run check`, `npm test` and `npm run test:browser`.
- Release metadata and the SHA-256 source manifest are checked separately in the snapshot.
- Docker/ARM64/AMD64 as well as ZIP and offline archives are checked by the release workflow before publication.
- External hardware/Pi checks are not part of this CI run.

Changes and earlier releases: [Changelog](../CHANGELOG.md).
