# Web deployment log

### 31/12/2026 09:20:13 +07:00 (Asia/Ho_Chi_Minh) - Prepare NHR Controller for customer deployment

- **Implementer** Mickey Khuong.
- **Purpose and files** Bring the validated NHR Controller web interface to the upstream base. Changes cover App.tsx, components/dashboard, hooks, services, types.ts, utils, index.css, index.html, package files, Vite and hosting configuration, README.md, docs, public guides, scripts and tests.
- **Impact and validation** Preserve EPC and Batch defaults. Enable capability-dependent TID and mixed inventory in Scan tags. Display the twelve documented EX10 Format 1 profiles. Local development passed 194 tests, type checking, documentation checks, a production build and simulated browser checks. No physical hardware qualification or firmware release is implied.

### 31/12/2026 09:21:32 +07:00 (Asia/Ho_Chi_Minh) - Make the publication check independent of checkout line endings

- **Implementer** Mickey Khuong.
- **Purpose and files** Normalize TypeScript input to LF before extracting signatures in scripts/check-integration-manual.mjs. Record in docs/Worktrees.md.
- **Impact and validation** The clean Windows checkout passed 194 tests and TypeScript. The catalogue comparison caught extra carriage returns in multiline signatures. The LF-normalized catalogue matched the existing JSON exactly. No application, BLE or guide content changed.

### 31/12/2026 09:22:19 +07:00 (Asia/Ho_Chi_Minh) - Use generic examples in the public source

- **Implementer** Mickey Khuong.
- **Purpose and files** Omit the bench reader suffix from docs/settings-firmware-contract.md and use synthetic test identifiers in tests/controller.test.tsx. Refresh public/integration-manual/api-reference.json and public/integration-manual.zip for the edited document. Record in docs/Worktrees.md.
- **Impact and validation** Before anonymizing the examples, this clean production build matched all 16 prior ZIP members and passed 194 tests. Only the source hash for the settings document and the offline guide should change in the build. Preserve existing controller behavior.

### 31/12/2026 09:22:43 +07:00 (Asia/Ho_Chi_Minh) - Validate the public production build

- **Implementer** Mickey Khuong.
- **Purpose and files** Record pre-publication checks for this controller revision in docs/Worktrees.md.
- **Impact and validation** Installed the lockfile with npm ci. TypeScript, 194 tests across 17 suites, the integration catalogue and production build passed. All runtime files match the tested scanner package byte for byte. The two documentation archives affected by the anonymized source hash are the only build changes. Deployment acceptance must be verified separately.

### 31/12/2026 09:22:59 +07:00 (Asia/Ho_Chi_Minh) - Finish the online and offline guides

- **Implementer** Mickey Khuong.
- **Purpose and files** Trim a whitespace-only line in public/integration-manual/index.html, refresh public/integration-manual.zip and record in docs/Worktrees.md.
- **Impact and validation** Formatting only. Verified the archive contents, guide checks and final build after cleanup. No additional controller changes.
