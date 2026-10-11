# ClassRoyale documentation verification

Verified on **11 October 2026** against the local development checkout. This records completed checks; it is not a continuous-integration guarantee.

| Check | Command | Result |
| --- | --- | --- |
| React production build | `npm run build` | Passed; Vite built 1,931 modules into `client/dist` |
| Focused validation/planner tests | `node --test server/test/studentId.test.js server/test/workflowStatus.test.js server/test/courseCreditValidation.test.js server/test/courseOfferingGroupValidation.test.js server/test/timetableDistribution.test.js` | 23 passed, 0 failed |
| Complete automated suite | `node --test --test-concurrency=1 server/test/*.test.js` | 197 passed, 0 failed, 0 skipped/cancelled; approximately 233 seconds |
| Postman collection via Newman | `npx.cmd --yes newman run docs/postman/ClassRoyale.postman_collection.json --env-var "password=<seeded-demo-password>"` | 9 requests, 18 assertions, 0 failures; approximately 2.9 seconds |

The complete suite used the repository's isolated temporary MongoDB database helper. Database-backed tests create/drop their own uniquely named test databases, rather than using the application's database name. The Newman run used the documented demo Advising Student account and the local API at `http://localhost:5000`; it changed only its authentication session.

## Postman request results

| Request | Observed HTTP status | Assertions |
| --- | --- | --- |
| API health | 200 | Status and `status: "ok"` passed |
| Advising Student login | 200 | Status, owner/role and issued session cookie passed |
| Own profile | 200 | Status, owner/role and no password hash passed |
| Own academic history | 200 | Status and history object passed |
| Own wallet | 200 | Status, EGP currency and nonnegative integer balance passed |
| Transaction page | 200 | Status, array/cursor and page-size bound passed |
| Invalid page size (`limit=0`) | 400 | Status and validation error passed |
| Logout | 204 | Status passed |
| Own profile after logout | 401 | Status and authentication-required error passed |

No passwords, session cookies, private connection URIs or response records are included in this record. Set credentials privately when repeating the collection.

## Visual and documentation checks

Five screenshots capture real application views: sign-in, demo student profile, academic-history summary, closed-term scheduling preferences and an empty wallet. They document the selected demo state, not comprehensive end-to-end coverage.

The README's internal anchors and repository file links were checked, its five function examples were compared with source modules, the Postman JSON/scripts were validated, and `git diff --check` was used to check whitespace. Known implementation issues are listed in the README's Build Status section.

The initial build attempt encountered a sandbox filesystem `EPERM`. It passed when repeated with the required filesystem access. Newman emitted dependency deprecation warnings, but completed with zero failed assertions. No application code changes were made for these checks.
