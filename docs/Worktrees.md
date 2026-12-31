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

### 31/12/2026 16:19:03 +07:00 (Asia/Ho_Chi_Minh) - Integrate the BLE and SDK guide in NHR Controller

- **Implementer** Mickey Khuong.
- **Purpose and files** Replace new-tab links with an in-controller Integration guide in components/dashboard/DashboardLayout.tsx and components/guide/. Preserve /integration-manual and older links in vite.config.ts and vercel.json. Share the command parser with scripts/check-integration-manual.mjs. Move the standalone source to docs/integration-manual.html, refresh public/integration-manual/api-reference.json and public/integration-manual.zip, and update README.md, docs/Worktrees.md, tests/controller.test.tsx and tests/integration-guide.test.tsx.
- **Impact** The current screen stays mounted. Active scans retain a stop control. Firmware transfers keep the updater in front. The guide has five chapters, 40 searchable BLE entries, separate request and response examples, topic links, copy, print and offline downloads. Opening the guide and copying examples send no reader commands. The connection protocol and firmware are unchanged.
- **Validation and limits** TypeScript, 203 tests in 18 suites, catalogue validation, offline ZIP comparison and production build passed. Chrome preview covered ten viewport widths from 320 to 1920 px, all entries, navigation history, deep links, copy, a simulated live scan and stop with results retained. No physical reader or phone was used. The existing mixed-mode version check still recognizes only mix builds. A simulated ble.3 connection exposed EPC and TID without GMIX.


### 31/12/2026 17:56:54 +07:00 (Asia/Ho_Chi_Minh) - Light and dark controller themes and one Bluetooth connection action

- **Implementer** Mickey Khuong.
- **Purpose** Reduce visual contrast and repeated prompts in the existing desktop and phone layout. Keep the connection, EPC draft and inventory mounted across theme changes.
- **Files** Updated index.html, index.css, tailwind.config.cjs, components/guide/guide.css and components/dashboard/{TopBar,DashboardLayout,ScannerTab,LocateTab,OperationsTab,HistoryTab,SettingsTab,DebugTab,FirmwareUpgradeTab}.tsx. Added regression coverage in tests/controller.test.tsx and updated tests/ota-ui.test.tsx. Refreshed public/integration-manual/api-reference.json and public/integration-manual.zip for the nine changed dashboard source hashes. Recorded the change in docs/Worktrees.md.
- **Impact** Light blue surfaces and blue selection markers replace the navy dock and pink selection. A header switch persists the theme locally. One header action handles connection and retry. Saved data actions now sit in the Batch panel. Shortened Write EPC guidance while preserving single-tag precautions and review. Retained in-progress indicators, cross-tab stops and USB update controls. No BLE, OTA protocol, reader firmware, command catalogue content or hardware change.
- **Validation and limits** TypeScript, 205 tests in 18 suites, Vite production build and guide catalogue checks passed on the publication tree. Headless Chrome checked light and dark modes, reload, connection failure, the guide, and simulated inventory with 240 tags including a live theme change, stop and Batch retrieval. Checked responsive layouts from 320 to 1440 CSS pixels. No physical BLE or phone tests and no RF transmission, tag writes or firmware installs.


### 31/12/2026 18:07:09 +07:00 (Asia/Ho_Chi_Minh) - Ocean controller themes and stable EPC view selection

- **Implementer** Mickey Khuong.
- **Observation and purpose** On the previous production page at 445 CSS pixels the Excluded action group wrapped to a new line. The view selector moved 215 pixels left and the results area started 83.5 pixels lower. Keep the same layout when switching views and align light and dark colors with the requested Infineon Ocean reference.
- **Files** Updated index.html, index.css, tailwind.config.cjs, components/dashboard/TopBar.tsx, components/dashboard/ScannerTab.tsx, components/guide/guide.css and tests/scan-exclusions.test.tsx. Refreshed only the two dashboard source digests in public/integration-manual/api-reference.json and the matching public/integration-manual.zip. Logged the changes in docs/Worktrees.md.
- **Impact** Light mode uses white and neutral surfaces with Ocean actions and a slanted selected desktop menu item. Dark mode uses charcoal surfaces and mint controls. A fixed grid anchors Live and Excluded independently of the result title and action count. Below 640 CSS pixels the title remains available to assistive technology. Tracking guidance moved into Quick guide. The existing scan, exclude, restore, BLE, update and firmware behavior is unchanged.
- **Validation and limits** Both web checkouts passed TypeScript, all 206 tests in 18 suites, guide checks and Vite builds with matching JS and CSS. Local headless Chrome measured identical Live and Excluded switch, stats and result bounds across 27 widths from 320 to 1440 pixels, and across 11 widths with the 240-tag simulated reader. Checked restoration, theme switching during scanning, stopping, Batch retrieval, guide, connection failure and theme persistence. No physical phone or reader was used. No RF transmission or firmware update.
