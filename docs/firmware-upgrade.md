# Firmware upgrade

The controller includes a dedicated **UPGRADE FIRMWARE** page, reachable from the
desktop sidebar or **More → Upgrade firmware** on mobile. It uses the NHR10-C
protocol-v1 contract in `NHR-10-REVC/docs/manual_ota.md`. No firmware binaries or
development updater page are embedded in the application.

## Local engineering installation

1. Stop inventory/find operations and wait for batch saving, file downloads,
   settings writes and tag writes to finish.
2. Open **Upgrade firmware**, enable **Engineering mode**, and choose a `.nhrota`
   file supplied by the firmware team. Raw `.bin` / ZIP / factory images are rejected.
3. Choose **Bluetooth** or **USB**. For BLE, connect using the normal controller
   picker first; reselect the device if a previously granted connection lacks OTA
   service permission. For USB, use WebUSB firmware with the NHR10-C interface and
   WinUSB driver on Windows. USB installation also works without a BLE connection.
4. Click **Prepare & review**. RFID controls, polling and automatic reconnect pause.
   For a connected BLE reader, one final acknowledged, idle-only `GT` read verifies
   that the existing stop/save operation really finished before GATT is lent to OTA.
   The app reads fresh OTA Info and checks the device identity, hardware, project,
   slot capacity, version, readiness and chosen transport. An active update owned
   by another client is rejected without sending ABORT.
5. Check the reader ID and installed → target version, acknowledge the confirmation
   checkbox, then click **Install firmware**. Keep stable power and the page visible.
6. Wait for **Update confirmed**. Transfer reaching 100% is followed by verification,
   reboot and startup checks. Success requires the same canonical ID, exact target
   firmware version, `ready === true` and `pending === false`.

Cancellation is available before FINISH can select the new boot slot. Healthy
active transfers send ABORT; uncertain/timed-out connections are retired. Reconnect
before retrying a failed/cancelled transfer. A cancelled review resumes the existing
RFID connection because no OTA data has been sent. Reconnection after success
resynchronizes controller settings before enabling RFID operations.

## Approved release service

The repository does not provide a release backend or an approved firmware URL.
Set `VITE_FIRMWARE_RELEASE_URL` in `.env.local` to a controlled HTTPS endpoint and
restart/rebuild Vite to enable **Check approved release**. This is a public build
configuration value: do not put credentials in it.

The endpoint returns the schema-1 record described in the integration manual:
`product`, `hardware`, `version`, `url`, `package_sha256`, `size`, and optionally
`release_notes` / `channel`. The endpoint and package URL must support browser CORS.
Both requests omit credentials, reject redirects, have size/time limits and bypass
HTTP cache. There is no URL-only package cache. The complete package hash must match
the approved record, and embedded version / image SHA-256 / descriptor must match.
The backend is responsible for choosing an approved channel and release.

Protocol v1 has no vendor digital signature. Integrity validation does not prove
publisher identity; unrestricted local files and opt-in downgrade are confined to
Engineering mode. Approved releases cannot downgrade even if engineering downgrade
is enabled. Semantic version comparisons use `semver`, including numeric prerelease
ordering such as `dev.9 < dev.10`.

## Implementation boundaries

- `otaPackage.ts`, `otaRelease.ts`: bounded package/release validation.
- `otaProtocol.ts`: little-endian NU/NS protocol and result-specific messages.
- `otaBleTransport.ts`: borrows the RFID manager's GATT connection; acknowledged
  DATA, window 1; subscribes to ACK before BEGIN; lost notifications fall back to
  durable Status reads. DATA is never retransmitted after uncertain completion.
  Windowed streaming is intentionally not enabled before platform soak testing.
- `otaUsbTransport.ts`: NX framing, single outstanding RPC, partial bulk replies,
  strict identity/interface/endpoint checks, peer-bound `0x32` retirement, and
  post-reboot discovery restricted to the same canonical serial.
- `firmwareUpdateService.ts`: one global app owner from preparation through review,
  transfer, verification and recovery. Only this module issues NU frames. Lost
  FINISH responses still enter post-reboot verification; they never trigger ABORT.
- `bleService.ts`, `useRFIDConnection.ts`: reject/drain pending FF01 traffic,
  including the physical ATT write after its logical response is cancelled;
  stop live-tag delivery, telemetry timers, watchdogs and automatic reconnect.
- `useFirmwareUpdate.ts`: package selection, React state, page-close warning,
  optional wake lock and visibility logging. Diagnostic exports contain OTA
  versions/hashes, transitions, sampled progress, errors and allowlisted Info;
  they do not include RFID tag data or existing controller logs.

If a USB update changes the USB profile and WebUSB no longer enumerates, the app
reports that startup could not be confirmed and directs the user to reconnect by
BLE to inspect the running version. It does not infer success from cable removal.

## Validation

Run from this workspace:

```powershell
npm run lint
npm test
npm run build
```

The portable OTA tests cover package corruption/padding/descriptor/hash validation,
semver, NU/NS/NX encoding, durable ACK recovery, no uncertain DATA retry, owner
exclusion, cancellation, FINISH uncertainty, rollback, paused polling and one-time
release, fragmented/stale USB replies, timeouts, device removal and UI consent.

Run the firmware compatibility gate in the firmware workspace:

```powershell
node --test scripts/ota/web/test-client.mjs scripts/ota/web/test-usb.mjs
```

Hardware acceptance remains required using dev.20 and the next candidate: BLE and
USB updates; cancel/unplug before FINISH; low-power rejection; controlled startup
rollback; same-reader reconnection; and normal scan/settings/history operations
before and after updating. Record actual throughput and repeated-run failures.
Automated mocks and browser layout checks do not establish physical-device timing
or power-loss behavior.

## A01 engineering maintenance

For an OTA-enabled A01 reader, select the approved .nhrota file in engineering mode and use BLE. The console package digest identifies the build, including v02 dual mode. The web client checks the two-digit A01 revision separately from product SemVer. Use the Windows FCC console for first installation from product firmware. In LAB the commercial controls stay locked. Exit LAB over USB to return to NORMAL. Leave the trigger untouched throughout the update.
