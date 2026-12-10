# Diagnosable 500s and Manager Mode creation from FC26 rooms

The change adds 5xx logging (method, route, path without query, error type/code, setup step, redacted stack) to the global error handler. It also fixes Manager Mode creation from FC26 rooms, where the archived-pool lookup ignored `fc26_player_id`. Anonymized snapshots of the four live rooms were added as fixtures and a schema check for the FC26 boot-import rows was added. The coder states that no deterministic 500 was reproduced on any read path, so the Manager Mode fix is not tied to the 500 the user reported.

Watch for: (1) the root cause of the user's reported 500 is not identified, so the task requirement of "root cause with evidence" is unmet (confirmed from the commit message: "No deterministic 500 reproduced"); (2) the Manager Mode fix is real but only likely related to the user's symptom; (3) the full suite has a new flaky failure (manager-mode load timeout).

**Verdict**: NEEDS_CHANGES

## High-level view

The error handler now logs every 5xx, including DomainErrors with status >= 500, with route and redacted stack. Before, only the request id was logged, which is why the original 500 was undiagnosable. The logging covers the stated constraint of no secrets: the query string, headers and body are excluded and message and stack pass through a redactor.

The one production bug fixed is in Manager Mode creation. FC26 rooms store the player id in `fc26_player_id` with `external_id` null, so creating Manager Mode from BNEQPS, CEJZHY or RY2GHP failed with INVALID_REFERENCE. The fix adds a third lookup map. The failing-before/passing-after regression test supports this part.

The investigation covered every GET path against the hosted DB read-only plus in-memory snapshots and found no 5xx. That leaves the user's actual 500 unexplained. The write path (Manager Mode creation, which is a POST) was the only path where a failure was found, and no evidence links it to the browser error, which is a "Failed to load resource" with no URL given.

<details>
<summary>Issues (5)</summary>

1. **Root cause of reported 500 not established (confirmed)** — the commit says no deterministic 500 was reproduced. Either show evidence that the Manager Mode INVALID_REFERENCE path produces the user's 500 (note it is a DomainError with a status; check which status it returns and whether the frontend calls it automatically from the Continue Auction view), or report the root cause as unknown and say what the new logs must capture.
2. **Claim vs. status of the Manager Mode failure (likely)** — INVALID_REFERENCE is a DomainError; if its status is 4xx, it could not have been the 500. Confirm the status code in the repository error path and state it in the commit or review notes.
3. **Flaky manager-mode test under full run (confirmed)** — "completes seasons" times out at 5s in the full run and passes serially. It is outside the changed files, but the added fixtures and tests increase suite load. Raise that test's timeout or note it as baseline.
4. **Unmatched pool rows silently drop to a failure (possible)** — `findPoolRow` still raises INVALID_REFERENCE when no map matches. Verify with the real snapshots that the fc26 id match covers retained players as well as sold ones. Check `redact.ts` env scan, which only redacts values longer than 5 chars matched by key name (KEY, SECRET, TOKEN, PASSWORD, DATABASE_URL). Other sensitive env names (e.g. `*_DSN`, `*_URL` with credentials) are covered only by the URL regex for postgres.
5. **Non-500 server statuses coerced to 500 (possible)** — the handler maps any error with statusCode >= 500 other than DomainError to 500, hiding 502/503. This was already the case and is out of scope, but it affects diagnosis.

</details>

<details>
<summary>Details</summary>

## Unexplained 500 and the Manager Mode fix

The investigation was broad: every GET endpoint for every member of the four rooms, run against the hosted DB read-only and against the real snapshots in memory, produced no 5xx. A zero-result sweep leaves two options: the failing request is not a GET read path in the swept set (a write, a request with a stale or expired state, or an infrastructure error such as a cold-start or DB timeout on Render), or it depends on data that differs between the snapshots and the live row at the time. The commit message does not rule these out and does not say which the coder believes. The Manager Mode lookup bug is genuine for FC26 rooms, and the regression test fails without the fix, but the review cannot confirm it produces the HTTP 500 the user saw while the room still showed under Continue Auction. Its failure is a DomainError whose status should be checked; if it is 409 or 422 it is not the user's 500.

## Error handler logging

The logging meets the stated constraints. Query strings are stripped from the path, and headers, body and token are not logged. The error message is truncated to 500 characters and the stack to 4000, both redacted. DomainErrors below 500 are still not logged, which matches the intent. The `details` spread logs `step`, `postgresCode` and `constraint`, which is useful for the MANAGER_MODE_SETUP_FAILED case.

## Test coverage

Fixtures for the four rooms are anonymized and the state, summary, results, history, team and profile checks run for each. The FC26 boot-import schema test checks the real CSV rows against CHECK constraints read from the hosted schema (read-only) and finds no violation, which rules out the boot import as the cause. Not tested: a write path through the HTTP layer returning 5xx with the new log output, and the redaction function itself (no unit test for `redactSecrets`). The hosted DB was only read; no DML/DDL was recorded and nothing was pushed.

</details>

<details>
<summary>File map</summary>

backend/src/app.ts: 5xx logging in global error handler
backend/src/modules/manager-mode/postgres-manager.repository.ts: match archived pool rows by fc26_player_id
backend/src/utils/redact.ts: new secret redactor for logs
backend/tests/production-snapshots.test.ts: live-room snapshot tests
backend/tests/fc26-real-csv-schema.test.ts: boot-import schema check
backend/tests/fixtures/live-rooms/*.json: anonymized room snapshots

Full diff: `git diff f2fb16c...HEAD -- backend`

</details>
